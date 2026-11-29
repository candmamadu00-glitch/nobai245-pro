import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  ShieldCheck,
  Sparkles,
  Activity,
  Navigation,
  Radio,
  ArrowRight,
} from 'lucide-react';
import './Login.css';

interface ApiError {
  response?: {
    data?: {
      error?: string;
    };
  };
}

interface HubNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  pulse: number;
  isPrimary: boolean;
}

interface FleetParticle {
  fromIdx: number;
  toIdx: number;
  progress: number;
  speed: number;
  color: 'emerald' | 'gold';
}

interface RadarWave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: 'emerald' | 'gold';
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function LiveMobilityCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mouseRef = useRef<{ x: number; y: number; active: boolean }>({
    x: -1000,
    y: -1000,
    active: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };

    const handlePointerMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY, active: true };
    };

    const handlePointerLeave = () => {
      mouseRef.current.active = false;
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('mousemove', handlePointerMove, { passive: true });
    window.addEventListener('mouseleave', handlePointerLeave);

    const nodeCount = width < 768 ? 12 : 20;
    const nodes: HubNode[] = Array.from({ length: nodeCount }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.28,
      vy: (Math.random() - 0.5) * 0.28,
      radius: i % 4 === 0 ? 3.4 : 2.1,
      pulse: Math.random() * Math.PI * 2,
      isPrimary: i % 4 === 0,
    }));

    const pickNextNeighbor = (currentIdx: number): number => {
      const origin = nodes[currentIdx];
      let bestIdx = (currentIdx + 1) % nodes.length;
      let bestDist = Infinity;

      for (let i = 0; i < nodes.length; i++) {
        if (i === currentIdx) continue;
        const dx = nodes[i].x - origin.x;
        const dy = nodes[i].y - origin.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 70 && dist < 340 && dist < bestDist && Math.random() > 0.35) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const vehicles: FleetParticle[] = Array.from({ length: width < 768 ? 10 : 18 }, (_, i) => {
      const fromIdx = i % nodes.length;
      return {
        fromIdx,
        toIdx: pickNextNeighbor(fromIdx),
        progress: Math.random(),
        speed: 0.0045 + Math.random() * 0.0055,
        color: i % 3 === 0 ? 'gold' : 'emerald',
      };
    });

    const waves: RadarWave[] = [];

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      // Atualizar posições dos nós operacionais
      for (const node of nodes) {
        node.x += node.vx;
        node.y += node.vy;
        node.pulse += 0.035;

        if (node.x < 24 || node.x > width - 24) node.vx *= -1;
        if (node.y < 24 || node.y > height - 24) node.vy *= -1;
      }

      // Desenhar corredores de rota entre nós próximos
      const maxLinkDist = width < 768 ? 190 : 270;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[j].x - nodes[i].x;
          const dy = nodes[j].y - nodes[i].y;
          const dist = Math.hypot(dx, dy);

          if (dist < maxLinkDist) {
            const alpha = (1 - dist / maxLinkDist) * 0.22;
            ctx.beginPath();
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(nodes[j].x, nodes[j].y);
            ctx.strokeStyle = `rgba(16, 185, 129, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        // Conexão interativa com o cursor do administrador
        if (mouseRef.current.active) {
          const mdx = mouseRef.current.x - nodes[i].x;
          const mdy = mouseRef.current.y - nodes[i].y;
          const mDist = Math.hypot(mdx, mdy);
          if (mDist < 210) {
            const mAlpha = (1 - mDist / 210) * 0.38;
            ctx.beginPath();
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(mouseRef.current.x, mouseRef.current.y);
            ctx.strokeStyle = `rgba(250, 204, 21, ${mAlpha.toFixed(3)})`;
            ctx.lineWidth = 1.1;
            ctx.stroke();
          }
        }
      }

      // Ondas de radar nos pontos de embarque/chegada
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i];
        w.radius += 0.65;
        w.alpha *= 0.965;

        ctx.beginPath();
        ctx.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
        ctx.strokeStyle =
          w.color === 'gold'
            ? `rgba(250, 204, 21, ${w.alpha.toFixed(3)})`
            : `rgba(52, 211, 153, ${w.alpha.toFixed(3)})`;
        ctx.lineWidth = 1.3;
        ctx.stroke();

        if (w.radius >= w.maxRadius || w.alpha < 0.02) {
          waves.splice(i, 1);
        }
      }

      // Nós da malha urbana
      for (const node of nodes) {
        const glowRadius = node.radius + Math.sin(node.pulse) * 1.1;
        ctx.beginPath();
        ctx.arc(node.x, node.y, Math.max(1.2, glowRadius), 0, Math.PI * 2);
        ctx.fillStyle = node.isPrimary
          ? 'rgba(250, 204, 21, 0.78)'
          : 'rgba(52, 211, 153, 0.65)';
        ctx.fill();
      }

      // Veículos em movimento com rastro luminoso
      for (const v of vehicles) {
        v.progress += v.speed;
        const from = nodes[v.fromIdx];
        const to = nodes[v.toIdx];

        if (v.progress >= 1) {
          if (waves.length < 24) {
            waves.push({
              x: to.x,
              y: to.y,
              radius: 3,
              maxRadius: 34,
              alpha: 0.55,
              color: v.color,
            });
          }
          v.fromIdx = v.toIdx;
          v.toIdx = pickNextNeighbor(v.fromIdx);
          v.progress = 0;
          continue;
        }

        const x = from.x + (to.x - from.x) * v.progress;
        const y = from.y + (to.y - from.y) * v.progress;
        const tailProgress = Math.max(0, v.progress - 0.16);
        const tx = from.x + (to.x - from.x) * tailProgress;
        const ty = from.y + (to.y - from.y) * tailProgress;

        const grad = ctx.createLinearGradient(tx, ty, x, y);
        if (v.color === 'gold') {
          grad.addColorStop(0, 'rgba(250, 204, 21, 0)');
          grad.addColorStop(1, 'rgba(250, 204, 21, 0.92)');
        } else {
          grad.addColorStop(0, 'rgba(16, 185, 129, 0)');
          grad.addColorStop(1, 'rgba(52, 211, 153, 0.95)');
        }

        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x, y);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(x, y, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = v.color === 'gold' ? '#fef08a' : '#a7f3d0';
        ctx.fill();
      }

      animationId = window.requestAnimationFrame(render);
    };

    animationId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(animationId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseleave', handlePointerLeave);
    };
  }, []);

  return <canvas ref={canvasRef} className="login-telemetry-canvas" aria-hidden="true" />;
}

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [infoBanner, setInfoBanner] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);

  const { signIn, admin } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    if (admin) {
      navigate('/', { replace: true });
      return;
    }

    const reason = searchParams.get('reason');
    if (reason === 'inactivity') {
      setInfoBanner('Sessão encerrada automaticamente após 15 minutos de inatividade por segurança.');
    } else if (reason === 'expired') {
      setInfoBanner('Sua credencial de acesso expirou. Autentique-se novamente para continuar.');
    }
  }, [admin, navigate, searchParams]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;

    const viewportRect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - viewportRect.left) / viewportRect.width - 0.5;
    const ny = (e.clientY - viewportRect.top) / viewportRect.height - 0.5;

    const cardRect = stage.getBoundingClientRect();
    const mx = e.clientX - cardRect.left;
    const my = e.clientY - cardRect.top;

    stage.style.setProperty('--rx', `${(-ny * 8).toFixed(2)}deg`);
    stage.style.setProperty('--ry', `${(nx * 10).toFixed(2)}deg`);
    stage.style.setProperty('--mx', `${mx.toFixed(0)}px`);
    stage.style.setProperty('--my', `${my.toFixed(0)}px`);
  };

  const handleMouseLeave = () => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.style.setProperty('--rx', '0deg');
    stage.style.setProperty('--ry', '0deg');
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    setError('');
    setInfoBanner('');
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setError('Por favor, preencha todos os campos.');
      return;
    }

    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError('Por favor, insira um e-mail corporativo válido.');
      return;
    }

    try {
      setIsSubmitting(true);
      await signIn(cleanEmail, password);
      navigate('/', { replace: true });
    } catch (err: unknown) {
      const apiError = (err as ApiError)?.response?.data?.error;
      setError(apiError || 'Erro ao conectar com o servidor. Verifique suas credenciais.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="login-3d-viewport"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      {/* AURORA VOLUMÉTRICA + CANVAS INTERATIVO DE FROTA */}
      <div className="login-aurora-layer" />
      <div className="login-3d-bg-grid" />
      <LiveMobilityCanvas />

      <div className="login-3d-orb orb-emerald" />
      <div className="login-3d-orb orb-gold" />

      {/* ANÉIS ORBITAIS 3D COM VARREDURA */}
      <div className="login-3d-orbital-ring ring-one" />
      <div className="login-3d-orbital-ring ring-two" />

      {/* CHIPS DE TELEMETRIA AO VIVO */}
      <div className="floating-3d-chip chip-top-left">
        <span className="live-pulse-dot" />
        <Activity size={14} />
        <span>Telemetria ao Vivo • Bissau</span>
      </div>

      <div className="floating-3d-chip chip-top-right">
        <Radio size={14} />
        <span>Radar Operacional 24/7</span>
      </div>

      <div className="floating-3d-chip chip-bottom-right">
        <Navigation size={14} />
        <span>Core Mobilidade 245 • TLS 1.3</span>
      </div>

      {/* CARTÃO CENTRAL COM FEIXE DE LUZ GIRATÓRIO E SPOTLIGHT */}
      <div ref={stageRef} className="login-3d-stage">
        <div className="login-border-beam" aria-hidden="true" />
        <div className="login-card-spotlight" aria-hidden="true" />

        <div className="login-card-3d">
          <div className="login-header stagger-1">
            <div className="login-emblem-orbit">
              <div className="emblem-arc arc-outer" />
              <div className="emblem-arc arc-inner" />
              <div className="login-3d-logo-cube">
                <img
                  src="/logo-pwa.png"
                  alt="Nô Bai 245"
                  className="login-3d-logo-img"
                />
              </div>
            </div>

            <div className="login-3d-badge">
              <Sparkles size={12} />
              <span>CENTRO DE COMANDO EXECUTIVO</span>
            </div>

            <h1 className="login-title">NÔ BAI 245 Admin</h1>
            <p className="login-subtitle">
              Gestão inteligente de frotas, finanças e segurança em tempo real
            </p>
          </div>

          {infoBanner && (
            <div role="status" className="login-info-banner stagger-2">
              <ShieldCheck size={18} className="shrink-0" />
              <span>{infoBanner}</span>
            </div>
          )}

          {error && (
            <div className="error-message stagger-2" role="alert">
              <AlertCircle size={18} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group stagger-2">
              <label htmlFor="email-input" className="form-label">
                E-mail Corporativo
              </label>
              <div className="input-wrapper">
                <Mail className="input-icon" size={19} />
                <input
                  id="email-input"
                  type="email"
                  className="form-input"
                  placeholder="admin@nobai245.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isSubmitting}
                  autoComplete="email"
                  autoFocus
                  required
                />
              </div>
            </div>

            <div className="form-group stagger-3">
              <label htmlFor="password-input" className="form-label">
                Senha de Acesso
              </label>
              <div className="input-wrapper">
                <Lock className="input-icon" size={19} />
                <input
                  id="password-input"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input password-input"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="toggle-password"
                  onClick={() => setShowPassword((prev) => !prev)}
                  tabIndex={0}
                  aria-label={showPassword ? 'Ocultar senha' : 'Exibir senha'}
                  disabled={isSubmitting}
                >
                  {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
            </div>

            <button type="submit" className="btn-submit-3d stagger-4" disabled={isSubmitting}>
              <span className="btn-shimmer-sweep" aria-hidden="true" />
              {isSubmitting ? (
                <>
                  <Loader2 className="spinner" size={20} />
                  <span>Autenticando no Core...</span>
                </>
              ) : (
                <>
                  <span>Entrar no Sistema</span>
                  <ArrowRight size={18} className="btn-arrow-icon" />
                </>
              )}
            </button>
          </form>

          <div className="login-3d-footer stagger-4">
            <span>🇬🇼 Guiné-Bissau • Plataforma Oficial Nô Bai 245</span>
          </div>
        </div>
      </div>
    </div>
  );
}