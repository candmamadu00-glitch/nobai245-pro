import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import {
  Store,
  CheckCircle2,
  XCircle,
  Plus,
  RefreshCw,
  Phone,
  MapPin,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Eye,
  Percent,
} from 'lucide-react';

const glassPanel: React.CSSProperties = {
  background: 'rgba(15, 23, 42, 0.56)',
  backdropFilter: 'blur(20px)',
  WebkitBackdropFilter: 'blur(20px)',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  boxShadow: '0 10px 34px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.10)',
  borderRadius: 18,
};

const glassSubCard: React.CSSProperties = {
  background: 'rgba(30, 41, 59, 0.45)',
  backdropFilter: 'blur(14px)',
  WebkitBackdropFilter: 'blur(14px)',
  border: '1px solid rgba(255, 255, 255, 0.10)',
  borderRadius: 14,
  padding: '14px 16px',
};

export function MarketplaceAdmin() {
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'stores' | 'deleted' | 'brands' | 'orders' | 'payouts'>('stores');
  const [storeFilter, setStoreFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'DELETION'>('ALL');
  const [auditModal, setAuditModal] = useState<{
    orderCode: string;
    messages: any[];
    smsLogs: any[];
  } | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [stats, setStats] = useState<any>({
    totalStores: 0,
    pendingApproval: 0,
    openStores: 0,
    totalBrands: 0,
    totalOrders: 0,
    gmvXof: 0,
    platformCommissionXof: 0,
  });
  const [stores, setStores] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [inspectStore, setInspectStore] = useState<any | null>(null);

  // Nova Marca Oficial
  const [brandName, setBrandName] = useState('');
  const [brandVertical, setBrandVertical] = useState('RESTAURANT');
  const [brandDesc, setBrandDesc] = useState('');
  const [savingBrand, setSavingBrand] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/marketplace/admin/overview');
      if (res.data?.success) {
        setStats(res.data.stats || {});
        setStores(res.data.stores || []);
        setBrands(res.data.brands || []);
        setOrders(res.data.orders || []);
        setPayouts(res.data.payouts || []);
      }
    } catch (err) {
      console.error('Erro ao carregar overview do marketplace:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleToggleApprove = async (store: any, targetState?: boolean) => {
    const nextApproved = typeof targetState === 'boolean' ? targetState : !store.isApproved;
    const msg = nextApproved
      ? `Aprovar e publicar "${store.name}" para todos os clientes do Nô Bai 245?`
      : `Suspender "${store.name}" e ocultá-la dos clientes?`;
    if (!window.confirm(msg)) return;
    try {
      await api.patch(`/marketplace/admin/stores/${store.id}/approve`, {
        isApproved: nextApproved,
      });
      if (inspectStore?.id === store.id) {
        setInspectStore({ ...inspectStore, isApproved: nextApproved });
      }
      loadOverview();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao atualizar status da loja.');
    }
  };

  const handleUpdateCommission = async (store: any) => {
    const raw = window.prompt(`Nova taxa de comissão (%) para ${store.name}:`, String(store.commissionRate || 12));
    if (raw === null) return;
    const rate = Number(raw);
    if (Number.isNaN(rate) || rate < 0 || rate > 50) {
      alert('Informe um percentual entre 0% e 50%.');
      return;
    }
    try {
      await api.patch(`/marketplace/admin/stores/${store.id}/approve`, { commissionRate: rate });
      loadOverview();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao atualizar comissão.');
    }
  };

  const handleCreateBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) return;
    setSavingBrand(true);
    try {
      await api.post('/marketplace/admin/brands', {
        name: brandName.trim(),
        vertical: brandVertical,
        description: brandDesc.trim() || undefined,
      });
      setBrandName('');
      setBrandDesc('');
      loadOverview();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao cadastrar marca.');
    } finally {
      setSavingBrand(false);
    }
  };

  const handleCompletePayout = async (payoutId: string) => {
    const ref = window.prompt('Referência da transferência Mobile Money (opcional):', `MM-${Date.now()}`);
    if (ref === null) return;
    try {
      await api.patch(`/marketplace/admin/payouts/${payoutId}`, {
        status: 'COMPLETED',
        reference: ref.trim() || undefined,
      });
      loadOverview();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao concluir repasse.');
    }
  };

  
  const handleProcessStoreDeletion = async (store: any, action: 'APPROVE_DELETE' | 'REJECT_REQUEST') => {
    const confirmMsg =
      action === 'APPROVE_DELETE'
        ? `CONFIRMAR EXCLUSÃO de "${store.name}"? Esta ação removerá o catálogo e encerrará definitivamente o estabelecimento.`
        : `Rejeitar o pedido de exclusão e manter "${store.name}" cadastrada?`;
    if (!window.confirm(confirmMsg)) return;
    try {
      await api.post(`/marketplace/admin/stores/${store.id}/process-deletion`, { action });
      loadOverview();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao processar solicitação de exclusão.');
    }
  };

  const handleOpenOrderAudit = async (order: any) => {
    try {
      setLoadingAudit(true);
      const res = await api.get(`/marketplace/admin/orders/${order.id}/audit`);
      setAuditModal({
        orderCode: order.orderCode || order.id,
        messages: Array.isArray(res.data?.messages) ? res.data.messages : [],
        smsLogs: Array.isArray(res.data?.smsLogs) ? res.data.smsLogs : [],
      });
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao carregar auditoria do pedido.');
    } finally {
      setLoadingAudit(false);
    }
  };

  const activeStores = stores.filter((s) => !s.isDeleted);
  const deletedStores = stores.filter((s) => Boolean(s.isDeleted));
  const deletionRequestedStores = activeStores.filter((s) => !!s.deletionRequest);
  const pendingStores = activeStores.filter((s) => !s.isApproved);
  const displayedStores = activeStores.filter((s) => {
    if (storeFilter === 'PENDING') return !s.isApproved;
    if (storeFilter === 'APPROVED') return !!s.isApproved;
    if (storeFilter === 'DELETION') return !!s.deletionRequest;
    return true;
  });

  return (
    <div
      style={{
        padding: '24px',
        color: '#F8FAFC',
        minHeight: '100vh',
        background:
          'radial-gradient(circle at 12% 10%, rgba(250, 204, 21, 0.10), transparent 35%), radial-gradient(circle at 88% 18%, rgba(16, 185, 129, 0.12), transparent 38%), linear-gradient(145deg, #070D19 0%, #0F172A 55%, #09111E 100%)',
      }}
    >
      {/* Cabeçalho Glass */}
      <div
        style={{
          ...glassPanel,
          padding: '20px 24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 20,
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
            <Store size={25} color="#FACC15" />
            Nô Bai Food & Shop — Governança de Lojas e Restaurantes
          </h1>
          <p style={{ color: '#94A3B8', margin: '4px 0 0', fontSize: 13 }}>
            Aprovação obrigatória de novos estabelecimentos, inspeção de catálogos, grandes marcas e repasses em Bissau.
          </p>
        </div>
        <button
          onClick={loadOverview}
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            backdropFilter: 'blur(12px)',
            color: '#F8FAFC',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: 12,
            padding: '10px 16px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontWeight: 700,
          }}
        >
          <RefreshCw size={15} /> Atualizar
        </button>
      </div>

      {/* Alerta de Aprovação Pendente */}
      {pendingStores.length > 0 && (
        <div
          style={{
            background: 'rgba(245, 158, 11, 0.14)',
            backdropFilter: 'blur(18px)',
            border: '1px solid rgba(251, 191, 36, 0.45)',
            borderRadius: 16,
            padding: '14px 20px',
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AlertTriangle size={22} color="#FBBF24" />
            <div>
              <strong style={{ color: '#FDE047', fontSize: 15 }}>
                {pendingStores.length} {pendingStores.length === 1 ? 'estabelecimento aguardando aprovação' : 'estabelecimentos aguardando aprovação'}
              </strong>
              <div style={{ color: '#CBD5E1', fontSize: 12.5 }}>
                Nenhuma loja nova aparece para os clientes até que você revise e aprove neste painel.
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              setTab('stores');
              setStoreFilter('PENDING');
            }}
            style={{
              background: '#FACC15',
              color: '#0F172A',
              border: 'none',
              borderRadius: 10,
              padding: '9px 16px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Revisar Pendentes ({pendingStores.length})
          </button>
        </div>
      )}

      
      {/* Alerta de Solicitações de Exclusão de Loja */}
      {deletionRequestedStores.length > 0 && (
        <div
          style={{
            background: 'rgba(239, 68, 68, 0.16)',
            backdropFilter: 'blur(18px)',
            border: '1px solid rgba(248, 113, 113, 0.45)',
            borderRadius: 16,
            padding: '14px 20px',
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AlertTriangle size={22} color="#F87171" />
            <div>
              <strong style={{ color: '#FCA5A5', fontSize: 15 }}>
                {deletionRequestedStores.length} {deletionRequestedStores.length === 1 ? 'loja solicitou exclusão' : 'lojas solicitaram exclusão'}
              </strong>
              <div style={{ color: '#CBD5E1', fontSize: 12.5 }}>
                Proprietários aguardando processamento administrativo para encerramento definitivo.
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              setTab('stores');
              setStoreFilter('DELETION');
            }}
            style={{
              background: '#EF4444',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 10,
              padding: '9px 16px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Processar Exclusões ({deletionRequestedStores.length})
          </button>
        </div>
      )}

      {/* KPIs Glassmorphism */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: 14, marginBottom: 22 }}>
        <div style={glassSubCard}>
          <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>Aguardando Aprovação</span>
          <strong style={{ display: 'block', fontSize: 22, fontWeight: 900, color: pendingStores.length > 0 ? '#FBBF24' : '#4ADE80', marginTop: 4 }}>
            {pendingStores.length}
          </strong>
        </div>
        <div style={glassSubCard}>
          <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>Lojas Aprovadas / Abertas</span>
          <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, marginTop: 4 }}>
            {activeStores.filter((s) => s.isApproved).length} ({stats.openStores || 0} abertas)
          </strong>
        </div>
        <div style={glassSubCard}>
          <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>Pedidos Totais</span>
          <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, marginTop: 4 }}>{stats.totalOrders || 0}</strong>
        </div>
        <div style={glassSubCard}>
          <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>Volume Entregue (GMV)</span>
          <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, color: '#4ADE80', marginTop: 4 }}>
            {Number(stats.gmvXof || 0).toLocaleString('pt-PT')} XOF
          </strong>
        </div>
        <div style={glassSubCard}>
          <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>Receita Comissão Nô Bai</span>
          <strong style={{ display: 'block', fontSize: 20, fontWeight: 800, color: '#FACC15', marginTop: 4 }}>
            {Number(stats.platformCommissionXof || 0).toLocaleString('pt-PT')} XOF
          </strong>
        </div>
      </div>

      {/* Abas Principais */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
        {[
          { id: 'stores', label: `Estabelecimentos (${activeStores.length})` },
          { id: 'deleted', label: `Histórico de Excluídas (${deletedStores.length})` },
          { id: 'brands', label: `Grandes Marcas (${brands.length})` },
          { id: 'orders', label: `Pedidos Ao Vivo (${orders.length})` },
          { id: 'payouts', label: `Repasses Lojistas (${payouts.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as any)}
            style={{
              padding: '10px 18px',
              borderRadius: 12,
              border: tab === t.id ? '1px solid #FACC15' : '1px solid rgba(255,255,255,0.12)',
              cursor: 'pointer',
              fontWeight: 700,
              backdropFilter: 'blur(12px)',
              background: tab === t.id ? '#FACC15' : 'rgba(30, 41, 59, 0.45)',
              color: tab === t.id ? '#0F172A' : '#E2E8F0',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ ...glassPanel, padding: 40, textAlign: 'center', color: '#94A3B8' }}>Carregando dados do Marketplace...</div>
      ) : tab === 'stores' ? (
        <div style={{ ...glassPanel, padding: 18 }}>
          {/* Filtro Rápido Aprovadas / Pendentes */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            {[
              { id: 'ALL', label: `Todas Ativas (${activeStores.length})` },
              { id: 'PENDING', label: `Pendentes de Aprovação (${pendingStores.length})` },
              { id: 'APPROVED', label: `Aprovadas no Ar (${activeStores.filter((s) => s.isApproved).length})` },
              { id: 'DELETION', label: `Solicitações Exclusão (${deletionRequestedStores.length})` },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setStoreFilter(f.id as any)}
                style={{
                  padding: '7px 14px',
                  borderRadius: 99,
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: '1px solid rgba(255,255,255,0.14)',
                  background: storeFilter === f.id ? 'rgba(250, 204, 21, 0.22)' : 'rgba(15, 23, 42, 0.45)',
                  color: storeFilter === f.id ? '#FACC15' : '#CBD5E1',
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.12)', textAlign: 'left', color: '#94A3B8', fontSize: 12 }}>
                  <th style={{ padding: '12px 14px' }}>Estabelecimento</th>
                  <th style={{ padding: '12px 14px' }}>Segmento</th>
                  <th style={{ padding: '12px 14px' }}>Local & Contato</th>
                  <th style={{ padding: '12px 14px' }}>Comissão</th>
                  <th style={{ padding: '12px 14px' }}>Status Aprovação</th>
                  <th style={{ padding: '12px 14px' }}>Ações Administrativas</th>
                </tr>
              </thead>
              <tbody>
                {displayedStores.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: 28, textAlign: 'center', color: '#94A3B8' }}>
                      Nenhum estabelecimento encontrado neste filtro.
                    </td>
                  </tr>
                ) : (
                  displayedStores.map((s) => (
                    <tr key={s.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.07)', fontSize: 14 }}>
                      <td style={{ padding: '14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          {s.logoUrl ? (
                            <img
                              src={s.logoUrl}
                              alt={s.name}
                              style={{ width: 44, height: 44, borderRadius: 12, objectFit: 'cover', border: '1px solid rgba(255,255,255,0.18)' }}
                            />
                          ) : (
                            <div
                              style={{
                                width: 44,
                                height: 44,
                                borderRadius: 12,
                                background: 'rgba(250, 204, 21, 0.15)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: '#FACC15',
                                fontWeight: 800,
                              }}
                            >
                              {String(s.name || 'L').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <strong style={{ color: '#F8FAFC', fontSize: 15 }}>{s.name}</strong>
                            <div style={{ fontSize: 12, color: '#94A3B8' }}>
                              Proprietário: {s.ownerName} • {s._count?.products || 0} produtos
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '14px' }}>
                        <span style={{ padding: '4px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.08)', fontSize: 12, fontWeight: 700 }}>
                          {s.vertical}
                        </span>
                      </td>
                      <td style={{ padding: '14px', fontSize: 12.5 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#E2E8F0' }}>
                          <MapPin size={13} color="#FACC15" /> {s.neighborhood} — {s.address}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#94A3B8', marginTop: 3 }}>
                          <Phone size={13} color="#4ADE80" /> WhatsApp: {s.whatsappPhone} • {s.payoutProvider}
                        </div>
                      </td>
                      <td style={{ padding: '14px' }}>
                        <button
                          onClick={() => handleUpdateCommission(s)}
                          style={{
                            background: 'rgba(255,255,255,0.08)',
                            border: '1px solid rgba(255,255,255,0.15)',
                            color: '#FACC15',
                            borderRadius: 8,
                            padding: '5px 10px',
                            cursor: 'pointer',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Percent size={12} /> {Number(s.commissionRate || 12)}%
                        </button>
                      </td>
                      <td style={{ padding: '14px' }}>
                        {s.isApproved ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '5px 11px',
                              borderRadius: 99,
                              background: 'rgba(34, 197, 94, 0.18)',
                              border: '1px solid rgba(74, 222, 128, 0.35)',
                              color: '#4ADE80',
                              fontSize: 12,
                              fontWeight: 800,
                            }}
                          >
                            <ShieldCheck size={14} /> APROVADA NO AR
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '5px 11px',
                              borderRadius: 99,
                              background: 'rgba(245, 158, 11, 0.20)',
                              border: '1px solid rgba(251, 191, 36, 0.45)',
                              color: '#FBBF24',
                              fontSize: 12,
                              fontWeight: 800,
                            }}
                          >
                            <Clock size={14} /> AGUARDANDO APROVAÇÃO
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '14px' }}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button
                            onClick={() => setInspectStore(s)}
                            style={{
                              background: 'rgba(56, 189, 248, 0.16)',
                              border: '1px solid rgba(56, 189, 248, 0.35)',
                              color: '#7DD3FC',
                              borderRadius: 9,
                              padding: '7px 11px',
                              cursor: 'pointer',
                              fontWeight: 700,
                              fontSize: 12,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <Eye size={14} /> Catálogo
                          </button>

                          
                          {s.deletionRequest && (
                            <>
                              <button
                                onClick={() => handleProcessStoreDeletion(s, 'APPROVE_DELETE')}
                                title={`Motivo: ${s.deletionRequest.reason}`}
                                style={{
                                  background: '#DC2626',
                                  border: 'none',
                                  color: '#FFFFFF',
                                  borderRadius: 9,
                                  padding: '7px 12px',
                                  cursor: 'pointer',
                                  fontWeight: 800,
                                  fontSize: 12,
                                }}
                              >
                                Processar Exclusão
                              </button>
                              <button
                                onClick={() => handleProcessStoreDeletion(s, 'REJECT_REQUEST')}
                                style={{
                                  background: 'rgba(148, 163, 184, 0.2)',
                                  border: '1px solid rgba(148, 163, 184, 0.4)',
                                  color: '#E2E8F0',
                                  borderRadius: 9,
                                  padding: '7px 10px',
                                  cursor: 'pointer',
                                  fontWeight: 700,
                                  fontSize: 12,
                                }}
                              >
                                Manter Loja
                              </button>
                            </>
                          )}

                          {!s.isApproved ? (
                            <button
                              onClick={() => handleToggleApprove(s, true)}
                              style={{
                                background: '#22C55E',
                                border: 'none',
                                color: '#052E16',
                                borderRadius: 9,
                                padding: '7px 13px',
                                cursor: 'pointer',
                                fontWeight: 800,
                                fontSize: 12,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <CheckCircle2 size={14} /> Aprovar & Publicar
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleApprove(s, false)}
                              style={{
                                background: 'rgba(239, 68, 68, 0.16)',
                                border: '1px solid rgba(248, 113, 113, 0.35)',
                                color: '#F87171',
                                borderRadius: 9,
                                padding: '7px 11px',
                                cursor: 'pointer',
                                fontWeight: 700,
                                fontSize: 12,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <XCircle size={14} /> Suspender
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'deleted' ? (
        <div style={{ ...glassPanel, padding: 18 }}>
          <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#F8FAFC' }}>Histórico de Lojas Excluídas & Encerradas</h3>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#94A3B8' }}>
                Registro definitivo de estabelecimentos removidos da vitrine, preservando dados fiscais, pedidos e auditoria.
              </p>
            </div>
            <span style={{ padding: '6px 12px', borderRadius: 99, background: 'rgba(239, 68, 68, 0.16)', border: '1px solid rgba(248, 113, 113, 0.35)', color: '#FCA5A5', fontSize: 12, fontWeight: 800 }}>
              {deletedStores.length} {deletedStores.length === 1 ? 'loja no histórico' : 'lojas no histórico'}
            </span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.12)', textAlign: 'left', color: '#94A3B8', fontSize: 12 }}>
                  <th style={{ padding: '12px 14px' }}>Loja Excluída</th>
                  <th style={{ padding: '12px 14px' }}>Proprietário & Contato</th>
                  <th style={{ padding: '12px 14px' }}>Segmento</th>
                  <th style={{ padding: '12px 14px' }}>Histórico Financeiro</th>
                  <th style={{ padding: '12px 14px' }}>Motivo & Auditoria</th>
                </tr>
              </thead>
              <tbody>
                {deletedStores.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: 28, textAlign: 'center', color: '#94A3B8' }}>
                      Nenhuma loja excluída registrada no histórico até o momento.
                    </td>
                  </tr>
                ) : (
                  deletedStores.map((s) => (
                    <tr key={s.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.07)', fontSize: 13.5 }}>
                      <td style={{ padding: '14px' }}>
                        <strong style={{ color: '#FCA5A5', fontSize: 14.5 }}>{s.originalName || s.name}</strong>
                        <div style={{ fontSize: 11.5, color: '#94A3B8', marginTop: 2 }}>
                          {s.neighborhood} — {s.address}
                        </div>
                      </td>
                      <td style={{ padding: '14px', fontSize: 12.5 }}>
                        <div style={{ color: '#E2E8F0', fontWeight: 700 }}>{s.ownerName}</div>
                        <div style={{ color: '#94A3B8', marginTop: 2 }}>WhatsApp: {s.whatsappPhone}</div>
                      </td>
                      <td style={{ padding: '14px' }}>
                        <span style={{ padding: '4px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.08)', fontSize: 12, fontWeight: 700 }}>
                          {s.vertical}
                        </span>
                      </td>
                      <td style={{ padding: '14px', fontSize: 12.5 }}>
                        <div style={{ color: '#E2E8F0' }}>{s._count?.orders || 0} pedido(s) concluídos</div>
                        <div style={{ color: '#94A3B8', marginTop: 2 }}>Volume: {Number(s.totalSalesXof || 0).toLocaleString()} XOF</div>
                      </td>
                      <td style={{ padding: '14px', fontSize: 12.5 }}>
                        <div style={{ color: '#FDE68A', fontWeight: 600 }}>
                          {s.deletedRecord?.reason || s.description || 'Encerrada pela administração'}
                        </div>
                        <div style={{ color: '#94A3B8', fontSize: 11.5, marginTop: 3 }}>
                          Excluída em {s.deletedRecord?.deletedAt ? new Date(s.deletedRecord.deletedAt).toLocaleString('pt-PT') : '—'}
                          {s.deletedRecord?.deletedBy ? ` • Por: ${s.deletedRecord.deletedBy}` : ''}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'brands' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
          <form onSubmit={handleCreateBrand} style={{ ...glassPanel, padding: 20 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Cadastrar Grande Marca Oficial</h3>
            <input
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              placeholder="Nome da Marca (ex: Supermercado Bissau)"
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#F8FAFC',
                marginBottom: 10,
              }}
            />
            <select
              value={brandVertical}
              onChange={(e) => setBrandVertical(e.target.value)}
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#F8FAFC',
                marginBottom: 10,
              }}
            >
              <option value="RESTAURANT">Restaurante</option>
              <option value="GROCERY">Supermercado</option>
              <option value="PHARMACY">Farmácia</option>
              <option value="ELECTRONICS">Eletrônicos</option>
              <option value="COSMETICS">Cosméticos</option>
              <option value="FASHION">Moda</option>
            </select>
            <input
              value={brandDesc}
              onChange={(e) => setBrandDesc(e.target.value)}
              placeholder="Descrição curta (opcional)"
              style={{
                width: '100%',
                padding: '11px 14px',
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(255,255,255,0.14)',
                color: '#F8FAFC',
                marginBottom: 14,
              }}
            />
            <button
              type="submit"
              disabled={savingBrand}
              style={{
                width: '100%',
                padding: '11px',
                borderRadius: 10,
                border: 'none',
                background: '#FACC15',
                color: '#0F172A',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <Plus size={16} /> {savingBrand ? 'Salvando...' : 'Adicionar Marca Verificada'}
            </button>
          </form>

          <div style={{ ...glassPanel, padding: 20 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Marcas Verificadas ({brands.length})</h3>
            {brands.length === 0 ? (
              <p style={{ color: '#94A3B8', fontSize: 13 }}>Nenhuma marca oficial cadastrada.</p>
            ) : (
              brands.map((b) => (
                <div key={b.id} style={{ ...glassSubCard, marginBottom: 10 }}>
                  <strong>{b.name}</strong> <span style={{ color: '#FACC15', fontSize: 12 }}>({b.vertical})</span>
                  {b.description && <div style={{ color: '#94A3B8', fontSize: 12, marginTop: 4 }}>{b.description}</div>}
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === 'orders' ? (
        <div style={{ ...glassPanel, padding: 18 }}>
          <h3 style={{ margin: '0 0 14px', fontSize: 16 }}>Pedidos & Auditoria Ao Vivo ({orders.length})</h3>
          {orders.length === 0 ? (
            <p style={{ color: '#94A3B8' }}>Nenhum pedido registrado ainda.</p>
          ) : (
            orders.map((o) => {
              const statusMap: Record<string, string> = {
                PENDING_PAYMENT: 'Aguardando Pagamento',
                AWAITING_STORE: 'Aguardando Aceite da Loja',
                PREPARING: 'Em Preparo',
                READY_FOR_PICKUP: 'Pronto p/ Coleta',
                DRIVER_ASSIGNED: 'Entregador Atribuído',
                OUT_FOR_DELIVERY: 'Em Rota de Entrega',
                DELIVERED: 'Entregue',
                CANCELLED_BY_CUSTOMER: 'Cancelado pelo Cliente',
                CANCELLED_BY_STORE: 'Recusado pela Loja',
                CANCELLED_TIMEOUT: 'Expirado (SLA)',
              };
              return (
                <div key={o.id} style={{ ...glassSubCard, marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 240 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15 }}>#{o.orderCode}</strong>
                      <span style={{ color: '#FACC15', fontWeight: 700 }}>{o.store?.name}</span>
                      <span style={{ fontSize: 11.5, padding: '3px 9px', borderRadius: 99, background: 'rgba(56,189,248,0.16)', color: '#7DD3FC', fontWeight: 700 }}>
                        {statusMap[o.status] || o.status}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: '#CBD5E1', marginTop: 4 }}>
                      Cliente: {o.customerName || 'Consumidor'} ({o.customerPhone || 's/ tel'}) • Entrega: {o.deliveryAddress}
                    </div>
                    <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 3 }}>
                      Itens: {(o.items || []).map((it: any) => `${it.quantity}x ${it.productName}`).join(', ') || 'Sem itens'} • Pagamento: {o.paymentMethod}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ textAlign: 'right' }}>
                      <strong style={{ color: '#4ADE80', fontSize: 15 }}>{Number(o.totalXof).toLocaleString('pt-PT')} XOF</strong>
                      <div style={{ fontSize: 11.5, color: '#94A3B8' }}>
                        Comissão: {Number(o.platformFeeXof || 0).toLocaleString('pt-PT')} XOF
                      </div>
                    </div>
                    <button
                      onClick={() => handleOpenOrderAudit(o)}
                      disabled={loadingAudit}
                      style={{
                        background: 'rgba(250, 204, 21, 0.16)',
                        border: '1px solid rgba(250, 204, 21, 0.45)',
                        color: '#FACC15',
                        borderRadius: 9,
                        padding: '8px 12px',
                        fontWeight: 800,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      Auditar Chat & SMS
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div style={{ ...glassPanel, padding: 18 }}>
          <h3 style={{ margin: '0 0 14px', fontSize: 16 }}>Solicitações de Repasse ({payouts.length})</h3>
          {payouts.length === 0 ? (
            <p style={{ color: '#94A3B8' }}>Nenhum saque solicitado pelos lojistas ainda.</p>
          ) : (
            payouts.map((p) => (
              <div key={p.id} style={{ ...glassSubCard, marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <strong>{p.store?.name}</strong> — {p.provider} ({p.destinationPhone})
                  <div style={{ fontSize: 12, color: '#94A3B8' }}>Status: {p.status} {p.reference ? `• Ref: ${p.reference}` : ''}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <strong style={{ color: '#4ADE80', fontSize: 16 }}>{Number(p.amountXof).toLocaleString('pt-PT')} XOF</strong>
                  {p.status !== 'COMPLETED' && (
                    <button
                      onClick={() => handleCompletePayout(p.id)}
                      style={{
                        background: '#22C55E',
                        color: '#052E16',
                        border: 'none',
                        borderRadius: 9,
                        padding: '8px 14px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      Confirmar Transferência
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Modal Glassmorphism de Inspeção do Catálogo antes de Aprovar */}
      {inspectStore && (
        <div
          onClick={() => setInspectStore(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.72)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 9999,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glassPanel,
              width: '100%',
              maxWidth: 680,
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: 24,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 20 }}>{inspectStore.name}</h2>
                <div style={{ fontSize: 12.5, color: '#94A3B8' }}>
                  {inspectStore.vertical} • {inspectStore.neighborhood} ({inspectStore.address}) • WhatsApp: {inspectStore.whatsappPhone}
                </div>
              </div>
              <button
                onClick={() => setInspectStore(null)}
                style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#F8FAFC', borderRadius: 10, padding: '8px 12px', cursor: 'pointer' }}
              >
                Fechar
              </button>
            </div>

            <h4 style={{ margin: '12px 0 10px', color: '#FACC15' }}>
              Produtos Anexados ({inspectStore.products?.length || 0})
            </h4>

            {(inspectStore.products || []).length === 0 ? (
              <div style={{ ...glassSubCard, color: '#94A3B8', textAlign: 'center' }}>
                Esta loja ainda não anexou produtos ao catálogo.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
                {(inspectStore.products || []).map((prod: any) => (
                  <div key={prod.id} style={glassSubCard}>
                    {prod.imageUrl && (
                      <img
                        src={prod.imageUrl}
                        alt={prod.name}
                        style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 10, marginBottom: 8 }}
                      />
                    )}
                    <strong style={{ display: 'block', fontSize: 14 }}>{prod.name}</strong>
                    {prod.description && <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 3 }}>{prod.description}</div>}
                    <div style={{ color: '#4ADE80', fontWeight: 800, marginTop: 6 }}>
                      {Number(prod.priceXof).toLocaleString('pt-PT')} XOF
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              {!inspectStore.isApproved ? (
                <button
                  onClick={() => handleToggleApprove(inspectStore, true)}
                  style={{
                    background: '#22C55E',
                    color: '#052E16',
                    border: 'none',
                    borderRadius: 10,
                    padding: '10px 18px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Aprovar & Liberar Loja Agora
                </button>
              ) : (
                <button
                  onClick={() => handleToggleApprove(inspectStore, false)}
                  style={{
                    background: 'rgba(239, 68, 68, 0.2)',
                    border: '1px solid rgba(248, 113, 113, 0.4)',
                    color: '#F87171',
                    borderRadius: 10,
                    padding: '10px 18px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Suspender Publicação
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Auditoria Administrativa de Chat & SMS */}
      {auditModal && (
        <div
          onClick={() => setAuditModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.78)',
            backdropFilter: 'blur(8px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glassPanel,
              width: '100%',
              maxWidth: 620,
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: 22,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 18, color: '#FACC15' }}>
                Auditoria Chat & SMS — Pedido #{auditModal.orderCode}
              </h3>
              <button
                onClick={() => setAuditModal(null)}
                style={{
                  background: 'rgba(255,255,255,0.1)',
                  border: 'none',
                  color: '#FFFFFF',
                  borderRadius: 8,
                  padding: '6px 12px',
                  cursor: 'pointer',
                  fontWeight: 700,
                }}
              >
                Fechar
              </button>
            </div>

            <h4 style={{ fontSize: 13, color: '#94A3B8', marginBottom: 8 }}>
              Mensagens Trocadas ({auditModal.messages.length})
            </h4>
            {auditModal.messages.length === 0 ? (
              <p style={{ fontSize: 13, color: '#64748B' }}>Nenhuma mensagem registrada neste pedido.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                {auditModal.messages.map((m: any) => (
                  <div key={m.id} style={glassSubCard}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: '#FACC15' }}>
                      {m.senderName} ({m.senderRole}) • {new Date(m.createdAt).toLocaleString('pt-PT')}
                    </div>
                    <div style={{ fontSize: 13.5, color: '#F8FAFC', marginTop: 4 }}>{m.text}</div>
                  </div>
                ))}
              </div>
            )}

            <h4 style={{ fontSize: 13, color: '#94A3B8', marginBottom: 8 }}>
              Logs de SMS Transacionais ({auditModal.smsLogs.length})
            </h4>
            {auditModal.smsLogs.length === 0 ? (
              <p style={{ fontSize: 13, color: '#64748B' }}>Nenhum SMS disparado neste pedido.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {auditModal.smsLogs.map((s: any, idx: number) => (
                  <div key={idx} style={glassSubCard}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: '#4ADE80' }}>
                      Para: {s.to} • {s.timestamp ? new Date(s.timestamp).toLocaleString('pt-PT') : ''}
                    </div>
                    <div style={{ fontSize: 13, color: '#E2E8F0', marginTop: 3 }}>{s.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
