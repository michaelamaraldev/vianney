import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Clock,
  Download,
  Eye,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { api, ApiError } from "../lib/api";
import { formatDateTimeBR, formatQuantity } from "../lib/formatters";
import {
  STOCK_LOT_SOURCE_LABELS,
  STOCK_MOVEMENT_TYPE_LABELS,
  STOCK_MOVEMENT_TYPE_TONES,
  UNIT_LABELS,
  type CatalogItem,
  type CatalogItemDetail,
  type Category,
  type StockLot,
  type StockLotSource,
  type StockSummary,
  type Unit,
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
  SlideOverDrawer,
  StatCard,
  Textarea,
} from "../components/ui/primitives";

const UNIT_OPTIONS: Unit[] = ["un", "pct", "cx", "kg", "L", "resma"];

type AlertCardFilter = "all" | "expired" | "expiring" | "below_min";

function parseLocalIsoDate(isoDate: string | null | undefined): Date | null {
  if (!isoDate) return null;
  const parts = isoDate.slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function formatDateOnlyBR(isoDate: string | null | undefined): string {
  const date = parseLocalIsoDate(isoDate);
  if (!date) return "Sem validade";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function getDaysUntilExpiry(isoDate: string | null | undefined): number | null {
  const date = parseLocalIsoDate(isoDate);
  if (!date) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = date.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

function parseBrazilianNumber(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const normalized =
    cleaned.includes(",") && cleaned.includes(".")
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned.replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function StockPage() {
  const { hasAnyRole } = useAuth();
  const navigate = useNavigate();

  const canManageStock = hasAnyRole("COMPRADOR", "ADMIN");
  const canExportCsv = hasAnyRole("COMPRADOR", "APROVADOR", "ADMIN");

  const [summary, setSummary] = useState<StockSummary | null>(null);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filtros
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [activeCardFilter, setActiveCardFilter] = useState<AlertCardFilter>("all");

  // Modal: Cadastrar / Editar Item
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);
  const [itemName, setItemName] = useState("");
  const [itemCategoryId, setItemCategoryId] = useState("");
  const [itemUnit, setItemUnit] = useState<Unit>("un");
  const [itemTracksExpiry, setItemTracksExpiry] = useState(true);
  const [itemMinStock, setItemMinStock] = useState("");
  const [itemFormError, setItemFormError] = useState<string | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);

  // Modal: Dar Entrada de Lote
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [entryItemId, setEntryItemId] = useState("");
  const [entryQuantity, setEntryQuantity] = useState("");
  const [entryExpiryDate, setEntryExpiryDate] = useState("");
  const [entrySource, setEntrySource] = useState<StockLotSource>("INVENTARIO_INICIAL");
  const [entryNotes, setEntryNotes] = useState("");
  const [entryFormError, setEntryFormError] = useState<string | null>(null);
  const [isSavingEntry, setIsSavingEntry] = useState(false);

  // Modal: Retirada FEFO
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawItemId, setWithdrawItemId] = useState("");
  const [withdrawQuantity, setWithdrawQuantity] = useState("");
  const [withdrawReason, setWithdrawReason] = useState("");
  const [withdrawFormError, setWithdrawFormError] = useState<string | null>(null);
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  // Modal: Detalhe do Item (Lotes + Histórico + Perda + Ajuste)
  const [detailItemId, setDetailItemId] = useState<number | null>(null);
  const [detailData, setDetailData] = useState<CatalogItemDetail | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailActionSuccess, setDetailActionSuccess] = useState<string | null>(null);

  // Sub-formulários dentro do modal de detalhe
  const [lossLot, setLossLot] = useState<StockLot | null>(null);
  const [lossReason, setLossReason] = useState("");
  const [isSubmittingLoss, setIsSubmittingLoss] = useState(false);

  const [adjustLot, setAdjustLot] = useState<StockLot | null>(null);
  const [adjustNewQty, setAdjustNewQty] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [isSubmittingAdjust, setIsSubmittingAdjust] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setPageError(null);
    try {
      const [summaryData, itemsData, categoriesData] = await Promise.all([
        api.getStockSummary(),
        api.listStockItems({
          category_id: categoryFilter || undefined,
          q: searchQuery.trim() || undefined,
          only_alerts: onlyAlerts || undefined,
        }),
        api.listCategories(),
      ]);
      setSummary(summaryData);
      setItems(itemsData);
      setCategories(categoriesData.filter((c) => c.is_active));
    } catch (err) {
      setPageError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar os dados do estoque.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [categoryFilter, searchQuery, onlyAlerts]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadItemDetail = useCallback(async (id: number) => {
    setIsLoadingDetail(true);
    setDetailError(null);
    try {
      const data = await api.getStockItem(id);
      setDetailData(data);
    } catch (err) {
      setDetailError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar os lotes e histórico deste item.",
      );
    } finally {
      setIsLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (detailItemId === null) {
      setDetailData(null);
      setDetailError(null);
      setDetailActionSuccess(null);
      setLossLot(null);
      setAdjustLot(null);
      return;
    }
    setDetailActionSuccess(null);
    setLossLot(null);
    setAdjustLot(null);
    void loadItemDetail(detailItemId);
  }, [detailItemId, loadItemDetail]);

  const visibleItems = useMemo(() => {
    if (activeCardFilter === "expired") {
      return items.filter((item) => Number(item.expired_quantity) > 0);
    }
    if (activeCardFilter === "expiring") {
      return items.filter((item) => Number(item.expiring_soon_quantity) > 0);
    }
    if (activeCardFilter === "below_min") {
      return items.filter((item) => item.is_below_minimum);
    }
    return items;
  }, [items, activeCardFilter]);

  function handleSelectCardFilter(filter: AlertCardFilter) {
    if (filter === "all") {
      setActiveCardFilter("all");
      setOnlyAlerts(false);
      return;
    }
    if (activeCardFilter === filter) {
      setActiveCardFilter("all");
    } else {
      setActiveCardFilter(filter);
      setOnlyAlerts(false);
    }
  }

  // --- Handlers: Cadastrar / Editar Item ---
  function openCreateItemModal() {
    setEditingItem(null);
    setItemName("");
    setItemCategoryId(categories[0] ? String(categories[0].id) : "");
    setItemUnit("un");
    setItemTracksExpiry(true);
    setItemMinStock("");
    setItemFormError(null);
    setShowItemModal(true);
  }

  function openEditItemModal(item: CatalogItem) {
    setEditingItem(item);
    setItemName(item.name);
    setItemCategoryId(String(item.category_id));
    setItemUnit(item.default_unit);
    setItemTracksExpiry(item.tracks_expiry);
    setItemMinStock(
      item.min_stock_quantity !== null ? String(item.min_stock_quantity) : "",
    );
    setItemFormError(null);
    setShowItemModal(true);
  }

  async function handleSaveItem(e: FormEvent) {
    e.preventDefault();
    setItemFormError(null);

    if (itemName.trim().length < 2) {
      setItemFormError("Informe o nome do item (mínimo 2 caracteres).");
      return;
    }
    const parsedCat = Number(itemCategoryId);
    if (!parsedCat) {
      setItemFormError("Selecione uma categoria.");
      return;
    }

    let parsedMin: number | null = null;
    if (itemMinStock.trim() !== "") {
      const val = parseBrazilianNumber(itemMinStock);
      if (val === null || Number.isNaN(val) || val < 0) {
        setItemFormError("Informe um estoque mínimo válido (maior ou igual a 0) ou deixe em branco.");
        return;
      }
      parsedMin = val;
    }

    setIsSavingItem(true);
    try {
      if (editingItem) {
        const updated = await api.updateStockItem(editingItem.id, {
          name: itemName.trim(),
          category_id: parsedCat,
          default_unit: itemUnit,
          tracks_expiry: itemTracksExpiry,
          min_stock_quantity: parsedMin,
        });
        const msg = `Item "${updated.name}" atualizado com sucesso.`;
        setSuccessMessage(msg);
        toast.success(msg);
      } else {
        const created = await api.createStockItem({
          name: itemName.trim(),
          category_id: parsedCat,
          default_unit: itemUnit,
          tracks_expiry: itemTracksExpiry,
          min_stock_quantity: parsedMin,
        });
        const msg = `Item "${created.name}" cadastrado no estoque.`;
        setSuccessMessage(msg);
        toast.success(msg);
      }
      setShowItemModal(false);
      await loadData();
      if (detailItemId !== null && editingItem && editingItem.id === detailItemId) {
        await loadItemDetail(detailItemId);
      }
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : "Não foi possível salvar o item no estoque.";
      setItemFormError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSavingItem(false);
    }
  }

  // --- Handlers: Dar Entrada de Lote ---
  function openEntryModal(preselectedItem?: CatalogItem) {
    setEntryItemId(
      preselectedItem
        ? String(preselectedItem.id)
        : items[0]
          ? String(items[0].id)
          : "",
    );
    setEntryQuantity("");
    setEntryExpiryDate("");
    setEntrySource("INVENTARIO_INICIAL");
    setEntryNotes("");
    setEntryFormError(null);
    setShowEntryModal(true);
  }

  const selectedEntryItem =
    items.find((item) => String(item.id) === entryItemId) ?? null;

  async function handleRegisterEntry(e: FormEvent) {
    e.preventDefault();
    setEntryFormError(null);

    const parsedItemId = Number(entryItemId);
    if (!parsedItemId) {
      setEntryFormError("Selecione o item que está entrando no estoque.");
      return;
    }

    const parsedQty = parseBrazilianNumber(entryQuantity);
    if (parsedQty === null || Number.isNaN(parsedQty) || parsedQty <= 0) {
      setEntryFormError("Informe uma quantidade válida maior que zero.");
      return;
    }

    if (selectedEntryItem?.tracks_expiry && !entryExpiryDate) {
      setEntryFormError(
        "Este item controla validade. Informe a data de validade do lote.",
      );
      return;
    }

    setIsSavingEntry(true);
    try {
      await api.registerStockEntry({
        catalog_item_id: parsedItemId,
        quantity: parsedQty,
        expiry_date: entryExpiryDate || null,
        source: entrySource,
        notes: entryNotes.trim() || null,
      });
      setShowEntryModal(false);
      const msg = `Entrada registrada com sucesso para "${selectedEntryItem?.name ?? "item"}".`;
      setSuccessMessage(msg);
      toast.success(msg);
      await loadData();
      if (detailItemId === parsedItemId) {
        await loadItemDetail(parsedItemId);
      }
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : "Não foi possível registrar a entrada do lote.";
      setEntryFormError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSavingEntry(false);
    }
  }

  // --- Handlers: Retirada FEFO ---
  function openWithdrawModal(preselectedItem?: CatalogItem) {
    const firstWithStock = items.find((item) => Number(item.usable_quantity) > 0);
    setWithdrawItemId(
      preselectedItem
        ? String(preselectedItem.id)
        : firstWithStock
          ? String(firstWithStock.id)
          : items[0]
            ? String(items[0].id)
            : "",
    );
    setWithdrawQuantity("");
    setWithdrawReason("");
    setWithdrawFormError(null);
    setShowWithdrawModal(true);
  }

  const selectedWithdrawItem =
    items.find((item) => String(item.id) === withdrawItemId) ?? null;

  async function handleWithdrawFefo(e: FormEvent) {
    e.preventDefault();
    setWithdrawFormError(null);

    const parsedItemId = Number(withdrawItemId);
    if (!parsedItemId) {
      setWithdrawFormError("Selecione o item para retirada.");
      return;
    }

    const parsedQty = parseBrazilianNumber(withdrawQuantity);
    if (parsedQty === null || Number.isNaN(parsedQty) || parsedQty <= 0) {
      setWithdrawFormError("Informe uma quantidade válida maior que zero.");
      return;
    }

    setIsWithdrawing(true);
    try {
      await api.withdrawStockFefo(parsedItemId, {
        quantity: parsedQty,
        reason: withdrawReason.trim() || null,
      });
      setShowWithdrawModal(false);
      const msg = `Retirada FEFO registrada com sucesso para "${selectedWithdrawItem?.name ?? "item"}".`;
      setSuccessMessage(msg);
      toast.success(msg);
      await loadData();
      if (detailItemId === parsedItemId) {
        await loadItemDetail(parsedItemId);
      }
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : "Não foi possível registrar a retirada do estoque.";
      setWithdrawFormError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsWithdrawing(false);
    }
  }

  // --- Handlers: Perda por Vencimento e Ajuste no Modal de Detalhe ---
  async function handleConfirmExpiryLoss(e: FormEvent) {
    e.preventDefault();
    if (!lossLot || !detailData || isSubmittingLoss) return;
    setDetailError(null);
    setDetailActionSuccess(null);
    setIsSubmittingLoss(true);
    try {
      await api.registerExpiryLoss(lossLot.id, {
        reason: lossReason.trim() || "Descarte por vencimento",
      });
      setLossLot(null);
      setLossReason("");
      const msg = "Perda por vencimento registrada e saldo do lote zerado.";
      setDetailActionSuccess(msg);
      toast.success(msg);
      await Promise.all([loadItemDetail(detailData.id), loadData()]);
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : "Não foi possível registrar a perda do lote.";
      setDetailError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSubmittingLoss(false);
    }
  }

  async function handleConfirmAdjustLot(e: FormEvent) {
    e.preventDefault();
    if (!adjustLot || !detailData || isSubmittingAdjust) return;
    setDetailError(null);
    setDetailActionSuccess(null);

    const parsedQty = parseBrazilianNumber(adjustNewQty);
    if (parsedQty === null || Number.isNaN(parsedQty) || parsedQty < 0) {
      setDetailError("Informe um novo saldo válido (maior ou igual a 0).");
      return;
    }
    if (adjustReason.trim().length < 3) {
      setDetailError("Informe o motivo do ajuste com pelo menos 3 caracteres.");
      return;
    }

    setIsSubmittingAdjust(true);
    try {
      await api.adjustStockLot(adjustLot.id, {
        new_quantity: parsedQty,
        reason: adjustReason.trim(),
      });
      setAdjustLot(null);
      setAdjustNewQty("");
      setAdjustReason("");
      const msg = "Saldo do lote ajustado com sucesso.";
      setDetailActionSuccess(msg);
      toast.success(msg);
      await Promise.all([loadItemDetail(detailData.id), loadData()]);
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : "Não foi possível ajustar o saldo do lote.";
      setDetailError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSubmittingAdjust(false);
    }
  }

  function renderExpiryBadge(item: CatalogItem) {
    if (!item.tracks_expiry) {
      return <Badge tone="neutral">Não controla validade</Badge>;
    }
    if (!item.next_expiry_date) {
      return <span className="text-sm text-slate-500">Sem lotes ativos</span>;
    }
    const days = getDaysUntilExpiry(item.next_expiry_date);
    const formatted = formatDateOnlyBR(item.next_expiry_date);
    if (days !== null && days < 0) {
      return (
        <Badge tone="red">
          Vencido ({formatted})
        </Badge>
      );
    }
    if (days !== null && days <= 30) {
      return (
        <Badge tone="amber">
          Vence em {days}d ({formatted})
        </Badge>
      );
    }
    return <Badge tone="green">{formatted}</Badge>;
  }

  const exportUrl = api.getStockExportCsvUrl({
    category_id: categoryFilter || undefined,
    q: searchQuery.trim() || undefined,
    only_alerts: onlyAlerts || undefined,
  });

  const hasActiveFilters = Boolean(
    searchQuery.trim() || categoryFilter || onlyAlerts || activeCardFilter !== "all",
  );

  function handleClearStockFilters() {
    setSearchQuery("");
    setCategoryFilter("");
    setOnlyAlerts(false);
    setActiveCardFilter("all");
  }

  const detailSubtitle = detailData
    ? `${detailData.category_name} • Saldo utilizável: ${formatQuantity(
        detailData.usable_quantity,
        detailData.default_unit,
      )}${
        Number(detailData.expired_quantity) > 0
          ? ` • Vencido: ${formatQuantity(
              detailData.expired_quantity,
              detailData.default_unit,
            )}`
          : ""
      }`
    : undefined;

  return (
    <PageTransition className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0A1033]">
            Controle de Estoque e Validades
          </h1>
          <p className="mt-1 text-base text-slate-600">
            Consulte saldos disponíveis, acompanhe datas de validade e registre entradas ou retiradas (FEFO).
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void loadData()}
          isLoading={isLoading}
          loadingText="Atualizando..."
        >
          <RefreshCw className="h-5 w-5" aria-hidden="true" />
          <span>Atualizar</span>
        </Button>
      </div>

      {/* 4 Cards clicáveis de alerta */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          tone="red"
          icon={<AlertOctagon className="h-5 w-5" aria-hidden="true" />}
          label="Lotes Vencidos"
          value={summary?.expired_lots_count ?? 0}
          active={activeCardFilter === "expired"}
          onClick={() => handleSelectCardFilter("expired")}
        />
        <StatCard
          tone="amber"
          icon={<Clock className="h-5 w-5" aria-hidden="true" />}
          label="Vencendo em 30 dias"
          value={summary?.expiring_30d_count ?? 0}
          active={activeCardFilter === "expiring"}
          onClick={() => handleSelectCardFilter("expiring")}
        />
        <StatCard
          tone="amber"
          icon={<AlertTriangle className="h-5 w-5" aria-hidden="true" />}
          label="Abaixo do Mínimo"
          value={summary?.below_minimum_count ?? 0}
          active={activeCardFilter === "below_min"}
          onClick={() => handleSelectCardFilter("below_min")}
        />
        <StatCard
          tone="teal"
          icon={<Boxes className="h-5 w-5" aria-hidden="true" />}
          label="Itens no Estoque"
          value={summary?.total_items ?? 0}
          active={activeCardFilter === "all" && !onlyAlerts}
          onClick={() => handleSelectCardFilter("all")}
        />
      </div>

      {/* Barra de ações */}
      {(canManageStock || canExportCsv) && (
        <div className="flex flex-wrap items-center gap-3">
          {canManageStock && (
            <>
              <Button type="button" onClick={openCreateItemModal}>
                <Plus className="h-5 w-5" aria-hidden="true" />
                <span>+ Cadastrar Item</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => openEntryModal()}
                disabled={items.length === 0}
              >
                <ArrowDownToLine className="h-5 w-5" aria-hidden="true" />
                <span>+ Dar Entrada (Lote)</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => openWithdrawModal()}
                disabled={items.length === 0}
              >
                <ArrowUpFromLine className="h-5 w-5" aria-hidden="true" />
                <span>Registrar Retirada (FEFO)</span>
              </Button>
            </>
          )}

          {canExportCsv && (
            <a
              href={exportUrl}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-emerald-300 bg-white px-4 py-2 text-[15px] font-medium text-emerald-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[transform,background-color,border-color] duration-150 hover:border-emerald-400 hover:bg-emerald-50/80 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
            >
              <Download className="h-5 w-5" aria-hidden="true" />
              <span>Baixar Planilha (Excel / CSV)</span>
            </a>
          )}
        </div>
      )}

      {pageError && (
        <AlertBox tone="error" title="Atenção">
          {pageError}
        </AlertBox>
      )}

      {successMessage && (
        <AlertBox tone="success" title="Tudo certo!">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{successMessage}</span>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="rounded-md px-2.5 py-1 text-sm font-semibold text-emerald-900 underline hover:bg-emerald-100"
            >
              Fechar aviso
            </button>
          </div>
        </AlertBox>
      )}

      {/* Filtros */}
      <Card className="space-y-4">
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <Label htmlFor="stock-search">Buscar item</Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                id="stock-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ex.: Arroz, Detergente, Papel..."
                className="pl-11"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="stock-category-filter">Categoria</Label>
            <Select
              id="stock-category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">Todas as categorias</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex items-end">
            <label className="flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-lg border border-slate-200/85 bg-slate-50/70 px-4 py-2 text-[15px] font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-100/80">
              <input
                type="checkbox"
                checked={onlyAlerts}
                onChange={(e) => {
                  setOnlyAlerts(e.target.checked);
                  if (e.target.checked) setActiveCardFilter("all");
                }}
                className="h-5 w-5 shrink-0 rounded border-slate-400 text-teal-700 focus:ring-teal-600"
              />
              <span>Mostrar apenas alertas</span>
            </label>
          </div>
        </div>

        {activeCardFilter !== "all" && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700">
            <span>
              Filtro ativo:{" "}
              <strong>
                {activeCardFilter === "expired"
                  ? "Itens com lotes vencidos"
                  : activeCardFilter === "expiring"
                    ? "Itens vencendo em até 30 dias"
                    : "Itens abaixo do estoque mínimo"}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setActiveCardFilter("all")}
              className="text-teal-800 underline hover:text-teal-950"
            >
              Limpar filtro
            </button>
          </div>
        )}
      </Card>

      {/* Tabela de Estoque */}
      <Card className="p-0 overflow-hidden">
        {isLoading ? (
          <div className="space-y-3 p-6" aria-label="Carregando itens do estoque">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Boxes className="h-6 w-6" aria-hidden="true" />}
              title={
                hasActiveFilters
                  ? "Nenhum item encontrado com esses filtros"
                  : "Nenhum item cadastrado no estoque"
              }
              description={
                hasActiveFilters
                  ? "Limpe os filtros ativos para visualizar todos os itens disponíveis."
                  : canManageStock
                    ? 'Clique em "+ Cadastrar Item" para adicionar o primeiro produto ao controle de estoque.'
                    : "Aguarde o setor de compras cadastrar os itens no estoque."
              }
              action={
                hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClearStockFilters}
                  >
                    Limpar filtros
                  </Button>
                ) : canManageStock ? (
                  <Button type="button" onClick={openCreateItemModal}>
                    <Plus className="h-5 w-5" aria-hidden="true" />
                    <span>+ Cadastrar Item</span>
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-base">
              <thead>
                <tr className="border-b border-slate-200/80 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3.5">Item</th>
                  <th className="px-4 py-3.5">Categoria</th>
                  <th className="px-4 py-3.5">Saldo Utilizável</th>
                  <th className="px-4 py-3.5">Mínimo</th>
                  <th className="px-4 py-3.5">Próxima Validade</th>
                  <th className="px-4 py-3.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {visibleItems.map((item) => {
                  const usableQty = Number(item.usable_quantity);
                  const expiredQty = Number(item.expired_quantity);
                  return (
                    <tr
                      key={item.id}
                      className="bg-white transition-colors duration-150 hover:bg-slate-50/90"
                    >
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-bold text-[#0A1033]">{item.name}</p>
                        {item.is_below_minimum && (
                          <div className="mt-1">
                            <Badge tone="amber">Abaixo do mínimo</Badge>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-slate-700">
                        {item.category_name}
                      </td>
                      <td className="px-4 py-3.5 align-top tabular-nums">
                        <p className="font-bold text-[#0A1033] tabular-nums">
                          {formatQuantity(item.usable_quantity, item.default_unit)}
                        </p>
                        {expiredQty > 0 && (
                          <div className="mt-1">
                            <Badge tone="red" className="tabular-nums">
                              +{formatQuantity(expiredQty, item.default_unit)} vencido
                            </Badge>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top text-slate-700 tabular-nums">
                        {item.min_stock_quantity !== null ? (
                          formatQuantity(item.min_stock_quantity, item.default_unit)
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top tabular-nums">
                        {renderExpiryBadge(item)}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setDetailItemId(item.id)}
                            className="px-3.5 py-2 text-sm"
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                            <span>Ver Lotes / Histórico</span>
                          </Button>

                          {canManageStock && (
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => openWithdrawModal(item)}
                              disabled={usableQty <= 0}
                              className="px-3.5 py-2 text-sm"
                            >
                              <ArrowUpFromLine className="h-4 w-4" aria-hidden="true" />
                              <span>Retirar</span>
                            </Button>
                          )}

                          <Button
                            type="button"
                            variant="primary"
                            onClick={() =>
                              navigate("/pedidos/novo", {
                                state: { restockFrom: item },
                              })
                            }
                            className="px-3.5 py-2 text-sm"
                          >
                            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                            <span>Pedir Reposição</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* DRAWER: DETALHE DO ITEM (LOTES E HISTÓRICO) */}
      <SlideOverDrawer
        open={detailItemId !== null}
        onClose={() => {
          if (
            !lossLot &&
            !adjustLot &&
            !showItemModal &&
            !showEntryModal &&
            !isSubmittingLoss &&
            !isSubmittingAdjust
          ) {
            setDetailItemId(null);
          }
        }}
        title={detailData ? detailData.name : "Detalhes do Item"}
        subtitle={detailSubtitle}
        maxWidthClass="max-w-2xl"
        headerExtra={
          canManageStock && detailData ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => openEditItemModal(detailData)}
                className="min-h-8 px-3 py-1.5 text-xs"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => openEntryModal(detailData)}
                className="min-h-8 px-3 py-1.5 text-xs"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>+ Lote</span>
              </Button>
            </>
          ) : undefined
        }
      >
        <div className="space-y-6">
          {isLoadingDetail && (
            <div className="space-y-3 py-2" aria-label="Carregando lotes e movimentações">
              <Skeleton className="h-7 w-56" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-7 w-56" />
              <Skeleton className="h-24 w-full" />
            </div>
          )}

          {detailError && !lossLot && !adjustLot && (
            <AlertBox tone="error" title="Atenção">
              {detailError}
            </AlertBox>
          )}

          {detailActionSuccess && (
            <AlertBox tone="success" title="Atualizado">
              {detailActionSuccess}
            </AlertBox>
          )}

          {detailData && !isLoadingDetail && (
            <>
              {/* Lotes ordenados por validade (FEFO) */}
              <section className="space-y-3">
                <h3 className="font-display text-base font-semibold text-[#0A1033]">
                  Lotes em Estoque (ordem de validade FEFO)
                </h3>
                {detailData.lots.length === 0 ? (
                  <p className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm text-slate-600">
                    Nenhum lote registrado para este item ainda.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                    <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          <th className="px-3.5 py-3">Lote</th>
                          <th className="px-3.5 py-3">Validade</th>
                          <th className="px-3.5 py-3">Saldo Atual</th>
                          <th className="px-3.5 py-3">Origem</th>
                          {canManageStock && (
                            <th className="px-3.5 py-3 text-right">Ações</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80">
                        {detailData.lots.map((lot) => {
                          const currentQty = Number(lot.current_quantity);
                          const days = getDaysUntilExpiry(lot.expiry_date);
                          const isExpired =
                            lot.is_expired ?? (days !== null && days < 0);
                          const isExpiringSoon =
                            lot.is_expiring_soon ??
                            (days !== null && days >= 0 && days <= 30);

                          return (
                            <tr
                              key={lot.id}
                              className={
                                currentQty <= 0
                                  ? "bg-slate-50/60 text-slate-500 transition-colors duration-150 hover:bg-slate-50/90"
                                  : isExpired
                                    ? "bg-red-50/35 transition-colors duration-150 hover:bg-red-50/60"
                                    : "bg-white transition-colors duration-150 hover:bg-slate-50/90"
                              }
                            >
                              <td className="px-3.5 py-3.5 font-mono font-semibold text-[#0A1033] tabular-nums">
                                #{lot.id}
                              </td>
                              <td className="px-3.5 py-3.5 tabular-nums">
                                {lot.expiry_date ? (
                                  <Badge
                                    tone={
                                      currentQty <= 0
                                        ? "neutral"
                                        : isExpired
                                          ? "red"
                                          : isExpiringSoon
                                            ? "amber"
                                            : "green"
                                    }
                                    className="tabular-nums"
                                  >
                                    {formatDateOnlyBR(lot.expiry_date)}
                                    {currentQty > 0 && isExpired ? " (Vencido)" : ""}
                                  </Badge>
                                ) : (
                                  <span className="text-slate-500">Sem validade</span>
                                )}
                              </td>
                              <td className="px-3.5 py-3.5 font-semibold text-[#0A1033] tabular-nums">
                                {formatQuantity(
                                  lot.current_quantity,
                                  detailData.default_unit,
                                )}
                                <span className="ml-1 text-xs font-normal text-slate-500 tabular-nums">
                                  / inicial:{" "}
                                  {formatQuantity(
                                    lot.initial_quantity,
                                    detailData.default_unit,
                                  )}
                                </span>
                              </td>
                              <td className="px-3.5 py-3.5 text-slate-700">
                                <span>
                                  {STOCK_LOT_SOURCE_LABELS[lot.source] ?? lot.source}
                                </span>
                                {lot.request_id && (
                                  <span className="ml-1 font-semibold text-[#147E89] tabular-nums">
                                    (Pedido #{lot.request_id})
                                  </span>
                                )}
                                {lot.notes && (
                                  <p className="mt-0.5 text-xs text-slate-500">
                                    {lot.notes}
                                  </p>
                                )}
                              </td>
                              {canManageStock && (
                                <td className="px-3.5 py-3.5">
                                  <div className="flex flex-wrap justify-end gap-2">
                                    {currentQty > 0 && isExpired && (
                                      <Button
                                        type="button"
                                        variant="danger"
                                        onClick={() => {
                                          setAdjustLot(null);
                                          setLossLot(lot);
                                          setLossReason("");
                                          setDetailError(null);
                                        }}
                                        className="min-h-8 px-2.5 py-1 text-xs"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Registrar Perda</span>
                                      </Button>
                                    )}
                                    <Button
                                      type="button"
                                      variant="outline"
                                      onClick={() => {
                                        setLossLot(null);
                                        setAdjustLot(lot);
                                        setAdjustNewQty(String(lot.current_quantity));
                                        setAdjustReason("");
                                        setDetailError(null);
                                      }}
                                      className="min-h-8 px-2.5 py-1 text-xs"
                                    >
                                      <SlidersHorizontal
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>Ajustar Saldo</span>
                                    </Button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Histórico de Movimentações */}
              <section className="space-y-3">
                <h3 className="font-display text-base font-semibold text-[#0A1033]">
                  Histórico de Movimentações (últimas 30)
                </h3>
                {detailData.movements.length === 0 ? (
                  <p className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm text-slate-600">
                    Nenhuma movimentação registrada ainda.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                    <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          <th className="px-3.5 py-3">Data / Hora</th>
                          <th className="px-3.5 py-3">Tipo</th>
                          <th className="px-3.5 py-3">Quantidade</th>
                          <th className="px-3.5 py-3">Lote</th>
                          <th className="px-3.5 py-3">Motivo / Responsável</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80">
                        {detailData.movements.map((mov) => (
                          <tr
                            key={mov.id}
                            className="bg-white transition-colors duration-150 hover:bg-slate-50/90"
                          >
                            <td className="whitespace-nowrap px-3.5 py-3.5 text-slate-700 tabular-nums">
                              {formatDateTimeBR(mov.created_at)}
                            </td>
                            <td className="px-3.5 py-3.5">
                              <Badge
                                tone={
                                  STOCK_MOVEMENT_TYPE_TONES[mov.movement_type] ??
                                  "neutral"
                                }
                              >
                                {STOCK_MOVEMENT_TYPE_LABELS[mov.movement_type] ??
                                  mov.movement_type}
                              </Badge>
                            </td>
                            <td className="px-3.5 py-3.5 font-semibold text-[#0A1033] tabular-nums">
                              {formatQuantity(mov.quantity, detailData.default_unit)}
                            </td>
                            <td className="px-3.5 py-3.5 font-mono text-slate-600 tabular-nums">
                              {mov.lot_id ? `#${mov.lot_id}` : "—"}
                            </td>
                            <td className="px-3.5 py-3.5 text-slate-700">
                              {mov.reason && <p>{mov.reason}</p>}
                              {mov.actor_user_name && (
                                <p className="text-xs text-slate-500">
                                  Por: {mov.actor_user_name}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </SlideOverDrawer>

      {/* MODAL: CADASTRAR / EDITAR ITEM */}
      <ModalDialog
        open={showItemModal}
        onClose={() => setShowItemModal(false)}
        title={editingItem ? "Editar Item do Estoque" : "Cadastrar Novo Item no Estoque"}
        maxWidthClass="max-w-xl"
        disableClose={isSavingItem}
      >
        {itemFormError && (
          <div className="mb-4">
            <AlertBox tone="error">{itemFormError}</AlertBox>
          </div>
        )}

        <form onSubmit={handleSaveItem} className="space-y-4">
          <div>
            <Label htmlFor="stock-item-name" required>
              Nome do produto / item
            </Label>
            <Input
              id="stock-item-name"
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Ex.: Arroz tipo 1 (5kg) ou Detergente neutro 500ml"
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="stock-item-cat" required>
                Categoria
              </Label>
              <Select
                id="stock-item-cat"
                value={itemCategoryId}
                onChange={(e) => setItemCategoryId(e.target.value)}
                required
              >
                <option value="">Selecione...</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label htmlFor="stock-item-unit" required>
                Unidade padrão
              </Label>
              <Select
                id="stock-item-unit"
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value as Unit)}
                required
              >
                {UNIT_OPTIONS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABELS[u]}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="stock-item-min">
              Estoque mínimo para alerta (opcional)
            </Label>
            <Input
              id="stock-item-min"
              type="text"
              inputMode="decimal"
              value={itemMinStock}
              onChange={(e) => setItemMinStock(e.target.value)}
              placeholder="Ex.: 5 (avisa quando o saldo chegar a 5 ou menos)"
            />
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={itemTracksExpiry}
                onChange={(e) => setItemTracksExpiry(e.target.checked)}
                className="mt-1 h-5 w-5 shrink-0 rounded border-slate-400 text-teal-700 focus:ring-teal-600"
              />
              <span>
                <span className="block text-base font-semibold text-[#0A1033]">
                  Este item possui data de validade
                </span>
                <span className="block text-sm text-slate-600">
                  Quando marcado, a data de validade será obrigatória ao dar entrada de novos lotes (ideal para alimentos e produtos de limpeza).
                </span>
              </span>
            </label>
          </div>

          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200/80 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowItemModal(false)}
              disabled={isSavingItem}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              isLoading={isSavingItem}
              loadingText="Salvando..."
            >
              {editingItem ? "Salvar Alterações" : "Cadastrar Item"}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* MODAL: DAR ENTRADA DE LOTE */}
      <ModalDialog
        open={showEntryModal}
        onClose={() => setShowEntryModal(false)}
        title="Dar Entrada de Lote no Estoque"
        maxWidthClass="max-w-xl"
        disableClose={isSavingEntry}
      >
        {entryFormError && (
          <div className="mb-4">
            <AlertBox tone="error">{entryFormError}</AlertBox>
          </div>
        )}

        <form onSubmit={handleRegisterEntry} className="space-y-4">
          <div>
            <Label htmlFor="entry-item-id" required>
              Item do estoque
            </Label>
            <Select
              id="entry-item-id"
              value={entryItemId}
              onChange={(e) => setEntryItemId(e.target.value)}
              required
            >
              <option value="">Selecione um item...</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.default_unit})
                </option>
              ))}
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="entry-qty" required>
                Quantidade{" "}
                {selectedEntryItem ? `(${selectedEntryItem.default_unit})` : ""}
              </Label>
              <Input
                id="entry-qty"
                type="text"
                inputMode="decimal"
                value={entryQuantity}
                onChange={(e) => setEntryQuantity(e.target.value)}
                placeholder="Ex.: 10"
                required
              />
            </div>

            <div>
              <Label
                htmlFor="entry-expiry"
                required={Boolean(selectedEntryItem?.tracks_expiry)}
              >
                Data de validade
                {selectedEntryItem && !selectedEntryItem.tracks_expiry
                  ? " (opcional)"
                  : ""}
              </Label>
              <Input
                id="entry-expiry"
                type="date"
                value={entryExpiryDate}
                onChange={(e) => setEntryExpiryDate(e.target.value)}
                required={Boolean(selectedEntryItem?.tracks_expiry)}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="entry-source" required>
              Origem da entrada
            </Label>
            <Select
              id="entry-source"
              value={entrySource}
              onChange={(e) => setEntrySource(e.target.value as StockLotSource)}
            >
              <option value="INVENTARIO_INICIAL">
                {STOCK_LOT_SOURCE_LABELS.INVENTARIO_INICIAL}
              </option>
              <option value="PEDIDO">{STOCK_LOT_SOURCE_LABELS.PEDIDO}</option>
              <option value="AJUSTE">{STOCK_LOT_SOURCE_LABELS.AJUSTE}</option>
            </Select>
          </div>

          <div>
            <Label htmlFor="entry-notes">Observações (opcional)</Label>
            <Textarea
              id="entry-notes"
              value={entryNotes}
              onChange={(e) => setEntryNotes(e.target.value)}
              placeholder="Ex.: Doação recebida na terça-feira ou nota fiscal nº 123"
              rows={2}
            />
          </div>

          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200/80 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowEntryModal(false)}
              disabled={isSavingEntry}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              isLoading={isSavingEntry}
              loadingText="Registrando entrada..."
            >
              <ArrowDownToLine className="h-5 w-5" aria-hidden="true" />
              <span>Registrar Entrada</span>
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* MODAL: RETIRADA FEFO */}
      <ModalDialog
        open={showWithdrawModal}
        onClose={() => setShowWithdrawModal(false)}
        title="Registrar Retirada do Estoque (FEFO)"
        maxWidthClass="max-w-xl"
        disableClose={isWithdrawing}
      >
        <div className="mb-4">
          <AlertBox tone="info" title="Como funciona a baixa automática (FEFO)">
            O sistema dá baixa automaticamente nos lotes que vencem primeiro,
            pulando lotes já vencidos para evitar uso acidental.
          </AlertBox>
        </div>

        {withdrawFormError && (
          <div className="mb-4">
            <AlertBox tone="error">{withdrawFormError}</AlertBox>
          </div>
        )}

        <form onSubmit={handleWithdrawFefo} className="space-y-4">
          <div>
            <Label htmlFor="withdraw-item-id" required>
              Item para retirada
            </Label>
            <Select
              id="withdraw-item-id"
              value={withdrawItemId}
              onChange={(e) => setWithdrawItemId(e.target.value)}
              required
            >
              <option value="">Selecione um item...</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} — Disponível:{" "}
                  {formatQuantity(item.usable_quantity, item.default_unit)}
                </option>
              ))}
            </Select>
          </div>

          {selectedWithdrawItem && (
            <div className="rounded-lg border border-[#147E89]/25 bg-[#EBF7F8]/50 px-4 py-2.5 text-sm font-medium text-[#0A1033] tabular-nums">
              Saldo utilizável atual:{" "}
              <strong>
                {formatQuantity(
                  selectedWithdrawItem.usable_quantity,
                  selectedWithdrawItem.default_unit,
                )}
              </strong>
              {selectedWithdrawItem.next_expiry_date && (
                <>
                  {" "}
                  • Próxima validade:{" "}
                  <strong>
                    {formatDateOnlyBR(selectedWithdrawItem.next_expiry_date)}
                  </strong>
                </>
              )}
            </div>
          )}

          <div>
            <Label htmlFor="withdraw-qty" required>
              Quantidade a retirar{" "}
              {selectedWithdrawItem ? `(${selectedWithdrawItem.default_unit})` : ""}
            </Label>
            <Input
              id="withdraw-qty"
              type="text"
              inputMode="decimal"
              value={withdrawQuantity}
              onChange={(e) => setWithdrawQuantity(e.target.value)}
              placeholder="Ex.: 2"
              required
            />
          </div>

          <div>
            <Label htmlFor="withdraw-reason">
              Destino ou motivo da retirada (opcional)
            </Label>
            <Input
              id="withdraw-reason"
              type="text"
              value={withdrawReason}
              onChange={(e) => setWithdrawReason(e.target.value)}
              placeholder="Ex.: Uso na cozinha para o almoço / Oficina de artesanato"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200/80 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowWithdrawModal(false)}
              disabled={isWithdrawing}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              isLoading={isWithdrawing}
              loadingText="Registrando retirada..."
            >
              <ArrowUpFromLine className="h-5 w-5" aria-hidden="true" />
              <span>Confirmar Retirada</span>
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* MODAL: REGISTRAR PERDA POR VENCIMENTO */}
      <ModalDialog
        open={Boolean(lossLot && detailData)}
        onClose={() => setLossLot(null)}
        title={lossLot ? `Registrar Perda — Lote #${lossLot.id}` : "Registrar Perda"}
        subtitle={
          lossLot && detailData
            ? `Saldo atual do lote: ${formatQuantity(
                lossLot.current_quantity,
                detailData.default_unit,
              )}`
            : undefined
        }
        maxWidthClass="max-w-lg"
        disableClose={isSubmittingLoss}
      >
        {detailError && (
          <div className="mb-4">
            <AlertBox tone="error">{detailError}</AlertBox>
          </div>
        )}

        <form onSubmit={handleConfirmExpiryLoss} className="space-y-4">
          <AlertBox tone="error" title="Atenção">
            Esta ação registra a perda por vencimento e zera o saldo restante deste lote.
          </AlertBox>

          <div>
            <Label htmlFor="loss-reason">Observação / motivo (opcional)</Label>
            <Input
              id="loss-reason"
              type="text"
              value={lossReason}
              onChange={(e) => setLossReason(e.target.value)}
              placeholder="Ex.: Descartado por prazo de validade vencido"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200/80 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setLossLot(null)}
              disabled={isSubmittingLoss}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="danger"
              isLoading={isSubmittingLoss}
              loadingText="Registrando perda..."
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Confirmar Perda e Zerar Lote</span>
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* MODAL: AJUSTAR SALDO DO LOTE */}
      <ModalDialog
        open={Boolean(adjustLot && detailData)}
        onClose={() => setAdjustLot(null)}
        title={adjustLot ? `Ajustar Saldo — Lote #${adjustLot.id}` : "Ajustar Saldo"}
        subtitle={
          adjustLot && detailData
            ? `Saldo atual: ${formatQuantity(
                adjustLot.current_quantity,
                detailData.default_unit,
              )}`
            : undefined
        }
        maxWidthClass="max-w-lg"
        disableClose={isSubmittingAdjust}
      >
        {detailError && (
          <div className="mb-4">
            <AlertBox tone="error">{detailError}</AlertBox>
          </div>
        )}

        <form onSubmit={handleConfirmAdjustLot} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="adjust-new-qty" required>
                Novo saldo ({detailData?.default_unit ?? ""})
              </Label>
              <Input
                id="adjust-new-qty"
                type="text"
                inputMode="decimal"
                value={adjustNewQty}
                onChange={(e) => setAdjustNewQty(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="adjust-reason" required>
                Motivo do ajuste (mín. 3 caracteres)
              </Label>
              <Input
                id="adjust-reason"
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Ex.: Conferência física do armário"
                required
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200/80 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => setAdjustLot(null)}
              disabled={isSubmittingAdjust}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              isLoading={isSubmittingAdjust}
              loadingText="Salvando ajuste..."
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>Salvar Novo Saldo</span>
            </Button>
          </div>
        </form>
      </ModalDialog>
    </PageTransition>
  );
}
