import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import Map, { Marker, NavigationControl, Source, Layer } from 'react-map-gl/mapbox';
import type { MapRef } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  Play,
  Pause,
  X,
  RotateCcw,
  Navigation,
  Crosshair,
  Layers,
  Gauge,
  Route,
  Car,
  Compass,
} from 'lucide-react';
import { getRideTelemetry } from '../services/api';
import { TopDownVehicle3D } from './TopDownVehicle3D';

const MAPBOX_TOKEN =
  import.meta.env.VITE_MAPBOX_TOKEN ||
  'pk.eyJ1IjoibWFtYWR1Y2FuZGUiLCJhIjoiY211ZGpkMnVtMDMzdDJ4c2U0NHd3dHBtZiJ9.mT0BfmoFsPTgWFzNnblCZg';

function isValidCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(Math.abs(lat) < 0.05 && Math.abs(lng) < 0.05)
  );
}

function calculateBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeAngleDelta(current: number, target: number): number {
  const currMod = ((current % 360) + 360) % 360;
  const targMod = ((target % 360) + 360) % 360;
  let delta = targMod - currMod;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return current + delta;
}

function densifyPolyline(points: [number, number][], maxStepMeters = 12): [number, number][] {
  if (points.length < 2) return points;
  const dense: [number, number][] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const [lat1, lng1] = points[i];
    const [lat2, lng2] = points[i + 1];
    const dist = haversineMeters(lat1, lng1, lat2, lng2);
    const steps = Math.max(1, Math.min(50, Math.ceil(dist / maxStepMeters)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      dense.push([lat1 + (lat2 - lat1) * t, lng1 + (lng2 - lng1) * t]);
    }
  }
  return dense;
}

interface RideReplayModalProps {
  rideId: string | null;
  onClose: () => void;
}

export const RideReplayModal: React.FC<RideReplayModalProps> = ({ rideId, onClose }) => {
  const mapRef = useRef<MapRef>(null);
  const lastCameraPanRef = useRef<number>(0);

  const [loading, setLoading] = useState(true);
  const [positions, setPositions] = useState<[number, number][]>([]);
  const [rideDetails, setRideDetails] = useState<any>(null);
  const [totalDistanceKm, setTotalDistanceKm] = useState<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [progressFloat, setProgressFloat] = useState(0);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [followVehicle, setFollowVehicle] = useState(true);
  const [is3D, setIs3D] = useState(true);
  const [mapTheme, setMapTheme] = useState<'night' | 'streets' | 'satellite'>('night');

  const headingRef = useRef<number>(0);
  const [smoothHeading, setSmoothHeading] = useState<number>(0);

  useEffect(() => {
    if (!rideId) return;

    const loadTelemetryAndRoute = async () => {
      try {
        setLoading(true);
        const res = await getRideTelemetry(rideId);

        const rawTelemetry: any[] = res?.telemetry || [];
        const rideInfo = res?.ride || null;
        setRideDetails(rideInfo);

        let parsedPositions: [number, number][] = rawTelemetry
          .map((p) => [Number(p.lat), Number(p.lng)] as [number, number])
          .filter(([lat, lng]) => isValidCoord(lat, lng));

        if (parsedPositions.length === 1 && rideInfo) {
          const dLat = Number(rideInfo.destLat ?? rideInfo.dropoffLat ?? 0);
          const dLng = Number(rideInfo.destLng ?? rideInfo.dropoffLng ?? 0);
          if (isValidCoord(dLat, dLng)) {
            parsedPositions.push([dLat, dLng]);
          }
        }

        if (parsedPositions.length >= 2 && parsedPositions.length <= 4) {
          const coordsParam = parsedPositions.map(([lat, lng]) => `${lng},${lat}`).join(';');
          try {
            const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`;
            const osrmRes = await fetch(osrmUrl);
            const osrmData = await osrmRes.json();

            if (osrmData?.routes?.[0]?.geometry?.coordinates?.length > 1) {
              parsedPositions = osrmData.routes[0].geometry.coordinates.map(
                (coord: [number, number]) => [coord[1], coord[0]] as [number, number]
              );
            }
          } catch (osrmErr) {
            console.warn('Fallback para trajetória linear no replay:', osrmErr);
          }
        }

        const denseTrack = densifyPolyline(parsedPositions, 12);

        let distMeters = 0;
        for (let i = 0; i < denseTrack.length - 1; i++) {
          distMeters += haversineMeters(
            denseTrack[i][0],
            denseTrack[i][1],
            denseTrack[i + 1][0],
            denseTrack[i + 1][1]
          );
        }

        const initialBearing =
          denseTrack.length >= 2
            ? calculateBearing(denseTrack[0][0], denseTrack[0][1], denseTrack[1][0], denseTrack[1][1])
            : 0;

        headingRef.current = initialBearing;
        setSmoothHeading(initialBearing);
        setTotalDistanceKm(Number((distMeters / 1000).toFixed(2)));
        setPositions(denseTrack);
        setProgressFloat(0);
        setIsPlaying(denseTrack.length >= 2);
      } catch (err) {
        console.error('Erro ao carregar telemetria:', err);
      } finally {
        setLoading(false);
      }
    };

    loadTelemetryAndRoute();
  }, [rideId]);

  const fitRouteBounds = useCallback(() => {
    if (!mapRef.current || positions.length === 0) return;
    const lats = positions.map((p) => p[0]);
    const lngs = positions.map((p) => p[1]);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);

    if (Math.abs(maxLat - minLat) < 0.0002 && Math.abs(maxLng - minLng) < 0.0002) {
      mapRef.current.flyTo({
        center: [minLng, minLat],
        zoom: 16,
        pitch: is3D ? 46 : 0,
        duration: 800,
      });
      return;
    }

    mapRef.current.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: 75, maxZoom: 16.2, pitch: is3D ? 46 : 0, duration: 900 }
    );
  }, [positions, is3D]);

  useEffect(() => {
    if (positions.length > 0) {
      const t = setTimeout(fitRouteBounds, 120);
      return () => clearTimeout(t);
    }
  }, [positions, fitRouteBounds]);

  // Motor contínuo 60 FPS calibrado para duração suave (12s a 32s em 1x)
  useEffect(() => {
    if (!isPlaying || positions.length < 2) return;

    let rafId = 0;
    let lastTime = performance.now();
    const maxIndex = positions.length - 1;
    const baseDurationSec = Math.max(12, Math.min(32, totalDistanceKm * 5.5));
    const basePointsPerSecond = maxIndex / baseDurationSec;

    const animate = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      setProgressFloat((prev) => {
        const next = prev + basePointsPerSecond * speedMultiplier * dt;
        if (next >= maxIndex) {
          setIsPlaying(false);
          return maxIndex;
        }
        return next;
      });

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, positions, speedMultiplier, totalDistanceKm]);

  const interpolatedState = useMemo(() => {
    if (positions.length === 0) return null;
    if (positions.length === 1) {
      return {
        point: positions[0],
        traveled: [positions[0]],
        bearing: 0,
      };
    }

    const maxIdx = positions.length - 1;
    const clamped = Math.max(0, Math.min(maxIdx, progressFloat));
    const idx0 = Math.floor(clamped);
    const idx1 = Math.min(maxIdx, idx0 + 1);
    const frac = clamped - idx0;

    const p0 = positions[idx0];
    const p1 = positions[idx1];
    const lat = p0[0] + (p1[0] - p0[0]) * frac;
    const lng = p0[1] + (p1[1] - p0[1]) * frac;
    const currentPos: [number, number] = [lat, lng];

    const lookIdx = Math.min(maxIdx, idx0 + 3);
    const lookPoint = positions[lookIdx];
    const distLook = Math.hypot(lookPoint[0] - lat, lookPoint[1] - lng);
    const targetBearing =
      distLook > 0.000004 ? calculateBearing(lat, lng, lookPoint[0], lookPoint[1]) : headingRef.current;

    const traveledPoints = positions.slice(0, idx0 + 1);
    traveledPoints.push(currentPos);

    return {
      point: currentPos,
      traveled: traveledPoints,
      bearing: targetBearing,
    };
  }, [positions, progressFloat]);

  useEffect(() => {
    if (!interpolatedState) return;
    const nextAngle = normalizeAngleDelta(headingRef.current, interpolatedState.bearing);
    const smoothed = headingRef.current + (nextAngle - headingRef.current) * 0.24;
    headingRef.current = smoothed;
    setSmoothHeading(smoothed);

    if (followVehicle && isPlaying && mapRef.current) {
      const now = performance.now();
      if (now - lastCameraPanRef.current > 220) {
        lastCameraPanRef.current = now;
        mapRef.current.easeTo({
          center: [interpolatedState.point[1], interpolatedState.point[0]],
          duration: 240,
        });
      }
    }
  }, [interpolatedState, followVehicle, isPlaying]);

  const fullRouteGeoJson = useMemo(() => {
    if (positions.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: positions.map(([lat, lng]) => [lng, lat]),
      },
    };
  }, [positions]);

  const traveledRouteGeoJson = useMemo(() => {
    if (!interpolatedState || interpolatedState.traveled.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: interpolatedState.traveled.map(([lat, lng]) => [lng, lat]),
      },
    };
  }, [interpolatedState]);

  const toggle3DMode = () => {
    const next = !is3D;
    setIs3D(next);
    if (mapRef.current) {
      mapRef.current.easeTo({
        pitch: next ? 46 : 0,
        duration: 600,
      });
    }
  };

  if (!rideId) return null;

  const progressPercent =
    positions.length > 1 ? Math.round((progressFloat / (positions.length - 1)) * 100) : 0;

  const mapStyleUrl =
    mapTheme === 'satellite'
      ? 'mapbox://styles/mapbox/satellite-streets-v12'
      : mapTheme === 'streets'
      ? 'mapbox://styles/mapbox/streets-v12'
      : 'mapbox://styles/mapbox/navigation-night-v1';

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={contentStyle} onClick={(e) => e.stopPropagation()}>
        <div style={headerStyle}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 9px',
                  borderRadius: 99,
                  background: '#ECFDF5',
                  color: '#047857',
                  fontSize: 11,
                  fontWeight: 800,
                }}
              >
                <Navigation size={11} /> TELEMETRIA GPS 3D
              </span>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0F172A' }}>
                Replay de Trajeto da Corrida
              </h3>
            </div>
            {rideDetails && (
              <p style={{ margin: '5px 0 0', fontSize: 13, color: '#475569' }}>
                Motorista: <strong>{rideDetails.driver?.fullName || 'N/A'}</strong>
                {rideDetails.driver?.vehiclePlate ? ` (${rideDetails.driver.vehiclePlate})` : ''} • Passageiro:{' '}
                <strong>{rideDetails.passenger?.fullName || 'N/A'}</strong>
              </p>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                const next = !followVehicle;
                setFollowVehicle(next);
                if (!next) fitRouteBounds();
              }}
              style={{
                ...toolBtnStyle,
                backgroundColor: followVehicle ? '#0F172A' : '#F1F5F9',
                color: followVehicle ? '#FFFFFF' : '#334155',
              }}
              title="Centralizar câmara no veículo"
            >
              <Crosshair size={14} />
              <span>{followVehicle ? 'Seguindo' : 'Enquadrar Rota'}</span>
            </button>

            <button
              type="button"
              onClick={toggle3DMode}
              style={{
                ...toolBtnStyle,
                backgroundColor: is3D ? '#EFF6FF' : '#F1F5F9',
                borderColor: is3D ? '#93C5FD' : '#CBD5E1',
                color: is3D ? '#1D4ED8' : '#334155',
              }}
              title="Alternar inclinação 3D / 2D"
            >
              <Compass size={14} />
              <span>{is3D ? 'Vista 3D' : 'Vista 2D'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setMapTheme((t) => (t === 'night' ? 'streets' : t === 'streets' ? 'satellite' : 'night'))
              }
              style={toolBtnStyle}
              title="Alternar estilo do mapa"
            >
              <Layers size={14} />
              <span>
                {mapTheme === 'night' ? 'Modo Tático' : mapTheme === 'streets' ? 'Mapa Claro' : 'Satélite'}
              </span>
            </button>

            <button type="button" onClick={onClose} style={closeButtonStyle}>
              <X size={18} />
            </button>
          </div>
        </div>

        {loading ? (
          <div style={loadingStyle}>
            <span>A reconstruir curvas das ruas e telemetria GPS...</span>
          </div>
        ) : positions.length === 0 ? (
          <div style={loadingStyle}>
            <span>Nenhum ponto de GPS válido foi registado para esta corrida.</span>
          </div>
        ) : (
          <>
            <div style={telemetryStripStyle}>
              <div style={telemetryChipStyle}>
                <Route size={14} color="#059669" />
                <span>
                  Distância: <strong>{totalDistanceKm} km</strong>
                </span>
              </div>
              <div style={telemetryChipStyle}>
                <Gauge size={14} color="#2563EB" />
                <span>
                  Progresso: <strong>{progressPercent}%</strong>
                </span>
              </div>
              <div style={telemetryChipStyle}>
                <Car size={14} color="#D97706" />
                <span>
                  Velocidade: <strong>{speedMultiplier}x</strong>
                </span>
              </div>
            </div>

            <div
              style={{
                height: 430,
                width: '100%',
                borderRadius: 14,
                overflow: 'hidden',
                border: '1px solid #CBD5E1',
                position: 'relative',
              }}
            >
              <Map
                ref={mapRef}
                initialViewState={{
                  latitude: positions[0][0],
                  longitude: positions[0][1],
                  zoom: 14.5,
                  pitch: 46,
                  bearing: 0,
                }}
                mapStyle={mapStyleUrl}
                mapboxAccessToken={MAPBOX_TOKEN}
                onLoad={fitRouteBounds}
                onDragStart={() => setFollowVehicle(false)}
                style={{ width: '100%', height: '100%' }}
              >
                <NavigationControl position="bottom-right" />

                {fullRouteGeoJson && (
                  <Source id="replay-full-route" type="geojson" data={fullRouteGeoJson}>
                    <Layer
                      id="replay-full-route-line"
                      type="line"
                      paint={{
                        'line-color': mapTheme === 'streets' ? '#94A3B8' : '#64748B',
                        'line-width': 4,
                        'line-opacity': 0.55,
                        'line-dasharray': [2, 1.5],
                      }}
                    />
                  </Source>
                )}

                {traveledRouteGeoJson && (
                  <Source id="replay-traveled-route" type="geojson" data={traveledRouteGeoJson}>
                    <Layer
                      id="replay-traveled-glow"
                      type="line"
                      paint={{
                        'line-color': '#10B981',
                        'line-width': 10,
                        'line-opacity': 0.25,
                      }}
                    />
                    <Layer
                      id="replay-traveled-line"
                      type="line"
                      paint={{
                        'line-color': '#10B981',
                        'line-width': 4.5,
                        'line-opacity': 0.96,
                      }}
                    />
                  </Source>
                )}

                {/* Ponto de Partida */}
                <Marker latitude={positions[0][0]} longitude={positions[0][1]} anchor="center">
                  <div
                    title="Ponto de Partida"
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      backgroundColor: '#10B981',
                      border: '3px solid #FFFFFF',
                      boxShadow: '0 4px 12px rgba(16, 185, 129, 0.65)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#FFFFFF' }} />
                  </div>
                </Marker>

                {/* Ponto de Chegada */}
                <Marker
                  latitude={positions[positions.length - 1][0]}
                  longitude={positions[positions.length - 1][1]}
                  anchor="center"
                >
                  <div
                    title="Ponto de Chegada"
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      backgroundColor: '#EF4444',
                      border: '3px solid #FFFFFF',
                      boxShadow: '0 4px 12px rgba(239, 68, 68, 0.65)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: '#FFFFFF' }} />
                  </div>
                </Marker>

                {/* Veículo 3D em Movimento Contínuo */}
                {interpolatedState && (
                  <Marker
                    latitude={interpolatedState.point[0]}
                    longitude={interpolatedState.point[1]}
                    anchor="center"
                  >
                    <div
                      style={{
                        transform: `rotate(${smoothHeading.toFixed(1)}deg)`,
                        willChange: 'transform',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <TopDownVehicle3D
                        vehicleType={rideDetails?.driver?.vehicleType || rideDetails?.vehicleType || 'TAXI'}
                        vehicleColor={rideDetails?.driver?.vehicleColor || 'Amarelo'}
                        isRiding={true}
                        isMoving={isPlaying}
                        isEmergency={false}
                        size={64}
                      />
                    </div>
                  </Marker>
                )}
              </Map>
            </div>

            <div style={controlsStyle}>
              <button
                type="button"
                onClick={() => {
                  if (progressFloat >= positions.length - 1.05) setProgressFloat(0);
                  setIsPlaying((p) => !p);
                }}
                style={playBtnStyle}
              >
                {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                <span>{isPlaying ? 'Pausar' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProgressFloat(0);
                  setIsPlaying(false);
                }}
                style={resetBtnStyle}
                title="Reiniciar Trajeto"
              >
                <RotateCcw size={16} />
              </button>

              <input
                type="range"
                min={0}
                max={Math.max(1, positions.length - 1)}
                step={0.05}
                value={progressFloat}
                onChange={(e) => {
                  setProgressFloat(Number(e.target.value));
                  setIsPlaying(false);
                }}
                style={{ flex: 1, margin: '0 14px', cursor: 'pointer', accentColor: '#10B981' }}
              />

              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 800,
                  minWidth: 46,
                  textAlign: 'right',
                  color: '#0F172A',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {progressPercent}%
              </span>

              <div style={{ display: 'flex', gap: 4, marginLeft: 12 }}>
                {[1, 2, 4, 8].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setSpeedMultiplier(spd)}
                    style={{
                      ...spdBtnStyle,
                      backgroundColor: speedMultiplier === spd ? '#0F172A' : '#E2E8F0',
                      color: speedMultiplier === spd ? '#FFFFFF' : '#334155',
                    }}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(15, 23, 42, 0.72)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 9999,
  padding: 16,
};

const contentStyle: React.CSSProperties = {
  backgroundColor: '#FFFFFF',
  width: '100%',
  maxWidth: 960,
  borderRadius: 18,
  padding: 22,
  boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
  border: '1px solid #E2E8F0',
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: 12,
  flexWrap: 'wrap',
  marginBottom: 14,
};

const telemetryStripStyle: React.CSSProperties = {
  display: 'flex',
  gap: 10,
  flexWrap: 'wrap',
  marginBottom: 12,
};

const telemetryChipStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 12px',
  borderRadius: 10,
  backgroundColor: '#F8FAFC',
  border: '1px solid #E2E8F0',
  fontSize: 12.5,
  color: '#334155',
};

const toolBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '7px 12px',
  borderRadius: 9,
  border: '1px solid #CBD5E1',
  backgroundColor: '#F8FAFC',
  color: '#334155',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
};

const closeButtonStyle: React.CSSProperties = {
  background: '#F1F5F9',
  border: '1px solid #E2E8F0',
  padding: 8,
  borderRadius: 10,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: '#334155',
};

const loadingStyle: React.CSSProperties = {
  height: 430,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: '#64748B',
  fontWeight: 600,
};

const controlsStyle: React.CSSProperties = {
  marginTop: 14,
  display: 'flex',
  alignItems: 'center',
  padding: '12px 14px',
  backgroundColor: '#F8FAFC',
  borderRadius: 12,
  border: '1px solid #E2E8F0',
};

const playBtnStyle: React.CSSProperties = {
  backgroundColor: '#059669',
  color: '#FFFFFF',
  border: 'none',
  padding: '8px 16px',
  borderRadius: 9,
  fontWeight: 700,
  fontSize: 13,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  boxShadow: '0 2px 8px rgba(5, 150, 105, 0.28)',
};

const resetBtnStyle: React.CSSProperties = {
  backgroundColor: '#E2E8F0',
  color: '#334155',
  border: 'none',
  padding: 8,
  borderRadius: 9,
  cursor: 'pointer',
  marginLeft: 6,
  display: 'flex',
  alignItems: 'center',
};

const spdBtnStyle: React.CSSProperties = {
  border: 'none',
  padding: '5px 10px',
  borderRadius: 7,
  cursor: 'pointer',
  fontSize: 12,
  fontWeight: 800,
};