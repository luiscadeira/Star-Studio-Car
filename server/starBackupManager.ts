import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { StarStudioDatabase } from './starDatabase.ts';

export type BackupKind = 'manual' | 'auto' | 'pre_restore' | 'original_sql';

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
        restorable: format === 'sqlite',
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
      const content = fs.readFileSync(fullPath, 'utf8');
      const hasSqlStatements = /CREATE TABLE|INSERT INTO/i.test(content);
      ok = stat.size > 0 && hasSqlStatements && checksumMatches !== false;
      integrityDetail = ok ? 'sql_valido' : 'sql_incompleto';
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

  public restoreBackup(rawFilename: string, actorName: string): {
    restoredFile: string;
    safetyBackup: BackupFileItem;
    stats: BackupRowsSummary;
  } {
    const { filename, fullPath } = this.resolveBackupPath(rawFilename);
    if (!filename.toLowerCase().endsWith('.sqlite')) {
      throw new Error('A restauração automática aceita apenas snapshots .sqlite verificados.');
    }

    // 1. Validate target backup integrity BEFORE altering live database
    const check = this.verifyBackup(filename);
    if (!check.ok || !check.rowsSummary) {
      throw new Error(
        `Restauração cancelada: arquivo falhou na verificação (${check.integrityDetail}).`
      );
    }

    // 2. Always capture a safety backup of the current live database first
    const safetyBackup = this.createBackup(
      'pre_restore',
      actorName,
      `Backup automático antes de restaurar ${filename}`
    );

    // 3. Atomically swap the live database file and reopen connection
    this.starDb.replaceLiveDatabase(fullPath);

    // 4. Re-ensure auth / portal / CMS auxiliary tables exist on older snapshots
    if (this.onAfterRestore) {
      this.onAfterRestore();
    }

    return {
      restoredFile: filename,
      safetyBackup,
      stats: check.rowsSummary,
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
