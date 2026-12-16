import React, { useState, useEffect, useCallback, useRef } from 'react';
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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../services/api';
import { Illustration3D, Illustration3DType } from '../components/Illustration3D';

const VERTICAL_OPTIONS: Array<{ id: string; label: string; icon3d: Illustration3DType }> = [
  { id: 'RESTAURANT', label: 'Restaurante', icon3d: 'food' },
  { id: 'PHARMACY', label: 'Farmácia', icon3d: 'pharmacy' },
  { id: 'ELECTRONICS', label: 'Eletrônicos', icon3d: 'electronics' },
  { id: 'FASHION', label: 'Moda & Loja', icon3d: 'fashion' },
  { id: 'COSMETICS', label: 'Cosméticos', icon3d: 'cosmetics' },
  { id: 'GROCERY', label: 'Mercado', icon3d: 'grocery' },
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
    [880, 1108.73, 1318.51].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.38);
    });
  } catch {}
}

function triggerSafeBrowserNotification(title: string, body: string) {
  try {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  } catch {}
}

function SafeOverlayModal({
  visible,
  onClose,
  children,
  maxWidth = 580,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: number;
}) {
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const active = document.activeElement as HTMLElement | null;
      if (active && typeof active.blur === 'function') active.blur();
    }
  }, [visible]);

  if (!visible) return null;

  return (
    <View style={styles.modalBackdrop}>
      <TouchableOpacity style={styles.modalBackdropTap} activeOpacity={1} onPress={onClose} />
      <View style={[styles.modalCard, { maxWidth }]}>{children}</View>
    </View>
  );
}

function parseOpts(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw)) || {};
  } catch {
    return {};
  }
}

export function MerchantPortal() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();

  const [stores, setStores] = useState<any[]>([]);
  const [confirmDeleteProdId, setConfirmDeleteProdId] = useState<string | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [tab, setTab] = useState<'ORDERS' | 'CATALOG' | 'PROFILE' | 'WALLET'>('ORDERS');
  const [orders, setOrders] = useState<any[]>([]);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const knownPendingIdsRef = useRef<Set<string>>(new Set());

  // Cadastro de nova loja
  const [creatingStore, setCreatingStore] = useState(false);
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreVertical, setNewStoreVertical] = useState('RESTAURANT');
  const [newStoreDesc, setNewStoreDesc] = useState('');
  const [newStoreAddress, setNewStoreAddress] = useState('Centro, Bissau');
  const [newStorePhone, setNewStorePhone] = useState('');
  const [newStoreLogo, setNewStoreLogo] = useState<string | null>(null);
  const [acceptedMerchantTerms, setAcceptedMerchantTerms] = useState(false);
  const [merchantTermsOpen, setMerchantTermsOpen] = useState(false);
  const [savingStore, setSavingStore] = useState(false);

  // Edição do Perfil da Loja ativa
  const [editStoreName, setEditStoreName] = useState('');
  const [editStoreVertical, setEditStoreVertical] = useState('RESTAURANT');
  const [editStoreDesc, setEditStoreDesc] = useState('');
  const [editStoreAddress, setEditStoreAddress] = useState('');
  const [editStorePhone, setEditStorePhone] = useState('');
  const [editStorePrep, setEditStorePrep] = useState('25');
  const [editStoreMinOrder, setEditStoreMinOrder] = useState('1000');
  const [editStoreLogo, setEditStoreLogo] = useState<string | null>(null);
  const [updatingStoreProfile, setUpdatingStoreProfile] = useState(false);

  // Editor de Produto (Novo ou Editar existente)
  const [productEditorOpen, setProductEditorOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodPromoPrice, setProdPromoPrice] = useState('');
  const [prodStock, setProdStock] = useState('');
  const [prodCategory, setProdCategory] = useState('');
  const [prodSizes, setProdSizes] = useState('');
  const [prodColors, setProdColors] = useState('');
  const [prodWarranty, setProdWarranty] = useState('');
  const [prodRequiresRx, setProdRequiresRx] = useState(false);
  const [prodAvailable, setProdAvailable] = useState(true);
  const [prodImageUrl, setProdImageUrl] = useState<string | null>(null);
  const [prodGallery, setProdGallery] = useState<string[]>(['', '', '', '']);
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [prodHighlights, setProdHighlights] = useState('');
  const [prodBrandOrigin, setProdBrandOrigin] = useState('');
  const [prodMaterialIngredients, setProdMaterialIngredients] = useState('');
  const [prodWeightPortion, setProdWeightPortion] = useState('');
  const [prodSizeGuide, setProdSizeGuide] = useState('');
  const [prodPrepMinutes, setProdPrepMinutes] = useState('15');
  const [savingProduct, setSavingProduct] = useState(false);

  // Finalização com PIN + Chat Auditável + Saque
  const [pinModalOrder, setPinModalOrder] = useState<any | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [finalizingPin, setFinalizingPin] = useState(false);

  const [chatOrder, setChatOrder] = useState<any | null>(null);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutAccount, setPayoutAccount] = useState('');
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [deletionModalOpen, setDeletionModalOpen] = useState(false);
  const [deletionReason, setDeletionReason] = useState('');
  const [submittingDeletion, setSubmittingDeletion] = useState(false);

  const activeStore = stores.find((s) => s.id === selectedStoreId) || stores[0] || null;

  useEffect(() => {
    if (!activeStore) return;
    setEditStoreName(activeStore.name || '');
    setEditStoreVertical(activeStore.vertical || 'RESTAURANT');
    setEditStoreDesc(activeStore.description || '');
    setEditStoreAddress(activeStore.address || '');
    setEditStorePhone(activeStore.whatsappPhone || '');
    setEditStorePrep(String(activeStore.prepTimeMinutes || 25));
    setEditStoreMinOrder(String(activeStore.minOrderXof || 0));
    setEditStoreLogo(activeStore.logoUrl || null);
  }, [activeStore?.id]);

  const loadMyStores = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/marketplace/merchant/my-stores');
      const list = Array.isArray(res.data?.stores) ? res.data.stores : [];
      setStores(list);
      if (list.length > 0 && !selectedStoreId) {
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
  }, [selectedStoreId]);

  const loadStoreOrders = useCallback(async () => {
    if (!activeStore?.id) return;
    try {
      const res = await api.get(`/marketplace/merchant/stores/${activeStore.id}/orders`);
      const list = Array.isArray(res.data?.orders) ? res.data.orders : [];
      setOrders(list);

      // Alertar apenas novos pedidos em AWAITING_STORE
      const awaiting = list.filter((o: any) => o.status === 'AWAITING_STORE');
      let hasBrandNew = false;
      awaiting.forEach((o: any) => {
        if (!knownPendingIdsRef.current.has(o.id)) {
          knownPendingIdsRef.current.add(o.id);
          hasBrandNew = true;
        }
      });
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
    loadStoreOrders();
    const timer = setInterval(loadStoreOrders, 9000);
    return () => clearInterval(timer);
  }, [loadStoreOrders]);

  const pickImageDataUrl = async (setter: (uri: string) => void) => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 0.72,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      const asset = res.assets[0];
      setter(asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri);
    }
  };

  const handleCreateStore = async () => {
    if (newStoreName.trim().length < 3) {
      setNotice({ type: 'error', text: 'Informe o nome da loja com pelo menos 3 caracteres.' });
      return;
    }
    if (newStoreAddress.trim().length < 5) {
      setNotice({ type: 'error', text: 'Informe o endereço completo ou bairro da loja em Bissau.' });
      return;
    }
    if (newStorePhone.replace(/\D/g, '').length < 7) {
      setNotice({ type: 'error', text: 'Informe um número WhatsApp/SMS válido para receber alertas de pedidos.' });
      return;
    }
    if (!acceptedMerchantTerms) {
      setNotice({ type: 'error', text: 'Marque a caixa aceitando os Termos de Parceria Comercial.' });
      return;
    }
    try {
      setSavingStore(true);
      const res = await api.post('/marketplace/merchant/register', {
        name: newStoreName.trim(),
        vertical: newStoreVertical,
        description: newStoreDesc.trim(),
        address: newStoreAddress.trim(),
        whatsappPhone: newStorePhone.trim(),
        logoUrl: newStoreLogo || undefined,
        acceptedTerms: true,
      });
      setCreatingStore(false);
      setNewStoreName('');
      setNewStoreDesc('');
      setNotice({
        type: 'success',
        text: 'Loja criada! Já pode cadastrar seus produtos e pré-visualizar sua vitrine.',
      });
      await loadMyStores();
      if (res.data?.store?.id) {
        setSelectedStoreId(res.data.store.id);
        setTab('CATALOG');
      }
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.response?.data?.error || 'Erro ao criar estabelecimento.',
      });
    } finally {
      setSavingStore(false);
    }
  };

  const handleSaveStoreProfile = async () => {
    if (!activeStore?.id || !editStoreName.trim()) return;
    try {
      setUpdatingStoreProfile(true);
      await api.patch(`/marketplace/merchant/stores/${activeStore.id}`, {
        name: editStoreName.trim(),
        vertical: editStoreVertical,
        description: editStoreDesc.trim(),
        address: editStoreAddress.trim(),
        whatsappPhone: editStorePhone.trim(),
        prepTimeMinutes: Number(editStorePrep) || 25,
        minOrderXof: Number(editStoreMinOrder) || 0,
        logoUrl: editStoreLogo || undefined,
      });
      setNotice({ type: 'success', text: 'Perfil da loja atualizado com sucesso!' });
      await loadMyStores();
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.response?.data?.error || 'Erro ao atualizar perfil da loja.',
      });
    } finally {
      setUpdatingStoreProfile(false);
    }
  };

  const handleToggleStorePause = async () => {
    if (!activeStore?.id) return;
    try {
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/pause`, {
        isPaused: !activeStore.isPaused,
      });
      await loadMyStores();
      setNotice({
        type: 'success',
        text: !activeStore.isPaused ? 'Loja pausada temporariamente.' : 'Loja aberta para pedidos!',
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Falha ao alterar status.' });
    }
  };

  const pickProductGallerySlot = async (slotIndex: number) => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 0.78,
      base64: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    setUploadingSlot(slotIndex);
    let finalUri = asset.base64 ? 'data:image/jpeg;base64,' + asset.base64 : asset.uri;
    try {
      const formData = new FormData();
      formData.append('image', {
        uri: asset.uri,
        name: 'product_' + Date.now() + '_' + slotIndex + '.jpg',
        type: 'image/jpeg',
      } as any);
      const upRes = await api.post('/marketplace/merchant/upload-image', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (upRes.data?.imageUrl) {
        finalUri = upRes.data.imageUrl;
      }
    } catch {
      // Fallback seguro para dataUrl caso o envio multipart falhe
    } finally {
      setUploadingSlot(null);
    }
    setProdGallery((prev) => {
      const next = [...prev];
      next[slotIndex] = finalUri;
      const firstValid = next.find((u) => Boolean(u)) || null;
      setProdImageUrl(firstValid);
      return next;
    });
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
    setEditingProduct(null);
    setProdName('');
    setProdDesc('');
    setProdPrice('');
    setProdPromoPrice('');
    setProdStock('');
    setProdCategory('');
    setProdSizes('');
    setProdColors('');
    setProdWarranty('');
    setProdRequiresRx(false);
    setProdAvailable(true);
    setProdImageUrl(null);
    setProdGallery(['', '', '', '']);
    setProdHighlights('');
    setProdBrandOrigin('');
    setProdMaterialIngredients('');
    setProdWeightPortion('');
    setProdSizeGuide('');
    setProdPrepMinutes('15');
    setProductEditorOpen(true);
  };

  const openEditProductEditor = (prod: any) => {
    const opts = parseOpts(prod.optionsJson);
    const rawImgs: string[] = [];
    if (prod.imageUrl) rawImgs.push(prod.imageUrl);
    if (Array.isArray(opts.galleryImages)) {
      for (const u of opts.galleryImages) {
        if (u && !rawImgs.includes(u)) rawImgs.push(u);
      }
    }
    const slots = [rawImgs[0] || '', rawImgs[1] || '', rawImgs[2] || '', rawImgs[3] || ''];
    setEditingProduct(prod);
    setProdName(prod.name || '');
    setProdDesc(prod.description || '');
    setProdPrice(String(prod.priceXof || ''));
    setProdPromoPrice(prod.promoPriceXof ? String(prod.promoPriceXof) : '');
    setProdStock(prod.stockQuantity !== null && prod.stockQuantity !== undefined ? String(prod.stockQuantity) : '');
    setProdCategory(opts.category || '');
    setProdSizes(Array.isArray(opts.sizes) ? opts.sizes.join(', ') : '');
    setProdColors(Array.isArray(opts.colors) ? opts.colors.join(', ') : '');
    setProdWarranty(opts.warrantyMonths ? String(opts.warrantyMonths) : '');
    setProdRequiresRx(Boolean(opts.requiresPrescription));
    setProdAvailable(prod.isAvailable !== false);
    setProdImageUrl(slots[0] || null);
    setProdGallery(slots);
    setProdHighlights(Array.isArray(opts.highlights) ? opts.highlights.join(', ') : (opts.highlights || ''));
    setProdBrandOrigin(opts.brandOrigin || '');
    setProdMaterialIngredients(opts.materialIngredients || '');
    setProdWeightPortion(opts.weightPortion || '');
    setProdSizeGuide(opts.sizeGuide || '');
    setProdPrepMinutes(String(prod.prepTimeMinutes || 15));
    setProductEditorOpen(true);
  };

  const handleSaveProduct = async () => {
    if (!activeStore?.id) return;
    if (!prodName.trim() || !Number(prodPrice)) {
      setNotice({ type: 'error', text: 'Informe o nome e o preço válido em XOF.' });
      return;
    }

    const validGallery = prodGallery.map((u) => String(u || '').trim()).filter(Boolean);
    const coverImage = validGallery[0] || prodImageUrl || null;

    const optionsObj: any = {};
    if (validGallery.length > 0) optionsObj.galleryImages = validGallery;
    if (prodCategory.trim()) optionsObj.category = prodCategory.trim();
    if (prodHighlights.trim()) {
      optionsObj.highlights = prodHighlights.split(',').map((h) => h.trim()).filter(Boolean);
    }
    if (prodBrandOrigin.trim()) optionsObj.brandOrigin = prodBrandOrigin.trim();
    if (prodMaterialIngredients.trim()) optionsObj.materialIngredients = prodMaterialIngredients.trim();
    if (prodWeightPortion.trim()) optionsObj.weightPortion = prodWeightPortion.trim();
    if (prodSizeGuide.trim()) optionsObj.sizeGuide = prodSizeGuide.trim();
    if (prodSizes.trim()) {
      optionsObj.sizes = prodSizes.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (prodColors.trim()) {
      optionsObj.colors = prodColors.split(',').map((c) => c.trim()).filter(Boolean);
    }
    if (Number(prodWarranty) > 0) optionsObj.warrantyMonths = Number(prodWarranty);
    if (prodRequiresRx) optionsObj.requiresPrescription = true;

    const payload = {
      name: prodName.trim(),
      description: prodDesc.trim(),
      priceXof: Number(prodPrice),
      promoPriceXof: Number(prodPromoPrice) > 0 ? Number(prodPromoPrice) : null,
      stockQuantity: prodStock.trim() !== '' ? Number(prodStock) : null,
      prepTimeMinutes: Math.max(5, Number(prodPrepMinutes) || 15),
      isAvailable: prodAvailable,
      imageUrl: coverImage,
      optionsJson: JSON.stringify(optionsObj),
    };

    try {
      setSavingProduct(true);
      if (editingProduct?.id) {
        await api.patch(`/marketplace/merchant/products/${editingProduct.id}`, payload);
        setNotice({ type: 'success', text: `Produto "${prodName.trim()}" atualizado!` });
      } else {
        await api.post(`/marketplace/merchant/stores/${activeStore.id}/products`, payload);
        setNotice({ type: 'success', text: `Produto "${prodName.trim()}" publicado na vitrine!` });
      }
      setProductEditorOpen(false);
      await loadMyStores();
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.response?.data?.error || 'Erro ao salvar produto.',
      });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleQuickToggleProduct = async (prod: any) => {
    try {
      await api.patch(`/marketplace/merchant/products/${prod.id}`, {
        isAvailable: prod.isAvailable === false,
      });
      await loadMyStores();
    } catch {}
  };

  const handleDeleteProduct = async (prod: any) => {
    try {
      await api.delete('/marketplace/merchant/products/' + prod.id);
      setConfirmDeleteProdId(null);
      setNotice({ type: 'success', text: 'Produto "' + prod.name + '" removido.' });
      await loadMyStores();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao excluir produto.' });
    }
  };

  const handleOrderAction = async (orderId: string, action: 'accept' | 'ready' | 'cancel') => {
    try {
      await api.post(`/marketplace/merchant/orders/${orderId}/${action}`);
      setNotice({
        type: 'success',
        text:
          action === 'accept'
            ? 'Pedido aceito! Cliente notificado via SMS.'
            : action === 'ready'
            ? 'Pedido pronto! Entregador Moto acionado.'
            : 'Pedido recusado.',
      });
      await loadStoreOrders();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao atualizar pedido.' });
    }
  };

  const handleFinalizeOrderWithPin = async () => {
    if (!pinModalOrder) return;
    try {
      setFinalizingPin(true);
      await api.post(`/marketplace/orders/${pinModalOrder.id}/complete`, {
        deliveryPin: pinInput.trim(),
      });
      setPinModalOrder(null);
      setPinInput('');
      setNotice({
        type: 'success',
        text: 'Pedido finalizado com PIN e saldo creditado na sua carteira!',
      });
      await Promise.all([loadStoreOrders(), loadMyStores()]);
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.response?.data?.error || 'PIN inválido. Verifique com o cliente.',
      });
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
    if (!activeStore?.id || !Number(payoutAmount)) return;
    try {
      setRequestingPayout(true);
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/payouts`, {
        amountXof: Number(payoutAmount),
        accountInfo: payoutAccount.trim() || activeStore.whatsappPhone,
      });
      setPayoutAmount('');
      setNotice({ type: 'success', text: 'Solicitação de saque enviada ao financeiro!' });
      await loadMyStores();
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
      setNotice({
        type: 'success',
        text: 'Solicitação de exclusão enviada ao Administrador! A loja foi pausada preventivamente.',
      });
      await loadMyStores();
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.response?.data?.error || 'Não foi possível solicitar a exclusão agora.',
      });
    } finally {
      setSubmittingDeletion(false);
    }
  };

  const handleCancelStoreDeletion = async () => {
    if (!activeStore?.id) return;
    try {
      setSubmittingDeletion(true);
      await api.post(`/marketplace/merchant/stores/${activeStore.id}/cancel-deletion`);
      setNotice({ type: 'success', text: 'Solicitação de exclusão cancelada.' });
      await loadMyStores();
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.response?.data?.error || 'Erro ao cancelar solicitação.' });
    } finally {
      setSubmittingDeletion(false);
    }
  };

  const awaitingCount = orders.filter((o) => o.status === 'AWAITING_STORE').length;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* CABEÇALHO DO PORTAL */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={20} color="#0F172A" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 10, fontWeight: '900', color: '#FACC15', letterSpacing: 0.5 }}>
            ÁREA EXCLUSIVA DO LOJISTA • GESTÃO
          </Text>
          <Text style={styles.headerTitle}>Portal do Parceiro Nô Bai 245</Text>
          <Text style={styles.headerSub}>
            {activeStore ? activeStore.name : 'Gerencie sua loja, catálogo e pedidos'}
          </Text>
        </View>
        {activeStore && (
          <TouchableOpacity
            style={styles.previewStoreBtn}
            onPress={() => navigation.navigate('MarketplaceHub', { storeId: activeStore.id, previewStore: activeStore })}
          >
            <Ionicons name="eye" size={16} color="#0F172A" />
            <Text style={styles.previewStoreBtnText}>Ver como Cliente</Text>
          </TouchableOpacity>
        )}
      </View>

      {notice && (
        <View style={[styles.noticeBar, notice.type === 'error' ? styles.noticeErr : styles.noticeOk]}>
          <Text style={styles.noticeText}>{notice.text}</Text>
          <TouchableOpacity onPress={() => setNotice(null)}>
            <Ionicons name="close" size={18} color="#0F172A" />
          </TouchableOpacity>
        </View>
      )}

      {/* BANNER SONORO DE NOVO PEDIDO */}
      {awaitingCount > 0 && (
        <TouchableOpacity style={styles.urgentBanner} onPress={() => setTab('ORDERS')}>
          <Ionicons name="notifications" size={20} color="#FFFFFF" />
          <Text style={styles.urgentBannerText}>
            Você tem {awaitingCount} novo(s) pedido(s) aguardando aceite! Toque para atender.
          </Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <ActivityIndicator size="large" color="#FACC15" style={{ marginTop: 40 }} />
      ) : !activeStore || creatingStore ? (
        /* ==================== CADASTRO DE NOVA LOJA ==================== */
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.cardTitle}>Cadastrar Estabelecimento Parceiro</Text>
              {stores.length > 0 && (
                <TouchableOpacity onPress={() => setCreatingStore(false)}>
                  <Text style={{ color: '#2563EB', fontWeight: '700' }}>Cancelar</Text>
                </TouchableOpacity>
              )}
            </View>
            <Text style={styles.cardSub}>
              Escolha o departamento, envie sua logo e comece a cadastrar seus produtos hoje.
            </Text>

            <Text style={styles.label}>Departamento / Segmento *</Text>
            <View style={styles.deptSelectorGrid}>
              {VERTICAL_OPTIONS.map((v) => (
                <TouchableOpacity
                  key={v.id}
                  style={[
                    styles.deptOption,
                    newStoreVertical === v.id && styles.deptOptionActive,
                  ]}
                  onPress={() => setNewStoreVertical(v.id)}
                >
                  <Illustration3D type={v.icon3d} size={28} />
                  <Text style={styles.deptOptionLabel}>{v.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Nome da Loja ou Restaurante *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Restaurante Sabores de Bissau"
              value={newStoreName}
              onChangeText={setNewStoreName}
            />

            <Text style={styles.label}>Descrição Curta</Text>
            <TextInput
              style={styles.input}
              placeholder="Especialidades, horários de funcionamento, diferenciais..."
              value={newStoreDesc}
              onChangeText={setNewStoreDesc}
            />

            <Text style={styles.label}>Endereço / Bairro em Bissau *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Av. Amílcar Cabral, Centro"
              value={newStoreAddress}
              onChangeText={setNewStoreAddress}
            />

            <Text style={styles.label}>WhatsApp / Telefone SMS de Alertas *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 955000000"
              keyboardType="phone-pad"
              value={newStorePhone}
              onChangeText={setNewStorePhone}
            />

            <Text style={styles.label}>Logotipo da Loja (opcional)</Text>
            <TouchableOpacity
              style={styles.uploadBox}
              onPress={() => pickImageDataUrl(setNewStoreLogo)}
            >
              {newStoreLogo ? (
                <Image source={{ uri: newStoreLogo }} style={{ width: 64, height: 64, borderRadius: 12 }} />
              ) : (
                <Ionicons name="image-outline" size={24} color="#475569" />
              )}
              <Text style={styles.uploadBoxText}>
                {newStoreLogo ? 'Logo carregada ✓ (Toque para trocar)' : 'Escolher Logo na Galeria'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.termsRow}
              onPress={() => setAcceptedMerchantTerms(!acceptedMerchantTerms)}
            >
              <Ionicons
                name={acceptedMerchantTerms ? 'checkbox' : 'square-outline'}
                size={20}
                color="#0F172A"
              />
              <Text style={styles.termsText}>
                Li e aceito os{' '}
                <Text
                  style={{ fontWeight: '800', textDecorationLine: 'underline' }}
                  onPress={() => setMerchantTermsOpen(true)}
                >
                  Termos de Parceria Comercial, Repasses e Política de Intermediação Nô Bai 245
                </Text>
                .
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.primaryBtn, savingStore && { opacity: 0.6 }]}
              disabled={savingStore}
              onPress={handleCreateStore}
            >
              <Text style={styles.primaryBtnText}>
                {savingStore ? 'Criando Estabelecimento...' : 'Criar Minha Loja Agora'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      ) : (
        /* ==================== PAINEL DO LOJISTA ATIVO ==================== */
        <View style={{ flex: 1 }}>
          {/* SELETOR DE LOJAS (SE TIVER MAIS DE UMA) + BOTÃO NOVA LOJA */}
          <View style={styles.storeSwitcherBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }}>
              {stores.map((st) => (
                <TouchableOpacity
                  key={st.id}
                  style={[
                    styles.storePill,
                    st.id === activeStore.id && styles.storePillActive,
                  ]}
                  onPress={() => setSelectedStoreId(st.id)}
                >
                  <Text
                    style={[
                      styles.storePillText,
                      st.id === activeStore.id && styles.storePillTextActive,
                    ]}
                  >
                    {st.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity
              style={styles.newStoreMiniBtn}
              onPress={() => setCreatingStore(true)}
            >
              <Ionicons name="add" size={16} color="#0F172A" />
              <Text style={styles.newStoreMiniText}>Nova Loja</Text>
            </TouchableOpacity>
          </View>

          {/* NAVEGAÇÃO DAS 4 ABAS ORGANIZADAS */}
          <View style={styles.portalTabs}>
            {[
              { id: 'ORDERS', label: `Pedidos (${orders.length})` },
              { id: 'CATALOG', label: `Produtos (${activeStore.products?.length || 0})` },
              { id: 'PROFILE', label: 'Minha Loja' },
              { id: 'WALLET', label: 'Carteira' },
            ].map((t) => (
              <TouchableOpacity
                key={t.id}
                style={[styles.portalTab, tab === t.id && styles.portalTabActive]}
                onPress={() => setTab(t.id as any)}
              >
                <Text style={[styles.portalTabText, tab === t.id && styles.portalTabTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadMyStores(); loadStoreOrders(); }} />}
          >
            {tab === 'ORDERS' && (
              /* -------------------- ABA 1: PEDIDOS AO VIVO -------------------- */
              <View>
                {(() => {
                  const deliveredOrders = orders.filter((o: any) => o.status === 'DELIVERED');
                  const activeCount = orders.filter((o: any) =>
                    ['AWAITING_STORE', 'PREPARING', 'READY_FOR_PICKUP', 'DRIVER_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(o.status)
                  ).length;
                  const totalNet = deliveredOrders.reduce(
                    (acc: number, o: any) => acc + Number(o.storeNetXof || o.subtotalXof || 0),
                    0
                  );
                  return (
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                      <View style={[styles.card, { flex: 1, padding: 12 }]}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>EM ANDAMENTO</Text>
                        <Text style={{ fontSize: 18, fontWeight: '900', color: '#0F172A', marginTop: 2 }}>
                          {activeCount}
                        </Text>
                      </View>
                      <View style={[styles.card, { flex: 1, padding: 12 }]}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>CONCLUÍDOS</Text>
                        <Text style={{ fontSize: 18, fontWeight: '900', color: '#15803D', marginTop: 2 }}>
                          {deliveredOrders.length}
                        </Text>
                      </View>
                      <View style={[styles.card, { flex: 1.4, padding: 12 }]}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>LÍQUIDO VENDAS</Text>
                        <Text style={{ fontSize: 16, fontWeight: '900', color: '#0F172A', marginTop: 2 }}>
                          {totalNet.toLocaleString()} XOF
                        </Text>
                      </View>
                    </View>
                  );
                })()}
                {orders.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Illustration3D type="store" size={48} />
                    <Text style={styles.emptyTitle}>Nenhum pedido recebido ainda</Text>
                    <Text style={styles.emptySub}>
                      Mantenha seu catálogo completo e esta aba aberta para receber alertas sonoros instantâneos.
                    </Text>
                  </View>
                ) : (
                  orders.map((ord: any) => {
                    const meta = ORDER_STATUS_META[ord.status] || {
                      label: ord.status,
                      bg: '#F1F5F9',
                      fg: '#0F172A',
                    };
                    const canFinalizePin = [
                      'PREPARING',
                      'READY_FOR_PICKUP',
                      'DRIVER_ASSIGNED',
                      'OUT_FOR_DELIVERY',
                    ].includes(ord.status);

                    return (
                      <View key={ord.id} style={styles.orderCard}>
                        <View style={styles.rowBetween}>
                          <View>
                            <Text style={styles.orderCode}>Pedido #{ord.orderCode}</Text>
                            <Text style={styles.orderCustomer}>
                              Cliente: {ord.customerName || 'Consumidor'} • {ord.customerPhone || ''}
                            </Text>
                          </View>
                          <View style={[styles.badge, { backgroundColor: meta.bg }]}>
                            <Text style={[styles.badgeText, { color: meta.fg }]}>{meta.label}</Text>
                          </View>
                        </View>

                        <Text style={styles.orderAddress}>
                          Entrega: {ord.deliveryAddress}
                        </Text>

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                          <View
                            style={[
                              styles.badge,
                              { backgroundColor: ord.paymentMethod === 'CASH' ? '#FEF3C7' : '#DCFCE7' },
                            ]}
                          >
                            <Text
                              style={[
                                styles.badgeText,
                                { color: ord.paymentMethod === 'CASH' ? '#92400E' : '#166534' },
                              ]}
                            >
                              {ord.paymentMethod === 'CASH'
                                ? 'Cobrar em Dinheiro na Entrega'
                                : 'Pago Online (Mobile Money)'}
                            </Text>
                          </View>

                          {!!ord.pickupPin &&
                            ['AWAITING_STORE', 'PREPARING', 'READY_FOR_PICKUP', 'DRIVER_ASSIGNED'].includes(ord.status) && (
                              <View style={[styles.badge, { backgroundColor: '#0F172A' }]}>
                                <Text style={[styles.badgeText, { color: '#FACC15' }]}>
                                  PIN Retirada Motoboy: {ord.pickupPin}
                                </Text>
                              </View>
                            )}
                        </View>

                        {(() => {
                          const parsedNotes = parseOpts(ord.notes);
                          const extraInfo = [
                            parsedNotes.cashChangeFor ? `Troco para: ${Number(parsedNotes.cashChangeFor).toLocaleString()} XOF` : '',
                            parsedNotes.grocerySubstitutionRule ? `Mercado: ${parsedNotes.grocerySubstitutionRule}` : '',
                            parsedNotes.customerNote ? `Obs: ${parsedNotes.customerNote}` : '',
                          ].filter(Boolean);
                          if (extraInfo.length === 0) return null;
                          return (
                            <Text style={{ fontSize: 12, color: '#B45309', fontWeight: '700', marginTop: 6 }}>
                              {extraInfo.join(' • ')}
                            </Text>
                          );
                        })()}

                        <View style={styles.itemsListBox}>
                          {(ord.items || []).map((it: any, i: number) => (
                            <Text key={i} style={styles.orderItemLine}>
                              • {it.quantity}x {it.productName}{' '}
                              {it.notes ? `(${it.notes})` : ''}
                            </Text>
                          ))}
                        </View>

                        <View style={[styles.rowBetween, { marginTop: 10, flexWrap: 'wrap', gap: 8 }]}>
                          <Text style={styles.orderNetText}>
                            Receber Líquido: {Number(ord.storeNetXof || ord.subtotalXof || 0).toLocaleString()} XOF
                          </Text>

                          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                            <TouchableOpacity
                              style={styles.secondaryBtn}
                              onPress={() => openOrderChat(ord)}
                            >
                              <Ionicons name="chatbubbles-outline" size={15} color="#0F172A" />
                              <Text style={styles.secondaryBtnText}>Chat & SMS</Text>
                            </TouchableOpacity>

                            {ord.status === 'AWAITING_STORE' && (
                              <>
                                <TouchableOpacity
                                  style={styles.acceptBtn}
                                  onPress={() => handleOrderAction(ord.id, 'accept')}
                                >
                                  <Text style={styles.acceptBtnText}>Aceitar Pedido</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={styles.rejectBtn}
                                  onPress={() => handleOrderAction(ord.id, 'cancel')}
                                >
                                  <Text style={styles.rejectBtnText}>Recusar</Text>
                                </TouchableOpacity>
                              </>
                            )}

                            {ord.status === 'PREPARING' && (
                              <TouchableOpacity
                                style={styles.readyBtn}
                                onPress={() => handleOrderAction(ord.id, 'ready')}
                              >
                                <Text style={styles.readyBtnText}>Pronto p/ Motoboy</Text>
                              </TouchableOpacity>
                            )}

                            {canFinalizePin && (
                              <TouchableOpacity
                                style={styles.pinFinishBtn}
                                onPress={() => {
                                  setPinModalOrder(ord);
                                  setPinInput('');
                                }}
                              >
                                <Ionicons name="key" size={14} color="#FFFFFF" />
                                <Text style={styles.pinFinishBtnText}>Finalizar c/ PIN</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      </View>
                    );
                  })
                )}
              </View>
            )}

            {tab === 'CATALOG' && (
              /* -------------------- ABA 2: CATÁLOGO & EDIÇÃO DE PRODUTOS -------------------- */
              <View>
                <View style={styles.catalogHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTitle}>Produtos da Sua Vitrine</Text>
                    <Text style={styles.cardSub}>
                      Edite preços, fotos, estoque, tamanhos ou disponibilidade a qualquer momento.
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.primaryBtnCompact} onPress={openNewProductEditor}>
                    <Ionicons name="add" size={18} color="#0F172A" />
                    <Text style={styles.primaryBtnText}>Novo Produto</Text>
                  </TouchableOpacity>
                </View>

                {(activeStore.products || []).length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Illustration3D type="store" size={48} />
                    <Text style={styles.emptyTitle}>Sua vitrine ainda está vazia</Text>
                    <Text style={styles.emptySub}>
                      Adicione seus pratos, medicamentos, aparelhos ou produtos para começar a vender.
                    </Text>
                    <TouchableOpacity style={styles.primaryBtn} onPress={openNewProductEditor}>
                      <Text style={styles.primaryBtnText}>+ Cadastrar Primeiro Produto</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  (activeStore.products || []).map((prod: any) => {
                    const opts = parseOpts(prod.optionsJson);
                    return (
                      <View key={prod.id} style={styles.prodRowCard}>
                        {prod.imageUrl ? (
                          <Image source={{ uri: prod.imageUrl }} style={styles.prodThumb} />
                        ) : (
                          <View style={styles.prodThumbPlaceholder}>
                            <Illustration3D type="store" size={28} />
                          </View>
                        )}
                        <View style={{ flex: 1 }}>
                          <View style={styles.rowBetween}>
                            <Text style={styles.prodName}>{prod.name}</Text>
                            <View
                              style={[
                                styles.badge,
                                prod.isAvailable !== false
                                  ? { backgroundColor: '#DCFCE7' }
                                  : { backgroundColor: '#FEE2E2' },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.badgeText,
                                  prod.isAvailable !== false
                                    ? { color: '#166534' }
                                    : { color: '#991B1B' },
                                ]}
                              >
                                {prod.isAvailable !== false ? 'Ativo' : 'Pausado'}
                              </Text>
                            </View>
                          </View>

                          {!!opts.category && (
                            <Text style={styles.prodMeta}>Seção: {opts.category}</Text>
                          )}
                          <Text style={styles.prodPrice}>
                            {Number(prod.priceXof).toLocaleString()} XOF
                            {prod.promoPriceXof
                              ? `  →  Promo: ${Number(prod.promoPriceXof).toLocaleString()} XOF`
                              : ''}
                          </Text>

                          <View style={styles.prodActionsRow}>
                            <TouchableOpacity
                              style={styles.editProdBtn}
                              onPress={() => openEditProductEditor(prod)}
                            >
                              <Ionicons name="create-outline" size={15} color="#0F172A" />
                              <Text style={styles.editProdBtnText}>Editar Produto</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={styles.secondaryBtn}
                              onPress={() => handleQuickToggleProduct(prod)}
                            >
                              <Text style={styles.secondaryBtnText}>
                                {prod.isAvailable !== false ? 'Pausar' : 'Ativar'}
                              </Text>
                            </TouchableOpacity>

                            {confirmDeleteProdId === prod.id ? (
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <TouchableOpacity
                                  style={{
                                    backgroundColor: '#DC2626',
                                    paddingHorizontal: 10,
                                    paddingVertical: 7,
                                    borderRadius: 8,
                                  }}
                                  onPress={() => handleDeleteProduct(prod)}
                                >
                                  <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' }}>
                                    Confirmar Exclusão
                                  </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={{
                                    backgroundColor: '#E2E8F0',
                                    paddingHorizontal: 9,
                                    paddingVertical: 7,
                                    borderRadius: 8,
                                  }}
                                  onPress={() => setConfirmDeleteProdId(null)}
                                >
                                  <Text style={{ color: '#0F172A', fontSize: 11.5, fontWeight: '700' }}>
                                    Cancelar
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            ) : (
                              <TouchableOpacity
                                style={styles.deleteIconBtn}
                                onPress={() => setConfirmDeleteProdId(prod.id)}
                              >
                                <Ionicons name="trash-outline" size={16} color="#DC2626" />
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      </View>
                    );
                  })
                )}
              </View>
            )}

            {tab === 'PROFILE' && (
              /* -------------------- ABA 3: PERFIL DA LOJA & PRÉ-VISUALIZAÇÃO -------------------- */
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.cardTitle}>Configurações da Loja</Text>
                    <Text style={styles.cardSub}>
                      Status:{' '}
                      {activeStore.isApproved
                        ? '✅ Aprovada e Visível ao Público'
                        : '⏳ Aguardando Aprovação do Administrador'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.previewStoreBtn}
                    onPress={() => navigation.navigate('MarketplaceHub', { storeId: activeStore.id, previewStore: activeStore })}
                  >
                    <Ionicons name="eye" size={16} color="#0F172A" />
                    <Text style={styles.previewStoreBtnText}>Abrir Vitrine</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Loja Aberta para Receber Pedidos</Text>
                    <Text style={styles.cardSub}>
                      Desative se precisar pausar o atendimento temporariamente.
                    </Text>
                  </View>
                  <Switch
                    value={!activeStore.isPaused}
                    onValueChange={handleToggleStorePause}
                  />
                </View>

                <Text style={styles.label}>Departamento da Loja</Text>
                <View style={styles.deptSelectorGrid}>
                  {VERTICAL_OPTIONS.map((v) => (
                    <TouchableOpacity
                      key={v.id}
                      style={[
                        styles.deptOption,
                        editStoreVertical === v.id && styles.deptOptionActive,
                      ]}
                      onPress={() => setEditStoreVertical(v.id)}
                    >
                      <Illustration3D type={v.icon3d} size={24} />
                      <Text style={styles.deptOptionLabel}>{v.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>Nome da Loja</Text>
                <TextInput
                  style={styles.input}
                  value={editStoreName}
                  onChangeText={setEditStoreName}
                />

                <Text style={styles.label}>Descrição</Text>
                <TextInput
                  style={styles.input}
                  value={editStoreDesc}
                  onChangeText={setEditStoreDesc}
                />

                <Text style={styles.label}>Endereço / Bairro</Text>
                <TextInput
                  style={styles.input}
                  value={editStoreAddress}
                  onChangeText={setEditStoreAddress}
                />

                <Text style={styles.label}>WhatsApp / Telefone SMS</Text>
                <TextInput
                  style={styles.input}
                  value={editStorePhone}
                  onChangeText={setEditStorePhone}
                />

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Tempo Preparo (min)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={editStorePrep}
                      onChangeText={setEditStorePrep}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Pedido Mínimo (XOF)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={editStoreMinOrder}
                      onChangeText={setEditStoreMinOrder}
                    />
                  </View>
                </View>

                <Text style={styles.label}>Logotipo da Loja</Text>
                <TouchableOpacity
                  style={styles.uploadBox}
                  onPress={() => pickImageDataUrl(setEditStoreLogo)}
                >
                  {editStoreLogo ? (
                    <Image source={{ uri: editStoreLogo }} style={{ width: 56, height: 56, borderRadius: 10 }} />
                  ) : (
                    <Ionicons name="image-outline" size={22} color="#475569" />
                  )}
                  <Text style={styles.uploadBoxText}>Alterar Foto / Logo da Loja</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryBtn, updatingStoreProfile && { opacity: 0.6 }]}
                  disabled={updatingStoreProfile}
                  onPress={handleSaveStoreProfile}
                >
                  <Text style={styles.primaryBtnText}>
                    {updatingStoreProfile ? 'Salvando Alterações...' : 'Salvar Dados da Loja'}
                  </Text>
                </TouchableOpacity>


                <TouchableOpacity
                  style={[styles.secondaryBtn, { marginTop: 12, justifyContent: 'center' }]}
                  onPress={() => setMerchantTermsOpen(true)}
                >
                  <Ionicons name="document-text-outline" size={16} color="#0F172A" />
                  <Text style={styles.secondaryBtnText}>Ler Termos de Parceria e Privacidade</Text>
                </TouchableOpacity>

                {/* ZONA DE SOLICITAÇÃO DE EXCLUSÃO DA LOJA */}
                <View
                  style={{
                    marginTop: 20,
                    padding: 14,
                    borderRadius: 12,
                    backgroundColor: '#FEF2F2',
                    borderWidth: 1,
                    borderColor: '#FECACA',
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '800', color: '#991B1B' }}>
                    Encerramento / Exclusão da Loja
                  </Text>
                  {activeStore.deletionRequest ? (
                    <View style={{ marginTop: 6 }}>
                      <Text style={{ fontSize: 12.5, color: '#7F1D1D', lineHeight: 18 }}>
                        ⏳ Solicitação de exclusão enviada ao sistema administrativo. Motivo: "{activeStore.deletionRequest.reason}".
                      </Text>
                      <TouchableOpacity
                        style={[styles.secondaryBtn, { marginTop: 10, alignSelf: 'flex-start' }]}
                        disabled={submittingDeletion}
                        onPress={handleCancelStoreDeletion}
                      >
                        <Text style={styles.secondaryBtnText}>Cancelar Solicitação de Exclusão</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View style={{ marginTop: 6 }}>
                      <Text style={{ fontSize: 12.5, color: '#7F1D1D', lineHeight: 18 }}>
                        Caso deseje encerrar este estabelecimento no Nô Bai 245, envie uma solicitação para processamento pelo administrador.
                      </Text>
                      <TouchableOpacity
                        style={{
                          marginTop: 10,
                          alignSelf: 'flex-start',
                          backgroundColor: '#DC2626',
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 8,
                        }}
                        onPress={() => {
                          setDeletionReason('');
                          setDeletionModalOpen(true);
                        }}
                      >
                        <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' }}>
                          Solicitar Exclusão da Loja
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </View>
            )}

            {tab === 'WALLET' && (
              /* -------------------- ABA 4: CARTEIRA & REPASSES -------------------- */
              <View style={styles.card}>
                <Text style={styles.cardSub}>Saldo Líquido Disponível para Saque</Text>
                <Text style={styles.walletBalance}>
                  {Number(activeStore.walletBalanceXof || 0).toLocaleString()} XOF
                </Text>
                <Text style={styles.cardSub}>
                  Comissão da plataforma intermediadora: {Number(activeStore.commissionRate || 12)}% sobre vendas concluídas.
                </Text>

                <Text style={[styles.label, { marginTop: 14 }]}>Valor do Saque (XOF)</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  placeholder="Ex: 15000"
                  value={payoutAmount}
                  onChangeText={setPayoutAmount}
                />

                <Text style={styles.label}>Conta Orange Money / MTN MoMo / IBAN</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Número ou conta para transferência"
                  value={payoutAccount}
                  onChangeText={setPayoutAccount}
                />

                <TouchableOpacity
                  style={[styles.primaryBtn, requestingPayout && { opacity: 0.6 }]}
                  disabled={requestingPayout}
                  onPress={handleRequestPayout}
                >
                  <Text style={styles.primaryBtnText}>
                    {requestingPayout ? 'Enviando...' : 'Solicitar Transferência'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      )}

      {/* ==================== MODAL EDITOR DE PRODUTO (CRIAR / EDITAR) ==================== */}
      <SafeOverlayModal
        visible={productEditorOpen}
        onClose={() => setProductEditorOpen(false)}
        maxWidth={560}
      >
        <ScrollView style={{ maxHeight: 600 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>
              {editingProduct ? 'Editar Produto' : 'Novo Produto na Vitrine'}
            </Text>
            <TouchableOpacity onPress={() => setProductEditorOpen(false)}>
              <Ionicons name="close" size={22} color="#0F172A" />
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Nome do Produto *</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: Frango Cafriela, Paracetamol 500mg, iPhone 15..."
            value={prodName}
            onChangeText={setProdName}
          />

          <Text style={styles.label}>Descrição / Detalhes</Text>
          <TextInput
            style={styles.input}
            placeholder="Ingredientes, especificações técnicas, volume..."
            value={prodDesc}
            onChangeText={setProdDesc}
          />

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Preço Normal (XOF) *</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                placeholder="3500"
                value={prodPrice}
                onChangeText={setProdPrice}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Preço Promocional (XOF)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                placeholder="Opcional"
                value={prodPromoPrice}
                onChangeText={setProdPromoPrice}
              />
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Categoria / Seção</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: Pratos, Bebidas, Perfumes"
                value={prodCategory}
                onChangeText={setProdCategory}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Estoque (opcional)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                placeholder="Ilimitado"
                value={prodStock}
                onChangeText={setProdStock}
              />
            </View>
          </View>

          {/* GALERIA MULTI-ÂNGULO (3+ FOTOS RECOMENDADAS ESTILO SHEIN / AMAZON / TIKTOK SHOP) */}
          <View style={{ marginTop: 10, marginBottom: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.label}>Fotos do Produto (Recomendado: mínimo 3 ângulos)</Text>
              <View
                style={{
                  backgroundColor: prodGallery.filter(Boolean).length >= 3 ? '#DCFCE7' : '#FEF9C3',
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 999,
                }}
              >
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: '800',
                    color: prodGallery.filter(Boolean).length >= 3 ? '#166534' : '#854D0E',
                  }}
                >
                  {prodGallery.filter(Boolean).length}/3 fotos {prodGallery.filter(Boolean).length >= 3 ? '✓ Vitrine Pro' : 'recomendadas'}
                </Text>
              </View>
            </View>
            <Text style={{ fontSize: 11.5, color: '#64748B', marginTop: 2, marginBottom: 8 }}>
              {activeStore?.vertical === 'RESTAURANT'
                ? 'Mostre o prato completo, os acompanhamentos e a embalagem/porção.'
                : 'Mostre a frente, o verso/detalhe e o produto em uso ou aberto.'}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {[
                { idx: 0, title: 'Foto 1 • Capa' },
                { idx: 1, title: 'Foto 2 • Detalhe' },
                { idx: 2, title: activeStore?.vertical === 'RESTAURANT' ? 'Foto 3 • Porção' : 'Foto 3 • Verso/Uso' },
                { idx: 3, title: 'Foto 4 • Extra' },
              ].map((slot) => {
                const uri = prodGallery[slot.idx];
                const isUploading = uploadingSlot === slot.idx;
                return (
                  <View
                    key={slot.idx}
                    style={{
                      width: '48%',
                      borderWidth: 1.5,
                      borderColor: uri ? '#0038A8' : '#CBD5E1',
                      borderStyle: uri ? 'solid' : 'dashed',
                      borderRadius: 12,
                      padding: 8,
                      backgroundColor: '#F8FAFC',
                      alignItems: 'center',
                    }}
                  >
                    <TouchableOpacity
                      style={{ width: '100%', alignItems: 'center' }}
                      disabled={isUploading}
                      onPress={() => pickProductGallerySlot(slot.idx)}
                    >
                      {isUploading ? (
                        <ActivityIndicator size="small" color="#0038A8" style={{ marginVertical: 22 }} />
                      ) : uri ? (
                        <Image source={{ uri }} style={{ width: '100%', height: 76, borderRadius: 8 }} />
                      ) : (
                        <View style={{ height: 76, alignItems: 'center', justifyContent: 'center' }}>
                          <Ionicons name="camera-outline" size={24} color="#475569" />
                          <Text style={{ fontSize: 10.5, color: '#64748B', marginTop: 4 }}>Adicionar foto</Text>
                        </View>
                      )}
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#0F172A', marginTop: 6 }}>
                        {slot.title}
                      </Text>
                    </TouchableOpacity>
                    {!!uri && (
                      <TouchableOpacity
                        style={{ marginTop: 4, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: '#FEE2E2', borderRadius: 6 }}
                        onPress={() => removeProductGallerySlot(slot.idx)}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '800', color: '#991B1B' }}>Remover</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}
            </View>
          </View>

          {/* FICHA TÉCNICA COMPLETA ESTILO SHEIN / AMAZON / TIKTOK SHOP */}
          <View style={{ backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 12, padding: 10, marginTop: 10 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '900', color: '#0038A8', marginBottom: 4 }}>
              Ficha Técnica & Destaques para o Cliente
            </Text>

            <Text style={styles.label}>Destaques Rápidos (separados por vírgula)</Text>
            <TextInput
              style={styles.input}
              placeholder={
                activeStore?.vertical === 'RESTAURANT'
                  ? 'Ex: Serve 2 pessoas, Acompanha arroz e batata, Feito na hora'
                  : 'Ex: 100% Algodão, Original lacrado, Alta durabilidade'
              }
              value={prodHighlights}
              onChangeText={setProdHighlights}
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>
                  {activeStore?.vertical === 'RESTAURANT' ? 'Especialidade / Chef' : 'Marca / Origem'}
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder={activeStore?.vertical === 'RESTAURANT' ? 'Receita da Casa' : 'Ex: Nike, Samsung, Bissau'}
                  value={prodBrandOrigin}
                  onChangeText={setProdBrandOrigin}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>
                  {activeStore?.vertical === 'RESTAURANT' ? 'Peso / Porção' : 'Peso / Volume'}
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder={activeStore?.vertical === 'RESTAURANT' ? 'Ex: 650g (2 pessoas)' : 'Ex: 500g / 200ml'}
                  value={prodWeightPortion}
                  onChangeText={setProdWeightPortion}
                />
              </View>
            </View>

            <Text style={styles.label}>
              {activeStore?.vertical === 'RESTAURANT' ? 'Ingredientes Principais' : 'Material / Composição'}
            </Text>
            <TextInput
              style={styles.input}
              placeholder={
                activeStore?.vertical === 'RESTAURANT'
                  ? 'Ex: Frango caipira, limão fresco, alho, cebola, especiarias'
                  : 'Ex: Algodão 100%, Alumínio, Couro sintético'
              }
              value={prodMaterialIngredients}
              onChangeText={setProdMaterialIngredients}
            />

            <Text style={styles.label}>
              {activeStore?.vertical === 'RESTAURANT' ? 'Observações / Alérgenos' : 'Guia de Medidas / Dimensões'}
            </Text>
            <TextInput
              style={styles.input}
              placeholder={
                activeStore?.vertical === 'RESTAURANT'
                  ? 'Ex: Sem glúten • Pode pedir sem pimenta'
                  : 'Ex: P: 68x50cm | M: 70x52cm | G: 73x55cm'
              }
              value={prodSizeGuide}
              onChangeText={setProdSizeGuide}
            />

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>
                  {activeStore?.vertical === 'RESTAURANT' ? 'Tamanhos / Porções' : 'Tamanhos / Capacidade'}
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder={activeStore?.vertical === 'RESTAURANT' ? 'Individual, Médio, Família' : 'P, M, G, GG ou 128GB'}
                  value={prodSizes}
                  onChangeText={setProdSizes}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>
                  {activeStore?.vertical === 'RESTAURANT' ? 'Sabores / Ponto' : 'Cores / Modelos'}
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder={activeStore?.vertical === 'RESTAURANT' ? 'Suave, Picante' : 'Preto, Branco, Azul'}
                  value={prodColors}
                  onChangeText={setProdColors}
                />
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Tempo Preparo (min)</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  placeholder="15"
                  value={prodPrepMinutes}
                  onChangeText={setProdPrepMinutes}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Garantia (meses, opcional)</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  placeholder="0"
                  value={prodWarranty}
                  onChangeText={setProdWarranty}
                />
              </View>
            </View>
          </View>

          {activeStore?.vertical === 'PHARMACY' && (
            <View style={styles.switchRow}>
              <Text style={styles.label}>Exige Receita Médica (RX)?</Text>
              <Switch value={prodRequiresRx} onValueChange={setProdRequiresRx} />
            </View>
          )}

          <View style={styles.switchRow}>
            <Text style={styles.label}>Produto Disponível para Venda</Text>
            <Switch value={prodAvailable} onValueChange={setProdAvailable} />
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, savingProduct && { opacity: 0.6 }]}
            disabled={savingProduct}
            onPress={handleSaveProduct}
          >
            <Text style={styles.primaryBtnText}>
              {savingProduct
                ? 'Salvando...'
                : editingProduct
                ? 'Salvar Alterações do Produto'
                : 'Publicar Produto'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeOverlayModal>

      {/* ==================== MODAL FINALIZAÇÃO COM PIN DE 4 DÍGITOS ==================== */}
      <SafeOverlayModal
        visible={!!pinModalOrder}
        onClose={() => setPinModalOrder(null)}
        maxWidth={420}
      >
        {pinModalOrder && (
          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Finalizar Pedido #{pinModalOrder.orderCode}</Text>
              <TouchableOpacity onPress={() => setPinModalOrder(null)}>
                <Ionicons name="close" size={22} color="#0F172A" />
              </TouchableOpacity>
            </View>
            <Text style={styles.cardSub}>
              Digite o código PIN de 4 dígitos fornecido pelo cliente na entrega para concluir o pedido e liberar o saldo na carteira:
            </Text>
            <TextInput
              style={[styles.input, { fontSize: 22, fontWeight: '800', textAlign: 'center', letterSpacing: 6, marginTop: 12 }]}
              keyboardType="numeric"
              maxLength={4}
              placeholder="0000"
              value={pinInput}
              onChangeText={setPinInput}
            />
            <TouchableOpacity
              style={[styles.primaryBtn, finalizingPin && { opacity: 0.6 }]}
              disabled={finalizingPin}
              onPress={handleFinalizeOrderWithPin}
            >
              <Text style={styles.primaryBtnText}>
                {finalizingPin ? 'Validando PIN...' : 'Confirmar PIN e Concluir Entrega'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </SafeOverlayModal>

      {/* ==================== MODAL CHAT AUDITÁVEL COM CLIENTE ==================== */}
      <SafeOverlayModal
        visible={!!chatOrder}
        onClose={() => setChatOrder(null)}
        maxWidth={520}
      >
        {chatOrder && (
          <View style={{ maxHeight: 540 }}>
            <View style={styles.rowBetween}>
              <View>
                <Text style={styles.cardTitle}>Chat do Pedido #{chatOrder.orderCode}</Text>
                <Text style={styles.cardSub}>
                  Histórico auditável • Envia SMS automático ao cliente
                </Text>
              </View>
              <TouchableOpacity onPress={() => setChatOrder(null)}>
                <Ionicons name="close" size={22} color="#0F172A" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 320, marginVertical: 10 }}>
              {chatMessages.length === 0 ? (
                <Text style={styles.emptySub}>Nenhuma mensagem ainda.</Text>
              ) : (
                chatMessages.map((m: any) => (
                  <View
                    key={m.id}
                    style={[
                      styles.chatBubble,
                      m.senderRole === 'MERCHANT' ? styles.chatMine : styles.chatOther,
                    ]}
                  >
                    <Text style={styles.chatSender}>{m.senderName}</Text>
                    <Text style={styles.chatText}>{m.text}</Text>
                  </View>
                ))
              )}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Mensagem para o cliente..."
                value={chatInput}
                onChangeText={setChatInput}
              />
              <TouchableOpacity
                style={styles.sendChatBtn}
                disabled={sendingChat}
                onPress={sendChatMessage}
              >
                <Ionicons name="send" size={18} color="#0F172A" />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeOverlayModal>

      
      {/* ==================== MODAL SOLICITAÇÃO DE EXCLUSÃO DA LOJA ==================== */}
      <SafeOverlayModal
        visible={deletionModalOpen}
        onClose={() => setDeletionModalOpen(false)}
        maxWidth={460}
      >
        <View>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Solicitar Exclusão da Loja</Text>
            <TouchableOpacity onPress={() => setDeletionModalOpen(false)}>
              <Ionicons name="close" size={22} color="#0F172A" />
            </TouchableOpacity>
          </View>
          <Text style={[styles.cardSub, { marginTop: 6 }]}>
            A loja "{activeStore?.name}" será pausada imediatamente e enviada para análise e exclusão definitiva pelo Administrador do Nô Bai 245.
          </Text>
          <Text style={styles.label}>Motivo da solicitação (opcional):</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: Encerramento de atividades, mudança de endereço..."
            value={deletionReason}
            onChangeText={setDeletionReason}
          />
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              { backgroundColor: '#DC2626' },
              submittingDeletion && { opacity: 0.6 },
            ]}
            disabled={submittingDeletion}
            onPress={handleRequestStoreDeletion}
          >
            <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>
              {submittingDeletion ? 'Enviando Solicitação...' : 'Confirmar Solicitação de Exclusão'}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeOverlayModal>

      {/* ==================== MODAL TERMOS DE PARCERIA COMERCIAL ==================== */}
      <SafeOverlayModal
        visible={merchantTermsOpen}
        onClose={() => setMerchantTermsOpen(false)}
        maxWidth={560}
      >
        <ScrollView style={{ maxHeight: 520 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>Termos de Parceria & Intermediação</Text>
            <TouchableOpacity onPress={() => setMerchantTermsOpen(false)}>
              <Ionicons name="close" size={22} color="#0F172A" />
            </TouchableOpacity>
          </View>
          <Text style={styles.legalText}>
            1. Intermediação: A Nô Bai 245 disponibiliza a vitrine digital, processamento de pedidos e logística de entrega por motos dedicadas sem interferir no transporte de passageiros.
          </Text>
          <Text style={styles.legalText}>
            2. Obrigações do Estabelecimento: Manter preços e estoque atualizados, cumprir o tempo de preparo informado e responder exclusivamente pela qualidade, higiene, validade, garantia (Eletrônicos) e conferência de receita médica (Farmácias).
          </Text>
          <Text style={styles.legalText}>
            3. Comunicação e Privacidade: Toda comunicação com o cliente deve ocorrer pelo chat oficial do pedido, ficando armazenada no sistema administrativo para auditoria e segurança de ambas as partes.
          </Text>
        </ScrollView>
      </SafeOverlayModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderColor: '#E2E8F0',
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  headerSub: { fontSize: 12, color: '#64748B' },
  previewStoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FACC15',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  previewStoreBtnText: { fontSize: 12.5, fontWeight: '800', color: '#0F172A' },
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  noticeOk: { backgroundColor: '#DCFCE7' },
  noticeErr: { backgroundColor: '#FEE2E2' },
  noticeText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#0F172A', marginRight: 8 },
  urgentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#15803D',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  urgentBannerText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800', flex: 1 },
  storeSwitcherBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderColor: '#E2E8F0',
  },
  storePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: '#F1F5F9',
    marginRight: 8,
  },
  storePillActive: { backgroundColor: '#0F172A' },
  storePillText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  storePillTextActive: { color: '#FFFFFF' },
  newStoreMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FACC15',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  newStoreMiniText: { fontSize: 12, fontWeight: '800', color: '#0F172A' },
  portalTabs: {
    flexDirection: 'row',
    padding: 8,
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderColor: '#E2E8F0',
  },
  portalTab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
  },
  portalTabActive: { backgroundColor: '#0F172A' },
  portalTabText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  portalTabTextActive: { color: '#FFFFFF' },
  scrollContent: { padding: 16, paddingBottom: 80, maxWidth: 960, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 16,
  },
  cardTitle: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  cardSub: { fontSize: 12.5, color: '#64748B', marginTop: 2 },
  label: { fontSize: 12.5, fontWeight: '700', color: '#334155', marginTop: 12, marginBottom: 6 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  deptSelectorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  deptOption: {
    width: '31%',
    minWidth: 100,
    flexGrow: 1,
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    gap: 4,
  },
  deptOptionActive: { borderColor: '#EAB308', backgroundColor: '#FEFCE8', borderWidth: 2 },
  deptOptionLabel: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  uploadBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#94A3B8',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#F8FAFC',
  },
  uploadBoxText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  termsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  termsText: { flex: 1, fontSize: 12.5, color: '#334155' },
  primaryBtn: {
    backgroundColor: '#FACC15',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  primaryBtnCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FACC15',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  primaryBtnText: { fontSize: 13.5, fontWeight: '800', color: '#0F172A' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  secondaryBtnText: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A', marginTop: 10 },
  emptySub: { fontSize: 13, color: '#64748B', textAlign: 'center', marginTop: 4 },
  catalogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  prodRowCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
  },
  prodThumb: { width: 72, height: 72, borderRadius: 10 },
  prodThumbPlaceholder: {
    width: 72,
    height: 72,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prodName: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  prodMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
  prodPrice: { fontSize: 14, fontWeight: '800', color: '#0F172A', marginTop: 4 },
  prodActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  editProdBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF9C3',
    borderWidth: 1,
    borderColor: '#FACC15',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  editProdBtnText: { fontSize: 12, fontWeight: '800', color: '#0F172A' },
  deleteIconBtn: {
    padding: 7,
    borderRadius: 8,
    backgroundColor: '#FEE2E2',
  },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: '#F1F5F9',
  },
  walletBalance: { fontSize: 28, fontWeight: '900', color: '#0F172A', marginVertical: 6 },
  orderCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  orderCode: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  orderCustomer: { fontSize: 12.5, color: '#475569', marginTop: 2 },
  orderAddress: { fontSize: 12.5, color: '#334155', marginTop: 8 },
  itemsListBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
    gap: 4,
  },
  orderItemLine: { fontSize: 13, color: '#0F172A', fontWeight: '600' },
  orderNetText: { fontSize: 14, fontWeight: '800', color: '#15803D' },
  acceptBtn: { backgroundColor: '#16A34A', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  acceptBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  rejectBtn: { backgroundColor: '#FEE2E2', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  rejectBtnText: { color: '#B91C1C', fontSize: 12.5, fontWeight: '800' },
  readyBtn: { backgroundColor: '#2563EB', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  readyBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
  pinFinishBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#0F172A',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  pinFinishBtnText: { color: '#FACC15', fontSize: 12.5, fontWeight: '800' },
  modalBackdrop: {
    position: Platform.OS === 'web' ? ('fixed' as any) : 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  modalBackdropTap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 18,
    elevation: 10,
  },
  chatBubble: { padding: 10, borderRadius: 12, marginBottom: 8, maxWidth: '85%' },
  chatMine: { alignSelf: 'flex-end', backgroundColor: '#FEF9C3' },
  chatOther: { alignSelf: 'flex-start', backgroundColor: '#F1F5F9' },
  chatSender: { fontSize: 11, fontWeight: '800', color: '#475569' },
  chatText: { fontSize: 13.5, color: '#0F172A' },
  sendChatBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FACC15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  legalText: { fontSize: 13, color: '#334155', lineHeight: 20, marginTop: 10 },
});

export default MerchantPortal;
