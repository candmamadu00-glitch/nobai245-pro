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
            color={unlocked ? '#34D399' : '#FBBF24'}
          />
          <Text style={[st.shieldText, { color: unlocked ? '#6EE7B7' : '#FDE68A' }]}>
            {unlocked
              ? 'Reserva garantida pelo Nô Bai 245. Contatos oficiais liberados.'
              : 'Por segurança e garantia da reserva, telefones, WhatsApp e links são ocultados até a confirmação.'}
          </Text>
        </View>

        {warning && (
          <View style={st.warnBanner}>
            <Ionicons name="alert-circle" size={15} color="#F87171" />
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
                    <Ionicons name="shield-outline" size={13} color="#94A3B8" />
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
              <ActivityIndicator size="small" color="#05221B" />
            ) : (
              <Ionicons name="send" size={17} color="#05221B" />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#070C17' },
  header: {
    backgroundColor: '#0B1220',
    paddingTop: Platform.OS === 'ios' ? 54 : 38,
    paddingBottom: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flagBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 12, marginTop: 1 },
  shieldBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.18)',
  },
  shieldBarLocked: { backgroundColor: '#241D0F' },
  shieldBarOpen: { backgroundColor: '#0E2421' },
  shieldText: { fontSize: 11.5, fontWeight: '600', flex: 1, lineHeight: 15 },
  warnBanner: {
    margin: 10,
    marginBottom: 0,
    backgroundColor: '#26141A',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    borderRadius: 10,
    padding: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  warnText: { fontSize: 11.5, color: '#FCA5A5', fontWeight: '700', flex: 1 },
  list: { flex: 1 },
  listContent: { padding: 14, gap: 8 },
  empty: { alignItems: 'center', paddingVertical: 44, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#F8FAFC', marginTop: 10 },
  emptySub: { fontSize: 12.5, color: '#94A3B8', textAlign: 'center', marginTop: 4, lineHeight: 18 },
  sysBubble: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    marginVertical: 4,
  },
  sysText: { fontSize: 11, color: '#CBD5E1', fontWeight: '600' },
  bubble: {
    maxWidth: '82%',
    borderRadius: 16,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  bubbleMine: {
    alignSelf: 'flex-end',
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(0, 168, 126, 0.45)',
    borderBottomRightRadius: 4,
  },
  bubblePeer: {
    alignSelf: 'flex-start',
    backgroundColor: '#162238',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
  },
  bubbleText: { fontSize: 14, lineHeight: 19 },
  bubbleTextMine: { color: '#F8FAFC' },
  bubbleTextPeer: { color: '#F8FAFC' },
  bubbleMeta: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginTop: 4 },
  sanitizedTag: { fontSize: 10, color: '#FBBF24', fontWeight: '700' },
  timeText: { fontSize: 10, color: '#94A3B8' },
  quickRow: {
    maxHeight: 42,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.18)',
    backgroundColor: '#0B1220',
    paddingVertical: 6,
  },
  quickChip: {
    backgroundColor: '#162238',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 4,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
  },
  quickText: { fontSize: 11.5, color: '#E2E8F0', fontWeight: '600' },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 28 : 12,
    backgroundColor: '#0B1220',
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.18)',
  },
  input: {
    flex: 1,
    backgroundColor: '#162238',
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#F8FAFC',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.34,
    shadowRadius: 8,
    elevation: 6,
  },
});
