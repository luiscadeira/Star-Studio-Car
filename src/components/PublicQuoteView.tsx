import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  Car,
  CheckCircle2,
  CreditCard,
  FileDown,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquare,
  QrCode,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  DbPublicOrcamentoPayload,
  fetchPublicOrcamento,
  respondPublicOrcamento,
} from '../utils/starModulesApi';
import { formatBRL, formatDateBR, formatTimeBR } from '../utils/whatsapp';
import { exportPublicQuotePdf } from '../utils/pdfExport';

interface PublicQuoteViewProps {
  token: string;
}

export const PublicQuoteView: React.FC<PublicQuoteViewProps> = ({ token }) => {
  const [data, setData] = useState<DbPublicOrcamentoPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [prefDate, setPrefDate] = useState('');
  const [prefTime, setPrefTime] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState<'aprovar' | 'ajuste' | 'recusar' | null>(null);
  const [feedback, setFeedback] = useState('');
  const [confirmReject, setConfirmReject] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetchPublicOrcamento(token)
      .then((res) => {
        if (!active) return;
        setData(res);
        setPrefDate(res.orcamento.data_prevista || '');
        setPrefTime(res.orcamento.hora_prevista || '');
        setComment(res.orcamento.cliente_comentario || '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Orçamento não encontrado.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleAction = async (acao: 'aprovar' | 'ajuste' | 'recusar') => {
    setError('');
    setFeedback('');
    setSubmitting(acao);
    try {
      const out = await respondPublicOrcamento(token, {
        acao,
        data_prevista: prefDate || undefined,
        hora_prevista: prefTime || undefined,
        comentario: comment.trim() || undefined,
      });
      setData({ orcamento: out.orcamento, emitente: out.emitente });
      setConfirmReject(false);
      if (acao === 'aprovar') {
        const osStr = out.numero_os ? `OS ${String(out.numero_os).padStart(2, '0')}` : 'OS gerada';
        setFeedback(
          `Orçamento aprovado com sucesso! ${osStr} aberta${
            out.agendamentoCriado ? ' e horário reservado na agenda.' : '.'
          }`
        );
      } else if (acao === 'ajuste') {
        setFeedback('Solicitação de ajuste enviada para nossa equipe.');
      } else {
        setFeedback('Orçamento marcado como recusado. Qualquer novidade estamos à disposição.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar resposta.');
    } finally {
      setSubmitting(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F6F8] p-4">
        <div className="w-full max-w-md rounded-xl border border-[#E3E6EC] bg-white px-6 py-8 text-center">
          <Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin text-[#9A5B13]" />
          <p className="text-sm font-semibold text-[#111418]">Carregando seu orçamento...</p>
          <p className="mt-1 text-xs text-[#6E7785]">Aguarde um instante.</p>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F6F8] p-4">
        <div className="w-full max-w-md rounded-xl border border-[#F8C2C2] bg-white px-6 py-8 text-center">
          <XCircle className="mx-auto mb-3 h-7 w-7 text-[#B91C1C]" />
          <h1 className="font-display text-lg font-bold tracking-tight text-[#111418]">
            Orçamento indisponível
          </h1>
          <p className="mt-1 text-sm text-[#525B67]">{error}</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { orcamento: q, emitente: e } = data;
  const orcCode = `ORC-${String(q.numero_orcamento).padStart(2, '0')}`;
  const isApproved = q.status === 'aprovado';
  const isRejected = q.status === 'recusado';
  const installments = Math.max(1, q.parcelas || 5);
  const installmentValue = q.valor_cartao / installments;
  const whatsappDigits = (e.whatsapp || e.telefone || '').replace(/\D/g, '');
  const whatsappHref =
    whatsappDigits.length >= 10
      ? `https://wa.me/${whatsappDigits.startsWith('55') ? whatsappDigits : `55${whatsappDigits}`}?text=${encodeURIComponent(
          `Olá! Sobre o meu orçamento ${orcCode} (${q.veiculo_modelo || 'veículo'}).`
        )}`
      : '';

  const addressLine = [
    e.rua,
    e.numero,
    e.bairro,
    e.cidade && e.uf ? `${e.cidade}/${e.uf}` : e.cidade,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="min-h-screen bg-[#F5F6F8] px-4 py-6 text-[#111418]">
      <div className="mx-auto max-w-2xl space-y-5">
        {/* Studio Header */}
        <header className="rounded-xl border border-[#1E242C] bg-[#111418] p-5 text-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F5C26B]">
                {e.nome_fantasia || 'STAR STUDIO CAR'}
              </p>
              <h1 className="mt-0.5 font-display text-2xl font-bold tracking-tight">
                Orçamento <span className="tabular-nums">{orcCode}</span>
              </h1>
              {addressLine && (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-white/75">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#F5C26B]" />
                  <span>{addressLine}</span>
                </p>
              )}
            </div>

            <div className="flex flex-col items-end gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                  isApproved
                    ? 'bg-[#0E7A46] text-white'
                    : isRejected
                      ? 'bg-[#B91C1C] text-white'
                      : 'bg-[#9A5B13] text-white'
                }`}
              >
                {isApproved ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Aprovado {q.numero_os ? `· OS ${String(q.numero_os).padStart(2, '0')}` : ''}
                  </>
                ) : isRejected ? (
                  <>
                    <XCircle className="h-3.5 w-3.5" />
                    Recusado
                  </>
                ) : (
                  'Aguardando sua aprovação'
                )}
              </span>

              <button
                type="button"
                onClick={() => void exportPublicQuotePdf(data)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Baixar PDF</span>
              </button>
            </div>
          </div>
        </header>

        {feedback && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#B7DFC9] bg-[#E7F3EC] p-4 text-sm font-semibold text-[#0E7A46]">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <div>{feedback}</div>
          </div>
        )}

        {!feedback && q.status === 'pendente' && q.cliente_ajuste_em && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#E9D4BA] bg-[#FBF4EB] p-4 text-xs text-[#7E490D]">
            <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" />
            <div>
              <p className="font-semibold">
                Solicitação de alteração registrada em{' '}
                <span className="tabular-nums">{formatDateBR(q.cliente_ajuste_em.slice(0, 10))}</span>
                {q.cliente_ajuste_em.length >= 16 ? (
                  <>
                    {' '}às <span className="tabular-nums">{q.cliente_ajuste_em.slice(11, 16)}</span>
                  </>
                ) : null}
              </p>
              {q.cliente_comentario && (
                <p className="mt-1 text-[#111418]">“{q.cliente_comentario}”</p>
              )}
              <p className="mt-1 text-[11px] text-[#9A5B13]">
                Nossa equipe já foi notificada e ajustará seu orçamento.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs font-medium text-[#B42318]">
            {error}
          </div>
        )}

        {/* Client & Vehicle Info */}
        <section className="space-y-4 rounded-xl border border-[#E3E6EC] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-3">
            <div>
              <p className="text-xs font-medium text-[#6E7785]">Cliente</p>
              <p className="text-base font-bold text-[#111418]">{q.cliente_nome}</p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs font-medium text-[#6E7785]">Emissão / Validade</p>
              <p className="text-xs font-semibold tabular-nums text-[#111418]">
                {formatDateBR(q.data_emissao)}
                {q.data_validade ? ` · Válido até ${formatDateBR(q.data_validade)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3.5 py-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#111418] text-white">
              <Car className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[#111418]">
                {[q.veiculo_montadora, q.veiculo_modelo].filter(Boolean).join(' ') || 'Veículo a informar'}
              </p>
              <p className="text-xs text-[#6E7785]">
                {[
                  q.veiculo_placa ? `Placa ${q.veiculo_placa}` : '',
                  q.veiculo_cor,
                  q.veiculo_ano,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Detalhes adicionais a confirmar'}
              </p>
            </div>
          </div>

          {/* Services List */}
          <div>
            <p className="mb-2 text-xs font-semibold text-[#525B67]">
              Serviços incluídos (<span className="tabular-nums">{q.servicos.length}</span>)
            </p>
            <div className="divide-y divide-[#ECEFF3] overflow-hidden rounded-lg border border-[#E3E6EC]">
              {q.servicos.map((s, idx) => (
                <div
                  key={`${s.nome}-${idx}`}
                  className="flex items-center justify-between gap-3 bg-white px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#111418]">
                      {s.quantidade > 1 ? `${s.quantidade}x ` : ''}
                      {s.nome}
                    </p>
                    <p className="text-xs text-[#6E7785]">{s.category}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-bold tabular-nums text-[#0E7A46]">
                      {formatBRL(s.precoPix * Math.max(1, s.quantidade))}
                    </p>
                    {s.precoCartao !== s.precoPix && (
                      <p className="text-[11px] tabular-nums text-[#6E7785]">
                        Cartão: {formatBRL(s.precoCartao * Math.max(1, s.quantidade))}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Payment Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#B7DFC9] bg-[#E7F3EC] p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0E7A46]">
                <QrCode className="h-4 w-4" />
                <span>No Pix à vista</span>
              </div>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0E7A46]">
                {formatBRL(q.valor_pix)}
              </p>
              {q.valor_cartao > q.valor_pix && (
                <p className="mt-0.5 text-xs tabular-nums text-[#0E7A46]">
                  Economia de {formatBRL(q.valor_cartao - q.valor_pix)}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#525B67]">
                <CreditCard className="h-4 w-4" />
                <span>No cartão</span>
              </div>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#111418]">
                {formatBRL(q.valor_cartao)}
              </p>
              <p className="mt-0.5 text-xs tabular-nums text-[#6E7785]">
                Até {installments}x de {formatBRL(installmentValue)}
              </p>
            </div>
          </div>

          {/* Inspection */}
          {(q.vistoria_notas || q.vistoria_tags.length > 0) && (
            <div className="rounded-lg border border-[#E9D4BA] bg-[#FBF4EB] p-3.5 text-xs text-[#7E490D]">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Vistoria registrada</span>
              </p>
              <p>{q.vistoria_notas || q.vistoria_tags.join(', ')}</p>
            </div>
          )}
        </section>

        {/* Client Approval Action Area */}
        {q.status === 'pendente' ? (
          <section className="space-y-4 rounded-xl border border-[#E3E6EC] bg-white p-5">
            <div>
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#111418]">
                <CalendarClock className="h-4 w-4 text-[#9A5B13]" />
                <span>Escolha data/horário desejado e aprove seu orçamento</span>
              </h2>
              <p className="mt-0.5 text-xs text-[#6E7785]">
                Ao clicar em Aprovar Orçamento, sua Ordem de Serviço já é aberta automaticamente na nossa oficina.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#525B67]">
                  Data desejada para o serviço (opcional)
                </span>
                <input
                  type="date"
                  value={prefDate}
                  onChange={(ev) => setPrefDate(ev.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[#525B67]">
                  Horário preferido (opcional)
                </span>
                <input
                  type="time"
                  value={prefTime}
                  onChange={(ev) => setPrefTime(ev.target.value)}
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#525B67]">
                Observação ou pedido de ajuste (opcional)
              </span>
              <textarea
                rows={2}
                value={comment}
                onChange={(ev) => setComment(ev.target.value)}
                placeholder="Ex.: Posso deixar o carro às 08h30? Ou gostaria de incluir lavagem de motor..."
                className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 py-2 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
              />
            </label>

            <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleAction('aprovar')}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[#0E7A46] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0B6338] disabled:opacity-60 whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{submitting === 'aprovar' ? 'Confirmando...' : 'Aprovar Orçamento'}</span>
              </button>

              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleAction('ajuste')}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#E9D4BA] bg-[#FBF4EB] px-4 text-sm font-semibold text-[#9A5B13] transition-colors hover:bg-[#F6E8D5] disabled:opacity-60 whitespace-nowrap"
              >
                <Wrench className="h-4 w-4" />
                <span>{submitting === 'ajuste' ? 'Enviando...' : 'Solicitar Ajuste'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#ECEFF3] pt-3">
              {!confirmReject ? (
                <button
                  type="button"
                  onClick={() => setConfirmReject(true)}
                  className="text-xs font-medium text-[#6E7785] transition-colors hover:text-[#B91C1C]"
                >
                  Não tenho interesse no momento
                </button>
              ) : (
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#B91C1C]">
                    Confirmar recusa deste orçamento?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReject(false)}
                      className="inline-flex h-8 items-center rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] hover:bg-[#F5F6F8]"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={submitting !== null}
                      onClick={() => void handleAction('recusar')}
                      className="inline-flex h-8 items-center rounded-lg bg-[#B91C1C] px-3 text-xs font-semibold text-white hover:bg-[#991B1B] disabled:opacity-60"
                    >
                      Confirmar recusa
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        ) : (
          <section className="space-y-2 rounded-xl border border-[#E3E6EC] bg-white p-5">
            <p className="text-sm font-bold text-[#111418]">
              {isApproved
                ? `Orçamento aprovado${q.numero_os ? ` · Ordem de Serviço OS ${String(q.numero_os).padStart(2, '0')}` : ''}`
                : 'Orçamento recusado'}
            </p>
            {q.data_prevista && (
              <p className="text-xs tabular-nums text-[#525B67]">
                Agendamento previsto: {formatDateBR(q.data_prevista)}
                {q.hora_prevista ? ` às ${formatTimeBR(q.hora_prevista)}` : ''}
              </p>
            )}
            {q.cliente_comentario && (
              <p className="text-xs text-[#6E7785]">Observação registrada: {q.cliente_comentario}</p>
            )}
          </section>
        )}

        {/* Quick WhatsApp / Maps footer */}
        <footer className="flex flex-wrap items-center justify-center gap-2.5 pb-4">
          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#232932] whitespace-nowrap"
            >
              <MessageCircle className="h-4 w-4 text-[#25D366]" />
              <span>Falar no WhatsApp ({e.responsavel || 'Atendimento'})</span>
            </a>
          )}
          {e.maps_url && /^https?:\/\//i.test(e.maps_url) && (
            <a
              href={e.maps_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#DCE0E6] bg-white px-4 text-xs font-semibold text-[#111418] transition-colors hover:bg-[#FAFBFD] whitespace-nowrap"
            >
              <MapPin className="h-4 w-4 text-[#B91C1C]" />
              <span>Como chegar (Maps)</span>
            </a>
          )}
        </footer>
      </div>
    </div>
  );
};
