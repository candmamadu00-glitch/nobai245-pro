import React, { useState, useCallback, useEffect } from 'react';
import { TouchableOpacity, View, Text, StyleSheet, AppState, DeviceEventEmitter } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../services/api';

const UNREAD_ENDPOINT = '/passengers/notifications/unread-count';
const ACCENT = '#EAB308';
const PILL_BG = 'rgba(15, 23, 42, 0.88)';
const PILL_BORDER = 'rgba(234, 179, 8, 0.38)';

export const NOTIFICATIONS_UPDATED_EVENT = 'nobai:notifications-updated';
export const NOTIFICATIONS_INCOMING_EVENT = 'nobai:notifications-incoming';

export function useUnreadNotificationsCount() {
  const [unreadCount, setUnreadCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const res = await api.get(UNREAD_ENDPOINT);
      if (typeof res.data?.unreadCount === 'number') {
        setUnreadCount(res.data.unreadCount);
      }
    } catch {
      // Silencioso em caso de oscilação de rede
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  useEffect(() => {
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    const updSub = DeviceEventEmitter.addListener(NOTIFICATIONS_UPDATED_EVENT, refresh);
    const incSub = DeviceEventEmitter.addListener(NOTIFICATIONS_INCOMING_EVENT, refresh);
    return () => {
      appSub.remove();
      updSub.remove();
      incSub.remove();
    };
  }, [refresh]);

  return { unreadCount, refresh };
}

interface BellProps {
  onPress: () => void;
  style?: any;
}

export function NotificationBellButton({ onPress, style }: BellProps) {
  const { unreadCount } = useUnreadNotificationsCount();
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <TouchableOpacity
      accessibilityLabel="Abrir histórico de comunicados"
      accessibilityRole="button"
      activeOpacity={0.85}
      onPress={onPress}
      style={[styles.pill, style]}
    >
      <Ionicons name={unreadCount > 0 ? 'notifications' : 'notifications-outline'} size={18} color={ACCENT} />
      {unreadCount > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badgeText}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  pill: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: PILL_BG,
    borderWidth: 1,
    borderColor: PILL_BORDER,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
});