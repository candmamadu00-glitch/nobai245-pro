import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Send,
  X,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  AlertTriangle,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Radio,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import {
  sendAssistantMessage,
  executeAssistantAction,
} from '../services/api';
import type { ProposedAssistantAction } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  proposedAction?: ProposedAssistantAction;
  actionStatus?: 'PENDING' | 'EXECUTING' | 'DONE' | 'CANCELLED';
}

type VoiceStage = 'IDLE' | 'LISTENING' | 'THINKING' | 'SPEAKING' | 'PAUSED';

const QUICK_PROMPTS = [
  'Resumo operacional de hoje',
  'Motoristas pendentes',
  'Auditoria Mobile Money',
  'Saldos negativos',
  'Status testes Google Play',
];

function cleanTextForSpeech(text: string): string {
  return text
    .replace(/\*\*/g, '')
    .replace(/[`#_>•]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function AdminCopilotWidget() {
  const { admin } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'STUDIO' | 'CHAT'>('STUDIO');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  // Estados do Estudio de Voz Continuo
  const [voiceStage, setVoiceStage] = useState<VoiceStage>('IDLE');
  const [continuousVoice, setContinuousVoice] = useState(true);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [audioBars, setAudioBars] = useState<number[]>(new Array(18).fill(18));

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text:
        `Olá, **${admin?.name || 'Administrador'}**! Estou pronto em modo de voz ao vivo.\n\n` +
        `Pode falar naturalmente comigo sobre corridas de hoje, motoristas pendentes, Mobile Money, saldos negativos ou testes da Google Play.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const isOpenRef = useRef(isOpen);
  const continuousVoiceRef = useRef(continuousVoice);
  const voiceStageRef = useRef<VoiceStage>(voiceStage);
  const messagesRef = useRef<ChatMessage[]>(messages);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    continuousVoiceRef.current = continuousVoice;
  }, [continuousVoice]);

  useEffect(() => {
    voiceStageRef.current = voiceStage;
  }, [voiceStage]);

  useEffect(() => {
    messagesRef.current = messages;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen, viewMode]);

  const stopAudioVisualizer = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const stopRecognition = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
  }, []);

  const stopAllVoice = useCallback(() => {
    stopRecognition();
    stopAudioVisualizer();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setInterimTranscript('');
    setVoiceStage('IDLE');
  }, [stopAudioVisualizer, stopRecognition]);

  // Animacao de ondas enquanto o Copiloto fala
  useEffect(() => {
    if (voiceStage !== 'SPEAKING') return;
    const timer = window.setInterval(() => {
      setAudioBars(
        Array.from({ length: 18 }, (_, i) => {
          const centerBoost = 1 - Math.abs(i - 8.5) / 10;
          return Math.round(20 + Math.random() * 75 * Math.max(0.35, centerBoost));
        })
      );
    }, 110);
    return () => window.clearInterval(timer);
  }, [voiceStage]);

  const startMicVisualizer = useCallback(async () => {
    try {
      stopAudioVisualizer();
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (voiceStageRef.current !== 'LISTENING') return;
        analyser.getByteFrequencyData(dataArray);
        const bars: number[] = [];
        for (let i = 0; i < 18; i++) {
          const val = dataArray[i % dataArray.length] || 0;
          const scaled = Math.max(14, Math.min(96, Math.round((val / 255) * 100)));
          bars.push(scaled);
        }
        setAudioBars(bars);
        animFrameRef.current = requestAnimationFrame(tick);
      };
      animFrameRef.current = requestAnimationFrame(tick);
    } catch {
      // Fallback visual suave se getUserMedia nao estiver disponivel
    }
  }, [stopAudioVisualizer]);

  const startListeningLoopRef = useRef<() => void>(() => {});

  const speakResponse = useCallback(
    (rawText: string) => {
      if (voiceMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        if (isOpenRef.current && continuousVoiceRef.current) {
          startListeningLoopRef.current();
        } else {
          setVoiceStage('PAUSED');
        }
        return;
      }

      stopRecognition();
      stopAudioVisualizer();
      window.speechSynthesis.cancel();

      const spoken = cleanTextForSpeech(rawText);
      if (!spoken) {
        if (isOpenRef.current && continuousVoiceRef.current) {
          startListeningLoopRef.current();
        }
        return;
      }

      const utterance = new SpeechSynthesisUtterance(spoken);
      const voices = window.speechSynthesis.getVoices();
      const ptVoice =
        voices.find((v) => /pt-PT|pt-BR|portugu/i.test(v.lang) && /natural|google|microsoft|neural/i.test(v.name)) ||
        voices.find((v) => /pt/i.test(v.lang));
      if (ptVoice) {
        utterance.voice = ptVoice;
        utterance.lang = ptVoice.lang;
      } else {
        utterance.lang = 'pt-PT';
      }
      utterance.rate = 1.03;
      utterance.pitch = 1.0;

      utterance.onstart = () => {
        setVoiceStage('SPEAKING');
      };

      utterance.onend = () => {
        setAudioBars(new Array(18).fill(16));
        if (isOpenRef.current && continuousVoiceRef.current) {
          startListeningLoopRef.current();
        } else {
          setVoiceStage('PAUSED');
        }
      };

      utterance.onerror = () => {
        setAudioBars(new Array(18).fill(16));
        if (isOpenRef.current && continuousVoiceRef.current) {
          startListeningLoopRef.current();
        } else {
          setVoiceStage('PAUSED');
        }
      };

      setVoiceStage('SPEAKING');
      window.speechSynthesis.speak(utterance);
    },
    [stopAudioVisualizer, stopRecognition, voiceMuted]
  );

  const handleConfirmAction = useCallback(
    async (msgId: string, action: ProposedAssistantAction, fromVoice = false) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, actionStatus: 'EXECUTING' } : m))
      );

      try {
        const result = await executeAssistantAction(action.type, action.payload);
        setMessages((prev) => [
          ...prev.map((m) => (m.id === msgId ? { ...m, actionStatus: 'DONE' as const } : m)),
          {
            id: `exec_${Date.now()}`,
            sender: 'assistant',
            text: result.message,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        if (fromVoice || continuousVoiceRef.current) {
          speakResponse(result.message);
        }
      } catch (err: any) {
        const errorDetail = err?.response?.data?.error || 'Falha ao executar ação.';
        setMessages((prev) => [
          ...prev.map((m) => (m.id === msgId ? { ...m, actionStatus: 'PENDING' as const } : m)),
          {
            id: `exec_err_${Date.now()}`,
            sender: 'assistant',
            text: `⚠️ ${errorDetail}`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        if (fromVoice || continuousVoiceRef.current) {
          speakResponse(errorDetail);
        }
      }
    },
    [speakResponse]
  );

  const handleCancelAction = useCallback(
    (msgId: string, fromVoice = false) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, actionStatus: 'CANCELLED' } : m))
      );
      if (fromVoice) {
        speakResponse('Ação cancelada. Como posso ajudar agora?');
      }
    },
    [speakResponse]
  );

  const handleSend = useCallback(
    async (customText?: string, fromVoice = false) => {
      const text = (customText ?? input).trim();
      if (!text || sending) return;

      // Suporte a confirmacao ou cancelamento por voz de acao pendente
      if (fromVoice) {
        const pendingMsg = [...messagesRef.current]
          .reverse()
          .find((m) => m.proposedAction && m.actionStatus === 'PENDING');

        if (pendingMsg?.proposedAction) {
          const normalized = text.toLowerCase();
          if (/^(confirmar|confirma|sim|pode confirmar|executar|autorizar)\b/.test(normalized)) {
            setMessages((prev) => [
              ...prev,
              {
                id: `u_${Date.now()}`,
                sender: 'user',
                text: `🎙️ "${text}"`,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              },
            ]);
            await handleConfirmAction(pendingMsg.id, pendingMsg.proposedAction, true);
            return;
          }
          if (/^(cancelar|cancela|não|nao|abortar)\b/.test(normalized)) {
            setMessages((prev) => [
              ...prev,
              {
                id: `u_${Date.now()}`,
                sender: 'user',
                text: `🎙️ "${text}"`,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              },
            ]);
            handleCancelAction(pendingMsg.id, true);
            return;
          }
        }
      }

      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        sender: 'user',
        text: fromVoice ? `🎙️ ${text}` : text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, userMsg]);
      if (!customText) setInput('');
      setSending(true);
      setVoiceStage('THINKING');
      setAudioBars(new Array(18).fill(24));

      try {
        const resp = await sendAssistantMessage(text);
        const botMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          sender: 'assistant',
          text: resp.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          proposedAction: resp.proposedAction,
          actionStatus: resp.proposedAction ? 'PENDING' : undefined,
        };
        setMessages((prev) => [...prev, botMsg]);

        if (fromVoice || continuousVoiceRef.current) {
          speakResponse(resp.reply);
        } else {
          setVoiceStage('PAUSED');
        }
      } catch (err: any) {
        const errorDetail = err?.response?.data?.error || 'Não foi possível conectar ao Copiloto agora.';
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            sender: 'assistant',
            text: `⚠️ ${errorDetail}`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        if (fromVoice || continuousVoiceRef.current) {
          speakResponse(errorDetail);
        } else {
          setVoiceStage('PAUSED');
        }
      } finally {
        setSending(false);
      }
    },
    [handleCancelAction, handleConfirmAction, input, sending, speakResponse]
  );

  const startListeningLoop = useCallback(() => {
    if (!isOpenRef.current || !continuousVoiceRef.current) {
      setVoiceStage('PAUSED');
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceError('Seu navegador não suporta reconhecimento de voz. Use Google Chrome ou Edge.');
      setVoiceStage('PAUSED');
      return;
    }

    stopRecognition();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    setVoiceError(null);
    setInterimTranscript('');
    setVoiceStage('LISTENING');
    startMicVisualizer();

    const recognition = new SpeechRec();
    recognition.lang = 'pt-PT';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalCaptured = '';

    recognition.onresult = (event: any) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finalCaptured += res[0].transcript;
        } else {
          interim += res[0].transcript;
        }
      }
      setInterimTranscript((finalCaptured || interim).trim());
    };

    recognition.onerror = (event: any) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setVoiceError('Permissão do microfone bloqueada no navegador. Libere o cadeado ao lado da URL.');
        setContinuousVoice(false);
        stopAudioVisualizer();
        setVoiceStage('PAUSED');
      }
    };

    recognition.onend = () => {
      stopAudioVisualizer();
      const spokenText = finalCaptured.trim();
      setInterimTranscript('');

      if (spokenText) {
        handleSend(spokenText, true);
        return;
      }

      // Silencio sem fala: reinicia escuta continua suavemente se ainda estiver aberto
      if (isOpenRef.current && continuousVoiceRef.current && voiceStageRef.current === 'LISTENING') {
        window.setTimeout(() => {
          if (isOpenRef.current && continuousVoiceRef.current && voiceStageRef.current === 'LISTENING') {
            startListeningLoopRef.current();
          }
        }, 350);
      } else {
        setVoiceStage('PAUSED');
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setVoiceStage('PAUSED');
    }
  }, [handleSend, startMicVisualizer, stopAudioVisualizer, stopRecognition]);

  useEffect(() => {
    startListeningLoopRef.current = startListeningLoop;
  }, [startListeningLoop]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
    return () => {
      stopAllVoice();
    };
  }, [stopAllVoice]);

  const handleOpenStudio = () => {
    setIsOpen(true);
    setViewMode('STUDIO');
    setContinuousVoice(true);
    continuousVoiceRef.current = true;
    isOpenRef.current = true;
    window.setTimeout(() => {
      startListeningLoop();
    }, 150);
  };

  const handleClosePanel = () => {
    setIsOpen(false);
    stopAllVoice();
  };

  const toggleMicPause = () => {
    if (voiceStage === 'LISTENING' || voiceStage === 'SPEAKING') {
      setContinuousVoice(false);
      continuousVoiceRef.current = false;
      stopAllVoice();
      setVoiceStage('PAUSED');
    } else {
      setContinuousVoice(true);
      continuousVoiceRef.current = true;
      startListeningLoop();
    }
  };

  const renderFormattedText = (raw: string) => {
    return raw.split('\n').map((line, idx) => {
      const parts = line.split(/(\*\*.*?\*\*)/g).map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return <strong key={i}>{part.slice(2, -2)}</strong>;
        }
        return <span key={i}>{part}</span>;
      });
      return (
        <div key={idx} style={{ minHeight: line.trim() ? 'auto' : '6px', lineHeight: 1.45 }}>
          {parts}
        </div>
      );
    });
  };

  const latestAssistantMsg = [...messages].reverse().find((m) => m.sender === 'assistant');

  return (
    <>
      <style>{`
        @keyframes copilotPulseRing {
          0% { transform: scale(0.95); opacity: 0.75; }
          50% { transform: scale(1.14); opacity: 0.22; }
          100% { transform: scale(0.95); opacity: 0.75; }
        }
        @keyframes copilotSpinSlow {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes copilotRecBlink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.25; }
        }
      `}</style>

      {/* BOTAO FLUTUANTE DE ABERTURA POR VOZ */}
      {!isOpen && (
        <button
          type="button"
          onClick={handleOpenStudio}
          title="Conversar por voz com o Copiloto Administrativo Nô Bai 245"
          style={{
            position: 'fixed',
            right: '22px',
            bottom: '22px',
            zIndex: 9990,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            background: 'linear-gradient(135deg, #0b1d33 0%, #059669 100%)',
            color: '#ffffff',
            border: '1px solid rgba(52, 211, 153, 0.45)',
            borderRadius: '999px',
            padding: '13px 20px',
            fontSize: '13px',
            fontWeight: 800,
            boxShadow: '0 12px 30px rgba(5, 150, 105, 0.35)',
            cursor: 'pointer',
          }}
        >
          <span
            style={{
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              backgroundColor: '#34d399',
              animation: 'copilotRecBlink 1.4s infinite',
            }}
          />
          <Mic size={18} />
          <span>Falar com Copiloto</span>
        </button>
      )}

      {/* ESTUDIO DE VOZ E COMANDO DO COPILOTO */}
      {isOpen && (
        <div
          style={{
            position: 'fixed',
            right: '20px',
            bottom: '20px',
            width: '430px',
            maxWidth: 'calc(100vw - 28px)',
            height: '640px',
            maxHeight: 'calc(100vh - 36px)',
            backgroundColor: '#0b192c',
            borderRadius: '18px',
            boxShadow: '0 24px 60px rgba(2, 6, 23, 0.55)',
            border: '1px solid rgba(56, 189, 248, 0.24)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            zIndex: 9995,
          }}
        >
          {/* CABECALHO ESTUDIO */}
          <div
            style={{
              background: 'linear-gradient(135deg, #091526 0%, #102a49 100%)',
              color: '#ffffff',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
              <div
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(16, 185, 129, 0.18)',
                  border: '1px solid rgba(52, 211, 153, 0.45)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#34d399',
                }}
              >
                <Sparkles size={17} />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: '13.5px', letterSpacing: '0.2px' }}>
                  Copiloto Nô Bai 245
                </div>
                <div style={{ fontSize: '10.5px', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: '50%',
                      backgroundColor:
                        voiceStage === 'LISTENING'
                          ? '#10b981'
                          : voiceStage === 'SPEAKING'
                          ? '#38bdf8'
                          : voiceStage === 'THINKING'
                          ? '#f59e0b'
                          : '#64748b',
                      animation: voiceStage !== 'PAUSED' && voiceStage !== 'IDLE' ? 'copilotRecBlink 1.1s infinite' : 'none',
                    }}
                  />
                  <span>
                    {voiceStage === 'LISTENING' && 'AO VIVO • OUVINDO VOCÊ'}
                    {voiceStage === 'SPEAKING' && 'AO VIVO • COPILOTO FALANDO'}
                    {voiceStage === 'THINKING' && 'PROCESSANDO OPERAÇÃO...'}
                    {(voiceStage === 'PAUSED' || voiceStage === 'IDLE') && 'MICROFONE EM ESPERA'}
                  </span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                onClick={() => setViewMode((v) => (v === 'STUDIO' ? 'CHAT' : 'STUDIO'))}
                title={viewMode === 'STUDIO' ? 'Ver histórico completo' : 'Voltar ao Estúdio de Voz'}
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  color: '#e2e8f0',
                  borderRadius: '8px',
                  padding: '5px 9px',
                  fontSize: '11px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: 'pointer',
                }}
              >
                {viewMode === 'STUDIO' ? <MessageSquare size={13} /> : <Radio size={13} />}
                <span>{viewMode === 'STUDIO' ? 'Histórico' : 'Estúdio'}</span>
              </button>

              <button
                type="button"
                onClick={() => setVoiceMuted((m) => !m)}
                title={voiceMuted ? 'Ativar voz do Copiloto' : 'Silenciar voz do Copiloto'}
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  border: 'none',
                  color: voiceMuted ? '#f87171' : '#38bdf8',
                  borderRadius: '8px',
                  width: '30px',
                  height: '30px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                {voiceMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>

              <button
                type="button"
                onClick={handleClosePanel}
                aria-label="Fechar Copiloto"
                style={{
                  background: 'rgba(239, 68, 68, 0.16)',
                  border: 'none',
                  color: '#fca5a5',
                  borderRadius: '8px',
                  width: '30px',
                  height: '30px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* ATALHOS RAPIDOS */}
          <div
            style={{
              padding: '8px 10px',
              backgroundColor: '#0f223a',
              borderBottom: '1px solid rgba(255,255,255,0.07)',
              display: 'flex',
              gap: '6px',
              overflowX: 'auto',
              whiteSpace: 'nowrap',
            }}
          >
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => handleSend(q, true)}
                style={{
                  backgroundColor: 'rgba(255,255,255,0.07)',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  borderRadius: '999px',
                  padding: '4px 10px',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: '#e2e8f0',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {q}
              </button>
            ))}
          </div>

          {/* MODO ESTUDIO DE VOZ AO VIVO */}
          {viewMode === 'STUDIO' ? (
            <div
              style={{
                flex: 1,
                background: 'radial-gradient(circle at 50% 28%, #153b66 0%, #091526 78%)',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'space-between',
                overflowY: 'auto',
                gap: '12px',
              }}
            >
              {/* ORBE CENTRAL E ONDAS SONORAS */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  width: '100%',
                  marginTop: '4px',
                }}
              >
                <div
                  onClick={toggleMicPause}
                  title="Clique para pausar ou retomar a escuta"
                  style={{
                    position: 'relative',
                    width: '112px',
                    height: '112px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  {/* ANEL EXTERNO PULSANTE */}
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: '50%',
                      border:
                        voiceStage === 'SPEAKING'
                          ? '2px solid rgba(56, 189, 248, 0.75)'
                          : voiceStage === 'LISTENING'
                          ? '2px solid rgba(16, 185, 129, 0.75)'
                          : voiceStage === 'THINKING'
                          ? '2px dashed rgba(251, 191, 36, 0.85)'
                          : '2px solid rgba(148, 163, 184, 0.35)',
                      boxShadow:
                        voiceStage === 'SPEAKING'
                          ? '0 0 32px rgba(56, 189, 248, 0.45)'
                          : voiceStage === 'LISTENING'
                          ? '0 0 32px rgba(16, 185, 129, 0.45)'
                          : 'none',
                      animation:
                        voiceStage === 'THINKING'
                          ? 'copilotSpinSlow 3s linear infinite'
                          : voiceStage === 'LISTENING' || voiceStage === 'SPEAKING'
                          ? 'copilotPulseRing 1.8s ease-in-out infinite'
                          : 'none',
                    }}
                  />

                  {/* NUCLEO DO ORBE */}
                  <div
                    style={{
                      width: '82px',
                      height: '82px',
                      borderRadius: '50%',
                      background:
                        voiceStage === 'SPEAKING'
                          ? 'linear-gradient(135deg, #0284c7 0%, #10b981 100%)'
                          : voiceStage === 'LISTENING'
                          ? 'linear-gradient(135deg, #059669 0%, #0d9488 100%)'
                          : voiceStage === 'THINKING'
                          ? 'linear-gradient(135deg, #d97706 0%, #0e243c 100%)'
                          : 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#ffffff',
                      boxShadow: 'inset 0 2px 12px rgba(255,255,255,0.28)',
                    }}
                  >
                    {voiceStage === 'THINKING' ? (
                      <Loader2 size={30} className="animate-spin" />
                    ) : voiceStage === 'SPEAKING' ? (
                      <Volume2 size={30} />
                    ) : voiceStage === 'LISTENING' ? (
                      <Mic size={30} />
                    ) : (
                      <MicOff size={28} color="#94a3b8" />
                    )}
                  </div>
                </div>

                {/* EQUALIZADOR DE ESPECTRO DE AUDIO */}
                <div
                  style={{
                    height: '38px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                    marginTop: '12px',
                  }}
                >
                  {audioBars.map((heightPct, idx) => (
                    <span
                      key={idx}
                      style={{
                        width: '4px',
                        height: `${voiceStage === 'PAUSED' || voiceStage === 'IDLE' ? 8 : Math.max(8, Math.round(heightPct * 0.36))}px`,
                        borderRadius: '999px',
                        backgroundColor:
                          voiceStage === 'SPEAKING'
                            ? '#38bdf8'
                            : voiceStage === 'LISTENING'
                            ? '#34d399'
                            : voiceStage === 'THINKING'
                            ? '#fbbf24'
                            : '#475569',
                        transition: 'height 95ms ease-out',
                      }}
                    />
                  ))}
                </div>

                {/* TRANSCRICAO AO VIVO DA FALA DO USUARIO */}
                <div
                  style={{
                    marginTop: '8px',
                    minHeight: '22px',
                    textAlign: 'center',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: interimTranscript ? '#34d399' : '#94a3b8',
                    padding: '0 8px',
                  }}
                >
                  {interimTranscript
                    ? `"${interimTranscript}..."`
                    : voiceStage === 'LISTENING'
                    ? 'Pode falar agora — envio automaticamente ao terminar...'
                    : voiceStage === 'SPEAKING'
                    ? 'Ouvindo resposta... (o microfone reabre ao concluir)'
                    : voiceStage === 'THINKING'
                    ? 'Consultando dados ao vivo do sistema...'
                    : 'Toque no círculo acima para ativar o microfone contínuo'}
                </div>

                {voiceError && (
                  <div
                    style={{
                      marginTop: '6px',
                      backgroundColor: 'rgba(220, 38, 38, 0.2)',
                      border: '1px solid rgba(248, 113, 113, 0.45)',
                      color: '#fecaca',
                      borderRadius: '8px',
                      padding: '6px 10px',
                      fontSize: '11px',
                      textAlign: 'center',
                    }}
                  >
                    {voiceError}
                  </div>
                )}
              </div>

              {/* LEGENDA / TELEPROMPTER DA RESPOSTA ATUAL */}
              {latestAssistantMsg && (
                <div
                  style={{
                    width: '100%',
                    backgroundColor: 'rgba(15, 23, 42, 0.78)',
                    border: '1px solid rgba(148, 163, 184, 0.2)',
                    borderRadius: '14px',
                    padding: '12px 14px',
                    color: '#f1f5f9',
                    fontSize: '12.5px',
                    maxHeight: '230px',
                    overflowY: 'auto',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
                  }}
                >
                  {renderFormattedText(latestAssistantMsg.text)}

                  {latestAssistantMsg.proposedAction && (
                    <div
                      style={{
                        marginTop: '10px',
                        padding: '10px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(30, 41, 59, 0.95)',
                        border: '1px solid rgba(52, 211, 153, 0.4)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          fontWeight: 800,
                          fontSize: '12px',
                          color: '#34d399',
                          marginBottom: '4px',
                        }}
                      >
                        {latestAssistantMsg.proposedAction.riskLevel === 'MEDIUM' ? (
                          <AlertTriangle size={15} color="#fbbf24" />
                        ) : (
                          <ShieldAlert size={15} color="#34d399" />
                        )}
                        <span>{latestAssistantMsg.proposedAction.title}</span>
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#cbd5e1', marginBottom: '10px' }}>
                        {latestAssistantMsg.proposedAction.description}
                      </div>

                      {latestAssistantMsg.actionStatus === 'PENDING' && (
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() =>
                              handleConfirmAction(latestAssistantMsg.id, latestAssistantMsg.proposedAction!, true)
                            }
                            style={{
                              flex: 1,
                              backgroundColor: '#059669',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: '7px',
                              padding: '8px 10px',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '5px',
                            }}
                          >
                            <CheckCircle2 size={14} /> Confirmar (ou diga "Confirmar")
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancelAction(latestAssistantMsg.id, true)}
                            style={{
                              backgroundColor: '#334155',
                              color: '#e2e8f0',
                              border: 'none',
                              borderRadius: '7px',
                              padding: '8px 10px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Cancelar
                          </button>
                        </div>
                      )}

                      {latestAssistantMsg.actionStatus === 'EXECUTING' && (
                        <div style={{ fontSize: '11.5px', color: '#34d399', fontWeight: 700 }}>
                          Executando e registrando na auditoria...
                        </div>
                      )}

                      {latestAssistantMsg.actionStatus === 'DONE' && (
                        <div style={{ fontSize: '11.5px', color: '#34d399', fontWeight: 700 }}>
                          Ação confirmada e executada
                        </div>
                      )}

                      {latestAssistantMsg.actionStatus === 'CANCELLED' && (
                        <div style={{ fontSize: '11.5px', color: '#94a3b8', fontWeight: 600 }}>
                          Ação cancelada
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* MODO HISTORICO DE CHAT */
            <div
              ref={scrollRef}
              style={{
                flex: 1,
                padding: '14px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                backgroundColor: '#f1f5f9',
              }}
            >
              {messages.map((m) => (
                <div
                  key={m.id}
                  style={{
                    alignSelf: m.sender === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '88%',
                  }}
                >
                  <div
                    style={{
                      backgroundColor: m.sender === 'user' ? '#0e243c' : '#ffffff',
                      color: m.sender === 'user' ? '#ffffff' : '#1e293b',
                      padding: '10px 13px',
                      borderRadius: m.sender === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      fontSize: '12.5px',
                      boxShadow: '0 2px 8px rgba(15, 23, 42, 0.06)',
                      border: m.sender === 'user' ? 'none' : '1px solid #e2e8f0',
                    }}
                  >
                    {renderFormattedText(m.text)}

                    {m.proposedAction && (
                      <div
                        style={{
                          marginTop: '10px',
                          padding: '10px',
                          borderRadius: '10px',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #cbd5e1',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontWeight: 800,
                            fontSize: '12px',
                            color: '#0f172a',
                            marginBottom: '4px',
                          }}
                        >
                          <ShieldAlert size={15} color="#059669" />
                          <span>{m.proposedAction.title}</span>
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#475569', marginBottom: '10px' }}>
                          {m.proposedAction.description}
                        </div>

                        {m.actionStatus === 'PENDING' && (
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button
                              type="button"
                              onClick={() => handleConfirmAction(m.id, m.proposedAction!)}
                              style={{
                                flex: 1,
                                backgroundColor: '#059669',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '7px',
                                padding: '7px 10px',
                                fontSize: '12px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '5px',
                              }}
                            >
                              <CheckCircle2 size={14} /> Confirmar Execução
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelAction(m.id)}
                              style={{
                                backgroundColor: '#e2e8f0',
                                color: '#334155',
                                border: 'none',
                                borderRadius: '7px',
                                padding: '7px 10px',
                                fontSize: '12px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Cancelar
                            </button>
                          </div>
                        )}

                        {m.actionStatus === 'DONE' && (
                          <div style={{ fontSize: '11.5px', color: '#059669', fontWeight: 700 }}>
                            Ação confirmada e executada
                          </div>
                        )}

                        {m.actionStatus === 'CANCELLED' && (
                          <div style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 600 }}>
                            Ação cancelada
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: '10px',
                      color: '#94a3b8',
                      marginTop: '3px',
                      textAlign: m.sender === 'user' ? 'right' : 'left',
                    }}
                  >
                    {m.timestamp}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* BARRA INFERIOR: CONTROLE DE MIC + CAMPO OPCIONAL DE TEXTO */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            style={{
              padding: '10px 12px',
              backgroundColor: '#091526',
              borderTop: '1px solid rgba(255,255,255,0.08)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <button
              type="button"
              onClick={toggleMicPause}
              title={voiceStage === 'LISTENING' || voiceStage === 'SPEAKING' ? 'Pausar microfone' : 'Retomar microfone contínuo'}
              style={{
                backgroundColor:
                  voiceStage === 'LISTENING'
                    ? '#059669'
                    : voiceStage === 'SPEAKING'
                    ? '#0284c7'
                    : 'rgba(255,255,255,0.1)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                width: '38px',
                height: '38px',
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {voiceStage === 'LISTENING' || voiceStage === 'SPEAKING' ? <Mic size={17} /> : <MicOff size={17} />}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Fale livremente ou digite aqui..."
              style={{
                flex: 1,
                backgroundColor: 'rgba(255,255,255,0.08)',
                border: '1px solid rgba(148, 163, 184, 0.25)',
                color: '#ffffff',
                borderRadius: '10px',
                padding: '9px 12px',
                fontSize: '12.5px',
                outline: 'none',
              }}
            />

            <button
              type="submit"
              disabled={!input.trim() || sending}
              style={{
                backgroundColor: '#059669',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                width: '38px',
                height: '38px',
                flexShrink: 0,
                cursor: input.trim() && !sending ? 'pointer' : 'not-allowed',
                opacity: input.trim() && !sending ? 1 : 0.45,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Send size={15} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}