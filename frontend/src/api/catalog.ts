import { api } from "@/api/http";
import type {
  BannerOut,
  CategoryNode,
  HomeData,
  Page,
  PresaleZone,
  ProductCard,
  ProductDetail,
  PublicSettings,
} from "@/types";

export interface ProductQuery {
  keyword?: string;
  category_id?: number | null;
  product_type?: string;
  sale_mode?: string;
  is_featured?: boolean;
  sort?: string;
  page?: number;
  page_size?: number;
}

export const catalogApi = {
  home: () => api.get<HomeData>("/home"),
  publicSettings: () => api.get<PublicSettings>("/settings/public"),
  categories: () => api.get<CategoryNode[]>("/categories"),
  banners: () => api.get<BannerOut[]>("/banners"),
  products: (params: ProductQuery = {}) =>
    api.get<Page<ProductCard>>("/products", { query: { ...params } }),
  product: (id: number | string) => api.get<ProductDetail>(`/products/${id}`),
  presale: (params: { tab?: "presale" | "new"; page?: number; page_size?: number } = {}) =>
    api.get<PresaleZone>("/presale", { query: { ...params } }),
};
