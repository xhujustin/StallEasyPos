# 開發指南

## 12/14：修復集合 API 307 後的 401

後端 `CollectionSlashMiddleware` 在路由比對前將無末尾 `/` 的集合 API 內部對應至正式路徑，保留原請求標頭；例如商品、設定、用戶與班次列表。驗證範例：以有效憑證直接請求 `/api/v1/products?store_id=1`、`/api/v1/settings?store_id=1&scope=store`，應直接得到 200 且無 `Location`；無憑證時應得到 401。修改後須重新啟動後端。


## 12/14：修復登入後集合 API 307 轉址造成的 401

觸發範例：登入與 `GET /api/v1/users/me` 回傳 200，`GET /api/v1/products?store_id=1` 先回傳 307，轉到 `/api/v1/products/` 後回傳 401。原因是 FastAPI 集合路由要求末尾 `/`，瀏覽器經 Next.js API 轉送後依 `Location` 跳到後端位址，跨來源轉址不保留 `Authorization`。前端 API 請求攔截器對集合路由（含 `?store_id=` 查詢參數）補上末尾 `/`，直接取得 200；單筆路由如 `/products/1` 不變。開發時可在瀏覽器 Network 確認商品與設定請求不再產生 307。


## 12/14：重新新增帳號救援與自動備份

於 `backend` 執行 `python -m alembic upgrade head`。Migration `f8b9c0d1e2f3` 與 `f9c0d1e2f3a4` 分別建立救援碼欄位及自動備份設定；若本機已套用同版本，無需重建資料。自動備份由後端程序每分鐘檢查，儲存於 `AUTO_BACKUP_DIR`（預設 `backend/backups`）；Docker 使用獨立的 `stalleasy-pos_backups_data` volume。重啟後端後排程生效。

驗證指令：`python -m unittest discover -s tests/unit -v`、`npx tsc --noEmit --incremental false`（前端）。API 範例及回傳格式參見 [API 定義](specs/backend/API_DEFINITION.md)。


## 12/14：修復舊登入憑證造成設定與用戶 API 401

後續補強：Next.js proxy 在頁面導流時讀取 JWT 的 `exp`，過期即清除 `token`、`role` cookie 並導向 `/login`；後端仍負責完整簽章及帳號版本驗證。這能避免瀏覽器保存的過期 cookie 在進入設定、用戶或設備設定頁後才引發多個 401。API 客戶端無 token 時也移除請求上的 Authorization 標頭。

`GET /api/v1/settings/` 與 `GET /api/v1/users/` 需有效 Bearer Token。若憑證過期、密碼重設後版本變更或使用者不存在，API 回傳 401。前端收到受保護 API 的 401 時，同步清除 Zustand 登入資料與 `token`、`role` cookie，再導回登入頁，避免 proxy 因殘留 cookie 把使用者導回 POS。`POST /auth/login` 密碼錯誤時保留登入表單，顯示後端錯誤。省略路徑末尾 `/` 的請求會收到 FastAPI 307，再轉往正式路徑；有效憑證轉址後仍可取得 200。


## 快速開始

### 1. 環境需求
- Node.js 18+ 
- npm 或 yarn
- Git

### 2. 安裝步驟

```bash
# Clone 專案
git clone <repository-url>
cd StallEasyPos-V1.0.0

# 進入前端目錄
cd frontend

# 安裝依賴
npm install

# 啟動開發伺服器
npm run dev
```

### 3. 訪問應用
開啟瀏覽器訪問 http://localhost:3000

### 4. 登入測試

| 角色 | PIN | 可訪問頁面 |
|------|-----|-----------|
| 老闆 (Owner) | 0000 | 全部 |
| 主管 (Manager) | 1111 | POS + 部分後台 |
| 員工 (Staff) | 2222 | POS（日結需授權） |

## 專案結構說明

### 前端架構
```
frontend/src/
├── app/                    # Next.js App Router
│   ├── (public)/          # 公開路由（登入）
│   ├── (pos)/             # POS 系統
│   │   ├── layout.tsx     # POS 共用 layout
│   │   └── pos/           # POS 頁面
│   │       ├── page.tsx           # 收銀主頁
│   │       ├── orders/            # 訂單列表
│   │       ├── closing/           # 日結
│   │       └── settings/          # 設定
│   └── (admin)/           # 後台管理
│       ├── layout.tsx     # Admin 共用 layout
│       └── admin/         # Admin 頁面
│           ├── dashboard/         # 儀表板
│           ├── products/          # 商品管理
│           ├── users/             # 用戶管理
│           └── settings/          # 系統設定
├── components/            # React 組件
│   ├── ui/               # Shadcn UI 基礎組件
│   └── pos/              # POS 專用組件
│       ├── checkout-modal.tsx     # 結帳對話框
│       ├── manager-pin-dialog.tsx # 主管授權
├── lib/                  # 工具與狀態
│   ├── store/           # Zustand 狀態管理
│   │   ├── cart-store.ts         # 購物車
│   │   └── auth-store.ts         # 認證
│   │   ├── sync/            # 同步服務
│   └── api/             # API 相關
└── proxy.ts             # 認證與 RBAC 中介層
```

## 開發工作流程

### 1. 新增頁面
```bash
# 在適當的 route group 中創建
frontend/src/app/(pos)/pos/new-page/page.tsx
```

### 2. 新增組件
```bash
# UI 組件
frontend/src/components/ui/new-component.tsx

# 功能組件
frontend/src/components/pos/new-feature.tsx
```

### 3. 狀態管理
```typescript
// 使用 Zustand
import { create } from 'zustand';

export const useMyStore = create((set) => ({
  data: null,
  setData: (data) => set({ data }),
}));
```

### 4. 樣式管理
```typescript
// 使用 CSS Modules
import styles from './component.module.css';

export function Component() {
  return <div className={styles.container}>...</div>;
}
```

## 常用指令

```bash
# 開發
npm run dev

# 建置
npm run build

# 啟動生產版本
npm start

# Lint 檢查
npm run lint

# 型別檢查
npm run type-check
```

## 除錯技巧

### 1. React DevTools
安裝 React DevTools 瀏覽器擴充功能

### 2. 查看狀態
```typescript
// Zustand DevTools
import { devtools } from 'zustand/middleware';

export const useStore = create(
  devtools((set) => ({...}))
);
```

### 3. 查看 IndexedDB
- Chrome DevTools > Application > IndexedDB

### 4. 網路請求
- Chrome DevTools > Network

## 區域網路與平板開發

### 1. 動態 API 與 IP 識別
為了支援平板開發，`frontend/src/lib/api/client.ts` 會根據當前網址自動切換 API URL。
- 訪問 `localhost:3000` -> API 使用 `localhost:8000`
- 訪問 `192.168.x.x:3000` -> API 使用 `192.168.x.x:8000`

### 2. CORS 除錯
後端 `backend/app/main.py` 已配置 `allow_origin_regex` 以允許私有網路 IP。若連線失敗，請檢查：
- 伺服器防火牆是否允許 3000 與 8000 埠。
- 裝置與伺服器是否在同一區域網路內。

## 常見問題

### Q: 登入後跳轉錯誤？
A: 檢查 `proxy.ts` 中的路由規則和角色權限

### Q: 購物車狀態丟失？
A: Zustand store 預設不持久化，需要使用 persist middleware

### Q: 離線可以結帳嗎？
A: 目前結帳需要連線。

### Q: CSS 樣式不生效？
A: 確認 CSS Modules 檔名為 `.module.css`

## 貢獻指南

1. Fork 專案
2. 創建功能分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 開啟 Pull Request

## 程式碼規範

- 使用 TypeScript
- 遵循 ESLint 規則
- 組件使用 PascalCase
- 檔案使用 kebab-case
- 使用 CSS Modules 而非 inline styles

## 12/01 後端測試

在 backend 目錄執行 `python -m pip install -r requirements-test.txt` 安裝測試依賴。執行測試前須將 `DATABASE_URL` 指向隔離測試資料庫。

## 12/06：修復 Windows 時區資料缺失與使用者回應序列化

後端依賴清單新增 `tzdata==2026.6`，提供 `ZoneInfo` 使用的 IANA 時區資料。Windows 缺少此套件時，儀表板可能因 `No time zone found with key Asia/Taipei` 回傳 500；既有預設時區回退也需要同一份資料，因此不能取代依賴安裝。

在專案根目錄更新既有虛擬環境，完成後重新啟動後端：

```powershell
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\backend\.venv\Scripts\python.exe -c "from zoneinfo import ZoneInfo; print(ZoneInfo('Asia/Taipei'))"
```

驗證輸出應為 `Asia/Taipei`。營業日期仍依店鋪設定時區計算，未設定或找不到指定時區時回退至 `Asia/Taipei`。

`GET /api/v1/users/me` 的店鋪字典須先經 `StoreOut.model_validate` 驗證，再放入 `UserOut.stores`，避免 Pydantic 序列化警告。回應維持 `{ "code": 0, "message": "success", "data": { ..., "stores": [...] } }`；店鋪欄位維持 `id`、`name`、`owner_id`、`user_role`、`created_at`，其中時間以 JSON 字串輸出。

不連接資料庫的回歸測試（在 `backend` 目錄執行）：

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests/unit -v
```

涵蓋沒有系統時區資料庫、台北跨日、紐約時區、預設與無效時區回退，以及有／無店鋪時的使用者回應序列化。
## 12/14：首次老闆設定與共用歸檔目錄

全新部署時設定 `BOOTSTRAP_CODE`（至少 12 碼隨機值），保持 `SEED_INITIAL_DATA=false` 及 `SETUP_DEFAULT_CREDENTIALS=false`。開啟 `/login/setup` 建立第一位老闆與店鋪，保存畫面顯示的救援碼。已有使用者或店鋪的環境不開放首次設定。

自動備份 JSON 與後台歸檔的報表 PDF 共用 `AUTO_BACKUP_DIR`（Docker 預設 `/app/backups`，映射至 `backups_data` volume；本機預設 `backend/backups`）。瀏覽器下載的手動備份及列印 PDF 仍由瀏覽器決定位置；需要放入主機共用目錄時，使用報表頁的歸檔上傳。資料庫還原不還原 PDF 實體檔。
