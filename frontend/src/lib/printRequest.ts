import {
  QUOTE_TYPE_LABELS,
  STATUS_LABELS,
  URGENCY_LABELS,
  type PurchaseRequestDetail,
} from "../types/api";
import {
  formatCurrencyBRL,
  formatDateTimeBR,
  formatQuantity,
} from "./formatters";

function escapeHtml(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function printPurchaseRequest(
  req: PurchaseRequestDetail,
  organizationName?: string,
): void {
  const org = organizationName?.trim() || "Associação de Assistência Social São João Vianney";
  const statusLabel = STATUS_LABELS[req.status] ?? req.status;
  const urgencyLabel = URGENCY_LABELS[req.urgency] ?? req.urgency;
  const printedAt = formatDateTimeBR(new Date().toISOString());

  const quotesRows = req.quotes
    .map(
      (q) => `
      <tr>
        <td>${escapeHtml(QUOTE_TYPE_LABELS[q.quote_type] ?? q.quote_type)}</td>
        <td>${escapeHtml(q.supplier_name || "—")}</td>
        <td>${escapeHtml(formatCurrencyBRL(q.amount_brl))}</td>
        <td>${escapeHtml(q.file_original_name || "—")}</td>
        <td>${escapeHtml(formatDateTimeBR(q.created_at))}</td>
      </tr>`,
    )
    .join("");

  const timelineRows = req.timeline_events
    .map(
      (ev) => `
      <li>
        <span class="tl-date">${escapeHtml(formatDateTimeBR(ev.created_at))}</span>
        <span class="tl-msg">${escapeHtml(ev.message)}</span>
        ${ev.actor_user ? `<span class="tl-actor">(${escapeHtml(ev.actor_user.full_name)})</span>` : ""}
      </li>`,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Pedido #${req.id} - ${escapeHtml(req.item_name)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      margin: 24px;
      font-size: 13px;
      line-height: 1.45;
    }
    .header {
      border-bottom: 2px solid #0a1033;
      padding-bottom: 12px;
      margin-bottom: 18px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
    }
    .org { font-size: 16px; font-weight: 700; color: #0a1033; }
    .sub { font-size: 12px; color: #475569; margin-top: 2px; }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      background: #f8fafc;
      color: #0a1033;
    }
    .badge-urgent { border-color: #fca5a5; background: #fef2f2; color: #991b1b; margin-left: 6px; }
    h1 { font-size: 18px; margin: 0 0 12px; color: #0a1033; }
    h2 {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #475569;
      margin: 20px 0 8px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px 18px;
    }
    .field-full { grid-column: span 2; }
    .label { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.03em; }
    .value { font-size: 13px; font-weight: 600; color: #0f172a; margin-top: 2px; white-space: pre-wrap; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
    th { background: #f8fafc; color: #334155; font-weight: 600; }
    ul.timeline { list-style: none; padding: 0; margin: 6px 0 0; }
    ul.timeline li { padding: 4px 0; border-bottom: 1px dashed #e2e8f0; font-size: 12px; }
    .tl-date { font-weight: 600; color: #475569; margin-right: 8px; }
    .tl-actor { color: #64748b; margin-left: 6px; }
    .footer {
      margin-top: 28px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      font-size: 11px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      body { margin: 12mm; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="org">${escapeHtml(org)}</div>
      <div class="sub">Ficha de Pedido de Compra</div>
    </div>
    <div>
      <span class="badge">${escapeHtml(statusLabel)}</span>
      ${req.urgency === "URGENTE" ? `<span class="badge badge-urgent">${escapeHtml(urgencyLabel)}</span>` : ""}
    </div>
  </div>

  <h1>Pedido #${req.id} — ${escapeHtml(req.item_name)}</h1>

  <div class="grid">
    <div>
      <div class="label">Solicitante</div>
      <div class="value">${escapeHtml(req.requester.full_name)}</div>
    </div>
    <div>
      <div class="label">Data de Abertura</div>
      <div class="value">${escapeHtml(formatDateTimeBR(req.created_at))}</div>
    </div>
    <div>
      <div class="label">Categoria</div>
      <div class="value">${escapeHtml(req.category.name)}</div>
    </div>
    <div>
      <div class="label">Quantidade</div>
      <div class="value">${escapeHtml(formatQuantity(req.quantity, req.unit))}</div>
    </div>
    ${
      req.department
        ? `<div><div class="label">Departamento</div><div class="value">${escapeHtml(req.department.name)}</div></div>`
        : ""
    }
    <div>
      <div class="label">Fornecedor</div>
      <div class="value">${escapeHtml(req.supplier_name || "—")}</div>
    </div>
    <div>
      <div class="label">Valor Estimado</div>
      <div class="value">${escapeHtml(formatCurrencyBRL(req.estimated_total_brl))}</div>
    </div>
    <div>
      <div class="label">Valor Pago</div>
      <div class="value">${escapeHtml(formatCurrencyBRL(req.paid_total_brl))}</div>
    </div>
    ${
      req.urgency === "URGENTE" && req.urgency_reason
        ? `<div class="field-full"><div class="label">Justificativa da Urgência</div><div class="value">${escapeHtml(req.urgency_reason)}</div></div>`
        : ""
    }
    ${
      req.item_details
        ? `<div class="field-full"><div class="label">Observações / Detalhes</div><div class="value">${escapeHtml(req.item_details)}</div></div>`
        : ""
    }
    ${
      req.cancellation_or_rejection_reason
        ? `<div class="field-full"><div class="label">${req.status === "REJEITADO" ? "Motivo da Rejeição" : "Motivo do Cancelamento"}</div><div class="value">${escapeHtml(req.cancellation_or_rejection_reason)}</div></div>`
        : ""
    }
  </div>

  ${
    req.quotes.length > 0
      ? `<h2>Orçamentos e Comprovantes (${req.quotes.length})</h2>
         <table>
           <thead>
             <tr><th>Tipo</th><th>Fornecedor</th><th>Valor</th><th>Arquivo</th><th>Data</th></tr>
           </thead>
           <tbody>${quotesRows}</tbody>
         </table>`
      : ""
  }

  <h2>Linha do Tempo</h2>
  <ul class="timeline">${timelineRows || "<li>Nenhum evento registrado.</li>"}</ul>

  <div class="footer">
    <span>${escapeHtml(org)}</span>
    <span>Impresso em ${escapeHtml(printedAt)}</span>
  </div>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 500);
  };

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  };
  iframe.srcdoc = html;
}
