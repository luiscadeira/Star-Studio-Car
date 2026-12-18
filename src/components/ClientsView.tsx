import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Appointment,
  DbClientDetail,
  DbClientListItem,
  DbClientsMetrics,
  DbOsDetail,
  DbValidationReport,
  StudioSettings,
} from '../types';
import {
  type DbClientFilter,
  type DbClientSort,
  deleteDbClient,
  fetchDbClientDetail,
  fetchDbClients,
  fetchDbOsDetail,
  fetchDbValidationReport,
} from '../utils/starDbApi';
import {
  buildReturnReminderMessage,
  buildWhatsAppUrl,
  formatBRL,
  formatDateBR,
} from '../utils/whatsapp';
import { ClientDetailModal } from './ClientDetailModal';
import { OsDetailModal } from './OsDetailModal';
import { DbValidationModal } from './DbValidationModal';
import { NewClientModal } from './NewClientModal';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Edit3,
  Plus,
  Search,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';

interface ClientsViewProps {
  appointments: Appointment[];
  settings: StudioSettings;
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canViewFinance?: boolean;
  canExportSql?: boolean;
  canUseEditor?: boolean;
  canViewOs?: boolean;
  onCreateForClient: (prefill: {
    customerName: string;
    customerPhone: string;
    vehicleModel: string;
    vehicleColor: string;
    vehiclePlate: string;
  }) => void;
  onOpenAppointment: (apt: Appointment) => void;
  onOpenDbOsInEditor: (os: DbOsDetail) => void;
  onCopyText: (text: string, label: string) => void;
  onNotify: (message: string, isError?: boolean) => void;
  onDbTotalChange?: (total: number) => void;
}

const DEFAULT_METRICS: DbClientsMetrics = {
  total: 0,
  withOs: 0,
  withoutOs: 0,
  recurring: 0,
  duplicates: 0,
  dueForReturn: 0,
  totalOs: 0,
  totalVehicles: 0,
  nextNumber: 1,
};

const PAGE_SIZE = 30;

export function ClientsView({
  settings,
  canCreateEdit = true,
  canDelete = true,
  canViewFinance = true,
  canExportSql = true,
  canUseEditor = true,
  canViewOs = true,
  onCreateForClient,
  onOpenDbOsInEditor,
  onCopyText,
  onNotify,
  onDbTotalChange,
}: ClientsViewProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState<DbClientFilter>('todos');
  const [sort, setSort] = useState<DbClientSort>('numero');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [clients, setClients] = useState<DbClientListItem[]>([]);
  const [metrics, setMetrics] = useState<DbClientsMetrics>(DEFAULT_METRICS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Client detail drawer state
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [clientDetail, setClientDetail] = useState<DbClientDetail | null>(null);
  const [clientLoading, setClientLoading] = useState(false);
  const [clientError, setClientError] = useState('');
  const [clientEditMode, setClientEditMode] = useState(false);

  // Individual OS detail modal state
  const [selectedOsId, setSelectedOsId] = useState<number | null>(null);
  const [osDetail, setOsDetail] = useState<DbOsDetail | null>(null);
  const [osLoading, setOsLoading] = useState(false);
  const [osError, setOsError] = useState('');

  // Validation & SQL export modal state
  const [reportOpen, setReportOpen] = useState(false);
  const [report, setReport] = useState<DbValidationReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');

  // New client modal state
  const [newClientOpen, setNewClientOpen] = useState(false);

  const onDbTotalChangeRef = useRef(onDbTotalChange);
  useEffect(() => {
    onDbTotalChangeRef.current = onDbTotalChange;
  }, [onDbTotalChange]);

  const reloadRequestIdRef = useRef(0);

  // Debounce search query slightly for crisp responsiveness
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search);
      setVisibleCount(PAGE_SIZE);
    }, 180);
    return () => window.clearTimeout(t);
  }, [search]);

  const reloadClients = useCallback(async () => {
    const reqId = ++reloadRequestIdRef.current;
    setLoading(true);
    setLoadError('');
    try {
      const data = await fetchDbClients({
        search: debouncedSearch,
        filter,
        sort,
        dir,
      });
      if (reqId !== reloadRequestIdRef.current) return;
      setClients(data.clients);
      setMetrics(data.metrics);
      onDbTotalChangeRef.current?.(data.metrics.total);
    } catch (err) {
      if (reqId !== reloadRequestIdRef.current) return;
      setLoadError(
        err instanceof Error ? err.message : 'Erro ao consultar o banco SQL de clientes.'
      );
    } finally {
      if (reqId === reloadRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [debouncedSearch, filter, sort, dir]);

  useEffect(() => {
    void reloadClients();
  }, [reloadClients]);

  const openClient = useCallback(async (idClientes: number, editMode = false) => {
    setSelectedClientId(idClientes);
    setClientEditMode(editMode);
    setClientLoading(true);
    setClientError('');
    try {
      const detail = await fetchDbClientDetail(idClientes);
      setClientDetail(detail);
    } catch (err) {
      setClientDetail(null);
      setClientError(
        err instanceof Error ? err.message : 'Erro ao carregar histórico do cliente.'
      );
    } finally {
      setClientLoading(false);
    }
  }, []);

  const openOs = useCallback(async (idOs: number) => {
    setSelectedOsId(idOs);
    setOsLoading(true);
    setOsError('');
    try {
      const detail = await fetchDbOsDetail(idOs);
      setOsDetail(detail);
    } catch (err) {
      setOsDetail(null);
      setOsError(err instanceof Error ? err.message : 'Erro ao carregar OS.');
    } finally {
      setOsLoading(false);
    }
  }, []);

  const openReport = useCallback(async () => {
    setReportOpen(true);
    setReportLoading(true);
    setReportError('');
    try {
      const r = await fetchDbValidationReport();
      setReport(r);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Erro ao carregar relatório.');
    } finally {
      setReportLoading(false);
    }
  }, []);

  const handleSortClick = (field: DbClientSort) => {
    if (sort === field) {
      setDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(field);
      setDir(
        field === 'numero' || field === 'data' || field === 'os' || field === 'ultima_os'
          ? 'desc'
          : 'asc'
      );
    }
    setVisibleCount(PAGE_SIZE);
  };

  const renderSortIcon = (field: DbClientSort) => {
    if (sort !== field) {
      return <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />;
    }
    return dir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#9A5B13]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#9A5B13]" aria-hidden="true" />
    );
  };

  const handleDeleteClient = async (idClientes: number) => {
    try {
      const result = await deleteDbClient(idClientes);
      setSelectedClientId(null);
      setClientDetail(null);
      onNotify(
        `Cadastro Nº ${result.deletedNumero} excluído sem renumerar os demais. Próximo número: Nº ${result.nextNumber}.`
      );
      await reloadClients();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível excluir o cliente.', true);
    }
  };

  const shownClients = clients.slice(0, visibleCount);
  const hasMore = visibleCount < clients.length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Clientes e histórico de OS
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Numeração sequencial permanente por data de cadastro (base{' '}
            <span className="font-mono text-xs text-[#111418]">star_08.12.2026.sql</span>), com{' '}
            <span className="font-mono text-xs">idClientes</span> e{' '}
            <span className="font-mono text-xs">idOs</span> originais preservados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExportSql && (
            <button
              type="button"
              onClick={openReport}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F5F6F8]"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#0E7A46]" />
              <span>Relatório &amp; SQL</span>
            </button>
          )}
          {canCreateEdit && (
            <button
              type="button"
              onClick={() => setNewClientOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Novo cliente</span>
            </button>
          )}
        </div>
      </div>

      {/* 4-column flat summary strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#6E7785]">Clientes numerados</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111418] tabular-nums">
            {metrics.total}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E7785] tabular-nums">
            Próximo: <span className="font-mono font-medium text-[#9A5B13]">Nº {metrics.nextNumber}</span> ·{' '}
            {metrics.withoutOs} sem OS
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#6E7785]">Ordens de serviço vinculadas</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111418] tabular-nums">
            {metrics.totalOs}
          </p>
          <p className="mt-0.5 text-[11px] text-[#0E7A46]">100% vinculadas (0 órfãs)</p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#6E7785]">Recorrentes (2+ OS)</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#0E7A46] tabular-nums">
            {metrics.recurring}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E7785] tabular-nums">
            {metrics.totalVehicles} veículos cadastrados
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFilter(filter === 'duplicados' ? 'todos' : 'duplicados');
            setVisibleCount(PAGE_SIZE);
          }}
          className="p-4 text-left transition-colors hover:bg-[#FAFBFD] sm:p-5"
        >
          <p className="text-xs text-[#9A5B13]">Possíveis duplicados</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#9A5B13] tabular-nums">
            {metrics.duplicates}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E7785]">
            Mantidos intactos · clique p/ filtrar
          </p>
        </button>
      </div>

      {/* Main directory card */}
      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        {/* Search, Sort & Filter controls */}
        <div className="space-y-3 border-b border-[#E3E6EC] p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-md">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar nº cadastro, nome, telefone, CPF/CNPJ, placa ou OS..."
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] pr-3 pl-9 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-[#6E7785]" htmlFor="client-sort-select">
                Ordenar:
              </label>
              <select
                id="client-sort-select"
                value={`${sort}:${dir}`}
                onChange={(e) => {
                  const [s, d] = e.target.value.split(':') as [DbClientSort, 'asc' | 'desc'];
                  setSort(s);
                  setDir(d);
                  setVisibleCount(PAGE_SIZE);
                }}
                className="h-9 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2.5 text-xs font-medium text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              >
                <option value="numero:desc">Nº cadastro (últimos cadastrados primeiro)</option>
                <option value="numero:asc">Nº cadastro (1 → {metrics.total || 'N'})</option>
                <option value="nome:asc">Nome (A → Z)</option>
                <option value="nome:desc">Nome (Z → A)</option>
                <option value="data:desc">Data de cadastro (mais recentes)</option>
                <option value="data:asc">Data de cadastro (mais antigos)</option>
                <option value="os:desc">Mais ordens de serviço</option>
                <option value="ultima_os:desc">Última OS recente</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#F0F2F5] p-1">
              {(
                [
                  ['todos', `Todos (${metrics.total})`],
                  ['com_os', `Com OS (${metrics.withOs})`],
                  ['sem_os', `Sem OS (${metrics.withoutOs})`],
                  ['recorrentes', `Recorrentes (${metrics.recurring})`],
                  ['duplicados', `Duplicados (${metrics.duplicates})`],
                  ['retorno', `Retorno +30d (${metrics.dueForReturn})`],
                ] as [DbClientFilter, string][]
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setFilter(val);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    filter === val
                      ? 'bg-white text-[#111418] shadow-xs'
                      : 'text-[#525B67] hover:text-[#111418]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {!loading && (
              <p className="font-mono text-[11px] text-[#6E7785] tabular-nums">
                Exibindo {shownClients.length} de {clients.length} cliente(s)
              </p>
            )}
          </div>
        </div>

        {/* Loading / Error / Empty / Table */}
        {loading ? (
          <div className="px-6 py-16 text-center text-sm text-[#6E7785]">
            Carregando clientes do banco SQL...
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <AlertTriangle className="h-7 w-7 text-[#B42318]" />
            <p className="mt-2 text-sm font-medium text-[#111418]">{loadError}</p>
            <button
              type="button"
              onClick={() => void reloadClients()}
              className="mt-4 rounded-lg border border-[#D4D9E2] bg-white px-4 py-2 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
            >
              Tentar novamente
            </button>
          </div>
        ) : clients.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Users className="h-8 w-8 text-[#9AA3AF]" strokeWidth={1.5} />
            <h2 className="mt-3 font-display text-base font-semibold text-[#111418]">
              Nenhum cliente encontrado
            </h2>
            <p className="mt-1 max-w-md text-sm text-[#525B67]">
              Dica: você pode pesquisar por número de cadastro (ex: <span className="font-mono">#1</span>),
              número da OS (ex: <span className="font-mono">OS 42</span>), placa, CPF/CNPJ, telefone ou nome.
            </p>
            {(search || filter !== 'todos') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setFilter('todos');
                }}
                className="mt-4 rounded-lg border border-[#D4D9E2] bg-white px-4 py-2 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#6E7785]">
                    <th className="w-[88px] px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => handleSortClick('numero')}
                        className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[#111418]"
                      >
                        Nº cad.
                        {renderSortIcon('numero')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => handleSortClick('nome')}
                        className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[#111418]"
                      >
                        Cliente
                        {renderSortIcon('nome')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">Telefone</th>
                    <th className="px-4 py-3 font-medium">CPF / CNPJ</th>
                    <th className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => handleSortClick('data')}
                        className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[#111418]"
                      >
                        Cadastro
                        {renderSortIcon('data')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        onClick={() => handleSortClick('os')}
                        className="inline-flex items-center gap-1 whitespace-nowrap hover:text-[#111418]"
                      >
                        Ordens de serviço
                        {renderSortIcon('os')}
                      </button>
                    </th>
                    {canViewFinance && (
                      <th className="px-4 py-3 text-right font-medium">Total</th>
                    )}
                    <th className="px-4 py-3 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {shownClients.map((client) => {
                    const phoneDisplay = client.celular || client.telefone;
                    const primaryVehicle = client.vehicles[0];
                    const reminderText = buildReturnReminderMessage(
                      client.nomeCliente,
                      primaryVehicle?.carro || '',
                      client.lastOsDate || '',
                      settings
                    );
                    const waLink = phoneDisplay ? buildWhatsAppUrl(phoneDisplay, reminderText) : '';
                    const allOsItems =
                      client.osNumbers && client.osNumbers.length > 0
                        ? client.osNumbers
                        : client.osIds.map((idOs) => ({ idOs, numero_os: idOs }));
                    const previewOs = allOsItems.slice(0, 4);
                    const remainingOs = allOsItems.length - previewOs.length;

                    return (
                      <tr
                        key={client.idClientes}
                        onClick={() => void openClient(client.idClientes)}
                        className="cursor-pointer transition-colors hover:bg-[#FAFBFD]"
                      >
                        {/* Sequential numero_cadastro + original idClientes reference */}
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-mono text-sm font-bold text-[#9A5B13] tabular-nums">
                            {client.numero_cadastro}
                          </div>
                          <div className="font-mono text-[10px] text-[#8A94A3] tabular-nums">
                            ID #{client.idClientes}
                          </div>
                        </td>

                        {/* Name + vehicle quick line */}
                        <td className="max-w-[260px] px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-[#111418]">
                              {client.nomeCliente}
                            </span>
                            {client.isPossibleDuplicate && (
                              <span
                                title="Possível cadastro duplicado (verifique no detalhe ou relatório)"
                                className="shrink-0 text-[#9A5B13]"
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </div>
                          {client.vehicles.length > 0 && (
                            <p className="mt-0.5 truncate text-[11px] text-[#6E7785]">
                              {client.vehicles
                                .slice(0, 2)
                                .map((v) => [v.carro, v.placa].filter(Boolean).join(' '))
                                .join(' · ')}
                              {client.vehicles.length > 2 ? ` +${client.vehicles.length - 2}` : ''}
                            </p>
                          )}
                        </td>

                        {/* Phone */}
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#111418] tabular-nums">
                          {phoneDisplay || <span className="font-sans text-[#8A94A3]">—</span>}
                        </td>

                        {/* CPF/CNPJ */}
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#525B67] tabular-nums">
                          {client.documento || <span className="font-sans text-[#8A94A3]">—</span>}
                        </td>

                        {/* dataCadastro */}
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#525B67] tabular-nums">
                          {client.dataCadastro ? formatDateBR(client.dataCadastro) : '—'}
                        </td>

                        {/* OS count + clickable OS numbers */}
                        <td
                          className="px-4 py-3 text-xs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {client.osCount === 0 ? (
                            <span className="text-[#8A94A3]">0 OS</span>
                          ) : (
                            <div className="space-y-1">
                              <button
                                type="button"
                                onClick={() => void openClient(client.idClientes)}
                                className="font-mono font-semibold text-[#111418] tabular-nums hover:text-[#9A5B13]"
                              >
                                {client.osCount} {client.osCount === 1 ? 'OS' : 'OS'}
                              </button>
                              <div className="flex flex-wrap items-center gap-1">
                                {previewOs.map((item) =>
                                  canViewOs ? (
                                    <button
                                      key={item.idOs}
                                      type="button"
                                      onClick={() => void openOs(item.idOs)}
                                      title={`Abrir OS ${String(item.numero_os).padStart(2, '0')} (ID original #${item.idOs})`}
                                      className="rounded border border-[#E3E6EC] bg-[#FAFBFD] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#525B67] tabular-nums transition-colors hover:border-[#9A5B13] hover:text-[#9A5B13]"
                                    >
                                      {String(item.numero_os).padStart(2, '0')}
                                    </button>
                                  ) : (
                                    <span
                                      key={item.idOs}
                                      className="rounded border border-[#E3E6EC] bg-[#FAFBFD] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#525B67] tabular-nums"
                                    >
                                      {String(item.numero_os).padStart(2, '0')}
                                    </span>
                                  )
                                )}
                                {remainingOs > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => void openClient(client.idClientes)}
                                    className="font-mono text-[10px] font-medium text-[#9A5B13] tabular-nums hover:underline"
                                  >
                                    +{remainingOs}
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </td>

                        {/* Total spent */}
                        {canViewFinance && (
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold text-[#111418] tabular-nums">
                            {client.totalSpent > 0 ? formatBRL(client.totalSpent) : '—'}
                          </td>
                        )}

                        {/* Actions */}
                        <td
                          className="whitespace-nowrap px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            {canCreateEdit && (
                              <button
                                type="button"
                                onClick={() => void openClient(client.idClientes, true)}
                                title="Editar cadastro do cliente"
                                className="inline-flex items-center gap-1 rounded-md border border-[#D4D9E2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#111418] hover:border-[#111418] hover:bg-[#F3F5F8]"
                              >
                                <Edit3 className="h-3 w-3 text-[#9A5B13]" />
                                Editar
                              </button>
                            )}
                            {canCreateEdit && canUseEditor && (
                              <button
                                type="button"
                                onClick={() =>
                                  onCreateForClient({
                                    customerName: client.nomeCliente,
                                    customerPhone: phoneDisplay,
                                    vehicleModel: primaryVehicle?.carro || '',
                                    vehicleColor: primaryVehicle?.cor || '',
                                    vehiclePlate: primaryVehicle?.placa || '',
                                  })
                                }
                                title="Novo agendamento para este cliente"
                                className="inline-flex items-center gap-1 rounded-md border border-[#D4D9E2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
                              >
                                <Plus className="h-3 w-3" />
                                Agendar
                              </button>
                            )}
                            {waLink && (
                              <a
                                href={waLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Enviar lembrete no WhatsApp"
                                aria-label={`Enviar WhatsApp para ${client.nomeCliente}`}
                                className="rounded-md p-2 text-[#0E7A46] transition-colors hover:bg-[#E7F3EC]"
                              >
                                <Send className="h-3.5 w-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => void openClient(client.idClientes)}
                              title="Abrir histórico de OS"
                              aria-label={`Abrir histórico de ${client.nomeCliente}`}
                              className="rounded-md p-1.5 text-[#6E7785] transition-colors hover:bg-[#F0F2F5] hover:text-[#111418]"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {hasMore && (
              <div className="flex flex-wrap items-center justify-center gap-2 border-t border-[#ECEFF3] bg-[#FAFBFD] px-4 py-3">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  className="rounded-lg border border-[#D4D9E2] bg-white px-4 py-2 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
                >
                  Carregar mais ({Math.min(PAGE_SIZE, clients.length - visibleCount)})
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleCount(clients.length)}
                  className="rounded-lg px-3 py-2 text-xs font-medium text-[#525B67] hover:text-[#111418]"
                >
                  Mostrar todos ({clients.length})
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Client Detail Drawer with full OS History */}
      {selectedClientId !== null && (
        <ClientDetailModal
          client={clientDetail}
          loading={clientLoading}
          error={clientError}
          settings={settings}
          nextNumber={metrics.nextNumber}
          canCreateEdit={canCreateEdit}
          canDelete={canDelete}
          canViewFinance={canViewFinance}
          canUseEditor={canUseEditor}
          canViewOs={canViewOs}
          initialEditMode={clientEditMode}
          onClose={() => {
            setSelectedClientId(null);
            setClientDetail(null);
            setClientEditMode(false);
          }}
          onSelectOs={(idOs) => canViewOs && void openOs(idOs)}
          onSwitchClient={(otherId) => void openClient(otherId)}
          onCreateForClient={(prefill) => {
            setSelectedClientId(null);
            onCreateForClient(prefill);
          }}
          onCopyText={onCopyText}
          onDeleteClient={handleDeleteClient}
          onClientUpdated={(updated) => {
            setClientDetail(updated);
            void reloadClients();
          }}
          onNotify={onNotify}
        />
      )}

      {/* Individual OS Detail Modal */}
      {selectedOsId !== null && (
        <OsDetailModal
          os={osDetail}
          loading={osLoading}
          error={osError}
          canViewFinance={canViewFinance}
          onClose={() => {
            setSelectedOsId(null);
            setOsDetail(null);
          }}
          onOpenInEditor={
            canUseEditor && canCreateEdit
              ? (os) => {
                  setSelectedOsId(null);
                  setSelectedClientId(null);
                  onOpenDbOsInEditor(os);
                }
              : undefined
          }
        />
      )}

      {/* Validation Report & SQL Export Modal */}
      {reportOpen && (
        <DbValidationModal
          report={report}
          loading={reportLoading}
          error={reportError}
          onClose={() => setReportOpen(false)}
          onOpenClient={(idClientes) => void openClient(idClientes)}
          onNotify={onNotify}
        />
      )}

      {/* New Client Modal (monotonic sequence) */}
      {newClientOpen && (
        <NewClientModal
          nextNumber={metrics.nextNumber}
          onClose={() => setNewClientOpen(false)}
          onCreated={async (created) => {
            setNewClientOpen(false);
            setFilter('todos');
            setSearch('');
            setSort('numero');
            setDir('desc');
            setVisibleCount(PAGE_SIZE);
            onNotify(
              `Cliente ${created.nomeCliente} cadastrado como Nº ${created.numero_cadastro} (ID #${created.idClientes}).`
            );
            await reloadClients();
            void openClient(created.idClientes);
          }}
        />
      )}
    </div>
  );
}
