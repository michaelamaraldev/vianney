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

export interface DepartmentSummary {
  id: number;
  name: string;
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

export interface PublicSystemSettings {
  organization_name: string;
  require_quote_on_create: RequireQuoteMode;
  approval_flow_mode: ApprovalFlowMode;
  enable_departments: boolean;
  auto_approve_limit_brl: number;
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

export const ROLE_LABELS: Record<Role, string> = {
  SOLICITANTE: "Solicitante",
  APROVADOR: "Aprovador",
  COORDENACAO: "Coordenação",
  FINANCEIRO: "Financeiro",
  COMPRADOR: "Compras",
  ADMIN: "Administração",
};
