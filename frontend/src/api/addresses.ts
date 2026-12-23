import { api } from "@/api/http";
import type { Address, AddressInput } from "@/types";

export const addressApi = {
  list: () => api.get<Address[]>("/addresses", { auth: "user" }),
  create: (payload: AddressInput) => api.post<Address>("/addresses", payload, { auth: "user" }),
  update: (id: number, payload: Partial<AddressInput>) =>
    api.patch<Address>(`/addresses/${id}`, payload, { auth: "user" }),
  remove: (id: number) => api.delete<void>(`/addresses/${id}`, { auth: "user" }),
  setDefault: (id: number) => api.put<Address>(`/addresses/${id}/default`, undefined, { auth: "user" }),
};
