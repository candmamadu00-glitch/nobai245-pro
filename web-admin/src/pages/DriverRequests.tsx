import React, { useEffect, useState, useCallback } from 'react';
import {
  Eye,
  Check,
  X,
  Search,
  Loader2,
  UserCheck,
  RefreshCw,
  FileCheck2,
  Car,
  Phone,
  Calendar,
  ShieldAlert,
  ZoomIn,
  FileText,
  Clock,
} from 'lucide-react';
import { api, API_URL } from '../services/api';
import { DocumentLightboxModal } from '../components/DocumentLightboxModal';

interface DriverChangeRequestItem {
  id: string;
  driverId: string;
  newFullName?: string | null;
  newVehiclePlate?: string | null;
  newVehicleBrand?: string | null;
  newVehicleColor?: string | null;
  newDocumentNumber?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  driver?: {
    fullName: string;
    phone: string;
    vehiclePlate: string;
    vehicleBrand?: string | null;
    vehicleColor?: string | null;
    documentNumber?: string | null;
  };
}

interface DriverRequest {
  id: string;
  fullName: string;
  phone: string;
  vehicleType: string;
  vehicleBrand?: string;
  vehicleColor?: string;
  vehicleSeats?: number | null;
  vehiclePlate: string;
  documentType?: string;
  documentNumber?: string;
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  profilePicture?: string;
  licenseFrontPicture?: string;
  licenseBackPicture?: string;
}

const glassCard: React.CSSProperties = {
  background: 'rgba(15, 23, 42, 0.62)',
  backdropFilter: 'blur(20px)',
  WebkitBackdropFilter: 'blur(20px)',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  boxShadow: '0 10px 34px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
  borderRadius: 18,
};

const statCard: React.CSSProperties = {
  background: 'rgba(30, 41, 59, 0.48)',
  backdropFilter: 'blur(14px)',
  WebkitBackdropFilter: 'blur(14px)',
  border: '1px solid rgba(255, 255, 255, 0.10)',
  borderRadius: 14,
  padding: '15px 18px',
};

export function DriverRequests() {
  const [activeTab, setActiveTab] = useState<'new' | 'updates'>('new');
  const [requests, setRequests] = useState<DriverRequest[]>([]);
  const [changeRequests, setChangeRequests] = useState<DriverChangeRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDriver, setSelectedDriver] = useState<DriverRequest | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // TRATAMENTO BLINDADO DE IMAGENS
  const formatImageUrl = (path?: string) => {
    if (!path) return undefined;

    const serverBase = API_URL.replace(/\/api\/?$/, '');

    if (path.includes('/uploads/')) {
      const filename = path.split('/uploads/')[1];
      return `${serverBase}/uploads/${filename}`;
    }

    if (path.startsWith('http://') || path.startsWith('https://')) {
      return path;
    }

    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${serverBase}${cleanPath}`;
  };

  const fetchRequests = useCallback(async () => {
    try {
      setLoading(true);
      const [newDriversRes, changeReqRes] = await Promise.all([
        api.get<DriverRequest[]>('/admin/drivers', {
          params: { status: 'PENDING_APPROVAL' },
        }),
        api
          .get<DriverChangeRequestItem[]>('/admin/driver-requests')
          .catch(() => ({ data: [] as DriverChangeRequestItem[] })),
      ]);
      setRequests(Array.isArray(newDriversRes.data) ? newDriversRes.data : []);
      const pendingChanges = Array.isArray(changeReqRes.data) ? changeReqRes.data : [];
      setChangeRequests(pendingChanges);
      if ((newDriversRes.data?.length || 0) === 0 && pendingChanges.length > 0) {
        setActiveTab('updates');
      }
    } catch (error) {
      console.error('Erro ao buscar solicitações de motoristas:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isModalOpen) {
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const handleApprove = async (driverId: string) => {
    if (!window.confirm('Confirmar aprovação do cadastro deste motorista?')) return;

    try {
      setActionLoading(driverId);
      await api.patch(`/admin/drivers/${driverId}/status`, { status: 'APPROVED' });
      setIsModalOpen(false);
      await fetchRequests();
    } catch (error) {
      console.error('Erro ao aprovar motorista:', error);
      alert('Erro ao processar aprovação do motorista.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = async (driverId: string) => {
    if (!window.confirm('Tem certeza que deseja REJEITAR o cadastro deste motorista?')) return;

    try {
      setActionLoading(driverId);
      await api.patch(`/admin/drivers/${driverId}/status`, { status: 'REJECTED' });
      setIsModalOpen(false);
      await fetchRequests();
    } catch (error) {
      console.error('Erro ao rejeitar motorista:', error);
      alert('Erro ao rejeitar motorista.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleReviewChangeRequest = async (requestId: string, action: 'APPROVE' | 'REJECT') => {
    const confirmMsg =
      action === 'APPROVE'
        ? 'Confirmar aprovação e aplicar os novos dados no cadastro deste motorista?'
        : 'Tem certeza que deseja REJEITAR esta solicitação de alteração?';
    if (!window.confirm(confirmMsg)) return;

    try {
      setActionLoading(requestId);
      await api.put(`/admin/driver-requests/${requestId}/review`, { action });
      await fetchRequests();
    } catch (error: any) {
      console.error('Erro ao revisar alteração de motorista:', error);
      alert(error?.response?.data?.error || 'Erro ao processar solicitação de alteração.');
    } finally {
      setActionLoading(null);
    }
  };

  const filteredChangeRequests = changeRequests.filter((item) => {
    const term = searchTerm.toLowerCase();
    return (
      (item.driver?.fullName || '').toLowerCase().includes(term) ||
      (item.driver?.phone || '').toLowerCase().includes(term) ||
      (item.driver?.vehiclePlate || '').toLowerCase().includes(term) ||
      (item.newFullName || '').toLowerCase().includes(term) ||
      (item.newVehiclePlate || '').toLowerCase().includes(term)
    );
  });

  const filteredRequests = requests.filter((driver) => {
    const term = searchTerm.toLowerCase();
    return (
      driver.fullName.toLowerCase().includes(term) ||
      driver.phone.toLowerCase().includes(term) ||
      driver.vehiclePlate.toLowerCase().includes(term)
    );
  });

  const totalQueue = requests.length + changeRequests.length;

  return (
    <div
      style={{
        padding: '24px',
        color: '#F8FAFC',
        minHeight: '100vh',
        background:
          'radial-gradient(circle at 12% 10%, rgba(16, 185, 129, 0.12), transparent 36%), radial-gradient(circle at 88% 18%, rgba(250, 204, 21, 0.10), transparent 38%), linear-gradient(145deg, #070D19 0%, #0F172A 55%, #09111E 100%)',
      }}
    >
      {/* CABEÇALHO PRINCIPAL */}
      <div
        style={{
          ...glassCard,
          padding: '20px 24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 20,
          flexWrap: 'wrap',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 46,
              height: 46,
              borderRadius: 13,
              background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.22), rgba(5, 150, 105, 0.12))',
              border: '1px solid rgba(52, 211, 153, 0.35)',
              color: '#34D399',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <UserCheck size={23} />
          </div>
          <div>
            <h1 style={{ fontSize: 21, fontWeight: 800, margin: 0, color: '#F8FAFC' }}>
              Solicitações de Motoristas
            </h1>
            <p style={{ color: '#94A3B8', margin: '4px 0 0', fontSize: 13 }}>
              Análise de novos cadastros, validação documental e pedidos de alteração de dados / veículo em Bissau.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchRequests}
          disabled={loading}
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            backdropFilter: 'blur(12px)',
            color: '#F8FAFC',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: 12,
            padding: '10px 16px',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontWeight: 700,
            fontSize: 13.5,
          }}
        >
          <RefreshCw size={15} /> Atualizar
        </button>
      </div>

      {/* BANNER DE PENDÊNCIAS ATIVAS */}
      {totalQueue > 0 && (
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
            <ShieldAlert size={22} color="#FBBF24" />
            <div>
              <strong style={{ color: '#FDE047', fontSize: 14.5 }}>
                {totalQueue} {totalQueue === 1 ? 'solicitação aguardando revisão' : 'solicitações aguardando revisão'}
              </strong>
              <div style={{ color: '#CBD5E1', fontSize: 12.5 }}>
                Motoristas pendentes não recebem corridas até que a documentação e os dados do veículo sejam aprovados.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CARDS DE MÉTRICAS */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
          marginBottom: 20,
        }}
      >
        <div style={statCard}>
          <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>
            Novos Cadastros Pendentes
          </span>
          <strong
            style={{
              display: 'block',
              fontSize: 22,
              fontWeight: 900,
              color: requests.length > 0 ? '#FBBF24' : '#4ADE80',
              marginTop: 5,
            }}
          >
            {requests.length}
          </strong>
        </div>

        <div style={statCard}>
          <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>
            Alterações de Dados / Veículo
          </span>
          <strong
            style={{
              display: 'block',
              fontSize: 22,
              fontWeight: 900,
              color: changeRequests.length > 0 ? '#38BDF8' : '#E2E8F0',
              marginTop: 5,
            }}
          >
            {changeRequests.length}
          </strong>
        </div>

        <div style={statCard}>
          <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 700, textTransform: 'uppercase' }}>
            Total na Fila de Análise
          </span>
          <strong style={{ display: 'block', fontSize: 22, fontWeight: 900, color: '#FACC15', marginTop: 5 }}>
            {totalQueue}
          </strong>
        </div>
      </div>

      {/* ABAS DE NAVEGAÇÃO */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setActiveTab('new')}
          style={{
            padding: '10px 18px',
            borderRadius: 12,
            border: activeTab === 'new' ? '1px solid #FACC15' : '1px solid rgba(255, 255, 255, 0.12)',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: 13.5,
            backdropFilter: 'blur(12px)',
            background: activeTab === 'new' ? '#FACC15' : 'rgba(30, 41, 59, 0.52)',
            color: activeTab === 'new' ? '#0F172A' : '#E2E8F0',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            transition: 'all 0.2s ease',
          }}
        >
          <span>Novos Cadastros</span>
          <span
            style={{
              backgroundColor: activeTab === 'new' ? '#0F172A' : 'rgba(255, 255, 255, 0.12)',
              color: activeTab === 'new' ? '#FACC15' : '#F8FAFC',
              borderRadius: 999,
              padding: '2px 9px',
              fontSize: 12,
              fontWeight: 800,
            }}
          >
            {requests.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('updates')}
          style={{
            padding: '10px 18px',
            borderRadius: 12,
            border: activeTab === 'updates' ? '1px solid #FACC15' : '1px solid rgba(255, 255, 255, 0.12)',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: 13.5,
            backdropFilter: 'blur(12px)',
            background: activeTab === 'updates' ? '#FACC15' : 'rgba(30, 41, 59, 0.52)',
            color: activeTab === 'updates' ? '#0F172A' : '#E2E8F0',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            transition: 'all 0.2s ease',
          }}
        >
          <span>Alterações de Dados / Veículo</span>
          <span
            style={{
              backgroundColor:
                activeTab === 'updates'
                  ? '#0F172A'
                  : changeRequests.length > 0
                  ? 'rgba(245, 158, 11, 0.25)'
                  : 'rgba(255, 255, 255, 0.12)',
              color: activeTab === 'updates' ? '#FACC15' : changeRequests.length > 0 ? '#FDE047' : '#F8FAFC',
              borderRadius: 999,
              padding: '2px 9px',
              fontSize: 12,
              fontWeight: 800,
            }}
          >
            {changeRequests.length}
          </span>
        </button>
      </div>

      {/* CONTAINER PRINCIPAL DA TABELA */}
      <div style={{ ...glassCard, padding: 20 }}>
        {/* BARRA DE BUSCA E CONTADOR */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 18,
            paddingBottom: 16,
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div style={{ position: 'relative', width: 360, maxWidth: '100%' }}>
            <Search
              size={16}
              style={{
                position: 'absolute',
                left: 14,
                top: '50%',
                transform: 'translateY(-50%)',
                color: '#94A3B8',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              placeholder="Buscar por nome, telefone ou placa..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px 14px 10px 38px',
                borderRadius: 11,
                border: '1px solid rgba(148, 163, 184, 0.24)',
                background: 'rgba(9, 14, 28, 0.85)',
                color: '#F8FAFC',
                fontSize: 13.5,
                outline: 'none',
              }}
            />
          </div>

          <span
            style={{
              padding: '6px 13px',
              borderRadius: 99,
              background: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(52, 211, 153, 0.3)',
              color: '#6EE7B7',
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            {activeTab === 'new'
              ? `${filteredRequests.length} novo(s) cadastro(s) pendente(s)`
              : `${filteredChangeRequests.length} alteração(ões) de dados pendente(s)`}
          </span>
        </div>

        {loading ? (
          <div
            style={{
              padding: '44px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              color: '#94A3B8',
              fontSize: 14,
            }}
          >
            <Loader2 className="animate-spin" size={20} color="#34D399" />
            <span>Carregando solicitações pendentes...</span>
          </div>
        ) : activeTab === 'updates' ? (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid rgba(255, 255, 255, 0.12)',
                    background: 'rgba(9, 14, 28, 0.65)',
                    color: '#94A3B8',
                    fontSize: 11.5,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                  }}
                >
                  <th style={{ padding: '13px 16px' }}>Motorista</th>
                  <th style={{ padding: '13px 16px' }}>Alterações Solicitadas (Atual → Novo)</th>
                  <th style={{ padding: '13px 16px' }}>Data do Pedido</th>
                  <th style={{ padding: '13px 16px' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredChangeRequests.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ padding: '44px 20px', textAlign: 'center' }}>
                      <div
                        style={{
                          display: 'inline-flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 8,
                          color: '#94A3B8',
                        }}
                      >
                        <FileCheck2 size={32} color="#475569" />
                        <strong style={{ color: '#CBD5E1', fontSize: 14.5 }}>
                          Nenhuma solicitação de alteração de dados pendente no momento.
                        </strong>
                        <span style={{ fontSize: 12.5 }}>
                          Quando um motorista solicitar troca de placa, veículo ou documento, o pedido aparecerá aqui.
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredChangeRequests.map((item) => {
                    const isProcessing = actionLoading === item.id;
                    const currentDriver = item.driver;
                    const diffs: Array<{ label: string; oldVal: string; newVal: string }> = [];

                    if (item.newFullName && item.newFullName !== (currentDriver?.fullName || '')) {
                      diffs.push({ label: 'Nome', oldVal: currentDriver?.fullName || '—', newVal: item.newFullName });
                    }
                    if (item.newVehiclePlate && item.newVehiclePlate !== (currentDriver?.vehiclePlate || '')) {
                      diffs.push({
                        label: 'Placa',
                        oldVal: currentDriver?.vehiclePlate || '—',
                        newVal: item.newVehiclePlate,
                      });
                    }
                    if (item.newVehicleBrand && item.newVehicleBrand !== (currentDriver?.vehicleBrand || '')) {
                      diffs.push({
                        label: 'Marca/Modelo',
                        oldVal: currentDriver?.vehicleBrand || '—',
                        newVal: item.newVehicleBrand,
                      });
                    }
                    if (item.newVehicleColor && item.newVehicleColor !== (currentDriver?.vehicleColor || '')) {
                      diffs.push({
                        label: 'Cor',
                        oldVal: currentDriver?.vehicleColor || '—',
                        newVal: item.newVehicleColor,
                      });
                    }
                    if (item.newDocumentNumber && item.newDocumentNumber !== (currentDriver?.documentNumber || '')) {
                      diffs.push({
                        label: 'Nº Documento',
                        oldVal: currentDriver?.documentNumber || '—',
                        newVal: item.newDocumentNumber,
                      });
                    }

                    return (
                      <tr key={item.id} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.07)', fontSize: 13.5 }}>
                        <td style={{ padding: '14px 16px' }}>
                          <strong style={{ color: '#F8FAFC', fontSize: 14.5 }}>
                            {currentDriver?.fullName || 'Motorista'}
                          </strong>
                          <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 3 }}>
                            {currentDriver?.phone || ''}
                          </div>
                          <div style={{ fontSize: 12, color: '#94A3B8', marginTop: 2 }}>
                            Placa atual: <span style={{ color: '#E2E8F0', fontWeight: 700 }}>{currentDriver?.vehiclePlate || '—'}</span>
                          </div>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          {diffs.length === 0 ? (
                            <span style={{ color: '#64748B' }}>Sem campos divergentes</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              {diffs.map((d) => (
                                <div key={d.label} style={{ fontSize: 13 }}>
                                  <strong style={{ color: '#CBD5E1' }}>{d.label}:</strong>{' '}
                                  <span style={{ color: '#94A3B8', textDecoration: 'line-through' }}>{d.oldVal}</span>{' '}
                                  → <span style={{ color: '#4ADE80', fontWeight: 700 }}>{d.newVal}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '14px 16px', color: '#CBD5E1', fontSize: 12.5 }}>
                          {new Date(item.createdAt).toLocaleString('pt-BR')}
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => handleReviewChangeRequest(item.id, 'APPROVE')}
                              style={{
                                background: '#10B981',
                                border: 'none',
                                color: '#052E16',
                                borderRadius: 9,
                                padding: '8px 13px',
                                cursor: 'pointer',
                                fontWeight: 800,
                                fontSize: 12.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <Check size={15} /> Aprovar Alteração
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => handleReviewChangeRequest(item.id, 'REJECT')}
                              style={{
                                background: 'rgba(239, 68, 68, 0.16)',
                                border: '1px solid rgba(248, 113, 113, 0.35)',
                                color: '#F87171',
                                borderRadius: 9,
                                padding: '8px 12px',
                                cursor: 'pointer',
                                fontWeight: 700,
                                fontSize: 12.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <X size={15} /> Rejeitar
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
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid rgba(255, 255, 255, 0.12)',
                    background: 'rgba(9, 14, 28, 0.65)',
                    color: '#94A3B8',
                    fontSize: 11.5,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                  }}
                >
                  <th style={{ padding: '13px 16px' }}>Motorista</th>
                  <th style={{ padding: '13px 16px' }}>Contato</th>
                  <th style={{ padding: '13px 16px' }}>Veículo / Placa</th>
                  <th style={{ padding: '13px 16px' }}>Data Cadastro</th>
                  <th style={{ padding: '13px 16px' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredRequests.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '44px 20px', textAlign: 'center' }}>
                      <div
                        style={{
                          display: 'inline-flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 8,
                          color: '#94A3B8',
                        }}
                      >
                        <UserCheck size={32} color="#475569" />
                        <strong style={{ color: '#CBD5E1', fontSize: 14.5 }}>
                          Nenhuma solicitação pendente no momento.
                        </strong>
                        <span style={{ fontSize: 12.5 }}>
                          Todos os cadastros de motoristas enviados até agora já foram processados.
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredRequests.map((driver) => {
                    const profileImgSrc = formatImageUrl(driver.profilePicture);
                    const isProcessing = actionLoading === driver.id;

                    return (
                      <tr key={driver.id} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.07)', fontSize: 13.5 }}>
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            {profileImgSrc ? (
                              <img
                                src={profileImgSrc}
                                alt={driver.fullName}
                                style={{
                                  width: 42,
                                  height: 42,
                                  borderRadius: '50%',
                                  objectFit: 'cover',
                                  border: '1px solid rgba(255, 255, 255, 0.18)',
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  width: 42,
                                  height: 42,
                                  borderRadius: '50%',
                                  background: 'rgba(250, 204, 21, 0.16)',
                                  border: '1px solid rgba(250, 204, 21, 0.35)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: '#FACC15',
                                  fontWeight: 800,
                                  fontSize: 15,
                                }}
                              >
                                {driver.fullName.charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <strong style={{ color: '#F8FAFC', fontSize: 14.5 }}>{driver.fullName}</strong>
                              <div style={{ fontSize: 11.5, color: '#FBBF24', marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
                                <Clock size={12} /> Aguardando validação
                              </div>
                            </div>
                          </div>
                        </td>

                        <td style={{ padding: '14px 16px', color: '#E2E8F0' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <Phone size={13} color="#4ADE80" /> {driver.phone}
                          </span>
                        </td>

                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#F8FAFC' }}>
                            <Car size={14} color="#38BDF8" />
                            <strong>{driver.vehicleType}</strong>
                            <span style={{ color: '#94A3B8' }}>({driver.vehicleBrand || 'N/A'})</span>
                          </div>
                          <span
                            style={{
                              display: 'inline-block',
                              marginTop: 4,
                              padding: '2px 8px',
                              borderRadius: 6,
                              background: 'rgba(255, 255, 255, 0.08)',
                              border: '1px solid rgba(255, 255, 255, 0.14)',
                              color: '#FDE047',
                              fontSize: 11.5,
                              fontWeight: 700,
                              fontFamily: 'monospace',
                            }}
                          >
                            {driver.vehiclePlate}
                          </span>
                        </td>

                        <td style={{ padding: '14px 16px', color: '#CBD5E1', fontSize: 12.5 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <Calendar size={13} color="#94A3B8" />
                            {new Date(driver.createdAt).toLocaleDateString('pt-BR')}
                          </span>
                        </td>

                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => {
                                setSelectedDriver(driver);
                                setIsModalOpen(true);
                              }}
                              style={{
                                background: 'rgba(56, 189, 248, 0.16)',
                                border: '1px solid rgba(56, 189, 248, 0.35)',
                                color: '#7DD3FC',
                                borderRadius: 9,
                                padding: '7px 12px',
                                cursor: 'pointer',
                                fontWeight: 700,
                                fontSize: 12.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <Eye size={15} /> Analisar Documentos
                            </button>

                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => handleApprove(driver.id)}
                              style={{
                                background: '#22C55E',
                                border: 'none',
                                color: '#052E16',
                                borderRadius: 9,
                                padding: '7px 13px',
                                cursor: 'pointer',
                                fontWeight: 800,
                                fontSize: 12.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <Check size={15} /> Aprovar
                            </button>

                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => handleReject(driver.id)}
                              style={{
                                background: 'rgba(239, 68, 68, 0.16)',
                                border: '1px solid rgba(248, 113, 113, 0.35)',
                                color: '#F87171',
                                borderRadius: 9,
                                padding: '7px 12px',
                                cursor: 'pointer',
                                fontWeight: 700,
                                fontSize: 12.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <X size={15} /> Rejeitar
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
        )}
      </div>

      {/* MODAL DE ANÁLISE DE DOCUMENTOS */}
      {isModalOpen && selectedDriver && (
        <div
          onClick={() => setIsModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.78)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'linear-gradient(145deg, #0F172A 0%, #172033 100%)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: 18,
              width: '100%',
              maxWidth: 880,
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: 24,
              color: '#F8FAFC',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.6)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingBottom: 16,
                marginBottom: 18,
                borderBottom: '1px solid rgba(255, 255, 255, 0.10)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <FileText size={21} color="#FACC15" />
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
                  Análise de Documentos — {selectedDriver.fullName}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  color: '#CBD5E1',
                  borderRadius: 10,
                  padding: 6,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: 12,
                  marginBottom: 18,
                  background: 'rgba(9, 14, 28, 0.72)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  padding: 16,
                  borderRadius: 12,
                  fontSize: 13.5,
                }}
              >
                <p style={{ margin: 0 }}>
                  <strong style={{ color: '#94A3B8' }}>Telefone:</strong> {selectedDriver.phone}
                </p>
                <p style={{ margin: 0 }}>
                  <strong style={{ color: '#94A3B8' }}>Tipo de Documento:</strong> {selectedDriver.documentType || 'BI'}
                </p>
                <p style={{ margin: 0 }}>
                  <strong style={{ color: '#94A3B8' }}>Nº do Documento:</strong>{' '}
                  {selectedDriver.documentNumber || 'Não informado'}
                </p>
                <p style={{ margin: 0 }}>
                  <strong style={{ color: '#94A3B8' }}>Veículo:</strong> {selectedDriver.vehicleType} -{' '}
                  {selectedDriver.vehicleBrand || ''} ({selectedDriver.vehicleColor || 'Sem cor'})
                </p>
                <p style={{ margin: 0 }}>
                  <strong style={{ color: '#94A3B8' }}>Placa:</strong>{' '}
                  <span style={{ color: '#FACC15', fontWeight: 700 }}>{selectedDriver.vehiclePlate}</span>
                </p>
                {selectedDriver.vehicleSeats ? (
                  <p style={{ margin: 0 }}>
                    <strong style={{ color: '#94A3B8' }}>Lotação:</strong> {selectedDriver.vehicleSeats} Lugares
                  </p>
                ) : null}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                  gap: 16,
                }}
              >
                {[
                  { label: 'Foto de Perfil / Selfie', url: formatImageUrl(selectedDriver.profilePicture) },
                  { label: 'Carta de Condução (Frente)', url: formatImageUrl(selectedDriver.licenseFrontPicture) },
                  { label: 'Carta de Condução (Verso)', url: formatImageUrl(selectedDriver.licenseBackPicture) },
                ].map((docItem, _idx, allDocs) => {
                  const validList = allDocs.filter((d) => Boolean(d.url));
                  const validPos = validList.findIndex((d) => d.label === docItem.label);
                  return (
                    <div
                      key={docItem.label}
                      style={{
                        background: 'rgba(9, 14, 28, 0.72)',
                        border: '1px solid rgba(255, 255, 255, 0.10)',
                        borderRadius: 12,
                        padding: 12,
                      }}
                    >
                      <h3 style={{ margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#CBD5E1' }}>
                        {docItem.label}
                      </h3>
                      {docItem.url ? (
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => setLightboxIndex(validPos >= 0 ? validPos : 0)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') setLightboxIndex(validPos >= 0 ? validPos : 0);
                          }}
                          title="Clique para abrir em tela cheia com zoom"
                          style={{ position: 'relative', cursor: 'zoom-in', borderRadius: 8, overflow: 'hidden' }}
                        >
                          <img
                            src={docItem.url}
                            alt={docItem.label}
                            style={{
                              width: '100%',
                              height: 190,
                              objectFit: 'cover',
                              borderRadius: 8,
                              display: 'block',
                            }}
                          />
                          <div
                            style={{
                              position: 'absolute',
                              bottom: 8,
                              right: 8,
                              backgroundColor: 'rgba(15, 23, 42, 0.88)',
                              border: '1px solid rgba(255, 255, 255, 0.18)',
                              color: '#FFFFFF',
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '4px 9px',
                              borderRadius: 6,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <ZoomIn size={12} /> Tela cheia
                          </div>
                        </div>
                      ) : (
                        <div
                          style={{
                            height: 190,
                            borderRadius: 8,
                            border: '1px dashed rgba(148, 163, 184, 0.25)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#64748B',
                            fontSize: 12.5,
                          }}
                        >
                          Imagem não enviada
                        </div>
                      )}
                    </div>
                  );
                })}

                <DocumentLightboxModal
                  isOpen={lightboxIndex !== null}
                  initialIndex={lightboxIndex ?? 0}
                  subjectName={selectedDriver.fullName}
                  onClose={() => setLightboxIndex(null)}
                  documents={[
                    { label: 'Foto de Perfil / Selfie', url: formatImageUrl(selectedDriver.profilePicture) },
                    { label: 'Carta de Condução (Frente)', url: formatImageUrl(selectedDriver.licenseFrontPicture) },
                    { label: 'Carta de Condução (Verso)', url: formatImageUrl(selectedDriver.licenseBackPicture) },
                  ]}
                />
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 12,
                marginTop: 22,
                paddingTop: 16,
                borderTop: '1px solid rgba(255, 255, 255, 0.10)',
                flexWrap: 'wrap',
              }}
            >
              <button
                type="button"
                disabled={actionLoading === selectedDriver.id}
                onClick={() => handleReject(selectedDriver.id)}
                style={{
                  background: '#DC2626',
                  border: 'none',
                  color: '#FFFFFF',
                  borderRadius: 10,
                  padding: '10px 16px',
                  cursor: 'pointer',
                  fontWeight: 800,
                  fontSize: 13.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <X size={16} /> Rejeitar Cadastramento
              </button>

              <button
                type="button"
                disabled={actionLoading === selectedDriver.id}
                onClick={() => handleApprove(selectedDriver.id)}
                style={{
                  background: '#10B981',
                  border: 'none',
                  color: '#052E16',
                  borderRadius: 10,
                  padding: '10px 18px',
                  cursor: 'pointer',
                  fontWeight: 800,
                  fontSize: 13.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Check size={16} /> Aprovar Motorista
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
