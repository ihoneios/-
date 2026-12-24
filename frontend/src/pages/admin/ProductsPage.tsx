import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Input,
  Select,
  Table,
  Tag,
  type TableProps,
} from "antd";
import { PlusOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminCatalogApi } from "@/api/adminCatalog";
import { adminProductApi } from "@/api/adminProducts";
import { adminMsg } from "@/app/admin";
import {
  AdminPageHead,
  AdminThumb,
  SaleModeTag,
  emptyText,
  errorText,
} from "@/components/admin/AdminShared";
import { PRODUCT_STATUS_LABEL } from "@/lib/constants";
import { formatYuan } from "@/lib/money";
import { formatDateTime, formatShortDateTime } from "@/lib/time";
import type {
  AdminProductListItem,
  AdminProductQuery,
  ProductStatus,
  SaleMode,
} from "@/types";

const PAGE_SIZE = 8;

const STATUS_DOT: Record<ProductStatus, string> = {
  on_sale: "adm-dot-green",
  off_sale: "adm-dot-gray",
  draft: "adm-dot-orange",
};

function detailMsgs(err: ApiError): string[] {
  if (!Array.isArray(err.details)) return [];
  return err.details
    .map((d) => {
      if (d && typeof d === "object") {
        const rec = d as Record<string, unknown>;
        return String(rec.msg ?? "");
      }
      return "";
    })
    .filter(Boolean);
}

function StockCell({ item }: { item: AdminProductListItem }) {
  if (item.has_unlimited) return <Tag color="cyan">不限</Tag>;
  if (item.sold_out) return <Tag color="red">已售罄</Tag>;
  if (item.low_stock) {
    return (
      <span style={{ whiteSpace: "nowrap" }}>
        <b style={{ color: "#d46b08" }} className="adm-mono">
          {item.total_stock}
        </b>
        <Tag color="orange" style={{ marginInlineStart: 6 }}>
          低库存
        </Tag>
      </span>
    );
  }
  return <span className="adm-mono">{item.total_stock}</span>;
}

export function ProductsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { modal } = AntdApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const keyword = searchParams.get("keyword") ?? "";
  const status = (searchParams.get("status") ?? "") as ProductStatus | "";
  const categoryId = searchParams.get("category_id") ?? "";
  const saleMode = (searchParams.get("sale_mode") ?? "") as SaleMode | "";
  const stockWarning = searchParams.get("stock_warning") === "true";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  const [draft, setDraft] = useState({ keyword, status, categoryId, saleMode });
  useEffect(() => {
    setDraft({ keyword, status, categoryId, saleMode });
  }, [keyword, status, categoryId, saleMode]);

  const updateParams = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete("page");
    setSearchParams(next);
  };

  const queryParams = useMemo<AdminProductQuery>(() => {
    const p: AdminProductQuery = { page, page_size: PAGE_SIZE };
    if (keyword) p.keyword = keyword;
    if (status) p.status = status;
    if (categoryId) p.category_id = Number(categoryId);
    if (saleMode) p.sale_mode = saleMode;
    if (stockWarning) p.stock_warning = true;
    return p;
  }, [page, keyword, status, categoryId, saleMode, stockWarning]);

  const listQuery = useQuery({
    queryKey: ["admin", "products", queryParams],
    queryFn: () => adminProductApi.list(queryParams),
  });
  const data = listQuery.data;

  const categoriesQuery = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: adminCatalogApi.categories,
  });

  const categoryOptions = useMemo(() => {
    const all = categoriesQuery.data ?? [];
    const tops = all
      .filter((c) => c.parent_id === null)
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const options: { value: number; label: string }[] = [];
    const used = new Set<number>();
    for (const top of tops) {
      options.push({ value: top.id, label: top.is_active ? top.name : `${top.name}（已停用）` });
      used.add(top.id);
      const children = all
        .filter((c) => c.parent_id === top.id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
      for (const ch of children) {
        options.push({
          value: ch.id,
          label: `　└ ${ch.name}${ch.is_active ? "" : "（已停用）"}`,
        });
        used.add(ch.id);
      }
    }
    for (const c of all) {
      if (!used.has(c.id)) {
        options.push({ value: c.id, label: c.name });
      }
    }
    return options;
  }, [categoriesQuery.data]);

  const hasFilter =
    !!keyword || !!status || !!categoryId || !!saleMode || stockWarning;

  const submitFilters = () => {
    updateParams({
      keyword: draft.keyword.trim() || null,
      status: draft.status || null,
      category_id: draft.categoryId || null,
      sale_mode: draft.saleMode || null,
    });
  };

  const resetFilters = () => {
    setDraft({ keyword: "", status: "", categoryId: "", saleMode: "" });
    setSearchParams({});
  };

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "products"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] }),
    ]);
  };

  const confirmOnSale = (p: AdminProductListItem) => {
    modal.confirm({
      title: "上架商品",
      content: `确定上架「${p.title}」吗？上架后前台可见并可购买（需至少 1 张商品图、1 个启用的 SKU，且分类处于启用状态）。`,
      okText: "确认上架",
      cancelText: "取消",
      onOk: async () => {
        try {
          await adminProductApi.updateStatus(p.id, "on_sale");
          adminMsg.success("商品已上架");
          await refresh();
        } catch (e) {
          if (e instanceof ApiError && e.code === "VALIDATION_ERROR") {
            const msgs = detailMsgs(e);
            modal.error({
              title: "上架校验未通过",
              okText: "知道了",
              content: (
                <div style={{ fontSize: 13, lineHeight: 1.9 }}>
                  {msgs.length > 0 ? (
                    <ul style={{ margin: "4px 0 8px", paddingLeft: 18 }}>
                      {msgs.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  ) : (
                    <div style={{ margin: "4px 0 8px" }}>{e.message}</div>
                  )}
                  <div style={{ color: "rgba(0,0,0,.45)" }}>
                    请前往编辑页补全后再上架。
                  </div>
                </div>
              ),
            });
          } else {
            adminMsg.error(errorText(e, "上架失败，请稍后重试"));
          }
          await refresh();
        }
      },
    });
  };

  const confirmOffSale = (p: AdminProductListItem) => {
    modal.confirm({
      title: "下架商品",
      content: `确定下架「${p.title}」吗？下架后前台将不可见，购物车中对应商品会失效。`,
      okText: "确认下架",
      okButtonProps: { danger: true },
      cancelText: "取消",
      onOk: async () => {
        try {
          await adminProductApi.updateStatus(p.id, "off_sale");
          adminMsg.success("商品已下架");
          await refresh();
        } catch (e) {
          adminMsg.error(errorText(e, "下架失败，请稍后重试"));
          await refresh();
        }
      },
    });
  };

  const confirmDelete = (p: AdminProductListItem) => {
    modal.confirm({
      title: "删除商品",
      content: `确定删除草稿商品「${p.title}」吗？删除后不可恢复；若商品已被订单引用则无法删除。`,
      okText: "确认删除",
      okButtonProps: { danger: true },
      cancelText: "取消",
      onOk: async () => {
        try {
          await adminProductApi.remove(p.id);
          adminMsg.success("商品已删除");
          await refresh();
        } catch (e) {
          adminMsg.error(errorText(e, "删除失败，请稍后重试"));
          await refresh();
        }
      },
    });
  };

  const columns: TableProps<AdminProductListItem>["columns"] = [
    {
      title: "封面",
      dataIndex: "cover_url",
      width: 70,
      render: (_: unknown, p) => (
        <Link to={`/admin/products/${p.id}/edit`} aria-label={`编辑 ${p.title}`}>
          <AdminThumb src={p.cover_url} alt={p.title} size={44} />
        </Link>
      ),
    },
    {
      title: "商品名称",
      dataIndex: "title",
      render: (_: unknown, p) => (
        <div style={{ minWidth: 180, maxWidth: 300 }}>
          <Link
            to={`/admin/products/${p.id}/edit`}
            className="adm-cell-title"
            style={{ color: "rgba(0,0,0,.88)" }}
            title={p.title}
          >
            {p.title}
          </Link>
          {p.subtitle ? <div className="adm-cell-sub">{p.subtitle}</div> : null}
        </div>
      ),
    },
    {
      title: "分类",
      dataIndex: ["category", "name"],
      width: 108,
      render: (_: unknown, p) => (
        <span style={{ fontSize: 13 }}>{p.category?.name ?? "—"}</span>
      ),
    },
    {
      title: "售卖方式",
      dataIndex: "sale_mode",
      width: 138,
      render: (_: unknown, p) => (
        <div>
          <div className="adm-cell-tags">
            <SaleModeTag mode={p.sale_mode} ended={p.presale_ended} />
          </div>
          {p.sale_mode === "presale" && p.presale_end_at ? (
            <div className="adm-cell-sub">
              截单 {formatShortDateTime(p.presale_end_at)}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: "价格",
      dataIndex: "price_min",
      width: 108,
      render: (_: unknown, p) => (
        <span style={{ fontWeight: 500, whiteSpace: "nowrap" }} className="adm-mono">
          {p.price_min !== p.price_max ? `${formatYuan(p.price_min)} 起` : formatYuan(p.price_min)}
        </span>
      ),
    },
    {
      title: "库存",
      dataIndex: "total_stock",
      width: 118,
      render: (_: unknown, p) => <StockCell item={p} />,
    },
    {
      title: "销量",
      dataIndex: "sales_count",
      width: 68,
      render: (v: number) => <span className="adm-mono">{v}</span>,
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 88,
      render: (_: unknown, p) => (
        <span style={{ fontSize: 13, whiteSpace: "nowrap" }}>
          <i className={`adm-dot ${STATUS_DOT[p.status]}`} />
          {PRODUCT_STATUS_LABEL[p.status]}
        </span>
      ),
    },
    {
      title: "更新时间",
      dataIndex: "updated_at",
      width: 146,
      render: (v: string) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 148,
      render: (_: unknown, p) => (
        <div className="adm-ops">
          <Button type="link" size="small" onClick={() => navigate(`/admin/products/${p.id}/edit`)}>
            编辑
          </Button>
          {p.status === "on_sale" ? (
            <Button
              type="link"
              size="small"
              style={{ color: "#d46b08" }}
              onClick={() => confirmOffSale(p)}
            >
              下架
            </Button>
          ) : (
            <Button
              type="link"
              size="small"
              style={{ color: "#389e0d" }}
              onClick={() => confirmOnSale(p)}
            >
              上架
            </Button>
          )}
          {p.status === "draft" ? (
            <Button type="link" size="small" danger onClick={() => confirmDelete(p)}>
              删除
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div>
      <AdminPageHead
        title="商品管理"
        sub="维护商品信息、预售截单与规格 SKU；支持按分类、状态、售卖方式筛选"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate("/admin/products/new")}
          >
            新增商品
          </Button>
        }
      />

      <Card className="adm-card" styles={{ body: { padding: 16 } }}>
        <div className="adm-toolbar" style={{ marginBottom: 14 }}>
          <div className="adm-field" style={{ flex: "1 1 220px", maxWidth: 300 }}>
            <label>关键词</label>
            <Input
              allowClear
              maxLength={60}
              placeholder="标题 / 社团"
              prefix={<SearchOutlined style={{ color: "rgba(0,0,0,.25)" }} />}
              value={draft.keyword}
              onChange={(e) => setDraft((d) => ({ ...d, keyword: e.target.value }))}
              onPressEnter={submitFilters}
            />
          </div>
          <div className="adm-field" style={{ width: 190 }}>
            <label>分类</label>
            <Select
              allowClear
              placeholder="全部分类"
              value={draft.categoryId ? Number(draft.categoryId) : undefined}
              options={categoryOptions}
              loading={categoriesQuery.isLoading}
              onChange={(v) => setDraft((d) => ({ ...d, categoryId: v ? String(v) : "" }))}
              style={{ width: "100%" }}
            />
          </div>
          <div className="adm-field" style={{ width: 130 }}>
            <label>状态</label>
            <Select
              value={draft.status}
              style={{ width: "100%" }}
              onChange={(v) => setDraft((d) => ({ ...d, status: v as ProductStatus | "" }))}
              options={[
                { value: "", label: "全部" },
                { value: "on_sale", label: "在售" },
                { value: "off_sale", label: "已下架" },
                { value: "draft", label: "草稿" },
              ]}
            />
          </div>
          <div className="adm-field" style={{ width: 130 }}>
            <label>售卖方式</label>
            <Select
              value={draft.saleMode}
              style={{ width: "100%" }}
              onChange={(v) => setDraft((d) => ({ ...d, saleMode: v as SaleMode | "" }))}
              options={[
                { value: "", label: "全部" },
                { value: "presale", label: "预售" },
                { value: "in_stock", label: "现货" },
              ]}
            />
          </div>
          <Button type="primary" icon={<SearchOutlined />} onClick={submitFilters}>
            查询
          </Button>
          <Button icon={<ReloadOutlined />} onClick={resetFilters} disabled={!hasFilter && !draft.keyword}>
            重置
          </Button>
        </div>

        {stockWarning ? (
          <div style={{ marginBottom: 12 }}>
            <Tag
              color="orange"
              closable
              onClose={() => updateParams({ stock_warning: null })}
            >
              仅看低库存 / 售罄（来自数据看板）
            </Tag>
          </div>
        ) : null}

        {listQuery.isError ? (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message="商品列表加载失败"
            description={errorText(listQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void listQuery.refetch()}>
                重试
              </Button>
            }
          />
        ) : null}

        <Table<AdminProductListItem>
          rowKey="id"
          size="middle"
          loading={listQuery.isLoading || listQuery.isFetching}
          columns={columns}
          dataSource={data?.items ?? []}
          scroll={{ x: 1120 }}
          locale={{
            emptyText: emptyText(
              hasFilter ? "没有符合条件的商品" : "还没有商品，点击右上角「新增商品」创建",
              hasFilter ? "试试调整筛选条件" : undefined,
            ),
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: data?.total ?? 0,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 件商品`,
            onChange: (p) => updateParams({ page: p > 1 ? String(p) : null }, false),
          }}
        />
      </Card>
    </div>
  );
}
