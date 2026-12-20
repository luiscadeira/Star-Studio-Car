import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveView,
  Appointment,
  AppointmentStatus,
  DbOsDetail,
  PaymentStatus,
  RecordType,
  StudioExpense,
  StudioService,
  StudioSettings,
  ThemeMode,
  UserPermissions,
} from './types';
import {
  type DbDashboardData,
  type DbEmitente,
  fetchAppSettings,
  fetchDashboard,
  fetchEmitente,
  fetchWorkspaceState,
  migrateWorkspaceState,
  saveAppSettings,
  saveWorkspaceState,
  updateEmitente,
} from './utils/starModulesApi';
import { fetchDbOsDetail } from './utils/starDbApi';
import {
  type AuthUserProfile,
  fetchAuthBranding,
  logoutSession,
  setUnauthorizedHandler,
} from './utils/authApi';
import {
  DEFAULT_SERVICES,
  DEFAULT_STUDIO_SETTINGS,
  INITIAL_APPOINTMENT,
  normalizeAppointment,
} from './data/defaults';
import { calculateTotals, ParsedWhatsAppResult } from './utils/whatsapp';
import { inferPixKeyType } from './utils/brazil';
import {
  buildAppIconBundle,
  buildDefaultStarIconDataUrl,
  clearIconServiceWorkerCaches,
  fetchImageAsPngDataUrl,
  fetchServerAppIconMeta,
  renderSquareAppIconFromSource,
  syncDocumentAppIcons,
  uploadAppIconToServer,
} from './utils/appIcon';
import { BrandMark } from './components/BrandMark';
import { LoginView } from './components/LoginView';
import { AccountModal } from './components/AccountModal';
import { DashboardView } from './components/DashboardView';
import { VehiclesView } from './components/VehiclesView';
import { ProductsView } from './components/ProductsView';
import { AgendamentosDbView } from './components/AgendamentosDbView';
import { ServiceOrdersView } from './components/ServiceOrdersView';
import { LancamentosView } from './components/LancamentosView';
import { AppointmentEditorView } from './components/AppointmentEditorView';
import { AgendaView } from './components/AgendaView';
import { ClientsView } from './components/ClientsView';
import { FinanceView } from './components/FinanceView';
import { ServicesCatalogView } from './components/ServicesCatalogView';
import { StudioSettingsView } from './components/StudioSettingsView';
import { UsersView } from './components/UsersView';
import { ReportsHubView } from './components/ReportsHubView';
import { ClientPortalView } from './components/ClientPortalView';
import { AdminClientAreaView } from './components/AdminClientAreaView';
import { AdminSiteCmsView } from './components/AdminSiteCmsView';
import { SitePublicView } from './components/SitePublicView';
import { ServiceOrderVoucher } from './components/ServiceOrderVoucher';
import { ImportMessageModal } from './components/ImportMessageModal';
import { QuickSearchModal } from './components/QuickSearchModal';
import { OsDetailModal } from './components/OsDetailModal';
import { PublicQuoteView } from './components/PublicQuoteView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import {
  CalendarClock,
  Car,
  Check,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  ExternalLink,
  FileText,
  Globe,
  Home,
  KeyRound,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  Shield,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

const STORAGE_KEYS = {
  theme: 'star_studio_car_theme_v1',
} as const;

const LEGACY_STORAGE_KEYS = {
  appointments: 'star_studio_car_appointments_v1',
  services: 'star_studio_car_services_v1',
  settings: 'star_studio_car_settings_v1',
  expenses: 'star_studio_car_expenses_v1',
} as const;

function loadThemeMode(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.theme);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'light';
}

function readLegacyJson<T>(key: string): { exists: boolean; value: T | null } {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return { exists: false, value: null };
    return { exists: true, value: JSON.parse(raw) as T };
  } catch {
    return { exists: false, value: null };
  }
}

function removeLegacyKey(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function nextOrderNumber(appointments: Appointment[], type: RecordType = 'agendamento'): string {
  const year = new Date().getFullYear();
  const prefix = type === 'orcamento' ? 'ORC' : 'OS';
  const maxNum = appointments.reduce((max, apt) => {
    if ((apt.recordType === 'orcamento') !== (type === 'orcamento')) return max;
    const m = apt.orderNumber.match(/(\d+)$/);
    const n = m ? Number.parseInt(m[1], 10) : 0;
    return Math.max(max, n);
  }, 0);
  return `${prefix}-${year}-${String(maxNum + 1).padStart(3, '0')}`;
}

function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const VIEW_TITLES: Record<ActiveView, string> = {
  inicio: 'Início',
  clientes: 'Clientes',
  veiculos: 'Veículos',
  produtos: 'Produtos',
  agendamentos: 'Agendamentos',
  os: 'Ordens de Serviço',
  lancamentos: 'Lançamentos',
  editor: 'Orçamento',
  agenda: 'Agenda',
  financeiro: 'Financeiro',
  servicos: 'Serviços',
  relatorios: 'Relatórios',
  'relatorio-mei': 'Relatório MEI',
  'area-cliente': 'Área do Cliente',
  'site-cms': 'Gerenciador do Site',
  configuracoes: 'Configurações',
  usuarios: 'Usuários',
};

const ALL_ADMIN_PERMISSIONS: UserPermissions = {
  inicio: true,
  clientes: true,
  veiculos: true,
  produtos: true,
  agendamentos: true,
  os: true,
  lancamentos: true,
  servicos: true,
  editor: true,
  configuracoes: true,
  usuarios: true,
  criarEditar: true,
  excluir: true,
  verFinanceiro: true,
  exportarSql: true,
};

function canAccessView(user: AuthUserProfile | null, view: ActiveView): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  const p = user.permissions;
  switch (view) {
    case 'inicio':
      return p.inicio;
    case 'clientes':
      return p.clientes;
    case 'veiculos':
      return p.veiculos;
    case 'produtos':
      return p.produtos;
    case 'agendamentos':
    case 'agenda':
      return p.agendamentos;
    case 'os':
      return p.os;
    case 'lancamentos':
    case 'financeiro':
      return p.lancamentos;
    case 'editor':
      return p.editor;
    case 'servicos':
      return p.servicos;
    case 'relatorios':
      return (
        p.clientes ||
        p.produtos ||
        p.servicos ||
        p.os ||
        p.editor ||
        (p.lancamentos && p.verFinanceiro)
      );
    case 'relatorio-mei':
      return p.lancamentos && p.verFinanceiro;
    case 'area-cliente':
      return p.clientes || p.usuarios;
    case 'site-cms':
      return p.configuracoes || p.servicos;
    case 'configuracoes':
      return p.configuracoes;
    case 'usuarios':
      return false;
    default:
      return false;
  }
}

const FALLBACK_VIEW_ORDER: ActiveView[] = [
  'inicio',
  'clientes',
  'agendamentos',
  'os',
  'veiculos',
  'produtos',
  'servicos',
  'editor',
  'lancamentos',
  'configuracoes',
];

function getDefaultViewForUser(user: AuthUserProfile): ActiveView {
  if (user.isAdmin || user.permissions.inicio) return 'inicio';
  for (const view of FALLBACK_VIEW_ORDER) {
    if (canAccessView(user, view)) return view;
  }
  return 'configuracoes';
}

function buildBlankAppointment(
  appointments: Appointment[],
  defaultInstallments: number,
  isoDate: string,
  prefill?: {
    customerName?: string;
    customerPhone?: string;
    vehicleModel?: string;
    vehicleColor?: string;
    vehiclePlate?: string;
    recordType?: RecordType;
  }
): Appointment {
  const now = new Date().toISOString();
  const recordType = prefill?.recordType ?? 'orcamento';
  return {
    id: `apt-${Date.now()}`,
    recordType,
    quoteValidityDays: 7,
    orderNumber: nextOrderNumber(appointments, recordType),
    customerName: prefill?.customerName ?? '',
    customerPhone: prefill?.customerPhone ?? '',
    vehicleModel: prefill?.vehicleModel ?? '',
    vehicleColor: prefill?.vehicleColor ?? '',
    vehiclePlate: prefill?.vehiclePlate ?? '',
    vehicleKm: '',
    fuelLevel: '',
    belongings: [],
    deliveryChecklist: [],
    date: isoDate,
    time: '09:00',
    status: 'confirmado',
    services: [],
    installments: defaultInstallments || 5,
    pixMode: 'catalog',
    pixDiscountPercent: 10,
    pixManualValue: 0,
    paymentStatus: 'pendente',
    paymentMethod: 'pix',
    amountPaid: 0,
    inspectionTags: [],
    inspectionNotes: '',
    inspectionMarks: [],
    inspectionPhotos: [],
    customerSignature: '',
    internalNotes: '',
    createdAt: now,
    updatedAt: now,
  };
}

export default function App() {
  const [appointments, setAppointments] = useState<Appointment[]>([INITIAL_APPOINTMENT]);
  const [expenses, setExpenses] = useState<StudioExpense[]>([]);
  const [services, setServices] = useState<StudioService[]>(DEFAULT_SERVICES);
  const [settings, setSettings] = useState<StudioSettings>(() => ({
    ...DEFAULT_STUDIO_SETTINGS,
    acceptedPaymentMethods: DEFAULT_STUDIO_SETTINGS.acceptedPaymentMethods,
    pixKeyType: inferPixKeyType(DEFAULT_STUDIO_SETTINGS.pixKey),
    pixKey: DEFAULT_STUDIO_SETTINGS.pixKey,
    pixCity: DEFAULT_STUDIO_SETTINGS.pixCity,
  }));
  const workspaceHydratedRef = useRef(false);
  const workspaceSyncTimerRef = useRef<number | null>(null);
  const dirtyWorkspaceSlicesRef = useRef<Set<'appointments' | 'expenses' | 'services'>>(new Set());
  const skipNextWorkspaceSaveRef = useRef<{
    appointments: boolean;
    expenses: boolean;
    services: boolean;
  }>({ appointments: false, expenses: false, services: false });

  const [activeView, setActiveView] = useState<ActiveView>('inicio');
  const [draft, setDraft] = useState<Appointment>(() =>
    buildBlankAppointment(appointments, settings.defaultInstallments, todayISO())
  );

  const [themeMode, setThemeMode] = useState<ThemeMode>(loadThemeMode);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );
  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemPrefersDark);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, themeMode);
    } catch {
      // Ignore storage errors
    }
    document.documentElement.classList.toggle('dark', isDark);
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.content = isDark ? '#0B0E13' : '#111418';
    }
  }, [themeMode, isDark]);

  const handleToggleDarkMode = useCallback(() => {
    setThemeMode(isDark ? 'light' : 'dark');
  }, [isDark]);

  const requestedUrlView = useMemo<ActiveView | null>(() => {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('view')?.trim() as ActiveView | undefined;
    if (raw && raw in VIEW_TITLES) return raw;
    return null;
  }, []);

  const [authUser, setAuthUser] = useState<AuthUserProfile | null>(null);
  const [clientPortalMode, setClientPortalMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const sp = new URLSearchParams(window.location.search);
    return sp.get('area')?.toLowerCase() === 'cliente' || Boolean(sp.get('update_token'));
  });
  const [adminLoginMode, setAdminLoginMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const sp = new URLSearchParams(window.location.search);
    return sp.get('adm') === '1' || sp.get('login') === '1' || Boolean(sp.get('view'));
  });
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [searchOsId, setSearchOsId] = useState<number | null>(null);
  const [searchOsDetail, setSearchOsDetail] = useState<DbOsDetail | null>(null);
  const [searchOsLoading, setSearchOsLoading] = useState(false);
  const [searchOsError, setSearchOsError] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!authUser) return;
        e.preventDefault();
        setQuickSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authUser]);

  const handleOpenSearchOs = useCallback(async (idOs: number) => {
    setSearchOsId(idOs);
    setSearchOsDetail(null);
    setSearchOsError('');
    setSearchOsLoading(true);
    try {
      const detail = await fetchDbOsDetail(idOs);
      setSearchOsDetail(detail);
    } catch (err) {
      setSearchOsError(err instanceof Error ? err.message : 'Não foi possível carregar a OS.');
    } finally {
      setSearchOsLoading(false);
    }
  }, []);
  const [loginStudioName, setLoginStudioName] = useState<string>(
    () => settings.studioName || 'STAR STUDIO CAR'
  );
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [gestaoMenuOpen, setGestaoMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const gestaoMenuRef = useRef<HTMLDivElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  useEffect(() => {
    if (!userMenuOpen && !gestaoMenuOpen) return;
    const handlePointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (userMenuOpen && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (gestaoMenuOpen && gestaoMenuRef.current && !gestaoMenuRef.current.contains(target)) {
        setGestaoMenuOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setUserMenuOpen(false);
        setGestaoMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen, gestaoMenuOpen]);
  const [appIconVersion, setAppIconVersion] = useState<number>(0);
  const [appIconSyncedOnServer, setAppIconSyncedOnServer] = useState<boolean>(false);
  const [dbCounts, setDbCounts] = useState<DbDashboardData['counts'] | null>(null);
  const [dbEmitente, setDbEmitente] = useState<DbEmitente | null>(null);
  const [toast, setToast] = useState<{ id: number; message: string; isError?: boolean } | null>(
    null
  );

  const showToast = useCallback((message: string, isError = false) => {
    const id = Date.now();
    setToast({ id, message, isError });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 2800);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthUser(null);
      setDbCounts(null);
      setAccountModalOpen(false);
      showToast('Sessão expirada. Faça login novamente.', true);
    });
    return () => setUnauthorizedHandler(null);
  }, [showToast]);

  useEffect(() => {
    let active = true;
    fetchAuthBranding()
      .then((b) => {
        if (!active || !b) return;
        if (b.studioName) setLoginStudioName(b.studioName);
        setNeedsInitialSetup(b.userCount === 0);
      })
      .catch(() => {
        // Keep local studio name
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = useCallback(async () => {
    await logoutSession();
    setAuthUser(null);
    setDbCounts(null);
    setAccountModalOpen(false);
    setMobileMenuOpen(false);
    setActiveView('inicio');
  }, []);

  const applyEmitenteToSettings = useCallback((em: DbEmitente) => {
    setDbEmitente(em);
    if (em.nome_fantasia.trim()) {
      setLoginStudioName(em.nome_fantasia.trim());
    }
    setSettings((prev) => ({
      ...prev,
      studioName: em.nome_fantasia || prev.studioName || 'STAR STUDIO CAR',
      studioLegalName: em.nome,
      studioCnpj: em.cnpj,
      studioIe: em.ie,
      attendantName: em.responsavel || prev.attendantName || 'Luis',
      studioPhone: em.telefone,
      studioWhatsapp: em.whatsapp,
      studioEmail: em.email,
      studioUrlLogo: em.url_logo,
      addressCep: em.cep,
      addressStreet: em.rua,
      addressNumber: em.numero,
      addressComplement: em.complemento,
      addressNeighborhood: em.bairro,
      addressCity: em.cidade,
      addressState: em.uf,
      studioInstagram: em.instagram,
      studioFacebook: em.facebook,
      studioYoutube: em.youtube || '',
      studioWebsite: em.website,
      studioGoogleBusiness: em.google_business,
      mapsUrl: em.maps_url || prev.mapsUrl,
      pixCity:
        (!prev.pixCity.trim() || prev.pixCity.trim().toUpperCase() === 'BRASIL') && em.cidade
          ? em.cidade
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toUpperCase()
              .slice(0, 15)
          : prev.pixCity,
    }));
  }, []);

  const refreshDbCounts = useCallback(() => {
    if (!authUser) return;
    if (!authUser.isAdmin && !authUser.permissions.inicio) return;
    fetchDashboard()
      .then((dash) => setDbCounts(dash.counts))
      .catch(() => {
        // Fallback silently if server unavailable offline
      });
  }, [authUser]);

  const handleClientsDbTotalChange = useCallback((total: number) => {
    setDbCounts((prev) => {
      if (!prev || prev.clientes === total) return prev;
      return { ...prev, clientes: total };
    });
  }, []);

  const handleSaveEmitenteToDb = useCallback(
    async (payload: Omit<DbEmitente, 'id'>): Promise<DbEmitente> => {
      const saved = await updateEmitente(payload);
      applyEmitenteToSettings(saved);
      refreshDbCounts();
      showToast('Dados do emitente salvos no banco de dados');
      return saved;
    },
    [applyEmitenteToSettings, refreshDbCounts, showToast]
  );

  const handleReloadEmitenteFromDb = useCallback(async () => {
    const em = await fetchEmitente();
    applyEmitenteToSettings(em);
    showToast('Dados do emitente recarregados do banco');
  }, [applyEmitenteToSettings, showToast]);

  useEffect(() => {
    if (!authUser) return;
    let active = true;
    if (authUser.isAdmin || authUser.permissions.inicio) {
      fetchDashboard()
        .then((dash) => {
          if (active) setDbCounts(dash.counts);
        })
        .catch(() => {
          // Fallback silently offline
        });
    }
    const canWriteWorkspace = Boolean(
      authUser.isAdmin ||
        authUser.permissions.criarEditar ||
        authUser.permissions.editor ||
        authUser.permissions.servicos ||
        authUser.permissions.lancamentos ||
        authUser.permissions.configuracoes
    );

    const legacyAppointments = readLegacyJson<Partial<Appointment>[]>(LEGACY_STORAGE_KEYS.appointments);
    const legacyExpenses = readLegacyJson<StudioExpense[]>(LEGACY_STORAGE_KEYS.expenses);
    const legacyServices = readLegacyJson<StudioService[]>(LEGACY_STORAGE_KEYS.services);
    const legacySettings = readLegacyJson<Partial<StudioSettings>>(LEGACY_STORAGE_KEYS.settings);

    const hasLegacyWorkspace =
      (legacyAppointments.exists && Array.isArray(legacyAppointments.value) && legacyAppointments.value.length > 0) ||
      (legacyExpenses.exists && Array.isArray(legacyExpenses.value) && legacyExpenses.value.length > 0) ||
      (legacyServices.exists && Array.isArray(legacyServices.value) && legacyServices.value.length > 0);

    Promise.allSettled([fetchAppSettings(), fetchEmitente(), fetchWorkspaceState()]).then(
      async ([cfgRes, emRes, wsRes]) => {
        if (!active) return;

        // Settings hydration + safe one-time migration from legacy localStorage
        if (cfgRes.status === 'fulfilled') {
          if (cfgRes.value.settings) {
            const remote = cfgRes.value.settings as Partial<StudioSettings>;
            setSettings((prev) => ({
              ...prev,
              ...remote,
            }));
            if (legacySettings.exists) {
              removeLegacyKey(LEGACY_STORAGE_KEYS.settings);
            }
          } else if (
            legacySettings.exists &&
            legacySettings.value &&
            typeof legacySettings.value === 'object' &&
            (authUser.isAdmin || (authUser.permissions.configuracoes && authUser.permissions.criarEditar))
          ) {
            try {
              const saved = await saveAppSettings(legacySettings.value as Record<string, unknown>);
              if (active) {
                setSettings((prev) => ({
                  ...prev,
                  ...(saved.settings as Partial<StudioSettings>),
                }));
              }
              removeLegacyKey(LEGACY_STORAGE_KEYS.settings);
            } catch {
              // Keep legacy key until server confirms migration
            }
          }
        }

        if (emRes.status === 'fulfilled') {
          applyEmitenteToSettings(emRes.value);
        }

        // Workspace hydration (appointments drafts, quick expenses, quick services) from SQLite
        if (wsRes.status === 'fulfilled') {
          let activeState = wsRes.value;
          if (hasLegacyWorkspace && canWriteWorkspace) {
            try {
              const migrated = await migrateWorkspaceState({
                appointments: Array.isArray(legacyAppointments.value)
                  ? legacyAppointments.value
                  : undefined,
                expenses: Array.isArray(legacyExpenses.value) ? legacyExpenses.value : undefined,
                services: Array.isArray(legacyServices.value) ? legacyServices.value : undefined,
              });
              activeState = migrated.state;
              removeLegacyKey(LEGACY_STORAGE_KEYS.appointments);
              removeLegacyKey(LEGACY_STORAGE_KEYS.expenses);
              removeLegacyKey(LEGACY_STORAGE_KEYS.services);
              const totalAdded =
                migrated.merged.appointments + migrated.merged.expenses + migrated.merged.services;
              if (active && totalAdded > 0) {
                showToast(`${totalAdded} registro(s) local(is) migrado(s) para o banco SQLite.`);
              }
            } catch {
              // Keep legacy keys safely until migration succeeds
            }
          } else {
            if (legacyAppointments.exists && !hasLegacyWorkspace) {
              removeLegacyKey(LEGACY_STORAGE_KEYS.appointments);
            }
            if (legacyExpenses.exists && !hasLegacyWorkspace) {
              removeLegacyKey(LEGACY_STORAGE_KEYS.expenses);
            }
            if (legacyServices.exists && !hasLegacyWorkspace) {
              removeLegacyKey(LEGACY_STORAGE_KEYS.services);
            }
          }

          if (!active) return;
          if (Array.isArray(activeState.appointments) && activeState.appointments.length > 0) {
            skipNextWorkspaceSaveRef.current.appointments = true;
            setAppointments(
              (activeState.appointments as Partial<Appointment>[]).map(normalizeAppointment)
            );
          }
          if (Array.isArray(activeState.expenses)) {
            skipNextWorkspaceSaveRef.current.expenses = true;
            setExpenses(activeState.expenses as StudioExpense[]);
          }
          if (Array.isArray(activeState.services) && activeState.services.length > 0) {
            skipNextWorkspaceSaveRef.current.services = true;
            setServices(activeState.services as StudioService[]);
          }
          workspaceHydratedRef.current = true;
        }
      }
    );
    return () => {
      active = false;
      if (workspaceSyncTimerRef.current !== null) {
        window.clearTimeout(workspaceSyncTimerRef.current);
        workspaceSyncTimerRef.current = null;
      }
    };
  }, [authUser, applyEmitenteToSettings, showToast]);

  useEffect(() => {
    if (!authUser) {
      workspaceHydratedRef.current = false;
      dirtyWorkspaceSlicesRef.current.clear();
      return;
    }
    if (!canAccessView(authUser, activeView)) {
      setActiveView(getDefaultViewForUser(authUser));
    }
  }, [authUser, activeView]);

  const scheduleWorkspaceSave = useCallback(
    (slice: 'appointments' | 'expenses' | 'services') => {
      if (!authUser || !workspaceHydratedRef.current) return;
      const canWrite = Boolean(
        authUser.isAdmin ||
          authUser.permissions.criarEditar ||
          authUser.permissions.editor ||
          authUser.permissions.servicos ||
          authUser.permissions.lancamentos
      );
      if (!canWrite) return;
      dirtyWorkspaceSlicesRef.current.add(slice);
      if (workspaceSyncTimerRef.current !== null) {
        window.clearTimeout(workspaceSyncTimerRef.current);
      }
      workspaceSyncTimerRef.current = window.setTimeout(() => {
        const pending = new Set(dirtyWorkspaceSlicesRef.current);
        dirtyWorkspaceSlicesRef.current.clear();
        const payload: {
          services?: unknown[];
          expenses?: unknown[];
          appointments?: unknown[];
        } = {};
        if (pending.has('services')) payload.services = services;
        if (pending.has('expenses')) payload.expenses = expenses;
        if (pending.has('appointments')) payload.appointments = appointments;
        if (Object.keys(payload).length === 0) return;
        void saveWorkspaceState(payload).catch((err) => {
          showToast(
            err instanceof Error
              ? err.message
              : 'Não foi possível sincronizar os dados com o banco SQLite.',
            true
          );
        });
      }, 450);
    },
    [authUser, appointments, expenses, services, showToast]
  );

  useEffect(() => {
    if (!workspaceHydratedRef.current) return;
    if (skipNextWorkspaceSaveRef.current.appointments) {
      skipNextWorkspaceSaveRef.current.appointments = false;
      return;
    }
    scheduleWorkspaceSave('appointments');
  }, [appointments, scheduleWorkspaceSave]);

  useEffect(() => {
    if (!workspaceHydratedRef.current) return;
    if (skipNextWorkspaceSaveRef.current.expenses) {
      skipNextWorkspaceSaveRef.current.expenses = false;
      return;
    }
    scheduleWorkspaceSave('expenses');
  }, [expenses, scheduleWorkspaceSave]);

  useEffect(() => {
    if (!workspaceHydratedRef.current) return;
    if (skipNextWorkspaceSaveRef.current.services) {
      skipNextWorkspaceSaveRef.current.services = false;
      return;
    }
    scheduleWorkspaceSave('services');
  }, [services, scheduleWorkspaceSave]);

  // Synchronize custom home-screen app icon between this browser and the server once on boot
  useEffect(() => {
    let active = true;
    const syncWithServer = async () => {
      const meta = await fetchServerAppIconMeta();
      if (!active || !meta) return;

      setAppIconVersion(meta.version);

      if (meta.custom) {
        setAppIconSyncedOnServer(true);
        const serverPng = await fetchImageAsPngDataUrl(meta.iconUrl);
        if (active && serverPng && serverPng.startsWith('data:image/png;base64,')) {
          setSettings((prev) =>
            prev.appIconDataUrl === serverPng ? prev : { ...prev, appIconDataUrl: serverPng }
          );
        }
        return;
      }

      // Only push a legacy local icon up to the server after authenticating
      if (!authUser) return;
      const localSource = settings.appIconDataUrl || '';
      if (localSource.startsWith('data:image/')) {
        try {
          const bundle = await buildAppIconBundle(localSource, { fit: 'cover', bg: '#111418' });
          const uploaded = await uploadAppIconToServer(bundle, settings.studioName);
          if (active && uploaded.ok && uploaded.version) {
            await clearIconServiceWorkerCaches();
            setAppIconVersion(uploaded.version);
            setAppIconSyncedOnServer(true);
          }
        } catch {
          // Ignore background migration errors
        }
      }
    };
    void syncWithServer();
    return () => {
      active = false;
    };
    // Reconcile server icon on boot and once right after sign-in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser]);

  useEffect(() => {
    let active = true;
    const apply = async () => {
      const manifestOpts = appIconVersion > 0 ? { manifestVersion: appIconVersion } : undefined;
      if (settings.appIconDataUrl?.startsWith('data:image/')) {
        syncDocumentAppIcons(settings.appIconDataUrl, manifestOpts);
        return;
      }
      if (settings.logoDataUrl?.startsWith('data:image/')) {
        try {
          const squared = await renderSquareAppIconFromSource(settings.logoDataUrl, {
            size: 192,
            bg: '#111418',
            fit: 'contain',
            paddingRatio: 0.14,
          });
          if (active) syncDocumentAppIcons(squared, manifestOpts);
          return;
        } catch {
          // Fall through to default star icon
        }
      }
      const fallback = buildDefaultStarIconDataUrl(192);
      if (active && fallback) syncDocumentAppIcons(fallback, manifestOpts);
    };
    void apply();
    return () => {
      active = false;
    };
  }, [settings.appIconDataUrl, settings.logoDataUrl, appIconVersion]);

  const copyText = useCallback(
    async (text: string, successLabel: string) => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          const area = document.createElement('textarea');
          area.value = text;
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.focus();
          area.select();
          document.execCommand('copy');
          document.body.removeChild(area);
        }
        showToast(successLabel);
      } catch {
        showToast('Não foi possível copiar automaticamente.', true);
      }
    },
    [showToast]
  );

  const savedMatch = useMemo(
    () => appointments.find((a) => a.id === draft.id),
    [appointments, draft.id]
  );

  const hasUnsavedChanges = useMemo(() => {
    if (!savedMatch) {
      return Boolean(
        draft.customerName.trim() ||
          draft.customerPhone.trim() ||
          draft.vehicleModel.trim() ||
          draft.vehiclePlate.trim() ||
          draft.services.length > 0 ||
          draft.inspectionNotes.trim() ||
          draft.inspectionTags.length > 0 ||
          draft.inspectionMarks.length > 0 ||
          draft.inspectionPhotos.length > 0 ||
          draft.customerSignature
      );
    }
    const normalize = (a: Appointment) =>
      JSON.stringify({ ...a, updatedAt: '', createdAt: '' });
    return normalize(savedMatch) !== normalize(draft);
  }, [savedMatch, draft]);

  const uniqueClientCount = useMemo(() => {
    const keys = new Set<string>();
    for (const apt of appointments) {
      const phone = apt.customerPhone.replace(/\D/g, '');
      const name = apt.customerName.trim().toLowerCase();
      if (phone.length >= 10) keys.add(`t:${phone.slice(-10)}`);
      else if (name) keys.add(`n:${name}`);
    }
    return keys.size;
  }, [appointments]);

  const handleDraftChange = useCallback((patch: Partial<Appointment>) => {
    setDraft((prev) => ({
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  }, []);

  const handleRecordTypeChange = useCallback(
    (nextType: RecordType) => {
      setDraft((prev) => {
        if (prev.recordType === nextType) return prev;
        const alreadyPrefix =
          nextType === 'orcamento'
            ? prev.orderNumber.startsWith('ORC-')
            : prev.orderNumber.startsWith('OS-');
        return {
          ...prev,
          recordType: nextType,
          orderNumber: alreadyPrefix
            ? prev.orderNumber
            : nextOrderNumber(appointments, nextType),
          status: nextType === 'agendamento' ? 'confirmado' : prev.status,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [appointments]
  );

  const handleConvertQuoteById = useCallback(
    (id: string) => {
      const now = new Date().toISOString();
      const newNum = nextOrderNumber(appointments, 'agendamento');
      let converted: Appointment | null = null;

      setAppointments((prev) =>
        prev.map((a) => {
          if (a.id !== id) return a;
          converted = {
            ...a,
            recordType: 'agendamento',
            orderNumber: newNum,
            status: 'confirmado',
            date: a.date || todayISO(),
            time: a.time || '09:00',
            updatedAt: now,
          };
          return converted;
        })
      );

      setDraft((prev) => {
        if (prev.id !== id) return converted ?? prev;
        return {
          ...prev,
          recordType: 'agendamento',
          orderNumber: newNum,
          status: 'confirmado',
          date: prev.date || todayISO(),
          time: prev.time || '09:00',
          updatedAt: now,
        };
      });

      setActiveView('editor');
      showToast(`Orçamento convertido em agendamento ${newNum}`);
    },
    [appointments, showToast]
  );

  const handleConvertCurrentDraftQuote = useCallback(() => {
    const newNum = nextOrderNumber(appointments, 'agendamento');
    const now = new Date().toISOString();
    const updated: Appointment = {
      ...draft,
      recordType: 'agendamento',
      orderNumber: newNum,
      status: 'confirmado',
      date: draft.date || todayISO(),
      time: draft.time || '09:00',
      updatedAt: now,
    };
    setDraft(updated);
    setAppointments((prev) =>
      prev.some((a) => a.id === updated.id)
        ? prev.map((a) => (a.id === updated.id ? updated : a))
        : [updated, ...prev]
    );
    showToast(`Convertido e salvo como ${newNum}`);
  }, [appointments, draft, showToast]);

  const handleSaveDraft = useCallback(() => {
    const now = new Date().toISOString();
    const cleaned: Appointment = {
      ...draft,
      customerName: draft.customerName.trim() || 'Cliente sem nome',
      updatedAt: now,
    };
    setDraft(cleaned);
    setAppointments((prev) => {
      const exists = prev.some((a) => a.id === cleaned.id);
      if (exists) {
        return prev.map((a) => (a.id === cleaned.id ? cleaned : a));
      }
      return [cleaned, ...prev];
    });
    showToast(
      cleaned.recordType === 'orcamento'
        ? `Orçamento ${cleaned.orderNumber} salvo`
        : `Agendamento ${cleaned.orderNumber} salvo na agenda`
    );
  }, [draft, showToast]);

  const createFreshForDate = useCallback(
    (
      isoDate: string,
      prefill?: {
        customerName?: string;
        customerPhone?: string;
        vehicleModel?: string;
        vehicleColor?: string;
        vehiclePlate?: string;
        recordType?: RecordType;
      }
    ) => {
      const fresh = buildBlankAppointment(
        appointments,
        settings.defaultInstallments,
        isoDate,
        prefill
      );
      setDraft(fresh);
      setActiveView('editor');
      setMobileMenuOpen(false);
    },
    [appointments, settings.defaultInstallments]
  );

  const handleCreateNew = useCallback(() => {
    createFreshForDate(todayISO());
  }, [createFreshForDate]);

  const handleCreateForClient = useCallback(
    (prefill: {
      customerName: string;
      customerPhone: string;
      vehicleModel: string;
      vehicleColor: string;
      vehiclePlate: string;
    }) => {
      createFreshForDate(todayISO(), prefill);
    },
    [createFreshForDate]
  );

  const handleEditFromAgenda = useCallback((apt: Appointment) => {
    setDraft(normalizeAppointment(apt));
    setActiveView('editor');
  }, []);

  const handleOpenDbOsInEditor = useCallback(
    (os: DbOsDetail) => {
      const now = new Date().toISOString();
      const mappedStatus: AppointmentStatus =
        os.status.toLowerCase() === 'cancelado'
          ? 'cancelado'
          : os.status.toLowerCase() === 'faturado' || os.status.toLowerCase() === 'finalizado'
            ? 'concluido'
            : 'confirmado';

      const mappedServices =
        os.servicos.length > 0
          ? os.servicos.map((s) => {
              const unit = s.subTotal > 0 ? s.subTotal : s.preco * (s.quantidade || 1);
              return {
                serviceId: `sql-srv-${s.idServicos_os}`,
                name: s.quantidade > 1 ? `${s.nome} (${s.quantidade}x)` : s.nome,
                category: 'Avulso' as const,
                priceCard: unit,
                pricePix: unit,
                isCustom: true,
              };
            })
          : os.valorTotal > 0
            ? [
                {
                  serviceId: `sql-os-${os.idOs}`,
                  name: `Serviços da OS ${String(os.numero_os ?? os.idOs).padStart(2, '0')}`,
                  category: 'Avulso' as const,
                  priceCard: os.valorTotal,
                  pricePix: os.valorTotal,
                  isCustom: true,
                },
              ]
            : [];

      const inspectionParts = [
        os.descricaoProduto,
        os.defeito ? `Avarias: ${os.defeito}` : '',
        os.observacoes ? `Obs.: ${os.observacoes}` : '',
      ].filter(Boolean);

      const formattedOsNum = String(os.numero_os ?? os.idOs).padStart(2, '0');
      const loaded: Appointment = normalizeAppointment({
        id: `sql-os-preview-${os.idOs}`,
        recordType: 'agendamento',
        quoteValidityDays: 7,
        orderNumber: `OS-${formattedOsNum}`,
        customerName: os.clienteNome,
        customerPhone: os.clienteTelefone,
        vehicleModel: [os.vehicle.montadora, os.vehicle.carro].filter(Boolean).join(' '),
        vehicleColor: os.vehicle.cor,
        vehiclePlate: os.vehicle.placa,
        date: os.dataInicial || todayISO(),
        time: '09:00',
        status: mappedStatus,
        services: mappedServices,
        installments: settings.defaultInstallments || 5,
        pixMode: 'manual',
        pixManualValue: os.valorTotal,
        paymentStatus: os.faturado ? 'pago' : 'pendente',
        paymentMethod: 'pix',
        amountPaid: os.faturado ? os.valorTotal : 0,
        inspectionNotes: inspectionParts.join('\n'),
        internalNotes: `Carregado do banco SQL · Cliente Nº ${os.clienteNumeroCadastro} (ID #${os.clientes_id}) · OS ${formattedOsNum} (ID original #${os.idOs})`,
        createdAt: now,
        updatedAt: now,
      });

      setDraft(loaded);
      setActiveView('editor');
      showToast(`OS ${formattedOsNum} carregada no editor para visualização/impressão`);
    },
    [settings.defaultInstallments, showToast]
  );

  const handleDuplicateAppointment = useCallback(
    (apt: Appointment) => {
      const now = new Date().toISOString();
      const normalized = normalizeAppointment(apt);
      const copy: Appointment = {
        ...normalized,
        id: `apt-${Date.now()}`,
        orderNumber: nextOrderNumber(appointments, normalized.recordType),
        status: 'confirmado',
        paymentStatus: 'pendente',
        amountPaid: 0,
        inspectionPhotos: [],
        deliveryChecklist: [],
        customerSignature: '',
        date: todayISO(),
        createdAt: now,
        updatedAt: now,
      };
      setAppointments((prev) => [copy, ...prev]);
      setDraft(copy);
      setActiveView('editor');
      showToast(`Duplicado como ${copy.orderNumber}`);
    },
    [appointments, showToast]
  );

  const handleDeleteAppointment = useCallback(
    (id: string) => {
      setAppointments((prev) => prev.filter((a) => a.id !== id));
      showToast('Registro removido');
    },
    [showToast]
  );

  const handleStatusChange = useCallback(
    (id: string, status: AppointmentStatus) => {
      const now = new Date().toISOString();
      setAppointments((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status, updatedAt: now } : a))
      );
      setDraft((prev) => (prev.id === id ? { ...prev, status, updatedAt: now } : prev));
    },
    []
  );

  const handlePaymentStatusChange = useCallback(
    (id: string, paymentStatus: PaymentStatus) => {
      const now = new Date().toISOString();
      const apply = (a: Appointment): Appointment => {
        const totals = calculateTotals(a);
        const due = a.paymentMethod === 'pix' ? totals.totalPix : totals.totalCard;
        const amountPaid =
          paymentStatus === 'pago'
            ? due
            : paymentStatus === 'pendente'
              ? 0
              : a.amountPaid > 0 && a.amountPaid < due
                ? a.amountPaid
                : Number((due * 0.3).toFixed(2));
        return { ...a, paymentStatus, amountPaid, updatedAt: now };
      };
      setAppointments((prev) => prev.map((a) => (a.id === id ? apply(a) : a)));
      setDraft((prev) => (prev.id === id ? apply(prev) : prev));
    },
    []
  );

  const handleAddExpense = useCallback(
    (expense: Omit<StudioExpense, 'id' | 'createdAt'>) => {
      const item: StudioExpense = {
        ...expense,
        id: `exp-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      setExpenses((prev) => [item, ...prev]);
      showToast('Despesa lançada');
    },
    [showToast]
  );

  const handleDeleteExpense = useCallback(
    (id: string) => {
      setExpenses((prev) => prev.filter((e) => e.id !== id));
      showToast('Despesa removida');
    },
    [showToast]
  );

  const handleApplyImportedMessage = useCallback(
    (parsed: ParsedWhatsAppResult) => {
      const patch: Partial<Appointment> = {};
      if (parsed.customerName) patch.customerName = parsed.customerName;
      if (parsed.vehicleModel) patch.vehicleModel = parsed.vehicleModel;
      if (parsed.vehiclePlate) patch.vehiclePlate = parsed.vehiclePlate;
      if (parsed.date) patch.date = parsed.date;
      if (parsed.time) patch.time = parsed.time;
      if (parsed.services) patch.services = parsed.services;
      if (parsed.installments) patch.installments = parsed.installments;
      if (parsed.inspectionNotes) patch.inspectionNotes = parsed.inspectionNotes;
      if (parsed.inspectionTags) patch.inspectionTags = parsed.inspectionTags;

      if (parsed.pixValue !== undefined) {
        const list = parsed.services ?? draft.services;
        const catalogSum = list.reduce((s, item) => s + item.pricePix, 0);
        if (Math.abs(catalogSum - parsed.pixValue) < 0.05) {
          patch.pixMode = 'catalog';
        } else {
          patch.pixMode = 'manual';
          patch.pixManualValue = parsed.pixValue;
        }
      }

      if (parsed.mapsUrl) {
        setSettings((prev) => ({ ...prev, mapsUrl: parsed.mapsUrl as string }));
      }

      handleDraftChange(patch);
      showToast('Mensagem importada para o formulário');
    },
    [draft.services, handleDraftChange, showToast]
  );

  // Services catalog handlers
  const handleAddService = useCallback(
    (service: Omit<StudioService, 'id'>) => {
      setServices((prev) => [...prev, { ...service, id: `srv-${Date.now()}` }]);
      showToast('Serviço adicionado à tabela');
    },
    [showToast]
  );

  const handleUpdateService = useCallback((id: string, patch: Partial<StudioService>) => {
    setServices((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }, []);

  const handleDeleteService = useCallback(
    (id: string) => {
      setServices((prev) => prev.filter((s) => s.id !== id));
      showToast('Serviço removido da tabela');
    },
    [showToast]
  );

  const handleRestoreDefaultServices = useCallback(() => {
    setServices(DEFAULT_SERVICES);
    showToast('Tabela padrão restaurada');
  }, [showToast]);

  const handleReplaceServicesCatalog = useCallback((next: StudioService[]) => {
    setServices(next);
  }, []);

  // Settings & backup handlers (synchronized with SQLite app_config for App + Desktop)
  const settingsSyncTimerRef = useRef<number | null>(null);
  const handleSettingsChange = useCallback(
    (patch: Partial<StudioSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        if (authUser && (authUser.isAdmin || (authUser.permissions.configuracoes && authUser.permissions.criarEditar))) {
          if (settingsSyncTimerRef.current !== null) {
            window.clearTimeout(settingsSyncTimerRef.current);
          }
          settingsSyncTimerRef.current = window.setTimeout(() => {
            void saveAppSettings(next as unknown as Record<string, unknown>).catch((err) => {
              showToast(
                err instanceof Error
                  ? err.message
                  : 'Não foi possível salvar as configurações no banco SQLite.',
                true
              );
            });
          }, 500);
        }
        return next;
      });
    },
    [authUser, showToast]
  );

  const handleExportBackup = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      studio: settings.studioName,
      settings,
      services,
      appointments,
      expenses,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `star-studio-car-backup-${todayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Backup JSON exportado');
  }, [appointments, expenses, services, settings, showToast]);

  const handleImportBackup = useCallback(
    (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText);
        if (Array.isArray(parsed.services)) setServices(parsed.services);
        if (Array.isArray(parsed.expenses)) setExpenses(parsed.expenses);
        if (Array.isArray(parsed.appointments)) {
          const normalized = parsed.appointments.map(normalizeAppointment);
          setAppointments(normalized);
          if (normalized[0]) setDraft(normalized[0]);
        }
        if (parsed.settings && typeof parsed.settings === 'object') {
          const incoming = parsed.settings as Partial<StudioSettings>;
          setSettings((prev) => ({
            ...DEFAULT_STUDIO_SETTINGS,
            ...prev,
            ...incoming,
            acceptedPaymentMethods:
              Array.isArray(incoming.acceptedPaymentMethods) &&
              incoming.acceptedPaymentMethods.length > 0
                ? incoming.acceptedPaymentMethods
                : prev.acceptedPaymentMethods,
            pixKeyType:
              incoming.pixKeyType ||
              (incoming.pixKey ? inferPixKeyType(incoming.pixKey) : prev.pixKeyType),
          }));
        }
        showToast('Backup restaurado com sucesso');
      } catch {
        showToast('Arquivo JSON inválido.', true);
      }
    },
    [showToast]
  );

  const userPerms: UserPermissions | null = authUser
    ? authUser.isAdmin
      ? ALL_ADMIN_PERMISSIONS
      : authUser.permissions
    : null;
  const isAdminUser = Boolean(authUser?.isAdmin);
  const canCreateEdit = Boolean(isAdminUser || userPerms?.criarEditar);
  const canDelete = Boolean(isAdminUser || userPerms?.excluir);
  const canViewFinance = Boolean(isAdminUser || userPerms?.verFinanceiro);
  const canExportSql = Boolean(isAdminUser || userPerms?.exportarSql);
  const canUseEditor = Boolean(isAdminUser || userPerms?.editor);
  const canViewOs = Boolean(isAdminUser || userPerms?.os);

  interface NavItem {
    id: ActiveView;
    label: string;
    shortLabel?: string;
    icon: typeof Home;
    count?: number;
    pendingCount?: number;
  }

  const allOperationalNavItems: NavItem[] = [
    { id: 'inicio', label: 'Início', icon: Home },
    {
      id: 'agendamentos',
      label: 'Agendamentos',
      icon: CalendarClock,
      count: dbCounts?.agendamentos,
    },
    {
      id: 'os',
      label: 'Ordens de Serviço',
      shortLabel: 'OS',
      icon: ClipboardList,
      count: dbCounts?.osTotal,
    },
    {
      id: 'editor',
      label: 'Orçamento',
      icon: ClipboardCheck,
      count: dbCounts?.orcamentosPendentes ?? dbCounts?.orcamentos,
      pendingCount: dbCounts?.orcamentosPendentes,
    },
    {
      id: 'clientes',
      label: 'Clientes',
      icon: Users,
      count: dbCounts ? dbCounts.clientes : uniqueClientCount,
    },
    { id: 'veiculos', label: 'Veículos', icon: Car, count: dbCounts?.veiculos },
    {
      id: 'lancamentos',
      label: 'Lançamentos',
      icon: Receipt,
      count: dbCounts?.lancamentos,
    },
    { id: 'produtos', label: 'Produtos', icon: Package, count: dbCounts?.produtos },
    {
      id: 'servicos',
      label: 'Serviços',
      icon: ListChecks,
      count: services.filter((s) => s.active).length,
    },
  ];
  const primaryNavItems = allOperationalNavItems.filter(
    (item) => !authUser || canAccessView(authUser, item.id)
  );

  const allAdminTopNavItems: NavItem[] = [
    { id: 'relatorios', label: 'Relatórios', icon: FileText },
    { id: 'area-cliente', label: 'Área do Cliente', icon: UserCheck },
    { id: 'site-cms', label: 'Site Institucional', icon: Globe },
    { id: 'configuracoes', label: 'Configurações', icon: Settings },
    { id: 'usuarios', label: 'Usuários', icon: Shield },
  ];
  const utilityNavItems = allAdminTopNavItems.filter(
    (item) => !authUser || canAccessView(authUser, item.id)
  );
  const isGestaoActive = utilityNavItems.some((item) => item.id === activeView);
  const activeGestaoItem = utilityNavItems.find((item) => item.id === activeView);

  const handleSelectNav = (id: ActiveView) => {
    if (authUser && !canAccessView(authUser, id)) {
      showToast('Acesso restrito para este usuário.', true);
      return;
    }
    setActiveView(id);
    setMobileMenuOpen(false);
    setGestaoMenuOpen(false);
    setUserMenuOpen(false);
  };

  const publicQuoteToken = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const raw = new URLSearchParams(window.location.search).get('orcamento')?.trim().toLowerCase() ?? '';
    return /^[a-f0-9]{32}$/.test(raw) ? raw : '';
  }, []);

  const hasUpdateToken = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('update_token')?.trim());
  }, []);

  if (publicQuoteToken) {
    return <PublicQuoteView token={publicQuoteToken} />;
  }

  if (hasUpdateToken) {
    return (
      <ClientPortalView
        studioNameFallback={settings.studioName || loginStudioName}
        logoSrc={settings.logoDataUrl || settings.appIconDataUrl}
        isDark={isDark}
        onToggleDarkMode={handleToggleDarkMode}
        allowBackToAdmin
        onSwitchToAdminLogin={() => {
          setClientPortalMode(false);
          if (typeof window !== 'undefined') {
            const u = new URL(window.location.href);
            u.searchParams.delete('update_token');
            u.searchParams.delete('area');
            window.history.replaceState({}, '', u.toString());
            window.location.reload();
          }
        }}
      />
    );
  }

  if (clientPortalMode && !authUser) {
    return (
      <ClientPortalView
        studioNameFallback={settings.studioName || loginStudioName}
        logoSrc={settings.logoDataUrl || settings.appIconDataUrl}
        isDark={isDark}
        onToggleDarkMode={handleToggleDarkMode}
        allowBackToAdmin
        onSwitchToAdminLogin={() => {
          setClientPortalMode(false);
          if (typeof window !== 'undefined' && window.location.search.includes('area=cliente')) {
            const u = new URL(window.location.href);
            u.searchParams.delete('area');
            u.searchParams.delete('update_token');
            window.history.replaceState({}, '', u.toString());
          }
        }}
      />
    );
  }

  if (!authUser) {
    if (!adminLoginMode) {
      const pathSlug =
        typeof window !== 'undefined'
          ? window.location.pathname.replace(/^\/+|\/+$/g, '')
          : '';
      return (
        <SitePublicView
          initialSlug={pathSlug}
          studioLogoFallback={settings.logoDataUrl || settings.appIconDataUrl}
          onOpenClientArea={() => setClientPortalMode(true)}
          onOpenAdminLogin={() => setAdminLoginMode(true)}
        />
      );
    }

    return (
      <>
        <LoginView
          studioName={settings.studioName || loginStudioName}
          logoSrc={settings.logoDataUrl || settings.appIconDataUrl}
          isDark={isDark}
          needsInitialSetup={needsInitialSetup}
          onToggleDarkMode={handleToggleDarkMode}
          onOpenClientArea={() => setClientPortalMode(true)}
          onOpenPublicSite={() => setAdminLoginMode(false)}
          onAuthenticated={(user) => {
            setNeedsInitialSetup(false);
            setAuthUser(user);
            const targetView =
              requestedUrlView && canAccessView(user, requestedUrlView)
                ? requestedUrlView
                : getDefaultViewForUser(user);
            setActiveView(targetView);
            showToast(`Bem-vindo, ${user.nome}`);
          }}
        />
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className={`no-print fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
              toast.isError
                ? 'bg-[#B91C1C]'
                : 'bg-[#111418] dark:border dark:border-[#2E3747] dark:bg-[#1E2532]'
            }`}
          >
            {!toast.isError && <Check className="h-3.5 w-3.5 text-[#4ADE80]" />}
            <span>{toast.message}</span>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="no-print flex min-h-screen w-full flex-col overflow-x-clip bg-[#F5F6F8] text-[#111418]">
        {/* Mobile sidebar backdrop */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 bg-[#111418]/40 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Mobile / Tablet Slide-Over Drawer */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 flex w-[264px] max-w-[85vw] shrink-0 flex-col border-r border-[#E3E6EC] bg-white transition-transform duration-200 lg:hidden ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex h-14 items-center justify-between border-b border-[#ECEFF3] px-5">
            <button
              type="button"
              onClick={() => handleSelectNav(getDefaultViewForUser(authUser))}
              className="flex min-w-0 items-center gap-2.5 text-left"
            >
              <BrandMark
                src={settings.logoDataUrl || settings.appIconDataUrl}
                alt={`Logotipo ${settings.studioName || 'STAR STUDIO CAR'}`}
                className="h-7 w-7 shrink-0"
              />
              <span className="truncate whitespace-nowrap font-display text-sm font-extrabold tracking-tight text-[#111418]">
                {settings.studioName || 'STAR STUDIO CAR'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Fechar menu"
              className="rounded-md p-1 text-[#525B67] hover:bg-[#F0F2F5]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-3" aria-label="Navegação móvel">
            <div className="space-y-0.5">
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeView === item.id ||
                  (item.id === 'agendamentos' && activeView === 'agenda') ||
                  (item.id === 'lancamentos' && activeView === 'financeiro');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-[#F2F4F7] text-[#111418]'
                        : 'text-[#525B67] hover:bg-[#F7F8FA] hover:text-[#111418]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-[#9A5B13]' : 'text-[#6E7785]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span className="ml-2 shrink-0 font-mono text-xs text-[#6E7785] tabular-nums">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="my-3 border-t border-[#ECEFF3]" role="separator" />

            <div className="space-y-0.5">
              {utilityNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-[#F2F4F7] text-[#111418]'
                        : 'text-[#525B67] hover:bg-[#F7F8FA] hover:text-[#111418]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-[#9A5B13]' : 'text-[#6E7785]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.count !== undefined && (
                      <span className="ml-2 shrink-0 font-mono text-xs text-[#6E7785] tabular-nums">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>

          <div className="space-y-2.5 border-t border-[#ECEFF3] p-4 text-xs text-[#6E7785]">
            <button
              type="button"
              onClick={handleToggleDarkMode}
              aria-pressed={isDark}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F0F2F5]"
            >
              {isDark ? (
                <>
                  <Sun className="h-3.5 w-3.5 shrink-0 text-[#E5A95E]" />
                  <span className="whitespace-nowrap">Modo claro</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 shrink-0 text-[#525B67]" />
                  <span className="whitespace-nowrap">Modo noturno</span>
                </>
              )}
            </button>
            <PWAInstallButton
              variant="sidebar"
              studioName={settings.studioName}
              logoDataUrl={settings.appIconDataUrl || settings.logoDataUrl}
              onInstalled={() => showToast('Aplicativo instalado com sucesso')}
              onCopyLink={(url) => copyText(url, 'Link do aplicativo copiado')}
            />
            <div className="space-y-1.5 border-t border-[#ECEFF3] pt-2.5">
              <div className="min-w-0">
                <p className="truncate font-semibold text-[#111418]">{authUser.nome}</p>
                <p className="truncate text-[10.5px] text-[#6E7785]">
                  {authUser.perfil} · {authUser.email}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAccountModalOpen(true);
                  }}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md border border-[#E3E6EC] bg-[#FAFBFD] px-2 text-[11px] font-medium text-[#111418] transition-colors hover:bg-[#F0F2F5]"
                >
                  <KeyRound className="h-3 w-3 shrink-0 text-[#9A5B13]" />
                  <span className="truncate">Conta</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-[#E3E6EC] bg-white px-2.5 text-[11px] font-medium text-[#525B67] transition-colors hover:border-[#F8C2C2] hover:bg-[#FEE2E2] hover:text-[#B42318]"
                >
                  <LogOut className="h-3 w-3 shrink-0" />
                  <span>Sair</span>
                </button>
              </div>
              {/^https?:\/\//i.test(settings.mapsUrl.trim()) && (
                <a
                  href={settings.mapsUrl.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 pt-0.5 text-[11px] text-[#525B67] transition-colors hover:text-[#9A5B13]"
                >
                  <span>Localização no Maps</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              )}
            </div>
          </div>
        </aside>

        {/* Main Workspace Area */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Sticky Top Bar: Brand + Global Actions + Clean Operational Strip */}
          <header className="sticky top-0 z-30 border-b border-[#E3E6EC] bg-white/95 backdrop-blur-xs">
            <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Abrir menu"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E3E6EC] text-[#111418] hover:bg-[#F5F6F8] lg:hidden"
                >
                  <Menu className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectNav(getDefaultViewForUser(authUser))}
                  className="flex shrink-0 items-center gap-2.5 text-left"
                >
                  <BrandMark
                    src={settings.logoDataUrl || settings.appIconDataUrl}
                    alt={`Logotipo ${settings.studioName || 'STAR STUDIO CAR'}`}
                    className="h-7 w-7 shrink-0"
                  />
                  <span className="truncate whitespace-nowrap font-display text-sm font-extrabold tracking-tight text-[#111418]">
                    {settings.studioName || 'STAR STUDIO CAR'}
                  </span>
                </button>

                {/* Tablet / Mobile breadcrumb (desktop highlights active item) */}
                <span className="hidden text-[#CBD2DC] sm:inline lg:hidden" aria-hidden="true">
                  /
                </span>
                <span className="hidden truncate whitespace-nowrap text-sm font-medium text-[#525B67] sm:inline lg:hidden">
                  {VIEW_TITLES[activeView]}
                </span>
                {activeGestaoItem && (
                  <>
                    <span className="hidden text-[#CBD2DC] lg:inline" aria-hidden="true">
                      /
                    </span>
                    <span className="hidden truncate whitespace-nowrap text-xs font-semibold text-[#9A5B13] lg:inline">
                      {activeGestaoItem.label}
                    </span>
                  </>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setQuickSearchOpen(true)}
                  title="Busca rápida (Ctrl+K)"
                  aria-label="Busca rápida"
                  className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#F0F2F5] hover:text-[#111418] lg:min-w-[200px] lg:justify-between lg:px-3"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Search className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">Buscar</span>
                    <span className="hidden text-[#8A94A3] lg:inline">clientes, OS...</span>
                  </span>
                  <kbd className="hidden rounded border border-[#DCE0E6] bg-white px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#6E7785] lg:inline">
                    Ctrl+K
                  </kbd>
                </button>

                {/* Mobile/tablet theme toggle (on desktop it lives inside the account dropdown) */}
                <button
                  type="button"
                  onClick={handleToggleDarkMode}
                  title={isDark ? 'Mudar para modo claro' : 'Mudar para modo noturno'}
                  aria-label={isDark ? 'Mudar para modo claro' : 'Mudar para modo noturno'}
                  aria-pressed={isDark}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E3E6EC] bg-white text-[#525B67] transition-colors hover:bg-[#F5F6F8] hover:text-[#111418] lg:hidden"
                >
                  {isDark ? (
                    <Sun className="h-4 w-4 text-[#E5A95E]" />
                  ) : (
                    <Moon className="h-4 w-4" />
                  )}
                </button>

                <PWAInstallButton
                  variant="header-mobile"
                  studioName={settings.studioName}
                  logoDataUrl={settings.appIconDataUrl || settings.logoDataUrl}
                  onInstalled={() => showToast('Aplicativo instalado com sucesso')}
                  onCopyLink={(url) => copyText(url, 'Link do aplicativo copiado')}
                />

                {canUseEditor && canCreateEdit && (
                  <button
                    type="button"
                    onClick={handleCreateNew}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#111418] px-3 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-[#232932] sm:px-3.5"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span className="sm:hidden">Novo</span>
                    <span className="hidden sm:inline">Novo orçamento</span>
                  </button>
                )}

                {/* Consolidated Desktop Management Dropdown */}
                {utilityNavItems.length > 0 && (
                  <div ref={gestaoMenuRef} className="relative hidden lg:block">
                    <button
                      type="button"
                      onClick={() => {
                        setGestaoMenuOpen((prev) => !prev);
                        setUserMenuOpen(false);
                      }}
                      aria-expanded={gestaoMenuOpen}
                      aria-haspopup="menu"
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                        isGestaoActive
                          ? 'border-[#E6C79C] bg-[#FBF4EB] font-semibold text-[#9A5B13]'
                          : 'border-[#E3E6EC] bg-[#FAFBFD] text-[#111418] hover:bg-[#F0F2F5]'
                      }`}
                    >
                      <Settings
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isGestaoActive ? 'text-[#9A5B13]' : 'text-[#6E7785]'
                        }`}
                      />
                      <span>Gestão</span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                    </button>

                    {gestaoMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Menus administrativos"
                        className="absolute right-0 mt-1.5 w-56 rounded-xl border border-[#E3E6EC] bg-white p-1.5 shadow-lg"
                      >
                        <p className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold tracking-wider text-[#6E7785] uppercase">
                          Administração
                        </p>
                        {utilityNavItems.map((item) => {
                          const Icon = item.icon;
                          const isActive = activeView === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="menuitem"
                              onClick={() => handleSelectNav(item.id)}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                isActive
                                  ? 'bg-[#FBF4EB] font-semibold text-[#9A5B13]'
                                  : 'font-medium text-[#111418] hover:bg-[#F5F6F8]'
                              }`}
                            >
                              <Icon
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isActive ? 'text-[#9A5B13]' : 'text-[#6E7785]'
                                }`}
                              />
                              <span className="truncate">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Compact Desktop Account Dropdown */}
                <div ref={userMenuRef} className="relative hidden lg:block">
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen((prev) => !prev);
                      setGestaoMenuOpen(false);
                    }}
                    aria-expanded={userMenuOpen}
                    aria-haspopup="menu"
                    className="inline-flex h-9 max-w-[170px] items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-2.5 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F0F2F5]"
                  >
                    <span className="truncate">{authUser.nome.split(' ')[0]}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                  </button>

                  {userMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 mt-1.5 w-60 rounded-xl border border-[#E3E6EC] bg-white p-1.5 shadow-lg"
                    >
                      <div className="border-b border-[#ECEFF3] px-2.5 py-2">
                        <p className="truncate text-xs font-semibold text-[#111418]">
                          {authUser.nome}
                        </p>
                        <p className="truncate text-[11px] text-[#6E7785]">
                          {authUser.perfil} · {authUser.email}
                        </p>
                      </div>
                      <div className="py-1">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            setAccountModalOpen(true);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#111418] hover:bg-[#F5F6F8]"
                        >
                          <KeyRound className="h-3.5 w-3.5 shrink-0 text-[#9A5B13]" />
                          <span>Minha conta e senha</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            handleToggleDarkMode();
                            setUserMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#525B67] hover:bg-[#F5F6F8] hover:text-[#111418]"
                        >
                          {isDark ? (
                            <Sun className="h-3.5 w-3.5 shrink-0 text-[#E5A95E]" />
                          ) : (
                            <Moon className="h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                          )}
                          <span>{isDark ? 'Mudar para modo claro' : 'Mudar para modo noturno'}</span>
                        </button>
                        {/^https?:\/\//i.test(settings.mapsUrl.trim()) && (
                          <a
                            href={settings.mapsUrl.trim()}
                            target="_blank"
                            rel="noopener noreferrer"
                            role="menuitem"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#525B67] hover:bg-[#F5F6F8] hover:text-[#111418]"
                          >
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#6E7785]" />
                            <span>Localização no Maps</span>
                          </a>
                        )}
                      </div>
                      <div className="border-t border-[#ECEFF3] pt-1">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            void handleLogout();
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#B42318] hover:bg-[#FEE2E2]"
                        >
                          <LogOut className="h-3.5 w-3.5 shrink-0" />
                          <span>Sair do sistema</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Clean Desktop Operational Navigation Bar (no historical totals) */}
            <nav
              aria-label="Navegação operacional"
              className="hidden border-t border-[#ECEFF3] bg-white lg:block"
            >
              <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-6 lg:px-8">
                <div className="flex min-w-0 items-center gap-1">
                  {primaryNavItems.map((item) => {
                    const Icon = item.icon;
                    const isActive =
                      activeView === item.id ||
                      (item.id === 'agendamentos' && activeView === 'agenda') ||
                      (item.id === 'lancamentos' && activeView === 'financeiro');
                    const pending =
                      typeof item.pendingCount === 'number' && item.pendingCount > 0
                        ? item.pendingCount
                        : null;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={item.label}
                        onClick={() => handleSelectNav(item.id)}
                        className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2.5 text-xs whitespace-nowrap transition-colors xl:px-3 xl:text-[13px] ${
                          isActive
                            ? 'border-[#9A5B13] font-semibold text-[#111418]'
                            : 'border-transparent font-medium text-[#525B67] hover:border-[#D4D9E2] hover:text-[#111418]'
                        }`}
                      >
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'text-[#9A5B13]' : 'text-[#6E7785]'
                          }`}
                        />
                        <span>{item.shortLabel || item.label}</span>
                        {pending !== null && (
                          <span
                            title={`${pending} pendente(s)`}
                            className="ml-0.5 rounded bg-[#FBF4EB] px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold text-[#9A5B13] tabular-nums"
                          >
                            {pending}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </nav>
          </header>

          {/* Content Viewport */}
          <main className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 px-3 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8">
            {activeView === 'inicio' && canAccessView(authUser, 'inicio') && (
              <DashboardView
                permissions={userPerms ?? undefined}
                isAdmin={isAdminUser}
                settings={settings}
                onNavigate={handleSelectNav}
                onOpenDbOsInEditor={handleOpenDbOsInEditor}
                onCreateNewVoucher={handleCreateNew}
                onCreateForDate={(iso) => createFreshForDate(iso, { recordType: 'agendamento' })}
                onNotify={showToast}
                onCreateQuoteForFollowUp={(prefill) =>
                  createFreshForDate(todayISO(), {
                    customerName: prefill.customerName,
                    customerPhone: prefill.customerPhone,
                    vehicleModel: prefill.vehicleModel,
                    vehiclePlate: prefill.vehiclePlate,
                    recordType: 'orcamento',
                  })
                }
                onCountsLoaded={setDbCounts}
              />
            )}

            {activeView === 'veiculos' && canAccessView(authUser, 'veiculos') && (
              <VehiclesView
                canCreateEdit={canCreateEdit}
                canDelete={canDelete}
                canUseEditor={canUseEditor}
                onCreateVoucherForVehicle={handleCreateForClient}
                onNotify={showToast}
                onDataChanged={refreshDbCounts}
              />
            )}

            {activeView === 'produtos' && canAccessView(authUser, 'produtos') && (
              <ProductsView
                canCreateEdit={canCreateEdit}
                canDelete={canDelete}
                canViewFinance={canViewFinance}
                onNotify={showToast}
                onDataChanged={refreshDbCounts}
              />
            )}

            {activeView === 'agendamentos' && canAccessView(authUser, 'agendamentos') && (
              <AgendamentosDbView
                canCreateEdit={canCreateEdit}
                canDelete={canDelete}
                canUseEditor={canUseEditor}
                canViewFinance={canViewFinance}
                canConvertToOs={isAdminUser || (canViewOs && canCreateEdit)}
                onOpenVoucherPrefill={handleCreateForClient}
                onNotify={showToast}
                onDataChanged={refreshDbCounts}
                localCount={appointments.length}
                localCalendarSlot={
                  <AgendaView
                    appointments={appointments}
                    settings={settings}
                    activeAppointmentId={draft.id}
                    onEdit={handleEditFromAgenda}
                    onCreateNew={handleCreateNew}
                    onCreateForDate={(iso) => createFreshForDate(iso, { recordType: 'agendamento' })}
                    onDuplicate={handleDuplicateAppointment}
                    onConvertQuote={handleConvertQuoteById}
                    onDelete={handleDeleteAppointment}
                    onStatusChange={handleStatusChange}
                    onPaymentStatusChange={handlePaymentStatusChange}
                    onCopyText={copyText}
                  />
                }
              />
            )}

            {activeView === 'os' && canAccessView(authUser, 'os') && (
              <ServiceOrdersView
                canCreateEdit={canCreateEdit}
                canViewFinance={canViewFinance}
                canUseEditor={canUseEditor}
                settings={settings}
                emitente={dbEmitente}
                onOpenDbOsInEditor={handleOpenDbOsInEditor}
                onNotify={showToast}
                onDataChanged={refreshDbCounts}
              />
            )}

            {activeView === 'lancamentos' && canAccessView(authUser, 'lancamentos') && (
              <LancamentosView
                canCreateEdit={canCreateEdit}
                canDelete={canDelete}
                canViewFinance={canViewFinance}
                onNotify={showToast}
                onDataChanged={refreshDbCounts}
                localFinanceSlot={
                  canViewFinance ? (
                    <FinanceView
                      canCreateEdit={canCreateEdit}
                      canDelete={canDelete}
                      canExportSql={canExportSql}
                      appointments={appointments}
                      expenses={expenses}
                      onAddExpense={handleAddExpense}
                      onDeleteExpense={handleDeleteExpense}
                      onNotify={(m) => showToast(m)}
                    />
                  ) : undefined
                }
              />
            )}

            {activeView === 'editor' && canAccessView(authUser, 'editor') && (
              <AppointmentEditorView
                draft={draft}
                appointments={appointments}
                catalog={services}
                settings={settings}
                hasUnsavedChanges={hasUnsavedChanges}
                isExistingInAgenda={Boolean(savedMatch)}
                canCreateEdit={canCreateEdit}
                canDelete={canDelete}
                canViewFinance={canViewFinance}
                canViewOs={canViewOs}
                onChange={handleDraftChange}
                onRecordTypeChange={handleRecordTypeChange}
                onConvertQuote={handleConvertCurrentDraftQuote}
                onSave={handleSaveDraft}
                onNewQuote={handleCreateNew}
                onSelectAppointment={handleEditFromAgenda}
                onOpenDbOsInEditor={handleOpenDbOsInEditor}
                onNavigateToView={handleSelectNav}
                onDataChanged={refreshDbCounts}
                onOpenImportModal={() => setImportModalOpen(true)}
                onCopyText={copyText}
                onNotify={showToast}
              />
            )}

            {activeView === 'agenda' && canAccessView(authUser, 'agendamentos') && (
              <AgendaView
                appointments={appointments}
                settings={settings}
                activeAppointmentId={draft.id}
                onEdit={handleEditFromAgenda}
                onCreateNew={handleCreateNew}
                onCreateForDate={(iso) => createFreshForDate(iso, { recordType: 'agendamento' })}
                onDuplicate={handleDuplicateAppointment}
                onConvertQuote={handleConvertQuoteById}
                onDelete={handleDeleteAppointment}
                onStatusChange={handleStatusChange}
                onPaymentStatusChange={handlePaymentStatusChange}
                onCopyText={copyText}
              />
            )}

            {activeView === 'clientes' && canAccessView(authUser, 'clientes') && (
              <ClientsView
                canCreateEdit={canCreateEdit}
                canDelete={canDelete}
                canViewFinance={canViewFinance}
                canExportSql={canExportSql}
                canUseEditor={canUseEditor}
                canViewOs={canViewOs}
                appointments={appointments}
                settings={settings}
                onCreateForClient={handleCreateForClient}
                onOpenAppointment={handleEditFromAgenda}
                onOpenDbOsInEditor={handleOpenDbOsInEditor}
                onCopyText={copyText}
                onNotify={showToast}
                onDbTotalChange={handleClientsDbTotalChange}
              />
            )}

            {activeView === 'financeiro' &&
              canAccessView(authUser, 'lancamentos') &&
              canViewFinance && (
                <FinanceView
                  canCreateEdit={canCreateEdit}
                  canDelete={canDelete}
                  canExportSql={canExportSql}
                  appointments={appointments}
                  expenses={expenses}
                  onAddExpense={handleAddExpense}
                  onDeleteExpense={handleDeleteExpense}
                  onNotify={(m) => showToast(m)}
                />
              )}

            {activeView === 'servicos' && canAccessView(authUser, 'servicos') && (
              <ServicesCatalogView
                canCreateEdit={canCreateEdit}
                canDelete={canDelete}
                canViewFinance={canViewFinance}
                services={services}
                onAdd={handleAddService}
                onUpdate={handleUpdateService}
                onDelete={handleDeleteService}
                onRestoreDefaults={handleRestoreDefaultServices}
                onReplaceCatalogFromSql={handleReplaceServicesCatalog}
                onDataChanged={refreshDbCounts}
                onNotify={showToast}
              />
            )}

            {(activeView === 'relatorios' || activeView === 'relatorio-mei') &&
              canAccessView(authUser, activeView) && (
                <ReportsHubView
                  permissions={userPerms ?? undefined}
                  isAdmin={isAdminUser}
                  canViewFinance={canViewFinance}
                  initialTab={activeView === 'relatorio-mei' ? 'mei' : undefined}
                  onNotify={showToast}
                />
              )}

            {activeView === 'area-cliente' && canAccessView(authUser, 'area-cliente') && (
              <AdminClientAreaView
                canCreateEdit={canCreateEdit}
                canViewFinance={canViewFinance}
                onNotify={showToast}
                onDataChanged={refreshDbCounts}
                onCopyText={copyText}
              />
            )}

            {activeView === 'site-cms' && canAccessView(authUser, 'site-cms') && (
              <AdminSiteCmsView
                canCreateEdit={canCreateEdit}
                studioLogoFallback={settings.logoDataUrl || settings.appIconDataUrl}
                onNotify={showToast}
                onDataChanged={refreshDbCounts}
                onNavigateView={(v) => handleSelectNav(v)}
              />
            )}

            {activeView === 'configuracoes' && canAccessView(authUser, 'configuracoes') && (
              <StudioSettingsView
                isAdmin={isAdminUser}
                canCreateEdit={canCreateEdit}
                canExportSql={canExportSql}
                settings={settings}
                dbEmitente={dbEmitente}
                themeMode={themeMode}
                appIconSyncedOnServer={appIconSyncedOnServer}
                onAppIconServerSync={(version, synced) => {
                  if (version) setAppIconVersion(version);
                  setAppIconSyncedOnServer(synced);
                }}
                onThemeModeChange={setThemeMode}
                onChange={handleSettingsChange}
                onSaveEmitenteToDb={handleSaveEmitenteToDb}
                onReloadEmitenteFromDb={handleReloadEmitenteFromDb}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onNotify={showToast}
              />
            )}

            {activeView === 'usuarios' && isAdminUser && (
              <UsersView currentUserId={authUser.idUsuarios} onNotify={showToast} />
            )}
          </main>
        </div>
      </div>

      {/* Hidden A4 printable Ordem de Serviço */}
      <div className="print-only-sheet hidden">
        <ServiceOrderVoucher appointment={draft} settings={settings} />
      </div>

      {/* WhatsApp Message Importer Modal */}
      <ImportMessageModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        catalog={services}
        onApply={handleApplyImportedMessage}
      />

      {/* Account credentials / password change modal */}
      {accountModalOpen && (
        <AccountModal
          user={authUser}
          onClose={() => setAccountModalOpen(false)}
          onUpdated={(updated) => {
            setAuthUser(updated);
            showToast('Dados de acesso atualizados com sucesso');
          }}
        />
      )}

      {/* Global Quick Search Modal (Ctrl+K) */}
      <QuickSearchModal
        open={quickSearchOpen}
        canViewFinance={canViewFinance}
        onClose={() => setQuickSearchOpen(false)}
        onSelectOs={(idOs) => void handleOpenSearchOs(idOs)}
        onSelectClient={() => handleSelectNav('clientes')}
        onSelectVehicle={() => handleSelectNav('veiculos')}
      />

      {/* OS Detail Modal triggered from Quick Search */}
      {searchOsId !== null && (
        <OsDetailModal
          os={searchOsDetail}
          loading={searchOsLoading}
          error={searchOsError}
          canViewFinance={canViewFinance}
          canCreateEdit={canCreateEdit}
          settings={settings}
          emitente={dbEmitente}
          onClose={() => setSearchOsId(null)}
          onOpenInEditor={
            canUseEditor
              ? (detail) => {
                  setSearchOsId(null);
                  handleOpenDbOsInEditor(detail);
                }
              : undefined
          }
        />
      )}

      {/* Offline indicator for PWA */}
      <OfflineIndicator />

      {/* Accessible toast feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`no-print fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
            toast.isError
              ? 'bg-[#B91C1C]'
              : 'bg-[#111418] dark:border dark:border-[#2E3747] dark:bg-[#1E2532]'
          }`}
        >
          {!toast.isError && <Check className="h-3.5 w-3.5 text-[#4ADE80]" />}
          <span>{toast.message}</span>
        </div>
      )}
    </>
  );
}
