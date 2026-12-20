import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import {
  type DbCategoryBreakdown,
  type DbLancamentoRow,
  type DbLookupOptions,
  batchBaixarLancamentos,
  createLancamento,
  deleteLancamento,
  fetchLancamentos,
  fetchLookups,
  toggleLancamentoBaixado,
  updateLancamento,
} from '../utils/starModulesApi';
import { formatBRL, formatDateBR } from '../utils/whatsapp';
import { MeiReportView } from './MeiReportView';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface LancamentosViewProps {
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canViewFinance?: boolean;
  onNotify: (message: string, isError?: boolean) => void;
  onDataChanged?: () => void;
  localFinanceSlot?: ReactNode;
}

type SortKey = 'data' | 'valor' | 'cliente' | 'id';

const DEFAULT_FORMAS = [
  'Pix',
  'Dinheiro',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Transferência',
  'Boleto',
];

const RECEITA_CATEGORIES = [
  'Serviços de Estética',
  'Revenda / Produtos',
  'Outros Recebimentos',
];

const DESPESA_CATEGORIES = [
  'Produtos / Insumos',
  'Água / Luz / Aluguel',
  'Comissão / Equipe',
  'Equipamentos / Ferramentas',
  'Impostos / MEI',
  'Marketing',
  'Despesas Gerais',
];

const PAGE_SIZE = 30;

function todayISO(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

interface LancFormState {
  tipo: 'receita' | 'despesa';
  categoria: string;
  descricao: string;
  clientes_id: string;
  cliente_fornecedor: string;
  valor: string;
  desconto: string;
  tipo_desconto: 'real' | 'porcento';
  data_vencimento: string;
  data_pagamento: string;
  baixado: boolean;
  forma_pgto: string;
  observacoes: string;
  modoRepeticao: 'unico' | 'parcelar' | 'recorrente';
  repeticoes: string;
}

function makeEmptyForm(): LancFormState {
  const today = todayISO();
  return {
    tipo: 'receita',
    categoria: RECEITA_CATEGORIES[0],
    descricao: '',
    clientes_id: '',
    cliente_fornecedor: '',
    valor: '',
    desconto: '0',
    tipo_desconto: 'real',
    data_vencimento: today,
    data_pagamento: today,
    baixado: true,
    forma_pgto: 'Pix',
    observacoes: '',
    modoRepeticao: 'unico',
    repeticoes: '2',
  };
}

export function LancamentosView({
  canCreateEdit = true,
  canDelete = true,
  canViewFinance = true,
  onNotify,
  onDataChanged,
  localFinanceSlot,
}: LancamentosViewProps) {
  const [tab, setTab] = useState<'sql' | 'local' | 'mei'>('sql');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [tipoFilter, setTipoFilter] = useState('todos');
  const [baixadoFilter, setBaixadoFilter] = useState('todos');
  const [formaFilter, setFormaFilter] = useState('todos');
  const [categoriaFilter, setCategoriaFilter] = useState('todos');
  const [yearFilter, setYearFilter] = useState('todos');
  const [sort, setSort] = useState<SortKey>('data');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [rows, setRows] = useState<DbLancamentoRow[]>([]);
  const [years, setYears] = useState<string[]>([]);
  const [formas, setFormas] = useState<string[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [categoryBreakdown, setCategoryBreakdown] = useState<DbCategoryBreakdown[]>([]);
  const [showCatBreakdown, setShowCatBreakdown] = useState(false);
  const [metrics, setMetrics] = useState({
    total: 0,
    filteredCount: 0,
    receitasPagas: 0,
    despesasPagas: 0,
    saldoRealizado: 0,
    receitasAbertas: 0,
    despesasAbertas: 0,
    totalAbertos: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Batch settlement
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [batchPayDate, setBatchPayDate] = useState(todayISO());
  const [batchFormaPgto, setBatchFormaPgto] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);

  const [clientesLookup, setClientesLookup] = useState<DbLookupOptions['clientes']>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DbLancamentoRow | null>(null);
  const [clientFilter, setClientFilter] = useState('');
  const [form, setForm] = useState<LancFormState>(makeEmptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busyToggleId, setBusyToggleId] = useState<number | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(search);
      setVisibleCount(PAGE_SIZE);
    }, 180);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchLancamentos({
        search: debouncedSearch,
        tipo: tipoFilter,
        baixado: baixadoFilter,
        forma: formaFilter,
        categoria: categoriaFilter,
        year: yearFilter,
        sort,
        dir,
      });
      setRows(res.lancamentos);
      setMetrics(res.metrics);
      setYears(res.years);
      setFormas(res.formas);
      setCategorias(res.categorias ?? []);
      setCategoryBreakdown(res.categoryBreakdown ?? []);
      setSelectedIds((prev) =>
        prev.filter((id) => res.lancamentos.some((l) => l.idLancamentos === id && !l.baixado))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar lançamentos.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, tipoFilter, baixadoFilter, formaFilter, categoriaFilter, yearFilter, sort, dir]);

  useEffect(() => {
    if (tab === 'sql') void load();
  }, [load, tab]);

  const ensureClientes = useCallback(async () => {
    if (clientesLookup.length > 0) return;
    try {
      const opts = await fetchLookups();
      setClientesLookup(opts.clientes);
    } catch {
      // Optional field
    }
  }, [clientesLookup.length]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const openCreate = (defaultTipo: 'receita' | 'despesa' = 'receita') => {
    void ensureClientes();
    setEditing(null);
    setClientFilter('');
    setForm({
      ...makeEmptyForm(),
      tipo: defaultTipo,
      categoria: defaultTipo === 'despesa' ? DESPESA_CATEGORIES[0] : RECEITA_CATEGORIES[0],
    });
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (l: DbLancamentoRow) => {
    void ensureClientes();
    setEditing(l);
    setClientFilter('');
    const t = l.tipo === 'despesa' ? 'despesa' : 'receita';
    setForm({
      tipo: t,
      categoria: l.categoria || (t === 'despesa' ? DESPESA_CATEGORIES[0] : RECEITA_CATEGORIES[0]),
      descricao: l.descricao,
      clientes_id: l.clientes_id ? String(l.clientes_id) : '',
      cliente_fornecedor: l.cliente_fornecedor,
      valor: String(l.valor),
      desconto: String(l.desconto),
      tipo_desconto: l.tipo_desconto === 'porcento' ? 'porcento' : 'real',
      data_vencimento: l.data_vencimento || todayISO(),
      data_pagamento: l.data_pagamento || l.data_vencimento || todayISO(),
      baixado: l.baixado,
      forma_pgto: l.forma_pgto || 'Pix',
      observacoes: l.observacoes,
      modoRepeticao: 'unico',
      repeticoes: '2',
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleToggleBaixado = async (l: DbLancamentoRow) => {
    setBusyToggleId(l.idLancamentos);
    try {
      const res = await toggleLancamentoBaixado(l.idLancamentos);
      onNotify(
        res.baixado
          ? `Lançamento #${l.idLancamentos} marcado como baixado`
          : `Lançamento #${l.idLancamentos} reaberto`
      );
      await load();
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao alterar status.', true);
    } finally {
      setBusyToggleId(null);
    }
  };

  const handleBatchBaixar = async () => {
    if (selectedIds.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      const res = await batchBaixarLancamentos({
        ids: selectedIds,
        data_pagamento: batchPayDate || todayISO(),
        forma_pgto: batchFormaPgto || undefined,
      });
      onNotify(`${res.updatedCount} lançamento(s) baixado(s) em lote`);
      setSelectedIds([]);
      await load();
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao baixar lançamentos em lote.', true);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const parsedValor = Number(form.valor.replace(',', '.')) || 0;
    if (!form.descricao.trim()) {
      setFormError('Informe a descrição do lançamento.');
      return;
    }
    if (parsedValor <= 0) {
      setFormError('Informe um valor maior que zero.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        tipo: form.tipo,
        categoria: form.categoria.trim(),
        descricao: form.descricao.trim(),
        clientes_id: form.clientes_id ? Number(form.clientes_id) : null,
        cliente_fornecedor: form.cliente_fornecedor.trim(),
        valor: parsedValor,
        desconto: Number(form.desconto.replace(',', '.')) || 0,
        tipo_desconto: form.tipo_desconto,
        data_vencimento: form.data_vencimento,
        data_pagamento: form.baixado ? form.data_pagamento || form.data_vencimento : null,
        baixado: form.baixado,
        forma_pgto: form.forma_pgto.trim() || 'Pix',
        observacoes: form.observacoes,
        ...(!editing && form.modoRepeticao !== 'unico'
          ? {
              modoRepeticao: form.modoRepeticao,
              repeticoes: Math.max(2, Math.min(24, Number.parseInt(form.repeticoes, 10) || 2)),
            }
          : {}),
      };
      if (editing) {
        await updateLancamento(editing.idLancamentos, payload);
        onNotify(`Lançamento #${editing.idLancamentos} atualizado`);
      } else {
        const res = await createLancamento(payload);
        onNotify(
          (res.createdCount ?? 1) > 1
            ? `${res.createdCount} lançamentos registrados em sequência`
            : `Lançamento #${res.idLancamentos} registrado`
        );
      }
      setModalOpen(false);
      await load();
      onDataChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao salvar lançamento.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (l: DbLancamentoRow) => {
    try {
      await deleteLancamento(l.idLancamentos);
      setConfirmDeleteId(null);
      onNotify(`Lançamento #${l.idLancamentos} removido`);
      await load();
      onDataChanged?.();
    } catch (err) {
      setConfirmDeleteId(null);
      onNotify(err instanceof Error ? err.message : 'Não foi possível excluir.', true);
    }
  };

  const filteredClients = useMemo(() => {
    if (!clientFilter.trim()) return clientesLookup;
    const q = clientFilter.toLowerCase().trim();
    return clientesLookup.filter(
      (c) =>
        c.nomeCliente.toLowerCase().includes(q) ||
        String(c.numero_cadastro) === q.replace(/^#/, '')
    );
  }, [clientesLookup, clientFilter]);

  const parsedValor = Math.max(0, Number(form.valor.replace(',', '.')) || 0);
  const parsedDesc = Math.max(0, Number(form.desconto.replace(',', '.')) || 0);
  const descAmt =
    form.tipo_desconto === 'porcento'
      ? Math.min(parsedValor, (parsedValor * parsedDesc) / 100)
      : Math.min(parsedValor, parsedDesc);
  const liveNet = Math.max(0, parsedValor - descAmt);

  const handleSort = (key: SortKey) => {
    if (sort === key) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(key);
      setDir(key === 'cliente' ? 'asc' : 'desc');
    }
  };

  const SortIcon = ({ col }: { col: SortKey }) =>
    sort === col ? (
      dir === 'asc' ? (
        <ArrowUp className="h-3 w-3 text-[#9A5B13]" />
      ) : (
        <ArrowDown className="h-3 w-3 text-[#9A5B13]" />
      )
    ) : null;

  const allFormas = Array.from(new Set([...DEFAULT_FORMAS, ...formas]));
  const allCategoryFilterOptions = Array.from(
    new Set([...RECEITA_CATEGORIES, ...DESPESA_CATEGORIES, ...categorias])
  );
  const modalCategoryOptions = Array.from(
    new Set([
      ...(form.tipo === 'despesa' ? DESPESA_CATEGORIES : RECEITA_CATEGORIES),
      ...(form.categoria ? [form.categoria] : []),
    ])
  );
  const visibleRows = rows.slice(0, visibleCount);
  const visibleOpenIds = visibleRows.filter((r) => !r.baixado).map((r) => r.idLancamentos);
  const allVisibleOpenSelected =
    visibleOpenIds.length > 0 && visibleOpenIds.every((id) => selectedIds.includes(id));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Lançamentos
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            {tab === 'sql' ? (
              <>
                Fluxo de receitas e despesas da tabela <span className="font-mono">lancamentos</span>
              </>
            ) : tab === 'mei' ? (
              'Apuração mensal das receitas brutas do MEI (Resolução CGSN nº 140/2018)'
            ) : (
              'Resumo financeiro dos agendamentos salvos localmente'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewFinance && (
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
              {localFinanceSlot && (
                <button
                  type="button"
                  onClick={() => setTab('local')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    tab === 'local'
                      ? 'bg-[#111418] text-white'
                      : 'text-[#525B67] hover:text-[#111418]'
                  }`}
                >
                  Resumo local
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab('mei')}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  tab === 'mei'
                    ? 'bg-[#9A5B13] text-white'
                    : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                Relatório MEI
              </button>
            </div>
          )}

          {tab === 'sql' && canCreateEdit && (
            <>
              <button
                type="button"
                onClick={() => openCreate('despesa')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F8C2C2] bg-white px-3 text-xs font-semibold text-[#B42318] transition-colors hover:bg-[#FEE2E2]/40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Despesa</span>
              </button>
              <button
                type="button"
                onClick={() => openCreate('receita')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Receita</span>
              </button>
            </>
          )}
        </div>
      </div>

      {tab === 'mei' && canViewFinance ? (
        <MeiReportView onNotify={onNotify} embedded />
      ) : tab === 'local' && canViewFinance && localFinanceSlot ? (
        localFinanceSlot
      ) : (
        <>
          {/* KPI Strip */}
          {canViewFinance ? (
            <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white sm:grid-cols-4 sm:divide-y-0">
              <div className="p-4">
                <p className="text-xs text-[#6E7785]">Receitas recebidas</p>
                <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
                  {formatBRL(metrics.receitasPagas)}
                </p>
                <p className="font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                  {metrics.filteredCount} de {metrics.total} registros
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-[#6E7785]">Despesas pagas</p>
                <p className="mt-1 font-mono text-xl font-bold text-[#B42318] tabular-nums">
                  {formatBRL(metrics.despesasPagas)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-[#6E7785]">Saldo realizado</p>
                <p
                  className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                    metrics.saldoRealizado >= 0 ? 'text-[#0E7A46]' : 'text-[#B42318]'
                  }`}
                >
                  {formatBRL(metrics.saldoRealizado)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-[#6E7785]">Em aberto ({metrics.totalAbertos})</p>
                <p className="mt-1 font-mono text-xl font-bold text-[#9A5B13] tabular-nums">
                  {formatBRL(metrics.receitasAbertas)}
                </p>
                {metrics.despesasAbertas > 0 && (
                  <p className="font-mono text-[10.5px] text-[#B42318] tabular-nums">
                    A pagar: {formatBRL(metrics.despesasAbertas)}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 divide-x divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
              <div className="p-4">
                <p className="text-xs text-[#6E7785]">Registros filtrados</p>
                <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
                  {metrics.filteredCount}{' '}
                  <span className="text-xs font-normal text-[#6E7785]">de {metrics.total}</span>
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-[#6E7785]">Lançamentos em aberto</p>
                <p className="mt-1 font-mono text-xl font-bold text-[#9A5B13] tabular-nums">
                  {metrics.totalAbertos}
                </p>
              </div>
            </div>
          )}

          {/* Search & Filters */}
          <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 xl:flex-row xl:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por descrição, cliente/fornecedor, #cadastro, forma ou ID..."
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={tipoFilter}
                onChange={(e) => {
                  setTipoFilter(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filtrar por tipo"
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
              >
                <option value="todos">Tipo: Todos</option>
                <option value="receita">Receitas</option>
                <option value="despesa">Despesas</option>
              </select>
              <select
                value={baixadoFilter}
                onChange={(e) => {
                  setBaixadoFilter(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filtrar por baixa"
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
              >
                <option value="todos">Situação: Todas</option>
                <option value="pago">Baixados / Pagos</option>
                <option value="aberto">Em aberto</option>
              </select>
              <select
                value={formaFilter}
                onChange={(e) => {
                  setFormaFilter(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filtrar por forma de pagamento"
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
              >
                <option value="todos">Forma: Todas</option>
                {formas.map((f) => (
                  <option key={f} value={f.toLowerCase()}>
                    {f}
                  </option>
                ))}
              </select>
              <select
                value={categoriaFilter}
                onChange={(e) => {
                  setCategoriaFilter(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filtrar por categoria"
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
              >
                <option value="todos">Categoria: Todas</option>
                {allCategoryFilterOptions.map((c) => (
                  <option key={c} value={c.toLowerCase()}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={yearFilter}
                onChange={(e) => {
                  setYearFilter(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                aria-label="Filtrar por ano"
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
              >
                <option value="todos">Ano: Todos</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              {canViewFinance && categoryBreakdown.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCatBreakdown((v) => !v)}
                  className={`h-9 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
                    showCatBreakdown
                      ? 'border-[#9A5B13] bg-[#FBF4EB] text-[#9A5B13]'
                      : 'border-[#DCE0E6] bg-white text-[#525B67] hover:text-[#111418]'
                  }`}
                >
                  Categorias ({categoryBreakdown.length})
                </button>
              )}
            </div>
          </div>

          {canViewFinance && showCatBreakdown && categoryBreakdown.length > 0 && (
            <div className="grid gap-2.5 rounded-xl border border-[#E3E6EC] bg-white p-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {categoryBreakdown.map((cb) => {
                const isDesp = cb.tipo === 'despesa';
                return (
                  <button
                    key={`${cb.tipo}-${cb.categoria}`}
                    type="button"
                    onClick={() => {
                      setCategoriaFilter(cb.categoria.toLowerCase());
                      setTipoFilter(cb.tipo);
                    }}
                    className="flex items-center justify-between rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3 py-2 text-left transition-colors hover:border-[#9A5B13]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#111418]">{cb.categoria}</p>
                      <p className="text-[10.5px] text-[#6E7785]">
                        {isDesp ? 'Despesa' : 'Receita'} · {cb.qtd} reg.
                        {cb.aberto > 0 ? ` · Aberto: ${formatBRL(cb.aberto)}` : ''}
                      </p>
                    </div>
                    <span
                      className={`ml-2 shrink-0 font-mono text-xs font-bold tabular-nums ${
                        isDesp ? 'text-[#B42318]' : 'text-[#0E7A46]'
                      }`}
                    >
                      {formatBRL(cb.pago)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {canCreateEdit && selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#B7DFC9] bg-[#E7F3EC]/60 px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#0E7A46]">
                  {selectedIds.length} lançamento(s) em aberto selecionado(s)
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-[11px] font-medium text-[#525B67] underline hover:text-[#111418]"
                >
                  Limpar seleção
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={batchPayDate}
                  onChange={(e) => setBatchPayDate(e.target.value)}
                  aria-label="Data da baixa em lote"
                  className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2 font-mono text-xs text-[#111418]"
                />
                <select
                  value={batchFormaPgto}
                  onChange={(e) => setBatchFormaPgto(e.target.value)}
                  aria-label="Forma de pagamento da baixa em lote"
                  className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2 text-xs text-[#111418]"
                >
                  <option value="">Manter forma atual</option>
                  {allFormas.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void handleBatchBaixar()}
                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0E7A46] px-3 text-xs font-semibold text-white hover:bg-[#0B6339] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{batchBusy ? 'Baixando...' : 'Baixar selecionados'}</span>
                </button>
              </div>
            </div>
          )}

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
                    {canCreateEdit && (
                      <th className="w-9 px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          disabled={visibleOpenIds.length === 0}
                          checked={allVisibleOpenSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedIds((prev) =>
                                Array.from(new Set([...prev, ...visibleOpenIds]))
                              );
                            } else {
                              setSelectedIds((prev) =>
                                prev.filter((id) => !visibleOpenIds.includes(id))
                              );
                            }
                          }}
                          title="Selecionar todos em aberto nesta página"
                          aria-label="Selecionar todos os lançamentos em aberto"
                          className="h-3.5 w-3.5 accent-[#0E7A46]"
                        />
                      </th>
                    )}
                    <th className="px-3.5 py-2.5 font-medium">
                      <button
                        type="button"
                        onClick={() => handleSort('id')}
                        className="inline-flex items-center gap-1 hover:text-[#111418]"
                      >
                        ID <SortIcon col="id" />
                      </button>
                    </th>
                    <th className="px-3.5 py-2.5 font-medium">Tipo</th>
                    <th className="px-3.5 py-2.5 font-medium">
                      <button
                        type="button"
                        onClick={() => handleSort('data')}
                        className="inline-flex items-center gap-1 hover:text-[#111418]"
                      >
                        Venc. / Pgto <SortIcon col="data" />
                      </button>
                    </th>
                    <th className="px-3.5 py-2.5 font-medium">Descrição</th>
                    <th className="hidden px-3.5 py-2.5 font-medium md:table-cell">
                      <button
                        type="button"
                        onClick={() => handleSort('cliente')}
                        className="inline-flex items-center gap-1 hover:text-[#111418]"
                      >
                        Cliente / Fornecedor <SortIcon col="cliente" />
                      </button>
                    </th>
                    <th className="hidden px-3.5 py-2.5 font-medium lg:table-cell">Forma</th>
                    <th className="px-3.5 py-2.5 text-center font-medium">Situação</th>
                    {canViewFinance && (
                      <th className="px-3.5 py-2.5 text-right font-medium">
                        <button
                          type="button"
                          onClick={() => handleSort('valor')}
                          className="inline-flex items-center gap-1 hover:text-[#111418]"
                        >
                          Valor <SortIcon col="valor" />
                        </button>
                      </th>
                    )}
                    {(canCreateEdit || canDelete) && (
                      <th className="px-3.5 py-2.5 text-right font-medium">Ações</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {loading && rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center text-[#6E7785]">
                        Carregando lançamentos...
                      </td>
                    </tr>
                  ) : visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center text-[#6E7785]">
                        Nenhum lançamento encontrado.
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map((l) => {
                      const isDesp = l.tipo === 'despesa';
                      const isConfirming = confirmDeleteId === l.idLancamentos;
                      const isBusy = busyToggleId === l.idLancamentos;
                      const isSelected = selectedIds.includes(l.idLancamentos);
                      return (
                        <tr key={l.idLancamentos} className="transition-colors hover:bg-[#FAFBFD]">
                          {canCreateEdit && (
                            <td className="px-3 py-2.5 text-center">
                              {!l.baixado && (
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={(e) => {
                                    setSelectedIds((prev) =>
                                      e.target.checked
                                        ? [...prev, l.idLancamentos]
                                        : prev.filter((id) => id !== l.idLancamentos)
                                    );
                                  }}
                                  aria-label={`Selecionar lançamento #${l.idLancamentos}`}
                                  className="h-3.5 w-3.5 accent-[#0E7A46]"
                                />
                              )}
                            </td>
                          )}
                          <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#6E7785] tabular-nums">
                            #{l.idLancamentos}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5">
                            <span
                              className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                isDesp
                                  ? 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                                  : 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]'
                              }`}
                            >
                              {isDesp ? 'Despesa' : 'Receita'}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-[#525B67] tabular-nums">
                            <p>{l.data_vencimento ? formatDateBR(l.data_vencimento) : '—'}</p>
                            {l.baixado &&
                              l.data_pagamento &&
                              l.data_pagamento !== l.data_vencimento && (
                                <p className="text-[10px] text-[#0E7A46]">
                                  pg {formatDateBR(l.data_pagamento)}
                                </p>
                              )}
                          </td>
                          <td className="max-w-[230px] px-3.5 py-2.5">
                            <p className="truncate font-medium text-[#111418]">{l.descricao}</p>
                            {(l.categoria || l.parcela_total || l.observacoes) && (
                              <p className="truncate text-[10.5px] text-[#6E7785]">
                                {[
                                  l.categoria,
                                  l.parcela_atual && l.parcela_total
                                    ? `Parcela ${l.parcela_atual}/${l.parcela_total}`
                                    : '',
                                  l.observacoes,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </td>
                          <td className="hidden max-w-[180px] truncate px-3.5 py-2.5 text-[#525B67] md:table-cell">
                            {l.clienteNumeroCadastro !== null && (
                              <span className="mr-1 font-mono text-[11px] font-semibold text-[#9A5B13] tabular-nums">
                                #{l.clienteNumeroCadastro}
                              </span>
                            )}
                            <span className="text-[#111418]">
                              {l.cliente_fornecedor || '—'}
                            </span>
                          </td>
                          <td className="hidden whitespace-nowrap px-3.5 py-2.5 text-[11px] text-[#525B67] lg:table-cell">
                            {l.forma_pgto || '—'}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-center">
                            {canCreateEdit ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleToggleBaixado(l)}
                                title="Clique para alternar entre baixado e em aberto"
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-opacity hover:opacity-85 disabled:opacity-40 ${
                                  l.baixado
                                    ? 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]'
                                    : 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]'
                                }`}
                              >
                                {l.baixado ? (
                                  <>
                                    <CheckCircle2 className="h-3 w-3" />
                                    <span>Baixado</span>
                                  </>
                                ) : (
                                  <>
                                    <Clock className="h-3 w-3" />
                                    <span>Em aberto</span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${
                                  l.baixado
                                    ? 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]'
                                    : 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]'
                                }`}
                              >
                                {l.baixado ? (
                                  <>
                                    <CheckCircle2 className="h-3 w-3" />
                                    <span>Baixado</span>
                                  </>
                                ) : (
                                  <>
                                    <Clock className="h-3 w-3" />
                                    <span>Em aberto</span>
                                  </>
                                )}
                              </span>
                            )}
                          </td>
                          {canViewFinance && (
                            <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono tabular-nums">
                              <p
                                className={`font-semibold ${
                                  isDesp ? 'text-[#B42318]' : 'text-[#0E7A46]'
                                }`}
                              >
                                {isDesp ? '- ' : ''}
                                {formatBRL(l.valorLiquido)}
                              </p>
                              {l.valor_desconto > 0 && l.valor_desconto !== l.valor && (
                                <p className="text-[10px] text-[#6E7785] line-through">
                                  {formatBRL(l.valor)}
                                </p>
                              )}
                            </td>
                          )}
                          {(canCreateEdit || canDelete) && (
                            <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                              {isConfirming ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(l)}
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
                                  {canCreateEdit && (
                                    <button
                                      type="button"
                                      title="Editar lançamento"
                                      onClick={() => openEdit(l)}
                                      className="rounded-md p-1.5 text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button
                                      type="button"
                                      title="Excluir lançamento"
                                      onClick={() => setConfirmDeleteId(l.idLancamentos)}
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

            {visibleCount < rows.length && (
              <div className="flex items-center justify-center gap-3 border-t border-[#ECEFF3] bg-[#FAFBFD] px-4 py-3">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="rounded-lg border border-[#DCE0E6] bg-white px-3.5 py-1.5 text-xs font-medium text-[#111418] hover:bg-[#F0F2F5]"
                >
                  Carregar mais ({rows.length - visibleCount} restantes)
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleCount(rows.length)}
                  className="text-xs font-medium text-[#9A5B13] hover:underline"
                >
                  Mostrar todos
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* Modal Novo / Editar Lançamento */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? `Editar lançamento #${editing.idLancamentos}` : 'Novo lançamento'}
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-[#9A5B13]" />
                <h2 className="text-sm font-bold text-[#111418]">
                  {editing
                    ? `Editar lançamento #${editing.idLancamentos}`
                    : form.tipo === 'despesa'
                      ? 'Nova despesa'
                      : 'Nova receita'}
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
              {formError && (
                <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-[#B42318]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      tipo: 'receita',
                      categoria: DESPESA_CATEGORIES.includes(f.categoria)
                        ? RECEITA_CATEGORIES[0]
                        : f.categoria || RECEITA_CATEGORIES[0],
                    }))
                  }
                  className={`h-9 rounded-lg border font-semibold transition-colors ${
                    form.tipo === 'receita'
                      ? 'border-[#0E7A46] bg-[#E7F3EC] text-[#0E7A46]'
                      : 'border-[#DCE0E6] bg-white text-[#525B67]'
                  }`}
                >
                  Receita
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      tipo: 'despesa',
                      categoria: RECEITA_CATEGORIES.includes(f.categoria)
                        ? DESPESA_CATEGORIES[0]
                        : f.categoria || DESPESA_CATEGORIES[0],
                    }))
                  }
                  className={`h-9 rounded-lg border font-semibold transition-colors ${
                    form.tipo === 'despesa'
                      ? 'border-[#B42318] bg-[#FEE2E2] text-[#B42318]'
                      : 'border-[#DCE0E6] bg-white text-[#525B67]'
                  }`}
                >
                  Despesa
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-[#111418]">Descrição *</label>
                  <input
                    type="text"
                    required
                    maxLength={255}
                    value={form.descricao}
                    onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))}
                    placeholder={
                      form.tipo === 'despesa'
                        ? 'Ex.: Compra de insumos / aluguel / energia'
                        : 'Ex.: Polimento técnico / Fatura de OS'
                    }
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Categoria</label>
                  <select
                    value={form.categoria}
                    onChange={(e) => setForm((f) => ({ ...f, categoria: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    {modalCategoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Optional client picker */}
              <div className="space-y-1.5">
                <label className="block font-semibold text-[#111418]">
                  Vincular cliente (opcional ·{' '}
                  <span className="font-mono font-normal">clientes_id</span>)
                </label>
                <input
                  type="text"
                  value={clientFilter}
                  onChange={(e) => setClientFilter(e.target.value)}
                  placeholder="Filtrar cliente por nome ou Nº cadastro..."
                  className="h-8 w-full rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                />
                <select
                  value={form.clientes_id}
                  onChange={(e) => {
                    const idStr = e.target.value;
                    const match = clientesLookup.find((c) => String(c.idClientes) === idStr);
                    setForm((f) => ({
                      ...f,
                      clientes_id: idStr,
                      cliente_fornecedor: match ? match.nomeCliente : f.cliente_fornecedor,
                    }));
                  }}
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                >
                  <option value="">Nenhum cliente vinculado</option>
                  {filteredClients.map((c) => (
                    <option key={c.idClientes} value={c.idClientes}>
                      Nº {c.numero_cadastro} · {c.nomeCliente}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-[#111418]">
                  Cliente / Fornecedor (<span className="font-mono font-normal">cliente_fornecedor</span>)
                </label>
                <input
                  type="text"
                  maxLength={255}
                  value={form.cliente_fornecedor}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, cliente_fornecedor: e.target.value }))
                  }
                  placeholder="Nome do cliente ou fornecedor"
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Valor (R$) *</label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={form.valor}
                    onChange={(e) => setForm((f) => ({ ...f, valor: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Desconto</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.desconto}
                    onChange={(e) => setForm((f) => ({ ...f, desconto: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Tipo desc.</label>
                  <select
                    value={form.tipo_desconto}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        tipo_desconto: e.target.value === 'porcento' ? 'porcento' : 'real',
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="real">R$ (real)</option>
                    <option value="porcento">% (porcento)</option>
                  </select>
                </div>
              </div>

              {parsedDesc > 0 && (
                <div className="flex items-center justify-between rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3 py-2 text-[11px]">
                  <span className="text-[#525B67]">Valor líquido após desconto</span>
                  <span className="font-mono font-bold text-[#0E7A46] tabular-nums">
                    {formatBRL(liveNet)}
                  </span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Vencimento *</label>
                  <input
                    type="date"
                    required
                    value={form.data_vencimento}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, data_vencimento: e.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Forma de pagamento
                  </label>
                  <input
                    type="text"
                    list="star-formas-pgto"
                    maxLength={100}
                    value={form.forma_pgto}
                    onChange={(e) => setForm((f) => ({ ...f, forma_pgto: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                  <datalist id="star-formas-pgto">
                    {allFormas.map((pm) => (
                      <option key={pm} value={pm} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Pagamento</label>
                  <input
                    type="date"
                    disabled={!form.baixado}
                    value={form.baixado ? form.data_pagamento : ''}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, data_pagamento: e.target.value }))
                    }
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-[#111418] outline-none focus:border-[#9A5B13] disabled:bg-[#F5F6F8] disabled:opacity-55"
                  />
                </div>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3 py-2 font-medium text-[#111418]">
                <input
                  type="checkbox"
                  checked={form.baixado}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      baixado: e.target.checked,
                      data_pagamento:
                        e.target.checked && !f.data_pagamento
                          ? f.data_vencimento || todayISO()
                          : f.data_pagamento,
                    }))
                  }
                  className="h-4 w-4 accent-[#0E7A46]"
                />
                <span>
                  {!editing && form.modoRepeticao !== 'unico'
                    ? '1ª parcela / ocorrência já baixada'
                    : 'Lançamento já baixado / pago'}
                </span>
              </label>

              {!editing && (
                <div className="space-y-2 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-[#111418]">
                        Parcelamento / Recorrência
                      </label>
                      <select
                        value={form.modoRepeticao}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            modoRepeticao: e.target.value as LancFormState['modoRepeticao'],
                          }))
                        }
                        className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418]"
                      >
                        <option value="unico">Lançamento único</option>
                        <option value="parcelar">Parcelar valor total em Nx mensais</option>
                        <option value="recorrente">Repetir valor mensalmente (despesa/receita fixa)</option>
                      </select>
                    </div>
                    {form.modoRepeticao !== 'unico' && (
                      <div>
                        <label className="mb-1 block font-semibold text-[#111418]">
                          Parcelas / Meses
                        </label>
                        <input
                          type="number"
                          min="2"
                          max="24"
                          value={form.repeticoes}
                          onChange={(e) => setForm((f) => ({ ...f, repeticoes: e.target.value }))}
                          className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-xs text-[#111418]"
                        />
                      </div>
                    )}
                  </div>
                  {form.modoRepeticao !== 'unico' && liveNet > 0 && (
                    <p className="text-[11px] text-[#525B67]">
                      {(() => {
                        const qty = Math.max(2, Math.min(24, Number.parseInt(form.repeticoes, 10) || 2));
                        return form.modoRepeticao === 'parcelar'
                          ? `Gerará ${qty} parcelas de ~${formatBRL(liveNet / qty)} (total ${formatBRL(liveNet)}).`
                          : `Gerará ${qty} lançamentos mensais de ${formatBRL(liveNet)} cada.`;
                      })()}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1 block font-semibold text-[#111418]">Observações</label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={form.observacoes}
                  onChange={(e) => setForm((f) => ({ ...f, observacoes: e.target.value }))}
                  className="w-full rounded-lg border border-[#DCE0E6] bg-white p-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                />
              </div>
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
                {saving ? 'Salvando...' : editing ? 'Salvar alterações' : 'Registrar lançamento'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
