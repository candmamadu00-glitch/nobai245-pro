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

} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';

const CART_STORAGE_KEY = '@nobai245:marketplace_cart_v4';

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
    accent: '#EA580C',
    bg: '#FFF7ED',
  },
  {
    id: 'PHARMACY',
    label: 'Farmácias',
    subtitle: 'Medicamentos, saúde e receita digital',
    icon3d: 'pharmacy',
    accent: '#0284C7',
    bg: '#F0F9FF',
  },
  {
    id: 'ELECTRONICS',
    label: 'Eletrônicos',
    subtitle: 'Smartphones, áudio, cabos e garantia',
    icon3d: 'electronics',
    accent: '#7C3AED',
    bg: '#F5F3FF',
  },
  {
    id: 'FASHION',
    label: 'Moda & Loja',
    subtitle: 'Roupas, calçados, tamanhos e cores',
    icon3d: 'fashion',
    accent: '#D97706',
    bg: '#FFFBEB',
  },
  {
    id: 'COSMETICS',
    label: 'Cosméticos',
    subtitle: 'Perfumes, cuidados com pele e cabelo',
    icon3d: 'cosmetics',
    accent: '#DB2777',
    bg: '#FDF2F8',
  },
  {
    id: 'GROCERY',
    label: 'Mercado',
    subtitle: 'Mercearia, frescos e itens do lar',
    icon3d: 'grocery',
    accent: '#16A34A',
    bg: '#F0FDF4',
  },
];

const BISSAU_AREAS = [
  { name: 'Centro / Praça', lat: 11.8636, lng: -15.5977 },
  { name: 'Bairro Militar', lat: 11.8712, lng: -15.6115 },
  { name: 'Bandim', lat: 11.8601, lng: -15.6152 },
  { name: 'Santa Luzia', lat: 11.8554, lng: -15.6058 },
  { name: 'Plubá', lat: 11.8780, lng: -15.5930 },
  { name: 'Antula', lat: 11.8895, lng: -15.5810 },
  { name: 'Ajuda', lat: 11.8685, lng: -15.6260 },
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

interface CartEntry {
  product: any;
  quantity: number;
  notes: string;
  selectedOptions: string;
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

export function MarketplaceHub() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();

  const [mainTab, setMainTab] = useState<'EXPLORE' | 'ORDERS'>('EXPLORE');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyFeatured, setOnlyFeatured] = useState(false);

  const [stores, setStores] = useState<any[]>([]);
  const [myOwnedStores, setMyOwnedStores] = useState<any[]>([]);
  const [loadingStores, setLoadingStores] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Loja aberta
  const [activeStore, setActiveStore] = useState<any | null>(null);
  const [loadingStoreDetail, setLoadingStoreDetail] = useState(false);
  const [storeCategoryFilter, setStoreCategoryFilter] = useState<string>('ALL');

  // Produto em configuração antes de adicionar ao carrinho
  const [selectedProduct, setSelectedProduct] = useState<any | null>(null);
  const [prodQty, setProdQty] = useState(1);
  const [prodNotes, setProdNotes] = useState('');
  const [prodSize, setProdSize] = useState('');
  const [prodColor, setProdColor] = useState('');
  const [rxImageUri, setRxImageUri] = useState<string | null>(null);

  // Carrinho & Checkout
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartStore, setCartStore] = useState<any | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [selectedArea, setSelectedArea] = useState(BISSAU_AREAS[0]);
  const [addressDetail, setAddressDetail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'ORANGE_MONEY' | 'MTN_MOMO'>('CASH');
  const [couponCode, setCouponCode] = useState('');
  const [grocerySubRule, setGrocerySubRule] = useState(GROCERY_SUB_RULES[0]);
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [termsModalOpen, setTermsModalOpen] = useState(false);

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

  // Carregar carrinho salvo
  useEffect(() => {
    AsyncStorage.getItem(CART_STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.items)) setCart(parsed.items);
        if (parsed?.store) setCartStore(parsed.store);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ store: cartStore, items: cart })).catch(() => {});
  }, [cart, cartStore]);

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

  const openStore = useCallback(async (storeOrId: any) => {
    const id = typeof storeOrId === 'string' ? storeOrId : storeOrId?.id || storeOrId?.slug;
    if (!id) return;
    setStoreCategoryFilter('ALL');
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
      // Se for pré-visualização de loja ainda não aprovada, usa dados de my-stores
      const localOwn = myOwnedStores.find((s) => s.id === id);
      if (localOwn) setActiveStore(localOwn);
    } finally {
      setLoadingStoreDetail(false);
    }
  }, [myOwnedStores]);

  // Suporte para abrir direto uma loja vindo do botão "Ver Minha Loja" do MerchantPortal
  useEffect(() => {
    const targetStoreId = route?.params?.storeId;
    if (targetStoreId) {
      setMainTab('EXPLORE');
      openStore(targetStoreId);
    }
  }, [route?.params?.storeId, openStore]);

  // Mesclar lojas públicas + lojas próprias ainda em aprovação para o dono poder visualizar
  const displayStores = useMemo(() => {
    const map = new Map<string, any>();
    stores.forEach((s) => map.set(s.id, s));
    myOwnedStores.forEach((s) => {
      if (!map.has(s.id)) {
        if (selectedDept === 'ALL' || s.vertical === selectedDept) {
          map.set(s.id, { ...s, _isOwnerPreview: true });
        }
      }
    });
    let list = Array.from(map.values());
    if (onlyFeatured) {
      list = list.filter((s) => s.isFeatured || Number(s.ratingAvg || 5) >= 4.7);
    }
    return list;
  }, [stores, myOwnedStores, selectedDept, onlyFeatured]);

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
    const cats = new Set<string>();
    activeStore.products.forEach((p: any) => {
      const opts = parseProductOptions(p.optionsJson);
      if (opts.category) cats.add(String(opts.category));
    });
    return Array.from(cats);
  }, [activeStore]);

  const filteredProducts = useMemo(() => {
    const prods = Array.isArray(activeStore?.products) ? activeStore.products : [];
    if (storeCategoryFilter === 'ALL') return prods;
    return prods.filter((p: any) => {
      const opts = parseProductOptions(p.optionsJson);
      return String(opts.category || '') === storeCategoryFilter;
    });
  }, [activeStore, storeCategoryFilter]);

  const openProductConfigurator = (product: any) => {
    const opts = parseProductOptions(product.optionsJson);
    const sizes = Array.isArray(opts.sizes) ? opts.sizes : [];
    const colors = Array.isArray(opts.colors) ? opts.colors : [];
    setSelectedProduct(product);
    setProdQty(1);
    setProdNotes('');
    setProdSize(sizes[0] || '');
    setProdColor(colors[0] || '');
    setRxImageUri(null);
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

  const addToCart = () => {
    if (!selectedProduct || !activeStore) return;
    const opts = parseProductOptions(selectedProduct.optionsJson);
    if (opts.requiresPrescription && !rxImageUri) {
      setBannerNotice({ type: 'error', text: 'Este medicamento exige foto legível da receita médica.' });
      return;
    }

    // Se trocar de loja, limpa carrinho anterior automaticamente
    let nextCart = cartStore && cartStore.id !== activeStore.id ? [] : [...cart];
    const variantParts = [
      prodSize ? `Tam: ${prodSize}` : '',
      prodColor ? `Cor: ${prodColor}` : '',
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
    setBannerNotice({ type: 'success', text: `"${selectedProduct.name}" adicionado ao carrinho!` });
  };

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
    if (checkoutOpen) {
      refreshQuote();
    }
  }, [checkoutOpen, refreshQuote]);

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

    try {
      setSubmittingOrder(true);
      setCheckoutError(null);
      const fullAddress = `${selectedArea.name} — ${addressDetail.trim()}`;
      const orderNotes = JSON.stringify({
        termsAcceptedAt: new Date().toISOString(),
        grocerySubstitutionRule: cartStore.vertical === 'GROCERY' ? grocerySubRule : undefined,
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
      setCheckoutOpen(false);
      setActiveStore(null);
      setMainTab('ORDERS');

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

  const submitOrderRating = async () => {
    if (!ratingOrder) return;
    try {
      await api.post(`/marketplace/orders/${ratingOrder.id}/rate`, {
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

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* CABEÇALHO SUPERIOR */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => (activeStore ? setActiveStore(null) : navigation.goBack())}
        >
          <Ionicons name="arrow-back" size={20} color="#0F172A" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>
            {activeStore ? activeStore.name : 'Nô Bai Food & Shop'}
          </Text>
          <Text style={styles.headerSub}>
            {activeStore
              ? `${activeStore.address || 'Bissau'} • Entrega Moto Rastreada`
              : 'Restaurantes, Farmácias, Eletrônicos, Moda & Mercado'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.merchantBtn}
          onPress={() => navigation.navigate('MerchantPortal')}
        >
          <Ionicons name="storefront" size={16} color="#0F172A" />
          <Text style={styles.merchantBtnText}>Minha Loja</Text>
        </TouchableOpacity>
      </View>

      {/* AVISO GLOBAL */}
      {bannerNotice && (
        <View
          style={[
            styles.noticeBar,
            bannerNotice.type === 'error' ? styles.noticeError : styles.noticeSuccess,
          ]}
        >
          <Text style={styles.noticeText}>{bannerNotice.text}</Text>
          <TouchableOpacity onPress={() => setBannerNotice(null)}>
            <Ionicons name="close" size={18} color="#0F172A" />
          </TouchableOpacity>
        </View>
      )}

      {/* ABAS PRINCIPAIS */}
      {!activeStore && (
        <View style={styles.topTabs}>
          <TouchableOpacity
            style={[styles.topTab, mainTab === 'EXPLORE' && styles.topTabActive]}
            onPress={() => setMainTab('EXPLORE')}
          >
            <Text style={[styles.topTabText, mainTab === 'EXPLORE' && styles.topTabTextActive]}>
              Explorar Departamentos
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.topTab, mainTab === 'ORDERS' && styles.topTabActive]}
            onPress={() => setMainTab('ORDERS')}
          >
            <Text style={[styles.topTabText, mainTab === 'ORDERS' && styles.topTabTextActive]}>
              Meus Pedidos ({myOrders.length})
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* CONTEÚDO PRINCIPAL */}
      {activeStore ? (
        /* ==================== VISÃO DETALHADA DA LOJA ==================== */
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent}>
          {activeStore.isApproved === false && (
            <View style={styles.previewAlert}>
              <Ionicons name="eye-outline" size={18} color="#92400E" />
              <Text style={styles.previewAlertText}>
                Modo Pré-visualização do Lojista: esta loja ficará visível para todos os clientes assim que o Administrador aprovar o cadastro.
              </Text>
            </View>
          )}

          <View style={styles.storeHeroCard}>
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
                    <Ionicons name="shield-checkmark" size={12} color="#15803D" />
                    <Text style={styles.verifiedBadgeText}>Parceiro Verificado</Text>
                  </View>
                </View>
                <Text style={styles.storeHeroDesc}>
                  {activeStore.description || 'Atendimento rápido com entrega segura Nô Bai 245.'}
                </Text>
                <View style={styles.storeMetaRow}>
                  <Text style={styles.storeMetaPill}>★ {Number(activeStore.ratingAvg || 5).toFixed(1)}</Text>
                  <Text style={styles.storeMetaPill}>⏱ {activeStore.prepTimeMinutes || 25} min</Text>
                  <Text style={styles.storeMetaPill}>
                    Mín. {Number(activeStore.minOrderXof || 0).toLocaleString()} XOF
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* FILTRO DE SEÇÕES INTERNAS DA LOJA */}
          {storeCategories.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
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
                    {cat}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {loadingStoreDetail ? (
            <ActivityIndicator size="large" color="#FACC15" style={{ marginTop: 30 }} />
          ) : filteredProducts.length === 0 ? (
            <View style={styles.emptyBox}>
              <Illustration3D type="store" size={48} />
              <Text style={styles.emptyTitle}>Nenhum produto cadastrado ainda</Text>
              <Text style={styles.emptySub}>
                O lojista ainda está organizando os itens desta vitrine.
              </Text>
            </View>
          ) : (
            <View style={styles.productsGrid}>
              {filteredProducts.map((prod: any) => {
                const opts = parseProductOptions(prod.optionsJson);
                const hasPromo = prod.promoPriceXof && Number(prod.promoPriceXof) < Number(prod.priceXof);
                return (
                  <TouchableOpacity
                    key={prod.id}
                    style={[styles.productCard, prod.isAvailable === false && { opacity: 0.55 }]}
                    disabled={prod.isAvailable === false}
                    onPress={() => openProductConfigurator(prod)}
                  >
                    {prod.imageUrl ? (
                      <Image source={{ uri: prod.imageUrl }} style={styles.productImg} />
                    ) : (
                      <View style={styles.productImgPlaceholder}>
                        <Illustration3D
                          type={
                            DEPARTMENTS.find((d) => d.id === activeStore.vertical)?.icon3d || 'store'
                          }
                          size={34}
                        />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={styles.productTitle}>{prod.name}</Text>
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
                      </View>
                      {!!prod.description && (
                        <Text style={styles.productDesc} numberOfLines={2}>
                          {prod.description}
                        </Text>
                      )}
                      {Array.isArray(opts.sizes) && opts.sizes.length > 0 && (
                        <Text style={styles.variantHint}>
                          Tamanhos: {opts.sizes.join(', ')}
                        </Text>
                      )}
                      <View style={styles.productPriceRow}>
                        <View>
                          {hasPromo && (
                            <Text style={styles.oldPrice}>
                              {Number(prod.priceXof).toLocaleString()} XOF
                            </Text>
                          )}
                          <Text style={styles.productPrice}>
                            {Number(hasPromo ? prod.promoPriceXof : prod.priceXof).toLocaleString()} XOF
                          </Text>
                        </View>
                        <View style={styles.addBtn}>
                          <Ionicons name="add" size={18} color="#0F172A" />
                          <Text style={styles.addBtnText}>Adicionar</Text>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : mainTab === 'EXPLORE' ? (
        /* ==================== VITRINE ORGANIZADA POR DEPARTAMENTOS ==================== */
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadStores(); }} />}
        >
          {/* BANNER INSTITUCIONAL */}
          <View style={styles.heroBanner}>
            <View style={{ flex: 1 }}>
              <View style={styles.heroTag}>
                <Text style={styles.heroTagText}>ECOSSISTEMA INTERMEDIADO NÔ BAI 245</Text>
              </View>
              <Text style={styles.heroTitle}>Escolha o Departamento em Bissau</Text>
              <Text style={styles.heroSubtitle}>
                Compre direto de restaurantes, farmácias e lojas locais com entrega moto dedicada e PIN de segurança.
              </Text>
            </View>
            <Illustration3D type="store" size={52} />
          </View>

          {/* BUSCA */}
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color="#64748B" />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar restaurante, prato, remédio, iPhone, perfume ou loja..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          {/* GRADE VISUAL DE DEPARTAMENTOS */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Departamentos</Text>
            {selectedDept !== 'ALL' && (
              <TouchableOpacity onPress={() => setSelectedDept('ALL')}>
                <Text style={styles.clearFilterLink}>Mostrar todos os departamentos</Text>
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
                    { backgroundColor: active ? dept.bg : '#FFFFFF' },
                    active && { borderColor: dept.accent, borderWidth: 2 },
                  ]}
                  onPress={() => setSelectedDept(active ? 'ALL' : dept.id)}
                >
                  <View style={styles.deptCardTop}>
                    <Illustration3D type={dept.icon3d} size={36} />
                    <View style={[styles.deptCountBadge, { backgroundColor: dept.bg }]}>
                      <Text style={[styles.deptCountText, { color: dept.accent }]}>
                        {count} {count === 1 ? 'loja' : 'lojas'}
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

          {/* FILTROS RÁPIDOS + TERMOS */}
          <View style={styles.filterPillsRow}>
            <TouchableOpacity
              style={[styles.pillFilter, onlyFeatured && styles.pillFilterActive]}
              onPress={() => setOnlyFeatured(!onlyFeatured)}
            >
              <Ionicons name="star" size={14} color={onlyFeatured ? '#0F172A' : '#EAB308'} />
              <Text style={styles.pillFilterText}>Lojas Destaque</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.pillFilter}
              onPress={() => setTermsModalOpen(true)}
            >
              <Ionicons name="document-text-outline" size={14} color="#334155" />
              <Text style={styles.pillFilterText}>Política & Garantia Nô Bai</Text>
            </TouchableOpacity>
          </View>

          {/* LISTA DE ESTABELECIMENTOS */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>
              {selectedDept === 'ALL'
                ? `Estabelecimentos em Bissau (${displayStores.length})`
                : `${DEPARTMENTS.find((d) => d.id === selectedDept)?.label} (${displayStores.length})`}
            </Text>
          </View>

          {loadingStores ? (
            <ActivityIndicator size="large" color="#FACC15" style={{ marginVertical: 30 }} />
          ) : displayStores.length === 0 ? (
            <View style={styles.emptyBox}>
              <Illustration3D type="store" size={50} />
              <Text style={styles.emptyTitle}>Nenhuma loja ativa nesta categoria ainda</Text>
              <Text style={styles.emptySub}>
                Tem um restaurante, farmácia, loja de eletrônicos ou cosméticos em Bissau? Cadastre agora e comece a vender!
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
                return (
                  <TouchableOpacity
                    key={st.id}
                    style={styles.storeCard}
                    onPress={() => openStore(st)}
                  >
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
                          <Text style={styles.storeStat}>★ {Number(st.ratingAvg || 5).toFixed(1)}</Text>
                          <Text style={styles.storeStat}>• {st.prepTimeMinutes || 25} min</Text>
                          <Text style={styles.storeStat}>
                            • Mín. {Number(st.minOrderXof || 0).toLocaleString()} XOF
                          </Text>
                        </View>
                      </View>
                      <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : (
        /* ==================== ABA MEUS PEDIDOS & RASTREAMENTO ==================== */
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.scrollContent}
          refreshControl={<RefreshControl refreshing={loadingOrders} onRefresh={loadMyOrders} />}
        >
          {myOrders.length === 0 ? (
            <View style={styles.emptyBox}>
              <Illustration3D type="moto" size={50} />
              <Text style={styles.emptyTitle}>Você ainda não fez pedidos</Text>
              <Text style={styles.emptySub}>
                Explore os departamentos e acompanhe cada etapa da entrega em tempo real.
              </Text>
            </View>
          ) : (
            myOrders.map((ord: any) => {
              const stepIdx = STATUS_STEPS.findIndex((s) => s.key === ord.status);
              const isDelivered = ord.status === 'DELIVERED';
              const isCancelled = String(ord.status || '').startsWith('CANCELLED');

              return (
                <View key={ord.id} style={styles.orderCard}>
                  <View style={styles.orderHeader}>
                    <View>
                      <Text style={styles.orderCode}>Pedido #{ord.orderCode}</Text>
                      <Text style={styles.orderStoreName}>{ord.store?.name || 'Loja Parceira'}</Text>
                    </View>
                    <View
                      style={[
                        styles.statusBadge,
                        isDelivered
                          ? { backgroundColor: '#DCFCE7' }
                          : isCancelled
                          ? { backgroundColor: '#FEE2E2' }
                          : { backgroundColor: '#FEF3C7' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          isDelivered
                            ? { color: '#166534' }
                            : isCancelled
                            ? { color: '#991B1B' }
                            : { color: '#92400E' },
                        ]}
                      >
                        {ord.status}
                      </Text>
                    </View>
                  </View>

                  {/* LINHA DO TEMPO DO PREPARO ATÉ ENTREGA */}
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
                                done && { color: '#0F172A', fontWeight: '700' },
                              ]}
                            >
                              {st.label}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {/* PIN DE SEGURANÇA */}
                  {!isDelivered && !isCancelled && ord.deliveryPin && (
                    <View style={styles.pinBox}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.pinTitle}>PIN de Entrega Segura</Text>
                        <Text style={styles.pinSub}>
                          Informe este código de 4 dígitos somente ao receber o pedido em mãos:
                        </Text>
                      </View>
                      <Text style={styles.pinValue}>{ord.deliveryPin}</Text>
                    </View>
                  )}

                  {/* RESUMO FINANCEIRO */}
                  <View style={styles.orderFooter}>
                    <Text style={styles.orderTotal}>
                      Total: {Number(ord.totalXof || 0).toLocaleString()} XOF
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      <TouchableOpacity
                        style={styles.chatOrderBtn}
                        onPress={() => openOrderChat(ord)}
                      >
                        <Ionicons name="chatbubbles-outline" size={15} color="#0F172A" />
                        <Text style={styles.chatOrderBtnText}>Chat & SMS</Text>
                      </TouchableOpacity>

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

                      {isDelivered && !ord.customerRating && (
                        <TouchableOpacity
                          style={styles.rateBtn}
                          onPress={() => {
                            setRatingOrder(ord);
                            setRatingStars(5);
                            setRatingComment('');
                          }}
                        >
                          <Ionicons name="star" size={15} color="#0F172A" />
                          <Text style={styles.rateBtnText}>Avaliar Loja</Text>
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

      {/* BARRA FLUTUANTE DO CARRINHO */}
      {cart.length > 0 && !checkoutOpen && (
        <TouchableOpacity style={styles.floatingCartBar} onPress={() => setCheckoutOpen(true)}>
          <View style={styles.cartCountPill}>
            <Text style={styles.cartCountText}>
              {cart.reduce((s, i) => s + i.quantity, 0)}
            </Text>
          </View>
          <Text style={styles.floatingCartLabel}>
            Ver Sacola • {cartStore?.name || 'Loja'}
          </Text>
          <Text style={styles.floatingCartTotal}>
            {cartSubtotal.toLocaleString()} XOF
          </Text>
        </TouchableOpacity>
      )}

      {/* ==================== MODAL 1: CONFIGURADOR DE PRODUTO ==================== */}
      <SafeOverlayModal
        visible={!!selectedProduct}
        onClose={() => setSelectedProduct(null)}
        maxWidth={520}
      >
        {selectedProduct && (() => {
          const opts = parseProductOptions(selectedProduct.optionsJson);
          const sizes = Array.isArray(opts.sizes) ? opts.sizes : [];
          const colors = Array.isArray(opts.colors) ? opts.colors : [];
          return (
            <ScrollView style={{ maxHeight: 540 }}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{selectedProduct.name}</Text>
                <TouchableOpacity onPress={() => setSelectedProduct(null)}>
                  <Ionicons name="close" size={22} color="#0F172A" />
                </TouchableOpacity>
              </View>
              {!!selectedProduct.description && (
                <Text style={styles.modalDesc}>{selectedProduct.description}</Text>
              )}

              {sizes.length > 0 && (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.fieldLabel}>Selecione o Tamanho:</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {sizes.map((sz: string) => (
                      <TouchableOpacity
                        key={sz}
                        style={[styles.variantChip, prodSize === sz && styles.variantChipActive]}
                        onPress={() => setProdSize(sz)}
                      >
                        <Text style={styles.variantChipText}>{sz}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {colors.length > 0 && (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.fieldLabel}>Selecione a Cor:</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {colors.map((cl: string) => (
                      <TouchableOpacity
                        key={cl}
                        style={[styles.variantChip, prodColor === cl && styles.variantChipActive]}
                        onPress={() => setProdColor(cl)}
                      >
                        <Text style={styles.variantChipText}>{cl}</Text>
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

              <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Observação para a Loja (opcional):</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: Sem cebola, embalagem para presente, voltagem..."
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
                <TouchableOpacity style={[styles.primaryCtaBtn, { flex: 1 }]} onPress={addToCart}>
                  <Text style={styles.primaryCtaBtnText}>
                    Adicionar • {(Number(selectedProduct.promoPriceXof || selectedProduct.priceXof) * prodQty).toLocaleString()} XOF
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          );
        })()}
      </SafeOverlayModal>

      {/* ==================== MODAL 2: CHECKOUT & FINALIZAÇÃO DO PEDIDO ==================== */}
      <SafeOverlayModal
        visible={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        maxWidth={580}
      >
        <ScrollView style={{ maxHeight: 600 }}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Finalizar Pedido • {cartStore?.name}</Text>
            <TouchableOpacity onPress={() => setCheckoutOpen(false)}>
              <Ionicons name="close" size={22} color="#0F172A" />
            </TouchableOpacity>
          </View>

          {checkoutError && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={18} color="#B91C1C" />
              <Text style={styles.errorBannerText}>{checkoutError}</Text>
            </View>
          )}

          {/* ITENS DO CARRINHO */}
          {cart.map((item, idx) => (
            <View key={idx} style={styles.cartItemRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cartItemTitle}>
                  {item.quantity}x {item.product.name}
                </Text>
                {!!item.selectedOptions && (
                  <Text style={styles.cartItemSub}>{item.selectedOptions}</Text>
                )}
              </View>
              <Text style={styles.cartItemPrice}>
                {(Number(item.product.promoPriceXof || item.product.priceXof) * item.quantity).toLocaleString()} XOF
              </Text>
              <TouchableOpacity
                onPress={() => {
                  const next = cart.filter((_, i) => i !== idx);
                  setCart(next);
                  if (next.length === 0) {
                    setCartStore(null);
                    setCheckoutOpen(false);
                  }
                }}
                style={{ marginLeft: 8 }}
              >
                <Ionicons name="trash-outline" size={18} color="#DC2626" />
              </TouchableOpacity>
            </View>
          ))}

          <Text style={[styles.fieldLabel, { marginTop: 12 }]}>Bairro / Zona de Entrega em Bissau:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
            {BISSAU_AREAS.map((area) => (
              <TouchableOpacity
                key={area.name}
                style={[
                  styles.chipBtn,
                  selectedArea.name === area.name && styles.chipBtnActive,
                ]}
                onPress={() => setSelectedArea(area)}
              >
                <Text
                  style={[
                    styles.chipText,
                    selectedArea.name === area.name && styles.chipTextActive,
                  ]}
                >
                  {area.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={styles.fieldLabel}>Ponto de Referência / Casa / Rua *</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: Próximo à Padaria Central, portão azul"
            value={addressDetail}
            onChangeText={setAddressDetail}
          />

          <Text style={[styles.fieldLabel, { marginTop: 10 }]}>Telefone para Notificações SMS:</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: 955123456"
            keyboardType="phone-pad"
            value={customerPhone}
            onChangeText={setCustomerPhone}
          />

          {cartStore?.vertical === 'GROCERY' && (
            <View style={{ marginTop: 10 }}>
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
                    color="#0F172A"
                  />
                  <Text style={styles.radioLabel}>{rule}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <Text style={[styles.fieldLabel, { marginTop: 10 }]}>Forma de Pagamento:</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[
              { id: 'CASH', label: 'Dinheiro na Entrega' },
              { id: 'ORANGE_MONEY', label: 'Orange Money' },
              { id: 'MTN_MOMO', label: 'MTN MoMo' },
            ].map((pm) => (
              <TouchableOpacity
                key={pm.id}
                style={[styles.variantChip, paymentMethod === pm.id && styles.variantChipActive]}
                onPress={() => setPaymentMethod(pm.id as any)}
              >
                <Text style={styles.variantChipText}>{pm.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* RESUMO DE VALORES */}
          <View style={styles.summaryBox}>
            <View style={styles.summaryLine}>
              <Text style={styles.summaryLabel}>Subtotal Produtos</Text>
              <Text style={styles.summaryVal}>
                {Number(quoteData?.subtotalXof ?? cartSubtotal).toLocaleString()} XOF
              </Text>
            </View>
            <View style={styles.summaryLine}>
              <Text style={styles.summaryLabel}>Entrega Moto Dedicada</Text>
              <Text style={styles.summaryVal}>
                {quoting ? 'Calculando...' : `${Number(quoteData?.deliveryFeeXof ?? 500).toLocaleString()} XOF`}
              </Text>
            </View>
            <View style={[styles.summaryLine, { borderTopWidth: 1, borderColor: '#E2E8F0', paddingTop: 8, marginTop: 4 }]}>
              <Text style={styles.summaryTotalLabel}>Total a Pagar</Text>
              <Text style={styles.summaryTotalVal}>
                {Number(quoteData?.totalXof ?? cartSubtotal + 500).toLocaleString()} XOF
              </Text>
            </View>
          </View>

          {/* TERMOS DE INTERMEDIAÇÃO E PRIVACIDADE */}
          <TouchableOpacity
            style={styles.termsCheckRow}
            onPress={() => setTermsAccepted(!termsAccepted)}
          >
            <Ionicons
              name={termsAccepted ? 'checkbox' : 'square-outline'}
              size={20}
              color="#0F172A"
            />
            <Text style={styles.termsCheckText}>
              Concordo com os{' '}
              <Text
                style={{ textDecorationLine: 'underline', fontWeight: '700' }}
                onPress={() => setTermsModalOpen(true)}
              >
                Termos de Compra, Privacidade e Intermediação Nô Bai 245
              </Text>
              .
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.primaryCtaBtn, { marginTop: 14 }, submittingOrder && { opacity: 0.6 }]}
            disabled={submittingOrder}
            onPress={handlePlaceOrder}
          >
            <Text style={styles.primaryCtaBtnText}>
              {submittingOrder ? 'Enviando Pedido...' : 'Confirmar e Enviar Pedido'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeOverlayModal>

      {/* ==================== MODAL 3: CHAT AUDITÁVEL DO PEDIDO + SMS ==================== */}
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
                <Ionicons name="close" size={22} color="#0F172A" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.chatList}>
              {loadingChat ? (
                <ActivityIndicator color="#FACC15" />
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
                value={chatInput}
                onChangeText={setChatInput}
              />
              <TouchableOpacity
                style={styles.sendChatBtn}
                disabled={sendingChat}
                onPress={sendChatMessage}
              >
                <Ionicons name="send" size={18} color="#0F172A" />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeOverlayModal>

      {/* ==================== MODAL 4: POLÍTICA DE PRIVACIDADE & INTERMEDIAÇÃO ==================== */}
      <SafeOverlayModal
        visible={termsModalOpen}
        onClose={() => setTermsModalOpen(false)}
        maxWidth={560}
      >
        <ScrollView style={{ maxHeight: 520 }}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Política de Intermediação & Privacidade</Text>
            <TouchableOpacity onPress={() => setTermsModalOpen(false)}>
              <Ionicons name="close" size={22} color="#0F172A" />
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

      {/* ==================== MODAL 5: AVALIAÇÃO DA LOJA ==================== */}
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
                <Ionicons name="close" size={22} color="#0F172A" />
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
              value={ratingComment}
              onChangeText={setRatingComment}
            />
            <TouchableOpacity style={[styles.primaryCtaBtn, { marginTop: 14 }]} onPress={submitOrderRating}>
              <Text style={styles.primaryCtaBtnText}>Enviar Avaliação</Text>
            </TouchableOpacity>
          </View>
        )}
      </SafeOverlayModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderColor: '#E2E8F0',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  headerSub: { fontSize: 12, color: '#64748B', marginTop: 1 },
  merchantBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FACC15',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  merchantBtnText: { fontSize: 13, fontWeight: '800', color: '#0F172A' },
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  noticeSuccess: { backgroundColor: '#DCFCE7' },
  noticeError: { backgroundColor: '#FEE2E2' },
  noticeText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#0F172A', marginRight: 8 },
  topTabs: {
    flexDirection: 'row',
    padding: 8,
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderColor: '#E2E8F0',
  },
  topTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
  },
  topTabActive: { backgroundColor: '#0F172A' },
  topTabText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  topTabTextActive: { color: '#FFFFFF' },
  scrollContent: { padding: 16, paddingBottom: 110, maxWidth: 1160, width: '100%', alignSelf: 'center' },
  heroBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#FEFCE8',
    borderWidth: 1,
    borderColor: '#FDE047',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  heroTag: {
    alignSelf: 'flex-start',
    backgroundColor: '#FACC15',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 6,
  },
  heroTagText: { fontSize: 10, fontWeight: '800', color: '#0F172A' },
  heroTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  heroSubtitle: { fontSize: 12.5, color: '#475569', marginTop: 4, lineHeight: 18 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 16,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#0F172A' },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 4,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  clearFilterLink: { fontSize: 12.5, fontWeight: '700', color: '#2563EB' },
  deptGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
  },
  deptCard: {
    width: Platform.OS === 'web' ? '31.8%' : '48%',
    minWidth: 155,
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
  },
  deptCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  deptCountBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  deptCountText: { fontSize: 11, fontWeight: '700' },
  deptLabel: { fontSize: 14.5, fontWeight: '800', color: '#0F172A' },
  deptSubtitle: { fontSize: 11.5, color: '#64748B', marginTop: 2, lineHeight: 15 },
  filterPillsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 16 },
  pillFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
  },
  pillFilterActive: { backgroundColor: '#FEF9C3', borderColor: '#FACC15' },
  pillFilterText: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  storesGrid: { gap: 12 },
  storeCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
  },
  storeLogo: { width: 58, height: 58, borderRadius: 12 },
  storeLogoBox: {
    width: 58,
    height: 58,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeName: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  deptTag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  deptTagText: { fontSize: 11, fontWeight: '700' },
  pendingTag: { backgroundColor: '#FEF3C7', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  pendingTagText: { fontSize: 11, fontWeight: '700', color: '#92400E' },
  storeDesc: { fontSize: 12.5, color: '#64748B', marginTop: 3 },
  storeStatsRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  storeStat: { fontSize: 12, fontWeight: '700', color: '#334155' },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A', marginTop: 10, textAlign: 'center' },
  emptySub: { fontSize: 13, color: '#64748B', marginTop: 4, textAlign: 'center', maxWidth: 420 },
  primaryCtaBtn: {
    backgroundColor: '#FACC15',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  primaryCtaBtnText: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  previewAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  previewAlertText: { flex: 1, fontSize: 12.5, color: '#92400E', fontWeight: '600' },
  storeHeroCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  storeHeroLogo: { width: 68, height: 68, borderRadius: 14 },
  storeHeroIconBox: {
    width: 68,
    height: 68,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeHeroName: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  verifiedBadgeText: { fontSize: 11, fontWeight: '700', color: '#15803D' },
  storeHeroDesc: { fontSize: 13, color: '#475569', marginTop: 4 },
  storeMetaRow: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  storeMetaPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  chipBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
    marginRight: 8,
  },
  chipBtnActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFFFFF' },
  productsGrid: { gap: 12 },
  productCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
  },
  productImg: { width: 84, height: 84, borderRadius: 10 },
  productImgPlaceholder: {
    width: 84,
    height: 84,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  productTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  rxBadge: { backgroundColor: '#E0F2FE', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  rxBadgeText: { fontSize: 10, fontWeight: '800', color: '#0369A1' },
  warrantyBadge: { backgroundColor: '#F3E8FF', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  warrantyBadgeText: { fontSize: 10, fontWeight: '800', color: '#6D28D9' },
  productDesc: { fontSize: 12.5, color: '#64748B', marginTop: 3 },
  variantHint: { fontSize: 11.5, color: '#475569', marginTop: 4, fontWeight: '600' },
  productPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  oldPrice: { fontSize: 11, color: '#94A3B8', textDecorationLine: 'line-through' },
  productPrice: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FACC15',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addBtnText: { fontSize: 12.5, fontWeight: '800', color: '#0F172A' },
  floatingCartBar: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    maxWidth: 620,
    alignSelf: 'center',
    backgroundColor: '#0F172A',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cartCountPill: {
    backgroundColor: '#FACC15',
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartCountText: { fontSize: 13, fontWeight: '800', color: '#0F172A' },
  floatingCartLabel: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  floatingCartTotal: { color: '#FACC15', fontSize: 15, fontWeight: '800' },
  orderCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  orderHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderCode: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  orderStoreName: { fontSize: 13, color: '#475569', marginTop: 2 },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusBadgeText: { fontSize: 11, fontWeight: '800' },
  timelineBox: { marginTop: 12, paddingLeft: 4, gap: 6 },
  timelineRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timelineDot: { width: 10, height: 10, borderRadius: 5 },
  timelineDotDone: { backgroundColor: '#16A34A' },
  timelineDotPending: { backgroundColor: '#CBD5E1' },
  timelineLabel: { fontSize: 12.5, color: '#64748B' },
  pinBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEFCE8',
    borderWidth: 1,
    borderColor: '#FACC15',
    borderRadius: 10,
    padding: 10,
    marginTop: 12,
  },
  pinTitle: { fontSize: 12.5, fontWeight: '800', color: '#0F172A' },
  pinSub: { fontSize: 11, color: '#475569', marginTop: 2 },
  pinValue: { fontSize: 22, fontWeight: '900', color: '#0F172A', letterSpacing: 3, marginLeft: 10 },
  orderFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
    flexWrap: 'wrap',
    gap: 8,
  },
  orderTotal: { fontSize: 14.5, fontWeight: '800', color: '#0F172A' },
  chatOrderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  chatOrderBtnText: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  confirmDeliveryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  confirmDeliveryBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  rateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FACC15',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  rateBtnText: { fontSize: 12, fontWeight: '800', color: '#0F172A' },
  modalBackdrop: {
    position: Platform.OS === 'web' ? ('fixed' as any) : 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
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
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  modalSub: { fontSize: 12, color: '#64748B' },
  modalDesc: { fontSize: 13, color: '#475569', lineHeight: 18 },
  fieldLabel: { fontSize: 12.5, fontWeight: '700', color: '#334155', marginBottom: 6 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  variantChip: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: '#FFFFFF',
  },
  variantChipActive: { backgroundColor: '#FEF9C3', borderColor: '#EAB308' },
  variantChipText: { fontSize: 12.5, fontWeight: '700', color: '#0F172A' },
  rxUploadBox: { marginTop: 12 },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#0284C7',
    backgroundColor: '#F0F9FF',
    borderRadius: 10,
    padding: 12,
  },
  uploadBtnText: { fontSize: 13, fontWeight: '700', color: '#0369A1' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16 },
  qtyBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyBtnText: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  qtyValue: { fontSize: 16, fontWeight: '800', color: '#0F172A', minWidth: 24, textAlign: 'center' },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEE2E2',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errorBannerText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: '#991B1B' },
  cartItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderColor: '#F1F5F9',
  },
  cartItemTitle: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  cartItemSub: { fontSize: 11.5, color: '#64748B' },
  cartItemPrice: { fontSize: 13.5, fontWeight: '800', color: '#0F172A' },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  radioLabel: { fontSize: 13, color: '#334155' },
  summaryBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
    gap: 6,
  },
  summaryLine: { flexDirection: 'row', justifyContent: 'space-between' },
  summaryLabel: { fontSize: 13, color: '#475569' },
  summaryVal: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  summaryTotalLabel: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  summaryTotalVal: { fontSize: 16, fontWeight: '900', color: '#0F172A' },
  termsCheckRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  termsCheckText: { flex: 1, fontSize: 12.5, color: '#334155' },
  chatList: { maxHeight: 330, marginVertical: 10 },
  chatBubble: { padding: 10, borderRadius: 12, marginBottom: 8, maxWidth: '85%' },
  chatBubbleMine: { alignSelf: 'flex-end', backgroundColor: '#FEF9C3' },
  chatBubbleOther: { alignSelf: 'flex-start', backgroundColor: '#F1F5F9' },
  chatSender: { fontSize: 11, fontWeight: '800', color: '#475569', marginBottom: 2 },
  chatText: { fontSize: 13.5, color: '#0F172A' },
  smsLogBox: { backgroundColor: '#F0F9FF', borderRadius: 10, padding: 10, marginTop: 8 },
  smsLogTitle: { fontSize: 11.5, fontWeight: '800', color: '#0369A1', marginBottom: 4 },
  smsLogItem: { fontSize: 11, color: '#334155', marginBottom: 2 },
  chatInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  sendChatBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FACC15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legalParagraph: { fontSize: 13, color: '#334155', lineHeight: 20, marginBottom: 12 },
});

export default MarketplaceHub;
