import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  Box,
  Check,
  ChevronRight,
  Clock,
  Heart,
  Info,
  Lock,
  LogOut,
  MapPin,
  Package,
  Pencil,
  Store,
  Truck,
  Wallet,
} from "lucide-react";
import { ApiError } from "@/api/http";
import { addressApi } from "@/api/addresses";
import { authApi } from "@/api/auth";
import { favoriteApi } from "@/api/favorites";
import { orderApi } from "@/api/orders";
import { ConfirmDialog, Modal, Spinner } from "@/components/ui";
import { checkPassword, fieldErrorsFromDetails } from "@/lib/validation";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

interface OrderCounts {
  all: number;
  pending_payment: number;
  paid: number;
  shipped: number;
  completed: number;
  closed: number;
}

async function fetchOrderCounts(): Promise<OrderCounts> {
  const statuses = ["all", "pending_payment", "paid", "shipped", "completed", "closed"] as const;
  const results = await Promise.all(
    statuses.map((status) => orderApi.list({ status, page: 1, page_size: 1 })),
  );
  const out = {} as OrderCounts;
  statuses.forEach((s, i) => {
    out[s] = results[i].total;
  });
  return out;
}

export function AccountPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);

  const [nickOpen, setNickOpen] = useState(false);
  const [nickInput, setNickInput] = useState("");
  const [nickError, setNickError] = useState<string | null>(null);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [oldPwd, setOldPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [newPwd2, setNewPwd2] = useState("");
  const [pwdErrors, setPwdErrors] = useState<{ oldPwd?: string; newPwd?: string; newPwd2?: string }>({});
  const [logoutOpen, setLogoutOpen] = useState(false);

  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: authApi.me,
    enabled: !!user,
    staleTime: 60_000,
  });
  useEffect(() => {
    const me = meQuery.data;
    if (!me || !user) return;
    if (me.id !== user.id || me.nickname !== user.nickname || me.email !== user.email || me.status !== user.status) {
      setUser(me);
    }
  }, [meQuery.data, user, setUser]);

  const favoritesQuery = useQuery({
    queryKey: ["favorites", "count"],
    queryFn: () => favoriteApi.list({ page: 1, page_size: 1 }),
    enabled: !!user,
    staleTime: 30_000,
  });
  const addressesQuery = useQuery({
    queryKey: ["addresses"],
    queryFn: addressApi.list,
    enabled: !!user,
    staleTime: 30_000,
  });
  const countsQuery = useQuery({
    queryKey: ["orders", "counts"],
    queryFn: fetchOrderCounts,
    enabled: !!user,
    staleTime: 15_000,
  });

  const favoriteCount = favoritesQuery.data?.total ?? 0;
  const addressCount = addressesQuery.data?.length ?? 0;
  const counts: OrderCounts = countsQuery.data ?? {
    all: 0,
    pending_payment: 0,
    paid: 0,
    shipped: 0,
    completed: 0,
    closed: 0,
  };

  const shortcuts = [
    { k: "pending_payment", label: "待付款", Icon: Wallet, n: counts.pending_payment },
    { k: "paid", label: "待发货", Icon: Package, n: counts.paid },
    { k: "shipped", label: "待收货", Icon: Truck, n: counts.shipped },
    { k: "completed", label: "已完成", Icon: Check, n: counts.completed },
    { k: "all", label: "全部订单", Icon: Store, n: counts.all },
  ];

  const closeNickModal = () => {
    if (nickMutation.isPending) return;
    setNickOpen(false);
    setNickError(null);
  };

  const nickMutation = useMutation({
    mutationFn: (nickname: string) => authApi.updateMe({ nickname }),
    onSuccess: (updated) => {
      setUser(updated);
      toast.success("昵称已更新");
      setNickOpen(false);
      setNickError(null);
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === "VALIDATION_ERROR") {
        const fe = fieldErrorsFromDetails(err.details);
        setNickError(fe.nickname || err.message);
      } else if (err?.code === "VALIDATION_ERROR" && err.message) {
        setNickError(err.message);
      } else {
        setNickError(err?.message || "昵称修改失败，请稍后重试");
      }
    },
  });

  const pwdMutation = useMutation({
    mutationFn: (payload: { old_password: string; new_password: string }) => authApi.changePassword(payload),
    onSuccess: () => {
      setPwdOpen(false);
      toast.success("密码已修改，请重新登录");
      logout();
      queryClient.clear();
      navigate("/login", { replace: true });
    },
    onError: (e) => {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === "AUTH_INVALID_CREDENTIALS") {
        setPwdErrors({ oldPwd: err.message || "旧密码不正确" });
      } else if (err?.code === "VALIDATION_ERROR") {
        const fe = fieldErrorsFromDetails(err.details);
        setPwdErrors({
          oldPwd: fe.old_password,
          newPwd: fe.new_password,
        });
      } else if (err?.code === "RATE_LIMITED") {
        toast.error(err.message || "操作过于频繁，请稍后再试");
      } else {
        toast.error(err?.message || "密码修改失败，请稍后重试");
      }
    },
  });

  const openNickModal = () => {
    setNickInput(user?.nickname || "");
    setNickError(null);
    setNickOpen(true);
  };

  const submitNick = (ev?: FormEvent) => {
    ev?.preventDefault();
    if (nickMutation.isPending) return;
    const v = nickInput.trim();
    if (!v) {
      setNickError("昵称不能为空");
      return;
    }
    if (v.length > 30) {
      setNickError("昵称最长 30 字");
      return;
    }
    setNickError(null);
    nickMutation.mutate(v);
  };

  const openPwdModal = () => {
    setOldPwd("");
    setNewPwd("");
    setNewPwd2("");
    setPwdErrors({});
    setPwdOpen(true);
  };

  const closePwdModal = () => {
    if (pwdMutation.isPending) return;
    setPwdOpen(false);
  };

  const submitPwd = (ev?: FormEvent) => {
    ev?.preventDefault();
    if (pwdMutation.isPending) return;
    const e: { oldPwd?: string; newPwd?: string; newPwd2?: string } = {};
    if (!oldPwd) e.oldPwd = "请输入当前密码";
    if (!newPwd) e.newPwd = "请输入新密码";
    else {
      const msg = checkPassword(newPwd);
      if (msg) e.newPwd = msg;
      else if (newPwd === oldPwd) e.newPwd = "新密码不能与当前密码相同";
    }
    if (!newPwd2) e.newPwd2 = "请再次输入新密码";
    else if (newPwd2 !== newPwd) e.newPwd2 = "两次输入的新密码不一致";
    setPwdErrors(e);
    if (Object.keys(e).length > 0) return;
    pwdMutation.mutate({ old_password: oldPwd, new_password: newPwd });
  };

  const confirmLogout = () => {
    setLogoutOpen(false);
    logout();
    queryClient.clear();
    toast.success("已退出登录");
    navigate("/login", { replace: true });
  };

  const initial = (user?.nickname || user?.email || "星").trim().slice(0, 1).toUpperCase() || "星";

  return (
    <div className="container">
      <div className="page-head">
        <h1>我的</h1>
        <p>管理订单、地址与收藏</p>
      </div>

      <div className="profile-card">
        <div className="avatar">{initial}</div>
        <div className="p-main">
          <b>{user?.nickname || "未登录"}</b>
          <span>{user?.email} · 普通用户</span>
        </div>
        <div className="p-stats">
          <button type="button" onClick={() => navigate("/account/favorites")}>
            <b>{favoriteCount}</b>
            <span>我的收藏</span>
          </button>
          <button type="button" onClick={() => navigate("/account/addresses")}>
            <b>{addressCount}</b>
            <span>收货地址</span>
          </button>
        </div>
      </div>

      <div className="account-grid">
        <div>
          <div className="panel">
            <h3>我的订单</h3>
            <div className="order-shortcuts">
              {shortcuts.map((s) => (
                <button
                  key={s.k}
                  type="button"
                  className="osc"
                  onClick={() => navigate(`/orders?status=${s.k}`)}
                >
                  {s.n > 0 && s.k !== "all" && s.k !== "completed" ? <span className="n">{s.n}</span> : null}
                  <s.Icon size={22} />
                  <b>{s.label}</b>
                </button>
              ))}
            </div>
          </div>

          <div className="panel" style={{ marginTop: 16 }}>
            <h3>常用功能</h3>
            <div className="menu-list">
              <button type="button" className="menu-item" onClick={() => navigate("/orders")}>
                <span className="m-ico">
                  <Box size={18} />
                </span>
                <span>我的订单</span>
                <span className="m-sub">
                  全部订单 <ChevronRight size={14} />
                </span>
              </button>
              <button type="button" className="menu-item" onClick={() => navigate("/account/addresses")}>
                <span className="m-ico">
                  <MapPin size={18} />
                </span>
                <span>收货地址</span>
                <span className="m-sub">
                  {addressCount} 个地址 <ChevronRight size={14} />
                </span>
              </button>
              <button type="button" className="menu-item" onClick={() => navigate("/account/favorites")}>
                <span className="m-ico">
                  <Heart size={18} />
                </span>
                <span>我的收藏</span>
                <span className="m-sub">
                  {favoriteCount} 件 <ChevronRight size={14} />
                </span>
              </button>
              <button type="button" className="menu-item" onClick={() => navigate("/presale?tab=notice")}>
                <span className="m-ico">
                  <Clock size={18} />
                </span>
                <span>预售说明</span>
                <span className="m-sub">
                  <ChevronRight size={14} />
                </span>
              </button>
            </div>
          </div>
        </div>

        <div>
          <div className="panel">
            <h3>账户设置</h3>
            <div className="menu-list">
              <button type="button" className="menu-item" onClick={openNickModal}>
                <span className="m-ico">
                  <Pencil size={18} />
                </span>
                <span>修改昵称</span>
                <span className="m-sub">
                  <ChevronRight size={14} />
                </span>
              </button>
              <button type="button" className="menu-item" onClick={openPwdModal}>
                <span className="m-ico">
                  <Lock size={18} />
                </span>
                <span>修改密码</span>
                <span className="m-sub">
                  <ChevronRight size={14} />
                </span>
              </button>
            </div>
          </div>

          <div className="account-tip">
            <Info size={16} />
            <span>演示环境：登录状态保存在当前浏览器本地，支付、物流与退款均为模拟流程。</span>
          </div>

          <button
            type="button"
            className="btn btn-outline btn-block"
            style={{ marginTop: 14, color: "#B42328", borderColor: "#F3C9CB" }}
            onClick={() => setLogoutOpen(true)}
          >
            <LogOut size={16} /> 退出登录
          </button>
        </div>
      </div>

      <Modal
        open={nickOpen}
        onClose={closeNickModal}
        title="修改昵称"
        footer={
          <>
            <button type="button" className="btn btn-outline btn-sm" onClick={closeNickModal} disabled={nickMutation.isPending}>
              取消
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => submitNick()} disabled={nickMutation.isPending}>
              {nickMutation.isPending ? <Spinner className="h-4 w-4" /> : "保存"}
            </button>
          </>
        }
      >
        <form onSubmit={submitNick}>
          <div className="form-row" style={{ marginBottom: 0 }}>
            <label htmlFor="mnick">昵称（1–30 字）</label>
            <input
              className={`ipt${nickError ? " err" : ""}`}
              id="mnick"
              maxLength={30}
              value={nickInput}
              onChange={(e) => {
                setNickInput(e.target.value);
                if (nickError) setNickError(null);
              }}
            />
            {nickError && <div className="err-msg" style={{ color: "var(--danger)" }}>{nickError}</div>}
          </div>
          <button type="submit" style={{ display: "none" }} aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      <Modal
        open={pwdOpen}
        onClose={closePwdModal}
        title="修改密码"
        footer={
          <>
            <button type="button" className="btn btn-outline btn-sm" onClick={closePwdModal} disabled={pwdMutation.isPending}>
              取消
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => submitPwd()} disabled={pwdMutation.isPending}>
              {pwdMutation.isPending ? <Spinner className="h-4 w-4" /> : "确认修改"}
            </button>
          </>
        }
      >
        <form onSubmit={submitPwd}>
          <div className={`form-row${pwdErrors.oldPwd ? " has-err" : ""}`}>
            <label htmlFor="oldPwd">当前密码</label>
            <input
              className={`ipt${pwdErrors.oldPwd ? " err" : ""}`}
              id="oldPwd"
              type="password"
              autoComplete="current-password"
              placeholder="请输入当前密码"
              value={oldPwd}
              onChange={(e) => {
                setOldPwd(e.target.value);
                if (pwdErrors.oldPwd) setPwdErrors((p) => ({ ...p, oldPwd: undefined }));
              }}
            />
            <div className="err-msg">{pwdErrors.oldPwd}</div>
          </div>
          <div className={`form-row${pwdErrors.newPwd ? " has-err" : ""}`}>
            <label htmlFor="newPwd">新密码</label>
            <input
              className={`ipt${pwdErrors.newPwd ? " err" : ""}`}
              id="newPwd"
              type="password"
              autoComplete="new-password"
              placeholder="8–32 位，同时包含字母和数字"
              value={newPwd}
              onChange={(e) => {
                setNewPwd(e.target.value);
                if (pwdErrors.newPwd) setPwdErrors((p) => ({ ...p, newPwd: undefined }));
              }}
            />
            <div className="err-msg">{pwdErrors.newPwd}</div>
          </div>
          <div className={`form-row${pwdErrors.newPwd2 ? " has-err" : ""}`} style={{ marginBottom: 8 }}>
            <label htmlFor="newPwd2">确认新密码</label>
            <input
              className={`ipt${pwdErrors.newPwd2 ? " err" : ""}`}
              id="newPwd2"
              type="password"
              autoComplete="new-password"
              placeholder="再次输入新密码"
              value={newPwd2}
              onChange={(e) => {
                setNewPwd2(e.target.value);
                if (pwdErrors.newPwd2) setPwdErrors((p) => ({ ...p, newPwd2: undefined }));
              }}
            />
            <div className="err-msg">{pwdErrors.newPwd2}</div>
          </div>
          <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.7 }}>
            修改成功后旧登录状态失效，需要使用新密码重新登录。
          </p>
          <button type="submit" style={{ display: "none" }} aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      <ConfirmDialog
        open={logoutOpen}
        title="退出登录"
        description="退出后将回到登录页，本地游客购物车不会保留。确定退出吗？"
        confirmText="退出登录"
        danger
        onConfirm={confirmLogout}
        onCancel={() => setLogoutOpen(false)}
      />
    </div>
  );
}
