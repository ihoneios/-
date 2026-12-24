// 前台类型定义：与数据库 v3.0 / 后端 app/schemas（阶段五）对齐。
// 后台（阶段六 Ant Design v5）类型同样集中在文件末尾的「后台」分区。

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
export type Paginated<T> = Page<T>;

// ------------------------- 枚举 -------------------------
export type ProductType = "doujin" | "official";
export type SaleMode = "in_stock" | "presale";
export type ProductStatus = "draft" | "on_sale" | "off_sale";
export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "shipped"
  | "completed"
  | "cancelled"
  | "refunded";
export type RefundStatus = "none" | "requested" | "rejected" | "completed";
export type CancelledBy = "user" | "system" | "admin";
export type InventoryLogType =
  | "order_deduct"
  | "order_release"
  | "refund_restock"
  | "admin_adjust";
export type UserRole = "user" | "operator" | "super_admin";
export type AdminRole = "super_admin" | "operator";
export type UserStatus = "active" | "disabled";
export type BannerTheme = "A" | "B" | "C";
export type BannerLinkType = "page" | "product" | "category" | "presale" | "external";
export type FavoriteState = "on_sale" | "off_sale" | "sold_out" | "presale_ended";
export type UserOrderAction = "pay" | "cancel" | "confirm_receipt" | "apply_refund";
export type AdminOrderAction =
  | "ship"
  | "approve_refund"
  | "reject_refund"
  | "close"
  | "complete";

// ------------------------- 分类 / 商品 -------------------------
export interface CategoryBrief {
  id: number;
  name: string;
  level?: number | null;
  parent_id?: number | null;
}
export interface CategoryNode {
  id: number;
  name: string;
  parent_id: number | null;
  level?: number | null;
  sort_order: number;
  is_active: boolean;
  children: CategoryNode[];
}

export interface ProductCard {
  id: number;
  title: string;
  subtitle: string | null;
  product_type: ProductType;
  sale_mode: SaleMode;
  cover_url: string;
  price_min: number;
  price_max: number;
  original_price: number | null;
  category: CategoryBrief;
  sold_out: boolean;
  sales_count: number;
  presale_end_at: string | null;
  presale_ended: boolean;
  estimated_ship_at: string | null;
  is_featured: boolean;
  created_at: string;
}

export interface SkuPublic {
  id: number;
  product_id?: number | null;
  spec_values: Record<string, string>;
  specs_text: string;
  price: number;
  original_price: number | null;
  stock: number;
  unlimited_stock: boolean;
  available: boolean;
  image_url: string | null;
  sku_code: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface ProductSpec {
  id: number;
  name: string;
  values: string[];
  sort_order: number;
}

export interface ProductDetail extends ProductCard {
  images: string[];
  description: string | null;
  purchase_notice: string | null;
  studio_name: string | null;
  is_favorited: boolean;
  view_count: number;
  specs: ProductSpec[];
  skus: SkuPublic[];
  related_products: ProductCard[];
}

export interface FavoriteItem {
  product: ProductCard;
  favored_at: string;
  state: FavoriteState;
}
export interface FavoriteOut {
  product_id: number;
  favored_at: string;
}

// ------------------------- 内容 / 设置 -------------------------
export interface BannerOut {
  id: number;
  title: string;
  eyebrow: string | null;
  sub_copy: string | null;
  theme: BannerTheme;
  link_type: BannerLinkType;
  link_url: string;
}

export interface PublicSettings {
  site_name: string;
  logo_url: string | null;
  shipping_fee: number;
  free_shipping_threshold: number;
  contact: string;
  disclaimer: string;
  icp_no: string;
  presale_notice: string;
}

export interface HomeData {
  settings: PublicSettings;
  banners: BannerOut[];
  categories: CategoryNode[];
  new_products: ProductCard[];
  hot_products: ProductCard[];
  presale_products: ProductCard[];
}

export interface PresaleZone {
  tab: "presale" | "new";
  notice: string;
  items: ProductCard[];
  total: number;
  page: number;
  page_size: number;
}

// ------------------------- 用户 / 令牌 -------------------------
export interface User {
  id: number;
  email: string;
  nickname: string;
  status: UserStatus;
  created_at: string | null;
  last_login_at: string | null;
}
export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: User;
}
export interface AdminUser {
  id: number;
  username: string;
  display_name: string;
  role: AdminRole;
  status: UserStatus;
  created_at: string | null;
  last_login_at: string | null;
}
export interface AdminTokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  admin: AdminUser;
}

// ------------------------- 购物车 / 地址 -------------------------
export interface CartItemView {
  id: number;
  sku_id: number;
  product_id: number;
  title: string;
  cover_url: string;
  specs_text: string;
  price: number;
  quantity: number;
  subtotal: number;
  selected: boolean;
  stock: number;
  unlimited_stock: boolean;
  sale_mode: SaleMode;
  presale_end_at: string | null;
  estimated_ship_at: string | null;
  valid: boolean;
  invalid_reason: string | null;
}

export interface CartView {
  items: CartItemView[];
  total_quantity: number;
  selected_quantity: number;
  selected_goods_amount: number;
  shipping_fee_rule: number;
  free_shipping_threshold: number;
  estimated_shipping_fee: number;
  invalid_count: number;
}

export interface MergeSkippedItem {
  sku_id: number;
  reason: string;
}
export interface CartMergeOut {
  cart: CartView;
  merged: number;
  skipped: MergeSkippedItem[];
}

export interface Address {
  id: number;
  receiver_name: string;
  phone: string;
  province: string;
  city: string;
  district: string;
  detail: string;
  postal_code: string | null;
  is_default: boolean;
}
export interface AddressInput {
  receiver_name: string;
  phone: string;
  province: string;
  city: string;
  district: string;
  detail: string;
  postal_code?: string | null;
  is_default?: boolean;
}

// ------------------------- 订单 -------------------------
export interface PreviewItem {
  sku_id: number;
  product_id: number;
  title: string;
  product_type: ProductType;
  sale_mode: SaleMode;
  specs_text: string;
  image_url: string | null;
  unit_price: number;
  quantity: number;
  subtotal: number;
  estimated_ship_at: string | null;
  available: boolean;
  available_stock: number;
  unlimited_stock: boolean;
}
export interface OrderPreview {
  items: PreviewItem[];
  goods_amount: number;
  shipping_fee: number;
  payable_amount: number;
  free_shipping_threshold: number;
  shipping_fee_rule: number;
  address: Address | null;
}
export interface OrderReceiver {
  name: string;
  phone: string;
  province: string;
  city: string;
  district: string;
  detail: string;
}
export interface OrderRefund {
  status: RefundStatus;
  reason: string | null;
  reject_reason: string | null;
  amount: number;
  requested_at: string | null;
  reviewed_at: string | null;
  refunded_at: string | null;
}
export interface OrderPayment {
  payment_no: string;
  method: string;
  status: string;
  paid_at: string | null;
  transaction_id: string | null;
}
export interface OrderItem {
  product_id: number;
  sku_id: number;
  title: string;
  specs_text: string;
  image_url: string | null;
  product_type: ProductType;
  sale_mode: SaleMode;
  unit_price: number;
  quantity: number;
  subtotal: number;
  estimated_ship_at: string | null;
}
export interface OrderDetail {
  order_no: string;
  status: OrderStatus;
  goods_amount: number;
  shipping_fee: number;
  payable_amount: number;
  paid_amount: number;
  payment_method: string | null;
  receiver: OrderReceiver;
  buyer_note: string | null;
  tracking: { company: string | null; tracking_no: string | null; shipped_at: string | null } | null;
  expire_at: string;
  server_time: string;
  paid_at: string | null;
  shipped_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  refund: OrderRefund | null;
  payment: OrderPayment | null;
  items: OrderItem[];
  allowed_actions: UserOrderAction[];
  created_at: string;
}
export interface OrderListItem {
  order_no: string;
  status: OrderStatus;
  refund_status: RefundStatus;
  item_count: number;
  items_preview: { title: string; specs_text: string; image_url: string | null; quantity: number }[];
  payable_amount: number;
  paid_amount: number;
  created_at: string;
  allowed_actions: UserOrderAction[];
}


// ========================= 后台（阶段六 · Ant Design v5） =========================
export interface BannerAdmin extends BannerOut {
  sort_order: number;
  start_at: string | null;
  end_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
export interface BannerInput {
  title: string;
  eyebrow?: string | null;
  sub_copy?: string | null;
  theme: BannerTheme;
  link_type: BannerLinkType;
  link_url: string;
  sort_order?: number;
  start_at?: string | null;
  end_at?: string | null;
  is_active?: boolean;
}

export interface CategoryAdmin {
  id: number;
  name: string;
  parent_id: number | null;
  level: number | null;
  sort_order: number;
  is_active: boolean;
  product_count: number;
  created_at: string;
  updated_at: string;
}
export interface CategoryInput {
  name?: string;
  parent_id?: number | null;
  sort_order?: number;
  is_active?: boolean;
}

export interface AnnouncementAdmin {
  id: number;
  title: string;
  content: string;
  is_pinned: boolean;
  is_active: boolean;
  published_at: string;
  created_at: string;
  updated_at: string;
}
export interface AnnouncementInput {
  title?: string;
  content?: string;
  is_pinned?: boolean;
  is_active?: boolean;
  published_at?: string | null;
}

export interface AdminProductListItem {
  id: number;
  title: string;
  subtitle: string | null;
  cover_url: string;
  product_type: ProductType;
  sale_mode: SaleMode;
  status: ProductStatus;
  category: CategoryBrief;
  price_min: number;
  price_max: number;
  total_stock: number;
  has_unlimited: boolean;
  low_stock: boolean;
  sold_out: boolean;
  sales_count: number;
  is_featured: boolean;
  presale_end_at: string | null;
  presale_ended: boolean;
  updated_at: string;
}
export interface AdminProductDetail extends AdminProductListItem {
  studio_name: string | null;
  description: string | null;
  purchase_notice: string | null;
  estimated_ship_at: string | null;
  sort_weight: number;
  published_at: string | null;
  created_at: string;
  images: string[];
  specs: ProductSpec[];
  skus: SkuPublic[];
  stock_warning: string | null;
}
export interface AdminProductQuery {
  keyword?: string;
  status?: ProductStatus;
  category_id?: number;
  product_type?: ProductType;
  sale_mode?: SaleMode;
  stock_warning?: boolean;
  page?: number;
  page_size?: number;
}
export interface ProductSpecInput {
  id?: number;
  name: string;
  values: string[];
  sort_order?: number;
}
export interface ProductSkuInput {
  id?: number;
  spec_values: Record<string, string>;
  price: number;
  original_price?: number | null;
  stock: number;
  unlimited_stock: boolean;
  image_url?: string | null;
  sku_code?: string | null;
  is_active?: boolean;
  sort_order?: number;
}
export interface ProductUpsertInput {
  title: string;
  subtitle?: string | null;
  studio_name?: string | null;
  product_type: ProductType;
  sale_mode: SaleMode;
  category_id: number;
  images: { url: string; sort_order?: number }[];
  description?: string | null;
  purchase_notice?: string | null;
  presale_end_at?: string | null;
  estimated_ship_at?: string | null;
  sort_weight?: number;
  is_featured?: boolean;
  specs: ProductSpecInput[];
  skus: ProductSkuInput[];
  status?: "draft" | "on_sale";
}

export interface AdminOrderUser {
  id: number;
  email: string | null;
  nickname: string;
}
export interface AdminOrderListItem {
  order_no: string;
  status: OrderStatus;
  refund_status: RefundStatus;
  user: AdminOrderUser;
  items_summary: { title: string; specs_text: string; image_url: string | null; quantity: number }[];
  item_count: number;
  payable_amount: number;
  paid_amount: number;
  created_at: string;
  paid_at: string | null;
  allowed_actions: AdminOrderAction[];
}
export interface AdminOrderListOut {
  items: AdminOrderListItem[];
  total: number;
  page: number;
  page_size: number;
  summary: { pending_ship: number; refund_requested: number };
}
export interface AdminPayment {
  payment_no: string;
  method: string;
  status: string;
  amount: number;
  transaction_id: string | null;
  paid_at: string | null;
}
export interface AdminOrderDetail extends Omit<OrderDetail, "allowed_actions"> {
  user: AdminOrderUser;
  refund_status: RefundStatus;
  admin_note: string | null;
  cancelled_by: CancelledBy | null;
  payments: AdminPayment[];
  allowed_actions: AdminOrderAction[];
}
export interface AdminOrderQuery {
  keyword?: string;
  status?: OrderStatus | "all";
  refund_status?: RefundStatus | "all";
  user_id?: number;
  product_keyword?: string;
  created_from?: string;
  created_to?: string;
  page?: number;
  page_size?: number;
}

export interface InventoryLogItem {
  id: number;
  created_at: string;
  type: InventoryLogType;
  delta: number;
  stock_after: number;
  note: string | null;
  sku: { id: number; specs_text: string; product: { id: number; title: string } };
  order_no: string | null;
  operator: { id: number; username: string | null } | null;
}
export interface InventoryLogQuery {
  sku_id?: number;
  product_id?: number;
  order_no?: string;
  type?: InventoryLogType;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

export interface Customer {
  id: number;
  email: string | null;
  nickname: string;
  phone: string | null;
  status: UserStatus;
  order_count: number;
  total_paid_amount: number;
  last_login_at: string | null;
  created_at: string;
}

export interface DashboardTrendPoint {
  date: string;
  gmv: number;
  order_count: number;
}
export interface DashboardOverview {
  range: "today" | "7d" | "30d";
  product_count: number;
  on_sale_product_count: number;
  order_count: number;
  paid_order_count: number;
  gmv: number;
  avg_order_value: number;
  pending_ship_count: number;
  refund_requested_count: number;
  low_stock_sku_count: number;
  sales_trend: DashboardTrendPoint[];
  status_distribution: { status: OrderStatus; count: number }[];
  top_products: { product_id: number; title: string; sold_quantity: number; gmv: number }[];
}

export interface AdminAccount {
  id: number;
  username: string;
  display_name: string;
  role: AdminRole;
  status: UserStatus;
  last_login_at: string | null;
  created_at: string;
}
export interface AdminAccountInput {
  username?: string;
  display_name?: string;
  password?: string;
  role?: AdminRole;
  status?: UserStatus;
}

export interface AuditLog {
  id: number;
  created_at: string;
  admin_id: number | null;
  admin_username: string;
  action: string;
  target_type: string;
  target_id: string;
  detail: Record<string, unknown>;
  ip: string | null;
}
export interface AuditAction {
  action: string;
  label: string;
}
export interface UploadResult {
  url: string;
  width: number;
  height: number;
  size: number;
}
