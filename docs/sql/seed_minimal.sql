-- ============================================================================
-- 次元小铺 · 最小初始化数据（SQLite，可选执行；不含任何口令/哈希）
-- 版本：v3.0   执行：sqlite3 acg_mall.db < docs/sql/seed_minimal.sql
-- 内容：5 个一级分类 + 7 个二级分类、3 条轮播、1 条公告、10 个站点设置键
-- 说明：账号、商品、订单等业务数据请通过后台或接口创建；演示账号由种子脚本
--       写入（bcrypt 哈希不可用明文 SQL 表达，故不在本文件内）。
-- ============================================================================

PRAGMA foreign_keys = ON;

BEGIN;

-- 分类：一级（parent_id IS NULL；level 为生成列，自动为 1，不可写入）
INSERT INTO categories (id, parent_id, name, sort_order) VALUES
    (1, NULL, '同人本',   1),
    (2, NULL, '徽章挂件', 2),
    (3, NULL, '色纸立牌', 3),
    (4, NULL, '毛绒玩偶', 4),
    (5, NULL, '其他周边', 5);

-- 分类：二级（parent_id 指向一级；level 自动派生为 2），典型叶子分类；商品只挂叶子分类
INSERT INTO categories (id, parent_id, name, sort_order) VALUES
    (6,  1, '同人志',     1),
    (7,  1, '画集',       2),
    (8,  1, '设定集',     3),
    (9,  2, '吧唧',       1),
    (10, 2, '亚克力挂件', 2),
    (11, 3, '色纸',       1),
    (12, 3, '亚克力立牌', 2);

-- 轮播：3 条启用，主题 A/B/C，站内路径以 / 开头
INSERT INTO banners (title, eyebrow, sub_copy, theme, link_type, link_url, sort_order, is_active) VALUES
    ('「星海旅人」新刊画集开启预售', 'NEW RELEASE · 新刊预售', '全彩插画集 · 截单前可下单 · 预计 2 月发货', 'A', 'product',  '/products/1',    1, 1),
    ('冬日周边企划 · 现货热卖中',   'IN STOCK · 现货专区',   '徽章、色纸、毛绒玩偶，满 ¥99 包邮',        'B', 'category', '/products?category=2', 2, 1),
    ('预售专区上线，截单发货一目了然', 'PRESALE · 预售专区', '全款预售 · 截单前可下单 · 发货时间提前公示', 'C', 'presale',  '/presale',        3, 1);

-- 公告
INSERT INTO announcements (title, content, is_pinned, is_active, published_at) VALUES
    ('次元小铺上线公告',
     '本站为课程设计演示站点，商品、社团与图片均为虚构示例，支付为模拟支付，不产生真实资金流转。',
     1, 1, '2026-12-20 00:00:00.000');

-- 站点设置：10 个约定键（值为 JSON 编码）
INSERT INTO site_settings ("key", value_json) VALUES
    ('site.name',                    '"次元小铺"'),
    ('site.logo_url',                '""'),
    ('shop.shipping_fee',            '800'),
    ('shop.free_shipping_threshold', '9900'),
    ('shop.order_timeout_minutes',   '15'),
    ('shop.low_stock_threshold',     '5'),
    ('shop.disclaimer',              '"本店为课程设计演示站点，站内商品名称、社团名称与图片均为虚构示例与程序生成的占位图，不对应任何真实作品、品牌或授权商品，仅用于功能演示。\n\n购买前请确认商品类型、规格与预计发货时间；同人制品拆封后不支持无理由退换，未发货订单可在订单详情页申请退款。如有问题请联系客服。"'),
    ('shop.contact',                 '"客服邮箱：support@example.com（工作日 10:00–18:00）"'),
    ('shop.icp_no',                  '""'),
    ('shop.presale_notice',          '"预售说明\n\n- 预售商品会在商品页标注**截单时间**与**预计发货时间**，截单后不再接受新订单，按付款顺序排产发货。\n- 预售商品需一次性支付全款；本站为演示环境，支付为模拟支付，不产生真实扣款。\n- 预计发货时间为最晚发货参考，可能因排期提前或顺延；如有变动会通过公告同步。\n- 未发货订单可在「我的订单」中申请退款，审核通过后原路退回；若项目流团将全额退款。\n- 预售商品按单排产，请确认能够等待再下单。"');

COMMIT;
