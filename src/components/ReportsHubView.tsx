import { useCallback, useEffect, useMemo, useState } from 'react';
import type { UserPermissions } from '../types';
import {
  type DbClientesReport,
  type DbFinanceiroReport,
  type DbOrcamentosReport,
  type DbOsReport,
  type DbProdutosReport,
  type DbServicosReport,
  type DbSkuReport,
  fetchClientesReport,
  fetchFinanceiroReport,
  fetchOrcamentosReport,
  fetchOsReport,
  fetchProdutosReport,
  fetchServicosReport,
  fetchSkuReport,
} from '../utils/starModulesApi';
import {
  exportTabularReportCsv,
  exportTabularReportPdf,
  type TabularReportExportConfig,
} from '../utils/reportsExport';
import { formatBRL, formatDateBR } from '../utils/whatsapp';
import { MeiReportView } from './MeiReportView';
import {
  AlertTriangle,
  BarChart3,
  ClipboardCheck,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Package,
  Receipt,
  RefreshCw,
  Search,
  Users,
  Wrench,
} from 'lucide-react';

export type ReportTabId =
  | 'clientes'
  | 'produtos'
  | 'servicos'
  | 'os'
  | 'orcamentos'
  | 'financeiro'
  | 'sku'
  | 'mei';

interface ReportsHubViewProps {
  permissions?: UserPermissions;
  isAdmin?: boolean;
  canViewFinance?: boolean;
  initialTab?: ReportTabId;
  onNotify: (message: string, isError?: boolean) => void;
}

function getCurrentMonthRange() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = new Date(Date.UTC(y, now.getMonth() + 1, 0)).getUTCDate();
  return {
    startDate: `${y}-${m}-01`,
    endDate: `${y}-${m}-${String(lastDay).padStart(2, '0')}`,
  };
}

function numCsv(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2).replace('.', ',');
}

export function ReportsHubView({
  permissions,
  isAdmin = false,
  canViewFinance = true,
  initialTab,
  onNotify,
}: ReportsHubViewProps) {
  const availableTabs = useMemo(() => {
    const can = (flag: boolean | undefined) => isAdmin || Boolean(flag);
    const tabs: Array<{ id: ReportTabId; label: string; shortLabel: string; icon: typeof Users }> = [];
    if (can(permissions?.clientes)) {
      tabs.push({ id: 'clientes', label: 'Clientes', shortLabel: 'Clientes', icon: Users });
    }
    if (can(permissions?.produtos)) {
      tabs.push({ id: 'produtos', label: 'Produtos', shortLabel: 'Produtos', icon: Package });
    }
    if (can(permissions?.servicos) || can(permissions?.os)) {
      tabs.push({ id: 'servicos', label: 'Serviços', shortLabel: 'Serviços', icon: Wrench });
    }
    if (can(permissions?.os)) {
      tabs.push({ id: 'os', label: 'Ordens de Serviço', shortLabel: 'OS', icon: ClipboardList });
    }
    if (can(permissions?.editor) || can(permissions?.os)) {
      tabs.push({
        id: 'orcamentos',
        label: 'Orçamentos',
        shortLabel: 'Orçamentos',
        icon: ClipboardCheck,
      });
    }
    if (can(permissions?.lancamentos) && canViewFinance) {
      tabs.push({
        id: 'financeiro',
        label: 'Financeiro',
        shortLabel: 'Financeiro',
        icon: Receipt,
      });
    }
    if (can(permissions?.produtos) || can(permissions?.os)) {
      tabs.push({ id: 'sku', label: 'SKU (Produtos em OS)', shortLabel: 'SKU', icon: BarChart3 });
    }
    if (can(permissions?.lancamentos) && canViewFinance) {
      tabs.push({ id: 'mei', label: 'Receitas Brutas MEI', shortLabel: 'MEI', icon: FileText });
    }
    return tabs;
  }, [permissions, isAdmin, canViewFinance]);

  const [activeTab, setActiveTab] = useState<ReportTabId>(() => {
    if (initialTab) return initialTab;
    return 'os';
  });

  useEffect(() => {
    if (initialTab && availableTabs.some((t) => t.id === initialTab)) {
      setActiveTab(initialTab);
    }
  }, [initialTab, availableTabs]);

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === activeTab)) {
      setActiveTab(availableTabs[0].id);
    }
  }, [availableTabs, activeTab]);

  const monthRange = useMemo(() => getCurrentMonthRange(), []);

  // Filter states per report
  const [cliStart, setCliStart] = useState('');
  const [cliEnd, setCliEnd] = useState('');
  const [cliSearch, setCliSearch] = useState('');
  const [cliTipo, setCliTipo] = useState('todos');

  const [prodSearch, setProdSearch] = useState('');
  const [prodPrecoMin, setProdPrecoMin] = useState('');
  const [prodPrecoMax, setProdPrecoMax] = useState('');
  const [prodEstMin, setProdEstMin] = useState('');
  const [prodEstMax, setProdEstMax] = useState('');
  const [prodOnlyMinStock, setProdOnlyMinStock] = useState(false);

  const [srvNome, setSrvNome] = useState('');
  const [srvCliente, setSrvCliente] = useState('');
  const [srvPrecoMin, setSrvPrecoMin] = useState('');
  const [srvPrecoMax, setSrvPrecoMax] = useState('');

  const [osStart, setOsStart] = useState(monthRange.startDate);
  const [osEnd, setOsEnd] = useState(monthRange.endDate);
  const [osCliente, setOsCliente] = useState('');
  const [osStatus, setOsStatus] = useState('todos');
  const [osFaturado, setOsFaturado] = useState('todos');

  const [orcStart, setOrcStart] = useState('');
  const [orcEnd, setOrcEnd] = useState('');
  const [orcCliente, setOrcCliente] = useState('');
  const [orcStatus, setOrcStatus] = useState('todos');

  const [finStart, setFinStart] = useState(monthRange.startDate);
  const [finEnd, setFinEnd] = useState(monthRange.endDate);
  const [finTipo, setFinTipo] = useState('todos');
  const [finSituacao, setFinSituacao] = useState('todos');
  const [finForma, setFinForma] = useState('todas');
  const [finDateField, setFinDateField] = useState<'vencimento' | 'pagamento'>('vencimento');

  const [skuStart, setSkuStart] = useState('');
  const [skuEnd, setSkuEnd] = useState('');
  const [skuCliente, setSkuCliente] = useState('');
  const [skuProduto, setSkuProduto] = useState('');
  const [skuMode, setSkuMode] = useState<'consolidated' | 'items'>('consolidated');

  // Loaded reports
  const [clientesData, setClientesData] = useState<DbClientesReport | null>(null);
  const [produtosData, setProdutosData] = useState<DbProdutosReport | null>(null);
  const [servicosData, setServicosData] = useState<DbServicosReport | null>(null);
  const [osData, setOsData] = useState<DbOsReport | null>(null);
  const [orcamentosData, setOrcamentosData] = useState<DbOrcamentosReport | null>(null);
  const [financeiroData, setFinanceiroData] = useState<DbFinanceiroReport | null>(null);
  const [skuData, setSkuData] = useState<DbSkuReport | null>(null);

  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [error, setError] = useState('');

  const loadCurrentReport = useCallback(
    async (overrides?: Record<string, string | boolean>) => {
      if (activeTab === 'mei') return;
      setLoading(true);
      setError('');
      try {
        if (activeTab === 'clientes') {
          const res = await fetchClientesReport({
            startDate: (overrides?.startDate as string | undefined) ?? cliStart,
            endDate: (overrides?.endDate as string | undefined) ?? cliEnd,
            search: (overrides?.search as string | undefined) ?? cliSearch,
            tipoCliente: (overrides?.tipoCliente as string | undefined) ?? cliTipo,
          });
          setClientesData(res);
          return res;
        }
        if (activeTab === 'produtos') {
          const res = await fetchProdutosReport({
            search: (overrides?.search as string | undefined) ?? prodSearch,
            precoMin: (overrides?.precoMin as string | undefined) ?? prodPrecoMin,
            precoMax: (overrides?.precoMax as string | undefined) ?? prodPrecoMax,
            estoqueMin: (overrides?.estoqueMin as string | undefined) ?? prodEstMin,
            estoqueMax: (overrides?.estoqueMax as string | undefined) ?? prodEstMax,
            onlyMinStock:
              overrides?.onlyMinStock !== undefined
                ? Boolean(overrides.onlyMinStock)
                : prodOnlyMinStock,
          });
          setProdutosData(res);
          return res;
        }
        if (activeTab === 'servicos') {
          const res = await fetchServicosReport({
            servico: (overrides?.servico as string | undefined) ?? srvNome,
            cliente: (overrides?.cliente as string | undefined) ?? srvCliente,
            precoMin: (overrides?.precoMin as string | undefined) ?? srvPrecoMin,
            precoMax: (overrides?.precoMax as string | undefined) ?? srvPrecoMax,
          });
          setServicosData(res);
          return res;
        }
        if (activeTab === 'os') {
          const res = await fetchOsReport({
            startDate: (overrides?.startDate as string | undefined) ?? osStart,
            endDate: (overrides?.endDate as string | undefined) ?? osEnd,
            cliente: (overrides?.cliente as string | undefined) ?? osCliente,
            status: (overrides?.status as string | undefined) ?? osStatus,
            faturado: (overrides?.faturado as string | undefined) ?? osFaturado,
          });
          setOsData(res);
          return res;
        }
        if (activeTab === 'orcamentos') {
          const res = await fetchOrcamentosReport({
            startDate: (overrides?.startDate as string | undefined) ?? orcStart,
            endDate: (overrides?.endDate as string | undefined) ?? orcEnd,
            cliente: (overrides?.cliente as string | undefined) ?? orcCliente,
            status: (overrides?.status as string | undefined) ?? orcStatus,
          });
          setOrcamentosData(res);
          return res;
        }
        if (activeTab === 'financeiro') {
          const res = await fetchFinanceiroReport({
            startDate: (overrides?.startDate as string | undefined) ?? finStart,
            endDate: (overrides?.endDate as string | undefined) ?? finEnd,
            tipo: (overrides?.tipo as string | undefined) ?? finTipo,
            situacao: (overrides?.situacao as string | undefined) ?? finSituacao,
            formaPgto: (overrides?.formaPgto as string | undefined) ?? finForma,
            dateField:
              ((overrides?.dateField as 'vencimento' | 'pagamento' | undefined) ?? finDateField),
          });
          setFinanceiroData(res);
          return res;
        }
        if (activeTab === 'sku') {
          const res = await fetchSkuReport({
            startDate: (overrides?.startDate as string | undefined) ?? skuStart,
            endDate: (overrides?.endDate as string | undefined) ?? skuEnd,
            cliente: (overrides?.cliente as string | undefined) ?? skuCliente,
            produto: (overrides?.produto as string | undefined) ?? skuProduto,
          });
          setSkuData(res);
          return res;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Não foi possível gerar o relatório.';
        setError(msg);
      } finally {
        setLoading(false);
      }
      return null;
    },
    [
      activeTab,
      cliStart,
      cliEnd,
      cliSearch,
      cliTipo,
      prodSearch,
      prodPrecoMin,
      prodPrecoMax,
      prodEstMin,
      prodEstMax,
      prodOnlyMinStock,
      srvNome,
      srvCliente,
      srvPrecoMin,
      srvPrecoMax,
      osStart,
      osEnd,
      osCliente,
      osStatus,
      osFaturado,
      orcStart,
      orcEnd,
      orcCliente,
      orcStatus,
      finStart,
      finEnd,
      finTipo,
      finSituacao,
      finForma,
      finDateField,
      skuStart,
      skuEnd,
      skuCliente,
      skuProduto,
    ]
  );

  // Auto-load on tab switch
  useEffect(() => {
    void loadCurrentReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Build PDF/CSV export configuration for whichever report is active
  const buildExportConfig = (
    tab: ReportTabId,
    freshData?: unknown
  ): TabularReportExportConfig | null => {
    if (tab === 'clientes') {
      const data = (freshData as DbClientesReport | undefined) ?? clientesData;
      if (!data) return null;
      const cols = [
        { key: 'num', label: 'Nº', weight: 0.7, align: 'center' as const },
        { key: 'nome', label: 'Cliente / Fornecedor', weight: 2.3 },
        { key: 'doc', label: 'CPF / CNPJ', weight: 1.4 },
        { key: 'tel', label: 'Telefone', weight: 1.3 },
        { key: 'veic', label: 'Veículos', weight: 2.1 },
        { key: 'cad', label: 'Cadastro', weight: 1.1, align: 'center' as const },
        { key: 'os', label: 'OS', weight: 0.6, align: 'center' as const },
        ...(canViewFinance
          ? [{ key: 'gasto', label: 'Total Gasto', weight: 1.2, align: 'right' as const }]
          : []),
      ];
      return {
        filenameBase: `relatorio_clientes_${new Date().toISOString().slice(0, 10)}`,
        title: 'Relatório de Clientes',
        subtitle: `${data.summary.totalRegistros} registro(s) · Tipo: ${
          cliTipo === '0' ? 'Clientes' : cliTipo === '1' ? 'Fornecedores' : 'Todos'
        }`,
        emitente: data.emitente,
        kpis: [
          { label: 'Total Listado', value: String(data.summary.totalRegistros) },
          { label: 'Clientes', value: String(data.summary.totalClientes) },
          { label: 'Fornecedores', value: String(data.summary.totalFornecedores) },
          { label: 'Total OS', value: String(data.summary.totalOs) },
          ...(canViewFinance
            ? [{ label: 'Total Faturado', value: formatBRL(data.summary.totalFaturado) }]
            : []),
        ],
        columns: cols,
        rows: data.items.map((it) => ({
          num: `#${it.numero_cadastro}`,
          nome: it.nomeCliente,
          doc: it.documento || '—',
          tel: it.telefone || '—',
          veic: it.veiculoResumo || '—',
          cad: it.dataCadastro ? formatDateBR(it.dataCadastro) : '—',
          os: it.osCount,
          gasto: formatBRL(it.totalGasto),
        })),
        csvRows: data.items.map((it) => ({
          num: it.numero_cadastro,
          nome: it.nomeCliente,
          doc: it.documento,
          tel: it.telefone,
          veic: it.veiculoResumo,
          cad: it.dataCadastro ? formatDateBR(it.dataCadastro) : '',
          os: it.osCount,
          gasto: numCsv(it.totalGasto),
        })),
      };
    }

    if (tab === 'produtos') {
      const data = (freshData as DbProdutosReport | undefined) ?? produtosData;
      if (!data) return null;
      const cols = [
        { key: 'id', label: 'Cód.', weight: 0.7, align: 'center' as const },
        { key: 'desc', label: 'Produto / Descrição', weight: 2.8 },
        { key: 'un', label: 'Un.', weight: 0.6, align: 'center' as const },
        ...(canViewFinance
          ? [
              { key: 'compra', label: 'Compra', weight: 1.1, align: 'right' as const },
              { key: 'venda', label: 'Venda', weight: 1.1, align: 'right' as const },
            ]
          : []),
        { key: 'est', label: 'Estoque', weight: 0.9, align: 'right' as const },
        { key: 'min', label: 'Mín.', weight: 0.8, align: 'right' as const },
        ...(canViewFinance
          ? [{ key: 'subtotal', label: 'Valor Est.', weight: 1.3, align: 'right' as const }]
          : []),
      ];
      return {
        filenameBase: `relatorio_produtos_${prodOnlyMinStock ? 'estoque_minimo_' : ''}${new Date()
          .toISOString()
          .slice(0, 10)}`,
        title: prodOnlyMinStock
          ? 'Relatório de Produtos com Estoque Mínimo'
          : 'Relatório de Produtos e Estoque',
        subtitle: `${data.summary.totalProdutos} produto(s) listado(s) · ${data.summary.estoqueBaixoCount} em nível mínimo`,
        emitente: data.emitente,
        kpis: [
          { label: 'Produtos', value: String(data.summary.totalProdutos) },
          { label: 'Estoque Mínimo', value: String(data.summary.estoqueBaixoCount) },
          { label: 'Qtd. Unidades', value: String(data.summary.totalUnidades) },
          ...(canViewFinance
            ? [
                { label: 'Valor (Venda)', value: formatBRL(data.summary.valorTotalVenda) },
                { label: 'Valor (Custo)', value: formatBRL(data.summary.valorTotalCusto) },
              ]
            : []),
        ],
        columns: cols,
        rows: data.items.map((it) => ({
          id: it.codDeBarra || `#${it.idProdutos}`,
          desc: it.descricao,
          un: it.unidade,
          compra: formatBRL(it.precoCompra),
          venda: formatBRL(it.precoVenda),
          est: it.estoque,
          min: it.estoqueMinimo,
          subtotal: formatBRL(it.valorEstoqueVenda),
        })),
        csvRows: data.items.map((it) => ({
          id: it.codDeBarra || it.idProdutos,
          desc: it.descricao,
          un: it.unidade,
          compra: numCsv(it.precoCompra),
          venda: numCsv(it.precoVenda),
          est: it.estoque,
          min: it.estoqueMinimo,
          subtotal: numCsv(it.valorEstoqueVenda),
        })),
      };
    }

    if (tab === 'servicos') {
      const data = (freshData as DbServicosReport | undefined) ?? servicosData;
      if (!data) return null;
      const cols = [
        { key: 'id', label: 'ID', weight: 0.6, align: 'center' as const },
        { key: 'nome', label: 'Serviço', weight: 2.5 },
        { key: 'manut', label: 'Manutenção', weight: 1.2, align: 'center' as const },
        { key: 'qtd', label: 'Exec. OS', weight: 0.9, align: 'right' as const },
        ...(canViewFinance
          ? [
              { key: 'preco', label: 'Preço Base', weight: 1.2, align: 'right' as const },
              { key: 'insumo', label: 'Insumos', weight: 1.1, align: 'right' as const },
              { key: 'fat', label: 'Faturado OS', weight: 1.3, align: 'right' as const },
            ]
          : []),
      ];
      return {
        filenameBase: `relatorio_servicos_${new Date().toISOString().slice(0, 10)}`,
        title: 'Relatório de Serviços',
        subtitle: srvCliente
          ? `Serviços executados para o cliente "${srvCliente}"`
          : `${data.summary.totalServicos} serviço(s) · ${data.summary.totalExecucoes} execuções em OS`,
        emitente: data.emitente,
        kpis: [
          { label: 'Serviços', value: String(data.summary.totalServicos) },
          { label: 'Execuções em OS', value: String(data.summary.totalExecucoes) },
          ...(canViewFinance
            ? [
                { label: 'Preço Médio', value: formatBRL(data.summary.precoMedio) },
                { label: 'Faturamento OS', value: formatBRL(data.summary.faturamentoTotal) },
              ]
            : []),
        ],
        columns: cols,
        rows: data.items.map((it) => ({
          id: `#${it.idServicos}`,
          nome: it.nome,
          manut: it.manutencaoObrigatoria ? `Sim (${it.intervalosMeses || '—'}m)` : 'Opcional',
          qtd: it.qtdRealizada,
          preco: formatBRL(it.preco),
          insumo: formatBRL(it.custoInsumos),
          fat: formatBRL(it.faturamentoOs),
        })),
        csvRows: data.items.map((it) => ({
          id: it.idServicos,
          nome: it.nome,
          manut: it.manutencaoObrigatoria ? `Sim (${it.intervalosMeses}m)` : 'Opcional',
          qtd: it.qtdRealizada,
          preco: numCsv(it.preco),
          insumo: numCsv(it.custoInsumos),
          fat: numCsv(it.faturamentoOs),
        })),
      };
    }

    if (tab === 'os') {
      const data = (freshData as DbOsReport | undefined) ?? osData;
      if (!data) return null;
      const cols = [
        { key: 'num', label: 'OS', weight: 0.7, align: 'center' as const },
        { key: 'data', label: 'Data', weight: 1.0, align: 'center' as const },
        { key: 'cli', label: 'Cliente', weight: 2.0 },
        { key: 'veic', label: 'Veículo / Placa', weight: 1.8 },
        { key: 'srv', label: 'Serviços', weight: 2.2 },
        { key: 'status', label: 'Status', weight: 1.1, align: 'center' as const },
        { key: 'fat', label: 'Fat.', weight: 0.6, align: 'center' as const },
        ...(canViewFinance
          ? [{ key: 'val', label: 'Total', weight: 1.2, align: 'right' as const }]
          : []),
      ];
      return {
        filenameBase: `relatorio_os_${osStart || 'inicio'}_a_${osEnd || 'hoje'}`,
        title: 'Relatório de Ordens de Serviço',
        subtitle: `Período: ${osStart ? formatDateBR(osStart) : 'Início'} a ${
          osEnd ? formatDateBR(osEnd) : 'Hoje'
        } · Status: ${osStatus === 'todos' ? 'Todos' : osStatus}`,
        emitente: data.emitente,
        kpis: [
          { label: 'Total OS', value: String(data.summary.totalOs) },
          { label: 'Faturadas', value: String(data.summary.osFaturadas) },
          { label: 'Canceladas', value: String(data.summary.osCanceladas) },
          ...(canViewFinance
            ? [
                { label: 'Valor Ativas', value: formatBRL(data.summary.valorTotal) },
                { label: 'Valor Faturado', value: formatBRL(data.summary.valorFaturado) },
              ]
            : []),
        ],
        columns: cols,
        rows: data.items.map((it) => ({
          num: `#${it.numero_os}`,
          data: it.dataInicial ? formatDateBR(it.dataInicial) : '—',
          cli: it.nomeCliente,
          veic: [it.veiculo, it.placa].filter(Boolean).join(' · ') || '—',
          srv: it.servicosResumo || '—',
          status: it.status,
          fat: it.faturado ? 'Sim' : 'Não',
          val: formatBRL(it.valorTotal),
        })),
        csvRows: data.items.map((it) => ({
          num: it.numero_os,
          data: it.dataInicial ? formatDateBR(it.dataInicial) : '',
          cli: it.nomeCliente,
          veic: [it.veiculo, it.placa].filter(Boolean).join(' - '),
          srv: it.servicosResumo,
          status: it.status,
          fat: it.faturado ? 'Sim' : 'Não',
          val: numCsv(it.valorTotal),
        })),
      };
    }

    if (tab === 'orcamentos') {
      const data = (freshData as DbOrcamentosReport | undefined) ?? orcamentosData;
      if (!data) return null;
      const cols = [
        { key: 'num', label: 'Nº', weight: 0.7, align: 'center' as const },
        { key: 'data', label: 'Emissão', weight: 1.0, align: 'center' as const },
        { key: 'cli', label: 'Cliente', weight: 2.0 },
        { key: 'veic', label: 'Veículo / Placa', weight: 1.8 },
        { key: 'status', label: 'Status', weight: 1.0, align: 'center' as const },
        { key: 'os', label: 'OS', weight: 0.7, align: 'center' as const },
        ...(canViewFinance
          ? [
              { key: 'pix', label: 'Pix', weight: 1.1, align: 'right' as const },
              { key: 'cartao', label: 'Cartão', weight: 1.1, align: 'right' as const },
            ]
          : []),
      ];
      return {
        filenameBase: `relatorio_orcamentos_${new Date().toISOString().slice(0, 10)}`,
        title: 'Relatório de Orçamentos',
        subtitle: `${data.summary.totalOrcamentos} orçamento(s) · Status: ${
          orcStatus === 'todos' ? 'Todos' : orcStatus
        }`,
        emitente: data.emitente,
        kpis: [
          { label: 'Total', value: String(data.summary.totalOrcamentos) },
          { label: 'Pendentes', value: String(data.summary.pendentes) },
          { label: 'Aprovados', value: String(data.summary.aprovados) },
          { label: 'Recusados', value: String(data.summary.recusados) },
          ...(canViewFinance
            ? [{ label: 'Valor Aprovado', value: formatBRL(data.summary.valorAprovado) }]
            : []),
        ],
        columns: cols,
        rows: data.items.map((it) => ({
          num: `#${it.numero_orcamento}`,
          data: it.data_emissao ? formatDateBR(it.data_emissao) : '—',
          cli: it.cliente_nome,
          veic: [it.veiculo_modelo, it.veiculo_placa].filter(Boolean).join(' · ') || '—',
          status: it.status.toUpperCase(),
          os: it.numero_os ? `#${it.numero_os}` : '—',
          pix: formatBRL(it.valor_pix),
          cartao: formatBRL(it.valor_cartao),
        })),
        csvRows: data.items.map((it) => ({
          num: it.numero_orcamento,
          data: it.data_emissao ? formatDateBR(it.data_emissao) : '',
          cli: it.cliente_nome,
          veic: [it.veiculo_modelo, it.veiculo_placa].filter(Boolean).join(' - '),
          status: it.status,
          os: it.numero_os ?? '',
          pix: numCsv(it.valor_pix),
          cartao: numCsv(it.valor_cartao),
        })),
      };
    }

    if (tab === 'financeiro') {
      const data = (freshData as DbFinanceiroReport | undefined) ?? financeiroData;
      if (!data) return null;
      const cols = [
        { key: 'data', label: 'Data Ref.', weight: 1.0, align: 'center' as const },
        { key: 'tipo', label: 'Tipo', weight: 0.9, align: 'center' as const },
        { key: 'desc', label: 'Descrição', weight: 2.4 },
        { key: 'cli', label: 'Cliente / Fornecedor', weight: 1.8 },
        { key: 'forma', label: 'Forma Pgto', weight: 1.1, align: 'center' as const },
        { key: 'sit', label: 'Situação', weight: 0.9, align: 'center' as const },
        { key: 'val', label: 'Valor Líq.', weight: 1.2, align: 'right' as const },
      ];
      return {
        filenameBase: `relatorio_financeiro_${finStart || 'inicio'}_a_${finEnd || 'hoje'}`,
        title: 'Relatório Financeiro (Lançamentos)',
        subtitle: `Período (${finDateField === 'pagamento' ? 'Pagamento' : 'Vencimento'}): ${
          finStart ? formatDateBR(finStart) : 'Início'
        } a ${finEnd ? formatDateBR(finEnd) : 'Hoje'}`,
        emitente: data.emitente,
        kpis: [
          { label: 'Lançamentos', value: String(data.summary.totalRegistros) },
          { label: 'Receitas Pagas', value: formatBRL(data.summary.receitasPagas) },
          { label: 'Despesas Pagas', value: formatBRL(data.summary.despesasPagas) },
          { label: 'Receber / Pagar', value: `${formatBRL(data.summary.receitasPendentes)}` },
          { label: 'Saldo Realizado', value: formatBRL(data.summary.saldoRealizado) },
        ],
        columns: cols,
        rows: data.items.map((it) => ({
          data: it.dataReferencia ? formatDateBR(it.dataReferencia) : '—',
          tipo: it.tipo === 'despesa' ? 'Despesa' : 'Receita',
          desc: it.descricao,
          cli: it.clienteNome || '—',
          forma: it.forma_pgto || '—',
          sit: it.baixado ? 'Pago' : 'Pendente',
          val: formatBRL(it.valorLiquido),
        })),
        csvRows: data.items.map((it) => ({
          data: it.dataReferencia ? formatDateBR(it.dataReferencia) : '',
          tipo: it.tipo === 'despesa' ? 'Despesa' : 'Receita',
          desc: it.descricao,
          cli: it.clienteNome,
          forma: it.forma_pgto,
          sit: it.baixado ? 'Pago' : 'Pendente',
          val: numCsv(it.valorLiquido),
        })),
      };
    }

    if (tab === 'sku') {
      const data = (freshData as DbSkuReport | undefined) ?? skuData;
      if (!data) return null;
      if (skuMode === 'consolidated') {
        const cols = [
          { key: 'cod', label: 'Código', weight: 1.0, align: 'center' as const },
          { key: 'desc', label: 'Produto / SKU', weight: 2.8 },
          { key: 'un', label: 'Un.', weight: 0.6, align: 'center' as const },
          { key: 'os', label: 'OS', weight: 0.7, align: 'center' as const },
          { key: 'qtd', label: 'Qtd. Total', weight: 1.0, align: 'right' as const },
          ...(canViewFinance
            ? [{ key: 'val', label: 'Valor Total', weight: 1.3, align: 'right' as const }]
            : []),
        ];
        return {
          filenameBase: `relatorio_sku_consolidado_${new Date().toISOString().slice(0, 10)}`,
          title: 'Relatório SKU — Consolidado por Produto',
          subtitle: `${data.summary.totalSkusDistintos} SKU(s) distintos · ${data.summary.totalMovimentos} movimentações em OS`,
          emitente: data.emitente,
          kpis: [
            { label: 'SKUs Distintos', value: String(data.summary.totalSkusDistintos) },
            { label: 'Movimentos em OS', value: String(data.summary.totalMovimentos) },
            { label: 'Qtd. Total', value: String(data.summary.quantidadeTotal) },
            ...(canViewFinance
              ? [{ label: 'Valor Total', value: formatBRL(data.summary.valorTotal) }]
              : []),
          ],
          columns: cols,
          rows: data.consolidated.map((it) => ({
            cod: it.codDeBarra || `#${it.produtos_id}`,
            desc: it.descricao,
            un: it.unidade,
            os: it.osCount,
            qtd: it.quantidadeTotal,
            val: formatBRL(it.valorTotal),
          })),
          csvRows: data.consolidated.map((it) => ({
            cod: it.codDeBarra || it.produtos_id,
            desc: it.descricao,
            un: it.unidade,
            os: it.osCount,
            qtd: it.quantidadeTotal,
            val: numCsv(it.valorTotal),
          })),
        };
      }
      const cols = [
        { key: 'os', label: 'OS', weight: 0.7, align: 'center' as const },
        { key: 'data', label: 'Data', weight: 1.0, align: 'center' as const },
        { key: 'cli', label: 'Cliente', weight: 2.0 },
        { key: 'desc', label: 'Produto', weight: 2.4 },
        { key: 'qtd', label: 'Qtd.', weight: 0.8, align: 'right' as const },
        ...(canViewFinance
          ? [
              { key: 'unit', label: 'Unitário', weight: 1.1, align: 'right' as const },
              { key: 'sub', label: 'Subtotal', weight: 1.2, align: 'right' as const },
            ]
          : []),
      ];
      return {
        filenameBase: `relatorio_sku_movimentacao_${new Date().toISOString().slice(0, 10)}`,
        title: 'Relatório SKU — Movimentação por Ordem de Serviço',
        subtitle: `${data.summary.totalMovimentos} item(ns) aplicados em Ordens de Serviço`,
        emitente: data.emitente,
        kpis: [
          { label: 'Movimentos', value: String(data.summary.totalMovimentos) },
          { label: 'SKUs Distintos', value: String(data.summary.totalSkusDistintos) },
          { label: 'Qtd. Total', value: String(data.summary.quantidadeTotal) },
          ...(canViewFinance
            ? [{ label: 'Valor Total', value: formatBRL(data.summary.valorTotal) }]
            : []),
        ],
        columns: cols,
        rows: data.items.map((it) => ({
          os: `#${it.numero_os}`,
          data: it.dataInicial ? formatDateBR(it.dataInicial) : '—',
          cli: it.nomeCliente || '—',
          desc: it.descricao,
          qtd: `${it.quantidade} ${it.unidade}`,
          unit: formatBRL(it.preco),
          sub: formatBRL(it.subTotal),
        })),
        csvRows: data.items.map((it) => ({
          os: it.numero_os,
          data: it.dataInicial ? formatDateBR(it.dataInicial) : '',
          cli: it.nomeCliente,
          desc: it.descricao,
          qtd: it.quantidade,
          unit: numCsv(it.preco),
          sub: numCsv(it.subTotal),
        })),
      };
    }

    return null;
  };

  const handleExportPdf = async (freshData?: unknown) => {
    const cfg = buildExportConfig(activeTab, freshData);
    if (!cfg) {
      onNotify('Carregue os dados antes de exportar o PDF.', true);
      return;
    }
    setExportingPdf(true);
    try {
      await exportTabularReportPdf(cfg);
      onNotify('Relatório PDF exportado com sucesso');
    } catch {
      onNotify('Não foi possível gerar o arquivo PDF.', true);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCsv = (freshData?: unknown) => {
    const cfg = buildExportConfig(activeTab, freshData);
    if (!cfg) {
      onNotify('Carregue os dados antes de exportar a planilha.', true);
      return;
    }
    exportTabularReportCsv(cfg);
    onNotify('Planilha CSV exportada com sucesso');
  };

  // Rapid presets (MapOS "Relatórios Rápidos")
  const runRapidPreset = async (
    mode: 'pdf' | 'csv',
    overrides: Record<string, string | boolean>,
    applyState: () => void
  ) => {
    applyState();
    const fresh = await loadCurrentReport(overrides);
    if (!fresh) return;
    if (mode === 'pdf') {
      await handleExportPdf(fresh);
    } else {
      handleExportCsv(fresh);
    }
  };

  if (availableTabs.length === 0) {
    return (
      <div className="rounded-xl border border-[#E3E6EC] bg-white p-8 text-center">
        <AlertTriangle className="mx-auto mb-2 h-8 w-8 text-[#9A5B13]" />
        <h2 className="text-base font-bold text-[#111418]">Acesso restrito a relatórios</h2>
        <p className="mt-1 text-xs text-[#6E7785]">
          Seu perfil de usuário não possui permissões ativas para emitir relatórios.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Category Navigation Bar (responsive pills -> flat horizontal tab strip) */}
      <div className="rounded-xl border border-[#E3E6EC] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
              Central de Relatórios
            </h1>
            <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
              Consultas dinâmicas no banco de dados com exportação oficial em PDF e Planilha Excel.
            </p>
          </div>
          {activeTab !== 'mei' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadCurrentReport()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold text-[#111418] transition-colors hover:bg-[#F5F6F8] disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Atualizar</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleExportCsv()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4DFD7] bg-[#F2F9F4] px-3 text-xs font-semibold text-[#126B3B] transition-colors hover:bg-[#E4F4E9] disabled:opacity-50 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Planilha CSV</span>
              </button>
              <button
                type="button"
                disabled={loading || exportingPdf}
                onClick={() => void handleExportPdf()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932] disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-[#E5A95E]" />
                <span>{exportingPdf ? 'Gerando PDF...' : 'Exportar PDF'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Category Switcher */}
        <div
          className="mt-3 flex gap-1 overflow-x-auto border-t border-[#ECEFF3] pt-3 pb-1"
          role="tablist"
          aria-label="Categorias de relatório"
        >
          {availableTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#111418] text-white'
                    : 'bg-[#F5F6F8] text-[#525B67] hover:bg-[#ECEFF3] hover:text-[#111418]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#E5A95E]' : 'text-[#6E7785]'}`} />
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Embedded Official MEI Report */}
      {activeTab === 'mei' && <MeiReportView embedded onNotify={onNotify} />}

      {/* Tabular Reports Area */}
      {activeTab !== 'mei' && (
        <>
          {/* Rapid Shortcuts + Custom Filters Card */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* MapOS-style Rapid Presets */}
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-4 lg:col-span-4">
              <div className="flex items-center gap-2 border-b border-[#ECEFF3] pb-2.5">
                <FileText className="h-4 w-4 text-[#9A5B13]" />
                <h2 className="text-xs font-bold tracking-wide text-[#111418] uppercase">
                  Relatórios Rápidos
                </h2>
              </div>

              <div className="mt-3 flex flex-col gap-2">
                {activeTab === 'clientes' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          { startDate: '', endDate: '', search: '', tipoCliente: 'todos' },
                          () => {
                            setCliStart('');
                            setCliEnd('');
                            setCliSearch('');
                            setCliTipo('todos');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-left text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>Todos os Clientes (PDF)</span>
                      <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'csv',
                          { startDate: '', endDate: '', search: '', tipoCliente: 'todos' },
                          () => {
                            setCliStart('');
                            setCliEnd('');
                            setCliSearch('');
                            setCliTipo('todos');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#D4DFD7] bg-[#F2F9F4] px-3 py-2 text-left text-xs font-semibold text-[#126B3B] hover:bg-[#E4F4E9]"
                    >
                      <span>Todos os Clientes (Planilha)</span>
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}

                {activeTab === 'produtos' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          {
                            search: '',
                            precoMin: '',
                            precoMax: '',
                            estoqueMin: '',
                            estoqueMax: '',
                            onlyMinStock: false,
                          },
                          () => {
                            setProdSearch('');
                            setProdPrecoMin('');
                            setProdPrecoMax('');
                            setProdEstMin('');
                            setProdEstMax('');
                            setProdOnlyMinStock(false);
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-left text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>Todos os Produtos (PDF)</span>
                      <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          {
                            search: '',
                            precoMin: '',
                            precoMax: '',
                            estoqueMin: '',
                            estoqueMax: '',
                            onlyMinStock: true,
                          },
                          () => {
                            setProdSearch('');
                            setProdPrecoMin('');
                            setProdPrecoMax('');
                            setProdEstMin('');
                            setProdEstMax('');
                            setProdOnlyMinStock(true);
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#F5D6B3] bg-[#FFF8F0] px-3 py-2 text-left text-xs font-semibold text-[#9A5B13] hover:bg-[#FDF0DF]"
                    >
                      <span>Com Estoque Mínimo (PDF)</span>
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}

                {activeTab === 'servicos' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          { servico: '', cliente: '', precoMin: '', precoMax: '' },
                          () => {
                            setSrvNome('');
                            setSrvCliente('');
                            setSrvPrecoMin('');
                            setSrvPrecoMax('');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-left text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>Todos os Serviços (PDF)</span>
                      <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'csv',
                          { servico: '', cliente: '', precoMin: '', precoMax: '' },
                          () => {
                            setSrvNome('');
                            setSrvCliente('');
                            setSrvPrecoMin('');
                            setSrvPrecoMax('');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#D4DFD7] bg-[#F2F9F4] px-3 py-2 text-left text-xs font-semibold text-[#126B3B] hover:bg-[#E4F4E9]"
                    >
                      <span>Catálogo e Desempenho (Planilha)</span>
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}

                {activeTab === 'os' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          {
                            startDate: monthRange.startDate,
                            endDate: monthRange.endDate,
                            cliente: '',
                            status: 'todos',
                            faturado: 'todos',
                          },
                          () => {
                            setOsStart(monthRange.startDate);
                            setOsEnd(monthRange.endDate);
                            setOsCliente('');
                            setOsStatus('todos');
                            setOsFaturado('todos');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-left text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>OS do Mês Atual (PDF)</span>
                      <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          {
                            startDate: '',
                            endDate: '',
                            cliente: '',
                            status: 'Aberto',
                            faturado: 'todos',
                          },
                          () => {
                            setOsStart('');
                            setOsEnd('');
                            setOsCliente('');
                            setOsStatus('Aberto');
                            setOsFaturado('todos');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-left text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>OS em Aberto (PDF)</span>
                      <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
                    </button>
                  </>
                )}

                {activeTab === 'orcamentos' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          { startDate: '', endDate: '', cliente: '', status: 'todos' },
                          () => {
                            setOrcStart('');
                            setOrcEnd('');
                            setOrcCliente('');
                            setOrcStatus('todos');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-left text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>Todos os Orçamentos (PDF)</span>
                      <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          { startDate: '', endDate: '', cliente: '', status: 'pendente' },
                          () => {
                            setOrcStart('');
                            setOrcEnd('');
                            setOrcCliente('');
                            setOrcStatus('pendente');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#F5D6B3] bg-[#FFF8F0] px-3 py-2 text-left text-xs font-semibold text-[#9A5B13] hover:bg-[#FDF0DF]"
                    >
                      <span>Orçamentos Pendentes (PDF)</span>
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}

                {activeTab === 'financeiro' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          {
                            startDate: monthRange.startDate,
                            endDate: monthRange.endDate,
                            tipo: 'todos',
                            situacao: 'todos',
                            formaPgto: 'todas',
                            dateField: 'vencimento',
                          },
                          () => {
                            setFinStart(monthRange.startDate);
                            setFinEnd(monthRange.endDate);
                            setFinTipo('todos');
                            setFinSituacao('todos');
                            setFinForma('todas');
                            setFinDateField('vencimento');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-left text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>Lançamentos do Mês (PDF)</span>
                      <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runRapidPreset(
                          'pdf',
                          {
                            startDate: '',
                            endDate: '',
                            tipo: 'receita',
                            situacao: 'pendente',
                            formaPgto: 'todas',
                            dateField: 'vencimento',
                          },
                          () => {
                            setFinStart('');
                            setFinEnd('');
                            setFinTipo('receita');
                            setFinSituacao('pendente');
                            setFinForma('todas');
                            setFinDateField('vencimento');
                          }
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-[#F5D6B3] bg-[#FFF8F0] px-3 py-2 text-left text-xs font-semibold text-[#9A5B13] hover:bg-[#FDF0DF]"
                    >
                      <span>Receitas Pendentes (PDF)</span>
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}

                {activeTab === 'sku' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSkuMode('consolidated');
                        void runRapidPreset(
                          'pdf',
                          { startDate: '', endDate: '', cliente: '', produto: '' },
                          () => {
                            setSkuStart('');
                            setSkuEnd('');
                            setSkuCliente('');
                            setSkuProduto('');
                          }
                        );
                      }}
                      className="flex items-center justify-between rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-left text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>Resumo Consolidado SKU (PDF)</span>
                      <Download className="h-3.5 w-3.5 text-[#9A5B13]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSkuMode('items');
                        void runRapidPreset(
                          'csv',
                          { startDate: '', endDate: '', cliente: '', produto: '' },
                          () => {
                            setSkuStart('');
                            setSkuEnd('');
                            setSkuCliente('');
                            setSkuProduto('');
                          }
                        );
                      }}
                      className="flex items-center justify-between rounded-lg border border-[#D4DFD7] bg-[#F2F9F4] px-3 py-2 text-left text-xs font-semibold text-[#126B3B] hover:bg-[#E4F4E9]"
                    >
                      <span>Itens Aplicados por OS (Planilha)</span>
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* MapOS-style Custom Filter Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadCurrentReport();
              }}
              className="rounded-xl border border-[#E3E6EC] bg-white p-4 lg:col-span-8"
            >
              <div className="flex items-center justify-between border-b border-[#ECEFF3] pb-2.5">
                <div className="flex items-center gap-2">
                  <Filter className="h-4 w-4 text-[#9A5B13]" />
                  <h2 className="text-xs font-bold tracking-wide text-[#111418] uppercase">
                    Relatórios Customizáveis
                  </h2>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#9A5B13] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#7F4A0E] disabled:opacity-50"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>Aplicar Filtros</span>
                </button>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {activeTab === 'clientes' && (
                  <>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Data Cadastro De</span>
                      <input
                        type="date"
                        value={cliStart}
                        onChange={(e) => setCliStart(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Data Cadastro Até</span>
                      <input
                        type="date"
                        value={cliEnd}
                        onChange={(e) => setCliEnd(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Tipo de Cadastro</span>
                      <select
                        value={cliTipo}
                        onChange={(e) => setCliTipo(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="todos">Todos</option>
                        <option value="0">Somente Clientes</option>
                        <option value="1">Somente Fornecedores</option>
                      </select>
                    </label>
                    <label className="block text-xs sm:col-span-2 lg:col-span-3">
                      <span className="mb-1 block font-medium text-[#525B67]">
                        Buscar (Nome, CPF/CNPJ, Telefone, Placa ou Cidade)
                      </span>
                      <input
                        type="text"
                        value={cliSearch}
                        onChange={(e) => setCliSearch(e.target.value)}
                        placeholder="Ex: Silva, ABC-1234, Curitiba..."
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                  </>
                )}

                {activeTab === 'produtos' && (
                  <>
                    <label className="block text-xs sm:col-span-2 lg:col-span-3">
                      <span className="mb-1 block font-medium text-[#525B67]">
                        Produto ou Código de Barras
                      </span>
                      <input
                        type="text"
                        value={prodSearch}
                        onChange={(e) => setProdSearch(e.target.value)}
                        placeholder="Nome, código ou referência..."
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Preço Venda Mín.</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={prodPrecoMin}
                        onChange={(e) => setProdPrecoMin(e.target.value)}
                        placeholder="0,00"
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Preço Venda Máx.</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={prodPrecoMax}
                        onChange={(e) => setProdPrecoMax(e.target.value)}
                        placeholder="9999,99"
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <div className="flex items-end pb-1">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#111418]">
                        <input
                          type="checkbox"
                          checked={prodOnlyMinStock}
                          onChange={(e) => setProdOnlyMinStock(e.target.checked)}
                          className="h-4 w-4 accent-[#9A5B13]"
                        />
                        <span>Somente estoque mínimo</span>
                      </label>
                    </div>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Estoque De</span>
                      <input
                        type="number"
                        min="0"
                        value={prodEstMin}
                        onChange={(e) => setProdEstMin(e.target.value)}
                        placeholder="0"
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Estoque Até</span>
                      <input
                        type="number"
                        min="0"
                        value={prodEstMax}
                        onChange={(e) => setProdEstMax(e.target.value)}
                        placeholder="999"
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                  </>
                )}

                {activeTab === 'servicos' && (
                  <>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Nome do Serviço</span>
                      <input
                        type="text"
                        value={srvNome}
                        onChange={(e) => setSrvNome(e.target.value)}
                        placeholder="Ex: Polimento, Higienização..."
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">
                        Cliente (Executado em OS)
                      </span>
                      <input
                        type="text"
                        value={srvCliente}
                        onChange={(e) => setSrvCliente(e.target.value)}
                        placeholder="Filtrar por cliente..."
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block text-xs">
                        <span className="mb-1 block font-medium text-[#525B67]">Preço De</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={srvPrecoMin}
                          onChange={(e) => setSrvPrecoMin(e.target.value)}
                          placeholder="0,00"
                          className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                        />
                      </label>
                      <label className="block text-xs">
                        <span className="mb-1 block font-medium text-[#525B67]">Preço Até</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={srvPrecoMax}
                          onChange={(e) => setSrvPrecoMax(e.target.value)}
                          placeholder="9999"
                          className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                        />
                      </label>
                    </div>
                  </>
                )}

                {activeTab === 'os' && (
                  <>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Data De</span>
                      <input
                        type="date"
                        value={osStart}
                        onChange={(e) => setOsStart(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Data Até</span>
                      <input
                        type="date"
                        value={osEnd}
                        onChange={(e) => setOsEnd(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Status da OS</span>
                      <select
                        value={osStatus}
                        onChange={(e) => setOsStatus(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="todos">Todos</option>
                        <option value="Aberto">Aberto</option>
                        <option value="Em Andamento">Em Andamento</option>
                        <option value="Orçamento">Orçamento</option>
                        <option value="Finalizado">Finalizado</option>
                        <option value="Faturado">Faturado</option>
                        <option value="Cancelado">Cancelado</option>
                      </select>
                    </label>
                    <label className="block text-xs sm:col-span-2">
                      <span className="mb-1 block font-medium text-[#525B67]">
                        Cliente, Veículo, Placa ou Nº OS
                      </span>
                      <input
                        type="text"
                        value={osCliente}
                        onChange={(e) => setOsCliente(e.target.value)}
                        placeholder="Ex: João, Civic, ABC1D23..."
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Faturamento</span>
                      <select
                        value={osFaturado}
                        onChange={(e) => setOsFaturado(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="todos">Todas</option>
                        <option value="sim">Somente faturadas</option>
                        <option value="nao">Não faturadas</option>
                      </select>
                    </label>
                  </>
                )}

                {activeTab === 'orcamentos' && (
                  <>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Emissão De</span>
                      <input
                        type="date"
                        value={orcStart}
                        onChange={(e) => setOrcStart(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Emissão Até</span>
                      <input
                        type="date"
                        value={orcEnd}
                        onChange={(e) => setOrcEnd(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Situação</span>
                      <select
                        value={orcStatus}
                        onChange={(e) => setOrcStatus(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="todos">Todos</option>
                        <option value="pendente">Pendentes</option>
                        <option value="aprovado">Aprovados</option>
                        <option value="recusado">Recusados</option>
                      </select>
                    </label>
                    <label className="block text-xs sm:col-span-2 lg:col-span-3">
                      <span className="mb-1 block font-medium text-[#525B67]">
                        Cliente, Telefone, Veículo ou Placa
                      </span>
                      <input
                        type="text"
                        value={orcCliente}
                        onChange={(e) => setOrcCliente(e.target.value)}
                        placeholder="Filtrar orçamentos..."
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                  </>
                )}

                {activeTab === 'financeiro' && (
                  <>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Data De</span>
                      <input
                        type="date"
                        value={finStart}
                        onChange={(e) => setFinStart(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Data Até</span>
                      <input
                        type="date"
                        value={finEnd}
                        onChange={(e) => setFinEnd(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Critério de Data</span>
                      <select
                        value={finDateField}
                        onChange={(e) =>
                          setFinDateField(
                            e.target.value === 'pagamento' ? 'pagamento' : 'vencimento'
                          )
                        }
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="vencimento">Data de Vencimento</option>
                        <option value="pagamento">Data de Pagamento</option>
                      </select>
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Tipo</span>
                      <select
                        value={finTipo}
                        onChange={(e) => setFinTipo(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="todos">Todos</option>
                        <option value="receita">Receitas</option>
                        <option value="despesa">Despesas</option>
                      </select>
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Situação</span>
                      <select
                        value={finSituacao}
                        onChange={(e) => setFinSituacao(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="todos">Todas</option>
                        <option value="pago">Pago / Baixado</option>
                        <option value="pendente">Pendente</option>
                      </select>
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Forma de Pgto</span>
                      <select
                        value={finForma}
                        onChange={(e) => setFinForma(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="todas">Todas</option>
                        <option value="Pix">Pix</option>
                        <option value="Dinheiro">Dinheiro</option>
                        <option value="Cartão de Crédito">Cartão de Crédito</option>
                        <option value="Cartão de Débito">Cartão de Débito</option>
                        <option value="Transferência">Transferência</option>
                      </select>
                    </label>
                  </>
                )}

                {activeTab === 'sku' && (
                  <>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Data OS De</span>
                      <input
                        type="date"
                        value={skuStart}
                        onChange={(e) => setSkuStart(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Data OS Até</span>
                      <input
                        type="date"
                        value={skuEnd}
                        onChange={(e) => setSkuEnd(e.target.value)}
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Visão SKU</span>
                      <select
                        value={skuMode}
                        onChange={(e) =>
                          setSkuMode(e.target.value === 'items' ? 'items' : 'consolidated')
                        }
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      >
                        <option value="consolidated">Consolidado por Produto</option>
                        <option value="items">Detalhado por OS</option>
                      </select>
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block font-medium text-[#525B67]">Cliente ou Nº OS</span>
                      <input
                        type="text"
                        value={skuCliente}
                        onChange={(e) => setSkuCliente(e.target.value)}
                        placeholder="Cliente ou número da OS..."
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                    <label className="block text-xs sm:col-span-2">
                      <span className="mb-1 block font-medium text-[#525B67]">
                        Produto ou Código de Barras
                      </span>
                      <input
                        type="text"
                        value={skuProduto}
                        onChange={(e) => setSkuProduto(e.target.value)}
                        placeholder="Nome do produto ou código..."
                        className="w-full rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 py-1.5 text-xs text-[#111418]"
                      />
                    </label>
                  </>
                )}
              </div>
            </form>
          </div>

          {error && (
            <div className="rounded-xl border border-[#F5C2C7] bg-[#FDF2F2] px-4 py-3 text-xs font-medium text-[#B42318]">
              {error}
            </div>
          )}

          {/* Report Summary Strip + Results Table */}
          {activeTab === 'clientes' && clientesData && (
            <ReportSection
              kpis={[
                { label: 'Total Listado', value: String(clientesData.summary.totalRegistros) },
                { label: 'Clientes', value: String(clientesData.summary.totalClientes) },
                { label: 'Fornecedores', value: String(clientesData.summary.totalFornecedores) },
                { label: 'OS Vinculadas', value: String(clientesData.summary.totalOs) },
                ...(canViewFinance
                  ? [{ label: 'Total Faturado', value: formatBRL(clientesData.summary.totalFaturado) }]
                  : []),
              ]}
              isEmpty={clientesData.items.length === 0}
              emptyMessage="Nenhum cliente encontrado com os filtros aplicados."
            >
              <div className="divide-y divide-[#ECEFF3] md:hidden">
                {clientesData.items.map((it) => (
                  <div key={it.idClientes} className="space-y-1 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#111418]">
                        #{it.numero_cadastro} · {it.nomeCliente}
                      </span>
                      {canViewFinance && (
                        <span className="font-mono tabular-nums font-bold text-[#111418]">
                          {formatBRL(it.totalGasto)}
                        </span>
                      )}
                    </div>
                    <p className="text-[#525B67]">
                      {it.telefone || 'Sem telefone'} · {it.veiculoResumo || 'Sem veículo'}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-[#6E7785]">
                      <span>{it.tipoCadastro}</span>
                      <span>
                        {it.osCount} OS · {it.dataCadastro ? formatDateBR(it.dataCadastro) : '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-semibold tracking-wide text-[#525B67] uppercase">
                    <tr>
                      <th className="px-3 py-2.5">Nº</th>
                      <th className="px-3 py-2.5">Cliente</th>
                      <th className="px-3 py-2.5">CPF/CNPJ</th>
                      <th className="px-3 py-2.5">Telefone</th>
                      <th className="px-3 py-2.5">Veículos</th>
                      <th className="px-3 py-2.5">Cadastro</th>
                      <th className="px-3 py-2.5 text-center">OS</th>
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Total Gasto</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF3]">
                    {clientesData.items.map((it) => (
                      <tr key={it.idClientes} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-2 font-mono tabular-nums text-[#6E7785]">#{it.numero_cadastro}</td>
                        <td className="px-3 py-2 font-semibold text-[#111418]">
                          {it.nomeCliente}
                          {it.isFornecedor && (
                            <span className="ml-1.5 rounded bg-[#F5F6F8] px-1.5 py-0.5 text-[10px] font-medium text-[#525B67]">
                              Forn.
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-[#525B67]">{it.documento || '—'}</td>
                        <td className="px-3 py-2 text-[#525B67]">{it.telefone || '—'}</td>
                        <td className="max-w-[260px] truncate px-3 py-2 text-[#525B67]">
                          {it.veiculoResumo || '—'}
                        </td>
                        <td className="px-3 py-2 text-[#525B67]">
                          {it.dataCadastro ? formatDateBR(it.dataCadastro) : '—'}
                        </td>
                        <td className="px-3 py-2 text-center font-mono tabular-nums">{it.osCount}</td>
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#111418]">
                            {formatBRL(it.totalGasto)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ReportSection>
          )}

          {activeTab === 'produtos' && produtosData && (
            <ReportSection
              kpis={[
                { label: 'Produtos', value: String(produtosData.summary.totalProdutos) },
                { label: 'Estoque Mínimo', value: String(produtosData.summary.estoqueBaixoCount) },
                { label: 'Unidades Totais', value: String(produtosData.summary.totalUnidades) },
                ...(canViewFinance
                  ? [
                      { label: 'Valor em Venda', value: formatBRL(produtosData.summary.valorTotalVenda) },
                      { label: 'Valor em Custo', value: formatBRL(produtosData.summary.valorTotalCusto) },
                    ]
                  : []),
              ]}
              isEmpty={produtosData.items.length === 0}
              emptyMessage="Nenhum produto encontrado com os filtros aplicados."
            >
              <div className="divide-y divide-[#ECEFF3] md:hidden">
                {produtosData.items.map((it) => (
                  <div key={it.idProdutos} className="space-y-1 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#111418]">{it.descricao}</span>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          it.estoqueBaixo ? 'text-[#B42318]' : 'text-[#126B3B]'
                        }`}
                      >
                        Est: {it.estoque} {it.unidade}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6E7785]">
                      <span>Mín: {it.estoqueMinimo}</span>
                      {canViewFinance && (
                        <span>
                          Venda {formatBRL(it.precoVenda)} · Total {formatBRL(it.valorEstoqueVenda)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-semibold tracking-wide text-[#525B67] uppercase">
                    <tr>
                      <th className="px-3 py-2.5">Código</th>
                      <th className="px-3 py-2.5">Descrição</th>
                      <th className="px-3 py-2.5 text-center">Un.</th>
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Compra</th>}
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Venda</th>}
                      <th className="px-3 py-2.5 text-right">Estoque</th>
                      <th className="px-3 py-2.5 text-right">Mín.</th>
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Subtotal Venda</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF3]">
                    {produtosData.items.map((it) => (
                      <tr key={it.idProdutos} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-2 font-mono tabular-nums text-[#6E7785]">
                          {it.codDeBarra || `#${it.idProdutos}`}
                        </td>
                        <td className="px-3 py-2 font-semibold text-[#111418]">{it.descricao}</td>
                        <td className="px-3 py-2 text-center text-[#525B67]">{it.unidade}</td>
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#525B67]">
                            {formatBRL(it.precoCompra)}
                          </td>
                        )}
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#111418]">
                            {formatBRL(it.precoVenda)}
                          </td>
                        )}
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums font-bold ${
                            it.estoqueBaixo ? 'text-[#B42318]' : 'text-[#126B3B]'
                          }`}
                        >
                          {it.estoque}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#6E7785]">
                          {it.estoqueMinimo}
                        </td>
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#111418]">
                            {formatBRL(it.valorEstoqueVenda)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ReportSection>
          )}

          {activeTab === 'servicos' && servicosData && (
            <ReportSection
              kpis={[
                { label: 'Serviços', value: String(servicosData.summary.totalServicos) },
                { label: 'Execuções em OS', value: String(servicosData.summary.totalExecucoes) },
                ...(canViewFinance
                  ? [
                      { label: 'Preço Médio', value: formatBRL(servicosData.summary.precoMedio) },
                      {
                        label: 'Faturamento OS',
                        value: formatBRL(servicosData.summary.faturamentoTotal),
                      },
                    ]
                  : []),
              ]}
              isEmpty={servicosData.items.length === 0}
              emptyMessage="Nenhum serviço encontrado com os filtros aplicados."
            >
              <div className="divide-y divide-[#ECEFF3] md:hidden">
                {servicosData.items.map((it) => (
                  <div key={it.idServicos} className="space-y-1 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#111418]">{it.nome}</span>
                      {canViewFinance && (
                        <span className="font-mono tabular-nums font-bold text-[#111418]">
                          {formatBRL(it.preco)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6E7785]">
                      <span>{it.qtdRealizada} execuções</span>
                      {canViewFinance && <span>Fat. OS: {formatBRL(it.faturamentoOs)}</span>}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-semibold tracking-wide text-[#525B67] uppercase">
                    <tr>
                      <th className="px-3 py-2.5">ID</th>
                      <th className="px-3 py-2.5">Serviço</th>
                      <th className="px-3 py-2.5 text-center">Manutenção</th>
                      <th className="px-3 py-2.5 text-right">Exec. OS</th>
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Preço</th>}
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Insumos</th>}
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Faturamento OS</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF3]">
                    {servicosData.items.map((it) => (
                      <tr key={it.idServicos} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-2 font-mono tabular-nums text-[#6E7785]">#{it.idServicos}</td>
                        <td className="px-3 py-2 font-semibold text-[#111418]">{it.nome}</td>
                        <td className="px-3 py-2 text-center text-[#525B67]">
                          {it.manutencaoObrigatoria ? `Sim (${it.intervalosMeses || '—'}m)` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{it.qtdRealizada}</td>
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#111418]">
                            {formatBRL(it.preco)}
                          </td>
                        )}
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#525B67]">
                            {formatBRL(it.custoInsumos)}
                          </td>
                        )}
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#111418]">
                            {formatBRL(it.faturamentoOs)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ReportSection>
          )}

          {activeTab === 'os' && osData && (
            <ReportSection
              kpis={[
                { label: 'Total OS', value: String(osData.summary.totalOs) },
                { label: 'Faturadas', value: String(osData.summary.osFaturadas) },
                { label: 'Canceladas', value: String(osData.summary.osCanceladas) },
                ...(canViewFinance
                  ? [
                      { label: 'Valor Ativas', value: formatBRL(osData.summary.valorTotal) },
                      { label: 'Valor Faturado', value: formatBRL(osData.summary.valorFaturado) },
                    ]
                  : []),
              ]}
              isEmpty={osData.items.length === 0}
              emptyMessage="Nenhuma Ordem de Serviço encontrada para o filtro selecionado."
            >
              <div className="divide-y divide-[#ECEFF3] md:hidden">
                {osData.items.map((it) => (
                  <div key={it.idOs} className="space-y-1 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#111418]">
                        OS #{it.numero_os} · {it.nomeCliente}
                      </span>
                      {canViewFinance && (
                        <span className="font-mono tabular-nums font-bold text-[#111418]">
                          {formatBRL(it.valorTotal)}
                        </span>
                      )}
                    </div>
                    <p className="text-[#525B67]">
                      {[it.veiculo, it.placa].filter(Boolean).join(' · ') || 'Sem veículo'}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-[#6E7785]">
                      <span>
                        {it.status} {it.faturado ? '· Faturada' : ''}
                      </span>
                      <span>{it.dataInicial ? formatDateBR(it.dataInicial) : '—'}</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-semibold tracking-wide text-[#525B67] uppercase">
                    <tr>
                      <th className="px-3 py-2.5">OS</th>
                      <th className="px-3 py-2.5">Data</th>
                      <th className="px-3 py-2.5">Cliente</th>
                      <th className="px-3 py-2.5">Veículo / Placa</th>
                      <th className="px-3 py-2.5">Serviços</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-3 py-2.5 text-center">Fat.</th>
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Total</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF3]">
                    {osData.items.map((it) => (
                      <tr key={it.idOs} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-2 font-mono tabular-nums font-bold text-[#111418]">
                          #{it.numero_os}
                        </td>
                        <td className="px-3 py-2 text-[#525B67]">
                          {it.dataInicial ? formatDateBR(it.dataInicial) : '—'}
                        </td>
                        <td className="px-3 py-2 font-medium text-[#111418]">{it.nomeCliente}</td>
                        <td className="px-3 py-2 text-[#525B67]">
                          {[it.veiculo, it.placa].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="max-w-[240px] truncate px-3 py-2 text-[#525B67]">
                          {it.servicosResumo || '—'}
                        </td>
                        <td className="px-3 py-2 text-center font-medium text-[#111418]">
                          {it.status}
                        </td>
                        <td className="px-3 py-2 text-center text-[#525B67]">
                          {it.faturado ? 'Sim' : 'Não'}
                        </td>
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#111418]">
                            {formatBRL(it.valorTotal)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ReportSection>
          )}

          {activeTab === 'orcamentos' && orcamentosData && (
            <ReportSection
              kpis={[
                { label: 'Total', value: String(orcamentosData.summary.totalOrcamentos) },
                { label: 'Pendentes', value: String(orcamentosData.summary.pendentes) },
                { label: 'Aprovados', value: String(orcamentosData.summary.aprovados) },
                { label: 'Recusados', value: String(orcamentosData.summary.recusados) },
                ...(canViewFinance
                  ? [
                      {
                        label: 'Valor Aprovado',
                        value: formatBRL(orcamentosData.summary.valorAprovado),
                      },
                    ]
                  : []),
              ]}
              isEmpty={orcamentosData.items.length === 0}
              emptyMessage="Nenhum orçamento encontrado para os filtros aplicados."
            >
              <div className="divide-y divide-[#ECEFF3] md:hidden">
                {orcamentosData.items.map((it) => (
                  <div key={it.idOrcamento} className="space-y-1 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#111418]">
                        ORC #{it.numero_orcamento} · {it.cliente_nome}
                      </span>
                      {canViewFinance && (
                        <span className="font-mono tabular-nums font-bold text-[#111418]">
                          {formatBRL(it.valor_pix)}
                        </span>
                      )}
                    </div>
                    <p className="text-[#525B67]">
                      {[it.veiculo_modelo, it.veiculo_placa].filter(Boolean).join(' · ') || '—'}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-[#6E7785]">
                      <span className="uppercase">{it.status}</span>
                      <span>
                        {it.numero_os ? `OS #${it.numero_os} · ` : ''}
                        {it.data_emissao ? formatDateBR(it.data_emissao) : '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-semibold tracking-wide text-[#525B67] uppercase">
                    <tr>
                      <th className="px-3 py-2.5">Nº</th>
                      <th className="px-3 py-2.5">Emissão</th>
                      <th className="px-3 py-2.5">Cliente</th>
                      <th className="px-3 py-2.5">Veículo / Placa</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-3 py-2.5 text-center">OS Gerada</th>
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Total Pix</th>}
                      {canViewFinance && <th className="px-3 py-2.5 text-right">Total Cartão</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF3]">
                    {orcamentosData.items.map((it) => (
                      <tr key={it.idOrcamento} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-2 font-mono tabular-nums font-bold text-[#111418]">
                          #{it.numero_orcamento}
                        </td>
                        <td className="px-3 py-2 text-[#525B67]">
                          {it.data_emissao ? formatDateBR(it.data_emissao) : '—'}
                        </td>
                        <td className="px-3 py-2 font-medium text-[#111418]">{it.cliente_nome}</td>
                        <td className="px-3 py-2 text-[#525B67]">
                          {[it.veiculo_modelo, it.veiculo_placa].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="px-3 py-2 text-center font-semibold uppercase">
                          {it.status}
                        </td>
                        <td className="px-3 py-2 text-center font-mono tabular-nums text-[#525B67]">
                          {it.numero_os ? `#${it.numero_os}` : '—'}
                        </td>
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#126B3B]">
                            {formatBRL(it.valor_pix)}
                          </td>
                        )}
                        {canViewFinance && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-[#111418]">
                            {formatBRL(it.valor_cartao)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ReportSection>
          )}

          {activeTab === 'financeiro' && financeiroData && (
            <ReportSection
              kpis={[
                { label: 'Lançamentos', value: String(financeiroData.summary.totalRegistros) },
                { label: 'Receitas Pagas', value: formatBRL(financeiroData.summary.receitasPagas) },
                { label: 'Despesas Pagas', value: formatBRL(financeiroData.summary.despesasPagas) },
                {
                  label: 'Receitas Pendentes',
                  value: formatBRL(financeiroData.summary.receitasPendentes),
                },
                {
                  label: 'Saldo Realizado',
                  value: formatBRL(financeiroData.summary.saldoRealizado),
                },
              ]}
              isEmpty={financeiroData.items.length === 0}
              emptyMessage="Nenhum lançamento financeiro encontrado no período."
            >
              <div className="divide-y divide-[#ECEFF3] md:hidden">
                {financeiroData.items.map((it) => (
                  <div key={it.idLancamentos} className="space-y-1 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#111418]">{it.descricao}</span>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          it.tipo === 'despesa' ? 'text-[#B42318]' : 'text-[#126B3B]'
                        }`}
                      >
                        {it.tipo === 'despesa' ? '-' : '+'} {formatBRL(it.valorLiquido)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6E7785]">
                      <span>
                        {it.clienteNome || 'Sem cliente'} · {it.forma_pgto || '—'}
                      </span>
                      <span>
                        {it.baixado ? 'Pago' : 'Pendente'} ·{' '}
                        {it.dataReferencia ? formatDateBR(it.dataReferencia) : '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-semibold tracking-wide text-[#525B67] uppercase">
                    <tr>
                      <th className="px-3 py-2.5">Data</th>
                      <th className="px-3 py-2.5">Tipo</th>
                      <th className="px-3 py-2.5">Descrição</th>
                      <th className="px-3 py-2.5">Cliente / Fornecedor</th>
                      <th className="px-3 py-2.5">Forma Pgto</th>
                      <th className="px-3 py-2.5 text-center">Situação</th>
                      <th className="px-3 py-2.5 text-right">Valor Líq.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF3]">
                    {financeiroData.items.map((it) => (
                      <tr key={it.idLancamentos} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-2 text-[#525B67]">
                          {it.dataReferencia ? formatDateBR(it.dataReferencia) : '—'}
                        </td>
                        <td className="px-3 py-2 font-semibold">
                          <span
                            className={
                              it.tipo === 'despesa' ? 'text-[#B42318]' : 'text-[#126B3B]'
                            }
                          >
                            {it.tipo === 'despesa' ? 'Despesa' : 'Receita'}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-medium text-[#111418]">{it.descricao}</td>
                        <td className="px-3 py-2 text-[#525B67]">{it.clienteNome || '—'}</td>
                        <td className="px-3 py-2 text-[#525B67]">{it.forma_pgto || '—'}</td>
                        <td className="px-3 py-2 text-center font-medium">
                          {it.baixado ? 'Pago' : 'Pendente'}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                            it.tipo === 'despesa' ? 'text-[#B42318]' : 'text-[#126B3B]'
                          }`}
                        >
                          {formatBRL(it.valorLiquido)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </ReportSection>
          )}

          {activeTab === 'sku' && skuData && (
            <ReportSection
              kpis={[
                { label: 'SKUs Distintos', value: String(skuData.summary.totalSkusDistintos) },
                { label: 'Movimentos em OS', value: String(skuData.summary.totalMovimentos) },
                { label: 'Qtd. Total', value: String(skuData.summary.quantidadeTotal) },
                ...(canViewFinance
                  ? [{ label: 'Valor Total', value: formatBRL(skuData.summary.valorTotal) }]
                  : []),
              ]}
              isEmpty={
                skuMode === 'consolidated'
                  ? skuData.consolidated.length === 0
                  : skuData.items.length === 0
              }
              emptyMessage="Nenhuma movimentação de produto em Ordem de Serviço encontrada."
            >
              {skuMode === 'consolidated' ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-semibold tracking-wide text-[#525B67] uppercase">
                      <tr>
                        <th className="px-3 py-2.5">Código</th>
                        <th className="px-3 py-2.5">Produto / SKU</th>
                        <th className="px-3 py-2.5 text-center">Un.</th>
                        <th className="px-3 py-2.5 text-center">OS</th>
                        <th className="px-3 py-2.5 text-right">Qtd. Total</th>
                        {canViewFinance && <th className="px-3 py-2.5 text-right">Valor Total</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEFF3]">
                      {skuData.consolidated.map((it) => (
                        <tr key={`${it.produtos_id}-${it.descricao}`} className="hover:bg-[#FAFBFD]">
                          <td className="px-3 py-2 font-mono tabular-nums text-[#6E7785]">
                            {it.codDeBarra || `#${it.produtos_id}`}
                          </td>
                          <td className="px-3 py-2 font-semibold text-[#111418]">
                            {it.descricao}
                          </td>
                          <td className="px-3 py-2 text-center text-[#525B67]">{it.unidade}</td>
                          <td className="px-3 py-2 text-center font-mono tabular-nums">{it.osCount}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">
                            {it.quantidadeTotal}
                          </td>
                          {canViewFinance && (
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#111418]">
                              {formatBRL(it.valorTotal)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[11px] font-semibold tracking-wide text-[#525B67] uppercase">
                      <tr>
                        <th className="px-3 py-2.5">OS</th>
                        <th className="px-3 py-2.5">Data</th>
                        <th className="px-3 py-2.5">Cliente</th>
                        <th className="px-3 py-2.5">Produto</th>
                        <th className="px-3 py-2.5 text-right">Qtd.</th>
                        {canViewFinance && <th className="px-3 py-2.5 text-right">Unitário</th>}
                        {canViewFinance && <th className="px-3 py-2.5 text-right">Subtotal</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEFF3]">
                      {skuData.items.map((it) => (
                        <tr key={it.idProdutos_os} className="hover:bg-[#FAFBFD]">
                          <td className="px-3 py-2 font-mono tabular-nums font-bold text-[#111418]">
                            #{it.numero_os}
                          </td>
                          <td className="px-3 py-2 text-[#525B67]">
                            {it.dataInicial ? formatDateBR(it.dataInicial) : '—'}
                          </td>
                          <td className="px-3 py-2 text-[#111418]">{it.nomeCliente || '—'}</td>
                          <td className="px-3 py-2 font-medium text-[#111418]">{it.descricao}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {it.quantidade} {it.unidade}
                          </td>
                          {canViewFinance && (
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-[#525B67]">
                              {formatBRL(it.preco)}
                            </td>
                          )}
                          {canViewFinance && (
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#111418]">
                              {formatBRL(it.subTotal)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </ReportSection>
          )}
        </>
      )}
    </div>
  );
}

function ReportSection({
  kpis,
  isEmpty,
  emptyMessage,
  children,
}: {
  kpis: Array<{ label: string; value: string }>;
  isEmpty: boolean;
  emptyMessage: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="rounded-xl border border-[#E3E6EC] bg-white px-3.5 py-3"
          >
            <p className="text-[10.5px] font-semibold tracking-wide text-[#6E7785] uppercase">
              {k.label}
            </p>
            <p className="mt-1 truncate font-mono tabular-nums text-sm font-bold text-[#111418] sm:text-base">
              {k.value}
            </p>
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        {isEmpty ? (
          <div className="px-4 py-10 text-center text-xs text-[#6E7785]">{emptyMessage}</div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
