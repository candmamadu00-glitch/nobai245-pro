import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { 
  View, Text, StyleSheet, TouchableOpacity, 
  ScrollView, Platform, StatusBar, Alert, Image 
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../contexts/AuthContext';
import { Ionicons } from '@expo/vector-icons';
import { useBilingualVoice } from '../hooks/useBilingualVoice';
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
      <StatusBar barStyle="dark-content" backgroundColor="#FFF" translucent />

      {/* HEADER */}
      <View style={[styles.header, { paddingTop: dynamicTopPadding }]}>
        <TouchableOpacity 
          onPress={() => navigation.goBack()} 
          style={styles.backButton}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color="#059669" />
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
              <Ionicons name="volume-high" size={22} color="#059669" />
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
                    color={isSelected ? '#059669' : '#9CA3AF'}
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
                    <Ionicons name="play-circle" size={18} color="#059669" />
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
              <Ionicons name="car" size={22} color="#059669" />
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
                         borderColor: '#CBD5E1',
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

        {/* CARD DOCUMENTAÇÃO */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.iconBox}>
              <Ionicons name="document-text" size={22} color="#059669" />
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
            <Ionicons name="checkmark-circle" size={20} color="#059669" />
            <Text style={styles.statusText}>{t('docs_verified_approved', 'Documentos verificados e aprovados pela central.')}</Text>
          </View>
        </View>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F4F5' },
  header: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'space-between', 
    paddingHorizontal: 16, 
    paddingBottom: 14, 
    backgroundColor: '#FFF', 
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    elevation: 2 
  },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#1F2937' },
  content: { padding: 16 },
  card: { 
    backgroundColor: '#FFF', 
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
  cardSubtitle: { fontSize: 12, color: '#6B7280', marginBottom: 14 },
  iconBox: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#ECFDF5', justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#111827' },
  voiceOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F9FAFB',
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  voiceOptionCardSelected: {
    borderColor: '#059669',
    backgroundColor: '#ECFDF5',
  },
  touchArea: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  textContainer: { marginLeft: 10, flex: 1 },
  optionLabel: { color: '#374151', fontSize: 13, fontWeight: '600' },
  optionLabelSelected: { color: '#065F46', fontWeight: '800' },
  optionSub: { color: '#6B7280', fontSize: 11, marginTop: 2 },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#059669',
    gap: 4,
  },
  testBtnText: { fontSize: 11, fontWeight: '700', color: '#059669' },
  vehiclePreviewContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingVertical: 12,
  },
  vehicle3DImage: {
    width: 140,
    height: 90,
  },
  infoRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 13, color: '#6B7280', fontWeight: '600' },
  value: { fontSize: 14, color: '#111827', fontWeight: '700' },
  plateBadge: { backgroundColor: '#111827', color: '#FFF', fontWeight: '800', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, fontSize: 13 },
  statusBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#ECFDF5', padding: 12, borderRadius: 10, marginTop: 14, gap: 8 },
  statusText: { fontSize: 12, color: '#065F46', fontWeight: '700', flex: 1 },
});