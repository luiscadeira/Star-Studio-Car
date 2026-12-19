import crypto from 'node:crypto';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import type { DatabaseSync } from 'node:sqlite';
import { parseSqlInsertTable, type SqlScalar } from './sqlDumpParser.ts';

export interface UserPermissions {
  inicio: boolean;
  clientes: boolean;
  veiculos: boolean;
  produtos: boolean;
  agendamentos: boolean;
  os: boolean;
  lancamentos: boolean;
  servicos: boolean;
  editor: boolean;
  configuracoes: boolean;
  usuarios: boolean;
  criarEditar: boolean;
  excluir: boolean;
  verFinanceiro: boolean;
  exportarSql: boolean;
}

export interface AuthUserProfile {
  idUsuarios: number;
  nome: string;
  email: string;
  telefone: string;
  permissoesId: number;
  perfil: string;
  isAdmin: boolean;
  dataExpiracao: string | null;
  permissions: UserPermissions;
}

export interface DbPermissionProfile {
  idPermissao: number;
  nome: string;
  situacao: number;
  data: string | null;
  isAdmin: boolean;
  permissions: UserPermissions;
}

export interface DbUserRecord {
  idUsuarios: number;
  nome: string;
  email: string;
  cpf: string;
  rg: string;
  telefone: string;
  celular: string;
  cep: string;
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  estado: string;
  situacao: number;
  dataCadastro: string | null;
  permissoesId: number;
  perfil: string;
  isAdmin: boolean;
  dataExpiracao: string | null;
  hasCustomPermissions: boolean;
  permissions: UserPermissions;
}

export const ADMIN_PERMISSIONS: UserPermissions = {
  inicio: true,
  clientes: true,
  veiculos: true,
  produtos: true,
  agendamentos: true,
  os: true,
  lancamentos: true,
  servicos: true,
  editor: true,
  configuracoes: true,
  usuarios: true,
  criarEditar: true,
  excluir: true,
  verFinanceiro: true,
  exportarSql: true,
};

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  inicio: true,
  clientes: true,
  veiculos: true,
  produtos: false,
  agendamentos: true,
  os: true,
  lancamentos: false,
  servicos: false,
  editor: true,
  configuracoes: false,
  usuarios: false,
  criarEditar: true,
  excluir: false,
  verFinanceiro: false,
  exportarSql: false,
};

const PERMISSION_KEYS = Object.keys(ADMIN_PERMISSIONS) as Array<keyof UserPermissions>;

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_MAX_FAILURES = 8;
const RATE_MAP_MAX = 500;

// Precomputed valid bcrypt dummy hash to equalize timing when email does not exist
const DUMMY_BCRYPT_HASH = bcrypt.hashSync('star-studio-timing-guard-placeholder', 10);

function asStr(v: SqlScalar | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v);
}

function asInt(v: SqlScalar | undefined, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = Number.parseInt(String(v), 10);
  return Number.isFinite(n) ? n : fallback;
}

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\0<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\0\s]/g, '').toLowerCase().slice(0, 120);
}

function normalizePhpBcryptHash(storedHash: string): string {
  // PHP password_hash(PASSWORD_BCRYPT) emits $2y$; bcryptjs verifies identical hashes with $2a$
  if (storedHash.startsWith('$2y$')) {
    return `$2a$${storedHash.slice(4)}`;
  }
  return storedHash;
}

function verifyPasswordHash(plainPassword: string, storedHash: string): boolean {
  const trimmed = storedHash.trim();
  if (!trimmed) return false;
  if (/^\$2[aby]\$\d{2}\$/.test(trimmed)) {
    try {
      return bcrypt.compareSync(plainPassword, normalizePhpBcryptHash(trimmed));
    } catch {
      return false;
    }
  }
  // Never accept plaintext fallback
  return false;
}

function isAccountExpired(dataExpiracao: string | null): boolean {
  if (!dataExpiracao) return false;
  const clean = dataExpiracao.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean) || clean === '0000-00-00') return false;
  const today = new Date().toISOString().slice(0, 10);
  return clean < today;
}

function normalizePermissionsObject(
  raw: unknown,
  fallback: UserPermissions,
  forceAdmin = false
): UserPermissions {
  if (forceAdmin) {
    return { ...ADMIN_PERMISSIONS };
  }
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const result = { ...fallback };
  for (const key of PERMISSION_KEYS) {
    if (typeof source[key] === 'boolean') {
      result[key] = source[key] as boolean;
    }
  }
  // Restricted users can never manage users
  result.usuarios = false;
  return result;
}

function parsePermissionsJson(
  rawText: unknown,
  fallback: UserPermissions,
  forceAdmin = false
): { parsed: UserPermissions; validCustom: boolean } {
  if (forceAdmin) {
    return { parsed: { ...ADMIN_PERMISSIONS }, validCustom: false };
  }
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { parsed: { ...fallback }, validCustom: false };
  }
  try {
    const obj = JSON.parse(rawText);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      return {
        parsed: normalizePermissionsObject(obj, fallback, false),
        validCustom: true,
      };
    }
  } catch {
    // Ignore malformed JSON or legacy PHP serialized strings and use fallback
  }
  return { parsed: { ...fallback }, validCustom: false };
}

export class StarStudioAuth {
  private readonly getDb: () => DatabaseSync;
  private readonly backupSqlPath: string;
  private readonly failedAttempts = new Map<string, { count: number; resetAt: number }>();

  constructor(getDb: () => DatabaseSync, backupSqlPath: string) {
    this.getDb = getDb;
    this.backupSqlPath = backupSqlPath;
  }

  public init(): void {
    const db = this.getDb();

    db.exec(`
      CREATE TABLE IF NOT EXISTS permissoes (
        idPermissao INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        permissoes TEXT NOT NULL DEFAULT '{}',
        situacao INTEGER NOT NULL DEFAULT 1,
        data TEXT
      );

      CREATE TABLE IF NOT EXISTS usuarios (
        idUsuarios INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        rg TEXT NOT NULL DEFAULT '',
        cpf TEXT NOT NULL DEFAULT '',
        cep TEXT NOT NULL DEFAULT '',
        rua TEXT NOT NULL DEFAULT '',
        numero TEXT NOT NULL DEFAULT '',
        bairro TEXT NOT NULL DEFAULT '',
        cidade TEXT NOT NULL DEFAULT '',
        estado TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        senha TEXT NOT NULL,
        telefone TEXT NOT NULL DEFAULT '',
        celular TEXT NOT NULL DEFAULT '',
        situacao INTEGER NOT NULL DEFAULT 1,
        dataCadastro TEXT,
        permissoes_id INTEGER NOT NULL DEFAULT 1,
        permissoes_custom TEXT NOT NULL DEFAULT '',
        dataExpiracao TEXT,
        FOREIGN KEY (permissoes_id) REFERENCES permissoes(idPermissao)
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        usuario_id INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (usuario_id) REFERENCES usuarios(idUsuarios) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);
    `);

    // Ensure additive columns exist on older SQLite databases
    const permCols = new Set(
      (db.prepare('PRAGMA table_info(permissoes)').all() as Array<{ name: string }>).map(
        (c) => c.name
      )
    );
    if (!permCols.has('permissoes')) {
      db.exec("ALTER TABLE permissoes ADD COLUMN permissoes TEXT NOT NULL DEFAULT '{}';");
    }

    const userCols = new Set(
      (db.prepare('PRAGMA table_info(usuarios)').all() as Array<{ name: string }>).map(
        (c) => c.name
      )
    );
    const extraUserCols: Array<[string, string]> = [
      ['rg', "TEXT NOT NULL DEFAULT ''"],
      ['cpf', "TEXT NOT NULL DEFAULT ''"],
      ['cep', "TEXT NOT NULL DEFAULT ''"],
      ['rua', "TEXT NOT NULL DEFAULT ''"],
      ['numero', "TEXT NOT NULL DEFAULT ''"],
      ['bairro', "TEXT NOT NULL DEFAULT ''"],
      ['cidade', "TEXT NOT NULL DEFAULT ''"],
      ['estado', "TEXT NOT NULL DEFAULT ''"],
      ['permissoes_custom', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [col, def] of extraUserCols) {
      if (!userCols.has(col)) {
        db.exec(`ALTER TABLE usuarios ADD COLUMN ${col} ${def};`);
      }
    }

    const userCount = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM usuarios').get() as { cnt?: number })?.cnt) ?? 0
    );

    if (userCount === 0 && fs.existsSync(this.backupSqlPath)) {
      const sqlText = fs.readFileSync(this.backupSqlPath, 'utf8');
      const permRows = parseSqlInsertTable(sqlText, 'permissoes');
      const userRows = parseSqlInsertTable(sqlText, 'usuarios');

      db.exec('BEGIN IMMEDIATE;');
      try {
        const insPerm = db.prepare(`
          INSERT OR IGNORE INTO permissoes (idPermissao, nome, permissoes, situacao, data)
          VALUES (?, ?, ?, ?, ?)
        `);
        if (permRows.length > 0) {
          for (const p of permRows) {
            const pId = asInt(p.idPermissao, 1);
            insPerm.run(
              pId,
              asStr(p.nome) || (pId === 1 ? 'Administrador' : 'Usuário'),
              JSON.stringify(pId === 1 ? ADMIN_PERMISSIONS : DEFAULT_USER_PERMISSIONS),
              asInt(p.situacao, 1),
              asStr(p.data) || null
            );
          }
        } else {
          insPerm.run(1, 'Administrador', JSON.stringify(ADMIN_PERMISSIONS), 1, null);
        }

        const insUser = db.prepare(`
          INSERT OR IGNORE INTO usuarios (
            idUsuarios, nome, rg, cpf, cep, rua, numero, bairro, cidade, estado,
            email, senha, telefone, celular, situacao, dataCadastro, permissoes_id, permissoes_custom, dataExpiracao
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
        `);

        let maxUserId = 0;
        for (const u of userRows) {
          const id = asInt(u.idUsuarios, 0);
          const email = normalizeEmail(asStr(u.email));
          const senha = asStr(u.senha).trim();
          if (!id || !email || !senha) continue;
          const permId = asInt(u.permissoes_id, 1);
          insPerm.run(
            permId,
            permId === 1 ? 'Administrador' : 'Usuário',
            JSON.stringify(permId === 1 ? ADMIN_PERMISSIONS : DEFAULT_USER_PERMISSIONS),
            1,
            null
          );
          insUser.run(
            id,
            asStr(u.nome).trim() || 'Usuário',
            asStr(u.rg).trim(),
            asStr(u.cpf).trim(),
            asStr(u.cep).trim(),
            asStr(u.rua).trim(),
            asStr(u.numero).trim(),
            asStr(u.bairro).trim(),
            asStr(u.cidade).trim(),
            asStr(u.estado).trim().toUpperCase().slice(0, 2),
            email,
            senha,
            asStr(u.telefone).trim(),
            asStr(u.celular).trim(),
            asInt(u.situacao, 1),
            asStr(u.dataCadastro) || null,
            permId,
            asStr(u.dataExpiracao) || null
          );
          if (id > maxUserId) maxUserId = id;
        }

        if (maxUserId > 0) {
          db.prepare("DELETE FROM sqlite_sequence WHERE name = 'usuarios'").run();
          db.prepare("INSERT INTO sqlite_sequence (name, seq) VALUES ('usuarios', ?)").run(
            maxUserId
          );
        }

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    } else if (fs.existsSync(this.backupSqlPath)) {
      // Backfill optional SQL dump fields (cpf, rg, address) if still blank on existing DB
      try {
        const sqlText = fs.readFileSync(this.backupSqlPath, 'utf8');
        const userRows = parseSqlInsertTable(sqlText, 'usuarios');
        const updExtra = db.prepare(`
          UPDATE usuarios
          SET
            rg = CASE WHEN TRIM(rg) = '' THEN ? ELSE rg END,
            cpf = CASE WHEN TRIM(cpf) = '' THEN ? ELSE cpf END,
            cep = CASE WHEN TRIM(cep) = '' THEN ? ELSE cep END,
            rua = CASE WHEN TRIM(rua) = '' THEN ? ELSE rua END,
            numero = CASE WHEN TRIM(numero) = '' THEN ? ELSE numero END,
            bairro = CASE WHEN TRIM(bairro) = '' THEN ? ELSE bairro END,
            cidade = CASE WHEN TRIM(cidade) = '' THEN ? ELSE cidade END,
            estado = CASE WHEN TRIM(estado) = '' THEN ? ELSE estado END
          WHERE idUsuarios = ?
        `);
        for (const u of userRows) {
          const id = asInt(u.idUsuarios, 0);
          if (!id) continue;
          updExtra.run(
            asStr(u.rg).trim(),
            asStr(u.cpf).trim(),
            asStr(u.cep).trim(),
            asStr(u.rua).trim(),
            asStr(u.numero).trim(),
            asStr(u.bairro).trim(),
            asStr(u.cidade).trim(),
            asStr(u.estado).trim().toUpperCase().slice(0, 2),
            id
          );
        }
      } catch {
        // Ignore backfill errors
      }
    }

    // Ensure both core roles exist in `permissoes`:
    // 1 = Administrador (ADM, full access)
    // 2 = Usuário (restricted profile with configurable permissions)
    const today = new Date().toISOString().slice(0, 10);
    const perm1 = db
      .prepare('SELECT idPermissao, permissoes FROM permissoes WHERE idPermissao = 1')
      .get() as { idPermissao: number; permissoes: string } | undefined;
    if (!perm1) {
      db.prepare(
        'INSERT INTO permissoes (idPermissao, nome, permissoes, situacao, data) VALUES (1, ?, ?, 1, ?)'
      ).run('Administrador', JSON.stringify(ADMIN_PERMISSIONS), today);
    } else if (!perm1.permissoes || perm1.permissoes.trim() === '{}' || !perm1.permissoes.trim().startsWith('{')) {
      db.prepare('UPDATE permissoes SET permissoes = ? WHERE idPermissao = 1').run(
        JSON.stringify(ADMIN_PERMISSIONS)
      );
    }

    const perm2 = db
      .prepare('SELECT idPermissao, permissoes FROM permissoes WHERE idPermissao = 2')
      .get() as { idPermissao: number; permissoes: string } | undefined;
    if (!perm2) {
      db.prepare(
        'INSERT INTO permissoes (idPermissao, nome, permissoes, situacao, data) VALUES (2, ?, ?, 1, ?)'
      ).run('Usuário', JSON.stringify(DEFAULT_USER_PERMISSIONS), today);
    } else if (!perm2.permissoes || perm2.permissoes.trim() === '{}' || !perm2.permissoes.trim().startsWith('{')) {
      db.prepare('UPDATE permissoes SET permissoes = ? WHERE idPermissao = 2').run(
        JSON.stringify(DEFAULT_USER_PERMISSIONS)
      );
    }

    this.pruneExpiredSessions();
  }

  private resolveEffectivePermissions(
    permissoesId: number,
    profilePermJson: string | null | undefined,
    userCustomJson: string | null | undefined
  ): { isAdmin: boolean; permissions: UserPermissions; hasCustomPermissions: boolean } {
    if (Number(permissoesId) === 1) {
      return {
        isAdmin: true,
        permissions: { ...ADMIN_PERMISSIONS },
        hasCustomPermissions: false,
      };
    }
    const { parsed: profilePerms } = parsePermissionsJson(
      profilePermJson,
      DEFAULT_USER_PERMISSIONS,
      false
    );
    const custom = parsePermissionsJson(userCustomJson, profilePerms, false);
    return {
      isAdmin: false,
      permissions: custom.validCustom ? custom.parsed : profilePerms,
      hasCustomPermissions: custom.validCustom,
    };
  }

  private pruneExpiredSessions(): void {
    try {
      this.getDb()
        .prepare('DELETE FROM auth_sessions WHERE expires_at <= ?')
        .run(Date.now());
    } catch {
      // Ignore cleanup errors
    }
  }

  private getRateKey(ip: string, email: string): string {
    return `${ip.slice(0, 64)}|${email}`;
  }

  private isRateLimited(ip: string, email: string): { limited: boolean; retryMinutes: number } {
    const now = Date.now();
    const key = this.getRateKey(ip, email);
    const entry = this.failedAttempts.get(key);
    if (!entry) return { limited: false, retryMinutes: 0 };
    if (entry.resetAt <= now) {
      this.failedAttempts.delete(key);
      return { limited: false, retryMinutes: 0 };
    }
    if (entry.count >= RATE_MAX_FAILURES) {
      return {
        limited: true,
        retryMinutes: Math.max(1, Math.ceil((entry.resetAt - now) / 60000)),
      };
    }
    return { limited: false, retryMinutes: 0 };
  }

  private recordFailure(ip: string, email: string): void {
    const now = Date.now();
    const key = this.getRateKey(ip, email);
    const existing = this.failedAttempts.get(key);
    if (!existing || existing.resetAt <= now) {
      if (this.failedAttempts.size >= RATE_MAP_MAX) {
        const oldest = this.failedAttempts.keys().next().value;
        if (oldest) this.failedAttempts.delete(oldest);
      }
      this.failedAttempts.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
      return;
    }
    existing.count += 1;
  }

  private clearFailure(ip: string, email: string): void {
    this.failedAttempts.delete(this.getRateKey(ip, email));
  }

  public getPublicBranding(): { studioName: string; userCount: number } {
    const db = this.getDb();
    let studioName = 'STAR STUDIO CAR';
    try {
      const em = db
        .prepare('SELECT nome_fantasia, nome FROM emitente LIMIT 1')
        .get() as { nome_fantasia?: string; nome?: string } | undefined;
      const picked = String(em?.nome_fantasia || em?.nome || '').trim();
      if (picked) studioName = picked;
    } catch {
      // Fallback to default title
    }
    const row = db
      .prepare('SELECT COUNT(*) AS cnt FROM usuarios WHERE situacao = 1')
      .get() as { cnt?: number } | undefined;
    return { studioName, userCount: Number(row?.cnt ?? 0) };
  }

  public bootstrapFirstAdmin(input: {
    nome: unknown;
    email: unknown;
    password: unknown;
  }):
    | { ok: true; token: string; expiresAt: number; user: AuthUserProfile }
    | { ok: false; status: number; error: string } {
    const nome = cleanText(input.nome, 80);
    const email = normalizeEmail(input.email);
    const password = typeof input.password === 'string' ? input.password : '';

    if (nome.length < 2) {
      return { ok: false, status: 400, error: 'Informe o nome do administrador (mín. 2 caracteres).' };
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, status: 400, error: 'Informe um e-mail válido.' };
    }
    if (password.length < 8 || password.length > 128) {
      return { ok: false, status: 400, error: 'A senha inicial deve ter entre 8 e 128 caracteres.' };
    }

    const db = this.getDb();
    const today = new Date().toISOString().slice(0, 10);
    const passwordHash = bcrypt.hashSync(password, 10);

    db.exec('BEGIN IMMEDIATE;');
    try {
      const existingCount = Number(
        (db.prepare('SELECT COUNT(*) AS cnt FROM usuarios').get() as { cnt?: number } | undefined)?.cnt ?? 0
      );
      if (existingCount > 0) {
        db.exec('ROLLBACK;');
        return {
          ok: false,
          status: 409,
          error: 'O administrador inicial já foi configurado. Faça login normalmente.',
        };
      }

      db.prepare(`
        INSERT OR IGNORE INTO permissoes (idPermissao, nome, permissoes, situacao, data)
        VALUES (1, 'Administrador', ?, 1, ?)
      `).run(JSON.stringify(ADMIN_PERMISSIONS), today);

      const ins = db
        .prepare(`
          INSERT INTO usuarios (
            nome, email, senha, situacao, dataCadastro, permissoes_id, permissoes_custom
          ) VALUES (?, ?, ?, 1, ?, 1, '')
        `)
        .run(nome, email, passwordHash, today);

      const userId = Number(ins.lastInsertRowid);
      const token = crypto.randomBytes(32).toString('base64url');
      const tokenHash = hashSessionToken(token);
      const now = Date.now();
      const expiresAt = now + SESSION_TTL_MS;

      db.prepare(`
        INSERT INTO auth_sessions (token_hash, usuario_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
      `).run(tokenHash, userId, now, expiresAt);

      db.exec('COMMIT;');

      return {
        ok: true,
        token,
        expiresAt,
        user: {
          idUsuarios: userId,
          nome,
          email,
          telefone: '',
          permissoesId: 1,
          perfil: 'Administrador',
          isAdmin: true,
          dataExpiracao: null,
          permissions: { ...ADMIN_PERMISSIONS },
        },
      };
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  public login(
    rawEmail: unknown,
    rawPassword: unknown,
    clientIp: string
  ):
    | { ok: true; token: string; expiresAt: number; user: AuthUserProfile }
    | { ok: false; status: number; error: string } {
    const email = normalizeEmail(rawEmail);
    const password = typeof rawPassword === 'string' ? rawPassword : '';

    if (!email || !email.includes('@') || !password || password.length > 128) {
      return { ok: false, status: 400, error: 'Informe e-mail e senha válidos.' };
    }

    const rate = this.isRateLimited(clientIp, email);
    if (rate.limited) {
      return {
        ok: false,
        status: 429,
        error: `Muitas tentativas inválidas. Aguarde ${rate.retryMinutes} minuto(s) e tente novamente.`,
      };
    }

    const db = this.getDb();
    const row = db
      .prepare(`
        SELECT
          u.idUsuarios, u.nome, u.email, u.senha, u.telefone, u.celular,
          u.situacao, u.permissoes_id, u.permissoes_custom, u.dataExpiracao,
          COALESCE(p.nome, 'Usuário') AS perfilNome,
          p.permissoes AS perfilPermissoes
        FROM usuarios u
        LEFT JOIN permissoes p ON p.idPermissao = u.permissoes_id
        WHERE LOWER(u.email) = ?
        LIMIT 1
      `)
      .get(email) as
      | {
          idUsuarios: number;
          nome: string;
          email: string;
          senha: string;
          telefone: string;
          celular: string;
          situacao: number;
          permissoes_id: number;
          permissoes_custom: string;
          dataExpiracao: string | null;
          perfilNome: string;
          perfilPermissoes: string;
        }
      | undefined;

    if (!row) {
      bcrypt.compareSync(password, DUMMY_BCRYPT_HASH);
      this.recordFailure(clientIp, email);
      return { ok: false, status: 401, error: 'E-mail ou senha inválidos.' };
    }

    const passwordMatches = verifyPasswordHash(password, String(row.senha || ''));
    if (!passwordMatches) {
      this.recordFailure(clientIp, email);
      return { ok: false, status: 401, error: 'E-mail ou senha inválidos.' };
    }

    if (Number(row.situacao) !== 1 || isAccountExpired(row.dataExpiracao)) {
      this.recordFailure(clientIp, email);
      return {
        ok: false,
        status: 403,
        error: 'Usuário inativo ou com acesso expirado.',
      };
    }

    this.clearFailure(clientIp, email);
    this.pruneExpiredSessions();

    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const now = Date.now();
    const expiresAt = now + SESSION_TTL_MS;

    db.prepare(`
      INSERT INTO auth_sessions (token_hash, usuario_id, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(tokenHash, Number(row.idUsuarios), now, expiresAt);

    const eff = this.resolveEffectivePermissions(
      Number(row.permissoes_id),
      row.perfilPermissoes,
      row.permissoes_custom
    );

    return {
      ok: true,
      token,
      expiresAt,
      user: {
        idUsuarios: Number(row.idUsuarios),
        nome: String(row.nome),
        email: String(row.email),
        telefone: String(row.celular || row.telefone || '').trim(),
        permissoesId: Number(row.permissoes_id),
        perfil: eff.isAdmin ? 'Administrador' : String(row.perfilNome || 'Usuário'),
        isAdmin: eff.isAdmin,
        dataExpiracao: row.dataExpiracao ? String(row.dataExpiracao) : null,
        permissions: eff.permissions,
      },
    };
  }

  public extractBearerToken(authHeader: string | undefined): string | null {
    if (typeof authHeader !== 'string') return null;
    const match = authHeader.match(/^Bearer\s+([A-Za-z0-9_-]{32,128})$/);
    return match ? match[1] : null;
  }

  public verifyBearerHeader(authHeader: string | undefined): AuthUserProfile | null {
    const rawToken = this.extractBearerToken(authHeader);
    if (!rawToken) return null;

    const tokenHash = hashSessionToken(rawToken);
    const now = Date.now();
    const db = this.getDb();

    const row = db
      .prepare(`
        SELECT
          s.expires_at,
          u.idUsuarios, u.nome, u.email, u.telefone, u.celular,
          u.situacao, u.permissoes_id, u.permissoes_custom, u.dataExpiracao,
          COALESCE(p.nome, 'Usuário') AS perfilNome,
          p.permissoes AS perfilPermissoes
        FROM auth_sessions s
        INNER JOIN usuarios u ON u.idUsuarios = s.usuario_id
        LEFT JOIN permissoes p ON p.idPermissao = u.permissoes_id
        WHERE s.token_hash = ?
        LIMIT 1
      `)
      .get(tokenHash) as
      | {
          expires_at: number;
          idUsuarios: number;
          nome: string;
          email: string;
          telefone: string;
          celular: string;
          situacao: number;
          permissoes_id: number;
          permissoes_custom: string;
          dataExpiracao: string | null;
          perfilNome: string;
          perfilPermissoes: string;
        }
      | undefined;

    if (!row) return null;
    if (
      Number(row.expires_at) <= now ||
      Number(row.situacao) !== 1 ||
      isAccountExpired(row.dataExpiracao)
    ) {
      db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }

    const eff = this.resolveEffectivePermissions(
      Number(row.permissoes_id),
      row.perfilPermissoes,
      row.permissoes_custom
    );

    return {
      idUsuarios: Number(row.idUsuarios),
      nome: String(row.nome),
      email: String(row.email),
      telefone: String(row.celular || row.telefone || '').trim(),
      permissoesId: Number(row.permissoes_id),
      perfil: eff.isAdmin ? 'Administrador' : String(row.perfilNome || 'Usuário'),
      isAdmin: eff.isAdmin,
      dataExpiracao: row.dataExpiracao ? String(row.dataExpiracao) : null,
      permissions: eff.permissions,
    };
  }

  public logout(authHeader: string | undefined): void {
    const rawToken = this.extractBearerToken(authHeader);
    if (!rawToken) return;
    const tokenHash = hashSessionToken(rawToken);
    this.getDb().prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
  }

  public updateCredentials(
    userId: number,
    currentAuthHeader: string | undefined,
    input: { currentPassword?: unknown; newPassword?: unknown; newEmail?: unknown; newName?: unknown }
  ): { ok: true; user: AuthUserProfile } | { ok: false; status: number; error: string } {
    const currentPassword =
      typeof input.currentPassword === 'string' ? input.currentPassword : '';
    const newPassword = typeof input.newPassword === 'string' ? input.newPassword : '';
    const newEmailRaw = typeof input.newEmail === 'string' ? normalizeEmail(input.newEmail) : '';
    const newNameRaw = cleanText(input.newName, 80);

    if (!currentPassword) {
      return { ok: false, status: 400, error: 'Informe sua senha atual para confirmar.' };
    }
    if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) {
      return {
        ok: false,
        status: 400,
        error: 'A nova senha deve ter entre 6 e 128 caracteres.',
      };
    }
    if (newEmailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmailRaw)) {
      return { ok: false, status: 400, error: 'Informe um e-mail válido.' };
    }

    const db = this.getDb();
    const row = db
      .prepare(
        'SELECT idUsuarios, nome, email, senha, telefone, celular, permissoes_id, permissoes_custom, dataExpiracao FROM usuarios WHERE idUsuarios = ?'
      )
      .get(userId) as
      | {
          idUsuarios: number;
          nome: string;
          email: string;
          senha: string;
          telefone: string;
          celular: string;
          permissoes_id: number;
          permissoes_custom: string;
          dataExpiracao: string | null;
        }
      | undefined;

    if (!row) {
      return { ok: false, status: 404, error: 'Usuário não encontrado.' };
    }

    if (!verifyPasswordHash(currentPassword, String(row.senha || ''))) {
      return { ok: false, status: 401, error: 'Senha atual incorreta.' };
    }

    const finalEmail = newEmailRaw || row.email;
    const finalName = newNameRaw || row.nome;

    if (finalEmail.toLowerCase() !== row.email.toLowerCase()) {
      const dup = db
        .prepare('SELECT idUsuarios FROM usuarios WHERE LOWER(email) = ? AND idUsuarios <> ?')
        .get(finalEmail.toLowerCase(), userId);
      if (dup) {
        return { ok: false, status: 409, error: 'Este e-mail já está em uso por outro usuário.' };
      }
    }

    const nextHash = newPassword ? bcrypt.hashSync(newPassword, 10) : row.senha;

    db.prepare(`
      UPDATE usuarios SET nome = ?, email = ?, senha = ? WHERE idUsuarios = ?
    `).run(finalName, finalEmail, nextHash, userId);

    if (newPassword) {
      const currentRaw = this.extractBearerToken(currentAuthHeader);
      const currentHash = currentRaw ? hashSessionToken(currentRaw) : '';
      if (currentHash) {
        db.prepare('DELETE FROM auth_sessions WHERE usuario_id = ? AND token_hash <> ?').run(
          userId,
          currentHash
        );
      }
    }

    const permRow = db
      .prepare('SELECT nome, permissoes FROM permissoes WHERE idPermissao = ?')
      .get(row.permissoes_id) as { nome?: string; permissoes?: string } | undefined;

    const eff = this.resolveEffectivePermissions(
      Number(row.permissoes_id),
      permRow?.permissoes,
      row.permissoes_custom
    );

    return {
      ok: true,
      user: {
        idUsuarios: row.idUsuarios,
        nome: finalName,
        email: finalEmail,
        telefone: String(row.celular || row.telefone || '').trim(),
        permissoesId: Number(row.permissoes_id),
        perfil: eff.isAdmin ? 'Administrador' : String(permRow?.nome || 'Usuário'),
        isAdmin: eff.isAdmin,
        dataExpiracao: row.dataExpiracao ? String(row.dataExpiracao) : null,
        permissions: eff.permissions,
      },
    };
  }

  /* ========================= ADMIN USER MANAGEMENT (usuarios + permissoes) ========================= */
  private mapDbUserRow(r: Record<string, unknown>): DbUserRecord {
    const permissoesId = Number(r.permissoes_id ?? 2);
    const eff = this.resolveEffectivePermissions(
      permissoesId,
      typeof r.perfilPermissoes === 'string' ? r.perfilPermissoes : null,
      typeof r.permissoes_custom === 'string' ? r.permissoes_custom : null
    );
    return {
      idUsuarios: Number(r.idUsuarios),
      nome: String(r.nome ?? ''),
      email: String(r.email ?? ''),
      cpf: String(r.cpf ?? ''),
      rg: String(r.rg ?? ''),
      telefone: String(r.telefone ?? ''),
      celular: String(r.celular ?? ''),
      cep: String(r.cep ?? ''),
      rua: String(r.rua ?? ''),
      numero: String(r.numero ?? ''),
      bairro: String(r.bairro ?? ''),
      cidade: String(r.cidade ?? ''),
      estado: String(r.estado ?? ''),
      situacao: Number(r.situacao ?? 1),
      dataCadastro: r.dataCadastro ? String(r.dataCadastro) : null,
      permissoesId,
      perfil: eff.isAdmin ? 'Administrador' : String(r.perfilNome || 'Usuário'),
      isAdmin: eff.isAdmin,
      dataExpiracao: r.dataExpiracao ? String(r.dataExpiracao) : null,
      hasCustomPermissions: eff.hasCustomPermissions,
      permissions: eff.permissions,
    };
  }

  public listUsers(): { users: DbUserRecord[]; profiles: DbPermissionProfile[] } {
    const db = this.getDb();
    const permRows = db
      .prepare('SELECT idPermissao, nome, permissoes, situacao, data FROM permissoes ORDER BY idPermissao ASC')
      .all() as Array<{
      idPermissao: number;
      nome: string;
      permissoes: string;
      situacao: number;
      data: string | null;
    }>;

    const profiles: DbPermissionProfile[] = permRows.map((p) => {
      const id = Number(p.idPermissao);
      const isAdmin = id === 1;
      const { parsed } = parsePermissionsJson(
        p.permissoes,
        isAdmin ? ADMIN_PERMISSIONS : DEFAULT_USER_PERMISSIONS,
        isAdmin
      );
      return {
        idPermissao: id,
        nome: isAdmin ? 'Administrador (ADM)' : String(p.nome || 'Usuário'),
        situacao: Number(p.situacao ?? 1),
        data: p.data ? String(p.data) : null,
        isAdmin,
        permissions: parsed,
      };
    });

    const userRows = db
      .prepare(`
        SELECT
          u.idUsuarios, u.nome, u.rg, u.cpf, u.cep, u.rua, u.numero, u.bairro, u.cidade, u.estado,
          u.email, u.telefone, u.celular, u.situacao, u.dataCadastro, u.permissoes_id,
          u.permissoes_custom, u.dataExpiracao,
          COALESCE(p.nome, 'Usuário') AS perfilNome,
          p.permissoes AS perfilPermissoes
        FROM usuarios u
        LEFT JOIN permissoes p ON p.idPermissao = u.permissoes_id
        ORDER BY u.permissoes_id ASC, u.idUsuarios ASC
      `)
      .all() as Array<Record<string, unknown>>;

    return {
      users: userRows.map((r) => this.mapDbUserRow(r)),
      profiles,
    };
  }

  public createUser(
    input: Record<string, unknown>
  ): { ok: true; user: DbUserRecord } | { ok: false; status: number; error: string } {
    const db = this.getDb();
    const nome = cleanText(input.nome, 80);
    const email = normalizeEmail(input.email);
    const senha = typeof input.senha === 'string' ? input.senha : '';

    if (nome.length < 2) {
      return { ok: false, status: 400, error: 'Informe o nome completo do usuário.' };
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, status: 400, error: 'Informe um e-mail válido.' };
    }
    if (senha.length < 6 || senha.length > 128) {
      return { ok: false, status: 400, error: 'A senha deve ter entre 6 e 128 caracteres.' };
    }

    const dup = db
      .prepare('SELECT idUsuarios FROM usuarios WHERE LOWER(email) = ?')
      .get(email.toLowerCase());
    if (dup) {
      return { ok: false, status: 409, error: 'Já existe um usuário cadastrado com este e-mail.' };
    }

    const permissoesId = Number(input.permissoesId) === 1 ? 1 : 2;
    const situacao = Number(input.situacao) === 0 ? 0 : 1;
    const dataCadastro = new Date().toISOString().slice(0, 10);
    const dataExpiracaoRaw = cleanText(input.dataExpiracao, 10);
    const dataExpiracao = /^\d{4}-\d{2}-\d{2}$/.test(dataExpiracaoRaw)
      ? dataExpiracaoRaw
      : '3000-01-01';

    let customJson = '';
    if (permissoesId !== 1 && input.useCustomPermissions === true && input.permissions) {
      const profileRow = db
        .prepare('SELECT permissoes FROM permissoes WHERE idPermissao = ?')
        .get(permissoesId) as { permissoes?: string } | undefined;
      const base = parsePermissionsJson(profileRow?.permissoes, DEFAULT_USER_PERMISSIONS, false).parsed;
      const sanitized = normalizePermissionsObject(input.permissions, base, false);
      customJson = JSON.stringify(sanitized);
    }

    const hash = bcrypt.hashSync(senha, 10);
    const res = db
      .prepare(`
        INSERT INTO usuarios (
          nome, rg, cpf, cep, rua, numero, bairro, cidade, estado,
          email, senha, telefone, celular, situacao, dataCadastro,
          permissoes_id, permissoes_custom, dataExpiracao
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        nome,
        cleanText(input.rg, 25),
        cleanText(input.cpf, 25),
        cleanText(input.cep, 15),
        cleanText(input.rua, 80),
        cleanText(input.numero, 15),
        cleanText(input.bairro, 50),
        cleanText(input.cidade, 50),
        cleanText(input.estado, 2).toUpperCase(),
        email,
        hash,
        cleanText(input.telefone, 25),
        cleanText(input.celular, 25),
        situacao,
        dataCadastro,
        permissoesId,
        customJson,
        dataExpiracao
      );

    const newId = Number(res.lastInsertRowid);
    const createdRow = db
      .prepare(`
        SELECT
          u.idUsuarios, u.nome, u.rg, u.cpf, u.cep, u.rua, u.numero, u.bairro, u.cidade, u.estado,
          u.email, u.telefone, u.celular, u.situacao, u.dataCadastro, u.permissoes_id,
          u.permissoes_custom, u.dataExpiracao,
          COALESCE(p.nome, 'Usuário') AS perfilNome,
          p.permissoes AS perfilPermissoes
        FROM usuarios u
        LEFT JOIN permissoes p ON p.idPermissao = u.permissoes_id
        WHERE u.idUsuarios = ?
      `)
      .get(newId) as Record<string, unknown>;

    return { ok: true, user: this.mapDbUserRow(createdRow) };
  }

  public updateUser(
    targetId: number,
    actorUserId: number,
    input: Record<string, unknown>
  ): { ok: true; user: DbUserRecord } | { ok: false; status: number; error: string } {
    const db = this.getDb();
    const existing = db
      .prepare('SELECT * FROM usuarios WHERE idUsuarios = ?')
      .get(targetId) as Record<string, unknown> | undefined;

    if (!existing) {
      return { ok: false, status: 404, error: 'Usuário não encontrado.' };
    }

    const nome = input.nome !== undefined ? cleanText(input.nome, 80) : String(existing.nome);
    const email =
      input.email !== undefined ? normalizeEmail(input.email) : String(existing.email);
    const newPassword = typeof input.senha === 'string' ? input.senha : '';

    if (nome.length < 2) {
      return { ok: false, status: 400, error: 'Informe o nome completo do usuário.' };
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, status: 400, error: 'Informe um e-mail válido.' };
    }
    if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) {
      return { ok: false, status: 400, error: 'A nova senha deve ter entre 6 e 128 caracteres.' };
    }

    if (email.toLowerCase() !== String(existing.email).toLowerCase()) {
      const dup = db
        .prepare('SELECT idUsuarios FROM usuarios WHERE LOWER(email) = ? AND idUsuarios <> ?')
        .get(email.toLowerCase(), targetId);
      if (dup) {
        return { ok: false, status: 409, error: 'Este e-mail já está em uso por outro usuário.' };
      }
    }

    const nextPermId =
      input.permissoesId !== undefined
        ? Number(input.permissoesId) === 1
          ? 1
          : 2
        : Number(existing.permissoes_id);
    const nextSituacao =
      input.situacao !== undefined
        ? Number(input.situacao) === 0
          ? 0
          : 1
        : Number(existing.situacao);

    if (targetId === actorUserId && (nextPermId !== 1 || nextSituacao !== 1)) {
      return {
        ok: false,
        status: 400,
        error: 'Você não pode rebaixar ou desativar o próprio usuário administrador logado.',
      };
    }

    const wasActiveAdmin = Number(existing.permissoes_id) === 1 && Number(existing.situacao) === 1;
    const staysActiveAdmin = nextPermId === 1 && nextSituacao === 1;
    if (wasActiveAdmin && !staysActiveAdmin) {
      const otherAdmins = Number(
        (
          db
            .prepare(
              'SELECT COUNT(*) AS cnt FROM usuarios WHERE permissoes_id = 1 AND situacao = 1 AND idUsuarios <> ?'
            )
            .get(targetId) as { cnt?: number }
        )?.cnt ?? 0
      );
      if (otherAdmins === 0) {
        return {
          ok: false,
          status: 400,
          error: 'É obrigatório manter ao menos um administrador ativo no sistema.',
        };
      }
    }

    let customJson = String(existing.permissoes_custom ?? '');
    if (nextPermId === 1) {
      customJson = '';
    } else if (input.useCustomPermissions === false) {
      customJson = '';
    } else if (input.useCustomPermissions === true && input.permissions) {
      const profileRow = db
        .prepare('SELECT permissoes FROM permissoes WHERE idPermissao = ?')
        .get(nextPermId) as { permissoes?: string } | undefined;
      const base = parsePermissionsJson(profileRow?.permissoes, DEFAULT_USER_PERMISSIONS, false).parsed;
      customJson = JSON.stringify(normalizePermissionsObject(input.permissions, base, false));
    }

    const dataExpiracaoRaw =
      input.dataExpiracao !== undefined
        ? cleanText(input.dataExpiracao, 10)
        : String(existing.dataExpiracao ?? '');
    const dataExpiracao = /^\d{4}-\d{2}-\d{2}$/.test(dataExpiracaoRaw)
      ? dataExpiracaoRaw
      : '3000-01-01';

    const nextHash = newPassword ? bcrypt.hashSync(newPassword, 10) : String(existing.senha);

    db.prepare(`
      UPDATE usuarios SET
        nome = ?,
        rg = ?,
        cpf = ?,
        cep = ?,
        rua = ?,
        numero = ?,
        bairro = ?,
        cidade = ?,
        estado = ?,
        email = ?,
        senha = ?,
        telefone = ?,
        celular = ?,
        situacao = ?,
        permissoes_id = ?,
        permissoes_custom = ?,
        dataExpiracao = ?
      WHERE idUsuarios = ?
    `).run(
      nome,
      input.rg !== undefined ? cleanText(input.rg, 25) : String(existing.rg ?? ''),
      input.cpf !== undefined ? cleanText(input.cpf, 25) : String(existing.cpf ?? ''),
      input.cep !== undefined ? cleanText(input.cep, 15) : String(existing.cep ?? ''),
      input.rua !== undefined ? cleanText(input.rua, 80) : String(existing.rua ?? ''),
      input.numero !== undefined ? cleanText(input.numero, 15) : String(existing.numero ?? ''),
      input.bairro !== undefined ? cleanText(input.bairro, 50) : String(existing.bairro ?? ''),
      input.cidade !== undefined ? cleanText(input.cidade, 50) : String(existing.cidade ?? ''),
      input.estado !== undefined
        ? cleanText(input.estado, 2).toUpperCase()
        : String(existing.estado ?? ''),
      email,
      nextHash,
      input.telefone !== undefined ? cleanText(input.telefone, 25) : String(existing.telefone ?? ''),
      input.celular !== undefined ? cleanText(input.celular, 25) : String(existing.celular ?? ''),
      nextSituacao,
      nextPermId,
      customJson,
      dataExpiracao,
      targetId
    );

    // Revoke active sessions if password changed, deactivated, or non-self role/permissions updated
    if (newPassword || nextSituacao !== 1 || targetId !== actorUserId) {
      db.prepare('DELETE FROM auth_sessions WHERE usuario_id = ?').run(targetId);
    }

    const updatedRow = db
      .prepare(`
        SELECT
          u.idUsuarios, u.nome, u.rg, u.cpf, u.cep, u.rua, u.numero, u.bairro, u.cidade, u.estado,
          u.email, u.telefone, u.celular, u.situacao, u.dataCadastro, u.permissoes_id,
          u.permissoes_custom, u.dataExpiracao,
          COALESCE(p.nome, 'Usuário') AS perfilNome,
          p.permissoes AS perfilPermissoes
        FROM usuarios u
        LEFT JOIN permissoes p ON p.idPermissao = u.permissoes_id
        WHERE u.idUsuarios = ?
      `)
      .get(targetId) as Record<string, unknown>;

    return { ok: true, user: this.mapDbUserRow(updatedRow) };
  }

  public deleteUser(
    targetId: number,
    actorUserId: number
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (targetId === actorUserId) {
      return {
        ok: false,
        status: 400,
        error: 'Você não pode excluir o próprio usuário que está logado.',
      };
    }

    const db = this.getDb();
    const target = db
      .prepare('SELECT idUsuarios, permissoes_id, situacao FROM usuarios WHERE idUsuarios = ?')
      .get(targetId) as { idUsuarios: number; permissoes_id: number; situacao: number } | undefined;

    if (!target) {
      return { ok: false, status: 404, error: 'Usuário não encontrado.' };
    }

    if (Number(target.permissoes_id) === 1 && Number(target.situacao) === 1) {
      const otherAdmins = Number(
        (
          db
            .prepare(
              'SELECT COUNT(*) AS cnt FROM usuarios WHERE permissoes_id = 1 AND situacao = 1 AND idUsuarios <> ?'
            )
            .get(targetId) as { cnt?: number }
        )?.cnt ?? 0
      );
      if (otherAdmins === 0) {
        return {
          ok: false,
          status: 400,
          error: 'Não é possível excluir o único administrador ativo do sistema.',
        };
      }
    }

    db.prepare('DELETE FROM auth_sessions WHERE usuario_id = ?').run(targetId);
    db.prepare('DELETE FROM usuarios WHERE idUsuarios = ?').run(targetId);
    return { ok: true };
  }

  public updateProfilePermissions(
    idPermissao: number,
    permissionsInput: unknown
  ): { ok: true; profile: DbPermissionProfile } | { ok: false; status: number; error: string } {
    if (idPermissao === 1) {
      return {
        ok: false,
        status: 400,
        error: 'O perfil Administrador (ADM) possui acesso total irrestrito e não pode ser restringido.',
      };
    }

    const db = this.getDb();
    const existing = db
      .prepare('SELECT idPermissao, nome, situacao, data FROM permissoes WHERE idPermissao = ?')
      .get(idPermissao) as
      | { idPermissao: number; nome: string; situacao: number; data: string | null }
      | undefined;

    if (!existing) {
      return { ok: false, status: 404, error: 'Perfil de permissão não encontrado.' };
    }

    const sanitized = normalizePermissionsObject(
      permissionsInput,
      DEFAULT_USER_PERMISSIONS,
      false
    );
    const today = new Date().toISOString().slice(0, 10);

    db.prepare('UPDATE permissoes SET permissoes = ?, data = ? WHERE idPermissao = ?').run(
      JSON.stringify(sanitized),
      today,
      idPermissao
    );

    return {
      ok: true,
      profile: {
        idPermissao: existing.idPermissao,
        nome: String(existing.nome || 'Usuário'),
        situacao: Number(existing.situacao ?? 1),
        data: today,
        isAdmin: false,
        permissions: sanitized,
      },
    };
  }
}
