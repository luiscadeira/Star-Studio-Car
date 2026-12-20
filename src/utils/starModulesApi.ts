import { getAuthHeaders, notifyIfUnauthorized } from './authApi';

export interface DbAgendamentoConflictItem {
  id: number;
  clienteNome: string;
  servicoNome: string;
  veiculo: string;
  placa: string;
  data_hora_inicio: string;
  data_hora_fim: string | null;
  status: string;
}

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly conflicts?: DbAgendamentoConflictItem[];

  constructor(
    message: string,
    status: number,
    conflicts?: DbAgendamentoConflictItem[]
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.conflicts = conflicts;
  }
}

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
  const data = (await res.json()) as T & {
    ok?: boolean;
    error?: string;
    conflicts?: DbAgendamentoConflictItem[];
  };
  if (!res.ok || data.ok === false) {
    throw new ApiRequestError(
      data.error || 'Erro ao comunicar com o servidor.',
      res.status,
      Array.isArray(data.conflicts) ? data.conflicts : undefined
    );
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
    email?: string;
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
    bancoCouro?: string;
    status?: string;
  }>;
  servicos: Array<{
    idServicos: number;
    nome: string;
    descricao: string;
    preco: number;
    preco_pix?: number;
    categoria?: string;
    duracao_min?: number;
    ativo?: boolean;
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
    orcamentos?: number;
    orcamentosPendentes?: number;
    orcamentosAprovados?: number;
  };
  finance: {
    receitasPagas: number;
    despesasPagas: number;
    saldoRealizado: number;
    receitasAbertas: number;
    despesasAbertas: number;
    valorTotalOs: number;
    custoInsumosOs?: number;
    lucroEstimadoOs?: number;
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
  expiringQuotes?: Array<{
    idOrcamento: number;
    numero_orcamento: number;
    public_token: string;
    cliente_nome: string;
    cliente_telefone: string;
    veiculo_modelo: string;
    veiculo_placa: string;
    data_validade: string;
    valor_total: number;
    diasParaVencer: number;
  }>;
  crmFollowUps?: Array<{
    clientes_id: number;
    numero_cadastro: number;
    nomeCliente: string;
    telefone: string;
    idCarros: number | null;
    veiculo: string;
    placa: string;
    ultimaOsNumero: number;
    ultimaOsData: string;
    proximaManutencao: string | null;
    diasSemRetorno: number;
    motivo: string;
  }>;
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
  carroStatus?: string;
  osId?: number | null;
  osNumero?: number | null;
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
  lancamentoId?: number | null;
  tecnicoNome?: string;
  estoqueBaixado?: boolean;
  produtosCount?: number;
  valorTotal: number;
  custoInsumos?: number;
  margemOs?: number;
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

export interface DbStockWarning {
  produtos_id: number;
  descricao: string;
  unidade: string;
  necessario: number;
  disponivel: number;
}

export interface DbProductMovementRow {
  id: number;
  produtos_id: number;
  tipo: 'entrada' | 'saida' | 'ajuste' | 'baixa_os' | 'estorno_os' | string;
  quantidade: number;
  saldo_anterior: number;
  saldo_posterior: number;
  os_id: number | null;
  numero_os: number | null;
  fornecedor: string;
  motivo: string;
  usuario: string;
  data_hora: string;
}

export interface DbCategoryBreakdown {
  categoria: string;
  tipo: string;
  pago: number;
  aberto: number;
  qtd: number;
}

export interface DbAuditLogRow {
  id: number;
  usuario_id: number | null;
  usuario_nome: string;
  modulo: string;
  acao: string;
  entidade: string;
  entidade_id: number | null;
  detalhes: string;
  criado_em: string;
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
  categoria?: string;
  parcela_atual?: number | null;
  parcela_total?: number | null;
  os_id?: number | null;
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
  youtube: string;
  website: string;
  google_business: string;
  responsavel: string;
  maps_url: string;
}

export type DbOrcamentoStatus = 'pendente' | 'aprovado' | 'recusado';

export interface DbOrcamentoServiceItem {
  servicos_id?: number;
  nome: string;
  category?: string;
  quantidade: number;
  precoCartao: number;
  precoPix: number;
  isCustom?: boolean;
}

export interface DbOrcamentoRow {
  idOrcamento: number;
  numero_orcamento: number;
  public_token?: string;
  status: DbOrcamentoStatus;
  clientes_id: number | null;
  clienteNumeroCadastro: number | null;
  cliente_nome: string;
  cliente_telefone: string;
  cliente_documento: string;
  cliente_email: string;
  idCarros: number | null;
  veiculo_modelo: string;
  veiculo_montadora: string;
  veiculo_placa: string;
  veiculo_cor: string;
  veiculo_ano: string;
  veiculo_tipo: string;
  veiculo_banco_couro: string;
  data_emissao: string;
  validade_dias: number;
  data_validade: string | null;
  data_prevista?: string | null;
  hora_prevista?: string | null;
  agendamento_id?: number | null;
  servicos: DbOrcamentoServiceItem[];
  forma_pgto_prevista: string;
  parcelas: number;
  pix_modo: string;
  pix_desconto_percent: number;
  pix_valor_manual: number;
  desconto: number;
  tipo_desconto: string;
  valor_cartao: number;
  valor_pix: number;
  valor_total: number;
  vistoria_tags: string[];
  vistoria_notas: string;
  vistoria_marks: Array<{ zone: string; type: string; note?: string }>;
  observacoes: string;
  os_id: number | null;
  numero_os: number | null;
  os_status: string | null;
  aprovado_em: string | null;
  recusado_em: string | null;
  motivo_recusa: string;
  cliente_aprovou_em?: string | null;
  cliente_ajuste_em?: string | null;
  cliente_comentario?: string;
  criado_em: string | null;
  atualizado_em: string | null;
}

export interface DbOrcamentoMetrics {
  total: number;
  pendentes: number;
  aprovados: number;
  recusados: number;
  vencendoOuVencidos?: number;
  ajustesSolicitados?: number;
  valorPendente: number;
  valorAprovado: number;
  valorTotal: number;
  taxaAprovacao: number;
  proximoNumero: number;
}

export interface DbApproveOrcamentoResult {
  ok: true;
  idOrcamento: number;
  idOs: number;
  numero_os: number;
  idClientes: number;
  clienteNumeroCadastro: number;
  idCarros: number | null;
  agendamento_id?: number | null;
  clientCreated: boolean;
  vehicleCreated: boolean;
  orcamento: DbOrcamentoRow;
}

export interface DbPublicOrcamentoPayload {
  orcamento: {
    numero_orcamento: number;
    public_token: string;
    status: DbOrcamentoStatus;
    cliente_nome: string;
    veiculo_modelo: string;
    veiculo_montadora: string;
    veiculo_placa: string;
    veiculo_cor: string;
    veiculo_ano: string;
    veiculo_tipo: string;
    data_emissao: string;
    validade_dias: number;
    data_validade: string | null;
    data_prevista: string | null;
    hora_prevista: string | null;
    servicos: Array<{
      nome: string;
      category: string;
      quantidade: number;
      precoCartao: number;
      precoPix: number;
    }>;
    forma_pgto_prevista: string;
    parcelas: number;
    desconto: number;
    tipo_desconto: string;
    valor_cartao: number;
    valor_pix: number;
    valor_total: number;
    vistoria_tags: string[];
    vistoria_notas: string;
    vistoria_marks: Array<{ zone: string; type: string; note?: string }>;
    numero_os: number | null;
    agendamento_id: number | null;
    aprovado_em: string | null;
    recusado_em: string | null;
    motivo_recusa: string;
    cliente_aprovou_em: string | null;
    cliente_ajuste_em?: string | null;
    cliente_comentario: string;
  };
  emitente: {
    nome_fantasia: string;
    responsavel: string;
    telefone: string;
    whatsapp: string;
    rua: string;
    numero: string;
    bairro: string;
    cidade: string;
    uf: string;
    cep: string;
    instagram: string;
    maps_url: string;
    url_logo: string;
  };
}

export interface DbServiceRecipeRow {
  idServicos: number;
  nome: string;
  descricao: string;
  preco: number;
  preco_pix: number;
  categoria: string;
  duracao_min: number;
  ativo: boolean;
  manutencao_obrigatoria: boolean;
  intervalos_meses: string;
  tags: string;
  osCount: number;
  insumos: Array<{
    id: number;
    produtos_id: number;
    descricao: string;
    unidade: string;
    quantidade: number;
    precoCompra: number;
    precoVenda: number;
    estoque: number;
    custoLinha: number;
  }>;
  custoInsumos: number;
  margemEstimada: number;
}

export interface DbVehicleHistory {
  vehicle: {
    idCarros: number;
    idClientes: number;
    clienteNumeroCadastro: number | null;
    clienteNome: string;
    carro: string;
    montadora: string;
    placa: string;
    cor: string;
    anoModelo: string;
    tipo: string;
    bancoCouro: string;
  };
  alerts: Array<{
    level: 'warning' | 'info' | 'danger';
    title: string;
    detail: string;
  }>;
  orders: Array<{
    idOs: number;
    numero_os: number;
    dataInicial: string | null;
    status: string;
    faturado: boolean;
    valorTotal: number;
    defeito: string;
    observacoes: string;
    proximaDataManutencao: string | null;
    servicosResumo: string[];
  }>;
  totalOsCount: number;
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

export async function fetchAppSettings(): Promise<{
  settings: Record<string, unknown> | null;
  updatedAt: string | null;
}> {
  const data = await apiJson<{
    ok: true;
    settings: Record<string, unknown> | null;
    updatedAt: string | null;
  }>('/api/db/app-settings');
  return { settings: data.settings, updatedAt: data.updatedAt };
}

export async function saveAppSettings(payload: Record<string, unknown>): Promise<{
  settings: Record<string, unknown>;
  updatedAt: string;
}> {
  const data = await apiJson<{
    ok: true;
    settings: Record<string, unknown>;
    updatedAt: string;
  }>('/api/db/app-settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return { settings: data.settings, updatedAt: data.updatedAt };
}

export interface WorkspaceStatePayload {
  services: unknown[] | null;
  expenses: unknown[] | null;
  appointments: unknown[] | null;
  updatedAt: string | null;
}

export async function fetchWorkspaceState(): Promise<WorkspaceStatePayload> {
  const data = await apiJson<{ ok: true } & WorkspaceStatePayload>('/api/db/workspace');
  return {
    services: data.services,
    expenses: data.expenses,
    appointments: data.appointments,
    updatedAt: data.updatedAt,
  };
}

export async function saveWorkspaceState(payload: {
  services?: unknown[];
  expenses?: unknown[];
  appointments?: unknown[];
}): Promise<{ saved: string[]; updatedAt: string }> {
  const data = await apiJson<{ ok: true; saved: string[]; updatedAt: string }>(
    '/api/db/workspace',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
  return { saved: data.saved, updatedAt: data.updatedAt };
}

export async function migrateWorkspaceState(payload: {
  services?: unknown[];
  expenses?: unknown[];
  appointments?: unknown[];
}): Promise<{
  merged: { services: number; expenses: number; appointments: number };
  state: WorkspaceStatePayload;
}> {
  const data = await apiJson<{
    ok: true;
    merged: { services: number; expenses: number; appointments: number };
    state: WorkspaceStatePayload;
  }>('/api/db/workspace/migrate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return { merged: data.merged, state: data.state };
}

// Veículos
export async function fetchVehicles(params: {
  search?: string;
  tipo?: string;
  bancoCouro?: string;
  status?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
}) {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.tipo) qs.set('tipo', params.tipo);
  if (params.bancoCouro) qs.set('bancoCouro', params.bancoCouro);
  if (params.status) qs.set('status', params.status);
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
      ativos?: number;
      inativos?: number;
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

export async function adjustProductStock(idProdutos: number, delta: number, motivo?: string) {
  return apiJson<{ ok: true; estoque: number }>(`/api/db/products/${idProdutos}/stock`, {
    method: 'PATCH',
    body: JSON.stringify({ delta, motivo }),
  });
}

export async function fetchProductMovements(idProdutos: number) {
  return apiJson<{
    ok: true;
    product: {
      idProdutos: number;
      descricao: string;
      unidade: string;
      estoque: number;
      estoqueMinimo: number;
      precoCompra: number;
    };
    movements: DbProductMovementRow[];
  }>(`/api/db/products/${idProdutos}/movements`);
}

export async function registerProductMovement(
  idProdutos: number,
  payload: {
    tipo: 'entrada' | 'saida' | 'ajuste';
    quantidade: number;
    precoCompra?: number;
    fornecedor?: string;
    motivo?: string;
    gerarDespesa?: boolean;
    forma_pgto?: string;
    data_vencimento?: string;
    baixado?: boolean;
  }
) {
  return apiJson<{ ok: true; estoque: number; lancamentoId: number | null }>(
    `/api/db/products/${idProdutos}/movements`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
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

export async function convertAgendamentoToOs(id: number) {
  return apiJson<{
    ok: true;
    idOs: number;
    numero_os: number;
    stockWarnings?: DbStockWarning[];
  }>(`/api/db/agendamentos/${id}/convert-os`, {
    method: 'POST',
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
  return apiJson<{
    ok: true;
    idOs: number;
    numero_os: number;
    stockWarnings?: DbStockWarning[];
  }>('/api/db/os', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateOs(idOs: number, payload: Record<string, unknown>) {
  return apiJson<{
    ok: true;
    idOs: number;
    stockWarnings?: DbStockWarning[];
  }>(`/api/db/os/${idOs}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updateOsStatus(
  idOs: number,
  status: string,
  options?:
    | boolean
    | {
        faturado?: boolean;
        gerarLancamento?: boolean;
        forma_pgto?: string;
        data_pagamento?: string;
      }
) {
  const payload =
    typeof options === 'boolean'
      ? { status, faturado: options }
      : { status, ...(options ?? {}) };
  return apiJson<{
    ok: true;
    status: string;
    faturado: boolean;
    stockRestoredCount?: number;
    lancamentoId?: number | null;
  }>(`/api/db/os/${idOs}/status`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function addOsAnotacao(idOs: number, anotacao: string) {
  return apiJson<{
    ok: true;
    anotacao: { idAnotacoes: number; anotacao: string; dataHora: string | null };
  }>(`/api/db/os/${idOs}/anotacoes`, {
    method: 'POST',
    body: JSON.stringify({ anotacao }),
  });
}

// Lançamentos
export async function fetchLancamentos(params: {
  search?: string;
  tipo?: string;
  baixado?: string;
  forma?: string;
  categoria?: string;
  year?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
}) {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.tipo) qs.set('tipo', params.tipo);
  if (params.baixado) qs.set('baixado', params.baixado);
  if (params.forma) qs.set('forma', params.forma);
  if (params.categoria) qs.set('categoria', params.categoria);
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
    categoryBreakdown?: DbCategoryBreakdown[];
    years: string[];
    formas: string[];
    categorias?: string[];
  }>(`/api/db/lancamentos?${qs.toString()}`);
}

export async function createLancamento(payload: Record<string, unknown>) {
  return apiJson<{
    ok: true;
    idLancamentos: number;
    createdIds?: number[];
    createdCount?: number;
  }>('/api/db/lancamentos', {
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

export async function batchBaixarLancamentos(payload: {
  ids: number[];
  data_pagamento?: string;
  forma_pgto?: string;
}) {
  return apiJson<{ ok: true; updatedCount: number; data_pagamento: string }>(
    '/api/db/lancamentos/batch-baixar',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteLancamento(idLancamentos: number) {
  return apiJson<{ ok: true }>(`/api/db/lancamentos/${idLancamentos}`, { method: 'DELETE' });
}

export async function fetchAuditLogs(params?: {
  modulo?: string;
  search?: string;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params?.modulo) qs.set('modulo', params.modulo);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.limit) qs.set('limit', String(params.limit));
  return apiJson<{ ok: true; logs: DbAuditLogRow[] }>(`/api/db/audit-logs?${qs.toString()}`);
}

// Orçamentos
export async function fetchOrcamentos(params: {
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
    orcamentos: DbOrcamentoRow[];
    metrics: DbOrcamentoMetrics;
  }>(`/api/db/orcamentos?${qs.toString()}`);
}

export async function fetchOrcamento(idOrcamento: number) {
  return apiJson<{ ok: true; orcamento: DbOrcamentoRow }>(`/api/db/orcamentos/${idOrcamento}`);
}

export async function createOrcamento(payload: Record<string, unknown>) {
  return apiJson<{
    ok: true;
    idOrcamento: number;
    numero_orcamento: number;
    orcamento: DbOrcamentoRow;
  }>('/api/db/orcamentos', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateOrcamento(idOrcamento: number, payload: Record<string, unknown>) {
  return apiJson<{ ok: true; orcamento: DbOrcamentoRow }>(`/api/db/orcamentos/${idOrcamento}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function updateOrcamentoStatus(
  idOrcamento: number,
  status: 'pendente' | 'recusado' | 'resolver_ajuste',
  motivo_recusa?: string
) {
  return apiJson<{ ok: true; orcamento: DbOrcamentoRow }>(
    `/api/db/orcamentos/${idOrcamento}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status, motivo_recusa }),
    }
  );
}

export async function aprovarOrcamento(
  idOrcamento: number,
  options: string | { osStatus?: string; data_prevista?: string; hora_prevista?: string } = 'Aberto'
) {
  const payload = typeof options === 'string' ? { osStatus: options } : options;
  return apiJson<DbApproveOrcamentoResult>(`/api/db/orcamentos/${idOrcamento}/aprovar`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteOrcamento(idOrcamento: number) {
  return apiJson<{ ok: true }>(`/api/db/orcamentos/${idOrcamento}`, { method: 'DELETE' });
}

// Histórico rápido do veículo
export async function fetchVehicleHistory(params: { idCarros?: number; placa?: string }) {
  const qs = new URLSearchParams();
  if (params.idCarros && params.idCarros > 0) qs.set('idCarros', String(params.idCarros));
  if (params.placa?.trim()) qs.set('placa', params.placa.trim());
  const data = await apiJson<{ ok: true; history: DbVehicleHistory | null }>(
    `/api/db/vehicles/history?${qs.toString()}`
  );
  return data.history;
}

// Serviços SQL + Receitas de Insumos
export async function fetchServiceRecipes() {
  const data = await apiJson<{ ok: true; services: DbServiceRecipeRow[] }>(
    '/api/db/services/recipes'
  );
  return data.services;
}

export async function createSqlService(payload: {
  nome: string;
  descricao?: string;
  preco: number;
  preco_pix?: number;
  categoria?: string;
  duracao_min?: number;
  ativo?: boolean;
  manutencao_obrigatoria?: boolean;
  intervalos_meses?: string;
  tags?: string;
  insumos?: Array<{ produtos_id: number; quantidade: number }>;
}) {
  return apiJson<{ ok: true; idServicos: number }>('/api/db/services', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateSqlServiceRecipe(
  idServicos: number,
  payload: {
    nome?: string;
    descricao?: string;
    preco?: number;
    preco_pix?: number;
    categoria?: string;
    duracao_min?: number;
    ativo?: boolean;
    manutencao_obrigatoria?: boolean;
    intervalos_meses?: string;
    tags?: string;
    insumos?: Array<{ produtos_id: number; quantidade: number }>;
  }
) {
  return apiJson<{ ok: true }>(`/api/db/services/${idServicos}/recipe`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function syncQuickCatalogToSql(
  services: Array<{
    id: string;
    dbServiceId?: number;
    name: string;
    category: string;
    priceCard: number;
    pricePix: number;
    durationMin: number;
    active: boolean;
  }>
) {
  return apiJson<{
    ok: true;
    created: number;
    updated: number;
    synced: Array<{ localId: string; idServicos: number }>;
  }>('/api/db/services/sync-catalog', {
    method: 'POST',
    body: JSON.stringify({ services }),
  });
}

// Link Público de Orçamento (sem autenticação)
export async function fetchPublicOrcamento(token: string): Promise<DbPublicOrcamentoPayload> {
  const res = await fetch(`/api/public/orcamento/${encodeURIComponent(token)}`, {
    cache: 'no-store',
  });
  const data = (await res.json()) as { ok?: boolean; error?: string } & DbPublicOrcamentoPayload;
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Orçamento não encontrado.');
  }
  return { orcamento: data.orcamento, emitente: data.emitente };
}

export async function respondPublicOrcamento(
  token: string,
  payload: {
    acao: 'aprovar' | 'ajuste' | 'recusar';
    data_prevista?: string;
    hora_prevista?: string;
    comentario?: string;
  }
) {
  const res = await fetch(`/api/public/orcamento/${encodeURIComponent(token)}/responder`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'StarStudioApp',
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    acao: 'aprovar' | 'ajuste' | 'recusar';
    numero_os?: number;
    agendamentoCriado?: boolean;
  } & DbPublicOrcamentoPayload;
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'Não foi possível enviar sua resposta.');
  }
  return data;
}

// Relatório Mensal das Receitas Brutas (MEI)
export interface DbMeiReportItem {
  idLancamentos: number;
  descricao: string;
  categoria: 'servicos' | 'mercadorias' | 'industria' | 'outros';
  valorBruto: number;
  valorLiquido: number;
  dataReferencia: string;
  dataVencimento: string | null;
  dataPagamento: string | null;
  formaPgto: string;
  clienteNome: string;
  clienteNumeroCadastro: number | null;
  observacoes: string;
}

export interface DbMeiReport {
  startDate: string;
  endDate: string;
  dateField: 'pagamento' | 'vencimento';
  emitente: DbEmitente;
  summary: {
    mercadoriasTotal: number;
    industriaTotal: number;
    servicosOsTotal: number;
    outrosTotal: number;
    totalComOutrosEmServicos: number;
    totalEstritoMapos: number;
    countOs: number;
    countVendas: number;
    countIndustria: number;
    countOutros: number;
    totalLancamentos: number;
  };
  annual: {
    year: string;
    total: number;
    limit: number;
    remaining: number;
    percentUsed: number;
    months: Array<{ ym: string; qtd: number; total: number }>;
  };
  years: string[];
  items: DbMeiReportItem[];
}

export async function fetchMeiReport(params?: {
  startDate?: string;
  endDate?: string;
  dateField?: 'pagamento' | 'vencimento';
}): Promise<DbMeiReport> {
  const qs = new URLSearchParams();
  if (params?.startDate) qs.set('startDate', params.startDate);
  if (params?.endDate) qs.set('endDate', params.endDate);
  if (params?.dateField) qs.set('dateField', params.dateField);
  const query = qs.toString();
  const data = await apiJson<{ ok: true; report: DbMeiReport }>(
    `/api/db/relatorios/mei${query ? `?${query}` : ''}`
  );
  return data.report;
}

// Demais Relatórios da Central (MapOS completo)
export interface DbClientesReport {
  emitente: DbEmitente;
  filters: { startDate: string | null; endDate: string | null; search: string; tipoCliente: string };
  summary: {
    totalRegistros: number;
    totalClientes: number;
    totalFornecedores: number;
    totalOs: number;
    totalFaturado: number;
  };
  items: Array<{
    idClientes: number;
    numero_cadastro: number;
    nomeCliente: string;
    documento: string;
    telefone: string;
    email: string;
    dataCadastro: string | null;
    cidadeUf: string;
    tipoCadastro: string;
    isFornecedor: boolean;
    veiculoResumo: string;
    osCount: number;
    totalGasto: number;
  }>;
}

export interface DbProdutosReport {
  emitente: DbEmitente;
  summary: {
    totalProdutos: number;
    estoqueBaixoCount: number;
    totalUnidades: number;
    valorTotalVenda: number;
    valorTotalCusto: number;
  };
  items: Array<{
    idProdutos: number;
    codDeBarra: string;
    descricao: string;
    unidade: string;
    precoCompra: number;
    precoVenda: number;
    estoque: number;
    estoqueMinimo: number;
    estoqueBaixo: boolean;
    valorEstoqueVenda: number;
    valorEstoqueCusto: number;
  }>;
}

export interface DbServicosReport {
  emitente: DbEmitente;
  summary: {
    totalServicos: number;
    totalExecucoes: number;
    faturamentoTotal: number;
    precoMedio: number;
  };
  items: Array<{
    idServicos: number;
    nome: string;
    descricao: string;
    preco: number;
    custoInsumos: number;
    margemUnitaria: number;
    manutencaoObrigatoria: boolean;
    intervalosMeses: string;
    qtdRealizada: number;
    faturamentoOs: number;
  }>;
}

export interface DbOsReport {
  emitente: DbEmitente;
  summary: {
    totalOs: number;
    osFaturadas: number;
    osCanceladas: number;
    valorTotal: number;
    valorFaturado: number;
  };
  items: Array<{
    idOs: number;
    numero_os: number;
    dataInicial: string | null;
    dataFinal: string | null;
    status: string;
    faturado: boolean;
    valorTotal: number;
    desconto: number;
    numero_cadastro: number;
    nomeCliente: string;
    documento: string;
    telefone: string;
    veiculo: string;
    placa: string;
    servicosResumo: string;
  }>;
}

export interface DbOrcamentosReport {
  emitente: DbEmitente;
  summary: {
    totalOrcamentos: number;
    pendentes: number;
    aprovados: number;
    recusados: number;
    valorTotalPix: number;
    valorAprovado: number;
  };
  items: Array<{
    idOrcamento: number;
    numero_orcamento: number;
    status: string;
    cliente_nome: string;
    cliente_telefone: string;
    veiculo_modelo: string;
    veiculo_placa: string;
    data_emissao: string | null;
    data_validade: string | null;
    forma_pgto_prevista: string;
    valor_cartao: number;
    valor_pix: number;
    valor_total: number;
    numero_os: number | null;
    solicitouAjuste: boolean;
  }>;
}

export interface DbFinanceiroReport {
  emitente: DbEmitente;
  summary: {
    totalRegistros: number;
    receitasPagas: number;
    receitasPendentes: number;
    despesasPagas: number;
    despesasPendentes: number;
    saldoRealizado: number;
  };
  items: Array<{
    idLancamentos: number;
    descricao: string;
    clienteNome: string;
    numero_cadastro: number | null;
    tipo: 'receita' | 'despesa';
    baixado: boolean;
    forma_pgto: string;
    data_vencimento: string | null;
    data_pagamento: string | null;
    dataReferencia: string | null;
    valorBruto: number;
    valorLiquido: number;
  }>;
}

export interface DbSkuReport {
  emitente: DbEmitente;
  summary: {
    totalMovimentos: number;
    totalSkusDistintos: number;
    quantidadeTotal: number;
    valorTotal: number;
  };
  consolidated: Array<{
    produtos_id: number;
    codDeBarra: string;
    descricao: string;
    unidade: string;
    quantidadeTotal: number;
    valorTotal: number;
    osCount: number;
  }>;
  items: Array<{
    idProdutos_os: number;
    os_id: number;
    numero_os: number;
    produtos_id: number;
    codDeBarra: string;
    descricao: string;
    unidade: string;
    quantidade: number;
    preco: number;
    subTotal: number;
    dataInicial: string | null;
    status: string;
    numero_cadastro: number;
    nomeCliente: string;
  }>;
}

function buildReportQuery(params?: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === '' || v === false) continue;
      qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export async function fetchClientesReport(params?: {
  startDate?: string;
  endDate?: string;
  search?: string;
  tipoCliente?: string;
}): Promise<DbClientesReport> {
  const data = await apiJson<{ ok: true; report: DbClientesReport }>(
    `/api/db/relatorios/clientes${buildReportQuery(params)}`
  );
  return data.report;
}

export async function fetchProdutosReport(params?: {
  search?: string;
  precoMin?: string;
  precoMax?: string;
  estoqueMin?: string;
  estoqueMax?: string;
  onlyMinStock?: boolean;
}): Promise<DbProdutosReport> {
  const data = await apiJson<{ ok: true; report: DbProdutosReport }>(
    `/api/db/relatorios/produtos${buildReportQuery(params)}`
  );
  return data.report;
}

export async function fetchServicosReport(params?: {
  servico?: string;
  cliente?: string;
  precoMin?: string;
  precoMax?: string;
}): Promise<DbServicosReport> {
  const data = await apiJson<{ ok: true; report: DbServicosReport }>(
    `/api/db/relatorios/servicos${buildReportQuery(params)}`
  );
  return data.report;
}

export async function fetchOsReport(params?: {
  startDate?: string;
  endDate?: string;
  cliente?: string;
  status?: string;
  faturado?: string;
}): Promise<DbOsReport> {
  const data = await apiJson<{ ok: true; report: DbOsReport }>(
    `/api/db/relatorios/os${buildReportQuery(params)}`
  );
  return data.report;
}

export async function fetchOrcamentosReport(params?: {
  startDate?: string;
  endDate?: string;
  cliente?: string;
  status?: string;
}): Promise<DbOrcamentosReport> {
  const data = await apiJson<{ ok: true; report: DbOrcamentosReport }>(
    `/api/db/relatorios/orcamentos${buildReportQuery(params)}`
  );
  return data.report;
}

export async function fetchFinanceiroReport(params?: {
  startDate?: string;
  endDate?: string;
  tipo?: string;
  situacao?: string;
  formaPgto?: string;
  dateField?: 'pagamento' | 'vencimento';
}): Promise<DbFinanceiroReport> {
  const data = await apiJson<{ ok: true; report: DbFinanceiroReport }>(
    `/api/db/relatorios/financeiro${buildReportQuery(params)}`
  );
  return data.report;
}

export async function fetchSkuReport(params?: {
  startDate?: string;
  endDate?: string;
  cliente?: string;
  produto?: string;
}): Promise<DbSkuReport> {
  const data = await apiJson<{ ok: true; report: DbSkuReport }>(
    `/api/db/relatorios/sku${buildReportQuery(params)}`
  );
  return data.report;
}

export interface DbCalendarEvent {
  id: string;
  kind: 'os' | 'agendamento' | 'retorno';
  sourceId: number;
  numeroOs: number | null;
  title: string;
  start: string;
  end: string;
  timeStart: string;
  timeEnd: string;
  status: string;
  clienteNome: string;
  clienteTelefone: string;
  veiculo: string;
  placa: string;
  servico: string;
  observacoes: string;
  valorTotal: number;
  faturado: boolean;
  origemData?: string;
}

export async function fetchCalendarEvents(params: {
  start: string;
  end: string;
  status?: string;
  tipo?: 'todos' | 'os' | 'agendamento' | 'retorno';
}): Promise<{ events: DbCalendarEvent[]; osStatuses: string[]; start: string; end: string }> {
  const qs = new URLSearchParams();
  qs.set('start', params.start);
  qs.set('end', params.end);
  if (params.status && params.status !== 'todos') qs.set('status', params.status);
  if (params.tipo && params.tipo !== 'todos') qs.set('tipo', params.tipo);
  return apiJson<{
    ok: true;
    events: DbCalendarEvent[];
    osStatuses: string[];
    start: string;
    end: string;
  }>(`/api/db/calendario?${qs.toString()}`);
}

export async function rescheduleCalendarEvent(payload: {
  kind: 'os' | 'agendamento';
  id: number;
  newDate: string;
}): Promise<{ ok: true; kind: 'os' | 'agendamento'; id: number; start: string; end: string }> {
  return apiJson<{ ok: true; kind: 'os' | 'agendamento'; id: number; start: string; end: string }>(
    '/api/db/calendario/reagendar',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export interface DbGlobalSearchResult {
  clientes: Array<{
    idClientes: number;
    numero_cadastro: number;
    nomeCliente: string;
    telefone: string;
    documento: string;
  }>;
  veiculos: Array<{
    idCarros: number;
    idClientes: number;
    clienteNome: string;
    carro: string;
    montadora: string;
    placa: string;
    cor: string;
  }>;
  os: Array<{
    idOs: number;
    numero_os: number;
    status: string;
    dataInicial: string;
    valorTotal: number;
    faturado: boolean;
    clienteNome: string;
    veiculo: string;
    placa: string;
  }>;
}

export async function fetchGlobalSearch(q: string): Promise<DbGlobalSearchResult> {
  const qs = new URLSearchParams({ q: q.trim() });
  return apiJson<{ ok: true } & DbGlobalSearchResult>(`/api/db/busca?${qs.toString()}`);
}
