import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Eye,
  FileSpreadsheet,
  FileText,
  FilterX,
  Paperclip,
  Search,
  Trash2,
  Wallet,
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
  type Department,
  type PurchaseRequestDetail,
  type PurchaseRequestListResponse,
  type RequestStatus,
  type Urgency,
} from "../types/api";
import {
  AlertBox,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  ModalDialog,
  PageTransition,
  Select,
  Skeleton,
  StatCard,
} from "../components/ui/primitives";
import { RequestDetailModal } from "../components/requests/RequestDetailModal";

const PAGE_SIZE = 20;

const ALL_STATUSES: RequestStatus[] = [
  "AGUARDANDO_APROVACAO",
  "AGUARDANDO_FINANCEIRO",
  "APROVADO",
  "COMPRADO",
  "ENTREGUE_AGUARDANDO_CONFIRMACAO",
  "CONCLUIDO",
  "REJEITADO",
  "CANCELADO",
];

export function ReportsPage() {
  const navigate = useNavigate();
  const { settings, hasAnyRole } = useAuth();
  const enableDepartments = Boolean(settings?.enable_departments);
  const isAdmin = hasAnyRole("ADMIN");

  const [categories, setCategories] = useState<Category[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<RequestStatus | "">("");
  const [hideInactive, setHideInactive] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [departmentFilter, setDepartmentFilter] = useState<string>("");
  const [urgencyFilter, setUrgencyFilter] = useState<Urgency | "">("");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [page, setPage] = useState(1);

  const [listData, setListData] = useState<PurchaseRequestListResponse | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(
    null,
  );
  const [showCleanupModal, setShowCleanupModal] = useState(false);
  const [isCleaningInactive, setIsCleaningInactive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .listCategories()
      .then((cats) => {
        if (!cancelled) setCategories(cats);
      })
      .catch(() => {
        // Falha silenciosa nas categorias nao impede a consulta
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!enableDepartments) {
      setDepartments([]);
      setDepartmentFilter("");
      return;
    }

    let cancelled = false;
    api
      .listDepartments()
      .then((depts) => {
        if (!cancelled) setDepartments(depts);
      })
      .catch(() => {
        // Falha silenciosa nos departamentos nao impede a consulta
      });
    return () => {
      cancelled = true;
    };
  }, [enableDepartments]);

  const activeFilters = useMemo(
    () => ({
      scope: "all" as const,
      status: statusFilter,
      exclude_inactive: !statusFilter && hideInactive,
      category_id: categoryFilter ? Number(categoryFilter) : ("" as const),
      department_id:
        enableDepartments && departmentFilter
          ? Number(departmentFilter)
          : ("" as const),
      urgency: urgencyFilter,
      date_from: dateFrom,
      date_to: dateTo,
      q: appliedQuery,
    }),
    [
      statusFilter,
      hideInactive,
      categoryFilter,
      enableDepartments,
      departmentFilter,
      urgencyFilter,
      dateFrom,
      dateTo,
      appliedQuery,
    ],
  );

  const exportCsvUrl = useMemo(
    () => api.getExportCsvUrl(activeFilters),
    [activeFilters],
  );

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const resp = await api.listRequests({
        ...activeFilters,
        page,
        page_size: PAGE_SIZE,
      });
      setListData(resp);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar o relatório de pedidos.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeFilters, page]);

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
    setHideInactive(false);
    setCategoryFilter("");
    setDepartmentFilter("");
    setUrgencyFilter("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  }

  function handleCopyRequest(req: PurchaseRequestDetail) {
    setSelectedRequestId(null);
    navigate("/pedidos/novo", { state: { copyFrom: req } });
  }

  async function handleCleanupInactive() {
    if (isCleaningInactive) return;
    setIsCleaningInactive(true);
    try {
      const result = await api.cleanupInactiveRequests();
      setShowCleanupModal(false);
      if (result.deleted_count === 0) {
        toast.info("Não há pedidos cancelados ou rejeitados para limpar.");
      } else {
        const filesNote =
          result.deleted_files > 0
            ? ` e ${result.deleted_files} anexo(s) removido(s)`
            : "";
        toast.success(
          `${result.deleted_count} pedido(s) cancelado(s)/rejeitado(s) excluído(s)${filesNote}.`,
        );
      }
      setPage(1);
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Não foi possível limpar os pedidos cancelados/rejeitados.",
      );
    } finally {
      setIsCleaningInactive(false);
    }
  }

  const items = listData?.items ?? [];
  const totalCount = listData?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const hasActiveFilters = Boolean(
    appliedQuery ||
      statusFilter ||
      hideInactive ||
      categoryFilter ||
      (enableDepartments && departmentFilter) ||
      urgencyFilter ||
      dateFrom ||
      dateTo,
  );

  return (
    <PageTransition className="space-y-6">
      {/* Cabecalho com botao de exportacao Excel / CSV */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0A1033]">
            Relatórios e Planilhas
          </h1>
          <p className="mt-1 text-base text-slate-600">
            Consulte todo o histórico de pedidos com filtros avançados e baixe a
            planilha pronta para abrir no Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowCleanupModal(true)}
              className="border-red-200 text-red-700 hover:border-red-300 hover:bg-red-50/70"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Limpar cancelados/rejeitados</span>
            </Button>
          )}
          <a
            href={exportCsvUrl}
            download
            className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-3 text-base font-bold text-white shadow-sm transition-[transform,background-color] duration-150 hover:bg-emerald-800 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
          >
            <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            <span>Baixar Planilha (Excel / CSV)</span>
          </a>
        </div>
      </div>

      {/* Cards totalizadores */}
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          tone="teal"
          icon={<FileText className="h-5 w-5" aria-hidden="true" />}
          label="Total de Pedidos Filtrados"
          value={totalCount}
        />
        <StatCard
          tone="amber"
          icon={<DollarSign className="h-5 w-5" aria-hidden="true" />}
          label="Soma Estimada (R$)"
          value={formatCurrencyBRL(listData?.total_estimated_brl ?? 0)}
        />
        <StatCard
          tone="green"
          icon={<Wallet className="h-5 w-5" aria-hidden="true" />}
          label="Soma Paga (R$)"
          value={formatCurrencyBRL(listData?.total_paid_brl ?? 0)}
        />
      </div>

      {/* Barra de filtros completa */}
      <Card>
        <form onSubmit={handleSearchSubmit} className="space-y-4">
          <div className="grid items-end gap-4 md:grid-cols-12">
            <div className="md:col-span-4">
              <Label htmlFor="reports-search">
                Buscar por item, detalhes ou fornecedor
              </Label>
              <Input
                id="reports-search"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Ex.: papel sulfite, limpeza, Kalunga..."
              />
            </div>

            <div className="md:col-span-3">
              <Label htmlFor="reports-status">Situação</Label>
              <Select
                id="reports-status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as RequestStatus | "");
                  setPage(1);
                }}
              >
                <option value="">Todas as situações</option>
                {ALL_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </option>
                ))}
              </Select>
            </div>

            <div className="md:col-span-3">
              <Label htmlFor="reports-category">Categoria</Label>
              <Select
                id="reports-category"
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
              <Label htmlFor="reports-urgency">Urgência</Label>
              <Select
                id="reports-urgency"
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
          </div>

          <div className="grid items-end gap-4 md:grid-cols-12">
            {enableDepartments && (
              <div className="md:col-span-4">
                <Label htmlFor="reports-department">Departamento / Setor</Label>
                <Select
                  id="reports-department"
                  value={departmentFilter}
                  onChange={(e) => {
                    setDepartmentFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Todos os departamentos</option>
                  {departments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div className={enableDepartments ? "md:col-span-2" : "md:col-span-3"}>
              <Label htmlFor="reports-date-from">Data Inicial</Label>
              <Input
                id="reports-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div className={enableDepartments ? "md:col-span-2" : "md:col-span-3"}>
              <Label htmlFor="reports-date-to">Data Final</Label>
              <Input
                id="reports-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div
              className={`flex flex-wrap gap-2 ${
                enableDepartments ? "md:col-span-4" : "md:col-span-6"
              }`}
            >
              <Button type="submit" className="flex-1 sm:flex-none sm:px-6">
                <Search className="h-5 w-5" aria-hidden="true" />
                <span>Buscar</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleClearFilters}
                disabled={!hasActiveFilters && !searchInput}
              >
                <FilterX className="h-5 w-5" aria-hidden="true" />
                <span>Limpar filtros</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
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
              <span>Ocultar cancelados e rejeitados (também filtra os totais e o CSV)</span>
            </label>
            {statusFilter && (
              <span className="text-xs text-slate-500">
                Filtro de situação ativo: {STATUS_LABELS[statusFilter]}
              </span>
            )}
          </div>
        </form>
      </Card>

      {error && (
        <AlertBox tone="error" title="Falha ao carregar relatório">
          {error}
        </AlertBox>
      )}

      {/* Tabela de pedidos */}
      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="space-y-3 p-6" aria-label="Carregando relatório">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<FileText className="h-6 w-6" aria-hidden="true" />}
              title={
                hasActiveFilters
                  ? "Nenhum pedido encontrado com os filtros selecionados"
                  : "Ainda não há pedidos cadastrados no sistema"
              }
              description={
                hasActiveFilters
                  ? "Tente ampliar o período ou limpar alguns filtros para visualizar mais resultados."
                  : "Assim que os primeiros pedidos forem criados, eles aparecerão aqui."
              }
              action={
                hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClearFilters}
                  >
                    <FilterX className="h-5 w-5" aria-hidden="true" />
                    <span>Limpar filtros</span>
                  </Button>
                ) : undefined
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
                    <th className="px-4 py-3.5">Solicitante</th>
                    <th className="px-4 py-3.5">Valor Est. / Pago</th>
                    <th className="px-4 py-3.5">Situação</th>
                    <th className="px-4 py-3.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 text-base">
                  {items.map((req) => {
                    const isUrgent = req.urgency === "URGENTE";

                    return (
                      <tr
                        key={req.id}
                        className={
                          isUrgent
                            ? "bg-red-50/30 transition-colors duration-150 hover:bg-red-50/55"
                            : "transition-colors duration-150 hover:bg-slate-50/90"
                        }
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
                            {isUrgent && <Badge tone="red">URGENTE</Badge>}
                          </div>
                          <p className="mt-0.5 text-sm font-medium text-slate-600 tabular-nums">
                            Quantidade: {formatQuantity(req.quantity, req.unit)}
                            {req.supplier_name ? ` • ${req.supplier_name}` : ""}
                            {req.quotes_count > 0 && (
                              <span className="ml-2 inline-flex items-center gap-1 text-[#147E89]">
                                <Paperclip
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {req.quotes_count === 1
                                  ? "1 anexo"
                                  : `${req.quotes_count} anexos`}
                              </span>
                            )}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-slate-800">
                          {req.category.name}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-semibold text-[#0A1033]">
                            {req.requester.full_name}
                          </p>
                          {enableDepartments && req.department && (
                            <p className="text-sm text-slate-600">
                              {req.department.name}
                            </p>
                          )}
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
                          <div className="flex items-center justify-end">
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setSelectedRequestId(req.id)}
                              className="px-4 py-2 text-sm"
                            >
                              <Eye className="h-4 w-4" aria-hidden="true" />
                              <span>Ver detalhes</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Paginacao */}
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

      {/* Modal de confirmação de limpeza em lote (Admin) */}
      <ModalDialog
        open={showCleanupModal}
        onClose={() => {
          if (!isCleaningInactive) setShowCleanupModal(false);
        }}
        title="Limpar pedidos cancelados e rejeitados"
      >
        <div className="space-y-4">
          <AlertBox tone="error" title="Ação permanente">
            Todos os pedidos com status <strong>Cancelado</strong> ou{" "}
            <strong>Rejeitado</strong> serão apagados definitivamente do banco
            de dados, junto com seus anexos de orçamento. Pedidos em andamento,
            aprovados, comprados ou concluídos não serão afetados.
          </AlertBox>

          <div className="flex flex-wrap justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowCleanupModal(false)}
              disabled={isCleaningInactive}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void handleCleanupInactive()}
              isLoading={isCleaningInactive}
              loadingText="Limpando..."
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Confirmar limpeza</span>
            </Button>
          </div>
        </div>
      </ModalDialog>
    </PageTransition>
  );
}
