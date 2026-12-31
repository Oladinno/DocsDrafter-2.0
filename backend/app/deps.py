"""Shared dependencies: current user and CSRF enforcement."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session  # noqa: F401 — used by tenant dependencies

from app.config import settings
from app.db import get_db
from app.models import AuthSession, User
from app.security import hash_token, verify_signed_token
from app.tenancy import (
    DOCUMENT_ROLES,
    DIRECTORY_READ_ROLES,
    HR_WRITE_ROLES,
    RECRUITMENT_ROLES,
    enforce_tenant,
    resolve_active_company_id,
)


def _session_from_request(request: Request, db: Session) -> tuple[User, AuthSession] | None:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        return None
    record = db.scalar(
        select(AuthSession).where(AuthSession.token_hash == hash_token(token))
    )
    if record is None:
        return None
    expires = record.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires < datetime.now(timezone.utc):
        db.delete(record)
        db.commit()
        return None
    user = db.get(User, record.user_id)
    if user is None:
        return None
    # Pin the session's active company onto the (per-request) user object so
    # routes that read ``user.company_id`` or call ``enforce_tenant`` without
    # the session still honor company switching. In-memory only; not persisted.
    active_company_id = resolve_active_company_id(db, user, record)
    if active_company_id:
        user.company_id = active_company_id
    return user, record


def get_current_session(
    request: Request, db: Session = Depends(get_db)
) -> tuple[User, AuthSession]:
    result = _session_from_request(request, db)
    if result is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return result


def get_current_user(
    session: tuple[User, AuthSession] = Depends(get_current_session),
) -> User:
    return session[0]


def require_super_admin(user: User = Depends(get_current_user)) -> User:
    if not user.is_active or user.role != "super_admin":
        raise HTTPException(status_code=403, detail="Super admin access required")
    return user


def _service_guard(roles_read: frozenset[str], roles_write: frozenset[str], service: str):
    def dependency(
        request: Request,
        session_pair: tuple[User, AuthSession] = Depends(get_current_session),
        db: Session = Depends(get_db),
    ) -> User:
        user, session = session_pair
        write = request.method not in ("GET", "HEAD", "OPTIONS")
        company = enforce_tenant(
            user,
            db,
            roles=roles_write if write else roles_read,
            service=service,
            session=session,
        )
        user.company_id = company.id
        return user

    return dependency


require_employees = _service_guard(DIRECTORY_READ_ROLES, HR_WRITE_ROLES, "employees")
require_recruitment = _service_guard(RECRUITMENT_ROLES, RECRUITMENT_ROLES, "recruitment")
require_documents = _service_guard(DOCUMENT_ROLES, DOCUMENT_ROLES, "documents")


def require_csrf(request: Request) -> None:
    """Signed double-submit check for state-changing API requests."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    header = request.headers.get("x-csrf-token")
    cookie = request.cookies.get(settings.csrf_cookie_name)
    if not header or not cookie:
        raise HTTPException(status_code=403, detail="CSRF token missing")
    if not verify_signed_token(cookie) or header != cookie:
        raise HTTPException(status_code=403, detail="CSRF token invalid")
