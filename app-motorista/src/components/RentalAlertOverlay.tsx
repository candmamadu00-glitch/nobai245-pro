import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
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
  PanResponder,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { socket, connectDriverSocket } from '../services/socket';
import { NOBAI_COLORS, NOBAI_RADIUS } from '../theme/nobaiTheme';

interface RentalAlertPayload {
  requestId?: string;
  code?: string;
  status?: string;
  event?: string;
  requestMode?: string;
  bodyStyle?: string;
  regionName?: string;
  pickupAddress?: string;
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

interface AccentConfig {
  color: string;
  softBg: string;
  borderColor: string;
  textOnAccent: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  durationMs: number;
  heroLabel: string;
}

const TOP_OFFSET = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 10 : 54;
const RING_SIZE = 44;
const RING_STROKE = 3;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

function toPositiveNumber(val: unknown): number | null {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

function formatXof(val: number): string {
  return `${String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} XOF`;
}

function formatBodyStyle(raw?: string): string | null {
  if (!raw) return null;
  const key = String(raw).toUpperCase();
  const map: Record<string, string> = {
    SEDAN: 'Sedan',
    SUV: 'SUV',
    SUV_4X4: 'SUV 4x4',
    HATCH: 'Hatch',
    HATCHBACK: 'Hatch',
    VAN: 'Van',
    MINIBUS: 'Minibus',
    BUS: 'Autocarro',
    PICKUP: 'Pickup',
    EXECUTIVE: 'Executivo',
    LUXURY: 'Luxo',
    COMPACT: 'Compacto',
    MOTO_CARRO: 'Moto-Carro',
    TOCA_TOCA: 'Toca-Toca',
    PARTICULAR: 'Particular',
    TAXI: 'Táxi',
  };
  if (map[key]) return map[key];
  return key
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getAccent(status?: string, event?: string): AccentConfig {
  if (event === 'NEW_REQUEST' || status === 'OPEN') {
    return {
      color: NOBAI_COLORS.accent,
      softBg: 'rgba(0, 168, 126, 0.16)',
      borderColor: 'rgba(0, 168, 126, 0.45)',
      textOnAccent: NOBAI_COLORS.obsidian,
      label: 'NOVO ALUGUEL',
      icon: 'car-sport',
      durationMs: 25000,
      heroLabel: 'Proposta inicial',
    };
  }
  if (status === 'CONFIRMED' || status === 'ACCEPTED' || event === 'ACCEPTED') {
    return {
      color: NOBAI_COLORS.accentBright,
      softBg: 'rgba(16, 185, 129, 0.16)',
      borderColor: 'rgba(16, 185, 129, 0.45)',
      textOnAccent: NOBAI_COLORS.obsidian,
      label: 'RESERVA CONFIRMADA',
      icon: 'checkmark-circle',
      durationMs: 18000,
      heroLabel: 'Valor fechado',
    };
  }
  if (status === 'NEGOTIATING' || event === 'COUNTER') {
    return {
      color: NOBAI_COLORS.gold,
      softBg: 'rgba(245, 158, 11, 0.16)',
      borderColor: 'rgba(245, 158, 11, 0.45)',
      textOnAccent: NOBAI_COLORS.obsidian,
      label: 'CONTRAPROPOSTA',
      icon: 'swap-horizontal',
      durationMs: 22000,
      heroLabel: 'Nova oferta',
    };
  }
  if (status === 'DISPUTED') {
    return {
      color: NOBAI_COLORS.rose,
      softBg: 'rgba(244, 63, 94, 0.16)',
      borderColor: 'rgba(244, 63, 94, 0.50)',
      textOnAccent: NOBAI_COLORS.white,
      label: 'DISPUTA ABERTA',
      icon: 'warning',
      durationMs: 22000,
      heroLabel: 'Valor em análise',
    };
  }
  if (status === 'CANCELLED' || status === 'DECLINED' || event === 'CANCELLED') {
    return {
      color: NOBAI_COLORS.dangerBright,
      softBg: 'rgba(239, 68, 68, 0.16)',
      borderColor: 'rgba(239, 68, 68, 0.45)',
      textOnAccent: NOBAI_COLORS.white,
      label: 'CANCELADO',
      icon: 'close-circle',
      durationMs: 14000,
      heroLabel: 'Valor da reserva',
    };
  }
  return {
    color: NOBAI_COLORS.sky,
    softBg: 'rgba(56, 189, 248, 0.16)',
    borderColor: 'rgba(56, 189, 248, 0.40)',
    textOnAccent: NOBAI_COLORS.obsidian,
    label: 'ALUGUEL',
    icon: 'notifications',
    durationMs: 16000,
    heroLabel: 'Valor estimado',
  };
}

function triggerHapticAlert(event: string, status: string) {
  if (Platform.OS === 'web') return;
  try {
    if (event === 'NEW_REQUEST' || status === 'CONFIRMED' || status === 'ACCEPTED') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else if (event === 'COUNTER' || status === 'NEGOTIATING') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    } else if (status === 'DISPUTED') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    }
  } catch {}
  if (event !== 'CANCELLED' && status !== 'CANCELLED') {
    try {
      Vibration.vibrate(event === 'NEW_REQUEST' ? [0, 220, 90, 220] : [0, 160]);
    } catch {}
  }
}

export function RentalAlertOverlay({ enabled, onOpenRental, getCurrentRouteName }: Props) {
  const [alert, setAlert] = useState<RentalAlertPayload | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [totalSeconds, setTotalSeconds] = useState<number>(25);

  const slideAnim = useRef(new Animated.Value(-220)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(1)).current;

  const seenRef = useRef({} as Record<string, number>);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimers = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (tickIntervalRef.current) {
      clearInterval(tickIntervalRef.current);
      tickIntervalRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimers();
    progressAnim.stopAnimation();
    slideAnim.stopAnimation();
    opacityAnim.stopAnimation();

    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: -230,
        duration: 190,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(opacityAnim, {
        toValue: 0,
        duration: 170,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        dragY.setValue(0);
        setAlert(null);
      }
    });
  }, [clearTimers, dragY, opacityAnim, progressAnim, slideAnim]);

  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => {
          if (g.dy < 0) {
            dragY.setValue(g.dy);
          } else {
            dragY.setValue(g.dy * 0.22);
          }
        },
        onPanResponderRelease: (_, g) => {
          if (g.dy < -44 || g.vy < -0.45) {
            dismissRef.current();
          } else {
            Animated.spring(dragY, {
              toValue: 0,
              friction: 7,
              tension: 80,
              useNativeDriver: USE_NATIVE_DRIVER,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, {
            toValue: 0,
            friction: 7,
            tension: 80,
            useNativeDriver: USE_NATIVE_DRIVER,
          }).start();
        },
      }),
    [dragY]
  );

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

      const accentCfg = getAccent(status, event);
      const durationSec = Math.max(5, Math.round(accentCfg.durationMs / 1000));

      const priceNum =
        toPositiveNumber(raw.finalPriceXof) ??
        toPositiveNumber(raw.amountXof) ??
        toPositiveNumber(raw.offerXof);

      const summary =
        raw.summary ||
        (raw.regionName
          ? `${raw.regionName}${raw.days ? ` • ${raw.days} dia(s)` : ''}${
              priceNum ? ` • ${formatXof(priceNum)}` : ''
            }`
          : 'Toque em "Ver pedido" para conferir e responder.');

      const title =
        raw.title ||
        (event === 'NEW_REQUEST'
          ? 'Novo pedido de aluguel'
          : event === 'COUNTER' || status === 'NEGOTIATING'
          ? 'Contraproposta recebida'
          : status === 'CONFIRMED' || status === 'ACCEPTED'
          ? 'Reserva confirmada!'
          : status === 'CANCELLED' || status === 'DECLINED'
          ? 'Aluguel cancelado'
          : 'Atualização de aluguel');

      clearTimers();
      setTotalSeconds(durationSec);
      setSecondsLeft(durationSec);
      setAlert({ ...raw, requestId, event, status, title, summary });

      triggerHapticAlert(event, status);

      slideAnim.stopAnimation();
      opacityAnim.stopAnimation();
      dragY.stopAnimation();
      progressAnim.stopAnimation();

      slideAnim.setValue(-220);
      opacityAnim.setValue(0);
      dragY.setValue(0);
      progressAnim.setValue(1);

      Animated.parallel([
        Animated.spring(slideAnim, {
          toValue: 0,
          useNativeDriver: USE_NATIVE_DRIVER,
          friction: 8,
          tension: 66,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 180,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]).start();

      Animated.timing(progressAnim, {
        toValue: 0,
        duration: accentCfg.durationMs,
        useNativeDriver: false,
      }).start();

      tickIntervalRef.current = setInterval(() => {
        setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
      }, 1000);

      hideTimerRef.current = setTimeout(() => {
        dismissRef.current();
      }, accentCfg.durationMs);
    },
    [clearTimers, dragY, getCurrentRouteName, opacityAnim, progressAnim, slideAnim]
  );

  useEffect(() => {
    if (!alert) {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1050,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1050,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [alert, pulseAnim]);

  useEffect(() => {
    if (!enabled) {
      clearTimers();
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
      clearTimers();
    };
  }, [enabled, showAlert, clearTimers]);

  if (!enabled || !alert) return null;

  const accent = getAccent(alert.status, alert.event);
  const priceNum =
    toPositiveNumber(alert.finalPriceXof) ??
    toPositiveNumber(alert.amountXof) ??
    toPositiveNumber(alert.offerXof);
  const bodyLabel = formatBodyStyle(alert.bodyStyle);
  const modeLabel =
    alert.requestMode === 'DIRECT'
      ? 'Direto'
      : alert.requestMode === 'OPEN'
      ? 'Aberto'
      : null;

  const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / totalSeconds)) : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);

  const pulseScale = pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.85] });
  const pulseOpacity = pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.65, 0] });
  const barWidth = progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  const hasDetailChips = Boolean(alert.regionName || alert.days || bodyLabel || modeLabel);

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <Animated.View
        style={{
          opacity: opacityAnim,
          transform: [{ translateY: slideAnim }],
        }}
      >
        <Animated.View
          {...panResponder.panHandlers}
          style={[
            styles.card,
            {
              borderColor: accent.borderColor,
              transform: [{ translateY: dragY }],
            },
          ]}
        >
          {/* Barra fina superior colorida */}
          <View style={[styles.topGlowStrip, { backgroundColor: accent.color }]} />

          {/* Linha superior: badge ao vivo + código + fechar */}
          <View style={styles.topRow}>
            <View style={[styles.badge, { backgroundColor: accent.color }]}>
              <View style={styles.liveDotWrap}>
                <Animated.View
                  style={[
                    styles.liveDotHalo,
                    {
                      backgroundColor: accent.textOnAccent,
                      transform: [{ scale: pulseScale }],
                      opacity: pulseOpacity,
                    },
                  ]}
                />
                <View style={[styles.liveDot, { backgroundColor: accent.textOnAccent }]} />
              </View>
              <Text style={[styles.badgeText, { color: accent.textOnAccent }]}>{accent.label}</Text>
            </View>

            {alert.code ? <Text style={styles.code}>{alert.code}</Text> : <View style={{ flex: 1 }} />}

            <TouchableOpacity
              onPress={dismiss}
              style={styles.closeBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Fechar alerta"
            >
              <Ionicons name="close" size={16} color={NOBAI_COLORS.textInverseMuted} />
            </TouchableOpacity>
          </View>

          {/* Cabeçalho principal com ícone pulsante + contador SVG */}
          <View style={styles.mainRow}>
            <View style={styles.iconWrap}>
              <Animated.View
                style={[
                  styles.iconHalo,
                  {
                    backgroundColor: accent.color,
                    transform: [{ scale: pulseScale }],
                    opacity: pulseOpacity,
                  },
                ]}
              />
              <View style={[styles.iconTile, { backgroundColor: accent.softBg, borderColor: accent.borderColor }]}>
                <Ionicons name={accent.icon} size={22} color={accent.color} />
              </View>
            </View>

            <View style={styles.titleCol}>
              <Text style={styles.title} numberOfLines={1}>
                {alert.title}
              </Text>
              <Text style={styles.summary} numberOfLines={2}>
                {alert.pickupAddress || alert.summary}
              </Text>
            </View>

            <View style={styles.ringWrap}>
              <Svg width={RING_SIZE} height={RING_SIZE}>
                <Circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  stroke="rgba(148, 163, 184, 0.22)"
                  strokeWidth={RING_STROKE}
                  fill="none"
                />
                <Circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  stroke={accent.color}
                  strokeWidth={RING_STROKE}
                  fill="none"
                  strokeDasharray={`${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
                />
              </Svg>
              <Text style={[styles.ringText, { color: accent.color }]}>{secondsLeft}s</Text>
            </View>
          </View>

          {/* Destaque financeiro (Hero XOF) */}
          {priceNum ? (
            <View style={[styles.heroBox, { backgroundColor: accent.softBg, borderColor: accent.borderColor }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroLabel}>{accent.heroLabel}</Text>
                <Text style={styles.heroValue} numberOfLines={1}>
                  {formatXof(priceNum)}
                </Text>
              </View>
              {alert.days ? (
                <View style={styles.daysBadge}>
                  <Ionicons name="calendar-outline" size={13} color={NOBAI_COLORS.textInverse} />
                  <Text style={styles.daysBadgeText}>
                    {alert.days} {alert.days === 1 ? 'dia' : 'dias'}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Chips de contexto */}
          {hasDetailChips ? (
            <View style={styles.chipsRow}>
              {alert.regionName ? (
                <View style={styles.chip}>
                  <Ionicons name="location-outline" size={12} color={NOBAI_COLORS.textInverseMuted} />
                  <Text style={styles.chipText} numberOfLines={1}>
                    {alert.regionName}
                  </Text>
                </View>
              ) : null}
              {!priceNum && alert.days ? (
                <View style={styles.chip}>
                  <Ionicons name="calendar-outline" size={12} color={NOBAI_COLORS.textInverseMuted} />
                  <Text style={styles.chipText}>
                    {alert.days} {alert.days === 1 ? 'dia' : 'dias'}
                  </Text>
                </View>
              ) : null}
              {bodyLabel ? (
                <View style={styles.chip}>
                  <Ionicons name="car-outline" size={12} color={NOBAI_COLORS.textInverseMuted} />
                  <Text style={styles.chipText}>{bodyLabel}</Text>
                </View>
              ) : null}
              {modeLabel ? (
                <View style={[styles.chip, { borderColor: accent.borderColor }]}>
                  <Ionicons name="flash-outline" size={12} color={accent.color} />
                  <Text style={[styles.chipText, { color: accent.color }]}>{modeLabel}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Botões de ação */}
          <View style={styles.actions}>
            <TouchableOpacity style={styles.ghostBtn} onPress={dismiss} activeOpacity={0.78}>
              <Text style={styles.ghostBtnText}>Depois</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: accent.color }]}
              activeOpacity={0.85}
              onPress={() => {
                const targetId = alert.requestId;
                dismiss();
                onOpenRental(targetId);
              }}
            >
              <Text style={[styles.primaryBtnText, { color: accent.textOnAccent }]}>Ver pedido</Text>
              <Ionicons name="arrow-forward" size={16} color={accent.textOnAccent} />
            </TouchableOpacity>
          </View>

          {/* Indicador sutil de deslizar para cima */}
          <View style={styles.dragHintWrap}>
            <View style={styles.dragHandle} />
          </View>

          {/* Barra de tempo 60fps */}
          <View style={styles.progressTrack}>
            <Animated.View
              style={[
                styles.progressFill,
                { backgroundColor: accent.color, width: barWidth },
              ]}
            />
          </View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const cardShadow = Platform.select<ViewStyle>({
  ios: {
    shadowColor: '#020617',
    shadowOpacity: 0.42,
    shadowRadius: 26,
    shadowOffset: { width: 0, height: 14 },
  },
  android: { elevation: 22 },
  web: { boxShadow: '0 20px 44px rgba(2, 6, 23, 0.46)' } as ViewStyle,
  default: {},
}) as ViewStyle;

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
    backgroundColor: NOBAI_COLORS.ink,
    borderRadius: NOBAI_RADIUS.xl,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingTop: 14,
    paddingBottom: 10,
    overflow: 'hidden',
    ...cardShadow,
  },
  topGlowStrip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: NOBAI_RADIUS.pill,
  },
  liveDotWrap: {
    width: 8,
    height: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveDotHalo: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  code: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: NOBAI_COLORS.textInverseMuted,
    letterSpacing: 0.3,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  iconWrap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconHalo: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCol: {
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: NOBAI_COLORS.white,
    letterSpacing: -0.2,
    marginBottom: 2,
  },
  summary: {
    fontSize: 12.5,
    color: '#CBD5E1',
    lineHeight: 17,
  },
  ringWrap: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringText: {
    position: 'absolute',
    fontSize: 11,
    fontWeight: '900',
  },
  heroBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: NOBAI_RADIUS.md,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginBottom: 10,
    gap: 10,
  },
  heroLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#CBD5E1',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 1,
  },
  heroValue: {
    fontSize: 21,
    fontWeight: '900',
    color: NOBAI_COLORS.white,
    letterSpacing: -0.4,
  },
  daysBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: NOBAI_RADIUS.pill,
    backgroundColor: 'rgba(11, 18, 32, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  daysBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: NOBAI_COLORS.textInverse,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: NOBAI_RADIUS.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 8,
  },
  ghostBtn: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: NOBAI_RADIUS.md,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.20)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: NOBAI_RADIUS.md,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.1,
  },
  dragHintWrap: {
    alignItems: 'center',
    paddingTop: 2,
    paddingBottom: 2,
  },
  dragHandle: {
    width: 34,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(148, 163, 184, 0.34)',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  progressFill: {
    height: 3,
  },
});