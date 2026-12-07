import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, StatusBar, Platform,
  FlatList, TextInput, Alert, ActivityIndicator, Modal,
  KeyboardAvoidingView, Keyboard, ScrollView, Pressable, Linking, Share
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { api } from '../services/api';

const CONTACTS_CACHE_KEY = '@nobai245:emergency_contacts_cache';

interface Contact {
  id: string;
  name: string;
  phone: string;
  relationship?: string;
}

export function EmergencyContacts() {
  const navigation = useNavigation();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [sharingLocation, setSharingLocation] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    AsyncStorage.getItem(CONTACTS_CACHE_KEY)
      .then((raw) => {
        if (raw && isMountedRef.current) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setContacts(parsed);
          }
        }
      })
      .catch(() => {});
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const persistCache = async (list: Contact[]) => {
    try {
      await AsyncStorage.setItem(CONTACTS_CACHE_KEY, JSON.stringify(list));
    } catch {}
  };

  const fetchContacts = useCallback(async () => {
    if (isMountedRef.current) {
      setLoading(true);
      setFetchError(null);
    }
    const requestOnce = () => api.get('/passengers/emergency-contacts');
    try {
      let response;
      try {
        response = await requestOnce();
      } catch (firstErr: any) {
        if (firstErr?.response?.status === 401) throw firstErr;
        await new Promise((r) => setTimeout(r, 1200));
        response = await requestOnce();
      }
      if (isMountedRef.current) {
        const list = Array.isArray(response.data)
          ? response.data
          : Array.isArray(response.data?.contacts)
            ? response.data.contacts
            : [];
        setContacts(list);
        persistCache(list);
        setFetchError(null);
      }
    } catch (error: any) {
      if (isMountedRef.current && error?.response?.status !== 401) {
        setFetchError(
          error?.response?.data?.error ||
          t('error_fetch_contacts', 'Não foi possível atualizar os contatos agora. Toque para tentar novamente.')
        );
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchContacts();
  }, [fetchContacts]);

  function validateBissauPhone(inputPhone: string) {
    const digitsOnly = inputPhone.replace(/\D/g, '');
    const isGB = digitsOnly.startsWith('245') ? digitsOnly.slice(3) : digitsOnly;
    if (isGB.length === 9 && isGB.startsWith('9')) return `+245${isGB}`;
    return null;
  }

  async function buildLiveSafetyMessage(contactName?: string) {
    let mapsLink = 'https://maps.google.com';
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        let loc = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
        ]).catch(() => null);
        if (!loc?.coords) {
          loc = await Location.getLastKnownPositionAsync().catch(() => null);
        }
        if (loc?.coords?.latitude && loc?.coords?.longitude) {
          mapsLink = `https://www.google.com/maps?q=${loc.coords.latitude},${loc.coords.longitude}`;
        }
      }
    } catch {}

    const greeting = contactName ? `Olá ${contactName}, ` : 'Olá, ';
    return `${greeting}estou usando o Nô Bai 245 e compartilhando minha localização em tempo real com você por segurança:\n📍 ${mapsLink}`;
  }

  async function handleShareWithContact(contact: Contact, channel: 'whatsapp' | 'sms') {
    if (sharingLocation) return;
    setSharingLocation(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      const msg = await buildLiveSafetyMessage(contact.name);
      const cleanDigits = contact.phone.replace(/\D/g, '');
      const encoded = encodeURIComponent(msg);

      if (channel === 'whatsapp') {
        const waUrl = `https://wa.me/${cleanDigits}?text=${encoded}`;
        const canOpen = await Linking.canOpenURL(waUrl).catch(() => false);
        if (canOpen) {
          await Linking.openURL(waUrl);
          return;
        }
      }

      const smsSep = Platform.OS === 'ios' ? '&' : '?';
      const smsUrl = `sms:${contact.phone}${smsSep}body=${encoded}`;
      await Linking.openURL(smsUrl).catch(() => Share.share({ message: msg }));
    } finally {
      if (isMountedRef.current) setSharingLocation(false);
    }
  }

  async function handleQuickBroadcast() {
    if (sharingLocation) return;
    setSharingLocation(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      const msg = await buildLiveSafetyMessage();
      if (contacts.length > 0) {
        const primary = contacts[0];
        const cleanDigits = primary.phone.replace(/\D/g, '');
        const waUrl = `https://wa.me/${cleanDigits}?text=${encodeURIComponent(msg)}`;
        const canWa = await Linking.canOpenURL(waUrl).catch(() => false);
        if (canWa) {
          await Linking.openURL(waUrl);
          return;
        }
      }
      await Share.share({ message: msg });
    } finally {
      if (isMountedRef.current) setSharingLocation(false);
    }
  }

  async function handleAddContact() {
    const cleanName = name.trim();
    if (cleanName.length < 3) {
      return Alert.alert(t('invalid_name_title', 'Nome inválido'), t('invalid_name_msg', 'Informe um nome real.'));
    }

    const formattedPhone = validateBissauPhone(phone);
    if (!formattedPhone) {
      return Alert.alert(
        t('invalid_phone_title', 'Telefone inválido'),
        t('invalid_phone_msg', 'Informe um número válido da Guiné-Bissau (ex: 955123456).')
      );
    }

    Keyboard.dismiss();
    setIsSaving(true);

    try {
      const payload = {
        name: cleanName.substring(0, 50),
        phone: formattedPhone,
        relationship: relationship.trim().substring(0, 30) || t('family_friend', 'Familiar / Amigo')
      };

      const response = await api.post('/passengers/emergency-contacts', payload, { timeout: 8000 });
      if (isMountedRef.current) {
        const createdContact = response.data?.contact || response.data;
        if (createdContact?.id) {
          setContacts((prev) => {
            const updated = [createdContact, ...prev];
            persistCache(updated);
            return updated;
          });
        } else {
          fetchContacts();
        }
        Alert.alert(t('success', 'Sucesso'), t('contact_added', 'Contato de emergência adicionado e sincronizado!'));
        resetForm();
        setIsModalOpen(false);
      }
    } catch (error: any) {
      if (isMountedRef.current) {
        Alert.alert(
          t('error_title', 'Erro'),
          error?.response?.data?.error || error?.response?.data?.message || t('contact_add_error', 'Falha ao salvar. Tente novamente.')
        );
      }
    } finally {
      if (isMountedRef.current) setIsSaving(false);
    }
  }

  function resetForm() {
    setName('');
    setPhone('');
    setRelationship('');
  }

  const handleDeleteContact = useCallback((id: string) => {
    Alert.alert(
      t('remove_contact_title', 'Remover Contato'),
      t('remove_contact_msg', 'Deseja remover este contato?'),
      [
        { text: t('back_btn', 'Cancelar'), style: 'cancel' },
        {
          text: t('remove_btn', 'Remover'),
          style: 'destructive',
          onPress: async () => {
            try {
              await api.delete(`/passengers/emergency-contacts/${id}`);
              if (isMountedRef.current) {
                setContacts((prev) => {
                  const updated = prev.filter((c) => c.id !== id);
                  persistCache(updated);
                  return updated;
                });
              }
            } catch (error) {
              if (isMountedRef.current) {
                Alert.alert(t('error_title', 'Erro'), t('contact_add_error', 'Não foi possível remover.'));
              }
            }
          }
        }
      ]
    );
  }, [t]);

  const dynamicTopPadding = Math.max((insets?.top || 0) + 6, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 6 : 14);
  const dynamicBottomPadding = Math.max((insets?.bottom || 0) + 16, Platform.OS === 'android' ? 28 : 16);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#F8FAFC" translucent />

      {/* HEADER */}
      <View style={[styles.header, { paddingTop: dynamicTopPadding }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.iconButton}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          activeOpacity={0.7}
        >
          <Ionicons name="arrow-back" size={24} color="#0F172A" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('emergency_contacts', 'Contatos de Emergência')}</Text>
        <TouchableOpacity
          onPress={() => setIsModalOpen(true)}
          style={styles.iconButton}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          activeOpacity={0.7}
        >
          <Ionicons name="add-circle" size={28} color="#EAB308" />
        </TouchableOpacity>
      </View>

      {loading && contacts.length === 0 ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#EAB308" />
        </View>
      ) : (
        <FlatList
          data={contacts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.listContent, { paddingBottom: dynamicBottomPadding + 20 }]}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View style={styles.bannerContainer}>
              <View style={styles.iconBadge}>
                <Ionicons name="shield-checkmark" size={32} color="#10B981" />
              </View>
              <Text style={styles.title}>{t('safety_network', 'Rede de Segurança Blindada')}</Text>
              <Text style={styles.subtitle}>{t('safety_network_desc', 'Envie sua localização GPS em tempo real e dados da viagem via WhatsApp ou SMS com um toque.')}</Text>

              {contacts.length > 0 && (
                <TouchableOpacity
                  style={styles.shareNowBannerBtn}
                  onPress={handleQuickBroadcast}
                  disabled={sharingLocation}
                  activeOpacity={0.85}
                >
                  {sharingLocation ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="navigate-circle" size={20} color="#FFFFFF" />
                      <Text style={styles.shareNowBannerText}>
                        {t('share_location_now', 'Enviar Minha Localização Agora')}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>
          }
          ListEmptyComponent={
            fetchError ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="cloud-offline-outline" size={44} color="#F59E0B" />
                <Text style={styles.emptyTitle}>{fetchError}</Text>
                <TouchableOpacity style={styles.stunningButton} activeOpacity={0.85} onPress={fetchContacts}>
                  <Text style={styles.stunningButtonText}>{t('retry', 'Tentar Novamente')}</Text>
                </TouchableOpacity>
              </View>
            ) : (
            <View style={styles.emptyContainer}>
              <Ionicons name="people-outline" size={48} color="#94A3B8" />
              <Text style={styles.emptyTitle}>{t('no_contacts', 'Nenhum contato adicionado')}</Text>
              <TouchableOpacity style={styles.stunningButton} activeOpacity={0.85} onPress={() => setIsModalOpen(true)}>
                <Text style={styles.stunningButtonText}>{t('add_contact_btn', 'Adicionar Contato Seguro')}</Text>
              </TouchableOpacity>
            </View>
            )
          }
          renderItem={({ item }) => (
            <View style={styles.contactCard}>
              <View style={styles.contactTopRow}>
                <View style={styles.avatarCircle}>
                  <Ionicons name="person" size={20} color="#0F172A" />
                </View>
                <View style={styles.contactInfo}>
                  <Text style={styles.contactName} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.contactPhone}>{item.phone}</Text>
                  {item.relationship && (
                    <View style={styles.tag}>
                      <Text style={styles.contactRelation}>{item.relationship}</Text>
                    </View>
                  )}
                </View>
                <TouchableOpacity
                  onPress={() => handleDeleteContact(item.id)}
                  style={styles.deleteButton}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="trash-outline" size={20} color="#EF4444" />
                </TouchableOpacity>
              </View>

              <View style={styles.quickActionsRow}>
                <TouchableOpacity
                  style={styles.waActionBtn}
                  onPress={() => handleShareWithContact(item, 'whatsapp')}
                  disabled={sharingLocation}
                  activeOpacity={0.8}
                >
                  <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
                  <Text style={styles.waActionText}>WhatsApp GPS</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.smsActionBtn}
                  onPress={() => handleShareWithContact(item, 'sms')}
                  disabled={sharingLocation}
                  activeOpacity={0.8}
                >
                  <Ionicons name="chatbubble-ellipses" size={15} color="#0F172A" />
                  <Text style={styles.smsActionText}>SMS</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.callActionBtn}
                  onPress={() => Linking.openURL(`tel:${item.phone}`).catch(() => {})}
                  activeOpacity={0.8}
                >
                  <Ionicons name="call" size={15} color="#0F172A" />
                  <Text style={styles.smsActionText}>{t('call', 'Ligar')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      )}

      <Modal
        visible={isModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => { if (!isSaving) { resetForm(); setIsModalOpen(false); } }}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable style={styles.backdrop} onPress={Keyboard.dismiss} />
          <View style={styles.modalContent}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: dynamicBottomPadding + 10 }}
            >
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{t('new_emergency_contact', 'Novo Contato')}</Text>
                <TouchableOpacity
                  onPress={() => { resetForm(); setIsModalOpen(false); }}
                  disabled={isSaving}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={24} color="#64748B" />
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>{t('full_name', 'Nome Completo')}</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: Bacar Camará"
                placeholderTextColor="#94A3B8"
                value={name}
                onChangeText={setName}
                editable={!isSaving}
              />

              <Text style={styles.inputLabel}>{t('phone_whatsapp', 'Telefone / WhatsApp (Guiné-Bissau)')}</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: 955123456"
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
                editable={!isSaving}
              />

              <Text style={styles.inputLabel}>{t('relationship_optional', 'Parentesco (Opcional)')}</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex: Irmão, Mãe"
                placeholderTextColor="#94A3B8"
                value={relationship}
                onChangeText={setRelationship}
                editable={!isSaving}
              />

              <TouchableOpacity
                style={[styles.stunningButton, isSaving && styles.stunningButtonDisabled, { marginTop: 20 }]}
                onPress={handleAddContact}
                disabled={isSaving}
                activeOpacity={0.85}
              >
                {isSaving ? <ActivityIndicator color="#0F172A" /> : <Text style={styles.stunningButtonText}>{t('save_contact', 'Salvar Contato')}</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B1222' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    backgroundColor: '#0B1222',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.10)'
  },
  iconButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#F8FAFC' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContent: { paddingHorizontal: 20 },
  bannerContainer: { alignItems: 'center', marginVertical: 20 },
  iconBadge: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#D1FAE5', justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '800', color: '#F8FAFC' },
  subtitle: { fontSize: 14, color: '#64748B', textAlign: 'center', marginTop: 6, lineHeight: 20, paddingHorizontal: 10 },
  shareNowBannerBtn: {
    marginTop: 16,
    backgroundColor: '#059669',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 20,
    borderRadius: 14,
    width: '100%',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  shareNowBannerText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14.5 },
  emptyContainer: { alignItems: 'center', marginTop: 40 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#CBD5E1', marginTop: 12, marginBottom: 20 },
  stunningButton: { backgroundColor: '#EAB308', paddingVertical: 16, paddingHorizontal: 24, borderRadius: 16, alignItems: 'center', shadowColor: '#EAB308', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 5 },
  stunningButtonText: { color: '#F8FAFC', fontWeight: '800', fontSize: 16 },
  stunningButtonDisabled: { opacity: 0.6, shadowOpacity: 0 },
  contactCard: { backgroundColor: 'rgba(255, 255, 255, 0.08)', borderRadius: 18, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.14)', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  contactTopRow: { flexDirection: 'row', alignItems: 'center' },
  avatarCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FEF9C3', justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  contactInfo: { flex: 1 },
  contactName: { fontSize: 16, fontWeight: '800', color: '#F8FAFC' },
  contactPhone: { fontSize: 14, color: '#94A3B8', marginTop: 2 },
  tag: { alignSelf: 'flex-start', backgroundColor: '#0B1222', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, marginTop: 6 },
  contactRelation: { fontSize: 11, color: '#94A3B8', fontWeight: '700' },
  deleteButton: { padding: 8, backgroundColor: '#FEF2F2', borderRadius: 10 },
  quickActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  waActionBtn: {
    flex: 1.5,
    backgroundColor: '#16A34A',
    borderRadius: 11,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  waActionText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 },
  smsActionBtn: {
    flex: 1,
    backgroundColor: '#0B1222',
    borderRadius: 11,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  callActionBtn: {
    flex: 1,
    backgroundColor: '#FEF9C3',
    borderRadius: 11,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  smsActionText: { color: '#F8FAFC', fontWeight: '800', fontSize: 12.5 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.6)', justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill },
  modalContent: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 24,
    maxHeight: '90%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 10,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalTitle: { fontSize: 20, fontWeight: '800', color: '#F8FAFC' },
  inputLabel: { fontSize: 13, fontWeight: '700', color: '#94A3B8', marginBottom: 8, marginTop: 12 },
  input: { backgroundColor: '#0B1222', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.14)', borderRadius: 14, height: 52, paddingHorizontal: 16, fontSize: 15, color: '#F8FAFC' },
});