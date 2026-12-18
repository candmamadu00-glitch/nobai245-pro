import React from 'react';

interface Vehicle3DProps {
  bodyStyle?: string;
  color?: string;
  width?: number;
  height?: number;
}

const COLOR_PALETTES: Record<string, { top: string; mid: string; dark: string; accent: string }> = {
  white: { top: '#FFFFFF', mid: '#E2E8F0', dark: '#94A3B8', accent: '#CBD5E1' },
  black: { top: '#475569', mid: '#1E293B', dark: '#020617', accent: '#334155' },
  gray: { top: '#CBD5E1', mid: '#94A3B8', dark: '#475569', accent: '#64748B' },
  blue: { top: '#60A5FA', mid: '#2563EB', dark: '#1E3A8A', accent: '#1D4ED8' },
  red: { top: '#F87171', mid: '#DC2626', dark: '#7F1D1D', accent: '#B91C1C' },
  yellow: { top: '#FEF08A', mid: '#EAB308', dark: '#A16207', accent: '#CA8A04' },
  green: { top: '#4ADE80', mid: '#16A34A', dark: '#14532D', accent: '#15803D' },
  orange: { top: '#FDBA74', mid: '#EA580C', dark: '#7C2D12', accent: '#C2410C' },
  brown: { top: '#B45309', mid: '#78350F', dark: '#451A03', accent: '#92400E' },
};

function resolveColor(colorName?: string) {
  const c = String(colorName || 'white').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (c.includes('PRETO') || c.includes('BLACK') || c.includes('NEGRO')) return COLOR_PALETTES.black;
  if (c.includes('AZUL') || c.includes('BLUE')) return COLOR_PALETTES.blue;
  if (c.includes('VERM') || c.includes('RED') || c.includes('VINHO')) return COLOR_PALETTES.red;
  if (c.includes('AMAR') || c.includes('YELLOW') || c.includes('OURO')) return COLOR_PALETTES.yellow;
  if (c.includes('VERD') || c.includes('GREEN')) return COLOR_PALETTES.green;
  if (c.includes('LARA') || c.includes('ORANGE')) return COLOR_PALETTES.orange;
  if (c.includes('CAST') || c.includes('MARR') || c.includes('BROWN') || c.includes('BEGE')) return COLOR_PALETTES.brown;
  if (c.includes('PRAT') || c.includes('CINZ') || c.includes('GRAY') || c.includes('SILVER')) return COLOR_PALETTES.gray;
  return COLOR_PALETTES.white;
}

function Wheel({ cx, cy, r = 20 }: { cx: number; cy: number; r?: number }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#0F172A" />
      <circle cx={cx} cy={cy} r={r * 0.68} fill="#334155" />
      <circle cx={cx} cy={cy} r={r * 0.56} fill="#CBD5E1" />
      <circle cx={cx} cy={cy} r={r * 0.24} fill="#1E293B" />
      <line x1={cx - r * 0.5} y1={cy} x2={cx + r * 0.5} y2={cy} stroke="#64748B" strokeWidth={2.2} />
      <line x1={cx} y1={cy - r * 0.5} x2={cx} y2={cy + r * 0.5} stroke="#64748B" strokeWidth={2.2} />
    </g>
  );
}

export function Vehicle3DPreviewWeb({ bodyStyle = 'SEDAN', color = 'Branco', width = 180, height = 98 }: Vehicle3DProps) {
  const pal = resolveColor(color);
  const style = String(bodyStyle || 'SEDAN').toUpperCase();
  const gid = React.useId().replace(/:/g, '');

  return (
    <svg viewBox="0 0 360 190" width={width} height={height} style={{ display: 'block' }}>
      <defs>
        <linearGradient id={`body-${gid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={pal.top} />
          <stop offset="52%" stopColor={pal.mid} />
          <stop offset="100%" stopColor={pal.dark} />
        </linearGradient>
        <linearGradient id={`glass-${gid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#64748B" />
          <stop offset="38%" stopColor="#1E293B" />
          <stop offset="100%" stopColor="#0F172A" />
        </linearGradient>
        <radialGradient id={`shadow-${gid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#0F172A" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
        </radialGradient>
      </defs>

      <ellipse cx="180" cy="158" rx="142" ry="16" fill={`url(#shadow-${gid})`} />

      {style === 'SUV_4X4' && (
        <g>
          <rect x="86" y="39" width="166" height="6" rx="3" fill="#334155" />
          <path d="M40 120 L56 90 L98 84 L126 44 L268 44 L298 62 L318 96 L324 128 L302 142 L60 142 L42 132 Z" fill={`url(#body-${gid})`} stroke={pal.dark} strokeWidth="2" />
          <path d="M132 52 L202 52 L202 82 L106 82 Z" fill={`url(#glass-${gid})`} />
          <path d="M210 52 L262 52 L286 82 L210 82 Z" fill={`url(#glass-${gid})`} />
          <rect x="44" y="96" width="24" height="12" rx="4" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1" />
          <rect x="310" y="92" width="11" height="20" rx="3" fill="#EF4444" />
          <rect x="108" y="135" width="136" height="7" rx="3" fill="#475569" />
          <Wheel cx={102} cy={138} r={24} />
          <Wheel cx={256} cy={138} r={24} />
        </g>
      )}

      {style === 'PICKUP' && (
        <g>
          <path d="M36 122 L52 92 L98 86 L124 46 L202 46 L216 86 L316 86 L324 128 L298 142 L56 142 L38 132 Z" fill={`url(#body-${gid})`} stroke={pal.dark} strokeWidth="2" />
          <rect x="218" y="88" width="96" height="12" rx="2" fill="#1E293B" />
          <path d="M130 54 L196 54 L208 82 L108 82 Z" fill={`url(#glass-${gid})`} />
          <rect x="40" y="98" width="22" height="12" rx="4" fill="#F8FAFC" />
          <rect x="312" y="96" width="10" height="20" rx="3" fill="#EF4444" />
          <Wheel cx={96} cy={138} r={24} />
          <Wheel cx={264} cy={138} r={24} />
        </g>
      )}

      {style === 'VAN' && (
        <g>
          <path d="M36 132 L46 88 L88 46 L304 46 Q320 46 322 68 L322 132 L302 142 L54 142 Z" fill={`url(#body-${gid})`} stroke={pal.dark} strokeWidth="2" />
          <path d="M92 54 L152 54 L152 88 L56 88 Z" fill={`url(#glass-${gid})`} />
          <rect x="160" y="54" width="72" height="34" rx="4" fill={`url(#glass-${gid})`} />
          <rect x="240" y="54" width="70" height="34" rx="4" fill={`url(#glass-${gid})`} />
          <line x1="156" y1="88" x2="156" y2="138" stroke={pal.dark} strokeWidth="2" />
          <rect x="40" y="102" width="20" height="12" rx="3" fill="#F8FAFC" />
          <rect x="312" y="98" width="9" height="24" rx="3" fill="#EF4444" />
          <Wheel cx={98} cy={140} r={22} />
          <Wheel cx={262} cy={140} r={22} />
        </g>
      )}

      {(style === 'MINIBUS' || style === 'TOCA_TOCA') && (
        <g>
          <path d="M28 134 L38 56 Q44 38 66 38 L314 38 Q328 38 330 56 L332 134 L308 144 L48 144 Z" fill={`url(#body-${gid})`} stroke={pal.dark} strokeWidth="2" />
          <rect x="38" y="106" width="290" height="9" fill="#0F2537" />
          <rect x="38" y="116" width="290" height="5" fill="#EAB308" />
          <path d="M46 50 L98 50 L98 86 L40 86 Z" fill={`url(#glass-${gid})`} />
          <rect x="106" y="50" width="46" height="36" rx="4" fill={`url(#glass-${gid})`} />
          <rect x="158" y="50" width="46" height="36" rx="4" fill={`url(#glass-${gid})`} />
          <rect x="210" y="50" width="46" height="36" rx="4" fill={`url(#glass-${gid})`} />
          <rect x="262" y="50" width="56" height="36" rx="4" fill={`url(#glass-${gid})`} />
          <rect x="100" y="50" width="10" height="88" fill="#CBD5E1" stroke="#475569" strokeWidth="1" />
          <rect x="32" y="102" width="18" height="12" rx="3" fill="#F8FAFC" />
          <Wheel cx={96} cy={142} r={22} />
          <Wheel cx={268} cy={142} r={22} />
        </g>
      )}

      {style === 'MOTO' && (
        <g>
          <path d="M108 128 L142 94 L208 92 L248 122" stroke="#1E293B" strokeWidth="10" strokeLinecap="round" fill="none" />
          <path d="M148 92 Q180 70 218 88 L206 106 L154 106 Z" fill={`url(#body-${gid})`} stroke={pal.dark} strokeWidth="2" />
          <path d="M126 70 L144 62 L154 88" stroke="#0F172A" strokeWidth="6" strokeLinecap="round" fill="none" />
          <rect x="198" y="80" width="56" height="14" rx="7" fill="#0F172A" />
          <circle cx="116" cy="128" r="28" fill="#0F172A" />
          <circle cx="116" cy="128" r="18" fill="#CBD5E1" />
          <circle cx="116" cy="128" r="8" fill="#334155" />
          <circle cx="248" cy="128" r="28" fill="#0F172A" />
          <circle cx="248" cy="128" r="18" fill="#CBD5E1" />
          <circle cx="248" cy="128" r="8" fill="#334155" />
        </g>
      )}

      {style === 'MOTO_CARRO' && (
        <g>
          <path d="M98 134 L112 72 Q122 50 158 50 L248 50 Q268 50 272 74 L274 134 L98 134 Z" fill={`url(#body-${gid})`} stroke={pal.dark} strokeWidth="2" />
          <path d="M114 66 L156 66 L156 96 L108 96 Z" fill={`url(#glass-${gid})`} />
          <path d="M164 66 L252 66 L258 102 L164 102 Z" fill="#0F172A" opacity="0.72" />
          <circle cx="96" cy="112" r="9" fill="#FEF9C3" stroke="#CA8A04" strokeWidth="2" />
          <Wheel cx={108} cy={138} r={20} />
          <Wheel cx={246} cy={138} r={22} />
        </g>
      )}

      {(!['SUV_4X4', 'PICKUP', 'VAN', 'MINIBUS', 'TOCA_TOCA', 'MOTO', 'MOTO_CARRO'].includes(style)) && (
        <g>
          <path d="M38 122 L56 96 L108 88 L142 54 L238 54 L278 88 L318 96 L326 126 L300 142 L62 142 L40 132 Z" fill={`url(#body-${gid})`} stroke={pal.dark} strokeWidth="2" />
          <path d="M148 61 L194 61 L194 88 L116 88 Z" fill={`url(#glass-${gid})`} />
          <path d="M202 61 L234 61 L264 88 L202 88 Z" fill={`url(#glass-${gid})`} />
          <rect x="44" y="102" width="24" height="10" rx="4" fill="#F8FAFC" />
          <rect x="312" y="100" width="12" height="14" rx="3" fill="#EF4444" />
          <line x1="196" y1="88" x2="196" y2="136" stroke={pal.dark} strokeWidth="1.5" opacity="0.45" />
          <Wheel cx={102} cy={140} r={22} />
          <Wheel cx={256} cy={140} r={22} />
        </g>
      )}
    </svg>
  );
}