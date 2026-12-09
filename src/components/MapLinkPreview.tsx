import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, MapPin, RefreshCw } from 'lucide-react';
import { getAuthHeaders, notifyIfUnauthorized } from '../utils/authApi';

interface MapLinkPreviewProps {
  mapsUrl: string;
  fallbackAddress?: string;
}

interface ResolvedMapState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  embedUrl?: string;
  osmUrl?: string;
  label?: string;
  lat?: number;
  lng?: number;
  error?: string;
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function MapLinkPreview({ mapsUrl, fallbackAddress = '' }: MapLinkPreviewProps) {
  const [state, setState] = useState<ResolvedMapState>({ status: 'idle' });
  const [refreshTick, setRefreshTick] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  const trimmedUrl = mapsUrl.trim();
  const trimmedFallback = fallbackAddress.trim();

  const resolveMap = useCallback(async (urlToResolve: string, fallback: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setState((prev) => ({
      ...prev,
      status: 'loading',
      error: undefined,
    }));

    try {
      const params = new URLSearchParams({ url: urlToResolve });
      if (fallback) params.set('fallback', fallback);

      const res = await fetch(`/api/maps/resolve?${params.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: getAuthHeaders(),
        signal: controller.signal,
      });
      notifyIfUnauthorized(res.status);

      const data = (await res.json()) as {
        ok?: boolean;
        embedUrl?: string;
        osmUrl?: string;
        label?: string;
        lat?: number;
        lng?: number;
        error?: string;
      };

      if (controller.signal.aborted) return;

      if (
        data.ok &&
        typeof data.embedUrl === 'string' &&
        data.embedUrl.startsWith('https://www.openstreetmap.org/export/embed.html?')
      ) {
        setState({
          status: 'ready',
          embedUrl: data.embedUrl,
          osmUrl:
            typeof data.osmUrl === 'string' && data.osmUrl.startsWith('https://www.openstreetmap.org/')
              ? data.osmUrl
              : undefined,
          label: typeof data.label === 'string' ? data.label : undefined,
          lat: typeof data.lat === 'number' ? data.lat : undefined,
          lng: typeof data.lng === 'number' ? data.lng : undefined,
        });
      } else {
        setState({
          status: 'error',
          label: typeof data.label === 'string' ? data.label : undefined,
          error:
            data.error ||
            'Informe um link válido do Google Maps (maps.app.goo.gl ou google.com/maps).',
        });
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setState({
        status: 'error',
        error: 'Não foi possível carregar a prévia do mapa agora.',
      });
    }
  }, []);

  useEffect(() => {
    if (!trimmedUrl) {
      abortRef.current?.abort();
      setState({ status: 'idle' });
      return;
    }

    const timer = window.setTimeout(() => {
      void resolveMap(trimmedUrl, trimmedFallback);
    }, refreshTick === 0 ? 180 : 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [trimmedUrl, trimmedFallback, refreshTick, resolveMap]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!trimmedUrl) return null;

  const safeExternalUrl = isSafeHttpsUrl(trimmedUrl) ? trimmedUrl : '';

  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-[#DCE0E6] bg-[#FAFBFD]">
      {state.status === 'ready' && state.embedUrl ? (
        <div className="keep-light-surface relative h-48 w-full bg-[#ECEFF3] sm:h-56">
          <iframe
            src={state.embedUrl}
            title="Prévia do mapa da localização do estúdio"
            loading="lazy"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin"
            className="h-full w-full border-0 dark:brightness-95 dark:contrast-105"
          />
        </div>
      ) : state.status === 'loading' ? (
        <div className="flex h-40 w-full flex-col items-center justify-center gap-2 bg-[#F3F5F8] px-4 text-xs text-[#525B67]">
          <Loader2 className="h-5 w-5 animate-spin text-[#9A5B13]" />
          <span>Localizando mapa pelo link...</span>
        </div>
      ) : (
        <div className="flex min-h-[92px] w-full flex-col items-center justify-center gap-1.5 bg-[#F3F5F8] px-4 py-4 text-center text-xs text-[#525B67]">
          <MapPin className="h-4 w-4 text-[#9A5B13]" />
          <p className="max-w-md leading-relaxed">
            {state.error || 'Prévia do mapa indisponível para este link.'}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEFF3] px-3 py-2 text-[11px]">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[#525B67]">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" aria-hidden="true" />
          <span className="truncate font-medium text-[#111418]">
            {state.label || 'Localização do estúdio'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 text-[#6E7785]">
          {state.status === 'ready' && (
            <a
              href={state.osmUrl || 'https://www.openstreetmap.org/copyright'}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden text-[10px] hover:underline sm:inline"
            >
              © OpenStreetMap
            </a>
          )}
          <button
            type="button"
            disabled={state.status === 'loading'}
            onClick={() => setRefreshTick((n) => n + 1)}
            title="Atualizar prévia do mapa"
            className="inline-flex items-center gap-1 font-medium text-[#525B67] transition-colors hover:text-[#111418] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${state.status === 'loading' ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
          {safeExternalUrl && (
            <a
              href={safeExternalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#9A5B13] hover:underline"
            >
              <span>Abrir no Maps</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
