import { useCallback, useEffect, useState } from 'react';
import type { DbOsDetail, StudioSettings } from '../types';
import { DEFAULT_STUDIO_SETTINGS } from '../data/defaults';
import {
  type DbApproveOrcamentoResult,
  type DbOrcamentoMetrics,
  type DbOrcamentoRow,
  aprovarOrcamento,
  deleteOrcamento,
  fetchOrcamentos,
  updateOrcamentoStatus,
} from '../utils/starModulesApi';
import { fetchDbOsDetail } from '../utils/starDbApi';
import {
  buildPublicQuoteLink,
  buildQuoteApprovedMessage,
  buildQuoteFollowUpMessage,
  buildWhatsAppUrl,
  formatBRL,
  formatDateBR,
  formatTimeBR,
} from '../utils/whatsapp';
import { OsDetailModal } from './OsDetailModal';
import {
  AlertCircle,
  ArrowRight,
  Ban,
  CalendarClock,
  Car,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  ExternalLink,
  Link2,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';

interface OrcamentosListTabProps {
  canCreateEdit: boolean;
  canDelete: boolean;
  canViewFinance: boolean;
  canViewOs: boolean;
  settings?: StudioSettings;
  refreshSignal: number;
  onEditQuote: (orc: DbOrcamentoRow) => void;
  onNewQuote: () => void;
  onApprovedSuccess: (result: DbApproveOrcamentoResult) => void;
  onOpenDbOsInEditor: (os: DbOsDetail) => void;
  onNavigateToOs?: () => void;
  onDataChanged?: () => void;
  onNotify: (message: string, isError?: boolean) => void;
}

type StatusFilter = 'todos' | 'pendente' | 'ajuste' | 'vencendo' | 'aprovado' | 'recusado';

function isQuoteExpired(orc: DbOrcamentoRow): boolean {
  if (orc.status !== 'pendente' || !orc.data_validade) return false;
  const today = new Date().toISOString().slice(0, 10);
  return orc.data_validade.slice(0, 10) < today;
}

export function OrcamentosListTab({
  canCreateEdit,
  canDelete,
  canViewFinance,
  canViewOs,
  settings = DEFAULT_STUDIO_SETTINGS,
  refreshSignal,
  onEditQuote,
  onNewQuote,
  onApprovedSuccess,
  onOpenDbOsInEditor,
  onNavigateToOs,
  onDataChanged,
  onNotify,
}: OrcamentosListTabProps) {
  const [items, setItems] = useState<DbOrcamentoRow[]>([]);
  const [metrics, setMetrics] = useState<DbOrcamentoMetrics>({
    total: 0,
    pendentes: 0,
    aprovados: 0,
    recusados: 0,
    vencendoOuVencidos: 0,
    ajustesSolicitados: 0,
    valorPendente: 0,
    valorAprovado: 0,
    valorTotal: 0,
    taxaAprovacao: 0,
    proximoNumero: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todos');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [rejectTarget, setRejectTarget] = useState<DbOrcamentoRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [lastApproved, setLastApproved] = useState<DbApproveOrcamentoResult | null>(null);

  // OS Detail modal
  const [selectedOsId, setSelectedOsId] = useState<number | null>(null);
  const [osDetail, setOsDetail] = useState<DbOsDetail | null>(null);
  const [osLoading, setOsLoading] = useState(false);
  const [osError, setOsError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchOrcamentos({
        search,
        status: statusFilter,
        dir: sortDir,
      });
      setItems(res.orcamentos);
      setMetrics(res.metrics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao listar orçamentos.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, sortDir]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const handleOpenOs = useCallback(async (idOs: number) => {
    setSelectedOsId(idOs);
    setOsDetail(null);
    setOsError('');
    setOsLoading(true);
    try {
      const detail = await fetchDbOsDetail(idOs);
      setOsDetail(detail);
    } catch (err) {
      setOsError(err instanceof Error ? err.message : 'Não foi possível carregar a OS.');
    } finally {
      setOsLoading(false);
    }
  }, []);

  const handleApprove = async (orc: DbOrcamentoRow) => {
    if (busyId !== null) return;
    setBusyId(orc.idOrcamento);
    try {
      const res = await aprovarOrcamento(orc.idOrcamento, 'Aberto');
      setLastApproved(res);
      const osCode = `OS ${String(res.numero_os).padStart(2, '0')}`;
      onNotify(
        `Orçamento ORC-${String(orc.numero_orcamento).padStart(2, '0')} aprovado! ${osCode} criada.`
      );
      onApprovedSuccess(res);
      onDataChanged?.();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao aprovar orçamento.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || busyId !== null) return;
    setBusyId(rejectTarget.idOrcamento);
    try {
      await updateOrcamentoStatus(rejectTarget.idOrcamento, 'recusado', rejectReason.trim());
      onNotify(`ORC-${String(rejectTarget.numero_orcamento).padStart(2, '0')} marcado como recusado.`);
      setRejectTarget(null);
      setRejectReason('');
      onDataChanged?.();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao recusar orçamento.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleReopen = async (orc: DbOrcamentoRow) => {
    if (busyId !== null) return;
    setBusyId(orc.idOrcamento);
    try {
      await updateOrcamentoStatus(orc.idOrcamento, 'pendente', '');
      onNotify(`ORC-${String(orc.numero_orcamento).padStart(2, '0')} reaberto para negociação.`);
      onDataChanged?.();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao reabrir orçamento.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveAdjustment = async (orc: DbOrcamentoRow) => {
    if (busyId !== null) return;
    setBusyId(orc.idOrcamento);
    try {
      await updateOrcamentoStatus(orc.idOrcamento, 'resolver_ajuste');
      onNotify(
        `Solicitação de ajuste de ORC-${String(orc.numero_orcamento).padStart(2, '0')} marcada como atendida.`
      );
      onDataChanged?.();
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar ajuste.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (orc: DbOrcamentoRow) => {
    if (busyId !== null) return;
    setBusyId(orc.idOrcamento);
    try {
      await deleteOrcamento(orc.idOrcamento);
      setConfirmDeleteId(null);
      onNotify(`ORC-${String(orc.numero_orcamento).padStart(2, '0')} excluído.`);
      onDataChanged?.();
      await load();
    } catch (err) {
      setConfirmDeleteId(null);
      onNotify(err instanceof Error ? err.message : 'Não foi possível excluir o orçamento.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyPublicLink = async (orc: DbOrcamentoRow) => {
    const link = buildPublicQuoteLink(orc.public_token);
    if (!link) {
      onNotify('Link público indisponível para este orçamento.', true);
      return;
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(link);
      } else {
        const ta = document.createElement('textarea');
        ta.value = link;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      onNotify(`Link de aprovação de ORC-${String(orc.numero_orcamento).padStart(2, '0')} copiado!`);
    } catch {
      onNotify('Não foi possível copiar o link.', true);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4">
          <p className="text-xs font-medium text-[#6E7785]">Total de orçamentos</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#111418] tabular-nums">
            {metrics.total}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-[#9A5B13] tabular-nums">
            Próx. ORC-{String(metrics.proximoNumero).padStart(2, '0')}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#6E7785]">Aguardando resposta</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#9A5B13] tabular-nums">
            {metrics.pendentes}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-[#525B67] tabular-nums">
            {canViewFinance ? formatBRL(metrics.valorPendente) : 'Pendentes de aprovação'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#6E7785]">Aprovados (Viraram OS)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0E7A46] tabular-nums">
            {metrics.aprovados}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-[#0E7A46] tabular-nums">
            {canViewFinance
              ? `${formatBRL(metrics.valorAprovado)} · Taxa ${metrics.taxaAprovacao}%`
              : `Taxa de aprovação ${metrics.taxaAprovacao}%`}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#6E7785]">Não aprovados / Recusados</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#B42318] tabular-nums">
            {metrics.recusados}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E7785]">Podem ser reabertos</p>
        </div>
      </div>

      {/* Approval Confirmation Banner */}
      {lastApproved && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#B7DFC9] bg-[#E7F3EC] px-4 py-3 text-xs text-[#0E7A46]">
          <div className="flex flex-wrap items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              <strong>
                ORC-{String(lastApproved.orcamento.numero_orcamento).padStart(2, '0')} aprovado!
              </strong>{' '}
              Gerou a{' '}
              <strong className="font-mono">
                OS {String(lastApproved.numero_os).padStart(2, '0')}
              </strong>{' '}
              · Cliente{' '}
              <strong className="font-mono">#{lastApproved.clienteNumeroCadastro}</strong>{' '}
              {lastApproved.clientCreated ? '(novo cadastro criado)' : '(vinculado)'}
              {lastApproved.vehicleCreated ? ' · Veículo cadastrado no banco' : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {canViewOs && (
              <button
                type="button"
                onClick={() => void handleOpenOs(lastApproved.idOs)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0E7A46] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B6338]"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                Ver OS {String(lastApproved.numero_os).padStart(2, '0')}
              </button>
            )}
            {onNavigateToOs && canViewOs && (
              <button
                type="button"
                onClick={onNavigateToOs}
                className="inline-flex items-center gap-1 rounded-lg border border-[#0E7A46]/30 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0E7A46] hover:bg-[#FAFBFD]"
              >
                Ir para OS
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setLastApproved(null)}
              className="text-xs font-medium text-[#0E7A46] underline"
            >
              Dispensar
            </button>
          </div>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por ORC-XX, cliente, telefone, placa, veículo ou serviço..."
            className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg bg-[#F0F2F5] p-0.5 text-xs">
            {(
              [
                ['todos', `Todos (${metrics.total})`],
                ['pendente', `Pendentes (${metrics.pendentes})`],
                ['ajuste', `Ajustes (${metrics.ajustesSolicitados ?? 0})`],
                ['vencendo', `Vencendo (${metrics.vencendoOuVencidos ?? 0})`],
                ['aprovado', `Aprovados (${metrics.aprovados})`],
                ['recusado', `Recusados (${metrics.recusados})`],
              ] as [StatusFilter, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                  statusFilter === val
                    ? 'bg-white text-[#111418] shadow-xs'
                    : val === 'ajuste' && (metrics.ajustesSolicitados ?? 0) > 0
                      ? 'bg-[#FBF4EB] font-semibold text-[#9A5B13] hover:bg-[#F5E6D3]'
                      : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-medium text-[#525B67] hover:bg-[#F7F8FA] hover:text-[#111418]"
          >
            {sortDir === 'desc' ? 'Mais recentes' : 'Mais antigos'}
          </button>

          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-medium text-[#525B67] hover:bg-[#F7F8FA] hover:text-[#111418]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {canCreateEdit && (
            <button
              type="button"
              onClick={onNewQuote}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white hover:bg-[#232932]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Novo orçamento</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* List Table */}
      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#ECEFF3] bg-[#FAFBFD] text-[11px] text-[#6E7785]">
                <th className="px-4 py-2.5 font-medium">Orçamento</th>
                <th className="px-4 py-2.5 font-medium">Cliente</th>
                <th className="px-4 py-2.5 font-medium">Veículo</th>
                <th className="px-4 py-2.5 font-medium">Serviços</th>
                {canViewFinance && <th className="px-4 py-2.5 text-right font-medium">Valores</th>}
                <th className="px-4 py-2.5 font-medium">Status / OS</th>
                <th className="px-4 py-2.5 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF3]">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={canViewFinance ? 7 : 6} className="px-4 py-12 text-center text-[#6E7785]">
                    Carregando orçamentos do banco SQL...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={canViewFinance ? 7 : 6} className="px-4 py-12 text-center text-[#6E7785]">
                    Nenhum orçamento encontrado para o filtro selecionado.
                  </td>
                </tr>
              ) : (
                items.map((orc) => {
                  const expired = isQuoteExpired(orc);
                  const isBusy = busyId === orc.idOrcamento;
                  const isConfirmDel = confirmDeleteId === orc.idOrcamento;
                  const orcCode = `ORC-${String(orc.numero_orcamento).padStart(2, '0')}`;
                  const osCode = orc.numero_os
                    ? `OS ${String(orc.numero_os).padStart(2, '0')}`
                    : orc.os_id
                      ? `OS #${orc.os_id}`
                      : '';

                  return (
                    <tr key={orc.idOrcamento} className="transition-colors hover:bg-[#FAFBFD]">
                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        <p className="font-mono font-bold text-[#111418] tabular-nums">{orcCode}</p>
                        <p className="mt-0.5 font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                          {orc.data_emissao ? formatDateBR(orc.data_emissao) : '—'}
                        </p>
                        {orc.data_validade && (
                          <p
                            className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                              expired ? 'font-semibold text-[#B42318]' : 'text-[#6E7785]'
                            }`}
                          >
                            {expired ? 'Vencido em ' : 'Vál. '}
                            {formatDateBR(orc.data_validade)}
                          </p>
                        )}
                        {orc.data_prevista && (
                          <p className="mt-1 inline-flex items-center gap-1 rounded bg-[#F0F2F5] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#111418]">
                            <CalendarClock className="h-2.5 w-2.5 text-[#9A5B13]" />
                            {formatDateBR(orc.data_prevista)}
                            {orc.hora_prevista ? ` ${formatTimeBR(orc.hora_prevista)}` : ''}
                          </p>
                        )}
                      </td>

                      <td className="max-w-[220px] px-4 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          {orc.clienteNumeroCadastro ? (
                            <span
                              title="Cliente já cadastrado no banco"
                              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#F0F2F5] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#111418] tabular-nums"
                            >
                              <UserCheck className="h-2.5 w-2.5 text-[#0E7A46]" />
                              #{orc.clienteNumeroCadastro}
                            </span>
                          ) : (
                            <span
                              title="Será cadastrado automaticamente ao aprovar"
                              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#FBF4EB] px-1.5 py-0.5 text-[10px] font-semibold text-[#9A5B13]"
                            >
                              <UserPlus className="h-2.5 w-2.5" />
                              Novo
                            </span>
                          )}
                          <span className="truncate font-semibold text-[#111418]">
                            {orc.cliente_nome}
                          </span>
                        </div>
                        {orc.cliente_telefone && (
                          <p className="mt-0.5 font-mono text-[10.5px] text-[#525B67] tabular-nums">
                            {orc.cliente_telefone}
                          </p>
                        )}
                        {orc.cliente_comentario && (
                          <div
                            title={orc.cliente_comentario}
                            className={`mt-1.5 rounded-md border px-2 py-1 text-[10.5px] leading-snug ${
                              orc.cliente_ajuste_em && orc.status === 'pendente'
                                ? 'border-[#EBD2B0] bg-[#FFFBEB] text-[#7E490D]'
                                : 'border-[#E3E6EC] bg-[#FAFBFD] text-[#525B67]'
                            }`}
                          >
                            <div className="flex items-start gap-1">
                              <MessageSquare className="mt-0.5 h-3 w-3 shrink-0 text-[#9A5B13]" />
                              <span className="line-clamp-3 break-words">
                                {orc.cliente_comentario}
                              </span>
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="max-w-[200px] px-4 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <Car className="h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                          <span className="truncate font-medium text-[#111418]">
                            {[orc.veiculo_montadora, orc.veiculo_modelo].filter(Boolean).join(' ') ||
                              'Não informado'}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#6E7785]">
                          {orc.veiculo_placa && (
                            <span className="font-mono font-semibold text-[#111418] uppercase">
                              {orc.veiculo_placa}
                            </span>
                          )}
                          {orc.veiculo_cor && <span>· {orc.veiculo_cor}</span>}
                          {!orc.idCarros && (orc.veiculo_modelo || orc.veiculo_placa) && (
                            <span className="rounded bg-[#FBF4EB] px-1.5 py-0.5 text-[10.5px] font-medium text-[#9A5B13]">
                              Novo veículo
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="max-w-[220px] px-4 py-3 align-top">
                        {orc.servicos.length === 0 ? (
                          <span className="text-[#8A94A3]">Sem serviços</span>
                        ) : (
                          <div className="space-y-0.5">
                            <p className="truncate font-medium text-[#111418]">
                              {orc.servicos[0].quantidade > 1 ? `${orc.servicos[0].quantidade}x ` : ''}
                              {orc.servicos[0].nome}
                            </p>
                            {orc.servicos.length > 1 && (
                              <p className="text-[10.5px] text-[#6E7785]">
                                +{orc.servicos.length - 1}{' '}
                                {orc.servicos.length - 1 === 1 ? 'outro serviço' : 'outros serviços'}
                              </p>
                            )}
                          </div>
                        )}
                      </td>

                      {canViewFinance && (
                        <td className="whitespace-nowrap px-4 py-3 text-right align-top font-mono tabular-nums">
                          <p className="font-bold text-[#0E7A46]">
                            Pix {formatBRL(orc.valor_pix)}
                          </p>
                          <p className="text-[10.5px] text-[#525B67]">
                            Cartão {formatBRL(orc.valor_cartao)}
                          </p>
                        </td>
                      )}

                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        {orc.status === 'aprovado' ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#B7DFC9] bg-[#E7F3EC] px-2 py-0.5 text-[10.5px] font-semibold text-[#0E7A46]">
                              <CheckCircle2 className="h-3 w-3" />
                              {orc.cliente_aprovou_em ? 'Aprovado online' : 'Aprovado'}
                            </span>
                            {orc.os_id && (
                              <div>
                                <button
                                  type="button"
                                  disabled={!canViewOs}
                                  onClick={() => canViewOs && void handleOpenOs(orc.os_id!)}
                                  className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#9A5B13] hover:underline disabled:cursor-default disabled:no-underline"
                                >
                                  <span>{osCode}</span>
                                  {canViewOs && <ExternalLink className="h-3 w-3" />}
                                </button>
                              </div>
                            )}
                            {orc.agendamento_id && (
                              <p className="font-mono text-[10px] text-[#0E7A46]">
                                Agenda #{orc.agendamento_id}
                              </p>
                            )}
                          </div>
                        ) : orc.status === 'recusado' ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#F8C2C2] bg-[#FEE2E2] px-2 py-0.5 text-[10.5px] font-semibold text-[#B42318]">
                              <Ban className="h-3 w-3" />
                              Recusado
                            </span>
                            {orc.motivo_recusa && (
                              <p
                                title={orc.motivo_recusa}
                                className="max-w-[150px] truncate text-[10px] text-[#6E7785]"
                              >
                                {orc.motivo_recusa}
                              </p>
                            )}
                          </div>
                        ) : orc.cliente_ajuste_em ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#E6B87A] bg-[#FEF3C7] px-2 py-0.5 text-[10.5px] font-bold text-[#92400E]">
                              <MessageSquare className="h-3 w-3" />
                              Ajuste solicitado
                            </span>
                            <p className="font-mono text-[10px] text-[#7E490D]">
                              {formatDateBR(orc.cliente_ajuste_em.slice(0, 10))}
                              {orc.cliente_ajuste_em.length >= 16
                                ? ` ${orc.cliente_ajuste_em.slice(11, 16)}`
                                : ''}
                            </p>
                            {canCreateEdit && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleResolveAdjustment(orc)}
                                className="inline-flex items-center gap-1 rounded border border-[#EBD2B0] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#9A5B13] hover:bg-[#FBF4EB]"
                              >
                                <CheckCircle2 className="h-2.5 w-2.5" />
                                Marcar atendido
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#EBD2B0] bg-[#FBF4EB] px-2 py-0.5 text-[10.5px] font-semibold text-[#9A5B13]">
                            <Clock className="h-3 w-3" />
                            Pendente
                          </span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-right align-top">
                        {isConfirmDel ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(orc)}
                              className="rounded-md bg-[#B42318] px-2 py-1 text-[10.5px] font-semibold text-white hover:opacity-90"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-[#DCE0E6] bg-white px-2 py-1 text-[10.5px] text-[#525B67]"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onEditQuote(orc)}
                              title="Abrir no editor rápido"
                              className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E6] bg-white px-2 py-1 text-[11px] font-medium text-[#111418] hover:bg-[#F3F5F8]"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>Abrir</span>
                            </button>

                            {orc.public_token && (
                              <button
                                type="button"
                                onClick={() => void handleCopyPublicLink(orc)}
                                title="Copiar link de aprovação online do cliente"
                                className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E6] bg-white px-2 py-1 text-[11px] font-medium text-[#525B67] hover:bg-[#F3F5F8] hover:text-[#111418]"
                              >
                                <Link2 className="h-3 w-3" />
                                <span>Link</span>
                              </button>
                            )}

                            {orc.status === 'pendente' && (
                              <a
                                href={buildWhatsAppUrl(
                                  orc.cliente_telefone,
                                  buildQuoteFollowUpMessage({
                                    numeroOrcamento: orc.numero_orcamento,
                                    customerName: orc.cliente_nome,
                                    vehicleModel: orc.veiculo_modelo,
                                    plate: orc.veiculo_placa,
                                    validadeIso: orc.data_validade,
                                    valorTotal: orc.valor_total,
                                    publicToken: orc.public_token,
                                    settings,
                                  })
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Enviar follow-up com link no WhatsApp"
                                className="inline-flex items-center gap-1 rounded-md border border-[#B7DFC9] bg-[#E7F3EC] px-2 py-1 text-[11px] font-semibold text-[#0E7A46] hover:bg-[#D4ECD9]"
                              >
                                <Send className="h-3 w-3" />
                                <span>WhatsApp</span>
                              </a>
                            )}

                            {orc.status === 'aprovado' && (
                              <a
                                href={buildWhatsAppUrl(
                                  orc.cliente_telefone,
                                  buildQuoteApprovedMessage({
                                    numeroOrcamento: orc.numero_orcamento,
                                    numeroOs: orc.numero_os,
                                    customerName: orc.cliente_nome,
                                    vehicleModel: orc.veiculo_modelo,
                                    plate: orc.veiculo_placa,
                                    valorTotal: orc.valor_total,
                                    dataPrevistaIso: orc.data_prevista,
                                    horaPrevista: orc.hora_prevista,
                                    settings,
                                  })
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Confirmar aprovação do orçamento no WhatsApp"
                                className="inline-flex items-center gap-1 rounded-md border border-[#B7DFC9] bg-[#E7F3EC] px-2 py-1 text-[11px] font-semibold text-[#0E7A46] hover:bg-[#D4ECD9]"
                              >
                                <Send className="h-3 w-3" />
                                <span>Aprovação</span>
                              </a>
                            )}

                            {orc.status !== 'aprovado' && canCreateEdit && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleApprove(orc)}
                                title="Aprovar orçamento e gerar Cliente, Veículo, Serviços e OS"
                                className="inline-flex items-center gap-1 rounded-md bg-[#0E7A46] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0B6338] disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>{isBusy ? 'Gerando...' : 'Aprovar → OS'}</span>
                              </button>
                            )}

                            {orc.status === 'pendente' && canCreateEdit && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setRejectTarget(orc);
                                  setRejectReason('');
                                }}
                                title="Marcar como não aprovado"
                                className="inline-flex items-center gap-1 rounded-md border border-[#F8C2C2] bg-white px-2 py-1 text-[11px] font-medium text-[#B42318] hover:bg-[#FEE2E2]"
                              >
                                <Ban className="h-3 w-3" />
                                <span>Recusar</span>
                              </button>
                            )}

                            {orc.status === 'recusado' && canCreateEdit && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleReopen(orc)}
                                title="Reabrir orçamento para Pendente"
                                className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E6] bg-white px-2 py-1 text-[11px] font-medium text-[#525B67] hover:bg-[#F3F5F8]"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Reabrir</span>
                              </button>
                            )}

                            {orc.status === 'aprovado' && orc.os_id && canViewOs && (
                              <button
                                type="button"
                                onClick={() => void handleOpenOs(orc.os_id!)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#EBD2B0] bg-[#FBF4EB] px-2.5 py-1 text-[11px] font-semibold text-[#9A5B13] hover:bg-[#F5E6D3]"
                              >
                                <ClipboardList className="h-3 w-3" />
                                <span>Ver {osCode}</span>
                              </button>
                            )}

                            {canDelete && orc.status !== 'aprovado' && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(orc.idOrcamento)}
                                title="Excluir orçamento"
                                className="rounded-md p-1 text-[#525B67] hover:bg-[#FEE2E2] hover:text-[#B42318]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setRejectTarget(null)}
        >
          <form
            onSubmit={(e) => void handleRejectSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-[#DCE0E6] bg-white p-5 shadow-xl"
          >
            <h3 className="text-sm font-bold text-[#111418]">
              Recusar ORC-{String(rejectTarget.numero_orcamento).padStart(2, '0')}
            </h3>
            <p className="mt-1 text-xs text-[#525B67]">
              Cliente: <strong>{rejectTarget.cliente_nome}</strong>
            </p>
            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-medium text-[#525B67]">
                Motivo da não aprovação (opcional)
              </label>
              <input
                type="text"
                maxLength={250}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ex.: Cliente achou valor alto, vai pensar, vendeu o carro..."
                className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] hover:bg-[#F3F5F8]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyId !== null}
                className="h-9 rounded-lg bg-[#B42318] px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                Confirmar recusa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* OS Detail Modal */}
      {selectedOsId !== null && (
        <OsDetailModal
          os={osDetail}
          loading={osLoading}
          error={osError}
          canViewFinance={canViewFinance}
          settings={settings}
          onClose={() => setSelectedOsId(null)}
          onOpenInEditor={(detail) => {
            setSelectedOsId(null);
            onOpenDbOsInEditor(detail);
          }}
        />
      )}
    </div>
  );
}
