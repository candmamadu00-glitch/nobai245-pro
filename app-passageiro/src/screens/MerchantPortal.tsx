import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  ActivityIndicator,
  Linking,
  RefreshControl,
  Image,
  Platform,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';

const VERTICAL_OPTIONS: Array<{ id: string; label: string; icon3d: Illustration3DType; perishable: boolean }> = [
  { id: 'RESTAURANT', label: 'Restaurante', icon3d: 'food', perishable: true },
  { id: 'PHARMACY', label: 'Farmácia', icon3d: 'pharmacy', perishable: false },
  { id: 'ELECTRONICS', label: 'Eletrônicos', icon3d: 'electronics', perishable: false },
  { id: 'FASHION', label: 'Moda & Loja', icon3d: 'fashion', perishable: false },
  { id: 'COSMETICS', label: 'Cosméticos', icon3d: 'cosmetics', perishable: false },
  { id: 'GROCERY', label: 'Mercado', icon3d: 'grocery', perishable: true },
];

const ORDER_STATUS_META: Record<string, { label: string; bg: string; fg: string }> = {
  PENDING_PAYMENT: { label: 'Aguardando Pagamento', bg: '#FEF3C7', fg: '#B45309' },
  AWAITING_STORE: { label: 'Novo Pedido • Aceitar!', bg: '#DCFCE7', fg: '#15803D' },
  PREPARING: { label: 'Em Preparo / Separação', bg: '#DBEAFE', fg: '#1D4ED8' },
  READY_FOR_PICKUP: { label: 'Pronto • Aguardando Motoboy', bg: '#FEF9C3', fg: '#A16207' },
  DRIVER_ASSIGNED: { label: 'Entregador a Caminho', bg: '#E0E7FF', fg: '#4338CA' },
  OUT_FOR_DELIVERY: { label: 'Em Rota de Entrega', bg: '#F3E8FF', fg: '#7E22CE' },
  DELIVERED: { label: 'Entregue com Sucesso', bg: '#DCFCE7', fg: '#166534' },
  CANCELLED_BY_CUSTOMER: { label: 'Cancelado pelo Cliente', bg: '#FEE2E2', fg: '#B91C1C' },
  CANCELLED_BY_STORE: { label: 'Recusado pela Loja', bg: '#FEE2E2', fg: '#B91C1C' },
  CANCELLED_TIMEOUT: { label: 'Expirado (Tempo SLA)', bg: '#FEE2E2', fg: '#B91C1C' },
};

function playMerchantChime() {
  try {
    const win: any = typeof globalThis !== 'undefined' ? (globalThis as any).window : undefined;
    const AudioCtx = win?.AudioContext || win?.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1108.73, 1318.51];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.38);
    });
  } catch {}
}

function parseAddonsText(raw: string): Array<{ name: string; priceXof: number }> {
  return String(raw || '')
    .split(',')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const match = chunk.match(/^(.+?)(?:[:=+]\s*(\d+))?$/);
      return {
        name: (match?.[1] || chunk).trim(),
        priceXof: match?.[2] ? Number(match[2]) : 0,
      };
    });
}

function parseCommaList(raw: string): string[] {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractProductMeta(p: any) {
  if (p?.meta) return p.meta;
  if (!p?.optionsJson) return { addons: [], gallery: [] };
  try {
    const parsed = typeof p.optionsJson === 'string' ? JSON.parse(p.optionsJson) : p.optionsJson;
    if (Array.isArray(parsed)) return { addons: parsed, gallery: [] };
    return parsed || { addons: [], gallery: [] };
  } catch {
    return { addons: [], gallery: [] };
  }
}

export function MerchantPortal() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stores, setStores] = useState<any[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [showRegister, setShowRegister] = useState(false);
  const [activeTab, setActiveTab] = useState<'orders' | 'catalog' | 'finance'>('orders');
  const [orders, setOrders] = useState<any[]>([]);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowTick, setNowTick] = useState(Date.now());
  const prevPendingCountRef = useRef(0);

  // Visualização de Receita Médica & IMEI em pedidos
  const [viewingPrescriptionUrl, setViewingPrescriptionUrl] = useState<string | null>(null);
  const [serialDrafts, setSerialDrafts] = useState<Record<string, string>>({});
  const [savingSerialId, setSavingSerialId] = useState<string | null>(null);

  // Formulário de Autocadastro da Loja
  const [storeName, setStoreName] = useState('');
  const [storeDesc, setStoreDesc] = useState('');
  const [vertical, setVertical] = useState('RESTAURANT');
  const [address, setAddress] = useState('');
  const [neighborhood, setNeighborhood] = useState('Centro');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [payoutPhone, setPayoutPhone] = useState('');
  const [minOrderXof, setMinOrderXof] = useState('1500');
  const [prepTimeMinutes, setPrepTimeMinutes] = useState('25');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState<'logo' | 'banner' | 'product' | 'gallery' | null>(null);
  const [savingStore, setSavingStore] = useState(false);

  // Configurações Operacionais (Frete Grátis)
  const [freeDeliveryInput, setFreeDeliveryInput] = useState('');
  const [savingOps, setSavingOps] = useState(false);

  // Formulário Base de Produto
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodPromoPrice, setProdPromoPrice] = useState('');
  const [prodStock, setProdStock] = useState('');
  const [prodAddonsRaw, setProdAddonsRaw] = useState('');
  const [prodImageUrl, setProdImageUrl] = useState<string | null>(null);
  const [prodGallery, setProdGallery] = useState<string[]>([]);
  const [addingProd, setAddingProd] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);

  // Campos Específicos: Farmácia
  const [rxRequired, setRxRequired] = useState(false);
  const [activeIngredient, setActiveIngredient] = useState('');
  const [dosage, setDosage] = useState('');
  const [presentation, setPresentation] = useState('');
  const [laboratory, setLaboratory] = useState('');

  // Campos Específicos: Eletrônicos
  const [elecCondition, setElecCondition] = useState<'NEW' | 'REFURBISHED'>('NEW');
  const [elecWarranty, setElecWarranty] = useState('12 meses');
  const [elecVoltage, setElecVoltage] = useState('220V');
  const [elecSpecs, setElecSpecs] = useState('');

  // Campos Específicos: Moda & Cosméticos
  const [fashionSizesRaw, setFashionSizesRaw] = useState('');
  const [fashionColorsRaw, setFashionColorsRaw] = useState('');
  const [fashionSizeGuide, setFashionSizeGuide] = useState('');
  const [fashionExchangeDays, setFashionExchangeDays] = useState('7');

  // Campos Específicos: Mercado
  const [groceryUnitLabel, setGroceryUnitLabel] = useState('');

  const activeStore = stores.find((s) => s.id === selectedStoreId) || stores[0] || null;

  useEffect(() => {
    if (activeStore) {
      setFreeDeliveryInput(activeStore.freeDeliveryMinXof ? String(activeStore.freeDeliveryMinXof) : '');
    }
  }, [activeStore?.id, activeStore?.freeDeliveryMinXof]);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const pickAndUploadImage = async (target: 'logo' | 'banner' | 'product' | 'gallery') => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permissão necessária', 'Autorize o acesso à galeria para anexar imagens.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: target === 'banner' ? [16, 9] : [1, 1],
        quality: 0.85,
      });

      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];

      setUploadingMedia(target);
      const formData = new FormData();

      if (Platform.OS === 'web') {
        const resp = await fetch(asset.uri);
        const blob = await resp.blob();
        formData.append('image', blob, asset.fileName || `nobai_${target}_${Date.now()}.jpg`);
      } else {
        formData.append('image', {
          uri: asset.uri,
          name: asset.fileName || `nobai_${target}_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
        } as any);
      }

      const uploadRes = await api.post('/marketplace/merchant/upload-image', formData, {
        headers:
          Platform.OS === 'web'
            ? ({ 'Content-Type': undefined } as any)
            : { 'Content-Type': 'multipart/form-data' },
        transformRequest: (data) => data,
      });

      const uploadedUrl = uploadRes.data?.imageUrl;
      if (!uploadedUrl) throw new Error('URL da imagem não retornada pelo servidor.');

      if (target === 'logo') {
        setLogoUrl(uploadedUrl);
        if (activeStore && !showRegister) {
          await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, { logoUrl: uploadedUrl });
          loadStores();
        }
      } else if (target === 'banner') {
        setBannerUrl(uploadedUrl);
        if (activeStore && !showRegister) {
          await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, { bannerUrl: uploadedUrl });
          loadStores();
        }
      } else if (target === 'gallery') {
        setProdGallery((prev) => [...prev.slice(0, 2), uploadedUrl]);
      } else {
        setProdImageUrl(uploadedUrl);
      }
    } catch (err: any) {
      Alert.alert('Erro no Upload', err?.response?.data?.error || err?.message || 'Não foi possível enviar a imagem.');
    } finally {
      setUploadingMedia(null);
    }
  };

  const loadStores = useCallback(async () => {
    try {
      const res = await api.get('/marketplace/merchant/my-stores');
      const list = res.data?.stores || [];
      setStores(list);
      if (list.length > 0) {
        const targetId =
          selectedStoreId && list.some((s: any) => s.id === selectedStoreId) ? selectedStoreId : list[0].id;
        setSelectedStoreId(targetId);
        const ordRes = await api
          .get(`/marketplace/merchant/stores/${targetId}/orders`)
          .catch(() => ({ data: { orders: [] } }));
        const fetchedOrders = ordRes.data?.orders || [];
        setOrders(fetchedOrders);

        const awaitingCount = fetchedOrders.filter((o: any) => o.status === 'AWAITING_STORE').length;
        if (awaitingCount > prevPendingCountRef.current && soundEnabled) {
          playMerchantChime();
        }
        prevPendingCountRef.current = awaitingCount;
      } else {
        setShowRegister(true);
      }
    } catch {
      setShowRegister(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedStoreId, soundEnabled]);

  useEffect(() => {
    loadStores();
    const poll = setInterval(() => {
      loadStores();
    }, 10000);
    return () => clearInterval(poll);
  }, [loadStores]);

  const awaitingOrders = orders.filter((o) => o.status === 'AWAITING_STORE');
  useEffect(() => {
    if (!soundEnabled || awaitingOrders.length === 0) return;
    const bell = setInterval(() => {
      playMerchantChime();
    }, 6000);
    return () => clearInterval(bell);
  }, [soundEnabled, awaitingOrders.length]);

  const handleRegisterStore = async () => {
    if (!storeName.trim() || !address.trim()) {
      Alert.alert('Campos obrigatórios', 'Informe o nome e o endereço do seu estabelecimento.');
      return;
    }
    setSavingStore(true);
    try {
      const res = await api.post('/marketplace/merchant/register', {
        name: storeName.trim(),
        description: storeDesc.trim() || undefined,
        vertical,
        logoUrl: logoUrl || undefined,
        bannerUrl: bannerUrl || undefined,
        address: address.trim(),
        neighborhood: neighborhood.trim() || 'Bissau',
        whatsappPhone: whatsappPhone.trim() || undefined,
        payoutPhone: payoutPhone.trim() || whatsappPhone.trim() || undefined,
        minOrderXof: Number(minOrderXof) || 1000,
        prepTimeMinutes: Number(prepTimeMinutes) || 25,
      });
      setShowRegister(false);
      setStoreName('');
      setStoreDesc('');
      setAddress('');
      setLogoUrl(null);
      setBannerUrl(null);
      if (res.data?.store?.id) setSelectedStoreId(res.data.store.id);
      await loadStores();
      Alert.alert(
        'Cadastro Enviado para Aprovação!',
        'Sua loja passará pela revisão da equipe administrativa Nô Bai 245 antes de ficar visível aos clientes. Enquanto isso, já pode cadastrar seus itens com fotos!'
      );
      setActiveTab('catalog');
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível cadastrar a loja.');
    } finally {
      setSavingStore(false);
    }
  };

  const toggleStoreOpen = async (val: boolean) => {
    if (!activeStore) return;
    try {
      await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, { isOpen: val });
      loadStores();
    } catch {}
  };

  const handlePause30Min = async (minutes: number) => {
    if (!activeStore) return;
    try {
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/pause`, { minutes });
      loadStores();
      Alert.alert(
        minutes > 0 ? 'Loja Pausada por 30 min' : 'Pedidos Retomados!',
        minutes > 0
          ? 'Novos pedidos foram pausados temporariamente.'
          : 'Sua loja voltou a receber pedidos normalmente.'
      );
    } catch {}
  };

  const saveFreeDeliveryConfig = async () => {
    if (!activeStore) return;
    setSavingOps(true);
    try {
      const val = Number(freeDeliveryInput) || 0;
      await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, {
        freeDeliveryMinXof: val,
      });
      await loadStores();
      Alert.alert(
        'Promoção Atualizada!',
        val > 0
          ? `Entrega grátis ativada para pedidos acima de ${val.toLocaleString('pt-PT')} XOF!`
          : 'Entrega grátis desativada.'
      );
    } catch {
      Alert.alert('Aviso', 'Não foi possível atualizar a configuração.');
    } finally {
      setSavingOps(false);
    }
  };

  const handleOrderAction = async (orderId: string, action: 'accept' | 'ready' | 'cancel') => {
    try {
      await api.post(
        `/marketplace/merchant/orders/${orderId}/${action}`,
        action === 'cancel' ? { reason: 'Indisponível no momento' } : {}
      );
      loadStores();
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Falha ao atualizar pedido.');
    }
  };

  const handleSaveOrderSerial = async (orderId: string) => {
    const val = (serialDrafts[orderId] || '').trim();
    if (!val) {
      Alert.alert('Campo vazio', 'Digite o IMEI ou número de série do aparelho.');
      return;
    }
    setSavingSerialId(orderId);
    try {
      await api.patch(`/marketplace/merchant/orders/${orderId}/serial`, { serialNumber: val });
      await loadStores();
      Alert.alert('IMEI / Série Registrado', 'O número de série foi vinculado ao pedido e à garantia.');
    } catch {
      Alert.alert('Erro', 'Não foi possível registrar o número de série.');
    } finally {
      setSavingSerialId(null);
    }
  };

  const handlePrintThermalReceipt = (ord: any) => {
    const itemsText = (ord.items || [])
      .map(
        (it: any) =>
          `${it.quantity}x ${it.productName}${it.selectedOptions ? ` [${it.selectedOptions}]` : ''} - ${Number(it.totalPriceXof).toLocaleString('pt-PT')} XOF${it.notes ? `\n   Obs: ${it.notes}` : ''}`
      )
      .join('\n');

    const serialLine = ord.metadata?.serialNumber ? `\nIMEI/SÉRIE: ${ord.metadata.serialNumber}` : '';
    const rxLine = ord.metadata?.prescriptionUrl ? `\nRECEITA MÉDICA: VERIFICADA` : '';

    if (Platform.OS === 'web') {
      const win: any = typeof globalThis !== 'undefined' ? (globalThis as any).window : undefined;
      if (win?.open) {
        const popup = win.open('', '_blank', 'width=340,height=640');
        if (popup) {
          popup.document.write(`
            <html>
              <head>
                <title>Comanda ${ord.orderCode}</title>
                <style>
                  body { font-family: monospace; width: 280px; margin: 0 auto; padding: 12px; color: #000; font-size: 12px; }
                  h2, h3 { text-align: center; margin: 4px 0; }
                  .line { border-top: 1px dashed #000; margin: 8px 0; }
                  .pin { font-size: 20px; font-weight: bold; text-align: center; border: 2px solid #000; padding: 6px; margin: 8px 0; }
                </style>
              </head>
              <body>
                <h2>NÔ BAI 245</h2>
                <h3>${activeStore?.name || 'Comanda'}</h3>
                <div class="line"></div>
                <div><strong>PEDIDO:</strong> ${ord.orderCode}</div>
                <div><strong>DATA:</strong> ${new Date(ord.createdAt).toLocaleString('pt-PT')}</div>
                <div><strong>CLIENTE:</strong> ${ord.customerName}</div>
                <div><strong>TEL:</strong> ${ord.customerPhone}</div>
                <div><strong>ENTREGA:</strong> ${ord.deliveryAddress}</div>
                ${ord.metadata?.serialNumber ? `<div><strong>IMEI/SÉRIE:</strong> ${ord.metadata.serialNumber}</div>` : ''}
                ${ord.metadata?.prescriptionUrl ? `<div><strong>RECEITA RX:</strong> ANEXADA PELO CLIENTE</div>` : ''}
                <div class="line"></div>
                <pre style="white-space:pre-wrap;font-family:monospace;">${itemsText}</pre>
                <div class="line"></div>
                <div><strong>PAGAMENTO:</strong> ${ord.paymentMethod} (${ord.paymentStatus})</div>
                <div><strong>LÍQUIDO LOJA:</strong> ${Number(ord.storeNetXof).toLocaleString('pt-PT')} XOF</div>
                <div class="pin">PIN COLETA: ${ord.pickupPin}</div>
                <script>window.print();</script>
              </body>
            </html>
          `);
          popup.document.close();
          return;
        }
      }
    }

    Alert.alert(
      `Comanda • ${ord.orderCode}`,
      `Cliente: ${ord.customerName}\nEntrega: ${ord.deliveryAddress}${serialLine}${rxLine}\n\n${itemsText}\n\nPIN Coleta: ${ord.pickupPin}`
    );
  };

  const handleAddProduct = async () => {
    if (!activeStore) return;
    if (!prodName.trim() || !prodPrice || Number(prodPrice) <= 0) {
      Alert.alert('Dados inválidos', 'Informe o nome e o preço em XOF.');
      return;
    }
    setAddingProd(true);
    try {
      const vCfg = VERTICAL_OPTIONS.find((v) => v.id === activeStore.vertical);
      const addonsList = parseAddonsText(prodAddonsRaw);
      const storeVert = activeStore.vertical;

      const richPayload: any = {
        addons: addonsList,
        gallery: prodGallery,
      };

      if (storeVert === 'PHARMACY') {
        richPayload.pharmacy = {
          requiresPrescription: rxRequired,
          activeIngredient: activeIngredient.trim() || undefined,
          dosage: dosage.trim() || undefined,
          presentation: presentation.trim() || undefined,
          laboratory: laboratory.trim() || undefined,
        };
      } else if (storeVert === 'ELECTRONICS') {
        richPayload.electronics = {
          condition: elecCondition,
          warrantyLabel: elecWarranty.trim() || undefined,
          voltage: elecVoltage.trim() || undefined,
          specs: elecSpecs.trim() || undefined,
        };
      } else if (storeVert === 'FASHION' || storeVert === 'COSMETICS') {
        richPayload.fashion = {
          sizes: parseCommaList(fashionSizesRaw),
          colors: parseCommaList(fashionColorsRaw),
          sizeGuide: fashionSizeGuide.trim() || undefined,
          exchangeDays: Number(fashionExchangeDays) || 7,
        };
      } else if (storeVert === 'GROCERY') {
        richPayload.grocery = {
          unitLabel: groceryUnitLabel.trim() || undefined,
        };
      }

      await api.post(`/marketplace/merchant/stores/${activeStore.id}/products`, {
        name: prodName.trim(),
        description: prodDesc.trim() || undefined,
        priceXof: Number(prodPrice),
        promoPriceXof: prodPromoPrice.trim() ? Number(prodPromoPrice) : undefined,
        imageUrl: prodImageUrl || undefined,
        stockQuantity: prodStock.trim() ? Number(prodStock) : null,
        isPerishable: vCfg ? vCfg.perishable : true,
        optionsJson: JSON.stringify(richPayload),
      });

      setProdName('');
      setProdDesc('');
      setProdPrice('');
      setProdPromoPrice('');
      setProdStock('');
      setProdAddonsRaw('');
      setProdImageUrl(null);
      setProdGallery([]);
      setRxRequired(false);
      setActiveIngredient('');
      setDosage('');
      setPresentation('');
      setLaboratory('');
      setElecSpecs('');
      setFashionSizesRaw('');
      setFashionColorsRaw('');
      setFashionSizeGuide('');
      setGroceryUnitLabel('');

      await loadStores();
      Alert.alert(
        'Item Salvo!',
        activeStore.isApproved
          ? 'Publicado imediatamente na vitrine!'
          : 'Salvo no catálogo. Ficará visível assim que a loja for aprovada pelo Admin.'
      );
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Erro ao salvar item.');
    } finally {
      setAddingProd(false);
    }
  };

  const toggleProductAvailable = async (prod: any) => {
    try {
      await api.patch(`/marketplace/merchant/products/${prod.id}`, { isAvailable: !prod.isAvailable });
      loadStores();
    } catch {}
  };

  const handleDeleteProduct = (prod: any) => {
    Alert.alert('Remover Item', `Deseja remover "${prod.name}" do catálogo?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/marketplace/merchant/products/${prod.id}`);
            loadStores();
          } catch {}
        },
      },
    ]);
  };

  const handleRequestPayout = async () => {
    if (!activeStore) return;
    const bal = Number(activeStore.walletBalanceXof || 0);
    if (bal < 1000) {
      Alert.alert('Saldo insuficiente', 'O valor mínimo para transferência Mobile Money é 1.000 XOF.');
      return;
    }
    setRequestingPayout(true);
    try {
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/payouts`, { amountXof: bal });
      await loadStores();
      Alert.alert(
        'Saque Solicitado!',
        `Transferência de ${bal.toLocaleString('pt-PT')} XOF enviada para ${activeStore.payoutPhone}.`
      );
    } catch (err: any) {
      Alert.alert('Aviso', err?.response?.data?.error || 'Erro ao solicitar saque.');
    } finally {
      setRequestingPayout(false);
    }
  };

  const getSlaCountdown = (ord: any) => {
    const slaMin = activeStore?.slaMinutes || 6;
    const deadlineMs = new Date(ord.createdAt).getTime() + slaMin * 60 * 1000;
    const remainingSec = Math.max(0, Math.floor((deadlineMs - nowTick) / 1000));
    const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
    const ss = String(remainingSec % 60).padStart(2, '0');
    return { remainingSec, formatted: `${mm}:${ss}` };
  };

  const storeVertical = activeStore?.vertical || 'RESTAURANT';

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* Cabeçalho Branco Editorial */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))}
          style={styles.iconBtn}
        >
          <Ionicons name="arrow-back" size={20} color="#0F172A" />
        </TouchableOpacity>

        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Portal do Parceiro</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {activeStore ? activeStore.name : 'Cadastre sua loja, farmácia ou restaurante'}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => {
            const next = !soundEnabled;
            setSoundEnabled(next);
            if (next) playMerchantChime();
          }}
          style={[
            styles.soundBtn,
            { backgroundColor: soundEnabled ? '#FEF9C3' : '#F1F5F9', borderColor: soundEnabled ? '#FACC15' : '#CBD5E1' },
          ]}
        >
          <Ionicons
            name={soundEnabled ? 'notifications' : 'notifications-off-outline'}
            size={16}
            color={soundEnabled ? '#A16207' : '#64748B'}
          />
        </TouchableOpacity>

        <TouchableOpacity onPress={() => navigation.navigate('MarketplaceHub')} style={styles.vitrineBtn}>
          <Ionicons name="bag-handle-outline" size={14} color="#0F172A" />
          <Text style={styles.vitrineBtnText}>Vitrine</Text>
        </TouchableOpacity>

        {stores.length > 0 && (
          <TouchableOpacity onPress={() => setShowRegister(!showRegister)} style={styles.addBranchBtn}>
            <Text style={styles.addBranchText}>{showRegister ? 'Voltar' : '+ Loja'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <ActivityIndicator color="#0F172A" size="large" style={{ marginTop: 60 }} />
      ) : showRegister || !activeStore ? (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 70 }}>
          <View style={[styles.card, { alignItems: 'center', marginBottom: 16, borderColor: '#FDE047', backgroundColor: '#FFFBEB' }]}>
            <Illustration3D type="store" size={62} />
            <Text style={styles.heroTitle}>Abra Sua Loja, Farmácia ou Restaurante</Text>
            <Text style={styles.heroSub}>
              Ecossistema completo Nô Bai 245: receita médica RX para farmácias, garantia/IMEI para eletrônicos, grade tamanho/cor para moda e comanda térmica.
            </Text>
          </View>

          <View style={[styles.card, { marginBottom: 14 }]}>
            <Text style={styles.sectionHeading}>Identidade Visual (Logo & Capa)</Text>
            <TouchableOpacity
              onPress={() => pickAndUploadImage('banner')}
              disabled={uploadingMedia === 'banner'}
              style={styles.bannerPicker}
            >
              {bannerUrl ? (
                <Image source={{ uri: bannerUrl }} style={styles.bannerPreview} />
              ) : (
                <View style={{ alignItems: 'center' }}>
                  <Ionicons name="image-outline" size={26} color="#B45309" />
                  <Text style={styles.uploadHint}>
                    {uploadingMedia === 'banner' ? 'Enviando capa...' : 'Anexar Foto de Capa / Fachada (16:9)'}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 }}>
              <TouchableOpacity
                onPress={() => pickAndUploadImage('logo')}
                disabled={uploadingMedia === 'logo'}
                style={styles.logoPicker}
              >
                {logoUrl ? (
                  <Image source={{ uri: logoUrl }} style={styles.logoPreview} />
                ) : (
                  <Ionicons name="camera-outline" size={24} color="#B45309" />
                )}
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 13.5 }}>Logotipo do Negócio</Text>
                <Text style={{ color: '#64748B', fontSize: 12, marginTop: 2 }}>
                  {uploadingMedia === 'logo'
                    ? 'Enviando logotipo...'
                    : 'Toque ao lado para anexar a marca do seu negócio.'}
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.label}>Segmento do Negócio</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
            {VERTICAL_OPTIONS.map((v) => (
              <TouchableOpacity
                key={v.id}
                onPress={() => setVertical(v.id)}
                style={[styles.vCard, vertical === v.id && styles.vCardActive]}
              >
                <Illustration3D type={v.icon3d} size={40} />
                <Text style={[styles.vLabel, vertical === v.id && { color: '#0F172A', fontWeight: '900' }]}>{v.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={[styles.card, { marginBottom: 14 }]}>
            <Text style={styles.label}>Nome do Estabelecimento *</Text>
            <TextInput
              value={storeName}
              onChangeText={setStoreName}
              placeholder="Ex: Farmácia Central / Bissau Tech / Churrasqueira..."
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.label}>Descrição / Especialidade</Text>
            <TextInput
              value={storeDesc}
              onChangeText={setStoreDesc}
              placeholder="Ex: Medicamentos, smartphones originais, moda..."
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.label}>Endereço Completo *</Text>
            <TextInput
              value={address}
              onChangeText={setAddress}
              placeholder="Rua, Avenida ou ponto de referência"
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.label}>Bairro</Text>
            <TextInput
              value={neighborhood}
              onChangeText={setNeighborhood}
              placeholder="Ex: Centro, Bairro Militar, Bandim..."
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.label}>WhatsApp para Receber Pedidos (+245)</Text>
            <TextInput
              value={whatsappPhone}
              onChangeText={setWhatsappPhone}
              keyboardType="phone-pad"
              placeholder="95XXXXXXX"
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.label}>Número Orange Money para Repasses (+245)</Text>
            <TextInput
              value={payoutPhone}
              onChangeText={setPayoutPhone}
              keyboardType="phone-pad"
              placeholder="95XXXXXXX"
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Pedido Mínimo (XOF)</Text>
                <TextInput value={minOrderXof} onChangeText={setMinOrderXof} keyboardType="numeric" style={styles.input} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Preparo Médio (min)</Text>
                <TextInput value={prepTimeMinutes} onChangeText={setPrepTimeMinutes} keyboardType="numeric" style={styles.input} />
              </View>
            </View>
          </View>

          <TouchableOpacity onPress={handleRegisterStore} disabled={savingStore} style={styles.primaryBtn}>
            {savingStore ? (
              <ActivityIndicator color="#0F172A" />
            ) : (
              <Text style={styles.primaryBtnText}>Enviar Cadastro para Aprovação</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          {stores.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ maxHeight: 46, paddingHorizontal: 14, marginTop: 10 }}
            >
              {stores.map((st) => (
                <TouchableOpacity
                  key={st.id}
                  onPress={() => setSelectedStoreId(st.id)}
                  style={[styles.storeSwitchPill, st.id === activeStore.id && styles.storeSwitchPillActive]}
                >
                  <Text style={{ color: st.id === activeStore.id ? '#0F172A' : '#475569', fontWeight: '800', fontSize: 12 }}>
                    {st.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {!activeStore.isApproved ? (
            <View style={styles.pendingBanner}>
              <Ionicons name="time-outline" size={22} color="#B45309" />
              <View style={{ flex: 1 }}>
                <Text style={styles.pendingTitle}>Aguardando Aprovação do Administrador</Text>
                <Text style={styles.pendingDesc}>
                  Sua loja ainda não está visível para clientes. Aproveite para anexar fotos e cadastrar todos os seus itens!
                </Text>
              </View>
            </View>
          ) : (
            <View style={[styles.card, styles.statusBar]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                {activeStore.logoUrl ? (
                  <Image source={{ uri: activeStore.logoUrl }} style={styles.miniLogo} />
                ) : (
                  <Illustration3D type="store" size={38} />
                )}
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 13.5 }}>
                      {activeStore.isTemporarilyPaused
                        ? '⏸️ Pausada (30 min)'
                        : activeStore.isOpen
                        ? '🟢 Loja Aberta'
                        : '🔴 Loja Fechada'}
                    </Text>
                    {activeStore.isFeatured && (
                      <View style={styles.featuredTag}>
                        <Text style={styles.featuredTagText}>★ Destaque</Text>
                      </View>
                    )}
                  </View>
                  <Text style={{ color: '#64748B', fontSize: 11.5, marginTop: 2 }}>
                    {activeStore.neighborhood} • {storeVertical} • SLA {activeStore.slaMinutes || 6} min
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => handlePause30Min(activeStore.isTemporarilyPaused ? 0 : 30)}
                style={[
                  styles.pauseQuickBtn,
                  activeStore.isTemporarilyPaused && { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' },
                ]}
              >
                <Ionicons
                  name={activeStore.isTemporarilyPaused ? 'play' : 'pause'}
                  size={13}
                  color={activeStore.isTemporarilyPaused ? '#B45309' : '#334155'}
                />
                <Text style={{ fontSize: 11, fontWeight: '800', color: activeStore.isTemporarilyPaused ? '#B45309' : '#334155' }}>
                  {activeStore.isTemporarilyPaused ? 'Retomar' : 'Pausar 30m'}
                </Text>
              </TouchableOpacity>

              <Switch
                value={!!activeStore.isOpen}
                onValueChange={toggleStoreOpen}
                trackColor={{ false: '#CBD5E1', true: '#22C55E' }}
                thumbColor="#FFFFFF"
              />
            </View>
          )}

          {awaitingOrders.length > 0 && (
            <View style={styles.urgentOrderBanner}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Ionicons name="alarm" size={20} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontWeight: '900', fontSize: 13 }}>
                  {awaitingOrders.length} {awaitingOrders.length === 1 ? 'pedido novo aguardando aceite!' : 'pedidos novos aguardando aceite!'}
                </Text>
              </View>
              <TouchableOpacity onPress={playMerchantChime} style={styles.testBellPill}>
                <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 11 }}>🔔 Tocar</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Tabs */}
          <View style={styles.tabsRow}>
            <TouchableOpacity
              onPress={() => setActiveTab('orders')}
              style={[styles.tabBtn, activeTab === 'orders' && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, activeTab === 'orders' && styles.tabTextActive]}>
                Pedidos ({orders.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setActiveTab('catalog')}
              style={[styles.tabBtn, activeTab === 'catalog' && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, activeTab === 'catalog' && styles.tabTextActive]}>
                Catálogo ({activeStore.products?.length || 0})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setActiveTab('finance')}
              style={[styles.tabBtn, activeTab === 'finance' && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, activeTab === 'finance' && styles.tabTextActive]}>Financeiro & Promo</Text>
            </TouchableOpacity>
          </View>

          {activeTab === 'orders' && (
            <ScrollView
              contentContainerStyle={{ padding: 14, paddingBottom: 90 }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => {
                    setRefreshing(true);
                    loadStores();
                  }}
                  tintColor="#0F172A"
                />
              }
            >
              {orders.length === 0 ? (
                <View style={[styles.card, { alignItems: 'center', paddingVertical: 28 }]}>
                  <Illustration3D type="parcel" size={54} />
                  <Text style={{ color: '#0F172A', fontWeight: '900', textAlign: 'center', fontSize: 15, marginTop: 10 }}>
                    Aguardando novos pedidos
                  </Text>
                  <Text style={{ color: '#64748B', fontSize: 12.5, textAlign: 'center', marginTop: 6 }}>
                    Assim que um cliente fizer um pedido, a campainha tocará aqui e você também será notificado no WhatsApp.
                  </Text>
                </View>
              ) : (
                orders.map((ord) => {
                  const stMeta = ORDER_STATUS_META[ord.status] || { label: ord.status, bg: '#F1F5F9', fg: '#334155' };
                  const isAwaiting = ord.status === 'AWAITING_STORE';
                  const sla = isAwaiting ? getSlaCountdown(ord) : null;
                  const meta = ord.metadata || {};

                  return (
                    <View
                      key={ord.id}
                      style={[
                        styles.card,
                        { marginBottom: 12 },
                        isAwaiting && { borderColor: '#22C55E', borderWidth: 2, backgroundColor: '#F0FDF4' },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 15 }}>
                          {ord.orderCode} • {ord.customerName}
                        </Text>
                        <View style={{ backgroundColor: stMeta.bg, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 }}>
                          <Text style={{ color: stMeta.fg, fontWeight: '800', fontSize: 11 }}>{stMeta.label}</Text>
                        </View>
                      </View>

                      {isAwaiting && sla && (
                        <View style={styles.slaBar}>
                          <Ionicons name="timer-outline" size={15} color="#B45309" />
                          <Text style={{ color: '#92400E', fontWeight: '800', fontSize: 12 }}>
                            Aceite em até {sla.formatted} para não cancelar automaticamente
                          </Text>
                        </View>
                      )}

                      <Text style={{ color: '#475569', fontSize: 12.5, marginTop: 6 }}>📍 {ord.deliveryAddress}</Text>
                      <Text style={{ color: '#64748B', fontSize: 11.5, marginTop: 2 }}>
                        💳 {ord.paymentMethod} ({ord.paymentStatus}) • 📞 {ord.customerPhone}
                      </Text>

                      {/* Receita Médica anexada pelo cliente (Farmácia) */}
                      {!!meta.prescriptionUrl && (
                        <TouchableOpacity
                          onPress={() => setViewingPrescriptionUrl(meta.prescriptionUrl)}
                          style={styles.rxOrderCard}
                        >
                          <Image source={{ uri: meta.prescriptionUrl }} style={styles.rxThumb} />
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: '#1D4ED8', fontWeight: '900', fontSize: 12.5 }}>
                              📋 Receita Médica Anexada (RX)
                            </Text>
                            <Text style={{ color: '#334155', fontSize: 11.5, marginTop: 2 }}>
                              Toque para ampliar e validar carimbo/dosagem
                            </Text>
                            {meta.allowGenericSubstitution && (
                              <Text style={{ color: '#15803D', fontWeight: '800', fontSize: 11, marginTop: 2 }}>
                                ✓ Cliente autoriza genérico equivalente
                              </Text>
                            )}
                          </View>
                          <Ionicons name="expand-outline" size={20} color="#1D4ED8" />
                        </TouchableOpacity>
                      )}

                      {/* Regra de substituição de Mercado */}
                      {!!meta.grocerySubstitutionRule && (
                        <View style={styles.infoPillBlue}>
                          <Text style={{ color: '#1E40AF', fontWeight: '800', fontSize: 11.5 }}>
                            🛒 Se faltar na prateleira: {meta.grocerySubstitutionRule}
                          </Text>
                        </View>
                      )}

                      <View style={styles.orderItemsBox}>
                        {(ord.items || []).map((it: any) => (
                          <View key={it.id} style={{ marginBottom: 4 }}>
                            <Text style={{ color: '#0F172A', fontSize: 13.5, fontWeight: '700' }}>
                              • {it.quantity}x {it.productName}
                            </Text>
                            {!!it.selectedOptions && (
                              <Text style={{ color: '#475569', fontSize: 11.5, marginLeft: 12 }}>
                                Opções: {it.selectedOptions}
                              </Text>
                            )}
                            {!!it.notes && (
                              <Text style={{ color: '#B45309', fontSize: 11.5, marginLeft: 12, fontWeight: '600' }}>
                                Obs: {it.notes}
                              </Text>
                            )}
                          </View>
                        ))}
                      </View>

                      {/* Registro de IMEI / Número de Série (Eletrônicos) */}
                      {storeVertical === 'ELECTRONICS' && (
                        <View style={styles.serialBox}>
                          <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 11.5, marginBottom: 6 }}>
                            🛡️ Registro de Garantia • IMEI ou Nº de Série:
                          </Text>
                          {meta.serialNumber ? (
                            <Text style={{ color: '#15803D', fontWeight: '900', fontSize: 13 }}>
                              ✓ Registrado: {meta.serialNumber}
                            </Text>
                          ) : (
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                              <TextInput
                                value={serialDrafts[ord.id] || ''}
                                onChangeText={(t) => setSerialDrafts((prev) => ({ ...prev, [ord.id]: t }))}
                                placeholder="Ex: IMEI 35489210..."
                                placeholderTextColor="#94A3B8"
                                style={[styles.input, { flex: 1, height: 38, marginBottom: 0, fontSize: 12.5 }]}
                              />
                              <TouchableOpacity
                                onPress={() => handleSaveOrderSerial(ord.id)}
                                disabled={savingSerialId === ord.id}
                                style={{
                                  backgroundColor: '#0F172A',
                                  paddingHorizontal: 12,
                                  borderRadius: 10,
                                  justifyContent: 'center',
                                }}
                              >
                                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 11.5 }}>
                                  {savingSerialId === ord.id ? '...' : 'Salvar'}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          )}
                        </View>
                      )}

                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ color: '#15803D', fontWeight: '900', fontSize: 14 }}>
                          Líquido Loja: {Number(ord.storeNetXof).toLocaleString('pt-PT')} XOF
                        </Text>
                        <View style={styles.pickupPinBox}>
                          <Text style={{ color: '#64748B', fontSize: 10, fontWeight: '800' }}>PIN COLETA</Text>
                          <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 15 }}>{ord.pickupPin}</Text>
                        </View>
                      </View>

                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                        {['AWAITING_STORE', 'PENDING_PAYMENT'].includes(ord.status) && (
                          <>
                            <TouchableOpacity
                              onPress={() => handleOrderAction(ord.id, 'accept')}
                              style={[styles.smallBtn, { backgroundColor: '#16A34A', flex: 2 }]}
                            >
                              <Text style={[styles.smallBtnText, { color: '#FFFFFF' }]}>
                                {storeVertical === 'PHARMACY' ? '✓ Validar & Preparar' : '✓ Aceitar & Preparar'}
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => handleOrderAction(ord.id, 'cancel')}
                              style={[styles.smallBtn, { backgroundColor: '#FEE2E2', flex: 1 }]}
                            >
                              <Text style={[styles.smallBtnText, { color: '#B91C1C' }]}>Recusar</Text>
                            </TouchableOpacity>
                          </>
                        )}
                        {ord.status === 'PREPARING' && (
                          <TouchableOpacity
                            onPress={() => handleOrderAction(ord.id, 'ready')}
                            style={[styles.smallBtn, { backgroundColor: '#FACC15', flex: 1 }]}
                          >
                            <Text style={[styles.smallBtnText, { color: '#0F172A' }]}>Pronto p/ Entregador</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() => handlePrintThermalReceipt(ord)}
                          style={[styles.smallBtn, { backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#CBD5E1' }]}
                        >
                          <Ionicons name="print-outline" size={17} color="#0F172A" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() =>
                            Linking.openURL(`https://wa.me/${String(ord.customerPhone || '').replace(/\D/g, '')}`)
                          }
                          style={[
                            styles.smallBtn,
                            { backgroundColor: '#DCFCE7', borderWidth: 1, borderColor: '#86EFAC' },
                          ]}
                        >
                          <Ionicons name="logo-whatsapp" size={17} color="#15803D" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          )}

          {activeTab === 'catalog' && (
            <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 90 }}>
              <View style={[styles.card, { marginBottom: 14 }]}>
                <Text style={styles.sectionHeading}>Fotos da Vitrine da Loja</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => pickAndUploadImage('logo')}
                    disabled={uploadingMedia === 'logo'}
                    style={styles.mediaActionBtn}
                  >
                    <Ionicons name="camera-outline" size={16} color="#0F172A" />
                    <Text style={styles.mediaActionText}>
                      {uploadingMedia === 'logo' ? 'Enviando...' : 'Atualizar Logo'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => pickAndUploadImage('banner')}
                    disabled={uploadingMedia === 'banner'}
                    style={styles.mediaActionBtn}
                  >
                    <Ionicons name="image-outline" size={16} color="#0F172A" />
                    <Text style={styles.mediaActionText}>
                      {uploadingMedia === 'banner' ? 'Enviando...' : 'Atualizar Capa'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={[styles.card, { marginBottom: 16, borderColor: '#FDE047' }]}>
                <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 15, marginBottom: 10 }}>
                  {storeVertical === 'PHARMACY'
                    ? '+ Novo Medicamento ou Produto Farmacêutico'
                    : storeVertical === 'ELECTRONICS'
                    ? '+ Novo Aparelho ou Acessório Eletrônico'
                    : storeVertical === 'FASHION' || storeVertical === 'COSMETICS'
                    ? '+ Nova Peça de Moda ou Cosmético'
                    : '+ Novo Produto, Prato ou Combo'}
                </Text>

                {/* Foto Principal */}
                <TouchableOpacity
                  onPress={() => pickAndUploadImage('product')}
                  disabled={uploadingMedia === 'product'}
                  style={styles.productPhotoPicker}
                >
                  {prodImageUrl ? (
                    <Image source={{ uri: prodImageUrl }} style={styles.productPhotoPreview} />
                  ) : (
                    <View style={{ alignItems: 'center' }}>
                      <Ionicons name="camera" size={28} color="#B45309" />
                      <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 13, marginTop: 4 }}>
                        {uploadingMedia === 'product' ? 'Enviando foto...' : 'Anexar Foto Principal *'}
                      </Text>
                      <Text style={{ color: '#64748B', fontSize: 11, marginTop: 2 }}>
                        Produtos com foto real vendem até 3x mais
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>

                {/* Galeria Extra Multi-Fotos (Amazon / Shein) */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  {prodGallery.map((gUrl, idx) => (
                    <View key={idx} style={{ position: 'relative' }}>
                      <Image source={{ uri: gUrl }} style={{ width: 54, height: 54, borderRadius: 10 }} />
                      <TouchableOpacity
                        onPress={() => setProdGallery((prev) => prev.filter((_, i) => i !== idx))}
                        style={{
                          position: 'absolute',
                          top: -4,
                          right: -4,
                          backgroundColor: '#EF4444',
                          borderRadius: 99,
                          width: 18,
                          height: 18,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Ionicons name="close" size={12} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                  ))}
                  {prodGallery.length < 3 && (
                    <TouchableOpacity
                      onPress={() => pickAndUploadImage('gallery')}
                      disabled={uploadingMedia === 'gallery'}
                      style={styles.addGalleryThumbBtn}
                    >
                      <Ionicons name="add" size={20} color="#475569" />
                      <Text style={{ color: '#475569', fontSize: 9.5, fontWeight: '800' }}>
                        {uploadingMedia === 'gallery' ? '...' : '+ Ângulo'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                <TextInput
                  value={prodName}
                  onChangeText={setProdName}
                  placeholder={
                    storeVertical === 'PHARMACY'
                      ? 'Nome comercial (ex: Amoxicilina 500mg / Paracetamol) *'
                      : storeVertical === 'ELECTRONICS'
                      ? 'Modelo (ex: iPhone 15 128GB / Carregador Turbo 30W) *'
                      : 'Nome do produto ou prato *'
                  }
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
                <TextInput
                  value={prodDesc}
                  onChangeText={setProdDesc}
                  placeholder="Descrição detalhada (indicação, detalhes, benefícios...)"
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TextInput
                    value={prodPrice}
                    onChangeText={setProdPrice}
                    keyboardType="numeric"
                    placeholder="Preço XOF *"
                    placeholderTextColor="#94A3B8"
                    style={[styles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={prodPromoPrice}
                    onChangeText={setProdPromoPrice}
                    keyboardType="numeric"
                    placeholder="Promoção (opc)"
                    placeholderTextColor="#94A3B8"
                    style={[styles.input, { flex: 1 }]}
                  />
                </View>

                {/* CAMPOS ESPECÍFICOS: FARMÁCIA */}
                {storeVertical === 'PHARMACY' && (
                  <View style={styles.segmentBox}>
                    <Text style={styles.segmentBoxTitle}>💊 Dados Farmacêuticos & Controle Sanitário</Text>
                    <View style={styles.rxToggleRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 13 }}>
                          Exige Receita Médica (RX)?
                        </Text>
                        <Text style={{ color: '#64748B', fontSize: 11 }}>
                          Bloqueia compra sem foto da receita anexada pelo cliente
                        </Text>
                      </View>
                      <Switch
                        value={rxRequired}
                        onValueChange={setRxRequired}
                        trackColor={{ false: '#CBD5E1', true: '#2563EB' }}
                        thumbColor="#FFFFFF"
                      />
                    </View>
                    <TextInput
                      value={activeIngredient}
                      onChangeText={setActiveIngredient}
                      placeholder="Princípio ativo / Genérico (ex: Amoxicilina Tri-hidratada)"
                      placeholderTextColor="#94A3B8"
                      style={styles.input}
                    />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        value={dosage}
                        onChangeText={setDosage}
                        placeholder="Dosagem (ex: 500mg)"
                        placeholderTextColor="#94A3B8"
                        style={[styles.input, { flex: 1 }]}
                      />
                      <TextInput
                        value={presentation}
                        onChangeText={setPresentation}
                        placeholder="Caixa/Frasco (ex: 21 comp.)"
                        placeholderTextColor="#94A3B8"
                        style={[styles.input, { flex: 1 }]}
                      />
                    </View>
                    <TextInput
                      value={laboratory}
                      onChangeText={setLaboratory}
                      placeholder="Laboratório fabricante (opcional)"
                      placeholderTextColor="#94A3B8"
                      style={[styles.input, { marginBottom: 0 }]}
                    />
                  </View>
                )}

                {/* CAMPOS ESPECÍFICOS: ELETRÔNICOS */}
                {storeVertical === 'ELECTRONICS' && (
                  <View style={styles.segmentBox}>
                    <Text style={styles.segmentBoxTitle}>⚡ Ficha Técnica & Garantia (Padrão Amazon)</Text>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                      <TouchableOpacity
                        onPress={() => setElecCondition('NEW')}
                        style={[styles.segChip, elecCondition === 'NEW' && styles.segChipActive]}
                      >
                        <Text style={[styles.segChipText, elecCondition === 'NEW' && { color: '#0F172A' }]}>
                          Novo Lacrado
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setElecCondition('REFURBISHED')}
                        style={[styles.segChip, elecCondition === 'REFURBISHED' && styles.segChipActive]}
                      >
                        <Text style={[styles.segChipText, elecCondition === 'REFURBISHED' && { color: '#0F172A' }]}>
                          Seminovo Revisado
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        value={elecWarranty}
                        onChangeText={setElecWarranty}
                        placeholder="Garantia (ex: 12 meses)"
                        placeholderTextColor="#94A3B8"
                        style={[styles.input, { flex: 1 }]}
                      />
                      <TextInput
                        value={elecVoltage}
                        onChangeText={setElecVoltage}
                        placeholder="Voltagem (ex: 220V)"
                        placeholderTextColor="#94A3B8"
                        style={[styles.input, { flex: 1 }]}
                      />
                    </View>
                    <TextInput
                      value={elecSpecs}
                      onChangeText={setElecSpecs}
                      placeholder="Especificações (ex: 128GB, 6GB RAM, Dual SIM, Preto)"
                      placeholderTextColor="#94A3B8"
                      style={[styles.input, { marginBottom: 0 }]}
                    />
                  </View>
                )}

                {/* CAMPOS ESPECÍFICOS: MODA & COSMÉTICOS */}
                {(storeVertical === 'FASHION' || storeVertical === 'COSMETICS') && (
                  <View style={styles.segmentBox}>
                    <Text style={styles.segmentBoxTitle}>👗 Grade de Tamanhos & Cores (Shein / TikTok Shop)</Text>
                    <TextInput
                      value={fashionSizesRaw}
                      onChangeText={setFashionSizesRaw}
                      placeholder={
                        storeVertical === 'COSMETICS'
                          ? 'Volumes / Tamanhos (ex: 50ml, 100ml, 200ml)'
                          : 'Tamanhos disponíveis (ex: P, M, G, GG ou 38, 40, 42)'
                      }
                      placeholderTextColor="#94A3B8"
                      style={styles.input}
                    />
                    <TextInput
                      value={fashionColorsRaw}
                      onChangeText={setFashionColorsRaw}
                      placeholder="Cores ou Tons (ex: Preto, Branco, Dourado)"
                      placeholderTextColor="#94A3B8"
                      style={styles.input}
                    />
                    <TextInput
                      value={fashionSizeGuide}
                      onChangeText={setFashionSizeGuide}
                      placeholder="Guia de Medidas (ex: P: Busto 90cm | M: 96cm | G: 102cm)"
                      placeholderTextColor="#94A3B8"
                      style={styles.input}
                    />
                    <TextInput
                      value={fashionExchangeDays}
                      onChangeText={setFashionExchangeDays}
                      keyboardType="numeric"
                      placeholder="Prazo de troca grátis em dias (ex: 7)"
                      placeholderTextColor="#94A3B8"
                      style={[styles.input, { marginBottom: 0 }]}
                    />
                  </View>
                )}

                {/* CAMPOS ESPECÍFICOS: MERCADO */}
                {storeVertical === 'GROCERY' && (
                  <View style={styles.segmentBox}>
                    <Text style={styles.segmentBoxTitle}>🛒 Unidade & Embalagem</Text>
                    <TextInput
                      value={groceryUnitLabel}
                      onChangeText={setGroceryUnitLabel}
                      placeholder="Peso ou Unidade (ex: 1 kg, 500 g, Fardo 12x, Unidade)"
                      placeholderTextColor="#94A3B8"
                      style={[styles.input, { marginBottom: 0 }]}
                    />
                  </View>
                )}

                <TextInput
                  value={prodAddonsRaw}
                  onChangeText={setProdAddonsRaw}
                  placeholder={
                    storeVertical === 'ELECTRONICS'
                      ? 'Acessórios extras (ex: Capa Protetora:1500, Película:1000)'
                      : 'Adicionais / Opcionais (ex: Extra:300, Embalagem Presente:500)'
                  }
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
                <TextInput
                  value={prodStock}
                  onChangeText={setProdStock}
                  keyboardType="numeric"
                  placeholder="Quantidade em estoque (deixe vazio se ilimitado)"
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
                <TouchableOpacity onPress={handleAddProduct} disabled={addingProd} style={styles.primaryBtn}>
                  {addingProd ? (
                    <ActivityIndicator color="#0F172A" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Salvar no Catálogo</Text>
                  )}
                </TouchableOpacity>
              </View>

              <Text style={styles.sectionHeading}>Itens Cadastrados ({activeStore.products?.length || 0})</Text>
              {(activeStore.products || []).map((p: any) => {
                const pMeta = extractProductMeta(p);
                return (
                  <View key={p.id} style={[styles.card, { marginBottom: 10, opacity: p.isAvailable ? 1 : 0.72 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      {p.imageUrl ? (
                        <Image source={{ uri: p.imageUrl }} style={styles.catalogThumb} />
                      ) : (
                        <View style={styles.catalogThumbPlaceholder}>
                          <Ionicons name="cube-outline" size={22} color="#64748B" />
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 15 }}>{p.name}</Text>
                        {pMeta.pharmacy?.requiresPrescription && (
                          <Text style={{ color: '#1D4ED8', fontSize: 11, fontWeight: '800', marginTop: 2 }}>
                            📋 Exige Receita Médica (RX)
                          </Text>
                        )}
                        {pMeta.electronics?.warrantyLabel && (
                          <Text style={{ color: '#0369A1', fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                            🛡️ {pMeta.electronics.condition === 'REFURBISHED' ? 'Seminovo' : 'Novo'} • Garantia {pMeta.electronics.warrantyLabel}
                          </Text>
                        )}
                        {pMeta.fashion?.sizes?.length > 0 && (
                          <Text style={{ color: '#7E22CE', fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                            Tamanhos: {pMeta.fashion.sizes.join(', ')}
                          </Text>
                        )}
                        {pMeta.grocery?.unitLabel && (
                          <Text style={{ color: '#475569', fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                            Unidade: {pMeta.grocery.unitLabel}
                          </Text>
                        )}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                          <Text style={{ color: '#15803D', fontWeight: '900', fontSize: 14 }}>
                            {Number(p.promoPriceXof || p.priceXof).toLocaleString('pt-PT')} XOF
                          </Text>
                          <View
                            style={{
                              backgroundColor: p.isAvailable ? '#DCFCE7' : '#FEE2E2',
                              paddingHorizontal: 8,
                              paddingVertical: 2,
                              borderRadius: 99,
                            }}
                          >
                            <Text style={{ color: p.isAvailable ? '#15803D' : '#B91C1C', fontSize: 10.5, fontWeight: '800' }}>
                              {p.isAvailable ? 'Disponível' : 'Esgotado Hoje'}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 8 }}>
                        <Switch
                          value={!!p.isAvailable}
                          onValueChange={() => toggleProductAvailable(p)}
                          trackColor={{ false: '#CBD5E1', true: '#22C55E' }}
                          thumbColor="#FFFFFF"
                        />
                        <TouchableOpacity onPress={() => handleDeleteProduct(p)}>
                          <Ionicons name="trash-outline" size={18} color="#DC2626" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          )}

          {activeTab === 'finance' && (
            <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 90 }}>
              <View style={[styles.card, { marginBottom: 14, borderColor: '#86EFAC', backgroundColor: '#F0FDF4' }]}>
                <Text style={{ color: '#166534', fontSize: 11.5, fontWeight: '800' }}>SALDO DISPONÍVEL PARA SAQUE</Text>
                <Text style={{ color: '#15803D', fontSize: 30, fontWeight: '900', marginVertical: 8 }}>
                  {Number(activeStore.walletBalanceXof || 0).toLocaleString('pt-PT')} XOF
                </Text>
                <Text style={{ color: '#334155', fontSize: 12.5, marginBottom: 16 }}>
                  Destino: {activeStore.payoutProvider} ({activeStore.payoutPhone}) • Taxa Plataforma:{' '}
                  {Number(activeStore.commissionRate)}%
                </Text>
                <TouchableOpacity onPress={handleRequestPayout} disabled={requestingPayout} style={styles.primaryBtn}>
                  {requestingPayout ? (
                    <ActivityIndicator color="#0F172A" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Transferir para Meu Orange Money</Text>
                  )}
                </TouchableOpacity>
              </View>

              <View style={styles.card}>
                <Text style={styles.sectionHeading}>🚚 Promoção de Entrega Grátis</Text>
                <Text style={{ color: '#64748B', fontSize: 12.5, marginBottom: 10 }}>
                  Defina um valor mínimo de compra para oferecer entrega grátis aos clientes (deixe 0 para desativar).
                </Text>
                <TextInput
                  value={freeDeliveryInput}
                  onChangeText={setFreeDeliveryInput}
                  keyboardType="numeric"
                  placeholder="Ex: 5000 (Entrega grátis acima de 5.000 XOF)"
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
                <TouchableOpacity
                  onPress={saveFreeDeliveryConfig}
                  disabled={savingOps}
                  style={[styles.primaryBtn, { backgroundColor: '#0F172A' }]}
                >
                  <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>
                    {savingOps ? 'Salvando...' : 'Salvar Regra de Entrega Grátis'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}
        </View>
      )}

      {/* Modal Fullscreen Receita Médica (Farmácia) */}
      <Modal
        visible={!!viewingPrescriptionUrl}
        transparent
        animationType="fade"
        onRequestClose={() => setViewingPrescriptionUrl(null)}
      >
        <View style={styles.rxModalBg}>
          <View style={styles.rxModalCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 16 }}>📋 Receita Médica do Cliente</Text>
              <TouchableOpacity onPress={() => setViewingPrescriptionUrl(null)} style={styles.iconBtn}>
                <Ionicons name="close" size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>
            {viewingPrescriptionUrl && (
              <Image
                source={{ uri: viewingPrescriptionUrl }}
                style={{ width: '100%', height: 380, borderRadius: 12, resizeMode: 'contain', backgroundColor: '#F1F5F9' }}
              />
            )}
            <TouchableOpacity
              onPress={() => setViewingPrescriptionUrl(null)}
              style={[styles.primaryBtn, { marginTop: 12 }]}
            >
              <Text style={styles.primaryBtnText}>Concluir Conferência</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#0F172A', fontSize: 16.5, fontWeight: '900' },
  headerSub: { color: '#64748B', fontSize: 12 },
  soundBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  vitrineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FACC15',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 99,
    marginRight: 6,
  },
  vitrineBtnText: { color: '#0F172A', fontWeight: '800', fontSize: 12 },
  addBranchBtn: { backgroundColor: '#0F172A', paddingHorizontal: 11, paddingVertical: 7, borderRadius: 99 },
  addBranchText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  heroTitle: { color: '#0F172A', fontSize: 18, fontWeight: '900', marginTop: 10, textAlign: 'center' },
  heroSub: { color: '#475569', fontSize: 12.5, textAlign: 'center', marginTop: 4, lineHeight: 18 },
  sectionHeading: { color: '#0F172A', fontSize: 14, fontWeight: '900', marginBottom: 10 },
  bannerPicker: {
    height: 125,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#F59E0B',
    backgroundColor: '#FFFBEB',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bannerPreview: { width: '100%', height: '100%', resizeMode: 'cover' },
  logoPicker: {
    width: 64,
    height: 64,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#F59E0B',
    backgroundColor: '#FFFBEB',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoPreview: { width: '100%', height: '100%', resizeMode: 'cover' },
  uploadHint: { color: '#B45309', fontSize: 12, fontWeight: '800', marginTop: 6 },
  label: { color: '#334155', fontSize: 12, fontWeight: '800', marginBottom: 6 },
  vCard: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 10,
    borderRadius: 14,
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    minWidth: 88,
  },
  vCardActive: { borderColor: '#FACC15', backgroundColor: '#FEF9C3' },
  vLabel: { color: '#475569', fontSize: 11, fontWeight: '700', marginTop: 4 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    color: '#0F172A',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
    marginBottom: 12,
    fontSize: 14,
  },
  primaryBtn: {
    backgroundColor: '#FACC15',
    borderRadius: 14,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  storeSwitchPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    marginRight: 8,
  },
  storeSwitchPillActive: { backgroundColor: '#FACC15', borderColor: '#FACC15' },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    margin: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  pendingTitle: { color: '#92400E', fontWeight: '900', fontSize: 13.5 },
  pendingDesc: { color: '#78350F', fontSize: 11.5, marginTop: 2, lineHeight: 16 },
  statusBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    margin: 12,
    gap: 8,
  },
  miniLogo: { width: 40, height: 40, borderRadius: 12 },
  featuredTag: {
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FACC15',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 99,
  },
  featuredTagText: { color: '#A16207', fontSize: 10, fontWeight: '900' },
  pauseQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  urgentOrderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#16A34A',
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  testBellPill: {
    backgroundColor: '#FACC15',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  slaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    marginTop: 8,
  },
  rxOrderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    borderRadius: 12,
    padding: 10,
    marginTop: 8,
  },
  rxThumb: { width: 48, height: 48, borderRadius: 8, backgroundColor: '#DBEAFE' },
  infoPillBlue: {
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 8,
  },
  serialBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  orderItemsBox: {
    marginVertical: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickupPinBox: {
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FACC15',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    alignItems: 'center',
  },
  tabsRow: { flexDirection: 'row', paddingHorizontal: 12, gap: 8, marginBottom: 4 },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  tabText: { color: '#475569', fontWeight: '700', fontSize: 12 },
  tabTextActive: { color: '#FFFFFF', fontWeight: '800' },
  mediaActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 11,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  mediaActionText: { color: '#0F172A', fontSize: 12, fontWeight: '800' },
  productPhotoPicker: {
    height: 130,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#F59E0B',
    backgroundColor: '#FFFBEB',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    overflow: 'hidden',
  },
  productPhotoPreview: { width: '100%', height: '100%', resizeMode: 'cover' },
  addGalleryThumbBtn: {
    width: 54,
    height: 54,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#94A3B8',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  segmentBoxTitle: { color: '#0F172A', fontWeight: '900', fontSize: 12.5, marginBottom: 8 },
  rxToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  segChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
  },
  segChipActive: { backgroundColor: '#FEF9C3', borderColor: '#FACC15' },
  segChipText: { color: '#475569', fontSize: 12, fontWeight: '800' },
  catalogThumb: { width: 64, height: 64, borderRadius: 14 },
  catalogThumbPlaceholder: {
    width: 64,
    height: 64,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtn: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  smallBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  rxModalBg: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    padding: 16,
  },
  rxModalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
  },
});
