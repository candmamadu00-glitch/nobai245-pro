import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import {
  Store,
  Award,
  ShoppingBag,
  DollarSign,
  CheckCircle2,
  XCircle,
  Plus,
  RefreshCw,
  Phone,
  MapPin,
} from 'lucide-react';

export function MarketplaceAdmin() {
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'stores' | 'brands' | 'orders' | 'payouts'>('stores');
  const [stats, setStats] = useState<any>({
    totalStores: 0,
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

  const handleToggleApprove = async (store: any) => {
    try {
      await api.patch(`/marketplace/admin/stores/${store.id}/approve`, {
        isApproved: !store.isApproved,
      });
      loadOverview();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Erro ao atualizar loja.');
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

  return (
    <div style={{ padding: '24px', color: '#F8FAFC' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
            <Store size={26} color="#FACC15" />
            Nô Bai Food & Shop — Lojas e Marcas
          </h1>
          <p style={{ color: '#94A3B8', margin: '4px 0 0', fontSize: 14 }}>
            Gestão independente de restaurantes, mercados, farmácias, grandes marcas e repasses em Bissau.
          </p>
        </div>
        <button
          onClick={loadOverview}
          style={{
            background: '#1E293B',
            color: '#F8FAFC',
            border: '1px solid #334155',
            borderRadius: 10,
            padding: '10px 16px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontWeight: 600,
          }}
        >
          <RefreshCw size={16} /> Atualizar
        </button>
      </div>

      {/* KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
        <div style={cardStyle}>
          <span style={kpiLabel}>Lojas Cadastradas</span>
          <strong style={kpiValue}>{stats.totalStores || 0} ({stats.openStores || 0} abertas)</strong>
        </div>
        <div style={cardStyle}>
          <span style={kpiLabel}>Marcas Verificadas</span>
          <strong style={kpiValue}>{stats.totalBrands || 0}</strong>
        </div>
        <div style={cardStyle}>
          <span style={kpiLabel}>Pedidos Totais</span>
          <strong style={kpiValue}>{stats.totalOrders || 0}</strong>
        </div>
        <div style={cardStyle}>
          <span style={kpiLabel}>Volume Entregue (GMV)</span>
          <strong style={{ ...kpiValue, color: '#4ADE80' }}>{Number(stats.gmvXof || 0).toLocaleString('pt-PT')} XOF</strong>
        </div>
        <div style={cardStyle}>
          <span style={kpiLabel}>Receita Comissão Nô Bai</span>
          <strong style={{ ...kpiValue, color: '#FACC15' }}>{Number(stats.platformCommissionXof || 0).toLocaleString('pt-PT')} XOF</strong>
        </div>
      </div>

      {/* Navegação por Abas */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap' }}>
        {[
          { id: 'stores', label: `Estabelecimentos (${stores.length})` },
          { id: 'brands', label: `Grandes Marcas (${brands.length})` },
          { id: 'orders', label: `Pedidos Ao Vivo (${orders.length})` },
          { id: 'payouts', label: `Repasses Lojistas (${payouts.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as any)}
            style={{
              padding: '10px 18px',
              borderRadius: 10,
              border: 'none',
              cursor: 'pointer',
              fontWeight: 700,
              background: tab === t.id ? '#FACC15' : '#1E293B',
              color: tab === t.id ? '#0F172A' : '#CBD5E1',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8' }}>Carregando dados do Marketplace...</div>
      ) : tab === 'stores' ? (
        <div style={tableWrap}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #334155', textAlign: 'left', color: '#94A3B8', fontSize: 12 }}>
                <th style={thStyle}>Loja / Restaurante</th>
                <th style={thStyle}>Segmento</th>
                <th style={thStyle}>Bairro & WhatsApp</th>
                <th style={thStyle}>Comissão</th>
                <th style={thStyle}>Saldo Carteira</th>
                <th style={thStyle}>Status</th>
                <th style={thStyle}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {stores.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#94A3B8' }}>Nenhuma loja cadastrada ainda.</td></tr>
              ) : (
                stores.map((s) => (
                  <tr key={s.id} style={{ borderBottom: '1px solid #1E293B', fontSize: 14 }}>
                    <td style={tdStyle}>
                      <strong>{s.name}</strong>
                      <div style={{ fontSize: 12, color: '#94A3B8' }}>Dono: {s.ownerName} • {s._count?.products || 0} produtos</div>
                    </td>
                    <td style={tdStyle}>{s.vertical}</td>
                    <td style={tdStyle}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}><MapPin size={13} /> {s.neighborhood}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: '#4ADE80', fontSize: 12 }}><Phone size={12} /> {s.whatsappPhone}</div>
                    </td>
                    <td style={tdStyle}>
                      <button onClick={() => handleUpdateCommission(s)} style={chipBtn}>
                        {Number(s.commissionRate || 12)}% ✎
                      </button>
                    </td>
                    <td style={tdStyle}><strong>{Number(s.walletBalanceXof || 0).toLocaleString('pt-PT')} XOF</strong></td>
                    <td style={tdStyle}>
                      <span style={{
                        padding: '4px 10px',
                        borderRadius: 99,
                        fontSize: 12,
                        fontWeight: 700,
                        background: s.isApproved ? 'rgba(34,197,94,0.18)' : 'rgba(239,68,68,0.18)',
                        color: s.isApproved ? '#4ADE80' : '#F87171',
                      }}>
                        {s.isApproved ? (s.isOpen ? 'Ativa • Aberta' : 'Ativa • Fechada') : 'Pendente'}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <button
                        onClick={() => handleToggleApprove(s)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 8,
                          border: 'none',
                          cursor: 'pointer',
                          fontWeight: 700,
                          fontSize: 12,
                          background: s.isApproved ? '#334155' : '#22C55E',
                          color: s.isApproved ? '#F87171' : '#0F172A',
                        }}
                      >
                        {s.isApproved ? 'Suspender' : 'Aprovar'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : tab === 'brands' ? (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 20 }}>
          <form onSubmit={handleCreateBrand} style={cardStyle}>
            <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Award size={18} color="#FACC15" /> Cadastrar Grande Marca
            </h3>
            <label style={labelStyle}>Nome da Marca / Rede</label>
            <input value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="Ex: Supermercado Bissau / Rede..." style={inputStyle} required />
            <label style={labelStyle}>Segmento Principal</label>
            <select value={brandVertical} onChange={(e) => setBrandVertical(e.target.value)} style={inputStyle}>
              <option value="RESTAURANT">Restaurantes</option>
              <option value="GROCERY">Supermercados</option>
              <option value="PHARMACY">Farmácias</option>
              <option value="ELECTRONICS">Eletrônicos</option>
              <option value="COSMETICS">Cosméticos</option>
              <option value="FASHION">Moda & Vestuário</option>
            </select>
            <label style={labelStyle}>Descrição</label>
            <input value={brandDesc} onChange={(e) => setBrandDesc(e.target.value)} placeholder="Marca oficial verificada no Nô Bai 245" style={inputStyle} />
            <button type="submit" disabled={savingBrand} style={primaryBtn}>
              <Plus size={16} /> {savingBrand ? 'Salvando...' : 'Criar Marca Verificada'}
            </button>
          </form>

          <div style={cardStyle}>
            <h3 style={{ marginTop: 0 }}>Marcas Oficiais Ativas ({brands.length})</h3>
            {brands.length === 0 ? (
              <p style={{ color: '#94A3B8' }}>Nenhuma marca oficial cadastrada ainda.</p>
            ) : (
              brands.map((b) => (
                <div key={b.id} style={{ padding: 12, borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between' }}>
                  <div>
                    <strong>{b.name} ✓</strong>
                    <div style={{ fontSize: 12, color: '#94A3B8' }}>{b.vertical} • {b.description || 'Rede parceira'}</div>
                  </div>
                  <span style={{ color: '#4ADE80', fontSize: 12, fontWeight: 700 }}>VERIFICADA</span>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === 'orders' ? (
        <div style={tableWrap}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #334155', textAlign: 'left', color: '#94A3B8', fontSize: 12 }}>
                <th style={thStyle}>Código</th>
                <th style={thStyle}>Loja</th>
                <th style={thStyle}>Cliente</th>
                <th style={thStyle}>Pagamento</th>
                <th style={thStyle}>Total / Comissão</th>
                <th style={thStyle}>PIN Coleta / Entrega</th>
                <th style={thStyle}>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#94A3B8' }}>Nenhum pedido registrado ainda.</td></tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id} style={{ borderBottom: '1px solid #1E293B', fontSize: 13 }}>
                    <td style={tdStyle}><strong>{o.orderCode}</strong></td>
                    <td style={tdStyle}>{o.store?.name}</td>
                    <td style={tdStyle}>{o.customerName}<div style={{ fontSize: 11, color: '#94A3B8' }}>{o.deliveryAddress}</div></td>
                    <td style={tdStyle}>{o.paymentMethod} ({o.paymentStatus})</td>
                    <td style={tdStyle}>
                      <strong>{Number(o.totalXof).toLocaleString('pt-PT')} XOF</strong>
                      <div style={{ fontSize: 11, color: '#FACC15' }}>Taxa App: {Number(o.platformFeeXof).toLocaleString('pt-PT')} XOF</div>
                    </td>
                    <td style={tdStyle}>Loja: <strong>{o.pickupPin}</strong> • Cliente: <strong>{o.deliveryPin}</strong></td>
                    <td style={tdStyle}><span style={{ color: '#FACC15', fontWeight: 700 }}>{o.status}</span></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={tableWrap}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #334155', textAlign: 'left', color: '#94A3B8', fontSize: 12 }}>
                <th style={thStyle}>Loja</th>
                <th style={thStyle}>Operadora & Telefone</th>
                <th style={thStyle}>Valor Solicitado</th>
                <th style={thStyle}>Status</th>
                <th style={thStyle}>Ação</th>
              </tr>
            </thead>
            <tbody>
              {payouts.length === 0 ? (
                <tr><td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#94A3B8' }}>Nenhuma solicitação de saque pendente.</td></tr>
              ) : (
                payouts.map((p) => (
                  <tr key={p.id} style={{ borderBottom: '1px solid #1E293B', fontSize: 14 }}>
                    <td style={tdStyle}><strong>{p.store?.name}</strong></td>
                    <td style={tdStyle}>{p.provider} • {p.destinationPhone}</td>
                    <td style={tdStyle}><strong style={{ color: '#4ADE80' }}>{Number(p.amountXof).toLocaleString('pt-PT')} XOF</strong></td>
                    <td style={tdStyle}>{p.status} {p.reference ? `(${p.reference})` : ''}</td>
                    <td style={tdStyle}>
                      {p.status !== 'COMPLETED' ? (
                        <button onClick={() => handleCompletePayout(p.id)} style={primaryBtn}>
                          Confirmar Repasse Pago
                        </button>
                      ) : (
                        <span style={{ color: '#4ADE80', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <CheckCircle2 size={15} /> Concluído
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: '#0F172A',
  border: '1px solid #1E293B',
  borderRadius: 14,
  padding: 18,
};
const kpiLabel: React.CSSProperties = { display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 };
const kpiValue: React.CSSProperties = { fontSize: 20, fontWeight: 800, color: '#F8FAFC' };
const tableWrap: React.CSSProperties = { background: '#0F172A', border: '1px solid #1E293B', borderRadius: 14, overflowX: 'auto' };
const thStyle: React.CSSProperties = { padding: '12px 14px' };
const tdStyle: React.CSSProperties = { padding: '12px 14px' };
const chipBtn: React.CSSProperties = { background: '#1E293B', color: '#FACC15', border: '1px solid #334155', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontWeight: 700 };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6, marginTop: 10 };
const inputStyle: React.CSSProperties = { width: '100%', background: '#1E293B', border: '1px solid #334155', color: '#F8FAFC', borderRadius: 10, padding: '10px 12px', boxSizing: 'border-box' };
const primaryBtn: React.CSSProperties = { marginTop: 14, background: '#FACC15', color: '#0F172A', border: 'none', borderRadius: 10, padding: '10px 16px', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 };
