import React, { useState, useRef, useEffect } from 'react';
import { changeLanguage } from '../services/i18n';
import { useTranslation } from 'react-i18next';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  StatusBar,
  Image,
  Animated,
  Easing,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { Feather, Ionicons } from '@expo/vector-icons';
import { theme } from '../theme/theme';
import { PrivacyPolicyModal } from '../components/PrivacyPolicyModal';

export function Login() {
  const { t, i18n } = useTranslation();
  const cycleLoginLanguage = () => {
    const order = ['pt', 'cri', 'fr', 'en', 'es', 'ru'];
    const current = i18n.language === 'gnb' ? 'cri' : (i18n.language || 'pt');
    const next = order[(order.indexOf(current) + 1) % order.length];
    changeLanguage(next);
  };

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [focusedField, setFocusedField] = useState<'phone' | 'password' | null>(null);

  // Animações 3D nativas (60fps)
  const entranceFade = useRef(new Animated.Value(0)).current;
  const entranceSlide = useRef(new Animated.Value(28)).current;
  const floatAnim = useRef(new Animated.Value(0)).current;
  const spinAnim = useRef(new Animated.Value(0)).current;
  const reverseSpinAnim = useRef(new Animated.Value(0)).current;
  const orbAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;

  const navigation = useNavigation<any>();
  const { signIn } = useAuth();

  useEffect(() => {
    Animated.parallel([
      Animated.timing(entranceFade, {
        toValue: 1,
        duration: 650,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(entranceSlide, {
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
        duration: 11000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    const reverseSpinLoop = Animated.loop(
      Animated.timing(reverseSpinAnim, {
        toValue: 1,
        duration: 15000,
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

    return () => {
      floatLoop.stop();
      spinLoop.stop();
      reverseSpinLoop.stop();
      orbLoop.stop();
      pulseLoop.stop();
      shimmerLoop.stop();
    };
  }, []);

  async function handleLogin() {
    const cleanPhone = phone.replace(/\D/g, '');

    if (!cleanPhone || cleanPhone.length !== 9 || !password) {
      return Alert.alert('Atenção', 'Informe um número de telefone válido (9 dígitos) e sua senha.');
    }

    setLoading(true);
    try {
      const response = await api.post('/drivers/login', {
        phone: `+245${cleanPhone}`,
        password,
      });
      const { accessToken, refreshToken, driver } = response.data;

      // O signIn atualiza o estado global e o Stack.Navigator transita para 'Home' automaticamente
      await signIn(driver, accessToken, refreshToken);
    } catch (error: any) {
      console.log('Erro do Login detalhado:', error?.response?.data || error?.message);

      const errorMessage =
        error.response?.data?.error ||
        error.response?.data?.message ||
        (error.message === 'Network Error'
          ? 'Não foi possível conectar ao servidor. Verifique sua conexão com a internet.'
          : 'Falha de autenticação. Verifique os dados digitados.');

      Alert.alert('Erro no Login', errorMessage);
    } finally {
      setLoading(false);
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

      {/* CAMADAS DE AMBIENTE 3D & ILUMINAÇÃO VOLUMÉTRICA */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.orbEmerald,
          { transform: [{ scale: orbScale }, { translateY: orbShiftY }] },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.orbGold,
          { transform: [{ scale: orbScale }] },
        ]}
      />
      <View pointerEvents="none" style={styles.orbCyan} />

      {/* GRADE HORIZONTE 3D */}
      <View pointerEvents="none" style={styles.horizonGrid}>
        <View style={styles.gridLineH} />
        <View style={styles.gridLineH} />
        <View style={styles.gridLineH} />
        <View style={styles.gridLineH} />
      </View>

      {/* BARRA SUPERIOR FLUTUANTE: TELEMETRIA + IDIOMA */}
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
          <Text style={styles.telemetryChipText}>FROTA ATIVA • BISSAU</Text>
        </View>

        <TouchableOpacity
          onPress={cycleLoginLanguage}
          activeOpacity={0.85}
          style={styles.langPill}
        >
          <Ionicons name="globe-outline" size={14} color="#34D399" />
          <Text style={styles.langPillText}>
            {(i18n.language === 'gnb' ? 'CRI' : (i18n.language || 'pt')).toUpperCase()}
          </Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContainer}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View
            style={{
              opacity: entranceFade,
              transform: [{ translateY: entranceSlide }],
            }}
          >
            {/* EMBLEMA ORBITAL 3D */}
            <View style={styles.heroHeader}>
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
                    styles.logoCube3D,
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
                <Ionicons name="speedometer-outline" size={13} color="#34D399" />
                <Text style={styles.rolePillText}>
                  {t('driver_partner', 'PORTAL OFICIAL DO MOTORISTA').toUpperCase()}
                </Text>
              </View>

              <Text style={styles.appTitle}>
                NÔ BAI <Text style={styles.highlightText}>245</Text>
              </Text>
              <Text style={styles.appSubtitle}>
                {t('enter_credentials_sub', 'Informe seus dados para entrar no sistema')}
              </Text>
            </View>

            {/* CARTÃO GLASSMORPHISM 3D */}
            <View style={styles.glassCardOuter}>
              <View style={styles.glassCardTopHighlight} />
              <View style={styles.formCard}>
                <View style={styles.cardHeaderRow}>
                  <View>
                    <Text style={styles.cardHeaderTitle}>
                      {t('access_account', 'Acessar Conta')}
                    </Text>
                    <Text style={styles.cardHeaderSub}>
                      Conexão criptografada com o Core 245
                    </Text>
                  </View>
                  <View style={styles.securityShieldBadge}>
                    <Ionicons name="shield-checkmark" size={18} color="#10B981" />
                  </View>
                </View>

                <Text style={styles.label}>
                  {t('phone_number_label', 'NÚMERO DE TELEFONE')}
                </Text>
                <View
                  style={[
                    styles.inputContainer,
                    focusedField === 'phone' && styles.inputContainerFocused,
                  ]}
                >
                  <View style={styles.prefixBadge}>
                    <Text style={styles.prefixText}>🇬🇼 +245</Text>
                  </View>
                  <TextInput
                    style={styles.inputFlex}
                    placeholder="Ex: 955800991"
                    placeholderTextColor="#64748B"
                    value={phone}
                    onChangeText={setPhone}
                    onFocus={() => setFocusedField('phone')}
                    onBlur={() => setFocusedField(null)}
                    keyboardType="phone-pad"
                    maxLength={9}
                  />
                </View>

                <Text style={styles.label}>
                  {t('password_label', 'SENHA SEGURA')}
                </Text>
                <View
                  style={[
                    styles.inputContainer,
                    focusedField === 'password' && styles.inputContainerFocused,
                  ]}
                >
                  <Feather
                    name="lock"
                    size={18}
                    color={focusedField === 'password' ? '#34D399' : '#94A3B8'}
                    style={styles.inputIcon}
                  />
                  <TextInput
                    style={styles.inputFlex}
                    placeholder={t('your_password_ph', 'Sua senha')}
                    placeholderTextColor="#64748B"
                    value={password}
                    onChangeText={setPassword}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField(null)}
                    secureTextEntry={!showPassword}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword(!showPassword)}
                    style={styles.eyeButton}
                  >
                    <Feather
                      name={showPassword ? 'eye' : 'eye-off'}
                      size={18}
                      color="#94A3B8"
                    />
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.forgotPassword}
                  onPress={() => navigation.navigate('ForgotPassword')}
                >
                  <Text style={styles.forgotPasswordText}>
                    {t('forgot_password', 'Esqueceu a senha?')}
                  </Text>
                </TouchableOpacity>

                {/* BOTÃO PRINCIPAL COM BRILHO SHIMMER */}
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
                    <View style={styles.buttonInnerRow}>
                      <Text style={styles.buttonText}>
                        {t('access_account', 'Acessar Conta')}
                      </Text>
                      <Ionicons name="arrow-forward-circle" size={20} color="#020617" />
                    </View>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.registerLink}
                  onPress={() => navigation.navigate('Register')}
                >
                  <Text style={styles.registerText}>
                    Não tem uma conta?{' '}
                    <Text style={styles.registerTextBold}>Cadastre-se grátis</Text>
                  </Text>
                </TouchableOpacity>

                {/* LINK DE POLÍTICAS DE PRIVACIDADE ANTES DO LOGIN */}
                <TouchableOpacity
                  style={styles.privacyPolicyLink}
                  onPress={() => setIsPrivacyModalOpen(true)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.privacyPolicyText}>
                    Ao entrar, você concorda com nossas{' '}
                    <Text style={styles.privacyPolicyTextBold}>
                      {t('privacy_policy', 'Políticas de Privacidade')}
                    </Text>
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <Text style={styles.footerBrandText}>
              🇬🇼 Guiné-Bissau • Nô Bai 245 Driver Core
            </Text>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* MODAL DE POLÍTICA DE PRIVACIDADE */}
      <PrivacyPolicyModal
        visible={isPrivacyModalOpen}
        onClose={() => setIsPrivacyModalOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#020617',
  },
  orbEmerald: {
    position: 'absolute',
    top: -90,
    left: -70,
    width: 310,
    height: 310,
    borderRadius: 155,
    backgroundColor: 'rgba(16, 185, 129, 0.24)',
  },
  orbGold: {
    position: 'absolute',
    bottom: -100,
    right: -60,
    width: 290,
    height: 290,
    borderRadius: 145,
    backgroundColor: 'rgba(234, 179, 8, 0.16)',
  },
  orbCyan: {
    position: 'absolute',
    top: '36%',
    right: -80,
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: 'rgba(14, 165, 233, 0.14)',
  },
  horizonGrid: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 210,
    justifyContent: 'space-between',
    opacity: 0.22,
  },
  gridLineH: {
    height: 1,
    backgroundColor: '#10B981',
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
    borderColor: 'rgba(52, 211, 153, 0.35)',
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
    color: '#A7F3D0',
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
    borderColor: 'rgba(250, 204, 21, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  langPillText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 30) + 64 : 104,
    paddingBottom: 32,
  },
  heroHeader: {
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
    borderTopColor: '#10B981',
    borderRightColor: 'rgba(250, 204, 21, 0.75)',
  },
  orbitalRingInner: {
    position: 'absolute',
    width: 94,
    height: 94,
    borderRadius: 47,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(52, 211, 153, 0.45)',
  },
  logoCube3D: {
    width: 76,
    height: 76,
    borderRadius: 23,
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.26)',
    shadowColor: '#10B981',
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
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.35)',
    marginBottom: 8,
  },
  rolePillText: {
    color: '#34D399',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  appTitle: {
    fontSize: 31,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.8,
  },
  highlightText: {
    color: '#FACC15',
  },
  appSubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    marginTop: 4,
    fontWeight: '500',
    textAlign: 'center',
  },
  glassCardOuter: {
    borderRadius: 28,
    padding: 1.5,
    backgroundColor: 'rgba(16, 185, 129, 0.32)',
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
    backgroundColor: 'rgba(250, 204, 21, 0.65)',
    zIndex: 5,
    borderRadius: 2,
  },
  formCard: {
    backgroundColor: 'rgba(10, 16, 30, 0.92)',
    padding: 22,
    borderRadius: 26.5,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  cardHeaderTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#FFFFFF',
    marginBottom: 2,
  },
  cardHeaderSub: {
    fontSize: 12,
    color: '#94A3B8',
  },
  securityShieldBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  label: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#CBD5E1',
    marginBottom: 7,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#040916',
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.13)',
    borderRadius: 15,
    marginBottom: 16,
    paddingHorizontal: 12,
    height: 54,
  },
  inputContainerFocused: {
    borderColor: '#10B981',
    backgroundColor: '#061024',
  },
  prefixBadge: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.3)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    marginRight: 10,
  },
  prefixText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#ECFDF5',
  },
  inputIcon: {
    marginRight: 10,
  },
  inputFlex: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
    height: '100%',
  },
  eyeButton: {
    padding: 8,
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    marginBottom: 18,
  },
  forgotPasswordText: {
    color: '#34D399',
    fontSize: 13,
    fontWeight: '700',
  },
  button: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#10B981',
    height: 55,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    shadowColor: '#10B981',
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
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  buttonInnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  buttonText: {
    color: '#020617',
    fontSize: 15,
    fontWeight: '900',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  registerLink: {
    marginTop: 20,
    alignItems: 'center',
  },
  registerText: {
    color: '#94A3B8',
    fontSize: 14,
  },
  registerTextBold: {
    color: '#FACC15',
    fontWeight: '800',
  },
  privacyPolicyLink: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 4,
  },
  privacyPolicyText: {
    color: '#64748B',
    fontSize: 12,
    textAlign: 'center',
  },
  privacyPolicyTextBold: {
    color: '#38BDF8',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  footerBrandText: {
    marginTop: 18,
    textAlign: 'center',
    color: '#475569',
    fontSize: 11,
    fontWeight: '600',
  },
});