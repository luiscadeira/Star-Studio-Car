import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type { DatabaseSync } from 'node:sqlite';
import type { StarStudioModules } from './starDatabaseModules.ts';

export interface ClientPortalSettings {
  allowCustomerQuoteApproval: boolean;
  allowSelfRegistration: boolean;
  allowScheduleRequests: boolean;
}

export interface ClientPortalUser {
  idUsuarioCliente: number;
  clientes_id: number;
  numero_cadastro: number;
  nomeCliente: string;
  documento: string;
  telefone: string;
  celular: string;
  email: string;
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  dataCadastro: string | null;
  status: 'ativo' | 'bloqueado';
  ultimoAcesso: string | null;
  termosAceitosEm: string | null;
}

const DEFAULT_PORTAL_SETTINGS: ClientPortalSettings = {
  allowCustomerQuoteApproval: true,
  allowSelfRegistration: true,
  allowScheduleRequests: true,
};

const SESSION_STANDARD_MS = 12 * 60 * 60 * 1000; // 12h
const SESSION_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const RESET_CODE_TTL_MS = 30 * 60 * 1000; // 30 min
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_FAILURES = 8;
const DUMMY_HASH = bcrypt.hashSync('star-studio-client-timing-guard', 10);

function cleanStr(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\0<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanMultiline(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\0<>]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\0\s]/g, '').toLowerCase().slice(0, 120);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function maskEmailForHint(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return '';
  const [local, domain] = parts;
  if (!local || !domain) return '';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function digitsOnly(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '');
}

function phoneTail9(raw: unknown): string {
  const d = digitsOnly(raw);
  if (d.length < 8) return '';
  return d.length >= 10 ? d.slice(-10) : d.slice(-8);
}

function normalizePhpBcryptHash(storedHash: string): string {
  if (storedHash.startsWith('$2y$')) {
    return `$2a$${storedHash.slice(4)}`;
  }
  return storedHash;
}

function verifyPasswordHash(plain: string, stored: string): boolean {
  const trimmed = stored.trim();
  if (!trimmed || !/^\$2[aby]\$\d{2}\$/.test(trimmed)) return false;
  try {
    return bcrypt.compareSync(plain, normalizePhpBcryptHash(trimmed));
  } catch {
    return false;
  }
}

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function nowSql(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function normSearch(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isValidCpf(rawDigits: string): boolean {
  if (!rawDigits) return true; // optional
  if (rawDigits.length !== 11 || /^(\d)\1{10}$/.test(rawDigits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(rawDigits[i]) * (10 - i);
  let rev = 11 - (sum % 11);
  if (rev >= 10) rev = 0;
  if (rev !== Number(rawDigits[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(rawDigits[i]) * (11 - i);
  rev = 11 - (sum % 11);
  if (rev >= 10) rev = 0;
  return rev === Number(rawDigits[10]);
}

export interface ExistingRegistrationCheckResult {
  ok: true;
  status: 'not_found' | 'adm_only' | 'has_portal';
  firstNameHint?: string;
  numeroCadastro?: number;
  maskedEmailHint?: string;
  isBlocked?: boolean;
  matchedBy: Array<'email' | 'telefone' | 'cpf'>;
  existingHasAddress?: boolean;
  existingVehiclesCount?: number;
  verifiedMatch?: boolean;
  prefillAddress?: {
    cep: string;
    rua: string;
    numero: string;
    complemento: string;
    bairro: string;
    cidade: string;
    estado: string;
  };
  prefillVehicles?: Array<{
    montadora: string;
    carro: string;
    anoFabricacao: string;
    anoModelo: string;
    cor: string;
    placa: string;
    tipo: string;
  }>;
}

export interface ClientOsPhotoRecord {
  id: number;
  idOs: number;
  tipo: 'antes' | 'depois';
  legenda: string;
  dataCadastro: string | null;
  hasFile: boolean;
  legacyPath?: string;
}

export interface ClientMaintenanceAlert {
  idOs: number;
  numero_os: number;
  idCarros: number | null;
  veiculo: string;
  placa: string;
  dataAtendimento: string | null;
  proximaDataManutencao: string;
  servicosResumo: string;
  daysDiff: number;
  urgency: 'atrasada' | 'proxima' | 'agendada';
}

const LOOKUP_RATE_MAX = 30;
const MAX_OS_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_PHOTOS_PER_OS = 16;

function mimeFromFilename(filename: string): 'image/jpeg' | 'image/png' | 'image/webp' {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function decodeAndValidateImageDataUrl(rawDataUrl: unknown): {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
} {
  if (typeof rawDataUrl !== 'string') {
    throw new Error('Selecione uma imagem válida (JPEG, PNG ou WebP).');
  }
  const match = rawDataUrl.trim().match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new Error('Formato não suportado. Envie apenas imagens JPEG, PNG ou WebP.');
  }
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length < 16) {
    throw new Error('Arquivo de imagem vazio ou inválido.');
  }
  if (buffer.length > MAX_OS_PHOTO_BYTES) {
    throw new Error('A imagem excede o limite de 2 MB após compactação.');
  }

  // Magic-byte verification to ensure genuine raster image payload
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { buffer, mimeType: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { buffer, mimeType: 'image/png', ext: 'png' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { buffer, mimeType: 'image/webp', ext: 'webp' };
  }
  throw new Error('Conteúdo de imagem inválido ou corrompido. Envie JPEG, PNG ou WebP.');
}

export class StarClientPortal {
  private readonly getDb: () => DatabaseSync;
  private readonly getModules: () => StarStudioModules;
  private readonly photosDir: string;
  private readonly failedAttempts = new Map<string, { count: number; resetAt: number }>();
  private readonly lookupAttempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    getDb: () => DatabaseSync,
    getModules: () => StarStudioModules,
    photosDir = path.resolve(process.cwd(), 'data', 'os-photos')
  ) {
    this.getDb = getDb;
    this.getModules = getModules;
    this.photosDir = path.resolve(photosDir);
  }

  public init(): void {
    fs.mkdirSync(this.photosDir, { recursive: true });
    const db = this.getDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS usuarios_clientes (
        idUsuarioCliente INTEGER PRIMARY KEY AUTOINCREMENT,
        clientes_id INTEGER NOT NULL UNIQUE REFERENCES clientes(idClientes) ON DELETE CASCADE,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        senha_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ativo',
        termos_aceitos_em TEXT,
        ultimo_acesso TEXT,
        criado_em TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_usuarios_clientes_email ON usuarios_clientes(email);
      CREATE INDEX IF NOT EXISTS idx_usuarios_clientes_status ON usuarios_clientes(status);

      CREATE TABLE IF NOT EXISTS sessoes_clientes (
        token_hash TEXT PRIMARY KEY,
        usuario_cliente_id INTEGER NOT NULL REFERENCES usuarios_clientes(idUsuarioCliente) ON DELETE CASCADE,
        remember_me INTEGER NOT NULL DEFAULT 0,
        ip_address TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        criado_em INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessoes_clientes_expires ON sessoes_clientes(expires_at);
      CREATE INDEX IF NOT EXISTS idx_sessoes_clientes_user ON sessoes_clientes(usuario_cliente_id);

      CREATE TABLE IF NOT EXISTS historico_acessos_clientes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_cliente_id INTEGER NOT NULL REFERENCES usuarios_clientes(idUsuarioCliente) ON DELETE CASCADE,
        evento TEXT NOT NULL,
        ip_address TEXT NOT NULL DEFAULT '',
        detalhes TEXT NOT NULL DEFAULT '',
        criado_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_hist_acessos_cli_user ON historico_acessos_clientes(usuario_cliente_id, id DESC);

      CREATE TABLE IF NOT EXISTS recuperacao_senhas_clientes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_cliente_id INTEGER NOT NULL REFERENCES usuarios_clientes(idUsuarioCliente) ON DELETE CASCADE,
        codigo_hash TEXT NOT NULL,
        usado INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER NOT NULL,
        criado_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_rec_senhas_cli_user ON recuperacao_senhas_clientes(usuario_cliente_id, usado);

      CREATE TABLE IF NOT EXISTS atualizacao_links_clientes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        clientes_id INTEGER NOT NULL REFERENCES clientes(idClientes) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        usado INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER NOT NULL,
        criado_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_atualizacao_links_token ON atualizacao_links_clientes(token_hash);
      CREATE INDEX IF NOT EXISTS idx_atualizacao_links_cli ON atualizacao_links_clientes(clientes_id);
    `);

    const existingCfg = db
      .prepare("SELECT value_json FROM app_config WHERE key = 'client_portal_settings'")
      .get() as { value_json: string } | undefined;
    if (!existingCfg) {
      db.prepare("INSERT OR IGNORE INTO app_config (key, value_json, updated_at) VALUES (?, ?, ?)").run(
        'client_portal_settings',
        JSON.stringify(DEFAULT_PORTAL_SETTINGS),
        nowSql()
      );
    }
  }

  /* ========================= SETTINGS ========================= */
  public getPortalSettings(): ClientPortalSettings {
    const db = this.getDb();
    const row = db
      .prepare("SELECT value_json FROM app_config WHERE key = 'client_portal_settings'")
      .get() as { value_json: string } | undefined;
    if (!row) return { ...DEFAULT_PORTAL_SETTINGS };
    try {
      const parsed = JSON.parse(row.value_json) as Partial<ClientPortalSettings>;
      return {
        allowCustomerQuoteApproval: parsed.allowCustomerQuoteApproval !== false,
        allowSelfRegistration: parsed.allowSelfRegistration !== false,
        allowScheduleRequests: parsed.allowScheduleRequests !== false,
      };
    } catch {
      return { ...DEFAULT_PORTAL_SETTINGS };
    }
  }

  public updatePortalSettings(patch: Partial<ClientPortalSettings>): ClientPortalSettings {
    const current = this.getPortalSettings();
    const next: ClientPortalSettings = {
      allowCustomerQuoteApproval:
        typeof patch.allowCustomerQuoteApproval === 'boolean'
          ? patch.allowCustomerQuoteApproval
          : current.allowCustomerQuoteApproval,
      allowSelfRegistration:
        typeof patch.allowSelfRegistration === 'boolean'
          ? patch.allowSelfRegistration
          : current.allowSelfRegistration,
      allowScheduleRequests:
        typeof patch.allowScheduleRequests === 'boolean'
          ? patch.allowScheduleRequests
          : current.allowScheduleRequests,
    };
    this.getDb()
      .prepare(
        "INSERT OR REPLACE INTO app_config (key, value_json, updated_at) VALUES ('client_portal_settings', ?, ?)"
      )
      .run(JSON.stringify(next), nowSql());
    return next;
  }

  /* ========================= RATE LIMITING & AUDIT ========================= */
  private checkRateLimit(key: string): { allowed: boolean; retryMinutes?: number } {
    const now = Date.now();
    const entry = this.failedAttempts.get(key);
    if (!entry) return { allowed: true };
    if (entry.resetAt <= now) {
      this.failedAttempts.delete(key);
      return { allowed: true };
    }
    if (entry.count >= RATE_MAX_FAILURES) {
      return {
        allowed: false,
        retryMinutes: Math.max(1, Math.ceil((entry.resetAt - now) / 60000)),
      };
    }
    return { allowed: true };
  }

  private recordFailure(key: string): void {
    const now = Date.now();
    if (this.failedAttempts.size > 500) {
      for (const [k, v] of this.failedAttempts.entries()) {
        if (v.resetAt <= now) this.failedAttempts.delete(k);
      }
    }
    const existing = this.failedAttempts.get(key);
    if (!existing || existing.resetAt <= now) {
      this.failedAttempts.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    } else {
      existing.count += 1;
    }
  }

  private consumeLookupQuota(clientIp: string): { allowed: boolean; retryMinutes?: number } {
    const now = Date.now();
    if (this.lookupAttempts.size > 500) {
      for (const [k, v] of this.lookupAttempts.entries()) {
        if (v.resetAt <= now) this.lookupAttempts.delete(k);
      }
    }
    const key = `chk:${clientIp || 'unknown'}`;
    const entry = this.lookupAttempts.get(key);
    if (!entry || entry.resetAt <= now) {
      this.lookupAttempts.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
      return { allowed: true };
    }
    if (entry.count >= LOOKUP_RATE_MAX) {
      return {
        allowed: false,
        retryMinutes: Math.max(1, Math.ceil((entry.resetAt - now) / 60000)),
      };
    }
    entry.count += 1;
    return { allowed: true };
  }

  private logAccessEvent(
    db: DatabaseSync,
    usuarioClienteId: number,
    evento: string,
    ipAddress = '',
    detalhes = ''
  ): void {
    db.prepare(
      `INSERT INTO historico_acessos_clientes (usuario_cliente_id, evento, ip_address, detalhes, criado_em)
       VALUES (?, ?, ?, ?, ?)`
    ).run(usuarioClienteId, cleanStr(evento, 40), cleanStr(ipAddress, 60), cleanStr(detalhes, 240), nowSql());
  }

  private loadClientPortalUserByPortalId(
    db: DatabaseSync,
    idUsuarioCliente: number
  ): ClientPortalUser | null {
    const row = db
      .prepare(`
        SELECT
          uc.idUsuarioCliente,
          uc.clientes_id,
          uc.email AS portalEmail,
          uc.status,
          uc.termos_aceitos_em,
          uc.ultimo_acesso,
          c.numero_cadastro,
          c.nomeCliente,
          c.documento,
          c.telefone,
          c.celular,
          c.email AS cliEmail,
          c.cep,
          c.rua,
          c.numero,
          c.complemento,
          c.bairro,
          c.cidade,
          c.estado,
          c.dataCadastro
        FROM usuarios_clientes uc
        INNER JOIN clientes c ON c.idClientes = uc.clientes_id
        WHERE uc.idUsuarioCliente = ?
      `)
      .get(idUsuarioCliente) as Record<string, unknown> | undefined;

    if (!row) return null;
    return {
      idUsuarioCliente: Number(row.idUsuarioCliente),
      clientes_id: Number(row.clientes_id),
      numero_cadastro: Number(row.numero_cadastro ?? row.clientes_id),
      nomeCliente: String(row.nomeCliente ?? ''),
      documento: String(row.documento ?? ''),
      telefone: String(row.telefone ?? ''),
      celular: String(row.celular ?? ''),
      email: String(row.portalEmail || row.cliEmail || ''),
      cep: String(row.cep ?? ''),
      rua: String(row.rua ?? ''),
      numero: String(row.numero ?? ''),
      complemento: String(row.complemento ?? ''),
      bairro: String(row.bairro ?? ''),
      cidade: String(row.cidade ?? ''),
      estado: String(row.estado ?? ''),
      dataCadastro: row.dataCadastro ? String(row.dataCadastro) : null,
      status: String(row.status) === 'bloqueado' ? 'bloqueado' : 'ativo',
      ultimoAcesso: row.ultimo_acesso ? String(row.ultimo_acesso) : null,
      termosAceitosEm: row.termos_aceitos_em ? String(row.termos_aceitos_em) : null,
    };
  }

  private createSession(
    db: DatabaseSync,
    idUsuarioCliente: number,
    rememberMe: boolean,
    ipAddress: string,
    userAgent: string
  ): { token: string; expiresAt: number } {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const ttl = rememberMe ? SESSION_REMEMBER_MS : SESSION_STANDARD_MS;
    const expiresAt = now + ttl;

    db.prepare('DELETE FROM sessoes_clientes WHERE expires_at <= ?').run(now);
    db.prepare(`
      INSERT INTO sessoes_clientes (token_hash, usuario_cliente_id, remember_me, ip_address, user_agent, criado_em, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      hashToken(rawToken),
      idUsuarioCliente,
      rememberMe ? 1 : 0,
      cleanStr(ipAddress, 60),
      cleanStr(userAgent, 180),
      now,
      expiresAt
    );

    return { token: rawToken, expiresAt };
  }

  /* ========================= CLIENT MATCHING (NO DUPLICATES) ========================= */
  private findExistingClientId(
    db: DatabaseSync,
    params: { email: string; phone: string; documento: string }
  ): number | null {
    // 1. Exact email match in `clientes` (prefer record with most OS, vehicles and valid document)
    if (params.email) {
      const byEmail = db
        .prepare(
          `SELECT c.idClientes
           FROM clientes c
           WHERE LOWER(TRIM(c.email)) = ?
           ORDER BY
             (SELECT COUNT(*) FROM os o WHERE o.clientes_id = c.idClientes) DESC,
             (SELECT COUNT(*) FROM carros v WHERE v.idClientes = c.idClientes) DESC,
             CASE WHEN TRIM(COALESCE(c.documento, '')) NOT IN ('', '0') THEN 1 ELSE 0 END DESC,
             c.idClientes ASC
           LIMIT 1`
        )
        .get(params.email) as { idClientes: number } | undefined;
      if (byEmail) return Number(byEmail.idClientes);
    }

    // 2. Normalized phone match against `telefone` or `celular`
    const tail = phoneTail9(params.phone);
    if (tail && tail.length >= 8) {
      const candidates = db
        .prepare("SELECT idClientes, telefone, celular FROM clientes WHERE TRIM(COALESCE(telefone,'')) <> '' OR TRIM(COALESCE(celular,'')) <> ''")
        .all() as Array<{ idClientes: number; telefone: string; celular: string }>;
      for (const c of candidates) {
        const t1 = phoneTail9(c.telefone);
        const t2 = phoneTail9(c.celular);
        if ((t1 && t1 === tail) || (t2 && t2 === tail)) {
          return Number(c.idClientes);
        }
      }
    }

    // 3. Normalized CPF/CNPJ match if provided
    const docDigits = digitsOnly(params.documento);
    if (docDigits.length >= 11) {
      const docs = db
        .prepare("SELECT idClientes, documento FROM clientes WHERE TRIM(COALESCE(documento,'')) <> ''")
        .all() as Array<{ idClientes: number; documento: string }>;
      for (const d of docs) {
        if (digitsOnly(d.documento) === docDigits) {
          return Number(d.idClientes);
        }
      }
    }

    return null;
  }

  public checkExistingRegistration(
    input: { email?: unknown; telefone?: unknown; documento?: unknown },
    clientIp = 'unknown'
  ): ExistingRegistrationCheckResult | { ok: false; status: number; error: string } {
    const quota = this.consumeLookupQuota(clientIp);
    if (!quota.allowed) {
      return {
        ok: false,
        status: 429,
        error: `Muitas consultas em sequência. Aguarde ${quota.retryMinutes} minuto(s) e tente novamente.`,
      };
    }

    const email = normalizeEmail(input.email);
    const validEmail = isValidEmail(email) ? email : '';
    const phoneDigits = digitsOnly(input.telefone);
    const tail = phoneDigits.length >= 10 ? phoneTail9(phoneDigits) : '';
    const docDigits = digitsOnly(input.documento);
    const validDoc = docDigits.length === 11 || docDigits.length === 14 ? docDigits : '';

    if (!validEmail && !tail && !validDoc) {
      return { ok: true, status: 'not_found', matchedBy: [] };
    }

    const db = this.getDb();

    const portalByEmail = validEmail
      ? (db
          .prepare('SELECT idUsuarioCliente, clientes_id, email, status FROM usuarios_clientes WHERE email = ?')
          .get(validEmail) as
          | { idUsuarioCliente: number; clientes_id: number; email: string; status: string }
          | undefined)
      : undefined;

    const cliByEmail = validEmail
      ? (db
          .prepare(
            `SELECT c.*
             FROM clientes c
             WHERE LOWER(TRIM(c.email)) = ?
             ORDER BY
               (SELECT COUNT(*) FROM os o WHERE o.clientes_id = c.idClientes) DESC,
               (SELECT COUNT(*) FROM carros v WHERE v.idClientes = c.idClientes) DESC,
               CASE WHEN TRIM(COALESCE(c.documento, '')) NOT IN ('', '0') THEN 1 ELSE 0 END DESC,
               c.idClientes ASC
             LIMIT 1`
          )
          .get(validEmail) as Record<string, unknown> | undefined)
      : undefined;

    let cliByPhone: Record<string, unknown> | undefined;
    if (tail && tail.length >= 8) {
      const candidates = db
        .prepare("SELECT * FROM clientes WHERE TRIM(COALESCE(telefone,'')) <> '' OR TRIM(COALESCE(celular,'')) <> ''")
        .all() as Array<Record<string, unknown>>;
      for (const c of candidates) {
        const t1 = phoneTail9(c.telefone);
        const t2 = phoneTail9(c.celular);
        if ((t1 && t1 === tail) || (t2 && t2 === tail)) {
          cliByPhone = c;
          break;
        }
      }
    }

    let cliByDoc: Record<string, unknown> | undefined;
    if (validDoc) {
      const docs = db
        .prepare("SELECT * FROM clientes WHERE TRIM(COALESCE(documento,'')) <> ''")
        .all() as Array<Record<string, unknown>>;
      for (const d of docs) {
        if (digitsOnly(d.documento) === validDoc) {
          cliByDoc = d;
          break;
        }
      }
    }

    let targetCli: Record<string, unknown> | undefined;
    let portalRow = portalByEmail;

    if (portalByEmail) {
      targetCli = db
        .prepare('SELECT * FROM clientes WHERE idClientes = ?')
        .get(portalByEmail.clientes_id) as Record<string, unknown> | undefined;
    } else {
      targetCli = cliByDoc || cliByEmail || cliByPhone;
      if (targetCli) {
        portalRow = db
          .prepare('SELECT idUsuarioCliente, clientes_id, email, status FROM usuarios_clientes WHERE clientes_id = ?')
          .get(Number(targetCli.idClientes)) as
          | { idUsuarioCliente: number; clientes_id: number; email: string; status: string }
          | undefined;
      }
    }

    if (!targetCli && !portalRow) {
      return { ok: true, status: 'not_found', matchedBy: [] };
    }

    const matchedBy: Array<'email' | 'telefone' | 'cpf'> = [];
    if (validEmail) {
      const portalEmail = portalRow ? normalizeEmail(portalRow.email) : '';
      const cliEmail = targetCli ? normalizeEmail(targetCli.email) : '';
      if ((portalEmail && portalEmail === validEmail) || (cliEmail && cliEmail === validEmail)) {
        matchedBy.push('email');
      }
    }
    if (tail && targetCli) {
      const t1 = phoneTail9(targetCli.telefone);
      const t2 = phoneTail9(targetCli.celular);
      if ((t1 && t1 === tail) || (t2 && t2 === tail)) {
        matchedBy.push('telefone');
      }
    }
    if (validDoc && targetCli) {
      if (digitsOnly(targetCli.documento) === validDoc) {
        matchedBy.push('cpf');
      }
    }

    const clientesId = targetCli ? Number(targetCli.idClientes) : Number(portalRow?.clientes_id ?? 0);
    const fullName = cleanStr(targetCli?.nomeCliente, 255);
    const firstNameHint = fullName ? fullName.split(/\s+/)[0] : 'Cliente';
    const numeroCadastro = Number(targetCli?.numero_cadastro ?? clientesId);

    const carrosRows = clientesId
      ? (db
          .prepare('SELECT montadora, carro, anoFabricacao, anoModelo, cor, placa, tipo FROM carros WHERE idClientes = ? ORDER BY idCarros DESC')
          .all(clientesId) as Array<Record<string, unknown>>)
      : [];

    const legacyModel = cleanStr(targetCli?.veiculo, 255);
    const legacyPlate = cleanStr(targetCli?.placa, 10).toUpperCase().replace(/\s+/g, '');
    const existingVehiclesCount =
      carrosRows.length > 0 ? carrosRows.length : legacyModel && legacyPlate.length >= 7 ? 1 : 0;

    const cliCepDigits = digitsOnly(targetCli?.cep);
    const cliRua = cleanStr(targetCli?.rua, 70);
    const cliCidade = cleanStr(targetCli?.cidade, 45);
    const cliEstado = cleanStr(targetCli?.estado, 2).toUpperCase();
    const existingHasAddress = Boolean(
      cliCepDigits.length === 8 && cliRua && cliCidade && cliEstado.length === 2
    );

    if (portalRow) {
      return {
        ok: true,
        status: 'has_portal',
        firstNameHint,
        numeroCadastro,
        maskedEmailHint: maskEmailForHint(String(portalRow.email || targetCli?.email || '')),
        isBlocked: String(portalRow.status) === 'bloqueado',
        matchedBy,
        existingHasAddress,
        existingVehiclesCount,
      };
    }

    const verifiedMatch = matchedBy.length >= 2;
    const prefillAddress =
      verifiedMatch && existingHasAddress && targetCli
        ? {
            cep: `${cliCepDigits.slice(0, 5)}-${cliCepDigits.slice(5)}`,
            rua: cliRua,
            numero: cleanStr(targetCli.numero, 15),
            complemento: cleanStr(targetCli.complemento, 100),
            bairro: cleanStr(targetCli.bairro, 45),
            cidade: cliCidade,
            estado: cliEstado,
          }
        : undefined;

    const prefillVehicles =
      verifiedMatch && existingVehiclesCount > 0
        ? carrosRows.length > 0
          ? carrosRows.map((r) => ({
              montadora: cleanStr(r.montadora, 255),
              carro: cleanStr(r.carro, 255),
              anoFabricacao: cleanStr(r.anoFabricacao, 4),
              anoModelo: cleanStr(r.anoModelo, 4),
              cor: cleanStr(r.cor, 50),
              placa: cleanStr(r.placa, 10).toUpperCase(),
              tipo: cleanStr(r.tipo, 20) || 'Carro',
            }))
          : [
              {
                montadora: '',
                carro: legacyModel,
                anoFabricacao: '',
                anoModelo: '',
                cor: '',
                placa: legacyPlate,
                tipo: 'Carro',
              },
            ]
        : undefined;

    return {
      ok: true,
      status: 'adm_only',
      firstNameHint,
      numeroCadastro,
      matchedBy,
      existingHasAddress,
      existingVehiclesCount,
      verifiedMatch,
      ...(prefillAddress ? { prefillAddress } : {}),
      ...(prefillVehicles ? { prefillVehicles } : {}),
    };
  }

  /* ========================= SELF-SERVICE REGISTRATION (4 STEPS) ========================= */
  public registerCustomer(
    input: Record<string, unknown>,
    clientIp = '',
    userAgent = ''
  ): {
    ok: true;
    token: string;
    expiresAt: number;
    linkedExisting: boolean;
    user: ClientPortalUser;
  } {
    const settings = this.getPortalSettings();
    if (!settings.allowSelfRegistration) {
      throw new Error('O auto-cadastro pelo portal está temporariamente desativado. Entre em contato com o estúdio.');
    }

    const db = this.getDb();
    const nome = cleanStr(input.nome, 255);
    const telefoneRaw = cleanStr(input.telefone, 20);
    const phoneDigits = digitsOnly(telefoneRaw);
    const email = normalizeEmail(input.email);
    const documentoRaw = cleanStr(input.documento, 20);
    const docDigits = digitsOnly(documentoRaw);
    const senha = typeof input.senha === 'string' ? input.senha : '';
    const confirmarSenha = typeof input.confirmarSenha === 'string' ? input.confirmarSenha : '';

    if (nome.length < 3) throw new Error('Informe seu nome completo.');
    if (phoneDigits.length < 10) throw new Error('Informe um telefone/WhatsApp válido com DDD.');
    if (!isValidEmail(email)) throw new Error('Informe um endereço de e-mail válido.');
    if (docDigits && docDigits.length === 11 && !isValidCpf(docDigits)) {
      throw new Error('O CPF informado é inválido.');
    }
    if (senha.length < 6 || senha.length > 128) {
      throw new Error('A senha deve ter entre 6 e 128 caracteres.');
    }
    if (confirmarSenha && senha !== confirmarSenha) {
      throw new Error('As senhas digitadas não conferem.');
    }
    if (!input.aceiteTermos) {
      throw new Error('É necessário aceitar os termos de uso e política de privacidade.');
    }

    const cepDigits = digitsOnly(input.cep);
    const cepFormatted = cepDigits.length === 8 ? `${cepDigits.slice(0, 5)}-${cepDigits.slice(5)}` : '';
    const rua = cleanStr(input.rua, 70);
    const numero = cleanStr(input.numero, 15);
    const complemento = cleanStr(input.complemento, 100);
    const bairro = cleanStr(input.bairro, 45);
    const cidade = cleanStr(input.cidade, 45);
    const estado = cleanStr(input.estado, 2).toUpperCase();
    const useExistingAddress = Boolean(input.useExistingAddress);
    const useExistingVehicles = Boolean(input.useExistingVehicles);

    // Parse & validate any submitted vehicles on step 3
    const rawVehicles = Array.isArray(input.veiculos) ? input.veiculos : [];
    const vehicles: Array<{
      montadora: string;
      carro: string;
      anoFabricacao: string;
      anoModelo: string;
      cor: string;
      placa: string;
      tipo: string;
    }> = [];
    for (const v of rawVehicles) {
      if (!v || typeof v !== 'object') continue;
      const rec = v as Record<string, unknown>;
      const carro = cleanStr(rec.carro, 255);
      const placa = cleanStr(rec.placa, 10).toUpperCase().replace(/\s+/g, '');
      if (!carro && !placa) continue;
      if (!carro || !placa) {
        throw new Error('Preencha modelo e placa de cada veículo informado.');
      }
      if (placa.replace(/[^A-Z0-9]/g, '').length < 7) {
        throw new Error(`Informe uma placa válida para o veículo "${carro}".`);
      }
      const anoRaw = cleanStr(rec.ano, 10);
      const anoParts = anoRaw.split('/').map((s) => s.replace(/\D/g, '').slice(0, 4));
      const anoFabricacao = cleanStr(rec.anoFabricacao, 4) || anoParts[0] || '';
      const anoModelo = cleanStr(rec.anoModelo, 4) || anoParts[1] || anoParts[0] || '';
      vehicles.push({
        montadora: cleanStr(rec.montadora, 255),
        carro,
        anoFabricacao,
        anoModelo,
        cor: cleanStr(rec.cor, 50),
        placa,
        tipo: cleanStr(rec.tipo, 20) || 'Carro',
      });
    }

    // Check if email already registered in usuarios_clientes
    const existingPortalByEmail = db
      .prepare('SELECT idUsuarioCliente, email FROM usuarios_clientes WHERE email = ?')
      .get(email) as { idUsuarioCliente: number; email: string } | undefined;
    if (existingPortalByEmail) {
      throw new Error('Este e-mail já possui uma conta na Área do Cliente. Faça login ou recupere sua senha.');
    }

    const senhaHash = bcrypt.hashSync(senha, 10);
    const now = nowSql();
    const today = todayIso();

    db.exec('BEGIN IMMEDIATE;');
    try {
      let linkedExisting = false;
      let clientesId = this.findExistingClientId(db, {
        email,
        phone: telefoneRaw,
        documento: documentoRaw,
      });

      let finalCidade = cidade;
      let finalEstado = estado;

      if (clientesId) {
        // Verify existing client is not already linked to a different portal account
        const alreadyLinked = db
          .prepare('SELECT idUsuarioCliente, email FROM usuarios_clientes WHERE clientes_id = ?')
          .get(clientesId) as { idUsuarioCliente: number; email: string } | undefined;
        if (alreadyLinked) {
          throw new Error(
            `Seu cadastro de cliente já possui acesso vinculado (${maskEmailForHint(alreadyLinked.email)}). Utilize "Entrar" ou "Esqueci minha senha".`
          );
        }
        linkedExisting = true;

        const curCli = db
          .prepare('SELECT documento, telefone, celular, email, rua, numero, complemento, bairro, cidade, estado, cep, veiculo, placa FROM clientes WHERE idClientes = ?')
          .get(clientesId) as Record<string, string>;

        const curCepDigits = digitsOnly(curCli?.cep);
        const curHasValidAddress = Boolean(
          curCepDigits.length === 8 &&
            cleanStr(curCli?.rua, 70) &&
            cleanStr(curCli?.cidade, 45) &&
            cleanStr(curCli?.estado, 2).length === 2
        );

        const submittedHasAnyAddress = Boolean(cepDigits || rua || cidade || estado);
        let finalCep = cepFormatted;
        let finalRua = rua;
        let finalNumero = numero || curCli?.numero || '';
        let finalComplemento = complemento || curCli?.complemento || '';
        let finalBairro = bairro;

        if ((useExistingAddress || !submittedHasAnyAddress) && curHasValidAddress) {
          finalCep = `${curCepDigits.slice(0, 5)}-${curCepDigits.slice(5)}`;
          finalRua = cleanStr(curCli.rua, 70);
          finalNumero = cleanStr(curCli.numero, 15);
          finalComplemento = cleanStr(curCli.complemento, 100);
          finalBairro = cleanStr(curCli.bairro, 45);
          finalCidade = cleanStr(curCli.cidade, 45);
          finalEstado = cleanStr(curCli.estado, 2).toUpperCase();
        } else {
          if (cepDigits.length !== 8) {
            throw new Error('Informe um CEP válido com 8 dígitos.');
          }
          if (!finalRua || !finalCidade || finalEstado.length < 2) {
            throw new Error('Preencha o endereço completo (rua, cidade e UF).');
          }
        }

        const existingCarsCountRow = db
          .prepare('SELECT COUNT(*) AS cnt FROM carros WHERE idClientes = ?')
          .get(clientesId) as { cnt: number };
        let existingCarsCount = Number(existingCarsCountRow?.cnt ?? 0);

        if (existingCarsCount === 0 && cleanStr(curCli?.veiculo, 255) && cleanStr(curCli?.placa, 10).length >= 7) {
          const legacyPlate = cleanStr(curCli.placa, 10).toUpperCase().replace(/\s+/g, '');
          const normLegacyPlate = legacyPlate.replace(/[^A-Z0-9]/g, '');
          const dupLegacy = db
            .prepare("SELECT idCarros FROM carros WHERE UPPER(REPLACE(placa, '-', '')) = ?")
            .get(normLegacyPlate) as { idCarros: number } | undefined;
          if (!dupLegacy) {
            db.prepare(`
              INSERT INTO carros (
                idClientes, nome_cliente, carro, placa, montadora, anoFabricacao, anoModelo,
                cor, tipo, chassi, municipio, uf, status, dataCadastro, dataAlteracao, bancoCouro, foto
              ) VALUES (?, ?, ?, ?, '', '', '', '', 'Carro', '', ?, ?, '', ?, ?, 'Não', '')
            `).run(
              clientesId,
              nome,
              cleanStr(curCli.veiculo, 255),
              legacyPlate,
              finalCidade,
              finalEstado,
              now,
              now
            );
            existingCarsCount = 1;
          }
        }

        if (vehicles.length === 0 && existingCarsCount === 0) {
          throw new Error('Cadastre pelo menos um veículo com modelo e placa.');
        }

        db.prepare(`
          UPDATE clientes SET
            nomeCliente = ?,
            documento = CASE WHEN TRIM(COALESCE(documento, '')) = '' THEN ? ELSE documento END,
            celular = ?,
            telefone = CASE WHEN TRIM(COALESCE(telefone, '')) = '' THEN ? ELSE telefone END,
            email = ?,
            cep = ?,
            rua = ?,
            numero = ?,
            complemento = ?,
            bairro = ?,
            cidade = ?,
            estado = ?
          WHERE idClientes = ?
        `).run(
          nome,
          documentoRaw,
          telefoneRaw,
          telefoneRaw,
          email,
          finalCep,
          finalRua,
          finalNumero,
          finalComplemento,
          finalBairro,
          finalCidade,
          finalEstado,
          clientesId
        );
      } else {
        // Brand-new customer: require address and at least one vehicle
        if (cepDigits.length !== 8) {
          throw new Error('Informe um CEP válido com 8 dígitos.');
        }
        if (!rua || !cidade || estado.length < 2) {
          throw new Error('Preencha o endereço completo (rua, cidade e UF).');
        }
        if (vehicles.length === 0) {
          throw new Error('Cadastre pelo menos um veículo com modelo e placa.');
        }

        const seqRow = db
          .prepare('SELECT ultimo_numero FROM clientes_sequencia WHERE id = 1')
          .get() as { ultimo_numero: number } | undefined;
        const maxExisting = db
          .prepare('SELECT COALESCE(MAX(numero_cadastro), 0) AS mx FROM clientes')
          .get() as { mx: number };
        const nextNumero = Math.max(seqRow?.ultimo_numero ?? 0, maxExisting.mx) + 1;
        db.prepare('UPDATE clientes_sequencia SET ultimo_numero = ? WHERE id = 1').run(nextNumero);

        const firstV = vehicles[0];
        const insCli = db
          .prepare(`
            INSERT INTO clientes (
              numero_cadastro, nomeCliente, placa, veiculo, documento, telefone, celular,
              email, dataCadastro, rua, numero, complemento, bairro, cidade, estado, cep, fornecedor, observacoes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '0', '')
          `)
          .run(
            nextNumero,
            nome,
            firstV.placa,
            firstV.carro.slice(0, 30),
            documentoRaw,
            telefoneRaw,
            telefoneRaw,
            email,
            today,
            rua,
            numero,
            complemento,
            bairro,
            cidade,
            estado,
            cepFormatted
          );
        clientesId = Number(insCli.lastInsertRowid);
      }

      // Insert or preserve vehicles on `carros` (no duplicates by plate)
      for (const v of vehicles) {
        const normPlate = v.placa.replace(/[^A-Z0-9]/g, '');
        const existingCar = db
          .prepare("SELECT idCarros, idClientes FROM carros WHERE UPPER(REPLACE(placa, '-', '')) = ?")
          .get(normPlate) as { idCarros: number; idClientes: number } | undefined;

        if (existingCar) {
          if (Number(existingCar.idClientes) === clientesId) {
            // Update missing metadata on own existing car
            db.prepare(`
              UPDATE carros SET
                montadora = CASE WHEN TRIM(COALESCE(montadora, '')) = '' THEN ? ELSE montadora END,
                cor = CASE WHEN TRIM(COALESCE(cor, '')) = '' THEN ? ELSE cor END,
                anoFabricacao = CASE WHEN TRIM(COALESCE(anoFabricacao, '')) = '' THEN ? ELSE anoFabricacao END,
                anoModelo = CASE WHEN TRIM(COALESCE(anoModelo, '')) = '' THEN ? ELSE anoModelo END,
                dataAlteracao = ?
              WHERE idCarros = ?
            `).run(v.montadora, v.cor, v.anoFabricacao, v.anoModelo, now, existingCar.idCarros);
          } else {
            throw new Error(`A placa ${v.placa} já está vinculada a outro cadastro no estúdio. Entre em contato com a recepção.`);
          }
        } else {
          db.prepare(`
            INSERT INTO carros (
              idClientes, nome_cliente, carro, placa, montadora, anoFabricacao, anoModelo,
              cor, tipo, chassi, municipio, uf, status, dataCadastro, dataAlteracao, bancoCouro, foto
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, '', ?, ?, 'Não', '')
          `).run(
            clientesId,
            nome,
            v.carro,
            v.placa,
            v.montadora,
            v.anoFabricacao,
            v.anoModelo,
            v.cor,
            v.tipo,
            finalCidade,
            finalEstado,
            now,
            now
          );
        }
      }

      // Create portal access account
      const insUser = db
        .prepare(`
          INSERT INTO usuarios_clientes (
            clientes_id, email, senha_hash, status, termos_aceitos_em, ultimo_acesso, criado_em, atualizado_em
          ) VALUES (?, ?, ?, 'ativo', ?, ?, ?, ?)
        `)
        .run(clientesId, email, senhaHash, now, now, now, now);

      const idUsuarioCliente = Number(insUser.lastInsertRowid);
      this.logAccessEvent(
        db,
        idUsuarioCliente,
        'cadastro',
        clientIp,
        linkedExisting ? 'Auto-cadastro vinculado a cliente existente' : 'Novo cadastro via Portal do Cliente'
      );

      const session = this.createSession(db, idUsuarioCliente, Boolean(input.rememberMe), clientIp, userAgent);
      const user = this.loadClientPortalUserByPortalId(db, idUsuarioCliente);
      if (!user) throw new Error('Erro ao carregar perfil criado.');

      db.exec('COMMIT;');
      return {
        ok: true,
        token: session.token,
        expiresAt: session.expiresAt,
        linkedExisting,
        user,
      };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  /* ========================= LOGIN / LOGOUT / SESSION ========================= */
  public loginCustomer(
    rawEmail: unknown,
    rawPassword: unknown,
    rememberMe: boolean,
    clientIp = 'unknown',
    userAgent = ''
  ):
    | { ok: true; token: string; expiresAt: number; rememberMe: boolean; user: ClientPortalUser }
    | { ok: false; status: number; error: string } {
    const email = normalizeEmail(rawEmail);
    const password = typeof rawPassword === 'string' ? rawPassword : '';
    const rateKey = `${clientIp}:${email || 'anon'}`;

    const limit = this.checkRateLimit(rateKey);
    if (!limit.allowed) {
      return {
        ok: false,
        status: 429,
        error: `Muitas tentativas inválidas. Aguarde ${limit.retryMinutes} minuto(s) para tentar novamente.`,
      };
    }

    if (!email || !password) {
      return { ok: false, status: 400, error: 'Informe e-mail e senha.' };
    }

    const db = this.getDb();
    const row = db
      .prepare('SELECT idUsuarioCliente, senha_hash, status FROM usuarios_clientes WHERE email = ?')
      .get(email) as { idUsuarioCliente: number; senha_hash: string; status: string } | undefined;

    if (!row) {
      verifyPasswordHash(password, DUMMY_HASH);
      this.recordFailure(rateKey);
      return { ok: false, status: 401, error: 'E-mail ou senha inválidos.' };
    }

    const valid = verifyPasswordHash(password, row.senha_hash);
    if (!valid) {
      this.recordFailure(rateKey);
      return { ok: false, status: 401, error: 'E-mail ou senha inválidos.' };
    }

    if (row.status === 'bloqueado') {
      return {
        ok: false,
        status: 403,
        error: 'Sua conta está bloqueada no momento. Entre em contato com a administração da STAR STUDIO CAR.',
      };
    }

    this.failedAttempts.delete(rateKey);
    const now = nowSql();
    db.prepare('UPDATE usuarios_clientes SET ultimo_acesso = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(
      now,
      now,
      row.idUsuarioCliente
    );
    this.logAccessEvent(
      db,
      row.idUsuarioCliente,
      'login',
      clientIp,
      rememberMe ? 'Login com sessão persistente' : 'Login padrão'
    );

    const session = this.createSession(db, row.idUsuarioCliente, rememberMe, clientIp, userAgent);
    const user = this.loadClientPortalUserByPortalId(db, row.idUsuarioCliente);
    if (!user) {
      return { ok: false, status: 404, error: 'Cadastro do cliente não encontrado.' };
    }

    return {
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      rememberMe,
      user,
    };
  }

  public verifySessionToken(rawToken: string | null | undefined): ClientPortalUser | null {
    if (!rawToken || !/^[a-f0-9]{64}$/.test(rawToken.trim())) return null;
    const db = this.getDb();
    const now = Date.now();
    const row = db
      .prepare(`
        SELECT s.usuario_cliente_id, s.expires_at, uc.status
        FROM sessoes_clientes s
        INNER JOIN usuarios_clientes uc ON uc.idUsuarioCliente = s.usuario_cliente_id
        WHERE s.token_hash = ?
      `)
      .get(hashToken(rawToken.trim())) as
      | { usuario_cliente_id: number; expires_at: number; status: string }
      | undefined;

    if (!row) return null;
    if (row.expires_at <= now || row.status === 'bloqueado') {
      db.prepare('DELETE FROM sessoes_clientes WHERE token_hash = ?').run(hashToken(rawToken.trim()));
      return null;
    }

    return this.loadClientPortalUserByPortalId(db, Number(row.usuario_cliente_id));
  }

  public revokeSessionToken(rawToken: string | null | undefined): void {
    if (!rawToken || !/^[a-f0-9]{64}$/.test(rawToken.trim())) return;
    this.getDb().prepare('DELETE FROM sessoes_clientes WHERE token_hash = ?').run(hashToken(rawToken.trim()));
  }

  /* ========================= PASSWORD RECOVERY & CHANGE ========================= */
  public verifyIdentityAndResetPassword(
    input: { email?: unknown; telefone?: unknown; codigo?: unknown; novaSenha?: unknown },
    clientIp = 'unknown'
  ): { ok: true; message: string } | { ok: false; status: number; error: string } {
    const email = normalizeEmail(input.email);
    const rateKey = `rec:${clientIp}:${email || 'anon'}`;
    const limit = this.checkRateLimit(rateKey);
    if (!limit.allowed) {
      return {
        ok: false,
        status: 429,
        error: `Muitas tentativas de recuperação. Aguarde ${limit.retryMinutes} minuto(s).`,
      };
    }

    if (!isValidEmail(email)) {
      return { ok: false, status: 400, error: 'Informe um e-mail válido.' };
    }
    const novaSenha = typeof input.novaSenha === 'string' ? input.novaSenha : '';
    if (novaSenha.length < 6 || novaSenha.length > 128) {
      return { ok: false, status: 400, error: 'A nova senha deve ter entre 6 e 128 caracteres.' };
    }

    const db = this.getDb();
    const row = db
      .prepare(`
        SELECT uc.idUsuarioCliente, uc.status, c.telefone, c.celular
        FROM usuarios_clientes uc
        INNER JOIN clientes c ON c.idClientes = uc.clientes_id
        WHERE uc.email = ?
      `)
      .get(email) as
      | { idUsuarioCliente: number; status: string; telefone: string; celular: string }
      | undefined;

    if (!row) {
      this.recordFailure(rateKey);
      return {
        ok: false,
        status: 400,
        error: 'Não foi possível validar seus dados de recuperação. Verifique e-mail e telefone ou solicite suporte ao estúdio.',
      };
    }

    if (row.status === 'bloqueado') {
      return { ok: false, status: 403, error: 'Conta bloqueada. Fale com a administração do estúdio.' };
    }

    const codigo = cleanStr(input.codigo, 20).toUpperCase();
    if (!codigo) {
      this.recordFailure(rateKey);
      return {
        ok: false,
        status: 400,
        error: 'Informe o código de recuperação gerado pelo estúdio para redefinir sua senha.',
      };
    }

    const codeRow = db
      .prepare(`
        SELECT id, expires_at
        FROM recuperacao_senhas_clientes
        WHERE usuario_cliente_id = ? AND codigo_hash = ? AND usado = 0
        ORDER BY id DESC LIMIT 1
      `)
      .get(row.idUsuarioCliente, hashToken(codigo)) as { id: number; expires_at: number } | undefined;

    if (!codeRow || codeRow.expires_at <= Date.now()) {
      this.recordFailure(rateKey);
      return {
        ok: false,
        status: 400,
        error: 'Código de recuperação inválido ou expirado. Solicite um novo código ao estúdio.',
      };
    }

    db.prepare('UPDATE recuperacao_senhas_clientes SET usado = 1 WHERE id = ?').run(codeRow.id);

    this.failedAttempts.delete(rateKey);
    const nextHash = bcrypt.hashSync(novaSenha, 10);
    const now = nowSql();

    db.prepare('UPDATE usuarios_clientes SET senha_hash = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(
      nextHash,
      now,
      row.idUsuarioCliente
    );
    // Revoke previous sessions on password reset
    db.prepare('DELETE FROM sessoes_clientes WHERE usuario_cliente_id = ?').run(row.idUsuarioCliente);
    this.logAccessEvent(db, row.idUsuarioCliente, 'recuperacao_senha', clientIp, 'Senha redefinida pelo cliente');

    return { ok: true, message: 'Senha redefinida com sucesso! Você já pode entrar com sua nova senha.' };
  }

  public changeOwnPassword(
    idUsuarioCliente: number,
    currentToken: string | null,
    input: { senhaAtual?: unknown; novaSenha?: unknown; confirmarSenha?: unknown },
    clientIp = ''
  ): { ok: true } | { ok: false; status: number; error: string } {
    const senhaAtual = typeof input.senhaAtual === 'string' ? input.senhaAtual : '';
    const novaSenha = typeof input.novaSenha === 'string' ? input.novaSenha : '';
    const confirmar = typeof input.confirmarSenha === 'string' ? input.confirmarSenha : '';

    if (!senhaAtual) return { ok: false, status: 400, error: 'Informe sua senha atual.' };
    if (novaSenha.length < 6 || novaSenha.length > 128) {
      return { ok: false, status: 400, error: 'A nova senha deve ter entre 6 e 128 caracteres.' };
    }
    if (confirmar && novaSenha !== confirmar) {
      return { ok: false, status: 400, error: 'A confirmação da nova senha não confere.' };
    }

    const db = this.getDb();
    const row = db
      .prepare('SELECT senha_hash FROM usuarios_clientes WHERE idUsuarioCliente = ?')
      .get(idUsuarioCliente) as { senha_hash: string } | undefined;
    if (!row || !verifyPasswordHash(senhaAtual, row.senha_hash)) {
      return { ok: false, status: 401, error: 'A senha atual informada está incorreta.' };
    }

    const now = nowSql();
    db.prepare('UPDATE usuarios_clientes SET senha_hash = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(
      bcrypt.hashSync(novaSenha, 10),
      now,
      idUsuarioCliente
    );

    if (currentToken) {
      db.prepare('DELETE FROM sessoes_clientes WHERE usuario_cliente_id = ? AND token_hash <> ?').run(
        idUsuarioCliente,
        hashToken(currentToken)
      );
    }
    this.logAccessEvent(db, idUsuarioCliente, 'alteracao_senha', clientIp, 'Senha alterada pelo painel do cliente');
    return { ok: true };
  }

  /* ========================= CUSTOMER SELF-SERVICE ENDPOINTS ========================= */
  public getDashboardForClient(user: ClientPortalUser) {
    const db = this.getDb();
    const settings = this.getPortalSettings();

    const vehicles = this.listVehiclesForClient(user.clientes_id);
    const orders = this.listOrdersForClient(user.clientes_id);
    const orcamentos = this.listOrcamentosForClient(user);
    const agendamentos = this.listAgendamentosForClient(user.clientes_id);

    const openOrcamentos = orcamentos.filter((o) => o.portalStatus === 'Aguardando aprovação');
    const upcomingAg = agendamentos.filter(
      (a) => a.status === 'pendente' || a.status === 'confirmado'
    );

    // Build maintenance & return alerts from OS proximaDataManutencao
    const [ty, tm, td] = todayIso().split('-').map(Number);
    const todayUtc = Date.UTC(ty, tm - 1, td);
    const seenVehicles = new Set<string>();
    const manutencoesProximas: ClientMaintenanceAlert[] = [];

    for (const ord of orders) {
      if (ord.status.trim().toLowerCase() === 'cancelado') continue;
      const rawMaint = ord.proximaDataManutencao ? ord.proximaDataManutencao.slice(0, 10) : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawMaint)) continue;
      const [my, mm, md] = rawMaint.split('-').map(Number);
      if (!Number.isFinite(my) || my < 2000) continue;

      const vehicleKey = ord.idCarros
        ? `car-${ord.idCarros}`
        : normSearch(ord.placa || ord.veiculo || String(ord.idOs));
      if (seenVehicles.has(vehicleKey)) continue;
      seenVehicles.add(vehicleKey);

      const targetUtc = Date.UTC(my, mm - 1, md);
      const daysDiff = Math.round((targetUtc - todayUtc) / 86400000);
      const urgency: ClientMaintenanceAlert['urgency'] =
        daysDiff < 0 ? 'atrasada' : daysDiff <= 30 ? 'proxima' : 'agendada';

      manutencoesProximas.push({
        idOs: ord.idOs,
        numero_os: ord.numero_os,
        idCarros: ord.idCarros,
        veiculo: ord.veiculo,
        placa: ord.placa,
        dataAtendimento: ord.dataInicial,
        proximaDataManutencao: rawMaint,
        servicosResumo: ord.servicos.map((s) => s.nome).filter(Boolean).join(', ') || 'Serviço automotivo',
        daysDiff,
        urgency,
      });
    }

    manutencoesProximas.sort((a, b) => a.daysDiff - b.daysDiff);

    return {
      settings,
      summary: {
        totalVeiculos: vehicles.length,
        totalServicosRealizados: orders.filter((o) => o.status.toLowerCase() !== 'cancelado').length,
        orcamentosDisponiveis: openOrcamentos.length,
        proximosAgendamentos: upcomingAg.length,
      },
      manutencoesProximas: manutencoesProximas.slice(0, 6),
      proximosAgendamentosList: upcomingAg.slice(0, 5),
      ultimosServicosList: orders.slice(0, 5),
    };
  }

  public updateOwnProfile(
    user: ClientPortalUser,
    input: Record<string, unknown>
  ): ClientPortalUser {
    const db = this.getDb();
    const nome = cleanStr(input.nomeCliente, 255);
    const telefone = cleanStr(input.telefone, 20);
    const celular = cleanStr(input.celular || input.telefone, 20);
    const email = normalizeEmail(input.email);
    const cepDigits = digitsOnly(input.cep);
    const rua = cleanStr(input.rua, 70);
    const numero = cleanStr(input.numero, 15);
    const complemento = cleanStr(input.complemento, 100);
    const bairro = cleanStr(input.bairro, 45);
    const cidade = cleanStr(input.cidade, 45);
    const estado = cleanStr(input.estado, 2).toUpperCase();

    if (nome.length < 3) throw new Error('Informe seu nome completo.');
    if (digitsOnly(celular || telefone).length < 10) {
      throw new Error('Informe um telefone/WhatsApp válido com DDD.');
    }
    if (!isValidEmail(email)) throw new Error('Informe um e-mail válido.');
    if (cepDigits && cepDigits.length !== 8) {
      throw new Error('O CEP deve conter 8 dígitos.');
    }
    const cepFormatted = cepDigits ? `${cepDigits.slice(0, 5)}-${cepDigits.slice(5)}` : '';

    // Check email collision with other portal accounts
    const emailCollision = db
      .prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE email = ? AND idUsuarioCliente <> ?')
      .get(email, user.idUsuarioCliente) as { idUsuarioCliente: number } | undefined;
    if (emailCollision) {
      throw new Error('Este e-mail já está em uso por outra conta no portal.');
    }

    const now = nowSql();
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        UPDATE clientes SET
          nomeCliente = ?, telefone = ?, celular = ?, email = ?,
          cep = ?, rua = ?, numero = ?, complemento = ?, bairro = ?, cidade = ?, estado = ?
        WHERE idClientes = ?
      `).run(
        nome,
        telefone || celular,
        celular || telefone,
        email,
        cepFormatted,
        rua,
        numero,
        complemento,
        bairro,
        cidade,
        estado,
        user.clientes_id
      );

      db.prepare(`
        UPDATE usuarios_clientes SET email = ?, atualizado_em = ?
        WHERE idUsuarioCliente = ?
      `).run(email, now, user.idUsuarioCliente);

      // Keep nome_cliente updated on own vehicles
      db.prepare('UPDATE carros SET nome_cliente = ? WHERE idClientes = ?').run(nome, user.clientes_id);

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const updated = this.loadClientPortalUserByPortalId(db, user.idUsuarioCliente);
    if (!updated) throw new Error('Erro ao recarregar dados atualizados.');
    return updated;
  }

  public listVehiclesForClient(clientesId: number) {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT
          car.*,
          (SELECT COUNT(*) FROM os o WHERE o.idCarros = car.idCarros) AS osCount,
          (SELECT COUNT(*) FROM agendamentos a WHERE a.carro_id = car.idCarros) AS agCount
        FROM carros car
        WHERE car.idClientes = ?
        ORDER BY car.idCarros DESC
      `)
      .all(clientesId) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const rawStatus = String(r.status ?? '').trim().toLowerCase();
      const status: 'ativo' | 'inativo' =
        rawStatus === 'inativo' || rawStatus === 'vendido' ? 'inativo' : 'ativo';
      return {
        idCarros: Number(r.idCarros),
        idClientes: Number(r.idClientes),
        montadora: String(r.montadora ?? ''),
        carro: String(r.carro ?? ''),
        anoFabricacao: String(r.anoFabricacao ?? ''),
        anoModelo: String(r.anoModelo ?? ''),
        cor: String(r.cor ?? ''),
        placa: String(r.placa ?? ''),
        tipo: String(r.tipo || 'Carro'),
        bancoCouro: String(r.bancoCouro || 'Não'),
        status,
        osCount: Number(r.osCount ?? 0),
        agCount: Number(r.agCount ?? 0),
        dataCadastro: r.dataCadastro ? String(r.dataCadastro) : null,
      };
    });
  }

  public createVehicleForClient(user: ClientPortalUser, input: Record<string, unknown>) {
    const db = this.getDb();
    const carro = cleanStr(input.carro, 255);
    const placa = cleanStr(input.placa, 10).toUpperCase().replace(/\s+/g, '');
    if (!carro) throw new Error('Informe o modelo do veículo.');
    if (placa.replace(/[^A-Z0-9]/g, '').length < 7) {
      throw new Error('Informe uma placa válida.');
    }

    const dup = db
      .prepare("SELECT idCarros FROM carros WHERE UPPER(REPLACE(placa, '-', '')) = ?")
      .get(placa.replace(/[^A-Z0-9]/g, '')) as { idCarros: number } | undefined;
    if (dup) {
      throw new Error(`Já existe um veículo cadastrado com a placa ${placa}.`);
    }

    const rawStatus = String(input.status ?? '').trim().toLowerCase();
    const status: 'ativo' | 'inativo' =
      rawStatus === 'inativo' || rawStatus === 'vendido' ? 'inativo' : 'ativo';
    const now = nowSql();
    const res = db
      .prepare(`
        INSERT INTO carros (
          idClientes, nome_cliente, carro, placa, montadora, anoFabricacao, anoModelo,
          cor, tipo, chassi, municipio, uf, status, dataCadastro, dataAlteracao, bancoCouro, foto
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, '')
      `)
      .run(
        user.clientes_id,
        user.nomeCliente,
        carro,
        placa,
        cleanStr(input.montadora, 255),
        cleanStr(input.anoFabricacao, 4),
        cleanStr(input.anoModelo, 4),
        cleanStr(input.cor, 50),
        cleanStr(input.tipo, 20) || 'Carro',
        user.cidade,
        user.estado,
        status,
        now,
        now,
        cleanStr(input.bancoCouro, 3) === 'Sim' ? 'Sim' : 'Não'
      );
    return { idCarros: Number(res.lastInsertRowid) };
  }

  public updateVehicleForClient(
    user: ClientPortalUser,
    idCarros: number,
    input: Record<string, unknown>
  ) {
    const db = this.getDb();
    // Strict resource ownership check!
    const existing = db
      .prepare('SELECT idCarros, status FROM carros WHERE idCarros = ? AND idClientes = ?')
      .get(idCarros, user.clientes_id) as { idCarros: number; status: string } | undefined;
    if (!existing) throw new Error('Veículo não encontrado na sua conta.');

    const carro = cleanStr(input.carro, 255);
    const placa = cleanStr(input.placa, 10).toUpperCase().replace(/\s+/g, '');
    if (!carro) throw new Error('Informe o modelo do veículo.');
    if (placa.replace(/[^A-Z0-9]/g, '').length < 7) {
      throw new Error('Informe uma placa válida.');
    }

    const dup = db
      .prepare("SELECT idCarros FROM carros WHERE UPPER(REPLACE(placa, '-', '')) = ? AND idCarros <> ?")
      .get(placa.replace(/[^A-Z0-9]/g, ''), idCarros) as { idCarros: number } | undefined;
    if (dup) {
      throw new Error(`Já existe outro veículo com a placa ${placa}.`);
    }

    const rawIncoming =
      input.status !== undefined ? String(input.status).trim().toLowerCase() : String(existing.status ?? '').trim().toLowerCase();
    const status: 'ativo' | 'inativo' =
      rawIncoming === 'inativo' || rawIncoming === 'vendido' ? 'inativo' : 'ativo';

    db.prepare(`
      UPDATE carros SET
        carro = ?, placa = ?, montadora = ?, anoFabricacao = ?, anoModelo = ?,
        cor = ?, tipo = ?, bancoCouro = ?, status = ?, dataAlteracao = ?
      WHERE idCarros = ? AND idClientes = ?
    `).run(
      carro,
      placa,
      cleanStr(input.montadora, 255),
      cleanStr(input.anoFabricacao, 4),
      cleanStr(input.anoModelo, 4),
      cleanStr(input.cor, 50),
      cleanStr(input.tipo, 20) || 'Carro',
      cleanStr(input.bancoCouro, 3) === 'Sim' ? 'Sim' : 'Não',
      status,
      nowSql(),
      idCarros,
      user.clientes_id
    );
    return { ok: true };
  }

  public deleteVehicleForClient(user: ClientPortalUser, idCarros: number) {
    const db = this.getDb();
    const existing = db
      .prepare('SELECT idCarros FROM carros WHERE idCarros = ? AND idClientes = ?')
      .get(idCarros, user.clientes_id) as { idCarros: number } | undefined;
    if (!existing) return { ok: false, error: 'Veículo não encontrado na sua conta.' };

    const osLinked = db
      .prepare('SELECT COUNT(*) AS cnt FROM os WHERE idCarros = ?')
      .get(idCarros) as { cnt: number };
    if (osLinked.cnt > 0) {
      return {
        ok: false,
        error: `Este veículo possui ${osLinked.cnt} ordem(ns) de serviço no histórico e não pode ser excluído.`,
      };
    }

    const agLinked = db
      .prepare('SELECT COUNT(*) AS cnt FROM agendamentos WHERE carro_id = ?')
      .get(idCarros) as { cnt: number };
    if (agLinked.cnt > 0) {
      return {
        ok: false,
        error: `Este veículo possui ${agLinked.cnt} agendamento(s) vinculado(s).`,
      };
    }

    db.prepare('DELETE FROM carros WHERE idCarros = ? AND idClientes = ?').run(
      idCarros,
      user.clientes_id
    );
    return { ok: true };
  }

  private resolveSafePhotoPath(caminho: string): string | null {
    const cleanName = String(caminho ?? '').trim();
    if (!/^[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(cleanName)) {
      return null;
    }
    const target = path.resolve(this.photosDir, cleanName);
    if (!target.startsWith(this.photosDir + path.sep)) {
      return null;
    }
    return fs.existsSync(target) ? target : null;
  }

  private mapPhotoRow(f: Record<string, unknown>): ClientOsPhotoRecord {
    const caminho = String(f.caminho ?? '');
    const safePath = this.resolveSafePhotoPath(caminho);
    const tipoRaw = String(f.tipo ?? 'antes').toLowerCase();
    return {
      id: Number(f.id),
      idOs: Number(f.idOs),
      tipo: tipoRaw === 'depois' ? 'depois' : 'antes',
      legenda: String(f.categoria ?? ''),
      dataCadastro: f.data_cadastro ? String(f.data_cadastro) : null,
      hasFile: Boolean(safePath),
      legacyPath: !safePath && caminho ? caminho : undefined,
    };
  }

  public listOsPhotos(idOs: number): ClientOsPhotoRecord[] {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT id, idOs, tipo, categoria, caminho, data_cadastro
        FROM fotos_os
        WHERE idOs = ?
        ORDER BY CASE WHEN LOWER(tipo) = 'antes' THEN 0 ELSE 1 END, id ASC
      `)
      .all(idOs) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapPhotoRow(r));
  }

  public adminUploadOsPhoto(
    idOs: number,
    input: { tipo?: unknown; legenda?: unknown; dataUrl?: unknown }
  ): ClientOsPhotoRecord {
    const db = this.getDb();
    const osExists = db.prepare('SELECT idOs FROM os WHERE idOs = ?').get(idOs) as
      | { idOs: number }
      | undefined;
    if (!osExists) {
      throw new Error('Ordem de serviço não encontrada.');
    }

    const currentCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM fotos_os WHERE idOs = ?')
      .get(idOs) as { cnt: number };
    if (Number(currentCount.cnt) >= MAX_PHOTOS_PER_OS) {
      throw new Error(`Limite de ${MAX_PHOTOS_PER_OS} fotos por ordem de serviço atingido.`);
    }

    const tipo = input.tipo === 'depois' ? 'depois' : 'antes';
    const legenda = cleanStr(input.legenda, 80);
    const decoded = decodeAndValidateImageDataUrl(input.dataUrl);

    fs.mkdirSync(this.photosDir, { recursive: true });
    const safeFilename = `os-${idOs}-${crypto.randomUUID()}.${decoded.ext}`;
    const targetPath = path.resolve(this.photosDir, safeFilename);
    if (!targetPath.startsWith(this.photosDir + path.sep)) {
      throw new Error('Caminho de destino inválido.');
    }
    fs.writeFileSync(targetPath, decoded.buffer);

    const now = nowSql();
    const res = db
      .prepare(
        'INSERT INTO fotos_os (idOs, tipo, categoria, caminho, data_cadastro) VALUES (?, ?, ?, ?, ?)'
      )
      .run(idOs, tipo, legenda, safeFilename, now);

    return {
      id: Number(res.lastInsertRowid),
      idOs,
      tipo,
      legenda,
      dataCadastro: now,
      hasFile: true,
    };
  }

  public adminDeleteOsPhoto(photoId: number): { ok: true; idOs: number } {
    const db = this.getDb();
    const row = db
      .prepare('SELECT id, idOs, caminho FROM fotos_os WHERE id = ?')
      .get(photoId) as { id: number; idOs: number; caminho: string } | undefined;
    if (!row) {
      throw new Error('Foto não encontrada.');
    }
    db.prepare('DELETE FROM fotos_os WHERE id = ?').run(photoId);

    const safePath = this.resolveSafePhotoPath(row.caminho);
    if (safePath) {
      try {
        fs.unlinkSync(safePath);
      } catch {
        // Ignore filesystem unlink failures if already gone
      }
    }
    return { ok: true, idOs: Number(row.idOs) };
  }

  public getOsPhotoFileForAdmin(
    photoId: number
  ):
    | { ok: true; filePath: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }
    | { ok: false; status: number; error: string } {
    const row = this.getDb()
      .prepare('SELECT id, caminho FROM fotos_os WHERE id = ?')
      .get(photoId) as { id: number; caminho: string } | undefined;
    if (!row) return { ok: false, status: 404, error: 'Foto não encontrada.' };
    const safePath = this.resolveSafePhotoPath(row.caminho);
    if (!safePath) return { ok: false, status: 404, error: 'Arquivo de imagem não disponível.' };
    return { ok: true, filePath: safePath, mimeType: mimeFromFilename(row.caminho) };
  }

  public getOsPhotoFileForClient(
    photoId: number,
    clientesId: number
  ):
    | { ok: true; filePath: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }
    | { ok: false; status: number; error: string } {
    const row = this.getDb()
      .prepare(`
        SELECT f.id, f.caminho, o.clientes_id
        FROM fotos_os f
        INNER JOIN os o ON o.idOs = f.idOs
        WHERE f.id = ?
      `)
      .get(photoId) as { id: number; caminho: string; clientes_id: number } | undefined;
    if (!row) return { ok: false, status: 404, error: 'Foto não encontrada.' };
    if (Number(row.clientes_id) !== clientesId) {
      return { ok: false, status: 403, error: 'Acesso negado a esta foto.' };
    }
    const safePath = this.resolveSafePhotoPath(row.caminho);
    if (!safePath) return { ok: false, status: 404, error: 'Arquivo de imagem não disponível.' };
    return { ok: true, filePath: safePath, mimeType: mimeFromFilename(row.caminho) };
  }

  public listOrdersForClient(clientesId: number) {
    const db = this.getDb();
    const osRows = db
      .prepare(`
        SELECT
          o.idOs, o.numero_os, o.idCarros, o.dataInicial, o.dataFinal, o.garantia,
          o.status, o.faturado, o.valorTotal, o.desconto, o.valor_desconto,
          o.observacoes, o.laudoTecnico, o.proxima_data_manutencao,
          car.carro AS carModelo, car.montadora AS carMontadora, car.placa AS carPlaca, car.cor AS carCor
        FROM os o
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        WHERE o.clientes_id = ?
        ORDER BY COALESCE(o.dataInicial, '0000-00-00') DESC, o.numero_os DESC, o.idOs DESC
      `)
      .all(clientesId) as Array<Record<string, unknown>>;

    const srvStmt = db.prepare(`
      SELECT
        so.idServicos_os,
        COALESCE(NULLIF(TRIM(so.servico), ''), s.nome, 'Serviço') AS nome,
        so.quantidade,
        so.preco,
        so.subTotal
      FROM servicos_os so
      LEFT JOIN servicos s ON s.idServicos = so.servicos_id
      WHERE so.os_id = ?
      ORDER BY so.idServicos_os ASC
    `);

    const photoStmt = db.prepare(`
      SELECT id, idOs, tipo, categoria, caminho, data_cadastro
      FROM fotos_os
      WHERE idOs = ?
      ORDER BY CASE WHEN LOWER(tipo) = 'antes' THEN 0 ELSE 1 END, id ASC
    `);

    return osRows.map((o) => {
      const idOs = Number(o.idOs);
      const servicos = (srvStmt.all(idOs) as Array<Record<string, unknown>>).map((s) => ({
        idServicos_os: Number(s.idServicos_os),
        nome: String(s.nome ?? ''),
        quantidade: Number(s.quantidade ?? 1),
        preco: Number(s.preco ?? 0),
        subTotal: Number(s.subTotal ?? 0),
      }));
      const fotos = (photoStmt.all(idOs) as Array<Record<string, unknown>>).map((f) =>
        this.mapPhotoRow(f)
      );
      const veiculo = [o.carMontadora, o.carModelo].filter(Boolean).join(' ') || 'Veículo cadastrado';
      return {
        idOs,
        numero_os: Number(o.numero_os ?? idOs),
        idCarros: o.idCarros && Number(o.idCarros) > 0 ? Number(o.idCarros) : null,
        dataInicial: o.dataInicial ? String(o.dataInicial) : null,
        dataFinal: o.dataFinal ? String(o.dataFinal) : null,
        garantia: String(o.garantia ?? ''),
        status: String(o.status ?? 'Aberto'),
        faturado: Number(o.faturado ?? 0) === 1,
        valorTotal: Number(o.valorTotal ?? 0),
        desconto: Number(o.desconto ?? 0),
        observacoes: String(o.observacoes ?? ''),
        laudoTecnico: String(o.laudoTecnico ?? ''),
        proximaDataManutencao: o.proxima_data_manutencao ? String(o.proxima_data_manutencao) : null,
        veiculo,
        placa: String(o.carPlaca ?? ''),
        cor: String(o.carCor ?? ''),
        servicos,
        fotos,
        fotosCount: fotos.filter((f) => f.hasFile).length,
      };
    });
  }

  public listOrcamentosForClient(user: ClientPortalUser) {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT q.*, o.status AS osStatus
        FROM orcamentos q
        LEFT JOIN os o ON o.idOs = q.os_id
        WHERE q.clientes_id = ?
           OR ((q.clientes_id IS NULL OR q.clientes_id = 0) AND TRIM(COALESCE(q.cliente_email,'')) <> '' AND LOWER(TRIM(q.cliente_email)) = ?)
        ORDER BY q.numero_orcamento DESC, q.idOrcamento DESC
      `)
      .all(user.clientes_id, user.email) as Array<Record<string, unknown>>;

    const today = todayIso();
    return rows.map((r) => {
      let servicos: Array<{
        nome: string;
        category: string;
        quantidade: number;
        precoCartao: number;
        precoPix: number;
      }> = [];
      try {
        const parsed = JSON.parse(String(r.servicos_json || '[]'));
        if (Array.isArray(parsed)) servicos = parsed;
      } catch {
        servicos = [];
      }

      const rawStatus = String(r.status || 'pendente').toLowerCase();
      const dataValidade = r.data_validade ? String(r.data_validade).slice(0, 10) : null;
      const isExpired = rawStatus === 'pendente' && Boolean(dataValidade && dataValidade < today);

      const portalStatus =
        rawStatus === 'aprovado'
          ? 'Aprovado'
          : rawStatus === 'recusado'
            ? 'Recusado'
            : isExpired
              ? 'Expirado'
              : 'Aguardando aprovação';

      return {
        idOrcamento: Number(r.idOrcamento),
        numero_orcamento: Number(r.numero_orcamento ?? r.idOrcamento),
        data_emissao: String(r.data_emissao ?? ''),
        data_validade: dataValidade,
        veiculo_modelo: [r.veiculo_montadora, r.veiculo_modelo].filter(Boolean).join(' ') || 'Veículo',
        veiculo_placa: String(r.veiculo_placa ?? ''),
        servicos,
        forma_pgto_prevista: String(r.forma_pgto_prevista ?? 'pix'),
        desconto: Number(r.desconto ?? 0),
        tipo_desconto: String(r.tipo_desconto ?? 'real'),
        valor_cartao: Number(r.valor_cartao ?? 0),
        valor_pix: Number(r.valor_pix ?? 0),
        valor_total: Number(r.valor_total ?? 0),
        status: rawStatus,
        isExpired,
        portalStatus,
        numero_os: r.numero_os ? Number(r.numero_os) : null,
        observacoes: String(r.observacoes ?? ''),
        motivo_recusa: String(r.motivo_recusa ?? ''),
      };
    });
  }

  public respondOrcamentoForClient(
    user: ClientPortalUser,
    idOrcamento: number,
    acao: 'aprovar' | 'recusar',
    payload: { data_prevista?: unknown; hora_prevista?: unknown; motivo?: unknown }
  ) {
    const settings = this.getPortalSettings();
    if (!settings.allowCustomerQuoteApproval) {
      throw new Error('A aprovação de orçamentos pelo portal está desabilitada pela administração.');
    }

    const db = this.getDb();
    const row = db
      .prepare('SELECT idOrcamento, clientes_id, cliente_email, status, data_validade FROM orcamentos WHERE idOrcamento = ?')
      .get(idOrcamento) as
      | { idOrcamento: number; clientes_id: number | null; cliente_email: string; status: string; data_validade: string | null }
      | undefined;

    if (!row) throw new Error('Orçamento não encontrado.');
    const isUnlinked = !row.clientes_id || Number(row.clientes_id) <= 0;
    const owns =
      Number(row.clientes_id) === user.clientes_id ||
      (isUnlinked && Boolean(row.cliente_email) && row.cliente_email.trim().toLowerCase() === user.email);
    if (!owns) throw new Error('Orçamento não pertence ao seu cadastro.');

    if (row.status !== 'pendente') {
      throw new Error('Este orçamento já foi respondido anteriormente.');
    }
    if (row.data_validade && row.data_validade.slice(0, 10) < todayIso()) {
      throw new Error('Este orçamento está expirado. Solicite uma atualização ao estúdio.');
    }

    if (acao === 'aprovar') {
      const out = this.getModules().aprovarOrcamento(idOrcamento, {
        osStatus: 'Aberto',
        data_prevista: typeof payload.data_prevista === 'string' ? payload.data_prevista : undefined,
        hora_prevista: typeof payload.hora_prevista === 'string' ? payload.hora_prevista : undefined,
      });
      db.prepare('UPDATE orcamentos SET cliente_aprovou_em = ?, clientes_id = ? WHERE idOrcamento = ?').run(
        nowSql(),
        user.clientes_id,
        idOrcamento
      );
      return { ok: true, status: 'aprovado', numero_os: out.numero_os };
    }

    const motivo = cleanStr(payload.motivo, 300) || 'Recusado pelo cliente no portal';
    this.getModules().updateOrcamentoStatus(idOrcamento, 'recusado', motivo);
    return { ok: true, status: 'recusado' };
  }

  public listAgendamentosForClient(clientesId: number) {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT
          a.*,
          s.nome AS servicoNome,
          s.preco AS servicoPreco,
          car.carro AS veiculoModelo,
          car.montadora AS veiculoMontadora,
          car.placa AS veiculoPlaca
        FROM agendamentos a
        LEFT JOIN servicos s ON s.idServicos = a.servico_id
        LEFT JOIN carros car ON car.idCarros = a.carro_id
        WHERE a.cliente_id = ?
        ORDER BY COALESCE(a.data_hora_inicio, '') DESC, a.id DESC
      `)
      .all(clientesId) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const rawStatus = String(r.status || 'pendente').toLowerCase();
      const statusLabel =
        rawStatus === 'pendente'
          ? 'Aguardando confirmação'
          : rawStatus === 'confirmado'
            ? 'Confirmado'
            : rawStatus === 'concluido'
              ? 'Concluído'
              : 'Cancelado';
      const dtInicio = String(r.data_hora_inicio ?? '');
      return {
        id: Number(r.id),
        data: dtInicio.slice(0, 10),
        horario: dtInicio.slice(11, 16) || '09:00',
        data_hora_inicio: dtInicio,
        servico_id: Number(r.servico_id ?? 0),
        servicoNome: String(r.servicoNome || 'Serviço automotivo'),
        servicoPreco: Number(r.servicoPreco ?? 0),
        carro_id: r.carro_id ? Number(r.carro_id) : null,
        veiculo: [r.veiculoMontadora, r.veiculoModelo].filter(Boolean).join(' ') || 'Veículo',
        placa: String(r.veiculoPlaca ?? ''),
        status: rawStatus,
        statusLabel,
        observacoes: String(r.observacoes ?? ''),
      };
    });
  }

  public requestAgendamentoForClient(user: ClientPortalUser, input: Record<string, unknown>) {
    const settings = this.getPortalSettings();
    if (!settings.allowScheduleRequests) {
      throw new Error('As solicitações de agendamento pelo portal estão desabilitadas no momento.');
    }

    const db = this.getDb();
    const servicoId = Math.trunc(Number(input.servico_id || 0));
    const carroId = Math.trunc(Number(input.carro_id || 0));
    const data = cleanStr(input.data, 10);
    const horario = cleanStr(input.horario, 5) || '09:00';
    const obs = cleanMultiline(input.observacoes, 600);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      throw new Error('Selecione uma data válida para o agendamento.');
    }
    if (data < todayIso()) {
      throw new Error('A data do agendamento não pode ser anterior a hoje.');
    }
    if (!/^\d{2}:\d{2}$/.test(horario)) {
      throw new Error('Informe um horário válido (HH:MM).');
    }

    // Ownership check on vehicle
    const ownCar = db
      .prepare('SELECT idCarros, status FROM carros WHERE idCarros = ? AND idClientes = ?')
      .get(carroId, user.clientes_id) as { idCarros: number; status?: string } | undefined;
    if (!ownCar) throw new Error('Selecione um veículo pertencente à sua conta.');
    const carStatus = String(ownCar.status ?? '').trim().toLowerCase();
    if (carStatus === 'inativo' || carStatus === 'vendido') {
      throw new Error('Este veículo está marcado como inativo. Reative-o em Meus Veículos para agendar.');
    }

    const srv = db
      .prepare('SELECT idServicos, nome FROM servicos WHERE idServicos = ?')
      .get(servicoId) as { idServicos: number; nome: string } | undefined;
    if (!srv) throw new Error('Selecione um serviço válido do catálogo.');

    const inicio = `${data} ${horario}:00`;
    const [hh, mm] = horario.split(':').map(Number);
    const endH = String(Math.min(23, hh + 1)).padStart(2, '0');
    const fim = `${data} ${endH}:${String(mm).padStart(2, '0')}:00`;
    const now = nowSql();

    const res = db
      .prepare(`
        INSERT INTO agendamentos (
          cliente_id, servico_id, carro_id, data_hora_inicio, data_hora_fim,
          status, observacoes, criado_em, atualizado_em
        ) VALUES (?, ?, ?, ?, ?, 'pendente', ?, ?, ?)
      `)
      .run(
        user.clientes_id,
        srv.idServicos,
        ownCar.idCarros,
        inicio,
        fim,
        obs ? `[Solicitado via Portal] ${obs}` : '[Solicitado via Portal do Cliente]',
        now,
        now
      );

    return { ok: true, id: Number(res.lastInsertRowid) };
  }

  public cancelAgendamentoForClient(user: ClientPortalUser, idAgendamento: number) {
    const db = this.getDb();
    const row = db
      .prepare('SELECT id, status FROM agendamentos WHERE id = ? AND cliente_id = ?')
      .get(idAgendamento, user.clientes_id) as { id: number; status: string } | undefined;
    if (!row) return { ok: false, error: 'Agendamento não encontrado na sua conta.' };
    if (String(row.status).toLowerCase() !== 'pendente') {
      return {
        ok: false,
        error: 'Apenas solicitações pendentes podem ser canceladas diretamente pelo portal. Para horários confirmados, fale com a recepção.',
      };
    }
    db.prepare("UPDATE agendamentos SET status = 'cancelado', atualizado_em = ? WHERE id = ?").run(
      nowSql(),
      idAgendamento
    );
    return { ok: true };
  }

  public listCatalogServices() {
    return this.getDb()
      .prepare('SELECT idServicos, nome, descricao, preco, intervalos_meses FROM servicos ORDER BY nome COLLATE NOCASE ASC')
      .all() as Array<{
      idServicos: number;
      nome: string;
      descricao: string;
      preco: number;
      intervalos_meses: string;
    }>;
  }

  /* ========================= ADMIN PORTAL CONTROL ========================= */
  public adminListClientsWithPortal(search = '', portalFilter = 'todos') {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT
          c.idClientes, c.numero_cadastro, c.nomeCliente, c.documento, c.telefone, c.celular,
          c.email, c.dataCadastro, c.cidade, c.estado,
          uc.idUsuarioCliente, uc.email AS portalEmail, uc.status AS portalStatus,
          uc.ultimo_acesso, uc.criado_em AS portalCriadoEm,
          (SELECT COUNT(*) FROM carros car WHERE car.idClientes = c.idClientes) AS vehiclesCount,
          (SELECT COUNT(*) FROM os o WHERE o.clientes_id = c.idClientes) AS osCount,
          (SELECT COUNT(*) FROM orcamentos q WHERE q.clientes_id = c.idClientes) AS orcamentosCount,
          (SELECT COUNT(*) FROM agendamentos a WHERE a.cliente_id = c.idClientes) AS agendamentosCount
        FROM clientes c
        LEFT JOIN usuarios_clientes uc ON uc.clientes_id = c.idClientes
        ORDER BY c.numero_cadastro DESC, c.idClientes DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const platesRows = db
      .prepare('SELECT idClientes, placa, carro FROM carros')
      .all() as Array<{ idClientes: number; placa: string; carro: string }>;
    const platesByCli = new Map<number, string[]>();
    for (const pr of platesRows) {
      const list = platesByCli.get(Number(pr.idClientes)) ?? [];
      if (pr.placa) list.push(pr.placa);
      if (pr.carro) list.push(pr.carro);
      platesByCli.set(Number(pr.idClientes), list);
    }

    const q = normSearch(search);
    const qAlnum = search.replace(/[^A-Za-z0-9]/g, '').toLowerCase();

    const mapped = rows.map((r) => {
      const idClientes = Number(r.idClientes);
      const hasPortal = r.idUsuarioCliente !== null && r.idUsuarioCliente !== undefined;
      return {
        idClientes,
        numero_cadastro: Number(r.numero_cadastro ?? idClientes),
        nomeCliente: String(r.nomeCliente ?? ''),
        documento: String(r.documento ?? ''),
        telefone: String(r.celular || r.telefone || ''),
        email: String(r.portalEmail || r.email || ''),
        dataCadastro: r.dataCadastro ? String(r.dataCadastro) : null,
        cidadeUf: [r.cidade, r.estado].filter(Boolean).join('/'),
        hasPortal,
        idUsuarioCliente: hasPortal ? Number(r.idUsuarioCliente) : null,
        portalStatus: hasPortal
          ? (String(r.portalStatus) === 'bloqueado' ? 'bloqueado' : 'ativo')
          : 'sem_acesso',
        ultimoAcesso: r.ultimo_acesso ? String(r.ultimo_acesso) : null,
        portalCriadoEm: r.portalCriadoEm ? String(r.portalCriadoEm) : null,
        vehiclesCount: Number(r.vehiclesCount ?? 0),
        osCount: Number(r.osCount ?? 0),
        orcamentosCount: Number(r.orcamentosCount ?? 0),
        agendamentosCount: Number(r.agendamentosCount ?? 0),
        placasResumo: (platesByCli.get(idClientes) ?? []).filter(Boolean),
      };
    });

    const filtered = mapped.filter((c) => {
      if (portalFilter === 'ativos' && c.portalStatus !== 'ativo') return false;
      if (portalFilter === 'bloqueados' && c.portalStatus !== 'bloqueado') return false;
      if (portalFilter === 'sem_acesso' && c.portalStatus !== 'sem_acesso') return false;
      if (!q) return true;
      const hay = normSearch(
        `${c.numero_cadastro} ${c.nomeCliente} ${c.telefone} ${c.email} ${c.documento} ${c.placasResumo.join(' ')}`
      );
      const platesAlnum = c.placasResumo.join('').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      return hay.includes(q) || (qAlnum.length >= 2 && platesAlnum.includes(qAlnum));
    });

    return {
      clients: filtered,
      summary: {
        totalClientes: mapped.length,
        portalAtivos: mapped.filter((c) => c.portalStatus === 'ativo').length,
        portalBloqueados: mapped.filter((c) => c.portalStatus === 'bloqueado').length,
        semAcesso: mapped.filter((c) => c.portalStatus === 'sem_acesso').length,
      },
    };
  }

  public adminGetFullClientDossier(idClientes: number) {
    const db = this.getDb();
    const client = db
      .prepare('SELECT * FROM clientes WHERE idClientes = ?')
      .get(idClientes) as Record<string, unknown> | undefined;
    if (!client) return null;

    const portal = db
      .prepare('SELECT * FROM usuarios_clientes WHERE clientes_id = ?')
      .get(idClientes) as Record<string, unknown> | undefined;

    const accessLogs = portal
      ? (db
          .prepare(
            'SELECT id, evento, ip_address, detalhes, criado_em FROM historico_acessos_clientes WHERE usuario_cliente_id = ? ORDER BY id DESC LIMIT 20'
          )
          .all(Number(portal.idUsuarioCliente)) as Array<Record<string, unknown>>)
      : [];

    const vehicles = this.listVehiclesForClient(idClientes);
    const orders = this.listOrdersForClient(idClientes);
    const agendamentos = this.listAgendamentosForClient(idClientes);

    const portalEmail = portal ? String(portal.email) : normalizeEmail(client.email);
    const orcamentos = db
      .prepare(`
        SELECT idOrcamento, numero_orcamento, data_emissao, data_validade, veiculo_modelo, veiculo_placa,
               valor_pix, valor_cartao, valor_total, status, numero_os
        FROM orcamentos
        WHERE clientes_id = ?
           OR ((clientes_id IS NULL OR clientes_id = 0) AND TRIM(COALESCE(cliente_email,'')) <> '' AND LOWER(TRIM(cliente_email)) = ?)
        ORDER BY numero_orcamento DESC
      `)
      .all(idClientes, portalEmail || '__none__') as Array<Record<string, unknown>>;

    return {
      cliente: {
        idClientes: Number(client.idClientes),
        numero_cadastro: Number(client.numero_cadastro ?? client.idClientes),
        nomeCliente: String(client.nomeCliente ?? ''),
        documento: String(client.documento ?? ''),
        telefone: String(client.telefone ?? ''),
        celular: String(client.celular ?? ''),
        email: String(client.email ?? ''),
        cep: String(client.cep ?? ''),
        rua: String(client.rua ?? ''),
        numero: String(client.numero ?? ''),
        complemento: String(client.complemento ?? ''),
        bairro: String(client.bairro ?? ''),
        cidade: String(client.cidade ?? ''),
        estado: String(client.estado ?? ''),
        dataCadastro: client.dataCadastro ? String(client.dataCadastro) : null,
        observacoes: String(client.observacoes ?? ''),
      },
      portal: portal
        ? {
            idUsuarioCliente: Number(portal.idUsuarioCliente),
            email: String(portal.email),
            status: String(portal.status) === 'bloqueado' ? 'bloqueado' : 'ativo',
            ultimoAcesso: portal.ultimo_acesso ? String(portal.ultimo_acesso) : null,
            criadoEm: portal.criado_em ? String(portal.criado_em) : null,
            termosAceitosEm: portal.termos_aceitos_em ? String(portal.termos_aceitos_em) : null,
          }
        : null,
      accessLogs,
      vehicles,
      orders,
      orcamentos,
      agendamentos,
    };
  }

  public adminUpdateClientProfile(idClientes: number, input: Record<string, unknown>) {
    const db = this.getDb();
    const existing = db
      .prepare('SELECT idClientes FROM clientes WHERE idClientes = ?')
      .get(idClientes) as { idClientes: number } | undefined;
    if (!existing) throw new Error('Cliente não encontrado.');

    const nome = cleanStr(input.nomeCliente, 255);
    if (nome.length < 2) throw new Error('Informe o nome completo do cliente.');
    const telefone = cleanStr(input.telefone, 20);
    const celular = cleanStr(input.celular || input.telefone, 20);
    const email = normalizeEmail(input.email);
    const cepDigits = digitsOnly(input.cep);
    const cep = cepDigits.length === 8 ? `${cepDigits.slice(0, 5)}-${cepDigits.slice(5)}` : cleanStr(input.cep, 20);

    if (email && !isValidEmail(email)) {
      throw new Error('E-mail inválido.');
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        UPDATE clientes SET
          nomeCliente = ?, documento = ?, telefone = ?, celular = ?, email = ?,
          cep = ?, rua = ?, numero = ?, complemento = ?, bairro = ?, cidade = ?, estado = ?, observacoes = ?
        WHERE idClientes = ?
      `).run(
        nome,
        cleanStr(input.documento, 20),
        telefone,
        celular,
        email,
        cep,
        cleanStr(input.rua, 70),
        cleanStr(input.numero, 15),
        cleanStr(input.complemento, 100),
        cleanStr(input.bairro, 45),
        cleanStr(input.cidade, 45),
        cleanStr(input.estado, 2).toUpperCase(),
        cleanMultiline(input.observacoes, 600),
        idClientes
      );

      if (email) {
        const portal = db
          .prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE clientes_id = ?')
          .get(idClientes) as { idUsuarioCliente: number } | undefined;
        if (portal) {
          const dupEmail = db
            .prepare('SELECT 1 FROM usuarios_clientes WHERE email = ? AND idUsuarioCliente <> ?')
            .get(email, portal.idUsuarioCliente);
          if (dupEmail) throw new Error('E-mail já utilizado por outra conta do portal.');
          db.prepare('UPDATE usuarios_clientes SET email = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(
            email,
            nowSql(),
            portal.idUsuarioCliente
          );
        }
      }
      db.prepare('UPDATE carros SET nome_cliente = ? WHERE idClientes = ?').run(nome, idClientes);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
    return { ok: true };
  }

  public adminProvisionPortalAccess(
    idClientes: number,
    input: { email?: unknown; senhaInicial?: unknown }
  ) {
    const db = this.getDb();
    const cli = db
      .prepare('SELECT idClientes, email FROM clientes WHERE idClientes = ?')
      .get(idClientes) as { idClientes: number; email: string } | undefined;
    if (!cli) throw new Error('Cliente não encontrado.');

    const email = normalizeEmail(input.email || cli.email);
    if (!isValidEmail(email)) throw new Error('Informe um e-mail válido para criar o acesso ao portal.');

    const senha = typeof input.senhaInicial === 'string' ? input.senhaInicial : '';
    if (senha.length < 6 || senha.length > 128) {
      throw new Error('A senha inicial deve ter entre 6 e 128 caracteres.');
    }

    const existsForClient = db
      .prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE clientes_id = ?')
      .get(idClientes);
    if (existsForClient) throw new Error('Este cliente já possui conta no portal.');

    const dupEmail = db
      .prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE email = ?')
      .get(email);
    if (dupEmail) throw new Error('Este e-mail já está em uso no portal.');

    const now = nowSql();
    const res = db
      .prepare(`
        INSERT INTO usuarios_clientes (clientes_id, email, senha_hash, status, termos_aceitos_em, ultimo_acesso, criado_em, atualizado_em)
        VALUES (?, ?, ?, 'ativo', NULL, NULL, ?, ?)
      `)
      .run(idClientes, email, bcrypt.hashSync(senha, 10), now, now);

    const idUsuarioCliente = Number(res.lastInsertRowid);
    if (!cli.email) {
      db.prepare('UPDATE clientes SET email = ? WHERE idClientes = ?').run(email, idClientes);
    }
    this.logAccessEvent(db, idUsuarioCliente, 'cadastro', 'ADM', 'Acesso ao portal criado pela administração');
    return { ok: true, idUsuarioCliente };
  }

  public adminTogglePortalStatus(idUsuarioCliente: number, nextStatus: 'ativo' | 'bloqueado') {
    const db = this.getDb();
    const row = db
      .prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE idUsuarioCliente = ?')
      .get(idUsuarioCliente);
    if (!row) throw new Error('Conta de cliente não encontrada.');

    const now = nowSql();
    db.prepare('UPDATE usuarios_clientes SET status = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(
      nextStatus,
      now,
      idUsuarioCliente
    );
    if (nextStatus === 'bloqueado') {
      db.prepare('DELETE FROM sessoes_clientes WHERE usuario_cliente_id = ?').run(idUsuarioCliente);
    }
    this.logAccessEvent(
      db,
      idUsuarioCliente,
      nextStatus === 'bloqueado' ? 'bloqueado_adm' : 'desbloqueado_adm',
      'ADM',
      nextStatus === 'bloqueado' ? 'Conta bloqueada pela administração' : 'Conta ativada pela administração'
    );
    return { ok: true, status: nextStatus };
  }

  public adminGenerateRecoveryCode(idUsuarioCliente: number): {
    ok: true;
    codigo: string;
    expiresAt: number;
  } {
    const db = this.getDb();
    const row = db
      .prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE idUsuarioCliente = ?')
      .get(idUsuarioCliente);
    if (!row) throw new Error('Conta de cliente não encontrada.');

    const rawCode = `SC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const expiresAt = Date.now() + RESET_CODE_TTL_MS;

    db.prepare('UPDATE recuperacao_senhas_clientes SET usado = 1 WHERE usuario_cliente_id = ? AND usado = 0').run(
      idUsuarioCliente
    );
    db.prepare(`
      INSERT INTO recuperacao_senhas_clientes (usuario_cliente_id, codigo_hash, usado, expires_at, criado_em)
      VALUES (?, ?, 0, ?, ?)
    `).run(idUsuarioCliente, hashToken(rawCode), expiresAt, nowSql());

    this.logAccessEvent(
      db,
      idUsuarioCliente,
      'redefinicao_adm',
      'ADM',
      'Código seguro de redefinição gerado pela administração'
    );

    return { ok: true, codigo: rawCode, expiresAt };
  }

  public adminListClientServicesFeed(search = '') {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT
          so.idServicos_os,
          COALESCE(NULLIF(TRIM(so.servico), ''), s.nome, 'Serviço') AS servicoNome,
          so.quantidade,
          so.preco,
          so.subTotal,
          o.idOs,
          o.numero_os,
          o.dataInicial,
          o.status,
          o.faturado,
          c.idClientes,
          c.numero_cadastro,
          c.nomeCliente,
          car.carro AS veiculo,
          car.placa AS placa,
          (SELECT COUNT(*) FROM fotos_os f WHERE f.idOs = o.idOs) AS fotosCount
        FROM servicos_os so
        INNER JOIN os o ON o.idOs = so.os_id
        INNER JOIN clientes c ON c.idClientes = o.clientes_id
        LEFT JOIN servicos s ON s.idServicos = so.servicos_id
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        ORDER BY COALESCE(o.dataInicial, '0000-00-00') DESC, o.numero_os DESC, so.idServicos_os DESC
        LIMIT 300
      `)
      .all() as Array<Record<string, unknown>>;

    const q = normSearch(search);
    return rows
      .map((r) => ({
        idServicos_os: Number(r.idServicos_os),
        servicoNome: String(r.servicoNome ?? ''),
        quantidade: Number(r.quantidade ?? 1),
        preco: Number(r.preco ?? 0),
        subTotal: Number(r.subTotal ?? 0),
        idOs: Number(r.idOs),
        numero_os: Number(r.numero_os ?? r.idOs),
        dataInicial: r.dataInicial ? String(r.dataInicial) : null,
        status: String(r.status ?? ''),
        faturado: Number(r.faturado ?? 0) === 1,
        idClientes: Number(r.idClientes),
        numero_cadastro: Number(r.numero_cadastro ?? 0),
        nomeCliente: String(r.nomeCliente ?? ''),
        veiculo: String(r.veiculo ?? ''),
        placa: String(r.placa ?? ''),
        fotosCount: Number(r.fotosCount ?? 0),
      }))
      .filter((it) => {
        if (!q) return true;
        return normSearch(
          `${it.servicoNome} ${it.nomeCliente} ${it.numero_os} ${it.placa} ${it.veiculo}`
        ).includes(q);
      });
  }

  public adminListPortalAccounts() {
    const db = this.getDb();
    const accounts = db
      .prepare(`
        SELECT
          uc.idUsuarioCliente, uc.clientes_id, uc.email, uc.status, uc.ultimo_acesso, uc.criado_em,
          c.numero_cadastro, c.nomeCliente, c.celular, c.telefone,
          (SELECT COUNT(*) FROM historico_acessos_clientes h WHERE h.usuario_cliente_id = uc.idUsuarioCliente AND h.evento = 'login') AS loginCount
        FROM usuarios_clientes uc
        INNER JOIN clientes c ON c.idClientes = uc.clientes_id
        ORDER BY uc.idUsuarioCliente DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const logs = db
      .prepare(`
        SELECT h.id, h.evento, h.ip_address, h.detalhes, h.criado_em, c.nomeCliente, uc.email
        FROM historico_acessos_clientes h
        INNER JOIN usuarios_clientes uc ON uc.idUsuarioCliente = h.usuario_cliente_id
        INNER JOIN clientes c ON c.idClientes = uc.clientes_id
        ORDER BY h.id DESC
        LIMIT 50
      `)
      .all() as Array<Record<string, unknown>>;

    return {
      settings: this.getPortalSettings(),
      accounts: accounts.map((a) => ({
        idUsuarioCliente: Number(a.idUsuarioCliente),
        clientes_id: Number(a.clientes_id),
        numero_cadastro: Number(a.numero_cadastro ?? a.clientes_id),
        nomeCliente: String(a.nomeCliente ?? ''),
        telefone: String(a.celular || a.telefone || ''),
        email: String(a.email ?? ''),
        status: String(a.status) === 'bloqueado' ? 'bloqueado' : 'ativo',
        ultimoAcesso: a.ultimo_acesso ? String(a.ultimo_acesso) : null,
        criadoEm: String(a.criado_em ?? ''),
        loginCount: Number(a.loginCount ?? 0),
      })),
      recentLogs: logs.map((l) => ({
        id: Number(l.id),
        evento: String(l.evento ?? ''),
        ipAddress: String(l.ip_address ?? ''),
        detalhes: String(l.detalhes ?? ''),
        criadoEm: String(l.criado_em ?? ''),
        nomeCliente: String(l.nomeCliente ?? ''),
        email: String(l.email ?? ''),
      })),
    };
  }

  public adminGenerateClientUpdateLink(idClientes: number, baseUrl = ''): {
    ok: true;
    token: string;
    link: string;
    expiresAt: number;
  } {
    const db = this.getDb();
    const cli = db.prepare('SELECT idClientes, nomeCliente, email FROM clientes WHERE idClientes = ?').get(idClientes) as
      | { idClientes: number; nomeCliente: string; email: string }
      | undefined;
    if (!cli) throw new Error('Cliente não encontrado.');

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000; // 24 hours TTL
    const now = nowSql();

    db.prepare('UPDATE atualizacao_links_clientes SET usado = 1 WHERE clientes_id = ? AND usado = 0').run(idClientes);
    db.prepare(`
      INSERT INTO atualizacao_links_clientes (clientes_id, token_hash, usado, expires_at, criado_em)
      VALUES (?, ?, 0, ?, ?)
    `).run(idClientes, tokenHash, expiresAt, now);

    const portal = db.prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE clientes_id = ?').get(idClientes) as
      | { idUsuarioCliente: number }
      | undefined;
    if (portal) {
      this.logAccessEvent(db, portal.idUsuarioCliente, 'link_atualizacao', 'ADM', 'Link seguro de atualização gerado');
    }

    const link = `${baseUrl ? baseUrl.replace(/\/$/, '') : ''}/?area=cliente&update_token=${rawToken}`;
    return { ok: true, token: rawToken, link, expiresAt };
  }

  public getClientDataByToken(rawToken: string) {
    if (!rawToken || !/^[a-f0-9]{64}$/.test(rawToken.trim())) {
      return { ok: false, error: 'Link de atualização inválido.' };
    }
    const db = this.getDb();
    const tokenHash = hashToken(rawToken.trim());
    const row = db
      .prepare('SELECT clientes_id, expires_at, usado FROM atualizacao_links_clientes WHERE token_hash = ?')
      .get(tokenHash) as { clientes_id: number; expires_at: number; usado: number } | undefined;

    if (!row) {
      return { ok: false, error: 'Link de atualização não encontrado ou expirado.' };
    }
    if (row.usado === 1) {
      return { ok: false, error: 'Este link de atualização já foi utilizado anteriormente.' };
    }
    if (row.expires_at <= Date.now()) {
      return { ok: false, error: 'Este link de atualização expirou (prazo de 24 horas).' };
    }

    const client = db.prepare('SELECT * FROM clientes WHERE idClientes = ?').get(row.clientes_id) as Record<string, unknown> | undefined;
    if (!client) {
      return { ok: false, error: 'Cadastro do cliente não encontrado.' };
    }

    const portal = db.prepare('SELECT idUsuarioCliente, email, status FROM usuarios_clientes WHERE clientes_id = ?').get(row.clientes_id) as
      | { idUsuarioCliente: number; email: string; status: string }
      | undefined;

    const vehicles = this.listVehiclesForClient(row.clientes_id);

    return {
      ok: true,
      cliente: {
        idClientes: Number(client.idClientes),
        numero_cadastro: Number(client.numero_cadastro ?? client.idClientes),
        nomeCliente: String(client.nomeCliente ?? ''),
        documento: String(client.documento ?? ''),
        telefone: String(client.telefone ?? ''),
        celular: String(client.celular ?? ''),
        email: String((portal?.email || client.email) ?? ''),
        cep: String(client.cep ?? ''),
        rua: String(client.rua ?? ''),
        numero: String(client.numero ?? ''),
        complemento: String(client.complemento ?? ''),
        bairro: String(client.bairro ?? ''),
        cidade: String(client.cidade ?? ''),
        estado: String(client.estado ?? ''),
        hasPortal: Boolean(portal),
        portalStatus: portal ? String(portal.status) : 'sem_acesso',
      },
      vehicles,
    };
  }

  public verifyAndUpdateViaToken(rawToken: string, input: Record<string, unknown>) {
    if (!rawToken || !/^[a-f0-9]{64}$/.test(rawToken.trim())) {
      throw new Error('Link de atualização inválido.');
    }
    const db = this.getDb();
    const tokenHash = hashToken(rawToken.trim());
    const row = db
      .prepare('SELECT id, clientes_id, expires_at, usado FROM atualizacao_links_clientes WHERE token_hash = ?')
      .get(tokenHash) as { id: number; clientes_id: number; expires_at: number; usado: number } | undefined;

    if (!row || row.usado === 1 || row.expires_at <= Date.now()) {
      throw new Error('Este link de atualização é inválido, já foi utilizado ou expirou.');
    }

    const clientesId = Number(row.clientes_id);
    const nome = cleanStr(input.nomeCliente, 255);
    const telefone = cleanStr(input.telefone, 20);
    const celular = cleanStr(input.celular || input.telefone, 20);
    const email = normalizeEmail(input.email);
    const cepDigits = digitsOnly(input.cep);
    const cep = cepDigits.length === 8 ? `${cepDigits.slice(0, 5)}-${cepDigits.slice(5)}` : cleanStr(input.cep, 20);
    const rua = cleanStr(input.rua, 70);
    const numero = cleanStr(input.numero, 15);
    const complemento = cleanStr(input.complemento, 100);
    const bairro = cleanStr(input.bairro, 45);
    const cidade = cleanStr(input.cidade, 45);
    const estado = cleanStr(input.estado, 2).toUpperCase();
    const novaSenha = typeof input.novaSenha === 'string' ? input.novaSenha.trim() : '';
    const confirmarSenha = typeof input.confirmarSenha === 'string' ? input.confirmarSenha.trim() : '';

    if (nome.length < 3) throw new Error('Informe o nome completo.');
    if (!isValidEmail(email)) throw new Error('Informe um e-mail válido.');
    if (cepDigits.length !== 8) throw new Error('Informe um CEP válido com 8 dígitos.');
    if (!rua || !cidade || estado.length < 2) throw new Error('Preencha o endereço completo.');
    if (novaSenha) {
      if (novaSenha.length < 6 || novaSenha.length > 128) {
        throw new Error('A nova senha deve ter entre 6 e 128 caracteres.');
      }
      if (typeof input.confirmarSenha === 'string' && novaSenha !== confirmarSenha) {
        throw new Error('A confirmação da nova senha não confere.');
      }
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        UPDATE clientes SET
          nomeCliente = ?, telefone = ?, celular = ?, email = ?,
          cep = ?, rua = ?, numero = ?, complemento = ?, bairro = ?, cidade = ?, estado = ?
        WHERE idClientes = ?
      `).run(nome, telefone || celular, celular || telefone, email, cep, rua, numero, complemento, bairro, cidade, estado, clientesId);

      const portal = db.prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE clientes_id = ?').get(clientesId) as
        | { idUsuarioCliente: number }
        | undefined;

      if (portal) {
        const dupEmail = db.prepare('SELECT 1 FROM usuarios_clientes WHERE email = ? AND idUsuarioCliente <> ?').get(email, portal.idUsuarioCliente);
        if (dupEmail) throw new Error('Este e-mail já está em uso por outra conta no portal.');

        if (novaSenha) {
          const senhaHash = bcrypt.hashSync(novaSenha, 10);
          db.prepare('UPDATE usuarios_clientes SET email = ?, senha_hash = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(
            email,
            senhaHash,
            nowSql(),
            portal.idUsuarioCliente
          );
          db.prepare('DELETE FROM sessoes_clientes WHERE usuario_cliente_id = ?').run(portal.idUsuarioCliente);
        } else {
          db.prepare('UPDATE usuarios_clientes SET email = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(email, nowSql(), portal.idUsuarioCliente);
        }

        this.logAccessEvent(db, portal.idUsuarioCliente, 'auto_atualizacao', 'LINK', 'Dados atualizados via link seguro');
      } else if (novaSenha) {
        const dupEmail = db.prepare('SELECT 1 FROM usuarios_clientes WHERE email = ?').get(email);
        if (dupEmail) throw new Error('Este e-mail já está em uso por outra conta no portal.');
        const senhaHash = bcrypt.hashSync(novaSenha, 10);
        const now = nowSql();
        const ins = db.prepare(`
          INSERT INTO usuarios_clientes (clientes_id, email, senha_hash, status, criado_em, atualizado_em)
          VALUES (?, ?, ?, 'ativo', ?, ?)
        `).run(clientesId, email, senhaHash, now, now);
        this.logAccessEvent(db, Number(ins.lastInsertRowid), 'auto_atualizacao', 'LINK', 'Acesso criado e dados atualizados via link seguro');
      }

      if (Array.isArray(input.vehicles)) {
        for (const v of input.vehicles) {
          if (!v || typeof v !== 'object') continue;
          const vObj = v as Record<string, unknown>;
          const idCarros = Number(vObj.idCarros);
          if (!Number.isSafeInteger(idCarros) || idCarros <= 0) continue;
          const montadora = cleanStr(vObj.montadora, 45);
          const carro = cleanStr(vObj.carro, 70);
          const cor = cleanStr(vObj.cor, 30);
          const anoFabricacao = cleanStr(vObj.anoFabricacao, 10);
          const anoModelo = cleanStr(vObj.anoModelo, 10);
          const placa = cleanStr(vObj.placa, 15).toUpperCase();
          if (carro) {
            db.prepare(`
              UPDATE carros
              SET montadora = ?, carro = ?, cor = ?, anoFabricacao = ?, anoModelo = ?, placa = ?, nome_cliente = ?
              WHERE idCarros = ? AND idClientes = ?
            `).run(montadora, carro, cor, anoFabricacao, anoModelo, placa, nome, idCarros, clientesId);
          }
        }
      }

      db.prepare('UPDATE carros SET nome_cliente = ? WHERE idClientes = ?').run(nome, clientesId);
      db.prepare('UPDATE atualizacao_links_clientes SET usado = 1 WHERE id = ?').run(row.id);

      db.exec('COMMIT;');
      return { ok: true, message: 'Seus dados foram atualizados com sucesso!' };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public adminUpdateClientAccess(
    idClientes: number,
    input: { email?: unknown; senha?: unknown; status?: unknown }
  ) {
    const db = this.getDb();
    const cli = db.prepare('SELECT idClientes, email FROM clientes WHERE idClientes = ?').get(idClientes) as
      | { idClientes: number; email: string }
      | undefined;
    if (!cli) throw new Error('Cliente não encontrado.');

    const email = normalizeEmail(input.email);
    const senha = typeof input.senha === 'string' ? input.senha : '';
    const statusRaw = String(input.status || 'ativo').toLowerCase();
    const status = statusRaw === 'bloqueado' ? 'bloqueado' : 'ativo';

    if (email && !isValidEmail(email)) {
      throw new Error('Informe um e-mail válido para o acesso.');
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      const portal = db.prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE clientes_id = ?').get(idClientes) as
        | { idUsuarioCliente: number }
        | undefined;

      const finalEmail = email || cli.email;
      if (!finalEmail) throw new Error('E-mail é obrigatório para o acesso ao portal.');

      if (portal) {
        const dupEmail = db.prepare('SELECT 1 FROM usuarios_clientes WHERE email = ? AND idUsuarioCliente <> ?').get(finalEmail, portal.idUsuarioCliente);
        if (dupEmail) throw new Error('Este e-mail já está em uso por outro usuário no portal.');

        if (senha) {
          if (senha.length < 6 || senha.length > 128) {
            throw new Error('A senha deve ter entre 6 e 128 caracteres.');
          }
          const senhaHash = bcrypt.hashSync(senha, 10);
          db.prepare('UPDATE usuarios_clientes SET email = ?, senha_hash = ?, status = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(
            finalEmail,
            senhaHash,
            status,
            nowSql(),
            portal.idUsuarioCliente
          );
          db.prepare('DELETE FROM sessoes_clientes WHERE usuario_cliente_id = ?').run(portal.idUsuarioCliente);
        } else {
          db.prepare('UPDATE usuarios_clientes SET email = ?, status = ?, atualizado_em = ? WHERE idUsuarioCliente = ?').run(
            finalEmail,
            status,
            nowSql(),
            portal.idUsuarioCliente
          );
        }

        if (status === 'bloqueado') {
          db.prepare('DELETE FROM sessoes_clientes WHERE usuario_cliente_id = ?').run(portal.idUsuarioCliente);
        }
        this.logAccessEvent(db, portal.idUsuarioCliente, 'alteracao_adm', 'ADM', 'Dados de acesso atualizados pelo ADM');
      } else {
        if (!senha || senha.length < 6) {
          throw new Error('Para criar acesso, informe uma senha inicial com pelo menos 6 caracteres.');
        }
        const senhaHash = bcrypt.hashSync(senha, 10);
        const now = nowSql();
        const ins = db.prepare(`
          INSERT INTO usuarios_clientes (clientes_id, email, senha_hash, status, criado_em, atualizado_em)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(idClientes, finalEmail, senhaHash, status, now, now);
        this.logAccessEvent(db, Number(ins.lastInsertRowid), 'cadastro', 'ADM', 'Acesso criado pelo ADM na edição');
      }

      db.prepare('UPDATE clientes SET email = ? WHERE idClientes = ?').run(finalEmail, idClientes);
      db.exec('COMMIT;');
      return { ok: true };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}
