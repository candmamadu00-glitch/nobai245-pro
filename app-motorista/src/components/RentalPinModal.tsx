import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';

interface RentalPinModalProps {
  visible: boolean;
  requestId: string | null;
  requestCode?: string;
  onClose: () => void;
  onVerified: (updatedItem?: any) => void;
}

const API_BASE = '/rentals';

export function RentalPinModal({
  visible,
  requestId,
  requestCode,
  onClose,
  onVerified,
}: RentalPinModalProps) {
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (visible) setPin('');
  }, [visible]);

  async function handleVerify() {
    const clean = pin.replace(/\D/g, '');
    if (clean.length !== 6 || !requestId || loading) return;
    setLoading(true);
    try {
      const { data } = await api.post(`${API_BASE}/driver/requests/${requestId}/verify-pin`, { pin: clean });
      if (data?.success) {
        Alert.alert('Retirada iniciada!', 'PIN validado com sucesso. O aluguel agora está em andamento.');
        onVerified(data.item);
        onClose();
      }
    } catch (err: any) {
      Alert.alert('PIN inválido', err?.response?.data?.error || 'Confira os 6 dígitos com o passageiro.');
    } finally {
      setLoading(false);
    }
  }

  const ready = pin.replace(/\D/g, '').length === 6 && !loading;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={st.overlay}>
        <View style={st.card}>
          <View style={st.header}>
            <View style={st.badge}>
              <Ionicons name="key-outline" size={18} color="#00D9A3" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={st.title}>Validar PIN de retirada</Text>
              <Text style={st.sub}>{requestCode || 'Aluguel confirmado'}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={st.closeBtn}>
              <Ionicons name="close" size={19} color="#CBD5E1" />
            </TouchableOpacity>
          </View>

          <Text style={st.desc}>
            Peça ao passageiro o código de 6 dígitos na entrega das chaves. Isso registra oficialmente o início da locação.
          </Text>

          <TextInput
            value={pin}
            onChangeText={(t) => setPin(t.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="000000"
            placeholderTextColor="#CBD5E1"
            style={st.pinInput}
            autoFocus
          />

          <View style={st.actions}>
            <TouchableOpacity onPress={onClose} style={st.btnGhost} disabled={loading}>
              <Text style={st.btnGhostText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleVerify}
              disabled={!ready}
              style={[st.btnOk, !ready && { opacity: 0.45 }]}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#05221B" />
              ) : (
                <Text style={st.btnOkText}>Confirmar Retirada</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.72)', justifyContent: 'center', padding: 20 },
  card: {
    backgroundColor: '#0B1220',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 12,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(0, 217, 163, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 16, fontWeight: '800', color: '#F8FAFC' },
  sub: { fontSize: 12, color: '#94A3B8' },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  desc: { fontSize: 13, color: '#CBD5E1', marginTop: 12, lineHeight: 18 },
  pinInput: {
    marginTop: 14,
    backgroundColor: '#070C17',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(0, 217, 163, 0.55)',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 10,
    textAlign: 'center',
    color: '#F8FAFC',
    paddingVertical: 12,
  },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btnGhost: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    alignItems: 'center',
  },
  btnGhostText: { fontSize: 14, fontWeight: '700', color: '#E2E8F0' },
  btnOk: {
    flex: 1.5,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.34,
    shadowRadius: 10,
    elevation: 6,
  },
  btnOkText: { fontSize: 14, fontWeight: '900', color: '#05221B' },
});
