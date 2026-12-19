import { getAuthHeaders } from './authApi';

export interface ClientPortalSettings {
  allowCustomerQuoteApproval: boolean;
  allowSelfRegistration: boolean;
  allowScheduleRequests: boolean;
}

export interface ClientPortalUser {
  idUsuarioCliente: number;
  clientes_id: number;
  numero_cadastro: number;
  nomeCliente: string;
  documento: string;
  telefone: string;
  celular: string;
  email: string;
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  dataCadastro: string | null;
  status: 'ativo' | 'bloqueado';
  ultimoAcesso: string | null;
  termosAceitosEm: string | null;
}

export interface ClientPortalPublicInfo {
  studioName: string;
  whatsapp: string;
  cidade: string;
  portalSettings: ClientPortalSettings;
}

export interface ClientVehicleRecord {
  idCarros: number;
  idClientes: number;
  montadora: string;
  carro: string;
  anoFabricacao: string;
  anoModelo: string;
  cor: string;
  placa: string;
  tipo: string;
  bancoCouro: string;
  status: 'ativo' | 'inativo';
  osCount: number;
  agCount: number;
  dataCadastro: string | null;
}

export interface ClientOsPhotoRecord {
  id: number;
  idOs: number;
  tipo: 'antes' | 'depois';
  legenda: string;
  dataCadastro: string | null;
  hasFile: boolean;
  legacyPath?: string;
}

export interface ClientMaintenanceAlert {
  idOs: number;
  numero_os: number;
  idCarros: number | null;
  veiculo: string;
  placa: string;
  dataAtendimento: string | null;
  proximaDataManutencao: string;
  servicosResumo: string;
  daysDiff: number;
  urgency: 'atrasada' | 'proxima' | 'agendada';
}

export interface ClientServiceOrderRecord {
  idOs: number;
  numero_os: number;
  idCarros: number | null;
  dataInicial: string | null;
  dataFinal: string | null;
  garantia: string;
  status: string;
  faturado: boolean;
  valorTotal: number;
  desconto: number;
  observacoes: string;
  laudoTecnico: string;
  proximaDataManutencao: string | null;
  veiculo: string;
  placa: string;
  cor: string;
  servicos: Array<{
    idServicos_os: number;
    nome: string;
    quantidade: number;
    preco: number;
    subTotal: number;
  }>;
  fotos: ClientOsPhotoRecord[];
  fotosCount: number;
}

export interface ClientOrcamentoRecord {
  idOrcamento: number;
  numero_orcamento: number;
  data_emissao: string;
  data_validade: string | null;
  veiculo_modelo: string;
  veiculo_placa: string;
  servicos: Array<{
    nome: string;
    category: string;
    quantidade: number;
    precoCartao: number;
    precoPix: number;
  }>;
  forma_pgto_prevista: string;
  desconto: number;
  tipo_desconto: string;
  valor_cartao: number;
  valor_pix: number;
  valor_total: number;
  status: string;
  isExpired: boolean;
  portalStatus: 'Aguardando aprovação' | 'Aprovado' | 'Recusado' | 'Expirado';
  numero_os: number | null;
  observacoes: string;
  motivo_recusa: string;
}

export interface ClientAgendamentoRecord {
  id: number;
  data: string;
  horario: string;
  data_hora_inicio: string;
  servico_id: number;
  servicoNome: string;
  servicoPreco: number;
  carro_id: number | null;
  veiculo: string;
  placa: string;
  status: string;
  statusLabel: string;
  observacoes: string;
}

export interface ClientCatalogService {
  idServicos: number;
  nome: string;
  descricao: string;
  preco: number;
  intervalos_meses: string;
}

export interface ClientDashboardPayload {
  settings: ClientPortalSettings;
  summary: {
    totalVeiculos: number;
    totalServicosRealizados: number;
    orcamentosDisponiveis: number;
    proximosAgendamentos: number;
  };
  manutencoesProximas: ClientMaintenanceAlert[];
  proximosAgendamentosList: ClientAgendamentoRecord[];
  ultimosServicosList: ClientServiceOrderRecord[];
}

export interface CepLookupResult {
  ok: true;
  cep: string;
  logradouro: string;
  complemento: string;
  bairro: string;
  localidade: string;
  uf: string;
}

export interface AdminPortalClientSummary {
  idClientes: number;
  numero_cadastro: number;
  nomeCliente: string;
  documento: string;
  telefone: string;
  email: string;
  dataCadastro: string | null;
  cidadeUf: string;
  hasPortal: boolean;
  idUsuarioCliente: number | null;
  portalStatus: 'ativo' | 'bloqueado' | 'sem_acesso';
  ultimoAcesso: string | null;
  portalCriadoEm: string | null;
  vehiclesCount: number;
  osCount: number;
  orcamentosCount: number;
  agendamentosCount: number;
  placasResumo: string[];
}

export interface AdminClientDossier {
  cliente: {
    idClientes: number;
    numero_cadastro: number;
    nomeCliente: string;
    documento: string;
    telefone: string;
    celular: string;
    email: string;
    cep: string;
    rua: string;
    numero: string;
    complemento: string;
    bairro: string;
    cidade: string;
    estado: string;
    dataCadastro: string | null;
    observacoes: string;
  };
  portal: {
    idUsuarioCliente: number;
    email: string;
    status: 'ativo' | 'bloqueado';
    ultimoAcesso: string | null;
    criadoEm: string | null;
    termosAceitosEm: string | null;
  } | null;
  accessLogs: Array<{
    id: number;
    evento: string;
    ip_address: string;
    detalhes: string;
    criado_em: string;
  }>;
  vehicles: ClientVehicleRecord[];
  orders: ClientServiceOrderRecord[];
  orcamentos: Array<{
    idOrcamento: number;
    numero_orcamento: number;
    data_emissao: string;
    data_validade: string | null;
    veiculo_modelo: string;
    veiculo_placa: string;
    valor_pix: number;
    valor_cartao: number;
    valor_total: number;
    status: string;
    numero_os: number | null;
  }>;
  agendamentos: ClientAgendamentoRecord[];
}

export interface AdminClientServiceFeedItem {
  idServicos_os: number;
  servicoNome: string;
  quantidade: number;
  preco: number;
  subTotal: number;
  idOs: number;
  numero_os: number;
  dataInicial: string | null;
  status: string;
  faturado: boolean;
  idClientes: number;
  numero_cadastro: number;
  nomeCliente: string;
  veiculo: string;
  placa: string;
  fotosCount?: number;
}

export interface AdminPortalAccountsPayload {
  settings: ClientPortalSettings;
  accounts: Array<{
    idUsuarioCliente: number;
    clientes_id: number;
    numero_cadastro: number;
    nomeCliente: string;
    telefone: string;
    email: string;
    status: 'ativo' | 'bloqueado';
    ultimoAcesso: string | null;
    criadoEm: string;
    loginCount: number;
  }>;
  recentLogs: Array<{
    id: number;
    evento: string;
    ipAddress: string;
    detalhes: string;
    criadoEm: string;
    nomeCliente: string;
    email: string;
  }>;
}

// In-memory client session token (remember-me persistence uses HttpOnly cookie on server)
let activeClientToken: string | null = null;
let onClientUnauthorized: (() => void) | null = null;

export function setClientUnauthorizedHandler(cb: (() => void) | null): void {
  onClientUnauthorized = cb;
}

export function clearActiveClientToken(): void {
  activeClientToken = null;
}

function getClientHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'StarStudioApp',
  };
  if (activeClientToken) {
    headers.Authorization = `Bearer ${activeClientToken}`;
  }
  return headers;
}

async function clientReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...getClientHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string } & T)
    | null;

  if (res.status === 401 && url !== '/api/client-portal/login' && url !== '/api/client-portal/me') {
    activeClientToken = null;
    onClientUnauthorized?.();
  }
  if (!res.ok || !data || data.ok === false) {
    throw new Error(data?.error || 'Não foi possível processar a solicitação.');
  }
  return data as T;
}

async function admPortalReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...getAuthHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string } & T)
    | null;
  if (!res.ok || !data || data.ok === false) {
    throw new Error(data?.error || 'Não foi possível concluir a operação.');
  }
  return data as T;
}

/* ========================= PUBLIC / AUTHENTICATION ========================= */
export async function lookupCep(cep: string): Promise<CepLookupResult> {
  const digits = cep.replace(/\D/g, '');
  if (digits.length !== 8) {
    throw new Error('Informe um CEP com 8 dígitos.');
  }
  const res = await fetch(`/api/public/cep/${digits}`, {
    headers: { 'X-Requested-With': 'StarStudioApp' },
  });
  const data = (await res.json().catch(() => null)) as
    | (CepLookupResult & { error?: string })
    | { ok: false; error?: string }
    | null;
  if (!res.ok || !data || !data.ok) {
    throw new Error((data as { error?: string } | null)?.error || 'CEP não encontrado.');
  }
  return data;
}

export async function fetchClientPortalPublicInfo(): Promise<ClientPortalPublicInfo> {
  const res = await fetch('/api/client-portal/public-info', {
    headers: { 'X-Requested-With': 'StarStudioApp' },
  });
  const data = (await res.json().catch(() => null)) as
    | (ClientPortalPublicInfo & { ok?: boolean })
    | null;
  if (!res.ok || !data) {
    return {
      studioName: 'STAR STUDIO CAR',
      whatsapp: '',
      cidade: '',
      portalSettings: {
        allowCustomerQuoteApproval: true,
        allowSelfRegistration: true,
        allowScheduleRequests: true,
      },
    };
  }
  return data;
}

export async function restoreClientPortalSession(): Promise<{
  user: ClientPortalUser;
  portalSettings: ClientPortalSettings;
} | null> {
  try {
    const res = await fetch('/api/client-portal/me', {
      credentials: 'include',
      headers: getClientHeaders(),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as
      | { ok: boolean; user: ClientPortalUser; token?: string; portalSettings: ClientPortalSettings }
      | null;
    if (!data?.ok || !data.user) return null;
    if (data.token) activeClientToken = data.token;
    return { user: data.user, portalSettings: data.portalSettings };
  } catch {
    return null;
  }
}

export async function loginClientPortal(params: {
  email: string;
  password: string;
  rememberMe: boolean;
}): Promise<{ user: ClientPortalUser; portalSettings: ClientPortalSettings }> {
  const data = await clientReq<{
    ok: true;
    token: string;
    user: ClientPortalUser;
    portalSettings: ClientPortalSettings;
  }>('/api/client-portal/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  activeClientToken = data.token;
  return { user: data.user, portalSettings: data.portalSettings };
}

export interface ExistingClientRegistrationCheck {
  ok: true;
  status: 'not_found' | 'adm_only' | 'has_portal';
  firstNameHint?: string;
  numeroCadastro?: number;
  maskedEmailHint?: string;
  isBlocked?: boolean;
  matchedBy: Array<'email' | 'telefone' | 'cpf'>;
  existingHasAddress?: boolean;
  existingVehiclesCount?: number;
  verifiedMatch?: boolean;
  prefillAddress?: {
    cep: string;
    rua: string;
    numero: string;
    complemento: string;
    bairro: string;
    cidade: string;
    estado: string;
  };
  prefillVehicles?: Array<{
    montadora: string;
    carro: string;
    anoFabricacao: string;
    anoModelo: string;
    cor: string;
    placa: string;
    tipo: string;
  }>;
}

export async function checkExistingClientRegistration(payload: {
  email?: string;
  telefone?: string;
  documento?: string;
}): Promise<ExistingClientRegistrationCheck> {
  return clientReq<ExistingClientRegistrationCheck>('/api/client-portal/check-existing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function registerClientPortal(payload: {
  nome: string;
  telefone: string;
  email: string;
  documento: string;
  senha: string;
  confirmarSenha: string;
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  veiculos: Array<{
    montadora: string;
    carro: string;
    anoFabricacao: string;
    anoModelo: string;
    cor: string;
    placa: string;
    tipo: string;
  }>;
  useExistingAddress?: boolean;
  useExistingVehicles?: boolean;
  aceiteTermos: boolean;
  rememberMe?: boolean;
}): Promise<{
  user: ClientPortalUser;
  linkedExisting: boolean;
  portalSettings: ClientPortalSettings;
}> {
  const data = await clientReq<{
    ok: true;
    token: string;
    linkedExisting: boolean;
    user: ClientPortalUser;
    portalSettings: ClientPortalSettings;
  }>('/api/client-portal/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  activeClientToken = data.token;
  return {
    user: data.user,
    linkedExisting: data.linkedExisting,
    portalSettings: data.portalSettings,
  };
}

export async function logoutClientPortal(): Promise<void> {
  try {
    await fetch('/api/client-portal/logout', {
      method: 'POST',
      credentials: 'include',
      headers: getClientHeaders(),
    });
  } catch {
    // Ignore offline errors
  } finally {
    activeClientToken = null;
  }
}

export async function resetClientPassword(payload: {
  email: string;
  telefone?: string;
  codigo?: string;
  novaSenha: string;
}): Promise<{ ok: true; message: string }> {
  return clientReq<{ ok: true; message: string }>('/api/client-portal/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/* ========================= CLIENT SELF-SERVICE DATA ========================= */
export async function fetchClientDashboard(): Promise<ClientDashboardPayload> {
  return clientReq<ClientDashboardPayload>('/api/client-portal/dashboard');
}

export async function updateClientProfile(payload: {
  nomeCliente: string;
  telefone: string;
  celular: string;
  email: string;
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
}): Promise<{ ok: true; user: ClientPortalUser }> {
  return clientReq<{ ok: true; user: ClientPortalUser }>('/api/client-portal/me', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function changeClientPassword(payload: {
  senhaAtual: string;
  novaSenha: string;
  confirmarSenha: string;
}): Promise<{ ok: true }> {
  return clientReq<{ ok: true }>('/api/client-portal/password', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function fetchClientVehicles(): Promise<{ vehicles: ClientVehicleRecord[] }> {
  return clientReq<{ vehicles: ClientVehicleRecord[] }>('/api/client-portal/vehicles');
}

export async function createClientVehicle(payload: {
  montadora: string;
  carro: string;
  anoFabricacao: string;
  anoModelo: string;
  cor: string;
  placa: string;
  tipo: string;
  bancoCouro: string;
  status?: 'ativo' | 'inativo';
}): Promise<{ ok: true; idCarros: number }> {
  return clientReq<{ ok: true; idCarros: number }>('/api/client-portal/vehicles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateClientVehicle(
  idCarros: number,
  payload: {
    montadora: string;
    carro: string;
    anoFabricacao: string;
    anoModelo: string;
    cor: string;
    placa: string;
    tipo: string;
    bancoCouro: string;
    status?: 'ativo' | 'inativo';
  }
): Promise<{ ok: true }> {
  return clientReq<{ ok: true }>(`/api/client-portal/vehicles/${idCarros}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteClientVehicle(idCarros: number): Promise<{ ok: true }> {
  return clientReq<{ ok: true }>(`/api/client-portal/vehicles/${idCarros}`, {
    method: 'DELETE',
  });
}

export async function fetchClientServiceOrders(): Promise<{ orders: ClientServiceOrderRecord[] }> {
  return clientReq<{ orders: ClientServiceOrderRecord[] }>('/api/client-portal/services');
}

export async function fetchClientOrcamentos(): Promise<{
  orcamentos: ClientOrcamentoRecord[];
  settings: ClientPortalSettings;
}> {
  return clientReq<{ orcamentos: ClientOrcamentoRecord[]; settings: ClientPortalSettings }>(
    '/api/client-portal/orcamentos'
  );
}

export async function respondClientOrcamento(
  idOrcamento: number,
  payload: { acao: 'aprovar' | 'recusar'; data_prevista?: string; hora_prevista?: string; motivo?: string }
): Promise<{ ok: true; status: string; numero_os?: number }> {
  return clientReq<{ ok: true; status: string; numero_os?: number }>(
    `/api/client-portal/orcamentos/${idOrcamento}/respond`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function fetchClientAgendamentos(): Promise<{
  agendamentos: ClientAgendamentoRecord[];
  settings: ClientPortalSettings;
}> {
  return clientReq<{ agendamentos: ClientAgendamentoRecord[]; settings: ClientPortalSettings }>(
    '/api/client-portal/agendamentos'
  );
}

export async function requestClientAgendamento(payload: {
  carro_id: number;
  servico_id: number;
  data: string;
  horario: string;
  observacoes: string;
}): Promise<{ ok: true; id: number }> {
  return clientReq<{ ok: true; id: number }>('/api/client-portal/agendamentos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function cancelClientAgendamento(id: number): Promise<{ ok: true }> {
  return clientReq<{ ok: true }>(`/api/client-portal/agendamentos/${id}/cancel`, {
    method: 'PATCH',
  });
}

export async function fetchClientCatalogServices(): Promise<{ services: ClientCatalogService[] }> {
  return clientReq<{ services: ClientCatalogService[] }>('/api/client-portal/catalog-services');
}

/* ========================= ADM PORTAL CONTROL ========================= */
export async function fetchAdmPortalClients(
  search = '',
  filter = 'todos'
): Promise<{
  clients: AdminPortalClientSummary[];
  summary: {
    totalClientes: number;
    portalAtivos: number;
    portalBloqueados: number;
    semAcesso: number;
  };
}> {
  const qs = new URLSearchParams({ search, filter });
  return admPortalReq(`/api/db/portal-adm/clients?${qs.toString()}`);
}

export async function fetchAdmClientDossier(idClientes: number): Promise<{ dossier: AdminClientDossier }> {
  return admPortalReq(`/api/db/portal-adm/clients/${idClientes}`);
}

export async function updateAdmClientProfile(
  idClientes: number,
  payload: Record<string, unknown>
): Promise<{ ok: true }> {
  return admPortalReq(`/api/db/portal-adm/clients/${idClientes}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function provisionAdmClientPortalAccess(
  idClientes: number,
  payload: { email: string; senhaInicial: string }
): Promise<{ ok: true; idUsuarioCliente: number }> {
  return admPortalReq(`/api/db/portal-adm/clients/${idClientes}/provision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function toggleAdmPortalAccountStatus(
  idUsuarioCliente: number,
  status: 'ativo' | 'bloqueado'
): Promise<{ ok: true; status: 'ativo' | 'bloqueado' }> {
  return admPortalReq(`/api/db/portal-adm/accounts/${idUsuarioCliente}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function generateAdmPortalRecoveryCode(idUsuarioCliente: number): Promise<{
  ok: true;
  codigo: string;
  expiresAt: number;
}> {
  return admPortalReq(`/api/db/portal-adm/accounts/${idUsuarioCliente}/recovery-code`, {
    method: 'POST',
  });
}

export async function fetchAdmClientServicesFeed(search = ''): Promise<{
  items: AdminClientServiceFeedItem[];
}> {
  const qs = new URLSearchParams({ search });
  return admPortalReq(`/api/db/portal-adm/services-feed?${qs.toString()}`);
}

export async function fetchAdmPortalAccounts(): Promise<AdminPortalAccountsPayload> {
  return admPortalReq('/api/db/portal-adm/accounts');
}

export async function updateAdmPortalSettings(
  patch: Partial<ClientPortalSettings>
): Promise<{ ok: true; settings: ClientPortalSettings }> {
  return admPortalReq('/api/db/portal-adm/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

/* ========================= FOTOS ANTES & DEPOIS (OS) ========================= */
export async function fetchAdmOsPhotos(idOs: number): Promise<{ photos: ClientOsPhotoRecord[] }> {
  return admPortalReq<{ ok: true; photos: ClientOsPhotoRecord[] }>(
    `/api/db/os/${encodeURIComponent(String(idOs))}/photos`
  );
}

export async function uploadAdmOsPhoto(
  idOs: number,
  payload: { tipo: 'antes' | 'depois'; legenda: string; dataUrl: string }
): Promise<{ ok: true; photo: ClientOsPhotoRecord }> {
  return admPortalReq<{ ok: true; photo: ClientOsPhotoRecord }>(
    `/api/db/os/${encodeURIComponent(String(idOs))}/photos`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteAdmOsPhoto(photoId: number): Promise<{ ok: true; idOs: number }> {
  return admPortalReq<{ ok: true; idOs: number }>(
    `/api/db/os-photos/${encodeURIComponent(String(photoId))}`,
    { method: 'DELETE' }
  );
}

export async function fetchAdmOsPhotoBlobUrl(photoId: number): Promise<string> {
  const res = await fetch(`/api/db/os-photos/${encodeURIComponent(String(photoId))}/file`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Não foi possível carregar a foto.');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function fetchClientOsPhotoBlobUrl(photoId: number): Promise<string> {
  const res = await fetch(
    `/api/client-portal/os-photos/${encodeURIComponent(String(photoId))}/file`,
    {
      credentials: 'include',
      headers: getClientHeaders(),
    }
  );
  if (!res.ok) throw new Error('Não foi possível carregar a foto.');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function generateAdmClientUpdateLink(idClientes: number): Promise<{
  ok: true;
  token: string;
  link: string;
  expiresAt: number;
}> {
  return admPortalReq(`/api/db/portal-adm/clients/${idClientes}/update-link`, {
    method: 'POST',
  });
}

export async function updateAdmClientAccess(
  idClientes: number,
  payload: { email?: string; senha?: string; status?: string }
): Promise<{ ok: true }> {
  return admPortalReq(`/api/db/portal-adm/clients/${idClientes}/access`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function fetchClientDataByUpdateToken(token: string): Promise<{
  ok: true;
  cliente: {
    idClientes: number;
    numero_cadastro: number;
    nomeCliente: string;
    documento: string;
    telefone: string;
    celular: string;
    email: string;
    cep: string;
    rua: string;
    numero: string;
    complemento: string;
    bairro: string;
    cidade: string;
    estado: string;
    hasPortal: boolean;
    portalStatus: string;
  };
  vehicles: ClientVehicleRecord[];
}> {
  const res = await fetch(`/api/public/client-update/${encodeURIComponent(token)}`, {
    headers: { 'X-Requested-With': 'StarStudioApp' },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(data?.error || 'Link de atualização inválido ou expirado.');
  }
  return data;
}

export async function submitClientUpdateViaToken(
  token: string,
  payload: Record<string, unknown>
): Promise<{ ok: true; message: string }> {
  const res = await fetch(`/api/public/client-update/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'StarStudioApp',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    throw new Error(data?.error || 'Não foi possível atualizar os dados.');
  }
  return data;
}


