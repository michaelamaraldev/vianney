import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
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

  if (isLoading) {
    return <div className="min-h-screen bg-[#FAFAFA]" aria-busy="true" />;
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

  return <div className="min-h-screen">{appContent}</div>;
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
