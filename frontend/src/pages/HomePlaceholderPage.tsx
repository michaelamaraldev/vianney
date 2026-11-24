import { useEffect, useState } from "react";
import { CheckCircle2, FolderKanban, PlusCircle } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { api, ApiError } from "../lib/api";
import type { Category } from "../types/api";
import { AlertBox, Badge, Button, Card } from "../components/ui/primitives";

interface SectionPageProps {
  title: string;
  subtitle: string;
  sectionKey: "mine" | "approve" | "buy" | "reports" | "admin";
}

export function HomePlaceholderPage({
  title,
  subtitle,
  sectionKey,
}: SectionPageProps) {
  const { user, settings } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoadingCats, setIsLoadingCats] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showNextSprintNotice, setShowNextSprintNotice] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setIsLoadingCats(true);
      setError(null);
      try {
        const list = await api.listCategories();
        if (active) setCategories(list);
      } catch (err) {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Erro ao carregar categorias ativas.",
          );
        }
      } finally {
        if (active) setIsLoadingCats(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
          <p className="mt-1 text-base text-slate-600">{subtitle}</p>
        </div>

        <Button
          type="button"
          onClick={() => setShowNextSprintNotice(true)}
          className="text-base"
        >
          <PlusCircle className="h-5 w-5" aria-hidden="true" />
          <span>+ Fazer Novo Pedido de Compra</span>
        </Button>
      </div>

      {showNextSprintNotice && (
        <AlertBox tone="info" title="Estrutura inicial concluída">
          A autenticação, perfis de acesso e banco de dados já estão funcionando! O formulário completo de abertura e o fluxo de pedidos serão adicionados na próxima etapa.
        </AlertBox>
      )}

      {error && (
        <AlertBox tone="error" title="Falha ao consultar API">
          {error}
        </AlertBox>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center gap-2.5">
            <FolderKanban className="h-6 w-6 text-teal-700" aria-hidden="true" />
            <h2 className="text-lg font-bold text-slate-900">
              Categorias de Produto Ativas no Banco ({categories.length})
            </h2>
          </div>

          {isLoadingCats ? (
            <p className="text-base text-slate-600">Carregando categorias...</p>
          ) : (
            <ul className="space-y-2.5">
              {categories.map((cat) => (
                <li
                  key={cat.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3"
                >
                  <p className="font-semibold text-slate-900">{cat.name}</p>
                  {cat.description && (
                    <p className="text-sm text-slate-600">{cat.description}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="mb-4 flex items-center gap-2.5">
            <CheckCircle2 className="h-6 w-6 text-emerald-700" aria-hidden="true" />
            <h2 className="text-lg font-bold text-slate-900">
              Status da Sessão e Regras Ativas ({sectionKey.toUpperCase()})
            </h2>
          </div>

          <dl className="space-y-3 text-base">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Usuário autenticado:</dt>
              <dd className="font-semibold text-slate-900">{user?.username}</dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Modo de aprovação:</dt>
              <dd>
                <Badge tone="teal">
                  {settings?.approval_flow_mode === "SINGLE"
                    ? "1 Etapa Única"
                    : "2 Etapas (Coordenação -> Financeiro)"}
                </Badge>
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="text-slate-600">Orçamento na abertura:</dt>
              <dd>
                <Badge tone="neutral">
                  {settings?.require_quote_on_create === "NONE"
                    ? "Opcional (Flexível)"
                    : settings?.require_quote_on_create}
                </Badge>
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">Departamentos no pedido:</dt>
              <dd>
                <Badge tone={settings?.enable_departments ? "green" : "neutral"}>
                  {settings?.enable_departments ? "Ativado" : "Oculto no MVP"}
                </Badge>
              </dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
