from decimal import Decimal
from email.message import EmailMessage
from email.utils import parseaddr
import html
import logging
import smtplib

from fastapi import BackgroundTasks
import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.entities import PurchaseRequest, User, UserRole
from app.models.enums import RequestStatusEnum, RoleEnum, UrgencyEnum
from app.services.settings_service import get_all_system_settings

logger = logging.getLogger(__name__)

RESEND_API_URL = "https://api.resend.com/emails"
BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"


def _dedupe_emails(emails: list[str | None]) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for raw in emails:
        addr = (raw or "").strip()
        if not addr or "@" not in addr:
            continue
        key = addr.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(addr)
    return cleaned


def _format_quantity_pt(value: Decimal) -> str:
    dec = Decimal(value)
    if dec == dec.to_integral_value():
        return str(int(dec))
    return f"{dec.normalize():f}".replace(".", ",")


def _format_brl_pt(value: Decimal | None) -> str | None:
    if value is None:
        return None
    return f"R$ {Decimal(value):.2f}".replace(".", ",")


def _build_public_url(path: str = "") -> str | None:
    base = settings.APP_PUBLIC_URL.strip().rstrip("/")
    if not base:
        return None
    if not path:
        return base
    suffix = path if path.startswith("/") else f"/{path}"
    return f"{base}{suffix}"


def _render_email_bodies(
    *,
    org_name: str,
    heading: str,
    intro: str,
    details: list[tuple[str, str]],
    cta_label: str | None = None,
    cta_url: str | None = None,
    urgent: bool = False,
) -> tuple[str, str]:
    text_lines = [org_name, "", heading, "", intro]
    if details:
        text_lines.append("")
        for label, value in details:
            text_lines.append(f"- {label}: {value}")
    if cta_url:
        text_lines.append("")
        action_text = cta_label or "Acessar sistema"
        text_lines.append(f"{action_text}: {cta_url}")
    text_lines.extend(["", "Mensagem automática — não responda a este e-mail."])
    text_body = "\n".join(text_lines)

    escaped_org = html.escape(org_name, quote=True)
    escaped_heading = html.escape(heading, quote=True)
    escaped_intro = html.escape(intro, quote=True)

    badge_html = (
        '<div style="display:inline-block;margin-bottom:10px;padding:4px 10px;'
        'border-radius:999px;background:#FEE2E2;color:#B91C1C;font-size:12px;'
        'font-weight:700;letter-spacing:0.04em;">URGENTE</div>'
        if urgent
        else ""
    )

    rows_html = "".join(
        (
            "<tr>"
            '<td style="padding:8px 12px;border-bottom:1px solid #E5E7EB;'
            'color:#4B5563;font-weight:600;width:36%;vertical-align:top;">'
            f"{html.escape(label, quote=True)}</td>"
            '<td style="padding:8px 12px;border-bottom:1px solid #E5E7EB;'
            'color:#111827;vertical-align:top;">'
            f"{html.escape(value, quote=True)}</td>"
            "</tr>"
        )
        for label, value in details
    )
    table_html = (
        '<table style="width:100%;border-collapse:collapse;margin:16px 0;'
        'border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">'
        f"{rows_html}</table>"
        if rows_html
        else ""
    )

    cta_html = ""
    if cta_url:
        escaped_url = html.escape(cta_url, quote=True)
        escaped_cta = html.escape(cta_label or "Acessar sistema", quote=True)
        cta_html = (
            '<div style="margin:24px 0 8px;">'
            f'<a href="{escaped_url}" style="display:inline-block;padding:10px 18px;'
            'background:#1EA7B4;color:#FFFFFF;text-decoration:none;border-radius:8px;'
            f'font-weight:600;font-size:14px;">{escaped_cta}</a>'
            "</div>"
            '<p style="margin:8px 0 0;font-size:12px;color:#6B7280;word-break:break-all;">'
            f'Ou copie o link: <a href="{escaped_url}" style="color:#0E153E;">{escaped_url}</a></p>'
        )

    html_body = (
        "<!DOCTYPE html>"
        '<html lang="pt-BR"><body style="margin:0;padding:24px;background:#F3F4F6;'
        'font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;color:#111827;">'
        '<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:12px;'
        'border:1px solid #E5E7EB;overflow:hidden;">'
        '<div style="background:#0E153E;color:#FFFFFF;padding:18px 24px;">'
        f'<div style="font-size:15px;font-weight:700;">{escaped_org}</div>'
        '<div style="font-size:12px;opacity:0.85;margin-top:2px;">Sistema de Pedidos de Compra</div>'
        "</div>"
        '<div style="padding:24px;">'
        f"{badge_html}"
        f'<h2 style="margin:0 0 10px;font-size:18px;color:#0E153E;">{escaped_heading}</h2>'
        f'<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#374151;">{escaped_intro}</p>'
        f"{table_html}"
        f"{cta_html}"
        "</div>"
        '<div style="padding:14px 24px;background:#F9FAFB;border-top:1px solid #E5E7EB;'
        'font-size:12px;color:#6B7280;">'
        "Mensagem automática enviada pelo sistema de compras. Não responda a este e-mail."
        "</div>"
        "</div></body></html>"
    )
    return text_body, html_body


def send_email_now(
    *,
    to_emails: list[str],
    subject: str,
    text_body: str,
    html_body: str,
) -> str:
    provider = settings.get_email_provider()
    if provider == "none":
        raise RuntimeError(
            "Nenhum provedor de e-mail configurado. Defina BREVO_API_KEY, RESEND_API_KEY ou SMTP_HOST nas variáveis de ambiente."
        )

    recipients = _dedupe_emails(to_emails)
    if not recipients:
        return provider

    if provider == "resend":
        sender = settings.EMAIL_FROM.strip() or "onboarding@resend.dev"
        response = httpx.post(
            RESEND_API_URL,
            headers={
                "Authorization": f"Bearer {settings.RESEND_API_KEY.strip()}",
                "Content-Type": "application/json",
            },
            json={
                "from": sender,
                "to": recipients,
                "subject": subject,
                "text": text_body,
                "html": html_body,
            },
            timeout=10.0,
        )
        if response.status_code >= 400:
            raise RuntimeError(
                f"Resend retornou HTTP {response.status_code}: {response.text[:300]}"
            )
        return "resend"

    if provider == "brevo":
        raw_from = settings.EMAIL_FROM.strip()
        parsed_name, parsed_email = parseaddr(raw_from)
        sender_email = parsed_email.strip()
        if not sender_email or "@" not in sender_email:
            raise RuntimeError(
                "Defina EMAIL_FROM com o endereço remetente verificado na Brevo."
            )
        sender_name = parsed_name.strip() or settings.SEED_ORG_NAME
        response = httpx.post(
            BREVO_API_URL,
            headers={
                "api-key": settings.BREVO_API_KEY.strip(),
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            json={
                "sender": {"name": sender_name, "email": sender_email},
                "to": [{"email": addr} for addr in recipients],
                "subject": subject,
                "textContent": text_body,
                "htmlContent": html_body,
            },
            timeout=10.0,
        )
        if response.status_code >= 400:
            raise RuntimeError(
                f"Brevo retornou HTTP {response.status_code}: {response.text[:300]}"
            )
        return "brevo"

    sender = settings.EMAIL_FROM.strip() or settings.SMTP_USER.strip() or "no-reply@vianney.local"
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = ", ".join(recipients)
    msg["Subject"] = subject
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP(settings.SMTP_HOST.strip(), settings.SMTP_PORT, timeout=10) as smtp:
        if settings.SMTP_USE_TLS:
            smtp.starttls()
        if settings.SMTP_USER.strip():
            smtp.login(settings.SMTP_USER.strip(), settings.SMTP_PASSWORD)
        smtp.send_message(msg)

    return "smtp"


def _send_email_safe(
    *,
    to_emails: list[str],
    subject: str,
    text_body: str,
    html_body: str,
) -> None:
    try:
        send_email_now(
            to_emails=to_emails,
            subject=subject,
            text_body=text_body,
            html_body=html_body,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Falha ao enviar e-mail '%s': %s", subject, exc)


def _notifications_ready(db: Session) -> tuple[bool, str]:
    if settings.get_email_provider() == "none":
        return False, settings.SEED_ORG_NAME
    sys_settings = get_all_system_settings(db)
    org_name = str(sys_settings.get("organization_name", settings.SEED_ORG_NAME))
    if not bool(sys_settings.get("enable_email_notifications", True)):
        return False, org_name
    return True, org_name


def _get_active_emails_for_roles(
    db: Session,
    roles: set[RoleEnum],
    *,
    exclude_user_id: int | None = None,
) -> list[str]:
    role_values = [role.value for role in roles]
    rows = (
        db.query(User.id, User.email)
        .join(UserRole, UserRole.user_id == User.id)
        .filter(
            User.is_active.is_(True),
            User.email.isnot(None),
            UserRole.role.in_(role_values),
        )
        .distinct()
        .all()
    )
    valid_pairs = [
        (uid, (email or "").strip())
        for uid, email in rows
        if (email or "").strip() and "@" in (email or "")
    ]
    if exclude_user_id is not None:
        non_author = [email for uid, email in valid_pairs if uid != exclude_user_id]
        if non_author:
            return _dedupe_emails(non_author)
    return _dedupe_emails([email for _, email in valid_pairs])


def _resolve_requester(db: Session, req: PurchaseRequest) -> User | None:
    if req.requester is not None:
        return req.requester
    if req.requester_id is not None:
        return db.get(User, req.requester_id)
    return None


def _base_request_details(req: PurchaseRequest, requester: User | None) -> list[tuple[str, str]]:
    details: list[tuple[str, str]] = [
        ("Pedido", f"#{req.id}"),
        ("Item", req.item_name),
        ("Quantidade", f"{_format_quantity_pt(req.quantity)} {req.unit}"),
    ]
    if requester is not None:
        details.append(("Solicitante", requester.full_name))
    if req.category is not None:
        details.append(("Categoria", req.category.name))
    estimated_str = _format_brl_pt(req.estimated_total_brl)
    if estimated_str is not None:
        details.append(("Valor estimado", estimated_str))
    if req.urgency == UrgencyEnum.URGENTE.value:
        urgency_text = "Urgente"
        if req.urgency_reason:
            urgency_text = f"Urgente — {req.urgency_reason}"
        details.append(("Prioridade", urgency_text))
    return details


def schedule_notify_request_created(
    db: Session,
    background_tasks: BackgroundTasks,
    req: PurchaseRequest,
) -> None:
    ready, org_name = _notifications_ready(db)
    if not ready:
        return

    recipients = _get_active_emails_for_roles(
        db,
        {RoleEnum.APROVADOR, RoleEnum.COORDENACAO},
        exclude_user_id=req.requester_id,
    )
    if not recipients:
        return

    is_urgent = req.urgency == UrgencyEnum.URGENTE.value
    prefix = "[URGENTE] " if is_urgent else ""
    subject = f"{prefix}Novo pedido #{req.id} — {req.item_name}"
    requester = _resolve_requester(db, req)
    text_body, html_body = _render_email_bodies(
        org_name=org_name,
        heading=f"Novo pedido de compra #{req.id}",
        intro="Um novo pedido foi aberto e aguarda análise na fila de aprovação.",
        details=_base_request_details(req, requester),
        cta_label="Abrir fila de aprovação",
        cta_url=_build_public_url("/para-aprovar"),
        urgent=is_urgent,
    )
    background_tasks.add_task(
        _send_email_safe,
        to_emails=recipients,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
    )


def schedule_notify_request_approved(
    db: Session,
    background_tasks: BackgroundTasks,
    req: PurchaseRequest,
) -> None:
    ready, org_name = _notifications_ready(db)
    if not ready:
        return

    requester = _resolve_requester(db, req)
    is_urgent = req.urgency == UrgencyEnum.URGENTE.value
    prefix = "[URGENTE] " if is_urgent else ""

    if req.status == RequestStatusEnum.AGUARDANDO_FINANCEIRO.value:
        recipients = _get_active_emails_for_roles(db, {RoleEnum.FINANCEIRO})
        if not recipients:
            return
        subject = f"{prefix}Pedido #{req.id} aguarda aprovação do Financeiro — {req.item_name}"
        text_body, html_body = _render_email_bodies(
            org_name=org_name,
            heading=f"Pedido #{req.id} encaminhado ao Financeiro",
            intro=(
                "A 1ª etapa de aprovação (Coordenação) foi concluída. "
                "O pedido agora aguarda aprovação do Financeiro."
            ),
            details=_base_request_details(req, requester),
            cta_label="Abrir fila de aprovação",
            cta_url=_build_public_url("/para-aprovar"),
            urgent=is_urgent,
        )
        background_tasks.add_task(
            _send_email_safe,
            to_emails=recipients,
            subject=subject,
            text_body=text_body,
            html_body=html_body,
        )
        return

    if req.status == RequestStatusEnum.APROVADO.value:
        buyer_emails = _get_active_emails_for_roles(db, {RoleEnum.COMPRADOR})
        requester_email = requester.email if requester is not None else None
        recipients = _dedupe_emails([requester_email, *buyer_emails])
        if not recipients:
            return
        subject = f"{prefix}Pedido #{req.id} aprovado para compra — {req.item_name}"
        text_body, html_body = _render_email_bodies(
            org_name=org_name,
            heading=f"Pedido #{req.id} aprovado",
            intro="O pedido de compra foi aprovado e está liberado para o setor de compras.",
            details=_base_request_details(req, requester),
            cta_label="Acessar sistema",
            cta_url=_build_public_url("/para-comprar"),
            urgent=is_urgent,
        )
        background_tasks.add_task(
            _send_email_safe,
            to_emails=recipients,
            subject=subject,
            text_body=text_body,
            html_body=html_body,
        )


def schedule_notify_request_rejected(
    db: Session,
    background_tasks: BackgroundTasks,
    req: PurchaseRequest,
) -> None:
    ready, org_name = _notifications_ready(db)
    if not ready:
        return

    requester = _resolve_requester(db, req)
    recipients = _dedupe_emails([requester.email if requester is not None else None])
    if not recipients:
        return

    reason = (req.cancellation_or_rejection_reason or "").strip() or "Motivo não informado."
    details = _base_request_details(req, requester)
    details.append(("Motivo da rejeição", reason))

    subject = f"Pedido #{req.id} rejeitado — {req.item_name}"
    text_body, html_body = _render_email_bodies(
        org_name=org_name,
        heading=f"Pedido #{req.id} não foi aprovado",
        intro="Seu pedido de compra foi rejeitado. Confira o motivo abaixo:",
        details=details,
        cta_label="Ver meus pedidos",
        cta_url=_build_public_url("/meus-pedidos"),
    )
    background_tasks.add_task(
        _send_email_safe,
        to_emails=recipients,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
    )


def schedule_notify_request_delivered(
    db: Session,
    background_tasks: BackgroundTasks,
    req: PurchaseRequest,
) -> None:
    ready, org_name = _notifications_ready(db)
    if not ready:
        return

    requester = _resolve_requester(db, req)
    recipients = _dedupe_emails([requester.email if requester is not None else None])
    if not recipients:
        return

    subject = f"Pedido #{req.id} entregue — confirme o recebimento"
    text_body, html_body = _render_email_bodies(
        org_name=org_name,
        heading=f"Pedido #{req.id} foi entregue",
        intro=(
            "O item do seu pedido foi marcado como entregue. "
            "Por favor, acesse o sistema para confirmar o recebimento."
        ),
        details=_base_request_details(req, requester),
        cta_label="Confirmar recebimento",
        cta_url=_build_public_url("/meus-pedidos"),
    )
    background_tasks.add_task(
        _send_email_safe,
        to_emails=recipients,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
    )
