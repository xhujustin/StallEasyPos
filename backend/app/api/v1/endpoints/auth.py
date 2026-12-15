from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_db
from app.services.auth_service import AuthService
from app.schemas.auth import Token
from app.schemas.users import UserCreate
from app.schemas.common import ResponseBase
from app.schemas.account import RegisterInput, RecoverInput, RotateCodeInput
from app.services import account_service
from app.core.deps import get_current_user
from app.models.user import User
from app.models.user import StoreUser, UserRole
from app.models.store import Store
from app.schemas.bootstrap import BootstrapInput
from app.core.security import get_password_hash
from sqlalchemy import select, text
from starlette.concurrency import run_in_threadpool
from app.schemas.account import PasswordBase
import os
import secrets

router = APIRouter()


@router.get("/bootstrap-status", response_model=ResponseBase)
async def bootstrap_status(db: AsyncSession = Depends(get_db)):
    """顯示全新系統是否需要設定第一位老闆。"""
    has_user = await db.scalar(select(User.id).limit(1))
    has_store = await db.scalar(select(Store.id).limit(1))
    return ResponseBase(data={"needs_setup": has_user is None and has_store is None})


@router.post("/bootstrap", response_model=ResponseBase)
async def bootstrap(data: BootstrapInput, db: AsyncSession = Depends(get_db)):
    """使用伺服器設定的一次性代碼，原子建立首位老闆與店鋪。"""
    expected = os.getenv("BOOTSTRAP_CODE", "")
    if not expected or len(expected) < 12:
        raise HTTPException(503, "請先在伺服器設定 BOOTSTRAP_CODE（至少 12 碼）")
    if not secrets.compare_digest(data.setup_code, expected):
        raise HTTPException(403, "首次設定代碼不正確")
    PasswordBase(password=data.password)
    if data.username == data.store_account:
        raise HTTPException(422, "個人帳號與店鋪帳號須不同")
    await db.execute(text("SELECT pg_advisory_xact_lock(73109242)"))
    if await db.scalar(select(User.id).limit(1)) is not None or await db.scalar(select(Store.id).limit(1)) is not None:
        raise HTTPException(409, "系統已有帳號或店鋪，首次設定已停用")
    user = User(username=data.username, hashed_password=await run_in_threadpool(get_password_hash, data.password), is_admin=True, token_version=0)
    code = account_service.new_code(user)
    db.add(user)
    await db.flush()
    store = Store(name=data.store_name.strip(), store_account=data.store_account, owner_id=user.id)
    db.add(store)
    await db.flush()
    db.add(StoreUser(store_id=store.id, user_id=user.id, role=UserRole.OWNER, pin_hash=await run_in_threadpool(get_password_hash, data.pin)))
    await db.commit()
    return ResponseBase(data={"username": user.username, "store_account": store.store_account, "recovery_code": code})

@router.post("/login", response_model=ResponseBase[Token])
async def login(
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
    db: Annotated[AsyncSession, Depends(get_db)]
):
    """
    OAuth2 相容登入接口
    """
    user, mode = await AuthService.authenticate_user(db, form_data.username, form_data.password)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    token = await AuthService.create_tokens(user.id, auth_mode=mode, token_version=user.token_version)
    return ResponseBase(data=token)

@router.post("/register", response_model=ResponseBase)
async def register(
    user_in: RegisterInput,
    db: Annotated[AsyncSession, Depends(get_db)]
):
    """
    註冊新使用者
    """
    if await db.scalar(select(User.id).limit(1)) is None and await db.scalar(select(Store.id).limit(1)) is None:
        raise HTTPException(409, "請先完成首次老闆與店鋪設定")
    return ResponseBase(data=await account_service.register(db, user_in))

@router.post("/recover", response_model=ResponseBase)
async def recover_account(data: RecoverInput, db: AsyncSession = Depends(get_db)):
    return ResponseBase(data=await account_service.recover(db, data))

@router.post("/recovery-code", response_model=ResponseBase)
async def rotate_recovery_code(data: RotateCodeInput, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return ResponseBase(data=await account_service.rotate(db, user, data.current_password))
