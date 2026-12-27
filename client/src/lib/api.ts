import axios from 'axios';
import { useAuthStore } from '../store/authStore';

// Use relative /api in dev so Vite's proxy handles routing to the backend.
// In production VITE_API_URL must be set to the absolute API origin.
const API_ORIGIN = import.meta.env.VITE_API_URL?.replace(/\/+$/, '') ?? '';
export const API_BASE_URL = `${API_ORIGIN}/api`;

const api = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        'Content-Type': 'application/json',
    },
});

// Add a request interceptor to include the JWT token in all requests
api.interceptors.request.use(
    (config) => {
        const authState = useAuthStore.getState();
        const token = authState.token;
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        const activeOrgId = authState.activeOrgId || authState.user?.orgId;
        if (activeOrgId && !config.headers['X-LENS-Tenant-Id']) {
            config.headers['X-LENS-Tenant-Id'] = activeOrgId;
        }
        if (typeof window !== 'undefined') {
            config.headers['X-LENS-Client-Page'] = `${window.location.pathname}${window.location.search}`;
        }
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

// Proactive token refresh — fires 2 minutes before the access token expires
let proactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleProactiveRefresh(token: string) {
    if (proactiveRefreshTimer) clearTimeout(proactiveRefreshTimer);
    try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        const msUntilExpiry = payload.exp * 1000 - Date.now();
        const delay = Math.max(0, msUntilExpiry - 2 * 60 * 1000);
        proactiveRefreshTimer = setTimeout(async () => {
            const refreshToken = localStorage.getItem('refreshToken');
            if (!refreshToken) return;
            try {
                const response = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken });
                const { accessToken, hasAgenticAccess } = response.data.data;
                const currentUser = useAuthStore.getState().user!;
                useAuthStore.getState().setAuth(
                    hasAgenticAccess !== undefined ? { ...currentUser, hasAgenticAccess } : currentUser,
                    accessToken
                );
                scheduleProactiveRefresh(accessToken);
            } catch {
                // Stale session — let the next request trigger the reactive 401 path
            }
        }, delay);
    } catch {
        // Malformed token — ignore
    }
}

// Add a response interceptor to handle token refresh and session timeout
let isRefreshing = false;
let failedQueue: any[] = [];

const processQueue = (error: any, token: string | null = null) => {
    failedQueue.forEach(prom => {
        if (error) {
            prom.reject(error);
        } else {
            prom.resolve(token);
        }
    });
    failedQueue = [];
};

api.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config;
        if (!originalRequest) {
            return Promise.reject(error);
        }

        // If error is 401 and we haven't tried to refresh yet
        if (error.response?.status === 401 && !originalRequest._retry) {
            if (isRefreshing) {
                // If already refreshing, queue this request
                return new Promise((resolve, reject) => {
                    failedQueue.push({ resolve, reject });
                }).then(token => {
                    originalRequest._retry = true;
                    originalRequest.headers = originalRequest.headers || {};
                    originalRequest.headers.Authorization = `Bearer ${token}`;
                    return api(originalRequest);
                }).catch(err => {
                    return Promise.reject(err);
                });
            }

            originalRequest._retry = true;
            isRefreshing = true;

            const refreshToken = localStorage.getItem('refreshToken');

            if (!refreshToken) {
                // No refresh token, logout immediately
                useAuthStore.getState().logout();
                window.location.href = '/login';
                return Promise.reject(error);
            }

            try {
                // Attempt to refresh the access token
                const response = await axios.post(`${API_BASE_URL}/auth/refresh`, {
                    refreshToken
                });

                const { accessToken, hasAgenticAccess } = response.data.data;

                // Update the token in the store; patch hasAgenticAccess if the server returned it
                const currentUser = useAuthStore.getState().user!;
                useAuthStore.getState().setAuth(
                    hasAgenticAccess !== undefined
                        ? { ...currentUser, hasAgenticAccess }
                        : currentUser,
                    accessToken
                );
                scheduleProactiveRefresh(accessToken);

                // Update the failed request with new token
                originalRequest.headers = originalRequest.headers || {};
                originalRequest.headers.Authorization = `Bearer ${accessToken}`;

                processQueue(null, accessToken);
                isRefreshing = false;

                // Retry the original request
                return api(originalRequest);
            } catch (refreshError) {
                // Refresh failed - session truly expired
                processQueue(refreshError, null);
                isRefreshing = false;

                useAuthStore.getState().logout();
                window.location.href = '/login';
                return Promise.reject(refreshError);
            }
        }

        return Promise.reject(error);
    }
);

export default api;
