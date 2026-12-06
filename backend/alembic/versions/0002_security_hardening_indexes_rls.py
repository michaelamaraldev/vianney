"""Security hardening: missing FK indexes and PostgreSQL/Supabase RLS

Revision ID: 0002_security_hardening_indexes_rls
Revises: 0001_initial_schema
Create Date: 2026-12-08 22:05:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = "0002_security_hardening_indexes_rls"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

FK_INDEXES: tuple[tuple[str, str, list[str]], ...] = (
    ("ix_departments_manager_user_id", "departments", ["manager_user_id"]),
    ("ix_users_department_id", "users", ["department_id"]),
    ("ix_purchase_requests_department_id", "purchase_requests", ["department_id"]),
    ("ix_purchase_requests_assigned_buyer_id", "purchase_requests", ["assigned_buyer_id"]),
    ("ix_purchase_requests_purchased_by_id", "purchase_requests", ["purchased_by_id"]),
    ("ix_purchase_requests_received_confirmed_by_id", "purchase_requests", ["received_confirmed_by_id"]),
    ("ix_request_quotes_uploaded_by_id", "request_quotes", ["uploaded_by_id"]),
    ("ix_request_approvals_decided_by_id", "request_approvals", ["decided_by_id"]),
    ("ix_request_timeline_actor_user_id", "request_timeline", ["actor_user_id"]),
)

RLS_TABLES: tuple[str, ...] = (
    "departments",
    "users",
    "user_roles",
    "categories",
    "purchase_requests",
    "request_quotes",
    "request_approvals",
    "request_timeline",
    "system_settings",
)


def upgrade() -> None:
    for index_name, table_name, columns in FK_INDEXES:
        op.create_index(index_name, table_name, columns, unique=False, if_not_exists=True)

    if op.get_bind().dialect.name == "postgresql":
        for table_name in RLS_TABLES:
            op.execute(f"ALTER TABLE public.{table_name} ENABLE ROW LEVEL SECURITY")

        op.execute(
            """
            DO $$
            BEGIN
                IF to_regclass('public.alembic_version') IS NOT NULL THEN
                    EXECUTE 'ALTER TABLE public.alembic_version ENABLE ROW LEVEL SECURITY';
                END IF;
            END $$;
            """
        )

        op.execute(
            """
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
            """
        )


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            """
            DO $$
            BEGIN
                IF to_regclass('public.alembic_version') IS NOT NULL THEN
                    EXECUTE 'ALTER TABLE public.alembic_version DISABLE ROW LEVEL SECURITY';
                END IF;
            END $$;
            """
        )
        for table_name in reversed(RLS_TABLES):
            op.execute(f"ALTER TABLE public.{table_name} DISABLE ROW LEVEL SECURITY")

    for index_name, table_name, _ in reversed(FK_INDEXES):
        op.drop_index(index_name, table_name=table_name, if_exists=True)
