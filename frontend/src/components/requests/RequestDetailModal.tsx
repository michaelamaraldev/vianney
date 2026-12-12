import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  MessageCircle,
  PackagePlus,
  Paperclip,
  Plus,
  ShoppingCart,
  ThumbsDown,
  ThumbsUp,
  Truck,
  Upload,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { api, ApiError } from "../../lib/api";
import {
  buildWhatsAppShareUrl,
  formatCurrencyBRL,
  formatDateTimeBR,
  formatQuantity,
} from "../../lib/formatters";
import { compressImageIfNeeded } from "../../lib/imageCompression";
import {
  QUOTE_TYPE_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  type CatalogItem,
  type PurchaseRequestDetail,
  type QuoteType,
  type Role,
} from "../../types/api";
import {
  AlertBox,
  Badge,
  Button,
  Input,
  Label,
  Select,
  Skeleton,
  Textarea,
} from "../ui/primitives";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ACCEPTED_FILE_TYPES = ".pdf,.jpg,.jpeg,.png,.webp";

function parseOptionalBrl(raw: string): number | null | "invalid" {
  const cleaned = raw.trim().replace(/^R\$\s*/i, "");
  if (!cleaned) return null;
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return "invalid";
  return Math.round(parsed * 100) / 100;
}

function getRoleLabel(role: string): string {
  return ROLE_LABELS[role as Role] ?? role;
}

function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

interface RequestDetailModalProps {
  requestId: number | null;
  onClose: () => void;
  onUpdated: () => void;
  onCopyRequest?: (request: PurchaseRequestDetail) => void;
}

export function RequestDetailModal({
  requestId,
  onClose,
  onUpdated,
  onCopyRequest,
}: RequestDetailModalProps) {
  const { user, settings, hasAnyRole } = useAuth();

  const [detail, setDetail] = useState<PurchaseRequestDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Aprovação / Rejeição
  const [approvalNotes, setApprovalNotes] = useState("");
  const [isApproving, setIsApproving] = useState(false);
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [isRejecting, setIsRejecting] = useState(false);

  // Registrar Compra
  const [paidTotalInput, setPaidTotalInput] = useState("");
  const [purchaseSupplier, setPurchaseSupplier] = useState("");
  const [purchaseNotes, setPurchaseNotes] = useState("");
  const [purchaseReceiptFile, setPurchaseReceiptFile] = useState<File | null>(null);
  const [isMarkingPurchased, setIsMarkingPurchased] = useState(false);

  // Registrar Entrega
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [isMarkingDelivered, setIsMarkingDelivered] = useState(false);

  // Confirmação de Recebimento & Baixa Assistida
  const [isConfirmingReceipt, setIsConfirmingReceipt] = useState(false);
  const [showAssistedForm, setShowAssistedForm] = useState(false);
  const [assistedNote, setAssistedNote] = useState("");
  const [isConfirmingAssisted, setIsConfirmingAssisted] = useState(false);

  // Anexar Orçamento / Cotação / Comprovante
  const [showQuoteForm, setShowQuoteForm] = useState(false);
  const [quoteType, setQuoteType] = useState<QuoteType>("COTACAO_COMPRADOR");
  const [quoteAmountInput, setQuoteAmountInput] = useState("");
  const [quoteSupplier, setQuoteSupplier] = useState("");
  const [quoteUrl, setQuoteUrl] = useState("");
  const [quoteNotes, setQuoteNotes] = useState("");
  const [quoteFile, setQuoteFile] = useState<File | null>(null);
  const [isUploadingQuote, setIsUploadingQuote] = useState(false);

  // Cancelamento
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);

  // Entrada no Estoque
  const [stockCatalogItems, setStockCatalogItems] = useState<CatalogItem[]>([]);
  const [isLoadingStockItems, setIsLoadingStockItems] = useState(false);
  const [selectedStockItemId, setSelectedStockItemId] = useState("");
  const [stockExpiryDate, setStockExpiryDate] = useState("");
  const [stockEntryNotes, setStockEntryNotes] = useState("");
  const [isCreatingQuickItem, setIsCreatingQuickItem] = useState(false);
  const [isRegisteringStockEntry, setIsRegisteringStockEntry] = useState(false);

  const resetActionForms = useCallback(() => {
    setApprovalNotes("");
    setShowRejectForm(false);
    setRejectReason("");
    setPaidTotalInput("");
    setPurchaseSupplier("");
    setPurchaseNotes("");
    setPurchaseReceiptFile(null);
    setDeliveryNotes("");
    setShowAssistedForm(false);
    setAssistedNote("");
    setShowQuoteForm(false);
    setQuoteAmountInput("");
    setQuoteSupplier("");
    setQuoteUrl("");
    setQuoteNotes("");
    setQuoteFile(null);
    setShowCancelForm(false);
    setCancelReason("");
    setSelectedStockItemId("");
    setStockExpiryDate("");
    setStockEntryNotes("");
  }, []);

  const loadDetail = useCallback(async (id: number) => {
    setIsLoading(true);
    setError(null);
    setActionError(null);
    try {
      const data = await api.getRequest(id);
      setDetail(data);
      setPurchaseSupplier(data.supplier_name ?? "");
      setSelectedStockItemId(
        data.catalog_item_id ? String(data.catalog_item_id) : "",
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar os detalhes deste pedido.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (requestId === null) {
      setDetail(null);
      setError(null);
      setActionError(null);
      setActionSuccess(null);
      resetActionForms();
      return;
    }
    setActionSuccess(null);
    resetActionForms();
    void loadDetail(requestId);
  }, [requestId, loadDetail, resetActionForms]);

  useEffect(() => {
    if (requestId === null) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [requestId, onClose]);

  const canRegisterStockEntry = Boolean(
    settings?.enable_stock &&
      detail &&
      (detail.status === "COMPRADO" ||
        detail.status === "ENTREGUE_AGUARDANDO_CONFIRMACAO" ||
        detail.status === "CONCLUIDO") &&
      hasAnyRole("COMPRADOR", "ADMIN") &&
      !detail.stock_entry_registered,
  );

  useEffect(() => {
    if (!canRegisterStockEntry) return;
    let active = true;
    setIsLoadingStockItems(true);
    api
      .listStockItems()
      .then((items) => {
        if (!active) return;
        const activeItems = items.filter((item) => item.is_active);
        setStockCatalogItems(activeItems);
      })
      .catch(() => {
        // Nao bloqueia o restante do modal
      })
      .finally(() => {
        if (active) setIsLoadingStockItems(false);
      });
    return () => {
      active = false;
    };
  }, [canRegisterStockEntry, detail?.id]);

  if (requestId === null) return null;

  const isRequester = Boolean(user && detail && user.id === detail.requester.id);

  const canApproveOrReject = Boolean(
    detail &&
      ((detail.status === "AGUARDANDO_APROVACAO" &&
        hasAnyRole("APROVADOR", "COORDENACAO")) ||
        (detail.status === "AGUARDANDO_FINANCEIRO" && hasAnyRole("FINANCEIRO"))),
  );

  const canMarkPurchased = Boolean(
    detail && detail.status === "APROVADO" && hasAnyRole("COMPRADOR"),
  );

  const canMarkDelivered = Boolean(
    detail && detail.status === "COMPRADO" && hasAnyRole("COMPRADOR"),
  );

  const isReceiptConfirmableStatus = Boolean(
    detail &&
      (detail.status === "COMPRADO" ||
        detail.status === "ENTREGUE_AGUARDANDO_CONFIRMACAO"),
  );

  const canConfirmOwnReceipt = isReceiptConfirmableStatus && isRequester;
  const canConfirmAssistedReceipt =
    isReceiptConfirmableStatus && !isRequester && hasAnyRole("COMPRADOR", "ADMIN");

  const isTerminalStatus = Boolean(
    detail && (detail.status === "REJEITADO" || detail.status === "CANCELADO"),
  );

  const canAddQuote = Boolean(
    detail &&
      !isTerminalStatus &&
      (hasAnyRole("COMPRADOR", "APROVADOR", "ADMIN") ||
        (isRequester &&
          (detail.status === "AGUARDANDO_APROVACAO" ||
            detail.status === "AGUARDANDO_FINANCEIRO"))),
  );

  const canCancel = Boolean(
    detail &&
      ((isRequester && detail.status === "AGUARDANDO_APROVACAO") ||
        (hasAnyRole(
          "APROVADOR",
          "COORDENACAO",
          "FINANCEIRO",
          "COMPRADOR",
          "ADMIN",
        ) &&
          (detail.status === "AGUARDANDO_APROVACAO" ||
            detail.status === "AGUARDANDO_FINANCEIRO" ||
            detail.status === "APROVADO"))),
  );

  const isTwoStepFlow = settings?.approval_flow_mode === "TWO_STEP_COORD_FIN";

  const hasOperationalMetadata = Boolean(
    detail &&
      (detail.purchased_at ||
        detail.purchased_by ||
        detail.delivered_at ||
        detail.received_confirmed_at ||
        detail.received_confirmed_by),
  );

  function handleSelectPurchaseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setActionError(null);
    if (file && file.size > MAX_UPLOAD_BYTES) {
      setActionError("O arquivo selecionado ultrapassa o limite de 5 MB.");
      event.target.value = "";
      setPurchaseReceiptFile(null);
      return;
    }
    setPurchaseReceiptFile(file);
  }

  function handleSelectQuoteFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setActionError(null);
    if (file && file.size > MAX_UPLOAD_BYTES) {
      setActionError("O arquivo selecionado ultrapassa o limite de 5 MB.");
      event.target.value = "";
      setQuoteFile(null);
      return;
    }
    setQuoteFile(file);
  }

  async function handleApprove() {
    if (!detail || isApproving) return;
    setIsApproving(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await api.approveRequest(
        detail.id,
        approvalNotes.trim() || undefined,
      );
      setDetail(updated);
      setApprovalNotes("");
      setShowRejectForm(false);
      setRejectReason("");
      const successMsg =
        updated.status === "AGUARDANDO_FINANCEIRO"
          ? "1ª etapa aprovada! Pedido encaminhado para aprovação do Financeiro."
          : "Pedido aprovado com sucesso! Liberado para compras.";
      setActionSuccess(successMsg);
      toast.success(successMsg);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível aprovar o pedido.",
      );
    } finally {
      setIsApproving(false);
    }
  }

  async function handleReject() {
    if (!detail || isRejecting) return;
    const trimmed = rejectReason.trim();
    if (trimmed.length < 3) {
      setActionError("Informe o motivo da rejeição com pelo menos 3 caracteres.");
      return;
    }
    setIsRejecting(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await api.rejectRequest(detail.id, trimmed);
      setDetail(updated);
      setShowRejectForm(false);
      setRejectReason("");
      const rejectMsg = "Pedido rejeitado e registrado no histórico.";
      setActionSuccess(rejectMsg);
      toast.success(rejectMsg);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível rejeitar o pedido.",
      );
    } finally {
      setIsRejecting(false);
    }
  }

  async function handleMarkPurchased() {
    if (!detail || isMarkingPurchased) return;
    const parsedPaid = parseOptionalBrl(paidTotalInput);
    if (parsedPaid === "invalid") {
      setActionError("Informe um valor final pago válido (ex.: 149,90).");
      return;
    }

    setIsMarkingPurchased(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await api.markPurchased(detail.id, {
        paid_total_brl: parsedPaid,
        supplier_name: purchaseSupplier.trim() || null,
        notes: purchaseNotes.trim() || null,
      });

      let finalDetail = updated;
      let receiptWarning: string | null = null;

      if (purchaseReceiptFile) {
        try {
          const compressed = await compressImageIfNeeded(purchaseReceiptFile);
          const formData = new FormData();
          formData.append("quote_type", "COMPROVANTE_COMPRA");
          if (parsedPaid !== null) {
            formData.append("amount_brl", String(parsedPaid));
          }
          if (purchaseSupplier.trim()) {
            formData.append("supplier_name", purchaseSupplier.trim());
          }
          if (purchaseNotes.trim()) {
            formData.append("notes", purchaseNotes.trim());
          }
          formData.append("file", compressed, compressed.name);
          await api.uploadRequestQuote(detail.id, formData);
          finalDetail = await api.getRequest(detail.id);
        } catch (uploadErr) {
          receiptWarning =
            uploadErr instanceof ApiError
              ? uploadErr.message
              : "A compra foi registrada, mas não foi possível anexar o comprovante agora.";
        }
      }

      setDetail(finalDetail);
      setPaidTotalInput("");
      setPurchaseNotes("");
      setPurchaseReceiptFile(null);
      if (receiptWarning) {
        setActionError(
          `Compra registrada, porém houve falha ao enviar o comprovante: ${receiptWarning}`,
        );
        toast.warning("Compra registrada, mas houve falha ao enviar o comprovante.");
      } else {
        const purchaseMsg = purchaseReceiptFile
          ? "Compra registrada e comprovante anexado com sucesso!"
          : "Compra registrada com sucesso!";
        setActionSuccess(purchaseMsg);
        toast.success(purchaseMsg);
      }
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível registrar a compra.",
      );
    } finally {
      setIsMarkingPurchased(false);
    }
  }

  async function handleMarkDelivered() {
    if (!detail || isMarkingDelivered) return;
    setIsMarkingDelivered(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await api.markDelivered(
        detail.id,
        deliveryNotes.trim() || undefined,
      );
      setDetail(updated);
      setDeliveryNotes("");
      const deliveryMsg =
        "Entrega registrada! Aguardando confirmação de recebimento do solicitante.";
      setActionSuccess(deliveryMsg);
      toast.success(deliveryMsg);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível registrar a entrega.",
      );
    } finally {
      setIsMarkingDelivered(false);
    }
  }

  async function handleConfirmReceipt() {
    if (!detail || isConfirmingReceipt) return;
    setIsConfirmingReceipt(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await api.confirmReceipt(detail.id);
      setDetail(updated);
      const receiptMsg = "Recebimento confirmado com sucesso! Pedido concluído.";
      setActionSuccess(receiptMsg);
      toast.success(receiptMsg);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível confirmar o recebimento.",
      );
    } finally {
      setIsConfirmingReceipt(false);
    }
  }

  async function handleConfirmAssistedReceipt() {
    if (!detail || isConfirmingAssisted) return;
    const trimmed = assistedNote.trim();
    if (trimmed.length < 3) {
      setActionError(
        "Informe uma justificativa para a baixa assistida (pelo menos 3 caracteres).",
      );
      return;
    }

    setIsConfirmingAssisted(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await api.confirmReceipt(detail.id, trimmed);
      setDetail(updated);
      setShowAssistedForm(false);
      setAssistedNote("");
      const assistedMsg =
        "Baixa assistida registrada com sucesso! Pedido concluído.";
      setActionSuccess(assistedMsg);
      toast.success(assistedMsg);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível registrar a baixa assistida.",
      );
    } finally {
      setIsConfirmingAssisted(false);
    }
  }

  async function handleUploadQuote() {
    if (!detail || isUploadingQuote) return;
    const parsedAmount = parseOptionalBrl(quoteAmountInput);
    if (parsedAmount === "invalid") {
      setActionError("Informe um valor de orçamento válido (ex.: 85,50).");
      return;
    }

    const trimmedUrl = quoteUrl.trim();
    if (trimmedUrl && !isSafeHttpUrl(trimmedUrl)) {
      setActionError("Informe um link válido iniciado por http:// ou https://.");
      return;
    }
    if (parsedAmount === null && !trimmedUrl && !quoteFile) {
      setActionError(
        "Informe ao menos o valor, um link ou um arquivo para anexar o orçamento.",
      );
      return;
    }

    setIsUploadingQuote(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const formData = new FormData();
      formData.append("quote_type", quoteType);
      if (parsedAmount !== null) {
        formData.append("amount_brl", String(parsedAmount));
      }
      if (quoteSupplier.trim()) {
        formData.append("supplier_name", quoteSupplier.trim());
      }
      if (trimmedUrl) {
        formData.append("supplier_url", trimmedUrl);
      }
      if (quoteNotes.trim()) {
        formData.append("notes", quoteNotes.trim());
      }
      if (quoteFile) {
        const compressed = await compressImageIfNeeded(quoteFile);
        formData.append("file", compressed, compressed.name);
      }

      await api.uploadRequestQuote(detail.id, formData);
      const refreshed = await api.getRequest(detail.id);
      setDetail(refreshed);
      setShowQuoteForm(false);
      setQuoteAmountInput("");
      setQuoteSupplier("");
      setQuoteUrl("");
      setQuoteNotes("");
      setQuoteFile(null);
      const quoteMsg = "Orçamento/anexo adicionado com sucesso!";
      setActionSuccess(quoteMsg);
      toast.success(quoteMsg);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível anexar o orçamento.",
      );
    } finally {
      setIsUploadingQuote(false);
    }
  }

  async function handleCancelRequest() {
    if (!detail || isCancelling) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setActionError(
        "Informe o motivo do cancelamento (pelo menos 3 caracteres).",
      );
      return;
    }

    setIsCancelling(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await api.cancelRequest(detail.id, trimmed);
      setDetail(updated);
      setShowCancelForm(false);
      setCancelReason("");
      const cancelMsg = "Pedido cancelado com sucesso.";
      setActionSuccess(cancelMsg);
      toast.success(cancelMsg);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível cancelar o pedido.",
      );
    } finally {
      setIsCancelling(false);
    }
  }

  const selectedStockItem =
    stockCatalogItems.find((item) => String(item.id) === selectedStockItemId) ??
    null;

  async function handleQuickCreateStockItem() {
    if (!detail || isCreatingQuickItem) return;
    setIsCreatingQuickItem(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const created = await api.createStockItem({
        name: detail.item_name.trim(),
        category_id: detail.category.id,
        default_unit: detail.unit,
        tracks_expiry: true,
        min_stock_quantity: null,
      });
      setStockCatalogItems((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setSelectedStockItemId(String(created.id));
      const quickItemMsg = `Item "${created.name}" criado no catálogo de estoque e selecionado abaixo.`;
      setActionSuccess(quickItemMsg);
      toast.success(`Item "${created.name}" cadastrado no estoque!`);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível criar o item no catálogo de estoque.",
      );
    } finally {
      setIsCreatingQuickItem(false);
    }
  }

  async function handleRegisterStockEntry() {
    if (!detail || isRegisteringStockEntry) return;
    setActionError(null);
    setActionSuccess(null);

    const parsedCatalogId = Number(selectedStockItemId);
    if (!parsedCatalogId) {
      setActionError(
        "Escolha um item do catálogo de estoque ou clique no botão para cadastrá-lo rapidamente.",
      );
      return;
    }

    if (selectedStockItem?.tracks_expiry && !stockExpiryDate) {
      setActionError(
        "Este item controla validade. Informe a data de validade do lote.",
      );
      return;
    }

    const qty = Number(detail.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setActionError("Quantidade inválida no pedido para dar entrada no estoque.");
      return;
    }

    setIsRegisteringStockEntry(true);
    try {
      await api.registerStockEntry({
        catalog_item_id: parsedCatalogId,
        quantity: qty,
        expiry_date: stockExpiryDate || null,
        source: "PEDIDO",
        request_id: detail.id,
        notes: stockEntryNotes.trim() || null,
      });
      const refreshed = await api.getRequest(detail.id);
      setDetail(refreshed);
      setStockExpiryDate("");
      setStockEntryNotes("");
      const stockEntryMsg = "Entrada registrada no estoque com sucesso!";
      setActionSuccess(stockEntryMsg);
      toast.success(stockEntryMsg);
      onUpdated();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível registrar a entrada no estoque.",
      );
    } finally {
      setIsRegisteringStockEntry(false);
    }
  }

  function openQuoteForm() {
    setActionError(null);
    if (hasAnyRole("COMPRADOR", "APROVADOR", "ADMIN")) {
      setQuoteType(
        detail?.status === "COMPRADO" ||
          detail?.status === "ENTREGUE_AGUARDANDO_CONFIRMACAO" ||
          detail?.status === "CONCLUIDO"
          ? "COMPROVANTE_COMPRA"
          : "COTACAO_COMPRADOR",
      );
    } else {
      setQuoteType("ESTIMATIVA_SOLICITANTE");
    }
    setShowQuoteForm(true);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1033]/55 p-3 backdrop-blur-[2px] sm:p-4 vianney-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-detail-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white vianney-shadow-modal vianney-modal-in">
        {/* Cabecalho */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/90 bg-[#F7FAFB] px-6 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="request-detail-modal-title"
              className="font-display text-xl font-bold text-[#0A1033] tabular-nums"
            >
              Pedido #{requestId}
            </h2>
            {detail && (
              <>
                <Badge tone={STATUS_TONES[detail.status]}>
                  {STATUS_LABELS[detail.status]}
                </Badge>
                {detail.urgency === "URGENTE" && (
                  <Badge tone="red">URGENTE</Badge>
                )}
                {settings?.enable_stock && detail.stock_entry_registered && (
                  <Badge tone="green">Entrada registrada no estoque</Badge>
                )}
              </>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="px-4 text-sm"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Fechar</span>
          </Button>
        </div>

        {/* Corpo com rolagem */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {isLoading && (
            <div
              className="space-y-5 py-2"
              aria-busy="true"
              aria-label="Carregando informações do pedido..."
            >
              <Skeleton className="h-24 w-full rounded-xl" />
              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-4">
                  <Skeleton className="h-56 w-full rounded-xl" />
                  <Skeleton className="h-36 w-full rounded-xl" />
                </div>
                <div className="space-y-4">
                  <Skeleton className="h-64 w-full rounded-xl" />
                </div>
              </div>
            </div>
          )}

          {error && (
            <AlertBox tone="error" title="Erro ao carregar pedido">
              {error}
            </AlertBox>
          )}

          {actionError && (
            <AlertBox tone="error" title="Não foi possível concluir a ação">
              {actionError}
            </AlertBox>
          )}

          {actionSuccess && (
            <AlertBox tone="success" title="Tudo certo!">
              {actionSuccess}
            </AlertBox>
          )}

          {detail && !isLoading && (
            <>
              {/* ACAO DO MOMENTO: Aprovar / Rejeitar */}
              {canApproveOrReject && (
                <section className="rounded-xl border border-amber-300 bg-amber-50/75 p-5 shadow-[0_1px_2px_rgba(10,16,51,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-amber-900">
                        Ação do Momento
                      </p>
                      <h3 className="mt-0.5 font-display text-lg font-bold text-[#0A1033]">
                        {detail.status === "AGUARDANDO_FINANCEIRO"
                          ? "Aprovação Financeira (2ª etapa)"
                          : isTwoStepFlow
                            ? "Aprovação da Coordenação (1ª etapa)"
                            : "Decisão de Aprovação"}
                      </h3>
                    </div>
                    <Badge tone="amber">
                      {STATUS_LABELS[detail.status]}
                    </Badge>
                  </div>

                  {!showRejectForm ? (
                    <div className="mt-4 space-y-4">
                      <div>
                        <Label htmlFor="approval-notes">
                          Observação da aprovação (opcional)
                        </Label>
                        <Textarea
                          id="approval-notes"
                          value={approvalNotes}
                          onChange={(e) => setApprovalNotes(e.target.value)}
                          placeholder="Ex.: Aprovado conforme orçamento anexo"
                          rows={2}
                        />
                      </div>

                      <div className="flex flex-wrap gap-3">
                        <Button
                          type="button"
                          onClick={() => void handleApprove()}
                          isLoading={isApproving}
                          loadingText="Aprovando..."
                          className="bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-600"
                        >
                          <ThumbsUp className="h-5 w-5" aria-hidden="true" />
                          <span>Aprovar Pedido</span>
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          onClick={() => {
                            setShowRejectForm(true);
                            setActionError(null);
                          }}
                          disabled={isApproving}
                        >
                          <ThumbsDown className="h-5 w-5" aria-hidden="true" />
                          <span>Rejeitar Pedido</span>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-4 rounded-lg border border-red-200 bg-white p-4">
                      <div>
                        <Label htmlFor="reject-reason" required>
                          Motivo da rejeição
                        </Label>
                        <Textarea
                          id="reject-reason"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Explique de forma clara por que o pedido está sendo rejeitado"
                          rows={3}
                        />
                        <p className="mt-1 text-sm text-slate-600">
                          Mínimo de 3 caracteres ({rejectReason.trim().length} digitados).
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <Button
                          type="button"
                          variant="danger"
                          onClick={() => void handleReject()}
                          isLoading={isRejecting}
                          loadingText="Rejeitando..."
                        >
                          <ThumbsDown className="h-5 w-5" aria-hidden="true" />
                          <span>Confirmar Rejeição</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setShowRejectForm(false);
                            setRejectReason("");
                            setActionError(null);
                          }}
                          disabled={isRejecting}
                        >
                          Voltar
                        </Button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* ACAO DO MOMENTO: Registrar Compra */}
              {canMarkPurchased && (
                <section className="rounded-xl border border-[#1EA7B4]/40 bg-[#EBF7F8]/70 p-5 shadow-[0_1px_2px_rgba(10,16,51,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#0F6872]">
                        Ação do Momento
                      </p>
                      <h3 className="mt-0.5 font-display text-lg font-bold text-[#0A1033]">
                        Registrar Compra Realizada
                      </h3>
                    </div>
                    <Badge tone="teal">Pronto para compra</Badge>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="purchase-paid-total">
                        Valor final pago (R$, opcional)
                      </Label>
                      <Input
                        id="purchase-paid-total"
                        type="text"
                        inputMode="decimal"
                        value={paidTotalInput}
                        onChange={(e) => setPaidTotalInput(e.target.value)}
                        placeholder={
                          detail.estimated_total_brl !== null
                            ? `Estimado: ${formatCurrencyBRL(detail.estimated_total_brl)}`
                            : "Ex.: 149,90"
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor="purchase-supplier">
                        Fornecedor / Loja (opcional)
                      </Label>
                      <Input
                        id="purchase-supplier"
                        type="text"
                        value={purchaseSupplier}
                        onChange={(e) => setPurchaseSupplier(e.target.value)}
                        placeholder="Ex.: Papelaria Central"
                      />
                    </div>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="purchase-notes">
                        Observação da compra (opcional)
                      </Label>
                      <Textarea
                        id="purchase-notes"
                        value={purchaseNotes}
                        onChange={(e) => setPurchaseNotes(e.target.value)}
                        placeholder="Ex.: Previsão de entrega na quinta-feira"
                        rows={2}
                      />
                    </div>
                    <div>
                      <Label htmlFor="purchase-receipt-file">
                        Comprovante / Nota Fiscal (opcional)
                      </Label>
                      <input
                        id="purchase-receipt-file"
                        type="file"
                        accept={ACCEPTED_FILE_TYPES}
                        onChange={handleSelectPurchaseFile}
                        className="block w-full rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#147E89] file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white hover:file:bg-[#0F6872]"
                      />
                      <p className="mt-1 text-xs text-slate-600">
                        PDF, JPG, PNG ou WebP até 5 MB. Imagens são otimizadas automaticamente.
                      </p>
                    </div>
                  </div>

                  <div className="mt-4">
                    <Button
                      type="button"
                      onClick={() => void handleMarkPurchased()}
                      isLoading={isMarkingPurchased}
                      loadingText="Registrando compra..."
                    >
                      <ShoppingCart className="h-5 w-5" aria-hidden="true" />
                      <span>Marcar como Comprado</span>
                    </Button>
                  </div>
                </section>
              )}

              {/* ACAO DO MOMENTO: Registrar Entrega */}
              {canMarkDelivered && (
                <section className="rounded-xl border border-[#1EA7B4]/40 bg-[#EBF7F8]/70 p-5 shadow-[0_1px_2px_rgba(10,16,51,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#0F6872]">
                        Ação do Momento
                      </p>
                      <h3 className="mt-0.5 font-display text-lg font-bold text-[#0A1033]">
                        Registrar Entrega ao Solicitante
                      </h3>
                    </div>
                    <Badge tone="teal">Comprado</Badge>
                  </div>

                  <div className="mt-4">
                    <Label htmlFor="delivery-notes">
                      Observação da entrega (opcional)
                    </Label>
                    <Textarea
                      id="delivery-notes"
                      value={deliveryNotes}
                      onChange={(e) => setDeliveryNotes(e.target.value)}
                      placeholder="Ex.: Entregue na recepção ou direto na sala do setor"
                      rows={2}
                    />
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      onClick={() => void handleMarkDelivered()}
                      isLoading={isMarkingDelivered}
                      loadingText="Registrando entrega..."
                    >
                      <Truck className="h-5 w-5" aria-hidden="true" />
                      <span>Marcar como Entregue ao Solicitante</span>
                    </Button>
                    <a
                      href={buildWhatsAppShareUrl(detail)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border-2 border-emerald-600 bg-white px-4 py-2 text-base font-semibold text-emerald-800 transition-colors hover:bg-emerald-50"
                    >
                      <MessageCircle className="h-5 w-5" aria-hidden="true" />
                      <span>Avisar no WhatsApp</span>
                    </a>
                  </div>
                </section>
              )}

              {/* ACAO DO MOMENTO: Confirmar recebimento (Solicitante) */}
              {canConfirmOwnReceipt && (
                <section className="rounded-xl border border-emerald-300 bg-emerald-50/80 p-5 shadow-[0_1px_2px_rgba(10,16,51,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-900">
                        Ação do Momento
                      </p>
                      <p className="mt-0.5 font-display text-lg font-bold text-emerald-950">
                        Você já recebeu este produto?
                      </p>
                      <p className="mt-0.5 text-base text-emerald-900">
                        {detail.status === "ENTREGUE_AGUARDANDO_CONFIRMACAO"
                          ? "O setor de compras registrou a entrega. Confirme abaixo para concluir o pedido."
                          : "Este pedido já foi comprado. Se você já recebeu o item, pode confirmar agora."}
                      </p>
                    </div>
                    <Button
                      type="button"
                      onClick={() => void handleConfirmReceipt()}
                      isLoading={isConfirmingReceipt}
                      loadingText="Confirmando..."
                      className="bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-600"
                    >
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                      <span>Confirmar que recebi o produto</span>
                    </Button>
                  </div>
                </section>
              )}

              {/* ACAO SECUNDARIA: Baixa Assistida (COMPRADOR / ADMIN quando nao eh o solicitante) */}
              {canConfirmAssistedReceipt && (
                <section className="rounded-xl border border-slate-300/90 bg-[#F7FAFB] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        {detail.status === "ENTREGUE_AGUARDANDO_CONFIRMACAO"
                          ? "Ação do Momento (Opcional)"
                          : "Ação Secundária"}
                      </p>
                      <h3 className="mt-0.5 font-display text-base font-bold text-[#0A1033]">
                        Baixa assistida de recebimento
                      </h3>
                      <p className="mt-0.5 text-sm text-slate-700">
                        Caso <strong>{detail.requester.full_name}</strong> já tenha recebido o
                        item mas não consiga confirmar no sistema, você pode concluir em nome do
                        solicitante.
                      </p>
                    </div>

                    {!showAssistedForm && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setShowAssistedForm(true);
                          setActionError(null);
                        }}
                      >
                        <UserCheck className="h-5 w-5" aria-hidden="true" />
                        <span>Confirmar entrega em nome do solicitante (Baixa assistida)</span>
                      </Button>
                    )}
                  </div>

                  {showAssistedForm && (
                    <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-white p-4">
                      <div>
                        <Label htmlFor="assisted-note" required>
                          Justificativa da baixa assistida
                        </Label>
                        <Textarea
                          id="assisted-note"
                          value={assistedNote}
                          onChange={(e) => setAssistedNote(e.target.value)}
                          placeholder="Ex.: Confirmado pessoalmente com o solicitante em 08/12"
                          rows={2}
                        />
                        <p className="mt-1 text-sm text-slate-600">
                          Mínimo de 3 caracteres ({assistedNote.trim().length} digitados).
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-3">
                        <Button
                          type="button"
                          onClick={() => void handleConfirmAssistedReceipt()}
                          isLoading={isConfirmingAssisted}
                          loadingText="Confirmando baixa..."
                          className="bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-600"
                        >
                          <UserCheck className="h-5 w-5" aria-hidden="true" />
                          <span>Confirmar baixa assistida</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setShowAssistedForm(false);
                            setAssistedNote("");
                            setActionError(null);
                          }}
                          disabled={isConfirmingAssisted}
                        >
                          Cancelar
                        </Button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* AÇÃO ESTOQUE: Dar Entrada no Estoque */}
              {canRegisterStockEntry && (
                <section className="rounded-xl border border-emerald-300 bg-emerald-50/75 p-5 shadow-[0_1px_2px_rgba(10,16,51,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-900">
                        Controle de Estoque
                      </p>
                      <h3 className="mt-0.5 font-display text-lg font-bold text-[#0A1033]">
                        Dar Entrada no Estoque
                      </h3>
                      <p className="mt-0.5 text-sm text-slate-700">
                        Registre a entrada de{" "}
                        <strong className="tabular-nums text-[#0A1033]">
                          {formatQuantity(detail.quantity, detail.unit)}
                        </strong>{" "}
                        deste pedido diretamente em um lote do estoque.
                      </p>
                    </div>
                    <Badge tone="teal">Pendente de entrada</Badge>
                  </div>

                  <div className="mt-4 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="stock-entry-item" required>
                          Item do catálogo de estoque
                        </Label>
                        <Select
                          id="stock-entry-item"
                          value={selectedStockItemId}
                          onChange={(e) => setSelectedStockItemId(e.target.value)}
                          disabled={isLoadingStockItems || isRegisteringStockEntry}
                        >
                          <option value="">
                            {isLoadingStockItems
                              ? "Carregando itens do estoque..."
                              : "Selecione um item cadastrado"}
                          </option>
                          {stockCatalogItems.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} ({item.category_name})
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div>
                        <Label
                          htmlFor="stock-entry-expiry"
                          required={Boolean(selectedStockItem?.tracks_expiry)}
                        >
                          Data de validade do lote
                          {selectedStockItem && !selectedStockItem.tracks_expiry
                            ? " (opcional)"
                            : ""}
                        </Label>
                        <Input
                          id="stock-entry-expiry"
                          type="date"
                          value={stockExpiryDate}
                          onChange={(e) => setStockExpiryDate(e.target.value)}
                          disabled={isRegisteringStockEntry}
                          required={Boolean(selectedStockItem?.tracks_expiry)}
                        />
                      </div>
                    </div>

                    <div>
                      <Label htmlFor="stock-entry-notes">
                        Observação do lote (opcional)
                      </Label>
                      <Input
                        id="stock-entry-notes"
                        type="text"
                        value={stockEntryNotes}
                        onChange={(e) => setStockEntryNotes(e.target.value)}
                        placeholder="Ex.: Lote guardado no armário da cozinha"
                        disabled={isRegisteringStockEntry}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="button"
                        onClick={() => void handleRegisterStockEntry()}
                        isLoading={isRegisteringStockEntry}
                        loadingText="Registrando entrada..."
                        className="bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-600"
                      >
                        <PackagePlus className="h-5 w-5" aria-hidden="true" />
                        <span>Registrar Entrada no Estoque</span>
                      </Button>

                      {!selectedStockItemId && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void handleQuickCreateStockItem()}
                          isLoading={isCreatingQuickItem}
                          loadingText="Criando item..."
                          disabled={isRegisteringStockEntry}
                        >
                          <Plus className="h-5 w-5" aria-hidden="true" />
                          <span>
                            Criar item &ldquo;{detail.item_name}&rdquo; no catálogo
                          </span>
                        </Button>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {/* Alerta de motivo de rejeicao ou cancelamento */}
              {detail.cancellation_or_rejection_reason && (
                <AlertBox
                  tone={detail.status === "REJEITADO" ? "error" : "info"}
                  title={
                    detail.status === "REJEITADO"
                      ? "Motivo da rejeição"
                      : "Motivo do cancelamento"
                  }
                >
                  {detail.cancellation_or_rejection_reason}
                </AlertBox>
              )}

              {/* Alerta de justificativa de urgencia */}
              {detail.urgency === "URGENTE" && detail.urgency_reason && (
                <div className="rounded-xl border-2 border-red-200 bg-red-50 p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="mt-0.5 h-5 w-5 shrink-0 text-red-700"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-base font-bold text-red-900">
                        Justificativa da urgência
                      </p>
                      <p className="mt-1 text-base text-red-950">
                        {detail.urgency_reason}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Dados principais em 2 colunas no desktop */}
              <div className="grid gap-6 md:grid-cols-2">
                {/* Coluna esquerda: Dados do item, Metadados operacionais e Orcamentos */}
                <div className="space-y-5">
                  <section className="rounded-xl border border-slate-200/90 bg-[#F7FAFB] p-5">
                    <h3 className="mb-3.5 font-display text-lg font-bold text-[#0A1033]">
                      Dados do Pedido
                    </h3>

                    <dl className="space-y-3 text-base">
                      <div>
                        <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Item solicitado
                        </dt>
                        <dd className="mt-0.5 font-display text-lg font-bold text-[#0A1033]">
                          {detail.item_name}
                        </dd>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Quantidade
                          </dt>
                          <dd className="mt-0.5 font-semibold text-[#0A1033] tabular-nums">
                            {formatQuantity(detail.quantity, detail.unit)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Categoria
                          </dt>
                          <dd className="mt-0.5 font-semibold text-[#0A1033]">
                            {detail.category.name}
                          </dd>
                        </div>
                      </div>

                      {detail.department && (
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Setor / Departamento
                          </dt>
                          <dd className="mt-0.5 font-medium text-[#0A1033]">
                            {detail.department.name}
                          </dd>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Valor estimado
                          </dt>
                          <dd className="mt-0.5 font-semibold text-[#0A1033] tabular-nums">
                            {formatCurrencyBRL(detail.estimated_total_brl)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Valor pago
                          </dt>
                          <dd className="mt-0.5 font-semibold text-emerald-800 tabular-nums">
                            {formatCurrencyBRL(detail.paid_total_brl)}
                          </dd>
                        </div>
                      </div>

                      {detail.supplier_name && (
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Fornecedor / Loja
                          </dt>
                          <dd className="mt-0.5 font-medium text-[#0A1033]">
                            {detail.supplier_name}
                          </dd>
                        </div>
                      )}

                      {detail.item_details && (
                        <div>
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Detalhes / Especificação
                          </dt>
                          <dd className="mt-0.5 whitespace-pre-line text-slate-800">
                            {detail.item_details}
                          </dd>
                        </div>
                      )}

                      {detail.suggestion_url && isSafeHttpUrl(detail.suggestion_url) && (
                        <div className="pt-1">
                          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Link de sugestão
                          </dt>
                          <dd className="mt-1">
                            <a
                              href={detail.suggestion_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-semibold text-[#147E89] underline hover:text-[#0F6872]"
                            >
                              <ExternalLink className="h-4 w-4" aria-hidden="true" />
                              <span className="break-all">
                                Abrir link sugerido do produto
                              </span>
                            </a>
                          </dd>
                        </div>
                      )}

                      <div className="border-t border-slate-200 pt-2.5 text-sm text-slate-600 tabular-nums">
                        Solicitado por{" "}
                        <strong className="text-[#0A1033]">
                          {detail.requester.full_name}
                        </strong>{" "}
                        em {formatDateTimeBR(detail.created_at)}
                      </div>

                      {hasOperationalMetadata && (
                        <div className="space-y-1.5 border-t border-slate-200 pt-2.5 text-sm text-slate-700 tabular-nums">
                          {(detail.purchased_by || detail.purchased_at) && (
                            <p>
                              <strong className="text-[#0A1033]">Compra:</strong>{" "}
                              {detail.purchased_by
                                ? detail.purchased_by.full_name
                                : "Registrada"}
                              {detail.purchased_at
                                ? ` em ${formatDateTimeBR(detail.purchased_at)}`
                                : ""}
                            </p>
                          )}
                          {detail.delivered_at && (
                            <p>
                              <strong className="text-[#0A1033]">Entrega registrada:</strong>{" "}
                              {formatDateTimeBR(detail.delivered_at)}
                            </p>
                          )}
                          {(detail.received_confirmed_by ||
                            detail.received_confirmed_at) && (
                            <p>
                              <strong className="text-[#0A1033]">
                                Recebimento confirmado:
                              </strong>{" "}
                              {detail.received_confirmed_by
                                ? detail.received_confirmed_by.full_name
                                : "Confirmado"}
                              {detail.received_confirmed_at
                                ? ` em ${formatDateTimeBR(detail.received_confirmed_at)}`
                                : ""}
                              {detail.received_confirmed_by &&
                                detail.received_confirmed_by.id !==
                                  detail.requester.id && (
                                  <span className="ml-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">
                                    Baixa assistida
                                  </span>
                                )}
                            </p>
                          )}
                        </div>
                      )}
                    </dl>
                  </section>

                  {/* Orcamentos e Anexos */}
                  <section className="rounded-xl border border-slate-200/90 bg-white p-5 vianney-shadow-card">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Paperclip
                          className="h-5 w-5 text-[#147E89]"
                          aria-hidden="true"
                        />
                        <h3 className="font-display text-lg font-bold text-[#0A1033] tabular-nums">
                          Orçamentos e Anexos ({detail.quotes.length})
                        </h3>
                      </div>

                      {canAddQuote && !showQuoteForm && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={openQuoteForm}
                          className="px-3.5 text-sm"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          <span>Anexar orçamento</span>
                        </Button>
                      )}
                    </div>

                    {canAddQuote && showQuoteForm && (
                      <div className="mb-4 space-y-3 rounded-xl border border-[#1EA7B4]/35 bg-[#EBF7F8]/45 p-4">
                        <h4 className="font-display text-base font-bold text-[#0A1033]">
                          Novo Orçamento / Comprovante
                        </h4>

                        <div>
                          <Label htmlFor="quote-type">Tipo de anexo</Label>
                          <Select
                            id="quote-type"
                            value={quoteType}
                            onChange={(e) => setQuoteType(e.target.value as QuoteType)}
                          >
                            {hasAnyRole("COMPRADOR", "APROVADOR", "ADMIN") ? (
                              <>
                                <option value="COTACAO_COMPRADOR">
                                  {QUOTE_TYPE_LABELS.COTACAO_COMPRADOR}
                                </option>
                                <option value="COMPROVANTE_COMPRA">
                                  {QUOTE_TYPE_LABELS.COMPROVANTE_COMPRA}
                                </option>
                                <option value="ESTIMATIVA_SOLICITANTE">
                                  {QUOTE_TYPE_LABELS.ESTIMATIVA_SOLICITANTE}
                                </option>
                              </>
                            ) : (
                              <option value="ESTIMATIVA_SOLICITANTE">
                                {QUOTE_TYPE_LABELS.ESTIMATIVA_SOLICITANTE}
                              </option>
                            )}
                          </Select>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <Label htmlFor="quote-amount">Valor (R$, opcional)</Label>
                            <Input
                              id="quote-amount"
                              type="text"
                              inputMode="decimal"
                              value={quoteAmountInput}
                              onChange={(e) => setQuoteAmountInput(e.target.value)}
                              placeholder="Ex.: 85,50"
                            />
                          </div>
                          <div>
                            <Label htmlFor="quote-supplier">Fornecedor (opcional)</Label>
                            <Input
                              id="quote-supplier"
                              type="text"
                              value={quoteSupplier}
                              onChange={(e) => setQuoteSupplier(e.target.value)}
                              placeholder="Nome da loja"
                            />
                          </div>
                        </div>

                        <div>
                          <Label htmlFor="quote-url">Link do orçamento (opcional)</Label>
                          <Input
                            id="quote-url"
                            type="url"
                            value={quoteUrl}
                            onChange={(e) => setQuoteUrl(e.target.value)}
                            placeholder="https://..."
                          />
                        </div>

                        <div>
                          <Label htmlFor="quote-file">
                            Arquivo (PDF ou imagem, até 5 MB)
                          </Label>
                          <input
                            id="quote-file"
                            type="file"
                            accept={ACCEPTED_FILE_TYPES}
                            onChange={handleSelectQuoteFile}
                            className="block w-full rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#147E89] file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-white hover:file:bg-[#0F6872]"
                          />
                        </div>

                        <div>
                          <Label htmlFor="quote-notes">Observação (opcional)</Label>
                          <Textarea
                            id="quote-notes"
                            value={quoteNotes}
                            onChange={(e) => setQuoteNotes(e.target.value)}
                            placeholder="Detalhes adicionais sobre este orçamento ou nota"
                            rows={2}
                          />
                        </div>

                        <div className="flex flex-wrap gap-2.5 pt-1">
                          <Button
                            type="button"
                            onClick={() => void handleUploadQuote()}
                            isLoading={isUploadingQuote}
                            loadingText="Enviando..."
                          >
                            <Upload className="h-4 w-4" aria-hidden="true" />
                            <span>Salvar anexo</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                              setShowQuoteForm(false);
                              setQuoteFile(null);
                              setActionError(null);
                            }}
                            disabled={isUploadingQuote}
                          >
                            Cancelar
                          </Button>
                        </div>
                      </div>
                    )}

                    {detail.quotes.length === 0 ? (
                      <p className="text-base text-slate-600">
                        Nenhum orçamento ou arquivo anexado a este pedido.
                      </p>
                    ) : (
                      <ul className="space-y-3">
                        {detail.quotes.map((quote) => (
                          <li
                            key={quote.id}
                            className="rounded-lg border border-slate-200/90 bg-[#F7FAFB] p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm font-bold text-[#0A1033]">
                                {QUOTE_TYPE_LABELS[quote.quote_type]}
                              </span>
                              {quote.amount_brl !== null && (
                                <span className="font-display text-base font-bold text-[#0F6872] tabular-nums">
                                  {formatCurrencyBRL(quote.amount_brl)}
                                </span>
                              )}
                            </div>

                            {quote.supplier_name && (
                              <p className="mt-1 text-sm text-slate-700">
                                Fornecedor: <strong className="text-[#0A1033]">{quote.supplier_name}</strong>
                              </p>
                            )}

                            {quote.supplier_url && isSafeHttpUrl(quote.supplier_url) && (
                              <p className="mt-1 text-sm">
                                <a
                                  href={quote.supplier_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-[#147E89] underline hover:text-[#0F6872]"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span className="break-all">Abrir link do orçamento</span>
                                </a>
                              </p>
                            )}

                            {quote.notes && (
                              <p className="mt-1 text-sm text-slate-700">
                                {quote.notes}
                              </p>
                            )}

                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs text-slate-600 tabular-nums">
                                Enviado por{" "}
                                {quote.uploaded_by?.full_name ?? "Usuário"} em{" "}
                                {formatDateTimeBR(quote.created_at)}
                              </span>

                              {quote.has_file && (
                                <a
                                  href={api.getQuoteFileUrl(detail.id, quote.id)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#147E89] bg-white px-3.5 py-2 text-sm font-semibold text-[#0F6872] transition-colors duration-150 hover:bg-[#EBF7F8]"
                                >
                                  <FileText className="h-4 w-4" aria-hidden="true" />
                                  <span>
                                    {quote.file_original_name
                                      ? `Abrir: ${quote.file_original_name}`
                                      : "Abrir arquivo anexo"}
                                  </span>
                                </a>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>

                {/* Coluna direita: Historico de Aprovacoes e Linha do tempo */}
                <div className="space-y-5">
                  {detail.approvals.length > 0 && (
                    <section className="rounded-xl border border-slate-200/90 bg-white p-5 vianney-shadow-card">
                      <div className="mb-3 flex items-center gap-2">
                        <ClipboardCheck
                          className="h-5 w-5 text-[#147E89]"
                          aria-hidden="true"
                        />
                        <h3 className="font-display text-lg font-bold text-[#0A1033] tabular-nums">
                          Histórico de Aprovações ({detail.approvals.length})
                        </h3>
                      </div>

                      <ul className="space-y-3">
                        {detail.approvals.map((approval) => (
                          <li
                            key={approval.id}
                            className="rounded-lg border border-slate-200/90 bg-[#F7FAFB] p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm font-bold text-[#0A1033]">
                                {approval.step_order}ª etapa —{" "}
                                {getRoleLabel(approval.required_role)}
                              </span>
                              <Badge
                                tone={
                                  approval.decision === "APPROVED" ? "green" : "red"
                                }
                              >
                                {approval.decision === "APPROVED"
                                  ? "Aprovado"
                                  : "Rejeitado"}
                              </Badge>
                            </div>
                            <p className="mt-1 text-sm text-slate-700 tabular-nums">
                              Por{" "}
                              <strong className="text-[#0A1033]">
                                {approval.decided_by?.full_name ?? "Usuário"}
                              </strong>{" "}
                              em {formatDateTimeBR(approval.decided_at)}
                            </p>
                            {approval.reason && (
                              <p className="mt-1.5 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800">
                                {approval.decision === "REJECTED"
                                  ? "Motivo: "
                                  : "Observação: "}
                                {approval.reason}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  <section className="rounded-xl border border-slate-200/90 bg-white p-5 vianney-shadow-card">
                    <div className="mb-4 flex items-center gap-2">
                      <Clock className="h-5 w-5 text-[#147E89]" aria-hidden="true" />
                      <h3 className="font-display text-lg font-bold text-[#0A1033]">
                        Linha do Tempo do Pedido
                      </h3>
                    </div>

                    {detail.timeline_events.length === 0 ? (
                      <p className="text-base text-slate-600">
                        Ainda não há eventos registrados.
                      </p>
                    ) : (
                      <ol className="relative space-y-4 border-l-2 border-[#1EA7B4]/35 pl-5">
                        {detail.timeline_events.map((ev) => (
                          <li key={ev.id} className="relative">
                            <span
                              className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-[#147E89] ring-4 ring-[#EBF7F8]"
                              aria-hidden="true"
                            />
                            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 tabular-nums">
                              {formatDateTimeBR(ev.created_at)}
                            </p>
                            <p className="mt-0.5 text-base font-medium text-[#0A1033]">
                              {ev.message}
                            </p>
                            {ev.actor_user && (
                              <p className="text-sm text-slate-600">
                                Por: {ev.actor_user.full_name}
                              </p>
                            )}
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                </div>
              </div>

              {/* Formulario de cancelamento */}
              {canCancel && showCancelForm && (
                <div className="rounded-xl border-2 border-red-300 bg-red-50 p-5">
                  <h3 className="text-lg font-bold text-red-950">
                    Cancelar Pedido #{detail.id}
                  </h3>
                  <p className="mt-1 text-base text-red-900">
                    Ao cancelar, este pedido não será mais aprovado nem comprado.
                    Você poderá copiá-lo depois se quiser refazer.
                  </p>

                  <div className="mt-4">
                    <Label htmlFor="cancel-reason" required>
                      Motivo do cancelamento
                    </Label>
                    <Textarea
                      id="cancel-reason"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Ex.: Encontramos o item no estoque ou quantidade digitada errada"
                      rows={3}
                    />
                    <p className="mt-1 text-sm text-slate-700">
                      Mínimo de 3 caracteres ({cancelReason.trim().length} digitados).
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-3">
                    <Button
                      type="button"
                      variant="danger"
                      onClick={() => void handleCancelRequest()}
                      isLoading={isCancelling}
                      loadingText="Cancelando..."
                    >
                      <XCircle className="h-5 w-5" aria-hidden="true" />
                      <span>Confirmar cancelamento</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setShowCancelForm(false);
                        setCancelReason("");
                        setActionError(null);
                      }}
                      disabled={isCancelling}
                    >
                      Voltar sem cancelar
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Rodape com acoes secundarias */}
        {detail && !isLoading && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/90 bg-[#F7FAFB] px-6 py-4">
            <div className="flex flex-wrap items-center gap-3">
              {onCopyRequest && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onCopyRequest(detail)}
                >
                  <Copy className="h-5 w-5" aria-hidden="true" />
                  <span>Copiar para novo pedido</span>
                </Button>
              )}

              <a
                href={buildWhatsAppShareUrl(detail)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border-2 border-emerald-600 bg-white px-4 py-2 text-base font-semibold text-emerald-800 transition-colors hover:bg-emerald-50"
              >
                <MessageCircle className="h-5 w-5" aria-hidden="true" />
                <span>Avisar no WhatsApp</span>
              </a>
            </div>

            {canCancel && !showCancelForm && (
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  setShowCancelForm(true);
                  setActionError(null);
                }}
              >
                <XCircle className="h-5 w-5" aria-hidden="true" />
                <span>Cancelar pedido</span>
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
