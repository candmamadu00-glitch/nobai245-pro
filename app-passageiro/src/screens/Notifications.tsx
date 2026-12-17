import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  ScrollView,
  StatusBar,
  Pressable,
  DeviceEventEmitter,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../services/api';
import { NOTIFICATIONS_UPDATED_EVENT, NOTIFICATIONS_INCOMING_EVENT } from '../components/NotificationBellButton';

const API_BASE = '/passengers/notifications';
const HEADER_BG = '#0F172A';
const ACCENT = '#EAB308';
const ACCENT_TEXT = '#0F172A';
const ROLE_LABEL = 'Passageiro';

export interface NotificationItem {
  id: string;
  recipientId: string;
  title: string;
  body: string;
  category: string;
  targetGroup: string;
  sentAt: string;
  readAt: string | null;
  isRead: boolean;
}

type CategoryStyle = {
  label: string;
  icon: any;
  color: string;
  bg: string;
  border: string;
};

const CATEGORY_MAP: Record<string, CategoryStyle> = {
  OPERACAO: {
    label: 'Operação',
    icon: 'navigate-circle',
    color: '#2563EB',
    bg: '#EFF6FF',
    border: '#BFDBFE',
  },
  INCENTIVO: {
    label: 'Incentivo',
    icon: 'gift',
    color: '#059669',
    bg: '#ECFDF5',
    border: '#A7F3D0',
  },
  FINANCEIRO: {
    label: 'Financeiro',
    icon: 'wallet',
    color: '#D97706',
    bg: '#FFFBEB',
    border: '#FDE68A',
  },
  PROMOCAO: {
    label: 'Promoção',
    icon: 'pricetag',
    color: '#7C3AED',
    bg: '#F5F3FF',
    border: '#DDD6FE',
  },
  ATUALIZACAO: {
    label: 'Novidade',
    icon: 'sparkles',
    color: '#0284C7',
    bg: '#F0F9FF',
    border: '#BAE6FD',
  },
  AVISO: {
    label: 'Comunicado',
    icon: 'megaphone',
    color: '#0F2537',
    bg: '#F1F5F9',
    border: '#CBD5E1',
  },
};

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function pad2(n: number) {
  return n < 10 ? `0${n}` : String(n);
}

function formatRelativeDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Agora';
  if (diffMin < 60) return `Há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24 && date.getDate() === now.getDate()) return `Há ${diffHours} h`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return `Ontem • ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  return `${pad2(date.getDate())} ${MONTHS[date.getMonth()]} • ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatFullDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${pad2(date.getDate())} de ${MONTHS[date.getMonth()]} de ${date.getFullYear()} às ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function getCategoryStyle(raw?: string): CategoryStyle {
  const key = String(raw || 'AVISO').toUpperCase();
  return CATEGORY_MAP[key] || CATEGORY_MAP.AVISO;
}

export function Notifications({ navigation, route }: any) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selected, setSelected] = useState<NotificationItem | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const hasLoadedRef = useRef(false);
  const lastOpenedKeyRef = useRef<string>('');

  const fetchNotifications = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);

      const res = await api.get(API_BASE);
      const list = Array.isArray(res.data?.items) ? res.data.items : [];
      setItems(list);
      setUnreadCount(
        typeof res.data?.unreadCount === 'number'
          ? res.data.unreadCount
          : list.filter((i: NotificationItem) => !i.isRead).length
      );
      hasLoadedRef.current = true;
      return list as NotificationItem[];
    } catch {
      setErrorMsg('Não foi possível carregar os comunicados agora. Verifique sua conexão.');
      return [] as NotificationItem[];
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const markItemAsRead = useCallback(async (item: NotificationItem) => {
    if (item.isRead) return;
    setItems((prev) =>
      prev.map((row) =>
        row.id === item.id ? { ...row, isRead: true, readAt: new Date().toISOString() } : row
      )
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    try {
      const res = await api.patch(`${API_BASE}/${item.id}/read`);
      if (typeof res.data?.unreadCount === 'number') {
        setUnreadCount(res.data.unreadCount);
      }
      DeviceEventEmitter.emit(NOTIFICATIONS_UPDATED_EVENT);
    } catch {
      // Sincroniza novamente no próximo refresh
    }
  }, []);

  const openNotificationDetail = useCallback(
    (item: NotificationItem) => {
      setSelected({ ...item, isRead: true, readAt: item.readAt || new Date().toISOString() });
      markItemAsRead(item);
    },
    [markItemAsRead]
  );

  const handleMarkAllRead = useCallback(async () => {
    if (unreadCount === 0 || markingAll) return;
    try {
      setMarkingAll(true);
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((row) => ({ ...row, isRead: true, readAt: row.readAt || nowIso })));
      setUnreadCount(0);
      await api.patch(`${API_BASE}/read-all`);
      DeviceEventEmitter.emit(NOTIFICATIONS_UPDATED_EVENT);
    } catch {
      fetchNotifications(true);
    } finally {
      setMarkingAll(false);
    }
  }, [unreadCount, markingAll, fetchNotifications]);

  useFocusEffect(
    useCallback(() => {
      fetchNotifications(hasLoadedRef.current);
    }, [fetchNotifications])
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(NOTIFICATIONS_INCOMING_EVENT, () => {
      fetchNotifications(hasLoadedRef.current);
    });
    return () => sub.remove();
  }, [fetchNotifications]);

  useEffect(() => {
    const targetId = route?.params?.notificationId as string | undefined;
    const openedAt = String(route?.params?.openedAt || '');
    if (!targetId) return;

    const openKey = `${targetId}:${openedAt}`;
    if (lastOpenedKeyRef.current === openKey) return;
    lastOpenedKeyRef.current = openKey;

    let active = true;
    (async () => {
      try {
        const res = await api.get(`${API_BASE}/${targetId}`);
        if (!active || !res.data?.item) return;
        const found = res.data.item as NotificationItem;
        setFilter('all');
        openNotificationDetail(found);
        fetchNotifications(true);
      } catch {
        const list = await fetchNotifications(true);
        const fallback = list.find((row) => row.id === targetId);
        if (active && fallback) {
          setFilter('all');
          openNotificationDetail(fallback);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [route?.params?.notificationId, route?.params?.openedAt, openNotificationDetail, fetchNotifications]);

  const visibleItems = filter === 'unread' ? items.filter((item) => !item.isRead) : items;

  const renderCard = ({ item }: { item: NotificationItem }) => {
    const cat = getCategoryStyle(item.category);
    return (
      <TouchableOpacity
        activeOpacity={0.86}
        onPress={() => openNotificationDetail(item)}
        style={[styles.card, !item.isRead && styles.cardUnread]}
      >
        <View style={styles.cardTopRow}>
          <View style={[styles.iconCircle, { backgroundColor: cat.bg, borderColor: cat.border }]}>
            <Ionicons name={cat.icon} size={20} color={cat.color} />
          </View>

          <View style={styles.cardContent}>
            <View style={styles.metaRow}>
              <View style={[styles.catBadge, { backgroundColor: cat.bg }]}>
                <Text style={[styles.catBadgeText, { color: cat.color }]}>{cat.label}</Text>
              </View>
              <Text style={styles.timeText}>{formatRelativeDate(item.sentAt)}</Text>
            </View>

            <View style={styles.titleRow}>
              <Text numberOfLines={2} style={[styles.cardTitle, !item.isRead && styles.cardTitleUnread]}>
                {item.title}
              </Text>
              {!item.isRead && <View style={styles.unreadDot} />}
            </View>

            <Text numberOfLines={2} style={styles.cardBody}>
              {item.body}
            </Text>

            <View style={styles.cardFooter}>
              <Text style={styles.readHint}>{item.isRead ? 'Lida • Ver completa' : 'Nova • Toque para abrir'}</Text>
              <Ionicons name="chevron-forward" size={14} color="#94A3B8" />
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const selectedCat = getCategoryStyle(selected?.category);

  return (
    <View style={styles.container}>
      <StatusBar backgroundColor={HEADER_BG} barStyle="light-content" />

      <View style={[styles.header, { paddingTop: Math.max(insets.top, 8) + 12 }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.8}>
            <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>

          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle}>Comunicados</Text>
            <Text style={styles.headerSubtitle}>
              {unreadCount > 0
                ? `${unreadCount} ${unreadCount === 1 ? 'mensagem não lida' : 'mensagens não lidas'}`
                : `Tudo em dia • ${ROLE_LABEL}`}
            </Text>
          </View>

          {unreadCount > 0 ? (
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={markingAll}
              onPress={handleMarkAllRead}
              style={styles.markAllBtn}
            >
              <Ionicons name="checkmark-done" size={15} color={ACCENT} />
              <Text style={styles.markAllText}>Ler todas</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.headerSpacer} />
          )}
        </View>

        <View style={styles.tabsWrap}>
          <TouchableOpacity
            onPress={() => setFilter('all')}
            style={[styles.tabBtn, filter === 'all' && styles.tabBtnActive]}
            activeOpacity={0.85}
          >
            <Text style={[styles.tabText, filter === 'all' && styles.tabTextActive]}>
              Todas ({items.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setFilter('unread')}
            style={[styles.tabBtn, filter === 'unread' && styles.tabBtnActive]}
            activeOpacity={0.85}
          >
            <Text style={[styles.tabText, filter === 'unread' && styles.tabTextActive]}>
              Não lidas ({unreadCount})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {errorMsg && (
        <TouchableOpacity onPress={() => fetchNotifications(true)} style={styles.errorBanner} activeOpacity={0.85}>
          <Ionicons name="alert-circle-outline" size={18} color="#B91C1C" />
          <Text style={styles.errorText}>{errorMsg}</Text>
          <Ionicons name="refresh" size={16} color="#B91C1C" />
        </TouchableOpacity>
      )}

      {loading && items.length === 0 ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={ACCENT} size="large" />
          <Text style={styles.loadingText}>Carregando comunicados...</Text>
        </View>
      ) : (
        <FlatList
          data={visibleItems}
          keyExtractor={(item) => item.id}
          renderItem={renderCard}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 20 },
            visibleItems.length === 0 && styles.emptyListContent,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchNotifications(true)}
              colors={[ACCENT]}
              tintColor={ACCENT}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="notifications-off-outline" size={34} color="#64748B" />
              </View>
              <Text style={styles.emptyTitle}>
                {filter === 'unread' ? 'Nenhuma mensagem pendente' : 'Sua caixa está vazia'}
              </Text>
              <Text style={styles.emptySubtitle}>
                {filter === 'unread'
                  ? 'Você já leu todos os comunicados enviados pela equipe Nô Bai 245.'
                  : 'Avisos importantes, novidades e comunicados aparecerão salvos aqui.'}
              </Text>
              {filter === 'unread' && items.length > 0 && (
                <TouchableOpacity onPress={() => setFilter('all')} style={styles.emptyActionBtn}>
                  <Text style={styles.emptyActionText}>Ver todas as mensagens</Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      )}

      <Modal
        animationType="slide"
        transparent
        visible={Boolean(selected)}
        onRequestClose={() => setSelected(null)}
      >
        <Pressable onPress={() => setSelected(null)} style={styles.modalBackdrop}>
          <Pressable
            onPress={() => {}}
            style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
          >
            <View style={styles.sheetHandle} />

            <View style={styles.modalHeaderRow}>
              <View style={[styles.modalIconBox, { backgroundColor: selectedCat.bg, borderColor: selectedCat.border }]}>
                <Ionicons name={selectedCat.icon} size={22} color={selectedCat.color} />
              </View>

              <View style={styles.modalBadgeWrap}>
                <View style={[styles.catBadge, { alignSelf: 'flex-start', backgroundColor: selectedCat.bg }]}>
                  <Text style={[styles.catBadgeText, { color: selectedCat.color }]}>{selectedCat.label}</Text>
                </View>
                <Text style={styles.modalDateText}>{selected ? formatFullDate(selected.sentAt) : ''}</Text>
              </View>

              <TouchableOpacity onPress={() => setSelected(null)} style={styles.modalCloseBtn} activeOpacity={0.8}>
                <Ionicons name="close" size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={styles.modalScroll}>
              <Text style={styles.modalTitle}>{selected?.title}</Text>
              <Text style={styles.modalBody}>{selected?.body}</Text>

              <View style={styles.officialStamp}>
                <Ionicons name="shield-checkmark" size={16} color="#059669" />
                <Text style={styles.officialStampText}>Comunicado oficial • Equipe Nô Bai 245</Text>
              </View>
            </ScrollView>

            <TouchableOpacity onPress={() => setSelected(null)} style={styles.modalConfirmBtn} activeOpacity={0.9}>
              <Text style={styles.modalConfirmText}>Entendi</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  header: {
    backgroundColor: HEADER_BG,
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitles: {
    flex: 1,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    color: '#CBD5E1',
    fontSize: 12,
    marginTop: 2,
  },
  headerSpacer: {
    width: 38,
  },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  markAllText: {
    color: ACCENT,
    fontSize: 11.5,
    fontWeight: '700',
  },
  tabsWrap: {
    flexDirection: 'row',
    marginTop: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  tabText: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontWeight: '700',
  },
  tabTextActive: {
    color: '#0F172A',
  },
  errorBanner: {
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    flex: 1,
    color: '#991B1B',
    fontSize: 12,
    fontWeight: '600',
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardUnread: {
    borderColor: ACCENT,
    borderWidth: 1.4,
    backgroundColor: '#FFFFFF',
  },
  cardTopRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  cardContent: {
    flex: 1,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 5,
  },
  catBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 99,
  },
  catBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  timeText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: '#334155',
    lineHeight: 20,
  },
  cardTitleUnread: {
    color: '#0F172A',
    fontWeight: '800',
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#EF4444',
  },
  cardBody: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 19,
    marginTop: 4,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    marginTop: 10,
    paddingTop: 8,
  },
  readHint: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
  },
  emptyBox: {
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 6,
  },
  emptyActionBtn: {
    marginTop: 16,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: HEADER_BG,
  },
  emptyActionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: '82%',
  },
  sheetHandle: {
    width: 44,
    height: 4.5,
    borderRadius: 99,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 14,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  modalIconBox: {
    width: 46,
    height: 46,
    borderRadius: 15,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBadgeWrap: {
    flex: 1,
    gap: 4,
  },
  modalDateText: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalScroll: {
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    lineHeight: 27,
    letterSpacing: -0.3,
  },
  modalBody: {
    fontSize: 15,
    color: '#334155',
    lineHeight: 24,
    marginTop: 12,
  },
  officialStamp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 22,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  officialStampText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#065F46',
  },
  modalConfirmBtn: {
    backgroundColor: ACCENT,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  modalConfirmText: {
    color: ACCENT_TEXT,
    fontSize: 15,
    fontWeight: '800',
  },
});