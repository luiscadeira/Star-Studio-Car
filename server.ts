import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StarStudioDatabase, type ExportArtifactKey } from './server/starDatabase.ts';
import { StarStudioModules } from './server/starDatabaseModules.ts';
import { StarStudioAuth, type AuthUserProfile, type UserPermissions } from './server/starAuth.ts';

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

  return {
    id: '/',
    name: currentMeta.studioName || DEFAULT_META.studioName,
    short_name: currentMeta.shortName || DEFAULT_META.shortName,
    description:
      'Gestão de agendamentos, orçamentos, vistoria veicular, clientes e financeiro para a STAR STUDIO CAR.',
    theme_color: '#111418',
    background_color: '#F5F6F8',
    display: 'standalone',
    orientation: 'portrait-primary',
    lang: 'pt-BR',
    start_url: '/',
    scope: '/',
    icons,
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

  type AuthedRequest = Request & { authUser?: AuthUserProfile };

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
      const body = (req.body ?? {}) as Record<string, unknown>;
      try {
        const result = starAuth.createUser(body);
        if (!result.ok) {
          res.status(result.status).json({ ok: false, error: result.error });
          return;
        }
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
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao excluir usuário.',
      });
    }
  });

  // Block direct unauthenticated static serving of raw .sql dumps inside public/assets
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (/\.sql(?:$|\?)/i.test(req.path) && !req.path.startsWith('/api/')) {
      res.status(403).type('text/plain').send('Acesso direto a arquivos SQL bloqueado.');
      return;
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
          };
          dashboard.monthlySeries = [];
          dashboard.paymentBreakdown = [];
          dashboard.recentOs = dashboard.recentOs.map((o) => ({ ...o, valorTotal: 0 }));
          dashboard.topServices = dashboard.topServices.map((s) => ({ ...s, total: 0 }));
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

  app.get(
    '/api/db/lookups',
    requireAppHeader,
    requirePerm((p) => p.clientes || p.veiculos || p.agendamentos || p.os || p.lancamentos),
    (_req: Request, res: Response) => {
      try {
        res.json({ ok: true, ...starModules.getLookupOptions() });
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
        const out = starModules.createProduct((req.body ?? {}) as Record<string, unknown>);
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
        res.json(starModules.updateProduct(id, (req.body ?? {}) as Record<string, unknown>));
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
      const delta = Number((req.body as Record<string, unknown> | undefined)?.delta ?? 0);
      if (!Number.isFinite(delta) || Math.abs(delta) > 100000) {
        res.status(400).json({ ok: false, error: 'Quantidade inválida.' });
        return;
      }
      try {
        res.json(starModules.adjustProductStock(id, delta));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao ajustar estoque.',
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
        const out = starModules.createAgendamento((req.body ?? {}) as Record<string, unknown>);
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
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
        res.json(starModules.updateAgendamento(id, (req.body ?? {}) as Record<string, unknown>));
      } catch (err) {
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
        res.json(starModules.updateAgendamentoStatus(id, status));
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao alterar status.',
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
        const out = starModules.createOs((req.body ?? {}) as Record<string, unknown>);
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao criar ordem de serviço.',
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
        res.json(
          starModules.updateOsStatus(
            id,
            String(body.status ?? ''),
            typeof body.faturado === 'boolean' ? body.faturado : undefined
          )
        );
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao atualizar OS.',
        });
      }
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
        res.status(201).json({ ok: true, ...out });
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Erro ao criar lançamento.',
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
      res.status(out.ok ? 200 : 409).json(out);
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
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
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
