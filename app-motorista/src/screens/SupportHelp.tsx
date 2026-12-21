import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  TextInput,
  Modal,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  Keyboard,
  TouchableWithoutFeedback,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';
import { socket } from '../services/socket';
export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type TicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type TicketCategory =
  | 'PAYMENT_BILLING'
  | 'APP_ISSUE'
  | 'RIDE_PROBLEM'
  | 'SAFETY'
  | 'OTHER';

interface TicketMessage {
  id: string;
  sender: 'ADMIN' | 'PASSENGER' | 'DRIVER';
  message: string;
  createdAt: string;
}

interface Ticket {
  id: string;
  category: TicketCategory | string;
  priority?: TicketPriority;
  status: TicketStatus;
  description: string;
  rideId?: string | null;
  createdAt: string;
  messages: TicketMessage[];
}

const CATEGORIES: { label: string; value: TicketCategory }[] = [
  { label: 'Valores e Cobrança', value: 'PAYMENT_BILLING' },
  { label: 'Problema no App', value: 'APP_ISSUE' },
  { label: 'Problema na Corrida', value: 'RIDE_PROBLEM' },
  { label: 'Segurança', value: 'SAFETY' },
  { label: 'Outros', value: 'OTHER' },
];

export function SupportHelp({ navigation, route }: any) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const initialRideId = route?.params?.rideId || null;

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [category, setCategory] = useState<TicketCategory>('PAYMENT_BILLING');
  const [description, setDescription] = useState('');
  const [rideId, setRideId] = useState<string | null>(initialRideId);
  const [creating, setCreating] = useState(false);

  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [chatMessages, setChatMessages] = useState<TicketMessage[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const flatListRef = useRef<FlatList>(null);

const activeSocket = socket?.connected ? socket : null;
  const fetchTickets = async () => {
    try {
      const response = await api.get('/drivers/tickets/my-tickets');
      const list: Ticket[] = response.data || [];
      setTickets(list);
      setSelectedTicket((prev) => {
        if (!prev) return prev;
        const fresh = list.find((t) => t.id === prev.id);
        return fresh ? fresh : prev;
      });
    } catch (error: any) {
      console.log('Erro na requisição:', error);
      Alert.alert(
        'Erro',
        error.response?.data?.error || error.message || 'Falha ao carregar chamados.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTickets();
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      fetchTickets();
    }, [])
  );

  useEffect(() => {
    if (!selectedTicket) return;

    socket?.emit?.('ticket:join', { ticketId: selectedTicket.id });

    const handleReceiveMessage = (incoming: TicketMessage & { ticketId?: string }) => {
      if (!incoming) return;
      if (incoming.ticketId && String(incoming.ticketId) !== String(selectedTicket.id)) return;

      setChatMessages((prev) => {
        if (incoming.id && prev.some((m) => m.id === incoming.id)) return prev;
        const filtered = prev.filter(
          (m) => !(m.id?.startsWith('temp_') && m.message === incoming.message && m.sender === incoming.sender)
        );
        return [...filtered, incoming];
      });

      setTickets((prev) =>
        prev.map((t) => {
          if (t.id !== selectedTicket.id) return t;
          const existing = t.messages || [];
          if (incoming.id && existing.some((m) => m.id === incoming.id)) return t;
          return { ...t, messages: [...existing, incoming] };
        })
      );

      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    };

    socket?.on?.('ticket:receive_message', handleReceiveMessage);

    const pollInterval = setInterval(() => {
      fetchTickets();
    }, 8000);

    return () => {
      socket?.emit?.('ticket:leave', { ticketId: selectedTicket.id });
      socket?.off?.('ticket:receive_message', handleReceiveMessage);
      clearInterval(pollInterval);
    };
  }, [selectedTicket]);

  const handleCreateTicket = async () => {
    if (description.trim().length < 10) {
      Alert.alert('Atenção', 'Descreva o problema com no mínimo 10 caracteres.');
      return;
    }

    setCreating(true);
    try {
      await api.post('/drivers/tickets', {
        category,
        description: description.trim(),
        rideId: rideId || undefined,
        priority: category === 'SAFETY' ? 'HIGH' : 'MEDIUM',
      });
      Alert.alert('Sucesso 🎉', 'Chamado aberto com sucesso!');
      setIsCreateModalOpen(false);
      setDescription('');
      setRideId(null);
      fetchTickets();
    } catch (error: any) {
      console.log('Erro ao criar chamado:', error);
      Alert.alert('Erro', error.response?.data?.error || 'Não foi possível criar o chamado.');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenChat = (ticket: Ticket) => {
    setSelectedTicket(ticket);
    setChatMessages(ticket.messages || []);
  };

  const handleSendMessage = async () => {
    if (!inputMessage.trim() || !selectedTicket) return;
    if (selectedTicket.status === 'RESOLVED' || selectedTicket.status === 'CLOSED') {
      Alert.alert('Chamado Encerrado', 'Este chamado já foi resolvido e não aceita novas mensagens.');
      return;
    }

    const messageText = inputMessage.trim();
    const ticketId = selectedTicket.id;
    const tempId = `temp_${Date.now()}`;
    setInputMessage('');

    const optimisticMsg: TicketMessage = {
      id: tempId,
      sender: 'DRIVER',
      message: messageText,
      createdAt: new Date().toISOString(),
    };

    setChatMessages((prev) => [...prev, optimisticMsg]);
    setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const response = await api.post(`/drivers/tickets/${ticketId}/reply`, {
        message: messageText,
      });

      const savedMsg: TicketMessage = response.data || optimisticMsg;

      setChatMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.id !== tempId);
        if (savedMsg.id && withoutTemp.some((m) => m.id === savedMsg.id)) return withoutTemp;
        return [...withoutTemp, savedMsg];
      });

      setTickets((prev) =>
        prev.map((t) => {
          if (t.id !== ticketId) return t;
          const existing = t.messages || [];
          if (savedMsg.id && existing.some((m) => m.id === savedMsg.id)) return t;
          return { ...t, messages: [...existing, savedMsg] };
        })
      );
    } catch (error: any) {
      if (socket && socket.connected) {
        socket.emit('ticket:send_message', {
          ticketId,
          message: messageText,
          sender: 'DRIVER',
        });
      } else {
        setChatMessages((prev) => prev.filter((m) => m.id !== tempId));
        setInputMessage(messageText);
        Alert.alert('Erro', error?.response?.data?.error || 'Falha ao enviar mensagem para o suporte.');
      }
    }
  };

  const getStatusBadge = (status: TicketStatus | string) => {
    switch (status) {
      case 'OPEN':
        return { label: t('status_open', 'Aberto'), bg: '#241D0F', text: '#FACC15' };
      case 'IN_PROGRESS':
        return { label: t('status_in_review', 'Em Análise'), bg: '#0C1A28', text: '#38BDF8' };
      case 'RESOLVED':
        return { label: t('status_resolved', 'Resolvido'), bg: '#0E2421', text: '#34D399' };
      default:
        return { label: t('status_closed', 'Fechado'), bg: '#162238', text: '#94A3B8' };
    }
  };

  const getCategoryLabel = (cat: string) => {
    const found = CATEGORIES.find((c) => c.value === cat);
    return found ? found.label : cat;
  };

  // Cálculos dinâmicos para recuo das bordas no Android e iOS
  const dynamicTopPadding = Math.max((insets?.top || 0) + 10, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 10 : 20);
  const dynamicBottomPadding = Math.max((insets?.bottom || 0) + 16, Platform.OS === 'android' ? 28 : 16);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#060B14" translucent />
      
      {/* CABEÇALHO DA TELA PRINCIPAL */}
      <View style={[styles.header, { paddingTop: dynamicTopPadding }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#F8FAFC" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('driver_support_title', 'Suporte ao Motorista')}</Text>
        <TouchableOpacity onPress={() => setIsCreateModalOpen(true)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="add-circle-outline" size={26} color="#00E0A4" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#00E0A4" />
        </View>
      ) : tickets.length === 0 ? (
        <View style={styles.centerContainer}>
          <Ionicons name="headset-outline" size={56} color="#475569" />
          <Text style={styles.emptyTitle}>{t('no_open_tickets', 'Nenhum chamado aberto')}</Text>
          <Text style={styles.emptySubtitle}>
            Precisa de ajuda com repasses, taxas ou viagens? Abra um chamado abaixo.
          </Text>
          <TouchableOpacity style={styles.createButton} onPress={() => setIsCreateModalOpen(true)} activeOpacity={0.85}>
            <Text style={styles.createButtonText}>{t('new_ticket_btn', 'Novo Chamado')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={tickets}
          keyExtractor={(item, index) => (item.id ? `${item.id}-${index}` : String(index))}
          contentContainerStyle={{ padding: 16, paddingBottom: dynamicBottomPadding + 20 }}
          renderItem={({ item }) => {
            const badge = getStatusBadge(item.status);
            return (
              <TouchableOpacity style={styles.ticketCard} onPress={() => handleOpenChat(item)} activeOpacity={0.85}>
                <View style={styles.ticketHeader}>
                  <Text style={styles.ticketCategory}>{getCategoryLabel(item.category)}</Text>
                  <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.statusText, { color: badge.text }]}>{badge.label}</Text>
                  </View>
                </View>

                {item.rideId && (
                  <Text style={styles.rideRefText}>Corrida ref: #{item.rideId.slice(-6)}</Text>
                )}

                <Text style={styles.ticketDescription} numberOfLines={2}>
                  {item.description}
                </Text>

                <View style={styles.ticketFooter}>
                  <Text style={styles.ticketDate}>
                    {new Date(item.createdAt).toLocaleDateString('pt-BR')}
                  </Text>
                  <Text style={styles.chatLink}>Ver conversa ({item.messages?.length || 0}) →</Text>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {/* MODAL NOVO CHAMADO */}
      <Modal visible={isCreateModalOpen} animationType="slide" transparent onRequestClose={() => setIsCreateModalOpen(false)}>
        <KeyboardAvoidingView 
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View style={styles.backdrop} />
          </TouchableWithoutFeedback>

          <View style={[styles.modalContent, { paddingBottom: dynamicBottomPadding }]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('new_support_ticket', 'Novo Chamado de Suporte')}</Text>
                <TouchableOpacity onPress={() => setIsCreateModalOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close" size={24} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>{t('issue_category', 'Categoria do Problema')}</Text>
              <View style={styles.categoryContainer}>
                {CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    key={cat.value}
                    style={[styles.categoryChip, category === cat.value && styles.categoryChipActive]}
                    onPress={() => setCategory(cat.value)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.categoryChipText,
                        category === cat.value && styles.categoryChipTextActive,
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {rideId && (
                <View style={styles.rideBadgeContainer}>
                  <Ionicons name="car-outline" size={16} color="#34D399" />
                  <Text style={styles.rideBadgeText}>Vinculado à corrida #{rideId.slice(-6)}</Text>
                  <TouchableOpacity onPress={() => setRideId(null)}>
                    <Ionicons name="close-circle" size={16} color="#94A3B8" />
                  </TouchableOpacity>
                </View>
              )}

              <Text style={styles.label}>{t('detailed_description', 'Descrição Detalhada')}</Text>
              <TextInput
                style={styles.textArea}
                placeholder={t('explain_issue_ph', 'Explique detalhadamente o que ocorreu...')}
                placeholderTextColor="#94A3B8"
                multiline
                numberOfLines={4}
                value={description}
                onChangeText={setDescription}
              />

              <TouchableOpacity 
                style={[styles.submitButton, creating && { opacity: 0.7 }]} 
                onPress={handleCreateTicket} 
                disabled={creating}
                activeOpacity={0.85}
              >
                {creating ? <ActivityIndicator color="#FFF" /> : <Text style={styles.submitButtonText}>{t('submit_ticket_btn', 'Enviar Chamado')}</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL CHAT */}
      <Modal visible={!!selectedTicket} animationType="slide" onRequestClose={() => setSelectedTicket(null)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.container}
        >
          <StatusBar barStyle="light-content" backgroundColor="#060B14" translucent />

          <View style={[styles.header, { paddingTop: dynamicTopPadding }]}>
            <TouchableOpacity onPress={() => setSelectedTicket(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={24} color="#F8FAFC" />
            </TouchableOpacity>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {selectedTicket ? getCategoryLabel(selectedTicket.category) : 'Suporte'}
            </Text>
            <View style={{ width: 24 }} />
          </View>

          <FlatList
            ref={flatListRef}
            data={chatMessages}
            keyExtractor={(item, index) => (item.id ? `${item.id}-${index}` : String(index))}
            contentContainerStyle={{ padding: 16 }}
            renderItem={({ item }) => {
              const isMe = item.sender === 'DRIVER';
              return (
                <View style={[styles.messageBubble, isMe ? styles.myMessage : styles.theirMessage]}>
                  <Text style={isMe ? styles.myMessageText : styles.theirMessageText}>{item.message}</Text>
                  <Text style={[styles.messageTime, isMe ? { color: '#D1FAE5' } : { color: '#94A3B8' }]}>
                    {new Date(item.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
              );
            }}
          />

          {(selectedTicket?.status === 'RESOLVED' || selectedTicket?.status === 'CLOSED') ? (
            <View style={[styles.inputContainer, { paddingBottom: dynamicBottomPadding, justifyContent: 'center', backgroundColor: '#0C1424' }]}>
              <Ionicons name="lock-closed-outline" size={16} color="#94A3B8" style={{ marginRight: 6 }} />
              <Text style={{ color: '#CBD5E1', fontSize: 13, fontWeight: '600', textAlign: 'center', flex: 1 }}>
                Chamado encerrado pelo suporte. Para novo atendimento, abra outro chamado.
              </Text>
            </View>
          ) : (
            <View style={[styles.inputContainer, { paddingBottom: dynamicBottomPadding }]}>
              <TextInput
                style={styles.chatInput}
                placeholder={t('write_message_ph', 'Escreva uma mensagem...')}
                placeholderTextColor="#94A3B8"
                value={inputMessage}
                onChangeText={setInputMessage}
                multiline
              />
              <TouchableOpacity style={styles.sendButton} onPress={handleSendMessage} activeOpacity={0.85}>
                <Ionicons name="send" size={18} color="#FFF" />
              </TouchableOpacity>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const floatingShadow = {
  shadowColor: '#000',
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.08,
  shadowRadius: 4,
  elevation: 3,
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060B14' },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: '#0C1424',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
  },
  headerTitle: { fontSize: 17, fontWeight: 'bold', color: '#F8FAFC' },
  emptyTitle: { fontSize: 18, fontWeight: 'bold', color: '#F8FAFC', marginTop: 12 },
  emptySubtitle: { fontSize: 13, color: '#94A3B8', textAlign: 'center', marginTop: 6, marginBottom: 20 },
  createButton: { backgroundColor: '#00A87E', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10, ...floatingShadow },
  createButtonText: { color: '#FFF', fontWeight: 'bold', fontSize: 14 },
  ticketCard: {
    backgroundColor: '#111A2E',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    ...floatingShadow,
  },
  ticketHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ticketCategory: { fontSize: 15, fontWeight: 'bold', color: '#F8FAFC' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 12 },
  statusText: { fontSize: 11, fontWeight: 'bold' },
  rideRefText: { fontSize: 11, color: '#34D399', fontWeight: '600', marginTop: 4 },
  ticketDescription: { fontSize: 13, color: '#CBD5E1', marginVertical: 8 },
  ticketFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  ticketDate: { fontSize: 12, color: '#94A3B8' },
  chatLink: { fontSize: 12, color: '#34D399', fontWeight: 'bold' },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(6, 11, 20, 0.78)',
  },
  modalContent: { backgroundColor: '#111A2E', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.22)', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '90%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#F8FAFC' },
  label: { fontSize: 13, fontWeight: '600', color: '#CBD5E1', marginBottom: 8 },
  categoryContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  categoryChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.24)', backgroundColor: '#0C1424' },
  categoryChipActive: { borderColor: '#00E0A4', backgroundColor: '#0E2421' },
  categoryChipText: { fontSize: 12, color: '#CBD5E1' },
  categoryChipTextActive: { color: '#34D399', fontWeight: 'bold' },
  rideBadgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0E2421',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginBottom: 16,
  },
  rideBadgeText: { fontSize: 12, color: '#6EE7B7', flex: 1, fontWeight: '500' },
  textArea: {
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    borderRadius: 10,
    padding: 12,
    textAlignVertical: 'top',
    marginBottom: 20,
    fontSize: 14,
    minHeight: 90,
    backgroundColor: '#0C1424',
    color: '#F8FAFC',
  },
  submitButton: { backgroundColor: '#00A87E', paddingVertical: 14, borderRadius: 12, alignItems: 'center', ...floatingShadow },
  submitButtonText: { color: '#FFF', fontWeight: 'bold', fontSize: 15 },
  messageBubble: { maxWidth: '80%', padding: 12, borderRadius: 12, marginBottom: 10 },
  myMessage: { alignSelf: 'flex-end', backgroundColor: '#065F46', borderBottomRightRadius: 2 },
  theirMessage: { alignSelf: 'flex-start', backgroundColor: '#162238', borderBottomLeftRadius: 2 },
  myMessageText: { color: '#FFF', fontSize: 14 },
  theirMessageText: { color: '#F8FAFC', fontSize: 14 },
  messageTime: { fontSize: 10, marginTop: 4, alignSelf: 'flex-end' },
  inputContainer: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingTop: 12,
    backgroundColor: '#0C1424',
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
    alignItems: 'center',
    gap: 8,
  },
  chatInput: { flex: 1, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.24)', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, minHeight: 40, maxHeight: 100, backgroundColor: '#111A2E', color: '#F8FAFC' },
  sendButton: { backgroundColor: '#00A87E', width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', ...floatingShadow },
});