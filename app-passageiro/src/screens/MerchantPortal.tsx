import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  ActivityIndicator,
  Linking,
  RefreshControl,
  Image,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';
import { GlassBackdrop, GlassCard } from '../components/GlassSurface';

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
  const [storeDesc, setStoreDesc] = useState('');
  const [vertical, setVertical] = useState('RESTAURANT');
  const [address, setAddress] = useState('');
  const [neighborhood, setNeighborhood] = useState('Centro');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [payoutPhone, setPayoutPhone] = useState('');
  const [minOrderXof, setMinOrderXof] = useState('1500');
  const [prepTimeMinutes, setPrepTimeMinutes] = useState('25');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState<'logo' | 'banner' | 'product' | null>(null);
  const [savingStore, setSavingStore] = useState(false);

  // Formulário Novo Produto
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodPromoPrice, setProdPromoPrice] = useState('');
  const [prodStock, setProdStock] = useState('');
  const [prodImageUrl, setProdImageUrl] = useState<string | null>(null);
  const [addingProd, setAddingProd] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);

  const activeStore = stores.find((s) => s.id === selectedStoreId) || stores[0] || null;

  const pickAndUploadImage = async (target: 'logo' | 'banner' | 'product') => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permissão necessária', 'Autorize o acesso à galeria para anexar imagens.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: target === 'banner' ? [16, 9] : [1, 1],
        quality: 0.85,
      });

      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];

      setUploadingMedia(target);
      const formData = new FormData();

      if (Platform.OS === 'web') {
        const resp = await fetch(asset.uri);
        const blob = await resp.blob();
        formData.append('image', blob, asset.fileName || `nobai_${target}_${Date.now()}.jpg`);
      } else {
        formData.append('image', {
          uri: asset.uri,
          name: asset.fileName || `nobai_${target}_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
        } as any);
      }

      const uploadRes = await api.post('/marketplace/merchant/upload-image', formData, {
        headers:
          Platform.OS === 'web'
            ? ({ 'Content-Type': undefined } as any)
            : { 'Content-Type': 'multipart/form-data' },
        transformRequest: (data) => data,
      });

      const uploadedUrl = uploadRes.data?.imageUrl;
      if (!uploadedUrl) throw new Error('URL da imagem não retornada pelo servidor.');

      if (target === 'logo') {
        setLogoUrl(uploadedUrl);
        if (activeStore && !showRegister) {
          await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, { logoUrl: uploadedUrl });
          loadStores();
        }
      } else if (target === 'banner') {
        setBannerUrl(uploadedUrl);
        if (activeStore && !showRegister) {
          await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, { bannerUrl: uploadedUrl });
          loadStores();
        }
      } else {
        setProdImageUrl(uploadedUrl);
      }
    } catch (err: any) {
      Alert.alert('Erro no Upload', err?.response?.data?.error || err?.message || 'Não foi possível enviar a imagem.');
    } finally {
      setUploadingMedia(null);
    }
  };

  const loadStores = useCallback(async () => {
    try {
      const res = await api.get('/marketplace/merchant/my-stores');
      const list = res.data?.stores || [];
      setStores(list);
      if (list.length > 0) {
        const targetId =
          selectedStoreId && list.some((s: any) => s.id === selectedStoreId) ? selectedStoreId : list[0].id;
        setSelectedStoreId(targetId);
        const ordRes = await api
          .get(`/marketplace/merchant/stores/${targetId}/orders`)
          .catch(() => ({ data: { orders: [] } }));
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

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  const handleRegisterStore = async () => {
    if (!storeName.trim() || !address.trim()) {
      Alert.alert('Campos obrigatórios', 'Informe o nome e o endereço do seu estabelecimento.');
      return;
    }
    setSavingStore(true);
    try {
      const res = await api.post('/marketplace/merchant/register', {
        name: storeName.trim(),
        description: storeDesc.trim() || undefined,
        vertical,
        logoUrl: logoUrl || undefined,
        bannerUrl: bannerUrl || undefined,
        address: address.trim(),
        neighborhood: neighborhood.trim() || 'Bissau',
        whatsappPhone: whatsappPhone.trim() || undefined,
        payoutPhone: payoutPhone.trim() || whatsappPhone.trim() || undefined,
        minOrderXof: Number(minOrderXof) || 1000,
        prepTimeMinutes: Number(prepTimeMinutes) || 25,
      });
      setShowRegister(false);
      setStoreName('');
      setStoreDesc('');
      setAddress('');
      setLogoUrl(null);
      setBannerUrl(null);
      if (res.data?.store?.id) setSelectedStoreId(res.data.store.id);
      await loadStores();
      Alert.alert(
        'Cadastro Enviado para Aprovação!',
        'Sua loja passará pela revisão da equipe administrativa Nô Bai 245 antes de ficar visível aos clientes. Enquanto isso, já pode cadastrar seus produtos com fotos!'
      );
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
      await api.post(
        `/marketplace/merchant/orders/${orderId}/${action}`,
        action === 'cancel' ? { reason: 'Indisponível no momento' } : {}
      );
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
        promoPriceXof: prodPromoPrice.trim() ? Number(prodPromoPrice) : undefined,
        imageUrl: prodImageUrl || undefined,
        stockQuantity: prodStock.trim() ? Number(prodStock) : null,
        isPerishable: vCfg ? vCfg.perishable : true,
      });
      setProdName('');
      setProdDesc('');
      setProdPrice('');
      setProdPromoPrice('');
      setProdStock('');
      setProdImageUrl(null);
      await loadStores();
      Alert.alert(
        'Produto Salvo!',
        activeStore.isApproved
          ? 'Produto publicado imediatamente na vitrine!'
          : 'Produto salvo no catálogo. Ficará visível aos clientes assim que a loja for aprovada pelo Admin.'
      );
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

  const handleDeleteProduct = (prod: any) => {
    Alert.alert('Remover Produto', `Deseja remover "${prod.name}" do catálogo?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/marketplace/merchant/products/${prod.id}`);
            loadStores();
          } catch {}
        },
      },
    ]);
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
      Alert.alert(
        'Saque Solicitado!',
        `Transferência de ${bal.toLocaleString('pt-PT')} XOF enviada para ${activeStore.payoutPhone}.`
      );
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Erro ao solicitar saque.');
    } finally {
      setRequestingPayout(false);
    }
  };

  return (
    <GlassBackdrop>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* Cabeçalho Glass */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
            style={styles.iconBtn}
          >
            <Ionicons name="arrow-back" size={22} color="#F8FAFC" />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.headerTitle}>Portal do Parceiro</Text>
            <Text style={styles.headerSub}>
              {activeStore ? activeStore.name : 'Cadastre sua loja ou restaurante'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => navigation.navigate('MarketplaceHub')}
            style={styles.vitrineBtn}
          >
            <Ionicons name="bag-handle-outline" size={14} color="#FACC15" />
            <Text style={styles.vitrineBtnText}>Vitrine</Text>
          </TouchableOpacity>
          {stores.length > 0 && (
            <TouchableOpacity onPress={() => setShowRegister(!showRegister)} style={styles.addBranchBtn}>
              <Text style={styles.addBranchText}>{showRegister ? 'Voltar' : '+ Loja'}</Text>
            </TouchableOpacity>
          )}
        </View>

        {loading ? (
          <ActivityIndicator color="#FACC15" size="large" style={{ marginTop: 60 }} />
        ) : showRegister || !activeStore ? (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 70 }}>
            <GlassCard accent="gold" style={{ alignItems: 'center', marginBottom: 16 }}>
              <Illustration3D type="store" size={62} />
              <Text style={styles.heroTitle}>Abra Sua Loja ou Restaurante</Text>
              <Text style={styles.heroSub}>
                Padrão profissional Nô Bai 245: todos os cadastros passam por verificação administrativa para garantir confiança aos clientes.
              </Text>
            </GlassCard>

            {/* Upload de Banner e Logotipo */}
            <GlassCard style={{ marginBottom: 14 }}>
              <Text style={styles.sectionHeading}>Identidade Visual (Logo & Capa)</Text>
              <TouchableOpacity
                onPress={() => pickAndUploadImage('banner')}
                disabled={uploadingMedia === 'banner'}
                style={styles.bannerPicker}
              >
                {bannerUrl ? (
                  <Image source={{ uri: bannerUrl }} style={styles.bannerPreview} />
                ) : (
                  <View style={{ alignItems: 'center' }}>
                    <Ionicons name="image-outline" size={26} color="#FACC15" />
                    <Text style={styles.uploadHint}>
                      {uploadingMedia === 'banner' ? 'Enviando capa...' : 'Anexar Foto de Capa / Fachada (16:9)'}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 }}>
                <TouchableOpacity
                  onPress={() => pickAndUploadImage('logo')}
                  disabled={uploadingMedia === 'logo'}
                  style={styles.logoPicker}
                >
                  {logoUrl ? (
                    <Image source={{ uri: logoUrl }} style={styles.logoPreview} />
                  ) : (
                    <Ionicons name="camera-outline" size={24} color="#FACC15" />
                  )}
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#F8FAFC', fontWeight: '700', fontSize: 13 }}>Logotipo do Negócio</Text>
                  <Text style={{ color: '#94A3B8', fontSize: 11.5, marginTop: 2 }}>
                    {uploadingMedia === 'logo'
                      ? 'Enviando logotipo...'
                      : 'Toque ao lado para anexar a marca do restaurante ou loja.'}
                  </Text>
                </View>
              </View>
            </GlassCard>

            <Text style={styles.label}>Segmento do Negócio</Text>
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

            <GlassCard style={{ marginBottom: 14 }}>
              <Text style={styles.label}>Nome do Restaurante ou Loja *</Text>
              <TextInput
                value={storeName}
                onChangeText={setStoreName}
                placeholder="Ex: Churrasqueira Bissau / Boutique..."
                placeholderTextColor="#64748B"
                style={styles.input}
              />

              <Text style={styles.label}>Descrição / Especialidade</Text>
              <TextInput
                value={storeDesc}
                onChangeText={setStoreDesc}
                placeholder="Ex: Pratos típicos, grelhados, entrega rápida em Bissau"
                placeholderTextColor="#64748B"
                style={styles.input}
              />

              <Text style={styles.label}>Endereço Completo *</Text>
              <TextInput
                value={address}
                onChangeText={setAddress}
                placeholder="Rua, Avenida ou ponto de referência"
                placeholderTextColor="#64748B"
                style={styles.input}
              />

              <Text style={styles.label}>Bairro</Text>
              <TextInput
                value={neighborhood}
                onChangeText={setNeighborhood}
                placeholder="Ex: Centro, Bairro Militar, Bandim..."
                placeholderTextColor="#64748B"
                style={styles.input}
              />

              <Text style={styles.label}>WhatsApp para Receber Pedidos (+245)</Text>
              <TextInput
                value={whatsappPhone}
                onChangeText={setWhatsappPhone}
                keyboardType="phone-pad"
                placeholder="95XXXXXXX"
                placeholderTextColor="#64748B"
                style={styles.input}
              />

              <Text style={styles.label}>Número Orange Money para Repasses (+245)</Text>
              <TextInput
                value={payoutPhone}
                onChangeText={setPayoutPhone}
                keyboardType="phone-pad"
                placeholder="95XXXXXXX"
                placeholderTextColor="#64748B"
                style={styles.input}
              />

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
            </GlassCard>

            <TouchableOpacity onPress={handleRegisterStore} disabled={savingStore} style={styles.primaryBtn}>
              {savingStore ? (
                <ActivityIndicator color="#0F172A" />
              ) : (
                <Text style={styles.primaryBtnText}>Enviar Cadastro para Aprovação</Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        ) : (
          <View style={{ flex: 1 }}>
            {/* Seletor multi-loja se o parceiro tiver mais de 1 estabelecimento */}
            {stores.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ maxHeight: 46, paddingHorizontal: 12, marginTop: 8 }}
              >
                {stores.map((st) => (
                  <TouchableOpacity
                    key={st.id}
                    onPress={() => setSelectedStoreId(st.id)}
                    style={[styles.storeSwitchPill, st.id === activeStore.id && styles.storeSwitchPillActive]}
                  >
                    <Text style={{ color: st.id === activeStore.id ? '#0F172A' : '#E2E8F0', fontWeight: '800', fontSize: 12 }}>
                      {st.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            {/* Banner de Status de Aprovação Administrativa */}
            {!activeStore.isApproved ? (
              <View style={styles.pendingBanner}>
                <Ionicons name="time-outline" size={22} color="#FBBF24" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingTitle}>Aguardando Aprovação do Administrador</Text>
                  <Text style={styles.pendingDesc}>
                    Sua loja ainda não está visível para clientes. Aproveite para anexar fotos e cadastrar todos os seus produtos no catálogo!
                  </Text>
                </View>
              </View>
            ) : (
              <GlassCard accent="emerald" style={styles.statusBar}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  {activeStore.logoUrl ? (
                    <Image source={{ uri: activeStore.logoUrl }} style={styles.miniLogo} />
                  ) : (
                    <Illustration3D type="store" size={38} />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#F8FAFC', fontWeight: '800', fontSize: 13.5 }}>
                      {activeStore.isOpen ? '🟢 Loja Aberta e Verificada' : '🔴 Loja Pausada'}
                    </Text>
                    <Text style={{ color: '#94A3B8', fontSize: 11 }}>
                      {activeStore.neighborhood} • {activeStore.whatsappPhone}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={!!activeStore.isOpen}
                  onValueChange={toggleStoreOpen}
                  trackColor={{ false: '#334155', true: '#22C55E' }}
                />
              </GlassCard>
            )}

            {/* Tabs */}
            <View style={styles.tabsRow}>
              <TouchableOpacity
                onPress={() => setActiveTab('orders')}
                style={[styles.tabBtn, activeTab === 'orders' && styles.tabBtnActive]}
              >
                <Text style={[styles.tabText, activeTab === 'orders' && styles.tabTextActive]}>
                  Pedidos ({orders.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setActiveTab('catalog')}
                style={[styles.tabBtn, activeTab === 'catalog' && styles.tabBtnActive]}
              >
                <Text style={[styles.tabText, activeTab === 'catalog' && styles.tabTextActive]}>
                  Produtos ({activeStore.products?.length || 0})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setActiveTab('finance')}
                style={[styles.tabBtn, activeTab === 'finance' && styles.tabBtnActive]}
              >
                <Text style={[styles.tabText, activeTab === 'finance' && styles.tabTextActive]}>Financeiro</Text>
              </TouchableOpacity>
            </View>

            {activeTab === 'orders' && (
              <ScrollView
                contentContainerStyle={{ padding: 16, paddingBottom: 90 }}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => {
                      setRefreshing(true);
                      loadStores();
                    }}
                    tintColor="#FACC15"
                  />
                }
              >
                {orders.length === 0 ? (
                  <GlassCard>
                    <Text style={{ color: '#F8FAFC', fontWeight: '800', textAlign: 'center', fontSize: 15 }}>
                      Aguardando novos pedidos
                    </Text>
                    <Text style={{ color: '#94A3B8', fontSize: 12.5, textAlign: 'center', marginTop: 6 }}>
                      Assim que um cliente fizer um pedido, ele aparecerá aqui com alerta sonoro e no seu WhatsApp.
                    </Text>
                  </GlassCard>
                ) : (
                  orders.map((ord) => (
                    <GlassCard key={ord.id} accent="gold" style={{ marginBottom: 12 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: '#F8FAFC', fontWeight: '900', fontSize: 15 }}>
                          {ord.orderCode} • {ord.customerName}
                        </Text>
                        <Text style={{ color: '#FACC15', fontWeight: '800', fontSize: 11 }}>{ord.status}</Text>
                      </View>
                      <Text style={{ color: '#94A3B8', fontSize: 12, marginTop: 3 }}>📍 {ord.deliveryAddress}</Text>
                      <View
                        style={{
                          marginVertical: 8,
                          paddingVertical: 8,
                          borderTopWidth: 1,
                          borderBottomWidth: 1,
                          borderColor: 'rgba(255,255,255,0.12)',
                        }}
                      >
                        {(ord.items || []).map((it: any) => (
                          <Text key={it.id} style={{ color: '#E2E8F0', fontSize: 13 }}>
                            • {it.quantity}x {it.productName}
                          </Text>
                        ))}
                      </View>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ color: '#4ADE80', fontWeight: '800' }}>
                          Líquido Loja: {Number(ord.storeNetXof).toLocaleString('pt-PT')} XOF
                        </Text>
                        <Text style={{ color: '#FACC15', fontWeight: '900' }}>PIN Coleta: {ord.pickupPin}</Text>
                      </View>

                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                        {['AWAITING_STORE', 'PENDING_PAYMENT'].includes(ord.status) && (
                          <>
                            <TouchableOpacity
                              onPress={() => handleOrderAction(ord.id, 'accept')}
                              style={[styles.smallBtn, { backgroundColor: '#22C55E', flex: 2 }]}
                            >
                              <Text style={[styles.smallBtnText, { color: '#052E16' }]}>Aceitar & Preparar</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => handleOrderAction(ord.id, 'cancel')}
                              style={[styles.smallBtn, { backgroundColor: 'rgba(239,68,68,0.2)', flex: 1 }]}
                            >
                              <Text style={[styles.smallBtnText, { color: '#F87171' }]}>Recusar</Text>
                            </TouchableOpacity>
                          </>
                        )}
                        {ord.status === 'PREPARING' && (
                          <TouchableOpacity
                            onPress={() => handleOrderAction(ord.id, 'ready')}
                            style={[styles.smallBtn, { backgroundColor: '#FACC15', flex: 1 }]}
                          >
                            <Text style={[styles.smallBtnText, { color: '#0F172A' }]}>Marcar Pronto p/ Entregador</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() =>
                            Linking.openURL(`https://wa.me/${String(ord.customerPhone || '').replace(/\D/g, '')}`)
                          }
                          style={[
                            styles.smallBtn,
                            { backgroundColor: 'rgba(34,197,94,0.15)', borderWidth: 1, borderColor: '#22C55E' },
                          ]}
                        >
                          <Ionicons name="logo-whatsapp" size={16} color="#22C55E" />
                        </TouchableOpacity>
                      </View>
                    </GlassCard>
                  ))
                )}
              </ScrollView>
            )}

            {activeTab === 'catalog' && (
              <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 90 }}>
                {/* Atualizar Foto de Capa / Logo da Loja */}
                <GlassCard style={{ marginBottom: 14 }}>
                  <Text style={{ color: '#CBD5E1', fontWeight: '800', fontSize: 12.5, marginBottom: 8 }}>
                    Fotos da Vitrine da Loja
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => pickAndUploadImage('logo')}
                      disabled={uploadingMedia === 'logo'}
                      style={styles.mediaActionBtn}
                    >
                      <Ionicons name="camera-outline" size={16} color="#FACC15" />
                      <Text style={styles.mediaActionText}>
                        {uploadingMedia === 'logo' ? 'Enviando...' : 'Atualizar Logo'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => pickAndUploadImage('banner')}
                      disabled={uploadingMedia === 'banner'}
                      style={styles.mediaActionBtn}
                    >
                      <Ionicons name="image-outline" size={16} color="#38BDF8" />
                      <Text style={styles.mediaActionText}>
                        {uploadingMedia === 'banner' ? 'Enviando...' : 'Atualizar Capa'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </GlassCard>

                {/* Formulário Profissional de Novo Produto com Foto */}
                <GlassCard accent="gold" style={{ marginBottom: 16 }}>
                  <Text style={{ color: '#FACC15', fontWeight: '800', fontSize: 15, marginBottom: 10 }}>
                    + Anexar Novo Produto ou Prato
                  </Text>

                  <TouchableOpacity
                    onPress={() => pickAndUploadImage('product')}
                    disabled={uploadingMedia === 'product'}
                    style={styles.productPhotoPicker}
                  >
                    {prodImageUrl ? (
                      <Image source={{ uri: prodImageUrl }} style={styles.productPhotoPreview} />
                    ) : (
                      <View style={{ alignItems: 'center' }}>
                        <Ionicons name="camera" size={28} color="#FACC15" />
                        <Text style={{ color: '#F8FAFC', fontWeight: '700', fontSize: 13, marginTop: 4 }}>
                          {uploadingMedia === 'product'
                            ? 'Enviando foto em alta qualidade...'
                            : 'Anexar Foto do Produto / Prato'}
                        </Text>
                        <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 2 }}>
                          Produtos com foto real vendem até 3x mais
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>

                  <TextInput
                    value={prodName}
                    onChangeText={setProdName}
                    placeholder="Nome do prato ou produto *"
                    placeholderTextColor="#64748B"
                    style={styles.input}
                  />
                  <TextInput
                    value={prodDesc}
                    onChangeText={setProdDesc}
                    placeholder="Descrição detalhada (ingredientes, tamanho, marca...)"
                    placeholderTextColor="#64748B"
                    style={styles.input}
                  />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <TextInput
                      value={prodPrice}
                      onChangeText={setProdPrice}
                      keyboardType="numeric"
                      placeholder="Preço XOF *"
                      placeholderTextColor="#64748B"
                      style={[styles.input, { flex: 1 }]}
                    />
                    <TextInput
                      value={prodPromoPrice}
                      onChangeText={setProdPromoPrice}
                      keyboardType="numeric"
                      placeholder="Promoção (opc)"
                      placeholderTextColor="#64748B"
                      style={[styles.input, { flex: 1 }]}
                    />
                  </View>
                  <TextInput
                    value={prodStock}
                    onChangeText={setProdStock}
                    keyboardType="numeric"
                    placeholder="Quantidade em estoque (deixe vazio se ilimitado)"
                    placeholderTextColor="#64748B"
                    style={styles.input}
                  />
                  <TouchableOpacity onPress={handleAddProduct} disabled={addingProd} style={styles.primaryBtn}>
                    {addingProd ? (
                      <ActivityIndicator color="#0F172A" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Salvar Produto no Catálogo</Text>
                    )}
                  </TouchableOpacity>
                </GlassCard>

                <Text style={styles.sectionHeading}>Itens Cadastrados ({activeStore.products?.length || 0})</Text>
                {(activeStore.products || []).map((p: any) => (
                  <GlassCard key={p.id} style={{ marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      {p.imageUrl ? (
                        <Image source={{ uri: p.imageUrl }} style={styles.catalogThumb} />
                      ) : (
                        <View style={styles.catalogThumbPlaceholder}>
                          <Ionicons name="fast-food-outline" size={22} color="#94A3B8" />
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: '#F8FAFC', fontWeight: '800', fontSize: 15 }}>{p.name}</Text>
                        {!!p.description && (
                          <Text style={{ color: '#94A3B8', fontSize: 12, marginTop: 2 }} numberOfLines={2}>
                            {p.description}
                          </Text>
                        )}
                        <Text style={{ color: '#FACC15', fontWeight: '900', marginTop: 4 }}>
                          {Number(p.promoPriceXof || p.priceXof).toLocaleString('pt-PT')} XOF
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 8 }}>
                        <Switch
                          value={!!p.isAvailable}
                          onValueChange={() => toggleProductAvailable(p)}
                          trackColor={{ false: '#334155', true: '#22C55E' }}
                        />
                        <TouchableOpacity onPress={() => handleDeleteProduct(p)}>
                          <Ionicons name="trash-outline" size={18} color="#F87171" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </GlassCard>
                ))}
              </ScrollView>
            )}

            {activeTab === 'finance' && (
              <ScrollView contentContainerStyle={{ padding: 16 }}>
                <GlassCard accent="emerald">
                  <Text style={{ color: '#94A3B8', fontSize: 12, fontWeight: '700' }}>SALDO DISPONÍVEL PARA SAQUE</Text>
                  <Text style={{ color: '#4ADE80', fontSize: 30, fontWeight: '900', marginVertical: 8 }}>
                    {Number(activeStore.walletBalanceXof || 0).toLocaleString('pt-PT')} XOF
                  </Text>
                  <Text style={{ color: '#CBD5E1', fontSize: 12.5, marginBottom: 16 }}>
                    Destino: {activeStore.payoutProvider} ({activeStore.payoutPhone}) • Taxa Plataforma:{' '}
                    {Number(activeStore.commissionRate)}%
                  </Text>
                  <TouchableOpacity onPress={handleRequestPayout} disabled={requestingPayout} style={styles.primaryBtn}>
                    {requestingPayout ? (
                      <ActivityIndicator color="#0F172A" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Transferir para Meu Orange Money</Text>
                    )}
                  </TouchableOpacity>
                </GlassCard>
              </ScrollView>
            )}
          </View>
        )}
      </View>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#F8FAFC', fontSize: 17, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 12 },
  vitrineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(250, 204, 21, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 99,
    marginRight: 8,
  },
  vitrineBtnText: { color: '#FACC15', fontWeight: '800', fontSize: 12 },
  addBranchBtn: { backgroundColor: '#FACC15', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99 },
  addBranchText: { color: '#0F172A', fontWeight: '800', fontSize: 12 },
  heroTitle: { color: '#F8FAFC', fontSize: 18, fontWeight: '900', marginTop: 10, textAlign: 'center' },
  heroSub: { color: '#CBD5E1', fontSize: 12.5, textAlign: 'center', marginTop: 4, lineHeight: 18 },
  sectionHeading: { color: '#F8FAFC', fontSize: 14, fontWeight: '800', marginBottom: 10 },
  bannerPicker: {
    height: 125,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(250, 204, 21, 0.45)',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bannerPreview: { width: '100%', height: '100%', resizeMode: 'cover' },
  logoPicker: {
    width: 64,
    height: 64,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(250, 204, 21, 0.45)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoPreview: { width: '100%', height: '100%', resizeMode: 'cover' },
  uploadHint: { color: '#FDE047', fontSize: 12, fontWeight: '700', marginTop: 6 },
  label: { color: '#CBD5E1', fontSize: 12, fontWeight: '700', marginBottom: 6 },
  vCard: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    padding: 10,
    borderRadius: 14,
    marginRight: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    minWidth: 86,
  },
  vCardActive: { borderColor: '#FACC15', backgroundColor: 'rgba(250,204,21,0.16)' },
  vLabel: { color: '#E2E8F0', fontSize: 11, fontWeight: '700', marginTop: 4 },
  input: {
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    color: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 12,
  },
  primaryBtn: {
    backgroundColor: '#FACC15',
    borderRadius: 14,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  storeSwitchPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    marginRight: 8,
  },
  storeSwitchPillActive: { backgroundColor: '#FACC15', borderColor: '#FACC15' },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    margin: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.45)',
  },
  pendingTitle: { color: '#FDE047', fontWeight: '900', fontSize: 13.5 },
  pendingDesc: { color: '#E2E8F0', fontSize: 11.5, marginTop: 2, lineHeight: 16 },
  statusBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    margin: 12,
  },
  miniLogo: { width: 40, height: 40, borderRadius: 12 },
  tabsRow: { flexDirection: 'row', paddingHorizontal: 12, gap: 8, marginBottom: 6 },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#FACC15', borderColor: '#FACC15' },
  tabText: { color: '#CBD5E1', fontWeight: '700', fontSize: 12 },
  tabTextActive: { color: '#0F172A', fontWeight: '800' },
  mediaActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  mediaActionText: { color: '#F8FAFC', fontSize: 12, fontWeight: '700' },
  productPhotoPicker: {
    height: 130,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(250, 204, 21, 0.45)',
    backgroundColor: 'rgba(255,255,255,0.05)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    overflow: 'hidden',
  },
  productPhotoPreview: { width: '100%', height: '100%', resizeMode: 'cover' },
  catalogThumb: { width: 64, height: 64, borderRadius: 14 },
  catalogThumbPlaceholder: {
    width: 64,
    height: 64,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtn: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  smallBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
});
