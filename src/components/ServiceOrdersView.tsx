import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DbOsDetail, StudioSettings } from '../types';
import {
  type DbEmitente,
  type DbLookupOptions,
  type DbOsListRow,
  type DbVehicleHistory,
  createOs,
  fetchLookups,
  fetchOsList,
  fetchVehicleHistory,
  updateOsStatus,
} from '../utils/starModulesApi';
import { fetchDbOsDetail } from '../utils/starDbApi';
import { formatBRL, formatDateBR } from '../utils/whatsapp';
import { OsDetailModal } from './OsDetailModal';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ClipboardList,
  Eye,
  History,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface ServiceOrdersViewProps {
  canCreateEdit?: boolean;
  canViewFinance?: boolean;
  canUseEditor?: boolean;
  settings?: StudioSettings;
  emitente?: DbEmitente | null;
  onOpenDbOsInEditor: (os: DbOsDetail) => void;
  onNotify: (message: string, isError?: boolean) => void;
  onDataChanged?: () => void;
}

type SortKey = 'data' | 'numero_os' | 'idOs' | 'cliente' | 'valor';

const OS_STATUS_OPTIONS = [
  'Orçamento',
  'Aberto',
  'Em Andamento',
  'Aguardando Peças',
  'Finalizado',
  'Faturado',
  'Cancelado',
] as const;

const PAYMENT_METHODS = [
  'Pix',
  'Dinheiro',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Transferência',
  'Boleto',
] as const;

const PAGE_SIZE = 30;

function todayISO(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function addMonthsISO(baseIso: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseIso.trim());
  const ref = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  const day = ref.getDate();
  const target = new Date(ref.getFullYear(), ref.getMonth() + months, 1);
  const maxDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, maxDay));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${target.getFullYear()}-${p(target.getMonth() + 1)}-${p(target.getDate())}`;
}

function getStatusBadge(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'faturado' || s === 'finalizado') {
    return 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]';
  }
  if (s === 'cancelado') {
    return 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]';
  }
  if (s === 'orçamento' || s === 'orcamento') {
    return 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]';
  }
  return 'border-[#DCE0E6] bg-[#F0F2F5] text-[#525B67]';
}

interface DraftOsServiceItem {
  key: string;
  servicos_id: number;
  nome: string;
  quantidade: number;
  preco: number;
}

interface DraftOsProductItem {
  key: string;
  produtos_id: number;
  descricao: string;
  unidade: string;
  quantidade: number;
}

export function ServiceOrdersView({
  canCreateEdit = true,
  canViewFinance = true,
  canUseEditor = true,
  settings,
  emitente,
  onOpenDbOsInEditor,
  onNotify,
  onDataChanged,
}: ServiceOrdersViewProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [faturadoFilter, setFaturadoFilter] = useState('todos');
  const [yearFilter, setYearFilter] = useState('todos');
  const [sort, setSort] = useState<SortKey>('numero_os');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [orders, setOrders] = useState<DbOsListRow[]>([]);
  const [years, setYears] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [metrics, setMetrics] = useState({
    total: 0,
    faturadas: 0,
    abertas: 0,
    canceladas: 0,
    valorTotal: 0,
    valorFiltrado: 0,
    nextNumeroOs: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Detail modal
  const [selectedOsId, setSelectedOsId] = useState<number | null>(null);
  const [osDetail, setOsDetail] = useState<DbOsDetail | null>(null);
  const [osLoading, setOsLoading] = useState(false);
  const [osError, setOsError] = useState('');

  // Create OS modal
  const [lookups, setLookups] = useState<DbLookupOptions | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [clientFilter, setClientFilter] = useState('');
  const [clientesId, setClientesId] = useState('');
  const [idCarros, setIdCarros] = useState('0');
  const [dataInicial, setDataInicial] = useState(todayISO());
  const [dataFinal, setDataFinal] = useState('');
  const [garantia, setGarantia] = useState('');
  const [status, setStatus] = useState<string>('Aberto');
  const [faturado, setFaturado] = useState(false);
  const [pickedServiceId, setPickedServiceId] = useState('');
  const [items, setItems] = useState<DraftOsServiceItem[]>([]);
  const [pickedProductId, setPickedProductId] = useState('');
  const [extraProducts, setExtraProducts] = useState<DraftOsProductItem[]>([]);
  const [vehicleHistory, setVehicleHistory] = useState<DbVehicleHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [manualValor, setManualValor] = useState('0');
  const [desconto, setDesconto] = useState('0');
  const [tipoDesconto, setTipoDesconto] = useState<'real' | 'porcento'>('real');
  const [descricaoProduto, setDescricaoProduto] = useState('');
  const [defeito, setDefeito] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [laudoTecnico, setLaudoTecnico] = useState('');
  const [quantidadeMeses, setQuantidadeMeses] = useState('');
  const [bancoCouro, setBancoCouro] = useState<'none' | 'sim' | 'nao'>('none');
  const [proximaManut, setProximaManut] = useState('');
  const [gerarLancamento, setGerarLancamento] = useState(false);
  const [formaPgto, setFormaPgto] = useState<string>('Pix');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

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
      const res = await fetchOsList({
        search: debouncedSearch,
        status: statusFilter,
        faturado: faturadoFilter,
        year: yearFilter,
        sort,
        dir,
      });
      setOrders(res.orders);
      setMetrics(res.metrics);
      setYears(res.years);
      setStatuses(res.statuses);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar ordens de serviço.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, faturadoFilter, yearFilter, sort, dir]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleOpenDetail = useCallback(async (idOs: number) => {
    setSelectedOsId(idOs);
    setOsDetail(null);
    setOsError('');
    setOsLoading(true);
    try {
      const detail = await fetchDbOsDetail(idOs);
      setOsDetail(detail);
    } catch (err) {
      setOsError(err instanceof Error ? err.message : 'Não foi possível carregar os detalhes.');
    } finally {
      setOsLoading(false);
    }
  }, []);

  const handleInlineStatus = async (row: DbOsListRow, nextStatus: string) => {
    try {
      const nextFat = nextStatus === 'Faturado' ? true : nextStatus === 'Cancelado' ? false : row.faturado;
      await updateOsStatus(row.idOs, nextStatus, nextFat);
      onNotify(`OS ${String(row.numero_os).padStart(2, '0')} atualizada para ${nextStatus}`);
      await load();
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar status da OS.', true);
    }
  };

  const openCreateModal = async () => {
    setClientFilter('');
    setClientesId('');
    setIdCarros('0');
    setDataInicial(todayISO());
    setDataFinal('');
    setGarantia('');
    setStatus('Aberto');
    setFaturado(false);
    setPickedServiceId('');
    setItems([]);
    setPickedProductId('');
    setExtraProducts([]);
    setVehicleHistory(null);
    setManualValor('0');
    setDesconto('0');
    setTipoDesconto('real');
    setDescricaoProduto('');
    setDefeito('');
    setObservacoes('');
    setLaudoTecnico('');
    setQuantidadeMeses('');
    setBancoCouro('none');
    setProximaManut('');
    setGerarLancamento(false);
    setFormaPgto('Pix');
    setFormError('');
    setCreateOpen(true);

    if (!lookups) {
      try {
        const data = await fetchLookups();
        setLookups(data);
      } catch {
        // Handled on submit
      }
    }
  };

  useEffect(() => {
    if (!createOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCreateOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [createOpen]);

  useEffect(() => {
    const cid = Number(idCarros);
    if (!createOpen || !cid || cid <= 0) {
      setVehicleHistory(null);
      setHistoryLoading(false);
      return;
    }
    let active = true;
    setHistoryLoading(true);
    void fetchVehicleHistory({ idCarros: cid })
      .then((hist) => {
        if (active) setVehicleHistory(hist);
      })
      .catch(() => {
        if (active) setVehicleHistory(null);
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [createOpen, idCarros]);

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

  const clientCars = useMemo(() => {
    const cid = Number(clientesId);
    if (!cid || !lookups) return [];
    return lookups.carros.filter((v) => v.idClientes === cid);
  }, [clientesId, lookups]);

  const handleAddServiceItem = () => {
    const sid = Number(pickedServiceId);
    if (!sid || !lookups) return;
    const srv = lookups.servicos.find((s) => s.idServicos === sid);
    if (!srv) return;
    setItems((prev) => [
      ...prev,
      {
        key: `${sid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        servicos_id: srv.idServicos,
        nome: srv.nome,
        quantidade: 1,
        preco: srv.preco,
      },
    ]);
    setPickedServiceId('');
  };

  const handleAddProductItem = () => {
    const pid = Number(pickedProductId);
    if (!pid || !lookups) return;
    const prod = lookups.produtos.find((p) => p.idProdutos === pid);
    if (!prod) return;
    setExtraProducts((prev) => [
      ...prev,
      {
        key: `${pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        produtos_id: prod.idProdutos,
        descricao: prod.descricao,
        unidade: prod.unidade || 'UN',
        quantidade: 1,
      },
    ]);
    setPickedProductId('');
  };

  const grossTotal =
    items.length > 0
      ? items.reduce((s, it) => s + it.quantidade * it.preco, 0)
      : Math.max(0, Number(manualValor.replace(',', '.')) || 0);
  const descNum = Math.max(0, Number(desconto.replace(',', '.')) || 0);
  const descAmt =
    tipoDesconto === 'porcento'
      ? Math.min(grossTotal, (grossTotal * descNum) / 100)
      : Math.min(grossTotal, descNum);
  const netTotal = Math.max(0, grossTotal - descAmt);

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!clientesId) {
      setFormError('Selecione um cliente válido.');
      return;
    }

    setSaving(true);
    try {
      const res = await createOs({
        clientes_id: Number(clientesId),
        idCarros: Number(idCarros) || 0,
        dataInicial,
        dataFinal: dataFinal || null,
        garantia: garantia.trim(),
        status,
        faturado: faturado || status === 'Faturado',
        servicos: items.map((it) => ({
          servicos_id: it.servicos_id,
          servico: it.nome,
          quantidade: it.quantidade,
          preco: it.preco,
        })),
        produtos: extraProducts.map((p) => ({
          produtos_id: p.produtos_id,
          quantidade: p.quantidade,
        })),
        valorTotal: items.length === 0 ? grossTotal : undefined,
        desconto: descNum,
        tipo_desconto: tipoDesconto,
        descricaoProduto,
        defeito,
        observacoes,
        laudoTecnico,
        quantidade_meses: quantidadeMeses ? Number(quantidadeMeses) : null,
        banco_couro: bancoCouro === 'sim' ? true : bancoCouro === 'nao' ? false : null,
        proxima_data_manutencao: proximaManut || null,
        gerarLancamento,
        forma_pgto: formaPgto,
      });
      setCreateOpen(false);
      onNotify(
        gerarLancamento
          ? `OS ${String(res.numero_os).padStart(2, '0')} (ID #${res.idOs}) e lançamento financeiro criados`
          : `OS ${String(res.numero_os).padStart(2, '0')} (ID #${res.idOs}) criada com sucesso`
      );
      await load();
      onDataChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao criar ordem de serviço.');
    } finally {
      setSaving(false);
    }
  };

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

  const isFiltered =
    debouncedSearch.trim() !== '' ||
    statusFilter !== 'todos' ||
    faturadoFilter !== 'todos' ||
    yearFilter !== 'todos';

  const visibleRows = orders.slice(0, visibleCount);
  const filterStatuses = Array.from(new Set([...statuses, ...OS_STATUS_OPTIONS]));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Ordens de Serviço
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Numeração cronológica sequencial (<span className="font-mono">OS 01</span> →{' '}
            <span className="font-mono">OS {String(Math.max(1, metrics.nextNumeroOs - 1)).padStart(2, '0')}</span>)
            com <span className="font-mono">idOs</span> original preservado
          </p>
        </div>
        {canCreateEdit && (
          <button
            type="button"
            onClick={() => void openCreateModal()}
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932] sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nova OS ({String(metrics.nextNumeroOs).padStart(2, '0')})</span>
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div
        className={`grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white sm:divide-y-0 ${
          canViewFinance ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
        }`}
      >
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Total de OS</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
            {metrics.total}
          </p>
          <p className="text-[10.5px] text-[#6E7785] tabular-nums">
            Próx.{' '}
            <span className="font-mono font-semibold text-[#9A5B13]">
              OS {String(metrics.nextNumeroOs).padStart(2, '0')}
            </span>
            {metrics.canceladas > 0 ? (
              <span className="text-[#B42318]"> · {metrics.canceladas} cancelada(s)</span>
            ) : null}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Faturadas</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
            {metrics.faturadas}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Em aberto</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#9A5B13] tabular-nums">
            {metrics.abertas}
          </p>
        </div>
        {canViewFinance && (
          <div className="p-4">
            <p className="text-xs text-[#6E7785]">
              {isFiltered ? 'Valor filtrado' : 'Valor total (exceto cancel.)'}
            </p>
            <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
              {formatBRL(isFiltered ? metrics.valorFiltrado : metrics.valorTotal)}
            </p>
            {isFiltered && (
              <p className="font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                Total geral: {formatBRL(metrics.valorTotal)}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por OS 42, #cadastro, cliente, placa, modelo ou serviço..."
            className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            aria-label="Filtrar por status"
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
          >
            <option value="todos">Status: Todos</option>
            {filterStatuses.map((s) => (
              <option key={s} value={s.toLowerCase()}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={faturadoFilter}
            onChange={(e) => {
              setFaturadoFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            aria-label="Filtrar por faturamento"
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
          >
            <option value="todos">Faturamento: Todos</option>
            <option value="sim">Somente faturadas</option>
            <option value="nao">Não faturadas</option>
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
          <span className="font-mono text-[11px] text-[#6E7785] tabular-nums">
            {orders.length} OS
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Orders Table */}
      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('numero_os')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Nº OS <SortIcon col="numero_os" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('data')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Abertura <SortIcon col="data" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('cliente')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Cliente <SortIcon col="cliente" />
                  </button>
                </th>
                <th className="hidden px-3.5 py-2.5 font-medium md:table-cell">Veículo / Placa</th>
                <th className="hidden px-3.5 py-2.5 font-medium lg:table-cell">Serviços</th>
                <th className="px-3.5 py-2.5 font-medium">Status</th>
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
                <th className="px-3.5 py-2.5 text-right font-medium">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF3]">
              {loading && orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-[#6E7785]">
                    Carregando ordens de serviço...
                  </td>
                </tr>
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-[#6E7785]">
                    Nenhuma ordem de serviço encontrada.
                  </td>
                </tr>
              ) : (
                visibleRows.map((o) => (
                  <tr
                    key={o.idOs}
                    onClick={() => void handleOpenDetail(o.idOs)}
                    className="cursor-pointer transition-colors hover:bg-[#FAFBFD]"
                  >
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-mono tabular-nums">
                      <div className="font-bold text-[#111418]">
                        OS {String(o.numero_os).padStart(2, '0')}
                      </div>
                      <div className="text-[10px] text-[#8A94A3]">ID #{o.idOs}</div>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[#525B67] tabular-nums">
                      <p>{o.dataInicial ? formatDateBR(o.dataInicial) : '—'}</p>
                      {o.dataFinal && o.dataFinal !== o.dataInicial && (
                        <p className="text-[10px] text-[#6E7785]">
                          fim {formatDateBR(o.dataFinal)}
                        </p>
                      )}
                    </td>
                    <td className="max-w-[180px] truncate px-3.5 py-2.5 font-medium text-[#111418]">
                      {o.clienteNome}
                    </td>
                    <td className="hidden max-w-[175px] px-3.5 py-2.5 md:table-cell">
                      <p className="truncate text-[#111418]">{o.veiculo || '—'}</p>
                      <p className="font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                        {o.placa || (o.vehicleFallbackUsed ? 'Legado sem idCarros' : '—')}
                      </p>
                    </td>
                    <td className="hidden max-w-[230px] px-3.5 py-2.5 text-[11px] text-[#525B67] lg:table-cell">
                      {o.servicosResumo.length === 0 ? (
                        <span className="text-[#6E7785]">—</span>
                      ) : (
                        <p className="truncate">
                          {o.servicosResumo.slice(0, 2).join(', ')}
                          {o.servicosResumo.length > 2
                            ? ` +${o.servicosResumo.length - 2}`
                            : ''}
                        </p>
                      )}
                    </td>
                    <td
                      className="whitespace-nowrap px-3.5 py-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canCreateEdit ? (
                        <select
                          value={o.status}
                          onChange={(e) => void handleInlineStatus(o, e.target.value)}
                          aria-label={`Status da OS ${String(o.numero_os).padStart(2, '0')}`}
                          className={`h-7 rounded-md border px-2 text-[10.5px] font-semibold outline-none ${getStatusBadge(
                            o.status
                          )}`}
                        >
                          {OS_STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${getStatusBadge(
                            o.status
                          )}`}
                        >
                          {o.status}
                        </span>
                      )}
                    </td>
                    {canViewFinance && (
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono tabular-nums">
                        <p className="font-semibold text-[#111418]">{formatBRL(o.valorTotal)}</p>
                        {(o.custoInsumos ?? 0) > 0 ? (
                          <p className="text-[10px] text-[#0E7A46]">
                            Líq. {formatBRL(o.margemOs ?? Math.max(0, o.valorTotal - (o.custoInsumos ?? 0)))}
                          </p>
                        ) : o.desconto > 0 ? (
                          <p className="text-[10px] text-[#9A5B13]">c/ desconto</p>
                        ) : null}
                      </td>
                    )}
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleOpenDetail(o.idOs);
                        }}
                        title="Abrir detalhes da OS"
                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E6] bg-white px-2 py-1 text-[11px] font-medium text-[#111418] hover:bg-[#F0F2F5]"
                      >
                        <Eye className="h-3 w-3" />
                        <span className="hidden xl:inline">Abrir</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {visibleCount < orders.length && (
          <div className="flex items-center justify-center gap-3 border-t border-[#ECEFF3] bg-[#FAFBFD] px-4 py-3">
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="rounded-lg border border-[#DCE0E6] bg-white px-3.5 py-1.5 text-xs font-medium text-[#111418] hover:bg-[#F0F2F5]"
            >
              Carregar mais ({orders.length - visibleCount} restantes)
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(orders.length)}
              className="text-xs font-medium text-[#9A5B13] hover:underline"
            >
              Mostrar todas
            </button>
          </div>
        )}
      </div>

      {/* Existing OS Detail Modal */}
      {selectedOsId !== null && (
        <OsDetailModal
          os={osDetail}
          loading={osLoading}
          error={osError}
          canViewFinance={canViewFinance}
          settings={settings}
          emitente={emitente}
          onClose={() => setSelectedOsId(null)}
          onOpenInEditor={
            canUseEditor && canCreateEdit
              ? (detail) => {
                  setSelectedOsId(null);
                  onOpenDbOsInEditor(detail);
                }
              : undefined
          }
        />
      )}

      {/* Nova OS Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Nova ordem de serviço"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSubmitCreate(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-[#9A5B13]" />
                <h2 className="text-sm font-bold text-[#111418]">
                  Nova Ordem de Serviço (OS {String(metrics.nextNumeroOs).padStart(2, '0')})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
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

              {/* Client & Vehicle */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="relative space-y-1.5">
                  <label className="block font-semibold text-[#111418]">
                    Cliente (<span className="font-mono font-normal">clientes_id</span>) *
                  </label>
                  {clientesId ? (
                    <div className="flex items-center justify-between rounded-lg border border-[#9A5B13] bg-[#FBF4EB] px-3 py-2 text-xs">
                      <div>
                        <span className="font-semibold text-[#111418]">
                          {(() => {
                            const found = lookups?.clientes?.find((c) => String(c.idClientes) === clientesId);
                            return found
                              ? `Nº ${found.numero_cadastro} · ${found.nomeCliente}${found.documento ? ` (${found.documento})` : ''}`
                              : `ID #${clientesId}`;
                          })()}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setClientesId('');
                          setIdCarros('0');
                          setClientFilter('');
                        }}
                        className="font-medium text-[#9A5B13] hover:underline"
                      >
                        Alterar cliente
                      </button>
                    </div>
                  ) : (
                    <div className="relative">
                      <input
                        type="text"
                        value={clientFilter}
                        onChange={(e) => setClientFilter(e.target.value)}
                        placeholder="Buscar cliente por nome, Nº ou CPF/CNPJ..."
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
                      />
                      <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-[#DCE0E6] bg-white shadow-lg">
                        {filteredClients.length === 0 ? (
                          <div className="px-3 py-2.5 text-xs text-[#6E7785]">
                            Nenhum cliente encontrado.
                          </div>
                        ) : (
                          filteredClients.map((c) => (
                            <button
                              key={c.idClientes}
                              type="button"
                              onClick={() => {
                                setClientesId(String(c.idClientes));
                                setIdCarros('0');
                                setClientFilter('');
                              }}
                              className="flex w-full items-center justify-between border-b border-[#ECEFF3] px-3 py-2 text-left text-xs transition-colors hover:bg-[#FAFBFD] last:border-b-0"
                            >
                              <span className="font-medium text-[#111418]">
                                <span className="font-mono text-[#9A5B13] mr-1">#{c.numero_cadastro}</span>
                                {c.nomeCliente}
                              </span>
                              {c.documento && (
                                <span className="font-mono text-[10px] text-[#6E7785]">
                                  {c.documento}
                                </span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-col justify-end space-y-1.5">
                  <label className="block font-semibold text-[#111418]">
                    Veículo (<span className="font-mono font-normal">idCarros</span>)
                  </label>
                  <select
                    value={idCarros}
                    onChange={(e) => setIdCarros(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="0">Sem veículo vinculado (0)</option>
                    {clientCars.map((v) => (
                      <option key={v.idCarros} value={v.idCarros}>
                        {v.placa} · {[v.montadora, v.carro].filter(Boolean).join(' ')}
                      </option>
                    ))}
                  </select>
                  {clientesId && clientCars.length === 0 && (
                    <p className="text-[10.5px] text-[#6E7785]">
                      Nenhum veículo cadastrado para este cliente na tabela carros.
                    </p>
                  )}
                </div>
              </div>

              {/* Vehicle History & Alerts inside Nova OS */}
              {(historyLoading ||
                (vehicleHistory &&
                  (vehicleHistory.alerts.length > 0 || vehicleHistory.orders.length > 0))) && (
                <div className="rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#111418]">
                      <History className="h-3.5 w-3.5 text-[#9A5B13]" />
                      <span>
                        Histórico do veículo & Alertas
                        {vehicleHistory ? ` (${vehicleHistory.totalOsCount} OS anteriores)` : ''}
                      </span>
                    </span>
                    {historyLoading && <span className="text-[11px] text-[#6E7785]">Consultando...</span>}
                  </div>
                  {vehicleHistory && vehicleHistory.alerts.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {vehicleHistory.alerts.map((al, i) => (
                        <span
                          key={`${al.title}-${i}`}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                            al.level === 'danger'
                              ? 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                              : al.level === 'warning'
                                ? 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]'
                                : 'border-[#DCE0E6] bg-white text-[#525B67]'
                          }`}
                        >
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          <span>{al.title}:</span>
                          <span className="font-normal">{al.detail}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {vehicleHistory && vehicleHistory.orders.length > 0 && (
                    <div className="mt-2 space-y-1 border-t border-[#ECEFF3] pt-2 text-[11px] text-[#525B67]">
                      {vehicleHistory.orders.slice(0, 3).map((ord) => (
                        <div key={ord.idOs} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            <strong className="font-mono text-[#9A5B13]">
                              OS {String(ord.numero_os).padStart(2, '0')}
                            </strong>{' '}
                            · {ord.dataInicial ? formatDateBR(ord.dataInicial) : 'S/data'} ·{' '}
                            {ord.servicosResumo.slice(0, 2).join(', ') || ord.status}
                          </span>
                          {canViewFinance && ord.valorTotal > 0 && (
                            <span className="font-mono font-semibold text-[#0E7A46]">
                              {formatBRL(ord.valorTotal)}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Dates & Status */}
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Data inicial *</label>
                  <input
                    type="date"
                    required
                    value={dataInicial}
                    onChange={(e) => setDataInicial(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Data final</label>
                  <input
                    type="date"
                    value={dataFinal}
                    onChange={(e) => setDataFinal(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Status</label>
                  <select
                    value={status}
                    onChange={(e) => {
                      const val = e.target.value;
                      setStatus(val);
                      if (val === 'Faturado') setFaturado(true);
                    }}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    {OS_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Garantia</label>
                  <input
                    type="text"
                    maxLength={45}
                    value={garantia}
                    onChange={(e) => setGarantia(e.target.value)}
                    placeholder="Ex.: 90 dias, 1 ano"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
              </div>

              {/* Services Picker (servicos_os) */}
              <div className="space-y-2.5 rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-3.5">
                <p className="font-semibold text-[#111418]">
                  Serviços (<span className="font-mono font-normal">servicos_os</span>)
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <select
                    value={pickedServiceId}
                    onChange={(e) => setPickedServiceId(e.target.value)}
                    className="h-9 flex-1 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="">Adicionar serviço do catálogo SQL...</option>
                    {(lookups?.servicos ?? []).map((s) => (
                      <option key={s.idServicos} value={s.idServicos}>
                        {s.nome} — {formatBRL(s.preco)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddServiceItem}
                    disabled={!pickedServiceId}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#DCE0E6] bg-white px-3 font-semibold text-[#111418] hover:bg-[#F0F2F5] disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Incluir</span>
                  </button>
                </div>

                {items.length > 0 && (
                  <div className="divide-y divide-[#ECEFF3] overflow-hidden rounded-lg border border-[#DCE0E6] bg-white">
                    {items.map((it) => (
                      <div
                        key={it.key}
                        className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium text-[#111418]">
                          {it.nome}
                        </span>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          aria-label="Quantidade"
                          value={it.quantidade}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x) =>
                                x.key === it.key
                                  ? { ...x, quantidade: Math.max(1, Number(e.target.value) || 1) }
                                  : x
                              )
                            )
                          }
                          className="h-7 w-14 rounded-md border border-[#DCE0E6] px-1.5 text-center font-mono"
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label="Preço unitário"
                          value={it.preco}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x) =>
                                x.key === it.key
                                  ? { ...x, preco: Math.max(0, Number(e.target.value) || 0) }
                                  : x
                              )
                            )
                          }
                          className="h-7 w-24 rounded-md border border-[#DCE0E6] px-2 text-right font-mono"
                        />
                        <span className="w-24 text-right font-mono font-semibold text-[#111418] tabular-nums">
                          {formatBRL(it.quantidade * it.preco)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) => prev.filter((x) => x.key !== it.key))
                          }
                          aria-label={`Remover ${it.nome}`}
                          className="rounded-md p-1 text-[#6E7785] hover:bg-[#FEE2E2] hover:text-[#B42318]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid gap-3 pt-1 sm:grid-cols-4">
                  {items.length === 0 ? (
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#525B67]">
                        Valor bruto (R$)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={manualValor}
                        onChange={(e) => setManualValor(e.target.value)}
                        className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-[#111418]"
                      />
                    </div>
                  ) : (
                    <div>
                      <p className="text-[11px] text-[#6E7785]">Subtotal serviços</p>
                      <p className="mt-1 font-mono text-sm font-semibold text-[#111418] tabular-nums">
                        {formatBRL(grossTotal)}
                      </p>
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#525B67]">
                      Desconto
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={desconto}
                      onChange={(e) => setDesconto(e.target.value)}
                      className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-[#111418]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#525B67]">
                      Tipo desconto
                    </label>
                    <select
                      value={tipoDesconto}
                      onChange={(e) =>
                        setTipoDesconto(e.target.value === 'porcento' ? 'porcento' : 'real')
                      }
                      className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2 text-[#111418]"
                    >
                      <option value="real">R$ (real)</option>
                      <option value="porcento">% (porcento)</option>
                    </select>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[#6E7785]">Valor total OS</p>
                    <p className="mt-1 font-mono text-base font-bold text-[#0E7A46] tabular-nums">
                      {formatBRL(netTotal)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Extra Products / Stock Deduction */}
              <div className="space-y-2 rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 font-semibold text-[#111418]">
                    <Package className="h-3.5 w-3.5 text-[#9A5B13]" />
                    <span>Insumos extras / Baixa no estoque</span>
                  </p>
                  <span className="text-[10.5px] text-[#6E7785]">
                    Insumos vinculados às receitas dos serviços são baixados automaticamente
                  </span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <select
                    value={pickedProductId}
                    onChange={(e) => setPickedProductId(e.target.value)}
                    className="h-9 flex-1 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="">Adicionar insumo extra do estoque...</option>
                    {(lookups?.produtos ?? []).map((p) => (
                      <option key={p.idProdutos} value={p.idProdutos}>
                        {p.descricao} (disp.: {p.estoque} {p.unidade})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddProductItem}
                    disabled={!pickedProductId}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#DCE0E6] bg-white px-3 font-semibold text-[#111418] hover:bg-[#F0F2F5] disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Incluir insumo</span>
                  </button>
                </div>
                {extraProducts.length > 0 && (
                  <div className="divide-y divide-[#ECEFF3] overflow-hidden rounded-lg border border-[#DCE0E6] bg-white">
                    {extraProducts.map((p) => (
                      <div key={p.key} className="flex items-center gap-2 px-3 py-2 text-xs">
                        <span className="min-w-0 flex-1 truncate font-medium text-[#111418]">
                          {p.descricao}
                        </span>
                        <input
                          type="number"
                          min="0.1"
                          step="0.5"
                          value={p.quantidade}
                          onChange={(e) =>
                            setExtraProducts((prev) =>
                              prev.map((x) =>
                                x.key === p.key
                                  ? { ...x, quantidade: Math.max(0.1, Number(e.target.value) || 1) }
                                  : x
                              )
                            )
                          }
                          className="h-7 w-16 rounded-md border border-[#DCE0E6] px-1.5 text-center font-mono"
                        />
                        <span className="text-[11px] text-[#6E7785]">{p.unidade}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setExtraProducts((prev) => prev.filter((x) => x.key !== p.key))
                          }
                          aria-label={`Remover ${p.descricao}`}
                          className="rounded-md p-1 text-[#6E7785] hover:bg-[#FEE2E2] hover:text-[#B42318]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Maintenance & Leather */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Total de próximos meses
                  </label>
                  <select
                    value={quantidadeMeses}
                    onChange={(e) => {
                      const val = e.target.value;
                      setQuantidadeMeses(val);
                      const months = Number(val);
                      if (val && Number.isInteger(months) && months >= 1 && months <= 12) {
                        setProximaManut(addMonthsISO(todayISO(), months));
                      } else {
                        setProximaManut('');
                      }
                    }}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="">Sem retorno programado</option>
                    {Array.from({ length: 12 }, (_, idx) => {
                      const m = idx + 1;
                      return (
                        <option key={m} value={String(m)}>
                          {m === 1 ? '1 mês' : `${m} meses`}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Próx. manutenção
                  </label>
                  <input
                    type="date"
                    min={`${new Date().getFullYear()}-01-01`}
                    value={proximaManut}
                    onChange={(e) => setProximaManut(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                  {quantidadeMeses && proximaManut && (
                    <p className="mt-1 text-[11px] text-[#6E7785]">
                      Calculado a partir de hoje ({formatDateBR(todayISO())})
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Banco de couro</label>
                  <select
                    value={bancoCouro}
                    onChange={(e) =>
                      setBancoCouro(e.target.value as 'none' | 'sim' | 'nao')
                    }
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="none">Não informado</option>
                    <option value="sim">Sim</option>
                    <option value="nao">Não</option>
                  </select>
                </div>
              </div>

              {/* Text Areas */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Descrição / Vistoria (<span className="font-mono font-normal">descricaoProduto</span>)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={4000}
                    value={descricaoProduto}
                    onChange={(e) => setDescricaoProduto(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE0E6] bg-white p-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Avarias / Defeito (<span className="font-mono font-normal">defeito</span>)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={4000}
                    value={defeito}
                    onChange={(e) => setDefeito(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE0E6] bg-white p-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Observações</label>
                  <textarea
                    rows={2}
                    maxLength={4000}
                    value={observacoes}
                    onChange={(e) => setObservacoes(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE0E6] bg-white p-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Laudo técnico</label>
                  <textarea
                    rows={2}
                    maxLength={4000}
                    value={laudoTecnico}
                    onChange={(e) => setLaudoTecnico(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE0E6] bg-white p-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
              </div>

              {/* Billing / Automatic Lancamento */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-3">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#111418]">
                    <input
                      type="checkbox"
                      checked={faturado || status === 'Faturado'}
                      onChange={(e) => setFaturado(e.target.checked)}
                      className="h-4 w-4 accent-[#0E7A46]"
                    />
                    <span>Marcar como faturada</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#111418]">
                    <input
                      type="checkbox"
                      checked={gerarLancamento}
                      onChange={(e) => setGerarLancamento(e.target.checked)}
                      className="h-4 w-4 accent-[#9A5B13]"
                    />
                    <span>Gerar lançamento financeiro automático</span>
                  </label>
                </div>

                {gerarLancamento && (
                  <select
                    value={formaPgto}
                    onChange={(e) => setFormaPgto(e.target.value)}
                    aria-label="Forma de pagamento do lançamento"
                    className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418]"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#E3E6EC] bg-[#FAFBFD] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-3.5 text-xs font-medium text-[#525B67] hover:bg-[#F0F2F5]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
              >
                {saving ? 'Salvando...' : 'Criar Ordem de Serviço'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
