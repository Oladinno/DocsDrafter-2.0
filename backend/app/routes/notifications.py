"""Centralized in-app notifications."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user, require_csrf
from app.models import Notification, User
from app.tenancy import DIRECTORY_READ_ROLES, enforce_tenant

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("")
def list_my_notifications(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    rows = db.scalars(
        select(Notification)
        .where(Notification.company_id == company.id, Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
        .limit(50)
    ).all()
    unread = sum(1 for n in rows if not n.is_read)
    return {
        "unread_count": unread,
        "items": [
            {
                "id": n.id,
                "title": n.title,
                "message": n.message,
                "link": n.link,
                "is_read": n.is_read,
                "created_at": n.created_at,
            }
            for n in rows
        ],
    }


@router.post("/{notification_id}/read", dependencies=[Depends(require_csrf)])
def mark_read(
    notification_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    n = db.get(Notification, notification_id)
    if n is None or n.company_id != company.id or n.user_id != user.id:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_read": True}


@router.post("/read-all", dependencies=[Depends(require_csrf)])
def mark_all_read(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    company = enforce_tenant(user, db, roles=DIRECTORY_READ_ROLES)
    db.execute(
        update(Notification)
        .where(Notification.company_id == company.id, Notification.user_id == user.id)
        .values(is_read=True)
    )
    db.commit()
    return {"ok": True}
