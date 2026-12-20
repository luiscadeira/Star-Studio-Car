import { useCallback, useEffect, useState } from 'react';
import {
  type DbProductMovementRow,
  type DbProductRow,
  adjustProductStock,
  createProduct,
  deleteProduct,
  fetchProductMovements,
  fetchProducts,
  registerProductMovement,
  updateProduct,
} from '../utils/starModulesApi';
import { formatBRL } from '../utils/whatsapp';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Edit3,
  History,
  Minus,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface ProductsViewProps {
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canViewFinance?: boolean;
  onNotify: (message: string, isError?: boolean) => void;
  onDataChanged?: () => void;
}

type SortKey = 'descricao' | 'precoVenda' | 'estoque' | 'id';

interface ProductFormState {
  codDeBarra: string;
  descricao: string;
  unidade: string;
  precoCompra: string;
  precoVenda: string;
  estoque: string;
  estoqueMinimo: string;
  entrada: boolean;
  saida: boolean;
}

const EMPTY_FORM: ProductFormState = {
  codDeBarra: '',
  descricao: '',
  unidade: 'UNID',
  precoCompra: '0',
  precoVenda: '0',
  estoque: '0',
  estoqueMinimo: '0',
  entrada: true,
  saida: true,
};

const UNIT_SUGGESTIONS = ['UNID', 'LT', 'ML', 'KG', 'GR', 'CX', 'PC', 'KIT', 'GAL'];

export function ProductsView({
  canCreateEdit = true,
  canDelete = true,
  canViewFinance = true,
  onNotify,
  onDataChanged,
}: ProductsViewProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [stockFilter, setStockFilter] = useState('todos');
  const [sort, setSort] = useState<SortKey>('descricao');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');

  const [products, setProducts] = useState<DbProductRow[]>([]);
  const [metrics, setMetrics] = useState({
    total: 0,
    baixoEstoque: 0,
    totalUnidades: 0,
    valorEstoqueCusto: 0,
    valorEstoqueVenda: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DbProductRow | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busyStockId, setBusyStockId] = useState<number | null>(null);

  // Stock Movement Modal
  const [movementProduct, setMovementProduct] = useState<DbProductRow | null>(null);
  const [movTipo, setMovTipo] = useState<'entrada' | 'saida' | 'ajuste'>('entrada');
  const [movQuantidade, setMovQuantidade] = useState('1');
  const [movPrecoCompra, setMovPrecoCompra] = useState('0');
  const [movFornecedor, setMovFornecedor] = useState('');
  const [movMotivo, setMovMotivo] = useState('');
  const [movGerarDespesa, setMovGerarDespesa] = useState(false);
  const [movFormaPgto, setMovFormaPgto] = useState('Pix');
  const [movBaixado, setMovBaixado] = useState(true);
  const [movSaving, setMovSaving] = useState(false);
  const [movError, setMovError] = useState('');

  // Movement History Modal
  const [historyProduct, setHistoryProduct] = useState<DbProductRow | null>(null);
  const [historyRows, setHistoryRows] = useState<DbProductMovementRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 180);
    return () => window.clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchProducts({
        search: debouncedSearch,
        stock: stockFilter,
        sort,
        dir,
      });
      setProducts(res.products);
      setMetrics(res.metrics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar produtos.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, stockFilter, sort, dir]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!modalOpen && !movementProduct && !historyProduct) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (movementProduct) setMovementProduct(null);
        else if (historyProduct) setHistoryProduct(null);
        else setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, movementProduct, historyProduct]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (p: DbProductRow) => {
    setEditing(p);
    setForm({
      codDeBarra: p.codDeBarra,
      descricao: p.descricao,
      unidade: p.unidade || 'UNID',
      precoCompra: String(p.precoCompra),
      precoVenda: String(p.precoVenda),
      estoque: String(p.estoque),
      estoqueMinimo: String(p.estoqueMinimo),
      entrada: p.entrada,
      saida: p.saida,
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSort = (key: SortKey) => {
    if (sort === key) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(key);
      setDir(key === 'descricao' || key === 'id' ? 'asc' : 'desc');
    }
  };

  const handleAdjustStock = async (p: DbProductRow, delta: number) => {
    setBusyStockId(p.idProdutos);
    try {
      const res = await adjustProductStock(p.idProdutos, delta);
      onNotify(`Estoque de ${p.descricao}: ${res.estoque} ${p.unidade}`);
      await load();
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao ajustar estoque.', true);
    } finally {
      setBusyStockId(null);
    }
  };

  const openMovementModal = (p: DbProductRow) => {
    setMovementProduct(p);
    setMovTipo('entrada');
    setMovQuantidade('1');
    setMovPrecoCompra(String(p.precoCompra ?? 0));
    setMovFornecedor('');
    setMovMotivo('');
    setMovGerarDespesa(false);
    setMovFormaPgto('Pix');
    setMovBaixado(true);
    setMovError('');
  };

  const handleSubmitMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementProduct || movSaving) return;
    setMovError('');

    const qty = Math.trunc(Number(movQuantidade.replace(',', '.')));
    if (!Number.isFinite(qty) || (movTipo !== 'ajuste' && qty <= 0) || (movTipo === 'ajuste' && qty < 0)) {
      setMovError(
        movTipo === 'ajuste'
          ? 'Informe um saldo válido (0 ou maior).'
          : 'Informe uma quantidade maior que zero.'
      );
      return;
    }

    setMovSaving(true);
    try {
      const precoCompraNum = Number(movPrecoCompra.replace(',', '.')) || 0;
      const res = await registerProductMovement(movementProduct.idProdutos, {
        tipo: movTipo,
        quantidade: qty,
        precoCompra: movTipo === 'entrada' ? precoCompraNum : undefined,
        fornecedor: movTipo === 'entrada' ? movFornecedor.trim() : '',
        motivo: movMotivo.trim(),
        gerarDespesa: movTipo === 'entrada' ? movGerarDespesa : false,
        forma_pgto: movFormaPgto,
        baixado: movBaixado,
      });
      onNotify(
        res.lancamentoId
          ? `Movimentação registrada (${movementProduct.descricao}: ${res.estoque} ${movementProduct.unidade}) · Despesa #${res.lancamentoId} lançada`
          : `Movimentação registrada (${movementProduct.descricao}: ${res.estoque} ${movementProduct.unidade})`
      );
      setMovementProduct(null);
      await load();
      onDataChanged?.();
    } catch (err) {
      setMovError(err instanceof Error ? err.message : 'Erro ao registrar movimentação.');
    } finally {
      setMovSaving(false);
    }
  };

  const openHistoryModal = async (p: DbProductRow) => {
    setHistoryProduct(p);
    setHistoryRows([]);
    setHistoryError('');
    setHistoryLoading(true);
    try {
      const res = await fetchProductMovements(p.idProdutos);
      setHistoryRows(res.movements);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Erro ao carregar histórico.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!form.descricao.trim()) {
      setFormError('Informe a descrição do produto.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        codDeBarra: form.codDeBarra.trim(),
        descricao: form.descricao.trim(),
        unidade: form.unidade.trim().toUpperCase() || 'UNID',
        precoCompra: Number(form.precoCompra.replace(',', '.')) || 0,
        precoVenda: Number(form.precoVenda.replace(',', '.')) || 0,
        estoque: Number.parseInt(form.estoque, 10) || 0,
        estoqueMinimo: Number.parseInt(form.estoqueMinimo, 10) || 0,
        entrada: form.entrada,
        saida: form.saida,
      };
      if (editing) {
        await updateProduct(editing.idProdutos, payload);
        onNotify(`Produto "${payload.descricao}" atualizado`);
      } else {
        const res = await createProduct(payload);
        onNotify(`Produto #${res.idProdutos} cadastrado`);
      }
      setModalOpen(false);
      await load();
      onDataChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao salvar produto.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: DbProductRow) => {
    try {
      await deleteProduct(p.idProdutos);
      setConfirmDeleteId(null);
      onNotify(`Produto "${p.descricao}" excluído`);
      await load();
      onDataChanged?.();
    } catch (err) {
      setConfirmDeleteId(null);
      onNotify(err instanceof Error ? err.message : 'Erro ao excluir produto.', true);
    }
  };

  const parsedCompra = Number(form.precoCompra.replace(',', '.')) || 0;
  const parsedVenda = Number(form.precoVenda.replace(',', '.')) || 0;
  const liveMargin = parsedVenda - parsedCompra;
  const liveMarginPct = parsedCompra > 0 ? Math.round((liveMargin / parsedCompra) * 100) : null;

  const SortIcon = ({ col }: { col: SortKey }) =>
    sort === col ? (
      dir === 'asc' ? (
        <ArrowUp className="h-3 w-3 text-[#9A5B13]" />
      ) : (
        <ArrowDown className="h-3 w-3 text-[#9A5B13]" />
      )
    ) : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Produtos
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Controle de estoque e preços da tabela <span className="font-mono">produtos</span>
          </p>
        </div>
        {canCreateEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932] sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Novo produto</span>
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
          <p className="text-xs text-[#6E7785]">Itens cadastrados</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
            {metrics.total}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Estoque baixo</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              metrics.baixoEstoque > 0 ? 'text-[#B42318]' : 'text-[#0E7A46]'
            }`}
          >
            {metrics.baixoEstoque}
          </p>
          <p className="text-[10.5px] text-[#6E7785]">Abaixo ou no mínimo</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Unidades em estoque</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
            {metrics.totalUnidades}
          </p>
        </div>
        {canViewFinance && (
          <div className="p-4">
            <p className="text-xs text-[#6E7785]">Valor em estoque (venda)</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
              {formatBRL(metrics.valorEstoqueVenda)}
            </p>
            <p className="font-mono text-[10.5px] text-[#6E7785] tabular-nums">
              Custo: {formatBRL(metrics.valorEstoqueCusto)}
            </p>
          </div>
        )}
      </div>

      {/* Search & Filter */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por descrição, código de barras, unidade ou ID..."
            className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
          />
        </div>
        <div className="flex items-center gap-2">
          <select
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value)}
            aria-label="Filtrar por situação de estoque"
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
          >
            <option value="todos">Estoque: Todos</option>
            <option value="baixo">Estoque baixo / mínimo</option>
            <option value="ok">Estoque adequado</option>
          </select>
          <span className="font-mono text-[11px] text-[#6E7785] tabular-nums">
            {products.length} item(ns)
          </span>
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
                <th className="px-4 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('id')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    ID <SortIcon col="id" />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('descricao')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Descrição / Cód. barras <SortIcon col="descricao" />
                  </button>
                </th>
                <th className="px-4 py-2.5 text-center font-medium">Unid.</th>
                {canViewFinance && (
                  <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">
                    Compra
                  </th>
                )}
                <th className="px-4 py-2.5 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('precoVenda')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Venda <SortIcon col="precoVenda" />
                  </button>
                </th>
                {canViewFinance && (
                  <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
                    Margem
                  </th>
                )}
                <th className="px-4 py-2.5 text-center font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('estoque')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Estoque / Mín. <SortIcon col="estoque" />
                  </button>
                </th>
                <th className="hidden px-4 py-2.5 text-center font-medium lg:table-cell">
                  Movimentação
                </th>
                <th className="px-4 py-2.5 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF3]">
              {loading && products.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-[#6E7785]">
                    Carregando produtos...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-[#6E7785]">
                    Nenhum produto encontrado.
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const isConfirming = confirmDeleteId === p.idProdutos;
                  const isBusy = busyStockId === p.idProdutos;
                  return (
                    <tr key={p.idProdutos} className="transition-colors hover:bg-[#FAFBFD]">
                      <td className="px-4 py-3 font-mono text-[11px] text-[#6E7785] tabular-nums">
                        #{p.idProdutos}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#111418]">{p.descricao}</p>
                        {p.codDeBarra && (
                          <p className="font-mono text-[10.5px] text-[#6E7785]">{p.codDeBarra}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center font-mono text-[11px] text-[#525B67]">
                        {p.unidade}
                      </td>
                      {canViewFinance && (
                        <td className="hidden whitespace-nowrap px-4 py-3 text-right font-mono text-[#525B67] tabular-nums sm:table-cell">
                          {formatBRL(p.precoCompra)}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-[#111418] tabular-nums">
                        {formatBRL(p.precoVenda)}
                      </td>
                      {canViewFinance && (
                        <td className="hidden whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums md:table-cell">
                          <span
                            className={
                              p.margem >= 0 ? 'text-[#0E7A46]' : 'text-[#B42318]'
                            }
                          >
                            {formatBRL(p.margem)}
                          </span>
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-3 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          {canCreateEdit && (
                            <button
                              type="button"
                              disabled={isBusy || p.estoque <= 0}
                              onClick={() => void handleAdjustStock(p, -1)}
                              aria-label={`Diminuir estoque de ${p.descricao}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#DCE0E6] bg-white text-[#525B67] hover:bg-[#F0F2F5] disabled:opacity-40"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                          )}
                          <span
                            className={`min-w-[54px] rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                              p.baixoEstoque
                                ? 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                                : 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]'
                            }`}
                          >
                            {p.estoque} / {p.estoqueMinimo}
                          </span>
                          {canCreateEdit && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAdjustStock(p, 1)}
                              aria-label={`Aumentar estoque de ${p.descricao}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#DCE0E6] bg-white text-[#525B67] hover:bg-[#F0F2F5] disabled:opacity-40"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3 text-center lg:table-cell">
                        <div className="inline-flex items-center gap-1 text-[10.5px]">
                          <span
                            className={`rounded-md border px-1.5 py-0.5 font-medium ${
                              p.entrada
                                ? 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]'
                                : 'border-[#ECEFF3] bg-[#F7F8FA] text-[#6E7785]'
                            }`}
                          >
                            Ent.
                          </span>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 font-medium ${
                              p.saida
                                ? 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]'
                                : 'border-[#ECEFF3] bg-[#F7F8FA] text-[#6E7785]'
                            }`}
                          >
                            Saída
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDelete(p)}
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
                                title="Movimentar estoque (Entrada / Saída / Ajuste)"
                                onClick={() => openMovementModal(p)}
                                className="rounded-md p-1.5 text-[#525B67] hover:bg-[#FBF4EB] hover:text-[#9A5B13]"
                              >
                                <ArrowLeftRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Histórico de movimentações (Kardex)"
                              onClick={() => void openHistoryModal(p)}
                              className="rounded-md p-1.5 text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]"
                            >
                              <History className="h-3.5 w-3.5" />
                            </button>
                            {canCreateEdit && (
                              <button
                                type="button"
                                title="Editar produto"
                                onClick={() => openEdit(p)}
                                className="rounded-md p-1.5 text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                title={
                                  p.osUsoCount > 0
                                    ? `Usado em ${p.osUsoCount} OS`
                                    : 'Excluir produto'
                                }
                                disabled={p.osUsoCount > 0}
                                onClick={() => setConfirmDeleteId(p.idProdutos)}
                                className="rounded-md p-1.5 text-[#525B67] hover:bg-[#FEE2E2] hover:text-[#B42318] disabled:cursor-not-allowed disabled:opacity-35"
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

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? `Editar produto ${editing.descricao}` : 'Novo produto'}
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-[#9A5B13]" />
                <h2 className="text-sm font-bold text-[#111418]">
                  {editing ? `Editar produto #${editing.idProdutos}` : 'Cadastrar novo produto'}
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

              <div>
                <label className="mb-1 block font-semibold text-[#111418]">
                  Descrição (<span className="font-mono font-normal">descricao</span>) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={form.descricao}
                  onChange={(e) => setForm((f) => ({ ...f, descricao: e.target.value }))}
                  placeholder="Ex.: Cera de Carnaúba 500ml"
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Código de barras (<span className="font-mono font-normal">codDeBarra</span>)
                  </label>
                  <input
                    type="text"
                    maxLength={70}
                    value={form.codDeBarra}
                    onChange={(e) => setForm((f) => ({ ...f, codDeBarra: e.target.value }))}
                    placeholder="EAN / código interno"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Unidade</label>
                  <input
                    type="text"
                    maxLength={10}
                    list="star-unit-options"
                    value={form.unidade}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, unidade: e.target.value.toUpperCase() }))
                    }
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono uppercase text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                  <datalist id="star-unit-options">
                    {UNIT_SUGGESTIONS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Preço de compra (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.precoCompra}
                    onChange={(e) => setForm((f) => ({ ...f, precoCompra: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Preço de venda (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.precoVenda}
                    onChange={(e) => setForm((f) => ({ ...f, precoVenda: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3.5 py-2 text-[11px]">
                <span className="text-[#525B67]">Margem unitária estimada</span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    liveMargin >= 0 ? 'text-[#0E7A46]' : 'text-[#B42318]'
                  }`}
                >
                  {formatBRL(liveMargin)}
                  {liveMarginPct !== null ? ` (${liveMarginPct}%)` : ''}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Estoque atual</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.estoque}
                    onChange={(e) => setForm((f) => ({ ...f, estoque: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Estoque mínimo
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.estoqueMinimo}
                    onChange={(e) => setForm((f) => ({ ...f, estoqueMinimo: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 rounded-lg border border-[#ECEFF3] p-3">
                <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#111418]">
                  <input
                    type="checkbox"
                    checked={form.entrada}
                    onChange={(e) => setForm((f) => ({ ...f, entrada: e.target.checked }))}
                    className="h-4 w-4 rounded-xs border-[#DCE0E6] accent-[#9A5B13]"
                  />
                  <span>Permite entrada</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#111418]">
                  <input
                    type="checkbox"
                    checked={form.saida}
                    onChange={(e) => setForm((f) => ({ ...f, saida: e.target.checked }))}
                    className="h-4 w-4 rounded-xs border-[#DCE0E6] accent-[#9A5B13]"
                  />
                  <span>Permite saída</span>
                </label>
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
                {saving ? 'Salvando...' : editing ? 'Salvar alterações' : 'Cadastrar produto'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Movement Modal */}
      {movementProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Movimentar estoque de ${movementProduct.descricao}`}
          onClick={() => setMovementProduct(null)}
        >
          <form
            onSubmit={(e) => void handleSubmitMovement(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="flex items-center gap-2 min-w-0">
                <ArrowLeftRight className="h-4 w-4 shrink-0 text-[#9A5B13]" />
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-[#111418]">
                    Movimentar estoque · #{movementProduct.idProdutos}
                  </h2>
                  <p className="truncate text-[11px] text-[#6E7785]">{movementProduct.descricao}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMovementProduct(null)}
                aria-label="Fechar"
                className="rounded-md p-1 text-[#525B67] hover:bg-[#E3E6EC]/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {movError && (
                <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-[#B42318]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{movError}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['entrada', 'Entrada / Compra', 'border-[#0E7A46] bg-[#E7F3EC] text-[#0E7A46]'],
                    ['saida', 'Saída / Perda', 'border-[#B42318] bg-[#FEE2E2] text-[#B42318]'],
                    ['ajuste', 'Ajuste Direto', 'border-[#9A5B13] bg-[#FBF4EB] text-[#9A5B13]'],
                  ] as const
                ).map(([key, label, activeClass]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setMovTipo(key);
                      setMovQuantidade(key === 'ajuste' ? String(movementProduct.estoque) : '1');
                    }}
                    className={`h-9 rounded-lg border px-2 font-semibold transition-colors ${
                      movTipo === key
                        ? activeClass
                        : 'border-[#DCE0E6] bg-white text-[#525B67] hover:bg-[#FAFBFD]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3.5 py-2.5">
                <span className="text-[#525B67]">Saldo atual / previsto</span>
                <span className="font-mono font-bold text-[#111418] tabular-nums">
                  {movementProduct.estoque} {movementProduct.unidade} →{' '}
                  {(() => {
                    const q = Math.trunc(Number(movQuantidade.replace(',', '.')) || 0);
                    const next =
                      movTipo === 'entrada'
                        ? movementProduct.estoque + Math.max(0, q)
                        : movTipo === 'saida'
                          ? Math.max(0, movementProduct.estoque - Math.max(0, q))
                          : Math.max(0, q);
                    return `${next} ${movementProduct.unidade}`;
                  })()}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    {movTipo === 'ajuste'
                      ? `Novo saldo exato (${movementProduct.unidade}) *`
                      : `Quantidade (${movementProduct.unidade}) *`}
                  </label>
                  <input
                    type="number"
                    min={movTipo === 'ajuste' ? 0 : 1}
                    step="1"
                    required
                    value={movQuantidade}
                    onChange={(e) => setMovQuantidade(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                {movTipo === 'entrada' && (
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">
                      Custo unitário (R$)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={movPrecoCompra}
                      onChange={(e) => setMovPrecoCompra(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                )}
              </div>

              {movTipo === 'entrada' && (
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Fornecedor</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={movFornecedor}
                    onChange={(e) => setMovFornecedor(e.target.value)}
                    placeholder="Ex.: Vonixx / Distribuidora Auto"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block font-semibold text-[#111418]">Motivo / Observação</label>
                <input
                  type="text"
                  maxLength={200}
                  value={movMotivo}
                  onChange={(e) => setMovMotivo(e.target.value)}
                  placeholder={
                    movTipo === 'entrada'
                      ? 'Ex.: Reposição semanal NF 1234'
                      : movTipo === 'saida'
                        ? 'Ex.: Uso avulso / frasco avariado'
                        : 'Ex.: Conferência de inventário mensal'
                  }
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                />
              </div>

              {movTipo === 'entrada' && canViewFinance && (
                <div className="space-y-2.5 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-3">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-[#111418]">
                    <input
                      type="checkbox"
                      checked={movGerarDespesa}
                      onChange={(e) => setMovGerarDespesa(e.target.checked)}
                      className="h-4 w-4 accent-[#9A5B13]"
                    />
                    <span>
                      Gerar despesa no Financeiro (
                      <strong className="font-mono text-[#B42318] tabular-nums">
                        {formatBRL(
                          Math.max(0, Number(movQuantidade.replace(',', '.')) || 0) *
                            Math.max(0, Number(movPrecoCompra.replace(',', '.')) || 0)
                        )}
                      </strong>
                      )
                    </span>
                  </label>
                  {movGerarDespesa && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <select
                        value={movFormaPgto}
                        onChange={(e) => setMovFormaPgto(e.target.value)}
                        aria-label="Forma de pagamento da compra"
                        className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418]"
                      >
                        {['Pix', 'Cartão de Crédito', 'Cartão de Débito', 'Dinheiro', 'Boleto', 'Transferência'].map(
                          (pm) => (
                            <option key={pm} value={pm}>
                              {pm}
                            </option>
                          )
                        )}
                      </select>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#111418]">
                        <input
                          type="checkbox"
                          checked={movBaixado}
                          onChange={(e) => setMovBaixado(e.target.checked)}
                          className="h-4 w-4 accent-[#0E7A46]"
                        />
                        <span>Despesa já paga</span>
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#E3E6EC] bg-[#FAFBFD] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setMovementProduct(null)}
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-3.5 text-xs font-medium text-[#525B67] hover:bg-[#F0F2F5]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={movSaving}
                className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
              >
                {movSaving ? 'Registrando...' : 'Confirmar movimentação'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Stock Movement History Modal */}
      {historyProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Histórico de ${historyProduct.descricao}`}
          onClick={() => setHistoryProduct(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#9A5B13]" />
                  <h2 className="truncate text-sm font-bold text-[#111418]">
                    Histórico de Movimentações · #{historyProduct.idProdutos}
                  </h2>
                </div>
                <p className="mt-0.5 truncate text-xs text-[#525B67]">
                  {historyProduct.descricao} · Saldo atual:{' '}
                  <strong className="font-mono text-[#111418] tabular-nums">
                    {historyProduct.estoque} {historyProduct.unidade}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryProduct(null)}
                aria-label="Fechar"
                className="rounded-md p-1 text-[#525B67] hover:bg-[#E3E6EC]/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 text-xs">
              {historyLoading ? (
                <p className="py-10 text-center text-[#6E7785]">Carregando movimentações...</p>
              ) : historyError ? (
                <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-[#B42318]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{historyError}</span>
                </div>
              ) : historyRows.length === 0 ? (
                <p className="py-10 text-center text-[#6E7785]">
                  Nenhuma movimentação registrada ainda para este item.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[#E3E6EC]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-medium text-[#525B67]">
                        <th className="px-3 py-2">Data / Hora</th>
                        <th className="px-3 py-2">Tipo</th>
                        <th className="px-3 py-2 text-right">Qtd</th>
                        <th className="px-3 py-2 text-center">Saldo</th>
                        <th className="px-3 py-2">Motivo / OS / Fornecedor</th>
                        <th className="px-3 py-2">Usuário</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEFF3]">
                      {historyRows.map((m) => {
                        const isPositive =
                          m.tipo === 'entrada' ||
                          m.tipo === 'estorno_os' ||
                          (m.tipo === 'ajuste' && m.saldo_posterior >= m.saldo_anterior);
                        const typeLabel =
                          m.tipo === 'entrada'
                            ? 'Entrada'
                            : m.tipo === 'saida'
                              ? 'Saída'
                              : m.tipo === 'baixa_os'
                                ? 'Baixa OS'
                                : m.tipo === 'estorno_os'
                                  ? 'Estorno OS'
                                  : 'Ajuste';
                        return (
                          <tr key={m.id} className="hover:bg-[#FAFBFD]">
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-[#525B67] tabular-nums">
                              {m.data_hora}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">
                              <span
                                className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isPositive
                                    ? 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]'
                                    : 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                                }`}
                              >
                                {typeLabel}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-semibold tabular-nums">
                              {m.tipo === 'ajuste'
                                ? `→ ${m.saldo_posterior}`
                                : `${isPositive ? '+' : '-'}${m.quantidade}`}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-center font-mono text-[11px] text-[#525B67] tabular-nums">
                              {m.saldo_anterior} → <strong className="text-[#111418]">{m.saldo_posterior}</strong>
                            </td>
                            <td className="max-w-[220px] px-3 py-2 text-[11px] text-[#111418]">
                              <p className="truncate">{m.motivo || '—'}</p>
                              {(m.numero_os || m.fornecedor) && (
                                <p className="truncate text-[10px] text-[#6E7785]">
                                  {[
                                    m.numero_os ? `OS ${String(m.numero_os).padStart(2, '0')}` : '',
                                    m.fornecedor ? `Forn.: ${m.fornecedor}` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-[11px] text-[#6E7785]">
                              {m.usuario || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
