import axios from 'axios';
import type { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { disconnectAdminSocket } from './adminSocket';

const rawUrl = import.meta.env?.VITE_API_URL || 'https://api.nobai245.com';
const cleanUrl = rawUrl.replace(/\/$/, '');

export const BASE_SERVER_URL = cleanUrl.replace(/\/api$/, '');
export const API_URL = cleanUrl.endsWith('/api') ? cleanUrl : `${cleanUrl}/api`;

export const api = axios.create({
  baseURL: API_URL,
  timeout: 20000,
  headers: {
    'X-Requested-With': 'XMLHttpRequest'
  }
});

let isRedirectingToLogin = false;

api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('@bai245:admin_token');
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as (InternalAxiosRequestConfig & { _retryCount?: number }) | undefined;
    const status = error.response?.status;

    // Retry seguro APENAS para requisições de leitura (GET) em falhas transitórias de rede/gateway
    const isIdempotentGet = config?.method?.toUpperCase() === 'GET';
    const isTransientFailure = !status || status === 502 || status === 503 || status === 504;

    if (config && isIdempotentGet && isTransientFailure && (config._retryCount || 0) < 1) {
      config._retryCount = (config._retryCount || 0) + 1;
      await new Promise((resolve) => setTimeout(resolve, 900));
      return api.request(config);
    }

    if (status === 401) {
      localStorage.removeItem('@bai245:admin_token');
      localStorage.removeItem('@bai245:admin_user');
      disconnectAdminSocket();

      if (!window.location.pathname.startsWith('/login') && !isRedirectingToLogin) {
        isRedirectingToLogin = true;
        window.location.href = '/login?reason=expired';
      }
    }

    return Promise.reject(error);
  }
);

export interface SystemHealthResponse {
  status: 'ok' | 'online' | 'degraded' | 'offline';
  uptime?: number;
  uptimeSec?: number;
  checks?: {
    database?: { status: string; latencyMs?: number };
    redis?: { status: string; latencyMs?: number };
  };
}

export const getSystemHealth = async (): Promise<SystemHealthResponse> => {
  const response = await axios.get<SystemHealthResponse>(`${BASE_SERVER_URL}/health`, {
    timeout: 6000
  });
  return response.data;
};

// ==========================================
// 🛰️ TELEMETRIA GPS DA CORRIDA
// ==========================================
export const getRideTelemetry = async (rideId: string) => {
  const response = await api.get(`/admin/rides/${rideId}/telemetry`);
  return response.data;
};

// ==========================================
// 💳 PAGAMENTOS MOBILE MONEY
// ==========================================
export interface InitiatePaymentDTO {
  phone: string;
  amount: number;
  provider: 'ORANGE_MONEY' | 'MTN_MOMO';
  passengerId: string;
}

export const initiateMobileMoneyPayment = async (data: InitiatePaymentDTO) => {
  const response = await api.post('/payments/mobile-money/initiate', data);
  return response.data;
};

export const checkPaymentStatus = async (transactionId: string) => {
  const response = await api.get(`/payments/mobile-money/status/${transactionId}`);
  return response.data;
};

// ==========================================
// 📍 RASTREAMENTO PÚBLICO DE CORRIDA
// ==========================================
export const getRideTracking = async (rideId: string) => {
  const response = await api.get(`/rides/tracking/${rideId}`);
  return response.data;
};

export default api;



// ==========================================
// 🧪 TELEMETRIA DE TESTES FECHADOS GOOGLE PLAY
// ==========================================
export interface GooglePlayDailyPoint {
  date: string;
  activeTesters: number;
  sessions: number;
  meetsDailyTarget: boolean;
}

export interface GooglePlayTesterItem {
  userId: string;
  fullName: string;
  phone: string;
  secondaryInfo: string;
  accountStatus: string;
  activeDaysTotal: number;
  activeDaysLast14: number;
  consecutiveStreakDays: number;
  completed14Days: boolean;
  activeToday: boolean;
  totalCheckIns: number;
  firstSeenAt: string;
  lastSeenAt: string;
  lastPlatform: string;
  lastAppVersion: string;
  lastLocale: string;
  activeDates14d: string[];
}

export interface GooglePlayAppMetrics {
  appType: 'DRIVER' | 'PASSENGER';
  registeredAccountsTotal: number;
  uniqueTestersTotal: number;
  uniqueTestersLast14Days: number;
  testersCompleted14Days: number;
  testersWith7PlusDays: number;
  todayActiveTesters: number;
  totalSessions: number;
  daysMeetingDailyTarget: number;
  progressPercent: number;
  goalTestersReached: boolean;
  goalFull14DaysReached: boolean;
  dailySeries: GooglePlayDailyPoint[];
  testers: GooglePlayTesterItem[];
}

export interface GooglePlayTestingReport {
  generatedAt: string;
  todayDate: string;
  windowDates: string[];
  rules: {
    targetTesters: number;
    targetDays: number;
  };
  driver: GooglePlayAppMetrics;
  passenger: GooglePlayAppMetrics;
}

export const getGooglePlayTestingReport = async (targetTesters: 12 | 20 = 12): Promise<GooglePlayTestingReport> => {
  const response = await api.get<GooglePlayTestingReport>('/admin/testing/google-play', {
    params: { target: targetTesters },
  });
  return response.data;
};

// ==========================================
// 🤖 COPILOTO ADMINISTRATIVO NÔ BAI 245
// ==========================================
export interface ProposedAssistantAction {
  id: string;
  type: 'APPROVE_DRIVER' | 'CREATE_PROMO' | 'SEND_BROADCAST' | 'REPLY_TICKET';
  title: string;
  description: string;
  riskLevel: 'LOW' | 'MEDIUM';
  payload: Record<string, any>;
}

export interface AssistantChatResponse {
  reply: string;
  mode?: string;
  proposedAction?: ProposedAssistantAction;
}

export const sendAssistantMessage = async (message: string): Promise<AssistantChatResponse> => {
  const response = await api.post<AssistantChatResponse>('/admin/assistant/chat', { message });
  return response.data;
};

export const executeAssistantAction = async (
  type: ProposedAssistantAction['type'],
  payload: Record<string, any>
): Promise<{ success: boolean; message: string }> => {
  const response = await api.post<{ success: boolean; message: string }>('/admin/assistant/execute', {
    type,
    payload,
  });
  return response.data;
};
// ==========================================
// 🛡️ ESCUDO DE SEGURANÇA & MODO PÂNICO
// ==========================================
export interface SecurityBanItem {
  key: string;
  type: 'IP' | 'DEVICE' | 'USER';
  reason: string;
  expiresAt: number;
  createdAt: number;
}

export interface SecurityIncidentItem {
  id: string;
  severity: 'MEDIUM' | 'HIGH' | 'CRITICAL';
  category: string;
  ipAddress?: string | null;
  deviceId?: string | null;
  userId?: string | null;
  path?: string | null;
  details?: string | null;
  blockedUntil?: string | null;
  createdAt: string;
}

export interface SecurityStatusResponse {
  success: boolean;
  config: {
    emergencyLockdown: boolean;
    lockdownMessage: string;
    minPassengerVersionCode: number;
    minDriverVersionCode: number;
    autoShieldEnabled: boolean;
  };
  activeBans: SecurityBanItem[];
  recentIncidents: SecurityIncidentItem[];
}

export const getSecurityStatus = async (): Promise<SecurityStatusResponse> => {
  const response = await api.get<SecurityStatusResponse>('/admin/security/status');
  return response.data;
};

export const togglePanicMode = async (enabled: boolean, message?: string) => {
  const response = await api.post('/admin/security/panic-mode', { enabled, message });
  return response.data;
};

export const unbanSecurityEntity = async (target: string) => {
  const response = await api.post('/admin/security/unban', { target });
  return response.data;
};
