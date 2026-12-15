'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { apiClient } from '@/lib/api/client';
import { apiError } from '@/components/account-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import styles from './page.module.css';

export default function SetupPage() {
    const [needed, setNeeded] = useState<boolean | null>(null);
    const [setupCode, setSetupCode] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [storeName, setStoreName] = useState('');
    const [storeAccount, setStoreAccount] = useState('');
    const [pin, setPin] = useState('');
    const [recovery, setRecovery] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => { apiClient.get('/auth/bootstrap-status').then(r => setNeeded(r.data.data.needs_setup)).catch(e => setError(apiError(e))); }, []);
    async function submit(event: FormEvent) {
        event.preventDefault(); setBusy(true); setError('');
        try {
            const response = await apiClient.post('/auth/bootstrap', { setup_code: setupCode, username, password, store_name: storeName, store_account: storeAccount, pin });
            setRecovery(response.data.data.recovery_code); setNeeded(false);
        } catch (err) { setError(apiError(err)); }
        finally { setBusy(false); }
    }
    return <main className={styles.page}><section className={styles.panel}>
        <div className={styles.eyebrow}>STALLEASY POS · 首次啟用</div>
        <h1>設定第一位老闆</h1>
        <p className={styles.lead}>建立管理帳號與第一間店鋪。完成後使用店鋪帳號和老闆 PIN 登入，即可管理後台及收銀。</p>
        {recovery ? <div className={styles.result} role="status"><h2>設定完成</h2><p>請立即保存救援碼；這組代碼只顯示一次，日後可用來重設密碼。</p><code>{recovery}</code><Link href="/login">前往登入</Link></div> : needed === false ? <div className={styles.result}>系統已完成首次設定。<Link href="/login">返回登入</Link></div> : needed === null ? <p>正在檢查系統狀態…</p> : <form onSubmit={submit} className={styles.form}>
            <div className={styles.step}><span>01</span><div><h2>驗證設備</h2><p>請輸入伺服器環境變數 BOOTSTRAP_CODE。首次設定完成後此代碼不再使用。</p><label>首次設定代碼<Input type="password" value={setupCode} onChange={e => setSetupCode(e.target.value)} required minLength={12} /></label></div></div>
            <div className={styles.step}><span>02</span><div><h2>老闆帳號</h2><div className={styles.grid}><label>個人帳號<Input value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={40} pattern="[a-zA-Z0-9_]+" /></label><label>個人密碼<Input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} /></label></div><p>密碼須包含大小寫字母及數字。</p></div></div>
            <div className={styles.step}><span>03</span><div><h2>第一間店鋪</h2><div className={styles.grid}><label>店鋪名稱<Input value={storeName} onChange={e => setStoreName(e.target.value)} required /></label><label>店鋪登入帳號<Input value={storeAccount} onChange={e => setStoreAccount(e.target.value)} required minLength={3} maxLength={40} pattern="[a-zA-Z0-9_]+" /></label><label>老闆 PIN<Input type="password" inputMode="numeric" value={pin} onChange={e => setPin(e.target.value)} required pattern="[0-9]{6,8}" placeholder="6–8 位數字" /></label></div></div></div>
            {error && <p role="alert" className={styles.error}>{error}</p>}
            <Button disabled={busy} className={styles.submit}>{busy ? '建立中…' : '建立老闆與店鋪'}</Button>
        </form>}
    </section></main>;
}
