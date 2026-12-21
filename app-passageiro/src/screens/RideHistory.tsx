import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { 
  View, Text, StyleSheet, FlatList, TouchableOpacity, 
  StatusBar, RefreshControl, ActivityIndicator, Image
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { api } from '../services/api';

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com').replace(/\/api\/?$/, '');

const formatPhotoUrl = (path?: string) => {
  if (!path || typeof path !== 'string') return undefined;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const cleanBase = API_URL.replace(/\/$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
};

interface Driver {
  fullName: string;
  vehicleBrand?: string;
  vehiclePlate?: string;
  profilePicture?: string;
}

interface Ride {
  id: string;
  createdAt: string;
  originAddress: string;
  destinationAddress: string;
  originLat?: number;
  originLng?: number;
  destinationLat?: number;
  destinationLng?: number;
  distanceKm?: number;
  paymentMethod?: string;
  vehicleType?: string;
  priceXof: number;
  status: string;
  driver?: Driver | null;
  ratings?: { stars: number }[];
}

export function RideHistory() {
  const navigation = useNavigation<any>();
  const { t } = useTranslation();

  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchHistory = useCallback(async (pageNumber = 1, isRefresh = false) => {
    if (isMountedRef.current && pageNumber === 1) setFetchError(null);
    const requestOnce = () => api.get('/passengers/rides', { params: { page: pageNumber, limit: 10 } });
    try {
      let response;
      try {
        response = await requestOnce();
      } catch (firstErr: any) {
        if (firstErr?.response?.status === 401) throw firstErr;
        await new Promise((r) => setTimeout(r, firstErr?.response?.status === 429 ? 2800 : 1200));
        response = await requestOnce();
      }
      
      if (!isMountedRef.current) return;

      const historyData: Ride[] = 
        response.data?.rides || 
        response.data?.history || 
        (Array.isArray(response.data) ? response.data : []);
      
      setHasMore(historyData.length >= 10);
      setRides(prev => isRefresh ? historyData : [...prev, ...historyData]);
      setPage(pageNumber);
      setFetchError(null);
    } catch (error: any) {
      if (!isMountedRef.current || error?.response?.status === 401) return;
      
      const errorMessage = 
        error.response?.data?.error ||
        error.response?.data?.message || 
        t('history_error_msg', 'Não foi possível carregar o histórico agora. Arraste para baixo ou toque para tentar novamente.');
      
      if (pageNumber === 1 && error?.response?.status !== 429) {
        setFetchError(errorMessage);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [t]);

  useEffect(() => {
    fetchHistory(1, true);
  }, [fetchHistory]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    fetchHistory(1, true);
  }, [fetchHistory]);

  const handleLoadMore = () => {
    if (!loadingMore && hasMore && !loading && !refreshing) {
      setLoadingMore(true);
      fetchHistory(page + 1);
    }
  };

  const summary = useMemo(() => {
    const completed = rides.filter(r => {
      const s = (r.status || '').toUpperCase();
      return s === 'FINISHED' || s === 'COMPLETED';
    });
    return {
      completedCount: completed.length,
      totalCount: rides.length,
    };
  }, [rides]);

  const handleRepeatRide = useCallback((item: Ride) => {
    const dLat = Number(item.destinationLat);
    const dLng = Number(item.destinationLng);
    const oLat = Number(item.originLat);
    const oLng = Number(item.originLng);
    const hasDest = !isNaN(dLat) && !isNaN(dLng) && dLat !== 0 && dLng !== 0;
    const hasOrig = !isNaN(oLat) && !isNaN(oLng) && oLat !== 0 && oLng !== 0;

    navigation.navigate('Home', {
      repeatRide: {
        originAddress: item.originAddress || '',
        originLat: hasOrig ? oLat : undefined,
        originLng: hasOrig ? oLng : undefined,
        destinationAddress: item.destinationAddress || '',
        destinationLat: hasDest ? dLat : undefined,
        destinationLng: hasDest ? dLng : undefined,
      },
    });
  }, [navigation]);

  const getStatusConfig = useCallback((status: string = '') => {
    const normalized = status.toUpperCase();
    const configs: Record<string, { color: string; bg: string; text: string }> = {
      FINISHED: { color: '#34D399', bg: '#0E2421', text: t('status_completed', 'Concluída') },
      COMPLETED: { color: '#34D399', bg: '#0E2421', text: t('status_completed', 'Concluída') },
      CANCELLED: { color: '#F87171', bg: '#26141A', text: t('status_cancelled', 'Cancelada') },
      CANCELED: { color: '#F87171', bg: '#26141A', text: t('status_cancelled', 'Cancelada') },
      IN_PROGRESS: { color: '#38BDF8', bg: '#0C1A28', text: t('status_in_progress', 'Em Andamento') },
      PENDING: { color: '#FACC15', bg: '#241D0F', text: t('status_pending', 'Pendente') },
      ACCEPTED: { color: '#7DD3FC', bg: '#0C1A28', text: t('status_accepted', 'Aceita') },
    };
    return configs[normalized] || { color: '#94A3B8', bg: '#162238', text: status || t('status_pending', 'Pendente') };
  }, [t]);

  const renderRide = useCallback(({ item }: { item: Ride }) => {
    const rating = item.ratings?.[0]?.stars;
    const statusConfig = getStatusConfig(item.status);
    const rideDate = new Date(item.createdAt);
    const photoUri = formatPhotoUrl(item.driver?.profilePicture);

    const formattedDate = !isNaN(rideDate.getTime()) 
      ? `${rideDate.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} ${t('at_time', 'às')} ${rideDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
      : t('date_unavailable', 'Data Indisponível');

    const canRepeat = Boolean(item.destinationAddress && Number(item.destinationLat) !== 0 && Number(item.destinationLng) !== 0);

    return (
      <TouchableOpacity 
        style={styles.card} 
        activeOpacity={0.85}
        onPress={() => navigation.navigate('RideDetails', { rideId: item.id, ride: item })}
      >
        <View style={styles.cardHeader}>
          <View style={styles.dateRow}>
            <Ionicons name="calendar-outline" size={14} color="#94A3B8" />
            <Text style={styles.dateText}>{formattedDate}</Text>
          </View>
          <View style={[styles.statusBadgeContainer, { backgroundColor: statusConfig.bg }]}>
            <Text style={[styles.statusBadgeText, { color: statusConfig.color }]}>
              {statusConfig.text}
            </Text>
          </View>
        </View>

        {item.driver && (
          <View style={styles.driverSection}>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={styles.driverAvatarFallback} resizeMode="cover" />
            ) : (
              <View style={styles.driverAvatarFallback}>
                <Ionicons name="person" size={20} color="#94A3B8" />
              </View>
            )}
            
            <View style={styles.driverInfo}>
              <Text style={styles.driverName}>{item.driver.fullName}</Text>
              <Text style={styles.carInfo}>
                {item.driver.vehicleBrand ? `${item.driver.vehicleBrand} • ` : ''}{item.driver.vehiclePlate || t('plate_ni', 'Placa N/I')}
              </Text>
            </View>
            {rating ? (
              <View style={styles.ratingBox}>
                <Ionicons name="star" size={13} color="#FACC15" />
                <Text style={styles.ratingText}>{rating}</Text>
              </View>
            ) : null}
          </View>
        )}

        <View style={styles.routeContainer}>
          <View style={styles.routePoint}>
            <View style={styles.dotYellow} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.routeMicroLabel}>{t('incoming_pickup_caps', 'PARTIDA')}</Text>
              <Text style={styles.addressText} numberOfLines={1}>
                {item.originAddress || t('origin_not_informed', 'Origem não informada')}
              </Text>
            </View>
          </View>
          <View style={styles.routeLine} />
          <View style={styles.routePoint}>
            <View style={styles.dotBlack} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.routeMicroLabel}>{t('incoming_dest_caps', 'DESTINO')}</Text>
              <Text style={styles.addressText} numberOfLines={1}>
                {item.destinationAddress || t('destination_not_informed', 'Destino não informado')}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View>
            <Text style={styles.priceLabel}>{t('total_amount', 'Valor Total')}</Text>
            <Text style={styles.priceValue}>
              {Number(item.priceXof || 0).toLocaleString('pt-PT')} XOF
            </Text>
          </View>

          {canRepeat ? (
            <TouchableOpacity
              style={styles.repeatButton}
              activeOpacity={0.8}
              onPress={() => handleRepeatRide(item)}
            >
              <Ionicons name="refresh" size={15} color="#0B1220" />
              <Text style={styles.repeatButtonText}>{t('repeat_ride', 'Pedir novamente')}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.detailsPill}>
              <Text style={styles.detailsPillText}>{t('view_receipt', 'Recibo')}</Text>
              <Ionicons name="chevron-forward" size={14} color="#94A3B8" />
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  }, [navigation, getStatusConfig, handleRepeatRide, t]);

  const keyExtractor = useCallback((item: Ride, index: number) => {
    return item.id ? `ride-${item.id}` : `index-${index}`;
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor="#060B14" />
      
      <View style={styles.header}>
        <TouchableOpacity 
          onPress={() => navigation.goBack()} 
          style={styles.backButton} 
          activeOpacity={0.75}
          accessibilityLabel="Voltar"
        >
          <Ionicons name="arrow-back" size={20} color="#F8FAFC" />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.headerTitle}>{t('my_rides', 'Minhas Corridas')}</Text>
          <Text style={styles.headerSub}>{t('history_sub_pax', 'Recibos oficiais e histórico de viagens')}</Text>
        </View>
        <TouchableOpacity
          onPress={handleRefresh}
          style={styles.refreshHeaderBtn}
          activeOpacity={0.75}
        >
          <Ionicons name="refresh" size={18} color="#FACC15" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#FACC15" />
        </View>
      ) : (
        <>
          {fetchError ? (
            <TouchableOpacity
              onPress={() => fetchHistory(1, true)}
              activeOpacity={0.85}
              style={{ marginHorizontal: 16, marginTop: 12, padding: 12, borderRadius: 14, backgroundColor: '#241D0F', borderWidth: 1, borderColor: 'rgba(250, 204, 21, 0.45)', flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <Ionicons name="refresh-circle" size={22} color="#FACC15" />
              <Text style={{ flex: 1, color: '#FDE68A', fontSize: 13, fontWeight: '600' }}>{fetchError}</Text>
            </TouchableOpacity>
          ) : null}
        <FlatList
          data={rides}
          keyExtractor={keyExtractor}
          renderItem={renderRide}
          contentContainerStyle={styles.listContainer}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl 
              refreshing={refreshing} 
              onRefresh={handleRefresh} 
              tintColor="#FACC15" 
              colors={['#FACC15']} 
            />
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.3}
          ListHeaderComponent={
            rides.length > 0 ? (
              <View style={styles.summaryStrip}>
                <View style={styles.summaryCol}>
                  <Text style={styles.summaryLabel}>{t('completed_trips_caps', 'VIAGENS CONCLUÍDAS')}</Text>
                  <Text style={styles.summaryValue}>{summary.completedCount} concluídas</Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryCol}>
                  <Text style={styles.summaryLabel}>{t('quick_shortcut_caps', 'ATALHO RÁPIDO')}</Text>
                  <Text style={[styles.summaryValue, { color: '#FACC15', fontSize: 13.5 }]}>{t('tap_for_receipt', 'Toque para ver recibo')}</Text>
                </View>
              </View>
            ) : null
          }
          ListFooterComponent={loadingMore ? <ActivityIndicator color="#FACC15" style={{ marginVertical: 16 }} /> : null}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="car-sport" size={38} color="#FACC15" />
              </View>
              <Text style={styles.emptyTitle}>{t('no_rides_found', 'Nenhuma viagem encontrada')}</Text>
              <Text style={styles.emptyText}>
                {t('no_rides_desc', 'Quando você realizar corridas ou envios, seus recibos aparecerão aqui.')}
              </Text>
              <TouchableOpacity
                style={styles.emptyCtaBtn}
                onPress={() => navigation.navigate('Home')}
                activeOpacity={0.85}
              >
                <Ionicons name="navigate" size={16} color="#0B1220" />
                <Text style={styles.emptyCtaText}>{t('request_a_ride_btn', 'Pedir uma Corrida')}</Text>
              </TouchableOpacity>
            </View>
          }
        />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060B14' },
  header: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between', 
    paddingHorizontal: 16, 
    paddingVertical: 14, 
    backgroundColor: '#0C1424', 
    borderBottomWidth: 1, 
    borderBottomColor: 'rgba(148, 163, 184, 0.16)' 
  },
  backButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#162238', justifyContent: 'center', alignItems: 'center' },
  refreshHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(250, 204, 21, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '900', color: '#F8FAFC' },
  headerSub: { fontSize: 11, color: '#94A3B8', fontWeight: '600', marginTop: 1 },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContainer: { padding: 16, flexGrow: 1 },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111A2E',
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
  },
  summaryCol: { flex: 1 },
  summaryDivider: { width: 1, height: 32, backgroundColor: 'rgba(148, 163, 184, 0.16)', marginHorizontal: 14 },
  summaryLabel: { fontSize: 10, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.6, marginBottom: 4 },
  summaryValue: { fontSize: 16.5, fontWeight: '900', color: '#F8FAFC' },
  card: { 
    backgroundColor: '#111A2E', 
    borderRadius: 22, 
    padding: 16, 
    marginBottom: 14, 
    borderWidth: 1, 
    borderColor: 'rgba(148, 163, 184, 0.2)', 
    shadowColor: '#0F172A', 
    shadowOffset: { width: 0, height: 4 }, 
    shadowOpacity: 0.05, 
    shadowRadius: 10, 
    elevation: 3 
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateText: { fontSize: 12.5, color: '#94A3B8', fontWeight: '700', textTransform: 'capitalize' },
  statusBadgeContainer: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  statusBadgeText: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  driverSection: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    marginBottom: 14, 
    backgroundColor: '#0C1424',
    padding: 11,
    borderRadius: 15,
    borderWidth: 1, 
    borderColor: 'rgba(148, 163, 184, 0.16)' 
  },
  driverAvatarFallback: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#162238', justifyContent: 'center', alignItems: 'center', borderWidth: 1.5, borderColor: '#FACC15' },
  driverInfo: { marginLeft: 12, flex: 1 },
  driverName: { fontSize: 14.5, fontWeight: '800', color: '#F8FAFC' },
  carInfo: { fontSize: 12, color: '#94A3B8', marginTop: 2, fontWeight: '600' },
  ratingBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#241D0F', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(250, 204, 21, 0.4)' },
  ratingText: { marginLeft: 4, fontSize: 12.5, fontWeight: '800', color: '#FACC15' },
  routeContainer: {
    marginBottom: 14,
    backgroundColor: '#0C1424',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
  },
  routePoint: { flexDirection: 'row', alignItems: 'flex-start' },
  dotYellow: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#FACC15', marginTop: 4, marginLeft: 2 },
  dotBlack: { width: 10, height: 10, borderRadius: 3, backgroundColor: '#00E0A4', marginTop: 4, marginLeft: 2 },
  routeLine: { width: 2, height: 14, backgroundColor: 'rgba(148, 163, 184, 0.35)', marginLeft: 6, marginVertical: 3 },
  routeMicroLabel: { fontSize: 9.5, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.5, marginBottom: 1 },
  addressText: { fontSize: 13.5, color: '#E2E8F0', fontWeight: '600' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.14)' },
  priceLabel: { fontSize: 10.5, color: '#94A3B8', fontWeight: '700', textTransform: 'uppercase' },
  priceValue: { fontSize: 17, fontWeight: '900', color: '#F8FAFC', marginTop: 1 },
  repeatButton: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FACC15', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, gap: 6 },
  repeatButtonText: { fontSize: 12.5, fontWeight: '900', color: '#0B1220' },
  detailsPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#162238', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.22)', gap: 4 },
  detailsPillText: { fontSize: 12, fontWeight: '700', color: '#CBD5E1' },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', marginTop: 60 },
  emptyIconCircle: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: '#111A2E',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#FACC15',
  },
  emptyTitle: { fontSize: 18, fontWeight: '900', color: '#F8FAFC', marginBottom: 6 },
  emptyText: { fontSize: 14, color: '#94A3B8', textAlign: 'center', paddingHorizontal: 36, lineHeight: 20, marginBottom: 20 },
  emptyCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FACC15',
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 14,
  },
  emptyCtaText: { color: '#0B1220', fontSize: 14, fontWeight: '900' },
});
