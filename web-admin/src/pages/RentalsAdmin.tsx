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
  Search,
  Pencil,
  Pause,
  Play,
  Key,
  History,
  RotateCcw,
  Ban,
  Wallet,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

type TabId = 'requests' | 'disputes' | 'vehicles' | 'catalog' | 'config' | 'audit';
type RequestFilter = 'ALL' | 'NEGOTIATION' | 'ACTIVE' | 'DISPUTED' | 'COMPLETED' | 'CANCELLED';
type VehicleFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'PAUSED' | 'REJECTED';

interface CategoryPriceEntry {
  bissauDailyPriceXof?: number | '';
  regionsDailyPriceXof?: number | '';
}

interface RentalConfig {
  bissauDailyPriceXof: number;
  regionsDailyPriceXof: number;
  minOfferPercent: number;
  maxOfferPercent: number;
  commissionPercent: number;
  maxNegotiationRounds: number;
  offerExpiryMinutes: number;
  defaultFuelPolicy: string;
  allowCustomCategoryPrice: boolean;
  categoryPricesJson: Record<string, CategoryPriceEntry>;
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

interface RentalAuditLog {
  id: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  ipAddress?: string | null;
  payload?: Record<string, any> | null;
  createdAt: string;
  admin?: {
    id: string;
    name: string;
    email: string;
    role: string;
  } | null;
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
  allowCustomCategoryPrice: true,
  categoryPricesJson: {},
  depositPercent: 30,
  paymentExpiryMinutes: 60,
  allowCashWithWalletHold: true,
};

const THEME = {
  ink: '#0B1220',
  inkSoft: '#162238',
  accent: '#00A87E',
  accentHover: '#008F6B',
  accentSoft: '#E6F7F2',
  canvas: '#FFFFFF',
  surface: '#F4F6F9',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  text: '#0B1220',
  textMuted: '#64748B',
  textSecondary: '#475569',
  danger: '#DC2626',
  dangerSoft: '#FEF2F2',
  warning: '#D97706',
  warningSoft: '#FFFBEB',
};

const BODY_LABELS: Record<string, string> = {
  SEDAN: 'Sedan / Táxi',
  SUV_4X4: 'SUV / 4x4',
  VAN: 'Van / Carrinha',
  MINIBUS: 'Minibus / Autocarro',
  PICKUP: 'Pickup 4x4 / Frete',
  TOCA_TOCA: 'Toca-Toca',
  MOTO_CARRO: 'Moto-Carro',
  MOTO: 'Moto',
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
  PENDING: { label: 'Pendente', bg: '#FFFBEB', color: '#D97706' },
  PAID: { label: 'Pago (custódia)', bg: '#ECFDF5', color: '#059669' },
  PARTIAL_PAID: { label: 'Sinal pago', bg: '#E6F7F2', color: '#008F6B' },
  HELD: { label: 'Trava ativa', bg: '#EEF2FF', color: '#4338CA' },
  REFUNDED: { label: 'Estornado', bg: '#FEF2F2', color: '#B91C1C' },
  RELEASED: { label: 'Liberado', bg: '#F0FDF4', color: '#166534' },
};

const AUDIT_ACTION_META: Record<string, { label: string; bg: string; color: string }> = {
  RENTAL_CONFIG_UPDATE: { label: 'Regras atualizadas', bg: '#EFF6FF', color: '#1D4ED8' },
  RENTAL_CATALOG_CREATE: { label: 'Modelo adicionado', bg: '#ECFDF5', color: '#059669' },
  RENTAL_CATALOG_UPDATE: { label: 'Modelo editado', bg: '#EEF2FF', color: '#4338CA' },
  RENTAL_CATALOG_DELETE: { label: 'Modelo excluído', bg: '#FEF2F2', color: '#DC2626' },
  RENTAL_VEHICLE_STATUS: { label: 'Status do veículo', bg: '#FFFBEB', color: '#B45309' },
  RENTAL_VEHICLE_UPDATE: { label: 'Veículo editado', bg: '#EEF2FF', color: '#4338CA' },
  RENTAL_VEHICLE_DELETE: { label: 'Veículo excluído', bg: '#FEF2F2', color: '#DC2626' },
  RENTAL_REQUEST_EXTEND: { label: 'Prazo prorrogado', bg: '#F0F9FF', color: '#0369A1' },
  RENTAL_REQUEST_REOPEN: { label: 'Pedido reaberto', bg: '#E6F7F2', color: '#008F6B' },
  RENTAL_REQUEST_CANCEL: { label: 'Pedido cancelado', bg: '#F1F5F9', color: '#475569' },
  RENTAL_PIN_RESET: { label: 'PIN regenerado', bg: '#FFFBEB', color: '#B45309' },
  RENTAL_DISPUTE_RELEASE: { label: 'Pagamento liberado', bg: '#ECFDF5', color: '#059669' },
  RENTAL_DISPUTE_REFUND: { label: 'Estorno concluído', bg: '#FEF2F2', color: '#B91C1C' },
};

function fmtXof(val: unknown): string {
  const n = Math.round(Number(val || 0));
  return `${String(Number.isFinite(n) ? n : 0).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} XOF`;
}

function fmtDateTime(val?: string | null): string {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function fmtDate(val?: string | null): string {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('pt-BR');
}

function roleLabel(role?: string | null): string {
  const r = String(role || '').toUpperCase();
  if (r === 'PASSENGER') return 'Passageiro';
  if (r === 'DRIVER') return 'Proprietário';
  if (r === 'ADMIN' || r === 'SYSTEM') return 'Sistema / Admin';
  return r || 'Parte';
}

const modalBackdropStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(11, 18, 32, 0.65)',
  backdropFilter: 'blur(3px)',
  zIndex: 1000,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '9px 11px',
  borderRadius: 10,
  border: `1px solid ${THEME.borderStrong}`,
  fontSize: 13,
  fontFamily: 'inherit',
  background: '#FFFFFF',
  color: THEME.text,
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 5,
  fontSize: 12,
  fontWeight: 700,
  color: THEME.textSecondary,
};

export function RentalsAdmin() {
  const [tab, setTab] = useState<TabId>('requests');
  const [reqFilter, setReqFilter] = useState<RequestFilter>('ALL');
  const [reqSearch, setReqSearch] = useState('');
  const [vehFilter, setVehFilter] = useState<VehicleFilter>('ALL');
  const [vehSearch, setVehSearch] = useState('');
  const [catSearch, setCatSearch] = useState('');
  const [catBodyFilter, setCatBodyFilter] = useState('ALL');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [stats, setStats] = useState<any>({});
  const [requests, setRequests] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<RentalAuditLog[]>([]);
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

  // Modal de prorrogacao / reabertura
  const [extendTarget, setExtendTarget] = useState<any | null>(null);
  const [extendMinutes, setExtendMinutes] = useState(120);
  const [extendNote, setExtendNote] = useState('');

  // Modal de cancelamento pre-custodia
  const [cancelTarget, setCancelTarget] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Modal de reset de PIN
  const [pinTarget, setPinTarget] = useState<any | null>(null);
  const [pinNote, setPinNote] = useState('');

  // Modal de recusa de veiculo com motivo
  const [rejectVehTarget, setRejectVehTarget] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Modal de edicao completa de veiculo
  const [editVehTarget, setEditVehTarget] = useState<any | null>(null);
  const [editVehForm, setEditVehForm] = useState({
    brand: '',
    model: '',
    year: '',
    plate: '',
    color: '',
    bodyStyle: 'SEDAN',
    seats: 4,
    hasAirConditioning: false,
    withDriver: true,
    rentalScope: 'BOTH',
    fuelPolicy: 'CLIENT',
    customBissauPrice: '',
    customRegionsPrice: '',
    isAvailable: true,
    approvalStatus: 'APPROVED',
    notes: '',
  });

  // Modal de edicao de modelo do catalogo
  const [editCatTarget, setEditCatTarget] = useState<any | null>(null);
  const [editCatForm, setEditCatForm] = useState({
    brand: '',
    model: '',
    bodyStyle: 'SEDAN',
    defaultSeats: 4,
    defaultAirConditioned: false,
    sortOrder: 100,
    isActive: true,
  });

  const [newModel, setNewModel] = useState({
    brand: '',
    model: '',
    bodyStyle: 'SUV_4X4',
    defaultSeats: 7,
    defaultAirConditioned: true,
    sortOrder: 100,
  });

  const reloadTimerRef = useRef<number | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
  }, []);

  const loadAll = useCallback(
    async (silent = false) => {
      try {
        if (silent) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
        const [ovRes, reqRes, vehRes, catRes, audRes] = await Promise.all([
          api.get('/rentals/admin/overview'),
          api.get('/rentals/admin/requests'),
          api.get('/rentals/admin/vehicles'),
          api.get('/rentals/admin/catalog'),
          api.get('/rentals/admin/audit-logs?take=100').catch(() => ({ data: { items: [] } })),
        ]);
        if (ovRes.data?.stats) setStats(ovRes.data.stats);
        if (ovRes.data?.config) {
          const c = ovRes.data.config;
          const catPrices =
            c.categoryPricesJson && typeof c.categoryPricesJson === 'object' && !Array.isArray(c.categoryPricesJson)
              ? c.categoryPricesJson
              : {};
          setConfig((prev) => ({
            ...prev,
            bissauDailyPriceXof: Number(c.bissauDailyPriceXof ?? prev.bissauDailyPriceXof),
            regionsDailyPriceXof: Number(c.regionsDailyPriceXof ?? prev.regionsDailyPriceXof),
            minOfferPercent: Number(c.minOfferPercent ?? prev.minOfferPercent),
            maxOfferPercent: Number(c.maxOfferPercent ?? prev.maxOfferPercent),
            commissionPercent: Number(c.commissionPercent ?? prev.commissionPercent),
            maxNegotiationRounds: Number(c.maxNegotiationRounds ?? prev.maxNegotiationRounds),
            offerExpiryMinutes: Number(c.offerExpiryMinutes ?? prev.offerExpiryMinutes),
            defaultFuelPolicy: String(c.defaultFuelPolicy || prev.defaultFuelPolicy),
            allowCustomCategoryPrice:
              typeof c.allowCustomCategoryPrice === 'boolean'
                ? c.allowCustomCategoryPrice
                : prev.allowCustomCategoryPrice,
            categoryPricesJson: catPrices,
            depositPercent: Number(c.depositPercent ?? prev.depositPercent),
            paymentExpiryMinutes: Number(c.paymentExpiryMinutes ?? prev.paymentExpiryMinutes),
            allowCashWithWalletHold:
              typeof c.allowCashWithWalletHold === 'boolean'
                ? c.allowCashWithWalletHold
                : prev.allowCashWithWalletHold,
          }));
        }
        setRequests(Array.isArray(reqRes.data?.items) ? reqRes.data.items : []);
        setVehicles(Array.isArray(vehRes.data?.items) ? vehRes.data.items : []);
        setCatalog(Array.isArray(catRes.data?.items) ? catRes.data.items : []);
        setAuditLogs(Array.isArray(audRes.data?.items) ? audRes.data.items : []);
      } catch (err: any) {
        showToast('error', err?.response?.data?.error || 'Erro ao carregar módulo de aluguéis.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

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

    const events = ['admin:rental_alert', 'rental:new_request', 'rental:updated', 'rental:disputed', 'rental:bypass_reported'];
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

  const openEditVehicle = useCallback((v: any) => {
    setEditVehTarget(v);
    setEditVehForm({
      brand: v.brand || '',
      model: v.model || '',
      year: v.year ? String(v.year) : '',
      plate: v.plate || '',
      color: v.color || 'Branco',
      bodyStyle: v.bodyStyle || 'SEDAN',
      seats: Number(v.seats || 4),
      hasAirConditioning: Boolean(v.hasAirConditioning),
      withDriver: v.withDriver !== false,
      rentalScope: v.rentalScope || 'BOTH',
      fuelPolicy: v.fuelPolicy || 'CLIENT',
      customBissauPrice: v.customBissauPrice ? String(v.customBissauPrice) : '',
      customRegionsPrice: v.customRegionsPrice ? String(v.customRegionsPrice) : '',
      isAvailable: Boolean(v.isAvailable),
      approvalStatus: v.approvalStatus || 'PENDING',
      notes: v.notes || '',
    });
  }, []);

  const openEditCatalog = useCallback((m: any) => {
    setEditCatTarget(m);
    setEditCatForm({
      brand: m.brand || '',
      model: m.model || '',
      bodyStyle: m.bodyStyle || 'SEDAN',
      defaultSeats: Number(m.defaultSeats || 4),
      defaultAirConditioned: Boolean(m.defaultAirConditioned),
      sortOrder: Number(m.sortOrder ?? 100),
      isActive: m.isActive !== false,
    });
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
          `Decisão aplicada (${resolveTarget.code}): pagamento liberado ao proprietário${payout > 0 ? ` (${fmtXof(payout)})` : ''}.`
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

  const handleExtendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget) return;
    try {
      setSaving(true);
      const isExpired = extendTarget.status === 'EXPIRED';
      await api.post(`/rentals/admin/requests/${extendTarget.id}/extend`, {
        extendMinutes,
        reopen: isExpired,
        note: extendNote.trim(),
      });
      showToast(
        'success',
        isExpired
          ? `Pedido ${extendTarget.code} reaberto por mais ${extendMinutes} min.`
          : `Prazo do pedido ${extendTarget.code} prorrogado em +${extendMinutes} min.`
      );
      setExtendTarget(null);
      setExtendNote('');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao prorrogar prazo.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    try {
      setSaving(true);
      await api.post(`/rentals/admin/requests/${cancelTarget.id}/cancel`, {
        reason: cancelReason.trim(),
      });
      showToast('success', `Pedido ${cancelTarget.code} cancelado com registro em auditoria.`);
      setCancelTarget(null);
      setCancelReason('');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao cancelar pedido.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinTarget) return;
    try {
      setSaving(true);
      const res = await api.post(`/rentals/admin/requests/${pinTarget.id}/reset-pin`, {
        note: pinNote.trim(),
      });
      showToast('success', res.data?.message || `Novo PIN gerado para ${pinTarget.code} e enviado apenas ao passageiro.`);
      setPinTarget(null);
      setPinNote('');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao regenerar PIN.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const cleanCategoryPrices: Record<string, { bissauDailyPriceXof?: number; regionsDailyPriceXof?: number }> = {};
      for (const bodyKey of Object.keys(BODY_LABELS)) {
        const entry = config.categoryPricesJson?.[bodyKey];
        if (!entry) continue;
        const bNum = Number(entry.bissauDailyPriceXof);
        const rNum = Number(entry.regionsDailyPriceXof);
        const out: { bissauDailyPriceXof?: number; regionsDailyPriceXof?: number } = {};
        if (Number.isFinite(bNum) && bNum >= 5000) out.bissauDailyPriceXof = bNum;
        if (Number.isFinite(rNum) && rNum >= 5000) out.regionsDailyPriceXof = rNum;
        if (Object.keys(out).length > 0) cleanCategoryPrices[bodyKey] = out;
      }

      await api.put('/rentals/admin/config', {
        bissauDailyPriceXof: config.bissauDailyPriceXof,
        regionsDailyPriceXof: config.regionsDailyPriceXof,
        minOfferPercent: config.minOfferPercent,
        maxOfferPercent: config.maxOfferPercent,
        commissionPercent: config.commissionPercent,
        maxNegotiationRounds: config.maxNegotiationRounds,
        offerExpiryMinutes: config.offerExpiryMinutes,
        defaultFuelPolicy: config.defaultFuelPolicy,
        allowCustomCategoryPrice: config.allowCustomCategoryPrice,
        categoryPricesJson: cleanCategoryPrices,
        depositPercent: config.depositPercent,
        paymentExpiryMinutes: config.paymentExpiryMinutes,
        allowCashWithWalletHold: config.allowCashWithWalletHold,
      });
      showToast('success', 'Preços, tabela por categoria e regras de custódia atualizados!');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Não foi possível salvar as regras.');
    } finally {
      setSaving(false);
    }
  };

  const handleVehicleStatus = async (id: string, approvalStatus: 'APPROVED' | 'REJECTED' | 'PENDING', reason = '') => {
    try {
      setSaving(true);
      await api.patch(`/rentals/admin/vehicles/${id}/status`, { approvalStatus, reason });
      const msg =
        approvalStatus === 'APPROVED'
          ? 'Veículo aprovado e visível para passageiros!'
          : approvalStatus === 'REJECTED'
          ? 'Veículo recusado e proprietário notificado.'
          : 'Veículo devolvido para análise.';
      showToast('success', msg);
      setRejectVehTarget(null);
      setRejectReason('');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Falha ao atualizar status do veículo.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVehicleAvailability = async (v: any) => {
    try {
      setSaving(true);
      await api.patch(`/rentals/admin/vehicles/${v.id}`, { isAvailable: !v.isAvailable });
      showToast(
        'success',
        !v.isAvailable ? `${v.brand} ${v.model} reativado na vitrine.` : `${v.brand} ${v.model} pausado na vitrine.`
      );
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Falha ao alterar disponibilidade.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVehicleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editVehTarget) return;
    try {
      setSaving(true);
      await api.patch(`/rentals/admin/vehicles/${editVehTarget.id}`, {
        brand: editVehForm.brand.trim(),
        model: editVehForm.model.trim(),
        year: editVehForm.year.trim() ? Number(editVehForm.year) : null,
        plate: editVehForm.plate.trim(),
        color: editVehForm.color.trim(),
        bodyStyle: editVehForm.bodyStyle,
        seats: Number(editVehForm.seats) || 4,
        hasAirConditioning: editVehForm.hasAirConditioning,
        withDriver: editVehForm.withDriver,
        rentalScope: editVehForm.rentalScope,
        fuelPolicy: editVehForm.fuelPolicy,
        customBissauPrice: editVehForm.customBissauPrice.trim() ? Number(editVehForm.customBissauPrice) : null,
        customRegionsPrice: editVehForm.customRegionsPrice.trim() ? Number(editVehForm.customRegionsPrice) : null,
        isAvailable: editVehForm.isAvailable,
        approvalStatus: editVehForm.approvalStatus,
        notes: editVehForm.notes.trim(),
      });
      showToast('success', 'Veículo atualizado com sucesso!');
      setEditVehTarget(null);
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao salvar alterações do veículo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVehicle = async (v: any) => {
    if (!window.confirm(`Excluir permanentemente ${v.brand} ${v.model} (${v.plate})? Pedidos ativos impedem a exclusão.`)) return;
    try {
      setSaving(true);
      await api.delete(`/rentals/admin/vehicles/${v.id}`);
      showToast('success', `Veículo ${v.plate} removido da frota.`);
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Não foi possível excluir o veículo.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModel.brand.trim() || !newModel.model.trim()) return;
    try {
      setSaving(true);
      await api.post('/rentals/admin/catalog', newModel);
      setNewModel({ brand: '', model: '', bodyStyle: 'SUV_4X4', defaultSeats: 7, defaultAirConditioned: true, sortOrder: 100 });
      showToast('success', 'Modelo adicionado ao catálogo global!');
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao adicionar modelo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCatalogEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCatTarget) return;
    try {
      setSaving(true);
      await api.patch(`/rentals/admin/catalog/${editCatTarget.id}`, {
        brand: editCatForm.brand.trim(),
        model: editCatForm.model.trim(),
        bodyStyle: editCatForm.bodyStyle,
        defaultSeats: Number(editCatForm.defaultSeats) || 4,
        defaultAirConditioned: editCatForm.defaultAirConditioned,
        sortOrder: Number(editCatForm.sortOrder) || 100,
        isActive: editCatForm.isActive,
      });
      showToast('success', 'Modelo atualizado no catálogo!');
      setEditCatTarget(null);
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao atualizar modelo.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCatalogActive = async (m: any) => {
    try {
      setSaving(true);
      await api.patch(`/rentals/admin/catalog/${m.id}`, { isActive: !m.isActive });
      showToast('success', !m.isActive ? `${m.brand} ${m.model} ativado.` : `${m.brand} ${m.model} pausado.`);
      await loadAll(true);
    } catch (err: any) {
      showToast('error', err?.response?.data?.error || 'Erro ao atualizar modelo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteModel = async (m: any) => {
    if (!window.confirm(`Remover "${m.brand} ${m.model}" do catálogo?`)) return;
    try {
      await api.delete(`/rentals/admin/catalog/${m.id}`);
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
        return (
          new Date(b.disputedAt || b.updatedAt || b.createdAt).getTime() -
          new Date(a.disputedAt || a.updatedAt || a.createdAt).getTime()
        );
      });
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return requests.filter((r) => {
      if (reqFilter === 'NEGOTIATION' && !['OPEN', 'NEGOTIATING', 'AWAITING_PAYMENT'].includes(r.status)) return false;
      if (reqFilter === 'ACTIVE' && !['CONFIRMED', 'IN_PROGRESS', 'ACCEPTED'].includes(r.status)) return false;
      if (reqFilter === 'DISPUTED' && r.status !== 'DISPUTED' && Number(r.bypassReportCount || 0) === 0) return false;
      if (reqFilter === 'COMPLETED' && r.status !== 'COMPLETED') return false;
      if (reqFilter === 'CANCELLED' && !['CANCELLED', 'DECLINED', 'EXPIRED'].includes(r.status)) return false;
      if (!q) return true;
      const hay = [
        r.code,
        r.regionName,
        r.pickupAddress,
        r.desiredBodyStyle,
        r.passenger?.fullName,
        r.passenger?.phone,
        r.acceptedDriver?.fullName,
        r.targetDriver?.fullName,
        r.acceptedVehicle?.plate,
        r.targetVehicle?.plate,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [requests, reqFilter, reqSearch]);

  const filteredVehicles = useMemo(() => {
    const q = vehSearch.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (vehFilter === 'PENDING' && v.approvalStatus !== 'PENDING') return false;
      if (vehFilter === 'APPROVED' && v.approvalStatus !== 'APPROVED') return false;
      if (vehFilter === 'REJECTED' && v.approvalStatus !== 'REJECTED') return false;
      if (vehFilter === 'PAUSED' && v.isAvailable !== false) return false;
      if (!q) return true;
      const hay = [v.brand, v.model, v.plate, v.color, v.bodyStyle, v.driver?.fullName, v.driver?.phone]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [vehicles, vehFilter, vehSearch]);

  const filteredCatalog = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    return catalog.filter((m) => {
      if (catBodyFilter !== 'ALL' && m.bodyStyle !== catBodyFilter) return false;
      if (!q) return true;
      return `${m.brand} ${m.model} ${BODY_LABELS[m.bodyStyle] || m.bodyStyle}`.toLowerCase().includes(q);
    });
  }, [catalog, catBodyFilter, catSearch]);

  const chatStats = useMemo(() => {
    const total = chatMessages.length;
    const sanitized = chatMessages.filter((m) => m.wasSanitized).length;
    const flagged = chatMessages.filter((m) => m.flaggedBypass).length;
    return { total, sanitized, flagged };
  }, [chatMessages]);

  const renderRequestCard = (r: any) => {
    const badge = STATUS_BADGE[r.status] || { label: r.status, bg: '#F1F5F9', color: '#475569' };
    const payStatus = PAYMENT_STATUS_LABEL[r.paymentStatus] || PAYMENT_STATUS_LABEL.UNPAID;
    const canResolve = ['DISPUTED', 'CONFIRMED', 'IN_PROGRESS', 'ACCEPTED'].includes(r.status);
    const canExtend = ['OPEN', 'NEGOTIATING', 'AWAITING_PAYMENT', 'EXPIRED'].includes(r.status);
    const canCancelPreEscrow =
      ['OPEN', 'NEGOTIATING', 'AWAITING_PAYMENT', 'EXPIRED'].includes(r.status) &&
      Number(r.amountPaidXof || 0) === 0 &&
      Number(r.commissionHeldXof || 0) === 0;
    const canResetPin = r.status === 'CONFIRMED' && !r.pickupPinVerifiedAt && Boolean(r.hasPickupPin);
    const offersList = Array.isArray(r.offers) ? r.offers : [];
    const isExpanded = Boolean(expandedIds[r.id]);
    const drv = r.acceptedDriver || r.driver || r.targetDriver;
    const veh = r.acceptedVehicle || r.vehicle || r.targetVehicle;
    const amountHighlight = Number(r.finalPriceXof || r.currentOfferXof || r.initialOfferXof || 0);

    return (
      <div
        key={r.id}
        style={{
          background: THEME.canvas,
          border: r.status === 'DISPUTED' ? '1.5px solid #FCA5A5' : `1px solid ${THEME.border}`,
          borderRadius: 18,
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          boxShadow: '0 4px 16px rgba(11, 18, 32, 0.04)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 250, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 900, fontSize: 15, color: THEME.ink }}>{r.code}</span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  padding: '3px 9px',
                  borderRadius: 99,
                  background: badge.bg,
                  color: badge.color,
                  border: badge.border ? `1px solid ${badge.border}` : undefined,
                }}
              >
                {badge.label}
              </span>
              {r.paymentStatus && r.paymentStatus !== 'UNPAID' && (
                <span style={{ fontSize: 10.5, fontWeight: 800, padding: '3px 8px', borderRadius: 99, background: payStatus.bg, color: payStatus.color }}>
                  {payStatus.label}
                </span>
              )}
              {Number(r.bypassReportCount || 0) > 0 && (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    padding: '3px 8px',
                    borderRadius: 99,
                    background: '#FFFBEB',
                    color: '#B45309',
                    border: '1px solid #FDE68A',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Flag size={11} /> Desvio ({r.bypassReportCount})
                </span>
              )}
              <span style={{ fontSize: 11, fontWeight: 700, color: THEME.textMuted }}>
                {r.requestMode === 'DIRECT' ? '• Direto' : '• Aberto'}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, color: THEME.textSecondary }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <MapPin size={13} color={THEME.accent} /> {r.regionName}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Car size={13} /> {BODY_LABELS[r.desiredBodyStyle] || r.desiredBodyStyle}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Users size={13} /> {r.days} dia(s) • {r.minSeats || 4}+ lug.
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Fuel size={13} /> {r.fuelPolicy === 'INCLUDED' ? 'Comb. incluso' : 'Comb. cliente'}
              </span>
            </div>

            <div style={{ fontSize: 12, color: THEME.textMuted }}>
              Passageiro: <strong style={{ color: THEME.ink }}>{r.passenger?.fullName || 'N/D'}</strong>
              {r.passenger?.phone ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 6 }}>
                  <Phone size={11} /> {r.passenger.phone}
                </span>
              ) : null}
              {drv?.fullName && (
                <>
                  {' • '}Proprietário: <strong style={{ color: THEME.ink }}>{drv.fullName}</strong>
                  {drv.phone ? ` (${drv.phone})` : ''}
                </>
              )}
              {veh?.brand && (
                <>
                  {' • '}
                  {veh.brand} {veh.model} ({veh.plate || '-'})
                </>
              )}
            </div>

            <div style={{ fontSize: 11.5, color: THEME.textMuted, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span>Retirada: <strong>{fmtDate(r.startDate)}</strong> ({r.pickupAddress})</span>
              {r.hasPickupPin && (
                <span style={{ color: THEME.accentHover, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Lock size={11} /> PIN gerado (oculto ao admin){Number(r.pickupPinAttempts || 0) > 0 ? ` • ${r.pickupPinAttempts}/5 tent.` : ''}
                </span>
              )}
              {r.expiresAt && ['OPEN', 'NEGOTIATING'].includes(r.status) && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Clock size={11} /> Expira: {fmtDateTime(r.expiresAt)}
                </span>
              )}
              {r.paymentExpiresAt && r.status === 'AWAITING_PAYMENT' && (
                <span style={{ color: '#4338CA', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Clock size={11} /> Garantia até: {fmtDateTime(r.paymentExpiresAt)}
                </span>
              )}
            </div>

            {r.status === 'DISPUTED' && (
              <div style={{ background: THEME.dangerSoft, border: '1px solid #FECACA', borderRadius: 10, padding: '8px 10px', fontSize: 12, color: '#991B1B' }}>
                <div style={{ fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <AlertTriangle size={13} /> Disputa aberta por {roleLabel(r.disputedByRole)} em {fmtDateTime(r.disputedAt)}
                </div>
                {r.disputeReason && <div style={{ marginTop: 2 }}>{r.disputeReason}</div>}
              </div>
            )}
          </div>

          <div style={{ textAlign: 'right', minWidth: 160 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: THEME.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 }}>
              {r.finalPriceXof ? 'Valor fechado' : 'Oferta atual'}
            </div>
            <div style={{ fontSize: 20, fontWeight: 900, color: THEME.ink }}>{fmtXof(amountHighlight)}</div>
            {r.paymentMode && (
              <div style={{ fontSize: 11, fontWeight: 700, color: THEME.accentHover, marginTop: 2, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Banknote size={12} /> {PAYMENT_MODE_LABEL[r.paymentMode] || r.paymentMode}
              </div>
            )}
            {(Number(r.amountPaidXof || 0) > 0 || Number(r.commissionHeldXof || 0) > 0) && (
              <div style={{ fontSize: 11, color: THEME.textSecondary, marginTop: 2 }}>
                Custódia: <strong>{fmtXof(r.amountPaidXof || 0)}</strong>
                {Number(r.commissionHeldXof || 0) > 0 ? ` • Trava: ${fmtXof(r.commissionHeldXof)}` : ''}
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
              border: `1px solid ${THEME.borderStrong}`,
              background: '#FFFFFF',
              color: THEME.ink,
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <MessageSquare size={14} /> Auditar Chat
          </button>

          {canExtend && (
            <button
              type="button"
              onClick={() => {
                setExtendTarget(r);
                setExtendMinutes(120);
                setExtendNote('');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 10,
                border: `1px solid ${THEME.borderStrong}`,
                background: '#FFFFFF',
                color: '#0369A1',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {r.status === 'EXPIRED' ? <RotateCcw size={14} /> : <Clock size={14} />}
              {r.status === 'EXPIRED' ? 'Reabrir' : 'Prorrogar'}
            </button>
          )}

          {canResetPin && (
            <button
              type="button"
              onClick={() => {
                setPinTarget(r);
                setPinNote('');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 10,
                border: '1px solid #FDE68A',
                background: THEME.warningSoft,
                color: '#B45309',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Key size={14} /> Resetar PIN
            </button>
          )}

          {canCancelPreEscrow && (
            <button
              type="button"
              onClick={() => {
                setCancelTarget(r);
                setCancelReason('');
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 10,
                border: '1px solid #FECACA',
                background: THEME.dangerSoft,
                color: THEME.danger,
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <Ban size={14} /> Cancelar
            </button>
          )}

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
                background: r.status === 'DISPUTED' ? '#B91C1C' : THEME.ink,
                color: '#FFFFFF',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <ShieldAlert size={14} /> {r.status === 'DISPUTED' ? 'Resolver Disputa' : 'Intervir / Estornar'}
            </button>
          )}

          {(r.notes || r.cancelReason || offersList.length > 0) && (
            <button
              type="button"
              onClick={() => setExpandedIds((prev) => ({ ...prev, [r.id]: !prev[r.id] }))}
              style={{
                marginLeft: 'auto',
                background: 'none',
                border: 'none',
                color: THEME.accentHover,
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {isExpanded ? 'Ocultar detalhes' : `Detalhes e propostas (${offersList.length})`}
            </button>
          )}
        </div>

        {isExpanded && (
          <div style={{ background: '#F8FAFC', borderRadius: 12, padding: 12, border: `1px solid ${THEME.border}`, fontSize: 12, color: THEME.textSecondary, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {r.notes && (
              <div>
                <strong>Observações do pedido:</strong> {r.notes}
              </div>
            )}
            {r.cancelReason && (
              <div style={{ color: '#991B1B' }}>
                <strong>Motivo do cancelamento:</strong> {r.cancelReason}
              </div>
            )}
            {offersList.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontWeight: 800, color: THEME.ink }}>Histórico de propostas</div>
                {offersList.map((o: any, idx: number) => (
                  <div
                    key={o.id || idx}
                    style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 8px', background: '#FFFFFF', borderRadius: 8, border: `1px solid ${THEME.border}` }}
                  >
                    <span>
                      R{o.roundNumber || idx + 1} • <strong>{roleLabel(o.byRole || o.senderRole || o.actorRole)}</strong>
                    </span>
                    <span style={{ fontWeight: 800, color: THEME.ink }}>
                      {fmtXof(o.amountXof ?? o.offerXof ?? 0)} ({o.status || 'ATIVA'})
                    </span>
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
    <div style={{ padding: 24, maxWidth: 1360, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* HEADER EXECUTIVO OBSIDIANA + ESMERALDA */}
      <div
        style={{
          background: `linear-gradient(135deg, ${THEME.ink} 0%, ${THEME.inkSoft} 100%)`,
          color: '#FFFFFF',
          borderRadius: 22,
          padding: '22px 26px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16,
          border: '1px solid rgba(0, 168, 126, 0.25)',
          boxShadow: '0 14px 34px rgba(11, 18, 32, 0.16)',
        }}
      >
        <div>
          <div style={{ fontSize: 11, fontWeight: 900, color: THEME.accent, letterSpacing: 1.1, textTransform: 'uppercase' }}>
            Central Executiva • Custódia, Frota & Anti-Desvio
          </div>
          <h1 style={{ margin: '4px 0 6px', fontSize: 25, fontWeight: 900, letterSpacing: -0.3 }}>
            Controle Total de Aluguéis
          </h1>
          <p style={{ margin: 0, fontSize: 13, color: '#CBD5E1' }}>
            Bissau: <strong>{fmtXof(config.bissauDailyPriceXof)}</strong>/dia • Regiões:{' '}
            <strong>{fmtXof(config.regionsDailyPriceXof)}</strong>/dia • Comissão: <strong>{config.commissionPercent}%</strong> • Sinal:{' '}
            <strong>{config.depositPercent}%</strong> • Trava em dinheiro:{' '}
            <strong style={{ color: config.allowCashWithWalletHold ? THEME.accent : '#F87171' }}>
              {config.allowCashWithWalletHold ? 'Ativa' : 'Desativada'}
            </strong>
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
            padding: '11px 18px',
            borderRadius: 12,
            border: 'none',
            background: THEME.accent,
            color: THEME.ink,
            fontWeight: 900,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={15} /> {refreshing ? 'Atualizando...' : 'Atualizar'}
        </button>
      </div>

      {feedback && (
        <div
          style={{
            padding: '12px 15px',
            borderRadius: 12,
            background: feedback.type === 'error' ? THEME.dangerSoft : '#ECFDF5',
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

      {/* 8 KPI CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(158px, 1fr))', gap: 12 }}>
        {[
          { label: 'Abertos / Negociando', value: `${stats.openCount || 0} / ${stats.negCount || 0}`, sub: `Expirados: ${stats.expiredCount || 0}`, color: THEME.ink, bar: '#2563EB' },
          { label: 'Aguard. Garantia', value: stats.awaitingPaymentCount || 0, sub: 'Aguardando pagamento/trava', color: '#4338CA', bar: '#4338CA' },
          { label: 'Confirmados / Ativos', value: (stats.confirmedCount || 0) + (stats.inProgressCount || 0) + (stats.acceptedCount || 0), sub: `Concluídos: ${stats.completedCount || 0}`, color: THEME.accentHover, bar: THEME.accent },
          { label: 'Disputas Abertas', value: stats.disputedCount || 0, sub: `Cancelados: ${stats.cancelledCount || 0}`, color: '#B91C1C', bar: '#DC2626' },
          { label: 'Alertas de Desvio', value: `${stats.bypassCount || 0}`, sub: `${stats.flaggedMessagesCount || 0} msg sinalizada(s)`, color: '#B45309', bar: '#F59E0B' },
          { label: 'Em Custódia Agora', value: fmtXof(stats.escrowHeldXof || 0), sub: `Trava drv: ${fmtXof(stats.commissionHeldXof || 0)}`, color: THEME.ink, bar: THEME.accent, icon: Wallet },
          { label: 'Receita (Comissão)', value: fmtXof(stats.completedCommissionXof || 0), sub: `GMV: ${fmtXof(stats.completedGmvXof || 0)}`, color: '#059669', bar: '#059669' },
          { label: 'Frota Total', value: `${stats.approvedVehicles || 0} ativos`, sub: `${stats.pendingVehicles || 0} pend. • ${stats.pausedVehicles || 0} paus.`, color: THEME.ink, bar: THEME.inkSoft },
        ].map((k) => (
          <div
            key={k.label}
            style={{
              background: THEME.canvas,
              border: `1px solid ${THEME.border}`,
              borderTop: `3px solid ${k.bar}`,
              borderRadius: 16,
              padding: 14,
              boxShadow: '0 4px 12px rgba(11, 18, 32, 0.03)',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 800, color: THEME.textMuted, textTransform: 'uppercase', letterSpacing: 0.3 }}>{k.label}</div>
            <div style={{ fontSize: typeof k.value === 'string' && k.value.length > 10 ? 17 : 22, fontWeight: 900, color: k.color, marginTop: 4 }}>{k.value}</div>
            <div style={{ fontSize: 11, color: THEME.textMuted, marginTop: 3 }}>{k.sub}</div>
          </div>
        ))}
      </div>

      {/* ABAS DE CONTROLE */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[
          { id: 'requests' as TabId, label: `Pedidos & Reservas (${requests.length})` },
          {
            id: 'disputes' as TabId,
            label: `Disputas & Alertas (${disputeAndFlaggedRequests.length})`,
            alert: (stats.disputedCount || 0) > 0,
          },
          { id: 'vehicles' as TabId, label: `Frota & Aprovações (${vehicles.length})` },
          { id: 'catalog' as TabId, label: `Catálogo 3D (${catalog.length})` },
          { id: 'config' as TabId, label: 'Preços, Sinal & Regras' },
          { id: 'audit' as TabId, label: `Auditoria (${auditLogs.length || stats.auditLogsCount || 0})` },
        ].map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              style={{
                padding: '10px 16px',
                borderRadius: 12,
                border: active ? `1.5px solid ${THEME.ink}` : item.alert ? '1.5px solid #FCA5A5' : `1px solid ${THEME.borderStrong}`,
                background: active ? THEME.ink : item.alert ? THEME.dangerSoft : '#FFFFFF',
                color: active ? '#FFFFFF' : item.alert ? '#B91C1C' : THEME.textSecondary,
                fontSize: 13,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: active ? '0 6px 16px rgba(11, 18, 32, 0.14)' : undefined,
              }}
            >
              {item.id === 'audit' && <History size={14} />}
              {item.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: THEME.textMuted, fontWeight: 700 }}>Carregando Central de Aluguéis...</div>
      ) : tab === 'requests' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { id: 'ALL' as RequestFilter, label: 'Todos' },
                { id: 'NEGOTIATION' as RequestFilter, label: 'Abertos / Negociação' },
                { id: 'ACTIVE' as RequestFilter, label: 'Confirmados / Ativos' },
                { id: 'DISPUTED' as RequestFilter, label: 'Disputas / Alertas' },
                { id: 'COMPLETED' as RequestFilter, label: 'Concluídos' },
                { id: 'CANCELLED' as RequestFilter, label: 'Cancelados / Expirados' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReqFilter(f.id)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 99,
                    border: reqFilter === f.id ? `1.5px solid ${THEME.accent}` : `1px solid ${THEME.borderStrong}`,
                    background: reqFilter === f.id ? THEME.accentSoft : '#FFFFFF',
                    color: reqFilter === f.id ? THEME.accentHover : THEME.textSecondary,
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div style={{ position: 'relative', minWidth: 260, flex: '0 1 320px' }}>
              <Search size={15} color={THEME.textMuted} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                value={reqSearch}
                onChange={(e) => setReqSearch(e.target.value)}
                placeholder="Buscar código, passageiro, placa, região..."
                style={{ ...inputStyle, paddingLeft: 34, borderRadius: 99 }}
              />
            </div>
          </div>

          {filteredRequests.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', background: '#FFFFFF', borderRadius: 16, border: `1px solid ${THEME.border}`, color: THEME.textMuted, fontWeight: 700 }}>
              Nenhum pedido encontrado com os filtros atuais.
            </div>
          ) : (
            filteredRequests.map((r) => renderRequestCard(r))
          )}
        </div>
      ) : tab === 'disputes' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {disputeAndFlaggedRequests.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', background: '#FFFFFF', borderRadius: 16, border: `1px solid ${THEME.border}`, color: THEME.textMuted, fontWeight: 700 }}>
              Nenhuma disputa aberta ou alerta de desvio no momento.
            </div>
          ) : (
            disputeAndFlaggedRequests.map((r) => renderRequestCard(r))
          )}
        </div>
      ) : tab === 'vehicles' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { id: 'ALL' as VehicleFilter, label: `Todos (${vehicles.length})` },
                { id: 'PENDING' as VehicleFilter, label: `Pendentes (${vehicles.filter((v) => v.approvalStatus === 'PENDING').length})` },
                { id: 'APPROVED' as VehicleFilter, label: `Aprovados (${vehicles.filter((v) => v.approvalStatus === 'APPROVED').length})` },
                { id: 'PAUSED' as VehicleFilter, label: `Pausados (${vehicles.filter((v) => v.isAvailable === false).length})` },
                { id: 'REJECTED' as VehicleFilter, label: `Recusados (${vehicles.filter((v) => v.approvalStatus === 'REJECTED').length})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setVehFilter(f.id)}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 99,
                    border: vehFilter === f.id ? `1.5px solid ${THEME.accent}` : `1px solid ${THEME.borderStrong}`,
                    background: vehFilter === f.id ? THEME.accentSoft : '#FFFFFF',
                    color: vehFilter === f.id ? THEME.accentHover : THEME.textSecondary,
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div style={{ position: 'relative', minWidth: 260, flex: '0 1 320px' }}>
              <Search size={15} color={THEME.textMuted} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                value={vehSearch}
                onChange={(e) => setVehSearch(e.target.value)}
                placeholder="Buscar marca, modelo, placa ou motorista..."
                style={{ ...inputStyle, paddingLeft: 34, borderRadius: 99 }}
              />
            </div>
          </div>

          {filteredVehicles.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', background: '#FFFFFF', borderRadius: 16, border: `1px solid ${THEME.border}`, color: THEME.textMuted, fontWeight: 700 }}>
              Nenhum veículo encontrado.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
              {filteredVehicles.map((v) => (
                <div
                  key={v.id}
                  style={{
                    background: THEME.canvas,
                    border: `1px solid ${THEME.border}`,
                    borderRadius: 18,
                    padding: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    opacity: v.isAvailable === false ? 0.86 : 1,
                  }}
                >
                  <div style={{ background: 'linear-gradient(180deg,#F8FAFC 0%,#EEF2F6 100%)', borderRadius: 14, display: 'flex', justifyContent: 'center', padding: 8, position: 'relative' }}>
                    <Vehicle3DPreviewWeb bodyStyle={v.bodyStyle} color={v.color} width={220} height={116} />
                    {v.isAvailable === false && (
                      <span style={{ position: 'absolute', top: 8, left: 8, fontSize: 10, fontWeight: 900, padding: '3px 8px', borderRadius: 99, background: THEME.ink, color: '#FDE68A' }}>
                        PAUSADO NA VITRINE
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 900, color: THEME.ink }}>
                        {v.brand} {v.model} {v.year ? `(${v.year})` : ''}
                      </div>
                      <div style={{ fontSize: 12, color: THEME.textMuted }}>
                        {BODY_LABELS[v.bodyStyle] || v.bodyStyle} • {v.color} • <strong>{v.plate}</strong>
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 800,
                        padding: '3px 9px',
                        borderRadius: 99,
                        background: v.approvalStatus === 'APPROVED' ? '#ECFDF5' : v.approvalStatus === 'REJECTED' ? THEME.dangerSoft : THEME.warningSoft,
                        color: v.approvalStatus === 'APPROVED' ? '#059669' : v.approvalStatus === 'REJECTED' ? THEME.danger : THEME.warning,
                      }}
                    >
                      {v.approvalStatus}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: THEME.textSecondary, lineHeight: 1.45 }}>
                    Proprietário: <strong>{v.driver?.fullName || 'N/D'}</strong> ({v.driver?.phone || '-'})<br />
                    {v.seats} lugares • {v.hasAirConditioning ? 'Com AC' : 'Sem AC'} • {v.withDriver ? 'Com motorista' : 'Sem motorista'} •{' '}
                    {v.rentalScope === 'BISSAU' ? 'Só Bissau' : v.rentalScope === 'REGIONS' ? 'Só Regiões' : 'Bissau & Regiões'}
                    {(v.customBissauPrice || v.customRegionsPrice) && (
                      <div style={{ color: THEME.accentHover, fontWeight: 700, marginTop: 2 }}>
                        Preço próprio: Bissau {v.customBissauPrice ? fmtXof(v.customBissauPrice) : 'padrão'} • Regiões{' '}
                        {v.customRegionsPrice ? fmtXof(v.customRegionsPrice) : 'padrão'}
                      </div>
                    )}
                    {v.notes && <div style={{ color: THEME.textMuted, marginTop: 2 }}>Nota: {v.notes}</div>}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7, marginTop: 4 }}>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleVehicleStatus(v.id, 'APPROVED')}
                      style={{ padding: '8px 10px', borderRadius: 10, border: 'none', background: THEME.accent, color: THEME.ink, fontWeight: 900, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
                    >
                      <CheckCircle2 size={14} /> Aprovar
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setRejectVehTarget(v);
                        setRejectReason('');
                      }}
                      style={{ padding: '8px 10px', borderRadius: 10, border: '1px solid #FECACA', background: THEME.dangerSoft, color: THEME.danger, fontWeight: 800, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
                    >
                      <XCircle size={14} /> Recusar
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleVehicleAvailability(v)}
                      style={{ flex: 1, padding: '7px 8px', borderRadius: 9, border: `1px solid ${THEME.borderStrong}`, background: '#FFFFFF', color: THEME.ink, fontWeight: 700, fontSize: 11.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
                    >
                      {v.isAvailable ? <Pause size={13} /> : <Play size={13} />}
                      {v.isAvailable ? 'Pausar' : 'Reativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditVehicle(v)}
                      style={{ flex: 1, padding: '7px 8px', borderRadius: 9, border: `1px solid ${THEME.borderStrong}`, background: '#FFFFFF', color: THEME.ink, fontWeight: 700, fontSize: 11.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
                    >
                      <Pencil size={13} /> Editar
                    </button>
                    {v.approvalStatus !== 'PENDING' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleVehicleStatus(v.id, 'PENDING')}
                        title="Voltar para Pendente"
                        style={{ padding: '7px 9px', borderRadius: 9, border: `1px solid ${THEME.borderStrong}`, background: '#FFFFFF', color: THEME.warning, cursor: 'pointer' }}
                      >
                        <RotateCcw size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleDeleteVehicle(v)}
                      title="Excluir veículo (SUPER_ADMIN)"
                      style={{ padding: '7px 9px', borderRadius: 9, border: '1px solid #FECACA', background: THEME.dangerSoft, color: THEME.danger, cursor: 'pointer' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'catalog' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form
            onSubmit={handleAddModel}
            style={{
              background: THEME.canvas,
              border: `1px solid ${THEME.border}`,
              borderRadius: 18,
              padding: 18,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
              gap: 10,
              alignItems: 'end',
            }}
          >
            <label style={labelStyle}>
              Marca
              <input value={newModel.brand} onChange={(e) => setNewModel((p) => ({ ...p, brand: e.target.value }))} placeholder="Ex: Toyota" style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Modelo
              <input value={newModel.model} onChange={(e) => setNewModel((p) => ({ ...p, model: e.target.value }))} placeholder="Ex: Land Cruiser" style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Carroceria
              <select value={newModel.bodyStyle} onChange={(e) => setNewModel((p) => ({ ...p, bodyStyle: e.target.value }))} style={inputStyle}>
                {Object.entries(BODY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>
            <label style={labelStyle}>
              Lugares padrão
              <input type="number" min={1} max={60} value={newModel.defaultSeats} onChange={(e) => setNewModel((p) => ({ ...p, defaultSeats: Number(e.target.value) || 4 }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Ordem
              <input type="number" min={0} max={9999} value={newModel.sortOrder} onChange={(e) => setNewModel((p) => ({ ...p, sortOrder: Number(e.target.value) || 100 }))} style={inputStyle} />
            </label>
            <button
              type="submit"
              disabled={saving}
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                border: 'none',
                background: THEME.ink,
                color: THEME.accent,
                fontWeight: 900,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                height: 39,
              }}
            >
              <Plus size={16} /> Adicionar
            </button>
          </form>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', minWidth: 240, flex: '1 1 260px' }}>
              <Search size={15} color={THEME.textMuted} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
              <input value={catSearch} onChange={(e) => setCatSearch(e.target.value)} placeholder="Filtrar catálogo..." style={{ ...inputStyle, paddingLeft: 34, borderRadius: 99 }} />
            </div>
            <select value={catBodyFilter} onChange={(e) => setCatBodyFilter(e.target.value)} style={{ ...inputStyle, width: 'auto', minWidth: 190, borderRadius: 99 }}>
              <option value="ALL">Todas as carrocerias</option>
              {Object.entries(BODY_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
            {filteredCatalog.map((m) => (
              <div
                key={m.id}
                style={{
                  background: THEME.canvas,
                  border: `1px solid ${THEME.border}`,
                  borderRadius: 16,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  opacity: m.isActive === false ? 0.65 : 1,
                }}
              >
                <div style={{ background: '#F8FAFC', borderRadius: 12, display: 'flex', justifyContent: 'center', padding: 6, position: 'relative' }}>
                  <Vehicle3DPreviewWeb bodyStyle={m.bodyStyle} color={m.bodyStyle === 'MOTO_CARRO' ? 'Amarelo' : 'Branco'} width={170} height={88} />
                  {m.isActive === false && (
                    <span style={{ position: 'absolute', top: 6, left: 6, fontSize: 9.5, fontWeight: 900, padding: '2px 7px', borderRadius: 99, background: THEME.ink, color: '#FFFFFF' }}>
                      OCULTO
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <div>
                    <div style={{ fontWeight: 900, color: THEME.ink, fontSize: 14 }}>
                      {m.brand} {m.model}
                    </div>
                    <div style={{ fontSize: 11.5, color: THEME.textMuted }}>
                      {BODY_LABELS[m.bodyStyle] || m.bodyStyle} • {m.defaultSeats} lug. • ordem {m.sortOrder ?? 100}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => openEditCatalog(m)}
                    style={{ flex: 1, padding: '6px 8px', borderRadius: 8, border: `1px solid ${THEME.borderStrong}`, background: '#FFFFFF', color: THEME.ink, fontWeight: 700, fontSize: 11.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
                  >
                    <Pencil size={12} /> Editar
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleToggleCatalogActive(m)}
                    style={{ flex: 1, padding: '6px 8px', borderRadius: 8, border: `1px solid ${THEME.borderStrong}`, background: '#FFFFFF', color: m.isActive === false ? THEME.accentHover : THEME.textSecondary, fontWeight: 700, fontSize: 11.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}
                  >
                    {m.isActive === false ? <Play size={12} /> : <Pause size={12} />}
                    {m.isActive === false ? 'Ativar' : 'Pausar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteModel(m)}
                    style={{ background: THEME.dangerSoft, border: '1px solid #FECACA', color: THEME.danger, borderRadius: 8, padding: '6px 8px', cursor: 'pointer' }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : tab === 'config' ? (
        <form onSubmit={handleSaveConfig} style={{ background: THEME.canvas, border: `1px solid ${THEME.border}`, borderRadius: 20, padding: 24, maxWidth: 940, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 16, color: THEME.ink }}>
            <SlidersHorizontal size={18} color={THEME.accent} /> Preços Fixos, Sinal & Regras de Custódia
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
            <label style={labelStyle}>
              Bissau Capital (XOF / dia)
              <input type="number" step={500} value={config.bissauDailyPriceXof} onChange={(e) => setConfig((p) => ({ ...p, bissauDailyPriceXof: Number(e.target.value) }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Outras Regiões (XOF / dia)
              <input type="number" step={500} value={config.regionsDailyPriceXof} onChange={(e) => setConfig((p) => ({ ...p, regionsDailyPriceXof: Number(e.target.value) }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Piso Mínimo da Oferta (%)
              <input type="number" min={40} max={100} value={config.minOfferPercent} onChange={(e) => setConfig((p) => ({ ...p, minOfferPercent: Number(e.target.value) }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Teto Máximo da Oferta (%)
              <input type="number" min={100} max={300} value={config.maxOfferPercent} onChange={(e) => setConfig((p) => ({ ...p, maxOfferPercent: Number(e.target.value) }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Comissão Nô Bai 245 (%)
              <input type="number" min={0} max={40} value={config.commissionPercent} onChange={(e) => setConfig((p) => ({ ...p, commissionPercent: Number(e.target.value) }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Máx. Rodadas de Negociação
              <input type="number" min={1} max={6} value={config.maxNegotiationRounds} onChange={(e) => setConfig((p) => ({ ...p, maxNegotiationRounds: Number(e.target.value) }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Validade da Oferta (min)
              <input type="number" min={10} max={1440} value={config.offerExpiryMinutes} onChange={(e) => setConfig((p) => ({ ...p, offerExpiryMinutes: Number(e.target.value) }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Política de Combustível Padrão
              <select value={config.defaultFuelPolicy} onChange={(e) => setConfig((p) => ({ ...p, defaultFuelPolicy: e.target.value }))} style={inputStyle}>
                <option value="CLIENT">Por conta do cliente</option>
                <option value="INCLUDED">Combustível incluso</option>
              </select>
            </label>
            <label style={labelStyle}>
              Sinal / Entrada de Garantia (%)
              <input type="number" min={10} max={100} value={config.depositPercent} onChange={(e) => setConfig((p) => ({ ...p, depositPercent: Number(e.target.value) }))} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Prazo de Pagamento / Trava (min)
              <input type="number" min={15} max={1440} value={config.paymentExpiryMinutes} onChange={(e) => setConfig((p) => ({ ...p, paymentExpiryMinutes: Number(e.target.value) }))} style={inputStyle} />
            </label>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: 700, color: THEME.ink, cursor: 'pointer', padding: '10px 12px', borderRadius: 12, background: '#F8FAFC', border: `1px solid ${THEME.border}` }}>
              <input
                type="checkbox"
                checked={config.allowCashWithWalletHold}
                onChange={(e) => setConfig((p) => ({ ...p, allowCashWithWalletHold: e.target.checked }))}
                style={{ width: 17, height: 17 }}
              />
              Permitir pagamento em dinheiro com trava automática da comissão na carteira do proprietário
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: 700, color: THEME.ink, cursor: 'pointer', padding: '10px 12px', borderRadius: 12, background: '#F8FAFC', border: `1px solid ${THEME.border}` }}>
              <input
                type="checkbox"
                checked={config.allowCustomCategoryPrice}
                onChange={(e) => setConfig((p) => ({ ...p, allowCustomCategoryPrice: e.target.checked }))}
                style={{ width: 17, height: 17 }}
              />
              Permitir preços específicos por categoria de veículo (sobrescrevem a diária base abaixo)
            </label>
          </div>

          {/* PREÇOS POR CATEGORIA */}
          <div style={{ border: `1px solid ${THEME.border}`, borderRadius: 14, padding: 14, background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 900, color: THEME.ink }}>Tabela opcional por categoria (deixe vazio para usar o preço base)</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
              {Object.entries(BODY_LABELS).map(([k, lbl]) => {
                const entry = config.categoryPricesJson?.[k] || {};
                return (
                  <div key={k} style={{ background: '#FFFFFF', border: `1px solid ${THEME.border}`, borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: THEME.ink }}>{lbl}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <input
                        type="number"
                        step={500}
                        placeholder="Bissau XOF"
                        value={entry.bissauDailyPriceXof ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? '' : Number(e.target.value);
                          setConfig((p) => ({
                            ...p,
                            categoryPricesJson: {
                              ...p.categoryPricesJson,
                              [k]: { ...(p.categoryPricesJson?.[k] || {}), bissauDailyPriceXof: val },
                            },
                          }));
                        }}
                        style={{ ...inputStyle, padding: '6px 8px', fontSize: 12 }}
                      />
                      <input
                        type="number"
                        step={500}
                        placeholder="Regiões XOF"
                        value={entry.regionsDailyPriceXof ?? ''}
                        onChange={(e) => {
                          const val = e.target.value === '' ? '' : Number(e.target.value);
                          setConfig((p) => ({
                            ...p,
                            categoryPricesJson: {
                              ...p.categoryPricesJson,
                              [k]: { ...(p.categoryPricesJson?.[k] || {}), regionsDailyPriceXof: val },
                            },
                          }));
                        }}
                        style={{ ...inputStyle, padding: '6px 8px', fontSize: 12 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, background: THEME.accentSoft, border: '1px solid rgba(0, 168, 126, 0.3)', fontSize: 12.5, color: '#065F46' }}>
            <ShieldCheck size={16} color={THEME.accentHover} />
            <span>
              Piso mínimo: <strong>{fmtXof(bissauMin)}</strong> em Bissau e <strong>{fmtXof(regionsMin)}</strong> nas regiões. Sinal ({config.depositPercent}%) em 1 diária de Bissau: <strong>{fmtXof(bissauDeposit)}</strong>.
            </span>
          </div>

          <button
            type="submit"
            disabled={saving}
            style={{
              alignSelf: 'flex-start',
              padding: '12px 24px',
              borderRadius: 12,
              border: 'none',
              background: THEME.ink,
              color: THEME.accent,
              fontWeight: 900,
              fontSize: 13.5,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Car size={16} /> {saving ? 'Salvando...' : 'Salvar Preços & Regras'}
          </button>
        </form>
      ) : (
        /* ABA AUDITORIA */
        <div style={{ background: THEME.canvas, border: `1px solid ${THEME.border}`, borderRadius: 18, overflow: 'hidden' }}>
          <div style={{ padding: '14px 18px', borderBottom: `1px solid ${THEME.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 14, fontWeight: 900, color: THEME.ink, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <History size={16} color={THEME.accent} /> Trilha de Auditoria (AdminAuditLog)
            </div>
            <button type="button" onClick={() => loadAll(true)} style={{ padding: '6px 12px', borderRadius: 9, border: `1px solid ${THEME.borderStrong}`, background: '#FFFFFF', color: THEME.ink, fontSize: 12, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <RefreshCw size={13} /> Atualizar
            </button>
          </div>
          {auditLogs.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', color: THEME.textMuted, fontWeight: 700 }}>
              Nenhuma ação administrativa de aluguel registrada ainda.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', textAlign: 'left', color: THEME.textMuted, fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 14px' }}>Data / Hora</th>
                    <th style={{ padding: '10px 14px' }}>Ação</th>
                    <th style={{ padding: '10px 14px' }}>Administrador</th>
                    <th style={{ padding: '10px 14px' }}>Alvo / Detalhes</th>
                    <th style={{ padding: '10px 14px' }}>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => {
                    const meta = AUDIT_ACTION_META[log.action] || { label: log.action, bg: '#F1F5F9', color: THEME.ink };
                    return (
                      <tr key={log.id} style={{ borderTop: `1px solid ${THEME.border}` }}>
                        <td style={{ padding: '10px 14px', whiteSpace: 'nowrap', color: THEME.textSecondary }}>{fmtDateTime(log.createdAt)}</td>
                        <td style={{ padding: '10px 14px' }}>
                          <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 99, background: meta.bg, color: meta.color }}>
                            {meta.label}
                          </span>
                        </td>
                        <td style={{ padding: '10px 14px' }}>
                          <strong>{log.admin?.name || 'Admin'}</strong>
                          <div style={{ fontSize: 11, color: THEME.textMuted }}>{log.admin?.role || '-'}</div>
                        </td>
                        <td style={{ padding: '10px 14px', color: THEME.textSecondary, maxWidth: 420 }}>
                          <div style={{ fontWeight: 700, color: THEME.ink }}>{log.targetType}{log.targetId ? ` • ${log.targetId.slice(0, 8)}...` : ''}</div>
                          {log.payload && (
                            <div style={{ fontSize: 11, color: THEME.textMuted, wordBreak: 'break-word' }}>
                              {JSON.stringify(log.payload)}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '10px 14px', color: THEME.textMuted, whiteSpace: 'nowrap' }}>{log.ipAddress || '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL: CHAT AUDITADO */}
      {chatTarget && (
        <div style={modalBackdropStyle} onClick={() => setChatTarget(null)}>
          <div style={{ width: '100%', maxWidth: 680, maxHeight: '85vh', background: '#FFFFFF', borderRadius: 20, display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.32)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '16px 20px', background: THEME.ink, color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 900 }}>Chat Auditado • {chatTarget.code}</div>
                <div style={{ fontSize: 12, color: '#CBD5E1' }}>
                  {chatStats.total} msg • {chatStats.sanitized} mascarada(s) • {chatStats.flagged} alerta(s) de desvio
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => loadChatMessages(chatTarget.id)} style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 7, cursor: 'pointer' }}>
                  <RefreshCw size={16} />
                </button>
                <button type="button" onClick={() => setChatTarget(null)} style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 7, cursor: 'pointer' }}>
                  <X size={16} />
                </button>
              </div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: 18, background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {chatLoading ? (
                <div style={{ textAlign: 'center', color: THEME.textMuted, padding: 30, fontWeight: 700 }}>Carregando histórico...</div>
              ) : chatError ? (
                <div style={{ background: THEME.dangerSoft, border: '1px solid #FECACA', color: '#991B1B', borderRadius: 12, padding: 14, fontSize: 13 }}>{chatError}</div>
              ) : chatMessages.length === 0 ? (
                <div style={{ textAlign: 'center', color: THEME.textMuted, padding: 30 }}>Nenhuma mensagem trocada neste aluguel.</div>
              ) : (
                chatMessages.map((m) => {
                  const isPax = String(m.senderRole).toUpperCase() === 'PASSENGER';
                  return (
                    <div
                      key={m.id}
                      style={{
                        alignSelf: isPax ? 'flex-start' : 'flex-end',
                        maxWidth: '82%',
                        background: m.flaggedBypass ? '#FFFBEB' : isPax ? '#FFFFFF' : THEME.ink,
                        color: m.flaggedBypass ? '#78350F' : isPax ? THEME.ink : '#FFFFFF',
                        border: m.flaggedBypass ? '1.5px solid #F59E0B' : `1px solid ${isPax ? THEME.border : THEME.ink}`,
                        borderRadius: 14,
                        padding: '10px 12px',
                        fontSize: 13,
                      }}
                    >
                      <div style={{ fontSize: 10.5, fontWeight: 800, opacity: 0.78, marginBottom: 4 }}>
                        {roleLabel(m.senderRole)} • {fmtDateTime(m.createdAt)}
                        {m.wasSanitized ? ' • Mascarada' : ''}
                        {m.flaggedBypass ? ` • Alerta: ${m.bypassReason || 'desvio'}` : ''}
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

      {/* MODAL: RESOLUCAO DE DISPUTA / ESTORNO */}
      {resolveTarget && (
        <div style={modalBackdropStyle} onClick={() => !resolving && setResolveTarget(null)}>
          <div style={{ width: '100%', maxWidth: 540, background: '#FFFFFF', borderRadius: 20, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.32)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '16px 20px', background: THEME.ink, color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 900 }}>Decisão Administrativa • {resolveTarget.code}</div>
                <div style={{ fontSize: 12, color: '#CBD5E1' }}>Status atual: {STATUS_BADGE[resolveTarget.status]?.label || resolveTarget.status}</div>
              </div>
              <button type="button" disabled={resolving} onClick={() => setResolveTarget(null)} style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 7, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ background: '#F8FAFC', borderRadius: 12, padding: 12, border: `1px solid ${THEME.border}`, fontSize: 12.5, color: THEME.textSecondary, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>Valor acordado: <strong>{fmtXof(resolveTarget.finalPriceXof || resolveTarget.currentOfferXof)}</strong></div>
                <div>Retido do passageiro (custódia/sinal): <strong>{fmtXof(resolveTarget.amountPaidXof || 0)}</strong></div>
                <div>Comissão travada do proprietário: <strong>{fmtXof(resolveTarget.commissionHeldXof || 0)}</strong></div>
                {resolveTarget.disputeReason && (
                  <div style={{ color: '#991B1B', marginTop: 4 }}>
                    <strong>Motivo relatado:</strong> {resolveTarget.disputeReason}
                  </div>
                )}
              </div>
              <label style={labelStyle}>
                Justificativa / nota interna (gravada em auditoria)
                <textarea value={resolveNote} maxLength={240} onChange={(e) => setResolveNote(e.target.value)} rows={3} placeholder="Ex: Evidências no chat confirmam entrega / não comparecimento..." style={{ ...inputStyle, resize: 'vertical' }} />
              </label>
              {resolveError && (
                <div style={{ background: THEME.dangerSoft, border: '1px solid #FECACA', color: '#991B1B', borderRadius: 10, padding: 10, fontSize: 12.5, fontWeight: 700 }}>{resolveError}</div>
              )}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" disabled={resolving} onClick={() => handleResolveDispute('RELEASE_DRIVER')} style={{ flex: 1, minWidth: 190, padding: '11px 14px', borderRadius: 12, border: 'none', background: THEME.accent, color: THEME.ink, fontWeight: 900, fontSize: 13, cursor: resolving ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  <CheckCircle2 size={15} /> Liberar ao Proprietário
                </button>
                <button type="button" disabled={resolving} onClick={() => handleResolveDispute('REFUND_PASSENGER')} style={{ flex: 1, minWidth: 190, padding: '11px 14px', borderRadius: 12, border: '1px solid #FECACA', background: '#B91C1C', color: '#FFFFFF', fontWeight: 800, fontSize: 13, cursor: resolving ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  <ShieldAlert size={15} /> Estornar Passageiro
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRORROGAR / REABRIR PEDIDO */}
      {extendTarget && (
        <div style={modalBackdropStyle} onClick={() => !saving && setExtendTarget(null)}>
          <form onSubmit={handleExtendRequest} style={{ width: '100%', maxWidth: 460, background: '#FFFFFF', borderRadius: 20, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.32)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '15px 18px', background: THEME.ink, color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 900, fontSize: 15 }}>
                {extendTarget.status === 'EXPIRED' ? `Reabrir Pedido • ${extendTarget.code}` : `Prorrogar Prazo • ${extendTarget.code}`}
              </div>
              <button type="button" onClick={() => setExtendTarget(null)} style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 6, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[30, 120, 360, 1440, 2880].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExtendMinutes(m)}
                    style={{
                      padding: '6px 11px',
                      borderRadius: 99,
                      border: extendMinutes === m ? `1.5px solid ${THEME.accent}` : `1px solid ${THEME.borderStrong}`,
                      background: extendMinutes === m ? THEME.accentSoft : '#FFFFFF',
                      color: extendMinutes === m ? THEME.accentHover : THEME.textSecondary,
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {m < 60 ? `+${m}m` : m < 1440 ? `+${m / 60}h` : `+${m / 1440}d`}
                  </button>
                ))}
              </div>
              <label style={labelStyle}>
                Minutos a adicionar (15 a 10.080)
                <input type="number" min={15} max={10080} value={extendMinutes} onChange={(e) => setExtendMinutes(Number(e.target.value) || 120)} style={inputStyle} />
              </label>
              <label style={labelStyle}>
                Nota interna (opcional)
                <input value={extendNote} maxLength={240} onChange={(e) => setExtendNote(e.target.value)} placeholder="Ex: Passageiro pediu mais prazo para concluir pagamento" style={inputStyle} />
              </label>
              <button type="submit" disabled={saving} style={{ padding: '11px 16px', borderRadius: 12, border: 'none', background: THEME.accent, color: THEME.ink, fontWeight: 900, cursor: 'pointer' }}>
                {saving ? 'Aplicando...' : extendTarget.status === 'EXPIRED' ? 'Reabrir pedido agora' : 'Confirmar prorrogação'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CANCELAR PEDIDO PRE-CUSTODIA */}
      {cancelTarget && (
        <div style={modalBackdropStyle} onClick={() => !saving && setCancelTarget(null)}>
          <form onSubmit={handleCancelRequest} style={{ width: '100%', maxWidth: 460, background: '#FFFFFF', borderRadius: 20, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.32)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '15px 18px', background: '#991B1B', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 900, fontSize: 15 }}>Cancelar Pedido • {cancelTarget.code}</div>
              <button type="button" onClick={() => setCancelTarget(null)} style={{ background: 'rgba(255,255,255,0.16)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 6, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12.5, color: THEME.textSecondary }}>
                Apenas pedidos sem saldo retido podem ser cancelados diretamente. Ambas as partes serão notificadas.
              </div>
              <label style={labelStyle}>
                Motivo do cancelamento
                <textarea value={cancelReason} maxLength={240} onChange={(e) => setCancelReason(e.target.value)} rows={3} placeholder="Ex: Pedido duplicado / solicitação do cliente..." style={inputStyle} />
              </label>
              <button type="submit" disabled={saving} style={{ padding: '11px 16px', borderRadius: 12, border: 'none', background: '#DC2626', color: '#FFFFFF', fontWeight: 900, cursor: 'pointer' }}>
                {saving ? 'Cancelando...' : 'Confirmar cancelamento'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RESET SEGURO DE PIN */}
      {pinTarget && (
        <div style={modalBackdropStyle} onClick={() => !saving && setPinTarget(null)}>
          <form onSubmit={handleResetPin} style={{ width: '100%', maxWidth: 460, background: '#FFFFFF', borderRadius: 20, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.32)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '15px 18px', background: THEME.ink, color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 900, fontSize: 15 }}>Regenerar PIN de Retirada • {pinTarget.code}</div>
              <button type="button" onClick={() => setPinTarget(null)} style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 6, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ background: THEME.warningSoft, border: '1px solid #FDE68A', borderRadius: 10, padding: 10, fontSize: 12.5, color: '#92400E' }}>
                Por segurança, o novo PIN é enviado <strong>somente ao app do passageiro</strong> e nunca é exibido para a administração nem gravado em logs. As tentativas falhas do motorista serão zeradas.
              </div>
              <label style={labelStyle}>
                Motivo / nota interna (opcional)
                <input value={pinNote} maxLength={240} onChange={(e) => setPinNote(e.target.value)} placeholder="Ex: Tentativas bloqueadas após erro de digitação" style={inputStyle} />
              </label>
              <button type="submit" disabled={saving} style={{ padding: '11px 16px', borderRadius: 12, border: 'none', background: THEME.accent, color: THEME.ink, fontWeight: 900, cursor: 'pointer' }}>
                {saving ? 'Regenerando...' : 'Gerar novo PIN seguro'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RECUSAR VEICULO COM MOTIVO */}
      {rejectVehTarget && (
        <div style={modalBackdropStyle} onClick={() => !saving && setRejectVehTarget(null)}>
          <div style={{ width: '100%', maxWidth: 460, background: '#FFFFFF', borderRadius: 20, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.32)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '15px 18px', background: '#991B1B', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 900, fontSize: 15 }}>Recusar Veículo • {rejectVehTarget.plate}</div>
              <button type="button" onClick={() => setRejectVehTarget(null)} style={{ background: 'rgba(255,255,255,0.16)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 6, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12.5, color: THEME.textSecondary }}>
                O proprietário ({rejectVehTarget.driver?.fullName}) receberá push informando a recusa e o motivo abaixo.
              </div>
              <label style={labelStyle}>
                Motivo da recusa (enviado ao motorista)
                <textarea value={rejectReason} maxLength={240} onChange={(e) => setRejectReason(e.target.value)} rows={3} placeholder="Ex: Matrícula ilegível, cor divergente ou número de lugares incorreto." style={inputStyle} />
              </label>
              <button type="button" disabled={saving} onClick={() => handleVehicleStatus(rejectVehTarget.id, 'REJECTED', rejectReason.trim())} style={{ padding: '11px 16px', borderRadius: 12, border: 'none', background: '#DC2626', color: '#FFFFFF', fontWeight: 900, cursor: 'pointer' }}>
                {saving ? 'Processando...' : 'Confirmar recusa com notificação'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDITAR VEICULO COMPLETO */}
      {editVehTarget && (
        <div style={modalBackdropStyle} onClick={() => !saving && setEditVehTarget(null)}>
          <form onSubmit={handleSaveVehicleEdit} style={{ width: '100%', maxWidth: 640, maxHeight: '90vh', display: 'flex', flexDirection: 'column', background: '#FFFFFF', borderRadius: 20, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.32)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '15px 20px', background: THEME.ink, color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 900, fontSize: 15 }}>Editar Veículo • {editVehTarget.plate}</div>
              <button type="button" onClick={() => setEditVehTarget(null)} style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 6, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 20, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12 }}>
              <label style={labelStyle}>Marca<input value={editVehForm.brand} onChange={(e) => setEditVehForm((p) => ({ ...p, brand: e.target.value }))} style={inputStyle} /></label>
              <label style={labelStyle}>Modelo<input value={editVehForm.model} onChange={(e) => setEditVehForm((p) => ({ ...p, model: e.target.value }))} style={inputStyle} /></label>
              <label style={labelStyle}>Ano<input type="number" value={editVehForm.year} onChange={(e) => setEditVehForm((p) => ({ ...p, year: e.target.value }))} style={inputStyle} /></label>
              <label style={labelStyle}>Matrícula<input value={editVehForm.plate} onChange={(e) => setEditVehForm((p) => ({ ...p, plate: e.target.value }))} style={inputStyle} /></label>
              <label style={labelStyle}>Cor<input value={editVehForm.color} onChange={(e) => setEditVehForm((p) => ({ ...p, color: e.target.value }))} style={inputStyle} /></label>
              <label style={labelStyle}>
                Carroceria
                <select value={editVehForm.bodyStyle} onChange={(e) => setEditVehForm((p) => ({ ...p, bodyStyle: e.target.value }))} style={inputStyle}>
                  {Object.entries(BODY_LABELS).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
                </select>
              </label>
              <label style={labelStyle}>Lugares<input type="number" min={1} max={60} value={editVehForm.seats} onChange={(e) => setEditVehForm((p) => ({ ...p, seats: Number(e.target.value) || 4 }))} style={inputStyle} /></label>
              <label style={labelStyle}>
                Abrangência
                <select value={editVehForm.rentalScope} onChange={(e) => setEditVehForm((p) => ({ ...p, rentalScope: e.target.value }))} style={inputStyle}>
                  <option value="BOTH">Bissau & Regiões</option>
                  <option value="BISSAU">Apenas Bissau</option>
                  <option value="REGIONS">Apenas Regiões</option>
                </select>
              </label>
              <label style={labelStyle}>
                Combustível
                <select value={editVehForm.fuelPolicy} onChange={(e) => setEditVehForm((p) => ({ ...p, fuelPolicy: e.target.value }))} style={inputStyle}>
                  <option value="CLIENT">Por conta do cliente</option>
                  <option value="INCLUDED">Combustível incluso</option>
                </select>
              </label>
              <label style={labelStyle}>
                Status aprovação
                <select value={editVehForm.approvalStatus} onChange={(e) => setEditVehForm((p) => ({ ...p, approvalStatus: e.target.value }))} style={inputStyle}>
                  <option value="APPROVED">APPROVED</option>
                  <option value="PENDING">PENDING</option>
                  <option value="REJECTED">REJECTED</option>
                </select>
              </label>
              <label style={labelStyle}>Diária Bissau própria (XOF)<input type="number" step={500} placeholder="Usar padrão" value={editVehForm.customBissauPrice} onChange={(e) => setEditVehForm((p) => ({ ...p, customBissauPrice: e.target.value }))} style={inputStyle} /></label>
              <label style={labelStyle}>Diária Regiões própria (XOF)<input type="number" step={500} placeholder="Usar padrão" value={editVehForm.customRegionsPrice} onChange={(e) => setEditVehForm((p) => ({ ...p, customRegionsPrice: e.target.value }))} style={inputStyle} /></label>
              <label style={{ ...labelStyle, gridColumn: '1 / -1' }}>Observações<textarea rows={2} maxLength={300} value={editVehForm.notes} onChange={(e) => setEditVehForm((p) => ({ ...p, notes: e.target.value }))} style={inputStyle} /></label>
              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12.5, fontWeight: 700 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editVehForm.hasAirConditioning} onChange={(e) => setEditVehForm((p) => ({ ...p, hasAirConditioning: e.target.checked }))} /> Ar-condicionado
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editVehForm.withDriver} onChange={(e) => setEditVehForm((p) => ({ ...p, withDriver: e.target.checked }))} /> Com motorista
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editVehForm.isAvailable} onChange={(e) => setEditVehForm((p) => ({ ...p, isAvailable: e.target.checked }))} /> Disponível na vitrine
                </label>
              </div>
              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button type="button" onClick={() => setEditVehTarget(null)} style={{ padding: '10px 16px', borderRadius: 10, border: `1px solid ${THEME.borderStrong}`, background: '#FFFFFF', color: THEME.ink, fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
                <button type="submit" disabled={saving} style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: THEME.accent, color: THEME.ink, fontWeight: 900, cursor: 'pointer' }}>{saving ? 'Salvando...' : 'Salvar veículo'}</button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDITAR MODELO DO CATALOGO */}
      {editCatTarget && (
        <div style={modalBackdropStyle} onClick={() => !saving && setEditCatTarget(null)}>
          <form onSubmit={handleSaveCatalogEdit} style={{ width: '100%', maxWidth: 480, background: '#FFFFFF', borderRadius: 20, overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.32)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '15px 18px', background: THEME.ink, color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 900, fontSize: 15 }}>Editar Modelo • {editCatTarget.brand} {editCatTarget.model}</div>
              <button type="button" onClick={() => setEditCatTarget(null)} style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: 6, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 18, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <label style={labelStyle}>Marca<input value={editCatForm.brand} onChange={(e) => setEditCatForm((p) => ({ ...p, brand: e.target.value }))} style={inputStyle} /></label>
              <label style={labelStyle}>Modelo<input value={editCatForm.model} onChange={(e) => setEditCatForm((p) => ({ ...p, model: e.target.value }))} style={inputStyle} /></label>
              <label style={labelStyle}>
                Carroceria
                <select value={editCatForm.bodyStyle} onChange={(e) => setEditCatForm((p) => ({ ...p, bodyStyle: e.target.value }))} style={inputStyle}>
                  {Object.entries(BODY_LABELS).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
                </select>
              </label>
              <label style={labelStyle}>Lugares<input type="number" min={1} max={60} value={editCatForm.defaultSeats} onChange={(e) => setEditCatForm((p) => ({ ...p, defaultSeats: Number(e.target.value) || 4 }))} style={inputStyle} /></label>
              <label style={labelStyle}>Ordem de exibição<input type="number" min={0} max={9999} value={editCatForm.sortOrder} onChange={(e) => setEditCatForm((p) => ({ ...p, sortOrder: Number(e.target.value) || 100 }))} style={inputStyle} /></label>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editCatForm.defaultAirConditioned} onChange={(e) => setEditCatForm((p) => ({ ...p, defaultAirConditioned: e.target.checked }))} /> AC padrão
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input type="checkbox" checked={editCatForm.isActive} onChange={(e) => setEditCatForm((p) => ({ ...p, isActive: e.target.checked }))} /> Ativo nos apps
                </label>
              </div>
              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" onClick={() => setEditCatTarget(null)} style={{ padding: '10px 16px', borderRadius: 10, border: `1px solid ${THEME.borderStrong}`, background: '#FFFFFF', color: THEME.ink, fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
                <button type="submit" disabled={saving} style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: THEME.accent, color: THEME.ink, fontWeight: 900, cursor: 'pointer' }}>{saving ? 'Salvando...' : 'Salvar modelo'}</button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}