import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface RentalReasonModalProps {
  visible: boolean;
  title: string;
  subtitle: string;
  placeholder: string;
  confirmLabel: string;
  accentColor?: string;
  quickReasons?: string[];
  loading?: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}

export function RentalReasonModal({
  visible,
  title,
  subtitle,
  placeholder,
  confirmLabel,
  accentColor = '#0B1220',
  quickReasons = [],
  loading = false,
  onClose,
  onSubmit,
}: RentalReasonModalProps) {
  const [text, setText] = useState('');

  useEffect(() => {
    if (visible) setText('');
  }, [visible]);

  const canSend = text.trim().length >= 5 && !loading;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={st.overlay}
      >
        <View style={st.card}>
          <View style={st.header}>
            <Text style={st.title}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={st.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={20} color="#475569" />
            </TouchableOpacity>
          </View>
          <Text style={st.subtitle}>{subtitle}</Text>

          {quickReasons.length > 0 && (
            <View style={st.chips}>
              {quickReasons.map((r) => (
                <TouchableOpacity
                  key={r}
                  onPress={() => setText(r)}
                  style={[st.chip, text === r && st.chipActive]}
                >
                  <Text style={[st.chipText, text === r && st.chipTextActive]}>{r}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={placeholder}
            placeholderTextColor="#94A3B8"
            multiline
            maxLength={360}
            style={st.input}
          />
          <Text style={st.helper}>Mínimo de 5 caracteres ({text.trim().length}/360)</Text>

          <View style={st.actions}>
            <TouchableOpacity onPress={onClose} style={st.btnGhost} disabled={loading}>
              <Text style={st.btnGhostText}>Voltar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => canSend && onSubmit(text.trim())}
              style={[st.btnConfirm, { backgroundColor: accentColor }, !canSend && { opacity: 0.45 }]}
              disabled={!canSend}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={st.btnConfirmText}>{confirmLabel}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(11, 18, 32, 0.62)',
    justifyContent: 'center',
    padding: 18,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 17, fontWeight: '800', color: '#0B1220', flex: 1, paddingRight: 10 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: { fontSize: 13, color: '#475569', marginTop: 6, lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  chipActive: { borderColor: '#00A87E', backgroundColor: '#ECFDF5' },
  chipText: { fontSize: 11, fontWeight: '600', color: '#334155' },
  chipTextActive: { color: '#007A5B', fontWeight: '700' },
  input: {
    marginTop: 12,
    minHeight: 88,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    padding: 12,
    fontSize: 14,
    color: '#0B1220',
    textAlignVertical: 'top',
  },
  helper: { fontSize: 11, color: '#64748B', marginTop: 4, textAlign: 'right' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  btnGhost: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  btnGhostText: { fontSize: 14, fontWeight: '700', color: '#334155' },
  btnConfirm: {
    flex: 1.5,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnConfirmText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
});