import { useState, type FormEvent } from "react";
import {
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  LogIn,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { ApiError } from "../lib/api";
import { AlertBox, Button, Card, Input, Label } from "../components/ui/primitives";

const HIGHLIGHTS = [
  {
    icon: ClipboardCheck,
    title: "Pedidos transparentes",
    description: "Acompanhe cada solicitação da criação até a entrega.",
  },
  {
    icon: CheckCircle2,
    title: "Aprovação ágil",
    description: "Decisões claras com histórico e orçamentos reunidos.",
  },
  {
    icon: Boxes,
    title: "Estoque com validade",
    description: "Controle simples por lote para evitar desperdícios.",
  },
];

export function LoginPage() {
  const { login, organizationName } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const displayOrgName =
    organizationName?.trim() || "Associação de Assistência Social São João Vianney";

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
    <div className="flex min-h-screen flex-col bg-[#F7FAFB]">
      {/* Faixa superior institucional de 3px */}
      <div
        className="h-[3px] w-full bg-gradient-to-r from-[#1EA7B4] via-[#147E89] to-[#0A1033]"
        aria-hidden="true"
      />

      <div className="grid flex-1 lg:grid-cols-12">
        {/* Painel esquerdo institucional */}
        <aside className="relative flex flex-col justify-between overflow-hidden border-b border-[#1EA7B4]/20 bg-gradient-to-br from-[#F7FAFB] via-[#EBF7F8] to-[#DFF2F4] px-6 py-10 sm:px-10 lg:col-span-6 lg:border-b-0 lg:border-r lg:px-14 lg:py-14 xl:col-span-7">
          {/* Detalhes geométricos sutis */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#1EA7B4]/10 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-28 -left-20 h-80 w-80 rounded-full bg-[#0A1033]/[0.05] blur-3xl"
          />

          <div className="relative z-10 mx-auto w-full max-w-xl lg:mx-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#1EA7B4]/30 bg-white/85 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-[#0F6872] shadow-[0_1px_2px_rgba(10,16,51,0.04)]">
              <span
                className="h-2 w-2 rounded-full bg-[#1EA7B4]"
                aria-hidden="true"
              />
              <span>Sistema Interno · Pedidos de Compra</span>
            </div>

            <div className="mt-7 flex flex-col items-start gap-5 sm:flex-row sm:items-center">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-[#1EA7B4]/20 bg-white p-2.5 shadow-[0_4px_14px_-2px_rgba(10,16,51,0.08)] sm:h-24 sm:w-24">
                <img
                  src="/vianney-logo.png"
                  alt="Brasão da Associação de Assistência Social São João Vianney"
                  className="h-full w-full object-contain"
                />
              </div>
              <div>
                <h1 className="font-display text-2xl font-bold leading-snug text-[#0A1033] sm:text-3xl">
                  {displayOrgName}
                </h1>
                <p className="mt-1.5 text-base text-slate-600">
                  Desde 1957 transformando vidas com amor e solidariedade · Campinas - SP
                </p>
              </div>
            </div>

            <div className="mt-8 grid gap-3.5 sm:grid-cols-3 lg:mt-10 lg:grid-cols-1 lg:gap-4">
              {HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-start gap-3.5 rounded-xl border border-white/90 bg-white/75 p-4 shadow-[0_1px_2px_rgba(10,16,51,0.04)]"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EBF7F8] text-[#147E89]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-base font-bold text-[#0A1033]">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-sm leading-relaxed text-slate-600">
                        {item.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <p className="relative z-10 mt-8 hidden text-sm text-slate-600 lg:block">
            Ambiente exclusivo para colaboradores, coordenação, compras e administração.
          </p>
        </aside>

        {/* Painel direito: Formulário de login */}
        <main className="flex flex-col items-center justify-center px-5 py-10 sm:px-8 lg:col-span-6 lg:px-12 xl:col-span-5">
          <div className="w-full max-w-md vianney-fade-up">
            <Card className="p-7 sm:p-8">
              <div className="mb-6">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#147E89]">
                  Acesso da Equipe
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#0A1033]">
                  Entrar no sistema
                </h2>
                <p className="mt-1.5 text-base text-slate-600">
                  Digite seu usuário e senha fornecidos pela administração.
                </p>
              </div>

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
                  className="w-full min-h-12 text-base"
                  isLoading={isSubmitting}
                  loadingText="Entrando..."
                >
                  <LogIn className="h-5 w-5" aria-hidden="true" />
                  <span>Entrar</span>
                </Button>
              </form>

              <div className="mt-6 flex items-start gap-3 rounded-xl border border-slate-200/90 bg-[#F7FAFB] p-4 text-sm text-slate-700">
                <ShieldCheck
                  className="mt-0.5 h-5 w-5 shrink-0 text-[#147E89]"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-[#0A1033]">Esqueceu sua senha?</p>
                  <p className="mt-0.5 leading-relaxed text-slate-600">
                    Peça para a Administração gerar uma nova senha temporária para você em 1 minuto.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </main>
      </div>
    </div>
  );
}
