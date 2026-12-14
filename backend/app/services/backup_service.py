"""資料庫 JSON 快照與保留現有資料的補回作業。"""
import json
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import JSON, MetaData, bindparam, select, text
from sqlalchemy.exc import StatementError
from pydantic import TypeAdapter
from app.core.database import engine

MAX_BYTES = 20 * 1024 * 1024

def json_value(value):
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, (Decimal, UUID)):
        return str(value)
    raise TypeError("不支援的資料型別")

async def tables_for(conn):
    metadata = MetaData()
    await conn.run_sync(lambda sync: metadata.reflect(bind=sync))
    tables = [table for table in metadata.sorted_tables if table.name not in {"alembic_version", "auto_backup_settings"}]
    return sorted(tables, key=lambda table: table.name != "users")

async def export_database():
    async with engine.connect() as conn:
        await conn.execution_options(isolation_level="REPEATABLE READ")
        async with conn.begin():
            tables = await tables_for(conn)
            rows = {table.name: [dict(row) for row in (await conn.execute(select(table))).mappings()] for table in tables}
            revisions = (await conn.execute(text("SELECT version_num FROM alembic_version"))).scalars().all()
    return json.loads(json.dumps({"format": "stalleasy-database", "version": 1, "created_at": datetime.now(timezone.utc), "revisions": revisions, "tables": rows}, default=json_value))

def validate(document):
    if not isinstance(document, dict) or document.get("format") != "stalleasy-database" or document.get("version") != 1 or not isinstance(document.get("tables"), dict):
        raise HTTPException(400, "不支援的備份格式")
    if len(json.dumps(document, ensure_ascii=False).encode()) > MAX_BYTES:
        raise HTTPException(413, "備份不得超過 20 MB")
    if any(not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows) for rows in document["tables"].values()):
        raise HTTPException(400, "資料表格式錯誤")

def convert(table, raw):
    unknown = set(raw) - set(table.c.keys())
    if unknown:
        raise ValueError("未知欄位：" + "、".join(sorted(unknown)))
    missing = [c.name for c in table.c if not c.nullable and (c.name not in raw or raw[c.name] is None)]
    if missing:
        raise ValueError("缺少必填欄位：" + "、".join(missing))
    values = {}
    for name, value in raw.items():
        column = table.c[name]
        if value is None or isinstance(column.type, JSON):
            values[name] = value
            continue
        if not column.nullable and isinstance(value, str) and not value.strip():
            raise ValueError(f"{name} 不可空白")
        if getattr(column.type, "enums", None) and value not in column.type.enums:
            raise ValueError(f"{name} 選項無效")
        try:
            values[name] = TypeAdapter(column.type.python_type).validate_python(value)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{name} 格式錯誤") from exc
    return values

async def restore_database(document, skipped, commit=False):
    validate(document)
    skipped = set(skipped)
    issues = []
    counts = {"restored": 0, "existing": 0, "skipped": 0}
    async with engine.connect() as conn:
        transaction = await conn.begin()
        try:
            tables = await tables_for(conn)
            quote = conn.dialect.identifier_preparer.quote
            await conn.execute(text("LOCK TABLE " + ", ".join(quote(t.name) for t in tables) + " IN SHARE ROW EXCLUSIVE MODE"))
            names = {table.name for table in tables}
            for name in sorted(set(document["tables"]) - names):
                key = f"table:{name}"
                if key not in skipped:
                    issues.append({"key": key, "table": name, "row": None, "message": "目前版本沒有此資料表"})
            for table in tables:
                if table.name not in document["tables"]:
                    key = f"table:{table.name}"
                    if key not in skipped:
                        issues.append({"key": key, "table": table.name, "row": None, "message": "備份缺少整張資料表"})
                    continue
                for index, raw in enumerate(document["tables"][table.name]):
                    key = f"{table.name}:{index}"
                    if key in skipped or f"table:{table.name}" in skipped:
                        counts["skipped"] += 1
                        continue
                    try:
                        row = convert(table, raw)
                        if table.name == "stores" and not await conn.scalar(text("SELECT id FROM users WHERE id=:id"), {"id": row["owner_id"]}):
                            raise ValueError("店主帳號不存在，請先補回使用者")
                        primary = list(table.primary_key.columns)
                        if not primary:
                            raise ValueError("無主鍵，無法安全補回")
                        existing = (await conn.execute(select(table).where(*(c == row[c.name] for c in primary)))).mappings().first()
                        if existing:
                            normalized = json.loads(json.dumps(dict(existing), default=json_value))
                            if any(normalized.get(name) != raw[name] for name in raw):
                                raise ValueError("主鍵與現有資料衝突，請跳過並保留現有資料")
                            counts["existing"] += 1
                            continue
                        columns = list(row)
                        stmt = text(f"INSERT INTO {quote(table.name)} (" + ", ".join(quote(name) for name in columns) + ") OVERRIDING SYSTEM VALUE VALUES (" + ", ".join(f":v{i}" for i in range(len(columns))) + ")")
                        stmt = stmt.bindparams(*(bindparam(f"v{i}", type_=table.c[name].type) for i, name in enumerate(columns)))
                        async with conn.begin_nested():
                            await conn.execute(stmt, {f"v{i}": row[name] for i, name in enumerate(columns)})
                        counts["restored"] += 1
                    except (ValueError, KeyError, StatementError) as exc:
                        message = "資料關聯或唯一鍵不符，請補填或跳過" if isinstance(exc, StatementError) else str(exc)
                        issues.append({"key": key, "table": table.name, "row": index, "message": message})
            if commit and not issues:
                for table in tables:
                    for column in table.primary_key:
                        sequence = await conn.scalar(text("SELECT pg_get_serial_sequence(:table, :column)"), {"table": table.name, "column": column.name})
                        if sequence:
                            next_id = await conn.scalar(text(f"SELECT COALESCE(MAX({quote(column.name)}),0)+1 FROM {quote(table.name)}"))
                            sequence_name = ".".join(quote(part.strip('"')) for part in sequence.split("."))
                            await conn.execute(text(f"ALTER SEQUENCE {sequence_name} RESTART WITH {int(next_id)}"))
                await transaction.commit()
            else:
                await transaction.rollback()
        except Exception:
            if transaction.is_active:
                await transaction.rollback()
            raise
    return {**counts, "issues": issues, "committed": commit and not issues}
