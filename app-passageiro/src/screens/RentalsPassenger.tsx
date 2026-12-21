import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';
import { Vehicle3DPreview } from '../components/Vehicle3DPreview';
import { RentalProgressBar } from '../components/RentalProgressBar';
import { RentalChatModal } from '../components/RentalChatModal';
import { RentalPaymentModal } from '../components/RentalPaymentModal';
import { RentalReasonModal } from '../components/RentalReasonModal';
import {
  BODY_STYLES,
  BodyStyleKey,
  FUEL_POLICY_OPTIONS,
  getBodyStyleMeta,
  getDefaultSeatsForBodyStyle,
  formatXof,
  formatShortDate,
  minutesUntil,
} from '../utils/vehicleCatalog';

const TOP_PAD = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 10 : 52;

interface RegionOption {
  key: string;
  label: string;
  scope: 'BISSAU' | 'REGIONS';
  description?: string;
}

const FALLBACK_REGIONS: RegionOption[] = [
  { key: 'BISSAU', label: 'Bissau Capital', scope: 'BISSAU', description: 'Setor Autónomo de Bissau' },
  { key: 'BIOMBO_PRABIS', label: 'Biombo / Prabis', scope: 'REGIONS' },
  { key: 'QUINHAMEL', label: 'Quinhamel', scope: 'REGIONS' },
  { key: 'CACHEU', label: 'Cacheu', scope: 'REGIONS' },
  { key: 'CANCHUNGO', label: 'Canchungo', scope: 'REGIONS' },
  { key: 'OIO_FARIM', label: 'Oio / Farim', scope: 'REGIONS' },
  { key: 'BAFATA', label: 'Bafatá', scope: 'REGIONS' },
  { key: 'GABU', label: 'Gabú', scope: 'REGIONS' },
  { key: 'BUBA', label: 'Buba', scope: 'REGIONS' },
  { key: 'CATIO', label: 'Catió', scope: 'REGIONS' },
  { key: 'BOLAMA', label: 'Bolama / Bubaque', scope: 'REGIONS' },
  { key: 'OUTRA', label: 'Outra Região', scope: 'REGIONS' },
];

const STATUS_META: Record<string, { label: string; bg: string; fg: string }> = {
  OPEN: { label: 'Aguardando ofertas', bg: '#DBEAFE', fg: '#1D4ED8' },
  NEGOTIATING: { label: 'Em negociação', bg: '#FEF3C7', fg: '#B45309' },
  AWAITING_PAYMENT: { label: 'Aguardando garantia', bg: '#FEF3C7', fg: '#92400E' },
  CONFIRMED: { label: 'Confirmado', bg: '#D1FAE5', fg: '#047857' },
  IN_PROGRESS: { label: 'Em andamento', bg: '#CCFBF1', fg: '#0F766E' },
  DISPUTED: { label: 'Em disputa', bg: '#FEE2E2', fg: '#991B1B' },
  ACCEPTED: { label: 'Confirmado', bg: '#D1FAE5', fg: '#047857' },
  COMPLETED: { label: 'Concluído', bg: '#DCFCE7', fg: '#166534' },
  DECLINED: { label: 'Recusado', bg: '#FEE2E2', fg: '#B91C1C' },
  CANCELLED: { label: 'Cancelado', bg: '#E2E8F0', fg: '#475569' },
  EXPIRED: { label: 'Expirado', bg: '#F1F5F9', fg: '#64748B' },
};

const RESERVATION_STATUSES = ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'DISPUTED', 'ACCEPTED', 'COMPLETED'];

function isContactOpen(req: any): boolean {
  if (typeof req?.isContactUnlocked === 'boolean') return req.isContactUnlocked;
  const s = String(req?.status || '').toUpperCase();
  return ['CONFIRMED', 'IN_PROGRESS', 'DISPUTED', 'COMPLETED'].includes(s) || (s === 'ACCEPTED' && !req?.paymentMode);
}

const SEAT_FILTERS = [1, 4, 7, 12, 20];

const START_DAY_OPTIONS = [
  { key: '0', label: 'Hoje', hoursAhead: 2 },
  { key: '1', label: 'Amanhã', hoursAhead: 24 },
  { key: '2', label: '+2 dias', hoursAhead: 48 },
  { key: '7', label: '+7 dias', hoursAhead: 168 },
];

function round500(n: number): number {
  return Math.max(500, Math.round(n / 500) * 500);
}

export function RentalsPassenger() {
  const navigation = useNavigation<any>();
  const route = useRoute() as any;
  const pendingFocusRef = useRef(null as null | { id: string; handled: boolean; fetched: boolean });
  const lastOpenedAtRef = useRef(0);
  const [focusTick, setFocusTick] = useState(0);
  const [tab, setTab] = useState<'explore' | 'negotiations' | 'confirmed'>('explore');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [config, setConfig] = useState<any>({
    bissauDailyPriceXof: 50000,
    regionsDailyPriceXof: 75000,
    minOfferPercent: 80,
    maxOfferPercent: 150,
    commissionPercent: 10,
    maxNegotiationRounds: 3,
    offerExpiryMinutes: 60,
    defaultFuelPolicy: 'CLIENT',
  });
  const [regions, setRegions] = useState<RegionOption[]>(FALLBACK_REGIONS);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);

  // Filtros da frota
  const [scopeFilter, setScopeFilter] = useState<'BISSAU' | 'REGIONS'>('BISSAU');
  const [bodyFilter, setBodyFilter] = useState<'ALL' | BodyStyleKey>('ALL');
  const [minSeatsFilter, setMinSeatsFilter] = useState<number>(1);
  const [acOnlyFilter, setAcOnlyFilter] = useState<boolean>(false);

  // Modal de criação de pedido (Direto ou Aberto)
  const [createVisible, setCreateVisible] = useState(false);
  const [targetVehicle, setTargetVehicle] = useState<any | null>(null);
  const [reqBodyStyle, setReqBodyStyle] = useState<BodyStyleKey>('SEDAN');
  const [reqScope, setReqScope] = useState<'BISSAU' | 'REGIONS'>('BISSAU');
  const [reqRegionKey, setReqRegionKey] = useState<string>('BISSAU');
  const [reqPickup, setReqPickup] = useState('Bissau');
  const [reqDays, setReqDays] = useState<number>(1);
  const [reqStartKey, setReqStartKey] = useState<string>('1');
  const [reqMinSeats, setReqMinSeats] = useState<number>(4);
  const [reqAc, setReqAc] = useState<boolean>(false);
  const [reqFuel, setReqFuel] = useState<'CLIENT' | 'INCLUDED'>('CLIENT');
  const [reqOfferStr, setReqOfferStr] = useState('50000');
  const [reqNotes, setReqNotes] = useState('');

  // Modal de contraproposta
  const [counterReq, setCounterReq] = useState<any | null>(null);
  const [counterDriverId, setCounterDriverId] = useState<string | null>(null);
  const [counterAmountStr, setCounterAmountStr] = useState('');
  const [counterFuel, setCounterFuel] = useState<'CLIENT' | 'INCLUDED'>('CLIENT');
  const [counterNote, setCounterNote] = useState('');

  // Modais de garantia, chat protegido e disputa/denúncia
  const [payModalReq, setPayModalReq] = useState<any | null>(null);
  const [chatReq, setChatReq] = useState<any | null>(null);
  const [reasonModal, setReasonModal] = useState<{ kind: 'DISPUTE' | 'REPORT'; req: any } | null>(null);
  const [reasonSubmitting, setReasonSubmitting] = useState(false);

  const filtersRef = useRef({ scope: scopeFilter, body: bodyFilter, seats: minSeatsFilter, ac: acOnlyFilter });
  filtersRef.current = { scope: scopeFilter, body: bodyFilter, seats: minSeatsFilter, ac: acOnlyFilter };
  const firstFilterRunRef = useRef(true);

  const loadVehicles = useCallback(
    async (scopeVal?: string, bodyVal?: string, seatsVal?: number, acVal?: boolean) => {
      const f = filtersRef.current;
      const s = scopeVal ?? f.scope;
      const b = bodyVal ?? f.body;
      const m = seatsVal ?? f.seats;
      const a = acVal ?? f.ac;
      const qs: string[] = [`scope=${s}`];
      if (b !== 'ALL') qs.push(`bodyStyle=${b}`);
      if (m > 1) qs.push(`minSeats=${m}`);
      if (a) qs.push('acOnly=true');
      const res = await api.get(`/rentals/vehicles?${qs.join('&')}`);
      setVehicles(Array.isArray(res.data?.items) ? res.data.items : []);
      if (res.data?.config) setConfig(res.data.config);
    },
    []
  );

  const loadAll = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true);
        const [cfgRes, reqRes] = await Promise.all([
          api.get('/rentals/config').catch(() => ({ data: {} })),
          api.get('/rentals/passenger/requests').catch(() => ({ data: { items: [] } })),
        ]);
        if (cfgRes.data?.config) setConfig(cfgRes.data.config);
        if (Array.isArray(cfgRes.data?.regions) && cfgRes.data.regions.length > 0) {
          setRegions(cfgRes.data.regions);
        }
        setRequests(Array.isArray(reqRes.data?.items) ? reqRes.data.items : []);
        await loadVehicles();
      } catch {
        if (!silent) {
          Alert.alert('Erro', 'Não foi possível carregar os aluguéis agora.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loadVehicles]
  );

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  useEffect(() => {
    if (firstFilterRunRef.current) {
      firstFilterRunRef.current = false;
      return;
    }
    loadVehicles(scopeFilter, bodyFilter, minSeatsFilter, acOnlyFilter).catch(() => {});
  }, [scopeFilter, bodyFilter, minSeatsFilter, acOnlyFilter, loadVehicles]);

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
        setTab(RESERVATION_STATUSES.includes(found.status) ? 'confirmed' : 'negotiations');
        pending.handled = true;
        return;
      }
    }
    const hasConfirmed = requests.some((r) => RESERVATION_STATUSES.includes(r.status));
    const hasActive = requests.some((r) => ['OPEN', 'NEGOTIATING'].includes(r.status));
    setTab(hasConfirmed && !hasActive ? 'confirmed' : 'negotiations');
    pending.handled = true;
  }, [requests, focusTick]);

  const activeRequests = useMemo(
    () => requests.filter((r) => ['OPEN', 'NEGOTIATING'].includes(r.status)),
    [requests]
  );
  const confirmedRequests = useMemo(
    () => requests.filter((r) => RESERVATION_STATUSES.includes(r.status)),
    [requests]
  );
  const historyRequests = useMemo(
    () => requests.filter((r) => ['DECLINED', 'CANCELLED', 'EXPIRED'].includes(r.status)),
    [requests]
  );

  const computeRefDaily = useCallback(
    (bodyStyle: string, scope: 'BISSAU' | 'REGIONS', veh?: any | null): number => {
      if (veh) {
        const vPrice = scope === 'BISSAU' ? Number(veh.referenceBissauXof || 0) : Number(veh.referenceRegionsXof || 0);
        if (vPrice > 0) return vPrice;
      }
      const catMap = config?.categoryPricesJson;
      if (catMap && typeof catMap === 'object' && catMap[bodyStyle]) {
        const cPrice = scope === 'BISSAU' ? Number(catMap[bodyStyle].bissau || 0) : Number(catMap[bodyStyle].regions || 0);
        if (cPrice > 0) return cPrice;
      }
      return scope === 'BISSAU'
        ? Number(config?.bissauDailyPriceXof || 50000)
        : Number(config?.regionsDailyPriceXof || 75000);
    },
    [config]
  );

  const reqRefDaily = useMemo(
    () => computeRefDaily(reqBodyStyle, reqScope, targetVehicle),
    [computeRefDaily, reqBodyStyle, reqScope, targetVehicle]
  );
  const reqRefTotal = reqRefDaily * reqDays;
  const reqMinAllowed = round500((reqRefTotal * Number(config?.minOfferPercent ?? 80)) / 100);
  const reqMaxAllowed = round500((reqRefTotal * Number(config?.maxOfferPercent ?? 150)) / 100);

  function openCreateForVehicle(veh: any) {
    const nextScope = scopeFilter === 'REGIONS' && veh.rentalScope === 'BISSAU' ? 'BISSAU' : scopeFilter;
    const regionKey = nextScope === 'BISSAU' ? 'BISSAU' : regions.find((r) => r.scope === 'REGIONS')?.key || 'BAFATA';
    const refDaily = computeRefDaily(veh.bodyStyle, nextScope, veh);
    setTargetVehicle(veh);
    setReqBodyStyle(veh.bodyStyle as BodyStyleKey);
    setReqScope(nextScope);
    setReqRegionKey(regionKey);
    setReqDays(1);
    setReqStartKey('1');
    setReqMinSeats(Number(veh.seats || getDefaultSeatsForBodyStyle(veh.bodyStyle)));
    setReqAc(Boolean(veh.hasAirConditioning));
    setReqFuel(veh.fuelPolicy === 'INCLUDED' ? 'INCLUDED' : 'CLIENT');
    setReqOfferStr(String(refDaily));
    setReqNotes('');
    setCreateVisible(true);
  }

  function openCreateForCategory(styleKey: BodyStyleKey) {
    const regionKey = scopeFilter === 'BISSAU' ? 'BISSAU' : regions.find((r) => r.scope === 'REGIONS')?.key || 'BAFATA';
    const refDaily = computeRefDaily(styleKey, scopeFilter, null);
    setTargetVehicle(null);
    setReqBodyStyle(styleKey);
    setReqScope(scopeFilter);
    setReqRegionKey(regionKey);
    setReqDays(1);
    setReqStartKey('1');
    setReqMinSeats(getDefaultSeatsForBodyStyle(styleKey));
    setReqAc(acOnlyFilter);
    setReqFuel(config?.defaultFuelPolicy === 'INCLUDED' ? 'INCLUDED' : 'CLIENT');
    setReqOfferStr(String(refDaily));
    setReqNotes('');
    setCreateVisible(true);
  }

  function syncOfferOnParamChange(nextBody: BodyStyleKey, nextScope: 'BISSAU' | 'REGIONS', nextDays: number) {
    const total = computeRefDaily(nextBody, nextScope, targetVehicle) * nextDays;
    setReqOfferStr(String(total));
  }

  async function handleSubmitRequest() {
    if (!reqPickup.trim()) {
      return Alert.alert('Local obrigatório', 'Informe o local de saída/encontro em Bissau.');
    }
    const offered = round500(Number(String(reqOfferStr).replace(/\D/g, '')));
    if (!offered || offered < reqMinAllowed || offered > reqMaxAllowed) {
      return Alert.alert(
        'Valor fora da faixa',
        `Sua proposta deve ficar entre ${formatXof(reqMinAllowed)} e ${formatXof(reqMaxAllowed)}.`
      );
    }

    const regionObj = regions.find((r) => r.key === reqRegionKey);
    const startOpt = START_DAY_OPTIONS.find((o) => o.key === reqStartKey) || START_DAY_OPTIONS[1];
    const startIso = new Date(Date.now() + startOpt.hoursAhead * 3600000).toISOString();

    try {
      setSubmitting(true);
      await api.post('/rentals/passenger/requests', {
        ...(targetVehicle ? { targetVehicleId: targetVehicle.id } : {}),
        desiredBodyStyle: reqBodyStyle,
        minSeats: reqMinSeats,
        needsAirConditioning: reqAc,
        scope: reqScope,
        regionName: regionObj?.label || (reqScope === 'BISSAU' ? 'Bissau Capital' : 'Outras Regiões'),
        pickupAddress: reqPickup.trim(),
        startDate: startIso,
        days: reqDays,
        fuelPolicy: reqFuel,
        offeredTotalXof: offered,
        notes: reqNotes.trim() || undefined,
      });
      setCreateVisible(false);
      setTab('negotiations');
      Alert.alert(
        'Pedido enviado!',
        targetVehicle
          ? 'O proprietário recebeu sua proposta e já pode aceitar ou contrapropor.'
          : 'Motoristas compatíveis foram avisados e poderão enviar propostas em cards.'
      );
      loadAll(true);
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível enviar o pedido.');
    } finally {
      setSubmitting(false);
    }
  }

  function openCounter(req: any, driverOffer?: any) {
    setCounterReq(req);
    setCounterDriverId(driverOffer?.driverId || req.lastOfferDriverId || req.targetDriverId || null);
    setCounterAmountStr(String(driverOffer?.amountXof || req.currentOfferXof || req.referenceTotalXof));
    setCounterFuel((driverOffer?.fuelPolicy || req.fuelPolicy) === 'INCLUDED' ? 'INCLUDED' : 'CLIENT');
    setCounterNote('');
  }

  async function handleSendCounter() {
    if (!counterReq) return;
    const maxAllowed = round500((Number(counterReq.referenceTotalXof || 0) * Number(config?.maxOfferPercent ?? 150)) / 100);
    const minAllowed = Number(counterReq.minAllowedTotalXof || 0);
    const numeric = round500(Number(String(counterAmountStr).replace(/\D/g, '')));
    if (!numeric || numeric < minAllowed || numeric > maxAllowed) {
      return Alert.alert('Valor inválido', `Informe entre ${formatXof(minAllowed)} e ${formatXof(maxAllowed)}.`);
    }
    try {
      setSubmitting(true);
      await api.post(`/rentals/passenger/requests/${counterReq.id}/counter`, {
        amountXof: numeric,
        fuelPolicy: counterFuel,
        message: counterNote.trim() || undefined,
        ...(counterDriverId ? { driverId: counterDriverId } : {}),
      });
      setCounterReq(null);
      Alert.alert('Contraproposta enviada!', 'Aguarde a resposta do proprietário.');
      loadAll(true);
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Falha ao enviar contraproposta.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleAcceptOffer(req: any, offer: any) {
    Alert.alert(
      'Aceitar Valor Acordado',
      `Fechar por ${formatXof(offer.amountXof)}${offer.driverName ? ` (${offer.driverName})` : ''}?\n\nNo próximo passo você escolhe pagar o sinal protegido, o valor total ou dinheiro na retirada para liberar contatos e seu PIN.`,
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Avançar para Garantia',
          onPress: async () => {
            try {
              setSubmitting(true);
              const { data } = await api.post(`/rentals/passenger/requests/${req.id}/accept`, { offerId: offer.id });
              setTab('confirmed');
              const nextItem = data?.item || {
                ...req,
                status: data?.status || 'AWAITING_PAYMENT',
                finalPriceXof: offer.amountXof,
                currentOfferXof: offer.amountXof,
              };
              if (!isContactOpen(nextItem)) {
                setPayModalReq(nextItem);
              } else {
                Alert.alert('Aluguel confirmado!', 'Os contatos já estão na aba Reservas.');
              }
              loadAll(true);
            } catch (err: any) {
              Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível aceitar esta oferta.');
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  }

  function handlePassengerComplete(req: any) {
    Alert.alert(
      'Confirmar Devolução',
      `Confirmar que o aluguel ${req.code} foi encerrado corretamente? Se houver valor em custódia, o repasse será liberado ao proprietário.`,
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Confirmar Conclusão',
          onPress: async () => {
            try {
              setSubmitting(true);
              await api.post(`/rentals/passenger/requests/${req.id}/complete`, {});
              Alert.alert('Aluguel concluído!', 'Obrigado por utilizar o Nô Bai 245.');
              loadAll(true);
            } catch (err: any) {
              Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível concluir o aluguel.');
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  }

  async function handleSubmitReason(reason: string) {
    if (!reasonModal || reasonSubmitting) return;
    setReasonSubmitting(true);
    try {
      if (reasonModal.kind === 'DISPUTE') {
        await api.post(`/rentals/passenger/requests/${reasonModal.req.id}/dispute`, { reason });
        Alert.alert('Disputa aberta', 'Nossa equipe de suporte recebeu seu relato e o saldo está protegido durante a análise.');
      } else {
        await api.post(`/rentals/passenger/requests/${reasonModal.req.id}/report-bypass`, { details: reason });
        Alert.alert('Denúncia enviada', 'Obrigado! Nossa equipe vai auditar esta negociação.');
      }
      setReasonModal(null);
      loadAll(true);
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível registrar o envio.');
    } finally {
      setReasonSubmitting(false);
    }
  }

  function handleCancelRequest(req: any) {
    Alert.alert('Cancelar pedido', `Deseja cancelar o pedido ${req.code}?`, [
      { text: 'Não', style: 'cancel' },
      {
        text: 'Cancelar Pedido',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.post(`/rentals/passenger/requests/${req.id}/cancel`, { reason: 'Cancelado pelo passageiro' });
            loadAll(true);
          } catch (err: any) {
            Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível cancelar.');
          }
        },
      },
    ]);
  }

  function openWhatsApp(phone?: string | null, code?: string) {
    if (!phone) return;
    const digits = phone.replace(/\D/g, '');
    Linking.openURL(`https://wa.me/${digits}?text=${encodeURIComponent(`Olá! Sobre o aluguel Nô Bai ${code || ''}.`)}`).catch(() => {});
  }

  const regionsForSelectedScope = useMemo(
    () => regions.filter((r) => r.scope === reqScope),
    [regions, reqScope]
  );

  const counterMin = Number(counterReq?.minAllowedTotalXof || 0);
  const counterMax = counterReq
    ? round500((Number(counterReq.referenceTotalXof || 0) * Number(config?.maxOfferPercent ?? 150)) / 100)
    : 0;

  return (
    <View style={st.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0B1220" translucent />

      {/* Header premium */}
      <View style={st.header}>
        <View style={st.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={st.iconBtn}>
            <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={st.headerKicker}>NÔ BAI 245 • ALUGUEL & FRETE</Text>
            <Text style={st.headerTitle}>Aluguel de Veículos</Text>
          </View>
          <TouchableOpacity onPress={() => loadAll()} style={st.iconBtn}>
            <Ionicons name="refresh" size={19} color="#EAB308" />
          </TouchableOpacity>
        </View>

        <View style={st.tabBar}>
          {[
            { id: 'explore', label: 'Frota' },
            { id: 'negotiations', label: `Negociações (${activeRequests.length})` },
            { id: 'confirmed', label: `Reservas (${confirmedRequests.length})` },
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
          <Text style={st.loadingText}>Carregando veículos...</Text>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 14, paddingBottom: 38 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadAll(true);
              }}
            />
          }
        >
          {/* ================= ABA 1: FROTA DISPONÍVEL ================= */}
          {tab === 'explore' && (
            <View>
              {/* Seletor Bissau vs Regiões com preços de referência */}
              <View style={st.scopeToggleWrap}>
                {[
                  {
                    key: 'BISSAU' as const,
                    label: 'Bissau Capital',
                    price: formatXof(config?.bissauDailyPriceXof || 50000),
                  },
                  {
                    key: 'REGIONS' as const,
                    label: 'Outras Regiões',
                    price: formatXof(config?.regionsDailyPriceXof || 75000),
                  },
                ].map((opt) => {
                  const active = scopeFilter === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      onPress={() => setScopeFilter(opt.key)}
                      style={[st.scopeBtn, active && st.scopeBtnActive]}
                    >
                      <Text style={[st.scopeTitle, active && st.scopeTitleActive]}>{opt.label}</Text>
                      <Text style={[st.scopePrice, active && st.scopePriceActive]}>Ref: {opt.price}/dia</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Carrossel de tipos de veículo */}
              <Text style={st.sectionLabel}>Escolha o tipo de veículo</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                <TouchableOpacity
                  onPress={() => setBodyFilter('ALL')}
                  style={[st.bodyChipCard, bodyFilter === 'ALL' && st.bodyChipCardActive, { justifyContent: 'center' }]}
                >
                  <Ionicons name="apps" size={26} color={bodyFilter === 'ALL' ? '#0F2537' : '#64748B'} />
                  <Text style={[st.bodyChipText, bodyFilter === 'ALL' && st.bodyChipTextActive]}>Todos</Text>
                  <Text style={st.bodyChipSub}>Frota</Text>
                </TouchableOpacity>

                {BODY_STYLES.map((b) => {
                  const active = bodyFilter === b.key;
                  return (
                    <TouchableOpacity
                      key={b.key}
                      onPress={() => setBodyFilter(b.key)}
                      style={[st.bodyChipCard, active && st.bodyChipCardActive]}
                    >
                      <Vehicle3DPreview bodyStyle={b.key} color={b.key === 'MOTO_CARRO' ? 'Amarelo' : 'Branco'} width={80} height={42} />
                      <Text style={[st.bodyChipText, active && st.bodyChipTextActive]} numberOfLines={1}>
                        {b.shortLabel}
                      </Text>
                      <Text style={st.bodyChipSub}>{b.defaultSeats} lug.</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Filtros rápidos: AC e Lugares */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                <TouchableOpacity
                  onPress={() => setAcOnlyFilter((p) => !p)}
                  style={[st.filterPill, acOnlyFilter && st.filterPillActive]}
                >
                  <Ionicons name="snow-outline" size={14} color={acOnlyFilter ? '#EAB308' : '#0F2537'} />
                  <Text style={[st.filterPillText, acOnlyFilter && st.filterPillTextActive]}>Com Ar-Cond.</Text>
                </TouchableOpacity>
                {SEAT_FILTERS.map((cnt) => {
                  const active = minSeatsFilter === cnt;
                  return (
                    <TouchableOpacity
                      key={cnt}
                      onPress={() => setMinSeatsFilter(cnt)}
                      style={[st.filterPill, active && st.filterPillActive]}
                    >
                      <Ionicons name="people-outline" size={14} color={active ? '#EAB308' : '#0F2537'} />
                      <Text style={[st.filterPillText, active && st.filterPillTextActive]}>
                        {cnt === 1 ? 'Qualquer lotação' : `${cnt}+ lug.`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Banner para publicar pedido aberto (receber múltiplas ofertas) */}
              <TouchableOpacity
                onPress={() => openCreateForCategory(bodyFilter === 'ALL' ? 'SUV_4X4' : bodyFilter)}
                activeOpacity={0.88}
                style={st.openCtaCard}
              >
                <View style={st.openCtaIcon}>
                  <Ionicons name="add-circle" size={24} color="#EAB308" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={st.openCtaTitle}>
                    Publicar pedido aberto ({bodyFilter === 'ALL' ? 'escolha o carro' : getBodyStyleMeta(bodyFilter).shortLabel})
                  </Text>
                  <Text style={st.openCtaSub}>
                    Diga seu valor e receba propostas de vários motoristas em tempo real.
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#FACC15" />
              </TouchableOpacity>

              {/* Lista de veículos aprovados na vitrine */}
              {vehicles.length === 0 ? (
                <View style={st.emptyCard}>
                  <Vehicle3DPreview
                    bodyStyle={bodyFilter === 'ALL' ? 'SUV_4X4' : bodyFilter}
                    color="Branco"
                    width={200}
                    height={104}
                  />
                  <Text style={st.emptyTitle}>Nenhum veículo disponível com este filtro</Text>
                  <Text style={st.emptySub}>
                    Publique um pedido aberto para avisar os proprietários da categoria mesmo assim.
                  </Text>
                  <TouchableOpacity
                    onPress={() => openCreateForCategory(bodyFilter === 'ALL' ? 'SUV_4X4' : bodyFilter)}
                    style={st.emptyBtn}
                  >
                    <Text style={st.emptyBtnText}>Publicar Pedido Aberto</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                vehicles.map((v) => {
                  const refDaily = scopeFilter === 'BISSAU' ? v.referenceBissauXof : v.referenceRegionsXof;
                  const meta = getBodyStyleMeta(v.bodyStyle);
                  return (
                    <View key={v.id} style={st.card}>
                      <View style={st.vehStage}>
                        <View style={st.privacyBadge}>
                          <Ionicons name="lock-closed-outline" size={11} color="#CBD5E1" />
                          <Text style={st.privacyText}>{v.plateMasked}</Text>
                        </View>
                        <Vehicle3DPreview bodyStyle={v.bodyStyle} color={v.color} width={232} height={118} />
                      </View>

                      <View style={st.rowBetween}>
                        <View style={{ flex: 1 }}>
                          <Text style={st.vehTitle}>
                            {v.brand} {v.model} {v.year ? `(${v.year})` : ''}
                          </Text>
                          <Text style={st.vehSub}>
                            {meta.label} • {v.color} • {v.driverFirstName} • ★ {Number(v.driverRating || 5).toFixed(1)}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={st.priceTiny}>Referência/dia</Text>
                          <Text style={st.vehPrice}>{formatXof(refDaily)}</Text>
                        </View>
                      </View>

                      <View style={st.tagsWrap}>
                        <View style={st.tag}>
                          <Ionicons name="people-outline" size={12} color="#CBD5E1" />
                          <Text style={st.tagText}>{v.seats} lugares</Text>
                        </View>
                        <View style={st.tag}>
                          <Ionicons name="snow-outline" size={12} color={v.hasAirConditioning ? '#0284C7' : '#64748B'} />
                          <Text style={st.tagText}>{v.hasAirConditioning ? 'Com AC' : 'Sem AC'}</Text>
                        </View>
                        <View style={st.tag}>
                          <Ionicons name="flame-outline" size={12} color="#CBD5E1" />
                          <Text style={st.tagText}>{v.fuelPolicy === 'INCLUDED' ? 'Comb. incluso' : 'Comb. cliente'}</Text>
                        </View>
                        <View style={st.tag}>
                          <Ionicons name="person-outline" size={12} color="#CBD5E1" />
                          <Text style={st.tagText}>Com motorista</Text>
                        </View>
                      </View>

                      <TouchableOpacity onPress={() => openCreateForVehicle(v)} style={st.primaryBtn}>
                        <Ionicons name="swap-horizontal" size={16} color="#EAB308" />
                        <Text style={st.primaryBtnText}>Negociar / Alugar Este Veículo</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })
              )}
            </View>
          )}

          {/* ================= ABA 2: NEGOCIAÇÕES ================= */}
          {tab === 'negotiations' && (
            activeRequests.length === 0 ? (
              <View style={st.emptyCard}>
                <Vehicle3DPreview bodyStyle="SEDAN" color="Branco" width={190} height={98} />
                <Text style={st.emptyTitle}>Nenhuma negociação ativa</Text>
                <Text style={st.emptySub}>Escolha um veículo na Frota ou publique um pedido aberto para negociar o preço.</Text>
                <TouchableOpacity onPress={() => setTab('explore')} style={st.emptyBtn}>
                  <Text style={st.emptyBtnText}>Ver Frota Disponível</Text>
                </TouchableOpacity>
              </View>
            ) : (
              activeRequests.map((req) => {
                const badge = STATUS_META[req.status] || STATUS_META.OPEN;
                const bodyMeta = getBodyStyleMeta(req.desiredBodyStyle);
                const expMin = minutesUntil(req.expiresAt);
                const driverOffers = (req.offers || []).filter((o: any) => o.senderType === 'DRIVER');
                const latestDriverOffer = driverOffers.length > 0 ? driverOffers[driverOffers.length - 1] : null;
                return (
                  <View key={req.id} style={st.card}>
                    <View style={st.cardTop}>
                      <View style={st.miniStage}>
                        <Vehicle3DPreview
                          bodyStyle={req.desiredBodyStyle}
                          color={req.selectedVehicle?.color || 'Branco'}
                          width={102}
                          height={54}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={st.rowBetween}>
                          <Text style={st.reqCode}>{req.code}</Text>
                          <View style={[st.statusBadge, { backgroundColor: badge.bg }]}>
                            <Text style={[st.statusText, { color: badge.fg }]}>{badge.label}</Text>
                          </View>
                        </View>
                        <Text style={st.vehTitle}>
                          {bodyMeta.label} • {req.minSeats}+ lug. {req.needsAirConditioning ? '• AC' : ''}
                        </Text>
                        <Text style={st.turnText}>
                          Rodada {req.roundsUsed}/{req.maxRounds} • Expira em {expMin} min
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

                    <View style={st.priceBox}>
                      <View>
                        <Text style={st.priceTiny}>Sua oferta / atual</Text>
                        <Text style={st.priceBig}>{formatXof(req.currentOfferXof)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={st.priceTiny}>Ref: {formatXof(req.referenceTotalXof)}</Text>
                        <Text style={st.priceFloor}>Piso: {formatXof(req.minAllowedTotalXof)}</Text>
                      </View>
                    </View>

                    {/* Propostas recebidas de motoristas */}
                    {driverOffers.length > 0 && (
                      <View style={st.offersWrap}>
                        <Text style={st.offersHeader}>Propostas recebidas ({driverOffers.length})</Text>
                        {driverOffers.map((off: any) => (
                          <View key={off.id} style={st.offerCard}>
                            <View style={st.rowBetween}>
                              <View style={{ flex: 1 }}>
                                <Text style={st.offerDriver}>
                                  {off.driverName || 'Motorista'} • ★ {Number(off.driverRating || 5).toFixed(1)}
                                </Text>
                                {off.vehicleLabel ? (
                                  <Text style={st.offerSub}>
                                    {off.vehicleLabel} ({off.vehicleSeats} lug.{off.vehicleAc ? ' • AC' : ''})
                                  </Text>
                                ) : null}
                                {off.message ? (
                                  <Text style={st.offerMsg}>“{off.message}”</Text>
                                ) : null}
                              </View>
                              <Text style={st.offerAmount}>{formatXof(off.amountXof)}</Text>
                            </View>
                            <View style={st.offerBtns}>
                              <TouchableOpacity onPress={() => handleAcceptOffer(req, off)} style={st.btnAccept}>
                                <Ionicons name="checkmark-circle" size={15} color="#FFFFFF" />
                                <Text style={st.btnAcceptText}>Aceitar</Text>
                              </TouchableOpacity>
                              {req.roundsUsed < req.maxRounds && (
                                <TouchableOpacity onPress={() => openCounter(req, off)} style={st.btnCounter}>
                                  <Ionicons name="swap-horizontal" size={15} color="#FACC15" />
                                  <Text style={st.btnCounterText}>Contrapropor</Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        ))}
                      </View>
                    )}

                    <View style={st.offerBtns}>
                      {((req.offers || []).length > 0 || req.targetDriverId || req.lastOfferDriverId) && (
                        <TouchableOpacity onPress={() => setChatReq(req)} style={st.escChatBtn}>
                          <Ionicons name="chatbubble-ellipses-outline" size={15} color="#F8FAFC" />
                          <Text style={st.escChatBtnText}>Chat</Text>
                        </TouchableOpacity>
                      )}
                      {!latestDriverOffer && req.roundsUsed < req.maxRounds && (
                        <TouchableOpacity onPress={() => openCounter(req)} style={st.btnCounter}>
                          <Ionicons name="create-outline" size={15} color="#0F2537" />
                          <Text style={st.btnCounterText}>Ajustar Oferta</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity onPress={() => handleCancelRequest(req)} style={st.btnCancel}>
                        <Ionicons name="trash-outline" size={15} color="#DC2626" />
                        <Text style={st.btnCancelText}>Cancelar</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )
          )}

          {/* ================= ABA 3: CONFIRMADOS ================= */}
          {tab === 'confirmed' && (
            <View>
              {confirmedRequests.length === 0 ? (
                <View style={st.emptyCard}>
                  <Ionicons name="shield-checkmark-outline" size={44} color="#94A3B8" />
                  <Text style={st.emptyTitle}>Nenhum aluguel confirmado ainda</Text>
                  <Text style={st.emptySub}>Assim que fechar acordo com um proprietário, telefone e placa real ficam liberados aqui.</Text>
                </View>
              ) : (
                confirmedRequests.map((req) => {
                  const badge = STATUS_META[req.status] || STATUS_META.ACCEPTED;
                  const unlocked = isContactOpen(req);
                  const isAwaiting = req.status === 'AWAITING_PAYMENT';
                  const isPendingProvider = isAwaiting && req.paymentStatus === 'PENDING_PROVIDER';
                  const isCashWaiting = isAwaiting && req.paymentStatus === 'AWAITING_DRIVER_HOLD';
                  const isConfirmed = req.status === 'CONFIRMED';
                  const isInProgress = req.status === 'IN_PROGRESS';
                  const isDisputed = req.status === 'DISPUTED';
                  const isLegacyAccepted = req.status === 'ACCEPTED' && !req.paymentMode;
                  const pickupPin = req.pickupPin || req.pickupPinPlain || null;
                  const borderCol = isAwaiting || isDisputed ? '#F59E0B' : '#00A87E';
                  return (
                    <View key={req.id} style={[st.card, { borderColor: borderCol, borderWidth: 1.5 }]}>
                      <View style={st.rowBetween}>
                        <Text style={st.reqCode}>{req.code} • {req.regionName}</Text>
                        <View style={[st.statusBadge, { backgroundColor: badge.bg }]}>
                          <Text style={[st.statusText, { color: badge.fg }]}>{badge.label}</Text>
                        </View>
                      </View>

                      <RentalProgressBar status={req.status} />

                      <View style={[st.miniStage, { alignItems: 'center', marginVertical: 8, paddingVertical: 6 }]}>
                        <Vehicle3DPreview
                          bodyStyle={req.selectedVehicle?.bodyStyle || req.desiredBodyStyle}
                          color={req.selectedVehicle?.color || 'Branco'}
                          width={185}
                          height={94}
                        />
                      </View>

                      <Text style={st.vehTitle}>
                        {req.selectedVehicle
                          ? `${req.selectedVehicle.brand} ${req.selectedVehicle.model}${unlocked && req.selectedVehicle.plate ? ` • ${req.selectedVehicle.plate}` : ''}`
                          : getBodyStyleMeta(req.desiredBodyStyle).label}
                      </Text>
                      <Text style={st.confirmedLine}>
                        Motorista: {req.counterpartDriver?.fullName || '---'} •{' '}
                        {unlocked && req.counterpartDriver?.phone
                          ? `Tel: ${req.counterpartDriver.phone}`
                          : 'Contato protegido até confirmar'}
                      </Text>
                      <Text style={st.confirmedLine}>Saída: {req.pickupAddress}</Text>
                      <Text style={st.confirmedLine}>
                        Início: {formatShortDate(req.startDate)} • {req.days} dia(s) •{' '}
                        {req.fuelPolicy === 'INCLUDED' ? 'Comb. incluso' : 'Comb. cliente'}
                      </Text>

                      <View style={[st.priceBox, { backgroundColor: '#0E2421', borderColor: 'rgba(0, 168, 126, 0.45)' }]}>
                        <Text style={st.priceTiny}>Valor final fechado</Text>
                        <Text style={[st.priceBig, { color: '#047857' }]}>
                          {formatXof(req.finalPriceXof || req.currentOfferXof)}
                        </Text>
                        {Number(req.amountPaidXof || 0) > 0 && (
                          <Text style={st.escSubFinance}>
                            Pago no app: {formatXof(req.amountPaidXof)}
                            {Number(req.remainingOnPickupXof || 0) > 0
                              ? ` • Na retirada: ${formatXof(req.remainingOnPickupXof)}`
                              : ''}
                          </Text>
                        )}
                        {req.paymentMode === 'CASH_HOLD' && unlocked && (
                          <Text style={st.escSubFinance}>
                            Pagamento em dinheiro na retirada: {formatXof(req.remainingOnPickupXof || req.finalPriceXof)}
                          </Text>
                        )}
                      </View>

                      {isAwaiting && (
                        <View style={st.escAlertBox}>
                          <Ionicons
                            name={isPendingProvider ? 'time-outline' : 'shield-checkmark-outline'}
                            size={18}
                            color="#92400E"
                          />
                          <Text style={st.escAlertText}>
                            {isPendingProvider
                              ? 'Pagamento Mobile Money aguardando confirmação da operadora.'
                              : isCashWaiting
                              ? 'Você escolheu dinheiro na retirada. Aguardando o motorista reservar a taxa no app.'
                              : 'Acordo fechado! Confirme a garantia (sinal, total ou dinheiro) para liberar contatos e seu PIN.'}
                          </Text>
                          <TouchableOpacity onPress={() => setPayModalReq(req)} style={st.escPayBtn}>
                            <Ionicons name="lock-open-outline" size={16} color="#05221B" />
                            <Text style={st.escPayBtnText}>
                              {isPendingProvider
                                ? 'Verificar / Abrir Pagamento'
                                : isCashWaiting
                                ? 'Mudar para Sinal / Pago no App'
                                : 'Pagar / Confirmar Reserva'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {isConfirmed && pickupPin ? (
                        <View style={st.escPinCard}>
                          <Text style={st.escPinLabel}>PIN DE RETIRADA (ENTREGA DAS CHAVES)</Text>
                          <Text style={st.escPinCode}>{String(pickupPin)}</Text>
                          <Text style={st.escPinHint}>Informe este código somente ao receber o veículo.</Text>
                        </View>
                      ) : null}

                      {isDisputed && (
                        <View style={st.escDisputeBox}>
                          <Ionicons name="alert-circle" size={16} color="#991B1B" />
                          <Text style={st.escDisputeText}>
                            Disputa em análise pelo suporte{req.disputeReason ? `: “${req.disputeReason}”` : '.'}
                          </Text>
                        </View>
                      )}

                      <View style={st.offerBtns}>
                        {unlocked && req.counterpartDriver?.phone ? (
                          <>
                            <TouchableOpacity
                              onPress={() => Linking.openURL(`tel:${req.counterpartDriver.phone}`).catch(() => {})}
                              style={st.btnCall}
                            >
                              <Ionicons name="call" size={15} color="#FFFFFF" />
                              <Text style={st.btnAcceptText}>Ligar</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => openWhatsApp(req.counterpartDriver.phone, req.code)} style={st.btnWa}>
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
                      </View>

                      {(isConfirmed || isInProgress || isLegacyAccepted || (isAwaiting && !isPendingProvider)) && (
                        <View style={st.escFooterRow}>
                          {(isConfirmed || isInProgress || isLegacyAccepted) && (
                            <>
                              <TouchableOpacity onPress={() => handlePassengerComplete(req)} style={st.escDoneBtn}>
                                <Ionicons name="checkmark-done" size={15} color="#FFFFFF" />
                                <Text style={st.escDoneBtnText}>Concluir Aluguel</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => setReasonModal({ kind: 'DISPUTE', req })}
                                style={st.escDisputeBtn}
                              >
                                <Ionicons name="flag-outline" size={14} color="#991B1B" />
                                <Text style={st.escDisputeBtnText}>Disputa</Text>
                              </TouchableOpacity>
                            </>
                          )}
                          {isAwaiting && !isPendingProvider && (
                            <TouchableOpacity onPress={() => handleCancelRequest(req)} style={st.btnCancel}>
                              <Ionicons name="trash-outline" size={15} color="#DC2626" />
                              <Text style={st.btnCancelText}>Cancelar</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })
              )}

              {historyRequests.length > 0 && (
                <View style={{ marginTop: 10 }}>
                  <Text style={st.sectionLabel}>Histórico ({historyRequests.length})</Text>
                  {historyRequests.slice(0, 10).map((req) => {
                    const badge = STATUS_META[req.status] || STATUS_META.EXPIRED;
                    return (
                      <View key={req.id} style={[st.card, { opacity: 0.8 }]}>
                        <View style={st.rowBetween}>
                          <Text style={st.reqCode}>{req.code} • {req.regionName}</Text>
                          <View style={[st.statusBadge, { backgroundColor: badge.bg }]}>
                            <Text style={[st.statusText, { color: badge.fg }]}>{badge.label}</Text>
                          </View>
                        </View>
                        <Text style={st.vehSub}>
                          {getBodyStyleMeta(req.desiredBodyStyle).label} • {req.days} dia(s) • {formatXof(req.currentOfferXof)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}
        </ScrollView>
      )}

      {/* ================= MODAL CRIAR PEDIDO (DIRETO OU ABERTO) ================= */}
      <RentalPaymentModal
        visible={Boolean(payModalReq)}
        request={payModalReq}
        onClose={() => setPayModalReq(null)}
        onConfirmed={() => loadAll(true)}
        onGoWallet={() => navigation.navigate('Wallet')}
      />

      <RentalChatModal
        visible={Boolean(chatReq)}
        requestId={chatReq?.id || null}
        requestCode={chatReq?.code}
        peerName={chatReq?.counterpartDriver?.fullName || 'Proprietário'}
        isContactUnlocked={isContactOpen(chatReq)}
        onClose={() => setChatReq(null)}
        onReportBypass={() => {
          const target = chatReq;
          setChatReq(null);
          if (target) setReasonModal({ kind: 'REPORT', req: target });
        }}
      />

      <RentalReasonModal
        visible={Boolean(reasonModal)}
        title={reasonModal?.kind === 'REPORT' ? 'Denunciar tentativa fora do app' : 'Abrir disputa / suporte'}
        subtitle={
          reasonModal?.kind === 'REPORT'
            ? 'Avise nossa equipe se houve pedido de pagamento ou contato fora do Nô Bai 245.'
            : 'O valor em custódia permanece protegido até nossa equipe analisar o caso.'
        }
        placeholder="Descreva o que aconteceu..."
        confirmLabel={reasonModal?.kind === 'REPORT' ? 'Enviar denúncia' : 'Abrir disputa'}
        accentColor={reasonModal?.kind === 'REPORT' ? '#0B1220' : '#B91C1C'}
        quickReasons={
          reasonModal?.kind === 'REPORT'
            ? ['Pediu pagamento fora do app', 'Mandou telefone/WhatsApp antes', 'Cobrou valor diferente']
            : ['Motorista não apareceu', 'Veículo diferente do anunciado', 'Preciso cancelar a reserva']
        }
        loading={reasonSubmitting}
        onClose={() => setReasonModal(null)}
        onSubmit={handleSubmitReason}
      />

      <Modal visible={createVisible} transparent animationType="slide" onRequestClose={() => setCreateVisible(false)}>
        <View style={st.modalBackdrop}>
          <View style={[st.modalSheet, { maxHeight: '92%' }]}>
            <View style={st.modalHeader}>
              <Text style={st.modalTitle}>
                {targetVehicle ? `Negociar ${targetVehicle.brand} ${targetVehicle.model}` : 'Publicar Pedido de Aluguel'}
              </Text>
              <TouchableOpacity onPress={() => setCreateVisible(false)}>
                <Ionicons name="close" size={24} color="#CBD5E1" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={st.modalStage}>
                <Vehicle3DPreview
                  bodyStyle={reqBodyStyle}
                  color={targetVehicle?.color || 'Branco'}
                  width={220}
                  height={110}
                  darkStage
                />
              </View>

              {!targetVehicle && (
                <>
                  <Text style={st.fLabel}>Categoria desejada</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                    {BODY_STYLES.map((b) => {
                      const active = reqBodyStyle === b.key;
                      return (
                        <TouchableOpacity
                          key={b.key}
                          onPress={() => {
                            setReqBodyStyle(b.key);
                            setReqMinSeats(b.defaultSeats);
                            syncOfferOnParamChange(b.key, reqScope, reqDays);
                          }}
                          style={[st.selChip, { marginRight: 6 }, active && st.selChipActive]}
                        >
                          <Text style={[st.selChipText, active && st.selChipTextActive]}>{b.shortLabel}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </>
              )}

              <Text style={st.fLabel}>Destino</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                {[
                  { key: 'BISSAU' as const, label: 'Bissau Capital' },
                  { key: 'REGIONS' as const, label: 'Outras Regiões' },
                ].map((opt) => {
                  const active = reqScope === opt.key;
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      onPress={() => {
                        setReqScope(opt.key);
                        const firstReg = regions.find((r) => r.scope === opt.key);
                        if (firstReg) setReqRegionKey(firstReg.key);
                        syncOfferOnParamChange(reqBodyStyle, opt.key, reqDays);
                      }}
                      style={[st.selChip, { flex: 1, alignItems: 'center' }, active && st.selChipActive]}
                    >
                      <Text style={[st.selChipText, active && st.selChipTextActive]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {reqScope === 'REGIONS' && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                  {regionsForSelectedScope.map((r) => {
                    const active = reqRegionKey === r.key;
                    return (
                      <TouchableOpacity
                        key={r.key}
                        onPress={() => setReqRegionKey(r.key)}
                        style={[st.quickChip, { marginRight: 6 }, active && { backgroundColor: '#242317', borderColor: '#EAB308' }]}
                      >
                        <Text style={[st.quickChipText, active && { color: '#EAB308' }]}>{r.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              <Text style={st.fLabel}>Local de encontro / saída</Text>
              <TextInput
                style={st.fInput}
                value={reqPickup}
                onChangeText={setReqPickup}
                placeholder="Ex: Praça dos Heróis, Bissau"
                placeholderTextColor="#94A3B8"
              />

              <Text style={st.fLabel}>Data de início</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {START_DAY_OPTIONS.map((o) => {
                  const active = reqStartKey === o.key;
                  return (
                    <TouchableOpacity
                      key={o.key}
                      onPress={() => setReqStartKey(o.key)}
                      style={[st.selChip, { marginRight: 6 }, active && st.selChipActive]}
                    >
                      <Text style={[st.selChipText, active && st.selChipTextActive]}>{o.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={st.stepperRow}>
                <View style={{ flex: 1 }}>
                  <Text style={st.fLabel}>Duração (dias)</Text>
                  <View style={st.stepper}>
                    <TouchableOpacity
                      onPress={() => {
                        const d = Math.max(1, reqDays - 1);
                        setReqDays(d);
                        syncOfferOnParamChange(reqBodyStyle, reqScope, d);
                      }}
                      style={st.stepBtn}
                    >
                      <Ionicons name="remove" size={18} color="#F8FAFC" />
                    </TouchableOpacity>
                    <Text style={st.stepVal}>{reqDays}d</Text>
                    <TouchableOpacity
                      onPress={() => {
                        const d = Math.min(30, reqDays + 1);
                        setReqDays(d);
                        syncOfferOnParamChange(reqBodyStyle, reqScope, d);
                      }}
                      style={st.stepBtn}
                    >
                      <Ionicons name="add" size={18} color="#F8FAFC" />
                    </TouchableOpacity>
                  </View>
                </View>

                {!targetVehicle && (
                  <View style={{ flex: 1 }}>
                    <Text style={st.fLabel}>Lugares mín.</Text>
                    <View style={st.stepper}>
                      <TouchableOpacity onPress={() => setReqMinSeats((p) => Math.max(1, p - 1))} style={st.stepBtn}>
                        <Ionicons name="remove" size={18} color="#F8FAFC" />
                      </TouchableOpacity>
                      <Text style={st.stepVal}>{reqMinSeats}</Text>
                      <TouchableOpacity onPress={() => setReqMinSeats((p) => Math.min(60, p + 1))} style={st.stepBtn}>
                        <Ionicons name="add" size={18} color="#F8FAFC" />
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>

              {!targetVehicle && (
                <View style={st.acRow}>
                  <Text style={st.fLabel}>Exigir ar-condicionado</Text>
                  <Switch value={reqAc} onValueChange={setReqAc} trackColor={{ false: '#CBD5E1', true: '#0EA5E9' }} />
                </View>
              )}

              <Text style={st.fLabel}>Combustível</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                {FUEL_POLICY_OPTIONS.map((fp) => {
                  const active = reqFuel === fp.key;
                  return (
                    <TouchableOpacity
                      key={fp.key}
                      onPress={() => setReqFuel(fp.key)}
                      style={[st.selChip, { flex: 1, alignItems: 'center' }, active && st.selChipActive]}
                    >
                      <Text style={[st.selChipText, active && st.selChipTextActive]}>{fp.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Painel estilo inDrive com trava de piso mínimo */}
              <View style={st.offerPanel}>
                <View style={st.rowBetween}>
                  <Text style={st.fLabel}>Sua proposta total (XOF)</Text>
                  <Text style={st.priceTiny}>Ref: {formatXof(reqRefTotal)}</Text>
                </View>
                <View style={st.quickPctRow}>
                  {[
                    { label: '-10%', val: round500(reqRefTotal * 0.9) },
                    { label: '-5%', val: round500(reqRefTotal * 0.95) },
                    { label: 'Sugerido', val: round500(reqRefTotal) },
                    { label: '+5%', val: round500(reqRefTotal * 1.05) },
                    { label: '+10%', val: round500(reqRefTotal * 1.1) },
                  ].map((q) => (
                    <TouchableOpacity
                      key={q.label}
                      onPress={() => setReqOfferStr(String(Math.min(Math.max(q.val, reqMinAllowed), reqMaxAllowed)))}
                      style={st.quickChip}
                    >
                      <Text style={st.quickChipText}>{q.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput
                  style={[st.fInput, { backgroundColor: '#0B1220', fontSize: 18, fontWeight: '900', textAlign: 'center', marginBottom: 4 }]}
                  keyboardType="numeric"
                  value={reqOfferStr}
                  onChangeText={(t) => setReqOfferStr(t.replace(/\D/g, ''))}
                />
                <Text style={st.rangeHint}>
                  Faixa permitida: {formatXof(reqMinAllowed)} até {formatXof(reqMaxAllowed)}
                </Text>
              </View>

              <Text style={st.fLabel}>Observações (opcional)</Text>
              <TextInput
                style={[st.fInput, { height: 64, textAlignVertical: 'top' }]}
                multiline
                maxLength={280}
                value={reqNotes}
                onChangeText={setReqNotes}
                placeholder="Ex: Saída cedo com bagagens..."
                placeholderTextColor="#94A3B8"
              />

              <TouchableOpacity onPress={handleSubmitRequest} disabled={submitting} style={st.submitBtn}>
                <Text style={st.submitBtnText}>
                  {submitting ? 'Enviando...' : targetVehicle ? 'Enviar Proposta Direta' : 'Publicar Pedido Aberto'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ================= MODAL CONTRAPROPOSTA ================= */}
      <Modal visible={Boolean(counterReq)} transparent animationType="slide" onRequestClose={() => setCounterReq(null)}>
        <View style={st.modalBackdrop}>
          <View style={st.modalSheet}>
            <View style={st.modalHeader}>
              <Text style={st.modalTitle}>Enviar Contraproposta</Text>
              <TouchableOpacity onPress={() => setCounterReq(null)}>
                <Ionicons name="close" size={24} color="#CBD5E1" />
              </TouchableOpacity>
            </View>
            {counterReq && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <Text style={st.vehSub}>
                  {counterReq.code} • {counterReq.regionName} • {counterReq.days} dia(s)
                </Text>
                <Text style={[st.rangeHint, { marginBottom: 10 }]}>
                  Faixa: {formatXof(counterMin)} até {formatXof(counterMax)}
                </Text>

                <View style={st.quickPctRow}>
                  {[
                    { label: '-10%', val: round500(counterReq.referenceTotalXof * 0.9) },
                    { label: '-5%', val: round500(counterReq.referenceTotalXof * 0.95) },
                    { label: 'Sugerido', val: round500(counterReq.referenceTotalXof) },
                    { label: '+5%', val: round500(counterReq.referenceTotalXof * 1.05) },
                    { label: '+10%', val: round500(counterReq.referenceTotalXof * 1.1) },
                  ].map((q) => (
                    <TouchableOpacity
                      key={q.label}
                      onPress={() => setCounterAmountStr(String(Math.min(Math.max(q.val, counterMin), counterMax)))}
                      style={st.quickChip}
                    >
                      <Text style={st.quickChipText}>{q.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={st.fLabel}>Seu valor total (XOF)</Text>
                <TextInput
                  style={[st.fInput, { fontSize: 18, fontWeight: '900', textAlign: 'center' }]}
                  keyboardType="numeric"
                  value={counterAmountStr}
                  onChangeText={(t) => setCounterAmountStr(t.replace(/\D/g, ''))}
                />

                <Text style={st.fLabel}>Combustível</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  {FUEL_POLICY_OPTIONS.map((fp) => (
                    <TouchableOpacity
                      key={fp.key}
                      onPress={() => setCounterFuel(fp.key)}
                      style={[st.selChip, { flex: 1, alignItems: 'center' }, counterFuel === fp.key && st.selChipActive]}
                    >
                      <Text style={[st.selChipText, counterFuel === fp.key && st.selChipTextActive]}>{fp.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={st.fLabel}>Mensagem curta (opcional)</Text>
                <TextInput
                  style={[st.fInput, { height: 64, textAlignVertical: 'top' }]}
                  multiline
                  maxLength={220}
                  value={counterNote}
                  onChangeText={setCounterNote}
                  placeholder="Ex: Fechamos agora se confirmar horário..."
                  placeholderTextColor="#94A3B8"
                />

                <TouchableOpacity onPress={handleSendCounter} disabled={submitting} style={st.submitBtn}>
                  <Text style={st.submitBtnText}>{submitting ? 'Enviando...' : 'Enviar Contraproposta'}</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  escSubFinance: { fontSize: 11.5, color: '#34D399', fontWeight: '700', marginTop: 3 },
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
  escPayBtn: {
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
  escPayBtnText: { color: '#05221B', fontSize: 13.5, fontWeight: '900' },
  escPinCard: {
    marginTop: 10,
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: 'rgba(0, 217, 163, 0.45)',
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 14,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.32,
    shadowRadius: 8,
    elevation: 5,
  },
  escPinLabel: { color: '#00D9A3', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
  escPinCode: { color: '#FFFFFF', fontSize: 28, fontWeight: '900', letterSpacing: 8, marginTop: 4 },
  escPinHint: { color: '#94A3B8', fontSize: 11, marginTop: 4 },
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
  escFooterRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  escDoneBtn: {
    flex: 1.5,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(0, 168, 126, 0.55)',
    borderRadius: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  escDoneBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  escDisputeBtn: {
    flex: 1,
    backgroundColor: '#26141A',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    borderRadius: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  escDisputeBtnText: { color: '#F87171', fontSize: 12.5, fontWeight: '700' },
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
  iconBtn: {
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
  tabText: { fontSize: 11, fontWeight: '800', color: '#94A3B8' },
  tabTextActive: { color: '#0B1220' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingText: { fontSize: 13, color: '#94A3B8', fontWeight: '700' },
  scopeToggleWrap: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  scopeBtn: {
    flex: 1,
    backgroundColor: '#162238',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.26,
    shadowRadius: 6,
    elevation: 4,
  },
  scopeBtnActive: { backgroundColor: '#242317', borderColor: '#EAB308' },
  scopeTitle: { fontSize: 13, fontWeight: '900', color: '#F8FAFC' },
  scopeTitleActive: { color: '#FACC15' },
  scopePrice: { fontSize: 11, fontWeight: '700', color: '#94A3B8', marginTop: 2 },
  scopePriceActive: { color: '#FDE047' },
  sectionLabel: { fontSize: 12.5, fontWeight: '800', color: '#CBD5E1', marginBottom: 8 },
  bodyChipCard: {
    width: 96,
    borderRadius: 14,
    backgroundColor: '#162238',
    borderWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    marginRight: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.24,
    shadowRadius: 5,
    elevation: 3,
  },
  bodyChipCardActive: { backgroundColor: '#242317', borderColor: '#EAB308', borderWidth: 2 },
  bodyChipText: { fontSize: 11, fontWeight: '800', color: '#CBD5E1', marginTop: 2 },
  bodyChipTextActive: { color: '#FACC15' },
  bodyChipSub: { fontSize: 9.5, color: '#94A3B8', fontWeight: '600' },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#162238',
    borderRadius: 99,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginRight: 7,
  },
  filterPillActive: { backgroundColor: '#00A87E', borderColor: '#00A87E' },
  filterPillText: { fontSize: 11.5, fontWeight: '800', color: '#E2E8F0' },
  filterPillTextActive: { color: '#05221B' },
  openCtaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#242010',
    borderRadius: 16,
    padding: 13,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(234, 179, 8, 0.65)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  openCtaIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  openCtaTitle: { fontSize: 13.5, fontWeight: '900', color: '#FACC15' },
  openCtaSub: { fontSize: 11.5, color: '#CBD5E1', marginTop: 1 },
  emptyCard: {
    backgroundColor: '#111A2E',
    borderRadius: 20,
    padding: 26,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    marginTop: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  emptyTitle: { fontSize: 15.5, fontWeight: '900', color: '#F8FAFC', marginTop: 10, textAlign: 'center' },
  emptySub: { fontSize: 12.5, color: '#94A3B8', textAlign: 'center', marginTop: 5, lineHeight: 18 },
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
  vehStage: {
    backgroundColor: '#0B1220',
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  privacyBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#162238',
    borderRadius: 99,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.3)',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  privacyText: { fontSize: 10, fontWeight: '800', color: '#CBD5E1' },
  cardTop: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  miniStage: {
    backgroundColor: '#0B1220',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    padding: 3,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  reqCode: { fontSize: 12, fontWeight: '900', color: '#F8FAFC' },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99 },
  statusText: { fontSize: 10.5, fontWeight: '800' },
  vehTitle: { fontSize: 14.5, fontWeight: '900', color: '#F8FAFC' },
  vehSub: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  turnText: { fontSize: 11, fontWeight: '700', color: '#FBBF24', marginTop: 3 },
  priceTiny: { fontSize: 10.5, fontWeight: '700', color: '#94A3B8' },
  vehPrice: { fontSize: 16, fontWeight: '900', color: '#34D399' },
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
  primaryBtn: {
    marginTop: 12,
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.45)',
    borderRadius: 12,
    paddingVertical: 12,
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
  primaryBtnText: { color: '#05221B', fontWeight: '900', fontSize: 13.5 },
  priceBox: {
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
  priceBig: { fontSize: 18, fontWeight: '900', color: '#F8FAFC' },
  priceFloor: { fontSize: 11, fontWeight: '800', color: '#34D399', marginTop: 2 },
  offersWrap: { marginTop: 10, gap: 8 },
  offersHeader: { fontSize: 12, fontWeight: '900', color: '#E2E8F0' },
  offerCard: {
    backgroundColor: '#1D1E14',
    borderWidth: 1.2,
    borderColor: 'rgba(234, 179, 8, 0.55)',
    borderRadius: 13,
    padding: 11,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 4,
  },
  offerDriver: { fontSize: 13.5, fontWeight: '900', color: '#F8FAFC' },
  offerSub: { fontSize: 11.5, color: '#CBD5E1', marginTop: 1 },
  offerMsg: { fontSize: 11.5, color: '#FDE68A', fontStyle: 'italic', marginTop: 3 },
  offerAmount: { fontSize: 16, fontWeight: '900', color: '#34D399' },
  offerBtns: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btnAccept: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#047857',
    paddingVertical: 10,
    borderRadius: 11,
  },
  btnAcceptText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 },
  btnCounter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#2B2512',
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#EAB308',
  },
  btnCounterText: { color: '#FACC15', fontWeight: '900', fontSize: 12.5 },
  btnCancel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#26141A',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.48)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 11,
  },
  btnCancelText: { color: '#F87171', fontWeight: '800', fontSize: 12.5 },
  btnCall: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    paddingVertical: 11,
    borderRadius: 12,
  },
  btnWa: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#15803D',
    paddingVertical: 11,
    borderRadius: 12,
  },
  confirmedLine: { fontSize: 12.5, color: '#CBD5E1', marginTop: 3 },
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
  modalTitle: { fontSize: 16.5, fontWeight: '900', color: '#F8FAFC', flex: 1, marginRight: 8 },
  modalStage: {
    backgroundColor: '#070C17',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    borderRadius: 16,
    alignItems: 'center',
    paddingVertical: 8,
    marginBottom: 12,
  },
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
  stepperRow: { flexDirection: 'row', gap: 12, marginBottom: 10 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepVal: { fontSize: 16, fontWeight: '900', color: '#F8FAFC', minWidth: 34, textAlign: 'center' },
  acRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  offerPanel: {
    backgroundColor: '#1D1B10',
    borderWidth: 1.5,
    borderColor: '#EAB308',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  quickPctRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10, marginTop: 4 },
  quickChip: {
    backgroundColor: '#162238',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
  },
  quickChipText: { fontSize: 11.5, fontWeight: '800', color: '#F8FAFC' },
  rangeHint: { fontSize: 11, color: '#94A3B8', fontWeight: '700', textAlign: 'center' },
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
