export type Role =
  | "SOLICITANTE"
  | "APROVADOR"
  | "COORDENACAO"
  | "FINANCEIRO"
  | "COMPRADOR"
  | "ADMIN";

export type RequireQuoteMode =
  | "NONE"
  | "VALUE_ONLY"
  | "VALUE_OR_FILE"
  | "VALUE_AND_FILE";

export type ApprovalFlowMode = "SINGLE" | "TWO_STEP_COORD_FIN";

export type RequestStatus =
  | "AGUARDANDO_APROVACAO"
  | "AGUARDANDO_FINANCEIRO"
  | "APROVADO"
  | "REJEITADO"
  | "COMPRADO"
  | "ENTREGUE_AGUARDANDO_CONFIRMACAO"
  | "CONCLUIDO"
  | "CANCELADO";

export type Urgency = "NORMAL" | "URGENTE";

export type Unit = "un" | "pct" | "cx" | "kg" | "L" | "resma";

export type QuoteType =
  | "ESTIMATIVA_SOLICITANTE"
  | "COTACAO_COMPRADOR"
  | "COMPROVANTE_COMPRA";

export type ApprovalDecision = "APPROVED" | "REJECTED";

export type TimelineEventType =
  | "CREATED"
  | "UPDATED"
  | "COMMENT"
  | "QUOTE_ADDED"
  | "APPROVED"
  | "REJECTED"
  | "PURCHASED"
  | "DELIVERED"
  | "CONFIRMED"
  | "CANCELLED";

export type RequestScope = "mine" | "to_approve" | "to_buy" | "all";

export type BadgeTone = "neutral" | "teal" | "amber" | "red" | "green";

export interface DepartmentSummary {
  id: number;
  name: string;
}

export interface Department {
  id: number;
  name: string;
  manager_user_id: number | null;
  is_active: boolean;
}

export interface UserSession {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  department: DepartmentSummary | null;
  roles: Role[];
  must_change_password: boolean;
  is_active: boolean;
}

export type EmailProvider = "brevo" | "resend" | "smtp" | "none";

export interface PublicSystemSettings {
  organization_name: string;
  require_quote_on_create: RequireQuoteMode;
  approval_flow_mode: ApprovalFlowMode;
  enable_departments: boolean;
  enable_stock: boolean;
  enable_email_notifications: boolean;
  auto_approve_limit_brl: number;
}

export interface AdminSystemSettings extends PublicSystemSettings {
  email_provider?: EmailProvider;
  email_provider_configured?: boolean;
}

export interface SessionInfo {
  user: UserSession;
  settings: PublicSystemSettings;
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface UserBrief {
  id: number;
  username: string;
  full_name: string;
}

export interface CategoryBrief {
  id: number;
  name: string;
}

export interface DepartmentBrief {
  id: number;
  name: string;
}

export interface RequestQuote {
  id: number;
  request_id: number;
  uploaded_by_id: number;
  uploaded_by: UserBrief | null;
  quote_type: QuoteType;
  amount_brl: string | number | null;
  supplier_name: string | null;
  supplier_url: string | null;
  file_original_name: string | null;
  file_mime_type: string | null;
  file_size_bytes: number | null;
  has_file: boolean;
  notes: string | null;
  created_at: string;
}

export interface RequestApproval {
  id: number;
  request_id: number;
  step_order: number;
  required_role: string;
  decision: ApprovalDecision;
  reason: string | null;
  decided_by_id: number;
  decided_by: UserBrief | null;
  decided_at: string;
}

export interface RequestTimelineEvent {
  id: number;
  request_id: number;
  actor_user_id: number;
  actor_user: UserBrief | null;
  event_type: TimelineEventType;
  from_status: RequestStatus | null;
  to_status: RequestStatus | null;
  message: string;
  created_at: string;
}

export interface PurchaseRequestCreate {
  category_id: number;
  department_id?: number | null;
  catalog_item_id?: number | null;
  item_name: string;
  item_details?: string | null;
  quantity: number | string;
  unit: Unit;
  suggestion_url?: string | null;
  urgency: Urgency;
  urgency_reason?: string | null;
  estimated_total_brl?: number | string | null;
  supplier_name?: string | null;
}

export interface PurchaseRequestUpdate {
  category_id: number;
  department_id?: number | null;
  item_name: string;
  item_details?: string | null;
  quantity: number | string;
  unit: Unit;
  suggestion_url?: string | null;
  urgency: Urgency;
  urgency_reason?: string | null;
  estimated_total_brl?: number | string | null;
  supplier_name?: string | null;
}

export interface DeleteRequestResponse {
  deleted_id: number;
  deleted_files: number;
}

export interface CleanupInactiveRequestsResponse {
  deleted_count: number;
  deleted_files: number;
}

export interface PurchaseRequestSummary {
  id: number;
  item_name: string;
  item_details: string | null;
  quantity: string | number;
  unit: Unit;
  suggestion_url: string | null;
  urgency: Urgency;
  urgency_reason: string | null;
  status: RequestStatus;
  estimated_total_brl: string | number | null;
  paid_total_brl: string | number | null;
  supplier_name: string | null;
  cancellation_or_rejection_reason: string | null;
  purchased_at: string | null;
  delivered_at: string | null;
  received_confirmed_at: string | null;
  created_at: string;
  updated_at: string;
  requester: UserBrief;
  category: CategoryBrief;
  department: DepartmentBrief | null;
  quotes_count: number;
}

export interface PurchaseRequestDetail extends PurchaseRequestSummary {
  catalog_item_id: number | null;
  stock_entry_registered: boolean;
  quotes: RequestQuote[];
  approvals: RequestApproval[];
  timeline_events: RequestTimelineEvent[];
  assigned_buyer: UserBrief | null;
  purchased_by: UserBrief | null;
  received_confirmed_by: UserBrief | null;
}

export interface PurchaseRequestListResponse {
  items: PurchaseRequestSummary[];
  total_count: number;
  total_estimated_brl: string | number;
  total_paid_brl: string | number;
  page: number;
  page_size: number;
}

export interface AdminUser {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  department_id: number | null;
  department_name: string | null;
  roles: Role[];
  must_change_password: boolean;
  is_active: boolean;
  created_at: string;
}

export interface AdminUserCreatePayload {
  username: string;
  full_name: string;
  email?: string | null;
  department_id?: number | null;
  roles: Role[];
  temporary_password?: string | null;
}

export interface AdminUserUpdatePayload {
  full_name?: string;
  email?: string | null;
  department_id?: number | null;
  roles?: Role[];
  is_active?: boolean;
}

export interface AdminUserCreateResponse {
  user: AdminUser;
  temporary_password: string;
}

export interface AdminPasswordResetResponse {
  user_id: number;
  username: string;
  full_name: string;
  temporary_password: string;
}

export interface AdminCategoryCreatePayload {
  name: string;
  description?: string | null;
  sort_order?: number;
}

export interface AdminCategoryUpdatePayload {
  name?: string;
  description?: string | null;
  sort_order?: number;
  is_active?: boolean;
}

export interface AdminDepartmentCreatePayload {
  name: string;
  manager_user_id?: number | null;
}

export interface AdminDepartmentUpdatePayload {
  name?: string;
  manager_user_id?: number | null;
  is_active?: boolean;
}

export interface SystemSettingsUpdatePayload {
  organization_name: string;
  require_quote_on_create: RequireQuoteMode;
  approval_flow_mode: ApprovalFlowMode;
  enable_departments: boolean;
  enable_stock: boolean;
  enable_email_notifications: boolean;
  auto_approve_limit_brl: number;
}

// --- Controle de Estoque com Validade ---

export type StockLotSource = "PEDIDO" | "INVENTARIO_INICIAL" | "AJUSTE";

export type StockMovementType =
  | "ENTRADA"
  | "SAIDA"
  | "AJUSTE"
  | "PERDA_VENCIMENTO";

export interface StockSummary {
  total_items: number;
  below_minimum_count: number;
  expiring_30d_count: number;
  expired_lots_count: number;
}

export interface CatalogItem {
  id: number;
  name: string;
  category_id: number;
  category_name: string;
  default_unit: Unit;
  tracks_expiry: boolean;
  min_stock_quantity: string | number | null;
  is_active: boolean;
  total_quantity: string | number;
  usable_quantity: string | number;
  expired_quantity: string | number;
  expiring_soon_quantity: string | number;
  next_expiry_date: string | null;
  is_below_minimum: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface StockLot {
  id: number;
  catalog_item_id: number;
  initial_quantity: string | number;
  current_quantity: string | number;
  expiry_date: string | null;
  source: StockLotSource;
  request_id: number | null;
  notes: string | null;
  created_by_id: number;
  created_by_name?: string | null;
  created_at: string;
  is_expired?: boolean;
  is_expiring_soon?: boolean;
}

export interface StockMovement {
  id: number;
  catalog_item_id: number;
  catalog_item_name?: string | null;
  lot_id: number | null;
  movement_type: StockMovementType;
  quantity: string | number;
  reason: string | null;
  request_id: number | null;
  actor_user_id: number;
  actor_user_name?: string | null;
  created_at: string;
}

export interface CatalogItemDetail extends CatalogItem {
  lots: StockLot[];
  movements: StockMovement[];
}

export interface CatalogItemCreatePayload {
  name: string;
  category_id: number;
  default_unit: Unit;
  tracks_expiry: boolean;
  min_stock_quantity?: number | null;
}

export interface CatalogItemUpdatePayload {
  name?: string;
  category_id?: number;
  default_unit?: Unit;
  tracks_expiry?: boolean;
  min_stock_quantity?: number | null;
  is_active?: boolean;
}

export interface StockEntryCreatePayload {
  catalog_item_id: number;
  quantity: number;
  expiry_date?: string | null;
  source: StockLotSource;
  request_id?: number | null;
  notes?: string | null;
}

export interface StockWithdrawPayload {
  quantity: number;
  reason?: string | null;
}

export interface StockExpiryLossPayload {
  quantity?: number | null;
  reason?: string | null;
}

export interface StockMovementListResponse {
  items: StockMovement[];
  total_count: number;
  page: number;
  page_size: number;
}

export interface StockWithdrawResponse {
  catalog_item: CatalogItem;
  withdrawn_quantity: string | number;
  movements: StockMovement[];
}

export interface StockAdjustPayload {
  new_quantity: number;
  reason: string;
}

export const ROLE_LABELS: Record<Role, string> = {
  SOLICITANTE: "Solicitante",
  APROVADOR: "Aprovador",
  COORDENACAO: "Coordenação",
  FINANCEIRO: "Financeiro",
  COMPRADOR: "Compras",
  ADMIN: "Administração",
};

export const STATUS_LABELS: Record<RequestStatus, string> = {
  AGUARDANDO_APROVACAO: "Aguardando aprovação",
  AGUARDANDO_FINANCEIRO: "Aguardando financeiro",
  APROVADO: "Aprovado",
  REJEITADO: "Rejeitado",
  COMPRADO: "Comprado",
  ENTREGUE_AGUARDANDO_CONFIRMACAO: "Entregue (aguardando confirmação)",
  CONCLUIDO: "Concluído",
  CANCELADO: "Cancelado",
};

export const STATUS_TONES: Record<RequestStatus, BadgeTone> = {
  AGUARDANDO_APROVACAO: "amber",
  AGUARDANDO_FINANCEIRO: "amber",
  APROVADO: "teal",
  REJEITADO: "red",
  COMPRADO: "teal",
  ENTREGUE_AGUARDANDO_CONFIRMACAO: "amber",
  CONCLUIDO: "green",
  CANCELADO: "neutral",
};

export const UNIT_LABELS: Record<Unit, string> = {
  un: "Unidade (un)",
  pct: "Pacote (pct)",
  cx: "Caixa (cx)",
  kg: "Quilo (kg)",
  L: "Litro (L)",
  resma: "Resma",
};

export const URGENCY_LABELS: Record<Urgency, string> = {
  NORMAL: "Normal",
  URGENTE: "Urgente",
};

export const QUOTE_TYPE_LABELS: Record<QuoteType, string> = {
  ESTIMATIVA_SOLICITANTE: "Estimativa do solicitante",
  COTACAO_COMPRADOR: "Cotação de compras",
  COMPROVANTE_COMPRA: "Comprovante de compra",
};

export const STOCK_LOT_SOURCE_LABELS: Record<StockLotSource, string> = {
  PEDIDO: "Pedido de compra",
  INVENTARIO_INICIAL: "Inventário inicial / doação",
  AJUSTE: "Ajuste manual",
};

export const STOCK_MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  ENTRADA: "Entrada",
  SAIDA: "Saída (Retirada)",
  AJUSTE: "Ajuste de saldo",
  PERDA_VENCIMENTO: "Perda por vencimento",
};

export const STOCK_MOVEMENT_TYPE_TONES: Record<StockMovementType, BadgeTone> = {
  ENTRADA: "green",
  SAIDA: "teal",
  AJUSTE: "amber",
  PERDA_VENCIMENTO: "red",
};
