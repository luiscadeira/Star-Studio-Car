import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StarStudioDatabase, type ExportArtifactKey } from './server/starDatabase.ts';
import { AgendamentoConflictError, StarStudioModules } from './server/starDatabaseModules.ts';
import { StarStudioAuth, type AuthUserProfile, type UserPermissions } from './server/starAuth.ts';
import { StarClientPortal, type ClientPortalUser } from './server/starClientPortal.ts';
import { StarCms } from './server/starCms.ts';
import { StarBackupManager } from './server/starBackupManager.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');
const DIST_DIR = path.resolve(ROOT_DIR, 'dist');
const DEFAULT_BACKUP_DIR = path.resolve(ROOT_DIR, '.default-app-icons');
const META_FILENAME = 'app-icon-meta.json';

const ICON_FILES = {
  icon180: { filename: 'apple-touch-icon.png', expectedSize: 180 },
  icon192: { filename: 'pwa-192x192.png', expectedSize: 192 },
  icon512: { filename: 'pwa-512x512.png', expectedSize: 512 },
  iconMaskable512: { filename: 'pwa-maskable-512x512.png', expectedSize: 512 },
} as const;

type IconKey = keyof typeof ICON_FILES;

interface IconMeta {
  custom: boolean;
  version: number;
  updatedAt: string;
  studioName: string;
  shortName: string;
}

const DEFAULT_META: IconMeta = {
  custom: false,
  version: 1,
  updatedAt: '',
  studioName: 'STAR STUDIO CAR',
  shortName: 'Star Studio',
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_ICON_BYTES = 1_500_000;

const ALLOWED_MAP_LINK_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'google.com',
  'www.google.com',
  'maps.google.com',
  'google.com.br',
  'www.google.com.br',
  'maps.google.com.br',
]);

interface ResolvedMapPayload {
  ok: boolean;
  lat?: number;
  lng?: number;
  label?: string;
  embedUrl?: string;
  osmUrl?: string;
  source?: 'coords' | 'link_address' | 'fallback_address';
  error?: string;
}

const mapResolveCache = new Map<string, { expiresAt: number; data: ResolvedMapPayload }>();
const MAP_CACHE_TTL_MS = 60 * 60 * 1000;
const MAP_CACHE_MAX_ENTRIES = 60;

function parseAllowedMapUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_MAP_LINK_HOSTS.has(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -85 &&
    lat <= 85 &&
    lng >= -180 &&
    lng <= 180
  );
}

function extractCoordsFromMapUrl(url: URL): { lat: number; lng: number } | null {
  const full = `${url.pathname}${url.search}${url.hash}`;

  // Pattern 1: !3dLAT!4dLNG (exact pin coordinates in Google Maps data segment)
  const bangMatch = full.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (bangMatch) {
    const lat = Number.parseFloat(bangMatch[1]);
    const lng = Number.parseFloat(bangMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // Pattern 2: /@lat,lng,zoom
  const atMatch = full.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number.parseFloat(atMatch[1]);
    const lng = Number.parseFloat(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // Pattern 3: ?q=lat,lng or ?ll=lat,lng or ?query=lat,lng or ?center=lat,lng
  for (const key of ['q', 'll', 'query', 'center']) {
    const val = url.searchParams.get(key);
    if (!val) continue;
    const m = val.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      const lat = Number.parseFloat(m[1]);
      const lng = Number.parseFloat(m[2]);
      if (isValidLatLng(lat, lng)) return { lat, lng };
    }
  }

  return null;
}

function cleanMapLabel(raw: string): string {
  return raw
    .replace(/\+/g, ' ')
    .normalize('NFKC')
    .replace(/[\r\n\t\0<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function extractLabelFromMapUrl(url: URL): string {
  const placeMatch = url.pathname.match(/\/maps\/place\/([^/]+)/i);
  if (placeMatch?.[1]) {
    try {
      return cleanMapLabel(decodeURIComponent(placeMatch[1]));
    } catch {
      return cleanMapLabel(placeMatch[1]);
    }
  }

  const searchMatch = url.pathname.match(/\/maps\/search\/([^/]+)/i);
  if (searchMatch?.[1]) {
    try {
      return cleanMapLabel(decodeURIComponent(searchMatch[1]));
    } catch {
      return cleanMapLabel(searchMatch[1]);
    }
  }

  for (const key of ['q', 'query', 'destination']) {
    const val = url.searchParams.get(key);
    if (val && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(val.trim())) {
      return cleanMapLabel(val);
    }
  }

  return '';
}

async function expandAllowedMapUrl(initialUrl: URL): Promise<URL> {
  let current = initialUrl;
  const maxHops = 4;

  for (let hop = 0; hop < maxHops; hop++) {
    const host = current.hostname.toLowerCase();
    const isShortener = host === 'maps.app.goo.gl' || host === 'goo.gl';
    if (!isShortener && (extractCoordsFromMapUrl(current) || extractLabelFromMapUrl(current))) {
      return current;
    }

    const res = await fetch(current.toString(), {
      method: 'HEAD',
      redirect: 'manual',
      headers: {
        'User-Agent': 'StarStudioCarApp/1.0',
      },
      signal: AbortSignal.timeout(5000),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      let nextCandidate: URL;
      try {
        nextCandidate = new URL(location, current);
      } catch {
        break;
      }
      const allowedNext = parseAllowedMapUrl(nextCandidate.toString());
      if (!allowedNext) break;
      current = allowedNext;
      continue;
    }

    break;
  }

  return current;
}

async function geocodeWithNominatim(query: string): Promise<{ lat: number; lng: number } | null> {
  const cleaned = cleanMapLabel(query);
  if (cleaned.length < 4) return null;

  const params = new URLSearchParams({
    format: 'json',
    limit: '1',
    countrycodes: 'br',
    q: cleaned,
  });

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      method: 'GET',
      headers: {
        'User-Agent': 'StarStudioCarApp/1.0',
        Accept: 'application/json',
        'Accept-Language': 'pt-BR,pt;q=0.9',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ lat?: string; lon?: string }>;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const lat = Number.parseFloat(rows[0].lat ?? '');
    const lng = Number.parseFloat(rows[0].lon ?? '');
    if (!isValidLatLng(lat, lng)) return null;
    return { lat, lng };
  } catch {
    return null;
  }
}

function buildOsmUrls(lat: number, lng: number): { embedUrl: string; osmUrl: string } {
  const deltaLng = 0.0045;
  const deltaLat = 0.0028;
  const left = (lng - deltaLng).toFixed(6);
  const bottom = (lat - deltaLat).toFixed(6);
  const right = (lng + deltaLng).toFixed(6);
  const top = (lat + deltaLat).toFixed(6);
  const latStr = lat.toFixed(6);
  const lngStr = lng.toFixed(6);

  return {
    embedUrl: `https://www.openstreetmap.org/export/embed.html?bbox=${left}%2C${bottom}%2C${right}%2C${top}&layer=mapnik&marker=${latStr}%2C${lngStr}`,
    osmUrl: `https://www.openstreetmap.org/?mlat=${latStr}&mlon=${lngStr}#map=17/${latStr}/${lngStr}`,
  };
}

function buildAddressCandidates(rawLabel: string): string[] {
  const candidates: string[] = [];
  const pushUnique = (s: string) => {
    const t = s.trim();
    if (t.length >= 4 && !candidates.includes(t)) candidates.push(t);
  };

  // Strip business title prefix like "STAR Studio Car - R. São Félix, 101 - Bairro, Cidade - SP, CEP"
  const firstDash = rawLabel.indexOf(' - ');
  if (firstDash > 0 && firstDash < rawLabel.length - 6) {
    const afterName = rawLabel.slice(firstDash + 3).trim();
    pushUnique(afterName);
    // Replace " - " separators with commas for cleaner Nominatim matching
    pushUnique(afterName.replace(/\s+-\s+/g, ', '));
  }

  pushUnique(rawLabel.replace(/\s+-\s+/g, ', '));

  // CEP fallback inside label (e.g. 03823-190)
  const cepMatch = rawLabel.match(/\b(\d{5}-\d{3})\b/);
  if (cepMatch?.[1]) {
    pushUnique(`${cepMatch[1]}, Brasil`);
  }

  return candidates;
}

function setMapCache(key: string, data: ResolvedMapPayload): void {
  if (mapResolveCache.size >= MAP_CACHE_MAX_ENTRIES) {
    const oldestKey = mapResolveCache.keys().next().value;
    if (oldestKey) mapResolveCache.delete(oldestKey);
  }
  mapResolveCache.set(key, { expiresAt: Date.now() + MAP_CACHE_TTL_MS, data });
}

// In-memory cache ensures uploaded icons work even if container disk is ephemeral/read-only
const memoryIcons = new Map<string, Buffer>();
const defaultIcons = new Map<string, Buffer>();

function safeJoin(baseDir: string, filename: string): string {
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolved;
}

function readIconFromDisk(filename: string): Buffer | null {
  for (const dir of [PUBLIC_DIR, DIST_DIR]) {
    try {
      const target = safeJoin(dir, filename);
      if (fs.existsSync(target)) {
        return fs.readFileSync(target);
      }
    } catch {
      // Ignore unreadable path
    }
  }
  return null;
}

function writeFileIfPossible(baseDir: string, filename: string, content: Buffer | string): boolean {
  try {
    if (!fs.existsSync(baseDir)) return false;
    const target = safeJoin(baseDir, filename);
    fs.writeFileSync(target, content);
    return true;
  } catch {
    return false;
  }
}

function loadMetaFromDisk(): IconMeta {
  for (const dir of [PUBLIC_DIR, DIST_DIR]) {
    try {
      const target = safeJoin(dir, META_FILENAME);
      if (fs.existsSync(target)) {
        const parsed = JSON.parse(fs.readFileSync(target, 'utf8')) as Partial<IconMeta>;
        return {
          custom: Boolean(parsed.custom),
          version:
            typeof parsed.version === 'number' && Number.isFinite(parsed.version) && parsed.version > 0
              ? Math.floor(parsed.version)
              : 1,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
          studioName: sanitizeLabel(parsed.studioName, 60, DEFAULT_META.studioName),
          shortName: sanitizeLabel(parsed.shortName, 18, DEFAULT_META.shortName),
        };
      }
    } catch {
      // Ignore malformed metadata file
    }
  }
  return { ...DEFAULT_META };
}

function sanitizeLabel(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\r\n\t\0<>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

let currentMeta: IconMeta = loadMetaFromDisk();

function snapshotDefaultIcons(): void {
  try {
    if (!fs.existsSync(DEFAULT_BACKUP_DIR)) {
      fs.mkdirSync(DEFAULT_BACKUP_DIR, { recursive: true });
    }
  } catch {
    // Ignore if filesystem is read-only
  }

  for (const { filename } of Object.values(ICON_FILES)) {
    let backupBuf: Buffer | null = null;
    try {
      const backupPath = safeJoin(DEFAULT_BACKUP_DIR, filename);
      if (fs.existsSync(backupPath)) {
        backupBuf = fs.readFileSync(backupPath);
      } else {
        const diskBuf = readIconFromDisk(filename);
        if (diskBuf && !currentMeta.custom) {
          backupBuf = diskBuf;
          writeFileIfPossible(DEFAULT_BACKUP_DIR, filename, diskBuf);
        }
      }
    } catch {
      // Ignore backup read/write errors
    }

    if (backupBuf) {
      defaultIcons.set(filename, backupBuf);
    }

    const activeBuf = readIconFromDisk(filename);
    if (activeBuf) {
      memoryIcons.set(filename, activeBuf);
    }
  }
}

snapshotDefaultIcons();

function parseAndValidatePngDataUrl(raw: unknown, expectedSize: number): Buffer | null {
  if (typeof raw !== 'string') return null;
  const prefix = 'data:image/png;base64,';
  if (!raw.startsWith(prefix)) return null;
  const b64 = raw.slice(prefix.length).trim();
  if (!b64 || b64.length > MAX_ICON_BYTES * 1.45) return null;
  if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return null;

  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 33 || buf.length > MAX_ICON_BYTES) return null;
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null;

  // Verify IHDR chunk header and exact image dimensions
  const chunkType = buf.subarray(12, 16).toString('ascii');
  if (chunkType !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== expectedSize || height !== expectedSize) return null;

  return buf;
}

function verifySameOriginMutation(req: Request, res: Response, next: NextFunction): void {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith !== 'StarStudioApp') {
    res.status(403).json({ error: 'Solicitação não autorizada.' });
    return;
  }

  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.length > 0) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      const forwardedHostRaw = req.headers['x-forwarded-host'];
      const hostRaw =
        typeof forwardedHostRaw === 'string' && forwardedHostRaw.trim()
          ? forwardedHostRaw.split(',')[0].trim()
          : (req.headers.host ?? '');
      const expectedHost = hostRaw.toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        res.status(403).json({ error: 'Origem inválida.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Origem inválida.' });
      return;
    }
  }

  next();
}

function isPreviewProxyHost(req: Request): boolean {
  const forwardedHostRaw = req.headers['x-forwarded-host'];
  const host = (
    typeof forwardedHostRaw === 'string' && forwardedHostRaw.trim()
      ? forwardedHostRaw.split(',')[0].trim()
      : (req.headers.host ?? '')
  ).toLowerCase();
  return host.startsWith('ais-dev-') || host.startsWith('ais-pre-');
}

function getActiveIconBuffer(filename: string): Buffer | null {
  const cached = memoryIcons.get(filename);
  if (cached) return cached;
  const fromDisk = readIconFromDisk(filename);
  if (fromDisk) {
    memoryIcons.set(filename, fromDisk);
    return fromDisk;
  }
  return defaultIcons.get(filename) ?? null;
}

function buildManifestPayload(req: Request): Record<string, unknown> {
  const ver = Math.floor(currentMeta.version) || 1;
  const previewProxy = isPreviewProxyHost(req);
  const icon192Buf = getActiveIconBuffer('pwa-192x192.png');
  const icon192Inline =
    previewProxy && icon192Buf && icon192Buf.length <= 220_000
      ? `data:image/png;base64,${icon192Buf.toString('base64')}`
      : null;

  const icons: Array<Record<string, string>> = icon192Inline
    ? [
        {
          src: icon192Inline,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: icon192Inline,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'maskable',
        },
        {
          src: `/pwa-512x512.png?v=${ver}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
      ]
    : [
        {
          src: `/pwa-192x192.png?v=${ver}`,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/pwa-512x512.png?v=${ver}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `/pwa-maskable-512x512.png?v=${ver}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ];

  const shortcutIconSrc = icon192Inline || `/pwa-192x192.png?v=${ver}`;

  return {
    id: '/',
    name: currentMeta.studioName || DEFAULT_META.studioName,
    short_name: currentMeta.shortName || DEFAULT_META.shortName,
    description:
      'Gestão de agendamentos, orçamentos, vistoria veicular, clientes e financeiro para a STAR STUDIO CAR.',
    theme_color: '#111418',
    background_color: '#F5F6F8',
    display: 'standalone',
    orientation: 'any',
    lang: 'pt-BR',
    start_url: '/',
    scope: '/',
    icons,
    shortcuts: [
      {
        name: 'Área do Cliente',
        short_name: 'Cliente',
        description: 'Acompanhar veículos, ordens de serviço e agendamentos',
        url: '/?area=cliente',
        icons: [{ src: shortcutIconSrc, sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Painel ADM',
        short_name: 'Painel ADM',
        description: 'Acessar gerenciamento completo do estúdio',
        url: '/?adm=1',
        icons: [{ src: shortcutIconSrc, sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Agenda do Dia',
        short_name: 'Agenda',
        description: 'Consultar agendamentos e horários no painel',
        url: '/?adm=1&view=agendamentos',
        icons: [{ src: shortcutIconSrc, sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Novo Orçamento',
        short_name: 'Orçamento',
        description: 'Abrir editor de orçamentos e vistorias',
        url: '/?adm=1&view=editor',
        icons: [{ src: shortcutIconSrc, sizes: '192x192', type: 'image/png' }],
      },
    ],
  };
}

function patchHtmlIconLinks(html: string): string {
  const ver = String(Math.floor(currentMeta.version) || 1);
  let patched = html;

  // When a custom icon is active, drop the default SVG icon so Chrome/Safari pick the uploaded PNG
  if (currentMeta.custom) {
    patched = patched.replace(/<link\s+rel="icon"\s+type="image\/svg\+xml"\s+href="\/icon\.svg"\s*\/?>\s*/gi, '');
  }

  patched = patched
    .replace(/href="\/apple-touch-icon\.png(?:\?v=\d+)?"/g, `href="/apple-touch-icon.png?v=${ver}"`)
    .replace(/href="\/pwa-192x192\.png(?:\?v=\d+)?"/g, `href="/pwa-192x192.png?v=${ver}"`)
    .replace(/href="\/pwa-512x512\.png(?:\?v=\d+)?"/g, `href="/pwa-512x512.png?v=${ver}"`)
    .replace(
      /href="\/manifest\.webmanifest(?:\?v=\d+)?"/g,
      `href="/manifest.webmanifest?v=${ver}"`
    );

  return patched;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(safeJoin(DIST_DIR, 'index.html'));
  const port = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;

  // Initialize relational SQLite store & verified MySQL migration artifacts from star_08.12.2026.sql
  const starDb = new StarStudioDatabase(ROOT_DIR);
  try {
    starDb.init();
  } catch (err) {
    console.error('Aviso ao inicializar banco SQL:', err instanceof Error ? err.message : err);
  }
  const starModules = new StarStudioModules(() => starDb.getConnection());
  const starAuth = new StarStudioAuth(
    () => starDb.getConnection(),
    path.resolve(ROOT_DIR, 'data', 'backups', 'star_08.12.2026_backup_original.sql')
  );
  try {
    starAuth.init();
  } catch (err) {
    console.error('Aviso ao inicializar autenticação:', err instanceof Error ? err.message : err);
  }
  const starClientPortal = new StarClientPortal(
    () => starDb.getConnection(),
    () => starModules,
    path.resolve(ROOT_DIR, 'data', 'os-photos')
  );
  try {
    starClientPortal.init();
  } catch (err) {
    console.error('Aviso ao inicializar Área do Cliente:', err instanceof Error ? err.message : err);
  }
  const starCms = new StarCms(
    () => starDb.getConnection(),
    () => starModules,
    path.resolve(ROOT_DIR, 'data', 'cms-media')
  );
  try {
    starCms.init();
  } catch (err) {
    console.error('Aviso ao inicializar CMS do site:', err instanceof Error ? err.message : err);
  }
  const starBackupManager = new StarBackupManager(starDb, () => {
    try {
      starAuth.init();
    } catch {
      // Non-fatal re-init
    }
    try {
      starClientPortal.init();
    } catch {
      // Non-fatal re-init
    }
    try {
      starCms.init();
    } catch {
      // Non-fatal re-init
    }
  });
  const autoBackupTimer = setInterval(() => {
    try {
      starBackupManager.runAutoBackupIfDue();
    } catch (err) {
      console.error('Aviso no backup automático:', err instanceof Error ? err.message : err);
    }
  }, 60 * 60 * 1000);
  autoBackupTimer.unref();

  type AuthedRequest = Request & { authUser?: AuthUserProfile };
  type ClientAuthedRequest = Request & { clientUser?: ClientPortalUser; clientToken?: string };

  const CLIENT_REMEMBER_COOKIE = 'star_client_remember';

  const extractClientCookieToken = (req: Request): string | null => {
    const rawCookie = req.headers.cookie;
    if (typeof rawCookie !== 'string' || !rawCookie) return null;
    for (const part of rawCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const name = part.slice(0, idx).trim();
      if (name === CLIENT_REMEMBER_COOKIE) {
        const val = decodeURIComponent(part.slice(idx + 1).trim());
        return /^[a-f0-9]{64}$/.test(val) ? val : null;
      }
    }
    return null;
  };

  const extractClientBearerToken = (req: Request): string | null => {
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      const tok = auth.slice(7).trim();
      if (/^[a-f0-9]{64}$/.test(tok)) return tok;
    }
    return null;
  };

  const setClientRememberCookie = (req: Request, res: Response, token: string | null): void => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase();
    const isSecure = req.secure || forwardedProto === 'https';
    if (!token) {
      res.clearCookie(CLIENT_REMEMBER_COOKIE, {
        httpOnly: true,
        sameSite: isSecure ? 'none' : 'lax',
        secure: isSecure,
        path: '/',
      });
      return;
    }
    res.cookie(CLIENT_REMEMBER_COOKIE, token, {
      httpOnly: true,
      sameSite: isSecure ? 'none' : 'lax',
      secure: isSecure,
      partitioned: isSecure,
      path: '/',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  };

  const requireClientAuth = (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const token = extractClientBearerToken(req) || extractClientCookieToken(req);
    const clientUser = starClientPortal.verifySessionToken(token);
    if (!clientUser || !token) {
      res.status(401).json({ ok: false, error: 'Sessão de cliente expirada ou não autenticada.' });
      return;
    }
    (req as ClientAuthedRequest).clientUser = clientUser;
    (req as ClientAuthedRequest).clientToken = token;
    next();
  };

  const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const user = starAuth.verifyBearerHeader(req.headers.authorization);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Sessão expirada ou não autenticada. Faça login.' });
      return;
    }
    (req as AuthedRequest).authUser = user;
    next();
  };

  const requireAppHeader = (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headers['x-requested-with'] !== 'StarStudioApp') {
      res.status(403).json({ ok: false, error: 'Solicitação não autorizada.' });
      return;
    }
    next();
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    const user = (req as AuthedRequest).authUser;
    if (!user || !user.isAdmin) {
      res.status(403).json({
        ok: false,
        error: 'Acesso restrito ao administrador (ADM).',
      });
      return;
    }
    next();
  };

  const requirePerm =
    (
      check: (p: UserPermissions, u: AuthUserProfile) => boolean,
      message = 'Seu usuário não possui permissão para acessar ou executar esta ação.'
    ) =>
    (req: Request, res: Response, next: NextFunction): void => {
      const user = (req as AuthedRequest).authUser;
      if (!user) {
        res.status(401).json({ ok: false, error: 'Não autenticado.' });
        return;
      }
      if (user.isAdmin || check(user.permissions, user)) {
        next();
        return;
      }
      res.status(403).json({ ok: false, error: message });
    };

  const canSeeFinance = (req: Request): boolean => {
    const u = (req as AuthedRequest).authUser;
    return Boolean(u && (u.isAdmin || u.permissions.verFinanceiro));
  };

  // Authentication routes (verify bcrypt hashes directly from SQL `usuarios` table)
  app.get('/api/auth/branding', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headers['x-requested-with'] !== 'StarStudioApp') {
      res.status(403).json({ ok: false, error: 'Solicitação não autorizada.' });
      return;
    }
    try {
      res.json({ ok: true, ...starAuth.getPublicBranding() });
    } catch {
      res.json({ ok: true, studioName: 'STAR STUDIO CAR', userCount: 0 });
    }
  });

  app.post(
    '/api/auth/bootstrap-admin',
    verifySameOriginMutation,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const result = starAuth.bootstrapFirstAdmin({
          nome: body.nome,
          email: body.email,
          password: body.password,
        });
        if (!result.ok) {
          res.status(result.status).json({ ok: false, error: result.error });
          return;
        }
        res.status(201).json({
          ok: true,
          token: result.token,
          expiresAt: result.expiresAt,
          user: result.user,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Erro interno ao configurar administrador.' });
      }
    }
  );

  app.post(
    '/api/auth/login',
    verifySameOriginMutation,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const clientIp =
        (typeof req.ip === 'string' && req.ip) || req.socket.remoteAddress || 'unknown';
      try {
        const result = starAuth.login(body.email, body.password, clientIp);
        if (!result.ok) {
          res.status(result.status).json({ ok: false, error: result.error });
          return;
        }
        res.json({
          ok: true,
          token: result.token,
          expiresAt: result.expiresAt,
          user: result.user,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Erro interno ao autenticar.' });
      }
    }
  );

  app.post('/api/auth/logout', verifySameOriginMutation, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      starAuth.logout(req.headers.authorization);
    } catch {
      // Ignore revoke errors
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: Request, res: Response) => {
    res.json({ ok: true, user: (req as AuthedRequest).authUser });
  });

  app.put(
    '/api/auth/credentials',
    verifySameOriginMutation,
    requireAuth,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const user = (req as AuthedRequest).authUser;
      if (!user) {
        res.status(401).json({ ok: false, error: 'Não autenticado.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = starAuth.updateCredentials(user.idUsuarios, req.headers.authorization, {
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        newEmail: body.newEmail,
        newName: body.newName,
      });
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, user: result.user });
    }
  );

  // ADM-only user & permission management routes (/api/users)
  app.use('/api/users', requireAuth, requireAdmin);

  app.get('/api/users', requireAppHeader, (_req: Request, res: Response) => {
    try {
      const data = starAuth.listUsers();
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao listar usuários.',
      });
    }
  });

  app.post(
    '/api/users',
    verifySameOriginMutation,
    express.json({ limit: '32kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const actor = (req as AuthedRequest).authUser;
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const result = starAuth.createUser(body);
        if (!result.ok) {
          res.status(result.status).json({ ok: false, error: result.error });
          return;
        }
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Administrador',
          modulo: 'usuarios',
          acao: 'criar',
          entidade: 'usuario',
          entidade_id: result.user.idUsuarios,
          detalhes: `Conta "${result.user.nome}" (${result.user.email}) · Perfil ${result.user.isAdmin ? 'ADM' : 'Usuário'}`,
        });
        res.status(201).json({ ok: true, user: result.user });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao cadastrar usuário.',
        });
      }
    }
  );

  app.put(
    '/api/users/profiles/:id',
    verifySameOriginMutation,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const actor = (req as AuthedRequest).authUser;
      const rawId = String(req.params.id ?? '');
      if (!/^\d+$/.test(rawId)) {
        res.status(400).json({ ok: false, error: 'ID de perfil inválido.' });
        return;
      }
      const idPermissao = Number.parseInt(rawId, 10);
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const result = starAuth.updateProfilePermissions(idPermissao, body.permissions);
        if (!result.ok) {
          res.status(result.status).json({ ok: false, error: result.error });
          return;
        }
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Administrador',
          modulo: 'usuarios',
          acao: 'editar_perfil',
          entidade: 'permissao',
          entidade_id: idPermissao,
          detalhes: `Padrão de restrições do perfil #${idPermissao} atualizado`,
        });
        res.json({ ok: true, profile: result.profile });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar perfil.',
        });
      }
    }
  );

  app.put(
    '/api/users/:id',
    verifySameOriginMutation,
    express.json({ limit: '32kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const actor = (req as AuthedRequest).authUser;
      const rawId = String(req.params.id ?? '');
      if (!actor || !/^\d+$/.test(rawId)) {
        res.status(400).json({ ok: false, error: 'ID de usuário inválido.' });
        return;
      }
      const targetId = Number.parseInt(rawId, 10);
      if (!Number.isSafeInteger(targetId) || targetId <= 0) {
        res.status(400).json({ ok: false, error: 'ID de usuário inválido.' });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const result = starAuth.updateUser(targetId, actor.idUsuarios, body);
        if (!result.ok) {
          res.status(result.status).json({ ok: false, error: result.error });
          return;
        }
        starModules.recordAuditLog({
          usuario_id: actor.idUsuarios,
          usuario_nome: actor.nome || actor.email || 'Administrador',
          modulo: 'usuarios',
          acao: 'editar',
          entidade: 'usuario',
          entidade_id: targetId,
          detalhes: `Usuário "${result.user.nome}" atualizado (${result.user.situacao === 1 ? 'Ativo' : 'Inativo'})`,
        });
        res.json({ ok: true, user: result.user });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar usuário.',
        });
      }
    }
  );

  app.delete('/api/users/:id', verifySameOriginMutation, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const actor = (req as AuthedRequest).authUser;
    const rawId = String(req.params.id ?? '');
    if (!actor || !/^\d+$/.test(rawId)) {
      res.status(400).json({ ok: false, error: 'ID de usuário inválido.' });
      return;
    }
    const targetId = Number.parseInt(rawId, 10);
    if (!Number.isSafeInteger(targetId) || targetId <= 0) {
      res.status(400).json({ ok: false, error: 'ID de usuário inválido.' });
      return;
    }
    try {
      const result = starAuth.deleteUser(targetId, actor.idUsuarios);
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      starModules.recordAuditLog({
        usuario_id: actor.idUsuarios,
        usuario_nome: actor.nome || actor.email || 'Administrador',
        modulo: 'usuarios',
        acao: 'excluir',
        entidade: 'usuario',
        entidade_id: targetId,
        detalhes: `Conta de usuário #${targetId} excluída`,
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao excluir usuário.',
      });
    }
  });

  // Block direct unauthenticated static serving of raw database/backup files
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      let decodedPath = req.path;
      try {
        decodedPath = decodeURIComponent(req.path);
      } catch {
        // Keep raw path if malformed encoding
      }
      if (/\.(?:sql|sqlite|sqlite-wal|sqlite-shm|db|bak)(?:$|[/?#])/i.test(decodedPath)) {
        res.status(403).type('text/plain').send('Acesso direto a arquivos de banco de dados bloqueado.');
        return;
      }
    }
    next();
  });

  // Serve dynamic manifest before Vite/static middlewares
  app.get('/manifest.webmanifest', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(JSON.stringify(buildManifestPayload(req)));
  });

  // Serve active PNG icons with no-cache so Android Chrome / Safari always pick up the newest upload
  const serveIconRoute = (routePath: string, filename: string) => {
    app.get(routePath, (_req: Request, res: Response) => {
      const buf = getActiveIconBuffer(filename);
      if (!buf) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buf);
    });
  };

  serveIconRoute('/apple-touch-icon.png', 'apple-touch-icon.png');
  serveIconRoute('/pwa-192x192.png', 'pwa-192x192.png');
  serveIconRoute('/pwa-512x512.png', 'pwa-512x512.png');
  serveIconRoute('/pwa-maskable-512x512.png', 'pwa-maskable-512x512.png');
  serveIconRoute('/favicon.ico', 'pwa-192x192.png');

  // API endpoints for persisting the custom home-screen icon
  app.get('/api/app-icon', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json({
      custom: currentMeta.custom,
      version: currentMeta.version,
      updatedAt: currentMeta.updatedAt,
      iconUrl: `/pwa-192x192.png?v=${currentMeta.version}`,
    });
  });

  app.post(
    '/api/app-icon',
    verifySameOriginMutation,
    requireAuth,
    requirePerm((p) => p.configuracoes && p.criarEditar),
    express.json({ limit: '4mb' }),
    (req: Request, res: Response) => {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Payload inválido.' });
        return;
      }

      const validated = new Map<string, Buffer>();
      for (const [key, cfg] of Object.entries(ICON_FILES) as Array<[IconKey, (typeof ICON_FILES)[IconKey]]>) {
        const buf = parseAndValidatePngDataUrl(body[key], cfg.expectedSize);
        if (!buf) {
          res.status(400).json({ error: `Imagem inválida para ${cfg.expectedSize}x${cfg.expectedSize}.` });
          return;
        }
        validated.set(cfg.filename, buf);
      }

      const nextMeta: IconMeta = {
        custom: true,
        version: Date.now(),
        updatedAt: new Date().toISOString(),
        studioName: sanitizeLabel(body.studioName, 60, currentMeta.studioName),
        shortName: sanitizeLabel(body.shortName, 18, currentMeta.shortName),
      };

      let savedToDisk = false;
      for (const [filename, buf] of validated.entries()) {
        memoryIcons.set(filename, buf);
        const wrotePublic = writeFileIfPossible(PUBLIC_DIR, filename, buf);
        const wroteDist = writeFileIfPossible(DIST_DIR, filename, buf);
        if (wrotePublic || wroteDist) savedToDisk = true;
      }

      const metaJson = JSON.stringify(nextMeta, null, 2);
      writeFileIfPossible(PUBLIC_DIR, META_FILENAME, metaJson);
      writeFileIfPossible(DIST_DIR, META_FILENAME, metaJson);
      currentMeta = nextMeta;

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.json({
        ok: true,
        persistedOnDisk: savedToDisk,
        custom: currentMeta.custom,
        version: currentMeta.version,
        updatedAt: currentMeta.updatedAt,
        iconUrl: `/pwa-192x192.png?v=${currentMeta.version}`,
      });
    }
  );

  app.delete(
    '/api/app-icon',
    verifySameOriginMutation,
    requireAuth,
    requirePerm((p) => p.configuracoes && p.criarEditar),
    (_req: Request, res: Response) => {
    const nextMeta: IconMeta = {
      ...currentMeta,
      custom: false,
      version: Date.now(),
      updatedAt: new Date().toISOString(),
    };

    for (const { filename } of Object.values(ICON_FILES)) {
      const defBuf = defaultIcons.get(filename);
      if (defBuf) {
        memoryIcons.set(filename, defBuf);
        writeFileIfPossible(PUBLIC_DIR, filename, defBuf);
        writeFileIfPossible(DIST_DIR, filename, defBuf);
      }
    }

    const metaJson = JSON.stringify(nextMeta, null, 2);
    writeFileIfPossible(PUBLIC_DIR, META_FILENAME, metaJson);
    writeFileIfPossible(DIST_DIR, META_FILENAME, metaJson);
    currentMeta = nextMeta;

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.json({
      ok: true,
      custom: false,
      version: currentMeta.version,
      iconUrl: `/pwa-192x192.png?v=${currentMeta.version}`,
    });
  });

  // Safe map link resolver (strictly allowlisted Google Maps HTTPS hosts -> OpenStreetMap embed coordinates)
  app.get('/api/maps/resolve', requireAuth, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.headers['x-requested-with'] !== 'StarStudioApp') {
      res.status(403).json({ ok: false, error: 'Solicitação não autorizada.' });
      return;
    }

    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim().slice(0, 600) : '';
    const fallbackAddress =
      typeof req.query.fallback === 'string' ? cleanMapLabel(req.query.fallback) : '';

    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Informe um link do Google Maps.' });
      return;
    }

    const parsedUrl = parseAllowedMapUrl(rawUrl);
    if (!parsedUrl) {
      res.status(400).json({
        ok: false,
        error: 'Use um link HTTPS válido do Google Maps (maps.app.goo.gl ou google.com/maps).',
      });
      return;
    }

    const cacheKey = `${parsedUrl.toString()}|${fallbackAddress}`;
    const cached = mapResolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.data);
      return;
    }

    try {
      const expanded = await expandAllowedMapUrl(parsedUrl);
      const label = extractLabelFromMapUrl(expanded);
      const directCoords = extractCoordsFromMapUrl(expanded);

      if (directCoords) {
        const urls = buildOsmUrls(directCoords.lat, directCoords.lng);
        const payload: ResolvedMapPayload = {
          ok: true,
          lat: directCoords.lat,
          lng: directCoords.lng,
          label: label || fallbackAddress || `${directCoords.lat.toFixed(5)}, ${directCoords.lng.toFixed(5)}`,
          ...urls,
          source: 'coords',
        };
        setMapCache(cacheKey, payload);
        res.json(payload);
        return;
      }

      if (label) {
        for (const candidate of buildAddressCandidates(label)) {
          const hit = await geocodeWithNominatim(candidate);
          if (hit) {
            const urls = buildOsmUrls(hit.lat, hit.lng);
            const payload: ResolvedMapPayload = {
              ok: true,
              lat: hit.lat,
              lng: hit.lng,
              label,
              ...urls,
              source: 'link_address',
            };
            setMapCache(cacheKey, payload);
            res.json(payload);
            return;
          }
        }
      }

      if (fallbackAddress) {
        const hit = await geocodeWithNominatim(fallbackAddress);
        if (hit) {
          const urls = buildOsmUrls(hit.lat, hit.lng);
          const payload: ResolvedMapPayload = {
            ok: true,
            lat: hit.lat,
            lng: hit.lng,
            label: label || fallbackAddress,
            ...urls,
            source: 'fallback_address',
          };
          setMapCache(cacheKey, payload);
          res.json(payload);
          return;
        }
      }

      res.json({
        ok: false,
        label: label || undefined,
        error: 'Não foi possível localizar as coordenadas deste link. Preencha o CEP/endereço acima para centralizar o mapa.',
      });
    } catch {
      res.json({
        ok: false,
        error: 'Não foi possível carregar a prévia do mapa no momento.',
      });
    }
  });

  // Public client quote review & approval endpoints (unguessable 32-hex token, zero PII leaked)
  app.get('/api/public/orcamento/:token', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const token = String(req.params.token ?? '').trim().toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(token)) {
      res.status(400).json({ ok: false, error: 'Link de orçamento inválido.' });
      return;
    }
    try {
      const data = starModules.getPublicOrcamentoByToken(token);
      if (!data) {
        res.status(404).json({ ok: false, error: 'Orçamento não encontrado.' });
        return;
      }
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao carregar orçamento.',
      });
    }
  });

  app.post(
    '/api/public/orcamento/:token/responder',
    verifySameOriginMutation,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const token = String(req.params.token ?? '').trim().toLowerCase();
      if (!/^[a-f0-9]{32}$/.test(token)) {
        res.status(400).json({ ok: false, error: 'Link de orçamento inválido.' });
        return;
      }
      try {
        const out = starModules.respondPublicOrcamento(
          token,
          (req.body ?? {}) as Record<string, unknown>
        );
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível registrar sua resposta.',
        });
      }
    }
  );

  app.get('/api/public/client-update/:token', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const token = String(req.params.token ?? '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(token)) {
      res.status(400).json({ ok: false, error: 'Link de atualização inválido.' });
      return;
    }
    try {
      const result = starClientPortal.getClientDataByToken(token);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao carregar dados do link.',
      });
    }
  });

  app.post(
    '/api/public/client-update/:token',
    verifySameOriginMutation,
    express.json({ limit: '32kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const token = String(req.params.token ?? '').trim().toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(token)) {
        res.status(400).json({ ok: false, error: 'Link de atualização inválido.' });
        return;
      }
      try {
        const out = starClientPortal.verifyAndUpdateViaToken(
          token,
          (req.body ?? {}) as Record<string, unknown>
        );
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível atualizar os dados.',
        });
      }
    }
  );

  // ========================= PUBLIC INSTITUTIONAL WEBSITE (PUBLISHED SNAPSHOT ONLY) =========================
  const cmsLeadRateMap = new Map<string, { count: number; resetAt: number }>();

  app.get('/api/public/cms/site', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      res.json(starCms.getPublicSitePayload());
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao carregar conteúdo do site.',
      });
    }
  });

  app.get('/api/public/cms/availability', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
      res.json(starCms.getPublicAgendaAvailability(dateParam));
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao consultar disponibilidade da agenda.',
      });
    }
  });

  app.get('/api/public/cms-media/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename ?? '');
    const file = starCms.getMediaFile(filename);
    if (!file) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(file.buf);
  });

  app.post(
    '/api/public/cms/solicitacoes',
    verifySameOriginMutation,
    express.json({ limit: '24kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const clientIp = (typeof req.ip === 'string' && req.ip) || req.socket.remoteAddress || 'unknown';
      const now = Date.now();
      const entry = cmsLeadRateMap.get(clientIp);
      if (entry && entry.resetAt > now) {
        if (entry.count >= 25) {
          res.status(429).json({
            ok: false,
            error: 'Muitas solicitações enviadas em sequência. Aguarde alguns minutos.',
          });
          return;
        }
        entry.count += 1;
      } else {
        if (cmsLeadRateMap.size >= 500) {
          for (const [k, v] of cmsLeadRateMap.entries()) {
            if (v.resetAt <= now) cmsLeadRateMap.delete(k);
          }
          if (cmsLeadRateMap.size >= 500) {
            const oldestKey = cmsLeadRateMap.keys().next().value;
            if (oldestKey) cmsLeadRateMap.delete(oldestKey);
          }
        }
        cmsLeadRateMap.set(clientIp, { count: 1, resetAt: now + 15 * 60 * 1000 });
      }
      try {
        const result = starCms.submitPublicSolicitacao((req.body ?? {}) as Record<string, unknown>);
        res.status(201).json(result);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível enviar sua solicitação.',
        });
      }
    }
  );

  // Require authenticated Bearer session for every database endpoint (/api/db/*)
  app.use('/api/db', requireAuth);

  // STAR STUDIO CAR — Relational SQL Database endpoints (star_08.12.2026.sql)
  app.get(
    '/api/db/summary',
    requireAppHeader,
    requirePerm((p) => p.exportarSql, 'Exportação e relatório SQL restritos.'),
    (_req: Request, res: Response) => {
      try {
        res.json({ ok: true, report: starDb.getValidationReport() });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório do banco.',
        });
      }
    }
  );

  app.get(
    '/api/db/clients',
    requireAppHeader,
    requirePerm((p) => p.clientes),
    (req: Request, res: Response) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '';
        const filter = typeof req.query.filter === 'string' ? req.query.filter.slice(0, 30) : 'todos';
        const sort = typeof req.query.sort === 'string' ? req.query.sort.slice(0, 30) : 'numero';
        const dir = req.query.dir === 'asc' ? 'asc' : 'desc';
        const data = starDb.listClients({ search, filter, sort, dir });
        if (!canSeeFinance(req)) {
          data.clients = data.clients.map((c) => ({ ...c, totalSpent: 0 }));
        }
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao consultar clientes.',
        });
      }
    }
  );

  app.get(
    '/api/db/clients/:id',
    requireAppHeader,
    requirePerm((p) => p.clientes),
    (req: Request, res: Response) => {
      const rawId = String(req.params.id ?? '');
      if (!/^\d+$/.test(rawId)) {
        res.status(400).json({ ok: false, error: 'ID de cliente inválido.' });
        return;
      }
      const idClientes = Number.parseInt(rawId, 10);
      if (!Number.isSafeInteger(idClientes) || idClientes <= 0) {
        res.status(400).json({ ok: false, error: 'ID de cliente inválido.' });
        return;
      }
      try {
        const detail = starDb.getClientDetail(idClientes);
        if (!detail) {
          res.status(404).json({ ok: false, error: 'Cliente não encontrado.' });
          return;
        }
        if (!canSeeFinance(req)) {
          detail.totalSpent = 0;
          detail.orders = detail.orders.map((o) => ({
            ...o,
            valorTotal: 0,
            desconto: 0,
            valorDesconto: 0,
          }));
        }
        res.json({ ok: true, client: detail });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao carregar cliente.',
        });
      }
    }
  );

  app.post(
    '/api/db/clients',
    verifySameOriginMutation,
    requirePerm((p) => p.clientes && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ ok: false, error: 'Dados inválidos.' });
        return;
      }
      try {
        const created = starDb.createClient({
          nomeCliente: typeof body.nomeCliente === 'string' ? body.nomeCliente : '',
          documento: typeof body.documento === 'string' ? body.documento : '',
          telefone: typeof body.telefone === 'string' ? body.telefone : '',
          celular: typeof body.celular === 'string' ? body.celular : '',
          email: typeof body.email === 'string' ? body.email : '',
          dataCadastro: typeof body.dataCadastro === 'string' ? body.dataCadastro : undefined,
          veiculo: typeof body.veiculo === 'string' ? body.veiculo : '',
          placa: typeof body.placa === 'string' ? body.placa : '',
          cor: typeof body.cor === 'string' ? body.cor : '',
          rua: typeof body.rua === 'string' ? body.rua : '',
          numero: typeof body.numero === 'string' ? body.numero : '',
          complemento: typeof body.complemento === 'string' ? body.complemento : '',
          bairro: typeof body.bairro === 'string' ? body.bairro : '',
          cidade: typeof body.cidade === 'string' ? body.cidade : '',
          estado: typeof body.estado === 'string' ? body.estado : '',
          cep: typeof body.cep === 'string' ? body.cep : '',
          observacoes: typeof body.observacoes === 'string' ? body.observacoes : '',
        });
        const detail = starDb.getClientDetail(created.idClientes);
        res.status(201).json({ ok: true, ...created, client: detail });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível cadastrar o cliente.',
        });
      }
    }
  );

  app.put(
    '/api/db/clients/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.clientes && p.criarEditar, 'Edição de clientes restrita.'),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const rawId = String(req.params.id ?? '');
      if (!/^\d+$/.test(rawId)) {
        res.status(400).json({ ok: false, error: 'ID de cliente inválido.' });
        return;
      }
      const idClientes = Number.parseInt(rawId, 10);
      if (!Number.isSafeInteger(idClientes) || idClientes <= 0) {
        res.status(400).json({ ok: false, error: 'ID de cliente inválido.' });
        return;
      }
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ ok: false, error: 'Dados inválidos para atualização.' });
        return;
      }
      try {
        const outcome = starDb.updateClient(idClientes, {
          nomeCliente: typeof body.nomeCliente === 'string' ? body.nomeCliente : '',
          documento: typeof body.documento === 'string' ? body.documento : undefined,
          telefone: typeof body.telefone === 'string' ? body.telefone : undefined,
          celular: typeof body.celular === 'string' ? body.celular : undefined,
          email: typeof body.email === 'string' ? body.email : undefined,
          rua: typeof body.rua === 'string' ? body.rua : undefined,
          numero: typeof body.numero === 'string' ? body.numero : undefined,
          complemento: typeof body.complemento === 'string' ? body.complemento : undefined,
          bairro: typeof body.bairro === 'string' ? body.bairro : undefined,
          cidade: typeof body.cidade === 'string' ? body.cidade : undefined,
          estado: typeof body.estado === 'string' ? body.estado : undefined,
          cep: typeof body.cep === 'string' ? body.cep : undefined,
          observacoes: typeof body.observacoes === 'string' ? body.observacoes : undefined,
          senha: typeof body.senha === 'string' && body.senha.trim().length > 0 ? body.senha : undefined,
          statusAcesso: typeof body.statusAcesso === 'string' ? body.statusAcesso : undefined,
        });
        res.json({ ok: true, client: outcome.client });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível atualizar o cliente.',
        });
      }
    }
  );

  app.delete(
    '/api/db/clients/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.clientes && p.excluir, 'Exclusão de clientes restrita.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const rawId = String(req.params.id ?? '');
      if (!/^\d+$/.test(rawId)) {
        res.status(400).json({ ok: false, error: 'ID de cliente inválido.' });
        return;
      }
      const idClientes = Number.parseInt(rawId, 10);
      if (!Number.isSafeInteger(idClientes) || idClientes <= 0) {
        res.status(400).json({ ok: false, error: 'ID de cliente inválido.' });
        return;
      }
      try {
        const outcome = starDb.deleteClientIfUnlinked(idClientes);
        if (!outcome.ok) {
          res.status(409).json(outcome);
          return;
        }
        res.json(outcome);
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao excluir cliente.',
        });
      }
    }
  );

  app.get(
    '/api/db/os/:idOs',
    requireAppHeader,
    requirePerm((p) => p.os || p.clientes || p.inicio),
    (req: Request, res: Response) => {
      const rawId = String(req.params.idOs ?? '');
      if (!/^\d+$/.test(rawId)) {
        res.status(400).json({ ok: false, error: 'Número de OS inválido.' });
        return;
      }
      const idOs = Number.parseInt(rawId, 10);
      if (!Number.isSafeInteger(idOs) || idOs <= 0) {
        res.status(400).json({ ok: false, error: 'Número de OS inválido.' });
        return;
      }
      try {
        const os = starDb.getOsDetail(idOs);
        if (!os) {
          res.status(404).json({ ok: false, error: 'Ordem de serviço não encontrada.' });
          return;
        }
        if (!canSeeFinance(req)) {
          os.valorTotal = 0;
          os.desconto = 0;
          os.valorDesconto = 0;
          os.servicos = os.servicos.map((s) => ({ ...s, preco: 0, subTotal: 0 }));
          os.produtos = os.produtos.map((p) => ({ ...p, preco: 0, subTotal: 0 }));
          os.lancamentos = [];
        }
        res.json({ ok: true, os });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao carregar OS.',
        });
      }
    }
  );

  const ALLOWED_EXPORT_ARTIFACTS = new Set<ExportArtifactKey>([
    'migration',
    'updated-sql',
    'backup-sql',
    'report-json',
    'live-sqlite',
    'desktop-sync-sql',
  ]);

  app.get(
    '/api/db/export/:artifact',
    requireAppHeader,
    requirePerm((p) => p.exportarSql, 'Exportação de arquivos SQL restrita.'),
    (req: Request, res: Response) => {
      const artifact = String(req.params.artifact ?? '') as ExportArtifactKey;
      if (!ALLOWED_EXPORT_ARTIFACTS.has(artifact)) {
        res.status(400).json({ ok: false, error: 'Arquivo de exportação inválido.' });
        return;
      }
      try {
        const file = starDb.getExportArtifact(artifact);
        res.setHeader('Content-Type', file.contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
        res.send(file.content);
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao exportar arquivo.',
        });
      }
    }
  );

  // Secure database backup & recovery routes (private storage in data/backups, admin-only)
  app.get(
    '/api/db/backups',
    requireAppHeader,
    requireAdmin,
    (_req: Request, res: Response) => {
      try {
        res.json({ ok: true, ...starBackupManager.listBackups() });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao listar backups.',
        });
      }
    }
  );

  app.post(
    '/api/db/backups',
    verifySameOriginMutation,
    requireAdmin,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      try {
        const actor = (req as AuthedRequest).authUser;
        const note = typeof req.body?.note === 'string' ? req.body.note : '';
        const backup = starBackupManager.createBackup(
          'manual',
          actor?.nome || actor?.email || 'Administrador',
          note
        );
        res.status(201).json({ ok: true, backup });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao criar backup.',
        });
      }
    }
  );

  app.put(
    '/api/db/backups/config',
    verifySameOriginMutation,
    requireAdmin,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const config = starBackupManager.saveConfig({
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
          intervalHours:
            body.intervalHours !== undefined ? Number(body.intervalHours) : undefined,
          keepCount: body.keepCount !== undefined ? Number(body.keepCount) : undefined,
        });
        res.json({ ok: true, config });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Configuração de backup inválida.',
        });
      }
    }
  );

  app.post(
    '/api/db/backups/verify',
    verifySameOriginMutation,
    requireAdmin,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      try {
        const filename = String(req.body?.filename ?? '');
        const result = starBackupManager.verifyBackup(filename);
        res.json({ ok: true, result });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao verificar backup.',
        });
      }
    }
  );

  app.post(
    '/api/db/backups/restore',
    verifySameOriginMutation,
    requireAdmin,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (body.confirmRestore !== true) {
          res.status(400).json({
            ok: false,
            error: 'Confirme explicitamente a restauração do banco antes de continuar.',
          });
          return;
        }
        const filename = String(body.filename ?? '');
        const actor = (req as AuthedRequest).authUser;
        const bearerToken =
          typeof req.headers.authorization === 'string'
            ? req.headers.authorization.replace(/^Bearer\s+/i, '').trim()
            : '';
        const result = starBackupManager.restoreBackup(
          filename,
          actor?.nome || actor?.email || 'Administrador',
          actor?.email,
          bearerToken
        );
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao restaurar backup.',
        });
      }
    }
  );

  app.post(
    '/api/db/backups/import',
    verifySameOriginMutation,
    requireAdmin,
    express.raw({ type: 'application/octet-stream', limit: '100mb' }),
    (req: Request, res: Response) => {
      try {
        const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const rawHeaderName = String(req.headers['x-backup-filename'] ?? '');
        const rawHeaderNote = String(req.headers['x-backup-note'] ?? '');
        let originalFilename = rawHeaderName;
        let note = rawHeaderNote;
        try {
          originalFilename = decodeURIComponent(rawHeaderName);
        } catch {
          // Keep raw string
        }
        try {
          note = decodeURIComponent(rawHeaderNote);
        } catch {
          // Keep raw string
        }
        const restoreHeader = String(req.headers['x-restore-now'] ?? '').toLowerCase();
        const restoreNow = restoreHeader === 'true' || restoreHeader === '1';

        const actor = (req as AuthedRequest).authUser;
        const bearerToken =
          typeof req.headers.authorization === 'string'
            ? req.headers.authorization.replace(/^Bearer\s+/i, '').trim()
            : '';

        const result = starBackupManager.importExternalBackup({
          rawBuffer,
          originalFilename,
          actorName: actor?.nome || actor?.email || 'Administrador',
          actorEmail: actor?.email,
          bearerToken,
          note,
          restoreNow,
        });
        res.status(201).json({ ok: true, ...result });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível importar o backup.',
        });
      }
    }
  );

  app.get(
    '/api/db/backups/:filename/download',
    requireAppHeader,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        const file = starBackupManager.getBackupDownload(String(req.params.filename ?? ''));
        res.setHeader('Content-Type', file.contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.sendFile(file.fullPath);
      } catch (err) {
        res.status(404).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Backup não encontrado.',
        });
      }
    }
  );

  app.delete(
    '/api/db/backups/:filename',
    requireAppHeader,
    requireAdmin,
    (req: Request, res: Response) => {
      try {
        starBackupManager.deleteBackup(String(req.params.filename ?? ''));
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível excluir o backup.',
        });
      }
    }
  );

  const parsePosInt = (raw: unknown): number | null => {
    const s = String(raw ?? '');
    if (!/^\d+$/.test(s)) return null;
    const n = Number.parseInt(s, 10);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  };

  // Dashboard (Início) & dropdown lookups
  app.get(
    '/api/db/dashboard',
    requireAppHeader,
    requirePerm((p) => p.inicio),
    (req: Request, res: Response) => {
      try {
        const dashboard = starModules.getDashboardData();
        if (!canSeeFinance(req)) {
          dashboard.finance = {
            receitasPagas: 0,
            despesasPagas: 0,
            saldoRealizado: 0,
            receitasAbertas: 0,
            despesasAbertas: 0,
            valorTotalOs: 0,
            custoInsumosOs: 0,
            lucroEstimadoOs: 0,
          };
          dashboard.monthlySeries = [];
          dashboard.paymentBreakdown = [];
          dashboard.recentOs = dashboard.recentOs.map((o) => ({ ...o, valorTotal: 0 }));
          dashboard.topServices = dashboard.topServices.map((s) => ({ ...s, total: 0 }));
          dashboard.expiringQuotes = dashboard.expiringQuotes.map((q) => ({ ...q, valor_total: 0 }));
        }
        res.json({ ok: true, dashboard });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao carregar painel.',
        });
      }
    }
  );

  // Calendar endpoint (MapOS painel.php style: OS + Agendamentos)
  app.get(
    '/api/db/calendario',
    requireAppHeader,
    requirePerm((p) => p.inicio || p.os || p.agendamentos),
    (req: Request, res: Response) => {
      try {
        const start = typeof req.query.start === 'string' ? req.query.start : undefined;
        const end = typeof req.query.end === 'string' ? req.query.end : undefined;
        const status = typeof req.query.status === 'string' ? req.query.status : undefined;
        const tipo = typeof req.query.tipo === 'string' ? req.query.tipo : undefined;
        const result = starModules.getCalendarEvents({ start, end, status, tipo });
        if (!canSeeFinance(req)) {
          result.events = result.events.map((ev) => ({ ...ev, valorTotal: 0 }));
        }
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao carregar calendário.',
        });
      }
    }
  );

  app.patch(
    '/api/db/calendario/reagendar',
    requireAppHeader,
    requirePerm((p) => p.criarEditar && (p.os || p.agendamentos)),
    (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const kind = body.kind;
        const id = Number(body.id);
        const newDate = typeof body.newDate === 'string' ? body.newDate.trim() : '';

        if (kind !== 'os' && kind !== 'agendamento') {
          res.status(400).json({ ok: false, error: 'Tipo inválido para reagendamento.' });
          return;
        }
        const authUser = (req as AuthedRequest).authUser;
        if (authUser && !authUser.isAdmin) {
          if (kind === 'os' && !authUser.permissions.os) {
            res.status(403).json({ ok: false, error: 'Sem permissão para reagendar OS.' });
            return;
          }
          if (kind === 'agendamento' && !authUser.permissions.agendamentos) {
            res.status(403).json({ ok: false, error: 'Sem permissão para reagendar agendamentos.' });
            return;
          }
        }
        const result = starModules.rescheduleCalendarEvent({ kind, id, newDate });
        res.json(result);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao reagendar evento.',
        });
      }
    }
  );

  app.get(
    '/api/db/busca',
    requireAppHeader,
    requirePerm((p) => p.inicio || p.clientes || p.veiculos || p.os),
    (req: Request, res: Response) => {
      try {
        const q = typeof req.query.q === 'string' ? req.query.q : '';
        const result = starModules.globalQuickSearch(q);
        const authUser = (req as AuthedRequest).authUser;
        const isAdmin = Boolean(authUser?.isAdmin);
        const perms = authUser?.permissions;

        if (!isAdmin && perms) {
          if (!perms.clientes && !perms.inicio) result.clientes = [];
          if (!perms.veiculos && !perms.inicio) result.veiculos = [];
          if (!perms.os && !perms.inicio) result.os = [];
        }
        if (!canSeeFinance(req)) {
          result.os = result.os.map((o) => ({ ...o, valorTotal: 0 }));
        }
        res.json({ ok: true, ...result });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao executar busca rápida.',
        });
      }
    }
  );

  app.get(
    '/api/db/lookups',
    requireAppHeader,
    requirePerm((p) => p.clientes || p.veiculos || p.agendamentos || p.os || p.lancamentos || p.editor || p.servicos),
    (req: Request, res: Response) => {
      try {
        const out = starModules.getLookupOptions();
        if (!canSeeFinance(req)) {
          out.servicos = out.servicos.map((s) => ({ ...s, preco: 0, preco_pix: 0 }));
          out.produtos = out.produtos.map((p) => ({ ...p, precoVenda: 0 }));
        }
        res.json({ ok: true, ...out });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao carregar opções.',
        });
      }
    }
  );

  // Emitente (emitente)
  app.get('/api/db/emitente', requireAppHeader, (_req: Request, res: Response) => {
    try {
      res.json({ ok: true, emitente: starModules.getEmitente() });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao carregar dados do emitente.',
      });
    }
  });

  app.put(
    '/api/db/emitente',
    verifySameOriginMutation,
    requirePerm((p) => p.configuracoes && p.criarEditar, 'Edição do emitente restrita.'),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ ok: false, error: 'Dados inválidos.' });
        return;
      }
      try {
        const emitente = starModules.updateEmitente(body);
        res.json({ ok: true, emitente });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível salvar os dados do emitente.',
        });
      }
    }
  );

  // Shared App & Desktop Studio Settings (stored in SQLite `app_config`)
  app.get('/api/db/app-settings', requireAppHeader, (_req: Request, res: Response) => {
    try {
      res.json({ ok: true, ...starModules.getAppSettings() });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao carregar configurações do sistema.',
      });
    }
  });

  app.put(
    '/api/db/app-settings',
    verifySameOriginMutation,
    requirePerm((p) => p.configuracoes && p.criarEditar, 'Edição de configurações restrita.'),
    express.json({ limit: '1mb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ ok: false, error: 'Dados inválidos.' });
        return;
      }
      try {
        res.json(starModules.saveAppSettings(body));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao salvar configurações.',
        });
      }
    }
  );

  // Operational Workspace persistence (replaces browser localStorage for services, expenses, and drafts)
  app.get('/api/db/workspace', requireAppHeader, (_req: Request, res: Response) => {
    try {
      res.json({ ok: true, ...starModules.getWorkspaceState() });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao carregar dados operacionais.',
      });
    }
  });

  app.put(
    '/api/db/workspace',
    verifySameOriginMutation,
    requirePerm(
      (p) => p.criarEditar || p.editor || p.servicos || p.lancamentos,
      'Permissão insuficiente para atualizar dados operacionais.'
    ),
    express.json({ limit: '8mb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        res.json(
          starModules.saveWorkspaceState({
            services: body.services,
            expenses: body.expenses,
            appointments: body.appointments,
          })
        );
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao salvar dados operacionais.',
        });
      }
    }
  );

  app.post(
    '/api/db/workspace/migrate',
    verifySameOriginMutation,
    requirePerm(
      (p) => p.criarEditar || p.editor || p.servicos || p.lancamentos || p.configuracoes,
      'Permissão insuficiente para migrar registros locais.'
    ),
    express.json({ limit: '8mb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        res.json(
          starModules.migrateLegacyWorkspace({
            services: body.services,
            expenses: body.expenses,
            appointments: body.appointments,
          })
        );
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao migrar registros locais para o banco.',
        });
      }
    }
  );

  // Veículos (carros)
  app.get(
    '/api/db/vehicles',
    requireAppHeader,
    requirePerm((p) => p.veiculos),
    (req: Request, res: Response) => {
      try {
        const data = starModules.listVehicles({
          search: typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '',
          tipo: typeof req.query.tipo === 'string' ? req.query.tipo.slice(0, 30) : 'todos',
          bancoCouro: typeof req.query.bancoCouro === 'string' ? req.query.bancoCouro.slice(0, 10) : 'todos',
          status: typeof req.query.status === 'string' ? req.query.status.slice(0, 20) : 'todos',
          sort: typeof req.query.sort === 'string' ? req.query.sort.slice(0, 20) : 'id',
          dir: req.query.dir === 'asc' ? 'asc' : 'desc',
        });
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao listar veículos.',
        });
      }
    }
  );

  app.post(
    '/api/db/vehicles',
    verifySameOriginMutation,
    requirePerm((p) => p.veiculos && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const out = starModules.createVehicle((req.body ?? {}) as Record<string, unknown>);
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao cadastrar veículo.',
        });
      }
    }
  );

  app.put(
    '/api/db/vehicles/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.veiculos && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const out = starModules.updateVehicle(id, (req.body ?? {}) as Record<string, unknown>);
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar veículo.',
        });
      }
    }
  );

  app.get(
    '/api/db/vehicles/history',
    requireAppHeader,
    requirePerm((p) => p.veiculos || p.os || p.editor),
    (req: Request, res: Response) => {
      try {
        const idCarros = req.query.idCarros ? parsePosInt(req.query.idCarros) ?? undefined : undefined;
        const placa = typeof req.query.placa === 'string' ? req.query.placa.slice(0, 12) : undefined;
        if (!idCarros && !placa) {
          res.json({ ok: true, history: null });
          return;
        }
        const history = starModules.getVehicleHistory({ idCarros, placa });
        if (history && !canSeeFinance(req)) {
          history.orders = history.orders.map((o) => ({ ...o, valorTotal: 0 }));
        }
        res.json({ ok: true, history });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao consultar histórico do veículo.',
        });
      }
    }
  );

  app.delete(
    '/api/db/vehicles/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.veiculos && p.excluir, 'Exclusão de veículos restrita.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const out = starModules.deleteVehicle(id);
      res.status(out.ok ? 200 : 409).json(out);
    }
  );

  // Serviços SQL + Receitas de Insumos
  app.get(
    '/api/db/services/recipes',
    requireAppHeader,
    requirePerm((p) => p.servicos || p.os || p.editor),
    (req: Request, res: Response) => {
      try {
        let services = starModules.listServicesWithRecipes();
        if (!canSeeFinance(req)) {
          services = services.map((s) => ({
            ...s,
            preco: 0,
            preco_pix: 0,
            custoInsumos: 0,
            margemEstimada: 0,
            insumos: s.insumos.map((i) => ({ ...i, precoCompra: 0, precoVenda: 0, custoLinha: 0 })),
          }));
        }
        res.json({ ok: true, services });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao listar receitas de serviços.',
        });
      }
    }
  );

  app.post(
    '/api/db/services',
    verifySameOriginMutation,
    requirePerm((p) => p.servicos && p.criarEditar, 'Edição do catálogo restrita.'),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const actor = (req as AuthedRequest).authUser;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const out = starModules.createSqlService(body);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'servicos',
          acao: 'criar',
          entidade: 'servico',
          entidade_id: out.idServicos,
          detalhes: `Serviço "${String(body.nome ?? '').slice(0, 80)}" cadastrado`,
        });
        res.status(201).json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao criar serviço.',
        });
      }
    }
  );

  app.post(
    '/api/db/services/sync-catalog',
    verifySameOriginMutation,
    requirePerm((p) => p.servicos && p.criarEditar, 'Sincronização do catálogo restrita.'),
    express.json({ limit: '128kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const items = Array.isArray(body.services) ? body.services : [];
      try {
        const actor = (req as AuthedRequest).authUser;
        const out = starModules.syncQuickCatalogToSql(items);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'servicos',
          acao: 'sincronizar',
          entidade: 'catalogo',
          entidade_id: null,
          detalhes: `Catálogo sincronizado (${out.created} criado(s), ${out.updated} atualizado(s))`,
        });
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao sincronizar catálogo de serviços.',
        });
      }
    }
  );

  app.put(
    '/api/db/services/:id/recipe',
    verifySameOriginMutation,
    requirePerm((p) => p.servicos && p.criarEditar, 'Edição do catálogo restrita.'),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const actor = (req as AuthedRequest).authUser;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const out = starModules.updateSqlServiceRecipe(id, body);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'servicos',
          acao: 'editar',
          entidade: 'servico',
          entidade_id: id,
          detalhes: `Serviço #${id}${body.nome ? ` (${String(body.nome).slice(0, 60)})` : ''} atualizado`,
        });
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar receita do serviço.',
        });
      }
    }
  );

  // Produtos (produtos)
  app.get(
    '/api/db/products',
    requireAppHeader,
    requirePerm((p) => p.produtos),
    (req: Request, res: Response) => {
      try {
        const data = starModules.listProducts({
          search: typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '',
          stock: typeof req.query.stock === 'string' ? req.query.stock.slice(0, 20) : 'todos',
          sort: typeof req.query.sort === 'string' ? req.query.sort.slice(0, 20) : 'descricao',
          dir: req.query.dir === 'desc' ? 'desc' : 'asc',
        });
        if (!canSeeFinance(req)) {
          data.products = data.products.map((p) => ({ ...p, precoCompra: 0, margem: 0 }));
          data.metrics.valorEstoqueCusto = 0;
          data.metrics.valorEstoqueVenda = 0;
        }
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao listar produtos.',
        });
      }
    }
  );

  app.post(
    '/api/db/products',
    verifySameOriginMutation,
    requirePerm((p) => p.produtos && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const out = starModules.createProduct((req.body ?? {}) as Record<string, unknown>, actorName);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actorName,
          modulo: 'produtos',
          acao: 'criar',
          entidade: 'produto',
          entidade_id: out.idProdutos,
          detalhes: `Produto #${out.idProdutos} cadastrado`,
        });
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao cadastrar produto.',
        });
      }
    }
  );

  app.put(
    '/api/db/products/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.produtos && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const out = starModules.updateProduct(id, (req.body ?? {}) as Record<string, unknown>, actorName);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actorName,
          modulo: 'produtos',
          acao: 'editar',
          entidade: 'produto',
          entidade_id: id,
          detalhes: `Produto #${id} atualizado`,
        });
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar produto.',
        });
      }
    }
  );

  app.patch(
    '/api/db/products/:id/stock',
    verifySameOriginMutation,
    requirePerm((p) => p.produtos && p.criarEditar),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const delta = Number(body.delta ?? 0);
      if (!Number.isFinite(delta) || Math.abs(delta) > 100000) {
        res.status(400).json({ ok: false, error: 'Quantidade inválida.' });
        return;
      }
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const motivo = typeof body.motivo === 'string' ? body.motivo : '';
        res.json(starModules.adjustProductStock(id, delta, actorName, motivo));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao ajustar estoque.',
        });
      }
    }
  );

  app.get(
    '/api/db/products/:id/movements',
    requireAppHeader,
    requirePerm((p) => p.produtos),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const data = starModules.listProductMovements(id);
        if (!canSeeFinance(req)) {
          data.product.precoCompra = 0;
        }
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(404).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao carregar histórico do produto.',
        });
      }
    }
  );

  app.post(
    '/api/db/products/:id/movements',
    verifySameOriginMutation,
    requirePerm((p) => p.produtos && p.criarEditar),
    express.json({ limit: '32kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const body = (req.body ?? {}) as Record<string, unknown>;
        const out = starModules.registerProductMovement(id, body, actorName);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actorName,
          modulo: 'produtos',
          acao: `movimento_${String(body.tipo ?? '')}`,
          entidade: 'produto',
          entidade_id: id,
          detalhes: `Saldo atualizado para ${out.estoque}`,
        });
        res.status(201).json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao registrar movimentação de estoque.',
        });
      }
    }
  );

  app.delete(
    '/api/db/products/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.produtos && p.excluir, 'Exclusão de produtos restrita.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const out = starModules.deleteProduct(id);
      if (out.ok) {
        const actor = (req as AuthedRequest).authUser;
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'produtos',
          acao: 'excluir',
          entidade: 'produto',
          entidade_id: id,
          detalhes: `Produto #${id} excluído`,
        });
      }
      res.status(out.ok ? 200 : 409).json(out);
    }
  );

  // Agendamentos (agendamentos)
  app.get(
    '/api/db/agendamentos',
    requireAppHeader,
    requirePerm((p) => p.agendamentos),
    (req: Request, res: Response) => {
      try {
        const data = starModules.listAgendamentos({
          search: typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '',
          status: typeof req.query.status === 'string' ? req.query.status.slice(0, 20) : 'todos',
          dir: req.query.dir === 'asc' ? 'asc' : 'desc',
        });
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao listar agendamentos.',
        });
      }
    }
  );

  app.post(
    '/api/db/agendamentos',
    verifySameOriginMutation,
    requirePerm((p) => p.agendamentos && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const actor = (req as AuthedRequest).authUser;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const out = starModules.createAgendamento(body);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'agendamentos',
          acao: 'criar',
          entidade: 'agendamento',
          entidade_id: out.id,
          detalhes: `Agendamento #${out.id} criado em ${String(body.data_hora_inicio ?? '')}`,
        });
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        if (err instanceof AgendamentoConflictError) {
          res.status(409).json({
            ok: false,
            error: err.message,
            conflicts: err.conflicts,
          });
          return;
        }
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao criar agendamento.',
        });
      }
    }
  );

  app.put(
    '/api/db/agendamentos/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.agendamentos && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const actor = (req as AuthedRequest).authUser;
        const body = (req.body ?? {}) as Record<string, unknown>;
        const out = starModules.updateAgendamento(id, body);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'agendamentos',
          acao: 'editar',
          entidade: 'agendamento',
          entidade_id: id,
          detalhes: `Agendamento #${id} atualizado (${String(body.data_hora_inicio ?? '')})`,
        });
        res.json(out);
      } catch (err) {
        if (err instanceof AgendamentoConflictError) {
          res.status(409).json({
            ok: false,
            error: err.message,
            conflicts: err.conflicts,
          });
          return;
        }
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar agendamento.',
        });
      }
    }
  );

  app.patch(
    '/api/db/agendamentos/:id/status',
    verifySameOriginMutation,
    requirePerm((p) => p.agendamentos && p.criarEditar),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const status = String((req.body as Record<string, unknown> | undefined)?.status ?? '');
      try {
        const actor = (req as AuthedRequest).authUser;
        const out = starModules.updateAgendamentoStatus(id, status);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'agendamentos',
          acao: 'status',
          entidade: 'agendamento',
          entidade_id: id,
          detalhes: `Agendamento #${id} -> ${out.status}`,
        });
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao alterar status.',
        });
      }
    }
  );

  app.post(
    '/api/db/agendamentos/:id/convert-os',
    verifySameOriginMutation,
    requirePerm((p) => p.agendamentos && p.os && p.criarEditar, 'Sem permissão para converter agendamento em OS.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const out = starModules.convertAgendamentoToOs(id, actorName);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actorName,
          modulo: 'agendamentos',
          acao: 'converter_os',
          entidade: 'agendamento',
          entidade_id: id,
          detalhes: `Agendamento #${id} convertido na OS ${String(out.numero_os).padStart(2, '0')}`,
        });
        res.status(201).json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao converter agendamento em OS.',
        });
      }
    }
  );

  app.delete(
    '/api/db/agendamentos/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.agendamentos && p.excluir, 'Exclusão de agendamentos restrita.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const out = starModules.deleteAgendamento(id);
      if (out.ok) {
        const actor = (req as AuthedRequest).authUser;
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'agendamentos',
          acao: 'excluir',
          entidade: 'agendamento',
          entidade_id: id,
          detalhes: `Agendamento #${id} excluído`,
        });
      }
      res.status(out.ok ? 200 : 404).json(out);
    }
  );

  // Ordens de Serviço (os)
  app.get(
    '/api/db/os',
    requireAppHeader,
    requirePerm((p) => p.os),
    (req: Request, res: Response) => {
      try {
        const data = starModules.listOs({
          search: typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '',
          status: typeof req.query.status === 'string' ? req.query.status.slice(0, 45) : 'todos',
          faturado: typeof req.query.faturado === 'string' ? req.query.faturado.slice(0, 10) : 'todos',
          year: typeof req.query.year === 'string' ? req.query.year.slice(0, 10) : 'todos',
          sort: typeof req.query.sort === 'string' ? req.query.sort.slice(0, 20) : 'numero_os',
          dir: req.query.dir === 'asc' ? 'asc' : 'desc',
        });
        if (!canSeeFinance(req)) {
          data.orders = data.orders.map((o) => ({
            ...o,
            valorTotal: 0,
            custoInsumos: 0,
            margemOs: 0,
            desconto: 0,
            valorDesconto: 0,
          }));
          data.metrics.valorTotal = 0;
          data.metrics.valorFiltrado = 0;
        }
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao listar ordens de serviço.',
        });
      }
    }
  );

  app.post(
    '/api/db/os',
    verifySameOriginMutation,
    requirePerm((p) => p.os && p.criarEditar),
    express.json({ limit: '128kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const out = starModules.createOs((req.body ?? {}) as Record<string, unknown>, actorName);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actorName,
          modulo: 'os',
          acao: 'criar',
          entidade: 'os',
          entidade_id: out.idOs,
          detalhes: `OS ${String(out.numero_os).padStart(2, '0')} criada`,
        });
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao criar ordem de serviço.',
        });
      }
    }
  );

  app.put(
    '/api/db/os/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.os && p.criarEditar),
    express.json({ limit: '128kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Número de OS inválido.' }); return; }
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const out = starModules.updateOs(id, (req.body ?? {}) as Record<string, unknown>, actorName);
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actorName,
          modulo: 'os',
          acao: 'editar',
          entidade: 'os',
          entidade_id: id,
          detalhes: `OS #${id} atualizada`,
        });
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar ordem de serviço.',
        });
      }
    }
  );

  app.patch(
    '/api/db/os/:id/status',
    verifySameOriginMutation,
    requirePerm((p) => p.os && p.criarEditar),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Número de OS inválido.' }); return; }
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const out = starModules.updateOsStatus(
          id,
          String(body.status ?? ''),
          {
            faturado: typeof body.faturado === 'boolean' ? body.faturado : undefined,
            gerarLancamento: body.gerarLancamento === true,
            forma_pgto: typeof body.forma_pgto === 'string' ? body.forma_pgto : undefined,
            data_pagamento: typeof body.data_pagamento === 'string' ? body.data_pagamento : undefined,
          },
          actorName
        );
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actorName,
          modulo: 'os',
          acao: 'status',
          entidade: 'os',
          entidade_id: id,
          detalhes: `Status -> ${out.status}${out.lancamentoId ? ' (Faturado/Financeiro)' : ''}${out.stockRestoredCount ? ` (Estorno de ${out.stockRestoredCount} insumo(s))` : ''}`,
        });
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar OS.',
        });
      }
    }
  );

  app.post(
    '/api/db/os/:id/anotacoes',
    verifySameOriginMutation,
    requirePerm((p) => p.os && p.criarEditar),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Número de OS inválido.' }); return; }
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const actor = (req as AuthedRequest).authUser;
        const actorName = actor?.nome || actor?.email || 'Sistema';
        const out = starModules.addOsAnotacao(id, String(body.anotacao ?? ''), actorName);
        res.status(201).json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao salvar anotação.',
        });
      }
    }
  );

  // Fotos Antes e Depois das Ordens de Serviço (ADM)
  app.get(
    '/api/db/os/:idOs/photos',
    requireAppHeader,
    requirePerm((p) => p.os || p.clientes || p.inicio),
    (req: Request, res: Response) => {
      const idOs = parsePosInt(req.params.idOs);
      if (!idOs) {
        res.status(400).json({ ok: false, error: 'Número de OS inválido.' });
        return;
      }
      res.json({ ok: true, photos: starClientPortal.listOsPhotos(idOs) });
    }
  );

  app.post(
    '/api/db/os/:idOs/photos',
    verifySameOriginMutation,
    requirePerm((p) => (p.os || p.clientes) && p.criarEditar),
    express.json({ limit: '4mb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const idOs = parsePosInt(req.params.idOs);
      if (!idOs) {
        res.status(400).json({ ok: false, error: 'Número de OS inválido.' });
        return;
      }
      try {
        const photo = starClientPortal.adminUploadOsPhoto(
          idOs,
          (req.body ?? {}) as Record<string, unknown>
        );
        res.status(201).json({ ok: true, photo });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao enviar foto.',
        });
      }
    }
  );

  app.delete(
    '/api/db/os-photos/:id',
    verifySameOriginMutation,
    requirePerm((p) => (p.os || p.clientes) && p.criarEditar),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) {
        res.status(400).json({ ok: false, error: 'Foto inválida.' });
        return;
      }
      try {
        res.json(starClientPortal.adminDeleteOsPhoto(id));
      } catch (err) {
        res.status(404).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao excluir foto.',
        });
      }
    }
  );

  app.get(
    '/api/db/os-photos/:id/file',
    requireAppHeader,
    requirePerm((p) => p.os || p.clientes || p.inicio),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) {
        res.status(400).json({ ok: false, error: 'Foto inválida.' });
        return;
      }
      const out = starClientPortal.getOsPhotoFileForAdmin(id);
      if (!out.ok) {
        res.status(out.status).json({ ok: false, error: out.error });
        return;
      }
      res.setHeader('Content-Type', out.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.sendFile(out.filePath);
    }
  );

  // Lançamentos (lancamentos)
  app.get(
    '/api/db/lancamentos',
    requireAppHeader,
    requirePerm((p) => p.lancamentos, 'Acesso a lançamentos financeiros restrito.'),
    (req: Request, res: Response) => {
      try {
        const data = starModules.listLancamentos({
          search: typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '',
          tipo: typeof req.query.tipo === 'string' ? req.query.tipo.slice(0, 20) : 'todos',
          baixado: typeof req.query.baixado === 'string' ? req.query.baixado.slice(0, 20) : 'todos',
          forma: typeof req.query.forma === 'string' ? req.query.forma.slice(0, 50) : 'todos',
          categoria: typeof req.query.categoria === 'string' ? req.query.categoria.slice(0, 80) : 'todos',
          year: typeof req.query.year === 'string' ? req.query.year.slice(0, 10) : 'todos',
          sort: typeof req.query.sort === 'string' ? req.query.sort.slice(0, 20) : 'data',
          dir: req.query.dir === 'asc' ? 'asc' : 'desc',
        });
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao listar lançamentos.',
        });
      }
    }
  );

  app.post(
    '/api/db/lancamentos',
    verifySameOriginMutation,
    requirePerm((p) => p.lancamentos && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const out = starModules.createLancamento((req.body ?? {}) as Record<string, unknown>);
        const actor = (req as AuthedRequest).authUser;
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'financeiro',
          acao: 'criar',
          entidade: 'lancamento',
          entidade_id: out.idLancamentos,
          detalhes: `${out.createdCount} lançamento(s) criado(s)`,
        });
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao criar lançamento.',
        });
      }
    }
  );

  app.patch(
    '/api/db/lancamentos/batch-baixar',
    verifySameOriginMutation,
    requirePerm((p) => p.lancamentos && p.criarEditar),
    express.json({ limit: '32kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const out = starModules.batchBaixarLancamentos(
          body.ids,
          typeof body.data_pagamento === 'string' ? body.data_pagamento : undefined,
          typeof body.forma_pgto === 'string' ? body.forma_pgto : undefined
        );
        const actor = (req as AuthedRequest).authUser;
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'financeiro',
          acao: 'baixa_lote',
          entidade: 'lancamento',
          entidade_id: null,
          detalhes: `${out.updatedCount} lançamento(s) baixado(s) em lote`,
        });
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao baixar lançamentos em lote.',
        });
      }
    }
  );

  app.put(
    '/api/db/lancamentos/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.lancamentos && p.criarEditar),
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        res.json(starModules.updateLancamento(id, (req.body ?? {}) as Record<string, unknown>));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar lançamento.',
        });
      }
    }
  );

  app.patch(
    '/api/db/lancamentos/:id/toggle',
    verifySameOriginMutation,
    requirePerm((p) => p.lancamentos && p.criarEditar),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        res.json(starModules.toggleLancamentoBaixado(id));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao alterar baixa.',
        });
      }
    }
  );

  app.delete(
    '/api/db/lancamentos/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.lancamentos && p.excluir, 'Exclusão de lançamentos restrita.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const out = starModules.deleteLancamento(id);
      if (out.ok) {
        const actor = (req as AuthedRequest).authUser;
        starModules.recordAuditLog({
          usuario_id: actor?.idUsuarios ?? null,
          usuario_nome: actor?.nome || actor?.email || 'Sistema',
          modulo: 'financeiro',
          acao: 'excluir',
          entidade: 'lancamento',
          entidade_id: id,
          detalhes: `Lançamento #${id} excluído`,
        });
      }
      res.status(out.ok ? 200 : 409).json(out);
    }
  );

  // Log de Auditoria
  app.get(
    '/api/db/audit-logs',
    requireAppHeader,
    requirePerm((p) => p.configuracoes || p.usuarios, 'Acesso à trilha de auditoria restrito.'),
    (req: Request, res: Response) => {
      try {
        const data = starModules.listAuditLogs({
          modulo: typeof req.query.modulo === 'string' ? req.query.modulo.slice(0, 40) : 'todos',
          search: typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '',
          limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 120,
        });
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao carregar trilha de auditoria.',
        });
      }
    }
  );

  // Relatório Mensal de Receitas Brutas (MEI)
  app.get(
    '/api/db/relatorios/mei',
    requireAppHeader,
    requirePerm((p) => p.lancamentos && p.verFinanceiro, 'Relatório financeiro MEI restrito.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const startDate =
          typeof req.query.startDate === 'string' ? req.query.startDate.slice(0, 10) : undefined;
        const endDate =
          typeof req.query.endDate === 'string' ? req.query.endDate.slice(0, 10) : undefined;
        const dateField = req.query.dateField === 'vencimento' ? 'vencimento' : 'pagamento';
        const report = starModules.getMeiReport({ startDate, endDate, dateField });
        res.json({ ok: true, report });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório MEI.',
        });
      }
    }
  );

  const parseOptNumQuery = (raw: unknown): number | null => {
    if (typeof raw !== 'string') return null;
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return null;
    const n = Number(cleaned);
    if (!Number.isFinite(n) || n < 0 || n > 100_000_000) return null;
    return n;
  };
  const parseOptDateQuery = (raw: unknown): string | undefined =>
    typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 10) : undefined;
  const parseOptTextQuery = (raw: unknown): string | undefined =>
    typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 120) : undefined;

  app.get(
    '/api/db/relatorios/clientes',
    requireAppHeader,
    requirePerm((p) => p.clientes),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const report = starModules.getClientesReport({
          startDate: parseOptDateQuery(req.query.startDate),
          endDate: parseOptDateQuery(req.query.endDate),
          search: parseOptTextQuery(req.query.search),
          tipoCliente: parseOptTextQuery(req.query.tipoCliente),
        });
        if (!canSeeFinance(req)) {
          report.summary.totalFaturado = 0;
          report.items = report.items.map((it) => ({ ...it, totalGasto: 0 }));
        }
        res.json({ ok: true, report });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório de clientes.',
        });
      }
    }
  );

  app.get(
    '/api/db/relatorios/produtos',
    requireAppHeader,
    requirePerm((p) => p.produtos),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const report = starModules.getProdutosReport({
          search: parseOptTextQuery(req.query.search),
          precoMin: parseOptNumQuery(req.query.precoMin),
          precoMax: parseOptNumQuery(req.query.precoMax),
          estoqueMin: parseOptNumQuery(req.query.estoqueMin),
          estoqueMax: parseOptNumQuery(req.query.estoqueMax),
          onlyMinStock: req.query.onlyMinStock === '1' || req.query.onlyMinStock === 'true',
        });
        if (!canSeeFinance(req)) {
          report.summary.valorTotalVenda = 0;
          report.summary.valorTotalCusto = 0;
          report.items = report.items.map((it) => ({
            ...it,
            precoCompra: 0,
            precoVenda: 0,
            valorEstoqueVenda: 0,
            valorEstoqueCusto: 0,
          }));
        }
        res.json({ ok: true, report });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório de produtos.',
        });
      }
    }
  );

  app.get(
    '/api/db/relatorios/servicos',
    requireAppHeader,
    requirePerm((p) => p.servicos || p.os),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const report = starModules.getServicosReport({
          servico: parseOptTextQuery(req.query.servico),
          cliente: parseOptTextQuery(req.query.cliente),
          precoMin: parseOptNumQuery(req.query.precoMin),
          precoMax: parseOptNumQuery(req.query.precoMax),
        });
        if (!canSeeFinance(req)) {
          report.summary.faturamentoTotal = 0;
          report.summary.precoMedio = 0;
          report.items = report.items.map((it) => ({
            ...it,
            preco: 0,
            custoInsumos: 0,
            margemUnitaria: 0,
            faturamentoOs: 0,
          }));
        }
        res.json({ ok: true, report });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório de serviços.',
        });
      }
    }
  );

  app.get(
    '/api/db/relatorios/os',
    requireAppHeader,
    requirePerm((p) => p.os),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const report = starModules.getOsReport({
          startDate: parseOptDateQuery(req.query.startDate),
          endDate: parseOptDateQuery(req.query.endDate),
          cliente: parseOptTextQuery(req.query.cliente),
          status: parseOptTextQuery(req.query.status),
          faturado: parseOptTextQuery(req.query.faturado),
        });
        if (!canSeeFinance(req)) {
          report.summary.valorTotal = 0;
          report.summary.valorFaturado = 0;
          report.items = report.items.map((it) => ({ ...it, valorTotal: 0, desconto: 0 }));
        }
        res.json({ ok: true, report });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório de OS.',
        });
      }
    }
  );

  app.get(
    '/api/db/relatorios/orcamentos',
    requireAppHeader,
    requirePerm((p) => p.editor || p.os),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const report = starModules.getOrcamentosReport({
          startDate: parseOptDateQuery(req.query.startDate),
          endDate: parseOptDateQuery(req.query.endDate),
          cliente: parseOptTextQuery(req.query.cliente),
          status: parseOptTextQuery(req.query.status),
        });
        if (!canSeeFinance(req)) {
          report.summary.valorTotalPix = 0;
          report.summary.valorAprovado = 0;
          report.items = report.items.map((it) => ({
            ...it,
            valor_cartao: 0,
            valor_pix: 0,
            valor_total: 0,
          }));
        }
        res.json({ ok: true, report });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório de orçamentos.',
        });
      }
    }
  );

  app.get(
    '/api/db/relatorios/financeiro',
    requireAppHeader,
    requirePerm((p) => p.lancamentos && p.verFinanceiro, 'Relatório financeiro restrito.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const report = starModules.getFinanceiroReport({
          startDate: parseOptDateQuery(req.query.startDate),
          endDate: parseOptDateQuery(req.query.endDate),
          tipo: parseOptTextQuery(req.query.tipo),
          situacao: parseOptTextQuery(req.query.situacao),
          formaPgto: parseOptTextQuery(req.query.formaPgto),
          dateField: req.query.dateField === 'pagamento' ? 'pagamento' : 'vencimento',
        });
        res.json({ ok: true, report });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório financeiro.',
        });
      }
    }
  );

  app.get(
    '/api/db/relatorios/sku',
    requireAppHeader,
    requirePerm((p) => p.produtos || p.os),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const report = starModules.getSkuReport({
          startDate: parseOptDateQuery(req.query.startDate),
          endDate: parseOptDateQuery(req.query.endDate),
          cliente: parseOptTextQuery(req.query.cliente),
          produto: parseOptTextQuery(req.query.produto),
        });
        if (!canSeeFinance(req)) {
          report.summary.valorTotal = 0;
          report.consolidated = report.consolidated.map((c) => ({ ...c, valorTotal: 0 }));
          report.items = report.items.map((it) => ({ ...it, preco: 0, subTotal: 0 }));
        }
        res.json({ ok: true, report });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar relatório SKU.',
        });
      }
    }
  );

  // Orçamentos (orcamentos)
  const redactOrcamentoFinance = <
    T extends {
      valor_cartao: number;
      valor_pix: number;
      valor_total: number;
      pix_valor_manual: number;
      desconto: number;
      servicos: Array<{ precoCartao: number; precoPix: number }>;
    },
  >(
    q: T
  ): T => ({
    ...q,
    valor_cartao: 0,
    valor_pix: 0,
    valor_total: 0,
    pix_valor_manual: 0,
    desconto: 0,
    servicos: q.servicos.map((s) => ({ ...s, precoCartao: 0, precoPix: 0 })),
  });

  app.get(
    '/api/db/orcamentos',
    requireAppHeader,
    requirePerm((p) => p.editor || p.os),
    (req: Request, res: Response) => {
      try {
        const data = starModules.listOrcamentos({
          search: typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '',
          status: typeof req.query.status === 'string' ? req.query.status.slice(0, 20) : 'todos',
          dir: req.query.dir === 'asc' ? 'asc' : 'desc',
        });
        if (!canSeeFinance(req)) {
          data.orcamentos = data.orcamentos.map(redactOrcamentoFinance);
          data.metrics.valorPendente = 0;
          data.metrics.valorAprovado = 0;
          data.metrics.valorTotal = 0;
        }
        res.json({ ok: true, ...data });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao listar orçamentos.',
        });
      }
    }
  );

  app.get(
    '/api/db/orcamentos/:id',
    requireAppHeader,
    requirePerm((p) => p.editor || p.os),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const orc = starModules.getOrcamento(id);
        if (!orc) {
          res.status(404).json({ ok: false, error: 'Orçamento não encontrado.' });
          return;
        }
        res.json({
          ok: true,
          orcamento: canSeeFinance(req) ? orc : redactOrcamentoFinance(orc),
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao carregar orçamento.',
        });
      }
    }
  );

  app.post(
    '/api/db/orcamentos',
    verifySameOriginMutation,
    requirePerm((p) => p.editor && p.criarEditar, 'Criação de orçamentos restrita.'),
    express.json({ limit: '128kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const out = starModules.createOrcamento((req.body ?? {}) as Record<string, unknown>);
        res.status(201).json({
          ok: true,
          idOrcamento: out.idOrcamento,
          numero_orcamento: out.numero_orcamento,
          orcamento: canSeeFinance(req) ? out.orcamento : redactOrcamentoFinance(out.orcamento),
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao salvar orçamento.',
        });
      }
    }
  );

  app.put(
    '/api/db/orcamentos/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.editor && p.criarEditar, 'Edição de orçamentos restrita.'),
    express.json({ limit: '128kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const out = starModules.updateOrcamento(id, (req.body ?? {}) as Record<string, unknown>);
        res.json({
          ok: true,
          orcamento: canSeeFinance(req) ? out.orcamento : redactOrcamentoFinance(out.orcamento),
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar orçamento.',
        });
      }
    }
  );

  app.patch(
    '/api/db/orcamentos/:id/status',
    verifySameOriginMutation,
    requirePerm((p) => p.editor && p.criarEditar, 'Alteração de status de orçamento restrita.'),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const out = starModules.updateOrcamentoStatus(
          id,
          String(body.status ?? ''),
          typeof body.motivo_recusa === 'string' ? body.motivo_recusa : undefined
        );
        res.json({
          ok: true,
          orcamento: canSeeFinance(req) ? out.orcamento : redactOrcamentoFinance(out.orcamento),
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar status do orçamento.',
        });
      }
    }
  );

  app.post(
    '/api/db/orcamentos/:id/aprovar',
    verifySameOriginMutation,
    requirePerm((p) => p.editor && p.criarEditar, 'Aprovação de orçamento restrita.'),
    express.json({ limit: '32kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const out = starModules.aprovarOrcamento(id, {
          osStatus: typeof body.osStatus === 'string' ? body.osStatus : undefined,
          data_prevista: typeof body.data_prevista === 'string' ? body.data_prevista : undefined,
          hora_prevista: typeof body.hora_prevista === 'string' ? body.hora_prevista : undefined,
        });
        res.json({
          ...out,
          orcamento: canSeeFinance(req) ? out.orcamento : redactOrcamentoFinance(out.orcamento),
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao aprovar orçamento.',
        });
      }
    }
  );

  app.delete(
    '/api/db/orcamentos/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.editor && p.excluir, 'Exclusão de orçamentos restrita.'),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const out = starModules.deleteOrcamento(id);
      res.status(out.ok ? 200 : 409).json(out);
    }
  );

  // ========================= PUBLIC CEP LOOKUP (ViaCEP proxy) =========================
  app.get('/api/public/cep/:cep', requireAppHeader, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const cepDigits = String(req.params.cep ?? '').replace(/\D/g, '');
    if (!/^\d{8}$/.test(cepDigits)) {
      res.status(400).json({ ok: false, error: 'Informe um CEP válido com 8 dígitos.' });
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    try {
      const viaRes = await fetch(`https://viacep.com.br/ws/${cepDigits}/json/`, {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
      });
      if (!viaRes.ok) {
        res.status(502).json({ ok: false, error: 'Não foi possível consultar o CEP no ViaCEP.' });
        return;
      }
      const data = (await viaRes.json()) as Record<string, unknown>;
      if (data.erro) {
        res.status(404).json({ ok: false, error: 'CEP não encontrado. Preencha o endereço manualmente.' });
        return;
      }
      res.json({
        ok: true,
        cep: `${cepDigits.slice(0, 5)}-${cepDigits.slice(5)}`,
        logradouro: typeof data.logradouro === 'string' ? data.logradouro.slice(0, 70) : '',
        complemento: typeof data.complemento === 'string' ? data.complemento.slice(0, 100) : '',
        bairro: typeof data.bairro === 'string' ? data.bairro.slice(0, 45) : '',
        localidade: typeof data.localidade === 'string' ? data.localidade.slice(0, 45) : '',
        uf: typeof data.uf === 'string' ? data.uf.slice(0, 2).toUpperCase() : '',
      });
    } catch {
      res.status(502).json({ ok: false, error: 'Serviço ViaCEP indisponível no momento. Preencha manualmente.' });
    } finally {
      clearTimeout(timer);
    }
  });

  // ========================= CLIENT PORTAL (ISOLATED SELF-SERVICE) =========================
  app.get('/api/client-portal/public-info', requireAppHeader, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const branding = starAuth.getPublicBranding();
      const portalSettings = starClientPortal.getPortalSettings();
      const em = starModules.getEmitente();
      res.json({
        ok: true,
        studioName: branding.studioName,
        whatsapp: em.whatsapp || em.telefone || '',
        cidade: em.cidade || '',
        portalSettings,
      });
    } catch {
      res.json({
        ok: true,
        studioName: 'STAR STUDIO CAR',
        whatsapp: '',
        cidade: '',
        portalSettings: starClientPortal.getPortalSettings(),
      });
    }
  });

  app.post(
    '/api/client-portal/check-existing',
    verifySameOriginMutation,
    express.json({ limit: '8kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const clientIp = (typeof req.ip === 'string' && req.ip) || req.socket.remoteAddress || 'unknown';
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const result = starClientPortal.checkExistingRegistration(
          {
            email: body.email,
            telefone: body.telefone,
            documento: body.documento,
          },
          clientIp
        );
        if (!result.ok) {
          res.status(result.status).json({ ok: false, error: result.error });
          return;
        }
        res.json(result);
      } catch {
        res.status(500).json({ ok: false, error: 'Erro ao verificar cadastro existente.' });
      }
    }
  );

  app.post(
    '/api/client-portal/register',
    verifySameOriginMutation,
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const clientIp = (typeof req.ip === 'string' && req.ip) || req.socket.remoteAddress || 'unknown';
      const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const result = starClientPortal.registerCustomer(body, clientIp, userAgent);
        if (body.rememberMe) {
          setClientRememberCookie(req, res, result.token);
        } else {
          setClientRememberCookie(req, res, null);
        }
        res.status(201).json({
          ...result,
          portalSettings: starClientPortal.getPortalSettings(),
        });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Não foi possível concluir seu cadastro.',
        });
      }
    }
  );

  app.post(
    '/api/client-portal/login',
    verifySameOriginMutation,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rememberMe = Boolean(body.rememberMe);
      const clientIp = (typeof req.ip === 'string' && req.ip) || req.socket.remoteAddress || 'unknown';
      const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
      try {
        const result = starClientPortal.loginCustomer(body.email, body.password, rememberMe, clientIp, userAgent);
        if (!result.ok) {
          res.status(result.status).json({ ok: false, error: result.error });
          return;
        }
        setClientRememberCookie(req, res, rememberMe ? result.token : null);
        res.json({
          ...result,
          portalSettings: starClientPortal.getPortalSettings(),
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao autenticar cliente.',
        });
      }
    }
  );

  app.post('/api/client-portal/logout', verifySameOriginMutation, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractClientBearerToken(req) || extractClientCookieToken(req);
    starClientPortal.revokeSessionToken(token);
    setClientRememberCookie(req, res, null);
    res.json({ ok: true });
  });

  app.post(
    '/api/client-portal/forgot-password',
    verifySameOriginMutation,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const clientIp = (typeof req.ip === 'string' && req.ip) || req.socket.remoteAddress || 'unknown';
      const result = starClientPortal.verifyIdentityAndResetPassword(
        (req.body ?? {}) as Record<string, unknown>,
        clientIp
      );
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.json(result);
    }
  );

  app.get('/api/client-portal/me', requireAppHeader, requireClientAuth, (req: Request, res: Response) => {
    const cr = req as ClientAuthedRequest;
    res.json({
      ok: true,
      user: cr.clientUser,
      token: cr.clientToken,
      portalSettings: starClientPortal.getPortalSettings(),
    });
  });

  app.put(
    '/api/client-portal/me',
    verifySameOriginMutation,
    requireClientAuth,
    express.json({ limit: '32kb' }),
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      try {
        const updated = starClientPortal.updateOwnProfile(
          cr.clientUser!,
          (req.body ?? {}) as Record<string, unknown>
        );
        res.json({ ok: true, user: updated });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar seus dados.',
        });
      }
    }
  );

  app.put(
    '/api/client-portal/password',
    verifySameOriginMutation,
    requireClientAuth,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      const clientIp = (typeof req.ip === 'string' && req.ip) || req.socket.remoteAddress || 'unknown';
      const result = starClientPortal.changeOwnPassword(
        cr.clientUser!.idUsuarioCliente,
        cr.clientToken ?? null,
        (req.body ?? {}) as Record<string, unknown>,
        clientIp
      );
      if (!result.ok) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.get('/api/client-portal/dashboard', requireAppHeader, requireClientAuth, (req: Request, res: Response) => {
    const cr = req as ClientAuthedRequest;
    res.json({ ok: true, ...starClientPortal.getDashboardForClient(cr.clientUser!) });
  });

  app.get('/api/client-portal/vehicles', requireAppHeader, requireClientAuth, (req: Request, res: Response) => {
    const cr = req as ClientAuthedRequest;
    res.json({ ok: true, vehicles: starClientPortal.listVehiclesForClient(cr.clientUser!.clientes_id) });
  });

  app.post(
    '/api/client-portal/vehicles',
    verifySameOriginMutation,
    requireClientAuth,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      try {
        const created = starClientPortal.createVehicleForClient(
          cr.clientUser!,
          (req.body ?? {}) as Record<string, unknown>
        );
        res.status(201).json({ ok: true, ...created });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao cadastrar veículo.',
        });
      }
    }
  );

  app.put(
    '/api/client-portal/vehicles/:id',
    verifySameOriginMutation,
    requireClientAuth,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Veículo inválido.' }); return; }
      try {
        res.json(
          starClientPortal.updateVehicleForClient(cr.clientUser!, id, (req.body ?? {}) as Record<string, unknown>)
        );
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar veículo.',
        });
      }
    }
  );

  app.delete(
    '/api/client-portal/vehicles/:id',
    verifySameOriginMutation,
    requireClientAuth,
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Veículo inválido.' }); return; }
      const out = starClientPortal.deleteVehicleForClient(cr.clientUser!, id);
      res.status(out.ok ? 200 : 409).json(out);
    }
  );

  app.get('/api/client-portal/services', requireAppHeader, requireClientAuth, (req: Request, res: Response) => {
    const cr = req as ClientAuthedRequest;
    res.json({ ok: true, orders: starClientPortal.listOrdersForClient(cr.clientUser!.clientes_id) });
  });

  app.get(
    '/api/client-portal/os-photos/:id/file',
    requireAppHeader,
    requireClientAuth,
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      const id = parsePosInt(req.params.id);
      if (!id) {
        res.status(400).json({ ok: false, error: 'Foto inválida.' });
        return;
      }
      const out = starClientPortal.getOsPhotoFileForClient(id, cr.clientUser!.clientes_id);
      if (!out.ok) {
        res.status(out.status).json({ ok: false, error: out.error });
        return;
      }
      res.setHeader('Content-Type', out.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.sendFile(out.filePath);
    }
  );

  app.get('/api/client-portal/orcamentos', requireAppHeader, requireClientAuth, (req: Request, res: Response) => {
    const cr = req as ClientAuthedRequest;
    res.json({
      ok: true,
      orcamentos: starClientPortal.listOrcamentosForClient(cr.clientUser!),
      settings: starClientPortal.getPortalSettings(),
    });
  });

  app.post(
    '/api/client-portal/orcamentos/:id/respond',
    verifySameOriginMutation,
    requireClientAuth,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Orçamento inválido.' }); return; }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const acao = body.acao === 'recusar' ? 'recusar' : 'aprovar';
      try {
        res.json(starClientPortal.respondOrcamentoForClient(cr.clientUser!, id, acao, body));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao responder orçamento.',
        });
      }
    }
  );

  app.get('/api/client-portal/agendamentos', requireAppHeader, requireClientAuth, (req: Request, res: Response) => {
    const cr = req as ClientAuthedRequest;
    res.json({
      ok: true,
      agendamentos: starClientPortal.listAgendamentosForClient(cr.clientUser!.clientes_id),
      settings: starClientPortal.getPortalSettings(),
    });
  });

  app.post(
    '/api/client-portal/agendamentos',
    verifySameOriginMutation,
    requireClientAuth,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      try {
        const out = starClientPortal.requestAgendamentoForClient(
          cr.clientUser!,
          (req.body ?? {}) as Record<string, unknown>
        );
        res.status(201).json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao solicitar agendamento.',
        });
      }
    }
  );

  app.patch(
    '/api/client-portal/agendamentos/:id/cancel',
    verifySameOriginMutation,
    requireClientAuth,
    (req: Request, res: Response) => {
      const cr = req as ClientAuthedRequest;
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Agendamento inválido.' }); return; }
      const out = starClientPortal.cancelAgendamentoForClient(cr.clientUser!, id);
      res.status(out.ok ? 200 : 400).json(out);
    }
  );

  app.get('/api/client-portal/catalog-services', requireAppHeader, requireClientAuth, (_req: Request, res: Response) => {
    res.json({ ok: true, services: starClientPortal.listCatalogServices() });
  });

  // ========================= ADM PORTAL CONTROL (/api/db/portal-adm/*) =========================
  app.get(
    '/api/db/portal-adm/clients',
    requireAppHeader,
    requirePerm((p) => p.clientes),
    (req: Request, res: Response) => {
      const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '';
      const filter = typeof req.query.filter === 'string' ? req.query.filter.slice(0, 30) : 'todos';
      res.json({ ok: true, ...starClientPortal.adminListClientsWithPortal(search, filter) });
    }
  );

  app.get(
    '/api/db/portal-adm/clients/:id',
    requireAppHeader,
    requirePerm((p) => p.clientes),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const dossier = starClientPortal.adminGetFullClientDossier(id);
      if (!dossier) { res.status(404).json({ ok: false, error: 'Cliente não encontrado.' }); return; }
      if (!canSeeFinance(req)) {
        dossier.orders = dossier.orders.map((o) => ({ ...o, valorTotal: 0, desconto: 0 }));
      }
      res.json({ ok: true, dossier });
    }
  );

  app.put(
    '/api/db/portal-adm/clients/:id',
    verifySameOriginMutation,
    requirePerm((p) => p.clientes && p.criarEditar),
    express.json({ limit: '32kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        res.json(starClientPortal.adminUpdateClientProfile(id, (req.body ?? {}) as Record<string, unknown>));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar cadastro.',
        });
      }
    }
  );

  app.post(
    '/api/db/portal-adm/clients/:id/provision',
    verifySameOriginMutation,
    requirePerm((p) => (p.clientes || p.usuarios) && p.criarEditar),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        res.status(201).json(starClientPortal.adminProvisionPortalAccess(id, body));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao criar acesso ao portal.',
        });
      }
    }
  );

  app.patch(
    '/api/db/portal-adm/accounts/:id/status',
    verifySameOriginMutation,
    requirePerm((p) => (p.clientes || p.usuarios) && p.criarEditar),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Conta inválida.' }); return; }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const nextStatus = body.status === 'bloqueado' ? 'bloqueado' : 'ativo';
      try {
        res.json(starClientPortal.adminTogglePortalStatus(id, nextStatus));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao alterar status da conta.',
        });
      }
    }
  );

  app.post(
    '/api/db/portal-adm/accounts/:id/recovery-code',
    verifySameOriginMutation,
    requirePerm((p) => (p.clientes || p.usuarios) && p.criarEditar),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Conta inválida.' }); return; }
      try {
        res.json(starClientPortal.adminGenerateRecoveryCode(id));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar código de redefinição.',
        });
      }
    }
  );

  app.get(
    '/api/db/portal-adm/services-feed',
    requireAppHeader,
    requirePerm((p) => p.clientes || p.os || p.servicos),
    (req: Request, res: Response) => {
      const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 120) : '';
      let items = starClientPortal.adminListClientServicesFeed(search);
      if (!canSeeFinance(req)) {
        items = items.map((it) => ({ ...it, preco: 0, subTotal: 0 }));
      }
      res.json({ ok: true, items });
    }
  );

  app.get(
    '/api/db/portal-adm/accounts',
    requireAppHeader,
    requirePerm((p) => p.clientes || p.usuarios),
    (_req: Request, res: Response) => {
      res.json({ ok: true, ...starClientPortal.adminListPortalAccounts() });
    }
  );

  app.post(
    '/api/db/portal-adm/clients/:id/update-link',
    verifySameOriginMutation,
    requirePerm((p) => (p.clientes || p.usuarios) && p.criarEditar),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        const proto = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
        const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
        const baseUrl = `${proto}://${host}`;
        res.json(starClientPortal.adminGenerateClientUpdateLink(id, baseUrl));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao gerar link de atualização.',
        });
      }
    }
  );

  app.put(
    '/api/db/portal-adm/clients/:id/access',
    verifySameOriginMutation,
    requirePerm((p) => (p.clientes || p.usuarios) && p.criarEditar),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'ID inválido.' }); return; }
      try {
        res.json(starClientPortal.adminUpdateClientAccess(id, (req.body ?? {}) as Record<string, unknown>));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar dados de acesso.',
        });
      }
    }
  );

  app.put(
    '/api/db/portal-adm/settings',
    verifySameOriginMutation,
    requirePerm((p) => (p.configuracoes || p.usuarios || p.clientes) && p.criarEditar),
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const settings = starClientPortal.updatePortalSettings((req.body ?? {}) as Record<string, unknown>);
      res.json({ ok: true, settings });
    }
  );

  // ========================= CMS GERENCIADOR DO SITE (/api/db/cms/*) =========================
  const cmsReadPerm = requirePerm((p) => p.configuracoes || p.servicos || p.clientes);
  const cmsWritePerm = requirePerm((p) => (p.configuracoes || p.servicos) && p.criarEditar);

  app.get('/api/db/cms/overview', requireAppHeader, cmsReadPerm, (_req: Request, res: Response) => {
    try {
      res.json({ ok: true, ...starCms.getAdminOverview() });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao carregar gerenciador do site.',
      });
    }
  });

  app.put(
    '/api/db/cms/settings',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '1mb' }),
    (req: Request, res: Response) => {
      try {
        res.json({ ok: true, ...starCms.updateSettings((req.body ?? {}) as Record<string, unknown>) });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao salvar configurações do site.',
        });
      }
    }
  );

  app.post(
    '/api/db/cms/media',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '8mb' }),
    (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as Record<string, unknown>;
        const out = starCms.saveUploadedMedia(body.dataUrl);
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao enviar imagem.',
        });
      }
    }
  );

  // Menus
  app.post(
    '/api/db/cms/menus',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      try {
        res.status(201).json({ ok: true, ...starCms.saveMenu((req.body ?? {}) as Record<string, unknown>) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao criar menu.' });
      }
    }
  );

  app.put(
    '/api/db/cms/menus/reorder',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      try {
        const ids = Array.isArray((req.body as Record<string, unknown>)?.ids)
          ? ((req.body as Record<string, unknown>).ids as unknown[]).map((n) => Number(n))
          : [];
        res.json({ ok: true, ...starCms.reorderMenus(ids) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao ordenar menus.' });
      }
    }
  );

  app.put(
    '/api/db/cms/menus/:id',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Menu inválido.' }); return; }
      try {
        res.json({ ok: true, ...starCms.saveMenu((req.body ?? {}) as Record<string, unknown>, id) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar menu.' });
      }
    }
  );

  app.delete('/api/db/cms/menus/:id', verifySameOriginMutation, cmsWritePerm, (req: Request, res: Response) => {
    const id = parsePosInt(req.params.id);
    if (!id) { res.status(400).json({ ok: false, error: 'Menu inválido.' }); return; }
    res.json({ ok: true, ...starCms.deleteMenu(id) });
  });

  // Pages & Sections
  app.post(
    '/api/db/cms/pages',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '256kb' }),
    (req: Request, res: Response) => {
      try {
        res.status(201).json({ ok: true, ...starCms.savePage((req.body ?? {}) as Record<string, unknown>) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao criar página.' });
      }
    }
  );

  app.put(
    '/api/db/cms/pages/:id',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '256kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Página inválida.' }); return; }
      try {
        res.json({ ok: true, ...starCms.savePage((req.body ?? {}) as Record<string, unknown>, id) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar página.' });
      }
    }
  );

  app.put(
    '/api/db/cms/pages/:id/sections',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '256kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Página inválida.' }); return; }
      try {
        const secs = Array.isArray((req.body as Record<string, unknown>)?.sections)
          ? ((req.body as Record<string, unknown>).sections as unknown[])
          : [];
        res.json({ ok: true, ...starCms.updatePageSections(id, secs) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao salvar seções.' });
      }
    }
  );

  app.post(
    '/api/db/cms/pages/:id/duplicate',
    verifySameOriginMutation,
    cmsWritePerm,
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Página inválida.' }); return; }
      try {
        res.status(201).json({ ok: true, ...starCms.duplicatePage(id) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao duplicar página.' });
      }
    }
  );

  app.delete('/api/db/cms/pages/:id', verifySameOriginMutation, cmsWritePerm, (req: Request, res: Response) => {
    const id = parsePosInt(req.params.id);
    if (!id) { res.status(400).json({ ok: false, error: 'Página inválida.' }); return; }
    try {
      res.json({ ok: true, ...starCms.deletePage(id) });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao excluir página.' });
    }
  });

  // Banners
  app.post(
    '/api/db/cms/banners',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      try {
        res.status(201).json({ ok: true, ...starCms.saveBanner((req.body ?? {}) as Record<string, unknown>) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao criar banner.' });
      }
    }
  );

  app.put(
    '/api/db/cms/banners/:id',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Banner inválido.' }); return; }
      try {
        res.json({ ok: true, ...starCms.saveBanner((req.body ?? {}) as Record<string, unknown>, id) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar banner.' });
      }
    }
  );

  app.delete('/api/db/cms/banners/:id', verifySameOriginMutation, cmsWritePerm, (req: Request, res: Response) => {
    const id = parsePosInt(req.params.id);
    if (!id) { res.status(400).json({ ok: false, error: 'Banner inválido.' }); return; }
    res.json({ ok: true, ...starCms.deleteBanner(id) });
  });

  // Services integrated with SQL `servicos`
  app.post(
    '/api/db/cms/services',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      try {
        res.status(201).json({ ok: true, ...starCms.saveServiceForCms((req.body ?? {}) as Record<string, unknown>) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao cadastrar serviço.' });
      }
    }
  );

  app.put(
    '/api/db/cms/services/:id',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Serviço inválido.' }); return; }
      try {
        res.json({ ok: true, ...starCms.saveServiceForCms((req.body ?? {}) as Record<string, unknown>, id) });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar serviço.' });
      }
    }
  );

  app.delete('/api/db/cms/services/:id', verifySameOriginMutation, cmsWritePerm, (req: Request, res: Response) => {
    const id = parsePosInt(req.params.id);
    if (!id) { res.status(400).json({ ok: false, error: 'Serviço inválido.' }); return; }
    const mode = req.query.mode === 'delete' ? 'delete' : 'archive';
    try {
      res.json({ ok: true, ...starCms.archiveOrDeleteService(id, mode) });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao arquivar serviço.' });
    }
  });

  // Gallery Categories & Items
  app.post(
    '/api/db/cms/gallery-categories',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      try {
        res.status(201).json({
          ok: true,
          ...starCms.saveGalleryCategory((req.body ?? {}) as Record<string, unknown>),
        });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao criar categoria.' });
      }
    }
  );

  app.put(
    '/api/db/cms/gallery-categories/:id',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Categoria inválida.' }); return; }
      try {
        res.json({
          ok: true,
          ...starCms.saveGalleryCategory((req.body ?? {}) as Record<string, unknown>, id),
        });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar categoria.' });
      }
    }
  );

  app.delete('/api/db/cms/gallery-categories/:id', verifySameOriginMutation, cmsWritePerm, (req: Request, res: Response) => {
    const id = parsePosInt(req.params.id);
    if (!id) { res.status(400).json({ ok: false, error: 'Categoria inválida.' }); return; }
    res.json({ ok: true, ...starCms.deleteGalleryCategory(id) });
  });

  app.post(
    '/api/db/cms/gallery',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      try {
        res.status(201).json({
          ok: true,
          ...starCms.saveGalleryItem((req.body ?? {}) as Record<string, unknown>),
        });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao salvar foto.' });
      }
    }
  );

  app.put(
    '/api/db/cms/gallery/:id',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '64kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Item de galeria inválido.' }); return; }
      try {
        res.json({
          ok: true,
          ...starCms.saveGalleryItem((req.body ?? {}) as Record<string, unknown>, id),
        });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar foto.' });
      }
    }
  );

  app.delete('/api/db/cms/gallery/:id', verifySameOriginMutation, cmsWritePerm, (req: Request, res: Response) => {
    const id = parsePosInt(req.params.id);
    if (!id) { res.status(400).json({ ok: false, error: 'Item de galeria inválido.' }); return; }
    res.json({ ok: true, ...starCms.deleteGalleryItem(id) });
  });

  // Testimonials
  app.post(
    '/api/db/cms/testimonials',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      try {
        res.status(201).json({
          ok: true,
          ...starCms.saveTestimonial((req.body ?? {}) as Record<string, unknown>),
        });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao criar depoimento.' });
      }
    }
  );

  app.put(
    '/api/db/cms/testimonials/:id',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Depoimento inválido.' }); return; }
      try {
        res.json({
          ok: true,
          ...starCms.saveTestimonial((req.body ?? {}) as Record<string, unknown>, id),
        });
      } catch (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Erro ao atualizar depoimento.' });
      }
    }
  );

  app.delete('/api/db/cms/testimonials/:id', verifySameOriginMutation, cmsWritePerm, (req: Request, res: Response) => {
    const id = parsePosInt(req.params.id);
    if (!id) { res.status(400).json({ ok: false, error: 'Depoimento inválido.' }); return; }
    res.json({ ok: true, ...starCms.deleteTestimonial(id) });
  });

  // Solicitations (public quotes/schedules -> ADM)
  app.get('/api/db/cms/solicitacoes', requireAppHeader, cmsReadPerm, (req: Request, res: Response) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'todas';
    res.json({ ok: true, solicitacoes: starCms.listSolicitacoes(status) });
  });

  app.patch(
    '/api/db/cms/solicitacoes/:id/status',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Solicitação inválida.' }); return; }
      const rawStatus = String((req.body as Record<string, unknown>)?.status ?? 'em_analise');
      res.json({ ok: true, ...starCms.updateSolicitacaoStatus(id, rawStatus) });
    }
  );

  app.post(
    '/api/db/cms/solicitacoes/:id/convert',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Solicitação inválida.' }); return; }
      const rawAction = String((req.body as Record<string, unknown>)?.action ?? 'cliente');
      const action =
        rawAction === 'orcamento' || rawAction === 'agendamento' ? rawAction : 'cliente';
      try {
        const out = starCms.convertSolicitacao(id, action, (input) => starDb.createClient(input));
        res.json(out);
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao converter solicitação.',
        });
      }
    }
  );

  // Publication lifecycle
  app.post(
    '/api/db/cms/publish',
    verifySameOriginMutation,
    cmsWritePerm,
    express.json({ limit: '16kb' }),
    (req: Request, res: Response) => {
      const actor = (req as AuthedRequest).authUser;
      const notas = String((req.body as Record<string, unknown>)?.notas ?? '');
      try {
        res.json(starCms.publishSite(actor?.nome ?? 'Administrador', notas));
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao publicar site.',
        });
      }
    }
  );

  app.post(
    '/api/db/cms/unpublish',
    verifySameOriginMutation,
    cmsWritePerm,
    (_req: Request, res: Response) => {
      res.json(starCms.unpublishSite());
    }
  );

  app.post(
    '/api/db/cms/publications/:id/restore',
    verifySameOriginMutation,
    cmsWritePerm,
    (req: Request, res: Response) => {
      const id = parsePosInt(req.params.id);
      if (!id) { res.status(400).json({ ok: false, error: 'Versão inválida.' }); return; }
      const actor = (req as AuthedRequest).authUser;
      try {
        res.json(starCms.restorePublication(id, actor?.nome ?? 'Administrador'));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao restaurar versão.',
        });
      }
    }
  );

  if (isProd) {
    app.use(express.static(DIST_DIR, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = safeJoin(DIST_DIR, 'index.html');
      const rawHtml = fs.readFileSync(indexPath, 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(patchHtmlIconLinks(rawHtml));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: disableHmr
        ? [
            {
              name: 'disable-vite-client-ws-when-hmr-off',
              enforce: 'post',
              transform(code, id) {
                if (id.includes('vite/dist/client/client.mjs')) {
                  return code.replace(
                    /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                    'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
                  );
                }
                return null;
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: disableHmr ? false : undefined,
        watch: disableHmr ? null : {},
      },
      appType: 'custom',
    });

    app.use(vite.middlewares);

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = safeJoin(ROOT_DIR, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, template);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.status(200).send(patchHtmlIconLinks(transformed));
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`STAR STUDIO CAR server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
