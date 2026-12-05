import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput,
  Alert, ActivityIndicator, Linking, Share, Platform, StatusBar, Modal
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as Location from 'expo-location';
import { api } from '../services/api';

interface EmergencyContactItem {
  id: string;
  name: string;
  phone: string;
  relationship?: string;
}

interface BlockedItem {
  id: string;
  blockedId: string;
  reason?: string;
  updatedAt: string;
  target?: {
    id: string;
    fullName?: string;
    vehiclePlate?: string;
    vehicleBrand?: string;
  } | null;
}

export function SafetyCenter() {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<'CONTACTS' | 'BLOCKS' | 'TOOLS'>('CONTACTS');

  const [contacts, setContacts] = useState<EmergencyContactItem[]>([]);
  const [blocks, setBlocks] = useState<BlockedItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, bRes] = await Promise.all([
        api.get('/passengers/emergency-contacts').catch(() => ({ data: { contacts: [] } })),
        api.get('/passengers/blocked-drivers').catch(() => ({ data: { blocks: [] } })),
      ]);
      const cList = Array.isArray(cRes.data) ? cRes.data : cRes.data?.contacts || [];
      const bList = Array.isArray(bRes.data?.blocks) ? bRes.data.blocks : [];
      setContacts(cList);
      setBlocks(bList);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddContact = async () => {
    const cleanName = name.trim();
    const digits = phone.replace(/\D/g, '');
    const localDigits = digits.startsWith('245') ? digits.slice(3) : digits;
    if (cleanName.length < 2 || localDigits.length !== 9 || !localDigits.startsWith('9')) {
      Alert.alert('Dados inválidos', 'Informe um nome e número válido da Guiné-Bissau (ex: 955123456).');
      return;
    }

    setSaving(true);
    try {
      await api.post('/passengers/emergency-contacts', {
        name: cleanName,
        phone: '+245' + localDigits,
        relationship: relationship.trim() || 'Familiar / Confiança',
      });
      setName('');
      setPhone('');
      setRelationship('');
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      Alert.alert('Erro', err?.response?.data?.error || 'Não foi possível salvar o contato.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteContact = (id: string) => {
    Alert.alert('Remover Contato', 'Deseja remover este contato de confiança?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          await api.delete('/passengers/emergency-contacts/' + id).catch(() => {});
          setContacts((prev) => prev.filter((c) => c.id !== id));
        },
      },
    ]);
  };

  const handleShareGpsWithContact = async (contact: EmergencyContactItem) => {
    let mapsLink = 'https://maps.google.com';
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
        if (loc?.coords) {
          mapsLink = 'https://www.google.com/maps?q=' + loc.coords.latitude + ',' + loc.coords.longitude;
        }
      }
    } catch {}

    const msg = 'Olá ' + contact.name + ', estou compartilhando minha localização em tempo real pelo Nô Bai 245:\n📍 ' + mapsLink;
    const waDigits = contact.phone.replace(/\D/g, '');
    const waUrl = 'https://wa.me/' + waDigits + '?text=' + encodeURIComponent(msg);
    const canWa = await Linking.canOpenURL(waUrl).catch(() => false);
    if (canWa) {
      await Linking.openURL(waUrl);
    } else {
      await Share.share({ message: msg });
    }
  };

  const handleUnblock = (blockedId: string) => {
    Alert.alert('Desbloquear Pareamento', 'Deseja voltar a permitir corridas com este usuário?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desbloquear',
        onPress: async () => {
          await api.delete('/passengers/blocked-drivers/' + blockedId).catch(() => {});
          setBlocks((prev) => prev.filter((b) => b.blockedId !== blockedId));
        },
      },
    ]);
  };

  const topPad = Math.max((insets?.top || 0) + 8, Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 8 : 16);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#F8FAFC" />
      <View style={[styles.header, { paddingTop: topPad }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color="#0F172A" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Central de Segurança</Text>
        <View style={{ width: 32 }} />
      </View>

      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'CONTACTS' && styles.tabBtnActive]}
          onPress={() => setActiveTab('CONTACTS')}
        >
          <Text style={[styles.tabText, activeTab === 'CONTACTS' && styles.tabTextActive]}>
            Contatos ({contacts.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'BLOCKS' && styles.tabBtnActive]}
          onPress={() => setActiveTab('BLOCKS')}
        >
          <Text style={[styles.tabText, activeTab === 'BLOCKS' && styles.tabTextActive]}>
            Bloqueios ({blocks.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'TOOLS' && styles.tabBtnActive]}
          onPress={() => setActiveTab('TOOLS')}
        >
          <Text style={[styles.tabText, activeTab === 'TOOLS' && styles.tabTextActive]}>
            Proteções
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#059669" />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
          {activeTab === 'CONTACTS' && (
            <>
              <View style={styles.infoBanner}>
                <Ionicons name="shield-checkmark" size={24} color="#059669" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.bannerTitle}>Rede de Contatos de Confiança</Text>
                  <Text style={styles.bannerSub}>
                    Compartilhe sua localização GPS em tempo real via WhatsApp ou acione ajuda com um toque.
                  </Text>
                </View>
              </View>

              <TouchableOpacity style={styles.primaryBtn} onPress={() => setModalOpen(true)}>
                <Ionicons name="person-add" size={18} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Adicionar Contato de Emergência</Text>
              </TouchableOpacity>

              {contacts.length === 0 ? (
                <Text style={styles.emptyText}>Nenhum contato de emergência cadastrado.</Text>
              ) : (
                contacts.map((c) => (
                  <View key={c.id} style={styles.card}>
                    <View style={styles.cardRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{c.name}</Text>
                        <Text style={styles.cardSub}>{c.phone} {c.relationship ? '• ' + c.relationship : ''}</Text>
                      </View>
                      <TouchableOpacity onPress={() => handleDeleteContact(c.id)} style={{ padding: 6 }}>
                        <Ionicons name="trash-outline" size={20} color="#EF4444" />
                      </TouchableOpacity>
                    </View>
                    <View style={styles.actionRow}>
                      <TouchableOpacity style={styles.waBtn} onPress={() => handleShareGpsWithContact(c)}>
                        <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
                        <Text style={styles.waBtnText}>Enviar Localização GPS</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.callBtn} onPress={() => Linking.openURL('tel:' + c.phone).catch(() => {})}>
                        <Ionicons name="call" size={16} color="#0F172A" />
                        <Text style={styles.callBtnText}>Ligar</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </>
          )}

          {activeTab === 'BLOCKS' && (
            <>
              <View style={styles.infoBanner}>
                <Ionicons name="ban" size={24} color="#D97706" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.bannerTitle}>Motoristas Bloqueados</Text>
                  <Text style={styles.bannerSub}>
                    Bloqueios individuais impedem que vocês sejam pareados novamente em futuras corridas, sem suspender a conta na plataforma.
                  </Text>
                </View>
              </View>

              {blocks.length === 0 ? (
                <Text style={styles.emptyText}>Você não bloqueou nenhum motorista.</Text>
              ) : (
                blocks.map((b) => (
                  <View key={b.id} style={styles.card}>
                    <View style={styles.cardRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{b.target?.fullName || 'Usuário Nô Bai 245'}</Text>
                        {b.target?.vehiclePlate && (
                          <Text style={styles.cardSub}>
                            {b.target.vehicleBrand || 'Veículo'} • Placa {b.target.vehiclePlate}
                          </Text>
                        )}
                        <Text style={styles.cardSub}>{b.reason || 'Bloqueado após corrida'}</Text>
                      </View>
                      <TouchableOpacity style={styles.unblockBtn} onPress={() => handleUnblock(b.blockedId)}>
                        <Text style={styles.unblockBtnText}>Desbloquear</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </>
          )}

          {activeTab === 'TOOLS' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>🔐 Código PIN Duplo (Embarque e Desembarque)</Text>
                <Text style={styles.cardSub}>
                  Garante que você entre no veículo correto e que a viagem só seja encerrada no destino combinado.
                </Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>🛰️ RideCheck Proativo com Escalada de 45s</Text>
                <Text style={styles.cardSub}>
                  Detecta desvios significativos de rota ou paradas prolongadas e pergunta se está tudo bem. Sem resposta em 45s, a Central SOS é acionada com GPS ao vivo.
                </Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>📞 Chamadas Internas com Número Oculto</Text>
                <Text style={styles.cardSub}>
                  Todas as ligações feitas pelo app protegem o seu número pessoal de telefone.
                </Text>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: '#DC2626', marginTop: 8 }]}
                onPress={() => Linking.openURL('tel:112').catch(() => {})}
              >
                <Ionicons name="call" size={18} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Emergência Polícia Nacional (112)</Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      )}

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Novo Contato de Confiança</Text>
            <TextInput
              style={styles.input}
              placeholder="Nome completo"
              value={name}
              onChangeText={setName}
            />
            <TextInput
              style={styles.input}
              placeholder="Telefone Guiné-Bissau (ex: 955123456)"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />
            <TextInput
              style={styles.input}
              placeholder="Parentesco (ex: Irmão, Mãe, Amigo)"
              value={relationship}
              onChangeText={setRelationship}
            />
            <TouchableOpacity style={styles.primaryBtn} onPress={handleAddContact} disabled={saving}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Salvar Contato</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={{ paddingVertical: 12, alignItems: 'center' }} onPress={() => setModalOpen(false)}>
              <Text style={{ color: '#64748B', fontWeight: '700' }}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#0F172A' },
  tabRow: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#0F172A' },
  tabText: { fontSize: 12.5, fontWeight: '800', color: '#475569' },
  tabTextActive: { color: '#FFFFFF' },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scrollBody: { padding: 16, paddingBottom: 40 },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  bannerTitle: { fontSize: 14.5, fontWeight: '800', color: '#065F46', marginBottom: 2 },
  bannerSub: { fontSize: 12.5, color: '#047857', lineHeight: 17 },
  primaryBtn: {
    backgroundColor: '#059669',
    borderRadius: 12,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 16,
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14.5 },
  emptyText: { textAlign: 'center', color: '#64748B', marginTop: 24, fontSize: 14 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 12,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginBottom: 3 },
  cardSub: { fontSize: 12.5, color: '#64748B', lineHeight: 17 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  waBtn: {
    flex: 1,
    backgroundColor: '#16A34A',
    paddingVertical: 10,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  waBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 },
  callBtn: {
    paddingHorizontal: 14,
    backgroundColor: '#F1F5F9',
    paddingVertical: 10,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  callBtnText: { color: '#0F172A', fontWeight: '700', fontSize: 12.5 },
  unblockBtn: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  unblockBtnText: { color: '#92400E', fontWeight: '800', fontSize: 12 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: '900', color: '#0F172A', marginBottom: 14 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    color: '#0F172A',
  },
});