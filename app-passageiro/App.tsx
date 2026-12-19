import React, { useEffect, useState, useCallback, useRef } from 'react';
import { View, ActivityIndicator, Text, StyleSheet, Platform, AppState, DeviceEventEmitter } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import * as Sentry from '@sentry/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import Mapbox from '@rnmapbox/maps';
import * as Notifications from 'expo-notifications';

import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import { RideProvider } from './src/contexts/RideContext';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { navigationRef } from './src/utils/navigationHelper';
import { registerAndSendPushToken, setupNotificationListeners } from './src/services/notifications';
import { api } from './src/services/api';
import i18n from './src/services/i18n';

// Telas
import { Home } from './src/screens/Home';
import { Login } from './src/screens/Login';
import { Register } from './src/screens/Register';
import { ForgotPassword } from './src/screens/ForgotPassword';

import { Profile } from './src/screens/Profile';
import { Wallet } from './src/screens/Wallet';
import { RideHistory } from './src/screens/RideHistory';
import { RideDetails } from './src/screens/RideDetails';
import { Rewards } from './src/screens/Rewards';
import { EmergencyContacts } from './src/screens/EmergencyContacts';
import { SafetyCenter } from './src/screens/SafetyCenter';
import { Onboarding } from './src/components/Onboarding';
import { HelpCenter } from './src/screens/HelpCenter';
import { MapScreen } from './src/screens/MapScreen';
import { MarketplaceHub } from './src/screens/MarketplaceHub';
import { Notifications as NotificationsScreen } from './src/screens/Notifications';
import { RentalsPassenger } from './src/screens/RentalsPassenger';
import { RentalAlertOverlay } from './src/components/RentalAlertOverlay';
import { MerchantPortal } from './src/screens/MerchantPortal';
import './src/services/i18n';

// Configuração do Mapbox
const mapboxToken = process.env.EXPO_PUBLIC_MAPBOX_TOKEN || '';
if (mapboxToken) {
  Mapbox.setAccessToken(mapboxToken);
}

// Configuração do Sentry
if (process.env.EXPO_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    debug: __DEV__,
    tracesSampleRate: 1.0,
  });
}

// Canal de Chat no Android
if (Platform.OS === 'android') {
  Notifications.setNotificationChannelAsync('chat-messages', {
    name: 'Mensagens do Chat',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
  });

  Notifications.setNotificationChannelAsync('ride-updates', {
    name: 'Atualizações e Aluguéis',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    sound: 'default',
  });
}

if (!__DEV__) {
  console.log = () => {};
  console.warn = () => {};
  console.info = () => {};
}

const Stack = createNativeStackNavigator();

const AppTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#F8FAFC',
  },
};

function Rotas() {
  const { user, loading } = useAuth();
  const handledNotifIdsRef = useRef<Set<string>>(new Set());
  const isMerchantSubdomain = typeof window !== 'undefined' && (window.location?.hostname === 'lojas.nobai245.com' || window.location?.pathname?.startsWith('/lojas'));
  const { t } = useTranslation();
  const [isOnboarded, setIsOnboarded] = useState<boolean | null>(null);


  useEffect(() => {
    if (!user) return;
    const sendTestPing = () => {
      api.post('/passengers/test-ping', {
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
  }, [user]);

  useEffect(() => {
    if (!user) return;

    registerAndSendPushToken().catch(() => {});

    const openBroadcastScreen = (notificationId?: string | null) => {
      const targetParams = {
        notificationId: notificationId || undefined,
        openedAt: Date.now(),
      };
      if (navigationRef.isReady()) {
        // @ts-ignore
        navigationRef.navigate('Notifications', targetParams);
        return;
      }
      let attempts = 0;
      const timer = setInterval(() => {
        attempts += 1;
        if (navigationRef.isReady()) {
          clearInterval(timer);
          // @ts-ignore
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
        // @ts-ignore
        navigationRef.navigate('RentalsPassenger', targetParams);
        return;
      }
      let attempts = 0;
      const timer = setInterval(() => {
        attempts += 1;
        if (navigationRef.isReady()) {
          clearInterval(timer);
          // @ts-ignore
          navigationRef.navigate('RentalsPassenger', targetParams);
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
      if (data?.rideId && data?.type === 'CHAT_MESSAGE') {
        if (navigationRef.isReady()) {
          // @ts-ignore
          navigationRef.navigate('Home', { activeRideId: data.rideId, openChat: true });
        }
      } else if (
        data?.type === 'RENTAL_UPDATE' ||
        data?.type === 'RENTAL_NEW_REQUEST' ||
        Boolean(data?.rentalId)
      ) {
        openRentalsScreen(data?.rentalId ? String(data.rentalId) : null);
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
        console.log('🔔 [PASSAGEIRO] Notificação recebida em 1º plano:', notification.request.content.title);
        const data: any = notification.request.content.data || {};
        if (
          data?.type === 'RENTAL_UPDATE' ||
          data?.type === 'RENTAL_NEW_REQUEST' ||
          Boolean(data?.rentalId)
        ) {
          DeviceEventEmitter.emit('nobai:rental-push-incoming', {
            requestId: data?.rentalId ? String(data.rentalId) : undefined,
            code: data?.code,
            status: data?.status,
            event: data?.event || 'UPDATED',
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
  }, [user]);

  useEffect(() => {
    if (user && process.env.EXPO_PUBLIC_SENTRY_DSN) {
      Sentry.setUser({ id: String(user.id), username: user.phone });
    } else if (process.env.EXPO_PUBLIC_SENTRY_DSN) {
      Sentry.setUser(null);
    }
  }, [user]);

  useEffect(() => {
    let isMounted = true;
    async function checkOnboarding() {
      try {
        const isMerchantHost = typeof window !== 'undefined' && (window.location?.hostname === 'lojas.nobai245.com' || window.location?.pathname?.startsWith('/lojas'));
        const completed = await AsyncStorage.getItem('@bai245:onboarding_complete');
        if (isMerchantHost && typeof document !== 'undefined') { document.title = 'Nô Bai Lojas — Portal do Parceiro'; }
        if (isMounted) setIsOnboarded(isMerchantHost ? true : completed === 'true');
      } catch (error) {
        if (isMounted) setIsOnboarded(false);
      }
    }
    checkOnboarding();
    return () => { isMounted = false; };
  }, []);

  const renderOnboarding = useCallback((props: any) => (
    <Onboarding {...props} onComplete={() => setIsOnboarded(true)} />
  ), []);

  if (loading || (!user && isOnboarded === null)) {
    return (
      <View style={styles.splashContainer}>
        <ActivityIndicator size="large" color="#EAB308" />
        <Text style={styles.splashText}>{t('loading_app_experience', 'Carregando sua experiência...')}</Text>
      </View>
    );
  }

  const navigateToRentals = (rentalId?: string) => {
    const params = { focusRequestId: rentalId || undefined, openedAt: Date.now() };
    if (navigationRef.isReady()) {
      // @ts-ignore
      navigationRef.navigate('RentalsPassenger', params);
    }
  };

  return (
    <>
    <Stack.Navigator
      initialRouteName={user ? (isMerchantSubdomain ? 'MerchantPortal' : 'Home') : undefined}
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        gestureEnabled: true,
        fullScreenGestureEnabled: true,
      }}
    >
      {user ? (
        <Stack.Group>
          {isMerchantSubdomain && <Stack.Screen name="MerchantPortal" component={MerchantPortal} options={{ title: 'Nô Bai Lojas — Portal do Parceiro' }} />}
          <Stack.Screen name="Home" component={Home} />
          <Stack.Screen name="Profile" component={Profile} />
          <Stack.Screen name="Wallet" component={Wallet} />
          <Stack.Screen name="RideHistory" component={RideHistory} />
          <Stack.Screen name="RideDetails" component={RideDetails} />
          <Stack.Screen name="Rewards" component={Rewards} />
          <Stack.Screen name="Map" component={MapScreen} />
          <Stack.Screen name="EmergencyContacts" component={EmergencyContacts} />
          <Stack.Screen name="SafetyCenter" component={SafetyCenter} />
          <Stack.Screen name="HelpCenter" component={HelpCenter} />
          <Stack.Screen name="Notifications" component={NotificationsScreen} />
          <Stack.Screen name="RentalsPassenger" component={RentalsPassenger} />
          <Stack.Screen name="MarketplaceHub" component={MarketplaceHub} />
          {!isMerchantSubdomain && <Stack.Screen name="MerchantPortal" component={MerchantPortal} options={{ title: 'Nô Bai Lojas — Portal do Parceiro' }} />}
        </Stack.Group>
      ) : (
        <Stack.Group screenOptions={{ animation: 'fade' }}>
          {!isOnboarded ? (
            <Stack.Screen name="Onboarding">
              {renderOnboarding}
            </Stack.Screen>
          ) : (
            <>
              <Stack.Screen name="Login" component={Login} />
              <Stack.Screen name="Register" component={Register} />
              <Stack.Screen name="ForgotPassword" component={ForgotPassword} />

            </>
          )}
        </Stack.Group>
      )}
    </Stack.Navigator>
    {user && !isMerchantSubdomain ? (
      <RentalAlertOverlay
        enabled={Boolean(user) && !isMerchantSubdomain}
        onOpenRental={navigateToRentals}
        getCurrentRouteName={() => (navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined)}
      />
    ) : null}
    </>
  );
}

function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ErrorBoundary>
        <NavigationContainer ref={navigationRef} theme={AppTheme}>
          <StatusBar style="light" />
          <AuthProvider>
            <RideProvider>
              <Rotas />
            </RideProvider>
          </AuthProvider>
        </NavigationContainer>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  splashContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#1A202C' },
  splashText: { marginTop: 16, color: '#F8FAFC', fontSize: 14, fontWeight: '600', letterSpacing: 0.5 }
});

export default process.env.EXPO_PUBLIC_SENTRY_DSN ? Sentry.wrap(App) : App;