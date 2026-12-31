"""Authentication routes: first-party sessions in HttpOnly cookies."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_session, get_current_user, require_csrf
from app.models import AuthSession, Company, PasswordResetToken, User
from app.schemas import CsrfOut, LoginIn, RegisterIn, SwitchCompanyIn, UserOut
from app.security import (
    create_signed_token,
    generate_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.services.email import send_email
from app.tenancy import (
    record_audit,
    resolve_active_company_id,
    unique_company_slug,
    user_payload,
)

router = APIRouter(
    prefix="/api/auth", tags=["auth"], dependencies=[Depends(require_csrf)]
)


def _set_session_cookie(response: Response, token: str) -> None:
    max_age = settings.session_ttl_days * 24 * 3600
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=max_age,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def _set_csrf_cookie(response: Response) -> str:
    token = create_signed_token()
    max_age = settings.session_ttl_days * 24 * 3600
    response.set_cookie(
        key=settings.csrf_cookie_name,
        value=token,
        max_age=max_age,
        httponly=False,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    return token


def _clear_cookies(response: Response) -> None:
    response.delete_cookie(settings.session_cookie_name, path="/")
    response.delete_cookie(settings.csrf_cookie_name, path="/")


def _open_session(
    db: Session, user: User, request: Request, response: Response
) -> AuthSession:
    token = generate_token()
    expires = datetime.now(timezone.utc) + timedelta(days=settings.session_ttl_days)
    active_cid = resolve_active_company_id(db, user, None)
    session = AuthSession(
        token_hash=hash_token(token),
        user_id=user.id,
        active_company_id=active_cid,
        csrf_token=create_signed_token(),
        user_agent=(request.headers.get("user-agent") or "")[:255],
        expires_at=expires,
    )
    db.add(session)
    db.commit()
    _set_session_cookie(response, token)
    _set_csrf_cookie(response)
    return session


@router.get("/csrf", response_model=CsrfOut)
def csrf(response: Response) -> CsrfOut:
    return CsrfOut(csrf_token=_set_csrf_cookie(response))


def _user_out(user: User, active_company: Company | None = None) -> UserOut:
    return UserOut.model_validate(user_payload(user, active_company=active_company))


@router.post("/register", response_model=UserOut, status_code=201)
def register(
    payload: RegisterIn,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserOut:
    existing = db.scalar(select(User).where(User.email == payload.email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="An account with that email already exists")
    company = Company(
        name=payload.company_name.strip(),
        slug=unique_company_slug(db, payload.company_name),
        contact_email=payload.email,
        status="pending",
    )
    db.add(company)
    db.flush()
    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        name=payload.name.strip() or payload.email.split("@")[0],
        account_type="owner",
        role="company_admin",
        company_id=company.id,
        company=company,
    )
    db.add(user)
    db.flush()
    company.owner_id = user.id
    record_audit(
        db,
        actor_id=user.id,
        company_id=company.id,
        action="company.registered",
        entity_type="company",
        entity_id=company.id,
    )
    db.commit()
    db.refresh(user)
    session = _open_session(db, user, request, response)
    active_company = db.get(Company, session.active_company_id) if session.active_company_id else None
    return _user_out(user, active_company)


@router.post("/login", response_model=UserOut)
def login(
    payload: LoginIn,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserOut:
    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or not verify_password(user.password_hash, payload.password):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    if not user.is_active:
        raise HTTPException(status_code=401, detail="Account is deactivated")
    session = _open_session(db, user, request, response)
    active_company = db.get(Company, session.active_company_id) if session.active_company_id else None
    return _user_out(user, active_company)


@router.post("/logout", status_code=204)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> Response:
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        record = db.scalar(
            select(AuthSession).where(AuthSession.token_hash == hash_token(token))
        )
        if record is not None:
            db.delete(record)
            db.commit()
    _clear_cookies(response)
    response.status_code = 204
    return response


@router.get("/me", response_model=UserOut)
def me(
    session_pair: tuple[User, AuthSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> UserOut:
    user, session = session_pair
    active_cid = resolve_active_company_id(db, user, session)
    active_company = db.get(Company, active_cid) if active_cid else None
    return _user_out(user, active_company)


@router.post("/switch-company", response_model=UserOut)
def switch_company(
    payload: SwitchCompanyIn,
    session_pair: tuple[User, AuthSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> UserOut:
    user, session = session_pair
    if user.account_type != "owner":
        raise HTTPException(
            status_code=403, detail="Only company owners can switch companies"
        )
    company = db.get(Company, payload.company_id)
    if company is None or company.owner_id != user.id:
        raise HTTPException(
            status_code=403, detail="You do not own this company"
        )
    session.active_company_id = company.id
    db.commit()
    return _user_out(user, company)


from pydantic import BaseModel, Field


class _ProfileUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    current_password: str | None = None
    new_password: str | None = Field(default=None, min_length=8, max_length=128)


class _ForgotPasswordIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class _ResetPasswordIn(BaseModel):
    token: str = Field(min_length=16, max_length=255)
    new_password: str = Field(min_length=8, max_length=128)


@router.patch("/me", response_model=UserOut)
def update_me(
    payload: _ProfileUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.new_password is not None:
        if not payload.current_password or not verify_password(payload.current_password, user.password_hash):
            raise HTTPException(status_code=400, detail="Current password is incorrect")
        user.password_hash = hash_password(payload.new_password)
    db.commit()
    db.refresh(user)
    return _user_out(user)


@router.post("/forgot-password")
def forgot_password(
    payload: _ForgotPasswordIn,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    response = {
        "message": "If an account exists for that email, password reset instructions have been sent."
    }
    if user is None or not user.is_active:
        return response

    now = datetime.now(timezone.utc)
    for old in db.scalars(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
    ).all():
        db.delete(old)
    raw_token = generate_token()
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=now + timedelta(minutes=settings.password_reset_ttl_minutes),
        )
    )
    record_audit(
        db,
        actor_id=user.id,
        company_id=user.company_id,
        action="auth.password_reset_requested",
        entity_type="user",
        entity_id=user.id,
    )
    db.commit()

    reset_url = f"{settings.frontend_base_url.rstrip('/')}/reset-password?token={raw_token}"
    sent = send_email(
        to=user.email,
        subject="Reset your HRPilot password",
        body=(
            "Use this link to set a new password. "
            f"The link expires in {settings.password_reset_ttl_minutes} minutes.\n\n"
            f"{reset_url}\n\n"
            "If you did not ask for this, ignore this email."
        ),
    )
    # Dev-only escape hatch (explicit flag, never in production): return the
    # link so local flows can be tested without SMTP.
    if not sent and settings.dev_reset_url_enabled and not settings.is_production:
        response["reset_url"] = reset_url
    return response


@router.post("/reset-password")
def reset_password(
    payload: _ResetPasswordIn,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    token_hash = hash_token(payload.token.strip())
    record = db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
    )
    if record is None or record.used_at is not None:
        raise HTTPException(
            status_code=400, detail="This reset link is invalid or has already been used"
        )
    now = datetime.now(timezone.utc)
    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        raise HTTPException(status_code=400, detail="This reset link has expired")

    user = db.get(User, record.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=400, detail="This reset link is invalid")

    user.password_hash = hash_password(payload.new_password)
    record.used_at = now
    for old_session in db.scalars(
        select(AuthSession).where(AuthSession.user_id == user.id)
    ).all():
        db.delete(old_session)
    record_audit(
        db,
        actor_id=user.id,
        company_id=user.company_id,
        action="auth.password_reset",
        entity_type="user",
        entity_id=user.id,
    )
    db.commit()
    return {"message": "Password updated. You can sign in now."}
