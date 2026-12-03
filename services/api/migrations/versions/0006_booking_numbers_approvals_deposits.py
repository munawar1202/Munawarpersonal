"""booking numbers approvals deposits

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op


revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('charters', sa.Column('booking_ref', sa.String(length=100), server_default='', nullable=False))
    op.add_column('expenses', sa.Column('approval', sa.String(length=20), nullable=True))
    op.add_column('expenses', sa.Column('approval_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('payments', sa.Column('deposited_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('payments', 'deposited_at')
    op.drop_column('expenses', 'approval_at')
    op.drop_column('expenses', 'approval')
    op.drop_column('charters', 'booking_ref')
