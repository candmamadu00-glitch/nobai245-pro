import axios from 'axios';
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import { updateSocketToken } from './socket';
import { storage } from './storage';

const RAW_URL = process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com';
const CLEAN_BASE = RAW_URL.replace(/\/+$/, '');
const API_URL = CLEAN_BASE.endsWith('/api') ? CLEAN_BASE : `${CLEAN_BASE}/api`;
const EXPECTED_PACKAGE = 'com.mamadubalde.nobai245motorista';

let cachedPlayHeadersPromise: Promise<Record<string, string>> | null = null;

function getPlayStoreHeaders(): Promise<Record<string, string>> {
  if (cachedPlayHeadersPromise) return cachedPlayHeadersPromise;

  const promise: Promise<Record<string, string>> = (async () => {
    const versionCode = String(Application.nativeBuildVersion || '35');
    const appPackage = String(Application.applicationId || '');

    if (Platform.OS !== 'android') {
      return {
        'x-install-source': 'ios',
        'x-version-code': versionCode,
        'x-device-unique-id': '',
        'x-app-package': appPackage,
      };
    }

    const deviceUniqueId = String(Application.getAndroidId() || '');

    if (appPackage !== EXPECTED_PACKAGE) {
      return {
        'x-install-source': 'expo-go',
        'x-version-code': versionCode,
        'x-device-unique-id': deviceUniqueId,
        'x-app-package': appPackage,
      };
    }

    let installSource = 'sideload';
    try {
      const referrer = await Promise.race<string | null>([
        Application.getInstallReferrerAsync(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      const fromPlayStore =
        typeof referrer === 'string' &&
        referrer.trim().length > 0 &&
        !referrer.includes('(not%20set)') &&
        !referrer.includes('(not set)');
      if (fromPlayStore) {
        installSource = 'com.android.vending';
      }
    } catch {
      installSource = 'sideload';
    }

    return {
      'x-install-source': installSource,
      'x-version-code': versionCode,
      'x-device-unique-id': deviceUniqueId,
      'x-app-package': appPackage,
    };
  })();

  cachedPlayHeadersPromise = promise;
  return promise;
}

let onUnauthorizedCallback: (() => void) | null = null;

export const setUnauthorizedHandler = (handler: () => void) => {
  onUnauthorizedCallback = handler;
};

export const api = axios.create({
  baseURL: API_URL,
  timeout: 15000,
  headers: {
  },
});

api.interceptors.request.use(
  async (config) => {
    const token = await storage.getAccessToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    const playHeaders = await getPlayStoreHeaders();
    if (config.headers) {
      for (const [key, value] of Object.entries(playHeaders)) {
        if (value) config.headers[key] = value;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (err: unknown) => void }> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((promise) => {
    if (error) promise.reject(error);
    else promise.resolve(token!);
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const requestUrl = originalRequest?.url || '';

    const isAuthRoute = requestUrl.includes('/login') || 
                        requestUrl.includes('/register') || 
                        requestUrl.includes('/refresh-token');

    if (error.response?.status === 401 && !originalRequest._retry && !isAuthRoute) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshToken = await storage.getRefreshToken();
        if (!refreshToken) throw new Error('Nenhum Refresh Token disponível.');

        const res = await axios.post(
          `${API_URL}/drivers/refresh-token`,
          { refreshToken },
          { timeout: 10000 }
        );
        const { accessToken } = res.data;

        await storage.setAccessToken(accessToken);
        updateSocketToken(accessToken);

        api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;

        processQueue(null, accessToken);
        return api(originalRequest);
      } catch (refreshErr: any) {
        processQueue(refreshErr, null);
        const status = refreshErr?.response?.status;
        if (status === 401 || status === 403) {
          await storage.clearAuth();
          if (onUnauthorizedCallback) onUnauthorizedCallback();
        }
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(error);
  }
);


export default api;