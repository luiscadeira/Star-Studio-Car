import { useCallback, useRef, useState } from 'react';
import { Maximize2, MoveHorizontal } from 'lucide-react';

interface BeforeAfterSliderProps {
  beforeUrl: string;
  afterUrl: string;
  alt: string;
  accentColor?: string;
  aspectClassName?: string;
  onExpand?: () => void;
}

export function BeforeAfterSlider({
  beforeUrl,
  afterUrl,
  alt,
  accentColor = '#9A5B13',
  aspectClassName = 'aspect-[4/3]',
  onExpand,
}: BeforeAfterSliderProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState(50);
  const [dragging, setDragging] = useState(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rawPct = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(100, Math.max(0, rawPct));
    setPosition(clamped);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button[data-slider-action="true"]')) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer already released
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setPosition((p) => Math.max(0, p - 5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setPosition((p) => Math.min(100, p + 5));
    }
  };

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label={`Comparador Antes e Depois: ${alt}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(position)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className={`group relative w-full select-none overflow-hidden bg-[#111418] outline-none touch-pan-y cursor-ew-resize ${aspectClassName}`}
    >
      {/* Base layer: DEPOIS (right side / full background) */}
      <img
        src={afterUrl}
        alt={`${alt} — Depois`}
        referrerPolicy="no-referrer"
        draggable={false}
        className="pointer-events-none h-full w-full object-cover"
      />

      {/* Clipped top layer: ANTES (left side up to position%) */}
      <img
        src={beforeUrl}
        alt={`${alt} — Antes`}
        referrerPolicy="no-referrer"
        draggable={false}
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      {/* Vertical Divider Line + Center Handle */}
      <div
        style={{ left: `${position}%` }}
        className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-white/95 shadow-[0_0_8px_rgba(0,0,0,0.45)]"
      >
        <div
          style={{ borderColor: accentColor }}
          className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-white text-[#111418] shadow-md transition-transform group-hover:scale-105"
        >
          <MoveHorizontal className="h-4 w-4" />
        </div>
      </div>

      {/* Quick Tap Badges + Optional Expand Lightbox Button */}
      <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex items-center justify-between gap-2">
        <button
          type="button"
          data-slider-action="true"
          onClick={() => setPosition(100)}
          className={`pointer-events-auto rounded-md px-2 py-1 text-[10px] font-bold tracking-wide uppercase backdrop-blur-xs transition-opacity ${
            position > 12 ? 'bg-black/65 text-white' : 'bg-black/40 text-white/75'
          }`}
        >
          Antes
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-slider-action="true"
            onClick={() => setPosition(0)}
            style={position < 88 ? { backgroundColor: accentColor } : undefined}
            className={`pointer-events-auto rounded-md px-2 py-1 text-[10px] font-bold tracking-wide uppercase backdrop-blur-xs transition-opacity ${
              position < 88 ? 'text-white' : 'bg-black/45 text-white/80'
            }`}
          >
            Depois
          </button>
          {onExpand && (
            <button
              type="button"
              data-slider-action="true"
              onClick={onExpand}
              aria-label={`Ampliar ${alt}`}
              title="Ampliar comparativo"
              className="pointer-events-auto inline-flex h-6 w-6 items-center justify-center rounded-md bg-black/65 text-white backdrop-blur-xs transition-colors hover:bg-black/85"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Bottom Split Hint Bar */}
      <div className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 z-20 flex items-center justify-center">
        <button
          type="button"
          data-slider-action="true"
          onClick={() => setPosition(50)}
          className="pointer-events-auto rounded-md bg-black/60 px-2.5 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-xs hover:bg-black/80"
        >
          Arraste para comparar ({Math.round(position)}%)
        </button>
      </div>
    </div>
  );
}
