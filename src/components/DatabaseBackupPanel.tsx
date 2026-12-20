import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type BackupDashboardPayload,
  type BackupFileItem,
  type BackupKind,
  createManualBackup,
  deleteBackupFile,
  downloadBackupFile,
  fetchBackupsDashboard,
  importExternalBackupFile,
  restoreBackupFile,
  saveBackupConfig,
  verifyBackupFile,
} from '../utils/starBackupApi';

interface DatabaseBackupPanelProps {
  onNotify?: (message: string, isError?: boolean) => void;
  onDatabaseRestored?: () => Promise<void> | void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTimeBR(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function kindMeta(kind: BackupKind): { label: string; className: string } {
  switch (kind) {
    case 'manual':
      return {
        label: 'Manual',
        className: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]',
      };
    case 'auto':
      return {
        label: 'Automático',
        className: 'border-[#BBF7D0] bg-[#ECFDF5] text-[#047857]',
      };
    case 'pre_restore':
      return {
        label: 'Pré-restauração',
        className: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
      };
    case 'original_sql':
      return {
        label: 'Original SQL',
        className: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]',
      };
    case 'imported':
      return {
        label: 'Importado',
        className: 'border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]',
      };
  }
}

export function DatabaseBackupPanel({ onNotify, onDatabaseRestored }: DatabaseBackupPanelProps) {
  const [data, setData] = useState<BackupDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const [autoEnabled, setAutoEnabled] = useState(true);
  const [intervalHours, setIntervalHours] = useState(24);
  const [keepCount, setKeepCount] = useState(14);

  const [restoreTarget, setRestoreTarget] = useState<BackupFileItem | null>(null);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<BackupFileItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importRestoreNow, setImportRestoreNow] = useState(true);
  const [importing, setImporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await fetchBackupsDashboard();
      setData(payload);
      setAutoEnabled(payload.config.enabled);
      setIntervalHours(payload.config.intervalHours);
      setKeepCount(payload.config.keepCount);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao carregar backups.', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateManual = async () => {
    setCreating(true);
    try {
      const created = await createManualBackup(note);
      setNote('');
      onNotify?.(`Backup seguro criado: ${created.filename}`);
      await load();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao criar backup.', true);
    } finally {
      setCreating(false);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      await saveBackupConfig({
        enabled: autoEnabled,
        intervalHours,
        keepCount,
      });
      onNotify?.('Configuração de backup automático salva.');
      await load();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao salvar configuração.', true);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleVerify = async (file: BackupFileItem) => {
    setBusyFile(file.filename);
    try {
      const res = await verifyBackupFile(file.filename);
      if (res.ok) {
        onNotify?.(`Integridade confirmada: ${file.filename}`);
      } else {
        onNotify?.(
          `Atenção na verificação de ${file.filename}: ${res.integrityDetail}`,
          true
        );
      }
      await load();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao verificar backup.', true);
    } finally {
      setBusyFile(null);
    }
  };

  const handleDownload = async (file: BackupFileItem) => {
    setBusyFile(file.filename);
    try {
      await downloadBackupFile(file.filename);
      onNotify?.(`Download autenticado iniciado: ${file.filename}`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao baixar backup.', true);
    } finally {
      setBusyFile(null);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget || !restoreConfirmed) return;
    setRestoring(true);
    try {
      const res = await restoreBackupFile(restoreTarget.filename);
      setRestoreTarget(null);
      setRestoreConfirmed(false);
      onNotify?.(
        `Banco restaurado de ${res.restoredFile}. Cópia de segurança salva em ${res.safetyBackup.filename}.`
      );
      await load();
      await onDatabaseRestored?.();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao restaurar backup.', true);
    } finally {
      setRestoring(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteBackupFile(deleteTarget.filename);
      setDeleteTarget(null);
      onNotify?.('Backup removido com segurança.');
      await load();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao excluir backup.', true);
    } finally {
      setDeleting(false);
    }
  };

  const handleImportExternal = async () => {
    if (!importFile) return;
    setImporting(true);
    try {
      const res = await importExternalBackupFile({
        file: importFile,
        restoreNow: importRestoreNow,
      });
      setImportFile(null);
      if (importInputRef.current) {
        importInputRef.current.value = '';
      }
      if (res.restored && res.stats) {
        onNotify?.(
          `Backup importado e restaurado (${res.stats.clientes} clientes, ${res.stats.carros} veículos, ${res.stats.os} OS).`
        );
        if (res.sessionPreserved !== false) {
          await load();
          await onDatabaseRestored?.();
        }
      } else {
        onNotify?.(`Backup importado para a lista: ${res.importedBackup.filename}`);
        await load();
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao importar arquivo de backup.', true);
    } finally {
      setImporting(false);
    }
  };

  const nextAutoLabel = (() => {
    if (!autoEnabled) return 'Desativado';
    if (!data?.config.lastAutoBackupAt) return 'Na próxima checagem';
    const lastMs = Date.parse(data.config.lastAutoBackupAt);
    if (!Number.isFinite(lastMs)) return 'Agendado';
    const nextMs = lastMs + intervalHours * 60 * 60 * 1000;
    return formatDateTimeBR(new Date(nextMs).toISOString());
  })();

  return (
    <div className="space-y-5 bg-white p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111418]">
            <ShieldCheck className="h-4 w-4 text-[#0E7A46]" />
            Backups Seguros e Recuperação (Área Privada do Servidor)
          </p>
          <p className="text-xs text-[#525B67]">
            Todos os backups ficam fora da pasta pública (<code className="rounded bg-[#F3F5F8] px-1 py-0.5 text-[11px]">data/backups</code>), verificados por checksum SHA-256 e integridade SQLite. Antes de qualquer restauração, o sistema gera uma cópia de segurança automática do banco atual.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3">
          <p className="text-[11px] font-medium text-[#6B7380]">Banco ativo (SQLite)</p>
          <p className="mt-1 text-base font-bold text-[#111418]">
            {data ? formatBytes(data.dbStats.sizeBytes + data.dbStats.walBytes) : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-[#525B67]">
            {data
              ? `${data.dbStats.tables} tabelas · ${data.dbStats.rowsSummary.clientes} clientes · ${data.dbStats.rowsSummary.os} OS`
              : 'Carregando...'}
          </p>
        </div>
        <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3">
          <p className="text-[11px] font-medium text-[#6B7380]">Integridade atual</p>
          <p className="mt-1 inline-flex items-center gap-1.5 text-base font-bold text-[#0E7A46]">
            {data?.dbStats.integrity === 'ok' ? (
              <>
                <CheckCircle2 className="h-4 w-4" /> Íntegro (ok)
              </>
            ) : data ? (
              <span className="text-[#B42318]">{data.dbStats.integrity}</span>
            ) : (
              '—'
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-[#525B67]">
            Verificado em {data ? formatDateTimeBR(data.dbStats.checkedAt) : '—'}
          </p>
        </div>
        <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3">
          <p className="text-[11px] font-medium text-[#6B7380]">Backups armazenados</p>
          <p className="mt-1 text-base font-bold text-[#111418]">
            {data ? data.backups.length : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-[#525B67]">
            {data ? formatBytes(data.backups.reduce((sum, b) => sum + b.sizeBytes, 0)) : '—'} em área privada
          </p>
        </div>
        <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3">
          <p className="text-[11px] font-medium text-[#6B7380]">Próximo automático</p>
          <p className="mt-1 text-sm font-bold text-[#111418]">{nextAutoLabel}</p>
          <p className="mt-0.5 text-[11px] text-[#525B67]">
            {autoEnabled ? `A cada ${intervalHours}h · mantém ${keepCount}` : 'Agendamento pausado'}
          </p>
        </div>
      </div>

      {/* Create manual backup + Auto backup config */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-4 space-y-3">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111418]">
            <Archive className="h-3.5 w-3.5 text-[#111418]" />
            Gerar Backup Manual Agora
          </p>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={180}
            placeholder="Observação opcional (ex.: Antes de atualização mensal)"
            className="w-full rounded-lg border border-[#D4D9E2] bg-white px-3 py-2 text-xs text-[#111418] outline-none focus:border-[#111418]"
          />
          <button
            type="button"
            onClick={handleCreateManual}
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
            {creating ? 'Gerando snapshot...' : 'Criar backup verificado'}
          </button>
        </div>

        <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111418]">
              <Clock className="h-3.5 w-3.5 text-[#111418]" />
              Backup Automático Configurável
            </p>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#111418]">
              <input
                type="checkbox"
                checked={autoEnabled}
                onChange={(e) => setAutoEnabled(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#D4D9E2]"
              />
              Ativo
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[#525B67]">Intervalo</span>
              <select
                value={intervalHours}
                onChange={(e) => setIntervalHours(Number(e.target.value))}
                className="w-full rounded-lg border border-[#D4D9E2] bg-white px-2.5 py-1.5 text-xs text-[#111418] outline-none focus:border-[#111418]"
              >
                <option value={6}>A cada 6 horas</option>
                <option value={12}>A cada 12 horas</option>
                <option value={24}>Diário (24 horas)</option>
                <option value={48}>A cada 2 dias</option>
                <option value={168}>Semanal (7 dias)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[#525B67]">Manter últimos automáticos</span>
              <input
                type="number"
                min={3}
                max={60}
                value={keepCount}
                onChange={(e) => setKeepCount(Math.max(3, Math.min(60, Number(e.target.value) || 14)))}
                className="w-full rounded-lg border border-[#D4D9E2] bg-white px-2.5 py-1.5 text-xs text-[#111418] outline-none focus:border-[#111418]"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={savingConfig}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#111418] hover:bg-[#F3F5F8] disabled:opacity-60"
          >
            {savingConfig ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Salvar agendamento
          </button>
        </div>
      </div>

      {/* Import external .sqlite or .sql backup */}
      <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-4 space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111418]">
              <Upload className="h-3.5 w-3.5 text-[#9A5B13]" />
              Importar Backup Externo (.sqlite ou .sql)
            </p>
            <p className="mt-0.5 text-[11px] text-[#525B67]">
              Envie um arquivo <code className="rounded bg-[#F3F5F8] px-1">.sqlite</code> baixado anteriormente ou o dump{' '}
              <code className="rounded bg-[#F3F5F8] px-1">.sql</code> original (até 100 MB) para restaurar seus dados.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            ref={importInputRef}
            type="file"
            accept=".sqlite,.sql"
            onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            disabled={importing}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-semibold text-[#111418] hover:bg-[#F3F5F8] disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5" />
            {importFile ? 'Trocar arquivo' : 'Selecionar arquivo (.sqlite / .sql)'}
          </button>

          {importFile && (
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#E3E6EC] bg-white px-3 py-1.5 text-xs">
              <span className="truncate font-mono font-medium text-[#111418]">
                {importFile.name}
              </span>
              <span className="shrink-0 text-[11px] text-[#6B7380]">
                ({formatBytes(importFile.size)})
              </span>
              <button
                type="button"
                onClick={() => {
                  setImportFile(null);
                  if (importInputRef.current) importInputRef.current.value = '';
                }}
                className="ml-auto rounded p-0.5 text-[#6B7380] hover:bg-[#F3F5F8]"
                aria-label="Remover arquivo selecionado"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#374151]">
            <input
              type="checkbox"
              checked={importRestoreNow}
              onChange={(e) => setImportRestoreNow(e.target.checked)}
              disabled={importing}
              className="h-3.5 w-3.5 rounded border-[#D4D9E2]"
            />
            <span>
              Restaurar imediatamente após importar (gera backup de segurança prévio)
            </span>
          </label>

          <button
            type="button"
            onClick={() => void handleImportExternal()}
            disabled={!importFile || importing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#9A5B13] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7D490E] disabled:opacity-50"
          >
            {importing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            {importing
              ? 'Processando arquivo...'
              : importRestoreNow
                ? 'Importar e restaurar banco'
                : 'Importar para lista'}
          </button>
        </div>
      </div>

      {/* Backups table (responsive horizontal scroll container) */}
      <div className="overflow-hidden rounded-lg border border-[#E3E6EC]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E3E6EC] bg-[#F7F8FA] text-[11px] font-semibold uppercase tracking-wide text-[#6B7380]">
                <th className="px-3 py-2.5">Arquivo / Origem</th>
                <th className="px-3 py-2.5">Tipo</th>
                <th className="px-3 py-2.5">Data</th>
                <th className="px-3 py-2.5">Tamanho</th>
                <th className="px-3 py-2.5">Registros</th>
                <th className="px-3 py-2.5">Integridade</th>
                <th className="px-3 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF3] bg-white">
              {loading && !data ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-[#6B7380]">
                    <Loader2 className="mx-auto mb-1.5 h-4 w-4 animate-spin" />
                    Carregando backups seguros...
                  </td>
                </tr>
              ) : !data || data.backups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-[#6B7380]">
                    Nenhum backup registrado ainda. Clique em "Criar backup verificado" acima.
                  </td>
                </tr>
              ) : (
                data.backups.map((file) => {
                  const badge = kindMeta(file.kind);
                  const isBusy = busyFile === file.filename;
                  return (
                    <tr key={file.filename} className="hover:bg-[#FAFBFD]">
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-[11px] font-semibold text-[#111418] break-all">
                          {file.filename}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#6B7380]">
                          {file.note || `Criado por ${file.createdBy}`}
                        </p>
                        <p
                          className="mt-0.5 font-mono text-[10px] text-[#8A94A6]"
                          title={`SHA-256: ${file.sha256}`}
                        >
                          SHA-256: {file.sha256.slice(0, 14)}…
                        </p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[#374151]">
                        {formatDateTimeBR(file.createdAt)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[#374151]">
                        {formatBytes(file.sizeBytes)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[#374151]">
                        {file.rowsSummary
                          ? `${file.rowsSummary.clientes} cli · ${file.rowsSummary.os} OS`
                          : 'SQL base'}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {file.lastVerifyOk === true ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0E7A46]">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Ok
                          </span>
                        ) : file.lastVerifyOk === false ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B42318]">
                            <AlertTriangle className="h-3.5 w-3.5" /> Falha
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#6B7380]">Não verificado</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleVerify(file)}
                            title="Verificar integridade e SHA-256"
                            className="inline-flex items-center gap-1 rounded-md border border-[#D4D9E2] bg-white px-2 py-1 text-[11px] font-medium text-[#111418] hover:bg-[#F3F5F8] disabled:opacity-50"
                          >
                            {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}
                            Verificar
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDownload(file)}
                            title="Download autenticado"
                            className="inline-flex items-center gap-1 rounded-md border border-[#D4D9E2] bg-white px-2 py-1 text-[11px] font-medium text-[#111418] hover:bg-[#F3F5F8] disabled:opacity-50"
                          >
                            <Download className="h-3 w-3" />
                          </button>
                          {file.restorable && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRestoreTarget(file);
                                setRestoreConfirmed(false);
                              }}
                              title="Restaurar banco a partir deste snapshot"
                              className="inline-flex items-center gap-1 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-1 text-[11px] font-semibold text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Restaurar
                            </button>
                          )}
                          {!file.immutable && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setDeleteTarget(file)}
                              title="Excluir backup"
                              className="inline-flex items-center gap-1 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2 py-1 text-[11px] font-medium text-[#B42318] hover:bg-[#FEE2E2] disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore confirmation modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E3E6EC] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="inline-flex items-center gap-1.5 text-sm font-bold text-[#92400E]">
                  <AlertTriangle className="h-4 w-4" />
                  Confirmar restauração do banco
                </p>
                <p className="text-xs text-[#525B67]">
                  O banco atual será substituído pelo snapshot abaixo. Antes disso, um backup automático <span className="font-semibold">pré-restauração</span> será criado para você poder reverter se necessário.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="rounded-lg p-1 text-[#6B7380] hover:bg-[#F3F5F8]"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-3 text-xs space-y-1">
              <p className="font-mono font-semibold text-[#111418] break-all">{restoreTarget.filename}</p>
              <p className="text-[#525B67]">Criado em: {formatDateTimeBR(restoreTarget.createdAt)}</p>
              {restoreTarget.rowsSummary && (
                <p className="text-[#525B67]">
                  Conteúdo: {restoreTarget.rowsSummary.clientes} clientes, {restoreTarget.rowsSummary.carros} veículos, {restoreTarget.rowsSummary.os} OS, {restoreTarget.rowsSummary.lancamentos} lançamentos.
                </p>
              )}
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E] cursor-pointer">
              <input
                type="checkbox"
                checked={restoreConfirmed}
                onChange={(e) => setRestoreConfirmed(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5"
              />
              <span>
                Confirmo que desejo restaurar o sistema para este ponto no tempo.
              </span>
            </label>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                disabled={restoring}
                className="rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRestore()}
                disabled={!restoreConfirmed || restoring}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#B45309] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#92400E] disabled:opacity-50"
              >
                {restoring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                {restoring ? 'Restaurando...' : 'Restaurar agora'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#E3E6EC] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-bold text-[#111418]">Excluir backup?</p>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg p-1 text-[#6B7380] hover:bg-[#F3F5F8]"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#525B67]">
              O arquivo <span className="font-mono font-semibold text-[#111418] break-all">{deleteTarget.filename}</span> será removido permanentemente de <code className="rounded bg-[#F3F5F8] px-1">data/backups</code>.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#B42318] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#912018] disabled:opacity-60"
              >
                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
