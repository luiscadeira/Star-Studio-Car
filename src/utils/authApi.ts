import type { UserPermissions } from '../types';

export type { UserPermissions };

export interface AuthUserProfile {
  idUsuarios: number;
  nome: string;
  email: string;
  telefone: string;
  permissoesId: number;
  perfil: string;
  isAdmin: boolean;
  dataExpiracao: string | null;
  permissions: UserPermissions;
}

// Keep session token strictly in JS/React memory (never in localStorage/sessionStorage)
let activeBearerToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  activeBearerToken = token;
}

export function getAuthToken(): string | null {
  return activeBearerToken;
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'StarStudioApp',
    ...(extra ?? {}),
  };
  if (activeBearerToken) {
    headers.Authorization = `Bearer ${activeBearerToken}`;
  }
  return headers;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function notifyIfUnauthorized(status: number): void {
  if (status === 401 && activeBearerToken) {
    activeBearerToken = null;
    unauthorizedHandler?.();
  }
}

export async function fetchAuthBranding(): Promise<{ studioName: string; userCount: number } | null> {
  try {
    const res = await fetch('/api/auth/branding', {
      cache: 'no-store',
      headers: { 'X-Requested-With': 'StarStudioApp' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; studioName?: string; userCount?: number };
    if (!data.ok) return null;
    return {
      studioName: data.studioName || 'STAR STUDIO CAR',
      userCount: Number(data.userCount ?? 0),
    };
  } catch {
    return null;
  }
}

export async function loginWithEmailPassword(
  email: string,
  password: string
): Promise<{ token: string; expiresAt: number; user: AuthUserProfile }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'X-Requested-With': 'StarStudioApp',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: email.trim(), password }),
  });

  const data = (await res.json()) as {
    ok?: boolean;
    token?: string;
    expiresAt?: number;
    user?: AuthUserProfile;
    error?: string;
  };

  if (!res.ok || !data.ok || !data.token || !data.user) {
    throw new Error(data.error || 'E-mail ou senha inválidos.');
  }

  activeBearerToken = data.token;
  return {
    token: data.token,
    expiresAt: data.expiresAt ?? Date.now() + 12 * 60 * 60 * 1000,
    user: data.user,
  };
}

export async function bootstrapFirstAdmin(
  nome: string,
  email: string,
  password: string
): Promise<{ token: string; expiresAt: number; user: AuthUserProfile }> {
  const res = await fetch('/api/auth/bootstrap-admin', {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'X-Requested-With': 'StarStudioApp',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ nome: nome.trim(), email: email.trim(), password }),
  });

  const data = (await res.json()) as {
    ok?: boolean;
    token?: string;
    expiresAt?: number;
    user?: AuthUserProfile;
    error?: string;
  };

  if (!res.ok || !data.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Não foi possível criar o administrador inicial.');
  }

  activeBearerToken = data.token;
  return {
    token: data.token,
    expiresAt: data.expiresAt ?? Date.now() + 12 * 60 * 60 * 1000,
    user: data.user,
  };
}

export async function logoutSession(): Promise<void> {
  const current = activeBearerToken;
  activeBearerToken = null;
  if (!current) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'X-Requested-With': 'StarStudioApp',
        Authorization: `Bearer ${current}`,
      },
    });
  } catch {
    // Ignore network errors on logout
  }
}

export async function updateAccountCredentials(payload: {
  currentPassword: string;
  newPassword?: string;
  newEmail?: string;
  newName?: string;
}): Promise<AuthUserProfile> {
  const res = await fetch('/api/auth/credentials', {
    method: 'PUT',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  notifyIfUnauthorized(res.status);
  const data = (await res.json()) as {
    ok?: boolean;
    user?: AuthUserProfile;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.user) {
    throw new Error(data.error || 'Não foi possível atualizar os dados de acesso.');
  }
  return data.user;
}
