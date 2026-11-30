import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { RideCheckTriggerReason } from '../hooks/useRideCheckGuard';

interface RideCheckAlertModalProps {
  visible: boolean;
  reason: RideCheckTriggerReason;
  secondsLeft: number;
  onConfirmOk: () => void;
  onNeedHelp: () => void;
}

export function RideCheckAlertModal({
  visible,
  reason,
  secondsLeft,
  onConfirmOk,
  onNeedHelp,
}: RideCheckAlertModalProps) {
  const isDeviation = reason === 'RIDECHECK_DEVIATION';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onConfirmOk}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <Ionicons name="shield-half" size={34} color="#D97706" />
          </View>

          <Text style={styles.badge}>🛡️ RIDECHECK PROATIVO NÔ BAI 245</Text>
          <Text style={styles.title}>Está tudo bem com a sua viagem?</Text>

          <Text style={styles.description}>
            {isDeviation
              ? 'Notamos um desvio significativo em relação ao trajeto previsto para o destino.'
              : 'Notamos que o veículo está parado há alguns minutos durante a viagem.'}
          </Text>

          <View style={styles.countdownBox}>
            <Ionicons name="time-outline" size={18} color="#DC2626" />
            <Text style={styles.countdownText}>
              Sem resposta em <Text style={{ fontWeight: '900' }}>{secondsLeft}s</Text>, alertaremos a Central SOS automaticamente.
            </Text>
          </View>

          <TouchableOpacity style={styles.okBtn} onPress={onConfirmOk} activeOpacity={0.85}>
            <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
            <Text style={styles.okBtnText}>Sim, está tudo bem</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.helpBtn} onPress={onNeedHelp} activeOpacity={0.85}>
            <Ionicons name="warning" size={20} color="#FFFFFF" />
            <Text style={styles.helpBtnText}>Preciso de Ajuda / SOS</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    elevation: 14,
  },
  iconCircle: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: '#FEF3C7',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  badge: {
    fontSize: 11,
    fontWeight: '800',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: '900',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
  },
  description: {
    fontSize: 14,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 14,
  },
  countdownBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: 12,
    marginBottom: 18,
    width: '100%',
  },
  countdownText: {
    flex: 1,
    fontSize: 12.5,
    color: '#991B1B',
    lineHeight: 17,
  },
  okBtn: {
    width: '100%',
    backgroundColor: '#059669',
    paddingVertical: 15,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 10,
  },
  okBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 15,
  },
  helpBtn: {
    width: '100%',
    backgroundColor: '#DC2626',
    paddingVertical: 15,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  helpBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 15,
  },
});