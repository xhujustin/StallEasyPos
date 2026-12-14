import sys, json, asyncio, os
from pathlib import Path
from unittest.mock import AsyncMock, patch
from types import SimpleNamespace
sys.path.insert(0, str(Path.cwd()))
from fastapi.testclient import TestClient
from fastapi import HTTPException
from app.main import app
from app.core.database import get_db
from app.core.deps import get_current_user_id, get_current_user
from app.core.security import create_access_token
from app.services.upload_service import UploadService
results = {}
async def fake_db():
    yield AsyncMock()
app.dependency_overrides[get_db] = fake_db
with TestClient(app) as client:
    for key, url, method, target in [
        ('anonymous_materials', '/api/v1/materials/?store_id=999999', 'get', 'app.services.material_service.MaterialService.get_materials'),
        ('anonymous_categories', '/api/v1/categories/?store_id=999999', 'get', 'app.services.category_service.CategoryService.get_categories'),
        ('anonymous_shift_expenses', '/api/v1/shifts/999999/expenses', 'get', 'app.services.shift_service.ShiftService.get_expenses'),
        ('anonymous_void_expense_mock_only', '/api/v1/shifts/999999/expenses/999999', 'delete', 'app.services.shift_service.ShiftService.void_expense'),
    ]:
        with patch(target, new=AsyncMock(return_value=[] if method=='get' else None)) as handler:
            r = getattr(client, method)(url)
            results[key] = {'status':r.status_code, 'service_called':handler.await_count > 0}
    results['protected_products_status'] = client.get('/api/v1/products/?store_id=999999').status_code
app.dependency_overrides.clear()
async def checks():
    token = create_access_token({'sub':'999999','ver':0})
    db=AsyncMock(); db.get.return_value=SimpleNamespace(id=999999, token_version=1)
    try:
        await get_current_user_id(token, db)
        results['old_version_token_status']=200
    except HTTPException as e:
        results['old_version_token_status']=e.status_code
    with patch('app.services.upload_service.os.path.exists', return_value=True), patch('app.services.upload_service.os.path.isfile', return_value=True), patch('app.services.upload_service.aio_os.remove', new=AsyncMock()) as remove, patch('builtins.print'):
        await UploadService.delete_file_by_url('/static/../audit-sentinel.txt')
        dest=Path(remove.await_args.args[0]).resolve()
        results['delete_path_escapes_uploads_mock_only'] = not dest.is_relative_to((Path.cwd()/'uploads').resolve())
asyncio.run(checks())
print(json.dumps(results, ensure_ascii=False, indent=2))
