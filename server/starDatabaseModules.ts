import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

function cleanStr(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\0<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanMultiline(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\0<>]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}

function safeNum(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(String(val ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function safeDate(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const s = val.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s === '0000-00-00') return null;
  return s;
}

function safeDateTime(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const s = val.trim().replace('T', ' ');
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(s)) {
    return s.length === 16 ? `${s}:00` : s;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return `${s} 09:00:00`;
  }
  return null;
}

function nowDateTimeSQL(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function normSearch(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function cleanSafeWebUrl(val: unknown, max: number, fieldLabel: string): string {
  const s = cleanStr(val, max);
  if (!s) return '';
  if (/^(?:javascript|data|vbscript):/i.test(s)) {
    throw new Error(`URL inválida em ${fieldLabel}.`);
  }
  const normalized = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(normalized);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error(`Protocolo inválido em ${fieldLabel}.`);
    }
    return u.toString().slice(0, max);
  } catch {
    throw new Error(`Informe um endereço web válido em ${fieldLabel} (ex.: https://...).`);
  }
}

function addMinutesDateTime(
  dateIso: string,
  timeStr: string,
  addMinutes = 60
): { inicio: string; fim: string } | null {
  const dm = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dm) return null;
  const tm = (timeStr || '09:00').trim().match(/^(\d{1,2}):(\d{2})$/);
  const hh = tm ? Math.min(23, Math.max(0, Number(tm[1]))) : 9;
  const mm = tm ? Math.min(59, Math.max(0, Number(tm[2]))) : 0;

  const startUtc = new Date(
    Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), hh, mm, 0)
  );
  const endUtc = new Date(startUtc.getTime() + Math.max(15, addMinutes) * 60 * 1000);
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate()
    ).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(
      d.getUTCMinutes()
    ).padStart(2, '0')}:00`;
  return { inicio: fmt(startUtc), fim: fmt(endUtc) };
}

function diffDaysFromToday(isoDate: string): number | null {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const targetUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round((targetUtc - todayUtc) / 86400000);
}

function addMonthsToIso(isoDate: string, months: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m || months === 0) return isoDate;
  const y = Number(m[1]);
  const mon = Number(m[2]) - 1;
  const d = Number(m[3]);
  const targetMonthTotal = mon + months;
  const targetYear = y + Math.floor(targetMonthTotal / 12);
  const targetMonth = ((targetMonthTotal % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function parseSqlDateTimeToMs(sqlDt: string | null | undefined): number | null {
  if (!sqlDt) return null;
  const m = String(sqlDt)
    .trim()
    .replace('T', ' ')
    .match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  return Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6] ?? 0)
  );
}

export interface AgendamentoConflictItem {
  id: number;
  clienteNome: string;
  servicoNome: string;
  veiculo: string;
  placa: string;
  data_hora_inicio: string;
  data_hora_fim: string | null;
  status: string;
}

export class AgendamentoConflictError extends Error {
  public readonly conflicts: AgendamentoConflictItem[];

  constructor(message: string, conflicts: AgendamentoConflictItem[]) {
    super(message);
    this.name = 'AgendamentoConflictError';
    this.conflicts = conflicts;
  }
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

export class StarStudioModules {
  private readonly getDb: () => DatabaseSync;

  constructor(getDb: () => DatabaseSync) {
    this.getDb = getDb;
  }

  /* ========================= LOOKUP OPTIONS ========================= */
  public getLookupOptions() {
    const db = this.getDb();
    const clientes = db
      .prepare(`
        SELECT idClientes, numero_cadastro, nomeCliente, telefone, celular, documento, email
        FROM clientes
        ORDER BY numero_cadastro ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const carros = db
      .prepare(`
        SELECT idCarros, idClientes, carro, placa, montadora, cor, anoModelo, tipo, bancoCouro, status
        FROM carros
        ORDER BY idCarros DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const servicos = db
      .prepare(`
        SELECT idServicos, nome, descricao, preco, preco_pix, categoria, duracao_min, ativo, manutencao_obrigatoria, intervalos_meses, tags
        FROM servicos
        ORDER BY nome COLLATE NOCASE ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const produtos = db
      .prepare(`
        SELECT idProdutos, descricao, unidade, precoVenda, estoque
        FROM produtos
        ORDER BY descricao COLLATE NOCASE ASC
      `)
      .all() as Array<Record<string, unknown>>;

    return {
      clientes: clientes.map((c) => ({
        idClientes: Number(c.idClientes),
        numero_cadastro: Number(c.numero_cadastro),
        nomeCliente: String(c.nomeCliente ?? ''),
        telefone: String(c.celular || c.telefone || '').trim(),
        documento: String(c.documento ?? ''),
        email: String(c.email ?? ''),
      })),
      carros: carros.map((v) => ({
        idCarros: Number(v.idCarros),
        idClientes: Number(v.idClientes),
        carro: String(v.carro ?? ''),
        placa: String(v.placa ?? ''),
        montadora: String(v.montadora ?? ''),
        cor: String(v.cor ?? ''),
        anoModelo: String(v.anoModelo ?? ''),
        tipo: String(v.tipo ?? ''),
        bancoCouro: String(v.bancoCouro || 'Não'),
        status: String(v.status || 'Ativo'),
      })),
      servicos: servicos.map((s) => {
        const preco = Number(s.preco ?? 0);
        const rawPix = s.preco_pix !== null && s.preco_pix !== undefined ? Number(s.preco_pix) : null;
        return {
          idServicos: Number(s.idServicos),
          nome: String(s.nome ?? ''),
          descricao: String(s.descricao ?? ''),
          preco,
          preco_pix: rawPix !== null && Number.isFinite(rawPix) ? rawPix : Number((preco * 0.9).toFixed(2)),
          categoria: String(s.categoria || s.tags || 'Lavagem').trim() || 'Lavagem',
          duracao_min: Math.max(10, Math.trunc(Number(s.duracao_min ?? 60) || 60)),
          ativo: Number(s.ativo ?? 1) === 1,
          manutencao_obrigatoria: Number(s.manutencao_obrigatoria ?? 0) === 1,
          intervalos_meses: String(s.intervalos_meses ?? ''),
        };
      }),
      produtos: produtos.map((p) => ({
        idProdutos: Number(p.idProdutos),
        descricao: String(p.descricao ?? ''),
        unidade: String(p.unidade ?? 'UNID'),
        precoVenda: Number(p.precoVenda ?? 0),
        estoque: Number(p.estoque ?? 0),
      })),
    };
  }

  /* ========================= DASHBOARD (INÍCIO) ========================= */
  public getDashboardData() {
    const db = this.getDb();

    const cnt = (sql: string): number =>
      Number(((db.prepare(sql).get() as Record<string, unknown> | undefined)?.cnt) ?? 0);

    const clientesTotal = cnt('SELECT COUNT(*) AS cnt FROM clientes');
    const veiculosTotal = cnt('SELECT COUNT(*) AS cnt FROM carros');
    const produtosTotal = cnt('SELECT COUNT(*) AS cnt FROM produtos');
    const produtosEstoqueBaixo = cnt(
      'SELECT COUNT(*) AS cnt FROM produtos WHERE estoque <= estoqueMinimo'
    );
    const servicosTotal = cnt('SELECT COUNT(*) AS cnt FROM servicos');
    const agendamentosTotal = cnt('SELECT COUNT(*) AS cnt FROM agendamentos');
    const agendamentosAtivos = cnt(
      "SELECT COUNT(*) AS cnt FROM agendamentos WHERE LOWER(status) IN ('pendente','confirmado')"
    );
    const orcamentosTotal = cnt('SELECT COUNT(*) AS cnt FROM orcamentos');
    const orcamentosPendentes = cnt(
      "SELECT COUNT(*) AS cnt FROM orcamentos WHERE LOWER(status) = 'pendente'"
    );
    const orcamentosAprovados = cnt(
      "SELECT COUNT(*) AS cnt FROM orcamentos WHERE LOWER(status) = 'aprovado'"
    );

    const osStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN LOWER(COALESCE(status,'')) = 'faturado' THEN 1 ELSE 0 END) AS faturadas,
          SUM(CASE WHEN LOWER(COALESCE(status,'')) = 'cancelado' THEN 1 ELSE 0 END) AS canceladas,
          SUM(CASE WHEN LOWER(COALESCE(status,'')) NOT IN ('faturado','cancelado','finalizado') THEN 1 ELSE 0 END) AS abertas,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(status,'')) <> 'cancelado' THEN valorTotal ELSE 0 END), 0) AS valorTotalOs
        FROM os
      `)
      .get() as Record<string, unknown>;

    const lancStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN LOWER(tipo) = 'receita' AND baixado = 1 THEN CASE WHEN valor_desconto > 0 THEN valor_desconto ELSE valor END ELSE 0 END), 0) AS receitasPagas,
          COALESCE(SUM(CASE WHEN LOWER(tipo) = 'despesa' AND baixado = 1 THEN CASE WHEN valor_desconto > 0 THEN valor_desconto ELSE valor END ELSE 0 END), 0) AS despesasPagas,
          COALESCE(SUM(CASE WHEN LOWER(tipo) = 'receita' AND baixado = 0 THEN CASE WHEN valor_desconto > 0 THEN valor_desconto ELSE valor END ELSE 0 END), 0) AS receitasAbertas,
          COALESCE(SUM(CASE WHEN LOWER(tipo) = 'despesa' AND baixado = 0 THEN CASE WHEN valor_desconto > 0 THEN valor_desconto ELSE valor END ELSE 0 END), 0) AS despesasAbertas,
          SUM(CASE WHEN baixado = 0 THEN 1 ELSE 0 END) AS qtdAbertos
        FROM lancamentos
      `)
      .get() as Record<string, unknown>;

    const seqRow = db
      .prepare('SELECT ultimo_numero FROM clientes_sequencia WHERE id = 1')
      .get() as { ultimo_numero: number } | undefined;

    const osSeqRow = db
      .prepare('SELECT ultimo_numero FROM os_sequencia WHERE id = 1')
      .get() as { ultimo_numero: number } | undefined;

    const paymentBreakdown = db
      .prepare(`
        SELECT
          COALESCE(NULLIF(TRIM(forma_pgto), ''), 'Não informado') AS forma,
          COUNT(*) AS qtd,
          COALESCE(SUM(CASE WHEN valor_desconto > 0 THEN valor_desconto ELSE valor END), 0) AS total
        FROM lancamentos
        WHERE LOWER(tipo) = 'receita' AND baixado = 1
        GROUP BY forma
        ORDER BY total DESC
      `)
      .all() as Array<{ forma: string; qtd: number; total: number }>;

    // Monthly revenue from OS / lancamentos (last 12 active months)
    const monthlyRaw = db
      .prepare(`
        SELECT
          SUBSTR(COALESCE(data_pagamento, data_vencimento), 1, 7) AS ym,
          COALESCE(SUM(CASE WHEN LOWER(tipo) = 'receita' THEN CASE WHEN valor_desconto > 0 THEN valor_desconto ELSE valor END ELSE 0 END), 0) AS receitas,
          COALESCE(SUM(CASE WHEN LOWER(tipo) = 'despesa' THEN CASE WHEN valor_desconto > 0 THEN valor_desconto ELSE valor END ELSE 0 END), 0) AS despesas,
          COUNT(*) AS qtd
        FROM lancamentos
        WHERE LENGTH(COALESCE(data_pagamento, data_vencimento)) >= 7
        GROUP BY ym
        ORDER BY ym DESC
        LIMIT 12
      `)
      .all() as Array<{ ym: string; receitas: number; despesas: number; qtd: number }>;

    const recentOs = db
      .prepare(`
        SELECT
          o.idOs,
          o.numero_os,
          o.dataInicial,
          o.status,
          o.faturado,
          o.valorTotal,
          o.clientes_id,
          c.numero_cadastro,
          c.nomeCliente,
          COALESCE(NULLIF(car.carro, ''), NULLIF(c.veiculo, ''), '') AS veiculo,
          COALESCE(NULLIF(car.placa, ''), NULLIF(c.placa, ''), '') AS placa
        FROM os o
        INNER JOIN clientes c ON c.idClientes = o.clientes_id
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        ORDER BY COALESCE(o.dataInicial, '0000-00-00') DESC, o.numero_os DESC, o.idOs DESC
        LIMIT 8
      `)
      .all() as Array<Record<string, unknown>>;

    const recentAgendamentos = db
      .prepare(`
        SELECT
          a.id,
          a.cliente_id,
          a.servico_id,
          a.carro_id,
          a.data_hora_inicio,
          a.data_hora_fim,
          a.status,
          a.observacoes,
          c.numero_cadastro,
          c.nomeCliente,
          s.nome AS servicoNome,
          car.carro AS veiculo,
          car.placa AS placa
        FROM agendamentos a
        LEFT JOIN clientes c ON c.idClientes = a.cliente_id
        LEFT JOIN servicos s ON s.idServicos = a.servico_id
        LEFT JOIN carros car ON car.idCarros = a.carro_id
        ORDER BY a.data_hora_inicio DESC, a.id DESC
        LIMIT 6
      `)
      .all() as Array<Record<string, unknown>>;

    const topServices = db
      .prepare(`
        SELECT
          COALESCE(NULLIF(TRIM(s.nome), ''), NULLIF(TRIM(so.servico), ''), 'Serviço #' || so.servicos_id) AS nome,
          COUNT(*) AS qtd,
          COALESCE(SUM(CASE WHEN so.subTotal > 0 THEN so.subTotal ELSE so.preco * so.quantidade END), 0) AS total
        FROM servicos_os so
        LEFT JOIN servicos s ON s.idServicos = so.servicos_id
        GROUP BY nome
        ORDER BY qtd DESC, total DESC
        LIMIT 6
      `)
      .all() as Array<{ nome: string; qtd: number; total: number }>;

    const lowStockProducts = db
      .prepare(`
        SELECT idProdutos, descricao, unidade, estoque, estoqueMinimo, precoVenda
        FROM produtos
        WHERE estoque <= estoqueMinimo
        ORDER BY (estoque - estoqueMinimo) ASC, descricao ASC
        LIMIT 6
      `)
      .all() as Array<Record<string, unknown>>;

    const maintenances = db
      .prepare(`
        SELECT
          o.idOs,
          o.numero_os,
          o.proxima_data_manutencao,
          o.clientes_id,
          c.numero_cadastro,
          c.nomeCliente,
          COALESCE(NULLIF(car.carro, ''), NULLIF(c.veiculo, ''), '') AS veiculo,
          COALESCE(NULLIF(car.placa, ''), NULLIF(c.placa, ''), '') AS placa
        FROM os o
        INNER JOIN clientes c ON c.idClientes = o.clientes_id
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        WHERE o.proxima_data_manutencao IS NOT NULL AND o.proxima_data_manutencao <> '' AND CAST(SUBSTR(o.proxima_data_manutencao, 1, 4) AS INTEGER) >= 2000
        ORDER BY o.proxima_data_manutencao DESC, o.numero_os DESC
        LIMIT 6
      `)
      .all() as Array<Record<string, unknown>>;

    const emitente = db
      .prepare('SELECT * FROM emitente LIMIT 1')
      .get() as Record<string, unknown> | undefined;

    const custoInsumosRow = db
      .prepare(`
        SELECT COALESCE(SUM(po.subTotal), 0) AS custoInsumos
        FROM produtos_os po
        INNER JOIN os o ON o.idOs = po.os_id
        WHERE LOWER(COALESCE(o.status, '')) <> 'cancelado'
      `)
      .get() as { custoInsumos: number } | undefined;

    const custoInsumosOs = Number(custoInsumosRow?.custoInsumos ?? 0);
    const valorTotalOsNum = Number(osStats.valorTotalOs ?? 0);
    const lucroEstimadoOs = Number((valorTotalOsNum - custoInsumosOs).toFixed(2));

    // Pending quotes expiring soon (<= 3 days) or recently expired
    const expiringQuotesRaw = db
      .prepare(`
        SELECT
          q.idOrcamento, q.numero_orcamento, q.public_token, q.cliente_nome, q.cliente_telefone,
          q.veiculo_modelo, q.veiculo_placa, q.data_validade, q.valor_total,
          c.nomeCliente AS cliNomeAtual, c.celular AS cliCelular, c.telefone AS cliTelefone
        FROM orcamentos q
        LEFT JOIN clientes c ON c.idClientes = q.clientes_id
        WHERE LOWER(q.status) = 'pendente'
          AND q.data_validade IS NOT NULL
          AND q.data_validade <> ''
          AND julianday(q.data_validade) - julianday(date('now', 'localtime')) <= 3
        ORDER BY q.data_validade ASC, q.numero_orcamento DESC
        LIMIT 8
      `)
      .all() as Array<Record<string, unknown>>;

    const expiringQuotes = expiringQuotesRaw.map((q) => {
      const validade = String(q.data_validade || '');
      const diasParaVencer = diffDaysFromToday(validade) ?? 0;
      return {
        idOrcamento: Number(q.idOrcamento),
        numero_orcamento: Number(q.numero_orcamento ?? q.idOrcamento),
        public_token: String(q.public_token ?? ''),
        cliente_nome: String(q.cliNomeAtual || q.cliente_nome || ''),
        cliente_telefone: String(q.cliente_telefone || q.cliCelular || q.cliTelefone || '').trim(),
        veiculo_modelo: String(q.veiculo_modelo || ''),
        veiculo_placa: String(q.veiculo_placa || ''),
        data_validade: validade,
        valor_total: Number(q.valor_total ?? 0),
        diasParaVencer,
      };
    });

    // CRM Post-sale & Recurring Return Follow-ups
    const crmRaw = db
      .prepare(`
        SELECT
          c.idClientes, c.numero_cadastro, c.nomeCliente,
          COALESCE(NULLIF(TRIM(c.celular), ''), NULLIF(TRIM(c.telefone), ''), '') AS telefone,
          o.idOs, o.numero_os, o.dataInicial, o.proxima_data_manutencao, o.idCarros,
          COALESCE(NULLIF(car.carro, ''), NULLIF(c.veiculo, ''), '') AS veiculo,
          COALESCE(NULLIF(car.placa, ''), NULLIF(c.placa, ''), '') AS placa
        FROM clientes c
        INNER JOIN os o ON o.idOs = (
          SELECT o2.idOs
          FROM os o2
          WHERE o2.clientes_id = c.idClientes
            AND LOWER(COALESCE(o2.status, '')) <> 'cancelado'
          ORDER BY COALESCE(o2.dataInicial, '0000-00-00') DESC, o2.idOs DESC
          LIMIT 1
        )
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        WHERE NOT EXISTS (
          SELECT 1 FROM agendamentos a
          WHERE a.cliente_id = c.idClientes
            AND LOWER(a.status) IN ('pendente', 'confirmado')
        )
        ORDER BY
          CASE WHEN o.proxima_data_manutencao IS NOT NULL AND o.proxima_data_manutencao <> '' THEN 0 ELSE 1 END,
          o.proxima_data_manutencao ASC,
          o.dataInicial ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const crmFollowUps: Array<{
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
    }> = [];

    for (const r of crmRaw) {
      const lastDate = r.dataInicial ? String(r.dataInicial) : '';
      const rawNextMaint = r.proxima_data_manutencao ? String(r.proxima_data_manutencao) : '';
      const nextMaint =
        /^\d{4}-\d{2}-\d{2}/.test(rawNextMaint) && Number(rawNextMaint.slice(0, 4)) >= 2000
          ? rawNextMaint
          : null;
      const daysSinceLast = lastDate ? Math.max(0, -(diffDaysFromToday(lastDate) ?? 0)) : 0;
      const daysToMaint = nextMaint ? diffDaysFromToday(nextMaint) : null;

      let motivo = '';
      if (daysToMaint !== null && daysToMaint <= 15) {
        motivo =
          daysToMaint < 0
            ? `Manutenção vencida há ${Math.abs(daysToMaint)} dia(s)`
            : daysToMaint === 0
              ? 'Manutenção vence hoje'
              : `Manutenção em ${daysToMaint} dia(s)`;
      } else if (daysSinceLast >= 90) {
        motivo = `${daysSinceLast} dias desde a última OS`;
      }

      if (!motivo) continue;
      crmFollowUps.push({
        clientes_id: Number(r.idClientes),
        numero_cadastro: Number(r.numero_cadastro),
        nomeCliente: String(r.nomeCliente ?? ''),
        telefone: String(r.telefone ?? '').trim(),
        idCarros: Number(r.idCarros ?? 0) > 0 ? Number(r.idCarros) : null,
        veiculo: String(r.veiculo ?? ''),
        placa: String(r.placa ?? ''),
        ultimaOsNumero: Number(r.numero_os ?? r.idOs),
        ultimaOsData: lastDate,
        proximaManutencao: nextMaint,
        diasSemRetorno: daysSinceLast,
        motivo,
      });
      if (crmFollowUps.length >= 8) break;
    }

    const receitasPagas = Number(lancStats.receitasPagas ?? 0);
    const despesasPagas = Number(lancStats.despesasPagas ?? 0);

    return {
      counts: {
        clientes: clientesTotal,
        proximoNumeroCadastro: (seqRow?.ultimo_numero ?? clientesTotal) + 1,
        veiculos: veiculosTotal,
        produtos: produtosTotal,
        produtosEstoqueBaixo,
        servicos: servicosTotal,
        agendamentos: agendamentosTotal,
        agendamentosAtivos,
        osTotal: Number(osStats.total ?? 0),
        proximoNumeroOs: (osSeqRow?.ultimo_numero ?? Number(osStats.total ?? 0)) + 1,
        osFaturadas: Number(osStats.faturadas ?? 0),
        osAbertas: Number(osStats.abertas ?? 0),
        osCanceladas: Number(osStats.canceladas ?? 0),
        lancamentos: Number(lancStats.total ?? 0),
        lancamentosAbertos: Number(lancStats.qtdAbertos ?? 0),
        orcamentos: orcamentosTotal,
        orcamentosPendentes,
        orcamentosAprovados,
      },
      finance: {
        receitasPagas,
        despesasPagas,
        saldoRealizado: receitasPagas - despesasPagas,
        receitasAbertas: Number(lancStats.receitasAbertas ?? 0),
        despesasAbertas: Number(lancStats.despesasAbertas ?? 0),
        valorTotalOs: valorTotalOsNum,
        custoInsumosOs,
        lucroEstimadoOs,
      },
      paymentBreakdown: paymentBreakdown.map((p) => ({
        forma: String(p.forma),
        qtd: Number(p.qtd),
        total: Number(p.total),
      })),
      monthlySeries: [...monthlyRaw].reverse().map((m) => ({
        ym: String(m.ym),
        receitas: Number(m.receitas),
        despesas: Number(m.despesas),
        qtd: Number(m.qtd),
      })),
      recentOs: recentOs.map((o) => ({
        idOs: Number(o.idOs),
        numero_os: Number(o.numero_os ?? o.idOs),
        dataInicial: o.dataInicial ? String(o.dataInicial) : null,
        status: String(o.status ?? ''),
        faturado: Number(o.faturado) === 1,
        valorTotal: Number(o.valorTotal ?? 0),
        clientes_id: Number(o.clientes_id),
        numero_cadastro: Number(o.numero_cadastro),
        nomeCliente: String(o.nomeCliente ?? ''),
        veiculo: String(o.veiculo ?? ''),
        placa: String(o.placa ?? ''),
      })),
      recentAgendamentos: recentAgendamentos.map((a) => ({
        id: Number(a.id),
        cliente_id: Number(a.cliente_id),
        numero_cadastro: a.numero_cadastro !== null ? Number(a.numero_cadastro) : null,
        nomeCliente: String(a.nomeCliente ?? `Cliente #${a.cliente_id}`),
        servicoNome: String(a.servicoNome ?? `Serviço #${a.servico_id}`),
        veiculo: String(a.veiculo ?? ''),
        placa: String(a.placa ?? ''),
        data_hora_inicio: a.data_hora_inicio ? String(a.data_hora_inicio) : null,
        data_hora_fim: a.data_hora_fim ? String(a.data_hora_fim) : null,
        status: String(a.status ?? 'pendente'),
        observacoes: String(a.observacoes ?? ''),
      })),
      topServices: topServices.map((s) => ({
        nome: String(s.nome),
        qtd: Number(s.qtd),
        total: Number(s.total),
      })),
      lowStockProducts: lowStockProducts.map((p) => ({
        idProdutos: Number(p.idProdutos),
        descricao: String(p.descricao ?? ''),
        unidade: String(p.unidade ?? 'UNID'),
        estoque: Number(p.estoque ?? 0),
        estoqueMinimo: Number(p.estoqueMinimo ?? 0),
        precoVenda: Number(p.precoVenda ?? 0),
      })),
      maintenances: maintenances.map((m) => ({
        idOs: Number(m.idOs),
        numero_os: Number(m.numero_os ?? m.idOs),
        proximaData: String(m.proxima_data_manutencao ?? ''),
        clientes_id: Number(m.clientes_id),
        numero_cadastro: Number(m.numero_cadastro),
        nomeCliente: String(m.nomeCliente ?? ''),
        veiculo: String(m.veiculo ?? ''),
        placa: String(m.placa ?? ''),
      })),
      emitente: emitente
        ? {
            nome: String(emitente.nome ?? ''),
            nomeFantasia: String(emitente.nome_fantasia ?? ''),
            cnpj: String(emitente.cnpj ?? ''),
            cidade: String(emitente.cidade ?? ''),
            uf: String(emitente.uf ?? ''),
          }
        : null,
      expiringQuotes,
      crmFollowUps,
    };
  }

  /* ========================= VEÍCULOS (carros) ========================= */
  public listVehicles(params: {
    search?: string;
    tipo?: string;
    bancoCouro?: string;
    status?: string;
    sort?: string;
    dir?: string;
  }) {
    const db = this.getDb();

    const sortCol = (() => {
      switch (params.sort) {
        case 'placa':
          return 'car.placa COLLATE NOCASE';
        case 'carro':
          return 'car.carro COLLATE NOCASE';
        case 'cliente':
          return 'COALESCE(c.nomeCliente, car.nome_cliente) COLLATE NOCASE';
        case 'os':
          return 'osCount';
        case 'ano':
          return 'car.anoModelo';
        case 'id':
        default:
          return 'car.idCarros';
      }
    })();
    const sortDir = params.dir === 'asc' ? 'ASC' : 'DESC';

    const rows = db
      .prepare(`
        SELECT
          car.*,
          c.numero_cadastro,
          c.nomeCliente AS clienteNomeAtual,
          c.celular AS clienteCelular,
          c.telefone AS clienteTelefone,
          (SELECT COUNT(*) FROM os o WHERE o.idCarros = car.idCarros) AS osCount,
          (SELECT MAX(o.dataInicial) FROM os o WHERE o.idCarros = car.idCarros) AS lastOsDate
        FROM carros car
        LEFT JOIN clientes c ON c.idClientes = car.idClientes
        ORDER BY ${sortCol} ${sortDir}, car.idCarros DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const all = rows.map((r) => ({
      idCarros: Number(r.idCarros),
      idClientes: Number(r.idClientes),
      clienteNumeroCadastro: r.numero_cadastro !== null ? Number(r.numero_cadastro) : null,
      nome_cliente: String(r.clienteNomeAtual || r.nome_cliente || ''),
      clienteTelefone: String(r.clienteCelular || r.clienteTelefone || '').trim(),
      carro: String(r.carro ?? ''),
      placa: String(r.placa ?? ''),
      montadora: String(r.montadora ?? ''),
      anoFabricacao: String(r.anoFabricacao ?? ''),
      anoModelo: String(r.anoModelo ?? ''),
      cor: String(r.cor ?? ''),
      tipo: String(r.tipo ?? 'Carro'),
      chassi: String(r.chassi ?? ''),
      municipio: String(r.municipio ?? ''),
      uf: String(r.uf ?? ''),
      status: String(r.status || 'Ativo'),
      bancoCouro: String(r.bancoCouro || 'Não'),
      dataCadastro: r.dataCadastro ? String(r.dataCadastro) : null,
      dataAlteracao: r.dataAlteracao ? String(r.dataAlteracao) : null,
      osCount: Number(r.osCount ?? 0),
      lastOsDate: r.lastOsDate ? String(r.lastOsDate) : null,
    }));

    const isInactiveVehicle = (s: string) => s.trim().toLowerCase() === 'inativo';

    const metrics = {
      total: all.length,
      carros: all.filter((v) => v.tipo.toLowerCase() === 'carro').length,
      motos: all.filter((v) => v.tipo.toLowerCase() === 'moto').length,
      outros: all.filter((v) => !['carro', 'moto'].includes(v.tipo.toLowerCase())).length,
      comCouro: all.filter((v) => v.bancoCouro.toLowerCase() === 'sim').length,
      comOs: all.filter((v) => v.osCount > 0).length,
      ativos: all.filter((v) => !isInactiveVehicle(v.status)).length,
      inativos: all.filter((v) => isInactiveVehicle(v.status)).length,
    };

    const q = normSearch(params.search || '');
    const qAlnum = (params.search || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    const tipoFilter = (params.tipo || 'todos').toLowerCase();
    const couroFilter = (params.bancoCouro || 'todos').toLowerCase();
    const statusFilter = (params.status || 'todos').toLowerCase();

    const filtered = all.filter((v) => {
      if (tipoFilter !== 'todos' && v.tipo.toLowerCase() !== tipoFilter) return false;
      if (couroFilter === 'sim' && v.bancoCouro.toLowerCase() !== 'sim') return false;
      if (couroFilter === 'nao' && v.bancoCouro.toLowerCase() === 'sim') return false;
      if (statusFilter === 'ativo' && isInactiveVehicle(v.status)) return false;
      if (statusFilter === 'inativo' && !isInactiveVehicle(v.status)) return false;
      if (!q) return true;
      const plateClean = v.placa.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      return (
        normSearch(v.carro).includes(q) ||
        normSearch(v.montadora).includes(q) ||
        normSearch(v.nome_cliente).includes(q) ||
        normSearch(v.cor).includes(q) ||
        normSearch(v.chassi).includes(q) ||
        normSearch(v.municipio).includes(q) ||
        v.placa.toLowerCase().includes(q) ||
        (qAlnum.length >= 2 && plateClean.includes(qAlnum)) ||
        String(v.idCarros) === q ||
        (v.clienteNumeroCadastro !== null && String(v.clienteNumeroCadastro) === q.replace(/^#/, ''))
      );
    });

    return { vehicles: filtered, metrics };
  }

  public createVehicle(input: Record<string, unknown>) {
    const db = this.getDb();
    const idClientes = Math.trunc(safeNum(input.idClientes, 0));
    const client = db
      .prepare('SELECT idClientes, nomeCliente FROM clientes WHERE idClientes = ?')
      .get(idClientes) as { idClientes: number; nomeCliente: string } | undefined;
    if (!client) throw new Error('Selecione um cliente válido.');

    const carro = cleanStr(input.carro, 255);
    const placa = cleanStr(input.placa, 10).toUpperCase();
    if (!carro) throw new Error('Informe o modelo do veículo.');
    if (!placa) throw new Error('Informe a placa do veículo.');

    const dup = db
      .prepare("SELECT idCarros FROM carros WHERE UPPER(REPLACE(placa, '-', '')) = ?")
      .get(placa.replace(/[^A-Z0-9]/g, '')) as { idCarros: number } | undefined;
    if (dup) throw new Error(`Já existe um veículo cadastrado com a placa ${placa}.`);

    const now = nowDateTimeSQL();
    const tipo = cleanStr(input.tipo, 20) || 'Carro';
    const bancoCouro = cleanStr(input.bancoCouro, 3) === 'Sim' ? 'Sim' : 'Não';
    const status = cleanStr(input.status, 100) || 'Ativo';

    const res = db
      .prepare(`
        INSERT INTO carros (
          idClientes, nome_cliente, carro, placa, montadora, anoFabricacao, anoModelo,
          cor, tipo, chassi, municipio, uf, status, dataCadastro, dataAlteracao, bancoCouro, foto
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')
      `)
      .run(
        client.idClientes,
        client.nomeCliente,
        carro,
        placa,
        cleanStr(input.montadora, 255),
        cleanStr(input.anoFabricacao, 4),
        cleanStr(input.anoModelo, 4),
        cleanStr(input.cor, 50),
        tipo,
        cleanStr(input.chassi, 50).toUpperCase(),
        cleanStr(input.municipio, 50),
        cleanStr(input.uf, 2).toUpperCase(),
        status,
        now,
        now,
        bancoCouro
      );

    return { idCarros: Number(res.lastInsertRowid) };
  }

  public updateVehicle(idCarros: number, input: Record<string, unknown>) {
    const db = this.getDb();
    const existing = db
      .prepare('SELECT idCarros FROM carros WHERE idCarros = ?')
      .get(idCarros) as { idCarros: number } | undefined;
    if (!existing) throw new Error('Veículo não encontrado.');

    const idClientes = Math.trunc(safeNum(input.idClientes, 0));
    const client = db
      .prepare('SELECT idClientes, nomeCliente FROM clientes WHERE idClientes = ?')
      .get(idClientes) as { idClientes: number; nomeCliente: string } | undefined;
    if (!client) throw new Error('Selecione um cliente válido.');

    const carro = cleanStr(input.carro, 255);
    const placa = cleanStr(input.placa, 10).toUpperCase();
    if (!carro) throw new Error('Informe o modelo do veículo.');
    if (!placa) throw new Error('Informe a placa do veículo.');

    const dup = db
      .prepare("SELECT idCarros FROM carros WHERE UPPER(REPLACE(placa, '-', '')) = ? AND idCarros <> ?")
      .get(placa.replace(/[^A-Z0-9]/g, ''), idCarros) as { idCarros: number } | undefined;
    if (dup) throw new Error(`Já existe outro veículo com a placa ${placa}.`);

    const bancoCouro = cleanStr(input.bancoCouro, 3) === 'Sim' ? 'Sim' : 'Não';

    db.prepare(`
      UPDATE carros SET
        idClientes = ?, nome_cliente = ?, carro = ?, placa = ?, montadora = ?,
        anoFabricacao = ?, anoModelo = ?, cor = ?, tipo = ?, chassi = ?,
        municipio = ?, uf = ?, status = ?, bancoCouro = ?, dataAlteracao = ?
      WHERE idCarros = ?
    `).run(
      client.idClientes,
      client.nomeCliente,
      carro,
      placa,
      cleanStr(input.montadora, 255),
      cleanStr(input.anoFabricacao, 4),
      cleanStr(input.anoModelo, 4),
      cleanStr(input.cor, 50),
      cleanStr(input.tipo, 20) || 'Carro',
      cleanStr(input.chassi, 50).toUpperCase(),
      cleanStr(input.municipio, 50),
      cleanStr(input.uf, 2).toUpperCase(),
      cleanStr(input.status, 100) || 'Ativo',
      bancoCouro,
      nowDateTimeSQL(),
      idCarros
    );

    return { ok: true };
  }

  public deleteVehicle(idCarros: number) {
    const db = this.getDb();
    const linked = db
      .prepare('SELECT COUNT(*) AS cnt FROM os WHERE idCarros = ?')
      .get(idCarros) as { cnt: number };
    if (linked.cnt > 0) {
      return {
        ok: false,
        error: `Não é possível excluir: veículo vinculado a ${linked.cnt} ordem(ns) de serviço.`,
      };
    }
    const res = db.prepare('DELETE FROM carros WHERE idCarros = ?').run(idCarros);
    if (res.changes === 0) return { ok: false, error: 'Veículo não encontrado.' };
    return { ok: true };
  }

  /* ========================= PRODUTOS (produtos) ========================= */
  public listProducts(params: { search?: string; stock?: string; sort?: string; dir?: string }) {
    const db = this.getDb();
    const sortCol = (() => {
      switch (params.sort) {
        case 'precoVenda':
          return 'precoVenda';
        case 'estoque':
          return 'estoque';
        case 'id':
          return 'idProdutos';
        case 'descricao':
        default:
          return 'descricao COLLATE NOCASE';
      }
    })();
    const sortDir = params.dir === 'desc' ? 'DESC' : 'ASC';

    const rows = db
      .prepare(`
        SELECT p.*,
          (SELECT COUNT(*) FROM produtos_os po WHERE po.produtos_id = p.idProdutos) AS osUsoCount
        FROM produtos p
        ORDER BY ${sortCol} ${sortDir}, p.idProdutos ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const all = rows.map((r) => {
      const precoCompra = r.precoCompra !== null && r.precoCompra !== undefined ? Number(r.precoCompra) : 0;
      const precoVenda = Number(r.precoVenda ?? 0);
      const estoque = Math.trunc(Number(r.estoque ?? 0));
      const estoqueMinimo = Math.trunc(Number(r.estoqueMinimo ?? 0));
      return {
        idProdutos: Number(r.idProdutos),
        codDeBarra: String(r.codDeBarra ?? ''),
        descricao: String(r.descricao ?? ''),
        unidade: String(r.unidade || 'UNID'),
        precoCompra,
        precoVenda,
        margem: precoVenda - precoCompra,
        estoque,
        estoqueMinimo,
        baixoEstoque: estoque <= estoqueMinimo,
        saida: Number(r.saida ?? 1) === 1,
        entrada: Number(r.entrada ?? 1) === 1,
        osUsoCount: Number(r.osUsoCount ?? 0),
      };
    });

    const metrics = {
      total: all.length,
      baixoEstoque: all.filter((p) => p.baixoEstoque).length,
      totalUnidades: all.reduce((s, p) => s + p.estoque, 0),
      valorEstoqueCusto: all.reduce((s, p) => s + p.estoque * p.precoCompra, 0),
      valorEstoqueVenda: all.reduce((s, p) => s + p.estoque * p.precoVenda, 0),
    };

    const q = normSearch(params.search || '');
    const stockFilter = params.stock || 'todos';
    const filtered = all.filter((p) => {
      if (stockFilter === 'baixo' && !p.baixoEstoque) return false;
      if (stockFilter === 'ok' && p.baixoEstoque) return false;
      if (!q) return true;
      return (
        normSearch(p.descricao).includes(q) ||
        normSearch(p.codDeBarra).includes(q) ||
        normSearch(p.unidade).includes(q) ||
        String(p.idProdutos) === q
      );
    });

    return { products: filtered, metrics };
  }

  private logStockMovement(
    db: DatabaseSync,
    entry: {
      produtos_id: number;
      tipo: 'entrada' | 'saida' | 'ajuste' | 'baixa_os' | 'estorno_os';
      quantidade: number;
      saldo_anterior: number;
      saldo_posterior: number;
      os_id?: number | null;
      fornecedor?: string;
      motivo?: string;
      usuario?: string;
    }
  ): void {
    db.prepare(`
      INSERT INTO estoque_movimentacoes (
        produtos_id, tipo, quantidade, saldo_anterior, saldo_posterior,
        os_id, fornecedor, motivo, usuario, data_hora
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      entry.produtos_id,
      entry.tipo,
      Math.trunc(entry.quantidade),
      Math.trunc(entry.saldo_anterior),
      Math.trunc(entry.saldo_posterior),
      entry.os_id ?? null,
      cleanStr(entry.fornecedor ?? '', 120),
      cleanStr(entry.motivo ?? '', 255),
      cleanStr(entry.usuario ?? '', 100),
      nowDateTimeSQL()
    );
  }

  public createProduct(input: Record<string, unknown>, actorName = 'Sistema') {
    const db = this.getDb();
    const descricao = cleanStr(input.descricao, 80);
    if (!descricao) throw new Error('Informe a descrição do produto.');

    const precoCompra = Math.max(0, Number(safeNum(input.precoCompra, 0).toFixed(2)));
    const precoVenda = Math.max(0, Number(safeNum(input.precoVenda, 0).toFixed(2)));
    const estoque = Math.max(0, Math.trunc(safeNum(input.estoque, 0)));
    const estoqueMinimo = Math.max(0, Math.trunc(safeNum(input.estoqueMinimo, 0)));
    const entrada = input.entrada === false ? 0 : 1;
    const saida = input.saida === false ? 0 : 1;

    const res = db
      .prepare(`
        INSERT INTO produtos (codDeBarra, descricao, unidade, precoCompra, precoVenda, estoque, estoqueMinimo, entrada, saida)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        cleanStr(input.codDeBarra, 70),
        descricao,
        cleanStr(input.unidade, 10).toUpperCase() || 'UNID',
        precoCompra,
        precoVenda,
        estoque,
        estoqueMinimo,
        entrada,
        saida
      );

    const newId = Number(res.lastInsertRowid);
    if (estoque > 0) {
      this.logStockMovement(db, {
        produtos_id: newId,
        tipo: 'entrada',
        quantidade: estoque,
        saldo_anterior: 0,
        saldo_posterior: estoque,
        motivo: 'Saldo inicial de cadastro',
        usuario: actorName,
      });
    }

    return { idProdutos: newId };
  }

  public updateProduct(idProdutos: number, input: Record<string, unknown>, actorName = 'Sistema') {
    const db = this.getDb();
    const cur = db
      .prepare('SELECT estoque FROM produtos WHERE idProdutos = ?')
      .get(idProdutos) as { estoque: number } | undefined;
    if (!cur) throw new Error('Produto não encontrado.');

    const descricao = cleanStr(input.descricao, 80);
    if (!descricao) throw new Error('Informe a descrição do produto.');

    const precoCompra = Math.max(0, Number(safeNum(input.precoCompra, 0).toFixed(2)));
    const precoVenda = Math.max(0, Number(safeNum(input.precoVenda, 0).toFixed(2)));
    const estoque = Math.max(0, Math.trunc(safeNum(input.estoque, 0)));
    const estoqueMinimo = Math.max(0, Math.trunc(safeNum(input.estoqueMinimo, 0)));
    const entrada = input.entrada === false ? 0 : 1;
    const saida = input.saida === false ? 0 : 1;

    db.prepare(`
      UPDATE produtos SET
        codDeBarra = ?, descricao = ?, unidade = ?, precoCompra = ?, precoVenda = ?,
        estoque = ?, estoqueMinimo = ?, entrada = ?, saida = ?
      WHERE idProdutos = ?
    `).run(
      cleanStr(input.codDeBarra, 70),
      descricao,
      cleanStr(input.unidade, 10).toUpperCase() || 'UNID',
      precoCompra,
      precoVenda,
      estoque,
      estoqueMinimo,
      entrada,
      saida,
      idProdutos
    );

    const prevStock = Math.trunc(Number(cur.estoque ?? 0));
    if (prevStock !== estoque) {
      this.logStockMovement(db, {
        produtos_id: idProdutos,
        tipo: 'ajuste',
        quantidade: Math.abs(estoque - prevStock),
        saldo_anterior: prevStock,
        saldo_posterior: estoque,
        motivo: 'Edição direta do cadastro do produto',
        usuario: actorName,
      });
    }
    return { ok: true };
  }

  public adjustProductStock(
    idProdutos: number,
    delta: number,
    actorName = 'Sistema',
    motivo = ''
  ) {
    const db = this.getDb();
    const cur = db
      .prepare('SELECT estoque FROM produtos WHERE idProdutos = ?')
      .get(idProdutos) as { estoque: number } | undefined;
    if (!cur) throw new Error('Produto não encontrado.');
    const prev = Math.trunc(Number(cur.estoque ?? 0));
    const intDelta = Math.trunc(delta);
    const next = Math.max(0, prev + intDelta);
    db.prepare('UPDATE produtos SET estoque = ? WHERE idProdutos = ?').run(next, idProdutos);
    if (prev !== next) {
      this.logStockMovement(db, {
        produtos_id: idProdutos,
        tipo: next > prev ? 'entrada' : 'saida',
        quantidade: Math.abs(next - prev),
        saldo_anterior: prev,
        saldo_posterior: next,
        motivo: motivo || (next > prev ? 'Ajuste rápido (+)' : 'Ajuste rápido (-)'),
        usuario: actorName,
      });
    }
    return { ok: true, estoque: next };
  }

  public registerProductMovement(
    idProdutos: number,
    input: Record<string, unknown>,
    actorName = 'Sistema'
  ) {
    const db = this.getDb();
    const prod = db
      .prepare('SELECT idProdutos, descricao, unidade, precoCompra, estoque FROM produtos WHERE idProdutos = ?')
      .get(idProdutos) as
      | { idProdutos: number; descricao: string; unidade: string; precoCompra: number | null; estoque: number }
      | undefined;
    if (!prod) throw new Error('Produto não encontrado.');

    const rawTipo = cleanStr(input.tipo, 20).toLowerCase();
    if (!['entrada', 'saida', 'ajuste'].includes(rawTipo)) {
      throw new Error('Tipo de movimentação inválido.');
    }
    const tipo = rawTipo as 'entrada' | 'saida' | 'ajuste';
    const qty = Math.trunc(safeNum(input.quantidade, 0));
    const prev = Math.trunc(Number(prod.estoque ?? 0));
    const fornecedor = cleanStr(input.fornecedor, 120);
    const motivo = cleanStr(input.motivo, 255);

    let next = prev;
    let movedQty = qty;
    if (tipo === 'entrada') {
      if (qty <= 0) throw new Error('Informe uma quantidade maior que zero para entrada.');
      next = prev + qty;
    } else if (tipo === 'saida') {
      if (qty <= 0) throw new Error('Informe uma quantidade maior que zero para saída.');
      if (qty > prev) {
        throw new Error(`Estoque insuficiente (${prev} ${prod.unidade || 'UNID'} disponível).`);
      }
      next = prev - qty;
    } else {
      if (qty < 0) throw new Error('O novo saldo de estoque não pode ser negativo.');
      next = qty;
      movedQty = Math.abs(next - prev);
    }

    const newPrecoCompra =
      input.precoCompra !== undefined && input.precoCompra !== null && input.precoCompra !== ''
        ? Math.max(0, Number(safeNum(input.precoCompra, 0).toFixed(2)))
        : null;

    db.exec('BEGIN IMMEDIATE;');
    try {
      if (tipo === 'entrada' && newPrecoCompra !== null && newPrecoCompra > 0) {
        db.prepare('UPDATE produtos SET estoque = ?, precoCompra = ? WHERE idProdutos = ?').run(
          next,
          newPrecoCompra,
          idProdutos
        );
      } else {
        db.prepare('UPDATE produtos SET estoque = ? WHERE idProdutos = ?').run(next, idProdutos);
      }

      this.logStockMovement(db, {
        produtos_id: idProdutos,
        tipo,
        quantidade: movedQty,
        saldo_anterior: prev,
        saldo_posterior: next,
        fornecedor,
        motivo:
          motivo ||
          (tipo === 'entrada'
            ? fornecedor
              ? `Compra / Entrada (${fornecedor})`
              : 'Entrada de estoque'
            : tipo === 'saida'
              ? 'Saída / Consumo interno'
              : 'Ajuste de inventário'),
        usuario: actorName,
      });

      let lancamentoId: number | null = null;
      if (tipo === 'entrada' && input.gerarDespesa === true) {
        const unitCost = newPrecoCompra ?? Number(prod.precoCompra ?? 0);
        const totalCost = Number((unitCost * qty).toFixed(2));
        if (totalCost > 0) {
          const today = new Date().toISOString().slice(0, 10);
          const venc = safeDate(input.data_vencimento) || today;
          const baixado = input.baixado === true ? 1 : 0;
          const lRes = db
            .prepare(`
              INSERT INTO lancamentos (
                descricao, valor, desconto, valor_desconto, tipo_desconto,
                data_vencimento, data_pagamento, baixado, cliente_fornecedor,
                forma_pgto, tipo, observacoes, clientes_id, categoria
              ) VALUES (?, ?, 0, 0, '', ?, ?, ?, ?, ?, 'despesa', ?, NULL, 'Produtos / Insumos')
            `)
            .run(
              `Compra estoque: ${prod.descricao} (${qty} ${prod.unidade || 'UNID'})`,
              totalCost,
              venc,
              baixado === 1 ? venc : null,
              baixado,
              fornecedor || 'Fornecedor',
              cleanStr(input.forma_pgto, 100) || 'Pix',
              motivo
            );
          lancamentoId = Number(lRes.lastInsertRowid);
        }
      }

      db.exec('COMMIT;');
      return { ok: true, estoque: next, lancamentoId };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public listProductMovements(idProdutos: number) {
    const db = this.getDb();
    const prod = db
      .prepare('SELECT idProdutos, descricao, unidade, estoque, estoqueMinimo, precoCompra FROM produtos WHERE idProdutos = ?')
      .get(idProdutos) as Record<string, unknown> | undefined;
    if (!prod) throw new Error('Produto não encontrado.');

    const rows = db
      .prepare(`
        SELECT m.*, o.numero_os
        FROM estoque_movimentacoes m
        LEFT JOIN os o ON o.idOs = m.os_id
        WHERE m.produtos_id = ?
        ORDER BY m.id DESC
        LIMIT 120
      `)
      .all(idProdutos) as Array<Record<string, unknown>>;

    return {
      product: {
        idProdutos: Number(prod.idProdutos),
        descricao: String(prod.descricao ?? ''),
        unidade: String(prod.unidade || 'UNID'),
        estoque: Math.trunc(Number(prod.estoque ?? 0)),
        estoqueMinimo: Math.trunc(Number(prod.estoqueMinimo ?? 0)),
        precoCompra: Number(prod.precoCompra ?? 0),
      },
      movements: rows.map((r) => ({
        id: Number(r.id),
        produtos_id: Number(r.produtos_id),
        tipo: String(r.tipo ?? ''),
        quantidade: Number(r.quantidade ?? 0),
        saldo_anterior: Number(r.saldo_anterior ?? 0),
        saldo_posterior: Number(r.saldo_posterior ?? 0),
        os_id: r.os_id !== null && r.os_id !== undefined ? Number(r.os_id) : null,
        numero_os: r.numero_os !== null && r.numero_os !== undefined ? Number(r.numero_os) : null,
        fornecedor: String(r.fornecedor ?? ''),
        motivo: String(r.motivo ?? ''),
        usuario: String(r.usuario ?? ''),
        data_hora: String(r.data_hora ?? ''),
      })),
    };
  }

  public deleteProduct(idProdutos: number) {
    const db = this.getDb();
    const used = db
      .prepare('SELECT COUNT(*) AS cnt FROM produtos_os WHERE produtos_id = ?')
      .get(idProdutos) as { cnt: number };
    if (used.cnt > 0) {
      return {
        ok: false,
        error: `Produto vinculado a ${used.cnt} ordem(ns) de serviço.`,
      };
    }
    const res = db.prepare('DELETE FROM produtos WHERE idProdutos = ?').run(idProdutos);
    if (res.changes === 0) return { ok: false, error: 'Produto não encontrado.' };
    return { ok: true };
  }

  /* ========================= AGENDAMENTOS (agendamentos) ========================= */
  public listAgendamentos(params: { search?: string; status?: string; dir?: string }) {
    const db = this.getDb();
    const sortDir = params.dir === 'asc' ? 'ASC' : 'DESC';

    const rows = db
      .prepare(`
        SELECT
          a.*,
          c.numero_cadastro,
          c.nomeCliente,
          c.celular AS clienteCelular,
          c.telefone AS clienteTelefone,
          s.nome AS servicoNome,
          s.preco AS servicoPreco,
          car.carro AS veiculo,
          car.placa AS placa,
          car.cor AS cor,
          car.status AS carroStatus,
          (SELECT o.idOs FROM os o WHERE o.agendamento_id = a.id ORDER BY o.idOs DESC LIMIT 1) AS osId,
          (SELECT o.numero_os FROM os o WHERE o.agendamento_id = a.id ORDER BY o.idOs DESC LIMIT 1) AS osNumero
        FROM agendamentos a
        LEFT JOIN clientes c ON c.idClientes = a.cliente_id
        LEFT JOIN servicos s ON s.idServicos = a.servico_id
        LEFT JOIN carros car ON car.idCarros = a.carro_id
        ORDER BY COALESCE(a.data_hora_inicio, '') ${sortDir}, a.id ${sortDir}
      `)
      .all() as Array<Record<string, unknown>>;

    const all = rows.map((r) => ({
      id: Number(r.id),
      cliente_id: Number(r.cliente_id),
      clienteNumeroCadastro: r.numero_cadastro !== null ? Number(r.numero_cadastro) : null,
      clienteNome: String(r.nomeCliente ?? `Cliente #${r.cliente_id}`),
      clienteTelefone: String(r.clienteCelular || r.clienteTelefone || '').trim(),
      servico_id: Number(r.servico_id),
      servicoNome: String(r.servicoNome ?? `Serviço #${r.servico_id}`),
      servicoPreco: Number(r.servicoPreco ?? 0),
      carro_id: r.carro_id !== null && r.carro_id !== undefined ? Number(r.carro_id) : null,
      veiculo: String(r.veiculo ?? ''),
      placa: String(r.placa ?? ''),
      cor: String(r.cor ?? ''),
      carroStatus: String(r.carroStatus || 'Ativo'),
      osId: r.osId !== null && r.osId !== undefined ? Number(r.osId) : null,
      osNumero: r.osNumero !== null && r.osNumero !== undefined ? Number(r.osNumero) : null,
      data_hora_inicio: r.data_hora_inicio ? String(r.data_hora_inicio) : null,
      data_hora_fim: r.data_hora_fim ? String(r.data_hora_fim) : null,
      status: String(r.status || 'pendente'),
      observacoes: String(r.observacoes ?? ''),
      criado_em: r.criado_em ? String(r.criado_em) : null,
      atualizado_em: r.atualizado_em ? String(r.atualizado_em) : null,
    }));

    const metrics = {
      total: all.length,
      pendente: all.filter((a) => a.status === 'pendente').length,
      confirmado: all.filter((a) => a.status === 'confirmado').length,
      concluido: all.filter((a) => a.status === 'concluido').length,
      cancelado: all.filter((a) => a.status === 'cancelado').length,
    };

    const q = normSearch(params.search || '');
    const st = (params.status || 'todos').toLowerCase();
    const filtered = all.filter((a) => {
      if (st !== 'todos' && a.status.toLowerCase() !== st) return false;
      if (!q) return true;
      return (
        normSearch(a.clienteNome).includes(q) ||
        normSearch(a.servicoNome).includes(q) ||
        normSearch(a.veiculo).includes(q) ||
        normSearch(a.placa).includes(q) ||
        normSearch(a.observacoes).includes(q) ||
        String(a.id) === q ||
        (a.clienteNumeroCadastro !== null && String(a.clienteNumeroCadastro) === q.replace(/^#/, ''))
      );
    });

    return { agendamentos: filtered, metrics };
  }

  public findAgendamentoConflicts(
    startSql: string,
    endSql: string,
    excludeId?: number
  ): AgendamentoConflictItem[] {
    const startMs = parseSqlDateTimeToMs(startSql);
    if (startMs === null) return [];
    const parsedEnd = parseSqlDateTimeToMs(endSql);
    const endMs = parsedEnd !== null && parsedEnd > startMs ? parsedEnd : startMs + 60 * 60 * 1000;

    const rows = this.getDb()
      .prepare(`
        SELECT
          a.id, a.data_hora_inicio, a.data_hora_fim, a.status,
          c.nomeCliente,
          s.nome AS servicoNome,
          car.carro AS veiculo,
          car.placa AS placa
        FROM agendamentos a
        LEFT JOIN clientes c ON c.idClientes = a.cliente_id
        LEFT JOIN servicos s ON s.idServicos = a.servico_id
        LEFT JOIN carros car ON car.idCarros = a.carro_id
        WHERE LOWER(TRIM(COALESCE(a.status, 'pendente'))) IN ('pendente', 'confirmado')
          AND COALESCE(a.data_hora_inicio, '') <> ''
          ${excludeId ? 'AND a.id <> ?' : ''}
      `)
      .all(...(excludeId ? [excludeId] : [])) as Array<Record<string, unknown>>;

    const conflicts: AgendamentoConflictItem[] = [];
    for (const r of rows) {
      const rStartStr = String(r.data_hora_inicio ?? '');
      const rEndStr = r.data_hora_fim ? String(r.data_hora_fim) : null;
      const rStartMs = parseSqlDateTimeToMs(rStartStr);
      if (rStartMs === null) continue;
      const parsedREnd = parseSqlDateTimeToMs(rEndStr);
      const rEndMs = parsedREnd !== null && parsedREnd > rStartMs ? parsedREnd : rStartMs + 60 * 60 * 1000;

      if (startMs < rEndMs && endMs > rStartMs) {
        conflicts.push({
          id: Number(r.id),
          clienteNome: String(r.nomeCliente ?? 'Cliente'),
          servicoNome: String(r.servicoNome ?? 'Serviço'),
          veiculo: String(r.veiculo ?? ''),
          placa: String(r.placa ?? ''),
          data_hora_inicio: rStartStr,
          data_hora_fim: rEndStr,
          status: String(r.status || 'pendente'),
        });
      }
    }
    return conflicts;
  }

  public createAgendamento(input: Record<string, unknown>) {
    const db = this.getDb();
    const clienteId = Math.trunc(safeNum(input.cliente_id, 0));
    const servicoId = Math.trunc(safeNum(input.servico_id, 0));
    const carroIdRaw = input.carro_id !== null && input.carro_id !== '' && input.carro_id !== undefined
      ? Math.trunc(safeNum(input.carro_id, 0))
      : null;
    const carroId = carroIdRaw && carroIdRaw > 0 ? carroIdRaw : null;

    if (!db.prepare('SELECT 1 FROM clientes WHERE idClientes = ?').get(clienteId)) {
      throw new Error('Selecione um cliente válido.');
    }
    if (!db.prepare('SELECT 1 FROM servicos WHERE idServicos = ?').get(servicoId)) {
      throw new Error('Selecione um serviço válido.');
    }
    if (carroId && !db.prepare('SELECT 1 FROM carros WHERE idCarros = ?').get(carroId)) {
      throw new Error('Veículo selecionado não foi encontrado.');
    }

    const inicio = safeDateTime(input.data_hora_inicio);
    const parsedFim = safeDateTime(input.data_hora_fim);
    if (!inicio) throw new Error('Informe data e hora de início.');
    if (parsedFim && parsedFim < inicio) {
      throw new Error('A data e hora de término não pode ser anterior ao início.');
    }
    const fim = parsedFim || inicio;

    const allowedStatus = new Set(['pendente', 'confirmado', 'concluido', 'cancelado']);
    const rawStatus = cleanStr(input.status, 20).toLowerCase();
    const status = allowedStatus.has(rawStatus) ? rawStatus : 'pendente';

    if ((status === 'pendente' || status === 'confirmado') && input.forcarConflito !== true) {
      const conflicts = this.findAgendamentoConflicts(inicio, fim);
      if (conflicts.length > 0) {
        throw new AgendamentoConflictError(
          `Conflito de horário com ${conflicts.length} agendamento(s) ativo(s).`,
          conflicts
        );
      }
    }

    const now = nowDateTimeSQL();

    const res = db
      .prepare(`
        INSERT INTO agendamentos (cliente_id, servico_id, carro_id, data_hora_inicio, data_hora_fim, status, observacoes, criado_em, atualizado_em)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        clienteId,
        servicoId,
        carroId,
        inicio,
        fim,
        status,
        cleanMultiline(input.observacoes, 1000),
        now,
        now
      );

    return { id: Number(res.lastInsertRowid) };
  }

  public updateAgendamento(id: number, input: Record<string, unknown>) {
    const db = this.getDb();
    const existing = db.prepare('SELECT id FROM agendamentos WHERE id = ?').get(id);
    if (!existing) throw new Error('Agendamento não encontrado.');

    const clienteId = Math.trunc(safeNum(input.cliente_id, 0));
    const servicoId = Math.trunc(safeNum(input.servico_id, 0));
    const carroIdRaw = input.carro_id !== null && input.carro_id !== '' && input.carro_id !== undefined
      ? Math.trunc(safeNum(input.carro_id, 0))
      : null;
    const carroId = carroIdRaw && carroIdRaw > 0 ? carroIdRaw : null;

    if (!db.prepare('SELECT 1 FROM clientes WHERE idClientes = ?').get(clienteId)) {
      throw new Error('Selecione um cliente válido.');
    }
    if (!db.prepare('SELECT 1 FROM servicos WHERE idServicos = ?').get(servicoId)) {
      throw new Error('Selecione um serviço válido.');
    }
    if (carroId && !db.prepare('SELECT 1 FROM carros WHERE idCarros = ?').get(carroId)) {
      throw new Error('Veículo selecionado não foi encontrado.');
    }

    const inicio = safeDateTime(input.data_hora_inicio);
    const parsedFim = safeDateTime(input.data_hora_fim);
    if (!inicio) throw new Error('Informe data e hora de início.');
    if (parsedFim && parsedFim < inicio) {
      throw new Error('A data e hora de término não pode ser anterior ao início.');
    }
    const fim = parsedFim || inicio;

    const allowedStatus = new Set(['pendente', 'confirmado', 'concluido', 'cancelado']);
    const rawStatus = cleanStr(input.status, 20).toLowerCase();
    const status = allowedStatus.has(rawStatus) ? rawStatus : 'pendente';

    if ((status === 'pendente' || status === 'confirmado') && input.forcarConflito !== true) {
      const conflicts = this.findAgendamentoConflicts(inicio, fim, id);
      if (conflicts.length > 0) {
        throw new AgendamentoConflictError(
          `Conflito de horário com ${conflicts.length} agendamento(s) ativo(s).`,
          conflicts
        );
      }
    }

    db.prepare(`
      UPDATE agendamentos SET
        cliente_id = ?, servico_id = ?, carro_id = ?, data_hora_inicio = ?, data_hora_fim = ?,
        status = ?, observacoes = ?, atualizado_em = ?
      WHERE id = ?
    `).run(
      clienteId,
      servicoId,
      carroId,
      inicio,
      fim,
      status,
      cleanMultiline(input.observacoes, 1000),
      nowDateTimeSQL(),
      id
    );
    return { ok: true };
  }

  public updateAgendamentoStatus(id: number, rawStatus: string) {
    const allowed = new Set(['pendente', 'confirmado', 'concluido', 'cancelado']);
    const status = rawStatus.trim().toLowerCase();
    if (!allowed.has(status)) throw new Error('Status inválido.');
    const res = this.getDb()
      .prepare('UPDATE agendamentos SET status = ?, atualizado_em = ? WHERE id = ?')
      .run(status, nowDateTimeSQL(), id);
    if (res.changes === 0) throw new Error('Agendamento não encontrado.');
    return { ok: true, status };
  }

  public convertAgendamentoToOs(id: number, actorName = 'Sistema') {
    const db = this.getDb();
    const ag = db
      .prepare(`
        SELECT a.*, s.nome AS servicoNome, s.preco AS servicoPreco, s.manutencao_obrigatoria, s.intervalos_meses
        FROM agendamentos a
        LEFT JOIN servicos s ON s.idServicos = a.servico_id
        WHERE a.id = ?
      `)
      .get(id) as Record<string, unknown> | undefined;
    if (!ag) throw new Error('Agendamento não encontrado.');
    if (String(ag.status || '').toLowerCase() === 'cancelado') {
      throw new Error('Não é possível converter um agendamento cancelado em OS.');
    }

    const existingOs = db
      .prepare('SELECT idOs, numero_os FROM os WHERE agendamento_id = ? LIMIT 1')
      .get(id) as { idOs: number; numero_os: number | null } | undefined;
    if (existingOs) {
      throw new Error(
        `Este agendamento já gerou a OS ${String(existingOs.numero_os ?? existingOs.idOs).padStart(2, '0')}.`
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const rawIni = ag.data_hora_inicio ? String(ag.data_hora_inicio).slice(0, 10) : '';
    const dataInicial = /^\d{4}-\d{2}-\d{2}$/.test(rawIni) ? rawIni : today;

    const manut = Number(ag.manutencao_obrigatoria ?? 0) === 1;
    const monthsMatch = String(ag.intervalos_meses ?? '').match(/\d+/);
    const qtdMeses = manut && monthsMatch ? Math.max(0, Number.parseInt(monthsMatch[0], 10)) : 0;
    let proximaManut: string | null = null;
    if (qtdMeses > 0) {
      const candidate = addMonthsToIso(dataInicial, qtdMeses);
      const currentYear = new Date().getFullYear();
      if (Number(candidate.slice(0, 4)) >= currentYear) {
        proximaManut = candidate;
      }
    }

    const created = this.createOs(
      {
        clientes_id: Number(ag.cliente_id),
        idCarros: ag.carro_id ? Number(ag.carro_id) : 0,
        agendamento_id: id,
        dataInicial,
        status: 'Aberto',
        observacoes: String(ag.observacoes ?? ''),
        quantidade_meses: qtdMeses > 0 ? qtdMeses : null,
        proxima_data_manutencao: proximaManut,
        servicos: [
          {
            servicos_id: Number(ag.servico_id),
            servico: String(ag.servicoNome ?? ''),
            quantidade: 1,
            preco: Number(ag.servicoPreco ?? 0),
          },
        ],
      },
      actorName
    );

    db.prepare('UPDATE agendamentos SET status = ?, atualizado_em = ? WHERE id = ?').run(
      'concluido',
      nowDateTimeSQL(),
      id
    );

    return {
      ok: true,
      idOs: created.idOs,
      numero_os: created.numero_os,
      stockWarnings: created.stockWarnings,
    };
  }

  public deleteAgendamento(id: number) {
    const res = this.getDb().prepare('DELETE FROM agendamentos WHERE id = ?').run(id);
    if (res.changes === 0) return { ok: false, error: 'Agendamento não encontrado.' };
    return { ok: true };
  }

  /* ========================= CALENDÁRIO (MapOS Style: OS + Agendamentos) ========================= */
  public getCalendarEvents(params: {
    start?: string;
    end?: string;
    status?: string;
    tipo?: string;
  }) {
    const db = this.getDb();
    const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
    const today = new Date();
    const fallbackStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const fallbackEnd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    const start = params.start && isIsoDate(params.start.trim()) ? params.start.trim() : fallbackStart;
    const end = params.end && isIsoDate(params.end.trim()) ? params.end.trim() : fallbackEnd;
    const statusFilter = (params.status ?? '').trim().toLowerCase();
    const tipoFilter = (params.tipo ?? 'todos').trim().toLowerCase();

    const includeOs = tipoFilter === 'todos' || tipoFilter === '' || tipoFilter === 'os';
    const includeAg = tipoFilter === 'todos' || tipoFilter === '' || tipoFilter === 'agendamento' || tipoFilter === 'agendamentos';
    const includeRetorno = tipoFilter === 'todos' || tipoFilter === '' || tipoFilter === 'retorno' || tipoFilter === 'retornos';

    type CalendarEventItem = {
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
    };

    const events: CalendarEventItem[] = [];

    if (includeOs && statusFilter !== 'retorno') {
      const osParams: Array<string | number> = [end, start];
      let statusSql = '';
      if (statusFilter && statusFilter !== 'todos') {
        statusSql = 'AND LOWER(TRIM(COALESCE(o.status, \'\'))) = ?';
        osParams.push(statusFilter);
      }

      const osRows = db
        .prepare(
          `
          SELECT
            o.idOs,
            o.numero_os,
            o.dataInicial,
            o.dataFinal,
            o.status,
            o.faturado,
            o.valorTotal,
            o.descricaoProduto,
            o.observacoes,
            c.nomeCliente,
            COALESCE(NULLIF(TRIM(c.celular), ''), NULLIF(TRIM(c.telefone), ''), '') AS telefone,
            COALESCE(TRIM(car.carro), '') AS veiculo,
            COALESCE(TRIM(car.placa), '') AS placa
          FROM os o
          LEFT JOIN clientes c ON c.idClientes = o.clientes_id
          LEFT JOIN carros car ON car.idCarros = o.idCarros
          WHERE COALESCE(NULLIF(substr(TRIM(o.dataInicial), 1, 10), ''), substr(TRIM(o.dataFinal), 1, 10)) IS NOT NULL
            AND COALESCE(NULLIF(substr(TRIM(o.dataInicial), 1, 10), ''), substr(TRIM(o.dataFinal), 1, 10)) <= ?
            AND COALESCE(NULLIF(substr(TRIM(o.dataFinal), 1, 10), ''), substr(TRIM(o.dataInicial), 1, 10)) >= ?
            ${statusSql}
          ORDER BY COALESCE(NULLIF(substr(TRIM(o.dataInicial), 1, 10), ''), substr(TRIM(o.dataFinal), 1, 10)) ASC, o.idOs DESC
          LIMIT 500
        `
        )
        .all(...osParams) as Array<Record<string, unknown>>;

      for (const r of osRows) {
        const sRaw = String(r.dataInicial || r.dataFinal || '').trim();
        const eRaw = String(r.dataFinal || r.dataInicial || '').trim();
        const dStart = sRaw.slice(0, 10);
        const dEnd = eRaw.slice(0, 10) >= dStart ? eRaw.slice(0, 10) : dStart;
        if (!isIsoDate(dStart)) continue;

        const numOs = Number(r.numero_os ?? r.idOs);
        const osLabel = `OS ${String(numOs).padStart(2, '0')}`;
        const clienteNome = String(r.nomeCliente || 'Cliente não informado').trim();
        const veiculo = String(r.veiculo || '').trim();
        const placa = String(r.placa || '').trim();

        events.push({
          id: `os-${Number(r.idOs)}`,
          kind: 'os',
          sourceId: Number(r.idOs),
          numeroOs: numOs,
          title: `${osLabel} · ${clienteNome}`,
          start: dStart,
          end: dEnd,
          timeStart: '',
          timeEnd: '',
          status: String(r.status || 'Aberto').trim(),
          clienteNome,
          clienteTelefone: String(r.telefone || '').trim(),
          veiculo,
          placa,
          servico: String(r.descricaoProduto || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
          observacoes: String(r.observacoes || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
          valorTotal: Number(r.valorTotal ?? 0),
          faturado: Boolean(Number(r.faturado ?? 0)),
        });
      }
    }

    if (includeAg && statusFilter !== 'retorno') {
      const agParams: Array<string | number> = [end, start];
      let statusSql = '';
      if (statusFilter && statusFilter !== 'todos') {
        statusSql = 'AND LOWER(TRIM(COALESCE(a.status, \'\'))) = ?';
        agParams.push(statusFilter);
      }

      const agRows = db
        .prepare(
          `
          SELECT
            a.id,
            a.data_hora_inicio,
            a.data_hora_fim,
            a.status,
            a.observacoes,
            c.nomeCliente,
            COALESCE(NULLIF(TRIM(c.celular), ''), NULLIF(TRIM(c.telefone), ''), '') AS telefone,
            COALESCE(TRIM(s.nome), '') AS servicoNome,
            COALESCE(s.preco, 0) AS servicoPreco,
            COALESCE(TRIM(car.carro), '') AS veiculo,
            COALESCE(TRIM(car.placa), '') AS placa
          FROM agendamentos a
          LEFT JOIN clientes c ON c.idClientes = a.cliente_id
          LEFT JOIN servicos s ON s.idServicos = a.servico_id
          LEFT JOIN carros car ON car.idCarros = a.carro_id
          WHERE substr(TRIM(COALESCE(a.data_hora_inicio, '')), 1, 10) <= ?
            AND COALESCE(NULLIF(substr(TRIM(COALESCE(a.data_hora_fim, '')), 1, 10), ''), substr(TRIM(COALESCE(a.data_hora_inicio, '')), 1, 10)) >= ?
            ${statusSql}
          ORDER BY a.data_hora_inicio ASC
          LIMIT 500
        `
        )
        .all(...agParams) as Array<Record<string, unknown>>;

      for (const r of agRows) {
        const sRaw = String(r.data_hora_inicio || '').trim();
        const eRaw = String(r.data_hora_fim || r.data_hora_inicio || '').trim();
        const dStart = sRaw.slice(0, 10);
        const dEnd = eRaw.slice(0, 10) >= dStart ? eRaw.slice(0, 10) : dStart;
        if (!isIsoDate(dStart)) continue;

        const timeStart = sRaw.length >= 16 ? sRaw.slice(11, 16) : '';
        const timeEnd = eRaw.length >= 16 ? eRaw.slice(11, 16) : '';
        const clienteNome = String(r.nomeCliente || 'Cliente').trim();
        const servico = String(r.servicoNome || '').trim();

        events.push({
          id: `ag-${Number(r.id)}`,
          kind: 'agendamento',
          sourceId: Number(r.id),
          numeroOs: null,
          title: servico ? `${clienteNome} · ${servico}` : clienteNome,
          start: dStart,
          end: dEnd,
          timeStart: timeStart === '00:00' ? '' : timeStart,
          timeEnd: timeEnd === '00:00' ? '' : timeEnd,
          status: String(r.status || 'pendente').trim(),
          clienteNome,
          clienteTelefone: String(r.telefone || '').trim(),
          veiculo: String(r.veiculo || '').trim(),
          placa: String(r.placa || '').trim(),
          servico,
          observacoes: String(r.observacoes || '').trim(),
          valorTotal: Number(r.servicoPreco ?? 0),
          faturado: false,
        });
      }
    }

    if (includeRetorno && (statusFilter === '' || statusFilter === 'todos' || statusFilter === 'retorno')) {
      const retRows = db
        .prepare(
          `
          SELECT
            o.idOs,
            o.numero_os,
            o.dataInicial,
            o.proxima_data_manutencao,
            o.descricaoProduto,
            o.observacoes,
            o.valorTotal,
            c.nomeCliente,
            COALESCE(NULLIF(TRIM(c.celular), ''), NULLIF(TRIM(c.telefone), ''), '') AS telefone,
            COALESCE(TRIM(car.carro), '') AS veiculo,
            COALESCE(TRIM(car.placa), '') AS placa
          FROM os o
          LEFT JOIN clientes c ON c.idClientes = o.clientes_id
          LEFT JOIN carros car ON car.idCarros = o.idCarros
          WHERE TRIM(COALESCE(o.proxima_data_manutencao, '')) <> ''
            AND substr(TRIM(o.proxima_data_manutencao), 1, 10) BETWEEN ? AND ?
            AND LOWER(TRIM(COALESCE(o.status, ''))) <> 'cancelado'
          ORDER BY substr(TRIM(o.proxima_data_manutencao), 1, 10) ASC, o.idOs DESC
          LIMIT 500
        `
        )
        .all(start, end) as Array<Record<string, unknown>>;

      for (const r of retRows) {
        const retRaw = String(r.proxima_data_manutencao || '').trim().slice(0, 10);
        if (!isIsoDate(retRaw)) continue;
        const numOs = Number(r.numero_os ?? r.idOs);
        const clienteNome = String(r.nomeCliente || 'Cliente não informado').trim();
        const origemData = String(r.dataInicial || '').trim().slice(0, 10);

        events.push({
          id: `ret-${Number(r.idOs)}`,
          kind: 'retorno',
          sourceId: Number(r.idOs),
          numeroOs: numOs,
          title: `Retorno OS ${String(numOs).padStart(2, '0')} · ${clienteNome}`,
          start: retRaw,
          end: retRaw,
          timeStart: '',
          timeEnd: '',
          status: 'retorno',
          clienteNome,
          clienteTelefone: String(r.telefone || '').trim(),
          veiculo: String(r.veiculo || '').trim(),
          placa: String(r.placa || '').trim(),
          servico: String(r.descricaoProduto || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
          observacoes: String(r.observacoes || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
          valorTotal: 0,
          faturado: false,
          origemData: isIsoDate(origemData) ? origemData : undefined,
        });
      }
    }

    events.sort((a, b) => {
      if (a.start !== b.start) return a.start.localeCompare(b.start);
      if (a.timeStart !== b.timeStart) return a.timeStart.localeCompare(b.timeStart);
      return (b.numeroOs ?? 0) - (a.numeroOs ?? 0);
    });

    const distinctOsStatuses = (
      db
        .prepare("SELECT DISTINCT TRIM(status) AS st FROM os WHERE TRIM(COALESCE(status, '')) <> '' ORDER BY st ASC")
        .all() as Array<{ st: string }>
    ).map((x) => x.st);

    return { events, start, end, osStatuses: distinctOsStatuses };
  }

  public rescheduleCalendarEvent(params: {
    kind: 'os' | 'agendamento';
    id: number;
    newDate: string;
  }) {
    const db = this.getDb();
    const { kind, id, newDate } = params;
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('Identificador inválido para reagendamento.');
    }
    const cleanDate = String(newDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      throw new Error('Data de destino inválida.');
    }
    const parseUtc = (iso: string): Date => {
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
      if (
        dt.getUTCFullYear() !== y ||
        dt.getUTCMonth() !== (m || 1) - 1 ||
        dt.getUTCDate() !== d
      ) {
        throw new Error('Data de destino inválida.');
      }
      return dt;
    };
    const toIsoUtc = (dt: Date): string =>
      `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
        dt.getUTCDate()
      ).padStart(2, '0')}`;
    const addDaysUtc = (iso: string, days: number): string => {
      const dt = parseUtc(iso);
      dt.setUTCDate(dt.getUTCDate() + days);
      return toIsoUtc(dt);
    };
    const diffDaysUtc = (fromIso: string, toIso: string): number => {
      const a = parseUtc(fromIso).getTime();
      const b = parseUtc(toIso).getTime();
      return Math.round((b - a) / 86400000);
    };

    const targetDt = parseUtc(cleanDate);
    void targetDt;

    if (kind === 'os') {
      const row = db
        .prepare('SELECT idOs, dataInicial, dataFinal FROM os WHERE idOs = ?')
        .get(id) as { idOs: number; dataInicial: string | null; dataFinal: string | null } | undefined;
      if (!row) throw new Error('Ordem de Serviço não encontrada.');

      const rawStart = String(row.dataInicial || row.dataFinal || '').trim();
      const rawEnd = String(row.dataFinal || row.dataInicial || '').trim();
      const oldStartIso = rawStart.slice(0, 10);
      const oldEndIso = rawEnd.slice(0, 10);
      const startSuffix = rawStart.length > 10 ? rawStart.slice(10) : '';
      const endSuffix = rawEnd.length > 10 ? rawEnd.slice(10) : '';

      let durationDays = 0;
      if (/^\d{4}-\d{2}-\d{2}$/.test(oldStartIso) && /^\d{4}-\d{2}-\d{2}$/.test(oldEndIso)) {
        const diff = diffDaysUtc(oldStartIso, oldEndIso);
        durationDays = Math.max(0, Math.min(365, diff));
      }

      const newStartDate = cleanDate;
      const newEndDate = addDaysUtc(cleanDate, durationDays);

      db.prepare('UPDATE os SET dataInicial = ?, dataFinal = ? WHERE idOs = ?').run(
        `${newStartDate}${startSuffix}`,
        `${newEndDate}${endSuffix}`,
        id
      );

      return { ok: true, kind, id, start: newStartDate, end: newEndDate };
    }

    if (kind === 'agendamento') {
      const row = db
        .prepare('SELECT id, data_hora_inicio, data_hora_fim FROM agendamentos WHERE id = ?')
        .get(id) as
        | { id: number; data_hora_inicio: string | null; data_hora_fim: string | null }
        | undefined;
      if (!row) throw new Error('Agendamento não encontrado.');

      const rawStart = String(row.data_hora_inicio || '').trim();
      const rawEnd = String(row.data_hora_fim || '').trim();
      const oldStartIso = rawStart.slice(0, 10);
      const startSuffix = rawStart.length > 10 ? rawStart.slice(10) : ' 09:00:00';
      const newStartDate = cleanDate;
      const newStartFull = `${newStartDate}${startSuffix}`;

      let newEndDate = newStartDate;
      let newEndFull: string | null = rawEnd ? null : null;
      if (rawEnd) {
        const oldEndIso = rawEnd.slice(0, 10);
        const endSuffix = rawEnd.length > 10 ? rawEnd.slice(10) : '';
        if (/^\d{4}-\d{2}-\d{2}$/.test(oldStartIso) && /^\d{4}-\d{2}-\d{2}$/.test(oldEndIso)) {
          const delta = diffDaysUtc(oldStartIso, cleanDate);
          newEndDate = addDaysUtc(oldEndIso, delta);
          if (newEndDate < newStartDate) newEndDate = newStartDate;
        }
        newEndFull = `${newEndDate}${endSuffix}`;
      }

      db.prepare(
        'UPDATE agendamentos SET data_hora_inicio = ?, data_hora_fim = ?, atualizado_em = ? WHERE id = ?'
      ).run(newStartFull, newEndFull, nowDateTimeSQL(), id);

      return { ok: true, kind, id, start: newStartDate, end: newEndDate };
    }

    throw new Error('Tipo de evento não suporta reagendamento.');
  }

  /* ========================= BUSCA GLOBAL (Ctrl+K) ========================= */
  public globalQuickSearch(rawQuery: string) {
    const db = this.getDb();
    const q = String(rawQuery || '').trim();
    if (q.length < 1) {
      return { clientes: [], veiculos: [], os: [] };
    }

    const like = `%${q}%`;
    const normalizedPlate = `%${q.replace(/[-\s]/g, '')}%`;
    const numericMatch = q.replace(/^(os|#|n[ºo°]\s*)+/i, '').trim();
    const numVal = /^\d+$/.test(numericMatch) ? Number(numericMatch) : null;

    const clientes = db
      .prepare(
        `
        SELECT
          idClientes,
          COALESCE(numero_cadastro, idClientes) AS numero_cadastro,
          COALESCE(TRIM(nomeCliente), '') AS nomeCliente,
          COALESCE(NULLIF(TRIM(celular), ''), NULLIF(TRIM(telefone), ''), '') AS telefone,
          COALESCE(TRIM(documento), '') AS documento
        FROM clientes
        WHERE LOWER(COALESCE(nomeCliente, '')) LIKE LOWER(?)
           OR COALESCE(celular, '') LIKE ?
           OR COALESCE(telefone, '') LIKE ?
           OR COALESCE(documento, '') LIKE ?
           OR (? IS NOT NULL AND (COALESCE(numero_cadastro, idClientes) = ? OR idClientes = ?))
        ORDER BY idClientes DESC
        LIMIT 8
      `
      )
      .all(like, like, like, like, numVal, numVal, numVal) as Array<{
      idClientes: number;
      numero_cadastro: number;
      nomeCliente: string;
      telefone: string;
      documento: string;
    }>;

    const veiculos = db
      .prepare(
        `
        SELECT
          car.idCarros,
          car.idClientes,
          COALESCE(TRIM(c.nomeCliente), '') AS clienteNome,
          COALESCE(TRIM(car.carro), '') AS carro,
          COALESCE(TRIM(car.montadora), '') AS montadora,
          COALESCE(TRIM(car.placa), '') AS placa,
          COALESCE(TRIM(car.cor), '') AS cor
        FROM carros car
        LEFT JOIN clientes c ON c.idClientes = car.idClientes
        WHERE LOWER(COALESCE(car.carro, '')) LIKE LOWER(?)
           OR LOWER(COALESCE(car.montadora, '')) LIKE LOWER(?)
           OR LOWER(REPLACE(REPLACE(COALESCE(car.placa, ''), '-', ''), ' ', '')) LIKE LOWER(?)
           OR LOWER(COALESCE(c.nomeCliente, '')) LIKE LOWER(?)
        ORDER BY car.idCarros DESC
        LIMIT 8
      `
      )
      .all(like, like, normalizedPlate, like) as Array<{
      idCarros: number;
      idClientes: number;
      clienteNome: string;
      carro: string;
      montadora: string;
      placa: string;
      cor: string;
    }>;

    const osRows = db
      .prepare(
        `
        SELECT
          o.idOs,
          COALESCE(o.numero_os, o.idOs) AS numero_os,
          COALESCE(TRIM(o.status), 'Aberto') AS status,
          substr(TRIM(COALESCE(o.dataInicial, '')), 1, 10) AS dataInicial,
          COALESCE(o.valorTotal, 0) AS valorTotal,
          COALESCE(o.faturado, 0) AS faturado,
          COALESCE(TRIM(c.nomeCliente), '') AS clienteNome,
          COALESCE(TRIM(car.carro), '') AS veiculo,
          COALESCE(TRIM(car.placa), '') AS placa
        FROM os o
        LEFT JOIN clientes c ON c.idClientes = o.clientes_id
        LEFT JOIN carros car ON car.idCarros = o.idCarros
        WHERE LOWER(COALESCE(c.nomeCliente, '')) LIKE LOWER(?)
           OR LOWER(COALESCE(car.carro, '')) LIKE LOWER(?)
           OR LOWER(REPLACE(REPLACE(COALESCE(car.placa, ''), '-', ''), ' ', '')) LIKE LOWER(?)
           OR LOWER(COALESCE(o.descricaoProduto, '')) LIKE LOWER(?)
           OR (? IS NOT NULL AND (COALESCE(o.numero_os, o.idOs) = ? OR o.idOs = ?))
        ORDER BY o.idOs DESC
        LIMIT 8
      `
      )
      .all(like, like, normalizedPlate, like, numVal, numVal, numVal) as Array<Record<string, unknown>>;

    const os = osRows.map((r) => ({
      idOs: Number(r.idOs),
      numero_os: Number(r.numero_os),
      status: String(r.status || 'Aberto'),
      dataInicial: String(r.dataInicial || ''),
      valorTotal: Number(r.valorTotal ?? 0),
      faturado: Boolean(Number(r.faturado ?? 0)),
      clienteNome: String(r.clienteNome || ''),
      veiculo: String(r.veiculo || ''),
      placa: String(r.placa || ''),
    }));

    return { clientes, veiculos, os };
  }


  /* ========================= ORDENS DE SERVIÇO (os) ========================= */
  public listOs(params: {
    search?: string;
    status?: string;
    faturado?: string;
    year?: string;
    sort?: string;
    dir?: string;
  }) {
    const db = this.getDb();
    const sortCol = (() => {
      switch (params.sort) {
        case 'idOs':
          return 'o.idOs';
        case 'numero_os':
          return 'o.numero_os';
        case 'cliente':
          return 'c.nomeCliente COLLATE NOCASE';
        case 'numero_cadastro':
          return 'c.numero_cadastro';
        case 'valor':
          return 'o.valorTotal';
        case 'data':
        default:
          return "COALESCE(o.dataInicial, '0000-00-00')";
      }
    })();
    const sortDir = params.dir === 'asc' ? 'ASC' : 'DESC';

    const rows = db
      .prepare(`
        SELECT
          o.idOs,
          o.numero_os,
          o.dataInicial,
          o.dataFinal,
          o.garantia,
          o.status,
          o.faturado,
          o.valorTotal,
          o.desconto,
          o.valor_desconto,
          o.tipo_desconto,
          o.clientes_id,
          o.idCarros,
          o.lancamento,
          o.tecnico_nome,
          o.estoque_baixado,
          o.proxima_data_manutencao,
          c.numero_cadastro,
          c.nomeCliente,
          c.veiculo AS cliVeiculo,
          c.placa AS cliPlaca,
          car.carro AS carModelo,
          car.montadora AS carMontadora,
          car.placa AS carPlaca,
          car.cor AS carCor
        FROM os o
        INNER JOIN clientes c ON c.idClientes = o.clientes_id
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        ORDER BY ${sortCol} ${sortDir}, o.numero_os ${sortDir}, o.idOs ${sortDir}
      `)
      .all() as Array<Record<string, unknown>>;

    const srvRows = db
      .prepare(`
        SELECT
          so.os_id,
          COALESCE(NULLIF(TRIM(so.servico), ''), s.nome, 'Serviço #' || so.servicos_id) AS nome
        FROM servicos_os so
        LEFT JOIN servicos s ON s.idServicos = so.servicos_id
        ORDER BY so.idServicos_os ASC
      `)
      .all() as Array<{ os_id: number; nome: string }>;

    const srvByOs = new Map<number, string[]>();
    for (const sr of srvRows) {
      const list = srvByOs.get(sr.os_id) ?? [];
      list.push(sr.nome);
      srvByOs.set(sr.os_id, list);
    }

    const prodCostRows = db
      .prepare(`
        SELECT os_id, COUNT(*) AS qtdItens, COALESCE(SUM(subTotal), 0) AS custoInsumos
        FROM produtos_os
        GROUP BY os_id
      `)
      .all() as Array<{ os_id: number; qtdItens: number; custoInsumos: number }>;
    const costByOs = new Map<number, number>();
    const prodCountByOs = new Map<number, number>();
    for (const pr of prodCostRows) {
      costByOs.set(Number(pr.os_id), Number(pr.custoInsumos ?? 0));
      prodCountByOs.set(Number(pr.os_id), Number(pr.qtdItens ?? 0));
    }

    const osSeqRow = db
      .prepare('SELECT ultimo_numero FROM os_sequencia WHERE id = 1')
      .get() as { ultimo_numero: number } | undefined;

    const yearsSet = new Set<string>();
    const statusesSet = new Set<string>();

    const all = rows.map((r) => {
      const idOs = Number(r.idOs);
      const numero_os = Number(r.numero_os ?? idOs);
      const dataInicial = r.dataInicial ? String(r.dataInicial) : null;
      if (dataInicial && dataInicial.length >= 4) yearsSet.add(dataInicial.slice(0, 4));
      const status = String(r.status || 'Aberto');
      statusesSet.add(status);
      const hasCar = Number(r.idCarros) > 0 && (Boolean(r.carModelo) || Boolean(r.carPlaca));
      const valorTotal = Number(r.valorTotal ?? 0);
      const custoInsumos = Number((costByOs.get(idOs) ?? 0).toFixed(2));
      return {
        idOs,
        numero_os,
        dataInicial,
        dataFinal: r.dataFinal ? String(r.dataFinal) : null,
        garantia: String(r.garantia ?? ''),
        status,
        faturado: Number(r.faturado) === 1,
        lancamentoId: r.lancamento !== null && r.lancamento !== undefined ? Number(r.lancamento) : null,
        tecnicoNome: String(r.tecnico_nome ?? ''),
        estoqueBaixado: Number(r.estoque_baixado ?? 0) === 1,
        produtosCount: prodCountByOs.get(idOs) ?? 0,
        valorTotal,
        custoInsumos,
        margemOs: Number((valorTotal - custoInsumos).toFixed(2)),
        desconto: Number(r.desconto ?? 0),
        valorDesconto: Number(r.valor_desconto ?? 0),
        clientes_id: Number(r.clientes_id),
        clienteNumeroCadastro: Number(r.numero_cadastro),
        clienteNome: String(r.nomeCliente ?? ''),
        idCarros: Number(r.idCarros ?? 0),
        veiculo: hasCar
          ? [r.carMontadora, r.carModelo].filter(Boolean).join(' ')
          : String(r.cliVeiculo ?? ''),
        placa: hasCar ? String(r.carPlaca ?? '') : String(r.cliPlaca ?? ''),
        cor: hasCar ? String(r.carCor ?? '') : '',
        vehicleFallbackUsed: !hasCar,
        servicosResumo: srvByOs.get(idOs) ?? [],
        proximaDataManutencao: r.proxima_data_manutencao
          ? String(r.proxima_data_manutencao)
          : null,
      };
    });

    const qRaw = (params.search || '').trim();
    const q = normSearch(qRaw);
    const qDigits = qRaw.replace(/\D/g, '');
    const qAlnum = qRaw.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    const osExplicit = qRaw.match(/^os[\s#-]*(\d+)$/i);
    const cadExplicit = qRaw.match(/^#(\d+)$/);
    const stFilter = (params.status || 'todos').toLowerCase();
    const fatFilter = (params.faturado || 'todos').toLowerCase();
    const yearFilter = params.year || 'todos';

    const filtered = all.filter((o) => {
      if (stFilter !== 'todos' && o.status.toLowerCase() !== stFilter) return false;
      if (fatFilter === 'sim' && !o.faturado) return false;
      if (fatFilter === 'nao' && o.faturado) return false;
      if (yearFilter !== 'todos' && !(o.dataInicial || '').startsWith(yearFilter)) return false;
      if (!q) return true;
      if (osExplicit) {
        const target = Number.parseInt(osExplicit[1], 10);
        return o.numero_os === target || o.idOs === target;
      }
      if (cadExplicit) return o.clienteNumeroCadastro === Number.parseInt(cadExplicit[1], 10);
      const plateClean = o.placa.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      const numMatch =
        /^\d+$/.test(qRaw) &&
        (o.numero_os === Number.parseInt(qDigits, 10) || o.idOs === Number.parseInt(qDigits, 10));
      return (
        numMatch ||
        String(o.numero_os) === q ||
        String(o.numero_os).padStart(2, '0') === q ||
        String(o.idOs) === q ||
        String(o.clienteNumeroCadastro) === q ||
        normSearch(o.clienteNome).includes(q) ||
        normSearch(o.tecnicoNome).includes(q) ||
        normSearch(o.veiculo).includes(q) ||
        o.placa.toLowerCase().includes(q) ||
        (qAlnum.length >= 2 && plateClean.includes(qAlnum)) ||
        o.servicosResumo.some((s) => normSearch(s).includes(q))
      );
    });

    const metrics = {
      total: all.length,
      faturadas: all.filter((o) => o.faturado || o.status.toLowerCase() === 'faturado').length,
      abertas: all.filter(
        (o) => !['faturado', 'finalizado', 'cancelado'].includes(o.status.toLowerCase())
      ).length,
      canceladas: all.filter((o) => o.status.toLowerCase() === 'cancelado').length,
      valorTotal: all.reduce(
        (s, o) => (o.status.toLowerCase() === 'cancelado' ? s : s + o.valorTotal),
        0
      ),
      valorFiltrado: filtered.reduce(
        (s, o) => (o.status.toLowerCase() === 'cancelado' ? s : s + o.valorTotal),
        0
      ),
      nextNumeroOs: (osSeqRow?.ultimo_numero ?? all.length) + 1,
    };

    return {
      orders: filtered,
      metrics,
      years: Array.from(yearsSet).sort((a, b) => b.localeCompare(a)),
      statuses: Array.from(statusesSet).sort((a, b) => a.localeCompare(b)),
    };
  }

  private consumeServiceProductsForOs(
    db: DatabaseSync,
    osId: number,
    services: Array<{ servicos_id: number; quantidade: number }>,
    extraProducts: Array<{ produtos_id: number; quantidade: number }> = [],
    actorName = 'Sistema'
  ): {
    consumedCount: number;
    stockWarnings: Array<{
      produtos_id: number;
      descricao: string;
      unidade: string;
      necessario: number;
      disponivel: number;
    }>;
  } {
    const qtyByProd = new Map<number, number>();

    const recipeStmt = db.prepare(`
      SELECT produtos_id, quantidade
      FROM servico_produtos
      WHERE servicos_id = ?
    `);
    for (const srv of services) {
      if (!srv.servicos_id || srv.servicos_id <= 0) continue;
      const rows = recipeStmt.all(srv.servicos_id) as Array<{
        produtos_id: number;
        quantidade: number;
      }>;
      for (const r of rows) {
        const pid = Number(r.produtos_id);
        const q = Math.max(0, Number(r.quantidade ?? 0)) * Math.max(1, Number(srv.quantidade ?? 1));
        if (pid > 0 && q > 0) {
          qtyByProd.set(pid, (qtyByProd.get(pid) ?? 0) + q);
        }
      }
    }

    for (const ep of extraProducts) {
      const pid = Math.trunc(Number(ep.produtos_id || 0));
      const q = Math.max(0, Number(ep.quantidade || 0));
      if (pid > 0 && q > 0) {
        qtyByProd.set(pid, (qtyByProd.get(pid) ?? 0) + q);
      }
    }

    if (qtyByProd.size === 0) return { consumedCount: 0, stockWarnings: [] };

    const osRow = db
      .prepare('SELECT numero_os FROM os WHERE idOs = ?')
      .get(osId) as { numero_os: number | null } | undefined;
    const osCode = `OS ${String(osRow?.numero_os ?? osId).padStart(2, '0')}`;

    const prodStmt = db.prepare(
      'SELECT idProdutos, descricao, unidade, precoCompra, precoVenda, estoque FROM produtos WHERE idProdutos = ?'
    );
    const insProdOs = db.prepare(`
      INSERT INTO produtos_os (quantidade, descricao, preco, os_id, produtos_id, subTotal)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const updStock = db.prepare('UPDATE produtos SET estoque = ? WHERE idProdutos = ?');

    let consumedCount = 0;
    const stockWarnings: Array<{
      produtos_id: number;
      descricao: string;
      unidade: string;
      necessario: number;
      disponivel: number;
    }> = [];

    for (const [pid, rawQty] of qtyByProd.entries()) {
      const prod = prodStmt.get(pid) as
        | {
            idProdutos: number;
            descricao: string;
            unidade: string;
            precoCompra: number | null;
            precoVenda: number;
            estoque: number;
          }
        | undefined;
      if (!prod) continue;
      const unitQty = Math.max(1, Math.round(rawQty));
      const prevStock = Math.trunc(Number(prod.estoque ?? 0));
      if (prevStock < unitQty) {
        stockWarnings.push({
          produtos_id: pid,
          descricao: prod.descricao,
          unidade: prod.unidade || 'UNID',
          necessario: unitQty,
          disponivel: prevStock,
        });
      }
      const nextStock = Math.max(0, prevStock - unitQty);
      const unitCost =
        prod.precoCompra !== null && Number(prod.precoCompra) > 0
          ? Number(prod.precoCompra)
          : Number(prod.precoVenda ?? 0);
      const subTotal = Number((unitCost * rawQty).toFixed(2));
      insProdOs.run(unitQty, prod.descricao, Number(unitCost.toFixed(2)), osId, pid, subTotal);
      updStock.run(nextStock, pid);
      this.logStockMovement(db, {
        produtos_id: pid,
        tipo: 'baixa_os',
        quantidade: unitQty,
        saldo_anterior: prevStock,
        saldo_posterior: nextStock,
        os_id: osId,
        motivo: `Baixa automática na ${osCode}`,
        usuario: actorName,
      });
      consumedCount++;
    }

    if (consumedCount > 0) {
      db.prepare('UPDATE os SET estoque_baixado = 1 WHERE idOs = ?').run(osId);
    }
    return { consumedCount, stockWarnings };
  }

  private restoreOsStock(
    db: DatabaseSync,
    osId: number,
    motivoPrefix: string,
    actorName = 'Sistema'
  ): number {
    const osRow = db
      .prepare('SELECT idOs, numero_os, estoque_baixado FROM os WHERE idOs = ?')
      .get(osId) as { idOs: number; numero_os: number | null; estoque_baixado: number } | undefined;
    if (!osRow || Number(osRow.estoque_baixado ?? 0) !== 1) return 0;

    const poRows = db
      .prepare('SELECT produtos_id, quantidade FROM produtos_os WHERE os_id = ?')
      .all(osId) as Array<{ produtos_id: number; quantidade: number }>;

    const prodStmt = db.prepare('SELECT estoque FROM produtos WHERE idProdutos = ?');
    const updStock = db.prepare('UPDATE produtos SET estoque = ? WHERE idProdutos = ?');
    const osCode = `OS ${String(osRow.numero_os ?? osId).padStart(2, '0')}`;

    let restored = 0;
    for (const po of poRows) {
      const pid = Number(po.produtos_id);
      const qty = Math.max(0, Math.trunc(Number(po.quantidade ?? 0)));
      if (pid <= 0 || qty <= 0) continue;
      const prod = prodStmt.get(pid) as { estoque: number } | undefined;
      if (!prod) continue;
      const prev = Math.trunc(Number(prod.estoque ?? 0));
      const next = prev + qty;
      updStock.run(next, pid);
      this.logStockMovement(db, {
        produtos_id: pid,
        tipo: 'estorno_os',
        quantidade: qty,
        saldo_anterior: prev,
        saldo_posterior: next,
        os_id: osId,
        motivo: `${motivoPrefix} ${osCode}`,
        usuario: actorName,
      });
      restored++;
    }
    db.prepare('UPDATE os SET estoque_baixado = 0 WHERE idOs = ?').run(osId);
    return restored;
  }

  public createOs(input: Record<string, unknown>, actorName = 'Sistema') {
    const db = this.getDb();
    const clientesId = Math.trunc(safeNum(input.clientes_id, 0));
    const client = db
      .prepare('SELECT idClientes, nomeCliente FROM clientes WHERE idClientes = ?')
      .get(clientesId) as { idClientes: number; nomeCliente: string } | undefined;
    if (!client) throw new Error('Selecione um cliente válido.');

    const idCarros = Math.max(0, Math.trunc(safeNum(input.idCarros, 0)));
    const today = new Date().toISOString().slice(0, 10);
    const dataInicial = safeDate(input.dataInicial) || today;
    const proximaManut = safeDate(input.proxima_data_manutencao);
    if (proximaManut) {
      const currentYear = new Date().getFullYear();
      const maintYear = Number(proximaManut.slice(0, 4));
      if (!Number.isFinite(maintYear) || maintYear < currentYear) {
        throw new Error(`A data da próxima manutenção não pode ser anterior ao ano atual (${currentYear}).`);
      }
    }
    const allowedStatus = new Set([
      'Orçamento',
      'Aberto',
      'Em Andamento',
      'Aguardando Peças',
      'Finalizado',
      'Faturado',
      'Cancelado',
    ]);
    const rawStatus = cleanStr(input.status, 45);
    const status = allowedStatus.has(rawStatus) ? rawStatus : 'Aberto';
    const faturado = input.faturado === true || status === 'Faturado' ? 1 : 0;
    const dataFinal =
      safeDate(input.dataFinal) ||
      (status === 'Finalizado' || status === 'Faturado' ? today : null);

    const rawItems = Array.isArray(input.servicos) ? input.servicos : [];
    const parsedServices: Array<{
      servicos_id: number;
      servico: string;
      quantidade: number;
      preco: number;
      subTotal: number;
    }> = [];

    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const sid = Math.trunc(safeNum(rec.servicos_id, 0));
      const catalog = db
        .prepare('SELECT idServicos, nome, preco FROM servicos WHERE idServicos = ?')
        .get(sid) as { idServicos: number; nome: string; preco: number } | undefined;
      if (!catalog) continue;
      const quantidade = Math.max(1, safeNum(rec.quantidade, 1));
      const preco = Math.max(0, Number(safeNum(rec.preco, catalog.preco).toFixed(2)));
      const subTotal = Number((quantidade * preco).toFixed(2));
      parsedServices.push({
        servicos_id: catalog.idServicos,
        servico: cleanStr(rec.servico, 800) || catalog.nome,
        quantidade,
        preco,
        subTotal,
      });
    }

    const extraProducts: Array<{ produtos_id: number; quantidade: number }> = [];
    if (Array.isArray(input.produtos)) {
      for (const pItem of input.produtos) {
        if (!pItem || typeof pItem !== 'object') continue;
        const rec = pItem as Record<string, unknown>;
        const pid = Math.trunc(safeNum(rec.produtos_id, 0));
        const qty = Math.max(0, safeNum(rec.quantidade, 0));
        if (pid > 0 && qty > 0) extraProducts.push({ produtos_id: pid, quantidade: qty });
      }
    }

    const sumServices = parsedServices.reduce((s, x) => s + x.subTotal, 0);
    const desconto = Math.max(0, Number(safeNum(input.desconto, 0).toFixed(2)));
    const tipoDesconto = input.tipo_desconto === 'porcento' ? 'porcento' : 'real';
    const grossTotal =
      parsedServices.length > 0
        ? sumServices
        : Math.max(0, Number(safeNum(input.valorTotal, 0).toFixed(2)));
    const discountAmount =
      tipoDesconto === 'porcento'
        ? Math.min(grossTotal, Number(((grossTotal * desconto) / 100).toFixed(2)))
        : Math.min(grossTotal, desconto);
    const finalTotal = Math.max(0, Number((grossTotal - discountAmount).toFixed(2)));
    const qtdMesesRaw = input.quantidade_meses;
    const qtdMeses =
      qtdMesesRaw !== null && qtdMesesRaw !== undefined && qtdMesesRaw !== ''
        ? Math.max(0, Math.trunc(safeNum(qtdMesesRaw, 0)))
        : null;
    const bancoCouro =
      input.banco_couro === true ? 1 : input.banco_couro === false ? 0 : null;
    const tecnicoNome = cleanStr(input.tecnico_nome, 80);

    db.exec('BEGIN IMMEDIATE;');
    try {
      const osSeqRow = db
        .prepare('SELECT ultimo_numero FROM os_sequencia WHERE id = 1')
        .get() as { ultimo_numero: number } | undefined;
      const maxExistingOs = db
        .prepare('SELECT COALESCE(MAX(numero_os), 0) AS mx FROM os')
        .get() as { mx: number };
      const nextNumeroOs = Math.max(osSeqRow?.ultimo_numero ?? 0, maxExistingOs.mx) + 1;
      db.prepare('UPDATE os_sequencia SET ultimo_numero = ? WHERE id = 1').run(nextNumeroOs);

      const res = db
        .prepare(`
          INSERT INTO os (
            numero_os, agendamento_id, dataInicial, dataFinal, garantia, descricaoProduto, defeito,
            status, observacoes, laudoTecnico, tecnico_nome, estoque_baixado, valorTotal, clientes_id, lancamento,
            faturado, desconto, valor_desconto, tipo_desconto, idCarros,
            quantidade_meses, banco_couro, proxima_data_manutencao
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          nextNumeroOs,
          input.agendamento_id ? Math.trunc(safeNum(input.agendamento_id)) : null,
          dataInicial,
          dataFinal,
          cleanStr(input.garantia, 45),
          cleanMultiline(input.descricaoProduto, 4000),
          cleanMultiline(input.defeito, 4000),
          status,
          cleanMultiline(input.observacoes, 4000),
          cleanMultiline(input.laudoTecnico, 4000),
          tecnicoNome,
          finalTotal,
          clientesId,
          faturado,
          desconto,
          desconto > 0 ? finalTotal : 0,
          desconto > 0 ? tipoDesconto : '',
          idCarros,
          qtdMeses,
          bancoCouro,
          proximaManut
        );

      const newOsId = Number(res.lastInsertRowid);
      const osCode = `OS ${String(nextNumeroOs).padStart(2, '0')}`;

      const insSrv = db.prepare(`
        INSERT INTO servicos_os (servico, quantidade, preco, os_id, servicos_id, subTotal, data)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of parsedServices) {
        insSrv.run(s.servico, s.quantidade, s.preco, newOsId, s.servicos_id, s.subTotal, dataInicial);
      }

      let stockWarnings: Array<{
        produtos_id: number;
        descricao: string;
        unidade: string;
        necessario: number;
        disponivel: number;
      }> = [];
      if (input.consumirInsumos !== false && status !== 'Cancelado') {
        const consumed = this.consumeServiceProductsForOs(
          db,
          newOsId,
          parsedServices,
          extraProducts,
          actorName
        );
        stockWarnings = consumed.stockWarnings;
      }

      if (input.gerarLancamento === true && finalTotal > 0) {
        const formaPgto = cleanStr(input.forma_pgto, 100) || 'Pix';
        const lRes = db
          .prepare(`
            INSERT INTO lancamentos (
              descricao, valor, desconto, valor_desconto, tipo_desconto,
              data_vencimento, data_pagamento, baixado, cliente_fornecedor,
              forma_pgto, tipo, observacoes, clientes_id, categoria, os_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'receita', '', ?, 'Serviços de Estética', ?)
          `)
          .run(
            `Fatura de ${osCode} (ID #${newOsId})`,
            grossTotal,
            desconto,
            desconto > 0 ? finalTotal : 0,
            desconto > 0 ? tipoDesconto : '',
            dataFinal || dataInicial,
            faturado === 1 ? dataFinal || dataInicial : null,
            faturado,
            client.nomeCliente,
            formaPgto,
            clientesId,
            newOsId
          );
        db.prepare('UPDATE os SET lancamento = ? WHERE idOs = ?').run(
          Number(lRes.lastInsertRowid),
          newOsId
        );
      }

      db.exec('COMMIT;');
      return { idOs: newOsId, numero_os: nextNumeroOs, stockWarnings };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public updateOs(idOs: number, input: Record<string, unknown>, actorName = 'Sistema') {
    const db = this.getDb();
    const existing = db
      .prepare(`
        SELECT idOs, numero_os, clientes_id, status, faturado, lancamento, estoque_baixado,
               dataInicial, dataFinal, proxima_data_manutencao
        FROM os WHERE idOs = ?
      `)
      .get(idOs) as
      | {
          idOs: number;
          numero_os: number | null;
          clientes_id: number;
          status: string;
          faturado: number;
          lancamento: number | null;
          estoque_baixado: number;
          dataInicial: string | null;
          dataFinal: string | null;
          proxima_data_manutencao: string | null;
        }
      | undefined;
    if (!existing) throw new Error('Ordem de serviço não encontrada.');

    const clientesId = Math.trunc(safeNum(input.clientes_id, existing.clientes_id));
    const client = db
      .prepare('SELECT idClientes, nomeCliente FROM clientes WHERE idClientes = ?')
      .get(clientesId) as { idClientes: number; nomeCliente: string } | undefined;
    if (!client) throw new Error('Selecione um cliente válido.');

    const idCarros = Math.max(0, Math.trunc(safeNum(input.idCarros, 0)));
    const today = new Date().toISOString().slice(0, 10);
    const dataInicial = safeDate(input.dataInicial) || existing.dataInicial || today;

    const proximaManut =
      input.proxima_data_manutencao !== undefined
        ? safeDate(input.proxima_data_manutencao)
        : existing.proxima_data_manutencao;
    if (proximaManut && proximaManut !== existing.proxima_data_manutencao) {
      const currentYear = new Date().getFullYear();
      const maintYear = Number(proximaManut.slice(0, 4));
      if (!Number.isFinite(maintYear) || maintYear < currentYear) {
        throw new Error(`A data da próxima manutenção não pode ser anterior ao ano atual (${currentYear}).`);
      }
    }

    const allowedStatus = new Set([
      'Orçamento',
      'Aberto',
      'Em Andamento',
      'Aguardando Peças',
      'Finalizado',
      'Faturado',
      'Cancelado',
    ]);
    const rawStatus = cleanStr(input.status, 45);
    const status = allowedStatus.has(rawStatus) ? rawStatus : existing.status || 'Aberto';
    const faturado =
      status === 'Cancelado'
        ? 0
        : input.faturado !== undefined
          ? input.faturado === true || status === 'Faturado'
            ? 1
            : 0
          : status === 'Faturado'
            ? 1
            : existing.faturado;
    const dataFinal =
      safeDate(input.dataFinal) ??
      (status === 'Finalizado' || status === 'Faturado' ? existing.dataFinal || today : null);

    const hasServicesPayload = Array.isArray(input.servicos);
    const parsedServices: Array<{
      servicos_id: number;
      servico: string;
      quantidade: number;
      preco: number;
      subTotal: number;
    }> = [];

    if (hasServicesPayload) {
      for (const item of input.servicos as unknown[]) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const sid = Math.trunc(safeNum(rec.servicos_id, 0));
        const catalog = db
          .prepare('SELECT idServicos, nome, preco FROM servicos WHERE idServicos = ?')
          .get(sid) as { idServicos: number; nome: string; preco: number } | undefined;
        if (!catalog) continue;
        const quantidade = Math.max(1, safeNum(rec.quantidade, 1));
        const preco = Math.max(0, Number(safeNum(rec.preco, catalog.preco).toFixed(2)));
        parsedServices.push({
          servicos_id: catalog.idServicos,
          servico: cleanStr(rec.servico, 800) || catalog.nome,
          quantidade,
          preco,
          subTotal: Number((quantidade * preco).toFixed(2)),
        });
      }
    }

    const extraProducts: Array<{ produtos_id: number; quantidade: number }> = [];
    if (Array.isArray(input.produtos)) {
      for (const pItem of input.produtos) {
        if (!pItem || typeof pItem !== 'object') continue;
        const rec = pItem as Record<string, unknown>;
        const pid = Math.trunc(safeNum(rec.produtos_id, 0));
        const qty = Math.max(0, safeNum(rec.quantidade, 0));
        if (pid > 0 && qty > 0) extraProducts.push({ produtos_id: pid, quantidade: qty });
      }
    }

    const sumServices = parsedServices.reduce((s, x) => s + x.subTotal, 0);
    const desconto = Math.max(0, Number(safeNum(input.desconto, 0).toFixed(2)));
    const tipoDesconto = input.tipo_desconto === 'porcento' ? 'porcento' : 'real';
    const grossTotal =
      hasServicesPayload && parsedServices.length > 0
        ? sumServices
        : Math.max(0, Number(safeNum(input.valorTotal, 0).toFixed(2)));
    const discountAmount =
      tipoDesconto === 'porcento'
        ? Math.min(grossTotal, Number(((grossTotal * desconto) / 100).toFixed(2)))
        : Math.min(grossTotal, desconto);
    const finalTotal = Math.max(0, Number((grossTotal - discountAmount).toFixed(2)));

    const qtdMesesRaw = input.quantidade_meses;
    const qtdMeses =
      qtdMesesRaw !== null && qtdMesesRaw !== undefined && qtdMesesRaw !== ''
        ? Math.max(0, Math.trunc(safeNum(qtdMesesRaw, 0)))
        : null;
    const bancoCouro =
      input.banco_couro === true ? 1 : input.banco_couro === false ? 0 : null;
    const tecnicoNome = cleanStr(input.tecnico_nome, 80);

    db.exec('BEGIN IMMEDIATE;');
    try {
      let stockWarnings: Array<{
        produtos_id: number;
        descricao: string;
        unidade: string;
        necessario: number;
        disponivel: number;
      }> = [];

      db.prepare(`
        UPDATE os SET
          clientes_id = ?, idCarros = ?, dataInicial = ?, dataFinal = ?, garantia = ?,
          descricaoProduto = ?, defeito = ?, status = ?, observacoes = ?, laudoTecnico = ?,
          tecnico_nome = ?, valorTotal = ?, faturado = ?, desconto = ?, valor_desconto = ?,
          tipo_desconto = ?, quantidade_meses = ?, banco_couro = ?, proxima_data_manutencao = ?
        WHERE idOs = ?
      `).run(
        clientesId,
        idCarros,
        dataInicial,
        dataFinal,
        cleanStr(input.garantia, 45),
        cleanMultiline(input.descricaoProduto, 4000),
        cleanMultiline(input.defeito, 4000),
        status,
        cleanMultiline(input.observacoes, 4000),
        cleanMultiline(input.laudoTecnico, 4000),
        tecnicoNome,
        finalTotal,
        faturado,
        desconto,
        desconto > 0 ? finalTotal : 0,
        desconto > 0 ? tipoDesconto : '',
        qtdMeses,
        bancoCouro,
        proximaManut,
        idOs
      );

      if (hasServicesPayload) {
        if (Number(existing.estoque_baixado ?? 0) === 1) {
          this.restoreOsStock(db, idOs, 'Edição de itens da', actorName);
        }
        db.prepare('DELETE FROM servicos_os WHERE os_id = ?').run(idOs);
        db.prepare('DELETE FROM produtos_os WHERE os_id = ?').run(idOs);

        const insSrv = db.prepare(`
          INSERT INTO servicos_os (servico, quantidade, preco, os_id, servicos_id, subTotal, data)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const s of parsedServices) {
          insSrv.run(s.servico, s.quantidade, s.preco, idOs, s.servicos_id, s.subTotal, dataInicial);
        }

        if (input.consumirInsumos !== false && status !== 'Cancelado') {
          const consumed = this.consumeServiceProductsForOs(
            db,
            idOs,
            parsedServices,
            extraProducts,
            actorName
          );
          stockWarnings = consumed.stockWarnings;
        }
      } else if (status === 'Cancelado' && Number(existing.estoque_baixado ?? 0) === 1) {
        this.restoreOsStock(db, idOs, 'Cancelamento da', actorName);
      }

      db.exec('COMMIT;');
      return { ok: true, idOs, stockWarnings };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public updateOsStatus(
    idOs: number,
    rawStatus: string,
    options?:
      | boolean
      | {
          faturado?: boolean;
          gerarLancamento?: boolean;
          forma_pgto?: string;
          data_pagamento?: string;
        },
    actorName = 'Sistema'
  ) {
    const db = this.getDb();
    const allowed = new Set([
      'Orçamento',
      'Aberto',
      'Em Andamento',
      'Aguardando Peças',
      'Finalizado',
      'Faturado',
      'Cancelado',
    ]);
    const status = cleanStr(rawStatus, 45);
    if (!allowed.has(status)) throw new Error('Status de OS inválido.');

    const opts = typeof options === 'boolean' ? { faturado: options } : options ?? {};

    const cur = db
      .prepare(`
        SELECT o.idOs, o.numero_os, o.status, o.faturado, o.dataInicial, o.dataFinal,
               o.valorTotal, o.desconto, o.valor_desconto, o.tipo_desconto,
               o.clientes_id, o.lancamento, o.estoque_baixado,
               c.nomeCliente
        FROM os o
        INNER JOIN clientes c ON c.idClientes = o.clientes_id
        WHERE o.idOs = ?
      `)
      .get(idOs) as
      | {
          idOs: number;
          numero_os: number | null;
          status: string;
          faturado: number;
          dataInicial: string | null;
          dataFinal: string | null;
          valorTotal: number;
          desconto: number;
          valor_desconto: number;
          tipo_desconto: string;
          clientes_id: number;
          lancamento: number | null;
          estoque_baixado: number;
          nomeCliente: string;
        }
      | undefined;
    if (!cur) throw new Error('OS não encontrada.');

    const today = new Date().toISOString().slice(0, 10);
    let fatVal =
      status === 'Cancelado'
        ? 0
        : opts.faturado !== undefined
          ? opts.faturado
            ? 1
            : 0
          : status === 'Faturado'
            ? 1
            : cur.faturado;
    const nextDataFinal =
      status === 'Finalizado' || status === 'Faturado' ? cur.dataFinal || today : cur.dataFinal;

    db.exec('BEGIN IMMEDIATE;');
    try {
      let stockRestoredCount = 0;
      let lancamentoId: number | null = cur.lancamento ? Number(cur.lancamento) : null;

      if (status === 'Cancelado') {
        stockRestoredCount = this.restoreOsStock(db, idOs, 'Cancelamento da', actorName);
      } else if (cur.status === 'Cancelado' && Number(cur.estoque_baixado ?? 0) === 0) {
        // Reactivating a previously canceled OS that still has produtos_os rows
        const poRows = db
          .prepare('SELECT produtos_id, quantidade FROM produtos_os WHERE os_id = ?')
          .all(idOs) as Array<{ produtos_id: number; quantidade: number }>;
        if (poRows.length > 0) {
          const prodStmt = db.prepare('SELECT estoque FROM produtos WHERE idProdutos = ?');
          const updStock = db.prepare('UPDATE produtos SET estoque = ? WHERE idProdutos = ?');
          const osCode = `OS ${String(cur.numero_os ?? idOs).padStart(2, '0')}`;
          for (const po of poRows) {
            const p = prodStmt.get(po.produtos_id) as { estoque: number } | undefined;
            if (!p) continue;
            const prev = Math.trunc(Number(p.estoque ?? 0));
            const next = Math.max(0, prev - Math.max(1, Math.trunc(po.quantidade)));
            updStock.run(next, po.produtos_id);
            this.logStockMovement(db, {
              produtos_id: po.produtos_id,
              tipo: 'baixa_os',
              quantidade: Math.max(1, Math.trunc(po.quantidade)),
              saldo_anterior: prev,
              saldo_posterior: next,
              os_id: idOs,
              motivo: `Reabertura da ${osCode}`,
              usuario: actorName,
            });
          }
          db.prepare('UPDATE os SET estoque_baixado = 1 WHERE idOs = ?').run(idOs);
        }
      }

      if (opts.gerarLancamento === true && status !== 'Cancelado') {
        const payDate = safeDate(opts.data_pagamento) || nextDataFinal || today;
        const formaPgto = cleanStr(opts.forma_pgto, 100) || 'Pix';
        const osCode = `OS ${String(cur.numero_os ?? idOs).padStart(2, '0')}`;

        if (!lancamentoId && Number(cur.valorTotal ?? 0) > 0) {
          const gross = Number(cur.valorTotal ?? 0);
          const lRes = db
            .prepare(`
              INSERT INTO lancamentos (
                descricao, valor, desconto, valor_desconto, tipo_desconto,
                data_vencimento, data_pagamento, baixado, cliente_fornecedor,
                forma_pgto, tipo, observacoes, clientes_id, categoria, os_id
              ) VALUES (?, ?, 0, 0, '', ?, ?, 1, ?, ?, 'receita', '', ?, 'Serviços de Estética', ?)
            `)
            .run(
              `Fatura de ${osCode} (ID #${idOs})`,
              gross,
              payDate,
              payDate,
              cur.nomeCliente,
              formaPgto,
              cur.clientes_id,
              idOs
            );
          lancamentoId = Number(lRes.lastInsertRowid);
          fatVal = 1;
        } else if (lancamentoId) {
          db.prepare(
            'UPDATE lancamentos SET baixado = 1, data_pagamento = COALESCE(data_pagamento, ?), forma_pgto = ? WHERE idLancamentos = ?'
          ).run(payDate, formaPgto, lancamentoId);
          fatVal = 1;
        }
      }

      db.prepare('UPDATE os SET status = ?, faturado = ?, dataFinal = ?, lancamento = ? WHERE idOs = ?').run(
        status,
        fatVal,
        nextDataFinal,
        lancamentoId,
        idOs
      );

      db.exec('COMMIT;');
      return {
        ok: true,
        status,
        faturado: fatVal === 1,
        stockRestoredCount,
        lancamentoId,
      };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public addOsAnotacao(idOs: number, rawAnotacao: string, actorName = 'Sistema') {
    const db = this.getDb();
    const exists = db.prepare('SELECT idOs FROM os WHERE idOs = ?').get(idOs);
    if (!exists) throw new Error('OS não encontrada.');
    const anotacao = cleanMultiline(rawAnotacao, 2000);
    if (!anotacao) throw new Error('Escreva o texto da anotação antes de salvar.');
    const finalText = actorName && actorName !== 'Sistema' ? `[${actorName}] ${anotacao}` : anotacao;
    const dataHora = nowDateTimeSQL();
    const res = db
      .prepare('INSERT INTO anotacoes_os (anotacao, data_hora, os_id) VALUES (?, ?, ?)')
      .run(finalText, dataHora, idOs);
    return {
      ok: true,
      anotacao: {
        idAnotacoes: Number(res.lastInsertRowid),
        anotacao: finalText,
        dataHora,
      },
    };
  }

  /* ========================= LANÇAMENTOS (lancamentos) ========================= */
  public listLancamentos(params: {
    search?: string;
    tipo?: string;
    baixado?: string;
    forma?: string;
    categoria?: string;
    year?: string;
    sort?: string;
    dir?: string;
  }) {
    const db = this.getDb();
    const sortCol = (() => {
      switch (params.sort) {
        case 'valor':
          return 'CASE WHEN l.valor_desconto > 0 THEN l.valor_desconto ELSE l.valor END';
        case 'id':
          return 'l.idLancamentos';
        case 'cliente':
          return 'COALESCE(c.nomeCliente, l.cliente_fornecedor) COLLATE NOCASE';
        case 'data':
        default:
          return "COALESCE(l.data_vencimento, l.data_pagamento, '0000-00-00')";
      }
    })();
    const sortDir = params.dir === 'asc' ? 'ASC' : 'DESC';

    const rows = db
      .prepare(`
        SELECT
          l.*,
          c.numero_cadastro,
          c.nomeCliente AS cliNomeAtual
        FROM lancamentos l
        LEFT JOIN clientes c ON c.idClientes = l.clientes_id
        ORDER BY ${sortCol} ${sortDir}, l.idLancamentos DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const yearsSet = new Set<string>();
    const formasSet = new Set<string>();
    const categoriasSet = new Set<string>();

    const all = rows.map((r) => {
      const valor = Number(r.valor ?? 0);
      const valorDesconto = Number(r.valor_desconto ?? 0);
      const valorLiquido = valorDesconto > 0 ? valorDesconto : valor;
      const dataVencimento = r.data_vencimento ? String(r.data_vencimento) : null;
      const dataPagamento = r.data_pagamento ? String(r.data_pagamento) : null;
      const refDate = dataVencimento || dataPagamento || '';
      if (refDate.length >= 4) yearsSet.add(refDate.slice(0, 4));
      const formaPgto = String(r.forma_pgto ?? '').trim();
      if (formaPgto) formasSet.add(formaPgto);
      const categoria = String(r.categoria ?? '').trim() || (
        String(r.tipo || '').toLowerCase() === 'despesa' ? 'Despesas Gerais' : 'Serviços de Estética'
      );
      categoriasSet.add(categoria);
      return {
        idLancamentos: Number(r.idLancamentos),
        descricao: String(r.descricao ?? ''),
        valor,
        desconto: Number(r.desconto ?? 0),
        valor_desconto: valorDesconto,
        tipo_desconto: String(r.tipo_desconto ?? ''),
        valorLiquido,
        data_vencimento: dataVencimento,
        data_pagamento: dataPagamento,
        baixado: Number(r.baixado) === 1,
        cliente_fornecedor: String(r.cliNomeAtual || r.cliente_fornecedor || ''),
        clientes_id: r.clientes_id !== null && r.clientes_id !== undefined ? Number(r.clientes_id) : null,
        clienteNumeroCadastro: r.numero_cadastro !== null && r.numero_cadastro !== undefined
          ? Number(r.numero_cadastro)
          : null,
        forma_pgto: formaPgto,
        tipo: String(r.tipo || 'receita').toLowerCase(),
        categoria,
        parcela_atual: r.parcela_atual !== null && r.parcela_atual !== undefined ? Number(r.parcela_atual) : null,
        parcela_total: r.parcela_total !== null && r.parcela_total !== undefined ? Number(r.parcela_total) : null,
        os_id: r.os_id !== null && r.os_id !== undefined ? Number(r.os_id) : null,
        observacoes: String(r.observacoes ?? ''),
      };
    });

    const q = normSearch(params.search || '');
    const tipoFilter = (params.tipo || 'todos').toLowerCase();
    const baixFilter = (params.baixado || 'todos').toLowerCase();
    const formaFilter = (params.forma || 'todos').toLowerCase();
    const catFilter = (params.categoria || 'todos').toLowerCase();
    const yearFilter = params.year || 'todos';

    const filtered = all.filter((l) => {
      if (tipoFilter !== 'todos' && l.tipo !== tipoFilter) return false;
      if (baixFilter === 'pago' && !l.baixado) return false;
      if (baixFilter === 'aberto' && l.baixado) return false;
      if (formaFilter !== 'todos' && l.forma_pgto.toLowerCase() !== formaFilter) return false;
      if (catFilter !== 'todos' && l.categoria.toLowerCase() !== catFilter) return false;
      if (yearFilter !== 'todos') {
        const ref = l.data_vencimento || l.data_pagamento || '';
        if (!ref.startsWith(yearFilter)) return false;
      }
      if (!q) return true;
      return (
        normSearch(l.descricao).includes(q) ||
        normSearch(l.cliente_fornecedor).includes(q) ||
        normSearch(l.forma_pgto).includes(q) ||
        normSearch(l.categoria).includes(q) ||
        normSearch(l.observacoes).includes(q) ||
        String(l.idLancamentos) === q ||
        (l.clienteNumeroCadastro !== null && String(l.clienteNumeroCadastro) === q.replace(/^#/, ''))
      );
    });

    const calcTotals = (list: typeof all) => {
      let receitasPagas = 0;
      let despesasPagas = 0;
      let receitasAbertas = 0;
      let despesasAbertas = 0;
      const catMap = new Map<string, { categoria: string; tipo: string; pago: number; aberto: number; qtd: number }>();

      for (const l of list) {
        if (l.tipo === 'despesa') {
          if (l.baixado) despesasPagas += l.valorLiquido;
          else despesasAbertas += l.valorLiquido;
        } else {
          if (l.baixado) receitasPagas += l.valorLiquido;
          else receitasAbertas += l.valorLiquido;
        }
        const key = `${l.tipo}:${l.categoria}`;
        const curCat = catMap.get(key) ?? {
          categoria: l.categoria,
          tipo: l.tipo,
          pago: 0,
          aberto: 0,
          qtd: 0,
        };
        curCat.qtd++;
        if (l.baixado) curCat.pago += l.valorLiquido;
        else curCat.aberto += l.valorLiquido;
        catMap.set(key, curCat);
      }
      return {
        receitasPagas,
        despesasPagas,
        saldoRealizado: receitasPagas - despesasPagas,
        receitasAbertas,
        despesasAbertas,
        totalAbertos: list.filter((x) => !x.baixado).length,
        categoryBreakdown: Array.from(catMap.values()).sort(
          (a, b) => b.pago + b.aberto - (a.pago + a.aberto)
        ),
      };
    };

    const totals = calcTotals(filtered);
    return {
      lancamentos: filtered,
      metrics: {
        total: all.length,
        filteredCount: filtered.length,
        receitasPagas: totals.receitasPagas,
        despesasPagas: totals.despesasPagas,
        saldoRealizado: totals.saldoRealizado,
        receitasAbertas: totals.receitasAbertas,
        despesasAbertas: totals.despesasAbertas,
        totalAbertos: totals.totalAbertos,
      },
      categoryBreakdown: totals.categoryBreakdown,
      years: Array.from(yearsSet).sort((a, b) => b.localeCompare(a)),
      formas: Array.from(formasSet).sort((a, b) => a.localeCompare(b)),
      categorias: Array.from(categoriasSet).sort((a, b) => a.localeCompare(b)),
    };
  }

  public createLancamento(input: Record<string, unknown>) {
    const db = this.getDb();
    const descricao = cleanStr(input.descricao, 230);
    if (!descricao) throw new Error('Informe a descrição do lançamento.');

    const valor = Math.max(0, Number(safeNum(input.valor, 0).toFixed(2)));
    if (valor <= 0) throw new Error('Informe um valor maior que zero.');

    const desconto = Math.max(0, Number(safeNum(input.desconto, 0).toFixed(2)));
    const tipoDesconto = input.tipo_desconto === 'porcento' ? 'porcento' : 'real';
    const descAmt =
      tipoDesconto === 'porcento'
        ? Math.min(valor, Number(((valor * desconto) / 100).toFixed(2)))
        : Math.min(valor, desconto);
    const valorLiquidoBase = desconto > 0 ? Math.max(0, Number((valor - descAmt).toFixed(2))) : valor;

    const today = new Date().toISOString().slice(0, 10);
    const dataVenc = safeDate(input.data_vencimento) || today;
    const baixadoFirst = input.baixado === true ? 1 : 0;
    const dataPagFirst = baixadoFirst === 1 ? safeDate(input.data_pagamento) || dataVenc : null;
    const tipo = input.tipo === 'despesa' ? 'despesa' : 'receita';
    const categoria =
      cleanStr(input.categoria, 80) ||
      (tipo === 'despesa' ? 'Despesas Gerais' : 'Serviços de Estética');

    const rawCliId =
      input.clientes_id !== null && input.clientes_id !== undefined && input.clientes_id !== ''
        ? Math.trunc(safeNum(input.clientes_id, 0))
        : null;
    let clientesId: number | null = null;
    let cliNome = cleanStr(input.cliente_fornecedor, 255);
    if (rawCliId && rawCliId > 0) {
      const cli = db
        .prepare('SELECT idClientes, nomeCliente FROM clientes WHERE idClientes = ?')
        .get(rawCliId) as { idClientes: number; nomeCliente: string } | undefined;
      if (cli) {
        clientesId = cli.idClientes;
        if (!cliNome) cliNome = cli.nomeCliente;
      }
    }

    const modoRepeticao = cleanStr(input.modoRepeticao, 20) || 'unico';
    const count =
      modoRepeticao === 'parcelar' || modoRepeticao === 'recorrente'
        ? Math.max(1, Math.min(24, Math.trunc(safeNum(input.parcelas, 1))))
        : 1;

    const formaPgto = cleanStr(input.forma_pgto, 100) || 'Pix';
    const obs = cleanMultiline(input.observacoes, 1000);

    const insStmt = db.prepare(`
      INSERT INTO lancamentos (
        descricao, valor, desconto, valor_desconto, tipo_desconto,
        data_vencimento, data_pagamento, baixado, cliente_fornecedor,
        forma_pgto, tipo, observacoes, clientes_id, categoria, parcela_atual, parcela_total
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const createdIds: number[] = [];
    db.exec('BEGIN IMMEDIATE;');
    try {
      if (count === 1) {
        const res = insStmt.run(
          descricao,
          valor,
          desconto,
          desconto > 0 ? valorLiquidoBase : 0,
          desconto > 0 ? tipoDesconto : '',
          dataVenc,
          dataPagFirst,
          baixadoFirst,
          cliNome,
          formaPgto,
          tipo,
          obs,
          clientesId,
          categoria,
          null,
          null
        );
        createdIds.push(Number(res.lastInsertRowid));
      } else if (modoRepeticao === 'parcelar') {
        const baseInstallment = Math.floor((valorLiquidoBase / count) * 100) / 100;
        const remainder = Number((valorLiquidoBase - baseInstallment * count).toFixed(2));
        for (let i = 1; i <= count; i++) {
          const itemValor = i === 1 ? Number((baseInstallment + remainder).toFixed(2)) : baseInstallment;
          const vencI = addMonthsToIso(dataVenc, i - 1);
          const isPaid = i === 1 ? baixadoFirst : 0;
          const pagI = isPaid === 1 ? dataPagFirst : null;
          const res = insStmt.run(
            `${descricao} (${i}/${count})`,
            itemValor,
            0,
            0,
            '',
            vencI,
            pagI,
            isPaid,
            cliNome,
            formaPgto,
            tipo,
            obs,
            clientesId,
            categoria,
            i,
            count
          );
          createdIds.push(Number(res.lastInsertRowid));
        }
      } else {
        // Mensal recorrente: mesmo valor repetido por N meses
        for (let i = 1; i <= count; i++) {
          const vencI = addMonthsToIso(dataVenc, i - 1);
          const isPaid = i === 1 ? baixadoFirst : 0;
          const pagI = isPaid === 1 ? dataPagFirst : null;
          const res = insStmt.run(
            `${descricao} (${i}/${count})`,
            valor,
            desconto,
            desconto > 0 ? valorLiquidoBase : 0,
            desconto > 0 ? tipoDesconto : '',
            vencI,
            pagI,
            isPaid,
            cliNome,
            formaPgto,
            tipo,
            obs,
            clientesId,
            categoria,
            i,
            count
          );
          createdIds.push(Number(res.lastInsertRowid));
        }
      }
      db.exec('COMMIT;');
      return {
        idLancamentos: createdIds[0],
        createdIds,
        createdCount: createdIds.length,
      };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public updateLancamento(idLancamentos: number, input: Record<string, unknown>) {
    const db = this.getDb();
    const existing = db
      .prepare('SELECT idLancamentos FROM lancamentos WHERE idLancamentos = ?')
      .get(idLancamentos);
    if (!existing) throw new Error('Lançamento não encontrado.');

    const descricao = cleanStr(input.descricao, 255);
    if (!descricao) throw new Error('Informe a descrição do lançamento.');
    const valor = Math.max(0, Number(safeNum(input.valor, 0).toFixed(2)));
    if (valor <= 0) throw new Error('Informe um valor maior que zero.');

    const desconto = Math.max(0, Number(safeNum(input.desconto, 0).toFixed(2)));
    const tipoDesconto = input.tipo_desconto === 'porcento' ? 'porcento' : 'real';
    const descAmt =
      tipoDesconto === 'porcento'
        ? Math.min(valor, Number(((valor * desconto) / 100).toFixed(2)))
        : Math.min(valor, desconto);
    const valorDesconto = desconto > 0 ? Math.max(0, Number((valor - descAmt).toFixed(2))) : 0;

    const today = new Date().toISOString().slice(0, 10);
    const dataVenc = safeDate(input.data_vencimento) || today;
    const baixado = input.baixado === true ? 1 : 0;
    const dataPag = baixado === 1 ? safeDate(input.data_pagamento) || dataVenc : null;
    const tipo = input.tipo === 'despesa' ? 'despesa' : 'receita';
    const categoria =
      cleanStr(input.categoria, 80) ||
      (tipo === 'despesa' ? 'Despesas Gerais' : 'Serviços de Estética');

    const rawCliId =
      input.clientes_id !== null && input.clientes_id !== undefined && input.clientes_id !== ''
        ? Math.trunc(safeNum(input.clientes_id, 0))
        : null;
    let clientesId: number | null = null;
    let cliNome = cleanStr(input.cliente_fornecedor, 255);
    if (rawCliId && rawCliId > 0) {
      const cli = db
        .prepare('SELECT idClientes, nomeCliente FROM clientes WHERE idClientes = ?')
        .get(rawCliId) as { idClientes: number; nomeCliente: string } | undefined;
      if (cli) {
        clientesId = cli.idClientes;
        if (!cliNome) cliNome = cli.nomeCliente;
      }
    }

    db.prepare(`
      UPDATE lancamentos SET
        descricao = ?, valor = ?, desconto = ?, valor_desconto = ?, tipo_desconto = ?,
        data_vencimento = ?, data_pagamento = ?, baixado = ?, cliente_fornecedor = ?,
        forma_pgto = ?, tipo = ?, observacoes = ?, clientes_id = ?, categoria = ?
      WHERE idLancamentos = ?
    `).run(
      descricao,
      valor,
      desconto,
      valorDesconto,
      desconto > 0 ? tipoDesconto : '',
      dataVenc,
      dataPag,
      baixado,
      cliNome,
      cleanStr(input.forma_pgto, 100) || 'Pix',
      tipo,
      cleanMultiline(input.observacoes, 1000),
      clientesId,
      categoria,
      idLancamentos
    );
    return { ok: true };
  }

  public toggleLancamentoBaixado(idLancamentos: number) {
    const db = this.getDb();
    const cur = db
      .prepare('SELECT baixado, data_vencimento FROM lancamentos WHERE idLancamentos = ?')
      .get(idLancamentos) as { baixado: number; data_vencimento: string | null } | undefined;
    if (!cur) throw new Error('Lançamento não encontrado.');
    const next = cur.baixado === 1 ? 0 : 1;
    const today = new Date().toISOString().slice(0, 10);
    const dataPag = next === 1 ? today : null;
    db.prepare('UPDATE lancamentos SET baixado = ?, data_pagamento = ? WHERE idLancamentos = ?').run(
      next,
      dataPag,
      idLancamentos
    );
    return { ok: true, baixado: next === 1, data_pagamento: dataPag };
  }

  public batchBaixarLancamentos(
    rawIds: unknown,
    rawDataPagamento?: string,
    rawFormaPgto?: string
  ) {
    const db = this.getDb();
    const ids = Array.isArray(rawIds)
      ? Array.from(
          new Set(
            rawIds
              .map((v) => Math.trunc(safeNum(v, 0)))
              .filter((n) => Number.isInteger(n) && n > 0)
          )
        ).slice(0, 200)
      : [];
    if (ids.length === 0) throw new Error('Selecione ao menos um lançamento em aberto.');
    const dataPag = safeDate(rawDataPagamento) || new Date().toISOString().slice(0, 10);
    const formaPgto = cleanStr(rawFormaPgto ?? '', 100);

    let updatedCount = 0;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const stmtWithForma = db.prepare(
        'UPDATE lancamentos SET baixado = 1, data_pagamento = ?, forma_pgto = ? WHERE idLancamentos = ? AND baixado = 0'
      );
      const stmtKeepForma = db.prepare(
        'UPDATE lancamentos SET baixado = 1, data_pagamento = ? WHERE idLancamentos = ? AND baixado = 0'
      );
      for (const id of ids) {
        const res = formaPgto ? stmtWithForma.run(dataPag, formaPgto, id) : stmtKeepForma.run(dataPag, id);
        updatedCount += Number(res.changes ?? 0);
      }
      db.exec('COMMIT;');
      return { ok: true, updatedCount, data_pagamento: dataPag };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public deleteLancamento(idLancamentos: number) {
    const db = this.getDb();
    const linked = db
      .prepare('SELECT idOs, numero_os FROM os WHERE lancamento = ? LIMIT 1')
      .get(idLancamentos) as { idOs: number; numero_os: number } | undefined;
    if (linked) {
      const osCode = `OS ${String(linked.numero_os ?? linked.idOs).padStart(2, '0')}`;
      return {
        ok: false,
        error: `Não é possível excluir: lançamento vinculado à ${osCode}.`,
      };
    }
    const res = db
      .prepare('DELETE FROM lancamentos WHERE idLancamentos = ?')
      .run(idLancamentos);
    if (res.changes === 0) return { ok: false, error: 'Lançamento não encontrado.' };
    return { ok: true };
  }

  /* ========================= AUDITORIA (audit_logs) ========================= */
  public recordAuditLog(params: {
    usuario_id?: number | null;
    usuario_nome?: string;
    modulo: string;
    acao: string;
    entidade: string;
    entidade_id?: number | null;
    detalhes?: string;
  }): void {
    try {
      this.getDb()
        .prepare(`
          INSERT INTO audit_logs (
            usuario_id, usuario_nome, modulo, acao, entidade, entidade_id, detalhes, criado_em
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          params.usuario_id ?? null,
          cleanStr(params.usuario_nome ?? 'Sistema', 100),
          cleanStr(params.modulo, 50),
          cleanStr(params.acao, 50),
          cleanStr(params.entidade, 50),
          params.entidade_id ?? null,
          cleanStr(params.detalhes ?? '', 400),
          nowDateTimeSQL()
        );
    } catch {
      // Never break operational requests if audit logging fails
    }
  }

  public listAuditLogs(params: { modulo?: string; search?: string; limit?: number }) {
    const db = this.getDb();
    const limit = Math.max(10, Math.min(300, Math.trunc(params.limit ?? 100)));
    const rows = db
      .prepare(`
        SELECT *
        FROM audit_logs
        ORDER BY id DESC
        LIMIT 400
      `)
      .all() as Array<Record<string, unknown>>;

    const modFilter = (params.modulo || 'todos').toLowerCase();
    const q = normSearch(params.search || '');
    const filtered = rows
      .map((r) => ({
        id: Number(r.id),
        usuario_id: r.usuario_id !== null && r.usuario_id !== undefined ? Number(r.usuario_id) : null,
        usuario_nome: String(r.usuario_nome ?? ''),
        modulo: String(r.modulo ?? ''),
        acao: String(r.acao ?? ''),
        entidade: String(r.entidade ?? ''),
        entidade_id: r.entidade_id !== null && r.entidade_id !== undefined ? Number(r.entidade_id) : null,
        detalhes: String(r.detalhes ?? ''),
        criado_em: String(r.criado_em ?? ''),
      }))
      .filter((item) => {
        if (modFilter !== 'todos' && item.modulo.toLowerCase() !== modFilter) return false;
        if (!q) return true;
        return (
          normSearch(item.usuario_nome).includes(q) ||
          normSearch(item.acao).includes(q) ||
          normSearch(item.entidade).includes(q) ||
          normSearch(item.detalhes).includes(q)
        );
      })
      .slice(0, limit);

    return { logs: filtered };
  }

  /* ========================= EMITENTE (emitente) ========================= */
  private mapEmitenteRow(row: Record<string, unknown>): DbEmitente {
    return {
      id: Number(row.id ?? 1),
      nome: String(row.nome ?? ''),
      nome_fantasia: String(row.nome_fantasia ?? ''),
      cnpj: String(row.cnpj ?? ''),
      ie: String(row.ie ?? ''),
      rua: String(row.rua ?? ''),
      numero: String(row.numero ?? ''),
      complemento: String(row.complemento ?? ''),
      bairro: String(row.bairro ?? ''),
      cidade: String(row.cidade ?? ''),
      uf: String(row.uf ?? ''),
      cep: String(row.cep ?? ''),
      telefone: String(row.telefone ?? ''),
      whatsapp: String(row.whatsapp ?? ''),
      email: String(row.email ?? ''),
      url_logo: String(row.url_logo ?? ''),
      instagram: String(row.instagram ?? ''),
      facebook: String(row.facebook ?? ''),
      youtube: String(row.youtube ?? ''),
      website: String(row.website ?? ''),
      google_business: String(row.google_business ?? ''),
      responsavel: String(row.responsavel ?? ''),
      maps_url: String(row.maps_url ?? ''),
    };
  }

  public getEmitente(): DbEmitente {
    const db = this.getDb();
    const row = db
      .prepare('SELECT * FROM emitente ORDER BY id ASC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    if (row) return this.mapEmitenteRow(row);

    db.prepare(
      `
      INSERT INTO emitente (
        id, nome, nome_fantasia, cnpj, ie, rua, numero, complemento, bairro, cidade, uf,
        telefone, whatsapp, email, url_logo, cep, instagram, facebook, youtube, website, google_business,
        responsavel, maps_url
      ) VALUES (1, '', 'STAR STUDIO CAR', '', '', '', '', '', '', '', '', '', '', '', '', '', 'https://www.instagram.com/starstudiocar/', 'https://www.facebook.com/starstudiocar/', 'https://youtube.com/@starstudiocar', 'https://www.instagram.com/starstudiocar/', 'https://maps.app.goo.gl/6HyhV8kGEzZPecz18?g_', 'Luis', 'https://maps.app.goo.gl/6HyhV8kGEzZPecz18?g_')
      `
    ).run();
    const created = db
      .prepare('SELECT * FROM emitente WHERE id = 1')
      .get() as Record<string, unknown>;
    return this.mapEmitenteRow(created);
  }

  public updateEmitente(input: Record<string, unknown>): DbEmitente {
    const db = this.getDb();
    const current = this.getEmitente();

    const nome_fantasia = cleanStr(input.nome_fantasia, 255);
    if (!nome_fantasia) {
      throw new Error('Informe o Nome Fantasia do emitente.');
    }

    const email = cleanStr(input.email, 255).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      throw new Error('Informe um e-mail comercial válido.');
    }

    const uf = cleanStr(input.uf, 20)
      .replace(/[^a-zA-Z]/g, '')
      .toUpperCase()
      .slice(0, 2);

    const website = cleanSafeWebUrl(input.website, 100, 'Website');
    const maps_url = cleanSafeWebUrl(input.maps_url, 400, 'Google Maps');

    let url_logo = cleanStr(input.url_logo, 225);
    if (url_logo && /^(?:javascript|data|vbscript):/i.test(url_logo)) {
      url_logo = '';
    }

    const nome = cleanStr(input.nome, 255);
    const cnpj = cleanStr(input.cnpj, 45);
    const ie = cleanStr(input.ie, 50);
    const rua = cleanStr(input.rua, 70);
    const numero = cleanStr(input.numero, 15);
    const complemento = cleanStr(input.complemento, 120);
    const bairro = cleanStr(input.bairro, 45);
    const cidade = cleanStr(input.cidade, 45);
    const cep = cleanStr(input.cep, 20);
    const telefone = cleanStr(input.telefone, 20);
    const whatsapp = cleanStr(input.whatsapp, 20);
    const instagram = cleanStr(input.instagram, 100);
    const facebook = cleanStr(input.facebook, 100);
    const youtube = cleanStr(input.youtube, 200);
    const google_business = cleanStr(input.google_business, 255);
    const responsavel = cleanStr(input.responsavel, 120);

    db.prepare(`
      UPDATE emitente SET
        nome = ?,
        nome_fantasia = ?,
        cnpj = ?,
        ie = ?,
        rua = ?,
        numero = ?,
        complemento = ?,
        bairro = ?,
        cidade = ?,
        uf = ?,
        cep = ?,
        telefone = ?,
        whatsapp = ?,
        email = ?,
        url_logo = ?,
        instagram = ?,
        facebook = ?,
        youtube = ?,
        website = ?,
        google_business = ?,
        responsavel = ?,
        maps_url = ?
      WHERE id = ?
    `).run(
      nome,
      nome_fantasia,
      cnpj,
      ie,
      rua,
      numero,
      complemento,
      bairro,
      cidade,
      uf,
      cep,
      telefone,
      whatsapp,
      email,
      url_logo,
      instagram,
      facebook,
      youtube,
      website,
      google_business,
      responsavel,
      maps_url,
      current.id
    );

    return this.getEmitente();
  }

  /* ========================= ORÇAMENTOS (orcamentos) ========================= */
  private addDaysToIso(isoDate: string, days: number): string {
    const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return isoDate;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    d.setUTCDate(d.getUTCDate() + Math.max(1, Math.min(365, Math.trunc(days || 7))));
    return d.toISOString().slice(0, 10);
  }

  private parseJsonArray<T>(raw: unknown): T[] {
    if (typeof raw !== 'string' || !raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  private mapOrcamentoRow(r: Record<string, unknown>) {
    const servicos = this.parseJsonArray<{
      servicos_id?: number;
      nome: string;
      category?: string;
      quantidade: number;
      precoCartao: number;
      precoPix: number;
      isCustom?: boolean;
    }>(r.servicos_json);
    const vistoriaTags = this.parseJsonArray<string>(r.vistoria_tags_json);
    const vistoriaMarks = this.parseJsonArray<{ zone: string; type: string; note?: string }>(
      r.vistoria_marks_json
    );
    const cliId = r.clientes_id !== null && r.clientes_id !== undefined ? Number(r.clientes_id) : null;
    const carId = r.idCarros !== null && r.idCarros !== undefined ? Number(r.idCarros) : null;
    const osId = r.os_id !== null && r.os_id !== undefined ? Number(r.os_id) : null;
    const numOs = r.numero_os !== null && r.numero_os !== undefined ? Number(r.numero_os) : null;

    return {
      idOrcamento: Number(r.idOrcamento),
      numero_orcamento: Number(r.numero_orcamento ?? r.idOrcamento),
      public_token: String(r.public_token || ''),
      status: String(r.status || 'pendente') as 'pendente' | 'aprovado' | 'recusado',
      clientes_id: cliId && cliId > 0 ? cliId : null,
      clienteNumeroCadastro:
        r.cliNumeroCadastro !== null && r.cliNumeroCadastro !== undefined
          ? Number(r.cliNumeroCadastro)
          : null,
      cliente_nome: String(r.cliNomeAtual || r.cliente_nome || ''),
      cliente_telefone: String(r.cliente_telefone || r.cliCelular || r.cliTelefone || ''),
      cliente_documento: String(r.cliente_documento || r.cliDocumento || ''),
      cliente_email: String(r.cliente_email || r.cliEmail || ''),
      idCarros: carId && carId > 0 ? carId : null,
      veiculo_modelo: String(r.veiculo_modelo || r.carModelo || ''),
      veiculo_montadora: String(r.veiculo_montadora || r.carMontadora || ''),
      veiculo_placa: String(r.veiculo_placa || r.carPlaca || ''),
      veiculo_cor: String(r.veiculo_cor || r.carCor || ''),
      veiculo_ano: String(r.veiculo_ano || r.carAno || ''),
      veiculo_tipo: String(r.veiculo_tipo || r.carTipo || 'Carro'),
      veiculo_banco_couro: String(r.veiculo_banco_couro || r.carCouro || 'Não'),
      data_emissao: String(r.data_emissao || ''),
      validade_dias: Number(r.validade_dias ?? 7),
      data_validade: r.data_validade ? String(r.data_validade) : null,
      data_prevista: r.data_prevista ? String(r.data_prevista) : null,
      hora_prevista: r.hora_prevista ? String(r.hora_prevista) : null,
      agendamento_id:
        r.agendamento_id !== null && r.agendamento_id !== undefined && Number(r.agendamento_id) > 0
          ? Number(r.agendamento_id)
          : null,
      servicos,
      forma_pgto_prevista: String(r.forma_pgto_prevista || 'pix'),
      parcelas: Number(r.parcelas ?? 5),
      pix_modo: String(r.pix_modo || 'catalog'),
      pix_desconto_percent: Number(r.pix_desconto_percent ?? 10),
      pix_valor_manual: Number(r.pix_valor_manual ?? 0),
      desconto: Number(r.desconto ?? 0),
      tipo_desconto: String(r.tipo_desconto || 'real'),
      valor_cartao: Number(r.valor_cartao ?? 0),
      valor_pix: Number(r.valor_pix ?? 0),
      valor_total: Number(r.valor_total ?? 0),
      vistoria_tags: vistoriaTags,
      vistoria_notas: String(r.vistoria_notas ?? ''),
      vistoria_marks: vistoriaMarks,
      observacoes: String(r.observacoes ?? ''),
      os_id: osId && osId > 0 ? osId : null,
      numero_os: numOs && numOs > 0 ? numOs : null,
      os_status: r.osStatus ? String(r.osStatus) : null,
      aprovado_em: r.aprovado_em ? String(r.aprovado_em) : null,
      recusado_em: r.recusado_em ? String(r.recusado_em) : null,
      motivo_recusa: String(r.motivo_recusa ?? ''),
      cliente_aprovou_em: r.cliente_aprovou_em ? String(r.cliente_aprovou_em) : null,
      cliente_ajuste_em: r.cliente_ajuste_em ? String(r.cliente_ajuste_em) : null,
      cliente_comentario: String(r.cliente_comentario ?? ''),
      criado_em: r.criado_em ? String(r.criado_em) : null,
      atualizado_em: r.atualizado_em ? String(r.atualizado_em) : null,
    };
  }

  private normalizeOrcamentoPayload(input: Record<string, unknown>) {
    const db = this.getDb();
    const rawCliId =
      input.clientes_id !== null && input.clientes_id !== undefined && input.clientes_id !== ''
        ? Math.trunc(safeNum(input.clientes_id, 0))
        : null;
    let clientesId: number | null = null;
    let clienteNome = cleanStr(input.cliente_nome, 255);
    let clienteTelefone = cleanStr(input.cliente_telefone, 30);
    let clienteDocumento = cleanStr(input.cliente_documento, 30);
    let clienteEmail = cleanStr(input.cliente_email, 120);

    if (rawCliId && rawCliId > 0) {
      const cli = db
        .prepare(
          'SELECT idClientes, nomeCliente, celular, telefone, documento, email FROM clientes WHERE idClientes = ?'
        )
        .get(rawCliId) as
        | {
            idClientes: number;
            nomeCliente: string;
            celular: string;
            telefone: string;
            documento: string;
            email: string;
          }
        | undefined;
      if (cli) {
        clientesId = cli.idClientes;
        if (!clienteNome) clienteNome = cli.nomeCliente;
        if (!clienteTelefone) clienteTelefone = (cli.celular || cli.telefone || '').trim();
        if (!clienteDocumento) clienteDocumento = cli.documento || '';
        if (!clienteEmail) clienteEmail = cli.email || '';
      }
    }

    if (clienteNome.length < 2) {
      throw new Error('Informe o nome do cliente para salvar o orçamento.');
    }

    const rawCarId =
      input.idCarros !== null && input.idCarros !== undefined && input.idCarros !== ''
        ? Math.trunc(safeNum(input.idCarros, 0))
        : null;
    let idCarros: number | null = null;
    let veiculoModelo = cleanStr(input.veiculo_modelo, 255);
    let veiculoMontadora = cleanStr(input.veiculo_montadora, 255);
    let veiculoPlaca = cleanStr(input.veiculo_placa, 12).toUpperCase();
    let veiculoCor = cleanStr(input.veiculo_cor, 50);
    let veiculoAno = cleanStr(input.veiculo_ano, 10);
    let veiculoTipo = cleanStr(input.veiculo_tipo, 30) || 'Carro';
    let veiculoBancoCouro = cleanStr(input.veiculo_banco_couro, 5) === 'Sim' ? 'Sim' : 'Não';

    if (rawCarId && rawCarId > 0) {
      const car = db
        .prepare(
          'SELECT idCarros, idClientes, carro, montadora, placa, cor, anoModelo, tipo, bancoCouro FROM carros WHERE idCarros = ?'
        )
        .get(rawCarId) as Record<string, unknown> | undefined;
      if (car && (!clientesId || Number(car.idClientes) === clientesId)) {
        idCarros = Number(car.idCarros);
        if (!veiculoModelo) veiculoModelo = String(car.carro ?? '');
        if (!veiculoMontadora) veiculoMontadora = String(car.montadora ?? '');
        if (!veiculoPlaca) veiculoPlaca = String(car.placa ?? '').toUpperCase();
        if (!veiculoCor) veiculoCor = String(car.cor ?? '');
        if (!veiculoAno) veiculoAno = String(car.anoModelo ?? '');
        if (!input.veiculo_tipo) veiculoTipo = String(car.tipo || 'Carro');
        if (!input.veiculo_banco_couro) {
          veiculoBancoCouro = String(car.bancoCouro || 'Não') === 'Sim' ? 'Sim' : 'Não';
        }
      }
    }

    const today = new Date().toISOString().slice(0, 10);
    const dataEmissao = safeDate(input.data_emissao) || today;
    const validadeDias = Math.max(1, Math.min(365, Math.trunc(safeNum(input.validade_dias, 7))));
    const dataValidade = this.addDaysToIso(dataEmissao, validadeDias);
    const dataPrevista = safeDate(input.data_prevista);
    const rawHoraPrev = cleanStr(input.hora_prevista, 5);
    const horaPrevista = /^\d{2}:\d{2}$/.test(rawHoraPrev) ? rawHoraPrev : null;

    const rawServicos = Array.isArray(input.servicos) ? input.servicos : [];
    const servicos: Array<{
      servicos_id?: number;
      nome: string;
      category: string;
      quantidade: number;
      precoCartao: number;
      precoPix: number;
      isCustom: boolean;
    }> = [];

    for (const item of rawServicos) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const nome = cleanStr(rec.nome ?? rec.name, 255);
      if (!nome) continue;
      const sid = Math.trunc(safeNum(rec.servicos_id, 0));
      const quantidade = Math.max(1, Math.min(99, safeNum(rec.quantidade, 1)));
      const precoCartao = Math.max(0, Number(safeNum(rec.precoCartao ?? rec.priceCard, 0).toFixed(2)));
      const precoPix = Math.max(
        0,
        Number(safeNum(rec.precoPix ?? rec.pricePix, precoCartao).toFixed(2))
      );
      servicos.push({
        ...(sid > 0 ? { servicos_id: sid } : {}),
        nome,
        category: cleanStr(rec.category, 60) || 'Serviço',
        quantidade,
        precoCartao,
        precoPix,
        isCustom: Boolean(rec.isCustom) || sid <= 0,
      });
    }

    const formaPgto = ['pix', 'credito', 'debito', 'dinheiro'].includes(
      String(input.forma_pgto_prevista || '').toLowerCase()
    )
      ? String(input.forma_pgto_prevista).toLowerCase()
      : 'pix';
    const parcelas = Math.max(1, Math.min(12, Math.trunc(safeNum(input.parcelas, 5))));
    const pixModo = ['catalog', 'percent', 'manual'].includes(String(input.pix_modo || ''))
      ? String(input.pix_modo)
      : 'catalog';
    const pixDescontoPercent = Math.max(0, Math.min(90, safeNum(input.pix_desconto_percent, 10)));
    const pixValorManual = Math.max(0, Number(safeNum(input.pix_valor_manual, 0).toFixed(2)));

    const rawCartao = servicos.reduce((s, x) => s + x.quantidade * x.precoCartao, 0);
    const rawCatalogPix = servicos.reduce((s, x) => s + x.quantidade * x.precoPix, 0);

    const desconto = Math.max(0, Number(safeNum(input.desconto, 0).toFixed(2)));
    const tipoDesconto = input.tipo_desconto === 'porcento' ? 'porcento' : 'real';
    const discCartaoAmt =
      tipoDesconto === 'porcento'
        ? Math.min(rawCartao, Number(((rawCartao * desconto) / 100).toFixed(2)))
        : Math.min(rawCartao, desconto);

    const valorCartao = Math.max(0, Number((rawCartao - discCartaoAmt).toFixed(2)));
    let valorPix = Math.max(0, Number((rawCatalogPix - discCartaoAmt).toFixed(2)));
    if (pixModo === 'percent') {
      valorPix = Math.max(0, Number((valorCartao * (1 - pixDescontoPercent / 100)).toFixed(2)));
    } else if (pixModo === 'manual') {
      valorPix = pixValorManual;
    }

    const valorTotal = formaPgto === 'pix' ? valorPix : valorCartao;

    const vistoriaTags = Array.isArray(input.vistoria_tags)
      ? input.vistoria_tags.map((t) => cleanStr(t, 120)).filter(Boolean)
      : [];
    const vistoriaNotas = cleanMultiline(input.vistoria_notas, 2000);
    const vistoriaMarks = Array.isArray(input.vistoria_marks)
      ? input.vistoria_marks
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => ({
            zone: cleanStr(m.zone, 60),
            type: cleanStr(m.type, 30),
            ...(m.note ? { note: cleanStr(m.note, 200) } : {}),
          }))
          .filter((m) => m.zone && m.type)
      : [];
    const observacoes = cleanMultiline(input.observacoes, 3000);

    return {
      clientesId,
      clienteNome,
      clienteTelefone,
      clienteDocumento,
      clienteEmail,
      idCarros,
      veiculoModelo,
      veiculoMontadora,
      veiculoPlaca,
      veiculoCor,
      veiculoAno,
      veiculoTipo,
      veiculoBancoCouro,
      dataEmissao,
      validadeDias,
      dataValidade,
      dataPrevista,
      horaPrevista,
      servicos,
      formaPgto,
      parcelas,
      pixModo,
      pixDescontoPercent,
      pixValorManual,
      desconto,
      tipoDesconto,
      valorCartao,
      valorPix,
      valorTotal,
      vistoriaTags,
      vistoriaNotas,
      vistoriaMarks,
      observacoes,
    };
  }

  public listOrcamentos(params: { search?: string; status?: string; dir?: string }) {
    const db = this.getDb();
    const sortDir = params.dir === 'asc' ? 'ASC' : 'DESC';

    const rows = db
      .prepare(`
        SELECT
          q.*,
          c.numero_cadastro AS cliNumeroCadastro,
          c.nomeCliente AS cliNomeAtual,
          c.celular AS cliCelular,
          c.telefone AS cliTelefone,
          c.documento AS cliDocumento,
          c.email AS cliEmail,
          car.carro AS carModelo,
          car.montadora AS carMontadora,
          car.placa AS carPlaca,
          car.cor AS carCor,
          car.anoModelo AS carAno,
          car.tipo AS carTipo,
          car.bancoCouro AS carCouro,
          o.status AS osStatus
        FROM orcamentos q
        LEFT JOIN clientes c ON c.idClientes = q.clientes_id
        LEFT JOIN carros car ON car.idCarros = q.idCarros
        LEFT JOIN os o ON o.idOs = q.os_id
        ORDER BY q.numero_orcamento ${sortDir}, q.idOrcamento ${sortDir}
      `)
      .all() as Array<Record<string, unknown>>;

    const all = rows.map((r) => this.mapOrcamentoRow(r));
    const seqRow = db
      .prepare('SELECT ultimo_numero FROM orcamentos_sequencia WHERE id = 1')
      .get() as { ultimo_numero: number } | undefined;

    const isExpiringOrExpired = (q: (typeof all)[number]) => {
      if (q.status !== 'pendente' || !q.data_validade) return false;
      const d = diffDaysFromToday(q.data_validade);
      return d !== null && d <= 3;
    };
    const isAdjustmentRequested = (q: (typeof all)[number]) =>
      q.status === 'pendente' && Boolean(q.cliente_ajuste_em);

    const pendentes = all.filter((q) => q.status === 'pendente');
    const aprovados = all.filter((q) => q.status === 'aprovado');
    const recusados = all.filter((q) => q.status === 'recusado');
    const decided = aprovados.length + recusados.length;
    const vencendoOuVencidos = all.filter(isExpiringOrExpired).length;
    const ajustesSolicitados = all.filter(isAdjustmentRequested).length;

    const metrics = {
      total: all.length,
      pendentes: pendentes.length,
      aprovados: aprovados.length,
      recusados: recusados.length,
      vencendoOuVencidos,
      ajustesSolicitados,
      valorPendente: pendentes.reduce((s, x) => s + x.valor_total, 0),
      valorAprovado: aprovados.reduce((s, x) => s + x.valor_total, 0),
      valorTotal: all.reduce((s, x) => s + x.valor_total, 0),
      taxaAprovacao: decided > 0 ? Math.round((aprovados.length / decided) * 100) : 0,
      proximoNumero: (seqRow?.ultimo_numero ?? all.length) + 1,
    };

    const qSearch = normSearch(params.search || '');
    const qDigits = (params.search || '').replace(/\D/g, '');
    const stFilter = (params.status || 'todos').toLowerCase();

    const filtered = all.filter((item) => {
      if (stFilter === 'vencendo') {
        if (!isExpiringOrExpired(item)) return false;
      } else if (stFilter === 'ajuste') {
        if (!isAdjustmentRequested(item)) return false;
      } else if (stFilter !== 'todos' && item.status.toLowerCase() !== stFilter) {
        return false;
      }
      if (!qSearch) return true;
      const plateClean = item.veiculo_placa.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      const qAlnum = (params.search || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      return (
        normSearch(item.cliente_nome).includes(qSearch) ||
        normSearch(item.veiculo_modelo).includes(qSearch) ||
        normSearch(item.veiculo_montadora).includes(qSearch) ||
        item.veiculo_placa.toLowerCase().includes(qSearch) ||
        (qAlnum.length >= 2 && plateClean.includes(qAlnum)) ||
        normSearch(item.cliente_telefone).includes(qSearch) ||
        (qDigits.length >= 3 && item.cliente_telefone.replace(/\D/g, '').includes(qDigits)) ||
        String(item.numero_orcamento) === qSearch.replace(/^orc[-\s#]*/i, '') ||
        (item.numero_os !== null && String(item.numero_os) === qSearch.replace(/^os[-\s#]*/i, '')) ||
        item.servicos.some((s) => normSearch(s.nome).includes(qSearch))
      );
    });

    return { orcamentos: filtered, metrics };
  }

  public getOrcamento(idOrcamento: number) {
    const db = this.getDb();
    const row = db
      .prepare(`
        SELECT
          q.*,
          c.numero_cadastro AS cliNumeroCadastro,
          c.nomeCliente AS cliNomeAtual,
          c.celular AS cliCelular,
          c.telefone AS cliTelefone,
          c.documento AS cliDocumento,
          c.email AS cliEmail,
          car.carro AS carModelo,
          car.montadora AS carMontadora,
          car.placa AS carPlaca,
          car.cor AS carCor,
          car.anoModelo AS carAno,
          car.tipo AS carTipo,
          car.bancoCouro AS carCouro,
          o.status AS osStatus
        FROM orcamentos q
        LEFT JOIN clientes c ON c.idClientes = q.clientes_id
        LEFT JOIN carros car ON car.idCarros = q.idCarros
        LEFT JOIN os o ON o.idOs = q.os_id
        WHERE q.idOrcamento = ?
      `)
      .get(idOrcamento) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapOrcamentoRow(row);
  }

  public createOrcamento(input: Record<string, unknown>) {
    const db = this.getDb();
    const p = this.normalizeOrcamentoPayload(input);
    const now = nowDateTimeSQL();
    const publicToken = crypto.randomBytes(16).toString('hex');

    db.exec('BEGIN IMMEDIATE;');
    try {
      const seqRow = db
        .prepare('SELECT ultimo_numero FROM orcamentos_sequencia WHERE id = 1')
        .get() as { ultimo_numero: number } | undefined;
      const maxRow = db
        .prepare('SELECT COALESCE(MAX(numero_orcamento), 0) AS mx FROM orcamentos')
        .get() as { mx: number };
      const nextNum = Math.max(seqRow?.ultimo_numero ?? 0, maxRow.mx) + 1;
      db.prepare('UPDATE orcamentos_sequencia SET ultimo_numero = ? WHERE id = 1').run(nextNum);

      const res = db
        .prepare(`
          INSERT INTO orcamentos (
            numero_orcamento, public_token, status, clientes_id, cliente_nome, cliente_telefone, cliente_documento, cliente_email,
            idCarros, veiculo_modelo, veiculo_montadora, veiculo_placa, veiculo_cor, veiculo_ano, veiculo_tipo, veiculo_banco_couro,
            data_emissao, validade_dias, data_validade, data_prevista, hora_prevista, servicos_json, forma_pgto_prevista, parcelas,
            pix_modo, pix_desconto_percent, pix_valor_manual, desconto, tipo_desconto,
            valor_cartao, valor_pix, valor_total, vistoria_tags_json, vistoria_notas, vistoria_marks_json,
            observacoes, criado_em, atualizado_em
          ) VALUES (?, ?, 'pendente', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          nextNum,
          publicToken,
          p.clientesId,
          p.clienteNome,
          p.clienteTelefone,
          p.clienteDocumento,
          p.clienteEmail,
          p.idCarros,
          p.veiculoModelo,
          p.veiculoMontadora,
          p.veiculoPlaca,
          p.veiculoCor,
          p.veiculoAno,
          p.veiculoTipo,
          p.veiculoBancoCouro,
          p.dataEmissao,
          p.validadeDias,
          p.dataValidade,
          p.dataPrevista,
          p.horaPrevista,
          JSON.stringify(p.servicos),
          p.formaPgto,
          p.parcelas,
          p.pixModo,
          p.pixDescontoPercent,
          p.pixValorManual,
          p.desconto,
          p.tipoDesconto,
          p.valorCartao,
          p.valorPix,
          p.valorTotal,
          JSON.stringify(p.vistoriaTags),
          p.vistoriaNotas,
          JSON.stringify(p.vistoriaMarks),
          p.observacoes,
          now,
          now
        );

      const newId = Number(res.lastInsertRowid);
      db.exec('COMMIT;');
      return { idOrcamento: newId, numero_orcamento: nextNum, orcamento: this.getOrcamento(newId)! };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public updateOrcamento(idOrcamento: number, input: Record<string, unknown>) {
    const db = this.getDb();
    const existing = db
      .prepare('SELECT idOrcamento, status, os_id FROM orcamentos WHERE idOrcamento = ?')
      .get(idOrcamento) as { idOrcamento: number; status: string; os_id: number | null } | undefined;
    if (!existing) throw new Error('Orçamento não encontrado.');
    if (existing.status === 'aprovado' && existing.os_id) {
      throw new Error('Este orçamento já foi aprovado e convertido em OS. Edite a OS diretamente.');
    }

    const p = this.normalizeOrcamentoPayload(input);
    const now = nowDateTimeSQL();

    db.prepare(`
      UPDATE orcamentos SET
        clientes_id = ?, cliente_nome = ?, cliente_telefone = ?, cliente_documento = ?, cliente_email = ?,
        idCarros = ?, veiculo_modelo = ?, veiculo_montadora = ?, veiculo_placa = ?, veiculo_cor = ?,
        veiculo_ano = ?, veiculo_tipo = ?, veiculo_banco_couro = ?,
        data_emissao = ?, validade_dias = ?, data_validade = ?, data_prevista = ?, hora_prevista = ?, servicos_json = ?,
        forma_pgto_prevista = ?, parcelas = ?, pix_modo = ?, pix_desconto_percent = ?, pix_valor_manual = ?,
        desconto = ?, tipo_desconto = ?, valor_cartao = ?, valor_pix = ?, valor_total = ?,
        vistoria_tags_json = ?, vistoria_notas = ?, vistoria_marks_json = ?, observacoes = ?, atualizado_em = ?
      WHERE idOrcamento = ?
    `).run(
      p.clientesId,
      p.clienteNome,
      p.clienteTelefone,
      p.clienteDocumento,
      p.clienteEmail,
      p.idCarros,
      p.veiculoModelo,
      p.veiculoMontadora,
      p.veiculoPlaca,
      p.veiculoCor,
      p.veiculoAno,
      p.veiculoTipo,
      p.veiculoBancoCouro,
      p.dataEmissao,
      p.validadeDias,
      p.dataValidade,
      p.dataPrevista,
      p.horaPrevista,
      JSON.stringify(p.servicos),
      p.formaPgto,
      p.parcelas,
      p.pixModo,
      p.pixDescontoPercent,
      p.pixValorManual,
      p.desconto,
      p.tipoDesconto,
      p.valorCartao,
      p.valorPix,
      p.valorTotal,
      JSON.stringify(p.vistoriaTags),
      p.vistoriaNotas,
      JSON.stringify(p.vistoriaMarks),
      p.observacoes,
      now,
      idOrcamento
    );

    return { ok: true, orcamento: this.getOrcamento(idOrcamento)! };
  }

  public updateOrcamentoStatus(idOrcamento: number, rawStatus: string, motivoRecusa?: string) {
    const db = this.getDb();
    const cur = db
      .prepare('SELECT idOrcamento, status, os_id FROM orcamentos WHERE idOrcamento = ?')
      .get(idOrcamento) as { idOrcamento: number; status: string; os_id: number | null } | undefined;
    if (!cur) throw new Error('Orçamento não encontrado.');
    if (cur.status === 'aprovado' && cur.os_id) {
      throw new Error('Orçamento já aprovado e convertido em OS.');
    }

    const status = cleanStr(rawStatus, 24).toLowerCase();
    const now = nowDateTimeSQL();
    if (status === 'resolver_ajuste') {
      db.prepare(`
        UPDATE orcamentos
        SET cliente_ajuste_em = NULL,
            atualizado_em = ?
        WHERE idOrcamento = ?
      `).run(now, idOrcamento);
      return { ok: true, orcamento: this.getOrcamento(idOrcamento)! };
    }

    if (status !== 'pendente' && status !== 'recusado') {
      throw new Error('Use a ação de aprovação para aprovar o orçamento e gerar a OS.');
    }

    db.prepare(`
      UPDATE orcamentos
      SET status = ?,
          recusado_em = ?,
          motivo_recusa = ?,
          cliente_ajuste_em = CASE WHEN ? = 'recusado' THEN NULL ELSE cliente_ajuste_em END,
          atualizado_em = ?
      WHERE idOrcamento = ?
    `).run(
      status,
      status === 'recusado' ? now : null,
      status === 'recusado' ? cleanStr(motivoRecusa, 300) : '',
      status,
      now,
      idOrcamento
    );

    return { ok: true, orcamento: this.getOrcamento(idOrcamento)! };
  }

  /**
   * Approves a quote atomically:
   * 1. Ensures client exists in `clientes` (creates with sequential `numero_cadastro` if new)
   * 2. Ensures vehicle exists in `carros` (creates linked to client if new)
   * 3. Ensures each service exists in `servicos`
   * 4. Creates the Service Order (`os` + `servicos_os`) with atomic `numero_os`
   * 5. Marks the quote as `aprovado` and links `clientes_id`, `idCarros`, `os_id`, `numero_os`
   */
  public aprovarOrcamento(
    idOrcamento: number,
    options?: {
      osStatus?: string;
      data_prevista?: string;
      hora_prevista?: string;
      viaPublico?: boolean;
      comentarioCliente?: string;
    }
  ) {
    const db = this.getDb();
    const raw = db
      .prepare('SELECT * FROM orcamentos WHERE idOrcamento = ?')
      .get(idOrcamento) as Record<string, unknown> | undefined;
    if (!raw) throw new Error('Orçamento não encontrado.');
    if (String(raw.status) === 'aprovado' && Number(raw.os_id) > 0) {
      const osNum = String(raw.numero_os ?? raw.os_id).padStart(2, '0');
      throw new Error(`Este orçamento já foi aprovado e gerou a OS ${osNum}.`);
    }

    const orc = this.mapOrcamentoRow(raw);
    const today = new Date().toISOString().slice(0, 10);
    const now = nowDateTimeSQL();
    const allowedOsStatus = new Set(['Aberto', 'Em Andamento', 'Orçamento']);
    const osStatus = options?.osStatus && allowedOsStatus.has(options.osStatus) ? options.osStatus : 'Aberto';

    const scheduledDate = safeDate(options?.data_prevista) || safeDate(orc.data_prevista);
    const rawSchedTime = cleanStr(options?.hora_prevista, 5) || cleanStr(orc.hora_prevista, 5);
    const scheduledTime = /^\d{2}:\d{2}$/.test(rawSchedTime) ? rawSchedTime : scheduledDate ? '09:00' : null;
    const clientComment = options?.comentarioCliente
      ? cleanMultiline(options.comentarioCliente, 500)
      : orc.cliente_comentario;

    db.exec('BEGIN IMMEDIATE;');
    try {
      // 1. Resolve or create Client
      let clientesId = orc.clientes_id ?? 0;
      let clienteNumeroCadastro = orc.clienteNumeroCadastro ?? 0;
      let clienteNome = orc.cliente_nome.trim();
      let clientCreated = false;

      if (clientesId > 0) {
        const existingCli = db
          .prepare('SELECT idClientes, numero_cadastro, nomeCliente FROM clientes WHERE idClientes = ?')
          .get(clientesId) as { idClientes: number; numero_cadastro: number; nomeCliente: string } | undefined;
        if (existingCli) {
          clientesId = existingCli.idClientes;
          clienteNumeroCadastro = existingCli.numero_cadastro;
          clienteNome = existingCli.nomeCliente;
        } else {
          clientesId = 0;
        }
      }

      if (clientesId <= 0) {
        if (clienteNome.length < 2) {
          throw new Error('Informe o nome completo do cliente antes de aprovar o orçamento.');
        }
        const seqRow = db
          .prepare('SELECT ultimo_numero FROM clientes_sequencia WHERE id = 1')
          .get() as { ultimo_numero: number } | undefined;
        const maxCli = db
          .prepare('SELECT COALESCE(MAX(numero_cadastro), 0) AS mx FROM clientes')
          .get() as { mx: number };
        const nextCliNum = Math.max(seqRow?.ultimo_numero ?? 0, maxCli.mx) + 1;
        db.prepare('UPDATE clientes_sequencia SET ultimo_numero = ? WHERE id = 1').run(nextCliNum);

        const cliRes = db
          .prepare(`
            INSERT INTO clientes (
              numero_cadastro, nomeCliente, placa, veiculo, documento, telefone, celular,
              email, dataCadastro, fornecedor, observacoes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '0', ?)
          `)
          .run(
            nextCliNum,
            clienteNome.slice(0, 255),
            orc.veiculo_placa.slice(0, 10),
            orc.veiculo_modelo.slice(0, 30),
            orc.cliente_documento.slice(0, 20),
            orc.cliente_telefone.slice(0, 20),
            orc.cliente_telefone.slice(0, 20),
            orc.cliente_email.slice(0, 100),
            today,
            `Cadastrado automaticamente via aprovação do Orçamento #${String(orc.numero_orcamento).padStart(2, '0')}`
          );
        clientesId = Number(cliRes.lastInsertRowid);
        clienteNumeroCadastro = nextCliNum;
        clientCreated = true;
      }

      // 2. Resolve or create Vehicle
      let idCarros = orc.idCarros ?? 0;
      let vehicleCreated = false;

      if (idCarros > 0) {
        const existingCar = db
          .prepare('SELECT idCarros, idClientes FROM carros WHERE idCarros = ?')
          .get(idCarros) as { idCarros: number; idClientes: number } | undefined;
        if (!existingCar || existingCar.idClientes !== clientesId) {
          idCarros = 0;
        }
      }

      const vModelo = orc.veiculo_modelo.trim();
      const vPlaca = orc.veiculo_placa.trim().toUpperCase();
      const vPlacaClean = vPlaca.replace(/[^A-Z0-9]/g, '');

      if (idCarros <= 0 && (vModelo || vPlaca)) {
        if (vPlacaClean) {
          const dupCar = db
            .prepare("SELECT idCarros, idClientes FROM carros WHERE UPPER(REPLACE(placa, '-', '')) = ? LIMIT 1")
            .get(vPlacaClean) as { idCarros: number; idClientes: number } | undefined;
          if (dupCar) {
            if (dupCar.idClientes === clientesId) {
              idCarros = dupCar.idCarros;
            } else {
              throw new Error(
                `A placa ${vPlaca} já pertence a outro cliente cadastrado. Selecione o veículo correto ou ajuste a placa.`
              );
            }
          }
        }

        if (idCarros <= 0) {
          const carRes = db
            .prepare(`
              INSERT INTO carros (
                idClientes, nome_cliente, carro, placa, montadora, anoFabricacao, anoModelo,
                cor, tipo, chassi, municipio, uf, status, dataCadastro, dataAlteracao, bancoCouro, foto
              ) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, '', '', '', 'Ativo', ?, ?, ?, '')
            `)
            .run(
              clientesId,
              clienteNome,
              (vModelo || 'Veículo').slice(0, 255),
              vPlaca.slice(0, 10),
              orc.veiculo_montadora.slice(0, 255),
              orc.veiculo_ano.slice(0, 4),
              orc.veiculo_cor.slice(0, 50),
              (orc.veiculo_tipo || 'Carro').slice(0, 20),
              now,
              now,
              orc.veiculo_banco_couro === 'Sim' ? 'Sim' : 'Não'
            );
          idCarros = Number(carRes.lastInsertRowid);
          vehicleCreated = true;
        }
      }

      // 3. Resolve Services into SQL `servicos` table
      const resolvedServices: Array<{
        servicos_id: number;
        servico: string;
        quantidade: number;
        preco: number;
        subTotal: number;
      }> = [];

      for (const item of orc.servicos) {
        const srvName = cleanStr(item.nome, 255);
        if (!srvName) continue;
        let servicosId = item.servicos_id && item.servicos_id > 0 ? item.servicos_id : 0;

        if (servicosId > 0) {
          const existsSrv = db
            .prepare('SELECT idServicos FROM servicos WHERE idServicos = ?')
            .get(servicosId) as { idServicos: number } | undefined;
          if (!existsSrv) servicosId = 0;
        }

        if (servicosId <= 0) {
          const byName = db
            .prepare('SELECT idServicos FROM servicos WHERE LOWER(TRIM(nome)) = LOWER(TRIM(?)) LIMIT 1')
            .get(srvName) as { idServicos: number } | undefined;
          if (byName) {
            servicosId = byName.idServicos;
          } else {
            const unitForCatalog = Number(
              (orc.forma_pgto_prevista === 'pix' ? item.precoPix : item.precoCartao).toFixed(2)
            );
            const srvIns = db
              .prepare(`
                INSERT INTO servicos (nome, descricao, preco, manutencao_obrigatoria, intervalos_meses, tags)
                VALUES (?, '', ?, 0, '', ?)
              `)
              .run(srvName, Math.max(0, unitForCatalog), item.category || 'Orçamento');
            servicosId = Number(srvIns.lastInsertRowid);
          }
        }

        const quantidade = Math.max(1, safeNum(item.quantidade, 1));
        const unitPrice = Math.max(
          0,
          Number(
            (orc.forma_pgto_prevista === 'pix' ? item.precoPix : item.precoCartao).toFixed(2)
          )
        );
        const subTotal = Number((quantidade * unitPrice).toFixed(2));
        resolvedServices.push({
          servicos_id: servicosId,
          servico: srvName,
          quantidade,
          preco: unitPrice,
          subTotal,
        });
      }

      // 4. Optional Automatic Schedule reservation (`agendamentos`)
      const orcCode = `ORC-${String(orc.numero_orcamento).padStart(2, '0')}`;
      let agendamentoId: number | null = orc.agendamento_id ?? null;
      if (!agendamentoId && scheduledDate && resolvedServices.length > 0) {
        const range = addMinutesDateTime(scheduledDate, scheduledTime || '09:00', 60);
        if (range) {
          const agRes = db
            .prepare(`
              INSERT INTO agendamentos (
                cliente_id, servico_id, carro_id, data_hora_inicio, data_hora_fim,
                status, observacoes, criado_em, atualizado_em
              ) VALUES (?, ?, ?, ?, ?, 'confirmado', ?, ?, ?)
            `)
            .run(
              clientesId,
              resolvedServices[0].servicos_id,
              idCarros > 0 ? idCarros : null,
              range.inicio,
              range.fim,
              `Reserva automática via aprovação do ${orcCode}${options?.viaPublico ? ' (pelo cliente)' : ''}`,
              now,
              now
            );
          agendamentoId = Number(agRes.lastInsertRowid);
        }
      }

      // 5. Create Service Order (`os` + `servicos_os` + automatic `produtos_os` stock consumption)
      const osSeqRow = db
        .prepare('SELECT ultimo_numero FROM os_sequencia WHERE id = 1')
        .get() as { ultimo_numero: number } | undefined;
      const maxExistingOs = db
        .prepare('SELECT COALESCE(MAX(numero_os), 0) AS mx FROM os')
        .get() as { mx: number };
      const nextNumeroOs = Math.max(osSeqRow?.ultimo_numero ?? 0, maxExistingOs.mx) + 1;
      db.prepare('UPDATE os_sequencia SET ultimo_numero = ? WHERE id = 1').run(nextNumeroOs);

      const grossItems = resolvedServices.reduce((s, x) => s + x.subTotal, 0);
      const finalTotal = Math.max(0, Number(orc.valor_total.toFixed(2)));
      const discountDiff =
        grossItems > finalTotal ? Number((grossItems - finalTotal).toFixed(2)) : 0;

      const osObsLines = [
        `Gerada a partir do ${orcCode} (aprovado${options?.viaPublico ? ' online pelo cliente' : ''} em ${today.split('-').reverse().join('/')}).`,
        orc.forma_pgto_prevista
          ? `Forma prevista: ${orc.forma_pgto_prevista.toUpperCase()}${
              orc.forma_pgto_prevista === 'credito' && orc.parcelas > 1
                ? ` (${orc.parcelas}x)`
                : ''
            }`
          : '',
        clientComment ? `Obs. cliente: ${clientComment}` : '',
        orc.observacoes.trim(),
      ]
        .filter(Boolean)
        .join('\n');

      const vehicleDesc = [orc.veiculo_montadora, vModelo, orc.veiculo_cor, vPlaca]
        .filter(Boolean)
        .join(' · ');

      const osRes = db
        .prepare(`
          INSERT INTO os (
            numero_os, agendamento_id, dataInicial, dataFinal, garantia, descricaoProduto, defeito,
            status, observacoes, laudoTecnico, valorTotal, clientes_id, lancamento,
            faturado, desconto, valor_desconto, tipo_desconto, idCarros,
            quantidade_meses, banco_couro, proxima_data_manutencao
          ) VALUES (?, ?, ?, NULL, '', ?, ?, ?, ?, '', ?, ?, NULL, 0, ?, ?, ?, ?, NULL, ?, NULL)
        `)
        .run(
          nextNumeroOs,
          agendamentoId,
          scheduledDate || today,
          vehicleDesc,
          orc.vistoria_notas,
          osStatus,
          osObsLines,
          finalTotal,
          clientesId,
          discountDiff,
          discountDiff > 0 ? finalTotal : 0,
          discountDiff > 0 ? 'real' : '',
          idCarros,
          orc.veiculo_banco_couro === 'Sim' ? 1 : 0
        );

      const newOsId = Number(osRes.lastInsertRowid);

      const insSrv = db.prepare(`
        INSERT INTO servicos_os (servico, quantidade, preco, os_id, servicos_id, subTotal, data)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of resolvedServices) {
        insSrv.run(s.servico, s.quantidade, s.preco, newOsId, s.servicos_id, s.subTotal, today);
      }

      this.consumeServiceProductsForOs(db, newOsId, resolvedServices, []);

      // 6. Update quote status and references
      db.prepare(`
        UPDATE orcamentos
        SET status = 'aprovado',
            aprovado_em = ?,
            clientes_id = ?,
            idCarros = ?,
            os_id = ?,
            numero_os = ?,
            agendamento_id = ?,
            data_prevista = COALESCE(?, data_prevista),
            hora_prevista = COALESCE(?, hora_prevista),
            cliente_aprovou_em = ?,
            cliente_ajuste_em = NULL,
            cliente_comentario = ?,
            atualizado_em = ?
        WHERE idOrcamento = ?
      `).run(
        now,
        clientesId,
        idCarros || null,
        newOsId,
        nextNumeroOs,
        agendamentoId,
        scheduledDate,
        scheduledTime,
        options?.viaPublico ? now : orc.cliente_aprovou_em,
        clientComment,
        now,
        idOrcamento
      );

      db.exec('COMMIT;');
      return {
        ok: true,
        idOrcamento,
        idOs: newOsId,
        numero_os: nextNumeroOs,
        idClientes: clientesId,
        clienteNumeroCadastro,
        idCarros: idCarros || null,
        agendamento_id: agendamentoId,
        clientCreated,
        vehicleCreated,
        orcamento: this.getOrcamento(idOrcamento)!,
      };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public deleteOrcamento(idOrcamento: number) {
    const db = this.getDb();
    const cur = db
      .prepare('SELECT idOrcamento, status, os_id, numero_os FROM orcamentos WHERE idOrcamento = ?')
      .get(idOrcamento) as
      | { idOrcamento: number; status: string; os_id: number | null; numero_os: number | null }
      | undefined;
    if (!cur) return { ok: false, error: 'Orçamento não encontrado.' };

    if (cur.status === 'aprovado' && cur.os_id) {
      const osExists = db.prepare('SELECT 1 FROM os WHERE idOs = ?').get(cur.os_id);
      if (osExists) {
        const osCode = `OS ${String(cur.numero_os ?? cur.os_id).padStart(2, '0')}`;
        return {
          ok: false,
          error: `Não é possível excluir: orçamento aprovado e vinculado à ${osCode}.`,
        };
      }
    }

    db.prepare('DELETE FROM orcamentos WHERE idOrcamento = ?').run(idOrcamento);
    return { ok: true };
  }

  /* ========================= LINK PÚBLICO DE ORÇAMENTO ========================= */
  private sanitizePublicOrcamento(orc: ReturnType<StarStudioModules['mapOrcamentoRow']>) {
    const emit = this.getEmitente();
    return {
      orcamento: {
        numero_orcamento: orc.numero_orcamento,
        public_token: orc.public_token,
        status: orc.status,
        cliente_nome: orc.cliente_nome,
        veiculo_modelo: orc.veiculo_modelo,
        veiculo_montadora: orc.veiculo_montadora,
        veiculo_placa: orc.veiculo_placa,
        veiculo_cor: orc.veiculo_cor,
        veiculo_ano: orc.veiculo_ano,
        veiculo_tipo: orc.veiculo_tipo,
        data_emissao: orc.data_emissao,
        validade_dias: orc.validade_dias,
        data_validade: orc.data_validade,
        data_prevista: orc.data_prevista,
        hora_prevista: orc.hora_prevista,
        servicos: orc.servicos.map((s) => ({
          nome: s.nome,
          category: s.category || 'Serviço',
          quantidade: s.quantidade,
          precoCartao: s.precoCartao,
          precoPix: s.precoPix,
        })),
        forma_pgto_prevista: orc.forma_pgto_prevista,
        parcelas: orc.parcelas,
        desconto: orc.desconto,
        tipo_desconto: orc.tipo_desconto,
        valor_cartao: orc.valor_cartao,
        valor_pix: orc.valor_pix,
        valor_total: orc.valor_total,
        vistoria_tags: orc.vistoria_tags,
        vistoria_notas: orc.vistoria_notas,
        vistoria_marks: orc.vistoria_marks,
        numero_os: orc.numero_os,
        agendamento_id: orc.agendamento_id,
        aprovado_em: orc.aprovado_em,
        recusado_em: orc.recusado_em,
        motivo_recusa: orc.motivo_recusa,
        cliente_aprovou_em: orc.cliente_aprovou_em,
        cliente_ajuste_em: orc.cliente_ajuste_em,
        cliente_comentario: orc.cliente_comentario,
      },
      emitente: {
        nome_fantasia: emit.nome_fantasia || 'STAR STUDIO CAR',
        responsavel: emit.responsavel || 'Luis',
        telefone: emit.telefone,
        whatsapp: emit.whatsapp,
        rua: emit.rua,
        numero: emit.numero,
        bairro: emit.bairro,
        cidade: emit.cidade,
        uf: emit.uf,
        cep: emit.cep,
        instagram: emit.instagram,
        maps_url: emit.maps_url,
        url_logo: emit.url_logo,
      },
    };
  }

  public getPublicOrcamentoByToken(rawToken: string) {
    const token = String(rawToken || '').trim().toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(token)) return null;
    const db = this.getDb();
    const row = db
      .prepare(`
        SELECT
          q.*,
          c.numero_cadastro AS cliNumeroCadastro,
          c.nomeCliente AS cliNomeAtual,
          car.carro AS carModelo,
          car.montadora AS carMontadora,
          car.placa AS carPlaca,
          car.cor AS carCor,
          car.anoModelo AS carAno,
          car.tipo AS carTipo,
          car.bancoCouro AS carCouro,
          o.status AS osStatus
        FROM orcamentos q
        LEFT JOIN clientes c ON c.idClientes = q.clientes_id
        LEFT JOIN carros car ON car.idCarros = q.idCarros
        LEFT JOIN os o ON o.idOs = q.os_id
        WHERE q.public_token = ?
        LIMIT 1
      `)
      .get(token) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.sanitizePublicOrcamento(this.mapOrcamentoRow(row));
  }

  public respondPublicOrcamento(rawToken: string, input: Record<string, unknown>) {
    const token = String(rawToken || '').trim().toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(token)) {
      throw new Error('Link de orçamento inválido.');
    }
    const db = this.getDb();
    const row = db
      .prepare('SELECT idOrcamento, status, os_id FROM orcamentos WHERE public_token = ? LIMIT 1')
      .get(token) as { idOrcamento: number; status: string; os_id: number | null } | undefined;
    if (!row) throw new Error('Orçamento não encontrado ou link inválido.');
    if (row.status === 'aprovado' && row.os_id) {
      throw new Error('Este orçamento já foi aprovado e convertido em Ordem de Serviço.');
    }

    const acao = cleanStr(input.acao, 20).toLowerCase();
    const comentario = cleanMultiline(input.comentario, 500);
    const dataPrevista = safeDate(input.data_prevista) || undefined;
    const rawHora = cleanStr(input.hora_prevista, 5);
    const horaPrevista = /^\d{2}:\d{2}$/.test(rawHora) ? rawHora : undefined;
    const now = nowDateTimeSQL();

    if (acao === 'aprovar') {
      const approved = this.aprovarOrcamento(row.idOrcamento, {
        osStatus: 'Aberto',
        data_prevista: dataPrevista,
        hora_prevista: horaPrevista,
        viaPublico: true,
        comentarioCliente: comentario,
      });
      return {
        ok: true,
        acao: 'aprovar' as const,
        numero_os: approved.numero_os,
        agendamentoCriado: Boolean(approved.agendamento_id),
        ...this.getPublicOrcamentoByToken(token)!,
      };
    }

    if (acao === 'ajuste') {
      if (!comentario) {
        throw new Error('Descreva o ajuste desejado para que a equipe possa responder.');
      }
      db.prepare(`
        UPDATE orcamentos
        SET status = 'pendente',
            data_prevista = COALESCE(?, data_prevista),
            hora_prevista = COALESCE(?, hora_prevista),
            cliente_ajuste_em = ?,
            cliente_comentario = ?,
            atualizado_em = ?
        WHERE idOrcamento = ?
      `).run(dataPrevista ?? null, horaPrevista ?? null, now, comentario, now, row.idOrcamento);
      return {
        ok: true,
        acao: 'ajuste' as const,
        ...this.getPublicOrcamentoByToken(token)!,
      };
    }

    if (acao === 'recusar') {
      db.prepare(`
        UPDATE orcamentos
        SET status = 'recusado',
            recusado_em = ?,
            motivo_recusa = ?,
            cliente_ajuste_em = NULL,
            cliente_comentario = ?,
            atualizado_em = ?
        WHERE idOrcamento = ?
      `).run(now, comentario || 'Recusado pelo cliente via link', comentario, now, row.idOrcamento);
      return {
        ok: true,
        acao: 'recusar' as const,
        ...this.getPublicOrcamentoByToken(token)!,
      };
    }

    throw new Error('Ação inválida.');
  }

  /* ========================= RECEITAS DE INSUMOS POR SERVIÇO ========================= */
  public listServicesWithRecipes() {
    const db = this.getDb();
    const srvRows = db
      .prepare(`
        SELECT
          s.*,
          (SELECT COUNT(*) FROM servicos_os so WHERE so.servicos_id = s.idServicos) AS osCount
        FROM servicos s
        ORDER BY s.nome COLLATE NOCASE ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const recipeRows = db
      .prepare(`
        SELECT
          sp.id, sp.servicos_id, sp.produtos_id, sp.quantidade,
          p.descricao, p.unidade, p.precoCompra, p.precoVenda, p.estoque
        FROM servico_produtos sp
        INNER JOIN produtos p ON p.idProdutos = sp.produtos_id
        ORDER BY p.descricao COLLATE NOCASE ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const bySrv = new Map<
      number,
      Array<{
        id: number;
        produtos_id: number;
        descricao: string;
        unidade: string;
        quantidade: number;
        precoCompra: number;
        precoVenda: number;
        estoque: number;
        custoLinha: number;
      }>
    >();

    for (const rr of recipeRows) {
      const sid = Number(rr.servicos_id);
      const qty = Math.max(0.01, Number(rr.quantidade ?? 1));
      const pCompra = Number(rr.precoCompra ?? 0);
      const pVenda = Number(rr.precoVenda ?? 0);
      const unitCost = pCompra > 0 ? pCompra : pVenda;
      const list = bySrv.get(sid) ?? [];
      list.push({
        id: Number(rr.id),
        produtos_id: Number(rr.produtos_id),
        descricao: String(rr.descricao ?? ''),
        unidade: String(rr.unidade || 'UNID'),
        quantidade: qty,
        precoCompra: pCompra,
        precoVenda: pVenda,
        estoque: Math.trunc(Number(rr.estoque ?? 0)),
        custoLinha: Number((unitCost * qty).toFixed(2)),
      });
      bySrv.set(sid, list);
    }

    return srvRows.map((s) => {
      const sid = Number(s.idServicos);
      const insumos = bySrv.get(sid) ?? [];
      const custoInsumos = Number(insumos.reduce((acc, x) => acc + x.custoLinha, 0).toFixed(2));
      const preco = Number(s.preco ?? 0);
      const rawPix = s.preco_pix !== null && s.preco_pix !== undefined ? Number(s.preco_pix) : null;
      return {
        idServicos: sid,
        nome: String(s.nome ?? ''),
        descricao: String(s.descricao ?? ''),
        preco,
        preco_pix: rawPix !== null && Number.isFinite(rawPix) ? rawPix : Number((preco * 0.9).toFixed(2)),
        categoria: String(s.categoria || s.tags || 'Lavagem').trim() || 'Lavagem',
        duracao_min: Math.max(10, Math.trunc(Number(s.duracao_min ?? 60) || 60)),
        ativo: Number(s.ativo ?? 1) === 1,
        manutencao_obrigatoria: Number(s.manutencao_obrigatoria ?? 0) === 1,
        intervalos_meses: String(s.intervalos_meses ?? ''),
        tags: String(s.tags ?? ''),
        osCount: Number(s.osCount ?? 0),
        insumos,
        custoInsumos,
        margemEstimada: Number((preco - custoInsumos).toFixed(2)),
      };
    });
  }

  public createSqlService(input: Record<string, unknown>) {
    const db = this.getDb();
    const nome = cleanStr(input.nome, 255);
    if (nome.length < 2) throw new Error('Informe o nome do serviço.');
    const preco = Math.max(0, Number(safeNum(input.preco, 0).toFixed(2)));
    const precoPix =
      input.preco_pix !== undefined && input.preco_pix !== null && input.preco_pix !== ''
        ? Math.max(0, Number(safeNum(input.preco_pix, preco).toFixed(2)))
        : Number((preco * 0.9).toFixed(2));
    const categoria = cleanStr(input.categoria || input.tags || 'Lavagem', 60) || 'Lavagem';
    const duracaoMin = Math.max(10, Math.min(2880, Math.trunc(safeNum(input.duracao_min, 60) || 60)));
    const ativo = input.ativo === false || input.ativo === 0 ? 0 : 1;
    const manut = input.manutencao_obrigatoria === true ? 1 : 0;
    const intervalos = cleanStr(input.intervalos_meses, 120);
    const descricao = cleanMultiline(input.descricao, 1000);
    const tags = cleanStr(input.tags ?? categoria, 120);

    db.exec('BEGIN IMMEDIATE;');
    try {
      const res = db
        .prepare(`
          INSERT INTO servicos (nome, descricao, preco, preco_pix, categoria, duracao_min, ativo, manutencao_obrigatoria, intervalos_meses, tags)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(nome, descricao, preco, precoPix, categoria, duracaoMin, ativo, manut, intervalos, tags);
      const newId = Number(res.lastInsertRowid);
      if (Array.isArray(input.insumos)) {
        const insSp = db.prepare(
          'INSERT OR REPLACE INTO servico_produtos (servicos_id, produtos_id, quantidade) VALUES (?, ?, ?)'
        );
        for (const item of input.insumos) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const pid = Math.trunc(safeNum(rec.produtos_id, 0));
          const qty = Math.max(0.01, Number(safeNum(rec.quantidade, 1).toFixed(2)));
          if (pid > 0 && db.prepare('SELECT 1 FROM produtos WHERE idProdutos = ?').get(pid)) {
            insSp.run(newId, pid, qty);
          }
        }
      }
      db.exec('COMMIT;');
      return { ok: true, idServicos: newId };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public updateSqlServiceRecipe(idServicos: number, input: Record<string, unknown>) {
    const db = this.getDb();
    const cur = db
      .prepare('SELECT idServicos, nome, descricao, preco, preco_pix, categoria, duracao_min, ativo, manutencao_obrigatoria, intervalos_meses, tags FROM servicos WHERE idServicos = ?')
      .get(idServicos) as Record<string, unknown> | undefined;
    if (!cur) throw new Error('Serviço não encontrado no banco.');

    const nome = cleanStr(input.nome ?? cur.nome, 255);
    if (nome.length < 2) throw new Error('Informe o nome do serviço.');
    const descricao =
      input.descricao !== undefined ? cleanMultiline(input.descricao, 1000) : String(cur.descricao ?? '');
    const preco =
      input.preco !== undefined
        ? Math.max(0, Number(safeNum(input.preco, 0).toFixed(2)))
        : Number(cur.preco ?? 0);
    const curPix = cur.preco_pix !== null && cur.preco_pix !== undefined
      ? Number(cur.preco_pix)
      : Number((preco * 0.9).toFixed(2));
    const precoPix =
      input.preco_pix !== undefined && input.preco_pix !== null && input.preco_pix !== ''
        ? Math.max(0, Number(safeNum(input.preco_pix, preco).toFixed(2)))
        : input.preco !== undefined && (cur.preco_pix === null || cur.preco_pix === undefined)
          ? Number((preco * 0.9).toFixed(2))
          : curPix;
    const categoria =
      input.categoria !== undefined
        ? cleanStr(input.categoria, 60) || 'Lavagem'
        : String(cur.categoria || cur.tags || 'Lavagem');
    const duracaoMin =
      input.duracao_min !== undefined
        ? Math.max(10, Math.min(2880, Math.trunc(safeNum(input.duracao_min, 60) || 60)))
        : Math.max(10, Math.trunc(Number(cur.duracao_min ?? 60) || 60));
    const ativo =
      input.ativo !== undefined
        ? input.ativo === true || input.ativo === 1
          ? 1
          : 0
        : Number(cur.ativo ?? 1);
    const manut =
      input.manutencao_obrigatoria !== undefined
        ? input.manutencao_obrigatoria === true
          ? 1
          : 0
        : Number(cur.manutencao_obrigatoria ?? 0);
    const intervalos =
      input.intervalos_meses !== undefined
        ? cleanStr(input.intervalos_meses, 120)
        : String(cur.intervalos_meses ?? '');
    const tags = input.tags !== undefined ? cleanStr(input.tags, 120) : String(cur.tags ?? categoria);

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        UPDATE servicos
        SET nome = ?, descricao = ?, preco = ?, preco_pix = ?, categoria = ?, duracao_min = ?, ativo = ?, manutencao_obrigatoria = ?, intervalos_meses = ?, tags = ?
        WHERE idServicos = ?
      `).run(nome, descricao, preco, precoPix, categoria, duracaoMin, ativo, manut, intervalos, tags, idServicos);

      if (Array.isArray(input.insumos)) {
        db.prepare('DELETE FROM servico_produtos WHERE servicos_id = ?').run(idServicos);
        const insSp = db.prepare(
          'INSERT OR REPLACE INTO servico_produtos (servicos_id, produtos_id, quantidade) VALUES (?, ?, ?)'
        );
        for (const item of input.insumos) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const pid = Math.trunc(safeNum(rec.produtos_id, 0));
          const qty = Math.max(0.01, Number(safeNum(rec.quantidade, 1).toFixed(2)));
          if (pid > 0 && db.prepare('SELECT 1 FROM produtos WHERE idProdutos = ?').get(pid)) {
            insSp.run(idServicos, pid, qty);
          }
        }
      }
      db.exec('COMMIT;');
      return { ok: true };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public syncQuickCatalogToSql(items: unknown[]) {
    const db = this.getDb();
    let created = 0;
    let updated = 0;
    const synced: Array<{ localId: string; idServicos: number }> = [];

    db.exec('BEGIN IMMEDIATE;');
    try {
      const selById = db.prepare('SELECT idServicos FROM servicos WHERE idServicos = ?');
      const selByName = db.prepare('SELECT idServicos FROM servicos WHERE LOWER(TRIM(nome)) = LOWER(TRIM(?)) LIMIT 1');
      const ins = db.prepare(`
        INSERT INTO servicos (nome, descricao, preco, preco_pix, categoria, duracao_min, ativo, manutencao_obrigatoria, intervalos_meses, tags)
        VALUES (?, '', ?, ?, ?, ?, ?, 0, '', ?)
      `);
      const upd = db.prepare(`
        UPDATE servicos
        SET nome = ?, preco = ?, preco_pix = ?, categoria = ?, duracao_min = ?, ativo = ?, tags = CASE WHEN TRIM(tags) = '' THEN ? ELSE tags END
        WHERE idServicos = ?
      `);

      for (const raw of items) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        const localId = cleanStr(item.id, 120);
        const nome = cleanStr(item.name ?? item.nome, 255);
        if (nome.length < 2) continue;
        const categoria = cleanStr(item.category ?? item.categoria ?? 'Lavagem', 60) || 'Lavagem';
        const preco = Math.max(0, Number(safeNum(item.priceCard ?? item.preco, 0).toFixed(2)));
        const precoPix = Math.max(0, Number(safeNum(item.pricePix ?? item.preco_pix, preco * 0.9).toFixed(2)));
        const duracaoMin = Math.max(10, Math.min(2880, Math.trunc(safeNum(item.durationMin ?? item.duracao_min, 60) || 60)));
        const ativo = item.active === false ? 0 : 1;
        const explicitDbId = Math.trunc(safeNum(item.dbServiceId, 0));

        let existing = explicitDbId > 0
          ? (selById.get(explicitDbId) as { idServicos: number } | undefined)
          : undefined;
        if (!existing) {
          existing = selByName.get(nome) as { idServicos: number } | undefined;
        }

        if (existing) {
          upd.run(nome, preco, precoPix, categoria, duracaoMin, ativo, categoria, existing.idServicos);
          updated += 1;
          if (localId) synced.push({ localId, idServicos: existing.idServicos });
        } else {
          const res = ins.run(nome, preco, precoPix, categoria, duracaoMin, ativo, categoria);
          const newId = Number(res.lastInsertRowid);
          created += 1;
          if (localId) synced.push({ localId, idServicos: newId });
        }
      }
      db.exec('COMMIT;');
      return { ok: true, created, updated, synced };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  /* ========================= HISTÓRICO RÁPIDO DO VEÍCULO ========================= */
  public getVehicleHistory(params: { idCarros?: number; placa?: string }) {
    const db = this.getDb();
    let car: Record<string, unknown> | undefined;

    if (params.idCarros && params.idCarros > 0) {
      car = db
        .prepare(`
          SELECT car.*, c.numero_cadastro, c.nomeCliente AS cliNome
          FROM carros car
          LEFT JOIN clientes c ON c.idClientes = car.idClientes
          WHERE car.idCarros = ?
        `)
        .get(params.idCarros) as Record<string, unknown> | undefined;
    } else if (params.placa) {
      const cleanPlate = params.placa.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleanPlate.length >= 4) {
        car = db
          .prepare(`
            SELECT car.*, c.numero_cadastro, c.nomeCliente AS cliNome
            FROM carros car
            LEFT JOIN clientes c ON c.idClientes = car.idClientes
            WHERE UPPER(REPLACE(car.placa, '-', '')) = ?
            LIMIT 1
          `)
          .get(cleanPlate) as Record<string, unknown> | undefined;
      }
    }

    if (!car) return null;

    const idCarros = Number(car.idCarros);
    const idClientes = Number(car.idClientes);
    const placaClean = String(car.placa ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

    const osRows = db
      .prepare(`
        SELECT o.idOs, o.numero_os, o.dataInicial, o.status, o.faturado, o.valorTotal,
               o.defeito, o.observacoes, o.proxima_data_manutencao, o.banco_couro
        FROM os o
        WHERE o.idCarros = ?
        ORDER BY COALESCE(o.dataInicial, '0000-00-00') DESC, o.numero_os DESC, o.idOs DESC
        LIMIT 6
      `)
      .all(idCarros) as Array<Record<string, unknown>>;

    const srvStmt = db.prepare(`
      SELECT COALESCE(NULLIF(TRIM(so.servico), ''), s.nome, 'Serviço #' || so.servicos_id) AS nome
      FROM servicos_os so
      LEFT JOIN servicos s ON s.idServicos = so.servicos_id
      WHERE so.os_id = ?
      ORDER BY so.idServicos_os ASC
    `);

    const orders = osRows.map((o) => {
      const idOs = Number(o.idOs);
      const srvList = (srvStmt.all(idOs) as Array<{ nome: string }>).map((x) => x.nome);
      return {
        idOs,
        numero_os: Number(o.numero_os ?? idOs),
        dataInicial: o.dataInicial ? String(o.dataInicial) : null,
        status: String(o.status || 'Aberto'),
        faturado: Number(o.faturado) === 1,
        valorTotal: Number(o.valorTotal ?? 0),
        defeito: String(o.defeito ?? ''),
        observacoes: String(o.observacoes ?? ''),
        proximaDataManutencao: o.proxima_data_manutencao ? String(o.proxima_data_manutencao) : null,
        servicosResumo: srvList,
      };
    });

    const pendingQuotes = db
      .prepare(`
        SELECT idOrcamento, numero_orcamento, data_validade, valor_total
        FROM orcamentos
        WHERE LOWER(status) = 'pendente'
          AND (idCarros = ? OR (? <> '' AND UPPER(REPLACE(veiculo_placa, '-', '')) = ?))
        ORDER BY numero_orcamento DESC
        LIMIT 3
      `)
      .all(idCarros, placaClean, placaClean) as Array<Record<string, unknown>>;

    const alerts: Array<{ level: 'warning' | 'info' | 'danger'; title: string; detail: string }> = [];
    if (String(car.bancoCouro || '').toLowerCase() === 'sim') {
      alerts.push({
        level: 'info',
        title: 'Veículo com Banco de Couro',
        detail: 'Incluir cuidado/hidratação específica para couro na higienização.',
      });
    }

    const latestOrder = orders[0];
    if (latestOrder?.proximaDataManutencao) {
      const dMaint = diffDaysFromToday(latestOrder.proximaDataManutencao);
      if (dMaint !== null && dMaint < 0) {
        alerts.push({
          level: 'danger',
          title: `Manutenção vencida há ${Math.abs(dMaint)} dia(s)`,
          detail: `Prevista na OS ${String(latestOrder.numero_os).padStart(2, '0')} para ${latestOrder.proximaDataManutencao.split('-').reverse().join('/')}.`,
        });
      } else if (dMaint !== null && dMaint <= 20) {
        alerts.push({
          level: 'warning',
          title: `Manutenção programada próxima (${dMaint} dia(s))`,
          detail: `Data prevista: ${latestOrder.proximaDataManutencao.split('-').reverse().join('/')}.`,
        });
      }
    }

    if (latestOrder?.dataInicial) {
      const dSince = -(diffDaysFromToday(latestOrder.dataInicial) ?? 0);
      if (dSince >= 90) {
        alerts.push({
          level: 'warning',
          title: `Último serviço há ${dSince} dias`,
          detail: `Última visita registrada em ${latestOrder.dataInicial.split('-').reverse().join('/')} (${latestOrder.servicosResumo.slice(0, 2).join(', ') || 'OS ' + latestOrder.numero_os}).`,
        });
      }
    }

    for (const pq of pendingQuotes) {
      alerts.push({
        level: 'info',
        title: `Orçamento ORC-${String(pq.numero_orcamento).padStart(2, '0')} em aberto`,
        detail: pq.data_validade
          ? `Válido até ${String(pq.data_validade).split('-').reverse().join('/')}.`
          : 'Aguardando retorno do cliente.',
      });
    }

    return {
      vehicle: {
        idCarros,
        idClientes,
        clienteNumeroCadastro: car.numero_cadastro !== null ? Number(car.numero_cadastro) : null,
        clienteNome: String(car.cliNome || car.nome_cliente || ''),
        carro: String(car.carro ?? ''),
        montadora: String(car.montadora ?? ''),
        placa: String(car.placa ?? ''),
        cor: String(car.cor ?? ''),
        anoModelo: String(car.anoModelo ?? ''),
        tipo: String(car.tipo ?? 'Carro'),
        bancoCouro: String(car.bancoCouro || 'Não'),
      },
      alerts,
      orders,
      totalOsCount: orders.length,
    };
  }

  /* ========================= CONFIGURAÇÕES COMPARTILHADAS (APP + DESKTOP) ========================= */
  public getAppSettings(): { settings: Record<string, unknown> | null; updatedAt: string | null } {
    const db = this.getDb();
    const row = db
      .prepare("SELECT value_json, updated_at FROM app_config WHERE key = 'studio_settings' LIMIT 1")
      .get() as { value_json: string; updated_at: string | null } | undefined;
    if (!row) return { settings: null, updatedAt: null };
    try {
      const parsed = JSON.parse(row.value_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return {
          settings: parsed as Record<string, unknown>,
          updatedAt: row.updated_at ? String(row.updated_at) : null,
        };
      }
    } catch {
      // Ignore malformed config JSON
    }
    return { settings: null, updatedAt: null };
  }

  public saveAppSettings(input: Record<string, unknown>) {
    const db = this.getDb();
    const current = this.getAppSettings().settings ?? {};
    const next: Record<string, unknown> = { ...current };

    const strFields: Array<[string, number]> = [
      ['studioName', 120],
      ['studioLegalName', 160],
      ['studioCnpj', 24],
      ['studioPhone', 40],
      ['studioWhatsapp', 40],
      ['studioEmail', 120],
      ['studioInstagram', 120],
      ['addressStreet', 180],
      ['addressNumber', 24],
      ['addressComplement', 100],
      ['addressNeighborhood', 100],
      ['addressCity', 100],
      ['addressState', 10],
      ['addressZip', 20],
      ['mapsUrl', 500],
      ['pixKey', 140],
      ['pixCity', 30],
      ['welcomeMessage', 500],
      ['closingMessage', 500],
      ['cardRateInfo', 200],
    ];
    for (const [k, maxLen] of strFields) {
      if (k in input && typeof input[k] === 'string') {
        next[k] = cleanStr(input[k], maxLen);
      }
    }

    if ('pixKeyType' in input && typeof input.pixKeyType === 'string') {
      const t = input.pixKeyType.toLowerCase();
      if (['celular', 'cpf', 'cnpj', 'email', 'aleatoria'].includes(t)) {
        next.pixKeyType = t;
      }
    }
    if ('defaultPaymentMethod' in input && typeof input.defaultPaymentMethod === 'string') {
      const m = input.defaultPaymentMethod.toLowerCase();
      if (['pix', 'credito', 'debito', 'dinheiro'].includes(m)) {
        next.defaultPaymentMethod = m;
      }
    }
    if ('includePixKeyInMessage' in input && typeof input.includePixKeyInMessage === 'boolean') {
      next.includePixKeyInMessage = input.includePixKeyInMessage;
    }
    if ('defaultInstallments' in input) {
      const inst = Math.round(safeNum(input.defaultInstallments, 5));
      next.defaultInstallments = Math.max(1, Math.min(12, inst));
    }
    if ('defaultQuoteValidityDays' in input) {
      const val = Math.round(safeNum(input.defaultQuoteValidityDays, 7));
      next.defaultQuoteValidityDays = Math.max(1, Math.min(365, val));
    }
    if ('logoDataUrl' in input && typeof input.logoDataUrl === 'string') {
      const v = input.logoDataUrl.trim();
      if (
        v === '' ||
        (v.length <= 650_000 && /^data:image\/(?:png|jpeg|jpg|webp|svg\+xml);base64,/i.test(v))
      ) {
        next.logoDataUrl = v;
      }
    }
    for (const arrField of ['warrantyOptions', 'serviceNotePresets', 'inspectionTagOptions']) {
      if (arrField in input && Array.isArray(input[arrField])) {
        next[arrField] = (input[arrField] as unknown[])
          .map((item) => cleanStr(item, 120))
          .filter(Boolean)
          .slice(0, 30);
      }
    }

    const now = nowDateTimeSQL();
    db.prepare(`
      INSERT INTO app_config (key, value_json, updated_at)
      VALUES ('studio_settings', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(JSON.stringify(next), now);

    return { ok: true, settings: next, updatedAt: now };
  }

  /* ========================= WORKSPACE OPERACIONAL (MIGRAÇÃO LOCALSTORAGE -> SQLITE) ========================= */
  private readAppConfigArray(key: string): { items: unknown[] | null; updatedAt: string | null } {
    const db = this.getDb();
    const row = db
      .prepare('SELECT value_json, updated_at FROM app_config WHERE key = ? LIMIT 1')
      .get(key) as { value_json?: string; updated_at?: string | null } | undefined;
    if (!row?.value_json) return { items: null, updatedAt: null };
    try {
      const parsed = JSON.parse(row.value_json);
      if (Array.isArray(parsed)) {
        return { items: parsed, updatedAt: row.updated_at ? String(row.updated_at) : null };
      }
    } catch {
      // Ignore malformed JSON
    }
    return { items: null, updatedAt: null };
  }

  private sanitizeWorkspaceArray(key: 'services' | 'expenses' | 'appointments', raw: unknown[]): unknown[] {
    const limit = key === 'expenses' ? 2000 : key === 'appointments' ? 500 : 300;
    return raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
      .slice(0, limit)
      .map((item) => {
        const serialized = JSON.stringify(item);
        // Guard against unexpectedly oversized individual entries
        if (key !== 'appointments' && serialized.length > 20_000) {
          throw new Error(`Registro de ${key} excede o tamanho máximo permitido.`);
        }
        if (key === 'appointments' && serialized.length > 1_800_000) {
          throw new Error('Rascunho/agendamento excede o limite de tamanho (remova fotos muito grandes).');
        }
        return item;
      });
  }

  public getWorkspaceState(): {
    services: unknown[] | null;
    expenses: unknown[] | null;
    appointments: unknown[] | null;
    updatedAt: string | null;
  } {
    const services = this.readAppConfigArray('studio_workspace_services');
    const expenses = this.readAppConfigArray('studio_workspace_expenses');
    const appointments = this.readAppConfigArray('studio_workspace_appointments');
    const dates = [services.updatedAt, expenses.updatedAt, appointments.updatedAt]
      .filter((d): d is string => Boolean(d))
      .sort();
    return {
      services: services.items,
      expenses: expenses.items,
      appointments: appointments.items,
      updatedAt: dates.length > 0 ? dates[dates.length - 1] : null,
    };
  }

  public saveWorkspaceState(input: {
    services?: unknown;
    expenses?: unknown;
    appointments?: unknown;
  }): { ok: true; saved: string[]; updatedAt: string } {
    const db = this.getDb();
    const now = nowDateTimeSQL();
    const saved: string[] = [];

    const mapping: Array<{ field: 'services' | 'expenses' | 'appointments'; dbKey: string }> = [
      { field: 'services', dbKey: 'studio_workspace_services' },
      { field: 'expenses', dbKey: 'studio_workspace_expenses' },
      { field: 'appointments', dbKey: 'studio_workspace_appointments' },
    ];

    db.exec('BEGIN;');
    try {
      const stmt = db.prepare(`
        INSERT INTO app_config (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
      `);
      for (const { field, dbKey } of mapping) {
        if (field in input && Array.isArray(input[field])) {
          const cleanList = this.sanitizeWorkspaceArray(field, input[field] as unknown[]);
          stmt.run(dbKey, JSON.stringify(cleanList), now);
          saved.push(field);
        }
      }
      db.exec('COMMIT;');
      return { ok: true, saved, updatedAt: now };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public migrateLegacyWorkspace(input: {
    services?: unknown;
    expenses?: unknown;
    appointments?: unknown;
  }): {
    ok: true;
    merged: { services: number; expenses: number; appointments: number };
    state: {
      services: unknown[] | null;
      expenses: unknown[] | null;
      appointments: unknown[] | null;
      updatedAt: string | null;
    };
  } {
    const db = this.getDb();
    const now = nowDateTimeSQL();
    const merged = { services: 0, expenses: 0, appointments: 0 };

    const mergeById = (existing: unknown[] | null, incoming: unknown[]): { list: unknown[]; added: number } => {
      const base = Array.isArray(existing) ? [...existing] : [];
      const seenIds = new Set<string>();
      for (const entry of base) {
        if (entry && typeof entry === 'object' && 'id' in entry) {
          const id = String((entry as Record<string, unknown>).id ?? '').trim();
          if (id) seenIds.add(id);
        }
      }
      let added = 0;
      for (const entry of incoming) {
        if (!entry || typeof entry !== 'object') continue;
        const id = 'id' in entry ? String((entry as Record<string, unknown>).id ?? '').trim() : '';
        if (id && seenIds.has(id)) continue;
        if (id) seenIds.add(id);
        base.push(entry);
        added += 1;
      }
      return { list: base, added };
    };

    const mapping: Array<{ field: 'services' | 'expenses' | 'appointments'; dbKey: string }> = [
      { field: 'services', dbKey: 'studio_workspace_services' },
      { field: 'expenses', dbKey: 'studio_workspace_expenses' },
      { field: 'appointments', dbKey: 'studio_workspace_appointments' },
    ];

    db.exec('BEGIN;');
    try {
      const stmt = db.prepare(`
        INSERT INTO app_config (key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
      `);
      for (const { field, dbKey } of mapping) {
        const rawIncoming = input[field];
        if (!Array.isArray(rawIncoming) || rawIncoming.length === 0) continue;
        const cleanIncoming = this.sanitizeWorkspaceArray(field, rawIncoming);
        const existing = this.readAppConfigArray(dbKey).items;
        const { list, added } = mergeById(existing, cleanIncoming);
        if (existing === null || added > 0) {
          const capped = this.sanitizeWorkspaceArray(field, list);
          stmt.run(dbKey, JSON.stringify(capped), now);
          merged[field] = added;
        }
      }
      db.exec('COMMIT;');
      return {
        ok: true,
        merged,
        state: this.getWorkspaceState(),
      };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  /* ========================= RELATÓRIO MEI (RECEITAS BRUTAS) ========================= */
  public getMeiReport(params: {
    startDate?: string;
    endDate?: string;
    dateField?: string;
  }) {
    const db = this.getDb();

    const isValidCalendarDate = (raw: string | undefined): string | null => {
      if (!raw) return null;
      const trimmed = raw.trim().slice(0, 10);
      const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return null;
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
        return null;
      }
      return trimmed;
    };

    const now = new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth() + 1;
    const defaultStart = `${curY}-${String(curM).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(curY, curM, 0)).getUTCDate();
    const defaultEnd = `${curY}-${String(curM).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    const startDate = params.startDate ? isValidCalendarDate(params.startDate) : defaultStart;
    const endDate = params.endDate ? isValidCalendarDate(params.endDate) : defaultEnd;
    if (!startDate || !endDate) {
      throw new Error('Informe datas válidas no formato AAAA-MM-DD.');
    }
    if (startDate > endDate) {
      throw new Error('A data inicial não pode ser maior que a data final.');
    }

    const dateField = params.dateField === 'vencimento' ? 'vencimento' : 'pagamento';
    const dateExpr =
      dateField === 'vencimento'
        ? "SUBSTR(COALESCE(NULLIF(l.data_vencimento, ''), l.data_pagamento), 1, 10)"
        : "SUBSTR(COALESCE(NULLIF(l.data_pagamento, ''), l.data_vencimento), 1, 10)";

    const emitente = this.getEmitente();

    const rows = db
      .prepare(`
        SELECT
          l.idLancamentos,
          l.descricao,
          l.valor,
          l.desconto,
          l.valor_desconto,
          l.tipo_desconto,
          l.data_vencimento,
          l.data_pagamento,
          l.forma_pgto,
          l.observacoes,
          l.clientes_id,
          COALESCE(c.nomeCliente, l.cliente_fornecedor, '') AS clienteNome,
          c.numero_cadastro AS clienteNumeroCadastro,
          ${dateExpr} AS dataReferencia
        FROM lancamentos l
        LEFT JOIN clientes c ON c.idClientes = l.clientes_id
        WHERE l.baixado = 1
          AND LOWER(COALESCE(l.tipo, '')) = 'receita'
          AND ${dateExpr} >= ?
          AND ${dateExpr} <= ?
        ORDER BY ${dateExpr} ASC, l.idLancamentos ASC
      `)
      .all(startDate, endDate) as Array<Record<string, unknown>>;

    let totalOs = 0;
    let totalVendas = 0;
    let totalIndustria = 0;
    let totalOutros = 0;
    let countOs = 0;
    let countVendas = 0;
    let countIndustria = 0;
    let countOutros = 0;

    const items = rows.map((r) => {
      const valorBruto = Number(r.valor ?? 0);
      const valorDesconto = Number(r.valor_desconto ?? 0);
      const valorLiquido = valorDesconto > 0 ? valorDesconto : valorBruto;
      const descricao = String(r.descricao ?? '');
      const descLower = normSearch(descricao);

      let categoria: 'servicos' | 'mercadorias' | 'industria' | 'outros' = 'outros';
      if (descLower.includes('fatura de os') || descLower.includes('ordem de servico')) {
        categoria = 'servicos';
        totalOs += valorLiquido;
        countOs += 1;
      } else if (
        descLower.includes('fatura de venda') ||
        descLower.includes('revenda') ||
        descLower.includes('venda de produto') ||
        descLower.includes('mercadoria')
      ) {
        categoria = 'mercadorias';
        totalVendas += valorLiquido;
        countVendas += 1;
      } else if (descLower.includes('industrializ')) {
        categoria = 'industria';
        totalIndustria += valorLiquido;
        countIndustria += 1;
      } else {
        categoria = 'outros';
        totalOutros += valorLiquido;
        countOutros += 1;
      }

      return {
        idLancamentos: Number(r.idLancamentos),
        descricao,
        categoria,
        valorBruto: Number(valorBruto.toFixed(2)),
        valorLiquido: Number(valorLiquido.toFixed(2)),
        dataReferencia: String(r.dataReferencia ?? ''),
        dataVencimento: r.data_vencimento ? String(r.data_vencimento) : null,
        dataPagamento: r.data_pagamento ? String(r.data_pagamento) : null,
        formaPgto: String(r.forma_pgto ?? ''),
        clienteNome: String(r.clienteNome ?? ''),
        clienteNumeroCadastro:
          r.clienteNumeroCadastro !== null && r.clienteNumeroCadastro !== undefined
            ? Number(r.clienteNumeroCadastro)
            : null,
        observacoes: String(r.observacoes ?? ''),
      };
    });

    const targetYear = endDate.slice(0, 4);
    const annualRows = db
      .prepare(`
        SELECT
          SUBSTR(${dateExpr}, 1, 7) AS ym,
          COUNT(*) AS qtd,
          COALESCE(SUM(CASE WHEN l.valor_desconto > 0 THEN l.valor_desconto ELSE l.valor END), 0) AS total
        FROM lancamentos l
        WHERE l.baixado = 1
          AND LOWER(COALESCE(l.tipo, '')) = 'receita'
          AND SUBSTR(${dateExpr}, 1, 4) = ?
        GROUP BY ym
        ORDER BY ym ASC
      `)
      .all(targetYear) as Array<{ ym: string; qtd: number; total: number }>;

    const annualTotal = Number(
      annualRows.reduce((sum, row) => sum + Number(row.total ?? 0), 0).toFixed(2)
    );
    const meiAnnualLimit = 81000;

    // Available years in DB so user can inspect previous years (e.g. 2024, 2025, 2026)
    const yearsRows = db
      .prepare(`
        SELECT DISTINCT SUBSTR(${dateExpr}, 1, 4) AS yr
        FROM lancamentos l
        WHERE l.baixado = 1
          AND LOWER(COALESCE(l.tipo, '')) = 'receita'
          AND LENGTH(${dateExpr}) >= 4
        ORDER BY yr DESC
      `)
      .all() as Array<{ yr: string }>;

    const years = Array.from(
      new Set([String(curY), ...yearsRows.map((y) => y.yr).filter((yr) => /^\d{4}$/.test(yr))])
    ).sort((a, b) => b.localeCompare(a));

    return {
      startDate,
      endDate,
      dateField,
      emitente,
      summary: {
        mercadoriasTotal: Number(totalVendas.toFixed(2)),
        industriaTotal: Number(totalIndustria.toFixed(2)),
        servicosOsTotal: Number(totalOs.toFixed(2)),
        outrosTotal: Number(totalOutros.toFixed(2)),
        totalComOutrosEmServicos: Number((totalVendas + totalIndustria + totalOs + totalOutros).toFixed(2)),
        totalEstritoMapos: Number((totalVendas + totalIndustria + totalOs).toFixed(2)),
        countOs,
        countVendas,
        countIndustria,
        countOutros,
        totalLancamentos: items.length,
      },
      annual: {
        year: targetYear,
        total: annualTotal,
        limit: meiAnnualLimit,
        remaining: Number(Math.max(0, meiAnnualLimit - annualTotal).toFixed(2)),
        percentUsed: Number(((annualTotal / meiAnnualLimit) * 100).toFixed(1)),
        months: annualRows.map((r) => ({
          ym: r.ym,
          qtd: Number(r.qtd ?? 0),
          total: Number(Number(r.total ?? 0).toFixed(2)),
        })),
      },
      years,
      items,
    };
  }

  private validateOptionalDateRange(rawStart?: string, rawEnd?: string): {
    startDate: string | null;
    endDate: string | null;
  } {
    const parseCal = (raw?: string): string | null => {
      if (!raw || !raw.trim()) return null;
      const trimmed = raw.trim().slice(0, 10);
      const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) throw new Error('Informe datas válidas no formato AAAA-MM-DD.');
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) {
        throw new Error('Data fora do intervalo permitido.');
      }
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
        throw new Error('Data inválida no calendário.');
      }
      return trimmed;
    };
    const startDate = parseCal(rawStart);
    const endDate = parseCal(rawEnd);
    if (startDate && endDate && startDate > endDate) {
      throw new Error('A data inicial não pode ser maior que a data final.');
    }
    return { startDate, endDate };
  }

  /* ========================= RELATÓRIO DE CLIENTES ========================= */
  public getClientesReport(params: {
    startDate?: string;
    endDate?: string;
    search?: string;
    tipoCliente?: string;
  }) {
    const db = this.getDb();
    const { startDate, endDate } = this.validateOptionalDateRange(params.startDate, params.endDate);
    const q = normSearch(params.search || '');
    const tipo = (params.tipoCliente || 'todos').trim();

    const rows = db
      .prepare(`
        SELECT
          c.idClientes,
          c.numero_cadastro,
          c.nomeCliente,
          c.documento,
          c.telefone,
          c.celular,
          c.email,
          c.dataCadastro,
          c.cidade,
          c.estado,
          c.fornecedor,
          c.veiculo AS veiculoLegado,
          c.placa AS placaLegado,
          (
            SELECT GROUP_CONCAT(TRIM(COALESCE(car.carro, '') || CASE WHEN TRIM(COALESCE(car.placa, '')) <> '' THEN ' (' || car.placa || ')' ELSE '' END), ' · ')
            FROM carros car
            WHERE car.idClientes = c.idClientes
          ) AS veiculosLista,
          (
            SELECT COUNT(*) FROM os o WHERE o.clientes_id = c.idClientes AND LOWER(COALESCE(o.status, '')) <> 'cancelado'
          ) AS osCount,
          (
            SELECT COALESCE(SUM(o.valorTotal), 0) FROM os o WHERE o.clientes_id = c.idClientes AND LOWER(COALESCE(o.status, '')) <> 'cancelado'
          ) AS totalGasto
        FROM clientes c
        ORDER BY c.numero_cadastro ASC, c.idClientes ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const items = rows
      .map((r) => {
        const dataCadastro = r.dataCadastro ? String(r.dataCadastro).slice(0, 10) : null;
        const isFornecedor = String(r.fornecedor ?? '').trim() === '1';
        const veiculoResumo =
          String(r.veiculosLista ?? '').trim() ||
          [String(r.veiculoLegado ?? '').trim(), String(r.placaLegado ?? '').trim()]
            .filter(Boolean)
            .join(' · ');
        return {
          idClientes: Number(r.idClientes),
          numero_cadastro: Number(r.numero_cadastro ?? r.idClientes),
          nomeCliente: String(r.nomeCliente ?? ''),
          documento: String(r.documento ?? ''),
          telefone: String(r.celular || r.telefone || ''),
          email: String(r.email ?? ''),
          dataCadastro,
          cidadeUf: [String(r.cidade ?? '').trim(), String(r.estado ?? '').trim()]
            .filter(Boolean)
            .join('/'),
          tipoCadastro: isFornecedor ? 'Fornecedor' : 'Cliente',
          isFornecedor,
          veiculoResumo,
          osCount: Number(r.osCount ?? 0),
          totalGasto: Number(Number(r.totalGasto ?? 0).toFixed(2)),
        };
      })
      .filter((it) => {
        if (tipo === '0' && it.isFornecedor) return false;
        if (tipo === '1' && !it.isFornecedor) return false;
        if (startDate && (!it.dataCadastro || it.dataCadastro < startDate)) return false;
        if (endDate && (!it.dataCadastro || it.dataCadastro > endDate)) return false;
        if (q) {
          const hay = normSearch(
            `${it.numero_cadastro} ${it.nomeCliente} ${it.documento} ${it.telefone} ${it.veiculoResumo} ${it.cidadeUf}`
          );
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    return {
      emitente: this.getEmitente(),
      filters: { startDate, endDate, search: params.search || '', tipoCliente: tipo },
      summary: {
        totalRegistros: items.length,
        totalClientes: items.filter((i) => !i.isFornecedor).length,
        totalFornecedores: items.filter((i) => i.isFornecedor).length,
        totalOs: items.reduce((s, i) => s + i.osCount, 0),
        totalFaturado: Number(items.reduce((s, i) => s + i.totalGasto, 0).toFixed(2)),
      },
      items,
    };
  }

  /* ========================= RELATÓRIO DE PRODUTOS ========================= */
  public getProdutosReport(params: {
    search?: string;
    precoMin?: number | null;
    precoMax?: number | null;
    estoqueMin?: number | null;
    estoqueMax?: number | null;
    onlyMinStock?: boolean;
  }) {
    const db = this.getDb();
    const q = normSearch(params.search || '');
    const rows = db
      .prepare(`
        SELECT idProdutos, codDeBarra, descricao, unidade, precoCompra, precoVenda, estoque, estoqueMinimo
        FROM produtos
        ORDER BY descricao COLLATE NOCASE ASC, idProdutos ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const items = rows
      .map((r) => {
        const estoque = Number(r.estoque ?? 0);
        const estoqueMinimo = Number(r.estoqueMinimo ?? 0);
        const precoCompra = r.precoCompra !== null && r.precoCompra !== undefined ? Number(r.precoCompra) : 0;
        const precoVenda = Number(r.precoVenda ?? 0);
        return {
          idProdutos: Number(r.idProdutos),
          codDeBarra: String(r.codDeBarra ?? ''),
          descricao: String(r.descricao ?? ''),
          unidade: String(r.unidade ?? 'UN'),
          precoCompra: Number(precoCompra.toFixed(2)),
          precoVenda: Number(precoVenda.toFixed(2)),
          estoque,
          estoqueMinimo,
          estoqueBaixo: estoque <= estoqueMinimo,
          valorEstoqueVenda: Number((Math.max(0, estoque) * precoVenda).toFixed(2)),
          valorEstoqueCusto: Number((Math.max(0, estoque) * precoCompra).toFixed(2)),
        };
      })
      .filter((it) => {
        if (params.onlyMinStock && !it.estoqueBaixo) return false;
        if (params.precoMin !== null && params.precoMin !== undefined && it.precoVenda < params.precoMin) return false;
        if (params.precoMax !== null && params.precoMax !== undefined && it.precoVenda > params.precoMax) return false;
        if (params.estoqueMin !== null && params.estoqueMin !== undefined && it.estoque < params.estoqueMin) return false;
        if (params.estoqueMax !== null && params.estoqueMax !== undefined && it.estoque > params.estoqueMax) return false;
        if (q) {
          const hay = normSearch(`${it.codDeBarra} ${it.descricao} ${it.idProdutos}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    return {
      emitente: this.getEmitente(),
      summary: {
        totalProdutos: items.length,
        estoqueBaixoCount: items.filter((i) => i.estoqueBaixo).length,
        totalUnidades: items.reduce((s, i) => s + Math.max(0, i.estoque), 0),
        valorTotalVenda: Number(items.reduce((s, i) => s + i.valorEstoqueVenda, 0).toFixed(2)),
        valorTotalCusto: Number(items.reduce((s, i) => s + i.valorEstoqueCusto, 0).toFixed(2)),
      },
      items,
    };
  }

  /* ========================= RELATÓRIO DE SERVIÇOS ========================= */
  public getServicosReport(params: {
    servico?: string;
    cliente?: string;
    precoMin?: number | null;
    precoMax?: number | null;
  }) {
    const db = this.getDb();
    const qSrv = normSearch(params.servico || '');
    const qCli = normSearch(params.cliente || '');

    // If filtering by client name, aggregate from servicos_os joined with os + clientes
    const rows = db
      .prepare(`
        SELECT
          s.idServicos,
          s.nome,
          s.descricao,
          s.preco,
          s.manutencao_obrigatoria,
          s.intervalos_meses,
          COALESCE((
            SELECT SUM(so.quantidade)
            FROM servicos_os so
            INNER JOIN os o ON o.idOs = so.os_id
            LEFT JOIN clientes c ON c.idClientes = o.clientes_id
            WHERE so.servicos_id = s.idServicos
              AND LOWER(COALESCE(o.status, '')) <> 'cancelado'
              AND (? = '' OR LOWER(COALESCE(c.nomeCliente, '')) LIKE ?)
          ), 0) AS qtdRealizada,
          COALESCE((
            SELECT SUM(so.subTotal)
            FROM servicos_os so
            INNER JOIN os o ON o.idOs = so.os_id
            LEFT JOIN clientes c ON c.idClientes = o.clientes_id
            WHERE so.servicos_id = s.idServicos
              AND LOWER(COALESCE(o.status, '')) <> 'cancelado'
              AND (? = '' OR LOWER(COALESCE(c.nomeCliente, '')) LIKE ?)
          ), 0) AS faturamentoOs,
          COALESCE((
            SELECT SUM(sp.quantidade * COALESCE(p.precoCompra, p.precoVenda, 0))
            FROM servico_produtos sp
            INNER JOIN produtos p ON p.idProdutos = sp.produtos_id
            WHERE sp.servicos_id = s.idServicos
          ), 0) AS custoInsumos
        FROM servicos s
        ORDER BY faturamentoOs DESC, s.nome COLLATE NOCASE ASC
      `)
      .all(qCli, `%${qCli}%`, qCli, `%${qCli}%`) as Array<Record<string, unknown>>;

    const items = rows
      .map((r) => {
        const preco = Number(r.preco ?? 0);
        const custoInsumos = Number(Number(r.custoInsumos ?? 0).toFixed(2));
        return {
          idServicos: Number(r.idServicos),
          nome: String(r.nome ?? ''),
          descricao: String(r.descricao ?? ''),
          preco: Number(preco.toFixed(2)),
          custoInsumos,
          margemUnitaria: Number((preco - custoInsumos).toFixed(2)),
          manutencaoObrigatoria: Number(r.manutencao_obrigatoria ?? 0) === 1,
          intervalosMeses: String(r.intervalos_meses ?? ''),
          qtdRealizada: Number(r.qtdRealizada ?? 0),
          faturamentoOs: Number(Number(r.faturamentoOs ?? 0).toFixed(2)),
        };
      })
      .filter((it) => {
        if (qCli && it.qtdRealizada === 0) return false;
        if (qSrv && !normSearch(`${it.nome} ${it.descricao}`).includes(qSrv)) return false;
        if (params.precoMin !== null && params.precoMin !== undefined && it.preco < params.precoMin) return false;
        if (params.precoMax !== null && params.precoMax !== undefined && it.preco > params.precoMax) return false;
        return true;
      });

    return {
      emitente: this.getEmitente(),
      summary: {
        totalServicos: items.length,
        totalExecucoes: items.reduce((s, i) => s + i.qtdRealizada, 0),
        faturamentoTotal: Number(items.reduce((s, i) => s + i.faturamentoOs, 0).toFixed(2)),
        precoMedio:
          items.length > 0
            ? Number((items.reduce((s, i) => s + i.preco, 0) / items.length).toFixed(2))
            : 0,
      },
      items,
    };
  }

  /* ========================= RELATÓRIO DE ORDENS DE SERVIÇO ========================= */
  public getOsReport(params: {
    startDate?: string;
    endDate?: string;
    cliente?: string;
    status?: string;
    faturado?: string;
  }) {
    const db = this.getDb();
    const { startDate, endDate } = this.validateOptionalDateRange(params.startDate, params.endDate);
    const qCli = normSearch(params.cliente || '');
    const statusFilter = normSearch(params.status || '');
    const faturadoFilter = (params.faturado || 'todos').toLowerCase();

    const rows = db
      .prepare(`
        SELECT
          o.idOs,
          o.numero_os,
          o.dataInicial,
          o.dataFinal,
          o.status,
          o.faturado,
          o.valorTotal,
          o.desconto,
          o.valor_desconto,
          o.tipo_desconto,
          o.garantia,
          c.numero_cadastro,
          c.nomeCliente,
          c.documento,
          c.telefone,
          c.celular,
          COALESCE(NULLIF(car.carro, ''), NULLIF(c.veiculo, ''), '') AS veiculo,
          COALESCE(NULLIF(car.placa, ''), NULLIF(c.placa, ''), '') AS placa,
          (
            SELECT GROUP_CONCAT(so.servico, ', ')
            FROM servicos_os so
            WHERE so.os_id = o.idOs
          ) AS servicosResumo
        FROM os o
        INNER JOIN clientes c ON c.idClientes = o.clientes_id
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        ORDER BY COALESCE(o.dataInicial, '0000-00-00') DESC, o.numero_os DESC, o.idOs DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const items = rows
      .map((r) => {
        const dataInicial = r.dataInicial ? String(r.dataInicial).slice(0, 10) : null;
        const dataFinal = r.dataFinal ? String(r.dataFinal).slice(0, 10) : null;
        return {
          idOs: Number(r.idOs),
          numero_os: Number(r.numero_os ?? r.idOs),
          dataInicial,
          dataFinal,
          status: String(r.status ?? ''),
          faturado: Number(r.faturado ?? 0) === 1,
          valorTotal: Number(Number(r.valorTotal ?? 0).toFixed(2)),
          desconto: Number(Number(r.desconto ?? 0).toFixed(2)),
          numero_cadastro: Number(r.numero_cadastro ?? 0),
          nomeCliente: String(r.nomeCliente ?? ''),
          documento: String(r.documento ?? ''),
          telefone: String(r.celular || r.telefone || ''),
          veiculo: String(r.veiculo ?? ''),
          placa: String(r.placa ?? ''),
          servicosResumo: String(r.servicosResumo ?? ''),
        };
      })
      .filter((it) => {
        if (startDate && (!it.dataInicial || it.dataInicial < startDate)) return false;
        if (endDate && (!it.dataInicial || it.dataInicial > endDate)) return false;
        if (statusFilter && statusFilter !== 'todos' && normSearch(it.status) !== statusFilter) {
          return false;
        }
        if (faturadoFilter === 'sim' && !it.faturado) return false;
        if (faturadoFilter === 'nao' && it.faturado) return false;
        if (qCli) {
          const hay = normSearch(
            `${it.numero_os} ${it.numero_cadastro} ${it.nomeCliente} ${it.documento} ${it.telefone} ${it.veiculo} ${it.placa}`
          );
          if (!hay.includes(qCli)) return false;
        }
        return true;
      });

    const ativas = items.filter((i) => normSearch(i.status) !== 'cancelado');

    return {
      emitente: this.getEmitente(),
      summary: {
        totalOs: items.length,
        osFaturadas: items.filter((i) => i.faturado).length,
        osCanceladas: items.filter((i) => normSearch(i.status) === 'cancelado').length,
        valorTotal: Number(ativas.reduce((s, i) => s + i.valorTotal, 0).toFixed(2)),
        valorFaturado: Number(
          items.filter((i) => i.faturado).reduce((s, i) => s + i.valorTotal, 0).toFixed(2)
        ),
      },
      items,
    };
  }

  /* ========================= RELATÓRIO DE ORÇAMENTOS ========================= */
  public getOrcamentosReport(params: {
    startDate?: string;
    endDate?: string;
    cliente?: string;
    status?: string;
  }) {
    const db = this.getDb();
    const { startDate, endDate } = this.validateOptionalDateRange(params.startDate, params.endDate);
    const q = normSearch(params.cliente || '');
    const statusFilter = (params.status || 'todos').toLowerCase();

    const rows = db
      .prepare(`
        SELECT
          idOrcamento, numero_orcamento, status, cliente_nome, cliente_telefone,
          veiculo_modelo, veiculo_placa, data_emissao, data_validade,
          forma_pgto_prevista, valor_cartao, valor_pix, valor_total, numero_os,
          cliente_aprovou_em, cliente_ajuste_em
        FROM orcamentos
        ORDER BY numero_orcamento DESC, idOrcamento DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const items = rows
      .map((r) => {
        const dataEmissao = r.data_emissao ? String(r.data_emissao).slice(0, 10) : null;
        return {
          idOrcamento: Number(r.idOrcamento),
          numero_orcamento: Number(r.numero_orcamento ?? r.idOrcamento),
          status: String(r.status ?? 'pendente'),
          cliente_nome: String(r.cliente_nome ?? ''),
          cliente_telefone: String(r.cliente_telefone ?? ''),
          veiculo_modelo: String(r.veiculo_modelo ?? ''),
          veiculo_placa: String(r.veiculo_placa ?? ''),
          data_emissao: dataEmissao,
          data_validade: r.data_validade ? String(r.data_validade).slice(0, 10) : null,
          forma_pgto_prevista: String(r.forma_pgto_prevista ?? 'pix'),
          valor_cartao: Number(Number(r.valor_cartao ?? 0).toFixed(2)),
          valor_pix: Number(Number(r.valor_pix ?? 0).toFixed(2)),
          valor_total: Number(Number(r.valor_total ?? 0).toFixed(2)),
          numero_os: r.numero_os ? Number(r.numero_os) : null,
          solicitouAjuste: Boolean(r.cliente_ajuste_em),
        };
      })
      .filter((it) => {
        if (startDate && (!it.data_emissao || it.data_emissao < startDate)) return false;
        if (endDate && (!it.data_emissao || it.data_emissao > endDate)) return false;
        if (statusFilter !== 'todos' && it.status.toLowerCase() !== statusFilter) return false;
        if (q) {
          const hay = normSearch(
            `${it.numero_orcamento} ${it.cliente_nome} ${it.cliente_telefone} ${it.veiculo_modelo} ${it.veiculo_placa}`
          );
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    return {
      emitente: this.getEmitente(),
      summary: {
        totalOrcamentos: items.length,
        pendentes: items.filter((i) => i.status === 'pendente').length,
        aprovados: items.filter((i) => i.status === 'aprovado').length,
        recusados: items.filter((i) => i.status === 'recusado').length,
        valorTotalPix: Number(items.reduce((s, i) => s + i.valor_pix, 0).toFixed(2)),
        valorAprovado: Number(
          items.filter((i) => i.status === 'aprovado').reduce((s, i) => s + i.valor_total, 0).toFixed(2)
        ),
      },
      items,
    };
  }

  /* ========================= RELATÓRIO FINANCEIRO ========================= */
  public getFinanceiroReport(params: {
    startDate?: string;
    endDate?: string;
    tipo?: string;
    situacao?: string;
    formaPgto?: string;
    dateField?: string;
  }) {
    const db = this.getDb();
    const { startDate, endDate } = this.validateOptionalDateRange(params.startDate, params.endDate);
    const tipoFilter = (params.tipo || 'todos').toLowerCase();
    const situacaoFilter = (params.situacao || 'todos').toLowerCase();
    const formaFilter = normSearch(params.formaPgto || '');
    const usePagamento = params.dateField === 'pagamento';

    const rows = db
      .prepare(`
        SELECT
          l.idLancamentos,
          l.descricao,
          l.valor,
          l.desconto,
          l.valor_desconto,
          l.data_vencimento,
          l.data_pagamento,
          l.baixado,
          l.forma_pgto,
          l.tipo,
          COALESCE(c.nomeCliente, l.cliente_fornecedor, '') AS clienteNome,
          c.numero_cadastro
        FROM lancamentos l
        LEFT JOIN clientes c ON c.idClientes = l.clientes_id
        ORDER BY COALESCE(l.data_vencimento, l.data_pagamento, '0000-00-00') DESC, l.idLancamentos DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const items = rows
      .map((r) => {
        const valor = Number(r.valor ?? 0);
        const valorDesconto = Number(r.valor_desconto ?? 0);
        const valorLiquido = Number((valorDesconto > 0 ? valorDesconto : valor).toFixed(2));
        const dataVencimento = r.data_vencimento ? String(r.data_vencimento).slice(0, 10) : null;
        const dataPagamento = r.data_pagamento ? String(r.data_pagamento).slice(0, 10) : null;
        const dataRef = usePagamento ? (dataPagamento || dataVencimento) : (dataVencimento || dataPagamento);
        const baixado = Number(r.baixado ?? 0) === 1;
        const tipo = String(r.tipo || 'receita').toLowerCase() === 'despesa' ? 'despesa' : 'receita';
        return {
          idLancamentos: Number(r.idLancamentos),
          descricao: String(r.descricao ?? ''),
          clienteNome: String(r.clienteNome ?? ''),
          numero_cadastro:
            r.numero_cadastro !== null && r.numero_cadastro !== undefined
              ? Number(r.numero_cadastro)
              : null,
          tipo,
          baixado,
          forma_pgto: String(r.forma_pgto ?? ''),
          data_vencimento: dataVencimento,
          data_pagamento: dataPagamento,
          dataReferencia: dataRef,
          valorBruto: Number(valor.toFixed(2)),
          valorLiquido,
        };
      })
      .filter((it) => {
        if (startDate && (!it.dataReferencia || it.dataReferencia < startDate)) return false;
        if (endDate && (!it.dataReferencia || it.dataReferencia > endDate)) return false;
        if (tipoFilter !== 'todos' && it.tipo !== tipoFilter) return false;
        if (situacaoFilter === 'pago' && !it.baixado) return false;
        if (situacaoFilter === 'pendente' && it.baixado) return false;
        if (formaFilter && formaFilter !== 'todas' && normSearch(it.forma_pgto) !== formaFilter) {
          return false;
        }
        return true;
      });

    let receitasPagas = 0;
    let receitasPendentes = 0;
    let despesasPagas = 0;
    let despesasPendentes = 0;
    for (const it of items) {
      if (it.tipo === 'despesa') {
        if (it.baixado) despesasPagas += it.valorLiquido;
        else despesasPendentes += it.valorLiquido;
      } else {
        if (it.baixado) receitasPagas += it.valorLiquido;
        else receitasPendentes += it.valorLiquido;
      }
    }

    return {
      emitente: this.getEmitente(),
      summary: {
        totalRegistros: items.length,
        receitasPagas: Number(receitasPagas.toFixed(2)),
        receitasPendentes: Number(receitasPendentes.toFixed(2)),
        despesasPagas: Number(despesasPagas.toFixed(2)),
        despesasPendentes: Number(despesasPendentes.toFixed(2)),
        saldoRealizado: Number((receitasPagas - despesasPagas).toFixed(2)),
      },
      items,
    };
  }

  /* ========================= RELATÓRIO SKU (PRODUTOS EM OS) ========================= */
  public getSkuReport(params: {
    startDate?: string;
    endDate?: string;
    cliente?: string;
    produto?: string;
  }) {
    const db = this.getDb();
    const { startDate, endDate } = this.validateOptionalDateRange(params.startDate, params.endDate);
    const qCli = normSearch(params.cliente || '');
    const qProd = normSearch(params.produto || '');

    const rows = db
      .prepare(`
        SELECT
          po.idProdutos_os,
          po.os_id,
          po.produtos_id,
          COALESCE(NULLIF(po.descricao, ''), p.descricao, 'Produto') AS descricao,
          COALESCE(p.codDeBarra, '') AS codDeBarra,
          COALESCE(p.unidade, 'UN') AS unidade,
          po.quantidade,
          po.preco,
          po.subTotal,
          o.numero_os,
          o.dataInicial,
          o.status,
          c.numero_cadastro,
          c.nomeCliente
        FROM produtos_os po
        INNER JOIN os o ON o.idOs = po.os_id
        LEFT JOIN produtos p ON p.idProdutos = po.produtos_id
        LEFT JOIN clientes c ON c.idClientes = o.clientes_id
        WHERE LOWER(COALESCE(o.status, '')) <> 'cancelado'
        ORDER BY COALESCE(o.dataInicial, '0000-00-00') DESC, po.idProdutos_os DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const items = rows
      .map((r) => ({
        idProdutos_os: Number(r.idProdutos_os),
        os_id: Number(r.os_id),
        numero_os: Number(r.numero_os ?? r.os_id),
        produtos_id: Number(r.produtos_id ?? 0),
        codDeBarra: String(r.codDeBarra ?? ''),
        descricao: String(r.descricao ?? ''),
        unidade: String(r.unidade ?? 'UN'),
        quantidade: Number(r.quantidade ?? 0),
        preco: Number(Number(r.preco ?? 0).toFixed(2)),
        subTotal: Number(Number(r.subTotal ?? 0).toFixed(2)),
        dataInicial: r.dataInicial ? String(r.dataInicial).slice(0, 10) : null,
        status: String(r.status ?? ''),
        numero_cadastro: Number(r.numero_cadastro ?? 0),
        nomeCliente: String(r.nomeCliente ?? ''),
      }))
      .filter((it) => {
        if (startDate && (!it.dataInicial || it.dataInicial < startDate)) return false;
        if (endDate && (!it.dataInicial || it.dataInicial > endDate)) return false;
        if (qCli) {
          const hay = normSearch(`${it.numero_cadastro} ${it.nomeCliente} ${it.numero_os}`);
          if (!hay.includes(qCli)) return false;
        }
        if (qProd) {
          const hay = normSearch(`${it.codDeBarra} ${it.descricao} ${it.produtos_id}`);
          if (!hay.includes(qProd)) return false;
        }
        return true;
      });

    // Consolidated per SKU
    const skuMap = new Map<
      string,
      {
        produtos_id: number;
        codDeBarra: string;
        descricao: string;
        unidade: string;
        quantidadeTotal: number;
        valorTotal: number;
        osCount: number;
      }
    >();
    for (const it of items) {
      const key = `${it.produtos_id}:${it.descricao.toLowerCase()}`;
      const prev = skuMap.get(key) ?? {
        produtos_id: it.produtos_id,
        codDeBarra: it.codDeBarra,
        descricao: it.descricao,
        unidade: it.unidade,
        quantidadeTotal: 0,
        valorTotal: 0,
        osCount: 0,
      };
      prev.quantidadeTotal = Number((prev.quantidadeTotal + it.quantidade).toFixed(3));
      prev.valorTotal = Number((prev.valorTotal + it.subTotal).toFixed(2));
      prev.osCount += 1;
      skuMap.set(key, prev);
    }

    const consolidated = Array.from(skuMap.values()).sort((a, b) => b.valorTotal - a.valorTotal);

    return {
      emitente: this.getEmitente(),
      summary: {
        totalMovimentos: items.length,
        totalSkusDistintos: consolidated.length,
        quantidadeTotal: Number(items.reduce((s, i) => s + i.quantidade, 0).toFixed(3)),
        valorTotal: Number(items.reduce((s, i) => s + i.subTotal, 0).toFixed(2)),
      },
      consolidated,
      items,
    };
  }
}

