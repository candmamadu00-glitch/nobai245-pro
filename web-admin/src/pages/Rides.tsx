import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  MapPin,
  Navigation,
  Star,
  Loader2,
  AlertCircle,
  Eye,
  RefreshCw,
  TrendingUp,
  CheckCircle2,
  XCircle,
  Clock,
  ChevronLeft,
  ChevronRight,
  X,
  Map as MapIcon,
  User,
  Car,
  PlayCircle,
  Ban,
  UserPlus,
  PhoneCall,
  FileSpreadsheet as ExcelIcon,
  ShieldCheck,
  ArrowUpRight,
  Copy,
  Check,
  Users,
} from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup, Polyline } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import { api } from '../services/api';
import { useAdminSocket } from '../hooks/useAdminSocket';
import { AdminMonitorDrawer } from '../components/AdminMonitorDrawer';
import { RideReplayModal } from '../components/RideReplayModal';
import { exportToExcel } from '../utils/excelExport';
import { ActiveSharedGroupsPanel } from '../components/ActiveSharedGroupsPanel';
import './Rides.css';

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const originIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-green.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const destIcon = new L.Icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-red.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

export interface Ride {
  id: string;
  passengerName: string;
  driverName: string;
  vehiclePlate: string;
  passengerPhone?: string;
  driverPhone?: string;
  originAddress: string;
  destinationAddress: string;
  originLat: number | null;
  originLng: number | null;
  destLat: number | null;
  destLng: number | null;
  amount: number;
  status: 'COMPLETED' | 'CANCELLED' | 'IN_PROGRESS' | 'SEARCHING' | 'ACCEPTED';
  createdAt: string;
  rating?: number | null;
  isShared?: boolean;
  seatsRequested?: number;
  sharedDiscountPercent?: number;
  sharedGroupId?: string | null;
}

interface KPIState {
  total: number;
  completed: number;
  cancelled: number;
  revenue: number;
}

const normalizeRideData = (raw: Record<string, any>): Ride => {
  const originLatVal = raw.originLat ?? raw.pickupLat ?? raw.startLat ?? raw.originLatitude ?? raw.fromLat;
  const originLngVal = raw.originLng ?? raw.pickupLng ?? raw.startLng ?? raw.originLongitude ?? raw.fromLng;
  const destLatVal = raw.destLat ?? raw.dropoffLat ?? raw.endLat ?? raw.destinationLat ?? raw.toLat;
  const destLngVal = raw.destLng ?? raw.dropoffLng ?? raw.endLng ?? raw.destinationLng ?? raw.toLng;

  return {
    id: String(raw.id || raw._id || Math.random()),
    passengerName: String(raw.passengerName || raw.passenger?.fullName || raw.passenger?.name || 'Passageiro'),
    driverName: String(raw.driverName || raw.driver?.fullName || raw.driver?.name || 'Não atribuído'),
    vehiclePlate: String(raw.vehiclePlate || raw.driver?.vehiclePlate || raw.driver?.plate || ''),
    passengerPhone: raw.passengerPhone || raw.passenger?.phone,
    driverPhone: raw.driverPhone || raw.driver?.phone,
    originAddress: String(raw.originAddress || raw.pickupAddress || raw.startAddress || 'Origem não informada'),
    destinationAddress: String(raw.destinationAddress || raw.dropoffAddress || raw.endAddress || 'Destino não informado'),
    originLat: originLatVal != null ? Number(originLatVal) : null,
    originLng: originLngVal != null ? Number(originLngVal) : null,
    destLat: destLatVal != null ? Number(destLatVal) : null,
    destLng: destLngVal != null ? Number(destLngVal) : null,
    amount: Number(raw.amount ?? raw.price ?? raw.priceXof ?? raw.totalPrice ?? 0),
    status: raw.status || 'SEARCHING',
    createdAt: raw.createdAt || raw.created_at || new Date().toISOString(),
    rating: raw.rating ?? raw.driverRating ?? null,
    isShared: Boolean(raw.isShared),
    seatsRequested: raw.seatsRequested != null ? Math.max(1, Number(raw.seatsRequested)) : 1,
    sharedDiscountPercent: raw.sharedDiscountPercent != null ? Number(raw.sharedDiscountPercent) : 0,
    sharedGroupId: raw.sharedGroupId || null,
  };
};

function getInitials(name: string): string {
  const parts = String(name || 'NB').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Rides() {
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedReplayRideId, setSelectedReplayRideId] = useState<string | null>(null);
  const [kpis, setKpis] = useState<KPIState>({ total: 0, completed: 0, cancelled: 0, revenue: 0 });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [selectedRideId, setSelectedRideId] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [routeModalRide, setRouteModalRide] = useState<Ride | null>(null);

  const [cancellingRideId, setCancellingRideId] = useState<string | null>(null);
  const [finishingRideId, setFinishingRideId] = useState<string | null>(null);
  const [assignModalRide, setAssignModalRide] = useState<Ride | null>(null);
  const [availableDrivers, setAvailableDrivers] = useState<any[]>([]);
  const [selectedDriverId, setSelectedDriverId] = useState<string>('');
  const [assigningDriver, setAssigningDriver] = useState(false);

  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchForm, setDispatchForm] = useState({
    passengerPhone: '',
    passengerName: '',
    originAddress: '',
    destinationAddress: '',
    vehicleType: 'TAXI',
    priceXof: '1000',
    driverId: '',
  });

  const loadApprovedDrivers = async () => {
    try {
      const res = await api.get('/admin/drivers', { params: { limit: 100 } });
      const list = Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [];
      setAvailableDrivers(list.filter((d: any) => d.status === 'APPROVED'));
    } catch (err) {
      console.error('Erro ao carregar motoristas:', err);
    }
  };

  const handleForceFinishRide = async (ride: Ride) => {
    if (
      !window.confirm(
        `Confirmar CONCLUSÃO FORÇADA da corrida de ${ride.passengerName} (${ride.amount} XOF)?\nIsso encerrará a viagem, calculará a comissão e liberará os aplicativos.`
      )
    )
      return;

    try {
      setFinishingRideId(ride.id);
      const res = await api.patch(`/admin/rides/${ride.id}/force-finish`, {
        reason: 'Concluída manualmente pela central de operações',
      });
      alert(res.data?.message || 'Corrida concluída com sucesso!');
      fetchRides();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao forçar conclusão da corrida.');
    } finally {
      setFinishingRideId(null);
    }
  };

  const handleOpenAssignModal = async (ride: Ride) => {
    setAssignModalRide(ride);
    setSelectedDriverId('');
    await loadApprovedDrivers();
  };

  const handleConfirmAssignDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalRide || !selectedDriverId) return;
    try {
      setAssigningDriver(true);
      const res = await api.patch(`/admin/rides/${assignModalRide.id}/assign-driver`, {
        driverId: selectedDriverId,
      });
      alert(res.data?.message || 'Motorista atribuído com sucesso!');
      setAssignModalRide(null);
      fetchRides();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao atribuir motorista.');
    } finally {
      setAssigningDriver(false);
    }
  };

  const handleOpenDispatchModal = async () => {
    setIsDispatchModalOpen(true);
    await loadApprovedDrivers();
  };

  const handleSubmitManualDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setDispatching(true);
      const res = await api.post('/admin/rides/manual-dispatch', {
        ...dispatchForm,
        priceXof: Number(dispatchForm.priceXof) || 1000,
        driverId: dispatchForm.driverId || undefined,
      });
      alert(res.data?.message || 'Corrida despachada com sucesso!');
      setIsDispatchModalOpen(false);
      setDispatchForm({
        passengerPhone: '',
        passengerName: '',
        originAddress: '',
        destinationAddress: '',
        vehicleType: 'TAXI',
        priceXof: '1000',
        driverId: '',
      });
      fetchRides();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Falha ao despachar corrida.');
    } finally {
      setDispatching(false);
    }
  };

  const handleForceCancelRide = async (ride: Ride) => {
    const reason = window.prompt(
      `Destravar e cancelar a corrida de ${ride.passengerName}?\nInforme o motivo (visível no log):`,
      'Corrida destravada pela central de operações'
    );
    if (reason === null) return;

    try {
      setCancellingRideId(ride.id);
      await api.patch(`/admin/rides/${ride.id}/force-cancel`, { reason });
      alert('Corrida destravada e cancelada com sucesso!');
      fetchRides();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Falha ao cancelar corrida.');
    } finally {
      setCancellingRideId(null);
    }
  };

  const adminToken = localStorage.getItem('@bai245:admin_token') || '';
  const { liveChats, liveCalls, sharedTrips } = useAdminSocket('admin_operator', adminToken);

  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(searchTerm), 450);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter]);

  const fetchRides = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const response = await api.get('/admin/rides', {
        params: {
          page,
          limit: 15,
          search: debouncedSearch,
          status: statusFilter,
        },
      });

      const responseData = response.data;
      let rawList: any[] = [];

      if (Array.isArray(responseData)) {
        rawList = responseData;
        setTotalPages(1);
      } else {
        rawList = responseData.data || responseData.rides || [];
        setTotalPages(responseData.meta?.totalPages || responseData.totalPages || 1);
        if (responseData.kpis) {
          setKpis(responseData.kpis);
        }
      }

      const normalized = rawList.map(normalizeRideData);
      setRides(normalized);

      if (!responseData.kpis) {
        const completed = normalized.filter((r) => r.status === 'COMPLETED').length;
        const cancelled = normalized.filter((r) => r.status === 'CANCELLED').length;
        const revenue = normalized.reduce((acc, r) => acc + (r.status === 'COMPLETED' ? r.amount : 0), 0);
        setKpis({
          total: normalized.length,
          completed,
          cancelled,
          revenue,
        });
      }
    } catch (err: unknown) {
      console.error('❌ [RIDES] Erro ao carregar corridas:', err);
      setError('Não foi possível carregar o histórico. Verifique se o servidor backend está online.');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, statusFilter]);

  useEffect(() => {
    fetchRides();
  }, [fetchRides]);

  const formatDate = (dateString: string) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return isNaN(date.getTime()) ? 'N/A' : date.toLocaleDateString('pt-BR');
  };

  const formatTime = (dateString: string) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    return isNaN(date.getTime())
      ? ''
      : date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  };

  const formatCurrency = (val: number = 0) => {
    return new Intl.NumberFormat('fr-GW', {
      style: 'currency',
      currency: 'XOF',
      maximumFractionDigits: 0,
    })
      .format(val)
      .replace('XOF', 'FCFA');
  };

  const handleCopyId = (id: string) => {
    navigator.clipboard?.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const getStatusBadge = (status: Ride['status']) => {
    switch (status) {
      case 'COMPLETED':
        return (
          <span className="status-pill-ent success">
            <CheckCircle2 size={12} /> Concluída
          </span>
        );
      case 'CANCELLED':
        return (
          <span className="status-pill-ent danger">
            <XCircle size={12} /> Cancelada
          </span>
        );
      case 'IN_PROGRESS':
        return (
          <span className="status-pill-ent info">
            <Clock size={12} /> Em Andamento
          </span>
        );
      case 'ACCEPTED':
        return (
          <span className="status-pill-ent info">
            <Car size={12} /> A Caminho
          </span>
        );
      case 'SEARCHING':
      default:
        return (
          <span className="status-pill-ent warning">
            <Loader2 size={12} className="animate-spin" /> Buscando
          </span>
        );
    }
  };

  const totalCount = kpis.total || rides.length;
  const completionRate = totalCount > 0 ? Math.round((kpis.completed / totalCount) * 100) : 0;
  const cancelRate = totalCount > 0 ? Math.round((kpis.cancelled / totalCount) * 100) : 0;
  const avgTicket = kpis.completed > 0 ? Math.round(kpis.revenue / kpis.completed) : 0;

  return (
    <div className="rides-container">
      <div className="rides-header">
        <div>
          <div className="rides-eyebrow">
            <ShieldCheck size={13} />
            <span>Auditoria & Operações em Tempo Real</span>
          </div>
          <h1 className="rides-title">Gestão & Auditoria de Corridas</h1>
          <p className="rides-subtitle">
            Monitoramento operacional, telemetria GPS, despacho manual e governança financeira
          </p>
        </div>

        <div className="rides-header-actions">
          <button type="button" className="btn-dispatch-primary" onClick={handleOpenDispatchModal}>
            <PhoneCall size={15} />
            <span>Despacho Manual</span>
          </button>

          <button
            type="button"
            className="btn-excel-enterprise"
            onClick={() => {
              if (rides.length === 0) return alert('Nenhuma corrida carregada para exportar.');
              exportToExcel({
                fileName: `nobai245-corridas-${new Date().toISOString().slice(0, 10)}.xlsx`,
                sheetName: 'Corridas',
                columns: [
                  { header: 'ID Corrida', key: (r: any) => r.id || '' },
                  { header: 'Passageiro', key: (r: any) => r.passengerName || '' },
                  { header: 'Tel. Passageiro', key: (r: any) => r.passengerPhone || '' },
                  { header: 'Motorista', key: (r: any) => r.driverName || '' },
                  { header: 'Placa', key: (r: any) => r.vehiclePlate || '' },
                  { header: 'Origem', key: (r: any) => r.originAddress || '' },
                  { header: 'Destino', key: (r: any) => r.destinationAddress || '' },
                  { header: 'Valor (XOF)', key: (r: any) => Math.round(Number(r.amount || 0)) },
                  { header: 'Status', key: (r: any) => r.status || '' },
                  {
                    header: 'Data/Hora',
                    key: (r: any) => (r.createdAt ? new Date(r.createdAt).toLocaleString('pt-BR') : ''),
                  },
                ],
                rows: rides,
              });
            }}
          >
            <ExcelIcon size={15} color="#059669" />
            <span>Exportar Excel</span>
          </button>

          <button
            type="button"
            className="btn-refresh-enterprise"
            onClick={fetchRides}
            disabled={loading}
            title="Recarregar Dados"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            <span>{loading ? 'Atualizando...' : 'Atualizar'}</span>
          </button>
        </div>
      </div>

      <div className="kpi-grid-enterprise">
        <div className="kpi-card-ent">
          <div className="kpi-top-row">
            <span className="kpi-lbl-ent">Total de Corridas</span>
            <div className="kpi-icon-box" style={{ background: '#f1f5f9', color: '#475569' }}>
              <Clock size={17} />
            </div>
          </div>
          <span className="kpi-val-ent">{totalCount.toLocaleString('pt-BR')}</span>
          <div className="kpi-meta-row">
            <span className="kpi-pill slate">
              Página {page} de {totalPages}
            </span>
          </div>
        </div>

        <div className="kpi-card-ent emerald">
          <div className="kpi-top-row">
            <span className="kpi-lbl-ent">Concluídas</span>
            <div className="kpi-icon-box" style={{ background: '#ecfdf5', color: '#059669' }}>
              <CheckCircle2 size={17} />
            </div>
          </div>
          <span className="kpi-val-ent">{kpis.completed.toLocaleString('pt-BR')}</span>
          <div className="kpi-meta-row">
            <span className="kpi-pill green">
              <ArrowUpRight size={12} /> {completionRate}% taxa de sucesso
            </span>
          </div>
        </div>

        <div className="kpi-card-ent rose">
          <div className="kpi-top-row">
            <span className="kpi-lbl-ent">Canceladas</span>
            <div className="kpi-icon-box" style={{ background: '#fff1f2', color: '#e11d48' }}>
              <XCircle size={17} />
            </div>
          </div>
          <span className="kpi-val-ent">{kpis.cancelled.toLocaleString('pt-BR')}</span>
          <div className="kpi-meta-row">
            <span className="kpi-pill red">{cancelRate}% do volume</span>
          </div>
        </div>

        <div className="kpi-card-ent indigo">
          <div className="kpi-top-row">
            <span className="kpi-lbl-ent">Volume Transacionado</span>
            <div className="kpi-icon-box" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
              <TrendingUp size={17} />
            </div>
          </div>
          <span className="kpi-val-ent">{formatCurrency(kpis.revenue)}</span>
          <div className="kpi-meta-row">
            <span className="kpi-pill blue">Ticket médio: {formatCurrency(avgTicket)}</span>
          </div>
        </div>
      </div>

      <div className="command-bar-ent">
        <div className="search-box-ent">
          <Search size={16} className="search-icon-left" />
          <input
            type="text"
            placeholder="Buscar por passageiro, motorista, placa ou ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button type="button" className="btn-clear-ent" onClick={() => setSearchTerm('')}>
              <X size={12} />
            </button>
          )}
        </div>

        <div className="tabs-segmented-ent">
          {[
            { id: 'ALL', label: 'Todas' },
            { id: 'COMPLETED', label: 'Concluídas' },
            { id: 'IN_PROGRESS', label: 'Em Andamento' },
            { id: 'CANCELLED', label: 'Canceladas' },
            { id: 'SEARCHING', label: 'Buscando' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`tab-btn-ent ${statusFilter === tab.id ? 'active' : ''}`}
              onClick={() => setStatusFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <ActiveSharedGroupsPanel />

      <div className="table-card-ent">
        {loading && rides.length === 0 ? (
          <div className="loading-state">
            <Loader2 className="animate-spin" size={28} color="#059669" />
            <span>Carregando histórico operacional...</span>
          </div>
        ) : error ? (
          <div className="empty-state">
            <AlertCircle size={32} color="#e11d48" />
            <p style={{ color: '#be123c', fontWeight: 600 }}>{error}</p>
            <button type="button" className="btn-refresh-enterprise" onClick={fetchRides}>
              Tentar Novamente
            </button>
          </div>
        ) : (
          <>
            <div className="table-scroll-ent">
              <table className="data-table-ent">
                <thead>
                  <tr>
                    <th>Data / ID</th>
                    <th>Passageiro</th>
                    <th>Motorista & Veículo</th>
                    <th>Trajeto</th>
                    <th>Valor</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {rides.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="empty-state">
                        Nenhuma corrida encontrada para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    rides.map((ride) => {
                      const hasLiveActivity =
                        liveChats.some((c) => c.rideId === ride.id) ||
                        liveCalls.some((c) => c.rideId === ride.id);
                      const isUnassigned = ride.driverName === 'Não atribuído';

                      return (
                        <tr key={ride.id} className={selectedRideId === ride.id ? 'row-selected' : ''}>
                          <td>
                            <div style={{ fontWeight: 700, color: '#0f172a' }}>{formatDate(ride.createdAt)}</div>
                            <div style={{ fontSize: 11.5, color: '#64748b' }}>{formatTime(ride.createdAt)}</div>
                            <button
                              type="button"
                              className="id-chip-btn"
                              onClick={() => handleCopyId(ride.id)}
                              title={`Copiar ID completo: ${ride.id}`}
                            >
                              <span>#{ride.id.slice(0, 8)}</span>
                              {copiedId === ride.id ? <Check size={10} color="#059669" /> : <Copy size={10} />}
                            </button>
                          </td>

                          <td>
                            <div className="person-cell-ent">
                              <div className="avatar-circle-ent avatar-passenger">
                                {getInitials(ride.passengerName)}
                              </div>
                              <div>
                                <div style={{ fontWeight: 700, color: '#0f172a' }}>{ride.passengerName}</div>
                                {ride.isShared && (
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      marginTop: 2,
                                      marginBottom: 2,
                                      padding: '1px 7px',
                                      borderRadius: 999,
                                      background: '#ede9fe',
                                      color: '#5b21b6',
                                      fontSize: 10.5,
                                      fontWeight: 700,
                                    }}
                                  >
                                    <Users size={10} />
                                    Partilhada • {ride.seatsRequested || 1}l
                                  </span>
                                )}
                                {ride.passengerPhone && (
                                  <div style={{ fontSize: 11.5, color: '#64748b' }}>{ride.passengerPhone}</div>
                                )}
                                {ride.rating != null && (
                                  <span className="rating-pill-ent">
                                    <Star size={10} fill="#f59e0b" color="#f59e0b" />
                                    {ride.rating.toFixed(1)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          <td>
                            <div className="person-cell-ent">
                              <div
                                className={`avatar-circle-ent ${
                                  isUnassigned ? 'avatar-unassigned' : 'avatar-driver'
                                }`}
                              >
                                {isUnassigned ? '?' : getInitials(ride.driverName)}
                              </div>
                              <div>
                                <div
                                  style={{
                                    fontWeight: 700,
                                    color: isUnassigned ? '#b45309' : '#0f172a',
                                  }}
                                >
                                  {ride.driverName}
                                </div>
                                {ride.vehiclePlate ? (
                                  <span className="plate-badge-ent">{ride.vehiclePlate}</span>
                                ) : (
                                  <span style={{ fontSize: 11, color: '#94a3b8' }}>Sem veículo</span>
                                )}
                              </div>
                            </div>
                          </td>

                          <td>
                            <div
                              className="route-timeline-ent"
                              title="Clique para visualizar o trajeto no mapa"
                              onClick={() => setRouteModalRide(ride)}
                            >
                              <div className="route-step-ent">
                                <MapPin size={14} color="#10b981" style={{ flexShrink: 0 }} />
                                <span className="route-truncate">{ride.originAddress}</span>
                              </div>
                              <div className="route-step-ent">
                                <Navigation size={14} color="#ef4444" style={{ flexShrink: 0 }} />
                                <span className="route-truncate">{ride.destinationAddress}</span>
                              </div>
                            </div>
                          </td>

                          <td>
                            <span className="amount-val-ent">{formatCurrency(ride.amount)}</span>
                          </td>

                          <td>{getStatusBadge(ride.status)}</td>

                          <td>
                            <div className="actions-toolbar-ent">
                              <button
                                type="button"
                                className="icon-btn-ent"
                                title="Reproduzir Replay Animado (GPS)"
                                onClick={() => setSelectedReplayRideId(ride.id)}
                              >
                                <PlayCircle size={15} color="#2563eb" />
                              </button>

                              <button
                                type="button"
                                className="icon-btn-ent"
                                title="Ver Mapa do Trajeto"
                                onClick={() => setRouteModalRide(ride)}
                              >
                                <MapIcon size={15} color="#475569" />
                              </button>

                              {!['COMPLETED', 'FINISHED', 'CANCELLED'].includes(
                                String(ride.status).toUpperCase()
                              ) && (
                                <>
                                  <button
                                    type="button"
                                    className="icon-btn-ent"
                                    title="Atribuir ou Trocar Motorista"
                                    onClick={() => handleOpenAssignModal(ride)}
                                    style={{ color: '#1d4ed8', borderColor: '#bfdbfe', background: '#eff6ff' }}
                                  >
                                    <UserPlus size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn-ent"
                                    title="Forçar Conclusão (Motorista sem sinal)"
                                    disabled={finishingRideId === ride.id}
                                    onClick={() => handleForceFinishRide(ride)}
                                    style={{ color: '#047857', borderColor: '#a7f3d0', background: '#ecfdf5' }}
                                  >
                                    <CheckCircle2 size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn-ent"
                                    title="Destravar / Forçar Cancelamento"
                                    disabled={cancellingRideId === ride.id}
                                    onClick={() => handleForceCancelRide(ride)}
                                    style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2' }}
                                  >
                                    <Ban size={14} />
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                className={`btn-audit-ent ${hasLiveActivity ? 'live-pulse' : ''}`}
                                onClick={() => {
                                  setSelectedRideId(ride.id);
                                  setIsDrawerOpen(true);
                                }}
                              >
                                <Eye size={13} />
                                <span>Auditar</span>
                                {hasLiveActivity && <span className="live-dot-ent" />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="pagination-bar-ent">
                <span>
                  Exibindo página <strong>{page}</strong> de <strong>{totalPages}</strong>
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    disabled={page === 1 || loading}
                    onClick={() => setPage((p) => p - 1)}
                    className="page-btn-ent"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    disabled={page === totalPages || loading}
                    onClick={() => setPage((p) => p + 1)}
                    className="page-btn-ent"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {selectedReplayRideId && (
        <RideReplayModal rideId={selectedReplayRideId} onClose={() => setSelectedReplayRideId(null)} />
      )}

      {routeModalRide && (
        <div className="ent-modal-backdrop" onClick={() => setRouteModalRide(null)}>
          <div className="ent-modal-card wide" onClick={(e) => e.stopPropagation()}>
            <div className="ent-modal-head">
              <div>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Reprodução do Trajeto</h2>
                <span style={{ fontSize: 12, color: '#64748b', fontFamily: 'monospace' }}>
                  ID: {routeModalRide.id}
                </span>
              </div>
              <button type="button" className="icon-btn-ent" onClick={() => setRouteModalRide(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="ent-modal-body">
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 10,
                  marginBottom: 14,
                  padding: 12,
                  borderRadius: 12,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  fontSize: 13,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <User size={15} color="#2563eb" />
                  <span>
                    <strong>Passageiro:</strong> {routeModalRide.passengerName}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Car size={15} color="#059669" />
                  <span>
                    <strong>Motorista:</strong> {routeModalRide.driverName}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <TrendingUp size={15} color="#7c3aed" />
                  <span>
                    <strong>Valor:</strong> {formatCurrency(routeModalRide.amount)}
                  </span>
                </div>
              </div>

              <div className="map-view-wrapper">
                {routeModalRide.originLat && routeModalRide.originLng ? (
                  <MapContainer
                    center={[routeModalRide.originLat, routeModalRide.originLng]}
                    zoom={13}
                    style={{ height: '100%', width: '100%' }}
                  >
                    <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                    <Marker position={[routeModalRide.originLat, routeModalRide.originLng]} icon={originIcon}>
                      <Popup>
                        <strong>Origem:</strong>
                        <br />
                        {routeModalRide.originAddress}
                      </Popup>
                    </Marker>

                    {routeModalRide.destLat && routeModalRide.destLng && (
                      <>
                        <Marker position={[routeModalRide.destLat, routeModalRide.destLng]} icon={destIcon}>
                          <Popup>
                            <strong>Destino:</strong>
                            <br />
                            {routeModalRide.destinationAddress}
                          </Popup>
                        </Marker>
                        <Polyline
                          positions={[
                            [routeModalRide.originLat, routeModalRide.originLng],
                            [routeModalRide.destLat, routeModalRide.destLng],
                          ]}
                          color="#059669"
                          weight={4}
                          dashArray="8, 8"
                        />
                      </>
                    )}
                  </MapContainer>
                ) : (
                  <div className="map-fallback">
                    <AlertCircle size={32} color="#f59e0b" />
                    <p>Coordenadas geográficas indisponíveis para plotagem automática nesta corrida.</p>
                    <div style={{ fontSize: 13, textAlign: 'left' }}>
                      <p>
                        <strong>Origem:</strong> {routeModalRide.originAddress}
                      </p>
                      <p>
                        <strong>Destino:</strong> {routeModalRide.destinationAddress}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <AdminMonitorDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        selectedRideId={selectedRideId}
        chats={liveChats}
        calls={liveCalls}
        sharedTrips={sharedTrips}
      />

      {assignModalRide && (
        <div className="ent-modal-backdrop" onClick={() => setAssignModalRide(null)}>
          <div className="ent-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="ent-modal-head">
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Atribuir / Trocar Motorista</h3>
              <button type="button" className="icon-btn-ent" onClick={() => setAssignModalRide(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="ent-modal-body">
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  fontSize: 13,
                  marginBottom: 14,
                }}
              >
                <div>
                  <strong>Passageiro:</strong> {assignModalRide.passengerName}
                </div>
                <div style={{ color: '#475569', marginTop: 4 }}>
                  {assignModalRide.originAddress} → {assignModalRide.destinationAddress}
                </div>
              </div>
              <form onSubmit={handleConfirmAssignDriver} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <label className="ent-label">Selecionar Motorista Aprovado</label>
                  <select
                    required
                    value={selectedDriverId}
                    onChange={(e) => setSelectedDriverId(e.target.value)}
                    className="ent-select"
                  >
                    <option value="">Escolha um motorista...</option>
                    {availableDrivers.map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName} • {d.vehiclePlate} ({d.vehicleType}) {d.isOnline ? '• Online' : '• Offline'}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={assigningDriver}
                  className="btn-dispatch-primary"
                  style={{ justifyContent: 'center', marginTop: 4 }}
                >
                  {assigningDriver ? 'Atribuindo...' : 'Confirmar Atribuição'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {isDispatchModalOpen && (
        <div className="ent-modal-backdrop" onClick={() => setIsDispatchModalOpen(false)}>
          <div className="ent-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="ent-modal-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <PhoneCall size={18} color="#059669" />
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Despacho Manual (Call-Center)</h3>
              </div>
              <button type="button" className="icon-btn-ent" onClick={() => setIsDispatchModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="ent-modal-body">
              <form onSubmit={handleSubmitManualDispatch} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="ent-label">Telefone do Passageiro</label>
                    <input
                      type="text"
                      required
                      placeholder="+245 95..."
                      value={dispatchForm.passengerPhone}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, passengerPhone: e.target.value })}
                      className="ent-input"
                    />
                  </div>
                  <div>
                    <label className="ent-label">Nome do Passageiro</label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: Mamadu Baldé"
                      value={dispatchForm.passengerName}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, passengerName: e.target.value })}
                      className="ent-input"
                    />
                  </div>
                </div>

                <div>
                  <label className="ent-label">Ponto de Partida (Origem)</label>
                  <input
                    type="text"
                    required
                    placeholder="Bairro ou ponto de referência"
                    value={dispatchForm.originAddress}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, originAddress: e.target.value })}
                    className="ent-input"
                  />
                </div>

                <div>
                  <label className="ent-label">Destino</label>
                  <input
                    type="text"
                    required
                    placeholder="Destino final da viagem"
                    value={dispatchForm.destinationAddress}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, destinationAddress: e.target.value })}
                    className="ent-input"
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="ent-label">Categoria</label>
                    <select
                      value={dispatchForm.vehicleType}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, vehicleType: e.target.value })}
                      className="ent-select"
                    >
                      <option value="TAXI">TAXI</option>
                      <option value="PARTICULAR">PARTICULAR</option>
                      <option value="MOTO">MOTO</option>
                    </select>
                  </div>
                  <div>
                    <label className="ent-label">Valor Combinado (XOF)</label>
                    <input
                      type="number"
                      min="300"
                      required
                      placeholder="1000"
                      value={dispatchForm.priceXof}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, priceXof: e.target.value })}
                      className="ent-input"
                      style={{ fontWeight: 700 }}
                    />
                  </div>
                </div>

                <div>
                  <label className="ent-label">Atribuir Motorista (Opcional)</label>
                  <select
                    value={dispatchForm.driverId}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, driverId: e.target.value })}
                    className="ent-select"
                  >
                    <option value="">Enviar para fila aberta de motoristas...</option>
                    {availableDrivers.map((d: any) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName} • {d.vehiclePlate} ({d.vehicleType}) {d.isOnline ? '• Online' : '• Offline'}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={dispatching}
                  className="btn-dispatch-primary"
                  style={{ justifyContent: 'center', marginTop: 4 }}
                >
                  {dispatching ? 'Criando Corrida...' : 'Criar & Despachar Corrida'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Rides;