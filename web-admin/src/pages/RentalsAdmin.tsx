import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api } from '../services/api';
import { adminSocket, connectAdminSocket } from '../services/adminSocket';
import { Vehicle3DPreviewWeb } from '../components/Vehicle3DPreviewWeb';
import {
  Car,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Plus,
  Trash2,
  SlidersHorizontal,
  Users,
  Fuel,
  MapPin,
  Clock,
  ShieldCheck,
  AlertTriangle,
  MessageSquare,
  ShieldAlert,
  Lock,
  Phone,
  X,
  Flag,
  Banknote,
} from 'lucide-react';

interface RentalConfig {
  bissauDailyPriceXof: number;
  regionsDailyPriceXof: number;
  minOfferPercent: number;
  maxOfferPercent: number;
  commissionPercent: number;
  maxNegotiationRounds: number;
  offerExpiryMinutes: number;
  defaultFuelPolicy: string;
  depositPercent: number;
  paymentExpiryMinutes: number;
  allowCashWithWalletHold: boolean;
}

interface RentalChatMsg {
  id: string;
  requestId: string;
  senderRole: string;
  senderId?: string | null;
  content: string;
  wasSanitized?: boolean;
  flaggedBypass?: boolean;
  bypassReason?: string | null;
  readAt?: string | null;
  createdAt: string;
}

const DEFAULT_CONFIG: RentalConfig = {
  bissauDailyPriceXof: 50000,
  regionsDailyPriceXof: 75000,
  minOfferPercent: 80,
  maxOfferPercent: 150,
  commissionPercent: 10,
  maxNegotiationRounds: 3,
  offerExpiryMinutes: 60,
  defaultFuelPolicy: 'CLIENT',
  depositPercent: 30,
  paymentExpiryMinutes: 60,
  allowCashWithWalletHold: true,
};

const STATUS_BADGE: Record<string, { label: string; bg: string; color: string; border?: string }> = {
  OPEN: { label: 'Aberto', bg: '#EFF6FF', color: '#2563EB' },
  NEGOTIATING: { label: 'Negociando', bg: '#FFFBEB', color: '#D97706' },
  AWAITING_PAYMENT: { label: 'Aguard. Garantia', bg: '#EEF2FF', color: '#4338CA' },
  CONFIRMED: { label: 'Confirmado (PIN)', bg: '#ECFDF5', color: '#059669' },
  IN_PROGRESS: { label: 'Em Andamento', bg: '#CCFBF1', color: '#0F766E' },
  DISPUTED: { label: 'Em Disputa', bg: '#FEF2F2', color: '#B91C1C', border: '#FECACA' },
  ACCEPTED: { label: 'Aceito (legado)', bg: '#ECFDF5', color: '#047857' },
  COMPLETED: { label: 'Concluído', bg: '#F0FDF4', color: '#166534' },
  DECLINED: { label: 'Recusado', bg: '#FEF2F2', color: '#DC2626' },
  CANCELLED: { label: 'Cancelado', bg: '#F1F5F9', color: '#475569' },
  EXPIRED: { label: 'Expirado', bg: '#F8FAFC', color: '#94A3B8' },
};

const PAYMENT_MODE_LABEL: Record<string, string> = {
  FULL_ESCROW: 'Integral em custódia',
  DEPOSIT_ESCROW: 'Sinal em custódia',
  CASH_HOLD: 'Dinheiro c/ trava na carteira',
};

const PAYMENT_STATUS_LABEL: Record<string, { label: string; bg: string; color: string }> = {
  UNPAID: { label: 'Não pago', bg: '#F1F5F9', color: '#475569' },
  PENDING_PROVIDER: { label: 'Aguardando provedor', bg: '#EEF2FF', color: '#4338CA' },
  AWAITING_DRIVER_HOLD: { label: 'Aguard. trava motorista', bg: '#FFFBEB', color: '#B45309' },
  PAID_ESCROW: { label: 'Retido em custódia', bg: '#ECFDF5', color: '#047857' },
  ESCROW_HELD: { label: 'Retido em custódia', bg: '#ECFDF5', color: '#047857' },
  HELD: { label: 'Retido em custódia', bg: '#ECFDF5', color: '#047857' },
  DEPOSIT_PAID: { label: 'Sinal em custódia', bg: '#ECFDF5', color: '#047857' },
  CASH_HOLD_ACTIVE: { label: 'Trava ativa', bg: '#FEF3C7', color: '#92400E' },
  RELEASED: { label: 'Liberado', bg: '#F0FDF4', color: '#166534' },
  SETTLED: { label: 'Liquidado', bg: '#F0FDF4', color: '#166534' },
  REFUNDED: { label: 'Estornado', bg: '#FEF2F2', color: '#B91C1C' },
};

const BODY_LABELS: Record<string, string> = {
  SEDAN: 'Sedan / Táxi',
  SUV_4X4: 'SUV / 4x4',
  VAN: 'Van / Carrinha',
  MINIBUS: 'Minibus / Autocarro',
  PICKUP: 'Pickup 4x4',
  TOCA_TOCA: 'Toca-Toca',
  MOTO_CARRO: 'Moto-Carro',
  MOTO: 'Moto',
};

type RequestFilter = 'ALL' | 'NEGOTIATION' | 'AWAITING_PAYMENT' | 'ACTIVE' | 'DISPUTED' | 'CLOSED';
type TabId = 'requests' | 'disputes' | 'vehicles' | 'catalog' | 'config';

function fmtXof(n?: number | null) {
  return `${Math.round(Number(n || 0)).toLocaleString('pt-BR')} XOF`;
}

function fmtDateTime(val?: string | null) {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getPaymentBadge(status?: string | null) {
  if (!status) return null;
  const key = String(status).toUpperCase();
  return PAYMENT_STATUS_LABEL[key] || { label: key, bg: '#F1F5F9', color: '#334155' };
}

function roleLabel(role?: string | null) {
  const r = String(role || '').toUpperCase();
  if (r === 'PASSENGER') return 'Passageiro';
  if (r === 'DRIVER') return 'Proprietário';
  if (r === 'ADMIN') return 'Admin';
  if (r === 'SYSTEM') return 'Sistema';
  return role || 'Participante';
}

export function RentalsAdmin() {
  const [tab, setTab] = useState<TabId>('requests');
  const [reqFilter, setReqFilter] = useState<RequestFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [stats, setStats] = useState<any>({});
  const [requests, setRequests] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [config, setConfig] = useState<RentalConfig>(DEFAULT_CONFIG);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // Modal de chat auditado
  const [chatTarget, setChatTarget] = useState<any | null>(null);
  const [chatMessages, setChatMessages] = useState<RentalChatMsg[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Modal de resolucao de disputa / estorno
  const [resolveTarget, setResolveTarget] = useState<any | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const [newModel, setNewModel] = useState({
    brand: '',
    model: '',
    bodyStyle: 'SUV_4X4',
    defaultSeats: 7,
    defaultAirConditioned: true,
  });

  const reloadTimerRef = useRef<number | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
  }, []);

  const loadAll = useCallback(async (silent = false) => {
    try {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      const [ovRes, reqRes, vehRes, catRes] = await Promise.all([
        api.get('/rentals/admin/overview'),
        api.get('/rentals/admin/requests'),
        api.get('/rentals/admin/vehicles'),
        api.get('/rentals/admin/catalog'),
      ]);
      if (ovRes.data?.stats) setStats(ovRes.data.stats);
      if (ovRes.data?.config) {
        setConfig((prev) => ({
          ...prev,
          bissauDailyPriceXof: Number(ovRes.data.config.bissauDailyPriceXof ?? prev.bissauDailyPriceXof),
          regionsDailyPriceXof: Number(ovRes.data.config.regionsDailyPriceXof ?? prev.regionsDailyPriceXof),
          minOfferPercent: Number(ovRes.data.config.minOfferPercent ?? prev.minOfferPercent),
          maxOfferPercent: Number(ovRes.data.config.maxOfferPercent ?? prev.maxOfferPercent),
          commissionPercent: Number(ovRes.data.config.commissionPercent ?? prev.commissionPercent),
          maxNegotiationRounds: Number(ovRes.data.config.maxNegotiationRounds ?? prev.maxNegotiationRounds),
          offerExpiryMinutes: Number(ovRes.data.config.offerExpiryMinutes ?? prev.offerExpiryMinutes),
          defaultFuelPolicy: String(ovRes.data.config.defaultFuelPolicy || prev.defaultFuelPolicy),
          depositPercent: Number(ovRes.data.config.depositPercent ?? prev.depositPercent),
          paymentExpiryMinutes: Number(ovRes.data.config.paymentExpiryMinutes ?? prev.paymentExpiryMinutes),
          allowCashWithWalletHold:
            typeof ovRes.data.config.allowCashWithWalletHold === 'boolean'
              ? ovRes.data.config.allowCashWithWalletHold
              : prev.allowCashWithWalletHold,
        }));
      }
      setRequests(Array.isArray(reqRes.data?.items) ? reqRes.data.items : []);
      setVehicles(Array.isArray(vehRes.data?.items) ? vehRes.data.items : []);
      setCatalog(Array.isArray(catRes.data?.items) ? catRes.data.items : []);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao carregar módulo de aluguéis.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  // Atualizacao em tempo real via adminSocket
  useEffect(() => {
    connectAdminSocket();
    const scheduleReload = () => {
      if (reloadTimerRef.current !== null) {
        window.clearTimeout(reloadTimerRef.current);
      }
      reloadTimerRef.current = window.setTimeout(() => {
        reloadTimerRef.current = null;
        loadAll(true);
      }, 650);
    };

    const handleActivity = (payload: any) => {
      const text = `${payload?.title || ''} ${payload?.message || ''} ${payload?.route || ''} ${payload?.category || ''}`.toLowerCase();
      if (text.includes('rental') || text.includes('alugu') || text.includes('disputa') || text.includes('desvio')) {
        scheduleReload();
      }
    };

    const events = ['admin:rental_alert', 'rental:updated', 'rental:disputed', 'rental:bypass_reported'];
    events.forEach((evt) => adminSocket.on(evt, scheduleReload));
    adminSocket.on('admin:activity_notification', handleActivity);

    return () => {
      events.forEach((evt) => adminSocket.off(evt, scheduleReload));
      adminSocket.off('admin:activity_notification', handleActivity);
      if (reloadTimerRef.current !== null) {
        window.clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = null;
      }
    };
  }, [loadAll]);

  const loadChatMessages = useCallback(async (requestId: string) => {
    try {
      setChatLoading(true);
      setChatError(null);
      const res = await api.get(`/rentals/admin/requests/${requestId}/messages`);
      setChatMessages(Array.isArray(res.data?.items) ? res.data.items : []);
    } catch (err: any) {
      setChatError(err?.response?.data?.error || 'Não foi possível carregar as mensagens deste aluguel.');
    } finally {
      setChatLoading(false);
    }
  }, []);

  const openChatAudit = useCallback(
    (reqItem: any) => {
      setChatTarget(reqItem);
      setChatMessages([]);
      loadChatMessages(reqItem.id);
    },
    [loadChatMessages]
  );

  const openResolveModal = useCallback((reqItem: any) => {
    setResolveTarget(reqItem);
    setResolveNote('');
    setResolveError(null);
  }, []);

  const handleResolveDispute = async (decision: 'RELEASE_DRIVER' | 'REFUND_PASSENGER') => {
    if (!resolveTarget) return;
    try {
      setResolving(true);
      setResolveError(null);
      const res = await api.post(`/rentals/admin/requests/${resolveTarget.id}/resolve-dispute`, {
        decision,
        note: resolveNote.trim(),
      });
      if (decision === 'RELEASE_DRIVER') {
        const payout = Number(res.data?.payoutAmountXof || 0);
        showToast(
          'success',
          `Disputa encerrada (${resolveTarget.code}): pagamento liberado ao proprietário${payout > 0 ? ` (${fmtXof(payout)})` : ''}.`
        );
      } else {
        const paxRef = Number(res.data?.refundPaxXof || 0);
        const drvRef = Number(res.data?.refundDriverCommXof || 0);
        showToast(
          'success',
          `Estorno concluído (${resolveTarget.code}): passageiro ${fmtXof(paxRef)} • taxa motorista devolvida ${fmtXof(drvRef)}.`
        );
      }
      setResolveTarget(null);
      await loadAll(true);
    } catch (err: any) {
      setResolveError(err?.response?.data?.error || 'Erro ao aplicar decisão administrativa.');
    } finally {
      setResolving(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await api.put('/rentals/admin/config', {
        bissauDailyPriceXof: config.bissauDailyPriceXof,
        regionsDailyPriceXof: config.regionsDailyPriceXof,
        minOfferPercent: config.minOfferPercent,
        maxOfferPercent: config.maxOfferPercent,
        commissionPercent: config.commissionPercent,
        maxNegotiationRounds: config.maxNegotiationRounds,
        offerExpiryMinutes: config.offerExpiryMinutes,
        defaultFuelPolicy: config.defaultFuelPolicy,
        depositPercent: config.depositPercent,
        paymentExpiryMinutes: config.paymentExpiryMinutes,
        allowCashWithWalletHold: config.allowCashWithWalletHold,
      });
      showToast('success', 'Regras, preços fixos e parâmetros de garantia atualizados com sucesso!');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Não foi possível salvar as regras.');
    } finally {
      setSaving(false);
    }
  };

  const handleVehicleStatus = async (id: string, approvalStatus: 'APPROVED' | 'REJECTED') => {
    try {
      await api.patch(`/rentals/admin/vehicles/${id}/status`, { approvalStatus });
      showToast('success', approvalStatus === 'APPROVED' ? 'Veículo aprovado para aluguel!' : 'Veículo recusado.');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Falha ao atualizar veículo.');
    }
  };

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModel.brand.trim() || !newModel.model.trim()) return;
    try {
      setSaving(true);
      await api.post('/rentals/admin/catalog', newModel);
      setNewModel({ brand: '', model: '', bodyStyle: 'SUV_4X4', defaultSeats: 7, defaultAirConditioned: true });
      showToast('success', 'Modelo adicionado ao catálogo global dos apps!');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao adicionar modelo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteModel = async (id: string) => {
    try {
      await api.delete(`/rentals/admin/catalog/${id}`);
      showToast('success', 'Modelo removido do catálogo.');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao remover modelo.');
    }
  };

  const disputeAndFlaggedRequests = useMemo(() => {
    return requests
      .filter((r) => r.status === 'DISPUTED' || Number(r.bypassReportCount || 0) > 0)
      .sort((a, b) => {
        const aScore = a.status === 'DISPUTED' ? 2 : 1;
        const bScore = b.status === 'DISPUTED' ? 2 : 1;
        if (bScore !== aScore) return bScore - aScore;
        return new Date(b.disputedAt || b.updatedAt || b.createdAt).getTime() - new Date(a.disputedAt || a.updatedAt || a.createdAt).getTime();
      });
  }, [requests]);

  const filteredRequests = useMemo(() => {
    switch (reqFilter) {
      case 'NEGOTIATION':
        return requests.filter((r) => ['OPEN', 'NEGOTIATING'].includes(r.status));
      case 'AWAITING_PAYMENT':
        return requests.filter((r) => r.status === 'AWAITING_PAYMENT');
      case 'ACTIVE':
        return requests.filter((r) => ['CONFIRMED', 'IN_PROGRESS', 'ACCEPTED'].includes(r.status));
      case 'DISPUTED':
        return requests.filter((r) => r.status === 'DISPUTED' || Number(r.bypassReportCount || 0) > 0);
      case 'CLOSED':
        return requests.filter((r) => ['COMPLETED', 'DECLINED', 'CANCELLED', 'EXPIRED'].includes(r.status));
      default:
        return requests;
    }
  }, [requests, reqFilter]);

  const chatStats = useMemo(() => {
    const flagged = chatMessages.filter((m) => m.flaggedBypass).length;
    const sanitized = chatMessages.filter((m) => m.wasSanitized).length;
    return { total: chatMessages.length, flagged, sanitized };
  }, [chatMessages]);

  const renderRequestCard = (r: any) => {
    const badge = STATUS_BADGE[r.status] || STATUS_BADGE.OPEN;
    const payBadge = getPaymentBadge(r.paymentStatus);
    const canResolve = ['DISPUTED', 'CONFIRMED', 'IN_PROGRESS'].includes(r.status);
    const hasBypass = Number(r.bypassReportCount || 0) > 0;
    const isExpanded = Boolean(expandedIds[r.id]);
    const offersList = Array.isArray(r.offers) ? r.offers : [];

    return (
      <div
        key={r.id}
        style={{
          background: '#FFFFFF',
          border: r.status === 'DISPUTED' ? '1.5px solid #FCA5A5' : hasBypass ? '1.5px solid #FCD34D' : '1px solid #E2E8F0',
          borderRadius: 18,
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ background: '#F8FAFC', borderRadius: 14, padding: 8, border: '1px solid #E2E8F0' }}>
            <Vehicle3DPreviewWeb
              bodyStyle={r.desiredBodyStyle}
              color={r.selectedVehicle?.color || 'Branco'}
              width={128}
              height={68}
            />
          </div>

          <div style={{ flex: 1, minWidth: 260 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 900, color: '#0F2537', fontSize: 14.5 }}>{r.code}</span>
              <span
                style={{
                  padding: '2px 10px',
                  borderRadius: 99,
                  background: badge.bg,
                  color: badge.color,
                  border: badge.border ? `1px solid ${badge.border}` : 'none',
                  fontSize: 11,
                  fontWeight: 800,
                }}
              >
                {badge.label}
              </span>
              {payBadge && r.paymentStatus !== 'UNPAID' && (
                <span
                  style={{
                    padding: '2px 9px',
                    borderRadius: 99,
                    background: payBadge.bg,
                    color: payBadge.color,
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Lock size={11} /> {payBadge.label}
                </span>
              )}
              {hasBypass && (
                <span
                  style={{
                    padding: '2px 9px',
                    borderRadius: 99,
                    background: '#FEF3C7',
                    color: '#92400E',
                    fontSize: 11,
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Flag size={11} /> {r.bypassReportCount} alerta(s) de desvio
                </span>
              )}
              <span style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>
                {BODY_LABELS[r.desiredBodyStyle] || r.desiredBodyStyle} • {r.minSeats}+ lugares
              </span>
            </div>

            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: '#475569', marginTop: 7 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <MapPin size={13} /> {r.regionName}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Clock size={13} /> {r.days} dia(s)
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Fuel size={13} /> {r.fuelPolicy === 'INCLUDED' ? 'Comb. incluso' : 'Comb. cliente'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Users size={13} /> {r.passenger?.fullName || 'Passageiro'}
              </span>
              {r.passenger?.phone && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0F2537', fontWeight: 700 }}>
                  <Phone size={12} /> {r.passenger.phone}
                </span>
              )}
            </div>

            <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 5, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <span>
                Rodadas: <strong>{r.roundsUsed}/{r.maxRounds}</strong> • Ofertas: <strong>{offersList.length}</strong>
              </span>
              {r.counterpartDriver && (
                <span>
                  • Proprietário: <strong>{r.counterpartDriver.fullName}</strong>
                  {r.counterpartDriver.phone ? ` (${r.counterpartDriver.phone})` : ''}
                </span>
              )}
              {r.selectedVehicle?.plate && (
                <span>
                  • Placa: <strong>{r.selectedVehicle.plate}</strong>
                </span>
              )}
              {r.hasPickupPin && (
                <span style={{ color: '#059669', fontWeight: 700 }}>• PIN gerado (oculto ao admin)</span>
              )}
            </div>

            {(r.paymentMode || Number(r.amountPaidXof || 0) > 0 || Number(r.commissionHeldXof || 0) > 0) && (
              <div
                style={{
                  marginTop: 8,
                  display: 'flex',
                  gap: 12,
                  flexWrap: 'wrap',
                  fontSize: 11.5,
                  color: '#334155',
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 10,
                  padding: '6px 10px',
                }}
              >
                {r.paymentMode && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                    <Banknote size={13} color="#059669" /> {PAYMENT_MODE_LABEL[r.paymentMode] || r.paymentMode}
                  </span>
                )}
                {Number(r.amountPaidXof || 0) > 0 && (
                  <span>
                    Pago/custódia: <strong>{fmtXof(r.amountPaidXof)}</strong>
                  </span>
                )}
                {Number(r.commissionHeldXof || 0) > 0 && (
                  <span>
                    Trava comissão motorista: <strong>{fmtXof(r.commissionHeldXof)}</strong>
                  </span>
                )}
                {r.payoutStatus && (
                  <span>
                    Liquidação: <strong>{r.payoutStatus}</strong>
                  </span>
                )}
              </div>
            )}

            {r.status === 'DISPUTED' && (
              <div
                style={{
                  marginTop: 8,
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: 10,
                  padding: '8px 11px',
                  fontSize: 12,
                  color: '#991B1B',
                }}
              >
                <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <AlertTriangle size={14} /> Disputa aberta por {roleLabel(r.disputedByRole)} em {fmtDateTime(r.disputedAt)}
                </div>
                <div style={{ marginTop: 2 }}>{r.disputeReason || 'Sem motivo detalhado informado.'}</div>
              </div>
            )}

            {r.cancelReason && r.status === 'CANCELLED' && (
              <div style={{ marginTop: 6, fontSize: 11.5, color: '#64748B' }}>
                Motivo do cancelamento/estorno: <strong>{r.cancelReason}</strong>
              </div>
            )}
          </div>

          <div style={{ textAlign: 'right', minWidth: 175 }}>
            <div style={{ fontSize: 11, color: '#64748B', fontWeight: 700 }}>Ref: {fmtXof(r.referenceTotalXof)}</div>
            <div style={{ fontSize: 19, fontWeight: 900, color: '#059669' }}>
              {fmtXof(r.finalPriceXof || r.currentOfferXof)}
            </div>
            {r.commissionAmountXof != null && (
              <div style={{ fontSize: 11, color: '#0F2537', fontWeight: 700 }}>
                Comissão ({r.commissionPercent}%): {fmtXof(r.commissionAmountXof)}
              </div>
            )}
            <div style={{ fontSize: 10.5, color: '#94A3B8', marginTop: 4 }}>{fmtDateTime(r.createdAt)}</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', borderTop: '1px solid #F1F5F9', paddingTop: 10 }}>
          <button
            type="button"
            onClick={() => openChatAudit(r)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 10,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#0F2537',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <MessageSquare size={14} /> Auditar Chat
          </button>

          {canResolve && (
            <button
              type="button"
              onClick={() => openResolveModal(r)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 10,
                border: 'none',
                background: r.status === 'DISPUTED' ? '#B91C1C' : '#0F2537',
                color: '#FFFFFF',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <ShieldAlert size={14} /> {r.status === 'DISPUTED' ? 'Resolver Disputa' : 'Intervir / Estornar'}
            </button>
          )}

          {(r.notes || offersList.length > 0) && (
            <button
              type="button"
              onClick={() => setExpandedIds((prev) => ({ ...prev, [r.id]: !prev[r.id] }))}
              style={{
                marginLeft: 'auto',
                background: 'none',
                border: 'none',
                color: '#2563EB',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {isExpanded ? 'Ocultar detalhes' : `Ver observações e propostas (${offersList.length})`}
            </button>
          )}
        </div>

        {isExpanded && (
          <div style={{ background: '#F8FAFC', borderRadius: 12, padding: 12, border: '1px solid #E2E8F0', fontSize: 12, color: '#334155', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {r.notes && (
              <div>
                <strong>Observação do pedido:</strong> {r.notes}
              </div>
            )}
            {offersList.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <strong>Histórico de propostas:</strong>
                {offersList.map((o: any, idx: number) => (
                  <div key={o.id || idx} style={{ background: '#FFFFFF', borderRadius: 8, padding: '6px 10px', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <strong>{roleLabel(o.senderType || o.senderRole || o.offeredByRole)}</strong>
                      {o.driverName ? ` (${o.driverName})` : ''}
                      {o.vehicleLabel ? ` • ${o.vehicleLabel}` : ''}
                      {o.message ? <div style={{ color: '#475569', marginTop: 2 }}>{o.message}</div> : null}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <strong style={{ color: '#059669' }}>{fmtXof(o.amountXof ?? o.priceXof)}</strong>
                      <div style={{ fontSize: 10.5, color: '#94A3B8' }}>{fmtDateTime(o.createdAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const bissauMin = Math.round((config.bissauDailyPriceXof * config.minOfferPercent) / 100);
  const regionsMin = Math.round((config.regionsDailyPriceXof * config.minOfferPercent) / 100);
  const bissauDeposit = Math.round((config.bissauDailyPriceXof * config.depositPercent) / 100);

  return (
    <div style={{ padding: 24, maxWidth: 1320, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div
        style={{
          background: 'linear-gradient(135deg, #0F2537 0%, #1E3A5F 100%)',
          color: '#FFFFFF',
          borderRadius: 20,
          padding: '22px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: '#EAB308', letterSpacing: 1, textTransform: 'uppercase' }}>
            Aluguel & Frete com Custódia e Anti-Desvio
          </div>
          <h1 style={{ margin: '4px 0 4px', fontSize: 24, fontWeight: 900 }}>Central de Aluguéis & Disputas</h1>
          <p style={{ margin: 0, fontSize: 13, color: '#CBD5E1' }}>
            Bissau: <strong>{fmtXof(config.bissauDailyPriceXof)}</strong>/dia • Regiões:{' '}
            <strong>{fmtXof(config.regionsDailyPriceXof)}</strong>/dia • Comissão: <strong>{config.commissionPercent}%</strong> • Sinal:{' '}
            <strong>{config.depositPercent}%</strong> • Dinheiro c/ trava:{' '}
            <strong>{config.allowCashWithWalletHold ? 'Ativo' : 'Desativado'}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadAll(true)}
          disabled={refreshing}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 16px',
            borderRadius: 12,
            border: '1px solid rgba(255,255,255,0.2)',
            background: 'rgba(255,255,255,0.1)',
            color: '#FFFFFF',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={15} /> {refreshing ? 'Atualizando...' : 'Atualizar'}
        </button>
      </div>

      {feedback && (
        <div
          style={{
            padding: '11px 14px',
            borderRadius: 12,
            background: feedback.type === 'error' ? '#FEF2F2' : '#ECFDF5',
            border: feedback.type === 'error' ? '1px solid #FECACA' : '1px solid #A7F3D0',
            color: feedback.type === 'error' ? '#991B1B' : '#065F46',
            fontSize: 13,
            fontWeight: 700,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            {feedback.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 800 }}
          >
            Fechar
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        {[
          { label: 'Pedidos Abertos', value: stats.openCount || 0, color: '#2563EB' },
          { label: 'Em Negociação', value: stats.negCount || 0, color: '#D97706' },
          { label: 'Aguard. Garantia', value: stats.awaitingPaymentCount || 0, color: '#4338CA' },
          { label: 'Confirmados / Ativos', value: (stats.confirmedCount || 0) + (stats.inProgressCount || 0) + (stats.acceptedCount || 0), color: '#059669' },
          { label: 'Disputas Abertas', value: stats.disputedCount || 0, color: '#B91C1C' },
          { label: 'Alertas de Desvio', value: `${stats.bypassCount || 0} (${stats.flaggedMessagesCount || 0} msg)`, color: '#B45309' },
          { label: 'Frota Pendente', value: stats.pendingVehicles || 0, color: '#DC2626' },
          { label: 'Veículos Ativos', value: stats.approvedVehicles || 0, color: '#0F2537' },
        ].map((k) => (
          <div key={k.label} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 16, padding: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>{k.label}</div>
            <div style={{ fontSize: 22, fontWeight: 900, color: k.color, marginTop: 4 }}>{k.value}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[
          { id: 'requests' as TabId, label: `Pedidos & Reservas (${requests.length})` },
          {
            id: 'disputes' as TabId,
            label: `Disputas & Alertas (${disputeAndFlaggedRequests.length})`,
            alert: (stats.disputedCount || 0) > 0,
          },
          { id: 'vehicles' as TabId, label: `Frota & Aprovações (${vehicles.length})` },
          { id: 'catalog' as TabId, label: `Catálogo (${catalog.length})` },
          { id: 'config' as TabId, label: 'Preços, Sinal & Regras' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            style={{
              padding: '10px 16px',
              borderRadius: 12,
              border: tab === item.id ? '1.5px solid #0F2537' : item.alert ? '1.5px solid #FCA5A5' : '1px solid #CBD5E1',
              background: tab === item.id ? '#0F2537' : item.alert ? '#FEF2F2' : '#FFFFFF',
              color: tab === item.id ? '#FFFFFF' : item.alert ? '#B91C1C' : '#334155',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#64748B', fontWeight: 700 }}>Carregando dados...</div>
      ) : tab === 'requests' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              { id: 'ALL' as RequestFilter, label: 'Todos' },
              { id: 'NEGOTIATION' as RequestFilter, label: 'Abertos / Negociação' },
              { id: 'AWAITING_PAYMENT' as RequestFilter, label: 'Aguard. Garantia' },
              { id: 'ACTIVE' as RequestFilter, label: 'Reservas Ativas' },
              { id: 'DISPUTED' as RequestFilter, label: 'Disputas / Alertas' },
              { id: 'CLOSED' as RequestFilter, label: 'Encerrados' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReqFilter(f.id)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 99,
                  border: reqFilter === f.id ? '1px solid #059669' : '1px solid #CBD5E1',
                  background: reqFilter === f.id ? '#ECFDF5' : '#FFFFFF',
                  color: reqFilter === f.id ? '#065F46' : '#475569',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredRequests.length === 0 ? (
            <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 36, textAlign: 'center', color: '#64748B', border: '1px solid #E2E8F0' }}>
              Nenhum pedido encontrado para este filtro.
            </div>
          ) : (
            filteredRequests.map((r) => renderRequestCard(r))
          )}
        </div>
      ) : tab === 'disputes' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            style={{
              background: '#FFFBEB',
              border: '1px solid #FDE68A',
              color: '#92400E',
              borderRadius: 14,
              padding: '10px 14px',
              fontSize: 12.5,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <ShieldAlert size={16} />
            <span>
              Esta fila exibe todas as reservas em <strong>DISPUTED</strong> e todos os pedidos com denúncias/alertas de tentativa de desvio. Audite o chat antes de liberar pagamento ou estornar.
            </span>
          </div>

          {disputeAndFlaggedRequests.length === 0 ? (
            <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 36, textAlign: 'center', color: '#64748B', border: '1px solid #E2E8F0' }}>
              Nenhuma disputa aberta ou alerta de desvio no momento.
            </div>
          ) : (
            disputeAndFlaggedRequests.map((r) => renderRequestCard(r))
          )}
        </div>
      ) : tab === 'vehicles' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 14 }}>
          {vehicles.map((v) => (
            <div key={v.id} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ background: 'linear-gradient(180deg,#F8FAFC 0%,#EEF2F6 100%)', borderRadius: 14, display: 'flex', justifyContent: 'center', padding: 8 }}>
                <Vehicle3DPreviewWeb bodyStyle={v.bodyStyle} color={v.color} width={220} height={116} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 900, color: '#0F2537' }}>{v.brand} {v.model}</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>{BODY_LABELS[v.bodyStyle] || v.bodyStyle} • {v.color} • {v.plate}</div>
                </div>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    padding: '3px 9px',
                    borderRadius: 99,
                    background: v.approvalStatus === 'APPROVED' ? '#ECFDF5' : v.approvalStatus === 'REJECTED' ? '#FEF2F2' : '#FFFBEB',
                    color: v.approvalStatus === 'APPROVED' ? '#059669' : v.approvalStatus === 'REJECTED' ? '#DC2626' : '#D97706',
                  }}
                >
                  {v.approvalStatus}
                </span>
              </div>
              <div style={{ fontSize: 12, color: '#475569' }}>
                Proprietário: <strong>{v.driver?.fullName}</strong> ({v.driver?.phone}) • {v.seats} lugares • {v.hasAirConditioning ? 'Com AC' : 'Sem AC'}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  onClick={() => handleVehicleStatus(v.id, 'APPROVED')}
                  style={{ flex: 1, padding: '8px 10px', borderRadius: 10, border: 'none', background: '#059669', color: '#FFFFFF', fontWeight: 800, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
                >
                  <CheckCircle2 size={14} /> Aprovar
                </button>
                <button
                  type="button"
                  onClick={() => handleVehicleStatus(v.id, 'REJECTED')}
                  style={{ flex: 1, padding: '8px 10px', borderRadius: 10, border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', fontWeight: 800, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
                >
                  <XCircle size={14} /> Recusar
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'catalog' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form onSubmit={handleAddModel} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 18, padding: 18, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, alignItems: 'end' }}>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>Marca</label>
              <input value={newModel.brand} onChange={(e) => setNewModel((p) => ({ ...p, brand: e.target.value }))} placeholder="Ex: Toyota" style={{ width: '100%', padding: '9px 10px', borderRadius: 10, border: '1px solid #CBD5E1', marginTop: 4 }} />
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>Modelo</label>
              <input value={newModel.model} onChange={(e) => setNewModel((p) => ({ ...p, model: e.target.value }))} placeholder="Ex: Land Cruiser" style={{ width: '100%', padding: '9px 10px', borderRadius: 10, border: '1px solid #CBD5E1', marginTop: 4 }} />
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>Tipo de Carroceria</label>
              <select value={newModel.bodyStyle} onChange={(e) => setNewModel((p) => ({ ...p, bodyStyle: e.target.value }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 10, border: '1px solid #CBD5E1', marginTop: 4 }}>
                {Object.entries(BODY_LABELS).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>Lugares padrão</label>
              <input type="number" min={1} max={60} value={newModel.defaultSeats} onChange={(e) => setNewModel((p) => ({ ...p, defaultSeats: Number(e.target.value) || 4 }))} style={{ width: '100%', padding: '9px 10px', borderRadius: 10, border: '1px solid #CBD5E1', marginTop: 4 }} />
            </div>
            <button type="submit" disabled={saving} style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: '#0F2537', color: '#EAB308', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Plus size={16} /> Adicionar
            </button>
          </form>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
            {catalog.map((m) => (
              <div key={m.id} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 16, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ background: '#F8FAFC', borderRadius: 12, display: 'flex', justifyContent: 'center', padding: 6 }}>
                  <Vehicle3DPreviewWeb bodyStyle={m.bodyStyle} color={m.bodyStyle === 'MOTO_CARRO' ? 'Amarelo' : 'Branco'} width={170} height={88} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 900, color: '#0F2537', fontSize: 14 }}>{m.brand} {m.model}</div>
                    <div style={{ fontSize: 11.5, color: '#64748B' }}>{BODY_LABELS[m.bodyStyle] || m.bodyStyle} • {m.defaultSeats} lug.</div>
                  </div>
                  <button type="button" onClick={() => handleDeleteModel(m.id)} style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#DC2626', borderRadius: 8, padding: 6, cursor: 'pointer' }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSaveConfig} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 20, padding: 24, maxWidth: 840, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 16, color: '#0F2537' }}>
            <SlidersHorizontal size={18} /> Preços Fixos, Sinal & Regras de Custódia
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Bissau Capital (XOF / dia)
              <input type="number" step={500} value={config.bissauDailyPriceXof} onChange={(e) => setConfig((p) => ({ ...p, bissauDailyPriceXof: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Outras Regiões (XOF / dia)
              <input type="number" step={500} value={config.regionsDailyPriceXof} onChange={(e) => setConfig((p) => ({ ...p, regionsDailyPriceXof: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Piso Mínimo da Oferta (%)
              <input type="number" min={40} max={100} value={config.minOfferPercent} onChange={(e) => setConfig((p) => ({ ...p, minOfferPercent: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Teto Máximo da Oferta (%)
              <input type="number" min={100} max={300} value={config.maxOfferPercent} onChange={(e) => setConfig((p) => ({ ...p, maxOfferPercent: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Comissão Nô Bai 245 (%)
              <input type="number" min={0} max={40} value={config.commissionPercent} onChange={(e) => setConfig((p) => ({ ...p, commissionPercent: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Máx. Rodadas de Negociação
              <input type="number" min={1} max={6} value={config.maxNegotiationRounds} onChange={(e) => setConfig((p) => ({ ...p, maxNegotiationRounds: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Validade da Oferta (min)
              <input type="number" min={10} max={1440} value={config.offerExpiryMinutes} onChange={(e) => setConfig((p) => ({ ...p, offerExpiryMinutes: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Política de Combustível Padrão
              <select value={config.defaultFuelPolicy} onChange={(e) => setConfig((p) => ({ ...p, defaultFuelPolicy: e.target.value }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }}>
                <option value="CLIENT">Por conta do cliente</option>
                <option value="INCLUDED">Combustível incluso</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Sinal / Entrada de Garantia (%)
              <input type="number" min={10} max={100} value={config.depositPercent} onChange={(e) => setConfig((p) => ({ ...p, depositPercent: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
              Prazo de Pagamento / Trava (min)
              <input type="number" min={15} max={1440} value={config.paymentExpiryMinutes} onChange={(e) => setConfig((p) => ({ ...p, paymentExpiryMinutes: Number(e.target.value) }))} style={{ padding: 10, borderRadius: 10, border: '1px solid #CBD5E1' }} />
            </label>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: 700, color: '#0F2537', cursor: 'pointer', padding: '10px 12px', borderRadius: 12, background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
            <input
              type="checkbox"
              checked={config.allowCashWithWalletHold}
              onChange={(e) => setConfig((p) => ({ ...p, allowCashWithWalletHold: e.target.checked }))}
              style={{ width: 17, height: 17 }}
            />
            Permitir pagamento em dinheiro com trava automática da comissão na carteira do proprietário
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: 12.5, color: '#475569' }}>
            <ShieldCheck size={16} color="#059669" />
            <span>
              Piso mínimo: <strong>{fmtXof(bissauMin)}</strong> em Bissau e <strong>{fmtXof(regionsMin)}</strong> nas regiões. Sinal ({config.depositPercent}%) em 1 diária de Bissau: <strong>{fmtXof(bissauDeposit)}</strong>.
            </span>
          </div>

          <button type="submit" disabled={saving} style={{ alignSelf: 'flex-start', padding: '12px 22px', borderRadius: 12, border: 'none', background: '#0F2537', color: '#EAB308', fontWeight: 900, fontSize: 13.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Car size={16} /> {saving ? 'Salvando...' : 'Salvar Preços & Regras'}
          </button>
        </form>
      )}

      {/* MODAL DE CHAT AUDITADO */}
      {chatTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => setChatTarget(null)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 680,
              maxHeight: '85vh',
              background: '#FFFFFF',
              borderRadius: 20,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 24px 60px rgba(0,0,0,0.28)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: '16px 20px', background: '#0F2537', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 900 }}>Chat Auditado • {chatTarget.code}</div>
                <div style={{ fontSize: 12, color: '#CBD5E1' }}>
                  {chatStats.total} msg • {chatStats.sanitized} mascarada(s) • {chatStats.flagged} alerta(s) de desvio
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => loadChatMessages(chatTarget.id)}
                  style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 7, cursor: 'pointer' }}
                  title="Atualizar mensagens"
                >
                  <RefreshCw size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setChatTarget(null)}
                  style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 7, cursor: 'pointer' }}
                  title="Fechar"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 18, background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {chatLoading ? (
                <div style={{ textAlign: 'center', color: '#64748B', padding: 30, fontWeight: 700 }}>Carregando histórico...</div>
              ) : chatError ? (
                <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 12, padding: 14, fontSize: 13 }}>
                  {chatError}
                </div>
              ) : chatMessages.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#64748B', padding: 30 }}>Nenhuma mensagem trocada neste aluguel.</div>
              ) : (
                chatMessages.map((m) => {
                  const isDriver = String(m.senderRole).toUpperCase() === 'DRIVER';
                  const isSystem = String(m.senderRole).toUpperCase() === 'SYSTEM';
                  return (
                    <div
                      key={m.id}
                      style={{
                        alignSelf: isSystem ? 'center' : isDriver ? 'flex-end' : 'flex-start',
                        maxWidth: isSystem ? '90%' : '82%',
                        background: m.flaggedBypass ? '#FEF2F2' : isSystem ? '#E2E8F0' : isDriver ? '#0F2537' : '#FFFFFF',
                        color: m.flaggedBypass ? '#7F1D1D' : isSystem ? '#334155' : isDriver ? '#FFFFFF' : '#0F172A',
                        border: m.flaggedBypass ? '1px solid #FCA5A5' : isDriver || isSystem ? 'none' : '1px solid #E2E8F0',
                        borderRadius: 14,
                        padding: '10px 13px',
                        fontSize: 13,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4, fontSize: 10.5, opacity: 0.85, fontWeight: 800 }}>
                        <span>{roleLabel(m.senderRole)}</span>
                        <span>• {fmtDateTime(m.createdAt)}</span>
                        {m.wasSanitized && (
                          <span style={{ padding: '1px 6px', borderRadius: 99, background: '#FEF3C7', color: '#92400E' }}>
                            Mascarado
                          </span>
                        )}
                        {m.flaggedBypass && (
                          <span style={{ padding: '1px 6px', borderRadius: 99, background: '#DC2626', color: '#FFFFFF' }}>
                            Desvio: {m.bypassReason || 'detectado'}
                          </span>
                        )}
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>{m.content}</div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE RESOLUCAO DE DISPUTA / ESTORNO */}
      {resolveTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => !resolving && setResolveTarget(null)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 540,
              background: '#FFFFFF',
              borderRadius: 20,
              overflow: 'hidden',
              boxShadow: '0 24px 60px rgba(0,0,0,0.28)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: '16px 20px', background: '#0F2537', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 900 }}>Decisão Administrativa • {resolveTarget.code}</div>
                <div style={{ fontSize: 12, color: '#CBD5E1' }}>Status atual: {STATUS_BADGE[resolveTarget.status]?.label || resolveTarget.status}</div>
              </div>
              <button
                type="button"
                disabled={resolving}
                onClick={() => setResolveTarget(null)}
                style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 7, cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ background: '#F8FAFC', borderRadius: 12, padding: 12, border: '1px solid #E2E8F0', fontSize: 12.5, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>Valor acordado: <strong>{fmtXof(resolveTarget.finalPriceXof || resolveTarget.currentOfferXof)}</strong></div>
                <div>Retido do passageiro (custódia/sinal): <strong>{fmtXof(resolveTarget.amountPaidXof || 0)}</strong></div>
                <div>Comissão travada do proprietário: <strong>{fmtXof(resolveTarget.commissionHeldXof || 0)}</strong></div>
                {resolveTarget.disputeReason && (
                  <div style={{ color: '#991B1B', marginTop: 4 }}>
                    <strong>Motivo relatado:</strong> {resolveTarget.disputeReason}
                  </div>
                )}
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                Justificativa / nota interna (até 240 caracteres)
                <textarea
                  value={resolveNote}
                  maxLength={240}
                  onChange={(e) => setResolveNote(e.target.value)}
                  rows={3}
                  placeholder="Ex: Evidências no chat confirmam que o veículo foi entregue / motorista não compareceu..."
                  style={{ width: '100%', padding: 10, borderRadius: 10, border: '1px solid #CBD5E1', resize: 'vertical', fontFamily: 'inherit', fontSize: 13 }}
                />
              </label>

              {resolveError && (
                <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: 10, padding: 10, fontSize: 12.5, fontWeight: 700 }}>
                  {resolveError}
                </div>
              )}

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={resolving}
                  onClick={() => handleResolveDispute('RELEASE_DRIVER')}
                  style={{
                    flex: 1,
                    minWidth: 190,
                    padding: '11px 14px',
                    borderRadius: 12,
                    border: 'none',
                    background: '#059669',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: 13,
                    cursor: resolving ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <CheckCircle2 size={15} /> Liberar ao Proprietário
                </button>
                <button
                  type="button"
                  disabled={resolving}
                  onClick={() => handleResolveDispute('REFUND_PASSENGER')}
                  style={{
                    flex: 1,
                    minWidth: 190,
                    padding: '11px 14px',
                    borderRadius: 12,
                    border: '1px solid #FECACA',
                    background: '#B91C1C',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: 13,
                    cursor: resolving ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <ShieldAlert size={15} /> Estornar Passageiro
                </button>
              </div>
              <div style={{ fontSize: 11, color: '#64748B', lineHeight: 1.4 }}>
                <strong>Liberar ao Proprietário</strong> executa a liquidação final. <strong>Estornar Passageiro</strong> cancela a reserva e devolve {fmtXof(resolveTarget.amountPaidXof || 0)} ao passageiro e {fmtXof(resolveTarget.commissionHeldXof || 0)} da trava ao proprietário.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}