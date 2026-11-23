import { NavLink, Outlet } from "react-router-dom";
import {
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  LogOut,
  PackageCheck,
  Settings,
  ShoppingCart,
  UserCircle2,
} from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { ROLE_LABELS } from "../../types/api";
import { Badge, Button } from "../ui/primitives";
import { cn } from "../../lib/utils";

export function AppLayout() {
  const { user, settings, logout, hasAnyRole } = useAuth();

  if (!user) return null;

  const canApprove = hasAnyRole("APROVADOR", "COORDENACAO", "FINANCEIRO");
  const canBuy = hasAnyRole("COMPRADOR");
  const canSeeAll = hasAnyRole(
    "APROVADOR",
    "COORDENACAO",
    "FINANCEIRO",
    "COMPRADOR",
    "ADMIN",
  );
  const isAdmin = hasAnyRole("ADMIN");

  const navItems = [
    {
      to: "/meus-pedidos",
      label: "Meus Pedidos",
      icon: ClipboardList,
      visible: true,
    },
    {
      to: "/para-aprovar",
      label: "Para Aprovar",
      icon: CheckCircle2,
      visible: canApprove,
    },
    {
      to: "/para-comprar",
      label: "Para Comprar",
      icon: ShoppingCart,
      visible: canBuy,
    },
    {
      to: "/relatorios",
      label: "Todos os Pedidos e Planilha",
      icon: FileSpreadsheet,
      visible: canSeeAll,
    },
    {
      to: "/admin",
      label: "Administração",
      icon: Settings,
      visible: isAdmin,
    },
  ].filter((item) => item.visible);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Barra superior anti-erro para computadores compartilhados */}
      <header className="border-b-2 border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-white">
              <PackageCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-lg font-bold leading-tight text-slate-900">
                Pedidos de Compra
              </p>
              <p className="text-sm font-medium text-slate-600">
                {settings?.organization_name ?? "Associação de Assistência Social"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
            <UserCircle2 className="h-7 w-7 text-teal-700" aria-hidden="true" />
            <div className="mr-2">
              <p className="text-sm text-slate-600">Você está conectado como:</p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-slate-900">
                  {user.full_name}
                </span>
                {user.department && settings?.enable_departments && (
                  <Badge tone="neutral">{user.department.name}</Badge>
                )}
                {user.roles.map((role) => (
                  <Badge key={role} tone="teal">
                    {ROLE_LABELS[role]}
                  </Badge>
                ))}
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={() => void logout()}
              className="border-slate-400 px-4 py-2 text-sm font-bold"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sair / Trocar Pessoa</span>
            </Button>
          </div>
        </div>

        {/* Abas de navegacao grandes e claras */}
        <nav
          aria-label="Navegação principal"
          className="mx-auto max-w-6xl px-6 pt-1"
        >
          <ul className="flex flex-wrap gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    className={({ isActive }) =>
                      cn(
                        "inline-flex min-h-12 items-center gap-2 border-b-4 px-4 py-2.5 text-base font-semibold transition-colors",
                        isActive
                          ? "border-teal-700 bg-teal-50/70 text-teal-900"
                          : "border-transparent text-slate-700 hover:bg-slate-100 hover:text-slate-900",
                      )
                    }
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}
