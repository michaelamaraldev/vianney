import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Boxes,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  FolderKanban,
  LogOut,
  Settings,
  ShoppingCart,
  UserCircle2,
} from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { api } from "../../lib/api";
import { ROLE_LABELS } from "../../types/api";
import { Badge, Button } from "../ui/primitives";
import { cn } from "../../lib/utils";

export function AppLayout() {
  const { user, settings, logout, hasAnyRole } = useAuth();
  const location = useLocation();
  const [toApproveCount, setToApproveCount] = useState<number>(0);
  const [toBuyCount, setToBuyCount] = useState<number>(0);
  const [stockAlertCount, setStockAlertCount] = useState<number>(0);
  const [stockHasExpired, setStockHasExpired] = useState<boolean>(false);

  const canApprove = Boolean(
    user && hasAnyRole("APROVADOR", "COORDENACAO", "FINANCEIRO"),
  );
  const canBuy = Boolean(user && hasAnyRole("COMPRADOR"));
  const enableStock = Boolean(settings?.enable_stock);

  useEffect(() => {
    if (!user || (!canApprove && !canBuy && !enableStock)) {
      return;
    }

    let cancelled = false;

    async function loadQueueCounts() {
      const tasks: Promise<void>[] = [];

      if (canApprove) {
        tasks.push(
          api
            .listRequests({ scope: "to_approve", page: 1, page_size: 1 })
            .then((resp) => {
              if (!cancelled) setToApproveCount(resp.total_count);
            })
            .catch(() => {
              // Silencioso para nunca quebrar a navegacao
            }),
        );
      }

      if (canBuy) {
        tasks.push(
          api
            .listRequests({ scope: "to_buy", page: 1, page_size: 1 })
            .then((resp) => {
              if (!cancelled) setToBuyCount(resp.total_count);
            })
            .catch(() => {
              // Silencioso para nunca quebrar a navegacao
            }),
        );
      }

      if (enableStock) {
        tasks.push(
          api
            .getStockSummary()
            .then((summary) => {
              if (!cancelled) {
                setStockAlertCount(
                  (summary.expired_lots_count ?? 0) +
                    (summary.below_minimum_count ?? 0),
                );
                setStockHasExpired((summary.expired_lots_count ?? 0) > 0);
              }
            })
            .catch(() => {
              // Silencioso para nunca quebrar a navegacao
            }),
        );
      }

      try {
        await Promise.all(tasks);
      } catch {
        // Silencioso
      }
    }

    void loadQueueCounts();

    return () => {
      cancelled = true;
    };
  }, [user, canApprove, canBuy, enableStock, location.pathname]);

  if (!user) return null;

  const canSeeAll = hasAnyRole(
    "APROVADOR",
    "COORDENACAO",
    "FINANCEIRO",
    "COMPRADOR",
    "ADMIN",
  );
  const isAdmin = hasAnyRole("ADMIN");
  const isBuyerOnly = !isAdmin && hasAnyRole("COMPRADOR");

  const navItems = [
    {
      to: "/meus-pedidos",
      label: "Meus Pedidos",
      icon: ClipboardList,
      visible: true,
      badgeCount: 0,
      badgeTone: "amber" as const,
    },
    {
      to: "/para-aprovar",
      label: "Para Aprovar",
      icon: CheckCircle2,
      visible: canApprove,
      badgeCount: toApproveCount,
      badgeTone: "amber" as const,
    },
    {
      to: "/para-comprar",
      label: "Para Comprar",
      icon: ShoppingCart,
      visible: canBuy,
      badgeCount: toBuyCount,
      badgeTone: "amber" as const,
    },
    {
      to: "/estoque",
      label: "Estoque",
      icon: Boxes,
      visible: enableStock,
      badgeCount: stockAlertCount,
      badgeTone: stockHasExpired ? ("red" as const) : ("amber" as const),
    },
    {
      to: "/relatorios",
      label: "Todos os Pedidos e Planilha",
      icon: FileSpreadsheet,
      visible: canSeeAll,
      badgeCount: 0,
      badgeTone: "amber" as const,
    },
    {
      to: "/admin",
      label: isAdmin ? "Administração" : "Categorias",
      icon: isAdmin ? Settings : FolderKanban,
      visible: isAdmin || isBuyerOnly,
      badgeCount: 0,
      badgeTone: "amber" as const,
    },
  ].filter((item) => item.visible);

  return (
    <div className="flex min-h-screen flex-col bg-[#F7FAFB]">
      {/* Faixa superior de acento de 3px em degradê institucional */}
      <div
        className="h-[3px] w-full bg-gradient-to-r from-[#1EA7B4] via-[#147E89] to-[#0A1033]"
        aria-hidden="true"
      />

      {/* Cabeçalho institucional e anti-erro para computadores compartilhados */}
      <header className="border-b border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(10,16,51,0.03)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#1EA7B4]/20 bg-[#F7FAFB] p-1.5 shadow-[0_1px_2px_rgba(10,16,51,0.05)]">
              <img
                src="/vianney-logo.png"
                alt="Associação de Assistência Social São João Vianney"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <p className="font-display text-lg font-bold leading-tight text-[#0A1033]">
                Pedidos de Compra
              </p>
              <p className="text-sm font-medium text-slate-600">
                {settings?.organization_name ??
                  "Associação de Assistência Social São João Vianney"}
              </p>
            </div>
          </div>

          {/* Cápsula de usuário para PC compartilhado */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/90 bg-[#F7FAFB] px-3.5 py-2.5 sm:px-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EBF7F8] text-[#147E89]">
              <UserCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="mr-1">
              <p className="text-xs font-medium text-slate-500">Conectado como:</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <span className="font-display text-base font-bold text-[#0A1033]">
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
              className="border-slate-300 bg-white px-4 text-sm font-bold text-[#0A1033] hover:border-[#0A1033]/40 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4 text-[#147E89]" aria-hidden="true" />
              <span>Sair / Trocar Pessoa</span>
            </Button>
          </div>
        </div>

        {/* Navegação de abas limpa e responsiva */}
        <nav
          aria-label="Navegação principal"
          className="mx-auto max-w-6xl overflow-x-auto px-4 pt-1 sm:px-6"
        >
          <ul className="flex min-w-max gap-1 sm:flex-wrap sm:gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    className={({ isActive }) =>
                      cn(
                        "inline-flex min-h-12 items-center gap-2 whitespace-nowrap border-b-[3px] px-3.5 py-2.5 text-base font-semibold transition-[color,background-color,border-color] duration-150 sm:px-4",
                        isActive
                          ? "border-[#147E89] bg-[#EBF7F8]/65 text-[#0F6872]"
                          : "border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-[#0A1033]",
                      )
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.badgeCount > 0 && (
                      <span
                        title={`${item.badgeCount} alerta(s) / pendente(s)`}
                        aria-label={`${item.badgeCount} alertas ou pendentes`}
                        className={cn(
                          "inline-flex min-w-6 items-center justify-center rounded-full border px-2 py-0.5 text-xs font-bold leading-none tabular-nums",
                          item.badgeTone === "red"
                            ? "border-red-300 bg-red-100 text-red-900"
                            : "border-amber-300 bg-amber-100 text-amber-950",
                        )}
                      >
                        {item.badgeCount}
                      </span>
                    )}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200/80 bg-white/80 py-4">
        <div className="mx-auto max-w-6xl px-4 text-center text-sm text-slate-500 sm:px-6">
          Associação de Assistência Social São João Vianney · Desde 1957 · Campinas - SP
        </div>
      </footer>
    </div>
  );
}
