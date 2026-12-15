import hashlib
import secrets
from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from app.core.security import get_password_hash, verify_password
from app.models.user import User, StoreUser
from app.models.store import Store

def code_hash(code):
    return hashlib.sha256(code.strip().encode()).hexdigest()

def new_code(user):
    code = secrets.token_urlsafe(32)
    user.recovery_code_hash = code_hash(code)
    return code

async def register(db, data):
    if await db.scalar(select(User.id).where(User.username == data.username)) or await db.scalar(select(Store.id).where(Store.store_account == data.username)):
        raise HTTPException(409, "帳號已被使用")
    user = User(username=data.username, hashed_password=await run_in_threadpool(get_password_hash, data.password), is_admin=False, token_version=0)
    code = new_code(user)
    db.add(user)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "帳號已被使用")
    return {"id": user.id, "username": user.username, "recovery_code": code}

async def recover(db, data):
    user = await db.scalar(select(User).where(User.recovery_code_hash == code_hash(data.recovery_code)).with_for_update())
    if not user:
        raise HTTPException(400, "救援碼無效或已使用")
    user.hashed_password = await run_in_threadpool(get_password_hash, data.password)
    user.token_version += 1
    code = new_code(user)
    await db.execute(update(StoreUser).where(StoreUser.user_id == user.id).values(pin_hash=None))
    await db.commit()
    return {"username": user.username, "recovery_code": code}

async def rotate(db, user, password):
    if not await run_in_threadpool(verify_password, password, user.hashed_password):
        raise HTTPException(400, "個人密碼不正確")
    code = new_code(user)
    await db.commit()
    return {"recovery_code": code}
