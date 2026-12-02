"""phone logins

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op


revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('phone_users',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('username', sa.String(length=50), nullable=False),
    sa.Column('password_hash', sa.String(length=200), nullable=False),
    sa.Column('failed_logins', sa.Integer(), nullable=False),
    sa.Column('locked_until', sa.DateTime(timezone=True), nullable=True),
    sa.Column('disabled_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('username')
    )
    op.add_column('devices', sa.Column('phone_user_id', sa.Uuid(), nullable=True))
    op.create_index(op.f('ix_devices_phone_user_id'), 'devices', ['phone_user_id'], unique=False)
    op.create_foreign_key('devices_phone_user_id_fkey', 'devices', 'phone_users', ['phone_user_id'], ['id'])


def downgrade() -> None:
    op.drop_constraint('devices_phone_user_id_fkey', 'devices', type_='foreignkey')
    op.drop_index(op.f('ix_devices_phone_user_id'), table_name='devices')
    op.drop_column('devices', 'phone_user_id')
    op.drop_table('phone_users')
