import { Appointment, DbOsDetail, StudioSettings } from '../types';
import { DbEmitente, DbPublicOrcamentoPayload } from './starModulesApi';
import { buildPixCopyPastePayload, generatePixQrDataUrl } from './pix';
import {
  calculateTotals,
  composeInspectionSentence,
  formatBRL,
  formatDateBR,
  formatTimeBR,
} from './whatsapp';
import { DAMAGE_TYPE_META, VEHICLE_ZONE_LABELS } from '../data/defaults';

function safeFileName(raw: string, fallback: string): string {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

function addDaysIso(isoDate: string, days: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + Math.max(1, Math.min(365, Math.trunc(days || 7))));
  return d.toISOString().slice(0, 10);
}

interface PdfDocInput {
  docKindLabel: string;
  docNumber: string;
  statusLabel?: string;
  issueDate: string;
  validUntil?: string | null;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
  studioName: string;
  studioSubline: string;
  studioAddress: string;
  studioContact: string;
  logoDataUrl?: string;
  customerName: string;
  customerPhone?: string;
  customerDoc?: string;
  vehicleSummary: string;
  vehiclePlate?: string;
  vehicleColor?: string;
  services: Array<{
    nome: string;
    quantidade: number;
    precoCartao: number;
    precoPix: number;
  }>;
  products?: Array<{
    descricao: string;
    quantidade: number;
    subTotal: number;
  }>;
  totalCard: number;
  totalPix: number;
  installments: number;
  discountLabel?: string;
  inspectionText?: string;
  notes?: string;
  signatureDataUrl?: string;
  pixQrDataUrl?: string;
  pixKey?: string;
  mapsUrl?: string;
  closingNote?: string;
  publicLink?: string;
  filename: string;
}

async function renderPdfDocument(input: PdfDocInput) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = 210;
  const pageH = 297;
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 0;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 18) {
      doc.addPage();
      y = 16;
    }
  };

  // Header band
  doc.setFillColor(17, 20, 24);
  doc.rect(0, 0, pageW, 34, 'F');
  doc.setFillColor(184, 115, 20);
  doc.rect(0, 34, pageW, 1.5, 'F');

  let textStartX = margin;
  if (input.logoDataUrl && /^data:image\/(?:png|jpeg|jpg);base64,/i.test(input.logoDataUrl)) {
    try {
      const fmt = input.logoDataUrl.includes('image/jpeg') ? 'JPEG' : 'PNG';
      doc.addImage(input.logoDataUrl, fmt, margin, 5, 24, 24, undefined, 'FAST');
      textStartX = margin + 28;
    } catch {
      // Ignore invalid logo buffer
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text((input.studioName || 'STAR STUDIO CAR').slice(0, 42), textStartX, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(210, 214, 222);
  if (input.studioSubline) doc.text(input.studioSubline.slice(0, 72), textStartX, 17.5);
  if (input.studioAddress) doc.text(input.studioAddress.slice(0, 78), textStartX, 22.5);
  if (input.studioContact) doc.text(input.studioContact.slice(0, 78), textStartX, 27.5);

  // Right badge
  doc.setFillColor(32, 37, 45);
  doc.roundedRect(pageW - margin - 52, 6, 52, 22, 2, 2, 'F');
  doc.setTextColor(245, 194, 107);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(input.docKindLabel.toUpperCase(), pageW - margin - 26, 12, { align: 'center' });
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12);
  doc.text(input.docNumber, pageW - margin - 26, 18.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(200, 206, 216);
  doc.text(
    input.statusLabel || `Emissão: ${formatDateBR(input.issueDate)}`,
    pageW - margin - 26,
    24.2,
    { align: 'center' }
  );

  y = 42;

  // Client & Vehicle side-by-side summary cards
  const boxW = (contentW - 4) / 2;
  doc.setDrawColor(227, 230, 236);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, boxW, 24, 2, 2, 'FD');
  doc.roundedRect(margin + boxW + 4, y, boxW, 24, 2, 2, 'FD');

  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('CLIENTE', margin + 3.5, y + 5.5);
  doc.text('VEÍCULO & DATAS', margin + boxW + 7.5, y + 5.5);

  doc.setTextColor(17, 20, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text((input.customerName || 'Cliente').slice(0, 38), margin + 3.5, y + 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(75, 85, 99);
  doc.text(
    [input.customerPhone ? `Tel: ${input.customerPhone}` : '', input.customerDoc ? `Doc: ${input.customerDoc}` : '']
      .filter(Boolean)
      .join(' · ') || 'Contato não informado',
    margin + 3.5,
    y + 17
  );
  if (input.validUntil) {
    doc.text(`Validade: ${formatDateBR(input.validUntil)}`, margin + 3.5, y + 21.5);
  } else {
    doc.text(`Emissão: ${formatDateBR(input.issueDate)}`, margin + 3.5, y + 21.5);
  }

  doc.setTextColor(17, 20, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text((input.vehicleSummary || 'Veículo a informar').slice(0, 36), margin + boxW + 7.5, y + 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(75, 85, 99);
  doc.text(
    [
      input.vehiclePlate ? `Placa: ${input.vehiclePlate}` : '',
      input.vehicleColor ? `Cor: ${input.vehicleColor}` : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'Placa não informada',
    margin + boxW + 7.5,
    y + 17
  );
  const schedLabel = input.scheduledDate
    ? `Previsto: ${formatDateBR(input.scheduledDate)}${input.scheduledTime ? ` às ${formatTimeBR(input.scheduledTime)}` : ''}`
    : `Data: ${formatDateBR(input.issueDate)}`;
  doc.text(schedLabel, margin + boxW + 7.5, y + 21.5);

  y += 30;

  // Services Table
  doc.setTextColor(17, 20, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('SERVIÇOS SELECIONADOS', margin, y);
  y += 3;

  doc.setFillColor(17, 20, 24);
  doc.rect(margin, y, contentW, 7.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8);
  doc.text('Descrição do serviço', margin + 3, y + 5);
  doc.text('Qtd', margin + contentW - 62, y + 5, { align: 'right' });
  doc.text('Cartão', margin + contentW - 32, y + 5, { align: 'right' });
  doc.text('Pix', margin + contentW - 3, y + 5, { align: 'right' });
  y += 7.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);

  if (input.services.length === 0) {
    doc.setDrawColor(227, 230, 236);
    doc.rect(margin, y, contentW, 9, 'S');
    doc.setTextColor(107, 114, 128);
    doc.text('Nenhum serviço informado.', margin + 3, y + 5.8);
    y += 9;
  } else {
    input.services.forEach((srv, idx) => {
      ensureSpace(10);
      const qty = Math.max(1, Number(srv.quantidade) || 1);
      const lineCard = (Number(srv.precoCartao) || 0) * qty;
      const linePix = (Number(srv.precoPix) || 0) * qty;
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, 7.5, 'F');
      }
      doc.setDrawColor(227, 230, 236);
      doc.line(margin, y + 7.5, margin + contentW, y + 7.5);
      doc.setTextColor(17, 20, 24);
      doc.text(srv.nome.slice(0, 62), margin + 3, y + 5.2);
      doc.text(String(qty), margin + contentW - 62, y + 5.2, { align: 'right' });
      doc.text(formatBRL(lineCard), margin + contentW - 32, y + 5.2, { align: 'right' });
      doc.setTextColor(14, 122, 70);
      doc.setFont('helvetica', 'bold');
      doc.text(formatBRL(linePix), margin + contentW - 3, y + 5.2, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      y += 7.5;
    });
  }

  y += 5;
  ensureSpace(44);

  // Totals & Pix QR block
  const hasQr = Boolean(input.pixQrDataUrl);
  const summaryW = hasQr ? contentW - 42 : contentW;
  const halfSummary = (summaryW - 4) / 2;

  // Card box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(227, 230, 236);
  doc.roundedRect(margin, y, halfSummary, 28, 2, 2, 'FD');
  doc.setTextColor(107, 114, 128);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('CARTÃO DE CRÉDITO', margin + 4, y + 6);
  doc.setTextColor(17, 20, 24);
  doc.setFontSize(13.5);
  doc.text(formatBRL(input.totalCard), margin + 4, y + 14.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(75, 85, 99);
  const inst = Math.max(1, Math.min(12, Math.round(input.installments || 1)));
  doc.text(`Até ${inst}x de ${formatBRL(input.totalCard / inst)}`, margin + 4, y + 21);
  if (input.discountLabel) {
    doc.text(input.discountLabel, margin + 4, y + 25.5);
  }

  // Pix box
  const pixX = margin + halfSummary + 4;
  doc.setFillColor(236, 253, 243);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(pixX, y, halfSummary, 28, 2, 2, 'FD');
  doc.setTextColor(14, 122, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('PAGAMENTO VIA PIX', pixX + 4, y + 6);
  doc.setFontSize(14);
  doc.text(formatBRL(input.totalPix), pixX + 4, y + 14.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const saved = Math.max(0, input.totalCard - input.totalPix);
  doc.text(
    saved > 0 ? `Economia de ${formatBRL(saved)} no Pix` : 'Pagamento à vista via Pix',
    pixX + 4,
    y + 21
  );
  if (input.pixKey) {
    doc.text(`Chave: ${input.pixKey.slice(0, 32)}`, pixX + 4, y + 25.5);
  }

  // Pix QR Code box
  if (hasQr && input.pixQrDataUrl) {
    const qrX = margin + summaryW + 4;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(227, 230, 236);
    doc.roundedRect(qrX, y, 38, 36, 2, 2, 'FD');
    try {
      doc.addImage(input.pixQrDataUrl, 'PNG', qrX + 4, y + 2, 30, 30, undefined, 'FAST');
      doc.setTextColor(75, 85, 99);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.text('PAGUE VIA PIX', qrX + 19, y + 34.2, { align: 'center' });
    } catch {
      // Ignore QR fallback
    }
  }

  y += hasQr ? 41 : 34;

  // Inspection / Technical Notes
  if (input.inspectionText) {
    const lines = doc.splitTextToSize(input.inspectionText, contentW - 8);
    const boxH = Math.max(14, lines.length * 4.5 + 10);
    ensureSpace(boxH + 4);
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(253, 230, 138);
    doc.roundedRect(margin, y, contentW, boxH, 2, 2, 'FD');
    doc.setTextColor(146, 64, 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.text('VISTORIA & OBSERVAÇÕES DO VEÍCULO', margin + 4, y + 5.5);
    doc.setTextColor(68, 64, 60);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(lines, margin + 4, y + 10.5);
    y += boxH + 5;
  }

  if (input.notes) {
    const noteLines = doc.splitTextToSize(input.notes, contentW - 8);
    const boxH = Math.max(12, noteLines.length * 4.3 + 9);
    ensureSpace(boxH + 4);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(227, 230, 236);
    doc.roundedRect(margin, y, contentW, boxH, 2, 2, 'FD');
    doc.setTextColor(75, 85, 99);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('NOTAS ADICIONAIS', margin + 4, y + 5.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(31, 41, 55);
    doc.text(noteLines, margin + 4, y + 10);
    y += boxH + 5;
  }

  if (input.products && input.products.length > 0) {
    ensureSpace(22);
    doc.setTextColor(17, 20, 24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('INSUMOS / PRODUTOS APLICADOS', margin, y + 2);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(75, 85, 99);
    for (const p of input.products.slice(0, 10)) {
      ensureSpace(6);
      doc.text(`• ${p.quantidade}x ${p.descricao}`, margin + 2, y);
      y += 4.5;
    }
    y += 3;
  }

  // Signature block
  if (input.signatureDataUrl && /^data:image\/(?:png|jpeg|jpg);base64,/i.test(input.signatureDataUrl)) {
    ensureSpace(28);
    doc.setDrawColor(209, 213, 219);
    doc.line(margin, y + 18, margin + 80, y + 18);
    try {
      const fmt = input.signatureDataUrl.includes('image/jpeg') ? 'JPEG' : 'PNG';
      doc.addImage(input.signatureDataUrl, fmt, margin + 4, y, 72, 16, undefined, 'FAST');
    } catch {
      // Ignore bad image
    }
    doc.setFontSize(7.5);
    doc.setTextColor(107, 114, 128);
    doc.text('Assinatura do Cliente / Responsável', margin, y + 22);
    y += 26;
  }

  // Footer
  const footerY = pageH - 12;
  doc.setDrawColor(227, 230, 236);
  doc.line(margin, footerY - 3, pageW - margin, footerY - 3);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 128);
  doc.text(
    (input.closingNote || 'Atendimento somente com horário agendado.').slice(0, 88),
    margin,
    footerY + 1
  );
  if (input.publicLink) {
    doc.setTextColor(14, 122, 70);
    doc.text(`Aprovação online: ${input.publicLink}`, margin, footerY + 5);
  } else if (input.mapsUrl) {
    doc.text(`Localização: ${input.mapsUrl.slice(0, 78)}`, margin, footerY + 5);
  }

  doc.save(`${safeFileName(input.filename, 'documento')}.pdf`);
}

export async function exportAppointmentPdf(
  appointment: Appointment,
  settings: StudioSettings,
  options?: { quoteCode?: string; validadeIso?: string | null; publicLink?: string }
) {
  const { totalCard, totalPix, installments } = calculateTotals(appointment);
  const isQuote = appointment.recordType === 'orcamento';
  const docNumber =
    options?.quoteCode ||
    appointment.orderNumber ||
    (isQuote ? 'ORC-NOVO' : 'AGENDAMENTO');

  const pixPayload = settings.pixKey.trim()
    ? buildPixCopyPastePayload({
        pixKey: settings.pixKey,
        pixKeyType: settings.pixKeyType,
        merchantName: settings.studioName || 'STAR STUDIO CAR',
        merchantCity: settings.pixCity || settings.addressCity || 'BRASIL',
        amount: totalPix > 0 ? totalPix : undefined,
        txId: docNumber.replace(/[^A-Za-z0-9]/g, '').slice(0, 20) || 'STARSTUDIO',
      })
    : '';
  const pixQrDataUrl = pixPayload ? await generatePixQrDataUrl(pixPayload, 220) : '';

  let inspectionText = appointment.inspectionNotes.trim();
  if (!inspectionText && appointment.inspectionTags.length > 0) {
    inspectionText = composeInspectionSentence(appointment.inspectionTags);
  }
  if (appointment.inspectionMarks.length > 0) {
    const marksText = appointment.inspectionMarks
      .map((m) => `${VEHICLE_ZONE_LABELS[m.zone]} (${DAMAGE_TYPE_META[m.type].label})`)
      .join(', ');
    inspectionText = [inspectionText, `Avarias mapeadas: ${marksText}.`].filter(Boolean).join('\n');
  }

  const addressParts = [
    settings.addressStreet,
    settings.addressNumber,
    settings.addressNeighborhood,
    settings.addressCity && settings.addressState
      ? `${settings.addressCity}/${settings.addressState}`
      : settings.addressCity,
  ].filter(Boolean);

  const validUntil =
    options?.validadeIso ??
    (isQuote ? addDaysIso(appointment.date, appointment.quoteValidityDays || 7) : null);

  await renderPdfDocument({
    docKindLabel: isQuote ? 'Orçamento' : 'Comprovante / OS',
    docNumber,
    issueDate: appointment.date,
    validUntil,
    scheduledDate: appointment.date,
    scheduledTime: appointment.time,
    studioName: settings.studioName || 'STAR STUDIO CAR',
    studioSubline: [
      settings.studioLegalName,
      settings.studioCnpj ? `CNPJ ${settings.studioCnpj}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    studioAddress: addressParts.join(', '),
    studioContact: [
      settings.studioWhatsapp || settings.studioPhone,
      settings.studioEmail,
    ]
      .filter(Boolean)
      .join(' · '),
    logoDataUrl: settings.logoDataUrl,
    customerName: appointment.customerName,
    customerPhone: appointment.customerPhone,
    vehicleSummary: appointment.vehicleModel,
    vehiclePlate: appointment.vehiclePlate,
    vehicleColor: appointment.vehicleColor,
    services: appointment.services.map((s) => ({
      nome: s.name,
      quantidade: s.quantity ?? 1,
      precoCartao: s.priceCard,
      precoPix: s.pricePix,
    })),
    totalCard,
    totalPix,
    installments,
    discountLabel:
      appointment.discount && appointment.discount > 0
        ? `Desconto: ${appointment.discountType === 'porcento' ? `${appointment.discount}%` : formatBRL(appointment.discount)}`
        : undefined,
    inspectionText,
    notes: appointment.internalNotes,
    signatureDataUrl: appointment.customerSignature,
    pixQrDataUrl,
    pixKey: settings.includePixKeyInMessage ? settings.pixKey : '',
    mapsUrl: settings.mapsUrl,
    closingNote: settings.closingMessage,
    publicLink: options?.publicLink,
    filename: `${docNumber}-${appointment.customerName || 'cliente'}`,
  });
}

export async function exportDbOsPdf(
  os: DbOsDetail,
  settings: StudioSettings,
  emitente?: DbEmitente | null
) {
  const osCode = `OS-${String(os.numero_os).padStart(2, '0')}`;
  const pixPayload = settings.pixKey.trim()
    ? buildPixCopyPastePayload({
        pixKey: settings.pixKey,
        pixKeyType: settings.pixKeyType,
        merchantName: emitente?.nome_fantasia || settings.studioName || 'STAR STUDIO CAR',
        merchantCity: emitente?.cidade || settings.pixCity || 'BRASIL',
        amount: os.valorTotal > 0 ? os.valorTotal : undefined,
        txId: osCode.replace(/[^A-Za-z0-9]/g, ''),
      })
    : '';
  const pixQrDataUrl = pixPayload ? await generatePixQrDataUrl(pixPayload, 220) : '';

  const addressParts = emitente
    ? [emitente.rua, emitente.numero, emitente.bairro, emitente.cidade && emitente.uf ? `${emitente.cidade}/${emitente.uf}` : emitente.cidade].filter(Boolean)
    : [settings.addressStreet, settings.addressNumber, settings.addressNeighborhood, settings.addressCity].filter(Boolean);

  await renderPdfDocument({
    docKindLabel: 'Ordem de Serviço',
    docNumber: osCode,
    statusLabel: `Status: ${os.status}`,
    issueDate: os.dataInicial || new Date().toISOString().slice(0, 10),
    scheduledDate: os.dataInicial,
    studioName: emitente?.nome_fantasia || settings.studioName || 'STAR STUDIO CAR',
    studioSubline: [emitente?.nome || settings.studioLegalName, emitente?.cnpj ? `CNPJ ${emitente.cnpj}` : '']
      .filter(Boolean)
      .join(' · '),
    studioAddress: addressParts.join(', '),
    studioContact: [emitente?.whatsapp || emitente?.telefone || settings.studioWhatsapp, emitente?.email]
      .filter(Boolean)
      .join(' · '),
    logoDataUrl: settings.logoDataUrl,
    customerName: os.clienteNome,
    customerPhone: os.clienteTelefone,
    customerDoc: os.clienteDocumento,
    vehicleSummary: [os.vehicle.montadora, os.vehicle.carro].filter(Boolean).join(' '),
    vehiclePlate: os.vehicle.placa,
    vehicleColor: os.vehicle.cor,
    services: os.servicos.map((s) => ({
      nome: s.nome,
      quantidade: s.quantidade,
      precoCartao: s.preco,
      precoPix: s.preco,
    })),
    products: os.produtos.map((p) => ({
      descricao: p.descricao,
      quantidade: p.quantidade,
      subTotal: p.subTotal,
    })),
    totalCard: os.valorTotal,
    totalPix: os.valorTotal,
    installments: settings.defaultInstallments || 5,
    discountLabel: os.desconto > 0 ? `Desconto aplicado: ${os.tipoDesconto === 'porcento' ? `${os.desconto}%` : formatBRL(os.desconto)}` : undefined,
    inspectionText: [os.defeito, os.laudoTecnico].filter(Boolean).join('\n'),
    notes: os.observacoes,
    pixQrDataUrl,
    pixKey: settings.includePixKeyInMessage ? settings.pixKey : '',
    mapsUrl: emitente?.maps_url || settings.mapsUrl,
    closingNote: os.garantia ? `Garantia: ${os.garantia}` : settings.closingMessage,
    filename: `${osCode}-${os.clienteNome || 'cliente'}`,
  });
}

export async function exportPublicQuotePdf(payload: DbPublicOrcamentoPayload) {
  const { orcamento: q, emitente: e } = payload;
  const orcCode = `ORC-${String(q.numero_orcamento).padStart(2, '0')}`;
  const addressParts = [
    e.rua,
    e.numero,
    e.bairro,
    e.cidade && e.uf ? `${e.cidade}/${e.uf}` : e.cidade,
  ].filter(Boolean);

  await renderPdfDocument({
    docKindLabel: 'Orçamento',
    docNumber: orcCode,
    statusLabel:
      q.status === 'aprovado'
        ? `Aprovado${q.numero_os ? ` · OS ${String(q.numero_os).padStart(2, '0')}` : ''}`
        : q.status === 'recusado'
          ? 'Recusado'
          : `Válido até ${formatDateBR(q.data_validade || q.data_emissao)}`,
    issueDate: q.data_emissao,
    validUntil: q.data_validade,
    scheduledDate: q.data_prevista,
    scheduledTime: q.hora_prevista,
    studioName: e.nome_fantasia || 'STAR STUDIO CAR',
    studioSubline: e.responsavel ? `Responsável: ${e.responsavel}` : '',
    studioAddress: addressParts.join(', '),
    studioContact: [e.whatsapp || e.telefone, e.instagram].filter(Boolean).join(' · '),
    customerName: q.cliente_nome,
    vehicleSummary: [q.veiculo_montadora, q.veiculo_modelo].filter(Boolean).join(' '),
    vehiclePlate: q.veiculo_placa,
    vehicleColor: q.veiculo_cor,
    services: q.servicos.map((s) => ({
      nome: s.nome,
      quantidade: s.quantidade,
      precoCartao: s.precoCartao,
      precoPix: s.precoPix,
    })),
    totalCard: q.valor_cartao,
    totalPix: q.valor_pix,
    installments: q.parcelas || 5,
    inspectionText: q.vistoria_notas || composeInspectionSentence(q.vistoria_tags),
    mapsUrl: e.maps_url,
    closingNote: 'Documento gerado pelo portal de orçamentos STAR STUDIO CAR.',
    filename: `${orcCode}-${q.cliente_nome || 'cliente'}`,
  });
}
