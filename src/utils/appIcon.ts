import { getAuthHeaders, notifyIfUnauthorized } from './authApi';

export type AppIconFit = 'contain' | 'cover';
export type AppIconBg = '#111418' | '#FFFFFF';

export interface AppIconOptions {
  size?: number;
  bg?: AppIconBg;
  fit?: AppIconFit;
  paddingRatio?: number;
}

export interface AppIconBundle {
  icon180: string;
  icon192: string;
  icon512: string;
  iconMaskable512: string;
}

export interface ServerAppIconMeta {
  custom: boolean;
  version: number;
  updatedAt: string;
  iconUrl: string;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|svg|gif|bmp|avif|heic|heif)$/i;

/**
 * Checks whether a selected file is an image, handling Android/MIUI pickers
 * that sometimes return an empty MIME type for gallery photos.
 */
export function isLikelyImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  if (!file.type || file.type === 'application/octet-stream') {
    return IMAGE_EXT_RE.test(file.name || '');
  }
  return false;
}

/**
 * Generates an inline opaque PNG data URL of the default Star Studio emblem
 * so mobile browsers can always read a real bitmap icon.
 */
export function buildDefaultStarIconDataUrl(size = 192): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#111418';
  ctx.fillRect(0, 0, size, size);

  const s = size / 64;
  ctx.fillStyle = '#D99B4E';
  ctx.beginPath();
  ctx.moveTo(32 * s, 12 * s);
  ctx.lineTo(36.9 * s, 27.1 * s);
  ctx.lineTo(52 * s, 32 * s);
  ctx.lineTo(36.9 * s, 36.9 * s);
  ctx.lineTo(32 * s, 52 * s);
  ctx.lineTo(27.1 * s, 36.9 * s);
  ctx.lineTo(12 * s, 32 * s);
  ctx.lineTo(27.1 * s, 27.1 * s);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#111418';
  ctx.beginPath();
  ctx.arc(32 * s, 32 * s, 4.3 * s, 0, Math.PI * 2);
  ctx.fill();

  return canvas.toDataURL('image/png');
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem'));
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  });
}

/**
 * Renders any image source (data URL, blob URL, or same-origin path) into a crisp
 * opaque square PNG suitable for Android Home Screen shortcuts and iOS apple-touch-icon.
 */
export function renderSquareAppIconFromSource(
  src: string,
  { size = 192, bg = '#111418', fit = 'contain', paddingRatio = 0.14 }: AppIconOptions = {}
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onerror = () => reject(new Error('Formato de imagem inválido'));
    img.onload = () => {
      const iw = img.naturalWidth || img.width || size;
      const ih = img.naturalHeight || img.height || size;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas indisponível'));
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);

      if (fit === 'cover') {
        const scale = Math.max(size / iw, size / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
      } else {
        const pad = Math.round(size * paddingRatio);
        const inner = Math.max(1, size - pad * 2);
        const scale = Math.min(inner / iw, inner / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
      }

      resolve(canvas.toDataURL('image/png'));
    };
    img.src = src;
  });
}

/**
 * Generates all required PWA/mobile home-screen PNG icon sizes from a single image source.
 */
export async function buildAppIconBundle(
  src: string,
  { bg = '#111418', fit = 'cover', paddingRatio = 0.14 }: Omit<AppIconOptions, 'size'> = {}
): Promise<AppIconBundle> {
  const [icon180, icon192, icon512, iconMaskable512] = await Promise.all([
    renderSquareAppIconFromSource(src, { size: 180, bg, fit, paddingRatio }),
    renderSquareAppIconFromSource(src, { size: 192, bg, fit, paddingRatio }),
    renderSquareAppIconFromSource(src, { size: 512, bg, fit, paddingRatio }),
    renderSquareAppIconFromSource(src, {
      size: 512,
      bg,
      fit,
      paddingRatio: fit === 'contain' ? Math.max(paddingRatio, 0.18) : paddingRatio,
    }),
  ]);
  return { icon180, icon192, icon512, iconMaskable512 };
}

/**
 * Reads an uploaded image file and generates the complete square opaque PNG icon bundle.
 */
export async function compressAppIconFile(
  file: File,
  options: Omit<AppIconOptions, 'size'> = {}
): Promise<{ rawDataUrl: string; iconDataUrl: string; bundle: AppIconBundle }> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const bundle = await buildAppIconBundle(rawDataUrl, options);
  return { rawDataUrl, iconDataUrl: bundle.icon192, bundle };
}

export function deriveShortAppName(studioName: string): string {
  const trimmed = studioName.trim();
  if (!trimmed) return 'Star Studio';
  return trimmed.length > 12 ? 'Star Studio' : trimmed;
}

export async function fetchServerAppIconMeta(): Promise<ServerAppIconMeta | null> {
  try {
    const res = await fetch('/api/app-icon', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<ServerAppIconMeta>;
    if (typeof data.version !== 'number') return null;
    return {
      custom: Boolean(data.custom),
      version: Math.floor(data.version),
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
      iconUrl: typeof data.iconUrl === 'string' ? data.iconUrl : `/pwa-192x192.png?v=${data.version}`,
    };
  } catch {
    return null;
  }
}

export async function fetchImageAsPngDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('image/png')) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Falha ao ler PNG'));
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function uploadAppIconToServer(
  bundle: AppIconBundle,
  studioName: string
): Promise<{ ok: boolean; version?: number; persistedOnDisk?: boolean }> {
  try {
    const res = await fetch('/api/app-icon', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        ...bundle,
        studioName: studioName.trim() || 'STAR STUDIO CAR',
        shortName: deriveShortAppName(studioName),
      }),
    });
    notifyIfUnauthorized(res.status);
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { ok?: boolean; version?: number; persistedOnDisk?: boolean };
    return {
      ok: Boolean(data.ok),
      version: typeof data.version === 'number' ? Math.floor(data.version) : Date.now(),
      persistedOnDisk: Boolean(data.persistedOnDisk),
    };
  } catch {
    return { ok: false };
  }
}

export async function resetAppIconOnServer(): Promise<{ ok: boolean; version?: number }> {
  try {
    const res = await fetch('/api/app-icon', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: getAuthHeaders(),
    });
    notifyIfUnauthorized(res.status);
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { ok?: boolean; version?: number };
    return {
      ok: Boolean(data.ok),
      version: typeof data.version === 'number' ? Math.floor(data.version) : Date.now(),
    };
  } catch {
    return { ok: false };
  }
}

/**
 * Removes any stale precached or runtime-cached PWA icons / manifest from Cache Storage
 * so Android Chrome and Safari always load the newly uploaded icon.
 */
export async function clearIconServiceWorkerCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    const targetRe = /\/(manifest\.webmanifest|pwa-.*\.png|apple-touch-icon\.png|favicon\.ico)(\?|$)/i;
    await Promise.all(
      keys.map(async (key) => {
        const cache = await window.caches.open(key);
        const requests = await cache.keys();
        await Promise.all(
          requests.filter((req) => targetRe.test(req.url)).map((req) => cache.delete(req))
        );
      })
    );
  } catch {
    // Ignore cache cleanup errors
  }
}

/**
 * Replaces icon <link> elements cleanly (remove + append fresh nodes) so Chromium's
 * FaviconDriver immediately updates, using exact bitmap sizes, and cache-busts
 * <link rel="manifest"> when a new server icon version is provided.
 */
export function syncDocumentAppIcons(
  pngDataUrl: string,
  options?: { manifestVersion?: number; appleDataUrl?: string }
): void {
  if (typeof document === 'undefined' || !pngDataUrl) return;

  const existingIcons = document.head.querySelectorAll<HTMLLinkElement>(
    'link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]'
  );
  existingIcons.forEach((node) => node.remove());

  const apple = document.createElement('link');
  apple.rel = 'apple-touch-icon';
  apple.sizes = '180x180';
  apple.href = options?.appleDataUrl || pngDataUrl;
  apple.setAttribute('data-app-icon', 'apple');
  document.head.appendChild(apple);

  const shortcut = document.createElement('link');
  shortcut.rel = 'shortcut icon';
  shortcut.type = 'image/png';
  shortcut.href = pngDataUrl;
  shortcut.setAttribute('data-app-icon', 'shortcut');
  document.head.appendChild(shortcut);

  const png192 = document.createElement('link');
  png192.rel = 'icon';
  png192.type = 'image/png';
  png192.sizes = '192x192';
  png192.href = pngDataUrl;
  png192.setAttribute('data-app-icon', 'png-192');
  document.head.appendChild(png192);

  if (options?.manifestVersion && Number.isFinite(options.manifestVersion)) {
    const ver = Math.floor(options.manifestVersion);
    const desiredHref = `/manifest.webmanifest?v=${ver}`;
    const existingManifests = document.head.querySelectorAll<HTMLLinkElement>('link[rel="manifest"]');
    const alreadyCurrent =
      existingManifests.length === 1 &&
      existingManifests[0].getAttribute('href') === desiredHref &&
      existingManifests[0].getAttribute('crossorigin') === 'use-credentials';
    if (!alreadyCurrent) {
      existingManifests.forEach((node) => node.remove());
      const manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      manifestLink.setAttribute('crossorigin', 'use-credentials');
      manifestLink.href = desiredHref;
      document.head.appendChild(manifestLink);
    }
  }
}
