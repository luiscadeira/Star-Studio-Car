import { getAuthHeaders, notifyIfUnauthorized } from './authApi';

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

export async function fetchBackupsDashboard(): Promise<BackupDashboardPayload> {
  const res = await fetch('/api/db/backups', {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as { ok?: boolean; error?: string } & Partial<BackupDashboardPayload>;
  if (!res.ok || !data.ok || !data.backups || !data.config || !data.dbStats) {
    throw new Error(data.error || 'Não foi possível carregar os backups do banco.');
  }
  return {
    backups: data.backups,
    config: data.config,
    dbStats: data.dbStats,
  };
}

export async function createManualBackup(note = ''): Promise<BackupFileItem> {
  const res = await fetch('/api/db/backups', {
    method: 'POST',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ note }),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as { ok?: boolean; backup?: BackupFileItem; error?: string };
  if (!res.ok || !data.ok || !data.backup) {
    throw new Error(data.error || 'Não foi possível gerar o backup manual.');
  }
  return data.backup;
}

export async function saveBackupConfig(patch: {
  enabled: boolean;
  intervalHours: number;
  keepCount: number;
}): Promise<BackupConfig> {
  const res = await fetch('/api/db/backups/config', {
    method: 'PUT',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(patch),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as { ok?: boolean; config?: BackupConfig; error?: string };
  if (!res.ok || !data.ok || !data.config) {
    throw new Error(data.error || 'Não foi possível salvar a configuração de backup automático.');
  }
  return data.config;
}

export async function verifyBackupFile(filename: string): Promise<BackupIntegrityResult> {
  const res = await fetch('/api/db/backups/verify', {
    method: 'POST',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ filename }),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as { ok?: boolean; result?: BackupIntegrityResult; error?: string };
  if (!res.ok || !data.ok || !data.result) {
    throw new Error(data.error || 'Não foi possível verificar o backup.');
  }
  return data.result;
}

export async function restoreBackupFile(filename: string): Promise<{
  restoredFile: string;
  safetyBackup: BackupFileItem;
  stats: BackupRowsSummary;
  sessionPreserved?: boolean;
}> {
  const res = await fetch('/api/db/backups/restore', {
    method: 'POST',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ filename, confirmRestore: true }),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as {
    ok?: boolean;
    restoredFile?: string;
    safetyBackup?: BackupFileItem;
    stats?: BackupRowsSummary;
    sessionPreserved?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.restoredFile || !data.safetyBackup || !data.stats) {
    throw new Error(data.error || 'Não foi possível restaurar o backup.');
  }
  return {
    restoredFile: data.restoredFile,
    safetyBackup: data.safetyBackup,
    stats: data.stats,
    sessionPreserved: data.sessionPreserved,
  };
}

export async function importExternalBackupFile(params: {
  file: File;
  note?: string;
  restoreNow: boolean;
}): Promise<{
  importedBackup: BackupFileItem;
  restored: boolean;
  safetyBackup?: BackupFileItem;
  stats?: BackupRowsSummary;
  sessionPreserved?: boolean;
}> {
  const buffer = await params.file.arrayBuffer();
  const res = await fetch('/api/db/backups/import', {
    method: 'POST',
    headers: {
      ...getAuthHeaders(),
      'Content-Type': 'application/octet-stream',
      'X-Backup-Filename': encodeURIComponent(params.file.name),
      'X-Backup-Note': encodeURIComponent((params.note ?? '').trim()),
      'X-Restore-Now': params.restoreNow ? 'true' : 'false',
    },
    body: buffer,
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as {
    ok?: boolean;
    importedBackup?: BackupFileItem;
    restored?: boolean;
    safetyBackup?: BackupFileItem;
    stats?: BackupRowsSummary;
    sessionPreserved?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.importedBackup) {
    throw new Error(data.error || 'Não foi possível importar o arquivo de backup.');
  }
  return {
    importedBackup: data.importedBackup,
    restored: Boolean(data.restored),
    safetyBackup: data.safetyBackup,
    stats: data.stats,
    sessionPreserved: data.sessionPreserved,
  };
}

export async function downloadBackupFile(filename: string): Promise<string> {
  const res = await fetch(`/api/db/backups/${encodeURIComponent(filename)}/download`, {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  notifyIfUnauthorized(res.status);
  if (!res.ok) {
    throw new Error('Não foi possível baixar o backup selecionado.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return filename;
}

export async function deleteBackupFile(filename: string): Promise<void> {
  const res = await fetch(`/api/db/backups/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Não foi possível excluir o backup.');
  }
}
