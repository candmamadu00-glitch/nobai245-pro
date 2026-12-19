import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  DeviceEventEmitter,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';

interface RentalChatModalProps {
  visible: boolean;
  requestId: string | null;
  requestCode?: string;
  peerName?: string;
  isContactUnlocked?: boolean;
  onClose: () => void;
  onReportBypass?: () => void;
}

const API_BASE = '/rentals';
const ROLE: 'PASSENGER' | 'DRIVER' = 'DRIVER';
const QUICK_REPLIES = [ 'Carro limpo e pronto no local combinado.', 'Inclui motorista profissional.', 'Aguardo confirmação no app para liberar contato.', 'Horário confirmado!' ];

function formatTime(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function RentalChatModal({
  visible,
  requestId,
  requestCode,
  peerName,
  isContactUnlocked = false,
  onClose,
  onReportBypass,
}: RentalChatModalProps) {
  const [messages, setMessages] = useState([] as any[]);
  const [unlocked, setUnlocked] = useState(isContactUnlocked);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [warning, setWarning] = useState(null as string | null);
  const scrollRef = useRef(null as any);

  const loadMessages = useCallback(async (silent = false) => {
    if (!requestId) return;
    if (!silent) setLoading(true);
    try {
      const endpointRole = ROLE === 'DRIVER' ? 'driver' : 'passenger';
      const { data } = await api.get(`${API_BASE}/${endpointRole}/requests/${requestId}/messages`);
      if (data?.success) {
        setMessages(Array.isArray(data.items) ? data.items : []);
        if (typeof data.isContactUnlocked === 'boolean') setUnlocked(data.isContactUnlocked);
      }
    } catch {
      // falha silenciosa em polling
    } finally {
      if (!silent) setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    setUnlocked(isContactUnlocked);
  }, [isContactUnlocked]);

  useEffect(() => {
    if (!visible || !requestId) return;
    setWarning(null);
    loadMessages(false);
    const sub = DeviceEventEmitter.addListener('nobai:rental-updated', () => loadMessages(true));
    const timer = setInterval(() => loadMessages(true), 12000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [visible, requestId, loadMessages]);

  async function sendMessage(textOverride?: string) {
    const content = String(textOverride ?? draft).trim();
    if (!content || !requestId || sending) return;
    setSending(true);
    try {
      const endpointRole = ROLE === 'DRIVER' ? 'driver' : 'passenger';
      const { data } = await api.post(`${API_BASE}/${endpointRole}/requests/${requestId}/messages`, {
        content,
      });
      if (data?.success && data?.item) {
        setMessages((prev) => [...prev, data.item]);
        if (!textOverride) setDraft('');
        setWarning(data.warning || null);
        setTimeout(() => scrollRef.current?.scrollToEnd?.({ animated: true }), 80);
      }
    } catch (err: any) {
      Alert.alert('Mensagem não enviada', err?.response?.data?.error || 'Tente novamente em instantes.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={st.root}
      >
        <View style={st.header}>
          <TouchableOpacity onPress={onClose} style={st.iconBtn}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={st.headerTitle} numberOfLines={1}>
              {peerName || (ROLE === 'DRIVER' ? 'Passageiro' : 'Proprietário')}
            </Text>
            <Text style={st.headerSub}>
              {requestCode || 'Aluguel'} • {unlocked ? 'Contatos liberados' : 'Chat protegido'}
            </Text>
          </View>
          {onReportBypass && (
            <TouchableOpacity onPress={onReportBypass} style={st.flagBtn}>
              <Ionicons name="flag-outline" size={18} color="#FDE68A" />
            </TouchableOpacity>
          )}
        </View>

        <View style={[st.shieldBar, unlocked ? st.shieldBarOpen : st.shieldBarLocked]}>
          <Ionicons
            name={unlocked ? 'shield-checkmark' : 'lock-closed'}
            size={15}
            color={unlocked ? '#007A5B' : '#92400E'}
          />
          <Text style={[st.shieldText, { color: unlocked ? '#007A5B' : '#92400E' }]}>
            {unlocked
              ? 'Reserva garantida pelo Nô Bai 245. Contatos oficiais liberados.'
              : 'Por segurança e garantia da reserva, telefones, WhatsApp e links são ocultados até a confirmação.'}
          </Text>
        </View>

        {warning && (
          <View style={st.warnBanner}>
            <Ionicons name="alert-circle" size={15} color="#B91C1C" />
            <Text style={st.warnText}>{warning}</Text>
          </View>
        )}

        <ScrollView
          ref={scrollRef}
          style={st.list}
          contentContainerStyle={st.listContent}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd?.({ animated: false })}
        >
          {loading ? (
            <ActivityIndicator size="small" color="#00A87E" style={{ marginTop: 32 }} />
          ) : messages.length === 0 ? (
            <View style={st.empty}>
              <Ionicons name="chatbubble-ellipses-outline" size={38} color="#94A3B8" />
              <Text style={st.emptyTitle}>Converse por aqui com segurança</Text>
              <Text style={st.emptySub}>
                Combine local de encontro, horário e detalhes do veículo sem sair do app.
              </Text>
            </View>
          ) : (
            messages.map((m) => {
              if (m.senderRole === 'SYSTEM') {
                return (
                  <View key={m.id} style={st.sysBubble}>
                    <Ionicons name="shield-outline" size={13} color="#475569" />
                    <Text style={st.sysText}>{m.content}</Text>
                  </View>
                );
              }
              const mine = m.senderRole === ROLE;
              return (
                <View key={m.id} style={[st.bubble, mine ? st.bubbleMine : st.bubblePeer]}>
                  <Text style={[st.bubbleText, mine ? st.bubbleTextMine : st.bubbleTextPeer]}>
                    {m.content}
                  </Text>
                  <View style={st.bubbleMeta}>
                    {m.wasSanitized && (
                      <Text style={[st.sanitizedTag, mine && { color: '#A7F3D0' }]}>
                        contato filtrado
                      </Text>
                    )}
                    <Text style={[st.timeText, mine && { color: 'rgba(255,255,255,0.72)' }]}>
                      {formatTime(m.createdAt)}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.quickRow} contentContainerStyle={{ paddingHorizontal: 12, gap: 6 }}>
          {QUICK_REPLIES.map((qr) => (
            <TouchableOpacity key={qr} onPress={() => sendMessage(qr)} style={st.quickChip} disabled={sending}>
              <Text style={st.quickText}>{qr}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={st.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Escreva sua mensagem..."
            placeholderTextColor="#94A3B8"
            style={st.input}
            maxLength={600}
            returnKeyType="send"
            onSubmitEditing={() => sendMessage()}
          />
          <TouchableOpacity
            onPress={() => sendMessage()}
            disabled={!draft.trim() || sending}
            style={[st.sendBtn, (!draft.trim() || sending) && { opacity: 0.45 }]}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="send" size={17} color="#FFFFFF" />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F4F6F9' },
  header: {
    backgroundColor: '#0B1220',
    paddingTop: Platform.OS === 'ios' ? 54 : 38,
    paddingBottom: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flagBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(245,158,11,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 12, marginTop: 1 },
  shieldBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  shieldBarLocked: { backgroundColor: '#FFFBEB' },
  shieldBarOpen: { backgroundColor: '#ECFDF5' },
  shieldText: { fontSize: 11.5, fontWeight: '600', flex: 1, lineHeight: 15 },
  warnBanner: {
    margin: 10,
    marginBottom: 0,
    backgroundColor: '#FEE2E2',
    borderRadius: 10,
    padding: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  warnText: { fontSize: 11.5, color: '#991B1B', fontWeight: '700', flex: 1 },
  list: { flex: 1 },
  listContent: { padding: 14, gap: 8 },
  empty: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#0B1220', marginTop: 10 },
  emptySub: { fontSize: 12.5, color: '#64748B', textAlign: 'center', marginTop: 4, lineHeight: 18 },
  sysBubble: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E2E8F0',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    marginVertical: 4,
  },
  sysText: { fontSize: 11, color: '#334155', fontWeight: '600' },
  bubble: {
    maxWidth: '82%',
    borderRadius: 16,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  bubbleMine: { alignSelf: 'flex-end', backgroundColor: '#0B1220', borderBottomRightRadius: 4 },
  bubblePeer: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  bubbleText: { fontSize: 14, lineHeight: 19 },
  bubbleTextMine: { color: '#FFFFFF' },
  bubbleTextPeer: { color: '#0B1220' },
  bubbleMeta: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginTop: 4 },
  sanitizedTag: { fontSize: 10, color: '#B45309', fontWeight: '700' },
  timeText: { fontSize: 10, color: '#64748B' },
  quickRow: { maxHeight: 40, borderTopWidth: 1, borderTopColor: '#E2E8F0', backgroundColor: '#FFFFFF', paddingVertical: 6 },
  quickChip: {
    backgroundColor: '#F1F5F9',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 4,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  quickText: { fontSize: 11.5, color: '#0B1220', fontWeight: '600' },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 28 : 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  input: {
    flex: 1,
    backgroundColor: '#F4F6F9',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0B1220',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#00A87E',
    alignItems: 'center',
    justifyContent: 'center',
  },
});