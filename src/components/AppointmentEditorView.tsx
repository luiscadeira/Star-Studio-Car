import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { type DbLookupOptions, fetchLookups } from '../utils/starModulesApi';
import {
  Appointment,
  AppointmentStatus,
  DamageType,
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
import { VehicleInspectionDiagram } from './VehicleInspectionDiagram';
import { VehicleChecklistSection } from './VehicleChecklistSection';
import { InspectionPhotosSection } from './InspectionPhotosSection';
import { SignaturePad } from './SignaturePad';
import { WhatsAppPreview } from './WhatsAppPreview';
import { ServiceOrderVoucher } from './ServiceOrderVoucher';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  FileText,
  History,
  ImageDown,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  Trash2,
  X,
} from 'lucide-react';

interface AppointmentEditorViewProps {
  draft: Appointment;
  appointments: Appointment[];
  catalog: StudioService[];
  settings: StudioSettings;
  hasUnsavedChanges: boolean;
  isExistingInAgenda: boolean;
  onChange: (patch: Partial<Appointment>) => void;
  onRecordTypeChange: (nextType: RecordType) => void;
  onConvertQuote: () => void;
  onSave: () => void;
  onSelectAppointment: (apt: Appointment) => void;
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
  onChange,
  onRecordTypeChange,
  onConvertQuote,
  onSave,
  onSelectAppointment,
  onOpenImportModal,
  onCopyText,
  onNotify,
}: AppointmentEditorViewProps) {
  const isQuote = draft.recordType === 'orcamento';
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('Todos');
  const [previewTab, setPreviewTab] = useState<'whatsapp' | 'voucher'>('whatsapp');
  const [template, setTemplate] = useState<MessageTemplateType>(() =>
    draft.recordType === 'orcamento' ? 'orcamento' : 'confirmacao'
  );
  const [includeZoneDetails, setIncludeZoneDetails] = useState(false);

  useEffect(() => {
    setTemplate((curr) => {
      if (draft.recordType === 'orcamento') return 'orcamento';
      return curr === 'orcamento' ? 'confirmacao' : curr;
    });
  }, [draft.recordType, draft.id]);
  const [activeDamageTool, setActiveDamageTool] = useState<DamageType>('risco');
  const [copiedRecently, setCopiedRecently] = useState(false);
  const [exportingImage, setExportingImage] = useState(false);

  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCard, setCustomCard] = useState('');
  const [customPix, setCustomPix] = useState('');
  const [customError, setCustomError] = useState('');

  const [lookups, setLookups] = useState<DbLookupOptions | null>(null);
  const [clientSearchOpen, setClientSearchOpen] = useState(false);
  const [clientSearchQuery, setClientSearchQuery] = useState('');

  useEffect(() => {
    void fetchLookups().then(setLookups).catch(() => {});
  }, []);
  const [openSections, setOpenSections] = useState<Record<EditorSectionKey, boolean>>({
    cliente: true,
    servicos: false,
    pagamento: false,
    vistoria: false,
    anotacoes: false,
  });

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
    if (categoryFilter === 'Todos') return activeCatalog;
    return activeCatalog.filter((s) => s.category === categoryFilter);
  }, [activeCatalog, categoryFilter]);

  const customServices = useMemo(
    () => draft.services.filter((s) => s.isCustom || !catalog.some((c) => c.id === s.serviceId)),
    [draft.services, catalog]
  );

  const selectedIds = useMemo(
    () => new Set(draft.services.map((s) => s.serviceId)),
    [draft.services]
  );

  // Detect if any selected service in the open draft differs from the current catalog prices
  const hasCatalogPriceDrift = useMemo(() => {
    return draft.services.some((item) => {
      const cat = catalog.find((c) => c.id === item.serviceId);
      if (!cat) return false;
      return (
        cat.priceCard !== item.priceCard ||
        cat.pricePix !== item.pricePix ||
        cat.name !== item.name
      );
    });
  }, [draft.services, catalog]);

  // Detect scheduling conflicts (same date and within 30 minutes of another active appointment)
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

  // Suggest recurring client/vehicle data when plate matches a previous saved appointment
  const plateMatch = useMemo(() => {
    const cleanPlate = draft.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (cleanPlate.length < 4) return null;
    const match = appointments.find((apt) => {
      if (apt.id === draft.id) return false;
      const other = apt.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      return other === cleanPlate && apt.customerName.trim().length > 0;
    });
    if (!match) return null;
    const alreadyFilledSame =
      match.customerName.trim().toLowerCase() === draft.customerName.trim().toLowerCase() &&
      match.vehicleModel.trim().toLowerCase() === draft.vehicleModel.trim().toLowerCase();
    return alreadyFilledSame ? null : match;
  }, [appointments, draft.customerName, draft.id, draft.vehicleModel, draft.vehiclePlate]);

  const totalDurationMin = useMemo(() => {
    return draft.services.reduce((sum, item) => {
      const found = catalog.find((c) => c.id === item.serviceId);
      return sum + (found?.durationMin ?? 60);
    }, 0);
  }, [draft.services, catalog]);

  const totals = useMemo(() => calculateTotals(draft), [draft]);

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
  if (draft.customerName.trim()) clientSummaryParts.push(draft.customerName.trim());
  if (draft.vehicleModel.trim()) clientSummaryParts.push(draft.vehicleModel.trim());
  if (draft.vehiclePlate.trim()) clientSummaryParts.push(draft.vehiclePlate.trim());
  if (!isQuote && draft.date) {
    clientSummaryParts.push(
      draft.time ? `${formatDateBR(draft.date)} ${formatTimeBR(draft.time)}` : formatDateBR(draft.date)
    );
  }
  const clientHasConflict = !isQuote && conflictingAppointments.length > 0;
  const clientSummary = clientHasConflict
    ? `Conflito de horário · ${clientSummaryParts.join(' · ')}`
    : clientSummaryParts.length > 0
      ? clientSummaryParts.join(' · ')
      : 'Preencher nome, veículo, placa e horário';

  const servicesSummary =
    draft.services.length > 0
      ? `${draft.services.length} ${draft.services.length === 1 ? 'selecionado' : 'selecionados'} · ${formatDuration(totalDurationMin)}`
      : 'Nenhum serviço selecionado';

  const paymentStatusLabel: Record<PaymentStatus, string> = {
    pendente: 'Pendente',
    parcial: 'Parcial',
    pago: 'Pago',
  };
  const paymentSummary =
    totals.totalCard > 0
      ? `${formatBRL(totals.totalCard)} · Pix ${formatBRL(totals.totalPix)}${!isQuote ? ` · ${paymentStatusLabel[draft.paymentStatus]}` : ''}`
      : 'Defina parcelamento, Pix e recebimento';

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
  if (draft.vehicleKm?.trim()) inspectionSummaryParts.push(`${draft.vehicleKm.trim()} km`);
  if (draft.customerSignature) inspectionSummaryParts.push('Assinado');
  const inspectionSummary =
    inspectionSummaryParts.length > 0
      ? inspectionSummaryParts.join(' · ')
      : 'Avarias, checklist, fotos e assinatura (opcional)';

  const internalNotesSummary = draft.internalNotes?.trim()
    ? draft.internalNotes.trim().split('\n')[0]
    : 'Observações privadas da equipe (opcional)';

  const whatsappMessage = useMemo(
    () => buildWhatsAppMessage(draft, settings, template, includeZoneDetails),
    [draft, settings, template, includeZoneDetails]
  );

  const whatsappUrl = useMemo(
    () => buildWhatsAppUrl(draft.customerPhone, whatsappMessage),
    [draft.customerPhone, whatsappMessage]
  );

  const toggleCatalogService = (srv: StudioService) => {
    const exists = selectedIds.has(srv.id);
    const next = exists
      ? draft.services.filter((s) => s.serviceId !== srv.id)
      : [
          ...draft.services,
          {
            serviceId: srv.id,
            name: srv.name,
            category: srv.category,
            priceCard: srv.priceCard,
            pricePix: srv.pricePix,
          },
        ];
    const orderMap = new Map(catalog.map((c, idx) => [c.id, idx]));
    next.sort((a, b) => {
      const ia = orderMap.has(a.serviceId) ? (orderMap.get(a.serviceId) as number) : 9999;
      const ib = orderMap.has(b.serviceId) ? (orderMap.get(b.serviceId) as number) : 9999;
      return ia - ib;
    });
    onChange({ services: next });
  };

  const handleSyncCatalogPrices = () => {
    const synced = draft.services.map((item) => {
      const cat = catalog.find((c) => c.id === item.serviceId);
      if (!cat) return item;
      return {
        ...item,
        name: cat.name,
        category: cat.category,
        priceCard: cat.priceCard,
        pricePix: cat.pricePix,
      };
    });
    onChange({ services: synced });
    onNotify('Preços atualizados conforme a tabela de serviços');
  };

  const handleSelectAllCatalog = () => {
    const customOnly = draft.services.filter(
      (s) => s.isCustom || !catalog.some((c) => c.id === s.serviceId)
    );
    const allItems = activeCatalog.map((s) => ({
      serviceId: s.id,
      name: s.name,
      category: s.category,
      priceCard: s.priceCard,
      pricePix: s.pricePix,
    }));
    onChange({ services: [...allItems, ...customOnly] });
  };

  const handleClearServices = () => {
    onChange({ services: [] });
  };

  const handleAddCustomService = (e: React.FormEvent) => {
    e.preventDefault();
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

  return (
    <div className="space-y-5">
      {/* Header row with quiet unboxed metadata */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#111418]">
            {draft.customerName.trim()
              ? draft.customerName
              : isQuote
                ? 'Novo orçamento'
                : 'Novo agendamento'}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#525B67] tabular-nums">
            <span className="font-mono font-medium text-[#111418]">{draft.orderNumber}</span>
            <span aria-hidden="true">·</span>
            <span>{isQuote ? 'Orçamento' : 'Agendamento'}</span>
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
            <span aria-hidden="true">·</span>
            <span className={hasUnsavedChanges ? 'font-medium text-[#9A5B13]' : 'text-[#6E7785]'}>
              {hasUnsavedChanges
                ? 'Alterações não salvas'
                : isExistingInAgenda
                  ? 'Salvo na agenda'
                  : 'Rascunho'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isQuote && (
            <button
              type="button"
              onClick={onConvertQuote}
              className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#9A5B13] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#7E490D]"
            >
              Converter em agendamento
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenImportModal}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8]"
          >
            <FileText className="h-3.5 w-3.5 text-[#9A5B13]" />
            Importar mensagem
          </button>
        </div>
      </div>

      {/* Main 2-column split */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_430px]">
        {/* Left column: Form builder */}
        <div className="min-w-0 space-y-3">
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={handleToggleAllSections}
              className="cursor-pointer text-xs font-medium text-[#525B67] transition-colors hover:text-[#111418] hover:underline"
            >
              {allSectionsOpen ? 'Recolher todos' : 'Abrir todos'}
            </button>
          </div>

          {/* 01. Cliente e veículo */}
          <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#F0F2F5] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => onRecordTypeChange('agendamento')}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                        !isQuote
                          ? 'bg-white text-[#111418] shadow-xs'
                          : 'text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      Agendamento
                    </button>
                    <button
                      type="button"
                      onClick={() => onRecordTypeChange('orcamento')}
                      className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                        isQuote
                          ? 'bg-white text-[#111418] shadow-xs'
                          : 'text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      Orçamento
                    </button>
                  </div>
                  {!isQuote && (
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
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
              <div className="relative sm:col-span-4">
                <label
                  htmlFor="customer-name"
                  className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#525B67]"
                >
                  <span>Nome do cliente (com auto-complete)</span>
                  <button
                    type="button"
                    onClick={() => {
                      setClientSearchQuery(draft.customerName);
                      setClientSearchOpen((v) => !v);
                    }}
                    className="text-[11px] font-semibold text-[#9A5B13] hover:underline"
                  >
                    {clientSearchOpen ? 'Fechar busca' : '🔍 Buscar cadastrados'}
                  </button>
                </label>
                <input
                  id="customer-name"
                  type="text"
                  value={draft.customerName}
                  onChange={(e) => {
                    onChange({ customerName: e.target.value });
                    setClientSearchQuery(e.target.value);
                    if (!clientSearchOpen) setClientSearchOpen(true);
                  }}
                  onFocus={() => {
                    setClientSearchQuery(draft.customerName);
                    setClientSearchOpen(true);
                  }}
                  placeholder="Nome completo do cliente ou buscar..."
                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />

                {/* Client Autocomplete Dropdown */}
                {clientSearchOpen && (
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
                              (c.documento && c.documento.toLowerCase().includes(q))
                          )
                        : list;

                      if (filtered.length === 0) {
                        return (
                          <div className="px-3 py-4 text-center text-xs text-[#6E7785]">
                            Nenhum cliente encontrado. Continue digitando para cadastrar/usar novo.
                          </div>
                        );
                      }

                      return filtered.map((c) => {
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
                                onChange({
                                  customerName: c.nomeCliente,
                                  customerPhone: c.telefone || draft.customerPhone,
                                  vehicleModel: firstCar ? [firstCar.montadora, firstCar.carro].filter(Boolean).join(' ') : draft.vehicleModel,
                                  vehiclePlate: firstCar ? firstCar.placa : draft.vehiclePlate,
                                  vehicleColor: firstCar ? firstCar.cor : draft.vehicleColor,
                                });
                                setClientSearchOpen(false);
                                onNotify(`Cliente #${c.numero_cadastro} (${c.nomeCliente}) selecionado`);
                              }}
                              className="flex w-full items-center justify-between font-semibold text-[#111418] hover:text-[#9A5B13]"
                            >
                              <span>
                                <span className="font-mono text-[#9A5B13] mr-1.5">#{c.numero_cadastro}</span>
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
                                      onChange({
                                        customerName: c.nomeCliente,
                                        customerPhone: c.telefone || draft.customerPhone,
                                        vehicleModel: [v.montadora, v.carro].filter(Boolean).join(' '),
                                        vehiclePlate: v.placa,
                                        vehicleColor: v.cor,
                                      });
                                      setClientSearchOpen(false);
                                      onNotify(`Cliente e veículo ${v.placa} selecionados`);
                                    }}
                                    className="rounded border border-[#DCE0E6] bg-[#F7F8FA] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#111418] hover:border-[#9A5B13] hover:bg-[#FBF4EB] hover:text-[#9A5B13]"
                                  >
                                    🚗 {v.placa} · {[v.montadora, v.carro].filter(Boolean).join(' ')}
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
                  WhatsApp (opcional)
                </label>
                <input
                  id="customer-phone"
                  type="tel"
                  value={draft.customerPhone}
                  onChange={(e) => onChange({ customerPhone: formatPhoneBR(e.target.value) })}
                  placeholder="(00) 90000-0000"
                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="vehicle-model"
                  className="mb-1.5 block text-xs font-medium text-[#525B67]"
                >
                  Veículo
                </label>
                <input
                  id="vehicle-model"
                  type="text"
                  value={draft.vehicleModel}
                  onChange={(e) => onChange({ vehicleModel: e.target.value })}
                  placeholder="Ex.: Fox, Civic, Corolla..."
                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="sm:col-span-1">
                <label
                  htmlFor="vehicle-color"
                  className="mb-1.5 block text-xs font-medium text-[#525B67]"
                >
                  Cor
                </label>
                <input
                  id="vehicle-color"
                  type="text"
                  value={draft.vehicleColor}
                  onChange={(e) => onChange({ vehicleColor: e.target.value })}
                  placeholder="Opcional"
                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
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
                  value={draft.vehiclePlate}
                  onChange={(e) => onChange({ vehiclePlate: formatPlate(e.target.value) })}
                  placeholder="XXX-1215"
                  maxLength={8}
                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm font-semibold tracking-wider text-[#111418] uppercase tabular-nums placeholder:font-normal placeholder:tracking-normal placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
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
                  value={draft.date}
                  onChange={(e) => onChange({ date: e.target.value })}
                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>

              {isQuote ? (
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
                    value={draft.quoteValidityDays || 7}
                    onChange={(e) =>
                      onChange({
                        quoteValidityDays: Math.max(
                          1,
                          Math.min(90, Number.parseInt(e.target.value, 10) || 7)
                        ),
                      })
                    }
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>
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

            {/* Recurring customer suggestion by plate */}
            {plateMatch && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2 text-[#525B67]">
                  <History className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" aria-hidden="true" />
                  <span className="truncate">
                    Placa encontrada no histórico:{' '}
                    <strong className="text-[#111418]">{plateMatch.customerName}</strong> ·{' '}
                    {plateMatch.vehicleModel}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      customerName: plateMatch.customerName,
                      customerPhone: plateMatch.customerPhone,
                      vehicleModel: plateMatch.vehicleModel,
                      vehicleColor: plateMatch.vehicleColor,
                    })
                  }
                  className="whitespace-nowrap shrink-0 font-semibold text-[#9A5B13] hover:underline"
                >
                  Preencher dados
                </button>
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

          {/* 02. Serviços contratados */}
          <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <SectionAccordionHeader
              number="02"
              title="Serviços contratados"
              summary={servicesSummary}
              summaryTone={draft.services.length > 0 ? 'filled' : 'muted'}
              isOpen={openSections.servicos}
              onToggle={() => toggleSection('servicos')}
            />

            {openSections.servicos && (
              <>
                <div className="space-y-3 border-b border-[#ECEFF3] p-4 sm:p-6 sm:pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#6E7785] tabular-nums">{servicesSummary}</span>
                    <div className="flex items-center gap-3">
                      {hasCatalogPriceDrift && (
                        <>
                          <button
                            type="button"
                            onClick={handleSyncCatalogPrices}
                            className="inline-flex whitespace-nowrap items-center gap-1 font-medium text-[#0E7A46] hover:underline"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Atualizar pela tabela
                          </button>
                          <span className="text-[#D4D9E2]" aria-hidden="true">
                            /
                          </span>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={handleSelectAllCatalog}
                        className="whitespace-nowrap font-medium text-[#9A5B13] hover:underline"
                      >
                        Selecionar todos
                      </button>
                      <span className="text-[#D4D9E2]" aria-hidden="true">
                        /
                      </span>
                      <button
                        type="button"
                        onClick={handleClearServices}
                        className="whitespace-nowrap font-medium text-[#525B67] hover:text-[#111418] hover:underline"
                      >
                        Limpar
                      </button>
                    </div>
                  </div>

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

                <button
                  type="button"
                  onClick={() => setShowCustomForm((v) => !v)}
                  className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 text-xs font-medium text-[#111418] hover:text-[#9A5B13]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Serviço avulso
                </button>
              </div>

              {showCustomForm && (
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

            <div className="p-4 sm:p-6">
              {visibleCatalog.length === 0 && customServices.length === 0 ? (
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
                        aria-pressed={checked}
                        onClick={() => toggleCatalogService(srv)}
                        className={`flex h-full cursor-pointer flex-col rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A5B13]/30 sm:p-3.5 ${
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
                      </button>
                    );
                  })}

                  {customServices.map((srv) => (
                    <div
                      key={srv.serviceId}
                      className="flex h-full flex-col rounded-xl border border-[#9A5B13] bg-[#FBF4EB] p-3 text-left sm:p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold leading-snug text-[#111418] sm:text-[13px]">
                          {srv.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveService(srv.serviceId)}
                          aria-label={`Remover serviço avulso ${srv.name}`}
                          className="-mr-1 -mt-0.5 shrink-0 rounded-md p-1 text-[#B91C1C] transition-colors hover:bg-[#FEE2E2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="mt-1 text-[10px] font-medium text-[#9A5B13] sm:text-[11px]">
                        Serviço avulso
                      </div>

                      <div className="mt-auto pt-3">
                        <div className="space-y-1 border-t border-[#E9D4BA] pt-2.5">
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
                    </div>
                  ))}
                </div>
              )}
            </div>
              </>
            )}
          </section>

          {/* 03. Condições de pagamento e recebimento */}
          <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <SectionAccordionHeader
              number="03"
              title="Pagamento e recebimento"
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
                    Desconto de {formatBRL(totals.pixSavings)} (
                    {totals.pixSavingsPercent.toFixed(1)}%)
                  </p>
                )}
              </div>
            </div>

            {/* Installment & Pix calculation controls */}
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
                  value={draft.installments}
                  onChange={(e) =>
                    onChange({ installments: Number.parseInt(e.target.value, 10) || 1 })
                  }
                  className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      até {n}x
                    </option>
                  ))}
                </select>
              </div>

              <div className={draft.pixMode === 'catalog' ? 'sm:col-span-9' : 'sm:col-span-6'}>
                <span className="mb-1.5 block text-xs font-medium text-[#525B67]">
                  Regra de cálculo do Pix
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F0F2F5] p-1">
                  {(
                    [
                      ['catalog', 'Tabela Pix'],
                      ['percent', '% Desconto'],
                      ['manual', 'Valor manual'],
                    ] as [PixPricingMode, string][]
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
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
                    Desconto (%)
                  </label>
                  <input
                    id="pix-percent"
                    type="number"
                    step="0.5"
                    min="0"
                    max="90"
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
            </div>

            {/* Payment tracking row */}
            <div className="grid grid-cols-1 gap-4 border-t border-[#ECEFF3] pt-4 sm:grid-cols-12 sm:items-end">
              <div className={draft.paymentStatus === 'parcial' ? 'sm:col-span-5' : 'sm:col-span-7'}>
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

              <div className={draft.paymentStatus === 'parcial' ? 'sm:col-span-4' : 'sm:col-span-5'}>
                <label
                  htmlFor="payment-method"
                  className="mb-1.5 block text-xs font-medium text-[#525B67]"
                >
                  Forma prevista / usada
                </label>
                <select
                  id="payment-method"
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

              {draft.paymentStatus === 'parcial' && (
                <div className="sm:col-span-3">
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

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525B67] tabular-nums sm:col-span-12">
                <span>
                  Base ({PAYMENT_METHOD_LABELS[draft.paymentMethod]}):{' '}
                  <strong className="font-mono text-[#111418]">
                    {formatBRL(paymentDueTotal)}
                  </strong>
                </span>
                <span>
                  Recebido:{' '}
                  <strong className="font-mono text-[#0E7A46]">{formatBRL(paidAmount)}</strong>
                  <span className="mx-2 text-[#CBD2DC]" aria-hidden="true">
                    ·
                  </span>
                  Restante:{' '}
                  <strong className="font-mono text-[#9A5B13]">
                    {formatBRL(remainingAmount)}
                  </strong>
                </span>
              </div>
            </div>
              </div>
            )}
          </section>

          {/* 04. Vistoria do veículo */}
          <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <SectionAccordionHeader
              number="04"
              title="Vistoria do veículo"
              summary={inspectionSummary}
              summaryTone={inspectionSummaryParts.length > 0 ? 'filled' : 'muted'}
              isOpen={openSections.vistoria}
              onToggle={() => toggleSection('vistoria')}
            />

            {openSections.vistoria && (
              <div className="space-y-5 p-4 sm:p-6">
                {(draft.inspectionTags.length > 0 ||
                  draft.inspectionMarks.length > 0 ||
                  draft.inspectionNotes.trim().length > 0) && (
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

            {/* Quick interactive checklist buttons */}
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

            {/* Free-text summary fed into WhatsApp message */}
            <div>
              <label
                htmlFor="inspection-notes"
                className="mb-1.5 block text-xs font-medium text-[#525B67]"
              >
                Texto enviado na confirmação
              </label>
              <textarea
                id="inspection-notes"
                rows={2}
                value={draft.inspectionNotes}
                onChange={(e) => onChange({ inspectionNotes: e.target.value })}
                placeholder="Ex.: Riscos na pintura, amassados, rodas raladas e vidro trincado."
                className="w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] p-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Interactive SVG diagram */}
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
              />
            </div>

            {/* KM, fuel level, belongings & final delivery checklist */}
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

            {/* Real entry/exit photos */}
            <div className="border-t border-[#ECEFF3] pt-4">
              <InspectionPhotosSection
                photos={draft.inspectionPhotos ?? []}
                onChange={(inspectionPhotos) => onChange({ inspectionPhotos })}
                onError={(msg) => onNotify(msg, true)}
              />
            </div>

            {/* Digital customer signature */}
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
              title="Anotações internas"
              summary={internalNotesSummary}
              summaryTone={draft.internalNotes?.trim() ? 'filled' : 'muted'}
              icon={<Lock className="h-3.5 w-3.5 shrink-0 text-[#6E7785]" aria-hidden="true" />}
              isOpen={openSections.anotacoes}
              onToggle={() => toggleSection('anotacoes')}
            />

            {openSections.anotacoes && (
              <div className="space-y-2.5 p-4 sm:p-6">
                <label htmlFor="internal-notes" className="block text-[11px] text-[#6E7785]">
                  Não enviada no WhatsApp nem no comprovante
                </label>
                <textarea
                  id="internal-notes"
                  rows={2}
                  value={draft.internalNotes ?? ''}
                  onChange={(e) => onChange({ internalNotes: e.target.value })}
                  placeholder="Ex.: Cliente pediu atenção especial ao banco do motorista; retirar após as 17h; chave reserva no porta-luvas..."
                  className="w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] p-3 text-sm text-[#111418] placeholder:text-[#8A94A3] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                />
              </div>
            )}
          </section>
        </div>

        {/* Right column: Sticky Live Preview & Action Controls */}
        <aside className="lg:sticky lg:top-20">
          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            {/* Preview mode segmented toggle */}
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
                  Comprovante (OS)
                </button>
              </div>
            </div>

            {/* Live Preview Body */}
            <div className="max-h-[calc(100vh-310px)] overflow-y-auto p-4">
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
                  onClick={onSave}
                  className={`inline-flex h-9 whitespace-nowrap items-center justify-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors ${
                    hasUnsavedChanges
                      ? 'border-[#9A5B13] bg-[#FBF4EB] text-[#7E490D] hover:bg-[#F6E8D5]'
                      : 'border-[#D4D9E2] bg-white text-[#111418] hover:bg-[#F3F5F8]'
                  }`}
                >
                  <Save className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{hasUnsavedChanges ? 'Salvar' : 'Salvo'}</span>
                </button>

                <button
                  type="button"
                  disabled={exportingImage}
                  onClick={handleDownloadVoucherPng}
                  className="inline-flex h-9 whitespace-nowrap items-center justify-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
                >
                  <ImageDown className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{exportingImage ? 'Gerando' : 'Imagem'}</span>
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
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
