import { useMemo, useState } from 'react';
import {
  Appointment,
  ExpenseCategory,
  PaymentMethod,
  StudioExpense,
} from '../types';
import { EXPENSE_CATEGORIES, PAYMENT_METHOD_LABELS } from '../data/defaults';
import { calculateTotals, formatBRL, formatDateBR } from '../utils/whatsapp';
import { exportAppointmentsCsv, exportExpensesCsv } from '../utils/csv';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Trash2,
  X,
} from 'lucide-react';

interface FinanceViewProps {
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canExportSql?: boolean;
  appointments: Appointment[];
  expenses: StudioExpense[];
  onAddExpense: (expense: Omit<StudioExpense, 'id' | 'createdAt'>) => void;
  onDeleteExpense: (id: string) => void;
  onNotify: (msg: string) => void;
}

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

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function FinanceView({
  canCreateEdit = true,
  canDelete = true,
  canExportSql = true,
  appointments,
  expenses,
  onAddExpense,
  onDeleteExpense,
  onNotify,
}: FinanceViewProps) {
  const [periodMode, setPeriodMode] = useState<'month' | 'all'>('month');
  const [cursor, setCursor] = useState(() => {
    const first = appointments.find((a) => a.date && /^\d{4}-\d{2}/.test(a.date));
    if (first) {
      const [y, m] = first.date.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const [showAddExpense, setShowAddExpense] = useState(false);
  const [expDesc, setExpDesc] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Produtos / Insumos');
  const [expDate, setExpDate] = useState(todayISO);
  const [expAmount, setExpAmount] = useState('');
  const [expError, setExpError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}`;
  const periodSlug = periodMode === 'all' ? 'geral' : monthPrefix;

  const periodAppointments = useMemo(() => {
    return appointments.filter((apt) => {
      if (apt.recordType === 'orcamento' || apt.status === 'cancelado') return false;
      if (periodMode === 'all') return true;
      return apt.date?.startsWith(monthPrefix);
    });
  }, [appointments, monthPrefix, periodMode]);

  const periodExpenses = useMemo(() => {
    return [...expenses]
      .filter((e) => (periodMode === 'all' ? true : e.date?.startsWith(monthPrefix)))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [expenses, monthPrefix, periodMode]);

  const report = useMemo(() => {
    let expected = 0;
    let received = 0;
    const byMethod: Record<PaymentMethod, { count: number; total: number }> = {
      pix: { count: 0, total: 0 },
      credito: { count: 0, total: 0 },
      debito: { count: 0, total: 0 },
      dinheiro: { count: 0, total: 0 },
    };
    const serviceMap = new Map<string, { name: string; count: number; revenue: number }>();

    for (const apt of periodAppointments) {
      const t = calculateTotals(apt);
      const method = apt.paymentMethod ?? 'pix';
      const due = method === 'pix' ? t.totalPix : t.totalCard;
      expected += due;

      const paid =
        apt.paymentStatus === 'pago'
          ? due
          : apt.paymentStatus === 'parcial'
            ? Math.min(due, Math.max(0, Number(apt.amountPaid) || 0))
            : 0;
      received += paid;

      byMethod[method].count += 1;
      byMethod[method].total += due;

      for (const srv of apt.services) {
        const key = srv.name.trim().toLowerCase();
        const curr = serviceMap.get(key) ?? { name: srv.name, count: 0, revenue: 0 };
        curr.count += 1;
        curr.revenue += method === 'pix' ? srv.pricePix : srv.priceCard;
        serviceMap.set(key, curr);
      }
    }

    const totalExpenses = periodExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const pending = Math.max(0, Number((expected - received).toFixed(2)));
    const netReceived = Number((received - totalExpenses).toFixed(2));
    const avgTicket = periodAppointments.length > 0 ? expected / periodAppointments.length : 0;

    const topServices = Array.from(serviceMap.values()).sort(
      (a, b) => b.count - a.count || b.revenue - a.revenue
    );

    return {
      count: periodAppointments.length,
      expected,
      received,
      pending,
      totalExpenses,
      netReceived,
      avgTicket,
      byMethod,
      topServices,
    };
  }, [periodAppointments, periodExpenses]);

  const shiftMonth = (delta: number) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
    setPeriodMode('month');
  };

  const handleSubmitExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number.parseFloat(expAmount.replace(',', '.'));
    if (!expDesc.trim()) {
      setExpError('Informe a descrição da despesa.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setExpError('Informe um valor válido.');
      return;
    }
    onAddExpense({
      description: expDesc.trim(),
      category: expCategory,
      date: expDate || todayISO(),
      amount,
    });
    setExpDesc('');
    setExpAmount('');
    setExpError('');
    setShowAddExpense(false);
  };

  return (
    <div className="space-y-5">
      {/* Header & Period Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Relatório financeiro
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Faturamento, despesas do estúdio, serviços mais procurados e exportação em planilha.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg border border-[#D4D9E2] bg-white p-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Mês anterior"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-[#111418] hover:bg-[#F0F2F5]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('month')}
              className={`min-w-[132px] whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium ${
                periodMode === 'month'
                  ? 'bg-[#111418] text-white'
                  : 'text-[#525B67] hover:bg-[#F0F2F5]'
              }`}
            >
              {MONTH_NAMES[cursor.month]} {cursor.year}
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Próximo mês"
              className="inline-flex h-7 w-7 items-center justify-center rounded text-[#111418] hover:bg-[#F0F2F5]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPeriodMode('all')}
            className={`h-9 whitespace-nowrap shrink-0 rounded-lg border px-3 text-xs font-medium transition-colors ${
              periodMode === 'all'
                ? 'border-[#111418] bg-[#111418] text-white'
                : 'border-[#D4D9E2] bg-white text-[#111418] hover:bg-[#F3F5F8]'
            }`}
          >
            Todo período
          </button>

          {canExportSql && (
            <button
              type="button"
              onClick={() => {
                const list =
                  periodMode === 'all'
                    ? appointments
                    : appointments.filter((a) => a.date?.startsWith(monthPrefix));
                exportAppointmentsCsv(list, periodSlug);
                onNotify('Planilha de atendimentos (CSV) exportada');
              }}
              className="inline-flex h-9 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
            >
              <Download className="h-3.5 w-3.5" />
              CSV atendimentos
            </button>
          )}
        </div>
      </div>

      {/* 4-column flat KPI strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#0E7A46]">Recebido</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#0E7A46] tabular-nums sm:text-2xl">
            {formatBRL(report.received)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E7785] tabular-nums">
            {report.count} {report.count === 1 ? 'atendimento' : 'atendimentos'} · ticket{' '}
            {formatBRL(report.avgTicket)}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#9A5B13]">A receber</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#9A5B13] tabular-nums sm:text-2xl">
            {formatBRL(report.pending)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E7785] tabular-nums">
            Previsto total: {formatBRL(report.expected)}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#B91C1C]">Despesas</p>
          <p className="mt-1 font-mono text-xl font-semibold text-[#B91C1C] tabular-nums sm:text-2xl">
            {formatBRL(report.totalExpenses)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E7785] tabular-nums">
            {periodExpenses.length}{' '}
            {periodExpenses.length === 1 ? 'lançamento' : 'lançamentos'}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#6E7785]">Saldo em caixa</p>
          <p
            className={`mt-1 font-mono text-xl font-semibold tabular-nums sm:text-2xl ${
              report.netReceived < 0 ? 'text-[#B91C1C]' : 'text-[#111418]'
            }`}
          >
            {formatBRL(report.netReceived)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6E7785]">Recebido − despesas</p>
        </div>
      </div>

      {/* Breakdown Grid: Payment Methods + Top Services */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E3E6EC] bg-white p-5 sm:p-6">
          <h2 className="border-b border-[#ECEFF3] pb-3 font-display text-sm font-bold text-[#111418]">
            Por forma de pagamento
          </h2>
          <div className="mt-4 space-y-4">
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => {
              const item = report.byMethod[method];
              const pct = report.expected > 0 ? (item.total / report.expected) * 100 : 0;
              return (
                <div key={method} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                    <span className="font-medium text-[#111418]">
                      {PAYMENT_METHOD_LABELS[method]}
                      <span className="ml-1.5 font-normal text-[#6E7785]">
                        · {item.count} {item.count === 1 ? 'OS' : 'OSs'}
                      </span>
                    </span>
                    <span className="font-mono font-semibold text-[#111418]">
                      {formatBRL(item.total)}{' '}
                      <span className="font-normal text-[#6E7785]">({pct.toFixed(0)}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#F0F2F5]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        method === 'pix' ? 'bg-[#0E7A46]' : 'bg-[#111418] finance-bar-dark'
                      }`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
          <div className="border-b border-[#ECEFF3] px-5 py-4 sm:px-6">
            <h2 className="font-display text-sm font-bold text-[#111418]">
              Serviços mais contratados
            </h2>
          </div>
          {report.topServices.length === 0 ? (
            <p className="px-6 py-10 text-center text-xs text-[#6E7785]">
              Nenhum atendimento ativo neste período.
            </p>
          ) : (
            <div className="max-h-[260px] overflow-x-auto overflow-y-auto">
              <table className="w-full min-w-[440px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                    <th className="px-5 py-2.5 font-medium sm:px-6">Serviço</th>
                    <th className="px-3 py-2.5 text-right font-medium">Qtd.</th>
                    <th className="px-5 py-2.5 text-right font-medium sm:px-6">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2F5]">
                  {report.topServices.map((srv) => (
                    <tr key={srv.name}>
                      <td className="px-5 py-2.5 font-medium text-[#111418] sm:px-6">
                        {srv.name}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[#525B67] tabular-nums">
                        {srv.count}
                      </td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right font-mono font-medium text-[#111418] tabular-nums sm:px-6">
                        {formatBRL(srv.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Expenses Ledger */}
      <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] p-4 sm:px-6">
          <div>
            <h2 className="font-display text-sm font-bold text-[#111418]">
              Controle de despesas
            </h2>
            <p className="text-xs text-[#6E7785]">
              Produtos, insumos, água, luz, aluguel e comissões do período.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canExportSql && periodExpenses.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  exportExpensesCsv(periodExpenses, periodSlug);
                  onNotify('Planilha de despesas (CSV) exportada');
                }}
                className="inline-flex h-9 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
              >
                <Download className="h-3.5 w-3.5" />
                CSV despesas
              </button>
            )}
            {canCreateEdit && (
              <button
                type="button"
                onClick={() => setShowAddExpense((v) => !v)}
                className="inline-flex h-9 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-medium text-white hover:bg-[#232932]"
              >
                <Plus className="h-3.5 w-3.5" />
                Lançar despesa
              </button>
            )}
          </div>
        </div>

        {showAddExpense && (
          <form
            onSubmit={handleSubmitExpense}
            className="space-y-3 border-b border-[#ECEFF3] bg-[#FAFBFD] p-4 sm:px-6"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="mb-1 block text-xs font-medium text-[#525B67]">
                  Descrição
                </label>
                <input
                  type="text"
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Ex.: Shampoo automotivo 5L, boina de polimento..."
                  className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs text-[#111418] focus:border-[#9A5B13] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-medium text-[#525B67]">
                  Categoria
                </label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-white px-2.5 text-xs text-[#111418] focus:border-[#9A5B13] focus:outline-none"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#525B67]">Data</label>
                <input
                  type="date"
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-white px-2.5 font-mono text-xs text-[#111418] tabular-nums focus:border-[#9A5B13] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#525B67]">
                  Valor (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="0,00"
                  className="h-9 w-full rounded-lg border border-[#D4D9E2] bg-white px-2.5 font-mono text-xs text-[#111418] tabular-nums focus:border-[#9A5B13] focus:outline-none"
                />
              </div>
            </div>
            {expError && <p className="text-xs text-[#B91C1C]">{expError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddExpense(false);
                  setExpError('');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-3 py-1.5 text-xs font-medium text-[#525B67] hover:bg-[#F3F5F8]"
              >
                <X className="h-3.5 w-3.5" />
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-[#111418] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#232932]"
              >
                <Check className="h-3.5 w-3.5" />
                Salvar despesa
              </button>
            </div>
          </form>
        )}

        {periodExpenses.length === 0 ? (
          <p className="px-6 py-10 text-center text-xs text-[#6E7785]">
            Nenhuma despesa lançada neste período.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                  <th className="px-5 py-2.5 font-medium sm:px-6">Data</th>
                  <th className="px-4 py-2.5 font-medium">Descrição</th>
                  <th className="px-4 py-2.5 font-medium">Categoria</th>
                  <th className="px-4 py-2.5 text-right font-medium">Valor</th>
                  {canDelete && (
                    <th className="w-24 px-5 py-2.5 text-right font-medium sm:px-6">Ação</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F5]">
                {periodExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-[#FAFBFD]">
                    <td className="whitespace-nowrap px-5 py-3 font-mono text-xs text-[#525B67] tabular-nums sm:px-6">
                      {formatDateBR(exp.date)}
                    </td>
                    <td className="px-4 py-3 text-sm font-medium text-[#111418]">
                      {exp.description}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-[#525B67]">
                      {exp.category}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold text-[#B91C1C] tabular-nums">
                      -{formatBRL(exp.amount)}
                    </td>
                    {canDelete && (
                      <td className="whitespace-nowrap px-5 py-3 text-right sm:px-6">
                        {confirmDeleteId === exp.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteExpense(exp.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded bg-[#B91C1C] px-2 py-1 text-[11px] font-medium text-white"
                            >
                              Sim
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-1 text-[11px] text-[#525B67] hover:bg-[#F0F2F5]"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(exp.id)}
                            aria-label={`Excluir despesa ${exp.description}`}
                            className="rounded p-1.5 text-[#6E7785] hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
