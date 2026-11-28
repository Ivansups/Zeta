"""unique group per university

Revision ID: 20261128_f2a3b4c5d6e7
Revises: 20261128_e1f2a3b4c5d6
Create Date: 2026-11-28 11:45:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261128_f2a3b4c5d6e7"
down_revision: str | Sequence[str] | None = "20261128_e1f2a3b4c5d6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_index("ix_groups_name", table_name="groups")
    op.create_index(op.f("ix_groups_name"), "groups", ["name"], unique=False)
    op.create_unique_constraint(
        "uq_groups_university_name",
        "groups",
        ["university", "name"],
        postgresql_nulls_not_distinct=True,
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("uq_groups_university_name", "groups", type_="unique")
    op.drop_index(op.f("ix_groups_name"), table_name="groups")
    op.create_index("ix_groups_name", "groups", ["name"], unique=True)
