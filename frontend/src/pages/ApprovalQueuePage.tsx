import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  DollarSign,
  Eye,
  GitBranch,
  Paperclip,
  Search,
  X,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { api, ApiError } from "../lib/api";
import {
  formatCurrencyBRL,
  formatDateBR,
  formatQuantity,
} from "../lib/formatters";
import {
  STATUS_LABELS,
  STATUS_TONES,
  type Category,
  type PurchaseRequestDetail,
  type PurchaseRequestListResponse,
  type PurchaseRequestSummary,
  type Urgency,
} from "../types/api";
import {
  AlertBox,
  Badge,
  Button,
  Card,
  Input,
  Label,
  Select,
} from "../components/ui/primitives";
import { RequestDetailModal } from "../components/requests/RequestDetailModal";

const PAGE_SIZE = 15;

export function ApprovalQueuePage() {
  const navigate = useNavigate();
  const { settings } = useAuth();

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [urgencyFilter, setUrgencyFilter] = useState<Urgency | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);

  const [listData, setListData] = useState<PurchaseRequestListResponse | null>(
    null,
  );
  const [urgentCount, setUrgentCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirmApproveId, setConfirmApproveId] = useState<number | null>(null);
  const [approvingId, setApprovingId] = useState<number | null>(null);
  const [actionMessage, setActionMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(
    null,
  );

  const isTwoStepFlow = settings?.approval_flow_mode === "TWO_STEP_COORD_FIN";

  useEffect(() => {
    let cancelled = false;
    api
      .listCategories()
      .then((cats) => {
        if (!cancelled) {
          setCategories(cats.filter((c) => c.is_active));
        }
      })
      .catch(() => {
        // Falha silenciosa nas categorias nao impede a fila
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const baseFilters = {
        scope: "to_approve" as const,
        category_id: categoryFilter ? Number(categoryFilter) : "",
        q: appliedQuery,
      };

      const mainPromise = api.listRequests({
        ...baseFilters,
        urgency: urgencyFilter,
        page,
        page_size: PAGE_SIZE,
      });

      const urgentPromise =
        urgencyFilter === ""
          ? api.listRequests({
              ...baseFilters,
              urgency: "URGENTE",
              page: 1,
              page_size: 1,
            })
          : Promise.resolve(null);

      const [mainResp, urgentResp] = await Promise.all([
        mainPromise,
        urgentPromise,
      ]);

      setListData(mainResp);
      if (urgencyFilter === "URGENTE") {
        setUrgentCount(mainResp.total_count);
      } else if (urgencyFilter === "NORMAL") {
        setUrgentCount(0);
      } else {
        setUrgentCount(urgentResp?.total_count ?? 0);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar a fila de aprovação.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [categoryFilter, urgencyFilter, appliedQuery, page]);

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
    setCategoryFilter("");
    setUrgencyFilter("");
    setPage(1);
  }

  function handleCopyRequest(req: PurchaseRequestDetail) {
    setSelectedRequestId(null);
    navigate("/pedidos/novo", { state: { copyFrom: req } });
  }

  async function handleQuickApprove(req: PurchaseRequestSummary) {
    if (approvingId !== null) return;
    setApprovingId(req.id);
    setActionMessage(null);
    try {
      const updated = await api.approveRequest(req.id);
      const nextStepInfo =
        updated.status === "AGUARDANDO_FINANCEIRO"
          ? "Encaminhado para a 2ª etapa (Financeiro)."
          : "Liberado para a fila de Compras.";
      setActionMessage({
        tone: "success",
        text: `Pedido #${req.id} (${req.item_name}) aprovado com sucesso! ${nextStepInfo}`,
      });
      setConfirmApproveId(null);
      await loadData();
    } catch (err) {
      setActionMessage({
        tone: "error",
        text:
          err instanceof ApiError
            ? err.message
            : "Não foi possível aprovar este pedido.",
      });
    } finally {
      setApprovingId(null);
    }
  }

  const items = listData?.items ?? [];
  const totalCount = listData?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const hasActiveFilters = Boolean(
    categoryFilter || urgencyFilter || appliedQuery,
  );

  return (
    <div className="space-y-6">
      {/* Cabecalho */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Pedidos Aguardando Aprovação
          </h1>
          <p className="mt-1 text-base text-slate-600">
            Analise os pedidos pendentes abaixo. Pedidos{" "}
            <strong className="text-red-700">URGENTES</strong> aparecem sempre
            primeiro na fila.
          </p>
        </div>

        {isTwoStepFlow && (
          <div className="inline-flex items-center gap-2 rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-950">
            <GitBranch className="h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
            <span>
              Modo 2 Etapas ativo: 1ª Coordenação → 2ª Financeiro
            </span>
          </div>
        )}
      </div>

      {/* Cards de resumo */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800">
              <Clock className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-600">
                Aguardando aprovação
              </p>
              <p className="text-2xl font-bold text-slate-900">{totalCount}</p>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-700">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-600">
                Pedidos URGENTES
              </p>
              <p
                className={
                  urgentCount > 0
                    ? "text-2xl font-bold text-red-700"
                    : "text-2xl font-bold text-slate-900"
                }
              >
                {urgentCount}
              </p>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-800">
              <DollarSign className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-600">
                Soma estimada na fila
              </p>
              <p className="text-2xl font-bold text-slate-900">
                {formatCurrencyBRL(listData?.total_estimated_brl ?? 0)}
              </p>
            </div>
          </div>
        </Card>
      </div>

      {/* Feedback de acao rapida */}
      {actionMessage && (
        <AlertBox
          tone={actionMessage.tone}
          title={
            actionMessage.tone === "success"
              ? "Aprovação registrada"
              : "Erro ao aprovar pedido"
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{actionMessage.text}</span>
            <Button
              type="button"
              variant="outline"
              onClick={() => setActionMessage(null)}
              className="min-h-9 px-3 py-1 text-sm"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Fechar</span>
            </Button>
          </div>
        </AlertBox>
      )}

      {/* Filtros simples */}
      <Card>
        <form
          onSubmit={handleSearchSubmit}
          className="grid items-end gap-4 md:grid-cols-12"
        >
          <div className="md:col-span-4">
            <Label htmlFor="approve-search">Buscar por item ou fornecedor</Label>
            <Input
              id="approve-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ex.: papel sulfite, limpeza, arroz..."
            />
          </div>

          <div className="md:col-span-3">
            <Label htmlFor="approve-category">Categoria</Label>
            <Select
              id="approve-category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todas as categorias</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="md:col-span-2">
            <Label htmlFor="approve-urgency">Urgência</Label>
            <Select
              id="approve-urgency"
              value={urgencyFilter}
              onChange={(e) => {
                setUrgencyFilter(e.target.value as Urgency | "");
                setPage(1);
              }}
            >
              <option value="">Todas</option>
              <option value="URGENTE">Urgente</option>
              <option value="NORMAL">Normal</option>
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
        </form>
      </Card>

      {error && (
        <AlertBox tone="error" title="Falha ao carregar fila de aprovação">
          {error}
        </AlertBox>
      )}

      {/* Tabela da fila */}
      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="p-8 text-center text-base font-medium text-slate-600">
            Carregando pedidos aguardando aprovação...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
            </div>
            <p className="text-lg font-bold text-slate-900">
              {hasActiveFilters
                ? "Nenhum pedido pendente encontrado com esses filtros."
                : "Tudo em dia! Não há pedidos aguardando sua aprovação."}
            </p>
            <p className="mt-1 text-base text-slate-600">
              {hasActiveFilters
                ? "Tente limpar os filtros para visualizar toda a fila."
                : "Quando novos pedidos forem enviados, eles aparecerão aqui automaticamente."}
            </p>
            {hasActiveFilters && (
              <div className="mt-5 flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleClearFilters}
                >
                  Limpar filtros
                </Button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b-2 border-slate-200 bg-slate-50 text-sm font-bold text-slate-700">
                    <th className="px-4 py-3.5">Nº</th>
                    <th className="px-4 py-3.5">Data</th>
                    <th className="px-4 py-3.5">Solicitante</th>
                    <th className="px-4 py-3.5">Item e Quantidade</th>
                    <th className="px-4 py-3.5">Categoria</th>
                    <th className="px-4 py-3.5">Valor Estimado</th>
                    <th className="px-4 py-3.5">Etapa</th>
                    <th className="px-4 py-3.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-base">
                  {items.map((req) => {
                    const isUrgent = req.urgency === "URGENTE";
                    const isConfirming = confirmApproveId === req.id;

                    return (
                      <tr
                        key={req.id}
                        className={
                          isUrgent
                            ? "bg-red-50/40 transition-colors hover:bg-red-50/70"
                            : "transition-colors hover:bg-slate-50/80"
                        }
                      >
                        <td className="whitespace-nowrap px-4 py-4 font-bold text-slate-900">
                          #{req.id}
                        </td>
                        <td className="whitespace-nowrap px-4 py-4 text-slate-700">
                          {formatDateBR(req.created_at)}
                        </td>
                        <td className="px-4 py-4">
                          <p className="font-semibold text-slate-900">
                            {req.requester.full_name}
                          </p>
                          {settings?.enable_departments && req.department && (
                            <p className="text-sm text-slate-600">
                              {req.department.name}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900">
                              {req.item_name}
                            </span>
                            {isUrgent && <Badge tone="red">URGENTE</Badge>}
                          </div>
                          <p className="mt-0.5 text-sm font-medium text-slate-600">
                            Quantidade: {formatQuantity(req.quantity, req.unit)}
                            {req.quotes_count > 0 && (
                              <span className="ml-2 inline-flex items-center gap-1 text-teal-800">
                                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                                {req.quotes_count === 1
                                  ? "1 anexo"
                                  : `${req.quotes_count} anexos`}
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="px-4 py-4 text-slate-800">
                          {req.category.name}
                        </td>
                        <td className="whitespace-nowrap px-4 py-4 font-semibold text-slate-900">
                          {formatCurrencyBRL(req.estimated_total_brl)}
                        </td>
                        <td className="px-4 py-4">
                          {isTwoStepFlow ||
                          req.status === "AGUARDANDO_FINANCEIRO" ? (
                            <div className="flex flex-col items-start gap-1">
                              <Badge
                                tone={
                                  req.status === "AGUARDANDO_FINANCEIRO"
                                    ? "teal"
                                    : "amber"
                                }
                              >
                                {req.status === "AGUARDANDO_FINANCEIRO"
                                  ? "2ª Etapa: Financeiro"
                                  : "1ª Etapa: Coordenação"}
                              </Badge>
                            </div>
                          ) : (
                            <Badge tone={STATUS_TONES[req.status]}>
                              {STATUS_LABELS[req.status]}
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {isConfirming ? (
                              <>
                                <Button
                                  type="button"
                                  onClick={() => void handleQuickApprove(req)}
                                  isLoading={approvingId === req.id}
                                  loadingText="Aprovando..."
                                  disabled={approvingId !== null}
                                  className="bg-emerald-700 px-3.5 py-2 text-sm hover:bg-emerald-800 focus-visible:ring-emerald-600"
                                >
                                  <Check className="h-4 w-4" aria-hidden="true" />
                                  <span>Confirmar aprovação</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => setConfirmApproveId(null)}
                                  disabled={approvingId !== null}
                                  className="px-3.5 py-2 text-sm"
                                >
                                  Cancelar
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button
                                  type="button"
                                  onClick={() => setSelectedRequestId(req.id)}
                                  className="px-4 py-2 text-sm"
                                >
                                  <Eye className="h-4 w-4" aria-hidden="true" />
                                  <span>Ver e Decidir</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => setConfirmApproveId(req.id)}
                                  disabled={approvingId !== null}
                                  className="border-emerald-600 px-3.5 py-2 text-sm text-emerald-800 hover:bg-emerald-50"
                                >
                                  <ClipboardCheck
                                    className="h-4 w-4"
                                    aria-hidden="true"
                                  />
                                  <span>Aprovar</span>
                                </Button>
                              </>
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
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 bg-slate-50 px-5 py-4">
              <p className="text-base font-medium text-slate-700">
                Página <strong>{page}</strong> de <strong>{totalPages}</strong>{" "}
                •{" "}
                {totalCount === 1
                  ? "1 pedido aguardando aprovação"
                  : `${totalCount} pedidos aguardando aprovação`}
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

      {/* Modal de detalhes e decisao */}
      <RequestDetailModal
        requestId={selectedRequestId}
        onClose={() => setSelectedRequestId(null)}
        onUpdated={() => {
          void loadData();
        }}
        onCopyRequest={handleCopyRequest}
      />
    </div>
  );
}
