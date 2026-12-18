import { useEffect, useState } from 'react';
import type { DbValidationReport } from '../types';
import { downloadDbArtifact, type DbExportArtifact } from '../utils/starDbApi';
import { formatDateBR } from '../utils/whatsapp';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileCode2,
  FileJson,
  ShieldCheck,
  X,
} from 'lucide-react';

interface DbValidationModalProps {
  report: DbValidationReport | null;
  loading: boolean;
  error: string;
  onClose: () => void;
  onOpenClient: (idClientes: number) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type ReportTab = 'resumo' | 'amostra' | 'duplicados' | 'estrutura';

export function DbValidationModal({
  report,
  loading,
  error,
  onClose,
  onOpenClient,
  onNotify,
}: DbValidationModalProps) {
  const [tab, setTab] = useState<ReportTab>('resumo');
  const [downloading, setDownloading] = useState<DbExportArtifact | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleDownload = async (artifact: DbExportArtifact) => {
    setDownloading(artifact);
    try {
      const filename = await downloadDbArtifact(artifact);
      onNotify(`Download iniciado: ${filename}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao exportar arquivo.', true);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/55 p-3 backdrop-blur-[1px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Relatório de validação do banco SQL"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white text-[#111418] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#0E7A46]" />
              <h2 className="font-display text-lg font-bold tracking-tight text-[#111418]">
                Relatório de validação &amp; arquivos SQL
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#525B67]">
              Base <span className="font-mono">{report?.sourceFilename || 'star_08.12.2026.sql'}</span> ·
              integridade verificada sem alterar <span className="font-mono">idClientes</span>,{' '}
              <span className="font-mono">idOs</span> ou{' '}
              <span className="font-mono">clientes_id</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar relatório"
            className="rounded-lg p-1.5 text-[#525B67] hover:bg-[#E3E6EC]/60 hover:text-[#111418]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Export bar */}
        {report && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#E3E6EC] bg-white px-5 py-3">
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => handleDownload('desktop-sync-sql')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E7A46] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0B6338] disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              {downloading === 'desktop-sync-sql' ? 'Gerando...' : 'Sincronizar Desktop (.sql ao vivo)'}
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => handleDownload('live-sqlite')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111418] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading === 'live-sqlite' ? 'Gerando...' : 'Banco SQLite (.sqlite)'}
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => handleDownload('migration')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8] disabled:opacity-50"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              {downloading === 'migration' ? 'Gerando...' : 'Script migração'}
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => handleDownload('updated-sql')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8] disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5 text-[#9A5B13]" />
              {downloading === 'updated-sql'
                ? 'Baixando...'
                : `Dump inicial (${(report.updatedSqlBytes / (1024 * 1024)).toFixed(2)} MB)`}
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => handleDownload('backup-sql')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#525B67] hover:bg-[#F5F6F8] hover:text-[#111418] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Backup original
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => handleDownload('report-json')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#525B67] hover:bg-[#F5F6F8] hover:text-[#111418] disabled:opacity-50"
            >
              <FileJson className="h-3.5 w-3.5" />
              JSON
            </button>
          </div>
        )}

        {/* Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-2">
          {(
            [
              ['resumo', 'Checklist e resumo'],
              ['amostra', 'Ordem inicial e desempates'],
              [
                'duplicados',
                `Possíveis duplicados${report ? ` (${report.duplicates.totalGroups})` : ''}`,
              ],
              ['estrutura', `Tabelas e FKs${report ? ` (${report.foreignKeys.length})` : ''}`],
            ] as [ReportTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === id
                  ? 'bg-white text-[#111418] shadow-xs ring-1 ring-[#E3E6EC]'
                  : 'text-[#525B67] hover:text-[#111418]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {loading && (
            <div className="py-12 text-center text-sm text-[#6E7785]">
              Validando integridade do banco de dados...
            </div>
          )}

          {!loading && error && (
            <div className="rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-4 text-[#B42318]">
              {error}
            </div>
          )}

          {!loading && !error && report && tab === 'resumo' && (
            <div className="space-y-5">
              {/* Counters grid */}
              <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-lg border border-[#E3E6EC] sm:grid-cols-4 sm:divide-y-0">
                <div className="p-3.5">
                  <p className="text-[11px] text-[#6E7785]">Clientes numerados</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
                    {report.counts.clientesNumerados}/{report.counts.clientesTotal}
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                    Faixa {report.sequence.minNumero} → {report.sequence.maxNumero} (Próx. #{report.sequence.proximoNumero})
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] text-[#6E7785]">OS numeradas</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
                    {report.counts.osNumeradas}/{report.counts.osTotal}
                  </p>
                  <p className="mt-0.5 font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                    OS {String(report.osSequence.minNumero).padStart(2, '0')} → OS{' '}
                    {String(report.osSequence.maxNumero).padStart(2, '0')} ({report.counts.osOrfas} órfãs)
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] text-[#6E7785]">Próximos números</p>
                  <p className="mt-1 font-mono text-base font-bold text-[#9A5B13] tabular-nums">
                    Cad. #{report.sequence.proximoNumero} · OS {String(report.osSequence.proximoNumero).padStart(2, '0')}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#6E7785]">Sequência monotônica</p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] text-[#6E7785]">Período OS / Cadastros</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#111418] tabular-nums">
                    {report.osSequence.dateMin ? formatDateBR(report.osSequence.dateMin) : '—'}
                  </p>
                  <p className="font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                    até {report.osSequence.dateMax ? formatDateBR(report.osSequence.dateMax) : '—'}
                  </p>
                </div>
              </div>

              {/* 7-step integrity checklist */}
              <div className="divide-y divide-[#ECEFF3] overflow-hidden rounded-lg border border-[#E3E6EC]">
                {report.checks.map((chk) => (
                  <div key={chk.id} className="flex items-start gap-3 p-3.5">
                    {chk.status === 'ok' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0E7A46]" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" />
                    )}
                    <div>
                      <p className="font-semibold text-[#111418]">{chk.label}</p>
                      <p className="mt-0.5 text-[#525B67]">{chk.detail}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Backup hash */}
              <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3.5">
                <p className="font-semibold text-[#111418]">Integridade do backup original</p>
                <p className="mt-1 break-all font-mono text-[11px] text-[#525B67]">
                  SHA-256: {report.backupSha256}
                </p>
              </div>
            </div>
          )}

          {!loading && !error && report && tab === 'amostra' && (
            <div className="space-y-5">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111418]">
                  Primeiros 12 cadastros ordenados (dataCadastro ASC, idClientes ASC)
                </h3>
                <div className="mt-2.5 overflow-x-auto rounded-lg border border-[#E3E6EC]">
                  <table className="w-full min-w-[600px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] text-[#6E7785]">
                        <th className="px-3 py-2 font-medium">Nº cadastro</th>
                        <th className="px-3 py-2 font-medium">ID original</th>
                        <th className="px-3 py-2 font-medium">Cliente</th>
                        <th className="px-3 py-2 font-medium">Data cadastro</th>
                        <th className="px-3 py-2 font-medium">Ordens de serviço</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEFF3]">
                      {report.sampleMapping.map((row) => (
                        <tr key={row.idClientes} className="hover:bg-[#FAFBFD]">
                          <td className="px-3 py-2 font-mono font-bold text-[#9A5B13] tabular-nums">
                            {row.numero_cadastro}
                          </td>
                          <td className="px-3 py-2 font-mono text-[#6E7785] tabular-nums">
                            #{row.idClientes}
                          </td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenClient(row.idClientes);
                              }}
                              className="text-left font-medium text-[#111418] hover:text-[#9A5B13]"
                            >
                              {row.nomeCliente}
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-[#525B67] tabular-nums">
                            {row.dataCadastro ? formatDateBR(row.dataCadastro) : '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-[#525B67] tabular-nums">
                            {row.osNumbers && row.osNumbers.length > 0
                              ? `OS ${row.osNumbers
                                  .slice(0, 8)
                                  .map((n) => String(n.numero_os).padStart(2, '0'))
                                  .join(', ')}${
                                  row.osNumbers.length > 8 ? ` (+${row.osNumbers.length - 8})` : ''
                                }`
                              : row.osIds.length === 0
                                ? 'Sem OS'
                                : `OS ${row.osIds.slice(0, 8).join(', ')}${
                                    row.osIds.length > 8 ? ` (+${row.osIds.length - 8})` : ''
                                  }`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="font-display text-sm font-bold text-[#111418]">
                  Desempates por idClientes ({report.tieBreaks.datesWithTieBreaks} datas ·{' '}
                  {report.tieBreaks.totalTiedClients} clientes)
                </h3>
                <p className="mt-0.5 text-[#525B67]">
                  Amostra das primeiras datas com mais de um cadastro no mesmo dia, desempatadas
                  por <span className="font-mono">idClientes ASC</span>.
                </p>
                <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                  {report.tieBreaks.samples.map((tb) => (
                    <div key={tb.dataCadastro} className="rounded-lg border border-[#E3E6EC] p-3">
                      <p className="font-mono font-semibold text-[#111418] tabular-nums">
                        {/^\d{4}-\d{2}-\d{2}$/.test(tb.dataCadastro)
                          ? formatDateBR(tb.dataCadastro)
                          : tb.dataCadastro}{' '}
                        <span className="font-sans font-normal text-[#6E7785]">
                          ({tb.count} clientes)
                        </span>
                      </p>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-[#525B67]">
                        {tb.clients.map((c) => (
                          <li key={c.idClientes} className="truncate">
                            <span className="font-mono font-semibold text-[#9A5B13] tabular-nums">
                              Nº {c.numero_cadastro}
                            </span>{' '}
                            <span className="font-mono text-[#6E7785] tabular-nums">
                              (ID {c.idClientes})
                            </span>{' '}
                            {c.nomeCliente}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>

              {report.osSampleMapping && report.osSampleMapping.length > 0 && (
                <div>
                  <h3 className="font-display text-sm font-bold text-[#111418]">
                    Primeiras 12 Ordens de Serviço ordenadas (dataInicial ASC, abertura ASC, idOs ASC)
                  </h3>
                  <div className="mt-2.5 overflow-x-auto rounded-lg border border-[#E3E6EC]">
                    <table className="w-full min-w-[640px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] text-[#6E7785]">
                          <th className="px-3 py-2 font-medium">Nº OS</th>
                          <th className="px-3 py-2 font-medium">ID original</th>
                          <th className="px-3 py-2 font-medium">Data abertura</th>
                          <th className="px-3 py-2 font-medium">Cliente</th>
                          <th className="px-3 py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECEFF3]">
                        {report.osSampleMapping.map((osRow) => (
                          <tr key={osRow.idOs} className="hover:bg-[#FAFBFD]">
                            <td className="px-3 py-2 font-mono font-bold text-[#9A5B13] tabular-nums">
                              OS {String(osRow.numero_os).padStart(2, '0')}
                            </td>
                            <td className="px-3 py-2 font-mono text-[#6E7785] tabular-nums">
                              #{osRow.idOs}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-[#525B67] tabular-nums">
                              {osRow.dataInicial ? formatDateBR(osRow.dataInicial) : '—'}
                              {osRow.horaAbertura ? ` ${osRow.horaAbertura.slice(0, 5)}` : ''}
                            </td>
                            <td className="px-3 py-2">
                              <span className="mr-1.5 font-mono text-[11px] text-[#9A5B13] tabular-nums">
                                Nº {osRow.clienteNumeroCadastro}
                              </span>
                              <span className="font-medium text-[#111418]">{osRow.nomeCliente}</span>
                            </td>
                            <td className="px-3 py-2 text-[#525B67]">{osRow.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {report.osTieBreaks && report.osTieBreaks.samples.length > 0 && (
                <div>
                  <h3 className="font-display text-sm font-bold text-[#111418]">
                    Desempates de OS ({report.osTieBreaks.datesWithTieBreaks} datas ·{' '}
                    {report.osTieBreaks.totalTiedOrders} OS)
                  </h3>
                  <p className="mt-0.5 text-[#525B67]">
                    Ordens de Serviço abertas na mesma data, desempatadas por{' '}
                    <span className="font-mono">abertura ASC, idOs ASC</span>.
                  </p>
                  <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                    {report.osTieBreaks.samples.map((tb) => (
                      <div key={tb.dataInicial} className="rounded-lg border border-[#E3E6EC] p-3">
                        <p className="font-mono font-semibold text-[#111418] tabular-nums">
                          {/^\d{4}-\d{2}-\d{2}$/.test(tb.dataInicial)
                            ? formatDateBR(tb.dataInicial)
                            : tb.dataInicial}{' '}
                          <span className="font-sans font-normal text-[#6E7785]">
                            ({tb.count} OS)
                          </span>
                        </p>
                        <ul className="mt-1.5 space-y-1 text-[11px] text-[#525B67]">
                          {tb.orders.map((ord) => (
                            <li key={ord.idOs} className="truncate">
                              <span className="font-mono font-semibold text-[#9A5B13] tabular-nums">
                                OS {String(ord.numero_os).padStart(2, '0')}
                              </span>{' '}
                              <span className="font-mono text-[#6E7785] tabular-nums">
                                (ID {ord.idOs}
                                {ord.horaAbertura ? ` · ${ord.horaAbertura.slice(0, 5)}` : ''})
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {!loading && !error && report && tab === 'duplicados' && (
            <div className="space-y-4">
              <div className="rounded-lg border border-[#EBD2B0] bg-[#FBF4EB] p-3 text-[#7E490D]">
                Foram sinalizados{' '}
                <strong>{report.duplicates.totalGroups} grupo(s)</strong> envolvendo{' '}
                <strong>{report.duplicates.uniqueClientsFlagged} cadastros</strong> (CPF/CNPJ:{' '}
                {report.duplicates.byDocumento} · Telefone: {report.duplicates.byTelefone} · Nome:{' '}
                {report.duplicates.byNome} · E-mail: {report.duplicates.byEmail}).{' '}
                <strong>Nenhum registro foi excluído ou mesclado</strong>, preservando
                integralmente o histórico original.
              </div>

              {report.duplicates.groups.length === 0 ? (
                <p className="py-8 text-center text-[#6E7785]">
                  Nenhuma duplicidade possível encontrada.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {report.duplicates.groups.map((grp) => (
                    <div key={grp.id} className="rounded-lg border border-[#E3E6EC] p-3.5">
                      <p className="font-semibold text-[#111418]">
                        {grp.criterionLabel}:{' '}
                        <span className="font-mono text-[#9A5B13]">{grp.matchDisplay}</span>
                      </p>
                      <div className="mt-2 divide-y divide-[#ECEFF3]">
                        {grp.members.map((m) => (
                          <div
                            key={m.idClientes}
                            className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenClient(m.idClientes);
                              }}
                              className="text-left hover:text-[#9A5B13]"
                            >
                              <span className="font-mono font-bold text-[#9A5B13] tabular-nums">
                                Nº {m.numero_cadastro}
                              </span>{' '}
                              <span className="font-medium text-[#111418]">{m.nomeCliente}</span>{' '}
                              <span className="font-mono text-[11px] text-[#6E7785] tabular-nums">
                                (ID #{m.idClientes})
                              </span>
                            </button>
                            <span className="font-mono text-[11px] text-[#525B67] tabular-nums">
                              {m.dataCadastro ? formatDateBR(m.dataCadastro) : 'Sem data'} ·{' '}
                              {m.osCount} OS
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {!loading && !error && report && tab === 'estrutura' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {(
                  [
                    ['clientes', report.counts.clientesTotal],
                    ['os', report.counts.osTotal],
                    ['carros', report.counts.carrosTotal],
                    ['servicos_os', report.counts.servicosOs],
                    ['servicos', report.counts.servicosCatalogo],
                    ['lancamentos', report.counts.lancamentos],
                    ['produtos_os', report.counts.produtosOs],
                    ['fotos_os', report.counts.fotosOs],
                    ['anotacoes_os', report.counts.anotacoesOs],
                    ['anexos', report.counts.anexos],
                    ['agendamentos', report.counts.agendamentos],
                    ['tabelas no dump', report.counts.dumpTablesTotal],
                  ] as [string, number][]
                ).map(([name, cnt]) => (
                  <div key={name} className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3">
                    <p className="font-mono text-[11px] text-[#6E7785]">{name}</p>
                    <p className="mt-0.5 font-mono text-lg font-bold text-[#111418] tabular-nums">
                      {cnt}
                    </p>
                  </div>
                ))}
              </div>

              <div>
                <h3 className="font-display text-sm font-bold text-[#111418]">
                  Chaves estrangeiras preservadas no dump SQL ({report.foreignKeys.length})
                </h3>
                <div className="mt-2 overflow-x-auto rounded-lg border border-[#E3E6EC]">
                  <table className="w-full min-w-[560px] border-collapse text-left font-mono text-[11px]">
                    <thead>
                      <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] font-sans text-[#6E7785]">
                        <th className="px-3 py-2 font-medium">Tabela</th>
                        <th className="px-3 py-2 font-medium">Coluna</th>
                        <th className="px-3 py-2 font-medium">Referência</th>
                        <th className="px-3 py-2 font-medium">Constraint</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEFF3]">
                      {report.foreignKeys.map((fk) => (
                        <tr key={`${fk.table}-${fk.constraint}`}>
                          <td className="px-3 py-1.5 font-semibold text-[#111418]">{fk.table}</td>
                          <td className="px-3 py-1.5 text-[#525B67]">{fk.column}</td>
                          <td className="px-3 py-1.5 text-[#0E7A46]">
                            {fk.refTable}.{fk.refColumn}
                          </td>
                          <td className="px-3 py-1.5 text-[#6E7785]">{fk.constraint}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
