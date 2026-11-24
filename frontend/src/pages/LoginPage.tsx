import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LogIn, PackageCheck } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { ApiError } from "../lib/api";
import { AlertBox, Button, Card, Input, Label } from "../components/ui/primitives";

export function LoginPage() {
  const { login, organizationName } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (!username.trim() || !password) {
      setErrorMessage("Preencha seu usuário e sua senha para entrar.");
      return;
    }

    setIsSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Não foi possível entrar agora. Tente novamente.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-100 px-4 py-10">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
            <PackageCheck className="h-8 w-8" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">
            Pedidos de Compra
          </h1>
          <p className="mt-1 text-base font-medium text-slate-600">
            {organizationName}
          </p>
        </div>

        <Card className="p-7">
          <h2 className="mb-1 text-xl font-bold text-slate-900">
            Entrar no sistema
          </h2>
          <p className="mb-6 text-base text-slate-600">
            Digite seu usuário e senha fornecidos pela administração.
          </p>

          {errorMessage && (
            <div className="mb-5">
              <AlertBox tone="error" title="Não foi possível entrar">
                {errorMessage}
              </AlertBox>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <Label htmlFor="username" required>
                Seu usuário
              </Label>
              <Input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                autoFocus
                placeholder="Ex.: maria.silva"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div>
              <Label htmlFor="password" required>
                Sua senha
              </Label>
              <div className="flex gap-2">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Digite sua senha"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="shrink-0 px-3.5"
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="h-5 w-5" aria-hidden="true" />
                      <span>Ocultar</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-5 w-5" aria-hidden="true" />
                      <span>Mostrar</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            <Button
              type="submit"
              className="w-full text-lg"
              isLoading={isSubmitting}
              loadingText="Entrando..."
            >
              <LogIn className="h-5 w-5" aria-hidden="true" />
              <span>Entrar</span>
            </Button>
          </form>

          <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Esqueceu sua senha?</p>
            <p className="mt-0.5">
              Peça para a Administração gerar uma nova senha temporária para você em 1 minuto.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
