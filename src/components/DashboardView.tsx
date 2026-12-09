import { useCallback, useEffect, useState } from 'react';
import type { ActiveView, DbOsDetail, UserPermissions } from '../types';
import { type DbDashboardData, fetchDashboard } from '../utils/starModulesApi';
import { fetchDbOsDetail } from '../utils/starDbApi';
import { formatBRL, formatDateBR } from '../utils/whatsapp';
import { OsDetailModal } from './OsDetailModal';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Car,
  ClipboardCheck,
  ClipboardList,
  Package,
  Receipt,
  RefreshCw,
  Users,
  Wrench,
} from 'lucide-react';

interface DashboardViewProps {
  permissions?: UserPermissions;
  isAdmin?: boolean;
  onNavigate: (view: ActiveView) => void;
  onOpenDbOsInEditor: (os: DbOsDetail) => void;
  onCreateNewVoucher: () => void;
  onCountsLoaded?: (counts: DbDashboardData['counts']) => void;
}

const MONTH_ABBR: Record<string, string> = {
  '01': 'Jan',
  '02': 'Fev',
  '03': 'Mar',
  '04': 'Abr',
  '05': 'Mai',
  '06': 'Jun',
  '07': 'Jul',
  '08': 'Ago',
  '09': 'Set',
  '10': 'Out',
  '11': 'Nov',
  '12': 'Dez',
};

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  if (!y || !m) return ym;
  return `${MONTH_ABBR[m] ?? m}/${y.slice(2)}`;
}

function formatDateTimeShort(raw: string | null): string {
  if (!raw) return '—';
  const datePart = raw.slice(0, 10);
  const timePart = raw.length >= 16 ? raw.slice(11, 16) : '';
  const br = /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? formatDateBR(datePart) : datePart;
  return timePart ? `${br} · ${timePart}` : br;
}

function getOsStatusBadge(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'faturado' || s === 'finalizado') {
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

function getAgStatusBadge(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'confirmado' || s === 'concluido') {
    return 'bg-[#E7F3EC] text-[#0E7A46] border-[#B7DFC9]';
  }
  if (s === 'cancelado') {
    return 'bg-[#FEE2E2] text-[#B42318] border-[#F8C2C2]';
  }
  return 'bg-[#FBF4EB] text-[#9A5B13] border-[#EBD2B0]';
}

const AG_STATUS_LABEL: Record<string, string> = {
  pendente: 'Pendente',
  confirmado: 'Confirmado',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

export function DashboardView({
  permissions,
  isAdmin = true,
  onNavigate,
  onOpenDbOsInEditor,
  onCreateNewVoucher,
  onCountsLoaded,
}: DashboardViewProps) {
  const hasPerm = (key: keyof UserPermissions) =>
    isAdmin || !permissions || Boolean(permissions[key]);
  const canViewFinance = hasPerm('verFinanceiro');
  const canViewOs = hasPerm('os');
  const canUseEditor = hasPerm('editor') && hasPerm('criarEditar');
  const [data, setData] = useState<DbDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // OS detail modal
  const [selectedOsId, setSelectedOsId] = useState<number | null>(null);
  const [osDetail, setOsDetail] = useState<DbOsDetail | null>(null);
  const [osLoading, setOsLoading] = useState(false);
  const [osError, setOsError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const dash = await fetchDashboard();
      setData(dash);
      onCountsLoaded?.(dash.counts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar painel inicial.');
    } finally {
      setLoading(false);
    }
  }, [onCountsLoaded]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleOpenOs = useCallback(async (idOs: number) => {
    setSelectedOsId(idOs);
    setOsDetail(null);
    setOsError('');
    setOsLoading(true);
    try {
      const detail = await fetchDbOsDetail(idOs);
      setOsDetail(detail);
    } catch (err) {
      setOsError(err instanceof Error ? err.message : 'Não foi possível carregar a OS.');
    } finally {
      setOsLoading(false);
    }
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-xl border border-[#E3E6EC] bg-white" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-[#E3E6EC] bg-white" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-[#E3E6EC] bg-white" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-[#F8C2C2] bg-[#FEE2E2] p-5 text-sm text-[#B42318]">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#F8C2C2] bg-white px-3 py-1.5 text-xs font-semibold text-[#B42318] hover:bg-[#FAFBFD]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { counts, finance, monthlySeries, paymentBreakdown, recentOs, recentAgendamentos, topServices, lowStockProducts, maintenances, emitente } = data;

  const maxMonthly = Math.max(
    1,
    ...monthlySeries.map((m) => Math.max(m.receitas, m.despesas))
  );
  const totalPayments = Math.max(
    1,
    paymentBreakdown.reduce((s, p) => s + p.total, 0)
  );

  const allShortcuts: Array<{
    id: ActiveView;
    permKey: keyof UserPermissions;
    label: string;
    value: number;
    sub: string;
    icon: typeof Users;
    alert?: boolean;
  }> = [
    {
      id: 'clientes',
      permKey: 'clientes',
      label: 'Clientes',
      value: counts.clientes,
      sub: `Próximo cadastro Nº ${counts.proximoNumeroCadastro}`,
      icon: Users,
    },
    {
      id: 'veiculos',
      permKey: 'veiculos',
      label: 'Veículos',
      value: counts.veiculos,
      sub: 'Tabela carros vinculada',
      icon: Car,
    },
    {
      id: 'produtos',
      permKey: 'produtos',
      label: 'Produtos',
      value: counts.produtos,
      sub:
        counts.produtosEstoqueBaixo > 0
          ? `${counts.produtosEstoqueBaixo} em estoque mínimo`
          : 'Estoque em dia',
      icon: Package,
      alert: counts.produtosEstoqueBaixo > 0,
    },
    {
      id: 'agendamentos',
      permKey: 'agendamentos',
      label: 'Agendamentos',
      value: counts.agendamentos,
      sub: `${counts.agendamentosAtivos} ativo(s)`,
      icon: CalendarClock,
    },
    {
      id: 'os',
      permKey: 'os',
      label: 'Ordens de Serviço',
      value: counts.osTotal,
      sub: `Próx. OS ${String(counts.proximoNumeroOs).padStart(2, '0')} · ${counts.osFaturadas} fat.`,
      icon: ClipboardList,
    },
    {
      id: 'lancamentos',
      permKey: 'lancamentos',
      label: 'Lançamentos',
      value: counts.lancamentos,
      sub:
        counts.lancamentosAbertos > 0
          ? `${counts.lancamentosAbertos} em aberto`
          : 'Todos baixados',
      icon: Receipt,
      alert: counts.lancamentosAbertos > 0,
    },
  ];
  const moduleShortcuts = allShortcuts.filter((m) => hasPerm(m.permKey));

  // SVG chart layout
  const chartW = 640;
  const chartH = 190;
  const padL = 12;
  const padR = 12;
  const padT = 18;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const slotW = monthlySeries.length > 0 ? plotW / monthlySeries.length : plotW;
  const barW = Math.max(12, Math.min(34, slotW * 0.56));

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <section className="flex flex-col gap-4 rounded-xl border border-[#E3E6EC] bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418]">
            {emitente?.nomeFantasia || emitente?.nome || 'STAR STUDIO CAR'}
          </h1>
          <p className="mt-1 text-xs text-[#525B67]">
            {[
              emitente?.cnpj ? `CNPJ ${emitente.cnpj}` : '',
              emitente?.cidade && emitente?.uf ? `${emitente.cidade}/${emitente.uf}` : '',
              'Visão geral integrada ao banco SQL',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#F7F8FA] hover:text-[#111418]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
          {canViewOs && (
            <button
              type="button"
              onClick={() => onNavigate('os')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] transition-colors hover:bg-[#F0F2F5]"
            >
              <ClipboardList className="h-3.5 w-3.5 text-[#9A5B13]" />
              <span>Ordens de Serviço</span>
            </button>
          )}
          {canUseEditor && (
            <button
              type="button"
              onClick={onCreateNewVoucher}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>Comprovante / WhatsApp</span>
            </button>
          )}
        </div>
      </section>

      {/* Primary 4-Column Flat KPI Strip */}
      <section className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-[#6E7785]">Clientes cadastrados</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#111418] tabular-nums">
            {counts.clientes}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#9A5B13] tabular-nums">
            Sequência 1 a {counts.proximoNumeroCadastro - 1} · Próx. #{counts.proximoNumeroCadastro}
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-[#6E7785]">Veículos registrados</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#111418] tabular-nums">
            {counts.veiculos}
          </p>
          <p className="mt-1 text-[11px] text-[#6E7785]">
            {counts.servicos} serviços no catálogo SQL
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-[#6E7785]">Ordens de Serviço</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#111418] tabular-nums">
            {counts.osTotal}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#525B67] tabular-nums">
            Seq. 01 a {String(Math.max(1, counts.proximoNumeroOs - 1)).padStart(2, '0')} · Próx. OS{' '}
            {String(counts.proximoNumeroOs).padStart(2, '0')}
          </p>
        </div>

        {canViewFinance ? (
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-[#6E7785]">Saldo realizado</p>
            <p
              className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                finance.saldoRealizado >= 0 ? 'text-[#0E7A46]' : 'text-[#B42318]'
              }`}
            >
              {formatBRL(finance.saldoRealizado)}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[#6E7785] tabular-nums">
              {finance.receitasAbertas > 0
                ? `${formatBRL(finance.receitasAbertas)} a receber`
                : `${counts.lancamentos} lançamentos baixados`}
            </p>
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-[#6E7785]">Agendamentos ativos</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-[#9A5B13] tabular-nums">
              {counts.agendamentosAtivos}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[#6E7785] tabular-nums">
              {counts.agendamentos} registros na agenda SQL
            </p>
          </div>
        )}
      </section>

      {/* Module Shortcuts Grid */}
      {moduleShortcuts.length > 0 && (
        <section aria-label="Acesso rápido aos módulos">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {moduleShortcuts.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onNavigate(m.id)}
                  className="group flex flex-col justify-between rounded-xl border border-[#E3E6EC] bg-white p-3.5 text-left transition-colors hover:border-[#9A5B13]/50 hover:bg-[#FAFBFD]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
                        m.alert
                          ? 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]'
                          : 'border-[#ECEFF3] bg-[#F7F8FA] text-[#525B67] group-hover:text-[#9A5B13]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#CBD2DC] transition-transform group-hover:translate-x-0.5 group-hover:text-[#9A5B13]" />
                  </div>
                  <div className="mt-3">
                    <p className="font-mono text-lg font-bold text-[#111418] tabular-nums">
                      {m.value}
                    </p>
                    <p className="truncate text-xs font-semibold text-[#111418]">{m.label}</p>
                    <p className="mt-0.5 truncate text-[11px] text-[#6E7785]">{m.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Financial Charts Row: Monthly SVG Bar Chart + Payment Methods */}
      {canViewFinance && (
      <section className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E3E6EC] bg-white p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#111418]">
                Movimentação financeira mensal
              </h2>
              <p className="text-xs text-[#6E7785]">
                Últimos {monthlySeries.length} meses com lançamentos registrados
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-[#525B67]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0E7A46]" />
                Receitas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#B42318]" />
                Despesas
              </span>
            </div>
          </div>

          {monthlySeries.length === 0 ? (
            <div className="py-14 text-center text-xs text-[#6E7785]">
              Nenhum lançamento mensal encontrado no banco.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="h-48 w-full min-w-[460px]"
                role="img"
                aria-label="Gráfico de receitas e despesas mensais"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padT + plotH * (1 - t);
                  return (
                    <line
                      key={t}
                      x1={padL}
                      x2={chartW - padR}
                      y1={y}
                      y2={y}
                      className="stroke-[#ECEFF3]"
                      strokeWidth="1"
                    />
                  );
                })}
                {monthlySeries.map((m, idx) => {
                  const cx = padL + slotW * idx + slotW / 2;
                  const recH = Math.max(2, (m.receitas / maxMonthly) * plotH);
                  const despH = m.despesas > 0 ? Math.max(2, (m.despesas / maxMonthly) * plotH) : 0;
                  const hasDesp = m.despesas > 0;
                  const rw = hasDesp ? Math.max(8, barW * 0.55) : barW;
                  const dw = hasDesp ? Math.max(6, barW * 0.4) : 0;
                  const rx = hasDesp ? cx - (rw + dw + 2) / 2 : cx - rw / 2;
                  const dx = rx + rw + 2;

                  return (
                    <g key={m.ym}>
                      <rect
                        x={rx}
                        y={padT + plotH - recH}
                        width={rw}
                        height={recH}
                        rx={3}
                        className="fill-[#0E7A46] opacity-90 transition-opacity hover:opacity-100"
                      >
                        <title>
                          {formatMonthLabel(m.ym)} · Receitas: {formatBRL(m.receitas)} ({m.qtd}{' '}
                          lanç.)
                        </title>
                      </rect>
                      {hasDesp && (
                        <rect
                          x={dx}
                          y={padT + plotH - despH}
                          width={dw}
                          height={despH}
                          rx={3}
                          className="fill-[#B42318] opacity-85 transition-opacity hover:opacity-100"
                        >
                          <title>
                            {formatMonthLabel(m.ym)} · Despesas: {formatBRL(m.despesas)}
                          </title>
                        </rect>
                      )}
                      <text
                        x={cx}
                        y={padT + plotH - recH - 5}
                        textAnchor="middle"
                        className="fill-[#6E7785] font-mono text-[8.5px]"
                      >
                        {m.receitas >= 1000
                          ? `${(m.receitas / 1000).toFixed(1).replace('.0', '')}k`
                          : Math.round(m.receitas)}
                      </text>
                      <text
                        x={cx}
                        y={chartH - 12}
                        textAnchor="middle"
                        className="fill-[#525B67] font-mono text-[9.5px]"
                      >
                        {formatMonthLabel(m.ym)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Payment Breakdown */}
        <div className="flex flex-col rounded-xl border border-[#E3E6EC] bg-white p-5 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#111418]">Formas de pagamento</h2>
              <p className="text-xs text-[#6E7785]">Receitas baixadas</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lancamentos')}
              className="text-xs font-medium text-[#9A5B13] hover:underline"
            >
              Ver todos
            </button>
          </div>

          <div className="mt-4 flex-1 space-y-3.5">
            {paymentBreakdown.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#6E7785]">
                Sem receitas baixadas.
              </p>
            ) : (
              paymentBreakdown.map((p) => {
                const pct = Math.round((p.total / totalPayments) * 100);
                const barWidth = Math.max(2, Math.round((p.total / totalPayments) * 200));
                return (
                  <div key={p.forma} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[#111418]">{p.forma}</span>
                      <span className="shrink-0 font-mono font-semibold text-[#111418] tabular-nums">
                        {formatBRL(p.total)}
                      </span>
                    </div>
                    <svg
                      viewBox="0 0 200 6"
                      preserveAspectRatio="none"
                      className="h-1.5 w-full overflow-hidden rounded-xs"
                      aria-hidden="true"
                    >
                      <rect x="0" y="0" width="200" height="6" className="fill-[#F0F2F5]" />
                      <rect x="0" y="0" width={barWidth} height="6" className="fill-[#9A5B13]" />
                    </svg>
                    <p className="flex justify-between font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                      <span>{p.qtd} lançamento(s)</span>
                      <span>{pct}%</span>
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>
      )}

      {/* Low Stock Alert Banner (only if any) */}
      {lowStockProducts.length > 0 && (
        <section className="rounded-xl border border-[#EBD2B0] bg-[#FBF4EB] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#9A5B13]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Produtos no estoque mínimo ou zerado ({lowStockProducts.length})
              </span>
            </div>
            {hasPerm('produtos') && (
              <button
                type="button"
                onClick={() => onNavigate('produtos')}
                className="text-xs font-semibold text-[#9A5B13] hover:underline"
              >
                Gerenciar estoque
              </button>
            )}
          </div>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {lowStockProducts.map((p) => (
              <div
                key={p.idProdutos}
                className="flex items-center justify-between rounded-lg border border-[#EBD2B0] bg-white px-3 py-2 text-xs"
              >
                <span className="truncate font-medium text-[#111418]">{p.descricao}</span>
                <span className="shrink-0 font-mono font-semibold text-[#B42318] tabular-nums">
                  {p.estoque}/{p.estoqueMinimo} {p.unidade}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recent OS Table + Agendamentos Recentes */}
      <section className="grid gap-6 lg:grid-cols-12">
        {canViewOs && (
        <div
          className={`overflow-hidden rounded-xl border border-[#E3E6EC] bg-white ${
            hasPerm('agendamentos') ? 'lg:col-span-8' : 'lg:col-span-12'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold text-[#111418]">Últimas Ordens de Serviço</h2>
              <p className="text-[11px] text-[#6E7785]">
                Clique em qualquer OS para consultar todos os detalhes
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('os')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#9A5B13] hover:underline"
            >
              <span>Ver todas ({counts.osTotal})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#ECEFF3] text-[11px] text-[#6E7785]">
                  <th className="px-4 py-2.5 font-medium">OS</th>
                  <th className="px-4 py-2.5 font-medium">Data</th>
                  <th className="px-4 py-2.5 font-medium">Cliente</th>
                  <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Veículo / Placa</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  {canViewFinance && <th className="px-4 py-2.5 text-right font-medium">Total</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFF3]">
                {recentOs.map((o) => (
                  <tr
                    key={o.idOs}
                    onClick={() => void handleOpenOs(o.idOs)}
                    className="cursor-pointer transition-colors hover:bg-[#FAFBFD]"
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono font-bold text-[#111418] tabular-nums">
                      OS {String(o.numero_os ?? o.idOs).padStart(2, '0')}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[#525B67] tabular-nums">
                      {o.dataInicial ? formatDateBR(o.dataInicial) : '—'}
                    </td>
                    <td className="max-w-[180px] truncate px-4 py-2.5">
                      <span className="font-mono text-[11px] font-semibold text-[#9A5B13] tabular-nums">
                        #{o.numero_cadastro}
                      </span>{' '}
                      <span className="font-medium text-[#111418]">{o.nomeCliente}</span>
                    </td>
                    <td className="hidden max-w-[170px] truncate px-4 py-2.5 text-[#525B67] sm:table-cell">
                      {o.veiculo || '—'}
                      {o.placa ? (
                        <span className="ml-1.5 font-mono text-[11px] text-[#111418] tabular-nums">
                          {o.placa}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-block rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${getOsStatusBadge(
                          o.status
                        )}`}
                      >
                        {o.status}
                      </span>
                    </td>
                    {canViewFinance && (
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold text-[#111418] tabular-nums">
                        {formatBRL(o.valorTotal)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        )}

        {/* Recent Agendamentos */}
        {hasPerm('agendamentos') && (
        <div
          className={`flex flex-col overflow-hidden rounded-xl border border-[#E3E6EC] bg-white ${
            canViewOs ? 'lg:col-span-4' : 'lg:col-span-12'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#111418]">Agendamentos recentes</h2>
            <button
              type="button"
              onClick={() => onNavigate('agendamentos')}
              className="text-xs font-semibold text-[#9A5B13] hover:underline"
            >
              Ver todos
            </button>
          </div>
          <div className="divide-y divide-[#ECEFF3]">
            {recentAgendamentos.length === 0 ? (
              <p className="p-5 text-center text-xs text-[#6E7785]">
                Nenhum agendamento registrado na tabela SQL.
              </p>
            ) : (
              recentAgendamentos.map((ag) => (
                <div key={ag.id} className="space-y-1 px-4 py-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 truncate font-semibold text-[#111418]">
                      {ag.numero_cadastro !== null && (
                        <span className="mr-1 font-mono text-[11px] text-[#9A5B13] tabular-nums">
                          #{ag.numero_cadastro}
                        </span>
                      )}
                      {ag.nomeCliente}
                    </p>
                    <span
                      className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${getAgStatusBadge(
                        ag.status
                      )}`}
                    >
                      {AG_STATUS_LABEL[ag.status.toLowerCase()] ?? ag.status}
                    </span>
                  </div>
                  <p className="truncate text-[#525B67]">{ag.servicoNome}</p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#6E7785]">
                    <span className="font-mono tabular-nums">
                      {formatDateTimeShort(ag.data_hora_inicio)}
                    </span>
                    {(ag.veiculo || ag.placa) && (
                      <span className="truncate font-mono text-[#525B67] tabular-nums">
                        {ag.placa || ag.veiculo}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        )}
      </section>

      {/* Bottom Row: Top Services + Próximas Manutenções */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
          <div className="flex items-center justify-between border-b border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3.5">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#111418]">
              <Wrench className="h-4 w-4 text-[#9A5B13]" />
              Serviços mais realizados
            </h2>
            <span className="text-[11px] text-[#6E7785]">Base servicos_os</span>
          </div>
          <div className="divide-y divide-[#ECEFF3]">
            {topServices.map((s, idx) => (
              <div
                key={s.nome}
                className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="font-mono text-[11px] font-semibold text-[#6E7785] tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="truncate font-medium text-[#111418]">{s.nome}</span>
                </div>
                <div className="flex shrink-0 items-center gap-4 font-mono tabular-nums">
                  <span className="text-[11px] text-[#6E7785]">{s.qtd}x</span>
                  {canViewFinance && (
                    <span className="font-semibold text-[#111418]">{formatBRL(s.total)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
          <div className="flex items-center justify-between border-b border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3.5">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#111418]">
              <CalendarClock className="h-4 w-4 text-[#9A5B13]" />
              Manutenções programadas (OS)
            </h2>
            <span className="text-[11px] text-[#6E7785]">proxima_data_manutencao</span>
          </div>
          {maintenances.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#6E7785]">
              Nenhuma OS com data de próxima manutenção registrada.
            </p>
          ) : (
            <div className="divide-y divide-[#ECEFF3]">
              {maintenances.map((m) => (
                <button
                  key={`${m.idOs}-${m.proximaData}`}
                  type="button"
                  disabled={!canViewOs}
                  onClick={() => canViewOs && void handleOpenOs(m.idOs)}
                  className={`flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left text-xs transition-colors ${
                    canViewOs ? 'hover:bg-[#FAFBFD]' : 'cursor-default'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#111418]">
                      <span className="mr-1 font-mono text-[11px] text-[#9A5B13] tabular-nums">
                        #{m.numero_cadastro}
                      </span>
                      {m.nomeCliente}
                    </p>
                    <p className="truncate text-[11px] text-[#6E7785]">
                      OS {String(m.numero_os ?? m.idOs).padStart(2, '0')} ·{' '}
                      {m.veiculo || 'Veículo não informado'}
                      {m.placa ? ` (${m.placa})` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md border border-[#EBD2B0] bg-[#FBF4EB] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#9A5B13] tabular-nums">
                    {/^\d{4}-\d{2}-\d{2}/.test(m.proximaData)
                      ? formatDateBR(m.proximaData.slice(0, 10))
                      : m.proximaData}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {selectedOsId !== null && (
        <OsDetailModal
          os={osDetail}
          loading={osLoading}
          error={osError}
          canViewFinance={canViewFinance}
          onClose={() => setSelectedOsId(null)}
          onOpenInEditor={
            canUseEditor
              ? (detail) => {
                  setSelectedOsId(null);
                  onOpenDbOsInEditor(detail);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
