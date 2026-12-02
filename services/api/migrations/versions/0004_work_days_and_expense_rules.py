"""work days and expense rules

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op


revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('work_days',
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('ended_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('site', sa.String(length=100), nullable=False),
    sa.Column('start_lat', sa.Float(), nullable=True),
    sa.Column('start_lng', sa.Float(), nullable=True),
    sa.Column('end_lat', sa.Float(), nullable=True),
    sa.Column('end_lng', sa.Float(), nullable=True),
    sa.Column('notes', sa.Text(), nullable=False),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('device_id', sa.Uuid(), nullable=True),
    sa.Column('server_seq', sa.BigInteger(), nullable=False),
    sa.ForeignKeyConstraint(['device_id'], ['devices.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_work_days_day'), 'work_days', ['day'], unique=False)
    op.create_index(op.f('ix_work_days_server_seq'), 'work_days', ['server_seq'], unique=False)
    op.add_column('expenses', sa.Column('paid_by', sa.String(length=20), server_default='company', nullable=False))
    op.add_column('expenses', sa.Column('needs_approval', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('expenses', sa.Column('estimate_photo_id', sa.Uuid(), nullable=True))
    op.add_column('expenses', sa.Column('work_day_id', sa.Uuid(), nullable=True))
    op.create_index(op.f('ix_expenses_work_day_id'), 'expenses', ['work_day_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_expenses_work_day_id'), table_name='expenses')
    op.drop_column('expenses', 'work_day_id')
    op.drop_column('expenses', 'estimate_photo_id')
    op.drop_column('expenses', 'needs_approval')
    op.drop_column('expenses', 'paid_by')
    op.drop_index(op.f('ix_work_days_server_seq'), table_name='work_days')
    op.drop_index(op.f('ix_work_days_day'), table_name='work_days')
    op.drop_table('work_days')
