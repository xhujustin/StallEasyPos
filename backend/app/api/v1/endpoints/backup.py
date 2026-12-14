from typing import Any
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from app.core.deps import get_current_admin
from app.schemas.common import ResponseBase
from app.services.backup_service import export_database, restore_database
from app.services.auto_backup_service import get_settings, save_settings

router = APIRouter(dependencies=[Depends(get_current_admin)])

class RestoreInput(BaseModel):
    document: dict[str, Any]
    skipped: list[str] = Field(default_factory=list)
    confirm: bool = False

class AutoInput(BaseModel):
    enabled: bool
    interval_code: str

@router.get("/export", response_model=ResponseBase)
async def export():
    return ResponseBase(data=await export_database())

@router.post("/preview", response_model=ResponseBase)
async def preview(data: RestoreInput):
    return ResponseBase(data=await restore_database(data.document, data.skipped))

@router.post("/restore", response_model=ResponseBase)
async def restore(data: RestoreInput):
    if not data.confirm:
        raise HTTPException(400, "請先確認還原")
    return ResponseBase(data=await restore_database(data.document, data.skipped, commit=True))

@router.get("/auto", response_model=ResponseBase)
async def auto_status():
    return ResponseBase(data=await get_settings())

@router.put("/auto", response_model=ResponseBase)
async def auto_update(data: AutoInput):
    return ResponseBase(data=await save_settings(data.enabled, data.interval_code))
