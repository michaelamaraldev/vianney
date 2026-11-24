import type { Category, SessionInfo } from "../types/api";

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
};
