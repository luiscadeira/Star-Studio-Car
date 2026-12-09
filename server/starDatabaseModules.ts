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
        SELECT idClientes, numero_cadastro, nomeCliente, telefone, celular, documento
        FROM clientes
        ORDER BY numero_cadastro ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const carros = db
      .prepare(`
        SELECT idCarros, idClientes, carro, placa, montadora, cor, anoModelo, tipo
        FROM carros
        ORDER BY idCarros DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const servicos = db
      .prepare(`
        SELECT idServicos, nome, descricao, preco, manutencao_obrigatoria, intervalos_meses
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
      })),
      servicos: servicos.map((s) => ({
        idServicos: Number(s.idServicos),
        nome: String(s.nome ?? ''),
        descricao: String(s.descricao ?? ''),
        preco: Number(s.preco ?? 0),
        manutencao_obrigatoria: Number(s.manutencao_obrigatoria ?? 0) === 1,
        intervalos_meses: String(s.intervalos_meses ?? ''),
      })),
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
        WHERE o.proxima_data_manutencao IS NOT NULL AND o.proxima_data_manutencao <> ''
        ORDER BY o.proxima_data_manutencao DESC, o.numero_os DESC
        LIMIT 6
      `)
      .all() as Array<Record<string, unknown>>;

    const emitente = db
      .prepare('SELECT * FROM emitente LIMIT 1')
      .get() as Record<string, unknown> | undefined;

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
      },
      finance: {
        receitasPagas,
        despesasPagas,
        saldoRealizado: receitasPagas - despesasPagas,
        receitasAbertas: Number(lancStats.receitasAbertas ?? 0),
        despesasAbertas: Number(lancStats.despesasAbertas ?? 0),
        valorTotalOs: Number(osStats.valorTotalOs ?? 0),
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
    };
  }

  /* ========================= VEÍCULOS (carros) ========================= */
  public listVehicles(params: {
    search?: string;
    tipo?: string;
    bancoCouro?: string;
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
      status: String(r.status ?? ''),
      bancoCouro: String(r.bancoCouro || 'Não'),
      dataCadastro: r.dataCadastro ? String(r.dataCadastro) : null,
      dataAlteracao: r.dataAlteracao ? String(r.dataAlteracao) : null,
      osCount: Number(r.osCount ?? 0),
      lastOsDate: r.lastOsDate ? String(r.lastOsDate) : null,
    }));

    const metrics = {
      total: all.length,
      carros: all.filter((v) => v.tipo.toLowerCase() === 'carro').length,
      motos: all.filter((v) => v.tipo.toLowerCase() === 'moto').length,
      outros: all.filter((v) => !['carro', 'moto'].includes(v.tipo.toLowerCase())).length,
      comCouro: all.filter((v) => v.bancoCouro.toLowerCase() === 'sim').length,
      comOs: all.filter((v) => v.osCount > 0).length,
    };

    const q = normSearch(params.search || '');
    const qAlnum = (params.search || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    const tipoFilter = (params.tipo || 'todos').toLowerCase();
    const couroFilter = (params.bancoCouro || 'todos').toLowerCase();

    const filtered = all.filter((v) => {
      if (tipoFilter !== 'todos' && v.tipo.toLowerCase() !== tipoFilter) return false;
      if (couroFilter === 'sim' && v.bancoCouro.toLowerCase() !== 'sim') return false;
      if (couroFilter === 'nao' && v.bancoCouro.toLowerCase() === 'sim') return false;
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
        cleanStr(input.status, 100),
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
      cleanStr(input.status, 100),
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

  public createProduct(input: Record<string, unknown>) {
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

    return { idProdutos: Number(res.lastInsertRowid) };
  }

  public updateProduct(idProdutos: number, input: Record<string, unknown>) {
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
        UPDATE produtos SET
          codDeBarra = ?, descricao = ?, unidade = ?, precoCompra = ?, precoVenda = ?,
          estoque = ?, estoqueMinimo = ?, entrada = ?, saida = ?
        WHERE idProdutos = ?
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
        saida,
        idProdutos
      );
    if (res.changes === 0) throw new Error('Produto não encontrado.');
    return { ok: true };
  }

  public adjustProductStock(idProdutos: number, delta: number) {
    const db = this.getDb();
    const cur = db
      .prepare('SELECT estoque FROM produtos WHERE idProdutos = ?')
      .get(idProdutos) as { estoque: number } | undefined;
    if (!cur) throw new Error('Produto não encontrado.');
    const next = Math.max(0, cur.estoque + Math.trunc(delta));
    db.prepare('UPDATE produtos SET estoque = ? WHERE idProdutos = ?').run(next, idProdutos);
    return { ok: true, estoque: next };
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
          car.cor AS cor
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

    const inicio = safeDateTime(input.data_hora_inicio);
    const fim = safeDateTime(input.data_hora_fim) || inicio;
    if (!inicio) throw new Error('Informe data e hora de início.');

    const allowedStatus = new Set(['pendente', 'confirmado', 'concluido', 'cancelado']);
    const rawStatus = cleanStr(input.status, 20).toLowerCase();
    const status = allowedStatus.has(rawStatus) ? rawStatus : 'pendente';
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

    const inicio = safeDateTime(input.data_hora_inicio);
    const fim = safeDateTime(input.data_hora_fim) || inicio;
    if (!inicio) throw new Error('Informe data e hora de início.');

    const allowedStatus = new Set(['pendente', 'confirmado', 'concluido', 'cancelado']);
    const rawStatus = cleanStr(input.status, 20).toLowerCase();
    const status = allowedStatus.has(rawStatus) ? rawStatus : 'pendente';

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

  public deleteAgendamento(id: number) {
    const res = this.getDb().prepare('DELETE FROM agendamentos WHERE id = ?').run(id);
    if (res.changes === 0) return { ok: false, error: 'Agendamento não encontrado.' };
    return { ok: true };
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
      return {
        idOs,
        numero_os,
        dataInicial,
        dataFinal: r.dataFinal ? String(r.dataFinal) : null,
        garantia: String(r.garantia ?? ''),
        status,
        faturado: Number(r.faturado) === 1,
        valorTotal: Number(r.valorTotal ?? 0),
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

  public createOs(input: Record<string, unknown>) {
    const db = this.getDb();
    const clientesId = Math.trunc(safeNum(input.clientes_id, 0));
    const client = db
      .prepare('SELECT idClientes, nomeCliente FROM clientes WHERE idClientes = ?')
      .get(clientesId) as { idClientes: number; nomeCliente: string } | undefined;
    if (!client) throw new Error('Selecione um cliente válido.');

    const idCarros = Math.max(0, Math.trunc(safeNum(input.idCarros, 0)));
    const today = new Date().toISOString().slice(0, 10);
    const dataInicial = safeDate(input.dataInicial) || today;
    const dataFinal = safeDate(input.dataFinal);
    const proximaManut = safeDate(input.proxima_data_manutencao);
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
            status, observacoes, laudoTecnico, valorTotal, clientes_id, lancamento,
            faturado, desconto, valor_desconto, tipo_desconto, idCarros,
            quantidade_meses, banco_couro, proxima_data_manutencao
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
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

      // Optional automatic financial entry when creating directly as faturado + forma_pgto selected
      if (input.gerarLancamento === true && finalTotal > 0) {
        const formaPgto = cleanStr(input.forma_pgto, 100) || 'Pix';
        const lRes = db
          .prepare(`
            INSERT INTO lancamentos (
              descricao, valor, desconto, valor_desconto, tipo_desconto,
              data_vencimento, data_pagamento, baixado, cliente_fornecedor,
              forma_pgto, tipo, observacoes, clientes_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'receita', '', ?)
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
            clientesId
          );
        db.prepare('UPDATE os SET lancamento = ? WHERE idOs = ?').run(
          Number(lRes.lastInsertRowid),
          newOsId
        );
      }

      db.exec('COMMIT;');
      return { idOs: newOsId, numero_os: nextNumeroOs };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public updateOsStatus(idOs: number, rawStatus: string, faturado?: boolean) {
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
    const fatVal = faturado !== undefined ? (faturado ? 1 : 0) : status === 'Faturado' ? 1 : 0;
    const res = this.getDb()
      .prepare('UPDATE os SET status = ?, faturado = ? WHERE idOs = ?')
      .run(status, fatVal, idOs);
    if (res.changes === 0) throw new Error('OS não encontrada.');
    return { ok: true, status, faturado: fatVal === 1 };
  }

  /* ========================= LANÇAMENTOS (lancamentos) ========================= */
  public listLancamentos(params: {
    search?: string;
    tipo?: string;
    baixado?: string;
    forma?: string;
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
        observacoes: String(r.observacoes ?? ''),
      };
    });

    const q = normSearch(params.search || '');
    const tipoFilter = (params.tipo || 'todos').toLowerCase();
    const baixFilter = (params.baixado || 'todos').toLowerCase();
    const formaFilter = (params.forma || 'todos').toLowerCase();
    const yearFilter = params.year || 'todos';

    const filtered = all.filter((l) => {
      if (tipoFilter !== 'todos' && l.tipo !== tipoFilter) return false;
      if (baixFilter === 'pago' && !l.baixado) return false;
      if (baixFilter === 'aberto' && l.baixado) return false;
      if (formaFilter !== 'todos' && l.forma_pgto.toLowerCase() !== formaFilter) return false;
      if (yearFilter !== 'todos') {
        const ref = l.data_vencimento || l.data_pagamento || '';
        if (!ref.startsWith(yearFilter)) return false;
      }
      if (!q) return true;
      return (
        normSearch(l.descricao).includes(q) ||
        normSearch(l.cliente_fornecedor).includes(q) ||
        normSearch(l.forma_pgto).includes(q) ||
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
      for (const l of list) {
        if (l.tipo === 'despesa') {
          if (l.baixado) despesasPagas += l.valorLiquido;
          else despesasAbertas += l.valorLiquido;
        } else {
          if (l.baixado) receitasPagas += l.valorLiquido;
          else receitasAbertas += l.valorLiquido;
        }
      }
      return {
        receitasPagas,
        despesasPagas,
        saldoRealizado: receitasPagas - despesasPagas,
        receitasAbertas,
        despesasAbertas,
        totalAbertos: list.filter((x) => !x.baixado).length,
      };
    };

    return {
      lancamentos: filtered,
      metrics: {
        total: all.length,
        filteredCount: filtered.length,
        ...calcTotals(filtered),
      },
      years: Array.from(yearsSet).sort((a, b) => b.localeCompare(a)),
      formas: Array.from(formasSet).sort((a, b) => a.localeCompare(b)),
    };
  }

  public createLancamento(input: Record<string, unknown>) {
    const db = this.getDb();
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

    const res = db
      .prepare(`
        INSERT INTO lancamentos (
          descricao, valor, desconto, valor_desconto, tipo_desconto,
          data_vencimento, data_pagamento, baixado, cliente_fornecedor,
          forma_pgto, tipo, observacoes, clientes_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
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
        clientesId
      );

    return { idLancamentos: Number(res.lastInsertRowid) };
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
        forma_pgto = ?, tipo = ?, observacoes = ?, clientes_id = ?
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
        telefone, whatsapp, email, url_logo, cep, instagram, facebook, website, google_business,
        responsavel, maps_url
      ) VALUES (1, '', 'STAR STUDIO CAR', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'Luis', 'https://maps.app.goo.gl/KPY28spUTp2C3Xp58')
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
      website,
      google_business,
      responsavel,
      maps_url,
      current.id
    );

    return this.getEmitente();
  }
}
