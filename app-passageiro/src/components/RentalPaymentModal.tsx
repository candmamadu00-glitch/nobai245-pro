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
  Linking,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';

interface RentalPaymentModalProps {
  visible: boolean;
  request: any | null;
  onClose: () => void;
  onConfirmed: (updatedItem?: any) => void;
  onGoWallet?: () => void;
}

type PayMode = 'DEPOSIT_ESCROW' | 'FULL_ESCROW' | 'CASH_HOLD';
type DigitalMethod = 'ORANGE_MONEY' | 'MTN_MOMO' | 'WALLET';

const API_BASE = '/rentals';

function fmtXof(n?: number | null) {
  return `${Math.round(Number(n || 0)).toLocaleString('pt-BR')} XOF`;
}

export function RentalPaymentModal({
  visible,
  request,
  onClose,
  onConfirmed,
  onGoWallet,
}: RentalPaymentModalProps) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [options, setOptions] = useState(null as any);
  const [mode, setMode] = useState('DEPOSIT_ESCROW' as PayMode);
  const [method, setMethod] = useState('ORANGE_MONEY' as DigitalMethod);
  const [phone, setPhone] = useState('');
  const [pendingUrl, setPendingUrl] = useState(null as string | null);
  const [pendingRef, setPendingRef] = useState(null as string | null);
  const pollRef = useRef(null as any);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const loadOptions = useCallback(async () => {
    if (!request?.id) return;
    setLoading(true);
    try {
      const { data } = await api.get(`${API_BASE}/passenger/requests/${request.id}/payment-options`);
      if (data?.success) {
        setOptions(data);
        if (data.passengerPhone && !phone) setPhone(String(data.passengerPhone));
        if (data.paymentStatus === 'PENDING_PROVIDER') {
          setPendingRef(request.paymentRef || 'PENDENTE');
        }
      }
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível carregar as opções de pagamento.');
    } finally {
      setLoading(false);
    }
  }, [request?.id, request?.paymentRef, phone]);

  const verifyNow = useCallback(
    async (silent = false) => {
      if (!request?.id) return;
      if (!silent) setChecking(true);
      try {
        const { data } = await api.post(`${API_BASE}/passenger/requests/${request.id}/verify-payment`, {});
        const updated = data?.item;
        if (updated && ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(updated.status)) {
          stopPolling();
          setPendingRef(null);
          setPendingUrl(null);
          Alert.alert('Reserva confirmada!', 'Contatos liberados e seu PIN de retirada já está disponível.');
          onConfirmed(updated);
          onClose();
        } else if (!silent) {
          Alert.alert('Ainda pendente', 'A operadora ainda não confirmou o pagamento. Tente novamente em alguns segundos.');
        }
      } catch (err: any) {
        if (!silent) Alert.alert('Erro', err?.response?.data?.error || 'Erro ao verificar pagamento.');
      } finally {
        if (!silent) setChecking(false);
      }
    },
    [request?.id, onConfirmed, onClose, stopPolling]
  );

  useEffect(() => {
    if (!visible || !request?.id) {
      stopPolling();
      return;
    }
    setPendingRef(request.paymentStatus === 'PENDING_PROVIDER' ? request.paymentRef || 'PENDENTE' : null);
    setPendingUrl(null);
    loadOptions();
    return () => stopPolling();
  }, [visible, request?.id, request?.paymentStatus, request?.paymentRef, stopPolling, loadOptions]);

  useEffect(() => {
    if (!visible || !pendingRef) {
      stopPolling();
      return;
    }
    pollRef.current = setInterval(() => verifyNow(true), 6000);
    return () => stopPolling();
  }, [visible, pendingRef, verifyNow, stopPolling]);

  async function handleConfirm() {
    if (!request?.id || !options || submitting) return;
    setSubmitting(true);
    try {
      if (mode === 'CASH_HOLD') {
        const { data } = await api.post(`${API_BASE}/passenger/requests/${request.id}/select-cash`, {});
        if (data?.success) {
          Alert.alert(
            'Aguardando garantia do motorista',
            'O proprietário foi avisado para reservar a taxa na carteira dele. Assim que ele confirmar, os contatos e o PIN serão liberados.'
          );
          onConfirmed(data.item);
          onClose();
        }
        return;
      }

      const payload: any = { mode, method };
      if (method !== 'WALLET') {
        if (!phone.trim() || phone.replace(/\D/g, '').length < 7) {
          Alert.alert('Telefone inválido', 'Informe o número Orange Money ou MTN MoMo (+245).');
          setSubmitting(false);
          return;
        }
        payload.phone = phone.trim();
      }

      const { data } = await api.post(`${API_BASE}/passenger/requests/${request.id}/pay`, payload);
      if (data?.status === 'CONFIRMED') {
        Alert.alert('Reserva confirmada!', 'Valor protegido em custódia. Contatos liberados e PIN disponível!');
        onConfirmed(data.item);
        onClose();
        return;
      }
      if (data?.status === 'PENDING_WEBHOOK') {
        setPendingRef(data.reference || 'PENDENTE');
        if (data.paymentUrl) {
          setPendingUrl(data.paymentUrl);
          Linking.openURL(data.paymentUrl).catch(() => {});
        }
      }
    } catch (err: any) {
      const status = err?.response?.status;
      const body = err?.response?.data;
      if (status === 402 && body?.code === 'INSUFFICIENT_WALLET_BALANCE') {
        Alert.alert(
          'Saldo insuficiente',
          body.error || 'Recarregue sua carteira ou escolha Orange Money / MTN MoMo.',
          [
            { text: 'Usar Orange/MTN', onPress: () => setMethod('ORANGE_MONEY') },
            ...(onGoWallet ? [{ text: 'Ir para Carteira', onPress: () => { onClose(); onGoWallet(); } }] : []),
          ]
        );
      } else {
        Alert.alert('Pagamento não iniciado', body?.error || 'Não foi possível processar agora. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const plans = options?.plans;
  const depositPlan = plans?.DEPOSIT_ESCROW;
  const fullPlan = plans?.FULL_ESCROW;
  const cashPlan = plans?.CASH_HOLD;
  const selectedPlan = mode === 'FULL_ESCROW' ? fullPlan : mode === 'CASH_HOLD' ? cashPlan : depositPlan;
  const walletBalance = Number(options?.passengerWalletBalanceXof || 0);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={st.root}>
        <View style={st.header}>
          <TouchableOpacity onPress={onClose} style={st.iconBtn}>
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={st.headerTitle}>Confirmar Reserva</Text>
            <Text style={st.headerSub}>
              {request?.code || 'Aluguel'} • {fmtXof(request?.finalPriceXof || request?.currentOfferXof)}
            </Text>
          </View>
          <View style={st.escrowPill}>
            <Ionicons name="shield-checkmark" size={13} color="#00D9A3" />
            <Text style={st.escrowPillText}>Protegido</Text>
          </View>
        </View>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={st.content}>
          {loading ? (
            <ActivityIndicator size="large" color="#00A87E" style={{ marginTop: 40 }} />
          ) : pendingRef ? (
            <View style={st.pendingCard}>
              <Ionicons name="time-outline" size={40} color="#00A87E" />
              <Text style={st.pendingTitle}>Aguardando confirmação da operadora</Text>
              <Text style={st.pendingSub}>
                Referência: {pendingRef}. Conclua a autorização no seu celular; esta tela atualiza automaticamente.
              </Text>
              {pendingUrl && (
                <TouchableOpacity onPress={() => Linking.openURL(pendingUrl).catch(() => {})} style={st.btnPrimary}>
                  <Ionicons name="open-outline" size={17} color="#FFFFFF" />
                  <Text style={st.btnPrimaryText}>Abrir link Orange Money</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => verifyNow(false)} style={st.btnDark} disabled={checking}>
                {checking ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="refresh" size={17} color="#FFFFFF" />
                    <Text style={st.btnPrimaryText}>Já paguei — verificar agora</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  stopPolling();
                  setPendingRef(null);
                  setPendingUrl(null);
                }}
                style={st.btnGhost}
              >
                <Text style={st.btnGhostText}>Voltar às opções</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={st.infoBanner}>
                <Ionicons name="lock-closed" size={16} color="#007A5B" />
                <Text style={st.infoText}>
                  Seu dinheiro fica retido com segurança no Nô Bai 245 e só é liberado ao motorista após a entrega com PIN.
                </Text>
              </View>

              <Text style={st.sectionLabel}>1. Escolha como quer pagar</Text>

              {depositPlan && (
                <TouchableOpacity
                  onPress={() => setMode('DEPOSIT_ESCROW')}
                  style={[st.planCard, mode === 'DEPOSIT_ESCROW' && st.planCardActive]}
                >
                  <View style={st.planTop}>
                    <View style={{ flex: 1 }}>
                      <View style={st.tagRow}>
                        <Text style={st.planTitle}>Sinal de Reserva ({depositPlan.effectiveDepositPercent}%)</Text>
                        <View style={st.recBadge}>
                          <Text style={st.recBadgeText}>RECOMENDADO</Text>
                        </View>
                      </View>
                      <Text style={st.planDesc}>
                        Pague {fmtXof(depositPlan.amountDueNowXof)} agora e {fmtXof(depositPlan.remainingOnPickupXof)} na retirada.
                      </Text>
                    </View>
                    <View style={[st.radio, mode === 'DEPOSIT_ESCROW' && st.radioActive]} />
                  </View>
                </TouchableOpacity>
              )}

              {fullPlan && (
                <TouchableOpacity
                  onPress={() => setMode('FULL_ESCROW')}
                  style={[st.planCard, mode === 'FULL_ESCROW' && st.planCardActive]}
                >
                  <View style={st.planTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={st.planTitle}>Pagamento Total (100%)</Text>
                      <Text style={st.planDesc}>
                        {fmtXof(fullPlan.amountDueNowXof)} em custódia. Nada a pagar na entrega das chaves.
                      </Text>
                    </View>
                    <View style={[st.radio, mode === 'FULL_ESCROW' && st.radioActive]} />
                  </View>
                </TouchableOpacity>
              )}

              {options?.allowCashWithWalletHold && cashPlan && (
                <TouchableOpacity
                  onPress={() => setMode('CASH_HOLD')}
                  style={[st.planCard, mode === 'CASH_HOLD' && st.planCardActive]}
                >
                  <View style={st.planTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={st.planTitle}>Dinheiro na retirada</Text>
                      <Text style={st.planDesc}>
                        Pague {fmtXof(cashPlan.remainingOnPickupXof)} em espécie ao motorista. Libera após o motorista garantir a taxa no app.
                      </Text>
                    </View>
                    <View style={[st.radio, mode === 'CASH_HOLD' && st.radioActive]} />
                  </View>
                </TouchableOpacity>
              )}

              {mode !== 'CASH_HOLD' && (
                <>
                  <Text style={[st.sectionLabel, { marginTop: 18 }]}>2. Método de pagamento</Text>
                  <View style={st.methodRow}>
                    <TouchableOpacity
                      onPress={() => setMethod('ORANGE_MONEY')}
                      style={[st.methodChip, method === 'ORANGE_MONEY' && st.methodActive]}
                    >
                      <Ionicons name="phone-portrait-outline" size={16} color={method === 'ORANGE_MONEY' ? '#FFFFFF' : '#0B1220'} />
                      <Text style={[st.methodText, method === 'ORANGE_MONEY' && { color: '#FFFFFF' }]}>Orange</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setMethod('MTN_MOMO')}
                      style={[st.methodChip, method === 'MTN_MOMO' && st.methodActive]}
                    >
                      <Ionicons name="phone-portrait-outline" size={16} color={method === 'MTN_MOMO' ? '#FFFFFF' : '#0B1220'} />
                      <Text style={[st.methodText, method === 'MTN_MOMO' && { color: '#FFFFFF' }]}>MTN</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setMethod('WALLET')}
                      style={[st.methodChip, method === 'WALLET' && st.methodActive]}
                    >
                      <Ionicons name="wallet-outline" size={16} color={method === 'WALLET' ? '#FFFFFF' : '#0B1220'} />
                      <Text style={[st.methodText, method === 'WALLET' && { color: '#FFFFFF' }]}>Carteira</Text>
                    </TouchableOpacity>
                  </View>

                  {method === 'WALLET' ? (
                    <View style={st.walletBox}>
                      <Text style={st.walletLabel}>Saldo disponível</Text>
                      <Text style={st.walletVal}>{fmtXof(walletBalance)}</Text>
                      {walletBalance < Number(selectedPlan?.amountDueNowXof || 0) && onGoWallet && (
                        <TouchableOpacity onPress={() => { onClose(); onGoWallet(); }} style={st.linkBtn}>
                          <Text style={st.linkText}>Recarregar carteira →</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ) : (
                    <View style={{ marginTop: 12 }}>
                      <Text style={st.fieldLabel}>Número {method === 'ORANGE_MONEY' ? 'Orange Money' : 'MTN MoMo'} (+245)</Text>
                      <TextInput
                        value={phone}
                        onChangeText={setPhone}
                        keyboardType="phone-pad"
                        placeholder="+245 955 000 000"
                        placeholderTextColor="#94A3B8"
                        style={st.input}
                      />
                    </View>
                  )}
                </>
              )}

              {selectedPlan && (
                <View style={st.summaryBox}>
                  <View style={st.sumRow}>
                    <Text style={st.sumLabel}>Valor total acordado</Text>
                    <Text style={st.sumVal}>{fmtXof(selectedPlan.finalPriceXof)}</Text>
                  </View>
                  <View style={st.sumRow}>
                    <Text style={st.sumLabel}>Pagar agora no app</Text>
                    <Text style={[st.sumVal, { color: '#008766', fontWeight: '800' }]}>
                      {fmtXof(selectedPlan.amountDueNowXof)}
                    </Text>
                  </View>
                  <View style={st.sumRow}>
                    <Text style={st.sumLabel}>Restante na retirada</Text>
                    <Text style={st.sumVal}>{fmtXof(selectedPlan.remainingOnPickupXof)}</Text>
                  </View>
                </View>
              )}
            </>
          )}
        </ScrollView>

        {!loading && !pendingRef && (
          <View style={st.footer}>
            <TouchableOpacity
              onPress={handleConfirm}
              disabled={submitting || !options}
              style={[st.btnPrimary, (submitting || !options) && { opacity: 0.5 }]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name={mode === 'CASH_HOLD' ? 'cash-outline' : 'shield-checkmark'} size={18} color="#FFFFFF" />
                  <Text style={st.btnPrimaryText}>
                    {mode === 'CASH_HOLD'
                      ? 'Solicitar reserva em dinheiro'
                      : `Pagar ${fmtXof(selectedPlan?.amountDueNowXof)} e liberar contato`}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </View>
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
  headerTitle: { color: '#FFFFFF', fontSize: 16.5, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 12, marginTop: 1 },
  escrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,168,126,0.18)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  escrowPillText: { color: '#00D9A3', fontSize: 11, fontWeight: '800' },
  content: { padding: 14, paddingBottom: 32 },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    padding: 11,
    marginBottom: 16,
  },
  infoText: { flex: 1, fontSize: 12, color: '#065F46', lineHeight: 17, fontWeight: '600' },
  sectionLabel: { fontSize: 13, fontWeight: '800', color: '#0B1220', marginBottom: 8 },
  planCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    padding: 13,
    marginBottom: 9,
  },
  planCardActive: { borderColor: '#00A87E', backgroundColor: '#F0FDF9' },
  planTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tagRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  planTitle: { fontSize: 14, fontWeight: '800', color: '#0B1220' },
  recBadge: { backgroundColor: '#0B1220', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  recBadgeText: { color: '#00D9A3', fontSize: 9.5, fontWeight: '800' },
  planDesc: { fontSize: 12, color: '#475569', marginTop: 4, lineHeight: 17 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#CBD5E1' },
  radioActive: { borderColor: '#00A87E', borderWidth: 6 },
  methodRow: { flexDirection: 'row', gap: 8 },
  methodChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  methodActive: { backgroundColor: '#0B1220', borderColor: '#0B1220' },
  methodText: { fontSize: 13, fontWeight: '700', color: '#0B1220' },
  walletBox: {
    marginTop: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
  },
  walletLabel: { fontSize: 11.5, color: '#64748B', fontWeight: '600' },
  walletVal: { fontSize: 18, fontWeight: '800', color: '#0B1220', marginTop: 2 },
  linkBtn: { marginTop: 6 },
  linkText: { fontSize: 12.5, fontWeight: '800', color: '#008766' },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 5 },
  input: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 15,
    color: '#0B1220',
  },
  summaryBox: {
    marginTop: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 13,
    gap: 7,
  },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sumLabel: { fontSize: 12.5, color: '#475569' },
  sumVal: { fontSize: 13, fontWeight: '700', color: '#0B1220' },
  footer: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 28 : 14,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  btnPrimary: {
    backgroundColor: '#00A87E',
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnDark: {
    backgroundColor: '#0B1220',
    borderRadius: 14,
    paddingVertical: 13,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
  },
  btnPrimaryText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '800' },
  btnGhost: { marginTop: 12, paddingVertical: 8 },
  btnGhostText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  pendingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 22,
    alignItems: 'center',
    marginTop: 16,
    gap: 8,
  },
  pendingTitle: { fontSize: 17, fontWeight: '800', color: '#0B1220', textAlign: 'center' },
  pendingSub: { fontSize: 13, color: '#475569', textAlign: 'center', lineHeight: 19, marginBottom: 6 },
});