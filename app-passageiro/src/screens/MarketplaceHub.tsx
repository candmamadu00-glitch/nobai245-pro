import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Linking,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Image,
  Platform,
  Modal,
} from 'react-native';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';

const CART_STORAGE_KEY = '@nobai245:marketplace_cart_v4';
const FAVORITES_STORAGE_KEY = '@nobai245:marketplace_favorites_v1';
const SAVED_ADDRESSES_KEY = '@nobai245:marketplace_saved_addresses_v1';
const LAST_DELIVERY_LOC_KEY = '@nobai245:marketplace_last_loc_v1';

interface DeliveryLocation {
  name: string;
  subtitle?: string;
  lat: number;
  lng: number;
  source?: 'PRESET' | 'GPS' | 'LANDMARK' | 'SAVED';
}

interface SavedDeliveryAddress {
  id: string;
  label: string;
  areaName: string;
  subtitle?: string;
  detail: string;
  lat: number;
  lng: number;
}

const DEPARTMENTS: Array<{
  id: string;
  label: string;
  subtitle: string;
  icon3d: Illustration3DType;
  accent: string;
  bg: string;
}> = [
  {
    id: 'RESTAURANT',
    label: 'Restaurantes',
    subtitle: 'Pratos, grelhados, lanches e bebidas',
    icon3d: 'food',
    accent: '#FB923C',
    bg: '#29190E',
  },
  {
    id: 'PHARMACY',
    label: 'Farmácias',
    subtitle: 'Medicamentos, saúde e receita digital',
    icon3d: 'pharmacy',
    accent: '#38BDF8',
    bg: '#0C1A28',
  },
  {
    id: 'ELECTRONICS',
    label: 'Eletrônicos',
    subtitle: 'Smartphones, áudio, cabos e garantia',
    icon3d: 'electronics',
    accent: '#A78BFA',
    bg: '#1A142D',
  },
  {
    id: 'FASHION',
    label: 'Moda & Loja',
    subtitle: 'Roupas, calçados, tamanhos e cores',
    icon3d: 'fashion',
    accent: '#FACC15',
    bg: '#241D0F',
  },
  {
    id: 'COSMETICS',
    label: 'Cosméticos',
    subtitle: 'Perfumes, cuidados com pele e cabelo',
    icon3d: 'cosmetics',
    accent: '#F472B6',
    bg: '#291220',
  },
  {
    id: 'GROCERY',
    label: 'Mercado',
    subtitle: 'Mercearia, frescos e itens do lar',
    icon3d: 'grocery',
    accent: '#34D399',
    bg: '#0E2421',
  },
];

const BISSAU_AREAS: DeliveryLocation[] = [
  { name: 'Centro / Praça', lat: 11.8636, lng: -15.5977, source: 'PRESET' },
  { name: 'Bairro Militar', lat: 11.8712, lng: -15.6115, source: 'PRESET' },
  { name: 'Bandim', lat: 11.8601, lng: -15.6152, source: 'PRESET' },
  { name: 'Santa Luzia', lat: 11.8554, lng: -15.6058, source: 'PRESET' },
  { name: 'Plubá', lat: 11.8780, lng: -15.5930, source: 'PRESET' },
  { name: 'Antula', lat: 11.8895, lng: -15.5810, source: 'PRESET' },
  { name: 'Ajuda', lat: 11.8685, lng: -15.6260, source: 'PRESET' },
  { name: 'Cuntum', lat: 11.8748, lng: -15.6215, source: 'PRESET' },
  { name: 'Quelele', lat: 11.8662, lng: -15.6188, source: 'PRESET' },
  { name: 'Chão de Papel', lat: 11.8588, lng: -15.5912, source: 'PRESET' },
  { name: 'Enterramento', lat: 11.8732, lng: -15.6018, source: 'PRESET' },
  { name: 'Hafia', lat: 11.8825, lng: -15.6042, source: 'PRESET' },
  { name: 'Mindará', lat: 11.8565, lng: -15.6124, source: 'PRESET' },
  { name: 'Missira', lat: 11.8694, lng: -15.5955, source: 'PRESET' },
  { name: 'Bor', lat: 11.8615, lng: -15.6345, source: 'PRESET' },
  { name: 'Luanda', lat: 11.8765, lng: -15.6155, source: 'PRESET' },
  { name: 'Cupilum', lat: 11.8645, lng: -15.6078, source: 'PRESET' },
];

const GROCERY_SUB_RULES = [
  'Substituir por marca equivalente',
  'Ligar para mim antes',
  'Remover item e estornar valor',
];

const STATUS_STEPS = [
  { key: 'AWAITING_STORE', label: 'Pedido Enviado à Loja' },
  { key: 'PREPARING', label: 'Em Preparo / Separação' },
  { key: 'READY_FOR_PICKUP', label: 'Pronto • Chamando Entregador Moto' },
  { key: 'OUT_FOR_DELIVERY', label: 'Em Rota até Você' },
  { key: 'DELIVERED', label: 'Entregue com Segurança' },
];

const CUSTOMER_ORDER_STATUS_META: Record<string, { label: string; bg: string; fg: string }> = {
  PENDING_PAYMENT: { label: 'Aguardando Pagamento', bg: '#241D0F', fg: '#FACC15' },
  AWAITING_STORE: { label: 'Aguardando Loja', bg: '#0E2421', fg: '#34D399' },
  PREPARING: { label: 'Em Preparo', bg: '#0C1A28', fg: '#7DD3FC' },
  READY_FOR_PICKUP: { label: 'Pronto p/ Coleta', bg: '#241D0F', fg: '#FACC15' },
  DRIVER_ASSIGNED: { label: 'Motoboy a Caminho', bg: '#171C36', fg: '#A5B4FC' },
  OUT_FOR_DELIVERY: { label: 'Em Rota até Vocé', bg: '#1A142D', fg: '#C4B5FD' },
  DELIVERED: { label: 'Entregue', bg: '#0E2421', fg: '#34D399' },
  CANCELLED_BY_CUSTOMER: { label: 'Cancelado por Vocé', bg: '#26141A', fg: '#F87171' },
  CANCELLED_BY_STORE: { label: 'Cancelado pela Loja', bg: '#26141A', fg: '#F87171' },
  CANCELLED_TIMEOUT: { label: 'Expirado (SLA)', bg: '#26141A', fg: '#F87171' },
};

interface CartEntry {
  product: any;
  quantity: number;
  notes: string;
  selectedOptions: string;
}

interface FavoriteProductEntry {
  product: any;
  store: {
    id: string;
    name: string;
    vertical?: string;
    address?: string;
  };
}

function SafeOverlayModal({
  visible,
  onClose,
  children,
  maxWidth = 640,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: number;
}) {
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const active = document.activeElement as HTMLElement | null;
      if (active && typeof active.blur === 'function') {
        active.blur();
      }
    }
  }, [visible]);

  if (!visible) return null;

  return (
    <View style={styles.modalBackdrop}>
      <TouchableOpacity style={styles.modalBackdropTap} activeOpacity={1} onPress={onClose} />
      <View style={[styles.modalCard, { maxWidth }]}>{children}</View>
    </View>
  );
}

function parseProductOptions(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw)) || {};
  } catch {
    return {};
  }
}

function isStoreEffectivelyOpen(st: any): boolean {
  if (!st) return false;
  if (st.isDeleted || st.deletionRequest) return false;
  if (typeof st.effectiveIsOpen === 'boolean') return st.effectiveIsOpen;
  return st.isOpen !== false && !st.isPaused && !st.isTemporarilyPaused && !st.closedBySchedule;
}

function getStoreOpenStatusMeta(st: any): {
  label: string;
  shortLabel: string;
  bg: string;
  border: string;
  fg: string;
  hint: string | null;
} {
  if (!st || st.isDeleted) {
    return {
      label: 'Encerrada',
      shortLabel: 'Encerrada',
      bg: '#26141A',
      border: 'rgba(248, 113, 113, 0.45)',
      fg: '#F87171',
      hint: null,
    };
  }
  if (st.isTemporarilyPaused) {
    return {
      label: 'Pausada temporariamente',
      shortLabel: 'Pausada',
      bg: '#241D0F',
      border: 'rgba(234, 179, 8, 0.45)',
      fg: '#FACC15',
      hint: 'Esta loja pausou os pedidos por alguns minutos.',
    };
  }
  if (st.closedBySchedule) {
    return {
      label: st.nextOpenLabel ? `Fora do horário • ${st.nextOpenLabel}` : 'Fora do horário',
      shortLabel: 'Fora do horário',
      bg: '#171C36',
      border: 'rgba(129, 140, 248, 0.45)',
      fg: '#A5B4FC',
      hint: st.nextOpenLabel
        ? `Esta loja está fora do horário de funcionamento (${st.nextOpenLabel}).`
        : 'Esta loja está fora do horário de funcionamento no momento.',
    };
  }
  if (!isStoreEffectivelyOpen(st)) {
    return {
      label: 'Fechada no momento',
      shortLabel: 'Fechada',
      bg: '#26141A',
      border: 'rgba(248, 113, 113, 0.45)',
      fg: '#F87171',
      hint: 'Esta loja está fechada no momento e não está aceitando pedidos.',
    };
  }
  return {
    label: 'Aberta Agora',
    shortLabel: 'Aberta',
    bg: '#0E2421',
    border: 'rgba(0, 224, 164, 0.45)',
    fg: '#34D399',
    hint: null,
  };
}

export function MarketplaceHub() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  // Navegação principal em 4 pilares (Explorar, Favoritos, Sacola, Pedidos)
  const [mainTab, setMainTab] = useState<'EXPLORE' | 'FAVORITES' | 'CART' | 'ORDERS'>('EXPLORE');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<'ALL' | 'FEATURED' | 'FAST' | 'FAVORITES'>('ALL');
  const [ordersFilter, setOrdersFilter] = useState<'ACTIVE' | 'HISTORY'>('ACTIVE');

  const [stores, setStores] = useState<any[]>([]);
  const [myOwnedStores, setMyOwnedStores] = useState<any[]>([]);
  const [loadingStores, setLoadingStores] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Favoritos (Lojas e Produtos salvos localmente)
  const [favoriteStores, setFavoriteStores] = useState<any[]>([]);
  const [favoriteProducts, setFavoriteProducts] = useState<FavoriteProductEntry[]>([]);

  // Loja aberta
  const [activeStore, setActiveStore] = useState<any | null>(null);
  const [loadingStoreDetail, setLoadingStoreDetail] = useState(false);
  const [storeCategoryFilter, setStoreCategoryFilter] = useState<string>('ALL');
  const [storeProductSearch, setStoreProductSearch] = useState('');
  const [brokenBannerIds, setBrokenBannerIds] = useState<Record<string, boolean>>({});

  // Produto em configuração antes de adicionar ao carrinho
  const [selectedProduct, setSelectedProduct] = useState<any | null>(null);
  const [productImgContain, setProductImgContain] = useState(false);
  const [activeProdPhotoIdx, setActiveProdPhotoIdx] = useState(0);
  const [prodDetailTab, setProdDetailTab] = useState<'DESC' | 'SPECS' | 'DELIVERY'>('DESC');
  const [prodQty, setProdQty] = useState(1);
  const [prodNotes, setProdNotes] = useState('');
  const [prodSize, setProdSize] = useState('');
  const [prodColor, setProdColor] = useState('');
  const [rxImageUri, setRxImageUri] = useState<string | null>(null);

  // Carrinho & Checkout
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartStore, setCartStore] = useState<any | null>(null);
  const [selectedArea, setSelectedArea] = useState<DeliveryLocation>(BISSAU_AREAS[0]);
  const [addressDetail, setAddressDetail] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<SavedDeliveryAddress[]>([]);
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [landmarkQuery, setLandmarkQuery] = useState('');
  const [landmarkResults, setLandmarkResults] = useState<any[]>([]);
  const [searchingLandmarks, setSearchingLandmarks] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [saveLabelInput, setSaveLabelInput] = useState('Casa');

  useEffect(() => {
    (async () => {
      try {
        const [rawSaved, rawLast] = await Promise.all([
          AsyncStorage.getItem(SAVED_ADDRESSES_KEY),
          AsyncStorage.getItem(LAST_DELIVERY_LOC_KEY),
        ]);
        if (rawSaved) {
          const parsed = JSON.parse(rawSaved);
          if (Array.isArray(parsed)) setSavedAddresses(parsed);
        }
        if (rawLast) {
          const last = JSON.parse(rawLast);
          if (last?.area?.name && Number.isFinite(last?.area?.lat)) {
            setSelectedArea(last.area);
          }
          if (typeof last?.detail === 'string') {
            setAddressDetail(last.detail);
          }
        }
      } catch {}
    })();
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(
      LAST_DELIVERY_LOC_KEY,
      JSON.stringify({ area: selectedArea, detail: addressDetail })
    ).catch(() => {});
  }, [selectedArea, addressDetail]);

  useEffect(() => {
    const q = landmarkQuery.trim();
    if (q.length < 2) {
      setLandmarkResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        setSearchingLandmarks(true);
        const mbToken =
          process.env.EXPO_PUBLIC_MAPBOX_TOKEN ||
          'pk.eyJ1IjoibWFtYWR1Y2FuZGUiLCJhIjoiY211ZGpkMnVtMDMzdDJ4c2U0NHd3dHBtZiJ9.mT0BfmoFsPTgWFzNnblCZg';
        const mbUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
          q
        )}.json?access_token=${encodeURIComponent(mbToken)}&country=gw&proximity=-15.5977,11.8636&limit=6&language=pt`;

        const [dbRes, mbRes] = await Promise.allSettled([
          api.get('/landmarks/search', { params: { q } }),
          fetch(mbUrl).then((r) => (r.ok ? r.json() : null)),
        ]);

        const dbItems =
          dbRes.status === 'fulfilled' && Array.isArray(dbRes.value?.data)
            ? dbRes.value.data
            : [];

        const seenNames = new Set(
          dbItems.map((it: any) => String(it.name || it.title || '').trim().toLowerCase())
        );

        const mbFeatures =
          mbRes.status === 'fulfilled' && Array.isArray(mbRes.value?.features)
            ? mbRes.value.features
            : [];

        const mbItems = mbFeatures
          .filter((f: any) => Array.isArray(f.center) && f.center.length >= 2)
          .map((f: any) => {
            const ctx = Array.isArray(f.context) ? f.context : [];
            const hood =
              ctx.find((c: any) =>
                String(c.id || '').startsWith('neighborhood') ||
                String(c.id || '').startsWith('place')
              )?.text || 'Bissau (Mapa)';
            return {
              id: `mb_${f.id}`,
              name: f.text || f.place_name,
              neighborhood: hood,
              referenceNotes: f.place_name,
              latitude: Number(f.center[1]),
              longitude: Number(f.center[0]),
            };
          })
          .filter((it: any) => !seenNames.has(String(it.name || '').trim().toLowerCase()));

        setLandmarkResults([...dbItems, ...mbItems].slice(0, 25));
      } catch {
        setLandmarkResults([]);
      } finally {
        setSearchingLandmarks(false);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [landmarkQuery]);

  const handleUseCurrentGps = async () => {
    try {
      setLocatingGps(true);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setBannerNotice({
          type: 'error',
          text: 'Permissão de GPS negada. Escolha seu bairro ou ponto de referéncia na busca.',
        });
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;

      let nearest = BISSAU_AREAS[0];
      let bestDist = Infinity;
      BISSAU_AREAS.forEach((b) => {
        const d = Math.hypot(b.lat - lat, b.lng - lng);
        if (d < bestDist) {
          bestDist = d;
          nearest = b;
        }
      });

      let detectedLabel = 'Minha Localização GPS';
      let detectedSub = `Próx. ${nearest.name}`;
      try {
        const geo = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
        if (geo && geo[0]) {
          const g = geo[0];
          const placePart = [g.district, g.street, g.subregion].filter(Boolean)[0];
          if (placePart) {
            detectedLabel = placePart;
            detectedSub = `GPS Exato • ${nearest.name}`;
          }
        }
      } catch {}

      setSelectedArea({
        name: detectedLabel,
        subtitle: detectedSub,
        lat,
        lng,
        source: 'GPS',
      });
      setAddressModalOpen(false);
      setBannerNotice({
        type: 'success',
        text: `Localização GPS capturada (${detectedLabel}). Agora confirme seu ponto de referéncia.`,
      });
    } catch {
      setBannerNotice({
        type: 'error',
        text: 'Não foi possível obter o sinal GPS agora. Selecione seu bairro ou ponto de referéncia.',
      });
    } finally {
      setLocatingGps(false);
    }
  };

  const handleSaveCurrentAddress = async () => {
    if (!addressDetail.trim()) {
      setCheckoutError('Digite o ponto de referéncia antes de salvar este endereço.');
      return;
    }
    const cleanLabel = saveLabelInput.trim() || 'Casa';
    const entry: SavedDeliveryAddress = {
      id: `${Date.now()}`,
      label: cleanLabel,
      areaName: selectedArea.name,
      subtitle: selectedArea.subtitle,
      detail: addressDetail.trim(),
      lat: selectedArea.lat,
      lng: selectedArea.lng,
    };
    const next = [entry, ...savedAddresses.filter((s) => s.label.toLowerCase() !== cleanLabel.toLowerCase())].slice(0, 6);
    setSavedAddresses(next);
    await AsyncStorage.setItem(SAVED_ADDRESSES_KEY, JSON.stringify(next)).catch(() => {});
    setBannerNotice({
      type: 'success',
      text: `Endereço "${cleanLabel}" salvo para próximas compras!`,
    });
  };
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'ORANGE_MONEY' | 'MTN_MOMO'>('CASH');
  const [couponCode, setCouponCode] = useState('');
  const [cashChangeFor, setCashChangeFor] = useState('');
  const [grocerySubRule, setGrocerySubRule] = useState(GROCERY_SUB_RULES[0]);
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [areaPickerOpen, setAreaPickerOpen] = useState(false);

  const [quoteData, setQuoteData] = useState<any | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [pendingOrangeOrder, setPendingOrangeOrder] = useState<{
    orderId: string;
    orderCode: string;
    paymentUrl?: string;
    reference?: string;
  } | null>(null);
  const [verifyingOrangeOrder, setVerifyingOrangeOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Meus Pedidos + Chat Auditável + Avaliação
  const [myOrders, setMyOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [chatOrder, setChatOrder] = useState<any | null>(null);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [chatSmsLogs, setChatSmsLogs] = useState<any[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [loadingChat, setLoadingChat] = useState(false);
  const [sendingChat, setSendingChat] = useState(false);

  const [ratingOrder, setRatingOrder] = useState<any | null>(null);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [completingOrderId, setCompletingOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  // Carregar carrinho e favoritos salvos
  useEffect(() => {
    AsyncStorage.getItem(CART_STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.items)) setCart(parsed.items);
        if (parsed?.store) setCartStore(parsed.store);
      })
      .catch(() => {});

    AsyncStorage.getItem(FAVORITES_STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.stores)) setFavoriteStores(parsed.stores);
        if (Array.isArray(parsed?.products)) setFavoriteProducts(parsed.products);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ store: cartStore, items: cart })).catch(() => {});
  }, [cart, cartStore]);

  useEffect(() => {
    AsyncStorage.setItem(
      FAVORITES_STORAGE_KEY,
      JSON.stringify({ stores: favoriteStores, products: favoriteProducts })
    ).catch(() => {});
  }, [favoriteStores, favoriteProducts]);

  const isStoreFavorite = useCallback(
    (storeId: string) => favoriteStores.some((s) => s.id === storeId),
    [favoriteStores]
  );

  const toggleFavoriteStore = useCallback(
    (store: any) => {
      if (!store?.id) return;
      setFavoriteStores((prev) => {
        const exists = prev.some((s) => s.id === store.id);
        if (exists) {
          setBannerNotice({ type: 'success', text: `${store.name} removida dos favoritos.` });
          return prev.filter((s) => s.id !== store.id);
        }
        setBannerNotice({ type: 'success', text: `${store.name} salva nos seus favoritos!` });
        return [
          {
            id: store.id,
            name: store.name,
            vertical: store.vertical,
            description: store.description,
            address: store.address,
            logoUrl: store.logoUrl,
            ratingAvg: store.ratingAvg,
            prepTimeMinutes: store.prepTimeMinutes,
            minOrderXof: store.minOrderXof,
          },
          ...prev,
        ];
      });
    },
    []
  );

  const isProductFavorite = useCallback(
    (productId: string) => favoriteProducts.some((p) => p.product?.id === productId),
    [favoriteProducts]
  );

  const toggleFavoriteProduct = useCallback((product: any, store: any) => {
    if (!product?.id || !store?.id) return;
    setFavoriteProducts((prev) => {
      const exists = prev.some((p) => p.product?.id === product.id);
      if (exists) {
        setBannerNotice({ type: 'success', text: `"${product.name}" removido dos favoritos.` });
        return prev.filter((p) => p.product?.id !== product.id);
      }
      setBannerNotice({ type: 'success', text: `"${product.name}" salvo nos favoritos!` });
      return [
        {
          product,
          store: {
            id: store.id,
            name: store.name,
            vertical: store.vertical,
            address: store.address,
          },
        },
        ...prev,
      ];
    });
  }, []);

  const loadStores = useCallback(async () => {
    try {
      setLoadingStores(true);
      const params: any = {};
      if (selectedDept !== 'ALL') params.vertical = selectedDept;
      if (searchQuery.trim()) params.search = searchQuery.trim();

      const [pubRes, ownRes] = await Promise.all([
        api.get('/marketplace/stores', { params }).catch(() => ({ data: { stores: [] } })),
        api.get('/marketplace/merchant/my-stores').catch(() => ({ data: { stores: [] } })),
      ]);

      const publicList = Array.isArray(pubRes.data?.stores) ? pubRes.data.stores : [];
      const ownList = Array.isArray(ownRes.data?.stores) ? ownRes.data.stores : [];
      setStores(publicList);
      setMyOwnedStores(ownList);
    } finally {
      setLoadingStores(false);
      setRefreshing(false);
    }
  }, [selectedDept, searchQuery]);

  const loadMyOrders = useCallback(async () => {
    try {
      setLoadingOrders(true);
      const res = await api.get('/marketplace/orders/my');
      setMyOrders(Array.isArray(res.data?.orders) ? res.data.orders : []);
    } catch {
      // Silencioso se não autenticado
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  useEffect(() => {
    loadMyOrders();
    const timer = setInterval(loadMyOrders, 12000);
    return () => clearInterval(timer);
  }, [loadMyOrders]);

  const openStore = useCallback(
    async (storeOrId: any) => {
      const id = typeof storeOrId === 'string' ? storeOrId : storeOrId?.id || storeOrId?.slug;
      if (!id) return;
      setStoreCategoryFilter('ALL');
      setStoreProductSearch('');
      if (typeof storeOrId === 'object' && storeOrId?.id) {
        setActiveStore(storeOrId);
      }
      try {
        setLoadingStoreDetail(true);
        const res = await api.get(`/marketplace/stores/${id}`);
        if (res.data?.store) {
          setActiveStore(res.data.store);
        }
      } catch {
        const localOwn = myOwnedStores.find((s) => s.id === id);
        if (localOwn) setActiveStore(localOwn);
      } finally {
        setLoadingStoreDetail(false);
      }
    },
    [myOwnedStores]
  );

  useEffect(() => {
    const targetStoreId = route?.params?.storeId;
    const previewStore = route?.params?.previewStore;
    if (previewStore && previewStore.id) {
      setMainTab('EXPLORE');
      setActiveStore(previewStore);
      return;
    }
    if (targetStoreId) {
      setMainTab('EXPLORE');
      openStore(targetStoreId);
    }
  }, [route?.params?.storeId, route?.params?.previewStore, openStore]);

  useEffect(() => {
    if (cartStore && myOwnedStores.some((s: any) => s.id === cartStore.id)) {
      setCart([]);
      setCartStore(null);
    }
  }, [cartStore, myOwnedStores]);

  const isOwnStore = useMemo(() => {
    if (!activeStore) return false;
    return myOwnedStores.some((s: any) => s.id === activeStore.id);
  }, [activeStore, myOwnedStores]);

  const displayStores = useMemo(() => {
    const map = new Map<string, any>();
    stores.forEach((s) => map.set(s.id, s));
    let list = Array.from(map.values());
    if (quickFilter === 'FEATURED') {
      list = list.filter((s) => s.isFeatured || Number(s.ratingAvg || 5) >= 4.7);
    } else if (quickFilter === 'FAST') {
      list = list.filter((s) => Number(s.prepTimeMinutes || 25) <= 25);
    } else if (quickFilter === 'FAVORITES') {
      list = list.filter((s) => isStoreFavorite(s.id));
    }
    return [...list].sort(
      (a, b) => Number(isStoreEffectivelyOpen(b)) - Number(isStoreEffectivelyOpen(a))
    );
  }, [stores, myOwnedStores, selectedDept, quickFilter, isStoreFavorite]);

  const promoDeals = useMemo(() => {
    const deals: Array<{ product: any; store: any; discountPct: number }> = [];
    displayStores.forEach((st: any) => {
      if (!isStoreEffectivelyOpen(st)) return;
      (st.products || []).forEach((p: any) => {
        if (p.isAvailable === false) return;
        const orig = Number(p.priceXof || 0);
        const promo = Number(p.promoPriceXof || 0);
        if (promo > 0 && orig > promo) {
          const discountPct = Math.max(5, Math.round(((orig - promo) / orig) * 100));
          deals.push({ product: p, store: st, discountPct });
        }
      });
    });
    return deals.slice(0, 12);
  }, [displayStores]);

  const deptCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const combined = new Map<string, any>();
    stores.forEach((s) => combined.set(s.id, s));
    myOwnedStores.forEach((s) => combined.set(s.id, s));
    combined.forEach((s) => {
      const v = s.vertical || 'RESTAURANT';
      counts[v] = (counts[v] || 0) + 1;
    });
    return counts;
  }, [stores, myOwnedStores]);

  const storeCategories = useMemo(() => {
    if (!activeStore?.products) return [];
    const catNameById = new Map<string, string>();
    if (Array.isArray(activeStore.categories)) {
      activeStore.categories.forEach((c: any) => {
        if (c?.id && c?.name) catNameById.set(String(c.id), String(c.name));
      });
    }
    const cats = new Set<string>();
    activeStore.products.forEach((p: any) => {
      const opts = parseProductOptions(p.optionsJson);
      const linked = p?.categoryId ? catNameById.get(String(p.categoryId)) : undefined;
      const label = linked || (opts.category ? String(opts.category) : '');
      if (label) cats.add(label);
    });
    return Array.from(cats);
  }, [activeStore]);

  const filteredProducts = useMemo(() => {
    let prods = Array.isArray(activeStore?.products) ? activeStore.products : [];
    if (storeCategoryFilter !== 'ALL') {
      const catNameById = new Map<string, string>();
      if (Array.isArray(activeStore?.categories)) {
        activeStore.categories.forEach((c: any) => {
          if (c?.id && c?.name) catNameById.set(String(c.id), String(c.name));
        });
      }
      prods = prods.filter((p: any) => {
        const opts = parseProductOptions(p.optionsJson);
        const linked = p?.categoryId ? catNameById.get(String(p.categoryId)) : undefined;
        const label = linked || String(opts.category || '');
        return label === storeCategoryFilter;
      });
    }
    if (storeProductSearch.trim()) {
      const q = storeProductSearch.trim().toLowerCase();
      prods = prods.filter(
        (p: any) =>
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.description || '').toLowerCase().includes(q)
      );
    }
    return prods;
  }, [activeStore, storeCategoryFilter, storeProductSearch]);

  const storeCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!Array.isArray(activeStore?.products)) return counts;
    const catNameById = new Map<string, string>();
    if (Array.isArray(activeStore?.categories)) {
      activeStore.categories.forEach((c: any) => {
        if (c?.id && c?.name) catNameById.set(String(c.id), String(c.name));
      });
    }
    activeStore.products.forEach((p: any) => {
      const opts = parseProductOptions(p.optionsJson);
      const linked = p?.categoryId ? catNameById.get(String(p.categoryId)) : undefined;
      const label = (linked || (opts.category ? String(opts.category) : '')).trim();
      if (label) counts[label] = (counts[label] || 0) + 1;
    });
    return counts;
  }, [activeStore]);

  const groupedProducts = useMemo(() => {
    const catNameById = new Map<string, string>();
    if (Array.isArray(activeStore?.categories)) {
      activeStore.categories.forEach((c: any) => {
        if (c?.id && c?.name) catNameById.set(String(c.id), String(c.name));
      });
    }
    const groups = new Map<string, any[]>();
    const uncategorized: any[] = [];
    filteredProducts.forEach((p: any) => {
      const opts = parseProductOptions(p.optionsJson);
      const linked = p?.categoryId ? catNameById.get(String(p.categoryId)) : undefined;
      const label = (linked || (opts.category ? String(opts.category) : '')).trim();
      if (!label) {
        uncategorized.push(p);
      } else {
        const current = groups.get(label) || [];
        current.push(p);
        groups.set(label, current);
      }
    });
    const sortByAvail = (list: any[]) =>
      [...list].sort((a, b) => Number(a?.isAvailable === false) - Number(b?.isAvailable === false));
    const sections: Array<{ title: string; items: any[] }> = [];
    groups.forEach((items, title) => {
      if (items.length > 0) sections.push({ title, items: sortByAvail(items) });
    });
    if (uncategorized.length > 0) {
      const vKey = String(activeStore?.vertical || '').toLowerCase();
      const isFood = vKey.includes('restaur') || vKey.includes('food');
      const fallbackTitle =
        sections.length > 0
          ? 'Outros Itens'
          : isFood
          ? 'Cardápio Principal'
          : 'Catálogo de Produtos';
      sections.push({ title: fallbackTitle, items: sortByAvail(uncategorized) });
    }
    return sections;
  }, [activeStore, filteredProducts]);

  const openProductConfigurator = (product: any, targetStore?: any) => {
    if (targetStore && (!activeStore || activeStore.id !== targetStore.id)) {
      setActiveStore(targetStore);
    }
    const opts = parseProductOptions(product.optionsJson);
    const sizes = Array.isArray(opts.sizes) ? opts.sizes : [];
    const colors = Array.isArray(opts.colors) ? opts.colors : [];
    setSelectedProduct(product);
    setProductImgContain(false);
    setActiveProdPhotoIdx(0);
    setProdDetailTab('DESC');
    setProdQty(1);
    setProdNotes('');
    setProdSize(sizes[0] || '');
    setProdColor(colors[0] || '');
    setRxImageUri(null);
  };

  const quickAddProduct = (product: any, store: any) => {
    const opts = parseProductOptions(product.optionsJson);
    const hasChoices =
      opts.requiresPrescription ||
      (Array.isArray(opts.sizes) && opts.sizes.length > 0) ||
      (Array.isArray(opts.colors) && opts.colors.length > 0);
    if (hasChoices) {
      openProductConfigurator(product, store);
      return;
    }
    let nextCart = cartStore && cartStore.id !== store.id ? [] : [...cart];
    const existingIdx = nextCart.findIndex(
      (c) => c.product.id === product.id && !c.selectedOptions && !c.notes
    );
    if (existingIdx >= 0) {
      nextCart[existingIdx] = {
        ...nextCart[existingIdx],
        quantity: nextCart[existingIdx].quantity + 1,
      };
    } else {
      nextCart.push({ product, quantity: 1, notes: '', selectedOptions: '' });
    }
    setCartStore(store);
    setCart(nextCart);
    setBannerNotice({ type: 'success', text: `"${product.name}" adicionado à sacola!` });
  };

  const pickPrescriptionPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      const asset = res.assets[0];
      setRxImageUri(asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri);
    }
  };

  const addToCart = (goToCheckout = false) => {
    if (!selectedProduct || !activeStore) return;
    const opts = parseProductOptions(selectedProduct.optionsJson);
    if (opts.requiresPrescription && !rxImageUri) {
      setBannerNotice({ type: 'error', text: 'Este medicamento exige foto legível da receita médica.' });
      return;
    }

    let nextCart = cartStore && cartStore.id !== activeStore.id ? [] : [...cart];
    const variantParts = [
      prodSize ? 'Opção: ' + prodSize : '',
      prodColor ? 'Detalhe: ' + prodColor : '',
      rxImageUri ? 'Receita RX Anexada' : '',
    ].filter(Boolean);

    nextCart.push({
      product: selectedProduct,
      quantity: prodQty,
      notes: prodNotes.trim(),
      selectedOptions: variantParts.join(' • '),
    });

    setCartStore(activeStore);
    setCart(nextCart);
    setSelectedProduct(null);
    if (goToCheckout) {
      setMainTab('CART');
      setBannerNotice({ type: 'success', text: 'Item pronto para finalizar seu pedido!' });
    } else {
      setBannerNotice({ type: 'success', text: '"' + selectedProduct.name + '" adicionado à sacola!' });
    }
  };

  const updateCartItemQty = (index: number, delta: number) => {
    setCart((prev) => {
      const next = [...prev];
      if (!next[index]) return prev;
      const newQty = next[index].quantity + delta;
      if (newQty <= 0) {
        next.splice(index, 1);
      } else {
        next[index] = { ...next[index], quantity: newQty };
      }
      if (next.length === 0) {
        setCartStore(null);
      }
      return next;
    });
  };

  const clearCart = () => {
    setCart([]);
      setCartStore(null);
      setCashChangeFor('');
    setQuoteData(null);
    setCheckoutError(null);
  };

  const cartTotalCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const cartSubtotal = useMemo(() => {
    return cart.reduce((acc, item) => {
      const unit = Number(item.product.promoPriceXof || item.product.priceXof || 0);
      return acc + unit * item.quantity;
    }, 0);
  }, [cart]);

  const refreshQuote = useCallback(async () => {
    if (!cartStore?.id || cart.length === 0) {
      setQuoteData(null);
      return;
    }
    try {
      setQuoting(true);
      setCheckoutError(null);
      const res = await api.post('/marketplace/orders/quote', {
        storeId: cartStore.id,
        items: cart.map((c) => ({
          productId: c.product.id,
          quantity: c.quantity,
          notes: [c.selectedOptions, c.notes].filter(Boolean).join(' | '),
        })),
        deliveryLat: selectedArea.lat,
        deliveryLng: selectedArea.lng,
        couponCode: couponCode.trim() || undefined,
      });
      setQuoteData(res.data?.quote || res.data);
    } catch (err: any) {
      const msg = err?.response?.data?.error || 'Não foi possível calcular a taxa agora.';
      setCheckoutError(msg);
      setQuoteData(null);
    } finally {
      setQuoting(false);
    }
  }, [cartStore, cart, selectedArea, couponCode]);

  useEffect(() => {
    if (mainTab === 'CART' && cart.length > 0) {
      refreshQuote();
    }
  }, [mainTab, cart, refreshQuote]);

  const handlePlaceOrder = async () => {
    if (!cartStore?.id || cart.length === 0) return;
    if (!termsAccepted) {
      setCheckoutError('Aceite os Termos de Compra e Política de Privacidade para continuar.');
      return;
    }
    if (!addressDetail.trim()) {
      setCheckoutError('Informe o ponto de referência ou rua exata para entrega em Bissau.');
      return;
    }

    const minOrder = Number(cartStore.minOrderXof || 0);
    if (minOrder > 0 && cartSubtotal < minOrder) {
      setCheckoutError(`O pedido mínimo desta loja é de ${minOrder.toLocaleString()} XOF. Adicione mais ${(minOrder - cartSubtotal).toLocaleString()} XOF.`);
      return;
    }

    try {
      setSubmittingOrder(true);
      setCheckoutError(null);
      const basePlace =
        selectedArea.subtitle && !selectedArea.name.includes(selectedArea.subtitle)
          ? `${selectedArea.name} (${selectedArea.subtitle})`
          : selectedArea.name;
      const fullAddress = `${basePlace} — ${addressDetail.trim()}`;
      const orderNotes = JSON.stringify({
        termsAcceptedAt: new Date().toISOString(),
        grocerySubstitutionRule: cartStore.vertical === 'GROCERY' ? grocerySubRule : undefined,
        cashChangeFor: paymentMethod === 'CASH' && cashChangeFor.trim() ? cashChangeFor.trim() : undefined,
        customerNote: cart.map((c) => c.notes).filter(Boolean).join('; '),
      });

      const res = await api.post('/marketplace/orders', {
        storeId: cartStore.id,
        items: cart.map((c) => ({
          productId: c.product.id,
          quantity: c.quantity,
          notes: [c.selectedOptions, c.notes].filter(Boolean).join(' | '),
        })),
        deliveryLat: selectedArea.lat,
        deliveryLng: selectedArea.lng,
        deliveryAddress: fullAddress,
        customerPhone: customerPhone.trim() || undefined,
        paymentMethod,
        couponCode: couponCode.trim() || undefined,
        notes: orderNotes,
      });

      const createdOrder = res.data?.order;
      const gatewayInfo = res.data?.paymentGatewayInfo;

      setCart([]);
      setCartStore(null);
      setActiveStore(null);
      setMainTab('ORDERS');
      setOrdersFilter('ACTIVE');

      if (createdOrder?.id && paymentMethod === 'ORANGE_MONEY' && createdOrder?.paymentStatus !== 'PAID') {
        const payUrl = gatewayInfo?.paymentUrl;
        setPendingOrangeOrder({
          orderId: createdOrder.id,
          orderCode: createdOrder.orderCode || '',
          paymentUrl: payUrl,
          reference: gatewayInfo?.reference,
        });
        if (payUrl) {
          if (Platform.OS === 'web' && typeof window !== 'undefined') {
            window.open(payUrl, '_blank', 'noopener,noreferrer');
          } else {
            Linking.openURL(payUrl).catch(() => {});
          }
        }
        setBannerNotice({
          type: 'success',
          text: `Pedido ${createdOrder.orderCode || ''} criado! Conclua o pagamento na janela da Orange Money.`,
        });
      } else {
        setBannerNotice({
          type: 'success',
          text: `Pedido ${createdOrder?.orderCode || ''} enviado! Acompanhe o preparo e o PIN de entrega abaixo.`,
        });
      }
      await loadMyOrders();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Erro ao finalizar pedido.';
      setCheckoutError(msg);
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleReorder = async (order: any) => {
    const storeId = order.storeId || order.store?.id;
    const rawItems = Array.isArray(order.items) ? order.items : [];
    if (!storeId || rawItems.length === 0) {
      setBannerNotice({ type: 'error', text: 'Itens deste pedido indisponíveis para repetição rápida.' });
      return;
    }

    try {
      setReorderingId(order.id);
      const res = await api.get(`/marketplace/stores/${storeId}`).catch(() => ({ data: { store: order.store } }));
      const storeObj = res.data?.store || order.store || { id: storeId, name: order.store?.name || 'Loja Parceira' };
      const catalog: any[] = Array.isArray(storeObj?.products) ? storeObj.products : [];

      const rebuiltCart: CartEntry[] = [];
      for (const item of rawItems) {
        const prodId = item.productId || item.product?.id;
        const matched = catalog.find((p) => p.id === prodId) || item.product || {
          id: prodId,
          name: item.productName || item.name || 'Item do pedido',
          priceXof: item.unitPriceXof || item.priceXof || 0,
        };
        if (matched?.id) {
          rebuiltCart.push({
            product: matched,
            quantity: Number(item.quantity || 1),
            notes: '',
            selectedOptions: '',
          });
        }
      }

      if (rebuiltCart.length === 0) {
        setBannerNotice({ type: 'error', text: 'Os produtos deste pedido não estão mais no catálogo.' });
        return;
      }

      setCartStore(storeObj);
      setCart(rebuiltCart);
      setActiveStore(null);
      setMainTab('CART');
      setBannerNotice({
        type: 'success',
        text: `Itens do pedido #${order.orderCode} carregados na sacola! Confira e finalize.`,
      });
    } finally {
      setReorderingId(null);
    }
  };

  const verifyPendingOrangeOrder = useCallback(
    async (silent = false) => {
      if (!pendingOrangeOrder?.orderId) return;
      try {
        if (!silent) setVerifyingOrangeOrder(true);
        const res = await api.get(`/marketplace/orders/${pendingOrangeOrder.orderId}/payment-status`);
        if (res.data?.status === 'SUCCESS' || res.data?.paymentStatus === 'PAID') {
          const code = pendingOrangeOrder.orderCode;
          setPendingOrangeOrder(null);
          setBannerNotice({
            type: 'success',
            text: `Pagamento Orange Money confirmado para o pedido ${code}! A loja já recebeu seu pedido.`,
          });
          await loadMyOrders();
        } else if (!silent) {
          setBannerNotice({
            type: 'error',
            text: 'Pagamento ainda pendente na Orange Money. Finalize na janela da operadora e tente novamente.',
          });
        }
      } catch {
        if (!silent) {
          setBannerNotice({ type: 'error', text: 'Não foi possível verificar agora. Tente em alguns segundos.' });
        }
      } finally {
        if (!silent) setVerifyingOrangeOrder(false);
      }
    },
    [pendingOrangeOrder, loadMyOrders]
  );

  useEffect(() => {
    if (!pendingOrangeOrder?.orderId) return;
    const timer = setInterval(() => {
      verifyPendingOrangeOrder(true);
    }, 4500);
    return () => clearInterval(timer);
  }, [pendingOrangeOrder, verifyPendingOrangeOrder]);

  const openOrderChat = async (order: any) => {
    setChatOrder(order);
    setChatInput('');
    try {
      setLoadingChat(true);
      const res = await api.get(`/marketplace/orders/${order.id}/messages`);
      setChatMessages(Array.isArray(res.data?.messages) ? res.data.messages : []);
      setChatSmsLogs(Array.isArray(res.data?.smsLogs) ? res.data.smsLogs : []);
    } catch {
      setChatMessages([]);
    } finally {
      setLoadingChat(false);
    }
  };

  const sendChatMessage = async () => {
    if (!chatOrder || !chatInput.trim()) return;
    try {
      setSendingChat(true);
      const res = await api.post(`/marketplace/orders/${chatOrder.id}/messages`, {
        text: chatInput.trim(),
      });
      if (Array.isArray(res.data?.messages)) {
        setChatMessages(res.data.messages);
      }
      setChatInput('');
    } catch (err: any) {
      setBannerNotice({ type: 'error', text: err?.response?.data?.error || 'Falha ao enviar mensagem.' });
    } finally {
      setSendingChat(false);
    }
  };

  const handleConfirmDelivery = async (order: any) => {
    try {
      setCompletingOrderId(order.id);
      await api.post(`/marketplace/orders/${order.id}/complete`, {
        deliveryPin: order.deliveryPin,
      });
      setBannerNotice({
        type: 'success',
        text: `Pedido ${order.orderCode} finalizado! Obrigado por comprar na Nô Bai 245.`,
      });
      await loadMyOrders();
      setRatingOrder(order);
      setRatingStars(5);
      setRatingComment('');
    } catch (err: any) {
      setBannerNotice({ type: 'error', text: err?.response?.data?.error || 'Não foi possível finalizar.' });
    } finally {
      setCompletingOrderId(null);
    }
  };

  const handleCancelOrder = async (order: any) => {
    try {
      setCancellingOrderId(order.id);
      await api.post(`/marketplace/orders/${order.id}/cancel`, {
        reason: 'Cancelado pelo cliente antes do preparo',
      });
      setBannerNotice({
        type: 'success',
        text: `Pedido #${order.orderCode} cancelado com sucesso.`,
      });
      await loadMyOrders();
    } catch (err: any) {
      setBannerNotice({
        type: 'error',
        text: err?.response?.data?.error || 'Não foi possível cancelar este pedido agora.',
      });
    } finally {
      setCancellingOrderId(null);
    }
  };

  const submitOrderRating = async () => {
    if (!ratingOrder) return;
    try {
      await api.post(`/marketplace/orders/${ratingOrder.id}/rate`, {
        stars: ratingStars,
        rating: ratingStars,
        comment: ratingComment.trim() || undefined,
      });
      setRatingOrder(null);
      setBannerNotice({ type: 'success', text: 'Avaliação registrada com sucesso!' });
      loadMyOrders();
    } catch (err: any) {
      setBannerNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao avaliar pedido.' });
    }
  };

  const activeOrders = useMemo(
    () =>
      myOrders.filter(
        (o) => o.status !== 'DELIVERED' && !String(o.status || '').startsWith('CANCELLED')
      ),
    [myOrders]
  );

  const historyOrders = useMemo(
    () =>
      myOrders.filter(
        (o) => o.status === 'DELIVERED' || String(o.status || '').startsWith('CANCELLED')
      ),
    [myOrders]
  );

  const displayedOrders = ordersFilter === 'ACTIVE' ? activeOrders : historyOrders;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* CABEÇALHO INSTITUCIONAL ESTILO BANCO DO BRASIL (AZUL ROYAL + DOURADO + VIDRO) */}
      <View style={styles.bbHeader}>
        <View style={styles.bbHeaderTopRow}>
          <TouchableOpacity
            style={styles.bbBackBtn}
            onPress={() => (activeStore ? setActiveStore(null) : navigation.goBack())}
          >
            <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>

          <View style={{ flex: 1 }}>
            <View style={styles.roleBadgeRow}>
              <View style={styles.customerModeBadge}>
                <Ionicons name="bag-handle" size={11} color="#34D399" />
                <Text style={styles.customerModeBadgeText} numberOfLines={1}>ÁREA DO CLIENTE</Text>
              </View>
            </View>
            <Text style={styles.bbHeaderTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
              {activeStore ? activeStore.name : 'Nô Bai Food & Shop'}
            </Text>
            <TouchableOpacity
              style={styles.bbLocationPill}
              onPress={() => setAddressModalOpen(true)}
            >
              <Ionicons name="location" size={13} color="#FACC15" />
              <Text style={styles.bbLocationText} numberOfLines={1}>
                Entregar em: {selectedArea.name}
              </Text>
              <Ionicons name="chevron-down" size={13} color="#CBD5E1" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.bbMerchantPill}
            onPress={() => navigation.navigate('MerchantPortal')}
          >
            <Ionicons name="storefront" size={15} color="#0B1220" />
            <Text style={styles.bbMerchantPillText}>
              {myOwnedStores.length > 0 ? 'Minha Loja' : 'Vender'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* SELETOR RÁPIDO DE BAIRRO NO TOPO */}
        <Modal
          visible={addressModalOpen}
          animationType="slide"
          transparent
          onRequestClose={() => setAddressModalOpen(false)}
        >
          <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.62)', justifyContent: 'flex-end' }}>
            <View
              style={{
                backgroundColor: '#111A2E',
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                padding: 18,
                maxHeight: '86%',
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <Text style={{ fontSize: 17, fontWeight: '900', color: '#F8FAFC' }}>
                  Onde entregar sua encomenda?
                </Text>
                <TouchableOpacity
                  onPress={() => setAddressModalOpen(false)}
                  style={{ padding: 6, borderRadius: 99, backgroundColor: '#162238' }}
                >
                  <Ionicons name="close" size={20} color="#F8FAFC" />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  backgroundColor: '#0E2421',
                  borderWidth: 1,
                  borderColor: 'rgba(0, 224, 164, 0.45)',
                  borderRadius: 14,
                  padding: 12,
                  marginBottom: 12,
                }}
                disabled={locatingGps}
                onPress={handleUseCurrentGps}
              >
                <Ionicons name="navigate-circle" size={24} color="#34D399" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: '900', color: '#6EE7B7' }}>
                    {locatingGps ? 'Capturando coordenada GPS...' : 'Usar minha localização atual (GPS)'}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: '#34D399' }}>
                    Entrega exata na sua porta sem precisar saber o nome da rua
                  </Text>
                </View>
              </TouchableOpacity>

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: '#162238',
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  marginBottom: 12,
                }}
              >
                <Ionicons name="search" size={18} color="#94A3B8" />
                <TextInput
                  style={{ flex: 1, paddingVertical: 11, paddingHorizontal: 8, fontSize: 14, color: '#F8FAFC' }}
                  placeholder="Digite bairro, mercado, hospital, escola ou Plus Code..."
                  placeholderTextColor="#94A3B8"
                  value={landmarkQuery}
                  onChangeText={setLandmarkQuery}
                />
                {landmarkQuery.length > 0 && (
                  <TouchableOpacity onPress={() => setLandmarkQuery('')}>
                    <Ionicons name="close-circle" size={18} color="#94A3B8" />
                  </TouchableOpacity>
                )}
              </View>

              <ScrollView showsVerticalScrollIndicator={false}>
                {searchingLandmarks && (
                  <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                    <ActivityIndicator color="#00E0A4" />
                  </View>
                )}

                {landmarkQuery.trim().length >= 2 && !searchingLandmarks && (
                  <View style={{ marginBottom: 14 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#34D399', marginBottom: 8 }}>
                      Resultados no Mapa Nô Bai ({landmarkResults.length})
                    </Text>
                    {landmarkResults.length === 0 ? (
                      <Text style={{ fontSize: 12.5, color: '#94A3B8', paddingVertical: 8 }}>
                        Nenhum ponto encontrado com esse nome. Selecione um bairro abaixo e descreva a referéncia.
                      </Text>
                    ) : (
                      landmarkResults.map((item: any, idx: number) => (
                        <TouchableOpacity
                          key={item.id || idx}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                            paddingVertical: 10,
                            borderBottomWidth: 1,
                            borderColor: '#F1F5F9',
                          }}
                          onPress={() => {
                            setSelectedArea({
                              name: item.name || item.title,
                              subtitle: item.neighborhood || 'Bissau',
                              lat: Number(item.latitude),
                              lng: Number(item.longitude),
                              source: 'LANDMARK',
                            });
                            if (!addressDetail.trim() && item.referenceNotes) {
                              setAddressDetail(String(item.referenceNotes));
                            }
                            setAddressModalOpen(false);
                          }}
                        >
                          <Ionicons name="pin" size={18} color="#EA580C" />
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#F8FAFC' }}>
                              {item.name || item.title}
                            </Text>
                            <Text style={{ fontSize: 11.5, color: '#94A3B8' }}>
                              {item.neighborhood || 'Bissau'} {item.referenceNotes ? `• ${item.referenceNotes}` : ''}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      ))
                    )}
                  </View>
                )}

                <Text style={{ fontSize: 12, fontWeight: '800', color: '#94A3B8', marginBottom: 8 }}>
                  Bairros Principais de Bissau (17 zonas)
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 20 }}>
                  {BISSAU_AREAS.map((area) => {
                    const active = selectedArea.name === area.name;
                    return (
                      <TouchableOpacity
                        key={area.name}
                        style={[styles.chipBtn, active && styles.chipBtnActive]}
                        onPress={() => {
                          setSelectedArea(area);
                          setAddressModalOpen(false);
                        }}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>{area.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>
      </View>

      {/* AVISO GLOBAL */}
      {bannerNotice && (
        <View
          style={[
            styles.noticeBar,
            bannerNotice.type === 'error' ? styles.noticeError : styles.noticeSuccess,
          ]}
        >
          <Ionicons
            name={bannerNotice.type === 'error' ? 'alert-circle' : 'checkmark-circle'}
            size={18}
            color={bannerNotice.type === 'error' ? '#F87171' : '#34D399'}
          />
          <Text style={styles.noticeText}>{bannerNotice.text}</Text>
          <TouchableOpacity onPress={() => setBannerNotice(null)}>
            <Ionicons name="close" size={18} color="#F8FAFC" />
          </TouchableOpacity>
        </View>
      )}

      {/* ==================== CONTEÚDO PRINCIPAL ==================== */}
      {activeStore ? (
        /* ==================== 1. VITRINE DA LOJA ABERTA ==================== */
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.scrollContent, { paddingBottom: 120 }]}>
          {isOwnStore ? (
            <View style={styles.ownerStoreBanner}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={styles.ownerBannerIcon}>
                  <Ionicons name="shield-checkmark" size={20} color="#34D399" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.ownerBannerTitle}>
                    Vitrine Pública da Sua Loja (Somente Leitura)
                  </Text>
                  <Text style={styles.ownerBannerSub}>
                    {activeStore.isApproved === false
                      ? 'Em análise administrativa. Outros clientes não veem esta loja nem podem alterar seus itens.'
                      : 'Compras na própria loja são bloqueadas. Para editar fotos, preços ou apagar itens, use o Portal do Lojista.'}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.ownerManageBtn}
                onPress={() => navigation.navigate('MerchantPortal')}
              >
                <Ionicons name="create-outline" size={16} color="#34D399" />
                <Text style={styles.ownerManageBtnText}>Ir para o Portal Exclusivo do Lojista</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.buyerProtectionBar}>
              <Ionicons name="lock-closed" size={14} color="#38BDF8" />
              <Text style={styles.buyerProtectionText}>
                Catálogo oficial do vendedor • Toque na foto de um produto para ampliar e ver detalhes
              </Text>
            </View>
          )}

          {/* CARTÃO VIDRO CLARO DO ESTABELECIMENTO */}
          <View style={styles.glassCard}>
            {(activeStore.bannerUrl || activeStore.coverUrl) && !brokenBannerIds[String(activeStore.id)] ? (
              <Image
                source={{ uri: activeStore.bannerUrl || activeStore.coverUrl }}
                style={{ width: '100%', height: 156, borderRadius: 16, marginBottom: 14, backgroundColor: '#0C1628' }}
                resizeMode="cover"
                onError={() =>
                  setBrokenBannerIds((prev) => ({ ...prev, [String(activeStore.id)]: true }))
                }
              />
            ) : (
              <View
                style={{
                  height: 8,
                  borderRadius: 99,
                  backgroundColor: DEPARTMENTS.find((d) => d.id === activeStore.vertical)?.accent || '#00A87E',
                  marginBottom: 14,
                  opacity: 0.85,
                }}
              />
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              {activeStore.logoUrl ? (
                <Image source={{ uri: activeStore.logoUrl }} style={styles.storeHeroLogo} />
              ) : (
                <View style={styles.storeHeroIconBox}>
                  <Illustration3D
                    type={
                      DEPARTMENTS.find((d) => d.id === activeStore.vertical)?.icon3d || 'store'
                    }
                    size={42}
                  />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={styles.storeHeroName}>{activeStore.name}</Text>
                  <View style={styles.verifiedBadge}>
                    <Ionicons name="shield-checkmark" size={12} color="#34D399" />
                    <Text style={styles.verifiedBadgeText}>Verificada</Text>
                  </View>
                  {(() => {
                    const openMeta = getStoreOpenStatusMeta(activeStore);
                    return (
                      <View
                        style={[
                          styles.verifiedBadge,
                          {
                            backgroundColor: openMeta.bg,
                            borderColor: openMeta.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.verifiedBadgeText,
                            { color: openMeta.fg },
                          ]}
                        >
                          {openMeta.label}
                        </Text>
                      </View>
                    );
                  })()}
                </View>
                <Text style={styles.storeHeroDesc}>
                  {activeStore.description || 'Atendimento rápido com entrega moto rastreada Nô Bai 245.'}
                </Text>
                <View style={styles.storeMetaRow}>
                  <Text style={styles.storeMetaPill}>★ {Number(activeStore.ratingAvg || 5).toFixed(1)}</Text>
                  <Text style={styles.storeMetaPill}>⏱ {activeStore.prepTimeMinutes || 25} min</Text>
                  <Text style={styles.storeMetaPill}>
                    Mín. {Number(activeStore.minOrderXof || 0).toLocaleString()} XOF
                  </Text>
                  {activeStore.todayHoursLabel && activeStore.todayHoursLabel !== 'Horário flexível' ? (
                    <Text style={styles.storeMetaPill}>🕒 {activeStore.todayHoursLabel}</Text>
                  ) : null}
                  {Number(activeStore.freeDeliveryMinXof || 0) > 0 ? (
                    <Text style={[styles.storeMetaPill, { backgroundColor: '#241D0F', color: '#FACC15' }]}>
                      🛵 Grátis +{Number(activeStore.freeDeliveryMinXof).toLocaleString()} XOF
                    </Text>
                  ) : null}
                </View>
                {(activeStore.acceptsCash !== false || activeStore.acceptsOrangeMoney !== false || activeStore.acceptsMtnMomo) && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {activeStore.acceptsCash !== false && (
                      <View style={{ backgroundColor: '#0E2421', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#34D399' }}>Dinheiro</Text>
                      </View>
                    )}
                    {activeStore.acceptsOrangeMoney !== false && (
                      <View style={{ backgroundColor: '#29190E', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#FB923C' }}>Orange Money</Text>
                      </View>
                    )}
                    {Boolean(activeStore.acceptsMtnMomo) && (
                      <View style={{ backgroundColor: '#241D0F', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 }}>
                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#FACC15' }}>MTN MoMo</Text>
                      </View>
                    )}
                  </View>
                )}
                {(() => {
                  const openMeta = getStoreOpenStatusMeta(activeStore);
                  if (!openMeta.hint) return null;
                  return (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        marginTop: 8,
                        backgroundColor: openMeta.bg,
                        borderColor: openMeta.border,
                        borderWidth: 1,
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                      }}
                    >
                      <Ionicons name="time-outline" size={14} color={openMeta.fg} />
                      <Text style={{ flex: 1, fontSize: 11.5, fontWeight: '700', color: openMeta.fg }}>
                        {openMeta.hint}
                      </Text>
                    </View>
                  );
                })()}
              </View>

              <TouchableOpacity
                style={styles.favCircleBtn}
                onPress={() => toggleFavoriteStore(activeStore)}
              >
                <Ionicons
                  name={isStoreFavorite(activeStore.id) ? 'heart' : 'heart-outline'}
                  size={22}
                  color={isStoreFavorite(activeStore.id) ? '#FB7185' : '#34D399'}
                />
              </TouchableOpacity>
            </View>

            {/* BUSCA INTERNA DA LOJA */}
            <View style={[styles.searchBox, { marginTop: 14, marginBottom: 0 }]}>
              <Ionicons name="search" size={17} color="#0284C7" />
              <TextInput
                style={styles.searchInput}
                placeholder={`Buscar no cardápio / catálogo de ${activeStore.name}...`}
                placeholderTextColor="#94A3B8"
                value={storeProductSearch}
                onChangeText={setStoreProductSearch}
              />
              {storeProductSearch.length > 0 && (
                <TouchableOpacity onPress={() => setStoreProductSearch('')}>
                  <Ionicons name="close-circle" size={18} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* CATEGORIAS INTERNAS DA LOJA */}
          {storeCategories.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 16 }}
              contentContainerStyle={{ paddingRight: 16, paddingBottom: 2 }}
            >
              <TouchableOpacity
                style={[styles.chipBtn, storeCategoryFilter === 'ALL' && styles.chipBtnActive]}
                onPress={() => setStoreCategoryFilter('ALL')}
              >
                <Text style={[styles.chipText, storeCategoryFilter === 'ALL' && styles.chipTextActive]}>
                  Todos ({activeStore.products?.length || 0})
                </Text>
              </TouchableOpacity>
              {storeCategories.map((cat) => (
                <TouchableOpacity
                  key={cat}
                  style={[styles.chipBtn, storeCategoryFilter === cat && styles.chipBtnActive]}
                  onPress={() => setStoreCategoryFilter(cat)}
                >
                  <Text style={[styles.chipText, storeCategoryFilter === cat && styles.chipTextActive]}>
                    {cat} ({storeCategoryCounts[cat] || 0})
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {loadingStoreDetail ? (
            <ActivityIndicator size="large" color="#00E0A4" style={{ marginTop: 30 }} />
          ) : filteredProducts.length === 0 ? (
            <View style={styles.emptyBox}>
              <Illustration3D type="store" size={48} />
              <Text style={styles.emptyTitle}>Nenhum produto encontrado</Text>
              <Text style={styles.emptySub}>
                Tente limpar a busca ou aguarde o lojista publicar novos itens.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 20 }}>
              {groupedProducts.map((section) => (
                <View key={section.title}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 12,
                      paddingHorizontal: 2,
                    }}
                  >
                    <View
                      style={{
                        width: 4,
                        height: 18,
                        borderRadius: 2,
                        backgroundColor: '#34D399',
                        shadowColor: '#00E0A4',
                        shadowOffset: { width: 0, height: 0 },
                        shadowOpacity: 0.65,
                        shadowRadius: 6,
                        elevation: 3,
                      }}
                    />
                    <Text
                      style={{
                        color: '#F8FAFC',
                        fontSize: 16,
                        fontWeight: '900',
                        letterSpacing: -0.3,
                      }}
                      numberOfLines={1}
                    >
                      {section.title}
                    </Text>
                    <View
                      style={{
                        backgroundColor: '#111A2E',
                        borderWidth: 1,
                        borderColor: 'rgba(52, 211, 153, 0.34)',
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        borderRadius: 999,
                      }}
                    >
                      <Text style={{ color: '#34D399', fontSize: 10.5, fontWeight: '800' }}>
                        {section.items.length} {section.items.length === 1 ? 'item' : 'itens'}
                      </Text>
                    </View>
                    <View
                      style={{
                        flex: 1,
                        height: 1,
                        backgroundColor: 'rgba(148, 163, 184, 0.16)',
                        marginLeft: 4,
                      }}
                    />
                  </View>

                  <View style={styles.productsGrid}>
                    {section.items.map((prod: any) => {
                      const opts = parseProductOptions(prod.optionsJson);
                      const basePrice = Number(prod.priceXof || 0);
                      const promoPrice = Number(prod.promoPriceXof || 0);
                      const hasPromo = Boolean(prod.promoPriceXof && promoPrice < basePrice && basePrice > 0);
                      const discountPct = hasPromo
                        ? Math.round(((basePrice - promoPrice) / basePrice) * 100)
                        : 0;
                      const favProd = isProductFavorite(prod.id);
                      const isSoldOut = prod.isAvailable === false;
                      const gCount = Array.isArray(opts.galleryImages)
                        ? opts.galleryImages.filter(Boolean).length
                        : prod.imageUrl
                        ? 1
                        : 0;

                      return (
                        <TouchableOpacity
                          key={prod.id}
                          activeOpacity={0.86}
                          style={[
                            styles.productCard,
                            isSoldOut && { opacity: 0.52 },
                          ]}
                          disabled={isSoldOut}
                          onPress={() => openProductConfigurator(prod)}
                        >
                          <View style={{ position: 'relative', alignSelf: 'flex-start' }}>
                            {prod.imageUrl ? (
                              <Image
                                source={{ uri: prod.imageUrl }}
                                style={styles.productImg}
                                resizeMode="cover"
                              />
                            ) : (
                              <View style={styles.productImgPlaceholder}>
                                <Illustration3D
                                  type={
                                    DEPARTMENTS.find((d) => d.id === activeStore.vertical)?.icon3d || 'store'
                                  }
                                  size={38}
                                />
                              </View>
                            )}
                            {hasPromo && discountPct >= 5 && (
                              <View
                                style={{
                                  position: 'absolute',
                                  top: 5,
                                  left: 5,
                                  backgroundColor: '#EA580C',
                                  borderWidth: 1,
                                  borderColor: 'rgba(254, 215, 170, 0.65)',
                                  paddingHorizontal: 6,
                                  paddingVertical: 2,
                                  borderRadius: 7,
                                  shadowColor: '#EA580C',
                                  shadowOffset: { width: 0, height: 2 },
                                  shadowOpacity: 0.5,
                                  shadowRadius: 5,
                                  elevation: 4,
                                }}
                              >
                                <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '900' }}>
                                  -{discountPct}%
                                </Text>
                              </View>
                            )}
                            {gCount > 1 ? (
                              <View style={styles.multiPhotoCardBadge}>
                                <Ionicons name="images-outline" size={10} color="#FFFFFF" />
                                <Text style={styles.multiPhotoCardBadgeText}>{gCount}</Text>
                              </View>
                            ) : (
                              <View style={styles.photoZoomHint}>
                                <Ionicons name="expand-outline" size={11} color="#FFFFFF" />
                              </View>
                            )}
                          </View>

                          <View style={{ flex: 1, minHeight: 92 }}>
                            <View
                              style={{
                                flexDirection: 'row',
                                justifyContent: 'space-between',
                                alignItems: 'flex-start',
                                gap: 8,
                              }}
                            >
                              <Text style={[styles.productTitle, { flex: 1 }]} numberOfLines={2}>
                                {prod.name}
                              </Text>
                              <TouchableOpacity
                                onPress={() => toggleFavoriteProduct(prod, activeStore)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={{
                                  width: 30,
                                  height: 30,
                                  borderRadius: 15,
                                  backgroundColor: favProd ? 'rgba(251, 113, 133, 0.14)' : 'rgba(15, 23, 42, 0.72)',
                                  borderWidth: 1,
                                  borderColor: favProd ? 'rgba(251, 113, 133, 0.42)' : 'rgba(148, 163, 184, 0.18)',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Ionicons
                                  name={favProd ? 'heart' : 'heart-outline'}
                                  size={16}
                                  color={favProd ? '#FB7185' : '#94A3B8'}
                                />
                              </TouchableOpacity>
                            </View>

                            {(opts.requiresPrescription || opts.warrantyMonths || isSoldOut) && (
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 5,
                                  flexWrap: 'wrap',
                                  marginTop: 5,
                                }}
                              >
                                {opts.requiresPrescription && (
                                  <View style={styles.rxBadge}>
                                    <Text style={styles.rxBadgeText}>RX Receita</Text>
                                  </View>
                                )}
                                {opts.warrantyMonths ? (
                                  <View style={styles.warrantyBadge}>
                                    <Text style={styles.warrantyBadgeText}>
                                      Garantia {opts.warrantyMonths}m
                                    </Text>
                                  </View>
                                ) : null}
                                {isSoldOut && (
                                  <View style={[styles.rxBadge, { backgroundColor: '#26141A', borderWidth: 1, borderColor: 'rgba(248, 113, 113, 0.42)' }]}>
                                    <Text style={[styles.rxBadgeText, { color: '#F87171' }]}>Esgotado</Text>
                                  </View>
                                )}
                              </View>
                            )}

                            {!!prod.description && (
                              <Text style={styles.productDesc} numberOfLines={2}>
                                {prod.description}
                              </Text>
                            )}

                            {Array.isArray(opts.sizes) && opts.sizes.length > 0 && (
                              <View
                                style={{
                                  alignSelf: 'flex-start',
                                  marginTop: 5,
                                  paddingHorizontal: 7,
                                  paddingVertical: 2,
                                  borderRadius: 6,
                                  backgroundColor: 'rgba(148, 163, 184, 0.10)',
                                  borderWidth: 1,
                                  borderColor: 'rgba(148, 163, 184, 0.18)',
                                }}
                              >
                                <Text style={[styles.variantHint, { marginTop: 0 }]} numberOfLines={1}>
                                  Opções: {opts.sizes.join(' • ')}
                                </Text>
                              </View>
                            )}

                            <View style={styles.productPriceRow}>
                              <View style={{ flexShrink: 1 }}>
                                {hasPromo && (
                                  <Text style={styles.oldPrice}>
                                    {basePrice.toLocaleString()} XOF
                                  </Text>
                                )}
                                <Text style={styles.productPrice}>
                                  {(hasPromo ? promoPrice : basePrice).toLocaleString()} XOF
                                </Text>
                              </View>
                              {isOwnStore ? (
                                <TouchableOpacity
                                  style={[
                                    styles.addBtn,
                                    {
                                      backgroundColor: '#241D0F',
                                      borderWidth: 1.2,
                                      borderColor: 'rgba(250, 204, 21, 0.65)',
                                      borderTopColor: 'rgba(254, 249, 195, 0.72)',
                                      borderBottomWidth: 2,
                                      borderBottomColor: '#A16207',
                                      shadowColor: '#EAB308',
                                      elevation: 5,
                                    },
                                  ]}
                                  onPress={() => navigation.navigate('MerchantPortal')}
                                >
                                  <Ionicons name="settings-outline" size={14} color="#FACC15" />
                                  <Text style={[styles.addBtnText, { color: '#FACC15' }]}>Gerenciar</Text>
                                </TouchableOpacity>
                              ) : (
                                <TouchableOpacity
                                  style={styles.addBtn}
                                  activeOpacity={0.85}
                                  onPress={() => quickAddProduct(prod, activeStore)}
                                >
                                  <Ionicons name="add" size={17} color="#05221B" />
                                  <Text style={styles.addBtnText}>Adicionar</Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      ) : mainTab === 'EXPLORE' ? (
        /* ==================== 2. EXPLORAR RESTAURANTES & LOJAS ==================== */
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadStores(); }} />}
        >
          {/* PAINEL RESUMO EM VIDRO CLARO (ESTILO HOME BANCO DO BRASIL) */}
          <View style={styles.bbSummaryCard}>
            <View style={{ flex: 1 }}>
              <View style={styles.bbBadgeRow}>
                <View style={styles.bbGoldPill}>
                  <Text style={styles.bbGoldPillText}>NÔ BAI SHOP & FOOD</Text>
                </View>
                <Text style={styles.bbSubTag}>Entrega Moto com PIN</Text>
              </View>
              <Text style={styles.bbHeroTitle}>Restaurantes & Lojas em Bissau</Text>
              <Text style={styles.bbHeroSubtitle}>
                Peça refeições, farmácia, eletrônicos e mercado com pagamento seguro e rastreamento ao vivo.
              </Text>
            </View>

            <View style={styles.bbQuickMetrics}>
              <TouchableOpacity
                style={styles.bbMetricBox}
                onPress={() => setMainTab('FAVORITES')}
              >
                <Ionicons name="heart" size={18} color="#E11D48" />
                <Text style={styles.bbMetricVal}>{favoriteStores.length + favoriteProducts.length}</Text>
                <Text style={styles.bbMetricLbl}>Favoritos</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.bbMetricBox}
                onPress={() => setMainTab('ORDERS')}
              >
                <Ionicons name="receipt" size={18} color="#34D399" />
                <Text style={styles.bbMetricVal}>{myOrders.length}</Text>
                <Text style={styles.bbMetricLbl}>Pedidos</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* BARRA DE BUSCA MODERNA */}
          <View style={styles.searchBox}>
            <Ionicons name="search" size={19} color="#34D399" />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar lojas, pratos ou produtos..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={19} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          {/* CARROSSEL / GRADE DE DEPARTAMENTOS */}
          {promoDeals.length > 0 && (
            <View style={{ marginBottom: 18 }}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>Ofertas & Promoções do Dia</Text>
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#EA580C' }}>ATÉ -50%</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {promoDeals.map(({ product, store, discountPct }) => (
                  <TouchableOpacity
                    key={`${store.id}-${product.id}`}
                    style={{
                      width: 184,
                      backgroundColor: '#111A2E',
                      borderRadius: 18,
                      padding: 11,
                      borderWidth: 1.2,
                      borderColor: 'rgba(234, 88, 12, 0.45)',
                      borderTopColor: 'rgba(254, 215, 170, 0.52)',
                      borderBottomWidth: 2.5,
                      borderBottomColor: 'rgba(124, 45, 18, 0.85)',
                      shadowColor: '#000000',
                      shadowOffset: { width: 0, height: 6 },
                      shadowOpacity: 0.5,
                      shadowRadius: 12,
                      elevation: 7,
                    }}
                    onPress={() => openStore(store)}
                  >
                    <View style={{ position: 'relative', marginBottom: 8 }}>
                      {product.imageUrl ? (
                        <Image
                          source={{ uri: product.imageUrl }}
                          style={{ width: '100%', height: 86, borderRadius: 10 }}
                          resizeMode="cover"
                        />
                      ) : (
                        <View
                          style={{
                            width: '100%',
                            height: 86,
                            borderRadius: 10,
                            backgroundColor: '#162238',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Illustration3D
                            type={DEPARTMENTS.find((d) => d.id === store.vertical)?.icon3d || 'food'}
                            size={38}
                          />
                        </View>
                      )}
                      <View
                        style={{
                          position: 'absolute',
                          top: 6,
                          left: 6,
                          backgroundColor: '#EA580C',
                          borderWidth: 1,
                          borderColor: 'rgba(254, 215, 170, 0.65)',
                          paddingHorizontal: 7,
                          paddingVertical: 2.5,
                          borderRadius: 7,
                          shadowColor: '#EA580C',
                          shadowOffset: { width: 0, height: 2 },
                          shadowOpacity: 0.48,
                          shadowRadius: 5,
                          elevation: 4,
                        }}
                      >
                        <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '900' }}>
                          -{discountPct}%
                        </Text>
                      </View>
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#F8FAFC' }} numberOfLines={1}>
                      {product.name}
                    </Text>
                    <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 1 }} numberOfLines={1}>
                      {store.name}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                      <View>
                        <Text style={{ fontSize: 10.5, color: '#94A3B8', textDecorationLine: 'line-through' }}>
                          {Number(product.priceXof).toLocaleString()} XOF
                        </Text>
                        <Text style={{ fontSize: 13, fontWeight: '900', color: '#34D399' }}>
                          {Number(product.promoPriceXof).toLocaleString()} XOF
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 9,
                          backgroundColor: '#0E2421',
                          borderWidth: 1,
                          borderColor: 'rgba(0, 168, 126, 0.45)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        onPress={() => quickAddProduct(product, store)}
                      >
                        <Ionicons name="add" size={18} color="#34D399" />
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Categorias & Departamentos</Text>
            {selectedDept !== 'ALL' && (
              <TouchableOpacity onPress={() => setSelectedDept('ALL')}>
                <Text style={styles.clearFilterLink}>Ver todos</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.deptGrid}>
            {DEPARTMENTS.map((dept) => {
              const active = selectedDept === dept.id;
              const count = deptCounts[dept.id] || 0;
              return (
                <TouchableOpacity
                  key={dept.id}
                  style={[
                    styles.deptCard,
                    active && {
                      backgroundColor: '#0E2421',
                      borderColor: '#00E0A4',
                      borderWidth: 2,
                    },
                  ]}
                  onPress={() => setSelectedDept(active ? 'ALL' : dept.id)}
                >
                  <View style={styles.deptCardTop}>
                    <View style={[styles.deptIconCircle, { backgroundColor: dept.bg }]}>
                      <Illustration3D type={dept.icon3d} size={32} />
                    </View>
                    <View style={[styles.deptCountBadge, { backgroundColor: dept.bg }]}>
                      <Text style={[styles.deptCountText, { color: dept.accent }]}>
                        {count}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.deptLabel}>{dept.label}</Text>
                  <Text style={styles.deptSubtitle} numberOfLines={2}>
                    {dept.subtitle}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* FILTROS EM PÍLULA MODERNA */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginBottom: 14 }}
            contentContainerStyle={{ gap: 8 }}
          >
            {[
              { id: 'ALL', label: 'Todos', icon: 'apps-outline' },
              { id: 'FEATURED', label: 'Destaques', icon: 'star' },
              { id: 'FAST', label: 'Entrega Rápida', icon: 'flash' },
              { id: 'FAVORITES', label: `Favoritos (${favoriteStores.length})`, icon: 'heart' },
            ].map((f) => {
              const active = quickFilter === f.id;
              return (
                <TouchableOpacity
                  key={f.id}
                  style={[styles.pillFilter, active && styles.pillFilterActive]}
                  onPress={() => setQuickFilter(f.id as any)}
                >
                  <Ionicons
                    name={f.icon as any}
                    size={14}
                    color={active ? '#00E0A4' : '#34D399'}
                  />
                  <Text style={[styles.pillFilterText, active && { color: '#FFFFFF' }]}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity style={styles.pillFilter} onPress={() => setTermsModalOpen(true)}>
              <Ionicons name="shield-checkmark-outline" size={14} color="#34D399" />
              <Text style={styles.pillFilterText}>Garantia Nô Bai</Text>
            </TouchableOpacity>
          </ScrollView>

          {/* ATALHO RÁPIDO PARA FAVORITOS SE HOUVER */}
          {favoriteStores.length > 0 && quickFilter !== 'FAVORITES' && (
            <View style={{ marginBottom: 18 }}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>Seus Favoritos ❤️</Text>
                <TouchableOpacity onPress={() => setMainTab('FAVORITES')}>
                  <Text style={styles.clearFilterLink}>Abrir tudo</Text>
                </TouchableOpacity>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {favoriteStores.map((fav) => {
                  const deptInfo = DEPARTMENTS.find((d) => d.id === fav.vertical) || DEPARTMENTS[0];
                  return (
                    <TouchableOpacity
                      key={fav.id}
                      style={styles.favMiniCard}
                      onPress={() => openStore(fav)}
                    >
                      {fav.logoUrl ? (
                        <Image source={{ uri: fav.logoUrl }} style={styles.favMiniLogo} />
                      ) : (
                        <View style={[styles.favMiniLogoBox, { backgroundColor: deptInfo.bg }]}>
                          <Illustration3D type={deptInfo.icon3d} size={28} />
                        </View>
                      )}
                      <Text style={styles.favMiniName} numberOfLines={1}>
                        {fav.name}
                      </Text>
                      <Text style={styles.favMiniMeta}>
                        ★ {Number(fav.ratingAvg || 5).toFixed(1)} • {fav.prepTimeMinutes || 25}m
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* LISTA DE RESTAURANTES E LOJAS */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>
              {selectedDept === 'ALL'
                ? `Estabelecimentos Disponíveis (${displayStores.length})`
                : `${DEPARTMENTS.find((d) => d.id === selectedDept)?.label} (${displayStores.length})`}
            </Text>
          </View>

          {loadingStores ? (
            <ActivityIndicator size="large" color="#00E0A4" style={{ marginVertical: 30 }} />
          ) : displayStores.length === 0 ? (
            <View style={styles.emptyBox}>
              <Illustration3D type="store" size={50} />
              <Text style={styles.emptyTitle}>Nenhuma loja encontrada neste filtro</Text>
              <Text style={styles.emptySub}>
                Altere o departamento acima ou cadastre sua própria loja em Bissau para vender pelo app!
              </Text>
              <TouchableOpacity
                style={styles.primaryCtaBtn}
                onPress={() => navigation.navigate('MerchantPortal')}
              >
                <Text style={styles.primaryCtaBtnText}>Cadastrar Minha Loja Agora</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.storesGrid}>
              {displayStores.map((st: any) => {
                const deptInfo = DEPARTMENTS.find((d) => d.id === st.vertical) || DEPARTMENTS[0];
                const fav = isStoreFavorite(st.id);
                const openMeta = getStoreOpenStatusMeta(st);
                const isOpenNow = isStoreEffectivelyOpen(st);
                const bannerUri = st.bannerUrl || st.coverUrl;
                const hasBanner = Boolean(bannerUri && !brokenBannerIds[String(st.id)]);
                return (
                  <TouchableOpacity
                    key={st.id}
                    style={[styles.storeCard, !isOpenNow && { opacity: 0.88 }]}
                    onPress={() => openStore(st)}
                  >
                    {hasBanner && (
                      <Image
                        source={{ uri: bannerUri }}
                        style={{ width: '100%', height: 96, borderRadius: 14, marginBottom: 11, backgroundColor: '#0C1628' }}
                        resizeMode="cover"
                        onError={() =>
                          setBrokenBannerIds((prev) => ({ ...prev, [String(st.id)]: true }))
                        }
                      />
                    )}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      {st.logoUrl ? (
                        <Image source={{ uri: st.logoUrl }} style={styles.storeLogo} />
                      ) : (
                        <View style={[styles.storeLogoBox, { backgroundColor: deptInfo.bg }]}>
                          <Illustration3D type={deptInfo.icon3d} size={34} />
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <Text style={styles.storeName}>{st.name}</Text>
                          <View style={[styles.deptTag, { backgroundColor: deptInfo.bg }]}>
                            <Text style={[styles.deptTagText, { color: deptInfo.accent }]}>
                              {deptInfo.label}
                            </Text>
                          </View>
                          <View style={[styles.deptTag, { backgroundColor: openMeta.bg }]}>
                            <Text style={[styles.deptTagText, { color: openMeta.fg }]}>
                              {openMeta.shortLabel}
                            </Text>
                          </View>
                          {Number(st.freeDeliveryMinXof || 0) > 0 && (
                            <View style={[styles.deptTag, { backgroundColor: '#241D0F' }]}>
                              <Text style={[styles.deptTagText, { color: '#FACC15' }]}>
                                Frete grátis +{Number(st.freeDeliveryMinXof).toLocaleString()} XOF
                              </Text>
                            </View>
                          )}
                          {st.isApproved === false && (
                            <View style={styles.pendingTag}>
                              <Text style={styles.pendingTagText}>Sua Loja (Em Aprovação)</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.storeDesc} numberOfLines={1}>
                          {st.description || st.address || 'Bissau • Entrega Rápida'}
                        </Text>
                        <View style={styles.storeStatsRow}>
                          <Text style={styles.storeStatGold}>★ {Number(st.ratingAvg || 5).toFixed(1)}</Text>
                          <Text style={styles.storeStat}>• {st.prepTimeMinutes || 25} min</Text>
                          <Text style={styles.storeStat}>
                            • Mín. {Number(st.minOrderXof || 0).toLocaleString()} XOF
                          </Text>
                          {st.closedBySchedule && st.nextOpenLabel ? (
                            <Text style={[styles.storeStat, { color: '#FCD34D', fontWeight: '700' }]}>
                              • {st.nextOpenLabel}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      <TouchableOpacity
                        style={styles.storeHeartBtn}
                        onPress={() => toggleFavoriteStore(st)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons
                          name={fav ? 'heart' : 'heart-outline'}
                          size={20}
                          color={fav ? '#FB7185' : '#94A3B8'}
                        />
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : mainTab === 'FAVORITES' ? (
        /* ==================== 3. ABA FAVORITOS (LOJAS + PRODUTOS) ==================== */
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 }]}>
          <View style={styles.glassCard}>
            <Text style={styles.sectionTitle}>Meus Favoritos Salvos ❤️</Text>
            <Text style={styles.headerSub}>
              Acesse seus restaurantes, lojas e itens preferidos com apenas um toque.
            </Text>
          </View>

          <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>
            Lojas & Restaurantes Favoritos ({favoriteStores.length})
          </Text>
          {favoriteStores.length === 0 ? (
            <View style={[styles.emptyBox, { marginBottom: 18 }]}>
              <Ionicons name="heart-outline" size={34} color="#34D399" />
              <Text style={styles.emptyTitle}>Nenhuma loja favoritada ainda</Text>
              <Text style={styles.emptySub}>
                Toque no ícone de coração em qualquer restaurante ou loja para salvar aqui.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10, marginBottom: 20 }}>
              {favoriteStores.map((st) => {
                const deptInfo = DEPARTMENTS.find((d) => d.id === st.vertical) || DEPARTMENTS[0];
                return (
                  <TouchableOpacity key={st.id} style={styles.storeCard} onPress={() => openStore(st)}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <View style={[styles.storeLogoBox, { backgroundColor: deptInfo.bg }]}>
                        <Illustration3D type={deptInfo.icon3d} size={32} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.storeName}>{st.name}</Text>
                        <Text style={styles.storeDesc} numberOfLines={1}>
                          {st.description || st.address || deptInfo.label}
                        </Text>
                      </View>
                      <TouchableOpacity onPress={() => toggleFavoriteStore(st)}>
                        <Ionicons name="heart" size={22} color="#E11D48" />
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>
            Produtos Favoritos ({favoriteProducts.length})
          </Text>
          {favoriteProducts.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="bookmark-outline" size={34} color="#34D399" />
              <Text style={styles.emptyTitle}>Nenhum produto favoritado ainda</Text>
              <Text style={styles.emptySub}>
                Salve pratos, remédios ou itens favoritos para adicioná-los direto à sacola.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {favoriteProducts.map((entry) => {
                const { product, store } = entry;
                const price = Number(product.promoPriceXof || product.priceXof || 0);
                return (
                  <View key={product.id} style={styles.productCard}>
                    {product.imageUrl ? (
                      <Image source={{ uri: product.imageUrl }} style={styles.productImg} />
                    ) : (
                      <View style={styles.productImgPlaceholder}>
                        <Illustration3D
                          type={DEPARTMENTS.find((d) => d.id === store.vertical)?.icon3d || 'store'}
                          size={30}
                        />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.productTitle}>{product.name}</Text>
                      <Text style={styles.variantHint}>{store.name}</Text>
                      <View style={styles.productPriceRow}>
                        <Text style={styles.productPrice}>{price.toLocaleString()} XOF</Text>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity
                            style={styles.removeSmallBtn}
                            onPress={() => toggleFavoriteProduct(product, store)}
                          >
                            <Ionicons name="trash-outline" size={16} color="#DC2626" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.addBtn}
                            onPress={() => quickAddProduct(product, store)}
                          >
                            <Ionicons name="cart" size={15} color="#05221B" />
                            <Text style={styles.addBtnText}>Adicionar</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : mainTab === 'CART' ? (
        /* ==================== 4. SACOLA & CHECKOUT INTEGRADO ==================== */
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.scrollContent, { paddingBottom: 120 }]}>
          {cart.length === 0 ? (
            <View style={styles.emptyBox}>
              <Illustration3D type="store" size={54} />
              <Text style={styles.emptyTitle}>Sua sacola está vazia</Text>
              <Text style={styles.emptySub}>
                Explore restaurantes, farmácias e lojas em Bissau para adicionar itens ao seu carrinho.
              </Text>
              <TouchableOpacity
                style={styles.primaryCtaBtn}
                onPress={() => setMainTab('EXPLORE')}
              >
                <Text style={styles.primaryCtaBtnText}>Explorar Lojas Agora</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.glassCard}>
              <View style={styles.modalHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>Sacola • {cartStore?.name}</Text>
                  <Text style={styles.headerSub}>
                    {cartTotalCount} {cartTotalCount === 1 ? 'item selecionado' : 'itens selecionados'}
                  </Text>
                </View>
                <TouchableOpacity style={styles.clearCartPill} onPress={clearCart}>
                  <Ionicons name="trash-outline" size={14} color="#DC2626" />
                  <Text style={styles.clearCartPillText}>Limpar</Text>
                </TouchableOpacity>
              </View>

              {checkoutError && (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={18} color="#F87171" />
                  <Text style={styles.errorBannerText}>{checkoutError}</Text>
                </View>
              )}

              {/* LISTA DE ITENS COM CONTROLE DE QUANTIDADE - / + */}
              {cart.map((item, idx) => {
                const unitPrice = Number(item.product.promoPriceXof || item.product.priceXof || 0);
                return (
                  <View key={idx} style={styles.cartItemRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cartItemTitle}>{item.product.name}</Text>
                      {!!item.selectedOptions && (
                        <Text style={styles.cartItemSub}>{item.selectedOptions}</Text>
                      )}
                      {!!item.notes && (
                        <Text style={styles.cartItemSub}>Obs: {item.notes}</Text>
                      )}
                      <Text style={styles.cartItemPrice}>
                        {(unitPrice * item.quantity).toLocaleString()} XOF
                      </Text>
                    </View>

                    <View style={styles.stepperBox}>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => updateCartItemQty(idx, -1)}
                      >
                        <Ionicons
                          name={item.quantity === 1 ? 'trash-outline' : 'remove'}
                          size={15}
                          color={item.quantity === 1 ? '#F87171' : '#34D399'}
                        />
                      </TouchableOpacity>
                      <Text style={styles.stepperQty}>{item.quantity}</Text>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => updateCartItemQty(idx, 1)}
                      >
                        <Ionicons name="add" size={15} color="#34D399" />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              <TouchableOpacity
                style={styles.addMoreLink}
                onPress={() => {
                  if (cartStore) openStore(cartStore);
                  setMainTab('EXPLORE');
                }}
              >
                <Ionicons name="add-circle-outline" size={18} color="#34D399" />
                <Text style={styles.addMoreLinkText}>Adicionar mais itens desta loja</Text>
              </TouchableOpacity>

              <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Local de Entrega (GPS, Bairro ou Referéncia):</Text>

              <View
                style={{
                  backgroundColor: '#162238',
                  borderRadius: 14,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  marginBottom: 10,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons
                        name={selectedArea.source === 'GPS' ? 'navigate-circle' : 'location'}
                        size={17}
                        color={selectedArea.source === 'GPS' ? '#4ADE80' : '#34D399'}
                      />
                      <Text style={{ fontSize: 14, fontWeight: '800', color: '#F8FAFC', flex: 1 }} numberOfLines={1}>
                        {selectedArea.name}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 11.5, color: '#94A3B8', marginTop: 2 }}>
                      {selectedArea.subtitle || 'Coordenada calibrada em Bissau'}
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={{
                      backgroundColor: '#0E2421',
                      borderWidth: 1,
                      borderColor: 'rgba(0, 168, 126, 0.45)',
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                    }}
                    onPress={() => setAddressModalOpen(true)}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#34D399' }}>Alterar</Text>
                  </TouchableOpacity>
                </View>

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <TouchableOpacity
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      backgroundColor: '#0E2421',
                      borderRadius: 10,
                      paddingVertical: 8,
                    }}
                    disabled={locatingGps}
                    onPress={handleUseCurrentGps}
                  >
                    <Ionicons name="locate" size={15} color="#34D399" />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#6EE7B7' }}>
                      {locatingGps ? 'Localizando...' : 'Usar GPS Atual'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={{
                      flex: 1.2,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      backgroundColor: '#162238',
                      borderWidth: 1,
                      borderColor: 'rgba(148, 163, 184, 0.28)',
                      borderRadius: 10,
                      paddingVertical: 8,
                    }}
                    onPress={() => setAddressModalOpen(true)}
                  >
                    <Ionicons name="search" size={15} color="#F8FAFC" />
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#F8FAFC' }}>
                      Buscar Bairro / Local
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {savedAddresses.length > 0 && (
                <View style={{ marginBottom: 10 }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#94A3B8', marginBottom: 6 }}>
                    Endereços Salvos (1 toque):
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {savedAddresses.map((sv) => (
                      <TouchableOpacity
                        key={sv.id}
                        style={[
                          styles.chipBtn,
                          selectedArea.name === sv.areaName && addressDetail === sv.detail && styles.chipBtnActive,
                        ]}
                        onPress={() => {
                          setSelectedArea({
                            name: sv.areaName,
                            subtitle: sv.subtitle,
                            lat: sv.lat,
                            lng: sv.lng,
                            source: 'SAVED',
                          });
                          setAddressDetail(sv.detail);
                        }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            selectedArea.name === sv.areaName && addressDetail === sv.detail && styles.chipTextActive,
                          ]}
                        >
                          {sv.label}: {sv.areaName}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              <Text style={styles.fieldLabel}>Ponto de Referéncia / Casa / Portão *</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: Portão azul em frente á padaria, 2__BA__ andar"
                placeholderTextColor="#94A3B8"
                value={addressDetail}
                onChangeText={setAddressDetail}
              />

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
                {['Casa', 'Trabalho', 'Outro'].map((lbl) => (
                  <TouchableOpacity
                    key={lbl}
                    style={[
                      styles.chipBtn,
                      { paddingVertical: 5, paddingHorizontal: 10 },
                      saveLabelInput === lbl && styles.chipBtnActive,
                    ]}
                    onPress={() => setSaveLabelInput(lbl)}
                  >
                    <Text style={[styles.chipText, { fontSize: 11.5 }, saveLabelInput === lbl && styles.chipTextActive]}>
                      {lbl}
                    </Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  style={{
                    marginLeft: 'auto',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingVertical: 5,
                    paddingHorizontal: 10,
                    borderRadius: 8,
                    backgroundColor: '#0E2421',
                  }}
                  onPress={handleSaveCurrentAddress}
                >
                  <Ionicons name="bookmark-outline" size={14} color="#34D399" />
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#34D399' }}>Salvar Local</Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.fieldLabel, { marginTop: 10 }]}>Telefone para Notificações SMS:</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: 955123456"
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                value={customerPhone}
                onChangeText={setCustomerPhone}
              />

              <Text style={[styles.fieldLabel, { marginTop: 10 }]}>Cupom Promocional (opcional):</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder="Ex: NOBAI10"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="characters"
                  value={couponCode}
                  onChangeText={setCouponCode}
                />
                <TouchableOpacity style={styles.applyCouponBtn} onPress={refreshQuote}>
                  <Text style={styles.applyCouponBtnText}>Aplicar</Text>
                </TouchableOpacity>
              </View>

              {cartStore?.vertical === 'GROCERY' && (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.fieldLabel}>Se faltar algum item no mercado:</Text>
                  {GROCERY_SUB_RULES.map((rule) => (
                    <TouchableOpacity
                      key={rule}
                      style={styles.radioRow}
                      onPress={() => setGrocerySubRule(rule)}
                    >
                      <Ionicons
                        name={grocerySubRule === rule ? 'radio-button-on' : 'radio-button-off'}
                        size={18}
                        color="#00E0A4"
                      />
                      <Text style={styles.radioLabel}>{rule}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {(() => {
                const freeMin = Number(quoteData?.freeDeliveryMinXof || cartStore?.freeDeliveryMinXof || 0);
                const minOrd = Number(cartStore?.minOrderXof || 0);
                const missingMin = Math.max(0, minOrd - cartSubtotal);
                const missingFree = Math.max(0, freeMin - cartSubtotal);
                return (
                  <View style={{ marginTop: 12, gap: 8 }}>
                    {missingMin > 0 && (
                      <View style={styles.errorBanner}>
                        <Ionicons name="information-circle" size={18} color="#F87171" />
                        <Text style={styles.errorBannerText}>
                          Pedido mínimo da loja: {minOrd.toLocaleString()} XOF (faltam {missingMin.toLocaleString()} XOF).
                        </Text>
                      </View>
                    )}
                    {freeMin > 0 && (
                      <View
                        style={[
                          styles.noticeBar,
                          {
                            borderRadius: 12,
                            backgroundColor: missingFree === 0 ? '#0E2421' : '#0C1A28',
                            borderWidth: 1,
                            borderColor: missingFree === 0 ? 'rgba(0, 224, 164, 0.45)' : 'rgba(56, 189, 248, 0.4)',
                          },
                        ]}
                      >
                        <Ionicons
                          name={missingFree === 0 ? 'checkmark-circle' : 'bicycle'}
                          size={18}
                          color={missingFree === 0 ? '#34D399' : '#38BDF8'}
                        />
                        <Text style={[styles.noticeText, { marginLeft: 8, fontSize: 12.5 }]}>
                          {missingFree === 0
                            ? 'Parabéns! Vocé ganhou Entrega Grátis neste pedido.'
                            : `Adicione mais ${missingFree.toLocaleString()} XOF para ganhar Entrega Grátis!`}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              })()}

              <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Forma de Pagamento:</Text>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {[
                  { id: 'CASH', label: 'Dinheiro na Entrega' },
                  { id: 'ORANGE_MONEY', label: 'Orange Money' },
                  { id: 'MTN_MOMO', label: 'MTN MoMo' },
                ].map((pm) => {
                  const active = paymentMethod === pm.id;
                  return (
                    <TouchableOpacity
                      key={pm.id}
                      style={[styles.variantChip, active && styles.variantChipActive]}
                      onPress={() => setPaymentMethod(pm.id as any)}
                    >
                      <Text style={[styles.variantChipText, active && { color: '#FFFFFF' }]}>
                        {pm.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {paymentMethod === 'CASH' && (
                <View style={{ marginTop: 10 }}>
                  <Text style={styles.fieldLabel}>Precisa de troco para quanto? (opcional)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    placeholder="Ex: 10000 (ou deixe vazio se não precisar)"
                    placeholderTextColor="#94A3B8"
                    value={cashChangeFor}
                    onChangeText={setCashChangeFor}
                  />
                </View>
              )}

              {/* RESUMO DE VALORES */}
              <View style={styles.summaryBox}>
                {!!quoteData?.etaMinutes && (
                  <View style={styles.summaryLine}>
                    <Text style={styles.summaryLabel}>Previsão de Entrega</Text>
                    <Text style={styles.summaryVal}>
                      ~{quoteData.etaMinutes} min {quoteData?.distanceKm ? `(${Number(quoteData.distanceKm).toFixed(1)} km)` : ''}
                    </Text>
                  </View>
                )}
                <View style={styles.summaryLine}>
                  <Text style={styles.summaryLabel}>Subtotal Produtos</Text>
                  <Text style={styles.summaryVal}>
                    {Number(quoteData?.subtotalXof ?? cartSubtotal).toLocaleString()} XOF
                  </Text>
                </View>
                <View style={styles.summaryLine}>
                  <Text style={styles.summaryLabel}>Entrega Moto Dedicada</Text>
                  <Text style={styles.summaryVal}>
                    {quoting
                      ? 'Calculando...'
                      : Number(quoteData?.deliveryFeeXof ?? 500) === 0
                      ? 'GRÁTIS'
                      : `${Number(quoteData?.deliveryFeeXof ?? 500).toLocaleString()} XOF`}
                  </Text>
                </View>
                {Number(quoteData?.discountXof || 0) > 0 && (
                  <View style={styles.summaryLine}>
                    <Text style={[styles.summaryLabel, { color: '#34D399' }]}>Desconto Cupom</Text>
                    <Text style={[styles.summaryVal, { color: '#34D399' }]}>
                      -{Number(quoteData.discountXof).toLocaleString()} XOF
                    </Text>
                  </View>
                )}
                <View style={[styles.summaryLine, { borderTopWidth: 1, borderColor: '#CBD5E1', paddingTop: 10, marginTop: 6 }]}>
                  <Text style={styles.summaryTotalLabel}>Total a Pagar</Text>
                  <Text style={styles.summaryTotalVal}>
                    {Number(quoteData?.totalXof ?? cartSubtotal + 500).toLocaleString()} XOF
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.termsCheckRow}
                onPress={() => setTermsAccepted(!termsAccepted)}
              >
                <Ionicons
                  name={termsAccepted ? 'checkbox' : 'square-outline'}
                  size={20}
                  color="#00E0A4"
                />
                <Text style={styles.termsCheckText}>
                  Concordo com os{' '}
                  <Text
                    style={{ textDecorationLine: 'underline', fontWeight: '700', color: '#34D399' }}
                    onPress={() => setTermsModalOpen(true)}
                  >
                    Termos de Compra, Privacidade e Intermediação Nô Bai 245
                  </Text>
                  .
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.primaryCtaBtn, { marginTop: 16 }, submittingOrder && { opacity: 0.6 }]}
                disabled={submittingOrder}
                onPress={handlePlaceOrder}
              >
                <Text style={styles.primaryCtaBtnText}>
                  {submittingOrder ? 'Enviando Pedido...' : 'Confirmar e Enviar Pedido'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      ) : (
        /* ==================== 5. MEUS PEDIDOS & HISTÓRICO DE COMPRAS ==================== */
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 }]}
          refreshControl={<RefreshControl refreshing={loadingOrders} onRefresh={loadMyOrders} />}
        >
          {/* SUB-ABAS: EM ANDAMENTO VS HISTÓRICO */}
          <View style={styles.segmentedBar}>
            <TouchableOpacity
              style={[styles.segmentedBtn, ordersFilter === 'ACTIVE' && styles.segmentedBtnActive]}
              onPress={() => setOrdersFilter('ACTIVE')}
            >
              <Text style={[styles.segmentedText, ordersFilter === 'ACTIVE' && styles.segmentedTextActive]}>
                Em Andamento ({activeOrders.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.segmentedBtn, ordersFilter === 'HISTORY' && styles.segmentedBtnActive]}
              onPress={() => setOrdersFilter('HISTORY')}
            >
              <Text style={[styles.segmentedText, ordersFilter === 'HISTORY' && styles.segmentedTextActive]}>
                Histórico ({historyOrders.length})
              </Text>
            </TouchableOpacity>
          </View>

          {displayedOrders.length === 0 ? (
            <View style={styles.emptyBox}>
              <Illustration3D type="moto" size={50} />
              <Text style={styles.emptyTitle}>
                {ordersFilter === 'ACTIVE'
                  ? 'Nenhum pedido em andamento agora'
                  : 'Seu histórico de compras aparecerá aqui'}
              </Text>
              <Text style={styles.emptySub}>
                Explore restaurantes, farmácias e lojas em Bissau e acompanhe cada etapa em tempo real.
              </Text>
            </View>
          ) : (
            displayedOrders.map((ord: any) => {
              const stepIdx = STATUS_STEPS.findIndex((s) => s.key === ord.status);
              const isDelivered = ord.status === 'DELIVERED';
              const isCancelled = String(ord.status || '').startsWith('CANCELLED');
              const statusMeta = CUSTOMER_ORDER_STATUS_META[ord.status] || {
                label: ord.status,
                bg: '#0E2421',
                fg: '#34D399',
              };
              const canCustomerCancel = ['PENDING_PAYMENT', 'AWAITING_STORE'].includes(ord.status);

              return (
                <View key={ord.id} style={styles.orderCard}>
                  <View style={styles.orderHeader}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.orderCode}>Pedido #{ord.orderCode}</Text>
                      <Text style={styles.orderStoreName}>{ord.store?.name || 'Loja Parceira'}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: statusMeta.fg }]}>
                        {statusMeta.label}
                      </Text>
                    </View>
                  </View>

                  <View style={{ backgroundColor: '#0C1424', borderRadius: 10, padding: 10, marginBottom: 10, gap: 4 }}>
                    {(ord.items || []).map((it: any, idx: number) => (
                      <Text key={idx} style={{ fontSize: 12.5, color: '#F8FAFC', fontWeight: '600' }}>
                        {it.quantity}x {it.productName} {it.notes ? `(${it.notes})` : ''}
                      </Text>
                    ))}
                    {!!ord.deliveryAddress && (
                      <Text style={{ fontSize: 12, color: '#94A3B8', marginTop: 4 }}>
                        Entrega: {ord.deliveryAddress}
                      </Text>
                    )}
                    <Text style={{ fontSize: 12, color: '#94A3B8' }}>
                      Pagamento: {ord.paymentMethod === 'CASH' ? 'Dinheiro na entrega' : ord.paymentMethod === 'ORANGE_MONEY' ? 'Orange Money' : 'MTN MoMo'}
                    </Text>
                  </View>

                  {!isCancelled && (
                    <View style={styles.timelineBox}>
                      {STATUS_STEPS.map((st, idx) => {
                        const done = isDelivered || (stepIdx >= 0 && idx <= stepIdx);
                        return (
                          <View key={st.key} style={styles.timelineRow}>
                            <View
                              style={[
                                styles.timelineDot,
                                done ? styles.timelineDotDone : styles.timelineDotPending,
                              ]}
                            />
                            <Text
                              style={[
                                styles.timelineLabel,
                                done && { color: '#F8FAFC', fontWeight: '700' },
                              ]}
                            >
                              {st.label}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {!isDelivered && !isCancelled && ord.deliveryPin && (
                    <View style={styles.pinBox}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.pinTitle}>PIN de Entrega Segura</Text>
                        <Text style={styles.pinSub}>
                          Informe este código de 4 dígitos somente ao receber o pedido:
                        </Text>
                      </View>
                      <Text style={styles.pinValue}>{ord.deliveryPin}</Text>
                    </View>
                  )}

                  <View style={styles.orderFooter}>
                    <Text style={styles.orderTotal}>
                      Total: {Number(ord.totalXof || 0).toLocaleString()} XOF
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      <TouchableOpacity
                        style={styles.chatOrderBtn}
                        onPress={() => openOrderChat(ord)}
                      >
                        <Ionicons name="chatbubbles-outline" size={15} color="#34D399" />
                        <Text style={styles.chatOrderBtnText}>Chat & SMS</Text>
                      </TouchableOpacity>

                      {canCustomerCancel && (
                        <TouchableOpacity
                          style={[styles.clearCartPill, { paddingVertical: 8, paddingHorizontal: 12 }]}
                          disabled={cancellingOrderId === ord.id}
                          onPress={() => handleCancelOrder(ord)}
                        >
                          <Ionicons name="close-circle-outline" size={15} color="#DC2626" />
                          <Text style={styles.clearCartPillText}>
                            {cancellingOrderId === ord.id ? 'Cancelando...' : 'Cancelar Pedido'}
                          </Text>
                        </TouchableOpacity>
                      )}

                      {!isDelivered && !isCancelled && (
                        <TouchableOpacity
                          style={styles.confirmDeliveryBtn}
                          disabled={completingOrderId === ord.id}
                          onPress={() => handleConfirmDelivery(ord)}
                        >
                          <Ionicons name="checkmark-circle" size={15} color="#FFFFFF" />
                          <Text style={styles.confirmDeliveryBtnText}>
                            {completingOrderId === ord.id ? 'Finalizando...' : 'Confirmar Recebimento'}
                          </Text>
                        </TouchableOpacity>
                      )}

                      {(isDelivered || isCancelled) && (
                        <TouchableOpacity
                          style={styles.reorderBtn}
                          disabled={reorderingId === ord.id}
                          onPress={() => handleReorder(ord)}
                        >
                          <Ionicons name="refresh" size={15} color="#0B1220" />
                          <Text style={styles.reorderBtnText}>
                            {reorderingId === ord.id ? 'Carregando...' : 'Pedir Novamente'}
                          </Text>
                        </TouchableOpacity>
                      )}

                      {isDelivered && !ord.customerRating && (
                        <TouchableOpacity
                          style={styles.rateBtn}
                          onPress={() => {
                            setRatingOrder(ord);
                            setRatingStars(5);
                            setRatingComment('');
                          }}
                        >
                          <Ionicons name="star" size={15} color="#FDE68A" />
                          <Text style={styles.rateBtnText}>Avaliar</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* BARRA FLUTUANTE DA SACOLA QUANDO ESTÁ EM OUTRA ABA */}
      {cart.length > 0 && mainTab !== 'CART' && (
        <TouchableOpacity
          style={[styles.floatingCartBar, { bottom: Math.max(insets.bottom, 10) + 66 }]}
          onPress={() => {
            setActiveStore(null);
            setMainTab('CART');
          }}
        >
          <View style={styles.cartCountPill}>
            <Text style={styles.cartCountText}>{cartTotalCount}</Text>
          </View>
          <Text style={styles.floatingCartLabel} numberOfLines={1}>
            Ver Sacola • {cartStore?.name || 'Loja'}
          </Text>
          <Text style={styles.floatingCartTotal}>
            {cartSubtotal.toLocaleString()} XOF
          </Text>
        </TouchableOpacity>
      )}

      {/* BARRA DE NAVEGAÇÃO INFERIOR EM VIDRO CLARO (ESTILO BANCO DO BRASIL) */}
      <View style={[styles.bbBottomNav, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        {[
          { id: 'EXPLORE', label: 'Explorar', icon: 'storefront-outline', activeIcon: 'storefront', badge: 0 },
          { id: 'FAVORITES', label: 'Favoritos', icon: 'heart-outline', activeIcon: 'heart', badge: favoriteStores.length + favoriteProducts.length },
          { id: 'CART', label: 'Sacola', icon: 'bag-handle-outline', activeIcon: 'bag-handle', badge: cartTotalCount },
          { id: 'ORDERS', label: 'Pedidos', icon: 'receipt-outline', activeIcon: 'receipt', badge: activeOrders.length },
        ].map((tab) => {
          const active = !activeStore && mainTab === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              style={[styles.bbNavTab, active && styles.bbNavTabActive]}
              onPress={() => {
                setActiveStore(null);
                setMainTab(tab.id as any);
              }}
            >
              <View style={{ position: 'relative' }}>
                <Ionicons
                  name={(active ? tab.activeIcon : tab.icon) as any}
                  size={21}
                  color={active ? '#00E0A4' : '#94A3B8'}
                />
                {tab.badge > 0 && (
                  <View style={styles.bbNavBadge}>
                    <Text style={styles.bbNavBadgeText}>{tab.badge}</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.bbNavLabel, active && styles.bbNavLabelActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ==================== MODAL 1: VITRINE SHEIN / AMAZON / TIKTOK SHOP ==================== */}
      <SafeOverlayModal
        visible={!!selectedProduct}
        onClose={() => setSelectedProduct(null)}
        maxWidth={560}
      >
        {selectedProduct && (() => {
          const opts = parseProductOptions(selectedProduct.optionsJson);
          const sizes = Array.isArray(opts.sizes) ? opts.sizes : [];
          const colors = Array.isArray(opts.colors) ? opts.colors : [];
          const highlights: string[] = Array.isArray(opts.highlights)
            ? opts.highlights
            : typeof opts.highlights === 'string' && opts.highlights.trim()
            ? opts.highlights.split(',').map((h: string) => h.trim()).filter(Boolean)
            : [];
          const galleryList: string[] = [];
          if (selectedProduct.imageUrl) galleryList.push(selectedProduct.imageUrl);
          if (Array.isArray(opts.galleryImages)) {
            for (const g of opts.galleryImages) {
              if (g && !galleryList.includes(g)) galleryList.push(g);
            }
          }
          const safePhotoIdx = galleryList.length > 0 ? Math.min(activeProdPhotoIdx, galleryList.length - 1) : 0;
          const currentPhotoUri = galleryList[safePhotoIdx] || null;
          const basePrice = Number(selectedProduct.priceXof || 0);
          const promoPrice = selectedProduct.promoPriceXof ? Number(selectedProduct.promoPriceXof) : null;
          const hasPromo = promoPrice !== null && promoPrice > 0 && promoPrice < basePrice;
          const finalUnitPrice = hasPromo ? promoPrice! : basePrice;
          const discountPct = hasPromo ? Math.round(((basePrice - promoPrice!) / basePrice) * 100) : 0;
          const favProd = isProductFavorite(selectedProduct.id);
          const hasStockLimit = selectedProduct.stockQuantity !== null && selectedProduct.stockQuantity !== undefined;
          const isRestaurant = activeStore?.vertical === 'RESTAURANT';
          const photoAngleLabels = ['Capa', 'Detalhe', isRestaurant ? 'Porção' : 'Verso/Uso', 'Extra'];

          return (
            <ScrollView style={{ maxHeight: 650 }} showsVerticalScrollIndicator={false}>
              {/* TOPO: LOJA VERIFICADA + AVALIAÇÃO + FECHAR */}
              <View style={styles.modalHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Ionicons name="storefront" size={15} color="#34D399" />
                  <Text style={styles.prodModalStoreName} numberOfLines={1}>
                    {activeStore?.name || 'Loja Parceira Nô Bai 245'}
                  </Text>
                  <View style={styles.verifiedBadge}>
                    <Ionicons name="shield-checkmark" size={11} color="#34D399" />
                    <Text style={styles.verifiedBadgeText}>Verificada</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.modalCloseCircle}
                  onPress={() => setSelectedProduct(null)}
                >
                  <Ionicons name="close" size={20} color="#F8FAFC" />
                </TouchableOpacity>
              </View>

              {/* GALERIA PRINCIPAL MULTI-ÂNGULO */}
              <View style={styles.prodModalHeroBox}>
                {currentPhotoUri ? (
                  <>
                    <Image
                      source={{ uri: currentPhotoUri }}
                      style={styles.prodModalHeroImg}
                      resizeMode={productImgContain ? 'contain' : 'cover'}
                    />
                    <TouchableOpacity
                      style={styles.prodModalFitToggle}
                      onPress={() => setProductImgContain((prev) => !prev)}
                    >
                      <Ionicons
                        name={productImgContain ? 'scan-outline' : 'expand-outline'}
                        size={14}
                        color="#FFFFFF"
                      />
                      <Text style={styles.prodModalFitToggleText}>
                        {productImgContain ? 'Preencher Quadro' : 'Ver Foto Inteira'}
                      </Text>
                    </TouchableOpacity>
                    {galleryList.length > 1 && (
                      <>
                        <TouchableOpacity
                          style={[styles.galleryArrowBtn, { left: 10 }]}
                          onPress={() =>
                            setActiveProdPhotoIdx((prev) => (prev - 1 + galleryList.length) % galleryList.length)
                          }
                        >
                          <Ionicons name="chevron-back" size={18} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.galleryArrowBtn, { right: 10 }]}
                          onPress={() =>
                            setActiveProdPhotoIdx((prev) => (prev + 1) % galleryList.length)
                          }
                        >
                          <Ionicons name="chevron-forward" size={18} color="#FFFFFF" />
                        </TouchableOpacity>
                        <View style={styles.galleryCounterPill}>
                          <Text style={styles.galleryCounterText}>
                            {safePhotoIdx + 1}/{galleryList.length} • {photoAngleLabels[safePhotoIdx] || 'Ângulo'}
                          </Text>
                        </View>
                      </>
                    )}
                  </>
                ) : (
                  <View style={styles.prodModalHeroPlaceholder}>
                    <Illustration3D
                      type={
                        DEPARTMENTS.find((d) => d.id === activeStore?.vertical)?.icon3d || 'store'
                      }
                      size={64}
                    />
                    <Text style={styles.prodModalNoImgText}>Imagem ilustrativa da categoria</Text>
                  </View>
                )}

                {hasPromo && (
                  <View style={styles.prodModalDiscountTag}>
                    <Text style={styles.prodModalDiscountText}>-{discountPct}% OFF</Text>
                  </View>
                )}

                {activeStore && (
                  <TouchableOpacity
                    style={styles.prodModalFavBtn}
                    onPress={() => toggleFavoriteProduct(selectedProduct, activeStore)}
                  >
                    <Ionicons
                      name={favProd ? 'heart' : 'heart-outline'}
                      size={20}
                      color={favProd ? '#FB7185' : '#F8FAFC'}
                    />
                  </TouchableOpacity>
                )}
              </View>

              {/* MINIATURAS CLICÁVEIS DOS ÂNGULOS DO PRODUTO */}
              {galleryList.length > 1 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
                >
                  {galleryList.map((thumbUri, idx) => {
                    const active = idx === safePhotoIdx;
                    return (
                      <TouchableOpacity
                        key={idx + '_' + thumbUri.slice(0, 18)}
                        style={[styles.galleryThumbItem, active && styles.galleryThumbItemActive]}
                        onPress={() => setActiveProdPhotoIdx(idx)}
                      >
                        <Image source={{ uri: thumbUri }} style={styles.galleryThumbImg} />
                        <Text style={[styles.galleryThumbLabel, active && { color: '#00E0A4', fontWeight: '900' }]}>
                          {photoAngleLabels[idx] || 'Foto ' + (idx + 1)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              {/* TÍTULO + PROVA SOCIAL (ESTILO TIKTOK SHOP / AMAZON) */}
              <Text style={styles.prodModalTitle}>{selectedProduct.name}</Text>

              <View style={styles.socialProofRow}>
                <View style={styles.socialProofChip}>
                  <Ionicons name="star" size={12} color="#F59E0B" />
                  <Text style={styles.socialProofText}>
                    {Number(activeStore?.ratingAvg || 5).toFixed(1)} Loja
                  </Text>
                </View>
                <View style={styles.socialProofChip}>
                  <Ionicons name="flame" size={12} color="#EA580C" />
                  <Text style={styles.socialProofText}>
                    {Number(selectedProduct.salesCount || 0) > 0
                      ? selectedProduct.salesCount + ' vendidos'
                      : 'Destaque da vitrine'}
                  </Text>
                </View>
                <View style={[styles.socialProofChip, { backgroundColor: '#0E2421' }]}>
                  <Ionicons name="shield-checkmark" size={12} color="#34D399" />
                  <Text style={[styles.socialProofText, { color: '#6EE7B7' }]}>
                    Compra Protegida
                  </Text>
                </View>
              </View>

              {/* PREÇO E DISPONIBILIDADE */}
              <View style={styles.prodModalPriceRow}>
                <View>
                  {hasPromo && (
                    <Text style={styles.oldPrice}>{basePrice.toLocaleString()} XOF</Text>
                  )}
                  <Text style={styles.prodModalPrice}>
                    {finalUnitPrice.toLocaleString()} XOF
                    <Text style={styles.prodModalUnit}> / unidade</Text>
                  </Text>
                </View>
                <View
                  style={[
                    styles.prodSpecChip,
                    {
                      backgroundColor:
                        selectedProduct.isAvailable === false || (hasStockLimit && Number(selectedProduct.stockQuantity) <= 0)
                          ? '#FEE2E2'
                          : '#DCFCE7',
                    },
                  ]}
                >
                  <Ionicons
                    name={selectedProduct.isAvailable === false ? 'close-circle' : 'checkmark-circle'}
                    size={13}
                    color={selectedProduct.isAvailable === false ? '#F87171' : '#34D399'}
                  />
                  <Text
                    style={[
                      styles.prodSpecChipText,
                      { color: selectedProduct.isAvailable === false ? '#F87171' : '#34D399' },
                    ]}
                  >
                    {selectedProduct.isAvailable === false
                      ? 'Indisponível'
                      : hasStockLimit
                      ? selectedProduct.stockQuantity + ' em estoque'
                      : 'Pronta entrega'}
                  </Text>
                </View>
              </View>

              {/* DESTAQUES RÁPIDOS ESTILO AMAZON / SHEIN */}
              {highlights.length > 0 && (
                <View style={styles.highlightsWrap}>
                  {highlights.map((hl: string, i: number) => (
                    <View key={i + '_' + hl} style={styles.highlightBadge}>
                      <Ionicons name="checkmark-done" size={13} color="#34D399" />
                      <Text style={styles.highlightBadgeText}>{hl}</Text>
                    </View>
                  ))}
                </View>
              )}

              {/* ABAS ESTILO SHEIN / AMAZON: DESCRIÇÃO | FICHA TÉCNICA | ENTREGA & GARANTIA */}
              <View style={styles.detailTabsBar}>
                <TouchableOpacity
                  style={[styles.detailTabBtn, prodDetailTab === 'DESC' && styles.detailTabBtnActive]}
                  onPress={() => setProdDetailTab('DESC')}
                >
                  <Text style={[styles.detailTabText, prodDetailTab === 'DESC' && styles.detailTabTextActive]}>
                    Descrição
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.detailTabBtn, prodDetailTab === 'SPECS' && styles.detailTabBtnActive]}
                  onPress={() => setProdDetailTab('SPECS')}
                >
                  <Text style={[styles.detailTabText, prodDetailTab === 'SPECS' && styles.detailTabTextActive]}>
                    Ficha Técnica
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.detailTabBtn, prodDetailTab === 'DELIVERY' && styles.detailTabBtnActive]}
                  onPress={() => setProdDetailTab('DELIVERY')}
                >
                  <Text style={[styles.detailTabText, prodDetailTab === 'DELIVERY' && styles.detailTabTextActive]}>
                    Entrega & Segurança
                  </Text>
                </TouchableOpacity>
              </View>

              {prodDetailTab === 'DESC' && (
                <View style={styles.prodModalDescBox}>
                  <Text style={styles.prodModalDescText}>
                    {selectedProduct.description?.trim()
                      ? selectedProduct.description
                      : 'Item selecionado da vitrine oficial ' + (activeStore?.name || 'Nô Bai 245') + '. Toque nas miniaturas acima para conferir os diferentes ângulos antes de adicionar à sua sacola.'}
                  </Text>
                </View>
              )}

              {prodDetailTab === 'SPECS' && (
                <View style={styles.specsTableBox}>
                  {[
                    { label: 'Departamento', value: DEPARTMENTS.find((d) => d.id === activeStore?.vertical)?.label || 'Geral' },
                    opts.category ? { label: 'Categoria', value: opts.category } : null,
                    opts.brandOrigin ? { label: isRestaurant ? 'Especialidade / Chef' : 'Marca / Origem', value: opts.brandOrigin } : null,
                    opts.materialIngredients ? { label: isRestaurant ? 'Ingredientes Principais' : 'Material / Composição', value: opts.materialIngredients } : null,
                    opts.weightPortion ? { label: isRestaurant ? 'Peso / Porção' : 'Peso / Volume', value: opts.weightPortion } : null,
                    opts.sizeGuide ? { label: isRestaurant ? 'Alérgenos / Preparo' : 'Guia de Medidas', value: opts.sizeGuide } : null,
                    { label: 'Tempo de Preparo', value: '~' + (selectedProduct.prepTimeMinutes || 15) + ' minutos' },
                    opts.warrantyMonths ? { label: 'Garantia', value: opts.warrantyMonths + ' meses' } : null,
                  ]
                    .filter(Boolean)
                    .map((row: any, idx: number) => (
                      <View
                        key={row.label}
                        style={[
                          styles.specTableRow,
                          idx % 2 === 1 && { backgroundColor: '#0C1424' },
                        ]}
                      >
                        <Text style={styles.specTableKey}>{row.label}</Text>
                        <Text style={styles.specTableVal}>{row.value}</Text>
                      </View>
                    ))}
                </View>
              )}

              {prodDetailTab === 'DELIVERY' && (
                <View style={styles.prodModalDescBox}>
                  <Text style={styles.prodModalDescText}>
                    • Entrega rastreada em tempo real por motoboy ou moto-carro Nô Bai 245 em Bissau.
• Código PIN exclusivo de 4 dígitos: o pedido só é encerrado quando você confirmar o recebimento.
• Chat auditável direto com o vendedor e suporte da plataforma.
                  </Text>
                </View>
              )}

              {/* SELETOR DE VARIANTES (TAMANHO / PORÇÃO / COR / SABOR) */}
              {sizes.length > 0 && (
                <View style={{ marginBottom: 12 }}>
                  <Text style={styles.fieldLabel}>
                    {isRestaurant ? 'Escolha o Tamanho / Porção:' : 'Escolha o Tamanho / Opção:'}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {sizes.map((sz: string) => (
                      <TouchableOpacity
                        key={sz}
                        style={[styles.variantChip, prodSize === sz && styles.variantChipActive]}
                        onPress={() => setProdSize(sz)}
                      >
                        <Text style={[styles.variantChipText, prodSize === sz && { color: '#FFFFFF' }]}>
                          {sz}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {colors.length > 0 && (
                <View style={{ marginBottom: 12 }}>
                  <Text style={styles.fieldLabel}>
                    {isRestaurant ? 'Escolha o Sabor / Ponto:' : 'Escolha a Cor / Modelo:'}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {colors.map((cl: string) => (
                      <TouchableOpacity
                        key={cl}
                        style={[styles.variantChip, prodColor === cl && styles.variantChipActive]}
                        onPress={() => setProdColor(cl)}
                      >
                        <Text style={[styles.variantChipText, prodColor === cl && { color: '#FFFFFF' }]}>
                          {cl}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {opts.requiresPrescription && (
                <View style={styles.rxUploadBox}>
                  <Text style={styles.fieldLabel}>Receita Médica Obrigatória (RX):</Text>
                  <TouchableOpacity style={styles.uploadBtn} onPress={pickPrescriptionPhoto}>
                    <Ionicons name="camera" size={18} color="#0284C7" />
                    <Text style={styles.uploadBtnText}>
                      {rxImageUri ? 'Receita Anexada ✓ (Trocar)' : 'Anexar Foto da Receita Médica'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {isOwnStore ? (
                <View style={styles.ownerModalFooter}>
                  <Text style={styles.ownerModalFooterText}>
                    Este item pertence à sua loja. Para adicionar mais ângulos de fotos, editar ficha técnica ou preço, use o Portal do Lojista.
                  </Text>
                  <TouchableOpacity
                    style={[styles.primaryCtaBtn, { backgroundColor: '#FACC15' }]}
                    onPress={() => {
                      setSelectedProduct(null);
                      navigation.navigate('MerchantPortal');
                    }}
                  >
                    <Text style={styles.primaryCtaBtnText}>Editar no Portal do Lojista</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  <Text style={[styles.fieldLabel, { marginTop: 6 }]}>Observação para a Loja (opcional):</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ex: Sem cebola, embalagem para presente, cor alternativa..."
                    placeholderTextColor="#94A3B8"
                    value={prodNotes}
                    onChangeText={setProdNotes}
                  />

                  <View style={styles.qtyRow}>
                    <TouchableOpacity
                      style={styles.qtyBtn}
                      onPress={() => setProdQty(Math.max(1, prodQty - 1))}
                    >
                      <Text style={styles.qtyBtnText}>-</Text>
                    </TouchableOpacity>
                    <Text style={styles.qtyValue}>{prodQty}</Text>
                    <TouchableOpacity style={styles.qtyBtn} onPress={() => setProdQty(prodQty + 1)}>
                      <Text style={styles.qtyBtnText}>+</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.secondaryAddBtn, { flex: 1 }]}
                      onPress={() => addToCart(false)}
                    >
                      <Ionicons name="bag-add-outline" size={16} color="#34D399" />
                      <Text style={styles.secondaryAddBtnText}>Sacola</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.primaryCtaBtn, { flex: 1.4 }]}
                      onPress={() => addToCart(true)}
                    >
                      <Text style={styles.primaryCtaBtnText}>
                        Comprar • {(finalUnitPrice * prodQty).toLocaleString()} XOF
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </ScrollView>
          );
        })()}
      </SafeOverlayModal>

      {/* ==================== MODAL 2: CHAT AUDITÁVEL DO PEDIDO + SMS ==================== */}
      <SafeOverlayModal
        visible={!!chatOrder}
        onClose={() => setChatOrder(null)}
        maxWidth={540}
      >
        {chatOrder && (
          <View style={{ maxHeight: 560 }}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Chat Auditável • #{chatOrder.orderCode}</Text>
                <Text style={styles.modalSub}>
                  Mensagens registradas no sistema com aviso automático via SMS
                </Text>
              </View>
              <TouchableOpacity onPress={() => setChatOrder(null)}>
                <Ionicons name="close" size={22} color="#F8FAFC" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.chatList}>
              {loadingChat ? (
                <ActivityIndicator color="#00E0A4" />
              ) : chatMessages.length === 0 ? (
                <Text style={styles.emptySub}>
                  Nenhuma mensagem ainda. Envie uma dúvida ou instrução para {chatOrder.store?.name}.
                </Text>
              ) : (
                chatMessages.map((m: any) => (
                  <View
                    key={m.id}
                    style={[
                      styles.chatBubble,
                      m.senderRole === 'CUSTOMER' ? styles.chatBubbleMine : styles.chatBubbleOther,
                    ]}
                  >
                    <Text style={styles.chatSender}>
                      {m.senderName} ({m.senderRole})
                    </Text>
                    <Text style={styles.chatText}>{m.text}</Text>
                  </View>
                ))
              )}

              {chatSmsLogs.length > 0 && (
                <View style={styles.smsLogBox}>
                  <Text style={styles.smsLogTitle}>Notificações SMS Disparadas ({chatSmsLogs.length}):</Text>
                  {chatSmsLogs.slice(-3).map((s: any, i: number) => (
                    <Text key={i} style={styles.smsLogItem}>
                      • {s.message}
                    </Text>
                  ))}
                </View>
              )}
            </ScrollView>

            <View style={styles.chatInputRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Escreva sua mensagem para a loja..."
                placeholderTextColor="#94A3B8"
                value={chatInput}
                onChangeText={setChatInput}
              />
              <TouchableOpacity
                style={styles.sendChatBtn}
                disabled={sendingChat}
                onPress={sendChatMessage}
              >
                <Ionicons name="send" size={18} color="#05221B" />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeOverlayModal>

      {/* ==================== MODAL 3: POLÍTICA DE PRIVACIDADE & INTERMEDIAÇÃO ==================== */}
      <SafeOverlayModal
        visible={termsModalOpen}
        onClose={() => setTermsModalOpen(false)}
        maxWidth={560}
      >
        <ScrollView style={{ maxHeight: 520 }}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Política de Intermediação & Privacidade</Text>
            <TouchableOpacity onPress={() => setTermsModalOpen(false)}>
              <Ionicons name="close" size={22} color="#F8FAFC" />
            </TouchableOpacity>
          </View>
          <Text style={styles.legalParagraph}>
            1. Papel de Intermediadora Tecnológica: A Nô Bai 245 conecta clientes, estabelecimentos parceiros e entregadores independentes em Guiné-Bissau, fornecendo infraestrutura digital, pagamento e rastreamento.
          </Text>
          <Text style={styles.legalParagraph}>
            2. Responsabilidade dos Estabelecimentos: Cada restaurante, farmácia ou loja é integralmente responsável pela qualidade, validade, higiene, retenção de receita médica (RX), garantia e procedência dos produtos ofertados.
          </Text>
          <Text style={styles.legalParagraph}>
            3. Segurança na Entrega (PIN): A entrega só é concluída mediante conferência do PIN de 4 dígitos exclusivo do cliente. Nunca compartilhe seu PIN antes de receber o pacote.
          </Text>
          <Text style={styles.legalParagraph}>
            4. Privacidade e Auditoria: Todas as mensagens trocadas no chat do pedido e notificações SMS ficam registradas no histórico administrativo para proteção contra fraudes e suporte ao consumidor.
          </Text>
        </ScrollView>
      </SafeOverlayModal>

      {/* ==================== MODAL 4: AVALIAÇÃO DA LOJA ==================== */}
      <SafeOverlayModal
        visible={!!ratingOrder}
        onClose={() => setRatingOrder(null)}
        maxWidth={440}
      >
        {ratingOrder && (
          <View>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Avaliar {ratingOrder.store?.name}</Text>
              <TouchableOpacity onPress={() => setRatingOrder(null)}>
                <Ionicons name="close" size={22} color="#F8FAFC" />
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginVertical: 14 }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity key={star} onPress={() => setRatingStars(star)}>
                  <Ionicons
                    name={star <= ratingStars ? 'star' : 'star-outline'}
                    size={32}
                    color="#EAB308"
                  />
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={styles.input}
              placeholder="Conte como foi a qualidade e a entrega..."
              placeholderTextColor="#94A3B8"
              value={ratingComment}
              onChangeText={setRatingComment}
            />
            <TouchableOpacity style={[styles.primaryCtaBtn, { marginTop: 14 }]} onPress={submitOrderRating}>
              <Text style={styles.primaryCtaBtnText}>Enviar Avaliação</Text>
            </TouchableOpacity>
          </View>
        )}
      </SafeOverlayModal>

      {/* ==================== MODAL 5: PAGAMENTO ORANGE MONEY PENDENTE ==================== */}
      <SafeOverlayModal
        visible={!!pendingOrangeOrder}
        onClose={() => setPendingOrangeOrder(null)}
        maxWidth={440}
      >
        {pendingOrangeOrder && (
          <View>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pagamento Orange Money</Text>
              <TouchableOpacity onPress={() => setPendingOrangeOrder(null)}>
                <Ionicons name="close" size={22} color="#F8FAFC" />
              </TouchableOpacity>
            </View>
            <Text style={styles.legalParagraph}>
              Pedido #{pendingOrangeOrder.orderCode} aguardando confirmação da operadora Orange Money.
            </Text>
            {!!pendingOrangeOrder.paymentUrl && (
              <TouchableOpacity
                style={[styles.primaryCtaBtn, { marginBottom: 10 }]}
                onPress={() => {
                  if (Platform.OS === 'web' && typeof window !== 'undefined') {
                    window.open(pendingOrangeOrder.paymentUrl!, '_blank', 'noopener,noreferrer');
                  } else {
                    Linking.openURL(pendingOrangeOrder.paymentUrl!).catch(() => {});
                  }
                }}
              >
                <Text style={styles.primaryCtaBtnText}>Abrir Janela Orange Money</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.chatOrderBtn}
              disabled={verifyingOrangeOrder}
              onPress={() => verifyPendingOrangeOrder(false)}
            >
              <Ionicons name="sync" size={16} color="#34D399" />
              <Text style={styles.chatOrderBtnText}>
                {verifyingOrangeOrder ? 'Verificando...' : 'Já Paguei • Verificar Agora'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </SafeOverlayModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#060B14',
  },
  /* CABEÇALHO ESTILO BANCO DO BRASIL */
  bbHeader: {
    backgroundColor: '#0C1424',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    shadowColor: '#000000',
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  bbHeaderTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bbBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  headerSub: { fontSize: 12.5, color: '#94A3B8', marginTop: 3 },
  bbHeaderTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#F8FAFC',
    letterSpacing: -0.3,
  },
  bbLocationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  bbLocationText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  bbMerchantPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FACC15',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(254, 249, 195, 0.95)',
    borderBottomWidth: 2,
    borderBottomColor: '#CA8A04',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    shadowColor: '#EAB308',
    shadowOpacity: 0.62,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 9,
  },
  bbMerchantPillText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#0B1220',
  },
  bbAreaChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
  },
  bbAreaChipActive: {
    backgroundColor: '#FACC15',
    borderColor: '#FACC15',
  },
  bbAreaChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  bbAreaChipTextActive: {
    color: '#0B1220',
  },

  scrollContent: {
    padding: 16,
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
  },

  /* CARTÕES VIDRO CLARO */
  glassCard: {
    backgroundColor: '#111A2E',
    borderRadius: 22,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    borderTopColor: 'rgba(248, 250, 252, 0.22)',
    shadowColor: '#000000',
    shadowOpacity: 0.56,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 9 },
    elevation: 10,
  },
  bbSummaryCard: {
    backgroundColor: '#111A2E',
    borderRadius: 24,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    borderTopColor: 'rgba(52, 211, 153, 0.34)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    shadowColor: '#000000',
    shadowOpacity: 0.58,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  bbBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
    flexWrap: 'wrap',
  },
  bbGoldPill: {
    backgroundColor: '#2B2512',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.40)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  bbGoldPillText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#FACC15',
    letterSpacing: 0.5,
  },
  bbSubTag: {
    fontSize: 11,
    fontWeight: '800',
    color: '#34D399',
    letterSpacing: 0.2,
  },
  bbHeroTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#F8FAFC',
    letterSpacing: -0.4,
    lineHeight: 25,
  },
  bbHeroSubtitle: {
    fontSize: 12.5,
    color: '#94A3B8',
    marginTop: 4,
    lineHeight: 18,
  },
  bbQuickMetrics: {
    gap: 8,
  },
  bbMetricBox: {
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    borderTopColor: 'rgba(248, 250, 252, 0.24)',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignItems: 'center',
    minWidth: 76,
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  bbMetricVal: {
    fontSize: 15,
    fontWeight: '900',
    color: '#F8FAFC',
    marginTop: 2,
  },
  bbMetricLbl: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#94A3B8',
  },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#111A2E',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    marginBottom: 16,
    shadowColor: '#000000',
    shadowOpacity: 0.38,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#F8FAFC',
    fontWeight: '500',
    minHeight: 24,
    paddingVertical: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },

  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#F8FAFC',
    letterSpacing: -0.3,
  },
  clearFilterLink: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#34D399',
  },

  deptGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
  },
  deptCard: {
    width: '48.3%',
    backgroundColor: '#111A2E',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.20)',
    borderTopColor: 'rgba(248, 250, 252, 0.22)',
    shadowColor: '#000000',
    shadowOpacity: 0.52,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 },
    elevation: 7,
  },
  deptCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  deptIconCircle: {
    width: 46,
    height: 46,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.38,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  deptCountBadge: {
    minWidth: 26,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  deptCountText: {
    fontSize: 11.5,
    fontWeight: '900',
  },
  deptLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  deptSubtitle: {
    fontSize: 11.5,
    color: '#94A3B8',
    marginTop: 2,
    lineHeight: 15,
  },

  pillFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#111A2E',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    borderTopColor: 'rgba(248, 250, 252, 0.18)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    shadowColor: '#000000',
    shadowOpacity: 0.42,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  pillFilterActive: {
    backgroundColor: '#0E2421',
    borderWidth: 1.4,
    borderColor: '#34D399',
    shadowColor: '#00E0A4',
    shadowOpacity: 0.48,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 7,
  },
  pillFilterText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#34D399',
  },

  favMiniCard: {
    width: 124,
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 11,
    alignItems: 'center',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.22)',
  },
  favMiniLogo: {
    width: 46,
    height: 46,
    borderRadius: 14,
    marginBottom: 6,
  },
  favMiniLogoBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  favMiniName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#F8FAFC',
    textAlign: 'center',
  },
  favMiniMeta: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    marginTop: 2,
  },

  storesGrid: {
    gap: 13,
  },
  storeCard: {
    backgroundColor: '#111A2E',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    borderTopColor: 'rgba(248, 250, 252, 0.22)',
    borderBottomWidth: 2.5,
    borderBottomColor: 'rgba(2, 6, 23, 0.78)',
    shadowColor: '#000000',
    shadowOpacity: 0.58,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 9,
  },
  storeLogo: {
    width: 62,
    height: 62,
    borderRadius: 18,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    backgroundColor: '#0C1628',
  },
  storeLogoBox: {
    width: 62,
    height: 62,
    borderRadius: 18,
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.42,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  storeName: {
    fontSize: 16,
    fontWeight: '900',
    color: '#F8FAFC',
    letterSpacing: -0.25,
  },
  deptTag: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  deptTagText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  pendingTag: {
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.42)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  pendingTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FDE68A',
  },
  storeDesc: {
    fontSize: 12.5,
    color: '#94A3B8',
    marginTop: 4,
    lineHeight: 17,
  },
  storeStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 5,
  },
  storeStatGold: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FACC15',
  },
  storeStat: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
  },
  storeHeartBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#162238',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },

  /* LOJA ABERTA */
  storeHeroLogo: {
    width: 66,
    height: 66,
    borderRadius: 19,
    borderWidth: 1.3,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    backgroundColor: '#0C1628',
  },
  storeHeroIconBox: {
    width: 66,
    height: 66,
    borderRadius: 19,
    backgroundColor: '#0E2421',
    borderWidth: 1.3,
    borderColor: 'rgba(52, 211, 153, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#00E0A4',
    shadowOpacity: 0.24,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  storeHeroName: {
    fontSize: 19,
    fontWeight: '900',
    color: '#F8FAFC',
    letterSpacing: -0.35,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.38)',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 999,
  },
  verifiedBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#34D399',
  },
  storeHeroDesc: {
    fontSize: 12.5,
    color: '#94A3B8',
    marginTop: 4,
  },
  storeMetaRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    flexWrap: 'wrap',
  },
  storeMetaPill: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#F8FAFC',
    backgroundColor: '#162238',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  favCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#162238',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
  },

  chipBtn: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    borderTopColor: 'rgba(248, 250, 252, 0.18)',
    marginRight: 8,
    shadowColor: '#000000',
    shadowOpacity: 0.36,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  chipBtnActive: {
    backgroundColor: '#0E2421',
    borderWidth: 1.3,
    borderColor: '#34D399',
    borderTopColor: 'rgba(167, 243, 208, 0.85)',
    shadowColor: '#00E0A4',
    shadowOpacity: 0.48,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },

  productsGrid: {
    gap: 12,
  },
  productCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#111A2E',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    borderTopColor: 'rgba(248, 250, 252, 0.24)',
    borderBottomWidth: 2.5,
    borderBottomColor: 'rgba(2, 6, 23, 0.78)',
    shadowColor: '#000000',
    shadowOpacity: 0.56,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 9,
  },
  productImg: {
    width: 92,
    height: 92,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    backgroundColor: '#0C1628',
  },
  productImgPlaceholder: {
    width: 92,
    height: 92,
    borderRadius: 18,
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.26)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  productTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#F8FAFC',
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  productDesc: {
    fontSize: 12.5,
    color: '#94A3B8',
    marginTop: 4,
    lineHeight: 17,
  },
  variantHint: {
    fontSize: 11,
    fontWeight: '700',
    color: '#A7F3D0',
    marginTop: 3,
  },
  productPriceRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 'auto',
    paddingTop: 10,
  },
  oldPrice: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#94A3B8',
    textDecorationLine: 'line-through',
    marginBottom: 1,
  },
  productPrice: {
    fontSize: 16,
    fontWeight: '900',
    color: '#34D399',
    letterSpacing: -0.3,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#00A87E',
    borderTopWidth: 1.3,
    borderTopColor: 'rgba(167, 243, 208, 0.9)',
    borderBottomWidth: 2.5,
    borderBottomColor: '#047857',
    paddingHorizontal: 15,
    paddingVertical: 8.5,
    borderRadius: 999,
    shadowColor: '#10B981',
    shadowOpacity: 0.58,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  addBtnText: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#05221B',
  },
  removeSmallBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#26141A',
    alignItems: 'center',
    justifyContent: 'center',
  },

  rxBadge: {
    backgroundColor: '#0E2421',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  rxBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#34D399',
  },
  warrantyBadge: {
    backgroundColor: '#0E2421',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  warrantyBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#34D399',
  },

  /* SACOLA & CHECKOUT */
  clearCartPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#26141A',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  clearCartPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#F87171',
  },
  cartItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  cartItemTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  cartItemSub: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
  },
  cartItemPrice: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#34D399',
    marginTop: 3,
  },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#162238',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#111A2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperQty: {
    fontSize: 14,
    fontWeight: '900',
    color: '#F8FAFC',
    minWidth: 18,
    textAlign: 'center',
  },
  addMoreLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    marginTop: 6,
    borderRadius: 14,
    backgroundColor: '#0E2421',
  },
  addMoreLinkText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#34D399',
  },
  applyCouponBtn: {
    backgroundColor: '#00A87E',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(167, 243, 208, 0.85)',
    borderBottomWidth: 2,
    borderBottomColor: '#047857',
    paddingHorizontal: 17,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#10B981',
    shadowOpacity: 0.5,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  applyCouponBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#05221B',
  },

  /* PEDIDOS & HISTÓRICO */
  segmentedBar: {
    flexDirection: 'row',
    backgroundColor: '#0C1424',
    borderRadius: 16,
    padding: 4,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
  },
  segmentedBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
  },
  segmentedBtnActive: {
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: '#00A87E',
  },
  segmentedText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#94A3B8',
  },
  segmentedTextActive: {
    color: '#FFFFFF',
  },
  orderCard: {
    backgroundColor: '#111A2E',
    borderRadius: 22,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    shadowColor: '#000000',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  orderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  orderCode: {
    fontSize: 15,
    fontWeight: '900',
    color: '#F8FAFC',
  },
  orderStoreName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#34D399',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  timelineBox: {
    backgroundColor: '#162238',
    borderRadius: 14,
    padding: 12,
    gap: 8,
    marginBottom: 10,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  timelineDotDone: {
    backgroundColor: '#0C1424',
  },
  timelineDotPending: {
    backgroundColor: '#CBD5E1',
  },
  timelineLabel: {
    fontSize: 12.5,
    color: '#94A3B8',
  },
  pinBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#241D0F',
    borderWidth: 1.2,
    borderColor: '#FACC15',
    borderRadius: 16,
    padding: 12,
    marginBottom: 10,
  },
  pinTitle: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#F8FAFC',
  },
  pinSub: {
    fontSize: 11.5,
    color: '#94A3B8',
    marginTop: 2,
  },
  pinValue: {
    fontSize: 22,
    fontWeight: '900',
    color: '#34D399',
    letterSpacing: 3,
    backgroundColor: '#111A2E',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  orderFooter: {
    borderTopWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    paddingTop: 10,
    gap: 10,
  },
  orderTotal: {
    fontSize: 15,
    fontWeight: '900',
    color: '#F8FAFC',
  },
  chatOrderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0E2421',
    borderWidth: 1.2,
    borderColor: 'rgba(52, 211, 153, 0.45)',
    borderTopColor: 'rgba(167, 243, 208, 0.55)',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 13,
    shadowColor: '#00E0A4',
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  chatOrderBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#34D399',
  },
  confirmDeliveryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(187, 247, 208, 0.72)',
    borderBottomWidth: 2,
    borderBottomColor: '#15803D',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 13,
    shadowColor: '#22C55E',
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  confirmDeliveryBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  reorderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FACC15',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(254, 249, 195, 0.95)',
    borderBottomWidth: 2,
    borderBottomColor: '#CA8A04',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 13,
    shadowColor: '#EAB308',
    shadowOpacity: 0.52,
    shadowRadius: 11,
    shadowOffset: { width: 0, height: 4 },
    elevation: 7,
  },
  reorderBtnText: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#0B1220',
  },
  rateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.42)',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 13,
    shadowColor: '#000000',
    shadowOpacity: 0.4,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  rateBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FDE68A',
  },

  /* BARRA FLUTUANTE E BARRA INFERIOR VIDRO CLARO BB */
  floatingCartBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    maxWidth: 928,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#00A87E',
    borderTopWidth: 1.4,
    borderTopColor: 'rgba(167, 243, 208, 0.88)',
    borderBottomWidth: 3,
    borderBottomColor: '#047857',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 20,
    shadowColor: '#10B981',
    shadowOpacity: 0.62,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
    zIndex: 40,
  },
  cartCountPill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#05221B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartCountText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#00E0A4',
  },
  floatingCartLabel: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '900',
    color: '#05221B',
  },
  floatingCartTotal: {
    fontSize: 14,
    fontWeight: '900',
    color: '#05221B',
  },

  bbBottomNav: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    backgroundColor: '#080F1D',
    borderTopWidth: 1,
    borderTopColor: 'rgba(52, 211, 153, 0.26)',
    paddingTop: 10,
    paddingHorizontal: 10,
    shadowColor: '#000000',
    shadowOpacity: 0.6,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -6 },
    elevation: 16,
    zIndex: 50,
  },
  bbNavTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    borderRadius: 14,
  },
  bbNavTabActive: {
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.35)',
    borderTopColor: 'rgba(167, 243, 208, 0.55)',
    shadowColor: '#00E0A4',
    shadowOpacity: 0.38,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
  bbNavLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    marginTop: 3,
  },
  bbNavLabelActive: {
    color: '#34D399',
    fontWeight: '900',
  },
  bbNavBadge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: '#FACC15',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: '#00A87E',
  },
  bbNavBadgeText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#0B1220',
  },

  /* ELEMENTOS COMPARTILHADOS & MODAIS */
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  noticeSuccess: {
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.45)',
  },
  noticeError: {
    backgroundColor: '#26141A',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
  },
  noticeText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#F8FAFC',
  },
  previewAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#241D0F',
    padding: 12,
    borderRadius: 14,
    marginBottom: 12,
  },
  previewAlertText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#FDE68A',
  },
  emptyBox: {
    backgroundColor: '#111A2E',
    borderRadius: 22,
    padding: 26,
    alignItems: 'center',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#F8FAFC',
    marginTop: 10,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12.5,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  primaryCtaBtn: {
    backgroundColor: '#00A87E',
    borderTopWidth: 1.4,
    borderTopColor: 'rgba(167, 243, 208, 0.85)',
    borderBottomWidth: 3,
    borderBottomColor: '#047857',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    shadowColor: '#10B981',
    shadowOpacity: 0.58,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 7 },
    elevation: 9,
  },
  primaryCtaBtnText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#05221B',
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#E2E8F0',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#162238',
    borderWidth: 1.2,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: '#F8FAFC',
  },
  variantChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
  },
  variantChipActive: {
    backgroundColor: '#0C1424',
    borderColor: '#00A87E',
  },
  variantChipText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  radioLabel: {
    fontSize: 13,
    color: '#CBD5E1',
    fontWeight: '600',
  },
  summaryBox: {
    backgroundColor: '#162238',
    borderRadius: 16,
    padding: 14,
    marginTop: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  summaryLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  summaryLabel: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '600',
  },
  summaryVal: {
    fontSize: 13,
    color: '#F8FAFC',
    fontWeight: '800',
  },
  summaryTotalLabel: {
    fontSize: 15,
    fontWeight: '900',
    color: '#F8FAFC',
  },
  summaryTotalVal: {
    fontSize: 16,
    fontWeight: '900',
    color: '#34D399',
  },
  termsCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  termsCheckText: {
    flex: 1,
    fontSize: 12,
    color: '#94A3B8',
    lineHeight: 17,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#26141A',
    padding: 10,
    borderRadius: 12,
    marginBottom: 10,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FCA5A5',
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    zIndex: 999,
  },
  modalBackdropTap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#111A2E',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 16.5,
    fontWeight: '900',
    color: '#F8FAFC',
  },
  modalSub: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
  },
  rxUploadBox: {
    backgroundColor: '#0C1A28',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#111A2E',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.45)',
  },
  uploadBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#38BDF8',
  },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  qtyBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#0E2421',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyBtnText: {
    fontSize: 18,
    fontWeight: '900',
    color: '#34D399',
  },
  qtyValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#F8FAFC',
    minWidth: 24,
    textAlign: 'center',
  },
  chatList: {
    maxHeight: 320,
    marginBottom: 10,
  },
  chatBubble: {
    padding: 10,
    borderRadius: 14,
    marginBottom: 8,
    maxWidth: '85%',
  },
  chatBubbleMine: {
    alignSelf: 'flex-end',
    backgroundColor: '#0E2421',
  },
  chatBubbleOther: {
    alignSelf: 'flex-start',
    backgroundColor: '#162238',
  },
  chatSender: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#94A3B8',
    marginBottom: 2,
  },
  chatText: {
    fontSize: 13.5,
    color: '#F8FAFC',
  },
  smsLogBox: {
    backgroundColor: '#241D0F',
    padding: 10,
    borderRadius: 12,
    marginTop: 8,
  },
  smsLogTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FACC15',
  },
  smsLogItem: {
    fontSize: 11,
    color: '#FDE68A',
    marginTop: 2,
  },
  chatInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  sendChatBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#00A87E',
    shadowOpacity: 0.36,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  legalParagraph: {
    fontSize: 13,
    color: '#CBD5E1',
    lineHeight: 20,
    marginBottom: 10,
  },
  roleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
  },
  customerModeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.30)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  customerModeBadgeText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#34D399',
    letterSpacing: 0.4,
  },
  ownerStoreBanner: {
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(0, 168, 126, 0.45)',
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    gap: 10,
  },
  ownerBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#0E2421',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerBannerTitle: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#6EE7B7',
  },
  ownerBannerSub: {
    fontSize: 12,
    color: '#94A3B8',
    lineHeight: 17,
    marginTop: 2,
  },
  ownerManageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0E2421',
    borderWidth: 1.2,
    borderColor: '#34D399',
    paddingVertical: 11,
    paddingHorizontal: 15,
    borderRadius: 13,
    shadowColor: '#00E0A4',
    shadowOpacity: 0.32,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  ownerManageBtnText: {
    color: '#34D399',
    fontSize: 12.5,
    fontWeight: '900',
  },
  buyerProtectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#0C1A28',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  buyerProtectionText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: '#7DD3FC',
  },
  photoZoomHint: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prodModalStoreName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#34D399',
    maxWidth: 210,
  },
  modalCloseCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#162238',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prodModalHeroBox: {
    width: '100%',
    height: 230,
    borderRadius: 18,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    overflow: 'hidden',
    marginBottom: 14,
    position: 'relative',
  },
  prodModalHeroImg: {
    width: '100%',
    height: '100%',
  },
  prodModalHeroPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  prodModalNoImgText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
  },
  prodModalFitToggle: {
    position: 'absolute',
    right: 10,
    top: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  prodModalFitToggleText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  prodModalDiscountTag: {
    position: 'absolute',
    left: 10,
    top: 10,
    backgroundColor: '#DC2626',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  prodModalDiscountText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '900',
  },
  prodModalFavBtn: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#162238',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  prodModalTitle: {
    fontSize: 19,
    fontWeight: '900',
    color: '#F8FAFC',
    lineHeight: 24,
  },
  prodModalPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 10,
  },
  prodModalPrice: {
    fontSize: 20,
    fontWeight: '900',
    color: '#34D399',
  },
  prodModalUnit: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#94A3B8',
  },
  prodModalSpecsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  prodSpecChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#0C1A28',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  prodSpecChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#7DD3FC',
  },
  prodModalDescBox: {
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  prodModalDescLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#94A3B8',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  prodModalDescText: {
    fontSize: 13.5,
    color: '#E2E8F0',
    lineHeight: 20,
  },
  ownerModalFooter: {
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.5)',
    borderRadius: 14,
    padding: 12,
    marginTop: 8,
    gap: 10,
  },
  ownerModalFooterText: {
    fontSize: 12.5,
    color: '#FDE68A',
    lineHeight: 18,
    fontWeight: '600',
  },
  multiPhotoCardBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(0, 56, 168, 0.88)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  multiPhotoCardBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
  galleryArrowBtn: {
    position: 'absolute',
    top: '45%',
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryCounterPill: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  galleryCounterText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  galleryThumbItem: {
    width: 68,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    backgroundColor: '#162238',
    padding: 4,
    alignItems: 'center',
  },
  galleryThumbItemActive: {
    borderColor: '#00A87E',
    backgroundColor: '#0E2421',
  },
  galleryThumbImg: {
    width: 58,
    height: 52,
    borderRadius: 8,
  },
  galleryThumbLabel: {
    fontSize: 10,
    color: '#94A3B8',
    fontWeight: '700',
    marginTop: 3,
  },
  socialProofRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
    marginBottom: 4,
  },
  socialProofChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#241D0F',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  socialProofText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FDE68A',
  },
  highlightsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  highlightBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(0, 168, 126, 0.4)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  highlightBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#6EE7B7',
  },
  detailTabsBar: {
    flexDirection: 'row',
    backgroundColor: '#162238',
    borderRadius: 12,
    padding: 3,
    marginBottom: 10,
  },
  detailTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  detailTabBtnActive: {
    backgroundColor: '#111A2E',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  detailTabText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  detailTabTextActive: {
    color: '#34D399',
    fontWeight: '900',
  },
  specsTableBox: {
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 12,
  },
  specTableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#111A2E',
    gap: 10,
  },
  specTableKey: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
    flex: 1,
  },
  specTableVal: {
    fontSize: 12,
    fontWeight: '800',
    color: '#F8FAFC',
    flex: 1.4,
    textAlign: 'right',
  },
  secondaryAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#0E2421',
    borderWidth: 1.5,
    borderColor: '#34D399',
    paddingVertical: 13,
    borderRadius: 15,
    shadowColor: '#00E0A4',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  secondaryAddBtnText: {
    color: '#34D399',
    fontSize: 13,
    fontWeight: '900',
  },
});
