import { useCallback, useEffect, useState } from 'react';
import {
  type DbLookupOptions,
  type DbVehicleRow,
  createVehicle,
  deleteVehicle,
  fetchLookups,
  fetchVehicles,
  updateVehicle,
} from '../utils/starModulesApi';
import { formatDateBR } from '../utils/whatsapp';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  Car,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface VehiclesViewProps {
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canUseEditor?: boolean;
  onCreateVoucherForVehicle: (prefill: {
    customerName: string;
    customerPhone: string;
    vehicleModel: string;
    vehicleColor: string;
    vehiclePlate: string;
  }) => void;
  onNotify: (message: string, isError?: boolean) => void;
  onDataChanged?: () => void;
}

type SortKey = 'id' | 'placa' | 'carro' | 'cliente' | 'os' | 'ano';

const VEHICLE_TYPES = ['Carro', 'Moto', 'Caminhonete', 'Caminhão'] as const;
const BR_UFS = [
  'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG',
  'PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO',
];
const PAGE_SIZE = 30;

interface VehicleFormState {
  idClientes: string;
  carro: string;
  placa: string;
  montadora: string;
  anoFabricacao: string;
  anoModelo: string;
  cor: string;
  tipo: string;
  bancoCouro: 'Sim' | 'Não';
  chassi: string;
  municipio: string;
  uf: string;
  status: string;
}

const EMPTY_FORM: VehicleFormState = {
  idClientes: '',
  carro: '',
  placa: '',
  montadora: '',
  anoFabricacao: '',
  anoModelo: '',
  cor: '',
  tipo: 'Carro',
  bancoCouro: 'Não',
  chassi: '',
  municipio: '',
  uf: '',
  status: 'Ativo',
};

export function VehiclesView({
  canCreateEdit = true,
  canDelete = true,
  canUseEditor = true,
  onCreateVoucherForVehicle,
  onNotify,
  onDataChanged,
}: VehiclesViewProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [tipo, setTipo] = useState('todos');
  const [bancoCouro, setBancoCouro] = useState('todos');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [sort, setSort] = useState<SortKey>('id');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [vehicles, setVehicles] = useState<DbVehicleRow[]>([]);
  const [metrics, setMetrics] = useState<{
    total: number;
    carros: number;
    motos: number;
    outros: number;
    comCouro: number;
    comOs: number;
    ativos?: number;
    inativos?: number;
  }>({
    total: 0,
    carros: 0,
    motos: 0,
    outros: 0,
    comCouro: 0,
    comOs: 0,
    ativos: 0,
    inativos: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [clientesLookup, setClientesLookup] = useState<DbLookupOptions['clientes']>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DbVehicleRow | null>(null);
  const [form, setForm] = useState<VehicleFormState>(EMPTY_FORM);
  const [clientFilter, setClientFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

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
      const res = await fetchVehicles({
        search: debouncedSearch,
        tipo,
        bancoCouro,
        status: statusFilter,
        sort,
        dir,
      });
      setVehicles(res.vehicles);
      setMetrics(res.metrics);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar veículos.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, tipo, bancoCouro, statusFilter, sort, dir]);

  useEffect(() => {
    void load();
  }, [load]);

  const ensureLookups = useCallback(async () => {
    if (clientesLookup.length > 0) return;
    try {
      const opts = await fetchLookups();
      setClientesLookup(opts.clientes);
    } catch {
      // Handled when saving
    }
  }, [clientesLookup.length]);

  const openCreate = () => {
    void ensureLookups();
    setEditing(null);
    setForm(EMPTY_FORM);
    setClientFilter('');
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (v: DbVehicleRow) => {
    void ensureLookups();
    setEditing(v);
    setForm({
      idClientes: String(v.idClientes),
      carro: v.carro,
      placa: v.placa,
      montadora: v.montadora,
      anoFabricacao: v.anoFabricacao,
      anoModelo: v.anoModelo,
      cor: v.cor,
      tipo: v.tipo || 'Carro',
      bancoCouro: v.bancoCouro === 'Sim' ? 'Sim' : 'Não',
      chassi: v.chassi,
      municipio: v.municipio,
      uf: v.uf,
      status: v.status?.trim() || 'Ativo',
    });
    setClientFilter('');
    setFormError('');
    setModalOpen(true);
  };

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const handleSort = (key: SortKey) => {
    if (sort === key) {
      setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(key);
      setDir(key === 'id' || key === 'os' || key === 'ano' ? 'desc' : 'asc');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!form.idClientes) {
      setFormError('Selecione o cliente proprietário.');
      return;
    }
    if (!form.carro.trim() || !form.placa.trim()) {
      setFormError('Informe o modelo e a placa do veículo.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        idClientes: Number(form.idClientes),
        carro: form.carro.trim(),
        placa: form.placa.trim().toUpperCase(),
        montadora: form.montadora.trim(),
        anoFabricacao: form.anoFabricacao.trim(),
        anoModelo: form.anoModelo.trim(),
        cor: form.cor.trim(),
        tipo: form.tipo,
        bancoCouro: form.bancoCouro,
        chassi: form.chassi.trim().toUpperCase(),
        municipio: form.municipio.trim(),
        uf: form.uf.trim().toUpperCase(),
        status: form.status.trim(),
      };
      if (editing) {
        await updateVehicle(editing.idCarros, payload);
        onNotify(`Veículo ${payload.placa} atualizado`);
      } else {
        const res = await createVehicle(payload);
        onNotify(`Veículo #${res.idCarros} (${payload.placa}) cadastrado`);
      }
      setModalOpen(false);
      await load();
      onDataChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao salvar veículo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (v: DbVehicleRow) => {
    try {
      await deleteVehicle(v.idCarros);
      setConfirmDeleteId(null);
      onNotify(`Veículo ${v.placa} removido`);
      await load();
      onDataChanged?.();
    } catch (err) {
      setConfirmDeleteId(null);
      onNotify(err instanceof Error ? err.message : 'Não foi possível excluir o veículo.', true);
    }
  };

  const filteredClients = clientFilter.trim()
    ? clientesLookup.filter((c) => {
        const q = clientFilter.toLowerCase().trim();
        return (
          c.nomeCliente.toLowerCase().includes(q) ||
          String(c.numero_cadastro) === q.replace(/^#/, '') ||
          c.documento.toLowerCase().includes(q)
        );
      })
    : clientesLookup;

  const visibleRows = vehicles.slice(0, visibleCount);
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
            Veículos
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Tabela <span className="font-mono">carros</span> vinculada aos clientes e ordens de
            serviço
          </p>
        </div>
        {canCreateEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-9 items-center gap-1.5 self-start rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932] sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Novo veículo</span>
          </button>
        )}
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white sm:grid-cols-4 sm:divide-y-0">
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Total cadastrados</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
            {metrics.total}
          </p>
          {(metrics.inativos ?? 0) > 0 && (
            <p className="text-[10.5px] text-[#6E7785]">
              {metrics.ativos ?? 0} ativos · <span className="text-[#9A5B13]">{metrics.inativos} inativo(s)</span>
            </p>
          )}
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Carros</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
            {metrics.carros}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Motos / Outros</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
            {metrics.motos + metrics.outros}
          </p>
          <p className="text-[10.5px] text-[#6E7785]">
            {metrics.motos} motos · {metrics.outros} utilitários
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Banco de couro</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#9A5B13] tabular-nums">
            {metrics.comCouro}
          </p>
          <p className="text-[10.5px] text-[#6E7785]">{metrics.comOs} com OS vinculada</p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por placa, modelo, montadora, cliente, #cadastro, chassi, cor ou cidade..."
            className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={tipo}
            onChange={(e) => {
              setTipo(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            aria-label="Filtrar por tipo de veículo"
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
          >
            <option value="todos">Tipo: Todos</option>
            {VEHICLE_TYPES.map((t) => (
              <option key={t} value={t.toLowerCase()}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={bancoCouro}
            onChange={(e) => {
              setBancoCouro(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            aria-label="Filtrar por banco de couro"
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
          >
            <option value="todos">Couro: Todos</option>
            <option value="sim">Com banco de couro</option>
            <option value="nao">Sem banco de couro</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            aria-label="Filtrar por status do veículo"
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
          >
            <option value="todos">Status: Todos</option>
            <option value="ativo">Com proprietário (Ativo)</option>
            <option value="inativo">Inativos / Vendidos</option>
          </select>
          <span className="font-mono text-[11px] text-[#6E7785] tabular-nums">
            {vehicles.length} resultado(s)
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Vehicles Table */}
      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('id')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    ID <SortIcon col="id" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('placa')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Placa <SortIcon col="placa" />
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('carro')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Montadora / Modelo <SortIcon col="carro" />
                  </button>
                </th>
                <th className="hidden px-3.5 py-2.5 font-medium md:table-cell">
                  <button
                    type="button"
                    onClick={() => handleSort('ano')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Ano / Cor <SortIcon col="ano" />
                  </button>
                </th>
                <th className="hidden px-3.5 py-2.5 font-medium lg:table-cell">Tipo / Couro</th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('cliente')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    Cliente <SortIcon col="cliente" />
                  </button>
                </th>
                <th className="hidden px-3.5 py-2.5 font-medium xl:table-cell">Cidade / Chassi</th>
                <th className="px-3.5 py-2.5 text-center font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('os')}
                    className="inline-flex items-center gap-1 hover:text-[#111418]"
                  >
                    OS <SortIcon col="os" />
                  </button>
                </th>
                {(canCreateEdit || canDelete || (canUseEditor && canCreateEdit)) && (
                  <th className="px-3.5 py-2.5 text-right font-medium">Ações</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF3]">
              {loading && vehicles.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-[#6E7785]">
                    Carregando veículos...
                  </td>
                </tr>
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-[#6E7785]">
                    Nenhum veículo encontrado com os filtros aplicados.
                  </td>
                </tr>
              ) : (
                visibleRows.map((v) => {
                  const anoStr =
                    v.anoFabricacao && v.anoModelo
                      ? `${v.anoFabricacao}/${v.anoModelo}`
                      : v.anoModelo || v.anoFabricacao || '—';
                  const isConfirming = confirmDeleteId === v.idCarros;
                  return (
                    <tr key={v.idCarros} className="transition-colors hover:bg-[#FAFBFD]">
                      <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#6E7785] tabular-nums">
                        {v.idCarros}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <span className="inline-block rounded-md border border-[#DCE0E6] bg-[#F7F8FA] px-2 py-0.5 font-mono text-[11px] font-bold tracking-wider text-[#111418] tabular-nums">
                          {v.placa || '—'}
                        </span>
                      </td>
                      <td className="max-w-[210px] px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate font-semibold text-[#111418]">{v.carro}</p>
                          {(v.status ?? 'Ativo').trim().toLowerCase() === 'inativo' ? (
                            <span className="shrink-0 rounded border border-[#F8C2C2] bg-[#FEE2E2] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#B42318]">
                              Inativo
                            </span>
                          ) : null}
                        </div>
                        <p className="truncate text-[11px] text-[#6E7785]">
                          {v.montadora || 'Montadora não informada'}
                          {v.status && v.status.trim().toLowerCase() !== 'ativo' && v.status.trim().toLowerCase() !== 'inativo'
                            ? ` · ${v.status}`
                            : ''}
                        </p>
                      </td>
                      <td className="hidden whitespace-nowrap px-3.5 py-2.5 text-[#525B67] md:table-cell">
                        <p className="font-mono text-[11px] tabular-nums">{anoStr}</p>
                        <p className="text-[11px] text-[#6E7785]">{v.cor || '—'}</p>
                      </td>
                      <td className="hidden whitespace-nowrap px-3.5 py-2.5 lg:table-cell">
                        <span className="text-[#111418]">{v.tipo || 'Carro'}</span>
                        {v.bancoCouro === 'Sim' && (
                          <span className="ml-1.5 rounded-md border border-[#EBD2B0] bg-[#FBF4EB] px-1.5 py-0.5 text-[10px] font-semibold text-[#9A5B13]">
                            Couro
                          </span>
                        )}
                      </td>
                      <td className="max-w-[190px] px-3.5 py-2.5">
                        <p className="truncate font-medium text-[#111418]">
                          {v.clienteNumeroCadastro !== null && (
                            <span className="mr-1 font-mono text-[11px] font-semibold text-[#9A5B13] tabular-nums">
                              #{v.clienteNumeroCadastro}
                            </span>
                          )}
                          {v.nome_cliente || `ID #${v.idClientes}`}
                        </p>
                        {v.clienteTelefone && (
                          <p className="truncate font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                            {v.clienteTelefone}
                          </p>
                        )}
                      </td>
                      <td className="hidden max-w-[160px] px-3.5 py-2.5 text-[11px] text-[#6E7785] xl:table-cell">
                        <p className="truncate">
                          {v.municipio
                            ? `${v.municipio}${v.uf ? `/${v.uf}` : ''}`
                            : v.uf || '—'}
                        </p>
                        {v.chassi && (
                          <p className="truncate font-mono text-[10px]">{v.chassi}</p>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-center">
                        <span className="inline-block rounded-md border border-[#ECEFF3] bg-[#F7F8FA] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#111418] tabular-nums">
                          {v.osCount}
                        </span>
                        {v.lastOsDate && (
                          <p className="mt-0.5 font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                            {formatDateBR(v.lastOsDate.slice(0, 10))}
                          </p>
                        )}
                      </td>
                      {(canCreateEdit || canDelete || (canUseEditor && canCreateEdit)) && (
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                          {isConfirming && canDelete ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(v)}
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
                            <div className="inline-flex items-center gap-1">
                              {canUseEditor && canCreateEdit && (
                                <button
                                  type="button"
                                  title="Criar agendamento / comprovante WhatsApp"
                                  onClick={() =>
                                    onCreateVoucherForVehicle({
                                      customerName: v.nome_cliente,
                                      customerPhone: v.clienteTelefone,
                                      vehicleModel: [v.montadora, v.carro].filter(Boolean).join(' '),
                                      vehicleColor: v.cor,
                                      vehiclePlate: v.placa,
                                    })
                                  }
                                  className="rounded-md p-1.5 text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#0E7A46]"
                                >
                                  <CalendarPlus className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canCreateEdit && (
                                <button
                                  type="button"
                                  title="Editar veículo"
                                  onClick={() => openEdit(v)}
                                  className="rounded-md p-1.5 text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  title={
                                    v.osCount > 0
                                      ? `Vinculado a ${v.osCount} OS (exclusão bloqueada)`
                                      : 'Excluir veículo'
                                  }
                                  onClick={() => setConfirmDeleteId(v.idCarros)}
                                  disabled={v.osCount > 0}
                                  className="rounded-md p-1.5 text-[#525B67] hover:bg-[#FEE2E2] hover:text-[#B42318] disabled:cursor-not-allowed disabled:opacity-35"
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

        {visibleCount < vehicles.length && (
          <div className="flex items-center justify-center gap-3 border-t border-[#ECEFF3] bg-[#FAFBFD] px-4 py-3">
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="rounded-lg border border-[#DCE0E6] bg-white px-3.5 py-1.5 text-xs font-medium text-[#111418] hover:bg-[#F0F2F5]"
            >
              Carregar mais ({vehicles.length - visibleCount} restantes)
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(vehicles.length)}
              className="text-xs font-medium text-[#9A5B13] hover:underline"
            >
              Mostrar todos
            </button>
          </div>
        )}
      </div>

      {/* Create / Edit Vehicle Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? `Editar veículo ${editing.placa}` : 'Novo veículo'}
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="flex items-center gap-2">
                <Car className="h-4 w-4 text-[#9A5B13]" />
                <h2 className="text-sm font-bold text-[#111418]">
                  {editing ? `Editar veículo #${editing.idCarros}` : 'Cadastrar novo veículo'}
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

              {/* Client selector with autocomplete search dropdown */}
              <div className="relative space-y-1.5">
                <label className="block font-semibold text-[#111418]">
                  Cliente proprietário (<span className="font-mono font-normal">idClientes</span>) *
                </label>
                {form.idClientes ? (
                  <div className="flex items-center justify-between rounded-lg border border-[#9A5B13] bg-[#FBF4EB] px-3 py-2 text-xs">
                    <div>
                      <span className="font-semibold text-[#111418]">
                        {(() => {
                          const found = clientesLookup.find((c) => String(c.idClientes) === form.idClientes);
                          return found
                            ? `Nº ${found.numero_cadastro} · ${found.nomeCliente}${found.documento ? ` (${found.documento})` : ''}`
                            : `ID #${form.idClientes}`;
                        })()}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setForm((f) => ({ ...f, idClientes: '' }));
                        setClientFilter('');
                      }}
                      className="font-medium text-[#9A5B13] hover:underline"
                    >
                      Alterar cliente
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7785]" />
                    <input
                      type="text"
                      value={clientFilter}
                      onChange={(e) => setClientFilter(e.target.value)}
                      placeholder="Buscar cliente por nome, Nº cadastro ou CPF/CNPJ..."
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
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
                              setForm((f) => ({ ...f, idClientes: String(c.idClientes) }));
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

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Modelo (<span className="font-mono font-normal">carro</span>) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={255}
                    value={form.carro}
                    onChange={(e) => setForm((f) => ({ ...f, carro: e.target.value }))}
                    placeholder="Ex.: Corolla XEi 2.0"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Placa (<span className="font-mono font-normal">placa</span>) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={form.placa}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, placa: e.target.value.toUpperCase() }))
                    }
                    placeholder="ABC1D23"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono uppercase text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Montadora</label>
                  <input
                    type="text"
                    maxLength={255}
                    value={form.montadora}
                    onChange={(e) => setForm((f) => ({ ...f, montadora: e.target.value }))}
                    placeholder="Toyota, Honda, VW..."
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">
                    Ano fabricação
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={form.anoFabricacao}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        anoFabricacao: e.target.value.replace(/\D/g, '').slice(0, 4),
                      }))
                    }
                    placeholder="2023"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Ano modelo</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={form.anoModelo}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        anoModelo: e.target.value.replace(/\D/g, '').slice(0, 4),
                      }))
                    }
                    placeholder="2024"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Cor</label>
                  <input
                    type="text"
                    maxLength={50}
                    value={form.cor}
                    onChange={(e) => setForm((f) => ({ ...f, cor: e.target.value }))}
                    placeholder="Preto, Branco, Prata..."
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Tipo</label>
                  <select
                    value={form.tipo}
                    onChange={(e) => setForm((f) => ({ ...f, tipo: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    {VEHICLE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Banco de couro</label>
                  <select
                    value={form.bancoCouro}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        bancoCouro: e.target.value === 'Sim' ? 'Sim' : 'Não',
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="Não">Não</option>
                    <option value="Sim">Sim</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-[#111418]">Chassi</label>
                  <input
                    type="text"
                    maxLength={50}
                    value={form.chassi}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, chassi: e.target.value.toUpperCase() }))
                    }
                    placeholder="Opcional"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono uppercase text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">Status</label>
                  <select
                    value={form.status || 'Ativo'}
                    onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="Ativo">Ativo (com proprietário)</option>
                    <option value="Inativo">Inativo (vendido / fora de posse)</option>
                    {form.status &&
                      form.status.trim().toLowerCase() !== 'ativo' &&
                      form.status.trim().toLowerCase() !== 'inativo' && (
                        <option value={form.status}>{form.status}</option>
                      )}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold text-[#111418]">Município</label>
                  <input
                    type="text"
                    maxLength={50}
                    value={form.municipio}
                    onChange={(e) => setForm((f) => ({ ...f, municipio: e.target.value }))}
                    placeholder="Cidade de emplacamento"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#111418]">UF</label>
                  <select
                    value={form.uf}
                    onChange={(e) => setForm((f) => ({ ...f, uf: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                  >
                    <option value="">—</option>
                    {BR_UFS.map((uf) => (
                      <option key={uf} value={uf}>
                        {uf}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editing && (editing.dataCadastro || editing.dataAlteracao) && (
                <p className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] px-3 py-2 font-mono text-[11px] text-[#6E7785] tabular-nums">
                  {editing.dataCadastro ? `Cadastro: ${editing.dataCadastro}` : ''}
                  {editing.dataCadastro && editing.dataAlteracao ? ' · ' : ''}
                  {editing.dataAlteracao ? `Alterado: ${editing.dataAlteracao}` : ''}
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
                {saving ? 'Salvando...' : editing ? 'Salvar alterações' : 'Cadastrar veículo'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
