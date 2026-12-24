import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Check, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { addressApi } from "@/api/addresses";
import { AddressFormSheet } from "@/components/storefront/AddressFormSheet";
import { ConfirmDialog, ErrorBlock, Skeleton } from "@/components/ui";
import { toast } from "@/stores/toast";
import type { Address } from "@/types";

export function AddressesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Address | null>(null);
  const [deleting, setDeleting] = useState<Address | null>(null);

  const addressesQuery = useQuery({
    queryKey: ["addresses"],
    queryFn: addressApi.list,
    staleTime: 30_000,
  });

  const setDefaultMutation = useMutation({
    mutationFn: (id: number) => addressApi.setDefault(id),
    onSuccess: () => {
      toast.success("已设为默认地址");
      void queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : "设置默认地址失败，请稍后重试");
      void queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (id: number) => addressApi.remove(id),
    onSuccess: () => {
      setDeleting(null);
      toast.success("地址已删除");
      void queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (e) => {
      const err = e instanceof ApiError ? e : null;
      toast.error(err?.message || "删除地址失败，请稍后重试");
      if (err?.code === "ADDRESS_NOT_FOUND") {
        setDeleting(null);
        void queryClient.invalidateQueries({ queryKey: ["addresses"] });
      }
    },
  });

  const openCreate = () => {
    setEditing(null);
    setSheetOpen(true);
  };
  const openEdit = (addr: Address) => {
    setEditing(addr);
    setSheetOpen(true);
  };

  const list = [...(addressesQuery.data ?? [])].sort(
    (a, b) => Number(b.is_default) - Number(a.is_default) || b.id - a.id,
  );

  return (
    <div className="container">
      <div className="crumb">
        <a href="/account">我的</a>
        <span aria-hidden="true">/</span>
        <span>收货地址</span>
      </div>
      <div
        className="page-head"
        style={{
          paddingTop: 0,
          display: "flex",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h1>收货地址</h1>
          <p>最多可保存 20 个地址；删除默认地址后，剩余地址中最近更新的一条自动成为默认</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus size={15} /> 新增地址
        </button>
      </div>

      {addressesQuery.isLoading ? (
        <div className="addr-grid">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-[170px] w-full rounded-[18px]" />
          ))}
        </div>
      ) : addressesQuery.isError ? (
        <ErrorBlock
          message="收货地址加载失败，请稍后重试"
          onRetry={() => void addressesQuery.refetch()}
        />
      ) : list.length === 0 ? (
        <div className="empty">
          <div className="e-ico">
            <MapPin size={34} />
          </div>
          <b>还没有收货地址</b>
          <p>添加一个常用地址，下单更省事</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            新增地址
          </button>
        </div>
      ) : (
        <div className="addr-grid">
          {list.map((a) => (
            <div className={clsx("addr-card", a.is_default && "default")} key={a.id}>
              <div className="ac-top">
                <b>{a.receiver_name}</b>
                <span className="ac-phone">{a.phone}</span>
                {a.is_default && <span className="tag tag-purple">默认地址</span>}
              </div>
              <div className="ac-addr">
                {a.province} {a.city} {a.district} {a.detail}
              </div>
              <div className="ac-ops">
                <button type="button" onClick={() => openEdit(a)}>
                  <Pencil size={14} /> 编辑
                </button>
                {!a.is_default && (
                  <button
                    type="button"
                    disabled={setDefaultMutation.isPending}
                    onClick={() => setDefaultMutation.mutate(a.id)}
                  >
                    <Check size={14} /> 设为默认
                  </button>
                )}
                <button
                  type="button"
                  className="danger"
                  style={{ marginLeft: "auto" }}
                  onClick={() => setDeleting(a)}
                >
                  <Trash2 size={14} /> 删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ textAlign: "center", marginTop: 8 }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate("/account")}>
          返回我的
        </button>
      </div>

      <AddressFormSheet
        open={sheetOpen}
        initial={editing}
        onClose={() => setSheetOpen(false)}
        onSaved={() => {
          setSheetOpen(false);
          setEditing(null);
          void queryClient.invalidateQueries({ queryKey: ["addresses"] });
        }}
      />

      <ConfirmDialog
        open={!!deleting}
        title="删除收货地址"
        description={
          deleting
            ? `确定删除「${deleting.receiver_name} ${deleting.province} ${deleting.city} ${deleting.district} ${deleting.detail}」这个地址吗？删除后不可恢复。`
            : undefined
        }
        confirmText="删除地址"
        danger
        loading={removeMutation.isPending}
        onConfirm={() => {
          if (deleting) removeMutation.mutate(deleting.id);
        }}
        onCancel={() => {
          if (!removeMutation.isPending) setDeleting(null);
        }}
      />
    </div>
  );
}
