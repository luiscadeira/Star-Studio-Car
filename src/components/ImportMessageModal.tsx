import { useState, useMemo } from 'react';
import { X, FileText, Check } from 'lucide-react';
import { StudioService } from '../types';
import { parseWhatsAppMessage, formatBRL, formatDateBR, formatTimeBR, ParsedWhatsAppResult } from '../utils/whatsapp';

interface ImportMessageModalProps {
  open: boolean;
  onClose: () => void;
  catalog: StudioService[];
  onApply: (parsed: ParsedWhatsAppResult) => void;
}

export function ImportMessageModal({
  open,
  onClose,
  catalog,
  onApply,
}: ImportMessageModalProps) {
  const [rawText, setRawText] = useState('');

  const parsed = useMemo(() => parseWhatsAppMessage(rawText, catalog), [rawText, catalog]);

  if (!open) return null;

  const handleApply = () => {
    if (parsed.matchedFields === 0) return;
    onApply(parsed);
    setRawText('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E3E6EC] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FileText className="h-4 w-4 text-[#9A5B13]" />
            <h2 id="import-modal-title" className="font-display text-base font-bold text-[#111418]">
              Importar mensagem do WhatsApp
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-md p-1.5 text-[#525B67] transition-colors hover:bg-[#F0F2F5] hover:text-[#111418]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <p className="text-sm text-[#525B67]">
            Cole abaixo qualquer mensagem de confirmação da STAR STUDIO CAR (com ou sem quebras de
            linha) para preencher automaticamente cliente, veículo, serviços, valores e vistoria.
          </p>

          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={7}
            placeholder="Olá, LUIS CARLOS! 👋 Seu agendamento na STAR STUDIO CAR está confirmado! ✅ 🚗 Veículo: Fox Placa: XXX-1215..."
            className="w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] p-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
          />

          {rawText.trim().length > 0 && (
            <div className="border-t border-[#E3E6EC] pt-3">
              {parsed.matchedFields === 0 ? (
                <p className="text-xs text-[#B91C1C]">
                  Nenhum campo reconhecido. Verifique se a mensagem segue o padrão de agendamento
                  (ex.: Veículo:, Placa:, Data:, Horário:, • Serviço — R$ 0,00).
                </p>
              ) : (
                <div className="space-y-1.5 text-xs text-[#525B67]">
                  <p className="font-semibold text-[#0E7A46]">
                    {parsed.matchedFields}{' '}
                    {parsed.matchedFields === 1 ? 'campo identificado' : 'campos identificados'}
                  </p>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                    {parsed.customerName && (
                      <p className="truncate">
                        Cliente: <strong className="text-[#111418]">{parsed.customerName}</strong>
                      </p>
                    )}
                    {parsed.vehicleModel && (
                      <p className="truncate">
                        Veículo: <strong className="text-[#111418]">{parsed.vehicleModel}</strong>
                      </p>
                    )}
                    {parsed.vehiclePlate && (
                      <p className="font-mono tabular-nums">
                        Placa: <strong className="text-[#111418]">{parsed.vehiclePlate}</strong>
                      </p>
                    )}
                    {(parsed.date || parsed.time) && (
                      <p className="font-mono tabular-nums">
                        Agenda:{' '}
                        <strong className="text-[#111418]">
                          {[
                            parsed.date ? formatDateBR(parsed.date) : null,
                            parsed.time ? formatTimeBR(parsed.time) : null,
                          ]
                            .filter(Boolean)
                            .join(' às ')}
                        </strong>
                      </p>
                    )}
                    {parsed.services && (
                      <p className="tabular-nums">
                        Serviços:{' '}
                        <strong className="text-[#111418]">
                          {parsed.services.length} selecionado(s)
                        </strong>
                      </p>
                    )}
                    {parsed.pixValue !== undefined && (
                      <p className="font-mono tabular-nums">
                        Pix: <strong className="text-[#0E7A46]">{formatBRL(parsed.pixValue)}</strong>
                      </p>
                    )}
                    {parsed.installments && (
                      <p className="tabular-nums">
                        Cartão:{' '}
                        <strong className="text-[#111418]">até {parsed.installments}x</strong>
                      </p>
                    )}
                    {parsed.inspectionNotes && (
                      <p className="col-span-full truncate">
                        Vistoria:{' '}
                        <strong className="text-[#111418]">{parsed.inspectionNotes}</strong>
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#E3E6EC] bg-[#FAFBFD] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap shrink-0 rounded-lg border border-[#D4D9E2] bg-white px-4 py-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={parsed.matchedFields === 0}
            onClick={handleApply}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#111418] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#232932] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" />
            Aplicar no formulário
          </button>
        </div>
      </div>
    </div>
  );
}
