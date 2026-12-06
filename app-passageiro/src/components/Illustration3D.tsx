import React from 'react';
import { View, Image, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export type Illustration3DType =
  | 'car'
  | 'moto'
  | 'motocarro'
  | 'parcel'
  | 'calendar'
  | 'guest'
  | 'shield'
  | 'wallet'
  | 'chart'
  | 'food'
  | 'grocery'
  | 'pharmacy'
  | 'electronics'
  | 'cosmetics'
  | 'fashion'
  | 'store';

interface Props {
  type: Illustration3DType;
  size?: number;
}

export function Illustration3D({ type, size = 56 }: Props) {
  if (type === 'car' || type === 'moto' || type === 'motocarro') {
    const source =
      type === 'car'
        ? require('../../assets/images/vehicles/car_yellow.png')
        : type === 'moto'
        ? require('../../assets/images/vehicles/moto.png')
        : require('../../assets/images/vehicles/motocarro.png');

    return (
      <View style={[styles.vehicleWrap, { width: size + 16, height: size }]}>
        <View style={[styles.groundShadow, { width: size * 0.85 }]} />
        <Image
          source={source}
          style={{ width: size + 12, height: size - 4, resizeMode: 'contain' }}
        />
      </View>
    );
  }

  const palette: Record<
    Exclude<Illustration3DType, 'car' | 'moto' | 'motocarro'>,
    { top: string; front: string; side: string; accent: string; icon: keyof typeof Ionicons.glyphMap }
  > = {
    parcel: { top: '#FBBF24', front: '#D97706', side: '#92400E', accent: '#FEF3C7', icon: 'cube' },
    calendar: { top: '#F87171', front: '#1E293B', side: '#0F172A', accent: '#FFFFFF', icon: 'calendar' },
    guest: { top: '#38BDF8', front: '#0284C7', side: '#075985', accent: '#E0F2FE', icon: 'person-add' },
    shield: { top: '#34D399', front: '#059669', side: '#065F46', accent: '#ECFDF5', icon: 'shield-checkmark' },
    wallet: { top: '#FACC15', front: '#EAB308', side: '#A16207', accent: '#0F172A', icon: 'wallet' },
    chart: { top: '#4ADE80', front: '#16A34A', side: '#14532D', accent: '#FFFFFF', icon: 'trending-up' },
    food: { top: '#FB923C', front: '#EA580C', side: '#9A3412', accent: '#FFF7ED', icon: 'restaurant' },
    grocery: { top: '#4ADE80', front: '#16A34A', side: '#14532D', accent: '#F0FDF4', icon: 'basket' },
    pharmacy: { top: '#38BDF8', front: '#0284C7', side: '#075985', accent: '#F0F9FF', icon: 'medkit' },
    electronics: { top: '#A78BFA', front: '#7C3AED', side: '#4C1D95', accent: '#F5F3FF', icon: 'phone-portrait' },
    cosmetics: { top: '#F472B6', front: '#DB2777', side: '#831843', accent: '#FDF2F8', icon: 'sparkles' },
    fashion: { top: '#FBBF24', front: '#D97706', side: '#92400E', accent: '#FFFBEB', icon: 'shirt' },
    store: { top: '#FACC15', front: '#CA8A04', side: '#854D0E', accent: '#0F172A', icon: 'storefront' },
  };

  const cfg = palette[type];
  const boxSize = Math.round(size * 0.82);

  return (
    <View style={[styles.isoWrap, { width: size + 12, height: size }]}>
      <View style={[styles.groundShadow, { width: boxSize * 0.88 }]} />
      <View
        style={[
          styles.isoCube,
          {
            width: boxSize,
            height: boxSize,
            borderRadius: Math.round(boxSize * 0.3),
            backgroundColor: cfg.front,
            borderTopColor: cfg.top,
            borderBottomColor: cfg.side,
            borderRightColor: cfg.side,
            shadowColor: cfg.front,
          },
        ]}
      >
        <View style={styles.specularGloss} />
        <Ionicons name={cfg.icon} size={Math.round(boxSize * 0.52)} color={cfg.accent} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  vehicleWrap: { alignItems: 'center', justifyContent: 'center', position: 'relative' },
  isoWrap: { alignItems: 'center', justifyContent: 'center', position: 'relative' },
  groundShadow: { position: 'absolute', bottom: 2, height: 8, borderRadius: 99, backgroundColor: 'rgba(0, 0, 0, 0.36)' },
  isoCube: {
    alignItems: 'center', justifyContent: 'center',
    borderTopWidth: 2.5, borderBottomWidth: 4, borderRightWidth: 3,
    shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 8, elevation: 7, overflow: 'hidden',
  },
  specularGloss: {
    position: 'absolute', top: -6, left: -6, width: '75%', height: '45%',
    borderRadius: 99, backgroundColor: 'rgba(255, 255, 255, 0.22)', transform: [{ rotate: '-18deg' }],
  },
});
