"""Plain-text email delivery over SMTP.

When SMTP is not configured (local development and tests), the message is
logged instead of sent. ``send_email`` returns ``False`` in that case so the
caller can decide what to do.
"""

from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from app.config import settings

logger = logging.getLogger(__name__)


def email_configured() -> bool:
    return bool(settings.smtp_host)


def send_email(*, to: str, subject: str, body: str) -> bool:
    if not settings.smtp_host:
        logger.warning("SMTP is not configured. Email to %s was not sent: %s\n%s", to, subject, body)
        return False

    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = to
    message["Subject"] = subject
    message.set_content(body)

    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
            if settings.smtp_use_tls:
                server.starttls()
            if settings.smtp_username and settings.smtp_password:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(message)
        return True
    except Exception:
        logger.exception("Could not send email to %s", to)
        return False
