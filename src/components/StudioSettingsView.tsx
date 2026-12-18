import { useEffect, useMemo, useRef, useState } from 'react';
import { PaymentMethod, PixKeyType, StudioSettings, ThemeMode } from '../types';
import type { DbEmitente } from '../utils/starModulesApi';
import { type DbExportArtifact, downloadDbArtifact } from '../utils/starDbApi';
import {
  DEFAULT_STUDIO_SETTINGS,
  PAYMENT_METHOD_LABELS,
  PIX_KEY_TYPE_META,
  STUDIO_BANNER_PATH,
} from '../data/defaults';
import { formatPhoneBR } from '../utils/whatsapp';
import {
  buildPixCopyPastePayload,
  compressLogoFile,
  generatePixQrDataUrl,
} from '../utils/pix';
import {
  formatCep,
  formatCnpj,
  formatEmitterAddress,
  formatPixKeyInput,
  inferPixKeyType,
  isValidCnpj,
  lookupViaCep,
  validatePixKey,
} from '../utils/brazil';
import {
  AppIconBg,
  AppIconBundle,
  AppIconFit,
  buildAppIconBundle,
  clearIconServiceWorkerCaches,
  compressAppIconFile,
  isLikelyImageFile,
  resetAppIconOnServer,
  syncDocumentAppIcons,
  uploadAppIconToServer,
} from '../utils/appIcon';
import { BrandMark } from './BrandMark';
import { MapLinkPreview } from './MapLinkPreview';
import { PWAInstallButton } from './PWAInstallButton';
import { DatabaseBackupPanel } from './DatabaseBackupPanel';
import {
  AlertCircle,
  Banknote,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  Mail,
  Monitor,
  Moon,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Smartphone,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';

interface StudioSettingsViewProps {
  isAdmin?: boolean;
  canCreateEdit?: boolean;
  canExportSql?: boolean;
  settings: StudioSettings;
  dbEmitente?: DbEmitente | null;
  themeMode: ThemeMode;
  appIconSyncedOnServer?: boolean;
  onAppIconServerSync?: (version: number | undefined, synced: boolean) => void;
  onThemeModeChange: (mode: ThemeMode) => void;
  onChange: (patch: Partial<StudioSettings>) => void;
  onSaveEmitenteToDb?: (payload: Omit<DbEmitente, 'id'>) => Promise<DbEmitente>;
  onReloadEmitenteFromDb?: () => Promise<void>;
  onExportBackup: () => void;
  onImportBackup: (jsonText: string) => void;
  onNotify?: (message: string, isError?: boolean) => void;
}

type SettingsSectionKey =
  | 'emitente'
  | 'pagamento'
  | 'encerramento'
  | 'aparencia'
  | 'backup';

const PIX_TYPES_ORDER: PixKeyType[] = ['cnpj', 'cpf', 'celular', 'email', 'aleatoria'];

const PAYMENT_METHOD_CARDS: {
  id: PaymentMethod;
  label: string;
  sublabel: string;
  Icon: typeof QrCode;
}[] = [
  { id: 'pix', label: 'Pix', sublabel: 'Instantâneo / QR Code', Icon: QrCode },
  { id: 'credito', label: 'Cartão de crédito', sublabel: 'À vista ou parcelado', Icon: CreditCard },
  { id: 'debito', label: 'Cartão de débito', sublabel: 'Pagamento na hora', Icon: CreditCard },
  { id: 'dinheiro', label: 'Dinheiro', sublabel: 'Espécie no balcão', Icon: Banknote },
];

interface SettingsAccordionHeaderProps {
  number: string;
  title: string;
  summary: string;
  isOpen: boolean;
  onToggle: () => void;
}

function SettingsAccordionHeader({
  number,
  title,
  summary,
  isOpen,
  onToggle,
}: SettingsAccordionHeaderProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[#FAFBFD] sm:px-6"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-xs font-semibold text-[#9A5B13] tabular-nums">
            {number}
          </span>
          <h2 className="truncate font-display text-sm font-bold text-[#111418]">{title}</h2>
        </div>
        {!isOpen && summary && (
          <p className="mt-0.5 truncate text-xs text-[#6E7785]">{summary}</p>
        )}
      </div>
      <ChevronDown
        className={`h-4 w-4 shrink-0 text-[#6E7785] transition-transform duration-200 ${
          isOpen ? 'rotate-180' : ''
        }`}
        aria-hidden="true"
      />
    </button>
  );
}

async function copyStringSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    return true;
  } catch {
    return false;
  }
}

export function StudioSettingsView({
  isAdmin = false,
  canCreateEdit = true,
  canExportSql = true,
  settings,
  dbEmitente,
  themeMode,
  appIconSyncedOnServer = false,
  onAppIconServerSync,
  onThemeModeChange,
  onChange,
  onSaveEmitenteToDb,
  onReloadEmitenteFromDb,
  onExportBackup,
  onImportBackup,
  onNotify,
}: StudioSettingsViewProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingAppIcon, setUploadingAppIcon] = useState(false);
  const [savingEmitente, setSavingEmitente] = useState(false);
  const [reloadingEmitente, setReloadingEmitente] = useState(false);
  const [loadingCep, setLoadingCep] = useState(false);
  const [cepStatus, setCepStatus] = useState<{ kind: 'idle' | 'ok' | 'error'; text: string }>({
    kind: 'idle',
    text: '',
  });
  const [rawAppIconSrc, setRawAppIconSrc] = useState<string>('');
  const [iconFit, setIconFit] = useState<AppIconFit>('cover');
  const [iconBg, setIconBg] = useState<AppIconBg>('#111418');
  const [qrPreviewAmount, setQrPreviewAmount] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const [openSections, setOpenSections] = useState<Record<SettingsSectionKey, boolean>>({
    emitente: true,
    pagamento: false,
    encerramento: false,
    aparencia: false,
    backup: false,
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const appIconInputRef = useRef<HTMLInputElement | null>(null);
  const addressNumberRef = useRef<HTMLInputElement | null>(null);
  const lastQueriedCepRef = useRef<string>('');

  const allOpen = Object.values(openSections).every(Boolean);
  const toggleSection = (key: SettingsSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const toggleAllSections = () => {
    const next = !allOpen;
    setOpenSections({
      emitente: next,
      pagamento: next,
      encerramento: next,
      aparencia: next,
      backup: next,
    });
  };

  const acceptedMethods = useMemo<PaymentMethod[]>(
    () =>
      Array.isArray(settings.acceptedPaymentMethods) && settings.acceptedPaymentMethods.length > 0
        ? settings.acceptedPaymentMethods
        : DEFAULT_STUDIO_SETTINGS.acceptedPaymentMethods,
    [settings.acceptedPaymentMethods]
  );

  const activePixType: PixKeyType = useMemo(
    () => settings.pixKeyType || inferPixKeyType(settings.pixKey || ''),
    [settings.pixKeyType, settings.pixKey]
  );

  const cnpjDigits = (settings.studioCnpj || '').replace(/\D/g, '');
  const cnpjCheck = useMemo(() => {
    if (!cnpjDigits) return 'empty' as const;
    if (cnpjDigits.length < 14) return 'incomplete' as const;
    return isValidCnpj(cnpjDigits) ? ('valid' as const) : ('invalid' as const);
  }, [cnpjDigits]);

  const pixValidation = useMemo(
    () => validatePixKey(settings.pixKey || '', activePixType),
    [settings.pixKey, activePixType]
  );

  const parsedQrAmount = useMemo(() => {
    const cleaned = qrPreviewAmount.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }, [qrPreviewAmount]);

  const pixPayload = useMemo(() => {
    if (pixValidation.status !== 'valid') return '';
    return buildPixCopyPastePayload({
      pixKey: settings.pixKey,
      pixKeyType: activePixType,
      merchantName: settings.studioName || 'STAR STUDIO CAR',
      merchantCity: settings.pixCity || settings.addressCity || 'BRASIL',
      amount: parsedQrAmount,
      txId: 'STARSTUDIO',
    });
  }, [
    pixValidation.status,
    settings.pixKey,
    activePixType,
    settings.studioName,
    settings.pixCity,
    settings.addressCity,
    parsedQrAmount,
  ]);

  useEffect(() => {
    let active = true;
    if (!pixPayload) {
      setQrDataUrl('');
      return;
    }
    generatePixQrDataUrl(pixPayload, 220)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [pixPayload]);

  const formattedAddress = useMemo(() => formatEmitterAddress(settings), [settings]);

  const emitterEmailValid = useMemo(() => {
    const email = (settings.studioEmail || '').trim();
    if (!email) return true;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  }, [settings.studioEmail]);

  const emitentePayload = useMemo<Omit<DbEmitente, 'id'>>(
    () => ({
      nome: (settings.studioLegalName || '').trim(),
      nome_fantasia: (settings.studioName || '').trim(),
      cnpj: (settings.studioCnpj || '').trim(),
      ie: (settings.studioIe || '').trim(),
      rua: (settings.addressStreet || '').trim(),
      numero: (settings.addressNumber || '').trim(),
      complemento: (settings.addressComplement || '').trim(),
      bairro: (settings.addressNeighborhood || '').trim(),
      cidade: (settings.addressCity || '').trim(),
      uf: (settings.addressState || '').trim().toUpperCase().slice(0, 2),
      cep: (settings.addressCep || '').trim(),
      telefone: (settings.studioPhone || '').trim(),
      whatsapp: (settings.studioWhatsapp || '').trim(),
      email: (settings.studioEmail || '').trim(),
      url_logo: (settings.studioUrlLogo || '').trim(),
      instagram: (settings.studioInstagram || '').trim(),
      facebook: (settings.studioFacebook || '').trim(),
      youtube: (settings.studioYoutube || '').trim(),
      website: (settings.studioWebsite || '').trim(),
      google_business: (settings.studioGoogleBusiness || '').trim(),
      responsavel: (settings.attendantName || '').trim(),
      maps_url: (settings.mapsUrl || '').trim(),
    }),
    [settings]
  );

  const hasEmitterDbChanges = useMemo(() => {
    if (!dbEmitente) return false;
    return (
      emitentePayload.nome !== (dbEmitente.nome || '').trim() ||
      emitentePayload.nome_fantasia !== (dbEmitente.nome_fantasia || '').trim() ||
      emitentePayload.cnpj !== (dbEmitente.cnpj || '').trim() ||
      emitentePayload.ie !== (dbEmitente.ie || '').trim() ||
      emitentePayload.rua !== (dbEmitente.rua || '').trim() ||
      emitentePayload.numero !== (dbEmitente.numero || '').trim() ||
      emitentePayload.complemento !== (dbEmitente.complemento || '').trim() ||
      emitentePayload.bairro !== (dbEmitente.bairro || '').trim() ||
      emitentePayload.cidade !== (dbEmitente.cidade || '').trim() ||
      emitentePayload.uf !== (dbEmitente.uf || '').trim() ||
      emitentePayload.cep !== (dbEmitente.cep || '').trim() ||
      emitentePayload.telefone !== (dbEmitente.telefone || '').trim() ||
      emitentePayload.whatsapp !== (dbEmitente.whatsapp || '').trim() ||
      emitentePayload.email !== (dbEmitente.email || '').trim() ||
      emitentePayload.instagram !== (dbEmitente.instagram || '').trim() ||
      emitentePayload.facebook !== (dbEmitente.facebook || '').trim() ||
      emitentePayload.youtube !== (dbEmitente.youtube || '').trim() ||
      emitentePayload.website !== (dbEmitente.website || '').trim() ||
      emitentePayload.google_business !== (dbEmitente.google_business || '').trim() ||
      emitentePayload.responsavel !== (dbEmitente.responsavel || '').trim() ||
      emitentePayload.maps_url !== (dbEmitente.maps_url || '').trim()
    );
  }, [dbEmitente, emitentePayload]);

  const handleSaveEmitente = async () => {
    if (!onSaveEmitenteToDb) return;
    if (!emitentePayload.nome_fantasia) {
      onNotify?.('Informe o Nome Fantasia do emitente.', true);
      return;
    }
    if (!emitterEmailValid) {
      onNotify?.('Informe um e-mail comercial válido.', true);
      return;
    }
    setSavingEmitente(true);
    try {
      await onSaveEmitenteToDb(emitentePayload);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Não foi possível salvar os dados do emitente.',
        true
      );
    } finally {
      setSavingEmitente(false);
    }
  };

  const handleReloadEmitente = async () => {
    if (!onReloadEmitenteFromDb) return;
    setReloadingEmitente(true);
    try {
      await onReloadEmitenteFromDb();
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Não foi possível recarregar os dados do banco.',
        true
      );
    } finally {
      setReloadingEmitente(false);
    }
  };

  const shortAppLabel =
    settings.studioName.trim().length > 12
      ? 'Star Studio'
      : settings.studioName.trim() || 'Star Studio';

  const handleLookupCep = async (cepValue: string, showToastFeedback = true) => {
    const digits = cepValue.replace(/\D/g, '');
    if (digits.length !== 8) {
      if (showToastFeedback) {
        setCepStatus({ kind: 'error', text: 'Digite os 8 números do CEP.' });
      }
      return;
    }
    lastQueriedCepRef.current = digits;
    setLoadingCep(true);
    setCepStatus({ kind: 'idle', text: '' });
    try {
      const found = await lookupViaCep(digits);
      if (!found) {
        setCepStatus({ kind: 'error', text: 'CEP não encontrado no ViaCEP.' });
        if (showToastFeedback) onNotify?.('CEP não encontrado.', true);
        return;
      }
      const patch: Partial<StudioSettings> = {
        addressCep: found.cep,
        addressStreet: found.street || settings.addressStreet,
        addressNeighborhood: found.neighborhood || settings.addressNeighborhood,
        addressCity: found.city || settings.addressCity,
        addressState: found.state || settings.addressState,
      };
      if (found.complement && !settings.addressComplement) {
        patch.addressComplement = found.complement;
      }
      if (found.city && (!settings.pixCity.trim() || settings.pixCity.trim().toUpperCase() === 'BRASIL')) {
        patch.pixCity = found.city.toUpperCase().slice(0, 15);
      }
      onChange(patch);
      setCepStatus({
        kind: 'ok',
        text: `${found.city}/${found.state} preenchido pelo ViaCEP`,
      });
      if (showToastFeedback) {
        onNotify?.('Endereço preenchido via CEP');
      }
      window.setTimeout(() => {
        addressNumberRef.current?.focus();
      }, 60);
    } catch {
      setCepStatus({ kind: 'error', text: 'Não foi possível consultar o ViaCEP agora.' });
      if (showToastFeedback) onNotify?.('Falha ao consultar o ViaCEP.', true);
    } finally {
      setLoadingCep(false);
    }
  };

  const handleCepChange = (raw: string) => {
    const formatted = formatCep(raw);
    onChange({ addressCep: formatted });
    const digits = formatted.replace(/\D/g, '');
    if (digits.length < 8) {
      lastQueriedCepRef.current = '';
      if (cepStatus.kind !== 'idle') setCepStatus({ kind: 'idle', text: '' });
      return;
    }
    if (digits.length === 8 && digits !== lastQueriedCepRef.current) {
      void handleLookupCep(formatted, true);
    }
  };

  const togglePaymentMethod = (method: PaymentMethod) => {
    const exists = acceptedMethods.includes(method);
    if (exists && acceptedMethods.length === 1) {
      onNotify?.('Mantenha pelo menos uma forma de pagamento ativa.', true);
      return;
    }
    const next = exists
      ? acceptedMethods.filter((m) => m !== method)
      : [...acceptedMethods, method];
    onChange({ acceptedPaymentMethods: next });
  };

  const handleSelectPixType = (nextType: PixKeyType) => {
    if (nextType === activePixType) return;
    const reformatted = settings.pixKey ? formatPixKeyInput(settings.pixKey, nextType) : '';
    onChange({ pixKeyType: nextType, pixKey: reformatted });
  };

  const handleDownloadPixQr = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `qrcode-pix-${(settings.studioName || 'star-studio')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onNotify?.('QR Code Pix baixado em PNG');
  };

  const persistIconBundle = async (bundle: AppIconBundle, successMessage: string) => {
    onChange({ appIconDataUrl: bundle.icon192 });
    const uploaded = await uploadAppIconToServer(bundle, settings.studioName);
    await clearIconServiceWorkerCaches();
    if (uploaded.ok) {
      syncDocumentAppIcons(bundle.icon192, {
        manifestVersion: uploaded.version,
        appleDataUrl: bundle.icon180,
      });
      onAppIconServerSync?.(uploaded.version, true);
      onNotify?.(successMessage);
    } else {
      syncDocumentAppIcons(bundle.icon192, { appleDataUrl: bundle.icon180 });
      onAppIconServerSync?.(undefined, false);
      onNotify?.('Ícone salvo neste aparelho (sem conexão com o servidor).');
    }
  };

  const handleAppIconChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isLikelyImageFile(file)) {
      onNotify?.('Selecione uma imagem (PNG, JPG, WebP ou SVG).', true);
      return;
    }
    setUploadingAppIcon(true);
    try {
      const { rawDataUrl, bundle } = await compressAppIconFile(file, {
        fit: iconFit,
        bg: iconBg,
      });
      setRawAppIconSrc(rawDataUrl);
      await persistIconBundle(bundle, 'Ícone do aplicativo salvo! Recrie o atalho no celular.');
    } catch {
      onNotify?.('Não foi possível processar esta imagem de ícone.', true);
    } finally {
      setUploadingAppIcon(false);
    }
  };

  const handleReprocessAppIcon = async (nextFit: AppIconFit, nextBg: AppIconBg) => {
    setIconFit(nextFit);
    setIconBg(nextBg);
    const source = rawAppIconSrc || settings.appIconDataUrl || settings.logoDataUrl;
    if (!source || !settings.appIconDataUrl) return;
    setUploadingAppIcon(true);
    try {
      const bundle = await buildAppIconBundle(source, {
        fit: nextFit,
        bg: nextBg,
      });
      await persistIconBundle(bundle, 'Enquadramento do ícone salvo');
    } catch {
      onNotify?.('Não foi possível reajustar o ícone.', true);
    } finally {
      setUploadingAppIcon(false);
    }
  };

  const handleUseLogoAsAppIcon = async () => {
    if (!settings.logoDataUrl) return;
    setUploadingAppIcon(true);
    try {
      const bundle = await buildAppIconBundle(settings.logoDataUrl, {
        fit: 'contain',
        bg: iconBg,
      });
      setIconFit('contain');
      setRawAppIconSrc(settings.logoDataUrl);
      await persistIconBundle(bundle, 'Logotipo salvo como ícone do celular!');
    } catch {
      onNotify?.('Não foi possível gerar o ícone a partir do logotipo.', true);
    } finally {
      setUploadingAppIcon(false);
    }
  };

  const handleRemoveAppIcon = async () => {
    setUploadingAppIcon(true);
    try {
      setRawAppIconSrc('');
      onChange({ appIconDataUrl: '' });
      const res = await resetAppIconOnServer();
      await clearIconServiceWorkerCaches();
      onAppIconServerSync?.(res.version, false);
      onNotify?.('Ícone padrão restaurado');
    } finally {
      setUploadingAppIcon(false);
    }
  };

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isLikelyImageFile(file)) {
      onNotify?.('Selecione um arquivo de imagem (PNG, JPG, WebP ou SVG).', true);
      return;
    }
    setUploadingLogo(true);
    try {
      const dataUrl = await compressLogoFile(file, 512);
      onChange({ logoDataUrl: dataUrl });
      if (!settings.appIconDataUrl) {
        try {
          const bundle = await buildAppIconBundle(dataUrl, { fit: 'contain', bg: '#111418' });
          const uploaded = await uploadAppIconToServer(bundle, settings.studioName);
          await clearIconServiceWorkerCaches();
          if (uploaded.ok) {
            onAppIconServerSync?.(uploaded.version, true);
          }
        } catch {
          // Non-blocking fallback
        }
      }
      onNotify?.('Logotipo atualizado com sucesso');
    } catch {
      onNotify?.('Não foi possível carregar este logotipo.', true);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportBackup(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Collapsed summaries
  const emitterSummary = [
    settings.studioName || 'STAR STUDIO CAR',
    settings.studioCnpj ? `CNPJ ${settings.studioCnpj}` : '',
    settings.studioWhatsapp || settings.studioPhone || '',
    settings.studioEmail || '',
    settings.addressCity && settings.addressState
      ? `${settings.addressCity}/${settings.addressState}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const paymentSummary = [
    acceptedMethods.map((m) => PAYMENT_METHOD_LABELS[m]).join(', '),
    pixValidation.status === 'valid'
      ? `Pix ${PIX_KEY_TYPE_META[activePixType].label} verificado`
      : settings.pixKey.trim()
        ? 'Pix pendente de verificação'
        : 'Pix não configurado',
    `até ${settings.defaultInstallments}x`,
  ].join(' · ');

  const themeSummary =
    themeMode === 'dark'
      ? 'Modo noturno ativado'
      : themeMode === 'system'
        ? 'Automático (padrão do aparelho)'
        : 'Modo claro ativado';

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Configurações do estúdio
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Dados do emitente alinhados ao banco de dados (usados na impressão, PNG e WhatsApp),
            formas de pagamento, Pix e preferências do app.
          </p>
        </div>
        <button
          type="button"
          onClick={toggleAllSections}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#F3F5F8] hover:text-[#111418] whitespace-nowrap"
        >
          {allOpen ? 'Recolher todos' : 'Abrir todos'}
        </button>
      </div>

      {/* Live Emitter Header Preview Banner */}
      <div className="relative overflow-hidden rounded-xl border border-[#E3E6EC] bg-[#111418]">
        <div className="relative min-h-[164px]">
          {!imgFailed ? (
            <img
              src={STUDIO_BANNER_PATH}
              alt={`Estúdio automotivo ${settings.studioName}`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center opacity-60"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#171B22] via-[#111418] to-[#2B2115]" />
          )}
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#111418]/95 via-[#111418]/60 to-[#111418]/30"
            aria-hidden="true"
          />
          <div className="relative flex min-h-[164px] flex-wrap items-end justify-between gap-3 p-5 text-white">
            <div className="flex min-w-0 items-center gap-3.5">
              <BrandMark
                src={settings.logoDataUrl || settings.appIconDataUrl}
                alt={`Logotipo ${settings.studioName || 'STAR STUDIO CAR'}`}
                className="h-14 w-14 shrink-0"
              />
              <div className="min-w-0 space-y-0.5">
                <p className="truncate font-display text-xl font-bold tracking-tight">
                  {settings.studioName || 'STAR STUDIO CAR'}
                </p>
                {settings.studioLegalName?.trim() &&
                  settings.studioLegalName.trim().toUpperCase() !==
                    (settings.studioName || '').trim().toUpperCase() && (
                    <p className="truncate text-[11px] font-medium text-[#F0C185]">
                      {settings.studioLegalName.trim()}
                    </p>
                  )}
                <p className="truncate text-xs text-white/85 tabular-nums">
                  {[
                    settings.studioCnpj ? `CNPJ ${settings.studioCnpj}` : '',
                    settings.studioIe ? `IE ${settings.studioIe}` : '',
                    `Resp.: ${settings.attendantName || 'Luis'}`,
                    settings.studioWhatsapp ? `WhatsApp ${settings.studioWhatsapp}` : '',
                    settings.studioPhone && settings.studioPhone !== settings.studioWhatsapp
                      ? `Tel. ${settings.studioPhone}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {formattedAddress && (
                  <p className="truncate text-[11px] text-white/75">{formattedAddress}</p>
                )}
                {(settings.studioEmail || settings.studioInstagram || settings.studioWebsite) && (
                  <p className="truncate text-[11px] text-white/65">
                    {[
                      settings.studioEmail || '',
                      settings.studioInstagram ? `IG ${settings.studioInstagram}` : '',
                      settings.studioWebsite || '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>
            {/^https?:\/\//i.test(settings.mapsUrl.trim()) && (
              <a
                href={settings.mapsUrl.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-xs transition-colors hover:bg-white/25"
              >
                Abrir localização
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>

      {/* 01. EMITENTE */}
      <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <SettingsAccordionHeader
          number="01."
          title="Emitente"
          summary={emitterSummary}
          isOpen={openSections.emitente}
          onToggle={() => toggleSection('emitente')}
        />

        {openSections.emitente && (
          <div className="divide-y divide-[#ECEFF3] border-t border-[#ECEFF3]">
            {/* Barra de sincronização com o banco de dados */}
            {onSaveEmitenteToDb && (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAFBFD] px-5 py-3 sm:px-6">
                <div className="flex items-center gap-2 text-xs">
                  <Database className="h-4 w-4 shrink-0 text-[#9A5B13]" aria-hidden="true" />
                  {!canCreateEdit ? (
                    <span className="font-medium text-[#6E7785]">
                      Modo visualização — apenas usuários com permissão de edição alteram os dados
                    </span>
                  ) : hasEmitterDbChanges ? (
                    <span className="font-medium text-[#9A5B13]">
                      Alterações pendentes — salve para atualizar o banco de dados
                    </span>
                  ) : (
                    <span className="text-[#0E7A46] font-medium">
                      Campos alinhados e salvos no banco de dados
                    </span>
                  )}
                </div>
                {canCreateEdit && (
                  <div className="flex flex-wrap items-center gap-2">
                    {onReloadEmitenteFromDb && (
                      <button
                        type="button"
                        disabled={reloadingEmitente || savingEmitente}
                        onClick={() => void handleReloadEmitente()}
                        className="inline-flex h-8 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#F3F5F8] hover:text-[#111418] disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${reloadingEmitente ? 'animate-spin' : ''}`}
                        />
                        Recarregar
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingEmitente || reloadingEmitente}
                      onClick={() => void handleSaveEmitente()}
                      className={`inline-flex h-8 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
                        hasEmitterDbChanges
                          ? 'bg-[#9A5B13] hover:bg-[#7F490D]'
                          : 'bg-[#111418] hover:bg-[#232932]'
                      }`}
                    >
                      {savingEmitente ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      {savingEmitente ? 'Salvando...' : 'Salvar emitente'}
                    </button>
                  </div>
                )}
              </div>
            )}

            <fieldset disabled={!canCreateEdit} className="m-0 min-w-0 divide-y divide-[#ECEFF3] border-0 p-0">
            {/* Identificação fiscal, contato e responsável */}
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-[#9A5B13]" aria-hidden="true" />
                <div>
                  <h3 className="text-xs font-semibold text-[#111418]">
                    Identificação da empresa e contato
                  </h3>
                  <p className="text-[11px] text-[#6E7785]">
                    Dados cadastrais do emitente usados na OS impressa, orçamento e imagem PNG.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="studio-name"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Nome fantasia
                  </label>
                  <input
                    id="studio-name"
                    type="text"
                    value={settings.studioName}
                    onChange={(e) => onChange({ studioName: e.target.value })}
                    placeholder="STAR STUDIO CAR"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="studio-legal-name"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Razão social / Nome empresarial
                  </label>
                  <input
                    id="studio-legal-name"
                    type="text"
                    value={settings.studioLegalName || ''}
                    onChange={(e) => onChange({ studioLegalName: e.target.value })}
                    placeholder="Razão social conforme CNPJ"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor="studio-cnpj" className="text-xs font-medium text-[#525B67]">
                      CNPJ
                    </label>
                    {cnpjCheck === 'valid' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0E7A46]">
                        <CheckCircle2 className="h-3 w-3" />
                        Válido
                      </span>
                    )}
                    {cnpjCheck === 'invalid' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B91C1C]">
                        <AlertCircle className="h-3 w-3" />
                        CNPJ inválido
                      </span>
                    )}
                  </div>
                  <input
                    id="studio-cnpj"
                    type="text"
                    inputMode="numeric"
                    value={settings.studioCnpj || ''}
                    onChange={(e) => onChange({ studioCnpj: formatCnpj(e.target.value) })}
                    placeholder="00.000.000/0000-00"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="studio-ie"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Inscrição Estadual (IE)
                  </label>
                  <input
                    id="studio-ie"
                    type="text"
                    value={settings.studioIe || ''}
                    onChange={(e) => onChange({ studioIe: e.target.value })}
                    placeholder="Opcional ou Isento"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="studio-phone"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Telefone comercial
                  </label>
                  <input
                    id="studio-phone"
                    type="tel"
                    value={settings.studioPhone || ''}
                    onChange={(e) => onChange({ studioPhone: formatPhoneBR(e.target.value) })}
                    placeholder="(11) 90000-0000"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="studio-whatsapp"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    WhatsApp
                  </label>
                  <input
                    id="studio-whatsapp"
                    type="tel"
                    value={settings.studioWhatsapp || ''}
                    onChange={(e) => onChange({ studioWhatsapp: formatPhoneBR(e.target.value) })}
                    placeholder="(11) 90000-0000"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor="studio-email" className="text-xs font-medium text-[#525B67]">
                      E-mail
                    </label>
                    {!emitterEmailValid && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B91C1C]">
                        <AlertCircle className="h-3 w-3" />
                        E-mail inválido
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
                    <input
                      id="studio-email"
                      type="email"
                      value={settings.studioEmail || ''}
                      onChange={(e) => onChange({ studioEmail: e.target.value })}
                      placeholder="contato@empresa.com.br"
                      className={`h-10 w-full rounded-lg border bg-[#FAFBFD] pr-3 pl-9 text-sm text-[#111418] focus:bg-white focus:outline-none ${
                        emitterEmailValid
                          ? 'border-[#D4D9E2] focus:border-[#9A5B13]'
                          : 'border-[#DC2626] focus:border-[#DC2626]'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="attendant-name"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Responsável / atendente
                  </label>
                  <input
                    id="attendant-name"
                    type="text"
                    value={settings.attendantName}
                    onChange={(e) => onChange({ attendantName: e.target.value })}
                    placeholder="Ex.: Luis"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Endereço com ViaCEP */}
              <div className="space-y-3 border-t border-[#ECEFF3] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#111418]">Endereço (ViaCEP)</p>
                  {cepStatus.kind === 'ok' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0E7A46]">
                      <CheckCircle2 className="h-3 w-3" />
                      {cepStatus.text}
                    </span>
                  )}
                  {cepStatus.kind === 'error' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B91C1C]">
                      <AlertCircle className="h-3 w-3" />
                      {cepStatus.text}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="address-cep"
                      className="mb-1.5 block text-xs font-medium text-[#525B67]"
                    >
                      CEP
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        id="address-cep"
                        type="text"
                        inputMode="numeric"
                        value={settings.addressCep || ''}
                        onChange={(e) => handleCepChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleLookupCep(settings.addressCep || '', true);
                          }
                        }}
                        placeholder="00000-000"
                        className="h-10 min-w-0 flex-1 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-sm text-[#111418] tabular-nums focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={loadingCep}
                        onClick={() => void handleLookupCep(settings.addressCep || '', true)}
                        title="Buscar endereço pelo CEP"
                        aria-label="Buscar endereço pelo CEP"
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#D4D9E2] bg-white text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
                      >
                        {loadingCep ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[#9A5B13]" />
                        ) : (
                          <Search className="h-4 w-4 text-[#9A5B13]" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor="address-street"
                      className="mb-1.5 block text-xs font-medium text-[#525B67]"
                    >
                      Logradouro / rua
                    </label>
                    <input
                      id="address-street"
                      type="text"
                      value={settings.addressStreet || ''}
                      onChange={(e) => onChange({ addressStreet: e.target.value })}
                      placeholder="Rua, avenida..."
                      className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-1">
                    <label
                      htmlFor="address-number"
                      className="mb-1.5 block text-xs font-medium text-[#525B67]"
                    >
                      Número
                    </label>
                    <input
                      ref={addressNumberRef}
                      id="address-number"
                      type="text"
                      value={settings.addressNumber || ''}
                      onChange={(e) => onChange({ addressNumber: e.target.value })}
                      placeholder="S/N"
                      className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="address-complement"
                      className="mb-1.5 block text-xs font-medium text-[#525B67]"
                    >
                      Complemento
                    </label>
                    <input
                      id="address-complement"
                      type="text"
                      value={settings.addressComplement || ''}
                      onChange={(e) => onChange({ addressComplement: e.target.value })}
                      placeholder="Sala, galpão..."
                      className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="address-neighborhood"
                      className="mb-1.5 block text-xs font-medium text-[#525B67]"
                    >
                      Bairro
                    </label>
                    <input
                      id="address-neighborhood"
                      type="text"
                      value={settings.addressNeighborhood || ''}
                      onChange={(e) => onChange({ addressNeighborhood: e.target.value })}
                      placeholder="Bairro"
                      className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                    <div className="col-span-2">
                      <label
                        htmlFor="address-city"
                        className="mb-1.5 block text-xs font-medium text-[#525B67]"
                      >
                        Cidade
                      </label>
                      <input
                        id="address-city"
                        type="text"
                        value={settings.addressCity || ''}
                        onChange={(e) => onChange({ addressCity: e.target.value })}
                        placeholder="Cidade"
                        className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="col-span-1">
                      <label
                        htmlFor="address-state"
                        className="mb-1.5 block text-xs font-medium text-[#525B67]"
                      >
                        UF
                      </label>
                      <input
                        id="address-state"
                        type="text"
                        maxLength={2}
                        value={settings.addressState || ''}
                        onChange={(e) =>
                          onChange({
                            addressState: e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase(),
                          })
                        }
                        placeholder="SP"
                        className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-2 text-center font-mono text-sm uppercase text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="maps-url"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Link do Google Maps (enviado no WhatsApp e na OS)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="maps-url"
                      type="url"
                      value={settings.mapsUrl}
                      onChange={(e) => onChange({ mapsUrl: e.target.value })}
                      placeholder="https://maps.app.goo.gl/..."
                      className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                    />
                    {settings.mapsUrl.trim() && (
                      <a
                        href={
                          /^https?:\/\//i.test(settings.mapsUrl.trim())
                            ? settings.mapsUrl.trim()
                            : '#'
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
                      >
                        Testar
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                  <MapLinkPreview
                    mapsUrl={settings.mapsUrl}
                    fallbackAddress={formattedAddress}
                  />
                </div>
              </div>
            </div>

            {/* Redes sociais e canais digitais */}
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-[#9A5B13]" aria-hidden="true" />
                <div>
                  <h3 className="text-xs font-semibold text-[#111418]">
                    Redes sociais e canais digitais
                  </h3>
                  <p className="text-[11px] text-[#6E7785]">
                    Perfis oficiais e endereço web registrados no cadastro do emitente.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="studio-instagram"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Instagram
                  </label>
                  <input
                    id="studio-instagram"
                    type="text"
                    value={settings.studioInstagram || ''}
                    onChange={(e) => onChange({ studioInstagram: e.target.value })}
                    placeholder="@starstudiocar"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="studio-facebook"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Facebook
                  </label>
                  <input
                    id="studio-facebook"
                    type="text"
                    value={settings.studioFacebook || ''}
                    onChange={(e) => onChange({ studioFacebook: e.target.value })}
                    placeholder="@starstudiocar"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="studio-website"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Website
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="studio-website"
                      type="url"
                      value={settings.studioWebsite || ''}
                      onChange={(e) => onChange({ studioWebsite: e.target.value })}
                      placeholder="https://..."
                      className="h-10 min-w-0 flex-1 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                    />
                    {/^https?:\/\//i.test((settings.studioWebsite || '').trim()) && (
                      <a
                        href={(settings.studioWebsite || '').trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 whitespace-nowrap shrink-0 items-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
                      >
                        Abrir
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="studio-youtube"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    YouTube
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="studio-youtube"
                      type="url"
                      value={settings.studioYoutube || ''}
                      onChange={(e) => onChange({ studioYoutube: e.target.value })}
                      placeholder="https://youtube.com/@starstudiocar"
                      className="h-10 min-w-0 flex-1 rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 font-mono text-xs text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                    />
                    {/^https?:\/\//i.test((settings.studioYoutube || '').trim()) && (
                      <a
                        href={(settings.studioYoutube || '').trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 whitespace-nowrap shrink-0 items-center gap-1 rounded-lg border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
                      >
                        Abrir
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="studio-google-business"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Google Business / Avaliações
                  </label>
                  <input
                    id="studio-google-business"
                    type="text"
                    value={settings.studioGoogleBusiness || ''}
                    onChange={(e) => onChange({ studioGoogleBusiness: e.target.value })}
                    placeholder="https://maps.app.goo.gl/..."
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Logotipo do estúdio */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E3E6EC] bg-[#111418] p-1.5">
                  <BrandMark
                    src={settings.logoDataUrl}
                    alt={`Prévia do logotipo ${settings.studioName || 'STAR STUDIO CAR'}`}
                    className="h-full w-full"
                  />
                </div>
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-[#111418]">Logotipo do estúdio</p>
                  <p className="text-xs text-[#6E7785]">
                    PNG transparente, JPG, WebP ou SVG · Aplicado no menu, OS impressa e imagem
                    PNG.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLogoChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-[#9A5B13]" />
                  {uploadingLogo
                    ? 'Carregando...'
                    : settings.logoDataUrl
                      ? 'Trocar logotipo'
                      : 'Enviar logotipo'}
                </button>
                {settings.logoDataUrl && (
                  <button
                    type="button"
                    onClick={async () => {
                      onChange({ logoDataUrl: '' });
                      if (!settings.appIconDataUrl) {
                        const res = await resetAppIconOnServer();
                        await clearIconServiceWorkerCaches();
                        onAppIconServerSync?.(res.version, false);
                      }
                      onNotify?.('Logotipo removido (ícone padrão restaurado)');
                    }}
                    aria-label="Remover logotipo personalizado"
                    className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-white px-3 py-2 text-xs font-medium text-[#525B67] transition-colors hover:border-[#FCA5A5] hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover
                  </button>
                )}
              </div>
            </div>

            {/* Aplicativo e acesso Desktop (PWA) */}
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium text-[#111418]">
                    Aplicativo no Celular e Acesso Desktop
                  </h3>
                  <p className="mt-0.5 text-xs text-[#6E7785]">
                    Envie o ícone da tela inicial e instale no Android, iPhone ou computador (Windows/Mac) usando o mesmo banco de dados.
                  </p>
                </div>
                <PWAInstallButton
                  variant="settings"
                  studioName={settings.studioName}
                  logoDataUrl={settings.appIconDataUrl || settings.logoDataUrl}
                  onInstalled={() => onNotify?.('Aplicativo instalado com sucesso')}
                  onCopyLink={async (url) => {
                    const ok = await copyStringSafe(url);
                    onNotify?.(
                      ok
                        ? 'Link do aplicativo copiado'
                        : 'Não foi possível copiar o link automaticamente.',
                      !ok
                    );
                  }}
                />
              </div>

              <div className="space-y-3 rounded-xl border border-[#ECEFF3] bg-[#FAFBFD] p-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex flex-col items-center gap-1">
                      <div
                        className={`flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[18px] border border-[#DCE0E6] shadow-xs ${
                          settings.appIconDataUrl ? 'bg-[#111418]' : 'bg-[#111418] p-2'
                        }`}
                      >
                        {settings.appIconDataUrl ? (
                          <img
                            src={settings.appIconDataUrl}
                            alt={`Ícone do aplicativo ${settings.studioName || 'STAR STUDIO CAR'}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <BrandMark
                            src={settings.logoDataUrl}
                            alt={`Ícone padrão ${settings.studioName || 'STAR STUDIO CAR'}`}
                            className="h-full w-full"
                          />
                        )}
                      </div>
                      <span className="max-w-[72px] truncate text-[10px] font-medium text-[#525B67]">
                        {shortAppLabel}
                      </span>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <p className="inline-flex items-center gap-1.5 text-sm font-medium text-[#111418]">
                        <Smartphone className="h-3.5 w-3.5 text-[#9A5B13]" />
                        Ícone do atalho no celular
                      </p>
                      <p className="text-xs leading-relaxed text-[#6E7785]">
                        Imagem quadrada PNG, JPG ou WebP · Aplicada no atalho do Android, iPhone e
                        aba do navegador.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={appIconInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleAppIconChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingAppIcon}
                      onClick={() => appIconInputRef.current?.click()}
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F3F5F8] disabled:opacity-50"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#9A5B13]" />
                      {uploadingAppIcon
                        ? 'Salvando...'
                        : settings.appIconDataUrl
                          ? 'Trocar ícone'
                          : 'Enviar ícone'}
                    </button>
                    {settings.logoDataUrl && (
                      <button
                        type="button"
                        disabled={uploadingAppIcon}
                        onClick={handleUseLogoAsAppIcon}
                        className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-white px-3 py-2 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#F3F5F8] hover:text-[#111418] disabled:opacity-50"
                      >
                        Usar logotipo
                      </button>
                    )}
                    {settings.appIconDataUrl && (
                      <button
                        type="button"
                        disabled={uploadingAppIcon}
                        onClick={handleRemoveAppIcon}
                        aria-label="Remover ícone personalizado do celular"
                        className="inline-flex whitespace-nowrap shrink-0 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-white px-3 py-2 text-xs font-medium text-[#525B67] transition-colors hover:border-[#FCA5A5] hover:bg-[#FEE2E2] hover:text-[#B91C1C] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remover
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF3] pt-3">
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#525B67]">
                    <div className="inline-flex items-center gap-1 rounded-md bg-[#F0F2F5] p-0.5">
                      <button
                        type="button"
                        onClick={() => handleReprocessAppIcon('cover', iconBg)}
                        className={`rounded px-2 py-1 font-medium transition-colors ${
                          iconFit === 'cover'
                            ? 'bg-white text-[#111418] shadow-xs'
                            : 'text-[#525B67] hover:text-[#111418]'
                        }`}
                      >
                        Preencher
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReprocessAppIcon('contain', iconBg)}
                        className={`rounded px-2 py-1 font-medium transition-colors ${
                          iconFit === 'contain'
                            ? 'bg-white text-[#111418] shadow-xs'
                            : 'text-[#525B67] hover:text-[#111418]'
                        }`}
                      >
                        Com margem
                      </button>
                    </div>

                    {iconFit === 'contain' && (
                      <div className="inline-flex items-center gap-1 rounded-md bg-[#F0F2F5] p-0.5">
                        <button
                          type="button"
                          onClick={() => handleReprocessAppIcon(iconFit, '#111418')}
                          className={`rounded px-2 py-1 font-medium transition-colors ${
                            iconBg === '#111418'
                              ? 'bg-white text-[#111418] shadow-xs'
                              : 'text-[#525B67] hover:text-[#111418]'
                          }`}
                        >
                          Fundo escuro
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReprocessAppIcon(iconFit, '#FFFFFF')}
                          className={`rounded px-2 py-1 font-medium transition-colors ${
                            iconBg === '#FFFFFF'
                              ? 'bg-white text-[#111418] shadow-xs'
                              : 'text-[#525B67] hover:text-[#111418]'
                          }`}
                        >
                          Fundo branco
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="text-[11px] text-[#6E7785]">
                    {settings.appIconDataUrl && appIconSyncedOnServer
                      ? 'Ícone salvo no manifesto do app. Atualize a página, apague o atalho antigo no celular e crie novamente.'
                      : 'Depois de enviar, atualize a página, apague o atalho antigo no celular e crie novamente.'}
                  </p>
                </div>
              </div>
            </div>
            </fieldset>
          </div>
        )}
      </section>

      {/* 02. ÁREA DE PAGAMENTO */}
      <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <SettingsAccordionHeader
          number="02."
          title="Área de pagamento"
          summary={paymentSummary}
          isOpen={openSections.pagamento}
          onToggle={() => toggleSection('pagamento')}
        />

        {openSections.pagamento && (
          <fieldset
            disabled={!canCreateEdit}
            className="m-0 min-w-0 divide-y divide-[#ECEFF3] border-t border-[#ECEFF3] p-0"
          >
            {/* Formas de pagamento */}
            <div className="space-y-3 p-5 sm:p-6">
              <div>
                <h3 className="text-xs font-semibold text-[#111418]">
                  Formas de pagamento aceitas
                </h3>
                <p className="mt-0.5 text-[11px] text-[#6E7785]">
                  Selecione os meios aceitos pelo estúdio para referência na OS e nos orçamentos.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {PAYMENT_METHOD_CARDS.map(({ id, label, sublabel, Icon }) => {
                  const selected = acceptedMethods.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => togglePaymentMethod(id)}
                      className={`relative flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[#0E7A46] bg-[#ECFDF5]/60 text-[#111418] dark:border-[#34D399]/60 dark:bg-[#0E7A46]/15'
                          : 'border-[#E3E6EC] bg-[#FAFBFD] text-[#525B67] hover:border-[#CBD2DC]'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <Icon
                          className={`h-4 w-4 ${
                            selected ? 'text-[#0E7A46]' : 'text-[#6E7785]'
                          }`}
                        />
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border ${
                            selected
                              ? 'border-[#0E7A46] bg-[#0E7A46] text-white'
                              : 'border-[#CBD2DC] bg-white'
                          }`}
                          aria-hidden="true"
                        >
                          {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </span>
                      </div>
                      <span className="text-xs font-semibold leading-tight text-[#111418]">
                        {label}
                      </span>
                      <span className="text-[10.5px] leading-tight text-[#6E7785]">
                        {sublabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Chave Pix com tipo e verificador + QR Code */}
            <div className="space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-[#111418]">Chave Pix e QR Code</h3>
                  <p className="mt-0.5 text-[11px] text-[#6E7785]">
                    Escolha o tipo da chave para validar os dígitos e gerar o QR Code no padrão do
                    Banco Central.
                  </p>
                </div>
                {pixValidation.status === 'valid' && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E7A46]">
                    <CheckCircle2 className="h-4 w-4" />
                    {pixValidation.message}
                  </span>
                )}
              </div>

              {/* Tipo de chave Pix */}
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F0F2F5] p-1">
                {PIX_TYPES_ORDER.map((type) => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={activePixType === type}
                    onClick={() => handleSelectPixType(type)}
                    className={`flex-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      activePixType === type
                        ? 'bg-white text-[#111418] shadow-xs'
                        : 'text-[#525B67] hover:text-[#111418]'
                    }`}
                  >
                    {PIX_KEY_TYPE_META[type].label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="pix-key" className="text-xs font-medium text-[#525B67]">
                      Chave Pix ({PIX_KEY_TYPE_META[activePixType].label})
                    </label>
                    {activePixType === 'cnpj' && settings.studioCnpj?.trim() && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            pixKeyType: 'cnpj',
                            pixKey: formatCnpj(settings.studioCnpj),
                          })
                        }
                        className="text-[11px] font-medium text-[#9A5B13] hover:underline"
                      >
                        Usar CNPJ do emitente
                      </button>
                    )}
                    {activePixType === 'celular' &&
                      (settings.studioWhatsapp?.trim() || settings.studioPhone?.trim()) && (
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              pixKeyType: 'celular',
                              pixKey: formatPixKeyInput(
                                settings.studioWhatsapp?.trim() || settings.studioPhone,
                                'celular'
                              ),
                            })
                          }
                          className="text-[11px] font-medium text-[#9A5B13] hover:underline"
                        >
                          Usar WhatsApp do emitente
                        </button>
                      )}
                    {activePixType === 'email' && settings.studioEmail?.trim() && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            pixKeyType: 'email',
                            pixKey: formatPixKeyInput(settings.studioEmail, 'email'),
                          })
                        }
                        className="text-[11px] font-medium text-[#9A5B13] hover:underline"
                      >
                        Usar e-mail do emitente
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="pix-key"
                      type={activePixType === 'email' ? 'email' : 'text'}
                      inputMode={
                        activePixType === 'cpf' ||
                        activePixType === 'cnpj' ||
                        activePixType === 'celular'
                          ? 'numeric'
                          : 'text'
                      }
                      value={settings.pixKey}
                      onChange={(e) =>
                        onChange({
                          pixKeyType: activePixType,
                          pixKey: formatPixKeyInput(e.target.value, activePixType),
                        })
                      }
                      placeholder={PIX_KEY_TYPE_META[activePixType].placeholder}
                      className={`h-10 w-full rounded-lg border bg-[#FAFBFD] pr-9 pl-3 font-mono text-sm text-[#111418] tabular-nums focus:bg-white focus:outline-none ${
                        pixValidation.status === 'valid'
                          ? 'border-[#0E7A46] focus:border-[#0E7A46]'
                          : pixValidation.status === 'invalid'
                            ? 'border-[#DC2626] focus:border-[#DC2626]'
                            : 'border-[#D4D9E2] focus:border-[#9A5B13]'
                      }`}
                    />
                    {pixValidation.status === 'valid' && (
                      <CheckCircle2
                        className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#0E7A46]"
                        aria-hidden="true"
                      />
                    )}
                    {pixValidation.status === 'invalid' && (
                      <AlertCircle
                        className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#DC2626]"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  {pixValidation.status === 'invalid' && (
                    <p className="mt-1 text-[11px] text-[#B91C1C]">{pixValidation.message}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pix-city"
                    className="mb-1.5 block text-xs font-medium text-[#525B67]"
                  >
                    Cidade (QR Code)
                  </label>
                  <input
                    id="pix-city"
                    type="text"
                    maxLength={15}
                    value={settings.pixCity ?? 'BRASIL'}
                    onChange={(e) => onChange({ pixCity: e.target.value })}
                    placeholder="Ex.: SAO PAULO"
                    className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#525B67] select-none">
                <input
                  type="checkbox"
                  checked={settings.includePixKeyInMessage}
                  onChange={(e) => onChange({ includePixKeyInMessage: e.target.checked })}
                  className="h-4 w-4 rounded border-[#C6CCD5] accent-[#0E7A46]"
                />
                <span>Incluir a chave Pix automaticamente na mensagem do WhatsApp</span>
              </label>

              {/* Prévia do QR Code Pix */}
              <div className="rounded-xl border border-[#ECEFF3] bg-[#FAFBFD] p-4">
                {qrDataUrl && pixValidation.status === 'valid' ? (
                  <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                    <div className="keep-light-surface shrink-0 rounded-lg border border-[#DCE0E6] bg-white p-2">
                      <img
                        src={qrDataUrl}
                        alt="QR Code Pix do estúdio"
                        className="h-32 w-32 object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div>
                        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E7A46]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          QR Code Pix pronto para uso
                        </p>
                        <p className="mt-0.5 truncate font-mono text-xs text-[#111418]">
                          {PIX_KEY_TYPE_META[activePixType].label}: {settings.pixKey}
                        </p>
                        <p className="text-[11px] text-[#6E7785]">
                          Também é gerado automaticamente com o valor exato na OS impressa e PNG.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-end gap-2">
                        <div className="w-36">
                          <label
                            htmlFor="pix-qr-amount"
                            className="mb-1 block text-[10.5px] font-medium text-[#525B67]"
                          >
                            Valor avulso (opcional)
                          </label>
                          <input
                            id="pix-qr-amount"
                            type="text"
                            inputMode="decimal"
                            value={qrPreviewAmount}
                            onChange={(e) => setQrPreviewAmount(e.target.value)}
                            placeholder="Livre (R$)"
                            className="h-8 w-full rounded-md border border-[#D4D9E2] bg-white px-2.5 font-mono text-xs text-[#111418] tabular-nums focus:border-[#0E7A46] focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyStringSafe(pixPayload);
                            onNotify?.(
                              ok
                                ? 'Código Pix copia e cola copiado'
                                : 'Não foi possível copiar o código Pix.',
                              !ok
                            );
                          }}
                          className="inline-flex h-8 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md border border-[#D4D9E2] bg-white px-3 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
                        >
                          <Copy className="h-3.5 w-3.5 text-[#0E7A46]" />
                          Copiar código
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadPixQr}
                          className="inline-flex h-8 whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md bg-[#0E7A46] px-3 text-xs font-medium text-white hover:bg-[#0B6439]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Baixar QR
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 text-xs text-[#6E7785]">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-dashed border-[#CBD2DC] bg-white text-[#9AA3AF]">
                      <QrCode className="h-5 w-5" />
                    </div>
                    <p>
                      {pixValidation.status === 'invalid'
                        ? 'Corrija a chave Pix acima para liberar a verificação e o QR Code.'
                        : 'Informe e valide sua chave Pix acima para gerar o QR Code do estúdio.'}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Parcelamento padrão */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
              <div>
                <label
                  htmlFor="default-installments"
                  className="block text-xs font-semibold text-[#111418]"
                >
                  Parcelamento padrão (cartão)
                </label>
                <p className="mt-0.5 text-[11px] text-[#6E7785]">
                  Aplicado automaticamente ao criar um novo agendamento ou orçamento.
                </p>
              </div>
              <select
                id="default-installments"
                value={settings.defaultInstallments}
                onChange={(e) =>
                  onChange({ defaultInstallments: Number.parseInt(e.target.value, 10) || 5 })
                }
                className="h-10 w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] px-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none sm:w-52"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    até {n}x no cartão
                  </option>
                ))}
              </select>
            </div>
          </fieldset>
        )}
      </section>

      {/* 03. MENSAGEM DE ENCERRAMENTO */}
      <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <SettingsAccordionHeader
          number="03."
          title="Mensagem de encerramento"
          summary={
            settings.closingMessage.trim() ||
            'Agradecemos pela preferência! Será um prazer cuidar do seu veículo.'
          }
          isOpen={openSections.encerramento}
          onToggle={() => toggleSection('encerramento')}
        />

        {openSections.encerramento && (
          <div className="space-y-3 border-t border-[#ECEFF3] p-5 sm:p-6">
            <label htmlFor="closing-msg" className="block text-xs font-medium text-[#525B67]">
              Texto exibido no rodapé das mensagens de confirmação e da OS impressa
            </label>
            <textarea
              id="closing-msg"
              rows={2}
              disabled={!canCreateEdit}
              value={settings.closingMessage}
              onChange={(e) => onChange({ closingMessage: e.target.value })}
              className="w-full rounded-lg border border-[#D4D9E2] bg-[#FAFBFD] p-3 text-sm text-[#111418] focus:border-[#9A5B13] focus:bg-white focus:outline-none disabled:opacity-70"
            />
            <p className="text-xs text-[#6E7785]">
              Assinatura gerada ao final:{' '}
              <strong className="text-[#111418]">
                {settings.attendantName || 'Luis'} – {settings.studioName || 'STAR STUDIO CAR'} 🚗
              </strong>
            </p>
          </div>
        )}
      </section>

      {/* 04. APARÊNCIA */}
      <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <SettingsAccordionHeader
          number="04."
          title="Aparência"
          summary={themeSummary}
          isOpen={openSections.aparencia}
          onToggle={() => toggleSection('aparencia')}
        />

        {openSections.aparencia && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF3] p-5 sm:p-6">
            <p className="text-xs text-[#525B67]">
              Escolha entre tema claro, modo noturno ou acompanhar o padrão do seu aparelho.
            </p>
            <div className="inline-flex items-center gap-1 rounded-lg bg-[#F0F2F5] p-1">
              {(
                [
                  { id: 'light', label: 'Claro', Icon: Sun },
                  { id: 'dark', label: 'Noturno', Icon: Moon },
                  { id: 'system', label: 'Auto', Icon: Monitor },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={themeMode === id}
                  onClick={() => onThemeModeChange(id)}
                  className={`inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    themeMode === id
                      ? 'bg-white text-[#111418] shadow-xs'
                      : 'text-[#525B67] hover:text-[#111418]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 05. BANCO COMPARTILHADO (APP & DESKTOP) E BACKUP */}
      {(isAdmin || canCreateEdit || canExportSql) && (
        <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
          <SettingsAccordionHeader
            number="05."
            title="Banco Compartilhado (App & Desktop) e Backup"
            summary="Backups privados automáticos/manuais, verificação de integridade, restauração segura e exportação"
            isOpen={openSections.backup}
            onToggle={() => toggleSection('backup')}
          />

          {openSections.backup && (
            <div className="divide-y divide-[#ECEFF3] border-t border-[#ECEFF3]">
              {isAdmin && (
                <DatabaseBackupPanel
                  onNotify={onNotify}
                  onDatabaseRestored={onReloadEmitenteFromDb}
                />
              )}
              {canExportSql && (
                <div className="flex flex-col gap-3 bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                  <div className="space-y-1">
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111418]">
                      <Database className="h-4 w-4 text-[#0E7A46]" />
                      Banco SQL Centralizado (Celular + Desktop)
                    </p>
                    <p className="text-xs text-[#525B67]">
                      Clientes, veículos, OS, agendamentos, orçamentos, insumos e configurações são gravados no mesmo banco SQLite em tempo real. Exporte para backup físico ou sincronização com sistema Desktop MySQL:
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const file = await downloadDbArtifact('desktop-sync-sql');
                          onNotify?.(`Script Desktop gerado: ${file}`);
                        } catch (err) {
                          onNotify?.(
                            err instanceof Error ? err.message : 'Erro ao exportar SQL Desktop.',
                            true
                          );
                        }
                      }}
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#0E7A46] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B6338]"
                    >
                      <Database className="h-3.5 w-3.5" />
                      Sincronizar Desktop (.sql)
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const file = await downloadDbArtifact('live-sqlite');
                          onNotify?.(`Snapshot SQLite baixado: ${file}`);
                        } catch (err) {
                          onNotify?.(
                            err instanceof Error ? err.message : 'Erro ao baixar banco SQLite.',
                            true
                          );
                        }
                      }}
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Banco SQLite (.sqlite)
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAFBFD] p-5 sm:p-6">
                <p className="text-xs text-[#525B67]">
                  Exporte ou importe configurações, tabela rápida e rascunhos em JSON (persistidos diretamente no banco SQLite).
                </p>
                <div className="flex items-center gap-2">
                  {canCreateEdit && (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/json,.json"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg border border-[#D4D9E2] bg-white px-3.5 py-2 text-xs font-medium text-[#111418] hover:bg-[#F3F5F8]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Importar JSON
                      </button>
                    </>
                  )}
                  {canExportSql && (
                    <button
                      type="button"
                      onClick={onExportBackup}
                      className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#232932]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exportar JSON
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
