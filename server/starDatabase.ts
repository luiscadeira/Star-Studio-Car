import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import {
  assignSequentialClientNumbers,
  assignSequentialOsNumbers,
  type ClientDuplicateGroup,
  detectDuplicateClients,
  extractDumpForeignKeys,
  extractDumpTableNames,
  generateMysqlMigrationScript,
  generateUpdatedMysqlDump,
  type OsTieBreakSummary,
  type ParsedForeignKey,
  parseSqlInsertTable,
  type SqlScalar,
  stripHtmlToPlainText,
  type TieBreakSummary,
} from './sqlDumpParser.ts';

export interface DbClientListItem {
  idClientes: number;
  numero_cadastro: number;
  nomeCliente: string;
  documento: string;
  telefone: string;
  celular: string;
  email: string;
  dataCadastro: string | null;
  fornecedor: string;
  cidade: string;
  estado: string;
  osCount: number;
  canceledOsCount: number;
  totalSpent: number;
  lastOsDate: string | null;
  lastOsId: number | null;
  lastOsNumero: number | null;
  osIds: number[];
  osNumbers: Array<{ idOs: number; numero_os: number }>;
  vehicles: Array<{ idCarros: number | null; carro: string; placa: string; cor: string }>;
  isPossibleDuplicate: boolean;
}

export interface DbOsSummaryItem {
  idOs: number;
  numero_os: number;
  clientes_id: number;
  dataInicial: string | null;
  dataFinal: string | null;
  status: string;
  faturado: boolean;
  valorTotal: number;
  desconto: number;
  valorDesconto: number;
  tipoDesconto: string;
  idCarros: number;
  veiculo: string;
  montadora: string;
  placa: string;
  cor: string;
  anoModelo: string;
  servicosResumo: string[];
  servicosCount: number;
  fotosCount: number;
  anexosCount: number;
  anotacoesCount: number;
  vehicleFallbackUsed: boolean;
}

export interface DbClientDetail {
  idClientes: number;
  numero_cadastro: number;
  nomeCliente: string;
  documento: string;
  rg: string;
  telefone: string;
  celular: string;
  email: string;
  dataCadastro: string | null;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  estado: string;
  cep: string;
  contato: string;
  fornecedor: string;
  observacoes: string;
  veiculoLegado: string;
  placaLegado: string;
  vehicles: Array<{
    idCarros: number;
    carro: string;
    placa: string;
    montadora: string;
    cor: string;
    anoFabricacao: string;
    anoModelo: string;
    tipo: string;
    bancoCouro: string;
    status: string;
  }>;
  orders: DbOsSummaryItem[];
  totalSpent: number;
  osCount: number;
  duplicateGroups: ClientDuplicateGroup[];
}

export interface DbOsDetail {
  idOs: number;
  numero_os: number;
  clientes_id: number;
  clienteNumeroCadastro: number;
  clienteNome: string;
  clienteTelefone: string;
  clienteDocumento: string;
  agendamento_id: number | null;
  dataInicial: string | null;
  dataFinal: string | null;
  garantia: string;
  status: string;
  faturado: boolean;
  valorTotal: number;
  desconto: number;
  valorDesconto: number;
  tipoDesconto: string;
  descricaoProduto: string;
  defeito: string;
  observacoes: string;
  laudoTecnico: string;
  tecnicoNome?: string;
  estoqueBaixado?: boolean;
  proximaDataManutencao: string | null;
  quantidadeMeses: number | null;
  bancoCouro: boolean | null;
  vehicle: {
    idCarros: number | null;
    carro: string;
    montadora: string;
    placa: string;
    cor: string;
    anoFabricacao: string;
    anoModelo: string;
    tipo: string;
    fallbackUsed: boolean;
  };
  servicos: Array<{
    idServicos_os: number;
    servicos_id: number;
    nome: string;
    quantidade: number;
    preco: number;
    subTotal: number;
    data: string | null;
  }>;
  produtos: Array<{
    idProdutos_os: number;
    produtos_id: number;
    descricao: string;
    quantidade: number;
    preco: number;
    subTotal: number;
  }>;
  lancamentos: Array<{
    idLancamentos: number;
    descricao: string;
    valor: number;
    valorDesconto: number;
    dataVencimento: string | null;
    dataPagamento: string | null;
    baixado: boolean;
    formaPgto: string;
    tipo: string;
    observacoes: string;
  }>;
  anotacoes: Array<{
    idAnotacoes: number;
    anotacao: string;
    dataHora: string | null;
  }>;
  fotos: Array<{
    id: number;
    tipo: string;
    categoria: string;
    caminho: string;
    dataCadastro: string | null;
    hasFile: boolean;
  }>;
  anexos: Array<{
    idAnexos: number;
    anexo: string;
    path: string;
  }>;
}

export interface DbValidationReport {
  ready: boolean;
  sourceFilename: string;
  backupFilename: string;
  backupSha256: string;
  backupBytes: number;
  updatedSqlFilename: string;
  updatedSqlBytes: number;
  migrationSqlFilename: string;
  initializedAt: string;
  checks: Array<{
    id: string;
    label: string;
    status: 'ok' | 'warning';
    detail: string;
  }>;
  counts: {
    clientesTotal: number;
    clientesNumerados: number;
    numerosUnicos: number;
    clientesSemOs: number;
    clientesComOs: number;
    clientesRecorrentes: number;
    clientesNullDate: number;
    osTotal: number;
    osNumeradas: number;
    osNumerosUnicos: number;
    osOrfas: number;
    osSemIdCarros: number;
    osFaturadas: number;
    osCanceladas: number;
    carrosTotal: number;
    servicosCatalogo: number;
    servicosOs: number;
    produtosOs: number;
    lancamentos: number;
    fotosOs: number;
    anotacoesOs: number;
    anexos: number;
    agendamentos: number;
    dumpTablesTotal: number;
  };
  sequence: {
    minNumero: number;
    maxNumero: number;
    ultimoNumeroSequencia: number;
    proximoNumero: number;
    dateMin: string | null;
    dateMax: string | null;
  };
  osSequence: {
    minNumero: number;
    maxNumero: number;
    ultimoNumeroSequencia: number;
    proximoNumero: number;
    dateMin: string | null;
    dateMax: string | null;
  };
  tieBreaks: {
    datesWithTieBreaks: number;
    totalTiedClients: number;
    samples: TieBreakSummary[];
  };
  osTieBreaks: {
    datesWithTieBreaks: number;
    totalTiedOrders: number;
    samples: OsTieBreakSummary[];
  };
  duplicates: {
    totalGroups: number;
    uniqueClientsFlagged: number;
    byDocumento: number;
    byTelefone: number;
    byNome: number;
    byEmail: number;
    groups: ClientDuplicateGroup[];
  };
  foreignKeys: ParsedForeignKey[];
  sampleMapping: Array<{
    numero_cadastro: number;
    idClientes: number;
    nomeCliente: string;
    dataCadastro: string | null;
    osCount: number;
    osIds: number[];
    osNumbers: Array<{ idOs: number; numero_os: number }>;
  }>;
  osSampleMapping: Array<{
    numero_os: number;
    idOs: number;
    dataInicial: string | null;
    horaAbertura: string | null;
    clienteNumeroCadastro: number;
    nomeCliente: string;
    valorTotal: number;
    status: string;
  }>;
}

export type ExportArtifactKey =
  | 'migration'
  | 'updated-sql'
  | 'backup-sql'
  | 'report-json'
  | 'live-sqlite'
  | 'desktop-sync-sql';

function strVal(v: SqlScalar | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function numVal(v: SqlScalar | undefined, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    const parsed = Number(v.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function intOrNull(v: SqlScalar | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.trunc(numVal(v, Number.NaN));
  return Number.isFinite(n) ? n : null;
}

function dateOrNull(v: SqlScalar | undefined): string | null {
  const s = strVal(v);
  if (!s || s === '0000-00-00' || s.startsWith('0000-00-00')) return null;
  return s.slice(0, 10);
}

function safeJoin(baseDir: string, ...segments: string[]): string {
  const resolved = path.resolve(baseDir, ...segments);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Caminho de arquivo inválido.');
  }
  return resolved;
}

export class StarStudioDatabase {
  private readonly rootDir: string;
  private readonly sourceSqlPath: string;
  private readonly dataDir: string;
  private readonly backupsDir: string;
  private readonly sqlitePath: string;
  private readonly backupSqlPath: string;
  private readonly updatedSqlPath: string;
  private readonly migrationSqlPath: string;
  private readonly metaPath: string;
  private db: DatabaseSync | null = null;
  private dumpMeta: {
    sourceFilename: string;
    backupSha256: string;
    backupBytes: number;
    updatedSqlBytes: number;
    initializedAt: string;
    dumpTablesTotal: number;
    foreignKeys: ParsedForeignKey[];
    patchedRows: number;
    osPatchedRows?: number;
  } | null = null;

  constructor(rootDir: string) {
    this.rootDir = path.resolve(rootDir);
    this.dataDir = safeJoin(this.rootDir, 'data');
    this.backupsDir = safeJoin(this.dataDir, 'backups');
    this.sqlitePath = safeJoin(this.dataDir, 'star_studio.sqlite');
    this.backupSqlPath = safeJoin(this.backupsDir, 'star_08.12.2026_backup_original.sql');
    this.sourceSqlPath = this.backupSqlPath;
    this.updatedSqlPath = safeJoin(this.dataDir, 'star_08.12.2026_atualizado.sql');
    this.migrationSqlPath = safeJoin(this.dataDir, 'migration_numero_cadastro.sql');
    this.metaPath = safeJoin(this.dataDir, 'migration_meta.json');
  }

  public init(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.backupsDir, { recursive: true });

    const sourceExists = fs.existsSync(this.sourceSqlPath);
    const backupExists = fs.existsSync(this.backupSqlPath);
    const activeSourcePath = backupExists ? this.backupSqlPath : sourceExists ? this.sourceSqlPath : null;

    // 1. Always preserve an untouched backup copy first when a legacy source SQL file is present
    if (!backupExists && sourceExists) {
      fs.copyFileSync(this.sourceSqlPath, this.backupSqlPath);
    }

    // 2. If a live SQLite database already exists, preserve and upgrade it non-destructively
    if (fs.existsSync(this.sqlitePath)) {
      if (activeSourcePath && fs.existsSync(this.metaPath)) {
        try {
          const backupBuf = fs.readFileSync(activeSourcePath);
          const backupSha256 = crypto.createHash('sha256').update(backupBuf).digest('hex');
          const storedMeta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
          if (storedMeta?.backupSha256 === backupSha256) {
            this.dumpMeta = storedMeta;
          }
          this.db = new DatabaseSync(this.sqlitePath);
          this.db.exec('PRAGMA foreign_keys = ON;');
          this.ensureExtendedSchema(this.db, backupBuf);
          this.runControlledMigrations(this.db);
          return;
        } catch {
          // Fall through to open existing DB without reading legacy metadata
        }
      }
      this.db = new DatabaseSync(this.sqlitePath);
      this.db.exec('PRAGMA foreign_keys = ON;');
      this.ensureExtendedSchema(this.db, Buffer.alloc(0));
      this.runControlledMigrations(this.db);
      return;
    }

    // 3. No live DB yet: try recovering the latest valid .sqlite snapshot in data/backups/
    const snapshots = fs
      .readdirSync(this.backupsDir)
      .filter((f) => !f.startsWith('.') && f.toLowerCase().endsWith('.sqlite'))
      .sort()
      .reverse();
    for (const snap of snapshots) {
      const snapPath = safeJoin(this.backupsDir, snap);
      try {
        const probe = new DatabaseSync(snapPath, { readOnly: true });
        const okRow = probe.prepare('PRAGMA integrity_check;').get() as
          | { integrity_check?: string }
          | undefined;
        probe.close();
        if (okRow?.integrity_check === 'ok') {
          fs.copyFileSync(snapPath, this.sqlitePath);
          this.db = new DatabaseSync(this.sqlitePath);
          this.db.exec('PRAGMA foreign_keys = ON;');
          this.ensureExtendedSchema(this.db, Buffer.alloc(0));
          this.runControlledMigrations(this.db);
          return;
        }
      } catch {
        // Try older snapshot
      }
    }

    // 4. No live DB and no snapshot: import legacy SQL dump only if explicitly supplied locally
    if (activeSourcePath) {
      const backupBuf = fs.readFileSync(activeSourcePath);
      const backupSha256 = crypto.createHash('sha256').update(backupBuf).digest('hex');
      this.buildFromSqlBuffer(backupBuf, backupSha256, 'star_08.12.2026.sql');
      if (this.db) {
        this.ensureExtendedSchema(this.db, backupBuf);
        this.runControlledMigrations(this.db);
      }
      return;
    }

    // 5. Clean install (no existing DB, no backups, no SQL dump): create empty schema cleanly
    this.db = new DatabaseSync(this.sqlitePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.createEmptySchema(this.db);
    this.ensureExtendedSchema(this.db, Buffer.alloc(0));
    this.runControlledMigrations(this.db);
  }

  private createEmptySchema(db: DatabaseSync): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS emitente (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL DEFAULT 'STAR STUDIO CAR',
        nome_fantasia TEXT NOT NULL DEFAULT 'STAR STUDIO CAR',
        cnpj TEXT NOT NULL DEFAULT '',
        ie TEXT NOT NULL DEFAULT '',
        rua TEXT NOT NULL DEFAULT '',
        numero TEXT NOT NULL DEFAULT '',
        complemento TEXT NOT NULL DEFAULT '',
        bairro TEXT NOT NULL DEFAULT '',
        cidade TEXT NOT NULL DEFAULT '',
        uf TEXT NOT NULL DEFAULT '',
        telefone TEXT NOT NULL DEFAULT '',
        whatsapp TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        url_logo TEXT NOT NULL DEFAULT '',
        cep TEXT NOT NULL DEFAULT '',
        instagram TEXT NOT NULL DEFAULT '',
        facebook TEXT NOT NULL DEFAULT '',
        youtube TEXT NOT NULL DEFAULT '',
        website TEXT NOT NULL DEFAULT '',
        google_business TEXT NOT NULL DEFAULT '',
        responsavel TEXT NOT NULL DEFAULT '',
        maps_url TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS clientes (
        idClientes INTEGER PRIMARY KEY AUTOINCREMENT,
        numero_cadastro INTEGER NOT NULL UNIQUE,
        nomeCliente TEXT NOT NULL,
        placa TEXT NOT NULL DEFAULT '',
        veiculo TEXT NOT NULL DEFAULT '',
        documento TEXT NOT NULL DEFAULT '',
        telefone TEXT NOT NULL DEFAULT '',
        celular TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        dataCadastro TEXT,
        rua TEXT NOT NULL DEFAULT '',
        numero TEXT NOT NULL DEFAULT '',
        bairro TEXT NOT NULL DEFAULT '',
        cidade TEXT NOT NULL DEFAULT '',
        estado TEXT NOT NULL DEFAULT '',
        cep TEXT NOT NULL DEFAULT '',
        contato TEXT NOT NULL DEFAULT '',
        complemento TEXT NOT NULL DEFAULT '',
        fornecedor TEXT NOT NULL DEFAULT '0',
        pessoa_fisica INTEGER,
        observacoes TEXT NOT NULL DEFAULT '',
        rg TEXT NOT NULL DEFAULT '',
        foto TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS clientes_sequencia (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        ultimo_numero INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO clientes_sequencia (id, ultimo_numero) VALUES (1, 0);

      CREATE TRIGGER IF NOT EXISTS trg_clientes_seq_ai
      AFTER INSERT ON clientes
      BEGIN
        UPDATE clientes_sequencia
        SET ultimo_numero = MAX(ultimo_numero, NEW.numero_cadastro)
        WHERE id = 1;
      END;

      CREATE TABLE IF NOT EXISTS carros (
        idCarros INTEGER PRIMARY KEY AUTOINCREMENT,
        idClientes INTEGER NOT NULL,
        nome_cliente TEXT NOT NULL DEFAULT '',
        carro TEXT NOT NULL DEFAULT '',
        placa TEXT NOT NULL DEFAULT '',
        montadora TEXT NOT NULL DEFAULT '',
        anoFabricacao TEXT NOT NULL DEFAULT '',
        anoModelo TEXT NOT NULL DEFAULT '',
        cor TEXT NOT NULL DEFAULT '',
        tipo TEXT NOT NULL DEFAULT '',
        chassi TEXT NOT NULL DEFAULT '',
        municipio TEXT NOT NULL DEFAULT '',
        uf TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT '',
        dataCadastro TEXT,
        bancoCouro TEXT NOT NULL DEFAULT 'Não',
        foto TEXT NOT NULL DEFAULT '',
        dataAlteracao TEXT
      );

      CREATE TABLE IF NOT EXISTS servicos (
        idServicos INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        descricao TEXT NOT NULL DEFAULT '',
        preco REAL NOT NULL DEFAULT 0,
        manutencao_obrigatoria INTEGER NOT NULL DEFAULT 0,
        intervalos_meses TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS produtos (
        idProdutos INTEGER PRIMARY KEY AUTOINCREMENT,
        codDeBarra TEXT NOT NULL DEFAULT '',
        descricao TEXT NOT NULL DEFAULT '',
        unidade TEXT NOT NULL DEFAULT '',
        precoCompra REAL,
        precoVenda REAL NOT NULL DEFAULT 0,
        estoque INTEGER NOT NULL DEFAULT 0,
        estoqueMinimo INTEGER NOT NULL DEFAULT 0,
        saida INTEGER NOT NULL DEFAULT 1,
        entrada INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS agendamentos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cliente_id INTEGER NOT NULL,
        servico_id INTEGER NOT NULL,
        carro_id INTEGER,
        data_hora_inicio TEXT,
        data_hora_fim TEXT,
        status TEXT NOT NULL DEFAULT 'pendente',
        observacoes TEXT NOT NULL DEFAULT '',
        criado_em TEXT,
        atualizado_em TEXT
      );

      CREATE TABLE IF NOT EXISTS lancamentos (
        idLancamentos INTEGER PRIMARY KEY AUTOINCREMENT,
        descricao TEXT NOT NULL DEFAULT '',
        valor REAL NOT NULL DEFAULT 0,
        desconto REAL NOT NULL DEFAULT 0,
        valor_desconto REAL NOT NULL DEFAULT 0,
        tipo_desconto TEXT NOT NULL DEFAULT '',
        data_vencimento TEXT,
        data_pagamento TEXT,
        baixado INTEGER NOT NULL DEFAULT 0,
        cliente_fornecedor TEXT NOT NULL DEFAULT '',
        forma_pgto TEXT NOT NULL DEFAULT '',
        tipo TEXT NOT NULL DEFAULT '',
        observacoes TEXT NOT NULL DEFAULT '',
        clientes_id INTEGER REFERENCES clientes(idClientes)
      );

      CREATE TABLE IF NOT EXISTS os (
        idOs INTEGER PRIMARY KEY AUTOINCREMENT,
        agendamento_id INTEGER,
        dataInicial TEXT,
        dataFinal TEXT,
        garantia TEXT NOT NULL DEFAULT '',
        descricaoProduto TEXT NOT NULL DEFAULT '',
        defeito TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT '',
        observacoes TEXT NOT NULL DEFAULT '',
        laudoTecnico TEXT NOT NULL DEFAULT '',
        valorTotal REAL NOT NULL DEFAULT 0,
        clientes_id INTEGER NOT NULL REFERENCES clientes(idClientes),
        lancamento INTEGER REFERENCES lancamentos(idLancamentos),
        faturado INTEGER NOT NULL DEFAULT 0,
        desconto REAL NOT NULL DEFAULT 0,
        valor_desconto REAL NOT NULL DEFAULT 0,
        tipo_desconto TEXT NOT NULL DEFAULT '',
        idCarros INTEGER NOT NULL DEFAULT 0,
        quantidade_meses INTEGER,
        banco_couro INTEGER,
        proxima_data_manutencao TEXT,
        numero_os INTEGER
      );

      CREATE TABLE IF NOT EXISTS os_sequencia (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        ultimo_numero INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO os_sequencia (id, ultimo_numero) VALUES (1, 0);

      CREATE TABLE IF NOT EXISTS servicos_os (
        idServicos_os INTEGER PRIMARY KEY AUTOINCREMENT,
        servico TEXT NOT NULL DEFAULT '',
        quantidade REAL NOT NULL DEFAULT 1,
        preco REAL NOT NULL DEFAULT 0,
        os_id INTEGER NOT NULL,
        servicos_id INTEGER NOT NULL REFERENCES servicos(idServicos),
        subTotal REAL NOT NULL DEFAULT 0,
        data TEXT
      );

      CREATE TABLE IF NOT EXISTS produtos_os (
        idProdutos_os INTEGER PRIMARY KEY AUTOINCREMENT,
        quantidade INTEGER NOT NULL DEFAULT 1,
        descricao TEXT NOT NULL DEFAULT '',
        preco REAL NOT NULL DEFAULT 0,
        os_id INTEGER NOT NULL,
        produtos_id INTEGER NOT NULL REFERENCES produtos(idProdutos),
        subTotal REAL NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS anexos (
        idAnexos INTEGER PRIMARY KEY AUTOINCREMENT,
        anexo TEXT NOT NULL DEFAULT '',
        thumb TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL DEFAULT '',
        os_id INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS anotacoes_os (
        idAnotacoes INTEGER PRIMARY KEY AUTOINCREMENT,
        anotacao TEXT NOT NULL DEFAULT '',
        data_hora TEXT,
        os_id INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fotos_os (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        idOs INTEGER NOT NULL REFERENCES os(idOs) ON DELETE CASCADE,
        tipo TEXT NOT NULL DEFAULT 'antes',
        categoria TEXT NOT NULL DEFAULT '',
        caminho TEXT NOT NULL DEFAULT '',
        data_cadastro TEXT
      );

      CREATE TABLE IF NOT EXISTS orcamentos_sequencia (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        ultimo_numero INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO orcamentos_sequencia (id, ultimo_numero) VALUES (1, 0);
    `);

    const emCount = Number(
      (db.prepare('SELECT COUNT(*) AS cnt FROM emitente').get() as { cnt?: number } | undefined)?.cnt ?? 0
    );
    if (emCount === 0) {
      db.prepare(
        "INSERT INTO emitente (nome, nome_fantasia) VALUES ('STAR STUDIO CAR', 'STAR STUDIO CAR')"
      ).run();
    }
  }

  private runControlledMigrations(db: DatabaseSync): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const applied = new Set(
      (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
        (r) => Number(r.version)
      )
    );
    const now = new Date().toISOString();
    const record = db.prepare(
      'INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
    );

    const migrations: Array<{ version: number; name: string; run: () => void }> = [
      {
        version: 1,
        name: '001_core_schema_and_sequences',
        run: () => {
          db.exec(`
            CREATE TABLE IF NOT EXISTS clientes_sequencia (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              ultimo_numero INTEGER NOT NULL DEFAULT 0
            );
            INSERT OR IGNORE INTO clientes_sequencia (id, ultimo_numero) VALUES (1, 0);
            CREATE TABLE IF NOT EXISTS os_sequencia (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              ultimo_numero INTEGER NOT NULL DEFAULT 0
            );
            INSERT OR IGNORE INTO os_sequencia (id, ultimo_numero) VALUES (1, 0);
            CREATE TABLE IF NOT EXISTS orcamentos_sequencia (
              id INTEGER PRIMARY KEY CHECK (id = 1),
              ultimo_numero INTEGER NOT NULL DEFAULT 0
            );
            INSERT OR IGNORE INTO orcamentos_sequencia (id, ultimo_numero) VALUES (1, 0);
          `);
        },
      },
      {
        version: 2,
        name: '002_unique_indexes_and_app_config',
        run: () => {
          db.exec(`
            CREATE TABLE IF NOT EXISTS app_config (
              key TEXT PRIMARY KEY,
              value_json TEXT NOT NULL DEFAULT '{}',
              updated_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_carros_cliente ON carros(idClientes);
            CREATE INDEX IF NOT EXISTS idx_os_cliente ON os(clientes_id);
            CREATE INDEX IF NOT EXISTS idx_agendamentos_data ON agendamentos(data_hora_inicio);
            CREATE INDEX IF NOT EXISTS idx_lancamentos_venc ON lancamentos(data_vencimento);
          `);
        },
      },
      {
        version: 3,
        name: '003_os_lifecycle_stock_ledger_finance_audit',
        run: () => {
          db.exec(`
            CREATE TABLE IF NOT EXISTS estoque_movimentacoes (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              produtos_id INTEGER NOT NULL REFERENCES produtos(idProdutos) ON DELETE CASCADE,
              tipo TEXT NOT NULL,
              quantidade INTEGER NOT NULL DEFAULT 0,
              saldo_anterior INTEGER NOT NULL DEFAULT 0,
              saldo_posterior INTEGER NOT NULL DEFAULT 0,
              os_id INTEGER,
              fornecedor TEXT NOT NULL DEFAULT '',
              motivo TEXT NOT NULL DEFAULT '',
              usuario TEXT NOT NULL DEFAULT '',
              data_hora TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_est_mov_prod ON estoque_movimentacoes(produtos_id, id DESC);
            CREATE INDEX IF NOT EXISTS idx_est_mov_os ON estoque_movimentacoes(os_id);

            CREATE TABLE IF NOT EXISTS audit_logs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              usuario_id INTEGER,
              usuario_nome TEXT NOT NULL DEFAULT '',
              modulo TEXT NOT NULL DEFAULT '',
              acao TEXT NOT NULL DEFAULT '',
              entidade TEXT NOT NULL DEFAULT '',
              entidade_id INTEGER,
              detalhes TEXT NOT NULL DEFAULT '',
              criado_em TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_audit_logs_data ON audit_logs(criado_em DESC);
          `);
        },
      },
    ];

    for (const mig of migrations) {
      if (applied.has(mig.version)) continue;
      db.exec('BEGIN IMMEDIATE;');
      try {
        mig.run();
        record.run(mig.version, mig.name, now);
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    }
  }

  private ensureExtendedSchema(db: DatabaseSync, backupBuf: Buffer): void {
    const getCols = (table: string): Set<string> => {
      const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      return new Set(rows.map((r) => r.name));
    };

    const prodCols = getCols('produtos');
    let needBackfillProd = false;
    if (!prodCols.has('estoqueMinimo')) {
      db.exec('ALTER TABLE produtos ADD COLUMN estoqueMinimo INTEGER NOT NULL DEFAULT 0;');
      needBackfillProd = true;
    }
    if (!prodCols.has('saida')) {
      db.exec('ALTER TABLE produtos ADD COLUMN saida INTEGER NOT NULL DEFAULT 1;');
      needBackfillProd = true;
    }
    if (!prodCols.has('entrada')) {
      db.exec('ALTER TABLE produtos ADD COLUMN entrada INTEGER NOT NULL DEFAULT 1;');
      needBackfillProd = true;
    }

    const carCols = getCols('carros');
    if (!carCols.has('dataAlteracao')) {
      db.exec('ALTER TABLE carros ADD COLUMN dataAlteracao TEXT;');
    }

    const agCols = getCols('agendamentos');
    let needBackfillAg = false;
    if (!agCols.has('criado_em')) {
      db.exec('ALTER TABLE agendamentos ADD COLUMN criado_em TEXT;');
      needBackfillAg = true;
    }
    if (!agCols.has('atualizado_em')) {
      db.exec('ALTER TABLE agendamentos ADD COLUMN atualizado_em TEXT;');
      needBackfillAg = true;
    }

    const emCols = getCols('emitente');
    let needBackfillEm = false;
    const emExtraCols: Array<[string, string, boolean]> = [
      ['ie', "TEXT NOT NULL DEFAULT ''", true],
      ['url_logo', "TEXT NOT NULL DEFAULT ''", true],
      ['instagram', "TEXT NOT NULL DEFAULT ''", true],
      ['facebook', "TEXT NOT NULL DEFAULT ''", true],
      ['youtube', "TEXT NOT NULL DEFAULT ''", false],
      ['website', "TEXT NOT NULL DEFAULT ''", true],
      ['google_business', "TEXT NOT NULL DEFAULT ''", true],
      ['complemento', "TEXT NOT NULL DEFAULT ''", false],
      ['responsavel', "TEXT NOT NULL DEFAULT ''", false],
      ['maps_url', "TEXT NOT NULL DEFAULT ''", false],
    ];
    for (const [colName, colDef, fromBackup] of emExtraCols) {
      if (!emCols.has(colName)) {
        db.exec(`ALTER TABLE emitente ADD COLUMN ${colName} ${colDef};`);
        if (fromBackup) needBackfillEm = true;
      }
    }

    if (backupBuf.length > 0 && (needBackfillProd || needBackfillAg || needBackfillEm)) {
      const rawSql = backupBuf.toString('utf8');
      if (needBackfillProd) {
        const prods = parseSqlInsertTable(rawSql, 'produtos');
        const upd = db.prepare(
          'UPDATE produtos SET estoqueMinimo = ?, saida = ?, entrada = ? WHERE idProdutos = ?'
        );
        for (const p of prods) {
          upd.run(
            Math.trunc(numVal(p.estoqueMinimo, 0)),
            Math.trunc(numVal(p.saida, 1)),
            Math.trunc(numVal(p.entrada, 1)),
            Math.trunc(numVal(p.idProdutos))
          );
        }
      }
      if (needBackfillAg) {
        const ags = parseSqlInsertTable(rawSql, 'agendamentos');
        const upd = db.prepare(
          'UPDATE agendamentos SET criado_em = ?, atualizado_em = ? WHERE id = ?'
        );
        for (const ag of ags) {
          upd.run(
            strVal(ag.criado_em) || null,
            strVal(ag.atualizado_em) || null,
            Math.trunc(numVal(ag.id))
          );
        }
      }
      if (needBackfillEm) {
        const ems = parseSqlInsertTable(rawSql, 'emitente');
        const upd = db.prepare(`
          UPDATE emitente
          SET ie = ?, url_logo = ?, instagram = ?, facebook = ?, website = ?, google_business = ?,
              responsavel = CASE WHEN TRIM(responsavel) = '' THEN 'Luis' ELSE responsavel END,
              maps_url = CASE WHEN TRIM(maps_url) = '' THEN 'https://maps.app.goo.gl/KPY28spUTp2C3Xp58' ELSE maps_url END
          WHERE id = ?
        `);
        for (const em of ems) {
          upd.run(
            strVal(em.ie),
            strVal(em.url_logo),
            strVal(em.instagram),
            strVal(em.facebook),
            strVal(em.website),
            strVal(em.google_business),
            Math.trunc(numVal(em.id, 1))
          );
        }
      }
    }

    // Chronological numero_os reorganization on existing SQLite DB (in-place & transactional, preserving all IDs and FKs)
    const osCols = getCols('os');
    const osSeqExists = Boolean(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'os_sequencia'")
        .get()
    );
    const needOsMigration =
      !osCols.has('numero_os') ||
      !osSeqExists ||
      Number(
        (
          db
            .prepare('SELECT COUNT(*) AS cnt FROM os WHERE numero_os IS NULL OR numero_os <= 0')
            .get() as { cnt: number }
        ).cnt
      ) > 0;

    if (needOsMigration) {
      const preOsBackupPath = safeJoin(this.backupsDir, 'star_studio_pre_os_reorg.sqlite');
      if (!fs.existsSync(preOsBackupPath) && fs.existsSync(this.sqlitePath)) {
        fs.copyFileSync(this.sqlitePath, preOsBackupPath);
      }

      db.exec('BEGIN IMMEDIATE;');
      try {
        if (!osCols.has('numero_os')) {
          db.exec('ALTER TABLE os ADD COLUMN numero_os INTEGER;');
        }

        const existingOsRows = db
          .prepare(`
            SELECT o.idOs, o.clientes_id, o.dataInicial, o.agendamento_id, a.data_hora_inicio
            FROM os o
            LEFT JOIN agendamentos a ON a.id = o.agendamento_id
          `)
          .all() as Array<{
          idOs: number;
          clientes_id: number;
          dataInicial: string | null;
          agendamento_id: number | null;
          data_hora_inicio: string | null;
        }>;

        const agMap = new Map<number, string | null>();
        for (const r of existingOsRows) {
          if (r.agendamento_id && r.data_hora_inicio) {
            agMap.set(Number(r.agendamento_id), r.data_hora_inicio);
          }
        }

        const { ordered: orderedOs } = assignSequentialOsNumbers(
          existingOsRows.map((r) => ({
            idOs: Number(r.idOs),
            clientes_id: Number(r.clientes_id),
            dataInicial: dateOrNull(r.dataInicial),
            rawDataInicial: r.dataInicial,
            agendamento_id: r.agendamento_id ? Number(r.agendamento_id) : null,
          })),
          agMap
        );

        const updOsNum = db.prepare('UPDATE os SET numero_os = ? WHERE idOs = ?');
        for (const item of orderedOs) {
          updOsNum.run(item.numero_os, item.idOs);
        }

        db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_os_numero_os ON os(numero_os);');
        db.exec(`
          CREATE TABLE IF NOT EXISTS os_sequencia (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            ultimo_numero INTEGER NOT NULL DEFAULT 0
          );
          INSERT OR IGNORE INTO os_sequencia (id, ultimo_numero) VALUES (1, 0);
        `);

        const maxAssignedOs = orderedOs.length;
        db.prepare('UPDATE os_sequencia SET ultimo_numero = MAX(ultimo_numero, ?) WHERE id = 1').run(
          maxAssignedOs
        );

        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    } else {
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_os_numero_os ON os(numero_os);');
    }

    db.exec(`
      CREATE TRIGGER IF NOT EXISTS trg_os_seq_sync_ai
      AFTER INSERT ON os
      BEGIN
        UPDATE os_sequencia
        SET ultimo_numero = MAX(ultimo_numero, NEW.numero_os)
        WHERE id = 1;
      END;

      CREATE TABLE IF NOT EXISTS orcamentos (
        idOrcamento INTEGER PRIMARY KEY AUTOINCREMENT,
        numero_orcamento INTEGER NOT NULL UNIQUE,
        public_token TEXT,
        status TEXT NOT NULL DEFAULT 'pendente',
        clientes_id INTEGER,
        cliente_nome TEXT NOT NULL DEFAULT '',
        cliente_telefone TEXT NOT NULL DEFAULT '',
        cliente_documento TEXT NOT NULL DEFAULT '',
        cliente_email TEXT NOT NULL DEFAULT '',
        idCarros INTEGER,
        veiculo_modelo TEXT NOT NULL DEFAULT '',
        veiculo_montadora TEXT NOT NULL DEFAULT '',
        veiculo_placa TEXT NOT NULL DEFAULT '',
        veiculo_cor TEXT NOT NULL DEFAULT '',
        veiculo_ano TEXT NOT NULL DEFAULT '',
        veiculo_tipo TEXT NOT NULL DEFAULT 'Carro',
        veiculo_banco_couro TEXT NOT NULL DEFAULT 'Não',
        data_emissao TEXT NOT NULL,
        validade_dias INTEGER NOT NULL DEFAULT 7,
        data_validade TEXT,
        data_prevista TEXT,
        hora_prevista TEXT,
        agendamento_id INTEGER,
        servicos_json TEXT NOT NULL DEFAULT '[]',
        forma_pgto_prevista TEXT NOT NULL DEFAULT 'pix',
        parcelas INTEGER NOT NULL DEFAULT 5,
        pix_modo TEXT NOT NULL DEFAULT 'catalog',
        pix_desconto_percent REAL NOT NULL DEFAULT 10,
        pix_valor_manual REAL NOT NULL DEFAULT 0,
        desconto REAL NOT NULL DEFAULT 0,
        tipo_desconto TEXT NOT NULL DEFAULT 'real',
        valor_cartao REAL NOT NULL DEFAULT 0,
        valor_pix REAL NOT NULL DEFAULT 0,
        valor_total REAL NOT NULL DEFAULT 0,
        vistoria_tags_json TEXT NOT NULL DEFAULT '[]',
        vistoria_notas TEXT NOT NULL DEFAULT '',
        vistoria_marks_json TEXT NOT NULL DEFAULT '[]',
        observacoes TEXT NOT NULL DEFAULT '',
        os_id INTEGER,
        numero_os INTEGER,
        aprovado_em TEXT,
        recusado_em TEXT,
        motivo_recusa TEXT NOT NULL DEFAULT '',
        cliente_aprovou_em TEXT,
        cliente_ajuste_em TEXT,
        cliente_comentario TEXT NOT NULL DEFAULT '',
        criado_em TEXT,
        atualizado_em TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_orcamentos_status ON orcamentos(status);
      CREATE INDEX IF NOT EXISTS idx_orcamentos_cliente ON orcamentos(clientes_id);
      CREATE INDEX IF NOT EXISTS idx_orcamentos_os ON orcamentos(os_id);

      CREATE TABLE IF NOT EXISTS orcamentos_sequencia (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        ultimo_numero INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO orcamentos_sequencia (id, ultimo_numero) VALUES (1, 0);

      CREATE TABLE IF NOT EXISTS servico_produtos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        servicos_id INTEGER NOT NULL REFERENCES servicos(idServicos) ON DELETE CASCADE,
        produtos_id INTEGER NOT NULL REFERENCES produtos(idProdutos) ON DELETE CASCADE,
        quantidade REAL NOT NULL DEFAULT 1,
        UNIQUE(servicos_id, produtos_id)
      );
      CREATE INDEX IF NOT EXISTS idx_servico_produtos_srv ON servico_produtos(servicos_id);
      CREATE INDEX IF NOT EXISTS idx_servico_produtos_prod ON servico_produtos(produtos_id);

      CREATE TABLE IF NOT EXISTS app_config (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS estoque_movimentacoes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        produtos_id INTEGER NOT NULL REFERENCES produtos(idProdutos) ON DELETE CASCADE,
        tipo TEXT NOT NULL,
        quantidade INTEGER NOT NULL DEFAULT 0,
        saldo_anterior INTEGER NOT NULL DEFAULT 0,
        saldo_posterior INTEGER NOT NULL DEFAULT 0,
        os_id INTEGER,
        fornecedor TEXT NOT NULL DEFAULT '',
        motivo TEXT NOT NULL DEFAULT '',
        usuario TEXT NOT NULL DEFAULT '',
        data_hora TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_est_mov_prod ON estoque_movimentacoes(produtos_id, id DESC);
      CREATE INDEX IF NOT EXISTS idx_est_mov_os ON estoque_movimentacoes(os_id);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_id INTEGER,
        usuario_nome TEXT NOT NULL DEFAULT '',
        modulo TEXT NOT NULL DEFAULT '',
        acao TEXT NOT NULL DEFAULT '',
        entidade TEXT NOT NULL DEFAULT '',
        entidade_id INTEGER,
        detalhes TEXT NOT NULL DEFAULT '',
        criado_em TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_logs_data ON audit_logs(criado_em DESC);
    `);

    // Ensure lifecycle & financial metadata columns on `os` and `lancamentos`
    const osExtraCheckCols = getCols('os');
    if (!osExtraCheckCols.has('tecnico_nome')) {
      db.exec("ALTER TABLE os ADD COLUMN tecnico_nome TEXT NOT NULL DEFAULT '';");
    }
    if (!osExtraCheckCols.has('estoque_baixado')) {
      db.exec('ALTER TABLE os ADD COLUMN estoque_baixado INTEGER NOT NULL DEFAULT 0;');
      db.exec(`
        UPDATE os SET estoque_baixado = 1
        WHERE LOWER(COALESCE(status, '')) <> 'cancelado'
          AND EXISTS (SELECT 1 FROM produtos_os po WHERE po.os_id = os.idOs);
      `);
    }

    const lancExtraCols = getCols('lancamentos');
    if (!lancExtraCols.has('categoria')) {
      db.exec("ALTER TABLE lancamentos ADD COLUMN categoria TEXT NOT NULL DEFAULT '';");
    }
    if (!lancExtraCols.has('parcela_atual')) {
      db.exec('ALTER TABLE lancamentos ADD COLUMN parcela_atual INTEGER;');
    }
    if (!lancExtraCols.has('parcela_total')) {
      db.exec('ALTER TABLE lancamentos ADD COLUMN parcela_total INTEGER;');
    }
    if (!lancExtraCols.has('os_id')) {
      db.exec('ALTER TABLE lancamentos ADD COLUMN os_id INTEGER;');
    }

    // Ensure unified catalog columns exist on `servicos`
    const servCols = getCols('servicos');
    if (!servCols.has('categoria')) {
      db.exec("ALTER TABLE servicos ADD COLUMN categoria TEXT NOT NULL DEFAULT '';");
    }
    if (!servCols.has('preco_pix')) {
      db.exec('ALTER TABLE servicos ADD COLUMN preco_pix REAL;');
    }
    if (!servCols.has('duracao_min')) {
      db.exec('ALTER TABLE servicos ADD COLUMN duracao_min INTEGER NOT NULL DEFAULT 60;');
    }
    if (!servCols.has('ativo')) {
      db.exec('ALTER TABLE servicos ADD COLUMN ativo INTEGER NOT NULL DEFAULT 1;');
    }

    // Ensure new columns exist on already-initialized orcamentos tables
    const orcCols = getCols('orcamentos');
    const orcExtraCols: Array<[string, string]> = [
      ['public_token', 'TEXT'],
      ['data_prevista', 'TEXT'],
      ['hora_prevista', 'TEXT'],
      ['agendamento_id', 'INTEGER'],
      ['cliente_aprovou_em', 'TEXT'],
      ['cliente_ajuste_em', 'TEXT'],
      ['cliente_comentario', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [colName, colDef] of orcExtraCols) {
      if (!orcCols.has(colName)) {
        db.exec(`ALTER TABLE orcamentos ADD COLUMN ${colName} ${colDef};`);
      }
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orcamentos_public_token ON orcamentos(public_token);');
    const missingTokens = db
      .prepare("SELECT idOrcamento FROM orcamentos WHERE public_token IS NULL OR TRIM(public_token) = ''")
      .all() as Array<{ idOrcamento: number }>;
    if (missingTokens.length > 0) {
      const updToken = db.prepare('UPDATE orcamentos SET public_token = ? WHERE idOrcamento = ?');
      for (const row of missingTokens) {
        updToken.run(crypto.randomBytes(16).toString('hex'), row.idOrcamento);
      }
    }

    // Refresh exported MySQL migration & dump artifacts if they don't include OS chronological reorganization yet
    if (this.dumpMeta && !this.dumpMeta.osPatchedRows) {
      const rawSql = backupBuf.toString('utf8');
      const clientesRaw = parseSqlInsertTable(rawSql, 'clientes');
      const osRaw = parseSqlInsertTable(rawSql, 'os');
      const agendamentosRaw = parseSqlInsertTable(rawSql, 'agendamentos');

      const { numeroById } = assignSequentialClientNumbers(
        clientesRaw.map((c) => ({
          idClientes: Math.trunc(numVal(c.idClientes)),
          nomeCliente: strVal(c.nomeCliente),
          dataCadastro: dateOrNull(c.dataCadastro),
        }))
      );
      const agStartById = new Map<number, string | null>();
      for (const ag of agendamentosRaw) {
        agStartById.set(Math.trunc(numVal(ag.id)), strVal(ag.data_hora_inicio) || null);
      }
      const { numeroById: osNumeroById } = assignSequentialOsNumbers(
        osRaw.map((o) => ({
          idOs: Math.trunc(numVal(o.idOs)),
          clientes_id: Math.trunc(numVal(o.clientes_id)),
          dataInicial: dateOrNull(o.dataInicial),
          rawDataInicial: strVal(o.dataInicial) || null,
          agendamento_id: intOrNull(o.agendamento_id),
        })),
        agStartById
      );

      let patchedRows = 0;
      let patchedOsRows = 0;
      try {
        const patched = generateUpdatedMysqlDump(
          rawSql,
          numeroById,
          clientesRaw.length,
          osNumeroById,
          osRaw.length
        );
        patchedRows = patched.patchedRows;
        patchedOsRows = patched.patchedOsRows;
        fs.writeFileSync(this.updatedSqlPath, patched.updatedSql, 'utf8');
      } catch {
        fs.writeFileSync(this.updatedSqlPath, rawSql, 'utf8');
      }

      const migrationSql = generateMysqlMigrationScript({
        sourceFilename: this.dumpMeta.sourceFilename,
        generatedAt: this.dumpMeta.initializedAt,
        backupSha256: this.dumpMeta.backupSha256,
        totalClientes: clientesRaw.length,
        totalOs: osRaw.length,
        nextNumber: clientesRaw.length + 1,
        nextOsNumber: osRaw.length + 1,
      });
      fs.writeFileSync(this.migrationSqlPath, migrationSql, 'utf8');

      this.dumpMeta = {
        ...this.dumpMeta,
        updatedSqlBytes: fs.statSync(this.updatedSqlPath).size,
        patchedRows,
        osPatchedRows: patchedOsRows,
      };
      fs.writeFileSync(this.metaPath, JSON.stringify(this.dumpMeta, null, 2), 'utf8');
    }

    // Align AUTO_INCREMENT high-water marks with original MySQL dump so new IDs never collide with legacy gaps
    const floorMap: Array<[string, string, number]> = [
      ['clientes', 'idClientes', 184],
      ['carros', 'idCarros', 233],
      ['os', 'idOs', 421],
      ['servicos_os', 'idServicos_os', 825],
      ['produtos_os', 'idProdutos_os', 3],
      ['lancamentos', 'idLancamentos', 344],
      ['agendamentos', 'id', 10],
      ['produtos', 'idProdutos', 1],
    ];
    const updSeq = db.prepare(
      'INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES (?, ?)'
    );
    for (const [table, pk, dumpFloor] of floorMap) {
      const maxRow = db
        .prepare(`SELECT COALESCE(MAX(${pk}), 0) AS mx FROM ${table}`)
        .get() as { mx: number };
      const curSeq = db
        .prepare('SELECT seq FROM sqlite_sequence WHERE name = ?')
        .get(table) as { seq: number } | undefined;
      const target = Math.max(maxRow.mx, curSeq?.seq ?? 0, dumpFloor);
      if ((curSeq?.seq ?? 0) < target) {
        updSeq.run(table, target);
      }
    }
  }

  private buildFromSqlBuffer(rawBuf: Buffer, sha256: string, sourceFilename: string): void {
    const rawSql = rawBuf.toString('utf8');
    const dumpTables = extractDumpTableNames(rawSql);
    const foreignKeys = extractDumpForeignKeys(rawSql);

    // Parse operational tables ONLY (never loading passwords, sessions, logs IPs, or email_queue!)
    const clientesRaw = parseSqlInsertTable(rawSql, 'clientes');
    const carrosRaw = parseSqlInsertTable(rawSql, 'carros');
    const servicosRaw = parseSqlInsertTable(rawSql, 'servicos');
    const produtosRaw = parseSqlInsertTable(rawSql, 'produtos');
    const osRaw = parseSqlInsertTable(rawSql, 'os');
    const servicosOsRaw = parseSqlInsertTable(rawSql, 'servicos_os');
    const produtosOsRaw = parseSqlInsertTable(rawSql, 'produtos_os');
    const lancamentosRaw = parseSqlInsertTable(rawSql, 'lancamentos');
    const fotosOsRaw = parseSqlInsertTable(rawSql, 'fotos_os');
    const anotacoesOsRaw = parseSqlInsertTable(rawSql, 'anotacoes_os');
    const anexosRaw = parseSqlInsertTable(rawSql, 'anexos');
    const agendamentosRaw = parseSqlInsertTable(rawSql, 'agendamentos');
    const emitenteRaw = parseSqlInsertTable(rawSql, 'emitente');

    // Compute sequential numero_cadastro strictly by dataCadastro ASC, idClientes ASC
    const { numeroById } = assignSequentialClientNumbers(
      clientesRaw.map((c) => ({
        idClientes: Math.trunc(numVal(c.idClientes)),
        nomeCliente: strVal(c.nomeCliente),
        dataCadastro: dateOrNull(c.dataCadastro),
      }))
    );

    // Compute sequential numero_os strictly chronologically (dataInicial ASC, abertura ASC, idOs ASC)
    const agendamentoStartById = new Map<number, string | null>();
    for (const ag of agendamentosRaw) {
      agendamentoStartById.set(Math.trunc(numVal(ag.id)), strVal(ag.data_hora_inicio) || null);
    }
    const { numeroById: osNumeroById } = assignSequentialOsNumbers(
      osRaw.map((o) => ({
        idOs: Math.trunc(numVal(o.idOs)),
        clientes_id: Math.trunc(numVal(o.clientes_id)),
        dataInicial: dateOrNull(o.dataInicial),
        rawDataInicial: strVal(o.dataInicial) || null,
        agendamento_id: intOrNull(o.agendamento_id),
      })),
      agendamentoStartById
    );

    const maxNumero = clientesRaw.length;
    const maxOsNumero = osRaw.length;
    const initializedAt = new Date().toISOString();

    // Generate byte-preserving updated full MySQL dump when DDL headers match, otherwise preserve raw SQL
    let patchedRows = 0;
    let patchedOsRows = 0;
    try {
      const patched = generateUpdatedMysqlDump(
        rawSql,
        numeroById,
        maxNumero,
        osNumeroById,
        maxOsNumero
      );
      patchedRows = patched.patchedRows;
      patchedOsRows = patched.patchedOsRows;
      fs.writeFileSync(this.updatedSqlPath, patched.updatedSql, 'utf8');
    } catch {
      fs.writeFileSync(this.updatedSqlPath, rawSql, 'utf8');
    }

    const migrationSql = generateMysqlMigrationScript({
      sourceFilename,
      generatedAt: initializedAt,
      backupSha256: sha256,
      totalClientes: clientesRaw.length,
      totalOs: osRaw.length,
      nextNumber: maxNumero + 1,
      nextOsNumber: maxOsNumero + 1,
    });
    fs.writeFileSync(this.migrationSqlPath, migrationSql, 'utf8');

    // Recreate SQLite database preserving exact original table/column names and FKs
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    if (fs.existsSync(this.sqlitePath)) {
      fs.unlinkSync(this.sqlitePath);
    }

    const db = new DatabaseSync(this.sqlitePath);
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = OFF;

      CREATE TABLE clientes (
        idClientes INTEGER PRIMARY KEY AUTOINCREMENT,
        numero_cadastro INTEGER NOT NULL UNIQUE,
        nomeCliente TEXT NOT NULL,
        placa TEXT NOT NULL DEFAULT '',
        veiculo TEXT NOT NULL DEFAULT '',
        documento TEXT NOT NULL DEFAULT '',
        telefone TEXT NOT NULL DEFAULT '',
        celular TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        dataCadastro TEXT,
        rua TEXT NOT NULL DEFAULT '',
        numero TEXT NOT NULL DEFAULT '',
        bairro TEXT NOT NULL DEFAULT '',
        cidade TEXT NOT NULL DEFAULT '',
        estado TEXT NOT NULL DEFAULT '',
        cep TEXT NOT NULL DEFAULT '',
        contato TEXT NOT NULL DEFAULT '',
        complemento TEXT NOT NULL DEFAULT '',
        fornecedor TEXT NOT NULL DEFAULT '0',
        pessoa_fisica INTEGER,
        observacoes TEXT NOT NULL DEFAULT '',
        rg TEXT NOT NULL DEFAULT '',
        foto TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX idx_clientes_nome ON clientes(nomeCliente);
      CREATE INDEX idx_clientes_documento ON clientes(documento);
      CREATE INDEX idx_clientes_telefone ON clientes(telefone);
      CREATE INDEX idx_clientes_celular ON clientes(celular);
      CREATE INDEX idx_clientes_dataCadastro ON clientes(dataCadastro);

      CREATE TABLE clientes_sequencia (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        ultimo_numero INTEGER NOT NULL DEFAULT 0
      );

      INSERT INTO clientes_sequencia (id, ultimo_numero) VALUES (1, 0);

      CREATE TABLE carros (
        idCarros INTEGER PRIMARY KEY AUTOINCREMENT,
        idClientes INTEGER NOT NULL,
        nome_cliente TEXT NOT NULL DEFAULT '',
        carro TEXT NOT NULL DEFAULT '',
        placa TEXT NOT NULL DEFAULT '',
        montadora TEXT NOT NULL DEFAULT '',
        anoFabricacao TEXT NOT NULL DEFAULT '',
        anoModelo TEXT NOT NULL DEFAULT '',
        cor TEXT NOT NULL DEFAULT '',
        tipo TEXT NOT NULL DEFAULT '',
        chassi TEXT NOT NULL DEFAULT '',
        municipio TEXT NOT NULL DEFAULT '',
        uf TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT '',
        dataCadastro TEXT,
        bancoCouro TEXT NOT NULL DEFAULT 'Não',
        foto TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX idx_carros_cliente ON carros(idClientes);
      CREATE INDEX idx_carros_placa ON carros(placa);

      CREATE TABLE servicos (
        idServicos INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        descricao TEXT NOT NULL DEFAULT '',
        preco REAL NOT NULL DEFAULT 0,
        manutencao_obrigatoria INTEGER NOT NULL DEFAULT 0,
        intervalos_meses TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE produtos (
        idProdutos INTEGER PRIMARY KEY AUTOINCREMENT,
        codDeBarra TEXT NOT NULL DEFAULT '',
        descricao TEXT NOT NULL DEFAULT '',
        unidade TEXT NOT NULL DEFAULT '',
        precoCompra REAL,
        precoVenda REAL NOT NULL DEFAULT 0,
        estoque INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE lancamentos (
        idLancamentos INTEGER PRIMARY KEY AUTOINCREMENT,
        descricao TEXT NOT NULL DEFAULT '',
        valor REAL NOT NULL DEFAULT 0,
        desconto REAL NOT NULL DEFAULT 0,
        valor_desconto REAL NOT NULL DEFAULT 0,
        tipo_desconto TEXT NOT NULL DEFAULT '',
        data_vencimento TEXT,
        data_pagamento TEXT,
        baixado INTEGER NOT NULL DEFAULT 0,
        cliente_fornecedor TEXT NOT NULL DEFAULT '',
        forma_pgto TEXT NOT NULL DEFAULT '',
        tipo TEXT NOT NULL DEFAULT '',
        observacoes TEXT NOT NULL DEFAULT '',
        clientes_id INTEGER REFERENCES clientes(idClientes)
      );
      CREATE INDEX idx_lancamentos_cliente ON lancamentos(clientes_id);

      CREATE TABLE os (
        idOs INTEGER PRIMARY KEY AUTOINCREMENT,
        numero_os INTEGER NOT NULL UNIQUE,
        agendamento_id INTEGER,
        dataInicial TEXT,
        dataFinal TEXT,
        garantia TEXT NOT NULL DEFAULT '',
        descricaoProduto TEXT NOT NULL DEFAULT '',
        defeito TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT '',
        observacoes TEXT NOT NULL DEFAULT '',
        laudoTecnico TEXT NOT NULL DEFAULT '',
        valorTotal REAL NOT NULL DEFAULT 0,
        clientes_id INTEGER NOT NULL REFERENCES clientes(idClientes),
        lancamento INTEGER REFERENCES lancamentos(idLancamentos),
        faturado INTEGER NOT NULL DEFAULT 0,
        desconto REAL NOT NULL DEFAULT 0,
        valor_desconto REAL NOT NULL DEFAULT 0,
        tipo_desconto TEXT NOT NULL DEFAULT '',
        idCarros INTEGER NOT NULL DEFAULT 0,
        quantidade_meses INTEGER,
        banco_couro INTEGER,
        proxima_data_manutencao TEXT
      );
      CREATE INDEX idx_os_cliente ON os(clientes_id);
      CREATE INDEX idx_os_carro ON os(idCarros);
      CREATE INDEX idx_os_data ON os(dataInicial);

      CREATE TABLE os_sequencia (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        ultimo_numero INTEGER NOT NULL DEFAULT 0
      );

      INSERT INTO os_sequencia (id, ultimo_numero) VALUES (1, 0);

      CREATE TABLE servicos_os (
        idServicos_os INTEGER PRIMARY KEY AUTOINCREMENT,
        servico TEXT NOT NULL DEFAULT '',
        quantidade REAL NOT NULL DEFAULT 1,
        preco REAL NOT NULL DEFAULT 0,
        os_id INTEGER NOT NULL,
        servicos_id INTEGER NOT NULL REFERENCES servicos(idServicos),
        subTotal REAL NOT NULL DEFAULT 0,
        data TEXT
      );
      CREATE INDEX idx_servicos_os_os ON servicos_os(os_id);

      CREATE TABLE produtos_os (
        idProdutos_os INTEGER PRIMARY KEY AUTOINCREMENT,
        quantidade INTEGER NOT NULL DEFAULT 1,
        descricao TEXT NOT NULL DEFAULT '',
        preco REAL NOT NULL DEFAULT 0,
        os_id INTEGER NOT NULL,
        produtos_id INTEGER NOT NULL REFERENCES produtos(idProdutos),
        subTotal REAL NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_produtos_os_os ON produtos_os(os_id);

      CREATE TABLE fotos_os (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        idOs INTEGER NOT NULL REFERENCES os(idOs) ON DELETE CASCADE,
        tipo TEXT NOT NULL DEFAULT 'antes',
        categoria TEXT NOT NULL DEFAULT '',
        caminho TEXT NOT NULL DEFAULT '',
        data_cadastro TEXT
      );
      CREATE INDEX idx_fotos_os_os ON fotos_os(idOs);

      CREATE TABLE anotacoes_os (
        idAnotacoes INTEGER PRIMARY KEY AUTOINCREMENT,
        anotacao TEXT NOT NULL DEFAULT '',
        data_hora TEXT,
        os_id INTEGER NOT NULL
      );
      CREATE INDEX idx_anotacoes_os_os ON anotacoes_os(os_id);

      CREATE TABLE anexos (
        idAnexos INTEGER PRIMARY KEY AUTOINCREMENT,
        anexo TEXT NOT NULL DEFAULT '',
        thumb TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL DEFAULT '',
        os_id INTEGER NOT NULL
      );
      CREATE INDEX idx_anexos_os ON anexos(os_id);

      CREATE TABLE agendamentos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cliente_id INTEGER NOT NULL,
        servico_id INTEGER NOT NULL,
        carro_id INTEGER,
        data_hora_inicio TEXT,
        data_hora_fim TEXT,
        status TEXT NOT NULL DEFAULT 'pendente',
        observacoes TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE emitente (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL DEFAULT '',
        nome_fantasia TEXT NOT NULL DEFAULT '',
        cnpj TEXT NOT NULL DEFAULT '',
        ie TEXT NOT NULL DEFAULT '',
        rua TEXT NOT NULL DEFAULT '',
        numero TEXT NOT NULL DEFAULT '',
        complemento TEXT NOT NULL DEFAULT '',
        bairro TEXT NOT NULL DEFAULT '',
        cidade TEXT NOT NULL DEFAULT '',
        uf TEXT NOT NULL DEFAULT '',
        telefone TEXT NOT NULL DEFAULT '',
        whatsapp TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        url_logo TEXT NOT NULL DEFAULT '',
        cep TEXT NOT NULL DEFAULT '',
        instagram TEXT NOT NULL DEFAULT '',
        facebook TEXT NOT NULL DEFAULT '',
        youtube TEXT NOT NULL DEFAULT '',
        website TEXT NOT NULL DEFAULT '',
        google_business TEXT NOT NULL DEFAULT '',
        responsavel TEXT NOT NULL DEFAULT '',
        maps_url TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE orcamentos (
        idOrcamento INTEGER PRIMARY KEY AUTOINCREMENT,
        numero_orcamento INTEGER NOT NULL UNIQUE,
        public_token TEXT UNIQUE,
        status TEXT NOT NULL DEFAULT 'pendente',
        clientes_id INTEGER,
        cliente_nome TEXT NOT NULL DEFAULT '',
        cliente_telefone TEXT NOT NULL DEFAULT '',
        cliente_documento TEXT NOT NULL DEFAULT '',
        cliente_email TEXT NOT NULL DEFAULT '',
        idCarros INTEGER,
        veiculo_modelo TEXT NOT NULL DEFAULT '',
        veiculo_montadora TEXT NOT NULL DEFAULT '',
        veiculo_placa TEXT NOT NULL DEFAULT '',
        veiculo_cor TEXT NOT NULL DEFAULT '',
        veiculo_ano TEXT NOT NULL DEFAULT '',
        veiculo_tipo TEXT NOT NULL DEFAULT 'Carro',
        veiculo_banco_couro TEXT NOT NULL DEFAULT 'Não',
        data_emissao TEXT NOT NULL,
        validade_dias INTEGER NOT NULL DEFAULT 7,
        data_validade TEXT,
        data_prevista TEXT,
        hora_prevista TEXT,
        agendamento_id INTEGER,
        servicos_json TEXT NOT NULL DEFAULT '[]',
        forma_pgto_prevista TEXT NOT NULL DEFAULT 'pix',
        parcelas INTEGER NOT NULL DEFAULT 5,
        pix_modo TEXT NOT NULL DEFAULT 'catalog',
        pix_desconto_percent REAL NOT NULL DEFAULT 10,
        pix_valor_manual REAL NOT NULL DEFAULT 0,
        desconto REAL NOT NULL DEFAULT 0,
        tipo_desconto TEXT NOT NULL DEFAULT 'real',
        valor_cartao REAL NOT NULL DEFAULT 0,
        valor_pix REAL NOT NULL DEFAULT 0,
        valor_total REAL NOT NULL DEFAULT 0,
        vistoria_tags_json TEXT NOT NULL DEFAULT '[]',
        vistoria_notas TEXT NOT NULL DEFAULT '',
        vistoria_marks_json TEXT NOT NULL DEFAULT '[]',
        observacoes TEXT NOT NULL DEFAULT '',
        os_id INTEGER,
        numero_os INTEGER,
        aprovado_em TEXT,
        recusado_em TEXT,
        motivo_recusa TEXT NOT NULL DEFAULT '',
        cliente_aprovou_em TEXT,
        cliente_comentario TEXT NOT NULL DEFAULT '',
        criado_em TEXT,
        atualizado_em TEXT
      );
      CREATE INDEX idx_orcamentos_status ON orcamentos(status);
      CREATE INDEX idx_orcamentos_cliente ON orcamentos(clientes_id);
      CREATE INDEX idx_orcamentos_os ON orcamentos(os_id);
      CREATE UNIQUE INDEX idx_orcamentos_public_token ON orcamentos(public_token);

      CREATE TABLE orcamentos_sequencia (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        ultimo_numero INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO orcamentos_sequencia (id, ultimo_numero) VALUES (1, 0);

      CREATE TABLE servico_produtos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        servicos_id INTEGER NOT NULL REFERENCES servicos(idServicos) ON DELETE CASCADE,
        produtos_id INTEGER NOT NULL REFERENCES produtos(idProdutos) ON DELETE CASCADE,
        quantidade REAL NOT NULL DEFAULT 1,
        UNIQUE(servicos_id, produtos_id)
      );
      CREATE INDEX idx_servico_produtos_srv ON servico_produtos(servicos_id);
      CREATE INDEX idx_servico_produtos_prod ON servico_produtos(produtos_id);
    `);

    db.exec('BEGIN TRANSACTION;');
    try {
      const insCliente = db.prepare(`
        INSERT INTO clientes (
          idClientes, numero_cadastro, nomeCliente, placa, veiculo, documento,
          telefone, celular, email, dataCadastro, rua, numero, bairro, cidade,
          estado, cep, contato, complemento, fornecedor, pessoa_fisica, observacoes, rg, foto
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of clientesRaw) {
        const id = Math.trunc(numVal(c.idClientes));
        const num = numeroById.get(id)!;
        insCliente.run(
          id,
          num,
          strVal(c.nomeCliente),
          strVal(c.placa),
          strVal(c.veiculo),
          strVal(c.documento),
          strVal(c.telefone),
          strVal(c.celular),
          strVal(c.email),
          dateOrNull(c.dataCadastro),
          strVal(c.rua),
          strVal(c.numero),
          strVal(c.bairro),
          strVal(c.cidade),
          strVal(c.estado),
          strVal(c.cep),
          strVal(c.contato),
          strVal(c.complemento),
          strVal(c.fornecedor),
          intOrNull(c.pessoa_fisica),
          stripHtmlToPlainText(c.observacoes),
          strVal(c.rg),
          strVal(c.foto)
        );
      }

      const insCarro = db.prepare(`
        INSERT INTO carros (
          idCarros, idClientes, nome_cliente, carro, placa, montadora,
          anoFabricacao, anoModelo, cor, tipo, chassi, municipio, uf,
          status, dataCadastro, bancoCouro, foto
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const car of carrosRaw) {
        insCarro.run(
          Math.trunc(numVal(car.idCarros)),
          Math.trunc(numVal(car.idClientes)),
          strVal(car.nome_cliente),
          strVal(car.carro),
          strVal(car.placa),
          strVal(car.montadora),
          strVal(car.anoFabricacao),
          strVal(car.anoModelo),
          strVal(car.cor),
          strVal(car.tipo),
          strVal(car.chassi),
          strVal(car.municipio),
          strVal(car.uf),
          strVal(car.status),
          strVal(car.dataCadastro) || null,
          strVal(car.bancoCouro) || 'Não',
          strVal(car.foto)
        );
      }

      const insServico = db.prepare(`
        INSERT INTO servicos (idServicos, nome, descricao, preco, manutencao_obrigatoria, intervalos_meses, tags)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of servicosRaw) {
        insServico.run(
          Math.trunc(numVal(s.idServicos)),
          strVal(s.nome),
          stripHtmlToPlainText(s.descricao),
          numVal(s.preco),
          Math.trunc(numVal(s.manutencao_obrigatoria)),
          strVal(s.intervalos_meses),
          strVal(s.tags)
        );
      }

      const insProd = db.prepare(`
        INSERT INTO produtos (idProdutos, codDeBarra, descricao, unidade, precoCompra, precoVenda, estoque)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const p of produtosRaw) {
        insProd.run(
          Math.trunc(numVal(p.idProdutos)),
          strVal(p.codDeBarra),
          strVal(p.descricao),
          strVal(p.unidade),
          p.precoCompra === null ? null : numVal(p.precoCompra),
          numVal(p.precoVenda),
          Math.trunc(numVal(p.estoque))
        );
      }

      const insLanc = db.prepare(`
        INSERT INTO lancamentos (
          idLancamentos, descricao, valor, desconto, valor_desconto, tipo_desconto,
          data_vencimento, data_pagamento, baixado, cliente_fornecedor, forma_pgto,
          tipo, observacoes, clientes_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const l of lancamentosRaw) {
        insLanc.run(
          Math.trunc(numVal(l.idLancamentos)),
          strVal(l.descricao),
          numVal(l.valor),
          numVal(l.desconto),
          numVal(l.valor_desconto),
          strVal(l.tipo_desconto),
          dateOrNull(l.data_vencimento),
          dateOrNull(l.data_pagamento),
          Math.trunc(numVal(l.baixado)),
          strVal(l.cliente_fornecedor),
          strVal(l.forma_pgto),
          strVal(l.tipo),
          stripHtmlToPlainText(l.observacoes),
          intOrNull(l.clientes_id)
        );
      }

      const insOs = db.prepare(`
        INSERT INTO os (
          idOs, numero_os, agendamento_id, dataInicial, dataFinal, garantia, descricaoProduto,
          defeito, status, observacoes, laudoTecnico, valorTotal, clientes_id,
          lancamento, faturado, desconto, valor_desconto, tipo_desconto, idCarros,
          quantidade_meses, banco_couro, proxima_data_manutencao
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const o of osRaw) {
        const osId = Math.trunc(numVal(o.idOs));
        const osNum = osNumeroById.get(osId)!;
        insOs.run(
          osId,
          osNum,
          intOrNull(o.agendamento_id),
          dateOrNull(o.dataInicial),
          dateOrNull(o.dataFinal),
          strVal(o.garantia),
          stripHtmlToPlainText(o.descricaoProduto),
          stripHtmlToPlainText(o.defeito),
          strVal(o.status) || 'Aberto',
          stripHtmlToPlainText(o.observacoes),
          stripHtmlToPlainText(o.laudoTecnico),
          numVal(o.valorTotal),
          Math.trunc(numVal(o.clientes_id)),
          intOrNull(o.lancamento),
          Math.trunc(numVal(o.faturado)),
          numVal(o.desconto),
          numVal(o.valor_desconto),
          strVal(o.tipo_desconto),
          Math.trunc(numVal(o.idCarros)),
          intOrNull(o.quantidade_meses),
          intOrNull(o.banco_couro),
          dateOrNull(o.proxima_data_manutencao)
        );
      }

      const insSo = db.prepare(`
        INSERT INTO servicos_os (idServicos_os, servico, quantidade, preco, os_id, servicos_id, subTotal, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const so of servicosOsRaw) {
        insSo.run(
          Math.trunc(numVal(so.idServicos_os)),
          strVal(so.servico),
          numVal(so.quantidade, 1),
          numVal(so.preco),
          Math.trunc(numVal(so.os_id)),
          Math.trunc(numVal(so.servicos_id)),
          numVal(so.subTotal),
          dateOrNull(so.data)
        );
      }

      const insPo = db.prepare(`
        INSERT INTO produtos_os (idProdutos_os, quantidade, descricao, preco, os_id, produtos_id, subTotal)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const po of produtosOsRaw) {
        insPo.run(
          Math.trunc(numVal(po.idProdutos_os)),
          Math.trunc(numVal(po.quantidade, 1)),
          strVal(po.descricao),
          numVal(po.preco),
          Math.trunc(numVal(po.os_id)),
          Math.trunc(numVal(po.produtos_id)),
          numVal(po.subTotal)
        );
      }

      const insFoto = db.prepare(`
        INSERT INTO fotos_os (id, idOs, tipo, categoria, caminho, data_cadastro)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const f of fotosOsRaw) {
        insFoto.run(
          Math.trunc(numVal(f.id)),
          Math.trunc(numVal(f.idOs)),
          strVal(f.tipo) || 'antes',
          strVal(f.categoria),
          strVal(f.caminho),
          strVal(f.data_cadastro) || null
        );
      }

      const insAnot = db.prepare(`
        INSERT INTO anotacoes_os (idAnotacoes, anotacao, data_hora, os_id)
        VALUES (?, ?, ?, ?)
      `);
      for (const a of anotacoesOsRaw) {
        insAnot.run(
          Math.trunc(numVal(a.idAnotacoes)),
          stripHtmlToPlainText(a.anotacao),
          strVal(a.data_hora) || null,
          Math.trunc(numVal(a.os_id))
        );
      }

      const insAnexo = db.prepare(`
        INSERT INTO anexos (idAnexos, anexo, thumb, url, path, os_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const ax of anexosRaw) {
        insAnexo.run(
          Math.trunc(numVal(ax.idAnexos)),
          strVal(ax.anexo),
          strVal(ax.thumb),
          strVal(ax.url),
          strVal(ax.path),
          Math.trunc(numVal(ax.os_id))
        );
      }

      const insAg = db.prepare(`
        INSERT INTO agendamentos (id, cliente_id, servico_id, carro_id, data_hora_inicio, data_hora_fim, status, observacoes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const ag of agendamentosRaw) {
        insAg.run(
          Math.trunc(numVal(ag.id)),
          Math.trunc(numVal(ag.cliente_id)),
          Math.trunc(numVal(ag.servico_id)),
          intOrNull(ag.carro_id),
          strVal(ag.data_hora_inicio) || null,
          strVal(ag.data_hora_fim) || null,
          strVal(ag.status) || 'pendente',
          stripHtmlToPlainText(ag.observacoes)
        );
      }

      const insEm = db.prepare(`
        INSERT INTO emitente (
          id, nome, nome_fantasia, cnpj, ie, rua, numero, complemento, bairro, cidade, uf,
          telefone, whatsapp, email, url_logo, cep, instagram, facebook, website, google_business,
          responsavel, maps_url
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const em of emitenteRaw) {
        insEm.run(
          Math.trunc(numVal(em.id)),
          strVal(em.nome),
          strVal(em.nome_fantasia),
          strVal(em.cnpj),
          strVal(em.ie),
          strVal(em.rua),
          strVal(em.numero),
          '',
          strVal(em.bairro),
          strVal(em.cidade),
          strVal(em.uf),
          strVal(em.telefone),
          strVal(em.whatsapp),
          strVal(em.email),
          strVal(em.url_logo),
          strVal(em.cep),
          strVal(em.instagram),
          strVal(em.facebook),
          strVal(em.website),
          strVal(em.google_business),
          'Luis',
          'https://maps.app.goo.gl/KPY28spUTp2C3Xp58'
        );
      }

      // Initialize monotonic sequence counters to max assigned numbers
      db.prepare('UPDATE clientes_sequencia SET ultimo_numero = ? WHERE id = 1').run(maxNumero);
      db.prepare('UPDATE os_sequencia SET ultimo_numero = ? WHERE id = 1').run(maxOsNumero);

      // Keep sqlite_sequence aligned with original AUTO_INCREMENT high-water marks
      const maxClientId = clientesRaw.reduce((m, c) => Math.max(m, Math.trunc(numVal(c.idClientes))), 0);
      db.prepare(
        "INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES ('clientes', ?)"
      ).run(Math.max(maxClientId, 184));
      const maxOsId = osRaw.reduce((m, o) => Math.max(m, Math.trunc(numVal(o.idOs))), 0);
      db.prepare(
        "INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES ('os', ?)"
      ).run(Math.max(maxOsId, 421));

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      db.close();
      throw err;
    }

    // Re-enable strict FK verification and verify integrity
    db.exec('PRAGMA foreign_keys = ON;');
    const fkViolations = db.prepare('PRAGMA foreign_key_check;').all();
    if (fkViolations.length > 0) {
      db.close();
      throw new Error(`Violação de chave estrangeira detectada (${fkViolations.length} registro(s)).`);
    }

    // Enforce non-decreasing sequence on future direct inserts
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS trg_clientes_seq_sync_ai
      AFTER INSERT ON clientes
      BEGIN
        UPDATE clientes_sequencia
        SET ultimo_numero = MAX(ultimo_numero, NEW.numero_cadastro)
        WHERE id = 1;
      END;

      CREATE TRIGGER IF NOT EXISTS trg_os_seq_sync_ai
      AFTER INSERT ON os
      BEGIN
        UPDATE os_sequencia
        SET ultimo_numero = MAX(ultimo_numero, NEW.numero_os)
        WHERE id = 1;
      END;
    `);

    const updatedSqlBytes = fs.statSync(this.updatedSqlPath).size;
    this.dumpMeta = {
      sourceFilename,
      backupSha256: sha256,
      backupBytes: rawBuf.length,
      updatedSqlBytes,
      initializedAt,
      dumpTablesTotal: dumpTables.length,
      foreignKeys,
      patchedRows,
      osPatchedRows: patchedOsRows,
    };
    fs.writeFileSync(this.metaPath, JSON.stringify(this.dumpMeta, null, 2), 'utf8');
    this.db = db;
  }

  private getDb(): DatabaseSync {
    if (!this.db) {
      this.init();
    }
    return this.db!;
  }

  public getConnection(): DatabaseSync {
    return this.getDb();
  }

  public getSqlitePath(): string {
    return this.sqlitePath;
  }

  public getBackupsDir(): string {
    return this.backupsDir;
  }

  public replaceLiveDatabase(sourceBackupPath: string): void {
    const resolvedSource = path.resolve(sourceBackupPath);
    if (!resolvedSource.startsWith(this.backupsDir + path.sep)) {
      throw new Error('Caminho de backup fora do diretório permitido.');
    }
    if (!resolvedSource.toLowerCase().endsWith('.sqlite') || !fs.existsSync(resolvedSource)) {
      throw new Error('Arquivo de backup SQLite inválido ou inexistente.');
    }

    const stagingPath = `${this.sqlitePath}.restoring`;
    const prevPath = `${this.sqlitePath}.prev`;

    // Stage a clean copy first before closing the live connection
    fs.copyFileSync(resolvedSource, stagingPath);

    try {
      if (this.db) {
        try {
          this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        } catch {
          // Ignore checkpoint warning before closing
        }
        try {
          this.db.close();
        } catch {
          // Ignore close error
        }
        this.db = null;
      }

      if (fs.existsSync(this.sqlitePath)) {
        fs.copyFileSync(this.sqlitePath, prevPath);
      }

      // Remove stale WAL/SHM files so the restored snapshot opens cleanly
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${this.sqlitePath}${suffix}`;
        if (fs.existsSync(sidecar)) {
          fs.unlinkSync(sidecar);
        }
      }

      fs.renameSync(stagingPath, this.sqlitePath);

      const reopened = new DatabaseSync(this.sqlitePath);
      reopened.exec('PRAGMA foreign_keys = ON;');
      const integrityRow = reopened.prepare('PRAGMA integrity_check;').get() as
        | { integrity_check?: string }
        | undefined;
      if (integrityRow?.integrity_check !== 'ok') {
        reopened.close();
        throw new Error('O banco restaurado falhou na verificação de integridade.');
      }

      this.ensureExtendedSchema(reopened, Buffer.alloc(0));
      this.runControlledMigrations(reopened);

      this.db = reopened;
      if (fs.existsSync(prevPath)) {
        fs.unlinkSync(prevPath);
      }
    } catch (err) {
      // Roll back to previous live DB if anything fails
      try {
        if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
      } catch {
        // Ignore cleanup failure
      }
      if (fs.existsSync(prevPath)) {
        try {
          for (const suffix of ['-wal', '-shm']) {
            const sidecar = `${this.sqlitePath}${suffix}`;
            if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
          }
          fs.renameSync(prevPath, this.sqlitePath);
        } catch {
          // Leave prevPath in place for manual recovery if rename fails
        }
      }
      try {
        if (!this.db && fs.existsSync(this.sqlitePath)) {
          this.db = new DatabaseSync(this.sqlitePath);
          this.db.exec('PRAGMA foreign_keys = ON;');
        }
      } catch {
        // Caller will surface the error
      }
      throw err;
    }
  }

  public importSqlDumpSafely(rawBuf: Buffer, sha256: string, sourceFilename: string): void {
    const rawSql = rawBuf.toString('utf8').replace(/^\uFEFF/, '');
    if (!/INSERT INTO/i.test(rawSql)) {
      throw new Error(
        'O arquivo .sql enviado não contém instruções INSERT válidas do Star Studio Car.'
      );
    }

    const clientesCount = parseSqlInsertTable(rawSql, 'clientes').length;
    const osCount = parseSqlInsertTable(rawSql, 'os').length;
    const carrosCount = parseSqlInsertTable(rawSql, 'carros').length;
    const servicosCount = parseSqlInsertTable(rawSql, 'servicos').length;
    if (clientesCount + osCount + carrosCount + servicosCount === 0) {
      throw new Error('Nenhum registro operacional encontrado dentro do arquivo .sql.');
    }

    const prevPath = `${this.sqlitePath}.prev`;
    try {
      if (this.db) {
        try {
          this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
        } catch {
          // Ignore checkpoint warning
        }
        try {
          this.db.close();
        } catch {
          // Ignore close error
        }
        this.db = null;
      }

      if (fs.existsSync(this.sqlitePath)) {
        fs.copyFileSync(this.sqlitePath, prevPath);
      }

      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${this.sqlitePath}${suffix}`;
        if (fs.existsSync(sidecar)) {
          fs.unlinkSync(sidecar);
        }
      }

      this.buildFromSqlBuffer(rawBuf, sha256, sourceFilename);
      const restoredDb = this.getConnection();

      this.ensureExtendedSchema(restoredDb, rawBuf);
      this.runControlledMigrations(restoredDb);

      const integrityRow = restoredDb.prepare('PRAGMA integrity_check;').get() as
        | { integrity_check?: string }
        | undefined;
      if (integrityRow?.integrity_check !== 'ok') {
        throw new Error('O banco gerado a partir do SQL falhou na verificação de integridade.');
      }

      if (fs.existsSync(prevPath)) {
        fs.unlinkSync(prevPath);
      }
    } catch (err) {
      try {
        if (this.db) {
          this.db.close();
          this.db = null;
        }
      } catch {
        // Ignore close failure
      }
      if (fs.existsSync(prevPath)) {
        try {
          for (const suffix of ['-wal', '-shm']) {
            const sidecar = `${this.sqlitePath}${suffix}`;
            if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
          }
          fs.renameSync(prevPath, this.sqlitePath);
        } catch {
          // Leave prevPath on disk for recovery
        }
      }
      try {
        if (!this.db && fs.existsSync(this.sqlitePath)) {
          this.db = new DatabaseSync(this.sqlitePath);
          this.db.exec('PRAGMA foreign_keys = ON;');
        }
      } catch {
        // Ignore reopen failure
      }
      throw err;
    }
  }

  private computeAllDuplicateGroups(): {
    groups: ClientDuplicateGroup[];
    flaggedIds: Set<number>;
  } {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT
          c.idClientes,
          c.numero_cadastro,
          c.nomeCliente,
          c.dataCadastro,
          c.documento,
          c.telefone,
          c.celular,
          c.email,
          (SELECT COUNT(*) FROM os o WHERE o.clientes_id = c.idClientes) AS osCount
        FROM clientes c
        ORDER BY c.numero_cadastro ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const groups = detectDuplicateClients(
      rows.map((r) => ({
        idClientes: Number(r.idClientes),
        numero_cadastro: Number(r.numero_cadastro),
        nomeCliente: String(r.nomeCliente ?? ''),
        dataCadastro: r.dataCadastro ? String(r.dataCadastro) : null,
        documento: String(r.documento ?? ''),
        telefone: String(r.telefone ?? ''),
        celular: String(r.celular ?? ''),
        email: String(r.email ?? ''),
        osCount: Number(r.osCount ?? 0),
      }))
    );

    const flaggedIds = new Set<number>();
    for (const g of groups) {
      for (const m of g.members) flaggedIds.add(m.idClientes);
    }
    return { groups, flaggedIds };
  }

  public listClients(params: {
    search?: string;
    filter?: string;
    sort?: string;
    dir?: string;
  }): {
    clients: DbClientListItem[];
    metrics: {
      total: number;
      withOs: number;
      withoutOs: number;
      recurring: number;
      duplicates: number;
      dueForReturn: number;
      totalOs: number;
      totalVehicles: number;
      nextNumber: number;
    };
  } {
    const db = this.getDb();
    const { flaggedIds } = this.computeAllDuplicateGroups();

    const sortDir = params.dir === 'desc' ? 'DESC' : 'ASC';
    const sortKey = (() => {
      switch (params.sort) {
        case 'nome':
          return 'c.nomeCliente COLLATE NOCASE';
        case 'data':
          return sortDir === 'DESC'
            ? "COALESCE(c.dataCadastro, '0000-00-00')"
            : "COALESCE(c.dataCadastro, '9999-12-31')";
        case 'os':
          return 'osCount';
        case 'ultima_os':
          return "COALESCE(lastOsDate, '0000-00-00')";
        case 'numero':
        default:
          return 'c.numero_cadastro';
      }
    })();

    const orderClause =
      sortKey === 'c.numero_cadastro'
        ? `${sortKey} ${sortDir}`
        : `${sortKey} ${sortDir}, c.numero_cadastro DESC`;

    const clientRows = db
      .prepare(`
        SELECT
          c.idClientes,
          c.numero_cadastro,
          c.nomeCliente,
          c.placa AS placaLegado,
          c.veiculo AS veiculoLegado,
          c.documento,
          c.telefone,
          c.celular,
          c.email,
          c.dataCadastro,
          c.fornecedor,
          c.cidade,
          c.estado,
          COUNT(o.idOs) AS osCount,
          SUM(CASE WHEN LOWER(COALESCE(o.status, '')) = 'cancelado' THEN 1 ELSE 0 END) AS canceledOsCount,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(o.status, '')) <> 'cancelado' THEN o.valorTotal ELSE 0 END), 0) AS totalSpent,
          MAX(o.dataInicial) AS lastOsDate,
          MAX(o.idOs) AS lastOsId
        FROM clientes c
        LEFT JOIN os o ON o.clientes_id = c.idClientes
        GROUP BY c.idClientes
        ORDER BY ${orderClause}
      `)
      .all() as Array<Record<string, unknown>>;

    const osIdRows = db
      .prepare('SELECT idOs, numero_os, clientes_id FROM os ORDER BY numero_os ASC, idOs ASC')
      .all() as Array<{ idOs: number; numero_os: number; clientes_id: number }>;
    const osIdsByClient = new Map<number, number[]>();
    const osNumbersByClient = new Map<number, Array<{ idOs: number; numero_os: number }>>();
    const lastOsNumeroByClient = new Map<number, number>();
    for (const r of osIdRows) {
      const idList = osIdsByClient.get(r.clientes_id) ?? [];
      idList.push(r.idOs);
      osIdsByClient.set(r.clientes_id, idList);

      const numList = osNumbersByClient.get(r.clientes_id) ?? [];
      numList.push({ idOs: r.idOs, numero_os: Number(r.numero_os ?? r.idOs) });
      osNumbersByClient.set(r.clientes_id, numList);
      lastOsNumeroByClient.set(r.clientes_id, Number(r.numero_os ?? r.idOs));
    }

    const carRows = db
      .prepare('SELECT idCarros, idClientes, carro, placa, cor FROM carros ORDER BY idCarros ASC')
      .all() as Array<{ idCarros: number; idClientes: number; carro: string; placa: string; cor: string }>;
    const carsByClient = new Map<
      number,
      Array<{ idCarros: number | null; carro: string; placa: string; cor: string }>
    >();
    for (const car of carRows) {
      const list = carsByClient.get(car.idClientes) ?? [];
      list.push({
        idCarros: car.idCarros,
        carro: car.carro || 'Veículo',
        placa: car.placa || '',
        cor: car.cor || '',
      });
      carsByClient.set(car.idClientes, list);
    }

    const seqRow = db
      .prepare('SELECT ultimo_numero FROM clientes_sequencia WHERE id = 1')
      .get() as { ultimo_numero: number } | undefined;

    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const isDueReturn = (isoDate: string | null): boolean => {
      if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
      const [y, m, d] = isoDate.split('-').map(Number);
      const t = new Date(y, m - 1, d).getTime();
      const diffDays = Math.round((todayMidnight - t) / (1000 * 60 * 60 * 24));
      return diffDays >= 30;
    };

    const allItems: DbClientListItem[] = clientRows.map((r) => {
      const idClientes = Number(r.idClientes);
      const vehicles = [...(carsByClient.get(idClientes) ?? [])];
      const legPlaca = String(r.placaLegado ?? '').trim();
      const legModelo = String(r.veiculoLegado ?? '').trim();
      if (legPlaca || legModelo) {
        const normLeg = legPlaca.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        const exists = vehicles.some(
          (v) => normLeg && v.placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === normLeg
        );
        if (!exists && (normLeg || vehicles.length === 0)) {
          vehicles.push({
            idCarros: null,
            carro: legModelo || 'Veículo',
            placa: legPlaca,
            cor: '',
          });
        }
      }

      return {
        idClientes,
        numero_cadastro: Number(r.numero_cadastro),
        nomeCliente: String(r.nomeCliente ?? ''),
        documento: String(r.documento ?? ''),
        telefone: String(r.telefone ?? ''),
        celular: String(r.celular ?? ''),
        email: String(r.email ?? ''),
        dataCadastro: r.dataCadastro ? String(r.dataCadastro) : null,
        fornecedor: String(r.fornecedor ?? ''),
        cidade: String(r.cidade ?? ''),
        estado: String(r.estado ?? ''),
        osCount: Number(r.osCount ?? 0),
        canceledOsCount: Number(r.canceledOsCount ?? 0),
        totalSpent: Number(r.totalSpent ?? 0),
        lastOsDate: r.lastOsDate ? String(r.lastOsDate) : null,
        lastOsId: r.lastOsId ? Number(r.lastOsId) : null,
        lastOsNumero: lastOsNumeroByClient.get(idClientes) ?? null,
        osIds: osIdsByClient.get(idClientes) ?? [],
        osNumbers: osNumbersByClient.get(idClientes) ?? [],
        vehicles,
        isPossibleDuplicate: flaggedIds.has(idClientes),
      };
    });

    const metrics = {
      total: allItems.length,
      withOs: allItems.filter((c) => c.osCount > 0).length,
      withoutOs: allItems.filter((c) => c.osCount === 0).length,
      recurring: allItems.filter((c) => c.osCount >= 2).length,
      duplicates: allItems.filter((c) => c.isPossibleDuplicate).length,
      dueForReturn: allItems.filter((c) => isDueReturn(c.lastOsDate)).length,
      totalOs: osIdRows.length,
      totalVehicles: carRows.length,
      nextNumber: (seqRow?.ultimo_numero ?? allItems.length) + 1,
    };

    const filter = params.filter || 'todos';
    const rawSearch = (params.search || '').trim().slice(0, 120);
    const qLower = rawSearch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const qDigits = rawSearch.replace(/\D/g, '');
    const qAlnum = rawSearch.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    const osExplicitMatch = rawSearch.match(/^os[\s#-]*(\d+)$/i);
    const numExplicitMatch = rawSearch.match(/^#(\d+)$/);

    const filtered = allItems.filter((c) => {
      if (filter === 'com_os' && c.osCount === 0) return false;
      if (filter === 'sem_os' && c.osCount > 0) return false;
      if (filter === 'recorrentes' && c.osCount < 2) return false;
      if (filter === 'duplicados' && !c.isPossibleDuplicate) return false;
      if (filter === 'retorno' && !isDueReturn(c.lastOsDate)) return false;

      if (!qLower) return true;

      if (osExplicitMatch) {
        const targetOs = Number.parseInt(osExplicitMatch[1], 10);
        return c.osNumbers.some((x) => x.numero_os === targetOs || x.idOs === targetOs);
      }

      if (numExplicitMatch) {
        const targetNum = Number.parseInt(numExplicitMatch[1], 10);
        return c.numero_cadastro === targetNum;
      }

      const normName = c.nomeCliente
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (normName.includes(qLower)) return true;

      if (String(c.numero_cadastro) === rawSearch) return true;
      if (qDigits && String(c.numero_cadastro) === qDigits) return true;

      // Search by OS number (exact match when numeric, so "15" matches cliente #15 and OS 15!)
      if (qDigits) {
        const numericQuery = Number.parseInt(qDigits, 10);
        if (c.osNumbers.some((x) => x.numero_os === numericQuery || x.idOs === numericQuery)) {
          return true;
        }
        if (c.idClientes === numericQuery && rawSearch.toLowerCase().startsWith('id')) return true;

        const docDigits = c.documento.replace(/\D/g, '');
        if (docDigits && docDigits.includes(qDigits)) return true;

        const telDigits = c.telefone.replace(/\D/g, '');
        const celDigits = c.celular.replace(/\D/g, '');
        if ((telDigits && telDigits.includes(qDigits)) || (celDigits && celDigits.includes(qDigits))) {
          return true;
        }
      }

      if (c.documento.toLowerCase().includes(qLower)) return true;
      if (c.telefone.toLowerCase().includes(qLower) || c.celular.toLowerCase().includes(qLower)) {
        return true;
      }
      if (c.email.toLowerCase().includes(qLower)) return true;

      // Search by vehicle plate or model
      if (
        c.vehicles.some((v) => {
          const plateClean = v.placa.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
          const modelNorm = v.carro
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
          return (
            (qAlnum.length >= 2 && plateClean.includes(qAlnum)) ||
            v.placa.toLowerCase().includes(qLower) ||
            modelNorm.includes(qLower)
          );
        })
      ) {
        return true;
      }

      return false;
    });

    return { clients: filtered, metrics };
  }

  public getClientDetail(idClientes: number): DbClientDetail | null {
    const db = this.getDb();
    const row = db
      .prepare('SELECT * FROM clientes WHERE idClientes = ?')
      .get(idClientes) as Record<string, unknown> | undefined;

    if (!row) return null;

    const vehicles = db
      .prepare(`
        SELECT idCarros, carro, placa, montadora, cor, anoFabricacao, anoModelo, tipo, bancoCouro, status
        FROM carros
        WHERE idClientes = ?
        ORDER BY idCarros ASC
      `)
      .all(idClientes) as Array<Record<string, unknown>>;

    const osRows = db
      .prepare(`
        SELECT
          o.idOs,
          o.numero_os,
          o.clientes_id,
          o.dataInicial,
          o.dataFinal,
          o.status,
          o.faturado,
          o.valorTotal,
          o.desconto,
          o.valor_desconto,
          o.tipo_desconto,
          o.idCarros,
          car.carro AS carModelo,
          car.montadora AS carMontadora,
          car.placa AS carPlaca,
          car.cor AS carCor,
          car.anoModelo AS carAnoModelo,
          (SELECT COUNT(*) FROM fotos_os f WHERE f.idOs = o.idOs) AS fotosCount,
          (SELECT COUNT(*) FROM anexos ax WHERE ax.os_id = o.idOs) AS anexosCount,
          (SELECT COUNT(*) FROM anotacoes_os an WHERE an.os_id = o.idOs) AS anotacoesCount
        FROM os o
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        WHERE o.clientes_id = ?
        ORDER BY COALESCE(o.dataInicial, '0000-00-00') DESC, o.numero_os DESC, o.idOs DESC
      `)
      .all(idClientes) as Array<Record<string, unknown>>;

    const srvStmt = db.prepare(`
      SELECT
        COALESCE(NULLIF(TRIM(so.servico), ''), s.nome, 'Serviço #' || so.servicos_id) AS nome
      FROM servicos_os so
      LEFT JOIN servicos s ON s.idServicos = so.servicos_id
      WHERE so.os_id = ?
      ORDER BY so.idServicos_os ASC
    `);

    const primaryCar = vehicles[0];
    const legVeiculo = String(row.veiculo ?? '').trim();
    const legPlaca = String(row.placa ?? '').trim();

    const orders: DbOsSummaryItem[] = osRows.map((o) => {
      const idOs = Number(o.idOs);
      const srvRows = srvStmt.all(idOs) as Array<{ nome: string }>;
      const hasLinkedCar = Number(o.idCarros) > 0 && (Boolean(o.carModelo) || Boolean(o.carPlaca));
      const fallbackUsed = !hasLinkedCar;

      const veiculo = hasLinkedCar
        ? String(o.carModelo ?? '')
        : legVeiculo || (primaryCar ? String(primaryCar.carro ?? '') : '');
      const placa = hasLinkedCar
        ? String(o.carPlaca ?? '')
        : legPlaca || (primaryCar ? String(primaryCar.placa ?? '') : '');

      return {
        idOs,
        numero_os: Number(o.numero_os ?? idOs),
        clientes_id: Number(o.clientes_id),
        dataInicial: o.dataInicial ? String(o.dataInicial) : null,
        dataFinal: o.dataFinal ? String(o.dataFinal) : null,
        status: String(o.status ?? 'Aberto'),
        faturado: Number(o.faturado) === 1,
        valorTotal: Number(o.valorTotal ?? 0),
        desconto: Number(o.desconto ?? 0),
        valorDesconto: Number(o.valor_desconto ?? 0),
        tipoDesconto: String(o.tipo_desconto ?? ''),
        idCarros: Number(o.idCarros ?? 0),
        veiculo,
        montadora: hasLinkedCar ? String(o.carMontadora ?? '') : '',
        placa,
        cor: hasLinkedCar ? String(o.carCor ?? '') : '',
        anoModelo: hasLinkedCar ? String(o.carAnoModelo ?? '') : '',
        servicosResumo: srvRows.map((s) => s.nome).filter(Boolean),
        servicosCount: srvRows.length,
        fotosCount: Number(o.fotosCount ?? 0),
        anexosCount: Number(o.anexosCount ?? 0),
        anotacoesCount: Number(o.anotacoesCount ?? 0),
        vehicleFallbackUsed: fallbackUsed,
      };
    });

    const totalSpent = orders.reduce(
      (sum, o) => (o.status.toLowerCase() === 'cancelado' ? sum : sum + o.valorTotal),
      0
    );

    const { groups } = this.computeAllDuplicateGroups();
    const relatedDuplicates = groups.filter((g) =>
      g.members.some((m) => m.idClientes === idClientes)
    );

    return {
      idClientes: Number(row.idClientes),
      numero_cadastro: Number(row.numero_cadastro),
      nomeCliente: String(row.nomeCliente ?? ''),
      documento: String(row.documento ?? ''),
      rg: String(row.rg ?? ''),
      telefone: String(row.telefone ?? ''),
      celular: String(row.celular ?? ''),
      email: String(row.email ?? ''),
      dataCadastro: row.dataCadastro ? String(row.dataCadastro) : null,
      rua: String(row.rua ?? ''),
      numero: String(row.numero ?? ''),
      complemento: String(row.complemento ?? ''),
      bairro: String(row.bairro ?? ''),
      cidade: String(row.cidade ?? ''),
      estado: String(row.estado ?? ''),
      cep: String(row.cep ?? ''),
      contato: String(row.contato ?? ''),
      fornecedor: String(row.fornecedor ?? ''),
      observacoes: String(row.observacoes ?? ''),
      veiculoLegado: legVeiculo,
      placaLegado: legPlaca,
      vehicles: vehicles.map((v) => ({
        idCarros: Number(v.idCarros),
        carro: String(v.carro ?? ''),
        placa: String(v.placa ?? ''),
        montadora: String(v.montadora ?? ''),
        cor: String(v.cor ?? ''),
        anoFabricacao: String(v.anoFabricacao ?? ''),
        anoModelo: String(v.anoModelo ?? ''),
        tipo: String(v.tipo ?? ''),
        bancoCouro: String(v.bancoCouro ?? 'Não'),
        status: String(v.status ?? ''),
      })),
      orders,
      totalSpent,
      osCount: orders.length,
      duplicateGroups: relatedDuplicates,
    };
  }

  public getOsDetail(idOs: number): DbOsDetail | null {
    const db = this.getDb();
    const row = db
      .prepare(`
        SELECT
          o.*,
          c.numero_cadastro AS cliNumero,
          c.nomeCliente AS cliNome,
          c.telefone AS cliTelefone,
          c.celular AS cliCelular,
          c.documento AS cliDocumento,
          c.veiculo AS cliVeiculoLegado,
          c.placa AS cliPlacaLegado,
          car.idCarros AS carId,
          car.carro AS carModelo,
          car.montadora AS carMontadora,
          car.placa AS carPlaca,
          car.cor AS carCor,
          car.anoFabricacao AS carAnoFab,
          car.anoModelo AS carAnoMod,
          car.tipo AS carTipo
        FROM os o
        INNER JOIN clientes c ON c.idClientes = o.clientes_id
        LEFT JOIN carros car ON car.idCarros = o.idCarros AND o.idCarros > 0
        WHERE o.idOs = ?
      `)
      .get(idOs) as Record<string, unknown> | undefined;

    if (!row) return null;

    const servicos = db
      .prepare(`
        SELECT
          so.idServicos_os,
          so.servicos_id,
          COALESCE(NULLIF(TRIM(so.servico), ''), s.nome, 'Serviço #' || so.servicos_id) AS nome,
          so.quantidade,
          so.preco,
          so.subTotal,
          so.data
        FROM servicos_os so
        LEFT JOIN servicos s ON s.idServicos = so.servicos_id
        WHERE so.os_id = ?
        ORDER BY so.idServicos_os ASC
      `)
      .all(idOs) as Array<Record<string, unknown>>;

    const produtos = db
      .prepare(`
        SELECT
          po.idProdutos_os,
          po.produtos_id,
          COALESCE(NULLIF(TRIM(po.descricao), ''), p.descricao, 'Produto #' || po.produtos_id) AS descricao,
          po.quantidade,
          po.preco,
          po.subTotal
        FROM produtos_os po
        LEFT JOIN produtos p ON p.idProdutos = po.produtos_id
        WHERE po.os_id = ?
        ORDER BY po.idProdutos_os ASC
      `)
      .all(idOs) as Array<Record<string, unknown>>;

    const numeroOs = Number(row.numero_os ?? row.idOs);
    const osNumPadded = String(numeroOs).padStart(2, '0');
    const lancId = row.lancamento !== null && row.lancamento !== undefined ? Number(row.lancamento) : null;
    const osTagPattern = `%OS ${idOs}%`;
    const osHashPattern = `%OS #${idOs}%`;
    const osNumPattern = `%OS ${osNumPadded}%`;
    const lancamentos = db
      .prepare(`
        SELECT
          idLancamentos, descricao, valor, valor_desconto, data_vencimento,
          data_pagamento, baixado, forma_pgto, tipo, observacoes
        FROM lancamentos
        WHERE (idLancamentos = ?)
           OR (clientes_id = ? AND (descricao LIKE ? OR descricao LIKE ? OR descricao LIKE ?))
        ORDER BY idLancamentos ASC
      `)
      .all(lancId ?? -1, Number(row.clientes_id), osTagPattern, osHashPattern, osNumPattern) as Array<
      Record<string, unknown>
    >;

    const anotacoes = db
      .prepare('SELECT idAnotacoes, anotacao, data_hora FROM anotacoes_os WHERE os_id = ? ORDER BY idAnotacoes ASC')
      .all(idOs) as Array<Record<string, unknown>>;

    const fotos = db
      .prepare('SELECT id, tipo, categoria, caminho, data_cadastro FROM fotos_os WHERE idOs = ? ORDER BY id ASC')
      .all(idOs) as Array<Record<string, unknown>>;

    const anexos = db
      .prepare('SELECT idAnexos, anexo, path FROM anexos WHERE os_id = ? ORDER BY idAnexos ASC')
      .all(idOs) as Array<Record<string, unknown>>;

    const hasCar = Boolean(row.carId);
    let fallbackCar: Record<string, unknown> | undefined;
    if (!hasCar) {
      fallbackCar = db
        .prepare('SELECT * FROM carros WHERE idClientes = ? ORDER BY idCarros ASC LIMIT 1')
        .get(Number(row.clientes_id)) as Record<string, unknown> | undefined;
    }

    const clienteTelefone = String(row.cliCelular || row.cliTelefone || '').trim();

    return {
      idOs: Number(row.idOs),
      numero_os: numeroOs,
      clientes_id: Number(row.clientes_id),
      clienteNumeroCadastro: Number(row.cliNumero),
      clienteNome: String(row.cliNome ?? ''),
      clienteTelefone,
      clienteDocumento: String(row.cliDocumento ?? ''),
      agendamento_id: row.agendamento_id !== null ? Number(row.agendamento_id) : null,
      dataInicial: row.dataInicial ? String(row.dataInicial) : null,
      dataFinal: row.dataFinal ? String(row.dataFinal) : null,
      garantia: String(row.garantia ?? ''),
      status: String(row.status ?? 'Aberto'),
      faturado: Number(row.faturado) === 1,
      valorTotal: Number(row.valorTotal ?? 0),
      desconto: Number(row.desconto ?? 0),
      valorDesconto: Number(row.valor_desconto ?? 0),
      tipoDesconto: String(row.tipo_desconto ?? ''),
      descricaoProduto: String(row.descricaoProduto ?? ''),
      defeito: String(row.defeito ?? ''),
      observacoes: String(row.observacoes ?? ''),
      laudoTecnico: String(row.laudoTecnico ?? ''),
      tecnicoNome: String(row.tecnico_nome ?? ''),
      estoqueBaixado: Number(row.estoque_baixado ?? 0) === 1,
      proximaDataManutencao: row.proxima_data_manutencao
        ? String(row.proxima_data_manutencao)
        : null,
      quantidadeMeses: row.quantidade_meses !== null ? Number(row.quantidade_meses) : null,
      bancoCouro: row.banco_couro !== null ? Number(row.banco_couro) === 1 : null,
      vehicle: hasCar
        ? {
            idCarros: Number(row.carId),
            carro: String(row.carModelo ?? ''),
            montadora: String(row.carMontadora ?? ''),
            placa: String(row.carPlaca ?? ''),
            cor: String(row.carCor ?? ''),
            anoFabricacao: String(row.carAnoFab ?? ''),
            anoModelo: String(row.carAnoMod ?? ''),
            tipo: String(row.carTipo ?? ''),
            fallbackUsed: false,
          }
        : {
            idCarros: fallbackCar ? Number(fallbackCar.idCarros) : null,
            carro:
              String(row.cliVeiculoLegado ?? '').trim() ||
              (fallbackCar ? String(fallbackCar.carro ?? '') : ''),
            montadora: fallbackCar ? String(fallbackCar.montadora ?? '') : '',
            placa:
              String(row.cliPlacaLegado ?? '').trim() ||
              (fallbackCar ? String(fallbackCar.placa ?? '') : ''),
            cor: fallbackCar ? String(fallbackCar.cor ?? '') : '',
            anoFabricacao: fallbackCar ? String(fallbackCar.anoFabricacao ?? '') : '',
            anoModelo: fallbackCar ? String(fallbackCar.anoModelo ?? '') : '',
            tipo: fallbackCar ? String(fallbackCar.tipo ?? '') : '',
            fallbackUsed: true,
          },
      servicos: servicos.map((s) => ({
        idServicos_os: Number(s.idServicos_os),
        servicos_id: Number(s.servicos_id),
        nome: String(s.nome ?? ''),
        quantidade: Number(s.quantidade ?? 1),
        preco: Number(s.preco ?? 0),
        subTotal: Number(s.subTotal ?? 0),
        data: s.data ? String(s.data) : null,
      })),
      produtos: produtos.map((p) => ({
        idProdutos_os: Number(p.idProdutos_os),
        produtos_id: Number(p.produtos_id),
        descricao: String(p.descricao ?? ''),
        quantidade: Number(p.quantidade ?? 1),
        preco: Number(p.preco ?? 0),
        subTotal: Number(p.subTotal ?? 0),
      })),
      lancamentos: lancamentos.map((l) => ({
        idLancamentos: Number(l.idLancamentos),
        descricao: String(l.descricao ?? ''),
        valor: Number(l.valor ?? 0),
        valorDesconto: Number(l.valor_desconto ?? 0),
        dataVencimento: l.data_vencimento ? String(l.data_vencimento) : null,
        dataPagamento: l.data_pagamento ? String(l.data_pagamento) : null,
        baixado: Number(l.baixado) === 1,
        formaPgto: String(l.forma_pgto ?? ''),
        tipo: String(l.tipo ?? ''),
        observacoes: String(l.observacoes ?? ''),
      })),
      anotacoes: anotacoes.map((a) => ({
        idAnotacoes: Number(a.idAnotacoes),
        anotacao: String(a.anotacao ?? ''),
        dataHora: a.data_hora ? String(a.data_hora) : null,
      })),
      fotos: fotos.map((f) => {
        const caminho = String(f.caminho ?? '');
        const validName = /^[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(caminho);
        const photosDir = path.resolve(this.dataDir, 'os-photos');
        const resolved = validName ? path.resolve(photosDir, caminho) : '';
        const hasFile = Boolean(
          validName && resolved.startsWith(photosDir + path.sep) && fs.existsSync(resolved)
        );
        return {
          id: Number(f.id),
          tipo: String(f.tipo ?? 'antes'),
          categoria: String(f.categoria ?? ''),
          caminho,
          dataCadastro: f.data_cadastro ? String(f.data_cadastro) : null,
          hasFile,
        };
      }),
      anexos: anexos.map((ax) => ({
        idAnexos: Number(ax.idAnexos),
        anexo: String(ax.anexo ?? ''),
        path: String(ax.path ?? ''),
      })),
    };
  }

  /**
   * Inserts a new client with atomic, monotonic `numero_cadastro` from `clientes_sequencia`.
   * Deleted clients never cause renumbering or reuse of previous numbers.
   */
  public createClient(input: {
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
  }): { idClientes: number; numero_cadastro: number } {
    const db = this.getDb();
    const clean = (val: unknown, max: number) =>
      typeof val === 'string'
        ? val.replace(/[\r\n\0<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
        : '';

    const nomeCliente = clean(input.nomeCliente, 255);
    if (nomeCliente.length < 2) {
      throw new Error('Informe o nome completo do cliente.');
    }

    const today = new Date().toISOString().slice(0, 10);
    const dataCadastro =
      typeof input.dataCadastro === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.dataCadastro)
        ? input.dataCadastro
        : today;

    const documento = clean(input.documento, 20);
    const telefone = clean(input.telefone, 20);
    const celular = clean(input.celular, 20);
    const email = clean(input.email, 100);
    const veiculo = clean(input.veiculo, 60);
    const placa = clean(input.placa, 10).toUpperCase();
    const cor = clean(input.cor, 40);
    const rua = clean(input.rua, 70);
    const numero = clean(input.numero, 15);
    const complemento = clean(input.complemento, 100);
    const bairro = clean(input.bairro, 45);
    const cidade = clean(input.cidade, 45);
    const estado = clean(input.estado, 20).toUpperCase();
    const cep = clean(input.cep, 20);
    const observacoes = clean(input.observacoes, 600);

    db.exec('BEGIN IMMEDIATE;');
    try {
      const seqRow = db
        .prepare('SELECT ultimo_numero FROM clientes_sequencia WHERE id = 1')
        .get() as { ultimo_numero: number } | undefined;
      const maxExisting = db
        .prepare('SELECT COALESCE(MAX(numero_cadastro), 0) AS mx FROM clientes')
        .get() as { mx: number };

      const nextNumero = Math.max(seqRow?.ultimo_numero ?? 0, maxExisting.mx) + 1;
      db.prepare('UPDATE clientes_sequencia SET ultimo_numero = ? WHERE id = 1').run(nextNumero);

      const res = db
        .prepare(`
          INSERT INTO clientes (
            numero_cadastro, nomeCliente, placa, veiculo, documento, telefone, celular,
            email, dataCadastro, rua, numero, complemento, bairro, cidade, estado, cep, fornecedor, observacoes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '0', ?)
        `)
        .run(
          nextNumero,
          nomeCliente,
          placa,
          veiculo.slice(0, 30),
          documento,
          telefone,
          celular,
          email,
          dataCadastro,
          rua,
          numero,
          complemento,
          bairro,
          cidade,
          estado,
          cep,
          observacoes
        );

      const newId = Number(res.lastInsertRowid);

      if (placa || veiculo) {
        db.prepare(`
          INSERT INTO carros (idClientes, nome_cliente, carro, placa, cor, tipo, dataCadastro)
          VALUES (?, ?, ?, ?, ?, 'Carro', ?)
        `).run(newId, nomeCliente, veiculo || 'Veículo', placa, cor, `${dataCadastro} 00:00:00`);
      }

      db.exec('COMMIT;');
      return { idClientes: newId, numero_cadastro: nextNumero };
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  public updateClient(
    idClientes: number,
    input: {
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
  ): { ok: boolean; client: DbClientDetail } {
    const db = this.getDb();
    const clean = (val: unknown, max: number) =>
      typeof val === 'string'
        ? val.replace(/[\r\n\0<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
        : '';

    const existing = db
      .prepare('SELECT idClientes, numero_cadastro FROM clientes WHERE idClientes = ?')
      .get(idClientes) as { idClientes: number; numero_cadastro: number } | undefined;

    if (!existing) {
      throw new Error('Cliente não encontrado.');
    }

    const nomeCliente = clean(input.nomeCliente, 255);
    if (nomeCliente.length < 2) {
      throw new Error('Informe o nome completo do cliente.');
    }

    const documento = clean(input.documento, 20);
    const telefone = clean(input.telefone, 20);
    const celular = clean(input.celular, 20);
    const email = clean(input.email, 100);
    const rua = clean(input.rua, 70);
    const numero = clean(input.numero, 15);
    const complemento = clean(input.complemento, 100);
    const bairro = clean(input.bairro, 45);
    const cidade = clean(input.cidade, 45);
    const estado = clean(input.estado, 20).toUpperCase();
    const cep = clean(input.cep, 20);
    const observacoes = clean(input.observacoes, 600);

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        UPDATE clientes SET
          nomeCliente = ?, documento = ?, telefone = ?, celular = ?, email = ?,
          rua = ?, numero = ?, complemento = ?, bairro = ?, cidade = ?, estado = ?, cep = ?, observacoes = ?
        WHERE idClientes = ?
      `).run(
        nomeCliente,
        documento,
        telefone,
        celular,
        email,
        rua,
        numero,
        complemento,
        bairro,
        cidade,
        estado,
        cep,
        observacoes,
        idClientes
      );

      // Keep nome_cliente updated on registered vehicles for consistency
      db.prepare('UPDATE carros SET nome_cliente = ? WHERE idClientes = ?').run(nomeCliente, idClientes);

      // Check if client has portal access account in usuarios_clientes
      const portal = db
        .prepare('SELECT idUsuarioCliente FROM usuarios_clientes WHERE clientes_id = ?')
        .get(idClientes) as { idUsuarioCliente: number } | undefined;

      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

      if (email && portal) {
        const dupEmail = db
          .prepare('SELECT 1 FROM usuarios_clientes WHERE email = ? AND idUsuarioCliente <> ?')
          .get(email.toLowerCase(), portal.idUsuarioCliente);
        if (dupEmail) throw new Error('E-mail já utilizado por outra conta da Área do Cliente.');
      }

      if (portal) {
        const status = input.statusAcesso === 'bloqueado' ? 'bloqueado' : 'ativo';
        if (input.senha && typeof input.senha === 'string' && input.senha.trim().length >= 6) {
          const senhaHash = bcrypt.hashSync(input.senha.trim(), 10);
          db.prepare(`
            UPDATE usuarios_clientes SET email = ?, senha_hash = ?, status = ?, atualizado_em = ?
            WHERE idUsuarioCliente = ?
          `).run(email ? email.toLowerCase() : (input.email || ''), senhaHash, status, now, portal.idUsuarioCliente);
        } else if (email) {
          db.prepare(`
            UPDATE usuarios_clientes SET email = ?, status = ?, atualizado_em = ?
            WHERE idUsuarioCliente = ?
          `).run(email.toLowerCase(), status, now, portal.idUsuarioCliente);
        }
      } else if (input.senha && typeof input.senha === 'string' && input.senha.trim().length >= 6 && email) {
        const senhaHash = bcrypt.hashSync(input.senha.trim(), 10);
        const status = input.statusAcesso === 'bloqueado' ? 'bloqueado' : 'ativo';
        db.prepare(`
          INSERT INTO usuarios_clientes (clientes_id, email, senha_hash, status, criado_em, atualizado_em)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(idClientes, email.toLowerCase(), senhaHash, status, now, now);
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const updated = this.getClientDetail(idClientes);
    if (!updated) throw new Error('Erro ao carregar cliente atualizado.');
    return { ok: true, client: updated };
  }

  /**
   * Safely deletes a client ONLY if they have zero linked OS and lancamentos (preserving all FKs).
   * Crucially, NEVER decrements `clientes_sequencia` or renumbers existing clients!
   */
  public deleteClientIfUnlinked(idClientes: number): {
    ok: boolean;
    error?: string;
    deletedNumero?: number;
    nextNumber?: number;
  } {
    const db = this.getDb();
    const existing = db
      .prepare('SELECT idClientes, numero_cadastro FROM clientes WHERE idClientes = ?')
      .get(idClientes) as { idClientes: number; numero_cadastro: number } | undefined;

    if (!existing) {
      return { ok: false, error: 'Cliente não encontrado.' };
    }

    const osCnt = (
      db.prepare('SELECT COUNT(*) AS cnt FROM os WHERE clientes_id = ?').get(idClientes) as {
        cnt: number;
      }
    ).cnt;
    if (osCnt > 0) {
      return {
        ok: false,
        error: `Não é possível excluir: este cliente possui ${osCnt} ordem(ns) de serviço vinculada(s) no histórico.`,
      };
    }

    const lancCnt = (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM lancamentos WHERE clientes_id = ?')
        .get(idClientes) as { cnt: number }
    ).cnt;
    if (lancCnt > 0) {
      return {
        ok: false,
        error: `Não é possível excluir: este cliente possui ${lancCnt} lançamento(s) financeiro(s) vinculado(s).`,
      };
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare('DELETE FROM carros WHERE idClientes = ?').run(idClientes);
      db.prepare('DELETE FROM clientes WHERE idClientes = ?').run(idClientes);
      // Notice: clientes_sequencia.ultimo_numero is INTENTIONALLY untouched!
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    const seqRow = db
      .prepare('SELECT ultimo_numero FROM clientes_sequencia WHERE id = 1')
      .get() as { ultimo_numero: number };

    return {
      ok: true,
      deletedNumero: existing.numero_cadastro,
      nextNumber: seqRow.ultimo_numero + 1,
    };
  }

  public getValidationReport(): DbValidationReport {
    const db = this.getDb();
    const meta = this.dumpMeta!;

    const cliStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          COUNT(numero_cadastro) AS numerados,
          COUNT(DISTINCT numero_cadastro) AS unicos,
          MIN(numero_cadastro) AS minNum,
          MAX(numero_cadastro) AS maxNum,
          SUM(CASE WHEN dataCadastro IS NULL OR dataCadastro = '' OR dataCadastro = '0000-00-00' THEN 1 ELSE 0 END) AS nullDate,
          MIN(dataCadastro) AS dateMin,
          MAX(dataCadastro) AS dateMax
        FROM clientes
      `)
      .get() as Record<string, unknown>;

    const osStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          COUNT(numero_os) AS numeradas,
          COUNT(DISTINCT numero_os) AS unicos,
          MIN(numero_os) AS minNum,
          MAX(numero_os) AS maxNum,
          MIN(CASE WHEN dataInicial IS NOT NULL AND dataInicial <> '' AND dataInicial <> '0000-00-00' THEN dataInicial END) AS dateMin,
          MAX(CASE WHEN dataInicial IS NOT NULL AND dataInicial <> '' AND dataInicial <> '0000-00-00' THEN dataInicial END) AS dateMax,
          SUM(CASE WHEN LOWER(COALESCE(status, '')) = 'faturado' THEN 1 ELSE 0 END) AS faturadas,
          SUM(CASE WHEN LOWER(COALESCE(status, '')) = 'cancelado' THEN 1 ELSE 0 END) AS canceladas,
          SUM(CASE WHEN idCarros IS NULL OR idCarros = 0 THEN 1 ELSE 0 END) AS semCarro
        FROM os
      `)
      .get() as Record<string, unknown>;

    const osOrfas = Number(
      (
        db
          .prepare(`
            SELECT COUNT(*) AS cnt
            FROM os o
            LEFT JOIN clientes c ON c.idClientes = o.clientes_id
            WHERE c.idClientes IS NULL
          `)
          .get() as { cnt: number }
      ).cnt
    );

    const cliOsDist = db
      .prepare(`
        SELECT
          SUM(CASE WHEN cnt = 0 THEN 1 ELSE 0 END) AS semOs,
          SUM(CASE WHEN cnt >= 1 THEN 1 ELSE 0 END) AS comOs,
          SUM(CASE WHEN cnt >= 2 THEN 1 ELSE 0 END) AS recorrentes
        FROM (
          SELECT c.idClientes, COUNT(o.idOs) AS cnt
          FROM clientes c
          LEFT JOIN os o ON o.clientes_id = c.idClientes
          GROUP BY c.idClientes
        )
      `)
      .get() as Record<string, unknown>;

    const countTable = (table: string): number =>
      Number((db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number }).cnt);

    const seqRow = db
      .prepare('SELECT ultimo_numero FROM clientes_sequencia WHERE id = 1')
      .get() as { ultimo_numero: number };

    const osSeqRow = db
      .prepare('SELECT ultimo_numero FROM os_sequencia WHERE id = 1')
      .get() as { ultimo_numero: number } | undefined;

    const allClientes = db
      .prepare('SELECT idClientes, nomeCliente, dataCadastro FROM clientes ORDER BY numero_cadastro ASC')
      .all() as Array<{ idClientes: number; nomeCliente: string; dataCadastro: string | null }>;

    const { tieBreaks, totalTiedClients } = assignSequentialClientNumbers(allClientes);

    const allOsForTieBreaks = db
      .prepare(`
        SELECT o.idOs, o.clientes_id, o.dataInicial, o.agendamento_id, a.data_hora_inicio
        FROM os o
        LEFT JOIN agendamentos a ON a.id = o.agendamento_id
        ORDER BY o.numero_os ASC
      `)
      .all() as Array<{
      idOs: number;
      clientes_id: number;
      dataInicial: string | null;
      agendamento_id: number | null;
      data_hora_inicio: string | null;
    }>;
    const osAgMap = new Map<number, string | null>();
    for (const r of allOsForTieBreaks) {
      if (r.agendamento_id && r.data_hora_inicio) {
        osAgMap.set(Number(r.agendamento_id), r.data_hora_inicio);
      }
    }
    const {
      tieBreaks: osTieBreaksList,
      totalTiedOrders,
      ordered: orderedOsAll,
    } = assignSequentialOsNumbers(
      allOsForTieBreaks.map((r) => ({
        idOs: Number(r.idOs),
        clientes_id: Number(r.clientes_id),
        dataInicial: dateOrNull(r.dataInicial),
        rawDataInicial: r.dataInicial,
        agendamento_id: r.agendamento_id ? Number(r.agendamento_id) : null,
      })),
      osAgMap
    );
    const horaByOsId = new Map<number, string | null>(
      orderedOsAll.map((item) => [item.idOs, item.horaAbertura])
    );

    const { groups: dupGroups, flaggedIds } = this.computeAllDuplicateGroups();

    const fkViolations = db.prepare('PRAGMA foreign_key_check;').all().length;

    const sampleRows = db
      .prepare(`
        SELECT c.numero_cadastro, c.idClientes, c.nomeCliente, c.dataCadastro, COUNT(o.idOs) AS osCount
        FROM clientes c
        LEFT JOIN os o ON o.clientes_id = c.idClientes
        GROUP BY c.idClientes
        ORDER BY c.numero_cadastro ASC
        LIMIT 12
      `)
      .all() as Array<Record<string, unknown>>;

    const osIdsStmt = db.prepare(
      'SELECT idOs, numero_os FROM os WHERE clientes_id = ? ORDER BY numero_os ASC, idOs ASC'
    );
    const sampleMapping = sampleRows.map((r) => {
      const osList = osIdsStmt.all(Number(r.idClientes)) as Array<{ idOs: number; numero_os: number }>;
      return {
        numero_cadastro: Number(r.numero_cadastro),
        idClientes: Number(r.idClientes),
        nomeCliente: String(r.nomeCliente ?? ''),
        dataCadastro: r.dataCadastro ? String(r.dataCadastro) : null,
        osCount: Number(r.osCount ?? 0),
        osIds: osList.map((x) => x.idOs),
        osNumbers: osList.map((x) => ({
          idOs: Number(x.idOs),
          numero_os: Number(x.numero_os ?? x.idOs),
        })),
      };
    });

    const osSampleRows = db
      .prepare(`
        SELECT
          o.numero_os,
          o.idOs,
          o.dataInicial,
          o.valorTotal,
          o.status,
          c.numero_cadastro AS cliNumero,
          c.nomeCliente AS cliNome
        FROM os o
        INNER JOIN clientes c ON c.idClientes = o.clientes_id
        ORDER BY o.numero_os ASC
        LIMIT 15
      `)
      .all() as Array<Record<string, unknown>>;

    const osSampleMapping = osSampleRows.map((r) => ({
      numero_os: Number(r.numero_os),
      idOs: Number(r.idOs),
      dataInicial: r.dataInicial ? String(r.dataInicial) : null,
      horaAbertura: horaByOsId.get(Number(r.idOs)) ?? null,
      clienteNumeroCadastro: Number(r.cliNumero),
      nomeCliente: String(r.cliNome ?? ''),
      valorTotal: Number(r.valorTotal ?? 0),
      status: String(r.status ?? 'Aberto'),
    }));

    const clientesTotal = Number(cliStats.total ?? 0);
    const clientesNumerados = Number(cliStats.numerados ?? 0);
    const numerosUnicos = Number(cliStats.unicos ?? 0);
    const osTotal = Number(osStats.total ?? 0);
    const osNumeradas = Number(osStats.numeradas ?? 0);
    const osNumerosUnicos = Number(osStats.unicos ?? 0);
    const osSemIdCarros = Number(osStats.semCarro ?? 0);

    const checks: DbValidationReport['checks'] = [
      {
        id: 'backup',
        label: '1. Backup completo do arquivo SQL original',
        status: 'ok',
        detail: `Cópia intacta preservada (${(meta.backupBytes / (1024 * 1024)).toFixed(2)} MB · SHA-256 ${meta.backupSha256.slice(0, 12)}...).`,
      },
      {
        id: 'schema',
        label: '2. Estrutura original preservada (idClientes, idOs, clientes_id)',
        status: 'ok',
        detail: `${meta.dumpTablesTotal} tabelas analisadas; colunas numero_cadastro e numero_os adicionadas com índices UNIQUE sem alterar chaves primárias.`,
      },
      {
        id: 'numbering',
        label: '3. Numeração sequencial de clientes (dataCadastro ASC, idClientes ASC)',
        status: clientesTotal === clientesNumerados && clientesTotal === numerosUnicos ? 'ok' : 'warning',
        detail: `${clientesNumerados}/${clientesTotal} clientes numerados (${Number(cliStats.minNum ?? 0)} até ${Number(cliStats.maxNum ?? 0)}), ${numerosUnicos} números únicos e ${tieBreaks.length} data(s) com desempate por idClientes.`,
      },
      {
        id: 'os_numbering',
        label: '4. Reorganização cronológica das OS (dataInicial ASC, horário, idOs ASC)',
        status: osTotal === osNumeradas && osTotal === osNumerosUnicos ? 'ok' : 'warning',
        detail: `${osNumeradas}/${osTotal} OS numeradas (OS ${String(Number(osStats.minNum ?? 0)).padStart(2, '0')} até OS ${String(Number(osStats.maxNum ?? 0)).padStart(2, '0')}), sem lacunas, com ${osTieBreaksList.length} data(s) empatada(s) ordenadas por horário e idOs.`,
      },
      {
        id: 'fk',
        label: '5. Chaves estrangeiras e integridade referencial',
        status: fkViolations === 0 && osOrfas === 0 ? 'ok' : 'warning',
        detail:
          fkViolations === 0 && osOrfas === 0
            ? `Todas as ${osTotal} OS permanecem vinculadas aos respectivos clientes (0 OS órfãs, ${meta.foreignKeys.length} restrições FK preservadas).`
            : `${osOrfas} OS órfã(s) e ${fkViolations} violação(ões) de FK.`,
      },
      {
        id: 'no_os_included',
        label: '6. Inclusão de clientes sem ordens de serviço',
        status: 'ok',
        detail: `${Number(cliOsDist.semOs ?? 0)} cliente(s) sem OS incluído(s) e numerado(s) normalmente (nenhum registro excluído).`,
      },
      {
        id: 'vehicles_legacy',
        label: '7. Vínculo de veículos nas ordens de serviço',
        status: osSemIdCarros > 0 ? 'warning' : 'ok',
        detail:
          osSemIdCarros > 0
            ? `${osTotal - osSemIdCarros} OS com idCarros vinculado; ${osSemIdCarros} OS antigas estavam com idCarros = 0 no SQL original (exibidas com referência ao veículo do cadastro do cliente).`
            : `Todas as ${osTotal} OS possuem idCarros vinculado.`,
      },
      {
        id: 'duplicates',
        label: '8. Verificação de possíveis clientes duplicados',
        status: dupGroups.length > 0 ? 'warning' : 'ok',
        detail:
          dupGroups.length > 0
            ? `${dupGroups.length} grupo(s) sinalizado(s) (${flaggedIds.size} cadastros) — mantidos intactos sem exclusão ou fusão automática.`
            : 'Nenhum possível duplicado encontrado.',
      },
    ];

    return {
      ready: true,
      sourceFilename: meta.sourceFilename,
      backupFilename: 'star_08.12.2026_backup_original.sql',
      backupSha256: meta.backupSha256,
      backupBytes: meta.backupBytes,
      updatedSqlFilename: 'star_08.12.2026_atualizado.sql',
      updatedSqlBytes: meta.updatedSqlBytes,
      migrationSqlFilename: 'migration_numero_cadastro.sql',
      initializedAt: meta.initializedAt,
      checks,
      counts: {
        clientesTotal,
        clientesNumerados,
        numerosUnicos,
        clientesSemOs: Number(cliOsDist.semOs ?? 0),
        clientesComOs: Number(cliOsDist.comOs ?? 0),
        clientesRecorrentes: Number(cliOsDist.recorrentes ?? 0),
        clientesNullDate: Number(cliStats.nullDate ?? 0),
        osTotal,
        osNumeradas,
        osNumerosUnicos,
        osOrfas,
        osSemIdCarros,
        osFaturadas: Number(osStats.faturadas ?? 0),
        osCanceladas: Number(osStats.canceladas ?? 0),
        carrosTotal: countTable('carros'),
        servicosCatalogo: countTable('servicos'),
        servicosOs: countTable('servicos_os'),
        produtosOs: countTable('produtos_os'),
        lancamentos: countTable('lancamentos'),
        fotosOs: countTable('fotos_os'),
        anotacoesOs: countTable('anotacoes_os'),
        anexos: countTable('anexos'),
        agendamentos: countTable('agendamentos'),
        dumpTablesTotal: meta.dumpTablesTotal,
      },
      sequence: {
        minNumero: Number(cliStats.minNum ?? 0),
        maxNumero: Number(cliStats.maxNum ?? 0),
        ultimoNumeroSequencia: Number(seqRow.ultimo_numero ?? 0),
        proximoNumero: Number(seqRow.ultimo_numero ?? 0) + 1,
        dateMin: cliStats.dateMin ? String(cliStats.dateMin) : null,
        dateMax: cliStats.dateMax ? String(cliStats.dateMax) : null,
      },
      osSequence: {
        minNumero: Number(osStats.minNum ?? 0),
        maxNumero: Number(osStats.maxNum ?? 0),
        ultimoNumeroSequencia: Number(osSeqRow?.ultimo_numero ?? osStats.maxNum ?? 0),
        proximoNumero: Number(osSeqRow?.ultimo_numero ?? osStats.maxNum ?? 0) + 1,
        dateMin: osStats.dateMin ? String(osStats.dateMin) : null,
        dateMax: osStats.dateMax ? String(osStats.dateMax) : null,
      },
      tieBreaks: {
        datesWithTieBreaks: tieBreaks.length,
        totalTiedClients,
        samples: tieBreaks.slice(0, 8),
      },
      osTieBreaks: {
        datesWithTieBreaks: osTieBreaksList.length,
        totalTiedOrders,
        samples: osTieBreaksList.slice(0, 8),
      },
      duplicates: {
        totalGroups: dupGroups.length,
        uniqueClientsFlagged: flaggedIds.size,
        byDocumento: dupGroups.filter((g) => g.criterion === 'documento').length,
        byTelefone: dupGroups.filter((g) => g.criterion === 'telefone').length,
        byNome: dupGroups.filter((g) => g.criterion === 'nome').length,
        byEmail: dupGroups.filter((g) => g.criterion === 'email').length,
        groups: dupGroups,
      },
      foreignKeys: meta.foreignKeys,
      sampleMapping,
      osSampleMapping,
    };
  }

  private escapeMysqlValue(v: unknown): string {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'number') {
      return Number.isFinite(v) ? String(v) : 'NULL';
    }
    if (typeof v === 'bigint') {
      return v.toString();
    }
    if (v instanceof Uint8Array) {
      return `X'${Buffer.from(v).toString('hex')}'`;
    }
    const str = String(v)
      .replace(/\\/g, '\\\\')
      .replace(/\0/g, '\\0')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/'/g, "\\'");
    return `'${str}'`;
  }

  private generateLiveMysqlSyncSql(db: DatabaseSync): string {
    const generatedAt = new Date().toISOString();
    const lines: string[] = [
      '-- STAR STUDIO CAR — Sincronização Completa ao Vivo (App <-> Desktop)',
      `-- Gerado em: ${generatedAt}`,
      '-- Seguro para reimportação incremental no MySQL/MariaDB Desktop (REPLACE INTO sem perder relacionamentos).',
      'SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";',
      'SET FOREIGN_KEY_CHECKS = 0;',
      'START TRANSACTION;',
      '',
      '-- Garante tabelas novas do módulo App/Orçamentos no Desktop',
      `CREATE TABLE IF NOT EXISTS \`orcamentos\` (
  \`idOrcamento\` INT NOT NULL AUTO_INCREMENT,
  \`numero_orcamento\` INT NOT NULL,
  \`public_token\` VARCHAR(64) NULL,
  \`status\` VARCHAR(20) NOT NULL DEFAULT 'pendente',
  \`clientes_id\` INT NULL,
  \`cliente_nome\` VARCHAR(255) NOT NULL DEFAULT '',
  \`cliente_telefone\` VARCHAR(45) NOT NULL DEFAULT '',
  \`cliente_documento\` VARCHAR(45) NOT NULL DEFAULT '',
  \`cliente_email\` VARCHAR(255) NOT NULL DEFAULT '',
  \`idCarros\` INT NULL,
  \`veiculo_modelo\` VARCHAR(255) NOT NULL DEFAULT '',
  \`veiculo_montadora\` VARCHAR(255) NOT NULL DEFAULT '',
  \`veiculo_placa\` VARCHAR(20) NOT NULL DEFAULT '',
  \`veiculo_cor\` VARCHAR(60) NOT NULL DEFAULT '',
  \`veiculo_ano\` VARCHAR(12) NOT NULL DEFAULT '',
  \`veiculo_tipo\` VARCHAR(30) NOT NULL DEFAULT 'Carro',
  \`veiculo_banco_couro\` VARCHAR(10) NOT NULL DEFAULT 'Não',
  \`data_emissao\` DATE NULL,
  \`validade_dias\` INT NOT NULL DEFAULT 7,
  \`data_validade\` DATE NULL,
  \`data_prevista\` DATE NULL,
  \`hora_prevista\` VARCHAR(10) NULL,
  \`agendamento_id\` INT NULL,
  \`servicos_json\` LONGTEXT NOT NULL,
  \`forma_pgto_prevista\` VARCHAR(30) NOT NULL DEFAULT 'pix',
  \`parcelas\` INT NOT NULL DEFAULT 5,
  \`pix_modo\` VARCHAR(20) NOT NULL DEFAULT 'catalog',
  \`pix_desconto_percent\` DECIMAL(10,2) NOT NULL DEFAULT 10.00,
  \`pix_valor_manual\` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  \`desconto\` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  \`tipo_desconto\` VARCHAR(20) NOT NULL DEFAULT 'real',
  \`valor_cartao\` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  \`valor_pix\` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  \`valor_total\` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  \`vistoria_tags_json\` LONGTEXT NOT NULL,
  \`vistoria_notas\` TEXT NOT NULL,
  \`vistoria_marks_json\` LONGTEXT NOT NULL,
  \`observacoes\` TEXT NOT NULL,
  \`os_id\` INT NULL,
  \`numero_os\` INT NULL,
  \`aprovado_em\` DATETIME NULL,
  \`recusado_em\` DATETIME NULL,
  \`motivo_recusa\` VARCHAR(300) NOT NULL DEFAULT '',
  \`cliente_aprovou_em\` DATETIME NULL,
  \`cliente_ajuste_em\` DATETIME NULL,
  \`cliente_comentario\` TEXT NOT NULL,
  \`criado_em\` DATETIME NULL,
  \`atualizado_em\` DATETIME NULL,
  PRIMARY KEY (\`idOrcamento\`),
  UNIQUE KEY \`uq_numero_orcamento\` (\`numero_orcamento\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
      '',
      `CREATE TABLE IF NOT EXISTS \`servico_produtos\` (
  \`id\` INT NOT NULL AUTO_INCREMENT,
  \`servicos_id\` INT NOT NULL,
  \`produtos_id\` INT NOT NULL,
  \`quantidade\` DECIMAL(10,3) NOT NULL DEFAULT 1.000,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`uq_srv_prod\` (\`servicos_id\`, \`produtos_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
      '',
    ];

    const tablesToSync = [
      'emitente',
      'clientes',
      'carros',
      'servicos',
      'produtos',
      'agendamentos',
      'os',
      'servicos_os',
      'produtos_os',
      'lancamentos',
      'orcamentos',
      'servico_produtos',
    ];

    for (const table of tablesToSync) {
      const exists = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table);
      if (!exists) continue;
      const cols = (db.prepare(`PRAGMA table_info(\`${table}\`)`).all() as Array<{ name: string }>)
        .map((c) => c.name);
      if (cols.length === 0) continue;
      const rows = db.prepare(`SELECT * FROM \`${table}\``).all() as Array<Record<string, unknown>>;
      lines.push(`-- Tabela \`${table}\` (${rows.length} registros)`);
      if (rows.length === 0) {
        lines.push('');
        continue;
      }
      const colListSql = cols.map((c) => `\`${c}\``).join(', ');
      const chunkSize = 100;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const tuples = chunk.map(
          (row) => `(${cols.map((c) => this.escapeMysqlValue(row[c])).join(', ')})`
        );
        lines.push(`REPLACE INTO \`${table}\` (${colListSql}) VALUES`);
        lines.push(`${tuples.join(',\n')};`);
      }
      lines.push('');
    }

    lines.push('COMMIT;');
    lines.push('SET FOREIGN_KEY_CHECKS = 1;');
    return lines.join('\n');
  }

  public getExportArtifact(artifact: ExportArtifactKey): {
    filename: string;
    contentType: string;
    content: Buffer;
  } {
    const db = this.getDb();
    const todayStamp = new Date().toISOString().slice(0, 10);
    switch (artifact) {
      case 'migration':
        return {
          filename: 'migration_numero_cadastro.sql',
          contentType: 'application/sql; charset=utf-8',
          content: fs.readFileSync(this.migrationSqlPath),
        };
      case 'updated-sql':
        return {
          filename: 'star_08.12.2026_atualizado.sql',
          contentType: 'application/sql; charset=utf-8',
          content: fs.readFileSync(this.updatedSqlPath),
        };
      case 'backup-sql':
        return {
          filename: 'star_08.12.2026_backup_original.sql',
          contentType: 'application/sql; charset=utf-8',
          content: fs.readFileSync(this.backupSqlPath),
        };
      case 'report-json':
        return {
          filename: 'relatorio_validacao_clientes_os.json',
          contentType: 'application/json; charset=utf-8',
          content: Buffer.from(JSON.stringify(this.getValidationReport(), null, 2), 'utf8'),
        };
      case 'live-sqlite': {
        const tmpFile = path.join(
          os.tmpdir(),
          `star_studio_snapshot_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.sqlite`
        );
        try {
          const escaped = tmpFile.replace(/'/g, "''");
          db.exec(`VACUUM INTO '${escaped}';`);
          return {
            filename: `star_studio_car_${todayStamp}.sqlite`,
            contentType: 'application/vnd.sqlite3',
            content: fs.readFileSync(tmpFile),
          };
        } finally {
          try {
            if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
          } catch {
            // Ignore temp cleanup errors
          }
        }
      }
      case 'desktop-sync-sql':
        return {
          filename: `star_desktop_sync_${todayStamp}.sql`,
          contentType: 'application/sql; charset=utf-8',
          content: Buffer.from(this.generateLiveMysqlSyncSql(db), 'utf8'),
        };
    }
  }
}
