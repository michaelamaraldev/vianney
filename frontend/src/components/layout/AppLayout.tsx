import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Boxes,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  FolderKanban,
  LogOut,
  Menu,
  Plus,
  Settings,
  ShoppingCart,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useAuth } from "../../contexts/AuthContext";
import { api } from "../../lib/api";
import { cn } from "../../lib/utils";
import type { Role } from "../../types/api";
import { Button } from "../ui/primitives";

const SIDEBAR_PILL_SPRING = {
  type: "spring" as const,
  stiffness: 460,
  damping: 35,
};

const DRAWER_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 38,
};

function getInitials(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getPrimaryRoleLabel(roles: Role[]): string {
  if (roles.includes("ADMIN")) return "Administrador";
  if (roles.includes("COMPRADOR")) return "Compras";
  if (
    roles.includes("APROVADOR") ||
    roles.includes("COORDENACAO") ||
    roles.includes("FINANCEIRO")
  ) {
    return "Aprovador";
  }
  return "Solicitante";
}

export function AppLayout() {
  const { user, settings, logout, hasAnyRole } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const shouldReduceMotion = useReducedMotion();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingReceiptCount, setPendingReceiptCount] = useState<number>(0);
  const [toApproveCount, setToApproveCount] = useState<number>(0);
  const [toBuyCount, setToBuyCount] = useState<number>(0);
  const [stockAlertCount, setStockAlertCount] = useState<number>(0);
  const [stockHasExpired, setStockHasExpired] = useState<boolean>(false);

  const canApprove = Boolean(
    user && hasAnyRole("APROVADOR", "COORDENACAO", "FINANCEIRO"),
  );
  const canBuy = Boolean(user && hasAnyRole("COMPRADOR"));
  const enableStock = Boolean(settings?.enable_stock);

  // Fecha a gaveta mobile automaticamente ao navegar
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  // Fecha gaveta mobile com Escape e trava scroll do body enquanto aberta
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!user) {
      return;
    }

    let cancelled = false;

    async function loadQueueCounts() {
      const tasks: Promise<void>[] = [
        api
          .listRequests({
            scope: "mine",
            status: "ENTREGUE_AGUARDANDO_CONFIRMACAO",
            page: 1,
            page_size: 1,
          })
          .then((resp) => {
            if (!cancelled) setPendingReceiptCount(resp.total_count);
          })
          .catch(() => {
            // Silencioso para nunca quebrar a navegacao
          }),
      ];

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
  const currentUser = user;

  const canSeeAll = hasAnyRole(
    "APROVADOR",
    "COORDENACAO",
    "FINANCEIRO",
    "COMPRADOR",
    "ADMIN",
  );
  const isAdmin = hasAnyRole("ADMIN");
  const isBuyerOnly = !isAdmin && hasAnyRole("COMPRADOR");

  const primaryRoleLabel = getPrimaryRoleLabel(currentUser.roles);
  const userInitials = getInitials(currentUser.full_name);

  const navItems = [
    {
      to: "/meus-pedidos",
      label: "Meus Pedidos",
      icon: ClipboardList,
      visible: true,
      badgeCount: pendingReceiptCount,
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
      label: "Relatórios",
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

  function renderSidebarContent(isMobile: boolean) {
    return (
      <>
        <div className="flex flex-col gap-5 px-4 py-5">
          {/* Identidade limpa no topo */}
          <div className="flex items-start justify-between gap-2 px-1">
            <div className="flex min-w-0 flex-col items-start gap-2">
              <img
                src="/vianney-logo.png"
                alt="Associação de Assistência Social São João Vianney"
                className="w-[184px] max-w-full h-auto object-contain"
              />
              <p className="text-xs font-medium tracking-wide text-slate-500">
                Pedidos & Estoque
              </p>
            </div>

            {isMobile && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-[background-color,color] duration-150 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Ação primária em destaque */}
          <Button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              navigate("/pedidos/novo");
            }}
            className="w-full justify-center"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Novo Pedido</span>
          </Button>

          {/* Navegação vertical limpa */}
          <nav aria-label={isMobile ? "Navegação mobile" : "Navegação principal"}>
            <ul className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      onClick={() => {
                        if (isMobile) setMobileMenuOpen(false);
                      }}
                      className={({ isActive }) =>
                        cn(
                          "relative flex min-h-10 items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-[color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89]",
                          isActive
                            ? "text-[#0F6B75]"
                            : "text-slate-600 hover:bg-slate-100/75 hover:text-[#0A1033]",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive &&
                            (isMobile ? (
                              <span
                                aria-hidden="true"
                                className="absolute inset-0 rounded-lg bg-[#EBF7F8]"
                              />
                            ) : (
                              <motion.span
                                layoutId="sidebar-active-pill"
                                transition={
                                  shouldReduceMotion
                                    ? { duration: 0.12 }
                                    : SIDEBAR_PILL_SPRING
                                }
                                aria-hidden="true"
                                className="absolute inset-0 rounded-lg bg-[#EBF7F8]"
                              />
                            ))}

                          <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={cn(
                                "h-[18px] w-[18px] shrink-0",
                                isActive ? "text-[#0F6B75]" : "text-slate-400",
                              )}
                              aria-hidden="true"
                            />
                            <span className="truncate">{item.label}</span>
                          </span>

                          {item.badgeCount > 0 && (
                            <span
                              title={`${item.badgeCount} alerta(s) / pendente(s)`}
                              aria-label={`${item.badgeCount} alertas ou pendentes`}
                              className={cn(
                                "relative z-10 inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums",
                                item.badgeTone === "red"
                                  ? "bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/20"
                                  : "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20",
                              )}
                            >
                              {item.badgeCount}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        {/* Rodapé do usuário (limpo, sem pílulas verdes) */}
        <div className="border-t border-slate-200/80 p-4">
          <div className="mb-3 flex items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EBF7F8] text-xs font-semibold text-[#0F6B75] ring-1 ring-inset ring-[#147E89]/15"
            >
              {userInitials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold leading-tight text-[#0A1033]">
                {currentUser.full_name}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {primaryRoleLabel}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => void logout()}
            className="min-h-9 w-full justify-center text-xs font-medium text-slate-700"
          >
            <LogOut className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Sair / Trocar pessoa</span>
          </Button>
        </div>
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] lg:flex-row">
      {/* Sidebar fixa no Desktop */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[252px] lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-slate-200/80 lg:bg-white">
        {renderSidebarContent(false)}
      </aside>

      {/* Barra superior compacta no Mobile */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-4 lg:hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir menu de navegação"
            aria-expanded={mobileMenuOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-[background-color,color] duration-150 hover:bg-slate-100 hover:text-[#0A1033] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89]"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <img
            src="/vianney-logo.png"
            alt="Associação de Assistência Social São João Vianney"
            className="h-9 w-auto object-contain"
          />
        </div>

        <Button
          type="button"
          onClick={() => navigate("/pedidos/novo")}
          className="min-h-9 px-3 py-1.5 text-xs"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Pedido</span>
        </Button>
      </header>

      {/* Gaveta lateral Mobile com AnimatePresence */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 flex lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Menu de navegação"
          >
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-[#0A1033]/25 backdrop-blur-[1px]"
            />

            <motion.aside
              initial={shouldReduceMotion ? { opacity: 0 } : { x: "-100%" }}
              animate={shouldReduceMotion ? { opacity: 1 } : { x: 0 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { x: "-100%" }}
              transition={
                shouldReduceMotion ? { duration: 0.15 } : DRAWER_SPRING
              }
              drag={shouldReduceMotion ? false : "x"}
              dragDirectionLock
              dragConstraints={{ right: 0 }}
              dragElastic={{ left: 0.22, right: 0.04 }}
              dragSnapToOrigin
              onDragEnd={(_, info) => {
                if (info.offset.x < -90 || info.velocity.x < -400) {
                  setMobileMenuOpen(false);
                }
              }}
              className="relative z-10 flex h-full w-[268px] max-w-[82vw] touch-pan-y flex-col justify-between border-r border-slate-200/80 bg-white vianney-shadow-drawer"
            >
              {renderSidebarContent(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#FAFAFA]">
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <Outlet />
        </main>

        <footer className="border-t border-slate-200/70 py-4">
          <div className="mx-auto max-w-6xl px-4 text-center text-xs text-slate-400 sm:px-8">
            © 2026 Associação de Assistência Social São João Vianney · Desenvolvido por Michael Amaral — Todos os direitos reservados.
          </div>
        </footer>
      </div>
    </div>
  );
}
