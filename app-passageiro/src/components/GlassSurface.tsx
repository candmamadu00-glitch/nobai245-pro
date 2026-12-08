import React from 'react';
import { View, StyleSheet, Platform, ViewStyle, StyleProp } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

interface GlassCardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  accent?: 'none' | 'gold' | 'emerald' | 'sky';
  noPadding?: boolean;
}

const ACCENT_BORDERS: Record<string, string> = {
  none: 'rgba(255, 255, 255, 0.16)',
  gold: 'rgba(250, 204, 21, 0.38)',
  emerald: 'rgba(52, 211, 153, 0.38)',
  sky: 'rgba(56, 189, 248, 0.35)',
};

export function GlassCard({
  children,
  style,
  intensity = 28,
  accent = 'none',
  noPadding = false,
}: GlassCardProps) {
  const borderColor = ACCENT_BORDERS[accent] || ACCENT_BORDERS.none;

  if (Platform.OS === 'web') {
    return (
      <View
        style={[
          styles.webGlassBase,
          { borderColor },
          !noPadding && styles.defaultPadding,
          style,
        ]}
      >
        {children}
      </View>
    );
  }

  return (
    <View style={[styles.nativeGlassOuter, { borderColor }, style]}>
      <BlurView intensity={intensity} tint="dark" style={StyleSheet.absoluteFill} />
      <LinearGradient
        colors={['rgba(255, 255, 255, 0.12)', 'rgba(15, 23, 42, 0.35)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={!noPadding ? styles.defaultPadding : undefined}>{children}</View>
    </View>
  );
}

export function GlassBackdrop({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.backdropRoot}>
      <LinearGradient
        colors={['#050914', '#0B1326', '#07101E']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Orbes luminosos sutis para refração real através dos cartões de vidro */}
      <View style={styles.orbGold} pointerEvents="none" />
      <View style={styles.orbEmerald} pointerEvents="none" />
      <View style={styles.orbSky} pointerEvents="none" />
      {children}
    </View>
  );
}

export const webGlassCss: any =
  Platform.OS === 'web'
    ? {
        backdropFilter: 'blur(22px) saturate(165%)',
        WebkitBackdropFilter: 'blur(22px) saturate(165%)',
      }
    : {};

const styles = StyleSheet.create({
  backdropRoot: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    position: 'relative',
  },
  orbGold: {
    position: 'absolute',
    top: -60,
    left: -50,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(250, 204, 21, 0.11)',
  },
  orbEmerald: {
    position: 'absolute',
    top: '32%',
    right: -70,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(16, 185, 129, 0.11)',
  },
  orbSky: {
    position: 'absolute',
    bottom: -60,
    left: '15%',
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(56, 189, 248, 0.09)',
  },
  webGlassBase: {
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(22px) saturate(165%)',
          WebkitBackdropFilter: 'blur(22px) saturate(165%)',
          boxShadow: '0 10px 32px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
        } as any)
      : {}),
  },
  nativeGlassOuter: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.90)',
  },
  defaultPadding: {
    padding: 15,
  },
});


export function LightGlassCard({
  children,
  style,
  accent = 'blue',
  noPadding = false,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accent?: 'blue' | 'gold' | 'emerald' | 'none';
  noPadding?: boolean;
}) {
  const borderMap: Record<string, string> = {
    blue: 'rgba(15, 23, 42, 0.10)',
    gold: 'rgba(234, 179, 8, 0.45)',
    emerald: 'rgba(16, 185, 129, 0.32)',
    none: 'rgba(255, 255, 255, 0.92)',
  };

  return (
    <View
      style={[
        {
          backgroundColor: 'rgba(255, 255, 255, 0.88)',
          borderWidth: 1.2,
          borderColor: borderMap[accent] || borderMap.blue,
          borderRadius: 22,
          overflow: 'hidden',
          ...(Platform.OS === 'web'
            ? ({
                backdropFilter: 'blur(20px) saturate(160%)',
                WebkitBackdropFilter: 'blur(20px) saturate(160%)',
                boxShadow: '0 10px 28px rgba(0, 56, 168, 0.08), inset 0 1px 0 #FFFFFF',
              } as any)
            : {
                shadowColor: '#0F172A',
                shadowOpacity: 0.08,
                shadowRadius: 14,
                shadowOffset: { width: 0, height: 6 },
                elevation: 3,
              }),
        },
        !noPadding && { padding: 16 },
        style,
      ]}
    >
      {children}
    </View>
  );
}
