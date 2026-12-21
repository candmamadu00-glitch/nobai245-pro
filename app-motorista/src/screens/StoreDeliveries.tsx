import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  Linking,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { api } from '../services/api';
import { Illustration3D } from '../components/Illustration3D';

const VERTICAL_LABELS: Record<string, string> = {
  RESTAURANT: 'Restaurante',
  GROCERY: 'Supermercado',
  PHARMACY: 'Farmácia',
  ELECTRONICS: 'Eletrônicos',
  COSMETICS: 'Cosméticos',
  FASHION: 'Moda & Loja',
};

export function StoreDeliveries() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeOrder, setActiveOrder] = useState<any | null>(null);
  const [availableOrders, setAvailableOrders] = useState<any[]>([]);
  const [pinInput, setPinInput] = useState('');
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const loadDeliveries = useCallback(async () => {
    try {
      const [activeRes, availRes] = await Promise.all([
        api.get('/marketplace/driver/active').catch(() => ({ data: { order: null } })),
        api.get('/marketplace/driver/available').catch(() => ({ data: { orders: [] } })),
      ]);
      setActiveOrder(activeRes.data?.order || null);
      setAvailableOrders(availRes.data?.orders || []);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDeliveries();
    const timer = setInterval(loadDeliveries, 15000);
    return () => clearInterval(timer);
  }, [loadDeliveries]);

  const handleAcceptDelivery = async (orderId: string) => {
    setSubmittingId(orderId);
    try {
      await api.post(`/marketplace/driver/orders/${orderId}/accept`);
      setPinInput('');
      await loadDeliveries();
      Alert.alert(
        'Entrega Aceita!',
        'Dirija-se ao estabelecimento e solicite o PIN de Retirada (4 dígitos) ao atendente.'
      );
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Esta entrega já foi aceita por outro parceiro.');
      loadDeliveries();
    } finally {
      setSubmittingId(null);
    }
  };

  const handleConfirmPickup = async () => {
    if (!activeOrder) return;
    if (pinInput.trim().length < 4) {
      Alert.alert('PIN Obrigatório', 'Digite os 4 dígitos do PIN de Retirada informado pela loja.');
      return;
    }
    setSubmittingId(activeOrder.id);
    try {
      await api.post(`/marketplace/driver/orders/${activeOrder.id}/pickup`, {
        pickupPin: pinInput.trim(),
      });
      setPinInput('');
      await loadDeliveries();
      Alert.alert(
        'Pedido Retirado!',
        'Siga para o endereço do cliente. Peça o PIN de Entrega antes de finalizar.'
      );
    } catch (err: any) {
      Alert.alert('PIN Incorreto', err?.response?.data?.error || 'Verifique o código de retirada com a loja.');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleConfirmDelivery = async () => {
    if (!activeOrder) return;
    if (pinInput.trim().length < 4) {
      Alert.alert('PIN Obrigatório', 'Peça ao cliente os 4 dígitos do PIN de Entrega antes de entregar o pacote.');
      return;
    }
    setSubmittingId(activeOrder.id);
    try {
      await api.post(`/marketplace/driver/orders/${activeOrder.id}/deliver`, {
        deliveryPin: pinInput.trim(),
      });
      setPinInput('');
      await loadDeliveries();
      Alert.alert(
        'Entrega Concluída! 🎉',
        'O ganho desta entrega foi creditado na sua carteira Nô Bai.'
      );
    } catch (err: any) {
      Alert.alert('PIN Incorreto', err?.response?.data?.error || 'O PIN informado pelo cliente não confere.');
    } finally {
      setSubmittingId(null);
    }
  };

  const openMaps = (lat?: number | null, lng?: number | null, label?: string) => {
    const query =
      lat && lng && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
        ? `${lat},${lng}`
        : encodeURIComponent(`${label || 'Bissau'}, Guiné-Bissau`);
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${query}`);
  };

  const openWhatsApp = (phone?: string | null, msg?: string) => {
    const clean = String(phone || '').replace(/\D/g, '');
    if (!clean) return;
    const text = msg ? `?text=${encodeURIComponent(msg)}` : '';
    Linking.openURL(`https://wa.me/${clean}${text}`);
  };

  const isOutForDelivery = activeOrder?.status === 'OUT_FOR_DELIVERY';

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Cabeçalho */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={22} color="#F8FAFC" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Entregas Food & Shop</Text>
          <Text style={styles.headerSub}>Restaurantes, Mercados e Lojas em Bissau</Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            setRefreshing(true);
            loadDeliveries();
          }}
          style={styles.iconBtn}
        >
          <Ionicons name="refresh" size={20} color="#FACC15" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 90 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadDeliveries();
            }}
            tintColor="#FACC15"
          />
        }
      >
        {loading ? (
          <ActivityIndicator color="#FACC15" size="large" style={{ marginTop: 40 }} />
        ) : activeOrder ? (
          /* ENTREGA ATIVA EM ANDAMENTO */
          <View style={styles.activeCard}>
            <View style={styles.activeBanner}>
              <Illustration3D type={isOutForDelivery ? 'shield' : 'parcel'} size={52} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.stepTag}>
                  {isOutForDelivery ? 'ETAPA 2 DE 2 • EM ROTA PARA O CLIENTE' : 'ETAPA 1 DE 2 • COLETA NA LOJA'}
                </Text>
                <Text style={styles.activeCode}>Pedido {activeOrder.orderCode}</Text>
                <Text style={styles.activeEarning}>
                  Ganho da Entrega: {Number(activeOrder.driverNetXof || activeOrder.deliveryFeeXof || 0).toLocaleString('pt-PT')} XOF
                </Text>
              </View>
            </View>

            {/* Alerta de Cobrança em Dinheiro se aplicável */}
            {activeOrder.paymentMethod === 'CASH' ? (
              <View style={styles.cashAlert}>
                <Ionicons name="cash-outline" size={20} color="#FACC15" />
                <Text style={styles.cashAlertText}>
                  PAGAMENTO EM DINHEIRO: Cobrar {Number(activeOrder.totalXof || 0).toLocaleString('pt-PT')} XOF do cliente na entrega.
                </Text>
              </View>
            ) : (
              <View style={styles.paidAlert}>
                <Ionicons name="checkmark-circle" size={18} color="#4ADE80" />
                <Text style={styles.paidAlertText}>Pedido já pago via Orange Money (Não cobrar do cliente)</Text>
              </View>
            )}

            {/* Dados da Etapa Atual */}
            {!isOutForDelivery ? (
              <View style={styles.locationBox}>
                <Text style={styles.locLabel}>RETIRAR EM:</Text>
                <Text style={styles.locTitle}>{activeOrder.store?.name}</Text>
                <Text style={styles.locAddress}>
                  {activeOrder.store?.address} • {activeOrder.store?.neighborhood}
                </Text>
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => openMaps(activeOrder.store?.lat, activeOrder.store?.lng, activeOrder.store?.name)}
                    style={[styles.miniBtn, { backgroundColor: '#2563EB' }]}
                  >
                    <Ionicons name="navigate" size={15} color="#FFFFFF" />
                    <Text style={styles.miniBtnText}>Abrir Mapa</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      openWhatsApp(
                        activeOrder.store?.whatsappPhone,
                        `Olá! Sou o entregador Nô Bai do pedido ${activeOrder.orderCode}. Estou a caminho para retirar.`
                      )
                    }
                    style={[styles.miniBtn, { backgroundColor: '#16A34A' }]}
                  >
                    <Ionicons name="logo-whatsapp" size={15} color="#FFFFFF" />
                    <Text style={styles.miniBtnText}>WhatsApp Loja</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.locationBox}>
                <Text style={styles.locLabel}>ENTREGAR PARA:</Text>
                <Text style={styles.locTitle}>{activeOrder.customerName}</Text>
                <Text style={styles.locAddress}>
                  {activeOrder.deliveryAddress} ({activeOrder.deliveryNeighborhood})
                </Text>
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => openMaps(activeOrder.deliveryLat, activeOrder.deliveryLng, activeOrder.deliveryAddress)}
                    style={[styles.miniBtn, { backgroundColor: '#2563EB' }]}
                  >
                    <Ionicons name="navigate" size={15} color="#FFFFFF" />
                    <Text style={styles.miniBtnText}>Navegar Cliente</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      openWhatsApp(
                        activeOrder.customerPhone,
                        `Olá ${activeOrder.customerName}! Sou seu entregador Nô Bai com o pedido ${activeOrder.orderCode}.`
                      )
                    }
                    style={[styles.miniBtn, { backgroundColor: '#16A34A' }]}
                  >
                    <Ionicons name="logo-whatsapp" size={15} color="#FFFFFF" />
                    <Text style={styles.miniBtnText}>WhatsApp Cliente</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Lista de Itens para Conferência */}
            <View style={styles.itemsBox}>
              <Text style={styles.itemsHeader}>Conferência dos Itens ({(activeOrder.items || []).length}):</Text>
              {(activeOrder.items || []).map((it: any) => (
                <Text key={it.id} style={styles.itemLine}>
                  • {it.quantity}x {it.productName}
                </Text>
              ))}
            </View>

            {/* Validação de PIN */}
            <View style={styles.pinBox}>
              <Text style={styles.pinTitle}>
                {isOutForDelivery ? 'DIGITE O PIN DE ENTREGA DO CLIENTE' : 'DIGITE O PIN DE RETIRADA DA LOJA'}
              </Text>
              <TextInput
                value={pinInput}
                onChangeText={setPinInput}
                keyboardType="number-pad"
                maxLength={4}
                placeholder="0000"
                placeholderTextColor="#94A3B8"
                style={styles.pinInput}
              />
              <TouchableOpacity
                onPress={isOutForDelivery ? handleConfirmDelivery : handleConfirmPickup}
                disabled={submittingId === activeOrder.id}
                style={styles.confirmBtn}
              >
                {submittingId === activeOrder.id ? (
                  <ActivityIndicator color="#05221B" />
                ) : (
                  <Text style={styles.confirmBtnText}>
                    {isOutForDelivery ? 'Validar PIN & Concluir Entrega' : 'Validar PIN & Iniciar Rota'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          /* RADAR DE ENTREGAS DISPONÍVEIS */
          <>
            <View style={styles.heroCard}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.heroBadge}>DUPLO PIN PROTEGIDO</Text>
                <Text style={styles.heroTitle}>Entregas de Lojas & Restaurantes</Text>
                <Text style={styles.heroSub}>
                  Aceite entregas próximas em Bissau e aumente seus ganhos diários com segurança.
                </Text>
              </View>
              <Illustration3D type="parcel" size={58} />
            </View>

            <Text style={styles.sectionTitle}>Entregas Disponíveis ({availableOrders.length})</Text>

            {availableOrders.length === 0 ? (
              <View style={styles.emptyCard}>
                <Illustration3D type="parcel" size={54} />
                <Text style={styles.emptyTitle}>Nenhuma entrega aguardando agora</Text>
                <Text style={styles.emptySub}>
                  Novos pedidos de restaurantes, mercados e farmácias aparecem automaticamente aqui.
                </Text>
              </View>
            ) : (
              availableOrders.map((ord) => (
                <View key={ord.id} style={styles.orderCard}>
                  <View style={styles.orderTop}>
                    <View>
                      <Text style={styles.storeTag}>
                        {VERTICAL_LABELS[ord.store?.vertical] || 'Loja'} • {ord.orderCode}
                      </Text>
                      <Text style={styles.storeName}>{ord.store?.name}</Text>
                    </View>
                    <View style={styles.feeBadge}>
                      <Text style={styles.feeText}>
                        +{Number(ord.driverNetXof || ord.deliveryFeeXof || 0).toLocaleString('pt-PT')} XOF
                      </Text>
                    </View>
                  </View>

                  <View style={styles.routeBox}>
                    <Text style={styles.routeLine}>
                      🟡 <Text style={{ fontWeight: '700' }}>Coleta:</Text> {ord.store?.neighborhood} ({ord.store?.address})
                    </Text>
                    <Text style={styles.routeLine}>
                      🟢 <Text style={{ fontWeight: '700' }}>Entrega:</Text> {ord.deliveryNeighborhood} ({ord.deliveryAddress})
                    </Text>
                    <Text style={styles.routeMeta}>
                      {(ord.items || []).length} {(ord.items || []).length === 1 ? 'item' : 'itens'} • Pagamento:{' '}
                      {ord.paymentMethod === 'CASH' ? 'Dinheiro na entrega' : 'Pago via Orange Money'}
                    </Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => handleAcceptDelivery(ord.id)}
                    disabled={submittingId === ord.id}
                    style={styles.acceptBtn}
                  >
                    {submittingId === ord.id ? (
                      <ActivityIndicator color="#05221B" />
                    ) : (
                      <Text style={styles.acceptBtnText}>Aceitar Entrega Agora</Text>
                    )}
                  </TouchableOpacity>
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060B14' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#0C1424',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.36,
    shadowRadius: 12,
    elevation: 8,
  },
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
  headerTitle: { color: '#F8FAFC', fontSize: 17, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 12 },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111A2E',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1.2,
    borderColor: 'rgba(234, 179, 8, 0.5)',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.36,
    shadowRadius: 12,
    elevation: 6,
  },
  heroBadge: { color: '#FACC15', fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  heroTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '800', marginTop: 4 },
  heroSub: { color: '#94A3B8', fontSize: 12, marginTop: 4 },
  sectionTitle: { color: '#F8FAFC', fontSize: 15, fontWeight: '800', marginBottom: 12 },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: '#111A2E',
    borderRadius: 20,
    padding: 28,
    marginTop: 8,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  emptyTitle: { color: '#F8FAFC', fontSize: 15, fontWeight: '800', marginTop: 12 },
  emptySub: { color: '#94A3B8', fontSize: 12, textAlign: 'center', marginTop: 6 },
  orderCard: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 15,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.34,
    shadowRadius: 10,
    elevation: 6,
  },
  orderTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  storeTag: { color: '#FACC15', fontSize: 11, fontWeight: '800' },
  storeName: { color: '#F8FAFC', fontSize: 16, fontWeight: '800', marginTop: 2 },
  feeBadge: {
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(0, 168, 126, 0.45)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  feeText: { color: '#34D399', fontWeight: '900', fontSize: 13 },
  routeBox: {
    backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    borderRadius: 12,
    padding: 12,
    marginVertical: 12,
    gap: 6,
  },
  routeLine: { color: '#E2E8F0', fontSize: 12 },
  routeMeta: { color: '#94A3B8', fontSize: 11, marginTop: 4 },
  acceptBtn: {
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.5)',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.36,
    shadowRadius: 10,
    elevation: 6,
  },
  acceptBtnText: { color: '#05221B', fontWeight: '900', fontSize: 14 },
  activeCard: {
    backgroundColor: '#111A2E',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(234, 179, 8, 0.6)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 14,
    elevation: 8,
  },
  activeBanner: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  stepTag: { color: '#FACC15', fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  activeCode: { color: '#F8FAFC', fontSize: 18, fontWeight: '900', marginTop: 2 },
  activeEarning: { color: '#34D399', fontSize: 13, fontWeight: '800', marginTop: 2 },
  cashAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.48)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  cashAlertText: { color: '#FDE68A', fontSize: 12, fontWeight: '800', flex: 1 },
  paidAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(0, 168, 126, 0.45)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  paidAlertText: { color: '#6EE7B7', fontSize: 12, fontWeight: '700', flex: 1 },
  locationBox: {
    backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  locLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '800' },
  locTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '800', marginTop: 2 },
  locAddress: { color: '#CBD5E1', fontSize: 12, marginTop: 3 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  miniBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  miniBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  itemsBox: {
    backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  itemsHeader: { color: '#94A3B8', fontSize: 11, fontWeight: '800', marginBottom: 6 },
  itemLine: { color: '#E2E8F0', fontSize: 13, marginBottom: 3 },
  pinBox: {
    backgroundColor: '#0C1424',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1.2,
    borderColor: 'rgba(0, 217, 163, 0.45)',
  },
  pinTitle: { color: '#00D9A3', fontSize: 11, fontWeight: '900', letterSpacing: 0.6, marginBottom: 10 },
  pinInput: {
    backgroundColor: '#162238',
    color: '#F8FAFC',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 10,
    textAlign: 'center',
    width: 180,
    height: 54,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(0, 217, 163, 0.5)',
    marginBottom: 14,
  },
  confirmBtn: {
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.5)',
    width: '100%',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.36,
    shadowRadius: 12,
    elevation: 7,
  },
  confirmBtnText: { color: '#05221B', fontWeight: '900', fontSize: 14 },
});
