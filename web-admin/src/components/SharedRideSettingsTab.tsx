import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { Save, RefreshCw, CheckCircle2, AlertCircle, Users } from 'lucide-react';

interface SharedPolicyState {
  enabled: boolean;
  discountPercent: number;
  maxSeatsPerBooking: number;
  maxPickupDetourKm: number;
  maxDetourMinutes: number;
  waitLimitMinutes: number;
  allowedCategories: string[];
}

const CATEGORY_OPTIONS = [
  { key: 'TAXI', label: 'Táxi' },
  { key: 'PARTICULAR', label: 'Particular' },
  { key: 'MOTO_CARRO', label: 'Moto-Carro' },
  { key: 'TOCA_TOCA', label: 'Toca-Toca' },
];

const icon = (Comp: any, props: any) => React.createElement(Comp, props);

export function SharedRideSettingsTab() {
  const [policy, setPolicy] = useState<SharedPolicyState>({
    enabled: false,
    discountPercent: 35,
    maxSeatsPerBooking: 3,
    maxPickupDetourKm: 1.8,
    maxDetourMinutes: 10,
    waitLimitMinutes: 3,
    allowedCategories: ['TAXI', 'PARTICULAR'],
  });
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadPolicy = async () => {
    setLoading(true);
    setHasLoaded(false);
    setFeedback(null);
    try {
      const res = await api.get('/admin/settings/shared-rides', {
        params: { _t: Date.now() },
      });
      if (res?.data?.policy) {
        setPolicy({
          ...res.data.policy,
          enabled: Boolean(res.data.policy.enabled),
        });
        setHasLoaded(true);
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.error || 'Não foi possível carregar as regras de corrida partilhada.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPolicy();
  }, []);

  const toggleCategory = (catKey: string) => {
    setPolicy((prev) => {
      const exists = prev.allowedCategories.includes(catKey);
      const next = exists
        ? prev.allowedCategories.filter((c) => c !== catKey)
        : [...prev.allowedCategories, catKey];
      return { ...prev, allowedCategories: next };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasLoaded) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await api.put('/admin/settings/shared-rides', policy);
      if (res?.data?.policy) {
        setPolicy({
          ...res.data.policy,
          enabled: Boolean(res.data.policy.enabled),
        });
      }
      setFeedback({
        type: 'success',
        text: 'Política de corridas partilhadas salva com sucesso!',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.error || 'Erro ao salvar. Apenas SUPER_ADMIN pode alterar esta política.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <section className="settings-card">
        <div style={{ padding: 24, display: 'flex', alignItems: 'center', gap: 10, color: '#64748b' }}>
          {icon(RefreshCw, { size: 18 })}
          <span>Carregando regras de corridas partilhadas...</span>
        </div>
      </section>
    );
  }

  return (
    <section className="settings-card">
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {icon(Users, { size: 20, color: '#6d28d9' })}
          <div>
            <h2>Corridas Partilhadas</h2>
            <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>
              Controle global de disponibilidade, desconto, limite de lugares e tolerância de desvio. Motos permanecem apenas individuais.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 14px',
            borderRadius: 10,
            marginBottom: 16,
            backgroundColor: feedback.type === 'success' ? '#ecfdf5' : '#fef2f2',
            color: feedback.type === 'success' ? '#065f46' : '#991b1b',
            border: `1px solid ${feedback.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {icon(feedback.type === 'success' ? CheckCircle2 : AlertCircle, { size: 16 })}
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 14px',
            borderRadius: 10,
            backgroundColor: policy.enabled ? '#f5f3ff' : '#f8fafc',
            border: `1px solid ${policy.enabled ? '#c4b5fd' : '#cbd5e1'}`,
            cursor: 'pointer',
          }}
        >
          <div>
            <div style={{ fontWeight: 700, color: '#0f172a', fontSize: 14 }}>
              Ativar Corridas Partilhadas na plataforma
            </div>
            <div style={{ fontSize: 12, color: '#64748b' }}>
              Quando desativado, novos pedidos exibem apenas viagens individuais. Grupos já em andamento continuam normalmente.
            </div>
          </div>
          <input
            type="checkbox"
            checked={policy.enabled}
            onChange={(e) => setPolicy({ ...policy, enabled: e.target.checked })}
            style={{ width: 20, height: 20, accentColor: '#6d28d9' }}
          />
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              Desconto partilhado (%) [5–60]
            </label>
            <input
              type="number"
              min={5}
              max={60}
              className="input-field"
              value={policy.discountPercent}
              onChange={(e) => setPolicy({ ...policy, discountPercent: Number(e.target.value) })}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              Máx. lugares por pedido [1–4]
            </label>
            <input
              type="number"
              min={1}
              max={4}
              className="input-field"
              value={policy.maxSeatsPerBooking}
              onChange={(e) => setPolicy({ ...policy, maxSeatsPerBooking: Number(e.target.value) })}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              Desvio máx. embarque (km) [0.3–5]
            </label>
            <input
              type="number"
              step={0.1}
              min={0.3}
              max={5}
              className="input-field"
              value={policy.maxPickupDetourKm}
              onChange={(e) => setPolicy({ ...policy, maxPickupDetourKm: Number(e.target.value) })}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              Desvio máx. (minutos) [2–25]
            </label>
            <input
              type="number"
              min={2}
              max={25}
              className="input-field"
              value={policy.maxDetourMinutes}
              onChange={(e) => setPolicy({ ...policy, maxDetourMinutes: Number(e.target.value) })}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              Tempo máx. espera (min) [1–10]
            </label>
            <input
              type="number"
              min={1}
              max={10}
              className="input-field"
              value={policy.waitLimitMinutes}
              onChange={(e) => setPolicy({ ...policy, waitLimitMinutes: Number(e.target.value) })}
            />
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 8 }}>
            Categorias habilitadas (MOTO bloqueada por segurança)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {CATEGORY_OPTIONS.map((opt) => {
              const checked = policy.allowedCategories.includes(opt.key);
              return (
                <label
                  key={opt.key}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 14px',
                    borderRadius: 999,
                    border: `1px solid ${checked ? '#7c3aed' : '#cbd5e1'}`,
                    backgroundColor: checked ? '#ede9fe' : '#ffffff',
                    color: checked ? '#4c1d95' : '#475569',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategory(opt.key)}
                    style={{ accentColor: '#6d28d9' }}
                  />
                  <span>{opt.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            type="button"
            onClick={loadPolicy}
            disabled={saving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '10px 16px',
              borderRadius: 10,
              border: '1px solid #cbd5e1',
              background: '#fff',
              color: '#334155',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {icon(RefreshCw, { size: 15 })}
            <span>Recarregar</span>
          </button>

          <button
            type="submit"
            disabled={saving || !hasLoaded}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '10px 18px',
              borderRadius: 10,
              border: 'none',
              background: '#6d28d9',
              color: '#fff',
              fontWeight: 700,
              cursor: saving || !hasLoaded ? 'not-allowed' : 'pointer',
              opacity: saving || !hasLoaded ? 0.6 : 1,
            }}
          >
            {icon(Save, { size: 15 })}
            <span>{saving ? 'Salvando...' : 'Salvar Regras'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}