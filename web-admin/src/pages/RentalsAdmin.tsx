import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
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
}

const STATUS_BADGE: Record<string, { label: string; bg: string; color: string }> = {
  OPEN: { label: 'Aberto', bg: '#EFF6FF', color: '#2563EB' },
  NEGOTIATING: { label: 'Negociando', bg: '#FFFBEB', color: '#D97706' },
  ACCEPTED: { label: 'Confirmado', bg: '#ECFDF5', color: '#059669' },
  COMPLETED: { label: 'Concluído', bg: '#F0FDF4', color: '#166534' },
  DECLINED: { label: 'Recusado', bg: '#FEF2F2', color: '#DC2626' },
  CANCELLED: { label: 'Cancelado', bg: '#F1F5F9', color: '#475569' },
  EXPIRED: { label: 'Expirado', bg: '#F8FAFC', color: '#94A3B8' },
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

function fmtXof(n?: number | null) {
  return `${Math.round(Number(n || 0)).toLocaleString('pt-BR')} XOF`;
}

export function RentalsAdmin() {
  const [tab, setTab] = useState<'requests' | 'vehicles' | 'catalog' | 'config'>('requests');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [stats, setStats] = useState<any>({});
  const [requests, setRequests] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [config, setConfig] = useState<RentalConfig>({
    bissauDailyPriceXof: 50000,
    regionsDailyPriceXof: 75000,
    minOfferPercent: 80,
    maxOfferPercent: 150,
    commissionPercent: 10,
    maxNegotiationRounds: 3,
    offerExpiryMinutes: 60,
    defaultFuelPolicy: 'CLIENT',
  });

  const [newModel, setNewModel] = useState({
    brand: '',
    model: '',
    bodyStyle: 'SUV_4X4',
    defaultSeats: 7,
    defaultAirConditioned: true,
  });

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [ovRes, reqRes, vehRes, catRes] = await Promise.all([
        api.get('/rentals/admin/overview'),
        api.get('/rentals/admin/requests'),
        api.get('/rentals/admin/vehicles'),
        api.get('/rentals/admin/catalog'),
      ]);
      if (ovRes.data?.stats) setStats(ovRes.data.stats);
      if (ovRes.data?.config) setConfig(ovRes.data.config);
      setRequests(Array.isArray(reqRes.data?.items) ? reqRes.data.items : []);
      setVehicles(Array.isArray(vehRes.data?.items) ? vehRes.data.items : []);
      setCatalog(Array.isArray(catRes.data?.items) ? catRes.data.items : []);
    } catch {
      setFeedback('Erro ao carregar módulo de aluguéis.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await api.put('/rentals/admin/config', config);
      setFeedback('Regras e preços fixos atualizados com sucesso!');
      await loadAll();
    } catch {
      setFeedback('Não foi possível salvar as regras.');
    } finally {
      setSaving(false);
    }
  };

  const handleVehicleStatus = async (id: string, approvalStatus: 'APPROVED' | 'REJECTED') => {
    try {
      await api.patch(`/rentals/admin/vehicles/${id}/status`, { approvalStatus });
      setFeedback(approvalStatus === 'APPROVED' ? 'Veículo aprovado na vitrine 3D!' : 'Veículo recusado.');
      await loadAll();
    } catch {
      setFeedback('Falha ao atualizar veículo.');
    }
  };

  const handleAddModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModel.brand.trim() || !newModel.model.trim()) return;
    try {
      setSaving(true);
      await api.post('/rentals/admin/catalog', newModel);
      setNewModel({ brand: '', model: '', bodyStyle: 'SUV_4X4', defaultSeats: 7, defaultAirConditioned: true });
      setFeedback('Modelo adicionado ao catálogo global dos apps!');
      await loadAll();
    } catch (err: any) {
      setFeedback(err?.response?.data?.error || 'Erro ao adicionar modelo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteModel = async (id: string) => {
    try {
      await api.delete(`/rentals/admin/catalog/${id}`);
      await loadAll();
    } catch {
      setFeedback('Erro ao remover modelo.');
    }
  };

  return (
    <div style={{ padding: 24, maxWidth: 1280, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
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
            Aluguel & Frete com Negociação
          </div>
          <h1 style={{ margin: '4px 0 4px', fontSize: 24, fontWeight: 900 }}>Central de Aluguéis & Catálogo 3D</h1>
          <p style={{ margin: 0, fontSize: 13, color: '#CBD5E1' }}>
            Bissau Capital: <strong>{fmtXof(config.bissauDailyPriceXof)}</strong>/dia • Outras Regiões:{' '}
            <strong>{fmtXof(config.regionsDailyPriceXof)}</strong>/dia • Comissão: <strong>{config.commissionPercent}%</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={loadAll}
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
          <RefreshCw size={15} /> Atualizar
        </button>
      </div>

      {feedback && (
        <div
          style={{
            padding: '11px 14px',
            borderRadius: 12,
            background: '#ECFDF5',
            border: '1px solid #A7F3D0',
            color: '#065F46',
            fontSize: 13,
            fontWeight: 700,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#065F46', fontWeight: 800 }}>
            Fechar
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        {[
          { label: 'Pedidos Abertos', value: stats.openCount || 0, color: '#2563EB' },
          { label: 'Em Negociação', value: stats.negCount || 0, color: '#D97706' },
          { label: 'Confirmados', value: stats.acceptedCount || 0, color: '#059669' },
          { label: 'Frota Pendente', value: stats.pendingVehicles || 0, color: '#DC2626' },
          { label: 'Veículos Ativos', value: stats.approvedVehicles || 0, color: '#0F2537' },
          { label: 'Modelos Catálogo', value: stats.catalogCount || 0, color: '#7C3AED' },
        ].map((k) => (
          <div key={k.label} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 16, padding: 16 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B' }}>{k.label}</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: k.color, marginTop: 4 }}>{k.value}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[
          { id: 'requests', label: `Pedidos & Negociações (${requests.length})` },
          { id: 'vehicles', label: `Frota & Aprovações (${vehicles.length})` },
          { id: 'catalog', label: `Catálogo 3D (${catalog.length})` },
          { id: 'config', label: 'Preços Fixos & Regras' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as any)}
            style={{
              padding: '10px 16px',
              borderRadius: 12,
              border: tab === item.id ? '1.5px solid #0F2537' : '1px solid #CBD5E1',
              background: tab === item.id ? '#0F2537' : '#FFFFFF',
              color: tab === item.id ? '#FFFFFF' : '#334155',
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
          {requests.length === 0 ? (
            <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 36, textAlign: 'center', color: '#64748B', border: '1px solid #E2E8F0' }}>
              Nenhum pedido de aluguel registrado ainda.
            </div>
          ) : (
            requests.map((r) => {
              const badge = STATUS_BADGE[r.status] || STATUS_BADGE.OPEN;
              return (
                <div key={r.id} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 18, padding: 16, display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ background: '#F8FAFC', borderRadius: 14, padding: 8, border: '1px solid #E2E8F0' }}>
                    <Vehicle3DPreviewWeb bodyStyle={r.desiredBodyStyle} color={r.selectedVehicle?.color || 'Branco'} width={128} height={68} />
                  </div>
                  <div style={{ flex: 1, minWidth: 240 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 900, color: '#0F2537', fontSize: 14 }}>{r.code}</span>
                      <span style={{ padding: '2px 10px', borderRadius: 99, background: badge.bg, color: badge.color, fontSize: 11, fontWeight: 800 }}>
                        {badge.label}
                      </span>
                      <span style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>
                        {BODY_LABELS[r.desiredBodyStyle] || r.desiredBodyStyle} • {r.minSeats}+ lugares
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: '#475569', marginTop: 6 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><MapPin size={13} /> {r.regionName}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Clock size={13} /> {r.days} dia(s)</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Fuel size={13} /> {r.fuelPolicy === 'INCLUDED' ? 'Comb. incluso' : 'Comb. cliente'}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Users size={13} /> {r.passenger?.fullName || 'Passageiro'}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 5 }}>
                      Rodadas: {r.roundsUsed}/{r.maxRounds} • Ofertas: {(r.offers || []).length}
                      {r.counterpartDriver ? ` • Proprietário: ${r.counterpartDriver.fullName}` : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', minWidth: 165 }}>
                    <div style={{ fontSize: 11, color: '#64748B', fontWeight: 700 }}>Ref: {fmtXof(r.referenceTotalXof)}</div>
                    <div style={{ fontSize: 19, fontWeight: 900, color: '#059669' }}>
                      {fmtXof(r.finalPriceXof || r.currentOfferXof)}
                    </div>
                    {r.commissionAmountXof != null && (
                      <div style={{ fontSize: 11, color: '#0F2537', fontWeight: 700 }}>
                        Comissão ({r.commissionPercent}%): {fmtXof(r.commissionAmountXof)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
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
              <label style={{ fontSize: 11.5, fontWeight: 700, color: '#475569' }}>Estrutura 3D</label>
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
        <form onSubmit={handleSaveConfig} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 20, padding: 24, maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 16, color: '#0F2537' }}>
            <SlidersHorizontal size={18} /> Preços Fixos & Regras de Negociação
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
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12, background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: 12.5, color: '#475569' }}>
            <ShieldCheck size={16} color="#059669" />
            <span>
              Com o piso em <strong>{config.minOfferPercent}%</strong>, a oferta mínima começa em{' '}
              <strong>{fmtXof(Math.round((config.bissauDailyPriceXof * config.minOfferPercent) / 100))}</strong> em Bissau e{' '}
              <strong>{fmtXof(Math.round((config.regionsDailyPriceXof * config.minOfferPercent) / 100))}</strong> nas regiões.
            </span>
          </div>
          <button type="submit" disabled={saving} style={{ alignSelf: 'flex-start', padding: '12px 22px', borderRadius: 12, border: 'none', background: '#0F2537', color: '#EAB308', fontWeight: 900, fontSize: 13.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Car size={16} /> {saving ? 'Salvando...' : 'Salvar Preços & Regras'}
          </button>
        </form>
      )}
    </div>
  );
}