import { useRef, useState } from 'react';
import { InspectionPhoto } from '../types';
import { compressImageFile } from '../utils/pix';
import { Camera, Expand, Trash2, X } from 'lucide-react';

interface InspectionPhotosSectionProps {
  photos: InspectionPhoto[];
  onChange: (photos: InspectionPhoto[]) => void;
  onError?: (msg: string) => void;
}

const MAX_PHOTOS = 8;

export function InspectionPhotosSection({
  photos,
  onChange,
  onError,
}: InspectionPhotosSectionProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [stage, setStage] = useState<'entrada' | 'saida'>('entrada');
  const [uploading, setUploading] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<InspectionPhoto | null>(null);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const slotsLeft = MAX_PHOTOS - photos.length;
    if (slotsLeft <= 0) {
      onError?.(`Limite de ${MAX_PHOTOS} fotos por agendamento atingido.`);
      return;
    }

    const toProcess = fileList.slice(0, slotsLeft);
    setUploading(true);
    try {
      const created: InspectionPhoto[] = [];
      for (const file of toProcess) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await compressImageFile(file, 900, 0.74);
        created.push({
          id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          label: stage === 'entrada' ? 'Avaria / Entrada' : 'Resultado / Saída',
          stage,
          dataUrl,
          createdAt: new Date().toISOString(),
        });
      }
      if (created.length > 0) {
        onChange([...photos, ...created]);
      }
      if (fileList.length > slotsLeft) {
        onError?.(`Apenas ${slotsLeft} foto(s) adicionada(s) (limite ${MAX_PHOTOS}).`);
      }
    } catch {
      onError?.('Não foi possível processar uma das imagens selecionadas.');
    } finally {
      setUploading(false);
    }
  };

  const handleUpdateLabel = (id: string, label: string) => {
    onChange(photos.map((p) => (p.id === id ? { ...p, label } : p)));
  };

  const handleRemove = (id: string) => {
    onChange(photos.filter((p) => p.id !== id));
    if (lightboxPhoto?.id === id) setLightboxPhoto(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#111418]">
          <Camera className="h-3.5 w-3.5 text-[#9A5B13]" aria-hidden="true" />
          <span>Fotos da vistoria</span>
          <span className="font-mono font-normal text-[#6E7785] tabular-nums">
            · {photos.length}/{MAX_PHOTOS}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#F0F2F5] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setStage('entrada')}
              className={`whitespace-nowrap rounded-md px-2 py-1 font-medium transition-colors ${
                stage === 'entrada'
                  ? 'bg-white text-[#111418] shadow-xs'
                  : 'text-[#525B67] hover:text-[#111418]'
              }`}
            >
              Entrada
            </button>
            <button
              type="button"
              onClick={() => setStage('saida')}
              className={`whitespace-nowrap rounded-md px-2 py-1 font-medium transition-colors ${
                stage === 'saida'
                  ? 'bg-white text-[#111418] shadow-xs'
                  : 'text-[#525B67] hover:text-[#111418]'
              }`}
            >
              Saída
            </button>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFilesSelected}
            className="hidden"
          />

          <button
            type="button"
            disabled={uploading || photos.length >= MAX_PHOTOS}
            onClick={() => inputRef.current?.click()}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Camera className="h-3.5 w-3.5" />
            {uploading ? 'Compactando...' : 'Anexar foto'}
          </button>
        </div>
      </div>

      {photos.length === 0 ? (
        <p className="text-xs text-[#6E7785]">
          Adicione fotos de riscos, amassados, rodas, vidros ou do resultado final. As imagens são
          otimizadas automaticamente e aparecem na impressão da OS.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((photo) => (
            <div key={photo.id} className="group space-y-1.5">
              <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-[#E3E6EC] bg-[#F5F6F8]">
                <img
                  src={photo.dataUrl}
                  alt={photo.label}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-x-0 top-0 flex items-center justify-end gap-1 bg-gradient-to-b from-black/55 to-transparent p-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => setLightboxPhoto(photo)}
                    aria-label={`Ampliar ${photo.label}`}
                    className="rounded bg-black/50 p-1 text-white hover:bg-black/75"
                  >
                    <Expand className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(photo.id)}
                    aria-label={`Remover ${photo.label}`}
                    className="rounded bg-black/50 p-1 text-white hover:bg-[#B91C1C]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div className="space-y-0.5">
                <p className="text-[10px] font-medium text-[#6E7785]">
                  {photo.stage === 'entrada' ? 'Entrada' : 'Saída'}
                </p>
                <input
                  type="text"
                  value={photo.label}
                  onChange={(e) => handleUpdateLabel(photo.id, e.target.value)}
                  aria-label="Legenda da foto"
                  className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-[11px] text-[#111418] hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lightbox modal */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-3xl overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] px-4 py-3 text-xs">
              <span className="font-medium text-[#111418]">
                {lightboxPhoto.stage === 'entrada' ? 'Entrada' : 'Saída'} · {lightboxPhoto.label}
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Fechar visualização"
                className="rounded p-1 text-[#525B67] hover:bg-[#F0F2F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={lightboxPhoto.dataUrl}
              alt={lightboxPhoto.label}
              referrerPolicy="no-referrer"
              className="max-h-[80vh] w-auto object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
