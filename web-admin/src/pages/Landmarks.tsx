import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  MapPin,
  Crosshair,
  Globe,
  Sparkles,
  Search,
  Edit3,
  Trash2,
  Check,
  X,
  ExternalLink,
  Compass,
  Building2,
  Tag,
  FileText,
} from 'lucide-react';
import api from '../services/api';
import './Landmarks.css';

interface Landmark {
  id: string;
  name: string;
  popularName?: string | null;
  neighborhood: string;
  referenceNotes?: string | null;
  plusCode?: string;
  latitude: number;
  longitude: number;
  isActive: boolean;
  createdAt?: string;
}

interface RideSuggestion {
  id: string;
  suggestedName: string;
  neighborhoodName: string;
  referenceNotes: string;
  latitude: number;
  longitude: number;
  plusCode: string;
  usageCount: number;
}

const OLC_ALPHABET = '23456789CFGHJMPQRVWX';
const PAIR_RESOLUTIONS = [20.0, 1.0, 0.05, 0.0025, 0.000125];

function computeShortPlusCode(latStr: string, lngStr: string): string | null {
  const lat = parseFloat(latStr);
  const lng = parseFloat(lngStr);
  if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  let adjustedLat = Math.min(89.99999, Math.max(-90, lat)) + 90;
  let adjustedLng = ((lng + 180) % 360 + 360) % 360;
  let code = '';
  for (let i = 0; i < 5; i++) {
    const res = PAIR_RESOLUTIONS[i];
    const latDigit = Math.floor(adjustedLat / res);
    const lngDigit = Math.floor(adjustedLng / res);
    adjustedLat -= latDigit * res;
    adjustedLng -= lngDigit * res;
    code += OLC_ALPHABET[latDigit] + OLC_ALPHABET[lngDigit];
    if (i === 3) code += '+';
  }
  return code.slice(4);
}

export default function Landmarks() {
  // Lista de Pontos e Busca
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [syncStatusText, setSyncStatusText] = useState('');
  const isUnmountedRef = useRef(false);
  useEffect(() => {
    isUnmountedRef.current = false;
    return () => { isUnmountedRef.current = true; };
  }, []);
  const [loadingList, setLoadingList] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 50;

  // Formulário e Edição
  const [editingId, setEditingId] = useState<string | null>(null);
  const [neighborhoodName, setNeighborhoodName] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [popularName, setPopularName] = useState('');
  const [referenceNotes, setReferenceNotes] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');

  // Estados de Operação
  const [loadingGps, setLoadingGps] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncingOsm, setSyncingOsm] = useState(false);

  // Sugestões inteligentes das corridas
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<RideSuggestion[]>([]);

  const previewPlusCode = useMemo(() => computeShortPlusCode(latitude, longitude), [latitude, longitude]);

  const hasValidCoords = useMemo(() => {
    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);
    return !isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
  }, [latitude, longitude]);

  // Busca lista atualizada da API
  const fetchLandmarks = useCallback(async () => {
    try {
      setLoadingList(true);
      const res = await api.get('/landmarks');
      setLandmarks(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Erro ao carregar lista de pontos:', err);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    fetchLandmarks();
  }, [fetchLandmarks]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm]);

  // Suporte para colar par "lat, lng" diretamente do Google Maps
  const handleLatitudeChange = (raw: string) => {
    if (raw.includes(',')) {
      const parts = raw.split(',').map((p) => p.trim());
      if (parts.length >= 2 && !isNaN(parseFloat(parts[0])) && !isNaN(parseFloat(parts[1]))) {
        setLatitude(parts[0]);
        setLongitude(parts[1]);
        return;
      }
    }
    setLatitude(raw);
  };

  // GPS do Navegador
  const handleGetBrowserLocation = () => {
    if (!navigator.geolocation) {
      alert('Geolocalização não é suportada pelo seu navegador.');
      return;
    }

    setLoadingGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude.toFixed(6));
        setLongitude(position.coords.longitude.toFixed(6));
        setLoadingGps(false);
      },
      (error) => {
        alert('Erro ao obter localização do navegador: ' + error.message);
        setLoadingGps(false);
      },
      { enableHighAccuracy: true }
    );
  };

  // Importar Ruas, Bairros e Pontos de Referência de Bissau (OpenStreetMap)
  const handleSyncBissauOsm = async () => {
    if (
      !window.confirm(
        'Deseja sincronizar ruas, bairros, tabancas e pontos de referência de TODA a Guiné-Bissau (OpenStreetMap + GeoNames + Wikidata)?\n\nOs pontos que você já cadastrou manualmente serão mantidos intactos.'
      )
    ) {
      return;
    }

    try {
      setSyncingOsm(true);
      setSyncStatusText('Iniciando...');
      const startRes = await api.post('/landmarks/import-osm', {}, { timeout: 30000 });
      let job = startRes.data?.job;

      if (!job && (startRes.data?.importedNeighborhoods !== undefined || startRes.data?.success)) {
        const d = startRes.data || {};
        alert(
          `Sincronização concluída com sucesso!\n\n` +
            `• Novos Bairros: ${d.importedNeighborhoods ?? 0}\n` +
            `• Novas Ruas/Avenidas: ${d.importedStreets ?? 0}\n` +
            `• Novos Pontos de Referência: ${d.importedPois ?? 0}\n` +
            `• GeoNames: ${d.importedGeoNames ?? 0} | Wikidata: ${d.importedWikidata ?? 0}\n` +
            `• Já existentes preservados: ${d.skippedExisting ?? 0}`
        );
        fetchLandmarks();
        return;
      }

      const maxWaitMs = 8 * 60 * 1000;
      const pollStartedAt = Date.now();
      while (job?.running && !isUnmountedRef.current && Date.now() - pollStartedAt < maxWaitMs) {
        if (job.stage) setSyncStatusText(job.stage);
        await new Promise((r) => setTimeout(r, 3000));
        if (isUnmountedRef.current) return;
        const stRes = await api.get('/landmarks/import-osm/status', { timeout: 20000 });
        job = stRes.data;
      }

      if (job?.running) {
        alert('A sincronização continua em segundo plano no servidor. Aguarde alguns minutos e atualize a página.');
        return;
      }

      if (job?.error) {
        alert(`Erro ao sincronizar base geográfica:\n${job.error}`);
        return;
      }

      const d = job?.summary || {};
      const failed: string[] = Array.isArray(d.failedBlocks) ? d.failedBlocks : [];
      const partialNote = failed.length > 0
        ? `\n\n⚠️ Regiões com instabilidade no Overpass (tente novamente mais tarde):\n- ${failed.join('\n- ')}`
        : '';

      alert(
        `Sincronização concluída!\n\n` +
          `• Novos Bairros: ${d.importedNeighborhoods ?? 0}\n` +
          `• Novas Ruas/Avenidas: ${d.importedStreets ?? 0}\n` +
          `• Novos Pontos de Referência: ${d.importedPois ?? 0}\n` +
          `• GeoNames: ${d.importedGeoNames ?? 0} | Wikidata: ${d.importedWikidata ?? 0}\n` +
          `• Já existentes preservados: ${d.skippedExisting ?? 0}` +
          partialNote
      );
      fetchLandmarks();
    } catch (err: any) {
      console.error('Erro ao importar OSM:', err);
      const detail = err?.response?.data?.error || err?.message || 'Erro desconhecido';
      alert(`Erro ao sincronizar base geográfica:\n${detail}`);
    } finally {
      setSyncingOsm(false);
      setSyncStatusText('');
    }
  };

  // Carregar Sugestões das Corridas Realizadas
  const handleToggleSuggestions = async () => {
    const nextState = !showSuggestions;
    setShowSuggestions(nextState);
    if (!nextState) return;

    try {
      setLoadingSuggestions(true);
      const res = await api.get('/landmarks/suggestions');
      setSuggestions(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Erro ao buscar sugestões:', err);
      alert('Não foi possível carregar sugestões das corridas.');
    } finally {
      setLoadingSuggestions(false);
    }
  };

  const handleUseSuggestionInForm = (sug: RideSuggestion) => {
    setEditingId(null);
    setNeighborhoodName(sug.neighborhoodName);
    setPlaceName(sug.suggestedName);
    setPopularName('');
    setReferenceNotes(sug.referenceNotes || `Plus Code ${sug.plusCode}`);
    setLatitude(sug.latitude.toString());
    setLongitude(sug.longitude.toString());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleApproveSuggestionDirect = async (sug: RideSuggestion) => {
    try {
      await api.post('/landmarks', {
        neighborhoodName: sug.neighborhoodName,
        name: sug.suggestedName,
        popularName: null,
        referenceNotes: sug.referenceNotes || `Plus Code ${sug.plusCode}`,
        latitude: sug.latitude,
        longitude: sug.longitude,
      });
      setSuggestions((prev) => prev.filter((item) => item.id !== sug.id));
      fetchLandmarks();
    } catch (err) {
      console.error('Erro ao aprovar sugestão:', err);
      alert('Erro ao cadastrar ponto sugerido.');
    }
  };

  // Salvar ou Atualizar Ponto
  const handleSaveLandmark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!neighborhoodName.trim() || !placeName.trim() || !latitude || !longitude) {
      alert('Preencha Bairro, Nome do Ponto, Latitude e Longitude.');
      return;
    }

    setSubmitting(true);
    const payload = {
      neighborhoodName: neighborhoodName.trim(),
      name: placeName.trim(),
      popularName: popularName.trim() || null,
      referenceNotes: referenceNotes.trim() || null,
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
    };

    try {
      if (editingId) {
        await api.put(`/landmarks/${editingId}`, payload);
        alert(`Ponto "${placeName}" atualizado com sucesso!`);
      } else {
        await api.post('/landmarks', payload);
        alert(`Sucesso! "${placeName}" cadastrado em ${neighborhoodName}.`);
      }

      handleResetForm();
      fetchLandmarks();
    } catch (err) {
      console.error('Erro ao salvar no banco:', err);
      alert('Erro ao processar requisição no servidor.');
    } finally {
      setSubmitting(false);
    }
  };

  // Preenche o formulário para editar
  const handleEdit = (landmark: Landmark) => {
    setEditingId(landmark.id);
    setNeighborhoodName(landmark.neighborhood);
    setPlaceName(landmark.name);
    setPopularName(landmark.popularName || '');
    setReferenceNotes(landmark.referenceNotes || '');
    setLatitude(landmark.latitude.toString());
    setLongitude(landmark.longitude.toString());

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Eliminar Ponto
  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`Tem certeza que deseja apagar o ponto "${name}"?`)) return;

    try {
      await api.delete(`/landmarks/${id}`);
      alert(`Ponto "${name}" removido!`);
      fetchLandmarks();
    } catch (err) {
      console.error('Erro ao remover ponto:', err);
      alert('Erro ao eliminar ponto de referência.');
    }
  };

  // Cancelar Edição / Limpar
  const handleResetForm = () => {
    setEditingId(null);
    setNeighborhoodName('');
    setPlaceName('');
    setPopularName('');
    setReferenceNotes('');
    setLatitude('');
    setLongitude('');
  };

  // Filtro em Tempo Real
  const filteredLandmarks = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    if (!term) return landmarks;
    return landmarks.filter((item) => {
      return (
        item.name.toLowerCase().includes(term) ||
        item.neighborhood.toLowerCase().includes(term) ||
        (item.popularName && item.popularName.toLowerCase().includes(term)) ||
        (item.plusCode && item.plusCode.toLowerCase().includes(term)) ||
        (item.referenceNotes && item.referenceNotes.toLowerCase().includes(term))
      );
    });
  }, [landmarks, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredLandmarks.length / PAGE_SIZE));
  const paginatedLandmarks = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredLandmarks.slice(start, start + PAGE_SIZE);
  }, [filteredLandmarks, currentPage]);

  return (
    <div className="landmarks-container">
      {/* CARD DO FORMULÁRIO PRINCIPAL */}
      <div className="landmarks-card">
        <div className="card-header">
          <div className="card-header-title-row">
            <div className="card-header-icon">
              <MapPin size={22} />
            </div>
            <div>
              <h2>
                {editingId ? 'Editar Ponto de Referência' : 'Cadastrar Ponto e Bairro'}
                <span className="gw-badge">GW</span>
              </h2>
              <p className="subtitle">
                Mapeamento Oficial de Operações Nô Bai 245 • Endereçamento preciso por bairro, rua e Plus Code
              </p>
            </div>
          </div>

          {editingId && (
            <span className="editing-pill">
              <Edit3 size={13} /> Modo Edição Ativo
            </span>
          )}
        </div>

        <form onSubmit={handleSaveLandmark} className="landmarks-form">
          {/* BLOCO DE COORDENADAS GPS */}
          <div className="gps-box">
            <div className="gps-box-top">
              <div className="gps-box-label">
                <Compass size={16} className="gps-accent-icon" />
                <div>
                  <strong>Coordenadas Geográficas (GPS)</strong>
                  <span>Capture sua posição atual ou cole Latitude, Longitude do Google Maps</span>
                </div>
              </div>

              <button
                type="button"
                className="btn-gps"
                onClick={handleGetBrowserLocation}
                disabled={loadingGps}
              >
                <Crosshair size={16} />
                {loadingGps ? 'Obtendo GPS...' : 'Capturar Posição GPS'}
              </button>
            </div>

            <div className="coords-inputs">
              <div className="form-group">
                <label>Latitude *</label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Ex: 11.8561"
                  value={latitude}
                  onChange={(e) => handleLatitudeChange(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label>Longitude *</label>
                <input
                  type="number"
                  step="any"
                  placeholder="Ex: -15.5833"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  required
                />
              </div>
            </div>

            {(previewPlusCode || hasValidCoords) && (
              <div className="gps-preview-bar">
                {previewPlusCode && (
                  <div className="pluscode-pill">
                    <span>Plus Code Exato (Bissau):</span>
                    <code>{previewPlusCode}</code>
                  </div>
                )}
                {hasValidCoords && (
                  <a
                    href={`https://www.google.com/maps?q=${parseFloat(latitude)},${parseFloat(longitude)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="map-verify-link"
                  >
                    <ExternalLink size={13} /> Conferir no Google Maps
                  </a>
                )}
              </div>
            )}
          </div>

          {/* DADOS DO BAIRRO E PONTO */}
          <div className="form-grid">
            <div className="form-group">
              <label>
                <Building2 size={14} /> Bairro *
              </label>
              <input
                type="text"
                placeholder="Ex: Cuntum Madina, Belém, Bandim"
                value={neighborhoodName}
                onChange={(e) => setNeighborhoodName(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>
                <MapPin size={14} /> Nome da Rua ou Ponto *
              </label>
              <input
                type="text"
                placeholder="Ex: Paragem di Cuntum, Bar Cabacera"
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>
                <Tag size={14} /> Nome Popular / Crioulo (Opcional)
              </label>
              <input
                type="text"
                placeholder="Ex: Cabacera"
                value={popularName}
                onChange={(e) => setPopularName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label>
                <FileText size={14} /> Ponto de Referência (Opcional)
              </label>
              <input
                type="text"
                placeholder="Ex: Perto da bomba de água, ao lado da farmácia"
                value={referenceNotes}
                onChange={(e) => setReferenceNotes(e.target.value)}
              />
            </div>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn-submit" disabled={submitting}>
              <MapPin size={17} />
              {submitting ? 'Guardando...' : editingId ? 'Salvar Alterações do Ponto' : 'Cadastrar Ponto Exato'}
            </button>

            {editingId && (
              <button type="button" className="btn-cancel" onClick={handleResetForm}>
                <X size={16} /> Cancelar Edição
              </button>
            )}
          </div>
        </form>
      </div>

      {/* BARRA DE FERRAMENTAS GEOGRÁFICAS DE BISSAU */}
      <div className="landmarks-list-card">
        <div className="geo-toolbar">
          <div className="geo-toolbar-info">
            <div className="geo-toolbar-icon">
              <Globe size={20} />
            </div>
            <div>
              <strong>Base Geográfica Inteligente de Bissau</strong>
              <p>
                Importação automática de ruas e pontos públicos + endereçamento por Plus Code e sugestões das viagens.
              </p>
            </div>
          </div>

          <div className="geo-toolbar-actions">
            <button
              type="button"
              className="btn-osm"
              onClick={handleSyncBissauOsm}
              disabled={syncingOsm}
            >
              <Globe size={16} />
              {syncingOsm ? (syncStatusText || 'Sincronizando...') : 'Importar Toda Guiné-Bissau (OSM + GeoNames)'}
            </button>
            <button
              type="button"
              className={`btn-suggestions ${showSuggestions ? 'active' : ''}`}
              onClick={handleToggleSuggestions}
            >
              <Sparkles size={16} />
              {showSuggestions ? 'Ocultar Sugestões' : 'Sugestões das Corridas'}
            </button>
          </div>
        </div>

        {showSuggestions && (
          <div className="suggestions-panel">
            <div className="suggestions-header">
              <h4>Pontos Recorrentes nas Viagens ({suggestions.length})</h4>
            </div>
            {loadingSuggestions ? (
              <p className="loading-text">Analisando corridas concluídas...</p>
            ) : suggestions.length === 0 ? (
              <p className="empty-text">Nenhum ponto recorrente pendente de cadastro no momento.</p>
            ) : (
              <div className="table-wrapper">
                <table className="landmarks-table">
                  <thead>
                    <tr>
                      <th>Bairro Estimado</th>
                      <th>Local / Referência</th>
                      <th>Plus Code</th>
                      <th>Corridas</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suggestions.map((sug) => (
                      <tr key={sug.id}>
                        <td><strong>{sug.neighborhoodName}</strong></td>
                        <td>
                          {sug.suggestedName}
                          {sug.referenceNotes ? (
                            <div className="sub-note">{sug.referenceNotes}</div>
                          ) : null}
                        </td>
                        <td className="coords-cell">
                          <span className="code-badge">{sug.plusCode}</span>
                        </td>
                        <td>
                          <span className="count-pill">{sug.usageCount}x</span>
                        </td>
                        <td>
                          <div className="action-buttons">
                            <button
                              type="button"
                              className="btn-action edit"
                              onClick={() => handleUseSuggestionInForm(sug)}
                              title="Editar antes de salvar"
                            >
                              <Edit3 size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn-action approve"
                              onClick={() => handleApproveSuggestionDirect(sug)}
                              title="Aprovar e cadastrar direto"
                            >
                              <Check size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* TABELA DE PONTOS CADASTRADOS */}
      <div className="landmarks-list-card">
        <div className="list-header">
          <div className="list-title-group">
            <h3>Mapeamento Existente</h3>
            <span className="total-badge">{filteredLandmarks.length.toLocaleString()} registros</span>
          </div>

          <div className="search-box">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              className="search-input"
              placeholder="Procurar por bairro, rua, ponto ou Plus Code..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {loadingList ? (
          <p className="loading-text">A carregar pontos de referência...</p>
        ) : filteredLandmarks.length === 0 ? (
          <p className="empty-text">Nenhum ponto registrado ou encontrado.</p>
        ) : (
          <>
            <div className="table-wrapper">
              <table className="landmarks-table">
                <thead>
                  <tr>
                    <th>Bairro</th>
                    <th>Nome do Ponto / Rua</th>
                    <th>Nome Popular</th>
                    <th>Referência</th>
                    <th>Plus Code / GPS</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedLandmarks.map((item) => (
                    <tr key={item.id}>
                      <td><strong className="neighborhood-cell">{item.neighborhood}</strong></td>
                      <td>{item.name}</td>
                      <td>{item.popularName || <span className="muted-dash">—</span>}</td>
                      <td className="ref-cell">{item.referenceNotes || <span className="muted-dash">—</span>}</td>
                      <td className="coords-cell">
                        {item.plusCode ? (
                          <div>
                            <span className="code-badge">{item.plusCode}</span>
                          </div>
                        ) : null}
                        <span className="gps-sub">
                          {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                        </span>
                      </td>
                      <td>
                        <div className="action-buttons">
                          <button
                            type="button"
                            className="btn-action edit"
                            onClick={() => handleEdit(item)}
                            title="Editar"
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn-action delete"
                            onClick={() => handleDelete(item.id, item.name)}
                            title="Apagar"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="pagination-bar">
                <span className="pagination-info">
                  Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong>
                </span>
                <div className="pagination-controls">
                  <button
                    type="button"
                    className="btn-page"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  >
                    ← Anterior
                  </button>
                  <button
                    type="button"
                    className="btn-page"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Próxima →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
