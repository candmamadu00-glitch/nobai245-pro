import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { api } from '../services/api';
import { disconnectAdminSocket } from '../services/adminSocket';
import { syncAdminWebPushSubscription } from '../services/webPush';

export type AdminRole = 'SUPER_ADMIN' | 'ADMIN' | 'OPERATOR' | 'FINANCE';

export interface Admin {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
}

interface AuthContextData {
  admin: Admin | null;
  token: string | null;
  loading: boolean;
  inactivityCountdown: number | null;
  resetInactivityTimer: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: (reason?: 'manual' | 'expired' | 'inactivity') => void;
}

const TOKEN_KEY = '@bai245:admin_token';
const USER_KEY = '@bai245:admin_user';

const AuthContext = createContext<AuthContextData | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const clearSessionState = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    delete api.defaults.headers.common['Authorization'];
    disconnectAdminSocket();
    setAdmin(null);
    setToken(null);
  }, []);

  const signOut = useCallback((reason: 'manual' | 'expired' | 'inactivity' = 'manual') => {
    clearSessionState();
    if (reason === 'expired') {
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = `/login?reason=${reason}`;
      }
    }
  }, [clearSessionState]);

  const resetInactivityTimer = useCallback(() => {}, []);

  // Restauração permanente da sessão ao reabrir o navegador/PWA
  useEffect(() => {
    const storedToken = localStorage.getItem(TOKEN_KEY);
    const storedAdmin = localStorage.getItem(USER_KEY);

    if (storedToken && storedAdmin) {
      try {
        const parsedAdmin = JSON.parse(storedAdmin) as Admin;
        setAdmin(parsedAdmin);
        setToken(storedToken);
        api.defaults.headers.common['Authorization'] = `Bearer ${storedToken}`;
        syncAdminWebPushSubscription();
      } catch {
        clearSessionState();
      }
    }

    setLoading(false);
  }, [clearSessionState]);

  // Sincroniza logout manual entre abas
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === TOKEN_KEY && !e.newValue) {
        clearSessionState();
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [clearSessionState]);

  async function signIn(email: string, password: string) {
    const response = await api.post('/admin/login', { email, password });
    const { token: newToken, admin: adminData } = response.data;

    localStorage.setItem(TOKEN_KEY, newToken);
    localStorage.setItem(USER_KEY, JSON.stringify(adminData));

    api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    setToken(newToken);
    setAdmin(adminData);
    syncAdminWebPushSubscription();
  }

  return (
    <AuthContext.Provider
      value={{
        admin,
        token,
        loading,
        inactivityCountdown: null,
        resetInactivityTimer,
        signIn,
        signOut
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser utilizado dentro de um AuthProvider');
  }
  return context;
}