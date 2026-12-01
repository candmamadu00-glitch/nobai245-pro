import axios from 'axios';
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Sentry from '@sentry/react-native';
import { updateSocketToken } from './passengerSocket';
import { SecureStorage } from './storage';

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com').replace(/\/api\/?$/, '');
const EXPECTED_PACKAGE = 'com.mamadubalde.nobai245passageiro';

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

export { SecureStorage };

export const api = axios.create({
  baseURL: `${API_URL}/api`,
  timeout: 25000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (err: unknown) => void }> = [];
let onSignOutHandler: (() => void) | null = null;

export const setUnauthorizedHandler = (handler: () => void) => {
  onSignOutHandler = handler;
};

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((promise) => {
    if (error) promise.reject(error);
    else promise.resolve(token!);
  });
  failedQueue = [];
};

api.interceptors.request.use(
  async (config) => {
    const token = await SecureStorage.getItem('@bai245:accessToken');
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

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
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
        const refreshToken = await SecureStorage.getItem('@bai245:refreshToken');
        if (!refreshToken) {
          throw new Error('SECURE_AUTH_EXPIRED: Nenhum Refresh Token disponível.');
        }

        const res = await axios.post(
          `${API_URL}/api/passengers/refresh-token`,
          { refreshToken },
          { timeout: 10000 }
        );
        const { accessToken } = res.data;

        if (!accessToken) {
          throw new Error('SECURE_AUTH_FAILED: Resposta inválida do servidor.');
        }

        await SecureStorage.setItem('@bai245:accessToken', accessToken);
        updateSocketToken(accessToken);

        api.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;

        processQueue(null, accessToken);
        return api(originalRequest);
      } catch (refreshErr: any) {
        processQueue(refreshErr, null);
        const status = refreshErr?.response?.status;
        if (status === 401 || status === 403) {
          await SecureStorage.removeItem('@bai245:accessToken');
          await SecureStorage.removeItem('@bai245:refreshToken');
          delete api.defaults.headers.common['Authorization'];
          if (onSignOutHandler) onSignOutHandler();
        } else {
          Sentry.captureException(refreshErr);
        }

        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// 📱 Função auxiliar para pagamento Mobile Money via API
export const initiateMobileMoneyPayment = async (payload: {
  phone: string;
  amount: number;
  provider: 'ORANGE_MONEY' | 'MTN_MOMO';
  passengerId: string;
}, options?: { signal?: AbortSignal }) => {
  const response = await api.post('/passengers/payments/initiate', payload, {
    signal: options?.signal,
  });
  return response.data;
};