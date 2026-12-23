import { api } from "@/api/http";
import type {
  AnnouncementBrief,
  AnnouncementDetail,
  BannerOut,
  CategoryNode,
  HomeData,
  IpOut,
  Paginated,
  ProductCard,
  ProductDetail,
  PublicSettings,
  TagBrief,
} from "@/types";

export interface ProductQuery {
  keyword?: string;
  category_id?: number | null;
  ip_id?: number | null;
  character_id?: number | null;
  tag_id?: number | null;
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
  ips: () => api.get<IpOut[]>("/ips"),
  tags: () => api.get<TagBrief[]>("/tags"),
  banners: () => api.get<BannerOut[]>("/banners"),
  products: (params: ProductQuery = {}) => api.get<Paginated<ProductCard>>("/products", { query: { ...params } }),
  product: (id: number | string) => api.get<ProductDetail>(`/products/${id}`),
  announcements: (params: { page?: number; page_size?: number } = {}) =>
    api.get<Paginated<AnnouncementBrief>>("/announcements", { query: params }),
  announcement: (id: number | string) => api.get<AnnouncementDetail>(`/announcements/${id}`),
};
