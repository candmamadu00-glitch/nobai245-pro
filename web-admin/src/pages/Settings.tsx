import React, { useEffect, useState } from 'react';
import {
  api,
  getSecurityStatus,
  togglePanicMode,
  unbanSecurityEntity,
} from '../services/api';
import type { SecurityBanItem, SecurityIncidentItem } from '../services/api';
import {
  Save,
  Edit2,
  X,
  AlertCircle,
  Smartphone,
  Building2,
  CheckCircle2,
  Percent,
  Sliders,
  ShieldAlert,
  ShieldCheck,
  Lock,
  Unlock,
  RefreshCw,
  AlertTriangle,
  Wallet,
  Radio,
  Users,
} from 'lucide-react';
import { SharedRideSettingsTab } from '../components/SharedRideSettingsTab';
import './Settings.css';

interface Tariff {
  id: string;
  vehicleType: string;
  baseFare: number;
  perKmFare: number;
  perMinuteFare: number;
  minimumFare: number;
  commissionRate: number;
}

interface SystemConfig {
  adminOrangeNumber: string;
  adminMtnNumber: string;
  defaultCommissionRate: number;
  minDriverBalanceXof?: number;
  globalSurgeActive?: boolean;
  globalSurgeMultiplier?: number;
  autoBlockExpiredDocs?: boolean;
  rideCheckEnabled?: boolean;
  rideCheckDeviationMeters?: number;
  rideCheckStopMinutes?: number;
  rideCheckEscalationSec?: number;
  requirePinByDefault?: boolean;
  emergencyLockdown?: boolean;
  lockdownMessage?: string;
  minPassengerVersionCode?: number;
  minDriverVersionCode?: number;
  autoShieldEnabled?: boolean;
}

type SettingsTab = 'tariffs' | 'shield' | 'ridecheck' | 'accounts' | 'shared';

const DEFAULT_LOCKDOWN_MSG =
  'O Nô Bai 245 está em manutenção preventiva de segurança. Corridas em andamento continuam normalmente. Voltamos em instantes.';

export function Settings() {
  const [activeTab, setActiveTab] = useState<SettingsTab>('tariffs');
  const [tariffs, setTariffs] = useState<Tariff[]>([]);
  const [systemConfig, setSystemConfig] = useState<SystemConfig>({
    adminOrangeNumber: '',
    adminMtnNumber: '',
    defaultCommissionRate: 15,
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<Tariff>>({});

  const [isEditingSystem, setIsEditingSystem] = useState(false);
  const [systemForm, setSystemForm] = useState<SystemConfig>({
    adminOrangeNumber: '',
    adminMtnNumber: '',
    defaultCommissionRate: 15,
  });

  const [activeBans, setActiveBans] = useState<SecurityBanItem[]>([]);
  const [recentIncidents, setRecentIncidents] = useState<SecurityIncidentItem[]>([]);
  const [confirmPanicToggle, setConfirmPanicToggle] = useState(false);
  const [panicLoading, setPanicLoading] = useState(false);
  const [securityLoading, setSecurityLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    fetchData();
    fetchSecurityData();
  }, []);

  const fetchData = async () => {
    try {
      const [tariffsRes, configRes] = await Promise.all([
        api.get('/admin/settings/tariffs'),
        api.get('/admin/settings/system'),
      ]);
      setTariffs(tariffsRes.data || []);
      const cfg = configRes.data || { adminOrangeNumber: '', adminMtnNumber: '', defaultCommissionRate: 15 };
      if (!cfg.lockdownMessage) cfg.lockdownMessage = DEFAULT_LOCKDOWN_MSG;
      setSystemConfig(cfg);
      setSystemForm(cfg);
    } catch (error) {
      console.error('Erro ao carregar dados', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchSecurityData = async () => {
    setSecurityLoading(true);
    try {
      const sec = await getSecurityStatus();
      if (sec?.success) {
        setActiveBans(sec.activeBans || []);
        setRecentIncidents(sec.recentIncidents || []);
        setSystemConfig((prev) => ({
          ...prev,
          emergencyLockdown: sec.config.emergencyLockdown,
          lockdownMessage: sec.config.lockdownMessage || prev.lockdownMessage || DEFAULT_LOCKDOWN_MSG,
          minPassengerVersionCode: sec.config.minPassengerVersionCode,
          minDriverVersionCode: sec.config.minDriverVersionCode,
          autoShieldEnabled: sec.config.autoShieldEnabled,
        }));
        setSystemForm((prev) => ({
          ...prev,
          emergencyLockdown: sec.config.emergencyLockdown,
          lockdownMessage: sec.config.lockdownMessage || prev.lockdownMessage || DEFAULT_LOCKDOWN_MSG,
          minPassengerVersionCode: sec.config.minPassengerVersionCode,
          minDriverVersionCode: sec.config.minDriverVersionCode,
          autoShieldEnabled: sec.config.autoShieldEnabled,
        }));
      }
    } catch (error) {
      console.error('Erro ao carregar telemetria de segurança', error);
    } finally {
      setSecurityLoading(false);
    }
  };

  const notify = (type: 'success' | 'error', text: string) => {
    setFeedbackMsg({ type, text });
    setTimeout(() => setFeedbackMsg(null), 4500);
  };

  const startEditing = (tariff: Tariff) => {
    setEditingId(tariff.id);
    setEditForm(tariff);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditForm({});
  };

  const saveTariff = async (id: string) => {
    try {
      await api.put(`/admin/settings/tariffs/${id}`, editForm);
      setEditingId(null);
      fetchData();
      notify('success', 'Tarifa atualizada com sucesso!');
    } catch {
      notify('error', 'Erro ao salvar a tarifa.');
    }
  };

  const saveSystemConfig = async () => {
    try {
      await api.put('/admin/settings/system', systemForm);
      setSystemConfig(systemForm);
      setIsEditingSystem(false);
      fetchSecurityData();
      notify('success', 'Configurações do sistema atualizadas com sucesso!');
    } catch {
      notify('error', 'Erro ao salvar configurações do sistema.');
    }
  };

  const handleTogglePanic = async () => {
    const nextState = !Boolean(systemConfig.emergencyLockdown);
    setPanicLoading(true);
    try {
      await togglePanicMode(nextState, systemForm.lockdownMessage || DEFAULT_LOCKDOWN_MSG);
      setConfirmPanicToggle(false);
      await fetchSecurityData();
      notify(
        'success',
        nextState
          ? 'MODO PÂNICO ATIVADO: Novos logins e corridas bloqueados; viagens em andamento preservadas.'
          : 'MODO PÂNICO DESATIVADO: Operação normal restabelecida.'
      );
    } catch {
      notify('error', 'Erro ao alterar o estado do Modo Pânico. Verifique permissão SUPER_ADMIN.');
    } finally {
      setPanicLoading(false);
    }
  };

  const handleUnban = async (key: string) => {
    try {
      await unbanSecurityEntity(key);
      notify('success', `Bloqueio removido para ${key}.`);
      fetchSecurityData();
    } catch {
      notify('error', 'Falha ao remover bloqueio.');
    }
  };

  if (loading) {
    return (
      <div className="settings-loading">
        <div className="spinner"></div>
        <span>Carregando parâmetros do sistema...</span>
      </div>
    );
  }

  const isPanicOn = Boolean(systemConfig.emergencyLockdown);
  const icon = (Comp: any, props: any) => React.createElement(Comp, props);

  return (
    <div className="settings-container">
      {feedbackMsg && (
        <div className={`feedback-toast ${feedbackMsg.type}`}>
          {icon(CheckCircle2, { size: 18 })}
          <span>{feedbackMsg.text}</span>
        </div>
      )}

      {isPanicOn && (
        <div
          style={{
            backgroundColor: '#FEF2F2',
            border: '2px solid #DC2626',
            borderRadius: 14,
            padding: '14px 18px',
            marginBottom: 18,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#991B1B', fontWeight: 800, fontSize: 13.5 }}>
            {icon(ShieldAlert, { size: 22, color: '#DC2626' })}
            <span>MODO PÂNICO ATIVO: Novos logins e solicitações suspensos (corridas em curso preservadas).</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('shield')}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: 'none',
              backgroundColor: '#DC2626',
              color: '#FFFFFF',
              fontWeight: 700,
              fontSize: 12.5,
              cursor: 'pointer',
            }}
          >
            Gerenciar Kill Switch
          </button>
        </div>
      )}

      {/* Cabeçalho Executivo */}
      <header className="settings-header-ent">
        <div>
          <div className="settings-eyebrow">
            {icon(ShieldCheck, { size: 13 })}
            <span>Governança, Segurança & Precificação</span>
          </div>
          <h1 className="settings-title-ent">Configurações Globais & Defesa</h1>
          <p className="settings-subtitle-ent">
            Controle o tarifário dinâmico, regras financeiras, RideCheck e o escudo cibernético da plataforma.
          </p>
        </div>
      </header>

      {/* KPIs Executivos de Governança */}
      <div className="settings-kpi-grid">
        <div className="settings-kpi-card">
          <div className="settings-kpi-top">
            <span className="settings-kpi-lbl">Escudo Cibernético</span>
            {icon(isPanicOn ? ShieldAlert : ShieldCheck, {
              size: 18,
              color: isPanicOn ? '#DC2626' : '#059669',
            })}
          </div>
          <span className="settings-kpi-val" style={{ color: isPanicOn ? '#DC2626' : '#059669' }}>
            {isPanicOn ? 'Modo Pânico' : 'Protegido'}
          </span>
          <span className="settings-kpi-sub">
            {activeBans.length === 1
              ? '1 bloqueio cirúrgico ativo'
              : `${activeBans.length} bloqueios cirúrgicos ativos`}
          </span>
        </div>

        <div className="settings-kpi-card">
          <div className="settings-kpi-top">
            <span className="settings-kpi-lbl">Tarifário & Surge</span>
            {icon(Sliders, { size: 18, color: '#2563EB' })}
          </div>
          <span className="settings-kpi-val">
            {systemConfig.globalSurgeActive
              ? `${Number(systemConfig.globalSurgeMultiplier || 1).toFixed(2)}x Ativo`
              : 'Tarifa Normal'}
          </span>
          <span className="settings-kpi-sub">
            {tariffs.length} modalidades ativas • Saldo mín. motorista: {Number(systemConfig.minDriverBalanceXof ?? 0).toLocaleString('pt-PT')} XOF
          </span>
        </div>

        <div className="settings-kpi-card">
          <div className="settings-kpi-top">
            <span className="settings-kpi-lbl">RideCheck & PIN</span>
            {icon(Radio, { size: 18, color: '#7C3AED' })}
          </div>
          <span className="settings-kpi-val">
            {systemConfig.rideCheckEnabled !== false ? 'Monitorando' : 'Desativado'}
          </span>
          <span className="settings-kpi-sub">
            Desvio {systemConfig.rideCheckDeviationMeters ?? 450}m • Parada {systemConfig.rideCheckStopMinutes ?? 3}min
          </span>
        </div>

        <div className="settings-kpi-card">
          <div className="settings-kpi-top">
            <span className="settings-kpi-lbl">Contas Oficiais</span>
            {icon(Wallet, { size: 18, color: '#D97706' })}
          </div>
          <span className="settings-kpi-val">
            {systemConfig.adminOrangeNumber && systemConfig.adminMtnNumber ? '2 Carteiras' : 'Configurar'}
          </span>
          <span className="settings-kpi-sub">Orange Money & Telecel (MTN MoMo)</span>
        </div>
      </div>

      {/* Barra de Navegação por Abas */}
      <nav className="settings-tabs-bar">
        <button
          type="button"
          className={`settings-tab-btn ${activeTab === 'tariffs' ? 'active' : ''}`}
          onClick={() => setActiveTab('tariffs')}
        >
          {icon(Sliders, { size: 16 })}
          <span>Tarifário & Receita</span>
          <span className="tab-count-pill">{tariffs.length}</span>
        </button>

        <button
          type="button"
          className={`settings-tab-btn ${activeTab === 'shield' ? 'active' : ''}`}
          onClick={() => setActiveTab('shield')}
        >
          {icon(ShieldCheck, { size: 16 })}
          <span>Escudo Cibernético & Pânico</span>
          {activeBans.length > 0 && <span className="tab-count-pill danger">{activeBans.length}</span>}
        </button>

        <button
          type="button"
          className={`settings-tab-btn ${activeTab === 'ridecheck' ? 'active' : ''}`}
          onClick={() => setActiveTab('ridecheck')}
        >
          {icon(Radio, { size: 16 })}
          <span>RideCheck & Segurança</span>
        </button>

        <button
          type="button"
          className={`settings-tab-btn ${activeTab === 'accounts' ? 'active' : ''}`}
          onClick={() => setActiveTab('accounts')}
        >
          {icon(Building2, { size: 16 })}
          <span>Contas Oficiais</span>
        </button>

        <button
          type="button"
          className={`settings-tab-btn ${activeTab === 'shared' ? 'active' : ''}`}
          onClick={() => setActiveTab('shared')}
        >
          {icon(Users, { size: 16 })}
          <span>Corridas Partilhadas</span>
        </button>
      </nav>

      {/* ABA 1: TARIFÁRIO & RECEITA */}
      {activeTab === 'tariffs' && (
        <>
          <div className="info-banner">
            {icon(AlertCircle, { size: 20 })}
            <div>
              <strong>Atualização em Tempo Real:</strong> Qualquer alteração no tarifário ou nas regras financeiras reflete instantaneamente nas próximas solicitações.
            </div>
          </div>

          <section className="settings-card">
            <div className="card-header">
              <div className="header-title">
                {icon(Sliders, { size: 20, className: 'icon-primary' })}
                <h2>Tarifário Dinâmico por Categoria</h2>
              </div>
              <span className="status-badge-live">
                <span className="pulse-dot"></span> Motor de Cálculo Ativo
              </span>
            </div>

            <div className="table-wrapper">
              <table className="custom-table">
                <thead>
                  <tr>
                    <th>Categoria</th>
                    <th>Base (XOF)</th>
                    <th>Por KM (XOF)</th>
                    <th>Por Min (XOF)</th>
                    <th>Mínimo (XOF)</th>
                    <th>Comissão (%)</th>
                    <th className="text-right">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {tariffs.map((tariff) => {
                    const isEditing = editingId === tariff.id;
                    const srvType = (tariff as any).serviceType;

                    return (
                      <tr key={tariff.id} className={isEditing ? 'editing-row' : ''}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className="category-pill">{tariff.vehicleType}</span>
                            <span
                              style={{
                                fontSize: 11.5,
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: 99,
                                backgroundColor:
                                  srvType === 'DELIVERY' ? '#FEF3C7' : srvType === 'RENTAL' ? '#E0E7FF' : '#ECFDF5',
                                color:
                                  srvType === 'DELIVERY' ? '#B45309' : srvType === 'RENTAL' ? '#3730A3' : '#047857',
                              }}
                            >
                              {srvType === 'DELIVERY' ? 'Entrega' : srvType === 'RENTAL' ? 'Aluguel' : 'Corrida'}
                            </span>
                          </div>
                        </td>

                        {isEditing ? (
                          <>
                            <td>
                              <input
                                type="number"
                                className="input-table"
                                value={editForm.baseFare ?? ''}
                                onChange={(e) => setEditForm({ ...editForm, baseFare: Number(e.target.value) })}
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                className="input-table"
                                value={editForm.perKmFare ?? ''}
                                onChange={(e) => setEditForm({ ...editForm, perKmFare: Number(e.target.value) })}
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                className="input-table"
                                value={editForm.perMinuteFare ?? ''}
                                onChange={(e) => setEditForm({ ...editForm, perMinuteFare: Number(e.target.value) })}
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                className="input-table"
                                value={editForm.minimumFare ?? ''}
                                onChange={(e) => setEditForm({ ...editForm, minimumFare: Number(e.target.value) })}
                              />
                            </td>
                            <td>
                              <div className="input-with-icon">
                                <input
                                  type="number"
                                  className="input-table"
                                  value={editForm.commissionRate ?? ''}
                                  onChange={(e) => setEditForm({ ...editForm, commissionRate: Number(e.target.value) })}
                                />
                                {icon(Percent, { size: 12 })}
                              </div>
                            </td>
                            <td className="text-right">
                              <div className="table-actions-edit">
                                <button
                                  type="button"
                                  onClick={() => saveTariff(tariff.id)}
                                  className="btn-icon-save"
                                  title="Salvar"
                                >
                                  {icon(Save, { size: 16 })}
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelEditing}
                                  className="btn-icon-cancel"
                                  title="Cancelar"
                                >
                                  {icon(X, { size: 16 })}
                                </button>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td>
                              <strong>{tariff.baseFare?.toLocaleString()} FCFA</strong>
                            </td>
                            <td>{tariff.perKmFare?.toLocaleString()} FCFA</td>
                            <td>{tariff.perMinuteFare?.toLocaleString()} FCFA</td>
                            <td>{tariff.minimumFare?.toLocaleString()} FCFA</td>
                            <td>
                              <span className="commission-tag">{tariff.commissionRate}%</span>
                            </td>
                            <td className="text-right">
                              <button type="button" onClick={() => startEditing(tariff)} className="btn-table-edit">
                                {icon(Edit2, { size: 14 })} Editar
                              </button>
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="settings-card">
            <div className="card-header">
              <div className="header-title">
                {icon(Wallet, { size: 20, className: 'icon-primary' })}
                <h2>Proteção de Receita, Horário de Pico & Compliance Automático</h2>
              </div>
              <button type="button" onClick={saveSystemConfig} className="btn-primary">
                {icon(Save, { size: 15 })} Salvar Regras Operacionais
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
              <div style={{ padding: 16, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>
                  Teto de Dívida / Saldo Mínimo (XOF)
                </label>
                <input
                  type="number"
                  value={systemForm.minDriverBalanceXof ?? 0}
                  onChange={(e) => setSystemForm({ ...systemForm, minDriverBalanceXof: Number(e.target.value) })}
                  className="input-field"
                  style={{ fontWeight: 700 }}
                />
                <p style={{ fontSize: 12, color: '#64748B', marginTop: 6, marginBottom: 0 }}>
                  Ex: <strong>0</strong> exige saldo positivo; <strong>-3000</strong> permite rodar em dinheiro até dever 3.000 XOF.
                </p>
              </div>

              <div style={{ padding: 16, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: 6,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(systemForm.globalSurgeActive)}
                    onChange={(e) => setSystemForm({ ...systemForm, globalSurgeActive: e.target.checked })}
                  />
                  <span>Ativar Tarifa Dinâmica (Pico / Chuva)</span>
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="1"
                  max="3"
                  value={systemForm.globalSurgeMultiplier ?? 1.0}
                  onChange={(e) => setSystemForm({ ...systemForm, globalSurgeMultiplier: Number(e.target.value) })}
                  className="input-field"
                  style={{ fontWeight: 700 }}
                />
                <p style={{ fontSize: 12, color: '#64748B', marginTop: 6, marginBottom: 0 }}>
                  Multiplicador aplicado sobre a tarifa base (ex: <strong>1.25</strong> = +25% nos horários de pico).
                </p>
              </div>

              <div style={{ padding: 16, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: 6,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(systemForm.autoBlockExpiredDocs)}
                    onChange={(e) => setSystemForm({ ...systemForm, autoBlockExpiredDocs: e.target.checked })}
                  />
                  <span>Bloqueio Automático por Doc. Vencido</span>
                </label>
                <p style={{ fontSize: 12.5, color: '#475569', marginTop: 6, marginBottom: 0, lineHeight: 1.45 }}>
                  Impede automaticamente que motoristas com CNH ou Seguro vencidos recebam novas corridas até renovarem.
                </p>
              </div>
            </div>
          </section>
        </>
      )}

      {/* ABA 2: ESCUDO CIBERNÉTICO & MODO PÂNICO */}
      {activeTab === 'shield' && (
        <section
          className="settings-card"
          style={{
            border: isPanicOn ? '2px solid #DC2626' : '1px solid #E2E8F0',
            backgroundColor: isPanicOn ? '#FEF2F2' : '#FFFFFF',
          }}
        >
          <div className="card-header">
            <div className="header-title">
              {icon(isPanicOn ? ShieldAlert : ShieldCheck, {
                size: 22,
                color: isPanicOn ? '#DC2626' : '#059669',
              })}
              <div>
                <h2 style={{ color: isPanicOn ? '#991B1B' : '#0F172A' }}>
                  Escudo Cibernético & Modo Pânico (Kill Switch Inteligente)
                </h2>
                <span style={{ fontSize: 12, color: isPanicOn ? '#B91C1C' : '#64748B', fontWeight: 600 }}>
                  {isPanicOn
                    ? 'MODO PÂNICO ATIVO — Novos logins e pedidos bloqueados (corridas em curso liberadas).'
                    : 'Sistema protegido: ataques isolam apenas o invasor sem derrubar motoristas nem passageiros.'}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" onClick={fetchSecurityData} disabled={securityLoading} className="btn-secondary">
                {icon(RefreshCw, { size: 14 })} {securityLoading ? 'Atualizando...' : 'Atualizar Alertas'}
              </button>

              {!confirmPanicToggle ? (
                <button
                  type="button"
                  onClick={() => setConfirmPanicToggle(true)}
                  style={{
                    padding: '9px 16px',
                    borderRadius: 10,
                    border: 'none',
                    backgroundColor: isPanicOn ? '#059669' : '#DC2626',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: 13,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {icon(isPanicOn ? Unlock : Lock, { size: 15 })}
                  <span>{isPanicOn ? 'Desativar Modo Pânico' : 'Ativar Modo Pânico'}</span>
                </button>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    background: '#FFF1F2',
                    padding: '6px 10px',
                    borderRadius: 10,
                    border: '1px solid #FECDD3',
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 800, color: '#9F1239' }}>
                    {isPanicOn ? 'Confirmar volta ao normal?' : 'Confirmar bloqueio de novos acessos?'}
                  </span>
                  <button
                    type="button"
                    disabled={panicLoading}
                    onClick={handleTogglePanic}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 7,
                      border: 'none',
                      backgroundColor: isPanicOn ? '#059669' : '#B91C1C',
                      color: '#FFFFFF',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    {panicLoading ? 'Aplicando...' : 'Sim, Confirmar'}
                  </button>
                  <button type="button" onClick={() => setConfirmPanicToggle(false)} className="btn-cancel">
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
              <div style={{ padding: 15, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    fontWeight: 800,
                    color: '#0F172A',
                    marginBottom: 6,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={systemForm.autoShieldEnabled !== false}
                    onChange={(e) => setSystemForm({ ...systemForm, autoShieldEnabled: e.target.checked })}
                  />
                  <span>Escudo Cirúrgico Automático</span>
                </label>
                <p style={{ fontSize: 12, color: '#475569', margin: 0, lineHeight: 1.45 }}>
                  Bane automaticamente apenas IPs e aparelhos atacantes (força bruta, sondas /.env e rajadas) sem afetar os clientes.
                </p>
              </div>

              <div style={{ padding: 15, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>
                  Versão Mínima App Passageiro
                </label>
                <input
                  type="number"
                  min="1"
                  value={systemForm.minPassengerVersionCode ?? 1}
                  onChange={(e) =>
                    setSystemForm({
                      ...systemForm,
                      minPassengerVersionCode: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="input-field"
                  style={{ fontWeight: 700 }}
                />
                <p style={{ fontSize: 12, color: '#64748B', marginTop: 5, marginBottom: 0 }}>
                  Bloqueia APKs de passageiros abaixo deste <code>versionCode</code>.
                </p>
              </div>

              <div style={{ padding: 15, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>
                  Versão Mínima App Motorista
                </label>
                <input
                  type="number"
                  min="1"
                  value={systemForm.minDriverVersionCode ?? 1}
                  onChange={(e) =>
                    setSystemForm({
                      ...systemForm,
                      minDriverVersionCode: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="input-field"
                  style={{ fontWeight: 700 }}
                />
                <p style={{ fontSize: 12, color: '#64748B', marginTop: 5, marginBottom: 0 }}>
                  Bloqueia APKs de motoristas abaixo deste <code>versionCode</code>.
                </p>
              </div>
            </div>

            <div style={{ padding: 15, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <label style={{ fontSize: 13, fontWeight: 800, color: '#0F172A' }}>
                  Aviso Oficial Exibido Durante o Modo Pânico
                </label>
                <button type="button" onClick={saveSystemConfig} className="btn-primary">
                  {icon(Save, { size: 14 })} Salvar Parâmetros do Escudo
                </button>
              </div>
              <input
                type="text"
                className="input-field"
                value={systemForm.lockdownMessage ?? DEFAULT_LOCKDOWN_MSG}
                onChange={(e) => setSystemForm({ ...systemForm, lockdownMessage: e.target.value })}
                placeholder="Mensagem exibida aos passageiros e motoristas..."
              />
            </div>

            {activeBans.length > 0 && (
              <div style={{ padding: 15, borderRadius: 12, border: '1px solid #FECACA', backgroundColor: '#FFF5F5' }}>
                <h3
                  style={{
                    fontSize: 13.5,
                    fontWeight: 800,
                    color: '#991B1B',
                    marginTop: 0,
                    marginBottom: 10,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {icon(AlertTriangle, { size: 16 })}
                  <span>Bloqueios Cirúrgicos Ativos ({activeBans.length})</span>
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {activeBans.map((ban) => (
                    <div
                      key={ban.key}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        background: '#FFFFFF',
                        padding: '9px 13px',
                        borderRadius: 9,
                        border: '1px solid #FEE2E2',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ fontSize: 12.5 }}>
                        <strong style={{ fontFamily: 'monospace' }}>{ban.key}</strong> —{' '}
                        <span style={{ color: '#475569' }}>{ban.reason}</span>{' '}
                        <span style={{ color: '#94A3B8' }}>
                          (expira às {new Date(ban.expiresAt).toLocaleTimeString()})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnban(ban.key)}
                        className="btn-secondary"
                        style={{ padding: '5px 11px', fontSize: 12 }}
                      >
                        Desbloquear
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h3 style={{ fontSize: 13.5, fontWeight: 800, color: '#334155', marginTop: 0, marginBottom: 8 }}>
                Últimos Eventos e Tentativas Bloqueadas ({recentIncidents.length})
              </h3>
              {recentIncidents.length === 0 ? (
                <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>
                  Nenhuma tentativa de invasão detectada recentemente.
                </p>
              ) : (
                <div className="table-wrapper" style={{ border: '1px solid #E2E8F0', borderRadius: 12 }}>
                  <table className="custom-table">
                    <thead>
                      <tr>
                        <th>Data/Hora</th>
                        <th>Categoria</th>
                        <th>IP / Origem</th>
                        <th>Status</th>
                        <th>Detalhes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentIncidents.slice(0, 10).map((inc) => {
                        const rawBlockedUntil = (inc as any).blockedUntil as string | null | undefined;
                        const blockedMs = rawBlockedUntil ? new Date(rawBlockedUntil).getTime() : 0;
                        const isMatchedBan =
                          inc.category === 'DEVICE_ABUSE'
                            ? Boolean(inc.deviceId && activeBans.some((b) => b.key === `DEVICE:${inc.deviceId}`))
                            : Boolean(
                                (inc.ipAddress && activeBans.some((b) => b.key === `IP:${inc.ipAddress}`)) ||
                                (inc.deviceId && activeBans.some((b) => b.key === `DEVICE:${inc.deviceId}`))
                              );
                        const isStillActive = Boolean(rawBlockedUntil && blockedMs > Date.now() && isMatchedBan);
                        const isExpired = Boolean(rawBlockedUntil && blockedMs <= Date.now());
                        const isPanicLog = String(inc.category || '').startsWith('PANIC_MODE');
                        const statusLabel = isPanicLog
                          ? 'Registro'
                          : isStillActive
                            ? `Ativo até ${new Date(blockedMs).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
                            : isExpired
                              ? 'Expirado'
                              : rawBlockedUntil
                                ? 'Liberado'
                                : 'Registrado';
                        const statusBg = isStillActive
                          ? '#FEE2E2'
                          : statusLabel === 'Liberado'
                            ? '#ECFDF5'
                            : '#F1F5F9';
                        const statusColor = isStillActive
                          ? '#991B1B'
                          : statusLabel === 'Liberado'
                            ? '#065F46'
                            : '#475569';
                        return (
                          <tr key={inc.id}>
                            <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                              {new Date(inc.createdAt).toLocaleString()}
                            </td>
                            <td>
                              <span
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: 6,
                                  fontSize: 11,
                                  fontWeight: 800,
                                  backgroundColor: inc.severity === 'CRITICAL' ? '#FEE2E2' : '#FEF3C7',
                                  color: inc.severity === 'CRITICAL' ? '#991B1B' : '#92400E',
                                }}
                              >
                                {inc.category}
                              </span>
                            </td>
                            <td style={{ fontFamily: 'monospace', fontSize: 12 }}>
                              {inc.ipAddress || inc.deviceId || '-'}
                            </td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <span
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: 6,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  backgroundColor: statusBg,
                                  color: statusColor,
                                }}
                              >
                                {statusLabel}
                              </span>
                            </td>
                            <td style={{ fontSize: 12.5 }}>{inc.details}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ABA 3: RIDECHECK & SEGURANÇA PROATIVA */}
      {activeTab === 'ridecheck' && (
        <section className="settings-card">
          <div className="card-header">
            <div className="header-title">
              {icon(ShieldCheck, { size: 20, className: 'icon-primary' })}
              <h2>Segurança Proativa (RideCheck) & PIN Obrigatório</h2>
            </div>
            <button
              type="button"
              onClick={saveSystemConfig}
              style={{
                padding: '9px 16px',
                borderRadius: 10,
                border: 'none',
                backgroundColor: '#1E3A8A',
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {icon(Save, { size: 15 })} Salvar Parâmetros de Segurança
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
            <div style={{ padding: 16, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13,
                  fontWeight: 800,
                  color: '#0F172A',
                  marginBottom: 10,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={systemForm.rideCheckEnabled !== false}
                  onChange={(e) => setSystemForm({ ...systemForm, rideCheckEnabled: e.target.checked })}
                />
                <span>Ativar RideCheck Automático</span>
              </label>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13,
                  fontWeight: 800,
                  color: '#0F172A',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={systemForm.requirePinByDefault !== false}
                  onChange={(e) => setSystemForm({ ...systemForm, requirePinByDefault: e.target.checked })}
                />
                <span>PIN Obrigatório por Padrão</span>
              </label>
              <p style={{ fontSize: 12, color: '#64748B', marginTop: 10, marginBottom: 0 }}>
                Monitora desvios de rota e paradas inesperadas durante todas as viagens.
              </p>
            </div>

            <div style={{ padding: 16, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>
                Tolerância de Desvio de Rota (Metros)
              </label>
              <input
                type="number"
                min="150"
                max="3000"
                value={systemForm.rideCheckDeviationMeters ?? 450}
                onChange={(e) => setSystemForm({ ...systemForm, rideCheckDeviationMeters: Number(e.target.value) })}
                className="input-field"
                style={{ fontWeight: 700 }}
              />
              <p style={{ fontSize: 12, color: '#64748B', marginTop: 6, marginBottom: 0 }}>
                Distância máxima fora da rota antes de perguntar "Está tudo bem?" (Padrão: <strong>450m</strong>).
              </p>
            </div>

            <div style={{ padding: 16, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>
                Parada Prolongada na Via (Minutos)
              </label>
              <input
                type="number"
                min="1"
                max="30"
                value={systemForm.rideCheckStopMinutes ?? 3}
                onChange={(e) => setSystemForm({ ...systemForm, rideCheckStopMinutes: Number(e.target.value) })}
                className="input-field"
                style={{ fontWeight: 700 }}
              />
              <p style={{ fontSize: 12, color: '#64748B', marginTop: 6, marginBottom: 0 }}>
                Tempo parado em viagem ativa antes do alerta preventivo (Padrão: <strong>3 min</strong>).
              </p>
            </div>

            <div style={{ padding: 16, borderRadius: 12, border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>
                Escalada Automática sem Resposta (Seg.)
              </label>
              <input
                type="number"
                min="15"
                max="180"
                value={systemForm.rideCheckEscalationSec ?? 45}
                onChange={(e) => setSystemForm({ ...systemForm, rideCheckEscalationSec: Number(e.target.value) })}
                className="input-field"
                style={{ fontWeight: 700 }}
              />
              <p style={{ fontSize: 12, color: '#64748B', marginTop: 6, marginBottom: 0 }}>
                Se não houver resposta em <strong>45s</strong>, dispara SOS automático para a Central.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* ABA 4: CONTAS DE RECEBIMENTO DA EMPRESA */}
      {activeTab === 'accounts' && (
        <section className="settings-card">
          <div className="card-header">
            <div className="header-title">
              {icon(Building2, { size: 20, className: 'icon-primary' })}
              <h2>Contas de Recebimento da Empresa</h2>
            </div>

            {!isEditingSystem ? (
              <button type="button" onClick={() => setIsEditingSystem(true)} className="btn-secondary">
                {icon(Edit2, { size: 15 })} Editar Contas
              </button>
            ) : (
              <div className="button-group">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingSystem(false);
                    setSystemForm(systemConfig);
                  }}
                  className="btn-cancel"
                >
                  {icon(X, { size: 15 })} Cancelar
                </button>
                <button type="button" onClick={saveSystemConfig} className="btn-primary">
                  {icon(Save, { size: 15 })} Salvar Alterações
                </button>
              </div>
            )}
          </div>

          <div className="accounts-grid">
            <div className="account-box orange-theme">
              <div className="account-badge">
                {icon(Smartphone, { size: 16 })}
                <span>Orange Money</span>
              </div>
              <div>
                {isEditingSystem ? (
                  <input
                    type="text"
                    className="input-field"
                    value={systemForm.adminOrangeNumber}
                    onChange={(e) => setSystemForm({ ...systemForm, adminOrangeNumber: e.target.value })}
                    placeholder="Ex: 245950000000"
                  />
                ) : (
                  <span className="account-number">{systemConfig.adminOrangeNumber || 'Não configurado'}</span>
                )}
                <p className="account-desc">
                  Conta oficial que receberá as comissões automatizadas via Orange Money.
                </p>
              </div>
            </div>

            <div className="account-box mtn-theme">
              <div className="account-badge">
                {icon(Smartphone, { size: 16 })}
                <span>Telecel (antigo MTN MoMo)</span>
              </div>
              <div>
                {isEditingSystem ? (
                  <input
                    type="text"
                    className="input-field"
                    value={systemForm.adminMtnNumber}
                    onChange={(e) => setSystemForm({ ...systemForm, adminMtnNumber: e.target.value })}
                    placeholder="Ex: 245960000000"
                  />
                ) : (
                  <span className="account-number">{systemConfig.adminMtnNumber || 'Não configurado'}</span>
                )}
                <p className="account-desc">
                  Conta oficial que receberá as comissões automatizadas via Telecel (antigo MTN MoMo).
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'shared' && <SharedRideSettingsTab />}
    </div>
  );
}