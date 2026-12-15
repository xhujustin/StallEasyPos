'use client';
import { useEffect, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { apiError } from '@/components/account-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Backup = { format: string; version: number; tables: Record<string, Record<string, unknown>[]> };
type Issue = { key: string; table: string; row: number | null; message: string };
type Preview = { restored: number; existing: number; skipped: number; committed: boolean; issues: Issue[] };
type Auto = { enabled: boolean; interval_code: string; next_run_at: string | null; last_run_at: string | null; last_error: string | null };

export default function DatabaseBackup() {
    const [auto, setAuto] = useState<Auto | null>(null);
    const [backup, setBackup] = useState<Backup | null>(null);
    const [skipped, setSkipped] = useState<string[]>([]);
    const [preview, setPreview] = useState<Preview | null>(null);
    const [editing, setEditing] = useState<Issue | null>(null);
    const [draft, setDraft] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');

    useEffect(() => { apiClient.get('/backup/auto').then(response => setAuto(response.data.data)).catch(err => setError(apiError(err))); }, []);
    async function updateAuto(enabled: boolean, interval_code: string) {
        setBusy(true); setError('');
        try { const response = await apiClient.put('/backup/auto', { enabled, interval_code }); setAuto(response.data.data); setMessage('自動備份設定已儲存'); }
        catch (err) { setError(apiError(err)); }
        finally { setBusy(false); }
    }
    async function download() {
        setBusy(true); setError('');
        try { const response = await apiClient.get('/backup/export', { timeout: 120000 }); const url = URL.createObjectURL(new Blob([JSON.stringify(response.data.data, null, 2)], { type: 'application/json' })); const link = document.createElement('a'); link.href = url; link.download = `StallEasy-資料庫-${new Date().toISOString().replaceAll(':', '-')}.json`; link.click(); URL.revokeObjectURL(url); setMessage('備份已下載'); }
        catch (err) { setError(apiError(err)); }
        finally { setBusy(false); }
    }
    async function check(commit = false) {
        if (!backup || (commit && !window.confirm('確定補回預覽中的資料嗎？請先保存目前備份。'))) return;
        setBusy(true); setError('');
        try { const response = await apiClient.post(`/backup/${commit ? 'restore' : 'preview'}`, { document: backup, skipped, confirm: commit }, { timeout: 120000 }); const result: Preview = response.data.data; setPreview(result); if (result.committed) { setMessage(`還原完成：補回 ${result.restored} 筆、保留 ${result.existing} 筆、跳過 ${result.skipped} 筆`); setBackup(null); setPreview(null); } }
        catch (err) { setError(apiError(err)); setPreview(null); }
        finally { setBusy(false); }
    }
    function saveEdit() {
        if (!backup || !editing) return;
        try { const value = JSON.parse(draft); const updated = structuredClone(backup); if (editing.row === null) { if (!Array.isArray(value)) throw new Error('資料表須為 JSON 陣列'); updated.tables[editing.table] = value; } else { if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('資料列須為 JSON 物件'); updated.tables[editing.table][editing.row] = value; } setBackup(updated); setEditing(null); setPreview(null); setError(''); setMessage('已補填，請重新檢查'); }
        catch (err) { setError(apiError(err)); }
    }
    return <section id="database-backup" className="scroll-mt-6 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:p-8">
        <div className="border-b border-slate-100 pb-5"><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-amber-700">資料安全</p><h2 className="text-2xl font-bold text-slate-950">資料庫備份與還原</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">保存帳號、店鋪、交易及報表來源資料。自動備份與歸檔的報表 PDF 位於主機同一資料夾；還原前可逐項檢查缺失。</p></div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold text-slate-900">自動備份</h3><p className="text-sm text-slate-500">按週期將資料庫存到主機</p></div>{auto && <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={auto.enabled} disabled={busy} onChange={e => updateAuto(e.target.checked, auto.interval_code)} />啟用</label>}</div>{auto ? <><label className="block text-sm font-medium">備份週期<select className="mt-2 block w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2" value={auto.interval_code} disabled={busy} onChange={e => updateAuto(auto.enabled, e.target.value)}><option value="6h">每 6 小時</option><option value="12h">每 12 小時</option><option value="daily">每天</option><option value="weekly">每週</option></select></label><p className="text-sm text-slate-600">{auto.next_run_at ? `下次備份：${new Date(auto.next_run_at).toLocaleString('zh-TW')}` : '目前未啟用'}</p>{auto.last_run_at && <p className="text-sm text-slate-600">上次成功：{new Date(auto.last_run_at).toLocaleString('zh-TW')}</p>}{auto.last_error && <p role="alert" className="text-red-600">上次備份失敗：{auto.last_error}</p>}<p className="text-xs text-slate-500">主機資料夾也需定期複製至其他設備。資料庫備份未加密，商品圖片及已輸出的 PDF 檔不包含在 JSON 備份內。</p></> : <p>載入設定中…</p>}</div>
        <div className="grid gap-5 md:grid-cols-2"><div className="rounded-xl border border-slate-200 p-5"><p className="text-xs font-semibold text-amber-700">01 · 保存</p><h3 className="mt-2 text-lg font-semibold">立即備份</h3><p className="my-3 text-sm leading-6 text-slate-600">下載完整資料庫 JSON，存放位置由瀏覽器決定。</p>
        <Button onClick={download} disabled={busy}>備份資料庫</Button>
        </div><div className="rounded-xl border border-slate-200 p-5"><p className="text-xs font-semibold text-amber-700">02 · 恢復</p><h3 className="mt-2 text-lg font-semibold">從檔案還原</h3><p className="my-3 text-sm leading-6 text-slate-600">先上傳 JSON 預覽，缺失資料可補填或跳過。</p><label className="block text-sm font-medium">選擇備份（上限 20 MB）<Input className="mt-2" type="file" accept=".json,application/json" disabled={busy} onChange={async event => { const file = event.target.files?.[0]; setBackup(null); setPreview(null); setSkipped([]); setError(''); if (!file) return; try { if (file.size > 20 * 1024 * 1024) throw new Error('檔案超過 20 MB'); const data = JSON.parse(await file.text()); if (data?.format !== 'stalleasy-database' || data.version !== 1 || !data.tables) throw new Error('備份格式不正確'); setBackup(data); } catch (err) { setError(apiError(err)); } }} /></label></div></div>
        {backup && <div className="flex gap-2"><Button onClick={() => check()} disabled={busy}>檢查還原資料</Button><Button onClick={() => check(true)} disabled={busy || !preview || preview.issues.length > 0}>確認還原</Button></div>}
        {preview && <div className="space-y-3"><p>可補回 {preview.restored} 筆 · 已存在 {preview.existing} 筆 · 跳過 {preview.skipped} 筆 · 待處理 {preview.issues.length} 項</p>{preview.issues.map(issue => <div key={issue.key} className="rounded border p-3"><p>{issue.table}{issue.row === null ? '' : ` 第 ${issue.row + 1} 筆`}：{issue.message}</p><div className="flex gap-2 mt-2"><Button variant="outline" onClick={() => { setEditing(issue); setDraft(JSON.stringify(issue.row === null ? backup?.tables[issue.table] || [] : backup?.tables[issue.table][issue.row], null, 2)); }}>手動補填</Button><Button variant="outline" onClick={() => { setSkipped([...skipped, issue.key]); setPreview(null); }}>跳過</Button></div></div>)}</div>}
        {editing && <div className="space-y-2"><label className="block">編輯 {editing.table} JSON<textarea className="w-full min-h-64 rounded border p-3 font-mono" value={draft} onChange={e => setDraft(e.target.value)} /></label><Button onClick={saveEdit}>儲存補填</Button><Button variant="outline" onClick={() => setEditing(null)}>取消</Button></div>}
        {error && <p role="alert" className="text-red-600">{error}</p>}{message && <p role="status">{message}</p>}
    </section>;
}
