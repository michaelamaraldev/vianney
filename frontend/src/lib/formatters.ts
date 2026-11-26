import {
  STATUS_LABELS,
  URGENCY_LABELS,
  type RequestStatus,
  type Urgency,
} from "../types/api";

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const quantityFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 3,
});

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatCurrencyBRL(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) {
    return "—";
  }
  return currencyFormatter.format(num);
}

export function formatDateBR(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return dateFormatter.format(date);
}

export function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return dateTimeFormatter.format(date);
}

export function formatQuantity(qty: number | string, unit: string): string {
  const num = typeof qty === "number" ? qty : Number(qty);
  const formattedQty = Number.isFinite(num) ? quantityFormatter.format(num) : String(qty);
  return `${formattedQty} ${unit}`;
}

export function buildWhatsAppShareUrl(req: {
  id: number;
  item_name: string;
  quantity: number | string;
  unit: string;
  urgency: string;
  status: string;
}): string {
  const statusLabel =
    STATUS_LABELS[req.status as RequestStatus] ?? req.status;
  const urgencyLabel =
    URGENCY_LABELS[req.urgency as Urgency] ?? req.urgency;
  const qtyText = formatQuantity(req.quantity, req.unit);

  const message = `Pedido #${req.id} — ${req.item_name} (${qtyText}) | Urgência: ${urgencyLabel} | Status: ${statusLabel}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
