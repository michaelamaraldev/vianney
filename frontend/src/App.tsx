import { useEffect, useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { AppLayout } from "./components/layout/AppLayout";
import { AdminPage } from "./pages/AdminPage";
import { ApprovalQueuePage } from "./pages/ApprovalQueuePage";
import { BuyerQueuePage } from "./pages/BuyerQueuePage";
import { ForceChangePasswordPage } from "./pages/ForceChangePasswordPage";
import { LoginPage } from "./pages/LoginPage";
import { MyRequestsPage } from "./pages/MyRequestsPage";
import { NewRequestPage } from "./pages/NewRequestPage";
import { ReportsPage } from "./pages/ReportsPage";
import { StockPage } from "./pages/StockPage";
import type { Role } from "./types/api";

const LOADING_SPINNER_DELAY_MS = 250;

function RoleGuard({
  roles,
  children,
}: {
  roles: Role[];
  children: ReactNode;
}) {
  const { hasAnyRole } = useAuth();
  if (!hasAnyRole(...roles)) {
    return <Navigate to="/meus-pedidos" replace />;
  }
  return <>{children}</>;
}

function AppRoutes() {
  const { user, settings, isLoading } = useAuth();
  const shouldReduceMotion = useReducedMotion();
  const [showSpinner, setShowSpinner] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setShowSpinner(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setShowSpinner(true);
    }, LOADING_SPINNER_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isLoading]);

  if (isLoading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-[#FAFAFA]"
        aria-busy="true"
      >
        {showSpinner && (
          <div
            role="status"
            aria-label="Carregando"
            className="h-5 w-5 animate-spin rounded-full border-2 border-[#0E153E]/15 border-t-[#1EA7B4]"
          />
        )}
      </div>
    );
  }

  let appContent: ReactNode;
  if (!user) {
    appContent = (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  } else if (user.must_change_password) {
    appContent = (
      <Routes>
        <Route path="*" element={<ForceChangePasswordPage />} />
      </Routes>
    );
  } else {
    appContent = (
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/meus-pedidos" element={<MyRequestsPage />} />
          <Route path="/pedidos/novo" element={<NewRequestPage />} />
          <Route
            path="/para-aprovar"
            element={
              <RoleGuard roles={["APROVADOR", "COORDENACAO", "FINANCEIRO"]}>
                <ApprovalQueuePage />
              </RoleGuard>
            }
          />
          <Route
            path="/para-comprar"
            element={
              <RoleGuard roles={["COMPRADOR"]}>
                <BuyerQueuePage />
              </RoleGuard>
            }
          />
          <Route
            path="/estoque"
            element={
              settings?.enable_stock ? (
                <StockPage />
              ) : (
                <Navigate to="/meus-pedidos" replace />
              )
            }
          />
          <Route
            path="/relatorios"
            element={
              <RoleGuard
                roles={[
                  "APROVADOR",
                  "COORDENACAO",
                  "FINANCEIRO",
                  "COMPRADOR",
                  "ADMIN",
                ]}
              >
                <ReportsPage />
              </RoleGuard>
            }
          />
          <Route
            path="/admin"
            element={
              <RoleGuard roles={["ADMIN", "COMPRADOR"]}>
                <AdminPage />
              </RoleGuard>
            }
          />
          <Route path="*" element={<Navigate to="/meus-pedidos" replace />} />
        </Route>
      </Routes>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{
        duration: shouldReduceMotion ? 0 : 0.16,
        ease: [0.22, 1, 0.36, 1],
      }}
      className="min-h-screen"
    >
      {appContent}
    </motion.div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
