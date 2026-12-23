import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { ApiError } from "@/api/http";
import { addressApi } from "@/api/addresses";
import { ConfirmDialog, EmptyState, ErrorBlock, Skeleton } from "@/components/ui";
import { AddressFormSheet } from "@/components/storefront/AddressFormSheet";
import { toast } from "@/stores/toast";
import type { Address } from "@/types";

export function AddressesPage() {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Address | null>(null);
  const [deleting, setDeleting] = useState<Address | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: addresses, isLoading, isError, refetch } = useQuery({
    queryKey: ["addresses"],
    queryFn: addressApi.list,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["addresses"] });

  const setDefault = async (addr: Address) => {
    if (busy) return;
    setBusy(true);
    try {
      await addressApi.setDefault(addr.id);
      await refresh();
      toast.success("已设为默认地址");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "设置失败，请重试");
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      await addressApi.remove(deleting.id);
      setDeleting(null);
      await refresh();
      toast.success("地址已删除");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "删除失败，请重试");
      setDeleting(null);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-4 sm:px-6 sm:py-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">收货地址</h1>
        <span className="text-xs text-ink-muted">{addresses ? `${addresses.length}/20` : ""}</span>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : isError ? (
        <ErrorBlock message="地址加载失败" onRetry={() => void refetch()} />
      ) : !addresses || addresses.length === 0 ? (
        <EmptyState
          icon={<MapPin className="h-8 w-8" />}
          title="还没有收货地址"
          description="添加地址后，结算时可以直接选择"
          action={
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              新增收货地址
            </button>
          }
        />
      ) : (
        <>
          <div className="space-y-3">
            {addresses.map((addr) => (
              <div key={addr.id} className="card p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{addr.receiver_name}</span>
                  <span className="text-sm text-ink-muted">{addr.phone}</span>
                  {addr.is_default && <span className="chip bg-brand-soft text-brand">默认</span>}
                </div>
                <div className="mt-1.5 text-sm leading-6 text-ink-muted">
                  {addr.province}
                  {addr.city}
                  {addr.district} {addr.detail}
                  {addr.postal_code ? `（邮编 ${addr.postal_code}）` : ""}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
                  {!addr.is_default && (
                    <button
                      type="button"
                      className="btn min-h-[34px] px-3 text-xs text-ink-muted hover:bg-page hover:text-brand"
                      disabled={busy}
                      onClick={() => void setDefault(addr)}
                    >
                      <Star className="h-3.5 w-3.5" />
                      设为默认
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn min-h-[34px] border border-line px-3 text-xs hover:bg-page"
                    onClick={() => {
                      setEditing(addr);
                      setFormOpen(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    编辑
                  </button>
                  <button
                    type="button"
                    className="btn min-h-[34px] border border-line px-3 text-xs text-danger hover:bg-red-50"
                    onClick={() => setDeleting(addr)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="btn-outline mt-4 w-full"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            新增收货地址
          </button>
        </>
      )}

      <AddressFormSheet
        open={formOpen}
        initial={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={() => {
          setFormOpen(false);
          setEditing(null);
          void refresh();
        }}
      />

      <ConfirmDialog
        open={!!deleting}
        title="删除收货地址"
        description={
          deleting
            ? `确定删除「${deleting.receiver_name} ${deleting.phone}」这条地址吗？已下单的订单不受影响。`
            : ""
        }
        confirmText="确认删除"
        danger
        loading={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
