import type {
  DbClientDetail,
  DbClientListItem,
  DbClientsMetrics,
  DbOsDetail,
  DbValidationReport,
} from '../types';

import { getAuthHeaders, notifyIfUnauthorized } from './authApi';

export type DbClientFilter =
  | 'todos'
  | 'com_os'
  | 'sem_os'
  | 'recorrentes'
  | 'duplicados'
  | 'retorno';

export type DbClientSort = 'numero' | 'nome' | 'data' | 'os' | 'ultima_os';

export type DbExportArtifact =
  | 'migration'
  | 'updated-sql'
  | 'backup-sql'
  | 'report-json'
  | 'live-sqlite'
  | 'desktop-sync-sql';

export interface CreateDbClientInput {
  nomeCliente: string;
  documento?: string;
  telefone?: string;
  celular?: string;
  email?: string;
  dataCadastro?: string;
  veiculo?: string;
  placa?: string;
  cor?: string;
  rua?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  cep?: string;
  observacoes?: string;
}

export async function fetchDbClients(params: {
  search?: string;
  filter?: DbClientFilter;
  sort?: DbClientSort;
  dir?: 'asc' | 'desc';
}): Promise<{ clients: DbClientListItem[]; metrics: DbClientsMetrics }> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.filter) qs.set('filter', params.filter);
  if (params.sort) qs.set('sort', params.sort);
  if (params.dir) qs.set('dir', params.dir);

  const res = await fetch(`/api/db/clients?${qs.toString()}`, {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as {
    ok: boolean;
    clients?: DbClientListItem[];
    metrics?: DbClientsMetrics;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.clients || !data.metrics) {
    throw new Error(data.error || 'Não foi possível carregar os clientes do banco SQL.');
  }
  return { clients: data.clients, metrics: data.metrics };
}

export async function fetchDbClientDetail(idClientes: number): Promise<DbClientDetail> {
  const res = await fetch(`/api/db/clients/${encodeURIComponent(String(idClientes))}`, {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as { ok: boolean; client?: DbClientDetail; error?: string };
  if (!res.ok || !data.ok || !data.client) {
    throw new Error(data.error || 'Não foi possível carregar os detalhes do cliente.');
  }
  return data.client;
}

export async function createDbClient(
  payload: CreateDbClientInput
): Promise<{ idClientes: number; numero_cadastro: number; client: DbClientDetail }> {
  const res = await fetch('/api/db/clients', {
    method: 'POST',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as {
    ok: boolean;
    idClientes?: number;
    numero_cadastro?: number;
    client?: DbClientDetail;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.idClientes || !data.numero_cadastro || !data.client) {
    throw new Error(data.error || 'Erro ao cadastrar novo cliente.');
  }
  return {
    idClientes: data.idClientes,
    numero_cadastro: data.numero_cadastro,
    client: data.client,
  };
}

export interface UpdateDbClientInput {
  nomeCliente: string;
  documento?: string;
  telefone?: string;
  celular?: string;
  email?: string;
  rua?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  cep?: string;
  observacoes?: string;
  senha?: string;
  statusAcesso?: string;
}

export async function updateDbClient(
  idClientes: number,
  payload: UpdateDbClientInput
): Promise<{ client: DbClientDetail }> {
  const res = await fetch(`/api/db/clients/${encodeURIComponent(String(idClientes))}`, {
    method: 'PUT',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as {
    ok: boolean;
    client?: DbClientDetail;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.client) {
    throw new Error(data.error || 'Erro ao atualizar dados do cliente.');
  }
  return { client: data.client };
}

export async function deleteDbClient(
  idClientes: number
): Promise<{ deletedNumero: number; nextNumber: number }> {
  const res = await fetch(`/api/db/clients/${encodeURIComponent(String(idClientes))}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as {
    ok: boolean;
    deletedNumero?: number;
    nextNumber?: number;
    error?: string;
  };
  if (!res.ok || !data.ok || data.deletedNumero === undefined || data.nextNumber === undefined) {
    throw new Error(data.error || 'Não foi possível excluir o cliente.');
  }
  return { deletedNumero: data.deletedNumero, nextNumber: data.nextNumber };
}

export async function fetchDbOsDetail(idOs: number): Promise<DbOsDetail> {
  const res = await fetch(`/api/db/os/${encodeURIComponent(String(idOs))}`, {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as { ok: boolean; os?: DbOsDetail; error?: string };
  if (!res.ok || !data.ok || !data.os) {
    throw new Error(data.error || 'Não foi possível carregar os detalhes da OS.');
  }
  return data.os;
}

export async function fetchDbValidationReport(): Promise<DbValidationReport> {
  const res = await fetch('/api/db/summary', {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as {
    ok: boolean;
    report?: DbValidationReport;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.report) {
    throw new Error(data.error || 'Não foi possível carregar o relatório de validação.');
  }
  return data.report;
}

const ARTIFACT_FILENAMES: Record<DbExportArtifact, string> = {
  migration: 'migration_numero_cadastro.sql',
  'updated-sql': 'star_08.12.2026_atualizado.sql',
  'backup-sql': 'star_08.12.2026_backup_original.sql',
  'report-json': 'relatorio_validacao_clientes_os.json',
  'live-sqlite': 'star_studio_car_atual.sqlite',
  'desktop-sync-sql': 'star_desktop_sync_atual.sql',
};

export async function downloadDbArtifact(artifact: DbExportArtifact): Promise<string> {
  const res = await fetch(`/api/db/export/${encodeURIComponent(artifact)}`, {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  notifyIfUnauthorized(res.status);
  if (!res.ok) {
    throw new Error('Falha ao baixar arquivo do banco de dados.');
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^\";]+)/i);
  const filename = (match?.[1] ? decodeURIComponent(match[1]).replace(/["']/g, '') : '') || ARTIFACT_FILENAMES[artifact];
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return filename;
}
