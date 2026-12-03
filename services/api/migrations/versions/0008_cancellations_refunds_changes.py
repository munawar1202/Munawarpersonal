"""cancellations refunds changes

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op


revision = '0008'
down_revision = '0007'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('charter_events',
    sa.Column('charter_id', sa.Uuid(), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('reason', sa.String(length=100), nullable=False),
    sa.Column('note', sa.Text(), nullable=False),
    sa.Column('from_start', sa.DateTime(timezone=True), nullable=True),
    sa.Column('to_start', sa.DateTime(timezone=True), nullable=True),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('by', sa.String(length=20), nullable=False),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('device_id', sa.Uuid(), nullable=True),
    sa.Column('server_seq', sa.BigInteger(), nullable=False),
    sa.ForeignKeyConstraint(['device_id'], ['devices.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_charter_events_at'), 'charter_events', ['at'], unique=False)
    op.create_index(op.f('ix_charter_events_charter_id'), 'charter_events', ['charter_id'], unique=False)
    op.create_index(op.f('ix_charter_events_server_seq'), 'charter_events', ['server_seq'], unique=False)
    op.add_column('charters', sa.Column('cancel_reason', sa.String(length=100), server_default='', nullable=False))
    op.add_column('charters', sa.Column('cancel_note', sa.Text(), server_default='', nullable=False))
    op.add_column('charters', sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('payments', sa.Column('note', sa.Text(), server_default='', nullable=False))
    op.add_column('payments', sa.Column('photo_id', sa.Uuid(), nullable=True))


def downgrade() -> None:
    op.drop_column('payments', 'photo_id')
    op.drop_column('payments', 'note')
    op.drop_column('charters', 'cancelled_at')
    op.drop_column('charters', 'cancel_note')
    op.drop_column('charters', 'cancel_reason')
    op.drop_index(op.f('ix_charter_events_server_seq'), table_name='charter_events')
    op.drop_index(op.f('ix_charter_events_charter_id'), table_name='charter_events')
    op.drop_index(op.f('ix_charter_events_at'), table_name='charter_events')
    op.drop_table('charter_events')
