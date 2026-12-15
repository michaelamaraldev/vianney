import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileUp,
  PlusCircle,
  Send,
  Trash2,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { api, ApiError } from "../lib/api";
import { formatQuantity } from "../lib/formatters";
import { compressImageIfNeeded } from "../lib/imageCompression";
import {
  UNIT_LABELS,
  type CatalogItem,
  type Category,
  type Department,
  type PurchaseRequestSummary,
  type RequireQuoteMode,
  type Unit,
  type Urgency,
} from "../types/api";
import {
  AlertBox,
  Button,
  Card,
  Input,
  Label,
  PageTransition,
  Select,
  Textarea,
} from "../components/ui/primitives";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];
const UNIT_OPTIONS: Unit[] = ["un", "pct", "cx", "kg", "L", "resma"];

export interface NewRequestLocationState {
  copyFrom?: PurchaseRequestSummary;
  restockFrom?: CatalogItem;
}

function parseBrazilianNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/^R\$\s*/i, "");
  if (!cleaned) return null;

  let normalized = cleaned;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (cleaned.includes(",")) {
    normalized = cleaned.replace(",", ".");
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : Number.NaN;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

function formatDecimalForInput(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return "";
  return num.toFixed(2).replace(".", ",");
}

function formatQuantityForInput(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "1";
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return String(value);
  return String(num).replace(".", ",");
}

function quoteRequirementHint(mode: RequireQuoteMode | undefined): string {
  switch (mode) {
    case "VALUE_ONLY":
      return "A associação exige informar o valor total estimado ao abrir um pedido.";
    case "VALUE_OR_FILE":
      return "Informe o valor total estimado ou anexe uma foto/PDF do orçamento.";
    case "VALUE_AND_FILE":
      return "A associação exige informar o valor total estimado e anexar foto/PDF do orçamento.";
    default:
      return "Opcional — o setor de compras faz os orçamentos oficiais, mas você pode sugerir um valor ou anexar foto/PDF se tiver.";
  }
}

export function NewRequestPage() {
  const { user, settings } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as NewRequestLocationState | null) ?? null;
  const copyFrom = state?.copyFrom;
  const restockFrom = state?.restockFrom;

  const enableDepartments = Boolean(settings?.enable_departments);
  const enableStock = Boolean(settings?.enable_stock);
  const quoteMode: RequireQuoteMode = settings?.require_quote_on_create ?? "NONE";
  const isValueRequired =
    quoteMode === "VALUE_ONLY" || quoteMode === "VALUE_AND_FILE";
  const isFileRequired = quoteMode === "VALUE_AND_FILE";

  const [categories, setCategories] = useState<Category[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [stockItems, setStockItems] = useState<CatalogItem[]>([]);
  const [isLoadingOptions, setIsLoadingOptions] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [categoryId, setCategoryId] = useState<string>(
    restockFrom
      ? String(restockFrom.category_id)
      : copyFrom
        ? String(copyFrom.category.id)
        : "",
  );
  const [catalogItemId, setCatalogItemId] = useState<string>(
    restockFrom ? String(restockFrom.id) : "",
  );
  const [departmentId, setDepartmentId] = useState<string>(
    copyFrom?.department
      ? String(copyFrom.department.id)
      : user?.department
        ? String(user.department.id)
        : "",
  );
  const [itemName, setItemName] = useState<string>(
    restockFrom?.name ?? copyFrom?.item_name ?? "",
  );
  const [quantity, setQuantity] = useState<string>(
    copyFrom ? formatQuantityForInput(copyFrom.quantity) : "1",
  );
  const [unit, setUnit] = useState<Unit>(
    restockFrom?.default_unit ?? copyFrom?.unit ?? "un",
  );
  const [itemDetails, setItemDetails] = useState<string>(
    copyFrom?.item_details ?? "",
  );
  const [suggestionUrl, setSuggestionUrl] = useState<string>(
    copyFrom?.suggestion_url ?? "",
  );
  const [estimatedTotal, setEstimatedTotal] = useState<string>(
    copyFrom ? formatDecimalForInput(copyFrom.estimated_total_brl) : "",
  );
  const [supplierName, setSupplierName] = useState<string>(
    copyFrom?.supplier_name ?? "",
  );
  const [urgency, setUrgency] = useState<Urgency>("NORMAL");
  const [urgencyReason, setUrgencyReason] = useState<string>("");

  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [fileFeedback, setFileFeedback] = useState<string | null>(null);
  const [isCompressingFile, setIsCompressingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    id: number;
    itemName: string;
    warning?: string;
  } | null>(null);
  const [submittingMode, setSubmittingMode] = useState<"finish" | "another" | null>(
    null,
  );

  useEffect(() => {
    let active = true;

    async function loadOptions() {
      setIsLoadingOptions(true);
      setLoadError(null);
      try {
        const [cats, depts, catalog] = await Promise.all([
          api.listCategories(),
          enableDepartments ? api.listDepartments() : Promise.resolve([]),
          enableStock ? api.listStockItems().catch(() => []) : Promise.resolve([]),
        ]);
        if (!active) return;

        const activeCats = cats.filter((c) => c.is_active);
        const activeDepts = depts.filter((d) => d.is_active);
        const activeCatalog = catalog.filter((item) => item.is_active);
        setCategories(activeCats);
        setDepartments(activeDepts);
        setStockItems(activeCatalog);

        if (!copyFrom && !restockFrom && activeCats.length > 0) {
          setCategoryId((prev) => prev || String(activeCats[0].id));
        }
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof ApiError
              ? err.message
              : "Não foi possível carregar as categorias de produtos.",
          );
        }
      } finally {
        if (active) setIsLoadingOptions(false);
      }
    }

    void loadOptions();
    return () => {
      active = false;
    };
  }, [enableDepartments, enableStock, copyFrom, restockFrom]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (!selected) return;

    setFormError(null);
    setFileFeedback(null);

    const lowerName = selected.name.toLowerCase();
    const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) =>
      lowerName.endsWith(ext),
    );
    if (!hasAllowedExt) {
      setFormError(
        "Tipo de arquivo não aceito. Envie apenas PDF ou foto (JPG, PNG ou WebP).",
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setIsCompressingFile(true);
    try {
      const processed = await compressImageIfNeeded(selected);

      if (processed.size > MAX_UPLOAD_BYTES) {
        setFormError(
          `O arquivo "${processed.name}" tem ${formatFileSize(processed.size)} e ultrapassa o limite máximo de 5 MB.`,
        );
        if (fileInputRef.current) fileInputRef.current.value = "";
        setAttachedFile(null);
        return;
      }

      setAttachedFile(processed);
      if (processed.size < selected.size) {
        setFileFeedback(
          `Imagem otimizada automaticamente de ${formatFileSize(selected.size)} para ${formatFileSize(processed.size)}.`,
        );
      } else {
        setFileFeedback(`Arquivo pronto para envio (${formatFileSize(processed.size)}).`);
      }
    } finally {
      setIsCompressingFile(false);
    }
  }

  function handleRemoveFile() {
    setAttachedFile(null);
    setFileFeedback(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function submitForm(mode: "finish" | "another") {
    if (submittingMode !== null || isCompressingFile) return;

    setFormError(null);
    setCreatedBanner(null);

    const parsedCategoryId = Number(categoryId);
    if (!parsedCategoryId) {
      setFormError("Selecione a categoria do produto.");
      return;
    }

    const trimmedItem = itemName.trim();
    if (trimmedItem.length < 2) {
      setFormError("Informe o que precisa ser comprado (pelo menos 2 letras).");
      return;
    }

    const parsedQuantity = parseBrazilianNumber(quantity);
    if (parsedQuantity === null || Number.isNaN(parsedQuantity) || parsedQuantity <= 0) {
      setFormError("Informe uma quantidade válida maior que zero.");
      return;
    }

    const parsedEstimated = parseBrazilianNumber(estimatedTotal);
    if (parsedEstimated !== null && (Number.isNaN(parsedEstimated) || parsedEstimated < 0)) {
      setFormError("Informe um valor estimado válido (ex.: 120,50) ou deixe em branco.");
      return;
    }

    if (quoteMode === "VALUE_ONLY" && parsedEstimated === null) {
      setFormError("Informe o valor total estimado em R$.");
      return;
    }
    if (quoteMode === "VALUE_OR_FILE" && parsedEstimated === null && !attachedFile) {
      setFormError(
        "Informe o valor total estimado ou anexe uma foto/PDF do orçamento.",
      );
      return;
    }
    if (quoteMode === "VALUE_AND_FILE" && (parsedEstimated === null || !attachedFile)) {
      setFormError(
        "Informe o valor total estimado e anexe uma foto/PDF do orçamento.",
      );
      return;
    }

    const trimmedUrgencyReason = urgencyReason.trim();
    if (urgency === "URGENTE" && trimmedUrgencyReason.length < 10) {
      setFormError(
        "Para pedidos urgentes, explique brevemente o motivo com pelo menos 10 caracteres.",
      );
      return;
    }

    const trimmedUrl = suggestionUrl.trim();
    if (
      trimmedUrl &&
      !trimmedUrl.startsWith("http://") &&
      !trimmedUrl.startsWith("https://")
    ) {
      setFormError(
        "O link de sugestão deve começar com http:// ou https:// (ou deixe em branco).",
      );
      return;
    }

    setSubmittingMode(mode);
    try {
      const created = await api.createRequest({
        category_id: parsedCategoryId,
        department_id:
          enableDepartments && departmentId ? Number(departmentId) : null,
        catalog_item_id: enableStock && catalogItemId ? Number(catalogItemId) : null,
        item_name: trimmedItem,
        item_details: itemDetails.trim() || null,
        quantity: parsedQuantity,
        unit,
        suggestion_url: trimmedUrl || null,
        urgency,
        urgency_reason: urgency === "URGENTE" ? trimmedUrgencyReason : null,
        estimated_total_brl: parsedEstimated,
        supplier_name: supplierName.trim() || null,
      });

      let uploadWarning: string | undefined;
      if (attachedFile) {
        try {
          const formData = new FormData();
          formData.append("quote_type", "ESTIMATIVA_SOLICITANTE");
          if (parsedEstimated !== null) {
            formData.append("amount_brl", parsedEstimated.toFixed(2));
          }
          if (supplierName.trim()) {
            formData.append("supplier_name", supplierName.trim());
          }
          if (trimmedUrl) {
            formData.append("supplier_url", trimmedUrl);
          }
          formData.append("file", attachedFile);
          await api.uploadRequestQuote(created.id, formData);
        } catch (uploadErr) {
          uploadWarning =
            uploadErr instanceof ApiError
              ? `O pedido #${created.id} foi criado, mas houve erro ao enviar o anexo: ${uploadErr.message}`
              : `O pedido #${created.id} foi criado, mas houve erro ao enviar o arquivo anexo.`;
        }
      }

      if (mode === "finish") {
        toast.success(`Pedido #${created.id} (${created.item_name}) enviado com sucesso!`);
        if (uploadWarning) {
          toast.error(uploadWarning);
        }
        navigate("/meus-pedidos", {
          state: {
            createdRequest: {
              id: created.id,
              itemName: created.item_name,
              status: created.status,
              warning: uploadWarning,
            },
          },
        });
        return;
      }

      // Modo "Enviar e pedir outro item": limpa dados do item e mantem categoria/departamento
      setCatalogItemId("");
      setItemName("");
      setQuantity("1");
      setItemDetails("");
      setSuggestionUrl("");
      setEstimatedTotal("");
      setSupplierName("");
      setUrgency("NORMAL");
      setUrgencyReason("");
      handleRemoveFile();
      setCreatedBanner({
        id: created.id,
        itemName: created.item_name,
        warning: uploadWarning,
      });
      toast.success(
        `Pedido #${created.id} (${created.item_name}) enviado! Pode preencher o próximo item.`,
      );
      if (uploadWarning) {
        toast.error(uploadWarning);
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : "Não foi possível enviar o pedido. Tente novamente.";
      setFormError(errMsg);
      toast.error(errMsg);
    } finally {
      setSubmittingMode(null);
    }
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    void submitForm("finish");
  }

  const urgencyReasonLength = urgencyReason.trim().length;

  const filteredStockItems = categoryId
    ? stockItems.filter((item) => String(item.category_id) === categoryId)
    : stockItems;

  const selectedCatalogItem =
    stockItems.find((item) => String(item.id) === catalogItemId) ??
    (restockFrom && String(restockFrom.id) === catalogItemId ? restockFrom : null);

  const selectedCatalogUsableQty = selectedCatalogItem
    ? Number(selectedCatalogItem.usable_quantity)
    : 0;

  function handleCategoryChange(nextCategoryId: string) {
    setCategoryId(nextCategoryId);
    if (catalogItemId) {
      const current = stockItems.find((item) => String(item.id) === catalogItemId);
      if (current && nextCategoryId && String(current.category_id) !== nextCategoryId) {
        setCatalogItemId("");
      }
    }
  }

  function handleSelectCatalogItem(nextId: string) {
    setCatalogItemId(nextId);
    if (!nextId) return;
    const chosen = stockItems.find((item) => String(item.id) === nextId);
    if (!chosen) return;
    setItemName(chosen.name);
    setUnit(chosen.default_unit);
    if (!categoryId) {
      setCategoryId(String(chosen.category_id));
    }
  }

  return (
    <PageTransition className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to="/meus-pedidos"
            className="mb-2 inline-flex items-center gap-1.5 text-base font-semibold text-[#147E89] transition-colors duration-150 hover:text-[#0F6872]"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            <span>Voltar para Meus Pedidos</span>
          </Link>
          <h1 className="font-display text-2xl font-bold text-[#0A1033]">
            Fazer Novo Pedido de Compra
          </h1>
          <p className="mt-1 text-base text-slate-600">
            Preencha os dados do item que você precisa. Campos com{" "}
            <span className="font-bold text-red-700">*</span> são obrigatórios.
          </p>
        </div>
      </div>

      {restockFrom && (
        <AlertBox tone="info" title={`Pedido de reposição: ${restockFrom.name}`}>
          Preenchemos automaticamente a categoria, o nome e a unidade deste item do
          estoque (saldo atual utilizável:{" "}
          <strong>
            {formatQuantity(restockFrom.usable_quantity, restockFrom.default_unit)}
          </strong>
          {restockFrom.min_stock_quantity !== null && (
            <>
              {" "}
              / mínimo:{" "}
              <strong>
                {formatQuantity(restockFrom.min_stock_quantity, restockFrom.default_unit)}
              </strong>
            </>
          )}
          ). Informe a quantidade desejada e clique em <strong>Enviar Pedido</strong>.
        </AlertBox>
      )}

      {copyFrom && (
        <AlertBox tone="info" title={`Copiando dados do Pedido #${copyFrom.id}`}>
          Preenchemos os campos abaixo com base no pedido anterior. Revise o que
          precisar (quantidade, detalhes ou orçamento) e clique em{" "}
          <strong>Enviar Pedido</strong>.
        </AlertBox>
      )}

      {createdBanner && (
        <AlertBox
          tone={createdBanner.warning ? "info" : "success"}
          title={`Pedido #${createdBanner.id} enviado com sucesso!`}
        >
          <p>
            O pedido de <strong>{createdBanner.itemName}</strong> já foi
            registrado. Mantivemos a categoria selecionada para você pedir o
            próximo item rapidamente.
          </p>
          {createdBanner.warning && (
            <p className="mt-2 font-semibold text-amber-950">
              {createdBanner.warning}
            </p>
          )}
          <div className="mt-3">
            <Link
              to="/meus-pedidos"
              className="inline-flex items-center gap-1.5 font-bold underline"
            >
              Ver todos os meus pedidos
            </Link>
          </div>
        </AlertBox>
      )}

      {loadError && (
        <AlertBox tone="error" title="Erro ao preparar formulário">
          {loadError}
        </AlertBox>
      )}

      {formError && (
        <AlertBox tone="error" title="Verifique os dados do pedido">
          {formError}
        </AlertBox>
      )}

      <Card>
        <form onSubmit={handleFormSubmit} className="space-y-6" noValidate>
          {/* 1. Categoria */}
          <div>
            <Label htmlFor="category-id" required>
              Categoria do Produto
            </Label>
            <Select
              id="category-id"
              value={categoryId}
              onChange={(e) => handleCategoryChange(e.target.value)}
              disabled={isLoadingOptions || submittingMode !== null}
              required
            >
              <option value="">
                {isLoadingOptions
                  ? "Carregando categorias..."
                  : "Selecione uma categoria"}
              </option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </Select>
          </div>

          {/* 1b. Seletor opcional de item cadastrado no estoque */}
          {enableStock && stockItems.length > 0 && (
            <div className="space-y-2 rounded-xl border border-[#147E89]/25 bg-[#EBF7F8]/40 p-4">
              <Label htmlFor="catalog-item-id">
                Escolher item já cadastrado no estoque (opcional)
              </Label>
              <Select
                id="catalog-item-id"
                value={catalogItemId}
                onChange={(e) => handleSelectCatalogItem(e.target.value)}
                disabled={isLoadingOptions || submittingMode !== null}
              >
                <option value="">
                  Item novo / digitar manualmente abaixo
                </option>
                {filteredStockItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} (Em estoque:{" "}
                    {formatQuantity(item.usable_quantity, item.default_unit)})
                  </option>
                ))}
              </Select>
              {selectedCatalogItem && selectedCatalogUsableQty > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200/90 bg-amber-50/70 px-3.5 py-2.5 text-sm font-semibold text-amber-950">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">
                    Aviso: existem{" "}
                    {formatQuantity(
                      selectedCatalogItem.usable_quantity,
                      selectedCatalogItem.default_unit,
                    )}{" "}
                    em estoque atual.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* 2. Departamento (se ativo) */}
          {enableDepartments && (
            <div>
              <Label htmlFor="department-id">Setor / Departamento</Label>
              <Select
                id="department-id"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                disabled={isLoadingOptions || submittingMode !== null}
              >
                <option value="">Não informar / Usar setor padrão</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {/* 3. O que precisa ser comprado */}
          <div>
            <Label htmlFor="item-name" required>
              O que precisa ser comprado?
            </Label>
            <Input
              id="item-name"
              type="text"
              maxLength={200}
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Ex.: Papel Sulfite A4 branco 75g ou Arroz tipo 1 pacote 5kg"
              disabled={submittingMode !== null}
              required
            />
          </div>

          {/* 4. Quantidade e Unidade */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="quantity" required>
                Quantidade
              </Label>
              <Input
                id="quantity"
                type="text"
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="Ex.: 5"
                disabled={submittingMode !== null}
                required
              />
            </div>

            <div>
              <Label htmlFor="unit" required>
                Unidade de medida
              </Label>
              <Select
                id="unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value as Unit)}
                disabled={submittingMode !== null}
                required
              >
                {UNIT_OPTIONS.map((unitKey) => (
                  <option key={unitKey} value={unitKey}>
                    {UNIT_LABELS[unitKey]}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* 5. Detalhes / especificacao */}
          <div>
            <Label htmlFor="item-details">
              Detalhes, marca ou especificação (opcional)
            </Label>
            <Textarea
              id="item-details"
              value={itemDetails}
              onChange={(e) => setItemDetails(e.target.value)}
              placeholder="Ex.: Pode ser qualquer marca, desde que seja pacote de 5kg"
              rows={3}
              disabled={submittingMode !== null}
            />
          </div>

          {/* 6. Link de sugestao */}
          <div>
            <Label htmlFor="suggestion-url">
              Link de sugestão do produto (opcional)
            </Label>
            <Input
              id="suggestion-url"
              type="url"
              value={suggestionUrl}
              onChange={(e) => setSuggestionUrl(e.target.value)}
              placeholder="Ex.: https://www.kalunga.com.br/..."
              disabled={submittingMode !== null}
            />
          </div>

          {/* 7. Bloco Orcamento */}
          <div className="space-y-4 rounded-xl border border-slate-200/80 bg-slate-50/60 p-5">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0A1033]">
                Orçamento e Anexo
              </h2>
              <p className="mt-0.5 text-sm text-slate-600">
                {quoteRequirementHint(quoteMode)}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="estimated-total" required={isValueRequired}>
                  Valor total estimado (R$)
                </Label>
                <Input
                  id="estimated-total"
                  type="text"
                  inputMode="decimal"
                  value={estimatedTotal}
                  onChange={(e) => setEstimatedTotal(e.target.value)}
                  placeholder="Ex.: 125,50"
                  disabled={submittingMode !== null}
                />
              </div>

              <div>
                <Label htmlFor="supplier-name">
                  Fornecedor ou loja (opcional)
                </Label>
                <Input
                  id="supplier-name"
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Ex.: Kalunga, Atacadão, Papelaria Central"
                  disabled={submittingMode !== null}
                />
              </div>
            </div>

            <div>
              <Label htmlFor="quote-file" required={isFileRequired}>
                Anexar foto ou PDF do orçamento (até 5 MB)
              </Label>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={fileInputRef}
                  id="quote-file"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleFileChange(e)}
                  disabled={submittingMode !== null || isCompressingFile}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  isLoading={isCompressingFile}
                  loadingText="Preparando imagem..."
                  disabled={submittingMode !== null}
                >
                  <FileUp className="h-5 w-5" aria-hidden="true" />
                  <span>
                    {attachedFile
                      ? "Trocar arquivo anexado"
                      : "Escolher foto ou PDF"}
                  </span>
                </Button>

                {attachedFile && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRemoveFile}
                    disabled={submittingMode !== null}
                    className="border-red-300 text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>Remover anexo</span>
                  </Button>
                )}
              </div>

              {attachedFile && (
                <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm text-emerald-950">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-bold">{attachedFile.name}</p>
                    {fileFeedback && <p>{fileFeedback}</p>}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 8. Urgencia */}
          <div className="space-y-3">
            <Label required>Qual é a urgência deste pedido?</Label>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setUrgency("NORMAL")}
                disabled={submittingMode !== null}
                aria-pressed={urgency === "NORMAL"}
                className={`min-h-14 rounded-xl border px-4 py-3 text-left transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.985] ${
                  urgency === "NORMAL"
                    ? "border-[#147E89] bg-[#EBF7F8]/60 text-[#0A1033] ring-1 ring-[#147E89]/25"
                    : "border-slate-200/80 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50/90"
                }`}
              >
                <p className="text-base font-bold">Normal (padrão)</p>
                <p className="text-sm text-slate-600">
                  Segue a fila normal de aprovação e compra.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setUrgency("URGENTE")}
                disabled={submittingMode !== null}
                aria-pressed={urgency === "URGENTE"}
                className={`min-h-14 rounded-xl border px-4 py-3 text-left transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.985] ${
                  urgency === "URGENTE"
                    ? "border-red-500 bg-red-50/60 text-red-950 ring-1 ring-red-500/20"
                    : "border-slate-200/80 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50/90"
                }`}
              >
                <p className="flex items-center gap-1.5 text-base font-bold">
                  <AlertTriangle className="h-5 w-5 text-red-700" aria-hidden="true" />
                  <span>Urgente — preciso com prioridade</span>
                </p>
                <p className="text-sm text-slate-600">
                  Fica destacado no topo das filas (exige motivo).
                </p>
              </button>
            </div>

            {urgency === "URGENTE" && (
              <div className="rounded-xl border border-red-200/85 bg-red-50/50 p-4">
                <Label htmlFor="urgency-reason" required>
                  Explique brevemente por que este pedido é urgente
                </Label>
                <Textarea
                  id="urgency-reason"
                  value={urgencyReason}
                  onChange={(e) => setUrgencyReason(e.target.value)}
                  placeholder="Ex.: O estoque acabou hoje e o item será usado na oficina de amanhã."
                  rows={3}
                  disabled={submittingMode !== null}
                  required
                />
                <p
                  className={`mt-1 text-sm font-semibold tabular-nums ${
                    urgencyReasonLength >= 10
                      ? "text-emerald-800"
                      : "text-red-800"
                  }`}
                >
                  {urgencyReasonLength} / 10 caracteres mínimos
                </p>
              </div>
            )}
          </div>

          {/* 9. Botoes de envio */}
          <div className="flex flex-wrap items-center gap-4 border-t border-slate-200/80 pt-5">
            <Button
              type="submit"
              isLoading={submittingMode === "finish"}
              loadingText="Enviando pedido..."
              disabled={submittingMode !== null || isCompressingFile}
              className="px-6 text-base"
            >
              <Send className="h-5 w-5" aria-hidden="true" />
              <span>Enviar Pedido</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={() => void submitForm("another")}
              isLoading={submittingMode === "another"}
              loadingText="Salvando..."
              disabled={submittingMode !== null || isCompressingFile}
              className="px-6 text-base"
            >
              <PlusCircle className="h-5 w-5" aria-hidden="true" />
              <span>Enviar e pedir outro item</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => navigate("/meus-pedidos")}
              disabled={submittingMode !== null}
            >
              Cancelar
            </Button>
          </div>
        </form>
      </Card>
    </PageTransition>
  );
}
