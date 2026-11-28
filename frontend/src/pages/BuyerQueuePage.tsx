import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Eye,
  PackageCheck,
  Paperclip,
  Search,
  ShoppingCart,
  Truck,
  UserCheck,
  Wallet,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { api, ApiError } from "../lib/api";
import {
  formatCurrencyBRL,
  formatDateBR,
  formatQuantity,
} from "../lib/formatters";
import { cn } from "../lib/utils";
import {
  STATUS_LABELS,
  STATUS_TONES,
  type Category,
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
  Input,
  Label,
  Select,
} from "../components/ui/primitives";
import { RequestDetailModal } from "../components/requests/RequestDetailModal";

const PAGE_SIZE = 15;

type BuyerQueueTab =
  | ""
  | "APROVADO"
  | "COMPRADO"
  | "ENTREGUE_AGUARDANDO_CONFIRMACAO";

const BUYER_TABS: { value: BuyerQueueTab; label: string }[] = [
  { value: "", label: "Toda a Fila" },
  { value: "APROVADO", label: "Aguardando Compra" },
  { value: "COMPRADO", label: "Comprados / Falta Entregar" },
  {
    value: "ENTREGUE_AGUARDANDO_CONFIRMACAO",
    label: "Entregues / Aguard. Confirmação",
  },
];

function getContextualAction(status: RequestStatus) {
  if (status === "APROVADO") {
    return {
      label: "Registrar Compra",
      icon: ShoppingCart,
      variant: "primary" as const,
      className: "px-4 py-2 text-sm",
    };
  }
  if (status === "COMPRADO") {
    return {
      label: "Registrar Entrega",
      icon: Truck,
      variant: "secondary" as const,
      className: "px-4 py-2 text-sm",
    };
  }
  if (status === "ENTREGUE_AGUARDANDO_CONFIRMACAO") {
    return {
      label: "Ver / Baixa Assistida",
      icon: UserCheck,
      variant: "outline" as const,
      className:
        "border-emerald-600 px-4 py-2 text-sm text-emerald-800 hover:bg-emerald-50",
    };
  }
  return {
    label: "Ver detalhes",
    icon: Eye,
    variant: "outline" as const,
    className: "px-4 py-2 text-sm",
  };
}

export function BuyerQueuePage() {
  const navigate = useNavigate();
  const { settings } = useAuth();

  const [categories, setCategories] = useState<Category[]>([]);
  const [statusTab, setStatusTab] = useState<BuyerQueueTab>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [urgencyFilter, setUrgencyFilter] = useState<Urgency | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);

  const [listData, setListData] = useState<PurchaseRequestListResponse | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(
    null,
  );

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
      const resp = await api.listRequests({
        scope: "to_buy",
        status: statusTab,
        category_id: categoryFilter ? Number(categoryFilter) : "",
        urgency: urgencyFilter,
        q: appliedQuery,
        page,
        page_size: PAGE_SIZE,
      });
      setListData(resp);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar a fila de compras.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [statusTab, categoryFilter, urgencyFilter, appliedQuery, page]);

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
    setStatusTab("");
    setPage(1);
  }

  function handleCopyRequest(req: PurchaseRequestDetail) {
    setSelectedRequestId(null);
    navigate("/pedidos/novo", { state: { copyFrom: req } });
  }

  const items = listData?.items ?? [];
  const totalCount = listData?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const hasActiveFilters = Boolean(
    statusTab || categoryFilter || urgencyFilter || appliedQuery,
  );

  return (
    <div className="space-y-6">
      {/* Cabecalho */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Fila de Compras e Entregas
        </h1>
        <p className="mt-1 text-base text-slate-600">
          Acompanhe pedidos aprovados para compra, registre comprovantes, marque
          entregas e faça baixa assistida quando necessário.
        </p>
      </div>

      {/* Cards de resumo */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800">
              <PackageCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-600">
                Total na fila
              </p>
              <p className="text-2xl font-bold text-slate-900">{totalCount}</p>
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
                Soma Estimada (R$)
              </p>
              <p className="text-2xl font-bold text-slate-900">
                {formatCurrencyBRL(listData?.total_estimated_brl ?? 0)}
              </p>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800">
              <Wallet className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-600">
                Soma Paga (R$)
              </p>
              <p className="text-2xl font-bold text-emerald-800">
                {formatCurrencyBRL(listData?.total_paid_brl ?? 0)}
              </p>
            </div>
          </div>
        </Card>
      </div>

      {/* Abas de filtro rapido da fila */}
      <div
        role="group"
        aria-label="Filtrar etapa da fila de compras"
        className="flex flex-wrap gap-2"
      >
        {BUYER_TABS.map((tab) => {
          const isActive = statusTab === tab.value;
          return (
            <button
              key={tab.value || "all"}
              type="button"
              aria-pressed={isActive}
              onClick={() => {
                setStatusTab(tab.value);
                setPage(1);
              }}
              className={cn(
                "inline-flex min-h-11 items-center justify-center rounded-lg border-2 px-4 py-2 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2",
                isActive
                  ? "border-teal-700 bg-teal-700 text-white shadow-sm"
                  : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filtros adicionais */}
      <Card>
        <form
          onSubmit={handleSearchSubmit}
          className="grid items-end gap-4 md:grid-cols-12"
        >
          <div className="md:col-span-4">
            <Label htmlFor="buyer-search">Buscar por item ou fornecedor</Label>
            <Input
              id="buyer-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ex.: papel sulfite, Kalunga, arroz..."
            />
          </div>

          <div className="md:col-span-3">
            <Label htmlFor="buyer-category">Categoria</Label>
            <Select
              id="buyer-category"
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
            <Label htmlFor="buyer-urgency">Urgência</Label>
            <Select
              id="buyer-urgency"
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
        <AlertBox tone="error" title="Falha ao carregar fila de compras">
          {error}
        </AlertBox>
      )}

      {/* Tabela da fila de compras */}
      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="p-8 text-center text-base font-medium text-slate-600">
            Carregando pedidos da fila de compras...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
            </div>
            <p className="text-lg font-bold text-slate-900">
              {hasActiveFilters
                ? "Nenhum pedido encontrado nessa etapa ou filtro."
                : "Fila vazia! Não há compras ou entregas pendentes."}
            </p>
            <p className="mt-1 text-base text-slate-600">
              {hasActiveFilters
                ? "Tente selecionar 'Toda a Fila' ou limpar os filtros."
                : "Assim que um pedido for aprovado, ele aparecerá aqui para compra."}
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
                    <th className="px-4 py-3.5">Valor Est. / Pago</th>
                    <th className="px-4 py-3.5">Situação</th>
                    <th className="px-4 py-3.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-base">
                  {items.map((req) => {
                    const isUrgent = req.urgency === "URGENTE";
                    const action = getContextualAction(req.status);
                    const ActionIcon = action.icon;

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
                            {req.supplier_name ? ` • ${req.supplier_name}` : ""}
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
                        <td className="whitespace-nowrap px-4 py-4">
                          {req.paid_total_brl !== null ? (
                            <div>
                              <p className="font-bold text-emerald-800">
                                {formatCurrencyBRL(req.paid_total_brl)}
                              </p>
                              <p className="text-xs text-slate-600">
                                Valor pago
                              </p>
                            </div>
                          ) : (
                            <div>
                              <p className="font-semibold text-slate-900">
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
                        <td className="px-4 py-4">
                          <Badge tone={STATUS_TONES[req.status]}>
                            {STATUS_LABELS[req.status]}
                          </Badge>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <Button
                              type="button"
                              variant={action.variant}
                              onClick={() => setSelectedRequestId(req.id)}
                              className={action.className}
                            >
                              <ActionIcon
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                              <span>{action.label}</span>
                            </Button>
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
                  ? "1 pedido na fila"
                  : `${totalCount} pedidos na fila`}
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

      {/* Modal de detalhes e acoes de compra/entrega/baixa assistida */}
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
