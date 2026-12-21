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
              <Ionicons name="close" size={20} color="#CBD5E1" />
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
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    justifyContent: 'center',
    padding: 18,
  },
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 17, fontWeight: '800', color: '#F8FAFC', flex: 1, paddingRight: 10 },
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
  subtitle: { fontSize: 13, color: '#94A3B8', marginTop: 6, lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    backgroundColor: '#162238',
  },
  chipActive: { borderColor: '#00A87E', backgroundColor: '#0E2421' },
  chipText: { fontSize: 11, fontWeight: '600', color: '#CBD5E1' },
  chipTextActive: { color: '#34D399', fontWeight: '700' },
  input: {
    marginTop: 12,
    minHeight: 88,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    backgroundColor: '#162238',
    padding: 12,
    fontSize: 14,
    color: '#F8FAFC',
    textAlignVertical: 'top',
  },
  helper: { fontSize: 11, color: '#94A3B8', marginTop: 4, textAlign: 'right' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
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
  btnConfirm: {
    flex: 1.5,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnConfirmText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
});
