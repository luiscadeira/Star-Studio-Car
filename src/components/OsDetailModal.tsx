import { useEffect, useState } from 'react';
import type { DbOsDetail, StudioSettings } from '../types';
import type { DbEmitente } from '../utils/starModulesApi';
import { addOsAnotacao } from '../utils/starModulesApi';
import { DEFAULT_STUDIO_SETTINGS } from '../data/defaults';
import { exportDbOsPdf } from '../utils/pdfExport';
import { formatBRL, formatDateBR } from '../utils/whatsapp';
import { OsBeforeAfterGallery } from './OsBeforeAfterGallery';
import {
  AlertCircle,
  Calendar,
  Car,
  CheckCircle2,
  Edit3,
  FileDown,
  FileText,
  Paperclip,
  Printer,
  Receipt,
  Send,
  StickyNote,
  Wrench,
  X,
} from 'lucide-react';

interface OsDetailModalProps {
  os: DbOsDetail | null;
  loading: boolean;
  error: string;
  canViewFinance?: boolean;
  canCreateEdit?: boolean;
  settings?: StudioSettings;
  emitente?: DbEmitente | null;
  onClose: () => void;
  onOpenInEditor?: (os: DbOsDetail) => void;
  onEditOs?: (os: DbOsDetail) => void;
  onBillOs?: (os: DbOsDetail) => void;
  onNoteAdded?: () => void;
  onPhotosChanged?: () => void;
}

function getStatusClasses(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'faturado' || s === 'finalizado' || s === 'concluido' || s === 'concluído') {
    return 'bg-[#E7F3EC] text-[#0E7A46] border-[#B7DFC9]';
  }
  if (s === 'cancelado') {
    return 'bg-[#FEE2E2] text-[#B42318] border-[#F8C2C2]';
  }
  if (s === 'orçamento' || s === 'orcamento') {
    return 'bg-[#FBF4EB] text-[#9A5B13] border-[#EBD2B0]';
  }
  return 'bg-[#F0F2F5] text-[#525B67] border-[#DCE0E6]';
}

function formatDateTimeSafe(raw: string | null): string {
  if (!raw) return '—';
  const datePart = raw.slice(0, 10);
  const timePart = raw.length >= 16 ? raw.slice(11, 16) : '';
  const br = /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? formatDateBR(datePart) : raw;
  return timePart ? `${br} ${timePart}` : br;
}

export function OsDetailModal({
  os,
  loading,
  error,
  canViewFinance = true,
  canCreateEdit = true,
  settings = DEFAULT_STUDIO_SETTINGS,
  emitente = null,
  onClose,
  onOpenInEditor,
  onEditOs,
  onBillOs,
  onNoteAdded,
  onPhotosChanged,
}: OsDetailModalProps) {
  const [exportingPdf, setExportingPdf] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [notes, setNotes] = useState<DbOsDetail['anotacoes']>(os?.anotacoes ?? []);
  const [noteInput, setNoteInput] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState('');

  useEffect(() => {
    setNotes(os?.anotacoes ?? []);
    setNoteInput('');
    setNoteError('');
  }, [os?.idOs, os?.anotacoes]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const servicesSubtotal = os
    ? os.servicos.reduce((sum, s) => sum + (Number(s.subTotal) || Number(s.preco) * s.quantidade), 0)
    : 0;
  const productsSubtotal = os
    ? os.produtos.reduce((sum, p) => sum + (Number(p.subTotal) || Number(p.preco) * p.quantidade), 0)
    : 0;
  const estimatedMargin = os ? Math.max(0, os.valorTotal - productsSubtotal) : 0;

  const handleDownloadPdf = async () => {
    if (!os || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportDbOsPdf(os, settings, emitente);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!os || savingNote) return;
    const text = noteInput.trim();
    if (!text) return;
    setSavingNote(true);
    setNoteError('');
    try {
      const res = await addOsAnotacao(os.idOs, text);
      setNotes((prev) => [res.anotacao, ...prev]);
      setNoteInput('');
      onNoteAdded?.();
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Erro ao salvar anotação.');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={
        os ? `Detalhes da OS ${String(os.numero_os).padStart(2, '0')}` : 'Detalhes da ordem de serviço'
      }
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white text-[#111418] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-lg font-bold text-[#111418] tabular-nums">
                {os ? `OS ${String(os.numero_os).padStart(2, '0')}` : 'Ordem de Serviço'}
              </span>
              {os && (
                <span className="font-mono text-xs text-[#6E7785] tabular-nums">
                  (ID #{os.idOs})
                </span>
              )}
              {os && (
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getStatusClasses(
                    os.status
                  )}`}
                >
                  {os.status.toLowerCase() === 'faturado' && (
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                  )}
                  {os.status}
                </span>
              )}
              {os && os.faturado && os.status.toLowerCase() !== 'faturado' && (
                <span className="rounded-md border border-[#B7DFC9] bg-[#E7F3EC] px-2 py-0.5 text-[11px] font-medium text-[#0E7A46]">
                  Faturado
                </span>
              )}
            </div>
            {os && (
              <p className="mt-1 truncate text-xs text-[#525B67]">
                Cadastro{' '}
                <strong className="font-mono font-semibold text-[#9A5B13] tabular-nums">
                  Nº {os.clienteNumeroCadastro}
                </strong>{' '}
                · {os.clienteNome}{' '}
                <span className="font-mono text-[#6E7785] tabular-nums">
                  (ID #{os.clientes_id})
                </span>
                {os.tecnicoNome ? ` · Téc.: ${os.tecnicoNome}` : ''}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            {os && canCreateEdit && onEditOs && (
              <button
                type="button"
                onClick={() => onEditOs(os)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8]"
              >
                <Edit3 className="h-3.5 w-3.5 text-[#525B67]" />
                <span>Editar OS</span>
              </button>
            )}
            {os &&
              canCreateEdit &&
              onBillOs &&
              !os.faturado &&
              os.status.toLowerCase() !== 'cancelado' && (
                <button
                  type="button"
                  onClick={() => onBillOs(os)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#B7DFC9] bg-[#E7F3EC] px-3 py-1.5 text-xs font-semibold text-[#0E7A46] transition-colors hover:bg-[#D5ECDF]"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>Faturar OS</span>
                </button>
              )}
            {os && (
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
              >
                <FileDown className="h-3.5 w-3.5 text-[#9A5B13]" />
                <span className="hidden sm:inline">{exportingPdf ? 'Gerando PDF...' : 'Baixar PDF'}</span>
                <span className="sm:hidden">PDF</span>
              </button>
            )}
            {os && onOpenInEditor && (
              <button
                type="button"
                onClick={() => onOpenInEditor(os)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8]"
              >
                <Printer className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Abrir no editor / imprimir</span>
                <span className="sm:hidden">Imprimir</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar detalhes da OS"
              className="rounded-lg p-1.5 text-[#525B67] transition-colors hover:bg-[#E3E6EC]/60 hover:text-[#111418]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {loading && (
            <div className="py-12 text-center text-sm text-[#6E7785]">
              Carregando ordem de serviço...
            </div>
          )}

          {!loading && error && (
            <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && os && (
            <>
              {/* Key dates & totals strip */}
              <div
                className={`grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] sm:divide-y-0 ${
                  canViewFinance ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
                }`}
              >
                <div className="p-3">
                  <p className="flex items-center gap-1 text-[11px] text-[#6E7785]">
                    <Calendar className="h-3 w-3" />
                    Abertura
                  </p>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-[#111418] tabular-nums">
                    {os.dataInicial ? formatDateBR(os.dataInicial) : '—'}
                  </p>
                </div>
                <div className="p-3">
                  <p className="text-[11px] text-[#6E7785]">Encerramento</p>
                  <p className="mt-0.5 font-mono text-xs font-semibold text-[#111418] tabular-nums">
                    {os.dataFinal ? formatDateBR(os.dataFinal) : '—'}
                  </p>
                </div>
                <div className="p-3">
                  <p className="text-[11px] text-[#6E7785]">Garantia / Manutenção</p>
                  <p className="mt-0.5 truncate text-xs font-medium text-[#111418]">
                    {os.garantia ||
                      (os.proximaDataManutencao
                        ? `Próx. ${formatDateBR(os.proximaDataManutencao)}`
                        : '—')}
                  </p>
                </div>
                {canViewFinance && (
                  <div className="p-3">
                    <p className="text-[11px] text-[#6E7785]">Valor total</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#0E7A46] tabular-nums">
                      {formatBRL(os.valorTotal)}
                    </p>
                    {productsSubtotal > 0 && (
                      <p className="mt-0.5 font-mono text-[10.5px] text-[#525B67] tabular-nums">
                        Insumos {formatBRL(productsSubtotal)} · Líq. {formatBRL(estimatedMargin)}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Client & Vehicle */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#E3E6EC] bg-white p-3.5">
                  <p className="text-[11px] font-semibold tracking-wide text-[#6E7785] uppercase">
                    Cliente
                  </p>
                  <p className="mt-1 font-semibold text-[#111418]">{os.clienteNome}</p>
                  <div className="mt-1 space-y-0.5 text-xs text-[#525B67]">
                    <p className="font-mono tabular-nums">
                      Nº cadastro: <strong className="text-[#111418]">{os.clienteNumeroCadastro}</strong> ·
                      ID SQL: {os.clientes_id}
                    </p>
                    {os.clienteTelefone && (
                      <p className="font-mono tabular-nums">Tel.: {os.clienteTelefone}</p>
                    )}
                    {os.clienteDocumento && (
                      <p className="font-mono tabular-nums">CPF/CNPJ: {os.clienteDocumento}</p>
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-[#E3E6EC] bg-white p-3.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#6E7785] uppercase">
                    <Car className="h-3.5 w-3.5" />
                    Veículo
                  </p>
                  <p className="mt-1 font-semibold text-[#111418]">
                    {[os.vehicle.montadora, os.vehicle.carro].filter(Boolean).join(' ') || 'Não informado'}
                  </p>
                  <div className="mt-1 space-y-0.5 text-xs text-[#525B67]">
                    <p>
                      Placa:{' '}
                      <span className="font-mono font-semibold text-[#111418] tabular-nums">
                        {os.vehicle.placa || '—'}
                      </span>
                      {os.vehicle.cor ? ` · Cor: ${os.vehicle.cor}` : ''}
                    </p>
                    {(os.vehicle.anoFabricacao || os.vehicle.anoModelo || os.vehicle.tipo) && (
                      <p className="text-[#6E7785]">
                        {[
                          os.vehicle.anoFabricacao && os.vehicle.anoModelo
                            ? `${os.vehicle.anoFabricacao}/${os.vehicle.anoModelo}`
                            : os.vehicle.anoModelo || os.vehicle.anoFabricacao,
                          os.vehicle.tipo,
                          os.bancoCouro === true ? 'Banco de couro' : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    {os.vehicle.fallbackUsed && (
                      <p className="text-[11px] text-[#9A5B13]">
                        OS antiga sem idCarros (referência do cadastro do cliente).
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Services performed */}
              <div className="overflow-hidden rounded-lg border border-[#E3E6EC]">
                <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-3.5 py-2.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111418]">
                    <Wrench className="h-3.5 w-3.5 text-[#9A5B13]" />
                    Serviços realizados ({os.servicos.length})
                  </h3>
                  {canViewFinance && os.servicos.length > 0 && (
                    <span className="font-mono text-xs font-medium text-[#525B67] tabular-nums">
                      Subtotal: {formatBRL(servicesSubtotal)}
                    </span>
                  )}
                </div>
                {os.servicos.length === 0 ? (
                  <p className="px-3.5 py-4 text-xs text-[#6E7785]">
                    Nenhum item de serviço discriminado na tabela servicos_os.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#ECEFF3] text-[#6E7785]">
                          <th className="px-3.5 py-2 font-medium">Serviço</th>
                          <th className="px-3.5 py-2 text-center font-medium">Qtd</th>
                          {canViewFinance && (
                            <>
                              <th className="px-3.5 py-2 text-right font-medium">Unitário</th>
                              <th className="px-3.5 py-2 text-right font-medium">Subtotal</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECEFF3]">
                        {os.servicos.map((s) => (
                          <tr key={s.idServicos_os}>
                            <td className="px-3.5 py-2 font-medium text-[#111418]">{s.nome}</td>
                            <td className="px-3.5 py-2 text-center font-mono text-[#525B67] tabular-nums">
                              {s.quantidade}
                            </td>
                            {canViewFinance && (
                              <>
                                <td className="px-3.5 py-2 text-right font-mono text-[#525B67] tabular-nums">
                                  {formatBRL(s.preco)}
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono font-semibold text-[#111418] tabular-nums">
                                  {formatBRL(s.subTotal || s.preco * s.quantidade)}
                                </td>
                              </>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Products (if any) */}
              {os.produtos.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-[#E3E6EC]">
                  <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-3.5 py-2.5">
                    <h3 className="text-xs font-semibold text-[#111418]">
                      Produtos ({os.produtos.length})
                    </h3>
                    {canViewFinance && (
                      <span className="font-mono text-xs font-medium text-[#525B67] tabular-nums">
                        Subtotal: {formatBRL(productsSubtotal)}
                      </span>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <tbody className="divide-y divide-[#ECEFF3]">
                        {os.produtos.map((p) => (
                          <tr key={p.idProdutos_os}>
                            <td className="px-3.5 py-2 font-medium text-[#111418]">
                              {p.descricao}
                            </td>
                            <td className="px-3.5 py-2 text-center font-mono text-[#525B67] tabular-nums">
                              {p.quantidade}x
                            </td>
                            {canViewFinance && (
                              <td className="px-3.5 py-2 text-right font-mono font-semibold text-[#111418] tabular-nums">
                                {formatBRL(p.subTotal || p.preco * p.quantidade)}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Discount summary if applied */}
              {canViewFinance && (os.desconto > 0 || os.valorDesconto > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                  <span className="text-[#525B67]">
                    Desconto aplicado:{' '}
                    <strong className="font-mono text-[#111418] tabular-nums">
                      {os.tipoDesconto === 'porcento'
                        ? `${os.desconto}%`
                        : formatBRL(os.desconto)}
                    </strong>
                  </span>
                  {os.valorDesconto > 0 && (
                    <span className="text-[#525B67]">
                      Valor com desconto:{' '}
                      <strong className="font-mono text-[#0E7A46] tabular-nums">
                        {formatBRL(os.valorDesconto)}
                      </strong>
                    </span>
                  )}
                </div>
              )}

              {/* Text notes / inspection details (rendered strictly as safe plain text) */}
              {(os.descricaoProduto || os.defeito || os.observacoes || os.laudoTecnico) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {os.descricaoProduto && (
                    <div className="rounded-lg border border-[#E3E6EC] p-3.5">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6E7785] uppercase">
                        <FileText className="h-3 w-3" />
                        Descrição / Vistoria
                      </p>
                      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#111418]">
                        {os.descricaoProduto}
                      </p>
                    </div>
                  )}
                  {os.defeito && (
                    <div className="rounded-lg border border-[#E3E6EC] p-3.5">
                      <p className="text-[11px] font-semibold text-[#6E7785] uppercase">
                        Avarias / Defeito relatado
                      </p>
                      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#111418]">
                        {os.defeito}
                      </p>
                    </div>
                  )}
                  {os.observacoes && (
                    <div className="rounded-lg border border-[#E3E6EC] p-3.5">
                      <p className="text-[11px] font-semibold text-[#6E7785] uppercase">
                        Observações
                      </p>
                      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#111418]">
                        {os.observacoes}
                      </p>
                    </div>
                  )}
                  {os.laudoTecnico && (
                    <div className="rounded-lg border border-[#E3E6EC] p-3.5">
                      <p className="text-[11px] font-semibold text-[#6E7785] uppercase">
                        Laudo técnico
                      </p>
                      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#111418]">
                        {os.laudoTecnico}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Financial entries (lancamentos) */}
              {canViewFinance && os.lancamentos.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-[#E3E6EC]">
                  <div className="border-b border-[#E3E6EC] bg-[#FAFBFD] px-3.5 py-2.5">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111418]">
                      <Receipt className="h-3.5 w-3.5 text-[#0E7A46]" />
                      Pagamentos / Lançamentos vinculados ({os.lancamentos.length})
                    </h3>
                  </div>
                  <div className="divide-y divide-[#ECEFF3]">
                    {os.lancamentos.map((l) => (
                      <div
                        key={l.idLancamentos}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#111418]">
                            #{l.idLancamentos} · {l.descricao || 'Lançamento'}
                          </p>
                          <p className="text-[11px] text-[#6E7785]">
                            {[
                              l.formaPgto ? `Forma: ${l.formaPgto}` : '',
                              l.dataPagamento
                                ? `Pago em ${formatDateBR(l.dataPagamento)}`
                                : l.dataVencimento
                                  ? `Venc. ${formatDateBR(l.dataVencimento)}`
                                  : '',
                              l.baixado ? 'Baixado' : 'Em aberto',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-[#0E7A46] tabular-nums">
                          {formatBRL(l.valorDesconto > 0 ? l.valorDesconto : l.valor)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Internal annotations */}
              {(notes.length > 0 || canCreateEdit) && (
                <div className="rounded-lg border border-[#E3E6EC] p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[#111418]">
                    <StickyNote className="h-3.5 w-3.5 text-[#9A5B13]" />
                    Anotações internas ({notes.length})
                  </h3>

                  {canCreateEdit && (
                    <form onSubmit={(e) => void handleAddNote(e)} className="mt-2.5 space-y-2">
                      {noteError && (
                        <p className="text-[11px] font-medium text-[#B42318]">{noteError}</p>
                      )}
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <textarea
                          rows={2}
                          maxLength={1500}
                          value={noteInput}
                          onChange={(e) => setNoteInput(e.target.value)}
                          placeholder="Adicionar anotação interna da equipe (somente ADM)..."
                          className="w-full flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-2 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
                        />
                        <button
                          type="submit"
                          disabled={savingNote || !noteInput.trim()}
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#232932] disabled:opacity-45"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>{savingNote ? 'Salvando...' : 'Adicionar'}</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {notes.length === 0 ? (
                    <p className="mt-2 text-xs text-[#6E7785]">
                      Nenhuma anotação interna registrada nesta OS.
                    </p>
                  ) : (
                    <ul className="mt-2.5 space-y-2 text-xs">
                      {notes.map((a) => (
                        <li key={a.idAnotacoes} className="rounded-md bg-[#FAFBFD] p-2.5">
                          <p className="whitespace-pre-line text-[#111418]">{a.anotacao}</p>
                          {a.dataHora && (
                            <p className="mt-1 font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                              {formatDateTimeSafe(a.dataHora)}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Fotos Antes e Depois (upload ADM + exibição no Portal do Cliente) */}
              <div className="space-y-2">
                {photoFeedback && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                      photoFeedback.isError
                        ? 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                        : 'border-[#B8E3CB] bg-[#ECFDF3] text-[#0E7A46]'
                    }`}
                  >
                    {photoFeedback.msg}
                  </div>
                )}
                <OsBeforeAfterGallery
                  idOs={os.idOs}
                  mode="adm"
                  canUpload={canCreateEdit}
                  initialPhotos={os.fotos.map((f) => ({
                    id: f.id,
                    idOs: os.idOs,
                    tipo: f.tipo.toLowerCase() === 'depois' ? 'depois' : 'antes',
                    legenda: f.categoria,
                    dataCadastro: f.dataCadastro,
                    hasFile: Boolean(f.hasFile),
                    legacyPath: !f.hasFile ? f.caminho : undefined,
                  }))}
                  onChanged={onPhotosChanged}
                  onNotify={(msg, isError) => {
                    setPhotoFeedback({ msg, isError });
                    window.setTimeout(() => setPhotoFeedback(null), 3500);
                  }}
                />
              </div>

              {/* Legacy attachments if present */}
              {os.anexos.length > 0 && (
                <div className="rounded-lg border border-[#E3E6EC] p-3.5 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-[#111418]">
                    <Paperclip className="h-3.5 w-3.5 text-[#525B67]" />
                    Anexos preservados ({os.anexos.length})
                  </p>
                  <ul className="mt-2 space-y-1 text-[11px] text-[#525B67]">
                    {os.anexos.map((ax) => (
                      <li key={ax.idAnexos} className="truncate font-mono">
                        {ax.anexo || ax.path || `Anexo #${ax.idAnexos}`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
