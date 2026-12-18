import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  Car,
  CheckCircle2,
  CreditCard,
  FileDown,
  MapPin,
  MessageCircle,
  MessageSquare,
  QrCode,
  ShieldCheck,
  Sparkles,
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
      <div className="min-h-screen bg-[#FAFBFD] flex items-center justify-center p-4">
        <div className="rounded-2xl border border-[#E3E6EC] bg-white px-6 py-8 text-center shadow-sm max-w-md w-full">
          <Sparkles className="w-7 h-7 text-[#9A5B13] mx-auto mb-3 animate-pulse" />
          <p className="text-sm font-semibold text-[#111418]">Carregando seu orçamento...</p>
          <p className="text-xs text-[#6B7280] mt-1">Aguarde um instante.</p>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-[#FAFBFD] flex items-center justify-center p-4">
        <div className="rounded-2xl border border-[#F5C6C3] bg-white px-6 py-8 text-center shadow-sm max-w-md w-full">
          <XCircle className="w-8 h-8 text-[#B42318] mx-auto mb-3" />
          <h1 className="text-base font-bold text-[#111418]">Orçamento indisponível</h1>
          <p className="text-sm text-[#6B7280] mt-1">{error}</p>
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
    <div className="min-h-screen bg-[#FAFBFD] text-[#111418] py-6 px-4">
      <div className="max-w-2xl mx-auto space-y-4">
        {/* Studio Header */}
        <header className="rounded-2xl bg-[#111418] text-white p-5 shadow-sm border border-[#1E242C]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-[0.16em] text-[#F5C26B] font-semibold">
                {e.nome_fantasia || 'STAR STUDIO CAR'}
              </p>
              <h1 className="text-xl font-extrabold mt-0.5">Orçamento {orcCode}</h1>
              {addressLine && (
                <p className="text-xs text-slate-300 mt-1 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 shrink-0 text-[#F5C26B]" />
                  {addressLine}
                </p>
              )}
            </div>

            <div className="flex flex-col items-end gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold ${
                  isApproved
                    ? 'bg-[#0E7A46] text-white'
                    : isRejected
                      ? 'bg-[#B42318] text-white'
                      : 'bg-[#9A5B13] text-white'
                }`}
              >
                {isApproved ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Aprovado {q.numero_os ? `· OS ${String(q.numero_os).padStart(2, '0')}` : ''}
                  </>
                ) : isRejected ? (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    Recusado
                  </>
                ) : (
                  'Aguardando sua aprovação'
                )}
              </span>

              <button
                type="button"
                onClick={() => void exportPublicQuotePdf(data)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-white transition"
              >
                <FileDown className="w-3.5 h-3.5" />
                Baixar PDF
              </button>
            </div>
          </div>
        </header>

        {feedback && (
          <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF3] p-4 text-sm text-[#0E7A46] font-semibold flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            <div>{feedback}</div>
          </div>
        )}

        {!feedback && q.status === 'pendente' && q.cliente_ajuste_em && (
          <div className="rounded-xl border border-[#F3D8A8] bg-[#FFFBEB] p-4 text-xs text-[#7E490D] flex items-start gap-2.5">
            <MessageSquare className="w-4 h-4 shrink-0 mt-0.5 text-[#9A5B13]" />
            <div>
              <p className="font-semibold">
                Solicitação de alteração registrada em{' '}
                {formatDateBR(q.cliente_ajuste_em.slice(0, 10))}
                {q.cliente_ajuste_em.length >= 16 ? ` às ${q.cliente_ajuste_em.slice(11, 16)}` : ''}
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
          <div className="rounded-xl border border-[#F5C6C3] bg-[#FEF2F2] p-3 text-xs text-[#B42318] font-medium">
            {error}
          </div>
        )}

        {/* Client & Vehicle Info */}
        <section className="rounded-2xl border border-[#E3E6EC] bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F3F5] pb-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Cliente
              </p>
              <p className="text-base font-bold text-[#111418]">{q.cliente_nome}</p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Emissão / Validade
              </p>
              <p className="text-xs font-semibold text-[#111418]">
                {formatDateBR(q.data_emissao)}
                {q.data_validade ? ` · Válido até ${formatDateBR(q.data_validade)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-[#F8FAFC] border border-[#E3E6EC] px-3.5 py-3">
            <div className="w-9 h-9 rounded-lg bg-[#111418] text-white flex items-center justify-center shrink-0">
              <Car className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-[#111418] truncate">
                {[q.veiculo_montadora, q.veiculo_modelo].filter(Boolean).join(' ') || 'Veículo a informar'}
              </p>
              <p className="text-xs text-[#6B7280]">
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
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280] mb-2">
              Serviços incluídos ({q.servicos.length})
            </p>
            <div className="divide-y divide-[#F1F3F5] border border-[#E3E6EC] rounded-xl overflow-hidden">
              {q.servicos.map((s, idx) => (
                <div
                  key={`${s.nome}-${idx}`}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#111418] truncate">
                      {s.quantidade > 1 ? `${s.quantidade}x ` : ''}
                      {s.nome}
                    </p>
                    <p className="text-[11px] text-[#6B7280]">{s.category}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold text-[#0E7A46]">
                      {formatBRL(s.precoPix * Math.max(1, s.quantidade))}
                    </p>
                    {s.precoCartao !== s.precoPix && (
                      <p className="text-[11px] text-[#6B7280]">
                        Cartão: {formatBRL(s.precoCartao * Math.max(1, s.quantidade))}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Payment Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF3] p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0E7A46]">
                <QrCode className="w-4 h-4" />
                NO PIX À VISTA
              </div>
              <p className="text-2xl font-black text-[#0E7A46] mt-1">{formatBRL(q.valor_pix)}</p>
              {q.valor_cartao > q.valor_pix && (
                <p className="text-xs text-[#0E7A46] mt-0.5">
                  Economia de {formatBRL(q.valor_cartao - q.valor_pix)}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[#E3E6EC] bg-[#F8FAFC] p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#4B5563]">
                <CreditCard className="w-4 h-4" />
                NO CARTÃO
              </div>
              <p className="text-2xl font-black text-[#111418] mt-1">{formatBRL(q.valor_cartao)}</p>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Até {installments}x de {formatBRL(installmentValue)}
              </p>
            </div>
          </div>

          {/* Inspection */}
          {(q.vistoria_notas || q.vistoria_tags.length > 0) && (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#78350F]">
              <p className="font-bold uppercase tracking-wider text-[11px] mb-1 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Vistoria registrada
              </p>
              <p>{q.vistoria_notas || q.vistoria_tags.join(', ')}</p>
            </div>
          )}
        </section>

        {/* Client Approval Action Area */}
        {q.status === 'pendente' ? (
          <section className="rounded-2xl border border-[#E3E6EC] bg-white p-5 shadow-xs space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#111418] flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-[#9A5B13]" />
                Escolha data/horário desejado e aprove seu orçamento
              </h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                Ao clicar em Aprovar Orçamento, sua Ordem de Serviço já é aberta automaticamente na nossa oficina.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-[11px] font-semibold text-[#4B5563] mb-1">
                  Data desejada para o serviço (opcional)
                </span>
                <input
                  type="date"
                  value={prefDate}
                  onChange={(ev) => setPrefDate(ev.target.value)}
                  className="w-full rounded-xl border border-[#D1D5DB] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[#111418]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-semibold text-[#4B5563] mb-1">
                  Horário preferido (opcional)
                </span>
                <input
                  type="time"
                  value={prefTime}
                  onChange={(ev) => setPrefTime(ev.target.value)}
                  className="w-full rounded-xl border border-[#D1D5DB] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[#111418]"
                />
              </label>
            </div>

            <label className="block">
              <span className="block text-[11px] font-semibold text-[#4B5563] mb-1">
                Observação ou pedido de ajuste (opcional)
              </span>
              <textarea
                rows={2}
                value={comment}
                onChange={(ev) => setComment(ev.target.value)}
                placeholder="Ex.: Posso deixar o carro às 08h30? Ou gostaria de incluir lavagem de motor..."
                className="w-full rounded-xl border border-[#D1D5DB] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[#111418]"
              />
            </label>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleAction('aprovar')}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0E7A46] hover:bg-[#0B6338] disabled:opacity-60 px-4 py-3 text-sm font-bold text-white transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting === 'aprovar' ? 'Confirmando...' : 'Aprovar Orçamento'}
              </button>

              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleAction('ajuste')}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#D97706] text-[#9A5B13] bg-[#FFFBEB] hover:bg-[#FEF3C7] disabled:opacity-60 px-4 py-3 text-sm font-bold transition"
              >
                <Wrench className="w-4 h-4" />
                {submitting === 'ajuste' ? 'Enviando...' : 'Solicitar Ajuste'}
              </button>
            </div>

            <div className="pt-1 border-t border-[#F1F3F5] flex items-center justify-between gap-2">
              {!confirmReject ? (
                <button
                  type="button"
                  onClick={() => setConfirmReject(true)}
                  className="text-xs font-semibold text-[#6B7280] hover:text-[#B42318]"
                >
                  Não tenho interesse no momento
                </button>
              ) : (
                <div className="flex items-center gap-2 w-full justify-between">
                  <span className="text-xs text-[#B42318] font-semibold">
                    Confirmar recusa deste orçamento?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReject(false)}
                      className="text-xs px-2.5 py-1 rounded-lg border border-[#D1D5DB] text-[#4B5563]"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={submitting !== null}
                      onClick={() => void handleAction('recusar')}
                      className="text-xs px-3 py-1 rounded-lg bg-[#B42318] text-white font-bold"
                    >
                      Confirmar recusa
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-[#E3E6EC] bg-white p-5 shadow-xs space-y-2">
            <p className="text-sm font-bold text-[#111418]">
              {isApproved
                ? `Orçamento aprovado${q.numero_os ? ` · Ordem de Serviço OS ${String(q.numero_os).padStart(2, '0')}` : ''}`
                : 'Orçamento recusado'}
            </p>
            {q.data_prevista && (
              <p className="text-xs text-[#4B5563]">
                Agendamento previsto: {formatDateBR(q.data_prevista)}
                {q.hora_prevista ? ` às ${formatTimeBR(q.hora_prevista)}` : ''}
              </p>
            )}
            {q.cliente_comentario && (
              <p className="text-xs text-[#6B7280]">Observação registrada: {q.cliente_comentario}</p>
            )}
          </section>
        )}

        {/* Quick WhatsApp / Maps footer */}
        <footer className="flex flex-wrap items-center justify-center gap-3 pb-4">
          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-[#111418] hover:bg-[#1F242B] text-white px-4 py-2.5 text-xs font-bold transition"
            >
              <MessageCircle className="w-4 h-4 text-[#25D366]" />
              Falar no WhatsApp ({e.responsavel || 'Atendimento'})
            </a>
          )}
          {e.maps_url && /^https?:\/\//i.test(e.maps_url) && (
            <a
              href={e.maps_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-[#E3E6EC] bg-white hover:bg-[#F8FAFC] text-[#111418] px-4 py-2.5 text-xs font-bold transition"
            >
              <MapPin className="w-4 h-4 text-[#B42318]" />
              Como chegar (Maps)
            </a>
          )}
        </footer>
      </div>
    </div>
  );
};
