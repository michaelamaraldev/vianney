import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../contexts/AuthContext";
import { ApiError } from "../lib/api";
import { AlertBox, Button, Card, Input, Label } from "../components/ui/primitives";

export function ForceChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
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
    <div className="flex min-h-screen flex-col bg-[#F7FAFB]">
      {/* Faixa superior institucional de 3px */}
      <div
        className="h-[3px] w-full bg-gradient-to-r from-[#1EA7B4] via-[#147E89] to-[#0A1033]"
        aria-hidden="true"
      />

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="mx-auto w-full max-w-lg vianney-fade-up">
          {/* Identidade discreta no topo */}
          <div className="mb-5 flex items-center justify-center gap-3">
            <img
              src="/vianney-logo.png"
              alt="Associação de Assistência Social São João Vianney"
              className="h-11 w-11 rounded-xl border border-slate-200/80 bg-white p-1 object-contain shadow-[0_1px_2px_rgba(10,16,51,0.06)]"
            />
            <div className="text-left">
              <p className="font-display text-base font-bold leading-tight text-[#0A1033]">
                Pedidos de Compra
              </p>
              <p className="text-xs font-medium text-slate-600">
                Associação de Assistência Social São João Vianney
              </p>
            </div>
          </div>

          <Card className="p-7 sm:p-8">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#EBF7F8] text-[#147E89]">
                  <KeyRound className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <h1 className="font-display text-xl font-bold text-[#0A1033]">
                    Crie sua nova senha pessoal
                  </h1>
                  <p className="mt-0.5 text-base text-slate-600">
                    Olá, <strong className="text-[#0A1033]">{user?.full_name}</strong> ({user?.username})
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={() => void logout()}
                className="shrink-0 px-3.5 text-sm"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sair</span>
              </Button>
            </div>

            <div className="mb-5">
              <AlertBox tone="info" title="Primeiro acesso ou senha redefinida">
                Para sua segurança, escolha agora uma senha fácil de você lembrar (com pelo menos 6 letras ou números) antes de continuar.
              </AlertBox>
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
                  placeholder="Digite a senha que você acabou de usar para entrar"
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

              <div className="pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowPasswords((prev) => !prev)}
                  className="w-full"
                >
                  {showPasswords ? (
                    <>
                      <EyeOff className="h-5 w-5" aria-hidden="true" />
                      <span>Ocultar senhas digitadas</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-5 w-5" aria-hidden="true" />
                      <span>Mostrar senhas digitadas para conferir</span>
                    </>
                  )}
                </Button>
              </div>

              <Button
                type="submit"
                className="w-full min-h-12 text-base"
                isLoading={isSubmitting}
                loadingText="Salvando nova senha..."
              >
                <span>Salvar nova senha e entrar</span>
              </Button>
            </form>
          </Card>
        </div>
      </main>
    </div>
  );
}
