import { getAuthHeaders, notifyIfUnauthorized } from './authApi';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const extra: Record<string, string> = {};
  if (init?.body) extra['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    ...init,
    cache: 'no-store',
    headers: {
      ...getAuthHeaders(extra),
      ...(init?.headers ?? {}),
    },
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Erro ao comunicar com o servidor.');
  }
  return data;
}

/* ========================= SHARED MODULE TYPES ========================= */
export interface DbLookupOptions {
  clientes: Array<{
    idClientes: number;
    numero_cadastro: number;
    nomeCliente: string;
    telefone: string;
    documento: string;
  }>;
  carros: Array<{
    idCarros: number;
    idClientes: number;
    carro: string;
    placa: string;
    montadora: string;
    cor: string;
    anoModelo: string;
    tipo: string;
  }>;
  servicos: Array<{
    idServicos: number;
    nome: string;
    descricao: string;
    preco: number;
    manutencao_obrigatoria: boolean;
    intervalos_meses: string;
  }>;
  produtos: Array<{
    idProdutos: number;
    descricao: string;
    unidade: string;
    precoVenda: number;
    estoque: number;
  }>;
}

export interface DbDashboardData {
  counts: {
    clientes: number;
    proximoNumeroCadastro: number;
    veiculos: number;
    produtos: number;
    produtosEstoqueBaixo: number;
    servicos: number;
    agendamentos: number;
    agendamentosAtivos: number;
    osTotal: number;
    proximoNumeroOs: number;
    osFaturadas: number;
    osAbertas: number;
    osCanceladas: number;
    lancamentos: number;
    lancamentosAbertos: number;
  };
  finance: {
    receitasPagas: number;
    despesasPagas: number;
    saldoRealizado: number;
    receitasAbertas: number;
    despesasAbertas: number;
    valorTotalOs: number;
  };
  paymentBreakdown: Array<{ forma: string; qtd: number; total: number }>;
  monthlySeries: Array<{ ym: string; receitas: number; despesas: number; qtd: number }>;
  recentOs: Array<{
    idOs: number;
    numero_os: number;
    dataInicial: string | null;
    status: string;
    faturado: boolean;
    valorTotal: number;
    clientes_id: number;
    numero_cadastro: number;
    nomeCliente: string;
    veiculo: string;
    placa: string;
  }>;
  recentAgendamentos: Array<{
    id: number;
    cliente_id: number;
    numero_cadastro: number | null;
    nomeCliente: string;
    servicoNome: string;
    veiculo: string;
    placa: string;
    data_hora_inicio: string | null;
    data_hora_fim: string | null;
    status: string;
    observacoes: string;
  }>;
  topServices: Array<{ nome: string; qtd: number; total: number }>;
  lowStockProducts: Array<{
    idProdutos: number;
    descricao: string;
    unidade: string;
    estoque: number;
    estoqueMinimo: number;
    precoVenda: number;
  }>;
  maintenances: Array<{
    idOs: number;
    numero_os: number;
    proximaData: string;
    clientes_id: number;
    numero_cadastro: number;
    nomeCliente: string;
    veiculo: string;
    placa: string;
  }>;
  emitente: {
    nome: string;
    nomeFantasia: string;
    cnpj: string;
    cidade: string;
    uf: string;
  } | null;
}

export interface DbVehicleRow {
  idCarros: number;
  idClientes: number;
  clienteNumeroCadastro: number | null;
  nome_cliente: string;
  clienteTelefone: string;
  carro: string;
  placa: string;
  montadora: string;
  anoFabricacao: string;
  anoModelo: string;
  cor: string;
  tipo: string;
  chassi: string;
  municipio: string;
  uf: string;
  status: string;
  bancoCouro: string;
  dataCadastro: string | null;
  dataAlteracao: string | null;
  osCount: number;
  lastOsDate: string | null;
}

export interface DbProductRow {
  idProdutos: number;
  codDeBarra: string;
  descricao: string;
  unidade: string;
  precoCompra: number;
  precoVenda: number;
  margem: number;
  estoque: number;
  estoqueMinimo: number;
  baixoEstoque: boolean;
  saida: boolean;
  entrada: boolean;
  osUsoCount: number;
}

export interface DbAgendamentoRow {
  id: number;
  cliente_id: number;
  clienteNumeroCadastro: number | null;
  clienteNome: string;
  clienteTelefone: string;
  servico_id: number;
  servicoNome: string;
  servicoPreco: number;
  carro_id: number | null;
  veiculo: string;
  placa: string;
  cor: string;
  data_hora_inicio: string | null;
  data_hora_fim: string | null;
  status: string;
  observacoes: string;
  criado_em: string | null;
  atualizado_em: string | null;
}

export interface DbOsListRow {
  idOs: number;
  numero_os: number;
  dataInicial: string | null;
  dataFinal: string | null;
  garantia: string;
  status: string;
  faturado: boolean;
  valorTotal: number;
  desconto: number;
  valorDesconto: number;
  clientes_id: number;
  clienteNumeroCadastro: number;
  clienteNome: string;
  idCarros: number;
  veiculo: string;
  placa: string;
  cor: string;
  vehicleFallbackUsed: boolean;
  servicosResumo: string[];
  proximaDataManutencao: string | null;
}

export interface DbLancamentoRow {
  idLancamentos: number;
  descricao: string;
  valor: number;
  desconto: number;
  valor_desconto: number;
  tipo_desconto: string;
  valorLiquido: number;
  data_vencimento: string | null;
  data_pagamento: string | null;
  baixado: boolean;
  cliente_fornecedor: string;
  clientes_id: number | null;
  clienteNumeroCadastro: number | null;
  forma_pgto: string;
  tipo: string;
  observacoes: string;
}

export interface DbEmitente {
  id: number;
  nome: string;
  nome_fantasia: string;
  cnpj: string;
  ie: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  telefone: string;
  whatsapp: string;
  email: string;
  url_logo: string;
  instagram: string;
  facebook: string;
  website: string;
  google_business: string;
  responsavel: string;
  maps_url: string;
}

/* ========================= API CALLS ========================= */
export async function fetchDashboard(): Promise<DbDashboardData> {
  const data = await apiJson<{ ok: true; dashboard: DbDashboardData }>('/api/db/dashboard');
  return data.dashboard;
}

export async function fetchLookups(): Promise<DbLookupOptions> {
  const data = await apiJson<{ ok: true } & DbLookupOptions>('/api/db/lookups');
  return {
    clientes: data.clientes,
    carros: data.carros,
    servicos: data.servicos,
    produtos: data.produtos,
  };
}

// Emitente
export async function fetchEmitente(): Promise<DbEmitente> {
  const data = await apiJson<{ ok: true; emitente: DbEmitente }>('/api/db/emitente');
  return data.emitente;
}

export async function updateEmitente(payload: Omit<DbEmitente, 'id'>): Promise<DbEmitente> {
  const data = await apiJson<{ ok: true; emitente: DbEmitente }>('/api/db/emitente', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return data.emitente;
}

// Veículos
export async function fetchVehicles(params: {
  search?: string;
  tipo?: string;
  bancoCouro?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
}) {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.tipo) qs.set('tipo', params.tipo);
  if (params.bancoCouro) qs.set('bancoCouro', params.bancoCouro);
  if (params.sort) qs.set('sort', params.sort);
  if (params.dir) qs.set('dir', params.dir);
  return apiJson<{
    ok: true;
    vehicles: DbVehicleRow[];
    metrics: {
      total: number;
      carros: number;
      motos: number;
      outros: number;
      comCouro: number;
      comOs: number;
    };
  }>(`/api/db/vehicles?${qs.toString()}`);
}

export async function createVehicle(payload: Record<string, unknown>) {
  return apiJson<{ ok: true; idCarros: number }>('/api/db/vehicles', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateVehicle(idCarros: number, payload: Record<string, unknown>) {
  return apiJson<{ ok: true }>(`/api/db/vehicles/${idCarros}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function deleteVehicle(idCarros: number) {
  return apiJson<{ ok: true }>(`/api/db/vehicles/${idCarros}`, { method: 'DELETE' });
}

// Produtos
export async function fetchProducts(params: {
  search?: string;
  stock?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
}) {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.stock) qs.set('stock', params.stock);
  if (params.sort) qs.set('sort', params.sort);
  if (params.dir) qs.set('dir', params.dir);
  return apiJson<{
    ok: true;
    products: DbProductRow[];
    metrics: {
      total: number;
      baixoEstoque: number;
      totalUnidades: number;
      valorEstoqueCusto: number;
      valorEstoqueVenda: number;
    };
  }>(`/api/db/products?${qs.toString()}`);
}

export async function createProduct(payload: Record<string, unknown>) {
  return apiJson<{ ok: true; idProdutos: number }>('/api/db/products', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateProduct(idProdutos: number, payload: Record<string, unknown>) {
  return apiJson<{ ok: true }>(`/api/db/products/${idProdutos}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function adjustProductStock(idProdutos: number, delta: number) {
  return apiJson<{ ok: true; estoque: number }>(`/api/db/products/${idProdutos}/stock`, {
    method: 'PATCH',
    body: JSON.stringify({ delta }),
  });
}

export async function deleteProduct(idProdutos: number) {
  return apiJson<{ ok: true }>(`/api/db/products/${idProdutos}`, { method: 'DELETE' });
}

// Agendamentos
export async function fetchAgendamentos(params: {
  search?: string;
  status?: string;
  dir?: 'asc' | 'desc';
}) {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.status) qs.set('status', params.status);
  if (params.dir) qs.set('dir', params.dir);
  return apiJson<{
    ok: true;
    agendamentos: DbAgendamentoRow[];
    metrics: {
      total: number;
      pendente: number;
      confirmado: number;
      concluido: number;
      cancelado: number;
    };
  }>(`/api/db/agendamentos?${qs.toString()}`);
}

export async function createAgendamento(payload: Record<string, unknown>) {
  return apiJson<{ ok: true; id: number }>('/api/db/agendamentos', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAgendamento(id: number, payload: Record<string, unknown>) {
  return apiJson<{ ok: true }>(`/api/db/agendamentos/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updateAgendamentoStatus(id: number, status: string) {
  return apiJson<{ ok: true; status: string }>(`/api/db/agendamentos/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function deleteAgendamento(id: number) {
  return apiJson<{ ok: true }>(`/api/db/agendamentos/${id}`, { method: 'DELETE' });
}

// Ordens de Serviço
export async function fetchOsList(params: {
  search?: string;
  status?: string;
  faturado?: string;
  year?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
}) {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.status) qs.set('status', params.status);
  if (params.faturado) qs.set('faturado', params.faturado);
  if (params.year) qs.set('year', params.year);
  if (params.sort) qs.set('sort', params.sort);
  if (params.dir) qs.set('dir', params.dir);
  return apiJson<{
    ok: true;
    orders: DbOsListRow[];
    metrics: {
      total: number;
      faturadas: number;
      abertas: number;
      canceladas: number;
      valorTotal: number;
      valorFiltrado: number;
      nextNumeroOs: number;
    };
    years: string[];
    statuses: string[];
  }>(`/api/db/os?${qs.toString()}`);
}

export async function createOs(payload: Record<string, unknown>) {
  return apiJson<{ ok: true; idOs: number; numero_os: number }>('/api/db/os', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateOsStatus(idOs: number, status: string, faturado?: boolean) {
  return apiJson<{ ok: true; status: string; faturado: boolean }>(`/api/db/os/${idOs}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status, faturado }),
  });
}

// Lançamentos
export async function fetchLancamentos(params: {
  search?: string;
  tipo?: string;
  baixado?: string;
  forma?: string;
  year?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
}) {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.tipo) qs.set('tipo', params.tipo);
  if (params.baixado) qs.set('baixado', params.baixado);
  if (params.forma) qs.set('forma', params.forma);
  if (params.year) qs.set('year', params.year);
  if (params.sort) qs.set('sort', params.sort);
  if (params.dir) qs.set('dir', params.dir);
  return apiJson<{
    ok: true;
    lancamentos: DbLancamentoRow[];
    metrics: {
      total: number;
      filteredCount: number;
      receitasPagas: number;
      despesasPagas: number;
      saldoRealizado: number;
      receitasAbertas: number;
      despesasAbertas: number;
      totalAbertos: number;
    };
    years: string[];
    formas: string[];
  }>(`/api/db/lancamentos?${qs.toString()}`);
}

export async function createLancamento(payload: Record<string, unknown>) {
  return apiJson<{ ok: true; idLancamentos: number }>('/api/db/lancamentos', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateLancamento(idLancamentos: number, payload: Record<string, unknown>) {
  return apiJson<{ ok: true }>(`/api/db/lancamentos/${idLancamentos}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function toggleLancamentoBaixado(idLancamentos: number) {
  return apiJson<{ ok: true; baixado: boolean; data_pagamento: string | null }>(
    `/api/db/lancamentos/${idLancamentos}/toggle`,
    { method: 'PATCH' }
  );
}

export async function deleteLancamento(idLancamentos: number) {
  return apiJson<{ ok: true }>(`/api/db/lancamentos/${idLancamentos}`, { method: 'DELETE' });
}
