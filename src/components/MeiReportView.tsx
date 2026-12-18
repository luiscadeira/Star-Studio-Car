import { useCallback, useEffect, useMemo, useState } from 'react';
import { type DbMeiReport, fetchMeiReport } from '../utils/starModulesApi';
import { exportMeiDoc, exportMeiPdf, type MeiFormValues } from '../utils/meiExport';
import { formatBRL, formatDateBR } from '../utils/whatsapp';
import {
  AlertCircle,
  Calendar,
  Download,
  FileCheck2,
  FileText,
  Printer,
  RefreshCw,
} from 'lucide-react';

interface MeiReportViewProps {
  onNotify: (message: string, isError?: boolean) => void;
  embedded?: boolean;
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

const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function getMonthRange(year: number, month1To12: number): { startDate: string; endDate: string } {
  const mStr = String(month1To12).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  return {
    startDate: `${year}-${mStr}-01`,
    endDate: `${year}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

function getCurrentMonthRange() {
  const now = new Date();
  return getMonthRange(now.getFullYear(), now.getMonth() + 1);
}

function getPreviousMonthRange() {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return getMonthRange(prev.getFullYear(), prev.getMonth() + 1);
}

const CATEGORIA_LABELS: Record<string, string> = {
  servicos: 'Serviços (OS)',
  mercadorias: 'Comércio / Venda',
  industria: 'Indústria',
  outros: 'Outras receitas',
};

export function MeiReportView({ onNotify, embedded = false }: MeiReportViewProps) {
  const initialRange = useMemo(() => getCurrentMonthRange(), []);
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [dateField, setDateField] = useState<'pagamento' | 'vencimento'>('pagamento');
  const [includeOutrosInServices, setIncludeOutrosInServices] = useState(true);
  const [includeItemsInPdf, setIncludeItemsInPdf] = useState(true);

  const [report, setReport] = useState<DbMeiReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  // Per-entry "Com Nota Fiscal emitida" selection
  const [nfIds, setNfIds] = useState<Set<number>>(new Set());
  // Optional manual "Com NF" overrides per block (empty string = auto from checked items)
  const [manualMercComNf, setManualMercComNf] = useState('');
  const [manualIndComNf, setManualIndComNf] = useState('');
  const [manualServComNf, setManualServComNf] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchMeiReport({ startDate, endDate, dateField });
      setReport(data);
      setNfIds(new Set());
      setManualMercComNf('');
      setManualIndComNf('');
      setManualServComNf('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível carregar o relatório MEI.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, dateField]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeYear = Number(endDate.slice(0, 4)) || new Date().getFullYear();
  const activeMonth =
    startDate.slice(0, 7) === endDate.slice(0, 7) &&
    startDate.endsWith('-01')
      ? Number(startDate.slice(5, 7))
      : 0;

  const computed = useMemo<MeiFormValues | null>(() => {
    if (!report) return null;

    let mercTotal = 0;
    let mercComNfAuto = 0;
    let indTotal = 0;
    let indComNfAuto = 0;
    let servTotal = 0;
    let servComNfAuto = 0;

    for (const item of report.items) {
      const val = item.valorLiquido;
      const isNf = nfIds.has(item.idLancamentos);

      if (item.categoria === 'mercadorias') {
        mercTotal += val;
        if (isNf) mercComNfAuto += val;
      } else if (item.categoria === 'industria') {
        indTotal += val;
        if (isNf) indComNfAuto += val;
      } else if (item.categoria === 'servicos' || (includeOutrosInServices && item.categoria === 'outros')) {
        servTotal += val;
        if (isNf) servComNfAuto += val;
      }
    }

    const clampNf = (rawManual: string, autoVal: number, total: number) => {
      if (rawManual.trim() === '') return Number(Math.min(total, autoVal).toFixed(2));
      const parsed = Math.max(0, Number.parseFloat(rawManual.replace(',', '.')) || 0);
      return Number(Math.min(total, parsed).toFixed(2));
    };

    const mercadoriasTotal = Number(mercTotal.toFixed(2));
    const mercadoriasComNf = clampNf(manualMercComNf, mercComNfAuto, mercadoriasTotal);
    const mercadoriasSemNf = Number(Math.max(0, mercadoriasTotal - mercadoriasComNf).toFixed(2));

    const industriaTotal = Number(indTotal.toFixed(2));
    const industriaComNf = clampNf(manualIndComNf, indComNfAuto, industriaTotal);
    const industriaSemNf = Number(Math.max(0, industriaTotal - industriaComNf).toFixed(2));

    const servicosTotal = Number(servTotal.toFixed(2));
    const servicosComNf = clampNf(manualServComNf, servComNfAuto, servicosTotal);
    const servicosSemNf = Number(Math.max(0, servicosTotal - servicosComNf).toFixed(2));

    const totalMes = Number((mercadoriasTotal + industriaTotal + servicosTotal).toFixed(2));

    const e = report.emitente;
    const todayBr = formatDateBR(new Date().toISOString().slice(0, 10));
    const cidadeUf = [e.cidade, e.uf].filter(Boolean).join('/');
    const localEdata = cidadeUf ? `${cidadeUf}, ${todayBr}` : todayBr;

    return {
      cnpj: e.cnpj || '',
      empreendedor: e.nome || e.nome_fantasia || 'STAR STUDIO CAR',
      nomeFantasia: e.nome_fantasia || '',
      periodo: `${formatDateBR(report.startDate)} a ${formatDateBR(report.endDate)}`,
      startDate: report.startDate,
      endDate: report.endDate,
      localEdata,
      mercadoriasSemNf,
      mercadoriasComNf,
      mercadoriasTotal,
      industriaSemNf,
      industriaComNf,
      industriaTotal,
      servicosSemNf,
      servicosComNf,
      servicosTotal,
      totalMes,
      items: report.items
        .filter(
          (it) =>
            it.categoria !== 'outros' || includeOutrosInServices
        )
        .map((it) => ({
          idLancamentos: it.idLancamentos,
          dataReferencia: it.dataReferencia,
          descricao: it.descricao,
          clienteNome: it.clienteNome,
          formaPgto: it.formaPgto,
          categoriaLabel: CATEGORIA_LABELS[it.categoria] || it.categoria,
          comNf: nfIds.has(it.idLancamentos),
          valorLiquido: it.valorLiquido,
        })),
    };
  }, [
    report,
    nfIds,
    includeOutrosInServices,
    manualMercComNf,
    manualIndComNf,
    manualServComNf,
  ]);

  const handleToggleNf = (id: number) => {
    setNfIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectMonth = (year: number, month1To12: number) => {
    const r = getMonthRange(year, month1To12);
    setStartDate(r.startDate);
    setEndDate(r.endDate);
  };

  const handleDownloadPdf = async () => {
    if (!computed) return;
    setExportingPdf(true);
    try {
      await exportMeiPdf(computed, { includeItems: includeItemsInPdf });
      onNotify('Relatório MEI em PDF gerado com sucesso');
    } catch {
      onNotify('Não foi possível gerar o PDF do relatório MEI.', true);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadDoc = () => {
    if (!computed) return;
    try {
      exportMeiDoc(computed);
      onNotify('Relatório MEI em Word (.doc) gerado com sucesso');
    } catch {
      onNotify('Não foi possível gerar o documento Word.', true);
    }
  };

  const annualMonthMap = useMemo(() => {
    const map = new Map<string, { qtd: number; total: number }>();
    for (const m of report?.annual.months ?? []) {
      map.set(m.ym, { qtd: m.qtd, total: m.total });
    }
    return map;
  }, [report]);

  return (
    <div className="min-w-0 space-y-5">
      {/* Page Header */}
      {!embedded && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
              Relatório de Receitas Brutas (MEI)
            </h1>
            <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
              Modelo oficial (Anexo Único da Resolução CGSN nº 140/2018) apurado direto dos lançamentos recebidos
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#FAFBFD] hover:text-[#111418]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadDoc}
              disabled={!computed || loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold text-[#111418] transition-colors hover:bg-[#FAFBFD] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
              <span>Word (.doc)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={!computed || loading || exportingPdf}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932] disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{exportingPdf ? 'Gerando PDF...' : 'Baixar PDF oficial'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Embedded Header Actions */}
      {embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#111418]">
              Relatório Mensal das Receitas Brutas (MEI)
            </h2>
            <p className="text-xs text-[#6E7785]">
              Apuração automática (Resolução CGSN nº 140/2018) para controle mensal e declaração anual DASN-SIMEI
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadDoc}
              disabled={!computed || loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold text-[#111418] transition-colors hover:bg-[#FAFBFD] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
              <span>Word (.doc)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={!computed || loading || exportingPdf}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932] disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{exportingPdf ? 'Gerando PDF...' : 'Baixar PDF oficial'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Period & Quick Presets Card */}
      <section className="rounded-xl border border-[#E3E6EC] bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const r = getCurrentMonthRange();
                setStartDate(r.startDate);
                setEndDate(r.endDate);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E9D4BA] bg-[#FBF4EB] px-3 text-xs font-semibold text-[#9A5B13] transition-colors hover:bg-[#F5E7D4]"
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>Mês atual</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const r = getPreviousMonthRange();
                setStartDate(r.startDate);
                setEndDate(r.endDate);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#FAFBFD] hover:text-[#111418]"
            >
              <span>Mês anterior</span>
            </button>

            <select
              aria-label="Selecionar ano"
              value={String(activeYear)}
              onChange={(e) => {
                const y = Number(e.target.value);
                const m = activeMonth > 0 ? activeMonth : Number(endDate.slice(5, 7)) || 1;
                handleSelectMonth(y, m);
              }}
              className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-medium text-[#111418] outline-none focus:border-[#9A5B13]"
            >
              {(report?.years ?? [String(activeYear)]).map((y) => (
                <option key={y} value={y}>
                  Ano {y}
                </option>
              ))}
            </select>

            <select
              aria-label="Selecionar mês"
              value={activeMonth > 0 ? String(activeMonth) : ''}
              onChange={(e) => {
                const m = Number(e.target.value);
                if (m >= 1 && m <= 12) handleSelectMonth(activeYear, m);
              }}
              className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-medium text-[#111418] outline-none focus:border-[#9A5B13]"
            >
              <option value="">Período personalizado</option>
              {MONTH_NAMES.map((name, idx) => (
                <option key={name} value={String(idx + 1)}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <label className="block text-[11px] font-medium text-[#525B67]">
              De
              <input
                type="date"
                value={startDate}
                onChange={(e) => e.target.value && setStartDate(e.target.value)}
                className="mt-1 block h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 font-mono text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
              />
            </label>
            <label className="block text-[11px] font-medium text-[#525B67]">
              Até
              <input
                type="date"
                value={endDate}
                onChange={(e) => e.target.value && setEndDate(e.target.value)}
                className="mt-1 block h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 font-mono text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
              />
            </label>
            <label className="block text-[11px] font-medium text-[#525B67]">
              Data base
              <select
                value={dateField}
                onChange={(e) =>
                  setDateField(e.target.value === 'vencimento' ? 'vencimento' : 'pagamento')
                }
                className="mt-1 block h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
              >
                <option value="pagamento">Data de recebimento</option>
                <option value="vencimento">Data de vencimento (MapOS)</option>
              </select>
            </label>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF3] pt-3 text-xs text-[#525B67]">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeItemsInPdf}
                onChange={(e) => setIncludeItemsInPdf(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#C6CCD5]"
              />
              <span>Anexar detalhamento dos lançamentos na 2ª página do PDF</span>
            </label>
            {(report?.summary.outrosTotal ?? 0) > 0 && (
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeOutrosInServices}
                  onChange={(e) => setIncludeOutrosInServices(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[#C6CCD5]"
                />
                <span>
                  Somar receitas avulsas ({formatBRL(report?.summary.outrosTotal ?? 0)}) em Prestação de Serviços
                </span>
              </label>
            )}
          </div>
          {report && (
            <span className="font-mono text-[11px] text-[#6E7785] tabular-nums">
              {report.summary.totalLancamentos} lançamento(s) baixado(s) no período
            </span>
          )}
        </div>
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#F8C2C2] bg-[#FEE2E2] p-4 text-xs font-medium text-[#B42318]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Annual MEI Limit Bar + Monthly Selector Pills */}
      {report && (
        <section className="rounded-xl border border-[#E3E6EC] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#525B67]">
                Teto Anual MEI {report.annual.year} (R$ 81.000,00)
              </h3>
              <p className="mt-0.5 text-xs text-[#6E7785]">
                Acumulado no ano:{' '}
                <strong className="font-mono text-[#111418] tabular-nums">
                  {formatBRL(report.annual.total)}
                </strong>{' '}
                ({report.annual.percentUsed}% usado) · Disponível:{' '}
                <strong className="font-mono text-[#0E7A46] tabular-nums">
                  {formatBRL(report.annual.remaining)}
                </strong>
              </p>
            </div>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                report.annual.percentUsed >= 85
                  ? 'bg-[#FEE2E2] text-[#B42318]'
                  : 'bg-[#E7F3EC] text-[#0E7A46]'
              }`}
            >
              {report.annual.percentUsed}% do limite
            </span>
          </div>

          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#F0F2F5]">
            <div
              className={`h-full transition-all ${
                report.annual.percentUsed >= 85
                  ? 'bg-[#B42318]'
                  : report.annual.percentUsed >= 65
                    ? 'bg-[#9A5B13]'
                    : 'bg-[#0E7A46]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, report.annual.percentUsed))}%` }}
            />
          </div>

          <div className="mt-3 grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-12">
            {MONTH_SHORT.map((label, idx) => {
              const mNum = idx + 1;
              const ym = `${activeYear}-${String(mNum).padStart(2, '0')}`;
              const info = annualMonthMap.get(ym);
              const isSelected = activeMonth === mNum;
              return (
                <button
                  key={ym}
                  type="button"
                  onClick={() => handleSelectMonth(activeYear, mNum)}
                  className={`flex flex-col items-start rounded-lg border px-2 py-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-[#111418] bg-[#111418] text-white'
                      : info
                        ? 'border-[#DCE0E6] bg-[#FAFBFD] text-[#111418] hover:border-[#9A5B13]/60'
                        : 'border-[#ECEFF3] bg-white text-[#6E7785] hover:bg-[#FAFBFD]'
                  }`}
                >
                  <span className="text-[10.5px] font-semibold">{label}</span>
                  <span
                    className={`mt-0.5 truncate font-mono text-[10px] tabular-nums ${
                      isSelected
                        ? 'text-[#F5C26B]'
                        : info
                          ? 'text-[#0E7A46]'
                          : 'text-[#9AA3AF]'
                    }`}
                  >
                    {info ? formatBRL(info.total) : 'R$ 0'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Official CGSN MEI Report Paper Preview */}
      {computed && (
        <section className="keep-light-surface overflow-hidden rounded-xl border border-[#DCE0E6] bg-white text-[#111418] shadow-xs">
          {/* Paper Header */}
          <div className="border-b-2 border-[#9A5B13] bg-[#111418] px-4 py-4 text-center text-white sm:px-6">
            <h2 className="font-display text-sm font-bold tracking-wide sm:text-base">
              RELATÓRIO MENSAL DAS RECEITAS BRUTAS
            </h2>
            <p className="mt-0.5 text-[11px] text-[#D2D6DE]">
              Microempreendedor Individual (MEI) · Anexo Único da Resolução CGSN nº 140/2018
            </p>
          </div>

          <div className="space-y-5 p-4 sm:p-6">
            {/* Identification Table */}
            <div className="divide-y divide-[#DCE0E6] overflow-hidden rounded-lg border border-[#DCE0E6] text-xs">
              <div className="grid sm:grid-cols-12">
                <div className="bg-[#F7F8FA] px-3 py-2 font-semibold text-[#525B67] sm:col-span-4">
                  CNPJ:
                </div>
                <div className="px-3 py-2 font-mono font-bold text-[#111418] sm:col-span-8">
                  {computed.cnpj || 'Não cadastrado (configure em Dados do Estúdio)'}
                </div>
              </div>
              <div className="grid sm:grid-cols-12">
                <div className="bg-[#F7F8FA] px-3 py-2 font-semibold text-[#525B67] sm:col-span-4">
                  Empreendedor Individual:
                </div>
                <div className="px-3 py-2 font-semibold text-[#111418] sm:col-span-8">
                  {computed.empreendedor}
                  {computed.nomeFantasia && computed.nomeFantasia !== computed.empreendedor && (
                    <span className="ml-2 font-normal text-[#525B67]">
                      ({computed.nomeFantasia})
                    </span>
                  )}
                </div>
              </div>
              <div className="grid sm:grid-cols-12">
                <div className="bg-[#F7F8FA] px-3 py-2 font-semibold text-[#525B67] sm:col-span-4">
                  Período de Apuração:
                </div>
                <div className="px-3 py-2 font-mono font-bold text-[#111418] sm:col-span-8">
                  {computed.periodo}
                </div>
              </div>
            </div>

            {/* Section 1: Comércio */}
            <div className="overflow-hidden rounded-lg border border-[#DCE0E6] text-xs">
              <div className="border-b border-[#DCE0E6] bg-[#EEF1F5] px-3.5 py-2 font-bold text-[#111418]">
                RECEITA BRUTA MENSAL – REVENDA DE MERCADORIAS (COMÉRCIO)
              </div>
              <div className="divide-y divide-[#ECEFF3]">
                <div className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center">
                  <span>I – Revenda de mercadorias com dispensa de emissão de documento fiscal</span>
                  <span className="shrink-0 font-mono font-semibold tabular-nums">
                    {formatBRL(computed.mercadoriasSemNf)}
                  </span>
                </div>
                <div className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center">
                  <span>II – Revenda de mercadorias com documento fiscal emitido</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Valor com nota fiscal em revenda de mercadorias"
                      value={manualMercComNf}
                      onChange={(e) => setManualMercComNf(e.target.value)}
                      placeholder={computed.mercadoriasComNf.toFixed(2).replace('.', ',')}
                      className="h-7 w-28 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-2 text-right font-mono text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
                    />
                    <span className="min-w-[84px] text-right font-mono font-semibold tabular-nums">
                      {formatBRL(computed.mercadoriasComNf)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 bg-[#FBF4EB] px-3.5 py-2.5 font-bold text-[#9A5B13]">
                  <span>III – Total das receitas com revenda de mercadorias (I + II)</span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {formatBRL(computed.mercadoriasTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* Section 2: Indústria */}
            <div className="overflow-hidden rounded-lg border border-[#DCE0E6] text-xs">
              <div className="border-b border-[#DCE0E6] bg-[#EEF1F5] px-3.5 py-2 font-bold text-[#111418]">
                RECEITA BRUTA MENSAL – VENDA DE PRODUTOS INDUSTRIALIZADOS (INDÚSTRIA)
              </div>
              <div className="divide-y divide-[#ECEFF3]">
                <div className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center">
                  <span>
                    IV – Venda de produtos industrializados com dispensa de emissão de documento fiscal
                  </span>
                  <span className="shrink-0 font-mono font-semibold tabular-nums">
                    {formatBRL(computed.industriaSemNf)}
                  </span>
                </div>
                <div className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center">
                  <span>V – Venda de produtos industrializados com documento fiscal emitido</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Valor com nota fiscal em produtos industrializados"
                      value={manualIndComNf}
                      onChange={(e) => setManualIndComNf(e.target.value)}
                      placeholder={computed.industriaComNf.toFixed(2).replace('.', ',')}
                      className="h-7 w-28 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-2 text-right font-mono text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
                    />
                    <span className="min-w-[84px] text-right font-mono font-semibold tabular-nums">
                      {formatBRL(computed.industriaComNf)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 bg-[#FBF4EB] px-3.5 py-2.5 font-bold text-[#9A5B13]">
                  <span>VI – Total das receitas com venda de produtos industrializados (IV + V)</span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {formatBRL(computed.industriaTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* Section 3: Serviços */}
            <div className="overflow-hidden rounded-lg border border-[#DCE0E6] text-xs">
              <div className="border-b border-[#DCE0E6] bg-[#EEF1F5] px-3.5 py-2 font-bold text-[#111418]">
                RECEITA BRUTA MENSAL – PRESTAÇÃO DE SERVIÇOS
              </div>
              <div className="divide-y divide-[#ECEFF3]">
                <div className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center">
                  <span>
                    VII – Receita com prestação de serviços com dispensa de emissão de documento fiscal
                  </span>
                  <span className="shrink-0 font-mono font-semibold tabular-nums">
                    {formatBRL(computed.servicosSemNf)}
                  </span>
                </div>
                <div className="flex flex-col justify-between gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center">
                  <span>VIII – Receita com prestação de serviços com documento fiscal emitido</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Valor com nota fiscal em prestação de serviços"
                      value={manualServComNf}
                      onChange={(e) => setManualServComNf(e.target.value)}
                      placeholder={computed.servicosComNf.toFixed(2).replace('.', ',')}
                      className="h-7 w-28 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-2 text-right font-mono text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
                    />
                    <span className="min-w-[84px] text-right font-mono font-semibold tabular-nums">
                      {formatBRL(computed.servicosComNf)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 bg-[#FBF4EB] px-3.5 py-2.5 font-bold text-[#9A5B13]">
                  <span>IX – Total das receitas com prestação de serviços (VII + VIII)</span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {formatBRL(computed.servicosTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* Grand Total X */}
            <div className="flex flex-col justify-between gap-2 rounded-lg bg-[#111418] px-4 py-3 text-white sm:flex-row sm:items-center">
              <span className="text-xs font-bold tracking-wide sm:text-sm">
                X – TOTAL GERAL DAS RECEITAS BRUTAS NO PERÍODO (III + VI + IX)
              </span>
              <span className="font-mono text-lg font-bold text-[#4ADE80] tabular-nums">
                {formatBRL(computed.totalMes)}
              </span>
            </div>

            {/* Local / Signature & Notice */}
            <div className="grid gap-4 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-4 text-xs sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-bold uppercase text-[#6E7785]">Local e data</p>
                <p className="mt-2 font-medium text-[#111418]">{computed.localEdata}</p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-[#6E7785]">
                  Assinatura do empresário
                </p>
                <div className="mt-6 border-t border-[#9AA3AF] pt-1 text-[11px] text-[#525B67]">
                  {computed.empreendedor}
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-[#E9D4BA] bg-[#FBF4EB] p-3 text-[11px] leading-relaxed text-[#7E490D]">
              <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" />
              <div>
                <strong className="text-[#111418]">
                  ENCONTRAM-SE ANEXADOS A ESTE RELATÓRIO:
                </strong>{' '}
                os documentos fiscais comprobatórios das entradas de mercadorias e serviços tomados
                referentes ao período; as notas fiscais relativas às operações ou prestações
                realizadas eventualmente emitidas. Guarde este relatório por pelo menos 5 anos.
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Breakdown of paid entries so user can review or toggle "NF emitida" per entry */}
      {report && (
        <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEFF3] bg-[#FAFBFD] px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-[#111418]">
                Lançamentos de receita incluídos no período ({report.items.length})
              </h3>
              <p className="text-[11px] text-[#6E7785]">
                Marque a coluna &quot;Com NF&quot; nos lançamentos em que houve emissão de Nota Fiscal para separar automaticamente II / V / VIII
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={!computed || loading || exportingPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 py-1.5 text-xs font-medium text-[#111418] hover:bg-[#FAFBFD] disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5 text-[#9A5B13]" />
              <span>Exportar PDF</span>
            </button>
          </div>

          {report.items.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#6E7785]">
              Nenhuma receita baixada encontrada entre {formatDateBR(report.startDate)} e{' '}
              {formatDateBR(report.endDate)}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#ECEFF3] text-[11px] text-[#6E7785]">
                    <th className="px-4 py-2.5 font-medium">Data</th>
                    <th className="px-4 py-2.5 font-medium">Descrição</th>
                    <th className="hidden px-4 py-2.5 font-medium md:table-cell">Cliente</th>
                    <th className="px-4 py-2.5 font-medium">Categoria MEI</th>
                    <th className="px-4 py-2.5 font-medium">Com NF</th>
                    <th className="px-4 py-2.5 text-right font-medium">Valor líquido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {report.items.map((item) => {
                    const checked = nfIds.has(item.idLancamentos);
                    return (
                      <tr key={item.idLancamentos} className="hover:bg-[#FAFBFD]">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[#525B67] tabular-nums">
                          {formatDateBR(item.dataReferencia)}
                        </td>
                        <td className="max-w-[240px] truncate px-4 py-2.5 font-medium text-[#111418]">
                          {item.descricao}
                        </td>
                        <td className="hidden max-w-[180px] truncate px-4 py-2.5 text-[#525B67] md:table-cell">
                          {item.clienteNumeroCadastro !== null && (
                            <span className="mr-1 font-mono text-[11px] font-semibold text-[#9A5B13]">
                              #{item.clienteNumeroCadastro}
                            </span>
                          )}
                          {item.clienteNome || '—'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-[#525B67]">
                          {CATEGORIA_LABELS[item.categoria] || item.categoria}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#525B67]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleNf(item.idLancamentos)}
                              className="h-3.5 w-3.5 rounded border-[#C6CCD5]"
                            />
                            <span>{checked ? 'Com NF' : 'Dispensa'}</span>
                          </label>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold text-[#0E7A46] tabular-nums">
                          {formatBRL(item.valorLiquido)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
