import { useCallback, useEffect, useMemo, useState } from 'react';
import { ServiceCategory, StudioService } from '../types';
import {
  type DbLookupOptions,
  type DbServiceRecipeRow,
  createSqlService,
  fetchLookups,
  fetchServiceRecipes,
  syncQuickCatalogToSql,
  updateSqlServiceRecipe,
} from '../utils/starModulesApi';
import { formatBRL, formatDuration } from '../utils/whatsapp';
import {
  AlertCircle,
  ArrowDownUp,
  Check,
  Database,
  Edit3,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';

interface ServicesCatalogViewProps {
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canViewFinance?: boolean;
  services: StudioService[];
  onAdd: (service: Omit<StudioService, 'id'>) => void;
  onUpdate: (id: string, patch: Partial<StudioService>) => void;
  onDelete: (id: string) => void;
  onRestoreDefaults: () => void;
  onReplaceCatalogFromSql?: (next: StudioService[]) => void;
  onDataChanged?: () => void;
  onNotify?: (message: string, isError?: boolean) => void;
}

const CATEGORIES: ServiceCategory[] = ['Lavagem', 'Higienização', 'Polimento', 'Combo'];
type CategoryFilter = 'Todos' | ServiceCategory;

function normalizeServiceCategory(raw?: string): ServiceCategory {
  const val = (raw || '').trim().toLowerCase();
  if (val.includes('higien')) return 'Higienização';
  if (val.includes('polim') || val.includes('vitrif') || val.includes('encer')) return 'Polimento';
  if (val.includes('combo') || val.includes('pacote')) return 'Combo';
  if (val.includes('avulso')) return 'Avulso';
  return 'Lavagem';
}

export function ServicesCatalogView({
  canCreateEdit = true,
  canDelete = true,
  canViewFinance = true,
  services,
  onAdd,
  onUpdate,
  onDelete,
  onRestoreDefaults,
  onReplaceCatalogFromSql,
  onDataChanged,
  onNotify,
}: ServicesCatalogViewProps) {
  const [tab, setTab] = useState<'rapida' | 'sql'>('sql');

  // Local quick catalog state
  const [filter, setFilter] = useState<CategoryFilter>('Todos');
  const [showAddRow, setShowAddRow] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<ServiceCategory>('Lavagem');
  const [newCard, setNewCard] = useState('');
  const [newPix, setNewPix] = useState('');
  const [newDuration, setNewDuration] = useState('60');
  const [formError, setFormError] = useState('');

  // SQL Services + Stock Recipes state
  const [sqlServices, setSqlServices] = useState<DbServiceRecipeRow[]>([]);
  const [sqlProducts, setSqlProducts] = useState<DbLookupOptions['produtos']>([]);
  const [sqlLoading, setSqlLoading] = useState(true);
  const [sqlError, setSqlError] = useState('');
  const [sqlSearch, setSqlSearch] = useState('');
  const [syncingCatalog, setSyncingCatalog] = useState(false);

  // Create new SQL Service form
  const [showNewSqlForm, setShowNewSqlForm] = useState(false);
  const [sqlNewNome, setSqlNewNome] = useState('');
  const [sqlNewCategoria, setSqlNewCategoria] = useState<ServiceCategory>('Lavagem');
  const [sqlNewPreco, setSqlNewPreco] = useState('');
  const [sqlNewPrecoPix, setSqlNewPrecoPix] = useState('');
  const [sqlNewDuracao, setSqlNewDuracao] = useState('60');
  const [sqlNewDesc, setSqlNewDesc] = useState('');
  const [sqlNewManut, setSqlNewManut] = useState(false);
  const [sqlNewIntervalo, setSqlNewIntervalo] = useState('6');
  const [sqlNewAtivo, setSqlNewAtivo] = useState(true);
  const [creatingSql, setCreatingSql] = useState(false);

  // Edit SQL Service + Recipe state
  const [editingSqlId, setEditingSqlId] = useState<number | null>(null);
  const [editNome, setEditNome] = useState('');
  const [editCategoria, setEditCategoria] = useState<ServiceCategory>('Lavagem');
  const [editPreco, setEditPreco] = useState('');
  const [editPrecoPix, setEditPrecoPix] = useState('');
  const [editDuracao, setEditDuracao] = useState('60');
  const [editAtivo, setEditAtivo] = useState(true);
  const [editDesc, setEditDesc] = useState('');
  const [editManut, setEditManut] = useState(false);
  const [editIntervalo, setEditIntervalo] = useState('');
  const [editInsumos, setEditInsumos] = useState<
    Array<{ produtos_id: number; descricao: string; unidade: string; quantidade: number }>
  >([]);
  const [pickedProdutoId, setPickedProdutoId] = useState('');
  const [savingRecipe, setSavingRecipe] = useState(false);

  const loadSql = useCallback(async () => {
    setSqlLoading(true);
    setSqlError('');
    try {
      const [recipes, lookups] = await Promise.all([fetchServiceRecipes(), fetchLookups()]);
      setSqlServices(recipes);
      setSqlProducts(lookups.produtos);
      return recipes;
    } catch (err) {
      setSqlError(err instanceof Error ? err.message : 'Erro ao carregar serviços SQL.');
      return null;
    } finally {
      setSqlLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSql();
  }, [loadSql]);

  const filteredSql = useMemo(() => {
    const q = sqlSearch.trim().toLowerCase();
    if (!q) return sqlServices;
    return sqlServices.filter(
      (s) =>
        s.nome.toLowerCase().includes(q) ||
        s.descricao.toLowerCase().includes(q) ||
        s.categoria.toLowerCase().includes(q) ||
        s.tags.toLowerCase().includes(q)
    );
  }, [sqlServices, sqlSearch]);

  const openEditRecipe = (srv: DbServiceRecipeRow) => {
    setEditingSqlId(srv.idServicos);
    setEditNome(srv.nome);
    setEditCategoria(normalizeServiceCategory(srv.categoria || srv.tags));
    setEditPreco(String(srv.preco));
    setEditPrecoPix(String(srv.preco_pix ?? Number((srv.preco * 0.9).toFixed(2))));
    setEditDuracao(String(srv.duracao_min ?? 60));
    setEditAtivo(srv.ativo !== false);
    setEditDesc(srv.descricao);
    setEditManut(srv.manutencao_obrigatoria);
    setEditIntervalo(srv.intervalos_meses || '');
    setEditInsumos(
      srv.insumos.map((ins) => ({
        produtos_id: ins.produtos_id,
        descricao: ins.descricao,
        unidade: ins.unidade || 'UN',
        quantidade: ins.quantidade,
      }))
    );
    setPickedProdutoId('');
  };

  const handleAddInsumoToEdit = () => {
    const pid = Number(pickedProdutoId);
    if (!pid) return;
    const prod = sqlProducts.find((p) => p.idProdutos === pid);
    if (!prod) return;
    setEditInsumos((prev) => {
      if (prev.some((x) => x.produtos_id === pid)) {
        return prev.map((x) =>
          x.produtos_id === pid ? { ...x, quantidade: Number((x.quantidade + 1).toFixed(2)) } : x
        );
      }
      return [
        ...prev,
        {
          produtos_id: pid,
          descricao: prod.descricao,
          unidade: prod.unidade || 'UN',
          quantidade: 1,
        },
      ];
    });
    setPickedProdutoId('');
  };

  const handlePullSqlToQuickCatalog = useCallback(
    (sourceRows: DbServiceRecipeRow[] = sqlServices, silent = false) => {
      if (!onReplaceCatalogFromSql || sourceRows.length === 0) return;
      const existingByDbId = new Map<number, StudioService>();
      const existingByName = new Map<string, StudioService>();
      for (const item of services) {
        if (item.dbServiceId) existingByDbId.set(item.dbServiceId, item);
        existingByName.set(item.name.trim().toLowerCase(), item);
      }

      const next: StudioService[] = sourceRows.map((srv) => {
        const matched =
          existingByDbId.get(srv.idServicos) ??
          existingByName.get(srv.nome.trim().toLowerCase());
        const basePrice = Math.max(0, Number(srv.preco) || 0);
        const pixPrice = Number.isFinite(srv.preco_pix)
          ? Math.max(0, Number(srv.preco_pix))
          : Number((basePrice * 0.9).toFixed(2));
        return {
          id: matched?.id ?? `db-srv-${srv.idServicos}`,
          dbServiceId: srv.idServicos,
          name: srv.nome,
          category: normalizeServiceCategory(srv.categoria || srv.tags),
          priceCard: basePrice,
          pricePix: pixPrice,
          durationMin: Math.max(10, Math.trunc(Number(srv.duracao_min ?? 60) || 60)),
          active: srv.ativo !== false,
        };
      });

      // Keep local-only services that have no SQL counterpart yet
      const sqlNames = new Set(sourceRows.map((s) => s.nome.trim().toLowerCase()));
      const sqlIds = new Set(sourceRows.map((s) => s.idServicos));
      for (const item of services) {
        if (
          (!item.dbServiceId || !sqlIds.has(item.dbServiceId)) &&
          !sqlNames.has(item.name.trim().toLowerCase())
        ) {
          next.push(item);
        }
      }

      onReplaceCatalogFromSql(next);
      if (!silent) {
        onNotify?.(`Tabela rápida sincronizada com ${sourceRows.length} serviços do banco SQL.`);
      }
    },
    [onNotify, onReplaceCatalogFromSql, services, sqlServices]
  );

  const handlePushQuickCatalogToSql = async () => {
    if (syncingCatalog || !canCreateEdit) return;
    setSyncingCatalog(true);
    try {
      const res = await syncQuickCatalogToSql(services);
      const mapByLocalId = new Map(res.synced.map((entry) => [entry.localId, entry.idServicos]));
      if (onReplaceCatalogFromSql) {
        onReplaceCatalogFromSql(
          services.map((srv) => {
            const dbId = mapByLocalId.get(srv.id);
            return dbId ? { ...srv, dbServiceId: dbId } : srv;
          })
        );
      }
      await loadSql();
      onDataChanged?.();
      onNotify?.(
        `Catálogo unificado no SQL (${res.created} criados, ${res.updated} atualizados).`
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao sincronizar catálogo.', true);
    } finally {
      setSyncingCatalog(false);
    }
  };

  const handleSaveSqlRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSqlId || savingRecipe) return;
    const precoNum = Number.parseFloat(editPreco.replace(',', '.'));
    const safeCard = Number.isFinite(precoNum) ? Math.max(0, precoNum) : 0;
    const pixRaw = Number.parseFloat(editPrecoPix.replace(',', '.'));
    const safePix = editPrecoPix.trim() && Number.isFinite(pixRaw)
      ? Math.max(0, pixRaw)
      : Number((safeCard * 0.9).toFixed(2));
    const safeDur = Math.max(10, Math.min(2880, Number.parseInt(editDuracao, 10) || 60));

    if (!editNome.trim()) {
      onNotify?.('Informe o nome do serviço.', true);
      return;
    }
    setSavingRecipe(true);
    try {
      await updateSqlServiceRecipe(editingSqlId, {
        nome: editNome.trim(),
        descricao: editDesc.trim(),
        preco: safeCard,
        preco_pix: safePix,
        categoria: editCategoria,
        duracao_min: safeDur,
        ativo: editAtivo,
        manutencao_obrigatoria: editManut,
        intervalos_meses: editIntervalo.trim(),
        insumos: editInsumos.map((ins) => ({
          produtos_id: ins.produtos_id,
          quantidade: ins.quantidade,
        })),
      });

      if (onReplaceCatalogFromSql) {
        const idx = services.findIndex(
          (item) =>
            item.dbServiceId === editingSqlId ||
            item.name.trim().toLowerCase() === editNome.trim().toLowerCase()
        );
        if (idx >= 0) {
          onReplaceCatalogFromSql(
            services.map((item, i) =>
              i === idx
                ? {
                    ...item,
                    dbServiceId: editingSqlId,
                    name: editNome.trim(),
                    category: editCategoria,
                    priceCard: safeCard,
                    pricePix: safePix,
                    durationMin: safeDur,
                    active: editAtivo,
                  }
                : item
            )
          );
        }
      }

      setEditingSqlId(null);
      onNotify?.('Serviço SQL e receita de insumos atualizados!');
      await loadSql();
      onDataChanged?.();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao salvar receita.', true);
    } finally {
      setSavingRecipe(false);
    }
  };

  const handleCreateSqlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingSql) return;
    const precoNum = Math.max(0, Number.parseFloat(sqlNewPreco.replace(',', '.')) || 0);
    const pixRaw = Number.parseFloat(sqlNewPrecoPix.replace(',', '.'));
    const safePix = sqlNewPrecoPix.trim() && Number.isFinite(pixRaw)
      ? Math.max(0, pixRaw)
      : Number((precoNum * 0.9).toFixed(2));
    const safeDur = Math.max(10, Math.min(2880, Number.parseInt(sqlNewDuracao, 10) || 60));

    if (sqlNewNome.trim().length < 2) {
      onNotify?.('Informe o nome do novo serviço SQL.', true);
      return;
    }
    setCreatingSql(true);
    try {
      const res = await createSqlService({
        nome: sqlNewNome.trim(),
        descricao: sqlNewDesc.trim(),
        preco: precoNum,
        preco_pix: safePix,
        categoria: sqlNewCategoria,
        duracao_min: safeDur,
        ativo: sqlNewAtivo,
        manutencao_obrigatoria: sqlNewManut,
        intervalos_meses: sqlNewManut ? sqlNewIntervalo.trim() || '6' : '',
      });
      if (onReplaceCatalogFromSql) {
        onReplaceCatalogFromSql([
          ...services,
          {
            id: `db-srv-${res.idServicos}`,
            dbServiceId: res.idServicos,
            name: sqlNewNome.trim(),
            category: sqlNewCategoria,
            priceCard: precoNum,
            pricePix: safePix,
            durationMin: safeDur,
            active: sqlNewAtivo,
          },
        ]);
      }
      setSqlNewNome('');
      setSqlNewCategoria('Lavagem');
      setSqlNewPreco('');
      setSqlNewPrecoPix('');
      setSqlNewDuracao('60');
      setSqlNewDesc('');
      setSqlNewManut(false);
      setSqlNewAtivo(true);
      setShowNewSqlForm(false);
      onNotify?.('Novo serviço cadastrado no banco SQL e vinculado ao orçamento!');
      await loadSql();
      onDataChanged?.();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Erro ao criar serviço SQL.', true);
    } finally {
      setCreatingSql(false);
    }
  };

  const filtered = useMemo(() => {
    if (filter === 'Todos') return services;
    return services.filter((s) => s.category === filter);
  }, [services, filter]);

  const totals = useMemo(() => {
    const active = services.filter((s) => s.active);
    const cardSum = active.reduce((sum, s) => sum + s.priceCard, 0);
    const pixSum = active.reduce((sum, s) => sum + s.pricePix, 0);
    return { activeCount: active.length, cardSum, pixSum };
  }, [services]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const card = Number.parseFloat(newCard.replace(',', '.'));
    const pix = newPix.trim()
      ? Number.parseFloat(newPix.replace(',', '.'))
      : Number((card * 0.9).toFixed(2));
    const dur = Number.parseInt(newDuration, 10) || 60;

    if (!newName.trim()) {
      setFormError('Informe o nome do serviço.');
      return;
    }
    if (!Number.isFinite(card) || card <= 0) {
      setFormError('Informe um valor válido no cartão.');
      return;
    }
    if (!Number.isFinite(pix) || pix < 0) {
      setFormError('Informe um valor válido no Pix.');
      return;
    }

    onAdd({
      name: newName.trim(),
      category: newCategory,
      priceCard: card,
      pricePix: pix,
      durationMin: Math.max(10, dur),
      active: true,
    });

    setNewName('');
    setNewCard('');
    setNewPix('');
    setNewDuration('60');
    setFormError('');
    setShowAddRow(false);
  };

  return (
    <div className="space-y-5">
      {/* Header & Workspace Tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Serviços, Receitas & Preços
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Configure insumos baixados automaticamente do estoque nas OS, prazos de manutenção e a
            tabela rápida do orçamento.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-[#F0F2F5] p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('sql')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors ${
              tab === 'sql'
                ? 'bg-white text-[#111418] shadow-xs'
                : 'text-[#525B67] hover:text-[#111418]'
            }`}
          >
            <Database className="h-3.5 w-3.5 text-[#9A5B13]" />
            <span>Banco SQL & Receitas ({sqlServices.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('rapida')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors ${
              tab === 'rapida'
                ? 'bg-white text-[#111418] shadow-xs'
                : 'text-[#525B67] hover:text-[#111418]'
            }`}
          >
            <Wrench className="h-3.5 w-3.5 text-[#9A5B13]" />
            <span>Tabela Rápida ({services.length})</span>
          </button>
        </div>
      </div>

      {tab === 'sql' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5">
            <input
              type="search"
              value={sqlSearch}
              onChange={(e) => setSqlSearch(e.target.value)}
              placeholder="Buscar serviço SQL ou tag..."
              className="h-9 min-w-[220px] flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadSql()}
                disabled={sqlLoading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] hover:bg-[#F7F8FA]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${sqlLoading ? 'animate-spin' : ''}`} />
                <span>Atualizar</span>
              </button>
              {canCreateEdit && onReplaceCatalogFromSql && sqlServices.length > 0 && (
                <button
                  type="button"
                  onClick={() => handlePullSqlToQuickCatalog(sqlServices, false)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D9B88C] bg-[#FBF4EB] px-3 text-xs font-semibold text-[#9A5B13] hover:bg-[#F6E9D7]"
                >
                  <ArrowDownUp className="h-3.5 w-3.5" />
                  <span>Sincronizar Tabela Rápida</span>
                </button>
              )}
              {canCreateEdit && (
                <button
                  type="button"
                  onClick={() => setShowNewSqlForm((v) => !v)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white hover:bg-[#232932]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Novo serviço SQL</span>
                </button>
              )}
            </div>
          </div>

          {sqlError && (
            <div className="flex items-center gap-2 rounded-xl border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{sqlError}</span>
            </div>
          )}

          {showNewSqlForm && canCreateEdit && (
            <form
              onSubmit={(e) => void handleCreateSqlSubmit(e)}
              className="space-y-3 rounded-xl border border-[#D4D9E2] bg-white p-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-[#111418]">Cadastrar serviço no banco SQL</h2>
                <button
                  type="button"
                  onClick={() => setShowNewSqlForm(false)}
                  className="rounded p-1 text-[#6E7785] hover:bg-[#F0F2F5]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-6">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-[#525B67]">Nome do serviço *</label>
                  <input
                    type="text"
                    required
                    value={sqlNewNome}
                    onChange={(e) => setSqlNewNome(e.target.value)}
                    placeholder="Ex.: Vitrificação Cerâmica 9H"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-[#111418]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[#525B67]">Categoria</label>
                  <select
                    value={sqlNewCategoria}
                    onChange={(e) => setSqlNewCategoria(e.target.value as ServiceCategory)}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-[#111418]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    <option value="Avulso">Avulso</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[#525B67]">Cartão (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={sqlNewPreco}
                    onChange={(e) => setSqlNewPreco(e.target.value)}
                    placeholder="0,00"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-[#111418] tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[#525B67]">Pix (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={sqlNewPrecoPix}
                    onChange={(e) => setSqlNewPrecoPix(e.target.value)}
                    placeholder="Auto (-10%)"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-[#111418] tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-[#525B67]">Duração (min)</label>
                  <input
                    type="number"
                    step="5"
                    min="10"
                    value={sqlNewDuracao}
                    onChange={(e) => setSqlNewDuracao(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-[#111418] tabular-nums"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block font-medium text-[#525B67]">Descrição</label>
                  <input
                    type="text"
                    value={sqlNewDesc}
                    onChange={(e) => setSqlNewDesc(e.target.value)}
                    placeholder="Detalhes do procedimento..."
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-[#111418]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-[#525B67]">Retorno (meses)</label>
                  <div className="flex h-9 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={sqlNewManut}
                      onChange={(e) => setSqlNewManut(e.target.checked)}
                      aria-label="Manutenção periódica"
                      className="h-4 w-4 accent-[#9A5B13]"
                    />
                    <input
                      type="text"
                      disabled={!sqlNewManut}
                      value={sqlNewIntervalo}
                      onChange={(e) => setSqlNewIntervalo(e.target.value)}
                      placeholder="6"
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 font-mono text-[#111418] disabled:opacity-50"
                    />
                  </div>
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#111418]">
                    <input
                      type="checkbox"
                      checked={sqlNewAtivo}
                      onChange={(e) => setSqlNewAtivo(e.target.checked)}
                      className="h-4 w-4 accent-[#111418]"
                    />
                    <span>Serviço ativo</span>
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewSqlForm(false)}
                  className="h-9 rounded-lg border border-[#DCE0E6] px-3 font-medium text-[#525B67]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingSql}
                  className="h-9 rounded-lg bg-[#111418] px-4 font-semibold text-white hover:bg-[#232932] disabled:opacity-50"
                >
                  {creatingSql ? 'Salvando...' : 'Salvar serviço SQL'}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                    <th className="px-4 py-2.5 font-medium">Serviço SQL</th>
                    <th className="px-4 py-2.5 font-medium">Categoria / Tempo</th>
                    <th className="px-4 py-2.5 font-medium">Retorno</th>
                    <th className="px-4 py-2.5 font-medium">Receita de insumos</th>
                    {canViewFinance && (
                      <>
                        <th className="px-4 py-2.5 text-right font-medium">Cartão</th>
                        <th className="px-4 py-2.5 text-right font-medium">Pix</th>
                        <th className="px-4 py-2.5 text-right font-medium">Custo insumos</th>
                        <th className="px-4 py-2.5 text-right font-medium">Margem est.</th>
                      </>
                    )}
                    <th className="px-4 py-2.5 text-center font-medium">OS</th>
                    {canCreateEdit && <th className="px-4 py-2.5 text-right font-medium">Configurar</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {sqlLoading && sqlServices.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-[#6E7785]">
                        Carregando serviços do banco SQL...
                      </td>
                    </tr>
                  ) : filteredSql.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-[#6E7785]">
                        Nenhum serviço SQL encontrado.
                      </td>
                    </tr>
                  ) : (
                    filteredSql.map((srv) => {
                      const isEditing = editingSqlId === srv.idServicos;
                      return (
                        <tr
                          key={srv.idServicos}
                          className={`align-top transition-colors hover:bg-[#FAFBFD] ${
                            srv.ativo === false ? 'opacity-55' : ''
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#111418]">
                              <span className="mr-1.5 font-mono text-[10.5px] text-[#9A5B13]">
                                #{srv.idServicos}
                              </span>
                              {srv.nome}
                              {srv.ativo === false && (
                                <span className="ml-2 rounded bg-[#F0F2F5] px-1.5 py-0.5 text-[10px] font-medium text-[#6E7785]">
                                  Inativo
                                </span>
                              )}
                            </p>
                            {srv.descricao && (
                              <p className="mt-0.5 max-w-[260px] truncate text-[11px] text-[#6E7785]">
                                {srv.descricao}
                              </p>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-[11px] text-[#525B67]">
                            <p className="font-medium text-[#111418]">
                              {normalizeServiceCategory(srv.categoria || srv.tags)}
                            </p>
                            <p className="font-mono text-[10.5px] text-[#6E7785]">
                              {formatDuration(srv.duracao_min || 60)}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px]">
                            {srv.manutencao_obrigatoria && srv.intervalos_meses ? (
                              <span className="rounded bg-[#FBF4EB] px-2 py-0.5 font-semibold text-[#9A5B13]">
                                A cada {srv.intervalos_meses}m
                              </span>
                            ) : (
                              <span className="text-[#8A94A3]">Avulso</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {srv.insumos.length === 0 ? (
                              <span className="text-[#8A94A3]">Sem insumos vinculados</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {srv.insumos.map((ins) => (
                                  <span
                                    key={ins.id}
                                    className="inline-flex items-center gap-1 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-1.5 py-0.5 text-[10.5px] text-[#111418]"
                                  >
                                    <Package className="h-2.5 w-2.5 text-[#9A5B13]" />
                                    <span className="font-mono font-semibold">{ins.quantidade}</span>
                                    <span>{ins.unidade}</span>
                                    <span className="max-w-[140px] truncate">{ins.descricao}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          {canViewFinance && (
                            <>
                              <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-[#111418] tabular-nums">
                                {formatBRL(srv.preco)}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-[#0E7A46] tabular-nums">
                                {formatBRL(srv.preco_pix)}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-[#525B67] tabular-nums">
                                {srv.custoInsumos > 0 ? formatBRL(srv.custoInsumos) : '—'}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-bold text-[#0E7A46] tabular-nums">
                                {formatBRL(srv.margemEstimada)}
                              </td>
                            </>
                          )}
                          <td className="whitespace-nowrap px-4 py-3 text-center font-mono text-[#6E7785] tabular-nums">
                            {srv.osCount}
                          </td>
                          {canCreateEdit && (
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  isEditing ? setEditingSqlId(null) : openEditRecipe(srv)
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E6] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111418] hover:bg-[#F3F5F8]"
                              >
                                <Edit3 className="h-3 w-3 text-[#9A5B13]" />
                                <span>{isEditing ? 'Fechar' : 'Editar'}</span>
                              </button>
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

          {/* Recipe & Interval Edit Modal */}
          {editingSqlId !== null && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-4 backdrop-blur-[1px]"
              role="dialog"
              aria-modal="true"
              onClick={() => setEditingSqlId(null)}
            >
              <form
                onSubmit={(e) => void handleSaveSqlRecipe(e)}
                onClick={(e) => e.stopPropagation()}
                className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white text-xs shadow-xl"
              >
                <div className="flex items-center justify-between border-b border-[#ECEFF3] bg-[#FAFBFD] px-5 py-4">
                  <h2 className="text-sm font-bold text-[#111418]">
                    Configurar Serviço SQL #{editingSqlId} & Insumos
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingSqlId(null)}
                    className="rounded p-1 text-[#6E7785] hover:bg-[#E3E6EC]/60"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto p-5">
                  <div className="grid gap-3 sm:grid-cols-6">
                    <div className="sm:col-span-4">
                      <label className="mb-1 block font-semibold text-[#111418]">Nome</label>
                      <input
                        type="text"
                        required
                        value={editNome}
                        onChange={(e) => setEditNome(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-[#111418]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-[#111418]">Categoria</label>
                      <select
                        value={editCategoria}
                        onChange={(e) => setEditCategoria(e.target.value as ServiceCategory)}
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-[#111418]"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        <option value="Avulso">Avulso</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-[#111418]">Cartão (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editPreco}
                        onChange={(e) => setEditPreco(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-[#111418] tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-[#111418]">Pix (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editPrecoPix}
                        onChange={(e) => setEditPrecoPix(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-[#0E7A46] tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-[#111418]">Duração (min)</label>
                      <input
                        type="number"
                        step="5"
                        min="10"
                        value={editDuracao}
                        onChange={(e) => setEditDuracao(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-[#111418] tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">Descrição</label>
                    <input
                      type="text"
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-[#111418]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-[#111418]">
                        <input
                          type="checkbox"
                          checked={editManut}
                          onChange={(e) => setEditManut(e.target.checked)}
                          className="h-4 w-4 accent-[#9A5B13]"
                        />
                        <span>Lembrete de retorno</span>
                      </label>
                      {editManut && (
                        <div className="flex items-center gap-2">
                          <span className="text-[#525B67]">Meses:</span>
                          <input
                            type="text"
                            value={editIntervalo}
                            onChange={(e) => setEditIntervalo(e.target.value)}
                            placeholder="6"
                            className="h-8 w-16 rounded-md border border-[#DCE0E6] bg-white px-2 text-center font-mono text-[#111418]"
                          />
                        </div>
                      )}
                    </div>

                    <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-[#111418]">
                      <input
                        type="checkbox"
                        checked={editAtivo}
                        onChange={(e) => setEditAtivo(e.target.checked)}
                        className="h-4 w-4 accent-[#111418]"
                      />
                      <span>Ativo no catálogo</span>
                    </label>
                  </div>

                  <div className="space-y-2.5 rounded-lg border border-[#E3E6EC] p-3.5">
                    <div>
                      <p className="font-semibold text-[#111418]">
                        Receita de insumos consumidos por execução
                      </p>
                      <p className="text-[11px] text-[#6E7785]">
                        Estes produtos serão baixados automaticamente do estoque ao gerar OS ou
                        aprovar orçamento.
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <select
                        value={pickedProdutoId}
                        onChange={(e) => setPickedProdutoId(e.target.value)}
                        className="h-9 flex-1 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418]"
                      >
                        <option value="">Selecionar produto do estoque...</option>
                        {sqlProducts.map((p) => (
                          <option key={p.idProdutos} value={p.idProdutos}>
                            {p.descricao} ({p.unidade} · estoque: {p.estoque})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAddInsumoToEdit}
                        disabled={!pickedProdutoId}
                        className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#111418] px-3 font-semibold text-white hover:bg-[#232932] disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Incluir</span>
                      </button>
                    </div>

                    {editInsumos.length === 0 ? (
                      <p className="py-2 text-center text-[11px] text-[#8A94A3]">
                        Nenhum produto vinculado a este serviço.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#ECEFF3] rounded-lg border border-[#DCE0E6] bg-[#FAFBFD]">
                        {editInsumos.map((ins) => (
                          <div key={ins.produtos_id} className="flex items-center gap-2 px-3 py-2">
                            <span className="min-w-0 flex-1 truncate font-medium text-[#111418]">
                              {ins.descricao}
                            </span>
                            <input
                              type="number"
                              min="0.01"
                              step="0.1"
                              value={ins.quantidade}
                              onChange={(e) =>
                                setEditInsumos((prev) =>
                                  prev.map((x) =>
                                    x.produtos_id === ins.produtos_id
                                      ? {
                                          ...x,
                                          quantidade: Math.max(0.01, Number(e.target.value) || 1),
                                        }
                                      : x
                                  )
                                )
                              }
                              className="h-7 w-16 rounded border border-[#DCE0E6] bg-white px-1.5 text-center font-mono"
                            />
                            <span className="w-8 text-[11px] text-[#6E7785]">{ins.unidade}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditInsumos((prev) =>
                                  prev.filter((x) => x.produtos_id !== ins.produtos_id)
                                )
                              }
                              className="rounded p-1 text-[#6E7785] hover:bg-[#FEE2E2] hover:text-[#B42318]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex justify-end gap-2 border-t border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => setEditingSqlId(null)}
                    className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-3.5 font-medium text-[#525B67]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingRecipe}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#9A5B13] px-4 font-semibold text-white hover:bg-[#7E490D] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{savingRecipe ? 'Salvando...' : 'Salvar receita'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      ) : (
        <>
          {canCreateEdit && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void handlePushQuickCatalogToSql()}
                disabled={syncingCatalog || services.length === 0}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D9B88C] bg-[#FBF4EB] px-3.5 py-2 text-xs font-semibold text-[#9A5B13] transition-colors hover:bg-[#F6E9D7] disabled:opacity-50"
              >
                <ArrowDownUp className={`h-3.5 w-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
                <span>{syncingCatalog ? 'Sincronizando...' : 'Gravar tabela no Banco SQL'}</span>
              </button>

              {confirmRestore ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-white px-2.5 py-1.5 text-xs">
                  <span className="text-[#525B67]">Restaurar os 9 padrões?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreDefaults();
                      setConfirmRestore(false);
                    }}
                    className="rounded bg-[#111418] px-2 py-1 font-medium text-white hover:bg-[#232932]"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRestore(false)}
                    className="rounded px-2 py-1 text-[#525B67] hover:bg-[#F0F2F5]"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRestore(true)}
                  className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F5F6F8]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restaurar padrão
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowAddRow((v) => !v)}
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#111418] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#232932]"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar serviço
              </button>
            </div>
          )}

      {/* Add Service Inline Form */}
      {showAddRow && (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-xl border border-[#D4D9E2] bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#111418]">Novo serviço</h2>
            <button
              type="button"
              onClick={() => {
                setShowAddRow(false);
                setFormError('');
              }}
              aria-label="Fechar formulário"
              className="rounded p-1 text-[#6E7785] hover:bg-[#F0F2F5] hover:text-[#111418]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[#525B67]">
                Nome do serviço
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex.: Vitrificação de Pintura"
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525B67]">Categoria</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as ServiceCategory)}
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2.5 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525B67]">
                Cartão (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={newCard}
                onChange={(e) => setNewCard(e.target.value)}
                placeholder="0,00"
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525B67]">Pix (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={newPix}
                onChange={(e) => setNewPix(e.target.value)}
                placeholder="Opcional (-10%)"
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#525B67]">
                Tempo (min)
              </label>
              <input
                type="number"
                step="5"
                min="10"
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {formError && <p className="text-xs text-[#B91C1C]">{formError}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddRow(false);
                setFormError('');
              }}
              className="rounded-lg border border-[#D4D9E2] bg-white px-4 py-2 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111418] px-4 py-2 text-xs font-medium text-white hover:bg-[#232932]"
            >
              <Check className="h-3.5 w-3.5" />
              Salvar serviço
            </button>
          </div>
        </form>
      )}

      {/* Catalog Table */}
      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E6EC] p-4">
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#F0F2F5] p-1">
            {(['Todos', ...CATEGORIES] as CategoryFilter[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  filter === cat
                    ? 'bg-white text-[#111418] shadow-xs'
                    : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#525B67] tabular-nums">
            <span>{totals.activeCount} ativos</span>
            {canViewFinance && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Soma cartão{' '}
                  <strong className="font-mono text-[#111418]">
                    {formatBRL(totals.cardSum)}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Soma Pix{' '}
                  <strong className="font-mono text-[#0E7A46]">
                    {formatBRL(totals.pixSum)}
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                <th className="w-12 px-4 py-3 text-center font-medium">Ativo</th>
                <th className="px-4 py-3 font-medium">Serviço</th>
                <th className="px-4 py-3 font-medium">Categoria</th>
                <th className="w-28 px-4 py-3 font-medium">Duração</th>
                {canViewFinance && (
                  <>
                    <th className="w-36 px-4 py-3 text-right font-medium">Cartão (R$)</th>
                    <th className="w-36 px-4 py-3 text-right font-medium">Pix (R$)</th>
                    <th className="w-28 px-4 py-3 text-right font-medium">Desc. Pix</th>
                  </>
                )}
                {canDelete && <th className="w-24 px-4 py-3 text-right font-medium">Ação</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF3]">
              {filtered.map((srv) => {
                const diff = Math.max(0, srv.priceCard - srv.pricePix);
                const pct = srv.priceCard > 0 ? (diff / srv.priceCard) * 100 : 0;
                const isConfirming = confirmDeleteId === srv.id;

                return (
                  <tr
                    key={srv.id}
                    className={`transition-colors hover:bg-[#FAFBFD] ${
                      !srv.active ? 'opacity-55' : ''
                    }`}
                  >
                    <td className="px-4 py-2.5 text-center">
                      <input
                        type="checkbox"
                        disabled={!canCreateEdit}
                        checked={srv.active}
                        onChange={(e) => onUpdate(srv.id, { active: e.target.checked })}
                        aria-label={`Ativar serviço ${srv.name}`}
                        className="h-4 w-4 rounded border-[#C6CCD5] accent-[#111418] disabled:opacity-60"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        {srv.dbServiceId && (
                          <span className="shrink-0 rounded bg-[#FBF4EB] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#9A5B13]">
                            SQL #{srv.dbServiceId}
                          </span>
                        )}
                        <input
                          type="text"
                          disabled={!canCreateEdit}
                          value={srv.name}
                          onChange={(e) => onUpdate(srv.id, { name: e.target.value })}
                          className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-[#111418] hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                        />
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        disabled={!canCreateEdit}
                        value={srv.category}
                        onChange={(e) =>
                          onUpdate(srv.id, { category: e.target.value as ServiceCategory })
                        }
                        className="rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs text-[#525B67] hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          disabled={!canCreateEdit}
                          min="10"
                          step="5"
                          value={srv.durationMin}
                          onChange={(e) =>
                            onUpdate(srv.id, {
                              durationMin: Math.max(10, Number.parseInt(e.target.value, 10) || 0),
                            })
                          }
                          aria-label={`Duração em minutos de ${srv.name}`}
                          className="w-16 rounded-md border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-[#525B67] tabular-nums hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                        />
                        <span className="text-[11px] text-[#6E7785]">
                          ({formatDuration(srv.durationMin)})
                        </span>
                      </div>
                    </td>
                    {canViewFinance && (
                      <>
                        <td className="px-4 py-2.5 text-right">
                          <input
                            type="number"
                            disabled={!canCreateEdit}
                            step="0.01"
                            min="0"
                            value={srv.priceCard}
                            onChange={(e) =>
                              onUpdate(srv.id, {
                                priceCard: Math.max(0, Number.parseFloat(e.target.value) || 0),
                              })
                            }
                            aria-label={`Preço no cartão de ${srv.name}`}
                            className="w-28 rounded-md border border-transparent bg-transparent px-2 py-1 text-right font-mono text-sm font-medium text-[#111418] tabular-nums hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <input
                            type="number"
                            disabled={!canCreateEdit}
                            step="0.01"
                            min="0"
                            value={srv.pricePix}
                            onChange={(e) =>
                              onUpdate(srv.id, {
                                pricePix: Math.max(0, Number.parseFloat(e.target.value) || 0),
                              })
                            }
                            aria-label={`Preço no Pix de ${srv.name}`}
                            className="w-28 rounded-md border border-transparent bg-transparent px-2 py-1 text-right font-mono text-sm font-semibold text-[#0E7A46] tabular-nums hover:border-[#D4D9E2] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:hover:border-transparent"
                          />
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-xs text-[#525B67] tabular-nums">
                          {diff > 0 ? `-${formatBRL(diff)} (${pct.toFixed(0)}%)` : '—'}
                        </td>
                      </>
                    )}
                    {canDelete && (
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDelete(srv.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded bg-[#B91C1C] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#991B1B]"
                            >
                              Sim
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-1 text-[11px] text-[#525B67] hover:bg-[#F0F2F5]"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(srv.id)}
                            aria-label={`Remover serviço ${srv.name}`}
                            className="rounded-md p-1.5 text-[#6E7785] transition-colors hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
