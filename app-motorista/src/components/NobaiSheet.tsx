import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { NOBAI_COLORS } from '../theme/nobaiTheme';

export interface NobaiSheetProps {
  visible?: boolean;
  /** Frações de altura da tela (ex.: [0.42, 0.72, 0.90]). Ordenado automaticamente. */
  snapPoints?: number[];
  initialSnap?: number;
  snapIndex?: number;
  onSnapChange?: (index: number) => void;
  dismissible?: boolean;
  onDismiss?: () => void;
  backdrop?: boolean;
  title?: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  header?: React.ReactNode;
  /** Rodapé sempre fixo acima da área segura inferior (botão CTA nunca some!). */
  footer?: React.ReactNode;
  scrollable?: boolean;
  dark?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

const DEFAULT_SNAPS = [0.42, 0.74, 0.9];

export function NobaiSheet({
  visible = true,
  snapPoints = DEFAULT_SNAPS,
  initialSnap = 0,
  snapIndex,
  onSnapChange,
  dismissible = false,
  onDismiss,
  backdrop = false,
  title,
  subtitle,
  headerRight,
  header,
  footer,
  scrollable = true,
  dark = false,
  contentContainerStyle,
  style,
  children,
}: NobaiSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Limite fisico real para nunca passar por cima da barra de status
  const maxSafeHeight = Math.max(260, windowHeight - insets.top - 10 - keyboardHeight);

  const normalizedFractions = useMemo(() => {
    const cleaned = Array.from(
      new Set(
        (snapPoints.length > 0 ? snapPoints : DEFAULT_SNAPS)
          .map((n) => Math.min(Math.max(Number(n) || 0.45, 0.16), 0.94))
          .sort((a, b) => a - b)
      )
    );
    return cleaned.length > 0 ? cleaned : DEFAULT_SNAPS;
  }, [snapPoints]);

  const snapHeights = useMemo(
    () => normalizedFractions.map((f) => Math.min(Math.round(windowHeight * f), maxSafeHeight)),
    [normalizedFractions, windowHeight, maxSafeHeight]
  );

  const clampedInitial = Math.min(Math.max(initialSnap, 0), snapHeights.length - 1);
  const currentIdxRef = useRef<number>(clampedInitial);
  const currentHeightRef = useRef<number>(visible ? snapHeights[clampedInitial] : 0);
  const startHeightRef = useRef<number>(currentHeightRef.current);
  const heightAnim = useRef(new Animated.Value(visible ? snapHeights[clampedInitial] : 0)).current;

  const snapHeightsRef = useRef<number[]>(snapHeights);
  snapHeightsRef.current = snapHeights;
  const dismissibleRef = useRef<boolean>(dismissible);
  dismissibleRef.current = dismissible;
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const onSnapChangeRef = useRef(onSnapChange);
  onSnapChangeRef.current = onSnapChange;

  const triggerHaptic = useCallback(() => {
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync().catch(() => {});
    }
  }, []);

  const animateToHeight = useCallback(
    (target: number, done?: () => void) => {
      currentHeightRef.current = target;
      Animated.spring(heightAnim, {
        toValue: target,
        tension: 68,
        friction: 12,
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished && done) done();
      });
    },
    [heightAnim]
  );

  const snapToIndex = useCallback(
    (idx: number, emit = true) => {
      const heights = snapHeightsRef.current;
      const safeIdx = Math.min(Math.max(idx, 0), heights.length - 1);
      const changed = currentIdxRef.current !== safeIdx;
      currentIdxRef.current = safeIdx;
      animateToHeight(heights[safeIdx]);
      if (emit && changed) {
        triggerHaptic();
        onSnapChangeRef.current?.(safeIdx);
      }
    },
    [animateToHeight, triggerHaptic]
  );

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, (e) => {
      setKeyboardHeight(e?.endCoordinates?.height || 0);
    });
    const s2 = Keyboard.addListener(hideEvt, () => {
      setKeyboardHeight(0);
    });
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  useEffect(() => {
    if (!visible) {
      animateToHeight(0);
      return;
    }
    const targetIdx =
      typeof snapIndex === 'number'
        ? Math.min(Math.max(snapIndex, 0), snapHeights.length - 1)
        : Math.min(Math.max(currentIdxRef.current, 0), snapHeights.length - 1);
    currentIdxRef.current = targetIdx;
    animateToHeight(snapHeights[targetIdx]);
  }, [visible, snapIndex, snapHeights, animateToHeight]);

  // PanResponder exclusivo do topo (handle + header): nunca briga com o scroll!
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dy) > 6 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.15,
      onPanResponderGrant: () => {
        heightAnim.stopAnimation((val) => {
          currentHeightRef.current = val;
          startHeightRef.current = val;
        });
      },
      onPanResponderMove: (_, gs) => {
        const heights = snapHeightsRef.current;
        const maxH = heights[heights.length - 1];
        const minH = dismissibleRef.current ? 0 : heights[0];
        const rawNext = startHeightRef.current - gs.dy;
        let clamped = rawNext;
        if (rawNext > maxH) {
          // Resistencia elastica acima do teto
          clamped = maxH + (rawNext - maxH) * 0.16;
        } else if (rawNext < minH) {
          clamped = dismissibleRef.current
            ? Math.max(0, rawNext)
            : minH - (minH - rawNext) * 0.16;
        }
        currentHeightRef.current = clamped;
        heightAnim.setValue(clamped);
      },
      onPanResponderRelease: (_, gs) => {
        const heights = snapHeightsRef.current;
        const curH = currentHeightRef.current;
        const vy = gs.vy;

        // Flick rapido para baixo: desce um nivel ou fecha se dismissible
        if (vy > 0.65) {
          if (currentIdxRef.current > 0) {
            snapToIndex(currentIdxRef.current - 1);
          } else if (dismissibleRef.current) {
            triggerHaptic();
            animateToHeight(0, () => onDismissRef.current?.());
          } else {
            snapToIndex(0, false);
          }
          return;
        }

        // Flick rapido para cima: sobe um nivel
        if (vy < -0.65) {
          if (currentIdxRef.current < heights.length - 1) {
            snapToIndex(currentIdxRef.current + 1);
          } else {
            snapToIndex(heights.length - 1, false);
          }
          return;
        }

        // Caso contrario, encaixa no ponto mais proximo
        if (dismissibleRef.current && curH < heights[0] * 0.56) {
          triggerHaptic();
          animateToHeight(0, () => onDismissRef.current?.());
          return;
        }

        let bestIdx = 0;
        let bestDist = Math.abs(heights[0] - curH);
        for (let i = 1; i < heights.length; i++) {
          const d = Math.abs(heights[i] - curH);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        snapToIndex(bestIdx);
      },
      onPanResponderTerminate: () => {
        snapToIndex(currentIdxRef.current, false);
      },
    })
  ).current;

  const handleToggleCycle = () => {
    const heights = snapHeightsRef.current;
    if (heights.length <= 1) return;
    const nextIdx =
      currentIdxRef.current < heights.length - 1 ? currentIdxRef.current + 1 : 0;
    snapToIndex(nextIdx);
  };

  const backdropInputRange = useMemo(() => {
    const first = Math.max(1, snapHeights[0] || 200);
    const last = Math.max(first + 1, snapHeights[snapHeights.length - 1] || first + 1);
    return snapHeights.length > 1 ? [0, first, last] : [0, first];
  }, [snapHeights]);

  const backdropOutputRange = useMemo(
    () => (snapHeights.length > 1 ? [0, 0.36, 0.58] : [0, 0.52]),
    [snapHeights]
  );

  const backdropOpacity = heightAnim.interpolate({
    inputRange: backdropInputRange,
    outputRange: backdropOutputRange,
    extrapolate: 'clamp',
  });

  const bgColor = dark ? NOBAI_COLORS.obsidianCard : NOBAI_COLORS.canvas;
  const topBorder = dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(11, 18, 32, 0.07)';
  const handleBg = dark ? 'rgba(148, 163, 184, 0.42)' : 'rgba(100, 116, 139, 0.34)';
  const footerBorder = dark ? 'rgba(148, 163, 184, 0.16)' : '#E2E8F0';
  const bottomPad = keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 12);

  if (!visible && !backdrop) {
    return null;
  }

  const sheetElement = (
    <Animated.View
      style={[
        styles.sheetShadowWrap,
        {
          bottom: keyboardHeight,
          height: heightAnim,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.sheetCard,
          {
            backgroundColor: bgColor,
            borderTopColor: topBorder,
          },
        ]}
      >
        {/* ZONA 1: HANDLE + HEADER ARRASTAVEL */}
        <View style={styles.dragHeader} {...panResponder.panHandlers}>
          <Pressable
            onPress={handleToggleCycle}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Expandir ou recolher painel"
            style={styles.handleHitArea}
          >
            <View style={[styles.handleBar, { backgroundColor: handleBg }]} />
          </Pressable>

          {(title || subtitle || headerRight) && (
            <View style={styles.headerRow}>
              <View style={styles.headerTitles}>
                {title ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.title,
                      { color: dark ? NOBAI_COLORS.textInverse : NOBAI_COLORS.ink },
                    ]}
                  >
                    {title}
                  </Text>
                ) : null}
                {subtitle ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.subtitle,
                      { color: dark ? NOBAI_COLORS.textInverseMuted : NOBAI_COLORS.textMuted },
                    ]}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              {headerRight ? <View style={styles.headerRight}>{headerRight}</View> : null}
            </View>
          )}
          {header}
        </View>

        {/* ZONA 2: CORPO ROLAVEL (NUNCA TRAVA!) */}
        {scrollable ? (
          <ScrollView
            style={styles.scrollBody}
            showsVerticalScrollIndicator={false}
            bounces
            overScrollMode="always"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={16}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: footer ? 14 : bottomPad + 12 },
              contentContainerStyle,
            ]}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.fixedBody, contentContainerStyle]}>{children}</View>
        )}

        {/* ZONA 3: RODAPE CTA FIXO */}
        {footer ? (
          <View
            style={[
              styles.stickyFooter,
              {
                backgroundColor: bgColor,
                borderTopColor: footerBorder,
                paddingBottom: bottomPad,
              },
            ]}
          >
            {footer}
          </View>
        ) : null}
      </View>
    </Animated.View>
  );

  if (!backdrop) {
    return sheetElement;
  }

  return (
    <View
      pointerEvents={visible ? 'box-none' : 'none'}
      style={StyleSheet.absoluteFill}
    >
      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[styles.backdrop, { opacity: backdropOpacity }]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (dismissible) {
              triggerHaptic();
              animateToHeight(0, () => onDismissRef.current?.());
            }
          }}
        />
      </Animated.View>
      {sheetElement}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#020617',
  },
  sheetShadowWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    ...Platform.select<ViewStyle>({
      ios: {
        shadowColor: '#020617',
        shadowOffset: { width: 0, height: -10 },
        shadowOpacity: 0.22,
        shadowRadius: 24,
      },
      android: { elevation: 22 },
      web: { boxShadow: '0 -12px 36px rgba(2, 6, 23, 0.22)' } as ViewStyle,
      default: {},
    }),
  },
  sheetCard: {
    flex: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  dragHeader: {
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 10,
  },
  handleHitArea: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  handleBar: {
    width: 44,
    height: 5,
    borderRadius: 99,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 4,
  },
  headerTitles: {
    flex: 1,
  },
  headerRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 2,
  },
  scrollBody: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 4,
  },
  fixedBody: {
    flex: 1,
    paddingHorizontal: 18,
  },
  stickyFooter: {
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: 1,
    ...Platform.select<ViewStyle>({
      ios: {
        shadowColor: '#0B1220',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.06,
        shadowRadius: 10,
      },
      android: { elevation: 8 },
      default: {},
    }),
  },
});