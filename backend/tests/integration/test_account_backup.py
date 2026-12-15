"""使用隨機暫存資料庫驗證帳號、還原與排程 API。"""
import asyncio
import copy
import os
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from unittest.mock import patch
import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from app.core.database import engine, get_db
from app.main import app
from app.services import backup_service, auto_backup_service
from app.api.v1.endpoints import report_archive

class AccountBackupTest(unittest.IsolatedAsyncioTestCase):
    async def test_roundtrip(self):
        name = "stalleasy_test_" + uuid4().hex
        admin = create_async_engine(engine.url, isolation_level="AUTOCOMMIT")
        isolated = None
        try:
            async with admin.connect() as conn:
                await conn.execute(text(f'CREATE DATABASE "{name}"'))
            url = engine.url.set(database=name)
            env = {**os.environ, "DATABASE_URL": url.render_as_string(hide_password=False), "PYTHONIOENCODING": "utf-8"}
            migration = await asyncio.to_thread(subprocess.run, [sys.executable, "-m", "alembic", "upgrade", "head"], env=env, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(migration.returncode, 0, migration.stderr)
            isolated = create_async_engine(url)
            sessions = async_sessionmaker(isolated, expire_on_commit=False)
            async def db_override():
                async with sessions() as session:
                    yield session
            app.dependency_overrides[get_db] = db_override
            with patch.object(backup_service, "engine", isolated), patch.object(auto_backup_service, "engine", isolated), patch.dict(os.environ, {"BOOTSTRAP_CODE": "test-setup-code-123456"}), TemporaryDirectory() as archive_dir, patch.object(report_archive, "BACKUP_DIR", Path(archive_dir)):
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                    self.assertEqual((await client.post('/api/v1/auth/register', json={"username": "test_owner", "password": "Password123"})).status_code, 409)
                    self.assertTrue((await client.get('/api/v1/auth/bootstrap-status')).json()['data']['needs_setup'])
                    register = await client.post('/api/v1/auth/bootstrap', json={"setup_code": "test-setup-code-123456", "username": "test_owner", "password": "Password123", "store_name": "測試店", "store_account": "test_store", "pin": "123456"})
                    self.assertEqual(register.status_code, 200, register.text)
                    code = register.json()['data']['recovery_code']
                    self.assertEqual((await client.post('/api/v1/auth/bootstrap', json={"setup_code": "test-setup-code-123456", "username": "other_owner", "password": "Password123", "store_name": "其他店", "store_account": "other_store", "pin": "123456"})).status_code, 409)
                    self.assertEqual((await client.post('/api/v1/auth/register', json={"username": "test_owner", "password": "Password123"})).status_code, 409)
                    login = await client.post('/api/v1/auth/login', data={"username": "test_owner", "password": "Password123"})
                    self.assertEqual(login.status_code, 200)
                    old = login.json()['data']['access_token']
                    self.assertEqual((await client.get('/api/v1/backup/export', headers={"Authorization": "Bearer " + old})).status_code, 200)
                    recovery = await client.post('/api/v1/auth/recover', json={"recovery_code": code, "password": "NewPassword123"})
                    self.assertEqual(recovery.status_code, 200, recovery.text)
                    self.assertEqual((await client.get('/api/v1/users/me', headers={"Authorization": "Bearer " + old})).status_code, 401)
                    self.assertEqual((await client.post('/api/v1/auth/recover', json={"recovery_code": code, "password": "NewPassword123"})).status_code, 400)
                    login = await client.post('/api/v1/auth/login', data={"username": "test_owner", "password": "NewPassword123"})
                    headers = {"Authorization": "Bearer " + login.json()['data']['access_token']}
                    archived = await client.post('/api/v1/reports/archive', headers=headers, files={"file": ("report.pdf", b"%PDF-1.4\ntest", "application/pdf")})
                    self.assertEqual(archived.status_code, 200, archived.text)
                    self.assertTrue((Path(archive_dir) / archived.json()['filename']).exists())
                    export = await client.get('/api/v1/backup/export', headers=headers)
                    self.assertEqual(export.status_code, 200, export.text)
                    document = export.json()['data']
                    preview = await client.post('/api/v1/backup/preview', headers=headers, json={"document": document})
                    self.assertEqual(preview.status_code, 200, preview.text)
                    self.assertEqual(preview.json()['data']['issues'], [])
                    changed = copy.deepcopy(document)
                    extra = copy.deepcopy(changed['tables']['users'][0])
                    extra.update(id=100, username='restored_user', recovery_code_hash=None, is_admin=False)
                    changed['tables']['users'].append(extra)
                    missing = await client.post('/api/v1/backup/preview', headers=headers, json={"document": changed})
                    self.assertEqual(missing.json()['data']['restored'], 1)
                    async with isolated.connect() as conn:
                        self.assertEqual(await conn.scalar(text('SELECT COUNT(*) FROM users')), 1)
                    del extra['username']
                    invalid = await client.post('/api/v1/backup/restore', headers=headers, json={"document": changed, "confirm": True})
                    self.assertFalse(invalid.json()['data']['committed'])
                    skipped = await client.post('/api/v1/backup/restore', headers=headers, json={"document": changed, "confirm": True, "skipped": ['users:1']})
                    self.assertTrue(skipped.json()['data']['committed'])
                    extra['username'] = 'restored_user'
                    restored = await client.post('/api/v1/backup/restore', headers=headers, json={"document": changed, "confirm": True})
                    self.assertTrue(restored.json()['data']['committed'], restored.text)
                    self.assertEqual(restored.json()['data']['restored'], 1)
                    auto = await client.put('/api/v1/backup/auto', headers=headers, json={"enabled": True, "interval_code": "daily"})
                    self.assertEqual(auto.status_code, 200, auto.text)
                    self.assertTrue(auto.json()['data']['next_run_at'])
                    disabled = await client.put('/api/v1/backup/auto', headers=headers, json={"enabled": False, "interval_code": "daily"})
                    self.assertIsNone(disabled.json()['data']['next_run_at'])
        finally:
            app.dependency_overrides.clear()
            if isolated:
                await isolated.dispose()
            async with admin.connect() as conn:
                await conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
            await admin.dispose()
