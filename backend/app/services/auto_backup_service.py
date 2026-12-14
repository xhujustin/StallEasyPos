import asyncio
import json
import logging
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy import text
from app.core.database import engine
from app.services.backup_service import export_database

log = logging.getLogger(__name__)
INTERVALS = {"6h": timedelta(hours=6), "12h": timedelta(hours=12), "daily": timedelta(days=1), "weekly": timedelta(days=7)}
BACKUP_DIR = Path(os.getenv("AUTO_BACKUP_DIR", "./backups"))
LOCK_ID = 73109241

async def get_settings():
    async with engine.connect() as conn:
        return dict((await conn.execute(text("SELECT enabled,interval_code,next_run_at,last_run_at,last_error FROM auto_backup_settings WHERE id=1"))).mappings().one())

async def save_settings(enabled, interval_code):
    if interval_code not in INTERVALS:
        raise HTTPException(422, "備份週期無效")
    if enabled:
        try:
            BACKUP_DIR.mkdir(parents=True, exist_ok=True)
            probe = BACKUP_DIR / f".probe-{uuid4().hex}"
            probe.write_bytes(b"")
            probe.unlink()
        except OSError as exc:
            raise HTTPException(503, "備份資料夾無法寫入") from exc
    async with engine.begin() as conn:
        row = (await conn.execute(text("SELECT enabled,interval_code,next_run_at FROM auto_backup_settings WHERE id=1 FOR UPDATE"))).mappings().one()
        next_run = row["next_run_at"] if enabled and row["enabled"] and row["interval_code"] == interval_code else datetime.now(timezone.utc) + INTERVALS[interval_code] if enabled else None
        await conn.execute(text("UPDATE auto_backup_settings SET enabled=:enabled,interval_code=:interval,next_run_at=:next,last_error=NULL WHERE id=1"), {"enabled": enabled, "interval": interval_code, "next": next_run})
    return await get_settings()

async def run_due_backup():
    async with engine.connect() as conn:
        if not await conn.scalar(text("SELECT pg_try_advisory_lock(:id)"), {"id": LOCK_ID}):
            return
        try:
            row = (await conn.execute(text("SELECT enabled,interval_code,next_run_at FROM auto_backup_settings WHERE id=1"))).mappings().one()
            if not row["enabled"] or not row["next_run_at"] or row["next_run_at"] > datetime.now(timezone.utc):
                return
            try:
                data = await export_database()
                BACKUP_DIR.mkdir(parents=True, exist_ok=True)
                name = f"stalleasy-auto-{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-{uuid4().hex[:8]}.json"
                target = BACKUP_DIR / name
                temporary = target.with_suffix(".tmp")
                try:
                    with temporary.open("x", encoding="utf-8") as file:
                        json.dump(data, file, ensure_ascii=False)
                        file.flush()
                        os.fsync(file.fileno())
                    temporary.replace(target)
                finally:
                    temporary.unlink(missing_ok=True)
                async with engine.begin() as writer:
                    await writer.execute(text("UPDATE auto_backup_settings SET last_run_at=:now,next_run_at=CASE WHEN enabled THEN :next ELSE NULL END,last_error=NULL WHERE id=1"), {"now": datetime.now(timezone.utc), "next": datetime.now(timezone.utc) + INTERVALS[row["interval_code"]]})
            except Exception as exc:
                log.exception("自動備份失敗")
                async with engine.begin() as writer:
                    await writer.execute(text("UPDATE auto_backup_settings SET last_error=:error,next_run_at=:retry WHERE id=1"), {"error": str(exc)[:500], "retry": datetime.now(timezone.utc) + timedelta(minutes=15)})
        finally:
            await conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": LOCK_ID})

async def scheduler():
    while True:
        try:
            await run_due_backup()
        except Exception:
            log.exception("自動備份檢查失敗")
        await asyncio.sleep(60)
