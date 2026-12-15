import axios from 'axios';
import { useAuthStore } from '../store/auth-store';

// Create Axios Instance
// Default to localhost:8000 if env not set
const getApiUrl = () => {
    if (typeof window !== 'undefined') {
        return '/api/v1';
    }
    // Server-side (SSR) fallback
    return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
};

const API_URL = getApiUrl();

export const apiClient = axios.create({
    baseURL: API_URL,
    headers: {
        'Content-Type': 'application/json',
    },
    timeout: 10000,
});

export interface ResponseBase<T> {
    code: number;
    message: string;
    data: T;
}

// Request Interceptor: Inject Token
apiClient.interceptors.request.use(
    (config) => {
        // FastAPI 集合路由以斜線結尾。避免 307 轉址至後端位址時遺失 Bearer Token。
        if (config.url && /^\/(products|settings|users|materials|categories|shifts|orders|stores|payments|closing|adjustments|invoices|audit|dashboard)\?(.*)$/.test(config.url)) {
            config.url = config.url.replace(/^(\/[^?]+)\?/, '$1/?');
        } else if (config.url && /^\/(products|settings|users|materials|categories|shifts|orders|stores|payments|closing|adjustments|invoices|audit|dashboard)$/.test(config.url)) {
            config.url += '/';
        }
        // Read token from Zustand store (or localStorage directly if outside React context)
        // Accessing Zustand store outside hook:
        const token = useAuthStore.getState().token;

        if (token) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (config.headers as any).Authorization = `Bearer ${token}`;
        } else {
            delete config.headers.Authorization;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// Response Interceptor: Handle 401
apiClient.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response && error.response.status === 401) {
            const path = error.config?.url || '';
            // 登入失敗應留在表單顯示錯誤；已登入憑證失效才清除工作階段。
            if (path !== '/auth/login' && typeof window !== 'undefined') {
                useAuthStore.getState().logout();
                document.cookie = 'token=; path=/; max-age=0';
                document.cookie = 'role=; path=/; max-age=0';
                if (window.location.pathname !== '/login') {
                    window.location.replace('/login');
                }
            }
        }
        return Promise.reject(error);
    }
);
