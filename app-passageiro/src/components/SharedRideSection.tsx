import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export interface SharedRidePolicy {
  enabled: boolean;
  discountPercent: number;
  maxSeatsPerBooking: number;
  maxPickupDetourKm: number;
  maxDetourMinutes: number;
  waitLimitMinutes: number;
  allowedCategories: string[];
}

export interface SharedCoPassengerItem {
  firstName: string;
  seatsRequested: number;
  status: 'ACCEPTED' | 'ARRIVED' | 'IN_PROGRESS' | string;
}

export interface PassengerSharedSummary {
  sharedGroupId: string;
  status: 'OPEN' | 'FULL' | 'COMPLETED' | 'CANCELLED' | string;
  maxSeats: number;
  seatsOccupied: number;
  availableSeats: number;
  acceptingMore: boolean;
  mySeats: number;
  waitLimitMinutes: number;
  coPassengers: SharedCoPassengerItem[];
}

export function normalizeCategoryForShared(vehicleType: string): string {
  const raw = String(vehicleType || '').toUpperCase().replace(/-/g, '_');
  if (raw === 'MOTO_CAR') return 'MOTO_CARRO';
  return raw;
}

export function computeClientSharedPreview(
  soloPriceXof: number,
  seats: number,
  discountPercent: number
): { pricePerSeatXof: number; totalPriceXof: number; savingsXof: number; appliedDiscountPercent: number } {
  const baseSolo = Math.max(0, Math.round(Number(soloPriceXof || 0)));
  const safeSeats = Math.max(1, Math.min(4, Math.floor(Number(seats || 1))));
  const disc = Math.min(60, Math.max(5, Number(discountPercent || 35)));
  const rawPerSeat = baseSolo * (1 - disc / 100);
  const pricePerSeatXof = Math.max(50, Math.round(rawPerSeat / 10) * 10);
  const rawTotal = pricePerSeatXof * safeSeats;
  const totalPriceXof = baseSolo > 0 ? Math.min(baseSolo, rawTotal) : rawTotal;
  const savingsXof = Math.max(0, baseSolo - totalPriceXof);
  return {
    pricePerSeatXof,
    totalPriceXof,
    savingsXof,
    appliedDiscountPercent: disc,
  };
}

function fmtXof(v: number): string {
  return Math.round(Number(v || 0))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function statusLabel(status: string): { label: string; bg: string; fg: string } {
  const s = String(status || '').toUpperCase();
  if (s === 'ARRIVED') return { label: 'No local', bg: 'rgba(59, 130, 246, 0.22)', fg: '#93C5FD' };
  if (s === 'IN_PROGRESS') return { label: 'A bordo', bg: 'rgba(16, 185, 129, 0.22)', fg: '#6EE7B7' };
  return { label: 'A caminho', bg: 'rgba(234, 179, 8, 0.22)', fg: '#FDE047' };
}

interface SharedRideSelectorProps {
  policy: SharedRidePolicy | null;
  vehicleType: string;
  soloPriceXof: number;
  isShared: boolean;
  seatsRequested: number;
  onChangeMode: (shared: boolean) => void;
  onChangeSeats: (seats: number) => void;
}

export const SharedRideSelector: React.FC<SharedRideSelectorProps> = ({
  policy,
  vehicleType,
  soloPriceXof,
  isShared,
  seatsRequested,
  onChangeMode,
  onChangeSeats,
}) => {
  if (!policy || !policy.enabled) return null;

  const cat = normalizeCategoryForShared(vehicleType);
  if (cat === 'MOTO') {
    return (
      <View style={styles.unavailableBox}>
        <Ionicons name="information-circle-outline" size={16} color="#94A3B8" />
        <Text style={styles.unavailableText}>
          Corridas de moto são sempre individuais por segurança.
        </Text>
      </View>
    );
  }
  const allowed = Array.isArray(policy.allowedCategories)
    ? policy.allowedCategories.map((c) => normalizeCategoryForShared(c))
    : [];
  if (!allowed.includes(cat)) return null;

  const maxSeats = Math.max(1, Math.min(4, Number(policy.maxSeatsPerBooking || 2)));
  const preview = computeClientSharedPreview(soloPriceXof, seatsRequested, policy.discountPercent);
  const soloTotal = Math.max(0, Math.round(soloPriceXof));

  return (
    <View style={styles.selectorContainer}>
      <View style={styles.selectorHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="people" size={16} color="#C4B5FD" />
          <Text style={styles.selectorTitle}>Modalidade da Viagem</Text>
        </View>
        <View style={styles.discountBadge}>
          <Text style={styles.discountBadgeText}>-{Math.round(policy.discountPercent)}% na partilhada</Text>
        </View>
      </View>

      <View style={styles.modeRow}>
        <TouchableOpacity
          style={[styles.modeBtn, !isShared && styles.modeBtnSoloActive]}
          onPress={() => onChangeMode(false)}
          activeOpacity={0.85}
        >
          <Ionicons name="person" size={16} color={!isShared ? '#0F172A' : '#CBD5E1'} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.modeBtnTitle, !isShared && { color: '#0F172A' }]}>Individual</Text>
            <Text style={[styles.modeBtnSub, !isShared && { color: '#334155' }]}>
              {soloTotal > 0 ? `${fmtXof(soloTotal)} XOF` : 'Exclusiva'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.modeBtn, isShared && styles.modeBtnSharedActive]}
          onPress={() => onChangeMode(true)}
          activeOpacity={0.85}
        >
          <Ionicons name="people" size={16} color={isShared ? '#FFFFFF' : '#C4B5FD'} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.modeBtnTitle, isShared && { color: '#FFFFFF' }]}>Partilhada</Text>
            <Text style={[styles.modeBtnSub, isShared && { color: '#EDE9FE' }]}>
              {preview.pricePerSeatXof > 0 ? `${fmtXof(preview.pricePerSeatXof)} XOF/lugar` : `-${Math.round(policy.discountPercent)}%`}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      {isShared && (
        <View style={styles.sharedDetailsBox}>
          <View style={styles.seatsRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.seatsLabel}>Quantos lugares precisa?</Text>
              <Text style={styles.seatsHint}>
                Máximo {maxSeats} {maxSeats === 1 ? 'lugar' : 'lugares'} por pedido
              </Text>
            </View>
            <View style={styles.stepper}>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => onChangeSeats(Math.max(1, seatsRequested - 1))}
                disabled={seatsRequested <= 1}
              >
                <Ionicons name="remove" size={16} color={seatsRequested <= 1 ? '#475569' : '#FFFFFF'} />
              </TouchableOpacity>
              <Text style={styles.stepVal}>{seatsRequested}</Text>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => onChangeSeats(Math.min(maxSeats, seatsRequested + 1))}
                disabled={seatsRequested >= maxSeats}
              >
                <Ionicons name="add" size={16} color={seatsRequested >= maxSeats ? '#475569' : '#FFFFFF'} />
              </TouchableOpacity>
            </View>
          </View>

          {soloTotal > 0 && (
            <View style={styles.priceSummaryRow}>
              <Text style={styles.priceSummaryLabel}>
                Total estimado ({seatsRequested} {seatsRequested === 1 ? 'lugar' : 'lugares'}):
              </Text>
              <Text style={styles.priceSummaryVal}>{fmtXof(preview.totalPriceXof)} XOF</Text>
            </View>
          )}
          {preview.savingsXof > 0 && (
            <Text style={styles.savingsText}>
              Você economiza ~{fmtXof(preview.savingsXof)} XOF em relação ao trajeto individual.
            </Text>
          )}
          {soloTotal > 0 && preview.savingsXof === 0 && seatsRequested > 1 && (
            <Text style={styles.capNote}>
              Teto aplicado: você nunca paga mais do que a corrida individual ({fmtXof(soloTotal)} XOF).
            </Text>
          )}
          <Text style={styles.waitNote}>
            Pode haver espera de até {policy.waitLimitMinutes} min para embarcar outros passageiros na mesma rota. Você paga apenas os seus lugares.
          </Text>
        </View>
      )}
    </View>
  );
};

interface SharedRideActiveCardProps {
  summary: PassengerSharedSummary;
}

export const SharedRideActiveCard: React.FC<SharedRideActiveCardProps> = ({ summary }) => {
  const occupied = Math.max(0, Number(summary.seatsOccupied || 0));
  const maxSeats = Math.max(1, Number(summary.maxSeats || 4));
  const co = Array.isArray(summary.coPassengers) ? summary.coPassengers : [];

  return (
    <View style={styles.activeCard}>
      <View style={styles.activeHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="people" size={15} color="#C4B5FD" />
          <Text style={styles.activeTitle}>VIAGEM PARTILHADA</Text>
        </View>
        <View style={styles.occupancyPill}>
          <Text style={styles.occupancyPillText}>
            {occupied}/{maxSeats} lugares
          </Text>
        </View>
      </View>

      <Text style={styles.activeSub}>
        Seus lugares: {summary.mySeats || 1} •{' '}
        {summary.acceptingMore && occupied < maxSeats
          ? 'Motorista pode embarcar outros na rota'
          : 'Sem novos embarques previstos'}
      </Text>

      {co.length === 0 ? (
        <Text style={styles.emptyCoText}>
          Por enquanto só você está nesta viagem. Avisaremos se outro passageiro entrar na rota.
        </Text>
      ) : (
        <View style={styles.coList}>
          {co.map((p, idx) => {
            const st = statusLabel(p.status);
            return (
              <View key={`copax-${idx}`} style={styles.coRow}>
                <View style={styles.coAvatar}>
                  <Ionicons name="person" size={12} color="#DDD6FE" />
                </View>
                <Text style={styles.coName} numberOfLines={1}>
                  {p.firstName} ({p.seatsRequested} {p.seatsRequested === 1 ? 'lugar' : 'lugares'})
                </Text>
                <View style={[styles.coStatusBadge, { backgroundColor: st.bg }]}>
                  <Text style={[styles.coStatusText, { color: st.fg }]}>{st.label}</Text>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  unavailableBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0F172A',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  unavailableText: {
    color: '#94A3B8',
    fontSize: 12,
    flex: 1,
  },
  selectorContainer: {
    backgroundColor: '#141830',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.38)',
    borderRadius: 16,
    padding: 12,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  selectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  selectorTitle: {
    color: '#F5F3FF',
    fontSize: 13,
    fontWeight: '800',
  },
  discountBadge: {
    backgroundColor: '#5B21B6',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  discountBadgeText: {
    color: '#EDE9FE',
    fontSize: 10,
    fontWeight: '800',
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
  },
  modeBtnSoloActive: {
    backgroundColor: '#EAB308',
    borderColor: '#FACC15',
  },
  modeBtnSharedActive: {
    backgroundColor: '#7C3AED',
    borderColor: '#A78BFA',
  },
  modeBtnTitle: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '800',
  },
  modeBtnSub: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 1,
  },
  sharedDetailsBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(167, 139, 250, 0.25)',
  },
  seatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  seatsLabel: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
  },
  seatsHint: {
    color: '#C4B5FD',
    fontSize: 10,
    marginTop: 1,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0B1220',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.4)',
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 10,
  },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: '#4C1D95',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepVal: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
    minWidth: 18,
    textAlign: 'center',
  },
  priceSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  priceSummaryLabel: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
  priceSummaryVal: {
    color: '#FACC15',
    fontSize: 14,
    fontWeight: '900',
  },
  savingsText: {
    color: '#6EE7B7',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 3,
  },
  capNote: {
    color: '#FDE047',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 3,
    lineHeight: 15,
  },
  waitNote: {
    color: '#CBD5E1',
    fontSize: 10,
    marginTop: 6,
    lineHeight: 14,
  },
  activeCard: {
    backgroundColor: '#1B1636',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.48)',
    borderRadius: 14,
    padding: 10,
    marginTop: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 4,
  },
  activeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  activeTitle: {
    color: '#DDD6FE',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  occupancyPill: {
    backgroundColor: '#6D28D9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  occupancyPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  activeSub: {
    color: '#E2E8F0',
    fontSize: 11,
    marginBottom: 6,
  },
  emptyCoText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontStyle: 'italic',
  },
  coList: {
    gap: 6,
  },
  coRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 8,
  },
  coAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#4C1D95',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coName: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  coStatusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  coStatusText: {
    fontSize: 10,
    fontWeight: '800',
  },
});