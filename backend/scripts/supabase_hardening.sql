-- =============================================================================
-- Vianney — Hardening PostgreSQL / Supabase (RLS e índices de chaves estrangeiras)
-- Script 100% idempotente para execução no SQL Editor do Supabase ou via psql:
--   psql "$DATABASE_URL" -f backend/scripts/supabase_hardening.sql
-- =============================================================================

BEGIN;

-- 1. Habilitar Row Level Security (RLS) nas 12 tabelas de domínio
--    Sem policies permissivas para anon/authenticated, PostgREST bloqueia tudo
--    por padrão enquanto o backend (role postgres / owner) mantém acesso total.
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.request_timeline ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

-- Habilitar RLS também em alembic_version (impede leitura externa via PostgREST)
DO $$
BEGIN
    IF to_regclass('public.alembic_version') IS NOT NULL THEN
        EXECUTE 'ALTER TABLE public.alembic_version ENABLE ROW LEVEL SECURITY';
    END IF;
END $$;

-- 2. Revogar privilégios diretos de anon e authenticated no schema public
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
        REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    END IF;
END $$;

-- 3. Criar índices em todas as chaves estrangeiras sem índice
CREATE INDEX IF NOT EXISTS ix_departments_manager_user_id
    ON public.departments (manager_user_id);

CREATE INDEX IF NOT EXISTS ix_users_department_id
    ON public.users (department_id);

CREATE INDEX IF NOT EXISTS ix_purchase_requests_department_id
    ON public.purchase_requests (department_id);

CREATE INDEX IF NOT EXISTS ix_purchase_requests_assigned_buyer_id
    ON public.purchase_requests (assigned_buyer_id);

CREATE INDEX IF NOT EXISTS ix_purchase_requests_purchased_by_id
    ON public.purchase_requests (purchased_by_id);

CREATE INDEX IF NOT EXISTS ix_purchase_requests_received_confirmed_by_id
    ON public.purchase_requests (received_confirmed_by_id);

CREATE INDEX IF NOT EXISTS ix_request_quotes_uploaded_by_id
    ON public.request_quotes (uploaded_by_id);

CREATE INDEX IF NOT EXISTS ix_request_approvals_decided_by_id
    ON public.request_approvals (decided_by_id);

CREATE INDEX IF NOT EXISTS ix_request_timeline_actor_user_id
    ON public.request_timeline (actor_user_id);

CREATE INDEX IF NOT EXISTS ix_purchase_requests_catalog_item_id
    ON public.purchase_requests (catalog_item_id);

CREATE INDEX IF NOT EXISTS ix_catalog_items_category_id
    ON public.catalog_items (category_id);

CREATE INDEX IF NOT EXISTS ix_stock_lots_catalog_item_id
    ON public.stock_lots (catalog_item_id);

CREATE INDEX IF NOT EXISTS ix_stock_lots_request_id
    ON public.stock_lots (request_id);

CREATE INDEX IF NOT EXISTS ix_stock_lots_created_by_id
    ON public.stock_lots (created_by_id);

CREATE INDEX IF NOT EXISTS ix_stock_lots_fefo
    ON public.stock_lots (catalog_item_id, expiry_date, id);

CREATE INDEX IF NOT EXISTS ix_stock_movements_catalog_item_id
    ON public.stock_movements (catalog_item_id);

CREATE INDEX IF NOT EXISTS ix_stock_movements_lot_id
    ON public.stock_movements (lot_id);

CREATE INDEX IF NOT EXISTS ix_stock_movements_request_id
    ON public.stock_movements (request_id);

CREATE INDEX IF NOT EXISTS ix_stock_movements_actor_user_id
    ON public.stock_movements (actor_user_id);

CREATE INDEX IF NOT EXISTS ix_stock_movements_item_created
    ON public.stock_movements (catalog_item_id, created_at);

COMMIT;
