'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertCircle, Eye, EyeOff, Power } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import styles from './page.module.css';
import { cn } from '@/lib/utils';
import { authApi } from '@/lib/api/auth';
import { useAuthStore } from '@/lib/store/auth-store';
import { jwtDecode } from 'jwt-decode';
import { settingsApi } from '@/lib/api/settings';
import { apiClient } from '@/lib/api/client';

export default function LoginPage() {
    const router = useRouter();
    const [username, setUsername] = useState('');
    const [needsSetup, setNeedsSetup] = useState(false);
    const [pin, setPin] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [activeField, setActiveField] = useState<'username' | 'pin'>('username');
    const [showPin, setShowPin] = useState(false);
    const [isLocalAccess, setIsLocalAccess] = useState(false);
    const [shuttingDown, setShuttingDown] = useState(false);

    // Load remembered username on mount
    useEffect(() => {
        apiClient.get('/auth/bootstrap-status').then(response => setNeedsSetup(response.data.data.needs_setup)).catch(() => {});
        const hostname = window.location.hostname.toLowerCase();
        setIsLocalAccess(['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname));
        const rememberedUsername = localStorage.getItem('remembered_username');
        if (rememberedUsername) {
            setUsername(rememberedUsername);
            setActiveField('pin'); // 帳號已自動填入，焦點移至 PIN
        }
    }, []);

    const handleShutdown = async () => {
        if (!username || pin.length < 4) {
            setError('安全關機前請先輸入店鋪帳號與店主 PIN 碼');
            return;
        }
        if (!window.confirm('確定要安全關閉這台 POS 主機嗎？')) return;
        try {
            setShuttingDown(true);
            const { access_token } = await authApi.login({ username, password: pin });
            document.cookie = `token=${access_token}; path=/; max-age=${7 * 24 * 60 * 60}`;
            useAuthStore.getState().setAuth(access_token, { id: 0, username: 'loading...', is_admin: false, is_active: true, stores: [] }, 'ADMIN');
            const user = await authApi.getMe();
            useAuthStore.getState().setAuth(access_token, user, 'ADMIN');
            const storeId = user.stores?.[0]?.id;
            if (!storeId) throw new Error('此帳號沒有可管理的店鋪');
            await settingsApi.shutdownHost(storeId);
        } catch (err: any) {
            setError(err.response?.data?.detail || err.message || '安全關機失敗');
            setShuttingDown(false);
        }
    };

    const handleInput = (num: string) => {
        if (activeField === 'username') {
            if (username.length < 20) {
                setUsername(prev => prev + num);
                setError('');
            }
        } else {
            if (pin.length < 8) {
                setPin((prev) => prev + num);
                setError('');
            }
        }
    };

    // Keyboard support
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.target instanceof HTMLElement && e.target.closest('button, a')) return;
            if (e.key >= '0' && e.key <= '9') {
                e.preventDefault();
                handleInput(e.key);
            } else if (e.key === 'Backspace') {
                e.preventDefault();
                handleBackspace();
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (activeField === 'username' && username.length > 0) {
                    setActiveField('pin');
                } else if (pin.length >= 4) {
                    handleLogin();
                }
            } else if (e.key === 'Tab') {
                e.preventDefault();
                setActiveField(prev => prev === 'username' ? 'pin' : 'username');
            }
            // Allow normal alphanumeric typing if keyboard is physical
            if (activeField === 'username' && /^[a-zA-Z0-9_]$/.test(e.key)) {
                // handleInput already handles 0-9, we can let the input field handle others or manually add
                // Since we have a virtual keypad, we'll focus on numbers/backspace for now but allow keys
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [pin, username, activeField]);

    const handleClear = () => {
        if (activeField === 'username') setUsername('');
        else setPin('');
        setError('');
    };

    const handleBackspace = () => {
        if (activeField === 'username') setUsername(prev => prev.slice(0, -1));
        else setPin((prev) => prev.slice(0, -1));
        setError('');
    };

    const handleLogin = async () => {
        if (!username) {
            setError('請輸入店鋪帳號');
            return;
        }
        if (pin.length < 4) {
            setError('PIN 碼長度不足');
            return;
        }

        setLoading(true);
        setError('');

        try {
            // 使用帳號與 PIN 碼進行登入
            // 後端 AuthService 統一使用 PIN 驗證
            const { access_token } = await authApi.login({
                username: username,
                password: pin
            });

            // 儲存帳號以利下次自動填入
            localStorage.setItem('remembered_username', username);

            // 1. 解析 Token 中的 Mode
            const decoded: any = jwtDecode(access_token);
            const loginMode = decoded.mode || 'ADMIN';

            // 2. Set cookie for middleware/server-side check
            document.cookie = `token=${access_token}; path=/; max-age=${7 * 24 * 60 * 60}`;

            // 3. Set token temporarily to allow getMe
            useAuthStore.getState().setAuth(access_token, { id: 0, username: 'loading...', is_admin: false, is_active: true, stores: [] }, loginMode);

            // 4. Get User Info
            const meResponse = await authApi.getMe();
            const user = meResponse;

            // 5. Update Store (先清除舊的selectedStoreId)
            useAuthStore.getState().setSelectedStore(null as any);
            useAuthStore.getState().setAuth(access_token, user, loginMode);

            // 6. Redirect based on login mode and roles
            const isAdmin = (user as any).is_admin;
            const stores = user.stores || [];

            if (loginMode === 'STAFF') {
                // 如果是店鋪模式登入，不論是誰，都直接進 POS 或店鋪選擇
                if (stores.length === 1) {
                    useAuthStore.getState().setSelectedStore(stores[0].id);
                    window.location.href = '/pos';
                } else {
                    window.location.href = '/select-store';
                }
            } else {
                // 如果是個人管理登入模式
                if (stores.length === 0) {
                    window.location.href = '/select-store';
                    return;
                }

                // 管理模式預設進入店鋪選擇（若多店）或直接導向（待定）
                // 為了方便店主，單店店主管理模式也可直接導向
                if (stores.length === 1 && !isAdmin) {
                    useAuthStore.getState().setSelectedStore(stores[0].id);
                    window.location.href = '/admin'; // 管理模式導往 Admin
                } else {
                    window.location.href = '/select-store';
                }
            }

        } catch (err: any) {
            console.error('Login failed:', err);
            const msg = err.response?.data?.detail || err.message || '登入失敗，請檢查帳號、PIN 碼或網路連線';
            setError(msg);
            // 登入失敗時，保留帳號，僅清除 PIN 碼並聚焦
            setPin('');
            setActiveField('pin');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className={styles.container}>
            {isLocalAccess && (
                <Button
                    type="button"
                    variant="outline"
                    onClick={handleShutdown}
                    disabled={shuttingDown}
                    className="fixed bottom-5 left-5 border-red-200 bg-white text-red-600 hover:bg-red-50"
                >
                    <Power className="mr-2 h-4 w-4" /> {shuttingDown ? '關機中…' : '安全關機'}
                </Button>
            )}
            <Card className={styles.card}>
                <CardHeader className={cn(styles.header, "pb-2")}>
                    <CardTitle className={styles.title}>StallEasy POS</CardTitle>
                    <div className={styles.subtitle}>請輸入店鋪帳號與 PIN 碼</div>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="space-y-4">
                        <div className="space-y-1">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest pl-1">店鋪帳號</label>
                            <Input
                                type="text"
                                placeholder="••••••"
                                value={username}
                                onFocus={() => setActiveField('username')}
                                onChange={(e) => setUsername(e.target.value)}
                                inputMode="text"
                                autoCapitalize="none"
                                autoCorrect="off"
                                className={cn(
                                    "text-center text-3xl tracking-widest font-bold h-16 bg-slate-50 border-2 transition-all duration-200 px-14",
                                    activeField === 'username' ? "border-[#D4AF37] bg-white ring-4 ring-[#D4AF37]/5" : "border-slate-100"
                                )}
                                autoComplete="username"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest pl-1">POS PIN 碼</label>
                            <div className="relative group">
                                <Input
                                    type={showPin ? "text" : "password"}
                                    value={pin}
                                    onFocus={() => setActiveField('pin')}
                                    readOnly
                                    onChange={e => setPin(e.target.value)}
                                    placeholder="••••••"
                                    className={cn(
                                        "text-center text-3xl tracking-widest font-bold h-16 bg-slate-50 border-2 transition-all duration-200 px-14",
                                        activeField === 'pin' ? "border-[#D4AF37] bg-white ring-4 ring-[#D4AF37]/5" : "border-slate-100"
                                    )}
                                    autoComplete="current-password"
                                    suppressHydrationWarning
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPin(!showPin)}
                                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-300 hover:text-[#D4AF37] transition-colors p-1"
                                >
                                    {showPin ? <Eye size={20} /> : <EyeOff size={20} />}
                                </button>
                            </div>
                        </div>
                    </div>

                    {error && (
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertTitle>錯誤</AlertTitle>
                            <AlertDescription>{error}</AlertDescription>
                        </Alert>
                    )}

                    <div className={styles.keypad}>
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                            <Button
                                key={num}
                                variant="outline"
                                className={styles.keyButton}
                                onClick={() => handleInput(num.toString())}
                            >
                                {num}
                            </Button>
                        ))}
                        <Button
                            variant="outline"
                            className={styles.clearButton}
                            onClick={handleClear}
                        >
                            C
                        </Button>
                        <Button
                            variant="outline"
                            className={styles.keyButton}
                            onClick={() => handleInput('0')}
                        >
                            0
                        </Button>
                        <Button
                            variant="outline"
                            className={styles.backspaceButton}
                            onClick={handleBackspace}
                        >
                            ⌫
                        </Button>
                    </div>

                    <Button
                        className={styles.loginButton}
                        onClick={handleLogin}
                        disabled={loading || pin.length < 4}
                    >
                        {loading ? '登入中...' : '登入'}
                    </Button>

                    {needsSetup && <Link href="/login/setup" className="block rounded-lg border border-amber-300 bg-amber-50 p-4 text-center text-sm font-semibold text-amber-950">全新系統？設定第一位老闆與店鋪</Link>}
                    <div className="grid grid-cols-2 gap-3 border-t pt-4 text-center text-sm"><Link href="/login/register" className="rounded-lg bg-slate-50 px-3 py-3 font-medium hover:bg-slate-100">建立個人帳號</Link><Link href="/login/recover" className="rounded-lg bg-slate-50 px-3 py-3 font-medium hover:bg-slate-100">忘記帳號或密碼</Link></div>
                </CardContent>
            </Card>
        </div>
    );
}
