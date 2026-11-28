import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Alert,
  ActivityIndicator, ScrollView, Platform, StatusBar,
  Animated, TouchableWithoutFeedback, Keyboard,
  KeyboardAvoidingView, BackHandler, Modal
} from 'react-native';

// 🎯 CHAVE DA APRESENTAÇÃO DE SEXTA-FEIRA: mude para false após o evento para ocultar a tela de boas-vindas
const ENABLE_PRESENTATION_WELCOME = false;
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

export function Login() {
  // 🛡️ Estados de Autenticação (Apenas Telefone)
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  // 🛡️ Estados de UI & Modal
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isForgotModalVisible, setForgotModalVisible] = useState(false);
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(ENABLE_PRESENTATION_WELCOME);

  // ⌨️ Monitor Dinâmico da Altura do Teclado
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // 🛡️ Animações
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(40)).current;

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
        duration: 600,
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 0,
        tension: 50,
        friction: 7,
        useNativeDriver: true,
      })
    ]).start();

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
    };
  }, [isForgotModalVisible]);

  // ==========================================
  // 🚀 FUNÇÃO DE LOGIN PADRÃO (POR TELEFONE)
  // ==========================================
  async function handleLogin() {
    const cleanPhone = phone.replace(/[^0-9]/g, '');

    if (!cleanPhone) {
      return Alert.alert(t('warning_title', 'Atenção ⚠️'), t('login_fill_phone', 'Digite seu número de telefone.'));
    }
    if (!password) {
      return Alert.alert(t('warning_title', 'Atenção ⚠️'), t('login_fill_password', 'Digite sua senha.'));
    }

    setLoading(true);
    try {
      const payload = { phone: `+245${cleanPhone}`, password };

      const response = await api.post('/passengers/login', payload);
      const { accessToken, refreshToken, passenger } = response.data;

      await signIn(passenger, accessToken, refreshToken);
      navigation.replace('Home');
    } catch (error: any) {
      const errorMessage = error.response?.data?.error || error.response?.data?.message || t('server_error_msg', 'Erro no servidor. Verifique suas credenciais.');
      Alert.alert(t('error_title', 'Falha no Acesso'), errorMessage);
    } finally {
      setLoading(false);
    }
  }

  // ==========================================
  // 🔐 RECUPERAÇÃO DE SENHA (CONECTADO À TELA FORGOTPASSWORD)
  // ==========================================
  async function handleRecoverPassword() {
    const cleanRecoveryPhone = recoveryPhone.replace(/[^0-9]/g, '');

    if (cleanRecoveryPhone.length !== 9) {
      return Alert.alert(t('warning_title', 'Atenção ⚠️'), 'Informe um número de telefone válido com 9 dígitos.');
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
              // Redireciona para a tela de recuperação passando o número preenchido
              navigation.navigate('ForgotPassword', { initialPhone: cleanRecoveryPhone });
              setRecoveryPhone('');
            }
          }
        ]
      );
    } catch (error: any) {
      const errorMessage = error.response?.data?.error || error.response?.data?.message || t('server_error_msg', 'Erro ao processar solicitação.');
      Alert.alert(t('error_title', 'Erro'), errorMessage);
    } finally {
      setRecoveryLoading(false);
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0F172A" translucent />
      <TouchableOpacity
        onPress={cycleLoginLanguage}
        activeOpacity={0.85}
        style={{
          position: 'absolute',
          top: 46,
          right: 18,
          zIndex: 50,
          backgroundColor: 'rgba(15, 23, 42, 0.85)',
          borderWidth: 1,
          borderColor: 'rgba(234, 179, 8, 0.5)',
          paddingHorizontal: 12,
          paddingVertical: 7,
          borderRadius: 20,
          flexDirection: 'row',
          alignItems: 'center',
        }}
      >
        <Text style={{ color: '#F8FAFC', fontWeight: '800', fontSize: 12 }}>
          🌐 {(i18n.language === 'gnb' ? 'CRI' : (i18n.language || 'pt')).toUpperCase()}
        </Text>
      </TouchableOpacity>

      <View style={styles.backgroundBlob1} />
      <View style={styles.backgroundBlob2} />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContainer,
          { paddingBottom: keyboardHeight > 0 ? keyboardHeight + 20 : 40 }
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>

          {/* HEADER BRANDING */}
          <View style={styles.headerDecoration}>
            <View style={styles.brandBadge}>
              <Ionicons name="car-sport" size={38} color="#0F172A" />
            </View>
            <Text style={styles.brandTitle}>Nobai<Text style={styles.brandHighlight}>245</Text></Text>
            <Text style={styles.subtitle}>{t('brand_subtitle', 'Mobilidade Padrão Enterprise')}</Text>
          </View>

          {/* CARD PRINCIPAL */}
          <View style={styles.glassCard}>

            {/* INPUT TELEFONE */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{t('phone_number_label', 'Número de Telefone')}</Text>
              <View style={styles.inputContainer}>
                <View style={styles.prefixContainer}>
                  <Text style={styles.prefixText}>+245</Text>
                  <View style={styles.prefixDivider} />
                </View>
                <TextInput
                  style={styles.input}
                  placeholder="950000000"
                  placeholderTextColor="#94A3B8"
                  value={phone}
                  onChangeText={(text) => setPhone(text.replace(/[^0-9]/g, ''))}
                  keyboardType="phone-pad"
                  maxLength={9}
                />
              </View>
            </View>

            {/* SENHA */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>{t('password_label', 'Senha')}</Text>
              <View style={styles.inputContainer}>
                <Ionicons name="lock-closed-outline" size={20} color="#64748B" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder={t('password_placeholder', '••••••••')}
                  placeholderTextColor="#94A3B8"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeIcon}>
                  <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={22} color="#64748B" />
                </TouchableOpacity>
              </View>
            </View>

            {/* ESQUECEU A SENHA */}
            <TouchableOpacity
              style={styles.forgotPasswordContainer}
              onPress={() => setForgotModalVisible(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.forgotPasswordText}>{t('forgot_password', 'Esqueceu sua senha?')}</Text>
            </TouchableOpacity>

            {/* BOTÃO LOGIN */}
            <TouchableOpacity
              style={[styles.button, loading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? (
                <ActivityIndicator color="#0F172A" />
              ) : (
                <View style={styles.buttonContent}>
                  <Text style={styles.buttonText}>{t('login_btn', 'Acessar Conta')}</Text>
                  <Ionicons name="chevron-forward-circle" size={20} color="#0F172A" style={{ marginLeft: 8 }} />
                </View>
              )}
            </TouchableOpacity>

          </View>

          {/* REGISTRO */}
          <TouchableOpacity
            style={styles.linkButton}
            onPress={() => navigation.navigate('Register')}
            activeOpacity={0.7}
          >
            <Text style={styles.linkText}>
              {t('no_account_yet', 'Ainda não faz parte?')} <Text style={styles.linkTextBold}>{t('register_now', 'Crie uma conta')}</Text>
            </Text>
          </TouchableOpacity>
        </Animated.View>
      </ScrollView>

      {/* 🔐 OVERLAY INLINE DE RECUPERAÇÃO COM SUPORTE COMPLETO A TECLADO */}
      {isForgotModalVisible && (
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
        >
          <TouchableWithoutFeedback onPress={() => { Keyboard.dismiss(); setForgotModalVisible(false); }}>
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
                  onPress={() => { Keyboard.dismiss(); setForgotModalVisible(false); }}
                  style={styles.closeModalButton}
                >
                  <Ionicons name="close" size={24} color="#64748B" />
                </TouchableOpacity>
              </View>

              <Text style={styles.modalTitle}>{t('recover_password_title', 'Recuperar Senha')}</Text>
              <Text style={styles.modalSubtitle}>
                Informe seu número de telefone cadastrado para receber o código OTP de verificação.
              </Text>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>{t('phone_number_label', 'Número de Telefone')}</Text>
                <View style={styles.inputContainer}>
                  <View style={styles.prefixContainer}>
                    <Text style={styles.prefixText}>+245</Text>
                    <View style={styles.prefixDivider} />
                  </View>
                  <TextInput
                    style={styles.input}
                    placeholder="950000000"
                    placeholderTextColor="#94A3B8"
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
                style={[styles.button, recoveryLoading && styles.buttonDisabled, { marginTop: 16, marginBottom: 8 }]}
                onPress={handleRecoverPassword}
                disabled={recoveryLoading}
                activeOpacity={0.8}
              >
                {recoveryLoading ? (
                  <ActivityIndicator color="#0F172A" />
                ) : (
                  <Text style={styles.buttonText}>{t('send_sms_code', 'Enviar Código SMS')}</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      )}

      {/* ✨ MODAL VIP DE BOAS-VINDAS PARA APRESENTAÇÃO OFICIAL */}
      {ENABLE_PRESENTATION_WELCOME && (
        <Modal
          visible={showWelcomeModal}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setShowWelcomeModal(false)}
        >
          <View style={{
            flex: 1,
            backgroundColor: 'rgba(6, 11, 25, 0.92)',
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 22,
          }}>
            <View style={{
              width: '100%',
              backgroundColor: '#131C31',
              borderRadius: 28,
              padding: 24,
              borderWidth: 1.5,
              borderColor: 'rgba(234, 179, 8, 0.45)',
              shadowColor: '#EAB308',
              shadowOffset: { width: 0, height: 12 },
              shadowOpacity: 0.25,
              shadowRadius: 24,
              elevation: 16,
            }}>
              {/* SELO SUPERIOR DO EVENTO */}
              <View style={{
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
              }}>
                <Ionicons name="sparkles" size={13} color="#FACC15" />
                <Text style={{ color: '#FACC15', fontSize: 10, fontWeight: '900', letterSpacing: 0.9 }}>
                  APRESENTAÇÃO OFICIAL • GUINÉ-BISSAU 🇬🇼
                </Text>
              </View>

              {/* EMBLEMA CENTRAL */}
              <View style={{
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
              }}>
                <Ionicons name="car-sport" size={40} color="#0F172A" />
              </View>

              <Text style={{
                color: '#FFFFFF',
                fontSize: 24,
                fontWeight: '900',
                textAlign: 'center',
                letterSpacing: -0.4,
              }}>
                Bem-vindos ao <Text style={{ color: '#EAB308' }}>Nobai245</Text>
              </Text>

              <Text style={{
                color: '#CBD5E1',
                fontSize: 13,
                textAlign: 'center',
                lineHeight: 20,
                marginTop: 8,
                marginBottom: 18,
              }}>
                Uma nova era de mobilidade urbana inteligente, segura e conectada em tempo real para Bissau.
              </Text>

              {/* PILARES TECNOLÓGICOS */}
              <View style={{ gap: 10, marginBottom: 22 }}>
                <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: 'rgba(15, 23, 42, 0.78)',
                  padding: 11,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: 'rgba(255,255,255,0.08)',
                  gap: 10,
                }}>
                  <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(234, 179, 8, 0.16)', justifyContent: 'center', alignItems: 'center' }}>
                    <Ionicons name="navigate" size={17} color="#EAB308" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '800' }}>{t('high_precision_geo', 'Geolocalização de Alta Precisão')}</Text>
                    <Text style={{ color: '#94A3B8', fontSize: 11 }}>{t('high_precision_geo_sub', 'Rastreamento ao vivo e rotas otimizadas')}</Text>
                  </View>
                </View>

                <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: 'rgba(15, 23, 42, 0.78)',
                  padding: 11,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: 'rgba(255,255,255,0.08)',
                  gap: 10,
                }}>
                  <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(16, 185, 129, 0.16)', justifyContent: 'center', alignItems: 'center' }}>
                    <Ionicons name="shield-checkmark" size={17} color="#10B981" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '800' }}>{t('safety_verified_drivers', 'Segurança & Motoristas Verificados')}</Text>
                    <Text style={{ color: '#94A3B8', fontSize: 11 }}>{t('safety_verified_drivers_sub', 'PIN noturno, botão SOS e partilha de viagem')}</Text>
                  </View>
                </View>

                <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: 'rgba(15, 23, 42, 0.78)',
                  padding: 11,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: 'rgba(255,255,255,0.08)',
                  gap: 10,
                }}>
                  <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: 'rgba(59, 130, 246, 0.16)', justifyContent: 'center', alignItems: 'center' }}>
                    <Ionicons name="flash" size={17} color="#60A5FA" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#F8FAFC', fontSize: 13, fontWeight: '800' }}>{t('instant_exec_exp', 'Experiência Executiva Instantânea')}</Text>
                    <Text style={{ color: '#94A3B8', fontSize: 11 }}>{t('instant_exec_exp_sub', 'Tarifas transparentes e comunicação direta')}</Text>
                  </View>
                </View>
              </View>

              {/* BOTÃO DE ENTRADA */}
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
                <Text style={{ color: '#0F172A', fontSize: 15, fontWeight: '900', letterSpacing: 0.3 }}>
                  Iniciar Experiência
                </Text>
                <Ionicons name="arrow-forward-circle" size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  backgroundBlob1: { position: 'absolute', top: -100, right: -50, width: 300, height: 300, borderRadius: 150, backgroundColor: 'rgba(234, 179, 8, 0.15)' },
  backgroundBlob2: { position: 'absolute', bottom: -50, left: -100, width: 250, height: 250, borderRadius: 125, backgroundColor: 'rgba(56, 189, 248, 0.08)' },
  scrollContainer: { flexGrow: 1, paddingHorizontal: 24, paddingTop: Platform.OS === 'android' ? 50 : 30, paddingBottom: 40 },
  headerDecoration: { alignItems: 'center', marginBottom: 24 },
  brandBadge: { width: 68, height: 68, borderRadius: 22, backgroundColor: '#EAB308', justifyContent: 'center', alignItems: 'center', marginBottom: 12, shadowColor: '#EAB308', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 8 },
  brandTitle: { fontSize: 34, fontWeight: '900', color: '#FFFFFF', letterSpacing: -1 },
  brandHighlight: { color: '#EAB308' },
  subtitle: { fontSize: 14, color: '#94A3B8', marginTop: 6, fontWeight: '500', letterSpacing: 0.5 },
  glassCard: { backgroundColor: '#1E293B', borderRadius: 28, padding: 22, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.1)', shadowColor: '#000', shadowOffset: { width: 0, height: 20 }, shadowOpacity: 0.3, shadowRadius: 30, elevation: 10 },
  inputGroup: { marginBottom: 18 },
  inputLabel: { fontSize: 12, fontWeight: '600', color: '#CBD5E1', marginBottom: 8, marginLeft: 4, textTransform: 'uppercase', letterSpacing: 0.5 },
  inputContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#0F172A', borderWidth: 1, borderColor: '#334155', borderRadius: 16, paddingHorizontal: 16, height: 56 },
  inputIcon: { marginRight: 12 },
  prefixContainer: { flexDirection: 'row', alignItems: 'center' },
  prefixText: { fontSize: 16, color: '#FFFFFF', fontWeight: '600' },
  prefixDivider: { height: 24, width: 1, backgroundColor: '#334155', marginHorizontal: 12 },
  input: { flex: 1, fontSize: 16, color: '#FFFFFF', fontWeight: '500' },
  eyeIcon: { padding: 4 },
  forgotPasswordContainer: { alignSelf: 'flex-end', marginBottom: 20 },
  forgotPasswordText: { color: '#38BDF8', fontSize: 14, fontWeight: '600' },
  button: { backgroundColor: '#EAB308', height: 56, borderRadius: 16, justifyContent: 'center', alignItems: 'center', shadowColor: '#EAB308', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 },
  buttonDisabled: { opacity: 0.6 },
  buttonContent: { flexDirection: 'row', alignItems: 'center' },
  buttonText: { color: '#0F172A', fontSize: 16, fontWeight: '800', letterSpacing: 0.5 },
  linkButton: { marginTop: 20, alignItems: 'center' },
  linkText: { color: '#94A3B8', fontSize: 15 },
  linkTextBold: { color: '#EAB308', fontWeight: '700' },

  modalOverlay: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(15, 23, 42, 0.85)', justifyContent: 'flex-end', zIndex: 999 },
  backdrop: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  modalContent: { backgroundColor: '#1E293B', borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.1)' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 },
  modalIconContainer: { width: 52, height: 52, borderRadius: 16, backgroundColor: 'rgba(234, 179, 8, 0.1)', justifyContent: 'center', alignItems: 'center' },
  closeModalButton: { padding: 8, backgroundColor: '#0F172A', borderRadius: 20 },
  modalTitle: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', marginBottom: 6 },
  modalSubtitle: { fontSize: 13, color: '#94A3B8', lineHeight: 18, marginBottom: 18 },
});