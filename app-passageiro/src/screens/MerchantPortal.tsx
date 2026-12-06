import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Switch, Alert, ActivityIndicator, Linking, RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';

const VERTICAL_OPTIONS: Array<{ id: string; label: string; icon3d: Illustration3DType; perishable: boolean }> = [
  { id: 'RESTAURANT', label: 'Restaurante', icon3d: 'food', perishable: true },
  { id: 'GROCERY', label: 'Mercado', icon3d: 'grocery', perishable: true },
  { id: 'PHARMACY', label: 'Farmácia', icon3d: 'pharmacy', perishable: false },
  { id: 'ELECTRONICS', label: 'Eletrônicos', icon3d: 'electronics', perishable: false },
  { id: 'COSMETICS', label: 'Cosméticos', icon3d: 'cosmetics', perishable: false },
  { id: 'FASHION', label: 'Moda & Loja', icon3d: 'fashion', perishable: false },
];

export function MerchantPortal() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stores, setStores] = useState<any[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [showRegister, setShowRegister] = useState(false);
  const [activeTab, setActiveTab] = useState<'orders' | 'catalog' | 'finance'>('orders');
  const [orders, setOrders] = useState<any[]>([]);

  // Formulário de Autocadastro da Loja
  const [storeName, setStoreName] = useState('');
  const [vertical, setVertical] = useState('RESTAURANT');
  const [address, setAddress] = useState('');
  const [neighborhood, setNeighborhood] = useState('Centro');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [payoutPhone, setPayoutPhone] = useState('');
  const [minOrderXof, setMinOrderXof] = useState('1500');
  const [prepTimeMinutes, setPrepTimeMinutes] = useState('25');
  const [savingStore, setSavingStore] = useState(false);

  // Formulário Novo Produto
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodStock, setProdStock] = useState('');
  const [addingProd, setAddingProd] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);

  const activeStore = stores.find((s) => s.id === selectedStoreId) || stores[0] || null;

  const loadStores = useCallback(async () => {
    try {
      const res = await api.get('/marketplace/merchant/my-stores');
      const list = res.data?.stores || [];
      setStores(list);
      if (list.length > 0) {
        const targetId = selectedStoreId && list.some((s: any) => s.id === selectedStoreId) ? selectedStoreId : list[0].id;
        setSelectedStoreId(targetId);
        const ordRes = await api.get(`/marketplace/merchant/stores/${targetId}/orders`).catch(() => ({ data: { orders: [] } }));
        setOrders(ordRes.data?.orders || []);
      } else {
        setShowRegister(true);
      }
    } catch {
      setShowRegister(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedStoreId]);

  useEffect(() => { loadStores(); }, [loadStores]);

  const handleRegisterStore = async () => {
    if (!storeName.trim() || !address.trim()) {
      Alert.alert('Campos obrigatórios', 'Informe o nome e o endereço do seu estabelecimento.');
      return;
    }
    setSavingStore(true);
    try {
      const res = await api.post('/marketplace/merchant/register', {
        name: storeName.trim(),
        vertical,
        address: address.trim(),
        neighborhood: neighborhood.trim() || 'Bissau',
        whatsappPhone: whatsappPhone.trim() || undefined,
        payoutPhone: payoutPhone.trim() || whatsappPhone.trim() || undefined,
        minOrderXof: Number(minOrderXof) || 1000,
        prepTimeMinutes: Number(prepTimeMinutes) || 25,
      });
      setShowRegister(false);
      setStoreName('');
      setAddress('');
      if (res.data?.store?.id) setSelectedStoreId(res.data.store.id);
      await loadStores();
      Alert.alert('Loja Cadastrada!', 'Seu estabelecimento já está ativo no Nô Bai Food & Shop. Adicione seus produtos agora!');
      setActiveTab('catalog');
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível cadastrar a loja.');
    } finally {
      setSavingStore(false);
    }
  };

  const toggleStoreOpen = async (val: boolean) => {
    if (!activeStore) return;
    try {
      await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, { isOpen: val });
      loadStores();
    } catch {}
  };

  const handleOrderAction = async (orderId: string, action: 'accept' | 'ready' | 'cancel') => {
    try {
      await api.post(`/marketplace/merchant/orders/${orderId}/${action}`, action === 'cancel' ? { reason: 'Indisponível no momento' } : {});
      loadStores();
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Falha ao atualizar pedido.');
    }
  };

  const handleAddProduct = async () => {
    if (!activeStore) return;
    if (!prodName.trim() || !prodPrice || Number(prodPrice) <= 0) {
      Alert.alert('Dados inválidos', 'Informe o nome e o preço em XOF.');
      return;
    }
    setAddingProd(true);
    try {
      const vCfg = VERTICAL_OPTIONS.find((v) => v.id === activeStore.vertical);
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/products`, {
        name: prodName.trim(),
        description: prodDesc.trim() || undefined,
        priceXof: Number(prodPrice),
        stockQuantity: prodStock.trim() ? Number(prodStock) : null,
        isPerishable: vCfg ? vCfg.perishable : true,
      });
      setProdName('');
      setProdDesc('');
      setProdPrice('');
      setProdStock('');
      await loadStores();
      Alert.alert('Produto Adicionado', 'Já está visível para os clientes em Bissau!');
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Erro ao salvar produto.');
    } finally {
      setAddingProd(false);
    }
  };

  const toggleProductAvailable = async (prod: any) => {
    try {
      await api.patch(`/marketplace/merchant/products/${prod.id}`, { isAvailable: !prod.isAvailable });
      loadStores();
    } catch {}
  };

  const handleRequestPayout = async () => {
    if (!activeStore) return;
    const bal = Number(activeStore.walletBalanceXof || 0);
    if (bal < 1000) {
      Alert.alert('Saldo insuficiente', 'O valor mínimo para transferência Mobile Money é 1.000 XOF.');
      return;
    }
    setRequestingPayout(true);
    try {
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/payouts`, { amountXof: bal });
      await loadStores();
      Alert.alert('Saque Solicitado!', `Transferência de ${bal.toLocaleString('pt-PT')} XOF enviada para ${activeStore.payoutPhone}.`);
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Erro ao solicitar saque.');
    } finally {
      setRequestingPayout(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color="#F8FAFC" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Portal do Parceiro</Text>
          <Text style={styles.headerSub}>{activeStore ? activeStore.name : 'Cadastre sua loja ou restaurante'}</Text>
        </View>
        {stores.length > 0 && (
          <TouchableOpacity onPress={() => setShowRegister(!showRegister)} style={styles.addBranchBtn}>
            <Text style={styles.addBranchText}>{showRegister ? 'Voltar' : '+ Loja'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {!(typeof window !== 'undefined' && window.location?.hostname === 'lojas.nobai245.com') && (
        <TouchableOpacity
          onPress={() => Linking.openURL('https://lojas.nobai245.com')}
          activeOpacity={0.85}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'rgba(250, 204, 21, 0.12)',
            borderBottomWidth: 1,
            borderBottomColor: 'rgba(250, 204, 21, 0.25)',
            paddingHorizontal: 16,
            paddingVertical: 9,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Ionicons name="lock-closed" size={14} color="#FACC15" />
            <Text style={{ color: '#FDE047', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
              Portal Web Seguro (PC / Balcão): lojas.nobai245.com
            </Text>
          </View>
          <Ionicons name="open-outline" size={15} color="#FACC15" />
        </TouchableOpacity>
      )}

      {loading ? (
        <ActivityIndicator color="#FACC15" size="large" style={{ marginTop: 50 }} />
      ) : showRegister || !activeStore ? (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
          <View style={styles.heroBox}>
            <Illustration3D type="store" size={62} />
            <Text style={styles.heroTitle}>Venda no Nô Bai 245</Text>
            <Text style={styles.heroSub}>Receba pedidos no WhatsApp e pagamentos direto no seu Orange Money.</Text>
          </View>

          <Text style={styles.label}>Tipo de Negócio</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
            {VERTICAL_OPTIONS.map((v) => (
              <TouchableOpacity
                key={v.id}
                onPress={() => setVertical(v.id)}
                style={[styles.vCard, vertical === v.id && styles.vCardActive]}
              >
                <Illustration3D type={v.icon3d} size={40} />
                <Text style={[styles.vLabel, vertical === v.id && { color: '#FACC15' }]}>{v.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={styles.label}>Nome do Restaurante ou Loja *</Text>
          <TextInput value={storeName} onChangeText={setStoreName} placeholder="Ex: Churrasqueira Bissau / Boutique..." placeholderTextColor="#64748B" style={styles.input} />

          <Text style={styles.label}>Endereço Completo *</Text>
          <TextInput value={address} onChangeText={setAddress} placeholder="Rua, Avenida ou ponto de referência" placeholderTextColor="#64748B" style={styles.input} />

          <Text style={styles.label}>Bairro</Text>
          <TextInput value={neighborhood} onChangeText={setNeighborhood} placeholder="Ex: Centro, Bairro Militar, Bandim..." placeholderTextColor="#64748B" style={styles.input} />

          <Text style={styles.label}>WhatsApp para Receber Pedidos (+245)</Text>
          <TextInput value={whatsappPhone} onChangeText={setWhatsappPhone} keyboardType="phone-pad" placeholder="95XXXXXXX" placeholderTextColor="#64748B" style={styles.input} />

          <Text style={styles.label}>Número Orange Money para Repasses (+245)</Text>
          <TextInput value={payoutPhone} onChangeText={setPayoutPhone} keyboardType="phone-pad" placeholder="95XXXXXXX" placeholderTextColor="#64748B" style={styles.input} />

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Pedido Mínimo (XOF)</Text>
              <TextInput value={minOrderXof} onChangeText={setMinOrderXof} keyboardType="numeric" style={styles.input} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Preparo Médio (min)</Text>
              <TextInput value={prepTimeMinutes} onChangeText={setPrepTimeMinutes} keyboardType="numeric" style={styles.input} />
            </View>
          </View>

          <TouchableOpacity onPress={handleRegisterStore} disabled={savingStore} style={styles.primaryBtn}>
            {savingStore ? <ActivityIndicator color="#0F172A" /> : <Text style={styles.primaryBtnText}>Abrir Minha Loja Agora</Text>}
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          {/* Status Aberto/Fechado */}
          <View style={styles.statusBar}>
            <View>
              <Text style={{ color: '#F8FAFC', fontWeight: '800', fontSize: 14 }}>
                {activeStore.isOpen ? '🟢 Loja Aberta para Pedidos' : '🔴 Loja Pausada / Fechada'}
              </Text>
              <Text style={{ color: '#94A3B8', fontSize: 11 }}>{activeStore.neighborhood} • WhatsApp: {activeStore.whatsappPhone}</Text>
            </View>
            <Switch value={!!activeStore.isOpen} onValueChange={toggleStoreOpen} trackColor={{ false: '#334155', true: '#22C55E' }} />
          </View>

          {/* Tabs */}
          <View style={styles.tabsRow}>
            <TouchableOpacity onPress={() => setActiveTab('orders')} style={[styles.tabBtn, activeTab === 'orders' && styles.tabBtnActive]}>
              <Text style={[styles.tabText, activeTab === 'orders' && styles.tabTextActive]}>Pedidos ({orders.length})</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setActiveTab('catalog')} style={[styles.tabBtn, activeTab === 'catalog' && styles.tabBtnActive]}>
              <Text style={[styles.tabText, activeTab === 'catalog' && styles.tabTextActive]}>Catálogo ({activeStore.products?.length || 0})</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setActiveTab('finance')} style={[styles.tabBtn, activeTab === 'finance' && styles.tabBtnActive]}>
              <Text style={[styles.tabText, activeTab === 'finance' && styles.tabTextActive]}>Financeiro</Text>
            </TouchableOpacity>
          </View>

          {activeTab === 'orders' && (
            <ScrollView
              contentContainerStyle={{ padding: 16, paddingBottom: 80 }}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadStores(); }} tintColor="#FACC15" />}
            >
              {orders.length === 0 ? (
                <View style={styles.card}>
                  <Text style={{ color: '#F8FAFC', fontWeight: '800', textAlign: 'center' }}>Aguardando novos pedidos</Text>
                  <Text style={{ color: '#94A3B8', fontSize: 12, textAlign: 'center', marginTop: 4 }}>Assim que um cliente pedir, o alerta aparecerá aqui e no seu WhatsApp.</Text>
                </View>
              ) : (
                orders.map((ord) => (
                  <View key={ord.id} style={styles.card}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ color: '#F8FAFC', fontWeight: '900', fontSize: 15 }}>{ord.orderCode} • {ord.customerName}</Text>
                      <Text style={{ color: '#FACC15', fontWeight: '800', fontSize: 11 }}>{ord.status}</Text>
                    </View>
                    <Text style={{ color: '#94A3B8', fontSize: 12, marginTop: 3 }}>📍 {ord.deliveryAddress}</Text>
                    <View style={{ marginVertical: 8, paddingVertical: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#334155' }}>
                      {(ord.items || []).map((it: any) => (
                        <Text key={it.id} style={{ color: '#E2E8F0', fontSize: 13 }}>• {it.quantity}x {it.productName}</Text>
                      ))}
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ color: '#4ADE80', fontWeight: '800' }}>Líquido Loja: {Number(ord.storeNetXof).toLocaleString('pt-PT')} XOF</Text>
                      <Text style={{ color: '#FACC15', fontWeight: '900' }}>PIN Coleta: {ord.pickupPin}</Text>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                      {['AWAITING_STORE', 'PENDING_PAYMENT'].includes(ord.status) && (
                        <>
                          <TouchableOpacity onPress={() => handleOrderAction(ord.id, 'accept')} style={[styles.smallBtn, { backgroundColor: '#22C55E', flex: 2 }]}>
                            <Text style={styles.smallBtnText}>Aceitar & Preparar</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => handleOrderAction(ord.id, 'cancel')} style={[styles.smallBtn, { backgroundColor: '#334155', flex: 1 }]}>
                            <Text style={[styles.smallBtnText, { color: '#F87171' }]}>Recusar</Text>
                          </TouchableOpacity>
                        </>
                      )}
                      {ord.status === 'PREPARING' && (
                        <TouchableOpacity onPress={() => handleOrderAction(ord.id, 'ready')} style={[styles.smallBtn, { backgroundColor: '#FACC15', flex: 1 }]}>
                          <Text style={[styles.smallBtnText, { color: '#0F172A' }]}>Marcar Pronto p/ Entregador</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={() => Linking.openURL(`https://wa.me/${String(ord.customerPhone || '').replace(/\D/g, '')}`)}
                        style={[styles.smallBtn, { backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#22C55E' }]}
                      >
                        <Ionicons name="logo-whatsapp" size={16} color="#22C55E" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          )}

          {activeTab === 'catalog' && (
            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 80 }}>
              <View style={styles.card}>
                <Text style={{ color: '#FACC15', fontWeight: '800', fontSize: 14, marginBottom: 8 }}>+ Novo Item no Catálogo</Text>
                <TextInput value={prodName} onChangeText={setProdName} placeholder="Nome do prato ou produto *" placeholderTextColor="#64748B" style={styles.input} />
                <TextInput value={prodDesc} onChangeText={setProdDesc} placeholder="Descrição / ingredientes / tamanho" placeholderTextColor="#64748B" style={styles.input} />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TextInput value={prodPrice} onChangeText={setProdPrice} keyboardType="numeric" placeholder="Preço XOF *" placeholderTextColor="#64748B" style={[styles.input, { flex: 1 }]} />
                  <TextInput value={prodStock} onChangeText={setProdStock} keyboardType="numeric" placeholder="Estoque (opc)" placeholderTextColor="#64748B" style={[styles.input, { flex: 1 }]} />
                </View>
                <TouchableOpacity onPress={handleAddProduct} disabled={addingProd} style={styles.primaryBtn}>
                  {addingProd ? <ActivityIndicator color="#0F172A" /> : <Text style={styles.primaryBtnText}>Salvar Produto</Text>}
                </TouchableOpacity>
              </View>

              {(activeStore.products || []).map((p: any) => (
                <View key={p.id} style={[styles.card, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#F8FAFC', fontWeight: '700', fontSize: 15 }}>{p.name}</Text>
                    <Text style={{ color: '#FACC15', fontWeight: '800', marginTop: 2 }}>{Number(p.priceXof).toLocaleString('pt-PT')} XOF</Text>
                  </View>
                  <Switch value={!!p.isAvailable} onValueChange={() => toggleProductAvailable(p)} trackColor={{ false: '#334155', true: '#22C55E' }} />
                </View>
              ))}
            </ScrollView>
          )}

          {activeTab === 'finance' && (
            <ScrollView contentContainerStyle={{ padding: 16 }}>
              <View style={styles.card}>
                <Text style={{ color: '#94A3B8', fontSize: 12 }}>SALDO DISPONÍVEL PARA SAQUE</Text>
                <Text style={{ color: '#4ADE80', fontSize: 28, fontWeight: '900', marginVertical: 6 }}>
                  {Number(activeStore.walletBalanceXof || 0).toLocaleString('pt-PT')} XOF
                </Text>
                <Text style={{ color: '#CBD5E1', fontSize: 12, marginBottom: 14 }}>
                  Destino: {activeStore.payoutProvider} ({activeStore.payoutPhone}) • Comissão: {Number(activeStore.commissionRate)}%
                </Text>
                <TouchableOpacity onPress={handleRequestPayout} disabled={requestingPayout} style={styles.primaryBtn}>
                  {requestingPayout ? <ActivityIndicator color="#0F172A" /> : <Text style={styles.primaryBtnText}>Transferir para Meu Orange Money</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#1E293B' },
  iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: '#F8FAFC', fontSize: 17, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 12 },
  addBranchBtn: { backgroundColor: '#FACC15', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99 },
  addBranchText: { color: '#0F172A', fontWeight: '800', fontSize: 12 },
  heroBox: { alignItems: 'center', backgroundColor: '#1E293B', borderRadius: 20, padding: 20, marginBottom: 16 },
  heroTitle: { color: '#F8FAFC', fontSize: 18, fontWeight: '900', marginTop: 10 },
  heroSub: { color: '#94A3B8', fontSize: 12, textAlign: 'center', marginTop: 4 },
  label: { color: '#CBD5E1', fontSize: 12, fontWeight: '700', marginBottom: 6 },
  vCard: { alignItems: 'center', backgroundColor: '#1E293B', padding: 10, borderRadius: 14, marginRight: 10, borderWidth: 1, borderColor: 'transparent', minWidth: 84 },
  vCardActive: { borderColor: '#FACC15', backgroundColor: 'rgba(250,204,21,0.12)' },
  vLabel: { color: '#E2E8F0', fontSize: 11, fontWeight: '700', marginTop: 4 },
  input: { backgroundColor: '#1E293B', color: '#F8FAFC', borderRadius: 12, paddingHorizontal: 14, height: 46, marginBottom: 12 },
  primaryBtn: { backgroundColor: '#FACC15', borderRadius: 14, height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  primaryBtnText: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  statusBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#1E293B', margin: 12, padding: 14, borderRadius: 16 },
  tabsRow: { flexDirection: 'row', paddingHorizontal: 12, gap: 8, marginBottom: 6 },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, backgroundColor: '#1E293B', alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#FACC15' },
  tabText: { color: '#CBD5E1', fontWeight: '700', fontSize: 12 },
  tabTextActive: { color: '#0F172A', fontWeight: '800' },
  card: { backgroundColor: '#1E293B', borderRadius: 16, padding: 14, marginBottom: 12 },
  smallBtn: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  smallBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
});
