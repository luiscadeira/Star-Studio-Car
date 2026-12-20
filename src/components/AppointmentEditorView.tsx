import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type DbApproveOrcamentoResult,
  type DbLookupOptions,
  type DbOrcamentoRow,
  type DbVehicleHistory,
  aprovarOrcamento,
  createOrcamento,
  fetchLookups,
  fetchOrcamentos,
  fetchVehicleHistory,
  updateOrcamento,
  updateOrcamentoStatus,
} from '../utils/starModulesApi';
import { fetchDbOsDetail } from '../utils/starDbApi';
import {
  ActiveView,
  Appointment,
  AppointmentStatus,
  DamageType,
  DbOsDetail,
  MessageTemplateType,
  PaymentMethod,
  PaymentStatus,
  PixPricingMode,
  RecordType,
  ServiceCategory,
  StudioService,
  StudioSettings,
  VehicleZoneId,
} from '../types';
import { INSPECTION_PRESETS, PAYMENT_METHOD_LABELS } from '../data/defaults';
import {
  buildPublicQuoteLink,
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  calculateTotals,
  composeInspectionSentence,
  formatBRL,
  formatDateBR,
  formatDuration,
  formatPhoneBR,
  formatPlate,
  formatTimeBR,
} from '../utils/whatsapp';
import { buildPixCopyPastePayload } from '../utils/pix';
import { exportVoucherAsPng } from '../utils/voucherImage';
import { exportAppointmentPdf } from '../utils/pdfExport';
import { VehicleInspectionDiagram } from './VehicleInspectionDiagram';
import { VehicleChecklistSection } from './VehicleChecklistSection';
import { InspectionPhotosSection } from './InspectionPhotosSection';
import { SignaturePad } from './SignaturePad';
import { WhatsAppPreview } from './WhatsAppPreview';
import { ServiceOrderVoucher } from './ServiceOrderVoucher';
import { OrcamentosListTab } from './OrcamentosListTab';
import { OsDetailModal } from './OsDetailModal';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CalendarClock,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Copy,
  FileDown,
  FileText,
  History,
  ImageDown,
  Link2,
  ListChecks,
  Lock,
  MessageSquare,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';

interface AppointmentEditorViewProps {
  draft: Appointment;
  appointments: Appointment[];
  catalog: StudioService[];
  settings: StudioSettings;
  hasUnsavedChanges: boolean;
  isExistingInAgenda: boolean;
  canCreateEdit?: boolean;
  canDelete?: boolean;
  canViewFinance?: boolean;
  canViewOs?: boolean;
  onChange: (patch: Partial<Appointment>) => void;
  onRecordTypeChange: (nextType: RecordType) => void;
  onConvertQuote: () => void;
  onSave: () => void;
  onNewQuote?: () => void;
  onSelectAppointment: (apt: Appointment) => void;
  onOpenDbOsInEditor?: (os: DbOsDetail) => void;
  onNavigateToView?: (view: ActiveView) => void;
  onDataChanged?: () => void;
  onOpenImportModal: () => void;
  onCopyText: (text: string, label: string) => void;
  onNotify: (message: string, isError?: boolean) => void;
}

type CategoryFilter = 'Todos' | Exclude<ServiceCategory, 'Avulso'>;
const CATEGORY_TABS: CategoryFilter[] = [
  'Todos',
  'Lavagem',
  'Higienização',
  'Polimento',
  'Combo',
];

function normalizeServiceCategory(raw?: string): ServiceCategory {
  const val = (raw || '').trim().toLowerCase();
  if (val.includes('higien')) return 'Higienização';
  if (val.includes('polim') || val.includes('vitrif') || val.includes('encer')) return 'Polimento';
  if (val.includes('combo') || val.includes('pacote')) return 'Combo';
  if (val.includes('avulso')) return 'Avulso';
  return 'Lavagem';
}

type EditorSectionKey = 'cliente' | 'servicos' | 'pagamento' | 'vistoria' | 'anotacoes';

const ALL_SECTIONS: EditorSectionKey[] = [
  'cliente',
  'servicos',
  'pagamento',
  'vistoria',
  'anotacoes',
];

function SectionAccordionHeader({
  number,
  title,
  summary,
  summaryTone = 'muted',
  icon,
  isOpen,
  onToggle,
}: {
  number: string;
  title: string;
  summary: string;
  summaryTone?: 'muted' | 'filled' | 'warning' | 'success';
  icon?: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const toneClass =
    summaryTone === 'warning'
      ? 'font-medium text-[#9A5B13]'
      : summaryTone === 'success'
        ? 'font-medium text-[#0E7A46]'
        : summaryTone === 'filled'
          ? 'text-[#3B424D]'
          : 'text-[#6E7785]';

  return (
    <button
      type="button"
      aria-expanded={isOpen}
      onClick={onToggle}
      className={`flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#FAFBFD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9A5B13]/30 sm:px-6 sm:py-4 ${
        isOpen ? 'border-b border-[#ECEFF3] bg-white' : ''
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden="true"
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-semibold tabular-nums transition-colors ${
            isOpen ? 'bg-[#111418] text-white' : 'bg-[#F0F2F5] text-[#525B67]'
          }`}
        >
          {number}
        </span>
        <div className="min-w-0">
          <h2 className="flex items-center gap-1.5 truncate font-display text-sm font-bold text-[#111418]">
            {icon}
            <span className="truncate">{title}</span>
          </h2>
          {!isOpen && (
            <p className={`mt-0.5 truncate text-xs tabular-nums ${toneClass}`}>{summary}</p>
          )}
        </div>
      </div>
      <ChevronDown
        aria-hidden="true"
        className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
          isOpen ? 'rotate-180 text-[#111418]' : 'text-[#6E7785]'
        }`}
      />
    </button>
  );
}

function timeToMinutes(t: string): number | null {
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}

export function AppointmentEditorView({
  draft,
  appointments,
  catalog,
  settings,
  hasUnsavedChanges,
  isExistingInAgenda,
  canCreateEdit = true,
  canDelete = false,
  canViewFinance = true,
  canViewOs = true,
  onChange,
  onRecordTypeChange,
  onConvertQuote,
  onSave,
  onNewQuote,
  onSelectAppointment,
  onOpenDbOsInEditor,
  onNavigateToView,
  onDataChanged,
  onOpenImportModal,
  onCopyText,
  onNotify,
}: AppointmentEditorViewProps) {
  const isDbOsPreview = draft.id.startsWith('sql-os-preview-');
  const isQuote = !isDbOsPreview && draft.recordType === 'orcamento';

  // Top workspace tabs: Orçamento rápido vs Listagem de orçamentos
  const [workspaceTab, setWorkspaceTab] = useState<'rapido' | 'lista'>('rapido');
  const [listRefreshSignal, setListRefreshSignal] = useState(0);
  const [quoteCounts, setQuoteCounts] = useState<{
    total: number;
    pendentes: number;
    ajustesSolicitados: number;
  }>({
    total: 0,
    pendentes: 0,
    ajustesSolicitados: 0,
  });
  const [pendingAdjustments, setPendingAdjustments] = useState<DbOrcamentoRow[]>([]);

  // SQLite Orçamento state for the active quick quote
  const [activeOrcamento, setActiveOrcamento] = useState<DbOrcamentoRow | null>(null);
  const [selectedClienteId, setSelectedClienteId] = useState<number | null>(null);
  const [selectedClienteNumero, setSelectedClienteNumero] = useState<number | null>(null);
  const [selectedCarroId, setSelectedCarroId] = useState<number | null>(null);
  const [customerDocument, setCustomerDocument] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [vehicleMontadora, setVehicleMontadora] = useState('');
  const [vehicleYear, setVehicleYear] = useState('');
  const [vehicleType, setVehicleType] = useState('Carro');
  const [vehicleBancoCouro, setVehicleBancoCouro] = useState<'Sim' | 'Não'>('Não');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [discountValue, setDiscountValue] = useState(0);
  const [discountType, setDiscountType] = useState<'real' | 'porcento'>('real');

  const [vehicleHistory, setVehicleHistory] = useState<DbVehicleHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [savingDb, setSavingDb] = useState(false);
  const [approvingDb, setApprovingDb] = useState(false);
  const [approvalBanner, setApprovalBanner] = useState<DbApproveOrcamentoResult | null>(null);

  // OS detail modal for inspecting the generated OS right inside Orçamento
  const [osModalId, setOsModalId] = useState<number | null>(null);
  const [osModalDetail, setOsModalDetail] = useState<DbOsDetail | null>(null);
  const [osModalLoading, setOsModalLoading] = useState(false);
  const [osModalError, setOsModalError] = useState('');

  // Service picker mode & search
  const [serviceSourceTab, setServiceSourceTab] = useState<'sql' | 'estudio'>('sql');
  const [serviceSearch, setServiceSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('Todos');

  const [previewTab, setPreviewTab] = useState<'whatsapp' | 'voucher'>('whatsapp');
  const [template, setTemplate] = useState<MessageTemplateType>(() =>
    isDbOsPreview ? 'confirmacao' : 'orcamento'
  );
  const [includeZoneDetails, setIncludeZoneDetails] = useState(false);

  const [activeDamageTool, setActiveDamageTool] = useState<DamageType>('risco');
  const [copiedRecently, setCopiedRecently] = useState(false);
  const [exportingImage, setExportingImage] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCard, setCustomCard] = useState('');
  const [customPix, setCustomPix] = useState('');
  const [customError, setCustomError] = useState('');

  const [lookups, setLookups] = useState<DbLookupOptions | null>(null);
  const [clientSearchOpen, setClientSearchOpen] = useState(false);
  const [clientSearchQuery, setClientSearchQuery] = useState('');

  const [openSections, setOpenSections] = useState<Record<EditorSectionKey, boolean>>({
    cliente: true,
    servicos: true,
    pagamento: true,
    vistoria: false,
    anotacoes: false,
  });

  const skipResetForDraftIdRef = useRef<string | null>(null);

  const refreshLookupsAndCounts = useCallback(() => {
    void fetchLookups().then(setLookups).catch(() => {});
    void fetchOrcamentos({ status: 'todos' })
      .then((res) => {
        setQuoteCounts({
          total: res.metrics.total,
          pendentes: res.metrics.pendentes,
          ajustesSolicitados: res.metrics.ajustesSolicitados ?? 0,
        });
        setPendingAdjustments(
          res.orcamentos.filter((q) => q.status === 'pendente' && Boolean(q.cliente_ajuste_em))
        );
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshLookupsAndCounts();
  }, [refreshLookupsAndCounts, listRefreshSignal]);

  // Keep client adjustment notifications fresh when returning to the tab or every 30s
  useEffect(() => {
    const onFocus = () => refreshLookupsAndCounts();
    window.addEventListener('focus', onFocus);
    const interval = window.setInterval(refreshLookupsAndCounts, 30000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(interval);
    };
  }, [refreshLookupsAndCounts]);

  useEffect(() => {
    if (isDbOsPreview) {
      setWorkspaceTab('rapido');
      setTemplate('confirmacao');
      setPreviewTab('voucher');
    } else if (draft.recordType === 'orcamento') {
      setTemplate('orcamento');
    }
  }, [isDbOsPreview, draft.recordType, draft.id]);

  // Reset SQL quote binding whenever a brand-new draft ID is created externally
  useEffect(() => {
    if (skipResetForDraftIdRef.current === draft.id) {
      return;
    }
    if (!draft.id.startsWith('orc-db-')) {
      setActiveOrcamento(null);
      setApprovalBanner(null);
      setScheduledDate('');
      setScheduledTime('');
      setDiscountValue(0);
      setDiscountType('real');
      setCustomerDocument('');
      setCustomerEmail('');
      setVehicleMontadora('');
      setVehicleYear('');
      setVehicleType('Carro');
      setVehicleBancoCouro('Não');

      // Try matching prefilled customer/plate against SQL lookups (e.g. opened from Veículos/Clientes)
      if (lookups && draft.customerName.trim()) {
        const nameLower = draft.customerName.trim().toLowerCase();
        const cli = lookups.clientes.find((c) => c.nomeCliente.trim().toLowerCase() === nameLower);
        if (cli) {
          setSelectedClienteId(cli.idClientes);
          setSelectedClienteNumero(cli.numero_cadastro);
          setCustomerDocument(cli.documento || '');
          setCustomerEmail(cli.email || '');
          const plateClean = draft.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
          const car = plateClean
            ? lookups.carros.find(
                (v) =>
                  v.idClientes === cli.idClientes &&
                  v.placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === plateClean
              )
            : undefined;
          if (car) {
            setSelectedCarroId(car.idCarros);
            setVehicleMontadora(car.montadora || '');
            setVehicleYear(car.anoModelo || '');
            setVehicleType(car.tipo || 'Carro');
            setVehicleBancoCouro(car.bancoCouro === 'Sim' ? 'Sim' : 'Não');
          } else {
            setSelectedCarroId(null);
          }
        } else {
          setSelectedClienteId(null);
          setSelectedClienteNumero(null);
          setSelectedCarroId(null);
        }
      } else {
        setSelectedClienteId(null);
        setSelectedClienteNumero(null);
        setSelectedCarroId(null);
      }
    }
  }, [draft.id, draft.customerName, draft.vehiclePlate, lookups]);

  // Fetch vehicle history & alerts whenever a SQL car or valid plate is active
  useEffect(() => {
    const cleanPlate = draft.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!selectedCarroId && cleanPlate.length < 7) {
      setVehicleHistory(null);
      setHistoryLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      setHistoryLoading(true);
      void fetchVehicleHistory({
        idCarros: selectedCarroId ?? undefined,
        placa: cleanPlate.length >= 7 ? cleanPlate : undefined,
      })
        .then((hist) => {
          if (active) setVehicleHistory(hist);
        })
        .catch(() => {
          if (active) setVehicleHistory(null);
        })
        .finally(() => {
          if (active) setHistoryLoading(false);
        });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [selectedCarroId, draft.vehiclePlate]);

  const toggleSection = (key: EditorSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const allSectionsOpen = ALL_SECTIONS.every((k) => openSections[k]);
  const handleToggleAllSections = () => {
    const next = !allSectionsOpen;
    setOpenSections({
      cliente: next,
      servicos: next,
      pagamento: next,
      vistoria: next,
      anotacoes: next,
    });
  };

  const activeCatalog = useMemo(() => catalog.filter((s) => s.active), [catalog]);

  const visibleCatalog = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    return activeCatalog.filter((s) => {
      if (categoryFilter !== 'Todos' && s.category !== categoryFilter) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeCatalog, categoryFilter, serviceSearch]);

  const selectedIds = useMemo(
    () => new Set(draft.services.map((s) => s.serviceId)),
    [draft.services]
  );

  const selectedDbServiceIds = useMemo(
    () =>
      new Set(
        draft.services
          .map((s) => s.dbServiceId)
          .filter((id): id is number => typeof id === 'number' && id > 0)
      ),
    [draft.services]
  );

  const visibleSqlServices = useMemo(() => {
    const list = lookups?.servicos ?? [];
    const q = serviceSearch.trim().toLowerCase();
    return list.filter((s) => {
      const isSelected = selectedDbServiceIds.has(s.idServicos);
      if (s.ativo === false && !isSelected) return false;
      const cat = normalizeServiceCategory(s.categoria);
      if (categoryFilter !== 'Todos' && cat !== categoryFilter) return false;
      if (!q) return true;
      return (
        s.nome.toLowerCase().includes(q) ||
        s.descricao.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        String(s.idServicos) === q
      );
    });
  }, [lookups?.servicos, selectedDbServiceIds, categoryFilter, serviceSearch]);

  const selectedClientVehicles = useMemo(() => {
    if (!selectedClienteId || !lookups?.carros) return [];
    return lookups.carros.filter((v) => v.idClientes === selectedClienteId);
  }, [lookups?.carros, selectedClienteId]);

  const hasCatalogPriceDrift = useMemo(() => {
    return draft.services.some((item) => {
      const cat = catalog.find(
        (c) => c.id === item.serviceId || (item.dbServiceId && c.dbServiceId === item.dbServiceId)
      );
      if (cat) {
        return (
          cat.priceCard !== item.priceCard ||
          cat.pricePix !== item.pricePix ||
          cat.name !== item.name
        );
      }
      if (item.dbServiceId) {
        const sqlSrv = lookups?.servicos.find((s) => s.idServicos === item.dbServiceId);
        if (sqlSrv) {
          const sqlPix =
            sqlSrv.preco_pix !== undefined && Number.isFinite(sqlSrv.preco_pix)
              ? Number(sqlSrv.preco_pix)
              : Number((Number(sqlSrv.preco) * 0.9).toFixed(2));
          return (
            Number(sqlSrv.preco) !== item.priceCard ||
            sqlPix !== item.pricePix ||
            sqlSrv.nome !== item.name
          );
        }
      }
      return false;
    });
  }, [draft.services, catalog, lookups?.servicos]);

  const conflictingAppointments = useMemo(() => {
    if (isQuote || !draft.date || !draft.time || draft.status === 'cancelado') return [];
    const draftMin = timeToMinutes(draft.time);
    if (draftMin === null) return [];
    return appointments.filter((apt) => {
      if (apt.id === draft.id || apt.recordType === 'orcamento' || apt.status === 'cancelado') {
        return false;
      }
      if (apt.date !== draft.date) return false;
      const otherMin = timeToMinutes(apt.time);
      if (otherMin === null) return false;
      return Math.abs(otherMin - draftMin) <= 30;
    });
  }, [appointments, draft.date, draft.id, draft.status, draft.time, isQuote]);

  const plateMatch = useMemo(() => {
    const cleanPlate = draft.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (cleanPlate.length < 4 || selectedClienteId) return null;
    const sqlCar = lookups?.carros.find(
      (v) => v.placa.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === cleanPlate
    );
    if (sqlCar) {
      const sqlCli = lookups?.clientes.find((c) => c.idClientes === sqlCar.idClientes);
      if (sqlCli) {
        return {
          kind: 'sql' as const,
          cliente: sqlCli,
          carro: sqlCar,
        };
      }
    }
    const match = appointments.find((apt) => {
      if (apt.id === draft.id) return false;
      const other = apt.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      return other === cleanPlate && apt.customerName.trim().length > 0;
    });
    if (!match) return null;
    const alreadyFilledSame =
      match.customerName.trim().toLowerCase() === draft.customerName.trim().toLowerCase() &&
      match.vehicleModel.trim().toLowerCase() === draft.vehicleModel.trim().toLowerCase();
    return alreadyFilledSame ? null : { kind: 'local' as const, apt: match };
  }, [
    appointments,
    draft.customerName,
    draft.id,
    draft.vehicleModel,
    draft.vehiclePlate,
    lookups,
    selectedClienteId,
  ]);

  const totalDurationMin = useMemo(() => {
    return draft.services.reduce((sum, item) => {
      const found = catalog.find(
        (c) => c.id === item.serviceId || (item.dbServiceId && c.dbServiceId === item.dbServiceId)
      );
      const sqlFound = !found && item.dbServiceId
        ? lookups?.servicos.find((s) => s.idServicos === item.dbServiceId)
        : undefined;
      const qty = Math.max(1, Number(item.quantity) || 1);
      const dur = found?.durationMin ?? sqlFound?.duracao_min ?? 60;
      return sum + dur * qty;
    }, 0);
  }, [draft.services, catalog, lookups?.servicos]);

  const rawTotals = useMemo(() => calculateTotals(draft), [draft]);

  const totals = useMemo(() => {
    const grossCard = rawTotals.totalCard;
    const discAmt =
      discountValue > 0
        ? discountType === 'porcento'
          ? Math.min(grossCard, Number(((grossCard * discountValue) / 100).toFixed(2)))
          : Math.min(grossCard, discountValue)
        : 0;
    const totalCard = Math.max(0, Number((grossCard - discAmt).toFixed(2)));
    let totalPix = Math.max(0, Number((rawTotals.totalPix - discAmt).toFixed(2)));
    if (draft.pixMode === 'percent') {
      const pct = Math.min(90, Math.max(0, Number(draft.pixDiscountPercent) || 0));
      totalPix = Math.max(0, Number((totalCard * (1 - pct / 100)).toFixed(2)));
    } else if (draft.pixMode === 'manual') {
      totalPix = Math.max(0, Number(draft.pixManualValue) || 0);
    }
    const pixSavings = Math.max(0, Number((totalCard - totalPix).toFixed(2)));
    const pixSavingsPercent = totalCard > 0 ? (pixSavings / totalCard) * 100 : 0;
    const installments = rawTotals.installments;
    const installmentValue = totalCard / installments;
    return {
      totalCard,
      totalPix,
      pixSavings,
      pixSavingsPercent,
      installments,
      installmentValue,
      discAmt,
    };
  }, [rawTotals, discountValue, discountType, draft.pixMode, draft.pixDiscountPercent, draft.pixManualValue]);

  const paymentDueTotal =
    draft.paymentMethod === 'pix' ? totals.totalPix : totals.totalCard;
  const paidAmount =
    draft.paymentStatus === 'pago'
      ? paymentDueTotal
      : draft.paymentStatus === 'parcial'
        ? Math.min(paymentDueTotal, Math.max(0, Number(draft.amountPaid) || 0))
        : 0;
  const remainingAmount = Math.max(0, Number((paymentDueTotal - paidAmount).toFixed(2)));

  const pixCopyPaste = useMemo(() => {
    if (!settings.pixKey.trim()) return '';
    const amount =
      draft.paymentStatus === 'parcial' && remainingAmount > 0
        ? remainingAmount
        : totals.totalPix;
    return buildPixCopyPastePayload({
      pixKey: settings.pixKey,
      pixKeyType: settings.pixKeyType,
      merchantName: settings.studioName,
      merchantCity: settings.pixCity || settings.addressCity || 'BRASIL',
      amount: amount > 0 ? amount : undefined,
      txId: draft.orderNumber,
    });
  }, [
    settings.pixKey,
    settings.pixKeyType,
    settings.studioName,
    settings.pixCity,
    settings.addressCity,
    draft.paymentStatus,
    draft.orderNumber,
    remainingAmount,
    totals.totalPix,
  ]);

  const clientSummaryParts: string[] = [];
  if (draft.customerName.trim()) {
    clientSummaryParts.push(
      selectedClienteNumero ? `#${selectedClienteNumero} ${draft.customerName.trim()}` : draft.customerName.trim()
    );
  }
  if (draft.vehicleModel.trim()) {
    clientSummaryParts.push([vehicleMontadora, draft.vehicleModel.trim()].filter(Boolean).join(' '));
  }
  if (draft.vehiclePlate.trim()) clientSummaryParts.push(draft.vehiclePlate.trim());
  const clientHasConflict = !isQuote && conflictingAppointments.length > 0;
  const clientSummary = clientHasConflict
    ? `Conflito de horário · ${clientSummaryParts.join(' · ')}`
    : clientSummaryParts.length > 0
      ? clientSummaryParts.join(' · ')
      : 'Buscar cliente SQL ou digitar novo cliente + veículo';

  const servicesSummary =
    draft.services.length > 0
      ? `${draft.services.length} ${draft.services.length === 1 ? 'serviço' : 'serviços'} · ${formatDuration(totalDurationMin)}`
      : 'Selecione serviços do banco SQL ou avulso';

  const paymentStatusLabel: Record<PaymentStatus, string> = {
    pendente: 'Pendente',
    parcial: 'Parcial',
    pago: 'Pago',
  };
  const paymentSummary = !canViewFinance
    ? 'Valores restritos ao perfil'
    : totals.totalCard > 0
      ? `Cartão ${formatBRL(totals.totalCard)} · Pix ${formatBRL(totals.totalPix)}${!isQuote ? ` · ${paymentStatusLabel[draft.paymentStatus]}` : ''}`
      : 'Defina parcelamento, desconto e Pix';

  const inspectionSummaryParts: string[] = [];
  const damageCount = draft.inspectionMarks.length + draft.inspectionTags.length;
  if (damageCount > 0) {
    inspectionSummaryParts.push(`${damageCount} ${damageCount === 1 ? 'registro' : 'registros'}`);
  } else if (draft.inspectionNotes.trim()) {
    inspectionSummaryParts.push('Texto preenchido');
  }
  const photosCount = (draft.inspectionPhotos ?? []).length;
  if (photosCount > 0) {
    inspectionSummaryParts.push(`${photosCount} ${photosCount === 1 ? 'foto' : 'fotos'}`);
  }
  if (draft.customerSignature) inspectionSummaryParts.push('Assinado');
  const inspectionSummary =
    inspectionSummaryParts.length > 0
      ? inspectionSummaryParts.join(' · ')
      : 'Avarias, checklist e fotos (opcional)';

  const internalNotesSummary = draft.internalNotes?.trim()
    ? draft.internalNotes.trim().split('\n')[0]
    : 'Observações da OS / equipe (opcional)';

  const publicQuoteUrl = useMemo(
    () => buildPublicQuoteLink(activeOrcamento?.public_token),
    [activeOrcamento?.public_token]
  );

  const whatsappMessage = useMemo(
    () =>
      buildWhatsAppMessage(
        scheduledDate
          ? { ...draft, date: scheduledDate, time: scheduledTime || draft.time }
          : draft,
        settings,
        template,
        includeZoneDetails,
        activeOrcamento?.public_token
      ),
    [draft, scheduledDate, scheduledTime, settings, template, includeZoneDetails, activeOrcamento?.public_token]
  );

  const whatsappUrl = useMemo(
    () => buildWhatsAppUrl(draft.customerPhone, whatsappMessage),
    [draft.customerPhone, whatsappMessage]
  );

  const isLockedApproved = activeOrcamento?.status === 'aprovado';

  const toggleSqlService = (srv: DbLookupOptions['servicos'][number]) => {
    if (isLockedApproved) return;
    const exists = selectedDbServiceIds.has(srv.idServicos);
    if (exists) {
      onChange({
        services: draft.services.filter((s) => s.dbServiceId !== srv.idServicos),
      });
      return;
    }
    const basePrice = Math.max(0, Number(srv.preco) || 0);
    const pixPrice =
      srv.preco_pix !== undefined && Number.isFinite(srv.preco_pix)
        ? Math.max(0, Number(srv.preco_pix))
        : Number((basePrice * 0.9).toFixed(2));
    onChange({
      services: [
        ...draft.services,
        {
          serviceId: `db-srv-${srv.idServicos}`,
          dbServiceId: srv.idServicos,
          name: srv.nome,
          category: normalizeServiceCategory(srv.categoria),
          quantity: 1,
          priceCard: basePrice,
          pricePix: pixPrice,
        },
      ],
    });
  };

  const toggleCatalogService = (srv: StudioService) => {
    if (isLockedApproved) return;
    const exists = selectedIds.has(srv.id);
    const matchedSql = srv.dbServiceId
      ? lookups?.servicos.find((s) => s.idServicos === srv.dbServiceId)
      : lookups?.servicos.find(
          (s) => s.nome.trim().toLowerCase() === srv.name.trim().toLowerCase()
        );
    const next = exists
      ? draft.services.filter((s) => s.serviceId !== srv.id)
      : [
          ...draft.services,
          {
            serviceId: srv.id,
            ...(matchedSql ? { dbServiceId: matchedSql.idServicos } : {}),
            name: srv.name,
            category: srv.category,
            quantity: 1,
            priceCard: srv.priceCard,
            pricePix: srv.pricePix,
          },
        ];
    onChange({ services: next });
  };

  const handleUpdateServiceItem = (
    serviceId: string,
    patch: { quantity?: number; priceCard?: number; pricePix?: number }
  ) => {
    if (isLockedApproved) return;
    onChange({
      services: draft.services.map((s) => (s.serviceId === serviceId ? { ...s, ...patch } : s)),
    });
  };

  const handleSyncCatalogPrices = () => {
    const synced = draft.services.map((item) => {
      const cat = catalog.find(
        (c) => c.id === item.serviceId || (item.dbServiceId && c.dbServiceId === item.dbServiceId)
      );
      if (cat) {
        return {
          ...item,
          name: cat.name,
          category: cat.category,
          priceCard: cat.priceCard,
          pricePix: cat.pricePix,
        };
      }
      if (item.dbServiceId) {
        const sqlSrv = lookups?.servicos.find((s) => s.idServicos === item.dbServiceId);
        if (sqlSrv) {
          const basePrice = Math.max(0, Number(sqlSrv.preco) || 0);
          const pixPrice =
            sqlSrv.preco_pix !== undefined && Number.isFinite(sqlSrv.preco_pix)
              ? Math.max(0, Number(sqlSrv.preco_pix))
              : Number((basePrice * 0.9).toFixed(2));
          return {
            ...item,
            name: sqlSrv.nome,
            category: normalizeServiceCategory(sqlSrv.categoria),
            priceCard: basePrice,
            pricePix: pixPrice,
          };
        }
      }
      return item;
    });
    onChange({ services: synced });
    onNotify('Preços atualizados conforme o catálogo unificado');
  };

  const handleClearServices = () => {
    if (isLockedApproved) return;
    onChange({ services: [] });
  };

  const handleAddCustomService = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedApproved) return;
    const card = Number.parseFloat(customCard.replace(',', '.'));
    const pix = customPix.trim()
      ? Number.parseFloat(customPix.replace(',', '.'))
      : Number((card * 0.9).toFixed(2));

    if (!customName.trim()) {
      setCustomError('Informe o nome do serviço avulso.');
      return;
    }
    if (!Number.isFinite(card) || card <= 0) {
      setCustomError('Informe um valor válido.');
      return;
    }

    onChange({
      services: [
        ...draft.services,
        {
          serviceId: `custom-${Date.now()}`,
          name: customName.trim(),
          category: 'Avulso',
          quantity: 1,
          priceCard: card,
          pricePix: Number.isFinite(pix) && pix >= 0 ? pix : card,
          isCustom: true,
        },
      ],
    });
    setCustomName('');
    setCustomCard('');
    setCustomPix('');
    setCustomError('');
    setShowCustomForm(false);
  };

  const handleRemoveService = (serviceId: string) => {
    if (isLockedApproved) return;
    onChange({ services: draft.services.filter((s) => s.serviceId !== serviceId) });
  };

  const handleToggleInspectionTag = (tag: string) => {
    let nextTags: string[];
    if (tag === 'Sem avarias aparentes') {
      nextTags = draft.inspectionTags.includes(tag) ? [] : [tag];
    } else {
      const withoutClean = draft.inspectionTags.filter((t) => t !== 'Sem avarias aparentes');
      nextTags = withoutClean.includes(tag)
        ? withoutClean.filter((t) => t !== tag)
        : [...withoutClean, tag];
    }
    onChange({
      inspectionTags: nextTags,
      inspectionNotes: composeInspectionSentence(nextTags),
    });
  };

  const handleToggleZone = (zone: VehicleZoneId) => {
    const existing = draft.inspectionMarks.find((m) => m.zone === zone);
    if (existing && existing.type === activeDamageTool) {
      onChange({
        inspectionMarks: draft.inspectionMarks.filter((m) => m.zone !== zone),
      });
    } else if (existing) {
      onChange({
        inspectionMarks: draft.inspectionMarks.map((m) =>
          m.zone === zone ? { ...m, type: activeDamageTool } : m
        ),
      });
    } else {
      onChange({
        inspectionMarks: [...draft.inspectionMarks, { zone, type: activeDamageTool }],
      });
    }
  };

  const handleCopyMessage = () => {
    onCopyText(whatsappMessage, 'Mensagem copiada para a área de transferência');
    setCopiedRecently(true);
    window.setTimeout(() => setCopiedRecently(false), 1800);
  };

  const handleDownloadVoucherPng = async () => {
    if (exportingImage) return;
    setExportingImage(true);
    try {
      await exportVoucherAsPng(draft, settings);
      onNotify('Comprovante salvo como imagem PNG');
    } catch {
      onNotify('Não foi possível gerar a imagem do comprovante.', true);
    } finally {
      setExportingImage(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportAppointmentPdf(draft, settings, {
        quoteCode: activeOrcamento
          ? `ORC-${String(activeOrcamento.numero_orcamento).padStart(2, '0')}`
          : undefined,
        validadeIso: activeOrcamento?.data_validade,
        publicLink: publicQuoteUrl || undefined,
      });
      onNotify('PDF profissional gerado com sucesso!');
    } catch {
      onNotify('Não foi possível gerar o PDF.', true);
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePixModeChange = (mode: PixPricingMode) => {
    if (mode === 'manual') {
      onChange({ pixMode: mode, pixManualValue: totals.totalPix });
    } else if (mode === 'percent') {
      onChange({
        pixMode: mode,
        pixDiscountPercent:
          draft.pixDiscountPercent > 0 ? draft.pixDiscountPercent : 10,
      });
    } else {
      onChange({ pixMode: mode });
    }
  };

  const handlePaymentStatusChange = (status: PaymentStatus) => {
    if (status === 'pago') {
      onChange({ paymentStatus: status, amountPaid: paymentDueTotal });
    } else if (status === 'pendente') {
      onChange({ paymentStatus: status, amountPaid: 0 });
    } else {
      onChange({
        paymentStatus: status,
        amountPaid:
          draft.amountPaid > 0 && draft.amountPaid < paymentDueTotal
            ? draft.amountPaid
            : Number((paymentDueTotal * 0.3).toFixed(2)),
      });
    }
  };

  const buildOrcamentoPayload = () => ({
    clientes_id: selectedClienteId,
    cliente_nome: draft.customerName.trim(),
    cliente_telefone: draft.customerPhone.trim(),
    cliente_documento: customerDocument.trim(),
    cliente_email: customerEmail.trim(),
    idCarros: selectedCarroId,
    veiculo_modelo: draft.vehicleModel.trim(),
    veiculo_montadora: vehicleMontadora.trim(),
    veiculo_placa: draft.vehiclePlate.trim().toUpperCase(),
    veiculo_cor: draft.vehicleColor.trim(),
    veiculo_ano: vehicleYear.trim(),
    veiculo_tipo: vehicleType || 'Carro',
    veiculo_banco_couro: vehicleBancoCouro,
    data_emissao: draft.date,
    validade_dias: draft.quoteValidityDays || 7,
    data_prevista: scheduledDate || null,
    hora_prevista: scheduledDate && scheduledTime ? scheduledTime : null,
    servicos: draft.services.map((s) => ({
      ...(s.dbServiceId ? { servicos_id: s.dbServiceId } : {}),
      nome: s.name,
      category: s.category,
      quantidade: Math.max(1, Number(s.quantity) || 1),
      precoCartao: Number(s.priceCard) || 0,
      precoPix: Number(s.pricePix) || 0,
      isCustom: Boolean(s.isCustom) || !s.dbServiceId,
    })),
    forma_pgto_prevista: draft.paymentMethod,
    parcelas: draft.installments,
    pix_modo: draft.pixMode,
    pix_desconto_percent: draft.pixDiscountPercent,
    pix_valor_manual: draft.pixManualValue,
    desconto: discountValue,
    tipo_desconto: discountType,
    vistoria_tags: draft.inspectionTags,
    vistoria_notas: draft.inspectionNotes,
    vistoria_marks: draft.inspectionMarks,
    observacoes: draft.internalNotes,
  });

  const handleSaveOrcamentoToDb = async (): Promise<DbOrcamentoRow | null> => {
    if (!canCreateEdit) {
      onNotify('Seu usuário não tem permissão para criar ou editar orçamentos.', true);
      return null;
    }
    if (draft.customerName.trim().length < 2) {
      onNotify('Informe o nome completo do cliente para salvar o orçamento.', true);
      setOpenSections((s) => ({ ...s, cliente: true }));
      return null;
    }
    setSavingDb(true);
    try {
      const payload = buildOrcamentoPayload();
      let saved: DbOrcamentoRow;
      if (activeOrcamento && activeOrcamento.status !== 'aprovado') {
        const res = await updateOrcamento(activeOrcamento.idOrcamento, payload);
        saved = res.orcamento;
        onNotify(`ORC-${String(saved.numero_orcamento).padStart(2, '0')} atualizado no banco.`);
      } else {
        const res = await createOrcamento(payload);
        saved = res.orcamento;
        onNotify(`Orçamento ORC-${String(saved.numero_orcamento).padStart(2, '0')} salvo!`);
      }
      const nextDraftId = `orc-db-${saved.idOrcamento}`;
      skipResetForDraftIdRef.current = nextDraftId;
      setActiveOrcamento(saved);
      onChange({
        id: nextDraftId,
        recordType: 'orcamento',
        orderNumber: `ORC-${String(saved.numero_orcamento).padStart(2, '0')}`,
      });
      setListRefreshSignal((n) => n + 1);
      onDataChanged?.();
      return saved;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar orçamento.', true);
      return null;
    } finally {
      setSavingDb(false);
    }
  };

  const handleApproveCurrentQuote = async () => {
    if (!canCreateEdit || approvingDb || isLockedApproved) return;
    if (draft.customerName.trim().length < 2) {
      onNotify('Informe o nome do cliente antes de aprovar o orçamento.', true);
      setOpenSections((s) => ({ ...s, cliente: true }));
      return;
    }
    if (draft.services.length === 0) {
      onNotify('Selecione ao menos um serviço antes de aprovar e gerar a OS.', true);
      setOpenSections((s) => ({ ...s, servicos: true }));
      return;
    }

    setApprovingDb(true);
    try {
      const saved = await handleSaveOrcamentoToDb();
      if (!saved) return;

      const res = await aprovarOrcamento(saved.idOrcamento, {
        osStatus: 'Aberto',
        ...(scheduledDate
          ? {
              data_prevista: scheduledDate,
              hora_prevista: scheduledTime || '09:00',
            }
          : {}),
      });
      skipResetForDraftIdRef.current = `orc-db-${res.idOrcamento}`;
      setActiveOrcamento(res.orcamento);
      setSelectedClienteId(res.idClientes);
      setSelectedClienteNumero(res.clienteNumeroCadastro);
      if (res.idCarros) setSelectedCarroId(res.idCarros);
      setApprovalBanner(res);
      setListRefreshSignal((n) => n + 1);
      refreshLookupsAndCounts();
      onDataChanged?.();
      onNotify(
        `Orçamento aprovado! Gerou OS ${String(res.numero_os).padStart(2, '0')}${
          res.agendamento_id ? ` e Agenda #${res.agendamento_id}` : ''
        } para Cliente #${res.clienteNumeroCadastro}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao aprovar orçamento.', true);
    } finally {
      setApprovingDb(false);
    }
  };

  const handleRejectCurrentQuote = async () => {
    if (!activeOrcamento || !canCreateEdit || activeOrcamento.status === 'aprovado') return;
    try {
      const res = await updateOrcamentoStatus(activeOrcamento.idOrcamento, 'recusado', '');
      setActiveOrcamento(res.orcamento);
      setListRefreshSignal((n) => n + 1);
      onDataChanged?.();
      onNotify(
        `ORC-${String(res.orcamento.numero_orcamento).padStart(2, '0')} marcado como não aprovado.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao recusar orçamento.', true);
    }
  };

  const handleResolveAdjustment = async (idOrcamento: number) => {
    if (!canCreateEdit) return;
    try {
      const res = await updateOrcamentoStatus(idOrcamento, 'resolver_ajuste');
      if (activeOrcamento?.idOrcamento === idOrcamento) {
        setActiveOrcamento(res.orcamento);
      }
      setListRefreshSignal((n) => n + 1);
      onDataChanged?.();
      onNotify(
        `Alteração solicitada em ORC-${String(res.orcamento.numero_orcamento).padStart(2, '0')} marcada como atendida.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao marcar ajuste como atendido.', true);
    }
  };

  const handleLoadOrcamentoIntoEditor = (orc: DbOrcamentoRow) => {
    const targetDraftId = `orc-db-${orc.idOrcamento}`;
    skipResetForDraftIdRef.current = targetDraftId;
    setActiveOrcamento(orc);
    setApprovalBanner(null);
    setSelectedClienteId(orc.clientes_id);
    setSelectedClienteNumero(orc.clienteNumeroCadastro);
    setSelectedCarroId(orc.idCarros);
    setCustomerDocument(orc.cliente_documento || '');
    setCustomerEmail(orc.cliente_email || '');
    setVehicleMontadora(orc.veiculo_montadora || '');
    setVehicleYear(orc.veiculo_ano || '');
    setVehicleType(orc.veiculo_tipo || 'Carro');
    setVehicleBancoCouro(orc.veiculo_banco_couro === 'Sim' ? 'Sim' : 'Não');
    setScheduledDate(orc.data_prevista || '');
    setScheduledTime(orc.hora_prevista || '');
    setDiscountValue(orc.desconto || 0);
    setDiscountType(orc.tipo_desconto === 'porcento' ? 'porcento' : 'real');

    onChange({
      id: targetDraftId,
      recordType: 'orcamento',
      orderNumber: `ORC-${String(orc.numero_orcamento).padStart(2, '0')}`,
      quoteValidityDays: orc.validade_dias || 7,
      customerName: orc.cliente_nome,
      customerPhone: orc.cliente_telefone,
      vehicleModel: orc.veiculo_modelo,
      vehicleColor: orc.veiculo_cor,
      vehiclePlate: orc.veiculo_placa,
      date: orc.data_emissao || new Date().toISOString().slice(0, 10),
      services: orc.servicos.map((s, idx) => ({
        serviceId: s.servicos_id ? `db-srv-${s.servicos_id}` : `orc-srv-${idx}-${Date.now()}`,
        ...(s.servicos_id ? { dbServiceId: s.servicos_id } : {}),
        name: s.nome,
        category: (s.category as ServiceCategory) || 'Avulso',
        quantity: s.quantidade || 1,
        priceCard: s.precoCartao,
        pricePix: s.precoPix,
        isCustom: s.isCustom || !s.servicos_id,
      })),
      paymentMethod: (['pix', 'credito', 'debito', 'dinheiro'].includes(orc.forma_pgto_prevista)
        ? orc.forma_pgto_prevista
        : 'pix') as PaymentMethod,
      installments: orc.parcelas || 5,
      pixMode: (['catalog', 'percent', 'manual'].includes(orc.pix_modo)
        ? orc.pix_modo
        : 'catalog') as PixPricingMode,
      pixDiscountPercent: orc.pix_desconto_percent ?? 10,
      pixManualValue: orc.pix_valor_manual ?? 0,
      discount: orc.desconto || 0,
      discountType: orc.tipo_desconto === 'porcento' ? 'porcento' : 'real',
      inspectionTags: orc.vistoria_tags ?? [],
      inspectionNotes: orc.vistoria_notas ?? '',
      inspectionMarks: (orc.vistoria_marks ?? []) as Appointment['inspectionMarks'],
      internalNotes: orc.observacoes ?? '',
    });

    setTemplate('orcamento');
    setWorkspaceTab('rapido');
    setOpenSections({
      cliente: true,
      servicos: true,
      pagamento: true,
      vistoria: Boolean(orc.vistoria_notas || orc.vistoria_tags.length || orc.vistoria_marks.length),
      anotacoes: Boolean(orc.observacoes),
    });
    onNotify(`ORC-${String(orc.numero_orcamento).padStart(2, '0')} carregado.`);
  };

  const handleOpenOsModal = async (idOs: number) => {
    setOsModalId(idOs);
    setOsModalDetail(null);
    setOsModalError('');
    setOsModalLoading(true);
    try {
      const detail = await fetchDbOsDetail(idOs);
      setOsModalDetail(detail);
    } catch (err) {
      setOsModalError(err instanceof Error ? err.message : 'Não foi possível carregar a OS.');
    } finally {
      setOsModalLoading(false);
    }
  };

  const handleStartFreshQuote = () => {
    skipResetForDraftIdRef.current = null;
    setActiveOrcamento(null);
    setApprovalBanner(null);
    setSelectedClienteId(null);
    setSelectedClienteNumero(null);
    setSelectedCarroId(null);
    setCustomerDocument('');
    setCustomerEmail('');
    setVehicleMontadora('');
    setVehicleYear('');
    setVehicleType('Carro');
    setVehicleBancoCouro('Não');
    setScheduledDate('');
    setScheduledTime('');
    setDiscountValue(0);
    setDiscountType('real');
    setWorkspaceTab('rapido');
    setTemplate('orcamento');
    setPreviewTab('whatsapp');
    onNewQuote?.();
  };

  return (
    <div className="space-y-5">
      {/* Top Module Switcher & Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E3E6EC] bg-white px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-[#F0F2F5] p-1 text-xs">
            <button
              type="button"
              onClick={() => setWorkspaceTab('rapido')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors ${
                workspaceTab === 'rapido'
                  ? 'bg-white text-[#111418] shadow-xs'
                  : 'text-[#525B67] hover:text-[#111418]'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-[#9A5B13]" />
              <span>Orçamento rápido</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceTab('lista')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors ${
                workspaceTab === 'lista'
                  ? 'bg-white text-[#111418] shadow-xs'
                  : 'text-[#525B67] hover:text-[#111418]'
              }`}
            >
              <ListChecks className="h-3.5 w-3.5 text-[#9A5B13]" />
              <span>Listagem de orçamentos</span>
              <span className="rounded bg-[#E3E6EC] px-1.5 py-0.2 font-mono text-[10.5px] text-[#111418] tabular-nums">
                {quoteCounts.pendentes > 0 ? `${quoteCounts.pendentes}/${quoteCounts.total}` : quoteCounts.total}
              </span>
              {quoteCounts.ajustesSolicitados > 0 && (
                <span className="inline-flex items-center gap-1 rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-bold text-[#92400E] tabular-nums">
                  {quoteCounts.ajustesSolicitados}{' '}
                  {quoteCounts.ajustesSolicitados === 1 ? 'ajuste' : 'ajustes'}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isDbOsPreview && workspaceTab === 'rapido' && (
            <button
              type="button"
              onClick={onOpenImportModal}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8]"
            >
              <FileText className="h-3.5 w-3.5 text-[#9A5B13]" />
              <span>Importar mensagem</span>
            </button>
          )}
          {canCreateEdit && (
            <button
              type="button"
              onClick={handleStartFreshQuote}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Novo orçamento</span>
            </button>
          )}
        </div>
      </div>

      {/* Persistent Client Adjustment Requests Alert Strip on Orçamento Screen */}
      {pendingAdjustments.length > 0 && (
        <div className="rounded-xl border border-[#E6B87A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#7E490D]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 shrink-0 text-[#9A5B13]" />
              <span className="font-bold text-[#92400E]">
                {pendingAdjustments.length}{' '}
                {pendingAdjustments.length === 1
                  ? 'cliente solicitou alteração de orçamento pelo link'
                  : 'clientes solicitaram alteração de orçamento pelo link'}
              </span>
            </div>
            {workspaceTab === 'rapido' && (
              <button
                type="button"
                onClick={() => setWorkspaceTab('lista')}
                className="text-[11px] font-semibold text-[#9A5B13] hover:underline"
              >
                Ver todos na listagem
              </button>
            )}
          </div>

          <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2">
            {pendingAdjustments.map((adj) => {
              const adjCode = `ORC-${String(adj.numero_orcamento).padStart(2, '0')}`;
              const isCurrentlyLoaded = activeOrcamento?.idOrcamento === adj.idOrcamento;
              return (
                <div
                  key={adj.idOrcamento}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-[#EBD2B0] bg-white px-3 py-2.5"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#9A5B13]">
                        {adjCode} · {adj.cliente_nome}
                      </span>
                      {adj.cliente_ajuste_em && (
                        <span className="font-mono text-[10px] text-[#6E7785]">
                          {formatDateBR(adj.cliente_ajuste_em.slice(0, 10))}
                          {adj.cliente_ajuste_em.length >= 16
                            ? ` ${adj.cliente_ajuste_em.slice(11, 16)}`
                            : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#525B67]">
                      {[adj.veiculo_montadora, adj.veiculo_modelo, adj.veiculo_placa]
                        .filter(Boolean)
                        .join(' · ') || 'Veículo não informado'}
                      {adj.data_prevista
                        ? ` · Preferência: ${formatDateBR(adj.data_prevista)}${
                            adj.hora_prevista ? ` às ${formatTimeBR(adj.hora_prevista)}` : ''
                          }`
                        : ''}
                    </p>
                    <p className="rounded bg-[#FFFBEB] px-2 py-1 text-[11.5px] font-medium text-[#111418] whitespace-pre-wrap">
                      “{adj.cliente_comentario || 'Solicitou ajuste sem descrição.'}”
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {canCreateEdit && (
                      <button
                        type="button"
                        onClick={() => void handleResolveAdjustment(adj.idOrcamento)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#EBD2B0] bg-white px-2 py-1 text-[11px] font-medium text-[#7E490D] hover:bg-[#FBF4EB]"
                      >
                        <Check className="h-3 w-3" />
                        <span>Marcar atendido</span>
                      </button>
                    )}
                    {!isCurrentlyLoaded && (
                      <button
                        type="button"
                        onClick={() => handleLoadOrcamentoIntoEditor(adj)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#9A5B13] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#7E490D]"
                      >
                        <span>Abrir e ajustar</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: LISTAGEM DE ORÇAMENTOS */}
      {workspaceTab === 'lista' ? (
        <OrcamentosListTab
          canCreateEdit={canCreateEdit}
          canDelete={canDelete}
          canViewFinance={canViewFinance}
          canViewOs={canViewOs}
          settings={settings}
          refreshSignal={listRefreshSignal}
          onEditQuote={handleLoadOrcamentoIntoEditor}
          onNewQuote={handleStartFreshQuote}
          onApprovedSuccess={() => {
            refreshLookupsAndCounts();
          }}
          onOpenDbOsInEditor={(os) => onOpenDbOsInEditor?.(os)}
          onNavigateToOs={onNavigateToView ? () => onNavigateToView('os') : undefined}
          onDataChanged={onDataChanged}
          onNotify={onNotify}
        />
      ) : (
        <>
          {/* Header summary for active draft / OS preview */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
                  {draft.customerName.trim()
                    ? draft.customerName
                    : isDbOsPreview
                      ? 'Comprovante da OS'
                      : 'Novo orçamento rápido'}
                </h1>
                {activeOrcamento && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                      activeOrcamento.status === 'aprovado'
                        ? 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]'
                        : activeOrcamento.status === 'recusado'
                          ? 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                          : 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]'
                    }`}
                  >
                    {activeOrcamento.status === 'aprovado'
                      ? `Aprovado · OS ${String(activeOrcamento.numero_os ?? activeOrcamento.os_id).padStart(2, '0')}`
                      : activeOrcamento.status === 'recusado'
                        ? 'Recusado'
                        : 'Aguardando aprovação'}
                  </span>
                )}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#525B67] tabular-nums">
                <span className="font-mono font-semibold text-[#111418]">{draft.orderNumber}</span>
                <span aria-hidden="true">·</span>
                <span>{isDbOsPreview ? 'Comprovante OS' : isQuote ? 'Orçamento' : 'Agendamento'}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {draft.services.length}{' '}
                  {draft.services.length === 1 ? 'serviço selecionado' : 'serviços selecionados'}
                </span>
                {draft.services.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Tempo est. {formatDuration(totalDurationMin)}</span>
                  </>
                )}
                {activeOrcamento && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#0E7A46]">Salvo no banco SQL</span>
                  </>
                )}
              </div>
            </div>

            {isDbOsPreview && (
              <button
                type="button"
                onClick={handleStartFreshQuote}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-semibold text-[#111418] hover:bg-[#F3F5F8]"
              >
                Voltar para novo orçamento
              </button>
            )}
          </div>

          {/* Approval Success / Linked OS Banner */}
          {(approvalBanner || (activeOrcamento?.status === 'aprovado' && activeOrcamento.os_id)) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#B7DFC9] bg-[#E7F3EC] px-4 py-3 text-xs text-[#0E7A46]">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {approvalBanner ? (
                  <span>
                    <strong>Orçamento aprovado!</strong> Cliente{' '}
                    <strong className="font-mono">#{approvalBanner.clienteNumeroCadastro}</strong>
                    {approvalBanner.clientCreated ? ' (cadastrado)' : ' (vinculado)'} ·{' '}
                    {approvalBanner.vehicleCreated ? 'Veículo cadastrado · ' : ''}
                    Serviços sincronizados ·{' '}
                    <strong className="font-mono">
                      OS {String(approvalBanner.numero_os).padStart(2, '0')}
                    </strong>
                    {approvalBanner.agendamento_id
                      ? ` · Agendamento #${approvalBanner.agendamento_id} reservado`
                      : ''}
                    !
                  </span>
                ) : (
                  <span>
                    Este orçamento já foi aprovado e gerou a{' '}
                    <strong className="font-mono">
                      OS {String(activeOrcamento?.numero_os ?? activeOrcamento?.os_id).padStart(2, '0')}
                    </strong>
                    {activeOrcamento?.agendamento_id
                      ? ` e o Agendamento #${activeOrcamento.agendamento_id}`
                      : ''}{' '}
                    (somente leitura para preservar integridade com a OS).
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canViewOs && (approvalBanner?.idOs || activeOrcamento?.os_id) && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleOpenOsModal((approvalBanner?.idOs ?? activeOrcamento?.os_id)!)
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0E7A46] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B6338]"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    Ver OS{' '}
                    {String(
                      approvalBanner?.numero_os ?? activeOrcamento?.numero_os ?? activeOrcamento?.os_id
                    ).padStart(2, '0')}
                  </button>
                )}
                {onNavigateToView && canViewOs && (
                  <button
                    type="button"
                    onClick={() => onNavigateToView('os')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0E7A46]/30 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0E7A46] hover:bg-[#FAFBFD]"
                  >
                    Ir para OS
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Client Online Feedback Banner */}
          {(activeOrcamento?.cliente_comentario ||
            activeOrcamento?.cliente_aprovou_em ||
            activeOrcamento?.cliente_ajuste_em) && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${
                activeOrcamento.cliente_ajuste_em && activeOrcamento.status === 'pendente'
                  ? 'border-[#E6B87A] bg-[#FEF3C7] text-[#92400E]'
                  : 'border-[#EBD2B0] bg-[#FBF4EB] text-[#7E490D]'
              }`}
            >
              <div className="flex items-start gap-2">
                <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" />
                <div>
                  <span className="font-bold">
                    {activeOrcamento.cliente_ajuste_em && activeOrcamento.status === 'pendente'
                      ? `Alteração solicitada pelo cliente via link (${formatDateBR(
                          activeOrcamento.cliente_ajuste_em.slice(0, 10)
                        )}${
                          activeOrcamento.cliente_ajuste_em.length >= 16
                            ? ` às ${activeOrcamento.cliente_ajuste_em.slice(11, 16)}`
                            : ''
                        })`
                      : `Retorno do cliente pelo link público${
                          activeOrcamento.cliente_aprovou_em
                            ? ` (${formatDateBR(activeOrcamento.cliente_aprovou_em.slice(0, 10))})`
                            : ''
                        }`}
                    :
                  </span>{' '}
                  <span className="font-medium text-[#111418]">
                    {activeOrcamento.cliente_comentario || 'Aprovado diretamente pelo cliente.'}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeOrcamento.data_prevista && (
                  <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#111418]">
                    Preferência: {formatDateBR(activeOrcamento.data_prevista)}
                    {activeOrcamento.hora_prevista
                      ? ` às ${formatTimeBR(activeOrcamento.hora_prevista)}`
                      : ''}
                  </span>
                )}
                {activeOrcamento.cliente_ajuste_em &&
                  activeOrcamento.status === 'pendente' &&
                  canCreateEdit && (
                    <button
                      type="button"
                      onClick={() => void handleResolveAdjustment(activeOrcamento.idOrcamento)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#9A5B13]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#9A5B13] hover:bg-[#FAFBFD]"
                    >
                      <Check className="h-3 w-3" />
                      Marcar atendido
                    </button>
                  )}
              </div>
            </div>
          )}

          {/* Main 2-column split */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_430px]">
            {/* Left column: Form builder */}
            <div className="min-w-0 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#6E7785]">
                  {isLockedApproved
                    ? 'Orçamento aprovado vinculado à OS'
                    : 'Preencha cliente, veículo e serviços · Ao aprovar, tudo vira OS automaticamente'}
                </span>
                <button
                  type="button"
                  onClick={handleToggleAllSections}
                  className="cursor-pointer text-xs font-medium text-[#525B67] transition-colors hover:text-[#111418] hover:underline"
                >
                  {allSectionsOpen ? 'Recolher todos' : 'Abrir todos'}
                </button>
              </div>

              {/* 01. Cliente e veículo */}
              <section className="overflow-visible rounded-xl border border-[#E3E6EC] bg-white">
                <SectionAccordionHeader
                  number="01"
                  title="Cliente e veículo"
                  summary={clientSummary}
                  summaryTone={
                    clientHasConflict
                      ? 'warning'
                      : draft.customerName.trim() || draft.vehicleModel.trim()
                        ? 'filled'
                        : 'muted'
                  }
                  isOpen={openSections.cliente}
                  onToggle={() => toggleSection('cliente')}
                />

                {openSections.cliente && (
                  <div className="space-y-4 p-4 sm:p-6">
                    {/* Linkage status pills */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {selectedClienteId ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-[#B7DFC9] bg-[#E7F3EC] px-2.5 py-1 font-semibold text-[#0E7A46]">
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>
                              Cliente SQL #{selectedClienteNumero} vinculado
                            </span>
                            {!isLockedApproved && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedClienteId(null);
                                  setSelectedClienteNumero(null);
                                  setSelectedCarroId(null);
                                }}
                                title="Desvincular para digitar um novo cliente"
                                className="ml-1 rounded px-1 hover:bg-[#0E7A46]/15"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#EBD2B0] bg-[#FBF4EB] px-2.5 py-1 font-medium text-[#9A5B13]">
                            <UserPlus className="h-3.5 w-3.5" />
                            <span>Novo cliente (será cadastrado automaticamente se aprovar)</span>
                          </span>
                        )}

                        {selectedCarroId ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-[#B7DFC9] bg-[#E7F3EC] px-2.5 py-1 font-semibold text-[#0E7A46]">
                            <Car className="h-3.5 w-3.5" />
                            <span>Veículo SQL vinculado</span>
                            {!isLockedApproved && (
                              <button
                                type="button"
                                onClick={() => setSelectedCarroId(null)}
                                title="Desvincular para informar outro veículo"
                                className="ml-1 rounded px-1 hover:bg-[#0E7A46]/15"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        ) : (
                          (draft.vehicleModel.trim() || draft.vehiclePlate.trim()) && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E6] bg-[#FAFBFD] px-2 py-1 text-[#525B67]">
                              <Car className="h-3 w-3 text-[#9A5B13]" />
                              <span>Novo veículo (cadastra ao aprovar)</span>
                            </span>
                          )
                        )}
                      </div>

                      {isDbOsPreview && (
                        <div className="inline-flex items-center gap-2">
                          <select
                            value={draft.status}
                            aria-label="Status do agendamento"
                            onChange={(e) => onChange({ status: e.target.value as AppointmentStatus })}
                            className="rounded-md border border-[#D4D9E2] bg-[#FAFBFD] px-2.5 py-1 text-xs font-medium text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                          >
                            <option value="confirmado">Confirmado</option>
                            <option value="em_andamento">Em andamento</option>
                            <option value="concluido">Concluído</option>
                            <option value="cancelado">Cancelado</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => onRecordTypeChange('orcamento')}
                            className="text-xs font-medium text-[#9A5B13] hover:underline"
                          >
                            Modo Orçamento
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Registered Client's Vehicles quick chips */}
                    {selectedClienteId && selectedClientVehicles.length > 0 && !isLockedApproved && (
                      <div className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-2.5">
                        <p className="mb-1.5 text-[11px] font-medium text-[#525B67]">
                          Veículos cadastrados deste cliente (clique para selecionar):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedClientVehicles.map((v) => {
                            const active = selectedCarroId === v.idCarros;
                            return (
                              <button
                                key={v.idCarros}
                                type="button"
                                onClick={() => {
                                  setSelectedCarroId(v.idCarros);
                                  setVehicleMontadora(v.montadora || '');
                                  setVehicleYear(v.anoModelo || '');
                                  setVehicleType(v.tipo || 'Carro');
                                  setVehicleBancoCouro(v.bancoCouro === 'Sim' ? 'Sim' : 'Não');
                                  onChange({
                                    vehicleModel: v.carro || '',
                                    vehiclePlate: v.placa || '',
                                    vehicleColor: v.cor || '',
                                  });
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                  active
                                    ? 'border-[#9A5B13] bg-[#FBF4EB] text-[#7E490D]'
                                    : 'border-[#DCE0E6] bg-white text-[#111418] hover:border-[#9A5B13]'
                                }`}
                              >
                                <Car className="h-3 w-3" />
                                <span className="font-mono font-semibold">{v.placa || 'S/Placa'}</span>
                                <span>
                                  · {[v.montadora, v.carro, v.cor].filter(Boolean).join(' ')}
                                </span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCarroId(null);
                              setVehicleMontadora('');
                              setVehicleYear('');
                              onChange({ vehicleModel: '', vehiclePlate: '', vehicleColor: '' });
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-dashed border-[#D4D9E2] bg-white px-2.5 py-1 text-[11px] font-medium text-[#525B67] hover:border-[#9A5B13] hover:text-[#111418]"
                          >
                            <Plus className="h-3 w-3" />
                            Outro veículo (novo)
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
                      {/* Client Name + Autocomplete */}
                      <div className="relative sm:col-span-4">
                        <label
                          htmlFor="customer-name"
                          className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#525B67]"
                        >
                          <span>Nome do cliente * (auto-complete SQL)</span>
                          {!isLockedApproved && (
                            <button
                              type="button"
                              onClick={() => {
                                setClientSearchQuery(draft.customerName);
                                setClientSearchOpen((v) => !v);
                              }}
                              className="text-[11px] font-semibold text-[#9A5B13] hover:underline"
                            >
                              {clientSearchOpen ? 'Fechar busca' : 'Buscar cadastrados'}
                            </button>
                          )}
                        </label>
                        <input
                          id="customer-name"
                          type="text"
                          disabled={isLockedApproved}
                          value={draft.customerName}
                          onChange={(e) => {
                            onChange({ customerName: e.target.value });
                            setClientSearchQuery(e.target.value);
                            if (selectedClienteId) {
                              setSelectedClienteId(null);
                              setSelectedClienteNumero(null);
                              setSelectedCarroId(null);
                            }
                            if (!clientSearchOpen) setClientSearchOpen(true);
                          }}
                          onFocus={() => {
                            if (!isLockedApproved) {
                              setClientSearchQuery(draft.customerName);
                              setClientSearchOpen(true);
                            }
                          }}
                          placeholder="Digite para buscar cliente SQL ou cadastrar um novo..."
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />

                        {clientSearchOpen && !isLockedApproved && (
                          <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-[#D4D9E2] bg-white shadow-xl">
                            <div className="sticky top-0 flex items-center justify-between border-b border-[#ECEFF3] bg-[#FAFBFD] px-3 py-2 text-[11px] text-[#6E7785]">
                              <span>Clientes cadastrados ({lookups?.clientes?.length ?? 0})</span>
                              <button
                                type="button"
                                onClick={() => setClientSearchOpen(false)}
                                className="font-medium text-[#111418] hover:underline"
                              >
                                Fechar
                              </button>
                            </div>
                            {(() => {
                              const list = lookups?.clientes ?? [];
                              const q = clientSearchQuery.toLowerCase().trim();
                              const filtered = q
                                ? list.filter(
                                    (c) =>
                                      c.nomeCliente.toLowerCase().includes(q) ||
                                      String(c.numero_cadastro) === q.replace(/^#/, '') ||
                                      (c.documento && c.documento.toLowerCase().includes(q)) ||
                                      (c.telefone && c.telefone.toLowerCase().includes(q))
                                  )
                                : list.slice(0, 30);

                              if (filtered.length === 0) {
                                return (
                                  <div className="px-3 py-4 text-center text-xs text-[#6E7785]">
                                    Nenhum cliente encontrado. Continue digitando: será cadastrado ao aprovar!
                                  </div>
                                );
                              }

                              return filtered.slice(0, 40).map((c) => {
                                const clientVehicles = (lookups?.carros ?? []).filter(
                                  (v) => v.idClientes === c.idClientes
                                );
                                return (
                                  <div
                                    key={c.idClientes}
                                    className="border-b border-[#ECEFF3] p-2.5 text-xs transition-colors hover:bg-[#FAFBFD] last:border-b-0"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const firstCar = clientVehicles[0];
                                        setSelectedClienteId(c.idClientes);
                                        setSelectedClienteNumero(c.numero_cadastro);
                                        setCustomerDocument(c.documento || '');
                                        setCustomerEmail(c.email || '');
                                        setSelectedCarroId(firstCar ? firstCar.idCarros : null);
                                        setVehicleMontadora(firstCar?.montadora || '');
                                        setVehicleYear(firstCar?.anoModelo || '');
                                        setVehicleType(firstCar?.tipo || 'Carro');
                                        setVehicleBancoCouro(
                                          firstCar?.bancoCouro === 'Sim' ? 'Sim' : 'Não'
                                        );
                                        onChange({
                                          customerName: c.nomeCliente,
                                          customerPhone: c.telefone || draft.customerPhone,
                                          vehicleModel: firstCar ? firstCar.carro : draft.vehicleModel,
                                          vehiclePlate: firstCar ? firstCar.placa : draft.vehiclePlate,
                                          vehicleColor: firstCar ? firstCar.cor : draft.vehicleColor,
                                        });
                                        setClientSearchOpen(false);
                                        onNotify(`Cliente #${c.numero_cadastro} (${c.nomeCliente}) selecionado`);
                                      }}
                                      className="flex w-full items-center justify-between font-semibold text-[#111418] hover:text-[#9A5B13]"
                                    >
                                      <span>
                                        <span className="mr-1.5 font-mono text-[#9A5B13]">
                                          #{c.numero_cadastro}
                                        </span>
                                        {c.nomeCliente}
                                      </span>
                                      {c.telefone && (
                                        <span className="font-mono text-[11px] text-[#525B67]">
                                          {c.telefone}
                                        </span>
                                      )}
                                    </button>
                                    {clientVehicles.length > 0 && (
                                      <div className="mt-1.5 flex flex-wrap gap-1">
                                        {clientVehicles.map((v) => (
                                          <button
                                            key={v.idCarros}
                                            type="button"
                                            onClick={() => {
                                              setSelectedClienteId(c.idClientes);
                                              setSelectedClienteNumero(c.numero_cadastro);
                                              setCustomerDocument(c.documento || '');
                                              setCustomerEmail(c.email || '');
                                              setSelectedCarroId(v.idCarros);
                                              setVehicleMontadora(v.montadora || '');
                                              setVehicleYear(v.anoModelo || '');
                                              setVehicleType(v.tipo || 'Carro');
                                              setVehicleBancoCouro(
                                                v.bancoCouro === 'Sim' ? 'Sim' : 'Não'
                                              );
                                              onChange({
                                                customerName: c.nomeCliente,
                                                customerPhone: c.telefone || draft.customerPhone,
                                                vehicleModel: v.carro,
                                                vehiclePlate: v.placa,
                                                vehicleColor: v.cor,
                                              });
                                              setClientSearchOpen(false);
                                              onNotify(`Cliente e veículo ${v.placa} selecionados`);
                                            }}
                                            className="rounded border border-[#DCE0E6] bg-[#F7F8FA] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#111418] hover:border-[#9A5B13] hover:bg-[#FBF4EB] hover:text-[#9A5B13]"
                                          >
                                            {v.placa || 'S/Placa'} · {[v.montadora, v.carro].filter(Boolean).join(' ')}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              });
                            })()}
                          </div>
                        )}
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="customer-phone"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          WhatsApp / Celular
                        </label>
                        <input
                          id="customer-phone"
                          type="tel"
                          disabled={isLockedApproved}
                          value={draft.customerPhone}
                          onChange={(e) => onChange({ customerPhone: formatPhoneBR(e.target.value) })}
                          placeholder="(00) 90000-0000"
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor="customer-doc"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          CPF / CNPJ (opcional)
                        </label>
                        <input
                          id="customer-doc"
                          type="text"
                          disabled={isLockedApproved}
                          value={customerDocument}
                          onChange={(e) => setCustomerDocument(e.target.value)}
                          placeholder="Para cadastro na aprovação"
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor="customer-email"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          E-mail do cliente (opcional)
                        </label>
                        <input
                          id="customer-email"
                          type="email"
                          disabled={isLockedApproved}
                          value={customerEmail}
                          onChange={(e) => setCustomerEmail(e.target.value)}
                          placeholder="cliente@email.com"
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="vehicle-montadora"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          Montadora
                        </label>
                        <input
                          id="vehicle-montadora"
                          type="text"
                          disabled={isLockedApproved}
                          value={vehicleMontadora}
                          onChange={(e) => setVehicleMontadora(e.target.value)}
                          placeholder="Ex.: Honda, VW, Toyota"
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="vehicle-model"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          Modelo do veículo
                        </label>
                        <input
                          id="vehicle-model"
                          type="text"
                          disabled={isLockedApproved}
                          value={draft.vehicleModel}
                          onChange={(e) => onChange({ vehicleModel: e.target.value })}
                          placeholder="Ex.: Civic, Fox, Corolla"
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="vehicle-plate"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          Placa
                        </label>
                        <input
                          id="vehicle-plate"
                          type="text"
                          disabled={isLockedApproved}
                          value={draft.vehiclePlate}
                          onChange={(e) => onChange({ vehiclePlate: formatPlate(e.target.value) })}
                          placeholder="ABC-1234"
                          maxLength={8}
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm font-semibold tracking-wider text-[#111418] uppercase tabular-nums placeholder:font-normal placeholder:tracking-normal placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="vehicle-color"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          Cor
                        </label>
                        <input
                          id="vehicle-color"
                          type="text"
                          disabled={isLockedApproved}
                          value={draft.vehicleColor}
                          onChange={(e) => onChange({ vehicleColor: e.target.value })}
                          placeholder="Preto, Prata..."
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      <div className="sm:col-span-1">
                        <label
                          htmlFor="vehicle-year"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          Ano
                        </label>
                        <input
                          id="vehicle-year"
                          type="text"
                          maxLength={4}
                          disabled={isLockedApproved}
                          value={vehicleYear}
                          onChange={(e) => setVehicleYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          placeholder="2024"
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      <div className="sm:col-span-1">
                        <label
                          htmlFor="vehicle-type"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          Tipo
                        </label>
                        <select
                          id="vehicle-type"
                          disabled={isLockedApproved}
                          value={vehicleType}
                          onChange={(e) => setVehicleType(e.target.value)}
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        >
                          <option value="Carro">Carro</option>
                          <option value="SUV">SUV</option>
                          <option value="Pickup">Pickup</option>
                          <option value="Moto">Moto</option>
                          <option value="Outro">Outro</option>
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="vehicle-couro"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          Banco de couro
                        </label>
                        <select
                          id="vehicle-couro"
                          disabled={isLockedApproved}
                          value={vehicleBancoCouro}
                          onChange={(e) =>
                            setVehicleBancoCouro(e.target.value === 'Sim' ? 'Sim' : 'Não')
                          }
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        >
                          <option value="Não">Não</option>
                          <option value="Sim">Sim</option>
                        </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label
                          htmlFor="apt-date"
                          className="mb-1.5 block text-xs font-medium text-[#525B67]"
                        >
                          {isQuote ? 'Data de emissão' : 'Data do agendamento'}
                        </label>
                        <input
                          id="apt-date"
                          type="date"
                          disabled={isLockedApproved}
                          value={draft.date}
                          onChange={(e) => onChange({ date: e.target.value })}
                          className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                        />
                      </div>

                      {isQuote ? (
                        <>
                          <div className="sm:col-span-3">
                            <label
                              htmlFor="quote-validity"
                              className="mb-1.5 block text-xs font-medium text-[#525B67]"
                            >
                              Validade do orçamento (dias)
                            </label>
                            <input
                              id="quote-validity"
                              type="number"
                              min="1"
                              max="90"
                              disabled={isLockedApproved}
                              value={draft.quoteValidityDays || 7}
                              onChange={(e) =>
                                onChange({
                                  quoteValidityDays: Math.max(
                                    1,
                                    Math.min(90, Number.parseInt(e.target.value, 10) || 7)
                                  ),
                                })
                              }
                              className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label
                              htmlFor="quote-sched-date"
                              className="mb-1.5 flex items-center gap-1 text-xs font-medium text-[#525B67]"
                            >
                              <CalendarClock className="h-3.5 w-3.5 text-[#9A5B13]" />
                              <span>Data prevista na agenda (reserva ao aprovar)</span>
                            </label>
                            <input
                              id="quote-sched-date"
                              type="date"
                              disabled={isLockedApproved}
                              value={scheduledDate}
                              onChange={(e) => setScheduledDate(e.target.value)}
                              className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label
                              htmlFor="quote-sched-time"
                              className="mb-1.5 block text-xs font-medium text-[#525B67]"
                            >
                              Horário previsto (opcional)
                            </label>
                            <input
                              id="quote-sched-time"
                              type="time"
                              disabled={isLockedApproved || !scheduledDate}
                              value={scheduledTime}
                              onChange={(e) => setScheduledTime(e.target.value)}
                              className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                            />
                          </div>
                        </>
                      ) : (
                        <div className="sm:col-span-3">
                          <label
                            htmlFor="apt-time"
                            className="mb-1.5 block text-xs font-medium text-[#525B67]"
                          >
                            Horário
                          </label>
                          <input
                            id="apt-time"
                            type="time"
                            value={draft.time}
                            onChange={(e) => onChange({ time: e.target.value })}
                            className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                          />
                        </div>
                      )}
                    </div>

                    {/* Plate match banner (SQL or Local) */}
                    {plateMatch && !isLockedApproved && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                        <div className="flex min-w-0 items-center gap-2 text-[#525B67]">
                          <History className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" aria-hidden="true" />
                          <span className="truncate">
                            Placa encontrada no {plateMatch.kind === 'sql' ? 'banco SQL' : 'histórico'}:{' '}
                            <strong className="text-[#111418]">
                              {plateMatch.kind === 'sql'
                                ? `#${plateMatch.cliente.numero_cadastro} ${plateMatch.cliente.nomeCliente}`
                                : plateMatch.apt.customerName}
                            </strong>{' '}
                            ·{' '}
                            {plateMatch.kind === 'sql'
                              ? [plateMatch.carro.montadora, plateMatch.carro.carro].filter(Boolean).join(' ')
                              : plateMatch.apt.vehicleModel}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (plateMatch.kind === 'sql') {
                              setSelectedClienteId(plateMatch.cliente.idClientes);
                              setSelectedClienteNumero(plateMatch.cliente.numero_cadastro);
                              setCustomerDocument(plateMatch.cliente.documento || '');
                              setCustomerEmail(plateMatch.cliente.email || '');
                              setSelectedCarroId(plateMatch.carro.idCarros);
                              setVehicleMontadora(plateMatch.carro.montadora || '');
                              setVehicleYear(plateMatch.carro.anoModelo || '');
                              setVehicleType(plateMatch.carro.tipo || 'Carro');
                              setVehicleBancoCouro(
                                plateMatch.carro.bancoCouro === 'Sim' ? 'Sim' : 'Não'
                              );
                              onChange({
                                customerName: plateMatch.cliente.nomeCliente,
                                customerPhone: plateMatch.cliente.telefone || draft.customerPhone,
                                vehicleModel: plateMatch.carro.carro,
                                vehicleColor: plateMatch.carro.cor,
                              });
                            } else {
                              onChange({
                                customerName: plateMatch.apt.customerName,
                                customerPhone: plateMatch.apt.customerPhone,
                                vehicleModel: plateMatch.apt.vehicleModel,
                                vehicleColor: plateMatch.apt.vehicleColor,
                              });
                            }
                          }}
                          className="whitespace-nowrap shrink-0 font-semibold text-[#9A5B13] hover:underline"
                        >
                          Vincular cadastro
                        </button>
                      </div>
                    )}

                    {/* Quick Vehicle History & Alerts Panel */}
                    {(historyLoading ||
                      (vehicleHistory &&
                        (vehicleHistory.alerts.length > 0 || vehicleHistory.orders.length > 0))) && (
                      <div className="rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#111418]">
                            <History className="h-3.5 w-3.5 text-[#9A5B13]" />
                            <span>
                              Histórico do veículo & Alertas
                              {vehicleHistory ? ` (${vehicleHistory.totalOsCount} OS)` : ''}
                            </span>
                          </span>
                          {historyLoading && (
                            <span className="text-[11px] text-[#6E7785]">Consultando...</span>
                          )}
                        </div>

                        {vehicleHistory && vehicleHistory.alerts.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {vehicleHistory.alerts.map((al, i) => (
                              <span
                                key={`${al.title}-${i}`}
                                title={al.detail}
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                                  al.level === 'danger'
                                    ? 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                                    : al.level === 'warning'
                                      ? 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]'
                                      : 'border-[#DCE0E6] bg-white text-[#525B67]'
                                }`}
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                <span>{al.title}:</span>
                                <span className="font-normal">{al.detail}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        {vehicleHistory && vehicleHistory.orders.length > 0 && (
                          <div className="mt-2.5 space-y-1 border-t border-[#ECEFF3] pt-2">
                            {vehicleHistory.orders.slice(0, 3).map((ord) => (
                              <div
                                key={ord.idOs}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                              >
                                <button
                                  type="button"
                                  onClick={() => canViewOs && void handleOpenOsModal(ord.idOs)}
                                  className="truncate text-left font-medium text-[#111418] hover:text-[#9A5B13] hover:underline"
                                >
                                  <span className="font-mono font-semibold text-[#9A5B13]">
                                    OS {String(ord.numero_os).padStart(2, '0')}
                                  </span>{' '}
                                  · {ord.dataInicial ? formatDateBR(ord.dataInicial) : 'S/data'} ·{' '}
                                  {ord.servicosResumo.slice(0, 2).join(', ') || ord.status}
                                </button>
                                {canViewFinance && ord.valorTotal > 0 && (
                                  <span className="font-mono font-semibold text-[#0E7A46] tabular-nums">
                                    {formatBRL(ord.valorTotal)}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Schedule conflict alert */}
                    {conflictingAppointments.length > 0 && (
                      <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E9C99E] bg-[#FBF4EB] px-3.5 py-2.5 text-xs text-[#7E490D]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <AlertTriangle className="h-4 w-4 shrink-0 text-[#9A5B13]" aria-hidden="true" />
                          <span>
                            <strong>Atenção — choque de horário:</strong> já existe atendimento em{' '}
                            <span className="font-mono tabular-nums">
                              {formatDateBR(conflictingAppointments[0].date)} às{' '}
                              {formatTimeBR(conflictingAppointments[0].time)}
                            </span>{' '}
                            ({conflictingAppointments[0].vehicleModel || 'Veículo'} ·{' '}
                            {conflictingAppointments[0].customerName}).
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectAppointment(conflictingAppointments[0])}
                          className="whitespace-nowrap shrink-0 font-semibold underline hover:text-[#111418]"
                        >
                          Abrir {conflictingAppointments[0].orderNumber}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* 02. Serviços do orçamento (Dinâmico SQL + Estúdio + Avulso) */}
              <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                <SectionAccordionHeader
                  number="02"
                  title="Serviços do orçamento"
                  summary={servicesSummary}
                  summaryTone={draft.services.length > 0 ? 'filled' : 'muted'}
                  isOpen={openSections.servicos}
                  onToggle={() => toggleSection('servicos')}
                />

                {openSections.servicos && (
                  <>
                    {/* Selected services editable summary */}
                    {draft.services.length > 0 && (
                      <div className="space-y-2 border-b border-[#ECEFF3] bg-[#FAFBFD] p-4 sm:px-6">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#111418]">
                            Itens no orçamento ({draft.services.length})
                          </span>
                          {!isLockedApproved && (
                            <button
                              type="button"
                              onClick={handleClearServices}
                              className="text-xs font-medium text-[#B42318] hover:underline"
                            >
                              Limpar itens
                            </button>
                          )}
                        </div>
                        <div className="space-y-2">
                          {draft.services.map((srv) => {
                            const qty = Math.max(1, Number(srv.quantity) || 1);
                            return (
                              <div
                                key={srv.serviceId}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E3E6EC] bg-white px-3 py-2 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-semibold text-[#111418]">{srv.name}</p>
                                  <p className="text-[10.5px] text-[#6E7785]">
                                    {srv.dbServiceId
                                      ? `Catálogo SQL #${srv.dbServiceId}`
                                      : srv.isCustom
                                        ? 'Serviço avulso (cadastra ao aprovar)'
                                        : srv.category}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <div className="inline-flex items-center rounded-md border border-[#DCE0E6] bg-[#FAFBFD]">
                                    <button
                                      type="button"
                                      disabled={isLockedApproved || qty <= 1}
                                      onClick={() =>
                                        handleUpdateServiceItem(srv.serviceId, { quantity: qty - 1 })
                                      }
                                      className="px-2 py-1 font-mono text-xs text-[#525B67] hover:text-[#111418] disabled:opacity-40"
                                    >
                                      -
                                    </button>
                                    <span className="px-1.5 font-mono text-xs font-semibold text-[#111418] tabular-nums">
                                      {qty}x
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isLockedApproved}
                                      onClick={() =>
                                        handleUpdateServiceItem(srv.serviceId, { quantity: qty + 1 })
                                      }
                                      className="px-2 py-1 font-mono text-xs text-[#525B67] hover:text-[#111418] disabled:opacity-40"
                                    >
                                      +
                                    </button>
                                  </div>

                                  {canViewFinance && (
                                    <div className="flex items-center gap-1.5">
                                      <label className="text-[10px] text-[#6E7785]">Cartão</label>
                                      <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        disabled={isLockedApproved}
                                        value={srv.priceCard}
                                        onChange={(e) =>
                                          handleUpdateServiceItem(srv.serviceId, {
                                            priceCard: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                          })
                                        }
                                        className="h-7 w-20 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-2 font-mono text-xs text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                                      />
                                      <label className="text-[10px] text-[#0E7A46]">Pix</label>
                                      <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        disabled={isLockedApproved}
                                        value={srv.pricePix}
                                        onChange={(e) =>
                                          handleUpdateServiceItem(srv.serviceId, {
                                            pricePix: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                          })
                                        }
                                        className="h-7 w-20 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-2 font-mono text-xs font-semibold text-[#0E7A46] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                                      />
                                    </div>
                                  )}

                                  {!isLockedApproved && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveService(srv.serviceId)}
                                      aria-label={`Remover ${srv.name}`}
                                      className="rounded-md p-1 text-[#B42318] hover:bg-[#FEE2E2]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Picker Toolbar: Search + Source Switch (Catálogo SQL / Tabela Estúdio) + Avulso */}
                    <div className="space-y-3 border-b border-[#ECEFF3] p-4 sm:p-6 sm:pb-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="relative flex-1">
                          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7785]" />
                          <input
                            type="search"
                            value={serviceSearch}
                            onChange={(e) => setServiceSearch(e.target.value)}
                            placeholder="Buscar serviço no catálogo SQL ou tabela..."
                            className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-8 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="inline-flex rounded-lg bg-[#F0F2F5] p-0.5 text-xs">
                            <button
                              type="button"
                              onClick={() => setServiceSourceTab('sql')}
                              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                                serviceSourceTab === 'sql'
                                  ? 'bg-white text-[#111418] shadow-xs'
                                  : 'text-[#525B67] hover:text-[#111418]'
                              }`}
                            >
                              Catálogo SQL ({lookups?.servicos.length ?? 0})
                            </button>
                            <button
                              type="button"
                              onClick={() => setServiceSourceTab('estudio')}
                              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                                serviceSourceTab === 'estudio'
                                  ? 'bg-white text-[#111418] shadow-xs'
                                  : 'text-[#525B67] hover:text-[#111418]'
                              }`}
                            >
                              Tabela Rápida ({activeCatalog.length})
                            </button>
                          </div>

                          {!isLockedApproved && (
                            <button
                              type="button"
                              onClick={() => setShowCustomForm((v) => !v)}
                              className="inline-flex h-8 whitespace-nowrap shrink-0 items-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-2.5 text-xs font-medium text-[#111418] hover:border-[#9A5B13] hover:text-[#9A5B13]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Avulso
                            </button>
                          )}
                        </div>
                      </div>

                      {serviceSourceTab === 'estudio' && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#F0F2F5] p-1">
                            {CATEGORY_TABS.map((tab) => (
                              <button
                                key={tab}
                                type="button"
                                onClick={() => setCategoryFilter(tab)}
                                className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                                  categoryFilter === tab
                                    ? 'bg-white text-[#111418] shadow-xs'
                                    : 'text-[#525B67] hover:text-[#111418]'
                                }`}
                              >
                                {tab}
                              </button>
                            ))}
                          </div>
                          {hasCatalogPriceDrift && (
                            <button
                              type="button"
                              onClick={handleSyncCatalogPrices}
                              className="inline-flex whitespace-nowrap items-center gap-1 text-xs font-medium text-[#0E7A46] hover:underline"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Atualizar pela tabela
                            </button>
                          )}
                        </div>
                      )}

                      {showCustomForm && !isLockedApproved && (
                        <form
                          onSubmit={handleAddCustomService}
                          className="space-y-3 border-t border-[#ECEFF3] pt-3"
                        >
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                            <input
                              type="text"
                              value={customName}
                              onChange={(e) => setCustomName(e.target.value)}
                              placeholder="Descrição do serviço avulso"
                              className="h-9 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none sm:col-span-6"
                            />
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={customCard}
                              onChange={(e) => setCustomCard(e.target.value)}
                              placeholder="Cartão (R$)"
                              className="h-9 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2.5 font-mono text-xs text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none sm:col-span-2"
                            />
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={customPix}
                              onChange={(e) => setCustomPix(e.target.value)}
                              placeholder="Pix (opc.)"
                              className="h-9 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2.5 font-mono text-xs text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none sm:col-span-2"
                            />
                            <div className="flex items-center gap-1 sm:col-span-2">
                              <button
                                type="submit"
                                className="flex h-9 flex-1 items-center justify-center rounded-lg bg-[#111418] px-2.5 text-xs font-medium text-white hover:bg-[#232932]"
                              >
                                Incluir
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowCustomForm(false);
                                  setCustomError('');
                                }}
                                aria-label="Cancelar serviço avulso"
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D4D9E2] text-[#525B67] hover:bg-[#F3F5F8]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          {customError && <p className="text-xs text-[#B91C1C]">{customError}</p>}
                        </form>
                      )}
                    </div>

                    {/* Service Cards Grid */}
                    <div className="max-h-[420px] overflow-y-auto p-4 sm:p-6">
                      {serviceSourceTab === 'sql' ? (
                        visibleSqlServices.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-[#D4D9E2] bg-[#FAFBFD] px-4 py-8 text-center text-xs text-[#6E7785]">
                            Nenhum serviço SQL encontrado. Use a busca acima ou adicione um serviço avulso.
                          </div>
                        ) : (
                          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                            {visibleSqlServices.map((srv) => {
                              const checked = selectedDbServiceIds.has(srv.idServicos);
                              const pixValue =
                                srv.preco_pix !== undefined && Number.isFinite(srv.preco_pix)
                                  ? Math.max(0, Number(srv.preco_pix))
                                  : Number(((Number(srv.preco) || 0) * 0.9).toFixed(2));
                              const catLabel = normalizeServiceCategory(srv.categoria);
                              return (
                                <button
                                  key={srv.idServicos}
                                  type="button"
                                  disabled={isLockedApproved}
                                  aria-pressed={checked}
                                  onClick={() => toggleSqlService(srv)}
                                  className={`flex h-full cursor-pointer flex-col rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A5B13]/30 disabled:cursor-default sm:p-3.5 ${
                                    checked
                                      ? 'border-[#9A5B13] bg-[#FBF4EB]'
                                      : 'border-[#E3E6EC] bg-[#FAFBFD] hover:border-[#BFC6D1] hover:bg-white'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <span
                                      className={`text-xs leading-snug sm:text-[13px] ${
                                        checked
                                          ? 'font-semibold text-[#111418]'
                                          : 'font-medium text-[#1F252C]'
                                      }`}
                                    >
                                      {srv.nome}
                                    </span>
                                    <span
                                      aria-hidden="true"
                                      className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                                        checked
                                          ? 'border-[#111418] bg-[#111418] text-white'
                                          : 'border-[#C6CCD5] bg-white'
                                      }`}
                                    >
                                      {checked && <Check className="h-3 w-3 stroke-[2.75]" />}
                                    </span>
                                  </div>

                                  <div className="mt-1 truncate text-[10px] text-[#6E7785] sm:text-[11px]">
                                    {catLabel} · {formatDuration(srv.duracao_min ?? 60)}
                                    {srv.manutencao_obrigatoria && srv.intervalos_meses
                                      ? ` · Retorno ${srv.intervalos_meses}m`
                                      : ''}
                                  </div>

                                  {canViewFinance && (
                                    <div className="mt-auto pt-3">
                                      <div
                                        className={`space-y-1 border-t pt-2.5 ${
                                          checked ? 'border-[#E9D4BA]' : 'border-[#ECEFF3]'
                                        }`}
                                      >
                                        <div className="flex items-baseline justify-between gap-1.5">
                                          <span className="text-[10px] text-[#6E7785] sm:text-[11px]">
                                            Cartão
                                          </span>
                                          <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-[#111418] tabular-nums sm:text-xs">
                                            {formatBRL(srv.preco)}
                                          </span>
                                        </div>
                                        <div className="flex items-baseline justify-between gap-1.5">
                                          <span className="text-[10px] text-[#0E7A46] sm:text-[11px]">
                                            Pix
                                          </span>
                                          <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-[#0E7A46] tabular-nums sm:text-xs">
                                            {formatBRL(pixValue)}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )
                      ) : visibleCatalog.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[#D4D9E2] bg-[#FAFBFD] px-4 py-8 text-center text-xs text-[#6E7785]">
                          Nenhum serviço ativo nesta categoria.
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                          {visibleCatalog.map((srv) => {
                            const checked = selectedIds.has(srv.id);
                            return (
                              <button
                                key={srv.id}
                                type="button"
                                disabled={isLockedApproved}
                                aria-pressed={checked}
                                onClick={() => toggleCatalogService(srv)}
                                className={`flex h-full cursor-pointer flex-col rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A5B13]/30 disabled:cursor-default sm:p-3.5 ${
                                  checked
                                    ? 'border-[#9A5B13] bg-[#FBF4EB]'
                                    : 'border-[#E3E6EC] bg-[#FAFBFD] hover:border-[#BFC6D1] hover:bg-white'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span
                                    className={`text-xs leading-snug sm:text-[13px] ${
                                      checked
                                        ? 'font-semibold text-[#111418]'
                                        : 'font-medium text-[#1F252C]'
                                    }`}
                                  >
                                    {srv.name}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                                      checked
                                        ? 'border-[#111418] bg-[#111418] text-white'
                                        : 'border-[#C6CCD5] bg-white'
                                    }`}
                                  >
                                    {checked && <Check className="h-3 w-3 stroke-[2.75]" />}
                                  </span>
                                </div>

                                <div className="mt-1 text-[10px] text-[#6E7785] sm:text-[11px]">
                                  {srv.category} · {formatDuration(srv.durationMin)}
                                </div>

                                {canViewFinance && (
                                  <div className="mt-auto pt-3">
                                    <div
                                      className={`space-y-1 border-t pt-2.5 ${
                                        checked ? 'border-[#E9D4BA]' : 'border-[#ECEFF3]'
                                      }`}
                                    >
                                      <div className="flex items-baseline justify-between gap-1.5">
                                        <span className="text-[10px] text-[#6E7785] sm:text-[11px]">
                                          Cartão
                                        </span>
                                        <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-[#111418] tabular-nums sm:text-xs">
                                          {formatBRL(srv.priceCard)}
                                        </span>
                                      </div>
                                      <div className="flex items-baseline justify-between gap-1.5">
                                        <span className="text-[10px] text-[#0E7A46] sm:text-[11px]">
                                          Pix
                                        </span>
                                        <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-[#0E7A46] tabular-nums sm:text-xs">
                                          {formatBRL(srv.pricePix)}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>

              {/* 03. Pagamento e desconto */}
              {canViewFinance && (
                <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                  <SectionAccordionHeader
                    number="03"
                    title="Condições de pagamento e desconto"
                    summary={paymentSummary}
                    summaryTone={
                      totals.totalCard > 0
                        ? !isQuote && draft.paymentStatus === 'pago'
                          ? 'success'
                          : 'filled'
                        : 'muted'
                    }
                    isOpen={openSections.pagamento}
                    onToggle={() => toggleSection('pagamento')}
                  />

                  {openSections.pagamento && (
                    <div className="space-y-5 p-4 sm:p-6">
                      {pixCopyPaste && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              onCopyText(pixCopyPaste, 'Código Pix copia e cola copiado')
                            }
                            className="inline-flex whitespace-nowrap items-center gap-1 text-xs font-medium text-[#0E7A46] hover:underline"
                          >
                            <Copy className="h-3 w-3" />
                            Copiar Pix copia e cola
                          </button>
                        </div>
                      )}

                      {/* Flat 3-column financial summary */}
                      <div className="grid grid-cols-1 gap-4 divide-y divide-[#ECEFF3] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                        <div className="pb-3 sm:pr-4 sm:pb-0">
                          <p className="text-xs text-[#6E7785]">Valor total</p>
                          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
                            {formatBRL(totals.totalCard)}
                          </p>
                          {totals.discAmt > 0 && (
                            <p className="mt-0.5 text-[11px] text-[#9A5B13] tabular-nums">
                              Desconto aplicado: -{formatBRL(totals.discAmt)}
                            </p>
                          )}
                        </div>
                        <div className="py-3 sm:px-4 sm:py-0">
                          <p className="text-xs text-[#6E7785]">
                            Cartão (até {totals.installments}x)
                          </p>
                          <p className="mt-1 font-mono text-xl font-semibold text-[#111418] tabular-nums">
                            {formatBRL(totals.installmentValue)}
                          </p>
                        </div>
                        <div className="pt-3 sm:pt-0 sm:pl-4">
                          <p className="text-xs text-[#0E7A46]">Pagamento via Pix</p>
                          <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
                            {formatBRL(totals.totalPix)}
                          </p>
                          {totals.pixSavings > 0 && (
                            <p className="mt-0.5 text-[11px] text-[#0E7A46] tabular-nums">
                              Economia de {formatBRL(totals.pixSavings)} (
                              {totals.pixSavingsPercent.toFixed(1)}%)
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Installment, Discount & Pix calculation controls */}
                      <div className="grid grid-cols-1 gap-4 border-t border-[#ECEFF3] pt-4 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-3">
                          <label
                            htmlFor="card-installments"
                            className="mb-1.5 block text-xs font-medium text-[#525B67]"
                          >
                            Parcelas cartão
                          </label>
                          <select
                            id="card-installments"
                            disabled={isLockedApproved}
                            value={draft.installments}
                            onChange={(e) =>
                              onChange({ installments: Number.parseInt(e.target.value, 10) || 1 })
                            }
                            className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                          >
                            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                              <option key={n} value={n}>
                                até {n}x
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className={draft.pixMode === 'catalog' ? 'sm:col-span-5' : 'sm:col-span-6'}>
                          <span className="mb-1.5 block text-xs font-medium text-[#525B67]">
                            Regra de cálculo do Pix
                          </span>
                          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F0F2F5] p-1">
                            {(
                              [
                                ['catalog', 'Tabela Pix'],
                                ['percent', '% Desc.'],
                                ['manual', 'Manual'],
                              ] as [PixPricingMode, string][]
                            ).map(([mode, label]) => (
                              <button
                                key={mode}
                                type="button"
                                disabled={isLockedApproved}
                                onClick={() => handlePixModeChange(mode)}
                                className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                                  draft.pixMode === mode
                                    ? 'bg-white text-[#111418] shadow-xs'
                                    : 'text-[#525B67] hover:text-[#111418]'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {draft.pixMode === 'percent' && (
                          <div className="sm:col-span-3">
                            <label
                              htmlFor="pix-percent"
                              className="mb-1.5 block text-xs font-medium text-[#525B67]"
                            >
                              Desconto Pix (%)
                            </label>
                            <input
                              id="pix-percent"
                              type="number"
                              step="0.5"
                              min="0"
                              max="90"
                              disabled={isLockedApproved}
                              value={draft.pixDiscountPercent}
                              onChange={(e) =>
                                onChange({
                                  pixDiscountPercent: Math.max(
                                    0,
                                    Math.min(90, Number.parseFloat(e.target.value) || 0)
                                  ),
                                })
                              }
                              className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                            />
                          </div>
                        )}

                        {draft.pixMode === 'manual' && (
                          <div className="sm:col-span-3">
                            <label
                              htmlFor="pix-manual"
                              className="mb-1.5 block text-xs font-medium text-[#525B67]"
                            >
                              Valor Pix (R$)
                            </label>
                            <input
                              id="pix-manual"
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={isLockedApproved}
                              value={draft.pixManualValue}
                              onChange={(e) =>
                                onChange({
                                  pixManualValue: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                })
                              }
                              className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm font-semibold text-[#0E7A46] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                            />
                          </div>
                        )}

                        {draft.pixMode === 'catalog' && (
                          <div className="sm:col-span-4">
                            <label
                              htmlFor="quote-discount"
                              className="mb-1.5 block text-xs font-medium text-[#525B67]"
                            >
                              Desconto geral (opcional)
                            </label>
                            <div className="flex gap-1.5">
                              <input
                                id="quote-discount"
                                type="number"
                                step="0.01"
                                min="0"
                                disabled={isLockedApproved}
                                value={discountValue || ''}
                                onChange={(e) => {
                                  const nextVal = Math.max(
                                    0,
                                    Number.parseFloat(e.target.value) || 0
                                  );
                                  setDiscountValue(nextVal);
                                  onChange({ discount: nextVal, discountType });
                                }}
                                placeholder="0,00"
                                className="h-10 min-w-0 flex-1 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                              />
                              <select
                                aria-label="Tipo de desconto"
                                disabled={isLockedApproved}
                                value={discountType}
                                onChange={(e) => {
                                  const nextType =
                                    e.target.value === 'porcento' ? 'porcento' : 'real';
                                  setDiscountType(nextType);
                                  onChange({ discount: discountValue, discountType: nextType });
                                }}
                                className="h-10 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2 font-mono text-xs text-[#111418]"
                              >
                                <option value="real">R$</option>
                                <option value="porcento">%</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Payment method & tracking row */}
                      <div className="grid grid-cols-1 gap-4 border-t border-[#ECEFF3] pt-4 sm:grid-cols-12 sm:items-end">
                        <div className={isQuote ? 'sm:col-span-12' : draft.paymentStatus === 'parcial' ? 'sm:col-span-5' : 'sm:col-span-7'}>
                          <label
                            htmlFor="payment-method"
                            className="mb-1.5 block text-xs font-medium text-[#525B67]"
                          >
                            Forma prevista de pagamento (usada como padrão na OS)
                          </label>
                          <select
                            id="payment-method"
                            disabled={isLockedApproved}
                            value={draft.paymentMethod}
                            onChange={(e) =>
                              onChange({ paymentMethod: e.target.value as PaymentMethod })
                            }
                            className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                          >
                            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                              <option key={m} value={m}>
                                {PAYMENT_METHOD_LABELS[m]}
                              </option>
                            ))}
                          </select>
                        </div>

                        {!isQuote && (
                          <>
                            <div className={draft.paymentStatus === 'parcial' ? 'sm:col-span-7' : 'sm:col-span-5'}>
                              <span className="mb-1.5 block text-xs font-medium text-[#525B67]">
                                Situação do pagamento
                              </span>
                              <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F0F2F5] p-1">
                                {(
                                  [
                                    ['pendente', 'Pendente'],
                                    ['parcial', 'Sinal'],
                                    ['pago', 'Pago'],
                                  ] as [PaymentStatus, string][]
                                ).map(([st, label]) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => handlePaymentStatusChange(st)}
                                    className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                                      draft.paymentStatus === st
                                        ? 'bg-white text-[#111418] shadow-xs'
                                        : 'text-[#525B67] hover:text-[#111418]'
                                    }`}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {draft.paymentStatus === 'parcial' && (
                              <div className="sm:col-span-4">
                                <label
                                  htmlFor="amount-paid"
                                  className="mb-1.5 block text-xs font-medium text-[#525B67]"
                                >
                                  Valor pago (R$)
                                </label>
                                <input
                                  id="amount-paid"
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max={paymentDueTotal}
                                  value={draft.amountPaid}
                                  onChange={(e) =>
                                    onChange({
                                      amountPaid: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                    })
                                  }
                                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                                />
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* 04. Vistoria do veículo */}
              <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                <SectionAccordionHeader
                  number="04"
                  title="Vistoria prévia / observações do veículo"
                  summary={inspectionSummary}
                  summaryTone={inspectionSummaryParts.length > 0 ? 'filled' : 'muted'}
                  isOpen={openSections.vistoria}
                  onToggle={() => toggleSection('vistoria')}
                />

                {openSections.vistoria && (
                  <div className="space-y-5 p-4 sm:p-6">
                    {(draft.inspectionTags.length > 0 ||
                      draft.inspectionMarks.length > 0 ||
                      draft.inspectionNotes.trim().length > 0) &&
                      !isLockedApproved && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              onChange({
                                inspectionTags: [],
                                inspectionNotes: '',
                                inspectionMarks: [],
                              })
                            }
                            className="text-xs font-medium text-[#525B67] hover:text-[#111418] hover:underline"
                          >
                            Limpar texto e pontos
                          </button>
                        </div>
                      )}

                    <div>
                      <p className="mb-2 text-xs font-medium text-[#525B67]">
                        Atalhos rápidos de avarias (clique para incluir no texto):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {INSPECTION_PRESETS.map((preset) => {
                          const active = draft.inspectionTags.includes(preset);
                          return (
                            <button
                              key={preset}
                              type="button"
                              disabled={isLockedApproved}
                              onClick={() => handleToggleInspectionTag(preset)}
                              className={`whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                active
                                  ? 'border-[#9A5B13] bg-[#FBF4EB] text-[#7E490D]'
                                  : 'border-[#DCE0E6] bg-[#FAFBFD] text-[#525B67] hover:border-[#BFC6D1] hover:text-[#111418]'
                              }`}
                            >
                              {preset}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="inspection-notes"
                        className="mb-1.5 block text-xs font-medium text-[#525B67]"
                      >
                        Observações enviadas para o cliente / OS
                      </label>
                      <textarea
                        id="inspection-notes"
                        rows={2}
                        disabled={isLockedApproved}
                        value={draft.inspectionNotes}
                        onChange={(e) => onChange({ inspectionNotes: e.target.value })}
                        placeholder="Ex.: Riscos na pintura, banco do motorista manchado, descontaminação necessária..."
                        className="w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] p-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                      />
                    </div>

                    <div className="border-t border-[#ECEFF3] pt-4">
                      <VehicleInspectionDiagram
                        marks={draft.inspectionMarks}
                        activeTool={activeDamageTool}
                        onSelectTool={setActiveDamageTool}
                        onToggleZone={handleToggleZone}
                        onRemoveMark={(zone) =>
                          onChange({
                            inspectionMarks: draft.inspectionMarks.filter((m) => m.zone !== zone),
                          })
                        }
                        readOnly={isLockedApproved}
                      />
                    </div>

                    {!isQuote && (
                      <div className="border-t border-[#ECEFF3] pt-4">
                        <VehicleChecklistSection
                          vehicleKm={draft.vehicleKm ?? ''}
                          fuelLevel={draft.fuelLevel ?? ''}
                          belongings={draft.belongings ?? []}
                          deliveryChecklist={draft.deliveryChecklist ?? []}
                          onChangeKm={(vehicleKm) => onChange({ vehicleKm })}
                          onChangeFuel={(fuelLevel) => onChange({ fuelLevel })}
                          onChangeBelongings={(belongings) => onChange({ belongings })}
                          onChangeDeliveryChecklist={(deliveryChecklist) =>
                            onChange({ deliveryChecklist })
                          }
                        />
                      </div>
                    )}

                    <div className="border-t border-[#ECEFF3] pt-4">
                      <InspectionPhotosSection
                        photos={draft.inspectionPhotos ?? []}
                        onChange={(inspectionPhotos) => onChange({ inspectionPhotos })}
                        onError={(msg) => onNotify(msg, true)}
                      />
                    </div>

                    <div className="border-t border-[#ECEFF3] pt-4">
                      <SignaturePad
                        value={draft.customerSignature ?? ''}
                        customerName={draft.customerName}
                        onChange={(customerSignature) => onChange({ customerSignature })}
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* 05. Anotações internas */}
              <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                <SectionAccordionHeader
                  number="05"
                  title="Anotações internas / Detalhes para OS"
                  summary={internalNotesSummary}
                  summaryTone={draft.internalNotes?.trim() ? 'filled' : 'muted'}
                  icon={<Lock className="h-3.5 w-3.5 shrink-0 text-[#6E7785]" aria-hidden="true" />}
                  isOpen={openSections.anotacoes}
                  onToggle={() => toggleSection('anotacoes')}
                />

                {openSections.anotacoes && (
                  <div className="space-y-2.5 p-4 sm:p-6">
                    <label htmlFor="internal-notes" className="block text-[11px] text-[#6E7785]">
                      Salvo no orçamento e transferido para as observações da OS ao aprovar (não aparece no WhatsApp)
                    </label>
                    <textarea
                      id="internal-notes"
                      rows={2}
                      disabled={isLockedApproved}
                      value={draft.internalNotes ?? ''}
                      onChange={(e) => onChange({ internalNotes: e.target.value })}
                      placeholder="Ex.: Cliente pediu entrega até 17h; combinar polimento dos faróis no retorno..."
                      className="w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] p-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
                    />
                  </div>
                )}
              </section>
            </div>

            {/* Right column: Sticky Live Preview & Action Controls */}
            <aside className="lg:sticky lg:top-20">
              <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                <div className="border-b border-[#ECEFF3] p-4">
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F0F2F5] p-1">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('whatsapp')}
                      className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        previewTab === 'whatsapp'
                          ? 'bg-white text-[#111418] shadow-xs'
                          : 'text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('voucher')}
                      className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        previewTab === 'voucher'
                          ? 'bg-white text-[#111418] shadow-xs'
                          : 'text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      {isDbOsPreview ? 'Comprovante (OS)' : 'Comprovante'}
                    </button>
                  </div>
                </div>

                {/* Live Preview Body */}
                <div className="max-h-[calc(100vh-340px)] overflow-y-auto p-4">
                  {previewTab === 'whatsapp' ? (
                    <WhatsAppPreview
                      message={whatsappMessage}
                      customerName={draft.customerName}
                      template={template}
                      onTemplateChange={setTemplate}
                      includeZoneDetails={includeZoneDetails}
                      onIncludeZoneDetailsChange={setIncludeZoneDetails}
                      hasZoneMarks={draft.inspectionMarks.length > 0}
                    />
                  ) : (
                    <ServiceOrderVoucher
                      appointment={draft}
                      settings={settings}
                      compact
                      onCopyPixPayload={(payload) =>
                        onCopyText(payload, 'Código Pix copia e cola copiado')
                      }
                    />
                  )}
                </div>

                {/* Primary Actions Footer */}
                <div className="space-y-2 border-t border-[#ECEFF3] bg-[#FAFBFD] p-4">
                  {/* Main Workflow Buttons for Quotes */}
                  {!isDbOsPreview && canCreateEdit && (
                    <div className="space-y-2 pb-1">
                      {!isLockedApproved ? (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={savingDb || approvingDb}
                            onClick={() => void handleSaveOrcamentoToDb()}
                            className="inline-flex h-10 whitespace-nowrap items-center justify-center gap-1.5 rounded-lg border border-[#9A5B13] bg-[#FBF4EB] px-3 text-xs font-semibold text-[#7E490D] transition-colors hover:bg-[#F5E7D2] disabled:opacity-50"
                          >
                            <Save className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {savingDb
                                ? 'Salvando...'
                                : activeOrcamento
                                  ? 'Atualizar Orçamento'
                                  : 'Salvar Orçamento'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={savingDb || approvingDb}
                            onClick={() => void handleApproveCurrentQuote()}
                            className="inline-flex h-10 whitespace-nowrap items-center justify-center gap-1.5 rounded-lg bg-[#9A5B13] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#7E490D] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>{approvingDb ? 'Gerando OS...' : 'Aprovar e Virar OS'}</span>
                          </button>
                        </div>
                      ) : (
                        canViewOs &&
                        activeOrcamento?.os_id && (
                          <button
                            type="button"
                            onClick={() => void handleOpenOsModal(activeOrcamento.os_id!)}
                            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0E7A46] px-3 text-xs font-semibold text-white hover:bg-[#0B6338]"
                          >
                            <ClipboardList className="h-3.5 w-3.5" />
                            <span>
                              Ver OS {String(activeOrcamento.numero_os ?? activeOrcamento.os_id).padStart(2, '0')} gerada
                            </span>
                          </button>
                        )
                      )}

                      {activeOrcamento && activeOrcamento.status === 'pendente' && (
                        <button
                          type="button"
                          onClick={() => void handleRejectCurrentQuote()}
                          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[#F8C2C2] bg-white px-3 text-[11px] font-medium text-[#B42318] hover:bg-[#FEE2E2]"
                        >
                          <Ban className="h-3 w-3" />
                          <span>Marcar como Não Aprovado (Recusado)</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Legacy agenda conversion / save for DB OS preview */}
                  {isDbOsPreview && (
                    <div className="grid grid-cols-2 gap-2 pb-1">
                      <button
                        type="button"
                        onClick={onSave}
                        className={`inline-flex h-9 whitespace-nowrap items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors ${
                          hasUnsavedChanges
                            ? 'border-[#9A5B13] bg-[#FBF4EB] text-[#7E490D]'
                            : 'border-[#D4D9E2] bg-white text-[#111418]'
                        }`}
                      >
                        <Save className="h-3.5 w-3.5 shrink-0" />
                        <span>{isExistingInAgenda ? 'Atualizar local' : 'Salvar cópia'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onConvertQuote}
                        className="inline-flex h-9 whitespace-nowrap items-center justify-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-2 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
                      >
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                        <span>Agenda</span>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleCopyMessage}
                      className="inline-flex h-10 whitespace-nowrap items-center justify-center gap-1.5 rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
                    >
                      {copiedRecently ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar texto
                        </>
                      )}
                    </button>

                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 whitespace-nowrap items-center justify-center gap-1.5 rounded-lg bg-[#0E7A46] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0B6338]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      WhatsApp
                    </a>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={exportingImage}
                      onClick={handleDownloadVoucherPng}
                      className="inline-flex h-9 whitespace-nowrap items-center justify-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
                    >
                      <ImageDown className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{exportingImage ? '...' : 'PNG'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={() => void handleDownloadPdf()}
                      className="inline-flex h-9 whitespace-nowrap items-center justify-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
                    >
                      <FileDown className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" />
                      <span className="truncate">{exportingPdf ? '...' : 'PDF A4'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex h-9 whitespace-nowrap items-center justify-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8]"
                    >
                      <Printer className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Imprimir</span>
                    </button>
                  </div>

                  {publicQuoteUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        onCopyText(
                          publicQuoteUrl,
                          'Link público de aprovação copiado para enviar ao cliente!'
                        )
                      }
                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 text-[11px] font-semibold text-[#111418] transition-colors hover:bg-[#F3F5F8]"
                    >
                      <Link2 className="h-3.5 w-3.5 text-[#9A5B13]" />
                      <span>Copiar link de aprovação do cliente</span>
                    </button>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      {/* OS Detail Modal when clicking "Ver OS XX" */}
      {osModalId !== null && (
        <OsDetailModal
          os={osModalDetail}
          loading={osModalLoading}
          error={osModalError}
          canViewFinance={canViewFinance}
          settings={settings}
          onClose={() => setOsModalId(null)}
          onOpenInEditor={
            onOpenDbOsInEditor
              ? (detail) => {
                  setOsModalId(null);
                  onOpenDbOsInEditor(detail);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
