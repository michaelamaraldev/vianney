import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { AppLayout } from "./components/layout/AppLayout";
import { ForceChangePasswordPage } from "./pages/ForceChangePasswordPage";
import { HomePlaceholderPage } from "./pages/HomePlaceholderPage";
import { LoginPage } from "./pages/LoginPage";
import type { Role } from "./types/api";
import type { ReactNode } from "react";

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
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-lg font-semibold text-slate-700">
          Carregando sistema...
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  if (user.must_change_password) {
    return (
      <Routes>
        <Route path="*" element={<ForceChangePasswordPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route
          path="/meus-pedidos"
          element={
            <HomePlaceholderPage
              sectionKey="mine"
              title="Meus Pedidos de Compra"
              subtitle="Acompanhe seus pedidos realizados e confirme o recebimento quando os itens chegarem."
            />
          }
        />
        <Route
          path="/para-aprovar"
          element={
            <RoleGuard roles={["APROVADOR", "COORDENACAO", "FINANCEIRO"]}>
              <HomePlaceholderPage
                sectionKey="approve"
                title="Pedidos Aguardando Aprovação"
                subtitle="Avalie os pedidos pendentes para aprovar ou rejeitar com justificativa."
              />
            </RoleGuard>
          }
        />
        <Route
          path="/para-comprar"
          element={
            <RoleGuard roles={["COMPRADOR"]}>
              <HomePlaceholderPage
                sectionKey="buy"
                title="Fila de Compras Aprovadas"
                subtitle="Realize a compra dos pedidos aprovados e registre a entrega ao solicitante."
              />
            </RoleGuard>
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
              <HomePlaceholderPage
                sectionKey="reports"
                title="Todos os Pedidos e Exportação de Planilha"
                subtitle="Consulte o histórico completo da associação e baixe relatórios para o Excel."
              />
            </RoleGuard>
          }
        />
        <Route
          path="/admin"
          element={
            <RoleGuard roles={["ADMIN"]}>
              <HomePlaceholderPage
                sectionKey="admin"
                title="Administração do Sistema"
                subtitle="Gerencie usuários, redefina senhas, edite categorias e ajuste configurações."
              />
            </RoleGuard>
          }
        />
        <Route path="*" element={<Navigate to="/meus-pedidos" replace />} />
      </Route>
    </Routes>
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
