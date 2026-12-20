export type ServiceCategory = 'Lavagem' | 'Higienização' | 'Polimento' | 'Combo' | 'Avulso';

export type RecordType = 'agendamento' | 'orcamento';

export type AppointmentStatus = 'confirmado' | 'em_andamento' | 'concluido' | 'cancelado';

export type PixPricingMode = 'catalog' | 'percent' | 'manual';

export type MessageTemplateType = 'confirmacao' | 'lembrete' | 'pronto' | 'orcamento';

export type DamageType = 'risco' | 'amassado' | 'ralado' | 'trincado';

export type FuelLevel = '' | 'reserva' | '1/4' | '1/2' | '3/4' | 'cheio';

export type VehicleZoneId =
  | 'parachoque_dianteiro'
  | 'capo'
  | 'parabrisa'
  | 'teto'
  | 'vidro_traseiro'
  | 'porta_malas'
  | 'parachoque_traseiro'
  | 'lateral_esquerda'
  | 'lateral_direita'
  | 'roda_dianteira_esq'
  | 'roda_dianteira_dir'
  | 'roda_traseira_esq'
  | 'roda_traseira_dir';

export interface ZoneDamageMark {
  zone: VehicleZoneId;
  type: DamageType;
  note?: string;
}

export interface StudioService {
  id: string;
  dbServiceId?: number;
  name: string;
  category: ServiceCategory;
  priceCard: number;
  pricePix: number;
  durationMin: number;
  active: boolean;
}

export interface SelectedServiceItem {
  serviceId: string;
  dbServiceId?: number;
  name: string;
  category: ServiceCategory;
  quantity?: number;
  priceCard: number;
  pricePix: number;
  isCustom?: boolean;
}

export type PaymentStatus = 'pendente' | 'parcial' | 'pago';

export type PaymentMethod = 'pix' | 'credito' | 'debito' | 'dinheiro';

export interface InspectionPhoto {
  id: string;
  label: string;
  stage: 'entrada' | 'saida';
  dataUrl: string;
  createdAt: string;
}

export interface Appointment {
  id: string;
  recordType: RecordType;
  quoteValidityDays: number;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  vehicleModel: string;
  vehicleColor: string;
  vehiclePlate: string;
  vehicleKm: string;
  fuelLevel: FuelLevel;
  belongings: string[];
  deliveryChecklist: string[];
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  status: AppointmentStatus;
  services: SelectedServiceItem[];
  installments: number;
  pixMode: PixPricingMode;
  pixDiscountPercent: number;
  pixManualValue: number;
  discount?: number;
  discountType?: 'real' | 'porcento';
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  inspectionTags: string[];
  inspectionNotes: string;
  inspectionMarks: ZoneDamageMark[];
  inspectionPhotos: InspectionPhoto[];
  customerSignature: string;
  internalNotes: string;
  createdAt: string;
  updatedAt: string;
}

export type ExpenseCategory =
  | 'Produtos / Insumos'
  | 'Água / Luz / Aluguel'
  | 'Comissão / Equipe'
  | 'Equipamentos'
  | 'Marketing'
  | 'Outros';

export interface StudioExpense {
  id: string;
  description: string;
  category: ExpenseCategory;
  date: string; // YYYY-MM-DD
  amount: number;
  createdAt: string;
}

export type PixKeyType = 'celular' | 'cpf' | 'cnpj' | 'email' | 'aleatoria';

export interface StudioSettings {
  studioName: string; // emitente.nome_fantasia
  studioLegalName: string; // emitente.nome (Razão Social)
  studioCnpj: string; // emitente.cnpj
  studioIe: string; // emitente.ie (Inscrição Estadual)
  attendantName: string; // emitente.responsavel
  studioPhone: string; // emitente.telefone
  studioWhatsapp: string; // emitente.whatsapp
  studioEmail: string; // emitente.email
  studioUrlLogo?: string; // emitente.url_logo
  addressCep: string; // emitente.cep
  addressStreet: string; // emitente.rua
  addressNumber: string; // emitente.numero
  addressComplement: string; // emitente.complemento
  addressNeighborhood: string; // emitente.bairro
  addressCity: string; // emitente.cidade
  addressState: string; // emitente.uf
  studioInstagram: string; // emitente.instagram
  studioFacebook: string; // emitente.facebook
  studioYoutube: string; // emitente.youtube
  studioWebsite: string; // emitente.website
  studioGoogleBusiness: string; // emitente.google_business
  logoDataUrl: string;
  appIconDataUrl?: string;
  acceptedPaymentMethods: PaymentMethod[];
  pixKeyType: PixKeyType;
  pixKey: string;
  pixCity: string;
  includePixKeyInMessage: boolean;
  mapsUrl: string; // emitente.maps_url
  defaultInstallments: number;
  closingMessage: string;
  addressLabel: string;
}

export type ActiveView =
  | 'inicio'
  | 'clientes'
  | 'veiculos'
  | 'produtos'
  | 'agendamentos'
  | 'os'
  | 'lancamentos'
  | 'editor'
  | 'agenda'
  | 'financeiro'
  | 'servicos'
  | 'relatorios'
  | 'relatorio-mei'
  | 'area-cliente'
  | 'site-cms'
  | 'configuracoes'
  | 'usuarios';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface UserPermissions {
  inicio: boolean;
  clientes: boolean;
  veiculos: boolean;
  produtos: boolean;
  agendamentos: boolean;
  os: boolean;
  lancamentos: boolean;
  servicos: boolean;
  editor: boolean;
  configuracoes: boolean;
  usuarios: boolean;
  criarEditar: boolean;
  excluir: boolean;
  verFinanceiro: boolean;
  exportarSql: boolean;
}

export interface DbPermissionProfile {
  idPermissao: number;
  nome: string;
  situacao: number;
  data: string | null;
  isAdmin: boolean;
  permissions: UserPermissions;
}

export interface DbUserRecord {
  idUsuarios: number;
  nome: string;
  email: string;
  cpf: string;
  rg: string;
  telefone: string;
  celular: string;
  cep: string;
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  estado: string;
  situacao: number;
  dataCadastro: string | null;
  permissoesId: number;
  perfil: string;
  isAdmin: boolean;
  dataExpiracao: string | null;
  hasCustomPermissions: boolean;
  permissions: UserPermissions;
}

export interface DbClientVehicleTag {
  idCarros: number | null;
  carro: string;
  placa: string;
  cor: string;
}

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
  lastOsNumero?: number | null;
  osIds: number[];
  osNumbers?: Array<{ idOs: number; numero_os: number }>;
  vehicles: DbClientVehicleTag[];
  isPossibleDuplicate: boolean;
}

export interface DbClientsMetrics {
  total: number;
  withOs: number;
  withoutOs: number;
  recurring: number;
  duplicates: number;
  dueForReturn: number;
  totalOs: number;
  totalVehicles: number;
  nextNumber: number;
}

export interface DbDuplicateMember {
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

export interface DbDuplicateGroup {
  id: string;
  criterion: 'documento' | 'telefone' | 'nome' | 'email';
  criterionLabel: string;
  matchKey: string;
  matchDisplay: string;
  members: DbDuplicateMember[];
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
  duplicateGroups: DbDuplicateGroup[];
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
    hasFile?: boolean;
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
    samples: Array<{
      dataCadastro: string;
      count: number;
      clients: Array<{ idClientes: number; numero_cadastro: number; nomeCliente: string }>;
    }>;
  };
  osTieBreaks: {
    datesWithTieBreaks: number;
    totalTiedOrders: number;
    samples: Array<{
      dataInicial: string;
      count: number;
      orders: Array<{
        idOs: number;
        numero_os: number;
        horaAbertura: string | null;
        clientes_id: number;
      }>;
    }>;
  };
  duplicates: {
    totalGroups: number;
    uniqueClientsFlagged: number;
    byDocumento: number;
    byTelefone: number;
    byNome: number;
    byEmail: number;
    groups: DbDuplicateGroup[];
  };
  foreignKeys: Array<{
    table: string;
    constraint: string;
    column: string;
    refTable: string;
    refColumn: string;
  }>;
  sampleMapping: Array<{
    numero_cadastro: number;
    idClientes: number;
    nomeCliente: string;
    dataCadastro: string | null;
    osCount: number;
    osIds: number[];
    osNumbers?: Array<{ idOs: number; numero_os: number }>;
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

