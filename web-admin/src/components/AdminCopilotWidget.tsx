import React, { useState, useRef, useEffect } from 'react';
import {
  Bot,
  Send,
  X,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  Loader2,
  AlertTriangle,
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

const QUICK_PROMPTS = [
  'Resumo operacional de hoje',
  'Motoristas pendentes',
  'Auditoria Mobile Money',
  'Saldos negativos',
  'Status testes Google Play',
];

export function AdminCopilotWidget() {
  const { admin } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text:
        `Olá, **${admin?.name || 'Administrador'}**! Sou o **Copiloto Administrativo Nô Bai 245**.\n\n` +
        `Posso consultar métricas em tempo real, auditar motoristas pendentes, saldos negativos, Mobile Money e testes Google Play, além de preparar ações operacionais com a sua confirmação em 1 clique.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || sending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInput('');
    setSending(true);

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
    } finally {
      setSending(false);
    }
  };

  const handleConfirmAction = async (msgId: string, action: ProposedAssistantAction) => {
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
    }
  };

  const handleCancelAction = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, actionStatus: 'CANCELLED' } : m))
    );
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
        <div key={idx} style={{ minHeight: line.trim() ? 'auto' : '8px', lineHeight: 1.45 }}>
          {parts}
        </div>
      );
    });
  };

  return (
    <>
      {/* BOTAO FLUTUANTE NO CANTO INFERIOR DIREITO */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          title="Abrir Copiloto Administrativo Nô Bai 245"
          style={{
            position: 'fixed',
            right: '22px',
            bottom: '22px',
            zIndex: 9990,
            display: 'flex',
            alignItems: 'center',
            gap: '9px',
            background: 'linear-gradient(135deg, #0e243c 0%, #059669 100%)',
            color: '#ffffff',
            border: '1px solid rgba(255,255,255,0.18)',
            borderRadius: '999px',
            padding: '12px 18px',
            fontSize: '13px',
            fontWeight: 700,
            boxShadow: '0 10px 28px rgba(14, 36, 60, 0.35)',
            cursor: 'pointer',
          }}
        >
          <Bot size={20} />
          <span>Copiloto IA</span>
        </button>
      )}

      {/* PAINEL DO COPILOTO */}
      {isOpen && (
        <div
          style={{
            position: 'fixed',
            right: '20px',
            bottom: '20px',
            width: '410px',
            maxWidth: 'calc(100vw - 32px)',
            height: '580px',
            maxHeight: 'calc(100vh - 40px)',
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            boxShadow: '0 20px 50px rgba(15, 23, 42, 0.28)',
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            zIndex: 9995,
          }}
        >
          {/* CABECALHO */}
          <div
            style={{
              background: 'linear-gradient(135deg, #0e243c 0%, #133863 100%)',
              color: '#ffffff',
              padding: '14px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(16, 185, 129, 0.2)',
                  border: '1px solid rgba(16, 185, 129, 0.45)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#34d399',
                }}
              >
                <Sparkles size={18} />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: '14px' }}>Copiloto Nô Bai 245</div>
                <div style={{ fontSize: '11px', color: '#cbd5e1' }}>
                  Fase 1 • Governança & Auditoria Ativa
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Fechar Copiloto"
              style={{
                background: 'rgba(255,255,255,0.1)',
                border: 'none',
                color: '#ffffff',
                borderRadius: '8px',
                width: '30px',
                height: '30px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={17} />
            </button>
          </div>

          {/* ATALHOS RAPIDOS */}
          <div
            style={{
              padding: '8px 12px',
              backgroundColor: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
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
                onClick={() => handleSend(q)}
                style={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '999px',
                  padding: '5px 10px',
                  fontSize: '11px',
                  fontWeight: 600,
                  color: '#0f172a',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {q}
              </button>
            ))}
          </div>

          {/* HISTORICO DE MENSAGENS */}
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

                  {/* CARTAO DE CONFIRMACAO SEGURA */}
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
                        {m.proposedAction.riskLevel === 'MEDIUM' ? (
                          <AlertTriangle size={15} color="#d97706" />
                        ) : (
                          <ShieldAlert size={15} color="#059669" />
                        )}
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

                      {m.actionStatus === 'EXECUTING' && (
                        <div style={{ fontSize: '11.5px', color: '#059669', fontWeight: 700 }}>
                          Executando e registrando na auditoria...
                        </div>
                      )}

                      {m.actionStatus === 'DONE' && (
                        <div style={{ fontSize: '11.5px', color: '#059669', fontWeight: 700 }}>
                          ✅ Ação confirmada e executada
                        </div>
                      )}

                      {m.actionStatus === 'CANCELLED' && (
                        <div style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 600 }}>
                          Ação cancelada pelo administrador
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

            {sending && (
              <div
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '8px 12px',
                  fontSize: '12px',
                  color: '#475569',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Loader2 size={14} className="animate-spin" />
                <span>Analisando dados do sistema...</span>
              </div>
            )}
          </div>

          {/* CAMPO DE ENVIO */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            style={{
              padding: '10px 12px',
              backgroundColor: '#ffffff',
              borderTop: '1px solid #e2e8f0',
              display: 'flex',
              gap: '8px',
            }}
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Pergunte ou peça uma ação..."
              style={{
                flex: 1,
                border: '1px solid #cbd5e1',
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
                padding: '0 14px',
                cursor: input.trim() && !sending ? 'pointer' : 'not-allowed',
                opacity: input.trim() && !sending ? 1 : 0.55,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}