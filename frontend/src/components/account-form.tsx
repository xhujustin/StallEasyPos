'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export function apiError(error: unknown) {
    const err = error as { response?: { data?: { detail?: string } }; message?: string };
    return err.response?.data?.detail || err.message || '操作失敗';
}

export default function AccountForm({ mode, embedded = false }: { mode: 'register' | 'recover' | 'code'; embedded?: boolean }) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [code, setCode] = useState('');
    const [result, setResult] = useState<{ username?: string; recovery_code: string } | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const title = mode === 'register' ? '創建新用戶' : mode === 'recover' ? '忘記帳號／密碼' : '產生帳號救援碼';
    async function submit(event: FormEvent) {
        event.preventDefault(); setError('');
        if (mode !== 'code' && password !== confirm) { setError('兩次密碼不一致'); return; }
        setBusy(true);
        try {
            const route = mode === 'code' ? 'recovery-code' : mode;
            const payload = mode === 'register' ? { username, password } : mode === 'recover' ? { recovery_code: code.trim(), password } : { current_password: password };
            const response = await apiClient.post(`/auth/${route}`, payload);
            setResult(response.data.data);
            setPassword(''); setConfirm(''); setCode('');
        } catch (err) { setError(apiError(err)); }
        finally { setBusy(false); }
    }
    return <section className={cn(
        "w-full space-y-4",
        embedded ? "rounded-2xl border border-amber-100 bg-amber-50/40 p-5" : "mx-auto max-w-lg rounded-xl border bg-white p-6"
    )}>
        <h2 className="text-xl font-bold">{title}</h2>
        {mode === 'register' && <p className="text-sm">個人帳號建立後，請店主在用戶管理加入店鋪並設定 PIN。</p>}
        {mode === 'recover' && <p className="text-sm">使用保存的救援碼找回帳號及重設密碼。若沒有救援碼，請聯絡店主或系統管理員。</p>}
        {mode === 'code' && <p className="text-sm">輸入個人密碼換發救援碼，舊救援碼將失效。</p>}
        {result ? <div role="status" className="space-y-3"><p>已完成。{result.username && <>帳號：{result.username}</>}</p><p className="text-sm">救援碼只顯示一次，請立即保存，不要提供他人。</p><pre className="break-all whitespace-pre-wrap rounded bg-slate-100 p-3 select-all">{result.recovery_code}</pre><Button onClick={() => { const url = URL.createObjectURL(new Blob([`帳號：${result.username || '目前帳號'}\n救援碼：${result.recovery_code}\n`], { type: 'text/plain;charset=utf-8' })); const link = document.createElement('a'); link.href = url; link.download = 'StallEasy-救援碼.txt'; link.click(); URL.revokeObjectURL(url); }}>下載救援碼</Button></div> : <form onSubmit={submit} className="space-y-3">
            {mode === 'register' && <label className="block">個人帳號<Input value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={40} pattern="[a-zA-Z0-9_]+" autoComplete="username" /></label>}
            {mode === 'recover' && <label className="block">救援碼<Input value={code} onChange={e => setCode(e.target.value)} required autoComplete="off" /></label>}
            <label className="block">{mode === 'code' ? '目前個人密碼' : '新密碼'}<Input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={mode === 'code' ? 1 : 8} maxLength={72} autoComplete={mode === 'code' ? 'current-password' : 'new-password'} /></label>
            {mode !== 'code' && <><p className="text-xs">密碼至少 8 碼，含大小寫字母及數字。</p><label className="block">確認密碼<Input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required /></label></>}
            {error && <p role="alert" className="text-red-600">{error}</p>}
            <Button type="submit" disabled={busy}>{busy ? '處理中…' : title}</Button>
        </form>}
        {mode !== 'code' && <Link href="/login" className="block text-sm underline">返回登入</Link>}
    </section>;
}
