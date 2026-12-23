# legacy_v2 —— v2.0 旧实现归档（只读参考，不参与运行与测试）

本目录存放数据库 v3.0 重构前的 v2.0 前后端实现中**被替换下来的后端代码**，仅作迁移对照与功能回查之用：

| 归档路径 | 原位置 | 说明 |
|---|---|---|
| `app/api/v1/`、`app/api/router.py` | `app/api/` | v2.0 全部接口（含 `admin_users` 独立表、IP / 角色 / 标签体系，v3.0 已移除） |
| `app/schemas/` | `app/schemas/` | v2.0 请求 / 响应模型（`app/schemas/common.py` 保留为新基座） |
| `app/services/` | `app/services/` | v2.0 服务层（依赖 `AdminUser` / `Ip` / `Character` / `Tag` / `Sku` 旧模型，不可直接复用） |
| `scripts/seed_v2.py` | `scripts/seed.py` | v2.0 种子数据脚本（含 IP / 角色 / 标签 / 旧轮播字段；v3.0 由新 `scripts/seed.py` 替代） |
| `tests/` | `tests/` | v2.0 测试（共 16 个文件；v3.0 的测试基座与用例在各阶段重新编写） |
| `alembic_versions/` | `alembic/versions/` | v2.0 迁移（`b4d7a243d624` 初始 + `c1f0a9b2d7e4` v2.0）；v3.0 收敛为单一基线迁移 |

**为什么归档而不是直接删除**：课程评阅需要能对照「v2.0 → v3.0 改了什么」；且阶段二～阶段四实现鉴权、商品、交易服务时，需要查阅 v2.0 的校验文案、错误码与边界处理。

**禁止事项**：不要从 `app/` 或 `tests/` 导入本目录任何模块（`legacy_v2` 不在 Python 包搜索路径内，且其代码依赖已删除的旧模型）。
