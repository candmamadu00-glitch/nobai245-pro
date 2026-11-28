import * as Speech from 'expo-speech';
import { AudioModule } from 'expo-audio';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Vibration, Platform } from 'react-native';
import i18n from '../services/i18n';

export const STORAGE_PASSENGER_VOICE_LANG_KEY = '@nobai245:passenger_voice_lang';
export type PassengerVoiceLang = 'auto' | 'pt' | 'cri' | 'fr' | 'en' | 'es' | 'ru' | 'off';

let cachedPassengerVoiceLang: PassengerVoiceLang = 'auto';

AsyncStorage.getItem(STORAGE_PASSENGER_VOICE_LANG_KEY)
  .then((saved) => {
    if (saved) {
      cachedPassengerVoiceLang = (saved === 'gnb' ? 'cri' : saved) as PassengerVoiceLang;
    }
  })
  .catch(() => {});

export const getPassengerVoiceLang = async (): Promise<PassengerVoiceLang> => {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_PASSENGER_VOICE_LANG_KEY);
    if (saved) {
      cachedPassengerVoiceLang = (saved === 'gnb' ? 'cri' : saved) as PassengerVoiceLang;
    }
  } catch {}
  return cachedPassengerVoiceLang;
};

export const setPassengerVoiceLang = async (lang: PassengerVoiceLang): Promise<void> => {
  const normalized = (lang === ('gnb' as any) ? 'cri' : lang) as PassengerVoiceLang;
  cachedPassengerVoiceLang = normalized;
  try {
    await AsyncStorage.setItem(STORAGE_PASSENGER_VOICE_LANG_KEY, normalized);
  } catch {}
};

type SupportedVoiceCode = 'pt' | 'cri' | 'fr' | 'en' | 'es' | 'ru' | 'off';

const resolveSpeechLocale = (langCode?: string): { lang: SupportedVoiceCode; locale: string } => {
  const chosen = (langCode || cachedPassengerVoiceLang || 'auto').toLowerCase();
  if (chosen === 'off') return { lang: 'off', locale: 'pt-PT' };

  const raw = chosen === 'auto'
    ? String(i18n.language || 'pt').toLowerCase()
    : chosen;

  if (raw === 'cri' || raw === 'gnb') return { lang: 'cri', locale: 'pt-PT' };
  if (raw.startsWith('en')) return { lang: 'en', locale: 'en-US' };
  if (raw.startsWith('fr')) return { lang: 'fr', locale: 'fr-FR' };
  if (raw.startsWith('es')) return { lang: 'es', locale: 'es-ES' };
  if (raw.startsWith('ru')) return { lang: 'ru', locale: 'ru-RU' };
  return { lang: 'pt', locale: 'pt-PT' };
};

let lastSpokenMessage = { normalized: '', timestamp: 0 };
let isVoiceRecordingActive = false;

export const setVoiceRecordingLock = (active: boolean) => {
  isVoiceRecordingActive = active;
};

export const getVoiceRecordingLock = () => isVoiceRecordingActive;

export const speakText = async (
  text: string,
  stopPrevious: boolean = true,
  langOverride?: string,
  forceBypassDedupe: boolean = false
) => {
  if (!text || !text.trim()) return;

  const { lang, locale } = resolveSpeechLocale(langOverride);
  if (lang === 'off') return;

  const normalizedKey = `${lang}:${text.trim().toLowerCase()}`;
  const now = Date.now();
  if (!forceBypassDedupe && lastSpokenMessage.normalized === normalizedKey && (now - lastSpokenMessage.timestamp) < 12000) {
    return;
  }
  lastSpokenMessage = { normalized: normalizedKey, timestamp: now };

  if (isVoiceRecordingActive) return;

  try {
    if (typeof (AudioModule as any)?.setAudioModeAsync === 'function') {
      await (AudioModule as any).setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: false,
      });
    }
  } catch {}

  try {
    if (stopPrevious) {
      Speech.stop();
    }

    Speech.speak(text.trim(), {
      language: locale,
      pitch: 1.0,
      rate: lang === 'cri' ? 0.93 : 0.96,
    });
  } catch (error) {
    console.warn('⚠️ [ACESSIBILIDADE] Erro ao reproduzir áudio:', error);
  }
};

export const testPassengerVoiceSample = async (langCode: PassengerVoiceLang) => {
  const { lang } = resolveSpeechLocale(langCode);
  if (lang === 'off') return;

  const samples: Record<Exclude<SupportedVoiceCode, 'off'>, string> = {
    cri: 'Bon dia! Asistenti di vos di Nô Bai 245 sta ativadu na Kriol di Guiné-Bissau.',
    pt: 'Olá! O assistente de voz da Nô Bai 245 está ativado em Português.',
    fr: 'Bonjour ! L’assistant vocal Nô Bai 245 est activé en français.',
    en: 'Hello! The Nô Bai 245 voice assistant is enabled in English.',
    es: '¡Hola! El asistente de voz de Nô Bai 245 está activado en español.',
    ru: 'Здравствуйте! Голосовой помощник Nô Bai 245 включён на русском языке.',
  };

  await speakText(samples[lang], true, langCode, true);
};

export const stopSpeech = () => {
  try {
    Speech.stop();
  } catch {}
};

export const triggerHapticFeedback = (type: 'NEW_OFFER' | 'ARRIVED' | 'FINISHED' | 'CANCELLED' | 'BUTTON_PRESS') => {
  try {
    switch (type) {
      case 'NEW_OFFER':
        Vibration.vibrate([0, 400, 200, 400]);
        break;
      case 'ARRIVED':
        Vibration.vibrate([0, 250, 150, 250, 150, 250]);
        break;
      case 'FINISHED':
        Vibration.vibrate([0, 500]);
        break;
      case 'CANCELLED':
        Vibration.vibrate([0, 150, 100, 150]);
        break;
      case 'BUTTON_PRESS':
        if (Platform.OS === 'android') {
          Vibration.vibrate(40);
        }
        break;
    }
  } catch {}
};

export const speakRideStatusUpdate = (
  status: string,
  extraData?: {
    driverName?: string;
    carModel?: string;
    carColor?: string;
    plate?: string;
    price?: number;
    destination?: string;
    origin?: string;
    startOtp?: string;
    paymentMethod?: string;
    vehicleType?: string;
    serviceType?: string;
    enabled?: boolean;
    language?: string;
  }
) => {
  if (extraData?.enabled === false) return;
  const { lang } = resolveSpeechLocale(extraData?.language);
  if (lang === 'off') return;

  const vType = String(extraData?.vehicleType || '').toUpperCase();
  const sType = String(extraData?.serviceType || '').toUpperCase();
  const isMoto = vType.includes('MOTO');
  const isDelivery = sType.includes('ENTREGA') || sType.includes('DELIVERY') || vType.includes('ENTREGA');
  const spacedOtp = extraData?.startOtp ? extraData.startOtp.split('').join(' ') : '';
  const amount = extraData?.price && extraData.price > 0 ? Math.round(extraData.price) : 0;

  switch (status) {
    case 'queued':
      if (lang === 'cri') {
        speakText(`Bu viajen konfirmadu ku motorista ${extraData?.driverName || ''}. I sta kaba un entrega pertu i i ta bin panha-u logu.`, true, lang);
      } else if (lang === 'en') {
        speakText(`Your trip is confirmed with driver ${extraData?.driverName || ''}. They are completing a nearby drop-off and will head to you shortly.`, true, lang);
      } else if (lang === 'fr') {
        speakText(`Votre course est confirmée avec le chauffeur ${extraData?.driverName || ''}. Il termine une dépose à proximité et arrive vers vous.`, true, lang);
      } else if (lang === 'es') {
        speakText(`Tu viaje está confirmado con el conductor ${extraData?.driverName || ''}. Está terminando un viaje cercano y enseguida va hacia ti.`, true, lang);
      } else if (lang === 'ru') {
        speakText(`Ваша поездка подтверждена водителем ${extraData?.driverName || ''}. Он завершает заказ рядом и скоро подъедет к вам.`, true, lang);
      } else {
        speakText(`Sua viagem foi confirmada com o motorista ${extraData?.driverName || ''}. Ele está finalizando um desembarque próximo e seguirá para você em instantes.`, true, lang);
      }
      triggerHapticFeedback('NEW_OFFER');
      break;

    case 'accepted': {
      if (lang === 'cri') {
        const d = extraData?.driverName ? `ku motorista ${extraData.driverName}` : '';
        const c = extraData?.carModel ? `. Karu ${extraData.carModel} ${extraData?.carColor || ''}` : '';
        const p = extraData?.plate ? `, matrikula ${extraData.plate}` : '';
        speakText(`Viajen konfirmadu ${d}${c}${p}. Akompanha-l na mapa.`, true, lang);
      } else if (lang === 'en') {
        const d = extraData?.driverName ? `by driver ${extraData.driverName}` : '';
        const c = extraData?.carModel ? `. Vehicle ${extraData.carModel} ${extraData?.carColor || ''}` : '';
        const p = extraData?.plate ? `, license plate ${extraData.plate}` : '';
        speakText(`Ride confirmed ${d}${c}${p}. Track their arrival on the map.`, true, lang);
      } else if (lang === 'fr') {
        const d = extraData?.driverName ? `par le chauffeur ${extraData.driverName}` : '';
        const c = extraData?.carModel ? `. Véhicule ${extraData.carModel} ${extraData?.carColor || ''}` : '';
        const p = extraData?.plate ? `, immatriculation ${extraData.plate}` : '';
        speakText(`Course confirmée ${d}${c}${p}. Suivez son arrivée sur la carte.`, true, lang);
      } else if (lang === 'es') {
        const d = extraData?.driverName ? `por el conductor ${extraData.driverName}` : '';
        const c = extraData?.carModel ? `. Vehículo ${extraData.carModel} ${extraData?.carColor || ''}` : '';
        const p = extraData?.plate ? `, matrícula ${extraData.plate}` : '';
        speakText(`Viaje confirmado ${d}${c}${p}. Sigue su llegada en el mapa.`, true, lang);
      } else if (lang === 'ru') {
        const d = extraData?.driverName ? `водителем ${extraData.driverName}` : '';
        const c = extraData?.carModel ? `. Автомобиль ${extraData.carModel} ${extraData?.carColor || ''}` : '';
        const p = extraData?.plate ? `, номер ${extraData.plate}` : '';
        speakText(`Поездка подтверждена ${d}${c}${p}. Отслеживайте прибытие на карте.`, true, lang);
      } else {
        const d = extraData?.driverName ? `pelo motorista ${extraData.driverName}` : '';
        const c = extraData?.carModel ? `. Veículo ${extraData.carModel} ${extraData?.carColor || ''}` : '';
        const p = extraData?.plate ? `, matrícula ${extraData.plate}` : '';
        speakText(`Viagem confirmada ${d}${c}${p}. Acompanhe a chegada no mapa.`, true, lang);
      }
      triggerHapticFeedback('NEW_OFFER');
      break;
    }

    case 'arrived': {
      if (lang === 'cri') {
        const otpNotice = spacedOtp ? ` Mostra kodigu di siguransa ${spacedOtp} ora ku bu subi.` : '';
        speakText(`Bu motorista txiga dja na lugar di panha.${otpNotice}`, true, lang);
      } else if (lang === 'en') {
        const otpNotice = spacedOtp ? ` Please share security PIN ${spacedOtp} when boarding.` : '';
        speakText(`Your driver has arrived at the pickup point.${otpNotice}`, true, lang);
      } else if (lang === 'fr') {
        const otpNotice = spacedOtp ? ` Veuillez indiquer le code de sécurité ${spacedOtp} à l'embarquement.` : '';
        speakText(`Votre chauffeur est arrivé au point de prise en charge.${otpNotice}`, true, lang);
      } else if (lang === 'es') {
        const otpNotice = spacedOtp ? ` Indica el código PIN ${spacedOtp} al subir.` : '';
        speakText(`Tu conductor ha llegado al punto de recogida.${otpNotice}`, true, lang);
      } else if (lang === 'ru') {
        const otpNotice = spacedOtp ? ` Назовите водителю код безопасности ${spacedOtp} при посадке.` : '';
        speakText(`Ваш водитель прибыл к месту посадки.${otpNotice}`, true, lang);
      } else {
        const otpNotice = spacedOtp ? ` Informe o código de segurança ${spacedOtp} ao embarcar.` : '';
        speakText(`Seu motorista chegou ao ponto de embarque.${otpNotice}`, true, lang);
      }
      triggerHapticFeedback('ARRIVED');
      break;
    }

    case 'in_progress': {
      if (lang === 'cri') {
        const destNotice = extraData?.destination ? ` pa ${extraData.destination}` : '';
        const safetyNotice = isDelivery
          ? 'Bu enkomenda sta na kaminhu.'
          : isMoto
          ? 'Pa bu siguransa, pui kapaseti diritu. Bon viajen!'
          : 'Pa bu siguransa, fiksa sintu di siguransa. Bon viajen!';
        speakText(`${isDelivery ? 'Entrega' : 'Viajen'} kumesa${destNotice}. ${safetyNotice}`, true, lang);
      } else if (lang === 'en') {
        const destNotice = extraData?.destination ? ` to ${extraData.destination}` : '';
        const safetyNotice = isDelivery
          ? 'Your delivery is on the way.'
          : isMoto
          ? 'For your safety, please wear and fasten your helmet. Have a pleasant journey!'
          : 'For your safety, please fasten your seatbelt. Have a pleasant journey!';
        speakText(`${isDelivery ? 'Delivery' : 'Trip'} started${destNotice}. ${safetyNotice}`, true, lang);
      } else if (lang === 'fr') {
        const destNotice = extraData?.destination ? ` vers ${extraData.destination}` : '';
        const safetyNotice = isDelivery
          ? 'Votre livraison est en route.'
          : isMoto
          ? 'Pour votre sécurité, veuillez attacher votre casque. Bon voyage !'
          : 'Pour votre sécurité, veuillez attacher votre ceinture. Bon voyage !';
        speakText(`${isDelivery ? 'Livraison' : 'Course'} démarrée${destNotice}. ${safetyNotice}`, true, lang);
      } else if (lang === 'es') {
        const destNotice = extraData?.destination ? ` hacia ${extraData.destination}` : '';
        const safetyNotice = isDelivery
          ? 'Tu entrega está en camino.'
          : isMoto
          ? 'Por tu seguridad, abrocha tu casco. ¡Buen viaje!'
          : 'Por tu seguridad, abrocha tu cinturón de seguridad. ¡Buen viaje!';
        speakText(`${isDelivery ? 'Entrega' : 'Viaje'} iniciado${destNotice}. ${safetyNotice}`, true, lang);
      } else if (lang === 'ru') {
        const destNotice = extraData?.destination ? ` по направлению ${extraData.destination}` : '';
        const safetyNotice = isDelivery
          ? 'Ваша посылка уже в пути.'
          : isMoto
          ? 'В целях безопасности наденьте и застегните шлем. Приятной поездки!'
          : 'В целях безопасности пристегните ремень безопасности. Приятной поездки!';
        speakText(`${isDelivery ? 'Доставка' : 'Поездка'} началась${destNotice}. ${safetyNotice}`, true, lang);
      } else {
        const destNotice = extraData?.destination ? ` com destino a ${extraData.destination}` : '';
        const safetyNotice = isDelivery
          ? 'Sua encomenda já está a caminho do destino.'
          : isMoto
          ? 'Para sua segurança, utilize e afivele o capacete. Tenha uma excelente viagem!'
          : 'Para sua segurança, por favor afivele o cinto de segurança. Tenha uma excelente viagem!';
        speakText(`${isDelivery ? 'Entrega' : 'Viagem'} iniciada${destNotice}. ${safetyNotice}`, true, lang);
      }
      triggerHapticFeedback('BUTTON_PRESS');
      break;
    }

    case 'nearing_destination':
      if (lang === 'cri') {
        speakText('Nu sta pertu di txiga na distinu. Antis di sai di karu, djubi tudu bu kusas, telemovel ku karton.', true, lang);
      } else if (lang === 'en') {
        speakText('We are approaching your destination. Before exiting the vehicle, please check all your personal belongings.', true, lang);
      } else if (lang === 'fr') {
        speakText('Nous approchons de votre destination. Avant de quitter le véhicule, veuillez vérifier tous vos effets personnels.', true, lang);
      } else if (lang === 'es') {
        speakText('Nos estamos acercando a tu destino. Antes de bajar, revisa todas tus pertenencias personales.', true, lang);
      } else if (lang === 'ru') {
        speakText('Мы приближаемся к пункту назначения. Перед выходом проверьте свои личные вещи.', true, lang);
      } else {
        speakText('Estamos nos aproximando do seu destino. Antes de sair do veículo, por favor verifique todos os seus pertences pessoais, como celular, carteira e bolsas.', true, lang);
      }
      triggerHapticFeedback('BUTTON_PRESS');
      break;

    case 'completed': {
      if (lang === 'cri') {
        const priceText = amount > 0 ? ` Total di viajen i ${amount} franku CFA.` : '';
        speakText(`Bu txiga na bu distinu.${priceText} Obrigadu pa viaja ku Nô Bai 245.`, true, lang);
      } else if (lang === 'en') {
        const priceText = amount > 0 ? ` Total fare: ${amount} CFA francs.` : '';
        speakText(`You have arrived at your destination.${priceText} Thank you for riding with Nô Bai 245.`, true, lang);
      } else if (lang === 'fr') {
        const priceText = amount > 0 ? ` Montant total : ${amount} francs CFA.` : '';
        speakText(`Vous êtes arrivé à destination.${priceText} Merci d'avoir voyagé avec Nô Bai 245.`, true, lang);
      } else if (lang === 'es') {
        const priceText = amount > 0 ? ` Tarifa total: ${amount} francos CFA.` : '';
        speakText(`Has llegado a tu destino.${priceText} Gracias por viajar con Nô Bai 245.`, true, lang);
      } else if (lang === 'ru') {
        const priceText = amount > 0 ? ` Итоговая стоимость: ${amount} франков КФА.` : '';
        speakText(`Вы прибыли в пункт назначения.${priceText} Спасибо за поездку с Nô Bai 245.`, true, lang);
      } else {
        const priceText = amount > 0 ? ` Valor total da viagem: ${amount} francos CFA.` : '';
        speakText(`Você chegou ao seu destino.${priceText} Obrigado por viajar com a Nô Bai 245.`, true, lang);
      }
      triggerHapticFeedback('FINISHED');
      break;
    }

    case 'cancelled':
      if (lang === 'cri') {
        speakText('Atenson: Bu viajen foi kanseladu.', true, lang);
      } else if (lang === 'en') {
        speakText('Attention: Your trip has been cancelled.', true, lang);
      } else if (lang === 'fr') {
        speakText('Attention : Votre course a été annulée.', true, lang);
      } else if (lang === 'es') {
        speakText('Atención: Tu viaje ha sido cancelado.', true, lang);
      } else if (lang === 'ru') {
        speakText('Внимание: Ваша поездка была отменена.', true, lang);
      } else {
        speakText('Atenção: A sua viagem foi cancelada.', true, lang);
      }
      triggerHapticFeedback('CANCELLED');
      break;
  }
};
