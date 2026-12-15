"""帳號救援欄位。"""
from alembic import op
import sqlalchemy as sa

revision = "f8b9c0d1e2f3"
down_revision = "b9d0e1f2a3b4"
branch_labels = None
depends_on = None

def upgrade():
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("users")}
    if "recovery_code_hash" not in columns:
        op.add_column("users", sa.Column("recovery_code_hash", sa.Text(), nullable=True, unique=True))
    if "token_version" not in columns:
        op.add_column("users", sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"))

def downgrade():
    op.drop_column("users", "token_version")
    op.drop_column("users", "recovery_code_hash")
