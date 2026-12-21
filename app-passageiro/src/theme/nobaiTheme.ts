import { Platform, type ViewStyle } from 'react-native';

export const NOBAI_COLORS = {
  // Identidade principal (Obsidiana + Esmeralda)
  ink: '#0B1220',
  inkSoft: '#1E293B',
  obsidian: '#070C17',
  obsidianCard: '#0F172A',
  obsidianElevated: '#162238',
  obsidianBorder: 'rgba(148, 163, 184, 0.18)',
  obsidianGlass: 'rgba(11, 18, 32, 0.88)',

  accent: '#00A87E',
  accentBright: '#10B981',
  accentHover: '#008F6B',
  accentSoft: '#E6F7F2',
  accentGlow: 'rgba(0, 168, 126, 0.24)',

  // Acentos executivos secundários
  gold: '#F59E0B',
  goldSoft: '#FFFBEB',
  sky: '#38BDF8',
  skySoft: '#F0F9FF',
  violet: '#7C3AED',
  violetSoft: '#F5F3FF',

  // Superfícies claras (editorial limpa)
  canvas: '#FFFFFF',
  surface: '#F4F6F9',
  surfaceMuted: '#EEF2F6',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',

  // Texto
  textPrimary: '#0B1220',
  textSecondary: '#475569',
  textMuted: '#64748B',
  textInverse: '#F8FAFC',
  textInverseMuted: '#94A3B8',

  // Semânticos
  success: '#059669',
  successSoft: '#ECFDF5',
  warning: '#D97706',
  warningSoft: '#FFFBEB',
  danger: '#DC2626',
  dangerBright: '#EF4444',
  dangerSoft: '#FEF2F2',
  rose: '#F43F5E',

  overlay: 'rgba(11, 18, 32, 0.56)',
  white: '#FFFFFF',
} as const;

export const NOBAI_RADIUS = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 9999,
} as const;

export const NOBAI_SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const NOBAI_SHADOW: {
  card: ViewStyle;
  floating: ViewStyle;
  glowEmerald: ViewStyle;
} = {
  card: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#0B1220',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.07,
      shadowRadius: 14,
    },
    android: { elevation: 3 },
    web: { boxShadow: '0 6px 20px rgba(11, 18, 32, 0.07)' } as ViewStyle,
    default: {},
  }) as ViewStyle,
  floating: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#020617',
      shadowOffset: { width: 0, height: 14 },
      shadowOpacity: 0.34,
      shadowRadius: 28,
    },
    android: { elevation: 14 },
    web: { boxShadow: '0 18px 42px rgba(2, 6, 23, 0.38)' } as ViewStyle,
    default: {},
  }) as ViewStyle,
  glowEmerald: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#00A87E',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.32,
      shadowRadius: 18,
    },
    android: { elevation: 8 },
    web: { boxShadow: '0 8px 24px rgba(0, 168, 126, 0.30)' } as ViewStyle,
    default: {},
  }) as ViewStyle,
};