import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useUnreadNotificationsCount } from '../components/NotificationBellButton';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  Share,
  Platform,
  TextInput,
  Alert,
  ScrollView,
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  TouchableWithoutFeedback,
  Keyboard,
  Modal,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { useTranslation } from 'react-i18next';
import { changeLanguage, SUPPORTED_LANGUAGES } from '../services/i18n';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../services/api';
import { socket } from '../services/passengerSocket';
import { PrivacyPolicyModal } from '../components/PrivacyPolicyModal';
import {
  getPassengerVoiceLang,
  setPassengerVoiceLang,
  testPassengerVoiceSample,
  PassengerVoiceLang,
} from '../utils/accessibility';

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://api.nobai245.com').replace(/\/api\/?$/, '');

type ProviderType = 'ORANGE_MONEY' | 'MTN_MOMO';

const formatPhotoUrl = (path?: string | null, timestamp?: number) => {
  if (!path || typeof path !== 'string') return undefined;
  let fullUrl = path;
  if (!path.startsWith('http://') && !path.startsWith('https://')) {
    const cleanBase = API_URL.replace(/\/$/, '');
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    fullUrl = `${cleanBase}${cleanPath}`;
  }
  return timestamp ? `${fullUrl}?t=${timestamp}` : fullUrl;
};

const strip245 = (raw?: string | null): string => {
  if (!raw) return '';
  const digits = String(raw).replace(/\D/g, '');
  return digits.startsWith('245') ? digits.slice(3) : digits;
};

const LANGUAGES = [
  { code: 'pt', label: 'Português', flag: '🇵🇹' },
  { code: 'cri', label: 'Kriol (Guiné-Bissau)', flag: '🇬🇼' },
  { code: 'fr', label: 'Français', flag: '🇫🇷' },
  { code: 'en', label: 'English', flag: '🇬🇧' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'ru', label: 'Русский', flag: '🇷🇺' },
];

const VOICE_LANGUAGES: { code: PassengerVoiceLang; labelKey: string; fallback: string; flag: string }[] = [
  { code: 'auto', labelKey: 'voice_auto_label', fallback: 'Automático (Idioma do App)', flag: '🌐' },
  { code: 'cri', labelKey: 'voice_cri_label', fallback: 'Kriol (Guiné-Bissau)', flag: '🇬🇼' },
  { code: 'pt', labelKey: 'voice_pt_label', fallback: 'Português', flag: '🇵🇹' },
  { code: 'fr', labelKey: 'voice_fr_label', fallback: 'Français (Francês)', flag: '🇫🇷' },
  { code: 'en', labelKey: 'voice_en_label', fallback: 'English (Inglês)', flag: '🇬🇧' },
  { code: 'es', labelKey: 'voice_es_label', fallback: 'Español (Espanhol)', flag: '🇪🇸' },
  { code: 'ru', labelKey: 'voice_ru_label', fallback: 'Русский (Russo)', flag: '🇷🇺' },
  { code: 'off', labelKey: 'voice_off_label', fallback: 'Desativado', flag: '🔇' },
];

export function Profile() {
  const { unreadCount: unreadNotifs } = useUnreadNotificationsCount();
  const { user, signOut, updateUserContext, refreshPassengerProfile } = useAuth();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation();
  const isMountedRef = useRef(true);

  const [refreshing, setRefreshing] = useState(false);
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [imageTimestamp, setImageTimestamp] = useState<number>(Date.now());
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [paymentProvider, setPaymentProvider] = useState<ProviderType>(
    user?.paymentProvider === 'MTN_MOMO' ? 'MTN_MOMO' : 'ORANGE_MONEY'
  );
  const [accountNumber, setAccountNumber] = useState<string>(() =>
    strip245(user?.paymentAccountNumber || user?.phone)
  );
  const [isSavingPayment, setIsSavingPayment] = useState(false);

  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isLangModalOpen, setIsLangModalOpen] = useState(false);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [voiceLang, setVoiceLang] = useState<PassengerVoiceLang>('auto');

  useEffect(() => {
    getPassengerVoiceLang().then((v) => {
      if (isMountedRef.current) setVoiceLang(v);
    });
  }, []);

  const syncProfile = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    try {
      await refreshPassengerProfile();
    } finally {
      if (isMountedRef.current) setRefreshing(false);
    }
  }, [refreshPassengerProfile]);

  useEffect(() => {
    isMountedRef.current = true;
    syncProfile(false);

    if (socket) {
      const onWalletUpdated = (payload: any) => {
        if (!isMountedRef.current) return;
        if (payload?.walletBalance !== undefined) {
          updateUserContext({ walletBalance: Number(payload.walletBalance) });
        }
        syncProfile(false);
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
  }, [syncProfile, updateUserContext]);

  useFocusEffect(
    useCallback(() => {
      syncProfile(false);
    }, [syncProfile])
  );

  useEffect(() => {
    if (user?.fullName && !fullName) setFullName(user.fullName);
    if (user?.email && !email) setEmail(user.email);
    if (user?.paymentProvider === 'ORANGE_MONEY' || user?.paymentProvider === 'MTN_MOMO') {
      setPaymentProvider(user.paymentProvider);
    }
    if (user?.paymentAccountNumber) {
      setAccountNumber(strip245(user.paymentAccountNumber));
    }
  }, [user?.fullName, user?.email, user?.paymentProvider, user?.paymentAccountNumber]);

  async function handlePickImage() {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        t('permission_needed', 'Permissão necessária'),
        t('photo_permission_msg', 'Precisamos de acesso às suas fotos para alterar o avatar.')
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      setSelectedImage(result.assets[0].uri);
    }
  }

  async function handleShareApp() {
    try {
      await Share.share({
        message:
          '🚕 Viaje rápido e com segurança em Bissau com a Nô Bai 245! Baixe o app agora: https://nobai245.com/baixar',
      });
    } catch {}
  }

  function handleDeleteAccount() {
    Alert.alert(
      t('delete_account_title', 'Excluir Conta'),
      t(
        'delete_account_confirm',
        'Tem certeza de que deseja excluir sua conta? Esta ação é permanente e você perderá seu histórico e dados salvos.'
      ),
      [
        { text: t('back_btn', 'Cancelar'), style: 'cancel' },
        {
          text: t('delete_permanently', 'Excluir definitivamente'),
          style: 'destructive',
          onPress: async () => {
            try {
              await api.delete('/passengers/me');
              Alert.alert(
                t('account_deleted', 'Conta excluída'),
                t('account_deleted_msg', 'Sua conta foi removida com sucesso.')
              );
              signOut();
            } catch (error: any) {
              if (!isMountedRef.current) return;
              Alert.alert(
                t('error_title', 'Erro'),
                error?.response?.data?.error ||
                  error?.response?.data?.message ||
                  t('delete_account_error', 'Não foi possível excluir a conta. Tente novamente mais tarde.')
              );
            }
          },
        },
      ]
    );
  }

  async function handleSaveProfileInfo() {
    if (!fullName.trim()) {
      return Alert.alert(
        t('warning_title', 'Atenção'),
        t('inform_full_name', 'Informe seu nome completo.')
      );
    }
    Keyboard.dismiss();
    setIsSavingProfile(true);

    try {
      const formData = new FormData();
      formData.append('fullName', fullName.trim());
      if (email.trim()) formData.append('email', email.trim().toLowerCase());

      if (selectedImage) {
        const filename = selectedImage.split('/').pop() || 'avatar.jpg';
        const match = /\.(\w+)$/.exec(filename);
        const ext = match ? match[1].toLowerCase() : 'jpg';
        const type = ext === 'png' ? 'image/png' : 'image/jpeg';
        const formattedUri =
          Platform.OS === 'android' ? selectedImage : selectedImage.replace('file://', '');

        formData.append('profilePicture', {
          uri: formattedUri,
          name: filename,
          type,
        } as any);

        formData.append('avatar', {
          uri: formattedUri,
          name: filename,
          type,
        } as any);
      }

      const response = await api.put('/passengers/me', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const updatedPassenger = response.data?.passenger || response.data?.user;
      if (updatedPassenger && updateUserContext) {
        updateUserContext(updatedPassenger);
      }

      if (isMountedRef.current) {
        setSelectedImage(null);
        setImageTimestamp(Date.now());
      }

      Alert.alert(t('success', 'Sucesso ✅'), t('data_updated', 'Seus dados foram atualizados!'));
    } catch (error: any) {
      if (!isMountedRef.current) return;
      Alert.alert(
        t('error_title', 'Erro'),
        error?.response?.data?.error ||
          error?.response?.data?.message ||
          t('update_profile_error', 'Não foi possível atualizar seus dados pessoais.')
      );
    } finally {
      if (isMountedRef.current) setIsSavingProfile(false);
    }
  }

  async function handleSavePaymentInfo() {
    Keyboard.dismiss();
    const clean9 = strip245(accountNumber);

    if (clean9.length !== 9) {
      return Alert.alert(
        'Número Inválido',
        'Informe um número Mobile Money válido de 9 dígitos da Guiné-Bissau.'
      );
    }
    if (paymentProvider === 'ORANGE_MONEY' && !clean9.startsWith('95')) {
      return Alert.alert('Operadora Incompatível', 'Números Orange Money começam com 95.');
    }
    if (paymentProvider === 'MTN_MOMO' && !clean9.startsWith('96') && !clean9.startsWith('97')) {
      return Alert.alert('Operadora Incompatível', 'Números Telecel (antigo MTN) começam com 96 ou 97.');
    }

    setIsSavingPayment(true);
    try {
      await api.put('/passengers/payment-method', {
        paymentProvider,
        paymentAccountNumber: `245${clean9}`,
      });

      updateUserContext({
        paymentProvider,
        paymentAccountNumber: `245${clean9}`,
      });
      await refreshPassengerProfile();

      Alert.alert(
        'Pagamento Atualizado ✅',
        `Conta ${paymentProvider === 'ORANGE_MONEY' ? 'Orange Money' : 'Telecel / MTN'} (+245 ${clean9}) salva como padrão!`
      );
    } catch (error: any) {
      if (!isMountedRef.current) return;
      Alert.alert(
        t('error_title', 'Erro'),
        error?.response?.data?.error ||
          t('payment_update_error', 'Não foi possível salvar as informações de pagamento.')
      );
    } finally {
      if (isMountedRef.current) setIsSavingPayment(false);
    }
  }

  const handleSelectLanguage = (code: string) => {
    changeLanguage(code);
    setIsLangModalOpen(false);
  };

  const handleSelectVoiceLanguage = async (code: PassengerVoiceLang) => {
    setVoiceLang(code);
    await setPassengerVoiceLang(code);
    if (code !== 'off') {
      testPassengerVoiceSample(code).catch(() => {});
    }
  };

  const normalizedLang = i18n.language === 'gnb' ? 'cri' : i18n.language;
  const currentLang = LANGUAGES.find((l) => l.code === normalizedLang) || LANGUAGES[0];
  const currentVoiceLang = VOICE_LANGUAGES.find((v) => v.code === voiceLang) || VOICE_LANGUAGES[0];
  const avatarUri = selectedImage || formatPhotoUrl(user?.profilePicture, imageTimestamp);
  const walletBalance = Math.round(Number(user?.walletBalance || 0));
  const topPad = Math.max(
    (insets?.top || 0) + 8,
    Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 8 : 16
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#060B14" translucent />

      {/* HERO HEADER LUXURY */}
      <View style={[styles.heroHeader, { paddingTop: topPad }]}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.headerIconBtn} activeOpacity={0.75}>
            <Ionicons name="arrow-back" size={21} color="#F8FAFC" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('my_profile', 'Meu Perfil')}</Text>
          <TouchableOpacity onPress={() => syncProfile(true)} style={styles.headerIconBtn} activeOpacity={0.75}>
            <Ionicons name="refresh" size={19} color="#FACC15" />
          </TouchableOpacity>
        </View>

        <View style={styles.avatarContainer}>
          <TouchableOpacity activeOpacity={0.85} onPress={handlePickImage} style={styles.avatarWrapper}>
            <View style={styles.avatarGlowRing}>
              {avatarUri ? (
                <Image source={{ uri: avatarUri }} style={styles.avatarImage} />
              ) : (
                <View style={styles.avatarFallback}>
                  <Ionicons name="person" size={42} color="#94A3B8" />
                </View>
              )}
            </View>
            <View style={styles.cameraBadge}>
              <Ionicons name="camera" size={14} color="#0B1220" />
            </View>
          </TouchableOpacity>

          <Text style={styles.userName}>{user?.fullName || t('passenger', 'Passageiro')}</Text>
          <Text style={styles.userPhone}>{user?.phone || ''}</Text>

          <View style={styles.ratingBadgeContainer}>
            <Ionicons name="star" size={13} color="#FACC15" />
            <Text style={styles.ratingText}>{Number(user?.ratingAverage || 5.0).toFixed(1)}</Text>
            <Text style={styles.ratingSubtext}>• {t('vip_passenger', 'Passageiro Nô Bai')}</Text>
          </View>
        </View>
      </View>

      {/* FOLHA DE CONTEÚDO */}
      <View style={styles.contentSheet}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <ScrollView
              style={styles.content}
              contentContainerStyle={{ paddingBottom: Math.max((insets?.bottom || 0) + 28, 36) }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => syncProfile(true)}
                  colors={['#111A2E', '#0C1424']}
                />
              }
            >
              {/* WALLET CARD */}
              <TouchableOpacity activeOpacity={0.9} onPress={() => navigation.navigate('Wallet')}>
                <LinearGradient
                  colors={['#111A2E', '#0C1424']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.walletCardGradient}
                >
                  <View style={styles.walletCardHeader}>
                    <View style={styles.walletIconCircle}>
                      <Ionicons name="wallet" size={20} color="#FACC15" />
                    </View>
                    <View style={styles.walletChipBadge}>
                      <Ionicons name="sparkles" size={12} color="#FACC15" style={{ marginRight: 4 }} />
                      <Text style={styles.walletChipText}>NÔ BAI WALLET</Text>
                    </View>
                  </View>

                  <View style={{ marginTop: 12 }}>
                    <Text style={styles.walletLabel}>{t('wallet_balance', 'Saldo Disponível')}</Text>
                    <Text style={styles.walletValue}>
                      {walletBalance.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}{' '}
                      <Text style={styles.walletCurrency}>XOF</Text>
                    </Text>
                  </View>

                  <View style={styles.walletFooterRow}>
                    <Text style={styles.walletFooterText}>{t('recharge_card_cta', 'Recarregar Saldo & Ver Extrato')}</Text>
                    <Ionicons name="chevron-forward" size={18} color="#FACC15" />
                  </View>
                </LinearGradient>
              </TouchableOpacity>

              {/* IDIOMA DO APLICATIVO */}
              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={() => setIsLangModalOpen(true)}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#1E1B4B' }]}>
                    <Ionicons name="language" size={20} color="#A5B4FC" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuRowTitle}>{t('select_language', 'Idioma do aplicativo')}</Text>
                    <Text style={styles.menuRowSubtext}>
                      {currentLang.flag}  {currentLang.label}
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              {/* IDIOMA DO ASSISTENTE DE VOZ */}
              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={() => setIsVoiceModalOpen(true)}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#0E2421' }]}>
                    <Ionicons name="volume-high" size={20} color="#34D399" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuRowTitle}>{t('voice_assistant_title', 'Assistente de Voz')}</Text>
                    <Text style={styles.menuRowSubtext}>
                      {currentVoiceLang.flag}  {t(currentVoiceLang.labelKey, currentVoiceLang.fallback)}
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              {/* DADOS PESSOAIS */}
              <Text style={styles.sectionTitle}>{t('edit_personal_data', 'Dados Pessoais')}</Text>
              <View style={styles.formCard}>
                <Text style={styles.inputLabel}>{t('full_name', 'Nome Completo')}</Text>
                <View style={styles.inputContainer}>
                  <Ionicons name="person-outline" size={18} color="#94A3B8" />
                  <TextInput
                    style={styles.input}
                    value={fullName}
                    onChangeText={setFullName}
                    editable={!isSavingProfile}
                    placeholderTextColor="#94A3B8"
                  />
                </View>

                <Text style={styles.inputLabel}>{t('email_label', 'E-mail')}</Text>
                <View style={styles.inputContainer}>
                  <Ionicons name="mail-outline" size={18} color="#94A3B8" />
                  <TextInput
                    style={styles.input}
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    placeholder={t('email_placeholder', 'seu@email.com')}
                    placeholderTextColor="#94A3B8"
                    editable={!isSavingProfile}
                  />
                </View>

                <Text style={styles.inputLabel}>{t('phone_unalterable', 'Telefone de Conta (Protegido)')}</Text>
                <View style={[styles.inputContainer, styles.disabledInputContainer]}>
                  <Ionicons name="call-outline" size={18} color="#94A3B8" />
                  <TextInput
                    style={[styles.input, styles.disabledInput]}
                    value={user?.phone || ''}
                    editable={false}
                  />
                  <Ionicons name="lock-closed" size={15} color="#94A3B8" />
                </View>

                <TouchableOpacity
                  style={[styles.primarySaveButton, isSavingProfile && styles.buttonDisabled]}
                  onPress={handleSaveProfileInfo}
                  disabled={isSavingProfile}
                  activeOpacity={0.85}
                >
                  {isSavingProfile ? (
                    <ActivityIndicator color="#0B1220" />
                  ) : (
                    <Text style={styles.primarySaveButtonText}>
                      {t('save_personal_data', 'Atualizar Dados Pessoais')}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* CONFIGURAR MOBILE MONEY PADRÃO (ATIVO E SINCRONIZADO) */}
              <Text style={styles.sectionTitle}>{t('setup_payment', 'Conta Mobile Money Padrão')}</Text>
              <View style={styles.formCard}>
                <Text style={styles.paymentHelperText}>
                  Selecione sua operadora preferida na Guiné-Bissau para recargas rápidas e pagamentos digitais:
                </Text>

                <View style={styles.providerContainer}>
                  <TouchableOpacity
                    style={[
                      styles.providerSquareButton,
                      paymentProvider === 'ORANGE_MONEY' && {
                        borderColor: '#FF7900',
                        backgroundColor: '#26170E',
                      },
                    ]}
                    onPress={() => setPaymentProvider('ORANGE_MONEY')}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="phone-portrait"
                      size={22}
                      color={paymentProvider === 'ORANGE_MONEY' ? '#FF7900' : '#94A3B8'}
                      style={{ marginBottom: 4 }}
                    />
                    <Text style={styles.providerSquareText}>Orange Money</Text>
                    <Text style={styles.providerPrefixHint}>{t('prefix_95', 'Prefixo 95')}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.providerSquareButton,
                      paymentProvider === 'MTN_MOMO' && {
                        borderColor: '#FACC15',
                        backgroundColor: '#241D0F',
                      },
                    ]}
                    onPress={() => setPaymentProvider('MTN_MOMO')}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="wallet"
                      size={22}
                      color={paymentProvider === 'MTN_MOMO' ? '#FACC15' : '#94A3B8'}
                      style={{ marginBottom: 4 }}
                    />
                    <Text style={styles.providerSquareText}>Telecel / MTN</Text>
                    <Text style={styles.providerPrefixHint}>{t('prefixes_96_97', 'Prefixos 96 ou 97')}</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.inputLabel}>
                  Número {paymentProvider === 'ORANGE_MONEY' ? 'Orange Money (95...)' : 'Telecel / MTN (96 ou 97...)'}
                </Text>
                <View style={styles.inputContainer}>
                  <Text style={styles.countryPrefix}>🇬🇼 +245</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="number-pad"
                    value={accountNumber}
                    onChangeText={(v) => setAccountNumber(v.replace(/\D/g, '').replace(/^245/, '').slice(0, 9))}
                    maxLength={9}
                    placeholder={paymentProvider === 'ORANGE_MONEY' ? '955000000' : '966000000'}
                    placeholderTextColor="#94A3B8"
                    editable={!isSavingPayment}
                  />
                </View>

                <TouchableOpacity
                  style={[styles.primarySaveButton, isSavingPayment && styles.buttonDisabled]}
                  onPress={handleSavePaymentInfo}
                  disabled={isSavingPayment}
                  activeOpacity={0.85}
                >
                  {isSavingPayment ? (
                    <ActivityIndicator color="#0B1220" />
                  ) : (
                    <Text style={styles.primarySaveButtonText}>
                      {t('save_payment', 'Salvar Conta Mobile Money')}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* NAVEGAÇÃO & SEGURANÇA */}
              <Text style={styles.sectionTitle}>{t('security_and_support', 'Vantagens, Segurança e Suporte')}</Text>

              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={() => navigation.navigate('Rewards')}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#241D0F' }]}>
                    <Ionicons name="gift" size={20} color="#FACC15" />
                  </View>
                  <Text style={styles.menuRowTitle}>{t('points_and_rewards', 'Pontos & Recompensas')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={handleShareApp}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#0E2421' }]}>
                    <Ionicons name="share-social" size={20} color="#34D399" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuRowTitle}>{t('share_app', 'Convidar Amigos')}</Text>
                    <Text style={styles.menuRowSubtext}>{t('share_app_sub', 'Compartilhar link da Nô Bai 245')}</Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={() => navigation.navigate('SafetyCenter')}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#0E2421' }]}>
                    <Ionicons name="shield-checkmark" size={20} color="#34D399" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuRowTitle}>Central de Segurança & Contatos</Text>
                    <Text style={{ fontSize: 11.5, color: '#94A3B8', marginTop: 1 }}>Contatos de confiança, PIN duplo e emergência 112</Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={() => navigation.navigate('Notifications')}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#241D0F' }]}>
                    <Ionicons name="notifications" size={20} color="#FACC15" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuRowTitle}>Comunicados e Avisos</Text>
                    <Text style={{ fontSize: 11.5, color: '#94A3B8', marginTop: 1 }}>Histórico de mensagens e novidades</Text>
                  </View>
                </View>
                {unreadNotifs > 0 && (
                  <View style={{ backgroundColor: '#EF4444', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2, marginRight: 6 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>{unreadNotifs > 99 ? '99+' : unreadNotifs}</Text>
                  </View>
                )}
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.navigate('RentalsPassenger')}
                activeOpacity={0.85}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: '#241D0F',
                  borderWidth: 1.2,
                  borderColor: 'rgba(250, 204, 21, 0.55)',
                  borderRadius: 14,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  marginTop: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                  <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(250, 204, 21, 0.2)', alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                    <Ionicons name="key" size={18} color="#FACC15" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: '#F8FAFC' }}>Aluguel de Veículos</Text>
                    <Text style={{ fontSize: 11.5, color: '#CBD5E1' }}>Escolha o carro, negocie e reserve</Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="chevron-forward" size={18} color="#FACC15" />
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={() => navigation.navigate('RideHistory')}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#1E1B4B' }]}>
                    <Ionicons name="time" size={20} color="#A5B4FC" />
                  </View>
                  <Text style={styles.menuRowTitle}>{t('my_rides', 'Minhas Corridas')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={() => navigation.navigate('HelpCenter')}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#0E2421' }]}>
                    <Ionicons name="help-buoy" size={20} color="#34D399" />
                  </View>
                  <Text style={styles.menuRowTitle}>{t('help_center', 'Central de Ajuda')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuRowCard}
                activeOpacity={0.8}
                onPress={() => setIsPrivacyModalOpen(true)}
              >
                <View style={styles.menuRowLeft}>
                  <View style={[styles.iconBox, { backgroundColor: '#0C1A28' }]}>
                    <Ionicons name="document-text" size={20} color="#38BDF8" />
                  </View>
                  <Text style={styles.menuRowTitle}>
                    {t('privacy_policy', 'Termos & Políticas de Privacidade')}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
              </TouchableOpacity>

              {/* ENCERRAMENTO */}
              <View style={{ marginTop: 14, gap: 8 }}>
                <TouchableOpacity style={styles.logoutButton} activeOpacity={0.85} onPress={signOut}>
                  <Ionicons name="log-out-outline" size={20} color="#F87171" style={{ marginRight: 8 }} />
                  <Text style={styles.logoutButtonText}>{t('logout', 'Sair da Conta')}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.deleteAccountButton}
                  activeOpacity={0.7}
                  onPress={handleDeleteAccount}
                >
                  <Ionicons name="trash-outline" size={16} color="#94A3B8" style={{ marginRight: 6 }} />
                  <Text style={styles.deleteAccountButtonText}>
                    {t('delete_my_account', 'Excluir minha conta permanentemente')}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </TouchableWithoutFeedback>
        </KeyboardAvoidingView>
      </View>

      <PrivacyPolicyModal
        visible={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
      />

      {/* MODAL DE IDIOMA DO ASSISTENTE DE VOZ */}
      <Modal
        visible={isVoiceModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsVoiceModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.langModalContainer}>
            <View style={styles.langModalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.langModalTitle}>{t('voice_assistant_title', 'Assistente de Voz')}</Text>
                <Text style={{ fontSize: 12, color: '#94A3B8', marginTop: 2 }}>
                  {t('voice_assistant_sub', 'Escolha o idioma das instruções por áudio')}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsVoiceModalOpen(false)} style={styles.modalCloseIcon}>
                <Ionicons name="close" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 390 }} showsVerticalScrollIndicator={false}>
              {VOICE_LANGUAGES.map((vLang) => (
                <TouchableOpacity
                  key={vLang.code}
                  style={[styles.langOption, voiceLang === vLang.code && styles.langOptionActive]}
                  onPress={() => handleSelectVoiceLanguage(vLang.code)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.langOptionText}>
                    {vLang.flag}   {t(vLang.labelKey, vLang.fallback)}
                  </Text>
                  {voiceLang === vLang.code && (
                    <Ionicons name="checkmark-circle" size={22} color="#34D399" />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
            {voiceLang !== 'off' && (
              <TouchableOpacity
                style={[styles.primarySaveButton, { marginTop: 12 }]}
                onPress={() => testPassengerVoiceSample(voiceLang)}
                activeOpacity={0.85}
              >
                <Text style={styles.primarySaveButtonText}>
                  🔊 {t('test_voice_btn', 'Testar Voz')}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      {/* MODAL DE IDIOMAS */}
      <Modal
        visible={isLangModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsLangModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.langModalContainer}>
            <View style={styles.langModalHeader}>
              <Text style={styles.langModalTitle}>{t('select_language', 'Selecione o Idioma')}</Text>
              <TouchableOpacity onPress={() => setIsLangModalOpen(false)} style={styles.modalCloseIcon}>
                <Ionicons name="close" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>
            {LANGUAGES.map((lang) => (
              <TouchableOpacity
                key={lang.code}
                style={[styles.langOption, i18n.language === lang.code && styles.langOptionActive]}
                onPress={() => handleSelectLanguage(lang.code)}
                activeOpacity={0.7}
              >
                <Text style={styles.langOptionText}>
                  {lang.flag}   {lang.label}
                </Text>
                {i18n.language === lang.code && (
                  <Ionicons name="checkmark-circle" size={22} color="#FACC15" />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060B14' },
  heroHeader: { paddingHorizontal: 20, paddingBottom: 22, backgroundColor: '#060B14' },
  headerTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#162238', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.22)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#F8FAFC' },
  avatarContainer: { alignItems: 'center', marginTop: 14 },
  avatarWrapper: { position: 'relative', marginBottom: 10 },
  avatarGlowRing: {
    padding: 3,
    borderRadius: 52,
    backgroundColor: '#0C1424',
    borderWidth: 2,
    borderColor: '#FACC15',
  },
  avatarFallback: {
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: '#111A2E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarImage: { width: 86, height: 86, borderRadius: 43, backgroundColor: '#111A2E' },
  cameraBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    backgroundColor: '#FACC15',
    padding: 7,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#060B14',
  },
  userName: { fontSize: 19, fontWeight: '900', color: '#F8FAFC' },
  userPhone: { fontSize: 13, color: '#94A3B8', fontWeight: '600', marginTop: 2 },
  ratingBadgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(250, 204, 21, 0.14)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    marginTop: 8,
    gap: 5,
  },
  ratingText: { color: '#FACC15', fontWeight: '800', fontSize: 13 },
  ratingSubtext: { color: '#CBD5E1', fontSize: 12, fontWeight: '600' },
  contentSheet: {
    flex: 1,
    backgroundColor: '#0C1424', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.16)',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    overflow: 'hidden',
  },
  content: { flex: 1, paddingHorizontal: 18, paddingTop: 18 },
  walletCardGradient: {
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.35)',
  },
  walletCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  walletIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(250, 204, 21, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  walletChipBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(250, 204, 21, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
  },
  walletChipText: { color: '#FACC15', fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  walletLabel: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  walletValue: { color: '#F8FAFC', fontSize: 28, fontWeight: '900', marginTop: 2 },
  walletCurrency: { color: '#FACC15', fontSize: 15, fontWeight: '800' },
  walletFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
  },
  walletFooterText: { color: '#FACC15', fontWeight: '800', fontSize: 13 },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#CBD5E1', marginBottom: 10, marginTop: 6 },
  formCard: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    marginBottom: 18,
  },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#94A3B8', marginBottom: 6, marginTop: 6 },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0C1424',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    paddingHorizontal: 12,
    height: 46,
    marginBottom: 8,
    gap: 8,
  },
  disabledInputContainer: { backgroundColor: '#0C1424', borderColor: 'rgba(148, 163, 184, 0.14)' },
  input: { flex: 1, fontSize: 14, fontWeight: '700', color: '#F8FAFC' },
  disabledInput: { color: '#94A3B8' },
  countryPrefix: { color: '#F8FAFC', fontSize: 13, fontWeight: '800' },
  primarySaveButton: {
    backgroundColor: '#FACC15',
    height: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  primarySaveButtonText: { color: '#0B1220', fontSize: 14, fontWeight: '900' },
  buttonDisabled: { opacity: 0.65 },
  paymentHelperText: { color: '#94A3B8', fontSize: 12, lineHeight: 17, marginBottom: 10 },
  providerContainer: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  providerSquareButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    backgroundColor: '#0C1424',
  },
  providerSquareText: { color: '#F8FAFC', fontSize: 13, fontWeight: '800' },
  providerPrefixHint: { color: '#94A3B8', fontSize: 11, fontWeight: '600', marginTop: 2 },
  menuRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#111A2E',
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    marginBottom: 10,
  },
  menuRowLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 12 },
  iconBox: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  menuRowTitle: { fontSize: 14, fontWeight: '700', color: '#F8FAFC' },
  menuRowSubtext: { fontSize: 12, color: '#94A3B8', fontWeight: '600', marginTop: 2 },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#26141A', borderWidth: 1, borderColor: 'rgba(248, 113, 113, 0.45)',
    height: 48,
    borderRadius: 14,
  },
  logoutButtonText: { color: '#F87171', fontSize: 14, fontWeight: '800' },
  deleteAccountButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  deleteAccountButtonText: { color: '#94A3B8', fontSize: 12, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 11, 20, 0.78)',
    justifyContent: 'flex-end',
  },
  langModalContainer: {
    backgroundColor: '#111A2E', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.22)',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  langModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  langModalTitle: { fontSize: 17, fontWeight: '900', color: '#F8FAFC' },
  modalCloseIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#162238',
    justifyContent: 'center',
    alignItems: 'center',
  },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#0C1424',
    marginBottom: 8,
  },
  langOptionActive: {
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: '#FACC15',
  },
  langOptionText: { fontSize: 14, fontWeight: '700', color: '#F8FAFC' },
});
