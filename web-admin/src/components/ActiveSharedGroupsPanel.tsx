import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';
import { adminSocket } from '../services/adminSocket';
import { Users, RefreshCw } from 'lucide-react';

interface ActiveSharedRide {
  rideId: string;
  stopOrder: number;
  status: string;
  seatsRequested: number;
  priceXof: number;
  paymentMethod: string;
  passengerName: string;
  originAddress?: string;
  destinationAddress?: string;
}

interface ActiveSharedGroup {
  id: string;
  driverId: string;
  vehicleType: string;
  status: string;
  maxSeats: number;
  seatsOccupied: number;
  availableSeats: number;
  acceptingMore: boolean;
  passengerCount: number;
  rides: ActiveSharedRide[];
}

const icon = (Comp: any, props: any) => React.createElement(Comp, props);

function fmtXof(v: number): string {
  return `${Math.round(Number(v || 0)).toLocaleString('pt-GW')} XOF`;
}

function statusPillStyle(status: string): { label: string; bg: string; fg: string } {
  switch (String(status || '').toUpperCase()) {
    case 'ARRIVED':
      return { label: 'No local', bg: '#dbeafe', fg: '#1d4ed8' };
    case 'IN_PROGRESS':
      return { label: 'A bordo', bg: '#d1fae5', fg: '#047857' };
    default:
      return { label: 'A caminho', bg: '#fef3c7', fg: '#b45309' };
  }
}

export function ActiveSharedGroupsPanel() {
  const [groups, setGroups] = useState<ActiveSharedGroup[]>([]);
  const [loading, setLoading] = useState(false);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/admin/shared-groups/active');
      if (res?.data?.success && Array.isArray(res.data.groups)) {
        setGroups(res.data.groups);
      }
    } catch {
      // Silencioso para não bloquear a tela principal de corridas
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGroups();
    const onSharedUpdate = () => {
      loadGroups();
    };
    adminSocket.on('admin:shared_group_updated', onSharedUpdate);
    return () => {
      adminSocket.off('admin:shared_group_updated', onSharedUpdate);
    };
  }, [loadGroups]);

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #ddd6fe',
        borderRadius: 14,
        padding: 16,
        marginBottom: 18,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: groups.length > 0 ? 12 : 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 32, height: 32, borderRadius: 10, background: '#ede9fe', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {icon(Users, { size: 17, color: '#6d28d9' })}
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 14, color: '#0f172a' }}>
              Grupos Partilhados Ativos ({groups.length})
            </div>
            <div style={{ fontSize: 12, color: '#64748b' }}>
              {groups.length === 0
                ? 'Nenhum grupo partilhado em andamento neste momento.'
                : 'Acompanhamento em tempo real de lotação e passageiros por veículo.'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={loadGroups}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '7px 12px',
            borderRadius: 8,
            border: '1px solid #ddd6fe',
            background: '#f5f3ff',
            color: '#5b21b6',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {icon(RefreshCw, { size: 14 })}
          <span>{loading ? 'Atualizando...' : 'Atualizar'}</span>
        </button>
      </div>

      {groups.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 12 }}>
          {groups.map((g) => (
            <div
              key={g.id}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 12,
                padding: 12,
                background: '#f8fafc',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div>
                  <span style={{ fontSize: 12, fontWeight: 800, color: '#5b21b6' }}>
                    {g.vehicleType} • {g.seatsOccupied}/{g.maxSeats} lugares
                  </span>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    Grupo {g.id.slice(0, 8)} • Driver {g.driverId.slice(0, 8)}
                  </div>
                </div>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: g.acceptingMore ? '#d1fae5' : '#fef3c7',
                    color: g.acceptingMore ? '#065f46' : '#92400e',
                  }}
                >
                  {g.acceptingMore ? 'Aceitando +' : 'Pausado'}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {g.rides.map((r) => {
                  const st = statusPillStyle(r.status);
                  return (
                    <div
                      key={r.rideId}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 8,
                        padding: '7px 9px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          #{r.stopOrder} {r.passengerName} ({r.seatsRequested}l)
                        </div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>
                          {r.paymentMethod} • {fmtXof(r.priceXof)}
                        </div>
                      </div>
                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: 10,
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: 6,
                          background: st.bg,
                          color: st.fg,
                        }}
                      >
                        {st.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}