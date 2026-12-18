import { Appointment, StudioService, StudioSettings, VehicleZoneId, DamageType } from '../types';

export const STUDIO_BANNER_PATH = '/src/assets/images/studio_detailing_banner_1796560916743.jpg';

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  studioName: 'STAR STUDIO CAR',
  studioLegalName: '62.972.284 LUIS CARLOS DE LIMA CADEIRA',
  studioCnpj: '62.972.284/0001-35',
  studioIe: '',
  attendantName: 'Luis',
  studioPhone: '(11) 9536-29118',
  studioWhatsapp: '(11) 95362-9118',
  studioEmail: 'starstudiocar@gmail.com',
  studioUrlLogo: '',
  addressCep: '03823-190',
  addressStreet: 'Rua São Félix',
  addressNumber: '230',
  addressComplement: '',
  addressNeighborhood: 'Jardim Nova Tereza',
  addressCity: 'São Paulo',
  addressState: 'SP',
  studioInstagram: 'https://www.instagram.com/starstudiocar/',
  studioFacebook: 'https://www.facebook.com/starstudiocar/',
  studioYoutube: 'https://youtube.com/@starstudiocar',
  studioWebsite: 'https://www.instagram.com/starstudiocar/',
  studioGoogleBusiness: 'https://maps.app.goo.gl/6HyhV8kGEzZPecz18?g_',
  logoDataUrl: '',
  appIconDataUrl: '',
  acceptedPaymentMethods: ['pix', 'credito', 'debito', 'dinheiro'],
  pixKeyType: 'cnpj',
  pixKey: '62.972.284/0001-35',
  pixCity: 'SAO PAULO',
  includePixKeyInMessage: false,
  mapsUrl: 'https://maps.app.goo.gl/6HyhV8kGEzZPecz18?g_',
  defaultInstallments: 5,
  closingMessage: 'Agradecemos pela preferência! Será um prazer cuidar do seu veículo.',
  addressLabel: 'Ver rota no Google Maps',
};

export const PIX_KEY_TYPE_META = {
  cnpj: { label: 'CNPJ', placeholder: '00.000.000/0000-00' },
  cpf: { label: 'CPF', placeholder: '000.000.000-00' },
  celular: { label: 'Celular', placeholder: '(00) 90000-0000' },
  email: { label: 'E-mail', placeholder: 'contato@empresa.com.br' },
  aleatoria: { label: 'Aleatória', placeholder: '00000000-0000-0000-0000-000000000000' },
} as const;

export const DEFAULT_SERVICES: StudioService[] = [
  {
    id: 'srv-lav-p',
    name: 'Lavagem Comercial - P',
    category: 'Lavagem',
    priceCard: 65,
    pricePix: 60,
    durationMin: 40,
    active: true,
  },
  {
    id: 'srv-lav-m',
    name: 'Lavagem Comercial - M',
    category: 'Lavagem',
    priceCard: 70,
    pricePix: 65,
    durationMin: 45,
    active: true,
  },
  {
    id: 'srv-lav-g',
    name: 'Lavagem Comercial - G',
    category: 'Lavagem',
    priceCard: 80,
    pricePix: 75,
    durationMin: 60,
    active: true,
  },
  {
    id: 'srv-lav-det',
    name: 'Lavagem Detalhada',
    category: 'Lavagem',
    priceCard: 219,
    pricePix: 199,
    durationMin: 150,
    active: true,
  },
  {
    id: 'srv-hig-banco',
    name: 'Higienização de Banco',
    category: 'Higienização',
    priceCard: 219,
    pricePix: 199,
    durationMin: 120,
    active: true,
  },
  {
    id: 'srv-hig-int',
    name: 'Higienização Interna',
    category: 'Higienização',
    priceCard: 329,
    pricePix: 299,
    durationMin: 210,
    active: true,
  },
  {
    id: 'srv-pol-enc',
    name: 'Polimento c/ Enceramento',
    category: 'Polimento',
    priceCard: 399,
    pricePix: 359,
    durationMin: 240,
    active: true,
  },
  {
    id: 'srv-pol-enc-g',
    name: 'Polimento c/ Enceramento - G',
    category: 'Polimento',
    priceCard: 489,
    pricePix: 439,
    durationMin: 300,
    active: true,
  },
  {
    id: 'srv-combo-hig-pol',
    name: 'Higienização + Polimento',
    category: 'Combo',
    priceCard: 699,
    pricePix: 639,
    durationMin: 420,
    active: true,
  },
];

export const INSPECTION_PRESETS: string[] = [
  'Riscos na pintura',
  'Amassados',
  'Rodas raladas',
  'Vidro trincado',
  'Para-choque arranhado',
  'Farol opaco',
  'Manchas no estofado',
  'Retrovisor riscado',
  'Sem avarias aparentes',
];

export const BELONGINGS_PRESETS: string[] = [
  'Tapetes',
  'Estepe',
  'Macaco / chave',
  'Manual / doc.',
  'Multimídia / som',
  'Cadeirinha',
  'Tag pedágio',
  'Chave reserva',
];

export const DELIVERY_CHECKLIST_ITEMS: string[] = [
  'Vidros e espelhos limpos',
  'Pintura sem resíduos de cera',
  'Interior aspirado e seco',
  'Rodas e pneus finalizados',
  'Pertences conferidos',
  'Chave entregue ao cliente',
];

export const FUEL_LEVEL_OPTIONS = [
  { value: '', label: 'Não inf.' },
  { value: 'reserva', label: 'Reserva' },
  { value: '1/4', label: '1/4' },
  { value: '1/2', label: '1/2' },
  { value: '3/4', label: '3/4' },
  { value: 'cheio', label: 'Cheio' },
] as const;

export const EXPENSE_CATEGORIES = [
  'Produtos / Insumos',
  'Água / Luz / Aluguel',
  'Comissão / Equipe',
  'Equipamentos',
  'Marketing',
  'Outros',
] as const;

export const VEHICLE_ZONE_LABELS: Record<VehicleZoneId, string> = {
  parachoque_dianteiro: 'Para-choque diant.',
  capo: 'Capô',
  parabrisa: 'Para-brisa',
  teto: 'Teto',
  vidro_traseiro: 'Vidro traseiro',
  porta_malas: 'Porta-malas',
  parachoque_traseiro: 'Para-choque tras.',
  lateral_esquerda: 'Lateral esquerda',
  lateral_direita: 'Lateral direita',
  roda_dianteira_esq: 'Roda diant. esq.',
  roda_dianteira_dir: 'Roda diant. dir.',
  roda_traseira_esq: 'Roda tras. esq.',
  roda_traseira_dir: 'Roda tras. dir.',
};

export const DAMAGE_TYPE_META: Record<
  DamageType,
  { label: string; short: string; color: string; bg: string }
> = {
  risco: { label: 'Risco', short: 'R', color: '#B45309', bg: '#FEF3C7' },
  amassado: { label: 'Amassado', short: 'A', color: '#B91C1C', bg: '#FEE2E2' },
  ralado: { label: 'Ralado', short: 'RL', color: '#4338CA', bg: '#E0E7FF' },
  trincado: { label: 'Trincado', short: 'T', color: '#0F766E', bg: '#CCFBF1' },
};

export const INITIAL_APPOINTMENT: Appointment = {
  id: 'apt-20261206-001',
  recordType: 'agendamento',
  quoteValidityDays: 7,
  orderNumber: 'OS-2026-001',
  customerName: 'LUIS CARLOS DE LIMA CADEIRA',
  customerPhone: '',
  vehicleModel: 'Fox',
  vehicleColor: '',
  vehiclePlate: 'XXX-1215',
  vehicleKm: '',
  fuelLevel: '',
  belongings: [],
  deliveryChecklist: [],
  date: '2026-12-06',
  time: '10:15',
  status: 'confirmado',
  services: DEFAULT_SERVICES.map((s) => ({
    serviceId: s.id,
    name: s.name,
    category: s.category,
    priceCard: s.priceCard,
    pricePix: s.pricePix,
  })),
  installments: 5,
  pixMode: 'catalog',
  pixDiscountPercent: 9.15,
  pixManualValue: 2334,
  paymentStatus: 'pendente',
  paymentMethod: 'pix',
  amountPaid: 0,
  inspectionTags: [
    'Riscos na pintura',
    'Amassados',
    'Rodas raladas',
    'Vidro trincado',
  ],
  inspectionNotes: 'Riscos na pintura, amassados, rodas raladas e vidro trincado.',
  inspectionMarks: [
    { zone: 'capo', type: 'risco' },
    { zone: 'lateral_direita', type: 'amassado' },
    { zone: 'roda_dianteira_dir', type: 'ralado' },
    { zone: 'parabrisa', type: 'trincado' },
  ],
  inspectionPhotos: [],
  customerSignature: '',
  internalNotes: '',
  createdAt: '2026-12-06T09:00:00.000Z',
  updatedAt: '2026-12-06T09:00:00.000Z',
};

export const PAYMENT_STATUS_META = {
  pendente: {
    label: 'Pendente',
    textClass: 'text-[#9A5B13]',
  },
  parcial: {
    label: 'Sinal / Parcial',
    textClass: 'text-[#1E40AF]',
  },
  pago: {
    label: 'Pago',
    textClass: 'text-[#0E7A46]',
  },
} as const;

export const PAYMENT_METHOD_LABELS = {
  pix: 'Pix',
  credito: 'Cartão de crédito',
  debito: 'Cartão de débito',
  dinheiro: 'Dinheiro',
} as const;

export function normalizeAppointment(raw: Partial<Appointment>): Appointment {
  return {
    ...INITIAL_APPOINTMENT,
    ...raw,
    recordType: raw.recordType === 'orcamento' ? 'orcamento' : 'agendamento',
    quoteValidityDays:
      Number.isFinite(Number(raw.quoteValidityDays)) && Number(raw.quoteValidityDays) > 0
        ? Math.round(Number(raw.quoteValidityDays))
        : 7,
    vehicleKm: typeof raw.vehicleKm === 'string' ? raw.vehicleKm : '',
    fuelLevel: raw.fuelLevel ?? '',
    belongings: Array.isArray(raw.belongings) ? raw.belongings : [],
    deliveryChecklist: Array.isArray(raw.deliveryChecklist) ? raw.deliveryChecklist : [],
    services: Array.isArray(raw.services) ? raw.services : [],
    inspectionTags: Array.isArray(raw.inspectionTags) ? raw.inspectionTags : [],
    inspectionMarks: Array.isArray(raw.inspectionMarks) ? raw.inspectionMarks : [],
    inspectionPhotos: Array.isArray(raw.inspectionPhotos) ? raw.inspectionPhotos : [],
    paymentStatus: raw.paymentStatus ?? 'pendente',
    paymentMethod: raw.paymentMethod ?? 'pix',
    amountPaid: Number.isFinite(Number(raw.amountPaid)) ? Number(raw.amountPaid) : 0,
    customerSignature: typeof raw.customerSignature === 'string' ? raw.customerSignature : '',
    internalNotes: typeof raw.internalNotes === 'string' ? raw.internalNotes : '',
  };
}

export const STATUS_META = {
  confirmado: {
    label: 'Confirmado',
    textClass: 'text-[#0E7A46]',
    dotBg: 'bg-[#0E7A46]',
  },
  em_andamento: {
    label: 'Em andamento',
    textClass: 'text-[#9A5B13]',
    dotBg: 'bg-[#9A5B13]',
  },
  concluido: {
    label: 'Concluído',
    textClass: 'text-[#1E40AF]',
    dotBg: 'bg-[#1E40AF]',
  },
  cancelado: {
    label: 'Cancelado',
    textClass: 'text-[#B91C1C]',
    dotBg: 'bg-[#B91C1C]',
  },
} as const;
