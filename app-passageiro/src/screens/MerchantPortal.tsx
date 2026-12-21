import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  ActivityIndicator,
  RefreshControl,
  Image,
  Platform,
  Modal,
  KeyboardAvoidingView,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';

type MerchantTab = 'ORDERS' | 'CATALOG' | 'PROFILE' | 'WALLET';
type OrderFilter = 'PENDING' | 'PREPARING' | 'DELIVERY' | 'DONE' | 'ALL';
type CatalogFilter = 'ALL' | 'ACTIVE' | 'PAUSED' | 'PROMO';

interface DayHours {
  closed: boolean;
  open: string;
  close: string;
}

interface WeeklyHours {
  enabled: boolean;
  days: Record<string, DayHours>;
}

const VERTICAL_OPTIONS: Array<{ id: string; label: string; short: string; icon3d: Illustration3DType }> = [
  { id: 'RESTAURANT', label: 'Restaurante', short: 'Restaurante', icon3d: 'food' },
  { id: 'GROCERY', label: 'Mercado', short: 'Mercado', icon3d: 'grocery' },
  { id: 'PHARMACY', label: 'Farmácia', short: 'Farmácia', icon3d: 'pharmacy' },
  { id: 'ELECTRONICS', label: 'Eletrônicos', short: 'Eletrônicos', icon3d: 'electronics' },
  { id: 'FASHION', label: 'Moda & Loja', short: 'Moda', icon3d: 'fashion' },
  { id: 'COSMETICS', label: 'Cosméticos', short: 'Cosméticos', icon3d: 'cosmetics' },
];

const BISSAU_NEIGHBORHOODS = [
  'Centro',
  'Bairro Militar',
  'Bandim',
  'Antula',
  'Ajuda',
  'Penha',
  'Mindará',
  'Luanda',
  'Quelele',
  'Plubá',
];

const FASHION_SIZE_CHIPS = ['PP', 'P', 'M', 'G', 'GG', 'XG', '36', '38', '40', '42', '44'];
const FASHION_COLOR_CHIPS = ['Preto', 'Branco', 'Azul', 'Vermelho', 'Verde', 'Dourado', 'Bege'];

const DAY_ORDER: Array<{ key: string; label: string; short: string }> = [
  { key: '1', label: 'Segunda-feira', short: 'Seg' },
  { key: '2', label: 'Terça-feira', short: 'Ter' },
  { key: '3', label: 'Quarta-feira', short: 'Qua' },
  { key: '4', label: 'Quinta-feira', short: 'Qui' },
  { key: '5', label: 'Sexta-feira', short: 'Sex' },
  { key: '6', label: 'Sábado', short: 'Sáb' },
  { key: '0', label: 'Domingo', short: 'Dom' },
];

const ORDER_STATUS_META: Record<string, { label: string; bg: string; fg: string; icon: keyof typeof Ionicons.glyphMap }> = {
  PENDING_PAYMENT: { label: 'Aguardando Pagamento', bg: '#FEF3C7', fg: '#B45309', icon: 'time-outline' },
  AWAITING_STORE: { label: 'Novo Pedido • Aceitar!', bg: '#DCFCE7', fg: '#15803D', icon: 'notifications' },
  PREPARING: { label: 'Em Preparo', bg: '#DBEAFE', fg: '#1D4ED8', icon: 'flame-outline' },
  READY_FOR_PICKUP: { label: 'Pronto • Aguardando Motoboy', bg: '#FEF9C3', fg: '#A16207', icon: 'cube-outline' },
  DRIVER_ASSIGNED: { label: 'Entregador a Caminho', bg: '#E0E7FF', fg: '#4338CA', icon: 'bicycle-outline' },
  OUT_FOR_DELIVERY: { label: 'Em Rota de Entrega', bg: '#F3E8FF', fg: '#7E22CE', icon: 'navigate-outline' },
  DELIVERED: { label: 'Entregue', bg: '#DCFCE7', fg: '#166534', icon: 'checkmark-circle' },
  CANCELLED_BY_CUSTOMER: { label: 'Cancelado (Cliente)', bg: '#FEE2E2', fg: '#B91C1C', icon: 'close-circle' },
  CANCELLED_BY_STORE: { label: 'Recusado pela Loja', bg: '#FEE2E2', fg: '#B91C1C', icon: 'close-circle' },
  CANCELLED_TIMEOUT: { label: 'Expirado (SLA)', bg: '#FEE2E2', fg: '#B91C1C', icon: 'alarm-outline' },
};

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

function makeDefaultWeeklyHours(enabled = false, open = '08:00', close = '22:00', sundayClosed = false): WeeklyHours {
  const days: Record<string, DayHours> = {};
  for (let i = 0; i < 7; i++) {
    days[String(i)] = {
      closed: sundayClosed && i === 0,
      open,
      close,
    };
  }
  return { enabled, days };
}

function normalizeClientWeeklyHours(raw: any): WeeklyHours {
  if (!raw || typeof raw !== 'object') return makeDefaultWeeklyHours(false);
  const srcDays = raw.days && typeof raw.days === 'object' ? raw.days : {};
  const days: Record<string, DayHours> = {};
  for (let i = 0; i < 7; i++) {
    const k = String(i);
    const d = srcDays[k];
    days[k] = {
      closed: Boolean(d?.closed),
      open: typeof d?.open === 'string' && HHMM_REGEX.test(d.open.trim()) ? d.open.trim() : '08:00',
      close: typeof d?.close === 'string' && HHMM_REGEX.test(d.close.trim()) ? d.close.trim() : '22:00',
    };
  }
  return { enabled: Boolean(raw.enabled), days };
}

function formatXof(value: any): string {
  const n = Math.round(Number(value) || 0);
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' XOF';
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseOpts(raw: any): any {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const p = JSON.parse(String(raw));
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

function getVerticalLabel(v?: string): string {
  return VERTICAL_OPTIONS.find((x) => x.id === v)?.label || 'Loja';
}

function getVerticalIcon3d(v?: string): Illustration3DType {
  return VERTICAL_OPTIONS.find((x) => x.id === v)?.icon3d || 'food';
}

function toggleListToken(csv: string, token: string): string {
  const items = csv
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const exists = items.some((x) => x.toLowerCase() === token.toLowerCase());
  const next = exists
    ? items.filter((x) => x.toLowerCase() !== token.toLowerCase())
    : [...items, token];
  return next.join(', ');
}

function paymentLabel(method?: string): string {
  if (method === 'ORANGE_MONEY') return 'Orange Money';
  if (method === 'MTN_MOMO') return 'MTN MoMo';
  return 'Dinheiro';
}

function playMerchantChime() {
  try {
    const win: any = typeof globalThis !== 'undefined' ? (globalThis as any).window : undefined;
    const AudioCtx = win?.AudioContext || win?.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [660, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.08, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.26);
    });
  } catch {}
}

function triggerSafeBrowserNotification(title: string, body: string) {
  try {
    const win: any = typeof globalThis !== 'undefined' ? (globalThis as any).window : undefined;
    if (!win || typeof win.Notification === 'undefined') return;
    if (win.Notification.permission === 'granted') {
      new win.Notification(title, { body });
    }
  } catch {}
}

async function uploadImageAsset(asset: ImagePicker.ImagePickerAsset, prefix: string): Promise<string> {
  const extMatch = (asset.fileName || asset.uri || '').match(/\.(png|webp|jpeg|jpg)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const safeExt = ext === 'jpeg' ? 'jpg' : ext;
  const mime = asset.mimeType || (safeExt === 'png' ? 'image/png' : safeExt === 'webp' ? 'image/webp' : 'image/jpeg');
  const filename = `${prefix}_${Date.now()}.${safeExt}`;

  const formData = new FormData();
  if (Platform.OS === 'web') {
    const anyAsset = asset as any;
    if (anyAsset.file && typeof File !== 'undefined' && anyAsset.file instanceof File) {
      formData.append('image', anyAsset.file, filename);
    } else {
      const resp = await fetch(asset.uri);
      const blob = await resp.blob();
      formData.append('image', blob, filename);
    }
  } else {
    formData.append('image', {
      uri: asset.uri,
      name: filename,
      type: mime,
    } as any);
  }

  const upRes = await api.post('/marketplace/merchant/upload-image', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  if (upRes.data?.imageUrl) return String(upRes.data.imageUrl);
  if (upRes.data?.relativeUrl) return String(upRes.data.relativeUrl);
  throw new Error('Servidor não retornou URL da foto.');
}

interface PreviewCardProps {
  name: string;
  vertical: string;
  neighborhood: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  prepMinutes: string;
  minOrder: string;
  acceptsCash: boolean;
  acceptsOrange: boolean;
  acceptsMtn: boolean;
  freeDeliveryMin?: string;
  isOpen?: boolean;
  todayHoursLabel?: string;
  ratingAvg?: number;
}

function StorefrontLivePreview(props: PreviewCardProps) {
  const {
    name,
    vertical,
    neighborhood,
    logoUrl,
    bannerUrl,
    prepMinutes,
    minOrder,
    acceptsCash,
    acceptsOrange,
    acceptsMtn,
    freeDeliveryMin,
    isOpen = true,
    todayHoursLabel,
    ratingAvg = 5.0,
  } = props;

  return (
    <View style={styles.previewCard}>
      <View style={styles.previewBannerWrap}>
        {bannerUrl ? (
          <Image source={{ uri: bannerUrl }} style={styles.previewBannerImg} resizeMode="cover" />
        ) : (
          <LinearGradient
            colors={['#060B14', '#0C1E24', '#0E2D28']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.previewBannerFallback}
          >
            <Illustration3D type={getVerticalIcon3d(vertical)} size={48} />
            <Text style={styles.previewBannerHint}>Pré-visualização da capa (16:9)</Text>
          </LinearGradient>
        )}
        <LinearGradient
          colors={['rgba(6,11,20,0.0)', 'rgba(6,11,20,0.82)']}
          style={styles.previewBannerOverlay}
        />
        <View style={[styles.previewStatusPill, { backgroundColor: isOpen ? '#00A87E' : '#EF4444' }]}>
          <View style={styles.previewStatusDot} />
          <Text style={styles.previewStatusText}>{isOpen ? 'Aberto agora' : 'Fechado'}</Text>
        </View>
        {Number(freeDeliveryMin) > 0 && (
          <View style={styles.previewPromoPill}>
            <Ionicons name="bicycle" size={11} color="#0B1220" />
            <Text style={styles.previewPromoPillText}>Grátis + {formatXof(freeDeliveryMin)}</Text>
          </View>
        )}
      </View>

      <View style={styles.previewBody}>
        <View style={styles.previewLogoRow}>
          <View style={styles.previewLogoWrap}>
            {logoUrl ? (
              <Image source={{ uri: logoUrl }} style={styles.previewLogoImg} resizeMode="cover" />
            ) : (
              <View style={styles.previewLogoFallback}>
                <Illustration3D type={getVerticalIcon3d(vertical)} size={34} />
              </View>
            )}
          </View>
          <View style={styles.previewRatingPill}>
            <Ionicons name="star" size={12} color="#EAB308" />
            <Text style={styles.previewRatingText}>{Number(ratingAvg || 5).toFixed(1)}</Text>
          </View>
        </View>

        <Text style={styles.previewName} numberOfLines={1}>
          {name.trim() || 'Nome da sua loja'}
        </Text>
        <Text style={styles.previewMeta} numberOfLines={1}>
          {getVerticalLabel(vertical)} • {neighborhood || 'Bissau'} • {prepMinutes || '25'} min
        </Text>

        <View style={styles.previewChipsRow}>
          {Number(minOrder) > 0 && (
            <View style={styles.previewInfoChip}>
              <Text style={styles.previewInfoChipText}>Mín. {formatXof(minOrder)}</Text>
            </View>
          )}
          {todayHoursLabel ? (
            <View style={styles.previewInfoChip}>
              <Ionicons name="time-outline" size={11} color="#94A3B8" />
              <Text style={styles.previewInfoChipText}>{todayHoursLabel}</Text>
            </View>
          ) : null}
          {acceptsCash && (
            <View style={[styles.previewPayChip, { backgroundColor: '#0E2421' }]}>
              <Text style={[styles.previewPayChipText, { color: '#047857' }]}>Dinheiro</Text>
            </View>
          )}
          {acceptsOrange && (
            <View style={[styles.previewPayChip, { backgroundColor: '#29190E' }]}>
              <Text style={[styles.previewPayChipText, { color: '#C2410C' }]}>Orange</Text>
            </View>
          )}
          {acceptsMtn && (
            <View style={[styles.previewPayChip, { backgroundColor: '#241D0F' }]}>
              <Text style={[styles.previewPayChipText, { color: '#A16207' }]}>MTN</Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

interface WeeklyHoursEditorProps {
  value: WeeklyHours;
  onChange: (next: WeeklyHours) => void;
}

function WeeklyHoursEditor({ value, onChange }: WeeklyHoursEditorProps) {
  const applyPreset = (preset: 'ALL' | 'WEEK' | 'NIGHT' | 'OFF') => {
    if (preset === 'OFF') {
      onChange({ ...value, enabled: false });
      return;
    }
    if (preset === 'ALL') onChange(makeDefaultWeeklyHours(true, '08:00', '22:00', false));
    if (preset === 'WEEK') onChange(makeDefaultWeeklyHours(true, '08:00', '20:00', true));
    if (preset === 'NIGHT') onChange(makeDefaultWeeklyHours(true, '18:00', '02:00', false));
  };

  const updateDay = (dayKey: string, patch: Partial<DayHours>) => {
    onChange({
      ...value,
      days: {
        ...value.days,
        [dayKey]: {
          ...value.days[dayKey],
          ...patch,
        },
      },
    });
  };

  return (
    <View style={styles.scheduleWrap}>
      <View style={styles.switchRow}>
        <View style={{ flex: 1, paddingRight: 10 }}>
          <Text style={styles.switchTitle}>Horário automático (Guiné-Bissau GMT+0)</Text>
          <Text style={styles.switchDesc}>
            Abre e fecha a loja sozinho nos horários abaixo. Desativado = abre/fecha manualmente.
          </Text>
        </View>
        <Switch
          value={value.enabled}
          onValueChange={(v) => onChange({ ...value, enabled: v })}
          trackColor={{ false: '#25324A', true: '#10B981' }}
          thumbColor="#FFFFFF"
        />
      </View>

      <View style={styles.presetRow}>
        <TouchableOpacity style={styles.presetChip} onPress={() => applyPreset('ALL')}>
          <Text style={styles.presetChipText}>Todo dia 08–22h</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.presetChip} onPress={() => applyPreset('WEEK')}>
          <Text style={styles.presetChipText}>Seg–Sáb 08–20h</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.presetChip} onPress={() => applyPreset('NIGHT')}>
          <Text style={styles.presetChipText}>Noite 18–02h</Text>
        </TouchableOpacity>
        {value.enabled && (
          <TouchableOpacity style={[styles.presetChip, styles.presetChipMuted]} onPress={() => applyPreset('OFF')}>
            <Text style={[styles.presetChipText, { color: '#64748B' }]}>Flexível</Text>
          </TouchableOpacity>
        )}
      </View>

      {value.enabled && (
        <View style={styles.daysList}>
          {DAY_ORDER.map(({ key, label, short }) => {
            const d = value.days[key] || { closed: false, open: '08:00', close: '22:00' };
            const openValid = HHMM_REGEX.test(d.open);
            const closeValid = HHMM_REGEX.test(d.close);
            return (
              <View key={key} style={styles.dayRow}>
                <TouchableOpacity
                  style={styles.dayToggle}
                  onPress={() => updateDay(key, { closed: !d.closed })}
                >
                  <View style={[styles.dayCheck, !d.closed && styles.dayCheckActive]}>
                    {!d.closed && <Ionicons name="checkmark" size={12} color="#FFFFFF" />}
                  </View>
                  <Text style={[styles.dayLabel, d.closed && { color: '#94A3B8' }]} numberOfLines={1}>
                    {short} <Text style={styles.dayLabelFull}>• {label.split('-')[0]}</Text>
                  </Text>
                </TouchableOpacity>

                {d.closed ? (
                  <View style={styles.dayClosedBadge}>
                    <Text style={styles.dayClosedText}>Fechado</Text>
                  </View>
                ) : (
                  <View style={styles.dayTimesRow}>
                    <TextInput
                      style={[styles.timeInput, !openValid && styles.timeInputError]}
                      value={d.open}
                      onChangeText={(t) => updateDay(key, { open: t })}
                      placeholder="08:00"
                      placeholderTextColor="#94A3B8"
                      maxLength={5}
                    />
                    <Text style={styles.timeSep}>às</Text>
                    <TextInput
                      style={[styles.timeInput, !closeValid && styles.timeInputError]}
                      value={d.close}
                      onChangeText={(t) => updateDay(key, { close: t })}
                      placeholder="22:00"
                      placeholderTextColor="#94A3B8"
                      maxLength={5}
                    />
                  </View>
                )}
              </View>
            );
          })}
          <Text style={styles.helperText}>Formato 24h (ex: 08:00 às 22:00). Suporta virada de madrugada (ex: 18:00 às 02:00).</Text>
        </View>
      )}
    </View>
  );
}

export function MerchantPortal() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { width } = useWindowDimensions();
  const isDesktop = width >= 920;

  const [stores, setStores] = useState<any[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const selectedStoreIdRef = useRef<string | null>(null);
  selectedStoreIdRef.current = selectedStoreId;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<MerchantTab>('ORDERS');
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('ALL');
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>('ALL');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<string>('ALL');
  const [catalogSearch, setCatalogSearch] = useState('');

  const [orders, setOrders] = useState<any[]>([]);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const knownPendingIdsRef = useRef<Set<string>>(new Set());
  const firstOrdersLoadRef = useRef(true);

  const [uploadingMedia, setUploadingMedia] = useState<string | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);

  // Confirmacoes em 2 toques (evita Alert.alert que falha na Web)
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<string | null>(null);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  // Criacao de nova loja
  const [creatingStore, setCreatingStore] = useState(false);
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreVertical, setNewStoreVertical] = useState('RESTAURANT');
  const [newStoreDesc, setNewStoreDesc] = useState('');
  const [newStoreAddress, setNewStoreAddress] = useState('Centro, Bissau');
  const [newStoreNeighborhood, setNewStoreNeighborhood] = useState('Centro');
  const [newStoreLat, setNewStoreLat] = useState('11.8636');
  const [newStoreLng, setNewStoreLng] = useState('-15.5977');
  const [newStorePhone, setNewStorePhone] = useState('');
  const [newStorePrep, setNewStorePrep] = useState('25');
  const [newStoreMinOrder, setNewStoreMinOrder] = useState('1000');
  const [newStoreRadius, setNewStoreRadius] = useState('12');
  const [newStoreLogo, setNewStoreLogo] = useState<string | null>(null);
  const [newStoreBanner, setNewStoreBanner] = useState<string | null>(null);
  const [newAcceptsCash, setNewAcceptsCash] = useState(true);
  const [newAcceptsOrange, setNewAcceptsOrange] = useState(true);
  const [newAcceptsMtn, setNewAcceptsMtn] = useState(false);
  const [newPayoutProvider, setNewPayoutProvider] = useState<'ORANGE_MONEY' | 'MTN_MOMO'>('ORANGE_MONEY');
  const [newPayoutPhone, setNewPayoutPhone] = useState('');
  const [newPayoutName, setNewPayoutName] = useState('');
  const [newWeeklyHours, setNewWeeklyHours] = useState<WeeklyHours>(makeDefaultWeeklyHours(false));
  const [acceptedMerchantTerms, setAcceptedMerchantTerms] = useState(false);
  const [merchantTermsOpen, setMerchantTermsOpen] = useState(false);
  const [savingStore, setSavingStore] = useState(false);

  // Edicao de perfil da loja ativa
  const [editStoreName, setEditStoreName] = useState('');
  const [editStoreVertical, setEditStoreVertical] = useState('RESTAURANT');
  const [editStoreDesc, setEditStoreDesc] = useState('');
  const [editStoreAddress, setEditStoreAddress] = useState('');
  const [editStoreNeighborhood, setEditStoreNeighborhood] = useState('Centro');
  const [editStoreLat, setEditStoreLat] = useState('11.8636');
  const [editStoreLng, setEditStoreLng] = useState('-15.5977');
  const [editStoreRadius, setEditStoreRadius] = useState('12');
  const [editStorePhone, setEditStorePhone] = useState('');
  const [editStorePrep, setEditStorePrep] = useState('25');
  const [editStoreMinOrder, setEditStoreMinOrder] = useState('1000');
  const [editFreeDeliveryMin, setEditFreeDeliveryMin] = useState('');
  const [editSlaMinutes, setEditSlaMinutes] = useState('6');
  const [editStoreLogo, setEditStoreLogo] = useState<string | null>(null);
  const [editStoreBanner, setEditStoreBanner] = useState<string | null>(null);
  const [editAcceptsCash, setEditAcceptsCash] = useState(true);
  const [editAcceptsOrange, setEditAcceptsOrange] = useState(true);
  const [editAcceptsMtn, setEditAcceptsMtn] = useState(false);
  const [editPayoutProvider, setEditPayoutProvider] = useState<'ORANGE_MONEY' | 'MTN_MOMO'>('ORANGE_MONEY');
  const [editPayoutPhone, setEditPayoutPhone] = useState('');
  const [editPayoutName, setEditPayoutName] = useState('');
  const [editWeeklyHours, setEditWeeklyHours] = useState<WeeklyHours>(makeDefaultWeeklyHours(false));
  const [updatingStoreProfile, setUpdatingStoreProfile] = useState(false);
  const [togglingOpen, setTogglingOpen] = useState(false);

  // Categorias
  const [newCategoryName, setNewCategoryName] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');

  // Editor rapido de produto
  const [productEditorOpen, setProductEditorOpen] = useState(false);
  const [showMoreProductDetails, setShowMoreProductDetails] = useState(false);
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodPromoPrice, setProdPromoPrice] = useState('');
  const [prodStock, setProdStock] = useState('');
  const [prodCategoryId, setProdCategoryId] = useState<string>('');
  const [prodCategoryText, setProdCategoryText] = useState('');
  const [prodSizes, setProdSizes] = useState('');
  const [prodColors, setProdColors] = useState('');
  const [prodWarranty, setProdWarranty] = useState('');
  const [prodCondition, setProdCondition] = useState<'NEW' | 'REFURBISHED'>('NEW');
  const [prodVoltage, setProdVoltage] = useState('');
  const [prodRequiresRx, setProdRequiresRx] = useState(false);
  const [prodActiveIngredient, setProdActiveIngredient] = useState('');
  const [prodDosage, setProdDosage] = useState('');
  const [prodLaboratory, setProdLaboratory] = useState('');
  const [prodAvailable, setProdAvailable] = useState(true);
  const [prodIsPerishable, setProdIsPerishable] = useState(true);
  const [prodImageUrl, setProdImageUrl] = useState<string | null>(null);
  const [prodGallery, setProdGallery] = useState<string[]>(['', '', '', '']);
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [prodHighlights, setProdHighlights] = useState('');
  const [prodBrandOrigin, setProdBrandOrigin] = useState('');
  const [prodMaterialIngredients, setProdMaterialIngredients] = useState('');
  const [prodWeightPortion, setProdWeightPortion] = useState('');
  const [prodSizeGuide, setProdSizeGuide] = useState('');
  const [prodPrepMinutes, setProdPrepMinutes] = useState('15');
  const [inlineQuickCat, setInlineQuickCat] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);

  // Pedidos: PIN, chat e serial
  const [pinModalOrder, setPinModalOrder] = useState<any | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [finalizingPin, setFinalizingPin] = useState(false);
  const [serialDrafts, setSerialDrafts] = useState<Record<string, string>>({});
  const [savingSerialId, setSavingSerialId] = useState<string | null>(null);

  const [chatOrder, setChatOrder] = useState<any | null>(null);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  // Carteira & exclusao
  const [payoutAmount, setPayoutAmount] = useState('');
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [deletionModalOpen, setDeletionModalOpen] = useState(false);
  const [deletionReason, setDeletionReason] = useState('');
  const [submittingDeletion, setSubmittingDeletion] = useState(false);

  const activeStore = useMemo(
    () => stores.find((s) => s.id === selectedStoreId) || stores[0] || null,
    [stores, selectedStoreId]
  );

  // Auto-ocultar toast depois de 5s
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  // Sincronizar formulario de edicao com loja ativa
  useEffect(() => {
    if (!activeStore) return;
    setEditStoreName(activeStore.name || '');
    setEditStoreVertical(activeStore.vertical || 'RESTAURANT');
    setEditStoreDesc(activeStore.description || '');
    setEditStoreAddress(activeStore.address || '');
    setEditStoreNeighborhood(activeStore.neighborhood || 'Centro');
    setEditStoreLat(String(activeStore.latitude ?? 11.8636));
    setEditStoreLng(String(activeStore.longitude ?? -15.5977));
    setEditStoreRadius(String(activeStore.deliveryRadiusKm ?? 12));
    setEditStorePhone(activeStore.whatsappPhone || '');
    setEditStorePrep(String(activeStore.prepTimeMinutes || 25));
    setEditStoreMinOrder(String(Math.round(Number(activeStore.minOrderXof) || 0)));
    setEditFreeDeliveryMin(activeStore.freeDeliveryMinXof ? String(Math.round(Number(activeStore.freeDeliveryMinXof))) : '');
    setEditSlaMinutes(String(activeStore.slaMinutes || 6));
    setEditStoreLogo(activeStore.logoUrl || null);
    setEditStoreBanner(activeStore.bannerUrl || null);
    setEditAcceptsCash(activeStore.acceptsCash !== false);
    setEditAcceptsOrange(activeStore.acceptsOrangeMoney !== false);
    setEditAcceptsMtn(Boolean(activeStore.acceptsMtnMomo));
    setEditPayoutProvider(activeStore.payoutProvider === 'MTN_MOMO' ? 'MTN_MOMO' : 'ORANGE_MONEY');
    setEditPayoutPhone(activeStore.payoutPhone || activeStore.whatsappPhone || '');
    setEditPayoutName(activeStore.payoutAccountName || activeStore.ownerName || '');
    setEditWeeklyHours(normalizeClientWeeklyHours(activeStore.weeklyHours));
  }, [activeStore?.id, activeStore?.updatedAt]);

  const loadMyStores = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await api.get('/marketplace/merchant/my-stores');
      const list = Array.isArray(res.data?.stores) ? res.data.stores : [];
      setStores(list);
      const current = selectedStoreIdRef.current;
      if (list.length > 0 && (!current || !list.some((s: any) => s.id === current))) {
        setSelectedStoreId(list[0].id);
      }
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.response?.data?.error || 'Faça login para gerenciar sua loja.',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadStoreOrders = useCallback(async () => {
    if (!activeStore?.id) return;
    try {
      const res = await api.get(`/marketplace/merchant/stores/${activeStore.id}/orders`);
      const list = Array.isArray(res.data?.orders) ? res.data.orders : [];
      setOrders(list);

      const awaiting = list.filter((o: any) => o.status === 'AWAITING_STORE');
      let hasBrandNew = false;
      awaiting.forEach((o: any) => {
        if (!knownPendingIdsRef.current.has(o.id)) {
          knownPendingIdsRef.current.add(o.id);
          if (!firstOrdersLoadRef.current) hasBrandNew = true;
        }
      });
      firstOrdersLoadRef.current = false;
      if (hasBrandNew) {
        playMerchantChime();
        triggerSafeBrowserNotification(
          `Novo Pedido em ${activeStore.name}!`,
          'Abra o Portal do Parceiro para aceitar o pedido.'
        );
      }
    } catch {}
  }, [activeStore?.id, activeStore?.name]);

  useEffect(() => {
    loadMyStores();
  }, [loadMyStores]);

  useEffect(() => {
    if (!activeStore?.id) return;
    firstOrdersLoadRef.current = true;
    knownPendingIdsRef.current = new Set();
    loadStoreOrders();
    const interval = setInterval(loadStoreOrders, 12000);
    return () => clearInterval(interval);
  }, [activeStore?.id, loadStoreOrders]);

  // Pedir permissao de notificacao na Web (silencioso)
  useEffect(() => {
    try {
      const win: any = typeof globalThis !== 'undefined' ? (globalThis as any).window : undefined;
      if (win?.Notification && win.Notification.permission === 'default') {
        win.Notification.requestPermission?.().catch(() => {});
      }
    } catch {}
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadMyStores(true), loadStoreOrders()]);
  };

  // Upload de logo / banner
  const pickStoreImage = async (
    target: 'newLogo' | 'newBanner' | 'editLogo' | 'editBanner',
    aspect: [number, number]
  ) => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect,
        quality: 0.82,
        base64: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setUploadingMedia(target);
      let finalUri = '';
      try {
        finalUri = await uploadImageAsset(asset, target);
      } catch {
        if (asset.base64 && asset.base64.length < 900000) {
          finalUri = 'data:image/jpeg;base64,' + asset.base64;
        } else {
          setNotice({ type: 'error', text: 'Falha ao enviar a foto. Tente uma imagem menor.' });
          return;
        }
      }
      if (target === 'newLogo') setNewStoreLogo(finalUri);
      if (target === 'newBanner') setNewStoreBanner(finalUri);
      if (target === 'editLogo') setEditStoreLogo(finalUri);
      if (target === 'editBanner') setEditStoreBanner(finalUri);
      setNotice({ type: 'success', text: 'Imagem carregada! Salve para aplicar na vitrine.' });
    } catch {
      setNotice({ type: 'error', text: 'Não foi possível abrir a galeria.' });
    } finally {
      setUploadingMedia(null);
    }
  };

  const handleUseGps = async (target: 'new' | 'edit') => {
    try {
      setLocatingGps(true);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setNotice({ type: 'error', text: 'Permissão de localização negada. Digite o endereço ou libere o GPS.' });
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const lat = pos.coords.latitude.toFixed(6);
      const lng = pos.coords.longitude.toFixed(6);
      if (target === 'new') {
        setNewStoreLat(lat);
        setNewStoreLng(lng);
      } else {
        setEditStoreLat(lat);
        setEditStoreLng(lng);
      }
      setNotice({ type: 'success', text: `GPS capturado com sucesso (${lat}, ${lng}).` });
    } catch {
      setNotice({ type: 'error', text: 'Não foi possível capturar o GPS agora. Tente novamente.' });
    } finally {
      setLocatingGps(false);
    }
  };

  const validateWeeklyHours = (wh: WeeklyHours): boolean => {
    if (!wh.enabled) return true;
    for (const key of Object.keys(wh.days)) {
      const d = wh.days[key];
      if (!d.closed && (!HHMM_REGEX.test(d.open.trim()) || !HHMM_REGEX.test(d.close.trim()))) {
        setNotice({ type: 'error', text: 'Revise os horários usando formato 24h (ex: 08:00 e 22:00).' });
        return false;
      }
    }
    return true;
  };

  const handleTogglePayment = (
    target: 'new' | 'edit',
    field: 'cash' | 'orange' | 'mtn',
    nextVal: boolean
  ) => {
    const c = target === 'new' ? newAcceptsCash : editAcceptsCash;
    const o = target === 'new' ? newAcceptsOrange : editAcceptsOrange;
    const m = target === 'new' ? newAcceptsMtn : editAcceptsMtn;
    const nextC = field === 'cash' ? nextVal : c;
    const nextO = field === 'orange' ? nextVal : o;
    const nextM = field === 'mtn' ? nextVal : m;
    if (!nextC && !nextO && !nextM) {
      setNotice({ type: 'error', text: 'Mantenha pelo menos uma forma de pagamento ativa.' });
      return;
    }
    if (target === 'new') {
      if (field === 'cash') setNewAcceptsCash(nextVal);
      if (field === 'orange') setNewAcceptsOrange(nextVal);
      if (field === 'mtn') setNewAcceptsMtn(nextVal);
    } else {
      if (field === 'cash') setEditAcceptsCash(nextVal);
      if (field === 'orange') setEditAcceptsOrange(nextVal);
      if (field === 'mtn') setEditAcceptsMtn(nextVal);
    }
  };

  // Criar nova loja
  const handleCreateStore = async () => {
    if (newStoreName.trim().length < 3) {
      setNotice({ type: 'error', text: 'Informe o nome da loja (mínimo 3 caracteres).' });
      return;
    }
    if (newStoreAddress.trim().length < 5) {
      setNotice({ type: 'error', text: 'Informe o endereço completo da loja.' });
      return;
    }
    if (newStorePhone.replace(/\D/g, '').length < 7) {
      setNotice({ type: 'error', text: 'Informe um WhatsApp/SMS válido.' });
      return;
    }
    if (!acceptedMerchantTerms) {
      setNotice({ type: 'error', text: 'Aceite os Termos de Parceria para continuar.' });
      return;
    }
    if (!validateWeeklyHours(newWeeklyHours)) return;

    try {
      setSavingStore(true);
      const res = await api.post('/marketplace/merchant/register', {
        name: newStoreName.trim(),
        vertical: newStoreVertical,
        description: newStoreDesc.trim() || undefined,
        address: newStoreAddress.trim(),
        neighborhood: newStoreNeighborhood.trim() || 'Bissau',
        latitude: Number(newStoreLat) || 11.8636,
        longitude: Number(newStoreLng) || -15.5977,
        deliveryRadiusKm: Math.max(1, Number(newStoreRadius) || 12),
        prepTimeMinutes: Math.max(5, Number(newStorePrep) || 25),
        minOrderXof: Math.max(0, Number(newStoreMinOrder) || 1000),
        whatsappPhone: newStorePhone.trim(),
        logoUrl: newStoreLogo || undefined,
        bannerUrl: newStoreBanner || undefined,
        acceptsCash: newAcceptsCash,
        acceptsOrangeMoney: newAcceptsOrange,
        acceptsMtnMomo: newAcceptsMtn,
        payoutProvider: newPayoutProvider,
        payoutPhone: newPayoutPhone.trim() || newStorePhone.trim(),
        payoutAccountName: newPayoutName.trim() || undefined,
        weeklyHours: newWeeklyHours,
        acceptedTerms: true,
      });
      const created = res.data?.store;
      setCreatingStore(false);
      setNewStoreName('');
      setNewStoreDesc('');
      setNewStoreLogo(null);
      setNewStoreBanner(null);
      setAcceptedMerchantTerms(false);
      await loadMyStores(true);
      if (created?.id) {
        setSelectedStoreId(created.id);
        setTab('CATALOG');
      }
      setNotice({
        type: 'success',
        text: 'Loja cadastrada! Enquanto aguarda aprovação, já pode montar seu catálogo.',
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao cadastrar loja.' });
    } finally {
      setSavingStore(false);
    }
  };

  // Atualizar perfil completo da loja
  const handleSaveStoreProfile = async () => {
    if (!activeStore?.id) return;
    if (editStoreName.trim().length < 3) {
      setNotice({ type: 'error', text: 'Nome da loja deve ter pelo menos 3 caracteres.' });
      return;
    }
    if (!validateWeeklyHours(editWeeklyHours)) return;

    try {
      setUpdatingStoreProfile(true);
      const res = await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, {
        name: editStoreName.trim(),
        vertical: editStoreVertical,
        description: editStoreDesc.trim(),
        address: editStoreAddress.trim(),
        neighborhood: editStoreNeighborhood.trim() || 'Bissau',
        latitude: Number(editStoreLat) || 11.8636,
        longitude: Number(editStoreLng) || -15.5977,
        deliveryRadiusKm: Math.max(1, Number(editStoreRadius) || 12),
        whatsappPhone: editStorePhone.trim(),
        prepTimeMinutes: Math.max(5, Number(editStorePrep) || 25),
        minOrderXof: Math.max(0, Number(editStoreMinOrder) || 0),
        freeDeliveryMinXof: Number(editFreeDeliveryMin) > 0 ? Number(editFreeDeliveryMin) : 0,
        slaMinutes: Math.max(3, Math.min(20, Number(editSlaMinutes) || 6)),
        logoUrl: editStoreLogo || null,
        bannerUrl: editStoreBanner || null,
        acceptsCash: editAcceptsCash,
        acceptsOrangeMoney: editAcceptsOrange,
        acceptsMtnMomo: editAcceptsMtn,
        payoutProvider: editPayoutProvider,
        payoutPhone: editPayoutPhone.trim() || editStorePhone.trim(),
        payoutAccountName: editPayoutName.trim(),
        weeklyHours: editWeeklyHours,
      });
      if (res.data?.store) {
        setStores((prev) => prev.map((s) => (s.id === activeStore.id ? res.data.store : s)));
      } else {
        await loadMyStores(true);
      }
      setNotice({ type: 'success', text: 'Configurações da loja salvas e publicadas!' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao salvar alterações.' });
    } finally {
      setUpdatingStoreProfile(false);
    }
  };

  // Abrir / fechar / pausar loja
  const handleToggleStoreOpen = async (nextOpen: boolean) => {
    if (!activeStore?.id) return;
    try {
      setTogglingOpen(true);
      const res = await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, { isOpen: nextOpen });
      if (res.data?.store) {
        setStores((prev) => prev.map((s) => (s.id === activeStore.id ? res.data.store : s)));
      } else {
        await loadMyStores(true);
      }
      setNotice({
        type: 'success',
        text: nextOpen ? 'Loja aberta para receber pedidos!' : 'Loja fechada manualmente.',
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao alterar status.' });
    } finally {
      setTogglingOpen(false);
    }
  };

  const handlePauseStore = async (minutes: number) => {
    if (!activeStore?.id) return;
    try {
      setTogglingOpen(true);
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/pause`, { minutes });
      await loadMyStores(true);
      setNotice({
        type: 'success',
        text: minutes > 0 ? `Loja pausada por ${minutes} minutos.` : 'Pausa removida! Loja ativa novamente.',
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao pausar loja.' });
    } finally {
      setTogglingOpen(false);
    }
  };

  // CRUD de categorias
  const handleAddCategory = async (nameOverride?: string) => {
    const clean = (nameOverride ?? newCategoryName).trim();
    if (!activeStore?.id || clean.length < 2) {
      setNotice({ type: 'error', text: 'Digite pelo menos 2 letras para a categoria.' });
      return;
    }
    try {
      setSavingCategory(true);
      const res = await api.post(`/marketplace/merchant/stores/${activeStore.id}/categories`, { name: clean });
      setNewCategoryName('');
      setInlineQuickCat('');
      await loadMyStores(true);
      if (nameOverride && res.data?.category?.id) {
        setProdCategoryId(res.data.category.id);
        setProdCategoryText(res.data.category.name);
      }
      setNotice({ type: 'success', text: `Categoria "${clean}" criada!` });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao criar categoria.' });
    } finally {
      setSavingCategory(false);
    }
  };

  const handleRenameCategory = async () => {
    if (!editingCategoryId || editingCategoryName.trim().length < 2) return;
    try {
      setSavingCategory(true);
      await api.patch(`/marketplace/merchant/categories/${editingCategoryId}`, {
        name: editingCategoryName.trim(),
      });
      setEditingCategoryId(null);
      setEditingCategoryName('');
      await loadMyStores(true);
      setNotice({ type: 'success', text: 'Categoria atualizada!' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao renomear categoria.' });
    } finally {
      setSavingCategory(false);
    }
  };

  const handleDeleteCategory = async (catId: string) => {
    try {
      setSavingCategory(true);
      await api.delete(`/marketplace/merchant/categories/${catId}`);
      setConfirmDeleteCatId(null);
      if (catalogCategoryFilter === catId) setCatalogCategoryFilter('ALL');
      await loadMyStores(true);
      setNotice({ type: 'success', text: 'Categoria removida (seus produtos continuam salvos).' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao remover categoria.' });
    } finally {
      setSavingCategory(false);
    }
  };

  // Upload fotos de produto
  const pickProductGallerySlot = async (slotIndex: number) => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        base64: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setUploadingSlot(slotIndex);
      let finalUri = '';
      try {
        finalUri = await uploadImageAsset(asset, `product_${slotIndex}`);
      } catch {
        if (asset.base64 && asset.base64.length < 900000) {
          finalUri = 'data:image/jpeg;base64,' + asset.base64;
        } else {
          setNotice({ type: 'error', text: 'Falha no envio da foto. Tente uma imagem menor.' });
          return;
        }
      }
      setProdGallery((prev) => {
        const next = [...prev];
        next[slotIndex] = finalUri;
        const firstValid = next.find((u) => Boolean(u)) || null;
        setProdImageUrl(firstValid);
        return next;
      });
    } catch {
      setNotice({ type: 'error', text: 'Não foi possível abrir a galeria.' });
    } finally {
      setUploadingSlot(null);
    }
  };

  const removeProductGallerySlot = (slotIndex: number) => {
    setProdGallery((prev) => {
      const next = [...prev];
      next[slotIndex] = '';
      const firstValid = next.find((u) => Boolean(u)) || null;
      setProdImageUrl(firstValid);
      return next;
    });
  };

  const openNewProductEditor = () => {
    const firstCat = activeStore?.categories?.[0];
    setEditingProduct(null);
    setShowMoreProductDetails(false);
    setProdName('');
    setProdDesc('');
    setProdPrice('');
    setProdPromoPrice('');
    setProdStock('');
    setProdCategoryId(firstCat?.id || '');
    setProdCategoryText(firstCat?.name || '');
    setProdSizes('');
    setProdColors('');
    setProdWarranty('');
    setProdCondition('NEW');
    setProdVoltage('');
    setProdRequiresRx(false);
    setProdActiveIngredient('');
    setProdDosage('');
    setProdLaboratory('');
    setProdAvailable(true);
    setProdIsPerishable(['RESTAURANT', 'GROCERY'].includes(activeStore?.vertical));
    setProdImageUrl(null);
    setProdGallery(['', '', '', '']);
    setProdHighlights('');
    setProdBrandOrigin('');
    setProdMaterialIngredients('');
    setProdWeightPortion('');
    setProdSizeGuide('');
    setProdPrepMinutes(String(activeStore?.prepTimeMinutes || 15));
    setInlineQuickCat('');
    setProductEditorOpen(true);
  };

  const populateProductForm = (prod: any, isDuplicate = false) => {
    const opts = parseOpts(prod.optionsJson);
    const rawImgs: string[] = [];
    const pushImg = (u: any) => {
      const s = typeof u === 'string' ? u.trim() : '';
      if (s && !rawImgs.includes(s)) rawImgs.push(s);
    };
    pushImg(prod.imageUrl);
    if (Array.isArray(opts.galleryImages)) opts.galleryImages.forEach(pushImg);
    if (Array.isArray(opts.gallery)) opts.gallery.forEach(pushImg);
    const slots = [rawImgs[0] || '', rawImgs[1] || '', rawImgs[2] || '', rawImgs[3] || ''];

    const matchedCat = (activeStore?.categories || []).find(
      (c: any) => c.id === prod.categoryId || (opts.category && c.name.toLowerCase() === String(opts.category).toLowerCase())
    );
    const sizesArr = Array.isArray(opts.sizes)
      ? opts.sizes
      : Array.isArray(opts.fashion?.sizes)
        ? opts.fashion.sizes
        : [];
    const colorsArr = Array.isArray(opts.colors)
      ? opts.colors
      : Array.isArray(opts.fashion?.colors)
        ? opts.fashion.colors
        : [];
    const warrantyVal = opts.warrantyMonths
      ? String(opts.warrantyMonths)
      : opts.electronics?.warrantyLabel
        ? String(opts.electronics.warrantyLabel).replace(/\D/g, '')
        : '';

    setEditingProduct(isDuplicate ? null : prod);
    setShowMoreProductDetails(Boolean(prod.promoPriceXof || prod.stockQuantity !== null || rawImgs.length > 1 || prod.description));
    setProdName(isDuplicate ? `${prod.name} (Cópia)` : (prod.name || ''));
    setProdDesc(prod.description || '');
    setProdPrice(String(Math.round(Number(prod.priceXof) || 0) || ''));
    setProdPromoPrice(prod.promoPriceXof ? String(Math.round(Number(prod.promoPriceXof))) : '');
    setProdStock(prod.stockQuantity !== null && prod.stockQuantity !== undefined ? String(prod.stockQuantity) : '');
    setProdCategoryId(matchedCat?.id || prod.categoryId || '');
    setProdCategoryText(matchedCat?.name || opts.category || '');
    setProdSizes(sizesArr.join(', '));
    setProdColors(colorsArr.join(', '));
    setProdWarranty(warrantyVal);
    setProdCondition(opts.electronics?.condition === 'REFURBISHED' ? 'REFURBISHED' : 'NEW');
    setProdVoltage(opts.electronics?.voltage || '');
    setProdRequiresRx(Boolean(opts.requiresPrescription || opts.pharmacy?.requiresPrescription));
    setProdActiveIngredient(opts.pharmacy?.activeIngredient || '');
    setProdDosage(opts.pharmacy?.dosage || '');
    setProdLaboratory(opts.pharmacy?.laboratory || '');
    setProdAvailable(prod.isAvailable !== false);
    setProdIsPerishable(prod.isPerishable !== false);
    setProdImageUrl(slots[0] || null);
    setProdGallery(slots);
    setProdHighlights(Array.isArray(opts.highlights) ? opts.highlights.join(', ') : (opts.highlights || ''));
    setProdBrandOrigin(opts.brandOrigin || '');
    setProdMaterialIngredients(opts.materialIngredients || '');
    setProdWeightPortion(opts.weightPortion || opts.grocery?.unitLabel || '');
    setProdSizeGuide(opts.sizeGuide || opts.fashion?.sizeGuide || '');
    setProdPrepMinutes(String(prod.prepTimeMinutes || 15));
    setInlineQuickCat('');
    setProductEditorOpen(true);
  };

  const handleSaveProduct = async () => {
    if (!activeStore?.id) return;
    const priceNum = Number(prodPrice);
    const promoNum = prodPromoPrice.trim() ? Number(prodPromoPrice) : null;
    if (!prodName.trim() || !Number.isFinite(priceNum) || priceNum <= 0) {
      setNotice({ type: 'error', text: 'Informe o nome e um preço válido em XOF.' });
      return;
    }
    if (promoNum !== null && (!Number.isFinite(promoNum) || promoNum <= 0 || promoNum >= priceNum)) {
      setNotice({ type: 'error', text: 'O preço promocional deve ser menor que o preço normal.' });
      return;
    }

    const validGallery = prodGallery.map((u) => String(u || '').trim()).filter(Boolean);
    const coverImage = validGallery[0] || prodImageUrl || null;
    const selectedCatObj = (activeStore.categories || []).find((c: any) => c.id === prodCategoryId);
    const catLabel = selectedCatObj?.name || prodCategoryText.trim();

    const sizesList = prodSizes.split(',').map((s) => s.trim()).filter(Boolean);
    const colorsList = prodColors.split(',').map((c) => c.trim()).filter(Boolean);
    const highlightsList = prodHighlights.split(',').map((h) => h.trim()).filter(Boolean);

    // Grava chaves planas (MarketplaceHub) E estruturadas (parseProductRichMetadata)
    const optionsObj: any = {};
    if (validGallery.length > 0) {
      optionsObj.galleryImages = validGallery;
      optionsObj.gallery = validGallery;
    }
    if (catLabel) optionsObj.category = catLabel;
    if (highlightsList.length > 0) optionsObj.highlights = highlightsList;
    if (prodBrandOrigin.trim()) optionsObj.brandOrigin = prodBrandOrigin.trim();
    if (prodMaterialIngredients.trim()) optionsObj.materialIngredients = prodMaterialIngredients.trim();
    if (prodWeightPortion.trim()) optionsObj.weightPortion = prodWeightPortion.trim();
    if (prodSizeGuide.trim()) optionsObj.sizeGuide = prodSizeGuide.trim();
    if (sizesList.length > 0) optionsObj.sizes = sizesList;
    if (colorsList.length > 0) optionsObj.colors = colorsList;
    if (Number(prodWarranty) > 0) optionsObj.warrantyMonths = Number(prodWarranty);
    if (prodRequiresRx) optionsObj.requiresPrescription = true;

    if (activeStore.vertical === 'PHARMACY' || prodRequiresRx || prodActiveIngredient.trim() || prodDosage.trim() || prodLaboratory.trim()) {
      optionsObj.pharmacy = {
        requiresPrescription: prodRequiresRx,
        ...(prodActiveIngredient.trim() ? { activeIngredient: prodActiveIngredient.trim() } : {}),
        ...(prodDosage.trim() ? { dosage: prodDosage.trim() } : {}),
        ...(prodLaboratory.trim() ? { laboratory: prodLaboratory.trim() } : {}),
      };
    }
    if (activeStore.vertical === 'ELECTRONICS' || Number(prodWarranty) > 0 || prodVoltage.trim()) {
      optionsObj.electronics = {
        condition: prodCondition,
        ...(Number(prodWarranty) > 0 ? { warrantyLabel: `${Number(prodWarranty)} meses` } : {}),
        ...(prodVoltage.trim() ? { voltage: prodVoltage.trim() } : {}),
      };
    }
    if (activeStore.vertical === 'FASHION' || sizesList.length > 0 || colorsList.length > 0 || prodSizeGuide.trim()) {
      optionsObj.fashion = {
        sizes: sizesList,
        colors: colorsList,
        ...(prodSizeGuide.trim() ? { sizeGuide: prodSizeGuide.trim() } : {}),
      };
    }
    if (activeStore.vertical === 'GROCERY' && prodWeightPortion.trim()) {
      optionsObj.grocery = { unitLabel: prodWeightPortion.trim() };
    }

    const payload = {
      categoryId: prodCategoryId || null,
      name: prodName.trim(),
      description: prodDesc.trim(),
      priceXof: priceNum,
      promoPriceXof: promoNum,
      stockQuantity: prodStock.trim() !== '' ? Math.max(0, Math.floor(Number(prodStock))) : null,
      prepTimeMinutes: Math.max(1, Number(prodPrepMinutes) || 15),
      isAvailable: prodAvailable,
      isPerishable: prodIsPerishable,
      imageUrl: coverImage,
      optionsJson: JSON.stringify(optionsObj),
    };

    try {
      setSavingProduct(true);
      if (editingProduct?.id) {
        await api.patch(`/marketplace/merchant/products/${editingProduct.id}`, payload);
        setNotice({ type: 'success', text: `"${prodName.trim()}" atualizado!` });
      } else {
        await api.post(`/marketplace/merchant/stores/${activeStore.id}/products`, payload);
        setNotice({ type: 'success', text: `"${prodName.trim()}" publicado na vitrine!` });
      }
      setProductEditorOpen(false);
      await loadMyStores(true);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao salvar produto.' });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleToggleProductAvailability = async (prod: any) => {
    try {
      await api.patch(`/marketplace/merchant/products/${prod.id}`, {
        isAvailable: prod.isAvailable === false,
      });
      await loadMyStores(true);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao atualizar disponibilidade.' });
    }
  };

  const handleDeleteProduct = async (prodId: string) => {
    try {
      await api.delete(`/marketplace/merchant/products/${prodId}`);
      setConfirmDeleteProdId(null);
      await loadMyStores(true);
      setNotice({ type: 'success', text: 'Produto removido do catálogo.' });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao excluir produto.' });
    }
  };

  // Acoes de pedido
  const handleOrderAction = async (orderId: string, action: 'accept' | 'ready' | 'cancel') => {
    try {
      await api.post(`/marketplace/merchant/orders/${orderId}/${action}`);
      setConfirmCancelOrderId(null);
      setNotice({
        type: 'success',
        text:
          action === 'accept'
            ? 'Pedido aceito! Cliente notificado via SMS.'
            : action === 'ready'
              ? 'Pedido pronto! Motoboy acionado.'
              : 'Pedido recusado.',
      });
      await loadStoreOrders();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao atualizar pedido.' });
    }
  };

  const handleSaveSerialNumber = async (orderId: string) => {
    const val = (serialDrafts[orderId] || '').trim();
    if (val.length < 3) {
      setNotice({ type: 'error', text: 'Informe o número de série / IMEI válido.' });
      return;
    }
    try {
      setSavingSerialId(orderId);
      await api.patch(`/marketplace/merchant/orders/${orderId}/serial`, { serialNumber: val });
      setNotice({ type: 'success', text: `Nº de série registrado: ${val}` });
      await loadStoreOrders();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao salvar nº de série.' });
    } finally {
      setSavingSerialId(null);
    }
  };

  const handleFinalizeOrderWithPin = async () => {
    if (!pinModalOrder) return;
    if (pinInput.trim().length < 4) {
      setNotice({ type: 'error', text: 'Digite o PIN de entrega informado pelo cliente.' });
      return;
    }
    try {
      setFinalizingPin(true);
      await api.post(`/marketplace/orders/${pinModalOrder.id}/complete`, {
        deliveryPin: pinInput.trim(),
      });
      setPinModalOrder(null);
      setPinInput('');
      setNotice({ type: 'success', text: 'Pedido finalizado com PIN! Saldo creditado na carteira.' });
      await Promise.all([loadStoreOrders(), loadMyStores(true)]);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'PIN inválido. Confirme com o cliente.' });
    } finally {
      setFinalizingPin(false);
    }
  };

  const openOrderChat = async (ord: any) => {
    setChatOrder(ord);
    setChatInput('');
    try {
      const res = await api.get(`/marketplace/orders/${ord.id}/messages`);
      setChatMessages(Array.isArray(res.data?.messages) ? res.data.messages : []);
    } catch {
      setChatMessages([]);
    }
  };

  const sendChatMessage = async () => {
    if (!chatOrder || !chatInput.trim()) return;
    try {
      setSendingChat(true);
      const res = await api.post(`/marketplace/orders/${chatOrder.id}/messages`, {
        text: chatInput.trim(),
      });
      if (Array.isArray(res.data?.messages)) setChatMessages(res.data.messages);
      setChatInput('');
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao enviar mensagem.' });
    } finally {
      setSendingChat(false);
    }
  };

  const handleRequestPayout = async () => {
    if (!activeStore?.id) return;
    const amt = Number(payoutAmount);
    const avail = Number(activeStore.walletBalanceXof || 0);
    if (!Number.isFinite(amt) || amt < 1000) {
      setNotice({ type: 'error', text: 'O valor mínimo para saque é 1.000 XOF.' });
      return;
    }
    if (amt > avail) {
      setNotice({ type: 'error', text: 'Saldo insuficiente para este valor.' });
      return;
    }
    try {
      setRequestingPayout(true);
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/payouts`, {
        amountXof: amt,
      });
      setPayoutAmount('');
      setNotice({ type: 'success', text: 'Solicitação de saque enviada ao financeiro!' });
      await loadMyStores(true);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao solicitar saque.' });
    } finally {
      setRequestingPayout(false);
    }
  };

  const handleRequestStoreDeletion = async () => {
    if (!activeStore?.id) return;
    try {
      setSubmittingDeletion(true);
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/request-deletion`, {
        reason: deletionReason.trim() || 'Encerramento solicitado pelo proprietário',
      });
      setDeletionModalOpen(false);
      setDeletionReason('');
      setNotice({ type: 'success', text: 'Solicitação enviada ao administrador. Loja pausada preventivamente.' });
      await loadMyStores(true);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao solicitar encerramento.' });
    } finally {
      setSubmittingDeletion(false);
    }
  };

  const handleCancelStoreDeletion = async () => {
    if (!activeStore?.id) return;
    try {
      setSubmittingDeletion(true);
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/cancel-deletion`);
      setNotice({ type: 'success', text: 'Solicitação de encerramento cancelada.' });
      await loadMyStores(true);
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao cancelar solicitação.' });
    } finally {
      setSubmittingDeletion(false);
    }
  };

  // KPIs & filtros
  const awaitingCount = useMemo(
    () => orders.filter((o) => o.status === 'AWAITING_STORE').length,
    [orders]
  );
  const activeFlowCount = useMemo(
    () => orders.filter((o) => ['PREPARING', 'READY_FOR_PICKUP', 'DRIVER_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(o.status)).length,
    [orders]
  );
  const deliveredOrders = useMemo(
    () => orders.filter((o) => o.status === 'DELIVERED'),
    [orders]
  );
  const allProducts: any[] = activeStore?.products || [];
  const activeProductsCount = useMemo(
    () => allProducts.filter((p) => p.isAvailable !== false).length,
    [allProducts]
  );

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'ALL') return orders;
    if (orderFilter === 'PENDING') return orders.filter((o) => ['AWAITING_STORE', 'PENDING_PAYMENT'].includes(o.status));
    if (orderFilter === 'PREPARING') return orders.filter((o) => o.status === 'PREPARING');
    if (orderFilter === 'DELIVERY') return orders.filter((o) => ['READY_FOR_PICKUP', 'DRIVER_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(o.status));
    return orders.filter((o) => ['DELIVERED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STORE', 'CANCELLED_TIMEOUT'].includes(o.status));
  }, [orders, orderFilter]);

  const filteredProducts = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return allProducts.filter((p) => {
      const opts = parseOpts(p.optionsJson);
      if (catalogFilter === 'ACTIVE' && p.isAvailable === false) return false;
      if (catalogFilter === 'PAUSED' && p.isAvailable !== false) return false;
      if (catalogFilter === 'PROMO') {
        const promo = Number(p.promoPriceXof || 0);
        const orig = Number(p.priceXof || 0);
        if (!(promo > 0 && promo < orig)) return false;
      }
      if (catalogCategoryFilter !== 'ALL') {
        const matchId = p.categoryId === catalogCategoryFilter;
        const catObj = (activeStore?.categories || []).find((c: any) => c.id === catalogCategoryFilter);
        const matchName = catObj && String(opts.category || '').toLowerCase() === catObj.name.toLowerCase();
        if (!matchId && !matchName) return false;
      }
      if (q) {
        const hay = `${p.name || ''} ${p.description || ''} ${opts.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allProducts, catalogFilter, catalogCategoryFilter, catalogSearch, activeStore?.categories]);

  const promoDiscountPct = useMemo(() => {
    const orig = Number(prodPrice);
    const promo = Number(prodPromoPrice);
    if (orig > 0 && promo > 0 && promo < orig) {
      return Math.round(((orig - promo) / orig) * 100);
    }
    return 0;
  }, [prodPrice, prodPromoPrice]);

  const canGoBack = typeof navigation?.canGoBack === 'function' ? navigation.canGoBack() : false;

  const openPublicMarketplace = () => {
    if (Platform.OS === 'web') {
      Linking.openURL('https://app.nobai245.com').catch(() => {});
    } else if (navigation?.navigate) {
      try {
        navigation.navigate('MarketplaceHub');
      } catch {}
    }
  };

  const renderNotice = () => {
    if (!notice) return null;
    const isErr = notice.type === 'error';
    return (
      <View style={[styles.noticeBar, isErr ? styles.noticeErr : styles.noticeOk]}>
        <Ionicons
          name={isErr ? 'alert-circle' : 'checkmark-circle'}
          size={18}
          color={isErr ? '#FCA5A5' : '#6EE7B7'}
        />
        <Text style={[styles.noticeText, { color: isErr ? '#991B1B' : '#065F46' }]}>{notice.text}</Text>
        <TouchableOpacity onPress={() => setNotice(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="close" size={18} color={isErr ? '#FCA5A5' : '#6EE7B7'} />
        </TouchableOpacity>
      </View>
    );
  };

  // ============================================================================
  // LOADING INICIAL
  // ============================================================================
  if (loading && stores.length === 0) {
    return (
      <View style={[styles.centerWrap, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color="#00E0A4" />
        <Text style={styles.loadingText}>Carregando Portal do Parceiro...</Text>
      </View>
    );
  }

  // ============================================================================
  // ONBOARDING / CADASTRO DE NOVA LOJA
  // ============================================================================
  if (stores.length === 0 || creatingStore) {
    return (
      <View style={styles.screenRoot}>
        <LinearGradient
          colors={['#0C1424', '#0E2421']}
          style={[styles.onboardingHeader, { paddingTop: Math.max(insets.top, 14) }]}
        >
          <View style={styles.onboardingHeaderInner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              {(creatingStore || canGoBack) && (
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={() => {
                    if (creatingStore) setCreatingStore(false);
                    else if (canGoBack) navigation.goBack();
                  }}
                >
                  <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
                </TouchableOpacity>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.headerEyebrow}>NÔ BAI LOJAS • PARCEIROS</Text>
                <Text style={styles.headerTitle}>
                  {stores.length === 0 ? 'Abra sua loja em minutos' : 'Cadastrar nova unidade'}
                </Text>
              </View>
            </View>
          </View>
        </LinearGradient>

        <ScrollView
          contentContainerStyle={[
            styles.onboardingBody,
            { paddingBottom: Math.max(insets.bottom, 28) + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {renderNotice()}

          <View style={[styles.onboardingGrid, isDesktop && styles.onboardingGridDesktop]}>
            {/* FORMULARIO */}
            <View style={{ flex: isDesktop ? 1.45 : undefined, gap: 14 }}>
              {/* Card 1: Identidade */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>1. Identidade da loja</Text>
                <Text style={styles.fieldLabel}>Categoria principal</Text>
                <View style={styles.verticalGrid}>
                  {VERTICAL_OPTIONS.map((v) => {
                    const active = newStoreVertical === v.id;
                    return (
                      <TouchableOpacity
                        key={v.id}
                        style={[styles.verticalChipCard, active && styles.verticalChipCardActive]}
                        onPress={() => setNewStoreVertical(v.id)}
                      >
                        <Illustration3D type={v.icon3d} size={28} />
                        <Text style={[styles.verticalChipLabel, active && styles.verticalChipLabelActive]} numberOfLines={1}>
                          {v.short}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.fieldLabel}>Nome do estabelecimento *</Text>
                <TextInput
                  style={styles.input}
                  value={newStoreName}
                  onChangeText={setNewStoreName}
                  placeholder="Ex: Restaurante Sabores de Bissau"
                  placeholderTextColor="#94A3B8"
                />

                <Text style={styles.fieldLabel}>Apresentação curta</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={newStoreDesc}
                  onChangeText={setNewStoreDesc}
                  multiline
                  placeholder="Especialidades, diferenciais, pratos ou marcas..."
                  placeholderTextColor="#94A3B8"
                />

                <Text style={styles.fieldLabel}>Imagens (Capa e Logo)</Text>
                <View style={styles.mediaRow}>
                  <TouchableOpacity
                    style={[styles.mediaUploadBtn, { flex: 1.4 }]}
                    onPress={() => pickStoreImage('newBanner', [16, 9])}
                    disabled={Boolean(uploadingMedia)}
                  >
                    {uploadingMedia === 'newBanner' ? (
                      <ActivityIndicator size="small" color="#00E0A4" />
                    ) : (
                      <Ionicons name={newStoreBanner ? 'checkmark-circle' : 'image-outline'} size={20} color={newStoreBanner ? '#34D399' : '#94A3B8'} />
                    )}
                    <Text style={styles.mediaUploadText}>{newStoreBanner ? 'Trocar Capa' : 'Enviar Capa (16:9)'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.mediaUploadBtn, { flex: 1 }]}
                    onPress={() => pickStoreImage('newLogo', [1, 1])}
                    disabled={Boolean(uploadingMedia)}
                  >
                    {uploadingMedia === 'newLogo' ? (
                      <ActivityIndicator size="small" color="#00E0A4" />
                    ) : (
                      <Ionicons name={newStoreLogo ? 'checkmark-circle' : 'storefront-outline'} size={20} color={newStoreLogo ? '#34D399' : '#94A3B8'} />
                    )}
                    <Text style={styles.mediaUploadText}>{newStoreLogo ? 'Trocar Logo' : 'Enviar Logo'}</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Card 2: Contato, Endereco e GPS */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>2. Contato e localização</Text>
                <Text style={styles.fieldLabel}>WhatsApp / SMS para pedidos *</Text>
                <TextInput
                  style={styles.input}
                  value={newStorePhone}
                  onChangeText={setNewStorePhone}
                  placeholder="Ex: 955000000"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                />

                <Text style={styles.fieldLabel}>Bairro</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
                  {BISSAU_NEIGHBORHOODS.map((nb) => (
                    <TouchableOpacity
                      key={nb}
                      style={[styles.chip, newStoreNeighborhood === nb && styles.chipActive]}
                      onPress={() => setNewStoreNeighborhood(nb)}
                    >
                      <Text style={[styles.chipText, newStoreNeighborhood === nb && styles.chipTextActive]}>{nb}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <Text style={styles.fieldLabel}>Endereço / Ponto de referência *</Text>
                <TextInput
                  style={styles.input}
                  value={newStoreAddress}
                  onChangeText={setNewStoreAddress}
                  placeholder="Ex: Av. Amílcar Cabral, perto da Praça..."
                  placeholderTextColor="#94A3B8"
                />

                <View style={styles.gpsBox}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.gpsTitle}>Pino GPS para cálculo exato de frete</Text>
                    <Text style={styles.gpsCoords}>
                      Lat {newStoreLat} • Lng {newStoreLng}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.gpsBtn}
                    onPress={() => handleUseGps('new')}
                    disabled={locatingGps}
                  >
                    {locatingGps ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Ionicons name="locate" size={16} color="#FFFFFF" />
                    )}
                    <Text style={styles.gpsBtnText}>Usar GPS</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Preparo (min)</Text>
                    <TextInput style={styles.input} value={newStorePrep} onChangeText={setNewStorePrep} keyboardType="numeric" placeholder="25" placeholderTextColor="#94A3B8" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Pedido mín. (XOF)</Text>
                    <TextInput style={styles.input} value={newStoreMinOrder} onChangeText={setNewStoreMinOrder} keyboardType="numeric" placeholder="1000" placeholderTextColor="#94A3B8" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Raio (km)</Text>
                    <TextInput style={styles.input} value={newStoreRadius} onChangeText={setNewStoreRadius} keyboardType="numeric" placeholder="12" placeholderTextColor="#94A3B8" />
                  </View>
                </View>
              </View>

              {/* Card 3: Pagamentos, Repasse & Horarios */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>3. Pagamentos, repasse e horários</Text>
                <View style={styles.payTogglesBox}>
                  <View style={styles.switchRow}>
                    <Text style={styles.switchTitle}>Dinheiro na entrega</Text>
                    <Switch value={newAcceptsCash} onValueChange={(v) => handleTogglePayment('new', 'cash', v)} trackColor={{ false: '#25324A', true: '#10B981' }} thumbColor="#FFFFFF" />
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.switchRow}>
                    <Text style={styles.switchTitle}>Orange Money</Text>
                    <Switch value={newAcceptsOrange} onValueChange={(v) => handleTogglePayment('new', 'orange', v)} trackColor={{ false: '#25324A', true: '#EA580C' }} thumbColor="#FFFFFF" />
                  </View>
                  <View style={styles.divider} />
                  <View style={styles.switchRow}>
                    <Text style={styles.switchTitle}>MTN MoMo</Text>
                    <Switch value={newAcceptsMtn} onValueChange={(v) => handleTogglePayment('new', 'mtn', v)} trackColor={{ false: '#25324A', true: '#EAB308' }} thumbColor="#FFFFFF" />
                  </View>
                </View>

                <Text style={styles.fieldLabel}>Receber repasses via</Text>
                <View style={styles.rowGap}>
                  {(['ORANGE_MONEY', 'MTN_MOMO'] as const).map((p) => {
                    const active = newPayoutProvider === p;
                    return (
                      <TouchableOpacity
                        key={p}
                        style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                        onPress={() => setNewPayoutProvider(p)}
                      >
                        <Text style={[styles.segmentBtnText, active && styles.segmentBtnTextActive]}>
                          {p === 'ORANGE_MONEY' ? 'Orange Money' : 'MTN MoMo'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <View style={styles.rowGap}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Telefone repasse</Text>
                    <TextInput style={styles.input} value={newPayoutPhone} onChangeText={setNewPayoutPhone} placeholder={newStorePhone || '955000000'} placeholderTextColor="#94A3B8" keyboardType="phone-pad" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fieldLabel}>Nome do titular</Text>
                    <TextInput style={styles.input} value={newPayoutName} onChangeText={setNewPayoutName} placeholder="Ex: Mamadu Candé" placeholderTextColor="#94A3B8" />
                  </View>
                </View>

                <View style={[styles.divider, { marginVertical: 12 }]} />
                <WeeklyHoursEditor value={newWeeklyHours} onChange={setNewWeeklyHours} />
              </View>

              {/* Termos e botao final */}
              <View style={styles.card}>
                <TouchableOpacity
                  style={styles.termsRow}
                  onPress={() => setAcceptedMerchantTerms((v) => !v)}
                >
                  <View style={[styles.checkbox, acceptedMerchantTerms && styles.checkboxActive]}>
                    {acceptedMerchantTerms && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                  </View>
                  <Text style={styles.termsText}>
                    Li e aceito os{' '}
                    <Text style={styles.termsLink} onPress={() => setMerchantTermsOpen(true)}>
                      Termos de Parceria Nô Bai Lojas
                    </Text>{' '}
                    (entrega por motoboys verificados e PIN duplo).
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryCta, savingStore && { opacity: 0.7 }]}
                  onPress={handleCreateStore}
                  disabled={savingStore}
                >
                  {savingStore ? (
                    <ActivityIndicator size="small" color="#0B1220" />
                  ) : (
                    <Ionicons name="rocket-outline" size={19} color="#0B1220" />
                  )}
                  <Text style={styles.primaryCtaText}>
                    {savingStore ? 'Publicando cadastro...' : 'Cadastrar Minha Loja'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* PREVIEW AO VIVO */}
            <View style={{ flex: isDesktop ? 1 : undefined }}>
              <Text style={styles.previewSectionTitle}>Como o cliente vai ver sua loja</Text>
              <StorefrontLivePreview
                name={newStoreName}
                vertical={newStoreVertical}
                neighborhood={newStoreNeighborhood}
                logoUrl={newStoreLogo}
                bannerUrl={newStoreBanner}
                prepMinutes={newStorePrep}
                minOrder={newStoreMinOrder}
                acceptsCash={newAcceptsCash}
                acceptsOrange={newAcceptsOrange}
                acceptsMtn={newAcceptsMtn}
                isOpen
                todayHoursLabel={newWeeklyHours.enabled ? 'Horário programado' : 'Horário flexível'}
              />
              <View style={styles.tipBox}>
                <Ionicons name="sparkles" size={18} color="#FACC15" />
                <Text style={styles.tipBoxText}>
                  Dica: lojas com foto de capa e logo nítidos vendem muito mais. Você pode ajustar tudo depois na aba Minha Loja.
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>

        <Modal visible={merchantTermsOpen} transparent animationType="fade" onRequestClose={() => setMerchantTermsOpen(false)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { maxWidth: 520 }]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Termos de Parceria</Text>
                <TouchableOpacity onPress={() => setMerchantTermsOpen(false)}>
                  <Ionicons name="close" size={22} color="#F8FAFC" />
                </TouchableOpacity>
              </View>
              <ScrollView style={{ maxHeight: 340 }}>
                <Text style={styles.termsBody}>
                  1. O parceiro é responsável pela qualidade, validade, embalagem e preço correto dos produtos publicados.{'\n\n'}
                  2. Pedidos confirmados devem ser aceitos dentro do SLA configurado. A entrega é realizada por motoboys verificados da rede Nô Bai 245 com validação por PIN duplo (retirada e entrega).{'\n\n'}
                  3. Os valores líquidos de vendas digitais (Orange Money / MTN MoMo) entram na carteira da loja após confirmação do PIN de entrega e podem ser sacados via repasse financeiro.{'\n\n'}
                  4. Medicamentos sujeitos a receita médica exigem conferência do comprovante antes do despacho. Eletrônicos podem registrar número de série/IMEI no pedido.
                </Text>
              </ScrollView>
              <TouchableOpacity
                style={styles.primaryCta}
                onPress={() => {
                  setAcceptedMerchantTerms(true);
                  setMerchantTermsOpen(false);
                }}
              >
                <Text style={styles.primaryCtaText}>Entendi e Aceito</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // ============================================================================
  // STATUS E NAVEGACAO DO PAINEL PRINCIPAL
  // ============================================================================
  const effectiveIsOpen = Boolean(activeStore?.effectiveIsOpen);
  const statusPillBg = activeStore?.deletionRequest
    ? '#FEE2E2'
    : activeStore?.isTemporarilyPaused
      ? '#FEF3C7'
      : activeStore?.closedBySchedule
        ? '#E0E7FF'
        : effectiveIsOpen
          ? '#DCFCE7'
          : '#F1F5F9';
  const statusPillFg = activeStore?.deletionRequest
    ? '#B91C1C'
    : activeStore?.isTemporarilyPaused
      ? '#B45309'
      : activeStore?.closedBySchedule
        ? '#3730A3'
        : effectiveIsOpen
          ? '#15803D'
          : '#475569';
  const statusPillLabel = activeStore?.deletionRequest
    ? 'Encerramento pendente'
    : activeStore?.isTemporarilyPaused
      ? 'Pausada'
      : activeStore?.closedBySchedule
        ? 'Fora do horário'
        : effectiveIsOpen
          ? 'Aberta agora'
          : 'Fechada';

  const navItems: Array<{ id: MerchantTab; label: string; icon: keyof typeof Ionicons.glyphMap; badge?: number }> = [
    { id: 'ORDERS', label: 'Pedidos', icon: 'receipt-outline', badge: awaitingCount > 0 ? awaitingCount : undefined },
    { id: 'CATALOG', label: 'Catálogo', icon: 'grid-outline', badge: allProducts.length > 0 ? allProducts.length : undefined },
    { id: 'PROFILE', label: 'Minha Loja', icon: 'storefront-outline' },
    { id: 'WALLET', label: 'Carteira', icon: 'wallet-outline' },
  ];

  // ============================================================================
  // RENDER CONTEUDO DAS ABAS
  // ============================================================================
  const renderOrdersTab = () => (
    <View style={{ gap: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
        {(
          [
            { id: 'ALL', label: `Todos (${orders.length})` },
            { id: 'PENDING', label: `Pendentes (${orders.filter((o) => ['AWAITING_STORE', 'PENDING_PAYMENT'].includes(o.status)).length})` },
            { id: 'PREPARING', label: `Preparo (${orders.filter((o) => o.status === 'PREPARING').length})` },
            { id: 'DELIVERY', label: `Entrega (${activeFlowCount - orders.filter((o) => o.status === 'PREPARING').length})` },
            { id: 'DONE', label: 'Histórico' },
          ] as Array<{ id: OrderFilter; label: string }>
        ).map((f) => (
          <TouchableOpacity
            key={f.id}
            style={[styles.chip, orderFilter === f.id && styles.chipActiveDark]}
            onPress={() => setOrderFilter(f.id)}
          >
            <Text style={[styles.chipText, orderFilter === f.id && styles.chipTextActiveDark]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {filteredOrders.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="receipt-outline" size={38} color="#94A3B8" />
          <Text style={styles.emptyTitle}>Nenhum pedido nesta fila</Text>
          <Text style={styles.emptyDesc}>
            Quando um cliente comprar na sua loja, o pedido aparece aqui em tempo real com aviso sonoro.
          </Text>
        </View>
      ) : (
        filteredOrders.map((ord) => {
          const meta = ORDER_STATUS_META[ord.status] || {
            label: ord.status,
            bg: '#F1F5F9',
            fg: '#334155',
            icon: 'ellipse-outline' as keyof typeof Ionicons.glyphMap,
          };
          const serialVal = serialDrafts[ord.id] ?? ord.metadata?.serialNumber ?? '';
          const canFinalizePin = ['READY_FOR_PICKUP', 'DRIVER_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(ord.status);
          return (
            <View
              key={ord.id}
              style={[
                styles.orderCard,
                ord.status === 'AWAITING_STORE' && styles.orderCardUrgent,
              ]}
            >
              <View style={styles.orderHeaderRow}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Text style={styles.orderCode}>#{ord.orderCode || ord.id.slice(0, 6).toUpperCase()}</Text>
                    <View style={[styles.statusBadge, { backgroundColor: meta.bg }]}>
                      <Ionicons name={meta.icon} size={12} color={meta.fg} />
                      <Text style={[styles.statusBadgeText, { color: meta.fg }]}>{meta.label}</Text>
                    </View>
                  </View>
                  <Text style={styles.orderSubMeta}>
                    {formatShortDate(ord.createdAt)} • {paymentLabel(ord.paymentMethod)}
                    {ord.paymentStatus === 'PAID' ? ' (Pago)' : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.orderTotalValue}>{formatXof(ord.totalXof)}</Text>
                  <Text style={styles.orderNetValue}>Líquido {formatXof(ord.storeNetXof)}</Text>
                </View>
              </View>

              <View style={styles.orderCustomerBox}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.orderCustomerName}>{ord.customerName || 'Cliente'}</Text>
                  <Text style={styles.orderCustomerAddr}>
                    {ord.deliveryNeighborhood ? `${ord.deliveryNeighborhood} • ` : ''}
                    {ord.deliveryAddress}
                    {ord.deliveryReference ? ` (${ord.deliveryReference})` : ''}
                  </Text>
                </View>
                <TouchableOpacity style={styles.chatMiniBtn} onPress={() => openOrderChat(ord)}>
                  <Ionicons name="chatbubble-ellipses-outline" size={16} color="#34D399" />
                  <Text style={styles.chatMiniBtnText}>Chat</Text>
                </TouchableOpacity>
              </View>

              {/* Itens */}
              <View style={styles.orderItemsBox}>
                {(ord.items || []).map((it: any, idx: number) => (
                  <View key={it.id || idx} style={styles.orderItemRow}>
                    <View style={styles.orderItemQtyBadge}>
                      <Text style={styles.orderItemQtyText}>{it.quantity}x</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.orderItemName}>{it.productName}</Text>
                      {it.selectedOptions ? (
                        <Text style={styles.orderItemOpt}>{it.selectedOptions}</Text>
                      ) : null}
                      {it.notes ? (
                        <Text style={styles.orderItemOpt}>Obs: {it.notes}</Text>
                      ) : null}
                    </View>
                    <Text style={styles.orderItemPrice}>{formatXof(it.totalPriceXof)}</Text>
                  </View>
                ))}
                {ord.customerNotes ? (
                  <View style={styles.orderNoteBox}>
                    <Ionicons name="document-text-outline" size={14} color="#FDE68A" />
                    <Text style={styles.orderNoteText}>Obs. do cliente: {ord.customerNotes}</Text>
                  </View>
                ) : null}
              </View>

              {/* Serial / IMEI para Eletronicos */}
              {activeStore.vertical === 'ELECTRONICS' && !['CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_STORE', 'CANCELLED_TIMEOUT'].includes(ord.status) && (
                <View style={styles.serialRow}>
                  <TextInput
                    style={[styles.input, { flex: 1, paddingVertical: 8 }]}
                    value={serialVal}
                    onChangeText={(t) => setSerialDrafts((prev) => ({ ...prev, [ord.id]: t }))}
                    placeholder="Nº de série / IMEI do equipamento"
                    placeholderTextColor="#94A3B8"
                  />
                  <TouchableOpacity
                    style={styles.serialSaveBtn}
                    onPress={() => handleSaveSerialNumber(ord.id)}
                    disabled={savingSerialId === ord.id}
                  >
                    <Text style={styles.serialSaveBtnText}>
                      {savingSerialId === ord.id ? '...' : 'Salvar'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Botoes de acao */}
              <View style={styles.orderActionsRow}>
                {ord.status === 'AWAITING_STORE' && (
                  <>
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.actionBtnSuccess, { flex: 1.5 }]}
                      onPress={() => handleOrderAction(ord.id, 'accept')}
                    >
                      <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />
                      <Text style={styles.actionBtnTextLight}>Aceitar Pedido</Text>
                    </TouchableOpacity>
                    {confirmCancelOrderId === ord.id ? (
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.actionBtnDanger, { flex: 1 }]}
                        onPress={() => handleOrderAction(ord.id, 'cancel')}
                      >
                        <Text style={styles.actionBtnTextLight}>Confirmar Recusa</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.actionBtnOutlineDanger, { flex: 1 }]}
                        onPress={() => setConfirmCancelOrderId(ord.id)}
                      >
                        <Text style={styles.actionBtnTextDanger}>Recusar</Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}

                {ord.status === 'PREPARING' && (
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.actionBtnPrimary, { flex: 1 }]}
                    onPress={() => handleOrderAction(ord.id, 'ready')}
                  >
                    <Ionicons name="bicycle-outline" size={18} color="#0B1220" />
                    <Text style={styles.actionBtnTextDark}>Marcar Pronto e Chamar Motoboy</Text>
                  </TouchableOpacity>
                )}

                {canFinalizePin && (
                  <TouchableOpacity
                    style={[styles.actionBtn, styles.actionBtnNavy, { flex: 1 }]}
                    onPress={() => {
                      setPinModalOrder(ord);
                      setPinInput('');
                    }}
                  >
                    <Ionicons name="key-outline" size={16} color="#EAB308" />
                    <Text style={styles.actionBtnTextLight}>Confirmar Entrega (PIN)</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        })
      )}
    </View>
  );

  const renderCatalogTab = () => {
    const categories: any[] = activeStore?.categories || [];
    return (
      <View style={{ gap: 14 }}>
        {/* Barra topo: Busca + Novo Produto */}
        <View style={[styles.catalogTopBar, isDesktop && { flexDirection: 'row', alignItems: 'center' }]}>
          <View style={[styles.searchBox, isDesktop && { flex: 1 }]}>
            <Ionicons name="search" size={18} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              value={catalogSearch}
              onChangeText={setCatalogSearch}
              placeholder="Buscar produto ou categoria..."
              placeholderTextColor="#94A3B8"
            />
            {catalogSearch ? (
              <TouchableOpacity onPress={() => setCatalogSearch('')}>
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity style={styles.secondaryCta} onPress={() => setCategoryModalOpen(true)}>
              <Ionicons name="pricetags-outline" size={17} color="#34D399" />
              <Text style={styles.secondaryCtaText}>Categorias ({categories.length})</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryCtaSmall} onPress={openNewProductEditor}>
              <Ionicons name="add-circle" size={18} color="#0B1220" />
              <Text style={styles.primaryCtaSmallText}>Novo Produto</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Filtros de status */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
          {(
            [
              { id: 'ALL', label: `Todos (${allProducts.length})` },
              { id: 'ACTIVE', label: `Ativos (${activeProductsCount})` },
              { id: 'PAUSED', label: `Esgotados (${allProducts.length - activeProductsCount})` },
              { id: 'PROMO', label: 'Em Promoção' },
            ] as Array<{ id: CatalogFilter; label: string }>
          ).map((f) => (
            <TouchableOpacity
              key={f.id}
              style={[styles.chip, catalogFilter === f.id && styles.chipActiveDark]}
              onPress={() => setCatalogFilter(f.id)}
            >
              <Text style={[styles.chipText, catalogFilter === f.id && styles.chipTextActiveDark]}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Filtro de categorias */}
        {categories.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
            <TouchableOpacity
              style={[styles.catPill, catalogCategoryFilter === 'ALL' && styles.catPillActive]}
              onPress={() => setCatalogCategoryFilter('ALL')}
            >
              <Text style={[styles.catPillText, catalogCategoryFilter === 'ALL' && styles.catPillTextActive]}>Todas categorias</Text>
            </TouchableOpacity>
            {categories.map((cat: any) => (
              <TouchableOpacity
                key={cat.id}
                style={[styles.catPill, catalogCategoryFilter === cat.id && styles.catPillActive]}
                onPress={() => setCatalogCategoryFilter(cat.id)}
              >
                <Text style={[styles.catPillText, catalogCategoryFilter === cat.id && styles.catPillTextActive]}>{cat.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Grade de produtos */}
        {filteredProducts.length === 0 ? (
          <View style={styles.emptyCard}>
            <Illustration3D type={getVerticalIcon3d(activeStore.vertical)} size={54} />
            <Text style={styles.emptyTitle}>
              {allProducts.length === 0 ? 'Seu catálogo está vazio' : 'Nenhum produto encontrado'}
            </Text>
            <Text style={styles.emptyDesc}>
              {allProducts.length === 0
                ? 'Cadastre seu primeiro item em 20 segundos com foto, preço e categoria.'
                : 'Tente limpar a busca ou trocar o filtro acima.'}
            </Text>
            {allProducts.length === 0 && (
              <TouchableOpacity style={[styles.primaryCta, { marginTop: 14, paddingHorizontal: 22 }]} onPress={openNewProductEditor}>
                <Ionicons name="add" size={19} color="#0B1220" />
                <Text style={styles.primaryCtaText}>Cadastrar Primeiro Produto</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <View style={[styles.prodGrid, isDesktop && styles.prodGridDesktop]}>
            {filteredProducts.map((prod: any) => {
              const opts = parseOpts(prod.optionsJson);
              const price = Number(prod.priceXof || 0);
              const promo = Number(prod.promoPriceXof || 0);
              const hasPromo = promo > 0 && promo < price;
              const pct = hasPromo ? Math.round(((price - promo) / price) * 100) : 0;
              const catObj = categories.find((c: any) => c.id === prod.categoryId);
              const catLabel = catObj?.name || opts.category || '';
              const isAvail = prod.isAvailable !== false;

              return (
                <View key={prod.id} style={[styles.prodCard, isDesktop && styles.prodCardDesktop, !isAvail && styles.prodCardPaused]}>
                  <View style={styles.prodRowTop}>
                    <View style={styles.prodThumbWrap}>
                      {prod.imageUrl ? (
                        <Image source={{ uri: prod.imageUrl }} style={styles.prodThumb} resizeMode="cover" />
                      ) : (
                        <View style={styles.prodThumbFallback}>
                          <Illustration3D type={getVerticalIcon3d(activeStore.vertical)} size={30} />
                        </View>
                      )}
                      {hasPromo && (
                        <View style={styles.prodPromoBadge}>
                          <Text style={styles.prodPromoBadgeText}>-{pct}%</Text>
                        </View>
                      )}
                      {!isAvail && (
                        <View style={styles.prodPausedOverlay}>
                          <Text style={styles.prodPausedOverlayText}>ESGOTADO</Text>
                        </View>
                      )}
                    </View>

                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 }}>
                        <Text style={styles.prodName} numberOfLines={2}>{prod.name}</Text>
                        <Switch
                          value={isAvail}
                          onValueChange={() => handleToggleProductAvailability(prod)}
                          trackColor={{ false: '#25324A', true: '#10B981' }}
                          thumbColor="#FFFFFF"
                        />
                      </View>

                      {catLabel ? (
                        <Text style={styles.prodCatLabel} numberOfLines={1}>{catLabel}</Text>
                      ) : null}

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Text style={styles.prodPrice}>{formatXof(hasPromo ? promo : price)}</Text>
                        {hasPromo && <Text style={styles.prodPriceOld}>{formatXof(price)}</Text>}
                      </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Text style={styles.prodMetaTiny}>
                          {prod.stockQuantity !== null && prod.stockQuantity !== undefined
                            ? `Estoque: ${prod.stockQuantity}`
                            : 'Estoque livre'}
                        </Text>
                        <Text style={styles.prodMetaTiny}>• {prod.prepTimeMinutes || 15} min</Text>
                        {(opts.requiresPrescription || opts.pharmacy?.requiresPrescription) && (
                          <View style={styles.rxTinyBadge}>
                            <Text style={styles.rxTinyBadgeText}>Receita</Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </View>

                  <View style={styles.prodActionsRow}>
                    <TouchableOpacity style={styles.prodMiniBtn} onPress={() => populateProductForm(prod, false)}>
                      <Ionicons name="create-outline" size={15} color="#34D399" />
                      <Text style={styles.prodMiniBtnText}>Editar</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.prodMiniBtn} onPress={() => populateProductForm(prod, true)}>
                      <Ionicons name="copy-outline" size={15} color="#CBD5E1" />
                      <Text style={[styles.prodMiniBtnText, { color: '#475569' }]}>Duplicar</Text>
                    </TouchableOpacity>
                    {confirmDeleteProdId === prod.id ? (
                      <TouchableOpacity
                        style={[styles.prodMiniBtn, { backgroundColor: '#26141A', borderColor: 'rgba(248, 113, 113, 0.45)' }]}
                        onPress={() => handleDeleteProduct(prod.id)}
                      >
                        <Text style={[styles.prodMiniBtnText, { color: '#B91C1C' }]}>Confirmar?</Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={[styles.prodMiniBtn, { borderColor: '#FECACA' }]}
                        onPress={() => setConfirmDeleteProdId(prod.id)}
                      >
                        <Ionicons name="trash-outline" size={15} color="#F87171" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  const renderProfileTab = () => (
    <View style={[styles.profileGrid, isDesktop && styles.profileGridDesktop]}>
      <View style={{ flex: isDesktop ? 1.45 : undefined, gap: 14 }}>
        {/* Identidade visual */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Identidade visual e capa</Text>
          <View style={styles.mediaRow}>
            <TouchableOpacity
              style={[styles.mediaUploadBtn, { flex: 1.4 }]}
              onPress={() => pickStoreImage('editBanner', [16, 9])}
              disabled={Boolean(uploadingMedia)}
            >
              {uploadingMedia === 'editBanner' ? (
                <ActivityIndicator size="small" color="#00E0A4" />
              ) : (
                <Ionicons name="image-outline" size={20} color="#34D399" />
              )}
              <Text style={styles.mediaUploadText}>{editStoreBanner ? 'Trocar Capa (16:9)' : 'Subir Capa (16:9)'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.mediaUploadBtn, { flex: 1 }]}
              onPress={() => pickStoreImage('editLogo', [1, 1])}
              disabled={Boolean(uploadingMedia)}
            >
              {uploadingMedia === 'editLogo' ? (
                <ActivityIndicator size="small" color="#00E0A4" />
              ) : (
                <Ionicons name="storefront-outline" size={20} color="#34D399" />
              )}
              <Text style={styles.mediaUploadText}>{editStoreLogo ? 'Trocar Logo' : 'Subir Logo'}</Text>
            </TouchableOpacity>
          </View>
          {(editStoreBanner || editStoreLogo) && (
            <View style={{ flexDirection: 'row', gap: 14, marginTop: 8 }}>
              {editStoreBanner && (
                <TouchableOpacity onPress={() => setEditStoreBanner(null)}>
                  <Text style={styles.removeLinkText}>Remover capa</Text>
                </TouchableOpacity>
              )}
              {editStoreLogo && (
                <TouchableOpacity onPress={() => setEditStoreLogo(null)}>
                  <Text style={styles.removeLinkText}>Remover logo</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <Text style={styles.fieldLabel}>Nome da loja</Text>
          <TextInput style={styles.input} value={editStoreName} onChangeText={setEditStoreName} placeholderTextColor="#94A3B8" />

          <Text style={styles.fieldLabel}>Ramo de atuação</Text>
          <View style={styles.verticalGrid}>
            {VERTICAL_OPTIONS.map((v) => {
              const active = editStoreVertical === v.id;
              return (
                <TouchableOpacity
                  key={v.id}
                  style={[styles.verticalChipCard, active && styles.verticalChipCardActive]}
                  onPress={() => setEditStoreVertical(v.id)}
                >
                  <Illustration3D type={v.icon3d} size={24} />
                  <Text style={[styles.verticalChipLabel, active && styles.verticalChipLabelActive]} numberOfLines={1}>
                    {v.short}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.fieldLabel}>Descrição da loja</Text>
          <TextInput style={[styles.input, styles.textArea]} value={editStoreDesc} onChangeText={setEditStoreDesc} multiline placeholder="Conte o que sua loja oferece..." placeholderTextColor="#94A3B8" />
        </View>

        {/* Endereco, GPS e operacao */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Localização, GPS e entrega</Text>
          <Text style={styles.fieldLabel}>WhatsApp / SMS</Text>
          <TextInput style={styles.input} value={editStorePhone} onChangeText={setEditStorePhone} keyboardType="phone-pad" placeholderTextColor="#94A3B8" />

          <Text style={styles.fieldLabel}>Bairro</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
            {BISSAU_NEIGHBORHOODS.map((nb) => (
              <TouchableOpacity
                key={nb}
                style={[styles.chip, editStoreNeighborhood === nb && styles.chipActive]}
                onPress={() => setEditStoreNeighborhood(nb)}
              >
                <Text style={[styles.chipText, editStoreNeighborhood === nb && styles.chipTextActive]}>{nb}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={styles.fieldLabel}>Endereço / Referência</Text>
          <TextInput style={styles.input} value={editStoreAddress} onChangeText={setEditStoreAddress} placeholderTextColor="#94A3B8" />

          <View style={styles.gpsBox}>
            <View style={{ flex: 1 }}>
              <Text style={styles.gpsTitle}>Coordenadas exatas da loja</Text>
              <Text style={styles.gpsCoords}>Lat {editStoreLat} • Lng {editStoreLng}</Text>
            </View>
            <TouchableOpacity style={styles.gpsBtn} onPress={() => handleUseGps('edit')} disabled={locatingGps}>
              {locatingGps ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="locate" size={16} color="#FFFFFF" />}
              <Text style={styles.gpsBtnText}>Atualizar GPS</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.rowGap}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Preparo (min)</Text>
              <TextInput style={styles.input} value={editStorePrep} onChangeText={setEditStorePrep} keyboardType="numeric" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Pedido mín. (XOF)</Text>
              <TextInput style={styles.input} value={editStoreMinOrder} onChangeText={setEditStoreMinOrder} keyboardType="numeric" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Raio (km)</Text>
              <TextInput style={styles.input} value={editStoreRadius} onChangeText={setEditStoreRadius} keyboardType="numeric" />
            </View>
          </View>

          <View style={styles.rowGap}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Frete grátis acima (XOF)</Text>
              <TextInput style={styles.input} value={editFreeDeliveryMin} onChangeText={setEditFreeDeliveryMin} keyboardType="numeric" placeholder="Opcional (ex: 15000)" placeholderTextColor="#94A3B8" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>SLA aceite (3–20 min)</Text>
              <TextInput style={styles.input} value={editSlaMinutes} onChangeText={setEditSlaMinutes} keyboardType="numeric" />
            </View>
          </View>
        </View>

        {/* Horarios */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Horário de funcionamento</Text>
          <WeeklyHoursEditor value={editWeeklyHours} onChange={setEditWeeklyHours} />
        </View>

        {/* Pagamentos e Repasse */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Pagamentos aceitos e repasse</Text>
          <View style={styles.payTogglesBox}>
            <View style={styles.switchRow}>
              <Text style={styles.switchTitle}>Dinheiro na entrega</Text>
              <Switch value={editAcceptsCash} onValueChange={(v) => handleTogglePayment('edit', 'cash', v)} trackColor={{ false: '#25324A', true: '#10B981' }} thumbColor="#FFFFFF" />
            </View>
            <View style={styles.divider} />
            <View style={styles.switchRow}>
              <Text style={styles.switchTitle}>Orange Money</Text>
              <Switch value={editAcceptsOrange} onValueChange={(v) => handleTogglePayment('edit', 'orange', v)} trackColor={{ false: '#25324A', true: '#EA580C' }} thumbColor="#FFFFFF" />
            </View>
            <View style={styles.divider} />
            <View style={styles.switchRow}>
              <Text style={styles.switchTitle}>MTN MoMo</Text>
              <Switch value={editAcceptsMtn} onValueChange={(v) => handleTogglePayment('edit', 'mtn', v)} trackColor={{ false: '#25324A', true: '#EAB308' }} thumbColor="#FFFFFF" />
            </View>
          </View>

          <Text style={styles.fieldLabel}>Conta de repasse (saques)</Text>
          <View style={styles.rowGap}>
            {(['ORANGE_MONEY', 'MTN_MOMO'] as const).map((p) => {
              const active = editPayoutProvider === p;
              return (
                <TouchableOpacity
                  key={p}
                  style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  onPress={() => setEditPayoutProvider(p)}
                >
                  <Text style={[styles.segmentBtnText, active && styles.segmentBtnTextActive]}>
                    {p === 'ORANGE_MONEY' ? 'Orange Money' : 'MTN MoMo'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={styles.rowGap}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Telefone de repasse</Text>
              <TextInput style={styles.input} value={editPayoutPhone} onChangeText={setEditPayoutPhone} keyboardType="phone-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Nome do titular</Text>
              <TextInput style={styles.input} value={editPayoutName} onChangeText={setEditPayoutName} />
            </View>
          </View>

          <TouchableOpacity
            style={[styles.primaryCta, { marginTop: 14 }, updatingStoreProfile && { opacity: 0.7 }]}
            onPress={handleSaveStoreProfile}
            disabled={updatingStoreProfile}
          >
            {updatingStoreProfile ? (
              <ActivityIndicator size="small" color="#0B1220" />
            ) : (
              <Ionicons name="save-outline" size={18} color="#0B1220" />
            )}
            <Text style={styles.primaryCtaText}>
              {updatingStoreProfile ? 'Salvando...' : 'Salvar Alterações da Loja'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Zona de perigo */}
        <View style={styles.dangerZoneCard}>
          <Text style={styles.dangerZoneTitle}>Encerrar estabelecimento</Text>
          <Text style={styles.dangerZoneDesc}>
            Ao solicitar encerramento, sua loja é pausada preventivamente e encaminhada para validação administrativa (histórico preservado).
          </Text>
          {activeStore.deletionRequest ? (
            <TouchableOpacity
              style={[styles.actionBtn, styles.actionBtnOutlineDanger]}
              onPress={handleCancelStoreDeletion}
              disabled={submittingDeletion}
            >
              <Text style={styles.actionBtnTextDanger}>Cancelar solicitação de encerramento</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.actionBtn, styles.actionBtnOutlineDanger]}
              onPress={() => setDeletionModalOpen(true)}
            >
              <Ionicons name="trash-outline" size={16} color="#F87171" />
              <Text style={styles.actionBtnTextDanger}>Solicitar encerramento da loja</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={{ flex: isDesktop ? 0.95 : undefined }}>
        <Text style={styles.previewSectionTitle}>Pré-visualização na vitrine</Text>
        <StorefrontLivePreview
          name={editStoreName}
          vertical={editStoreVertical}
          neighborhood={editStoreNeighborhood}
          logoUrl={editStoreLogo}
          bannerUrl={editStoreBanner}
          prepMinutes={editStorePrep}
          minOrder={editStoreMinOrder}
          freeDeliveryMin={editFreeDeliveryMin}
          acceptsCash={editAcceptsCash}
          acceptsOrange={editAcceptsOrange}
          acceptsMtn={editAcceptsMtn}
          isOpen={effectiveIsOpen}
          todayHoursLabel={activeStore.todayHoursLabel}
          ratingAvg={activeStore.ratingAvg}
        />
      </View>
    </View>
  );

  const renderWalletTab = () => {
    const avail = Number(activeStore.walletBalanceXof || 0);
    return (
      <View style={{ gap: 14 }}>
        <LinearGradient
          colors={['#0C1424', '#0E2421']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.walletHero}
        >
          <View>
            <Text style={styles.walletHeroLabel}>Saldo disponível para saque</Text>
            <Text style={styles.walletHeroValue}>{formatXof(avail)}</Text>
          </View>
          <View style={styles.walletStatsRow}>
            <View style={styles.walletStatItem}>
              <Text style={styles.walletStatLabel}>Total em vendas</Text>
              <Text style={styles.walletStatValue}>{formatXof(activeStore.totalSalesXof)}</Text>
            </View>
            <View style={styles.walletStatItem}>
              <Text style={styles.walletStatLabel}>Comissão</Text>
              <Text style={styles.walletStatValue}>{Number(activeStore.commissionRate || 12).toFixed(0)}%</Text>
            </View>
            <View style={styles.walletStatItem}>
              <Text style={styles.walletStatLabel}>Pedidos entregues</Text>
              <Text style={styles.walletStatValue}>{deliveredOrders.length}</Text>
            </View>
          </View>
        </LinearGradient>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Solicitar saque</Text>
          <View style={styles.payoutDestBox}>
            <View style={{ flex: 1 }}>
              <Text style={styles.payoutDestLabel}>Conta de destino cadastrada</Text>
              <Text style={styles.payoutDestValue}>
                {activeStore.payoutProvider === 'MTN_MOMO' ? 'MTN MoMo' : 'Orange Money'} • {activeStore.payoutPhone}
              </Text>
              {activeStore.payoutAccountName ? (
                <Text style={styles.payoutDestSub}>Titular: {activeStore.payoutAccountName}</Text>
              ) : null}
            </View>
            <TouchableOpacity style={styles.secondaryCtaCompact} onPress={() => setTab('PROFILE')}>
              <Text style={styles.secondaryCtaText}>Alterar</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.fieldLabel}>Valor do saque (mín. 1.000 XOF)</Text>
          <TextInput
            style={styles.input}
            value={payoutAmount}
            onChangeText={setPayoutAmount}
            keyboardType="numeric"
            placeholder="Ex: 15000"
            placeholderTextColor="#94A3B8"
          />
          <View style={styles.presetRow}>
            {[0.25, 0.5, 1].map((pct) => (
              <TouchableOpacity
                key={pct}
                style={styles.presetChip}
                onPress={() => setPayoutAmount(avail > 0 ? String(Math.floor(avail * pct)) : '')}
              >
                <Text style={styles.presetChipText}>{pct === 1 ? 'Tudo (100%)' : `${pct * 100}%`}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity
            style={[styles.primaryCta, { marginTop: 12 }, requestingPayout && { opacity: 0.7 }]}
            onPress={handleRequestPayout}
            disabled={requestingPayout}
          >
            {requestingPayout ? (
              <ActivityIndicator size="small" color="#0B1220" />
            ) : (
              <Ionicons name="cash-outline" size={18} color="#0B1220" />
            )}
            <Text style={styles.primaryCtaText}>Solicitar Transferência</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Últimos pedidos concluídos</Text>
          {deliveredOrders.length === 0 ? (
            <Text style={styles.emptyDesc}>Nenhum pedido concluído ainda.</Text>
          ) : (
            deliveredOrders.slice(0, 8).map((ord) => (
              <View key={ord.id} style={styles.walletHistRow}>
                <View>
                  <Text style={styles.walletHistTitle}>#{ord.orderCode || ord.id.slice(0, 6)}</Text>
                  <Text style={styles.walletHistSub}>
                    {formatShortDate(ord.deliveredAt || ord.updatedAt)} • {paymentLabel(ord.paymentMethod)}
                  </Text>
                </View>
                <Text style={styles.walletHistAmount}>+ {formatXof(ord.storeNetXof)}</Text>
              </View>
            ))
          )}
        </View>
      </View>
    );
  };

  const renderMainWorkspace = () => (
    <View style={{ gap: 14 }}>
      {renderNotice()}

      {/* Alertas de estado da loja */}
      {!activeStore.isApproved && (
        <View style={[styles.alertStrip, { backgroundColor: '#241D0F', borderColor: 'rgba(234, 179, 8, 0.45)' }]}>
          <Ionicons name="hourglass-outline" size={18} color="#FACC15" />
          <Text style={[styles.alertStripText, { color: '#92400E' }]}>
            Aguardando aprovação administrativa. Você já pode configurar a capa, horários e cadastrar seus produtos!
          </Text>
        </View>
      )}
      {activeStore.deletionRequest && (
        <View style={[styles.alertStrip, { backgroundColor: '#26141A', borderColor: 'rgba(248, 113, 113, 0.45)' }]}>
          <Ionicons name="warning-outline" size={18} color="#F87171" />
          <Text style={[styles.alertStripText, { color: '#991B1B' }]}>
            Solicitação de encerramento em análise. A loja está pausada preventivamente.
          </Text>
          <TouchableOpacity onPress={handleCancelStoreDeletion}>
            <Text style={[styles.alertStripAction, { color: '#B91C1C' }]}>Reativar</Text>
          </TouchableOpacity>
        </View>
      )}
      {activeStore.isTemporarilyPaused && !activeStore.deletionRequest && (
        <View style={[styles.alertStrip, { backgroundColor: '#241D0F', borderColor: 'rgba(234, 179, 8, 0.45)' }]}>
          <Ionicons name="pause-circle-outline" size={18} color="#FACC15" />
          <Text style={[styles.alertStripText, { color: '#92400E' }]}>
            Loja pausada temporariamente {activeStore.pausedUntil ? `até ${formatShortDate(activeStore.pausedUntil)}` : ''}.
          </Text>
          <TouchableOpacity onPress={() => handlePauseStore(0)}>
            <Text style={[styles.alertStripAction, { color: '#B45309' }]}>Reabrir</Text>
          </TouchableOpacity>
        </View>
      )}
      {activeStore.closedBySchedule && !activeStore.isTemporarilyPaused && !activeStore.deletionRequest && (
        <View style={[styles.alertStrip, { backgroundColor: '#171C36', borderColor: 'rgba(129, 140, 248, 0.45)' }]}>
          <Ionicons name="moon-outline" size={18} color="#A5B4FC" />
          <Text style={[styles.alertStripText, { color: '#312E81' }]}>
            Fora do horário automático ({activeStore.todayHoursLabel}). {activeStore.nextOpenLabel || ''}
          </Text>
          <TouchableOpacity onPress={() => setTab('PROFILE')}>
            <Text style={[styles.alertStripAction, { color: '#3730A3' }]}>Ajustar</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Controle rapido Aberta / Pausa */}
      <View style={[styles.statusControlCard, isDesktop && { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
          <View style={[styles.statusPill, { backgroundColor: statusPillBg }]}>
            <View style={[styles.statusDot, { backgroundColor: statusPillFg }]} />
            <Text style={[styles.statusPillText, { color: statusPillFg }]}>{statusPillLabel}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={styles.switchMiniLabel}>{activeStore.isOpen ? 'Recebendo' : 'Fechada'}</Text>
            <Switch
              value={Boolean(activeStore.isOpen)}
              onValueChange={handleToggleStoreOpen}
              disabled={togglingOpen || Boolean(activeStore.deletionRequest)}
              trackColor={{ false: '#25324A', true: '#10B981' }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>
        <View style={styles.quickPauseRow}>
          {[15, 30, 60].map((m) => (
            <TouchableOpacity key={m} style={styles.pauseMiniBtn} onPress={() => handlePauseStore(m)} disabled={togglingOpen}>
              <Text style={styles.pauseMiniBtnText}>Pausa {m}m</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* KPI Cards */}
      <View style={styles.kpiGrid}>
        <TouchableOpacity
          style={[styles.kpiCard, awaitingCount > 0 && styles.kpiCardUrgent]}
          onPress={() => { setTab('ORDERS'); setOrderFilter('PENDING'); }}
        >
          <Text style={[styles.kpiLabel, awaitingCount > 0 && { color: '#15803D' }]}>Aguardando Aceite</Text>
          <Text style={[styles.kpiValue, awaitingCount > 0 && { color: '#15803D' }]}>{awaitingCount}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.kpiCard}
          onPress={() => { setTab('ORDERS'); setOrderFilter('DELIVERY'); }}
        >
          <Text style={styles.kpiLabel}>Em Andamento</Text>
          <Text style={styles.kpiValue}>{activeFlowCount}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.kpiCard} onPress={() => setTab('CATALOG')}>
          <Text style={styles.kpiLabel}>Produtos Ativos</Text>
          <Text style={styles.kpiValue}>{activeProductsCount}/{allProducts.length}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.kpiCard} onPress={() => setTab('WALLET')}>
          <Text style={styles.kpiLabel}>Saldo Carteira</Text>
          <Text style={styles.kpiValueSm} numberOfLines={1}>{formatXof(activeStore.walletBalanceXof)}</Text>
        </TouchableOpacity>
      </View>

      {tab === 'ORDERS' && renderOrdersTab()}
      {tab === 'CATALOG' && renderCatalogTab()}
      {tab === 'PROFILE' && renderProfileTab()}
      {tab === 'WALLET' && renderWalletTab()}
    </View>
  );

  // ============================================================================
  // SHELL PRINCIPAL (SIDEBAR DESKTOP / CABECALHO MOBILE)
  // ============================================================================
  return (
    <View style={styles.screenRoot}>
      {isDesktop ? (
        <View style={styles.desktopShell}>
          {/* Sidebar */}
          <View style={[styles.sidebar, { paddingTop: Math.max(insets.top, 20) }]}>
            <View style={styles.sidebarBrandRow}>
              <View style={styles.sidebarBrandIcon}>
                <Ionicons name="storefront" size={20} color="#0B1220" />
              </View>
              <View>
                <Text style={styles.sidebarBrandTitle}>Nô Bai Lojas</Text>
                <Text style={styles.sidebarBrandSub}>Portal do Parceiro</Text>
              </View>
            </View>

            {/* Seletor de loja */}
            <View style={styles.sidebarStoreCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {activeStore.logoUrl ? (
                  <Image source={{ uri: activeStore.logoUrl }} style={styles.sidebarStoreLogo} />
                ) : (
                  <View style={styles.sidebarStoreLogoFallback}>
                    <Illustration3D type={getVerticalIcon3d(activeStore.vertical)} size={24} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.sidebarStoreName} numberOfLines={1}>{activeStore.name}</Text>
                  <Text style={styles.sidebarStoreVert}>{getVerticalLabel(activeStore.vertical)}</Text>
                </View>
              </View>
              {stores.length > 1 && (
                <View style={styles.storeSwitcherRow}>
                  {stores.map((s) => (
                    <TouchableOpacity
                      key={s.id}
                      style={[styles.storeSwitchChip, s.id === activeStore.id && styles.storeSwitchChipActive]}
                      onPress={() => setSelectedStoreId(s.id)}
                    >
                      <Text style={[styles.storeSwitchText, s.id === activeStore.id && { color: '#0F172A' }]} numberOfLines={1}>
                        {s.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {stores.length < 3 && (
                <TouchableOpacity style={styles.addStoreMiniBtn} onPress={() => setCreatingStore(true)}>
                  <Ionicons name="add" size={14} color="#EAB308" />
                  <Text style={styles.addStoreMiniBtnText}>Nova unidade ({stores.length}/3)</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.sidebarNavList}>
              {navItems.map((item) => {
                const active = tab === item.id;
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.sidebarNavItem, active && styles.sidebarNavItemActive]}
                    onPress={() => setTab(item.id)}
                  >
                    <Ionicons name={item.icon} size={19} color={active ? '#0B1220' : '#CBD5E1'} />
                    <Text style={[styles.sidebarNavLabel, active && styles.sidebarNavLabelActive]}>{item.label}</Text>
                    {item.badge !== undefined && (
                      <View style={[styles.sidebarNavBadge, active && { backgroundColor: '#0B1220' }]}>
                        <Text style={[styles.sidebarNavBadgeText, active && { color: '#EAB308' }]}>{item.badge}</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.sidebarFooter}>
              <TouchableOpacity style={styles.sidebarFooterBtn} onPress={openPublicMarketplace}>
                <Ionicons name="open-outline" size={16} color="#94A3B8" />
                <Text style={styles.sidebarFooterBtnText}>Ver Vitrine Cliente</Text>
              </TouchableOpacity>
              {canGoBack && (
                <TouchableOpacity style={styles.sidebarFooterBtn} onPress={() => navigation.goBack()}>
                  <Ionicons name="arrow-back" size={16} color="#94A3B8" />
                  <Text style={styles.sidebarFooterBtnText}>Voltar ao App</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Workspace */}
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.desktopContent}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.desktopTopHeader}>
              <View>
                <Text style={styles.desktopPageTitle}>
                  {navItems.find((n) => n.id === tab)?.label}
                </Text>
                <Text style={styles.desktopPageSub}>
                  {activeStore.name} • {activeStore.todayHoursLabel || 'Horário flexível'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity style={styles.secondaryCta} onPress={handleRefresh}>
                  <Ionicons name="refresh" size={16} color="#34D399" />
                  <Text style={styles.secondaryCtaText}>Atualizar</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.primaryCtaSmall} onPress={openNewProductEditor}>
                  <Ionicons name="add" size={18} color="#0B1220" />
                  <Text style={styles.primaryCtaSmallText}>Novo Produto</Text>
                </TouchableOpacity>
              </View>
            </View>
            {renderMainWorkspace()}
          </ScrollView>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {/* Mobile Header */}
          <LinearGradient colors={['#0C1424', '#0E2421']} style={[styles.mobileHeader, { paddingTop: Math.max(insets.top, 12) }]}>
            <View style={styles.mobileHeaderTop}>
              {canGoBack && (
                <TouchableOpacity style={styles.headerIconBtn} onPress={() => navigation.goBack()}>
                  <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
                </TouchableOpacity>
              )}
              {activeStore.logoUrl ? (
                <Image source={{ uri: activeStore.logoUrl }} style={styles.mobileStoreLogo} />
              ) : (
                <View style={styles.mobileStoreLogoFallback}>
                  <Illustration3D type={getVerticalIcon3d(activeStore.vertical)} size={24} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.mobileStoreName} numberOfLines={1}>{activeStore.name}</Text>
                <Text style={styles.mobileStoreSub} numberOfLines={1}>
                  {getVerticalLabel(activeStore.vertical)} • {statusPillLabel}
                </Text>
              </View>
              {stores.length < 3 && (
                <TouchableOpacity style={styles.headerIconBtn} onPress={() => setCreatingStore(true)}>
                  <Ionicons name="add" size={21} color="#EAB308" />
                </TouchableOpacity>
              )}
            </View>

            {stores.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 10 }}>
                {stores.map((s) => (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.storeSwitchChip, s.id === activeStore.id && styles.storeSwitchChipActive]}
                    onPress={() => setSelectedStoreId(s.id)}
                  >
                    <Text style={[styles.storeSwitchText, s.id === activeStore.id && { color: '#0F172A' }]} numberOfLines={1}>
                      {s.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <View style={styles.mobileTabsRow}>
              {navItems.map((item) => {
                const active = tab === item.id;
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[styles.mobileTabBtn, active && styles.mobileTabBtnActive]}
                    onPress={() => setTab(item.id)}
                  >
                    <Ionicons name={item.icon} size={15} color={active ? '#0B1220' : '#E2E8F0'} />
                    <Text style={[styles.mobileTabText, active && styles.mobileTabTextActive]} numberOfLines={1}>
                      {item.label}
                    </Text>
                    {item.badge !== undefined && item.id === 'ORDERS' && (
                      <View style={styles.mobileTabBadge}>
                        <Text style={styles.mobileTabBadgeText}>{item.badge}</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </LinearGradient>

          <ScrollView
            contentContainerStyle={[styles.mobileContent, { paddingBottom: Math.max(insets.bottom, 24) + 24 }]}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
            showsVerticalScrollIndicator={false}
          >
            {renderMainWorkspace()}
          </ScrollView>
        </View>
      )}

      {/* ====================================================================== */}
      {/* MODAL: EDITOR RAPIDO DE PRODUTO (20 SEGUNDOS + INTELIGENTE POR RAMO)   */}
      {/* ====================================================================== */}
      <Modal
        visible={productEditorOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setProductEditorOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View style={[styles.modalCard, isDesktop ? { maxWidth: 680 } : styles.modalSheetMobile]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {editingProduct ? 'Editar Produto' : 'Novo Produto'}
                </Text>
                <Text style={styles.modalSub}>
                  {getVerticalLabel(activeStore.vertical)} • Campos essenciais primeiro
                </Text>
              </View>
              <TouchableOpacity onPress={() => setProductEditorOpen(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={22} color="#F8FAFC" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: isDesktop ? 560 : '78%' }} showsVerticalScrollIndicator={false}>
              {/* Galeria de fotos */}
              <Text style={styles.fieldLabel}>Fotos do produto (1ª é a capa)</Text>
              <View style={styles.gallerySlotsRow}>
                {[0, 1, 2, 3].map((slot) => {
                  const uri = prodGallery[slot];
                  const isMain = slot === 0;
                  return (
                    <View key={slot} style={[styles.gallerySlotWrap, isMain && styles.gallerySlotMain]}>
                      <TouchableOpacity
                        style={styles.gallerySlotBtn}
                        onPress={() => pickProductGallerySlot(slot)}
                        disabled={uploadingSlot !== null}
                      >
                        {uploadingSlot === slot ? (
                          <ActivityIndicator size="small" color="#00E0A4" />
                        ) : uri ? (
                          <Image source={{ uri }} style={styles.gallerySlotImg} resizeMode="cover" />
                        ) : (
                          <View style={{ alignItems: 'center', gap: 2 }}>
                            <Ionicons name={isMain ? 'camera' : 'add'} size={isMain ? 22 : 18} color="#94A3B8" />
                            <Text style={styles.gallerySlotLabel}>{isMain ? 'Capa' : `Foto ${slot + 1}`}</Text>
                          </View>
                        )}
                      </TouchableOpacity>
                      {uri ? (
                        <TouchableOpacity style={styles.gallerySlotRemove} onPress={() => removeProductGallerySlot(slot)}>
                          <Ionicons name="close" size={12} color="#FFFFFF" />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              {/* Essenciais */}
              <Text style={styles.fieldLabel}>Nome do produto *</Text>
              <TextInput
                style={styles.input}
                value={prodName}
                onChangeText={setProdName}
                placeholder={
                  activeStore.vertical === 'RESTAURANT'
                    ? 'Ex: Frango Cafriela c/ Batatas'
                    : activeStore.vertical === 'PHARMACY'
                      ? 'Ex: Paracetamol 500mg'
                      : activeStore.vertical === 'ELECTRONICS'
                        ? 'Ex: iPhone 15 128GB'
                        : 'Ex: Nome do item'
                }
                placeholderTextColor="#94A3B8"
              />

              <View style={styles.rowGap}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Preço (XOF) *</Text>
                  <TextInput
                    style={styles.input}
                    value={prodPrice}
                    onChangeText={setProdPrice}
                    keyboardType="numeric"
                    placeholder="3500"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>
                    Promoção {promoDiscountPct > 0 ? `(-${promoDiscountPct}%)` : '(opcional)'}
                  </Text>
                  <TextInput
                    style={styles.input}
                    value={prodPromoPrice}
                    onChangeText={setProdPromoPrice}
                    keyboardType="numeric"
                    placeholder="2900"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Categoria</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsScroll}>
                {(activeStore.categories || []).map((c: any) => {
                  const active = prodCategoryId === c.id;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.chip, active && styles.chipActiveDark]}
                      onPress={() => {
                        setProdCategoryId(c.id);
                        setProdCategoryText(c.name);
                      }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActiveDark]}>{c.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <View style={[styles.rowGap, { marginTop: 8, alignItems: 'center' }]}>
                <TextInput
                  style={[styles.input, { flex: 1, paddingVertical: 8 }]}
                  value={inlineQuickCat}
                  onChangeText={setInlineQuickCat}
                  placeholder="Ou criar nova categoria (ex: Bebidas)"
                  placeholderTextColor="#94A3B8"
                />
                <TouchableOpacity
                  style={styles.secondaryCtaCompact}
                  onPress={() => handleAddCategory(inlineQuickCat)}
                  disabled={savingCategory || inlineQuickCat.trim().length < 2}
                >
                  <Text style={styles.secondaryCtaText}>+ Criar</Text>
                </TouchableOpacity>
              </View>

              <View style={[styles.switchRow, { marginTop: 14, backgroundColor: '#0C1424', padding: 12, borderRadius: 12 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Disponível para venda agora</Text>
                  <Text style={styles.switchDesc}>Desative quando acabar o estoque temporariamente.</Text>
                </View>
                <Switch
                  value={prodAvailable}
                  onValueChange={setProdAvailable}
                  trackColor={{ false: '#25324A', true: '#10B981' }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {/* Campos inteligentes por ramo */}
              {activeStore.vertical === 'PHARMACY' && (
                <View style={styles.smartVerticalBox}>
                  <Text style={styles.smartVerticalTitle}>Detalhes de Farmácia</Text>
                  <View style={styles.switchRow}>
                    <Text style={styles.switchTitle}>Exige receita médica</Text>
                    <Switch value={prodRequiresRx} onValueChange={setProdRequiresRx} trackColor={{ false: '#25324A', true: '#DC2626' }} thumbColor="#FFFFFF" />
                  </View>
                  <View style={styles.rowGap}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Princípio ativo</Text>
                      <TextInput style={styles.input} value={prodActiveIngredient} onChangeText={setProdActiveIngredient} placeholder="Ex: Paracetamol" placeholderTextColor="#94A3B8" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Dosagem</Text>
                      <TextInput style={styles.input} value={prodDosage} onChangeText={setProdDosage} placeholder="Ex: 500mg" placeholderTextColor="#94A3B8" />
                    </View>
                  </View>
                  <Text style={styles.fieldLabel}>Laboratório / Apresentação</Text>
                  <TextInput style={styles.input} value={prodLaboratory} onChangeText={setProdLaboratory} placeholder="Ex: Caixa c/ 20 comprimidos" placeholderTextColor="#94A3B8" />
                </View>
              )}

              {activeStore.vertical === 'ELECTRONICS' && (
                <View style={styles.smartVerticalBox}>
                  <Text style={styles.smartVerticalTitle}>Detalhes de Eletrônicos</Text>
                  <View style={styles.rowGap}>
                    {(['NEW', 'REFURBISHED'] as const).map((cond) => (
                      <TouchableOpacity
                        key={cond}
                        style={[styles.segmentBtn, prodCondition === cond && styles.segmentBtnActive]}
                        onPress={() => setProdCondition(cond)}
                      >
                        <Text style={[styles.segmentBtnText, prodCondition === cond && styles.segmentBtnTextActive]}>
                          {cond === 'NEW' ? 'Novo / Lacrado' : 'Recondicionado'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <View style={styles.rowGap}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Garantia (meses)</Text>
                      <TextInput style={styles.input} value={prodWarranty} onChangeText={setProdWarranty} keyboardType="numeric" placeholder="12" placeholderTextColor="#94A3B8" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Voltagem / Versão</Text>
                      <TextInput style={styles.input} value={prodVoltage} onChangeText={setProdVoltage} placeholder="220V / Bivolt" placeholderTextColor="#94A3B8" />
                    </View>
                  </View>
                </View>
              )}

              {activeStore.vertical === 'FASHION' && (
                <View style={styles.smartVerticalBox}>
                  <Text style={styles.smartVerticalTitle}>Tamanhos e cores</Text>
                  <Text style={styles.fieldLabel}>Toque para adicionar tamanhos</Text>
                  <View style={styles.wrapChips}>
                    {FASHION_SIZE_CHIPS.map((sz) => {
                      const on = prodSizes.split(',').map((x) => x.trim().toLowerCase()).includes(sz.toLowerCase());
                      return (
                        <TouchableOpacity
                          key={sz}
                          style={[styles.chip, on && styles.chipActiveDark]}
                          onPress={() => setProdSizes((prev) => toggleListToken(prev, sz))}
                        >
                          <Text style={[styles.chipText, on && styles.chipTextActiveDark]}>{sz}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <TextInput style={[styles.input, { marginTop: 8 }]} value={prodSizes} onChangeText={setProdSizes} placeholder="Ou digite: P, M, G, 40" placeholderTextColor="#94A3B8" />

                  <Text style={styles.fieldLabel}>Toque para adicionar cores</Text>
                  <View style={styles.wrapChips}>
                    {FASHION_COLOR_CHIPS.map((cl) => {
                      const on = prodColors.split(',').map((x) => x.trim().toLowerCase()).includes(cl.toLowerCase());
                      return (
                        <TouchableOpacity
                          key={cl}
                          style={[styles.chip, on && styles.chipActiveDark]}
                          onPress={() => setProdColors((prev) => toggleListToken(prev, cl))}
                        >
                          <Text style={[styles.chipText, on && styles.chipTextActiveDark]}>{cl}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <TextInput style={[styles.input, { marginTop: 8 }]} value={prodColors} onChangeText={setProdColors} placeholder="Ou digite: Preto, Azul" placeholderTextColor="#94A3B8" />
                </View>
              )}

              {(activeStore.vertical === 'RESTAURANT' || activeStore.vertical === 'GROCERY') && (
                <View style={styles.smartVerticalBox}>
                  <Text style={styles.smartVerticalTitle}>
                    {activeStore.vertical === 'RESTAURANT' ? 'Detalhes do prato' : 'Detalhes do item'}
                  </Text>
                  <View style={styles.rowGap}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>
                        {activeStore.vertical === 'RESTAURANT' ? 'Porção / Peso' : 'Unidade / Peso'}
                      </Text>
                      <TextInput style={styles.input} value={prodWeightPortion} onChangeText={setProdWeightPortion} placeholder="Ex: 500g / 1L / Pack 6" placeholderTextColor="#94A3B8" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Preparo (min)</Text>
                      <TextInput style={styles.input} value={prodPrepMinutes} onChangeText={setProdPrepMinutes} keyboardType="numeric" placeholder="15" placeholderTextColor="#94A3B8" />
                    </View>
                  </View>
                </View>
              )}

              {/* Gaveta recolhivel: Mais detalhes */}
              <TouchableOpacity
                style={styles.accordionBtn}
                onPress={() => setShowMoreProductDetails((v) => !v)}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="options-outline" size={18} color="#34D399" />
                  <Text style={styles.accordionBtnText}>Mais detalhes (opcional)</Text>
                </View>
                <Ionicons name={showMoreProductDetails ? 'chevron-up' : 'chevron-down'} size={18} color="#94A3B8" />
              </TouchableOpacity>

              {showMoreProductDetails && (
                <View style={styles.accordionBody}>
                  <Text style={styles.fieldLabel}>Descrição completa</Text>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    value={prodDesc}
                    onChangeText={setProdDesc}
                    multiline
                    placeholder="Ingredientes, modo de preparo, ficha técnica..."
                    placeholderTextColor="#94A3B8"
                  />

                  <View style={styles.rowGap}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Estoque (vazio = livre)</Text>
                      <TextInput style={styles.input} value={prodStock} onChangeText={setProdStock} keyboardType="numeric" placeholder="Ex: 20" placeholderTextColor="#94A3B8" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.fieldLabel}>Marca / Origem</Text>
                      <TextInput style={styles.input} value={prodBrandOrigin} onChangeText={setProdBrandOrigin} placeholder="Ex: Nacional / Apple" placeholderTextColor="#94A3B8" />
                    </View>
                  </View>

                  <Text style={styles.fieldLabel}>Destaques (separados por vírgula)</Text>
                  <TextInput style={styles.input} value={prodHighlights} onChangeText={setProdHighlights} placeholder="Ex: Sem glúten, Mais vendido, Entrega rápida" placeholderTextColor="#94A3B8" />

                  <Text style={styles.fieldLabel}>
                    {activeStore.vertical === 'RESTAURANT' ? 'Ingredientes / Alergênicos' : 'Material / Composição'}
                  </Text>
                  <TextInput style={styles.input} value={prodMaterialIngredients} onChangeText={setProdMaterialIngredients} placeholder="Detalhes adicionais..." placeholderTextColor="#94A3B8" />

                  {activeStore.vertical === 'FASHION' && (
                    <>
                      <Text style={styles.fieldLabel}>Guia de tamanhos / Troca</Text>
                      <TextInput style={styles.input} value={prodSizeGuide} onChangeText={setProdSizeGuide} placeholder="Ex: Modelagem padrão. Troca em até 7 dias." placeholderTextColor="#94A3B8" />
                    </>
                  )}

                  <View style={[styles.switchRow, { marginTop: 10 }]}>
                    <Text style={styles.switchTitle}>Produto perecível</Text>
                    <Switch value={prodIsPerishable} onValueChange={setProdIsPerishable} trackColor={{ false: '#25324A', true: '#00A87E' }} thumbColor="#FFFFFF" />
                  </View>
                </View>
              )}

              <View style={{ height: 16 }} />
            </ScrollView>

            <View style={styles.modalFooterRow}>
              <TouchableOpacity style={[styles.secondaryCta, { flex: 0.7 }]} onPress={() => setProductEditorOpen(false)}>
                <Text style={styles.secondaryCtaText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryCta, { flex: 1.5 }, savingProduct && { opacity: 0.7 }]}
                onPress={handleSaveProduct}
                disabled={savingProduct}
              >
                {savingProduct ? (
                  <ActivityIndicator size="small" color="#0B1220" />
                ) : (
                  <Ionicons name="checkmark-circle" size={19} color="#0B1220" />
                )}
                <Text style={styles.primaryCtaText}>
                  {savingProduct ? 'Salvando...' : editingProduct ? 'Salvar Produto' : 'Publicar Produto'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ====================================================================== */}
      {/* MODAL: GESTAO DE CATEGORIAS                                            */}
      {/* ====================================================================== */}
      <Modal visible={categoryModalOpen} transparent animationType="fade" onRequestClose={() => setCategoryModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 480 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Categorias do catálogo</Text>
              <TouchableOpacity onPress={() => setCategoryModalOpen(false)}>
                <Ionicons name="close" size={22} color="#F8FAFC" />
              </TouchableOpacity>
            </View>

            <View style={[styles.rowGap, { marginBottom: 12 }]}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={newCategoryName}
                onChangeText={setNewCategoryName}
                placeholder="Ex: Pratos Executivos, Bebidas..."
                placeholderTextColor="#94A3B8"
              />
              <TouchableOpacity
                style={styles.primaryCtaSmall}
                onPress={() => handleAddCategory()}
                disabled={savingCategory}
              >
                <Text style={styles.primaryCtaSmallText}>Adicionar</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 300 }}>
              {(activeStore.categories || []).length === 0 ? (
                <Text style={styles.emptyDesc}>Nenhuma categoria criada ainda.</Text>
              ) : (
                (activeStore.categories || []).map((cat: any) => {
                  const isEditing = editingCategoryId === cat.id;
                  const count = allProducts.filter((p) => p.categoryId === cat.id).length;
                  return (
                    <View key={cat.id} style={styles.catManageRow}>
                      {isEditing ? (
                        <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
                          <TextInput
                            style={[styles.input, { flex: 1, paddingVertical: 6 }]}
                            value={editingCategoryName}
                            onChangeText={setEditingCategoryName}
                          />
                          <TouchableOpacity style={styles.serialSaveBtn} onPress={handleRenameCategory}>
                            <Text style={styles.serialSaveBtnText}>OK</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.catManageName}>{cat.name}</Text>
                            <Text style={styles.catManageCount}>{count} {count === 1 ? 'produto' : 'produtos'}</Text>
                          </View>
                          <TouchableOpacity
                            style={styles.iconSquareBtn}
                            onPress={() => {
                              setEditingCategoryId(cat.id);
                              setEditingCategoryName(cat.name);
                            }}
                          >
                            <Ionicons name="create-outline" size={16} color="#34D399" />
                          </TouchableOpacity>
                          {confirmDeleteCatId === cat.id ? (
                            <TouchableOpacity
                              style={[styles.iconSquareBtn, { backgroundColor: '#26141A', width: 'auto', paddingHorizontal: 10 }]}
                              onPress={() => handleDeleteCategory(cat.id)}
                            >
                              <Text style={{ fontSize: 12, fontWeight: '800', color: '#B91C1C' }}>Remover?</Text>
                            </TouchableOpacity>
                          ) : (
                            <TouchableOpacity
                              style={styles.iconSquareBtn}
                              onPress={() => setConfirmDeleteCatId(cat.id)}
                            >
                              <Ionicons name="trash-outline" size={16} color="#F87171" />
                            </TouchableOpacity>
                          )}
                        </>
                      )}
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ====================================================================== */}
      {/* MODAL: FINALIZAR COM PIN                                               */}
      {/* ====================================================================== */}
      <Modal visible={Boolean(pinModalOrder)} transparent animationType="fade" onRequestClose={() => setPinModalOrder(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 400 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Confirmar Entrega (PIN)</Text>
              <TouchableOpacity onPress={() => setPinModalOrder(null)}>
                <Ionicons name="close" size={22} color="#F8FAFC" />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalDesc}>
              Informe o código PIN fornecido pelo cliente para concluir o pedido{' '}
              <Text style={{ fontWeight: '800' }}>#{pinModalOrder?.orderCode}</Text> e liberar o saldo.
            </Text>
            <TextInput
              style={[styles.input, { fontSize: 22, fontWeight: '800', textAlign: 'center', letterSpacing: 6, marginVertical: 14 }]}
              value={pinInput}
              onChangeText={setPinInput}
              keyboardType="numeric"
              maxLength={6}
              placeholder="0000"
              placeholderTextColor="#94A3B8"
            />
            <TouchableOpacity
              style={[styles.primaryCta, finalizingPin && { opacity: 0.7 }]}
              onPress={handleFinalizeOrderWithPin}
              disabled={finalizingPin}
            >
              {finalizingPin ? <ActivityIndicator size="small" color="#0B1220" /> : <Ionicons name="checkmark-circle" size={18} color="#0B1220" />}
              <Text style={styles.primaryCtaText}>Validar PIN e Finalizar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ====================================================================== */}
      {/* MODAL: CHAT DO PEDIDO                                                  */}
      {/* ====================================================================== */}
      <Modal visible={Boolean(chatOrder)} transparent animationType="slide" onRequestClose={() => setChatOrder(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 480 }]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Chat • Pedido #{chatOrder?.orderCode}</Text>
                <Text style={styles.modalSub}>{chatOrder?.customerName}</Text>
              </View>
              <TouchableOpacity onPress={() => setChatOrder(null)}>
                <Ionicons name="close" size={22} color="#F8FAFC" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 300, marginVertical: 10 }} contentContainerStyle={{ gap: 8 }}>
              {chatMessages.length === 0 ? (
                <Text style={[styles.emptyDesc, { textAlign: 'center', paddingVertical: 24 }]}>
                  Sem mensagens ainda. Envie uma atualização ao cliente.
                </Text>
              ) : (
                chatMessages.map((m, idx) => {
                  const mine = m.senderRole === 'STORE' || m.senderRole === 'MERCHANT';
                  return (
                    <View key={m.id || idx} style={[styles.chatBubble, mine ? styles.chatBubbleMine : styles.chatBubbleOther]}>
                      <Text style={[styles.chatBubbleText, mine && { color: '#FFFFFF' }]}>{m.text || m.message}</Text>
                      <Text style={[styles.chatBubbleTime, mine && { color: '#CBD5E1' }]}>{formatShortDate(m.createdAt)}</Text>
                    </View>
                  );
                })
              )}
            </ScrollView>
            <View style={[styles.rowGap, { alignItems: 'center' }]}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={chatInput}
                onChangeText={setChatInput}
                placeholder="Escrever mensagem..."
                placeholderTextColor="#94A3B8"
              />
              <TouchableOpacity style={styles.chatSendBtn} onPress={sendChatMessage} disabled={sendingChat}>
                <Ionicons name="send" size={18} color="#0B1220" />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ====================================================================== */}
      {/* MODAL: SOLICITAR ENCERRAMENTO                                          */}
      {/* ====================================================================== */}
      <Modal visible={deletionModalOpen} transparent animationType="fade" onRequestClose={() => setDeletionModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 440 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Encerrar Loja</Text>
              <TouchableOpacity onPress={() => setDeletionModalOpen(false)}>
                <Ionicons name="close" size={22} color="#F8FAFC" />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalDesc}>
              Informe o motivo. A administração analisará o pedido e manterá os registros financeiros seguros.
            </Text>
            <TextInput
              style={[styles.input, styles.textArea, { marginVertical: 12 }]}
              value={deletionReason}
              onChangeText={setDeletionReason}
              multiline
              placeholder="Motivo do encerramento..."
              placeholderTextColor="#94A3B8"
            />
            <View style={styles.modalFooterRow}>
              <TouchableOpacity style={[styles.secondaryCta, { flex: 1 }]} onPress={() => setDeletionModalOpen(false)}>
                <Text style={styles.secondaryCtaText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionBtnDanger, { flex: 1.4 }]}
                onPress={handleRequestStoreDeletion}
                disabled={submittingDeletion}
              >
                <Text style={styles.actionBtnTextLight}>{submittingDeletion ? 'Enviando...' : 'Enviar Solicitação'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: { flex: 1, backgroundColor: '#060B14' },
  centerWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#060B14', gap: 12 },
  loadingText: { fontSize: 14, color: '#94A3B8', fontWeight: '600' },

  // Desktop Shell
  desktopShell: { flex: 1, flexDirection: 'row', backgroundColor: '#060B14' },
  sidebar: {
    width: 268,
    backgroundColor: '#0C1424',
    borderRightWidth: 1,
    borderRightColor: 'rgba(148, 163, 184, 0.14)',
    paddingHorizontal: 16,
    paddingBottom: 20,
    justifyContent: 'space-between',
  },
  sidebarBrandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 },
  sidebarBrandIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#EAB308',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarBrandTitle: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  sidebarBrandSub: { fontSize: 11, color: '#94A3B8', fontWeight: '600' },
  sidebarStoreCard: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    marginBottom: 18,
    gap: 10,
  },
  sidebarStoreLogo: { width: 40, height: 40, borderRadius: 10, backgroundColor: '#1E293B' },
  sidebarStoreLogoFallback: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#0E2421',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarStoreName: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
  sidebarStoreVert: { fontSize: 11, color: '#CBD5E1', marginTop: 1 },
  sidebarNavList: { flex: 1, gap: 6 },
  sidebarNavItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  sidebarNavItemActive: {
    backgroundColor: '#FACC15',
    shadowColor: '#EAB308',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  sidebarNavLabel: { flex: 1, fontSize: 14, fontWeight: '700', color: '#CBD5E1' },
  sidebarNavLabelActive: { color: '#0B1220' },
  sidebarNavBadge: {
    backgroundColor: 'rgba(234,179,8,0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  sidebarNavBadgeText: { fontSize: 11, fontWeight: '800', color: '#FACC15' },
  sidebarFooter: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)', paddingTop: 12, gap: 6 },
  sidebarFooterBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 8 },
  sidebarFooterBtnText: { fontSize: 13, fontWeight: '600', color: '#94A3B8' },
  desktopContent: { padding: 28, maxWidth: 1180, width: '100%', alignSelf: 'center', paddingBottom: 48 },
  desktopTopHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  desktopPageTitle: { fontSize: 26, fontWeight: '900', color: '#F8FAFC' },
  desktopPageSub: { fontSize: 13, color: '#94A3B8', marginTop: 2, fontWeight: '600' },

  // Mobile Header
  mobileHeader: { paddingHorizontal: 16, paddingBottom: 12 },
  mobileHeaderTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mobileStoreLogo: { width: 40, height: 40, borderRadius: 12, borderWidth: 1.5, borderColor: 'rgba(234,179,8,0.6)' },
  mobileStoreLogoFallback: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mobileStoreName: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  mobileStoreSub: { fontSize: 11.5, color: '#CBD5E1', marginTop: 1 },
  mobileTabsRow: { flexDirection: 'row', gap: 6, marginTop: 12 },
  mobileTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  mobileTabBtnActive: {
    backgroundColor: '#FACC15',
    shadowColor: '#EAB308',
    shadowOpacity: 0.32,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  mobileTabText: { fontSize: 11.5, fontWeight: '700', color: '#E2E8F0' },
  mobileTabTextActive: { color: '#0B1220' },
  mobileTabBadge: { backgroundColor: '#00A87E', borderRadius: 99, paddingHorizontal: 5, paddingVertical: 1 },
  mobileTabBadgeText: { fontSize: 9.5, fontWeight: '900', color: '#FFFFFF' },
  mobileContent: { padding: 14 },

  storeSwitcherRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  storeSwitchChip: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    maxWidth: 140,
  },
  storeSwitchChipActive: { backgroundColor: '#EAB308' },
  storeSwitchText: { fontSize: 11.5, fontWeight: '700', color: '#E2E8F0' },
  addStoreMiniBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 2 },
  addStoreMiniBtnText: { fontSize: 11.5, fontWeight: '700', color: '#EAB308' },

  // Onboarding Header
  onboardingHeader: { paddingHorizontal: 18, paddingBottom: 18 },
  onboardingHeaderInner: { maxWidth: 1120, width: '100%', alignSelf: 'center' },
  headerEyebrow: { fontSize: 10.5, fontWeight: '800', color: '#EAB308', letterSpacing: 1 },
  headerTitle: { fontSize: 22, fontWeight: '900', color: '#FFFFFF', marginTop: 2 },
  onboardingBody: { padding: 16, maxWidth: 1120, width: '100%', alignSelf: 'center', gap: 14 },
  onboardingGrid: { gap: 16 },
  onboardingGridDesktop: { flexDirection: 'row', alignItems: 'flex-start' },

  // Cards & Forms
  card: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    shadowColor: '#000',
    shadowOpacity: 0.32,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#F8FAFC', marginBottom: 10 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#CBD5E1', marginTop: 10, marginBottom: 5 },
  input: {
    backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#F8FAFC',
  },
  textArea: { minHeight: 74, textAlignVertical: 'top' },
  rowGap: { flexDirection: 'row', gap: 10 },
  divider: { height: 1, backgroundColor: '#162238', marginVertical: 8 },
  helperText: { fontSize: 11, color: '#94A3B8', marginTop: 6 },

  verticalGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  verticalChipCard: {
    width: '31%',
    minWidth: 88,
    backgroundColor: '#0C1424',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    gap: 4,
  },
  verticalChipCardActive: { backgroundColor: '#241D0F', borderColor: '#EAB308' },
  verticalChipLabel: { fontSize: 11.5, fontWeight: '700', color: '#CBD5E1' },
  verticalChipLabelActive: { color: '#FDE68A' },

  mediaRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  mediaUploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#162238',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(148, 163, 184, 0.36)',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 10,
  },
  mediaUploadText: { fontSize: 12.5, fontWeight: '700', color: '#34D399' },
  removeLinkText: { fontSize: 12, fontWeight: '700', color: '#F87171' },

  gpsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0C1A28',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.38)',
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
  },
  gpsTitle: { fontSize: 12.5, fontWeight: '800', color: '#7DD3FC' },
  gpsCoords: { fontSize: 11.5, color: '#38BDF8', marginTop: 2 },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.55)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  gpsBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },

  payTogglesBox: {
    backgroundColor: '#0C1424',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  switchTitle: { fontSize: 13.5, fontWeight: '700', color: '#F8FAFC' },
  switchDesc: { fontSize: 11.5, color: '#94A3B8', marginTop: 2 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    backgroundColor: '#0C1424',
    alignItems: 'center',
  },
  segmentBtnActive: { backgroundColor: '#0E2421', borderColor: '#00A87E' },
  segmentBtnText: { fontSize: 13, fontWeight: '700', color: '#CBD5E1' },
  segmentBtnTextActive: { color: '#FFFFFF' },

  // Weekly hours
  scheduleWrap: { gap: 10 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  presetChip: { backgroundColor: '#162238', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 99, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.28)' },
  presetChipMuted: { backgroundColor: '#111A2E' },
  presetChipText: { fontSize: 11.5, fontWeight: '700', color: '#CBD5E1' },
  daysList: { gap: 8, marginTop: 4 },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: '#0C1424', padding: 8, borderRadius: 10 },
  dayToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  dayCheck: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, borderColor: 'rgba(148, 163, 184, 0.36)', justifyContent: 'center', alignItems: 'center', backgroundColor: '#111A2E' },
  dayCheckActive: { backgroundColor: '#10B981', borderColor: '#10B981' },
  dayLabel: { fontSize: 12.5, fontWeight: '700', color: '#F8FAFC' },
  dayLabelFull: { fontWeight: '500', color: '#94A3B8' },
  dayClosedBadge: { backgroundColor: '#26141A', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  dayClosedText: { fontSize: 11.5, fontWeight: '700', color: '#FCA5A5' },
  dayTimesRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  timeInput: {
    width: 58,
    textAlign: 'center',
    backgroundColor: '#111A2E',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    borderRadius: 8,
    paddingVertical: 5,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#F8FAFC',
  },
  timeInputError: { borderColor: '#DC2626', backgroundColor: '#26141A' },
  timeSep: { fontSize: 11.5, color: '#94A3B8', fontWeight: '600' },

  // Live Preview Card
  previewSectionTitle: { fontSize: 13, fontWeight: '800', color: '#94A3B8', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 },
  previewCard: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  previewBannerWrap: { height: 148, position: 'relative', backgroundColor: '#0C1424' },
  previewBannerImg: { width: '100%', height: '100%' },
  previewBannerFallback: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 6 },
  previewBannerHint: { fontSize: 11.5, color: '#CBD5E1', fontWeight: '600' },
  previewBannerOverlay: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 64 },
  previewStatusPill: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
  },
  previewStatusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#111A2E' },
  previewStatusText: { fontSize: 11, fontWeight: '800', color: '#FFFFFF' },
  previewPromoPill: {
    position: 'absolute',
    top: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EAB308',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  previewPromoPillText: { fontSize: 10.5, fontWeight: '900', color: '#0B1220' },
  previewBody: { paddingHorizontal: 14, paddingBottom: 14 },
  previewLogoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: -30, marginBottom: 8 },
  previewLogoWrap: { width: 62, height: 62, borderRadius: 16, backgroundColor: '#111A2E', padding: 3, borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.18)' },
  previewLogoImg: { width: '100%', height: '100%', borderRadius: 13 },
  previewLogoFallback: { flex: 1, borderRadius: 13, backgroundColor: '#162238', justifyContent: 'center', alignItems: 'center' },
  previewRatingPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#0C1424', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.18)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
  previewRatingText: { fontSize: 12, fontWeight: '800', color: '#F8FAFC' },
  previewName: { fontSize: 17, fontWeight: '900', color: '#F8FAFC' },
  previewMeta: { fontSize: 12.5, color: '#94A3B8', marginTop: 2, fontWeight: '600' },
  previewChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  previewInfoChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#162238', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  previewInfoChipText: { fontSize: 11, fontWeight: '700', color: '#94A3B8' },
  previewPayChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  previewPayChipText: { fontSize: 11, fontWeight: '800' },
  tipBox: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.45)',
    borderRadius: 14,
    padding: 12,
    marginTop: 12,
  },
  tipBoxText: { flex: 1, fontSize: 12.5, color: '#FDE68A', lineHeight: 18 },

  // Notice & Alerts
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  noticeOk: { backgroundColor: '#0E2421', borderColor: 'rgba(0, 224, 164, 0.45)' },
  noticeErr: { backgroundColor: '#26141A', borderColor: 'rgba(248, 113, 113, 0.45)' },
  noticeText: { flex: 1, fontSize: 13, fontWeight: '700' },

  alertStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  alertStripText: { flex: 1, fontSize: 12.5, fontWeight: '600', lineHeight: 18 },
  alertStripAction: { fontSize: 12.5, fontWeight: '800', textDecorationLine: 'underline' },

  // Status Control & KPIs
  statusControlCard: {
    backgroundColor: '#111A2E',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    gap: 10,
  },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 99 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusPillText: { fontSize: 12, fontWeight: '800' },
  switchMiniLabel: { fontSize: 12.5, fontWeight: '700', color: '#CBD5E1' },
  quickPauseRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  pauseMiniBtn: {
    backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  pauseMiniBtnText: { fontSize: 11.5, fontWeight: '700', color: '#CBD5E1' },

  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    flex: 1,
    minWidth: 138,
    backgroundColor: '#111A2E',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    shadowColor: '#000',
    shadowOpacity: 0.32,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  kpiCardUrgent: {
    backgroundColor: '#0E2421',
    borderColor: '#00E0A4',
    borderWidth: 1.5,
    shadowColor: '#00A87E',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  kpiLabel: { fontSize: 11.5, fontWeight: '700', color: '#94A3B8' },
  kpiValue: { fontSize: 24, fontWeight: '900', color: '#F8FAFC', marginTop: 4 },
  kpiValueSm: { fontSize: 17, fontWeight: '900', color: '#F8FAFC', marginTop: 8 },

  // Chips
  chipsScroll: { gap: 8, paddingVertical: 2 },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    backgroundColor: '#111A2E',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
  },
  chipActive: { backgroundColor: '#241D0F', borderColor: '#EAB308' },
  chipActiveDark: { backgroundColor: '#0E2421', borderColor: '#00A87E' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#CBD5E1' },
  chipTextActive: { color: '#FDE68A' },
  chipTextActiveDark: { color: '#FFFFFF' },
  catPill: { backgroundColor: '#162238', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  catPillActive: {
    backgroundColor: '#FACC15',
    shadowColor: '#EAB308',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  catPillText: { fontSize: 12, fontWeight: '700', color: '#CBD5E1' },
  catPillTextActive: { color: '#0B1220' },

  // Orders
  orderCard: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.34,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  orderCardUrgent: {
    borderColor: '#FACC15',
    borderWidth: 2,
    shadowColor: '#EAB308',
    shadowOpacity: 0.34,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  orderHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  orderCode: { fontSize: 16, fontWeight: '900', color: '#F8FAFC' },
  orderSubMeta: { fontSize: 11.5, color: '#94A3B8', marginTop: 3, fontWeight: '600' },
  orderTotalValue: { fontSize: 15.5, fontWeight: '900', color: '#F8FAFC' },
  orderNetValue: { fontSize: 11.5, fontWeight: '700', color: '#34D399', marginTop: 2 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
  statusBadgeText: { fontSize: 11, fontWeight: '800' },
  orderCustomerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0C1424',
    padding: 10,
    borderRadius: 11,
  },
  orderCustomerName: { fontSize: 13.5, fontWeight: '800', color: '#F8FAFC' },
  orderCustomerAddr: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  chatMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#111A2E',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
  },
  chatMiniBtnText: { fontSize: 12, fontWeight: '700', color: '#34D399' },
  orderItemsBox: { gap: 7 },
  orderItemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  orderItemQtyBadge: { backgroundColor: '#0E2421', borderWidth: 1, borderColor: 'rgba(0, 168, 126, 0.45)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  orderItemQtyText: { fontSize: 11.5, fontWeight: '800', color: '#EAB308' },
  orderItemName: { fontSize: 13.5, fontWeight: '700', color: '#F8FAFC' },
  orderItemOpt: { fontSize: 11.5, color: '#94A3B8', marginTop: 1 },
  orderItemPrice: { fontSize: 13, fontWeight: '700', color: '#CBD5E1' },
  orderNoteBox: { flexDirection: 'row', gap: 6, backgroundColor: '#241D0F', padding: 8, borderRadius: 8, marginTop: 4 },
  orderNoteText: { flex: 1, fontSize: 12, color: '#FDE68A', fontWeight: '600' },
  serialRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  serialSaveBtn: { backgroundColor: '#00A87E', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  serialSaveBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 },
  orderActionsRow: { flexDirection: 'row', gap: 8 },

  // Catalog
  catalogTopBar: { gap: 10 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#111A2E',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#F8FAFC', padding: 0 },
  prodGrid: { gap: 12 },
  prodGridDesktop: { flexDirection: 'row', flexWrap: 'wrap' },
  prodCard: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  prodCardDesktop: { width: '48.8%' },
  prodCardPaused: { opacity: 0.72 },
  prodRowTop: { flexDirection: 'row', gap: 12 },
  prodThumbWrap: { width: 82, height: 82, borderRadius: 12, overflow: 'hidden', backgroundColor: '#162238', position: 'relative' },
  prodThumb: { width: '100%', height: '100%' },
  prodThumbFallback: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  prodPromoBadge: { position: 'absolute', top: 5, left: 5, backgroundColor: '#DC2626', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  prodPromoBadgeText: { fontSize: 10, fontWeight: '900', color: '#FFFFFF' },
  prodPausedOverlay: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15,23,42,0.82)', paddingVertical: 3, alignItems: 'center' },
  prodPausedOverlayText: { fontSize: 9, fontWeight: '900', color: '#FFFFFF', letterSpacing: 0.5 },
  prodName: { flex: 1, fontSize: 14.5, fontWeight: '800', color: '#F8FAFC', lineHeight: 19 },
  prodCatLabel: { fontSize: 11.5, fontWeight: '700', color: '#94A3B8' },
  prodPrice: { fontSize: 15, fontWeight: '900', color: '#34D399' },
  prodPriceOld: { fontSize: 12, color: '#94A3B8', textDecorationLine: 'line-through' },
  prodMetaTiny: { fontSize: 11, color: '#94A3B8', fontWeight: '600' },
  rxTinyBadge: { backgroundColor: '#26141A', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 },
  rxTinyBadgeText: { fontSize: 10, fontWeight: '800', color: '#FCA5A5' },
  prodActionsRow: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.14)', paddingTop: 10 },
  prodMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    backgroundColor: '#0C1424',
  },
  prodMiniBtnText: { fontSize: 12, fontWeight: '700', color: '#E2E8F0' },

  // Profile & Danger Zone
  profileGrid: { gap: 16 },
  profileGridDesktop: { flexDirection: 'row', alignItems: 'flex-start' },
  dangerZoneCard: {
    backgroundColor: '#26141A',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    gap: 10,
  },
  dangerZoneTitle: { fontSize: 15, fontWeight: '800', color: '#FCA5A5' },
  dangerZoneDesc: { fontSize: 12.5, color: '#FECACA', lineHeight: 18 },

  // Wallet
  walletHero: {
    backgroundColor: '#0C1424',
    borderRadius: 20,
    padding: 20,
    gap: 16,
    borderWidth: 1.2,
    borderColor: 'rgba(234, 179, 8, 0.45)',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  walletHeroLabel: { fontSize: 12.5, color: '#CBD5E1', fontWeight: '600' },
  walletHeroValue: { fontSize: 32, fontWeight: '900', color: '#EAB308', marginTop: 4 },
  walletStatsRow: { flexDirection: 'row', gap: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.12)', paddingTop: 14 },
  walletStatItem: { flex: 1 },
  walletStatLabel: { fontSize: 11, color: '#94A3B8', fontWeight: '600' },
  walletStatValue: { fontSize: 14.5, fontWeight: '800', color: '#FFFFFF', marginTop: 2 },
  payoutDestBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#0C1424', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.18)', padding: 12, borderRadius: 12 },
  payoutDestLabel: { fontSize: 11, color: '#94A3B8', fontWeight: '700' },
  payoutDestValue: { fontSize: 14, color: '#F8FAFC', fontWeight: '800', marginTop: 2 },
  payoutDestSub: { fontSize: 12, color: '#94A3B8', marginTop: 1 },
  walletHistRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(148, 163, 184, 0.14)' },
  walletHistTitle: { fontSize: 13.5, fontWeight: '800', color: '#F8FAFC' },
  walletHistSub: { fontSize: 11.5, color: '#94A3B8', marginTop: 2 },
  walletHistAmount: { fontSize: 14, fontWeight: '900', color: '#34D399' },

  // Buttons
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FACC15',
    borderTopWidth: 1,
    borderTopColor: 'rgba(254, 240, 138, 0.85)',
    paddingVertical: 13,
    borderRadius: 14,
    shadowColor: '#EAB308',
    shadowOpacity: 0.38,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  primaryCtaText: { fontSize: 14.5, fontWeight: '900', color: '#0B1220' },
  primaryCtaSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FACC15',
    borderTopWidth: 1,
    borderTopColor: 'rgba(254, 240, 138, 0.85)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    shadowColor: '#EAB308',
    shadowOpacity: 0.32,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  primaryCtaSmallText: { fontSize: 13, fontWeight: '900', color: '#0B1220' },
  secondaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#111A2E',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 11,
  },
  secondaryCtaCompact: {
    backgroundColor: '#111A2E',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.28)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  secondaryCtaText: { fontSize: 13, fontWeight: '800', color: '#E2E8F0' },

  actionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 11 },
  actionBtnSuccess: {
    backgroundColor: '#00A87E',
    borderTopWidth: 1,
    borderTopColor: 'rgba(110, 231, 183, 0.6)',
    shadowColor: '#00A87E',
    shadowOpacity: 0.42,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  actionBtnDanger: {
    backgroundColor: '#26141A',
    borderWidth: 1.5,
    borderColor: 'rgba(248, 113, 113, 0.55)',
  },
  actionBtnPrimary: {
    backgroundColor: '#FACC15',
    borderTopWidth: 1,
    borderTopColor: 'rgba(254, 240, 138, 0.85)',
    shadowColor: '#EAB308',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  actionBtnNavy: { backgroundColor: '#0E2421' },
  actionBtnOutlineDanger: { backgroundColor: '#111A2E', borderWidth: 1.5, borderColor: 'rgba(248, 113, 113, 0.45)' },
  actionBtnTextLight: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  actionBtnTextDark: { fontSize: 13, fontWeight: '900', color: '#0B1220' },
  actionBtnTextDanger: { fontSize: 13, fontWeight: '800', color: '#F87171' },

  // Empty
  emptyCard: {
    backgroundColor: '#111A2E',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    gap: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#F8FAFC', textAlign: 'center' },
  emptyDesc: { fontSize: 13, color: '#94A3B8', textAlign: 'center', lineHeight: 19, maxWidth: 340 },

  // Terms
  termsRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginBottom: 14 },
  checkbox: { width: 21, height: 21, borderRadius: 6, borderWidth: 1.5, borderColor: 'rgba(148, 163, 184, 0.36)', justifyContent: 'center', alignItems: 'center', marginTop: 1 },
  checkboxActive: { backgroundColor: '#00A87E', borderColor: '#00E0A4' },
  termsText: { flex: 1, fontSize: 12.5, color: '#CBD5E1', lineHeight: 18 },
  termsLink: { fontWeight: '800', color: '#34D399', textDecorationLine: 'underline' },
  termsBody: { fontSize: 13.5, color: '#CBD5E1', lineHeight: 21, marginVertical: 10 },

  // Modals
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(11,30,45,0.62)', justifyContent: 'center', alignItems: 'center', padding: 14 },
  modalCard: {
    backgroundColor: '#111A2E',
    borderRadius: 22,
    padding: 18,
    width: '100%',
    maxHeight: '92%',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 14,
  },
  modalSheetMobile: { borderRadius: 20, maxWidth: 540 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12, gap: 10 },
  modalTitle: { fontSize: 18, fontWeight: '900', color: '#F8FAFC' },
  modalSub: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  modalDesc: { fontSize: 13, color: '#94A3B8', lineHeight: 19 },
  modalCloseBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#162238', justifyContent: 'center', alignItems: 'center' },
  modalFooterRow: { flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: 12, marginTop: 6 },

  // Gallery Slots
  gallerySlotsRow: { flexDirection: 'row', gap: 8 },
  gallerySlotWrap: { flex: 1, position: 'relative' },
  gallerySlotMain: { flex: 1.25 },
  gallerySlotBtn: {
    height: 76,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(148, 163, 184, 0.36)',
    backgroundColor: '#0C1424',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  gallerySlotImg: { width: '100%', height: '100%' },
  gallerySlotLabel: { fontSize: 10.5, fontWeight: '700', color: '#94A3B8' },
  gallerySlotRemove: { position: 'absolute', top: -5, right: -5, width: 20, height: 20, borderRadius: 10, backgroundColor: '#DC2626', justifyContent: 'center', alignItems: 'center' },

  smartVerticalBox: {
    marginTop: 12,
    backgroundColor: '#0C1A28',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.38)',
    borderRadius: 12,
    padding: 12,
  },
  smartVerticalTitle: { fontSize: 13, fontWeight: '800', color: '#7DD3FC', marginBottom: 4 },
  accordionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#162238',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  accordionBtnText: { fontSize: 13.5, fontWeight: '800', color: '#E2E8F0' },
  accordionBody: {
    marginTop: 6,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#0C1424',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },

  catManageRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(148, 163, 184, 0.14)' },
  catManageName: { fontSize: 14, fontWeight: '800', color: '#F8FAFC' },
  catManageCount: { fontSize: 11.5, color: '#94A3B8' },
  iconSquareBtn: { width: 34, height: 34, borderRadius: 9, backgroundColor: '#162238', justifyContent: 'center', alignItems: 'center' },

  chatBubble: { maxWidth: '84%', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14 },
  chatBubbleMine: { alignSelf: 'flex-end', backgroundColor: '#0E2421', borderWidth: 1, borderColor: 'rgba(0, 168, 126, 0.45)', borderBottomRightRadius: 4 },
  chatBubbleOther: { alignSelf: 'flex-start', backgroundColor: '#162238', borderBottomLeftRadius: 4 },
  chatBubbleText: { fontSize: 13.5, color: '#F8FAFC' },
  chatBubbleTime: { fontSize: 10, color: '#94A3B8', marginTop: 3, alignSelf: 'flex-end' },
  chatSendBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FACC15',
    borderTopWidth: 1,
    borderTopColor: 'rgba(254, 240, 138, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#EAB308',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
});