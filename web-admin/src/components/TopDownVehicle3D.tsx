import React from 'react';

export interface TopDownVehicle3DProps {
  vehicleType?: string;
  vehicleColor?: string;
  isRiding?: boolean;
  isMoving?: boolean;
  isEmergency?: boolean;
  size?: number;
}

interface VehicleStyleSpec {
  bodyPrimary: string;
  bodySecondary: string;
  bodyHighlight: string;
  roof: string;
  trim: string;
  isTaxi: boolean;
  isMoto: boolean;
  isVan: boolean;
  isExec: boolean;
}

function resolveVehicleStyle(
  vehicleType?: string,
  vehicleColor?: string,
  isEmergency?: boolean
): VehicleStyleSpec {
  if (isEmergency) {
    return {
      bodyPrimary: '#EF4444',
      bodySecondary: '#7F1D1D',
      bodyHighlight: '#FCA5A5',
      roof: '#DC2626',
      trim: '#450A0A',
      isTaxi: false,
      isMoto: false,
      isVan: false,
      isExec: false,
    };
  }

  const type = String(vehicleType || 'PARTICULAR').toUpperCase();
  const color = String(vehicleColor || '').toLowerCase();

  if (type.includes('TAXI')) {
    return {
      bodyPrimary: '#FACC15',
      bodySecondary: '#B45309',
      bodyHighlight: '#FEF08A',
      roof: '#FDE047',
      trim: '#090D16',
      isTaxi: true,
      isMoto: false,
      isVan: false,
      isExec: false,
    };
  }

  if (type.includes('MOTO')) {
    return {
      bodyPrimary: '#F59E0B',
      bodySecondary: '#92400E',
      bodyHighlight: '#FDE68A',
      roof: '#F8FAFC',
      trim: '#090D16',
      isTaxi: false,
      isMoto: true,
      isVan: false,
      isExec: false,
    };
  }

  const isVan = type.includes('VAN') || type.includes('XL') || type.includes('CARGA');
  const isExec = type.includes('EXEC') || type.includes('COMFORT') || type.includes('VIP');

  if (isExec || color.includes('pret') || color.includes('black')) {
    return {
      bodyPrimary: '#1E293B',
      bodySecondary: '#020617',
      bodyHighlight: '#64748B',
      roof: '#0F172A',
      trim: '#020617',
      isTaxi: false,
      isMoto: false,
      isVan,
      isExec: true,
    };
  }

  if (color.includes('azul') || color.includes('blue')) {
    return {
      bodyPrimary: '#2563EB',
      bodySecondary: '#1E3A8A',
      bodyHighlight: '#60A5FA',
      roof: '#1D4ED8',
      trim: '#090D16',
      isTaxi: false,
      isMoto: false,
      isVan,
      isExec: false,
    };
  }

  if (color.includes('prata') || color.includes('cinz') || color.includes('silver') || color.includes('gray')) {
    return {
      bodyPrimary: '#CBD5E1',
      bodySecondary: '#64748B',
      bodyHighlight: '#F8FAFC',
      roof: '#94A3B8',
      trim: '#0F172A',
      isTaxi: false,
      isMoto: false,
      isVan,
      isExec: false,
    };
  }

  if (color.includes('vermelh') || color.includes('red')) {
    return {
      bodyPrimary: '#DC2626',
      bodySecondary: '#7F1D1D',
      bodyHighlight: '#F87171',
      roof: '#B91C1C',
      trim: '#090D16',
      isTaxi: false,
      isMoto: false,
      isVan,
      isExec: false,
    };
  }

  if (color.includes('verde') || color.includes('green')) {
    return {
      bodyPrimary: '#16A34A',
      bodySecondary: '#14532D',
      bodyHighlight: '#4ADE80',
      roof: '#15803D',
      trim: '#090D16',
      isTaxi: false,
      isMoto: false,
      isVan,
      isExec: false,
    };
  }

  if (color.includes('dourad') || color.includes('amarel') || color.includes('gold') || color.includes('yellow')) {
    return {
      bodyPrimary: '#EAB308',
      bodySecondary: '#A16207',
      bodyHighlight: '#FEF08A',
      roof: '#CA8A04',
      trim: '#090D16',
      isTaxi: false,
      isMoto: false,
      isVan,
      isExec: false,
    };
  }

  return {
    bodyPrimary: '#F8FAFC',
    bodySecondary: '#94A3B8',
    bodyHighlight: '#FFFFFF',
    roof: '#E2E8F0',
    trim: '#0F172A',
    isTaxi: false,
    isMoto: false,
    isVan,
    isExec: false,
  };
}

export function renderTopDownVehicleHtml(options: TopDownVehicle3DProps & { heading?: number; uid?: string }): string {
  const {
    vehicleType,
    vehicleColor,
    isRiding = false,
    isMoving = false,
    isEmergency = false,
    size = 56,
    heading = 0,
    uid = 'v3d',
  } = options;

  const v = resolveVehicleStyle(vehicleType, vehicleColor, isEmergency);
  const activeMotion = isMoving || isRiding || isEmergency;

  const ringColor = isEmergency
    ? 'rgba(239, 68, 68, 0.92)'
    : isRiding
    ? 'rgba(56, 189, 248, 0.78)'
    : 'rgba(16, 185, 129, 0.72)';

  const ringFill = isEmergency
    ? 'rgba(239, 68, 68, 0.22)'
    : isRiding
    ? 'rgba(56, 189, 248, 0.12)'
    : 'rgba(16, 185, 129, 0.10)';

  const beamColor = isEmergency ? '#FCA5A5' : isRiding ? '#BAE6FD' : '#FEF9C3';
  const beamOpacity = activeMotion ? '0.68' : '0.18';
  const svgSize = Math.round(size * 0.88);
  const ringSize = Math.round(size * 0.86);

  const svgMarkup = v.isMoto
    ? `<svg width="${svgSize}" height="${svgSize}" viewBox="0 0 64 64" fill="none" style="display:block;overflow:visible;">
        <defs>
          <linearGradient id="mb-${uid}" x1="32" y1="10" x2="32" y2="-4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="${beamColor}" stop-opacity="${beamOpacity}" />
            <stop offset="100%" stop-color="${beamColor}" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="mbody-${uid}" x1="22" y1="15" x2="42" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="${v.bodyHighlight}" />
            <stop offset="50%" stop-color="${v.bodyPrimary}" />
            <stop offset="100%" stop-color="${v.bodySecondary}" />
          </linearGradient>
        </defs>
        <polygon points="26,10 38,10 44,-3 20,-3" fill="url(#mb-${uid})" />
        <ellipse cx="33.2" cy="35.5" rx="10.5" ry="21.5" fill="rgba(2, 6, 23, 0.52)" />
        <rect x="29" y="7" width="6" height="13" rx="3" fill="#090D16" stroke="#334155" stroke-width="0.9" />
        <rect x="28" y="44" width="8" height="13" rx="3" fill="#090D16" stroke="#334155" stroke-width="0.9" />
        <path d="M23 22C23 15.5 41 15.5 41 22L38.5 44C38.5 48.5 25.5 48.5 25.5 44L23 22Z" fill="url(#mbody-${uid})" stroke="${v.trim}" stroke-width="2" />
        <rect x="18.5" y="20.5" width="27" height="3.8" rx="1.9" fill="#0F172A" />
        <circle cx="18" cy="22.4" r="2" fill="#38BDF8" />
        <circle cx="46" cy="22.4" r="2" fill="#38BDF8" />
        <rect x="26" y="40.5" width="12" height="8" rx="2.5" fill="#0F172A" stroke="#FACC15" stroke-width="1.2" />
        <circle cx="32" cy="30.5" r="7" fill="#F8FAFC" stroke="#0F172A" stroke-width="2" />
        <path d="M26.5 28.5C28.8 26 35.2 26 37.5 28.5" stroke="#0284C7" stroke-width="2.4" stroke-linecap="round" />
        <circle cx="32" cy="10.2" r="2.7" fill="#FEF08A" />
        <rect x="29.5" y="49" width="5" height="2.2" rx="1.1" fill="#EF4444" />
      </svg>`
    : `<svg width="${svgSize}" height="${svgSize}" viewBox="0 0 64 64" fill="none" style="display:block;overflow:visible;">
        <defs>
          <linearGradient id="bm-${uid}" x1="32" y1="8" x2="32" y2="-5" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="${beamColor}" stop-opacity="${beamOpacity}" />
            <stop offset="100%" stop-color="${beamColor}" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="bd-${uid}" x1="15" y1="6" x2="49" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="${v.bodyHighlight}" />
            <stop offset="45%" stop-color="${v.bodyPrimary}" />
            <stop offset="100%" stop-color="${v.bodySecondary}" />
          </linearGradient>
          <linearGradient id="gl-${uid}" x1="20" y1="14" x2="44" y2="25" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#020617" />
            <stop offset="50%" stop-color="#1E293B" />
            <stop offset="100%" stop-color="#090D16" />
          </linearGradient>
          <linearGradient id="rf-${uid}" x1="22" y1="24" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="${v.bodyHighlight}" />
            <stop offset="100%" stop-color="${v.roof}" />
          </linearGradient>
        </defs>
        <polygon points="18,8 26,8 30,-4 12,-4" fill="url(#bm-${uid})" />
        <polygon points="38,8 46,8 52,-4 34,-4" fill="url(#bm-${uid})" />
        <ellipse cx="33.5" cy="35.2" rx="17.2" ry="26.2" fill="rgba(2, 6, 23, 0.56)" />
        <rect x="12.5" y="13.5" width="4.8" height="9.8" rx="2.2" fill="#090D16" stroke="#334155" stroke-width="0.8" />
        <rect x="46.7" y="13.5" width="4.8" height="9.8" rx="2.2" fill="#090D16" stroke="#334155" stroke-width="0.8" />
        <rect x="12.5" y="40.5" width="4.8" height="9.8" rx="2.2" fill="#090D16" stroke="#334155" stroke-width="0.8" />
        <rect x="46.7" y="40.5" width="4.8" height="9.8" rx="2.2" fill="#090D16" stroke="#334155" stroke-width="0.8" />
        <path d="M16.5 20.5L12 22.2L13.2 25L17 23.8Z" fill="${v.bodyPrimary}" stroke="${v.trim}" stroke-width="1.2" />
        <path d="M47.5 20.5L52 22.2L50.8 25L47 23.8Z" fill="${v.bodyPrimary}" stroke="${v.trim}" stroke-width="1.2" />
        <rect x="16" y="${v.isVan ? '5' : '7'}" width="32" height="${v.isVan ? '54' : '50'}" rx="${v.isVan ? '9.5' : '12'}" fill="url(#bd-${uid})" stroke="${v.trim}" stroke-width="2.1" />
        <path d="M22.5 10L24.2 15.8" stroke="rgba(255,255,255,0.52)" stroke-width="1.3" stroke-linecap="round" />
        <path d="M41.5 10L39.8 15.8" stroke="rgba(255,255,255,0.52)" stroke-width="1.3" stroke-linecap="round" />
        <path d="M32 9.5V15" stroke="rgba(255,255,255,0.28)" stroke-width="1" stroke-linecap="round" />
        <path d="M20 17.2C21.2 13.5 42.8 13.5 44 17.2L41.5 24.4H22.5L20 17.2Z" fill="url(#gl-${uid})" />
        <path d="M23.5 17.2C27.2 15.8 36.8 15.8 40.5 17.2" stroke="rgba(255,255,255,0.45)" stroke-width="1.3" stroke-linecap="round" />
        <path d="M18.6 25.2L21.3 26.3V41.5L18.6 42.5Z" fill="#090D16" />
        <path d="M45.4 25.2L42.7 26.3V41.5L45.4 42.5Z" fill="#090D16" />
        <path d="M22.5 43.2H41.5L43 49.6C41.8 52 22.2 52 21 49.6L22.5 43.2Z" fill="url(#gl-${uid})" />
        <rect x="21.8" y="24.8" width="20.4" height="${v.isVan ? '20.2' : '18'}" rx="4.6" fill="url(#rf-${uid})" stroke="rgba(15,23,42,0.34)" stroke-width="1" />
        ${
          v.isExec && !isEmergency
            ? '<rect x="24.5" y="27.2" width="15" height="8.5" rx="2.2" fill="#020617" stroke="rgba(148,163,184,0.45)" stroke-width="0.9" />'
            : ''
        }
        ${
          v.isVan && !isEmergency
            ? '<line x1="24.5" y1="26.5" x2="24.5" y2="43.5" stroke="rgba(15,23,42,0.45)" stroke-width="1.4" stroke-linecap="round" /><line x1="39.5" y1="26.5" x2="39.5" y2="43.5" stroke="rgba(15,23,42,0.45)" stroke-width="1.4" stroke-linecap="round" />'
            : ''
        }
        ${
          isEmergency
            ? '<rect x="23.5" y="30.5" width="8.5" height="4.8" rx="1.5" fill="#EF4444" stroke="#FFFFFF" stroke-width="1" /><rect x="32" y="30.5" width="8.5" height="4.8" rx="1.5" fill="#2563EB" stroke="#FFFFFF" stroke-width="1" />'
            : v.isTaxi
            ? '<rect x="24.5" y="31" width="15" height="5.2" rx="2.2" fill="#090D16" stroke="#FACC15" stroke-width="0.8" /><rect x="26.8" y="32.2" width="10.4" height="2.8" rx="1.1" fill="#FACC15" />'
            : ''
        }
        <rect x="19" y="8.4" width="7" height="2.7" rx="1.35" fill="#FEF9C3" />
        <rect x="38" y="8.4" width="7" height="2.7" rx="1.35" fill="#FEF9C3" />
        <rect x="19" y="54" width="7" height="2.4" rx="1.2" fill="#EF4444" />
        <rect x="38" y="54" width="7" height="2.4" rx="1.2" fill="#EF4444" />
      </svg>`;

  return `<div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;transform:rotate(${heading.toFixed(1)}deg);will-change:transform;">
    <div style="position:absolute;width:${ringSize}px;height:${ringSize}px;border-radius:50%;background:${ringFill};border:1.5px solid ${ringColor};box-shadow:0 0 12px ${ringColor};"></div>
    <div style="position:relative;z-index:2;">${svgMarkup}</div>
  </div>`;
}

export function TopDownVehicle3D({
  vehicleType,
  vehicleColor,
  isRiding = false,
  isMoving = false,
  isEmergency = false,
  size = 58,
}: TopDownVehicle3DProps) {
  const uid = React.useId().replace(/:/g, '');
  const html = React.useMemo(
    () =>
      renderTopDownVehicleHtml({
        vehicleType,
        vehicleColor,
        isRiding,
        isMoving,
        isEmergency,
        size,
        heading: 0,
        uid,
      }),
    [vehicleType, vehicleColor, isRiding, isMoving, isEmergency, size, uid]
  );

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}