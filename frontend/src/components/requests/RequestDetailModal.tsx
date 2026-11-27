import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  MessageCircle,
  Paperclip,
  X,
  XCircle,
} from "lucide-react";
import { api, ApiError } from "../../lib/api";
import {
  buildWhatsAppShareUrl,
  formatCurrencyBRL,
  formatDateTimeBR,
  formatQuantity,
} from "../../lib/formatters";
import {
  QUOTE_TYPE_LABELS,
  STATUS_LABELS,
  STATUS_TONES,
  type PurchaseRequestDetail,
} from "../../types/api";
import { AlertBox, Badge, Button, Label, Textarea } from "../ui/primitives";

interface RequestDetailModalProps {
  requestId: number | null;
  onClose: () => void;
  onUpdated: () => void;
  onCopyRequest: (request: PurchaseRequestDetail) => void;
}

export function RequestDetailModal({
  requestId,
  onClose,
  onUpdated,
  onCopyRequest,
}: RequestDetailModalProps) {
  const [detail, setDetail] = useState<PurchaseRequestDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [isConfirmingReceipt, setIsConfirmingReceipt] = useState(false);
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);

  const loadDetail = useCallback(async (id: number) => {
    setIsLoading(true);
    setError(null);
    setActionError(null);
    try {
      const data = await api.getRequest(id);
      setDetail(data);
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
      setShowCancelForm(false);
      setCancelReason("");
      return;
    }
    void loadDetail(requestId);
  }, [requestId, loadDetail]);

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

  if (requestId === null) return null;

  const canConfirmReceipt =
    detail?.status === "COMPRADO" ||
    detail?.status === "ENTREGUE_AGUARDANDO_CONFIRMACAO";

  const canCancel = detail?.status === "AGUARDANDO_APROVACAO";

  async function handleConfirmReceipt() {
    if (!detail || isConfirmingReceipt) return;
    setIsConfirmingReceipt(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const updated = await api.confirmReceipt(detail.id);
      setDetail(updated);
      setActionSuccess("Recebimento confirmado com sucesso! Pedido concluído.");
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

  async function handleCancelRequest() {
    if (!detail || isCancelling) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setActionError("Informe o motivo do cancelamento (pelo menos 3 caracteres).");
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
      setActionSuccess("Pedido cancelado com sucesso.");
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-detail-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Cabecalho */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="request-detail-modal-title"
              className="text-xl font-bold text-slate-900"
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
              </>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="px-4 py-2 text-sm"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Fechar</span>
          </Button>
        </div>

        {/* Corpo com rolagem */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {isLoading && (
            <p className="py-8 text-center text-base font-medium text-slate-600">
              Carregando informações do pedido...
            </p>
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
              {/* Bloco de acao rapida: Confirmar recebimento */}
              {canConfirmReceipt && (
                <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-lg font-bold text-emerald-950">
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
                </div>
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
                {/* Coluna esquerda: Dados do item e orcamentos */}
                <div className="space-y-5">
                  <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-5">
                    <h3 className="mb-3 text-lg font-bold text-slate-900">
                      Dados do Pedido
                    </h3>

                    <dl className="space-y-2.5 text-base">
                      <div>
                        <dt className="text-sm font-semibold text-slate-600">
                          Item solicitado
                        </dt>
                        <dd className="text-lg font-bold text-slate-900">
                          {detail.item_name}
                        </dd>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <dt className="text-sm font-semibold text-slate-600">
                            Quantidade
                          </dt>
                          <dd className="font-semibold text-slate-900">
                            {formatQuantity(detail.quantity, detail.unit)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-sm font-semibold text-slate-600">
                            Categoria
                          </dt>
                          <dd className="font-semibold text-slate-900">
                            {detail.category.name}
                          </dd>
                        </div>
                      </div>

                      {detail.department && (
                        <div>
                          <dt className="text-sm font-semibold text-slate-600">
                            Setor / Departamento
                          </dt>
                          <dd className="font-medium text-slate-900">
                            {detail.department.name}
                          </dd>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <dt className="text-sm font-semibold text-slate-600">
                            Valor estimado
                          </dt>
                          <dd className="font-semibold text-slate-900">
                            {formatCurrencyBRL(detail.estimated_total_brl)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-sm font-semibold text-slate-600">
                            Valor pago
                          </dt>
                          <dd className="font-semibold text-emerald-800">
                            {formatCurrencyBRL(detail.paid_total_brl)}
                          </dd>
                        </div>
                      </div>

                      {detail.supplier_name && (
                        <div>
                          <dt className="text-sm font-semibold text-slate-600">
                            Fornecedor / Loja
                          </dt>
                          <dd className="font-medium text-slate-900">
                            {detail.supplier_name}
                          </dd>
                        </div>
                      )}

                      {detail.item_details && (
                        <div>
                          <dt className="text-sm font-semibold text-slate-600">
                            Detalhes / Especificação
                          </dt>
                          <dd className="whitespace-pre-line text-slate-800">
                            {detail.item_details}
                          </dd>
                        </div>
                      )}

                      {detail.suggestion_url && (
                        <div className="pt-1">
                          <dt className="text-sm font-semibold text-slate-600">
                            Link de sugestão
                          </dt>
                          <dd className="mt-1">
                            <a
                              href={detail.suggestion_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-semibold text-teal-800 underline hover:text-teal-950"
                            >
                              <ExternalLink className="h-4 w-4" aria-hidden="true" />
                              <span className="break-all">
                                Abrir link sugerido do produto
                              </span>
                            </a>
                          </dd>
                        </div>
                      )}

                      <div className="border-t border-slate-200 pt-2.5 text-sm text-slate-600">
                        Solicitado por{" "}
                        <strong className="text-slate-900">
                          {detail.requester.full_name}
                        </strong>{" "}
                        em {formatDateTimeBR(detail.created_at)}
                      </div>
                    </dl>
                  </section>

                  {/* Orcamentos e Anexos */}
                  <section className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="mb-3 flex items-center gap-2">
                      <Paperclip
                        className="h-5 w-5 text-teal-700"
                        aria-hidden="true"
                      />
                      <h3 className="text-lg font-bold text-slate-900">
                        Orçamentos e Anexos ({detail.quotes.length})
                      </h3>
                    </div>

                    {detail.quotes.length === 0 ? (
                      <p className="text-base text-slate-600">
                        Nenhum orçamento ou arquivo anexado a este pedido.
                      </p>
                    ) : (
                      <ul className="space-y-3">
                        {detail.quotes.map((quote) => (
                          <li
                            key={quote.id}
                            className="rounded-lg border border-slate-200 bg-slate-50 p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-sm font-bold text-slate-900">
                                {QUOTE_TYPE_LABELS[quote.quote_type]}
                              </span>
                              {quote.amount_brl !== null && (
                                <span className="text-base font-bold text-teal-900">
                                  {formatCurrencyBRL(quote.amount_brl)}
                                </span>
                              )}
                            </div>

                            {quote.supplier_name && (
                              <p className="mt-1 text-sm text-slate-700">
                                Fornecedor: <strong>{quote.supplier_name}</strong>
                              </p>
                            )}

                            {quote.notes && (
                              <p className="mt-1 text-sm text-slate-700">
                                {quote.notes}
                              </p>
                            )}

                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs text-slate-600">
                                Enviado por{" "}
                                {quote.uploaded_by?.full_name ?? "Usuário"} em{" "}
                                {formatDateTimeBR(quote.created_at)}
                              </span>

                              {quote.has_file && (
                                <a
                                  href={api.getQuoteFileUrl(detail.id, quote.id)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-teal-700 bg-white px-3 py-1.5 text-sm font-bold text-teal-800 hover:bg-teal-50"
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

                {/* Coluna direita: Linha do tempo */}
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="mb-4 flex items-center gap-2">
                    <Clock className="h-5 w-5 text-teal-700" aria-hidden="true" />
                    <h3 className="text-lg font-bold text-slate-900">
                      Linha do Tempo do Pedido
                    </h3>
                  </div>

                  {detail.timeline_events.length === 0 ? (
                    <p className="text-base text-slate-600">
                      Ainda não há eventos registrados.
                    </p>
                  ) : (
                    <ol className="relative space-y-4 border-l-2 border-slate-200 pl-5">
                      {detail.timeline_events.map((ev) => (
                        <li key={ev.id} className="relative">
                          <span
                            className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-teal-700"
                            aria-hidden="true"
                          />
                          <p className="text-sm font-semibold text-slate-600">
                            {formatDateTimeBR(ev.created_at)}
                          </p>
                          <p className="mt-0.5 text-base font-medium text-slate-900">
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

              {/* Formulario de cancelamento (quando AGUARDANDO_APROVACAO) */}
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => onCopyRequest(detail)}
              >
                <Copy className="h-5 w-5" aria-hidden="true" />
                <span>Copiar para novo pedido</span>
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
