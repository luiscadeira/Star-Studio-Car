import { useEffect, useMemo, useState } from 'react';
import { Appointment, StudioSettings } from '../types';
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
  STUDIO_BANNER_PATH,
  STATUS_META,
} from '../data/defaults';
import {
  calculateTotals,
  composeInspectionSentence,
  formatBRL,
  formatDateBR,
  formatTimeBR,
} from '../utils/whatsapp';
import { buildPixCopyPastePayload, generatePixQrDataUrl } from '../utils/pix';
import { formatEmitterAddress } from '../utils/brazil';
import { BrandMark } from './BrandMark';
import { VehicleInspectionDiagram } from './VehicleInspectionDiagram';
import { Copy, ExternalLink } from 'lucide-react';

interface ServiceOrderVoucherProps {
  appointment: Appointment;
  settings: StudioSettings;
  compact?: boolean;
  onCopyPixPayload?: (payload: string) => void;
}

export function ServiceOrderVoucher({
  appointment,
  settings,
  compact = false,
  onCopyPixPayload,
}: ServiceOrderVoucherProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const { totalCard, totalPix, pixSavings, installments, installmentValue } =
    calculateTotals(appointment);
  const statusInfo = STATUS_META[appointment.status];
  const paymentMeta = PAYMENT_STATUS_META[appointment.paymentStatus ?? 'pendente'];
  const paymentMethodLabel =
    PAYMENT_METHOD_LABELS[appointment.paymentMethod ?? 'pix'];

  const targetTotal =
    appointment.paymentMethod === 'pix' ? totalPix : totalCard;
  const paidAmount =
    appointment.paymentStatus === 'pago'
      ? targetTotal
      : appointment.paymentStatus === 'parcial'
        ? Math.min(targetTotal, Math.max(0, Number(appointment.amountPaid) || 0))
        : 0;
  const remaining = Math.max(0, Number((targetTotal - paidAmount).toFixed(2)));

  const qrAmount =
    appointment.paymentStatus === 'parcial' && remaining > 0
      ? remaining
      : totalPix;

  const pixPayload = useMemo(() => {
    if (!settings.pixKey.trim() || appointment.paymentStatus === 'pago') return '';
    return buildPixCopyPastePayload({
      pixKey: settings.pixKey,
      pixKeyType: settings.pixKeyType,
      merchantName: settings.studioName,
      merchantCity: settings.pixCity || settings.addressCity || 'BRASIL',
      amount: qrAmount > 0 ? qrAmount : undefined,
      txId: appointment.orderNumber,
    });
  }, [
    settings.pixKey,
    settings.pixKeyType,
    settings.studioName,
    settings.pixCity,
    settings.addressCity,
    qrAmount,
    appointment.orderNumber,
    appointment.paymentStatus,
  ]);

  const emitterAddress = useMemo(() => formatEmitterAddress(settings), [settings]);
  const legalName = settings.studioLegalName?.trim() || '';
  const showLegalName =
    Boolean(legalName) &&
    legalName.toUpperCase() !== (settings.studioName?.trim() || 'STAR STUDIO CAR').toUpperCase();
  const hasCnpj = Boolean(settings.studioCnpj?.trim());
  const hasIe = Boolean(settings.studioIe?.trim());
  const whatsappText = settings.studioWhatsapp?.trim() || '';
  const phoneText = settings.studioPhone?.trim() || '';
  const hasDistinctPhone = Boolean(phoneText) && phoneText !== whatsappText;
  const hasEmail = Boolean(settings.studioEmail?.trim());
  const hasInstagram = Boolean(settings.studioInstagram?.trim());
  const hasAttendant = Boolean(settings.attendantName?.trim());
  const hasAddress = Boolean(emitterAddress);
  const logoSrc = settings.logoDataUrl || settings.appIconDataUrl || '';
  const acceptedPaymentLabels =
    Array.isArray(settings.acceptedPaymentMethods) && settings.acceptedPaymentMethods.length > 0
      ? settings.acceptedPaymentMethods.map((m) => PAYMENT_METHOD_LABELS[m]).join(' · ')
      : '';

  useEffect(() => {
    let active = true;
    if (!pixPayload) {
      setQrDataUrl('');
      return;
    }
    generatePixQrDataUrl(pixPayload, compact ? 132 : 168)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [pixPayload, compact]);

  const inspectionText =
    appointment.inspectionNotes.trim() ||
    composeInspectionSentence(appointment.inspectionTags) ||
    'Sem avarias registradas no recebimento.';

  const photos = appointment.inspectionPhotos ?? [];

  return (
    <article
      className={`keep-light-surface overflow-hidden rounded-xl border border-[#DCE0E6] bg-white text-[#111418] ${
        compact ? 'text-xs' : 'text-sm'
      }`}
    >
      {/* Unified dark header with prominent logo & full emitter (company) details */}
      <div className="relative overflow-hidden border-b border-[#DCE0E6] bg-[#111418]">
        <div className="h-1.5 w-full bg-[#D99B4E]" aria-hidden="true" />
        <div className="relative">
          {!imgFailed ? (
            <img
              src={STUDIO_BANNER_PATH}
              alt={`Interior do estúdio ${settings.studioName}`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-20"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#171B22] via-[#111418] to-[#2B2115]" />
          )}
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#111418]/94 via-[#111418]/86 to-[#111418]/92"
            aria-hidden="true"
          />
          <div
            className={`relative flex items-center justify-between gap-4 text-white ${
              compact ? 'p-4' : 'px-6 py-5'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-3.5 sm:gap-5">
              <div
                className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-[#191E26] ${
                  compact
                    ? 'h-16 w-16 p-1 sm:h-20 sm:w-20'
                    : 'h-24 w-24 p-1.5 sm:h-28 sm:w-28'
                }`}
              >
                <BrandMark
                  src={logoSrc}
                  alt={`Logotipo ${settings.studioName || 'STAR STUDIO CAR'}`}
                  className="h-full w-full rounded-lg object-contain"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <p
                  className={`font-display leading-tight font-extrabold tracking-tight text-white ${
                    compact ? 'text-base sm:text-lg' : 'text-2xl'
                  }`}
                >
                  {settings.studioName?.trim() || 'STAR STUDIO CAR'}
                </p>
                {showLegalName && (
                  <p
                    className={`truncate font-medium text-white/75 ${
                      compact ? 'text-[9.5px]' : 'text-[11px]'
                    }`}
                  >
                    {legalName}
                  </p>
                )}
                <p
                  className={`font-semibold text-[#F0C185] ${
                    compact ? 'text-[10.5px]' : 'text-xs'
                  }`}
                >
                  {appointment.recordType === 'orcamento'
                    ? `Orçamento · Validade de ${appointment.quoteValidityDays || 7} dia(s)`
                    : 'Ordem de Serviço'}
                </p>

                {(hasCnpj || hasIe || whatsappText || hasDistinctPhone || hasAttendant) && (
                  <div
                    className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5 text-white/90 ${
                      compact ? 'text-[10px]' : 'text-[11.5px]'
                    }`}
                  >
                    {hasCnpj && (
                      <span className="tabular-nums">
                        <span className="text-white/60">CNPJ: </span>
                        <span className="font-mono">{settings.studioCnpj.trim()}</span>
                      </span>
                    )}
                    {hasIe && (
                      <span className="tabular-nums">
                        <span className="text-white/60">IE: </span>
                        <span className="font-mono">{settings.studioIe.trim()}</span>
                      </span>
                    )}
                    {whatsappText && (
                      <span className="tabular-nums">
                        <span className="text-white/60">WhatsApp: </span>
                        <span className="font-mono">{whatsappText}</span>
                      </span>
                    )}
                    {hasDistinctPhone && (
                      <span className="tabular-nums">
                        <span className="text-white/60">Tel.: </span>
                        <span className="font-mono">{phoneText}</span>
                      </span>
                    )}
                    {hasAttendant && (
                      <span>
                        <span className="text-white/60">Resp.: </span>
                        <span>{settings.attendantName.trim()}</span>
                      </span>
                    )}
                  </div>
                )}

                {hasAddress && (
                  <p
                    className={`leading-snug text-white/78 ${
                      compact ? 'text-[9.5px]' : 'text-[11px]'
                    }`}
                  >
                    {emitterAddress}
                  </p>
                )}

                {(hasEmail || hasInstagram) && (
                  <p
                    className={`leading-snug text-white/68 ${
                      compact ? 'text-[9.5px]' : 'text-[10.5px]'
                    }`}
                  >
                    {[
                      hasEmail ? settings.studioEmail.trim() : '',
                      hasInstagram ? `IG ${settings.studioInstagram.trim()}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <div className="shrink-0 rounded-lg border border-white/15 bg-white/8 px-3 py-2 text-right font-mono tabular-nums">
              <p
                className={`font-bold text-[#F0C185] ${
                  compact ? 'text-xs' : 'text-sm'
                }`}
              >
                {appointment.orderNumber || 'OS-001'}
              </p>
              <p className={`text-white/85 ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
                {appointment.recordType === 'orcamento' ? 'Orçamento' : statusInfo.label}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className={compact ? 'space-y-4 p-4' : 'space-y-6 p-6'}>
        {/* Client & Vehicle Info Grid */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-[#E3E6EC] pb-4">
          <div className="col-span-2">
            <p className="text-[11px] text-[#6E7785]">Cliente</p>
            <p className={`font-semibold text-[#111418] ${compact ? 'text-xs' : 'text-sm'}`}>
              {appointment.customerName.trim() || 'Não informado'}
            </p>
            {appointment.customerPhone.trim() && (
              <p className="font-mono text-[11px] text-[#525B67] tabular-nums">
                {appointment.customerPhone}
              </p>
            )}
          </div>

          <div>
            <p className="text-[11px] text-[#6E7785]">Veículo</p>
            <p className="font-medium text-[#111418]">
              {[appointment.vehicleModel.trim() || '—', appointment.vehicleColor.trim()]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>

          <div>
            <p className="text-[11px] text-[#6E7785]">Placa</p>
            <p className="font-mono font-semibold text-[#111418] tabular-nums">
              {appointment.vehiclePlate.trim() || '—'}
            </p>
          </div>

          <div>
            <p className="text-[11px] text-[#6E7785]">
              {appointment.recordType === 'orcamento' ? 'Emitido em' : 'Data'}
            </p>
            <p className="font-mono font-medium text-[#111418] tabular-nums">
              {formatDateBR(appointment.date)}
            </p>
          </div>

          <div>
            <p className="text-[11px] text-[#6E7785]">
              {appointment.recordType === 'orcamento' ? 'Validade' : 'Horário'}
            </p>
            <p className="font-mono font-medium text-[#111418] tabular-nums">
              {appointment.recordType === 'orcamento'
                ? `${appointment.quoteValidityDays || 7} dias`
                : formatTimeBR(appointment.time)}
            </p>
          </div>

          {(appointment.vehicleKm || appointment.fuelLevel) && (
            <>
              <div>
                <p className="text-[11px] text-[#6E7785]">Quilometragem</p>
                <p className="font-mono font-medium text-[#111418] tabular-nums">
                  {appointment.vehicleKm ? `${appointment.vehicleKm} km` : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#6E7785]">Combustível</p>
                <p className="font-medium capitalize text-[#111418]">
                  {appointment.fuelLevel || '—'}
                </p>
              </div>
            </>
          )}
        </div>

        {/* Services Table */}
        <div>
          <p className="mb-2 text-[11px] font-semibold text-[#525B67]">
            {appointment.recordType === 'orcamento'
              ? `Serviços orçados (${appointment.services.length})`
              : `Serviços contratados (${appointment.services.length})`}
          </p>
          {appointment.services.length === 0 ? (
            <p className="py-3 text-xs text-[#6E7785]">Nenhum serviço selecionado.</p>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#E3E6EC] text-[11px] font-medium text-[#6E7785]">
                  <th className="py-1.5 pr-2 font-medium">Serviço</th>
                  <th className="py-1.5 text-right font-medium">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5]">
                {appointment.services.map((srv) => {
                  const qty = Math.max(1, Number(srv.quantity) || 1);
                  const lineTotal = (Number(srv.priceCard) || 0) * qty;
                  return (
                    <tr key={srv.serviceId}>
                      <td className="py-1.5 pr-2 text-[#111418]">
                        {qty > 1 ? <span className="mr-1 font-mono font-semibold">{qty}x</span> : null}
                        {srv.name}
                      </td>
                      <td className="whitespace-nowrap py-1.5 text-right font-mono text-[#111418] tabular-nums">
                        {formatBRL(lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Financial Summary */}
        <div className="space-y-1.5 border-y border-[#E3E6EC] py-3 tabular-nums">
          <div className="flex items-baseline justify-between">
            <span className="font-medium text-[#525B67]">Valor total</span>
            <span
              className={`font-mono font-bold text-[#111418] ${compact ? 'text-sm' : 'text-base'}`}
            >
              {formatBRL(totalCard)}
            </span>
          </div>
          <div className="flex items-baseline justify-between text-[11.5px] text-[#525B67]">
            <span>Cartão de crédito</span>
            <span className="font-mono">
              até {installments}x de {formatBRL(installmentValue)}
            </span>
          </div>
          <div className="flex items-baseline justify-between pt-0.5">
            <span className="font-medium text-[#0E7A46]">Pagamento via Pix</span>
            <div className="text-right">
              <span
                className={`font-mono font-bold text-[#0E7A46] ${
                  compact ? 'text-sm' : 'text-base'
                }`}
              >
                {formatBRL(totalPix)}
              </span>
              {pixSavings > 0 && (
                <span className="ml-1.5 text-[10.5px] text-[#0E7A46]">
                  (-{formatBRL(pixSavings)})
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-[#F0F2F5] pt-2 text-[11px] text-[#525B67]">
            <span>
              Situação: <strong className={paymentMeta.textClass}>{paymentMeta.label}</strong> ·{' '}
              {paymentMethodLabel}
            </span>
            {appointment.paymentStatus === 'parcial' && (
              <span className="font-mono">
                Pago {formatBRL(paidAmount)} · Restante{' '}
                <strong className="text-[#111418]">{formatBRL(remaining)}</strong>
              </span>
            )}
          </div>
          {acceptedPaymentLabels && (
            <p className="text-[10px] text-[#6E7785]">
              Aceitamos: {acceptedPaymentLabels}
            </p>
          )}
        </div>

        {/* Optional Scannable Pix QR Code */}
        {qrDataUrl && (
          <div className="flex items-center gap-3.5 border-b border-[#E3E6EC] pb-4">
            <img
              src={qrDataUrl}
              alt="QR Code para pagamento via Pix"
              className={`shrink-0 rounded-md border border-[#E3E6EC] bg-white p-1 ${
                compact ? 'h-20 w-20' : 'h-24 w-24'
              }`}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[11px] font-semibold text-[#0E7A46]">QR Code Pix</p>
              <p className="truncate font-mono text-[11px] text-[#111418]">{settings.pixKey}</p>
              <p className="text-[11px] text-[#525B67] tabular-nums">
                Valor: <strong className="font-mono text-[#111418]">{formatBRL(qrAmount)}</strong>
              </p>
              {onCopyPixPayload && (
                <button
                  type="button"
                  onClick={() => onCopyPixPayload(pixPayload)}
                  className="no-print inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-[#0E7A46] hover:underline"
                >
                  <Copy className="h-3 w-3" />
                  Copiar Pix copia e cola
                </button>
              )}
            </div>
          </div>
        )}

        {/* Vehicle Inspection & Checklist */}
        <div className="space-y-3">
          <div>
            <p className="mb-1 text-[11px] font-semibold text-[#9A5B13]">
              {appointment.recordType === 'orcamento'
                ? 'Observações do orçamento'
                : 'Vistoria do veículo no recebimento'}
            </p>
            <p className="leading-relaxed text-[#111418]">{inspectionText}</p>
          </div>

          {(appointment.belongings?.length ?? 0) > 0 && (
            <div className="text-[11px] text-[#525B67]">
              <span className="font-semibold text-[#111418]">Pertences no interior: </span>
              <span>{appointment.belongings.join(' · ')}</span>
            </div>
          )}

          {(appointment.deliveryChecklist?.length ?? 0) > 0 && (
            <div className="text-[11px] text-[#0E7A46]">
              <span className="font-semibold">Conferência de entrega: </span>
              <span>{appointment.deliveryChecklist.join(' · ')}</span>
            </div>
          )}

          {appointment.inspectionMarks.length > 0 && (
            <div className="pt-1">
              <VehicleInspectionDiagram marks={appointment.inspectionMarks} readOnly />
            </div>
          )}

          {photos.length > 0 && (
            <div className="pt-1">
              <p className="mb-1.5 text-[11px] font-medium text-[#525B67]">
                Registros fotográficos ({photos.length})
              </p>
              <div
                className={`grid gap-2 ${compact ? 'grid-cols-3' : 'grid-cols-4'}`}
              >
                {photos.slice(0, compact ? 6 : 8).map((ph) => (
                  <figure key={ph.id} className="space-y-0.5">
                    <img
                      src={ph.dataUrl}
                      alt={ph.label}
                      referrerPolicy="no-referrer"
                      className="aspect-[4/3] w-full rounded border border-[#E3E6EC] object-cover"
                    />
                    <figcaption className="truncate text-[9.5px] text-[#6E7785]">
                      {ph.stage === 'entrada' ? 'Entrada' : 'Saída'} · {ph.label}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Location */}
        {/^https?:\/\//i.test(settings.mapsUrl.trim()) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E6EC] pt-3 text-[11px]">
            <span className="text-[#525B67]">Localização do estúdio</span>
            <a
              href={settings.mapsUrl.trim()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#9A5B13] hover:underline"
            >
              <span className="max-w-[210px] truncate font-mono">{settings.mapsUrl.trim()}</span>
              <ExternalLink className="no-print h-3 w-3 shrink-0" />
            </a>
          </div>
        )}

        {/* Signature Lines (shown in full print OR in compact preview when customer already signed) */}
        <div
          className={`${
            compact && !appointment.customerSignature ? 'hidden print:grid' : 'grid'
          } grid-cols-2 items-end gap-6 pt-4 text-center text-[11px] text-[#525B67]`}
        >
          <div>
            {appointment.customerSignature ? (
              <img
                src={appointment.customerSignature}
                alt="Assinatura digital do cliente"
                className={`mx-auto mb-1 w-auto object-contain ${
                  compact ? 'max-h-11' : 'max-h-14'
                }`}
              />
            ) : (
              <div className="h-10" aria-hidden="true" />
            )}
            <div className="border-t border-[#9AA3AF] pt-1.5">
              <p className="truncate font-medium text-[#111418]">
                {appointment.customerName.trim() || 'Cliente'}
              </p>
              <p className="text-[10px]">Ciente dos serviços e vistoria</p>
            </div>
          </div>

          <div>
            <div className="h-10" aria-hidden="true" />
            <div className="border-t border-[#9AA3AF] pt-1.5">
              <p className="truncate font-medium text-[#111418]">
                {settings.attendantName || 'Luis'} – {settings.studioName || 'STAR STUDIO CAR'}
              </p>
              <p className="text-[10px]">Responsável pelo recebimento</p>
            </div>
          </div>
        </div>

        <p className="border-t border-[#F0F2F5] pt-2.5 text-center text-[11px] text-[#6E7785]">
          {settings.closingMessage}
        </p>
      </div>
    </article>
  );
}
