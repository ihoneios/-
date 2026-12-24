import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  Table,
  Tag,
  type TableProps,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminCatalogApi } from "@/api/adminCatalog";
import { adminMsg } from "@/app/admin";
import { AdminPageHead, errorText } from "@/components/admin/AdminShared";
import { formatDateTime } from "@/lib/time";
import type { CategoryAdmin } from "@/types";

interface CategoryFormValues {
  name: string;
  parent_id?: number | null;
  sort_order: number;
  is_active: boolean;
}

export function CategoriesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { modal } = AntdApp.useApp();
  const [form] = Form.useForm<CategoryFormValues>();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryAdmin | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: adminCatalogApi.categories,
  });
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["admin", "categories"] });

  /** 排序：一级按 sort_order、id 升序，子级紧跟其父级并同样排序 */
  const ordered = useMemo(() => {
    const parents = categories
      .filter((c) => c.parent_id === null)
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const result: { row: CategoryAdmin; isChild: boolean }[] = [];
    for (const p of parents) {
      result.push({ row: p, isChild: false });
      const children = categories
        .filter((c) => c.parent_id === p.id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
      for (const ch of children) result.push({ row: ch, isChild: true });
    }
    // 兜底：父级缺失/被过滤的分类也列出来
    const seen = new Set(result.map((x) => x.row.id));
    for (const c of categories) {
      if (!seen.has(c.id)) result.push({ row: c, isChild: c.parent_id !== null });
    }
    return result;
  }, [categories]);

  const parentOptions = useMemo(
    () =>
      categories
        .filter((c) => c.parent_id === null && c.is_active && c.id !== editing?.id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
        .map((c) => ({ value: c.id, label: c.name })),
    [categories, editing],
  );

  const openCreate = () => {
    setEditing(null);
    setFormErrors({});
    form.setFieldsValue({ name: "", parent_id: null, sort_order: 0, is_active: true });
    setModalOpen(true);
  };

  const openEdit = (c: CategoryAdmin) => {
    setEditing(c);
    setFormErrors({});
    form.setFieldsValue({
      name: c.name,
      parent_id: c.parent_id,
      sort_order: c.sort_order,
      is_active: c.is_active,
    });
    setModalOpen(true);
  };

  const submit = async () => {
    let values: CategoryFormValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    if (saving) return;
    setSaving(true);
    setFormErrors({});
    const payload = {
      name: values.name.trim(),
      parent_id: values.parent_id ?? null,
      sort_order: values.sort_order ?? 0,
      is_active: values.is_active,
    };
    try {
      if (editing) {
        await adminCatalogApi.updateCategory(editing.id, payload);
        adminMsg.success("分类已更新");
      } else {
        await adminCatalogApi.createCategory(payload);
        adminMsg.success("分类已新增");
      }
      setModalOpen(false);
      await invalidate();
    } catch (e) {
      const fieldErrs: Record<string, string> = {};
      if (e instanceof ApiError) {
        if (e.code === "CATEGORY_NAME_EXISTS") fieldErrs.name = "同级分类名称已存在，请换一个";
        else if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details)) {
          for (const item of e.details) {
            if (item && typeof item === "object") {
              const rec = item as Record<string, unknown>;
              const field = String(rec.field ?? "");
              const msg = String(rec.msg ?? "");
              if (field && msg && !fieldErrs[field]) fieldErrs[field] = msg;
            }
          }
        }
      }
      if (Object.keys(fieldErrs).length > 0) {
        setFormErrors(fieldErrs);
      } else {
        adminMsg.error(errorText(e, "保存分类失败"));
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (c: CategoryAdmin, next: boolean) => {
    setTogglingId(c.id);
    try {
      await adminCatalogApi.updateCategory(c.id, { is_active: next });
      adminMsg.success(
        next
          ? `已启用分类「${c.name}」，前台入口与筛选恢复展示`
          : `已停用分类「${c.name}」，前台入口与筛选隐藏，商品状态不变`,
      );
      await invalidate();
    } catch (e) {
      adminMsg.error(errorText(e, "切换分类状态失败"));
    } finally {
      setTogglingId(null);
    }
  };

  const remove = (c: CategoryAdmin) => {
    if (c.product_count > 0) {
      modal.info({
        title: "无法删除分类",
        content: `分类「${c.name}」下还有 ${c.product_count} 个商品（含草稿与已下架），请先将这些商品移到其他分类或删除后再删除分类。`,
        okText: "知道了",
      });
      return;
    }
    modal.confirm({
      title: "删除分类",
      content: `确定删除分类「${c.name}」吗？删除后不可恢复，前台对应入口与筛选将移除。`,
      okText: "删除",
      cancelText: "取消",
      okType: "danger",
      onOk: async () => {
        try {
          await adminCatalogApi.deleteCategory(c.id);
          adminMsg.success("分类已删除");
          await invalidate();
        } catch (e) {
          if (e instanceof ApiError && (e.code === "CATEGORY_HAS_CHILDREN" || e.code === "CATEGORY_HAS_PRODUCTS")) {
            modal.info({ title: "无法删除分类", content: e.message, okText: "知道了" });
          } else {
            adminMsg.error(errorText(e, "删除分类失败"));
            throw e;
          }
        }
      },
    });
  };

  const columns: TableProps<CategoryAdmin>["columns"] = [
    {
      title: "分类名称",
      key: "name",
      render: (_, c) => {
        const isChild = c.parent_id !== null;
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, paddingLeft: isChild ? 18 : 0 }}>
            {isChild && <span style={{ color: "rgba(0,0,0,.25)" }}>└</span>}
            <span style={{ fontWeight: 500 }}>{c.name}</span>
          </span>
        );
      },
    },
    {
      title: "层级",
      key: "level",
      width: 90,
      render: (_, c) =>
        c.level === 2 ? <Tag color="purple">二级</Tag> : <Tag color="blue">一级</Tag>,
    },
    {
      title: "排序值",
      dataIndex: "sort_order",
      width: 90,
      render: (v: number) => <span className="adm-mono">{v}</span>,
    },
    {
      title: "状态",
      key: "is_active",
      width: 148,
      render: (_, c) => (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Switch
            size="small"
            checked={c.is_active}
            loading={togglingId === c.id}
            aria-label={`${c.is_active ? "停用" : "启用"}分类 ${c.name}`}
            onChange={(checked) => void toggleActive(c, checked)}
          />
          {c.is_active ? (
            <span style={{ color: "#389e0d", fontSize: 12.5 }}>
              <i className="adm-dot adm-dot-green" />
              启用
            </span>
          ) : (
            <span style={{ color: "rgba(0,0,0,.45)", fontSize: 12.5 }}>
              <i className="adm-dot adm-dot-gray" />
              停用
            </span>
          )}
        </span>
      ),
    },
    {
      title: "商品数",
      dataIndex: "product_count",
      width: 100,
      render: (v: number, c) => (
        <button
          type="button"
          className="adm-link"
          style={{ border: "none", background: "none", padding: 0, font: "inherit", cursor: "pointer" }}
          onClick={() => navigate(`/admin/products?category_id=${c.id}`)}
        >
          {v} 个
        </button>
      ),
    },
    {
      title: "创建时间",
      dataIndex: "created_at",
      width: 160,
      render: (v: string) => (
        <span className="adm-mono" style={{ fontSize: 12.5, color: "rgba(0,0,0,.65)" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "操作",
      key: "ops",
      width: 130,
      render: (_, c) => (
        <div className="adm-ops">
          <Button type="link" size="small" onClick={() => openEdit(c)}>
            编辑
          </Button>
          <Button type="link" size="small" danger onClick={() => remove(c)}>
            删除
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <AdminPageHead
        title="分类管理"
        sub="维护两级分类：名称、上级分类、排序与启停。停用后前台入口隐藏，但不会改变该分类下商品的状态"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增分类
          </Button>
        }
      />

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="分类为两级结构（数据库 v3.0）：一级分类用于首页入口与筛选分组，商品只能挂在叶子分类（没有子分类的一级分类，或二级分类）；有子分类或仍有商品的分类不可删除；停用不影响商品状态但前台隐藏入口与筛选。"
      />

      <Card
        className="adm-card"
        title="分类列表"
        extra={<span className="adm-card-extra-muted">共 {categories.length} 个分类</span>}
      >
        <Table<CategoryAdmin>
          rowKey="id"
          columns={columns}
          dataSource={ordered.map((x) => x.row)}
          loading={categoriesQuery.isLoading}
          pagination={false}
          scroll={{ x: 860 }}
          locale={{
            emptyText: (
              <div className="adm-empty-box">
                <div style={{ color: "rgba(0,0,0,.65)" }}>暂无分类</div>
                <div style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", marginTop: 4 }}>
                  点击右上角「新增分类」创建第一个分类
                </div>
              </div>
            ),
          }}
        />
      </Card>

      <Modal
        open={modalOpen}
        title={editing ? "编辑分类" : "新增分类"}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        onOk={() => void submit()}
        onCancel={() => {
          if (!saving) setModalOpen(false);
        }}
        destroyOnHidden
        width={480}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 14 }}
          message="上级分类留空即为一级分类；二级分类必须挂在启用中的一级分类下。分类名称同级唯一，最多 30 字。"
        />
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item
            label="上级分类"
            name="parent_id"
            validateStatus={formErrors.parent_id ? "error" : undefined}
            help={formErrors.parent_id}
          >
            <Select
              allowClear
              placeholder="留空为一级分类"
              options={parentOptions}
              optionFilterProp="label"
              showSearch
            />
          </Form.Item>
          <Form.Item
            label="分类名称"
            name="name"
            validateStatus={formErrors.name ? "error" : undefined}
            help={formErrors.name}
            rules={[
              { required: true, whitespace: true, message: "请输入分类名称" },
              { max: 30, message: "分类名称最多 30 字" },
            ]}
          >
            <Input maxLength={30} placeholder="如：徽章挂件" showCount />
          </Form.Item>
          <Form.Item
            label="排序值"
            name="sort_order"
            extra="0–9999，数值越小越靠前；同值按 ID 升序"
            validateStatus={formErrors.sort_order ? "error" : undefined}
            help={formErrors.sort_order}
            rules={[
              { required: true, message: "请输入排序值" },
              { type: "number", min: 0, max: 9999, message: "排序值须为 0–9999 的整数" },
            ]}
          >
            <InputNumber min={0} max={9999} precision={0} style={{ width: "100%" }} placeholder="0–9999" />
          </Form.Item>
          <Form.Item
            label="状态"
            name="is_active"
            valuePropName="checked"
            validateStatus={formErrors.is_active ? "error" : undefined}
            help={formErrors.is_active}
            extra="停用后前台分类入口、筛选与商品编辑页下拉隐藏；商品状态不变"
          >
            <Switch checkedChildren="启用" unCheckedChildren="停用" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
