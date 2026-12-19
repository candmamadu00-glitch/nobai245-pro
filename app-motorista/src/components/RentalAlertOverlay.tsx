import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  StatusBar,
  Vibration,
  DeviceEventEmitter,
  Animated,
} from 'react-native';
import { socket, connectDriverSocket } from '../services/socket';

interface RentalAlertPayload {
  requestId?: string;
  code?: string;
  status?: string;
  event?: string;
  requestMode?: string;
  bodyStyle?: string;
  regionName?: string;
  days?: number;
  offerXof?: number;
  amountXof?: number;
  finalPriceXof?: number;
  title?: string;
  summary?: string;
  updatedAt?: string;
}

interface Props {
  enabled: boolean;
  onOpenRental: (requestId?: string) => void;
  getCurrentRouteName: () => string | undefined;
}

const TOP_OFFSET = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 10 : 52;

function getAccent(status?: string, event?: string): { color: string; label: string } {
  if (event === 'NEW_REQUEST' || status === 'OPEN') {
    return { color: '#00A87E', label: 'NOVO ALUGUEL' };
  }
  if (status === 'ACCEPTED' || event === 'ACCEPTED') {
    return { color: '#10B981', label: 'ACEITO' };
  }
  if (status === 'NEGOTIATING' || event === 'COUNTER') {
    return { color: '#F59E0B', label: 'CONTRAPROPOSTA' };
  }
  if (status === 'CANCELLED' || status === 'DECLINED') {
    return { color: '#EF4444', label: 'CANCELADO' };
  }
  return { color: '#38BDF8', label: 'ALUGUEL' };
}

export function RentalAlertOverlay({ enabled, onOpenRental, getCurrentRouteName }: Props) {
  const [alert, setAlert] = useState<RentalAlertPayload | null>(null);
  const slideAnim = useRef(new Animated.Value(-160)).current;
  const seenRef = useRef({} as Record<string, number>);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    Animated.timing(slideAnim, {
      toValue: -160,
      duration: 200,
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => setAlert(null));
  }, [slideAnim]);

  const showAlert = useCallback(
    (raw: RentalAlertPayload, defaultEvent: string) => {
      if (!raw || typeof raw !== 'object') return;
      const requestId = String(raw.requestId || '');
      const event = String(raw.event || defaultEvent);
      const status = String(raw.status || (event === 'NEW_REQUEST' ? 'OPEN' : 'UPDATED'));
      const amountToken = raw.finalPriceXof ?? raw.amountXof ?? raw.offerXof ?? '';
      const dedupKey = `${event}:${requestId}:${status}:${amountToken}`;
      const now = Date.now();

      for (const k of Object.keys(seenRef.current)) {
        if (now - seenRef.current[k] > 90000) delete seenRef.current[k];
      }
      if (requestId && seenRef.current[dedupKey]) return;
      if (requestId) seenRef.current[dedupKey] = now;

      // Atualiza imediatamente a tela RentalsDriver se estiver aberta
      DeviceEventEmitter.emit('nobai:rental-updated', { ...raw, event, status });

      const currentRoute = getCurrentRouteName();
      if (currentRoute === 'RentalsDriver') return;

      const summary =
        raw.summary ||
        (raw.regionName
          ? `${raw.regionName}${raw.days ? ` • ${raw.days} dia(s)` : ''}${raw.offerXof ? ` • ${Number(raw.offerXof).toLocaleString('pt-BR')} XOF` : ''}`
          : 'Toque em "Ver pedido" para responder.');

      const title =
        raw.title ||
        (event === 'NEW_REQUEST'
          ? `Novo pedido de aluguel${raw.code ? ` (${raw.code})` : ''}`
          : `Atualização de aluguel${raw.code ? ` (${raw.code})` : ''}`);

      setAlert({ ...raw, requestId, event, status, title, summary });

      if (Platform.OS !== 'web' && event !== 'CANCELLED') {
        try {
          Vibration.vibrate(event === 'NEW_REQUEST' ? [0, 260, 120, 260] : [0, 180]);
        } catch {}
      }

      slideAnim.stopAnimation();
      slideAnim.setValue(-160);
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: Platform.OS !== 'web',
        friction: 8,
        tension: 70,
      }).start();

      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => {
        dismiss();
      }, event === 'NEW_REQUEST' ? 25000 : 16000);
    },
    [dismiss, getCurrentRouteName, slideAnim]
  );

  useEffect(() => {
    if (!enabled) {
      setAlert(null);
      return;
    }

    connectDriverSocket().catch(() => {});

    const onNewRequest = (payload: any) => showAlert(payload, 'NEW_REQUEST');
    const onUpdated = (payload: any) => showAlert(payload, 'UPDATED');
    const onReconnect = () => DeviceEventEmitter.emit('nobai:rental-updated', { event: 'RECONNECT' });

    socket.on('rental:new_request', onNewRequest);
    socket.on('rental:updated', onUpdated);
    socket.on('connect', onReconnect);

    const pushSub = DeviceEventEmitter.addListener('nobai:rental-push-incoming', (payload: any) => {
      showAlert(payload, payload?.event || 'UPDATED');
    });

    return () => {
      socket.off('rental:new_request', onNewRequest);
      socket.off('rental:updated', onUpdated);
      socket.off('connect', onReconnect);
      pushSub.remove();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [enabled, showAlert]);

  if (!enabled || !alert) return null;
  const accent = getAccent(alert.status, alert.event);

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <Animated.View
        style={[
          styles.card,
          { borderLeftColor: accent.color, transform: [{ translateY: slideAnim }] },
        ]}
      >
        <View style={styles.topRow}>
          <View style={[styles.badge, { backgroundColor: accent.color }]}>
            <Text style={styles.badgeText}>{accent.label}</Text>
          </View>
          {alert.code ? <Text style={styles.code}>{alert.code}</Text> : null}
          <TouchableOpacity onPress={dismiss} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={styles.closeX}>✕</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.title} numberOfLines={1}>
          {alert.title}
        </Text>
        <Text style={styles.summary} numberOfLines={2}>
          {alert.summary}
        </Text>

        <View style={styles.actions}>
          <TouchableOpacity style={styles.ghostBtn} onPress={dismiss}>
            <Text style={styles.ghostBtnText}>Depois</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: accent.color }]}
            onPress={() => {
              const targetId = alert.requestId;
              dismiss();
              onOpenRental(targetId);
            }}
          >
            <Text style={styles.primaryBtnText}>Ver pedido →</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: TOP_OFFSET,
    left: 12,
    right: 12,
    zIndex: 9999,
    elevation: 24,
  },
  card: {
    backgroundColor: '#0B1220',
    borderRadius: 16,
    borderLeftWidth: 5,
    borderWidth: 1,
    borderColor: '#1E293B',
    padding: 14,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#0B1220',
    letterSpacing: 0.5,
  },
  code: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  closeX: {
    fontSize: 15,
    color: '#94A3B8',
    fontWeight: '700',
    paddingHorizontal: 4,
  },
  title: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 3,
  },
  summary: {
    fontSize: 12.5,
    color: '#CBD5E1',
    lineHeight: 18,
    marginBottom: 12,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  ghostBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#1E293B',
  },
  ghostBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  primaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  primaryBtnText: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#0B1220',
  },
});