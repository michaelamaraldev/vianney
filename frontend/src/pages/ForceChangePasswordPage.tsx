import { useState, type FormEvent } from "react";
import { Eye, EyeOff, LogOut } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import { useAuth } from "../contexts/AuthContext";
import { ApiError } from "../lib/api";
import { AlertBox, Button, Card, Input, Label } from "../components/ui/primitives";

export function ForceChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const shouldReduceMotion = useReducedMotion();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setErrorMessage("Preencha todos os três campos abaixo.");
      return;
    }

    if (newPassword.trim().length < 6) {
      setErrorMessage("Sua nova senha precisa ter pelo menos 6 caracteres.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("A confirmação da nova senha não confere. Digite novamente.");
      return;
    }

    setIsSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      toast.success("Nova senha salva com sucesso!");
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Não foi possível salvar a nova senha. Tente novamente.");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAFAFA] px-4 py-10">
      <div className="mb-7 flex flex-col items-center">
        <img
          src="/vianney-logo.png"
          alt="Associação de Assistência Social São João Vianney"
          className="h-16 w-auto object-contain sm:h-20"
        />
      </div>

      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
        animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-[440px]"
      >
        <Card className="p-7 sm:p-8">
          <div className="mb-6 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="font-display text-xl font-semibold tracking-tight text-[#0A1033]">
                Crie sua nova senha
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Olá, <span className="font-medium text-[#0A1033]">{user?.full_name}</span> ({user?.username}). Escolha uma senha pessoal de pelo menos 6 caracteres para continuar.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={() => void logout()}
              className="min-h-8 shrink-0 px-3 py-1.5 text-xs"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sair</span>
            </Button>
          </div>

          {errorMessage && (
            <div className="mb-5">
              <AlertBox tone="error" title="Atenção">
                {errorMessage}
              </AlertBox>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <Label htmlFor="currentPassword" required>
                Senha provisória (atual)
              </Label>
              <Input
                id="currentPassword"
                type={showPasswords ? "text" : "password"}
                autoComplete="current-password"
                autoFocus
                placeholder="Digite a senha usada para entrar"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div>
              <Label htmlFor="newPassword" required>
                Nova senha (mínimo 6 caracteres)
              </Label>
              <Input
                id="newPassword"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Escolha sua nova senha"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div>
              <Label htmlFor="confirmPassword" required>
                Repita a nova senha
              </Label>
              <Input
                id="confirmPassword"
                type={showPasswords ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Digite novamente a nova senha"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-[color,background-color] duration-150 hover:bg-slate-100 hover:text-[#0A1033] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E89] disabled:opacity-50"
              >
                {showPasswords ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ocultar senhas</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mostrar senhas</span>
                  </>
                )}
              </button>
            </div>

            <div className="pt-1">
              <Button
                type="submit"
                className="min-h-11 w-full"
                isLoading={isSubmitting}
                loadingText="Salvando nova senha..."
              >
                <span>Salvar nova senha e entrar</span>
              </Button>
            </div>
          </form>
        </Card>
      </motion.div>

      <footer className="mt-8 text-center text-xs text-slate-400">
        Associação de Assistência Social São João Vianney · Desde 1957 · Campinas - SP
      </footer>
    </div>
  );
}
