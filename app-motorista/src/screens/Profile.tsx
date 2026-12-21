import { isLaunchPromoActive } from '../utils/promoLaunch';
import { useUnreadNotificationsCount } from '../components/NotificationBellButton';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  StatusBar,
  Share,
  TextInput,
  Alert,
  ScrollView,
  ActivityIndicator,
  Modal,
  Image,
  KeyboardAvoidingView,
  Keyboard,
  TouchableWithoutFeedback,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import { changeLanguage, SUPPORTED_LANGUAGES } from '../services/i18n';

import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';
import { socket } from '../services/socket';
import { PrivacyPolicyModal } from '../components/PrivacyPolicyModal';
import { theme } from '../theme/theme';

type RootStackParamList = any;

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com')
  .replace(/\/api\/?$/, '')
  .replace(/\/$/, '');

export interface LanguageOption {
  code: string;
  name: string;
  flag: string;
}

const LANGUAGES: readonly LanguageOption[] = [
  { code: 'pt', name: 'Português', flag: '🇵🇹' },
  { code: 'cri', name: 'Crioulo (Kriol)', flag: '🇬🇼' },
  { code: 'en', name: 'English', flag: '🇬🇧' },
  { code: 'fr', name: 'Français', flag: '🇫🇷' },
  { code: 'es', name: 'Español', flag: '🇪🇸' },
  { code: 'ru', name: 'Русский', flag: '🇷🇺' },
  { code: 'de', name: 'Deutsch', flag: '🇩🇪' },
] as const;

type ProfileScreenNavigationProp = NativeStackNavigationProp<RootStackParamList>;

export interface FinanceData {
  walletBalance: number;
  todayEarned?: number;
  weeklyEarned?: number;
  totalEarned: number;
  totalRides: number;
  mobileMoneyAccount?: string;
  orangeNumber?: string;
  mtnNumber?: string;
}

export interface UpdateFormState {
  newFullName: string;
  newVehiclePlate: string;
  newVehicleBrand: string;
  newVehicleColor: string;
  newDocumentNumber: string;
}

const strip245 = (raw?: string | null): string => {
  if (!raw) return '';
  const digits = String(raw).replace(/\D/g, '');
  return digits.startsWith('245') ? digits.slice(3) : digits;
};

const formatLocalPhone = (raw?: string | null): string => {
  const nine = strip245(raw);
  if (nine.length !== 9) return nine ? `+245 ${nine}` : '';
  return `+245 ${nine.slice(0, 3)} ${nine.slice(3, 6)} ${nine.slice(6)}`;
};

export function Profile() {
  const { unreadCount: unreadNotifs } = useUnreadNotificationsCount();
  const { t, i18n } = useTranslation();
  const { driver, signOut, refreshDriverProfile } = useAuth();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<ProfileScreenNavigationProp>();
  const isMountedRef = useRef(true);

  const [financeData, setFinanceData] = useState<FinanceData | null>(null);
  const [hasPendingRequest, setHasPendingRequest] = useState<boolean>(false);
  const [imageTimestamp, setImageTimestamp] = useState<number>(Date.now());

  const [initialLoading, setInitialLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [networkError, setNetworkError] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [uploadingImage, setUploadingImage] = useState<boolean>(false);
  const [isSubmittingUpdate, setIsSubmittingUpdate] = useState<boolean>(false);

  const [isEditingPayment, setIsEditingPayment] = useState<boolean>(false);
  const [mmNumber, setMmNumber] = useState<string>('');
  const [mmProvider, setMmProvider] = useState<'ORANGE' | 'MTN'>('ORANGE');

  const [isUpdateModalVisible, setIsUpdateModalVisible] = useState<boolean>(false);
  const plateInputRef = React.useRef<TextInput>(null);
  const brandInputRef = React.useRef<TextInput>(null);
  const colorInputRef = React.useRef<TextInput>(null);
  const docInputRef = React.useRef<TextInput>(null);
  const [isPrivacyModalVisible, setIsPrivacyModalVisible] = useState<boolean>(false);
  const [isLanguageModalVisible, setIsLanguageModalVisible] = useState<boolean>(false);

  const [updateData, setUpdateData] = useState<UpdateFormState>({
    newFullName: driver?.fullName || '',
    newVehiclePlate: driver?.vehiclePlate || '',
    newVehicleBrand: (driver as any)?.vehicleBrand || '',
    newVehicleColor: (driver as any)?.vehicleColor || '',
    newDocumentNumber: (driver as any)?.documentNumber || '',
  });

  const loadFinanceData = useCallback(async () => {
    try {
      const res = await api.get<FinanceData>('/drivers/finance');
      if (!isMountedRef.current) return;
      setFinanceData(res.data);
      setNetworkError(false);
    } catch {
      if (isMountedRef.current) setNetworkError(true);
    }
  }, []);

  const checkPendingRequest = useCallback(async () => {
    try {
      const res = await api.get<{ hasPendingRequest: boolean }>('/drivers/request-update/status');
      if (isMountedRef.current) {
        setHasPendingRequest(Boolean(res.data?.hasPendingRequest));
      }
    } catch {
      // Silencioso se offline
    }
  }, []);

  const syncAll = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    await Promise.allSettled([
      loadFinanceData(),
      checkPendingRequest(),
      refreshDriverProfile(),
    ]);
    if (isMountedRef.current) {
      setInitialLoading(false);
      setRefreshing(false);
    }
  }, [loadFinanceData, checkPendingRequest, refreshDriverProfile]);

  useEffect(() => {
    isMountedRef.current = true;
    syncAll(false);

    if (socket) {
      const onWalletUpdated = () => {
        if (isMountedRef.current) syncAll(false);
      };
      socket.on('wallet:updated', onWalletUpdated);
      return () => {
        isMountedRef.current = false;
        socket.off('wallet:updated', onWalletUpdated);
      };
    }

    return () => {
      isMountedRef.current = false;
    };
  }, [syncAll]);

  useFocusEffect(
    useCallback(() => {
      syncAll(false);
    }, [syncAll])
  );

  function formatMoney(value?: number | string): string {
    if (value === null || value === undefined) return '0';
    const num = Math.round(Number(value));
    if (isNaN(num)) return '0';
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function handlePhoneChange(text: string) {
    const clean = text.replace(/\D/g, '').replace(/^245/, '').slice(0, 9);
    setMmNumber(clean);
  }

  function handleOpenEdit() {
    setIsEditingPayment(true);
    const cleanMtn = strip245(financeData?.mtnNumber || (driver as any)?.mtnNumber);
    const cleanOrange = strip245(
      financeData?.orangeNumber ||
      (driver as any)?.orangeNumber ||
      financeData?.mobileMoneyAccount ||
      (driver as any)?.paymentAccountNumber
    );

    if (cleanMtn && !cleanOrange) {
      setMmProvider('MTN');
      setMmNumber(cleanMtn);
    } else {
      setMmProvider('ORANGE');
      setMmNumber(cleanOrange);
    }
  }

  function handleProviderChange(provider: 'ORANGE' | 'MTN') {
    setMmProvider(provider);
    if (provider === 'MTN') {
      setMmNumber(strip245(financeData?.mtnNumber || (driver as any)?.mtnNumber));
    } else {
      setMmNumber(
        strip245(
          financeData?.orangeNumber ||
          (driver as any)?.orangeNumber ||
          financeData?.mobileMoneyAccount
        )
      );
    }
  }

  async function handlePickAndUploadImage() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permissão necessária', 'Conceda acesso à galeria para alterar sua foto de perfil.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      base64: false,
    });

    if (!result.canceled && result.assets && result.assets[0]) {
      uploadProfileImage(result.assets[0].uri);
    }
  }

  async function uploadProfileImage(uri: string) {
    setUploadingImage(true);
    try {
      const formData = new FormData();
      const filename = uri.split('/').pop() || 'profile.jpg';
      const match = /\.(\w+)$/.exec(filename);
      const ext = match ? match[1].toLowerCase() : 'jpg';
      const type = ext === 'png' ? 'image/png' : 'image/jpeg';

      formData.append('profilePicture', {
        uri: Platform.OS === 'android' ? uri : uri.replace('file://', ''),
        name: filename,
        type,
      } as any);

      await api.patch('/drivers/profile/picture', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      await refreshDriverProfile();
      if (isMountedRef.current) {
        setImageTimestamp(Date.now());
      }
      Alert.alert('Sucesso ✅', 'Sua foto de perfil foi atualizada.');
    } catch (error: any) {
      const errorMessage =
        error.response?.data?.error ||
        error.response?.data?.message ||
        'Não foi possível atualizar sua foto no momento.';
      Alert.alert('Erro', errorMessage);
    } finally {
      if (isMountedRef.current) setUploadingImage(false);
    }
  }

  async function handleSavePaymentInfo() {
    const cleanNumber = strip245(mmNumber);
    const providerLabel = mmProvider === 'MTN' ? 'Telecel (antigo MTN)' : 'Orange Money';

    if (!cleanNumber) {
      return Alert.alert('Aviso', `Digite o número da sua conta ${providerLabel}.`);
    }
    if (cleanNumber.length !== 9) {
      return Alert.alert('Número Inválido', 'O número local deve conter exatamente 9 dígitos.');
    }

    const prefix = cleanNumber.substring(0, 2);
    if (mmProvider === 'ORANGE' && prefix !== '95') {
      return Alert.alert('Operadora Incompatível', 'Os números da Orange Money começam com 95.');
    }
    if (mmProvider === 'MTN' && !['96', '97'].includes(prefix)) {
      return Alert.alert('Operadora Incompatível', 'Os números da Telecel (antigo MTN) começam com 96 ou 97.');
    }

    setLoading(true);
    try {
      await api.put('/drivers/payment-info', {
        mobileMoneyNumber: cleanNumber,
        mobileMoneyProvider: mmProvider,
        paymentAccountNumber: cleanNumber,
        paymentProvider: mmProvider === 'MTN' ? 'MTN_MOMO' : 'ORANGE_MONEY',
      });

      Alert.alert('Conta Atualizada ✅', `Sua conta ${providerLabel} (+245 ${cleanNumber}) foi vinculada!`);
      setIsEditingPayment(false);
      await syncAll(false);
    } catch (error: any) {
      Alert.alert(
        'Falha no Cadastro',
        error.response?.data?.error ||
          error.response?.data?.message ||
          'Verifique sua conexão e tente novamente.'
      );
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }

  function openUpdateModal() {
    setUpdateData({
      newFullName: driver?.fullName || '',
      newVehiclePlate: driver?.vehiclePlate || '',
      newVehicleBrand: (driver as any)?.vehicleBrand || '',
      newVehicleColor: (driver as any)?.vehicleColor || '',
      newDocumentNumber: (driver as any)?.documentNumber || '',
    });
    setIsUpdateModalVisible(true);
  }

  function hasFormChanged(): boolean {
    return (
      updateData.newFullName.trim() !== (driver?.fullName || '') ||
      updateData.newVehiclePlate.trim() !== (driver?.vehiclePlate || '') ||
      updateData.newVehicleBrand.trim() !== ((driver as any)?.vehicleBrand || '') ||
      updateData.newVehicleColor.trim() !== ((driver as any)?.vehicleColor || '') ||
      updateData.newDocumentNumber.trim() !== ((driver as any)?.documentNumber || '')
    );
  }

  async function handleRequestUpdate() {
    const payload = {
      newFullName: updateData.newFullName.trim(),
      newVehiclePlate: updateData.newVehiclePlate.trim().toUpperCase(),
      newVehicleBrand: updateData.newVehicleBrand.trim(),
      newVehicleColor: updateData.newVehicleColor.trim(),
      newDocumentNumber: updateData.newDocumentNumber.trim(),
    };

    if (!payload.newFullName || !payload.newVehiclePlate) {
      return Alert.alert('Campos Obrigatórios', 'Nome e Placa do veículo não podem ficar em branco.');
    }

    if (!hasFormChanged()) {
      return Alert.alert('Sem alterações', 'Altere pelo menos um campo antes de enviar o pedido.');
    }

    setIsSubmittingUpdate(true);
    try {
      await api.post('/drivers/request-update', payload);
      Alert.alert('Solicitação Enviada ✅', 'Nossa central analisará a atualização dos seus dados.');
      setIsUpdateModalVisible(false);
      setHasPendingRequest(true);
    } catch (error: any) {
      Alert.alert(
        'Erro',
        error.response?.data?.error ||
          error.response?.data?.message ||
          'Não foi possível enviar a solicitação.'
      );
    } finally {
      if (isMountedRef.current) setIsSubmittingUpdate(false);
    }
  }

  async function handleShareDriverApp() {
    try {
      await Share.share({
        message:
          '🚗 Dirija com a Nô Bai 245 em Bissau e aumente seus ganhos diários! Cadastre-se no app motorista: https://play.google.com/store/apps/details?id=com.mamadubalde.nobai245motorista',
      });
    } catch {}
  }

  async function handleDeleteAccount() {
    Alert.alert(
      'Excluir Conta Permanentemente',
      'Tem certeza que deseja excluir sua conta? Você perderá o acesso ao app e seu histórico. Esta ação é irreversível.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sim, Excluir Conta',
          style: 'destructive',
          onPress: async () => {
            try {
              setLoading(true);
              await api.delete('/drivers/delete-account');
              Alert.alert('Conta Excluída', 'Sua conta foi encerrada com sucesso.');
              signOut();
            } catch (error: any) {
              Alert.alert(
                'Erro ao excluir',
                error.response?.data?.error ||
                  error.response?.data?.message ||
                  'Não foi possível excluir a conta no momento.'
              );
            } finally {
              if (isMountedRef.current) setLoading(false);
            }
          },
        },
      ]
    );
  }

  const getStatusDisplay = () => {
    switch (driver?.status) {
      case 'APPROVED':
        return { text: t('status_approved', 'Conta Verificada • Ativa para Rodar'), color: '#10B981', bg: 'rgba(16,185,129,0.16)', icon: 'checkmark-circle' };
      case 'PENDING_APPROVAL':
        return { text: t('status_pending_approval', 'Documentos em Análise pela Central'), color: '#F59E0B', bg: 'rgba(245,158,11,0.18)', icon: 'time' };
      case 'REJECTED':
        return { text: t('status_rejected', 'Cadastro Rejeitado • Contate o Suporte'), color: '#EF4444', bg: 'rgba(239,68,68,0.18)', icon: 'close-circle' };
      case 'SUSPENDED':
        return { text: t('status_suspended', 'Conta Temporariamente Suspensa'), color: '#EF4444', bg: 'rgba(239,68,68,0.18)', icon: 'warning' };
      default:
        return { text: 'Em Verificação', color: '#CBD5E1', bg: 'rgba(255,255,255,0.12)', icon: 'help-circle' };
    }
  };

  const statusDisplay = getStatusDisplay();

  const formatImageUrl = (path?: string) => {
    if (!path) return undefined;
    const fullUrl = path.startsWith('http') ? path : `${API_URL}${path.startsWith('/') ? '' : '/'}${path}`;
    return `${fullUrl}?t=${imageTimestamp}`;
  };

  const profileImageUrl = formatImageUrl(driver?.profilePicture || undefined);
  const normalizedLang = i18n.language === 'gnb' ? 'cri' : i18n.language;
  const currentLang = LANGUAGES.find((l) => l.code === normalizedLang) || LANGUAGES[0];

  const walletBalance = Number(financeData?.walletBalance ?? driver?.walletBalance ?? 0);
  const ratingAverage = Number((driver as any)?.ratingAverage || 5.0).toFixed(1);
  const orangeDisplay = formatLocalPhone(financeData?.orangeNumber || (driver as any)?.orangeNumber);
  const mtnDisplay = formatLocalPhone(financeData?.mtnNumber || (driver as any)?.mtnNumber);
  const fallbackAccountDisplay = formatLocalPhone(
    financeData?.mobileMoneyAccount || (driver as any)?.paymentAccountNumber
  );

  const dynamicTopPadding = Math.max(
    (insets?.top || 0) + 6,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 14
  );
  const dynamicBottomPadding = Math.max(
    (insets?.bottom || 0) + 16,
    Platform.OS === 'android' ? 28 : 16
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#060B14" translucent />

      {/* HERO HEADER PREMIUM */}
      <View style={[styles.heroHeader, { paddingTop: dynamicTopPadding }]}>
        <View style={styles.headerTopBar}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.headerIconBtn}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back" size={21} color="#FFF" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('profileTitle') || 'Perfil do Motorista'}</Text>
          <TouchableOpacity
            onPress={() => syncAll(true)}
            style={styles.headerIconBtn}
            activeOpacity={0.8}
          >
            <Ionicons name="reload" size={18} color="#FACC15" />
          </TouchableOpacity>
        </View>

        {/* AVATAR + IDENTIDADE */}
        <View style={styles.avatarSection}>
          <TouchableOpacity
            onPress={handlePickAndUploadImage}
            disabled={uploadingImage}
            style={styles.avatarRing}
            activeOpacity={0.85}
          >
            {uploadingImage ? (
              <View style={styles.avatarPlaceholder}>
                <ActivityIndicator color="#FACC15" size="large" />
              </View>
            ) : profileImageUrl ? (
              <Image source={{ uri: profileImageUrl }} style={styles.avatarImage} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Ionicons name="person" size={44} color="#94A3B8" />
              </View>
            )}
            <View style={styles.cameraBadge}>
              <Ionicons name="camera" size={14} color="#0F172A" />
            </View>
          </TouchableOpacity>

          <Text style={styles.driverName}>{driver?.fullName || 'Motorista Nô Bai'}</Text>
          <Text style={styles.driverPhone}>{formatLocalPhone(driver?.phone) || driver?.phone}</Text>

          {/* PILLS DE AVALIAÇÃO E STATUS */}
          <View style={styles.pillsRow}>
            <View style={styles.ratingPill}>
              <Ionicons name="star" size={13} color="#FACC15" />
              <Text style={styles.ratingPillText}>{ratingAverage}</Text>
            </View>

            <View style={[styles.statusPill, { backgroundColor: statusDisplay.bg }]}>
              <Ionicons name={statusDisplay.icon as any} size={14} color={statusDisplay.color} />
              <Text style={[styles.statusPillText, { color: statusDisplay.color }]}>
                {statusDisplay.text}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* FOLHA DE CONTEÚDO */}
      <View style={styles.contentSheet}>
        {networkError && (
          <View style={styles.offlineBanner}>
            <Ionicons name="cloud-offline" size={18} color="#FFF" />
            <Text style={styles.offlineText}>{t('offline_cached_data', 'Sem conexão. Exibindo dados em cache.')}</Text>
          </View>
        )}

        {initialLoading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#00E0A4" />
            <Text style={styles.loadingText}>{t('syncing_profile', 'Sincronizando perfil...')}</Text>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={[styles.scrollContent, { paddingBottom: dynamicBottomPadding + 24 }]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => syncAll(true)}
                colors={['#00E0A4']}
              />
            }
          >
            {hasPendingRequest && (
              <View style={styles.pendingInfoBanner}>
                <Ionicons name="time-outline" size={20} color="#38BDF8" />
                <Text style={styles.pendingInfoText}>
                  Você possui uma solicitação de alteração cadastral em análise pela central.
                </Text>
              </View>
            )}

            {/* ALERTA SINCRONIZADO DE SALDO MÍNIMO / PROMOÇÃO DE LANÇAMENTO */}
            {isLaunchPromoActive() && walletBalance < 1000 ? (
              <TouchableOpacity
                style={[styles.lowBalanceCard, { backgroundColor: '#0E2421', borderColor: 'rgba(0, 224, 164, 0.45)' }]}
                onPress={() => navigation.navigate('Wallet')}
                activeOpacity={0.85}
              >
                <Ionicons name="gift" size={22} color="#34D399" />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={[styles.lowBalanceTitle, { color: '#34D399' }]}>
                    Recarga Automática Ativa (até 05/01/2027)
                  </Text>
                  <Text style={[styles.lowBalanceSub, { color: '#6EE7B7' }]}>
                    Período gratuito de lançamento: você pode ficar online e receber corridas sem precisar recarregar agora.
                  </Text>
                </View>
              </TouchableOpacity>
            ) : walletBalance <= 0 && (
              <TouchableOpacity
                style={styles.lowBalanceCard}
                onPress={() => navigation.navigate('Wallet')}
                activeOpacity={0.85}
              >
                <Ionicons name="warning" size={22} color="#F87171" />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.lowBalanceTitle}>{t('below_1000_xof', 'Saldo Zerado (0 XOF)')}</Text>
                  <Text style={styles.lowBalanceSub}>
                    Saldo atual: {formatMoney(walletBalance)} XOF. Toque para recarregar e ficar online.
                  </Text>
                </View>
                <View style={styles.lowBalanceAction}>
                  <Text style={styles.lowBalanceActionText}>{t('recharge_short', 'Recarregar')}</Text>
                </View>
              </TouchableOpacity>
            )}

            {/* GRID DE ACESSO RÁPIDO SINCRONIZADO */}
            <View style={styles.gridContainer}>
              <TouchableOpacity
                style={styles.gridCard}
                onPress={() => navigation.navigate('Wallet')}
                activeOpacity={0.85}
              >
                <View style={[styles.gridIconBox, { backgroundColor: '#0E2421' }]}>
                  <Ionicons name="wallet" size={19} color="#34D399" />
                </View>
                <Text style={styles.gridTitle}>{t('wallet_balance', 'Saldo Carteira')}</Text>
                <Text
                  style={[
                    styles.gridValue,
                    { color: walletBalance < 1000 ? '#F87171' : '#34D399' },
                  ]}
                >
                  {formatMoney(walletBalance)} XOF
                </Text>
                <Text style={styles.gridActionHint}>{t('manage_and_recharge', 'Gerenciar & Recarregar →')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.gridCard}
                onPress={() => navigation.navigate('Earnings')}
                activeOpacity={0.85}
              >
                <View style={[styles.gridIconBox, { backgroundColor: '#241D0F' }]}>
                  <Ionicons name="trending-up" size={19} color="#FACC15" />
                </View>
                <Text style={styles.gridTitle}>{t('total_accumulated', 'Total Acumulado')}</Text>
                <Text style={[styles.gridValue, { color: '#F8FAFC' }]}>
                  {formatMoney(financeData?.totalEarned || 0)} XOF
                </Text>
                <Text style={styles.gridActionHint}>{financeData?.totalRides || 0} viagens →</Text>
              </TouchableOpacity>
            </View>

            {/* CARTÃO DO VEÍCULO */}
            <Text style={styles.sectionTitle}>{t('registered_vehicle', 'Veículo Cadastrado')}</Text>
            <TouchableOpacity
              style={styles.vehicleCard}
              onPress={() => navigation.navigate('VehicleSettings')}
              activeOpacity={0.85}
            >
              <View style={styles.vehicleIconCircle}>
                <Ionicons name="car-sport" size={24} color="#FACC15" />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.vehicleTitle}>
                  {(driver as any)?.vehicleBrand || 'Veículo Nô Bai'}{' '}
                  {(driver as any)?.vehicleColor ? `• ${(driver as any).vehicleColor}` : ''}
                </Text>
                <View style={styles.plateRow}>
                  <View style={styles.plateBadge}>
                    <Text style={styles.plateText}>{driver?.vehiclePlate || 'SEM PLACA'}</Text>
                  </View>
                  {(driver as any)?.vehicleType && (
                    <Text style={styles.vehicleTypeTag}>{String((driver as any).vehicleType)}</Text>
                  )}
                </View>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
            </TouchableOpacity>

            {/* CONTAS MOBILE MONEY DE RECEBIMENTO */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>{t('mobile_money_accounts', 'Contas Mobile Money')}</Text>
              {!isEditingPayment && (
                <TouchableOpacity onPress={handleOpenEdit} disabled={networkError}>
                  <Text style={styles.editLinkText}>{t('edit_account', 'Editar Conta')}</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.paymentSummaryCard}>
              <View style={styles.mmRow}>
                <View style={[styles.mmDot, { backgroundColor: '#FF7900' }]} />
                <Text style={styles.mmLabel}>Orange Money:</Text>
                <Text style={styles.mmValue}>
                  {orangeDisplay || (!mtnDisplay && fallbackAccountDisplay) || 'Não configurado'}
                </Text>
              </View>

              <View style={[styles.mmRow, { marginTop: 8 }]}>
                <View style={[styles.mmDot, { backgroundColor: '#EAB308' }]} />
                <Text style={styles.mmLabel}>Telecel / MTN:</Text>
                <Text style={styles.mmValue}>{mtnDisplay || 'Não configurado'}</Text>
              </View>

              {isEditingPayment && (
                <View style={styles.editInlineBox}>
                  <Text style={styles.inputLabel}>{t('choose_operator', 'Escolha a Operadora')}</Text>
                  <View style={styles.providerSelect}>
                    <TouchableOpacity
                      style={[
                        styles.providerBtn,
                        mmProvider === 'ORANGE' && styles.providerActiveOrange,
                      ]}
                      onPress={() => handleProviderChange('ORANGE')}
                    >
                      <Text
                        style={[
                          styles.providerText,
                          mmProvider === 'ORANGE' && { color: '#FFF' },
                        ]}
                      >
                        Orange Money
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.providerBtn,
                        mmProvider === 'MTN' && { backgroundColor: '#EAB308', borderColor: '#CA8A04' },
                      ]}
                      onPress={() => handleProviderChange('MTN')}
                    >
                      <Text
                        style={[
                          styles.providerText,
                          mmProvider === 'MTN' && { color: '#0F172A', fontWeight: '800' },
                        ]}
                      >
                        Telecel (MTN)
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.inputLabel}>
                    Número {mmProvider === 'MTN' ? 'Telecel / MTN (96 ou 97...)' : 'Orange Money (95...)'}
                  </Text>
                  <View style={styles.phoneInputContainer}>
                    <View style={styles.countryBadge}>
                      <Text style={styles.countryBadgeText}>🇬🇼 +245</Text>
                    </View>
                    <TextInput
                      style={styles.phoneInput}
                      placeholder={mmProvider === 'MTN' ? '966001122' : '955001122'}
                      placeholderTextColor="#94A3B8"
                      keyboardType="number-pad"
                      value={mmNumber}
                      onChangeText={handlePhoneChange}
                      maxLength={9}
                    />
                  </View>

                  <View style={styles.formActions}>
                    <TouchableOpacity
                      style={styles.cancelBtn}
                      onPress={() => setIsEditingPayment(false)}
                    >
                      <Text style={styles.cancelBtnText}>{t('cancel', 'Cancelar')}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.saveBtn, !mmNumber && { opacity: 0.6 }]}
                      onPress={handleSavePaymentInfo}
                      disabled={loading || !mmNumber}
                    >
                      {loading ? (
                        <ActivityIndicator color="#FFF" />
                      ) : (
                        <Text style={styles.saveBtnText}>{t('save_account_btn', 'Salvar Conta')}</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>

            <TouchableOpacity
              style={[styles.updateBtn, hasPendingRequest && styles.updateBtnDisabled]}
              onPress={openUpdateModal}
              disabled={hasPendingRequest || networkError}
              activeOpacity={0.85}
            >
              <Ionicons
                name={hasPendingRequest ? 'time-outline' : 'create-outline'}
                size={18}
                color={hasPendingRequest ? '#64748B' : '#F8FAFC'}
                style={{ marginRight: 8 }}
              />
              <Text style={[styles.updateBtnText, hasPendingRequest && styles.updateBtnTextDisabled]}>
                {hasPendingRequest
                  ? 'Alteração de Dados em Análise'
                  : 'Solicitar Alteração de Dados / Veículo'}
              </Text>
            </TouchableOpacity>

            {/* NAVEGAÇÃO & CONFIGURAÇÕES */}
            <Text style={styles.sectionTitle}>{t('activity_and_settings', 'Atividade & Configurações')}</Text>

            <View style={styles.seriesContainer}>
              <TouchableOpacity
                style={styles.seriesBtn}
                onPress={() => navigation.navigate('Notifications')}
              >
                <View style={[styles.seriesIconBox, { backgroundColor: '#241D0F' }]}>
                  <Ionicons name="notifications" size={19} color="#FACC15" />
                </View>
                <Text style={styles.seriesBtnText}>Comunicados e Avisos</Text>
                {unreadNotifs > 0 && (
                  <View style={{ backgroundColor: '#EF4444', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2, marginRight: 6 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>{unreadNotifs > 99 ? '99+' : unreadNotifs}</Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.navigate('RentalsDriver')}
                activeOpacity={0.85}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: '#241D0F',
                  borderWidth: 1.2,
                  borderColor: 'rgba(250, 204, 21, 0.5)',
                  borderRadius: 14,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  marginTop: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                  <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(250, 204, 21, 0.16)', alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                    <Ionicons name="key" size={18} color="#FACC15" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: '#FDE68A' }}>Aluguéis & Garagem 3D</Text>
                    <Text style={{ fontSize: 11.5, color: '#CBD5E1' }}>Pedidos, negociações e sua frota</Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ backgroundColor: '#FACC15', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 }}>
                    <Text style={{ fontSize: 9.5, fontWeight: '900', color: '#0B1220' }}>3D</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color="#FACC15" />
                </View>
              </TouchableOpacity>

              <View style={styles.seriesDivider} />

              <TouchableOpacity
                style={styles.seriesBtn}
                onPress={() => navigation.navigate('RideHistory')}
              >
                <View style={[styles.seriesIconBox, { backgroundColor: '#171C3A' }]}>
                  <Ionicons name="time" size={19} color="#818CF8" />
                </View>
                <Text style={styles.seriesBtnText}>{t('ride_history', 'Histórico de Corridas')}</Text>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <View style={styles.seriesDivider} />

              <TouchableOpacity
                style={styles.seriesBtn}
                onPress={() => navigation.navigate('VehicleSettings')}
              >
                <View style={[styles.seriesIconBox, { backgroundColor: '#0E2421' }]}>
                  <Ionicons name="document-attach" size={19} color="#34D399" />
                </View>
                <Text style={styles.seriesBtnText}>{t('vehicle_settings', 'Documentos & Configurações do Veículo')}</Text>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <View style={styles.seriesDivider} />

              <TouchableOpacity
                style={styles.seriesBtn}
                onPress={() => navigation.navigate('SafetyCenter')}
              >
                <View style={[styles.seriesIconBox, { backgroundColor: '#26141A' }]}>
                  <Ionicons name="shield-checkmark" size={19} color="#F87171" />
                </View>
                <Text style={styles.seriesBtnText}>Central de Segurança & Bloqueios</Text>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <View style={styles.seriesDivider} />

              <TouchableOpacity
                style={styles.seriesBtn}
                onPress={() => navigation.navigate('SupportHelp')}
              >
                <View style={[styles.seriesIconBox, { backgroundColor: '#241D0F' }]}>
                  <Ionicons name="headset" size={19} color="#FACC15" />
                </View>
                <Text style={styles.seriesBtnText}>{t('support_and_help_title', 'Central de Ajuda e Suporte')}</Text>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <View style={styles.seriesDivider} />

              <TouchableOpacity
                style={styles.seriesBtn}
                onPress={handleShareDriverApp}
              >
                <View style={[styles.seriesIconBox, { backgroundColor: '#0E2421' }]}>
                  <Ionicons name="share-social" size={19} color="#34D399" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.seriesBtnText}>{t('refer_driver_title', 'Indicar a Nô Bai 245')}</Text>
                  <Text style={styles.languageSelectedText}>{t('refer_driver_sub', 'Compartilhar app com outros motoristas')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <View style={styles.seriesDivider} />

              <TouchableOpacity
                style={styles.seriesBtn}
                onPress={() => setIsLanguageModalVisible(true)}
              >
                <View style={[styles.seriesIconBox, { backgroundColor: '#0C1A28' }]}>
                  <Ionicons name="globe" size={19} color="#38BDF8" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.seriesBtnText}>Idioma / Language</Text>
                  <Text style={styles.languageSelectedText}>
                    {currentLang.flag} {currentLang.name}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <View style={styles.seriesDivider} />

              <TouchableOpacity
                style={styles.seriesBtn}
                onPress={() => setIsPrivacyModalVisible(true)}
              >
                <View style={[styles.seriesIconBox, { backgroundColor: '#162238' }]}>
                  <Ionicons name="shield-checkmark" size={19} color="#CBD5E1" />
                </View>
                <Text style={styles.seriesBtnText}>{t('privacy_policy', 'Política de Privacidade')}</Text>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {/* ENCERRAMENTO */}
            <TouchableOpacity style={styles.logoutButton} onPress={signOut} activeOpacity={0.85}>
              <Ionicons name="log-out-outline" size={20} color="#F87171" style={{ marginRight: 8 }} />
              <Text style={styles.logoutButtonText}>{t('logout') || 'Sair do Aplicativo'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.deleteAccountBtn}
              onPress={handleDeleteAccount}
              activeOpacity={0.7}
            >
              <Ionicons name="trash-outline" size={15} color="#94A3B8" style={{ marginRight: 6 }} />
              <Text style={styles.deleteAccountText}>
                {t('deleteAccount') || 'Excluir Minha Conta Permanentemente'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>

      {/* MODAL DE SOLICITAÇÃO DE ALTERAÇÃO CADASTRAL */}
      <Modal
        visible={isUpdateModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          Keyboard.dismiss();
          setIsUpdateModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}
          style={styles.modalOverlay}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {
              Keyboard.dismiss();
              setIsUpdateModalVisible(false);
            }}
            style={styles.backdrop}
          />
          <View style={styles.modalContainer}>
            <View style={styles.modalDragPill} />
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>{t('request_change_title', 'Solicitar Alteração')}</Text>
              <TouchableOpacity
                onPress={() => {
                  Keyboard.dismiss();
                  setIsUpdateModalVisible(false);
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={24} color="#94A3B8" />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSubtitle}>
              Por segurança, alterações de nome, placa ou documento passam por validação rápida da central.
            </Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={{ paddingBottom: 28 }}
            >
              <Text style={styles.inputLabel}>{t('full_name_label', 'Nome Completo')}</Text>
              <TextInput
                style={styles.modalInput}
                value={updateData.newFullName}
                onChangeText={(v) => setUpdateData((p) => ({ ...p, newFullName: v }))}
                placeholder={t('full_name_ph', 'Nome completo')}
                placeholderTextColor="#94A3B8"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => plateInputRef.current?.focus()}
              />

              <Text style={styles.inputLabel}>{t('vehicle_plate_full', 'Placa / Matrícula do Veículo')}</Text>
              <TextInput
                ref={plateInputRef}
                style={styles.modalInput}
                value={updateData.newVehiclePlate}
                onChangeText={(v) => setUpdateData((p) => ({ ...p, newVehiclePlate: v }))}
                autoCapitalize="characters"
                placeholder="Ex: GB-1234-AA"
                placeholderTextColor="#94A3B8"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => brandInputRef.current?.focus()}
              />

              <Text style={styles.inputLabel}>{t('vehicle_brand_model_full', 'Marca / Modelo do Veículo')}</Text>
              <TextInput
                ref={brandInputRef}
                style={styles.modalInput}
                value={updateData.newVehicleBrand}
                onChangeText={(v) => setUpdateData((p) => ({ ...p, newVehicleBrand: v }))}
                placeholder="Ex: Toyota Corolla / Bajaj"
                placeholderTextColor="#94A3B8"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => colorInputRef.current?.focus()}
              />

              <Text style={styles.inputLabel}>{t('vehicle_color_label', 'Cor do Veículo')}</Text>
              <TextInput
                ref={colorInputRef}
                style={styles.modalInput}
                value={updateData.newVehicleColor}
                onChangeText={(v) => setUpdateData((p) => ({ ...p, newVehicleColor: v }))}
                placeholder="Ex: Branco / Azul"
                placeholderTextColor="#94A3B8"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => docInputRef.current?.focus()}
              />

              <Text style={styles.inputLabel}>{t('doc_number_bi_license', 'Número do Documento (BI / Carta)')}</Text>
              <TextInput
                ref={docInputRef}
                style={styles.modalInput}
                value={updateData.newDocumentNumber}
                onChangeText={(v) => setUpdateData((p) => ({ ...p, newDocumentNumber: v }))}
                placeholder={t('doc_number_ph', 'Número do documento')}
                placeholderTextColor="#94A3B8"
                returnKeyType="done"
                onSubmitEditing={() => Keyboard.dismiss()}
              />

              <TouchableOpacity
                style={[styles.saveBtn, { marginTop: 14 }, isSubmittingUpdate && { opacity: 0.7 }]}
                onPress={() => {
                  Keyboard.dismiss();
                  handleRequestUpdate();
                }}
                disabled={isSubmittingUpdate}
              >
                {isSubmittingUpdate ? (
                  <ActivityIndicator color="#FFF" />
                ) : (
                  <Text style={styles.saveBtnText}>{t('submit_request_btn', 'Enviar Solicitação')}</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL DE IDIOMAS */}
      <Modal
        visible={isLanguageModalVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setIsLanguageModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.backdrop}
            activeOpacity={1}
            onPress={() => setIsLanguageModalVisible(false)}
          />
          <View
            style={[
              styles.languageModalContainer,
              { zIndex: 20, elevation: 20, paddingBottom: Math.max((insets?.bottom || 0) + 16, 24) },
            ]}
          >
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>{t('select_language', 'Idioma do Aplicativo')}</Text>
              <TouchableOpacity
                onPress={() => setIsLanguageModalVisible(false)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Ionicons name="close" size={24} color="#94A3B8" />
              </TouchableOpacity>
            </View>
            {LANGUAGES.map((lang) => (
              <TouchableOpacity
                key={lang.code}
                style={[
                  styles.languageOption,
                  normalizedLang === lang.code && styles.languageOptionActive,
                ]}
                onPress={() => {
                  setIsLanguageModalVisible(false);
                  changeLanguage(lang.code).catch(() => {});
                }}
              >
                <Text style={styles.languageFlag}>{lang.flag}</Text>
                <Text
                  style={[
                    styles.languageName,
                    normalizedLang === lang.code && styles.languageNameActive,
                  ]}
                >
                  {lang.name}
                </Text>
                {normalizedLang === lang.code && (
                  <Ionicons name="checkmark-circle" size={20} color="#34D399" />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>

      <PrivacyPolicyModal
        visible={isPrivacyModalVisible}
        onClose={() => setIsPrivacyModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060B14' },
  heroHeader: { paddingHorizontal: 20, paddingBottom: 22 },
  headerTopBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  avatarSection: { alignItems: 'center', marginTop: 14 },
  avatarRing: {
    position: 'relative',
    padding: 3,
    borderRadius: 52,
    borderWidth: 2,
    borderColor: '#FACC15',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  avatarImage: { width: 88, height: 88, borderRadius: 44 },
  avatarPlaceholder: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#162238',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#FACC15',
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#060B14',
  },
  driverName: { color: '#FFF', fontSize: 19, fontWeight: '900', marginTop: 10 },
  driverPhone: { color: '#94A3B8', fontSize: 13, fontWeight: '600', marginTop: 2 },
  pillsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap', justifyContent: 'center' },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,204,0,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
  },
  ratingPillText: { color: '#FACC15', fontSize: 12, fontWeight: '800' },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
  },
  statusPillText: { fontSize: 12, fontWeight: '800' },
  contentSheet: {
    flex: 1,
    backgroundColor: '#060B14', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.14)',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    overflow: 'hidden',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#DC2626',
    paddingVertical: 8,
  },
  offlineText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#94A3B8', fontSize: 13, marginTop: 10, fontWeight: '600' },
  scrollContent: { padding: 20 },
  pendingInfoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0C1A28', borderWidth: 1, borderColor: 'rgba(56, 189, 248, 0.35)',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  pendingInfoText: { flex: 1, color: '#7DD3FC', fontSize: 12, fontWeight: '700' },
  lowBalanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#26141A',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
  },
  lowBalanceTitle: { color: '#F87171', fontSize: 13, fontWeight: '800' },
  lowBalanceSub: { color: '#FCA5A5', fontSize: 11, marginTop: 2 },
  lowBalanceAction: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    marginLeft: 8,
  },
  lowBalanceActionText: { color: '#FFF', fontSize: 11, fontWeight: '800' },
  gridContainer: { flexDirection: 'row', gap: 12, marginBottom: 18 },
  gridCard: {
    flex: 1,
    backgroundColor: '#111A2E',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  gridIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  gridTitle: { fontSize: 12, color: '#94A3B8', fontWeight: '600' },
  gridValue: { fontSize: 15, fontWeight: '900', marginTop: 2 },
  gridActionHint: { fontSize: 11, color: '#38BDF8', fontWeight: '700', marginTop: 6 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#CBD5E1', marginBottom: 10 },
  editLinkText: { color: '#34D399', fontSize: 13, fontWeight: '800', marginBottom: 10 },
  vehicleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111A2E',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    marginBottom: 18,
  },
  vehicleIconCircle: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#241D0F',
    justifyContent: 'center',
    alignItems: 'center',
  },
  vehicleTitle: { color: '#F8FAFC', fontSize: 14, fontWeight: '800' },
  plateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 5 },
  plateBadge: {
    backgroundColor: '#060B14', borderWidth: 1, borderColor: 'rgba(250, 204, 21, 0.45)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
  },
  plateText: { color: '#FACC15', fontSize: 11, fontWeight: '900', letterSpacing: 0.6 },
  vehicleTypeTag: { color: '#94A3B8', fontSize: 11, fontWeight: '700' },
  paymentSummaryCard: {
    backgroundColor: '#111A2E',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    marginBottom: 14,
  },
  mmRow: { flexDirection: 'row', alignItems: 'center' },
  mmDot: { width: 9, height: 9, borderRadius: 5, marginRight: 8 },
  mmLabel: { color: '#94A3B8', fontSize: 13, fontWeight: '600', width: 112 },
  mmValue: { color: '#F8FAFC', fontSize: 13, fontWeight: '800', flex: 1 },
  editInlineBox: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
  },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#CBD5E1', marginBottom: 6, marginTop: 6 },
  providerSelect: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  providerBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#162238',
    alignItems: 'center',
  },
  providerActiveOrange: { backgroundColor: '#FF7900' },
  providerText: { fontSize: 12, fontWeight: '700', color: '#E2E8F0' },
  phoneInputContainer: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  countryBadge: {
    backgroundColor: '#162238',
    paddingHorizontal: 12,
    borderRadius: 10,
    justifyContent: 'center',
  },
  countryBadgeText: { fontSize: 13, fontWeight: '700', color: '#F8FAFC' },
  phoneInput: {
    flex: 1,
    height: 44,
    backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    fontWeight: '700',
    color: '#F8FAFC',
  },
  formActions: { flexDirection: 'row', gap: 10 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#162238',
    alignItems: 'center',
  },
  cancelBtnText: { fontSize: 13, fontWeight: '700', color: '#CBD5E1' },
  saveBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#00A87E',
    alignItems: 'center',
  },
  saveBtnText: { fontSize: 13, fontWeight: '800', color: '#FFF' },
  updateBtn: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#162238',
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.26)',
    marginBottom: 20,
  },
  updateBtnDisabled: { opacity: 0.6 },
  updateBtnText: { fontSize: 13, fontWeight: '800', color: '#F8FAFC' },
  updateBtnTextDisabled: { color: '#64748B' },
  seriesContainer: {
    backgroundColor: '#111A2E',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    marginBottom: 20,
  },
  seriesBtn: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  seriesIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  seriesBtnText: { fontSize: 14, fontWeight: '700', color: '#F8FAFC', flex: 1 },
  seriesDivider: { height: 1, backgroundColor: 'rgba(148, 163, 184, 0.14)', marginHorizontal: 14 },
  languageSelectedText: { fontSize: 12, color: '#34D399', fontWeight: '700', marginTop: 2 },
  logoutButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#26141A', borderWidth: 1, borderColor: 'rgba(248, 113, 113, 0.35)',
    paddingVertical: 14,
    borderRadius: 14,
    marginBottom: 10,
  },
  logoutButtonText: { color: '#F87171', fontWeight: '800', fontSize: 14 },
  deleteAccountBtn: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 10,
  },
  deleteAccountText: { color: '#94A3B8', fontWeight: '700', fontSize: 12 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(6, 11, 20, 0.78)' },
  modalDragPill: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(148, 163, 184, 0.4)',
    alignSelf: 'center',
    marginBottom: 12,
  },
  modalContainer: {
    backgroundColor: '#111A2E', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.22)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 20,
    maxHeight: '90%',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 16,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: '#F8FAFC' },
  modalSubtitle: { fontSize: 12, color: '#94A3B8', marginBottom: 12, lineHeight: 17 },
  modalInput: {
    height: 44,
    backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    fontWeight: '600',
    color: '#F8FAFC',
    marginBottom: 8,
  },
  languageModalContainer: {
    backgroundColor: '#111A2E', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.22)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  languageOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: '#0C1424',
  },
  languageOptionActive: {
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(0, 224, 164, 0.45)',
  },
  languageFlag: { fontSize: 20, marginRight: 12 },
  languageName: { fontSize: 14, fontWeight: '700', color: '#CBD5E1', flex: 1 },
  languageNameActive: { color: '#34D399', fontWeight: '800' },
});


