"""時區資料與使用者回應的回歸測試，不連接資料庫。"""

import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from zoneinfo import ZoneInfo, reset_tzpath

from app.api.v1.endpoints.users import read_users_me
from app.schemas.common import ResponseBase
from app.schemas.users import UserOut
from app.services.store_clock import get_store_clock


class StoreClockTests(unittest.IsolatedAsyncioTestCase):
    async def test_packaged_timezone_data(self):
        # 模擬 Windows 沒有系統 IANA 資料庫的情況。
        reset_tzpath(())
        ZoneInfo.clear_cache()
        try:
            instant = datetime(2026, 12, 6, 16, 30, tzinfo=timezone.utc)
            for configured, expected, day in [
                (None, "Asia/Taipei", "2026-12-07"),
                ("Asia/Taipei", "Asia/Taipei", "2026-12-07"),
                ("America/New_York", "America/New_York", "2026-12-06"),
                ("Invalid/Timezone", "Asia/Taipei", "2026-12-07"),
            ]:
                with self.subTest(timezone=configured):
                    with patch(
                        "app.services.store_clock.SettingService.get_setting",
                        new=AsyncMock(return_value=configured),
                    ), patch("app.services.store_clock.datetime") as clock:
                        clock.now.side_effect = lambda tz: instant.astimezone(tz)
                        name, business_date = await get_store_clock(AsyncMock(), 1)
                        self.assertEqual(name, expected)
                        self.assertEqual(business_date.isoformat(), day)
        finally:
            reset_tzpath()
            ZoneInfo.clear_cache()


class UserResponseTests(unittest.IsolatedAsyncioTestCase):
    async def test_store_dictionary_serializes_without_warnings(self):
        created_at = datetime(2026, 12, 6, tzinfo=timezone.utc)
        user = SimpleNamespace(id=1, username="tester", is_admin=False, created_at=created_at)
        store = dict(id=1, name="測試店鋪", owner_id=1, user_role="owner", created_at=created_at)
        db = AsyncMock()
        db.get.return_value = user
        for stores in ([store], []):
            with self.subTest(stores=stores):
                with patch(
                    "app.api.v1.endpoints.users.StoreService.get_user_stores",
                    new=AsyncMock(return_value=stores),
                ):
                    response = await read_users_me(db, 1)
                    payload = ResponseBase[UserOut].model_validate(response.model_dump(warnings="error"))
                    output = payload.model_dump(mode="json", warnings="error")
                    self.assertEqual(len(output["data"]["stores"]), len(stores))
                    if stores:
                        self.assertEqual(output["data"]["stores"][0]["user_role"], "owner")
