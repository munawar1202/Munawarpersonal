"""authenticator optional

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op


revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column('admin_users', 'totp_secret',
               existing_type=sa.VARCHAR(length=64),
               nullable=True)


def downgrade() -> None:
    op.alter_column('admin_users', 'totp_secret',
               existing_type=sa.VARCHAR(length=64),
               nullable=False)
