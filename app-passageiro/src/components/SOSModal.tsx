import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Alert,
  ActivityIndicator,
  Linking,
  Platform,
  Share
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { api } from '../services/api';
import { triggerSOS } from '../services/passengerSocket';

const CONTACTS_CACHE_KEY = '@nobai245:emergency_contacts_cache';

export interface ActiveRideSafetyInfo {
  driverName?: string;
  licensePlate?: string;
  carModel?: string;
  carColor?: string;
  originAddress?: string;
  destinationAddress?: string;
}

interface SOSModalProps {
  visible: boolean;
  onClose: () => void;
  currentRideId?: string;
  rideInfo?: ActiveRideSafetyInfo;
}

export function SOSModal({ visible, onClose, currentRideId, rideInfo }: SOSModalProps) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [contacts, setContacts] = useState<Array<{ id: string; name: string; phone: string }>>([]);

  useEffect(() => {
    if (!visible) return;
    AsyncStorage.getItem(CONTACTS_CACHE_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setContacts(parsed);
        }
      })
      .catch(() => {});

    api.get('/passengers/emergency-contacts')
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.contacts) ? res.data.contacts : [];
        setContacts(list);
        AsyncStorage.setItem(CONTACTS_CACHE_KEY, JSON.stringify(list)).catch(() => {});
      })
      .catch(() => {});
  }, [visible]);

  const getCurrentCoords = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;

    let location: Location.LocationObject | null = null;
    try {
      location = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
    } catch {}
    if (!location?.coords) {
      location = await Location.getLastKnownPositionAsync().catch(() => null);
    }
    if (!location?.coords) return null;
    return {
      lat: Number(location.coords.latitude),
      lng: Number(location.coords.longitude),
    };
  };

  const buildEmergencyTripMessage = (lat?: number | null, lng?: number | null) => {
    const mapsLink = lat && lng ? `https://www.google.com/maps?q=${lat},${lng}` : 'https://maps.google.com';
    const lines = [
      '🛡️ *ALERTA DE SEGURANÇA — NÔ BAI 245*',
      'Estou compartilhando minha viagem e localização em tempo real com você:',
    ];
    if (rideInfo?.driverName) lines.push(`• Motorista: ${rideInfo.driverName}`);
    if (rideInfo?.licensePlate) lines.push(`• Placa: ${rideInfo.licensePlate}`);
    const carDesc = [rideInfo?.carModel, rideInfo?.carColor].filter(Boolean).join(' • ');
    if (carDesc) lines.push(`• Veículo: ${carDesc}`);
    if (rideInfo?.originAddress) lines.push(`• Origem: ${rideInfo.originAddress}`);
    if (rideInfo?.destinationAddress) lines.push(`• Destino: ${rideInfo.destinationAddress}`);
    lines.push(`📍 Localização GPS ao vivo: ${mapsLink}`);
    return lines.join('\n');
  };

  const openContactAlertChannel = async (
    targetContact: { name: string; phone: string } | null,
    message: string
  ) => {
    const encoded = encodeURIComponent(message);
    if (targetContact?.phone) {
      const cleanDigits = targetContact.phone.replace(/\D/g, '');
      const waUrl = `https://wa.me/${cleanDigits}?text=${encoded}`;
      const canWa = await Linking.canOpenURL(waUrl).catch(() => false);
      if (canWa) {
        await Linking.openURL(waUrl);
        return;
      }
      const smsSep = Platform.OS === 'ios' ? '&' : '?';
      await Linking.openURL(`sms:${targetContact.phone}${smsSep}body=${encoded}`).catch(() =>
        Share.share({ message })
      );
      return;
    }
    await Share.share({ message });
  };

  const handleShareTripWithContacts = async () => {
    if (loading) return;
    setLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      const coords = await getCurrentCoords();
      const message = buildEmergencyTripMessage(coords?.lat, coords?.lng);
      const primary = contacts.length > 0 ? contacts[0] : null;
      await openContactAlertChannel(primary, message);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleCallEmergency = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    Linking.openURL('tel:112').catch(() => {
      Alert.alert(t('error_title', 'Erro'), t('cant_open_dialer', 'Não foi possível abrir o discador nativo.'));
    });
  };

  const handleSendLocationAlert = async () => {
    if (loading) return;

    setLoading(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

    try {
      const coords = await getCurrentCoords();
      const lat = Number(coords?.lat);
      const lng = Number(coords?.lng);

      if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) {
        throw new Error(t('invalid_coords_captured', 'Coordenadas inválidas capturadas pelo dispositivo.'));
      }

      try {
        triggerSOS({
          rideId: currentRideId ? String(currentRideId) : undefined,
          latitude: lat,
          longitude: lng,
        });
      } catch {}

      await api.post(
        '/passengers/sos',
        {
          rideId: currentRideId ? String(currentRideId) : null,
          latitude: lat,
          longitude: lng,
          timestamp: new Date().toISOString(),
        },
        { timeout: 5000 }
      );

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const message = buildEmergencyTripMessage(lat, lng);
      const primaryContact = contacts.length > 0 ? contacts[0] : null;

      Alert.alert(
        t('alert_triggered_title', 'Alerta SOS Disparado! 🛡️'),
        primaryContact
          ? `A Central Nô Bai 245 já recebeu sua localização. Deseja enviar também agora para ${primaryContact.name} (${primaryContact.phone})?`
          : t('alert_triggered_msg', 'Sua localização em tempo real e os dados da viagem foram enviados para a central de segurança Nô Bai 245.'),
        primaryContact
          ? [
              { text: t('close', 'Fechar'), style: 'cancel', onPress: onClose },
              {
                text: 'Enviar no WhatsApp',
                onPress: async () => {
                  onClose();
                  await openContactAlertChannel(primaryContact, message);
                },
              },
            ]
          : [{ text: 'OK', onPress: onClose }]
      );
    } catch (error: any) {
      console.error('SOS Error:', error);
      Alert.alert(
        t('alert_error_title', 'Erro no Alerta'),
        t('alert_network_error_msg', 'Não foi possível disparar o SOS via rede. Ligue imediatamente para o 112.')
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.content}>
          <View style={styles.iconBadge}>
            <Ionicons name="warning" size={36} color="#EF4444" />
          </View>

          <Text style={styles.title}>{t('sos_center_title', 'Central de Emergência SOS')}</Text>
          <Text style={styles.description}>
            {t('sos_center_desc', 'Acione a central de segurança ou envie os dados da corrida e GPS ao vivo para seus contatos de confiança.')}
          </Text>

          <TouchableOpacity
            style={[styles.button, styles.sosButton, loading && styles.buttonDisabled]}
            onPress={handleSendLocationAlert}
            disabled={loading}
            activeOpacity={0.8}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="shield-checkmark" size={22} color="#FFFFFF" />
                <Text style={styles.buttonTextBold}>{t('send_my_location_btn', 'Disparar Alerta SOS Central')}</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, styles.waButton, loading && styles.buttonDisabled]}
            onPress={handleShareTripWithContacts}
            disabled={loading}
            activeOpacity={0.8}
          >
            <Ionicons name="logo-whatsapp" size={22} color="#FFFFFF" />
            <Text style={styles.buttonTextBold}>
              {contacts.length > 0
                ? `Avisar ${contacts[0].name.split(' ')[0]} (WhatsApp)`
                : t('share_trip_contacts_btn', 'Compartilhar Viagem Ao Vivo')}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, styles.phoneButton]}
            onPress={handleCallEmergency}
            disabled={loading}
            activeOpacity={0.7}
          >
            <Ionicons name="call" size={22} color="#0F172A" />
            <Text style={styles.buttonTextDark}>{t('call_police_btn', 'Ligar para Polícia (112)')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={onClose}
            disabled={loading}
            hitSlop={{ top: 10, bottom: 10, left: 20, right: 20 }}
          >
            <Text style={styles.cancelText}>{t('cancel_alert_btn', 'Fechar')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20
  },
  content: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 26,
    alignItems: 'center',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.1, shadowRadius: 15 },
      android: { elevation: 10 },
    }),
  },
  iconBadge: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#FEF2F2',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16
  },
  title: {
    fontSize: 21,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8
  },
  description: {
    fontSize: 14,
    color: '#475569',
    textAlign: 'center',
    marginBottom: 22,
    lineHeight: 20
  },
  button: {
    width: '100%',
    height: 54,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 12
  },
  buttonDisabled: {
    opacity: 0.7
  },
  sosButton: {
    backgroundColor: '#EF4444'
  },
  waButton: {
    backgroundColor: '#16A34A'
  },
  phoneButton: {
    backgroundColor: '#F1F5F9'
  },
  buttonTextBold: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800'
  },
  buttonTextDark: {
    color: '#0F172A',
    fontSize: 15.5,
    fontWeight: '700'
  },
  cancelButton: {
    marginTop: 8,
    paddingVertical: 10
  },
  cancelText: {
    color: '#64748B',
    fontSize: 15,
    fontWeight: '600'
  },
});