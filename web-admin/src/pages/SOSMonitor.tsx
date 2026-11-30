import { emergencySiren } from '../utils/emergencySiren';
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { api, BASE_SERVER_URL } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useAdminSocket } from '../hooks/useAdminSocket';
import type { SosAlertPayload } from '../hooks/useAdminSocket';
import './SOSMonitor.css';

interface UserBlockItem {
  id: string;
  blockerId: string;
  blockerType: 'PASSENGER' | 'DRIVER';
  blockedId: string;
  blockedType: 'PASSENGER' | 'DRIVER';
  rideId?: string | null;
  reason?: string | null;
  createdAt: string;
  updatedAt: string;
  blockerInfo?: { fullName?: string; phone?: string } | null;
  blockedInfo?: { fullName?: string; phone?: string; vehiclePlate?: string } | null;
}

const ALERT_TYPE_META: Record<string, { label: string; bg: string; color: string }> = {
  MANUAL_SOS: { label: '🚨 BOTÃO SOS MANUAL', bg: '#7f1d1d', color: '#fecaca' },
  RIDECHECK_DEVIATION: { label: '🛣️ RIDECHECK: DESVIO DE ROTA', bg: '#78350f', color: '#fde68a' },
  RIDECHECK_STOP: { label: '⏸️ RIDECHECK: PARADA LONGA', bg: '#7c2d12', color: '#fed7aa' },
  RIDECHECK_UNANSWERED: { label: '⏱️ RIDECHECK: SEM RESPOSTA (45S)', bg: '#881337', color: '#fecdd3' },
};

export function SOSMonitor() {
  const { admin, token } = useAuth();
  const [activeTab, setActiveTab] = useState<'INCIDENTS' | 'BLOCKS'>('INCIDENTS');
  const [sosList, setSosList] = useState<SosAlertPayload[]>([]);
  const [selectedSos, setSelectedSos] = useState<SosAlertPayload | null>(null);
  const [filter, setFilter] = useState<'ACTIVE' | 'RESOLVED' | 'FALSE_ALARM'>('ACTIVE');
  const [loading, setLoading] = useState(true);
  const [soundMuted, setSoundMuted] = useState(false);
  const [resolvedNotes, setResolvedNotes] = useState('');

  const [blocksList, setBlocksList] = useState<UserBlockItem[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState(false);

  const lastAlertIdRef = useRef<string | null>(null);
  const { incomingSosAlert } = useAdminSocket(admin?.id, token || undefined);

  const playEmergencySiren = useCallback(() => {
    if (soundMuted) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      const now = ctx.currentTime;
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.linearRampToValueAtTime(980, now + 0.25);
      osc.frequency.linearRampToValueAtTime(680, now + 0.5);
      osc.frequency.linearRampToValueAtTime(980, now + 0.75);

      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.85);
      osc.onended = () => ctx.close().catch(() => {});
    } catch {
      // Ignora bloqueio antes da primeira interação
    }
  }, [soundMuted]);

  const fetchSosAlerts = useCallback(async () => {
    try {
      setLoading(true);
      const response = await api.get(`/admin/sos?status=${filter}`);
      const items = Array.isArray(response.data) ? response.data : [];
      setSosList(items);
      if (items.length > 0) {
        setSelectedSos(items[0]);
        setResolvedNotes(items[0].resolvedNotes || '');
      } else {
        setSelectedSos(null);
        setResolvedNotes('');
      }
    } catch (err) {
      console.error('Erro ao buscar alertas SOS:', err);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  const fetchBlocks = useCallback(async () => {
    try {
      setLoadingBlocks(true);
      const res = await api.get('/admin/safety/blocks');
      setBlocksList(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Erro ao carregar bloqueios de pareamento:', err);
    } finally {
      setLoadingBlocks(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'INCIDENTS') {
      fetchSosAlerts();
    } else {
      fetchBlocks();
    }
  }, [activeTab, fetchSosAlerts, fetchBlocks]);

  useEffect(() => {
    if (!incomingSosAlert || incomingSosAlert.id === lastAlertIdRef.current) return;
    lastAlertIdRef.current = incomingSosAlert.id;

    setActiveTab('INCIDENTS');
    if (filter === 'ACTIVE') {
      setSosList((prev) =>
        prev.some((item) => item.id === incomingSosAlert.id) ? prev : [incomingSosAlert, ...prev]
      );
    }
    setSelectedSos(incomingSosAlert);
    setResolvedNotes(incomingSosAlert.resolvedNotes || '');
    playEmergencySiren();
  }, [incomingSosAlert, filter, playEmergencySiren]);

  const generateAgencyLink = async (agencyType: 'POLICE' | 'HOSPITAL') => {
    const label = agencyType === 'POLICE' ? 'Policia POP (112)' : 'Hospital Central';
    try {
      const res = await api.post('/admin/emergency-access/generate', {
        agencyName: label,
        agencyType,
        expiresInHours: 168,
      });
      const url = res.data?.accessUrl;
      if (url) {
        await navigator.clipboard?.writeText(url).catch(() => {});
        window.prompt(`Link exclusivo de Radar em Tempo Real gerado para ${label} (válido por 7 dias):`, url);
      }
    } catch {
      alert('Erro ao gerar link exclusivo de emergência.');
    }
  };

  const handleUpdateStatus = async (id: string, status: 'RESOLVED' | 'FALSE_ALARM') => {
    const label = status === 'RESOLVED' ? 'RESOLVIDO' : 'FALSO ALARME';
    if (!window.confirm(`Confirmar encerramento deste chamado como ${label}?`)) return;

    try {
      await api.patch(`/admin/sos/${id}/status`, {
        status,
        resolvedNotes: resolvedNotes.trim() || undefined,
      });
      emergencySiren.stopContinuous();
      fetchSosAlerts();
    } catch {
      alert('Erro ao atualizar status do incidente.');
    }
  };

  const handleRemoveBlock = async (blockId: string) => {
    if (!window.confirm('Deseja desfazer este bloqueio pessoal e voltar a permitir o pareamento entre ambos?')) return;
    try {
      await api.delete(`/admin/safety/blocks/${blockId}`);
      setBlocksList((prev) => prev.filter((b) => b.id !== blockId));
    } catch {
      alert('Erro ao remover bloqueio pessoal.');
    }
  };

  const getAudioSource = (url: string) => {
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    return `${BASE_SERVER_URL}${url.startsWith('/') ? '' : '/'}${url}`;
  };

  const getTypeBadge = (alertType?: string) => {
    return ALERT_TYPE_META[alertType || 'MANUAL_SOS'] || {
      label: `🛡️ ${alertType || 'ALERTA DE SEGURANÇA'}`,
      bg: '#1e3a8a',
      color: '#dbeafe',
    };
  };

  return (
    <div className="sos-container">
      <header className="sos-header" style={{ flexWrap: 'wrap', gap: '14px' }}>
        <div>
          <h1>🚨 Central de Segurança, SOS & RideCheck</h1>
          <p>Monitoramento proativo em tempo real, resposta a desvios de rota e bloqueios de pareamento</p>
        </div>

        <div className="sos-filters" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setActiveTab('INCIDENTS')}
            className={activeTab === 'INCIDENTS' ? 'active danger' : ''}
          >
            🚨 Alertas SOS & RideCheck
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('BLOCKS')}
            className={activeTab === 'BLOCKS' ? 'active' : ''}
          >
            🛡️ Bloqueios Pessoais ({blocksList.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSoundMuted((prev) => {
                const next = !prev;
                if (next) emergencySiren.stopContinuous();
                return next;
              });
            }}
            style={{
              backgroundColor: soundMuted ? '#fef2f2' : '#ecfdf5',
              color: soundMuted ? '#dc2626' : '#059669',
              border: `1px solid ${soundMuted ? '#fecaca' : '#a7f3d0'}`,
              fontWeight: 700,
            }}
          >
            {soundMuted ? '🔇 Sirene Silenciada' : '🔊 Sirene Ativa'}
          </button>
          <button type="button" onClick={() => generateAgencyLink('POLICE')} style={{ backgroundColor: '#1E3A8A', color: '#FFF', fontWeight: 700 }}>
            🚓 Link Polícia
          </button>
          <button type="button" onClick={() => generateAgencyLink('HOSPITAL')} style={{ backgroundColor: '#065F46', color: '#FFF', fontWeight: 700 }}>
            🏥 Link Hospital
          </button>
          <button
            type="button"
            onClick={() => {
              emergencySiren.playPulse();
              playEmergencySiren();
            }}
          >
            🔔 Testar Som
          </button>
        </div>
      </header>

      {activeTab === 'BLOCKS' ? (
        <div className="sos-detail-card">
          <div className="sos-detail-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h2>🛡️ Bloqueios Individuais de Pareamento (Passageiro ↔ Motorista)</h2>
              <p style={{ color: '#94a3b8', margin: '4px 0 0 0', fontSize: '14px' }}>
                Quando um usuário marca "Não viajar mais com esta pessoa", o motorista continua trabalhando normalmente para outros clientes — apenas o pareamento entre os dois é bloqueado.
              </p>
            </div>
            <button type="button" className="btn btn-call" onClick={fetchBlocks}>
              🔄 Atualizar Lista
            </button>
          </div>

          {loadingBlocks ? (
            <p className="empty-state">Carregando bloqueios ativos...</p>
          ) : blocksList.length === 0 ? (
            <p className="empty-state">Nenhum bloqueio pessoal registrado no momento.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #334155', textAlign: 'left', color: '#94a3b8' }}>
                    <th style={{ padding: '12px' }}>Solicitante do Bloqueio</th>
                    <th style={{ padding: '12px' }}>Usuário Bloqueado</th>
                    <th style={{ padding: '12px' }}>Motivo / Observação</th>
                    <th style={{ padding: '12px' }}>Data</th>
                    <th style={{ padding: '12px', textAlign: 'right' }}>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {blocksList.map((blk) => (
                    <tr key={blk.id} style={{ borderBottom: '1px solid #1e293b' }}>
                      <td style={{ padding: '12px' }}>
                        <strong>{blk.blockerInfo?.fullName || blk.blockerId.slice(0, 8)}</strong>
                        <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                          {blk.blockerType === 'PASSENGER' ? 'Passageiro' : 'Motorista'} • {blk.blockerInfo?.phone || 'N/A'}
                        </div>
                      </td>
                      <td style={{ padding: '12px' }}>
                        <strong>{blk.blockedInfo?.fullName || blk.blockedId.slice(0, 8)}</strong>
                        <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                          {blk.blockedType === 'DRIVER' ? `Motorista (${blk.blockedInfo?.vehiclePlate || 'Sem placa'})` : 'Passageiro'} • {blk.blockedInfo?.phone || 'N/A'}
                        </div>
                      </td>
                      <td style={{ padding: '12px', color: '#cbd5e1' }}>{blk.reason || 'Preferência pessoal após corrida'}</td>
                      <td style={{ padding: '12px', color: '#94a3b8' }}>{new Date(blk.updatedAt).toLocaleString()}</td>
                      <td style={{ padding: '12px', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn btn-false-alarm"
                          style={{ padding: '6px 12px', fontSize: '12px' }}
                          onClick={() => handleRemoveBlock(blk.id)}
                        >
                          Desbloquear Pareamento
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="sos-filters" style={{ marginBottom: '16px', display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className={filter === 'ACTIVE' ? 'active danger' : ''}
              onClick={() => setFilter('ACTIVE')}
            >
              Ativos
            </button>
            <button
              type="button"
              className={filter === 'RESOLVED' ? 'active' : ''}
              onClick={() => setFilter('RESOLVED')}
            >
              Resolvidos
            </button>
            <button
              type="button"
              className={filter === 'FALSE_ALARM' ? 'active' : ''}
              onClick={() => setFilter('FALSE_ALARM')}
            >
              Falsos Alarmes
            </button>
          </div>

          <div className="sos-content">
            <div className="sos-list-panel">
              {loading ? (
                <p className="empty-state">Carregando chamados de segurança...</p>
              ) : sosList.length === 0 ? (
                <p className="empty-state">Nenhum incidente cadastrado neste status.</p>
              ) : (
                sosList.map((sos) => {
                  const badge = getTypeBadge(sos.alertType);
                  return (
                    <div
                      key={sos.id}
                      className={`sos-card ${selectedSos?.id === sos.id ? 'selected' : ''} ${sos.status.toLowerCase()}`}
                      onClick={() => {
                        setSelectedSos(sos);
                        setResolvedNotes(sos.resolvedNotes || '');
                      }}
                    >
                      <div style={{ marginBottom: '8px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            fontWeight: 800,
                            backgroundColor: badge.bg,
                            color: badge.color,
                          }}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <div className="sos-card-badge">
                        <span>{sos.userType === 'PASSENGER' ? 'PASSAGEIRO' : 'MOTORISTA'}</span>
                        <span className="sos-time">{new Date(sos.createdAt).toLocaleTimeString()}</span>
                      </div>
                      <h3 style={{ margin: '6px 0' }}>{sos.passenger?.fullName || sos.driver?.fullName || 'Usuário Não Identificado'}</h3>
                      <p style={{ margin: 0, fontSize: '13px', color: '#94a3b8' }}>
                        📍 {sos.lat?.toFixed(5) || '0.00000'}, {sos.lng?.toFixed(5) || '0.00000'}
                      </p>
                    </div>
                  );
                })
              )}
            </div>

            <div className="sos-detail-panel">
              {selectedSos ? (
                <div className="sos-detail-card">
                  <div className="sos-detail-header" style={{ flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '4px 10px',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontWeight: 800,
                          marginBottom: '6px',
                          backgroundColor: getTypeBadge(selectedSos.alertType).bg,
                          color: getTypeBadge(selectedSos.alertType).color,
                        }}
                      >
                        {getTypeBadge(selectedSos.alertType).label}
                      </span>
                      <h2 style={{ margin: 0 }}>Detalhes do Chamado #{selectedSos.id.substring(0, 8)}</h2>
                    </div>
                    <span className={`status-pill ${selectedSos.status.toLowerCase()}`}>
                      {selectedSos.status}
                    </span>
                  </div>

                  {selectedSos.details && (
                    <div
                      style={{
                        backgroundColor: '#1e1b4b',
                        border: '1px solid #4338ca',
                        borderRadius: '10px',
                        padding: '12px 16px',
                        color: '#e0e7ff',
                        fontSize: '14px',
                      }}
                    >
                      <strong>📡 Telemetria / Detalhes do RideCheck:</strong> {selectedSos.details}
                    </div>
                  )}

                  <div className="sos-grid">
                    <div className="info-box">
                      <label style={{ color: '#94a3b8', fontSize: '12px', fontWeight: 700 }}>Vítima / Solicitante</label>
                      <p><strong>Nome:</strong> {selectedSos.passenger?.fullName || selectedSos.driver?.fullName || 'N/A'}</p>
                      <p><strong>Telefone:</strong> {selectedSos.passenger?.phone || selectedSos.driver?.phone || 'N/A'}</p>
                      <p><strong>Perfil:</strong> {selectedSos.userType}</p>
                    </div>

                    {selectedSos.driver && (
                      <div className="info-box">
                        <label style={{ color: '#94a3b8', fontSize: '12px', fontWeight: 700 }}>Dados do Veículo / Motorista</label>
                        <p><strong>Motorista:</strong> {selectedSos.driver.fullName}</p>
                        <p><strong>Telefone:</strong> {selectedSos.driver.phone || 'N/A'}</p>
                        <p><strong>Matrícula/Placa:</strong> {selectedSos.driver.vehiclePlate || 'N/A'}</p>
                      </div>
                    )}
                  </div>

                  {selectedSos.audioUrl && (
                    <div className="audio-player-box">
                      <label>🔊 Gravação de Segurança do Ambiente:</label>
                      <audio controls src={getAudioSource(selectedSos.audioUrl)} style={{ width: '100%', marginTop: '8px' }} />
                    </div>
                  )}

                  <div className="map-preview">
                    <iframe
                      title="GPS Location"
                      width="100%"
                      height="250"
                      frameBorder="0"
                      src={`https://maps.google.com/maps?q=${selectedSos.lat},${selectedSos.lng}&z=15&output=embed`}
                    />
                  </div>

                  <div className="info-box">
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#cbd5e1', marginBottom: '6px' }}>
                      📝 Relatório / Observações do Operador (Auditoria)
                    </label>
                    <input
                      type="text"
                      value={resolvedNotes}
                      onChange={(e) => setResolvedNotes(e.target.value)}
                      placeholder="Ex: Contato telefônico realizado com o passageiro; tudo sob controle."
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        borderRadius: '8px',
                        border: '1px solid #334155',
                        backgroundColor: '#1e293b',
                        color: '#f8fafc',
                      }}
                    />
                  </div>

                  <div className="sos-actions">
                    <a
                      href={`tel:${selectedSos.passenger?.phone || selectedSos.driver?.phone}`}
                      className="btn btn-call"
                    >
                      📞 Ligar para o Usuário
                    </a>
                    <a
                      href="tel:112"
                      className="btn btn-police"
                    >
                      🚓 Acionar Polícia POP (112)
                    </a>

                    {selectedSos.status === 'ACTIVE' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-resolve"
                          onClick={() => handleUpdateStatus(selectedSos.id, 'RESOLVED')}
                        >
                          ✅ Resolver Incidente
                        </button>
                        <button
                          type="button"
                          className="btn btn-false-alarm"
                          onClick={() => handleUpdateStatus(selectedSos.id, 'FALSE_ALARM')}
                        >
                          ⚠️ Falso Alarme
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div className="empty-detail">
                  <p>Selecione um alerta à esquerda para abrir a sala de controle.</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}