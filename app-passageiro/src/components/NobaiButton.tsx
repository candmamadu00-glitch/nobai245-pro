import React, { useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { NOBAI_COLORS, NOBAI_RADIUS } from '../theme/nobaiTheme';

export type NobaiButtonVariant = 'primary' | 'obsidian' | 'secondary' | 'danger' | 'ghost';
export type NobaiButtonSize = 'sm' | 'md' | 'lg';

export interface NobaiButtonProps {
  title: string;
  subtitle?: string;
  onPress?: () => void;
  variant?: NobaiButtonVariant;
  size?: NobaiButtonSize;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
}

const SIZE_MAP: Record<NobaiButtonSize, { height: number; px: number; font: number; radius: number }> = {
  sm: { height: 40, px: 14, font: 13, radius: NOBAI_RADIUS.md },
  md: { height: 50, px: 18, font: 14.5, radius: NOBAI_RADIUS.lg },
  lg: { height: 56, px: 22, font: 15.5, radius: NOBAI_RADIUS.lg + 2 },
};

const GRADIENT_MAP: Record<'primary' | 'obsidian' | 'danger', readonly [string, string, ...string[]]> = {
  primary: ['#12CE9B', '#00A87E', '#008A67'],
  obsidian: ['#1E2F4D', '#0F172A', '#070C17'],
  danger: ['#F04438', '#DC2626', '#B42318'],
};

function getShadowStyle(variant: NobaiButtonVariant, disabled: boolean): ViewStyle {
  if (disabled || variant === 'ghost') return {};
  if (variant === 'primary') {
    return Platform.select<ViewStyle>({
      ios: {
        shadowColor: '#00A87E',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.38,
        shadowRadius: 18,
      },
      android: { elevation: 9 },
      web: { boxShadow: '0 12px 26px rgba(0, 168, 126, 0.38), 0 3px 8px rgba(0, 100, 74, 0.22)' } as ViewStyle,
      default: {},
    }) as ViewStyle;
  }
  if (variant === 'obsidian') {
    return Platform.select<ViewStyle>({
      ios: {
        shadowColor: '#020617',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.34,
        shadowRadius: 20,
      },
      android: { elevation: 10 },
      web: { boxShadow: '0 12px 28px rgba(2, 6, 23, 0.34), 0 3px 8px rgba(2, 6, 23, 0.18)' } as ViewStyle,
      default: {},
    }) as ViewStyle;
  }
  if (variant === 'danger') {
    return Platform.select<ViewStyle>({
      ios: {
        shadowColor: '#DC2626',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.32,
        shadowRadius: 16,
      },
      android: { elevation: 8 },
      web: { boxShadow: '0 10px 22px rgba(220, 38, 38, 0.30)' } as ViewStyle,
      default: {},
    }) as ViewStyle;
  }
  return Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#0B1220',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.09,
      shadowRadius: 14,
    },
    android: { elevation: 4 },
    web: { boxShadow: '0 6px 18px rgba(11, 18, 32, 0.09), 0 1px 3px rgba(11, 18, 32, 0.05)' } as ViewStyle,
    default: {},
  }) as ViewStyle;
}

export function NobaiButton({
  title,
  subtitle,
  onPress,
  variant = 'primary',
  size = 'md',
  leftIcon,
  rightIcon,
  loading = false,
  disabled = false,
  fullWidth = true,
  haptic = true,
  style,
  textStyle,
  accessibilityLabel,
}: NobaiButtonProps) {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const shiftAnim = useRef(new Animated.Value(0)).current;
  const isDisabled = disabled || loading;
  const dim = SIZE_MAP[size];
  const useNative = Platform.OS !== 'web';

  const textColor =
    variant === 'primary'
      ? '#05221B'
      : variant === 'secondary' || variant === 'ghost'
      ? NOBAI_COLORS.ink
      : '#FFFFFF';

  const subColor =
    variant === 'primary'
      ? 'rgba(5, 34, 27, 0.78)'
      : variant === 'secondary' || variant === 'ghost'
      ? NOBAI_COLORS.textMuted
      : 'rgba(248, 250, 252, 0.78)';

  const handlePressIn = () => {
    if (isDisabled) return;
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 0.968, speed: 52, bounciness: 3, useNativeDriver: useNative }),
      Animated.spring(shiftAnim, { toValue: 1.5, speed: 52, bounciness: 2, useNativeDriver: useNative }),
    ]).start();
  };

  const handlePressOut = () => {
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 1, speed: 34, bounciness: 6, useNativeDriver: useNative }),
      Animated.spring(shiftAnim, { toValue: 0, speed: 34, bounciness: 6, useNativeDriver: useNative }),
    ]).start();
  };

  const handlePress = () => {
    if (isDisabled || !onPress) return;
    if (haptic && Platform.OS !== 'web') {
      Haptics.impactAsync(
        variant === 'primary' || variant === 'danger'
          ? Haptics.ImpactFeedbackStyle.Medium
          : Haptics.ImpactFeedbackStyle.Light
      ).catch(() => {});
    }
    onPress();
  };

  const innerContent = (
    <View style={[styles.row, { paddingHorizontal: dim.px }]}>
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <>
          {leftIcon ? <View style={styles.iconSlot}>{leftIcon}</View> : null}
          <View style={styles.labelWrap}>
            <Text
              numberOfLines={1}
              style={[
                styles.title,
                { fontSize: dim.font, color: textColor },
                textStyle,
              ]}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text numberOfLines={1} style={[styles.subtitle, { color: subColor }]}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {rightIcon ? <View style={styles.iconSlot}>{rightIcon}</View> : null}
        </>
      )}
    </View>
  );

  const isGradient = variant === 'primary' || variant === 'obsidian' || variant === 'danger';

  return (
    <Animated.View
      style={[
        fullWidth ? styles.fullWidth : styles.autoWidth,
        {
          borderRadius: dim.radius,
          transform: [{ scale: scaleAnim }, { translateY: shiftAnim }],
        },
        getShadowStyle(variant, isDisabled),
        style,
      ]}
    >
      <Pressable
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || title}
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        style={[
          styles.pressableBase,
          {
            minHeight: dim.height,
            borderRadius: dim.radius,
            opacity: disabled ? 0.52 : 1,
          },
          variant === 'secondary' && styles.secondarySurface,
          variant === 'ghost' && styles.ghostSurface,
        ]}
      >
        {isGradient ? (
          <LinearGradient
            colors={GRADIENT_MAP[variant]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.9, y: 1 }}
            style={[
              styles.gradientFill,
              { minHeight: dim.height, borderRadius: dim.radius },
              variant === 'primary' && styles.primaryBevel,
              variant === 'obsidian' && styles.obsidianBevel,
              variant === 'danger' && styles.dangerBevel,
            ]}
          >
            {/* Fio de luz superior para efeito fisico premium */}
            <View
              pointerEvents="none"
              style={[
                styles.specularTop,
                {
                  backgroundColor:
                    variant === 'primary'
                      ? 'rgba(255,255,255,0.42)'
                      : 'rgba(255,255,255,0.22)',
                },
              ]}
            />
            {innerContent}
          </LinearGradient>
        ) : (
          <View style={[styles.solidFill, { minHeight: dim.height, borderRadius: dim.radius }]}>
            {variant === 'secondary' && (
              <View
                pointerEvents="none"
                style={[styles.specularTop, { backgroundColor: 'rgba(255,255,255,0.9)' }]}
              />
            )}
            {innerContent}
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fullWidth: { width: '100%' },
  autoWidth: { alignSelf: 'flex-start' },
  pressableBase: {
    overflow: 'hidden',
  },
  gradientFill: {
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  solidFill: {
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  primaryBevel: {
    borderWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.36)',
    borderLeftColor: 'rgba(255, 255, 255, 0.16)',
    borderRightColor: 'rgba(0, 120, 88, 0.25)',
    borderBottomColor: 'rgba(0, 92, 68, 0.42)',
  },
  obsidianBevel: {
    borderWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.28)',
    borderLeftColor: 'rgba(148, 163, 184, 0.12)',
    borderRightColor: 'rgba(2, 6, 23, 0.5)',
    borderBottomColor: 'rgba(2, 6, 23, 0.72)',
  },
  dangerBevel: {
    borderWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.28)',
    borderLeftColor: 'rgba(255, 255, 255, 0.1)',
    borderRightColor: 'rgba(153, 27, 27, 0.3)',
    borderBottomColor: 'rgba(127, 29, 29, 0.5)',
  },
  secondarySurface: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderTopColor: '#FFFFFF',
    borderLeftColor: '#E8EDF3',
    borderRightColor: '#E2E8F0',
    borderBottomColor: '#CBD5E1',
  },
  ghostSurface: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(11, 18, 32, 0.1)',
  },
  specularTop: {
    position: 'absolute',
    top: 1,
    left: 18,
    right: 18,
    height: 1.2,
    borderRadius: 99,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  labelWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
  },
  iconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontWeight: '800',
    letterSpacing: -0.15,
  },
  subtitle: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 1,
  },
});