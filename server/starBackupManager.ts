import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { extractDumpTableNames, parseSqlInsertTable } from './sqlDumpParser.ts';
import type { StarStudioDatabase } from './starDatabase.ts';

export type BackupKind = 'manual' | 'auto' | 'pre_restore' | 'original_sql' | 'imported';

export interface BackupRowsSummary {
  clientes: number;
  carros: number;
  os: number;
  lancamentos: number;
  agendamentos: number;
  usuarios: number;
}

export interface BackupConfig {
  enabled: boolean;
  intervalHours: number;
  keepCount: number;
  lastAutoBackupAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
  updatedAt: string | null;
}

export interface BackupFileItem {
  filename: string;
  kind: BackupKind;
  format: 'sqlite' | 'sql';
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  createdBy: string;
  note: string;
  immutable: boolean;
  restorable: boolean;
  rowsSummary: BackupRowsSummary | null;
  tablesCount: number | null;
  lastVerifiedAt: string | null;
  lastVerifyOk: boolean | null;
}

export interface BackupIntegrityResult {
  filename: string;
  ok: boolean;
  format: 'sqlite' | 'sql';
  sizeBytes: number;
  sha256: string;
  checksumMatches: boolean | null;
  integrityDetail: string;
  missingTables: string[];
  rowsSummary: BackupRowsSummary | null;
  tablesCount: number | null;
  checkedAt: string;
}

export interface BackupDashboardPayload {
  backups: BackupFileItem[];
  config: BackupConfig;
  dbStats: {
    sizeBytes: number;
    walBytes: number;
    integrity: string;
    checkedAt: string;
    tables: number;
    rowsSummary: BackupRowsSummary;
    backupsDirLabel: string;
  };
}

interface BackupMetaEntry {
  kind: BackupKind;
  sha256: string;
  createdAt: string;
  createdBy: string;
  note: string;
  rowsSummary: BackupRowsSummary | null;
  tablesCount: number | null;
  lastVerifiedAt: string | null;
  lastVerifyOk: boolean | null;
}

type BackupMetaStore = Record<string, BackupMetaEntry>;

const BACKUP_CONFIG_KEY = 'backup_config';
const META_FILENAME = '.backups_meta.json';
const BACKUP_FILENAME_RE = /^[a-zA-Z0-9._-]+\.(?:sqlite|sql)$/;
const IMMUTABLE_FILES = new Set(['star_08.12.2026_backup_original.sql']);
const REQUIRED_TABLES = ['clientes', 'carros', 'os', 'emitente', 'usuarios'] as const;

const DEFAULT_BACKUP_CONFIG: BackupConfig = {
  enabled: true,
  intervalHours: 24,
  keepCount: 14,
  lastAutoBackupAt: null,
  lastStatus: null,
  lastError: null,
  updatedAt: null,
};

function safeJoin(baseDir: string, ...segments: string[]): string {
  const resolved = path.resolve(baseDir, ...segments);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Caminho de arquivo fora do diretório permitido.');
  }
  return resolved;
}

function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest('hex');
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function formatStamp(date: Date): string {
  const pad = (v: number) => String(v).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '_',
    pad(date.getHours()),
    '-',
    pad(date.getMinutes()),
    '-',
    pad(date.getSeconds()),
  ].join('');
}

function inspectSqliteFile(filePath: string): {
  ok: boolean;
  integrityDetail: string;
  missingTables: string[];
  tablesCount: number;
  rowsSummary: BackupRowsSummary;
} {
  const db = new DatabaseSync(filePath, { readOnly: true });
  try {
    const integrityRow = db.prepare('PRAGMA integrity_check;').get() as
      | { integrity_check?: string }
      | undefined;
    const integrityDetail = String(integrityRow?.integrity_check ?? 'erro');

    const tableRows = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tableRows.map((r) => r.name));
    const missingTables = REQUIRED_TABLES.filter((t) => !tableSet.has(t));

    const countTable = (table: string): number => {
      if (!tableSet.has(table)) return 0;
      const row = db.prepare(`SELECT COUNT(*) AS total FROM \`${table}\``).get() as
        | { total?: number }
        | undefined;
      return Number(row?.total ?? 0);
    };

    const rowsSummary: BackupRowsSummary = {
      clientes: countTable('clientes'),
      carros: countTable('carros'),
      os: countTable('os'),
      lancamentos: countTable('lancamentos'),
      agendamentos: countTable('agendamentos'),
      usuarios: countTable('usuarios'),
    };

    return {
      ok: integrityDetail === 'ok' && missingTables.length === 0,
      integrityDetail,
      missingTables: [...missingTables],
      tablesCount: tableRows.length,
      rowsSummary,
    };
  } finally {
    db.close();
  }
}

const SQLITE_HEADER_PREFIX = Buffer.from('SQLite format 3\0', 'ascii');
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

function inspectSqlBuffer(rawBuf: Buffer): {
  ok: boolean;
  integrityDetail: string;
  tablesCount: number;
  rowsSummary: BackupRowsSummary;
} {
  const rawSql = rawBuf.toString('utf8').replace(/^\uFEFF/, '');
  const tables = extractDumpTableNames(rawSql);
  const hasSqlStatements = /INSERT INTO/i.test(rawSql);
  const rowsSummary: BackupRowsSummary = {
    clientes: parseSqlInsertTable(rawSql, 'clientes').length,
    carros: parseSqlInsertTable(rawSql, 'carros').length,
    os: parseSqlInsertTable(rawSql, 'os').length,
    lancamentos: parseSqlInsertTable(rawSql, 'lancamentos').length,
    agendamentos: parseSqlInsertTable(rawSql, 'agendamentos').length,
    usuarios: parseSqlInsertTable(rawSql, 'usuarios').length,
  };
  const hasOperationalRows =
    rowsSummary.clientes + rowsSummary.carros + rowsSummary.os > 0 ||
    parseSqlInsertTable(rawSql, 'servicos').length > 0;
  const ok = rawBuf.length > 0 && hasSqlStatements && hasOperationalRows;
  return {
    ok,
    integrityDetail: ok ? 'sql_valido' : 'sql_sem_registros_validos',
    tablesCount: tables.length,
    rowsSummary,
  };
}

export class StarBackupManager {
  private readonly starDb: StarStudioDatabase;
  private readonly backupsDir: string;
  private readonly metaPath: string;
  private readonly onAfterRestore?: () => void;

  constructor(starDb: StarStudioDatabase, onAfterRestore?: () => void) {
    this.starDb = starDb;
    this.backupsDir = starDb.getBackupsDir();
    this.metaPath = safeJoin(this.backupsDir, META_FILENAME);
    this.onAfterRestore = onAfterRestore;
    fs.mkdirSync(this.backupsDir, { recursive: true });
  }

  private assertValidFilename(rawFilename: string): string {
    const filename = String(rawFilename ?? '').trim();
    if (
      !filename ||
      filename.startsWith('.') ||
      filename !== path.basename(filename) ||
      filename.includes('..') ||
      !BACKUP_FILENAME_RE.test(filename)
    ) {
      throw new Error('Nome de arquivo de backup inválido.');
    }
    return filename;
  }

  private resolveBackupPath(rawFilename: string): { filename: string; fullPath: string } {
    const filename = this.assertValidFilename(rawFilename);
    const fullPath = safeJoin(this.backupsDir, filename);
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
      throw new Error('Backup não encontrado.');
    }
    return { filename, fullPath };
  }

  private readMeta(): BackupMetaStore {
    try {
      if (!fs.existsSync(this.metaPath)) return {};
      const parsed = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as BackupMetaStore;
      }
      return {};
    } catch {
      return {};
    }
  }

  private writeMeta(meta: BackupMetaStore): void {
    const tmp = `${this.metaPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf8');
    fs.renameSync(tmp, this.metaPath);
  }

  private inferKind(filename: string): BackupKind {
    if (IMMUTABLE_FILES.has(filename)) return 'original_sql';
    if (filename.startsWith('auto_')) return 'auto';
    if (filename.startsWith('pre_restore_')) return 'pre_restore';
    if (filename.startsWith('imported_')) return 'imported';
    if (filename.endsWith('.sql')) return 'original_sql';
    return 'manual';
  }

  public getConfig(): BackupConfig {
    try {
      const db = this.starDb.getConnection();
      const row = db
        .prepare('SELECT value_json, updated_at FROM app_config WHERE key = ? LIMIT 1')
        .get(BACKUP_CONFIG_KEY) as { value_json?: string; updated_at?: string | null } | undefined;
      if (!row?.value_json) {
        return { ...DEFAULT_BACKUP_CONFIG };
      }
      const parsed = JSON.parse(row.value_json) as Partial<BackupConfig>;
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_BACKUP_CONFIG.enabled,
        intervalHours: clampInt(parsed.intervalHours, DEFAULT_BACKUP_CONFIG.intervalHours, 1, 168),
        keepCount: clampInt(parsed.keepCount, DEFAULT_BACKUP_CONFIG.keepCount, 3, 60),
        lastAutoBackupAt: typeof parsed.lastAutoBackupAt === 'string' ? parsed.lastAutoBackupAt : null,
        lastStatus: parsed.lastStatus === 'ok' || parsed.lastStatus === 'error' ? parsed.lastStatus : null,
        lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
        updatedAt: row.updated_at ?? null,
      };
    } catch {
      return { ...DEFAULT_BACKUP_CONFIG };
    }
  }

  public saveConfig(patch: Partial<Pick<BackupConfig, 'enabled' | 'intervalHours' | 'keepCount' | 'lastAutoBackupAt' | 'lastStatus' | 'lastError'>>): BackupConfig {
    const current = this.getConfig();
    const next: BackupConfig = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
      intervalHours:
        patch.intervalHours !== undefined
          ? clampInt(patch.intervalHours, current.intervalHours, 1, 168)
          : current.intervalHours,
      keepCount:
        patch.keepCount !== undefined
          ? clampInt(patch.keepCount, current.keepCount, 3, 60)
          : current.keepCount,
      lastAutoBackupAt:
        patch.lastAutoBackupAt !== undefined ? patch.lastAutoBackupAt : current.lastAutoBackupAt,
      lastStatus: patch.lastStatus !== undefined ? patch.lastStatus : current.lastStatus,
      lastError: patch.lastError !== undefined ? patch.lastError : current.lastError,
      updatedAt: new Date().toISOString(),
    };

    const db = this.starDb.getConnection();
    db.prepare(
      `INSERT INTO app_config (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    ).run(
      BACKUP_CONFIG_KEY,
      JSON.stringify({
        enabled: next.enabled,
        intervalHours: next.intervalHours,
        keepCount: next.keepCount,
        lastAutoBackupAt: next.lastAutoBackupAt,
        lastStatus: next.lastStatus,
        lastError: next.lastError,
      }),
      next.updatedAt
    );

    return next;
  }

  public listBackups(): BackupDashboardPayload {
    fs.mkdirSync(this.backupsDir, { recursive: true });
    const meta = this.readMeta();
    let metaDirty = false;
    const entries = fs.readdirSync(this.backupsDir);
    const items: BackupFileItem[] = [];

    for (const filename of entries) {
      if (!BACKUP_FILENAME_RE.test(filename)) continue;
      let fullPath: string;
      try {
        fullPath = safeJoin(this.backupsDir, filename);
      } catch {
        continue;
      }
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;

      const format: 'sqlite' | 'sql' = filename.toLowerCase().endsWith('.sqlite') ? 'sqlite' : 'sql';
      let entry = meta[filename];
      if (!entry) {
        let rowsSummary: BackupRowsSummary | null = null;
        let tablesCount: number | null = null;
        let lastVerifiedAt: string | null = null;
        let lastVerifyOk: boolean | null = null;
        if (format === 'sqlite') {
          try {
            const inspected = inspectSqliteFile(fullPath);
            rowsSummary = inspected.rowsSummary;
            tablesCount = inspected.tablesCount;
            lastVerifiedAt = new Date().toISOString();
            lastVerifyOk = inspected.ok;
          } catch {
            lastVerifyOk = false;
          }
        } else {
          try {
            const inspectedSql = inspectSqlBuffer(fs.readFileSync(fullPath));
            rowsSummary = inspectedSql.rowsSummary;
            tablesCount = inspectedSql.tablesCount;
            lastVerifiedAt = new Date().toISOString();
            lastVerifyOk = inspectedSql.ok;
          } catch {
            lastVerifyOk = false;
          }
        }
        entry = {
          kind: this.inferKind(filename),
          sha256: sha256File(fullPath),
          createdAt: stat.mtime.toISOString(),
          createdBy: IMMUTABLE_FILES.has(filename) ? 'Backup base original' : 'Sistema',
          note: IMMUTABLE_FILES.has(filename)
            ? 'Cópia SQL original preservada fora da pasta pública'
            : '',
          rowsSummary,
          tablesCount,
          lastVerifiedAt,
          lastVerifyOk,
        };
        meta[filename] = entry;
        metaDirty = true;
      }

      items.push({
        filename,
        kind: entry.kind,
        format,
        sizeBytes: stat.size,
        sha256: entry.sha256,
        createdAt: entry.createdAt,
        createdBy: entry.createdBy,
        note: entry.note,
        immutable: IMMUTABLE_FILES.has(filename),
        restorable: format === 'sqlite' || format === 'sql',
        rowsSummary: entry.rowsSummary,
        tablesCount: entry.tablesCount,
        lastVerifiedAt: entry.lastVerifiedAt,
        lastVerifyOk: entry.lastVerifyOk,
      });
    }

    // Remove stale metadata entries for deleted files
    const present = new Set(items.map((i) => i.filename));
    for (const key of Object.keys(meta)) {
      if (!present.has(key)) {
        delete meta[key];
        metaDirty = true;
      }
    }

    if (metaDirty) {
      this.writeMeta(meta);
    }

    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    // Active DB stats
    const sqlitePath = this.starDb.getSqlitePath();
    const walPath = `${sqlitePath}-wal`;
    const sizeBytes = fs.existsSync(sqlitePath) ? fs.statSync(sqlitePath).size : 0;
    const walBytes = fs.existsSync(walPath) ? fs.statSync(walPath).size : 0;
    const db = this.starDb.getConnection();
    const integrityRow = db.prepare('PRAGMA integrity_check;').get() as
      | { integrity_check?: string }
      | undefined;
    const tableRows = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tableRows.map((r) => r.name));
    const countLive = (table: string): number => {
      if (!tableSet.has(table)) return 0;
      const r = db.prepare(`SELECT COUNT(*) AS total FROM \`${table}\``).get() as
        | { total?: number }
        | undefined;
      return Number(r?.total ?? 0);
    };

    return {
      backups: items,
      config: this.getConfig(),
      dbStats: {
        sizeBytes,
        walBytes,
        integrity: String(integrityRow?.integrity_check ?? 'erro'),
        checkedAt: new Date().toISOString(),
        tables: tableRows.length,
        rowsSummary: {
          clientes: countLive('clientes'),
          carros: countLive('carros'),
          os: countLive('os'),
          lancamentos: countLive('lancamentos'),
          agendamentos: countLive('agendamentos'),
          usuarios: countLive('usuarios'),
        },
        backupsDirLabel: 'data/backups (área privada)',
      },
    };
  }

  public createBackup(
    kind: 'manual' | 'auto' | 'pre_restore',
    actorName: string,
    note = ''
  ): BackupFileItem {
    fs.mkdirSync(this.backupsDir, { recursive: true });
    const now = new Date();
    const suffix = crypto.randomBytes(2).toString('hex');
    const filename = `${kind}_${formatStamp(now)}_${suffix}.sqlite`;
    const finalPath = safeJoin(this.backupsDir, filename);
    const tmpPath = safeJoin(this.backupsDir, `.${filename}.tmp`);

    const db = this.starDb.getConnection();
    try {
      const escaped = tmpPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escaped}';`);

      const inspected = inspectSqliteFile(tmpPath);
      if (!inspected.ok) {
        throw new Error(
          `Snapshot falhou na verificação (${inspected.integrityDetail}).`
        );
      }

      fs.renameSync(tmpPath, finalPath);
      const stat = fs.statSync(finalPath);
      const checksum = sha256File(finalPath);
      const cleanNote = String(note ?? '').trim().slice(0, 180);

      const meta = this.readMeta();
      const entry: BackupMetaEntry = {
        kind,
        sha256: checksum,
        createdAt: now.toISOString(),
        createdBy: String(actorName || 'Administrador').trim().slice(0, 80),
        note: cleanNote,
        rowsSummary: inspected.rowsSummary,
        tablesCount: inspected.tablesCount,
        lastVerifiedAt: now.toISOString(),
        lastVerifyOk: true,
      };
      meta[filename] = entry;
      this.writeMeta(meta);

      if (kind === 'auto') {
        const cfg = this.saveConfig({
          lastAutoBackupAt: now.toISOString(),
          lastStatus: 'ok',
          lastError: null,
        });
        this.pruneAutoBackups(cfg.keepCount);
      }

      return {
        filename,
        kind,
        format: 'sqlite',
        sizeBytes: stat.size,
        sha256: checksum,
        createdAt: entry.createdAt,
        createdBy: entry.createdBy,
        note: entry.note,
        immutable: false,
        restorable: true,
        rowsSummary: entry.rowsSummary,
        tablesCount: entry.tablesCount,
        lastVerifiedAt: entry.lastVerifiedAt,
        lastVerifyOk: entry.lastVerifyOk,
      };
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
      if (kind === 'auto') {
        this.saveConfig({
          lastStatus: 'error',
          lastError: err instanceof Error ? err.message : 'Erro ao gerar backup automático.',
        });
      }
      throw err;
    }
  }

  private pruneAutoBackups(keepCount: number): void {
    const meta = this.readMeta();
    const autoFiles = fs
      .readdirSync(this.backupsDir)
      .filter((f) => f.startsWith('auto_') && BACKUP_FILENAME_RE.test(f) && f.endsWith('.sqlite'))
      .map((filename) => {
        const fullPath = safeJoin(this.backupsDir, filename);
        const createdAt = meta[filename]?.createdAt || fs.statSync(fullPath).mtime.toISOString();
        return { filename, fullPath, createdAt };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const toDelete = autoFiles.slice(Math.max(3, keepCount));
    let metaDirty = false;
    for (const item of toDelete) {
      try {
        if (fs.existsSync(item.fullPath)) fs.unlinkSync(item.fullPath);
        if (meta[item.filename]) {
          delete meta[item.filename];
          metaDirty = true;
        }
      } catch {
        // Keep moving if one file cannot be removed
      }
    }
    if (metaDirty) {
      this.writeMeta(meta);
    }
  }

  public verifyBackup(rawFilename: string): BackupIntegrityResult {
    const { filename, fullPath } = this.resolveBackupPath(rawFilename);
    const format: 'sqlite' | 'sql' = filename.toLowerCase().endsWith('.sqlite') ? 'sqlite' : 'sql';
    const stat = fs.statSync(fullPath);
    const sha256 = sha256File(fullPath);
    const meta = this.readMeta();
    const recorded = meta[filename];
    const checksumMatches = recorded?.sha256 ? recorded.sha256 === sha256 : null;
    const checkedAt = new Date().toISOString();

    let ok = false;
    let integrityDetail = '';
    let missingTables: string[] = [];
    let rowsSummary: BackupRowsSummary | null = null;
    let tablesCount: number | null = null;

    if (format === 'sqlite') {
      const inspected = inspectSqliteFile(fullPath);
      integrityDetail = inspected.integrityDetail;
      missingTables = inspected.missingTables;
      rowsSummary = inspected.rowsSummary;
      tablesCount = inspected.tablesCount;
      ok = inspected.ok && checksumMatches !== false;
    } else {
      const inspectedSql = inspectSqlBuffer(fs.readFileSync(fullPath));
      tablesCount = inspectedSql.tablesCount;
      rowsSummary = inspectedSql.rowsSummary;
      ok = stat.size > 0 && inspectedSql.ok && checksumMatches !== false;
      integrityDetail = ok ? inspectedSql.integrityDetail : 'sql_incompleto';
    }

    meta[filename] = {
      kind: recorded?.kind ?? this.inferKind(filename),
      sha256: recorded?.sha256 ?? sha256,
      createdAt: recorded?.createdAt ?? stat.mtime.toISOString(),
      createdBy: recorded?.createdBy ?? 'Sistema',
      note: recorded?.note ?? '',
      rowsSummary: rowsSummary ?? recorded?.rowsSummary ?? null,
      tablesCount: tablesCount ?? recorded?.tablesCount ?? null,
      lastVerifiedAt: checkedAt,
      lastVerifyOk: ok,
    };
    this.writeMeta(meta);

    return {
      filename,
      ok,
      format,
      sizeBytes: stat.size,
      sha256,
      checksumMatches,
      integrityDetail,
      missingTables,
      rowsSummary,
      tablesCount,
      checkedAt,
    };
  }

  private captureAdminSnapshot(actorEmail?: string, bearerToken?: string): {
    tokenHash: string | null;
    adminRow: {
      nome: string;
      email: string;
      senha: string;
      telefone: string;
      celular: string;
      dataCadastro: string | null;
    } | null;
  } {
    let tokenHash: string | null = null;
    if (bearerToken && bearerToken.trim()) {
      tokenHash = crypto.createHash('sha256').update(bearerToken.trim()).digest('hex');
    }
    let adminRow: {
      nome: string;
      email: string;
      senha: string;
      telefone: string;
      celular: string;
      dataCadastro: string | null;
    } | null = null;
    if (actorEmail) {
      try {
        const db = this.starDb.getConnection();
        const row = db
          .prepare(
            `SELECT nome, email, senha, telefone, celular, dataCadastro
             FROM usuarios
             WHERE LOWER(email) = LOWER(?) AND situacao = 1
             LIMIT 1`
          )
          .get(actorEmail.trim()) as
          | {
              nome: string;
              email: string;
              senha: string;
              telefone: string;
              celular: string;
              dataCadastro: string | null;
            }
          | undefined;
        if (row) adminRow = row;
      } catch {
        // Ignore if table not present
      }
    }
    return { tokenHash, adminRow };
  }

  private finalizeRestoredUsersAndSession(
    rawSqlBuffer: Buffer | null,
    snapshot: ReturnType<StarBackupManager['captureAdminSnapshot']>,
    actorEmail?: string
  ): boolean {
    const db = this.starDb.getConnection();

    // If SQL dump had no users imported automatically via starAuth.backupSqlPath, import from dump or keep admin
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM usuarios').get() as
      | { cnt?: number }
      | undefined;
    if (Number(countRow?.cnt ?? 0) === 0) {
      if (rawSqlBuffer) {
        const sqlText = rawSqlBuffer.toString('utf8').replace(/^\uFEFF/, '');
        const userRows = parseSqlInsertTable(sqlText, 'usuarios');
        const permRows = parseSqlInsertTable(sqlText, 'permissoes');
        if (userRows.length > 0) {
          const insPerm = db.prepare(`
            INSERT OR IGNORE INTO permissoes (idPermissao, nome, permissoes, situacao, data)
            VALUES (?, ?, '{}', ?, ?)
          `);
          for (const p of permRows) {
            const idP = Math.trunc(Number(p.idPermissao || 1));
            insPerm.run(
              idP,
              String(p.nome ?? (idP === 1 ? 'Administrador' : 'Usuário')),
              Math.trunc(Number(p.situacao ?? 1)),
              p.data ? String(p.data) : null
            );
          }
          const insUser = db.prepare(`
            INSERT OR IGNORE INTO usuarios (
              idUsuarios, nome, email, senha, telefone, celular, situacao, dataCadastro, permissoes_id, permissoes_custom, dataExpiracao
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
          `);
          for (const u of userRows) {
            const id = Math.trunc(Number(u.idUsuarios || 0));
            const email = String(u.email ?? '').trim().toLowerCase();
            const senha = String(u.senha ?? '').trim();
            if (!id || !email || !senha) continue;
            const permId = Math.trunc(Number(u.permissoes_id || 1));
            insPerm.run(permId, permId === 1 ? 'Administrador' : 'Usuário', 1, null);
            insUser.run(
              id,
              String(u.nome ?? '').trim() || 'Administrador',
              email,
              senha,
              String(u.telefone ?? '').trim(),
              String(u.celular ?? '').trim(),
              Math.trunc(Number(u.situacao ?? 1)),
              u.dataCadastro ? String(u.dataCadastro) : null,
              permId,
              u.dataExpiracao ? String(u.dataExpiracao) : null
            );
          }
        }
      }

      const afterSqlCount = Number(
        (db.prepare('SELECT COUNT(*) AS cnt FROM usuarios').get() as { cnt?: number } | undefined)
          ?.cnt ?? 0
      );
      if (afterSqlCount === 0 && snapshot.adminRow) {
        const today = new Date().toISOString().slice(0, 10);
        db.prepare(
          `INSERT OR IGNORE INTO permissoes (idPermissao, nome, permissoes, situacao, data)
           VALUES (1, 'Administrador', '{}', 1, ?)`
        ).run(today);
        db.prepare(
          `INSERT INTO usuarios (nome, email, senha, telefone, celular, situacao, dataCadastro, permissoes_id, permissoes_custom)
           VALUES (?, ?, ?, ?, ?, 1, ?, 1, '')`
        ).run(
          snapshot.adminRow.nome,
          snapshot.adminRow.email,
          snapshot.adminRow.senha,
          snapshot.adminRow.telefone || '',
          snapshot.adminRow.celular || '',
          snapshot.adminRow.dataCadastro || today
        );
      }
    }

    // Keep current admin session alive only if the same active admin exists in the restored database
    if (!snapshot.tokenHash || !actorEmail) return false;
    try {
      const existingSession = db
        .prepare('SELECT usuario_id FROM auth_sessions WHERE token_hash = ? AND expires_at > ?')
        .get(snapshot.tokenHash, Date.now()) as { usuario_id?: number } | undefined;
      if (existingSession?.usuario_id) return true;

      const restoredAdmin = db
        .prepare(
          `SELECT idUsuarios
           FROM usuarios
           WHERE LOWER(email) = LOWER(?) AND situacao = 1 AND permissoes_id = 1
           LIMIT 1`
        )
        .get(actorEmail.trim()) as { idUsuarios?: number } | undefined;

      if (!restoredAdmin?.idUsuarios) return false;
      const now = Date.now();
      db.prepare(
        `INSERT OR REPLACE INTO auth_sessions (token_hash, usuario_id, created_at, expires_at)
         VALUES (?, ?, ?, ?)`
      ).run(snapshot.tokenHash, restoredAdmin.idUsuarios, now, now + 12 * 60 * 60 * 1000);
      return true;
    } catch {
      return false;
    }
  }

  public restoreBackup(
    rawFilename: string,
    actorName: string,
    actorEmail?: string,
    bearerToken?: string
  ): {
    restoredFile: string;
    safetyBackup: BackupFileItem;
    stats: BackupRowsSummary;
    sessionPreserved: boolean;
  } {
    const { filename, fullPath } = this.resolveBackupPath(rawFilename);
    const isSqlite = filename.toLowerCase().endsWith('.sqlite');
    const isSql = filename.toLowerCase().endsWith('.sql');
    if (!isSqlite && !isSql) {
      throw new Error('A restauração aceita apenas arquivos .sqlite ou .sql verificados.');
    }

    // 1. Validate target backup integrity BEFORE altering live database
    const check = this.verifyBackup(filename);
    if (!check.ok || !check.rowsSummary) {
      throw new Error(
        `Restauração cancelada: arquivo falhou na verificação (${check.integrityDetail}).`
      );
    }

    const adminSnapshot = this.captureAdminSnapshot(actorEmail, bearerToken);

    // 2. Always capture a safety backup of the current live database first
    const safetyBackup = this.createBackup(
      'pre_restore',
      actorName,
      `Backup automático antes de restaurar ${filename}`
    );

    // 3. Atomically swap/import and reinitialize auth/portal/CMS tables
    let rawSqlBuffer: Buffer | null = null;
    if (isSqlite) {
      this.starDb.replaceLiveDatabase(fullPath);
    } else {
      rawSqlBuffer = fs.readFileSync(fullPath);
      this.starDb.importSqlDumpSafely(rawSqlBuffer, check.sha256, filename);
    }

    if (this.onAfterRestore) {
      this.onAfterRestore();
    }

    const sessionPreserved = this.finalizeRestoredUsersAndSession(
      rawSqlBuffer,
      adminSnapshot,
      actorEmail
    );

    // Read actual live stats after restore
    const liveStats = this.listBackups().dbStats.rowsSummary;

    return {
      restoredFile: filename,
      safetyBackup,
      stats: liveStats,
      sessionPreserved,
    };
  }

  public importExternalBackup(params: {
    rawBuffer: Buffer;
    originalFilename: string;
    actorName: string;
    actorEmail?: string;
    bearerToken?: string;
    note?: string;
    restoreNow: boolean;
  }): {
    importedBackup: BackupFileItem;
    restored: boolean;
    safetyBackup?: BackupFileItem;
    stats?: BackupRowsSummary;
    sessionPreserved?: boolean;
  } {
    const { rawBuffer, originalFilename, actorName, actorEmail, bearerToken, note, restoreNow } =
      params;

    if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length === 0) {
      throw new Error('O arquivo enviado está vazio.');
    }
    if (rawBuffer.length > MAX_IMPORT_BYTES) {
      throw new Error('Arquivo muito grande (limite máximo de 100 MB).');
    }

    const baseOriginal = path.basename(String(originalFilename || '').trim());
    const lowerExt = path.extname(baseOriginal).toLowerCase();
    if (lowerExt !== '.sqlite' && lowerExt !== '.sql') {
      throw new Error('Formato não suportado. Envie um arquivo .sqlite ou .sql válido.');
    }

    fs.mkdirSync(this.backupsDir, { recursive: true });
    const now = new Date();
    const suffix = crypto.randomBytes(2).toString('hex');
    const filename = `imported_${formatStamp(now)}_${suffix}${lowerExt}`;
    const finalPath = safeJoin(this.backupsDir, filename);
    const tmpPath = safeJoin(this.backupsDir, `.${filename}.tmp`);

    let rowsSummary: BackupRowsSummary;
    let tablesCount: number;

    try {
      if (lowerExt === '.sqlite') {
        if (
          rawBuffer.length < SQLITE_HEADER_PREFIX.length ||
          !rawBuffer.subarray(0, SQLITE_HEADER_PREFIX.length).equals(SQLITE_HEADER_PREFIX)
        ) {
          throw new Error('O arquivo selecionado não possui cabeçalho SQLite válido.');
        }
        fs.writeFileSync(tmpPath, rawBuffer);
        const inspected = inspectSqliteFile(tmpPath);
        if (!inspected.ok) {
          const missingText =
            inspected.missingTables.length > 0
              ? ` (tabelas ausentes: ${inspected.missingTables.join(', ')})`
              : '';
          throw new Error(
            `Arquivo SQLite inválido ou incompatível: ${inspected.integrityDetail}${missingText}.`
          );
        }
        rowsSummary = inspected.rowsSummary;
        tablesCount = inspected.tablesCount;
      } else {
        const inspectedSql = inspectSqlBuffer(rawBuffer);
        if (!inspectedSql.ok) {
          throw new Error(
            'O arquivo .sql não contém dados válidos (clientes, veículos ou OS) do Star Studio Car.'
          );
        }
        fs.writeFileSync(tmpPath, rawBuffer);
        rowsSummary = inspectedSql.rowsSummary;
        tablesCount = inspectedSql.tablesCount;
      }

      fs.renameSync(tmpPath, finalPath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }

    const stat = fs.statSync(finalPath);
    const sha256 = sha256File(finalPath);
    const cleanNote =
      String(note ?? '').trim().slice(0, 180) || `Importado manualmente (${baseOriginal})`;

    const meta = this.readMeta();
    const entry: BackupMetaEntry = {
      kind: 'imported',
      sha256,
      createdAt: now.toISOString(),
      createdBy: String(actorName || 'Administrador').trim().slice(0, 80),
      note: cleanNote,
      rowsSummary,
      tablesCount,
      lastVerifiedAt: now.toISOString(),
      lastVerifyOk: true,
    };
    meta[filename] = entry;
    this.writeMeta(meta);

    const importedBackup: BackupFileItem = {
      filename,
      kind: 'imported',
      format: lowerExt === '.sqlite' ? 'sqlite' : 'sql',
      sizeBytes: stat.size,
      sha256,
      createdAt: entry.createdAt,
      createdBy: entry.createdBy,
      note: entry.note,
      immutable: false,
      restorable: true,
      rowsSummary,
      tablesCount,
      lastVerifiedAt: entry.lastVerifiedAt,
      lastVerifyOk: true,
    };

    if (!restoreNow) {
      return { importedBackup, restored: false };
    }

    const restoredResult = this.restoreBackup(filename, actorName, actorEmail, bearerToken);
    return {
      importedBackup,
      restored: true,
      safetyBackup: restoredResult.safetyBackup,
      stats: restoredResult.stats,
      sessionPreserved: restoredResult.sessionPreserved,
    };
  }

  public getBackupDownload(rawFilename: string): {
    fullPath: string;
    filename: string;
    contentType: string;
  } {
    const { filename, fullPath } = this.resolveBackupPath(rawFilename);
    return {
      fullPath,
      filename,
      contentType: filename.toLowerCase().endsWith('.sqlite')
        ? 'application/vnd.sqlite3'
        : 'application/sql; charset=utf-8',
    };
  }

  public deleteBackup(rawFilename: string): void {
    const { filename, fullPath } = this.resolveBackupPath(rawFilename);
    if (IMMUTABLE_FILES.has(filename)) {
      throw new Error('O backup SQL original é protegido e não pode ser excluído.');
    }
    fs.unlinkSync(fullPath);
    const meta = this.readMeta();
    if (meta[filename]) {
      delete meta[filename];
      this.writeMeta(meta);
    }
  }

  public runAutoBackupIfDue(): BackupFileItem | null {
    const cfg = this.getConfig();
    if (!cfg.enabled) return null;
    const intervalMs = cfg.intervalHours * 60 * 60 * 1000;
    const lastMs = cfg.lastAutoBackupAt ? Date.parse(cfg.lastAutoBackupAt) : 0;
    if (Number.isFinite(lastMs) && lastMs > 0 && Date.now() - lastMs < intervalMs) {
      return null;
    }
    return this.createBackup('auto', 'Agendamento automático', `Backup automático (${cfg.intervalHours}h)`);
  }
}
