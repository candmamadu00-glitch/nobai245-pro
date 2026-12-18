import React, { useState, useEffect } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { api, getSystemHealth } from '../services/api';
import type { SystemHealthResponse } from '../services/api';
import { adminSocket } from '../services/adminSocket';
import { useAdminSocket } from '../hooks/useAdminSocket';
import { AdminNotificationCenter } from './AdminNotificationCenter';
import { GlobalCommandSearch } from './GlobalCommandSearch';
import { AdminCopilotWidget } from './AdminCopilotWidget';
import {
  LayoutDashboard,
  Radio,
  Car,
  ShieldAlert,
  MapPin,
  UserCheck,
  Users,
  UserX,
  UserCog,
  DollarSign,
  Ticket,
  Star,
  Settings,
  LogOut,
  Menu,
  X,
  Download,
  Tag,
  Megaphone,
  KeyRound,
  BarChart3,
  Building2,
  Award,
  Activity,
  Wifi,
  WifiOff,
  Clock,
  Smartphone,
  Store
} from 'lucide-react';
import './Layout.css';

interface LiveNavBadges {
  activeRides: number;
  pendingDrivers: number;
  openTickets: number;
  activeSos: number;
  pendingStores: number;
  storeDeletions: number;
}

export function Layout() {
  const { signOut, admin, token, inactivityCountdown, resetInactivityTimer } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [socketConnected, setSocketConnected] = useState<boolean>(adminSocket.connected);
  const [navBadges, setNavBadges] = useState<LiveNavBadges>({
    activeRides: 0,
    pendingDrivers: 0,
    openTickets: 0,
    activeSos: 0,
    pendingStores: 0,
    storeDeletions: 0,
  });

  const location = useLocation();
  const navigate = useNavigate();

  const {
    incomingSosAlert,
    notifications,
    unreadCount,
    soundMuted,
    toggleSoundMute,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    clearNotifications,
  } = useAdminSocket(admin?.id, token || undefined);
  const [dismissedSosId, setDismissedSosId] = useState<string | null>(null);

  const role = admin?.role || 'OPERATOR';
  const canAccessFinance = ['SUPER_ADMIN', 'ADMIN', 'FINANCE'].includes(role);
  const canAccessSystemAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(role);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  useEffect(() => {
    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);

    adminSocket.on('connect', onConnect);
    adminSocket.on('disconnect', onDisconnect);
    setSocketConnected(adminSocket.connected);

    let mounted = true;
    const checkHealthAndBadges = async () => {
      try {
        const res = await getSystemHealth();
        if (mounted) setHealth(res);
      } catch {
        if (mounted) setHealth({ status: 'degraded' });
      }

      try {
        const [metricsRes, mktRes] = await Promise.all([
          api.get('/admin/dashboard/metrics').catch(() => null),
          api.get('/marketplace/admin/overview').catch(() => null),
        ]);
        const mktStores = (Array.isArray(mktRes?.data?.stores) ? mktRes.data.stores : []).filter((s: any) => !s.isDeleted);
        const storeDeletions = mktStores.filter((s: any) => Boolean(s.deletionRequest)).length;
        const pendingStores = mktStores.filter((s: any) => !s.isApproved).length;
        if (mounted) {
          setNavBadges((prev) => ({
            activeRides: metricsRes?.data ? Number(metricsRes.data.corridasEmAndamento || 0) : prev.activeRides,
            pendingDrivers: metricsRes?.data ? Number(metricsRes.data.motoristasPendentes || 0) : prev.pendingDrivers,
            openTickets: metricsRes?.data ? Number(metricsRes.data.ticketsAbertos || 0) : prev.openTickets,
            activeSos: metricsRes?.data ? Number(metricsRes.data.alertasSosAtivos || 0) : prev.activeSos,
            pendingStores: mktRes?.data ? pendingStores : prev.pendingStores,
            storeDeletions: mktRes?.data ? storeDeletions : prev.storeDeletions,
          }));
        }
      } catch {}
    };

    checkHealthAndBadges();
    const healthTimer = window.setInterval(checkHealthAndBadges, 35000);

    return () => {
      mounted = false;
      adminSocket.off('connect', onConnect);
      adminSocket.off('disconnect', onDisconnect);
      window.clearInterval(healthTimer);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  const activeGlobalSos =
    incomingSosAlert &&
    incomingSosAlert.status === 'ACTIVE' &&
    incomingSosAlert.id !== dismissedSosId &&
    !location.pathname.startsWith('/sos');

  const isCoreOnline = health?.status === 'ok' || health?.status === 'online';
  const isCoreDegraded = health?.status === 'degraded' || health?.status === 'offline';

  return (
    <div className="app-layout">
      {/* CABEÇALHO SUPERIOR FIXO (MOBILE) */}
      <header className="mobile-header">
        <button
          type="button"
          className="menu-toggle-btn"
          onClick={() => setIsMobileMenuOpen((prev) => !prev)}
          aria-label="Abrir Menu"
        >
          {isMobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>

        <div className="mobile-logo" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <img
            src="/logo-pwa.png"
            alt="Nô Bai 245"
            style={{ width: 26, height: 26, objectFit: 'contain' }}
          />
          <span><span className="logo-accent">NÔ BAI</span> 245</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AdminNotificationCenter
            notifications={notifications}
            unreadCount={unreadCount}
            soundMuted={soundMuted}
            onToggleMute={toggleSoundMute}
            onMarkRead={markNotificationAsRead}
            onMarkAllRead={markAllNotificationsAsRead}
            onClearAll={clearNotifications}
          />
          {deferredPrompt && (
            <button type="button" className="pwa-install-icon-btn" onClick={handleInstallApp} title="Instalar App">
              <Download size={18} />
            </button>
          )}
        </div>
      </header>

      {isMobileMenuOpen && (
        <div
          className="drawer-backdrop"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* MENU LATERAL ENTERPRISE (4 DOMÍNIOS OPERACIONAIS) */}
      <aside className={`sidebar-drawer ${isMobileMenuOpen ? 'drawer-open' : ''}`}>
        <div className="sidebar-brand-box">
          <div className="brand-logo-row">
            <div className="brand-icon" style={{ background: 'transparent', padding: 0 }}>
              <img
                src="/logo-pwa.png"
                alt="Nô Bai 245"
                style={{ width: 32, height: 32, objectFit: 'contain' }}
              />
            </div>
            <div>
              <h1 className="brand-title">NÔ BAI 245</h1>
              <p className="brand-subtitle">CENTRAL ENTERPRISE</p>
            </div>
          </div>
          {admin?.role && <span className="admin-role-pill">{admin.role}</span>}

          <div
            style={{
              marginTop: '10px',
              display: 'flex',
              gap: '6px',
              flexWrap: 'wrap'
            }}
          >
            <span
              title={
                isCoreOnline
                  ? `Servidor online • PostgreSQL: ${health?.checks?.database?.latencyMs ?? '-'}ms • Redis: ${health?.checks?.redis?.latencyMs ?? '-'}ms`
                  : isCoreDegraded
                    ? 'Falha ou lentidão detectada no servidor principal'
                    : 'Verificando status do servidor, PostgreSQL e Redis...'
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '10px',
                fontWeight: 700,
                padding: '3px 7px',
                borderRadius: '4px',
                backgroundColor: isCoreOnline
                  ? 'rgba(16, 185, 129, 0.15)'
                  : isCoreDegraded
                    ? 'rgba(239, 68, 68, 0.18)'
                    : 'rgba(245, 158, 11, 0.18)',
                color: isCoreOnline ? '#34d399' : isCoreDegraded ? '#f87171' : '#fbbf24',
                border: `1px solid ${
                  isCoreOnline
                    ? 'rgba(16, 185, 129, 0.3)'
                    : isCoreDegraded
                      ? 'rgba(239, 68, 68, 0.35)'
                      : 'rgba(245, 158, 11, 0.35)'
                }`
              }}
            >
              <Activity size={11} />
              {isCoreOnline ? 'CORE: ONLINE' : isCoreDegraded ? 'CORE: INSTÁVEL' : 'CORE: VERIFICANDO'}
            </span>

            <span
              title="Conexão em tempo real WebSocket"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '10px',
                fontWeight: 700,
                padding: '3px 7px',
                borderRadius: '4px',
                backgroundColor: socketConnected ? 'rgba(14, 165, 233, 0.15)' : 'rgba(239, 68, 68, 0.18)',
                color: socketConnected ? '#38bdf8' : '#f87171',
                border: `1px solid ${socketConnected ? 'rgba(14, 165, 233, 0.3)' : 'rgba(239, 68, 68, 0.35)'}`
              }}
            >
              {socketConnected ? <Wifi size={11} /> : <WifiOff size={11} />}
              {socketConnected ? 'LIVE: ATIVO' : 'LIVE: OFF'}
            </span>
          </div>
        </div>

        <nav className="sidebar-menu">
          <div className="menu-category">
            <span className="category-label">1. OPERAÇÃO AO VIVO</span>
            <NavLink to="/" end className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <LayoutDashboard size={18} />
              <span>Centro de Comando</span>
            </NavLink>
            <NavLink to="/radar" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Radio size={18} />
              <span>Radar & Mapa Ao Vivo</span>
              <span className="pill-badge pill-live">LIVE</span>
            </NavLink>
            <NavLink to="/rides" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Car size={18} />
              <span>Gestão de Corridas</span>
              {navBadges.activeRides > 0 && (
                <span className="pill-badge pill-live">{navBadges.activeRides}</span>
              )}
            </NavLink>
            <NavLink to="/sos" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <ShieldAlert size={18} />
              <span>Alertas SOS</span>
              <span className="pill-badge pill-sos">
                {navBadges.activeSos > 0 ? navBadges.activeSos : 'SOS'}
              </span>
            </NavLink>
          </div>

          <div className="menu-category">
            <span className="category-label">2. FROTA & PASSAGEIROS</span>
            <NavLink to="/driver-requests" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <UserCheck size={18} />
              <span>Solicitações de Motorista</span>
              {navBadges.pendingDrivers > 0 && (
                <span className="pill-badge pill-warn">{navBadges.pendingDrivers}</span>
              )}
            </NavLink>
            <NavLink to="/drivers" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Users size={18} />
              <span>Frota de Motoristas</span>
            </NavLink>
            <NavLink to="/passengers" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <UserX size={18} />
              <span>Base de Passageiros</span>
            </NavLink>
            <NavLink to="/marketplace" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Store size={18} />
              <span>Lojas & Restaurantes</span>
              {navBadges.storeDeletions > 0 ? (
                <span
                  className="pill-badge pill-warn"
                  style={{ background: '#DC2626', color: '#FFFFFF' }}
                  title="Solicitações de exclusão de loja"
                >
                  {navBadges.storeDeletions} EXCLUIR
                </span>
              ) : navBadges.pendingStores > 0 ? (
                <span className="pill-badge pill-warn" title="Lojas aguardando aprovação">
                  {navBadges.pendingStores}
                </span>
              ) : (
                <span className="pill-badge pill-live">SHOP</span>
              )}
            </NavLink>
            {canAccessFinance && (
              <NavLink to="/corporate" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
                <Building2 size={18} />
                <span>Corporativo & B2B</span>
              </NavLink>
            )}
            {canAccessSystemAdmin && (
              <NavLink to="/admins" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
                <UserCog size={18} />
                <span>Gestão da Equipe</span>
              </NavLink>
            )}
          </div>

          <div className="menu-category">
            <span className="category-label">3. FINANCEIRO & GOVERNANÇA</span>
            {canAccessFinance && (
              <NavLink to="/financial" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
                <DollarSign size={18} />
                <span>Financeiro & Repasses</span>
              </NavLink>
            )}
            {canAccessFinance && (
              <NavLink to="/governance" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
                <Award size={18} />
                <span>Antifraude, Zonas & DRE</span>
              </NavLink>
            )}
            <NavLink to="/landmarks" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <MapPin size={18} />
              <span>Bairros & Pontos</span>
            </NavLink>
            <NavLink to="/analytics" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <BarChart3 size={18} />
              <span>Inteligência & BI</span>
            </NavLink>
          </div>

          <div className="menu-category">
            <span className="category-label">4. ATENDIMENTO & SISTEMA</span>
            <NavLink to="/tickets" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Ticket size={18} />
              <span>Chamados de Suporte</span>
              {navBadges.openTickets > 0 && (
                <span className="pill-badge pill-sos">{navBadges.openTickets}</span>
              )}
            </NavLink>
            <NavLink to="/ratings" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Star size={18} />
              <span>Avaliações & Feedbacks</span>
            </NavLink>
            <NavLink to="/promos" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Tag size={18} />
              <span>Cupons & Campanhas</span>
            </NavLink>
            <NavLink to="/broadcast" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Megaphone size={18} />
              <span>Comunicados & Push</span>
            </NavLink>
            <NavLink to="/rentals" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <KeyRound size={18} />
              <span>Aluguéis & Catálogo</span>
              <span className="pill-badge pill-live">3D</span>
            </NavLink>
            <NavLink to="/google-play-tests" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
              <Smartphone size={18} />
              <span>Testes Google Play</span>
              <span className="pill-badge pill-live">PLAY</span>
            </NavLink>
            {canAccessSystemAdmin && (
              <NavLink to="/settings" className={({ isActive }) => `menu-link ${isActive ? 'active' : ''}`}>
                <Settings size={18} />
                <span>Configurações Globais</span>
              </NavLink>
            )}
          </div>
        </nav>

        {deferredPrompt && (
          <div className="pwa-drawer-box">
            <button type="button" onClick={handleInstallApp} className="pwa-install-btn">
              <Download size={16} />
              <span>Instalar App no Telemóvel</span>
            </button>
          </div>
        )}

        <div className="sidebar-footer">
          <button type="button" onClick={() => signOut('manual')} className="logout-btn">
            <LogOut size={18} />
            <span>Encerrar Sessão</span>
          </button>
        </div>
      </aside>

      {/* ÁREA PRINCIPAL DO CONTEÚDO */}
      <main className="main-content-wrapper">
        <header className="desktop-topbar">
          <div className="desktop-topbar-left">
            <span className="topbar-live-pill">
              <span className="topbar-dot" /> Central Operacional Guiné-Bissau
              <svg
                width="18"
                height="12"
                viewBox="0 0 18 12"
                aria-hidden="true"
                style={{ display: 'inline-block', verticalAlign: 'middle', borderRadius: 2, marginLeft: 5, flexShrink: 0, boxShadow: '0 0 0 1px rgba(15,23,42,0.12)' }}
              >
                <rect x="0" y="0" width="6" height="12" fill="#CE1126" />
                <rect x="6" y="0" width="12" height="6" fill="#FCD116" />
                <rect x="6" y="6" width="12" height="6" fill="#009E49" />
                <polygon
                  points="3,4 3.46,5.37 4.9,5.38 3.74,6.24 4.18,7.62 3,6.78 1.82,7.62 2.26,6.24 1.1,5.38 2.54,5.37"
                  fill="#000000"
                />
              </svg>
            </span>
            <GlobalCommandSearch />
          </div>

          <div className="desktop-topbar-right">
            <AdminNotificationCenter
              notifications={notifications}
              unreadCount={unreadCount}
              soundMuted={soundMuted}
              onToggleMute={toggleSoundMute}
              onMarkRead={markNotificationAsRead}
              onMarkAllRead={markAllNotificationsAsRead}
              onClearAll={clearNotifications}
            />

            <div className="topbar-admin-chip">
              <div className="topbar-avatar">
                {(admin?.name || 'A').charAt(0).toUpperCase()}
              </div>
              <div className="topbar-admin-meta">
                <strong>{admin?.name || 'Administrador'}</strong>
                <span>{admin?.role || 'OPERATOR'}</span>
              </div>
            </div>
          </div>
        </header>

        {inactivityCountdown !== null && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              backgroundColor: '#fef3c7',
              border: '1px solid #f59e0b',
              color: '#92400e',
              padding: '12px 16px',
              borderRadius: '10px',
              marginBottom: '16px',
              fontSize: '13px',
              fontWeight: 600
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={18} />
              <span>
                Sessão será bloqueada automaticamente por inatividade em <strong>{inactivityCountdown}s</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={resetInactivityTimer}
              style={{
                backgroundColor: '#d97706',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '6px 14px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Continuar Conectado
            </button>
          </div>
        )}

        {activeGlobalSos && incomingSosAlert && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              backgroundColor: '#dc2626',
              color: '#ffffff',
              padding: '14px 18px',
              borderRadius: '10px',
              marginBottom: '18px',
              boxShadow: '0 8px 20px rgba(220, 38, 38, 0.35)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <ShieldAlert size={22} />
              <div>
                <div style={{ fontWeight: 800, fontSize: '14px' }}>
                  ALERTA SOS ATIVO — {incomingSosAlert.userType === 'DRIVER' ? 'MOTORISTA' : 'PASSAGEIRO'}
                </div>
                <div style={{ fontSize: '12px', opacity: 0.95 }}>
                  {incomingSosAlert.driver?.fullName || incomingSosAlert.passenger?.fullName || 'Usuário em emergência'} •{' '}
                  {incomingSosAlert.driver?.phone || incomingSosAlert.passenger?.phone || 'Sem telefone'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => navigate('/sos')}
                style={{
                  backgroundColor: '#ffffff',
                  color: '#dc2626',
                  border: 'none',
                  borderRadius: '7px',
                  padding: '8px 14px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Abrir Central SOS
              </button>
              <button
                type="button"
                onClick={() => setDismissedSosId(incomingSosAlert.id)}
                style={{
                  backgroundColor: 'rgba(0,0,0,0.2)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '7px',
                  padding: '8px 10px',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                Ocultar
              </button>
            </div>
          </div>
        )}

        <Outlet />
        <AdminCopilotWidget />
      </main>
    </div>
  );
}