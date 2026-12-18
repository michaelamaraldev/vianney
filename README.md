# Sistema Vianney

Sistema web interno de pedidos de compra e controle de estoque desenvolvido como atividade extensionista do curso de Análise e Desenvolvimento de Sistemas (UNINTER) para a Associação de Assistência Social São João Vianney.

O objetivo do projeto é substituir controles manuais em planilhas e mensagens soltas por um fluxo organizado e rastreável, pensado para uso direto no dia a dia da secretaria e da equipe de compras, rodando com baixo custo de manutenção.

## O que o sistema faz

- **Pedidos de compra**: abertura de pedidos com categoria, quantidade, urgência e anexo de orçamento (PDF ou imagem, com compressão automática no navegador), além de atalhos para repetir pedidos anteriores e compartilhar o resumo pelo WhatsApp.
- **Aprovação e compras**: fluxo configurável em 1 ou 2 etapas (Coordenação e Financeiro), filas separadas para aprovação (`/para-aprovar`) e compras (`/para-comprar`), registro de fornecedor/valor pago, histórico de status e confirmação de recebimento.
- **Estoque por lotes e validade (FEFO)**: catálogo de itens com estoque mínimo, entrada direta a partir de pedidos entregues ou inventário manual, alertas de vencimento e baixa automática priorizando os lotes que vencem primeiro (*First Expired, First Out*).
- **Administração e relatórios**: controle de acesso por perfis (`SOLICITANTE`, `APROVADOR`, `COMPRADOR`, `ADMIN`), gestão de usuários com troca obrigatória de senha no primeiro acesso, cadastro de categorias/departamentos, notificações automáticas por e-mail (Brevo, Resend ou SMTP) e exportação de relatórios em CSV compatível com Excel em português.

## Tecnologias utilizadas

- **Backend**: Python 3.12+ (Docker em Python 3.13), FastAPI, SQLAlchemy, Alembic, SQLite (desenvolvimento), PostgreSQL (produção), `uv` e Pytest.
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Motion, Three.js (emblema 3D na tela de login com fallback 2D), Lucide Icons e Sonner.
- **Infraestrutura e qualidade**: Docker (build multi-stage servindo API e frontend juntos), Supabase Storage (anexos privados em produção), Render (`render.yaml`) e GitHub Actions (build, testes e checagem de segurança).

## Estrutura do projeto

```text
.
├── backend/
│   ├── alembic/                  # Migrações do banco de dados
│   ├── app/                      # Rotas FastAPI, modelos, schemas, serviços e seed
│   ├── scripts/
│   │   └── supabase_hardening.sql
│   ├── tests/                    # Testes automatizados (Pytest)
│   └── pyproject.toml
├── frontend/
│   ├── public/                   # Assets estáticos
│   ├── src/                      # Páginas, componentes, contexto de auth e API client
│   └── package.json
├── scripts/
│   └── dev.ps1                   # Atalho para subir backend e frontend no Windows
├── .github/workflows/            # CI (build e testes) e checagens de segurança
├── .env.example                  # Exemplo de variáveis de ambiente
├── Dockerfile
├── docker-compose.yml
└── render.yaml
```

## Como rodar localmente

### 1. Manual (Linux, macOS ou Windows)

Backend:

```bash
cd backend
uv sync
uv run alembic upgrade head
uv run python -m app.seed --with-demo-users
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Frontend (em outro terminal):

```bash
cd frontend
npm install
npm run dev
```

O frontend sobe em `http://localhost:5173` e a documentação interativa da API em `http://127.0.0.1:8000/api/docs`.

No Windows, também é possível subir os dois juntos executando `.\scripts\dev.ps1` na raiz do projeto.

### 2. Via Docker Compose

```bash
docker compose up -d --build
```

A aplicação completa (interface + API) fica disponível em `http://localhost:8000`, com banco SQLite e uploads locais salvos em `./docker-data`.

### Usuários de demonstração (somente ambiente local)

Ao executar o seed com `--with-demo-users`, são criados usuários fictícios para testar cada perfil localmente:

| Usuário | Senha local | Perfis |
| :--- | :--- | :--- |
| `admin` | `admin123` | `ADMIN`, `SOLICITANTE`, `APROVADOR`, `COMPRADOR` |
| `maria.silva` | `123456` | `SOLICITANTE` |
| `carlos.coord` | `123456` | `SOLICITANTE`, `APROVADOR` |
| `ana.compras` | `123456` | `SOLICITANTE`, `COMPRADOR` |

## Testes e build

```bash
# Backend
cd backend
uv run pytest -v

# Frontend (checagem TypeScript + build)
cd frontend
npm run build
```

## Configuração e deploy

Todas as variáveis de ambiente suportadas (banco PostgreSQL, chave de sessão, Supabase Storage e envio opcional de e-mails via Brevo, Resend ou SMTP) estão documentadas em [`.env.example`](./.env.example).

Para produção, o projeto usa o `Dockerfile` multi-stage junto com [`render.yaml`](./render.yaml) (Web Service Docker) conectado a um banco PostgreSQL e bucket privado `quotes` no Supabase.

## Autor

Michael Amaral — Análise e Desenvolvimento de Sistemas (UNINTER).
