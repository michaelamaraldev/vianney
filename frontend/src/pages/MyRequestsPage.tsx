import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  PackageCheck,
  PlusCircle,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import {
  formatCurrencyBRL,
  formatDateBR,
  formatQuantity,
} from "../lib/formatters";
import {
  STATUS_LABELS,
  STATUS_TONES,
  type PurchaseRequestDetail,
  type PurchaseRequestListResponse,
  type PurchaseRequestSummary,
  type RequestStatus,
} from "../types/api";
import {
  AlertBox,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  PageTransition,
  Select,
  Skeleton,
} from "../components/ui/primitives";
import { RequestDetailModal } from "../components/requests/RequestDetailModal";

const PAGE_SIZE = 15;

const STATUS_FILTER_OPTIONS: RequestStatus[] = [
  "AGUARDANDO_APROVACAO",
  "AGUARDANDO_FINANCEIRO",
  "APROVADO",
  "COMPRADO",
  "ENTREGUE_AGUARDANDO_CONFIRMACAO",
  "CONCLUIDO",
  "REJEITADO",
  "CANCELADO",
];

interface MyRequestsLocationState {
  createdRequest?: {
    id: number;
    itemName: string;
    status: RequestStatus;
    warning?: string;
  };
}

export function MyRequestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const shouldReduceMotion = useReducedMotion();
  const navState = (location.state as MyRequestsLocationState | null) ?? null;

  const [createdBanner, setCreatedBanner] = useState(
    navState?.createdRequest ?? null,
  );
  const [statusFilter, setStatusFilter] = useState<RequestStatus | "">("");
  const [hideInactive, setHideInactive] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);

  const [listData, setListData] = useState<PurchaseRequestListResponse | null>(
    null,
  );
  const [pendingConfirmations, setPendingConfirmations] = useState<
    PurchaseRequestSummary[]
  >([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(
    null,
  );

  // Limpa state de navegacao para nao reexibir aviso ao recarregar
  useEffect(() => {
    if (navState?.createdRequest) {
      setCreatedBanner(navState.createdRequest);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [navState, navigate, location.pathname]);

  const loadData = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setIsLoading(true);
    }
    setError(null);
    try {
      const [mainResp, deliveredResp] = await Promise.all([
        api.listRequests({
          scope: "mine",
          status: statusFilter,
          exclude_inactive: !statusFilter && hideInactive,
          q: appliedQuery,
          page,
          page_size: PAGE_SIZE,
        }),
        api.listRequests({
          scope: "mine",
          status: "ENTREGUE_AGUARDANDO_CONFIRMACAO",
          page: 1,
          page_size: 10,
        }),
      ]);
      setListData(mainResp);
      setPendingConfirmations(deliveredResp.items);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar seus pedidos de compra.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, hideInactive, appliedQuery, page]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput.trim());
  }

  function handleClearFilters() {
    setSearchInput("");
    setAppliedQuery("");
    setStatusFilter("");
    setHideInactive(true);
    setPage(1);
  }

  function handleCopyRequest(req: PurchaseRequestSummary | PurchaseRequestDetail) {
    setSelectedRequestId(null);
    navigate("/pedidos/novo", { state: { copyFrom: req } });
  }

  async function handleQuickConfirmReceipt(req: PurchaseRequestSummary) {
    if (confirmingId !== null) return;
    setConfirmingId(req.id);
    setActionMessage(null);
    try {
      await api.confirmReceipt(req.id);
      const msg = `Recebimento do Pedido #${req.id} (${req.item_name}) confirmado com sucesso!`;
      setActionMessage({ tone: "success", text: msg });
      toast.success(msg);
      setPendingConfirmations((prev) => prev.filter((item) => item.id !== req.id));
      await loadData({ silent: true });
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : "Não foi possível confirmar o recebimento deste pedido.";
      setActionMessage({ tone: "error", text: errMsg });
      toast.error(errMsg);
    } finally {
      setConfirmingId(null);
    }
  }

  const items = listData?.items ?? [];
  const totalCount = listData?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const hasActiveFilters = Boolean(statusFilter || appliedQuery);

  return (
    <PageTransition className="space-y-6">
      {/* Cabecalho */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0A1033]">
            Meus Pedidos de Compra
          </h1>
          <p className="mt-1 text-base text-slate-600">
            Acompanhe seus pedidos realizados e confirme o recebimento quando os
            itens chegarem.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => navigate("/pedidos/novo")}
          className="px-6 text-base"
        >
          <PlusCircle className="h-5 w-5" aria-hidden="true" />
          <span>+ Fazer Novo Pedido de Compra</span>
        </Button>
      </div>

      {/* Aviso de pedido recem-criado */}
      {createdBanner && (
        <AlertBox
          tone={createdBanner.warning ? "info" : "success"}
          title={`Pedido #${createdBanner.id} enviado com sucesso!`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p>
                Seu pedido de <strong>{createdBanner.itemName}</strong> foi
                registrado com situação{" "}
                <strong>{STATUS_LABELS[createdBanner.status]}</strong>.
              </p>
              {createdBanner.warning && (
                <p className="mt-1.5 font-semibold text-amber-950">
                  {createdBanner.warning}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreatedBanner(null)}
              className="min-h-9 px-3 py-1 text-sm"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Fechar aviso</span>
            </Button>
          </div>
        </AlertBox>
      )}

      {/* Aviso de acao rapida */}
      {actionMessage && (
        <AlertBox
          tone={actionMessage.tone}
          title={
            actionMessage.tone === "success"
              ? "Ação concluída"
              : "Erro ao confirmar recebimento"
          }
        >
          {actionMessage.text}
        </AlertBox>
      )}

      {/* Destaque verde no topo para itens entregues aguardando confirmacao */}
      <AnimatePresence initial={false}>
        {pendingConfirmations.length > 0 && (
          <motion.section
            key="pending-confirmations"
            aria-label="Itens entregues aguardando sua confirmação"
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              shouldReduceMotion
                ? { opacity: 0, transition: { duration: 0.08 } }
                : {
                    opacity: 0,
                    y: -6,
                    transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] },
                  }
            }
            className="rounded-xl border border-emerald-200/90 bg-emerald-50/55 p-5"
          >
            <div className="mb-3 flex items-center gap-2.5">
              <PackageCheck
                className="h-6 w-6 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-lg font-bold text-emerald-950">
                  {pendingConfirmations.length === 1
                    ? "Você tem 1 item entregue aguardando confirmação!"
                    : `Você tem ${pendingConfirmations.length} itens entregues aguardando confirmação!`}
                </h2>
                <p className="text-base text-emerald-900">
                  Se você já recebeu o produto, clique no botão verde para
                  concluir o pedido.
                </p>
              </div>
            </div>

            <div role="list" className="space-y-2.5">
              <AnimatePresence mode="popLayout" initial={false}>
                {pendingConfirmations.map((req) => (
                  <motion.div
                    key={req.id}
                    role="listitem"
                    layout={shouldReduceMotion ? false : "position"}
                    initial={false}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={
                      shouldReduceMotion
                        ? { opacity: 0, transition: { duration: 0.08 } }
                        : {
                            opacity: 0,
                            x: -12,
                            scale: 0.98,
                            transition: {
                              duration: 0.16,
                              ease: [0.23, 1, 0.32, 1],
                            },
                          }
                    }
                    transition={
                      shouldReduceMotion
                        ? { duration: 0 }
                        : {
                            layout: {
                              duration: 0.2,
                              ease: [0.23, 1, 0.32, 1],
                            },
                          }
                    }
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200/80 bg-white px-4 py-3"
                  >
                    <div>
                      <p className="text-base font-bold text-[#0A1033]">
                        <span className="tabular-nums">Pedido #{req.id}</span> — {req.item_name}{" "}
                        <span className="font-semibold text-slate-600 tabular-nums">
                          ({formatQuantity(req.quantity, req.unit)})
                        </span>
                      </p>
                      <p className="text-sm text-slate-600">
                        Categoria: {req.category.name}
                        {req.delivered_at ? (
                          <span className="tabular-nums">
                            {" "}
                            • Entregue em {formatDateBR(req.delivered_at)}
                          </span>
                        ) : (
                          ""
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        onClick={() => void handleQuickConfirmReceipt(req)}
                        isLoading={confirmingId === req.id}
                        loadingText="Confirmando..."
                        disabled={confirmingId !== null}
                        className="bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-600"
                      >
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                        <span>Confirmar que recebi</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setSelectedRequestId(req.id)}
                      >
                        Ver detalhes
                      </Button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Filtros simples */}
      <Card>
        <form
          onSubmit={handleSearchSubmit}
          className="grid items-end gap-4 md:grid-cols-12"
        >
          <div className="md:col-span-5">
            <Label htmlFor="search-requests">Buscar por item ou fornecedor</Label>
            <Input
              id="search-requests"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ex.: papel sulfite, arroz, Kalunga..."
            />
          </div>

          <div className="md:col-span-4">
            <Label htmlFor="status-filter">Situação do pedido</Label>
            <Select
              id="status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as RequestStatus | "");
                setPage(1);
              }}
            >
              <option value="">Todas as situações</option>
              {STATUS_FILTER_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABELS[st]}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-wrap gap-2 md:col-span-3">
            <Button type="submit" className="flex-1">
              <Search className="h-5 w-5" aria-hidden="true" />
              <span>Buscar</span>
            </Button>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                onClick={handleClearFilters}
              >
                Limpar
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 md:col-span-12">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700 select-none">
              <input
                type="checkbox"
                checked={hideInactive}
                disabled={Boolean(statusFilter)}
                onChange={(e) => {
                  setHideInactive(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-slate-300 text-[#147E89] focus:ring-[#147E89] disabled:opacity-50"
              />
              <span>Ocultar cancelados e rejeitados</span>
            </label>
            {statusFilter && (
              <span className="text-xs text-slate-500">
                Mostrando apenas: {STATUS_LABELS[statusFilter]}
              </span>
            )}
          </div>
        </form>
      </Card>

      {error && (
        <AlertBox tone="error" title="Falha ao carregar pedidos">
          {error}
        </AlertBox>
      )}

      {/* Tabela de pedidos */}
      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="space-y-3 p-6" aria-label="Carregando pedidos">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<ShoppingBag className="h-6 w-6" aria-hidden="true" />}
              title={
                hasActiveFilters
                  ? "Nenhum pedido encontrado com esses filtros"
                  : "Você ainda não fez nenhum pedido de compra"
              }
              description={
                hasActiveFilters
                  ? "Tente limpar os filtros ou buscar por outra palavra para visualizar seus pedidos."
                  : "Clique no botão abaixo para registrar seu primeiro pedido de compra."
              }
              action={
                hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClearFilters}
                  >
                    Limpar filtros
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => navigate("/pedidos/novo")}
                  >
                    <PlusCircle className="h-5 w-5" aria-hidden="true" />
                    <span>+ Fazer Novo Pedido</span>
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3.5">Nº</th>
                    <th className="px-4 py-3.5">Data</th>
                    <th className="px-4 py-3.5">Item e Quantidade</th>
                    <th className="px-4 py-3.5">Categoria</th>
                    <th className="px-4 py-3.5">Valor Est. / Pago</th>
                    <th className="px-4 py-3.5">Situação</th>
                    <th className="px-4 py-3.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 text-base">
                  {items.map((req) => {
                    const canConfirm =
                      req.status === "COMPRADO" ||
                      req.status === "ENTREGUE_AGUARDANDO_CONFIRMACAO";

                    return (
                      <tr
                        key={req.id}
                        className="transition-colors duration-150 hover:bg-slate-50/90"
                      >
                        <td className="whitespace-nowrap px-4 py-3.5 font-bold text-[#0A1033] tabular-nums">
                          #{req.id}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-slate-700 tabular-nums">
                          {formatDateBR(req.created_at)}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[#0A1033]">
                              {req.item_name}
                            </span>
                            {req.urgency === "URGENTE" && (
                              <Badge tone="red">URGENTE</Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-sm font-medium text-slate-600 tabular-nums">
                            Quantidade: {formatQuantity(req.quantity, req.unit)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-slate-800">
                          {req.category.name}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 tabular-nums">
                          {req.paid_total_brl !== null ? (
                            <div>
                              <p className="font-bold text-emerald-800 tabular-nums">
                                {formatCurrencyBRL(req.paid_total_brl)}
                              </p>
                              <p className="text-xs text-slate-600">
                                Valor pago
                              </p>
                            </div>
                          ) : (
                            <div>
                              <p className="font-semibold text-[#0A1033] tabular-nums">
                                {formatCurrencyBRL(req.estimated_total_brl)}
                              </p>
                              {req.estimated_total_brl !== null && (
                                <p className="text-xs text-slate-600">
                                  Estimado
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge tone={STATUS_TONES[req.status]}>
                            {STATUS_LABELS[req.status]}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setSelectedRequestId(req.id)}
                              className="px-3.5 py-2 text-sm"
                            >
                              <Eye className="h-4 w-4" aria-hidden="true" />
                              <span>Ver detalhes</span>
                            </Button>

                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => handleCopyRequest(req)}
                              className="px-3.5 py-2 text-sm"
                            >
                              <Copy className="h-4 w-4" aria-hidden="true" />
                              <span>Copiar</span>
                            </Button>

                            {canConfirm && (
                              <Button
                                type="button"
                                onClick={() =>
                                  void handleQuickConfirmReceipt(req)
                                }
                                isLoading={confirmingId === req.id}
                                loadingText="Salvando..."
                                disabled={confirmingId !== null}
                                className="bg-emerald-700 px-3.5 py-2 text-sm hover:bg-emerald-800 focus-visible:ring-emerald-600"
                              >
                                <CheckCircle2
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                                <span>Confirmar recebimento</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Paginacao simples */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/80 bg-slate-50/70 px-5 py-3.5">
              <p className="text-base font-medium text-slate-700 tabular-nums">
                Página <strong>{page}</strong> de <strong>{totalPages}</strong>{" "}
                •{" "}
                {totalCount === 1
                  ? "1 pedido encontrado"
                  : `${totalCount} pedidos encontrados`}
              </p>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || isLoading}
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  <span>Anterior</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages || isLoading}
                >
                  <span>Próxima</span>
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Modal de detalhes */}
      <RequestDetailModal
        requestId={selectedRequestId}
        onClose={() => setSelectedRequestId(null)}
        onUpdated={() => {
          void loadData();
        }}
        onCopyRequest={handleCopyRequest}
      />
    </PageTransition>
  );
}
