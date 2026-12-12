import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Building2,
  Check,
  Copy,
  FolderKanban,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { api, ApiError } from "../lib/api";
import { formatCurrencyBRL } from "../lib/formatters";
import {
  ROLE_LABELS,
  type AdminUser,
  type ApprovalFlowMode,
  type Category,
  type Department,
  type RequireQuoteMode,
  type Role,
} from "../types/api";
import {
  AlertBox,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  Select,
  Skeleton,
  Textarea,
} from "../components/ui/primitives";

type AdminTab = "users" | "categories" | "departments" | "settings";

const ALL_ROLES: Role[] = [
  "SOLICITANTE",
  "APROVADOR",
  "COORDENACAO",
  "FINANCEIRO",
  "COMPRADOR",
  "ADMIN",
];

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  SOLICITANTE: "Cria pedidos de compra e confirma recebimento",
  APROVADOR: "Aprova ou rejeita pedidos (fluxo de 1 etapa ou 1ª etapa)",
  COORDENACAO: "Aprova pedidos na 1ª etapa (Coordenação)",
  FINANCEIRO: "Aprova pedidos na 2ª etapa (Financeiro)",
  COMPRADOR: "Registra compras, comprovantes e entregas",
  ADMIN: "Acesso total: gerencia usuários, cadastros e configurações",
};

const REQUIRE_QUOTE_OPTIONS: { value: RequireQuoteMode; label: string; hint: string }[] = [
  {
    value: "NONE",
    label: "Opcional (não exige valor nem anexo)",
    hint: "O solicitante pode enviar o pedido mesmo sem saber o preço.",
  },
  {
    value: "VALUE_ONLY",
    label: "Exigir apenas o valor estimado (R$)",
    hint: "O solicitante precisa informar quanto custa aproximadamente.",
  },
  {
    value: "VALUE_OR_FILE",
    label: "Exigir valor estimado OU foto/PDF do orçamento",
    hint: "Basta informar o valor estimado ou anexar um orçamento.",
  },
  {
    value: "VALUE_AND_FILE",
    label: "Exigir valor estimado E foto/PDF do orçamento",
    hint: "Só permite criar pedido com valor preenchido e arquivo anexado.",
  },
];

interface TempPasswordNotice {
  title: string;
  fullName: string;
  username: string;
  temporaryPassword: string;
}

export function AdminPage() {
  const { user: currentUser, settings: sessionSettings, refreshSession, hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole("ADMIN");
  const [activeTab, setActiveTab] = useState<AdminTab>(isAdmin ? "users" : "categories");

  // Dados carregados
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Modal de senha temporária gerada (criação ou reset)
  const [tempPasswordModal, setTempPasswordModal] = useState<TempPasswordNotice | null>(null);
  const [copiedPassword, setCopiedPassword] = useState(false);

  // --- Estado da Aba Usuários ---
  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newDepartmentId, setNewDepartmentId] = useState("");
  const [newRoles, setNewRoles] = useState<Role[]>(["SOLICITANTE"]);
  const [newTempPassword, setNewTempPassword] = useState("");
  const [userFormError, setUserFormError] = useState<string | null>(null);
  const [isSavingUser, setIsSavingUser] = useState(false);

  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editDepartmentId, setEditDepartmentId] = useState("");
  const [editRoles, setEditRoles] = useState<Role[]>([]);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editUserError, setEditUserError] = useState<string | null>(null);
  const [isUpdatingUser, setIsUpdatingUser] = useState(false);

  const [resetTargetUser, setResetTargetUser] = useState<AdminUser | null>(null);
  const [resetCustomPassword, setResetCustomPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // --- Estado da Aba Categorias ---
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [catName, setCatName] = useState("");
  const [catDescription, setCatDescription] = useState("");
  const [catSortOrder, setCatSortOrder] = useState("10");
  const [catError, setCatError] = useState<string | null>(null);
  const [isSavingCategory, setIsSavingCategory] = useState(false);
  const [togglingCategoryId, setTogglingCategoryId] = useState<number | null>(null);

  // --- Estado da Aba Departamentos ---
  const [showDepartmentModal, setShowDepartmentModal] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<Department | null>(null);
  const [deptName, setDeptName] = useState("");
  const [deptError, setDeptError] = useState<string | null>(null);
  const [isSavingDepartment, setIsSavingDepartment] = useState(false);
  const [togglingDepartmentId, setTogglingDepartmentId] = useState<number | null>(null);

  // --- Estado da Aba Configurações ---
  const [orgName, setOrgName] = useState("");
  const [requireQuote, setRequireQuote] = useState<RequireQuoteMode>("NONE");
  const [approvalMode, setApprovalMode] = useState<ApprovalFlowMode>("SINGLE");
  const [enableDepartments, setEnableDepartments] = useState(false);
  const [enableStock, setEnableStock] = useState(true);
  const [autoApproveLimit, setAutoApproveLimit] = useState("0");
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setPageError(null);
    try {
      if (!isAdmin) {
        const categoriesData = await api.adminListCategories();
        setCategories(categoriesData);
        return;
      }

      const [usersData, categoriesData, departmentsData, settingsData] = await Promise.all([
        api.adminListUsers(),
        api.adminListCategories(),
        api.adminListDepartments(),
        api.adminGetSettings(),
      ]);
      setUsers(usersData);
      setCategories(categoriesData);
      setDepartments(departmentsData);

      setOrgName(settingsData.organization_name);
      setRequireQuote(settingsData.require_quote_on_create);
      setApprovalMode(settingsData.approval_flow_mode);
      setEnableDepartments(settingsData.enable_departments);
      setEnableStock(Boolean(settingsData.enable_stock));
      setAutoApproveLimit(String(settingsData.auto_approve_limit_brl ?? 0));
    } catch (err) {
      setPageError(
        err instanceof ApiError
          ? err.message
          : isAdmin
            ? "Não foi possível carregar os dados de administração."
            : "Não foi possível carregar as categorias de produto.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin && activeTab !== "categories") {
      setActiveTab("categories");
    }
  }, [isAdmin, activeTab]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Fechar modais com tecla Escape quando não houver requisição em andamento
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (isSavingUser || isUpdatingUser || isResettingPassword || isSavingCategory || isSavingDepartment) {
        return;
      }
      if (tempPasswordModal) {
        setTempPasswordModal(null);
      } else if (resetTargetUser) {
        setResetTargetUser(null);
      } else if (editingUser) {
        setEditingUser(null);
      } else if (showCreateUserModal) {
        setShowCreateUserModal(false);
      } else if (showCategoryModal) {
        setShowCategoryModal(false);
      } else if (showDepartmentModal) {
        setShowDepartmentModal(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    tempPasswordModal,
    resetTargetUser,
    editingUser,
    showCreateUserModal,
    showCategoryModal,
    showDepartmentModal,
    isSavingUser,
    isUpdatingUser,
    isResettingPassword,
    isSavingCategory,
    isSavingDepartment,
  ]);

  function toggleRoleInList(list: Role[], role: Role): Role[] {
    return list.includes(role) ? list.filter((r) => r !== role) : [...list, role];
  }

  async function handleCopyPassword(password: string) {
    try {
      await navigator.clipboard.writeText(password);
      setCopiedPassword(true);
      toast.success("Senha temporária copiada!");
      window.setTimeout(() => setCopiedPassword(false), 3000);
    } catch {
      // Fallback simples caso navegador restrinja clipboard
      const textarea = document.createElement("textarea");
      textarea.value = password;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopiedPassword(true);
      toast.success("Senha temporária copiada!");
      window.setTimeout(() => setCopiedPassword(false), 3000);
    }
  }

  // --- Ações de Usuários ---
  function openCreateUserModal() {
    setNewFullName("");
    setNewUsername("");
    setNewEmail("");
    setNewDepartmentId("");
    setNewRoles(["SOLICITANTE"]);
    setNewTempPassword("");
    setUserFormError(null);
    setShowCreateUserModal(true);
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setUserFormError(null);

    if (newFullName.trim().length < 2) {
      setUserFormError("Informe o nome completo da pessoa.");
      return;
    }
    if (newUsername.trim().length < 3) {
      setUserFormError("Informe um login curto com pelo menos 3 caracteres (ex.: joao.silva).");
      return;
    }
    if (newRoles.length === 0) {
      setUserFormError("Selecione pelo menos um papel para o usuário.");
      return;
    }
    if (newTempPassword.trim() && newTempPassword.trim().length < 6) {
      setUserFormError("Se informar uma senha temporária manual, ela deve ter pelo menos 6 caracteres.");
      return;
    }

    setIsSavingUser(true);
    try {
      const response = await api.adminCreateUser({
        full_name: newFullName.trim(),
        username: newUsername.trim().toLowerCase(),
        email: newEmail.trim() || null,
        department_id: newDepartmentId ? Number(newDepartmentId) : null,
        roles: newRoles,
        temporary_password: newTempPassword.trim() || null,
      });

      setUsers((prev) => [...prev, response.user]);
      setShowCreateUserModal(false);
      setCopiedPassword(false);
      setTempPasswordModal({
        title: "Usuário criado com sucesso!",
        fullName: response.user.full_name,
        username: response.user.username,
        temporaryPassword: response.temporary_password,
      });
      const msg = `Usuário "${response.user.full_name}" cadastrado com sucesso.`;
      setSuccessMessage(msg);
      toast.success(msg);
    } catch (err) {
      const errMsg =
        err instanceof ApiError ? err.message : "Não foi possível cadastrar o usuário.";
      setUserFormError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSavingUser(false);
    }
  }

  function openEditUserModal(target: AdminUser) {
    setEditingUser(target);
    setEditFullName(target.full_name);
    setEditEmail(target.email ?? "");
    setEditDepartmentId(target.department_id ? String(target.department_id) : "");
    setEditRoles([...target.roles]);
    setEditIsActive(target.is_active);
    setEditUserError(null);
  }

  async function handleUpdateUser(e: FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setEditUserError(null);

    if (editFullName.trim().length < 2) {
      setEditUserError("Informe o nome completo da pessoa.");
      return;
    }
    if (editRoles.length === 0) {
      setEditUserError("Selecione pelo menos um papel para o usuário.");
      return;
    }

    setIsUpdatingUser(true);
    try {
      const updated = await api.adminUpdateUser(editingUser.id, {
        full_name: editFullName.trim(),
        email: editEmail.trim() || null,
        department_id: editDepartmentId ? Number(editDepartmentId) : null,
        roles: editRoles,
        is_active: editIsActive,
      });

      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setEditingUser(null);
      const msg = `Dados de "${updated.full_name}" atualizados.`;
      setSuccessMessage(msg);
      toast.success(msg);
      if (updated.id === currentUser?.id) {
        await refreshSession();
      }
    } catch (err) {
      const errMsg =
        err instanceof ApiError ? err.message : "Não foi possível salvar as alterações.";
      setEditUserError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsUpdatingUser(false);
    }
  }

  function openResetPasswordModal(target: AdminUser) {
    setResetTargetUser(target);
    setResetCustomPassword("");
    setResetError(null);
  }

  async function handleConfirmResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!resetTargetUser) return;
    setResetError(null);

    if (resetCustomPassword.trim() && resetCustomPassword.trim().length < 6) {
      setResetError("Se digitar uma senha manual, ela precisa ter pelo menos 6 caracteres.");
      return;
    }

    setIsResettingPassword(true);
    try {
      const result = await api.adminResetUserPassword(
        resetTargetUser.id,
        resetCustomPassword.trim() || undefined,
      );
      setUsers((prev) =>
        prev.map((u) =>
          u.id === result.user_id ? { ...u, must_change_password: true } : u,
        ),
      );
      setResetTargetUser(null);
      setCopiedPassword(false);
      setTempPasswordModal({
        title: "Senha redefinida com sucesso!",
        fullName: result.full_name,
        username: result.username,
        temporaryPassword: result.temporary_password,
      });
      const msg = `Nova senha temporária gerada para "${result.full_name}".`;
      setSuccessMessage(msg);
      toast.success(msg);
    } catch (err) {
      const errMsg =
        err instanceof ApiError ? err.message : "Não foi possível redefinir a senha.";
      setResetError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsResettingPassword(false);
    }
  }

  // --- Ações de Categorias ---
  function openCreateCategoryModal() {
    setEditingCategory(null);
    setCatName("");
    setCatDescription("");
    const nextOrder =
      categories.length > 0
        ? Math.max(...categories.map((c) => c.sort_order)) + 10
        : 10;
    setCatSortOrder(String(nextOrder));
    setCatError(null);
    setShowCategoryModal(true);
  }

  function openEditCategoryModal(cat: Category) {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatDescription(cat.description ?? "");
    setCatSortOrder(String(cat.sort_order));
    setCatError(null);
    setShowCategoryModal(true);
  }

  async function handleSaveCategory(e: FormEvent) {
    e.preventDefault();
    setCatError(null);

    if (catName.trim().length < 2) {
      setCatError("Informe o nome da categoria (mínimo 2 caracteres).");
      return;
    }

    const parsedOrder = Number.parseInt(catSortOrder, 10);
    const sortOrder = Number.isNaN(parsedOrder) ? 0 : parsedOrder;

    setIsSavingCategory(true);
    try {
      if (editingCategory) {
        const updated = await api.adminUpdateCategory(editingCategory.id, {
          name: catName.trim(),
          description: catDescription.trim() || null,
          sort_order: sortOrder,
        });
        setCategories((prev) =>
          prev
            .map((c) => (c.id === updated.id ? updated : c))
            .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
        );
        const msg = `Categoria "${updated.name}" atualizada.`;
        setSuccessMessage(msg);
        toast.success(msg);
      } else {
        const created = await api.adminCreateCategory({
          name: catName.trim(),
          description: catDescription.trim() || null,
          sort_order: sortOrder,
        });
        setCategories((prev) =>
          [...prev, created].sort(
            (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name),
          ),
        );
        const msg = `Categoria "${created.name}" criada com sucesso.`;
        setSuccessMessage(msg);
        toast.success(msg);
      }
      setShowCategoryModal(false);
    } catch (err) {
      const errMsg =
        err instanceof ApiError ? err.message : "Não foi possível salvar a categoria.";
      setCatError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSavingCategory(false);
    }
  }

  async function handleToggleCategory(cat: Category) {
    setTogglingCategoryId(cat.id);
    setPageError(null);
    try {
      const updated = await api.adminUpdateCategory(cat.id, {
        is_active: !cat.is_active,
      });
      setCategories((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      const msg = updated.is_active
        ? `Categoria "${updated.name}" ativada.`
        : `Categoria "${updated.name}" desativada.`;
      setSuccessMessage(msg);
      toast.success(msg);
    } catch (err) {
      const errMsg =
        err instanceof ApiError ? err.message : "Erro ao alterar situação da categoria.";
      setPageError(errMsg);
      toast.error(errMsg);
    } finally {
      setTogglingCategoryId(null);
    }
  }

  // --- Ações de Departamentos ---
  function openCreateDepartmentModal() {
    setEditingDepartment(null);
    setDeptName("");
    setDeptError(null);
    setShowDepartmentModal(true);
  }

  function openEditDepartmentModal(dept: Department) {
    setEditingDepartment(dept);
    setDeptName(dept.name);
    setDeptError(null);
    setShowDepartmentModal(true);
  }

  async function handleSaveDepartment(e: FormEvent) {
    e.preventDefault();
    setDeptError(null);

    if (deptName.trim().length < 2) {
      setDeptError("Informe o nome do departamento (mínimo 2 caracteres).");
      return;
    }

    setIsSavingDepartment(true);
    try {
      if (editingDepartment) {
        const updated = await api.adminUpdateDepartment(editingDepartment.id, {
          name: deptName.trim(),
        });
        setDepartments((prev) =>
          prev
            .map((d) => (d.id === updated.id ? updated : d))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
        const msg = `Departamento "${updated.name}" atualizado.`;
        setSuccessMessage(msg);
        toast.success(msg);
      } else {
        const created = await api.adminCreateDepartment({
          name: deptName.trim(),
        });
        setDepartments((prev) =>
          [...prev, created].sort((a, b) => a.name.localeCompare(b.name)),
        );
        const msg = `Departamento "${created.name}" criado com sucesso.`;
        setSuccessMessage(msg);
        toast.success(msg);
      }
      setShowDepartmentModal(false);
    } catch (err) {
      const errMsg =
        err instanceof ApiError ? err.message : "Não foi possível salvar o departamento.";
      setDeptError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSavingDepartment(false);
    }
  }

  async function handleToggleDepartment(dept: Department) {
    setTogglingDepartmentId(dept.id);
    setPageError(null);
    try {
      const updated = await api.adminUpdateDepartment(dept.id, {
        is_active: !dept.is_active,
      });
      setDepartments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      const msg = updated.is_active
        ? `Departamento "${updated.name}" ativado.`
        : `Departamento "${updated.name}" desativado.`;
      setSuccessMessage(msg);
      toast.success(msg);
    } catch (err) {
      const errMsg =
        err instanceof ApiError ? err.message : "Erro ao alterar situação do departamento.";
      setPageError(errMsg);
      toast.error(errMsg);
    } finally {
      setTogglingDepartmentId(null);
    }
  }

  // --- Ações de Configurações ---
  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSettingsError(null);
    setSuccessMessage(null);

    if (orgName.trim().length < 2) {
      setSettingsError("Informe o nome da associação (mínimo 2 caracteres).");
      return;
    }

    const normalizedLimit = Number(autoApproveLimit.replace(",", "."));
    if (Number.isNaN(normalizedLimit) || normalizedLimit < 0) {
      setSettingsError("O limite de aprovação automática deve ser 0 ou um valor positivo.");
      return;
    }

    setIsSavingSettings(true);
    try {
      const updated = await api.adminUpdateSettings({
        organization_name: orgName.trim(),
        require_quote_on_create: requireQuote,
        approval_flow_mode: approvalMode,
        enable_departments: enableDepartments,
        enable_stock: enableStock,
        auto_approve_limit_brl: normalizedLimit,
      });
      setOrgName(updated.organization_name);
      setRequireQuote(updated.require_quote_on_create);
      setApprovalMode(updated.approval_flow_mode);
      setEnableDepartments(updated.enable_departments);
      setEnableStock(Boolean(updated.enable_stock));
      setAutoApproveLimit(String(updated.auto_approve_limit_brl ?? 0));

      await refreshSession();
      const msg =
        "Configurações da associação salvas e aplicadas imediatamente em todo o sistema.";
      setSuccessMessage(msg);
      toast.success(msg);
    } catch (err) {
      const errMsg =
        err instanceof ApiError
          ? err.message
          : "Não foi possível salvar as configurações.";
      setSettingsError(errMsg);
      toast.error(errMsg);
    } finally {
      setIsSavingSettings(false);
    }
  }

  const allTabs: { id: AdminTab; label: string; count?: number; icon: typeof Users }[] = [
    { id: "users", label: "Usuários e Senhas", count: users.length, icon: Users },
    { id: "categories", label: "Categorias", count: categories.length, icon: FolderKanban },
    { id: "departments", label: "Departamentos", count: departments.length, icon: Building2 },
    { id: "settings", label: "Configurações da Associação", icon: Settings },
  ];
  const tabs = isAdmin
    ? allTabs
    : allTabs.filter((tab) => tab.id === "categories");

  const activeDepartments = departments.filter((d) => d.is_active);
  const departmentsEnabledInSystem = sessionSettings?.enable_departments ?? enableDepartments;

  return (
    <div className="space-y-6 vianney-fade-up">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0A1033]">
            {isAdmin ? "Administração do Sistema" : "Gerenciar Categorias de Produto"}
          </h1>
          <p className="mt-1 text-base text-slate-600">
            {isAdmin
              ? "Cadastre pessoas, redefina senhas, organize categorias e ajuste as regras de compra da associação."
              : "Crie, edite, ordene ou desative categorias exibidas nos pedidos de compra e no estoque."}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void loadAll()}
          isLoading={isLoading}
          loadingText="Atualizando..."
        >
          <RefreshCw className="h-5 w-5" aria-hidden="true" />
          <span>Atualizar lista</span>
        </Button>
      </div>

      {pageError && (
        <AlertBox tone="error" title="Atenção">
          {pageError}
        </AlertBox>
      )}

      {successMessage && (
        <AlertBox tone="success" title="Tudo certo">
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

      {/* Abas internas grandes e claras (exibidas para ADMIN) */}
      {isAdmin && (
        <div
          role="tablist"
          aria-label="Seções de administração"
          className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSuccessMessage(null);
                }}
                className={`flex min-h-14 items-center justify-between gap-3 rounded-xl border-2 px-4 py-3 text-left text-base font-bold transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89] ${
                  isActive
                    ? "border-[#147E89] bg-[#EBF7F8] text-[#0A1033] shadow-sm"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-5 w-5 shrink-0 ${isActive ? "text-[#147E89]" : "text-slate-500"}`}
                    aria-hidden="true"
                  />
                  <span>{tab.label}</span>
                </span>
                {typeof tab.count === "number" && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${
                      isActive
                        ? "bg-[#147E89] text-white"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {isLoading ? (
        <Card className="space-y-3" aria-label="Carregando dados administrativos">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </Card>
      ) : (
        <>
          {/* ABA 1: USUÁRIOS E SENHAS */}
          {activeTab === "users" && (
            <Card className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#0A1033]">Usuários e Senhas</h2>
                  <p className="mt-0.5 text-base text-slate-600">
                    Gerencie quem acessa o sistema, os papéis de cada pessoa e redefina senhas esquecidas na hora.
                  </p>
                </div>
                <Button type="button" onClick={openCreateUserModal}>
                  <Plus className="h-5 w-5" aria-hidden="true" />
                  <span>+ Novo Usuário</span>
                </Button>
              </div>

              {users.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-6 w-6" aria-hidden="true" />}
                  title="Nenhum usuário cadastrado"
                  description="Cadastre os colaboradores da associação para que possam criar e aprovar pedidos."
                  action={
                    <Button type="button" onClick={openCreateUserModal}>
                      <Plus className="h-5 w-5" aria-hidden="true" />
                      <span>+ Novo Usuário</span>
                    </Button>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-base">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-bold uppercase tracking-wide text-[#0A1033]/75">
                        <th className="px-4 py-3">Nome</th>
                        <th className="px-4 py-3">Login</th>
                        <th className="px-4 py-3">Setor</th>
                        <th className="px-4 py-3">Papéis</th>
                        <th className="px-4 py-3">Situação</th>
                        <th className="px-4 py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {users.map((u) => (
                        <tr
                          key={u.id}
                          className={
                            u.is_active
                              ? "bg-white transition-colors duration-150 hover:bg-slate-50/80"
                              : "bg-slate-50/70 text-slate-500"
                          }
                        >
                          <td className="px-4 py-3.5 align-top">
                            <p className="font-bold text-[#0A1033]">
                              {u.full_name}
                              {u.id === currentUser?.id && (
                                <span className="ml-2 text-sm font-semibold text-[#147E89]">
                                  (Você)
                                </span>
                              )}
                            </p>
                            {u.email && (
                              <p className="text-sm text-slate-500">{u.email}</p>
                            )}
                            {u.must_change_password && (
                              <p className="mt-1 text-sm font-semibold text-amber-800">
                                Aguardando troca de senha no próximo acesso
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3.5 align-top font-mono text-base text-slate-800">
                            {u.username}
                          </td>
                          <td className="px-4 py-3.5 align-top text-slate-700">
                            {u.department_name ?? <span className="text-slate-400">—</span>}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-wrap gap-1.5">
                              {u.roles.map((role) => (
                                <Badge
                                  key={role}
                                  tone={role === "ADMIN" ? "teal" : "neutral"}
                                >
                                  {ROLE_LABELS[role] ?? role}
                                </Badge>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <Badge tone={u.is_active ? "green" : "red"}>
                              {u.is_active ? "Ativo" : "Inativo"}
                            </Badge>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => openEditUserModal(u)}
                                className="px-3.5 py-2 text-sm"
                              >
                                <Pencil className="h-4 w-4" aria-hidden="true" />
                                <span>Editar</span>
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => openResetPasswordModal(u)}
                                className="px-3.5 py-2 text-sm"
                              >
                                <KeyRound className="h-4 w-4" aria-hidden="true" />
                                <span>Redefinir Senha</span>
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {/* ABA 2: CATEGORIAS */}
          {activeTab === "categories" && (
            <Card className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#0A1033]">Categorias de Produto</h2>
                  <p className="mt-0.5 text-base text-slate-600">
                    Organize os tipos de compra disponíveis no formulário de novo pedido. Categorias desativadas preservam o histórico antigo.
                  </p>
                </div>
                <Button type="button" onClick={openCreateCategoryModal}>
                  <Plus className="h-5 w-5" aria-hidden="true" />
                  <span>+ Nova Categoria</span>
                </Button>
              </div>

              {categories.length === 0 ? (
                <EmptyState
                  icon={<FolderKanban className="h-6 w-6" aria-hidden="true" />}
                  title="Nenhuma categoria cadastrada"
                  description="Crie categorias como Alimentação, Limpeza ou Escritório para organizar os pedidos."
                  action={
                    <Button type="button" onClick={openCreateCategoryModal}>
                      <Plus className="h-5 w-5" aria-hidden="true" />
                      <span>+ Nova Categoria</span>
                    </Button>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-base">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-bold uppercase tracking-wide text-[#0A1033]/75">
                        <th className="px-4 py-3">Ordem</th>
                        <th className="px-4 py-3">Nome e Descrição</th>
                        <th className="px-4 py-3">Situação</th>
                        <th className="px-4 py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {categories.map((cat) => (
                        <tr
                          key={cat.id}
                          className={
                            cat.is_active
                              ? "bg-white transition-colors duration-150 hover:bg-slate-50/80"
                              : "bg-slate-50/70 text-slate-500"
                          }
                        >
                          <td className="px-4 py-3.5 font-mono font-semibold text-slate-700 tabular-nums">
                            {cat.sort_order}
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-bold text-[#0A1033]">{cat.name}</p>
                            {cat.description && (
                              <p className="text-sm text-slate-600">{cat.description}</p>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <Badge tone={cat.is_active ? "green" : "neutral"}>
                              {cat.is_active ? "Ativa" : "Inativa"}
                            </Badge>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => openEditCategoryModal(cat)}
                                className="px-3.5 py-2 text-sm"
                              >
                                <Pencil className="h-4 w-4" aria-hidden="true" />
                                <span>Editar</span>
                              </Button>
                              <Button
                                type="button"
                                variant={cat.is_active ? "danger" : "primary"}
                                isLoading={togglingCategoryId === cat.id}
                                loadingText="Salvando..."
                                onClick={() => void handleToggleCategory(cat)}
                                className="px-3.5 py-2 text-sm"
                              >
                                {cat.is_active ? "Desativar" : "Ativar"}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {/* ABA 3: DEPARTAMENTOS */}
          {activeTab === "departments" && (
            <Card className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#0A1033]">Departamentos / Setores</h2>
                  <p className="mt-0.5 text-base text-slate-600">
                    Cadastre os setores da associação (ex.: Secretaria, Cozinha, Pedagógico) para organizar pedidos e relatórios.
                  </p>
                </div>
                <Button type="button" onClick={openCreateDepartmentModal}>
                  <Plus className="h-5 w-5" aria-hidden="true" />
                  <span>+ Novo Departamento</span>
                </Button>
              </div>

              {!departmentsEnabledInSystem && (
                <AlertBox tone="info" title="Departamentos ocultos nos pedidos">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span>
                      Departamentos estão ocultos nos pedidos. Você pode ativá-los na aba Configurações.
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setActiveTab("settings")}
                      className="px-3.5 py-2 text-sm"
                    >
                      Ir para Configurações
                    </Button>
                  </div>
                </AlertBox>
              )}

              {departments.length === 0 ? (
                <EmptyState
                  icon={<Building2 className="h-6 w-6" aria-hidden="true" />}
                  title="Nenhum departamento cadastrado"
                  description="Adicione setores como Secretaria, Cozinha ou Pedagógico para filtrar pedidos e relatórios."
                  action={
                    <Button type="button" onClick={openCreateDepartmentModal}>
                      <Plus className="h-5 w-5" aria-hidden="true" />
                      <span>+ Novo Departamento</span>
                    </Button>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-base">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-bold uppercase tracking-wide text-[#0A1033]/75">
                        <th className="px-4 py-3">Nome do Departamento</th>
                        <th className="px-4 py-3">Situação</th>
                        <th className="px-4 py-3 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {departments.map((dept) => (
                        <tr
                          key={dept.id}
                          className={
                            dept.is_active
                              ? "bg-white transition-colors duration-150 hover:bg-slate-50/80"
                              : "bg-slate-50/70 text-slate-500"
                          }
                        >
                          <td className="px-4 py-3.5 font-bold text-[#0A1033]">
                            {dept.name}
                          </td>
                          <td className="px-4 py-3.5">
                            <Badge tone={dept.is_active ? "green" : "neutral"}>
                              {dept.is_active ? "Ativo" : "Inativo"}
                            </Badge>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => openEditDepartmentModal(dept)}
                                className="px-3.5 py-2 text-sm"
                              >
                                <Pencil className="h-4 w-4" aria-hidden="true" />
                                <span>Editar</span>
                              </Button>
                              <Button
                                type="button"
                                variant={dept.is_active ? "danger" : "primary"}
                                isLoading={togglingDepartmentId === dept.id}
                                loadingText="Salvando..."
                                onClick={() => void handleToggleDepartment(dept)}
                                className="px-3.5 py-2 text-sm"
                              >
                                {dept.is_active ? "Desativar" : "Ativar"}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {/* ABA 4: CONFIGURAÇÕES DA ASSOCIAÇÃO */}
          {activeTab === "settings" && (
            <Card className="space-y-6">
              <div className="border-b border-slate-200 pb-4">
                <h2 className="font-display text-xl font-bold text-[#0A1033]">Configurações da Associação</h2>
                <p className="mt-0.5 text-base text-slate-600">
                  Adapte o funcionamento do sistema à rotina da associação. As mudanças passam a valer na hora.
                </p>
              </div>

              {settingsError && (
                <AlertBox tone="error" title="Não foi possível salvar">
                  {settingsError}
                </AlertBox>
              )}

              <form onSubmit={handleSaveSettings} className="max-w-3xl space-y-6">
                <div>
                  <Label htmlFor="cfg-org-name" required>
                    Nome da Associação
                  </Label>
                  <Input
                    id="cfg-org-name"
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Ex.: Associação Beneficente Vianney"
                    required
                  />
                  <p className="mt-1 text-sm text-slate-600">
                    Aparece na tela de login, no topo do sistema e nos cabeçalhos.
                  </p>
                </div>

                <div>
                  <Label htmlFor="cfg-require-quote" required>
                    Exigência de orçamento ao criar pedido
                  </Label>
                  <Select
                    id="cfg-require-quote"
                    value={requireQuote}
                    onChange={(e) => setRequireQuote(e.target.value as RequireQuoteMode)}
                  >
                    {REQUIRE_QUOTE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                  <p className="mt-1 text-sm text-slate-600">
                    {REQUIRE_QUOTE_OPTIONS.find((o) => o.value === requireQuote)?.hint}
                  </p>
                </div>

                <div>
                  <Label htmlFor="cfg-approval-mode" required>
                    Fluxo de aprovação de pedidos
                  </Label>
                  <Select
                    id="cfg-approval-mode"
                    value={approvalMode}
                    onChange={(e) => setApprovalMode(e.target.value as ApprovalFlowMode)}
                  >
                    <option value="SINGLE">
                      1 Etapa Única (Aprovador ou Coordenação aprova direto para Compras)
                    </option>
                    <option value="TWO_STEP_COORD_FIN">
                      2 Etapas: Coordenação -&gt; Financeiro (dupla validação antes da compra)
                    </option>
                  </Select>
                  <p className="mt-1 text-sm text-slate-600">
                    {approvalMode === "SINGLE"
                      ? "Mais simples: basta uma aprovação para o pedido ir para a fila de Compras."
                      : "Mais controle: primeiro a Coordenação aprova e depois o Financeiro libera a compra."}
                  </p>
                </div>

                <div className="rounded-xl border-2 border-slate-200 bg-slate-50 p-4">
                  <label className="flex cursor-pointer items-start gap-3.5">
                    <input
                      type="checkbox"
                      checked={enableDepartments}
                      onChange={(e) => setEnableDepartments(e.target.checked)}
                      className="mt-1 h-6 w-6 shrink-0 rounded border-slate-400 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      <span className="block text-base font-bold text-slate-900">
                        Exibir campo de Setor / Departamento nos pedidos e relatórios
                      </span>
                      <span className="mt-0.5 block text-sm text-slate-600">
                        Quando desmarcado, o formulário de novo pedido fica mais curto e simples.
                      </span>
                    </span>
                  </label>
                </div>

                <div className="rounded-xl border-2 border-slate-200 bg-slate-50 p-4">
                  <label className="flex cursor-pointer items-start gap-3.5">
                    <input
                      type="checkbox"
                      checked={enableStock}
                      onChange={(e) => setEnableStock(e.target.checked)}
                      className="mt-1 h-6 w-6 shrink-0 rounded border-slate-400 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      <span className="block text-base font-bold text-slate-900">
                        Ativar Controle de Estoque com Validade
                      </span>
                      <span className="mt-0.5 block text-sm text-slate-600">
                        Exibe a aba Estoque para controlar lotes, datas de validade, alertas de estoque mínimo e baixa automática FEFO.
                      </span>
                    </span>
                  </label>
                </div>

                <div>
                  <Label htmlFor="cfg-auto-approve">
                    Limite de aprovação automática em reais (R$)
                  </Label>
                  <Input
                    id="cfg-auto-approve"
                    type="number"
                    min="0"
                    step="0.01"
                    value={autoApproveLimit}
                    onChange={(e) => setAutoApproveLimit(e.target.value)}
                    placeholder="0"
                  />
                  <p className="mt-1 text-sm text-slate-600">
                    Deixe <strong>0</strong> para desativar (todos os pedidos passam por aprovação).
                    {Number(autoApproveLimit) > 0 && (
                      <>
                        {" "}
                        Atualmente: pedidos com valor estimado até{" "}
                        <strong>{formatCurrencyBRL(Number(autoApproveLimit))}</strong> serão
                        aprovados automaticamente.
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button
                    type="submit"
                    isLoading={isSavingSettings}
                    loadingText="Salvando configurações..."
                  >
                    <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    <span>Salvar Configurações</span>
                  </Button>
                </div>
              </form>
            </Card>
          )}
        </>
      )}

      {/* MODAL: NOVO USUÁRIO */}
      {showCreateUserModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-new-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1033]/55 p-4 backdrop-blur-[2px] vianney-backdrop-in"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 vianney-shadow-modal vianney-modal-in">
            <div className="mb-5 flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h2 id="modal-new-user-title" className="font-display text-xl font-bold text-[#0A1033]">
                Cadastrar Novo Usuário
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateUserModal(false)}
                disabled={isSavingUser}
                aria-label="Fechar janela"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            {userFormError && (
              <div className="mb-4">
                <AlertBox tone="error">{userFormError}</AlertBox>
              </div>
            )}

            <form onSubmit={handleCreateUser} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="new-user-fullname" required>
                    Nome completo
                  </Label>
                  <Input
                    id="new-user-fullname"
                    type="text"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Ex.: João da Silva"
                    required
                  />
                </div>

                <div>
                  <Label htmlFor="new-user-username" required>
                    Login curto
                  </Label>
                  <Input
                    id="new-user-username"
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="Ex.: joao.silva"
                    autoComplete="off"
                    required
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="new-user-email">E-mail (opcional)</Label>
                  <Input
                    id="new-user-email"
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="joao@associacao.org.br"
                  />
                </div>

                <div>
                  <Label htmlFor="new-user-dept">Setor / Departamento (opcional)</Label>
                  <Select
                    id="new-user-dept"
                    value={newDepartmentId}
                    onChange={(e) => setNewDepartmentId(e.target.value)}
                  >
                    <option value="">Sem setor definido</option>
                    {activeDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div>
                <Label required>Papéis no sistema</Label>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {ALL_ROLES.map((role) => {
                    const checked = newRoles.includes(role);
                    return (
                      <label
                        key={role}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 transition-colors ${
                          checked
                            ? "border-teal-700 bg-teal-50"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setNewRoles((prev) => toggleRoleInList(prev, role))}
                          className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-400 text-teal-700 focus:ring-teal-600"
                        />
                        <span>
                          <span className="block text-base font-bold text-slate-900">
                            {ROLE_LABELS[role]}
                          </span>
                          <span className="block text-sm text-slate-600">
                            {ROLE_DESCRIPTIONS[role]}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <Label htmlFor="new-user-temp-pass">
                  Senha temporária (opcional)
                </Label>
                <Input
                  id="new-user-temp-pass"
                  type="text"
                  value={newTempPassword}
                  onChange={(e) => setNewTempPassword(e.target.value)}
                  placeholder="Deixe em branco para gerar automaticamente"
                  autoComplete="off"
                />
                <p className="mt-1 text-sm text-slate-600">
                  No primeiro acesso, o sistema pedirá para a pessoa escolher a própria senha.
                </p>
              </div>

              <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateUserModal(false)}
                  disabled={isSavingUser}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  isLoading={isSavingUser}
                  loadingText="Cadastrando..."
                >
                  Cadastrar Usuário
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDITAR USUÁRIO */}
      {editingUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-edit-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1033]/55 p-4 backdrop-blur-[2px] vianney-backdrop-in"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 vianney-shadow-modal vianney-modal-in">
            <div className="mb-5 flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 id="modal-edit-user-title" className="font-display text-xl font-bold text-[#0A1033]">
                  Editar Usuário
                </h2>
                <p className="text-sm text-slate-600">
                  Login: <span className="font-mono font-semibold">{editingUser.username}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                disabled={isUpdatingUser}
                aria-label="Fechar janela"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            {editUserError && (
              <div className="mb-4">
                <AlertBox tone="error">{editUserError}</AlertBox>
              </div>
            )}

            <form onSubmit={handleUpdateUser} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="edit-user-fullname" required>
                    Nome completo
                  </Label>
                  <Input
                    id="edit-user-fullname"
                    type="text"
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <Label htmlFor="edit-user-email">E-mail (opcional)</Label>
                  <Input
                    id="edit-user-email"
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="nome@associacao.org.br"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="edit-user-dept">Setor / Departamento</Label>
                <Select
                  id="edit-user-dept"
                  value={editDepartmentId}
                  onChange={(e) => setEditDepartmentId(e.target.value)}
                >
                  <option value="">Sem setor definido</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                      {!d.is_active ? " (Inativo)" : ""}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <Label required>Papéis no sistema</Label>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {ALL_ROLES.map((role) => {
                    const checked = editRoles.includes(role);
                    return (
                      <label
                        key={role}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 transition-colors ${
                          checked
                            ? "border-teal-700 bg-teal-50"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setEditRoles((prev) => toggleRoleInList(prev, role))}
                          className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-400 text-teal-700 focus:ring-teal-600"
                        />
                        <span>
                          <span className="block text-base font-bold text-slate-900">
                            {ROLE_LABELS[role]}
                          </span>
                          <span className="block text-sm text-slate-600">
                            {ROLE_DESCRIPTIONS[role]}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border-2 border-slate-200 bg-slate-50 p-4">
                <label className="flex cursor-pointer items-start gap-3.5">
                  <input
                    type="checkbox"
                    checked={editIsActive}
                    disabled={editingUser.id === currentUser?.id}
                    onChange={(e) => setEditIsActive(e.target.checked)}
                    className="mt-1 h-6 w-6 shrink-0 rounded border-slate-400 text-teal-700 focus:ring-teal-600 disabled:opacity-50"
                  />
                  <span>
                    <span className="block text-base font-bold text-slate-900">
                      Usuário ativo (pode entrar no sistema)
                    </span>
                    <span className="block text-sm text-slate-600">
                      {editingUser.id === currentUser?.id
                        ? "Você não pode desativar sua própria conta enquanto estiver conectado."
                        : "Desmarque para bloquear o acesso desta pessoa sem apagar o histórico de pedidos dela."}
                    </span>
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingUser(null)}
                  disabled={isUpdatingUser}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  isLoading={isUpdatingUser}
                  loadingText="Salvando..."
                >
                  Salvar Alterações
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRMAR REDEFINIÇÃO DE SENHA */}
      {resetTargetUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reset-pass-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1033]/55 p-4 backdrop-blur-[2px] vianney-backdrop-in"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 vianney-shadow-modal vianney-modal-in">
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h2 id="modal-reset-pass-title" className="font-display text-xl font-bold text-[#0A1033]">
                Redefinir Senha
              </h2>
              <button
                type="button"
                onClick={() => setResetTargetUser(null)}
                disabled={isResettingPassword}
                aria-label="Fechar janela"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            {resetError && (
              <div className="mb-4">
                <AlertBox tone="error">{resetError}</AlertBox>
              </div>
            )}

            <form onSubmit={handleConfirmResetPassword} className="space-y-4">
              <p className="text-base text-slate-700">
                Você está prestes a criar uma nova senha temporária para{" "}
                <strong className="text-slate-900">{resetTargetUser.full_name}</strong> (login:{" "}
                <span className="font-mono font-semibold">{resetTargetUser.username}</span>).
                Qualquer sessão aberta dessa pessoa será encerrada.
              </p>

              <div>
                <Label htmlFor="reset-temp-password">
                  Nova senha temporária (opcional)
                </Label>
                <Input
                  id="reset-temp-password"
                  type="text"
                  value={resetCustomPassword}
                  onChange={(e) => setResetCustomPassword(e.target.value)}
                  placeholder="Deixe em branco para gerar automaticamente"
                  autoComplete="off"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setResetTargetUser(null)}
                  disabled={isResettingPassword}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isResettingPassword}
                  loadingText="Gerando senha..."
                >
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                  <span>Gerar Nova Senha</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DESTACADO: SENHA TEMPORÁRIA GERADA */}
      {tempPasswordModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-temp-pass-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1033]/60 p-4 backdrop-blur-[2px] vianney-backdrop-in"
        >
          <div className="w-full max-w-lg rounded-2xl border-2 border-emerald-500 bg-white p-6 vianney-shadow-modal vianney-modal-in">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <Badge tone="green">Senha Temporária Pronta</Badge>
                <h2
                  id="modal-temp-pass-title"
                  className="mt-2 font-display text-xl font-bold text-[#0A1033]"
                >
                  {tempPasswordModal.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setTempPasswordModal(null)}
                aria-label="Fechar janela"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-base text-amber-950">
                <p className="font-semibold">
                  Pessoa: <span className="font-bold">{tempPasswordModal.fullName}</span>
                </p>
                <p className="mt-1">
                  Login:{" "}
                  <span className="font-mono font-bold">{tempPasswordModal.username}</span>
                </p>
                <div className="mt-3 rounded-lg border-2 border-emerald-400 bg-white px-4 py-3 text-center">
                  <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                    Senha temporária
                  </p>
                  <p className="mt-1 select-all font-mono text-2xl font-extrabold tracking-wider text-emerald-900">
                    {tempPasswordModal.temporaryPassword}
                  </p>
                </div>
              </div>

              <p className="text-base font-medium text-slate-700">
                Passe esta senha para a pessoa. No primeiro acesso ela escolherá a própria senha.
              </p>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => void handleCopyPassword(tempPasswordModal.temporaryPassword)}
                >
                  {copiedPassword ? (
                    <>
                      <Check className="h-5 w-5" aria-hidden="true" />
                      <span>Senha copiada!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-5 w-5" aria-hidden="true" />
                      <span>Copiar senha</span>
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTempPasswordModal(null)}
                >
                  Fechar
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CATEGORIA (CRIAR / EDITAR) */}
      {showCategoryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-category-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1033]/55 p-4 backdrop-blur-[2px] vianney-backdrop-in"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 vianney-shadow-modal vianney-modal-in">
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h2 id="modal-category-title" className="font-display text-xl font-bold text-[#0A1033]">
                {editingCategory ? "Editar Categoria" : "Nova Categoria"}
              </h2>
              <button
                type="button"
                onClick={() => setShowCategoryModal(false)}
                disabled={isSavingCategory}
                aria-label="Fechar janela"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            {catError && (
              <div className="mb-4">
                <AlertBox tone="error">{catError}</AlertBox>
              </div>
            )}

            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div>
                <Label htmlFor="cat-name" required>
                  Nome da categoria
                </Label>
                <Input
                  id="cat-name"
                  type="text"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Ex.: Material de Limpeza"
                  required
                />
              </div>

              <div>
                <Label htmlFor="cat-desc">Descrição (opcional)</Label>
                <Textarea
                  id="cat-desc"
                  rows={2}
                  value={catDescription}
                  onChange={(e) => setCatDescription(e.target.value)}
                  placeholder="Ex.: Detergente, água sanitária, sacos de lixo..."
                />
              </div>

              <div>
                <Label htmlFor="cat-order">Ordem de exibição</Label>
                <Input
                  id="cat-order"
                  type="number"
                  value={catSortOrder}
                  onChange={(e) => setCatSortOrder(e.target.value)}
                />
                <p className="mt-1 text-sm text-slate-600">
                  Números menores aparecem primeiro na lista do formulário.
                </p>
              </div>

              <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCategoryModal(false)}
                  disabled={isSavingCategory}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  isLoading={isSavingCategory}
                  loadingText="Salvando..."
                >
                  {editingCategory ? "Salvar Categoria" : "Criar Categoria"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DEPARTAMENTO (CRIAR / EDITAR) */}
      {showDepartmentModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-dept-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1033]/55 p-4 backdrop-blur-[2px] vianney-backdrop-in"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 vianney-shadow-modal vianney-modal-in">
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <h2 id="modal-dept-title" className="font-display text-xl font-bold text-[#0A1033]">
                {editingDepartment ? "Editar Departamento" : "Novo Departamento"}
              </h2>
              <button
                type="button"
                onClick={() => setShowDepartmentModal(false)}
                disabled={isSavingDepartment}
                aria-label="Fechar janela"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            {deptError && (
              <div className="mb-4">
                <AlertBox tone="error">{deptError}</AlertBox>
              </div>
            )}

            <form onSubmit={handleSaveDepartment} className="space-y-4">
              <div>
                <Label htmlFor="dept-name" required>
                  Nome do departamento / setor
                </Label>
                <Input
                  id="dept-name"
                  type="text"
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  placeholder="Ex.: Cozinha / Refeitório"
                  required
                />
              </div>

              <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowDepartmentModal(false)}
                  disabled={isSavingDepartment}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  isLoading={isSavingDepartment}
                  loadingText="Salvando..."
                >
                  {editingDepartment ? "Salvar Departamento" : "Criar Departamento"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
