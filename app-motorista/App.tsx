import React, { useEffect, useRef } from 'react';
import { View, ActivityIndicator, Platform, AppState, DeviceEventEmitter } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import Mapbox from '@rnmapbox/maps';

import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import { registerAndSendPushToken, setupNotificationListeners } from './src/services/notifications';
import { socket, connectDriverSocket } from './src/services/socket';
import { api } from './src/services/api';
import i18n from './src/services/i18n';

import { Login } from './src/screens/Login';
import { Register } from './src/screens/Register';
import { Home } from './src/screens/Home';
import { Profile } from './src/screens/Profile';
import { RideHistory } from './src/screens/RideHistory'; 
import { Earnings } from './src/screens/Earnings'; 
import { SupportHelp } from './src/screens/SupportHelp';
import { VehicleSettings } from './src/screens/VehicleSettings';
import { Wallet } from './src/screens/Wallet';
import { SafetyCenter } from './src/screens/SafetyCenter';
import { StoreDeliveries } from './src/screens/StoreDeliveries';
import { Notifications as NotificationsScreen } from './src/screens/Notifications';
import { RentalsDriver } from './src/screens/RentalsDriver';
import { RentalAlertOverlay } from './src/components/RentalAlertOverlay';
import { ForgotPassword } from './src/screens/ForgotPassword';
// 📍 IMPORTAÇÃO DA TELA DE MAPEAMENTO DE BAIRROS
import CollectorScreen from './src/screens/CollectorScreen';

import './src/services/locationTask';
import './src/services/i18n';

// 🛡️ BLINDAGEM: Manipulador de Notificações atualizado para evitar crash nativo Android
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

if (Platform.OS === 'android') {
  Notifications.setNotificationChannelAsync('new-ride-alarm', {
    name: 'Alarme de Nova Corrida',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 1000, 500, 1000],
    lightColor: '#059669',
    sound: 'default',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd: true,
    audioAttributes: {
      usage: Notifications.AndroidAudioUsage.ALARM,
      contentType: Notifications.AndroidAudioContentType.SONIFICATION,
    },
  });

  Notifications.setNotificationChannelAsync('chat-messages', {
    name: 'Mensagens do Chat',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });

  Notifications.setNotificationChannelAsync('ride-updates', {
    name: 'Atualizações e Aluguéis',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    sound: 'default',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

if (!__DEV__) {
  console.log = () => {};
  console.warn = () => {};
  console.info = () => {};
}

const Stack = createNativeStackNavigator();
export const navigationRef = createNavigationContainerRef<any>();

// 🛡️ BLINDAGEM: Sanitização do Token Mapbox via Variável de Ambiente
const MAPBOX_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
if (MAPBOX_TOKEN) {
  Mapbox.setAccessToken(MAPBOX_TOKEN);
} else {
  console.warn('⚠️ Mapbox token não configurado em EXPO_PUBLIC_MAPBOX_TOKEN');
}

function AppContent() {
  const { driver, loading } = useAuth();
  const handledNotifIdsRef = useRef<Set<string>>(new Set());


  useEffect(() => {
    if (!driver) return;
    const sendTestPing = () => {
      api.post('/drivers/test-ping', {
        platform: Platform.OS,
        appVersion: '1.0.0',
        locale: i18n.language || 'pt',
      }).catch(() => {});
    };
    sendTestPing();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sendTestPing();
    });
    return () => sub.remove();
  }, [driver]);

  useEffect(() => {
    if (!driver) return;

    registerAndSendPushToken().catch(() => {});

    const wakeDriverForRideOffer = async () => {
      try {
        await connectDriverSocket();
        if (socket.connected) {
          socket.emit('driver:request_state');
        }
        if (navigationRef.isReady()) {
          navigationRef.navigate('Home');
        }
      } catch {}
    };

    const openBroadcastScreen = (notificationId?: string | null) => {
      const targetParams = {
        notificationId: notificationId || undefined,
        openedAt: Date.now(),
      };
      if (navigationRef.isReady()) {
        navigationRef.navigate('Notifications', targetParams);
        return;
      }
      let attempts = 0;
      const timer = setInterval(() => {
        attempts += 1;
        if (navigationRef.isReady()) {
          clearInterval(timer);
          navigationRef.navigate('Notifications', targetParams);
        } else if (attempts >= 20) {
          clearInterval(timer);
        }
      }, 150);
    };

    const openRentalsScreen = (rentalId?: string | null) => {
      const targetParams = {
        focusRequestId: rentalId || undefined,
        openedAt: Date.now(),
      };
      if (navigationRef.isReady()) {
        navigationRef.navigate('RentalsDriver', targetParams);
        return;
      }
      let attempts = 0;
      const timer = setInterval(() => {
        attempts += 1;
        if (navigationRef.isReady()) {
          clearInterval(timer);
          navigationRef.navigate('RentalsDriver', targetParams);
        } else if (attempts >= 20) {
          clearInterval(timer);
        }
      }, 150);
    };

    const handleNotificationTap = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const reqId = response.notification?.request?.identifier || '';
      if (reqId && handledNotifIdsRef.current.has(reqId)) return;
      if (reqId) handledNotifIdsRef.current.add(reqId);

      const data: any = response.notification?.request?.content?.data || {};
      if (data?.type === 'NEW_RIDE_REQUEST') {
        wakeDriverForRideOffer();
      } else if (
        data?.type === 'RENTAL_NEW_REQUEST' ||
        data?.type === 'RENTAL_UPDATE' ||
        Boolean(data?.rentalId)
      ) {
        openRentalsScreen(data?.rentalId ? String(data.rentalId) : null);
      } else if (data?.type === 'CHAT_MESSAGE' && data?.rideId) {
        if (navigationRef.isReady()) {
          navigationRef.navigate('Home', { activeRideId: data.rideId, openChat: true });
        }
      } else if (
        data?.type === 'ADMIN_BROADCAST' ||
        data?.type === 'BROADCAST_MESSAGE' ||
        Boolean(data?.notificationId)
      ) {
        openBroadcastScreen(data?.notificationId ? String(data.notificationId) : null);
      }
    };

    const cleanupListeners = setupNotificationListeners(
      (notification) => {
        const data: any = notification.request.content.data || {};
        if (data?.type === 'NEW_RIDE_REQUEST') {
          wakeDriverForRideOffer();
        } else if (
          data?.type === 'RENTAL_NEW_REQUEST' ||
          data?.type === 'RENTAL_UPDATE' ||
          Boolean(data?.rentalId)
        ) {
          DeviceEventEmitter.emit('nobai:rental-push-incoming', {
            requestId: data?.rentalId ? String(data.rentalId) : undefined,
            code: data?.code,
            status: data?.status,
            event: data?.event || (data?.type === 'RENTAL_NEW_REQUEST' ? 'NEW_REQUEST' : 'UPDATED'),
            requestMode: data?.requestMode ? String(data.requestMode) : undefined,
            bodyStyle: data?.bodyStyle ? String(data.bodyStyle) : undefined,
            regionName: data?.regionName ? String(data.regionName) : undefined,
            pickupAddress: data?.pickupAddress ? String(data.pickupAddress) : undefined,
            days: data?.days !== undefined ? Number(data.days) : undefined,
            offerXof: data?.offerXof !== undefined ? Number(data.offerXof) : undefined,
            amountXof: data?.amountXof !== undefined ? Number(data.amountXof) : undefined,
            finalPriceXof: data?.finalPriceXof !== undefined ? Number(data.finalPriceXof) : undefined,
            title: notification.request.content.title || undefined,
            summary: notification.request.content.body || undefined,
          });
        } else if (
          data?.type === 'ADMIN_BROADCAST' ||
          data?.type === 'BROADCAST_MESSAGE' ||
          Boolean(data?.notificationId)
        ) {
          DeviceEventEmitter.emit('nobai:notifications-incoming');
        }
      },
      (response) => handleNotificationTap(response)
    );

    if (Platform.OS !== 'web' && typeof Notifications.getLastNotificationResponseAsync === 'function') {
      Notifications.getLastNotificationResponseAsync()
        .then((lastResponse) => {
          if (lastResponse) {
            handleNotificationTap(lastResponse);
            if (typeof Notifications.clearLastNotificationResponseAsync === 'function') {
              Notifications.clearLastNotificationResponseAsync().catch(() => {});
            }
          }
        })
        .catch(() => {});
    }

    return () => {
      cleanupListeners();
    };
  }, [driver]);

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0E243C' }}>
        <ActivityIndicator size="large" color="#059669" />
      </View>
    );
  }

  const navigateToRentals = (rentalId?: string) => {
    const params = { focusRequestId: rentalId || undefined, openedAt: Date.now() };
    if (navigationRef.isReady()) {
      navigationRef.navigate('RentalsDriver', params);
    }
  };

  return (
    <>
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {driver ? (
        <>
          <Stack.Screen name="Home" component={Home} />
          <Stack.Screen name="Profile" component={Profile} />
          <Stack.Screen name="RideHistory" component={RideHistory} />
          <Stack.Screen name="Earnings" component={Earnings} />
          <Stack.Screen name="SupportHelp" component={SupportHelp} />
          <Stack.Screen name="VehicleSettings" component={VehicleSettings} />
          <Stack.Screen name="Wallet" component={Wallet} />
          <Stack.Screen name="SafetyCenter" component={SafetyCenter} />
          <Stack.Screen name="StoreDeliveries" component={StoreDeliveries} />
          <Stack.Screen name="Notifications" component={NotificationsScreen} />
          <Stack.Screen name="RentalsDriver" component={RentalsDriver} />
          {/* 📍 ROTA PARA CADASTRO DE BAIRROS E PONTOS EM CAMPO */}
          <Stack.Screen name="Collector" component={CollectorScreen} />
        </>
      ) : (
        <>
          <Stack.Screen name="Login" component={Login} />
          <Stack.Screen name="Register" component={Register} />
          <Stack.Screen name="ForgotPassword" component={ForgotPassword} />
        </>
      )}
    </Stack.Navigator>
    {driver ? (
      <RentalAlertOverlay
        enabled={Boolean(driver)}
        onOpenRental={navigateToRentals}
        getCurrentRouteName={() => (navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined)}
      />
    ) : null}
    </>
  );
}

export default function App() {
  return (
    <NavigationContainer ref={navigationRef}>
      <StatusBar style="light" />
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </NavigationContainer>
  );
}