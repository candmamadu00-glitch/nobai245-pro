import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Modal, Alert, ActivityIndicator, Linking, RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';

const VERTICALS: Array<{ id: string; label: string; icon3d: Illustration3DType }> = [
  { id: 'ALL', label: 'Tudo', icon3d: 'store' },
  { id: 'RESTAURANT', label: 'Comida', icon3d: 'food' },
  { id: 'GROCERY', label: 'Mercado', icon3d: 'grocery' },
  { id: 'PHARMACY', label: 'Farmácia', icon3d: 'pharmacy' },
  { id: 'ELECTRONICS', label: 'Eletrônicos', icon3d: 'electronics' },
  { id: 'COSMETICS', label: 'Cosméticos', icon3d: 'cosmetics' },
  { id: 'FASHION', label: 'Moda', icon3d: 'fashion' },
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

const STATUS_STEPS = [
  { key: 'AWAITING_STORE', label: 'Enviado à Loja' },
  { key: 'PREPARING', label: 'Em Preparo' },
  { key: 'READY_FOR_PICKUP', label: 'Pronto p/ Coleta' },
  { key: 'OUT_FOR_DELIVERY', label: 'Saiu p/ Entrega' },
  { key: 'DELIVERED', label: 'Entregue' },
];

export function MarketplaceHub() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const [tab, setTab] = useState<'explore' | 'orders'>('explore');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedVertical, setSelectedVertical] = useState('ALL');
  const [search, setSearch] = useState('');
  const [brands, setBrands] = useState<any[]>([]);
  const [stores, setStores] = useState<any[]>([]);
  const [myOrders, setMyOrders] = useState<any[]>([]);

  // Loja aberta no modal estilo Uber Eats
  const [activeStore, setActiveStore] = useState<any | null>(null);
  const [cart, setCart] = useState<Record<string, { product: any; quantity: number; notes: string }>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [area, setArea] = useState(BISSAU_AREAS[0]);
  const [addressDetail, setAddressDetail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'ORANGE_MONEY' | 'CASH'>('ORANGE_MONEY');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [quote, setQuote] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Rastreamento pedido ativo
  const [trackingOrder, setTrackingOrder] = useState<any | null>(null);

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

  useEffect(() => { loadData(); }, [loadData]);

  const filteredStores = stores.filter((s) => {
    if (selectedVertical !== 'ALL' && s.vertical !== selectedVertical) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const inName = String(s.name || '').toLowerCase().includes(q);
      const inNeigh = String(s.neighborhood || '').toLowerCase().includes(q);
      const inProd = (s.products || []).some((p: any) => String(p.name || '').toLowerCase().includes(q));
      return inName || inNeigh || inProd;
    }
    return true;
  });

  const openStore = async (store: any) => {
    setCart({});
    setQuote(null);
    setActiveStore(store);
    try {
      const res = await api.get(`/marketplace/stores/${store.id}`);
      if (res.data?.store) setActiveStore(res.data.store);
    } catch {}
  };

  const updateCartQty = (product: any, delta: number) => {
    setCart((prev) => {
      const cur = prev[product.id];
      const nextQty = (cur?.quantity || 0) + delta;
      const copy = { ...prev };
      if (nextQty <= 0) delete copy[product.id];
      else copy[product.id] = { product, quantity: nextQty, notes: cur?.notes || '' };
      return copy;
    });
  };

  const cartItemsList = Object.values(cart);
  const cartCount = cartItemsList.reduce((a, b) => a + b.quantity, 0);
  const cartSubtotal = cartItemsList.reduce((a, b) => {
    const price = b.product.promoPriceXof !== null ? Number(b.product.promoPriceXof) : Number(b.product.priceXof);
    return a + price * b.quantity;
  }, 0);

  const openCheckout = async () => {
    if (!activeStore || cartItemsList.length === 0) return;
    setCheckoutOpen(true);
    try {
      const res = await api.post('/marketplace/orders/quote', {
        storeId: activeStore.id,
        items: cartItemsList.map((c) => ({ productId: c.product.id, quantity: c.quantity, notes: c.notes })),
        deliveryLat: area.lat,
        deliveryLng: area.lng,
      });
      setQuote(res.data);
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Não foi possível calcular a entrega.');
    }
  };

  const submitOrder = async () => {
    if (!activeStore) return;
    setSubmitting(true);
    try {
      const res = await api.post('/marketplace/orders', {
        storeId: activeStore.id,
        items: cartItemsList.map((c) => ({ productId: c.product.id, quantity: c.quantity, notes: c.notes })),
        paymentMethod,
        paymentPhone: paymentPhone.trim() || undefined,
        deliveryAddress: addressDetail.trim() ? `${area.name} - ${addressDetail.trim()}` : area.name,
        deliveryNeighborhood: area.name,
        deliveryLat: area.lat,
        deliveryLng: area.lng,
      });
      setCheckoutOpen(false);
      setActiveStore(null);
      setCart({});
      await loadData();
      setTab('orders');
      if (res.data?.order) setTrackingOrder({ ...res.data.order, whatsappUrl: res.data?.whatsapp?.whatsappUrl });
      Alert.alert('Pedido Confirmado!', `Código ${res.data?.order?.orderCode}. Guarde seu PIN de entrega: ${res.data?.order?.deliveryPin}`);
    } catch (err: any) {
      Alert.alert('Erro no Pedido', err?.response?.data?.error || 'Falha ao enviar pedido.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOrder = (order: any) => {
    const isPrep = ['PREPARING', 'READY_FOR_PICKUP', 'DRIVER_ASSIGNED'].includes(order.status);
    Alert.alert(
      'Cancelar Pedido?',
      isPrep
        ? 'O pedido já foi aceito pela loja. Para comida em preparo aplica-se taxa de proteção dos ingredientes; produtos fechados têm reembolso de 95%.'
        : 'Como a loja ainda não iniciou o preparo, o cancelamento é 100% gratuito.',
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Confirmar Cancelamento',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await api.post(`/marketplace/orders/${order.id}/cancel`, { reason: 'Cancelado pelo cliente' });
              Alert.alert('Pedido Cancelado', res.data?.refundedAmountXof > 0 ? `Estorno processado: ${res.data.refundedAmountXof} XOF` : 'Pedido cancelado.');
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

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header Premium */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color="#F8FAFC" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Nô Bai Food & Shop</Text>
          <Text style={styles.headerSub}>Bissau • Entrega rápida com PIN</Text>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('MerchantPortal')} style={styles.merchantChip}>
          <Ionicons name="storefront" size={15} color="#0F172A" />
          <Text style={styles.merchantChipText}>Minha Loja</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs Explorar / Pedidos */}
      <View style={styles.tabsRow}>
        <TouchableOpacity onPress={() => setTab('explore')} style={[styles.tabBtn, tab === 'explore' && styles.tabBtnActive]}>
          <Text style={[styles.tabText, tab === 'explore' && styles.tabTextActive]}>Explorar Lojas</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setTab('orders')} style={[styles.tabBtn, tab === 'orders' && styles.tabBtnActive]}>
          <Text style={[styles.tabText, tab === 'orders' && styles.tabTextActive]}>Meus Pedidos ({myOrders.length})</Text>
        </TouchableOpacity>
      </View>

      {tab === 'explore' ? (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(); }} tintColor="#FACC15" />}
        >
          {/* Banner Hero Estilo Uber Eats */}
          <View style={styles.heroCard}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.heroBadge}>NOVO EM BISSAU</Text>
              <Text style={styles.heroTitle}>Restaurantes, Mercados, Farmácias e Lojas</Text>
              <Text style={styles.heroDesc}>Pague com Orange Money ou Dinheiro e acompanhe em tempo real.</Text>
            </View>
            <Illustration3D type="food" size={64} />
          </View>

          {/* Busca */}
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color="#94A3B8" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar prato, restaurante, farmácia ou loja..."
              placeholderTextColor="#64748B"
              style={styles.searchInput}
            />
          </View>

          {/* Carrossel Horizontal 3D */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 14 }}>
            {VERTICALS.map((v) => {
              const active = selectedVertical === v.id;
              return (
                <TouchableOpacity
                  key={v.id}
                  onPress={() => setSelectedVertical(v.id)}
                  style={[styles.catCard, active && styles.catCardActive]}
                >
                  <Illustration3D type={v.icon3d} size={42} />
                  <Text style={[styles.catLabel, active && { color: '#FACC15' }]}>{v.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Grandes Marcas Verificadas */}
          {brands.length > 0 && (
            <View style={{ marginBottom: 16 }}>
              <Text style={styles.sectionTitle}>Marcas Oficiais ✓</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {brands.map((b) => (
                  <View key={b.id} style={styles.brandPill}>
                    <Illustration3D type={verticalIcon(b.vertical)} size={32} />
                    <Text style={styles.brandName}>{b.name}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Lista de Restaurantes e Lojas */}
          <Text style={styles.sectionTitle}>Estabelecimentos Disponíveis ({filteredStores.length})</Text>
          {loading ? (
            <ActivityIndicator color="#FACC15" size="large" style={{ marginTop: 30 }} />
          ) : filteredStores.length === 0 ? (
            <View style={styles.emptyCard}>
              <Illustration3D type="store" size={58} />
              <Text style={styles.emptyTitle}>Nenhuma loja nesta categoria ainda</Text>
              <Text style={styles.emptySub}>Tem um restaurante ou loja em Bissau? Cadastre grátis agora mesmo!</Text>
              <TouchableOpacity onPress={() => navigation.navigate('MerchantPortal')} style={styles.ctaBtn}>
                <Text style={styles.ctaBtnText}>Cadastrar Minha Loja Agora</Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredStores.map((store) => (
              <TouchableOpacity key={store.id} onPress={() => openStore(store)} style={styles.storeCard}>
                <View style={styles.storeCardTop}>
                  <Illustration3D type={verticalIcon(store.vertical)} size={52} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={styles.storeName}>{store.name}</Text>
                      <View style={[styles.statusBadge, { backgroundColor: store.isOpen ? 'rgba(34,197,94,0.18)' : 'rgba(239,68,68,0.18)' }]}>
                        <Text style={{ color: store.isOpen ? '#4ADE80' : '#F87171', fontSize: 11, fontWeight: '800' }}>
                          {store.isOpen ? 'ABERTO' : 'FECHADO'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.storeMeta}>
                      ⭐ {Number(store.ratingAvg || 5).toFixed(1)} • {store.neighborhood} • ~{store.prepTimeMinutes} min
                    </Text>
                    <Text style={styles.storeMin}>Pedido mín: {Number(store.minOrderXof).toLocaleString('pt-PT')} XOF</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }}>
          {myOrders.length === 0 ? (
            <View style={styles.emptyCard}>
              <Illustration3D type="parcel" size={56} />
              <Text style={styles.emptyTitle}>Você ainda não fez pedidos</Text>
              <Text style={styles.emptySub}>Explore restaurantes, mercados e lojas em Bissau.</Text>
            </View>
          ) : (
            myOrders.map((ord) => (
              <TouchableOpacity key={ord.id} onPress={() => setTrackingOrder(ord)} style={styles.orderCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={styles.orderCode}>{ord.orderCode} • {ord.store?.name}</Text>
                  <Text style={styles.orderStatus}>{ord.status}</Text>
                </View>
                <Text style={styles.orderTotal}>Total: {Number(ord.totalXof).toLocaleString('pt-PT')} XOF ({ord.paymentMethod})</Text>
                <View style={styles.pinBanner}>
                  <Text style={styles.pinLabel}>PIN DE ENTREGA (informe ao entregador):</Text>
                  <Text style={styles.pinDigits}>{ord.deliveryPin}</Text>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}

      {/* Modal Cardápio / Catálogo da Loja */}
      <Modal visible={!!activeStore} animationType="slide" onRequestClose={() => setActiveStore(null)}>
        <View style={[styles.container, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setActiveStore(null)} style={styles.iconBtn}>
              <Ionicons name="close" size={22} color="#F8FAFC" />
            </TouchableOpacity>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.headerTitle}>{activeStore?.name}</Text>
              <Text style={styles.headerSub}>{activeStore?.address} • ~{activeStore?.prepTimeMinutes} min</Text>
            </View>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
            {(activeStore?.products || []).length === 0 ? (
              <Text style={{ color: '#94A3B8', textAlign: 'center', marginTop: 40 }}>Esta loja está atualizando o catálogo.</Text>
            ) : (
              (activeStore?.products || []).map((prod: any) => {
                const qty = cart[prod.id]?.quantity || 0;
                const price = prod.promoPriceXof !== null ? Number(prod.promoPriceXof) : Number(prod.priceXof);
                return (
                  <View key={prod.id} style={styles.prodCard}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.prodName}>{prod.name}</Text>
                      {!!prod.description && <Text style={styles.prodDesc}>{prod.description}</Text>}
                      <Text style={styles.prodPrice}>{price.toLocaleString('pt-PT')} XOF</Text>
                      {!prod.isAvailable && <Text style={{ color: '#F87171', fontSize: 11, fontWeight: '700' }}>Esgotado</Text>}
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
                        <TouchableOpacity onPress={() => updateCartQty(prod, 1)} style={[styles.qtyBtn, { backgroundColor: '#FACC15' }]}>
                          <Text style={[styles.qtyBtnText, { color: '#0F172A' }]}>+</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </ScrollView>

          {cartCount > 0 && (
            <TouchableOpacity onPress={openCheckout} style={[styles.cartFloatBtn, { bottom: Math.max(16, insets.bottom + 8) }]}>
              <Text style={styles.cartFloatText}>Ver Carrinho ({cartCount} {cartCount === 1 ? 'item' : 'itens'})</Text>
              <Text style={styles.cartFloatText}>{cartSubtotal.toLocaleString('pt-PT')} XOF</Text>
            </TouchableOpacity>
          )}
        </View>
      </Modal>

      {/* Modal Checkout */}
      <Modal visible={checkoutOpen} animationType="slide" onRequestClose={() => setCheckoutOpen(false)}>
        <View style={[styles.container, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setCheckoutOpen(false)} style={styles.iconBtn}>
              <Ionicons name="arrow-back" size={22} color="#F8FAFC" />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { marginLeft: 12 }]}>Finalizar Pedido</Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
            <Text style={styles.fieldLabel}>Bairro de Entrega em Bissau</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {BISSAU_AREAS.map((a) => (
                <TouchableOpacity
                  key={a.name}
                  onPress={() => setArea(a)}
                  style={[styles.areaChip, area.name === a.name && styles.areaChipActive]}
                >
                  <Text style={{ color: area.name === a.name ? '#0F172A' : '#E2E8F0', fontWeight: '700', fontSize: 12 }}>{a.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={styles.fieldLabel}>Ponto de Referência / Rua</Text>
            <TextInput
              value={addressDetail}
              onChangeText={setAddressDetail}
              placeholder="Ex: Perto da mesquita / casa portão verde..."
              placeholderTextColor="#64748B"
              style={styles.input}
            />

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
                <Text style={styles.fieldLabel}>Número Orange Money (opcional se for o mesmo do cadastro)</Text>
                <TextInput
                  value={paymentPhone}
                  onChangeText={setPaymentPhone}
                  keyboardType="phone-pad"
                  placeholder="95XXXXXXX"
                  placeholderTextColor="#64748B"
                  style={styles.input}
                />
              </>
            )}

            <View style={styles.summaryBox}>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Subtotal</Text>
                <Text style={styles.sumVal}>{(quote?.subtotalXof ?? cartSubtotal).toLocaleString('pt-PT')} XOF</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Taxa de Entrega ({quote?.distanceKm ?? 2.5} km)</Text>
                <Text style={styles.sumVal}>{(quote?.deliveryFeeXof ?? 700).toLocaleString('pt-PT')} XOF</Text>
              </View>
              <View style={[styles.sumRow, { borderTopWidth: 1, borderTopColor: '#334155', paddingTop: 10, marginTop: 6 }]}>
                <Text style={[styles.sumLabel, { color: '#FACC15', fontWeight: '800' }]}>Total a Pagar</Text>
                <Text style={[styles.sumVal, { color: '#FACC15', fontSize: 17 }]}>{(quote?.totalXof ?? cartSubtotal + 700).toLocaleString('pt-PT')} XOF</Text>
              </View>
            </View>

            <TouchableOpacity onPress={submitOrder} disabled={submitting} style={styles.ctaBtn}>
              {submitting ? <ActivityIndicator color="#0F172A" /> : <Text style={styles.ctaBtnText}>Confirmar Pedido Agora</Text>}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Rastreamento Estilo 99 */}
      <Modal visible={!!trackingOrder} animationType="slide" onRequestClose={() => setTrackingOrder(null)}>
        <View style={[styles.container, { paddingTop: insets.top }]}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setTrackingOrder(null)} style={styles.iconBtn}>
              <Ionicons name="close" size={22} color="#F8FAFC" />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { marginLeft: 12 }]}>Pedido {trackingOrder?.orderCode}</Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <View style={styles.pinBanner}>
              <Text style={styles.pinLabel}>SEU CÓDIGO PIN DE RECEBIMENTO</Text>
              <Text style={styles.pinDigits}>{trackingOrder?.deliveryPin}</Text>
              <Text style={{ color: '#CBD5E1', fontSize: 12, marginTop: 4 }}>Informe estes 4 dígitos apenas quando receber seu pedido.</Text>
            </View>

            <View style={styles.summaryBox}>
              {STATUS_STEPS.map((st, i) => {
                const curIdx = STATUS_STEPS.findIndex((s) => s.key === trackingOrder?.status);
                const done = curIdx >= i || trackingOrder?.status === 'DELIVERED';
                return (
                  <View key={st.key} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                    <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={done ? '#4ADE80' : '#64748B'} />
                    <Text style={{ color: done ? '#F8FAFC' : '#64748B', fontWeight: done ? '800' : '500', marginLeft: 10 }}>{st.label}</Text>
                  </View>
                );
              })}
            </View>

            {!!trackingOrder?.whatsappUrl && (
              <TouchableOpacity
                onPress={() => Linking.openURL(trackingOrder.whatsappUrl)}
                style={[styles.ctaBtn, { backgroundColor: '#22C55E', marginBottom: 10 }]}
              >
                <Text style={[styles.ctaBtnText, { color: '#FFFFFF' }]}>Enviar Comprovante no WhatsApp da Loja</Text>
              </TouchableOpacity>
            )}

            {!['DELIVERED', 'OUT_FOR_DELIVERY', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STORE'].includes(trackingOrder?.status || '') && (
              <TouchableOpacity
                onPress={() => handleCancelOrder(trackingOrder)}
                style={[styles.ctaBtn, { backgroundColor: '#334155' }]}
              >
                <Text style={[styles.ctaBtnText, { color: '#F87171' }]}>Cancelar Pedido</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#1E293B' },
  iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: '#F8FAFC', fontSize: 17, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 12 },
  merchantChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#FACC15', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99 },
  merchantChipText: { color: '#0F172A', fontWeight: '800', fontSize: 12 },
  tabsRow: { flexDirection: 'row', padding: 12, gap: 10 },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 12, backgroundColor: '#1E293B', alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#FACC15' },
  tabText: { color: '#CBD5E1', fontWeight: '700', fontSize: 13 },
  tabTextActive: { color: '#0F172A', fontWeight: '800' },
  heroCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E293B', borderRadius: 20, padding: 16, borderWidth: 1, borderColor: 'rgba(250,204,21,0.35)', marginBottom: 14 },
  heroBadge: { color: '#FACC15', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  heroTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '800', marginTop: 4 },
  heroDesc: { color: '#94A3B8', fontSize: 12, marginTop: 4 },
  searchBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E293B', borderRadius: 14, paddingHorizontal: 12, height: 46 },
  searchInput: { flex: 1, color: '#F8FAFC', marginLeft: 8, fontSize: 14 },
  catCard: { alignItems: 'center', backgroundColor: '#1E293B', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, marginRight: 10, borderWidth: 1, borderColor: 'transparent', minWidth: 78 },
  catCardActive: { borderColor: '#FACC15', backgroundColor: 'rgba(250,204,21,0.12)' },
  catLabel: { color: '#E2E8F0', fontSize: 11, fontWeight: '700', marginTop: 4 },
  sectionTitle: { color: '#F8FAFC', fontSize: 15, fontWeight: '800', marginBottom: 10 },
  brandPill: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#1E293B', padding: 10, borderRadius: 14, marginRight: 10 },
  brandName: { color: '#F8FAFC', fontWeight: '700', fontSize: 13 },
  storeCard: { backgroundColor: '#1E293B', borderRadius: 18, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' },
  storeCardTop: { flexDirection: 'row', alignItems: 'center' },
  storeName: { color: '#F8FAFC', fontSize: 15, fontWeight: '800' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  storeMeta: { color: '#94A3B8', fontSize: 12, marginTop: 3 },
  storeMin: { color: '#FACC15', fontSize: 12, fontWeight: '700', marginTop: 3 },
  emptyCard: { alignItems: 'center', backgroundColor: '#1E293B', borderRadius: 20, padding: 24, marginTop: 10 },
  emptyTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '800', marginTop: 12, textAlign: 'center' },
  emptySub: { color: '#94A3B8', fontSize: 13, textAlign: 'center', marginTop: 6, marginBottom: 16 },
  ctaBtn: { backgroundColor: '#FACC15', paddingVertical: 14, paddingHorizontal: 20, borderRadius: 14, alignItems: 'center', width: '100%' },
  ctaBtnText: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  prodCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E293B', borderRadius: 16, padding: 14, marginBottom: 10 },
  prodName: { color: '#F8FAFC', fontSize: 15, fontWeight: '700' },
  prodDesc: { color: '#94A3B8', fontSize: 12, marginTop: 3 },
  prodPrice: { color: '#FACC15', fontSize: 14, fontWeight: '800', marginTop: 6 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  qtyBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#334155', alignItems: 'center', justifyContent: 'center' },
  qtyBtnText: { color: '#F8FAFC', fontSize: 18, fontWeight: '800' },
  qtyVal: { color: '#F8FAFC', fontSize: 15, fontWeight: '800' },
  cartFloatBtn: { position: 'absolute', left: 16, right: 16, backgroundColor: '#FACC15', borderRadius: 16, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', elevation: 8 },
  cartFloatText: { color: '#0F172A', fontSize: 15, fontWeight: '900' },
  fieldLabel: { color: '#CBD5E1', fontSize: 12, fontWeight: '700', marginBottom: 6, marginTop: 8 },
  input: { backgroundColor: '#1E293B', color: '#F8FAFC', borderRadius: 12, paddingHorizontal: 14, height: 46, marginBottom: 12 },
  areaChip: { backgroundColor: '#1E293B', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, marginRight: 8 },
  areaChipActive: { backgroundColor: '#FACC15' },
  payCard: { flex: 1, backgroundColor: '#1E293B', borderRadius: 14, padding: 12, borderWidth: 1.5, borderColor: 'transparent' },
  payCardActive: { borderColor: '#FACC15', backgroundColor: 'rgba(250,204,21,0.1)' },
  payTitle: { color: '#F8FAFC', fontWeight: '800', fontSize: 14 },
  paySub: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  summaryBox: { backgroundColor: '#1E293B', borderRadius: 16, padding: 16, marginVertical: 14 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  sumLabel: { color: '#94A3B8', fontSize: 13 },
  sumVal: { color: '#F8FAFC', fontSize: 14, fontWeight: '700' },
  orderCard: { backgroundColor: '#1E293B', borderRadius: 16, padding: 14, marginBottom: 12 },
  orderCode: { color: '#F8FAFC', fontWeight: '800', fontSize: 14 },
  orderStatus: { color: '#FACC15', fontWeight: '800', fontSize: 11 },
  orderTotal: { color: '#94A3B8', fontSize: 13, marginTop: 4 },
  pinBanner: { backgroundColor: 'rgba(250,204,21,0.12)', borderRadius: 14, padding: 12, marginTop: 10, borderWidth: 1, borderColor: 'rgba(250,204,21,0.35)', alignItems: 'center' },
  pinLabel: { color: '#FACC15', fontSize: 11, fontWeight: '800' },
  pinDigits: { color: '#F8FAFC', fontSize: 26, fontWeight: '900', letterSpacing: 6, marginTop: 2 },
});
