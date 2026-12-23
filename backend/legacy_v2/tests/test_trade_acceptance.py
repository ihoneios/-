from __future__ import annotations

import asyncio
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError

import app.main as main_module
from app.core.errors import AppError
from app.core.timeutil import utcnow
from app.db.session import SessionLocal
from app.models.trade import InventoryLog, Order, Payment
from app.models.user import User
from app.schemas.trade import BuyNowItemIn, OrderCreateIn
from app.services import order_service
from tests.helpers import (
    create_product,
    make_address,
    product_sales,
    set_order_fields,
    setup_buyer,
    sku_ids_of,
    sku_stock,
)


# --------------------------------------------------------------------------
# 测试工具
# --------------------------------------------------------------------------
def _user_id(email: str) -> int:
    with SessionLocal() as session:
        value = session.scalar(select(User.id).where(User.email == email))
        assert value is not None, email
        return int(value)


def _run_concurrently(*workers, max_workers: int | None = None) -> list:
    """并发执行 worker 并收集返回值（异常会原样抛出）。"""
    with ThreadPoolExecutor(max_workers=max_workers or len(workers)) as pool:
        futures = [pool.submit(worker) for worker in workers]
        return [future.result(timeout=60) for future in futures]


def _retry_on_sqlite_locked(fn, *, attempts: int = 20, delay: float = 0.05):
    """SQLite 仅单写者：读后写事务并发时可能立即返回 database is locked，此处模拟客户端重试。

    PostgreSQL 下由行锁与条件更新直接串行化，无需重试；无论哪种数据库，最终结果都必须一致。
    """
    last_error: Exception | None = None
    for _ in range(attempts):
        try:
            return fn()
        except OperationalError as exc:  # pragma: no cover - 仅 SQLite 并发时触发
            if "locked" not in str(exc).lower():
                raise
            last_error = exc
            time.sleep(delay)
    raise AssertionError(f"重试 {attempts} 次后仍被 SQLite 锁拒绝: {last_error}")


def _submit(client, headers, address_id: int, sku_id: int, token: str, qty: int = 1) -> str:
    resp = client.post(
        "/api/v1/orders",
        json={
            "client_token": token,
            "address_id": address_id,
            "buy_now_items": [{"sku_id": sku_id, "quantity": qty}],
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["order_no"]


def _paid(client, headers, address_id: int, sku_id: int, token: str, qty: int = 1) -> str:
    order_no = _submit(client, headers, address_id, sku_id, token, qty)
    resp = client.post(f"/api/v1/orders/{order_no}/pay", headers=headers)
    assert resp.status_code == 200, resp.text
    return order_no


# ==========================================================================
# 并发：抢最后一件不超卖（PRD 验收 §9.3）
# ==========================================================================
def test_concurrent_submit_last_item_no_oversell(client, catalog, db):
    t, admin_h = catalog
    limited = create_product(
        client,
        admin_h,
        title="限量最后一件",
        category_id=t["stand"],
        skus=[{"price": 5000, "stock": 1}],
        status="on_sale",
    )
    sku_id = limited["skus"][0]["id"]

    h1 = setup_buyer(client, "race1@example.com")
    h2 = setup_buyer(client, "race2@example.com")
    addr1 = make_address(client, h1)["id"]
    addr2 = make_address(client, h2)["id"]
    uid1, uid2 = _user_id("race1@example.com"), _user_id("race2@example.com")

    barrier = threading.Barrier(2)

    def make_worker(uid: int, address_id: int, token: str):
        def worker():
            barrier.wait(timeout=15)

            def attempt():
                with SessionLocal() as session:
                    user = session.get(User, uid)
                    assert user is not None
                    payload = OrderCreateIn(
                        address_id=address_id,
                        client_token=token,
                        buy_now_items=[BuyNowItemIn(sku_id=sku_id, quantity=1)],
                    )
                    try:
                        detail, replayed = order_service.submit_order(session, user, payload)
                        return ("ok", detail["order_no"], replayed)
                    except AppError as exc:
                        return ("err", exc.code)

            return _retry_on_sqlite_locked(attempt)

        return worker

    results = _run_concurrently(
        make_worker(uid1, addr1, "race-token-1"),
        make_worker(uid2, addr2, "race-token-2"),
    )
    oks = [r for r in results if r[0] == "ok"]
    errs = [r for r in results if r[0] == "err"]
    assert len(oks) == 1, results
    assert len(errs) == 1 and errs[0][1] == "SKU_OUT_OF_STOCK", results
    assert oks[0][2] is False  # 新单，不是幂等重放

    # 库存恰好扣到 0、不为负；只生成一笔订单与一条占用流水
    assert sku_stock(db, sku_id) == 0
    db.expire_all()
    assert int(db.scalar(select(func.count(Order.id))) or 0) == 1
    order = db.scalar(select(Order))
    assert order is not None and order.status == "pending_payment"
    assert order.order_no == oks[0][1]
    logs = list(db.scalars(select(InventoryLog).where(InventoryLog.order_id == order.id)).all())
    assert [(l.type, l.delta, l.stock_after) for l in logs] == [("order_deduct", -1, 0)]


# ==========================================================================
# 并发：同订单并发支付只成功一次
# ==========================================================================
def test_concurrent_pay_only_succeeds_once(client, catalog, db):
    t, admin_h = catalog
    h = setup_buyer(client, "payrace@example.com")
    addr_id = make_address(client, h)["id"]
    sku_id = sku_ids_of(db, t["p2"])[0]  # 1800 分，库存 10，初始销量 100
    order_no = _submit(client, h, addr_id, sku_id, "payrace-token", qty=1)
    uid = _user_id("payrace@example.com")
    barrier = threading.Barrier(2)

    def worker():
        barrier.wait(timeout=15)

        def attempt():
            with SessionLocal() as session:
                user = session.get(User, uid)
                assert user is not None
                try:
                    detail = order_service.pay_order(session, user, order_no)
                    return ("ok", detail["payment"]["payment_no"])
                except AppError as exc:
                    return ("err", exc.code)

        return _retry_on_sqlite_locked(attempt)

    results = _run_concurrently(worker, worker)
    oks = [r for r in results if r[0] == "ok"]
    errs = [r for r in results if r[0] == "err"]
    assert len(oks) == 1, results
    assert len(errs) == 1 and errs[0][1] == "ORDER_ALREADY_PAID", results

    db.expire_all()
    order = db.scalar(select(Order).where(Order.order_no == order_no))
    assert order is not None and order.status == "paid" and order.paid_at is not None
    assert order.paid_amount == order.payable_amount == 2600
    payments = list(db.scalars(select(Payment).where(Payment.order_id == order.id)).all())
    assert len(payments) == 1 and payments[0].status == "success"
    assert payments[0].payment_no == oks[0][1]
    # 销量只累加一次：100 → 101
    assert product_sales(db, t["p2"]) == 101


# ==========================================================================
# 并发：同一 client_token 重复提交只生成一笔订单（幂等重放）
# ==========================================================================
def test_concurrent_same_client_token_is_idempotent(client, catalog, db):
    t, admin_h = catalog
    h = setup_buyer(client, "idemrace@example.com")
    addr_id = make_address(client, h)["id"]
    sku_id = sku_ids_of(db, t["p2"])[0]  # 库存 10
    uid = _user_id("idemrace@example.com")
    barrier = threading.Barrier(2)

    def worker():
        barrier.wait(timeout=15)

        def attempt():
            with SessionLocal() as session:
                user = session.get(User, uid)
                assert user is not None
                payload = OrderCreateIn(
                    address_id=addr_id,
                    client_token="same-token-001",
                    buy_now_items=[BuyNowItemIn(sku_id=sku_id, quantity=1)],
                )
                try:
                    detail, replayed = order_service.submit_order(session, user, payload)
                    return ("ok", detail["order_no"], replayed)
                except AppError as exc:
                    return ("err", exc.code)

        return _retry_on_sqlite_locked(attempt)

    results = _run_concurrently(worker, worker)
    assert all(r[0] == "ok" for r in results), results
    assert results[0][1] == results[1][1]  # 同一订单号
    # 一个新建、一个重放
    assert sorted(r[2] for r in results) == [False, True]

    db.expire_all()
    assert int(db.scalar(select(func.count(Order.id))) or 0) == 1
    assert sku_stock(db, sku_id) == 9  # 只扣一次
    order = db.scalar(select(Order))
    assert order is not None
    logs = list(db.scalars(select(InventoryLog).where(InventoryLog.order_id == order.id)).all())
    assert [(l.type, l.delta) for l in logs] == [("order_deduct", -1)]


# ==========================================================================
# 后台超时关单任务循环（验收 §9.2）
# ==========================================================================
def test_order_closer_background_loop_closes_expired(client, catalog, db):
    t, admin_h = catalog
    h = setup_buyer(client, "closer@example.com")
    addr_id = make_address(client, h)["id"]
    sku_id = sku_ids_of(db, t["p2"])[0]  # 库存 10
    order_no = _submit(client, h, addr_id, sku_id, "loop-token", qty=2)
    # 提交后立即占库
    assert sku_stock(db, sku_id) == 8

    # 模拟已到支付截止时间（等价于把超时配置调短）
    set_order_fields(db, order_no, expire_at=utcnow() - timedelta(seconds=1))

    async def run_loop() -> bool:
        task = asyncio.create_task(main_module._order_closer_loop(1))
        try:
            for _ in range(60):  # 最多等待 6 秒
                await asyncio.sleep(0.1)
                with SessionLocal() as session:
                    status = session.scalar(select(Order.status).where(Order.order_no == order_no))
                if status == "cancelled":
                    return True
            return False
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    assert asyncio.run(run_loop()) is True

    db.expire_all()
    order = db.scalar(select(Order).where(Order.order_no == order_no))
    assert order is not None
    assert order.status == "cancelled"
    assert order.cancelled_by == "system"
    assert order.cancel_reason == "超时未支付"
    assert order.cancelled_at is not None
    # 库存恢复且只回补一次
    assert sku_stock(db, sku_id) == 10
    logs = list(db.scalars(select(InventoryLog).where(InventoryLog.order_id == order.id).order_by(InventoryLog.id)).all())
    assert [(l.type, l.delta, l.stock_after) for l in logs] == [
        ("order_deduct", -2, 8),
        ("order_release", 2, 10),
    ]
    assert all(l.operator_admin_id is None for l in logs)
    # 任务幂等：再扫描不会重复回补
    assert main_module._close_expired_sync() == 0
    assert sku_stock(db, sku_id) == 10


# ==========================================================================
# 验收场景 §9.4 / §9.7：退款拒绝 → 再次申请 → 通过回补；发货 → 确认收货 → 不可退款
# ==========================================================================
def test_acceptance_refund_flow_and_complete(client, catalog, db):
    t, admin_h = catalog
    p1_skus = [s["id"] for s in t["p1_skus"]]
    sku_p1 = p1_skus[0]  # 4500 分，库存 50，初始销量 10
    sku_p2 = sku_ids_of(db, t["p2"])[0]  # 1800 分，库存 10

    h = setup_buyer(client, "accept@example.com")
    addr_id = make_address(client, h)["id"]

    # ---- 场景 4：申请退款 → 后台拒绝 → 买家再申请 → 后台通过（默认回补） ----
    order_no = _paid(client, h, addr_id, sku_p1, "accept-refund", qty=2)  # 9000 + 800 = 9800
    assert sku_stock(db, sku_p1) == 48 and product_sales(db, t["p1"]) == 12

    resp = client.post(f"/api/v1/orders/{order_no}/refund", json={"reason": "等待太久"}, headers=h)
    assert resp.status_code == 200 and resp.json()["refund"]["status"] == "requested"
    # 退款审核中不允许后台发货
    resp = client.post(
        f"/api/v1/admin/orders/{order_no}/ship",
        json={"tracking_company": "顺丰速运", "tracking_no": "SF-1"},
        headers=admin_h,
    )
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"

    # 后台拒绝（必填原因）
    resp = client.post(
        f"/api/v1/admin/orders/{order_no}/refund/reject",
        json={"reason": "商品已进入生产排期"},
        headers=admin_h,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "paid" and resp.json()["refund_status"] == "rejected"
    buyer_detail = client.get(f"/api/v1/orders/{order_no}", headers=h).json()
    assert buyer_detail["refund"]["status"] == "rejected"
    assert buyer_detail["refund"]["reject_reason"] == "商品已进入生产排期"
    assert buyer_detail["allowed_actions"] == ["apply_refund"]

    # 买家再次申请，拒绝信息清空
    resp = client.post(f"/api/v1/orders/{order_no}/refund", json={"reason": "坚持退款"}, headers=h)
    assert resp.status_code == 200, resp.text
    assert resp.json()["refund"]["status"] == "requested"
    assert resp.json()["refund"]["reason"] == "坚持退款"
    assert resp.json()["refund"]["reject_reason"] is None

    # 后台通过（不传 restock，默认回补库存）
    resp = client.post(f"/api/v1/admin/orders/{order_no}/refund/approve", headers=admin_h)
    assert resp.status_code == 200, resp.text
    detail = resp.json()
    assert detail["status"] == "refunded" and detail["refund_status"] == "completed"
    assert detail["refund"]["amount"] == 9800
    assert detail["payment"]["status"] == "refunded"
    assert detail["allowed_actions"] == []
    # 库存加回、销量回退、支付单 refunded
    assert sku_stock(db, sku_p1) == 50
    assert product_sales(db, t["p1"]) == 10
    db.expire_all()
    order = db.scalar(select(Order).where(Order.order_no == order_no))
    assert order is not None and order.payment_method == "mock"
    payments = list(db.scalars(select(Payment).where(Payment.order_id == order.id)).all())
    assert [p.status for p in payments] == ["refunded"]
    buyer_detail = client.get(f"/api/v1/orders/{order_no}", headers=h).json()
    assert buyer_detail["status"] == "refunded" and buyer_detail["allowed_actions"] == []
    # 库存流水：占用 -2 → 退款回补 +2
    logs = list(db.scalars(select(InventoryLog).where(InventoryLog.order_id == order.id).order_by(InventoryLog.id)).all())
    assert [(l.type, l.delta, l.stock_after) for l in logs] == [
        ("order_deduct", -2, 48),
        ("refund_restock", 2, 50),
    ]

    # ---- 场景 7：发货 → 买家确认收货 → 已完成订单调用退款返回 409 ----
    done_no = _paid(client, h, addr_id, sku_p2, "accept-complete", qty=1)
    resp = client.post(
        f"/api/v1/admin/orders/{done_no}/ship",
        json={"tracking_company": "顺丰速运", "tracking_no": "SF-2026-09"},
        headers=admin_h,
    )
    assert resp.status_code == 200 and resp.json()["status"] == "shipped"
    resp = client.post(f"/api/v1/orders/{done_no}/confirm-receipt", headers=h)
    assert resp.status_code == 200 and resp.json()["status"] == "completed"
    assert resp.json()["completed_at"] is not None
    resp = client.post(f"/api/v1/orders/{done_no}/refund", json={"reason": "想退"}, headers=h)
    assert resp.status_code == 409 and resp.json()["code"] == "ORDER_STATUS_NOT_ALLOWED"
    # 已完成订单销量保持（未退款）
    assert product_sales(db, t["p2"]) == 101
