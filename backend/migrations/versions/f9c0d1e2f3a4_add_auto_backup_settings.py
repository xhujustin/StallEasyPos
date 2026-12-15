"""自動備份設定。"""
from alembic import op
import sqlalchemy as sa

revision = "f9c0d1e2f3a4"
down_revision = "f8b9c0d1e2f3"
branch_labels = None
depends_on = None

def upgrade():
    bind = op.get_bind()
    if not sa.inspect(bind).has_table("auto_backup_settings"):
        op.create_table("auto_backup_settings",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("interval_code", sa.Text(), nullable=False, server_default="daily"),
            sa.Column("next_run_at", sa.DateTime(timezone=True)),
            sa.Column("last_run_at", sa.DateTime(timezone=True)),
            sa.Column("last_error", sa.Text()))
    op.execute("INSERT INTO auto_backup_settings (id) VALUES (1) ON CONFLICT DO NOTHING")

def downgrade():
    op.drop_table("auto_backup_settings")
