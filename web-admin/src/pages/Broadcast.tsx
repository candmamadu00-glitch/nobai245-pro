import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import {
  Megaphone,
  Send,
  Users,
  Car,
  CheckCircle2,
  Radio,
  Wallet,
  Globe,
  Smartphone,
  Sparkles,
  Clock,
  RotateCcw,
  ShieldCheck,
  RefreshCw,
  Eye,
} from 'lucide-react';

interface AudienceOption {
  value: string;
  label: string;
  badge: string;
  description: string;
  icon: React.ReactNode;
}

interface DispatchHistoryItem {
  id: string;
  targetLabel: string;
  targetGroup: string;
  category: string;
  title: string;
  body: string;
  sentAt: string;
  audienceCount: number;
  pushDevices: number;
  readCount: number;
  sentByName?: string | null;
}

const TARGET_LABELS: Record<string, string> = {
  ALL_DRIVERS: 'Motoristas Aprovados',
  ONLINE_DRIVERS: 'Online Agora',
  LOW_BALANCE_DRIVERS: 'Saldo Baixo',
  ALL_PASSENGERS: 'Passageiros Ativos',
  ALL_USERS: 'Toda a Base',
};

const CATEGORY_META: Record<string, { label: string; color: string; bg: string }> = {
  INCENTIVO: { label: 'Incentivo', color: '#059669', bg: '#ECFDF5' },
  FINANCEIRO: { label: 'Financeiro', color: '#D97706', bg: '#FFFBEB' },
  OPERACAO: { label: 'Operação', color: '#2563EB', bg: '#EFF6FF' },
  PROMOCAO: { label: 'Promoção', color: '#7C3AED', bg: '#F5F3FF' },
  ATUALIZACAO: { label: 'Novidade', color: '#0284C7', bg: '#F0F9FF' },
  AVISO: { label: 'Comunicado', color: '#334155', bg: '#F1F5F9' },
};

const AUDIENCE_OPTIONS: AudienceOption[] = [
  {
    value: 'ALL_DRIVERS',
    label: 'Motoristas Aprovados',
    badge: 'Frota Ativa',
    description: 'Toda a frota habilitada na plataforma',
    icon: <Car size={16} />,
  },
  {
    value: 'ONLINE_DRIVERS',
    label: 'Online Agora',
    badge: 'Tempo Real',
    description: 'Motoristas conectados neste momento',
    icon: <Radio size={16} />,
  },
  {
    value: 'LOW_BALANCE_DRIVERS',
    label: 'Saldo Baixo',
    badge: '≤ 500 XOF',
    description: 'Lembrete de recarga de comissão',
    icon: <Wallet size={16} />,
  },
  {
    value: 'ALL_PASSENGERS',
    label: 'Passageiros Ativos',
    badge: 'Clientes',
    description: 'Toda a base de passageiros registados',
    icon: <Users size={16} />,
  },
  {
    value: 'ALL_USERS',
    label: 'Toda a Base',
    badge: 'Geral',
    description: 'Motoristas e passageiros em simultâneo',
    icon: <Globe size={16} />,
  },
];

const PRESET_TEMPLATES = [
  {
    category: 'Incentivo',
    categoryColor: '#059669',
    categoryBg: '#ECFDF5',
    label: 'Bônus Fim de Semana (Motoristas)',
    target: 'ALL_DRIVERS',
    title: 'Bônus Especial Nô Bai 245!',
    body: 'Complete 10 corridas hoje em Bissau e ganhe bônus direto na sua carteira. Fique online!',
  },
  {
    category: 'Financeiro',
    categoryColor: '#D97706',
    categoryBg: '#FFFBEB',
    label: 'Aviso de Saldo Baixo (Motoristas)',
    target: 'LOW_BALANCE_DRIVERS',
    title: 'Recarregue sua carteira Nô Bai 245',
    body: 'Seu saldo de comissão está baixo. Recarregue via Orange Money ou Telecel para continuar recebendo corridas.',
  },
  {
    category: 'Operação',
    categoryColor: '#2563EB',
    categoryBg: '#EFF6FF',
    label: 'Alta Demanda no Centro (Online)',
    target: 'ONLINE_DRIVERS',
    title: 'Alta procura de passageiros em Bissau!',
    body: 'Movimento intenso na Praça, Bandim e Aeroporto. Posicione-se nas zonas centrais para receber corridas rápidas.',
  },
  {
    category: 'Promoção',
    categoryColor: '#7C3AED',
    categoryBg: '#F5F3FF',
    label: 'Promoção para Passageiros',
    target: 'ALL_PASSENGERS',
    title: 'Viaje rápido e seguro em Bissau!',
    body: 'Táxis e motos disponíveis agora perto de você no Nô Bai 245. Peça sua corrida em segundos.',
  },
  {
    category: 'Aviso',
    categoryColor: '#0F2537',
    categoryBg: '#F1F5F9',
    label: 'Boas-vindas & Paciência (Lançamento)',
    target: 'ALL_PASSENGERS',
    title: 'Obrigado por chegar cedo ao Nô Bai 245!',
    body: 'Estamos verificando e ativando novos motoristas todos os dias em Bissau. Mantenha o app instalado — em breve ainda mais perto de você!',
  },
];

export function Broadcast() {
  const [targetGroup, setTargetGroup] = useState('ALL_DRIVERS');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [history, setHistory] = useState<DispatchHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      setLoadingHistory(true);
      const res = await api.get('/admin/broadcast/history');
      const rows = Array.isArray(res.data?.items) ? res.data.items : [];
      const formatted: DispatchHistoryItem[] = rows.map((row: any) => ({
        id: String(row.id),
        targetGroup: String(row.targetGroup || 'ALL_USERS'),
        targetLabel: TARGET_LABELS[String(row.targetGroup || '')] || String(row.targetGroup || 'Geral'),
        category: String(row.category || 'AVISO').toUpperCase(),
        title: String(row.title || ''),
        body: String(row.body || ''),
        sentAt: row.createdAt
          ? new Date(row.createdAt).toLocaleString('pt-BR', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '--',
        audienceCount: Number(row.audienceCount || 0),
        pushDevices: Number(row.pushDevices || 0),
        readCount: Number(row.readCount || 0),
        sentByName: row.sentByName || null,
      }));
      setHistory(formatted);
    } catch {
      // Mantém lista atual caso haja falha temporária de rede
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const selectedAudience =
    AUDIENCE_OPTIONS.find((opt) => opt.value === targetGroup) || AUDIENCE_OPTIONS[0];

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    if (
      !window.confirm(
        `Confirmar envio imediato desta notificação para "${selectedAudience.label}"?`
      )
    )
      return;

    try {
      setSending(true);
      setLastResult(null);
      const cleanTitle = title.trim();
      const cleanBody = body.trim();

      const res = await api.post('/admin/broadcast/push', {
        targetGroup,
        title: cleanTitle,
        body: cleanBody,
      });

      const feedbackMsg = res.data?.message || 'Comunicado disparado com sucesso!';
      setLastResult(feedbackMsg);
      await loadHistory();

      setTitle('');
      setBody('');
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Falha ao enviar comunicado.');
    } finally {
      setSending(false);
    }
  };

  const charRatio = Math.min(100, Math.round((body.length / 240) * 100));
  const barColor = body.length > 225 ? '#E11D48' : body.length > 190 ? '#D97706' : '#10B981';

  return (
    <div style={{ padding: '24px 28px 44px', maxWidth: 1380, margin: '0 auto', color: '#0F172A' }}>
      {/* Cabeçalho Executivo */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: 16,
          flexWrap: 'wrap',
          marginBottom: 24,
        }}
      >
        <div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 10px',
              borderRadius: 99,
              backgroundColor: '#ECFDF5',
              border: '1px solid #A7F3D0',
              color: '#059669',
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              marginBottom: 8,
            }}
          >
            <ShieldCheck size={13} />
            <span>Comunicação & Engajamento • Push FCM</span>
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
            Central de Comunicados & Push
          </h1>
          <p style={{ color: '#64748B', fontSize: 13.5, margin: '4px 0 0' }}>
            Dispare alertas operacionais, campanhas de incentivo e avisos instantâneos para os aplicativos móveis.
          </p>
        </div>

        {(title || body) && (
          <button
            type="button"
            onClick={() => {
              setTitle('');
              setBody('');
              setLastResult(null);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '9px 14px',
              borderRadius: 10,
              border: '1px solid #CBD5E1',
              backgroundColor: '#FFFFFF',
              color: '#475569',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={14} />
            <span>Limpar Rascunho</span>
          </button>
        )}
      </div>

      {lastResult && (
        <div
          style={{
            backgroundColor: '#ECFDF5',
            border: '1px solid #6EE7B7',
            color: '#065F46',
            padding: '14px 18px',
            borderRadius: 14,
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontWeight: 700,
            fontSize: 13.5,
            boxShadow: '0 4px 14px rgba(16, 185, 129, 0.12)',
          }}
        >
          <CheckCircle2 size={20} color="#059669" />
          <span>{lastResult}</span>
        </div>
      )}

      {/* Grid Principal */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: 22,
          alignItems: 'start',
        }}
      >
        {/* Coluna Esquerda: Compositor de Campanha */}
        <form
          onSubmit={handleSend}
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: 18,
            padding: 24,
            boxShadow: '0 4px 20px rgba(15, 23, 42, 0.035)',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <label style={{ fontSize: 12.5, fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                1. Selecione o Público-Alvo
              </label>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: '#059669',
                  backgroundColor: '#ECFDF5',
                  padding: '2px 8px',
                  borderRadius: 99,
                }}
              >
                {selectedAudience.badge}
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                gap: 9,
              }}
            >
              {AUDIENCE_OPTIONS.map((opt) => {
                const active = targetGroup === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setTargetGroup(opt.value)}
                    style={{
                      textAlign: 'left',
                      padding: '11px 12px',
                      borderRadius: 12,
                      border: active ? '2px solid #059669' : '1px solid #E2E8F0',
                      backgroundColor: active ? '#ECFDF5' : '#F8FAFC',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 8,
                          backgroundColor: active ? '#059669' : '#FFFFFF',
                          color: active ? '#FFFFFF' : '#475569',
                          border: active ? 'none' : '1px solid #E2E8F0',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {opt.icon}
                      </span>
                      {active && <CheckCircle2 size={15} color="#059669" />}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A', marginTop: 2 }}>
                      {opt.label}
                    </div>
                    <div style={{ fontSize: 11, color: '#64748B', lineHeight: 1.3 }}>
                      {opt.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <label style={{ fontSize: 12.5, fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                2. Título da Notificação
              </label>
              <span style={{ fontSize: 11.5, color: '#94A3B8', fontWeight: 600 }}>
                {title.length}/80
              </span>
            </div>
            <input
              type="text"
              required
              maxLength={80}
              placeholder="Ex: Alta demanda no Centro de Bissau!"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '11px 14px',
                borderRadius: 11,
                border: '1px solid #CBD5E1',
                fontSize: 14,
                fontWeight: 600,
                color: '#0F172A',
                outline: 'none',
              }}
            />
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <label style={{ fontSize: 12.5, fontWeight: 800, color: '#334155', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                3. Mensagem do Comunicado
              </label>
              <span style={{ fontSize: 11.5, color: barColor, fontWeight: 700 }}>
                {body.length}/240 caracteres
              </span>
            </div>
            <textarea
              required
              rows={4}
              maxLength={240}
              placeholder="Escreva a mensagem clara e objetiva que aparecerá na tela do celular..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '11px 14px',
                borderRadius: 11,
                border: '1px solid #CBD5E1',
                fontSize: 13.5,
                lineHeight: 1.5,
                color: '#0F172A',
                resize: 'vertical',
                outline: 'none',
              }}
            />
            <div
              style={{
                height: 4,
                width: '100%',
                backgroundColor: '#F1F5F9',
                borderRadius: 99,
                overflow: 'hidden',
                marginTop: 6,
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${charRatio}%`,
                  backgroundColor: barColor,
                  transition: 'width 0.15s ease, background-color 0.15s ease',
                }}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={sending || !title.trim() || !body.trim()}
            style={{
              padding: '13px 20px',
              borderRadius: 12,
              border: 'none',
              background:
                sending || !title.trim() || !body.trim()
                  ? '#94A3B8'
                  : 'linear-gradient(135deg, #059669 0%, #047857 100%)',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: 14,
              cursor: sending || !title.trim() || !body.trim() ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxShadow:
                sending || !title.trim() || !body.trim()
                  ? 'none'
                  : '0 6px 18px rgba(5, 150, 105, 0.3)',
            }}
          >
            <Send size={16} />
            <span>
              {sending
                ? 'A disparar notificações...'
                : `Disparar para ${selectedAudience.label}`}
            </span>
          </button>
        </form>

        {/* Coluna Direita: Simulador Mobile + Modelos Prontos */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Simulador de Notificação no Telemóvel */}
          <div
            style={{
              background: 'linear-gradient(145deg, #0F172A 0%, #1E293B 100%)',
              borderRadius: 18,
              padding: 22,
              color: '#F8FAFC',
              boxShadow: '0 14px 30px rgba(15, 23, 42, 0.18)',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 14,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 700, color: '#94A3B8' }}>
                <Smartphone size={15} color="#34D399" />
                <span>Pré-visualização no Ecrã Bloqueado</span>
              </div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: 99,
                  backgroundColor: 'rgba(16, 185, 129, 0.16)',
                  color: '#34D399',
                  border: '1px solid rgba(52, 211, 153, 0.3)',
                }}
              >
                Destino: {selectedAudience.label}
              </span>
            </div>

            {/* Card Push Notification estilo iOS / Android */}
            <div
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.1)',
                backdropFilter: 'blur(16px)',
                border: '1px solid rgba(255, 255, 255, 0.16)',
                borderRadius: 16,
                padding: '14px 16px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 7,
                      background: 'linear-gradient(135deg, #10B981, #059669)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Megaphone size={13} color="#FFFFFF" />
                  </div>
                  <span style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.04em', color: '#E2E8F0' }}>
                    NÔ BAI 245
                  </span>
                </div>
                <span style={{ fontSize: 11, color: '#94A3B8' }}>agora</span>
              </div>

              <div style={{ fontSize: 14, fontWeight: 800, color: '#FFFFFF', marginBottom: 4 }}>
                {title.trim() || 'Título do seu comunicado aparecerá aqui'}
              </div>
              <div style={{ fontSize: 12.5, color: '#CBD5E1', lineHeight: 1.45 }}>
                {body.trim() ||
                  'Escreva a mensagem ao lado ou escolha um dos modelos prontos abaixo para visualizar o alerta em tempo real.'}
              </div>
            </div>
          </div>

          {/* Modelos Prontos */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 18,
              padding: 20,
              boxShadow: '0 4px 18px rgba(15, 23, 42, 0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 800,
                  color: '#0F172A',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                }}
              >
                <Sparkles size={16} color="#2563EB" />
                <span>Modelos Prontos (1 Clique)</span>
              </h3>
              <span style={{ fontSize: 11.5, color: '#64748B' }}>Clique para aplicar</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {PRESET_TEMPLATES.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setTargetGroup(p.target);
                    setTitle(p.title);
                    setBody(p.body);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '13px 14px',
                    borderRadius: 12,
                    border: '1px solid #E2E8F0',
                    backgroundColor: '#F8FAFC',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontWeight: 800, fontSize: 13, color: '#0F172A' }}>{p.label}</span>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 800,
                        padding: '2px 8px',
                        borderRadius: 99,
                        color: p.categoryColor,
                        backgroundColor: p.categoryBg,
                        flexShrink: 0,
                      }}
                    >
                      {p.category}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: '#64748B', marginTop: 5, lineHeight: 1.4 }}>{p.body}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Histórico Persistente de Comunicados */}
          <div
            style={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 18,
              padding: 20,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: '#0F172A' }}>
                  Histórico de Comunicados ({history.length})
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: 11.5, color: '#64748B' }}>
                  Todos os avisos ficam salvos no app com controle de leitura.
                </p>
              </div>
              <button
                type="button"
                onClick={loadHistory}
                disabled={loadingHistory}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 10px',
                  borderRadius: 9,
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#F8FAFC',
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: '#334155',
                  cursor: loadingHistory ? 'wait' : 'pointer',
                }}
              >
                <RefreshCw size={12} />
                <span>{loadingHistory ? 'Atualizando' : 'Atualizar'}</span>
              </button>
            </div>

            {history.length === 0 ? (
              <div style={{ padding: '20px 12px', textAlign: 'center', color: '#64748B', fontSize: 12.5 }}>
                {loadingHistory ? 'Carregando histórico...' : 'Nenhum comunicado salvo ainda.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 420, overflowY: 'auto', paddingRight: 2 }}>
                {history.map((item) => {
                  const cat = CATEGORY_META[item.category] || CATEGORY_META.AVISO;
                  const readRate =
                    item.audienceCount > 0 ? Math.round((item.readCount / item.audienceCount) * 100) : 0;
                  return (
                    <div
                      key={item.id}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 12,
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 800,
                                color: cat.color,
                                backgroundColor: cat.bg,
                                padding: '2px 8px',
                                borderRadius: 99,
                              }}
                            >
                              {cat.label}
                            </span>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#475569' }}>
                              {item.targetLabel}
                            </span>
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A' }}>{item.title}</div>
                          <div style={{ fontSize: 11.5, color: '#475569', marginTop: 3, lineHeight: 1.4 }}>
                            {item.body}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTargetGroup(item.targetGroup);
                            setTitle(item.title);
                            setBody(item.body);
                          }}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 8,
                            border: '1px solid #CBD5E1',
                            backgroundColor: '#FFFFFF',
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: '#334155',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Reutilizar
                        </button>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 10,
                          fontSize: 11,
                          color: '#64748B',
                          borderTop: '1px solid #E2E8F0',
                          paddingTop: 7,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={11} /> {item.sentAt}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Users size={11} /> {item.audienceCount} no app
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Smartphone size={11} /> {item.pushDevices} push
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#059669', fontWeight: 700 }}>
                          <Eye size={11} /> Lidos: {item.readCount}/{item.audienceCount} ({readRate}%)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}