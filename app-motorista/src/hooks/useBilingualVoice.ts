import { useCallback, useRef } from 'react';
import { createAudioPlayer, setAudioModeAsync, setIsAudioActiveAsync } from 'expo-audio';
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';
import i18n from '../services/i18n';

export const STORAGE_VOICE_MODE_KEY = '@nobai245:driver_voice_mode';
export type VoiceMode = 'AUTO' | 'BOTH' | 'CRI' | 'PT' | 'FR' | 'EN' | 'ES' | 'RU' | 'OFF';

const CREOLE_AUDIO_MAP: Record<string, any> = {
  turn_left: require('../../assets/audio/crioulo/turn_left.mp3'),
  turn_right: require('../../assets/audio/crioulo/turn_right.mp3'),
  go_straight: require('../../assets/audio/crioulo/go_straight.mp3'),
  in_100m: require('../../assets/audio/crioulo/in_100m.mp3'),
  arrived_pickup: require('../../assets/audio/crioulo/arrived_pickup.mp3'),
  arrived_dest: require('../../assets/audio/crioulo/arrived_dest.mp3'),
  new_ride: require('../../assets/audio/crioulo/new_ride.mp3'),
};

function resolveCreoleAsset(actionKey: string, text: string) {
  if (CREOLE_AUDIO_MAP[actionKey]) {
    return CREOLE_AUDIO_MAP[actionKey];
  }

  const normalized = (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (normalized.includes('esquerda') || normalized.includes('skerda')) {
    return CREOLE_AUDIO_MAP.turn_left;
  }
  if (normalized.includes('direita') || normalized.includes('direta')) {
    return CREOLE_AUDIO_MAP.turn_right;
  }
  if (normalized.includes('100m') || normalized.includes('100 metros') || normalized.includes('cem metros')) {
    return CREOLE_AUDIO_MAP.in_100m;
  }
  if (normalized.includes('passageiro') || normalized.includes('embarque') || normalized.includes('buscar')) {
    return CREOLE_AUDIO_MAP.arrived_pickup;
  }
  if (normalized.includes('destino') || normalized.includes('distinu') || normalized.includes('tchega')) {
    return CREOLE_AUDIO_MAP.arrived_dest;
  }
  if (normalized.includes('frente') || normalized.includes('reto') || normalized.includes('siga') || normalized.includes('continue')) {
    return CREOLE_AUDIO_MAP.go_straight;
  }

  return null;
}

const ACTION_PHRASES: Record<string, Record<'CRI' | 'FR' | 'EN' | 'ES' | 'RU', string>> = {
  new_ride: {
    CRI: 'Nova kurida atxadu na Nô Bai 245.',
    FR: 'Nouvelle course trouvée sur Nô Bai 245.',
    EN: 'New ride request found on Nô Bai 245.',
    ES: 'Nuevo viaje encontrado en Nô Bai 245.',
    RU: 'Найден новый заказ в Nô Bai 245.',
  },
  turn_left: {
    CRI: 'Bira na skerda.',
    FR: 'Tournez à gauche.',
    EN: 'Turn left.',
    ES: 'Gire a la izquierda.',
    RU: 'Поверните налево.',
  },
  turn_right: {
    CRI: 'Bira na direta.',
    FR: 'Tournez à droite.',
    EN: 'Turn right.',
    ES: 'Gire a la derecha.',
    RU: 'Поверните направо.',
  },
  go_straight: {
    CRI: 'Sigi diritu na kaminhu.',
    FR: 'Continuez tout droit sur l’itinéraire.',
    EN: 'Continue straight along the route.',
    ES: 'Continúe recto por la ruta.',
    RU: 'Двигайтесь прямо по маршруту.',
  },
  in_100m: {
    CRI: 'Na sen metru, prepara pa bira.',
    FR: 'Dans cent mètres, préparez-vous à tourner.',
    EN: 'In one hundred meters, prepare to turn.',
    ES: 'En cien metros, prepárese para girar.',
    RU: 'Через сто метров приготовьтесь к повороту.',
  },
  arrived_pickup: {
    CRI: 'Bu txiga na lugar di panha pasajeru.',
    FR: 'Vous êtes arrivé au point de prise en charge.',
    EN: 'You have arrived at the pickup point.',
    ES: 'Ha llegado al punto de recogida.',
    RU: 'Вы прибыли к месту посадки пассажира.',
  },
  arrived_dest: {
    CRI: 'Bu txiga na distinu final.',
    FR: 'Vous êtes arrivé à destination.',
    EN: 'You have arrived at the destination.',
    ES: 'Ha llegado a su destino.',
    RU: 'Вы прибыли в пункт назначения.',
  },
};

function translateGuidanceText(actionKey: string, ptText: string, target: 'CRI' | 'FR' | 'EN' | 'ES' | 'RU'): string {
  if (ACTION_PHRASES[actionKey]?.[target]) {
    return ACTION_PHRASES[actionKey][target];
  }

  const norm = (ptText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (norm.includes('nova viagem')) return ACTION_PHRASES.new_ride[target];
  if (norm.includes('esquerda')) return ACTION_PHRASES.turn_left[target];
  if (norm.includes('direita')) return ACTION_PHRASES.turn_right[target];
  if (norm.includes('100m') || norm.includes('100 metros')) return ACTION_PHRASES.in_100m[target];
  if (norm.includes('embarque') || norm.includes('buscar')) return ACTION_PHRASES.arrived_pickup[target];
  if (norm.includes('destino')) return ACTION_PHRASES.arrived_dest[target];
  if (norm.includes('siga') || norm.includes('frente') || norm.includes('rota')) return ACTION_PHRASES.go_straight[target];

  return ptText;
}

function resolveEffectiveMode(mode: VoiceMode): Exclude<VoiceMode, 'AUTO'> {
  if (mode !== 'AUTO') return mode;
  const appLang = String(i18n.language || 'pt').toLowerCase();
  if (appLang === 'cri' || appLang === 'gnb') return 'CRI';
  if (appLang.startsWith('fr')) return 'FR';
  if (appLang.startsWith('en')) return 'EN';
  if (appLang.startsWith('es')) return 'ES';
  if (appLang.startsWith('ru')) return 'RU';
  return 'PT';
}

const SPEECH_LOCALE_BY_MODE: Record<'PT' | 'CRI' | 'FR' | 'EN' | 'ES' | 'RU', string> = {
  PT: 'pt-PT',
  CRI: 'pt-PT',
  FR: 'fr-FR',
  EN: 'en-US',
  ES: 'es-ES',
  RU: 'ru-RU',
};

async function ensurePlaybackAudioMode() {
  try {
    await setIsAudioActiveAsync(true).catch(() => {});
    await setAudioModeAsync({
      playsInSilentMode: true,
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
      interruptionMode: 'mixWithOthers',
    });
  } catch {}
}

export function useBilingualVoice() {
  const playerRef = useRef<any>(null);
  const lastSpokenRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });
  const spokenKeysRef = useRef(new Map() as Map<string, number>);
  const sessionTokenRef = useRef<number>(0);

  const stopVoice = useCallback(() => {
    sessionTokenRef.current += 1;
    try { Speech.stop(); } catch {}
    if (playerRef.current) {
      try { playerRef.current.pause(); } catch {}
      try { playerRef.current.remove?.(); } catch {}
      playerRef.current = null;
    }
  }, []);

  const resetVoiceHistory = useCallback(() => {
    spokenKeysRef.current.clear();
    lastSpokenRef.current = { text: '', time: 0 };
  }, []);

  const speakInstruction = useCallback(async (
    actionKey: string,
    ptText: string,
    forcedMode?: VoiceMode,
    dedupeKey?: string
  ) => {
    try {
      const cleanText = (ptText || '').trim();
      if (!cleanText) return;

      const now = Date.now();

      if (dedupeKey && !forcedMode) {
        const prevTime = spokenKeysRef.current.get(dedupeKey);
        if (prevTime && (now - prevTime) < 120000) {
          return;
        }
      }

      const normalizedCompare = `${forcedMode || ''}:${cleanText.toLowerCase()}`;
      if (!forcedMode && lastSpokenRef.current.text === normalizedCompare && (now - lastSpokenRef.current.time) < 25000) {
        return;
      }

      const savedMode = (await AsyncStorage.getItem(STORAGE_VOICE_MODE_KEY)) as VoiceMode;
      const rawMode = forcedMode || savedMode || 'AUTO';
      const mode = resolveEffectiveMode(rawMode);

      if (mode === 'OFF') return;

      if (dedupeKey) {
        spokenKeysRef.current.set(dedupeKey, now);
      }
      lastSpokenRef.current = { text: normalizedCompare, time: now };

      stopVoice();
      const currentToken = sessionTokenRef.current;

      await ensurePlaybackAudioMode();
      if (sessionTokenRef.current !== currentToken) return;

      const playCreoleMp3OrTts = async () => {
        if (sessionTokenRef.current !== currentToken) return;
        const asset = resolveCreoleAsset(actionKey, cleanText);
        if (asset) {
          try {
            await ensurePlaybackAudioMode();
            if (sessionTokenRef.current !== currentToken) return;
            const player = createAudioPlayer(asset);
            playerRef.current = player;
            player.play();
            return;
          } catch (errMp3) {
            console.warn('⚠️ [VOZ LOG] Erro ao tocar MP3 Kriol, usando TTS:', errMp3);
          }
        }
        const kriolPhrase = translateGuidanceText(actionKey, cleanText, 'CRI');
        Speech.speak(kriolPhrase, { language: 'pt-PT', rate: 0.94, pitch: 1.0 });
      };

      if (mode === 'PT') {
        Speech.speak(cleanText, { language: 'pt-PT', rate: 0.98, pitch: 1.0 });
        return;
      }

      if (mode === 'CRI') {
        await playCreoleMp3OrTts();
        return;
      }

      if (mode === 'FR' || mode === 'EN' || mode === 'ES' || mode === 'RU') {
        const localizedPhrase = translateGuidanceText(actionKey, cleanText, mode);
        Speech.speak(localizedPhrase, {
          language: SPEECH_LOCALE_BY_MODE[mode],
          rate: 0.98,
          pitch: 1.0,
        });
        return;
      }

      if (mode === 'BOTH') {
        let creoleTriggered = false;
        const triggerCreoleOnce = () => {
          if (creoleTriggered) return;
          creoleTriggered = true;
          if (sessionTokenRef.current === currentToken) {
            playCreoleMp3OrTts();
          }
        };
        const fallbackTimer = setTimeout(triggerCreoleOnce, Math.min(4800, Math.max(1800, cleanText.length * 65)));
        Speech.speak(cleanText, {
          language: 'pt-PT',
          rate: 1.0,
          pitch: 1.0,
          onDone: () => {
            clearTimeout(fallbackTimer);
            triggerCreoleOnce();
          },
          onError: () => {
            clearTimeout(fallbackTimer);
            triggerCreoleOnce();
          },
        });
      }
    } catch (err) {
      console.warn('⚠️ [VOZ LOG] Erro na voz:', err);
    }
  }, [stopVoice]);

  return { speakInstruction, resetVoiceHistory, stopVoice };
}
