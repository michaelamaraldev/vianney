import type {
  AdminCategoryCreatePayload,
  AdminCategoryUpdatePayload,
  AdminDepartmentCreatePayload,
  AdminDepartmentUpdatePayload,
  AdminPasswordResetResponse,
  AdminSystemSettings,
  AdminUser,
  AdminUserCreatePayload,
  AdminUserCreateResponse,
  AdminUserUpdatePayload,
  CatalogItem,
  CatalogItemCreatePayload,
  CatalogItemDetail,
  CatalogItemUpdatePayload,
  Category,
  CleanupInactiveRequestsResponse,
  DeleteRequestResponse,
  Department,
  PurchaseRequestCreate,
  PurchaseRequestDetail,
  PurchaseRequestListResponse,
  PurchaseRequestUpdate,
  RequestQuote,
  RequestScope,
  RequestStatus,
  SessionInfo,
  StockAdjustPayload,
  StockEntryCreatePayload,
  StockExpiryLossPayload,
  StockLot,
  StockMovementListResponse,
  StockMovementType,
  StockSummary,
  StockWithdrawPayload,
  StockWithdrawResponse,
  SystemSettingsUpdatePayload,
  Urgency,
} from "../types/api";

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export interface ListRequestsParams {
  scope?: RequestScope;
  status?: RequestStatus | "";
  exclude_inactive?: boolean;
  category_id?: number | string | "";
  department_id?: number | string | "";
  urgency?: Urgency | "";
  date_from?: string;
  date_to?: string;
  q?: string;
  page?: number;
  page_size?: number;
}

export interface MarkPurchasedPayload {
  paid_total_brl?: number | null;
  supplier_name?: string | null;
  notes?: string | null;
}

export interface ListStockItemsParams {
  category_id?: number | string | "";
  q?: string;
  only_alerts?: boolean;
  include_inactive?: boolean;
}

export interface ListStockMovementsParams {
  catalog_item_id?: number | string | "";
  movement_type?: StockMovementType | "";
  page?: number;
  page_size?: number;
}

function buildStockItemsFilterParams(
  params: ListStockItemsParams = {},
): URLSearchParams {
  const searchParams = new URLSearchParams();
  if (params.category_id !== undefined && params.category_id !== "") {
    searchParams.set("category_id", String(params.category_id));
  }
  if (params.q && params.q.trim()) {
    searchParams.set("q", params.q.trim());
  }
  if (params.only_alerts) {
    searchParams.set("only_alerts", "true");
  }
  if (params.include_inactive) {
    searchParams.set("include_inactive", "true");
  }
  return searchParams;
}

export function getStockExportCsvUrl(params: ListStockItemsParams = {}): string {
  const searchParams = buildStockItemsFilterParams(params);
  const query = searchParams.toString();
  return query ? `/api/stock/export.csv?${query}` : "/api/stock/export.csv";
}

function buildRequestFilterParams(
  params: Omit<ListRequestsParams, "page" | "page_size"> = {},
): URLSearchParams {
  const searchParams = new URLSearchParams();
  if (params.scope) searchParams.set("scope", params.scope);
  if (params.status) searchParams.set("status", params.status);
  if (params.exclude_inactive) searchParams.set("exclude_inactive", "true");
  if (params.category_id !== undefined && params.category_id !== "") {
    searchParams.set("category_id", String(params.category_id));
  }
  if (params.department_id !== undefined && params.department_id !== "") {
    searchParams.set("department_id", String(params.department_id));
  }
  if (params.urgency) searchParams.set("urgency", params.urgency);
  if (params.date_from && params.date_from.trim()) {
    searchParams.set("date_from", params.date_from.trim());
  }
  if (params.date_to && params.date_to.trim()) {
    searchParams.set("date_to", params.date_to.trim());
  }
  if (params.q && params.q.trim()) searchParams.set("q", params.q.trim());
  return searchParams;
}

export function getQuoteFileUrl(requestId: number, quoteId: number): string {
  return `/api/requests/${requestId}/quotes/${quoteId}/file`;
}

export function getExportCsvUrl(
  params: Omit<ListRequestsParams, "page" | "page_size"> = {},
): string {
  const searchParams = buildRequestFilterParams(params);
  const query = searchParams.toString();
  return query ? `/api/requests/export.csv?${query}` : "/api/requests/export.csv";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      "Não foi possível conectar ao servidor. Verifique sua conexão de rede.",
      0,
    );
  }

  if (!response.ok) {
    let message = "Ocorreu um erro ao processar sua solicitação.";
    let code: string | undefined;

    try {
      const payload = await response.json();
      if (typeof payload?.detail === "string") {
        message = payload.detail;
      } else if (Array.isArray(payload?.detail) && payload.detail.length > 0) {
        const firstMsg = payload.detail[0]?.msg;
        if (typeof firstMsg === "string") {
          message = firstMsg.replace(/^Value error,\s*/i, "");
        }
      } else if (payload?.detail && typeof payload.detail === "object") {
        message = payload.detail.message || message;
        code = payload.detail.code;
      }
    } catch {
      // Mantem mensagem padrao amigavel
    }

    throw new ApiError(message, response.status, code);
  }

  return (await response.json()) as T;
}

export const api = {
  getPublicInfo: () =>
    request<{ organization_name: string }>("/api/auth/public-info"),

  login: (username: string, password: string) =>
    request<SessionInfo>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  logout: () =>
    request<{ message: string }>("/api/auth/logout", {
      method: "POST",
    }),

  getMe: () => request<SessionInfo>("/api/auth/me"),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<SessionInfo>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    }),

  listCategories: () => request<Category[]>("/api/categories"),

  listDepartments: () => request<Department[]>("/api/departments"),

  listRequests: (params: ListRequestsParams = {}) => {
    const searchParams = buildRequestFilterParams(params);
    if (params.page !== undefined) searchParams.set("page", String(params.page));
    if (params.page_size !== undefined) {
      searchParams.set("page_size", String(params.page_size));
    }

    const query = searchParams.toString();
    return request<PurchaseRequestListResponse>(
      query ? `/api/requests?${query}` : "/api/requests",
    );
  },

  createRequest: (payload: PurchaseRequestCreate) =>
    request<PurchaseRequestDetail>("/api/requests", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getRequest: (id: number) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}`),

  updateRequest: (id: number, payload: PurchaseRequestUpdate) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  addRequestComment: (id: number, comment: string) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}/comments`, {
      method: "POST",
      body: JSON.stringify({ comment }),
    }),

  deleteRequest: (id: number) =>
    request<DeleteRequestResponse>(`/api/requests/${id}`, {
      method: "DELETE",
    }),

  cleanupInactiveRequests: () =>
    request<CleanupInactiveRequestsResponse>("/api/requests/cleanup-inactive", {
      method: "POST",
    }),

  uploadRequestQuote: (id: number, formData: FormData) =>
    request<RequestQuote>(`/api/requests/${id}/quotes`, {
      method: "POST",
      body: formData,
    }),

  approveRequest: (id: number, notes?: string) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}/approve`, {
      method: "POST",
      body: JSON.stringify(notes?.trim() ? { notes: notes.trim() } : {}),
    }),

  rejectRequest: (id: number, reason: string) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  markPurchased: (id: number, payload: MarkPurchasedPayload = {}) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}/purchase`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  markDelivered: (id: number, notes?: string) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}/deliver`, {
      method: "POST",
      body: JSON.stringify(notes?.trim() ? { notes: notes.trim() } : {}),
    }),

  confirmReceipt: (id: number, assistedNote?: string) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}/confirm-receipt`, {
      method: "POST",
      body: JSON.stringify(assistedNote ? { assisted_note: assistedNote } : {}),
    }),

  cancelRequest: (id: number, reason: string) =>
    request<PurchaseRequestDetail>(`/api/requests/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  getQuoteFileUrl,

  getExportCsvUrl,

  adminListUsers: () => request<AdminUser[]>("/api/admin/users"),

  adminCreateUser: (payload: AdminUserCreatePayload) =>
    request<AdminUserCreateResponse>("/api/admin/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  adminUpdateUser: (id: number, payload: AdminUserUpdatePayload) =>
    request<AdminUser>(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  adminResetUserPassword: (id: number, temporaryPassword?: string) =>
    request<AdminPasswordResetResponse>(`/api/admin/users/${id}/reset-password`, {
      method: "POST",
      body: JSON.stringify(
        temporaryPassword?.trim()
          ? { temporary_password: temporaryPassword.trim() }
          : {},
      ),
    }),

  adminListCategories: () => request<Category[]>("/api/admin/categories"),

  adminCreateCategory: (payload: AdminCategoryCreatePayload) =>
    request<Category>("/api/admin/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  adminUpdateCategory: (id: number, payload: AdminCategoryUpdatePayload) =>
    request<Category>(`/api/admin/categories/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  adminListDepartments: () => request<Department[]>("/api/admin/departments"),

  adminCreateDepartment: (payload: AdminDepartmentCreatePayload) =>
    request<Department>("/api/admin/departments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  adminUpdateDepartment: (id: number, payload: AdminDepartmentUpdatePayload) =>
    request<Department>(`/api/admin/departments/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  adminGetSettings: () => request<AdminSystemSettings>("/api/admin/settings"),

  adminUpdateSettings: (payload: SystemSettingsUpdatePayload) =>
    request<AdminSystemSettings>("/api/admin/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  // --- Controle de Estoque com Validade ---
  getStockSummary: () => request<StockSummary>("/api/stock/summary"),

  listStockItems: (params: ListStockItemsParams = {}) => {
    const searchParams = buildStockItemsFilterParams(params);
    const query = searchParams.toString();
    return request<CatalogItem[]>(
      query ? `/api/stock/items?${query}` : "/api/stock/items",
    );
  },

  getStockItem: (id: number) =>
    request<CatalogItemDetail>(`/api/stock/items/${id}`),

  createStockItem: (payload: CatalogItemCreatePayload) =>
    request<CatalogItem>("/api/stock/items", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateStockItem: (id: number, payload: CatalogItemUpdatePayload) =>
    request<CatalogItem>(`/api/stock/items/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  registerStockEntry: (payload: StockEntryCreatePayload) =>
    request<StockLot>("/api/stock/entries", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  withdrawStockFefo: (itemId: number, payload: StockWithdrawPayload) =>
    request<StockWithdrawResponse>(`/api/stock/items/${itemId}/withdraw`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  registerExpiryLoss: (lotId: number, payload: StockExpiryLossPayload = {}) =>
    request<StockLot>(`/api/stock/lots/${lotId}/expiry-loss`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  adjustStockLot: (lotId: number, payload: StockAdjustPayload) =>
    request<StockLot>(`/api/stock/lots/${lotId}/adjust`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listStockMovements: (params: ListStockMovementsParams = {}) => {
    const searchParams = new URLSearchParams();
    if (params.catalog_item_id !== undefined && params.catalog_item_id !== "") {
      searchParams.set("catalog_item_id", String(params.catalog_item_id));
    }
    if (params.movement_type) {
      searchParams.set("movement_type", params.movement_type);
    }
    if (params.page !== undefined) {
      searchParams.set("page", String(params.page));
    }
    if (params.page_size !== undefined) {
      searchParams.set("page_size", String(params.page_size));
    }
    const query = searchParams.toString();
    return request<StockMovementListResponse>(
      query ? `/api/stock/movements?${query}` : "/api/stock/movements",
    );
  },

  getStockExportCsvUrl,
};
