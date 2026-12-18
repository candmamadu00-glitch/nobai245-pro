import React, { useRef } from 'react';
import { View } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
  Ellipse,
  Path,
  Rect,
  Circle,
  Line,
  G,
} from 'react-native-svg';

export interface Vehicle3DPreviewProps {
  bodyStyle?: string;
  color?: string;
  width?: number;
  height?: number;
  darkStage?: boolean;
}

interface Palette {
  spec: string;
  top: string;
  mid: string;
  low: string;
  dark: string;
  stroke: string;
  trim: string;
}

const COLOR_PALETTES: Record<string, Palette> = {
  white: {
    spec: '#FFFFFF',
    top: '#F8FAFC',
    mid: '#E2E8F0',
    low: '#CBD5E1',
    dark: '#94A3B8',
    stroke: '#64748B',
    trim: '#334155',
  },
  black: {
    spec: '#94A3B8',
    top: '#475569',
    mid: '#1E293B',
    low: '#0F172A',
    dark: '#020617',
    stroke: '#334155',
    trim: '#64748B',
  },
  gray: {
    spec: '#F1F5F9',
    top: '#CBD5E1',
    mid: '#94A3B8',
    low: '#64748B',
    dark: '#334155',
    stroke: '#475569',
    trim: '#1E293B',
  },
  blue: {
    spec: '#BFDBFE',
    top: '#60A5FA',
    mid: '#2563EB',
    low: '#1D4ED8',
    dark: '#1E3A8A',
    stroke: '#172554',
    trim: '#0F172A',
  },
  red: {
    spec: '#FECACA',
    top: '#F87171',
    mid: '#DC2626',
    low: '#B91C1C',
    dark: '#7F1D1D',
    stroke: '#450A0A',
    trim: '#1E293B',
  },
  yellow: {
    spec: '#FEF9C3',
    top: '#FDE047',
    mid: '#EAB308',
    low: '#CA8A04',
    dark: '#854D0E',
    stroke: '#713F12',
    trim: '#1E293B',
  },
  green: {
    spec: '#BBF7D0',
    top: '#4ADE80',
    mid: '#16A34A',
    low: '#15803D',
    dark: '#14532D',
    stroke: '#052E16',
    trim: '#1E293B',
  },
  orange: {
    spec: '#FED7AA',
    top: '#FB923C',
    mid: '#EA580C',
    low: '#C2410C',
    dark: '#7C2D12',
    stroke: '#431407',
    trim: '#1E293B',
  },
  brown: {
    spec: '#FDE68A',
    top: '#B45309',
    mid: '#92400E',
    low: '#78350F',
    dark: '#451A03',
    stroke: '#290F02',
    trim: '#1C1917',
  },
};

function resolvePalette(colorName?: string): Palette {
  const c = String(colorName || 'white')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  if (c.includes('PRETO') || c.includes('BLACK') || c.includes('NEGRO') || c.includes('ESCURO')) return COLOR_PALETTES.black;
  if (c.includes('AZUL') || c.includes('BLUE') || c.includes('MARINHO')) return COLOR_PALETTES.blue;
  if (c.includes('VERM') || c.includes('RED') || c.includes('VINHO') || c.includes('BORDO')) return COLOR_PALETTES.red;
  if (c.includes('AMAR') || c.includes('YELLOW') || c.includes('OURO') || c.includes('DOURADO')) return COLOR_PALETTES.yellow;
  if (c.includes('VERD') || c.includes('GREEN')) return COLOR_PALETTES.green;
  if (c.includes('LARA') || c.includes('ORANGE')) return COLOR_PALETTES.orange;
  if (c.includes('CAST') || c.includes('MARR') || c.includes('BROWN') || c.includes('BEGE')) return COLOR_PALETTES.brown;
  if (c.includes('PRAT') || c.includes('CINZ') || c.includes('GRAY') || c.includes('GREY') || c.includes('SILVER') || c.includes('GRAFITE')) return COLOR_PALETTES.gray;
  return COLOR_PALETTES.white;
}

let _v3dCounter = 0;

function AlloyWheel({ cx, cy, r, gid }: { cx: number; cy: number; r: number; gid: string }) {
  const rim = r * 0.63;
  const spoke = rim * 0.88;
  return (
    <G>
      <Ellipse cx={cx} cy={cy + r * 0.92} rx={r * 0.95} ry={r * 0.22} fill="#020617" fillOpacity={0.35} />
      <Circle cx={cx} cy={cy} r={r} fill="#0B1120" />
      <Circle cx={cx} cy={cy} r={r * 0.9} fill="#111827" stroke="#1E293B" strokeWidth={1.5} />
      <Circle cx={cx} cy={cy} r={rim + 1.8} fill={`url(#rim-${gid})`} />
      <Circle cx={cx} cy={cy} r={rim * 0.86} fill="#1E293B" />
      <Circle cx={cx} cy={cy} r={rim * 0.62} fill="#334155" />
      {[0, 60, 120].map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const dx = Math.cos(rad) * spoke;
        const dy = Math.sin(rad) * spoke;
        return (
          <Line
            key={deg}
            x1={cx - dx}
            y1={cy - dy}
            x2={cx + dx}
            y2={cy + dy}
            stroke="#CBD5E1"
            strokeWidth={Math.max(2.2, r * 0.14)}
            strokeLinecap="round"
          />
        );
      })}
      <Circle cx={cx} cy={cy} r={r * 0.22} fill="#E2E8F0" />
      <Circle cx={cx} cy={cy} r={r * 0.1} fill="#0F172A" />
      <Path
        d={`M ${cx - r * 0.72} ${cy - r * 0.56} A ${r * 0.86} ${r * 0.86} 0 0 1 ${cx + r * 0.64} ${cy - r * 0.62}`}
        stroke="#FFFFFF"
        strokeOpacity={0.28}
        strokeWidth={1.8}
        fill="none"
        strokeLinecap="round"
      />
    </G>
  );
}

export function Vehicle3DPreview({
  bodyStyle = 'SEDAN',
  color = 'Branco',
  width = 220,
  height = 116,
  darkStage = false,
}: Vehicle3DPreviewProps) {
  const uidRef = useRef<string | null>(null);
  if (!uidRef.current) {
    _v3dCounter += 1;
    uidRef.current = `v3d${_v3dCounter}`;
  }
  const gid = uidRef.current;
  const pal = resolvePalette(color);
  const style = String(bodyStyle || 'SEDAN').toUpperCase();
  const shadowColor = darkStage ? '#000000' : '#0F172A';
  const shadowPeak = darkStage ? 0.52 : 0.30;

  return (
    <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      <Svg viewBox="0 0 380 200" width={width} height={height}>
        <Defs>
          <LinearGradient id={`body-${gid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor={pal.spec} />
            <Stop offset="16%" stopColor={pal.top} />
            <Stop offset="55%" stopColor={pal.mid} />
            <Stop offset="86%" stopColor={pal.low} />
            <Stop offset="100%" stopColor={pal.dark} />
          </LinearGradient>

          <LinearGradient id={`roof-${gid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor={pal.spec} stopOpacity={0.7} />
            <Stop offset="50%" stopColor={pal.spec} stopOpacity={0.18} />
            <Stop offset="100%" stopColor={pal.top} stopOpacity={0} />
          </LinearGradient>

          <LinearGradient id={`glass-${gid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#64748B" />
            <Stop offset="34%" stopColor="#1E293B" />
            <Stop offset="76%" stopColor="#0F172A" />
            <Stop offset="100%" stopColor="#020617" />
          </LinearGradient>

          <LinearGradient id={`glare-${gid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.42} />
            <Stop offset="55%" stopColor="#FFFFFF" stopOpacity={0.08} />
            <Stop offset="100%" stopColor="#FFFFFF" stopOpacity={0} />
          </LinearGradient>

          <LinearGradient id={`rim-${gid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#F8FAFC" />
            <Stop offset="50%" stopColor="#94A3B8" />
            <Stop offset="100%" stopColor="#475569" />
          </LinearGradient>

          <RadialGradient id={`shadow-${gid}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={shadowColor} stopOpacity={shadowPeak} />
            <Stop offset="68%" stopColor={shadowColor} stopOpacity={shadowPeak * 0.45} />
            <Stop offset="100%" stopColor={shadowColor} stopOpacity={0} />
          </RadialGradient>

          <LinearGradient id={`lamp-${gid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor="#FFFFFF" />
            <Stop offset="60%" stopColor="#E0F2FE" />
            <Stop offset="100%" stopColor="#93C5FD" />
          </LinearGradient>
        </Defs>

        {/* Sombra de estúdio */}
        <Ellipse cx={190} cy={168} rx={152} ry={17} fill={`url(#shadow-${gid})`} />
        <Ellipse cx={190} cy={165} rx={118} ry={8} fill={shadowColor} fillOpacity={darkStage ? 0.34 : 0.16} />

        {/* === SUV / 4x4 === */}
        {style === 'SUV_4X4' && (
          <G>
            {/* Rack de teto */}
            <Path d="M108 42 L274 42 L278 48 L104 48 Z" fill="#1E293B" />
            <Rect x={118} y={37} width={144} height={5} rx={2.5} fill="#475569" />
            {/* Carroceria principal */}
            <Path
              d="M38 128 L46 98 Q52 88 70 86 L102 82 L128 46 Q134 40 148 40 L282 40 Q296 40 306 52 L328 86 L338 96 Q344 104 342 128 L334 146 L48 146 Z"
              fill={`url(#body-${gid})`}
              stroke={pal.stroke}
              strokeWidth={1.6}
            />
            {/* Brilho metálico superior */}
            <Path d="M132 45 L284 45 L298 60 L118 60 Z" fill={`url(#roof-${gid})`} />
            {/* Vidros laterais fumê */}
            <Path d="M110 82 L134 50 L206 50 L206 82 Z" fill={`url(#glass-${gid})`} />
            <Path d="M214 50 L264 50 L264 82 L214 82 Z" fill={`url(#glass-${gid})`} />
            <Path d="M272 50 L292 50 L314 82 L272 82 Z" fill={`url(#glass-${gid})`} />
            {/* Reflexo de céu no vidro */}
            <Path d="M126 80 L146 52 L166 52 L144 80 Z" fill={`url(#glare-${gid})`} />
            <Path d="M222 80 L236 52 L252 52 L238 80 Z" fill={`url(#glare-${gid})`} />
            {/* Vincos e maçanetas */}
            <Line x1={96} y1={104} x2={318} y2={104} stroke={pal.dark} strokeOpacity={0.32} strokeWidth={1.5} />
            <Line x1={209} y1={82} x2={209} y2={140} stroke={pal.dark} strokeOpacity={0.42} strokeWidth={1.4} />
            <Rect x={182} y={96} width={16} height={4} rx={2} fill={pal.trim} />
            <Rect x={244} y={96} width={16} height={4} rx={2} fill={pal.trim} />
            {/* Retrovisor */}
            <Path d="M112 78 L128 78 L130 88 L114 88 Z" fill={pal.dark} />
            {/* Farol LED + lanterna + grade */}
            <Path d="M40 100 L68 97 L66 111 L38 112 Z" fill={`url(#lamp-${gid})`} stroke="#64748B" strokeWidth={0.8} />
            <Rect x={38} y={114} width={12} height={5} rx={2} fill="#F59E0B" />
            <Rect x={328} y={92} width={13} height={24} rx={3} fill="#DC2626" />
            {/* Estribo lateral + para-lama escuro */}
            <Rect x={136} y={140} width={104} height={7} rx={3} fill="#1E293B" />
            <Path d="M68 146 A 32 32 0 0 1 132 146" fill="#0F172A" fillOpacity={0.82} />
            <Path d="M236 146 A 32 32 0 0 1 300 146" fill="#0F172A" fillOpacity={0.82} />
            <AlloyWheel cx={100} cy={146} r={26} gid={gid} />
            <AlloyWheel cx={268} cy={146} r={26} gid={gid} />
          </G>
        )}

        {/* === PICKUP 4x4 === */}
        {style === 'PICKUP' && (
          <G>
            {/* Santo Antônio cromado */}
            <Path d="M214 52 L228 52 L252 86 L236 86 Z" fill="#CBD5E1" stroke="#475569" strokeWidth={1.2} />
            {/* Carroceria cabine dupla + caçamba */}
            <Path
              d="M34 128 L44 98 Q50 88 68 86 L104 82 L130 48 Q138 42 152 42 L208 42 Q216 42 220 52 L228 86 L332 86 Q342 86 344 98 L344 128 L334 146 L46 146 Z"
              fill={`url(#body-${gid})`}
              stroke={pal.stroke}
              strokeWidth={1.6}
            />
            {/* Interior escuro da caçamba */}
            <Rect x={230} y={84} width={106} height={11} rx={3} fill="#0F172A" />
            {/* Vidros */}
            <Path d="M112 82 L136 52 L172 52 L172 82 Z" fill={`url(#glass-${gid})`} />
            <Path d="M180 52 L210 52 L218 82 L180 82 Z" fill={`url(#glass-${gid})`} />
            <Path d="M126 80 L144 54 L162 54 L142 80 Z" fill={`url(#glare-${gid})`} />
            {/* Detalhes */}
            <Line x1={176} y1={82} x2={176} y2={140} stroke={pal.dark} strokeOpacity={0.42} strokeWidth={1.4} />
            <Line x1={226} y1={86} x2={226} y2={142} stroke={pal.dark} strokeOpacity={0.45} strokeWidth={1.8} />
            <Rect x={152} y={96} width={15} height={4} rx={2} fill={pal.trim} />
            <Rect x={196} y={96} width={15} height={4} rx={2} fill={pal.trim} />
            <Path d="M36 100 L64 98 L62 112 L34 113 Z" fill={`url(#lamp-${gid})`} stroke="#64748B" strokeWidth={0.8} />
            <Rect x={334} y={98} width={10} height={22} rx={3} fill="#DC2626" />
            <Rect x={128} y={140} width={108} height={7} rx={3} fill="#1E293B" />
            <Path d="M62 146 A 32 32 0 0 1 126 146" fill="#0F172A" fillOpacity={0.85} />
            <Path d="M242 146 A 32 32 0 0 1 306 146" fill="#0F172A" fillOpacity={0.85} />
            <AlloyWheel cx={94} cy={146} r={26} gid={gid} />
            <AlloyWheel cx={274} cy={146} r={26} gid={gid} />
          </G>
        )}

        {/* === VAN / CARRINHA === */}
        {style === 'VAN' && (
          <G>
            <Path
              d="M36 134 L46 86 Q52 68 78 48 Q88 40 106 40 L318 40 Q336 40 340 58 L342 134 L328 148 L48 148 Z"
              fill={`url(#body-${gid})`}
              stroke={pal.stroke}
              strokeWidth={1.6}
            />
            <Path d="M98 44 L318 44 L326 52 L88 52 Z" fill={`url(#roof-${gid})`} />
            <Path d="M58 88 L88 50 L152 50 L152 88 Z" fill={`url(#glass-${gid})`} />
            <Rect x={160} y={50} width={78} height={38} rx={5} fill={`url(#glass-${gid})`} />
            <Rect x={246} y={50} width={82} height={38} rx={5} fill={`url(#glass-${gid})`} />
            <Path d="M74 86 L98 52 L116 52 L92 86 Z" fill={`url(#glare-${gid})`} />
            <Path d="M174 86 L192 52 L212 52 L194 86 Z" fill={`url(#glare-${gid})`} />
            {/* Trilho porta deslizante */}
            <Line x1={156} y1={88} x2={156} y2={144} stroke={pal.dark} strokeOpacity={0.45} strokeWidth={1.5} />
            <Line x1={238} y1={108} x2={330} y2={108} stroke={pal.dark} strokeOpacity={0.42} strokeWidth={2.2} />
            <Rect x={136} y={98} width={14} height={4} rx={2} fill={pal.trim} />
            <Rect x={164} y={98} width={14} height={4} rx={2} fill={pal.trim} />
            <Path d="M38 106 L62 103 L60 118 L36 119 Z" fill={`url(#lamp-${gid})`} stroke="#64748B" strokeWidth={0.8} />
            <Rect x={332} y={98} width={10} height={28} rx={3} fill="#DC2626" />
            <Path d="M70 148 A 28 28 0 0 1 126 148" fill="#0F172A" fillOpacity={0.84} />
            <Path d="M248 148 A 28 28 0 0 1 304 148" fill="#0F172A" fillOpacity={0.84} />
            <AlloyWheel cx={98} cy={148} r={24} gid={gid} />
            <AlloyWheel cx={276} cy={148} r={24} gid={gid} />
          </G>
        )}

        {/* === MINIBUS / TOCA-TOCA === */}
        {(style === 'MINIBUS' || style === 'TOCA_TOCA') && (
          <G>
            {/* Bagageiro de teto sutil no Toca-Toca */}
            {style === 'TOCA_TOCA' && (
              <Rect x={122} y={29} width={174} height={6} rx={3} fill="#475569" />
            )}
            <Path
              d="M28 136 L36 58 Q42 36 68 36 L330 36 Q348 36 350 56 L352 136 L334 150 L42 150 Z"
              fill={`url(#body-${gid})`}
              stroke={pal.stroke}
              strokeWidth={1.6}
            />
            <Path d="M62 40 L330 40 L336 46 L52 46 Z" fill={`url(#roof-${gid})`} />
            {/* Faixa assinatura Nô Bai */}
            <Rect x={34} y={108} width={314} height={10} fill="#0F2537" />
            <Rect x={34} y={118} width={314} height={5} fill="#EAB308" />
            {/* Janelas panorâmicas */}
            <Path d="M40 88 L48 48 L96 48 L96 88 Z" fill={`url(#glass-${gid})`} />
            <Rect x={118} y={48} width={50} height={40} rx={4} fill={`url(#glass-${gid})`} />
            <Rect x={174} y={48} width={50} height={40} rx={4} fill={`url(#glass-${gid})`} />
            <Rect x={230} y={48} width={50} height={40} rx={4} fill={`url(#glass-${gid})`} />
            <Rect x={286} y={48} width={54} height={40} rx={4} fill={`url(#glass-${gid})`} />
            {/* Porta dobrável frontal */}
            <Rect x={100} y={48} width={14} height={96} rx={2} fill="#CBD5E1" stroke="#475569" strokeWidth={1.2} />
            <Rect x={102} y={54} width={10} height={32} rx={1.5} fill={`url(#glass-${gid})`} />
            <Path d="M126 86 L142 50 L156 50 L140 86 Z" fill={`url(#glare-${gid})`} />
            <Path d="M238 86 L254 50 L268 50 L252 86 Z" fill={`url(#glare-${gid})`} />
            <Rect x={30} y={102} width={18} height={12} rx={3} fill={`url(#lamp-${gid})`} />
            <Rect x={342} y={102} width={10} height={24} rx={3} fill="#DC2626" />
            <Path d="M68 150 A 28 28 0 0 1 124 150" fill="#0F172A" fillOpacity={0.85} />
            <Path d="M254 150 A 28 28 0 0 1 310 150" fill="#0F172A" fillOpacity={0.85} />
            <AlloyWheel cx={96} cy={150} r={24} gid={gid} />
            <AlloyWheel cx={282} cy={150} r={24} gid={gid} />
          </G>
        )}

        {/* === MOTO-CARRO (3 rodas) === */}
        {style === 'MOTO_CARRO' && (
          <G>
            <Path
              d="M92 138 L106 72 Q116 44 154 44 L260 44 Q282 44 288 70 L292 138 L272 146 L104 146 Z"
              fill={`url(#body-${gid})`}
              stroke={pal.stroke}
              strokeWidth={1.6}
            />
            <Path d="M124 49 L264 49 L272 56 L118 56 Z" fill={`url(#roof-${gid})`} />
            {/* Para-brisa dianteiro + cabine aberta */}
            <Path d="M108 98 L120 60 L164 60 L164 98 Z" fill={`url(#glass-${gid})`} />
            <Path d="M172 60 L272 60 L276 106 L172 106 Z" fill="#0F172A" fillOpacity={0.78} />
            {/* Banco interno */}
            <Rect x={228} y={84} width={40} height={22} rx={5} fill="#334155" />
            <Path d="M118 96 L132 62 L148 62 L134 96 Z" fill={`url(#glare-${gid})`} />
            {/* Farol redondo + faixa lateral */}
            <Circle cx={94} cy={112} r={10} fill="#FEF9C3" stroke="#CA8A04" strokeWidth={2} />
            <Rect x={164} y={118} width={118} height={6} fill="#0F2537" />
            <AlloyWheel cx={112} cy={146} r={22} gid={gid} />
            <AlloyWheel cx={256} cy={146} r={24} gid={gid} />
          </G>
        )}

        {/* === MOTO === */}
        {style === 'MOTO' && (
          <G>
            {/* Escapamento cromado */}
            <Path d="M210 132 L286 120 L290 128 L216 142 Z" fill="#94A3B8" stroke="#334155" strokeWidth={1.2} />
            {/* Quadro e suspensão dianteira */}
            <Path d="M124 134 L144 66 L158 68 L138 138 Z" fill="#334155" />
            <Path d="M142 96 L216 96 L262 130" stroke="#0F172A" strokeWidth={11} strokeLinecap="round" fill="none" />
            {/* Guidão e painel */}
            <Path d="M132 56 L158 58 L164 68" stroke="#0F172A" strokeWidth={6} strokeLinecap="round" fill="none" />
            <Path d="M122 68 L142 64 L138 84 L120 82 Z" fill={`url(#body-${gid})`} stroke={pal.stroke} strokeWidth={1.2} />
            <Circle cx={119} cy={76} r={7} fill={`url(#lamp-${gid})`} />
            {/* Tanque esculpido */}
            <Path
              d="M150 92 Q180 64 218 82 L212 106 L156 106 Z"
              fill={`url(#body-${gid})`}
              stroke={pal.stroke}
              strokeWidth={1.5}
            />
            <Path d="M162 84 Q182 72 204 82" stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={3} fill="none" strokeLinecap="round" />
            {/* Banco duplo */}
            <Path d="M208 82 L272 78 Q282 78 282 88 L272 96 L208 98 Z" fill="#0F172A" />
            <Path d="M268 88 L294 90 L282 102 L262 98 Z" fill={`url(#body-${gid})`} stroke={pal.stroke} strokeWidth={1.2} />
            <Rect x={288} y={89} width={8} height={6} rx={2} fill="#DC2626" />
            <AlloyWheel cx={124} cy={138} r={31} gid={gid} />
            <AlloyWheel cx={264} cy={138} r={31} gid={gid} />
          </G>
        )}

        {/* === SEDAN / TÁXI (padrão executivo) === */}
        {!['SUV_4X4', 'PICKUP', 'VAN', 'MINIBUS', 'TOCA_TOCA', 'MOTO_CARRO', 'MOTO'].includes(style) && (
          <G>
            {/* Carroceria executiva 3 volumes */}
            <Path
              d="M36 128 L46 102 Q54 90 74 88 L112 84 L144 50 Q154 42 172 42 L238 42 Q256 42 268 54 L298 84 L330 92 Q342 96 344 114 L344 128 L334 146 L48 146 Z"
              fill={`url(#body-${gid})`}
              stroke={pal.stroke}
              strokeWidth={1.6}
            />
            <Path d="M150 47 L246 47 L260 56 L138 56 Z" fill={`url(#roof-${gid})`} />
            {/* Vidros laterais fumê */}
            <Path d="M118 84 L148 52 L196 52 L196 84 Z" fill={`url(#glass-${gid})`} />
            <Path d="M204 52 L244 52 Q254 52 262 60 L288 84 L204 84 Z" fill={`url(#glass-${gid})`} />
            {/* Reflexo diagonal */}
            <Path d="M132 82 L156 54 L176 54 L152 82 Z" fill={`url(#glare-${gid})`} />
            <Path d="M214 82 L232 54 L248 54 L230 82 Z" fill={`url(#glare-${gid})`} />
            {/* Vincos esportivos + portas */}
            <Line x1={96} y1={106} x2={316} y2={100} stroke={pal.dark} strokeOpacity={0.28} strokeWidth={1.5} />
            <Line x1={200} y1={84} x2={200} y2={140} stroke={pal.dark} strokeOpacity={0.42} strokeWidth={1.4} />
            <Rect x={174} y={96} width={16} height={4} rx={2} fill={pal.trim} />
            <Rect x={238} y={96} width={16} height={4} rx={2} fill={pal.trim} />
            {/* Retrovisor */}
            <Path d="M122 80 L138 80 L140 90 L124 90 Z" fill={pal.dark} />
            {/* Farol LED + seta âmbar + lanterna traseira */}
            <Path d="M40 104 L74 100 L72 114 L38 115 Z" fill={`url(#lamp-${gid})`} stroke="#64748B" strokeWidth={0.8} />
            <Rect x={40} y={116} width={12} height={4} rx={2} fill="#F59E0B" />
            <Path d="M324 98 L342 98 L344 114 L320 114 Z" fill="#DC2626" />
            <Rect x={332} y={102} width={8} height={4} rx={1} fill="#FEE2E2" />
            {/* Caixas de roda escuras */}
            <Path d="M70 146 A 30 30 0 0 1 130 146" fill="#0F172A" fillOpacity={0.82} />
            <Path d="M236 146 A 30 30 0 0 1 296 146" fill="#0F172A" fillOpacity={0.82} />
            <AlloyWheel cx={100} cy={146} r={24} gid={gid} />
            <AlloyWheel cx={266} cy={146} r={24} gid={gid} />
          </G>
        )}
      </Svg>
    </View>
  );
}