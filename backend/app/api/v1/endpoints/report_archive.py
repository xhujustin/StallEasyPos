"""將已輸出的報表 PDF 歸檔到資料庫自動備份目錄。"""
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.core.deps import get_current_admin
from app.services.auto_backup_service import BACKUP_DIR

router = APIRouter(dependencies=[Depends(get_current_admin)])


@router.post("/archive")
async def archive_report(file: UploadFile = File(...)):
    if file.content_type not in ("application/pdf", "application/octet-stream"):
        raise HTTPException(422, "請選擇 PDF 檔案")
    content = await file.read(20 * 1024 * 1024 + 1)
    if len(content) > 20 * 1024 * 1024 or not content.startswith(b"%PDF-"):
        raise HTTPException(422, "PDF 格式不正確或超過 20 MB")
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    name = f"stalleasy-report-{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-{uuid4().hex[:8]}.pdf"
    (BACKUP_DIR / name).write_bytes(content)
    return {"filename": name}
