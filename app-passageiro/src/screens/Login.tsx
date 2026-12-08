import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  ScrollView,
  Platform,
  StatusBar,
  Animated,
  TouchableWithoutFeedback,
  Keyboard,
  KeyboardAvoidingView,
  BackHandler,
  Modal,
  Easing,
  Image,
} from 'react-native';

// 🎯 CHAVE DA APRESENTAÇÃO OFICIAL: mude para false após o evento para ocultar a tela de boas-vindas
const ENABLE_PRESENTATION_WELCOME = false;
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

export function Login() {
  // Estados de Autenticação (Apenas Telefone)
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  // Estados de UI & Modal
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'phone' | 'password' | null>(null);
  const [isForgotModalVisible, setForgotModalVisible] = useState(false);
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(ENABLE_PRESENTATION_WELCOME);

  // Monitor Dinâmico da Altura do Teclado
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Animações 3D nativas (60fps)
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(32)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;
  const spinAnim = useRef(new Animated.Value(0)).current;
  const reverseSpinAnim = useRef(new Animated.Value(0)).current;
  const orbAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;

  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { signIn } = useAuth();
  const { t, i18n } = useTranslation();

  const cycleLoginLanguage = () => {
    const order = ['pt', 'cri', 'fr', 'en', 'es', 'ru'];
    const current = i18n.language === 'gnb' ? 'cri' : (i18n.language || 'pt');
    const next = order[(order.indexOf(current) + 1) % order.length];
    i18n.changeLanguage(next);
  };

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 650,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 0,
        tension: 48,
        friction: 8,
        useNativeDriver: true,
      }),
    ]).start();

    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, {
          toValue: 1,
          duration: 2400,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: 2400,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    const spinLoop = Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 11500,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    const reverseSpinLoop = Animated.loop(
      Animated.timing(reverseSpinAnim, {
        toValue: 1,
        duration: 15500,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    const orbLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(orbAnim, {
          toValue: 1,
          duration: 4200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(orbAnim, {
          toValue: 0,
          duration: 4200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1500,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }),
      ])
    );

    const shimmerLoop = Animated.loop(
      Animated.sequence([
        Animated.delay(1400),
        Animated.timing(shimmerAnim, {
          toValue: 1,
          duration: 1350,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(shimmerAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );

    floatLoop.start();
    spinLoop.start();
    reverseSpinLoop.start();
    orbLoop.start();
    pulseLoop.start();
    shimmerLoop.start();

    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isForgotModalVisible) {
        Keyboard.dismiss();
        setForgotModalVisible(false);
        return true;
      }
      return false;
    });

    return () => {
      showSub.remove();
      hideSub.remove();
      backSub.remove();
      floatLoop.stop();
      spinLoop.stop();
      reverseSpinLoop.stop();
      orbLoop.stop();
      pulseLoop.stop();
      shimmerLoop.stop();
    };
  }, [isForgotModalVisible]);

  // ==========================================
  // FUNÇÃO DE LOGIN PADRÃO (POR TELEFONE)
  // ==========================================
  async function handleLogin() {
    const cleanPhone = phone.replace(/[^0-9]/g, '');

    if (!cleanPhone) {
      return Alert.alert(
        t('warning_title', 'Atenção ⚠️'),
        t('login_fill_phone', 'Digite seu número de telefone.')
      );
    }
    if (!password) {
      return Alert.alert(
        t('warning_title', 'Atenção ⚠️'),
        t('login_fill_password', 'Digite sua senha.')
      );
    }

    setLoading(true);
    try {
      const payload = { phone: `+245${cleanPhone}`, password };

      const response = await api.post('/passengers/login', payload);
      const { accessToken, refreshToken, passenger } = response.data;

      await signIn(passenger, accessToken, refreshToken);
      navigation.replace('Home');
    } catch (error: any) {
      const errorMessage =
        error.response?.data?.error ||
        error.response?.data?.message ||
        t('server_error_msg', 'Erro no servidor. Verifique suas credenciais.');
      Alert.alert(t('error_title', 'Falha no Acesso'), errorMessage);
    } finally {
      setLoading(false);
    }
  }

  // ==========================================
  // RECUPERAÇÃO DE SENHA (CONECTADO À TELA FORGOTPASSWORD)
  // ==========================================
  async function handleRecoverPassword() {
    const cleanRecoveryPhone = recoveryPhone.replace(/[^0-9]/g, '');

    if (cleanRecoveryPhone.length !== 9) {
      return Alert.alert(
        t('warning_title', 'Atenção ⚠️'),
        'Informe um número de telefone válido com 9 dígitos.'
      );
    }

    setRecoveryLoading(true);
    try {
      const payload = { phone: `+245${cleanRecoveryPhone}` };

      await api.post('/passengers/forgot-password', payload);

      Alert.alert(
        t('success_title', 'Código Enviado! ✉️'),
        'Enviamos o código de verificação por SMS para o seu telefone.',
        [
          {
            text: 'Digitar Código ➔',
            onPress: () => {
              setForgotModalVisible(false);
              navigation.navigate('ForgotPassword', { initialPhone: cleanRecoveryPhone });
              setRecoveryPhone('');
            },
          },
        ]
      );
    } catch (error: any) {
      const errorMessage =
        error.response?.data?.error ||
        error.response?.data?.message ||
        t('server_error_msg', 'Erro ao processar solicitação.');
      Alert.alert(t('error_title', 'Erro'), errorMessage);
    } finally {
      setRecoveryLoading(false);
    }
  }

  const logoTranslateY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -7],
  });

  const logoRotateY = floatAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['-6deg', '0deg', '6deg'],
  });

  const outerRingRotate = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const innerRingRotate = reverseSpinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['360deg', '0deg'],
  });

  const orbScale = orbAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.14],
  });

  const orbShiftY = orbAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -18],
  });

  const radarRingScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.8, 2.2],
  });

  const radarRingOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.75, 0],
  });

  const shimmerTranslateX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-180, 360],
  });

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#020617" translucent />

      {/* CAMADAS VOLUMÉTRICAS 3D */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.backgroundBlob1,
          { transform: [{ scale: orbScale }, { translateY: orbShiftY }] },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.backgroundBlob2,
          { transform: [{ scale: orbScale }] },
        ]}
      />
      <View pointerEvents="none" style={styles.backgroundBlob3} />

      {/* GRADE HORIZONTE 3D */}
      <View pointerEvents="none" style={styles.horizonGrid}>
        <View style={styles.gridLineH} />
        <View style={styles.gridLineH} />
        <View style={styles.gridLineH} />
        <View style={styles.gridLineH} />
      </View>

      {/* BARRA SUPERIOR FLUTUANTE */}
      <View style={styles.topFloatingBar}>
        <View style={styles.telemetryChip}>
          <View style={styles.radarDotWrapper}>
            <Animated.View
              style={[
                styles.radarDotWave,
                {
                  transform: [{ scale: radarRingScale }],
                  opacity: radarRingOpacity,
                },
              ]}
            />
            <View style={styles.radarDotCore} />
          </View>
          <Text style={styles.telemetryChipText}>MOBILIDADE 24/7 • BISSAU</Text>
        </View>

        <TouchableOpacity
          onPress={cycleLoginLanguage}
          activeOpacity={0.85}
          style={styles.langPill}
        >
          <Ionicons name="globe-outline" size={14} color="#FACC15" />
          <Text style={styles.langPillText}>
            {(i18n.language === 'gnb' ? 'CRI' : (i18n.language || 'pt')).toUpperCase()}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContainer,
          { paddingBottom: keyboardHeight > 0 ? keyboardHeight + 20 : 40 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
          {/* EMBLEMA ORBITAL 3D */}
          <View style={styles.headerDecoration}>
            <View style={styles.orbitalStage}>
              <Animated.View
                style={[
                  styles.orbitalRingOuter,
                  { transform: [{ rotate: outerRingRotate }] },
                ]}
              />
              <Animated.View
                style={[
                  styles.orbitalRingInner,
                  { transform: [{ rotate: innerRingRotate }] },
                ]}
              />
              <Animated.View
                style={[
                  styles.brandBadge,
                  {
                    transform: [
                      { perspective: 900 },
                      { translateY: logoTranslateY },
                      { rotateY: logoRotateY },
                    ],
                  },
                ]}
              >
                <View style={styles.logoSpecularRim} />
                <Image
                  source={require('../../assets/icon.png')}
                  style={styles.logoImage}
                />
              </Animated.View>
            </View>

            <View style={styles.rolePillBadge}>
              <Ionicons name="sparkles" size={12} color="#FACC15" />
              <Text style={styles.rolePillText}>
                {t('brand_subtitle', 'MOBILIDADE PADRÃO ENTERPRISE').toUpperCase()}
              </Text>
            </View>

            <Text style={styles.brandTitle}>
              Nobai<Text style={styles.brandHighlight}>245</Text>
            </Text>
            <Text style={styles.subtitle}>
              Viagens rápidas, seguras e conectadas em tempo real
            </Text>
          </View>

          {/* CARD GLASSMORPHISM 3D */}
          <View style={styles.glassCardOuter}>
            <View style={styles.glassCardTopHighlight} />
            <View style={styles.glassCard}>
              {/* INPUT TELEFONE */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  {t('phone_number_label', 'Número de Telefone')}
                </Text>
                <View
                  style={[
                    styles.inputContainer,
                    focusedField === 'phone' && styles.inputContainerFocused,
                  ]}
                >
                  <View style={styles.prefixContainer}>
                    <Text style={styles.prefixText}>🇬🇼 +245</Text>
                    <View style={styles.prefixDivider} />
                  </View>
                  <TextInput
                    style={styles.input}
                    placeholder="950000000"
                    placeholderTextColor="#64748B"
                    value={phone}
                    onChangeText={(text) => setPhone(text.replace(/[^0-9]/g, ''))}
                    onFocus={() => setFocusedField('phone')}
                    onBlur={() => setFocusedField(null)}
                    keyboardType="phone-pad"
                    maxLength={9}
                  />
                </View>
              </View>

              {/* SENHA */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('password_label', 'Senha')}</Text>
                <View
                  style={[
                    styles.inputContainer,
                    focusedField === 'password' && styles.inputContainerFocused,
                  ]}
                >
                  <Ionicons
                    name="lock-closed-outline"
                    size={20}
                    color={focusedField === 'password' ? '#FACC15' : '#94A3B8'}
                    style={styles.inputIcon}
                  />
                  <TextInput
                    style={styles.input}
                    placeholder={t('password_placeholder', '••••••••')}
                    placeholderTextColor="#64748B"
                    value={password}
                    onChangeText={setPassword}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField(null)}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword(!showPassword)}
                    style={styles.eyeIcon}
                  >
                    <Ionicons
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={22}
                      color="#94A3B8"
                    />
                  </TouchableOpacity>
                </View>
              </View>

              {/* ESQUECEU A SENHA */}
              <TouchableOpacity
                style={styles.forgotPasswordContainer}
                onPress={() => setForgotModalVisible(true)}
                activeOpacity={0.7}
              >
                <Text style={styles.forgotPasswordText}>
                  {t('forgot_password', 'Esqueceu sua senha?')}
                </Text>
              </TouchableOpacity>

              {/* BOTÃO LOGIN COM SHIMMER */}
              <TouchableOpacity
                style={[styles.button, loading && styles.buttonDisabled]}
                onPress={handleLogin}
                disabled={loading}
                activeOpacity={0.85}
              >
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.buttonShimmer,
                    {
                      transform: [
                        { translateX: shimmerTranslateX },
                        { rotate: '22deg' },
                      ],
                    },
                  ]}
                />
                {loading ? (
                  <ActivityIndicator color="#020617" />
                ) : (
                  <View style={styles.buttonContent}>
                    <Text style={styles.buttonText}>
                      {t('login_btn', 'Acessar Conta')}
                    </Text>
                    <Ionicons
                      name="chevron-forward-circle"
                      size={20}
                      color="#020617"
                      style={{ marginLeft: 8 }}
                    />
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* REGISTRO */}
          <TouchableOpacity
            style={styles.linkButton}
            onPress={() => navigation.navigate('Register')}
            activeOpacity={0.7}
          >
            <Text style={styles.linkText}>
              {t('no_account_yet', 'Ainda não faz parte?')}{' '}
              <Text style={styles.linkTextBold}>
                {t('register_now', 'Crie uma conta')}
              </Text>
            </Text>
          </TouchableOpacity>

          <Text style={styles.footerBrandText}>
            🇬🇼 Guiné-Bissau • Plataforma Oficial Nô Bai 245
          </Text>
        </Animated.View>
      </ScrollView>

      {/* OVERLAY INLINE DE RECUPERAÇÃO COM SUPORTE COMPLETO A TECLADO */}
      {isForgotModalVisible && (
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
        >
          <TouchableWithoutFeedback
            onPress={() => {
              Keyboard.dismiss();
              setForgotModalVisible(false);
            }}
          >
            <View style={styles.backdrop} />
          </TouchableWithoutFeedback>
          <View
            style={[
              styles.modalContent,
              {
                maxHeight: '88%',
                paddingBottom: Math.max((insets?.bottom || 0) + 20, 28),
              },
            ]}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              bounces={false}
              contentContainerStyle={{ paddingBottom: 8 }}
            >
              <View style={styles.modalHeader}>
                <View style={styles.modalIconContainer}>
                  <MaterialCommunityIcons name="lock-reset" size={32} color="#EAB308" />
                </View>
                <TouchableOpacity
                  onPress={() => {
                    Keyboard.dismiss();
                    setForgotModalVisible(false);
                  }}
                  style={styles.closeModalButton}
                >
                  <Ionicons name="close" size={24} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              <Text style={styles.modalTitle}>
                {t('recover_password_title', 'Recuperar Senha')}
              </Text>
              <Text style={styles.modalSubtitle}>
                Informe seu número de telefone cadastrado para receber o código OTP de verificação.
              </Text>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  {t('phone_number_label', 'Número de Telefone')}
                </Text>
                <View style={styles.inputContainer}>
                  <View style={styles.prefixContainer}>
                    <Text style={styles.prefixText}>🇬🇼 +245</Text>
                    <View style={styles.prefixDivider} />
                  </View>
                  <TextInput
                    style={styles.input}
                    placeholder="950000000"
                    placeholderTextColor="#64748B"
                    value={recoveryPhone}
                    onChangeText={(text) => setRecoveryPhone(text.replace(/[^0-9]/g, ''))}
                    keyboardType="phone-pad"
                    maxLength={9}
                    autoFocus
                    returnKeyType="send"
                    onSubmitEditing={() => {
                      if (!recoveryLoading) handleRecoverPassword();
                    }}
                  />
                </View>
              </View>

              <TouchableOpacity
                style={[
                  styles.button,
                  recoveryLoading && styles.buttonDisabled,
                  { marginTop: 16, marginBottom: 8 },
                ]}
                onPress={handleRecoverPassword}
                disabled={recoveryLoading}
                activeOpacity={0.85}
              >
                {recoveryLoading ? (
                  <ActivityIndicator color="#020617" />
                ) : (
                  <Text style={styles.buttonText}>
                    {t('send_sms_code', 'Enviar Código SMS')}
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      )}

      {/* MODAL VIP DE BOAS-VINDAS PARA APRESENTAÇÃO OFICIAL */}
      {ENABLE_PRESENTATION_WELCOME && (
        <Modal
          visible={showWelcomeModal}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setShowWelcomeModal(false)}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: 'rgba(2, 6, 23, 0.94)',
              justifyContent: 'center',
              alignItems: 'center',
              paddingHorizontal: 22,
            }}
          >
            <View
              style={{
                width: '100%',
                backgroundColor: '#0A101E',
                borderRadius: 28,
                padding: 24,
                borderWidth: 1.5,
                borderColor: 'rgba(234, 179, 8, 0.45)',
                shadowColor: '#EAB308',
                shadowOffset: { width: 0, height: 12 },
                shadowOpacity: 0.28,
                shadowRadius: 24,
                elevation: 16,
              }}
            >
              <View
                style={{
                  alignSelf: 'center',
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: 'rgba(234, 179, 8, 0.14)',
                  borderWidth: 1,
                  borderColor: 'rgba(234, 179, 8, 0.45)',
                  paddingHorizontal: 12,
                  paddingVertical: 5,
                  borderRadius: 20,
                  marginBottom: 18,
                  gap: 6,
                }}
              >
                <Ionicons name="sparkles" size={13} color="#FACC15" />
                <Text
                  style={{
                    color: '#FACC15',
                    fontSize: 10,
                    fontWeight: '900',
                    letterSpacing: 0.9,
                  }}
                >
                  APRESENTAÇÃO OFICIAL • GUINÉ-BISSAU 🇬🇼
                </Text>
              </View>

              <View
                style={{
                  width: 74,
                  height: 74,
                  borderRadius: 24,
                  backgroundColor: '#EAB308',
                  alignSelf: 'center',
                  justifyContent: 'center',
                  alignItems: 'center',
                  marginBottom: 16,
                  shadowColor: '#EAB308',
                  shadowOffset: { width: 0, height: 8 },
                  shadowOpacity: 0.45,
                  shadowRadius: 14,
                  elevation: 10,
                }}
              >
                <Ionicons name="car-sport" size={40} color="#020617" />
              </View>

              <Text
                style={{
                  color: '#FFFFFF',
                  fontSize: 24,
                  fontWeight: '900',
                  textAlign: 'center',
                  letterSpacing: -0.4,
                }}
              >
                Bem-vindos ao <Text style={{ color: '#EAB308' }}>Nobai245</Text>
              </Text>

              <Text
                style={{
                  color: '#CBD5E1',
                  fontSize: 13,
                  textAlign: 'center',
                  lineHeight: 20,
                  marginTop: 8,
                  marginBottom: 18,
                }}
              >
                Uma nova era de mobilidade urbana inteligente, segura e conectada em tempo real para Bissau.
              </Text>

              <View style={{ gap: 10, marginBottom: 22 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: 'rgba(4, 9, 22, 0.85)',
                    padding: 11,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.08)',
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 10,
                      backgroundColor: 'rgba(234, 179, 8, 0.16)',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <Ionicons name="navigate" size={17} color="#EAB308" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '800' }}>
                      {t('high_precision_geo', 'Geolocalização de Alta Precisão')}
                    </Text>
                    <Text style={{ color: '#94A3B8', fontSize: 11 }}>
                      {t('high_precision_geo_sub', 'Rastreamento ao vivo e rotas otimizadas')}
                    </Text>
                  </View>
                </View>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: 'rgba(4, 9, 22, 0.85)',
                    padding: 11,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.08)',
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 10,
                      backgroundColor: 'rgba(16, 185, 129, 0.16)',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <Ionicons name="shield-checkmark" size={17} color="#10B981" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '800' }}>
                      {t('safety_verified_drivers', 'Segurança & Motoristas Verificados')}
                    </Text>
                    <Text style={{ color: '#94A3B8', fontSize: 11 }}>
                      {t('safety_verified_drivers_sub', 'PIN noturno, botão SOS e partilha de viagem')}
                    </Text>
                  </View>
                </View>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: 'rgba(4, 9, 22, 0.85)',
                    padding: 11,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.08)',
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 10,
                      backgroundColor: 'rgba(59, 130, 246, 0.16)',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <Ionicons name="flash" size={17} color="#60A5FA" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '800' }}>
                      {t('instant_exec_exp', 'Experiência Executiva Instantânea')}
                    </Text>
                    <Text style={{ color: '#94A3B8', fontSize: 11 }}>
                      {t('instant_exec_exp_sub', 'Tarifas transparentes e comunicação direta')}
                    </Text>
                  </View>
                </View>
              </View>

              <TouchableOpacity
                style={{
                  backgroundColor: '#EAB308',
                  height: 52,
                  borderRadius: 16,
                  flexDirection: 'row',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: 8,
                  shadowColor: '#EAB308',
                  shadowOffset: { width: 0, height: 6 },
                  shadowOpacity: 0.4,
                  shadowRadius: 12,
                  elevation: 8,
                }}
                activeOpacity={0.85}
                onPress={() => setShowWelcomeModal(false)}
              >
                <Text
                  style={{
                    color: '#020617',
                    fontSize: 15,
                    fontWeight: '900',
                    letterSpacing: 0.3,
                  }}
                >
                  Iniciar Experiência
                </Text>
                <Ionicons name="arrow-forward-circle" size={20} color="#020617" />
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#020617',
  },
  backgroundBlob1: {
    position: 'absolute',
    top: -100,
    right: -60,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: 'rgba(234, 179, 8, 0.2)',
  },
  backgroundBlob2: {
    position: 'absolute',
    bottom: -80,
    left: -90,
    width: 290,
    height: 290,
    borderRadius: 145,
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
  },
  backgroundBlob3: {
    position: 'absolute',
    top: '38%',
    left: -80,
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
  },
  horizonGrid: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 210,
    justifyContent: 'space-between',
    opacity: 0.2,
  },
  gridLineH: {
    height: 1,
    backgroundColor: '#EAB308',
    width: '100%',
  },
  topFloatingBar: {
    position: 'absolute',
    top: Platform.OS === 'android' ? (StatusBar.currentHeight || 28) + 12 : 50,
    left: 18,
    right: 18,
    zIndex: 50,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  telemetryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(10, 16, 30, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    gap: 8,
  },
  radarDotWrapper: {
    width: 12,
    height: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  radarDotWave: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
  },
  radarDotCore: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#34D399',
  },
  telemetryChipText: {
    color: '#FEF08A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(10, 16, 30, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  langPillText: {
    color: '#F8FAFC',
    fontWeight: '800',
    fontSize: 12,
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 30) + 64 : 104,
    paddingBottom: 40,
  },
  headerDecoration: {
    alignItems: 'center',
    marginBottom: 22,
  },
  orbitalStage: {
    width: 112,
    height: 112,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  orbitalRingOuter: {
    position: 'absolute',
    width: 110,
    height: 110,
    borderRadius: 55,
    borderWidth: 1.5,
    borderColor: 'transparent',
    borderTopColor: '#EAB308',
    borderRightColor: 'rgba(16, 185, 129, 0.75)',
  },
  orbitalRingInner: {
    position: 'absolute',
    width: 94,
    height: 94,
    borderRadius: 47,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(250, 204, 21, 0.45)',
  },
  brandBadge: {
    width: 76,
    height: 76,
    borderRadius: 23,
    backgroundColor: 'rgba(234, 179, 8, 0.22)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    shadowColor: '#EAB308',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.48,
    shadowRadius: 18,
    elevation: 12,
    overflow: 'hidden',
  },
  logoSpecularRim: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 1.5,
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
    zIndex: 3,
  },
  logoImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  rolePillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(234, 179, 8, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.35)',
    marginBottom: 8,
  },
  rolePillText: {
    color: '#FACC15',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  brandTitle: {
    fontSize: 33,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.6,
  },
  brandHighlight: {
    color: '#EAB308',
  },
  subtitle: {
    fontSize: 13,
    color: '#94A3B8',
    marginTop: 4,
    fontWeight: '500',
    textAlign: 'center',
  },
  glassCardOuter: {
    borderRadius: 28,
    padding: 1.5,
    backgroundColor: 'rgba(234, 179, 8, 0.32)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 22 },
    shadowOpacity: 0.65,
    shadowRadius: 28,
    elevation: 16,
  },
  glassCardTopHighlight: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 1.5,
    backgroundColor: 'rgba(16, 185, 129, 0.7)',
    zIndex: 5,
    borderRadius: 2,
  },
  glassCard: {
    backgroundColor: 'rgba(10, 16, 30, 0.92)',
    borderRadius: 26.5,
    padding: 22,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#CBD5E1',
    marginBottom: 7,
    marginLeft: 2,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#040916',
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.13)',
    borderRadius: 15,
    paddingHorizontal: 14,
    height: 55,
  },
  inputContainerFocused: {
    borderColor: '#EAB308',
    backgroundColor: '#061024',
  },
  inputIcon: {
    marginRight: 12,
  },
  prefixContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  prefixText: {
    fontSize: 14,
    color: '#FFFFFF',
    fontWeight: '800',
  },
  prefixDivider: {
    height: 22,
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    marginHorizontal: 12,
  },
  input: {
    flex: 1,
    fontSize: 15.5,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  eyeIcon: {
    padding: 6,
  },
  forgotPasswordContainer: {
    alignSelf: 'flex-end',
    marginBottom: 18,
  },
  forgotPasswordText: {
    color: '#38BDF8',
    fontSize: 13.5,
    fontWeight: '700',
  },
  button: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#EAB308',
    height: 55,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.32)',
    shadowColor: '#EAB308',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 8,
  },
  buttonShimmer: {
    position: 'absolute',
    top: -20,
    left: 0,
    width: 48,
    height: 95,
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  buttonText: {
    color: '#020617',
    fontSize: 15.5,
    fontWeight: '900',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  linkButton: {
    marginTop: 20,
    alignItems: 'center',
  },
  linkText: {
    color: '#94A3B8',
    fontSize: 14.5,
  },
  linkTextBold: {
    color: '#34D399',
    fontWeight: '800',
  },
  footerBrandText: {
    marginTop: 16,
    textAlign: 'center',
    color: '#475569',
    fontSize: 11,
    fontWeight: '600',
  },

  modalOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(2, 6, 23, 0.88)',
    justifyContent: 'flex-end',
    zIndex: 999,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  modalContent: {
    backgroundColor: '#0A101E',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.25)',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  modalIconContainer: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: 'rgba(234, 179, 8, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeModalButton: {
    padding: 8,
    backgroundColor: '#040916',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 6,
  },
  modalSubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    lineHeight: 18,
    marginBottom: 18,
  },
});