import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api } from "../lib/api";
import type { PublicSystemSettings, Role, SessionInfo, UserSession } from "../types/api";

interface AuthContextValue {
  user: UserSession | null;
  settings: PublicSystemSettings | null;
  organizationName: string;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  refreshSession: () => Promise<void>;
  hasAnyRole: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [organizationName, setOrganizationName] = useState<string>(
    "Associação de Assistência Social",
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const current = await api.getMe();
        if (!active) return;
        setSession(current);
        setOrganizationName(current.settings.organization_name);
      } catch {
        if (!active) return;
        setSession(null);
        try {
          const pub = await api.getPublicInfo();
          if (active && pub.organization_name) {
            setOrganizationName(pub.organization_name);
          }
        } catch {
          // Mantem nome padrao caso backend ainda esteja subindo
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const data = await api.login(username, password);
    setSession(data);
    setOrganizationName(data.settings.organization_name);
  }, []);

  const logout = useCallback(async () => {
    setSession(null);
    try {
      await api.logout();
    } catch {
      // Sessão local já limpa imediatamente; ignora erro de rede ao encerrar no servidor
    }
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const data = await api.changePassword(currentPassword, newPassword);
      setSession(data);
    },
    [],
  );

  const refreshSession = useCallback(async () => {
    const current = await api.getMe();
    setSession(current);
    setOrganizationName(current.settings.organization_name);
  }, []);

  const hasAnyRole = useCallback(
    (...roles: Role[]) => {
      if (!session?.user) return false;
      if (session.user.roles.includes("ADMIN")) return true;
      return roles.some((role) => session.user.roles.includes(role));
    },
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      settings: session?.settings ?? null,
      organizationName,
      isLoading,
      login,
      logout,
      changePassword,
      refreshSession,
      hasAnyRole,
    }),
    [
      session,
      organizationName,
      isLoading,
      login,
      logout,
      changePassword,
      refreshSession,
      hasAnyRole,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth deve ser utilizado dentro de AuthProvider.");
  }
  return ctx;
}
