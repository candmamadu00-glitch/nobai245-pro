import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Image,
  Switch,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';

const CART_STORAGE_KEY = '@nobai245:marketplace_cart_v3';

const VERTICALS: Array<{ id: string; label: string; icon3d: Illustration3DType }> = [
  { id: 'ALL', label: 'Tudo', icon3d: 'store' },
  { id: 'RESTAURANT', label: 'Comida', icon3d: 'food' },
  { id: 'PHARMACY', label: 'Farmácia', icon3d: 'pharmacy' },
  { id: 'ELECTRONICS', label: 'Eletrônicos', icon3d: 'electronics' },
  { id: 'FASHION', label: 'Moda', icon3d: 'fashion' },
  { id: 'COSMETICS', label: 'Cosméticos', icon3d: 'cosmetics' },
  { id: 'GROCERY', label: 'Mercado', icon3d: 'grocery' },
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
  { key: 'AWAITING_STORE', label: 'Enviado à Loja' },
  { key: 'PREPARING', label: 'Em Preparo / Separação' },
  { key: 'READY_FOR_PICKUP', label: 'Pronto p/ Coleta' },
  { key: 'OUT_FOR_DELIVERY', label: 'Saiu p/ Entrega' },
  { key: 'DELIVERED', label: 'Entregue' },
];

interface CartEntry {
  product: any;
  quantity: number;
  notes: string;
  selectedOptions: string;
  addonsExtraXof: number;
}

function getProductMeta(product: any) {
  if (product?.meta) return product.meta;
  if (!product?.optionsJson) return { addons: [], gallery: [] };
  try {
    const parsed = typeof product.optionsJson === 'string' ? JSON.parse(product.optionsJson) : product.optionsJson;
    if (Array.isArray(parsed)) {
      return {
        addons: parsed.filter((x) => x && x.name).map((x) => ({ name: String(x.name), priceXof: Number(x.priceXof) || 0 })),
        gallery: [],
      };
    }
    return {
      addons: Array.isArray(parsed?.addons) ? parsed.addons : [],
      gallery: Array.isArray(parsed?.gallery) ? parsed.gallery : [],
      pharmacy: parsed?.pharmacy,
      electronics: parsed?.electronics,
      fashion: parsed?.fashion,
      grocery: parsed?.grocery,
    };
  } catch {
    return { addons: [], gallery: [] };
  }
}

export function MarketplaceHub() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const [tab, setTab] = useState<'explore' | 'orders'>('explore');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedVertical, setSelectedVertical] = useState('ALL');
  const [onlyFeatured, setOnlyFeatured] = useState(false);
  const [search, setSearch] = useState('');
  const [brands, setBrands] = useState<any[]>([]);
  const [stores, setStores] = useState<any[]>([]);
  const [myOrders, setMyOrders] = useState<any[]>([]);

  // Loja aberta & carrinho persistente
  const [activeStore, setActiveStore] = useState<any | null>(null);
  const [cartStoreId, setCartStoreId] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, CartEntry>>({});

  // Modal de Detalhes / Grade Tamanho×Cor / Multi-fotos / Adicionais
  const [customizingProduct, setCustomizingProduct] = useState<any | null>(null);
  const [activePreviewPhoto, setActivePreviewPhoto] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [selectedAddonNames, setSelectedAddonNames] = useState<string[]>([]);
  const [customItemNote, setCustomItemNote] = useState('');

  // Checkout (inclui Receita Médica RX e Regra de Substituição de Mercado)
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [area, setArea] = useState(BISSAU_AREAS[0]);
  const [addressDetail, setAddressDetail] = useState('');
  const [savedFavorites, setSavedFavorites] = useState<{ home?: any; work?: any }>({});
  const [couponCode, setCouponCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'ORANGE_MONEY' | 'CASH'>('ORANGE_MONEY');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [prescriptionUrl, setPrescriptionUrl] = useState<string | null>(null);
  const [uploadingRx, setUploadingRx] = useState(false);
  const [allowGenericSub, setAllowGenericSub] = useState(true);
  const [grocerySubRule, setGrocerySubRule] = useState(GROCERY_SUB_RULES[0]);
  const [quote, setQuote] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Rastreamento & Avaliação pós-entrega
  const [trackingOrder, setTrackingOrder] = useState<any | null>(null);
  const [ratingOrder, setRatingOrder] = useState<any | null>(null);
  const [ratingStars, setRatingStars] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem('@bai245:favorite_places')
      .then((raw: string | null) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        setSavedFavorites(parsed || {});
        const fav = parsed?.home;
        if (fav?.address) {
          const detailText = fav.referencePoint ? `${fav.address} (${fav.referencePoint})` : fav.address;
          setAddressDetail((prev) => prev || detailText);
          const matchedArea = BISSAU_AREAS.find(
            (a) =>
              fav.address.toLowerCase().includes(a.name.toLowerCase()) ||
              (fav.neighborhood || '').toLowerCase().includes(a.name.toLowerCase())
          );
          if (matchedArea) setArea(matchedArea);
        }
      })
      .catch(() => {});

    AsyncStorage.getItem(CART_STORAGE_KEY)
      .then((raw: string | null) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed?.storeId && parsed?.items) {
          setCartStoreId(parsed.storeId);
          setCart(parsed.items);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (Object.keys(cart).length === 0) {
      AsyncStorage.removeItem(CART_STORAGE_KEY).catch(() => {});
    } else if (cartStoreId) {
      AsyncStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ storeId: cartStoreId, items: cart })).catch(() => {});
    }
  }, [cart, cartStoreId]);

  const loadData = useCallback(async () => {
    try {
      const [homeRes, ordersRes] = await Promise.all([
        api.get('/marketplace/home').catch(() => ({ data: { brands: [], stores: [] } })),
        api.get('/marketplace/orders/my').catch(() => ({ data: { orders: [] } })),
      ]);
      setBrands(homeRes.data?.brands || []);
      setStores(homeRes.data?.stores || []);
      setMyOrders(ordersRes.data?.orders || []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredStores = stores.filter((s) => {
    if (selectedVertical !== 'ALL' && s.vertical !== selectedVertical) return false;
    if (onlyFeatured && !s.isFeatured) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const inName = String(s.name || '').toLowerCase().includes(q);
      const inNeigh = String(s.neighborhood || '').toLowerCase().includes(q);
      const inProd = (s.products || []).some((p: any) => {
        const meta = getProductMeta(p);
        return (
          String(p.name || '').toLowerCase().includes(q) ||
          String(meta.pharmacy?.activeIngredient || '').toLowerCase().includes(q)
        );
      });
      return inName || inNeigh || inProd;
    }
    return true;
  });

  const openStore = async (store: any) => {
    if (cartStoreId && cartStoreId !== store.id && Object.keys(cart).length > 0) {
      setCart({});
      setPrescriptionUrl(null);
    }
    setCartStoreId(store.id);
    setQuote(null);
    setActiveStore(store);
    try {
      const res = await api.get(`/marketplace/stores/${store.id}`);
      if (res.data?.store) setActiveStore(res.data.store);
    } catch {}
  };

  const openProductDetailOrAdd = (product: any, forceDetail = false) => {
    const meta = getProductMeta(product);
    const hasVariants =
      (meta.fashion?.sizes?.length || 0) > 0 ||
      (meta.fashion?.colors?.length || 0) > 0 ||
      (meta.addons?.length || 0) > 0 ||
      (meta.gallery?.length || 0) > 0 ||
      Boolean(meta.electronics?.specs) ||
      Boolean(meta.pharmacy?.activeIngredient);

    if (forceDetail || hasVariants) {
      setCustomizingProduct(product);
      setActivePreviewPhoto(product.imageUrl || meta.gallery?.[0] || null);
      setSelectedSize(meta.fashion?.sizes?.[0] || '');
      setSelectedColor(meta.fashion?.colors?.[0] || '');
      setSelectedAddonNames([]);
      setCustomItemNote('');
      return;
    }
    updateCartQty(product, 1);
  };

  const confirmCustomizedProduct = () => {
    if (!customizingProduct) return;
    const meta = getProductMeta(customizingProduct);
    const chosen = (meta.addons || []).filter((o: any) => selectedAddonNames.includes(o.name));
    const addonsExtraXof = chosen.reduce((sum: number, o: any) => sum + (Number(o.priceXof) || 0), 0);

    const optParts: string[] = [];
    if (selectedSize) optParts.push(`Tam: ${selectedSize}`);
    if (selectedColor) optParts.push(`Cor: ${selectedColor}`);
    chosen.forEach((o: any) => optParts.push(o.priceXof > 0 ? `${o.name} (+${o.priceXof})` : o.name));
    const selectedOptions = optParts.join(' • ');

    if (activeStore) setCartStoreId(activeStore.id);
    setCart((prev) => {
      const cur = prev[customizingProduct.id];
      const nextQty = (cur?.quantity || 0) + 1;
      return {
        ...prev,
        [customizingProduct.id]: {
          product: customizingProduct,
          quantity: nextQty,
          notes: customItemNote.trim() || cur?.notes || '',
          selectedOptions: selectedOptions || cur?.selectedOptions || '',
          addonsExtraXof,
        },
      };
    });
    setCustomizingProduct(null);
  };

  const updateCartQty = (product: any, delta: number) => {
    if (activeStore) setCartStoreId(activeStore.id);
    setCart((prev) => {
      const cur = prev[product.id];
      const nextQty = (cur?.quantity || 0) + delta;
      const copy = { ...prev };
      if (nextQty <= 0) delete copy[product.id];
      else {
        copy[product.id] = {
          product,
          quantity: nextQty,
          notes: cur?.notes || '',
          selectedOptions: cur?.selectedOptions || '',
          addonsExtraXof: cur?.addonsExtraXof || 0,
        };
      }
      return copy;
    });
  };

  const updateCartNotes = (productId: string, notes: string) => {
    setCart((prev) => {
      if (!prev[productId]) return prev;
      return { ...prev, [productId]: { ...prev[productId], notes } };
    });
  };

  const cartItemsList = Object.values(cart);
  const cartCount = cartItemsList.reduce((a, b) => a + b.quantity, 0);
  const cartSubtotal = cartItemsList.reduce((a, b) => {
    const basePrice = b.product.promoPriceXof !== null ? Number(b.product.promoPriceXof) : Number(b.product.priceXof);
    return a + (basePrice + (b.addonsExtraXof || 0)) * b.quantity;
  }, 0);

  const cartHasRxItem = cartItemsList.some((entry) => Boolean(getProductMeta(entry.product).pharmacy?.requiresPrescription));
  const needsPrescription = Boolean(quote?.requiresPrescription || cartHasRxItem);

  const handleUploadPrescription = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permissão necessária', 'Autorize o acesso à galeria ou câmera para anexar a receita médica.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.9,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];

      setUploadingRx(true);
      const formData = new FormData();
      if (Platform.OS === 'web') {
        const resp = await fetch(asset.uri);
        const blob = await resp.blob();
        formData.append('image', blob, asset.fileName || `receita_${Date.now()}.jpg`);
      } else {
        formData.append('image', {
          uri: asset.uri,
          name: asset.fileName || `receita_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
        } as any);
      }

      const uploadRes = await api.post('/marketplace/orders/upload-prescription', formData, {
        headers:
          Platform.OS === 'web'
            ? ({ 'Content-Type': undefined } as any)
            : { 'Content-Type': 'multipart/form-data' },
        transformRequest: (data) => data,
      });

      if (uploadRes.data?.prescriptionUrl) {
        setPrescriptionUrl(uploadRes.data.prescriptionUrl);
      }
    } catch (err: any) {
      Alert.alert('Erro no Upload', err?.response?.data?.error || 'Não foi possível enviar a foto da receita.');
    } finally {
      setUploadingRx(false);
    }
  };

  const fetchOrderQuote = async (targetArea = area, targetCoupon = couponCode) => {
    if (!activeStore || cartItemsList.length === 0) return;
    try {
      const res = await api.post('/marketplace/orders/quote', {
        storeId: activeStore.id,
        items: cartItemsList.map((c) => ({
          productId: c.product.id,
          quantity: c.quantity,
          selectedOptions: c.selectedOptions || undefined,
          addonsExtraXof: c.addonsExtraXof || 0,
          notes: c.notes,
        })),
        deliveryLat: targetArea.lat,
        deliveryLng: targetArea.lng,
        couponCode: targetCoupon.trim() || undefined,
      });
      setQuote(res.data);
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Não foi possível calcular a entrega.');
    }
  };

  const openCheckout = async () => {
    if (!activeStore || cartItemsList.length === 0) return;
    setCheckoutOpen(true);
    await fetchOrderQuote(area, couponCode);
  };

  const submitOrder = async () => {
    if (!activeStore) return;
    if (needsPrescription && !prescriptionUrl) {
      Alert.alert('Receita Obrigatória', 'Anexe uma foto legível da receita médica para finalizar este pedido.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post('/marketplace/orders', {
        storeId: activeStore.id,
        items: cartItemsList.map((c) => ({
          productId: c.product.id,
          quantity: c.quantity,
          selectedOptions: c.selectedOptions || undefined,
          addonsExtraXof: c.addonsExtraXof || 0,
          notes: c.notes,
        })),
        couponCode: couponCode.trim() || undefined,
        paymentMethod,
        paymentPhone: paymentPhone.trim() || undefined,
        deliveryAddress: addressDetail.trim() ? `${area.name} - ${addressDetail.trim()}` : area.name,
        deliveryNeighborhood: area.name,
        deliveryLat: area.lat,
        deliveryLng: area.lng,
        ...(prescriptionUrl ? { prescriptionUrl } : {}),
        ...(activeStore.vertical === 'PHARMACY' ? { allowGenericSubstitution: allowGenericSub } : {}),
        ...(activeStore.vertical === 'GROCERY' ? { grocerySubstitutionRule: grocerySubRule } : {}),
      });
      setCheckoutOpen(false);
      setActiveStore(null);
      setCart({});
      setCartStoreId(null);
      setPrescriptionUrl(null);
      await loadData();
      setTab('orders');
      if (res.data?.order) setTrackingOrder({ ...res.data.order, whatsappUrl: res.data?.whatsapp?.whatsappUrl });
      Alert.alert(
        'Pedido Confirmado!',
        `Código ${res.data?.order?.orderCode}. Guarde seu PIN de entrega: ${res.data?.order?.deliveryPin}`
      );
    } catch (err: any) {
      Alert.alert('Erro no Pedido', err?.response?.data?.error || 'Falha ao enviar pedido.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRating = async () => {
    if (!ratingOrder) return;
    setSubmittingRating(true);
    try {
      await api.post(`/marketplace/orders/${ratingOrder.id}/rate`, {
        stars: ratingStars,
        comment: ratingComment.trim() || undefined,
      });
      setRatingOrder(null);
      setRatingComment('');
      await loadData();
      Alert.alert('Obrigado pela Avaliação!', 'Sua nota ajuda outros clientes em Bissau.');
    } catch {
      Alert.alert('Aviso', 'Não foi possível enviar sua avaliação.');
    } finally {
      setSubmittingRating(false);
    }
  };

  const handleRepeatOrder = async (ord: any) => {
    if (!ord?.storeId) return;
    try {
      const res = await api.get(`/marketplace/stores/${ord.storeId}`);
      const st = res.data?.store;
      if (!st) return;
      const rebuiltCart: Record<string, CartEntry> = {};
      for (const it of ord.items || []) {
        const prod = (st.products || []).find((p: any) => p.id === it.productId && p.isAvailable);
        if (prod) {
          rebuiltCart[prod.id] = {
            product: prod,
            quantity: it.quantity || 1,
            notes: it.notes || '',
            selectedOptions: it.selectedOptions || '',
            addonsExtraXof: 0,
          };
        }
      }
      setCartStoreId(st.id);
      setCart(rebuiltCart);
      setActiveStore(st);
    } catch {
      Alert.alert('Aviso', 'Não foi possível carregar os itens deste pedido.');
    }
  };

  const handleCancelOrder = (order: any) => {
    const isPrep = ['PREPARING', 'READY_FOR_PICKUP', 'DRIVER_ASSIGNED'].includes(order.status);
    Alert.alert(
      'Cancelar Pedido?',
      isPrep
        ? 'O pedido já foi aceito pela loja. Para itens perecíveis aplica-se taxa de proteção; produtos fechados têm reembolso de 95%.'
        : 'Como a loja ainda não iniciou o preparo, o cancelamento é 100% gratuito.',
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Confirmar Cancelamento',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await api.post(`/marketplace/orders/${order.id}/cancel`, {
                reason: 'Cancelado pelo cliente',
              });
              Alert.alert(
                'Pedido Cancelado',
                res.data?.refundedAmountXof > 0
                  ? `Estorno processado: ${res.data.refundedAmountXof} XOF`
                  : 'Pedido cancelado.'
              );
              setTrackingOrder(null);
              loadData();
            } catch (err: any) {
              Alert.alert('Aviso', err?.response?.data?.error || 'Não foi possível cancelar.');
            }
          },
        },
      ]
    );
  };

  const verticalIcon = (v: string): Illustration3DType => {
    const found = VERTICALS.find((item) => item.id === v);
    return found ? found.icon3d : 'store';
  };

  const freeDeliveryThreshold = Number(activeStore?.freeDeliveryMinXof || 0);
  const missingForFreeDelivery = freeDeliveryThreshold > 0 ? Math.max(0, freeDeliveryThreshold - cartSubtotal) : 0;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* Cabeçalho Branco Limpo */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          style={styles.iconBtn}
        >
          <Ionicons name="arrow-back" size={20} color="#0F172A" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Nô Bai Food & Shop</Text>
          <Text style={styles.headerSub}>Restaurantes, Farmácias, Eletrônicos & Moda</Text>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('MerchantPortal')} style={styles.merchantChip}>
          <Ionicons name="storefront" size={14} color="#0F172A" />
          <Text style={styles.merchantChipText}>Minha Loja</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs Explorar / Pedidos */}
      <View style={styles.tabsRow}>
        <TouchableOpacity
          onPress={() => setTab('explore')}
          style={[styles.tabBtn, tab === 'explore' && styles.tabBtnActive]}
        >
          <Text style={[styles.tabText, tab === 'explore' && styles.tabTextActive]}>Explorar Lojas</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('orders')}
          style={[styles.tabBtn, tab === 'orders' && styles.tabBtnActive]}
        >
          <Text style={[styles.tabText, tab === 'orders' && styles.tabTextActive]}>
            Meus Pedidos ({myOrders.length})
          </Text>
        </TouchableOpacity>
      </View>

      {tab === 'explore' ? (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadData();
              }}
              tintColor="#0F172A"
            />
          }
        >
          <View style={styles.heroCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <View style={styles.heroPill}>
                  <Text style={styles.heroBadge}>ECOSSISTEMA VERIFICADO NÔ BAI 245</Text>
                </View>
                <Text style={styles.heroTitle}>Tudo em Bissau: Comida, Farmácia, Tech & Moda</Text>
                <Text style={styles.heroDesc}>
                  Receita médica digital, garantia verificada e entrega rastreada com PIN de segurança.
                </Text>
              </View>
              <Illustration3D type="store" size={64} />
            </View>
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color="#64748B" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar prato, remédio, princípio ativo, iPhone ou loja..."
              placeholderTextColor="#94A3B8"
              style={styles.searchInput}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')}>
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <TouchableOpacity
              onPress={() => setOnlyFeatured(!onlyFeatured)}
              style={[styles.filterChip, onlyFeatured && styles.filterChipActive]}
            >
              <Text style={[styles.filterChipText, onlyFeatured && { color: '#0F172A' }]}>
                ⭐ Lojas Destaque
              </Text>
            </TouchableOpacity>
            <View style={styles.filterChip}>
              <Text style={styles.filterChipText}>🎟️ Cupom: NOBAI10</Text>
            </View>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 14 }}>
            {VERTICALS.map((v) => {
              const active = selectedVertical === v.id;
              return (
                <TouchableOpacity
                  key={v.id}
                  onPress={() => setSelectedVertical(v.id)}
                  style={[styles.catCard, active && styles.catCardActive]}
                >
                  <Illustration3D type={v.icon3d} size={40} />
                  <Text style={[styles.catLabel, active && { color: '#0F172A', fontWeight: '900' }]}>{v.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {brands.length > 0 && (
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.sectionTitle}>Marcas Oficiais ✓</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {brands.map((b) => (
                  <View key={b.id} style={styles.brandPill}>
                    <Illustration3D type={verticalIcon(b.vertical)} size={28} />
                    <Text style={styles.brandName}>{b.name}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          <Text style={styles.sectionTitle}>Estabelecimentos em Bissau ({filteredStores.length})</Text>
          {loading ? (
            <ActivityIndicator color="#0F172A" size="large" style={{ marginTop: 30 }} />
          ) : filteredStores.length === 0 ? (
            <View style={[styles.card, { alignItems: 'center', paddingVertical: 28 }]}>
              <Illustration3D type="store" size={58} />
              <Text style={styles.emptyTitle}>Nenhuma loja nesta categoria ainda</Text>
              <Text style={styles.emptySub}>
                Tem uma loja, farmácia ou restaurante em Bissau? Cadastre agora no Portal do Parceiro!
              </Text>
              <TouchableOpacity onPress={() => navigation.navigate('MerchantPortal')} style={styles.ctaBtn}>
                <Text style={styles.ctaBtnText}>Cadastrar Minha Loja Agora</Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredStores.map((store) => {
              const isOpenNow = store.effectiveIsOpen !== undefined ? store.effectiveIsOpen : store.isOpen;
              const totalEtaMin = (Number(store.prepTimeMinutes) || 25) + 12;

              return (
                <TouchableOpacity key={store.id} onPress={() => openStore(store)} activeOpacity={0.9}>
                  <View style={styles.storeCard}>
                    {store.bannerUrl && <Image source={{ uri: store.bannerUrl }} style={styles.storeCardBanner} />}
                    <View style={styles.storeCardTop}>
                      {store.logoUrl ? (
                        <Image source={{ uri: store.logoUrl }} style={styles.storeLogoImg} />
                      ) : (
                        <View style={styles.storeLogoFallback}>
                          <Illustration3D type={verticalIcon(store.vertical)} size={42} />
                        </View>
                      )}
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <Text style={styles.storeName} numberOfLines={1}>
                            {store.name}
                          </Text>
                          <View
                            style={[
                              styles.statusBadge,
                              { backgroundColor: isOpenNow ? '#DCFCE7' : '#FEE2E2' },
                            ]}
                          >
                            <Text style={{ color: isOpenNow ? '#15803D' : '#B91C1C', fontSize: 11, fontWeight: '800' }}>
                              {isOpenNow ? 'Aberta' : store.isTemporarilyPaused ? 'Pausada' : 'Fechada'}
                            </Text>
                          </View>
                        </View>

                        <Text style={styles.storeMeta}>
                          ⭐ {Number(store.ratingAvg || 5).toFixed(1)} ({store.ratingCount || 0}) • {store.neighborhood} • ⏱️{' '}
                          {store.prepTimeMinutes}–{totalEtaMin} min
                        </Text>

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                          {store.isFeatured && (
                            <View style={styles.badgeGold}>
                              <Text style={styles.badgeGoldText}>★ Loja Destaque</Text>
                            </View>
                          )}
                          {Number(store.freeDeliveryMinXof || 0) > 0 && (
                            <View style={styles.badgeGreen}>
                              <Text style={styles.badgeGreenText}>
                                🚚 Grátis &gt; {Number(store.freeDeliveryMinXof).toLocaleString('pt-PT')} XOF
                              </Text>
                            </View>
                          )}
                          <Text style={styles.storeMin}>
                            Mín. {Number(store.minOrderXof).toLocaleString('pt-PT')} XOF
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }}>
          {myOrders.length === 0 ? (
            <View style={[styles.card, { alignItems: 'center', paddingVertical: 28 }]}>
              <Illustration3D type="parcel" size={56} />
              <Text style={styles.emptyTitle}>Você ainda não fez pedidos</Text>
              <Text style={styles.emptySub}>Explore restaurantes, farmácias e lojas em Bissau.</Text>
            </View>
          ) : (
            myOrders.map((ord) => (
              <TouchableOpacity key={ord.id} onPress={() => setTrackingOrder(ord)} activeOpacity={0.9}>
                <View style={[styles.card, { marginBottom: 12 }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.orderCode}>
                      {ord.orderCode} • {ord.store?.name}
                    </Text>
                    <View style={{ backgroundColor: '#FEF9C3', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 }}>
                      <Text style={styles.orderStatus}>{ord.status}</Text>
                    </View>
                  </View>
                  <Text style={styles.orderTotal}>
                    Total: {Number(ord.totalXof).toLocaleString('pt-PT')} XOF ({ord.paymentMethod})
                  </Text>
                  <View style={styles.pinBanner}>
                    <Text style={styles.pinLabel}>PIN DE ENTREGA (informe ao entregador):</Text>
                    <Text style={styles.pinDigits}>{ord.deliveryPin}</Text>
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                    {ord.status === 'DELIVERED' && !ord.ratingStars && (
                      <TouchableOpacity
                        onPress={() => {
                          setRatingOrder(ord);
                          setRatingStars(5);
                          setRatingComment('');
                        }}
                        style={[styles.repeatOrderBtn, { flex: 1, marginTop: 0, backgroundColor: '#FEF9C3' }]}
                      >
                        <Ionicons name="star" size={14} color="#A16207" />
                        <Text style={{ color: '#A16207', fontWeight: '900', fontSize: 12 }}>Avaliar Loja</Text>
                      </TouchableOpacity>
                    )}

                    {['DELIVERED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STORE', 'CANCELLED_TIMEOUT'].includes(ord.status) && (
                      <TouchableOpacity
                        onPress={() => handleRepeatOrder(ord)}
                        style={[styles.repeatOrderBtn, { flex: 1, marginTop: 0 }]}
                      >
                        <Ionicons name="refresh" size={14} color="#0F172A" />
                        <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 12 }}>Repetir Pedido</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}

      {/* Modal Catálogo da Loja (Fundo Branco Multi-Ecossistema) */}
      <Modal visible={!!activeStore} animationType="slide" onRequestClose={() => setActiveStore(null)}>
        <View style={[styles.screen, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setActiveStore(null)} style={styles.iconBtn}>
              <Ionicons name="close" size={22} color="#0F172A" />
            </TouchableOpacity>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.headerTitle}>{activeStore?.name}</Text>
              <Text style={styles.headerSub}>
                {activeStore?.address} • ~{activeStore?.prepTimeMinutes} min
              </Text>
            </View>
          </View>

          {freeDeliveryThreshold > 0 && (
            <View style={styles.freeDeliveryBar}>
              <Ionicons name="bicycle" size={16} color="#15803D" />
              <Text style={{ color: '#166534', fontWeight: '800', fontSize: 12, flex: 1 }}>
                {missingForFreeDelivery > 0
                  ? `Faltam ${missingForFreeDelivery.toLocaleString('pt-PT')} XOF para ganhar Entrega Grátis!`
                  : '🎉 Parabéns! Você ganhou Entrega Grátis neste pedido!'}
              </Text>
            </View>
          )}

          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 130 }}>
            {activeStore?.bannerUrl && <Image source={{ uri: activeStore.bannerUrl }} style={styles.modalBanner} />}

            {(activeStore?.products || []).length === 0 ? (
              <Text style={{ color: '#64748B', textAlign: 'center', marginTop: 40 }}>
                Esta loja está atualizando o catálogo.
              </Text>
            ) : (
              (activeStore?.products || []).map((prod: any) => {
                const qty = cart[prod.id]?.quantity || 0;
                const price = prod.promoPriceXof !== null ? Number(prod.promoPriceXof) : Number(prod.priceXof);
                const meta = getProductMeta(prod);

                return (
                  <View key={prod.id} style={[styles.card, { marginBottom: 12 }]}>
                    <TouchableOpacity
                      onPress={() => openProductDetailOrAdd(prod, true)}
                      activeOpacity={0.85}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
                    >
                      {prod.imageUrl ? (
                        <Image source={{ uri: prod.imageUrl }} style={styles.prodImg} />
                      ) : (
                        <View style={styles.prodImgPlaceholder}>
                          <Illustration3D type={verticalIcon(activeStore?.vertical)} size={36} />
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.prodName}>{prod.name}</Text>

                        {/* Badges Específicos por Vertical */}
                        {meta.pharmacy && (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                            <View
                              style={{
                                backgroundColor: meta.pharmacy.requiresPrescription ? '#DBEAFE' : '#DCFCE7',
                                paddingHorizontal: 7,
                                paddingVertical: 2,
                                borderRadius: 99,
                              }}
                            >
                              <Text
                                style={{
                                  color: meta.pharmacy.requiresPrescription ? '#1D4ED8' : '#15803D',
                                  fontSize: 10,
                                  fontWeight: '800',
                                }}
                              >
                                {meta.pharmacy.requiresPrescription ? '📋 Receita Obrigatória (RX)' : '✓ Venda Livre'}
                              </Text>
                            </View>
                            {!!meta.pharmacy.dosage && (
                              <Text style={{ color: '#475569', fontSize: 11, fontWeight: '700' }}>
                                {meta.pharmacy.dosage} {meta.pharmacy.presentation ? `• ${meta.pharmacy.presentation}` : ''}
                              </Text>
                            )}
                          </View>
                        )}

                        {meta.electronics && (
                          <Text style={{ color: '#0369A1', fontSize: 11, fontWeight: '800', marginTop: 3 }}>
                            🛡️ {meta.electronics.condition === 'REFURBISHED' ? 'Seminovo' : 'Novo Lacrado'}
                            {meta.electronics.warrantyLabel ? ` • Garantia ${meta.electronics.warrantyLabel}` : ''}
                          </Text>
                        )}

                        {meta.fashion && (meta.fashion.sizes?.length > 0 || meta.fashion.colors?.length > 0) && (
                          <Text style={{ color: '#7E22CE', fontSize: 11, fontWeight: '700', marginTop: 3 }}>
                            {meta.fashion.sizes?.length ? `Tam: ${meta.fashion.sizes.join('/')}` : ''}
                            {meta.fashion.colors?.length ? ` • Cores: ${meta.fashion.colors.join(', ')}` : ''}
                          </Text>
                        )}

                        {meta.grocery?.unitLabel && (
                          <Text style={{ color: '#475569', fontSize: 11, fontWeight: '700', marginTop: 3 }}>
                            📦 {meta.grocery.unitLabel}
                          </Text>
                        )}

                        {!!prod.description && (
                          <Text style={styles.prodDesc} numberOfLines={2}>
                            {prod.description}
                          </Text>
                        )}

                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                          <Text style={styles.prodPrice}>{price.toLocaleString('pt-PT')} XOF</Text>
                          {prod.promoPriceXof !== null && (
                            <Text style={styles.prodOldPrice}>
                              {Number(prod.priceXof).toLocaleString('pt-PT')} XOF
                            </Text>
                          )}
                          {Number(prod.salesCount || 0) > 0 && (
                            <Text style={{ color: '#EA580C', fontSize: 10.5, fontWeight: '800' }}>
                              🔥 +{prod.salesCount} vendidos
                            </Text>
                          )}
                        </View>
                        {!prod.isAvailable && (
                          <Text style={{ color: '#DC2626', fontSize: 11, fontWeight: '800', marginTop: 2 }}>
                            Esgotado hoje
                          </Text>
                        )}
                      </View>

                      {prod.isAvailable && (
                        <View style={styles.qtyRow}>
                          {qty > 0 && (
                            <>
                              <TouchableOpacity onPress={() => updateCartQty(prod, -1)} style={styles.qtyBtn}>
                                <Text style={styles.qtyBtnText}>-</Text>
                              </TouchableOpacity>
                              <Text style={styles.qtyVal}>{qty}</Text>
                            </>
                          )}
                          <TouchableOpacity
                            onPress={() => openProductDetailOrAdd(prod, false)}
                            style={[styles.qtyBtn, { backgroundColor: '#FACC15' }]}
                          >
                            <Text style={[styles.qtyBtnText, { color: '#0F172A' }]}>+</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </TouchableOpacity>

                    {qty > 0 && (
                      <>
                        {!!cart[prod.id]?.selectedOptions && (
                          <Text style={{ color: '#15803D', fontSize: 11.5, fontWeight: '700', marginTop: 6 }}>
                            Seleção: {cart[prod.id].selectedOptions}
                          </Text>
                        )}
                        <TextInput
                          value={cart[prod.id]?.notes || ''}
                          onChangeText={(txt) => updateCartNotes(prod.id, txt)}
                          placeholder="Observação do item (opcional)"
                          placeholderTextColor="#94A3B8"
                          style={styles.noteInput}
                        />
                      </>
                    )}
                  </View>
                );
              })
            )}
          </ScrollView>

          {cartCount > 0 && (
            <TouchableOpacity
              onPress={openCheckout}
              style={[styles.cartFloatBtn, { bottom: Math.max(16, insets.bottom + 8) }]}
            >
              <Text style={styles.cartFloatText}>
                Ver Sacola ({cartCount} {cartCount === 1 ? 'item' : 'itens'})
              </Text>
              <Text style={styles.cartFloatText}>{cartSubtotal.toLocaleString('pt-PT')} XOF</Text>
            </TouchableOpacity>
          )}
        </View>
      </Modal>

      {/* Modal Ficha Técnica / Grade Tamanho×Cor / Multi-Fotos / Adicionais */}
      <Modal
        visible={!!customizingProduct}
        transparent
        animationType="slide"
        onRequestClose={() => setCustomizingProduct(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.sheetCard}>
            <ScrollView style={{ maxHeight: 540 }}>
              {(() => {
                if (!customizingProduct) return null;
                const meta = getProductMeta(customizingProduct);
                const allPhotos = [
                  ...(customizingProduct.imageUrl ? [customizingProduct.imageUrl] : []),
                  ...(meta.gallery || []),
                ];
                return (
                  <>
                    {activePreviewPhoto && (
                      <Image
                        source={{ uri: activePreviewPhoto }}
                        style={{ width: '100%', height: 190, borderRadius: 14, marginBottom: 10, resizeMode: 'cover' }}
                      />
                    )}
                    {allPhotos.length > 1 && (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                        {allPhotos.map((uri: string, i: number) => (
                          <TouchableOpacity key={i} onPress={() => setActivePreviewPhoto(uri)} style={{ marginRight: 8 }}>
                            <Image
                              source={{ uri }}
                              style={{
                                width: 52,
                                height: 52,
                                borderRadius: 10,
                                borderWidth: activePreviewPhoto === uri ? 2 : 1,
                                borderColor: activePreviewPhoto === uri ? '#FACC15' : '#CBD5E1',
                              }}
                            />
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    )}

                    <Text style={{ color: '#0F172A', fontSize: 18, fontWeight: '900' }}>{customizingProduct.name}</Text>
                    {!!customizingProduct.description && (
                      <Text style={{ color: '#475569', fontSize: 12.5, marginTop: 4 }}>{customizingProduct.description}</Text>
                    )}

                    {/* Card Ficha Farmácia */}
                    {meta.pharmacy && (
                      <View style={styles.detailSpecBox}>
                        <Text style={styles.detailSpecTitle}>💊 Informações Farmacêuticas</Text>
                        {!!meta.pharmacy.activeIngredient && (
                          <Text style={styles.detailSpecLine}>Princípio Ativo: {meta.pharmacy.activeIngredient}</Text>
                        )}
                        {!!meta.pharmacy.dosage && (
                          <Text style={styles.detailSpecLine}>Dosagem: {meta.pharmacy.dosage}</Text>
                        )}
                        {!!meta.pharmacy.presentation && (
                          <Text style={styles.detailSpecLine}>Apresentação: {meta.pharmacy.presentation}</Text>
                        )}
                        {!!meta.pharmacy.laboratory && (
                          <Text style={styles.detailSpecLine}>Laboratório: {meta.pharmacy.laboratory}</Text>
                        )}
                        {meta.pharmacy.requiresPrescription && (
                          <Text style={{ color: '#1D4ED8', fontWeight: '800', fontSize: 12, marginTop: 4 }}>
                            ⚠️ A foto da receita médica será solicitada na finalização do pedido.
                          </Text>
                        )}
                      </View>
                    )}

                    {/* Card Ficha Eletrônicos (Amazon) */}
                    {meta.electronics && (
                      <View style={styles.detailSpecBox}>
                        <Text style={styles.detailSpecTitle}>⚡ Especificações & Garantia</Text>
                        <Text style={styles.detailSpecLine}>
                          Condição: {meta.electronics.condition === 'REFURBISHED' ? 'Seminovo Revisado' : 'Novo Lacrado'}
                        </Text>
                        {!!meta.electronics.warrantyLabel && (
                          <Text style={styles.detailSpecLine}>Garantia: {meta.electronics.warrantyLabel}</Text>
                        )}
                        {!!meta.electronics.voltage && (
                          <Text style={styles.detailSpecLine}>Voltagem: {meta.electronics.voltage}</Text>
                        )}
                        {!!meta.electronics.specs && (
                          <Text style={styles.detailSpecLine}>Ficha Técnica: {meta.electronics.specs}</Text>
                        )}
                      </View>
                    )}

                    {/* Grade de Tamanhos & Cores (Shein / TikTok Shop) */}
                    {meta.fashion?.sizes?.length > 0 && (
                      <View style={{ marginTop: 12 }}>
                        <Text style={styles.fieldLabel}>Selecione o Tamanho:</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          {meta.fashion.sizes.map((sz: string) => (
                            <TouchableOpacity
                              key={sz}
                              onPress={() => setSelectedSize(sz)}
                              style={[styles.sizeChip, selectedSize === sz && styles.sizeChipActive]}
                            >
                              <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12.5 }}>{sz}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    {meta.fashion?.colors?.length > 0 && (
                      <View style={{ marginTop: 12 }}>
                        <Text style={styles.fieldLabel}>Selecione a Cor / Tom:</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          {meta.fashion.colors.map((cl: string) => (
                            <TouchableOpacity
                              key={cl}
                              onPress={() => setSelectedColor(cl)}
                              style={[styles.sizeChip, selectedColor === cl && styles.sizeChipActive]}
                            >
                              <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 12.5 }}>{cl}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    {!!meta.fashion?.sizeGuide && (
                      <View style={[styles.detailSpecBox, { marginTop: 10 }]}>
                        <Text style={styles.detailSpecTitle}>📏 Guia de Medidas & Troca</Text>
                        <Text style={styles.detailSpecLine}>{meta.fashion.sizeGuide}</Text>
                        <Text style={{ color: '#15803D', fontSize: 11.5, fontWeight: '800', marginTop: 3 }}>
                          ✓ Garantia de troca em até {meta.fashion.exchangeDays || 7} dias
                        </Text>
                      </View>
                    )}

                    {/* Adicionais / Acessórios */}
                    {(meta.addons || []).length > 0 && (
                      <View style={{ marginTop: 12 }}>
                        <Text style={styles.fieldLabel}>Adicionais / Acessórios Opcionais:</Text>
                        {meta.addons.map((opt: any) => {
                          const checked = selectedAddonNames.includes(opt.name);
                          return (
                            <TouchableOpacity
                              key={opt.name}
                              onPress={() =>
                                setSelectedAddonNames((prev) =>
                                  prev.includes(opt.name) ? prev.filter((x) => x !== opt.name) : [...prev, opt.name]
                                )
                              }
                              style={[styles.addonRow, checked && styles.addonRowActive]}
                            >
                              <Ionicons
                                name={checked ? 'checkbox' : 'square-outline'}
                                size={20}
                                color={checked ? '#16A34A' : '#64748B'}
                              />
                              <Text style={{ flex: 1, color: '#0F172A', fontWeight: '700', marginLeft: 8 }}>{opt.name}</Text>
                              <Text style={{ color: '#15803D', fontWeight: '800', fontSize: 12.5 }}>
                                {opt.priceXof > 0 ? `+${Number(opt.priceXof).toLocaleString('pt-PT')} XOF` : 'Grátis'}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}

                    <TextInput
                      value={customItemNote}
                      onChangeText={setCustomItemNote}
                      placeholder="Observação para a loja (opcional)"
                      placeholderTextColor="#94A3B8"
                      style={[styles.input, { marginTop: 10 }]}
                    />
                  </>
                );
              })()}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <TouchableOpacity
                onPress={() => setCustomizingProduct(null)}
                style={[styles.ctaBtn, { flex: 1, backgroundColor: '#F1F5F9' }]}
              >
                <Text style={[styles.ctaBtnText, { color: '#334155' }]}>Cancelar</Text>
              </TouchableOpacity>
              {customizingProduct?.isAvailable && (
                <TouchableOpacity onPress={confirmCustomizedProduct} style={[styles.ctaBtn, { flex: 2 }]}>
                  <Text style={styles.ctaBtnText}>Adicionar à Sacola</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Checkout (Fundo Branco + Receita Médica RX + Substituição Mercado) */}
      <Modal visible={checkoutOpen} animationType="slide" onRequestClose={() => setCheckoutOpen(false)}>
        <View style={[styles.screen, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setCheckoutOpen(false)} style={styles.iconBtn}>
              <Ionicons name="arrow-back" size={20} color="#0F172A" />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { marginLeft: 12 }]}>Finalizar Pedido</Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
            {/* Upload Obrigatório de Receita Médica (Farmácia RX) */}
            {needsPrescription && (
              <View style={styles.rxCheckoutCard}>
                <Text style={{ color: '#1E3A8A', fontWeight: '900', fontSize: 14 }}>
                  📋 Receita Médica Obrigatória (RX)
                </Text>
                <Text style={{ color: '#334155', fontSize: 12, marginTop: 3, marginBottom: 10 }}>
                  Seu carrinho contém medicamento sujeito a prescrição. Anexe uma foto nítida da receita médica para a farmácia validar.
                </Text>
                <TouchableOpacity
                  onPress={handleUploadPrescription}
                  disabled={uploadingRx}
                  style={styles.rxUploadBtn}
                >
                  {prescriptionUrl ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Image source={{ uri: prescriptionUrl }} style={{ width: 46, height: 46, borderRadius: 8 }} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: '#15803D', fontWeight: '900', fontSize: 13 }}>
                          ✓ Receita Anexada com Sucesso
                        </Text>
                        <Text style={{ color: '#475569', fontSize: 11 }}>Toque para substituir a foto</Text>
                      </View>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons name="document-attach" size={22} color="#1D4ED8" />
                      <Text style={{ color: '#1D4ED8', fontWeight: '900', fontSize: 13 }}>
                        {uploadingRx ? 'Enviando foto da receita...' : 'Anexar Foto da Receita Médica *'}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {/* Autorização de Genérico (Farmácia) */}
            {activeStore?.vertical === 'PHARMACY' && (
              <View style={styles.prefBox}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 13 }}>
                    💊 Autorizar medicamento genérico equivalente?
                  </Text>
                  <Text style={{ color: '#64748B', fontSize: 11 }}>
                    Caso falte a marca exata, o farmacêutico pode enviar o mesmo princípio ativo.
                  </Text>
                </View>
                <Switch
                  value={allowGenericSub}
                  onValueChange={setAllowGenericSub}
                  trackColor={{ false: '#CBD5E1', true: '#22C55E' }}
                  thumbColor="#FFFFFF"
                />
              </View>
            )}

            {/* Regra de Substituição de Falta (Mercado) */}
            {activeStore?.vertical === 'GROCERY' && (
              <View style={styles.prefBoxCol}>
                <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 13, marginBottom: 8 }}>
                  🛒 Se algum produto faltar na prateleira:
                </Text>
                {GROCERY_SUB_RULES.map((rule) => (
                  <TouchableOpacity
                    key={rule}
                    onPress={() => setGrocerySubRule(rule)}
                    style={[styles.ruleRow, grocerySubRule === rule && styles.ruleRowActive]}
                  >
                    <Ionicons
                      name={grocerySubRule === rule ? 'radio-button-on' : 'radio-button-off'}
                      size={18}
                      color={grocerySubRule === rule ? '#16A34A' : '#64748B'}
                    />
                    <Text style={{ color: '#0F172A', fontSize: 12.5, fontWeight: '700', marginLeft: 8 }}>{rule}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {(savedFavorites?.home || savedFavorites?.work) && (
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                {savedFavorites?.home && (
                  <TouchableOpacity
                    onPress={() => {
                      const h = savedFavorites.home;
                      setAddressDetail(h.referencePoint ? `${h.address} (${h.referencePoint})` : h.address);
                      const m = BISSAU_AREAS.find((a) => h.address.toLowerCase().includes(a.name.toLowerCase()));
                      if (m) {
                        setArea(m);
                        fetchOrderQuote(m, couponCode);
                      }
                    }}
                    style={styles.savedFavBtn}
                  >
                    <Ionicons name="home" size={14} color="#A16207" />
                    <Text style={{ color: '#A16207', fontSize: 12, fontWeight: '800' }}>Usar Minha Casa</Text>
                  </TouchableOpacity>
                )}
                {savedFavorites?.work && (
                  <TouchableOpacity
                    onPress={() => {
                      const w = savedFavorites.work;
                      setAddressDetail(w.referencePoint ? `${w.address} (${w.referencePoint})` : w.address);
                      const m = BISSAU_AREAS.find((a) => w.address.toLowerCase().includes(a.name.toLowerCase()));
                      if (m) {
                        setArea(m);
                        fetchOrderQuote(m, couponCode);
                      }
                    }}
                    style={styles.savedFavBtn}
                  >
                    <Ionicons name="briefcase" size={14} color="#1D4ED8" />
                    <Text style={{ color: '#1D4ED8', fontSize: 12, fontWeight: '800' }}>Usar Trabalho</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            <Text style={styles.fieldLabel}>Bairro de Entrega em Bissau</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {BISSAU_AREAS.map((a) => (
                <TouchableOpacity
                  key={a.name}
                  onPress={() => {
                    setArea(a);
                    fetchOrderQuote(a, couponCode);
                  }}
                  style={[styles.areaChip, area.name === a.name && styles.areaChipActive]}
                >
                  <Text
                    style={{
                      color: area.name === a.name ? '#0F172A' : '#475569',
                      fontWeight: '800',
                      fontSize: 12,
                    }}
                  >
                    {a.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={styles.fieldLabel}>Ponto de Referência / Rua / Casa</Text>
            <TextInput
              value={addressDetail}
              onChangeText={setAddressDetail}
              placeholder="Ex: Perto da mesquita / casa portão verde..."
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Cupom Promocional (opcional)</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <TextInput
                value={couponCode}
                onChangeText={setCouponCode}
                autoCapitalize="characters"
                placeholder="Ex: NOBAI10 ou BEMVINDO"
                placeholderTextColor="#94A3B8"
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
              />
              <TouchableOpacity
                onPress={() => fetchOrderQuote(area, couponCode)}
                style={{ backgroundColor: '#0F172A', paddingHorizontal: 16, borderRadius: 12, justifyContent: 'center' }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12 }}>Aplicar</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>Forma de Pagamento</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
              <TouchableOpacity
                onPress={() => setPaymentMethod('ORANGE_MONEY')}
                style={[styles.payCard, paymentMethod === 'ORANGE_MONEY' && styles.payCardActive]}
              >
                <Text style={styles.payTitle}>Orange Money</Text>
                <Text style={styles.paySub}>Automático #144#</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setPaymentMethod('CASH')}
                style={[styles.payCard, paymentMethod === 'CASH' && styles.payCardActive]}
              >
                <Text style={styles.payTitle}>Dinheiro</Text>
                <Text style={styles.paySub}>Pagar ao entregador</Text>
              </TouchableOpacity>
            </View>

            {paymentMethod === 'ORANGE_MONEY' && (
              <>
                <Text style={styles.fieldLabel}>Número Orange Money (opcional)</Text>
                <TextInput
                  value={paymentPhone}
                  onChangeText={setPaymentPhone}
                  keyboardType="phone-pad"
                  placeholder="95XXXXXXX"
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
              </>
            )}

            <View style={[styles.card, { marginBottom: 16, backgroundColor: '#FFFBEB', borderColor: '#FDE047' }]}>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Subtotal</Text>
                <Text style={styles.sumVal}>{(quote?.subtotalXof ?? cartSubtotal).toLocaleString('pt-PT')} XOF</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>
                  Taxa de Entrega ({quote?.distanceKm ?? 2.5} km •{' '}
                  {quote?.recommendedVehicle === 'MOTO_CARRO' ? 'Moto-Carro' : 'Moto'})
                </Text>
                <Text style={[styles.sumVal, quote?.freeDeliveryApplied && { color: '#15803D', fontWeight: '900' }]}>
                  {quote?.freeDeliveryApplied
                    ? 'GRÁTIS'
                    : `${(quote?.deliveryFeeXof ?? 700).toLocaleString('pt-PT')} XOF`}
                </Text>
              </View>
              {Number(quote?.discountXof || 0) > 0 && (
                <View style={styles.sumRow}>
                  <Text style={[styles.sumLabel, { color: '#15803D', fontWeight: '800' }]}>
                    {quote?.couponLabel || 'Desconto Cupom'}
                  </Text>
                  <Text style={[styles.sumVal, { color: '#15803D' }]}>
                    -{Number(quote.discountXof).toLocaleString('pt-PT')} XOF
                  </Text>
                </View>
              )}
              <View
                style={[
                  styles.sumRow,
                  {
                    borderTopWidth: 1,
                    borderTopColor: '#E2E8F0',
                    paddingTop: 10,
                    marginTop: 6,
                  },
                ]}
              >
                <Text style={[styles.sumLabel, { color: '#0F172A', fontWeight: '900' }]}>Total a Pagar</Text>
                <Text style={[styles.sumVal, { color: '#0F172A', fontSize: 18, fontWeight: '900' }]}>
                  {(quote?.totalXof ?? cartSubtotal + 700).toLocaleString('pt-PT')} XOF
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={submitOrder}
              disabled={submitting || (needsPrescription && !prescriptionUrl)}
              style={[
                styles.ctaBtn,
                needsPrescription && !prescriptionUrl && { backgroundColor: '#E2E8F0' },
              ]}
            >
              {submitting ? (
                <ActivityIndicator color="#0F172A" />
              ) : (
                <Text style={styles.ctaBtnText}>
                  {needsPrescription && !prescriptionUrl
                    ? 'Anexe a Receita Médica Acima'
                    : 'Confirmar Pedido Agora'}
                </Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Rastreamento do Pedido */}
      <Modal visible={!!trackingOrder} animationType="slide" onRequestClose={() => setTrackingOrder(null)}>
        <View style={[styles.screen, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setTrackingOrder(null)} style={styles.iconBtn}>
              <Ionicons name="close" size={22} color="#0F172A" />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { marginLeft: 12 }]}>Pedido {trackingOrder?.orderCode}</Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <View style={[styles.card, { marginBottom: 14, backgroundColor: '#F0FDF4', borderColor: '#86EFAC' }]}>
              <Text style={styles.pinLabel}>SEU PIN DE SEGURANÇA PARA ENTREGA</Text>
              <Text style={[styles.pinDigits, { fontSize: 32, marginVertical: 6 }]}>{trackingOrder?.deliveryPin}</Text>
              <Text style={{ color: '#334155', fontSize: 12 }}>
                Informe este código de 4 dígitos somente quando receber o pedido em mãos.
              </Text>
            </View>

            {trackingOrder?.metadata?.serialNumber && (
              <View style={[styles.card, { marginBottom: 14, backgroundColor: '#EFF6FF', borderColor: '#93C5FD' }]}>
                <Text style={{ color: '#1E3A8A', fontWeight: '900', fontSize: 13 }}>
                  🛡️ Garantia Registrada pela Loja
                </Text>
                <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 14, marginTop: 4 }}>
                  IMEI / Nº de Série: {trackingOrder.metadata.serialNumber}
                </Text>
              </View>
            )}

            <View style={[styles.card, { marginBottom: 14 }]}>
              <Text style={{ color: '#0F172A', fontWeight: '900', marginBottom: 12, fontSize: 15 }}>
                Andamento da Entrega
              </Text>
              {STATUS_STEPS.map((st, idx) => {
                const currentIdx = STATUS_STEPS.findIndex((s) => s.key === trackingOrder?.status);
                const done = currentIdx >= idx;
                return (
                  <View key={st.key} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 10 }}>
                    <Ionicons
                      name={done ? 'checkmark-circle' : 'ellipse-outline'}
                      size={22}
                      color={done ? '#16A34A' : '#CBD5E1'}
                    />
                    <Text style={{ color: done ? '#0F172A' : '#94A3B8', fontWeight: done ? '800' : '600', fontSize: 14 }}>
                      {st.label}
                    </Text>
                  </View>
                );
              })}
            </View>

            {trackingOrder &&
              !['DELIVERED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STORE', 'CANCELLED_TIMEOUT'].includes(
                trackingOrder.status
              ) && (
                <TouchableOpacity
                  onPress={() => handleCancelOrder(trackingOrder)}
                  style={[styles.ctaBtn, { backgroundColor: '#FEE2E2', borderWidth: 1, borderColor: '#FCA5A5' }]}
                >
                  <Text style={[styles.ctaBtnText, { color: '#B91C1C' }]}>Cancelar Pedido</Text>
                </TouchableOpacity>
              )}
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Avaliação Pós-Entrega (Estrelas + Comentário) */}
      <Modal visible={!!ratingOrder} transparent animationType="fade" onRequestClose={() => setRatingOrder(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.sheetCard}>
            <Text style={{ color: '#0F172A', fontSize: 18, fontWeight: '900' }}>
              Avaliar {ratingOrder?.store?.name}
            </Text>
            <Text style={{ color: '#64748B', fontSize: 12.5, marginTop: 2, marginBottom: 14 }}>
              Como foi a qualidade dos produtos e a entrega?
            </Text>
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, marginBottom: 16 }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity key={star} onPress={() => setRatingStars(star)}>
                  <Ionicons
                    name={star <= ratingStars ? 'star' : 'star-outline'}
                    size={36}
                    color={star <= ratingStars ? '#F59E0B' : '#CBD5E1'}
                  />
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={ratingComment}
              onChangeText={setRatingComment}
              placeholder="Escreva um elogio ou sugestão (opcional)..."
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity
                onPress={() => setRatingOrder(null)}
                style={[styles.ctaBtn, { flex: 1, backgroundColor: '#F1F5F9' }]}
              >
                <Text style={[styles.ctaBtnText, { color: '#334155' }]}>Fechar</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSubmitRating} disabled={submittingRating} style={[styles.ctaBtn, { flex: 2 }]}>
                <Text style={styles.ctaBtnText}>{submittingRating ? 'Enviando...' : 'Enviar Avaliação'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#0F172A', fontSize: 17, fontWeight: '900' },
  headerSub: { color: '#64748B', fontSize: 12 },
  merchantChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FACC15',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
  },
  merchantChipText: { color: '#0F172A', fontWeight: '900', fontSize: 12 },
  tabsRow: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 10, gap: 10 },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  tabText: { color: '#475569', fontWeight: '700', fontSize: 13 },
  tabTextActive: { color: '#FFFFFF', fontWeight: '800' },
  heroCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#FDE047',
    marginBottom: 14,
  },
  heroPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF08A',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  heroBadge: { color: '#854D0E', fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  heroTitle: { color: '#0F172A', fontSize: 17, fontWeight: '900', marginTop: 6 },
  heroDesc: { color: '#475569', fontSize: 12, marginTop: 4, lineHeight: 17 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 46,
    gap: 8,
  },
  searchInput: { flex: 1, color: '#0F172A', fontSize: 14 },
  filterChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 99,
  },
  filterChipActive: { backgroundColor: '#FEF9C3', borderColor: '#FACC15' },
  filterChipText: { color: '#475569', fontSize: 11.5, fontWeight: '800' },
  catCard: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 10,
    borderRadius: 16,
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    minWidth: 80,
  },
  catCardActive: { borderColor: '#FACC15', backgroundColor: '#FEF9C3' },
  catLabel: { color: '#475569', fontSize: 11.5, fontWeight: '700', marginTop: 4 },
  sectionTitle: { color: '#0F172A', fontSize: 16, fontWeight: '900', marginBottom: 10 },
  brandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    marginRight: 8,
    gap: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  brandName: { color: '#0F172A', fontWeight: '800', fontSize: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  storeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  storeCardBanner: { width: '100%', height: 126, resizeMode: 'cover' },
  storeCardTop: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  storeLogoImg: { width: 56, height: 56, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0' },
  storeLogoFallback: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeName: { color: '#0F172A', fontSize: 16, fontWeight: '900', flex: 1 },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99 },
  storeMeta: { color: '#475569', fontSize: 12, marginTop: 3 },
  storeMin: { color: '#64748B', fontSize: 11, fontWeight: '700' },
  badgeGold: { backgroundColor: '#FEF9C3', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
  badgeGoldText: { color: '#A16207', fontSize: 10.5, fontWeight: '800' },
  badgeGreen: { backgroundColor: '#DCFCE7', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
  badgeGreenText: { color: '#15803D', fontSize: 10.5, fontWeight: '800' },
  emptyTitle: { color: '#0F172A', fontSize: 16, fontWeight: '900', marginTop: 12 },
  emptySub: { color: '#64748B', fontSize: 13, textAlign: 'center', marginTop: 6, marginBottom: 16 },
  ctaBtn: {
    backgroundColor: '#FACC15',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  ctaBtnText: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  freeDeliveryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#86EFAC',
  },
  modalBanner: { width: '100%', height: 150, borderRadius: 18, marginBottom: 14, resizeMode: 'cover' },
  prodImg: { width: 74, height: 74, borderRadius: 14 },
  prodImgPlaceholder: {
    width: 74,
    height: 74,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prodName: { color: '#0F172A', fontSize: 15, fontWeight: '800' },
  prodDesc: { color: '#64748B', fontSize: 12, marginTop: 2 },
  prodPrice: { color: '#15803D', fontSize: 14.5, fontWeight: '900' },
  prodOldPrice: { color: '#94A3B8', fontSize: 12, textDecorationLine: 'line-through' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  qtyBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyBtnText: { color: '#0F172A', fontWeight: '900', fontSize: 16 },
  qtyVal: { color: '#0F172A', fontWeight: '900', fontSize: 15 },
  noteInput: {
    marginTop: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 38,
    color: '#0F172A',
    fontSize: 12,
  },
  cartFloatBtn: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: '#0F172A',
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 15,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cartFloatText: { color: '#FACC15', fontWeight: '900', fontSize: 15 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  detailSpecBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    marginTop: 10,
  },
  detailSpecTitle: { color: '#0F172A', fontWeight: '900', fontSize: 12.5, marginBottom: 4 },
  detailSpecLine: { color: '#334155', fontSize: 12, marginTop: 2 },
  sizeChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  sizeChipActive: { backgroundColor: '#FEF9C3', borderColor: '#FACC15', borderWidth: 2 },
  addonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    marginBottom: 8,
  },
  addonRowActive: { borderColor: '#22C55E', backgroundColor: '#F0FDF4' },
  rxCheckoutCard: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1.5,
    borderColor: '#93C5FD',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  rxUploadBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#3B82F6',
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prefBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  prefBoxCol: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    marginBottom: 6,
  },
  ruleRowActive: { backgroundColor: '#F0FDF4', borderWidth: 1, borderColor: '#86EFAC' },
  savedFavBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE047',
    borderRadius: 12,
    paddingVertical: 9,
  },
  fieldLabel: { color: '#334155', fontSize: 12, fontWeight: '800', marginBottom: 6, marginTop: 4 },
  areaChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    marginRight: 8,
  },
  areaChipActive: { backgroundColor: '#FACC15', borderColor: '#FACC15' },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    color: '#0F172A',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 12,
  },
  payCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  payCardActive: { borderColor: '#FACC15', backgroundColor: '#FFFBEB', borderWidth: 2 },
  payTitle: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  paySub: { color: '#64748B', fontSize: 11, marginTop: 2 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  sumLabel: { color: '#475569', fontSize: 13 },
  sumVal: { color: '#0F172A', fontWeight: '700', fontSize: 13 },
  orderCode: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  orderStatus: { color: '#A16207', fontWeight: '800', fontSize: 11 },
  orderTotal: { color: '#475569', fontSize: 13, marginTop: 4 },
  pinBanner: {
    marginTop: 10,
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    padding: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#FDE047',
  },
  pinLabel: { color: '#475569', fontSize: 11, fontWeight: '800' },
  pinDigits: { color: '#0F172A', fontSize: 20, fontWeight: '900', letterSpacing: 2 },
  repeatOrderBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F1F5F9',
    paddingVertical: 9,
    borderRadius: 10,
  },
});
