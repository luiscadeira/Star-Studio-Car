export type SqlScalar = string | number | null;
export type SqlRow = Record<string, SqlScalar>;

export interface ClientDuplicateMember {
  idClientes: number;
  numero_cadastro: number;
  nomeCliente: string;
  dataCadastro: string | null;
  documento: string;
  telefone: string;
  celular: string;
  email: string;
  osCount: number;
}

export interface ClientDuplicateGroup {
  id: string;
  criterion: 'documento' | 'telefone' | 'nome' | 'email';
  criterionLabel: string;
  matchKey: string;
  matchDisplay: string;
  members: ClientDuplicateMember[];
}

export interface TieBreakSummary {
  dataCadastro: string;
  count: number;
  clients: Array<{ idClientes: number; numero_cadastro: number; nomeCliente: string }>;
}

export interface OsTieBreakSummary {
  dataInicial: string;
  count: number;
  orders: Array<{
    idOs: number;
    numero_os: number;
    horaAbertura: string | null;
    clientes_id: number;
  }>;
}

export interface ParsedForeignKey {
  table: string;
  constraint: string;
  column: string;
  refTable: string;
  refColumn: string;
}

/**
 * Character-level MySQL INSERT INTO tuple parser.
 * Handles escaped strings (\', '', \\, \n, \r, \t, \0, \Z), NULL, numbers, and multi-row batches.
 */
export function parseSqlInsertTable(sql: string, tableName: string): SqlRow[] {
  const rows: SqlRow[] = [];
  const escaped = tableName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headerRe = new RegExp(`INSERT INTO \`${escaped}\` \\(([^)]+)\\) VALUES\\s*`, 'g');
  const n = sql.length;

  let match: RegExpExecArray | null;
  while ((match = headerRe.exec(sql)) !== null) {
    const cols = match[1].split(',').map((c) => c.trim().replace(/^`|`$/g, ''));
    let i = headerRe.lastIndex;

    while (i < n) {
      while (i < n && (sql[i] === ' ' || sql[i] === '\t' || sql[i] === '\r' || sql[i] === '\n' || sql[i] === ',')) {
        i++;
      }
      if (i >= n || sql[i] === ';') {
        break;
      }
      if (sql[i] !== '(') {
        throw new Error(`Formato SQL inesperado na tabela ${tableName} na posição ${i}.`);
      }
      i++; // skip '('

      const values: SqlScalar[] = [];
      while (i < n) {
        while (i < n && (sql[i] === ' ' || sql[i] === '\t' || sql[i] === '\r' || sql[i] === '\n')) {
          i++;
        }

        if (sql[i] === "'") {
          i++; // skip opening quote
          let value = '';
          while (i < n) {
            const ch = sql[i];
            if (ch === '\\') {
              const next = sql[i + 1];
              if (next === undefined) break;
              switch (next) {
                case 'n':
                  value += '\n';
                  break;
                case 'r':
                  value += '\r';
                  break;
                case 't':
                  value += '\t';
                  break;
                case '0':
                  value += '\0';
                  break;
                case 'Z':
                  value += '\x1a';
                  break;
                case 'b':
                  value += '\b';
                  break;
                default:
                  value += next;
                  break;
              }
              i += 2;
            } else if (ch === "'") {
              if (sql[i + 1] === "'") {
                value += "'";
                i += 2;
              } else {
                i++; // closing quote
                break;
              }
            } else {
              value += ch;
              i++;
            }
          }
          values.push(value);
        } else {
          let token = '';
          while (i < n && sql[i] !== ',' && sql[i] !== ')') {
            token += sql[i];
            i++;
          }
          const trimmed = token.trim();
          if (trimmed.toUpperCase() === 'NULL') {
            values.push(null);
          } else if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
            values.push(Number(trimmed));
          } else {
            values.push(trimmed);
          }
        }

        while (i < n && (sql[i] === ' ' || sql[i] === '\t' || sql[i] === '\r' || sql[i] === '\n')) {
          i++;
        }
        if (sql[i] === ',') {
          i++;
          continue;
        }
        if (sql[i] === ')') {
          i++;
          break;
        }
      }

      const row: SqlRow = {};
      for (let c = 0; c < cols.length; c++) {
        row[cols[c]] = values[c] ?? null;
      }
      rows.push(row);
    }

    headerRe.lastIndex = Math.max(headerRe.lastIndex, i);
  }

  return rows;
}

/**
 * Extracts table names declared via CREATE TABLE in the dump.
 */
export function extractDumpTableNames(sql: string): string[] {
  const names: string[] = [];
  const re = /^CREATE TABLE(?: IF NOT EXISTS)? `([^`]+)`/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql)) !== null) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/**
 * Extracts FOREIGN KEY constraints from ALTER TABLE blocks in the dump.
 */
export function extractDumpForeignKeys(sql: string): ParsedForeignKey[] {
  const fks: ParsedForeignKey[] = [];
  const blockRe = /ALTER TABLE `([^`]+)`([\s\S]*?);/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(sql)) !== null) {
    const table = bm[1];
    const body = bm[2];
    const fkRe =
      /ADD CONSTRAINT `([^`]+)` FOREIGN KEY \(`([^`]+)`\) REFERENCES `([^`]+)` \(`([^`]+)`\)/g;
    let fm: RegExpExecArray | null;
    while ((fm = fkRe.exec(body)) !== null) {
      fks.push({
        table,
        constraint: fm[1],
        column: fm[2],
        refTable: fm[3],
        refColumn: fm[4],
      });
    }
  }
  return fks;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  aacute: 'á',
  Aacute: 'Á',
  agrave: 'à',
  Agrave: 'À',
  acirc: 'â',
  Acirc: 'Â',
  atilde: 'ã',
  Atilde: 'Ã',
  eacute: 'é',
  Eacute: 'É',
  ecirc: 'ê',
  Ecirc: 'Ê',
  iacute: 'í',
  Iacute: 'Í',
  oacute: 'ó',
  Oacute: 'Ó',
  ocirc: 'ô',
  Ocirc: 'Ô',
  otilde: 'õ',
  Otilde: 'Õ',
  uacute: 'ú',
  Uacute: 'Ú',
  uuml: 'ü',
  Uuml: 'Ü',
  ccedil: 'ç',
  Ccedil: 'Ç',
  ordm: 'º',
  ordf: 'ª',
  deg: '°',
  ndash: '–',
  mdash: '—',
  bull: '•',
  hellip: '…',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

/**
 * Converts legacy TinyMCE / CKEditor HTML stored in Map-OS OS notes to clean, safe plain text.
 * Never returns executable markup.
 */
export function stripHtmlToPlainText(raw: SqlScalar | undefined): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);
  if (!text.trim()) return '';

  // Remove style/script blocks safely first
  text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  // Convert block tags & line breaks into newlines
  text = text.replace(/<\s*br\s*\/?>/gi, '\n');
  text = text.replace(/<\s*\/(p|div|li|tr|h[1-6])\s*>/gi, '\n');
  text = text.replace(/<\s*li\b[^>]*>/gi, '• ');
  // Strip remaining HTML tags
  text = text.replace(/<[^>]+>/g, '');

  // Decode numeric and common pt-BR HTML entities (single pass)
  text = text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (_full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ' ';
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ' ';
    }
    return NAMED_HTML_ENTITIES[entity] ?? ' ';
  });

  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function normalizeDateForSort(dateStr: string | null | undefined): string {
  if (!dateStr) return '9999-12-31';
  const trimmed = String(dateStr).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || trimmed === '0000-00-00') {
    return '9999-12-31';
  }
  return trimmed;
}

export function assignSequentialClientNumbers(
  clientes: Array<{ idClientes: number; nomeCliente: string; dataCadastro: string | null }>
): {
  numeroById: Map<number, number>;
  ordered: Array<{ idClientes: number; numero_cadastro: number; nomeCliente: string; dataCadastro: string | null }>;
  tieBreaks: TieBreakSummary[];
  totalTiedClients: number;
} {
  const sorted = [...clientes].sort((a, b) => {
    const da = normalizeDateForSort(a.dataCadastro);
    const db = normalizeDateForSort(b.dataCadastro);
    if (da !== db) return da.localeCompare(db);
    return a.idClientes - b.idClientes;
  });

  const numeroById = new Map<number, number>();
  const ordered: Array<{
    idClientes: number;
    numero_cadastro: number;
    nomeCliente: string;
    dataCadastro: string | null;
  }> = [];

  const byDate = new Map<
    string,
    Array<{ idClientes: number; numero_cadastro: number; nomeCliente: string }>
  >();

  sorted.forEach((client, idx) => {
    const num = idx + 1;
    numeroById.set(client.idClientes, num);
    ordered.push({
      idClientes: client.idClientes,
      numero_cadastro: num,
      nomeCliente: client.nomeCliente,
      dataCadastro: client.dataCadastro,
    });
    const dateKey = normalizeDateForSort(client.dataCadastro);
    const bucket = byDate.get(dateKey) ?? [];
    bucket.push({ idClientes: client.idClientes, numero_cadastro: num, nomeCliente: client.nomeCliente });
    byDate.set(dateKey, bucket);
  });

  const tieBreaks: TieBreakSummary[] = [];
  let totalTiedClients = 0;
  for (const [dateKey, list] of byDate.entries()) {
    if (list.length > 1) {
      tieBreaks.push({
        dataCadastro: dateKey === '9999-12-31' ? 'Sem data' : dateKey,
        count: list.length,
        clients: list,
      });
      totalTiedClients += list.length;
    }
  }

  return { numeroById, ordered, tieBreaks, totalTiedClients };
}

function extractTimeForSort(rawDateTime: string | null | undefined): string | null {
  if (!rawDateTime) return null;
  const s = String(rawDateTime).trim().replace('T', ' ');
  const m = s.match(/^\d{4}-\d{2}-\d{2}\s+(\d{2}:\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  return `${m[1]}:${m[2] ?? '00'}`;
}

export function assignSequentialOsNumbers(
  orders: Array<{
    idOs: number;
    clientes_id: number;
    dataInicial: string | null;
    rawDataInicial?: string | null;
    agendamento_id?: number | null;
  }>,
  agendamentoStartById?: Map<number, string | null>
): {
  numeroById: Map<number, number>;
  ordered: Array<{
    idOs: number;
    numero_os: number;
    clientes_id: number;
    dataInicial: string | null;
    horaAbertura: string | null;
  }>;
  tieBreaks: OsTieBreakSummary[];
  totalTiedOrders: number;
} {
  const enriched = orders.map((o) => {
    const dateNorm = normalizeDateForSort(o.dataInicial);
    let horaAbertura = extractTimeForSort(o.rawDataInicial ?? o.dataInicial);
    if (!horaAbertura && o.agendamento_id && agendamentoStartById) {
      const agDt = agendamentoStartById.get(o.agendamento_id) ?? null;
      if (agDt && agDt.slice(0, 10) === dateNorm) {
        horaAbertura = extractTimeForSort(agDt);
      }
    }
    return {
      idOs: o.idOs,
      clientes_id: o.clientes_id,
      dataInicial: dateNorm === '9999-12-31' ? null : dateNorm,
      dateNorm,
      horaAbertura,
    };
  });

  const sorted = [...enriched].sort((a, b) => {
    if (a.dateNorm !== b.dateNorm) return a.dateNorm.localeCompare(b.dateNorm);
    const ha = a.horaAbertura ?? '99:99:99';
    const hb = b.horaAbertura ?? '99:99:99';
    if (ha !== hb) return ha.localeCompare(hb);
    return a.idOs - b.idOs;
  });

  const numeroById = new Map<number, number>();
  const ordered: Array<{
    idOs: number;
    numero_os: number;
    clientes_id: number;
    dataInicial: string | null;
    horaAbertura: string | null;
  }> = [];

  const byDate = new Map<
    string,
    Array<{ idOs: number; numero_os: number; horaAbertura: string | null; clientes_id: number }>
  >();

  sorted.forEach((o, idx) => {
    const num = idx + 1;
    numeroById.set(o.idOs, num);
    ordered.push({
      idOs: o.idOs,
      numero_os: num,
      clientes_id: o.clientes_id,
      dataInicial: o.dataInicial,
      horaAbertura: o.horaAbertura,
    });
    const bucket = byDate.get(o.dateNorm) ?? [];
    bucket.push({
      idOs: o.idOs,
      numero_os: num,
      horaAbertura: o.horaAbertura,
      clientes_id: o.clientes_id,
    });
    byDate.set(o.dateNorm, bucket);
  });

  const tieBreaks: OsTieBreakSummary[] = [];
  let totalTiedOrders = 0;
  for (const [dateKey, list] of byDate.entries()) {
    if (list.length > 1) {
      tieBreaks.push({
        dataInicial: dateKey === '9999-12-31' ? 'Sem data' : dateKey,
        count: list.length,
        orders: list,
      });
      totalTiedOrders += list.length;
    }
  }

  return { numeroById, ordered, tieBreaks, totalTiedOrders };
}

function normalizeNameKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePhoneKey(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) return '';
  if (/^(\d)\1+$/.test(digits)) return '';
  // Normalize BR mobile/landline with country code 55 stripped
  const stripped = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
  if (stripped.length < 10 || stripped.length > 11) return '';
  const localPart = stripped.slice(2); // strip 2-digit DDD
  // Ignore obvious legacy placeholders like (11) 0000-0000, (11) 90000-0000, (11) 99999-9999
  if (/^9?0+$/.test(localPart) || /^(\d)\1+$/.test(localPart)) return '';
  return stripped.slice(-10);
}

function normalizeDocKey(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 11 && digits.length !== 14) return '';
  if (/^(\d)\1+$/.test(digits)) return '';
  // Ignore dummy sequential placeholder CPFs like 000.000.000-01 / 000.000.000-25
  if (digits.length === 11 && digits.startsWith('00000000')) return '';
  if (digits.length === 14 && digits.startsWith('0000000000')) return '';
  return digits;
}

const PLACEHOLDER_EMAILS = new Set([
  'admin@admin.com',
  'admin@admin.com.br',
  'teste@teste.com',
  'teste@teste.com.br',
  'sem@email.com',
  'sememail@sememail.com',
  'nao@informado.com',
  'naoinformado@gmail.com',
  'cliente@cliente.com',
]);

export function detectDuplicateClients(
  clientes: Array<{
    idClientes: number;
    numero_cadastro: number;
    nomeCliente: string;
    dataCadastro: string | null;
    documento: string;
    telefone: string;
    celular: string;
    email: string;
    osCount: number;
  }>
): ClientDuplicateGroup[] {
  const byDoc = new Map<string, { display: string; list: ClientDuplicateMember[] }>();
  const byPhone = new Map<string, { display: string; list: ClientDuplicateMember[] }>();
  const byName = new Map<string, { display: string; list: ClientDuplicateMember[] }>();
  const byEmail = new Map<string, { display: string; list: ClientDuplicateMember[] }>();

  const pushUnique = (
    map: Map<string, { display: string; list: ClientDuplicateMember[] }>,
    key: string,
    display: string,
    member: ClientDuplicateMember
  ) => {
    if (!key) return;
    const entry = map.get(key) ?? { display, list: [] };
    if (!entry.list.some((m) => m.idClientes === member.idClientes)) {
      entry.list.push(member);
    }
    map.set(key, entry);
  };

  for (const c of clientes) {
    const member: ClientDuplicateMember = {
      idClientes: c.idClientes,
      numero_cadastro: c.numero_cadastro,
      nomeCliente: c.nomeCliente,
      dataCadastro: c.dataCadastro,
      documento: c.documento,
      telefone: c.telefone,
      celular: c.celular,
      email: c.email,
      osCount: c.osCount,
    };

    const docKey = normalizeDocKey(c.documento);
    if (docKey) pushUnique(byDoc, docKey, c.documento.trim(), member);

    const telKey1 = normalizePhoneKey(c.telefone);
    const telKey2 = normalizePhoneKey(c.celular);
    if (telKey1) pushUnique(byPhone, telKey1, c.telefone.trim(), member);
    if (telKey2) pushUnique(byPhone, telKey2, c.celular.trim(), member);

    const nameKey = normalizeNameKey(c.nomeCliente);
    if (nameKey && nameKey.length >= 4) {
      pushUnique(byName, nameKey, c.nomeCliente.trim(), member);
    }

    const emailKey = c.email.trim().toLowerCase();
    if (
      emailKey &&
      !PLACEHOLDER_EMAILS.has(emailKey) &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailKey)
    ) {
      pushUnique(byEmail, emailKey, emailKey, member);
    }
  }

  const groups: ClientDuplicateGroup[] = [];
  const collect = (
    criterion: ClientDuplicateGroup['criterion'],
    criterionLabel: string,
    map: Map<string, { display: string; list: ClientDuplicateMember[] }>
  ) => {
    for (const [key, entry] of map.entries()) {
      if (entry.list.length > 1) {
        const sortedMembers = [...entry.list].sort(
          (a, b) => a.numero_cadastro - b.numero_cadastro
        );
        groups.push({
          id: `${criterion}:${key}`,
          criterion,
          criterionLabel,
          matchKey: key,
          matchDisplay: entry.display,
          members: sortedMembers,
        });
      }
    }
  };

  collect('documento', 'CPF/CNPJ idêntico', byDoc);
  collect('telefone', 'Telefone/Celular idêntico', byPhone);
  collect('nome', 'Nome idêntico', byName);
  collect('email', 'E-mail idêntico', byEmail);

  return groups;
}

/**
 * Generates an idempotent MySQL 8/9 migration script to apply directly on the existing
 * `star` database without recreating tables, modifying idClientes/idOs, or losing data.
 */
export function generateMysqlMigrationScript(info: {
  sourceFilename: string;
  generatedAt: string;
  backupSha256: string;
  totalClientes: number;
  totalOs: number;
  nextNumber: number;
  nextOsNumber?: number;
}): string {
  const nextOs = info.nextOsNumber ?? info.totalOs + 1;
  return `-- ============================================================================
-- STAR STUDIO CAR — MIGRAÇÃO: NUMERAÇÃO SEQUENCIAL DE CLIENTES E ORDENS DE SERVIÇO
-- Arquivo base: ${info.sourceFilename}
-- Gerado em: ${info.generatedAt}
-- SHA-256 do backup original: ${info.backupSha256}
-- Clientes analisados: ${info.totalClientes} | Próximo nº cadastro: ${info.nextNumber}
-- Ordens de serviço analisadas: ${info.totalOs} | Próximo nº OS: ${nextOs}
-- ============================================================================
-- REGRAS PRESERVADAS:
--   • Mantém idClientes e idOs (PRIMARY KEYs originais) e todas as FKs intactos
--   • Mantém vínculos de os, carros, servicos_os, produtos_os, fotos_os, anotacoes_os, anexos e lancamentos
--   • Clientes: dataCadastro ASC, desempate idClientes ASC
--   • Ordens de Serviço: dataInicial ASC, horário de abertura (agendamentos.data_hora_inicio), idOs ASC
--   • Novos registros recebem automaticamente o próximo número sem reutilização ou renumeração
-- ============================================================================

-- IMPORTANTE: Faça backup antes de executar em produção:
--   mysqldump -u root -p star > star_backup_antes_migracao.sql

START TRANSACTION;

-- 1. CLIENTES: Adicionar coluna numero_cadastro (sem alterar idClientes)
SET @col_exists := (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'clientes'
    AND COLUMN_NAME = 'numero_cadastro'
);

SET @sql_add_col := IF(
  @col_exists = 0,
  'ALTER TABLE \`clientes\` ADD COLUMN \`numero_cadastro\` INT NULL AFTER \`idClientes\`',
  'SELECT ''Coluna numero_cadastro já existe'' AS aviso'
);
PREPARE stmt_add_col FROM @sql_add_col;
EXECUTE stmt_add_col;
DEALLOCATE PREPARE stmt_add_col;

UPDATE \`clientes\` c
INNER JOIN (
  SELECT
    idClientes,
    ROW_NUMBER() OVER (
      ORDER BY
        CASE
          WHEN dataCadastro IS NULL OR dataCadastro = '0000-00-00' THEN '9999-12-31'
          ELSE dataCadastro
        END ASC,
        idClientes ASC
    ) AS seq_num
  FROM \`clientes\`
) ranked ON ranked.idClientes = c.idClientes
SET c.numero_cadastro = ranked.seq_num
WHERE c.numero_cadastro IS NULL;

ALTER TABLE \`clientes\`
  MODIFY COLUMN \`numero_cadastro\` INT NOT NULL;

SET @idx_exists := (
  SELECT COUNT(*)
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'clientes'
    AND INDEX_NAME = 'uq_clientes_numero_cadastro'
);

SET @sql_add_idx := IF(
  @idx_exists = 0,
  'ALTER TABLE \`clientes\` ADD UNIQUE KEY \`uq_clientes_numero_cadastro\` (\`numero_cadastro\`)',
  'SELECT ''Índice uq_clientes_numero_cadastro já existe'' AS aviso'
);
PREPARE stmt_add_idx FROM @sql_add_idx;
EXECUTE stmt_add_idx;
DEALLOCATE PREPARE stmt_add_idx;

CREATE TABLE IF NOT EXISTS \`clientes_sequencia\` (
  \`id\` TINYINT UNSIGNED NOT NULL,
  \`ultimo_numero\` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO \`clientes_sequencia\` (\`id\`, \`ultimo_numero\`)
SELECT 1, COALESCE(MAX(\`numero_cadastro\`), 0) FROM \`clientes\`
ON DUPLICATE KEY UPDATE
  \`ultimo_numero\` = GREATEST(\`ultimo_numero\`, VALUES(\`ultimo_numero\`));

-- 2. ORDENS DE SERVIÇO: Adicionar coluna numero_os (sem alterar idOs)
SET @os_col_exists := (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'os'
    AND COLUMN_NAME = 'numero_os'
);

SET @sql_add_os_col := IF(
  @os_col_exists = 0,
  'ALTER TABLE \`os\` ADD COLUMN \`numero_os\` INT NULL AFTER \`idOs\`',
  'SELECT ''Coluna numero_os já existe'' AS aviso'
);
PREPARE stmt_add_os_col FROM @sql_add_os_col;
EXECUTE stmt_add_os_col;
DEALLOCATE PREPARE stmt_add_os_col;

UPDATE \`os\` o
INNER JOIN (
  SELECT
    o2.idOs,
    ROW_NUMBER() OVER (
      ORDER BY
        CASE
          WHEN o2.dataInicial IS NULL OR o2.dataInicial = '0000-00-00' THEN '9999-12-31'
          ELSE o2.dataInicial
        END ASC,
        CASE
          WHEN a.data_hora_inicio IS NOT NULL AND DATE(a.data_hora_inicio) = o2.dataInicial
            THEN TIME(a.data_hora_inicio)
          ELSE '23:59:59'
        END ASC,
        o2.idOs ASC
    ) AS seq_os
  FROM \`os\` o2
  LEFT JOIN \`agendamentos\` a ON a.id = o2.agendamento_id
) ranked ON ranked.idOs = o.idOs
SET o.numero_os = ranked.seq_os;

ALTER TABLE \`os\`
  MODIFY COLUMN \`numero_os\` INT NOT NULL;

SET @os_idx_exists := (
  SELECT COUNT(*)
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'os'
    AND INDEX_NAME = 'uq_os_numero_os'
);

SET @sql_add_os_idx := IF(
  @os_idx_exists = 0,
  'ALTER TABLE \`os\` ADD UNIQUE KEY \`uq_os_numero_os\` (\`numero_os\`)',
  'SELECT ''Índice uq_os_numero_os já existe'' AS aviso'
);
PREPARE stmt_add_os_idx FROM @sql_add_os_idx;
EXECUTE stmt_add_os_idx;
DEALLOCATE PREPARE stmt_add_os_idx;

CREATE TABLE IF NOT EXISTS \`os_sequencia\` (
  \`id\` TINYINT UNSIGNED NOT NULL,
  \`ultimo_numero\` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO \`os_sequencia\` (\`id\`, \`ultimo_numero\`)
SELECT 1, COALESCE(MAX(\`numero_os\`), 0) FROM \`os\`
ON DUPLICATE KEY UPDATE
  \`ultimo_numero\` = GREATEST(\`ultimo_numero\`, VALUES(\`ultimo_numero\`));

COMMIT;

-- 3. Triggers BEFORE INSERT para atribuição automática sem duplicidade
DROP TRIGGER IF EXISTS \`trg_clientes_numero_cadastro_bi\`;
DROP TRIGGER IF EXISTS \`trg_os_numero_os_bi\`;

DELIMITER $$
CREATE TRIGGER \`trg_clientes_numero_cadastro_bi\`
BEFORE INSERT ON \`clientes\`
FOR EACH ROW
BEGIN
  DECLARE v_proximo INT;
  IF NEW.\`numero_cadastro\` IS NULL OR NEW.\`numero_cadastro\` <= 0 THEN
    UPDATE \`clientes_sequencia\`
      SET \`ultimo_numero\` = LAST_INSERT_ID(\`ultimo_numero\` + 1)
      WHERE \`id\` = 1;
    SET v_proximo = LAST_INSERT_ID();
    SET NEW.\`numero_cadastro\` = v_proximo;
  ELSE
    UPDATE \`clientes_sequencia\`
      SET \`ultimo_numero\` = GREATEST(\`ultimo_numero\`, NEW.\`numero_cadastro\`)
      WHERE \`id\` = 1;
  END IF;
END$$

CREATE TRIGGER \`trg_os_numero_os_bi\`
BEFORE INSERT ON \`os\`
FOR EACH ROW
BEGIN
  DECLARE v_proximo_os INT;
  IF NEW.\`numero_os\` IS NULL OR NEW.\`numero_os\` <= 0 THEN
    UPDATE \`os_sequencia\`
      SET \`ultimo_numero\` = LAST_INSERT_ID(\`ultimo_numero\` + 1)
      WHERE \`id\` = 1;
    SET v_proximo_os = LAST_INSERT_ID();
    SET NEW.\`numero_os\` = v_proximo_os;
  ELSE
    UPDATE \`os_sequencia\`
      SET \`ultimo_numero\` = GREATEST(\`ultimo_numero\`, NEW.\`numero_os\`)
      WHERE \`id\` = 1;
  END IF;
END$$
DELIMITER ;

-- ============================================================================
-- 4. CONSULTAS DE VALIDAÇÃO (SOMENTE LEITURA)
-- ============================================================================

SELECT
  COUNT(*) AS total_clientes,
  COUNT(numero_cadastro) AS clientes_numerados,
  COUNT(DISTINCT numero_cadastro) AS numeros_unicos,
  MIN(numero_cadastro) AS menor_numero,
  MAX(numero_cadastro) AS maior_numero
FROM \`clientes\`;

SELECT
  COUNT(*) AS total_os,
  COUNT(numero_os) AS os_numeradas,
  COUNT(DISTINCT numero_os) AS numeros_os_unicos,
  MIN(numero_os) AS menor_numero_os,
  MAX(numero_os) AS maior_numero_os
FROM \`os\`;

SELECT COUNT(*) AS os_sem_cliente
FROM \`os\` o
LEFT JOIN \`clientes\` c ON c.idClientes = o.clientes_id
WHERE c.idClientes IS NULL;

SELECT
  o.numero_os AS \`OS Nova\`,
  o.idOs AS \`idOs Original\`,
  o.dataInicial AS \`Data Abertura\`,
  c.numero_cadastro AS \`Nº Cliente\`,
  c.nomeCliente AS \`Cliente\`,
  o.valorTotal AS \`Valor\`
FROM \`os\` o
INNER JOIN \`clientes\` c ON c.idClientes = o.clientes_id
ORDER BY o.numero_os ASC
LIMIT 25;
`;
}

function patchSqlTableFirstIdColumn(
  sql: string,
  tableName: string,
  pkCol: string,
  newCol: string,
  uniqueKeyName: string,
  numberById: Map<number, number>
): { sql: string; patchedRows: number } {
  let result = sql;

  const createHeaderToken = `CREATE TABLE IF NOT EXISTS \`${tableName}\``;
  const blockStart = result.indexOf(createHeaderToken);
  if (blockStart === -1) {
    throw new Error(`Estrutura CREATE TABLE \`${tableName}\` não encontrada no arquivo SQL.`);
  }
  const blockEnd = result.indexOf('ENGINE=', blockStart);
  const tableDdl = result.slice(blockStart, blockEnd);

  if (!tableDdl.includes(`\`${newCol}\``)) {
    const createRe = new RegExp(
      `(CREATE TABLE(?: IF NOT EXISTS)? \`${tableName}\` \\([\\s\\S]*?\`${pkCol}\` int NOT NULL AUTO_INCREMENT,)`
    );
    if (!createRe.test(result)) {
      throw new Error(`Coluna \`${pkCol}\` não encontrada em \`${tableName}\`.`);
    }
    result = result.replace(createRe, `$1\n  \`${newCol}\` int NOT NULL,`);

    const pkRe = new RegExp(`(PRIMARY KEY \\(\`${pkCol}\`\\),)`);
    if (!pkRe.test(result)) {
      throw new Error(`PRIMARY KEY (\`${pkCol}\`) não encontrada na tabela \`${tableName}\`.`);
    }
    result = result.replace(
      pkRe,
      `$1\n  UNIQUE KEY \`${uniqueKeyName}\` (\`${newCol}\`),`
    );
  }

  const headerRe = new RegExp(`INSERT INTO \`${tableName}\` \\(([^)]+)\\) VALUES(\\s*)`, 'g');
  const chunks: string[] = [];
  let cursor = 0;
  let patchedRows = 0;
  let match: RegExpExecArray | null;

  while ((match = headerRe.exec(result)) !== null) {
    const colList = match[1];
    if (colList.includes(`\`${newCol}\``)) {
      continue;
    }

    const updatedColList = colList.replace(`\`${pkCol}\``, `\`${pkCol}\`, \`${newCol}\``);
    chunks.push(result.slice(cursor, match.index));
    chunks.push(`INSERT INTO \`${tableName}\` (${updatedColList}) VALUES${match[2]}`);

    let i = headerRe.lastIndex;
    const n = result.length;

    while (i < n) {
      const wsStart = i;
      while (
        i < n &&
        (result[i] === ' ' ||
          result[i] === '\t' ||
          result[i] === '\r' ||
          result[i] === '\n' ||
          result[i] === ',')
      ) {
        i++;
      }
      chunks.push(result.slice(wsStart, i));

      if (i >= n || result[i] === ';') {
        if (result[i] === ';') {
          chunks.push(';');
          i++;
        }
        break;
      }

      if (result[i] !== '(') {
        throw new Error(`Esperado '(' em INSERT INTO ${tableName} na posição ${i}.`);
      }

      const tupleStart = i;
      i++; // skip '('
      while (i < n && (result[i] === ' ' || result[i] === '\t')) i++;
      const idStart = i;
      while (i < n && result[i] >= '0' && result[i] <= '9') i++;
      const idVal = Number.parseInt(result.slice(idStart, i), 10);
      const assignedNum = numberById.get(idVal);
      if (assignedNum === undefined) {
        throw new Error(`Número sequencial não encontrado para ${pkCol}=${idVal}.`);
      }

      chunks.push(result.slice(tupleStart, i));
      chunks.push(`, ${assignedNum}`);
      patchedRows++;

      const restStart = i;
      let inString = false;
      while (i < n) {
        const ch = result[i];
        if (inString) {
          if (ch === '\\') {
            i += 2;
            continue;
          }
          if (ch === "'") {
            if (result[i + 1] === "'") {
              i += 2;
              continue;
            }
            inString = false;
          }
          i++;
        } else {
          if (ch === "'") {
            inString = true;
            i++;
          } else if (ch === ')') {
            i++;
            break;
          } else {
            i++;
          }
        }
      }
      chunks.push(result.slice(restStart, i));
    }

    cursor = i;
    headerRe.lastIndex = i;
  }

  chunks.push(result.slice(cursor));
  result = chunks.join('');

  if (patchedRows !== numberById.size) {
    throw new Error(
      `Falha de integridade em ${tableName}: ${patchedRows} linhas atualizadas, esperado ${numberById.size}.`
    );
  }

  return { sql: result, patchedRows };
}

/**
 * Surgically updates the original phpMyAdmin SQL dump in-memory to add `numero_cadastro`
 * on `clientes` AND `numero_os` on `os`, plus sequence tables and triggers,
 * leaving every other table, FK, row, ID, and string byte-for-byte untouched.
 */
export function generateUpdatedMysqlDump(
  originalSql: string,
  numeroById: Map<number, number>,
  maxNumero: number,
  osNumeroById?: Map<number, number>,
  maxNumeroOs?: number
): { updatedSql: string; patchedRows: number; patchedOsRows: number } {
  const cliPatched = patchSqlTableFirstIdColumn(
    originalSql,
    'clientes',
    'idClientes',
    'numero_cadastro',
    'uq_clientes_numero_cadastro',
    numeroById
  );

  let result = cliPatched.sql;
  let patchedOsRows = 0;

  if (osNumeroById && osNumeroById.size > 0) {
    const osPatched = patchSqlTableFirstIdColumn(
      result,
      'os',
      'idOs',
      'numero_os',
      'uq_os_numero_os',
      osNumeroById
    );
    result = osPatched.sql;
    patchedOsRows = osPatched.patchedRows;
  }

  const resolvedMaxOs = maxNumeroOs ?? osNumeroById?.size ?? 0;

  // Append monotonic sequence tables & BEFORE INSERT triggers before final COMMIT;
  const sequenceBlock = `
-- --------------------------------------------------------
-- Sequência monotônica de clientes e ordens de serviço
-- --------------------------------------------------------

CREATE TABLE IF NOT EXISTS \`clientes_sequencia\` (
  \`id\` tinyint UNSIGNED NOT NULL,
  \`ultimo_numero\` int NOT NULL DEFAULT '0',
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO \`clientes_sequencia\` (\`id\`, \`ultimo_numero\`) VALUES (1, ${Math.floor(maxNumero)})
ON DUPLICATE KEY UPDATE \`ultimo_numero\` = GREATEST(\`ultimo_numero\`, VALUES(\`ultimo_numero\`));

CREATE TABLE IF NOT EXISTS \`os_sequencia\` (
  \`id\` tinyint UNSIGNED NOT NULL,
  \`ultimo_numero\` int NOT NULL DEFAULT '0',
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO \`os_sequencia\` (\`id\`, \`ultimo_numero\`) VALUES (1, ${Math.floor(resolvedMaxOs)})
ON DUPLICATE KEY UPDATE \`ultimo_numero\` = GREATEST(\`ultimo_numero\`, VALUES(\`ultimo_numero\`));

DROP TRIGGER IF EXISTS \`trg_clientes_numero_cadastro_bi\`;
DROP TRIGGER IF EXISTS \`trg_os_numero_os_bi\`;
DELIMITER $$
CREATE TRIGGER \`trg_clientes_numero_cadastro_bi\`
BEFORE INSERT ON \`clientes\`
FOR EACH ROW
BEGIN
  IF NEW.\`numero_cadastro\` IS NULL OR NEW.\`numero_cadastro\` <= 0 THEN
    UPDATE \`clientes_sequencia\`
      SET \`ultimo_numero\` = LAST_INSERT_ID(\`ultimo_numero\` + 1)
      WHERE \`id\` = 1;
    SET NEW.\`numero_cadastro\` = LAST_INSERT_ID();
  ELSE
    UPDATE \`clientes_sequencia\`
      SET \`ultimo_numero\` = GREATEST(\`ultimo_numero\`, NEW.\`numero_cadastro\`)
      WHERE \`id\` = 1;
  END IF;
END$$

CREATE TRIGGER \`trg_os_numero_os_bi\`
BEFORE INSERT ON \`os\`
FOR EACH ROW
BEGIN
  IF NEW.\`numero_os\` IS NULL OR NEW.\`numero_os\` <= 0 THEN
    UPDATE \`os_sequencia\`
      SET \`ultimo_numero\` = LAST_INSERT_ID(\`ultimo_numero\` + 1)
      WHERE \`id\` = 1;
    SET NEW.\`numero_os\` = LAST_INSERT_ID();
  ELSE
    UPDATE \`os_sequencia\`
      SET \`ultimo_numero\` = GREATEST(\`ultimo_numero\`, NEW.\`numero_os\`)
      WHERE \`id\` = 1;
  END IF;
END$$
DELIMITER ;

COMMIT;`;

  const lastCommitIdx = result.lastIndexOf('COMMIT;');
  if (lastCommitIdx !== -1) {
    result =
      result.slice(0, lastCommitIdx) +
      sequenceBlock +
      result.slice(lastCommitIdx + 'COMMIT;'.length);
  } else {
    result += '\n' + sequenceBlock + '\n';
  }

  return { updatedSql: result, patchedRows: cliPatched.patchedRows, patchedOsRows };
}
