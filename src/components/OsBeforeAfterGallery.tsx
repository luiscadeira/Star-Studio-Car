import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type ClientOsPhotoRecord,
  deleteAdmOsPhoto,
  fetchAdmOsPhotoBlobUrl,
  fetchAdmOsPhotos,
  fetchClientOsPhotoBlobUrl,
  uploadAdmOsPhoto,
} from '../utils/clientPortalApi';

async function compressImageFileToDataUrl(file: File): Promise<string> {
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
    throw new Error(`Formato não suportado (${file.name}). Envie JPEG, PNG ou WebP.`);
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Erro ao ler arquivo ${file.name}.`));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(`Imagem inválida: ${file.name}.`));
      img.onload = () => {
        const maxSide = 1280;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.max(1, Math.round((height * maxSide) / width));
            width = maxSide;
          } else {
            width = Math.max(1, Math.round((width * maxSide) / height));
            height = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Falha ao processar imagem no navegador.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function AuthOsPhoto({
  photoId,
  mode,
  alt,
  className,
}: {
  photoId: number;
  mode: 'adm' | 'client';
  alt: string;
  className?: string;
}) {
  const [src, setSrc] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setFailed(false);
    setSrc('');

    const loader = mode === 'adm' ? fetchAdmOsPhotoBlobUrl : fetchClientOsPhotoBlobUrl;
    loader(photoId)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setSrc(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoId, mode]);

  if (failed) {
    return (
      <div className={`flex items-center justify-center bg-[#F2F4F7] text-[#6E7785] ${className ?? ''}`}>
        <ImageIcon className="h-5 w-5" />
      </div>
    );
  }
  if (!src) {
    return (
      <div className={`flex items-center justify-center bg-[#FAFBFD] text-[#9A5B13] ${className ?? ''}`}>
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }
  return <img src={src} alt={alt} className={className} />;
}

interface OsBeforeAfterGalleryProps {
  idOs: number;
  mode: 'adm' | 'client';
  initialPhotos?: ClientOsPhotoRecord[];
  canUpload?: boolean;
  onChanged?: () => void;
  onNotify?: (message: string, isError?: boolean) => void;
}

export function OsBeforeAfterGallery({
  idOs,
  mode,
  initialPhotos,
  canUpload = false,
  onChanged,
  onNotify,
}: OsBeforeAfterGalleryProps) {
  const [photos, setPhotos] = useState<ClientOsPhotoRecord[]>(initialPhotos ?? []);
  const [loading, setLoading] = useState(mode === 'adm');
  const [uploadTipo, setUploadTipo] = useState<'antes' | 'depois'>('antes');
  const [uploadLegenda, setUploadLegenda] = useState('');
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const loadAdmPhotos = useCallback(async () => {
    if (mode !== 'adm') return;
    setLoading(true);
    try {
      const res = await fetchAdmOsPhotos(idOs);
      setPhotos(res.photos);
    } catch {
      // Fall back silently to initialPhotos if provided
    } finally {
      setLoading(false);
    }
  }, [idOs, mode]);

  useEffect(() => {
    if (mode === 'adm') {
      void loadAdmPhotos();
    } else {
      setPhotos(initialPhotos ?? []);
    }
  }, [mode, idOs, initialPhotos, loadAdmPhotos]);

  const filePhotos = photos.filter((p) => p.hasFile);
  const antesPhotos = filePhotos.filter((p) => p.tipo === 'antes');
  const depoisPhotos = filePhotos.filter((p) => p.tipo === 'depois');
  const legacyPhotos = photos.filter((p) => !p.hasFile && p.legacyPath);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploading(true);
    let added = 0;
    try {
      for (const file of files) {
        const dataUrl = await compressImageFileToDataUrl(file);
        await uploadAdmOsPhoto(idOs, {
          tipo: uploadTipo,
          legenda: uploadLegenda.trim(),
          dataUrl,
        });
        added += 1;
      }
      setUploadLegenda('');
      await loadAdmPhotos();
      onChanged?.();
      onNotify?.(
        added === 1
          ? `Foto (${uploadTipo === 'antes' ? 'Antes' : 'Depois'}) anexada à OS!`
          : `${added} fotos (${uploadTipo === 'antes' ? 'Antes' : 'Depois'}) anexadas à OS!`
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao enviar imagem.', true);
    } finally {
      setUploading(false);
    }
  };

  const handleDeletePhoto = async (photoId: number) => {
    setDeletingId(photoId);
    try {
      await deleteAdmOsPhoto(photoId);
      setPhotos((prev) => prev.filter((p) => p.id !== photoId));
      onChanged?.();
      onNotify?.('Foto removida da OS.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao excluir foto.', true);
    } finally {
      setDeletingId(null);
    }
  };

  const openLightbox = (photoId: number) => {
    const idx = filePhotos.findIndex((p) => p.id === photoId);
    if (idx >= 0) setLightboxIndex(idx);
  };

  const renderGroup = (title: string, badgeTone: string, items: ClientOsPhotoRecord[]) => (
    <div className="space-y-2 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3">
      <div className="flex items-center justify-between">
        <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-bold uppercase ${badgeTone}`}>
          {title}
        </span>
        <span className="font-mono text-[11px] text-[#6E7785]">{items.length} foto(s)</span>
      </div>

      {items.length === 0 ? (
        <p className="py-5 text-center text-[11px] text-[#6E7785]">
          Nenhuma foto de "{title}" anexada.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {items.map((foto) => (
            <div
              key={foto.id}
              className="group relative overflow-hidden rounded-lg border border-[#DCE0E6] bg-white"
            >
              <button
                type="button"
                onClick={() => openLightbox(foto.id)}
                className="relative block aspect-[4/3] w-full overflow-hidden bg-[#F2F4F7]"
              >
                <AuthOsPhoto
                  photoId={foto.id}
                  mode={mode}
                  alt={foto.legenda || `${title} - OS ${idOs}`}
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
                <span className="absolute right-1.5 bottom-1.5 inline-flex h-6 w-6 items-center justify-center rounded bg-[#111418]/75 text-white opacity-90">
                  <Maximize2 className="h-3 w-3" />
                </span>
              </button>

              <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                <p className="truncate text-[10.5px] font-medium text-[#525B67]">
                  {foto.legenda || (foto.tipo === 'antes' ? 'Antes do serviço' : 'Resultado final')}
                </p>
                {canUpload && mode === 'adm' && (
                  <button
                    type="button"
                    disabled={deletingId === foto.id}
                    onClick={() => void handleDeletePhoto(foto.id)}
                    aria-label="Excluir foto"
                    className="shrink-0 rounded p-1 text-[#B42318] hover:bg-[#FEE2E2] disabled:opacity-40"
                  >
                    {deletingId === foto.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Trash2 className="h-3 w-3" />
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (mode === 'client' && filePhotos.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3 rounded-lg border border-[#E3E6EC] bg-white p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 font-bold text-[#111418]">
          <Camera className="h-3.5 w-3.5 text-[#9A5B13]" />
          <span>Fotos do Antes e Depois ({filePhotos.length})</span>
        </h4>
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A5B13]" />}
      </div>

      {canUpload && mode === 'adm' && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3">
          <div className="space-y-1">
            <label className="block text-[10.5px] font-semibold text-[#525B67]">Etapa</label>
            <div className="inline-flex overflow-hidden rounded-lg border border-[#DCE0E6] bg-white">
              <button
                type="button"
                onClick={() => setUploadTipo('antes')}
                className={`px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  uploadTipo === 'antes'
                    ? 'bg-[#9A5B13] text-white'
                    : 'text-[#525B67] hover:bg-[#FAFBFD]'
                }`}
              >
                Antes
              </button>
              <button
                type="button"
                onClick={() => setUploadTipo('depois')}
                className={`px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  uploadTipo === 'depois'
                    ? 'bg-[#0E7A46] text-white'
                    : 'text-[#525B67] hover:bg-[#FAFBFD]'
                }`}
              >
                Depois
              </button>
            </div>
          </div>

          <div className="min-w-[160px] flex-1 space-y-1">
            <label className="block text-[10.5px] font-semibold text-[#525B67]">
              Legenda / Parte do veículo (opcional)
            </label>
            <input
              type="text"
              maxLength={80}
              value={uploadLegenda}
              onChange={(e) => setUploadLegenda(e.target.value)}
              placeholder="Ex: Capô, Para-choque, Bancos..."
              className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs outline-none focus:border-[#9A5B13]"
            />
          </div>

          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#111418] px-3 text-[11px] font-semibold text-white hover:bg-[#232932]">
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>{uploading ? 'Enviando...' : 'Anexar fotos'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={uploading}
              onChange={(e) => void handleFilesSelected(e)}
              className="hidden"
            />
          </label>
        </div>
      )}

      {(filePhotos.length > 0 || mode === 'adm') && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {renderGroup(
            'Antes',
            'border-[#EBD2B0] bg-[#FEF6EB] text-[#9A5B13]',
            antesPhotos
          )}
          {renderGroup(
            'Depois',
            'border-[#B8E3CB] bg-[#ECFDF3] text-[#0E7A46]',
            depoisPhotos
          )}
        </div>
      )}

      {mode === 'adm' && legacyPhotos.length > 0 && (
        <div className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-2.5 text-[11px] text-[#6E7785]">
          <p className="font-semibold text-[#525B67]">
            Referências antigas do sistema legado ({legacyPhotos.length}):
          </p>
          <ul className="mt-1 space-y-0.5 font-mono text-[10.5px]">
            {legacyPhotos.map((lf) => (
              <li key={lf.id} className="truncate">
                [{lf.tipo}] {lf.legenda ? `${lf.legenda} · ` : ''}
                {lf.legacyPath}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxIndex !== null && filePhotos[lightboxIndex] && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[#111418]/85 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#161A20] text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-xs">
              <div className="flex items-center gap-2">
                <span
                  className={`rounded px-2 py-0.5 font-bold uppercase ${
                    filePhotos[lightboxIndex].tipo === 'antes'
                      ? 'bg-[#9A5B13] text-white'
                      : 'bg-[#0E7A46] text-white'
                  }`}
                >
                  {filePhotos[lightboxIndex].tipo === 'antes' ? 'Antes' : 'Depois'}
                </span>
                <span className="font-medium text-white/90">
                  {filePhotos[lightboxIndex].legenda || `Foto ${lightboxIndex + 1} de ${filePhotos.length}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                aria-label="Fechar ampliação"
                className="rounded p-1 text-white/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative flex flex-1 items-center justify-center bg-black/50 p-3">
              {filePhotos.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIndex((i) =>
                      i === null ? 0 : (i - 1 + filePhotos.length) % filePhotos.length
                    )
                  }
                  aria-label="Foto anterior"
                  className="absolute left-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}

              <AuthOsPhoto
                photoId={filePhotos[lightboxIndex].id}
                mode={mode}
                alt={filePhotos[lightboxIndex].legenda || 'Foto do serviço'}
                className="max-h-[72vh] w-auto max-w-full rounded object-contain"
              />

              {filePhotos.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIndex((i) => (i === null ? 0 : (i + 1) % filePhotos.length))
                  }
                  aria-label="Próxima foto"
                  className="absolute right-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/85"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
