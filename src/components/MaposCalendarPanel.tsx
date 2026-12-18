import { useCallback, useEffect, useMemo, useState } from 'react';
import type { StudioSettings } from '../types';
import { DEFAULT_STUDIO_SETTINGS } from '../data/defaults';
import {
  type DbCalendarEvent,
  fetchCalendarEvents,
  rescheduleCalendarEvent,
} from '../utils/starModulesApi';
import {
  buildReturnReminderMessage,
  buildWhatsAppUrl,
  formatBRL,
  formatDateBR,
} from '../utils/whatsapp';
import {
  Calendar,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  ClipboardList,
  ExternalLink,
  List,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  User,
  X,
} from 'lucide-react';

type CalendarViewMode = 'month' | 'week' | 'day' | 'list';
type CalendarTipo = 'todos' | 'os' | 'agendamento' | 'retorno';

interface MaposCalendarPanelProps {
  canViewFinance?: boolean;
  canCreate?: boolean;
  canEdit?: boolean;
  settings?: StudioSettings;
  onNotify?: (msg: string, isError?: boolean) => void;
  onOpenOsDetail?: (idOs: number) => void;
  onNavigateOs?: () => void;
  onNavigateAgendamentos?: () => void;
  onCreateForDate?: (dateIso: string) => void;
}

const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WEEKDAYS_FULL = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];
const MONTHS_FULL = [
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

const STATUS_OPTIONS = [
  { value: 'todos', label: 'Todos os status' },
  { value: 'aberto', label: 'Aberto' },
  { value: 'em andamento', label: 'Em Andamento' },
  { value: 'orçamento', label: 'Orçamento' },
  { value: 'aguardando peças', label: 'Aguardando Peças' },
  { value: 'finalizado', label: 'Finalizado' },
  { value: 'faturado', label: 'Faturado' },
  { value: 'cancelado', label: 'Cancelado' },
  { value: 'pendente', label: 'Agend. Pendente' },
  { value: 'confirmado', label: 'Agend. Confirmado' },
  { value: 'concluido', label: 'Agend. Concluído' },
  { value: 'retorno', label: 'Retorno / Manutenção' },
];

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(d: Date, n: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return copy;
}

function getStatusVisual(status: string, kind: 'os' | 'agendamento' | 'retorno') {
  if (kind === 'retorno') {
    return {
      chip: 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE] hover:bg-[#EDE9FE]',
      badge: 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]',
      dot: 'bg-[#6D28D9]',
      label: 'Retorno',
    };
  }
  const s = status.trim().toLowerCase();
  if (s === 'faturado' || s === 'finalizado' || s === 'concluido' || s === 'concluído') {
    return {
      chip: 'bg-[#E7F3EC] text-[#0E7A46] border-[#B7DFC9] hover:bg-[#D4ECD9]',
      badge: 'bg-[#E7F3EC] text-[#0E7A46] border-[#B7DFC9]',
      dot: 'bg-[#0E7A46]',
      label: s === 'concluido' ? 'Concluído' : status,
    };
  }
  if (s === 'cancelado') {
    return {
      chip: 'bg-[#FEE2E2] text-[#B42318] border-[#F8C2C2] hover:bg-[#FDF2F2]',
      badge: 'bg-[#FEE2E2] text-[#B42318] border-[#F8C2C2]',
      dot: 'bg-[#B91C1C]',
      label: 'Cancelado',
    };
  }
  if (s === 'orçamento' || s === 'orcamento' || s === 'pendente' || s.includes('aguardando')) {
    return {
      chip: 'bg-[#FBF4EB] text-[#9A5B13] border-[#EBD2B0] hover:bg-[#F5E7D2]',
      badge: 'bg-[#FBF4EB] text-[#9A5B13] border-[#EBD2B0]',
      dot: 'bg-[#9A5B13]',
      label: s === 'pendente' ? 'Pendente' : status,
    };
  }
  if (s === 'aberto' || s === 'em andamento' || s === 'confirmado' || kind === 'agendamento') {
    return {
      chip: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE] hover:bg-[#EFF6FF]',
      badge: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
      dot: 'bg-[#1D4ED8]',
      label: s === 'confirmado' ? 'Confirmado' : status,
    };
  }
  return {
    chip: 'bg-[#F0F2F5] text-[#525B67] border-[#DCE0E6] hover:bg-[#E9ECF1]',
    badge: 'bg-[#F0F2F5] text-[#525B67] border-[#DCE0E6]',
    dot: 'bg-[#6E7785]',
    label: status || 'Aberto',
  };
}

export function MaposCalendarPanel({
  canViewFinance = true,
  canCreate = false,
  canEdit = false,
  settings = DEFAULT_STUDIO_SETTINGS,
  onNotify,
  onOpenOsDetail,
  onNavigateOs,
  onNavigateAgendamentos,
  onCreateForDate,
}: MaposCalendarPanelProps) {
  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [tipoFilter, setTipoFilter] = useState<CalendarTipo>('todos');

  const [events, setEvents] = useState<DbCalendarEvent[]>([]);
  const [extraOsStatuses, setExtraOsStatuses] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const [selectedEvent, setSelectedEvent] = useState<DbCalendarEvent | null>(null);
  const [dayListIso, setDayListIso] = useState<string | null>(null);

  // Drag-and-drop state
  const [draggingEvent, setDraggingEvent] = useState<DbCalendarEvent | null>(null);
  const [dragOverIso, setDragOverIso] = useState<string | null>(null);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);

  // Compute visible date range for API query
  const range = useMemo(() => {
    const y = cursorDate.getFullYear();
    const m = cursorDate.getMonth();
    if (viewMode === 'month' || viewMode === 'list') {
      const firstOfMonth = new Date(y, m, 1);
      const lastOfMonth = new Date(y, m + 1, 0);
      const gridStart = addDays(firstOfMonth, -firstOfMonth.getDay());
      const gridEnd = addDays(lastOfMonth, 6 - lastOfMonth.getDay());
      return {
        start: toIsoDate(viewMode === 'list' ? firstOfMonth : gridStart),
        end: toIsoDate(viewMode === 'list' ? lastOfMonth : gridEnd),
        gridStart,
        gridEnd,
      };
    }
    if (viewMode === 'week') {
      const weekStart = addDays(cursorDate, -cursorDate.getDay());
      const weekEnd = addDays(weekStart, 6);
      return {
        start: toIsoDate(weekStart),
        end: toIsoDate(weekEnd),
        gridStart: weekStart,
        gridEnd: weekEnd,
      };
    }
    const dayStr = toIsoDate(cursorDate);
    return {
      start: dayStr,
      end: dayStr,
      gridStart: cursorDate,
      gridEnd: cursorDate,
    };
  }, [cursorDate, viewMode]);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchCalendarEvents({
        start: range.start,
        end: range.end,
        status: statusFilter,
        tipo: tipoFilter,
      });
      setEvents(res.events);
      if (Array.isArray(res.osStatuses)) setExtraOsStatuses(res.osStatuses);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar agenda.');
    } finally {
      setLoading(false);
    }
  }, [range.start, range.end, statusFilter, tipoFilter]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  // Expand events by date ISO (handles multi-day OS spans cleanly)
  const eventsByDay = useMemo(() => {
    const map = new Map<string, DbCalendarEvent[]>();
    const minDay = range.start;
    const maxDay = range.end;
    for (const ev of events) {
      let cur = parseIsoDate(ev.start < minDay ? minDay : ev.start);
      const endLimit = ev.end > maxDay ? maxDay : ev.end;
      let guard = 0;
      while (toIsoDate(cur) <= endLimit && guard < 45) {
        const iso = toIsoDate(cur);
        const list = map.get(iso);
        if (list) list.push(ev);
        else map.set(iso, [ev]);
        cur = addDays(cur, 1);
        guard++;
      }
    }
    return map;
  }, [events, range.start, range.end]);

  // Month grid days
  const monthDays = useMemo(() => {
    const arr: Date[] = [];
    let d = new Date(range.gridStart);
    while (d <= range.gridEnd) {
      arr.push(new Date(d));
      d = addDays(d, 1);
    }
    return arr;
  }, [range.gridStart, range.gridEnd]);

  // Week days
  const weekDays = useMemo(() => {
    const start = addDays(cursorDate, -cursorDate.getDay());
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursorDate]);

  // Merged status options (includes any custom statuses stored in SQLite OS table)
  const statusOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of STATUS_OPTIONS) map.set(o.value, o.label);
    for (const s of extraOsStatuses) {
      const key = s.trim().toLowerCase();
      if (key && !map.has(key)) map.set(key, s);
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [extraOsStatuses]);

  const handleNavigateStep = (dir: -1 | 1) => {
    setCursorDate((prev) => {
      if (viewMode === 'month' || viewMode === 'list') {
        return new Date(prev.getFullYear(), prev.getMonth() + dir, 1);
      }
      if (viewMode === 'week') return addDays(prev, dir * 7);
      return addDays(prev, dir);
    });
  };

  const periodTitle = useMemo(() => {
    if (viewMode === 'month' || viewMode === 'list') {
      return `${MONTHS_FULL[cursorDate.getMonth()]} de ${cursorDate.getFullYear()}`;
    }
    if (viewMode === 'week') {
      const s = weekDays[0];
      const e = weekDays[6];
      if (s.getMonth() === e.getMonth()) {
        return `${s.getDate()} a ${e.getDate()} de ${MONTHS_FULL[s.getMonth()]} de ${s.getFullYear()}`;
      }
      return `${formatDateBR(toIsoDate(s))} a ${formatDateBR(toIsoDate(e))}`;
    }
    return `${WEEKDAYS_FULL[cursorDate.getDay()]}, ${cursorDate.getDate()} de ${
      MONTHS_FULL[cursorDate.getMonth()]
    } de ${cursorDate.getFullYear()}`;
  }, [cursorDate, viewMode, weekDays]);

  const groupedListDays = useMemo(() => {
    const keys = Array.from(eventsByDay.keys()).sort();
    return keys.map((iso) => ({ iso, items: eventsByDay.get(iso) ?? [] }));
  }, [eventsByDay]);

  const dayListItems = dayListIso ? eventsByDay.get(dayListIso) ?? [] : [];

  const canDragEvent = useCallback(
    (ev: DbCalendarEvent) => canEdit && (ev.kind === 'os' || ev.kind === 'agendamento'),
    [canEdit]
  );

  const handleDropOnDay = useCallback(
    async (targetIso: string) => {
      setDragOverIso(null);
      const ev = draggingEvent;
      setDraggingEvent(null);
      if (!ev || !canDragEvent(ev) || ev.kind === 'retorno') return;
      if (ev.start === targetIso) return;

      const prevEvents = events;
      const oldStart = parseIsoDate(ev.start);
      const oldEnd = parseIsoDate(ev.end);
      const durationDays = Math.max(
        0,
        Math.round((oldEnd.getTime() - oldStart.getTime()) / 86400000)
      );
      const optimisticEnd = toIsoDate(addDays(parseIsoDate(targetIso), durationDays));

      setError('');
      setReschedulingId(ev.id);
      setEvents((cur) =>
        cur.map((item) =>
          item.id === ev.id ? { ...item, start: targetIso, end: optimisticEnd } : item
        )
      );

      try {
        const res = await rescheduleCalendarEvent({
          kind: ev.kind,
          id: ev.sourceId,
          newDate: targetIso,
        });
        setEvents((cur) =>
          cur.map((item) =>
            item.id === ev.id ? { ...item, start: res.start, end: res.end } : item
          )
        );
        const label =
          ev.kind === 'os'
            ? `OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
            : `Agendamento #${ev.sourceId}`;
        onNotify?.(`${label} reagendado para ${formatDateBR(res.start)}`);
      } catch (err) {
        setEvents(prevEvents);
        const msg = err instanceof Error ? err.message : 'Não foi possível reagendar o evento.';
        setError(msg);
        onNotify?.(msg, true);
      } finally {
        setReschedulingId(null);
      }
    },
    [canDragEvent, draggingEvent, events, onNotify]
  );

  return (
    <section
      aria-label="Agenda de OS e Agendamentos"
      className="min-w-0 rounded-xl border border-[#E3E6EC] bg-white"
    >
      {/* Header Toolbar (MapOS painel.php style) */}
      <div className="flex flex-col gap-3 border-b border-[#ECEFF3] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]">
              <Calendar className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-[#111418] sm:text-base">
                Agenda de Ordens de Serviço e Atendimentos
              </h2>
              <p className="text-xs text-[#6E7785]">
                <span className="tabular-nums font-medium text-[#111418]">{events.length}</span>{' '}
                registro(s) no período exibido
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Tipo filter */}
            <select
              value={tipoFilter}
              onChange={(e) => setTipoFilter(e.target.value as CalendarTipo)}
              aria-label="Filtrar por tipo"
              className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs font-medium text-[#111418] outline-none focus:border-[#9A5B13]"
            >
              <option value="todos">Todos (OS + Agend. + Retornos)</option>
              <option value="os">Somente OS</option>
              <option value="agendamento">Somente Agendamentos</option>
              <option value="retorno">Somente Retornos</option>
            </select>

            {/* Status filter (MapOS signature feature) */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrar por status"
              className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs font-medium text-[#111418] outline-none focus:border-[#9A5B13]"
            >
              {statusOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadEvents()}
              disabled={loading}
              title="Atualizar agenda"
              aria-label="Atualizar agenda"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCE0E6] bg-white text-[#525B67] transition-colors hover:bg-[#F5F6F8] hover:text-[#111418] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Navigation + Period Title + View Switcher */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleNavigateStep(-1)}
              aria-label="Período anterior"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE0E6] bg-white text-[#525B67] hover:bg-[#F5F6F8] hover:text-[#111418]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setCursorDate(new Date())}
              className="inline-flex h-8 items-center rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold text-[#111418] hover:bg-[#F5F6F8]"
            >
              Hoje
            </button>
            <button
              type="button"
              onClick={() => handleNavigateStep(1)}
              aria-label="Próximo período"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE0E6] bg-white text-[#525B67] hover:bg-[#F5F6F8] hover:text-[#111418]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <h3 className="ml-2 font-display text-sm font-bold text-[#111418] sm:text-base">
              {periodTitle}
            </h3>
          </div>

          <div
            role="tablist"
            aria-label="Modo de visualização da agenda"
            className="inline-flex self-start rounded-lg bg-[#F0F2F5] p-1 text-xs sm:self-auto"
          >
            {(
              [
                { id: 'month', label: 'Mês' },
                { id: 'week', label: 'Semana' },
                { id: 'day', label: 'Dia' },
                { id: 'list', label: 'Lista' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={viewMode === tab.id}
                onClick={() => setViewMode(tab.id)}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 font-semibold whitespace-nowrap transition-colors ${
                  viewMode === tab.id
                    ? 'bg-white text-[#111418]'
                    : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                {tab.id === 'list' && <List className="h-3.5 w-3.5" />}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Status Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#525B67]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#0E7A46]" />
            <span>Faturado / Finalizado / Concluído</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#1D4ED8]" />
            <span>Aberto / Em Andamento / Confirmado</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#9A5B13]" />
            <span>Orçamento / Pendente</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#6D28D9]" />
            <span>Retorno / Manutenção</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#B91C1C]" />
            <span>Cancelado</span>
          </span>
        </div>
      </div>

      {error && (
        <div className="border-b border-[#F8C2C2] bg-[#FEE2E2] px-4 py-2.5 text-xs text-[#B42318]">
          {error}
        </div>
      )}

      {/* Calendar Body */}
      <div className="relative">
        {loading && events.length === 0 && (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-[#6E7785]">
            <Loader2 className="h-4 w-4 animate-spin text-[#9A5B13]" />
            <span>Carregando eventos da agenda...</span>
          </div>
        )}

        {/* MONTH VIEW */}
        {viewMode === 'month' && (!loading || events.length > 0) && (
          <div className="overflow-x-auto">
            <div className="min-w-[680px]">
              <div className="grid grid-cols-7 border-b border-[#ECEFF3] bg-[#FAFBFD]">
                {WEEKDAYS_SHORT.map((dayName) => (
                  <div
                    key={dayName}
                    className="px-2 py-2 text-center text-[11px] font-semibold text-[#6E7785]"
                  >
                    {dayName}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-[#ECEFF3]">
                {monthDays.map((day) => {
                  const iso = toIsoDate(day);
                  const isCurrentMonth = day.getMonth() === cursorDate.getMonth();
                  const isToday = iso === todayIso;
                  const items = eventsByDay.get(iso) ?? [];
                  const maxVisible = 3;
                  const overflow = items.length - maxVisible;

                  const isDropTarget = dragOverIso === iso && Boolean(draggingEvent);

                  return (
                    <div
                      key={iso}
                      onDragOver={(e) => {
                        if (!draggingEvent) return;
                        e.preventDefault();
                        if (dragOverIso !== iso) setDragOverIso(iso);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          if (dragOverIso === iso) setDragOverIso(null);
                        }
                      }}
                      onDrop={(e) => {
                        if (!draggingEvent) return;
                        e.preventDefault();
                        void handleDropOnDay(iso);
                      }}
                      className={`group flex min-h-[104px] flex-col p-1.5 transition-colors ${
                        isDropTarget
                          ? 'bg-[#FBF4EB] ring-2 ring-inset ring-[#9A5B13]'
                          : isCurrentMonth
                            ? 'bg-white'
                            : 'bg-[#FAFBFD]'
                      } ${isToday && !isDropTarget ? 'ring-1 ring-inset ring-[#9A5B13]' : ''}`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCursorDate(day);
                            setViewMode('day');
                          }}
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                            isToday
                              ? 'bg-[#9A5B13] text-white'
                              : isCurrentMonth
                                ? 'text-[#111418] hover:bg-[#F0F2F5]'
                                : 'text-[#9AA3AF] hover:bg-[#F0F2F5]'
                          }`}
                        >
                          {day.getDate()}
                        </button>
                        {canCreate && onCreateForDate && (
                          <button
                            type="button"
                            onClick={() => onCreateForDate(iso)}
                            title={`Novo registro em ${formatDateBR(iso)}`}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-[#9AA3AF] opacity-0 transition-opacity hover:bg-[#F0F2F5] hover:text-[#111418] group-hover:opacity-100 focus:opacity-100"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      <div className="space-y-1">
                        {items.slice(0, maxVisible).map((ev) => {
                          const vis = getStatusVisual(ev.status, ev.kind);
                          const draggable = canDragEvent(ev);
                          const isMoving = reschedulingId === ev.id;
                          return (
                            <button
                              key={`${iso}-${ev.id}`}
                              type="button"
                              draggable={draggable}
                              onDragStart={(e) => {
                                if (!draggable) return;
                                setDraggingEvent(ev);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', ev.id);
                              }}
                              onDragEnd={() => {
                                setDraggingEvent(null);
                                setDragOverIso(null);
                              }}
                              onClick={() => setSelectedEvent(ev)}
                              title={`${ev.title} — ${vis.label}${
                                draggable ? ' (arraste para reagendar)' : ''
                              }`}
                              className={`flex w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 text-left text-[10.5px] font-medium transition-colors ${
                                draggable ? 'cursor-grab active:cursor-grabbing' : ''
                              } ${isMoving ? 'opacity-60' : ''} ${vis.chip}`}
                            >
                              {ev.timeStart && (
                                <span className="shrink-0 font-mono text-[10px] opacity-80 tabular-nums">
                                  {ev.timeStart}
                                </span>
                              )}
                              <span className="truncate">{ev.title}</span>
                            </button>
                          );
                        })}
                        {overflow > 0 && (
                          <button
                            type="button"
                            onClick={() => setDayListIso(iso)}
                            className="w-full rounded px-1.5 py-0.5 text-left text-[10.5px] font-semibold text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]"
                          >
                            +{overflow} mais
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* WEEK VIEW */}
        {viewMode === 'week' && (!loading || events.length > 0) && (
          <div className="overflow-x-auto">
            <div className="grid min-w-[760px] grid-cols-7 divide-x divide-[#ECEFF3]">
              {weekDays.map((day) => {
                const iso = toIsoDate(day);
                const isToday = iso === todayIso;
                const items = eventsByDay.get(iso) ?? [];
                const isDropTarget = dragOverIso === iso && Boolean(draggingEvent);
                return (
                  <div
                    key={iso}
                    onDragOver={(e) => {
                      if (!draggingEvent) return;
                      e.preventDefault();
                      if (dragOverIso !== iso) setDragOverIso(iso);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        if (dragOverIso === iso) setDragOverIso(null);
                      }
                    }}
                    onDrop={(e) => {
                      if (!draggingEvent) return;
                      e.preventDefault();
                      void handleDropOnDay(iso);
                    }}
                    className={`group flex min-h-[260px] flex-col transition-colors ${
                      isDropTarget ? 'bg-[#FBF4EB] ring-2 ring-inset ring-[#9A5B13]' : 'bg-white'
                    }`}
                  >
                    <div
                      className={`relative border-b border-[#ECEFF3] px-2 py-2.5 text-center ${
                        isToday ? 'bg-[#FBF4EB]' : 'bg-[#FAFBFD]'
                      }`}
                    >
                      <p className="text-[11px] font-medium text-[#6E7785]">
                        {WEEKDAYS_SHORT[day.getDay()]}
                      </p>
                      <p
                        className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                          isToday ? 'text-[#9A5B13]' : 'text-[#111418]'
                        }`}
                      >
                        {String(day.getDate()).padStart(2, '0')}
                      </p>
                      {canCreate && onCreateForDate && (
                        <button
                          type="button"
                          onClick={() => onCreateForDate(iso)}
                          title={`Novo registro em ${formatDateBR(iso)}`}
                          className="absolute top-1.5 right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-[#9AA3AF] opacity-0 transition-opacity hover:bg-[#F0F2F5] hover:text-[#111418] group-hover:opacity-100 focus:opacity-100"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <div className="flex-1 space-y-1.5 p-2">
                      {items.length === 0 ? (
                        <p className="py-4 text-center text-[10.5px] text-[#9AA3AF]">Livre</p>
                      ) : (
                        items.map((ev) => {
                          const vis = getStatusVisual(ev.status, ev.kind);
                          const draggable = canDragEvent(ev);
                          const isMoving = reschedulingId === ev.id;
                          return (
                            <button
                              key={`${iso}-${ev.id}`}
                              type="button"
                              draggable={draggable}
                              onDragStart={(e) => {
                                if (!draggable) return;
                                setDraggingEvent(ev);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', ev.id);
                              }}
                              onDragEnd={() => {
                                setDraggingEvent(null);
                                setDragOverIso(null);
                              }}
                              onClick={() => setSelectedEvent(ev)}
                              title={draggable ? 'Arraste para outro dia para reagendar' : undefined}
                              className={`block w-full rounded-lg border p-2 text-left transition-colors ${
                                draggable ? 'cursor-grab active:cursor-grabbing' : ''
                              } ${isMoving ? 'opacity-60' : ''} ${vis.chip}`}
                            >
                              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold opacity-85">
                                <span className="font-mono tabular-nums">
                                  {ev.kind === 'os'
                                    ? `OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                                    : ev.kind === 'retorno'
                                      ? `Ret. OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                                      : ev.timeStart || 'Agend.'}
                                </span>
                                <span className="truncate">{vis.label}</span>
                              </div>
                              <p className="mt-0.5 truncate text-[11px] font-bold">
                                {ev.clienteNome}
                              </p>
                              {(ev.veiculo || ev.placa) && (
                                <p className="truncate text-[10px] opacity-80">
                                  {[ev.veiculo, ev.placa].filter(Boolean).join(' · ')}
                                </p>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* DAY VIEW */}
        {viewMode === 'day' && (!loading || events.length > 0) && (
          <div className="p-4 sm:p-5">
            {(() => {
              const iso = toIsoDate(cursorDate);
              const items = eventsByDay.get(iso) ?? [];
              if (items.length === 0) {
                return (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-[#ECEFF3] bg-[#FAFBFD] py-12 text-center">
                    <Calendar className="h-6 w-6 text-[#9AA3AF]" />
                    <p className="mt-2 text-sm font-semibold text-[#111418]">
                      Nenhum evento para {formatDateBR(iso)}
                    </p>
                    <p className="mt-0.5 text-xs text-[#6E7785]">
                      Nenhuma OS ou agendamento encontrado com os filtros atuais.
                    </p>
                    {canCreate && onCreateForDate && (
                      <button
                        type="button"
                        onClick={() => onCreateForDate(iso)}
                        className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white hover:bg-[#232932]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Novo orçamento nesta data</span>
                      </button>
                    )}
                  </div>
                );
              }
              return (
                <div className="space-y-2.5">
                  {items.map((ev) => {
                    const vis = getStatusVisual(ev.status, ev.kind);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEvent(ev)}
                        className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 text-left transition-colors hover:border-[#9A5B13]/50 hover:bg-[#FAFBFD]"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${vis.dot}`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#111418] tabular-nums">
                                {ev.kind === 'os'
                                  ? `OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                                  : ev.kind === 'retorno'
                                    ? `Retorno OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                                    : ev.timeStart
                                      ? `${ev.timeStart}${ev.timeEnd ? ` – ${ev.timeEnd}` : ''}`
                                      : 'Agendamento'}
                              </span>
                              <span className="truncate text-sm font-semibold text-[#111418]">
                                {ev.clienteNome}
                              </span>
                              <span
                                className={`inline-flex rounded border px-1.5 py-0.5 text-[10.5px] font-semibold ${vis.badge}`}
                              >
                                {vis.label}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-xs text-[#6E7785]">
                              {[ev.veiculo, ev.placa, ev.servico].filter(Boolean).join(' · ') ||
                                'Sem detalhes adicionais'}
                            </p>
                          </div>
                        </div>
                        {canViewFinance && ev.valorTotal > 0 && (
                          <span className="shrink-0 font-mono text-sm font-bold text-[#111418] tabular-nums">
                            {formatBRL(ev.valorTotal)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {/* LIST VIEW (MapOS listMonth style) */}
        {viewMode === 'list' && (!loading || events.length > 0) && (
          <div className="divide-y divide-[#ECEFF3]">
            {groupedListDays.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#6E7785]">
                Nenhum evento encontrado em {MONTHS_FULL[cursorDate.getMonth()]} de{' '}
                {cursorDate.getFullYear()}.
              </div>
            ) : (
              groupedListDays.map(({ iso, items }) => {
                const dt = parseIsoDate(iso);
                return (
                  <div key={iso}>
                    <div className="flex items-center justify-between bg-[#FAFBFD] px-4 py-2 text-xs font-semibold text-[#111418] sm:px-5">
                      <span>
                        {WEEKDAYS_FULL[dt.getDay()]}, {formatDateBR(iso)}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-[#6E7785] tabular-nums">
                        {items.length} item(ns)
                      </span>
                    </div>
                    <div className="divide-y divide-[#ECEFF3]">
                      {items.map((ev) => {
                        const vis = getStatusVisual(ev.status, ev.kind);
                        return (
                          <button
                            key={`${iso}-${ev.id}`}
                            type="button"
                            onClick={() => setSelectedEvent(ev)}
                            className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-[#FAFBFD] sm:px-5"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${vis.dot}`}
                                aria-hidden="true"
                              />
                              <span className="w-24 shrink-0 font-mono text-xs font-semibold text-[#525B67] tabular-nums">
                                {ev.kind === 'os'
                                  ? `OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                                  : ev.kind === 'retorno'
                                    ? `Ret. OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                                    : ev.timeStart || 'Agend.'}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-[#111418] sm:text-sm">
                                  {ev.clienteNome}
                                  {(ev.veiculo || ev.placa) && (
                                    <span className="font-normal text-[#6E7785]">
                                      {' '}
                                      · {[ev.veiculo, ev.placa].filter(Boolean).join(' ')}
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-3">
                              {canViewFinance && ev.valorTotal > 0 && (
                                <span className="font-mono text-xs font-semibold text-[#111418] tabular-nums">
                                  {formatBRL(ev.valorTotal)}
                                </span>
                              )}
                              <span
                                className={`inline-flex rounded border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${vis.badge}`}
                              >
                                {vis.label}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Event Detail Modal (MapOS "Visualizar OS" style) */}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/45 p-4 backdrop-blur-xs"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedEvent.title}
            className="w-full max-w-lg rounded-xl border border-[#E3E6EC] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const ev = selectedEvent;
              const vis = getStatusVisual(ev.status, ev.kind);
              const waUrl = ev.clienteTelefone
                ? buildWhatsAppUrl(
                    ev.clienteTelefone,
                    ev.kind === 'retorno'
                      ? buildReturnReminderMessage(
                          ev.clienteNome,
                          ev.veiculo,
                          ev.origemData || '',
                          settings
                        )
                      : `Olá ${ev.clienteNome}! Sobre ${
                          ev.kind === 'os'
                            ? `sua OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                            : `seu agendamento em ${formatDateBR(ev.start)}`
                        }.`
                  )
                : '';

              return (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-[#ECEFF3] pb-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-mono text-xs font-bold tabular-nums ${
                            ev.kind === 'retorno' ? 'text-[#6D28D9]' : 'text-[#9A5B13]'
                          }`}
                        >
                          {ev.kind === 'os'
                            ? `OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                            : ev.kind === 'retorno'
                              ? `Retorno · OS ${String(ev.numeroOs ?? ev.sourceId).padStart(2, '0')}`
                              : `Agendamento #${ev.sourceId}`}
                        </span>
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${vis.badge}`}
                        >
                          {vis.label}
                        </span>
                      </div>
                      <h3 className="mt-1 font-display text-lg font-bold text-[#111418]">
                        {ev.clienteNome}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedEvent(null)}
                      aria-label="Fechar"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DCE0E6] text-[#525B67] hover:bg-[#F5F6F8]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                    <div className="flex items-start gap-2 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-2.5">
                      <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9A5B13]" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-[#6E7785]">Cliente</p>
                        <p className="truncate font-semibold text-[#111418]">{ev.clienteNome}</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-2.5">
                      <Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9A5B13]" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-[#6E7785]">Telefone</p>
                        <p className="truncate font-mono font-semibold text-[#111418] tabular-nums">
                          {ev.clienteTelefone || '—'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-2.5">
                      <Car className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9A5B13]" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-[#6E7785]">Veículo</p>
                        <p className="truncate font-semibold text-[#111418]">
                          {[ev.veiculo, ev.placa].filter(Boolean).join(' · ') || '—'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-2.5">
                      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9A5B13]" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-[#6E7785]">
                          {ev.kind === 'retorno' ? 'Previsão de retorno' : 'Período'}
                        </p>
                        <p className="font-mono font-semibold text-[#111418] tabular-nums">
                          {formatDateBR(ev.start)}
                          {ev.end !== ev.start ? ` → ${formatDateBR(ev.end)}` : ''}
                          {ev.timeStart ? ` · ${ev.timeStart}` : ''}
                        </p>
                      </div>
                    </div>
                  </div>

                  {canViewFinance && ev.valorTotal > 0 && (
                    <div className="flex items-center justify-between rounded-lg border border-[#B7DFC9] bg-[#E7F3EC] px-3.5 py-2.5">
                      <span className="text-xs font-semibold text-[#0E7A46]">
                        {ev.kind === 'os' ? 'Valor total da OS' : 'Valor estimado do serviço'}
                      </span>
                      <span className="font-mono text-base font-bold text-[#0E7A46] tabular-nums">
                        {formatBRL(ev.valorTotal)}
                      </span>
                    </div>
                  )}

                  {ev.servico && (
                    <div className="text-xs">
                      <p className="mb-1 font-semibold text-[#525B67]">Serviço / Descrição</p>
                      <p className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-2.5 text-[#111418]">
                        {ev.servico}
                      </p>
                    </div>
                  )}

                  {ev.observacoes && (
                    <div className="text-xs">
                      <p className="mb-1 font-semibold text-[#525B67]">Observações</p>
                      <p className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-2.5 text-[#525B67]">
                        {ev.observacoes}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEFF3] pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {(ev.kind === 'os' || ev.kind === 'retorno') && onOpenOsDetail && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEvent(null);
                            onOpenOsDetail(ev.sourceId);
                          }}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white hover:bg-[#232932]"
                        >
                          <ClipboardList className="h-3.5 w-3.5" />
                          <span>
                            {ev.kind === 'retorno' ? 'Abrir OS de origem' : 'Visualizar OS completa'}
                          </span>
                        </button>
                      )}
                      {ev.kind === 'agendamento' && onNavigateAgendamentos && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEvent(null);
                            onNavigateAgendamentos();
                          }}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white hover:bg-[#232932]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Abrir Agendamentos</span>
                        </button>
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0E7A46] px-3 text-xs font-semibold text-white hover:bg-[#0B6338]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>
                            {ev.kind === 'retorno' ? 'Enviar lembrete' : 'WhatsApp'}
                          </span>
                        </a>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {ev.kind === 'os' && onNavigateOs && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedEvent(null);
                            onNavigateOs();
                          }}
                          className="inline-flex h-9 items-center rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] hover:bg-[#F5F6F8]"
                        >
                          Ver lista de OS
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedEvent(null)}
                        className="inline-flex h-9 items-center rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold text-[#111418] hover:bg-[#F5F6F8]"
                      >
                        Fechar
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Overflow Day List Modal ("+N mais") */}
      {dayListIso && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/45 p-4 backdrop-blur-xs"
          onClick={() => setDayListIso(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-xl border border-[#E3E6EC] bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-[#ECEFF3] pb-2.5">
              <h3 className="font-display text-sm font-bold text-[#111418]">
                Eventos de {formatDateBR(dayListIso)} ({dayListItems.length})
              </h3>
              <button
                type="button"
                onClick={() => setDayListIso(null)}
                aria-label="Fechar"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE0E6] text-[#525B67] hover:bg-[#F5F6F8]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="max-h-[60vh] space-y-1.5 overflow-y-auto">
              {dayListItems.map((ev) => {
                const vis = getStatusVisual(ev.status, ev.kind);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setDayListIso(null);
                      setSelectedEvent(ev);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium ${vis.chip}`}
                  >
                    <span className="truncate">{ev.title}</span>
                    <span className="shrink-0 text-[10.5px] font-semibold">{vis.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
