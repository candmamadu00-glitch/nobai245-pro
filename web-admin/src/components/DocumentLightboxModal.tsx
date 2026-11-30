import React, { useEffect, useState } from 'react';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Download,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Maximize2,
} from 'lucide-react';

export interface LightboxDocumentItem {
  label: string;
  url?: string;
}

interface DocumentLightboxModalProps {
  isOpen: boolean;
  documents: LightboxDocumentItem[];
  initialIndex: number;
  subjectName?: string;
  onClose: () => void;
}

export const DocumentLightboxModal: React.FC<DocumentLightboxModalProps> = ({
  isOpen,
  documents,
  initialIndex,
  subjectName,
  onClose,
}) => {
  const validDocs = documents.filter((d) => Boolean(d.url));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    const safeIdx = Math.max(0, Math.min(initialIndex, Math.max(0, validDocs.length - 1)));
    setCurrentIndex(safeIdx);
    setZoom(1);
    setRotation(0);
  }, [isOpen, initialIndex, validDocs.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowRight' && validDocs.length > 1) {
        setCurrentIndex((prev) => (prev + 1) % validDocs.length);
        setZoom(1);
        setRotation(0);
      } else if (e.key === 'ArrowLeft' && validDocs.length > 1) {
        setCurrentIndex((prev) => (prev - 1 + validDocs.length) % validDocs.length);
        setZoom(1);
        setRotation(0);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))));
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isOpen, validDocs.length, onClose]);

  if (!isOpen || validDocs.length === 0) return null;

  const currentDoc = validDocs[currentIndex] || validDocs[0];

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev - 1 + validDocs.length) % validDocs.length);
    setZoom(1);
    setRotation(0);
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % validDocs.length);
    setZoom(1);
    setRotation(0);
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        backgroundColor: 'rgba(2, 6, 23, 0.94)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
      }}
    >
      {/* Barra Superior */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '14px 24px',
          backgroundColor: 'rgba(15, 23, 42, 0.92)',
          borderBottom: '1px solid rgba(148, 163, 184, 0.18)',
          color: '#F8FAFC',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#FFFFFF' }}>
            {currentDoc.label}
            {validDocs.length > 1 && (
              <span style={{ marginLeft: '10px', fontSize: '12px', color: '#94A3B8', fontWeight: 500 }}>
                ({currentIndex + 1} de {validDocs.length})
              </span>
            )}
          </div>
          {subjectName && (
            <div style={{ fontSize: '12px', color: '#94A3B8', marginTop: '2px' }}>
              Motorista: {subjectName}
            </div>
          )}
        </div>

        {/* Controles de Zoom / Rotação / Download */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            title="Diminuir Zoom (-)"
            style={toolbarBtnStyle}
          >
            <ZoomOut size={16} />
          </button>
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#E2E8F0', minWidth: '46px', textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
            title="Aumentar Zoom (+)"
            style={toolbarBtnStyle}
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setRotation(0);
            }}
            title="Ajustar à Tela"
            style={toolbarBtnStyle}
          >
            <Maximize2 size={15} />
            <span style={{ fontSize: '12px' }}>100%</span>
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            title="Girar 90°"
            style={toolbarBtnStyle}
          >
            <RotateCw size={16} />
            <span style={{ fontSize: '12px' }}>Girar</span>
          </button>

          {currentDoc.url && (
            <>
              <a
                href={currentDoc.url}
                target="_blank"
                rel="noopener noreferrer"
                title="Abrir original em nova aba"
                style={{ ...toolbarBtnStyle, textDecoration: 'none' }}
              >
                <ExternalLink size={15} />
                <span style={{ fontSize: '12px' }}>Nova Aba</span>
              </a>
              <a
                href={currentDoc.url}
                download
                title="Baixar imagem"
                style={{ ...toolbarBtnStyle, textDecoration: 'none' }}
              >
                <Download size={15} />
                <span style={{ fontSize: '12px' }}>Baixar</span>
              </a>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            title="Fechar (ESC)"
            style={{
              ...toolbarBtnStyle,
              backgroundColor: '#DC2626',
              borderColor: '#EF4444',
              color: '#FFFFFF',
              marginLeft: '6px',
            }}
          >
            <X size={18} />
            <span style={{ fontSize: '12px', fontWeight: 700 }}>Fechar</span>
          </button>
        </div>
      </div>

      {/* Área Central da Imagem */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          flex: 1,
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'auto',
          padding: '24px',
        }}
      >
        {validDocs.length > 1 && (
          <button
            type="button"
            onClick={handlePrev}
            title="Documento Anterior (←)"
            style={{
              position: 'fixed',
              left: '20px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '46px',
              height: '46px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.35)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 10,
            }}
          >
            <ChevronLeft size={24} />
          </button>
        )}

        <img
          src={currentDoc.url}
          alt={currentDoc.label}
          onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
          style={{
            maxWidth: zoom === 1 ? '90vw' : 'none',
            maxHeight: zoom === 1 ? '76vh' : 'none',
            objectFit: 'contain',
            borderRadius: '10px',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.75)',
            transform: `scale(${zoom}) rotate(${rotation}deg)`,
            transition: 'transform 0.18s ease-out',
            cursor: zoom > 1 ? 'zoom-out' : 'zoom-in',
          }}
        />

        {validDocs.length > 1 && (
          <button
            type="button"
            onClick={handleNext}
            title="Próximo Documento (→)"
            style={{
              position: 'fixed',
              right: '20px',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '46px',
              height: '46px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(15, 23, 42, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.35)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              zIndex: 10,
            }}
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>

      {/* Miniaturas Inferiores */}
      {validDocs.length > 1 && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '12px',
            padding: '12px 20px',
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            borderTop: '1px solid rgba(148, 163, 184, 0.18)',
          }}
        >
          {validDocs.map((doc, idx) => {
            const active = idx === currentIndex;
            return (
              <button
                key={`${doc.label}-${idx}`}
                type="button"
                onClick={() => {
                  setCurrentIndex(idx);
                  setZoom(1);
                  setRotation(0);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: active ? '2px solid #22C55E' : '1px solid rgba(148, 163, 184, 0.3)',
                  backgroundColor: active ? 'rgba(34, 197, 94, 0.18)' : 'rgba(30, 41, 59, 0.85)',
                  color: active ? '#4ADE80' : '#CBD5E1',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <img
                  src={doc.url}
                  alt={doc.label}
                  style={{ width: '28px', height: '28px', borderRadius: '4px', objectFit: 'cover' }}
                />
                <span>{doc.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const toolbarBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '7px 11px',
  borderRadius: '8px',
  backgroundColor: 'rgba(30, 41, 59, 0.95)',
  border: '1px solid rgba(148, 163, 184, 0.3)',
  color: '#F8FAFC',
  cursor: 'pointer',
  fontWeight: 600,
};