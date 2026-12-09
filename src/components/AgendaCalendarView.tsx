import { useMemo, useState } from 'react';
import { Appointment } from '../types';
import { STATUS_META } from '../data/defaults';
import { formatTimeBR } from '../utils/whatsapp';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';

interface AgendaCalendarViewProps {
  appointments: Appointment[];
  onEdit: (appointment: Appointment) => void;
  onCreateForDate: (isoDate: string) => void;
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

function toISO(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function AgendaCalendarView({
  appointments,
  onEdit,
  onCreateForDate,
}: AgendaCalendarViewProps) {
  const initialDate = useMemo(() => {
    const first = appointments[0]?.date;
    if (first && /^\d{4}-\d{2}-\d{2}$/.test(first)) {
      const [y, m] = first.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [appointments]);

  const [cursor, setCursor] = useState(initialDate);

  const todayStr = useMemo(() => {
    const n = new Date();
    return toISO(n.getFullYear(), n.getMonth(), n.getDate());
  }, []);

  const byDate = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const apt of appointments) {
      if (!apt.date) continue;
      const list = map.get(apt.date) ?? [];
      list.push(apt);
      map.set(apt.date, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.time.localeCompare(b.time));
    }
    return map;
  }, [appointments]);

  const cells = useMemo(() => {
    const firstDay = new Date(cursor.year, cursor.month, 1).getDay();
    const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
    const prevMonthDays = new Date(cursor.year, cursor.month, 0).getDate();

    const grid: { date: string; day: number; inMonth: boolean }[] = [];

    for (let i = firstDay - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const prevDate = new Date(cursor.year, cursor.month - 1, d);
      grid.push({
        date: toISO(prevDate.getFullYear(), prevDate.getMonth(), d),
        day: d,
        inMonth: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      grid.push({
        date: toISO(cursor.year, cursor.month, d),
        day: d,
        inMonth: true,
      });
    }

    while (grid.length % 7 !== 0) {
      const d = grid.length - (firstDay + daysInMonth) + 1;
      const nextDate = new Date(cursor.year, cursor.month + 1, d);
      grid.push({
        date: toISO(nextDate.getFullYear(), nextDate.getMonth(), d),
        day: d,
        inMonth: false,
      });
    }

    return grid;
  }, [cursor]);

  const shiftMonth = (delta: number) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  };

  const goToday = () => {
    const now = new Date();
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
  };

  return (
    <div>
      {/* Calendar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E6EC] px-4 py-3">
        <h2 className="font-display text-sm font-bold text-[#111418]">
          {MONTH_NAMES[cursor.month]} {cursor.year}
        </h2>

        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Mês anterior"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#D4D9E2] bg-white text-[#111418] hover:bg-[#F5F6F8]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goToday}
            className="h-8 rounded-md border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Próximo mês"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#D4D9E2] bg-white text-[#111418] hover:bg-[#F5F6F8]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable grid for small viewports */}
      <div className="overflow-x-auto">
        <div className="min-w-[700px]">
          <div className="grid grid-cols-7 border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#6E7785]">
            {WEEKDAYS.map((day) => (
              <div key={day} className="px-3 py-2">
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-[#ECEFF3]">
            {cells.map((cell) => {
              const items = byDate.get(cell.date) ?? [];
              const isToday = cell.date === todayStr;

              return (
                <div
                  key={cell.date}
                  className={`group min-h-[108px] p-2 transition-colors ${
                    cell.inMonth ? 'bg-white' : 'bg-[#FAFBFD] text-[#9AA3AF]'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 font-mono text-xs tabular-nums ${
                        isToday
                          ? 'bg-[#111418] font-semibold text-white'
                          : cell.inMonth
                            ? 'font-medium text-[#111418]'
                            : 'text-[#9AA3AF]'
                      }`}
                    >
                      {cell.day}
                    </span>

                    <button
                      type="button"
                      onClick={() => onCreateForDate(cell.date)}
                      title={`Agendar em ${cell.date.split('-').reverse().join('/')}`}
                      aria-label={`Novo agendamento dia ${cell.day}`}
                      className="rounded p-0.5 text-[#6E7785] opacity-0 transition-opacity hover:bg-[#F0F2F5] hover:text-[#111418] group-hover:opacity-100 focus:opacity-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="space-y-1">
                    {items.map((apt) => {
                      const meta = STATUS_META[apt.status];
                      return (
                        <button
                          key={apt.id}
                          type="button"
                          onClick={() => onEdit(apt)}
                          className={`block w-full truncate rounded-md border border-[#E3E6EC] bg-[#F8F9FB] px-1.5 py-1 text-left text-[11px] transition-colors hover:border-[#9A5B13] hover:bg-[#FBF7F0] ${
                            apt.status === 'cancelado' ? 'line-through opacity-55' : ''
                          }`}
                        >
                          <span className={`font-mono font-semibold tabular-nums ${meta.textClass}`}>
                            {formatTimeBR(apt.time)}
                          </span>{' '}
                          <span className="font-medium text-[#111418]">
                            {apt.vehicleModel || apt.customerName || 'Veículo'}
                          </span>
                          {apt.vehiclePlate && (
                            <span className="block truncate font-mono text-[10px] text-[#6E7785] tabular-nums">
                              {apt.vehiclePlate} · {apt.customerName.split(' ')[0]}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
