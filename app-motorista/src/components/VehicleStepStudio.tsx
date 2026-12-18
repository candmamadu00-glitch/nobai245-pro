import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  StyleSheet,
  Switch,
} from 'react-native';
import { Ionicons, Feather } from '@expo/vector-icons';
import { Vehicle3DPreview } from './Vehicle3DPreview';
import { api } from '../services/api';
import {
  VEHICLE_COLOR_OPTIONS,
  resolveVehicleColorKey,
  getDefaultColorForCategory,
} from '../utils/vehicleAssets';
import {
  BODY_STYLES,
  FALLBACK_CATALOG_MODELS,
  BodyStyleKey,
  CatalogModelItem,
  RENTAL_SCOPE_OPTIONS,
  FUEL_POLICY_OPTIONS,
  getBodyStyleMeta,
  getDefaultSeatsForBodyStyle,
  getLegacyTypeForBodyStyle,
} from '../utils/vehicleCatalog';

interface VehicleStepStudioProps {
  fullName: string;
  setFullName: (v: string) => void;
  vehicleBodyStyle: string;
  setVehicleBodyStyle: (v: string) => void;
  vehicleType: string;
  setVehicleType: (v: string) => void;
  vehicleModel: string;
  setVehicleModel: (v: string) => void;
  vehicleColor: string;
  setVehicleColor: (v: string) => void;
  colorManuallyEdited: boolean;
  setColorManuallyEdited: (v: boolean) => void;
  vehiclePlate: string;
  setVehiclePlate: (v: string) => void;
  vehicleSeats: string;
  setVehicleSeats: (v: string) => void;
  vehicleYear: string;
  setVehicleYear: (v: string) => void;
  hasAirConditioning: boolean;
  setHasAirConditioning: (v: boolean) => void;
  availableForRental: boolean;
  setAvailableForRental: (v: boolean) => void;
  rentalScope: 'BISSAU' | 'REGIONS' | 'BOTH';
  setRentalScope: (v: 'BISSAU' | 'REGIONS' | 'BOTH') => void;
  rentalFuelPolicy: 'CLIENT' | 'INCLUDED';
  setRentalFuelPolicy: (v: 'CLIENT' | 'INCLUDED') => void;
}

export function VehicleStepStudio(props: VehicleStepStudioProps) {
  const {
    fullName,
    setFullName,
    vehicleBodyStyle,
    setVehicleBodyStyle,
    vehicleType,
    setVehicleType,
    vehicleModel,
    setVehicleModel,
    vehicleColor,
    setVehicleColor,
    colorManuallyEdited,
    setColorManuallyEdited,
    vehiclePlate,
    setVehiclePlate,
    vehicleSeats,
    setVehicleSeats,
    vehicleYear,
    setVehicleYear,
    hasAirConditioning,
    setHasAirConditioning,
    availableForRental,
    setAvailableForRental,
    rentalScope,
    setRentalScope,
    rentalFuelPolicy,
    setRentalFuelPolicy,
  } = props;

  const [catalogModels, setCatalogModels] = useState<CatalogModelItem[]>(FALLBACK_CATALOG_MODELS);
  const [modelModalVisible, setModelModalVisible] = useState(false);
  const [modelSearch, setModelSearch] = useState('');

  useEffect(() => {
    let mounted = true;
    api
      .get('/rentals/catalog')
      .then((res) => {
        if (mounted && Array.isArray(res.data?.models) && res.data.models.length > 0) {
          setCatalogModels(res.data.models);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const currentMeta = useMemo(() => getBodyStyleMeta(vehicleBodyStyle), [vehicleBodyStyle]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return catalogModels.filter((m) => {
      const sameStyle = String(m.bodyStyle).toUpperCase() === currentMeta.key;
      if (!sameStyle) return false;
      if (!q) return true;
      return `${m.brand} ${m.model}`.toLowerCase().includes(q);
    });
  }, [catalogModels, currentMeta.key, modelSearch]);

  function handleSelectBodyStyle(styleKey: BodyStyleKey) {
    setVehicleBodyStyle(styleKey);
    const nextLegacy = getLegacyTypeForBodyStyle(styleKey, vehicleType);
    setVehicleType(nextLegacy);
    setVehicleSeats(String(getDefaultSeatsForBodyStyle(styleKey)));
    if (!colorManuallyEdited || !vehicleColor.trim()) {
      setVehicleColor(getDefaultColorForCategory(nextLegacy));
    }
  }

  function adjustSeats(delta: number) {
    const cur = parseInt(String(vehicleSeats || currentMeta.defaultSeats), 10) || currentMeta.defaultSeats;
    const next = Math.min(Math.max(cur + delta, 1), 60);
    setVehicleSeats(String(next));
  }

  function pickCatalogModel(item: CatalogModelItem) {
    setVehicleModel(`${item.brand} ${item.model}`);
    setVehicleSeats(String(item.defaultSeats || currentMeta.defaultSeats));
    setHasAirConditioning(Boolean(item.defaultAirConditioned));
    setModelModalVisible(false);
    setModelSearch('');
  }

  const seatsLabel = vehicleSeats.trim() || String(currentMeta.defaultSeats);

  return (
    <View style={s.wrap}>
      {/* Palco 3D ao vivo */}
      <View style={s.stageCard}>
        <View style={s.stageGlow} />
        <View style={s.stageTopRow}>
          <View style={s.stagePill}>
            <View style={s.liveDot} />
            <Text style={s.stagePillText}>PRÉVIA 3D AO VIVO</Text>
          </View>
          {availableForRental && (
            <View style={s.rentalLiveBadge}>
              <Ionicons name="key" size={11} color="#0F2537" />
              <Text style={s.rentalLiveBadgeText}>ALUGUEL ATIVO</Text>
            </View>
          )}
        </View>

        <View style={s.stageVehicleWrap}>
          <Vehicle3DPreview
            bodyStyle={currentMeta.key}
            color={vehicleColor || 'Branco'}
            width={248}
            height={130}
            darkStage
          />
        </View>

        <Text style={s.stageTitle} numberOfLines={1}>
          {vehicleModel.trim() || `${currentMeta.label} • ${vehicleColor.trim() || 'Branco'}`}
        </Text>
        <View style={s.stageChipsRow}>
          <View style={s.stageChip}>
            <Ionicons name="car-sport-outline" size={12} color="#CBD5E1" />
            <Text style={s.stageChipText}>{currentMeta.shortLabel}</Text>
          </View>
          <View style={s.stageChip}>
            <Ionicons name="people-outline" size={12} color="#CBD5E1" />
            <Text style={s.stageChipText}>{seatsLabel} lug.</Text>
          </View>
          <View style={s.stageChip}>
            <Ionicons name="snow-outline" size={12} color={hasAirConditioning ? '#38BDF8' : '#94A3B8'} />
            <Text style={s.stageChipText}>{hasAirConditioning ? 'Com AC' : 'Sem AC'}</Text>
          </View>
          <View style={s.stageChip}>
            <Ionicons name="color-palette-outline" size={12} color="#EAB308" />
            <Text style={s.stageChipText}>{vehicleColor.trim() || 'Branco'}</Text>
          </View>
        </View>
      </View>

      {/* Seletor visual de carroceria */}
      <Text style={s.label}>Tipo de Veículo (Carroceria 3D)</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.hScroll} contentContainerStyle={s.hScrollContent}>
        {BODY_STYLES.map((item) => {
          const active = currentMeta.key === item.key;
          return (
            <TouchableOpacity
              key={item.key}
              activeOpacity={0.86}
              onPress={() => handleSelectBodyStyle(item.key)}
              style={[s.bodyCard, active && s.bodyCardActive]}
            >
              {active && (
                <View style={s.checkBadge}>
                  <Ionicons name="checkmark" size={11} color="#0F2537" />
                </View>
              )}
              <Vehicle3DPreview
                bodyStyle={item.key}
                color={vehicleColor || 'Branco'}
                width={86}
                height={46}
              />
              <Text style={[s.bodyCardTitle, active && s.bodyCardTitleActive]} numberOfLines={1}>
                {item.shortLabel}
              </Text>
              <Text style={s.bodyCardSub} numberOfLines={1}>
                {item.defaultSeats} lug.
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Seletor Táxi vs Particular para carrocerias compatíveis */}
      {currentMeta.supportsTaxiToggle && (
        <View style={s.segmentWrap}>
          {[
            { key: 'TAXI', label: 'Táxi Urbano', icon: 'flag-outline' as const },
            { key: 'PARTICULAR', label: 'Particular / Executivo', icon: 'shield-checkmark-outline' as const },
          ].map((opt) => {
            const active = vehicleType === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                onPress={() => {
                  setVehicleType(opt.key);
                  if (!colorManuallyEdited) {
                    setVehicleColor(getDefaultColorForCategory(opt.key));
                  }
                }}
                style={[s.segmentBtn, active && s.segmentBtnActive]}
              >
                <Ionicons name={opt.icon} size={15} color={active ? '#0F2537' : '#64748B'} />
                <Text style={[s.segmentText, active && s.segmentTextActive]}>{opt.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* Nome Completo */}
      <Text style={s.label}>Nome Completo</Text>
      <TextInput
        style={s.input}
        placeholder="Ex: Mamadu Candé"
        placeholderTextColor="#94A3B8"
        value={fullName}
        onChangeText={setFullName}
      />

      {/* Marca e Modelo com catálogo pesquisável */}
      <View style={s.labelRow}>
        <Text style={s.label}>Marca e Modelo</Text>
        <TouchableOpacity onPress={() => setModelModalVisible(true)} style={s.catalogBtn}>
          <Ionicons name="list-outline" size={14} color="#0F2537" />
          <Text style={s.catalogBtnText}>Ver catálogo</Text>
        </TouchableOpacity>
      </View>
      <TextInput
        style={s.input}
        placeholder="Ex: Toyota Corolla / Prado / Hiace"
        placeholderTextColor="#94A3B8"
        value={vehicleModel}
        onChangeText={setVehicleModel}
      />

      {/* Matrícula e Ano */}
      <View style={s.row2}>
        <View style={s.col}>
          <Text style={s.label}>Matrícula / Placa</Text>
          <TextInput
            style={s.input}
            placeholder="Ex: RGB-12-34"
            placeholderTextColor="#94A3B8"
            value={vehiclePlate}
            onChangeText={setVehiclePlate}
            autoCapitalize="characters"
          />
        </View>
        <View style={[s.col, { maxWidth: 112 }]}>
          <Text style={s.label}>Ano (opc.)</Text>
          <TextInput
            style={s.input}
            placeholder="Ex: 2020"
            placeholderTextColor="#94A3B8"
            value={vehicleYear}
            onChangeText={(txt) => setVehicleYear(txt.replace(/\D/g, '').slice(0, 4))}
            keyboardType="numeric"
          />
        </View>
      </View>

      {/* Cor com pintura em tempo real */}
      <Text style={s.label}>Cor do Veículo (pinta o 3D ao vivo)</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.hScroll} contentContainerStyle={s.hScrollContent}>
        {VEHICLE_COLOR_OPTIONS.map((opt) => {
          const active = resolveVehicleColorKey(vehicleColor) === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              onPress={() => {
                setColorManuallyEdited(true);
                setVehicleColor(opt.label);
              }}
              style={[s.colorPill, active && s.colorPillActive]}
            >
              <View
                style={[
                  s.colorDot,
                  { backgroundColor: opt.hex, borderColor: opt.borderHex || 'rgba(0,0,0,0.2)' },
                ]}
              />
              <Text style={[s.colorPillText, active && s.colorPillTextActive]}>{opt.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <TextInput
        style={s.input}
        placeholder="Ou digite uma cor personalizada (ex: Prata)"
        placeholderTextColor="#94A3B8"
        value={vehicleColor}
        onChangeText={(txt) => {
          setColorManuallyEdited(true);
          setVehicleColor(txt);
        }}
      />

      {/* Lugares (todos os veículos) + Ar-condicionado */}
      <View style={s.infoCard}>
        <View style={s.seatsRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.infoCardTitle}>Lugares para passageiros</Text>
            <Text style={s.infoCardSub}>Válido para qualquer categoria (1 a 60)</Text>
          </View>
          <View style={s.stepper}>
            <TouchableOpacity onPress={() => adjustSeats(-1)} style={s.stepBtn}>
              <Feather name="minus" size={16} color="#0F2537" />
            </TouchableOpacity>
            <TextInput
              style={s.stepInput}
              value={vehicleSeats}
              onChangeText={(txt) => setVehicleSeats(txt.replace(/\D/g, '').slice(0, 2))}
              keyboardType="numeric"
              maxLength={2}
            />
            <TouchableOpacity onPress={() => adjustSeats(1)} style={s.stepBtn}>
              <Feather name="plus" size={16} color="#0F2537" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={s.divider} />

        <View style={s.switchRow}>
          <View style={s.switchLeft}>
            <View style={[s.iconBox, hasAirConditioning && { backgroundColor: '#E0F2FE' }]}>
              <Ionicons name="snow-outline" size={18} color={hasAirConditioning ? '#0284C7' : '#64748B'} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.infoCardTitle}>Ar-condicionado</Text>
              <Text style={s.infoCardSub}>Destaque nas buscas de aluguel</Text>
            </View>
          </View>
          <Switch
            value={hasAirConditioning}
            onValueChange={setHasAirConditioning}
            trackColor={{ false: '#CBD5E1', true: '#0EA5E9' }}
            thumbColor="#FFFFFF"
          />
        </View>
      </View>

      {/* Ativar Aluguel & Frete */}
      <View style={[s.rentalCard, availableForRental && s.rentalCardActive]}>
        <View style={s.switchRow}>
          <View style={s.switchLeft}>
            <View style={[s.iconBox, { backgroundColor: availableForRental ? '#FEF08A' : '#F1F5F9' }]}>
              <Ionicons name="key-outline" size={18} color="#0F2537" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.infoCardTitle}>Disponível para Aluguel & Frete</Text>
              <Text style={s.infoCardSub}>Ref: 50.000 XOF (Bissau) • 75.000 XOF (Regiões)/dia</Text>
            </View>
          </View>
          <Switch
            value={availableForRental}
            onValueChange={setAvailableForRental}
            trackColor={{ false: '#CBD5E1', true: '#EAB308' }}
            thumbColor={availableForRental ? '#0F2537' : '#FFFFFF'}
          />
        </View>

        {availableForRental && (
          <View style={s.rentalExtra}>
            <Text style={s.miniLabel}>Área de atendimento</Text>
            <View style={s.chipRow}>
              {RENTAL_SCOPE_OPTIONS.map((sc) => {
                const active = rentalScope === sc.key;
                return (
                  <TouchableOpacity
                    key={sc.key}
                    onPress={() => setRentalScope(sc.key)}
                    style={[s.miniChip, active && s.miniChipActive]}
                  >
                    <Text style={[s.miniChipText, active && s.miniChipTextActive]}>{sc.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[s.miniLabel, { marginTop: 10 }]}>Combustível padrão</Text>
            <View style={s.chipRow}>
              {FUEL_POLICY_OPTIONS.map((fp) => {
                const active = rentalFuelPolicy === fp.key;
                return (
                  <TouchableOpacity
                    key={fp.key}
                    onPress={() => setRentalFuelPolicy(fp.key)}
                    style={[s.miniChip, active && s.miniChipActive]}
                  >
                    <Text style={[s.miniChipText, active && s.miniChipTextActive]}>{fp.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={s.rentalHint}>
              Após aprovação da conta, seu veículo entra na vitrine 3D e você poderá negociar direto no app ou adicionar outros carros.
            </Text>
          </View>
        )}
      </View>

      {/* Modal de Catálogo de Modelos */}
      <Modal
        visible={modelModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModelModalVisible(false)}
      >
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Modelos • {currentMeta.label}</Text>
              <TouchableOpacity onPress={() => setModelModalVisible(false)} style={s.modalClose}>
                <Ionicons name="close" size={22} color="#0F2537" />
              </TouchableOpacity>
            </View>
            <TextInput
              style={s.modalSearch}
              placeholder="Buscar marca ou modelo..."
              placeholderTextColor="#94A3B8"
              value={modelSearch}
              onChangeText={setModelSearch}
            />
            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {filteredModels.map((item, idx) => (
                <TouchableOpacity
                  key={`${item.brand}-${item.model}-${idx}`}
                  onPress={() => pickCatalogModel(item)}
                  style={s.modelRow}
                >
                  <Vehicle3DPreview
                    bodyStyle={item.bodyStyle}
                    color={vehicleColor || 'Branco'}
                    width={64}
                    height={34}
                  />
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={s.modelRowTitle}>{item.brand} {item.model}</Text>
                    <Text style={s.modelRowSub}>
                      {item.defaultSeats} lug. • {item.defaultAirConditioned ? 'Com AC padrão' : 'Sem AC padrão'}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color="#94A3B8" />
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                onPress={() => {
                  setModelModalVisible(false);
                  setModelSearch('');
                }}
                style={[s.modelRow, { borderBottomWidth: 0 }]}
              >
                <View style={s.otherIcon}>
                  <Ionicons name="create-outline" size={18} color="#0F2537" />
                </View>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={s.modelRowTitle}>Outro modelo (digitar manualmente)</Text>
                  <Text style={s.modelRowSub}>Mantém o visual 3D {currentMeta.shortLabel}</Text>
                </View>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: 8 },
  stageCard: {
    backgroundColor: '#0B1D2C',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 14,
    marginBottom: 16,
    alignItems: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#1E3A5F',
  },
  stageGlow: {
    position: 'absolute',
    top: -18,
    width: 240,
    height: 120,
    borderRadius: 120,
    backgroundColor: '#38BDF8',
    opacity: 0.12,
  },
  stageTopRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  stagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    gap: 5,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#22C55E' },
  stagePillText: { fontSize: 10, fontWeight: '800', color: '#E2E8F0', letterSpacing: 0.6 },
  rentalLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EAB308',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 99,
    gap: 4,
  },
  rentalLiveBadgeText: { fontSize: 10, fontWeight: '900', color: '#0F2537' },
  stageVehicleWrap: { marginVertical: 2 },
  stageTitle: { fontSize: 15, fontWeight: '900', color: '#FFFFFF', marginTop: 2 },
  stageChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
  },
  stageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 99,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  stageChipText: { fontSize: 11, fontWeight: '700', color: '#E2E8F0' },
  label: { fontSize: 12.5, fontWeight: '800', color: '#1E293B', marginBottom: 6 },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  catalogBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF08A',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
  },
  catalogBtnText: { fontSize: 11.5, fontWeight: '800', color: '#0F2537' },
  hScroll: { marginBottom: 12 },
  hScrollContent: { paddingRight: 12, gap: 8 },
  bodyCard: {
    width: 102,
    borderRadius: 15,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    marginRight: 8,
  },
  bodyCardActive: {
    backgroundColor: '#FEFCE8',
    borderColor: '#EAB308',
    borderWidth: 2,
  },
  checkBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EAB308',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  bodyCardTitle: { fontSize: 11.5, fontWeight: '800', color: '#334155', marginTop: 2 },
  bodyCardTitleActive: { color: '#0F2537' },
  bodyCardSub: { fontSize: 10, fontWeight: '600', color: '#64748B' },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 4,
    gap: 4,
    marginBottom: 14,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
  },
  segmentBtnActive: { backgroundColor: '#FFFFFF', elevation: 2 },
  segmentText: { fontSize: 12, fontWeight: '700', color: '#64748B' },
  segmentTextActive: { color: '#0F2537', fontWeight: '800' },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.2,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14.5,
    color: '#0F2537',
    marginBottom: 12,
  },
  row2: { flexDirection: 'row', gap: 10 },
  col: { flex: 1 },
  colorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 99,
    marginRight: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  colorPillActive: { backgroundColor: '#0F2537', borderColor: '#0F2537' },
  colorDot: { width: 14, height: 14, borderRadius: 7, marginRight: 6, borderWidth: 1 },
  colorPillText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  colorPillTextActive: { color: '#FFFFFF' },
  infoCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.2,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 13,
    marginBottom: 12,
  },
  seatsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  infoCardTitle: { fontSize: 13.5, fontWeight: '800', color: '#0F2537' },
  infoCardSub: { fontSize: 11.5, color: '#64748B', marginTop: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepInput: {
    width: 44,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '900',
    color: '#0F2537',
    padding: 0,
  },
  divider: { height: 1, backgroundColor: '#E2E8F0', marginVertical: 11 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  switchLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rentalCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 13,
    marginBottom: 16,
  },
  rentalCardActive: { backgroundColor: '#FEFCE8', borderColor: '#EAB308' },
  rentalExtra: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#FDE047' },
  miniLabel: { fontSize: 11.5, fontWeight: '800', color: '#475569', marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  miniChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  miniChipActive: { backgroundColor: '#0F2537', borderColor: '#0F2537' },
  miniChipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  miniChipTextActive: { color: '#EAB308' },
  rentalHint: { fontSize: 11, color: '#64748B', marginTop: 10, lineHeight: 15 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.58)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    paddingBottom: 28,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 16.5, fontWeight: '900', color: '#0F2537' },
  modalClose: { padding: 4 },
  modalSearch: {
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F2537',
    marginBottom: 10,
  },
  modelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modelRowTitle: { fontSize: 14, fontWeight: '800', color: '#0F2537' },
  modelRowSub: { fontSize: 11.5, color: '#64748B', marginTop: 1 },
  otherIcon: {
    width: 64,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
});