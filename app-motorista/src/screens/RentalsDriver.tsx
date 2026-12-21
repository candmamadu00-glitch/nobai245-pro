import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Modal,
  TextInput,
  Alert,
  Linking,
  Switch,
  Platform,
  StatusBar,
  DeviceEventEmitter,
} from 'react-native';
import { useNavigation, useFocusEffect, useRoute } from '@react-navigation/native';
import { Ionicons, Feather } from '@expo/vector-icons';
import { api } from '../services/api';
import { Vehicle3DPreview } from '../components/Vehicle3DPreview';
import { RentalProgressBar } from '../components/RentalProgressBar';
import { RentalChatModal } from '../components/RentalChatModal';
import { RentalPinModal } from '../components/RentalPinModal';
import { RentalReasonModal } from '../components/RentalReasonModal';
import {
  VEHICLE_COLOR_OPTIONS,
  resolveVehicleColorKey,
} from '../utils/vehicleAssets';
import {
  BODY_STYLES,
  FALLBACK_CATALOG_MODELS,
  BodyStyleKey,
  CatalogModelItem,
  RENTAL_SCOPE_OPTIONS,
  FUEL_POLICY_OPTIONS,
  getBodyStyleMeta,
  getDefaultSeatsForBodyStyle,
  formatXof,
  formatShortDate,
  minutesUntil,
} from '../utils/vehicleCatalog';

const TOP_PAD = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 10 : 52;

const STATUS_META: Record<string, { label: string; bg: string; fg: string }> = {
  OPEN: { label: 'Aberto', bg: '#0C1A28', fg: '#60A5FA' },
  NEGOTIATING: { label: 'Negociando', bg: '#241D0F', fg: '#FACC15' },
  AWAITING_PAYMENT: { label: 'Aguard. garantia', bg: '#241D0F', fg: '#FDE68A' },
  CONFIRMED: { label: 'Confirmado', bg: '#0E2421', fg: '#34D399' },
  IN_PROGRESS: { label: 'Em andamento', bg: '#0B2427', fg: '#2DD4BF' },
  DISPUTED: { label: 'Em disputa', bg: '#26141A', fg: '#F87171' },
  ACCEPTED: { label: 'Confirmado', bg: '#0E2421', fg: '#34D399' },
  COMPLETED: { label: 'Concluído', bg: '#0E2421', fg: '#34D399' },
  DECLINED: { label: 'Recusado', bg: '#26141A', fg: '#F87171' },
  CANCELLED: { label: 'Cancelado', bg: '#162238', fg: '#CBD5E1' },
  EXPIRED: { label: 'Expirado', bg: '#162238', fg: '#94A3B8' },
};

const DRV_RESERVATION_STATUSES = ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'DISPUTED', 'ACCEPTED', 'COMPLETED'];

function isDriverContactOpen(req: any): boolean {
  if (typeof req?.isContactUnlocked === 'boolean') return req.isContactUnlocked;
  const s = String(req?.status || '').toUpperCase();
  return ['CONFIRMED', 'IN_PROGRESS', 'DISPUTED', 'COMPLETED'].includes(s) || (s === 'ACCEPTED' && !req?.paymentMode);
}

function round500(n: number): number {
  return Math.max(500, Math.round(n / 500) * 500);
}

export function RentalsDriver() {
  const navigation = useNavigation<any>();
  const route = useRoute() as any;
  const pendingFocusRef = useRef(null as null | { id: string; handled: boolean; fetched: boolean });
  const lastOpenedAtRef = useRef(0);
  const [focusTick, setFocusTick] = useState(0);
  const [tab, setTab] = useState<'requests' | 'confirmed' | 'garage'>('requests');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [requests, setRequests] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<CatalogModelItem[]>(FALLBACK_CATALOG_MODELS);

  // Modal de Contraproposta
  const [offerModalReq, setOfferModalReq] = useState<any | null>(null);
  const [offerAmount, setOfferAmount] = useState('');
  const [offerFuel, setOfferFuel] = useState<'CLIENT' | 'INCLUDED'>('CLIENT');
  const [offerNote, setOfferNote] = useState('');
  const [offerVehicleId, setOfferVehicleId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modais de chat protegido, PIN de retirada e disputa/denúncia
  const [chatReq, setChatReq] = useState<any | null>(null);
  const [pinModalReq, setPinModalReq] = useState<any | null>(null);
  const [reasonModal, setReasonModal] = useState<{ kind: 'DISPUTE' | 'REPORT'; req: any } | null>(null);
  const [reasonSubmitting, setReasonSubmitting] = useState(false);

  // Modal Adicionar Veículo
  const [addOpen, setAddOpen] = useState(false);
  const [newBody, setNewBody] = useState<BodyStyleKey>('SUV_4X4');
  const [newBrand, setNewBrand] = useState('Toyota');
  const [newModel, setNewModel] = useState('Land Cruiser Prado');
  const [newYear, setNewYear] = useState('');
  const [newPlate, setNewPlate] = useState('');
  const [newColor, setNewColor] = useState('Branco');
  const [newSeats, setNewSeats] = useState('7');
  const [newAc, setNewAc] = useState(true);
  const [newScope, setNewScope] = useState<'BISSAU' | 'REGIONS' | 'BOTH'>('BOTH');
  const [newFuel, setNewFuel] = useState<'CLIENT' | 'INCLUDED'>('CLIENT');

  const loadAll = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [reqRes, vehRes, catRes] = await Promise.all([
        api.get('/rentals/driver/requests'),
        api.get('/rentals/driver/vehicles'),
        api.get('/rentals/catalog').catch(() => ({ data: { models: FALLBACK_CATALOG_MODELS } })),
      ]);
      setRequests(Array.isArray(reqRes.data?.items) ? reqRes.data.items : []);
      setVehicles(Array.isArray(vehRes.data?.items) ? vehRes.data.items : []);
      if (Array.isArray(catRes.data?.models) && catRes.data.models.length > 0) {
        setCatalog(catRes.data.models);
      }
    } catch {
      if (!silent) {
        Alert.alert('Erro', 'Não foi possível carregar o módulo de aluguéis.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('nobai:notifications-incoming', () => loadAll(true));
    const rentalSub = DeviceEventEmitter.addListener('nobai:rental-updated', () => loadAll(true));
    const timer = setInterval(() => loadAll(true), 30000);
    return () => {
      sub.remove();
      rentalSub.remove();
      clearInterval(timer);
    };
  }, [loadAll]);

  const routeParams = route?.params || {};
  const focusOpenedAt = Number(routeParams.openedAt || 0);
  const focusRequestId = routeParams.focusRequestId ? String(routeParams.focusRequestId) : '';

  useEffect(() => {
    if (!focusOpenedAt && !focusRequestId) return;
    if (focusOpenedAt && lastOpenedAtRef.current === focusOpenedAt) return;
    lastOpenedAtRef.current = focusOpenedAt || Date.now();
    pendingFocusRef.current = { id: focusRequestId, handled: false, fetched: false };
    loadAll(true).finally(() => {
      if (pendingFocusRef.current) {
        pendingFocusRef.current.fetched = true;
        setFocusTick((n) => n + 1);
      }
    });
  }, [focusOpenedAt, focusRequestId, loadAll]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || pending.handled || !pending.fetched) return;
    if (pending.id) {
      const found = requests.find((r) => String(r.id) === pending.id);
      if (found) {
        setTab(DRV_RESERVATION_STATUSES.includes(found.status) ? 'confirmed' : 'requests');
        pending.handled = true;
        return;
      }
    }
    const hasConfirmed = requests.some((r) => DRV_RESERVATION_STATUSES.includes(r.status));
    const hasActive = requests.some((r) => ['OPEN', 'NEGOTIATING'].includes(r.status));
    setTab(hasConfirmed && !hasActive ? 'confirmed' : 'requests');
    pending.handled = true;
  }, [requests, focusTick]);

  const activeRequests = requests.filter((r) => ['OPEN', 'NEGOTIATING'].includes(r.status));
  const confirmedRequests = requests.filter((r) => DRV_RESERVATION_STATUSES.includes(r.status));

  function openCounterModal(req: any) {
    setOfferModalReq(req);
    setOfferAmount(String(req.currentOfferXof || req.referenceTotalXof));
    setOfferFuel(req.fuelPolicy === 'INCLUDED' ? 'INCLUDED' : 'CLIENT');
    setOfferNote('');
    setOfferVehicleId(vehicles.find((v) => v.isAvailable)?.id || vehicles[0]?.id || null);
  }

  async function handleAccept(req: any) {
    const finalPrice = Number(req.finalPriceXof || req.currentOfferXof || 0);
    const commPct = Number(req.commissionPercent ?? 10);
    const comm = Math.round((finalPrice * commPct) / 100);
    const net = finalPrice - comm;
    Alert.alert(
      'Aceitar Valor Acordado',
      `Valor fechado: ${formatXof(finalPrice)}\nTaxa Nô Bai (${commPct}%): ${formatXof(comm)}\nSeu valor líquido: ${formatXof(net)}\n\nApós aceitar, o passageiro fará a garantia no app para liberar contatos e PIN.`,
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Aceitar Proposta',
          onPress: async () => {
            try {
              setSubmitting(true);
              const chosenId = vehicles.find((v) => v.isAvailable && v.bodyStyle === req.desiredBodyStyle)?.id || vehicles[0]?.id;
              await api.post(`/rentals/driver/requests/${req.id}/accept`, { vehicleId: chosenId });
              Alert.alert('Proposta aceita!', 'Acompanhe na aba Reservas. Assim que a garantia for confirmada, contatos e PIN serão liberados.');
              setTab('confirmed');
              loadAll(true);
            } catch (err: any) {
              Alert.alert('Ops', err?.response?.data?.error || 'Não foi possível aceitar este pedido.');
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  }

  function handleConfirmCashHold(req: any) {
    const finalPrice = Number(req.finalPriceXof ?? req.currentOfferXof ?? 0);
    const commPct = Number(req.commissionPercent ?? 10);
    const commAmt = Number(req.commissionAmountXof ?? Math.round((finalPrice * commPct) / 100));
    Alert.alert(
      'Garantir taxa pela carteira',
      `O passageiro pediu para pagar ${formatXof(finalPrice)} em dinheiro na retirada.\n\nA taxa de ${formatXof(commAmt)} será reservada da sua carteira para liberar contatos e PIN imediatamente.`,
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Confirmar Reserva',
          onPress: async () => {
            try {
              setSubmitting(true);
              await api.post(`/rentals/driver/requests/${req.id}/confirm-cash-hold`, {});
              Alert.alert('Reserva confirmada!', 'Contatos liberados. Lembre-se de validar o PIN do passageiro ao entregar o veículo.');
              loadAll(true);
            } catch (err: any) {
              const status = err?.response?.status;
              const body = err?.response?.data;
              if (status === 402 && body?.code === 'INSUFFICIENT_WALLET_BALANCE') {
                Alert.alert(
                  'Saldo insuficiente',
                  body.error || 'Recarregue sua carteira para garantir a comissão e liberar os contatos.',
                  [
                    { text: 'Agora não', style: 'cancel' },
                    { text: 'Ir para Carteira', onPress: () => navigation.navigate('Wallet') },
                  ]
                );
              } else {
                Alert.alert('Erro', body?.error || 'Não foi possível reservar a taxa.');
              }
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  }

  async function handleDriverSubmitReason(reason: string) {
    if (!reasonModal || reasonSubmitting) return;
    setReasonSubmitting(true);
    try {
      if (reasonModal.kind === 'DISPUTE') {
        await api.post(`/rentals/driver/requests/${reasonModal.req.id}/dispute`, { reason });
        Alert.alert('Disputa aberta', 'Nossa equipe de suporte recebeu seu relato e vai analisar o caso.');
      } else {
        await api.post(`/rentals/driver/requests/${reasonModal.req.id}/report-bypass`, { details: reason });
        Alert.alert('Denúncia enviada', 'Obrigado por ajudar a manter o Nô Bai 245 seguro.');
      }
      setReasonModal(null);
      loadAll(true);
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível registrar o envio.');
    } finally {
      setReasonSubmitting(false);
    }
  }

  async function handleSendOffer() {
    if (!offerModalReq) return;
    const numeric = round500(Number(String(offerAmount).replace(/\D/g, '')));
    const min = Number(offerModalReq.minAllowedTotalXof || 0);
    const max = round500(Number(offerModalReq.referenceTotalXof || 0) * 1.5);
    if (!numeric || numeric < min || numeric > max) {
      return Alert.alert('Valor fora do limite', `Informe entre ${formatXof(min)} e ${formatXof(max)}.`);
    }
    try {
      setSubmitting(true);
      await api.post(`/rentals/driver/requests/${offerModalReq.id}/offer`, {
        amountXof: numeric,
        fuelPolicy: offerFuel,
        message: offerNote.trim() || undefined,
        vehicleId: offerVehicleId || undefined,
      });
      setOfferModalReq(null);
      Alert.alert('Proposta enviada!', 'O passageiro foi notificado e pode aceitar ou responder.');
      loadAll(true);
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Falha ao enviar contraproposta.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecline(req: any) {
    Alert.alert('Recusar pedido', 'Deseja recusar esta solicitação direta?', [
      { text: 'Não', style: 'cancel' },
      {
        text: 'Recusar',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.post(`/rentals/driver/requests/${req.id}/decline`, { reason: 'Indisponível nesta data' });
            loadAll(true);
          } catch {}
        },
      },
    ]);
  }

  async function handleComplete(req: any) {
    Alert.alert('Concluir aluguel', 'Confirmar que o serviço de aluguel foi finalizado?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Concluir',
        onPress: async () => {
          try {
            await api.post(`/rentals/driver/requests/${req.id}/complete`);
            loadAll(true);
          } catch (err: any) {
            Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível concluir.');
          }
        },
      },
    ]);
  }

  async function handleToggleVehicle(v: any, nextVal: boolean) {
    try {
      setVehicles((prev) => prev.map((it) => (it.id === v.id ? { ...it, isAvailable: nextVal } : it)));
      await api.patch(`/rentals/driver/vehicles/${v.id}`, { isAvailable: nextVal });
    } catch {
      loadAll(true);
    }
  }

  async function handleDeleteVehicle(v: any) {
    Alert.alert('Remover veículo', `Remover ${v.brand} ${v.model} (${v.plate}) do aluguel?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/rentals/driver/vehicles/${v.id}`);
            loadAll(true);
          } catch {
            Alert.alert('Erro', 'Não foi possível remover este veículo.');
          }
        },
      },
    ]);
  }

  async function handleCreateVehicle() {
    if (!newBrand.trim() || !newModel.trim() || !newPlate.trim()) {
      return Alert.alert('Campos obrigatórios', 'Informe marca, modelo e matrícula/placa.');
    }
    try {
      setSubmitting(true);
      await api.post('/rentals/driver/vehicles', {
        bodyStyle: newBody,
        brand: newBrand.trim(),
        model: newModel.trim(),
        year: newYear ? Number(newYear) : undefined,
        plate: newPlate.trim().toUpperCase(),
        color: newColor.trim() || 'Branco',
        seats: Math.max(1, Number(newSeats) || getDefaultSeatsForBodyStyle(newBody)),
        hasAirConditioning: newAc,
        rentalScope: newScope,
        fuelPolicy: newFuel,
      });
      setAddOpen(false);
      setNewPlate('');
      setNewYear('');
      Alert.alert('Veículo enviado!', 'Seu veículo foi cadastrado e aguarda aprovação rápida da equipe.');
      loadAll(true);
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível cadastrar o veículo.');
    } finally {
      setSubmitting(false);
    }
  }

  function openWhatsApp(phone?: string | null, code?: string) {
    if (!phone) return;
    const digits = phone.replace(/\D/g, '');
    Linking.openURL(`https://wa.me/${digits}?text=${encodeURIComponent(`Olá! Sobre o aluguel Nô Bai ${code || ''}.`)}`).catch(() => {});
  }

  const modelsForNewBody = catalog.filter((m) => String(m.bodyStyle).toUpperCase() === newBody).slice(0, 6);

  return (
    <View style={st.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0B1220" translucent />

      {/* Header premium */}
      <View style={st.header}>
        <View style={st.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={st.backBtn}>
            <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={st.headerKicker}>NÔ BAI 245 • PARCEIRO</Text>
            <Text style={st.headerTitle}>Aluguéis & Frota</Text>
          </View>
          <TouchableOpacity onPress={() => setAddOpen(true)} style={st.addHeaderBtn}>
            <Ionicons name="add" size={20} color="#0F2537" />
          </TouchableOpacity>
        </View>

        <View style={st.tabBar}>
          {[
            { id: 'requests', label: `Pedidos (${activeRequests.length})` },
            { id: 'confirmed', label: `Reservas (${confirmedRequests.length})` },
            { id: 'garage', label: `Garagem (${vehicles.length})` },
          ].map((t) => {
            const active = tab === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => setTab(t.id as any)}
                style={[st.tabItem, active && st.tabItemActive]}
              >
                <Text style={[st.tabText, active && st.tabTextActive]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={st.center}>
          <ActivityIndicator size="large" color="#00A87E" />
          <Text style={st.loadingText}>Carregando aluguéis...</Text>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 14, paddingBottom: 36 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(true); }} />}
        >
          {tab === 'requests' && (
            activeRequests.length === 0 ? (
              <View style={st.emptyCard}>
                <Vehicle3DPreview bodyStyle="SUV_4X4" color="Branco" width={190} height={100} />
                <Text style={st.emptyTitle}>Nenhum pedido aberto no momento</Text>
                <Text style={st.emptySub}>
                  Mantenha seu veículo aprovado e disponível na aba Garagem para receber ofertas de aluguel em Bissau e nas Regiões.
                </Text>
                <TouchableOpacity onPress={() => setTab('garage')} style={st.emptyBtn}>
                  <Text style={st.emptyBtnText}>Abrir minha Garagem</Text>
                </TouchableOpacity>
              </View>
            ) : (
              activeRequests.map((req) => {
                const badge = STATUS_META[req.status] || STATUS_META.OPEN;
                const bodyMeta = getBodyStyleMeta(req.desiredBodyStyle);
                const expMin = minutesUntil(req.expiresAt);
                const isMyTurn = req.lastOfferBy === 'PASSENGER';
                const commPct = Number(req.commissionPercent ?? 10);
                const netPreview = Number(req.currentOfferXof || 0) - Math.round((Number(req.currentOfferXof || 0) * commPct) / 100);
                return (
                  <View key={req.id} style={st.card}>
                    <View style={st.cardTop}>
                      <View style={st.previewBox}>
                        <Vehicle3DPreview
                          bodyStyle={req.desiredBodyStyle}
                          color={req.selectedVehicle?.color || 'Branco'}
                          width={106}
                          height={58}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={st.badgeRow}>
                          <Text style={st.reqCode}>{req.code}</Text>
                          <View style={[st.statusBadge, { backgroundColor: badge.bg }]}>
                            <Text style={[st.statusText, { color: badge.fg }]}>{badge.label}</Text>
                          </View>
                        </View>
                        <Text style={st.reqTitle}>
                          {bodyMeta.label} • {req.minSeats}+ lug. {req.needsAirConditioning ? '• AC' : ''}
                        </Text>
                        <Text style={st.reqSub}>
                          Cliente: {req.passenger?.fullName || 'Passageiro'} • ★ {Number(req.passenger?.ratingAverage || 5).toFixed(1)}
                        </Text>
                        <Text style={st.turnHint}>
                          {isMyTurn ? 'Sua vez de responder' : 'Aguardando passageiro'} • Rodada {req.roundsUsed}/{req.maxRounds} • {expMin} min
                        </Text>
                      </View>
                    </View>

                    {/* 4 tags obrigatórias */}
                    <View style={st.tagsWrap}>
                      <View style={st.tag}>
                        <Ionicons name="location-outline" size={12} color="#CBD5E1" />
                        <Text style={st.tagText}>{req.regionName}</Text>
                      </View>
                      <View style={st.tag}>
                        <Ionicons name="calendar-outline" size={12} color="#CBD5E1" />
                        <Text style={st.tagText}>{req.days} dia(s) • {formatShortDate(req.startDate)}</Text>
                      </View>
                      <View style={st.tag}>
                        <Ionicons name="flame-outline" size={12} color="#CBD5E1" />
                        <Text style={st.tagText}>{req.fuelPolicy === 'INCLUDED' ? 'Comb. incluso' : 'Comb. cliente'}</Text>
                      </View>
                      <View style={st.tag}>
                        <Ionicons name="person-outline" size={12} color="#CBD5E1" />
                        <Text style={st.tagText}>Com motorista</Text>
                      </View>
                    </View>

                    {req.notes ? (
                      <Text style={st.noteBox}>Obs: {req.notes}</Text>
                    ) : null}

                    {/* Bloco de preço e líquido */}
                    <View style={st.pricePanel}>
                      <View>
                        <Text style={st.priceLabel}>Oferta atual</Text>
                        <Text style={st.priceBig}>{formatXof(req.currentOfferXof)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={st.priceRef}>Ref: {formatXof(req.referenceTotalXof)}</Text>
                        <Text style={st.priceNet}>Você recebe: {formatXof(netPreview)}</Text>
                      </View>
                    </View>

                    {/* Botões */}
                    <View style={st.actionsRow}>
                      {isMyTurn && (
                        <TouchableOpacity onPress={() => handleAccept(req)} style={st.btnAccept}>
                          <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />
                          <Text style={st.btnAcceptText}>Aceitar</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity onPress={() => openCounterModal(req)} style={st.btnCounter}>
                        <Ionicons name="swap-horizontal" size={16} color="#FACC15" />
                        <Text style={st.btnCounterText}>Contrapropor</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setChatReq(req)} style={st.escChatIconBtn}>
                        <Ionicons name="chatbubble-ellipses-outline" size={18} color="#F8FAFC" />
                      </TouchableOpacity>
                      {req.requestMode === 'DIRECT' && (
                        <TouchableOpacity onPress={() => handleDecline(req)} style={st.btnDecline}>
                          <Ionicons name="close" size={18} color="#F87171" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })
            )
          )}

          {tab === 'confirmed' && (
            confirmedRequests.length === 0 ? (
              <View style={st.emptyCard}>
                <Ionicons name="shield-checkmark-outline" size={44} color="#94A3B8" />
                <Text style={st.emptyTitle}>Nenhum aluguel confirmado</Text>
                <Text style={st.emptySub}>Assim que você e o passageiro fecharem acordo, telefone e ponto de encontro aparecem aqui.</Text>
              </View>
            ) : (
              confirmedRequests.map((req) => {
                const badge = STATUS_META[req.status] || STATUS_META.ACCEPTED;
                const unlocked = isDriverContactOpen(req);
                const isAwaiting = req.status === 'AWAITING_PAYMENT';
                const isCashReq = isAwaiting && req.paymentStatus === 'AWAITING_DRIVER_HOLD';
                const isConfirmed = req.status === 'CONFIRMED';
                const isInProgress = req.status === 'IN_PROGRESS';
                const isDisputed = req.status === 'DISPUTED';
                const isLegacyAccepted = req.status === 'ACCEPTED' && !req.paymentMode;
                const finalPrice = Number(req.finalPriceXof ?? req.currentOfferXof ?? 0);
                const commPct = Number(req.commissionPercent ?? 10);
                const commAmt = Number(req.commissionAmountXof ?? Math.round((finalPrice * commPct) / 100));
                const borderCol = isAwaiting || isDisputed ? '#F59E0B' : '#00A87E';
                return (
                  <View key={req.id} style={[st.card, { borderColor: borderCol, borderWidth: 1.5 }]}>
                    <View style={st.badgeRow}>
                      <Text style={st.reqCode}>{req.code} • {req.regionName}</Text>
                      <View style={[st.statusBadge, { backgroundColor: badge.bg }]}>
                        <Text style={[st.statusText, { color: badge.fg }]}>{badge.label}</Text>
                      </View>
                    </View>

                    <RentalProgressBar status={req.status} />

                    <Text style={st.reqTitle}>
                      {req.selectedVehicle ? `${req.selectedVehicle.brand} ${req.selectedVehicle.model} (${req.selectedVehicle.plate})` : getBodyStyleMeta(req.desiredBodyStyle).label}
                    </Text>
                    <Text style={st.confirmedLine}>
                      Passageiro: {req.passenger?.fullName} •{' '}
                      {unlocked && req.passenger?.phone
                        ? `Tel: ${req.passenger.phone}`
                        : 'Contato liberado após garantia'}
                    </Text>
                    <Text style={st.confirmedLine}>Local: {req.pickupAddress}</Text>
                    <Text style={st.confirmedLine}>Início: {formatShortDate(req.startDate)} • {req.days} dia(s) • {req.fuelPolicy === 'INCLUDED' ? 'Combustível incluso' : 'Combustível do cliente'}</Text>

                    <View style={[st.pricePanel, { backgroundColor: '#0E2421', borderColor: 'rgba(0, 168, 126, 0.45)' }]}>
                      <View>
                        <Text style={st.priceLabel}>Valor acordado</Text>
                        <Text style={[st.priceBig, { color: '#34D399' }]}>{formatXof(finalPrice)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={st.priceRef}>Taxa ({commPct}%): {formatXof(commAmt)}</Text>
                        <Text style={[st.priceNet, { color: '#FDE68A' }]}>Líquido: {formatXof(req.driverNetAmountXof)}</Text>
                      </View>
                    </View>

                    {isAwaiting && (
                      <View style={st.escAlertBox}>
                        <Text style={st.escAlertText}>
                          {isCashReq
                            ? `Cliente quer pagar ${formatXof(finalPrice)} em dinheiro na retirada. Garanta a taxa de ${formatXof(commAmt)} pela carteira para liberar contato e PIN.`
                            : 'Aguardando o passageiro confirmar a garantia no app (sinal, valor total ou dinheiro). Use o chat protegido se precisar combinar detalhes.'}
                        </Text>
                        {isCashReq && (
                          <TouchableOpacity onPress={() => handleConfirmCashHold(req)} style={st.escCashHoldBtn}>
                            <Ionicons name="wallet-outline" size={16} color="#05221B" />
                            <Text style={st.escCashHoldBtnText}>Garantir taxa ({formatXof(commAmt)}) e liberar</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    )}

                    {isConfirmed && (
                      <View style={st.escPinActionBox}>
                        <Text style={st.escPinActionTitle}>Reserva garantida — falta validar o PIN</Text>
                        <Text style={st.escPinActionSub}>
                          {req.paymentMode === 'CASH_HOLD'
                            ? `Receba ${formatXof(req.remainingOnPickupXof || finalPrice)} na entrega e valide o PIN.`
                            : Number(req.remainingOnPickupXof || 0) > 0
                            ? `Sinal pago no app. Receba ${formatXof(req.remainingOnPickupXof)} na retirada e valide o PIN.`
                            : '100% garantido no app. Peça o PIN de 6 dígitos na entrega das chaves.'}
                        </Text>
                        <TouchableOpacity onPress={() => setPinModalReq(req)} style={st.escPinBtn}>
                          <Ionicons name="key-outline" size={16} color="#05221B" />
                          <Text style={st.escPinBtnText}>Validar PIN de Retirada</Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {isInProgress && (
                      <View style={st.escInProgBox}>
                        <Ionicons name="car-sport-outline" size={16} color="#0F766E" />
                        <Text style={st.escInProgText}>
                          Retirada confirmada! Ao receber o veículo, peça ao passageiro para concluir no app ou conclua após o fim do período.
                        </Text>
                      </View>
                    )}

                    {isDisputed && (
                      <View style={st.escDisputeBox}>
                        <Ionicons name="alert-circle" size={16} color="#991B1B" />
                        <Text style={st.escDisputeText}>
                          Disputa em análise pelo suporte{req.disputeReason ? `: “${req.disputeReason}”` : '.'}
                        </Text>
                      </View>
                    )}

                    <View style={st.actionsRow}>
                      {unlocked && req.passenger?.phone ? (
                        <>
                          <TouchableOpacity onPress={() => Linking.openURL(`tel:${req.passenger.phone}`).catch(() => {})} style={st.btnCall}>
                            <Ionicons name="call" size={15} color="#FFFFFF" />
                            <Text style={st.btnAcceptText}>Ligar</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => openWhatsApp(req.passenger.phone, req.code)} style={st.btnWa}>
                            <Ionicons name="logo-whatsapp" size={15} color="#FFFFFF" />
                            <Text style={st.btnAcceptText}>WhatsApp</Text>
                          </TouchableOpacity>
                        </>
                      ) : null}
                      {req.status !== 'COMPLETED' && (
                        <TouchableOpacity onPress={() => setChatReq(req)} style={st.escChatBtn}>
                          <Ionicons name="chatbubble-ellipses-outline" size={15} color="#F8FAFC" />
                          <Text style={st.escChatBtnText}>{unlocked ? 'Chat' : 'Chat protegido'}</Text>
                        </TouchableOpacity>
                      )}
                      {(isLegacyAccepted || isInProgress) && (
                        <TouchableOpacity onPress={() => handleComplete(req)} style={st.btnCounter}>
                          <Text style={st.btnCounterText}>Concluir</Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {(isConfirmed || isInProgress || isLegacyAccepted) && (
                      <TouchableOpacity
                        onPress={() => setReasonModal({ kind: 'DISPUTE', req })}
                        style={st.escDisputeLink}
                      >
                        <Ionicons name="flag-outline" size={13} color="#991B1B" />
                        <Text style={st.escDisputeLinkText}>Abrir disputa / pedir suporte</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })
            )
          )}

          {tab === 'garage' && (
            <View>
              <TouchableOpacity onPress={() => setAddOpen(true)} style={st.newVehBanner}>
                <View style={st.newVehIcon}>
                  <Ionicons name="add-circle" size={24} color="#EAB308" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={st.newVehTitle}>Adicionar veículo à frota</Text>
                  <Text style={st.newVehSub}>Tem mais de um carro, SUV, Van ou Minibus? Cadastre todos aqui.</Text>
                </View>
                <Feather name="chevron-right" size={20} color="#FACC15" />
              </TouchableOpacity>

              {vehicles.length === 0 ? (
                <View style={st.emptyCard}>
                  <Vehicle3DPreview bodyStyle="VAN" color="Branco" width={190} height={100} />
                  <Text style={st.emptyTitle}>Sua garagem de aluguel está vazia</Text>
                  <Text style={st.emptySub}>Adicione seu primeiro veículo para aparecer para clientes em Bissau e no interior.</Text>
                </View>
              ) : (
                vehicles.map((v) => (
                  <View key={v.id} style={st.card}>
                    <View style={st.garageStage}>
                      <Vehicle3DPreview bodyStyle={v.bodyStyle} color={v.color} width={220} height={112} />
                    </View>
                    <View style={st.badgeRow}>
                      <Text style={st.reqTitle}>{v.brand} {v.model}</Text>
                      <View
                        style={[
                          st.statusBadge,
                          {
                            backgroundColor:
                              v.approvalStatus === 'APPROVED' ? '#D1FAE5' : v.approvalStatus === 'REJECTED' ? '#FEE2E2' : '#FEF3C7',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            st.statusText,
                            {
                              color:
                                v.approvalStatus === 'APPROVED' ? '#047857' : v.approvalStatus === 'REJECTED' ? '#B91C1C' : '#B45309',
                            },
                          ]}
                        >
                          {v.approvalStatus === 'APPROVED' ? 'Aprovado' : v.approvalStatus === 'REJECTED' ? 'Recusado' : 'Em Análise'}
                        </Text>
                      </View>
                    </View>
                    <Text style={st.reqSub}>
                      {getBodyStyleMeta(v.bodyStyle).label} • {v.color} • {v.plate} • {v.seats} lug. • {v.hasAirConditioning ? 'Com AC' : 'Sem AC'}
                    </Text>
                    <View style={st.garageFooter}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Switch
                          value={Boolean(v.isAvailable)}
                          onValueChange={(val) => handleToggleVehicle(v, val)}
                          trackColor={{ false: '#CBD5E1', true: '#10B981' }}
                          thumbColor="#FFFFFF"
                        />
                        <Text style={st.switchLbl}>{v.isAvailable ? 'Visível para clientes' : 'Pausado'}</Text>
                      </View>
                      <TouchableOpacity onPress={() => handleDeleteVehicle(v)} style={st.delBtn}>
                        <Ionicons name="trash-outline" size={18} color="#F87171" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* Modal de Contraproposta */}
      <RentalChatModal
        visible={Boolean(chatReq)}
        requestId={chatReq?.id || null}
        requestCode={chatReq?.code}
        peerName={chatReq?.passenger?.fullName || 'Passageiro'}
        isContactUnlocked={isDriverContactOpen(chatReq)}
        onClose={() => setChatReq(null)}
        onReportBypass={() => {
          const target = chatReq;
          setChatReq(null);
          if (target) setReasonModal({ kind: 'REPORT', req: target });
        }}
      />

      <RentalPinModal
        visible={Boolean(pinModalReq)}
        requestId={pinModalReq?.id || null}
        requestCode={pinModalReq?.code}
        onClose={() => setPinModalReq(null)}
        onVerified={() => loadAll(true)}
      />

      <RentalReasonModal
        visible={Boolean(reasonModal)}
        title={reasonModal?.kind === 'REPORT' ? 'Denunciar tentativa fora do app' : 'Abrir disputa / suporte'}
        subtitle={
          reasonModal?.kind === 'REPORT'
            ? 'Avise nossa equipe se o cliente pediu contato ou pagamento fora do Nô Bai 245.'
            : 'Nossa equipe analisa o histórico da reserva e do chat protegido.'
        }
        placeholder="Descreva o ocorrido..."
        confirmLabel={reasonModal?.kind === 'REPORT' ? 'Enviar denúncia' : 'Abrir disputa'}
        accentColor={reasonModal?.kind === 'REPORT' ? '#0B1220' : '#B91C1C'}
        quickReasons={
          reasonModal?.kind === 'REPORT'
            ? ['Pediu pagamento fora do app', 'Mandou telefone/WhatsApp antes', 'Proposta suspeita']
            : ['Passageiro não compareceu', 'Atraso na devolução', 'Problema com pagamento na retirada']
        }
        loading={reasonSubmitting}
        onClose={() => setReasonModal(null)}
        onSubmit={handleDriverSubmitReason}
      />

      <Modal visible={Boolean(offerModalReq)} transparent animationType="slide" onRequestClose={() => setOfferModalReq(null)}>
        <View style={st.modalBackdrop}>
          <View style={st.modalSheet}>
            <View style={st.modalHeader}>
              <Text style={st.modalTitle}>Enviar Contraproposta</Text>
              <TouchableOpacity onPress={() => setOfferModalReq(null)}>
                <Ionicons name="close" size={24} color="#CBD5E1" />
              </TouchableOpacity>
            </View>

            {offerModalReq && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <Text style={st.modalSub}>
                  Pedido {offerModalReq.code} • {offerModalReq.regionName} • {offerModalReq.days} dia(s)
                </Text>
                <Text style={st.modalRange}>
                  Referência: {formatXof(offerModalReq.referenceTotalXof)} • Piso mínimo: {formatXof(offerModalReq.minAllowedTotalXof)}
                </Text>

                <View style={st.quickPctRow}>
                  {[
                    { label: '-5%', val: round500(offerModalReq.referenceTotalXof * 0.95) },
                    { label: 'Sugerido', val: round500(offerModalReq.referenceTotalXof) },
                    { label: '+5%', val: round500(offerModalReq.referenceTotalXof * 1.05) },
                    { label: '+10%', val: round500(offerModalReq.referenceTotalXof * 1.1) },
                  ].map((q) => (
                    <TouchableOpacity
                      key={q.label}
                      onPress={() => setOfferAmount(String(Math.max(q.val, offerModalReq.minAllowedTotalXof)))}
                      style={st.quickChip}
                    >
                      <Text style={st.quickChipText}>{q.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={st.fLabel}>Seu valor total (XOF)</Text>
                <TextInput
                  style={st.fInput}
                  keyboardType="numeric"
                  value={offerAmount}
                  onChangeText={(t) => setOfferAmount(t.replace(/\D/g, ''))}
                  placeholder="Ex: 50000"
                  placeholderTextColor="#94A3B8"
                />

                <Text style={st.fLabel}>Combustível</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  {FUEL_POLICY_OPTIONS.map((fp) => {
                    const active = offerFuel === fp.key;
                    return (
                      <TouchableOpacity
                        key={fp.key}
                        onPress={() => setOfferFuel(fp.key)}
                        style={[st.selChip, active && st.selChipActive]}
                      >
                        <Text style={[st.selChipText, active && st.selChipTextActive]}>{fp.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={st.fLabel}>Mensagem curta (opcional)</Text>
                <TextInput
                  style={[st.fInput, { height: 70, textAlignVertical: 'top' }]}
                  multiline
                  maxLength={220}
                  value={offerNote}
                  onChangeText={setOfferNote}
                  placeholder="Ex: Veículo revisado com ar-condicionado..."
                  placeholderTextColor="#94A3B8"
                />

                <TouchableOpacity onPress={handleSendOffer} disabled={submitting} style={st.submitBtn}>
                  <Text style={st.submitBtnText}>{submitting ? 'Enviando...' : 'Enviar Contraproposta'}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Modal Adicionar Veículo */}
      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <View style={st.modalBackdrop}>
          <View style={[st.modalSheet, { maxHeight: '90%' }]}>
            <View style={st.modalHeader}>
              <Text style={st.modalTitle}>Cadastrar Veículo para Aluguel</Text>
              <TouchableOpacity onPress={() => setAddOpen(false)}>
                <Ionicons name="close" size={24} color="#CBD5E1" />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={st.modalStage}>
                <Vehicle3DPreview bodyStyle={newBody} color={newColor} width={220} height={112} darkStage />
              </View>

              <Text style={st.fLabel}>Carroceria</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {BODY_STYLES.map((b) => {
                  const active = newBody === b.key;
                  return (
                    <TouchableOpacity
                      key={b.key}
                      onPress={() => {
                        setNewBody(b.key);
                        setNewSeats(String(b.defaultSeats));
                      }}
                      style={[st.selChip, { marginRight: 6 }, active && st.selChipActive]}
                    >
                      <Text style={[st.selChipText, active && st.selChipTextActive]}>{b.shortLabel}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {modelsForNewBody.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                  {modelsForNewBody.map((m, i) => (
                    <TouchableOpacity
                      key={`${m.brand}-${m.model}-${i}`}
                      onPress={() => {
                        setNewBrand(m.brand);
                        setNewModel(m.model);
                        setNewSeats(String(m.defaultSeats));
                        setNewAc(m.defaultAirConditioned);
                      }}
                      style={[st.quickChip, { marginRight: 6 }]}
                    >
                      <Text style={st.quickChipText}>{m.brand} {m.model}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={st.fLabel}>Marca</Text>
                  <TextInput style={st.fInput} value={newBrand} onChangeText={setNewBrand} placeholder="Ex: Toyota" placeholderTextColor="#94A3B8" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={st.fLabel}>Modelo</Text>
                  <TextInput style={st.fInput} value={newModel} onChangeText={setNewModel} placeholder="Ex: Hiace" placeholderTextColor="#94A3B8" />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={st.fLabel}>Matrícula</Text>
                  <TextInput style={st.fInput} value={newPlate} onChangeText={setNewPlate} autoCapitalize="characters" placeholder="RGB-12-34" placeholderTextColor="#94A3B8" />
                </View>
                <View style={{ width: 84 }}>
                  <Text style={st.fLabel}>Ano</Text>
                  <TextInput style={st.fInput} value={newYear} onChangeText={(t) => setNewYear(t.replace(/\D/g, '').slice(0, 4))} keyboardType="numeric" placeholder="2020" placeholderTextColor="#94A3B8" />
                </View>
                <View style={{ width: 84 }}>
                  <Text style={st.fLabel}>Lugares</Text>
                  <TextInput style={st.fInput} value={newSeats} onChangeText={(t) => setNewSeats(t.replace(/\D/g, '').slice(0, 2))} keyboardType="numeric" placeholder="7" placeholderTextColor="#94A3B8" />
                </View>
              </View>

              <Text style={st.fLabel}>Cor</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {VEHICLE_COLOR_OPTIONS.map((c) => {
                  const active = resolveVehicleColorKey(newColor) === c.key;
                  return (
                    <TouchableOpacity
                      key={c.key}
                      onPress={() => setNewColor(c.label)}
                      style={[st.selChip, { marginRight: 6, flexDirection: 'row', alignItems: 'center', gap: 5 }, active && st.selChipActive]}
                    >
                      <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.hex, borderWidth: 1, borderColor: 'rgba(0,0,0,0.2)' }} />
                      <Text style={[st.selChipText, active && st.selChipTextActive]}>{c.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={st.acRowModal}>
                <Text style={st.fLabel}>Possui ar-condicionado</Text>
                <Switch value={newAc} onValueChange={setNewAc} trackColor={{ false: '#CBD5E1', true: '#0EA5E9' }} />
              </View>

              <Text style={st.fLabel}>Atendimento</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
                {RENTAL_SCOPE_OPTIONS.map((sc) => (
                  <TouchableOpacity
                    key={sc.key}
                    onPress={() => setNewScope(sc.key)}
                    style={[st.selChip, newScope === sc.key && st.selChipActive]}
                  >
                    <Text style={[st.selChipText, newScope === sc.key && st.selChipTextActive]}>{sc.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={st.fLabel}>Combustível padrão</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 16 }}>
                {FUEL_POLICY_OPTIONS.map((fp) => (
                  <TouchableOpacity
                    key={fp.key}
                    onPress={() => setNewFuel(fp.key)}
                    style={[st.selChip, newFuel === fp.key && st.selChipActive]}
                  >
                    <Text style={[st.selChipText, newFuel === fp.key && st.selChipTextActive]}>{fp.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity onPress={handleCreateVehicle} disabled={submitting} style={st.submitBtn}>
                <Text style={st.submitBtnText}>{submitting ? 'Salvando...' : 'Cadastrar Veículo'}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  escChatIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  escChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: 10,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.3)',
  },
  escChatBtnText: { color: '#F8FAFC', fontSize: 12.5, fontWeight: '700' },
  escAlertBox: {
    marginTop: 10,
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.5)',
    borderRadius: 12,
    padding: 11,
    gap: 8,
  },
  escAlertText: { fontSize: 12, color: '#FDE68A', lineHeight: 17, fontWeight: '600' },
  escCashHoldBtn: {
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.45)',
    borderRadius: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.34,
    shadowRadius: 10,
    elevation: 6,
  },
  escCashHoldBtnText: { color: '#05221B', fontSize: 13, fontWeight: '900' },
  escPinActionBox: {
    marginTop: 10,
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(0, 168, 126, 0.45)',
    borderRadius: 12,
    padding: 11,
    gap: 6,
  },
  escPinActionTitle: { fontSize: 13, fontWeight: '800', color: '#F8FAFC' },
  escPinActionSub: { fontSize: 12, color: '#CBD5E1', lineHeight: 17 },
  escPinBtn: {
    marginTop: 4,
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.45)',
    borderRadius: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.34,
    shadowRadius: 10,
    elevation: 6,
  },
  escPinBtnText: { color: '#05221B', fontSize: 13.5, fontWeight: '900' },
  escInProgBox: {
    marginTop: 10,
    backgroundColor: '#0E2926',
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.4)',
    borderRadius: 10,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  escInProgText: { color: '#5EEAD4', fontSize: 12, fontWeight: '600', flex: 1, lineHeight: 16 },
  escDisputeBox: {
    marginTop: 10,
    backgroundColor: '#26141A',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    borderRadius: 10,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  escDisputeText: { color: '#FCA5A5', fontSize: 12, fontWeight: '700', flex: 1 },
  escDisputeLink: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 6,
  },
  escDisputeLinkText: { color: '#F87171', fontSize: 12, fontWeight: '700' },
  container: { flex: 1, backgroundColor: '#070C17' },
  header: {
    backgroundColor: '#0B1220',
    paddingTop: TOP_PAD,
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    borderBottomWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.42,
    shadowRadius: 16,
    elevation: 10,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerKicker: { fontSize: 10.5, fontWeight: '800', color: '#EAB308', letterSpacing: 0.8 },
  headerTitle: { fontSize: 19, fontWeight: '900', color: '#F8FAFC' },
  addHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#EAB308',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#EAB308',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#070C17',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tabItem: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  tabItemActive: { backgroundColor: '#EAB308' },
  tabText: { fontSize: 11.5, fontWeight: '800', color: '#94A3B8' },
  tabTextActive: { color: '#0B1220' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { fontSize: 13, color: '#94A3B8', fontWeight: '700' },
  emptyCard: {
    backgroundColor: '#111A2E',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    marginTop: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  emptyTitle: { fontSize: 16, fontWeight: '900', color: '#F8FAFC', marginTop: 10, textAlign: 'center' },
  emptySub: { fontSize: 12.5, color: '#94A3B8', textAlign: 'center', marginTop: 6, lineHeight: 18 },
  emptyBtn: {
    marginTop: 14,
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.45)',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 8,
    elevation: 5,
  },
  emptyBtnText: { color: '#05221B', fontWeight: '900', fontSize: 13 },
  card: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.34,
    shadowRadius: 10,
    elevation: 6,
  },
  cardTop: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  previewBox: {
    backgroundColor: '#0B1220',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    padding: 2,
  },
  badgeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  reqCode: { fontSize: 12, fontWeight: '900', color: '#F8FAFC' },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99 },
  statusText: { fontSize: 10.5, fontWeight: '800' },
  reqTitle: { fontSize: 14.5, fontWeight: '900', color: '#F8FAFC', marginTop: 3 },
  reqSub: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  turnHint: { fontSize: 11, fontWeight: '700', color: '#FBBF24', marginTop: 3 },
  tagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    borderRadius: 99,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  tagText: { fontSize: 11, fontWeight: '700', color: '#E2E8F0' },
  noteBox: {
    marginTop: 8,
    backgroundColor: '#241D0F',
    borderRadius: 10,
    padding: 8,
    fontSize: 12,
    color: '#FDE68A',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.45)',
  },
  pricePanel: {
    marginTop: 10,
    backgroundColor: '#0B1220',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    padding: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  priceLabel: { fontSize: 10.5, fontWeight: '700', color: '#94A3B8' },
  priceBig: { fontSize: 18, fontWeight: '900', color: '#F8FAFC' },
  priceRef: { fontSize: 11, fontWeight: '700', color: '#94A3B8' },
  priceNet: { fontSize: 12, fontWeight: '800', color: '#34D399', marginTop: 2 },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btnAccept: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#047857',
    paddingVertical: 11,
    borderRadius: 12,
  },
  btnCall: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    paddingVertical: 10,
    borderRadius: 12,
  },
  btnWa: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#15803D',
    paddingVertical: 10,
    borderRadius: 12,
  },
  btnAcceptText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  btnCounter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#2B2512',
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAB308',
  },
  btnCounterText: { color: '#FACC15', fontWeight: '900', fontSize: 13 },
  btnDecline: {
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#26141A',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.48)',
  },
  confirmedLine: { fontSize: 12.5, color: '#CBD5E1', marginTop: 3 },
  newVehBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#242010',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(234, 179, 8, 0.65)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  newVehIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  newVehTitle: { fontSize: 14, fontWeight: '900', color: '#FACC15' },
  newVehSub: { fontSize: 11.5, color: '#CBD5E1', marginTop: 1 },
  garageStage: {
    backgroundColor: '#0B1220',
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 6,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  garageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
  },
  switchLbl: { fontSize: 12.5, fontWeight: '700', color: '#CBD5E1' },
  delBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: '#26141A',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.4)',
  },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.72)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#0B1220',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    padding: 18,
    paddingBottom: 28,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: '#F8FAFC' },
  modalSub: { fontSize: 13, fontWeight: '700', color: '#CBD5E1' },
  modalRange: { fontSize: 11.5, color: '#94A3B8', marginTop: 2, marginBottom: 12 },
  modalStage: {
    backgroundColor: '#070C17',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    borderRadius: 16,
    alignItems: 'center',
    paddingVertical: 8,
    marginBottom: 12,
  },
  quickPctRow: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  quickChip: {
    backgroundColor: '#162238',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
  },
  quickChipText: { fontSize: 12, fontWeight: '800', color: '#F8FAFC' },
  fLabel: { fontSize: 12, fontWeight: '800', color: '#CBD5E1', marginBottom: 5 },
  fInput: {
    backgroundColor: '#162238',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    color: '#F8FAFC',
    marginBottom: 10,
  },
  selChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
  },
  selChipActive: { backgroundColor: '#00A87E', borderColor: '#00A87E' },
  selChipText: { fontSize: 12, fontWeight: '700', color: '#CBD5E1' },
  selChipTextActive: { color: '#05221B', fontWeight: '900' },
  acRowModal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  submitBtn: {
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.45)',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.36,
    shadowRadius: 12,
    elevation: 8,
  },
  submitBtnText: { color: '#05221B', fontSize: 14.5, fontWeight: '900' },
});
