import { Appointment, StudioSettings } from '../types';
import {
  DAMAGE_TYPE_META,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
  STATUS_META,
  VEHICLE_ZONE_LABELS,
} from '../data/defaults';
import {
  calculateTotals,
  composeInspectionSentence,
  formatBRL,
  formatDateBR,
  formatTimeBR,
} from './whatsapp';
import { buildPixCopyPastePayload, generatePixQrDataUrl } from './pix';
import { formatEmitterAddress } from './brazil';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Generates a razor-sharp 2x PNG image of the Ordem de Serviço / Comprovante
 * ready to share on WhatsApp without external DOM-to-canvas CSS compatibility issues.
 */
export async function exportVoucherAsPng(
  appointment: Appointment,
  settings: StudioSettings
): Promise<void> {
  const totals = calculateTotals(appointment);
  const dueTotal =
    appointment.paymentMethod === 'pix' ? totals.totalPix : totals.totalCard;
  const paidAmount =
    appointment.paymentStatus === 'pago'
      ? dueTotal
      : appointment.paymentStatus === 'parcial'
        ? Math.min(dueTotal, Math.max(0, appointment.amountPaid || 0))
        : 0;
  const remaining = Math.max(0, Number((dueTotal - paidAmount).toFixed(2)));

  const inspectionText =
    appointment.inspectionNotes.trim() ||
    composeInspectionSentence(appointment.inspectionTags) ||
    'Sem avarias registradas no recebimento.';

  const zoneSummary =
    appointment.inspectionMarks.length > 0
      ? appointment.inspectionMarks
          .map(
            (m) =>
              `${VEHICLE_ZONE_LABELS[m.zone]} (${DAMAGE_TYPE_META[m.type].label})`
          )
          .join(' · ')
      : '';

  const pixPayload = settings.pixKey.trim()
    ? buildPixCopyPastePayload({
        pixKey: settings.pixKey,
        pixKeyType: settings.pixKeyType,
        merchantName: settings.studioName,
        merchantCity: settings.pixCity || settings.addressCity || 'BRASIL',
        amount:
          appointment.paymentStatus === 'parcial' && remaining > 0
            ? remaining
            : totals.totalPix,
        txId: appointment.orderNumber,
      })
    : '';

  const logoSrc = settings.logoDataUrl || settings.appIconDataUrl || '';
  const [qrImg, sigImg, logoImg] = await Promise.all([
    pixPayload ? generatePixQrDataUrl(pixPayload, 220).then(loadImage) : Promise.resolve(null),
    appointment.customerSignature ? loadImage(appointment.customerSignature) : Promise.resolve(null),
    logoSrc ? loadImage(logoSrc) : Promise.resolve(null),
  ]);

  const studioNameText = settings.studioName?.trim() || 'STAR STUDIO CAR';
  const legalNameRaw = settings.studioLegalName?.trim() || '';
  const showLegalName =
    Boolean(legalNameRaw) && legalNameRaw.toUpperCase() !== studioNameText.toUpperCase();
  const cnpjText = settings.studioCnpj?.trim() || '';
  const ieText = settings.studioIe?.trim() || '';
  const attendantText = settings.attendantName?.trim() || '';
  const whatsappText = settings.studioWhatsapp?.trim() || '';
  const phoneText = settings.studioPhone?.trim() || '';
  const emailText = settings.studioEmail?.trim() || '';
  const igText = settings.studioInstagram?.trim() || '';
  const emitterAddress = formatEmitterAddress(settings);

  const emitterContactLine = [
    cnpjText ? `CNPJ: ${cnpjText}` : '',
    ieText ? `IE: ${ieText}` : '',
    whatsappText ? `WhatsApp: ${whatsappText}` : '',
    phoneText && phoneText !== whatsappText ? `Tel.: ${phoneText}` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');

  const emitterRespLine = [
    attendantText ? `Resp.: ${attendantText}` : '',
    emailText,
    igText ? `IG ${igText}` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');

  const acceptedPaymentLabels =
    Array.isArray(settings.acceptedPaymentMethods) && settings.acceptedPaymentMethods.length > 0
      ? settings.acceptedPaymentMethods.map((m) => PAYMENT_METHOD_LABELS[m]).join(' · ')
      : '';

  const width = 900;
  const pad = 56;
  const innerW = width - pad * 2;
  const accentBarH = 7;

  const isWideLogo = Boolean(logoImg && logoImg.width > logoImg.height * 1.35);
  const logoBoxW = isWideLogo ? 156 : 128;
  const logoBoxH = 128;
  const badgeW = 166;
  const badgeH = 70;
  const badgeX = width - pad - badgeW;
  const titleX = pad + logoBoxW + 24;
  const titleMaxW = Math.max(240, badgeX - titleX - 20);

  // Measure dynamic height first with an offscreen context
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d')!;

  mctx.font = '800 29px "Plus Jakarta Sans", system-ui, sans-serif';
  const titleLines = wrapText(mctx, studioNameText, titleMaxW).slice(0, 2);

  mctx.font = '500 12.5px "DM Sans", system-ui, sans-serif';
  const legalLines = showLegalName ? wrapText(mctx, legalNameRaw, titleMaxW).slice(0, 1) : [];

  mctx.font = '400 13.5px "IBM Plex Mono", monospace';
  const metaLines: string[] = [];
  if (emitterContactLine) {
    metaLines.push(...wrapText(mctx, emitterContactLine, titleMaxW));
  }
  if (emitterRespLine) {
    mctx.font = '400 13.5px "DM Sans", system-ui, sans-serif';
    metaLines.push(...wrapText(mctx, emitterRespLine, titleMaxW));
  }

  mctx.font = '400 13.5px "DM Sans", system-ui, sans-serif';
  const addrLines = emitterAddress ? wrapText(mctx, emitterAddress, titleMaxW) : [];

  const subtitleText =
    appointment.recordType === 'orcamento'
      ? `Orçamento · Validade de ${appointment.quoteValidityDays || 7} dia(s)`
      : 'Ordem de Serviço';

  const textBlockH =
    titleLines.length * 34 +
    (legalLines.length > 0 ? legalLines.length * 18 + 2 : 0) +
    4 +
    20 + // subtitle
    (metaLines.length > 0 ? 10 + metaLines.length * 20 : 0) +
    (addrLines.length > 0 ? 6 + addrLines.length * 19 : 0);

  const headerH = accentBarH + Math.max(logoBoxH, textBlockH) + 52;

  mctx.font = '400 20px "DM Sans", system-ui, sans-serif';
  const inspLines = wrapText(mctx, inspectionText, innerW);
  mctx.font = '400 16px "DM Sans", system-ui, sans-serif';
  const zoneLines = zoneSummary ? wrapText(mctx, `Pontos: ${zoneSummary}`, innerW) : [];

  const serviceRows = Math.max(1, appointment.services.length);
  let totalH = headerH + 40; // unified dark header + spacing
  totalH += 44 + 148; // client & vehicle grid
  totalH += 42 + 40 + serviceRows * 42 + 24; // services table
  totalH += acceptedPaymentLabels ? 196 : 172; // totals & payment status (+ accepted methods)
  if (qrImg) totalH += 176; // pix QR block
  totalH += 56 + inspLines.length * 28 + (zoneLines.length ? zoneLines.length * 22 + 12 : 0) + 28; // inspection
  if (sigImg) totalH += 140; // digital signature block
  totalH += settings.mapsUrl.trim() ? 66 : 0; // maps link
  totalH += 108; // footer

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalH * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalH);

  // Unified dark header band
  ctx.fillStyle = '#111418';
  ctx.fillRect(0, 0, width, headerH);

  // Subtle bronze top accent line
  ctx.fillStyle = '#D99B4E';
  ctx.fillRect(0, 0, width, accentBarH);

  // Bottom border under dark header
  ctx.fillStyle = '#DCE0E6';
  ctx.fillRect(0, headerH - 1.5, width, 1.5);

  // Large Prominent Studio Logo or Geometric Star mark
  const usableHeaderH = headerH - accentBarH;
  const logoY = accentBarH + Math.round((usableHeaderH - logoBoxH) / 2);

  ctx.save();
  ctx.translate(pad, logoY);
  ctx.fillStyle = '#191E26';
  ctx.beginPath();
  ctx.roundRect(0, 0, logoBoxW, logoBoxH, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (logoImg) {
    const innerPad = 6;
    const availW = logoBoxW - innerPad * 2;
    const availH = logoBoxH - innerPad * 2;
    const ratio = Math.min(availW / logoImg.width, availH / logoImg.height);
    const dw = logoImg.width * ratio;
    const dh = logoImg.height * ratio;
    ctx.beginPath();
    ctx.roundRect(innerPad, innerPad, availW, availH, 11);
    ctx.clip();
    ctx.drawImage(logoImg, (logoBoxW - dw) / 2, (logoBoxH - dh) / 2, dw, dh);
  } else {
    const cx = logoBoxW / 2;
    const cy = logoBoxH / 2;
    const rOuter = 42;
    const rInner = 11.5;
    ctx.fillStyle = '#D99B4E';
    ctx.beginPath();
    ctx.moveTo(cx, cy - rOuter);
    ctx.lineTo(cx + rInner, cy - rInner);
    ctx.lineTo(cx + rOuter, cy);
    ctx.lineTo(cx + rInner, cy + rInner);
    ctx.lineTo(cx, cy + rOuter);
    ctx.lineTo(cx - rInner, cy + rInner);
    ctx.lineTo(cx - rOuter, cy);
    ctx.lineTo(cx - rInner, cy - rInner);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#191E26';
    ctx.beginPath();
    ctx.arc(cx, cy, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Order number & status box on right
  const badgeY = accentBarH + Math.round((usableHeaderH - badgeH) / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#F0C185';
  ctx.font = '700 20px "IBM Plex Mono", monospace';
  ctx.fillText(appointment.orderNumber || 'OS-001', width - pad - 16, badgeY + 30);
  ctx.fillStyle = '#E3E6EC';
  ctx.font = '500 15px "DM Sans", system-ui, sans-serif';
  ctx.fillText(
    appointment.recordType === 'orcamento'
      ? 'Orçamento'
      : STATUS_META[appointment.status].label,
    width - pad - 16,
    badgeY + 53
  );

  // Unified Studio Name + Emitter details right beside the logo (no duplicate band)
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  let ty = accentBarH + Math.round((usableHeaderH - textBlockH) / 2);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 29px "Plus Jakarta Sans", system-ui, sans-serif';
  for (const tLine of titleLines) {
    ctx.fillText(tLine, titleX, ty);
    ty += 34;
  }

  if (legalLines.length > 0) {
    ctx.fillStyle = '#C4CBD6';
    ctx.font = '500 12.5px "DM Sans", system-ui, sans-serif';
    for (const lLine of legalLines) {
      ctx.fillText(lLine, titleX, ty);
      ty += 18;
    }
    ty += 2;
  }

  ty += 4;
  ctx.fillStyle = '#F0C185';
  ctx.font = '600 15px "DM Sans", system-ui, sans-serif';
  ctx.fillText(subtitleText, titleX, ty);
  ty += 20;

  if (metaLines.length > 0) {
    ty += 10;
    ctx.fillStyle = '#E6E9EF';
    for (const mLine of metaLines) {
      const isMono = mLine.includes('CNPJ:') || mLine.includes('WhatsApp:') || mLine.includes('Tel.:');
      ctx.font = isMono
        ? '400 13.5px "IBM Plex Mono", monospace'
        : '400 13.5px "DM Sans", system-ui, sans-serif';
      ctx.fillText(mLine, titleX, ty);
      ty += 20;
    }
  }

  if (addrLines.length > 0) {
    ty += 6;
    ctx.fillStyle = '#C4CBD6';
    ctx.font = '400 13.5px "DM Sans", system-ui, sans-serif';
    for (const aLine of addrLines) {
      ctx.fillText(aLine, titleX, ty);
      ty += 19;
    }
  }
  ctx.restore();
  ctx.textAlign = 'left';

  let y = headerH + 36;

  // Client & vehicle section
  ctx.fillStyle = '#6E7785';
  ctx.font = '500 15px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Cliente', pad, y);
  ctx.fillStyle = '#111418';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(appointment.customerName.trim() || 'Não informado', pad, y + 30);

  if (appointment.customerPhone.trim()) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#525B67';
    ctx.font = '500 17px "IBM Plex Mono", monospace';
    ctx.fillText(appointment.customerPhone, width - pad, y + 29);
    ctx.textAlign = 'left';
  }

  y += 66;
  const colW = innerW / 4;
  const fields: [string, string, boolean][] = [
    [
      'Veículo',
      [appointment.vehicleModel.trim() || '—', appointment.vehicleColor.trim()]
        .filter(Boolean)
        .join(' · '),
      false,
    ],
    ['Placa', appointment.vehiclePlate.trim() || '—', true],
    [
      appointment.recordType === 'orcamento' ? 'Emitido em' : 'Data',
      formatDateBR(appointment.date),
      true,
    ],
    [
      appointment.recordType === 'orcamento' ? 'Validade' : 'Horário',
      appointment.recordType === 'orcamento'
        ? `${appointment.quoteValidityDays || 7} dias`
        : formatTimeBR(appointment.time),
      true,
    ],
  ];

  fields.forEach(([label, val, mono], idx) => {
    const x = pad + colW * idx;
    ctx.fillStyle = '#6E7785';
    ctx.font = '500 14px "DM Sans", system-ui, sans-serif';
    ctx.fillText(label, x, y);
    ctx.fillStyle = '#111418';
    ctx.font = mono
      ? '600 19px "IBM Plex Mono", monospace'
      : '600 19px "DM Sans", system-ui, sans-serif';
    ctx.fillText(val, x, y + 27);
  });

  y += 56;
  ctx.strokeStyle = '#E3E6EC';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();

  // Services table
  y += 38;
  ctx.fillStyle = '#525B67';
  ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Serviços contratados (${appointment.services.length})`, pad, y);
  ctx.textAlign = 'right';
  ctx.fillText('Valor (Cartão)', width - pad, y);
  ctx.textAlign = 'left';

  y += 16;
  ctx.beginPath();
  ctx.moveTo(pad, y);
  ctx.lineTo(width - pad, y);
  ctx.stroke();

  if (appointment.services.length === 0) {
    y += 34;
    ctx.fillStyle = '#6E7785';
    ctx.font = '400 18px "DM Sans", system-ui, sans-serif';
    ctx.fillText('Nenhum serviço selecionado.', pad, y);
    y += 14;
  } else {
    appointment.services.forEach((srv, idx) => {
      y += 32;
      ctx.fillStyle = '#111418';
      ctx.font = '500 18px "DM Sans", system-ui, sans-serif';
      ctx.fillText(srv.name, pad, y);
      ctx.textAlign = 'right';
      ctx.font = '500 18px "IBM Plex Mono", monospace';
      ctx.fillText(formatBRL(srv.priceCard), width - pad, y);
      ctx.textAlign = 'left';

      y += 10;
      if (idx < appointment.services.length - 1) {
        ctx.strokeStyle = '#F0F2F5';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad, y);
        ctx.lineTo(width - pad, y);
        ctx.stroke();
      }
    });
  }

  // Totals band
  y += 22;
  const totalsBoxH = acceptedPaymentLabels ? 170 : 146;
  ctx.fillStyle = '#F7F8FA';
  ctx.beginPath();
  ctx.roundRect(pad, y, innerW, totalsBoxH, 12);
  ctx.fill();
  ctx.strokeStyle = '#E3E6EC';
  ctx.lineWidth = 1;
  ctx.stroke();

  const bx = pad + 26;
  const br = width - pad - 26;

  ctx.fillStyle = '#525B67';
  ctx.font = '500 18px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Valor total', bx, y + 38);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#111418';
  ctx.font = '700 26px "IBM Plex Mono", monospace';
  ctx.fillText(formatBRL(totals.totalCard), br, y + 40);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#525B67';
  ctx.font = '400 16px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Cartão de crédito', bx, y + 70);
  ctx.textAlign = 'right';
  ctx.font = '500 17px "IBM Plex Mono", monospace';
  ctx.fillText(
    `até ${totals.installments}x de ${formatBRL(totals.installmentValue)}`,
    br,
    y + 70
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0E7A46';
  ctx.font = '600 18px "DM Sans", system-ui, sans-serif';
  ctx.fillText('Pagamento via Pix', bx, y + 104);
  ctx.textAlign = 'right';
  ctx.font = '700 24px "IBM Plex Mono", monospace';
  ctx.fillText(formatBRL(totals.totalPix), br, y + 105);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#525B67';
  ctx.font = '500 14px "DM Sans", system-ui, sans-serif';
  const payMeta = PAYMENT_STATUS_META[appointment.paymentStatus];
  const payText =
    appointment.paymentStatus === 'parcial'
      ? `Situação: ${payMeta.label} (${PAYMENT_METHOD_LABELS[appointment.paymentMethod]}) · Pago ${formatBRL(paidAmount)} · Restante ${formatBRL(remaining)}`
      : `Situação: ${payMeta.label} · Forma prevista: ${PAYMENT_METHOD_LABELS[appointment.paymentMethod]}`;
  ctx.fillText(payText, bx, y + 132);

  if (acceptedPaymentLabels) {
    ctx.fillStyle = '#6E7785';
    ctx.font = '400 13.5px "DM Sans", system-ui, sans-serif';
    ctx.fillText(`Aceitamos: ${acceptedPaymentLabels}`, bx, y + 154);
  }

  y += totalsBoxH + 26;

  // Optional Pix QR Code block
  if (qrImg) {
    ctx.strokeStyle = '#E3E6EC';
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(pad, y, innerW, 148, 12);
    ctx.fill();
    ctx.stroke();

    ctx.drawImage(qrImg, pad + 18, y + 14, 120, 120);

    ctx.fillStyle = '#0E7A46';
    ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Pague com QR Code Pix', pad + 158, y + 48);
    ctx.fillStyle = '#111418';
    ctx.font = '500 15px "IBM Plex Mono", monospace';
    ctx.fillText(`Chave: ${settings.pixKey}`, pad + 158, y + 76);
    ctx.fillStyle = '#525B67';
    ctx.font = '400 15px "DM Sans", system-ui, sans-serif';
    const qrAmount =
      appointment.paymentStatus === 'parcial' && remaining > 0
        ? remaining
        : totals.totalPix;
    ctx.fillText(
      `Valor no QR Code: ${formatBRL(qrAmount)}`,
      pad + 158,
      y + 104
    );
    y += 176;
  }

  // Vehicle inspection section
  ctx.fillStyle = '#9A5B13';
  ctx.font = '700 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Vistoria do veículo no recebimento', pad, y + 20);
  y += 48;

  ctx.fillStyle = '#111418';
  ctx.font = '400 20px "DM Sans", system-ui, sans-serif';
  inspLines.forEach((line) => {
    ctx.fillText(line, pad, y);
    y += 28;
  });

  if (zoneLines.length > 0) {
    y += 6;
    ctx.fillStyle = '#525B67';
    ctx.font = '400 16px "DM Sans", system-ui, sans-serif';
    zoneLines.forEach((line) => {
      ctx.fillText(line, pad, y);
      y += 22;
    });
  }

  // Digital Signature if captured
  if (sigImg) {
    y += 24;
    ctx.strokeStyle = '#E3E6EC';
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();

    const sigBoxW = 340;
    const sigBoxH = 72;
    const sigX = pad + (innerW - sigBoxW) / 2;
    ctx.drawImage(sigImg, sigX, y + 12, sigBoxW, sigBoxH);
    ctx.strokeStyle = '#9AA3AF';
    ctx.beginPath();
    ctx.moveTo(sigX, y + 88);
    ctx.lineTo(sigX + sigBoxW, y + 88);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#525B67';
    ctx.font = '500 14px "DM Sans", system-ui, sans-serif';
    ctx.fillText(
      `${appointment.customerName.trim() || 'Cliente'} · Assinatura ciente da vistoria`,
      width / 2,
      y + 109
    );
    ctx.textAlign = 'left';
    y += 126;
  }

  // Maps URL
  if (settings.mapsUrl.trim()) {
    y += 26;
    ctx.strokeStyle = '#E3E6EC';
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();
    ctx.fillStyle = '#525B67';
    ctx.font = '500 15px "DM Sans", system-ui, sans-serif';
    ctx.fillText('Localização do estúdio', pad, y + 36);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9A5B13';
    ctx.font = '500 15px "IBM Plex Mono", monospace';
    ctx.fillText(settings.mapsUrl.trim(), width - pad, y + 36);
    ctx.textAlign = 'left';
    y += 52;
  }

  // Footer message
  y += 38;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#525B67';
  ctx.font = '400 15px "DM Sans", system-ui, sans-serif';
  ctx.fillText(settings.closingMessage, width / 2, y);
  ctx.fillStyle = '#111418';
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(
    `${settings.attendantName || 'Luis'} – ${settings.studioName || 'STAR STUDIO CAR'}`,
    width / 2,
    y + 24
  );

  // Trigger clean download
  const safePlate = (appointment.vehiclePlate || 'OS')
    .replace(/[^A-Za-z0-9-]/g, '')
    .toUpperCase();
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${appointment.orderNumber || 'comprovante'}-${safePlate}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
