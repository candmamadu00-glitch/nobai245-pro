import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export interface SharedOfferInfo {
  isAddingToGroup: boolean;
  seatsRequested: number;
  currentOccupied: number;
  maxSeats: number;
  pickupDetourKm?: number;
  bearingDiffDeg?: number;
}

export interface SharedRidePassengerItem {
  rideId: string;
  stopOrder: number;
  status: 'ACCEPTED' | 'ARRIVED' | 'IN_PROGRESS' | string;
  seatsRequested: number;
  sharedDiscountPercent: number;
  priceXof: number;
  paymentMethod: string;
  originAddress?: string;
  originLat: number;
  originLng: number;
  destinationAddress?: string;
  destinationLat: number;
  destinationLng: number;
  referencePoint?: string;
  hasStartPin: boolean;
  passengerId: string;
  passengerName: string;
  passengerFirstName: string;
  passengerPhoto?: string | null;
  passengerRating: number;
  passengerPhone?: string | null;
}

export interface SharedGroupPayload {
  id: string;
  driverId: string;
  vehicleType: string;
  status: 'OPEN' | 'FULL' | 'COMPLETED' | 'CANCELLED' | string;
  maxSeats: number;
  seatsOccupied: number;
  availableSeats: number;
  acceptingMore: boolean;
  passengerCount: number;
  rides: SharedRidePassengerItem[];
}

function fmtXof(val?: number): string {
  const n = Math.round(Number(val || 0));
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function getPaymentTag(method: string): { label: string; isCash: boolean } {
  const m = String(method || 'CASH').toUpperCase();
  if (m === 'CASH') return { label: 'Dinheiro', isCash: true };
  if (m === 'ORANGE_MONEY') return { label: 'Pago (Orange)', isCash: false };
  if (m === 'MTN_MOMO' || m === 'TELECEL' || m === 'TELECEL_MOMO') {
    return { label: 'Pago (MTN/Telecel)', isCash: false };
  }
  if (m === 'CORPORATE' || m === 'CORPORATE_B2B') {
    return { label: 'Corporativo B2B', isCash: false };
  }
  return { label: 'Pago online', isCash: false };
}

function getStatusMeta(status: string): { label: string; bg: string; fg: string } {
  switch (String(status || '').toUpperCase()) {
    case 'ARRIVED':
      return { label: 'No local', bg: 'rgba(56, 189, 248, 0.16)', fg: '#7DD3FC' };
    case 'IN_PROGRESS':
      return { label: 'A bordo', bg: 'rgba(16, 185, 129, 0.18)', fg: '#34D399' };
    default:
      return { label: 'A caminho', bg: 'rgba(245, 158, 11, 0.18)', fg: '#FBBF24' };
  }
}

interface SharedOfferBadgeProps {
  sharedInfo?: SharedOfferInfo | null;
  seatsRequested?: number;
  discountPercent?: number;
}

export const SharedOfferBadge: React.FC<SharedOfferBadgeProps> = ({
  sharedInfo,
  seatsRequested = 1,
  discountPercent = 0,
}) => {
  const req = Math.max(1, Number(sharedInfo?.seatsRequested || seatsRequested || 1));
  const occupied = Math.max(0, Number(sharedInfo?.currentOccupied || 0));
  const maxSeats = Math.max(req, Number(sharedInfo?.maxSeats || 4));
  const nextOccupied = Math.min(maxSeats, occupied + req);
  const detourKm = Number(sharedInfo?.pickupDetourKm || 0);

  return (
    <View style={styles.offerBadgeWrap}>
      <View style={styles.offerTopRow}>
        <View style={styles.offerPill}>
          <Ionicons name="people" size={14} color="#FFFFFF" />
          <Text style={styles.offerPillText}>
            PARTILHADA • +{req} {req === 1 ? 'LUGAR' : 'LUGARES'}
          </Text>
        </View>
        {discountPercent > 0 && (
          <Text style={styles.offerDiscountText}>Tarifa -{Math.round(discountPercent)}%</Text>
        )}
      </View>

      <Text style={styles.offerSubText}>
        {sharedInfo?.isAddingToGroup
          ? `Adicionar ao grupo atual (${occupied}/${maxSeats} → ${nextOccupied}/${maxSeats} lugares)`
          : `Inicia grupo partilhado (até ${maxSeats} lugares no veículo)`}
        {detourKm > 0 ? ` • Embarque a ~${detourKm.toFixed(1)} km` : ''}
      </Text>
      <Text style={styles.offerHintText}>
        Cobrança e PIN individuais para cada passageiro.
      </Text>
    </View>
  );
};

interface SharedRideGroupPanelProps {
  group: SharedGroupPayload;
  selectedRideId: string | null;
  isLoading: boolean;
  isToggling: boolean;
  onSelectRide: (item: SharedRidePassengerItem) => void;
  onToggleAccepting: () => void;
  onActionRide: (item: SharedRidePassengerItem, action: 'ARRIVED' | 'START' | 'FINISH') => void;
  onChatRide: (item: SharedRidePassengerItem) => void;
  onCallRide: (item: SharedRidePassengerItem) => void;
  onCancelRide: (item: SharedRidePassengerItem) => void;
}

export const SharedRideGroupPanel: React.FC<SharedRideGroupPanelProps> = ({
  group,
  selectedRideId,
  isLoading,
  isToggling,
  onSelectRide,
  onToggleAccepting,
  onActionRide,
  onChatRide,
  onCallRide,
  onCancelRide,
}) => {
  const maxSeats = Math.max(1, Number(group.maxSeats || 4));
  const occupied = Math.max(0, Number(group.seatsOccupied || 0));
  const free = Math.max(0, maxSeats - occupied);

  return (
    <View style={styles.panelContainer}>
      <View style={styles.panelHeader}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="people" size={16} color="#34D399" />
            <Text style={styles.panelTitle}>VIAGEM PARTILHADA</Text>
          </View>
          <Text style={styles.occupancyText}>
            {occupied}/{maxSeats} lugares ocupados • {free} {free === 1 ? 'livre' : 'livres'}
          </Text>
        </View>

        <TouchableOpacity
          style={[
            styles.toggleBtn,
            group.acceptingMore ? styles.toggleBtnOn : styles.toggleBtnOff,
          ]}
          onPress={onToggleAccepting}
          disabled={isToggling}
          activeOpacity={0.85}
        >
          {isToggling ? (
            <ActivityIndicator size="small" color={group.acceptingMore ? '#34D399' : '#FBBF24'} />
          ) : (
            <>
              <Ionicons
                name={group.acceptingMore ? 'add-circle' : 'pause-circle'}
                size={15}
                color={group.acceptingMore ? '#34D399' : '#FBBF24'}
              />
              <Text
                style={[
                  styles.toggleBtnText,
                  { color: group.acceptingMore ? '#065F46' : '#92400E' },
                ]}
              >
                {group.acceptingMore ? 'Aceitando +' : 'Pausado'}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {maxSeats <= 8 && (
        <View style={styles.seatBarRow}>
          {Array.from({ length: maxSeats }).map((_, idx) => {
            const filled = idx < occupied;
            return (
              <View
                key={`seat-${idx}`}
                style={[styles.seatDot, filled ? styles.seatDotFilled : styles.seatDotEmpty]}
              >
                <Ionicons
                  name="person"
                  size={12}
                  color={filled ? '#05221B' : '#64748B'}
                />
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.ridersList}>
        {group.rides.map((item, idx) => {
          const isSelected = selectedRideId === item.rideId;
          const statusMeta = getStatusMeta(item.status);
          const payMeta = getPaymentTag(item.paymentMethod);

          return (
            <TouchableOpacity
              key={item.rideId}
              style={[styles.riderCard, isSelected && styles.riderCardSelected]}
              onPress={() => onSelectRide(item)}
              activeOpacity={0.92}
            >
              <View style={styles.riderTopRow}>
                <View style={styles.orderCircle}>
                  <Text style={styles.orderCircleText}>{item.stopOrder || idx + 1}</Text>
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.riderName} numberOfLines={1}>
                    {item.passengerName || item.passengerFirstName}
                  </Text>
                  <View style={styles.metaChipsRow}>
                    <View style={[styles.chip, { backgroundColor: statusMeta.bg }]}>
                      <Text style={[styles.chipText, { color: statusMeta.fg }]}>{statusMeta.label}</Text>
                    </View>
                    <View style={[styles.chip, { backgroundColor: 'rgba(124, 58, 237, 0.22)' }]}>
                      <Text style={[styles.chipText, { color: '#C4B5FD' }]}>
                        {item.seatsRequested} {item.seatsRequested === 1 ? 'lugar' : 'lugares'}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.chip,
                        { backgroundColor: payMeta.isCash ? 'rgba(245, 158, 11, 0.16)' : 'rgba(16, 185, 129, 0.16)' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: payMeta.isCash ? '#FBBF24' : '#34D399' },
                        ]}
                      >
                        {payMeta.label} • {fmtXof(item.priceXof)} XOF
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              <View style={styles.riderAddrBox}>
                <Text style={styles.riderAddrLine} numberOfLines={1}>
                  <Text style={{ color: '#34D399', fontWeight: '800' }}>E: </Text>
                  {item.originAddress || 'Embarque'}
                </Text>
                <Text style={styles.riderAddrLine} numberOfLines={1}>
                  <Text style={{ color: '#F87171', fontWeight: '800' }}>D: </Text>
                  {item.destinationAddress || 'Destino'}
                </Text>
              </View>

              <View style={styles.riderMiniActions}>
                <TouchableOpacity
                  style={styles.miniBtn}
                  onPress={() => onChatRide(item)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={14} color="#E2E8F0" />
                  <Text style={styles.miniBtnText}>Chat</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.miniBtn}
                  onPress={() => onCallRide(item)}
                  activeOpacity={0.8}
                >
                  <Ionicons name="call-outline" size={14} color="#34D399" />
                  <Text style={[styles.miniBtnText, { color: '#34D399' }]}>Ligar</Text>
                </TouchableOpacity>
                {item.status !== 'IN_PROGRESS' && (
                  <TouchableOpacity
                    style={[styles.miniBtn, { borderColor: 'rgba(239, 68, 68, 0.38)', backgroundColor: 'rgba(239, 68, 68, 0.12)' }]}
                    onPress={() => onCancelRide(item)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="close-circle-outline" size={14} color="#F87171" />
                    <Text style={[styles.miniBtnText, { color: '#F87171' }]}>Cancelar</Text>
                  </TouchableOpacity>
                )}
              </View>

              {item.status === 'ACCEPTED' && (
                <TouchableOpacity
                  style={[styles.riderPrimaryBtn, { backgroundColor: '#00A87E' }, isLoading && { opacity: 0.7 }]}
                  onPress={() => onActionRide(item, 'ARRIVED')}
                  disabled={isLoading}
                  activeOpacity={0.85}
                >
                  <Text style={styles.riderPrimaryBtnText}>
                    {isLoading ? 'Enviando...' : `CHEGUEI — ${item.passengerFirstName.toUpperCase()}`}
                  </Text>
                </TouchableOpacity>
              )}

              {item.status === 'ARRIVED' && (
                <TouchableOpacity
                  style={[styles.riderPrimaryBtn, { backgroundColor: '#00A87E' }, isLoading && { opacity: 0.7 }]}
                  onPress={() => onActionRide(item, 'START')}
                  disabled={isLoading}
                  activeOpacity={0.85}
                >
                  <Text style={styles.riderPrimaryBtnText}>
                    {item.hasStartPin ? 'INSERIR PIN / INICIAR' : 'INICIAR VIAGEM'}
                  </Text>
                </TouchableOpacity>
              )}

              {item.status === 'IN_PROGRESS' && (
                <TouchableOpacity
                  style={[styles.riderPrimaryBtn, { backgroundColor: '#F59E0B' }, isLoading && { opacity: 0.7 }]}
                  onPress={() => onActionRide(item, 'FINISH')}
                  disabled={isLoading}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.riderPrimaryBtnText, { color: '#0F172A' }]}>
                    {isLoading ? 'Processando...' : `FINALIZAR (${fmtXof(item.priceXof)} XOF)`}
                  </Text>
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  offerBadgeWrap: {
    backgroundColor: '#0F172A',
    borderColor: 'rgba(167, 139, 250, 0.42)',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  offerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  offerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#7C3AED',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    gap: 4,
  },
  offerPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  offerDiscountText: {
    color: '#34D399',
    fontSize: 11,
    fontWeight: '700',
  },
  offerSubText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  offerHintText: {
    color: '#C4B5FD',
    fontSize: 11,
    marginTop: 2,
  },
  panelContainer: {
    backgroundColor: '#0F172A',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    padding: 12,
    marginTop: 8,
    marginBottom: 4,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  panelTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: '#34D399',
    letterSpacing: 0.4,
  },
  occupancyText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
    marginTop: 2,
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  toggleBtnOn: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderColor: 'rgba(16, 185, 129, 0.42)',
  },
  toggleBtnOff: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: 'rgba(245, 158, 11, 0.42)',
  },
  toggleBtnText: {
    fontSize: 11,
    fontWeight: '800',
  },
  seatBarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  seatDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seatDotFilled: {
    backgroundColor: '#00A87E',
  },
  seatDotEmpty: {
    backgroundColor: '#1E293B',
  },
  ridersList: {
    gap: 10,
  },
  riderCard: {
    backgroundColor: '#162238',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    padding: 10,
  },
  riderCardSelected: {
    borderColor: '#00A87E',
    borderWidth: 1.5,
  },
  riderTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orderCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#00A87E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderCircleText: {
    color: '#05221B',
    fontSize: 12,
    fontWeight: '800',
  },
  riderName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  metaChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 4,
  },
  chip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  chipText: {
    fontSize: 10,
    fontWeight: '800',
  },
  riderAddrBox: {
    marginTop: 8,
    gap: 2,
  },
  riderAddrLine: {
    fontSize: 12,
    color: '#CBD5E1',
  },
  riderMiniActions: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 8,
  },
  miniBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    backgroundColor: '#0F172A',
  },
  miniBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  riderPrimaryBtn: {
    marginTop: 8,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  riderPrimaryBtnText: {
    color: '#05221B',
    fontSize: 13,
    fontWeight: '900',
  },
});