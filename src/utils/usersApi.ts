import type { DbPermissionProfile, DbUserRecord, UserPermissions } from '../types';
import { getAuthHeaders, notifyIfUnauthorized } from './authApi';

async function usersApiJson<T>(url: string, init?: RequestInit): Promise<T> {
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

export interface UpsertUserPayload {
  nome: string;
  email: string;
  senha?: string;
  permissoesId: 1 | 2;
  situacao: 0 | 1;
  dataExpiracao?: string;
  cpf?: string;
  rg?: string;
  telefone?: string;
  celular?: string;
  cep?: string;
  rua?: string;
  numero?: string;
  bairro?: string;
  cidade?: string;
  estado?: string;
  useCustomPermissions?: boolean;
  permissions?: UserPermissions;
}

export async function fetchUsersAndProfiles(): Promise<{
  users: DbUserRecord[];
  profiles: DbPermissionProfile[];
}> {
  const res = await usersApiJson<{ users: DbUserRecord[]; profiles: DbPermissionProfile[] }>(
    '/api/users'
  );
  return { users: res.users, profiles: res.profiles };
}

export async function createDbUser(payload: UpsertUserPayload): Promise<DbUserRecord> {
  const res = await usersApiJson<{ user: DbUserRecord }>('/api/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function updateDbUser(
  idUsuarios: number,
  payload: Partial<UpsertUserPayload>
): Promise<DbUserRecord> {
  const res = await usersApiJson<{ user: DbUserRecord }>(`/api/users/${idUsuarios}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function deleteDbUser(idUsuarios: number): Promise<void> {
  await usersApiJson<{ ok: true }>(`/api/users/${idUsuarios}`, {
    method: 'DELETE',
  });
}

export async function updateProfileDefaultPermissions(
  idPermissao: number,
  permissions: UserPermissions
): Promise<DbPermissionProfile> {
  const res = await usersApiJson<{ profile: DbPermissionProfile }>(
    `/api/users/profiles/${idPermissao}`,
    {
      method: 'PUT',
      body: JSON.stringify({ permissions }),
    }
  );
  return res.profile;
}
