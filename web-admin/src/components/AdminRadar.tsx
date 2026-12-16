import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import Map, { Marker, Popup, NavigationControl, Source, Layer } from 'react-map-gl/mapbox';
import type { MapRef } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { io, Socket } from 'socket.io-client';
import {
  Radio,
  Search,
  Volume2,
  VolumeX,
  Maximize2,
  Tag,
  Layers,
  Compass,
  Car,
  ShieldAlert,
  Phone,
  Crosshair,
  CheckCircle2,
  RefreshCw,
  Gauge,
  Clock,
  Navigation,
} from 'lucide-react';
import { api, BASE_SERVER_URL } from '../services/api';
import { TopDownVehicle3D } from './TopDownVehicle3D';
import { emergencySiren } from '../utils/emergencySiren';

const rawUrl = import.meta.env?.VITE_API_URL || 'https://api.nobai245.com';
const BACKEND_BASE_URL = rawUrl.replace(/\/api\/?$/, '').replace(/\/$/, '');
const MAPBOX_TOKEN =
  import.meta.env.VITE_MAPBOX_TOKEN ||
  'pk.eyJ1IjoibWFtYWR1Y2FuZGUiLCJhIjoiY211ZGpkMnVtMDMzdDJ4c2U0NHd3dHBtZiJ9.mT0BfmoFsPTgWFzNnblCZg';

const DEFAULT_CENTER = { latitude: 11.8632, longitude: -15.5977, zoom: 13.2 };

export interface ActiveSosInfo {
  id: string;
  userType: 'PASSENGER' | 'DRIVER';
  lat: number;
  lng: number;
  audioUrl?: string | null;
  createdAt: string;
  passengerName?: string | null;
  phone?: string | null;
}

export interface DriverLocation {
  driverId: string;
  fullName?: string;
  phone?: string;
  profilePicture?: string | null;
  vehiclePlate?: string;
  vehicleBrand?: string;
  vehicleType?: string;
  vehicleColor?: string;
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  status: 'AVAILABLE' | 'ON_RIDE';
  rideStatus?: string | null;
  activeRideId?: string | null;
  originAddress?: string | null;
  destinationAddress?: string | null;
  passengerName?: string | null;
  trail?: Array<[number, number]>;
  activeSos?: ActiveSosInfo | null;
  lastUpdate: Date;
}

function calculateBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function normalizeShortestHeading(currentDeg: number, targetDeg: number): number {
  const currMod = ((currentDeg % 360) + 360) % 360;
  const targMod = ((targetDeg % 360) + 360) % 360;
  let delta = targMod - currMod;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return currentDeg + delta;
}

function isValidGeoCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(Math.abs(lat) < 0.05 && Math.abs(lng) < 0.05)
  );
}

interface AnimatedKinematics {
  lat: number;
  lng: number;
  heading: number;
  targetLat: number;
  targetLng: number;
  targetHeading: number;
  isMoving: boolean;
}

function formatVehicleCategoryLabel(type?: string): string {
  const t = String(type || 'PARTICULAR').toUpperCase();
  if (t.includes('TAXI')) return 'Táxi Oficial';
  if (t.includes('MOTO')) return 'Moto-Táxi';
  if (t.includes('VAN') || t.includes('XL')) return 'Carrinha / XL';
  if (t.includes('EXEC') || t.includes('COMFORT')) return 'Executivo';
  return 'Particular';
}

export function AdminRadar() {
  const mapRef = useRef<MapRef>(null);
  const [drivers, setDrivers] = useState<Record<string, DriverLocation>>({});
  const [orphanSosAlerts, setOrphanSosAlerts] = useState<any[]>([]);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [followSelected, setFollowSelected] = useState<boolean>(false);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [is3DView, setIs3DView] = useState<boolean>(true);
  const [mapTheme, setMapTheme] = useState<'night' | 'satellite' | 'streets'>('night');
  const [isConnected, setIsConnected] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<Date>(new Date());
  const [syncing, setSyncing] = useState(false);
  const [filter, setFilter] = useState<'ALL' | 'AVAILABLE' | 'ON_RIDE' | 'SOS'>('ALL');
  const [vehicleCategoryFilter, setVehicleCategoryFilter] = useState<'ALL' | 'CAR' | 'TAXI' | 'MOTO' | 'VAN'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [sirenMuted, setSirenMuted] = useState<boolean>(() => emergencySiren.isMuted());
  const [animatedPose, setAnimatedPose] = useState<Record<string, { lat: number; lng: number; heading: number; isMoving: boolean }>>({});
  const kinematicsRef = useRef<Record<string, AnimatedKinematics>>({});

  const fetchOnlineDriversAndSos = useCallback(async (manual = false) => {
    try {
      if (manual) setSyncing(true);
      const [driversRes, sosRes] = await Promise.all([
        api.get<DriverLocation[]>('/admin/drivers/online'),
        api.get<any[]>('/admin/sos?status=ACTIVE').catch(() => ({ data: [] })),
      ]);

      const activeSosList = Array.isArray(sosRes.data) ? sosRes.data : [];
      const sosByDriverId: Record<string, ActiveSosInfo> = {};
      const unmatchedSos: any[] = [];

      activeSosList.forEach((s: any) => {
        const dId = s.driverId || s.ride?.driverId || s.driver?.id || null;
        if (dId) {
          sosByDriverId[dId] = {
            id: s.id,
            userType: s.userType || 'DRIVER',
            lat: Number(s.lat || 0),
            lng: Number(s.lng || 0),
            audioUrl: s.audioUrl || null,
            createdAt: s.createdAt,
            passengerName: s.passenger?.fullName || null,
            phone: s.passenger?.phone || s.driver?.phone || null,
          };
        } else {
          unmatchedSos.push(s);
        }
      });

      setOrphanSosAlerts(unmatchedSos);

      if (activeSosList.length > 0 && !emergencySiren.isMuted()) {
        emergencySiren.startContinuous();
      } else if (activeSosList.length === 0) {
        emergencySiren.stopContinuous();
      }

      if (Array.isArray(driversRes.data)) {
        setDrivers((prev) => {
          const nextMap: Record<string, DriverLocation> = {};
          driversRes.data.forEach((driver) => {
            const existing = prev[driver.driverId];
            const prevTrail = existing?.trail || [];
            const nextPoint: [number, number] = [Number(driver.longitude), Number(driver.latitude)];
            const lastPt = prevTrail[prevTrail.length - 1];
            const moved = !lastPt || lastPt[0] !== nextPoint[0] || lastPt[1] !== nextPoint[1];
            const updatedTrail = moved ? [...prevTrail.slice(-29), nextPoint] : prevTrail;

            let resolvedHeading = Number(driver.heading || existing?.heading || 0);
            if (existing && (existing.latitude !== driver.latitude || existing.longitude !== driver.longitude)) {
              const dist = Math.hypot(
                Number(driver.latitude) - existing.latitude,
                Number(driver.longitude) - existing.longitude
              );
              if (dist > 0.000015) {
                resolvedHeading = calculateBearing(
                  existing.latitude,
                  existing.longitude,
                  Number(driver.latitude),
                  Number(driver.longitude)
                );
              }
            }

            nextMap[driver.driverId] = {
              ...existing,
              ...driver,
              latitude: Number(driver.latitude),
              longitude: Number(driver.longitude),
              heading: resolvedHeading,
              trail: updatedTrail,
              activeSos: sosByDriverId[driver.driverId] || null,
              lastUpdate: new Date(driver.lastUpdate || Date.now()),
            };
          });
          return nextMap;
        });
      }
      setLastSyncAt(new Date());
    } catch {
      // Aguarda próximo ciclo ou WebSocket
    } finally {
      if (manual) setSyncing(false);
    }
  }, []);

  useEffect(() => {
    fetchOnlineDriversAndSos();
    const syncTimer = setInterval(() => fetchOnlineDriversAndSos(false), 8000);
    return () => {
      clearInterval(syncTimer);
      emergencySiren.stopContinuous();
    };
  }, [fetchOnlineDriversAndSos]);

  useEffect(() => {
    const token = localStorage.getItem('@bai245:admin_token');
    const socket: Socket = io(BACKEND_BASE_URL, {
      transports: ['websocket', 'polling'],
      auth: { token },
      reconnection: true,
      reconnectionAttempts: Infinity,
    });

    socket.on('connect', () => {
      setIsConnected(true);
      socket.emit('admin:join_dashboard');
    });

    socket.on('disconnect', () => setIsConnected(false));

    socket.on('admin:map_update', (data: any) => {
      if (!data?.driverId) return;
      const newLat = Number(data.latitude);
      const newLng = Number(data.longitude);
      if (!Number.isFinite(newLat) || !Number.isFinite(newLng)) return;

      setLastSyncAt(new Date());
      setDrivers((prev) => {
        const existing = prev[data.driverId];
        let nextHeading = Number(data.heading ?? existing?.heading ?? 0);
        if (existing && (existing.latitude !== newLat || existing.longitude !== newLng)) {
          const dist = Math.hypot(newLat - existing.latitude, newLng - existing.longitude);
          if (dist > 0.000015) {
            nextHeading = calculateBearing(existing.latitude, existing.longitude, newLat, newLng);
          }
        }

        const prevTrail = existing?.trail || [];
        const updatedTrail: Array<[number, number]> = [...prevTrail.slice(-29), [newLng, newLat]];

        return {
          ...prev,
          [data.driverId]: {
            ...existing,
            ...data,
            driverId: data.driverId,
            latitude: newLat,
            longitude: newLng,
            heading: nextHeading,
            trail: updatedTrail,
            lastUpdate: new Date(),
          },
        };
      });
    });

    socket.on('admin:ride_update', (data: any) => {
      if (!data?.driverId) return;
      setDrivers((prev) => {
        if (!prev[data.driverId]) return prev;
        const isRiding = ['ACCEPTED', 'IN_PROGRESS', 'ARRIVED'].includes(data.status);
        return {
          ...prev,
          [data.driverId]: {
            ...prev[data.driverId],
            status: isRiding ? 'ON_RIDE' : 'AVAILABLE',
            rideStatus: isRiding ? data.status : null,
            lastUpdate: new Date(),
          },
        };
      });
    });

    socket.on('admin:sos_alert', (sos: any) => {
      emergencySiren.startContinuous();
      const targetDriverId = sos?.driverId || sos?.ride?.driverId || sos?.driver?.id || null;
      const lat = Number(sos?.lat ?? sos?.latitude ?? 11.8632);
      const lng = Number(sos?.lng ?? sos?.longitude ?? -15.5977);

      if (targetDriverId) {
        setDrivers((prev) => {
          const existing = prev[targetDriverId];
          return {
            ...prev,
            [targetDriverId]: {
              driverId: targetDriverId,
              fullName: existing?.fullName || sos?.driverName || sos?.driver?.fullName || 'Motorista em Emergência',
              phone: existing?.phone || sos?.phone || sos?.driver?.phone || '',
              vehiclePlate: existing?.vehiclePlate || sos?.vehiclePlate || sos?.driver?.vehiclePlate || '',
              vehicleBrand: existing?.vehicleBrand || sos?.vehicleModel || sos?.driver?.vehicleBrand || '',
              vehicleType: existing?.vehicleType || sos?.driver?.vehicleType || 'PARTICULAR',
              vehicleColor: existing?.vehicleColor || sos?.vehicleColor || sos?.driver?.vehicleColor || 'Vermelho',
              latitude: lat || existing?.latitude || 11.8632,
              longitude: lng || existing?.longitude || -15.5977,
              heading: existing?.heading || 0,
              status: 'ON_RIDE',
              activeSos: {
                id: sos?.id || sos?.sosId || `sos-${Date.now()}`,
                userType: sos?.userType || 'DRIVER',
                lat,
                lng,
                audioUrl: sos?.audioUrl || null,
                createdAt: sos?.createdAt || new Date().toISOString(),
                passengerName: sos?.passengerName || sos?.passenger?.fullName || null,
                phone: sos?.phone || sos?.passenger?.phone || sos?.driver?.phone || null,
              },
              lastUpdate: new Date(),
            },
          };
        });
        setSelectedDriverId(targetDriverId);
        setFollowSelected(true);
      } else {
        setOrphanSosAlerts((prev) => [sos, ...prev]);
      }

      if (mapRef.current && Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0) {
        mapRef.current.flyTo({ center: [lng, lat], zoom: 16.5, duration: 1100 });
      }
    });

    socket.on('admin:sos_resolved', (evt: any) => {
      if (evt?.driverId) {
        setDrivers((prev) => {
          if (!prev[evt.driverId]) return prev;
          return {
            ...prev,
            [evt.driverId]: { ...prev[evt.driverId], activeSos: null },
          };
        });
      }
      setOrphanSosAlerts((prev) => prev.filter((item) => item.id !== evt?.sosId));
      fetchOnlineDriversAndSos();
    });

    return () => {
      socket.disconnect();
    };
  }, [fetchOnlineDriversAndSos]);

    // Motor cinemático 60 FPS para movimentação fluida e rotação pelo menor ângulo
  useEffect(() => {
    const activeIds = new Set(Object.keys(drivers));
    Object.keys(kinematicsRef.current).forEach((id) => {
      if (!activeIds.has(id)) delete kinematicsRef.current[id];
    });

    Object.values(drivers).forEach((d) => {
      if (!isValidGeoCoord(d.latitude, d.longitude)) return;
      const existing = kinematicsRef.current[d.driverId];
      if (!existing) {
        kinematicsRef.current[d.driverId] = {
          lat: d.latitude,
          lng: d.longitude,
          heading: d.heading || 0,
          targetLat: d.latitude,
          targetLng: d.longitude,
          targetHeading: d.heading || 0,
          isMoving: (d.speed || 0) > 2 || d.status === 'ON_RIDE',
        };
      } else {
        const movedDist = Math.hypot(d.latitude - existing.targetLat, d.longitude - existing.targetLng);
        existing.targetLat = d.latitude;
        existing.targetLng = d.longitude;
        existing.targetHeading = normalizeShortestHeading(existing.heading, d.heading ?? existing.targetHeading);
        existing.isMoving = movedDist > 0.00001 || (d.speed || 0) > 2 || d.status === 'ON_RIDE';
      }
    });

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.008, (now - lastTime) / 1000));
      lastTime = now;

      const posAlpha = 1 - Math.exp(-dt / 0.65);
      const rotAlpha = 1 - Math.exp(-dt / 0.32);

      let anyAnimating = false;
      const nextSnapshot: Record<string, { lat: number; lng: number; heading: number; isMoving: boolean }> = {};

      for (const [id, k] of Object.entries(kinematicsRef.current)) {
        const dLat = k.targetLat - k.lat;
        const dLng = k.targetLng - k.lng;
        const dRot = k.targetHeading - k.heading;

        if (Math.abs(dLat) > 1e-7 || Math.abs(dLng) > 1e-7 || Math.abs(dRot) > 0.15) {
          k.lat += dLat * posAlpha;
          k.lng += dLng * posAlpha;
          k.heading += dRot * rotAlpha;
          anyAnimating = true;
        } else {
          k.lat = k.targetLat;
          k.lng = k.targetLng;
          k.heading = k.targetHeading;
        }

        nextSnapshot[id] = {
          lat: k.lat,
          lng: k.lng,
          heading: k.heading,
          isMoving: anyAnimating || k.isMoving,
        };
      }

      setAnimatedPose(nextSnapshot);
      if (anyAnimating) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [drivers]);

  const driverList = Object.values(drivers).filter((d) => isValidGeoCoord(d.latitude, d.longitude));
  const totalOnline = driverList.length;
  const onRideCount = driverList.filter((d) => d.status === 'ON_RIDE').length;
  const availableCount = totalOnline - onRideCount;
  const sosDrivers = driverList.filter((d) => Boolean(d.activeSos));
  const totalSosCount = sosDrivers.length + orphanSosAlerts.length;
  const selectedDriver = selectedDriverId ? drivers[selectedDriverId] || null : null;

  useEffect(() => {
    if (followSelected && selectedDriver && mapRef.current) {
      mapRef.current.easeTo({
        center: [selectedDriver.longitude, selectedDriver.latitude],
        duration: 750,
      });
    }
  }, [followSelected, selectedDriver]);

  const toggle3DPerspective = () => {
    const next = !is3DView;
    setIs3DView(next);
    if (mapRef.current) {
      mapRef.current.easeTo({
        pitch: next ? 46 : 0,
        bearing: next ? -12 : 0,
        duration: 750,
      });
    }
  };

  const filteredDrivers = useMemo(() => {
    return driverList.filter((d) => {
      const matchesFilter =
        filter === 'ALL'
          ? true
          : filter === 'SOS'
          ? Boolean(d.activeSos)
          : filter === 'AVAILABLE'
          ? d.status === 'AVAILABLE'
          : d.status === 'ON_RIDE';

      const vType = String(d.vehicleType || 'PARTICULAR').toUpperCase();
      const matchesCategory =
        vehicleCategoryFilter === 'ALL'
          ? true
          : vehicleCategoryFilter === 'TAXI'
          ? vType.includes('TAXI')
          : vehicleCategoryFilter === 'MOTO'
          ? vType.includes('MOTO')
          : vehicleCategoryFilter === 'VAN'
          ? vType.includes('VAN') || vType.includes('XL')
          : !vType.includes('TAXI') && !vType.includes('MOTO') && !vType.includes('VAN') && !vType.includes('XL');

      const searchLower = searchTerm.toLowerCase();
      const matchesSearch =
        !searchTerm ||
        (d.fullName && d.fullName.toLowerCase().includes(searchLower)) ||
        (d.vehiclePlate && d.vehiclePlate.toLowerCase().includes(searchLower)) ||
        (d.vehicleBrand && d.vehicleBrand.toLowerCase().includes(searchLower)) ||
        (d.phone && d.phone.includes(searchTerm));

      return matchesFilter && matchesCategory && matchesSearch;
    });
  }, [driverList, filter, vehicleCategoryFilter, searchTerm]);

  const handleSelectDriver = (driver: DriverLocation) => {
    setSelectedDriverId(driver.driverId);
    if (mapRef.current) {
      mapRef.current.flyTo({
        center: [driver.longitude, driver.latitude],
        zoom: 16,
        pitch: is3DView ? 48 : 0,
        duration: 1000,
      });
    }
  };

  const handleResolveSos = async (sosId: string, driverId?: string) => {
    if (!window.confirm('Confirmar encerramento deste chamado de emergência SOS?')) return;
    try {
      await api.patch(`/admin/sos/${sosId}/status`, { status: 'RESOLVED' });
      emergencySiren.stopContinuous();
      if (driverId) {
        setDrivers((prev) =>
          prev[driverId] ? { ...prev, [driverId]: { ...prev[driverId], activeSos: null } } : prev
        );
      }
      fetchOnlineDriversAndSos();
    } catch {
      alert('Falha ao encerrar incidente SOS.');
    }
  };

  const handleFitAllFleet = () => {
    setFollowSelected(false);
    if (!mapRef.current) return;
    if (filteredDrivers.length === 0) {
      mapRef.current.flyTo({
        center: [DEFAULT_CENTER.longitude, DEFAULT_CENTER.latitude],
        zoom: 13.2,
        pitch: is3DView ? 46 : 0,
        bearing: is3DView ? -12 : 0,
        duration: 900,
      });
      return;
    }
    if (filteredDrivers.length === 1) {
      mapRef.current.flyTo({
        center: [filteredDrivers[0].longitude, filteredDrivers[0].latitude],
        zoom: 15.5,
        pitch: is3DView ? 46 : 0,
        duration: 900,
      });
      return;
    }
    const lngs = filteredDrivers.map((d) => d.longitude);
    const lats = filteredDrivers.map((d) => d.latitude);
    mapRef.current.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 100, maxZoom: 15.5, duration: 1000 }
    );
  };

  const selectedTrailGeoJson = useMemo(() => {
    if (!selectedDriver?.trail || selectedDriver.trail.length < 2) return null;
    return {
      type: 'Feature' as const,
      properties: {},
      geometry: {
        type: 'LineString' as const,
        coordinates: selectedDriver.trail,
      },
    };
  }, [selectedDriver]);

  const toggleSirenMute = () => {
    const next = !sirenMuted;
    setSirenMuted(next);
    emergencySiren.setMuted(next);
    if (!next && totalSosCount > 0) emergencySiren.startContinuous();
  };

  const mapStyleUrl =
    mapTheme === 'satellite'
      ? 'mapbox://styles/mapbox/satellite-streets-v12'
      : mapTheme === 'streets'
      ? 'mapbox://styles/mapbox/streets-v12'
      : 'mapbox://styles/mapbox/navigation-night-v1';

  return (
    <div style={styles.container}>
      <style>{`
        .nobai-radar-popup .mapboxgl-popup-content {
          background: rgba(11, 17, 32, 0.94) !important;
          backdrop-filter: blur(18px) !important;
          -webkit-backdrop-filter: blur(18px) !important;
          border: 1px solid rgba(255, 255, 255, 0.16) !important;
          border-radius: 14px !important;
          padding: 0 !important;
          box-shadow: 0 18px 40px rgba(0, 0, 0, 0.65) !important;
          color: #F8FAFC !important;
        }
        .nobai-radar-popup .mapboxgl-popup-tip {
          border-top-color: rgba(11, 17, 32, 0.94) !important;
          border-bottom-color: rgba(11, 17, 32, 0.94) !important;
        }
        .nobai-radar-popup .mapboxgl-popup-close-button {
          color: #94A3B8 !important;
          font-size: 18px !important;
          padding: 6px 10px !important;
          right: 2px !important;
          top: 2px !important;
        }
        .nobai-radar-popup .mapboxgl-popup-close-button:hover {
          color: #FFFFFF !important;
          background: transparent !important;
        }
      `}</style>

      {totalSosCount > 0 && (
        <div style={styles.emergencyBanner}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: 'rgba(255,255,255,0.16)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ShieldAlert size={20} color="#FFFFFF" />
            </div>
            <div>
              <strong style={{ display: 'block', fontSize: 13, letterSpacing: 0.4 }}>
                EMERGÊNCIA PRIORITÁRIA ATIVA ({totalSosCount} {totalSosCount === 1 ? 'OCORRÊNCIA' : 'OCORRÊNCIAS'})
              </strong>
              <span style={{ fontSize: 11.5, opacity: 0.92 }}>
                {sosDrivers[0]
                  ? `Veículo ${sosDrivers[0].vehiclePlate || ''} (${sosDrivers[0].fullName || 'Motorista'}) em alerta vermelho no radar`
                  : 'Passageiro acionou SOS — localize no mapa imediato'}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {sosDrivers[0] && (
              <button
                type="button"
                onClick={() => {
                  handleSelectDriver(sosDrivers[0]);
                  setFollowSelected(true);
                }}
                style={styles.bannerLocateBtn}
              >
                <Crosshair size={14} /> Localizar Veículo
              </button>
            )}
            <button type="button" onClick={toggleSirenMute} style={styles.bannerMuteBtn}>
              {sirenMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              {sirenMuted ? 'Ativar Sirene' : 'Silenciar Sirene'}
            </button>
          </div>
        </div>
      )}

      <div style={styles.mapContainer}>
        <Map
          ref={mapRef}
          initialViewState={{
            ...DEFAULT_CENTER,
            pitch: 46,
            bearing: -12,
          }}
          mapStyle={mapStyleUrl}
          mapboxAccessToken={MAPBOX_TOKEN}
          onDragStart={() => setFollowSelected(false)}
          style={{ width: '100%', height: '100%' }}
        >
          <NavigationControl position="bottom-right" />

          {selectedTrailGeoJson && (
            <Source id="selected-driver-trail" type="geojson" data={selectedTrailGeoJson}>
              <Layer
                id="selected-driver-trail-glow"
                type="line"
                paint={{
                  'line-color': selectedDriver?.activeSos ? '#EF4444' : '#38BDF8',
                  'line-width': 9,
                  'line-opacity': 0.25,
                }}
              />
              <Layer
                id="selected-driver-trail-line"
                type="line"
                paint={{
                  'line-color': selectedDriver?.activeSos ? '#FCA5A5' : '#38BDF8',
                  'line-width': 3.5,
                  'line-opacity': 0.92,
                  'line-dasharray': [2, 1.2],
                }}
              />
            </Source>
          )}

          {filteredDrivers.map((driver) => {
            const pose = animatedPose[driver.driverId];
            const renderLat = pose ? pose.lat : driver.latitude;
            const renderLng = pose ? pose.lng : driver.longitude;
            const renderHeading = pose ? pose.heading : (driver.heading || 0);
            const isVehicleMoving = pose ? pose.isMoving : (driver.status === 'ON_RIDE');

            const isRiding = driver.status === 'ON_RIDE';
            const isEmergency = Boolean(driver.activeSos);
            const isSelected = selectedDriver?.driverId === driver.driverId;
            const statusDotColor = isEmergency ? '#EF4444' : isRiding ? '#38BDF8' : '#10B981';

            return (
              <Marker
                key={driver.driverId}
                latitude={renderLat}
                longitude={renderLng}
                anchor="center"
                onClick={(e) => {
                  e.originalEvent.stopPropagation();
                  handleSelectDriver(driver);
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    cursor: 'pointer',
                  }}
                >
                  {isEmergency && (
                    <div
                      style={{
                        backgroundColor: '#DC2626',
                        color: '#FFFFFF',
                        border: '1.5px solid #FEF2F2',
                        borderRadius: 8,
                        padding: '3px 9px',
                        fontSize: 10,
                        fontWeight: 900,
                        marginBottom: 4,
                        whiteSpace: 'nowrap',
                        boxShadow: '0 4px 14px rgba(220,38,38,0.75)',
                      }}
                    >
                      SOS PRIORITÁRIO • {driver.vehiclePlate || 'ALERTA'}
                    </div>
                  )}

                  {!isEmergency && showLabels && (
                    <div
                      style={{
                        backgroundColor: isSelected ? 'rgba(15, 23, 42, 0.96)' : 'rgba(11, 17, 32, 0.88)',
                        backdropFilter: 'blur(8px)',
                        color: '#F8FAFC',
                        border: `1px solid ${isSelected ? '#FACC15' : 'rgba(255, 255, 255, 0.22)'}`,
                        borderRadius: 99,
                        padding: '2.5px 9px',
                        fontSize: 10.5,
                        fontWeight: 800,
                        marginBottom: 3,
                        whiteSpace: 'nowrap',
                        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.45)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          backgroundColor: statusDotColor,
                          boxShadow: `0 0 6px ${statusDotColor}`,
                        }}
                      />
                      <span style={{ fontFamily: 'monospace', letterSpacing: '0.03em' }}>
                        {driver.vehiclePlate || (driver.fullName ? driver.fullName.split(' ')[0] : 'Motorista')}
                      </span>
                    </div>
                  )}

                  <div
                    title={`${driver.fullName || 'Motorista'} • ${driver.vehiclePlate || 'Sem placa'}`}
                    style={{
                      transform: `rotate(${renderHeading.toFixed(1)}deg)`,
                      willChange: 'transform',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <TopDownVehicle3D
                      vehicleType={driver.vehicleType}
                      vehicleColor={driver.vehicleColor}
                      isRiding={isRiding}
                      isMoving={isVehicleMoving}
                      isEmergency={isEmergency}
                      size={isEmergency ? 68 : isSelected ? 64 : 58}
                    />
                  </div>
                </div>
              </Marker>
            );
          })}

          {orphanSosAlerts.map((sos) => (
            <Marker
              key={`orphan-sos-${sos.id}`}
              latitude={Number(sos.lat || 11.8632)}
              longitude={Number(sos.lng || -15.5977)}
              anchor="center"
            >
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div
                  style={{
                    backgroundColor: '#DC2626',
                    color: '#FFFFFF',
                    padding: '4px 10px',
                    borderRadius: 8,
                    fontSize: 11,
                    fontWeight: 900,
                    boxShadow: '0 4px 14px rgba(220,38,38,0.75)',
                  }}
                >
                  SOS PASSAGEIRO: {sos.passenger?.fullName || 'Urgente'}
                </div>
              </div>
            </Marker>
          ))}

          {selectedDriver && (
            <Popup
              latitude={selectedDriver.latitude}
              longitude={selectedDriver.longitude}
              onClose={() => {
                setSelectedDriverId(null);
                setFollowSelected(false);
              }}
              closeOnClick={false}
              anchor="bottom"
              offset={36}
              className="nobai-radar-popup"
            >
              <div
                style={{
                  minWidth: 265,
                  padding: '14px 16px',
                  border: selectedDriver.activeSos ? '1.5px solid #EF4444' : 'none',
                  borderRadius: 14,
                }}
              >
                {selectedDriver.activeSos && (
                  <div
                    style={{
                      backgroundColor: '#DC2626',
                      color: '#FFFFFF',
                      padding: '6px 9px',
                      borderRadius: 8,
                      fontSize: 10.5,
                      fontWeight: 900,
                      marginBottom: 10,
                    }}
                  >
                    ALERTA DE EMERGÊNCIA PRIORITÁRIO (
                    {selectedDriver.activeSos.userType === 'PASSENGER' ? 'PASSAGEIRO' : 'MOTORISTA'})
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 10,
                    paddingRight: 16,
                  }}
                >
                  <span style={{ fontWeight: 800, fontSize: 14, color: '#F8FAFC' }}>
                    {selectedDriver.fullName || 'Motorista sem nome'}
                  </span>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 800,
                      padding: '3px 9px',
                      borderRadius: 99,
                      backgroundColor: selectedDriver.activeSos
                        ? 'rgba(239, 68, 68, 0.22)'
                        : selectedDriver.status === 'ON_RIDE'
                        ? 'rgba(56, 189, 248, 0.20)'
                        : 'rgba(16, 185, 129, 0.20)',
                      border: `1px solid ${
                        selectedDriver.activeSos
                          ? 'rgba(248, 113, 113, 0.45)'
                          : selectedDriver.status === 'ON_RIDE'
                          ? 'rgba(56, 189, 248, 0.45)'
                          : 'rgba(52, 211, 153, 0.45)'
                      }`,
                      color: selectedDriver.activeSos
                        ? '#FCA5A5'
                        : selectedDriver.status === 'ON_RIDE'
                        ? '#7DD3FC'
                        : '#6EE7B7',
                    }}
                  >
                    {selectedDriver.activeSos
                      ? 'EMERGÊNCIA SOS'
                      : selectedDriver.status === 'ON_RIDE'
                      ? 'Em Corrida'
                      : 'Livre'}
                  </span>
                </div>

                <div style={{ fontSize: 12, color: '#CBD5E1', lineHeight: 1.65 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Phone size={12} color="#4ADE80" />
                    <a
                      href={`tel:${selectedDriver.activeSos?.phone || selectedDriver.phone}`}
                      style={{ color: '#F8FAFC', textDecoration: 'none', fontWeight: 600 }}
                    >
                      {selectedDriver.activeSos?.phone || selectedDriver.phone || 'N/A'}
                    </a>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
                    <Car size={12} color="#38BDF8" />
                    <span>
                      {selectedDriver.vehicleBrand || formatVehicleCategoryLabel(selectedDriver.vehicleType)}
                      {selectedDriver.vehicleColor ? ` • ${selectedDriver.vehicleColor}` : ''}
                    </span>
                    <span
                      style={{
                        backgroundColor: 'rgba(250, 204, 21, 0.16)',
                        border: '1px solid rgba(250, 204, 21, 0.35)',
                        color: '#FDE047',
                        padding: '1px 7px',
                        borderRadius: 5,
                        fontFamily: 'monospace',
                        fontWeight: 800,
                        fontSize: 11,
                      }}
                    >
                      {selectedDriver.vehiclePlate || 'N/A'}
                    </span>
                  </div>

                  {typeof selectedDriver.speed === 'number' && selectedDriver.speed > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, color: '#94A3B8' }}>
                      <Gauge size={12} color="#FACC15" />
                      <span>Velocidade: {Math.round(selectedDriver.speed)} km/h</span>
                    </div>
                  )}

                  {selectedDriver.activeSos?.passengerName && (
                    <div style={{ color: '#FCA5A5', marginTop: 4 }}>
                      <strong>Passageiro em risco:</strong> {selectedDriver.activeSos.passengerName}
                    </div>
                  )}

                  {selectedDriver.status === 'ON_RIDE' && selectedDriver.destinationAddress && (
                    <div
                      style={{
                        marginTop: 6,
                        padding: '6px 8px',
                        borderRadius: 8,
                        background: 'rgba(56, 189, 248, 0.12)',
                        border: '1px solid rgba(56, 189, 248, 0.25)',
                        color: '#BAE6FD',
                        fontSize: 11.5,
                      }}
                    >
                      <strong>Destino:</strong> {selectedDriver.destinationAddress}
                    </div>
                  )}

                  {selectedDriver.activeSos?.audioUrl && (
                    <audio
                      controls
                      src={`${BASE_SERVER_URL}${selectedDriver.activeSos.audioUrl}`}
                      style={{ width: '100%', height: 30, marginTop: 8 }}
                    />
                  )}

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginTop: 10,
                      paddingTop: 8,
                      borderTop: '1px solid rgba(255, 255, 255, 0.10)',
                      gap: 6,
                    }}
                  >
                    <span style={{ fontSize: 10.5, color: '#94A3B8', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={11} /> {new Date(selectedDriver.lastUpdate).toLocaleTimeString()}
                    </span>

                    <div style={{ display: 'flex', gap: 6 }}>
                      {selectedDriver.activeSos && (
                        <button
                          type="button"
                          onClick={() => handleResolveSos(selectedDriver.activeSos!.id, selectedDriver.driverId)}
                          style={{
                            backgroundColor: '#10B981',
                            color: '#052E16',
                            border: 'none',
                            borderRadius: 7,
                            padding: '5px 9px',
                            fontSize: 10.5,
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <CheckCircle2 size={12} /> Resolver SOS
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setFollowSelected((v) => !v)}
                        style={{
                          backgroundColor: followSelected ? '#FACC15' : 'rgba(255, 255, 255, 0.12)',
                          color: followSelected ? '#0F172A' : '#F8FAFC',
                          border: '1px solid rgba(255, 255, 255, 0.16)',
                          borderRadius: 7,
                          padding: '5px 9px',
                          fontSize: 10.5,
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Navigation size={11} />
                        {followSelected ? 'Seguindo' : 'Seguir'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </Popup>
          )}
        </Map>

        {/* BARRA TÁTICA SUPERIOR DIREITA */}
        <div style={styles.mapToolbar}>
          <button
            type="button"
            onClick={toggleSirenMute}
            style={{
              ...styles.toolbarBtn,
              borderColor: !sirenMuted ? 'rgba(52, 211, 153, 0.4)' : 'rgba(255, 255, 255, 0.14)',
            }}
          >
            {sirenMuted ? <VolumeX size={14} color="#F87171" /> : <Volume2 size={14} color="#34D399" />}
            <span>{sirenMuted ? 'Som SOS Off' : 'Som SOS On'}</span>
          </button>

          <button type="button" onClick={handleFitAllFleet} style={styles.toolbarBtn}>
            <Maximize2 size={14} color="#38BDF8" />
            <span>Enquadrar Frota</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            style={{
              ...styles.toolbarBtn,
              borderColor: showLabels ? 'rgba(250, 204, 21, 0.4)' : 'rgba(255, 255, 255, 0.14)',
            }}
          >
            <Tag size={14} color="#FACC15" />
            <span>{showLabels ? 'Ocultar Placas' : 'Mostrar Placas'}</span>
          </button>

          <button
            type="button"
            onClick={toggle3DPerspective}
            style={{
              ...styles.toolbarBtn,
              borderColor: is3DView ? 'rgba(56, 189, 248, 0.45)' : 'rgba(255, 255, 255, 0.14)',
            }}
          >
            <Compass size={14} color="#38BDF8" />
            <span>{is3DView ? 'Vista 3D' : 'Vista 2D'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setMapTheme((t) => (t === 'night' ? 'satellite' : t === 'satellite' ? 'streets' : 'night'))
            }
            style={styles.toolbarBtn}
          >
            <Layers size={14} color="#A78BFA" />
            <span>{mapTheme === 'night' ? 'Satélite' : mapTheme === 'satellite' ? 'Mapa Claro' : 'Modo Tático'}</span>
          </button>
        </div>
      </div>

      {/* PAINEL FLUTUANTE DARK-GLASS DE TELEMETRIA */}
      <div style={styles.overlayPanel}>
        <div style={styles.headerTitleRow}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.24), rgba(5, 150, 105, 0.10))',
                border: '1px solid rgba(52, 211, 153, 0.35)',
                color: '#34D399',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Radio size={19} />
            </div>
            <div>
              <h2 style={styles.title}>Radar da Frota 3D</h2>
              <div style={styles.liveIndicator}>
                <span
                  style={{
                    ...styles.dot,
                    backgroundColor: isConnected ? '#10B981' : '#EF4444',
                    boxShadow: isConnected ? '0 0 8px #10B981' : '0 0 8px #EF4444',
                  }}
                />
                <span>{isConnected ? 'Telemetria 100% Realtime' : 'Reconectando satélite...'}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchOnlineDriversAndSos(true)}
            title={`Última atualização: ${lastSyncAt.toLocaleTimeString()}`}
            style={{
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              color: '#E2E8F0',
              borderRadius: 9,
              padding: 7,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
          </button>
        </div>

        {/* 4 CARDS DE STATUS DA FROTA */}
        <div style={styles.statsRow4}>
          <div
            onClick={() => setFilter('ALL')}
            style={{
              ...styles.statCard,
              borderColor: filter === 'ALL' ? '#FACC15' : 'rgba(255, 255, 255, 0.10)',
              backgroundColor: filter === 'ALL' ? 'rgba(250, 204, 21, 0.12)' : 'rgba(30, 41, 59, 0.55)',
            }}
          >
            <span style={styles.statVal}>{totalOnline}</span>
            <span style={styles.statLbl}>Online</span>
          </div>

          <div
            onClick={() => setFilter('AVAILABLE')}
            style={{
              ...styles.statCard,
              borderColor: filter === 'AVAILABLE' ? '#10B981' : 'rgba(255, 255, 255, 0.10)',
              backgroundColor: filter === 'AVAILABLE' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(30, 41, 59, 0.55)',
            }}
          >
            <span style={{ ...styles.statVal, color: '#34D399' }}>{availableCount}</span>
            <span style={styles.statLbl}>Livres</span>
          </div>

          <div
            onClick={() => setFilter('ON_RIDE')}
            style={{
              ...styles.statCard,
              borderColor: filter === 'ON_RIDE' ? '#38BDF8' : 'rgba(255, 255, 255, 0.10)',
              backgroundColor: filter === 'ON_RIDE' ? 'rgba(56, 189, 248, 0.14)' : 'rgba(30, 41, 59, 0.55)',
            }}
          >
            <span style={{ ...styles.statVal, color: '#38BDF8' }}>{onRideCount}</span>
            <span style={styles.statLbl}>Corrida</span>
          </div>

          <div
            onClick={() => setFilter('SOS')}
            style={{
              ...styles.statCard,
              backgroundColor:
                totalSosCount > 0 || filter === 'SOS' ? 'rgba(239, 68, 68, 0.18)' : 'rgba(30, 41, 59, 0.55)',
              borderColor: totalSosCount > 0 || filter === 'SOS' ? '#EF4444' : 'rgba(255, 255, 255, 0.10)',
            }}
          >
            <span style={{ ...styles.statVal, color: '#F87171' }}>{totalSosCount}</span>
            <span style={{ ...styles.statLbl, color: '#FCA5A5' }}>SOS</span>
          </div>
        </div>

        {/* FILTRO POR CATEGORIA DE VEÍCULO */}
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {[
            { id: 'ALL', label: 'Todos' },
            { id: 'CAR', label: 'Carros' },
            { id: 'TAXI', label: 'Táxis' },
            { id: 'MOTO', label: 'Motos' },
            { id: 'VAN', label: 'Vans' },
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setVehicleCategoryFilter(cat.id as any)}
              style={{
                padding: '4px 9px',
                borderRadius: 99,
                fontSize: 10.5,
                fontWeight: 700,
                cursor: 'pointer',
                border:
                  vehicleCategoryFilter === cat.id
                    ? '1px solid rgba(250, 204, 21, 0.55)'
                    : '1px solid rgba(255, 255, 255, 0.10)',
                background:
                  vehicleCategoryFilter === cat.id ? 'rgba(250, 204, 21, 0.18)' : 'rgba(15, 23, 42, 0.55)',
                color: vehicleCategoryFilter === cat.id ? '#FDE047' : '#94A3B8',
              }}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* CAMPO DE BUSCA */}
        <div style={{ position: 'relative' }}>
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: 12,
              top: '50%',
              transform: 'translateY(-50%)',
              color: '#94A3B8',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            placeholder="Buscar motorista, modelo ou placa..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={styles.searchInput}
          />
        </div>

        {/* LISTA DE VEÍCULOS ATIVOS */}
        <div style={styles.driverList}>
          {filteredDrivers.length === 0 ? (
            <div style={styles.emptyText}>
              <Car size={24} color="#475569" style={{ marginBottom: 6 }} />
              <div>Nenhum veículo ativo encontrado no radar.</div>
              <div style={{ fontSize: 10.5, color: '#64748B', marginTop: 3 }}>
                Atualizado automaticamente via GPS em tempo real
              </div>
            </div>
          ) : (
            filteredDrivers.map((driver) => {
              const isSos = Boolean(driver.activeSos);
              const isSelected = selectedDriver?.driverId === driver.driverId;
              const isRiding = driver.status === 'ON_RIDE';

              return (
                <div
                  key={driver.driverId}
                  onClick={() => handleSelectDriver(driver)}
                  style={{
                    ...styles.driverListItem,
                    backgroundColor: isSos
                      ? 'rgba(239, 68, 68, 0.16)'
                      : isSelected
                      ? 'rgba(56, 189, 248, 0.14)'
                      : 'rgba(15, 23, 42, 0.62)',
                    borderColor: isSos
                      ? 'rgba(239, 68, 68, 0.55)'
                      : isSelected
                      ? 'rgba(250, 204, 21, 0.55)'
                      : 'rgba(255, 255, 255, 0.09)',
                  }}
                >
                  <div style={styles.driverListInfo}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <strong style={{ color: '#F8FAFC', fontSize: 12.5 }}>
                        {driver.fullName || 'Motorista'}
                      </strong>
                    </div>
                    <span style={styles.driverSubtext}>
                      {formatVehicleCategoryLabel(driver.vehicleType)}
                      {driver.vehicleBrand ? ` • ${driver.vehicleBrand}` : ''}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                      <span
                        style={{
                          padding: '1px 6px',
                          borderRadius: 5,
                          background: 'rgba(255, 255, 255, 0.08)',
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          color: '#FDE047',
                          fontSize: 10.5,
                          fontWeight: 800,
                          fontFamily: 'monospace',
                        }}
                      >
                        {driver.vehiclePlate || 'SEM PLACA'}
                      </span>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          color: isSos ? '#FCA5A5' : isRiding ? '#7DD3FC' : '#6EE7B7',
                        }}
                      >
                        {isSos ? 'SOS ATIVO' : isRiding ? 'Em Corrida' : 'Disponível'}
                      </span>
                    </div>
                  </div>

                  <span
                    style={{
                      ...styles.statusDot,
                      backgroundColor: isSos ? '#EF4444' : isRiding ? '#38BDF8' : '#10B981',
                      boxShadow: `0 0 8px ${isSos ? '#EF4444' : isRiding ? '#38BDF8' : '#10B981'}`,
                    }}
                  />
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    position: 'relative',
    width: '100%',
    height: 'calc(100vh - 64px)',
    overflow: 'hidden',
    backgroundColor: '#070D19',
  },
  emergencyBanner: {
    position: 'absolute',
    top: 14,
    left: 368,
    right: 16,
    zIndex: 25,
    background: 'linear-gradient(90deg, rgba(185, 28, 28, 0.96) 0%, rgba(220, 38, 38, 0.94) 100%)',
    backdropFilter: 'blur(12px)',
    color: '#FFFFFF',
    padding: '10px 16px',
    borderRadius: 14,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
    boxShadow: '0 10px 28px rgba(220, 38, 38, 0.5)',
    border: '1px solid rgba(254, 202, 202, 0.55)',
  },
  bannerLocateBtn: {
    backgroundColor: '#FFFFFF',
    color: '#B91C1C',
    border: 'none',
    borderRadius: 8,
    padding: '6px 12px',
    fontSize: 12,
    fontWeight: 800,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
  },
  bannerMuteBtn: {
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
    color: '#FFFFFF',
    border: '1px solid rgba(255, 255, 255, 0.4)',
    borderRadius: 8,
    padding: '6px 12px',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
  },
  mapContainer: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  mapToolbar: {
    position: 'absolute',
    top: 16,
    right: 16,
    zIndex: 12,
    display: 'flex',
    gap: 8,
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
  },
  toolbarBtn: {
    backgroundColor: 'rgba(11, 17, 32, 0.86)',
    backdropFilter: 'blur(14px)',
    WebkitBackdropFilter: 'blur(14px)',
    color: '#F8FAFC',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    borderRadius: 10,
    padding: '8px 12px',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    boxShadow: '0 6px 18px rgba(0, 0, 0, 0.38)',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
  },
  overlayPanel: {
    position: 'absolute',
    top: 16,
    left: 16,
    width: 336,
    maxWidth: 'calc(100vw - 32px)',
    maxHeight: 'calc(100vh - 96px)',
    backgroundColor: 'rgba(11, 17, 32, 0.86)',
    backdropFilter: 'blur(20px)',
    WebkitBackdropFilter: 'blur(20px)',
    borderRadius: 18,
    padding: 16,
    boxShadow: '0 16px 42px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.10)',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    zIndex: 12,
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  headerTitleRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    margin: 0,
    fontSize: 16.5,
    fontWeight: 800,
    color: '#F8FAFC',
  },
  liveIndicator: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: 600,
    marginTop: 2,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: '50%',
  },
  statsRow4: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr 1fr 1fr',
    gap: 6,
  },
  statCard: {
    padding: '8px 4px',
    borderRadius: 11,
    border: '1.5px solid rgba(255, 255, 255, 0.10)',
    cursor: 'pointer',
    textAlign: 'center',
    transition: 'all 0.2s ease',
  },
  statVal: {
    fontSize: 16,
    fontWeight: 900,
    color: '#F8FAFC',
    display: 'block',
  },
  statLbl: {
    fontSize: 9.5,
    fontWeight: 700,
    color: '#94A3B8',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  },
  searchInput: {
    width: '100%',
    boxSizing: 'border-box',
    padding: '9px 12px 9px 34px',
    borderRadius: 10,
    border: '1px solid rgba(148, 163, 184, 0.22)',
    fontSize: 12.5,
    outline: 'none',
    backgroundColor: 'rgba(7, 13, 25, 0.85)',
    color: '#F8FAFC',
  },
  driverList: {
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    maxHeight: 260,
    paddingRight: 2,
  },
  driverListItem: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '10px 12px',
    borderRadius: 12,
    border: '1px solid rgba(255, 255, 255, 0.09)',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
  driverListInfo: {
    display: 'flex',
    flexDirection: 'column',
    fontSize: 13,
    color: '#F8FAFC',
  },
  driverSubtext: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1,
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: '50%',
    flexShrink: 0,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 12,
    color: '#94A3B8',
    padding: '22px 8px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
  },
};
