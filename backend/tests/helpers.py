"""阶段二起的测试辅助函数（不含任何业务断言）。"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.enums import UserRole, UserStatus
from app.models.user import User

ADMIN_PASSWORD = "Admin@123456"
OPERATOR_PASSWORD = "Operator@123456"
BUYER_PASSWORD = "Demo@123456"


def create_buyer(
    db: Session,
    *,
    email: str = "buyer@example.com",
    password: str = BUYER_PASSWORD,
    nickname: str = "小星",
    status: str = UserStatus.ACTIVE.value,
) -> User:
    user = User(
        role=UserRole.USER.value,
        email=email.strip().lower(),
        nickname=nickname,
        password_hash=hash_password(password),
        status=status,
        token_version=0,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def create_admin(
    db: Session,
    *,
    username: str = "admin",
    password: str = ADMIN_PASSWORD,
    display_name: str = "店主",
    role: str = UserRole.SUPER_ADMIN.value,
    status: str = UserStatus.ACTIVE.value,
) -> User:
    admin = User(
        role=role,
        username=username,
        nickname=display_name,
        password_hash=hash_password(password),
        status=status,
        token_version=0,
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)
    return admin


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def fresh_user(db: Session, user_id: int) -> User:
    """读取由 API 请求在另一会话中写入的用户行（先过期本会话 identity map）。"""
    db.expire_all()
    return db.get(User, user_id)


def login_buyer(client, email: str = "buyer@example.com", password: str = BUYER_PASSWORD) -> dict:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


def login_admin(client, username: str = "admin", password: str = ADMIN_PASSWORD) -> dict:
    resp = client.post("/api/v1/admin/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()
