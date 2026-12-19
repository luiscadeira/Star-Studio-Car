import {
  Appointment,
  MessageTemplateType,
  SelectedServiceItem,
  StudioService,
  StudioSettings,
} from '../types';
import { INSPECTION_PRESETS, VEHICLE_ZONE_LABELS, DAMAGE_TYPE_META } from '../data/defaults';

export function formatBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(safe)
    .replace(/\u00A0/g, ' ');
}

export function formatDateBR(isoDate: string): string {
  if (!isoDate || !isoDate.includes('-')) return isoDate || '—';
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
}

export function formatTimeBR(time24: string): string {
  if (!time24) return '—';
  const [h, m] = time24.split(':');
  if (!h) return time24;
  return `${h.padStart(2, '0')}h${(m ?? '00').padStart(2, '0')}`;
}

export function formatPlate(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
  if (cleaned.length <= 3) return cleaned;
  // Standard old format ABC-1234 when 5th char is digit; Mercosul ABC1D23 when 5th char is letter
  const fifth = cleaned[4];
  if (fifth && /[A-Z]/.test(fifth)) {
    return cleaned;
  }
  return `${cleaned.slice(0, 3)}-${cleaned.slice(3)}`;
}

export function formatPhoneBR(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatDuration(totalMin: number): string {
  if (totalMin <= 0) return '0 min';
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}min`;
}

export function calculateTotals(appointment: Appointment) {
  const grossCard = appointment.services.reduce(
    (sum, s) => sum + (Number(s.priceCard) || 0) * Math.max(1, Number(s.quantity) || 1),
    0
  );
  const catalogPix = appointment.services.reduce(
    (sum, s) => sum + (Number(s.pricePix) || 0) * Math.max(1, Number(s.quantity) || 1),
    0
  );

  const rawDiscount = Math.max(0, Number(appointment.discount) || 0);
  const discAmt =
    rawDiscount > 0
      ? appointment.discountType === 'porcento'
        ? Math.min(grossCard, Number(((grossCard * rawDiscount) / 100).toFixed(2)))
        : Math.min(grossCard, rawDiscount)
      : 0;
  const totalCard = Math.max(0, Number((grossCard - discAmt).toFixed(2)));

  let totalPix = Math.max(0, Number((catalogPix - discAmt).toFixed(2)));
  if (appointment.pixMode === 'percent') {
    const pct = Math.min(90, Math.max(0, Number(appointment.pixDiscountPercent) || 0));
    totalPix = Math.max(0, Number((totalCard * (1 - pct / 100)).toFixed(2)));
  } else if (appointment.pixMode === 'manual') {
    totalPix = Math.max(0, Number(appointment.pixManualValue) || 0);
  }

  const pixSavings = Math.max(0, Number((totalCard - totalPix).toFixed(2)));
  const pixSavingsPercent = totalCard > 0 ? (pixSavings / totalCard) * 100 : 0;
  const installments = Math.max(1, Math.min(12, Math.round(Number(appointment.installments) || 1)));
  const installmentValue = totalCard / installments;

  return {
    totalCard,
    totalPix,
    pixSavings,
    pixSavingsPercent,
    installments,
    installmentValue,
  };
}

export function composeInspectionSentence(tags: string[]): string {
  if (tags.length === 0) return '';
  if (tags.includes('Sem avarias aparentes') && tags.length === 1) {
    return 'Sem avarias aparentes no recebimento.';
  }
  const filtered = tags.filter((t) => t !== 'Sem avarias aparentes');
  if (filtered.length === 0) return 'Sem avarias aparentes no recebimento.';
  const normalized = filtered.map((item, idx) => {
    const trimmed = item.trim();
    if (idx === 0) return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
    return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
  });
  if (normalized.length === 1) return `${normalized[0]}.`;
  if (normalized.length === 2) return `${normalized[0]} e ${normalized[1]}.`;
  return `${normalized.slice(0, -1).join(', ')} e ${normalized[normalized.length - 1]}.`;
}

export function buildPublicQuoteLink(token?: string | null): string {
  const clean = String(token || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(clean) || typeof window === 'undefined') return '';
  return `${window.location.origin}/?orcamento=${clean}`;
}

export function buildWhatsAppMessage(
  appointment: Appointment,
  settings: StudioSettings,
  template: MessageTemplateType = 'confirmacao',
  includeZoneDetails = false,
  publicQuoteToken?: string | null
): string {
  const { totalCard, totalPix, installments, installmentValue } = calculateTotals(appointment);
  const name = appointment.customerName.trim() || 'Cliente';
  const studio = settings.studioName.trim() || 'STAR STUDIO CAR';
  const attendant = settings.attendantName.trim() || 'Luis';
  const vehicle = [appointment.vehicleModel.trim() || 'A informar', appointment.vehicleColor.trim()]
    .filter(Boolean)
    .join(' · ');
  const plate = appointment.vehiclePlate.trim() || 'A informar';
  const dateStr = formatDateBR(appointment.date);
  const timeStr = formatTimeBR(appointment.time);
  const publicLink = buildPublicQuoteLink(publicQuoteToken);

  const serviceLines =
    appointment.services.length > 0
      ? appointment.services
          .map((s) => {
            const qty = Math.max(1, Number(s.quantity) || 1);
            const lineTotal = (Number(s.priceCard) || 0) * qty;
            return `• ${qty > 1 ? `${qty}x ` : ''}${s.name} — ${formatBRL(lineTotal)}`;
          })
          .join('\n')
      : '• Nenhum serviço selecionado';

  let inspectionText = appointment.inspectionNotes.trim();
  if (!inspectionText && appointment.inspectionTags.length > 0) {
    inspectionText = composeInspectionSentence(appointment.inspectionTags);
  }
  if (!inspectionText) {
    inspectionText = 'Sem avarias registradas.';
  }

  if (includeZoneDetails && appointment.inspectionMarks.length > 0) {
    const details = appointment.inspectionMarks
      .map((m) => `${VEHICLE_ZONE_LABELS[m.zone]}: ${DAMAGE_TYPE_META[m.type].label.toLowerCase()}`)
      .join(' | ');
    inspectionText = `${inspectionText}\nPontos marcados: ${details}.`;
  }

  const pixKeyLines =
    settings.includePixKeyInMessage && settings.pixKey.trim()
      ? ['', `🔑 *Chave Pix:* ${settings.pixKey.trim()}`]
      : [];

  const locationLines = settings.mapsUrl.trim()
    ? ['', '📍 *Nossa localização:*', '', settings.mapsUrl.trim()]
    : [];

  const closing =
    settings.closingMessage.trim() ||
    'Agradecemos pela preferência! Será um prazer cuidar do seu veículo.';

  if (template === 'orcamento') {
    const approvalLines = publicLink
      ? ['', '✅ *Aprove seu orçamento online (1 clique):', publicLink]
      : [];
    const lines = [
      `🚘 *${studio}*`,
      '',
      `Olá, *${name}*! 👋`,
      '',
      '*Segue seu Orçamento:*',
      '',
      `🚗 *Veículo:* ${vehicle}`,
      `🔖 *Placa:* ${plate}`,
      `📅 *Data:* ${dateStr}${appointment.time ? ` às ${timeStr}` : ''}`,
      '',
      '*SERVIÇOS CONTRATADOS:*',
      '',
      serviceLines,
      '',
      `💰 *Valor total:* ${formatBRL(totalCard)}`,
      '',
      `💳 *Cartão:* até ${installments}x de ${formatBRL(installmentValue)}`,
      '',
      `💠 *No Pix:* ${formatBRL(totalPix)}`,
      ...pixKeyLines,
      ...approvalLines,
      '',
      '━━━━━━━━━━━━━━━━━━',
      '',
      '📲 *Atendimento somente com horário agendado.*',
      '',
      'Será um prazer cuidar do seu veículo! 🚗',
      '',
      `*${attendant} – ${studio}*`,
    ];

    return lines.join('\n');
  }

  if (template === 'lembrete') {
    const lines = [
      `Olá, *${name}*! 👋`,
      '',
      `Passando para lembrar do seu agendamento na *${studio}*! 📅`,
      '',
      `🚗 *Veículo:* ${vehicle}`,
      `🔖 *Placa:* ${plate}`,
      '',
      `📅 *Data:* ${dateStr}`,
      `⏰ *Horário:* ${timeStr}`,
      '',
      '🛠️ *SERVIÇOS AGENDADOS:*',
      '',
      serviceLines,
      '',
      `💰 *Valor total:* ${formatBRL(totalCard)}`,
      '',
      `💳 *Cartão de crédito:* até ${installments}x de ${formatBRL(installmentValue)}`,
      '',
      `💠 *Pix:* ${formatBRL(totalPix)}`,
      ...pixKeyLines,
      ...locationLines,
      '',
      'Qualquer imprevisto, é só nos avisar por aqui. Te esperamos!',
      '',
      `*${attendant} – ${studio}* 🚗`,
    ];

    return lines.join('\n');
  }

  if (template === 'pronto') {
    const lines = [
      `Olá, *${name}*! 👋`,
      '',
      `Seu veículo já está pronto para retirada na *${studio}*! ✨✅`,
      '',
      `🚗 *Veículo:* ${vehicle}`,
      `🔖 *Placa:* ${plate}`,
      '',
      '🛠️ *SERVIÇOS REALIZADOS:*',
      '',
      serviceLines,
      '',
      `💰 *Valor total:* ${formatBRL(totalCard)}`,
      '',
      `💳 *Cartão de crédito:* até ${installments}x de ${formatBRL(installmentValue)}`,
      '',
      `💠 *Pix:* ${formatBRL(totalPix)}`,
      ...pixKeyLines,
      ...locationLines,
      '',
      closing,
      '',
      `*${attendant} – ${studio}* 🚗`,
    ];

    return lines.join('\n');
  }

  // Exact WhatsApp Business confirmation format matching user's template
  const lines = [
    `Olá, *${name}*! 👋`,
    '',
    `Seu agendamento na *${studio}* está confirmado! ✅`,
    '',
    `🚗 *Veículo:* ${vehicle}`,
    `🔖 *Placa:* ${plate}`,
    '',
    `📅 *Data:* ${dateStr}`,
    `⏰ *Horário:* ${timeStr}`,
    '',
    '🛠️ *SERVIÇOS CONTRATADOS:*',
    '',
    serviceLines,
    '',
    `💰 *Valor total:* ${formatBRL(totalCard)}`,
    '',
    `💳 *Cartão de crédito:* até ${installments}x de ${formatBRL(installmentValue)}`,
    '',
    `💠 *Pix:* ${formatBRL(totalPix)}`,
    ...pixKeyLines,
    '',
    '━━━━━━━━━━━━━━━━━━',
    '',
    '⚠️ *Vistoria do veículo:*',
    '',
    inspectionText,
    '',
    '━━━━━━━━━━━━━━━━━━',
    ...locationLines,
    '',
    closing,
    '',
    `*${attendant} – ${studio}* 🚗`,
  ];

  return lines.join('\n');
}

export function buildQuoteFollowUpMessage(params: {
  numeroOrcamento: number;
  customerName: string;
  vehicleModel: string;
  plate?: string;
  validadeIso?: string | null;
  valorTotal: number;
  publicToken?: string | null;
  settings: StudioSettings;
}): string {
  const studio = params.settings.studioName.trim() || 'STAR STUDIO CAR';
  const attendant = params.settings.attendantName.trim() || 'Luis';
  const firstName = params.customerName.trim().split(/\s+/)[0] || 'Cliente';
  const orcCode = `ORC-${String(params.numeroOrcamento).padStart(2, '0')}`;
  const veh = [params.vehicleModel.trim() || 'seu veículo', params.plate?.trim()]
    .filter(Boolean)
    .join(' · ');
  const valStr = params.validadeIso ? formatDateBR(params.validadeIso) : '';
  const link = buildPublicQuoteLink(params.publicToken);

  const lines = [
    `Olá, *${firstName}*! 👋`,
    '',
    `Passando para acompanhar o seu orçamento *${orcCode}* (${veh}) na *${studio}*.`,
    valStr ? `📅 *Validade:* ${valStr}` : '',
    `💰 *Valor previsto:* ${formatBRL(params.valorTotal)}`,
    '',
    link
      ? `Você pode revisar e aprovar com 1 clique pelo link abaixo:\n${link}`
      : 'Ficou com alguma dúvida ou gostaria de reservar um horário?',
    '',
    `*${attendant} – ${studio}* 🚗`,
  ].filter((x, i, arr) => !(x === '' && arr[i - 1] === ''));

  return lines.join('\n');
}

export function buildReturnReminderMessage(
  customerName: string,
  vehicleModel: string,
  lastDateIso: string,
  settings: StudioSettings
): string {
  const studio = settings.studioName.trim() || 'STAR STUDIO CAR';
  const attendant = settings.attendantName.trim() || 'Luis';
  const firstName = customerName.trim().split(/\s+/)[0] || 'Cliente';
  const vehicle = vehicleModel.trim() || 'seu veículo';
  const datePart = lastDateIso ? ` (última visita em ${formatDateBR(lastDateIso)})` : '';

  const lines = [
    `Olá, *${firstName}*! 👋`,
    '',
    `Tudo bem? Aqui é o *${attendant}*, da *${studio}*.`,
    '',
    `Passando para saber como está o *${vehicle}*${datePart} e lembrar que estamos com horários disponíveis para manutenção e cuidados estéticos! 🚗✨`,
    '',
    'Se quiser agendar uma nova lavagem ou higienização, é só responder por aqui que reservo o melhor horário para você.',
  ];

  if (settings.mapsUrl.trim()) {
    lines.push('', '📍 *Nossa localização:*', '', settings.mapsUrl.trim());
  }

  lines.push('', `*${attendant} – ${studio}* 🚗`);
  return lines.join('\n');
}

export const WHATSAPP_STANDARD_TEMPLATES = [
  { id: 'convite_portal', label: 'Convite de acesso ao portal' },
  { id: 'confirmacao_agendamento', label: 'Confirmação de agendamento' },
  { id: 'envio_orcamento', label: 'Envio de orçamento' },
  { id: 'aprovacao_orcamento', label: 'Aprovação de orçamento' },
  { id: 'servico_concluido', label: 'Serviço concluído' },
  { id: 'solicitacao_avaliacao', label: 'Solicitação de avaliação' },
] as const;

export function buildQuoteApprovedMessage(params: {
  numeroOrcamento: number;
  numeroOs?: number | null;
  customerName: string;
  vehicleModel: string;
  plate?: string;
  valorTotal: number;
  dataPrevistaIso?: string | null;
  horaPrevista?: string | null;
  settings: StudioSettings;
}): string {
  const studio = params.settings.studioName.trim() || 'STAR STUDIO CAR';
  const attendant = params.settings.attendantName.trim() || 'Luis';
  const firstName = params.customerName.trim().split(/\s+/)[0] || 'Cliente';
  const orcCode = `ORC-${String(params.numeroOrcamento).padStart(2, '0')}`;
  const osPart = params.numeroOs ? ` e virou a *OS #${String(params.numeroOs).padStart(2, '0')}*` : '';
  const veh = [params.vehicleModel.trim() || 'seu veículo', params.plate?.trim()]
    .filter(Boolean)
    .join(' · ');
  const scheduleLine = params.dataPrevistaIso
    ? `📅 *Previsão:* ${formatDateBR(params.dataPrevistaIso)}${
        params.horaPrevista ? ` às ${formatTimeBR(params.horaPrevista)}` : ''
      }`
    : '';

  const lines = [
    `Olá, *${firstName}*! 👋`,
    '',
    `Seu orçamento *${orcCode}* foi *aprovado* com sucesso${osPart}! ✅`,
    '',
    `🚗 *Veículo:* ${veh}`,
    scheduleLine,
    `💰 *Valor aprovado:* ${formatBRL(params.valorTotal)}`,
    '',
    'Já estamos preparando tudo para cuidar do seu veículo com o padrão de qualidade da casa.',
  ].filter(Boolean);

  if (params.settings.mapsUrl.trim()) {
    lines.push('', '📍 *Nossa localização:*', params.settings.mapsUrl.trim());
  }

  lines.push('', `*${attendant} – ${studio}* 🚗`);
  return lines.join('\n');
}

export function buildReviewRequestMessage(params: {
  customerName: string;
  vehicleModel?: string;
  settings: StudioSettings;
}): string {
  const studio = params.settings.studioName.trim() || 'STAR STUDIO CAR';
  const attendant = params.settings.attendantName.trim() || 'Luis';
  const firstName = params.customerName.trim().split(/\s+/)[0] || 'Cliente';
  const vehiclePart = params.vehicleModel?.trim() ? ` no seu *${params.vehicleModel.trim()}*` : '';
  const rawReviewLink = (
    params.settings.studioGoogleBusiness ||
    params.settings.mapsUrl ||
    ''
  ).trim();
  const safeReviewLink = /^https?:\/\//i.test(rawReviewLink) ? rawReviewLink : '';

  const lines = [
    `Olá, *${firstName}*! 👋`,
    '',
    `Foi um prazer cuidar do serviço${vehiclePart} aqui na *${studio}*! ✨`,
    '',
    'Sua opinião ajuda muito o nosso trabalho. Poderia deixar uma avaliação rápida sobre o atendimento?',
  ];

  if (safeReviewLink) {
    lines.push('', '⭐ *Avaliar no Google:*', safeReviewLink);
  } else {
    lines.push('', 'Se puder, responda por aqui contando como foi sua experiência!');
  }

  lines.push('', `Muito obrigado pela confiança!`, '', `*${attendant} – ${studio}* 🚗`);
  return lines.join('\n');
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, '');
  const encoded = encodeURIComponent(message);
  if (digits.length >= 10) {
    const withCountry = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
    return `https://wa.me/${withCountry}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function buildPortalWhatsAppInviteMessage(params: {
  clienteNome: string;
  portalUrl: string;
  studioName?: string;
  email?: string;
  senhaInicial?: string;
  hasPortal?: boolean;
}): string {
  const firstName = params.clienteNome.trim().split(/\s+/)[0] || 'Cliente';
  const studio = (params.studioName || '').trim() || 'STAR STUDIO CAR';
  const lines = [
    `Olá, *${firstName}*! 👋`,
    '',
    `Agora você tem acesso à *Área do Cliente da ${studio}* para acompanhar seus veículos, histórico de serviços, fotos do Antes e Depois, orçamentos e agendamentos.`,
    '',
    `🔗 *Acesse por este link:*`,
    params.portalUrl,
  ];

  if (params.hasPortal && params.email && params.senhaInicial) {
    lines.push(
      '',
      '🔐 *Seus dados de primeiro acesso:*',
      `• E-mail: ${params.email}`,
      `• Senha provisória: *${params.senhaInicial}*`,
      '_(Após entrar, você pode alterar sua senha em "Alterar Senha".)_'
    );
  } else if (params.hasPortal && params.email) {
    lines.push(
      '',
      `🔐 *Seu e-mail de acesso:* ${params.email}`,
      'Se ainda não definiu ou esqueceu sua senha, clique em *"Esqueci minha senha"* na tela de login para criar uma nova na hora.'
    );
  } else {
    lines.push(
      '',
      '✅ Para entrar, clique em *"Ainda não sou cliente / Criar minha conta"* e preencha seus dados — seu histórico do estúdio será vinculado automaticamente!'
    );
  }

  lines.push('', `Equipe *${studio}* 🚗✨`);
  return lines.join('\n');
}

export function buildPortalWhatsAppInviteUrl(params: {
  phone?: string;
  clienteNome: string;
  portalUrl: string;
  studioName?: string;
  email?: string;
  senhaInicial?: string;
  hasPortal?: boolean;
}): string {
  const msg = buildPortalWhatsAppInviteMessage(params);
  return buildWhatsAppUrl(params.phone || '', msg);
}

function parseBRLNumber(raw: string): number {
  const normalized = raw
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface ParsedWhatsAppResult {
  customerName?: string;
  vehicleModel?: string;
  vehiclePlate?: string;
  date?: string;
  time?: string;
  services?: SelectedServiceItem[];
  installments?: number;
  pixValue?: number;
  inspectionNotes?: string;
  inspectionTags?: string[];
  mapsUrl?: string;
  matchedFields: number;
}

/**
 * Parses a pasted STAR STUDIO CAR WhatsApp confirmation message (even single-line concatenated text)
 * into structured appointment fields.
 */
export function parseWhatsAppMessage(
  rawText: string,
  catalog: StudioService[]
): ParsedWhatsAppResult {
  const text = rawText.trim().replace(/\*([^*\n]+)\*/g, '$1');
  const result: ParsedWhatsAppResult = { matchedFields: 0 };
  if (!text) return result;

  // Customer name: Olá, NAME!
  const nameMatch = text.match(/Ol[aá],\s*([^!\n👋]+)/i);
  if (nameMatch?.[1]) {
    result.customerName = nameMatch[1].trim();
    result.matchedFields++;
  }

  // Vehicle: Veículo: MODEL (stops before Placa: or newline or emoji)
  const vehicleMatch = text.match(/Ve[ií]culo:\s*(.+?)(?=\s*(?:🔖|Placa:|📅|\n|$))/i);
  if (vehicleMatch?.[1]) {
    result.vehicleModel = vehicleMatch[1].trim();
    result.matchedFields++;
  }

  // Plate: Placa: XXX-1215
  const plateMatch = text.match(/Placa:\s*([A-Za-z0-9-]{6,9})/i);
  if (plateMatch?.[1]) {
    result.vehiclePlate = formatPlate(plateMatch[1].trim());
    result.matchedFields++;
  }

  // Date: Data: DD/MM/YYYY
  const dateMatch = text.match(/Data:\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  if (dateMatch) {
    result.date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
    result.matchedFields++;
  }

  // Time: Horário: 10h15 or 10:15
  const timeMatch = text.match(/Hor[aá]rio:\s*(\d{1,2})[h:](\d{2})/i);
  if (timeMatch) {
    result.time = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
    result.matchedFields++;
  }

  // Services: • Name — R$ 65,00 (works even when bullets aren't separated by newlines)
  const serviceRegex = /[•*-]\s*([^•\n💰━]+?)\s*[—–-]\s*R\$\s*([\d.]+,\d{2})/g;
  const parsedServices: SelectedServiceItem[] = [];
  let match: RegExpExecArray | null;
  while ((match = serviceRegex.exec(text)) !== null) {
    const rawName = match[1].trim();
    const priceCard = parseBRLNumber(match[2]);
    if (!rawName || priceCard <= 0) continue;

    const existing = catalog.find(
      (s) => s.name.toLowerCase() === rawName.toLowerCase()
    );
    if (existing) {
      parsedServices.push({
        serviceId: existing.id,
        name: existing.name,
        category: existing.category,
        priceCard,
        pricePix:
          existing.priceCard === priceCard
            ? existing.pricePix
            : Math.round(priceCard * 0.9),
      });
    } else {
      parsedServices.push({
        serviceId: `custom-${Date.now()}-${parsedServices.length}`,
        name: rawName,
        category: 'Avulso',
        priceCard,
        pricePix: Number((priceCard * 0.9).toFixed(2)),
        isCustom: true,
      });
    }
  }
  if (parsedServices.length > 0) {
    result.services = parsedServices;
    result.matchedFields++;
  }

  // Installments: até 5x de R$ 513,80
  const instMatch = text.match(/at[eé]\s*(\d{1,2})x/i);
  if (instMatch?.[1]) {
    const n = Number.parseInt(instMatch[1], 10);
    if (n >= 1 && n <= 12) {
      result.installments = n;
      result.matchedFields++;
    }
  }

  // Pix: Pix: R$ 2.334,00
  const pixMatch = text.match(/Pix:\s*R\$\s*([\d.]+,\d{2})/i);
  if (pixMatch?.[1]) {
    result.pixValue = parseBRLNumber(pixMatch[1]);
    result.matchedFields++;
  }

  // Inspection notes: Vistoria do veículo: ... (before divider, 📍, Nossa localização, or Agradecemos)
  const inspMatch = text.match(
    /Vistoria do ve[ií]culo:\s*(.+?)(?=\s*(?:━+|📍|Nossa localiza[cç][aã]o:|Agradecemos|$))/is
  );
  if (inspMatch?.[1]) {
    const notes = inspMatch[1].trim();
    result.inspectionNotes = notes;
    const lower = notes.toLowerCase();
    result.inspectionTags = INSPECTION_PRESETS.filter((preset) =>
      lower.includes(preset.toLowerCase())
    );
    result.matchedFields++;
  }

  // Google Maps link
  const mapsMatch = text.match(
    /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps)[^\s\n]*/i
  );
  if (mapsMatch?.[0]) {
    // Strip trailing concatenated Portuguese greeting if pasted without newline (e.g. ...Xp58Agradecemos)
    const cleanedUrl = mapsMatch[0].replace(/(?:Agradecemos|Obrigado|Luis\s*[–-]).*$/i, '').trim();
    result.mapsUrl = cleanedUrl;
    result.matchedFields++;
  }

  return result;
}
