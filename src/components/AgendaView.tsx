import { useMemo, useState } from 'react';
import {
  Appointment,
  AppointmentStatus,
  PaymentStatus,
  StudioSettings,
} from '../types';
import { PAYMENT_STATUS_META, STATUS_META } from '../data/defaults';
import {
  buildWhatsAppMessage,
  calculateTotals,
  formatBRL,
  formatDateBR,
  formatTimeBR,
} from '../utils/whatsapp';
import { AgendaCalendarView } from './AgendaCalendarView';
import {
  ArrowRight,
  Calendar,
  CalendarDays,
  Copy,
  CopyPlus,
  List,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';

interface AgendaViewProps {
  appointments: Appointment[];
  settings: StudioSettings;
  activeAppointmentId: string;
  onEdit: (appointment: Appointment) => void;
  onCreateNew: () => void;
  onCreateForDate: (isoDate: string) => void;
  onDuplicate: (appointment: Appointment) => void;
  onConvertQuote: (id: string) => void;
  onDelete: (id: string) => void;
  onStatusChange: (id: string, status: AppointmentStatus) => void;
  onPaymentStatusChange: (id: string, paymentStatus: PaymentStatus) => void;
  onCopyText: (text: string, label: string) => void;
}

type StatusFilter = 'todos' | 'orcamento' | AppointmentStatus;

const FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'todos', label: 'Todos' },
  { value: 'orcamento', label: 'Orçamentos' },
  { value: 'confirmado', label: 'Confirmado' },
  { value: 'em_andamento', label: 'Em andamento' },
  { value: 'concluido', label: 'Concluído' },
  { value: 'cancelado', label: 'Cancelado' },
];

export function AgendaView({
  appointments,
  settings,
  activeAppointmentId,
  onEdit,
  onCreateNew,
  onCreateForDate,
  onDuplicate,
  onConvertQuote,
  onDelete,
  onStatusChange,
  onPaymentStatusChange,
  onCopyText,
}: AgendaViewProps) {
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todos');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const scheduledOnly = useMemo(
    () => appointments.filter((a) => a.recordType !== 'orcamento'),
    [appointments]
  );

  const metrics = useMemo(() => {
    const active = scheduledOnly.filter((a) => a.status !== 'cancelado');
    const quotesCount = appointments.filter((a) => a.recordType === 'orcamento').length;

    let expectedTotal = 0;
    let receivedTotal = 0;
    for (const apt of active) {
      const t = calculateTotals(apt);
      const due = apt.paymentMethod === 'pix' ? t.totalPix : t.totalCard;
      expectedTotal += due;
      if (apt.paymentStatus === 'pago') {
        receivedTotal += due;
      } else if (apt.paymentStatus === 'parcial') {
        receivedTotal += Math.min(due, Math.max(0, Number(apt.amountPaid) || 0));
      }
    }

    return {
      total: scheduledOnly.length,
      quotesCount,
      expectedTotal,
      receivedTotal,
      pendingTotal: Math.max(0, Number((expectedTotal - receivedTotal).toFixed(2))),
    };
  }, [appointments, scheduledOnly]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...appointments]
      .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))
      .filter((apt) => {
        if (statusFilter === 'orcamento') {
          if (apt.recordType !== 'orcamento') return false;
        } else if (statusFilter !== 'todos') {
          if (apt.recordType === 'orcamento' || apt.status !== statusFilter) return false;
        }
        if (!q) return true;
        return (
          apt.customerName.toLowerCase().includes(q) ||
          apt.vehicleModel.toLowerCase().includes(q) ||
          apt.vehiclePlate.toLowerCase().includes(q) ||
          apt.orderNumber.toLowerCase().includes(q)
        );
      });
  }, [appointments, search, statusFilter]);

  return (
    <div className="space-y-5">
      {/* Page heading + view toggle */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Agenda e financeiro
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Acompanhe atendimentos em lista ou calendário, controle pagamentos e copie confirmações.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg bg-[#E9ECF1] p-1">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'list'
                ? 'bg-white text-[#111418] shadow-xs'
                : 'text-[#525B67] hover:text-[#111418]'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            Lista
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendar')}
            className={`inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === 'calendar'
                ? 'bg-white text-[#111418] shadow-xs'
                : 'text-[#525B67] hover:text-[#111418]'
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Calendário
          </button>
        </div>
      </div>

      {/* 4-column flat summary strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#6E7785]">Agendamentos</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#111418] tabular-nums">
            {metrics.total}
            {metrics.quotesCount > 0 && (
              <span className="ml-2 font-sans text-xs font-normal text-[#525B67]">
                · {metrics.quotesCount} orç.
              </span>
            )}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#6E7785]">Total previsto</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#111418] tabular-nums sm:text-2xl">
            {formatBRL(metrics.expectedTotal)}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#0E7A46]">Recebido</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#0E7A46] tabular-nums sm:text-2xl">
            {formatBRL(metrics.receivedTotal)}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#9A5B13]">A receber</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#9A5B13] tabular-nums sm:text-2xl">
            {formatBRL(metrics.pendingTotal)}
          </p>
        </div>
      </div>

      {/* Main List or Calendar Container */}
      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        {viewMode === 'calendar' ? (
          <AgendaCalendarView
            appointments={scheduledOnly}
            onEdit={onEdit}
            onCreateForDate={onCreateForDate}
          />
        ) : (
          <>
            {/* Toolbar */}
            <div className="flex flex-col gap-3 border-b border-[#E3E6EC] p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative w-full lg:max-w-sm">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar cliente, veículo, placa ou OS..."
                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] pr-3 pl-9 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#F0F2F5] p-1">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStatusFilter(opt.value)}
                    className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      statusFilter === opt.value
                        ? 'bg-white text-[#111418] shadow-xs'
                        : 'text-[#525B67] hover:text-[#111418]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Table or Empty State */}
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <Calendar className="h-8 w-8 text-[#9AA3AF]" strokeWidth={1.5} />
                <h2 className="mt-3 font-display text-base font-semibold text-[#111418]">
                  {appointments.length === 0
                    ? 'Nenhum agendamento salvo ainda'
                    : 'Nenhum resultado encontrado'}
                </h2>
                <p className="mt-1 max-w-sm text-sm text-[#525B67]">
                  {appointments.length === 0
                    ? 'Crie um novo agendamento para gerar a mensagem de confirmação e o comprovante de vistoria.'
                    : 'Tente limpar a busca ou selecionar outro filtro de status.'}
                </p>
                <div className="mt-5 flex items-center gap-2">
                  {appointments.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        setStatusFilter('todos');
                      }}
                      className="whitespace-nowrap shrink-0 rounded-lg border border-[#D4D9E2] bg-white px-4 py-2 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
                    >
                      Limpar filtros
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onCreateNew}
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#111418] px-4 py-2 text-xs font-medium text-white hover:bg-[#232932]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Novo agendamento
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#6E7785]">
                      <th className="px-4 py-3 font-medium">Data e horário</th>
                      <th className="px-4 py-3 font-medium">Cliente</th>
                      <th className="px-4 py-3 font-medium">Veículo e placa</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Pagamento</th>
                      <th className="px-4 py-3 text-right font-medium">Cartão</th>
                      <th className="px-4 py-3 text-right font-medium">Pix</th>
                      <th className="px-4 py-3 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF3]">
                    {filtered.map((apt) => {
                      const totals = calculateTotals(apt);
                      const statusMeta = STATUS_META[apt.status];
                      const payStatus = apt.paymentStatus ?? 'pendente';
                      const payMeta = PAYMENT_STATUS_META[payStatus];
                      const isCurrent = apt.id === activeAppointmentId;
                      const isConfirmingDelete = confirmDeleteId === apt.id;
                      const due =
                        apt.paymentMethod === 'pix' ? totals.totalPix : totals.totalCard;
                      const paid =
                        payStatus === 'pago'
                          ? due
                          : payStatus === 'parcial'
                            ? Math.min(due, Math.max(0, Number(apt.amountPaid) || 0))
                            : 0;

                      return (
                        <tr
                          key={apt.id}
                          className={`transition-colors hover:bg-[#FAFBFD] ${
                            isCurrent ? 'bg-[#FBF8F3]' : ''
                          }`}
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#111418] tabular-nums">
                            {apt.recordType === 'orcamento' ? (
                              <>
                                <div className="font-sans font-medium text-[#525B67]">Orçamento</div>
                                <div className="text-[#6E7785]">
                                  Val. {apt.quoteValidityDays || 7}d
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="font-medium">{formatDateBR(apt.date)}</div>
                                <div className="text-[#6E7785]">{formatTimeBR(apt.time)}</div>
                              </>
                            )}
                          </td>
                          <td className="max-w-[220px] px-4 py-3">
                            <button
                              type="button"
                              onClick={() => onEdit(apt)}
                              className="block max-w-full truncate text-left font-medium text-[#111418] hover:text-[#9A5B13]"
                            >
                              {apt.customerName || 'Sem nome'}
                            </button>
                            <div className="flex items-center gap-1.5 font-mono text-xs text-[#6E7785] tabular-nums">
                              <span>{apt.orderNumber}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-sans">
                                {apt.services.length}{' '}
                                {apt.services.length === 1 ? 'serv.' : 'servs.'}
                              </span>
                              {(apt.inspectionPhotos?.length ?? 0) > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-sans">
                                    {apt.inspectionPhotos.length} foto(s)
                                  </span>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <div className="text-sm text-[#111418]">
                              {apt.vehicleModel || '—'}
                              {apt.vehicleColor ? ` · ${apt.vehicleColor}` : ''}
                            </div>
                            <div className="font-mono text-xs text-[#525B67] tabular-nums">
                              {apt.vehiclePlate || '—'}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            {apt.recordType === 'orcamento' ? (
                              <button
                                type="button"
                                onClick={() => onConvertQuote(apt.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#9A5B13] bg-[#FBF4EB] px-2.5 py-1 text-xs font-semibold text-[#7E490D] hover:bg-[#F6E8D5]"
                              >
                                Agendar
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            ) : (
                              <select
                                value={apt.status}
                                aria-label={`Status do agendamento de ${apt.customerName}`}
                                onChange={(e) =>
                                  onStatusChange(apt.id, e.target.value as AppointmentStatus)
                                }
                                className={`rounded-md border border-transparent bg-transparent py-1 pr-5 pl-1 text-xs font-semibold transition-colors hover:border-[#D4D9E2] hover:bg-white focus:border-[#9A5B13] focus:bg-white focus:outline-none ${statusMeta.textClass}`}
                              >
                                <option value="confirmado" className="text-[#111418]">
                                  Confirmado
                                </option>
                                <option value="em_andamento" className="text-[#111418]">
                                  Em andamento
                                </option>
                                <option value="concluido" className="text-[#111418]">
                                  Concluído
                                </option>
                                <option value="cancelado" className="text-[#111418]">
                                  Cancelado
                                </option>
                              </select>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            {apt.recordType === 'orcamento' ? (
                              <span className="text-xs text-[#6E7785]">Aguardando aprovação</span>
                            ) : (
                              <>
                                <select
                                  value={payStatus}
                                  aria-label={`Pagamento de ${apt.customerName}`}
                                  onChange={(e) =>
                                    onPaymentStatusChange(apt.id, e.target.value as PaymentStatus)
                                  }
                                  className={`rounded-md border border-transparent bg-transparent py-1 pr-5 pl-1 text-xs font-semibold transition-colors hover:border-[#D4D9E2] hover:bg-white focus:border-[#9A5B13] focus:bg-white focus:outline-none ${payMeta.textClass}`}
                                >
                                  <option value="pendente" className="text-[#111418]">
                                    Pendente
                                  </option>
                                  <option value="parcial" className="text-[#111418]">
                                    Sinal / Parcial
                                  </option>
                                  <option value="pago" className="text-[#111418]">
                                    Pago
                                  </option>
                                </select>
                                {payStatus === 'parcial' && (
                                  <div className="pl-1 font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                                    Pago {formatBRL(paid)}
                                  </div>
                                )}
                              </>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-medium text-[#111418] tabular-nums">
                            <div>{formatBRL(totals.totalCard)}</div>
                            <div className="text-[11px] font-normal text-[#6E7785]">
                              {totals.installments}x {formatBRL(totals.installmentValue)}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold text-[#0E7A46] tabular-nums">
                            {formatBRL(totals.totalPix)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right">
                            {isConfirmingDelete ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDelete(apt.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="rounded-md bg-[#B91C1C] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#991B1B]"
                                >
                                  Excluir
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md border border-[#D4D9E2] bg-white px-2.5 py-1 text-xs font-medium text-[#525B67] hover:bg-[#F5F6F8]"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onCopyText(
                                      buildWhatsAppMessage(
                                        apt,
                                        settings,
                                        apt.recordType === 'orcamento'
                                          ? 'orcamento'
                                          : 'confirmacao'
                                      ),
                                      `Mensagem de ${apt.customerName} copiada`
                                    )
                                  }
                                  title="Copiar mensagem WhatsApp"
                                  aria-label={`Copiar mensagem de ${apt.customerName}`}
                                  className="rounded-md p-2 text-[#525B67] transition-colors hover:bg-[#E7F3EC] hover:text-[#0E7A46]"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEdit(apt)}
                                  title="Abrir no editor"
                                  aria-label={`Editar agendamento de ${apt.customerName}`}
                                  className="rounded-md p-2 text-[#525B67] transition-colors hover:bg-[#F0F2F5] hover:text-[#111418]"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDuplicate(apt)}
                                  title="Duplicar agendamento"
                                  aria-label={`Duplicar agendamento de ${apt.customerName}`}
                                  className="rounded-md p-2 text-[#525B67] transition-colors hover:bg-[#F0F2F5] hover:text-[#111418]"
                                >
                                  <CopyPlus className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(apt.id)}
                                  title="Excluir agendamento"
                                  aria-label={`Excluir agendamento de ${apt.customerName}`}
                                  className="rounded-md p-2 text-[#6E7785] transition-colors hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
