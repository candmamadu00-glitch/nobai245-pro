import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, StatusBar, Platform,
  TextInput, Alert, ScrollView, ActivityIndicator, Modal,
  KeyboardAvoidingView, Keyboard, Pressable, RefreshControl,
  TouchableWithoutFeedback
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { api } from '../services/api';
import { socket } from '../services/passengerSocket';

type TicketCategory = 'LOST_ITEM' | 'CHARGE_DISPUTE' | 'CONDUCT_REPORT' | 'OTHER';

interface TicketMessage {
  id: string;
  sender: 'ADMIN' | 'PASSENGER';
  message: string;
  createdAt: string;
}

interface Ticket {
  id: string;
  category: TicketCategory;
  description: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  createdAt: string;
  messages?: TicketMessage[];
}

interface Ride {
  id: string;
  createdAt?: string;
  driver?: {
    fullName?: string;
  };
}

export function HelpCenter() {
  const navigation = useNavigation();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rides, setRides] = useState<Ride[]>([]);
  const [selectedRideId, setSelectedRideId] = useState<string>('');

  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<TicketCategory>('LOST_ITEM');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [chatModalVisible, setChatModalVisible] = useState(false);
  const [activeTicket, setActiveTicket] = useState<Ticket | null>(null);
  const [replyMessage, setReplyMessage] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  
  const scrollViewRef = useRef<ScrollView>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    fetchTickets();

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      fetchTickets();
    }, [])
  );

  // Escuta mensagens e atualizações do chamado via WebSockets em tempo real
  useEffect(() => {
    if (!activeTicket?.id || !socket) return;

    socket.emit('ticket:join', { ticketId: activeTicket.id });

    const handleNewMessage = (payload: TicketMessage & { ticketId: string; status?: Ticket['status'] }) => {
      if (!isMountedRef.current) return;

      setTickets(prev => prev.map(t => {
        if (t.id === payload.ticketId) {
          const existing = t.messages || [];
          const alreadyExists = payload.id && existing.some(m => m.id === payload.id);
          const updatedMessages = alreadyExists ? existing : [...existing, payload];
          const updatedTicket = {
            ...t,
            status: payload.status || t.status,
            messages: updatedMessages,
          };
          setActiveTicket(curr => {
            if (!curr || curr.id !== payload.ticketId) return curr;
            const currMsgs = curr.messages || [];
            const existsInCurr = payload.id && currMsgs.some(m => m.id === payload.id);
            return {
              ...curr,
              status: payload.status || curr.status,
              messages: existsInCurr ? currMsgs : [...currMsgs, payload],
            };
          });
          return updatedTicket;
        }
        return t;
      }));
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    };

    const handleStatusUpdated = (payload: { ticketId: string; status: Ticket['status'] }) => {
      if (!isMountedRef.current || !payload?.ticketId) return;
      setTickets(prev => prev.map(t => {
        if (t.id === payload.ticketId) {
          const updated = { ...t, status: payload.status };
          if (activeTicket?.id === payload.ticketId) {
            setActiveTicket(updated);
          }
          return updated;
        }
        return t;
      }));
    };

    socket.on('ticket:receive_message', handleNewMessage);
    socket.on('ticket:status_updated', handleStatusUpdated);

    return () => {
      socket.emit('ticket:leave', { ticketId: activeTicket.id });
      socket.off('ticket:receive_message', handleNewMessage);
      socket.off('ticket:status_updated', handleStatusUpdated);
    };
  }, [activeTicket?.id]);

  async function fetchTickets() {
    try {
      if (isMountedRef.current) setLoading(true);

      const [ticketsResult, ridesResult] = await Promise.allSettled([
        api.get('/passengers/tickets/me'),
        api.get('/passengers/rides')
      ]);

      if (!isMountedRef.current) return;

      if (ticketsResult.status === 'fulfilled') {
        const fetchedTickets = Array.isArray(ticketsResult.value.data)
          ? ticketsResult.value.data
          : ticketsResult.value.data?.tickets || [];
        setTickets(fetchedTickets);
      }

      if (ridesResult.status === 'fulfilled') {
        const fetchedRides = Array.isArray(ridesResult.value.data)
          ? ridesResult.value.data
          : ridesResult.value.data?.rides || [];
        setRides(fetchedRides);

        if (fetchedRides.length > 0) {
          setSelectedRideId(fetchedRides[0].id);
        }
      }
    } catch (error) {
      console.error('❌ Erro ao carregar chamados:', error);
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchTickets();
    if (isMountedRef.current) setRefreshing(false);
  };

  function handleOpenCreateModal(category: TicketCategory) {
    setSelectedCategory(category);
    setDescription('');
    setCreateModalVisible(true);
  }

  function handleOpenChat(ticket: Ticket) {
    setActiveTicket(ticket);
    setChatModalVisible(true);
  }

  async function handleSubmitTicket() {
    const cleanDescription = description.trim();
    if (!cleanDescription || cleanDescription.length < 10) return;
    if (rides.length > 0 && !selectedRideId) {
      Alert.alert('Atenção', 'Selecione uma corrida para vincular ao chamado.');
      return;
    }

    Keyboard.dismiss();
    setIsSubmitting(true);

    try {
      const response = await api.post('/passengers/tickets', { 
        category: selectedCategory, 
        description: cleanDescription,
        ...(selectedRideId ? { rideId: selectedRideId } : {})
      });

      const createdTicket: Ticket = response.data?.ticket || response.data;

      if (isMountedRef.current) {
        if (createdTicket?.id) {
          setTickets(prev => [createdTicket, ...prev.filter(t => t.id !== createdTicket.id)]);
        }
        setCreateModalVisible(false);
        setDescription('');
        fetchTickets();
        Alert.alert(t('ticket_sent_title', 'Chamado Enviado'), t('ticket_sent_msg', 'Sua solicitação foi registrada.'));
      }
    } catch (error: any) {
      Alert.alert(t('error_title', 'Erro'), error?.response?.data?.error || t('ticket_create_error', 'Erro ao registrar chamado.'));
    } finally {
      if (isMountedRef.current) setIsSubmitting(false);
    }
  }

  async function handleSendReply() {
    if (!replyMessage.trim() || !activeTicket || isSendingReply) return;
    if (activeTicket.status === 'RESOLVED' || activeTicket.status === 'CLOSED') {
      Alert.alert('Chamado Encerrado', 'Este chamado já foi resolvido e não aceita novas mensagens.');
      return;
    }
    
    const messageText = replyMessage.trim();
    setReplyMessage('');
    setIsSendingReply(true);

    try {
      // 1. Salva a resposta no Backend
      const response = await api.post(`/passengers/tickets/${activeTicket.id}/reply`, {
        message: messageText
      });

      const newMsg: TicketMessage = response.data;

      if (!isMountedRef.current) return;

      // 2. Atualiza os estados locais instantaneamente (sem duplicar caso o socket chegue antes)
      const addUniqueMessage = (list: TicketMessage[] = []) =>
        newMsg.id && list.some(m => m.id === newMsg.id) ? list : [...list, newMsg];

      setActiveTicket(prev => {
        if (!prev || prev.id !== activeTicket.id) return prev;
        return { ...prev, messages: addUniqueMessage(prev.messages || []) };
      });
      setTickets(prev => prev.map(t =>
        t.id === activeTicket.id
          ? { ...t, messages: addUniqueMessage(t.messages || []) }
          : t
      ));

      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (error) {
      console.error('Erro ao enviar mensagem:', error);
      Alert.alert('Erro', 'Não foi possível enviar sua mensagem.');
      if (isMountedRef.current) setReplyMessage(messageText);
    } finally {
      if (isMountedRef.current) setIsSendingReply(false);
    }
  }

  function getCategoryLabel(category: TicketCategory) {
    switch (category) {
      case 'LOST_ITEM': return t('cat_lost_item', 'Objeto Esquecido');
      case 'CHARGE_DISPUTE': return t('cat_charge', 'Cobrança Incorreta');
      case 'CONDUCT_REPORT': return t('cat_conduct', 'Denúncia de Conduta');
      default: return t('cat_other', 'Outros Assuntos');
    }
  }

  function getStatusBadge(status: Ticket['status']) {
    switch (status) {
      case 'OPEN': return { label: t('status_open', 'Aberto'), bg: '#241D0F', color: '#FACC15' };
      case 'IN_PROGRESS': return { label: t('status_progress', 'Em Análise'), bg: '#0C1A28', color: '#38BDF8' };
      case 'RESOLVED': return { label: t('status_resolved', 'Resolvido'), bg: '#0E2421', color: '#34D399' };
      default: return { label: t('status_closed', 'Fechado'), bg: '#162238', color: '#94A3B8' };
    }
  }

  // Recuos seguros calculados dinamicamente para Android e iOS
  const dynamicTopPadding = Math.max((insets?.top || 0) + 6, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 14);
  const dynamicBottomPadding = Math.max((insets?.bottom || 0) + 16, Platform.OS === 'android' ? 28 : 16);

  return (
    <KeyboardAvoidingView 
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#060B14" translucent />

        {/* HEADER DA TELA PRINCIPAL */}
        <View style={[styles.header, { paddingTop: dynamicTopPadding }]}>
          <TouchableOpacity 
            onPress={() => navigation.goBack()} 
            style={styles.backButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color="#F8FAFC" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('help_center', 'Central de Ajuda')}</Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView 
          style={styles.content} 
          contentContainerStyle={{ paddingBottom: dynamicBottomPadding + 20 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FACC15" colors={['#FACC15']} />}
        >
          <Text style={styles.sectionTitle}>{t('how_can_we_help', 'Como podemos ajudar?')}</Text>
          
          <View style={styles.categoriesGrid}>
            {(['LOST_ITEM', 'CHARGE_DISPUTE', 'CONDUCT_REPORT', 'OTHER'] as TicketCategory[]).map((cat) => (
              <TouchableOpacity 
                key={cat} 
                style={styles.categoryCard} 
                onPress={() => handleOpenCreateModal(cat)}
                activeOpacity={0.8}
              >
                <View style={[styles.categoryIconBg, { backgroundColor: '#162238' }]}>
                  <Ionicons name={cat === 'LOST_ITEM' ? 'briefcase-outline' : cat === 'CHARGE_DISPUTE' ? 'card-outline' : cat === 'CONDUCT_REPORT' ? 'alert-circle-outline' : 'help-circle-outline'} size={24} color="#FACC15" />
                </View>
                <Text style={styles.categoryTitle}>{getCategoryLabel(cat)}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.sectionTitle}>{t('your_tickets', 'Seus Chamados')}</Text>
          
          {loading ? (
            <ActivityIndicator color="#FACC15" style={{ marginTop: 20 }} size="large" />
          ) : tickets.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>{t('no_tickets', 'Nenhum chamado aberto recentemente.')}</Text>
            </View>
          ) : (
            tickets.map((item) => {
              const badge = getStatusBadge(item.status);
              return (
                <TouchableOpacity 
                  key={item.id} 
                  style={styles.ticketCard} 
                  onPress={() => handleOpenChat(item)}
                  activeOpacity={0.85}
                >
                  <View style={styles.ticketHeader}>
                    <Text style={styles.ticketCategory}>{getCategoryLabel(item.category)}</Text>
                    <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: badge.color }]}>{badge.label}</Text>
                    </View>
                  </View>
                  <Text style={styles.ticketDescription} numberOfLines={2}>{item.description}</Text>
                  <View style={styles.ticketFooter}>
                    <Text style={styles.ticketDate}>{new Date(item.createdAt).toLocaleDateString('pt-BR')}</Text>
                    <Text style={styles.viewChatText}>{t('view_chat', 'Ver conversa →')}</Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>

        {/* MODAL 1: CHAT DO ATENDIMENTO */}
        <Modal 
          visible={chatModalVisible} 
          animationType="slide" 
          onRequestClose={() => { setChatModalVisible(false); fetchTickets(); }}
        >
          <KeyboardAvoidingView 
            style={styles.keyboardContainer}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <View style={styles.chatContainer}>
              <View style={[styles.chatHeader, { paddingTop: dynamicTopPadding }]}>
                <TouchableOpacity 
                  onPress={() => { setChatModalVisible(false); fetchTickets(); }} 
                  style={styles.backButton}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close" size={28} color="#F8FAFC" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>{t('ticket_number', 'Chamado')} #{activeTicket?.id.substring(0,6).toUpperCase()}</Text>
                <View style={{ width: 40 }} />
              </View>

              <ScrollView 
                style={styles.chatBody} 
                ref={scrollViewRef}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
              >
                {/* Mensagem Inicial do Passageiro */}
                <View style={[styles.chatBubble, styles.chatBubbleRight]}>
                  <Text style={styles.chatBubbleTextRight}>{activeTicket?.description}</Text>
                </View>

                {/* Respostas da equipe de Suporte e do Passageiro */}
                {activeTicket?.messages?.map((msg) => {
                  const isPassenger = msg.sender === 'PASSENGER';
                  return (
                    <View key={msg.id} style={[styles.chatBubble, isPassenger ? styles.chatBubbleRight : styles.chatBubbleLeft]}>
                      {!isPassenger && <Text style={styles.adminLabel}>{t('support_team', 'Suporte Nobai')}</Text>}
                      <Text style={isPassenger ? styles.chatBubbleTextRight : styles.chatBubbleTextLeft}>
                        {msg.message}
                      </Text>
                    </View>
                  );
                })}
              </ScrollView>

              {(activeTicket?.status === 'RESOLVED' || activeTicket?.status === 'CLOSED') ? (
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
                    placeholder={t('type_reply_placeholder', 'Digite sua resposta...')}
                    placeholderTextColor="#94A3B8"
                    value={replyMessage}
                    onChangeText={setReplyMessage}
                    multiline
                  />
                  <TouchableOpacity 
                    style={[styles.sendBtn, isSendingReply && { opacity: 0.6 }]} 
                    onPress={handleSendReply}
                    disabled={isSendingReply}
                    activeOpacity={0.85}
                  >
                    {isSendingReply ? (
                      <ActivityIndicator size="small" color="#0B1220" />
                    ) : (
                      <Ionicons name="send" size={18} color="#0B1220" />
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* MODAL 2: CRIAR CHAMADO */}
        <Modal 
          visible={createModalVisible} 
          animationType="slide" 
          transparent 
          onRequestClose={() => setCreateModalVisible(false)}
        >
          <KeyboardAvoidingView 
            style={styles.keyboardContainer} 
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
              <View style={styles.modalOverlay}>
                <Pressable 
                  style={[styles.modalContent, { paddingBottom: dynamicBottomPadding }]} 
                  onPress={(e) => e.stopPropagation()}
                >
                  <View style={styles.modalHeader}>
                    <Text style={styles.modalTitle}>{getCategoryLabel(selectedCategory)}</Text>
                    <TouchableOpacity 
                      onPress={() => setCreateModalVisible(false)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="close" size={24} color="#CBD5E1" />
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.inputLabel}>Selecione a Corrida</Text>
                  {rides.length === 0 ? (
                    <Text style={styles.noRidesText}>Nenhuma corrida encontrada no histórico.</Text>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
                      {rides.map((r) => (
                        <TouchableOpacity 
                          key={r.id} 
                          onPress={() => setSelectedRideId(r.id)}
                          activeOpacity={0.8}
                          style={[
                            styles.rideCard,
                            selectedRideId === r.id && styles.rideCardSelected
                          ]}
                        >
                          <Text style={styles.rideDate}>
                            {r.createdAt ? new Date(r.createdAt).toLocaleDateString('pt-BR') : 'Data N/A'}
                          </Text>
                          <Text style={styles.rideDriver}>
                            Motorista: {r.driver?.fullName || 'Não atribuído'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}

                  <Text style={styles.inputLabel}>{t('describe_problem', 'Descreva o ocorrido')}</Text>
                  <TextInput
                    style={styles.textArea}
                    placeholder={t('ticket_description_placeholder', 'Conte com detalhes o que aconteceu...')}
                    placeholderTextColor="#94A3B8"
                    value={description}
                    onChangeText={setDescription}
                    multiline
                    numberOfLines={4}
                    textAlignVertical="top"
                  />

                  <TouchableOpacity 
                    style={[styles.submitButton, (isSubmitting || description.trim().length < 10 || !selectedRideId) && styles.buttonDisabled]} 
                    onPress={handleSubmitTicket}
                    disabled={isSubmitting || description.trim().length < 10 || (rides.length > 0 && !selectedRideId)}
                    activeOpacity={0.85}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator color="#0B1220" />
                    ) : (
                      <Text style={styles.submitButtonText}>{t('send_ticket_btn', 'Enviar Chamado')}</Text>
                    )}
                  </TouchableOpacity>
                </Pressable>
              </View>
            </TouchableWithoutFeedback>
          </KeyboardAvoidingView>
        </Modal>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: { flex: 1 },
  container: { flex: 1, backgroundColor: '#060B14' },
  header: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between', 
    paddingHorizontal: 20, 
    paddingBottom: 14, 
    backgroundColor: '#0C1424',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)'
  },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#F8FAFC' },
  content: { flex: 1, paddingHorizontal: 20 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#F8FAFC', marginBottom: 14, marginTop: 16 },
  categoriesGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 12 },
  categoryCard: { width: '48%', backgroundColor: '#111A2E', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.2)', marginBottom: 12 },
  categoryIconBg: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  categoryTitle: { fontSize: 13, fontWeight: '700', color: '#F8FAFC', marginBottom: 4 },
  emptyCard: { backgroundColor: '#111A2E', borderRadius: 16, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.2)' },
  emptyText: { color: '#94A3B8', fontSize: 13, marginTop: 8 },
  ticketCard: { backgroundColor: '#111A2E', borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.2)' },
  ticketHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  ticketCategory: { fontSize: 14, fontWeight: '800', color: '#F8FAFC' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  statusBadgeText: { fontSize: 11, fontWeight: '800' },
  ticketDescription: { fontSize: 13, color: '#94A3B8', marginBottom: 10, lineHeight: 18 },
  ticketFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.14)', paddingTop: 10 },
  ticketDate: { fontSize: 11, color: '#94A3B8' },
  viewChatText: { fontSize: 12, fontWeight: '800', color: '#FACC15' },
  
  chatContainer: { flex: 1, backgroundColor: '#060B14' },
  chatHeader: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between', 
    paddingHorizontal: 16, 
    paddingBottom: 14, 
    borderBottomWidth: 1, 
    borderBottomColor: 'rgba(148, 163, 184, 0.16)', 
    backgroundColor: '#0C1424' 
  },
  chatBody: { flex: 1, padding: 16 },
  chatBubble: { maxWidth: '80%', padding: 12, borderRadius: 16, marginBottom: 12 },
  chatBubbleRight: { alignSelf: 'flex-end', backgroundColor: '#FACC15', borderBottomRightRadius: 4 },
  chatBubbleLeft: { alignSelf: 'flex-start', backgroundColor: '#111A2E', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.22)', borderBottomLeftRadius: 4 },
  chatBubbleTextRight: { color: '#0B1220', fontSize: 14, fontWeight: '500' },
  chatBubbleTextLeft: { color: '#E2E8F0', fontSize: 14, fontWeight: '500' },
  adminLabel: { fontSize: 11, fontWeight: '800', color: '#38BDF8', marginBottom: 4 },
  inputContainer: { 
    flexDirection: 'row', 
    paddingHorizontal: 12, 
    paddingTop: 10, 
    backgroundColor: '#0C1424', 
    borderTopWidth: 1, 
    borderTopColor: 'rgba(148, 163, 184, 0.16)', 
    alignItems: 'center' 
  },
  chatInput: { 
    flex: 1, 
    backgroundColor: '#111A2E', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.24)', 
    borderRadius: 20, 
    paddingHorizontal: 16, 
    paddingTop: 10, 
    paddingBottom: 10, 
    minHeight: 42, 
    maxHeight: 100, 
    color: '#F8FAFC',
    fontSize: 14 
  },
  sendBtn: { backgroundColor: '#FACC15', width: 42, height: 42, borderRadius: 21, justifyContent: 'center', alignItems: 'center', marginLeft: 10 },
  
  modalOverlay: { flex: 1, backgroundColor: 'rgba(6, 11, 20, 0.78)', justifyContent: 'flex-end' },
  modalContent: { 
    backgroundColor: '#111A2E', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.22)', 
    borderTopLeftRadius: 24, 
    borderTopRightRadius: 24, 
    paddingHorizontal: 22, 
    paddingTop: 22,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 10,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: '#F8FAFC' },
  inputLabel: { fontSize: 13, fontWeight: '700', color: '#CBD5E1', marginBottom: 8 },
  noRidesText: { fontSize: 12, color: '#94A3B8', marginBottom: 16, fontStyle: 'italic' },
  rideCard: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.22)', backgroundColor: '#0C1424', marginRight: 8, minWidth: 140 },
  rideCardSelected: { borderColor: '#FACC15', backgroundColor: '#241D0F' },
  rideDate: { fontWeight: '800', fontSize: 12, color: '#F8FAFC' },
  rideDriver: { fontSize: 11, color: '#94A3B8', marginTop: 2 },
  textArea: { backgroundColor: '#0C1424', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.24)', borderRadius: 14, padding: 12, fontSize: 14, color: '#F8FAFC', minHeight: 100, marginBottom: 18 },
  submitButton: { backgroundColor: '#FACC15', paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  submitButtonText: { color: '#0B1220', fontWeight: '800', fontSize: 15 },
  buttonDisabled: { backgroundColor: '#334155', opacity: 0.7 }
});