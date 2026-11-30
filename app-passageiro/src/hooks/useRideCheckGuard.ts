import { useEffect, useRef, useState, useCallback } from 'react';
import * as Haptics from 'expo-haptics';
import { api } from '../services/api';

export type RideCheckTriggerReason = 'RIDECHECK_DEVIATION' | 'RIDECHECK_STOP';

interface SafetyConfig {
  rideCheckEnabled: boolean;
  rideCheckDeviationMeters: number;
  rideCheckStopMinutes: number;
  rideCheckEscalationSec: number;
}

interface UseRideCheckGuardParams {
  role: 'PASSENGER' | 'DRIVER';
  isActive: boolean;
  rideId: string | null;
  currentCoords: { latitude: number; longitude: number } | null;
  routeCoords?: number[][] | null;
  onAutoEscalated?: (reason: RideCheckTriggerReason) => void;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function distanceToPolylineMeters(
  lat: number,
  lng: number,
  coords?: number[][] | null
): number | null {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  let minDist = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const d = haversineMeters(lat, lng, Number(pt[1]), Number(pt[0]));
    if (d < minDist) minDist = d;
  }
  return Number.isFinite(minDist) ? minDist : null;
}

export function useRideCheckGuard({
  role,
  isActive,
  rideId,
  currentCoords,
  routeCoords,
  onAutoEscalated,
}: UseRideCheckGuardParams) {
  const [config, setConfig] = useState<SafetyConfig>({
    rideCheckEnabled: true,
    rideCheckDeviationMeters: 450,
    rideCheckStopMinutes: 3,
    rideCheckEscalationSec: 45,
  });

  const [alertVisible, setAlertVisible] = useState(false);
  const [triggerReason, setTriggerReason] = useState<RideCheckTriggerReason>('RIDECHECK_DEVIATION');
  const [secondsLeft, setSecondsLeft] = useState(45);

  const deviationStrikesRef = useRef(0);
  const stationaryAnchorRef = useRef<{ lat: number; lng: number; since: number } | null>(null);
  const cooldownUntilRef = useRef<number>(0);
  const escalatedForAlertRef = useRef<boolean>(false);
  const latestCoordsRef = useRef(currentCoords);
  latestCoordsRef.current = currentCoords;

  const endpointPrefix = role === 'PASSENGER' ? '/passengers' : '/drivers';

  useEffect(() => {
    let mounted = true;
    api
      .get(`${endpointPrefix}/safety-config`)
      .then((res) => {
        if (mounted && res.data?.config) {
          setConfig({
            rideCheckEnabled: res.data.config.rideCheckEnabled !== false,
            rideCheckDeviationMeters: Number(res.data.config.rideCheckDeviationMeters || 450),
            rideCheckStopMinutes: Number(res.data.config.rideCheckStopMinutes || 3),
            rideCheckEscalationSec: Number(res.data.config.rideCheckEscalationSec || 45),
          });
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [endpointPrefix]);

  useEffect(() => {
    if (!isActive || !rideId) {
      setAlertVisible(false);
      deviationStrikesRef.current = 0;
      stationaryAnchorRef.current = null;
      escalatedForAlertRef.current = false;
    }
  }, [isActive, rideId]);

  const openRideCheckPrompt = useCallback(
    (reason: RideCheckTriggerReason) => {
      if (alertVisible || Date.now() < cooldownUntilRef.current) return;
      escalatedForAlertRef.current = false;
      setTriggerReason(reason);
      setSecondsLeft(config.rideCheckEscalationSec || 45);
      setAlertVisible(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    },
    [alertVisible, config.rideCheckEscalationSec]
  );

  useEffect(() => {
    if (!isActive || !rideId || !config.rideCheckEnabled || !currentCoords) return;
    if (alertVisible || Date.now() < cooldownUntilRef.current) return;

    const { latitude, longitude } = currentCoords;
    if (!latitude || !longitude) return;

    // 1. Checagem de desvio de rota
    const distFromRoute = distanceToPolylineMeters(latitude, longitude, routeCoords);
    if (distFromRoute !== null && distFromRoute > config.rideCheckDeviationMeters) {
      deviationStrikesRef.current += 1;
      if (deviationStrikesRef.current >= 2) {
        deviationStrikesRef.current = 0;
        openRideCheckPrompt('RIDECHECK_DEVIATION');
        return;
      }
    } else {
      deviationStrikesRef.current = 0;
    }

    // 2. Checagem de parada prolongada na via
    const now = Date.now();
    const anchor = stationaryAnchorRef.current;
    if (!anchor) {
      stationaryAnchorRef.current = { lat: latitude, lng: longitude, since: now };
    } else {
      const movedMeters = haversineMeters(anchor.lat, anchor.lng, latitude, longitude);
      if (movedMeters > 40) {
        stationaryAnchorRef.current = { lat: latitude, lng: longitude, since: now };
      } else {
        const stoppedMs = now - anchor.since;
        if (stoppedMs >= config.rideCheckStopMinutes * 60 * 1000) {
          stationaryAnchorRef.current = { lat: latitude, lng: longitude, since: now };
          openRideCheckPrompt('RIDECHECK_STOP');
        }
      }
    }
  }, [
    isActive,
    rideId,
    config,
    currentCoords,
    routeCoords,
    alertVisible,
    openRideCheckPrompt,
  ]);

  const sendEscalationReport = useCallback(
    async (alertType: 'RIDECHECK_DEVIATION' | 'RIDECHECK_STOP' | 'RIDECHECK_UNANSWERED', detailsText: string) => {
      if (escalatedForAlertRef.current) return;
      escalatedForAlertRef.current = true;
      const coords = latestCoordsRef.current;
      try {
        await api.post(`${endpointPrefix}/ridecheck`, {
          rideId,
          alertType,
          latitude: coords?.latitude || 0,
          longitude: coords?.longitude || 0,
          details: detailsText,
        });
      } catch {}
    },
    [endpointPrefix, rideId]
  );

  // Contagem regressiva de 45s quando o alerta estiver visível
  useEffect(() => {
    if (!alertVisible) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setAlertVisible(false);
          cooldownUntilRef.current = Date.now() + 3 * 60 * 1000;
          const desc =
            triggerReason === 'RIDECHECK_DEVIATION'
              ? 'Usuário não respondeu ao RideCheck após desvio de rota detectado.'
              : 'Usuário não respondeu ao RideCheck após parada prolongada na via.';
          sendEscalationReport('RIDECHECK_UNANSWERED', desc);
          if (onAutoEscalated) onAutoEscalated(triggerReason);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [alertVisible, triggerReason, sendEscalationReport, onAutoEscalated]);

  const confirmAllGood = useCallback(() => {
    setAlertVisible(false);
    deviationStrikesRef.current = 0;
    stationaryAnchorRef.current = null;
    cooldownUntilRef.current = Date.now() + 4 * 60 * 1000;
  }, []);

  const requestImmediateHelp = useCallback(() => {
    setAlertVisible(false);
    cooldownUntilRef.current = Date.now() + 2 * 60 * 1000;
    const desc =
      triggerReason === 'RIDECHECK_DEVIATION'
        ? 'Usuário solicitou ajuda imediata durante alerta RideCheck de desvio de rota.'
        : 'Usuário solicitou ajuda imediata durante alerta RideCheck de parada prolongada.';
    sendEscalationReport(triggerReason, desc);
    if (onAutoEscalated) onAutoEscalated(triggerReason);
  }, [triggerReason, sendEscalationReport, onAutoEscalated]);

  return {
    rideCheckVisible: alertVisible,
    rideCheckReason: triggerReason,
    rideCheckSecondsLeft: secondsLeft,
    confirmAllGood,
    requestImmediateHelp,
  };
}