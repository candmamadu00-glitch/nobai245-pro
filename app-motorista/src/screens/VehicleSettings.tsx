import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  View, Text, StyleSheet, TouchableOpacity, 
  ScrollView, Platform, StatusBar, Alert, Image, Switch, ActivityIndicator 
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../contexts/AuthContext';
import { Ionicons } from '@expo/vector-icons';
import { useBilingualVoice } from '../hooks/useBilingualVoice';
import { api } from '../services/api';
import { getVehicle3DIconAsset, getVehicleCategoryLabel, getVehicleColorHex, resolveVehicleColorKey, VEHICLE_COLOR_OPTIONS } from '../utils/vehicleAssets';


export const STORAGE_VOICE_MODE_KEY = '@nobai245:driver_voice_mode';
export type VoiceMode = 'AUTO' | 'BOTH' | 'CRI' | 'PT' | 'FR' | 'EN' | 'ES' | 'RU' | 'OFF';

// 🏎️ Mapeamento seguro de imagens 3D existentes em assets/images/vehicles/


export function VehicleSettings() {
  const { t } = useTranslation();
  const navigation = useNavigation<any>();
  const { driver } = useAuth();
  const insets = useSafeAreaInsets();
  const { speakInstruction } = useBilingualVoice();
  const isMountedRef = useRef(true);

  const [voiceMode, setVoiceMode] = useState<VoiceMode>('AUTO');
  const [sharedLoading, setSharedLoading] = useState<boolean>(true);
  const [sharedSaving, setSharedSaving] = useState<boolean>(false);
  const [sharedAccepts, setSharedAccepts] = useState<boolean>(true);
  const [sharedSeats, setSharedSeats] = useState<number>(4);
  const [sharedEligible, setSharedEligible] = useState<boolean>(true);
  const [sharedPolicyEnabled, setSharedPolicyEnabled] = useState<boolean>(false);
  const [sharedVehicleType, setSharedVehicleType] = useState<string>(String((driver as any)?.vehicleType || 'TAXI'));

  useEffect(() => {
    isMountedRef.current = true;
    console.log('🚘 [VEHICLE_DEBUG] Tela de configurações do veículo montada:', {
      id: driver?.id,
      brand: (driver as any)?.vehicleBrand,
      color: (driver as any)?.vehicleColor,
      plate: driver?.vehiclePlate,
      type: (driver as any)?.vehicleType,
    });

    async function loadVoicePreference() {
      try {
        console.log('🔊 [VOICE_DEBUG] Lendo preferência de voz do AsyncStorage...');
        const saved = await AsyncStorage.getItem(STORAGE_VOICE_MODE_KEY);
        if (saved && isMountedRef.current) {
          console.log(`🔊 [VOICE_DEBUG] Modo de voz recarregado: "${saved}"`);
          setVoiceMode(saved as VoiceMode);
        }
      } catch (err) {
        console.error('❌ [VOICE_DEBUG] Erro ao carregar preferência de voz:', err);
      }
    }
    loadVoicePreference();

    async function loadSharedPreference() {
      try {
        const res = await api.get('/rides/shared/preference');
        const pref = res?.data?.preference;
        if (pref && isMountedRef.current) {
          setSharedVehicleType(String(pref.vehicleType || 'TAXI'));
          setSharedAccepts(Boolean(pref.acceptsSharedRides));
          setSharedSeats(Math.max(1, Number(pref.vehicleSeats || pref.defaultSeats || 4)));
          setSharedEligible(pref.categoryEligible !== false);
          setSharedPolicyEnabled(pref.policyEnabled === true);
        }
      } catch (err) {
        console.warn('[SHARED_PREF] Falha ao carregar preferencias:', err);
      } finally {
        if (isMountedRef.current) setSharedLoading(false);
      }
    }
    loadSharedPreference();

    return () => {
      isMountedRef.current = false;
    };
  }, [driver]);

  const handleSelectVoiceMode = async (mode: VoiceMode) => {
    try {
      console.log(`🔊 [VOICE_DEBUG] Alterando preferência de voz para: "${mode}"`);
      setVoiceMode(mode);
      await AsyncStorage.setItem(STORAGE_VOICE_MODE_KEY, mode);
      console.log(`✅ [VOICE_DEBUG] Modo de voz salvo no AsyncStorage com sucesso: "${mode}"`);
    } catch (err) {
      console.error('❌ [VOICE_DEBUG] Erro ao salvar modo de voz:', err);
      Alert.alert('Erro', 'Não foi possível guardar a preferência de voz.');
    }
  };

  const getMaxSeatsForVehicle = (vType: string): number => {
    const tUpper = String(vType || '').toUpperCase();
    if (tUpper === 'TOCA_TOCA') return 30;
    if (tUpper === 'MOTO_CARRO') return 4;
    if (tUpper === 'MOTO') return 1;
    return 8;
  };

  const handleSaveSharedPreference = async (nextAccepts: boolean, nextSeats: number) => {
    const prevAccepts = sharedAccepts;
    const prevSeats = sharedSeats;
    const maxCap = getMaxSeatsForVehicle(sharedVehicleType);
    const clampedSeats = Math.max(1, Math.min(maxCap, Math.round(nextSeats)));

    setSharedAccepts(nextAccepts);
    setSharedSeats(clampedSeats);
    setSharedSaving(true);
    try {
      const res = await api.patch('/rides/shared/preference', {
        acceptsSharedRides: nextAccepts,
        vehicleSeats: clampedSeats,
      });
      const pref = res?.data?.preference;
      if (pref && isMountedRef.current) {
        setSharedAccepts(Boolean(pref.acceptsSharedRides));
        setSharedSeats(Math.max(1, Number(pref.vehicleSeats || clampedSeats)));
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        setSharedAccepts(prevAccepts);
        setSharedSeats(prevSeats);
      }
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível salvar suas preferências de corrida partilhada.');
    } finally {
      if (isMountedRef.current) setSharedSaving(false);
    }
  };

  const handleTestVoice = (modeToTest: VoiceMode) => {
    console.log(`🧪 [VOICE_DEBUG] Executando teste de voz sintética para o modo: "${modeToTest}"`);
    speakInstruction('new_ride', 'Nova viagem encontrada', modeToTest);
  };

  const dynamicTopPadding = Math.max((insets?.top || 0) + 6, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 14);
  const dynamicBottomPadding = Math.max((insets?.bottom || 0) + 16, Platform.OS === 'android' ? 28 : 16);

  const voiceOptions: { key: VoiceMode; flag: string; label: string; sub: string }[] = [
    { key: 'AUTO', flag: '🌐', label: t('voice_auto_label', 'Automático (Idioma do App)'), sub: t('voice_auto_sub', 'Fala no mesmo idioma selecionado no aplicativo') },
    { key: 'BOTH', flag: '🇵🇹🇬🇼', label: t('voice_both_label', 'Português + Kriol (Bilíngue)'), sub: t('voice_both_sub', 'Instrução em Português seguida de Kriol de Bissau') },
    { key: 'CRI', flag: '🇬🇼', label: t('voice_cri_label', 'Kriol (Guiné-Bissau)'), sub: t('voice_cri_sub', 'Instruções por voz em Kriol') },
    { key: 'PT', flag: '🇵🇹', label: t('voice_pt_label', 'Português'), sub: t('voice_pt_sub', 'Instruções por voz em Português') },
    { key: 'FR', flag: '🇫🇷', label: t('voice_fr_label', 'Français (Francês)'), sub: t('voice_fr_sub', 'Instructions vocales en français') },
    { key: 'EN', flag: '🇬🇧', label: t('voice_en_label', 'English (Inglês)'), sub: t('voice_en_sub', 'Voice guidance in English') },
    { key: 'ES', flag: '🇪🇸', label: t('voice_es_label', 'Español (Espanhol)'), sub: t('voice_es_sub', 'Guía de voz en español') },
    { key: 'RU', flag: '🇷🇺', label: t('voice_ru_label', 'Русский (Russo)'), sub: t('voice_ru_sub', 'Голосовые подсказки на русском') },
    { key: 'OFF', flag: '🔇', label: t('voice_off_label', 'Desativado'), sub: t('voice_off_sub', 'Sem narração por voz durante as viagens') },
  ];

  const vehicle3DAsset = getVehicle3DIconAsset((driver as any)?.vehicleType, (driver as any)?.vehicleColor);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#060B14" translucent />

      {/* HEADER */}
      <View style={[styles.header, { paddingTop: dynamicTopPadding }]}>
        <TouchableOpacity 
          onPress={() => navigation.goBack()} 
          style={styles.backButton}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color="#34D399" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('driver_settings_title', 'Configurações do Motorista')}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView 
        contentContainerStyle={[
          styles.content, 
          { paddingBottom: dynamicBottomPadding + 20 }
        ]} 
        showsVerticalScrollIndicator={false}
      >
        {/* CARD ORIENTAÇÃO POR VOZ */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.iconBox}>
              <Ionicons name="volume-high" size={22} color="#34D399" />
            </View>
            <Text style={styles.cardTitle}>{t('voice_assistant_title', 'Assistente de Voz')}</Text>
          </View>

          <Text style={styles.cardSubtitle}>
            {t('voice_assistant_sub', 'Escolha o idioma das instruções por áudio')}:
          </Text>

          {voiceOptions.map((opt) => {
            const isSelected = voiceMode === opt.key;
            return (
              <View key={opt.key} style={[styles.voiceOptionCard, isSelected && styles.voiceOptionCardSelected]}>
                <TouchableOpacity
                  style={styles.touchArea}
                  onPress={() => handleSelectVoiceMode(opt.key)}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                    size={22}
                    color={isSelected ? '#00E0A4' : '#64748B'}
                  />
                  <View style={styles.textContainer}>
                    <Text style={[styles.optionLabel, isSelected && styles.optionLabelSelected]}>
                      {opt.flag}  {opt.label}
                    </Text>
                    <Text style={styles.optionSub}>{opt.sub}</Text>
                  </View>
                </TouchableOpacity>

                {/* BOTÃO DE TESTAR VOZ */}
                {opt.key !== 'OFF' && (
                  <TouchableOpacity
                    style={styles.testBtn}
                    onPress={() => handleTestVoice(opt.key)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="play-circle" size={18} color="#34D399" />
                    <Text style={styles.testBtnText}>{t('test_voice_btn', 'Testar Voz')}</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>

        {/* CARD DADOS DO VEÍCULO */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.iconBox}>
              <Ionicons name="car" size={22} color="#34D399" />
            </View>
            <Text style={styles.cardTitle}>{t('vehicle_data_title', 'Dados do Veículo')}</Text>
          </View>

          {/* ILUSTRAÇÃO 3D DO VEÍCULO */}
          <View style={styles.vehiclePreviewContainer}>
            <Image source={vehicle3DAsset} style={styles.vehicle3DImage} resizeMode="contain" />
          </View>

           <View style={styles.infoRow}>
             <Text style={styles.label}>{t('category_label', 'Categoria')}</Text>
             <Text style={styles.value}>
               {getVehicleCategoryLabel((driver as any)?.vehicleType)}
             </Text>
           </View>

           <View style={styles.infoRow}>
             <Text style={styles.label}>{t('brand_model_short', 'Marca / Modelo')}</Text>
             <Text style={styles.value}>
               {(driver as any)?.vehicleBrand || (driver as any)?.carModel || (driver as any)?.vehicleModel || (driver as any)?.vehicle?.brand || 'Não informado'}
             </Text>
           </View>

           <View style={styles.infoRow}>
             <Text style={styles.label}>{t('vehicle_color_label', 'Cor do Veículo')}</Text>
             {(() => {
               const rawColor = (driver as any)?.vehicleColor || (driver as any)?.carColor || (driver as any)?.color || (driver as any)?.vehicle?.color;
               const formattedColor = rawColor
                 ? (VEHICLE_COLOR_OPTIONS.find((c) => c.key === resolveVehicleColorKey(rawColor))?.label || rawColor)
                 : 'Não informada';
               return (
                 <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                   {!!rawColor && (
                     <View
                       style={{
                         width: 12,
                         height: 12,
                         borderRadius: 6,
                         backgroundColor: getVehicleColorHex(rawColor),
                         borderWidth: 1,
                         borderColor: 'rgba(148, 163, 184, 0.24)',
                         marginRight: 6,
                       }}
                     />
                   )}
                   <Text style={styles.value}>{formattedColor}</Text>
                 </View>
               );
             })()}
           </View>

          <View style={[styles.infoRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
            <Text style={styles.label}>{t('registered_plate', 'Placa Cadastrada')}</Text>
            <Text style={styles.plateBadge}>
              {driver?.vehiclePlate || (driver as any)?.licensePlate || (driver as any)?.plate || 'N/A'}
            </Text>
          </View>
        </View>

        {/* CARD CORRIDAS PARTILHADAS (oculto enquanto desativado na central) */}
        {!sharedLoading && sharedPolicyEnabled && (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={[styles.iconBox, { backgroundColor: '#1E1535' }]}>
              <Ionicons name="people" size={22} color="#A78BFA" />
            </View>
            <Text style={styles.cardTitle}>Corridas Partilhadas</Text>
            {sharedSaving && <ActivityIndicator size="small" color="#A78BFA" style={{ marginLeft: 'auto' }} />}
          </View>

          {sharedLoading ? (
            <ActivityIndicator size="small" color="#A78BFA" style={{ marginVertical: 12 }} />
          ) : sharedVehicleType.toUpperCase() === 'MOTO' ? (
            <View style={[styles.statusBox, { backgroundColor: '#162238' }]}>
              <Ionicons name="information-circle" size={18} color="#94A3B8" />
              <Text style={[styles.statusText, { color: '#CBD5E1' }]}>
                Motos realizam apenas corridas individuais por segurança.
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.sharedRow}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.sharedLabel}>Aceitar corridas partilhadas</Text>
                  <Text style={styles.sharedHint}>
                    Permite receber outros passageiros na mesma rota e aumentar seus ganhos por viagem.
                  </Text>
                </View>
                <Switch
                  value={sharedAccepts}
                  onValueChange={(val) => handleSaveSharedPreference(val, sharedSeats)}
                  disabled={sharedSaving || !sharedPolicyEnabled || !sharedEligible}
                  trackColor={{ false: '#334155', true: 'rgba(167, 139, 250, 0.45)' }}
                  thumbColor={sharedAccepts ? '#A78BFA' : '#94A3B8'}
                />
              </View>

              <View style={[styles.sharedRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.sharedLabel}>Lugares disponíveis p/ passageiros</Text>
                  <Text style={styles.sharedHint}>
                    Máximo permitido para {getVehicleCategoryLabel(sharedVehicleType)}: {getMaxSeatsForVehicle(sharedVehicleType)} lugares.
                  </Text>
                </View>
                <View style={styles.stepperRow}>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => handleSaveSharedPreference(sharedAccepts, sharedSeats - 1)}
                    disabled={sharedSaving || sharedSeats <= 1}
                  >
                    <Ionicons name="remove" size={18} color={sharedSeats <= 1 ? '#475569' : '#A78BFA'} />
                  </TouchableOpacity>
                  <Text style={styles.stepperValue}>{sharedSeats}</Text>
                  <TouchableOpacity
                    style={styles.stepperBtn}
                    onPress={() => handleSaveSharedPreference(sharedAccepts, sharedSeats + 1)}
                    disabled={sharedSaving || sharedSeats >= getMaxSeatsForVehicle(sharedVehicleType)}
                  >
                    <Ionicons name="add" size={18} color={sharedSeats >= getMaxSeatsForVehicle(sharedVehicleType) ? '#475569' : '#A78BFA'} />
                  </TouchableOpacity>
                </View>
              </View>

              {(!sharedPolicyEnabled || !sharedEligible) && (
                <View style={[styles.statusBox, { backgroundColor: '#241D0F' }]}>
                  <Ionicons name="time" size={18} color="#FACC15" />
                  <Text style={[styles.statusText, { color: '#FDE68A' }]}>
                    {!sharedPolicyEnabled
                      ? 'Corridas partilhadas estão temporariamente pausadas pela central.'
                      : 'Esta categoria não está habilitada para corridas partilhadas no momento.'}
                  </Text>
                </View>
              )}
            </>
          )}
        </View>
        )}

        {/* CARD DOCUMENTAÇÃO */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.iconBox}>
              <Ionicons name="document-text" size={22} color="#34D399" />
            </View>
            <Text style={styles.cardTitle}>{t('documentation_title', 'Documentação')}</Text>
          </View>

          <View style={[styles.infoRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
            <Text style={styles.label}>{t('doc_number_short', 'Nº do Documento')}</Text>
            <Text style={styles.value}>
              {(driver as any)?.documentNumber || (driver as any)?.licenseNumber || (driver as any)?.idCardNumber || (driver as any)?.nif || (driver as any)?.documentId || 'Não informado'}
            </Text>
          </View>

          <View style={styles.statusBox}>
            <Ionicons name="checkmark-circle" size={20} color="#34D399" />
            <Text style={styles.statusText}>{t('docs_verified_approved', 'Documentos verificados e aprovados pela central.')}</Text>
          </View>
        </View>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060B14' },
  header: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between', 
    paddingHorizontal: 16, 
    paddingBottom: 14, 
    backgroundColor: '#0C1424', 
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
    elevation: 2 
  },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#F8FAFC' },
  content: { padding: 16 },
  card: { 
    backgroundColor: '#111A2E', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.2)', 
    padding: 20, 
    borderRadius: 16, 
    marginBottom: 16, 
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  cardSubtitle: { fontSize: 12, color: '#94A3B8', marginBottom: 14 },
  iconBox: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#0E2421', justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#F8FAFC' },
  voiceOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0C1424',
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  voiceOptionCardSelected: {
    borderColor: '#00E0A4',
    backgroundColor: '#0E2421',
  },
  touchArea: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  textContainer: { marginLeft: 10, flex: 1 },
  optionLabel: { color: '#E2E8F0', fontSize: 13, fontWeight: '600' },
  optionLabelSelected: { color: '#34D399', fontWeight: '800' },
  optionSub: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0E2421',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(0, 224, 164, 0.5)',
    gap: 4,
  },
  testBtnText: { fontSize: 11, fontWeight: '700', color: '#34D399' },
  vehiclePreviewContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 10,
    backgroundColor: '#0C1424', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.16)',
    borderRadius: 12,
    paddingVertical: 12,
  },
  vehicle3DImage: {
    width: 140,
    height: 90,
  },
  infoRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(148, 163, 184, 0.14)', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 13, color: '#94A3B8', fontWeight: '600' },
  value: { fontSize: 14, color: '#F8FAFC', fontWeight: '700' },
  plateBadge: { backgroundColor: '#060B14', borderWidth: 1, borderColor: 'rgba(250, 204, 21, 0.45)', color: '#FACC15', fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, fontSize: 13 },
  statusBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#0E2421', padding: 12, borderRadius: 10, marginTop: 14, gap: 8 },
  statusText: { fontSize: 12, color: '#6EE7B7', fontWeight: '700', flex: 1 },
  sharedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(148, 163, 184, 0.14)' },
  sharedLabel: { fontSize: 14, fontWeight: '700', color: '#F8FAFC' },
  sharedHint: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#1E1535', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1, borderColor: 'rgba(167, 139, 250, 0.35)' },
  stepperBtn: { width: 28, height: 28, borderRadius: 8, backgroundColor: '#0C1424', alignItems: 'center', justifyContent: 'center' },
  stepperValue: { fontSize: 15, fontWeight: '800', color: '#C4B5FD', minWidth: 20, textAlign: 'center' },
});