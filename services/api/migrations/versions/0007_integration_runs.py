"""integration runs

Revision ID: 0007
Revises: 0006
"""
import sqlalchemy as sa
from alembic import op


revision = '0007'
down_revision = '0006'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('integration_runs',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('source', sa.String(length=30), nullable=False),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('ok', sa.Boolean(), nullable=False),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('created', sa.Integer(), nullable=False),
    sa.Column('updated', sa.Integer(), nullable=False),
    sa.Column('cancelled', sa.Integer(), nullable=False),
    sa.Column('unchanged', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_integration_runs_source'), 'integration_runs', ['source'], unique=False)
    op.create_index(op.f('ix_integration_runs_started_at'), 'integration_runs', ['started_at'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_integration_runs_started_at'), table_name='integration_runs')
    op.drop_index(op.f('ix_integration_runs_source'), table_name='integration_runs')
    op.drop_table('integration_runs')
