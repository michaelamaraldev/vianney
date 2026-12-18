import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useAuth } from "../contexts/AuthContext";
import { ApiError } from "../lib/api";
import { AlertBox, Button, Card, Input, Label } from "../components/ui/primitives";
import { VianneyEmblem3D } from "../components/ui/VianneyEmblem3D";

export function LoginPage() {
  const { login } = useAuth();
  const shouldReduceMotion = useReducedMotion();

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
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAFAFA] px-4 py-10">
      <div className="mb-7 flex flex-col items-center text-center">
        <VianneyEmblem3D
          size={140}
          title="Passe o mouse ou arraste para girar em 3D"
        />
        <p className="mt-2.5 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
          Associação de Assistência Social
        </p>
        <p className="mt-0.5 font-display text-xl font-semibold tracking-tight text-[#0A1033]">
          São João Vianney
        </p>
      </div>

      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
        animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-[400px]"
      >
        <Card className="p-7 sm:p-8">
          <div className="mb-6">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#0A1033]">
              Entrar
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Digite seu usuário e senha para acessar.
            </p>
          </div>

          {errorMessage && (
            <div className="mb-5">
              <AlertBox tone="error" title="Não foi possível entrar">
                {errorMessage}
              </AlertBox>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <Label htmlFor="username" required>
                Usuário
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
                Senha
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Digite sua senha"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                  className="pr-24"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={isSubmitting}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute right-1.5 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-[color,background-color] duration-150 hover:bg-slate-100 hover:text-[#0A1033] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89] disabled:opacity-50"
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ocultar</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mostrar</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="pt-1">
              <Button
                type="submit"
                className="min-h-11 w-full"
                isLoading={isSubmitting}
                loadingText="Entrando..."
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Entrar</span>
              </Button>
            </div>
          </form>

          <p className="mt-5 text-center text-xs leading-relaxed text-slate-500">
            Esqueceu sua senha? Solicite uma senha temporária à Administração.
          </p>
        </Card>
      </motion.div>

      <footer className="mt-8 space-y-1 text-center text-xs text-slate-400">
        <p>Associação de Assistência Social São João Vianney · Desde 1957 · Campinas - SP</p>
        <p>© 2026 Michael Amaral — Todos os direitos reservados.</p>
      </footer>
    </div>
  );
}
