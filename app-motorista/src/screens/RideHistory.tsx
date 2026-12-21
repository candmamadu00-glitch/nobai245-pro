import React, { useEffect, useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  View, Text, StyleSheet, FlatList, TouchableOpacity, 
  ActivityIndicator, StatusBar, RefreshControl, Image 
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { api } from '../services/api';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com';

interface Ride {
  id: string;
  createdAt: string;
  originAddress: string;
  destinationAddress: string;
  priceXof: number;
  status: string;
  passenger?: {
    fullName: string;
    profilePicture?: string;
  } | null;
  ratings?: { stars: number }[];
}

function formatMoney(amount: number): string {
  const num = Math.round(Number(amount) || 0);
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function RideHistory() {
  const { t } = useTranslation();
  const navigation = useNavigation<any>();
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);

  const formatImageUrl = (path?: string) => 
    path ? (path.startsWith('http') ? path : `${API_URL}${path.startsWith('/') ? '' : '/'}${path}`) : undefined;

  const fetchHistory = async (pageNumber: number, shouldRefresh = false) => {
    if (!hasMore && !shouldRefresh) return;

    try {
      const response = await api.get(`/drivers/finance?page=${pageNumber}&limit=10`);
      const rawData = response.data?.history || response.data?.rides || response.data;
      const historyData: Ride[] = Array.isArray(rawData) ? rawData : [];

      if (shouldRefresh) {
        setRides(historyData);
      } else {
        setRides(prev => [...prev, ...historyData]);
      }

      setHasMore(historyData.length >= 10);
    } catch (error) {
      console.error('Erro ao buscar histórico do motorista:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    fetchHistory(1, true);
  }, []);

  const handleRefresh = () => {
    setRefreshing(true);
    setPage(1);
    setHasMore(true);
    fetchHistory(1, true);
  };

  const handleLoadMore = () => {
    if (!loadingMore && hasMore && !loading) {
      setLoadingMore(true);
      const nextPage = page + 1;
      setPage(nextPage);
      fetchHistory(nextPage, false);
    }
  };

  const summary = useMemo(() => {
    const completed = rides.filter(r => r.status === 'FINISHED' || r.status === 'COMPLETED');
    const netTotal = completed.reduce((acc, r) => acc + Number(r.priceXof || 0) * 0.8, 0);
    return {
      completedCount: completed.length,
      netTotal,
    };
  }, [rides]);

  const getStatusConfig = (status: string) => {
    switch(status) {
      case 'FINISHED': 
      case 'COMPLETED': 
        return { text: t('status_completed', 'Concluída'), color: '#34D399', bg: '#0E2421', border: 'rgba(0, 224, 164, 0.4)', icon: 'checkmark-circle' as const };
      case 'CANCELLED': 
        return { text: t('status_cancelled', 'Cancelada'), color: '#F87171', bg: '#26141A', border: 'rgba(248, 113, 113, 0.4)', icon: 'close-circle' as const };
      case 'IN_PROGRESS':
        return { text: t('status_in_progress', 'Em Andamento'), color: '#38BDF8', bg: '#0C1A28', border: 'rgba(56, 189, 248, 0.4)', icon: 'car-sport' as const };
      default: 
        return { text: status, color: '#FACC15', bg: '#241D0F', border: 'rgba(250, 204, 21, 0.4)', icon: 'time' as const };
    }
  };

  const renderRide = ({ item }: { item: Ride }) => {
    const rating = item.ratings && item.ratings.length > 0 ? item.ratings[0].stars : null;
    const gain = Number(item.priceXof || 0) * 0.8;
    const statusConfig = getStatusConfig(item.status);
    const passengerPhoto = formatImageUrl(item.passenger?.profilePicture);
    const isCancelled = item.status === 'CANCELLED';

    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.dateContainer}>
            <Ionicons name="calendar-outline" size={14} color="#64748B" />
            <Text style={styles.dateText}>
              {new Date(item.createdAt).toLocaleDateString('pt-BR')} • {new Date(item.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: statusConfig.bg, borderColor: statusConfig.border }]}>
            <Ionicons name={statusConfig.icon} size={13} color={statusConfig.color} style={{ marginRight: 4 }} />
            <Text style={[styles.statusBadgeText, { color: statusConfig.color }]}>
              {statusConfig.text}
            </Text>
          </View>
        </View>

        {item.passenger && (
          <View style={styles.passengerContainer}>
            {passengerPhoto ? (
               <Image source={{ uri: passengerPhoto }} style={styles.passengerAvatar} />
            ) : (
              <View style={styles.passengerAvatarPlaceholder}>
                <Ionicons name="person" size={18} color="#64748B" />
              </View>
            )}
            <View style={styles.passengerInfo}>
              <Text style={styles.passengerName} numberOfLines={1}>{item.passenger.fullName}</Text>
              <Text style={styles.passengerRole}>{t('verified_passenger', 'Passageiro verificado')}</Text>
            </View>
            {rating && (
              <View style={styles.ratingBadge}>
                <Ionicons name="star" size={13} color="#FACC15" />
                <Text style={styles.ratingText}>{rating.toFixed(1)}</Text>
              </View>
            )}
          </View>
        )}

        <View style={styles.routeBox}>
          <View style={styles.routePoint}>
            <View style={styles.iconWrapperOrigin}>
              <View style={styles.innerDotOrigin} />
            </View>
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.routeLabel}>{t('incoming_pickup_caps', 'EMBARQUE')}</Text>
              <Text style={styles.addressText} numberOfLines={2}>{item.originAddress}</Text>
            </View>
          </View>
          <View style={styles.routeTimeline} />
          <View style={styles.routePoint}>
            <View style={styles.iconWrapperDest}>
              <Ionicons name="location-sharp" size={11} color="#0B1220" />
            </View>
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={styles.routeLabel}>{t('incoming_dest_caps', 'DESTINO')}</Text>
              <Text style={styles.addressText} numberOfLines={2}>{item.destinationAddress}</Text>
            </View>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <View style={styles.footerLeft}>
            <View style={[styles.walletPill, isCancelled && { backgroundColor: '#162238' }]}>
              <Ionicons name="cash-outline" size={15} color={isCancelled ? '#94A3B8' : '#34D399'} />
            </View>
            <Text style={styles.priceLabel}>{t('net_gain_80', 'Ganho líquido (80%)')}</Text>
          </View>
          <Text style={[styles.priceValue, isCancelled && styles.priceValueCancelled]}>
            {formatMoney(gain)} XOF
          </Text>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor="#060B14" />
      
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} activeOpacity={0.8}>
          <Ionicons name="arrow-back" size={20} color="#F8FAFC" />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.headerTitle}>{t('history_title_driver', 'Histórico de Viagens')}</Text>
          <Text style={styles.headerSub}>{t('history_sub_driver', 'Registro completo das suas corridas')}</Text>
        </View>
        <TouchableOpacity
          onPress={() => navigation.navigate('Earnings')}
          style={styles.earningsShortcutBtn}
          activeOpacity={0.8}
        >
          <Ionicons name="bar-chart" size={18} color="#FACC15" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#00E0A4" />
          <Text style={styles.loadingText}>{t('searching_rides', 'Buscando suas corridas...')}</Text>
        </View>
      ) : (
        <FlatList
          data={rides}
          keyExtractor={(item, index) => item.id || String(index)}
          renderItem={renderRide}
          contentContainerStyle={styles.listContainer}
          showsVerticalScrollIndicator={false}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.3}
          ListHeaderComponent={
            rides.length > 0 ? (
              <View style={styles.summaryStrip}>
                <View style={styles.summaryCol}>
                  <Text style={styles.summaryLabel}>{t('completed_list_caps', 'CONCLUÍDAS (LISTA)')}</Text>
                  <Text style={styles.summaryValue}>{summary.completedCount} corridas</Text>
                </View>
                <View style={styles.summaryDivider} />
                <View style={styles.summaryCol}>
                  <Text style={styles.summaryLabel}>{t('net_gain_caps', 'GANHO LÍQUIDO')}</Text>
                  <Text style={[styles.summaryValue, { color: '#34D399' }]}>{formatMoney(summary.netTotal)} XOF</Text>
                </View>
              </View>
            ) : null
          }
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#00E0A4" colors={['#00E0A4']} />
          }
          ListFooterComponent={
            loadingMore ? <ActivityIndicator size="small" color="#00E0A4" style={{ marginVertical: 20 }} /> : null
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="car-sport" size={40} color="#FACC15" />
              </View>
              <Text style={styles.emptyTitle}>{t('no_rides_yet', 'Nenhuma corrida ainda')}</Text>
              <Text style={styles.emptyText}>
                Quando você concluir suas primeiras viagens, todos os detalhes e ganhos aparecerão aqui.
              </Text>
              <TouchableOpacity
                style={styles.emptyCtaBtn}
                onPress={() => navigation.goBack()}
                activeOpacity={0.85}
              >
                <Ionicons name="navigate" size={16} color="#0B1220" />
                <Text style={styles.emptyCtaText}>{t('back_to_map', 'Voltar para o Mapa')}</Text>
              </TouchableOpacity>
            </View>
          }
        />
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
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  earningsShortcutBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(234, 179, 8, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '900', color: '#F8FAFC' },
  headerSub: { fontSize: 11, color: '#94A3B8', fontWeight: '600', marginTop: 1 },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 14, color: '#94A3B8', fontSize: 14, fontWeight: '600' },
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
  summaryDivider: { width: 1, height: 32, backgroundColor: 'rgba(255,255,255,0.12)', marginHorizontal: 14 },
  summaryLabel: { fontSize: 10, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.6, marginBottom: 4 },
  summaryValue: { fontSize: 17, fontWeight: '900', color: '#F8FAFC' },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', marginTop: 64, paddingHorizontal: 32 },
  emptyIconCircle: {
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: '#111A2E',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 2,
    borderColor: '#FACC15',
  },
  emptyTitle: { fontSize: 19, fontWeight: '900', color: '#F8FAFC', marginBottom: 6 },
  emptyText: { color: '#94A3B8', fontSize: 14, textAlign: 'center', lineHeight: 21, marginBottom: 22 },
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
  listContainer: { padding: 16, paddingBottom: 40 },
  card: {
    backgroundColor: '#111A2E',
    borderRadius: 22,
    padding: 16,
    marginBottom: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  dateContainer: { flexDirection: 'row', alignItems: 'center' },
  dateText: { fontSize: 12.5, color: '#94A3B8', fontWeight: '700', marginLeft: 6 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, borderWidth: 1 },
  statusBadgeText: { fontSize: 11.5, fontWeight: '800' },
  passengerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0C1424',
    padding: 11,
    borderRadius: 15,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
  },
  passengerAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#162238', borderWidth: 1.5, borderColor: '#FACC15' },
  passengerAvatarPlaceholder: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#162238', alignItems: 'center', justifyContent: 'center' },
  passengerInfo: { marginLeft: 11, flex: 1 },
  passengerName: { fontSize: 14.5, fontWeight: '800', color: '#F8FAFC', marginBottom: 1 },
  passengerRole: { fontSize: 11.5, color: '#94A3B8', fontWeight: '600' },
  ratingBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#241D0F', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(250, 204, 21, 0.4)' },
  ratingText: { marginLeft: 4, fontSize: 12.5, fontWeight: '800', color: '#FACC15' },
  routeBox: {
    backgroundColor: '#0C1424',
    borderRadius: 16,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
  },
  routePoint: { flexDirection: 'row', alignItems: 'flex-start' },
  iconWrapperOrigin: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#0E2421', justifyContent: 'center', alignItems: 'center', marginTop: 2 },
  innerDotOrigin: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#00E0A4' },
  iconWrapperDest: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FACC15', justifyContent: 'center', alignItems: 'center', marginTop: 2 },
  routeTimeline: { width: 2, height: 14, backgroundColor: 'rgba(148, 163, 184, 0.35)', marginLeft: 9, marginVertical: 3 },
  routeLabel: { fontSize: 9.5, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.5, marginBottom: 1 },
  addressText: { fontSize: 13.5, color: '#E2E8F0', lineHeight: 19, fontWeight: '600' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.14)' },
  footerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  walletPill: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#0E2421', alignItems: 'center', justifyContent: 'center' },
  priceLabel: { fontSize: 13, color: '#94A3B8', fontWeight: '700' },
  priceValue: { fontSize: 18, fontWeight: '900', color: '#34D399' },
  priceValueCancelled: { color: '#94A3B8', textDecorationLine: 'line-through' }
});
