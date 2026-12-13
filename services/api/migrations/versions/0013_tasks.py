"""tasks: posts become one type of task

Revision ID: 0013
Revises: 0012
"""
import sqlalchemy as sa
from alembic import op

revision = '0013'
down_revision = '0012'
branch_labels = None
depends_on = None

SOCIAL_TYPE = 'a3f1c0de-0000-4000-8000-000000000001'
# Fixed ids, so every installation starts with the same types.
TYPES = [
    (SOCIAL_TYPE, 'Social media post', True),
    ('a3f1c0de-0000-4000-8000-000000000002', 'Boat maintenance', False),
    ('a3f1c0de-0000-4000-8000-000000000003', 'Paperwork', False),
    ('a3f1c0de-0000-4000-8000-000000000004', 'Errand', False),
    ('a3f1c0de-0000-4000-8000-000000000005', 'Other', False),
]


def upgrade() -> None:
    op.create_table('task_types',
    sa.Column('name', sa.String(length=60), nullable=False),
    sa.Column('social', sa.Boolean(), nullable=False),
    sa.Column('hidden', sa.Boolean(), nullable=False),
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('device_id', sa.Uuid(), nullable=True),
    sa.Column('server_seq', sa.BigInteger(), nullable=False),
    sa.ForeignKeyConstraint(['device_id'], ['devices.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_task_types_server_seq'), 'task_types', ['server_seq'], unique=False)
    for order, (type_id, name, social) in enumerate(TYPES):
        # Created a second apart, so the list keeps this order.
        op.execute(sa.text(
            "INSERT INTO task_types (id, name, social, hidden, created_at, updated_at, server_seq) VALUES "
            "(CAST(:id AS uuid), :name, :social, false, now() + make_interval(secs => :order), now(), nextval('sync_seq'))"
        ).bindparams(id=type_id, name=name, social=social, order=order))

    op.add_column('posts', sa.Column('title', sa.String(length=200), nullable=True))
    op.add_column('posts', sa.Column('type_id', sa.Uuid(), nullable=True))
    op.add_column('posts', sa.Column('origin', sa.String(length=20), nullable=True))
    # A new change number too, so phones that already have these posts fetch them again.
    op.execute(sa.text(
        "UPDATE posts SET title = 'Social media post', type_id = CAST(:id AS uuid), origin = 'back_office', server_seq = nextval('sync_seq')"
    ).bindparams(id=SOCIAL_TYPE))
    for column in ('title', 'type_id', 'origin'):
        op.alter_column('posts', column, nullable=False)


def downgrade() -> None:
    op.drop_column('posts', 'origin')
    op.drop_column('posts', 'type_id')
    op.drop_column('posts', 'title')
    op.drop_index(op.f('ix_task_types_server_seq'), table_name='task_types')
    op.drop_table('task_types')
