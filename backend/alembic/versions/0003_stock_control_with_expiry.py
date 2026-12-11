"""Stock control with catalog items, FEFO lots, expiry tracking, and movements

Revision ID: 0003_stock_control_with_expiry
Revises: 0002_security_hardening_indexes_rls
Create Date: 2026-12-10 21:30:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_stock_control_with_expiry"
down_revision: Union[str, None] = "0002_security_hardening_indexes_rls"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NEW_RLS_TABLES: tuple[str, ...] = (
    "catalog_items",
    "stock_lots",
    "stock_movements",
)


def upgrade() -> None:
    op.create_table(
        "catalog_items",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("category_id", sa.Integer(), nullable=False),
        sa.Column("default_unit", sa.String(length=20), nullable=False, server_default="un"),
        sa.Column("tracks_expiry", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("min_stock_quantity", sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["category_id"], ["categories.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("name"),
    )
    op.create_index("ix_catalog_items_category_id", "catalog_items", ["category_id"], unique=False)

    op.create_table(
        "stock_lots",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("catalog_item_id", sa.Integer(), nullable=False),
        sa.Column("initial_quantity", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("current_quantity", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("expiry_date", sa.Date(), nullable=True),
        sa.Column("source", sa.String(length=32), nullable=False),
        sa.Column("request_id", sa.Integer(), nullable=True),
        sa.Column("notes", sa.String(length=500), nullable=True),
        sa.Column("created_by_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["catalog_item_id"], ["catalog_items.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["request_id"], ["purchase_requests.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_stock_lots_catalog_item_id", "stock_lots", ["catalog_item_id"], unique=False)
    op.create_index("ix_stock_lots_request_id", "stock_lots", ["request_id"], unique=False)
    op.create_index("ix_stock_lots_created_by_id", "stock_lots", ["created_by_id"], unique=False)
    op.create_index(
        "ix_stock_lots_fefo",
        "stock_lots",
        ["catalog_item_id", "expiry_date", "id"],
        unique=False,
    )

    op.create_table(
        "stock_movements",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("catalog_item_id", sa.Integer(), nullable=False),
        sa.Column("lot_id", sa.Integer(), nullable=True),
        sa.Column("movement_type", sa.String(length=32), nullable=False),
        sa.Column("quantity", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=True),
        sa.Column("request_id", sa.Integer(), nullable=True),
        sa.Column("actor_user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["catalog_item_id"], ["catalog_items.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["lot_id"], ["stock_lots.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["request_id"], ["purchase_requests.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_stock_movements_catalog_item_id",
        "stock_movements",
        ["catalog_item_id"],
        unique=False,
    )
    op.create_index("ix_stock_movements_lot_id", "stock_movements", ["lot_id"], unique=False)
    op.create_index(
        "ix_stock_movements_request_id",
        "stock_movements",
        ["request_id"],
        unique=False,
    )
    op.create_index(
        "ix_stock_movements_actor_user_id",
        "stock_movements",
        ["actor_user_id"],
        unique=False,
    )
    op.create_index(
        "ix_stock_movements_item_created",
        "stock_movements",
        ["catalog_item_id", "created_at"],
        unique=False,
    )

    with op.batch_alter_table("purchase_requests") as batch_op:
        batch_op.create_foreign_key(
            "fk_purchase_requests_catalog_item_id",
            "catalog_items",
            ["catalog_item_id"],
            ["id"],
            ondelete="SET NULL",
        )
    op.create_index(
        "ix_purchase_requests_catalog_item_id",
        "purchase_requests",
        ["catalog_item_id"],
        unique=False,
        if_not_exists=True,
    )

    if op.get_bind().dialect.name == "postgresql":
        for table_name in NEW_RLS_TABLES:
            op.execute(f"ALTER TABLE public.{table_name} ENABLE ROW LEVEL SECURITY")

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
        for table_name in reversed(NEW_RLS_TABLES):
            op.execute(f"ALTER TABLE public.{table_name} DISABLE ROW LEVEL SECURITY")

    op.drop_index(
        "ix_purchase_requests_catalog_item_id",
        table_name="purchase_requests",
        if_exists=True,
    )
    with op.batch_alter_table("purchase_requests") as batch_op:
        batch_op.drop_constraint("fk_purchase_requests_catalog_item_id", type_="foreignkey")

    op.drop_index("ix_stock_movements_item_created", table_name="stock_movements")
    op.drop_index("ix_stock_movements_actor_user_id", table_name="stock_movements")
    op.drop_index("ix_stock_movements_request_id", table_name="stock_movements")
    op.drop_index("ix_stock_movements_lot_id", table_name="stock_movements")
    op.drop_index("ix_stock_movements_catalog_item_id", table_name="stock_movements")
    op.drop_table("stock_movements")

    op.drop_index("ix_stock_lots_fefo", table_name="stock_lots")
    op.drop_index("ix_stock_lots_created_by_id", table_name="stock_lots")
    op.drop_index("ix_stock_lots_request_id", table_name="stock_lots")
    op.drop_index("ix_stock_lots_catalog_item_id", table_name="stock_lots")
    op.drop_table("stock_lots")

    op.drop_index("ix_catalog_items_category_id", table_name="catalog_items")
    op.drop_table("catalog_items")
