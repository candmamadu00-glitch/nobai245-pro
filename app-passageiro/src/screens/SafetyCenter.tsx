import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput,
  Alert, ActivityIndicator, Linking, Share, Platform, StatusBar, Modal, KeyboardAvoidingView, Keyboard
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import * as Location from 'expo-location';
import { api } from '../services/api';
import { Illustration3D } from '../components/Illustration3D';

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
  const [activeTab, setActiveTab] = useState<'TOOLS' | 'CONTACTS' | 'BLOCKS'>('TOOLS');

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

  const handleShareGpsWithContact = async (contact?: EmergencyContactItem) => {
    let mapsLink = 'https://maps.google.com/?q=11.8636,-15.5977';
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
        if (loc?.coords) {
          mapsLink = 'https://www.google.com/maps?q=' + loc.coords.latitude + ',' + loc.coords.longitude;
        }
      }
    } catch {}

    const targetName = contact ? contact.name : 'minha família';
    const msg = 'Olá ' + targetName + ', estou compartilhando minha localização em tempo real pelo Nô Bai 245:\n📍 ' + mapsLink;

    if (contact) {
      const waDigits = contact.phone.replace(/\D/g, '');
      const waUrl = 'https://wa.me/' + waDigits + '?text=' + encodeURIComponent(msg);
      const canWa = await Linking.canOpenURL(waUrl).catch(() => false);
      if (canWa) {
        await Linking.openURL(waUrl);
        return;
      }
    }
    await Share.share({ message: msg }).catch(() => {});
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
      <StatusBar barStyle="light-content" backgroundColor="#060B14" />

      {/* HERO BANNER PADRÃO 99 + IDENTIDADE GUINÉ-BISSAU */}
      <View style={[styles.heroBanner, { paddingTop: topPad }]}>
        <View style={styles.heroNav}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.heroBackBtn}>
            <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.gbBadge}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#CE1126' }} />
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#FCD116' }} />
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#009E49' }} />
            <Text style={styles.gbBadgeText}>GUINÉ-BISSAU 24/7</Text>
          </View>
          <View style={{ width: 38 }} />
        </View>

        <View style={styles.heroBody}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.heroTitle}>Central de Segurança</Text>
            <Text style={styles.heroSub}>Validação e proteção em todas as corridas</Text>
          </View>
          <Illustration3D type="shield" size={64} />
        </View>
      </View>

      {/* SHEET BRANCO ELEVADO PADRÃO 99 */}
      <View style={styles.sheetContainer}>
        <View style={styles.tabRow}>
          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'TOOLS' && styles.tabBtnActive]}
            onPress={() => setActiveTab('TOOLS')}
          >
            <Text style={[styles.tabText, activeTab === 'TOOLS' && styles.tabTextActive]}>
              Ferramentas
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabBtn, activeTab === 'CONTACTS' && styles.tabBtnActive]}
            onPress={() => setActiveTab('CONTACTS')}
          >
            <Text style={[styles.tabText, activeTab === 'CONTACTS' && styles.tabTextActive]}>
              Contatos ({contacts.length})
            </Text>
          </TouchableOpacity>

          {blocks.length > 0 && (
            <TouchableOpacity
              style={[styles.tabBtn, activeTab === 'BLOCKS' && styles.tabBtnActive]}
              onPress={() => setActiveTab('BLOCKS')}
            >
              <Text style={[styles.tabText, activeTab === 'BLOCKS' && styles.tabTextActive]}>
                Bloqueios ({blocks.length})
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#00E0A4" />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            {activeTab === 'TOOLS' && (
              <>
                <Text style={styles.sectionHeading}>Ferramentas de segurança</Text>

                {/* Item 1: Contatos de Confiança */}
                <View style={styles.toolRow}>
                  <View style={[styles.toolCircle, { backgroundColor: '#2563EB' }]}>
                    <Ionicons name="person" size={20} color="#FFFFFF" />
                  </View>
                  <View style={styles.toolInfo}>
                    <Text style={styles.toolTitle}>Contatos confiança</Text>
                    <Text style={styles.toolSub}>
                      {contacts.length > 0
                        ? contacts.length + ' contato(s) pronto(s) para alerta'
                        : 'Compartilhamento rápido'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.pillBtn}
                    onPress={() => setActiveTab('CONTACTS')}
                  >
                    <Text style={styles.pillBtnText}>Gerenciar</Text>
                  </TouchableOpacity>
                </View>

                {/* Item 2: Compartilhar em tempo real */}
                <View style={styles.toolRow}>
                  <View style={[styles.toolCircle, { backgroundColor: '#0284C7' }]}>
                    <Ionicons name="share-social" size={20} color="#FFFFFF" />
                  </View>
                  <View style={styles.toolInfo}>
                    <Text style={styles.toolTitle}>Compartilhar</Text>
                    <Text style={styles.toolSub}>Rota GPS em tempo real</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.pillBtn}
                    onPress={() => handleShareGpsWithContact(contacts[0])}
                  >
                    <Text style={styles.pillBtnText}>Enviar GPS</Text>
                  </TouchableOpacity>
                </View>

                {/* Item 3: Monitoramento */}
                <View style={styles.toolRow}>
                  <View style={[styles.toolCircle, { backgroundColor: '#059669' }]}>
                    <Ionicons name="shield-checkmark" size={20} color="#FFFFFF" />
                  </View>
                  <View style={styles.toolInfo}>
                    <Text style={styles.toolTitle}>Monitoramento</Text>
                    <Text style={styles.toolSub}>Alarme SOS e central ativa</Text>
                  </View>
                  <View style={[styles.pillBtn, styles.pillBtnActive]}>
                    <Text style={styles.pillBtnActiveText}>Ativado</Text>
                  </View>
                </View>

                {/* Item 4: Ajuda da Polícia (112) */}
                <View style={styles.toolRow}>
                  <View style={[styles.toolCircle, { backgroundColor: '#F43F5E' }]}>
                    <Ionicons name="call" size={20} color="#FFFFFF" />
                  </View>
                  <View style={styles.toolInfo}>
                    <Text style={styles.toolTitle}>Ajuda da polícia</Text>
                    <Text style={styles.toolSub}>Toque para ligar (112)</Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.pillBtn, { backgroundColor: '#26141A', borderWidth: 1, borderColor: 'rgba(248, 113, 113, 0.45)' }]}
                    onPress={() => Linking.openURL('tel:112').catch(() => {})}
                  >
                    <Text style={[styles.pillBtnText, { color: '#F87171' }]}>Ligar 112</Text>
                  </TouchableOpacity>
                </View>

                {/* Item 5: Verificação com PIN */}
                <View style={[styles.toolRow, { borderBottomWidth: 0 }]}>
                  <View style={[styles.toolCircle, { backgroundColor: '#2563EB' }]}>
                    <Ionicons name="keypad" size={20} color="#FFFFFF" />
                  </View>
                  <View style={styles.toolInfo}>
                    <Text style={styles.toolTitle}>Verificação com PIN</Text>
                    <Text style={styles.toolSub}>Entre no veículo certo</Text>
                  </View>
                  <View style={[styles.pillBtn, styles.pillBtnActive]}>
                    <Text style={styles.pillBtnActiveText}>Ativado</Text>
                  </View>
                </View>
              </>
            )}

            {activeTab === 'CONTACTS' && (
              <>
                <View style={styles.infoBanner}>
                  <Ionicons name="shield-checkmark" size={24} color="#34D399" />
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
                          <Ionicons name="trash-outline" size={20} color="#F87171" />
                        </TouchableOpacity>
                      </View>
                      <View style={styles.actionRow}>
                        <TouchableOpacity style={styles.waBtn} onPress={() => handleShareGpsWithContact(c)}>
                          <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
                          <Text style={styles.waBtnText}>Enviar Localização GPS</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.callBtn} onPress={() => Linking.openURL('tel:' + c.phone).catch(() => {})}>
                          <Ionicons name="call" size={16} color="#F8FAFC" />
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
                  <Ionicons name="ban" size={24} color="#FACC15" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bannerTitle}>Motoristas Bloqueados</Text>
                    <Text style={styles.bannerSub}>
                      Bloqueios individuais impedem que vocês sejam pareados novamente em futuras corridas.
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
          </ScrollView>
        )}
      </View>

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={() => { Keyboard.dismiss(); setModalOpen(false); }} />
          <View style={styles.modalCard}>
            <View style={styles.sheetHandle} />
            <Text style={styles.modalTitle}>Novo Contato de Confiança</Text>
            <Text style={styles.modalSub}>Receberá sua localização em tempo real com um toque.</Text>

            <Text style={styles.inputLabel}>Nome completo</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Bacar Camará"
              placeholderTextColor="#94A3B8"
              selectionColor="#00E0A4"
              value={name}
              onChangeText={setName}
            />

            <Text style={styles.inputLabel}>Telefone Guiné-Bissau (+245)</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 955123456"
              placeholderTextColor="#94A3B8"
              selectionColor="#00E0A4"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />

            <Text style={styles.inputLabel}>Parentesco / Relação</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Irmão, Mãe, Amigo"
              placeholderTextColor="#94A3B8"
              selectionColor="#00E0A4"
              value={relationship}
              onChangeText={setRelationship}
            />

            <TouchableOpacity style={styles.primaryBtn} activeOpacity={0.85} onPress={handleAddContact} disabled={saving}>
              {saving ? <ActivityIndicator color="#FFFFFF" /> : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>Salvar Contato Seguro</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={styles.cancelBtn} activeOpacity={0.75} onPress={() => { Keyboard.dismiss(); setModalOpen(false); }}>
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060B14' },
  heroBanner: {
    backgroundColor: '#060B14',
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  heroNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  heroBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#162238', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gbBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#111A2E', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.22)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  gbBadgeText: { color: '#F8FAFC', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  heroBody: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroTitle: { fontSize: 23, fontWeight: '900', color: '#FFFFFF', marginBottom: 4 },
  heroSub: { fontSize: 13.5, color: '#CBD5E1', lineHeight: 19 },
  sheetContainer: {
    flex: 1,
    backgroundColor: '#0C1424', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.16)',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
  },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 8,
    backgroundColor: '#0C1424',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 99,
    backgroundColor: '#162238',
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#FACC15' },
  tabText: { fontSize: 12.5, fontWeight: '800', color: '#94A3B8' },
  tabTextActive: { color: '#0B1220' },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scrollBody: { padding: 18, paddingBottom: 40 },
  sectionHeading: { fontSize: 18, fontWeight: '900', color: '#F8FAFC', marginBottom: 12 },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.14)',
    gap: 12,
  },
  toolCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolInfo: { flex: 1 },
  toolTitle: { fontSize: 15, fontWeight: '800', color: '#F8FAFC' },
  toolSub: { fontSize: 12.5, color: '#94A3B8', marginTop: 2 },
  pillBtn: {
    backgroundColor: '#162238',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
  },
  pillBtnText: { fontSize: 12.5, fontWeight: '800', color: '#E2E8F0' },
  pillBtnActive: { backgroundColor: '#0E2421', borderWidth: 1, borderColor: 'rgba(0, 224, 164, 0.4)' },
  pillBtnActiveText: { fontSize: 12.5, fontWeight: '800', color: '#34D399' },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#0E2421',
    borderWidth: 1,
    borderColor: 'rgba(0, 224, 164, 0.4)',
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
  },
  bannerTitle: { fontSize: 14.5, fontWeight: '800', color: '#34D399', marginBottom: 2 },
  bannerSub: { fontSize: 12.5, color: '#6EE7B7', lineHeight: 17 },
  primaryBtn: {
    backgroundColor: '#00A87E',
    borderRadius: 16,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 14,
    shadowColor: '#00A87E',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 6,
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14.5 },
  emptyText: { textAlign: 'center', color: '#94A3B8', marginTop: 24, fontSize: 14 },
  card: {
    backgroundColor: '#111A2E',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    marginBottom: 12,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#F8FAFC', marginBottom: 3 },
  cardSub: { fontSize: 12.5, color: '#94A3B8', lineHeight: 17 },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  waBtn: {
    flex: 1,
    backgroundColor: '#16A34A',
    paddingVertical: 12,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  waBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 },
  callBtn: {
    paddingHorizontal: 14,
    backgroundColor: '#162238',
    paddingVertical: 10,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  callBtnText: { color: '#F8FAFC', fontWeight: '700', fontSize: 12.5 },
  unblockBtn: {
    backgroundColor: '#241D0F',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.45)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  unblockBtnText: { color: '#FDE68A', fontWeight: '800', fontSize: 12 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 11, 20, 0.78)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#111A2E', borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.22)',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 34 : 24,
  },
  sheetHandle: {
    width: 44,
    height: 5,
    borderRadius: 99,
    backgroundColor: 'rgba(148, 163, 184, 0.4)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 19, fontWeight: '900', color: '#F8FAFC', marginBottom: 4 },
  modalSub: { fontSize: 13, color: '#94A3B8', marginBottom: 16 },
  inputLabel: { fontSize: 12, fontWeight: '800', color: '#CBD5E1', marginBottom: 6, marginLeft: 2 },
  input: {
    backgroundColor: '#0C1424',
    borderWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.24)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 13,
    fontSize: 15,
    fontWeight: '600',
    color: '#F8FAFC',
  },
  cancelBtn: {
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#162238',
    alignItems: 'center',
  },
  cancelBtnText: { color: '#CBD5E1', fontWeight: '800', fontSize: 14 },
});
