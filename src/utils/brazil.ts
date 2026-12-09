import { PixKeyType, StudioSettings } from '../types';
import { formatPhoneBR } from './whatsapp';

export function formatCep(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function formatCpf(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function formatCnpj(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function isValidCpf(raw: string): boolean {
  const d = raw.replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(d[i]) * (10 - i);
  }
  let check = (sum * 10) % 11;
  if (check === 10) check = 0;
  if (check !== Number(d[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(d[i]) * (11 - i);
  }
  check = (sum * 10) % 11;
  if (check === 10) check = 0;
  return check === Number(d[10]);
}

export function isValidCnpj(raw: string): boolean {
  const d = raw.replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;

  const calcDigit = (slice: string, weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += Number(slice[i]) * weights[i];
    }
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };

  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = calcDigit(d.slice(0, 12), w1);
  if (d1 !== Number(d[12])) return false;
  const d2 = calcDigit(d.slice(0, 13), w2);
  return d2 === Number(d[13]);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function inferPixKeyType(raw: string): PixKeyType {
  const trimmed = raw.trim();
  if (!trimmed) return 'cnpj';
  if (trimmed.includes('@')) return 'email';
  if (UUID_RE.test(trimmed)) return 'aleatoria';
  if (trimmed.startsWith('+55')) return 'celular';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 14) return 'cnpj';
  if (digits.length === 11) {
    return isValidCpf(digits) && !trimmed.includes('(') ? 'cpf' : 'celular';
  }
  return 'aleatoria';
}

export function formatPixKeyInput(raw: string, type: PixKeyType): string {
  switch (type) {
    case 'cpf':
      return formatCpf(raw);
    case 'cnpj':
      return formatCnpj(raw);
    case 'celular': {
      const stripped = raw.trim().startsWith('+55')
        ? raw.replace(/\D/g, '').slice(2)
        : raw.replace(/\D/g, '');
      return formatPhoneBR(stripped);
    }
    case 'email':
      return raw.replace(/\s+/g, '').toLowerCase();
    case 'aleatoria': {
      const hex = raw.replace(/[^0-9a-fA-F]/g, '').toLowerCase().slice(0, 32);
      if (hex.length <= 8) return hex;
      if (hex.length <= 12) return `${hex.slice(0, 8)}-${hex.slice(8)}`;
      if (hex.length <= 16) return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12)}`;
      if (hex.length <= 20) {
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16)}`;
      }
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  }
}

export interface PixKeyValidationResult {
  status: 'empty' | 'valid' | 'invalid';
  message: string;
  normalized: string;
}

export function validatePixKey(raw: string, type: PixKeyType): PixKeyValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { status: 'empty', message: '', normalized: '' };
  }

  switch (type) {
    case 'cpf': {
      const d = trimmed.replace(/\D/g, '');
      if (d.length < 11) {
        return {
          status: 'invalid',
          message: `Faltam ${11 - d.length} dígito(s) no CPF`,
          normalized: d,
        };
      }
      if (!isValidCpf(d)) {
        return {
          status: 'invalid',
          message: 'CPF inválido — verifique os dígitos',
          normalized: d,
        };
      }
      return { status: 'valid', message: 'CPF verificado', normalized: d };
    }
    case 'cnpj': {
      const d = trimmed.replace(/\D/g, '');
      if (d.length < 14) {
        return {
          status: 'invalid',
          message: `Faltam ${14 - d.length} dígito(s) no CNPJ`,
          normalized: d,
        };
      }
      if (!isValidCnpj(d)) {
        return {
          status: 'invalid',
          message: 'CNPJ inválido — verifique os dígitos',
          normalized: d,
        };
      }
      return { status: 'valid', message: 'CNPJ verificado', normalized: d };
    }
    case 'celular': {
      let d = trimmed.replace(/\D/g, '');
      if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
      if (d.length < 11) {
        return {
          status: 'invalid',
          message: 'Informe DDD + 9 dígitos do celular',
          normalized: d ? `+55${d}` : '',
        };
      }
      const ddd = Number(d.slice(0, 2));
      if (d.length !== 11 || ddd < 11 || ddd > 99 || d[2] !== '9') {
        return {
          status: 'invalid',
          message: 'Celular inválido — use DDD + 9xxxx-xxxx',
          normalized: `+55${d}`,
        };
      }
      return { status: 'valid', message: 'Celular verificado (+55)', normalized: `+55${d}` };
    }
    case 'email': {
      const lower = trimmed.toLowerCase();
      if (lower.length > 77 || !EMAIL_RE.test(lower)) {
        return {
          status: 'invalid',
          message: 'Digite um e-mail válido (ex.: contato@empresa.com)',
          normalized: lower,
        };
      }
      return { status: 'valid', message: 'E-mail verificado', normalized: lower };
    }
    case 'aleatoria': {
      const lower = trimmed.toLowerCase();
      if (!UUID_RE.test(lower)) {
        return {
          status: 'invalid',
          message: 'Chave aleatória deve ter 32 caracteres (formato UUID)',
          normalized: lower,
        };
      }
      return { status: 'valid', message: 'Chave aleatória verificada', normalized: lower };
    }
  }
}

/**
 * Normalizes a Pix key according to the Banco Central BR Code specification.
 */
export function normalizePixKeyForBrCode(raw: string, type?: PixKeyType): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const resolvedType = type ?? inferPixKeyType(trimmed);
  const check = validatePixKey(trimmed, resolvedType);
  return check.status === 'valid' ? check.normalized : trimmed;
}

export interface ViaCepResult {
  cep: string;
  street: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
}

/**
 * Queries the public ViaCEP API safely after enforcing strictly 8 numeric digits.
 */
export async function lookupViaCep(rawCep: string): Promise<ViaCepResult | null> {
  const digits = rawCep.replace(/\D/g, '');
  if (!/^\d{8}$/.test(digits)) return null;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      erro?: boolean | string;
      cep?: string;
      logradouro?: string;
      complemento?: string;
      bairro?: string;
      localidade?: string;
      uf?: string;
    };
    if (data.erro === true || data.erro === 'true') return null;

    return {
      cep: formatCep(data.cep || digits),
      street: (data.logradouro || '').trim(),
      complement: (data.complemento || '').trim(),
      neighborhood: (data.bairro || '').trim(),
      city: (data.localidade || '').trim(),
      state: (data.uf || '').trim().toUpperCase().slice(0, 2),
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Formats the studio emitter address cleanly into a single line for print vouchers and PNG exports.
 */
export function formatEmitterAddress(settings: StudioSettings): string {
  const street = (settings.addressStreet || '').trim();
  const num = (settings.addressNumber || '').trim();
  const comp = (settings.addressComplement || '').trim();
  const neighborhood = (settings.addressNeighborhood || '').trim();
  const city = (settings.addressCity || '').trim();
  const state = (settings.addressState || '').trim().toUpperCase();
  const cep = (settings.addressCep || '').trim();

  const streetPart = [street, num ? `nº ${num}` : ''].filter(Boolean).join(', ');
  const fullStreet = comp ? `${streetPart}${streetPart ? ' - ' : ''}${comp}` : streetPart;
  const cityState = [city, state].filter(Boolean).join('/');
  const cepPart = cep ? `CEP ${cep}` : '';

  return [fullStreet, neighborhood, cityState, cepPart].filter(Boolean).join(' · ');
}
