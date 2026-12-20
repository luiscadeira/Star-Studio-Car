import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiRequestError,
  type DbAgendamentoConflictItem,
  type DbAgendamentoRow,
  type DbLookupOptions,
  convertAgendamentoToOs,
  createAgendamento,
  deleteAgendamento,
  fetchAgendamentos,
  fetchLookups,
  updateAgendamento,
  updateAgendamentoStatus,
} from '../utils/starModulesApi';
import { formatBRL, formatDateBR } from '../utils/whatsapp';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  CalendarClock,
  ClipboardCheck,
  Edit3,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface AgendamentosDbViewProps {
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canUseEditor?: boolean;
  canViewFinance?: boolean;
  canConvertToOs?: boolean;
  onOpenVoucherPrefill: (prefill: {
    customerName: string;
    customerPhone: string;
    vehicleModel: string;
    vehicleColor: string;
    vehiclePlate: string;
  }) => void;
  onNotify: (message: string, isError?: boolean) => void;
  onDataChanged?: () => void;
  localCalendarSlot?: ReactNode;
  localCount?: number;
}

const STATUS_OPTIONS = [
  { value: 'pendente', label: 'Pendente' },
  { value: 'confirmado', label: 'Confirmado' },
  { value: 'concluido', label: 'Concluído' },
  { value: 'cancelado', label: 'Cancelado' },
] as const;

function getStatusClasses(status: string): string {
  switch (status.toLowerCase()) {
    case 'confirmado':
    case 'concluido':
      return 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]';
    case 'cancelado':
      return 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]';
    default:
      return 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]';
  }
}

function sqlToInputDateTime(raw: string | null): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(' ', 'T');
  return cleaned.length >= 16 ? cleaned.slice(0, 16) : cleaned;
}

function defaultStartDateTime(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T09:00`;
}

function defaultEndDateTime(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T11:00`;
}

function formatDateTimeCell(raw: string | null): { date: string; time: string } {
  if (!raw) return { date: '—', time: '' };
  const datePart = raw.slice(0, 10);
  const timePart = raw.length >= 16 ? raw.slice(11, 16) : '';
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? formatDateBR(datePart) : datePart,
    time: timePart,
  };
}

interface AgFormState {
  cliente_id: string;
  carro_id: string;
  servico_id: string;
  data_hora_inicio: string;
  data_hora_fim: string;
  status: string;
  observacoes: string;
}

export function AgendamentosDbView({
  canCreateEdit = true,
  canDelete = true,
  canUseEditor = true,
  canViewFinance = true,
  canConvertToOs = true,
  onOpenVoucherPrefill,
  onNotify,
  onDataChanged,
  localCalendarSlot,
  localCount,
}: AgendamentosDbViewProps) {
  const [tab, setTab] = useState<'sql' | 'local'>('sql');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');

  const [rows, setRows] = useState<DbAgendamentoRow[]>([]);
  const [metrics, setMetrics] = useState({
    total: 0,
    pendente: 0,
    confirmado: 0,
    concluido: 0,
    cancelado: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [lookups, setLookups] = useState<DbLookupOptions | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DbAgendamentoRow | null>(null);
  const [clientFilter, setClientFilter] = useState('');
  const [showAllCars, setShowAllCars] = useState(false);
  const [form, setForm] = useState<AgFormState>({
    cliente_id: '',
    carro_id: '',
    servico_id: '',
    data_hora_inicio: defaultStartDateTime(),
    data_hora_fim: defaultEndDateTime(),
    status: 'pendente',
    observacoes: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [conflictList, setConflictList] = useState<DbAgendamentoConflictItem[]>([]);
  const [convertingId, setConvertingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchAgendamentos({
        search: debouncedSearch,
        status: statusFilter,
        dir,
      });
      setRows(res.agendamentos);
      setMetrics(res.metrics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar agendamentos.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, dir]);

  useEffect(() => {
    if (tab === 'sql') void load();
  }, [load, tab]);

  const ensureLookups = useCallback(async () => {
    if (lookups) return;
    try {
      const data = await fetchLookups();
      setLookups(data);
    } catch {
      // Handled when saving
    }
  }, [lookups]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const openCreate = () => {
    void ensureLookups();
    setEditing(null);
    setClientFilter('');
    setShowAllCars(false);
    setForm({
      cliente_id: '',
      carro_id: '',
      servico_id: '',
      data_hora_inicio: defaultStartDateTime(),
      data_hora_fim: defaultEndDateTime(),
      status: 'pendente',
      observacoes: '',
    });
    setFormError('');
    setConflictList([]);
    setModalOpen(true);
  };

  const openEdit = (ag: DbAgendamentoRow) => {
    void ensureLookups();
    setEditing(ag);
    setClientFilter('');
    setShowAllCars(false);
    setForm({
      cliente_id: String(ag.cliente_id),
      carro_id: ag.carro_id ? String(ag.carro_id) : '',
      servico_id: String(ag.servico_id),
      data_hora_inicio: sqlToInputDateTime(ag.data_hora_inicio),
      data_hora_fim: sqlToInputDateTime(ag.data_hora_fim),
      status: ag.status || 'pendente',
      observacoes: ag.observacoes,
    });
    setFormError('');
    setConflictList([]);
    setModalOpen(true);
  };

  const filteredClients = useMemo(() => {
    const list = lookups?.clientes ?? [];
    if (!clientFilter.trim()) return list;
    const q = clientFilter.toLowerCase().trim();
    return list.filter(
      (c) =>
        c.nomeCliente.toLowerCase().includes(q) ||
        String(c.numero_cadastro) === q.replace(/^#/, '') ||
        c.documento.toLowerCase().includes(q)
    );
  }, [lookups, clientFilter]);

  const availableCars = useMemo(() => {
    const list = lookups?.carros ?? [];
    const cliId = Number(form.cliente_id);
    if (showAllCars || !cliId) return list;
    return list.filter((v) => v.idClientes === cliId);
  }, [lookups, form.cliente_id, showAllCars]);

  const selectedCar = useMemo(
    () => (lookups?.carros ?? []).find((c) => String(c.idCarros) === form.carro_id) ?? null,
    [lookups, form.carro_id]
  );

  const handleStatusChange = async (ag: DbAgendamentoRow, nextStatus: string) => {
    try {
      await updateAgendamentoStatus(ag.id, nextStatus);
      onNotify(`Agendamento #${ag.id} atualizado para ${nextStatus}`);
      await load();
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar status.', true);
    }
  };

  const handleConvertToOs = async (ag: DbAgendamentoRow) => {
    if (convertingId !== null) return;
    setConvertingId(ag.id);
    try {
      const res = await convertAgendamentoToOs(ag.id);
      const osCode = `OS ${String(res.numero_os).padStart(2, '0')}`;
      const warnCount = res.stockWarnings?.length ?? 0;
      onNotify(
        warnCount > 0
          ? `Agendamento #${ag.id} convertido em ${osCode} (${warnCount} alerta(s) de estoque mínimo)`
          : `Agendamento #${ag.id} convertido em ${osCode}`
      );
      await load();
      onDataChanged?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao converter agendamento em OS.',
        true
      );
    } finally {
      setConvertingId(null);
    }
  };

  const submitAgendamento = async (forcarConflito = false) => {
    setFormError('');
    if (!forcarConflito) setConflictList([]);

    if (!form.cliente_id || !form.servico_id || !form.data_hora_inicio) {
      setFormError('Informe cliente, serviço e data/hora de início.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        cliente_id: Number(form.cliente_id),
        carro_id: form.carro_id ? Number(form.carro_id) : null,
        servico_id: Number(form.servico_id),
        data_hora_inicio: form.data_hora_inicio,
        data_hora_fim: form.data_hora_fim || form.data_hora_inicio,
        status: form.status,
        observacoes: form.observacoes,
        ...(forcarConflito ? { forcarConflito: true } : {}),
      };
      if (editing) {
        await updateAgendamento(editing.id, payload);
        onNotify(`Agendamento #${editing.id} atualizado`);
      } else {
        const res = await createAgendamento(payload);
        onNotify(`Agendamento #${res.id} criado`);
      }
      setConflictList([]);
      setModalOpen(false);
      await load();
      onDataChanged?.();
    } catch (err) {
      if (err instanceof ApiRequestError && err.conflicts && err.conflicts.length > 0) {
        setConflictList(err.conflicts);
        setFormError(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Erro ao salvar agendamento.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitAgendamento(false);
  };

  const handleDelete = async (ag: DbAgendamentoRow) => {
    try {
      await deleteAgendamento(ag.id);
      setConfirmDeleteId(null);
      onNotify(`Agendamento #${ag.id} removido`);
      await load();
      onDataChanged?.();
    } catch (err) {
      setConfirmDeleteId(null);
      onNotify(err instanceof Error ? err.message : 'Erro ao excluir agendamento.', true);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Mode switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Agendamentos
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            {tab === 'sql' ? (
              <>
                Registros da tabela <span className="font-mono">agendamentos</span> com cliente,
                veículo e serviço
              </>
            ) : (
              'Calendário e comprovantes salvos localmente neste navegador'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {localCalendarSlot && (
            <div className="inline-flex rounded-lg border border-[#DCE0E6] bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTab('sql')}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  tab === 'sql'
                    ? 'bg-[#111418] text-white'
                    : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                Banco SQL ({metrics.total})
              </button>
              <button
                type="button"
                onClick={() => setTab('local')}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  tab === 'local'
                    ? 'bg-[#111418] text-white'
                    : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                Calendário{localCount !== undefined ? ` (${localCount})` : ''}
              </button>
            </div>
          )}

          {tab === 'sql' && canCreateEdit && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Novo agendamento</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'local' && localCalendarSlot ? (
        localCalendarSlot
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white sm:grid-cols-4 sm:divide-y-0">
            <div className="p-4">
              <p className="text-xs text-[#6E7785]">Total</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
                {metrics.total}
              </p>
              {metrics.cancelado > 0 && (
                <p className="text-[10.5px] text-[#B42318]">
                  {metrics.cancelado} cancelado(s)
                </p>
              )}
            </div>
            <div className="p-4">
              <p className="text-xs text-[#6E7785]">Pendentes</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#9A5B13] tabular-nums">
                {metrics.pendente}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#6E7785]">Confirmados</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
                {metrics.confirmado}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#6E7785]">Concluídos</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
                {metrics.concluido}
              </p>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por cliente, #cadastro, serviço, veículo, placa ou observação..."
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filtrar por status"
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
              >
                <option value="todos">Status: Todos</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-medium text-[#525B67] hover:bg-[#F7F8FA] hover:text-[#111418]"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                <span>{dir === 'desc' ? 'Mais recentes' : 'Mais antigos'}</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Table */}
          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                    <th className="px-4 py-2.5 font-medium">ID</th>
                    <th className="px-4 py-2.5 font-medium">Início / Fim</th>
                    <th className="px-4 py-2.5 font-medium">Cliente</th>
                    <th className="px-4 py-2.5 font-medium">Serviço</th>
                    <th className="hidden px-4 py-2.5 font-medium md:table-cell">Veículo</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Observações</th>
                    {(canUseEditor || canCreateEdit || canDelete) && (
                      <th className="px-4 py-2.5 text-right font-medium">Ações</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {loading && rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center text-[#6E7785]">
                        Carregando agendamentos...
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center text-[#6E7785]">
                        Nenhum agendamento encontrado.
                      </td>
                    </tr>
                  ) : (
                    rows.map((ag) => {
                      const ini = formatDateTimeCell(ag.data_hora_inicio);
                      const fim = formatDateTimeCell(ag.data_hora_fim);
                      const isConfirming = confirmDeleteId === ag.id;
                      return (
                        <tr key={ag.id} className="transition-colors hover:bg-[#FAFBFD]">
                          <td className="px-4 py-3 font-mono text-[11px] text-[#6E7785] tabular-nums">
                            #{ag.id}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums">
                            <p className="font-semibold text-[#111418]">
                              {ini.date} {ini.time}
                            </p>
                            {ag.data_hora_fim && ag.data_hora_fim !== ag.data_hora_inicio && (
                              <p className="text-[10.5px] text-[#6E7785]">
                                até {fim.date === ini.date ? fim.time : `${fim.date} ${fim.time}`}
                              </p>
                            )}
                          </td>
                          <td className="max-w-[180px] px-4 py-3">
                            <p className="truncate font-semibold text-[#111418]">
                              {ag.clienteNumeroCadastro !== null && (
                                <span className="mr-1 font-mono text-[11px] text-[#9A5B13] tabular-nums">
                                  #{ag.clienteNumeroCadastro}
                                </span>
                              )}
                              {ag.clienteNome}
                            </p>
                            {ag.clienteTelefone && (
                              <p className="truncate font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                                {ag.clienteTelefone}
                              </p>
                            )}
                          </td>
                          <td className="max-w-[200px] px-4 py-3">
                            <p className="truncate font-medium text-[#111418]">{ag.servicoNome}</p>
                            {canViewFinance && ag.servicoPreco > 0 && (
                              <p className="font-mono text-[10.5px] text-[#0E7A46] tabular-nums">
                                {formatBRL(ag.servicoPreco)}
                              </p>
                            )}
                          </td>
                          <td className="hidden max-w-[160px] px-4 py-3 text-[#525B67] md:table-cell">
                            {ag.veiculo || ag.placa ? (
                              <>
                                <p className="truncate text-[#111418]">{ag.veiculo || '—'}</p>
                                {(ag.placa || ag.carroStatus === 'Inativo') && (
                                  <p className="font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                                    {ag.placa}
                                    {ag.cor ? ` · ${ag.cor}` : ''}
                                    {ag.carroStatus === 'Inativo' ? ' · Inativo' : ''}
                                  </p>
                                )}
                              </>
                            ) : (
                              <span className="text-[#6E7785]">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <div className="flex flex-col items-start gap-1">
                              {canCreateEdit ? (
                                <select
                                  value={ag.status}
                                  onChange={(e) => void handleStatusChange(ag, e.target.value)}
                                  aria-label={`Status do agendamento #${ag.id}`}
                                  className={`h-7 rounded-md border px-2 text-[11px] font-semibold outline-none ${getStatusClasses(
                                    ag.status
                                  )}`}
                                >
                                  {STATUS_OPTIONS.map((s) => (
                                    <option key={s.value} value={s.value}>
                                      {s.label}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span
                                  className={`inline-flex h-7 items-center rounded-md border px-2 text-[11px] font-semibold ${getStatusClasses(
                                    ag.status
                                  )}`}
                                >
                                  {STATUS_OPTIONS.find((s) => s.value === ag.status)?.label ??
                                    ag.status}
                                </span>
                              )}
                              {ag.osNumero ? (
                                <span className="font-mono text-[10px] font-semibold text-[#0E7A46] tabular-nums">
                                  OS {String(ag.osNumero).padStart(2, '0')} gerada
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="hidden max-w-[200px] truncate px-4 py-3 text-[11px] text-[#6E7785] lg:table-cell">
                            {ag.observacoes || '—'}
                          </td>
                          {(canUseEditor || canCreateEdit || canDelete) && (
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              {isConfirming ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(ag)}
                                    className="rounded-md bg-[#B42318] px-2 py-1 text-[10.5px] font-semibold text-white"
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
                                <div className="inline-flex items-center gap-1">
                                  {canConvertToOs &&
                                    canCreateEdit &&
                                    !ag.osNumero &&
                                    ag.status !== 'cancelado' && (
                                      <button
                                        type="button"
                                        disabled={convertingId === ag.id}
                                        title="Converter agendamento em Ordem de Serviço"
                                        onClick={() => void handleConvertToOs(ag)}
                                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E6] bg-white px-2 py-1 text-[11px] font-semibold text-[#111418] hover:border-[#0E7A46] hover:bg-[#E7F3EC] hover:text-[#0E7A46] disabled:opacity-50"
                                      >
                                        {convertingId === ag.id ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <ClipboardCheck className="h-3 w-3" />
                                        )}
                                        <span>Gerar OS</span>
                                      </button>
                                    )}
                                  {canUseEditor && canCreateEdit && (
                                    <button
                                      type="button"
                                      title="Abrir comprovante / mensagem WhatsApp"
                                      onClick={() =>
                                        onOpenVoucherPrefill({
                                          customerName: ag.clienteNome,
                                          customerPhone: ag.clienteTelefone,
                                          vehicleModel: ag.veiculo,
                                          vehicleColor: ag.cor,
                                          vehiclePlate: ag.placa,
                                        })
                                      }
                                      className="rounded-md p-1.5 text-[#525B67] hover:bg-[#E7F3EC] hover:text-[#0E7A46]"
                                    >
                                      <MessageSquare className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {canCreateEdit && (
                                    <button
                                      type="button"
                                      title="Editar agendamento"
                                      onClick={() => openEdit(ag)}
                                      className="rounded-md p-1.5 text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button
                                      type="button"
                                      title="Excluir agendamento"
                                      onClick={() => setConfirmDeleteId(ag.id)}
                                      className="rounded-md p-1.5 text-[#525B67] hover:bg-[#FEE2E2] hover:text-[#B42318]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Modal Novo / Editar Agendamento */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? `Editar agendamento #${editing.id}` : 'Novo agendamento'}
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#9A5B13]" />
                <h2 className="text-sm font-bold text-[#111418]">
                  {editing ? `Editar agendamento #${editing.id}` : 'Novo agendamento SQL'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
                className="rounded-md p-1 text-[#525B67] hover:bg-[#E3E6EC]/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {conflictList.length > 0 ? (
                <div className="space-y-2.5 rounded-lg border border-[#EBD2B0] bg-[#FBF4EB] p-3.5 text-[#7E490D]">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-semibold text-[#111418]">
                        Conflito de horário detectado ({conflictList.length})
                      </p>
                      <p className="text-[11px] text-[#525B67]">
                        Já existe atendimento ativo neste intervalo. Ajuste o horário abaixo ou
                        confirme mesmo assim:
                      </p>
                      <ul className="space-y-1 pt-1">
                        {conflictList.map((c) => {
                          const cIni = formatDateTimeCell(c.data_hora_inicio);
                          const cFim = formatDateTimeCell(c.data_hora_fim);
                          return (
                            <li
                              key={c.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#EBD2B0] bg-white px-2.5 py-1.5 text-[11px] text-[#111418]"
                            >
                              <span className="font-medium">
                                <span className="font-mono text-[#9A5B13] tabular-nums">#{c.id}</span>{' '}
                                · {c.clienteNome} — {c.servicoNome}
                                {c.placa ? ` (${c.placa})` : ''}
                              </span>
                              <span className="font-mono text-[10.5px] text-[#525B67] tabular-nums">
                                {cIni.date} {cIni.time}
                                {cFim.time && cFim.time !== cIni.time ? `–${cFim.time}` : ''}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void submitAgendamento(true)}
                      className="h-8 rounded-md bg-[#9A5B13] px-3 text-[11px] font-semibold text-white hover:bg-[#7E490D] disabled:opacity-60"
                    >
                      Confirmar mesmo com conflito
                    </button>
                  </div>
                </div>
              ) : (
                formError && (
                  <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-[#B42318]">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )
              )}

              <div className="space-y-1.5">
                <label className="block font-semibold text-[#111418]">
                  Cliente (<span className="font-mono font-normal">cliente_id</span>) *
                </label>
                <input
                  type="text"
                  value={clientFilter}
                  onChange={(e) => setClientFilter(e.target.value)}
                  placeholder="Filtrar cliente por nome, Nº cadastro ou documento..."
                  className="h-8 w-full rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                />
                <select
                  required
                  value={form.cliente_id}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, cliente_id: e.target.value, carro_id: '' }))
                  }
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                >
                  <option value="">Selecione um cliente...</option>
                  {filteredClients.map((c) => (
                    <option key={c.idClientes} value={c.idClientes}>
                      Nº {c.numero_cadastro} · {c.nomeCliente}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-[#111418]">
                    Veículo (<span className="font-mono font-normal">carro_id</span>)
                  </label>
                  {form.cliente_id && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#6E7785]">
                      <input
                        type="checkbox"
                        checked={showAllCars}
                        onChange={(e) => setShowAllCars(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#9A5B13]"
                      />
                      Mostrar todos os veículos
                    </label>
                  )}
                </div>
                <select
                  value={form.carro_id}
                  onChange={(e) => setForm((f) => ({ ...f, carro_id: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                >
                  <option value="">Sem veículo específico (opcional)</option>
                  {availableCars.map((v) => (
                    <option key={v.idCarros} value={v.idCarros}>
                      {v.placa} · {[v.montadora, v.carro].filter(Boolean).join(' ')}
                      {v.cor ? ` (${v.cor})` : ''}
                      {v.status === 'Inativo' ? ' [Inativo]' : ''}
                    </option>
                  ))}
                </select>
                {selectedCar?.status === 'Inativo' && (
                  <div className="flex items-center gap-2 rounded-lg border border-[#EBD2B0] bg-[#FBF4EB] px-3 py-2 text-[11px] text-[#9A5B13]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Veículo marcado como <strong>Inativo</strong> no cadastro (posse anterior / fora
                      de uso). Confirme antes de agendar.
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block font-semibold text-[#111418]">
                  Serviço (<span className="font-mono font-normal">servico_id</span>) *
                </label>
                <select
                  required
                  value={form.servico_id}
                  onChange={(e) => setForm((f) => ({ ...f, servico_id: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                >
                  <option value="">Selecione um serviço do catálogo SQL...</option>
                  {(lookups?.servicos ?? [])
                    .filter((s) => s.ativo !== false || String(s.idServicos) === form.servico_id)
                    .map((s) => (
                      <option key={s.idServicos} value={s.idServicos}>
                        {s.nome} — {formatBRL(s.preco)}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Início (<span className="font-mono font-normal">data_hora_inicio</span>) *
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={form.data_hora_inicio}
                    onChange={(e) => {
                      setConflictList([]);
                      setForm((f) => ({ ...f, data_hora_inicio: e.target.value }));
                    }}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Término (<span className="font-mono font-normal">data_hora_fim</span>)
                  </label>
                  <input
                    type="datetime-local"
                    value={form.data_hora_fim}
                    onChange={(e) => {
                      setConflictList([]);
                      setForm((f) => ({ ...f, data_hora_fim: e.target.value }));
                    }}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-[#111418]">Status</label>
                <select
                  value={form.status}
                  onChange={(e) => {
                    setConflictList([]);
                    setForm((f) => ({ ...f, status: e.target.value }));
                  }}
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-[#111418]">Observações</label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={form.observacoes}
                  onChange={(e) => setForm((f) => ({ ...f, observacoes: e.target.value }))}
                  placeholder="Detalhes do atendimento, observações do cliente..."
                  className="w-full rounded-lg border border-[#DCE0E6] bg-white p-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                />
              </div>

              {editing && (editing.criado_em || editing.atualizado_em) && (
                <p className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3 py-2 font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                  {editing.criado_em ? `Criado: ${editing.criado_em}` : ''}
                  {editing.criado_em && editing.atualizado_em ? ' · ' : ''}
                  {editing.atualizado_em ? `Atualizado: ${editing.atualizado_em}` : ''}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#E3E6EC] bg-[#FAFBFD] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-3.5 text-xs font-medium text-[#525B67] hover:bg-[#F0F2F5]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
              >
                {saving ? 'Salvando...' : editing ? 'Salvar alterações' : 'Criar agendamento'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
