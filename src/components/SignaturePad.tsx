import { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine } from 'lucide-react';

interface SignaturePadProps {
  value: string;
  customerName: string;
  onChange: (dataUrl: string) => void;
}

export function SignaturePad({ value, customerName, onChange }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(false);
  const [isDrawing, setIsDrawing] = useState(false);

  // Sync external signature data URL onto canvas (e.g. switching appointments or clearing)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!value) {
      hasStrokeRef.current = false;
      return;
    }

    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      hasStrokeRef.current = true;
    };
    img.src = value;
  }, [value]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPoint(e);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111418';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();

    drawingRef.current = true;
    hasStrokeRef.current = true;
    setIsDrawing(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    if (hasStrokeRef.current) {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    hasStrokeRef.current = false;
    onChange('');
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#111418]">
          <PenLine className="h-3.5 w-3.5 text-[#9A5B13]" aria-hidden="true" />
          <span>Assinatura digital do cliente</span>
          <span className="font-normal text-[#6E7785]">
            {value ? '· Capturada' : '· Opcional'}
          </span>
        </div>
        {value && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#525B67] hover:text-[#B91C1C]"
          >
            <Eraser className="h-3.5 w-3.5" />
            Limpar assinatura
          </button>
        )}
      </div>

      <div
        className={`keep-light-surface relative overflow-hidden rounded-lg border bg-[#FAFBFD] transition-colors ${
          isDrawing ? 'border-[#9A5B13] bg-white' : 'border-dashed border-[#C6CCD5]'
        }`}
      >
        <canvas
          ref={canvasRef}
          width={680}
          height={150}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          aria-label="Área para assinatura digital do cliente"
          className="block h-28 w-full touch-none cursor-crosshair"
        />

        {!value && !isDrawing && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xs text-[#6E7785]">
              Assine aqui com o dedo ou mouse
            </span>
          </div>
        )}

        <div
          className="pointer-events-none mx-6 mb-3 border-t border-[#D4D9E2] pt-1 text-center text-[10.5px] text-[#6E7785]"
          aria-hidden="true"
        >
          {customerName.trim() || 'Cliente'} — Ciente da vistoria e dos serviços
        </div>
      </div>
    </div>
  );
}
