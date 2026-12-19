import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  Camera,
  Car,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  History,
  Home,
  KeyRound,
  ListChecks,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Moon,
  Phone,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  Wrench,
  X,
  AlertCircle,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { OsBeforeAfterGallery } from './OsBeforeAfterGallery';
import {
  type ClientAgendamentoRecord,
  type ClientCatalogService,
  type ClientDashboardPayload,
  type ClientMaintenanceAlert,
  type ClientOrcamentoRecord,
  type ClientPortalPublicInfo,
  type ClientPortalSettings,
  type ClientPortalUser,
  type ClientServiceOrderRecord,
  type ClientVehicleRecord,
  type ExistingClientRegistrationCheck,
  changeClientPassword,
  checkExistingClientRegistration,
  createClientVehicle,
  deleteClientVehicle,
  fetchClientAgendamentos,
  fetchClientCatalogServices,
  fetchClientDashboard,
  fetchClientOrcamentos,
  fetchClientPortalPublicInfo,
  fetchClientServiceOrders,
  fetchClientVehicles,
  loginClientPortal,
  logoutClientPortal,
  lookupCep,
  registerClientPortal,
  requestClientAgendamento,
  cancelClientAgendamento,
  resetClientPassword,
  respondClientOrcamento,
  restoreClientPortalSession,
  setClientUnauthorizedHandler,
  updateClientProfile,
  updateClientVehicle,
  fetchClientDataByUpdateToken,
  submitClientUpdateViaToken,
} from '../utils/clientPortalApi';

type PortalTab =
  | 'inicio'
  | 'meus-dados'
  | 'meus-veiculos'
  | 'servicos-historico'
  | 'orcamentos'
  | 'agendamentos'
  | 'alterar-senha';

type AuthScreenMode = 'auth' | 'register' | 'forgot';

interface DraftVehicleForm {
  key: string;
  montadora: string;
  carro: string;
  anoFabricacao: string;
  anoModelo: string;
  cor: string;
  placa: string;
  tipo: string;
}

interface ClientPortalViewProps {
  studioNameFallback: string;
  logoSrc?: string;
  isDark: boolean;
  onToggleDarkMode: () => void;
  onSwitchToAdminLogin?: () => void;
  allowBackToAdmin?: boolean;
}

function fmtMoney(v: number): string {
  return (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  const clean = iso.slice(0, 10);
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function maskPhone(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function maskCpf(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function maskCep(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}

function maskPlate(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8);
}

function makeEmptyVehicle(): DraftVehicleForm {
  return {
    key: `v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    montadora: '',
    carro: '',
    anoFabricacao: '',
    anoModelo: '',
    cor: '',
    placa: '',
    tipo: 'Carro',
  };
}

function statusTone(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('aprovado') || s.includes('faturado') || s.includes('finalizado') || s.includes('conclu')) {
    return 'border-[#B8E3CB] bg-[#ECFDF3] text-[#0E7A46]';
  }
  if (s.includes('confirmado') || s.includes('andamento')) {
    return 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]';
  }
  if (s.includes('cancelado') || s.includes('recusado') || s.includes('expirado')) {
    return 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]';
  }
  return 'border-[#F2D3A4] bg-[#FEF6EB] text-[#9A5B13]';
}

function normPlate(p?: string | null): string {
  return String(p ?? '')
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase();
}

function buildWhatsAppUrl(phone: string | undefined, message: string): string | null {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(message)}`;
}

function isOrderCompleted(status: string): boolean {
  const s = status.toLowerCase();
  return (
    s.includes('finalizado') ||
    s.includes('conclu') ||
    s.includes('faturado') ||
    s.includes('entregue')
  );
}

function isOrderCanceled(status: string): boolean {
  return status.toLowerCase().includes('cancelado');
}

function getPostServiceCareTips(servicos: Array<{ nome: string }>): Array<{ title: string; tip: string }> {
  const text = servicos.map((s) => s.nome.toLowerCase()).join(' ');
  const tips: Array<{ title: string; tip: string }> = [];

  if (text.includes('vitrific') || text.includes('coating') || text.includes('cerâmic') || text.includes('ceramic')) {
    tips.push({
      title: 'Vitrificação / Proteção cerâmica',
      tip: 'Evite molhar o veículo nas primeiras 24h e não utilize produtos químicos fortes ou lavagem em rolo nos primeiros 7 dias (período de cura).',
    });
  }
  if (text.includes('ppf')) {
    tips.push({
      title: 'Película PPF',
      tip: 'Evite direcionar jato de alta pressão diretamente nas bordas da película e faça revisão periódica se notar pequenas bolhas iniciais.',
    });
  }
  if (text.includes('poliment') || text.includes('espelhament') || text.includes('correç')) {
    tips.push({
      title: 'Polimento / Correção de pintura',
      tip: 'Prefira lavagens manuais com shampoo neutro e luva de microfibra para evitar micro-riscos e manter o brilho.',
    });
  }
  if (text.includes('higieniz') || text.includes('couro') || text.includes('banco') || text.includes('ozôn') || text.includes('ozon')) {
    tips.push({
      title: 'Higienização / Bancos em couro',
      tip: 'Mantenha o interior arejado após o atendimento e evite produtos à base de silicone nos bancos em couro.',
    });
  }
  if (text.includes('insulfilm') || text.includes('película') || text.includes('pelicula')) {
    tips.push({
      title: 'Película / Insulfilm',
      tip: 'Evite abrir os vidros pelos primeiros 3 dias para garantir a fixação completa da película.',
    });
  }
  if (tips.length === 0 && (text.includes('lavagem') || text.includes('motor') || text.includes('detalh'))) {
    tips.push({
      title: 'Conservação pós-lavagem',
      tip: 'Para prolongar o acabamento, prefira shampoo automotivo neutro e secagem com pano de microfibra limpo.',
    });
  }

  return tips;
}

export function ClientPortalView({
  studioNameFallback,
  logoSrc,
  isDark,
  onToggleDarkMode,
  onSwitchToAdminLogin,
  allowBackToAdmin = true,
}: ClientPortalViewProps) {
  const [publicInfo, setPublicInfo] = useState<ClientPortalPublicInfo>({
    studioName: studioNameFallback || 'STAR STUDIO CAR',
    whatsapp: '',
    cidade: '',
    portalSettings: {
      allowCustomerQuoteApproval: true,
      allowSelfRegistration: true,
      allowScheduleRequests: true,
    },
  });

  const [checkingSession, setCheckingSession] = useState(true);
  const [user, setUser] = useState<ClientPortalUser | null>(null);
  const [settings, setSettings] = useState<ClientPortalSettings>({
    allowCustomerQuoteApproval: true,
    allowSelfRegistration: true,
    allowScheduleRequests: true,
  });

  const [authMode, setAuthMode] = useState<AuthScreenMode>('auth');
  const [toast, setToast] = useState<{ id: number; message: string; isError?: boolean } | null>(null);

  const showToast = useCallback((message: string, isError = false) => {
    const id = Date.now();
    setToast({ id, message, isError });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3400);
  }, []);

  // Boot: restore session from HttpOnly remember-me cookie if present & load public info
  useEffect(() => {
    let active = true;
    Promise.all([fetchClientPortalPublicInfo(), restoreClientPortalSession()]).then(
      ([pub, restored]) => {
        if (!active) return;
        setPublicInfo(pub);
        setSettings(pub.portalSettings);
        if (restored) {
          setUser(restored.user);
          setSettings(restored.portalSettings);
        }
        setCheckingSession(false);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  const [updateTokenParam, setUpdateTokenParam] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const tok = new URLSearchParams(window.location.search).get('update_token')?.trim().toLowerCase();
    return tok || null;
  });
  const [updateTokenLoading, setUpdateTokenLoading] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const tok = new URLSearchParams(window.location.search).get('update_token')?.trim().toLowerCase();
    return Boolean(tok && /^[a-f0-9]{64}$/.test(tok));
  });
  const [updateTokenData, setUpdateTokenData] = useState<{
    cliente: {
      idClientes: number;
      numero_cadastro: number;
      nomeCliente: string;
      documento: string;
      telefone: string;
      celular: string;
      email: string;
      cep: string;
      rua: string;
      numero: string;
      complemento: string;
      bairro: string;
      cidade: string;
      estado: string;
      hasPortal: boolean;
      portalStatus: string;
    };
    vehicles: ClientVehicleRecord[];
  } | null>(null);
  const [updateTokenError, setUpdateTokenError] = useState('');
  const [updateTokenSubmitError, setUpdateTokenSubmitError] = useState('');
  const [updateTokenForm, setUpdateTokenForm] = useState({
    nomeCliente: '',
    telefone: '',
    email: '',
    cep: '',
    rua: '',
    numero: '',
    complemento: '',
    bairro: '',
    cidade: '',
    estado: '',
    novaSenha: '',
    confirmarSenha: '',
  });
  const [updateTokenVehicles, setUpdateTokenVehicles] = useState<
    Array<{
      idCarros: number;
      montadora: string;
      carro: string;
      cor: string;
      anoFabricacao: string;
      anoModelo: string;
      placa: string;
    }>
  >([]);
  const [updateTokenSubmitting, setUpdateTokenSubmitting] = useState(false);
  const [updateTokenSuccess, setUpdateTokenSuccess] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawTok = params.get('update_token');
    if (!rawTok || !rawTok.trim()) return;
    const tok = rawTok.trim().toLowerCase();
    setUpdateTokenParam(tok);
    if (!/^[a-f0-9]{64}$/.test(tok)) {
      setUpdateTokenLoading(false);
      setUpdateTokenError('Link de atualização inválido.');
      return;
    }
    setUpdateTokenLoading(true);
    fetchClientDataByUpdateToken(tok)
      .then((res) => {
        setUpdateTokenData(res);
        setUpdateTokenForm({
          nomeCliente: res.cliente.nomeCliente,
          telefone: res.cliente.celular || res.cliente.telefone,
          email: res.cliente.email,
          cep: res.cliente.cep,
          rua: res.cliente.rua,
          numero: res.cliente.numero,
          complemento: res.cliente.complemento,
          bairro: res.cliente.bairro,
          cidade: res.cliente.cidade,
          estado: res.cliente.estado,
          novaSenha: '',
          confirmarSenha: '',
        });
        setUpdateTokenVehicles(
          (res.vehicles || []).map((v) => ({
            idCarros: v.idCarros,
            montadora: v.montadora || '',
            carro: v.carro || '',
            cor: v.cor || '',
            anoFabricacao: v.anoFabricacao || '',
            anoModelo: v.anoModelo || '',
            placa: v.placa || '',
          }))
        );
      })
      .catch((err) => {
        setUpdateTokenError(err instanceof Error ? err.message : 'Link inválido ou expirado.');
      })
      .finally(() => {
        setUpdateTokenLoading(false);
      });
  }, []);

  useEffect(() => {
    setClientUnauthorizedHandler(() => {
      setUser(null);
      setAuthMode('auth');
      showToast('Sua sessão expirou. Entre novamente.', true);
    });
    return () => setClientUnauthorizedHandler(null);
  }, [showToast]);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginShowPassword, setLoginShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Forgot password state
  const [recEmail, setRecEmail] = useState('');
  const [recCodigo, setRecCodigo] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recLoading, setRecLoading] = useState(false);
  const [recError, setRecError] = useState('');
  const [recSuccess, setRecSuccess] = useState('');

  // 4-step Registration wizard state
  const [regStep, setRegStep] = useState<1 | 2 | 3 | 4>(1);
  const [regError, setRegError] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);
  const [cepFeedback, setCepFeedback] = useState('');
  const [termsOpen, setTermsOpen] = useState(false);

  const [regNome, setRegNome] = useState('');
  const [regTelefone, setRegTelefone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regCpf, setRegCpf] = useState('');
  const [regSenha, setRegSenha] = useState('');
  const [regConfirmSenha, setRegConfirmSenha] = useState('');

  const [regCep, setRegCep] = useState('');
  const [regRua, setRegRua] = useState('');
  const [regNumero, setRegNumero] = useState('');
  const [regComplemento, setRegComplemento] = useState('');
  const [regBairro, setRegBairro] = useState('');
  const [regCidade, setRegCidade] = useState('');
  const [regEstado, setRegEstado] = useState('');

  const [regVehicles, setRegVehicles] = useState<DraftVehicleForm[]>([makeEmptyVehicle()]);
  const [regTermsAccepted, setRegTermsAccepted] = useState(false);
  const [regLookupLoading, setRegLookupLoading] = useState(false);
  const [regLookupResult, setRegLookupResult] = useState<ExistingClientRegistrationCheck | null>(null);
  const [regKeepExistingAddress, setRegKeepExistingAddress] = useState(false);
  const [regKeepExistingVehicles, setRegKeepExistingVehicles] = useState(false);

  // Authenticated portal navigation & data
  const [activeTab, setActiveTab] = useState<PortalTab>('inicio');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loadingData, setLoadingData] = useState(false);

  const [dashboard, setDashboard] = useState<ClientDashboardPayload | null>(null);
  const [vehicles, setVehicles] = useState<ClientVehicleRecord[]>([]);
  const [orders, setOrders] = useState<ClientServiceOrderRecord[]>([]);
  const [orcamentos, setOrcamentos] = useState<ClientOrcamentoRecord[]>([]);
  const [agendamentos, setAgendamentos] = useState<ClientAgendamentoRecord[]>([]);
  const [catalogServices, setCatalogServices] = useState<ClientCatalogService[]>([]);

  // Meus Dados form
  const [profileForm, setProfileForm] = useState({
    nomeCliente: '',
    telefone: '',
    email: '',
    cep: '',
    rua: '',
    numero: '',
    complemento: '',
    bairro: '',
    cidade: '',
    estado: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileCepLoading, setProfileCepLoading] = useState(false);

  // Vehicle modal state
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<ClientVehicleRecord | null>(null);
  const [vehicleForm, setVehicleForm] = useState({
    montadora: '',
    carro: '',
    anoFabricacao: '',
    anoModelo: '',
    cor: '',
    placa: '',
    tipo: 'Carro',
    bancoCouro: 'Não',
    status: 'ativo' as 'ativo' | 'inativo',
  });
  const [savingVehicle, setSavingVehicle] = useState(false);
  const [vehicleStatusFilter, setVehicleStatusFilter] = useState<'todos' | 'ativo' | 'inativo'>('todos');
  const [dossierVehicle, setDossierVehicle] = useState<ClientVehicleRecord | null>(null);

  // Service detail & unified history filters
  const [selectedOrder, setSelectedOrder] = useState<ClientServiceOrderRecord | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyVehicleFilter, setHistoryVehicleFilter] = useState('todos');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'todos' | 'em-andamento' | 'concluidos'>('todos');
  const [historyYearFilter, setHistoryYearFilter] = useState('todos');

  // Quote action modal
  const [selectedOrcamento, setSelectedOrcamento] = useState<ClientOrcamentoRecord | null>(null);
  const [quoteActionType, setQuoteActionType] = useState<'aprovar' | 'recusar' | null>(null);
  const [quotePrefDate, setQuotePrefDate] = useState('');
  const [quotePrefTime, setQuotePrefTime] = useState('09:00');
  const [quoteRejectReason, setQuoteRejectReason] = useState('');
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);

  // Schedule request modal
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleForm, setScheduleForm] = useState({
    carro_id: 0,
    servico_id: 0,
    data: new Date().toISOString().slice(0, 10),
    horario: '09:00',
    observacoes: '',
  });
  const [scheduleSubmitting, setScheduleSubmitting] = useState(false);

  // Change password form
  const [passForm, setPassForm] = useState({
    senhaAtual: '',
    novaSenha: '',
    confirmarSenha: '',
  });
  const [passSubmitting, setPassSubmitting] = useState(false);

  const syncProfileFormFromUser = useCallback((u: ClientPortalUser) => {
    setProfileForm({
      nomeCliente: u.nomeCliente,
      telefone: u.celular || u.telefone,
      email: u.email,
      cep: maskCep(u.cep),
      rua: u.rua,
      numero: u.numero,
      complemento: u.complemento,
      bairro: u.bairro,
      cidade: u.cidade,
      estado: u.estado,
    });
  }, []);

  const loadAllPortalData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [dash, veh, ord, orc, ag, cat] = await Promise.all([
        fetchClientDashboard(),
        fetchClientVehicles(),
        fetchClientServiceOrders(),
        fetchClientOrcamentos(),
        fetchClientAgendamentos(),
        fetchClientCatalogServices(),
      ]);
      setDashboard(dash);
      setSettings(dash.settings);
      setVehicles(veh.vehicles);
      setOrders(ord.orders);
      setOrcamentos(orc.orcamentos);
      setAgendamentos(ag.agendamentos);
      setCatalogServices(cat.services);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar dados do portal.', true);
    } finally {
      setLoadingData(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!user) return;
    syncProfileFormFromUser(user);
    void loadAllPortalData();
  }, [user, syncProfileFormFromUser, loadAllPortalData]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (!loginEmail.trim() || !loginPassword) {
      setLoginError('Informe seu e-mail e sua senha.');
      return;
    }
    setLoginLoading(true);
    try {
      const res = await loginClientPortal({
        email: loginEmail.trim(),
        password: loginPassword,
        rememberMe,
      });
      setSettings(res.portalSettings);
      setUser(res.user);
      setActiveTab('inicio');
      showToast(`Bem-vindo, ${res.user.nomeCliente.split(' ')[0]}!`);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Não foi possível entrar.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecError('');
    setRecSuccess('');
    setRecLoading(true);
    try {
      const res = await resetClientPassword({
        email: recEmail.trim(),
        codigo: recCodigo.trim(),
        novaSenha: recNewPassword,
      });
      setRecSuccess(res.message);
      setLoginEmail(recEmail.trim());
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Erro ao redefinir senha.');
    } finally {
      setRecLoading(false);
    }
  };

  const handleRegCepLookup = async (rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8) {
      setCepFeedback('Digite os 8 dígitos do CEP para buscar.');
      return;
    }
    setCepLoading(true);
    setCepFeedback('');
    try {
      const addr = await lookupCep(digits);
      setRegCep(addr.cep);
      if (addr.logradouro) setRegRua(addr.logradouro);
      if (addr.bairro) setRegBairro(addr.bairro);
      if (addr.localidade) setRegCidade(addr.localidade);
      if (addr.uf) setRegEstado(addr.uf);
      setCepFeedback('Endereço preenchido pelo ViaCEP. Confira ou edite se precisar.');
    } catch (err) {
      setCepFeedback(
        err instanceof Error ? err.message : 'CEP não encontrado. Preencha manualmente.'
      );
    } finally {
      setCepLoading(false);
    }
  };

  const handleProfileCepLookup = async (rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8) {
      showToast('Informe um CEP com 8 dígitos.', true);
      return;
    }
    setProfileCepLoading(true);
    try {
      const addr = await lookupCep(digits);
      setProfileForm((prev) => ({
        ...prev,
        cep: addr.cep,
        rua: addr.logradouro || prev.rua,
        bairro: addr.bairro || prev.bairro,
        cidade: addr.localidade || prev.cidade,
        estado: addr.uf || prev.estado,
      }));
      showToast('Endereço atualizado pelo ViaCEP.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'CEP não encontrado.', true);
    } finally {
      setProfileCepLoading(false);
    }
  };

  const applyRegistrationLookupResult = useCallback((res: ExistingClientRegistrationCheck) => {
    setRegLookupResult(res);
    if (res.status === 'adm_only') {
      if (res.prefillAddress) {
        setRegCep((prev) => prev || res.prefillAddress?.cep || '');
        setRegRua((prev) => prev || res.prefillAddress?.rua || '');
        setRegNumero((prev) => prev || res.prefillAddress?.numero || '');
        setRegComplemento((prev) => prev || res.prefillAddress?.complemento || '');
        setRegBairro((prev) => prev || res.prefillAddress?.bairro || '');
        setRegCidade((prev) => prev || res.prefillAddress?.cidade || '');
        setRegEstado((prev) => prev || res.prefillAddress?.estado || '');
        setCepFeedback((prev) => prev || 'Endereço recuperado do seu cadastro no estúdio.');
        setRegKeepExistingAddress(false);
      } else if (res.existingHasAddress) {
        setRegKeepExistingAddress(true);
      }

      if (res.prefillVehicles && res.prefillVehicles.length > 0) {
        const prefilled = res.prefillVehicles;
        setRegVehicles((prev) => {
          const untouched = prev.length === 1 && !prev[0].carro.trim() && !prev[0].placa.trim();
          if (!untouched) return prev;
          return prefilled.map((v, idx) => ({
            key: `prefill-${idx}-${Date.now()}`,
            montadora: v.montadora,
            carro: v.carro,
            anoFabricacao: v.anoFabricacao,
            anoModelo: v.anoModelo,
            cor: v.cor,
            placa: v.placa,
            tipo: v.tipo || 'Carro',
          }));
        });
        setRegKeepExistingVehicles(false);
      } else if ((res.existingVehiclesCount ?? 0) > 0) {
        setRegKeepExistingVehicles(true);
      }
    } else {
      setRegKeepExistingAddress(false);
      setRegKeepExistingVehicles(false);
    }
  }, []);

  useEffect(() => {
    if (user || authMode !== 'register') return;
    const trimmedEmail = regEmail.trim();
    const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail);
    const hasValidPhone = regTelefone.replace(/\D/g, '').length >= 10;
    const hasValidCpf = regCpf.replace(/\D/g, '').length === 11;

    if (!hasValidEmail && !hasValidPhone && !hasValidCpf) {
      setRegLookupResult(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setRegLookupLoading(true);
      try {
        const res = await checkExistingClientRegistration({
          email: hasValidEmail ? trimmedEmail : undefined,
          telefone: hasValidPhone ? regTelefone.trim() : undefined,
          documento: hasValidCpf ? regCpf.trim() : undefined,
        });
        if (!cancelled) {
          applyRegistrationLookupResult(res);
        }
      } catch {
        // Ignore transient lookup failures while typing
      } finally {
        if (!cancelled) setRegLookupLoading(false);
      }
    }, 420);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user, authMode, regEmail, regTelefone, regCpf, applyRegistrationLookupResult]);

  const handleManualCheckExisting = async () => {
    setRegError('');
    const trimmedEmail = regEmail.trim();
    const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail);
    const hasValidPhone = regTelefone.replace(/\D/g, '').length >= 10;
    const hasValidCpf = regCpf.replace(/\D/g, '').length === 11;

    if (!hasValidEmail && !hasValidPhone && !hasValidCpf) {
      setRegError('Digite seu telefone com DDD, CPF ou e-mail para pesquisarmos seu cadastro.');
      return;
    }

    setRegLookupLoading(true);
    try {
      const res = await checkExistingClientRegistration({
        email: hasValidEmail ? trimmedEmail : undefined,
        telefone: hasValidPhone ? regTelefone.trim() : undefined,
        documento: hasValidCpf ? regCpf.trim() : undefined,
      });
      applyRegistrationLookupResult(res);
      if (res.status === 'not_found') {
        showToast('Nenhum cadastro anterior encontrado. Continue preenchendo seus dados.');
      }
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Não foi possível verificar seu cadastro.');
    } finally {
      setRegLookupLoading(false);
    }
  };

  const switchFromRegisterToLogin = (check: ExistingClientRegistrationCheck | null) => {
    setLoginError('');
    if (check?.matchedBy.includes('email') && regEmail.trim()) {
      setLoginEmail(regEmail.trim());
    }
    setAuthMode('auth');
  };

  const switchFromRegisterToForgot = (check: ExistingClientRegistrationCheck | null) => {
    setRecError('');
    setRecSuccess('');
    if (check?.matchedBy.includes('email') && regEmail.trim()) {
      setRecEmail(regEmail.trim());
    } else {
      setRecEmail('');
    }
    setRecCodigo('');
    setAuthMode('forgot');
  };

  const validateAndAdvanceRegStep = async (next: 1 | 2 | 3 | 4) => {
    setRegError('');
    if (next > regStep) {
      if (regStep === 1) {
        if (regLookupResult?.status === 'has_portal') {
          setRegError(
            'Encontramos um acesso já ativo para você na Área do Cliente. Entre na sua conta ou redefina sua senha acima.'
          );
          return;
        }
        if (regNome.trim().length < 3) {
          setRegError('Informe seu nome completo.');
          return;
        }
        if (regTelefone.replace(/\D/g, '').length < 10) {
          setRegError('Informe um telefone ou WhatsApp válido com DDD.');
          return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(regEmail.trim())) {
          setRegError('Informe um endereço de e-mail válido.');
          return;
        }
        if (regSenha.length < 6) {
          setRegError('A senha deve ter no mínimo 6 caracteres.');
          return;
        }
        if (regSenha !== regConfirmSenha) {
          setRegError('A confirmação de senha não confere.');
          return;
        }

        setRegLookupLoading(true);
        try {
          const check = await checkExistingClientRegistration({
            email: regEmail.trim(),
            telefone: regTelefone.trim(),
            documento: regCpf.replace(/\D/g, '').length >= 11 ? regCpf.trim() : undefined,
          });
          applyRegistrationLookupResult(check);
          if (check.status === 'has_portal') {
            setRegError(
              'Você já possui acesso cadastrado na Área do Cliente. Use os botões acima para Entrar ou Redefinir sua senha.'
            );
            return;
          }
        } catch (err) {
          setRegError(err instanceof Error ? err.message : 'Erro ao verificar cadastro.');
          return;
        } finally {
          setRegLookupLoading(false);
        }
      }
      if (regStep === 2) {
        const canSkipAddress =
          regLookupResult?.status === 'adm_only' &&
          Boolean(regLookupResult.existingHasAddress) &&
          regKeepExistingAddress;

        if (!canSkipAddress) {
          if (regCep.replace(/\D/g, '').length !== 8) {
            setRegError('Informe e valide um CEP com 8 dígitos.');
            return;
          }
          if (!regRua.trim() || !regCidade.trim() || regEstado.trim().length < 2) {
            setRegError('Preencha rua, cidade e estado (UF).');
            return;
          }
        }
      }
      if (regStep === 3) {
        const hasPartial = regVehicles.some(
          (v) => (v.carro.trim() && !v.placa.trim()) || (!v.carro.trim() && v.placa.trim())
        );
        if (hasPartial) {
          setRegError('Preencha modelo e placa completa para cada veículo informado.');
          return;
        }
        const validVehicles = regVehicles.filter(
          (v) => v.carro.trim().length > 0 && v.placa.replace(/[^A-Z0-9]/g, '').length >= 7
        );
        const canKeepStudioVehicles =
          regLookupResult?.status === 'adm_only' &&
          (regLookupResult.existingVehiclesCount ?? 0) > 0 &&
          regKeepExistingVehicles;

        if (validVehicles.length === 0 && !canKeepStudioVehicles) {
          setRegError('Cadastre pelo menos um veículo com modelo e placa válida.');
          return;
        }
      }
    }
    setRegStep(next);
  };

  const handleFinalizeRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    if (!regTermsAccepted) {
      setRegError('Aceite os Termos de Uso e Política de Privacidade para finalizar.');
      return;
    }
    const cleanVehicles = regVehicles.filter(
      (v) => v.carro.trim().length > 0 && v.placa.replace(/[^A-Z0-9]/g, '').length >= 7
    );
    const canKeepStudioVehicles =
      regLookupResult?.status === 'adm_only' &&
      (regLookupResult.existingVehiclesCount ?? 0) > 0 &&
      regKeepExistingVehicles;

    if (cleanVehicles.length === 0 && !canKeepStudioVehicles) {
      setRegError('Informe ao menos um veículo válido.');
      return;
    }

    setRegSubmitting(true);
    try {
      const res = await registerClientPortal({
        nome: regNome.trim(),
        telefone: regTelefone.trim(),
        email: regEmail.trim(),
        documento: regCpf.trim(),
        senha: regSenha,
        confirmarSenha: regConfirmSenha,
        cep: regKeepExistingAddress ? '' : regCep.trim(),
        rua: regKeepExistingAddress ? '' : regRua.trim(),
        numero: regKeepExistingAddress ? '' : regNumero.trim(),
        complemento: regKeepExistingAddress ? '' : regComplemento.trim(),
        bairro: regKeepExistingAddress ? '' : regBairro.trim(),
        cidade: regKeepExistingAddress ? '' : regCidade.trim(),
        estado: regKeepExistingAddress ? '' : regEstado.trim().toUpperCase(),
        veiculos: cleanVehicles,
        useExistingAddress: regKeepExistingAddress,
        useExistingVehicles: regKeepExistingVehicles,
        aceiteTermos: regTermsAccepted,
        rememberMe: true,
      });
      setSettings(res.portalSettings);
      setUser(res.user);
      setActiveTab('inicio');
      showToast(
        res.linkedExisting
          ? 'Cadastro realizado e vinculado automaticamente ao seu histórico no estúdio!'
          : 'Cadastro realizado com sucesso! Bem-vindo à sua Área do Cliente.'
      );
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Erro ao concluir cadastro.');
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logoutClientPortal();
    setUser(null);
    setDashboard(null);
    setAuthMode('auth');
    setMobileNavOpen(false);
    showToast('Você saiu da Área do Cliente.');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await updateClientProfile({
        nomeCliente: profileForm.nomeCliente,
        telefone: profileForm.telefone,
        celular: profileForm.telefone,
        email: profileForm.email,
        cep: profileForm.cep,
        rua: profileForm.rua,
        numero: profileForm.numero,
        complemento: profileForm.complemento,
        bairro: profileForm.bairro,
        cidade: profileForm.cidade,
        estado: profileForm.estado,
      });
      setUser(res.user);
      showToast('Seus dados foram atualizados no sistema.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar alterações.', true);
    } finally {
      setSavingProfile(false);
    }
  };

  const openNewVehicleModal = () => {
    setEditingVehicle(null);
    setVehicleForm({
      montadora: '',
      carro: '',
      anoFabricacao: '',
      anoModelo: '',
      cor: '',
      placa: '',
      tipo: 'Carro',
      bancoCouro: 'Não',
      status: 'ativo',
    });
    setVehicleModalOpen(true);
  };

  const openEditVehicleModal = (v: ClientVehicleRecord) => {
    setEditingVehicle(v);
    setVehicleForm({
      montadora: v.montadora,
      carro: v.carro,
      anoFabricacao: v.anoFabricacao,
      anoModelo: v.anoModelo,
      cor: v.cor,
      placa: v.placa,
      tipo: v.tipo || 'Carro',
      bancoCouro: v.bancoCouro || 'Não',
      status: v.status === 'inativo' ? 'inativo' : 'ativo',
    });
    setVehicleModalOpen(true);
  };

  const handleToggleVehicleStatus = async (v: ClientVehicleRecord) => {
    const nextStatus: 'ativo' | 'inativo' = v.status === 'inativo' ? 'ativo' : 'inativo';
    try {
      await updateClientVehicle(v.idCarros, {
        montadora: v.montadora,
        carro: v.carro,
        anoFabricacao: v.anoFabricacao,
        anoModelo: v.anoModelo,
        cor: v.cor,
        placa: v.placa,
        tipo: v.tipo || 'Carro',
        bancoCouro: v.bancoCouro || 'Não',
        status: nextStatus,
      });
      showToast(
        nextStatus === 'ativo'
          ? 'Veículo marcado como ativo (com você).'
          : 'Veículo marcado como inativo (histórico mantido).'
      );
      await loadAllPortalData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar situação do veículo.', true);
    }
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVehicle(true);
    try {
      if (editingVehicle) {
        await updateClientVehicle(editingVehicle.idCarros, vehicleForm);
        showToast('Veículo atualizado com sucesso.');
      } else {
        await createClientVehicle(vehicleForm);
        showToast('Veículo cadastrado na sua conta.');
      }
      setVehicleModalOpen(false);
      await loadAllPortalData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar veículo.', true);
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleDeleteVehicle = async (v: ClientVehicleRecord) => {
    try {
      await deleteClientVehicle(v.idCarros);
      showToast('Veículo removido da sua conta.');
      await loadAllPortalData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Não foi possível excluir este veículo.', true);
    }
  };

  const handleQuoteRespondSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrcamento || !quoteActionType) return;
    setQuoteSubmitting(true);
    try {
      const res = await respondClientOrcamento(selectedOrcamento.idOrcamento, {
        acao: quoteActionType,
        data_prevista: quoteActionType === 'aprovar' ? quotePrefDate || undefined : undefined,
        hora_prevista: quoteActionType === 'aprovar' ? quotePrefTime || undefined : undefined,
        motivo: quoteActionType === 'recusar' ? quoteRejectReason : undefined,
      });
      setSelectedOrcamento(null);
      setQuoteActionType(null);
      showToast(
        quoteActionType === 'aprovar'
          ? `Orçamento aprovado! Ordem de serviço #${res.numero_os ?? ''} gerada.`
          : 'Resposta registrada no orçamento.'
      );
      await loadAllPortalData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao enviar resposta.', true);
    } finally {
      setQuoteSubmitting(false);
    }
  };

  const activeVehicles = useMemo(
    () => vehicles.filter((v) => v.status !== 'inativo'),
    [vehicles]
  );

  const inactiveVehicles = useMemo(
    () => vehicles.filter((v) => v.status === 'inativo'),
    [vehicles]
  );

  const filteredVehicles = useMemo(() => {
    if (vehicleStatusFilter === 'ativo') return activeVehicles;
    if (vehicleStatusFilter === 'inativo') return inactiveVehicles;
    return vehicles;
  }, [vehicles, activeVehicles, inactiveVehicles, vehicleStatusFilter]);

  const handleOpenScheduleModal = (preselectedCarId?: number) => {
    if (activeVehicles.length === 0) {
      showToast('Você não possui veículos ativos. Reative ou cadastre um veículo para agendar.', true);
      return;
    }
    const chosenCar =
      (preselectedCarId ? activeVehicles.find((v) => v.idCarros === preselectedCarId) : undefined) ??
      activeVehicles[0];
    setScheduleForm({
      carro_id: chosenCar.idCarros,
      servico_id: catalogServices[0]?.idServicos ?? 0,
      data: new Date().toISOString().slice(0, 10),
      horario: '09:00',
      observacoes: '',
    });
    setScheduleModalOpen(true);
  };

  const handleOpenScheduleForMaintenance = (alert: ClientMaintenanceAlert) => {
    const matchedAny =
      (alert.idCarros ? vehicles.find((v) => v.idCarros === alert.idCarros) : undefined) ??
      (alert.placa
        ? vehicles.find((v) => normPlate(v.placa) === normPlate(alert.placa))
        : undefined);

    if (matchedAny && matchedAny.status === 'inativo') {
      showToast('Este veículo está marcado como inativo. Reative-o em Meus Veículos para agendar.', true);
      return;
    }

    const chosenCar = matchedAny ?? activeVehicles[0];
    if (!chosenCar) {
      showToast('Você não possui veículos ativos para solicitar agendamento.', true);
      return;
    }

    setScheduleForm({
      carro_id: chosenCar.idCarros,
      servico_id: catalogServices[0]?.idServicos ?? 0,
      data: new Date().toISOString().slice(0, 10),
      horario: '09:00',
      observacoes: `Retorno de manutenção (ref. OS Nº ${alert.numero_os} - ${alert.servicosResumo})`,
    });
    setScheduleModalOpen(true);
  };

  const handleCreateScheduleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setScheduleSubmitting(true);
    try {
      await requestClientAgendamento(scheduleForm);
      setScheduleModalOpen(false);
      showToast('Solicitação enviada! Aguarde a confirmação do estúdio.');
      await loadAllPortalData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao solicitar agendamento.', true);
    } finally {
      setScheduleSubmitting(false);
    }
  };

  const handleCancelPendingSchedule = async (id: number) => {
    try {
      await cancelClientAgendamento(id);
      showToast('Solicitação cancelada.');
      await loadAllPortalData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao cancelar agendamento.', true);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassSubmitting(true);
    try {
      await changeClientPassword(passForm);
      setPassForm({ senhaAtual: '', novaSenha: '', confirmarSenha: '' });
      showToast('Senha alterada com sucesso!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao alterar senha.', true);
    } finally {
      setPassSubmitting(false);
    }
  };

  const historyYears = useMemo(() => {
    const set = new Set<string>();
    for (const o of orders) {
      const y = (o.dataInicial || o.dataFinal || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [orders]);

  const filteredHistoryOrders = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (historyVehicleFilter !== 'todos' && o.placa !== historyVehicleFilter) return false;
      if (historyYearFilter !== 'todos') {
        const y = (o.dataInicial || o.dataFinal || '').slice(0, 4);
        if (y !== historyYearFilter) return false;
      }
      if (historyStatusFilter === 'concluidos' && !isOrderCompleted(o.status)) return false;
      if (
        historyStatusFilter === 'em-andamento' &&
        (isOrderCompleted(o.status) || isOrderCanceled(o.status))
      ) {
        return false;
      }
      if (!q) return true;
      const hay = `${o.numero_os} ${o.veiculo} ${o.placa} ${o.status} ${o.servicos
        .map((s) => s.nome)
        .join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [orders, historySearch, historyVehicleFilter, historyYearFilter, historyStatusFilter]);

  const historyTotalValue = useMemo(
    () =>
      filteredHistoryOrders.reduce(
        (sum, o) => sum + (Number.isFinite(o.valorTotal) ? o.valorTotal : 0),
        0
      ),
    [filteredHistoryOrders]
  );

  const dossierOrders = useMemo(() => {
    if (!dossierVehicle) return [];
    const targetPlate = normPlate(dossierVehicle.placa);
    return orders
      .filter(
        (o) =>
          (o.idCarros && o.idCarros === dossierVehicle.idCarros) ||
          (targetPlate && normPlate(o.placa) === targetPlate)
      )
      .sort((a, b) => String(b.dataInicial || '').localeCompare(String(a.dataInicial || '')));
  }, [dossierVehicle, orders]);

  const dossierTotalValue = useMemo(
    () => dossierOrders.reduce((sum, o) => sum + (Number.isFinite(o.valorTotal) ? o.valorTotal : 0), 0),
    [dossierOrders]
  );

  const studioTitle = publicInfo.studioName || studioNameFallback || 'STAR STUDIO CAR';

  if (checkingSession && !updateTokenParam) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F6F8] text-[#111418]">
        <div className="flex items-center gap-2.5 text-sm font-medium text-[#525B67]">
          <Loader2 className="h-4 w-4 animate-spin text-[#9A5B13]" />
          <span>Carregando Área do Cliente...</span>
        </div>
      </div>
    );
  }

  /* ============================================================================
   * 1 & 2. UNAUTHENTICATED SCREEN (LOGIN / FORGOT PASSWORD / 4-STEP REGISTRATION)
   * ========================================================================== */
  if (updateTokenParam) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#F5F6F8] px-4 py-8 text-[#111418]">
        <div className="w-full max-w-[565px] rounded-xl border border-[#E3E6EC] bg-white p-6 shadow-xl sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#111418] p-2 text-white">
              <User className="h-6 w-6 text-[#E5A95E]" />
            </div>
            <h1 className="mt-3 text-lg font-bold text-[#111418]">Atualização Cadastral · Star Studio Car</h1>
            <p className="mt-1 text-xs text-[#6E7785]">
              Atualize seus dados pessoais e de endereço com segurança.
            </p>
          </div>

          {updateTokenLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-xs text-[#6E7785]">
              <Loader2 className="h-6 w-6 animate-spin text-[#9A5B13]" />
              <span className="mt-2">Verificando link seguro de atualização...</span>
            </div>
          ) : updateTokenError ? (
            <div className="rounded-xl border border-[#F8C2C2] bg-[#FEE2E2] p-4 text-center text-xs font-semibold text-[#B42318]">
              <p>{updateTokenError}</p>
              <a
                href="/?area=cliente"
                className="mt-3 inline-flex h-9 items-center justify-center rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
              >
                Ir para o Portal do Cliente
              </a>
            </div>
          ) : updateTokenSuccess ? (
            <div className="space-y-4 rounded-xl border border-[#B8E3CB] bg-[#ECFDF3] p-5 text-center text-xs text-[#0E7A46]">
              <CheckCircle2 className="mx-auto h-8 w-8 text-[#0E7A46]" />
              <p className="text-sm font-bold">Seus dados foram atualizados com sucesso!</p>
              <p className="text-[#525B67]">
                As informações já foram integradas ao sistema do estúdio.
              </p>
              <a
                href="/?area=cliente"
                className="mt-2 inline-flex h-10 items-center justify-center rounded-lg bg-[#0E7A46] px-5 font-semibold text-white"
              >
                Acessar Portal do Cliente
              </a>
            </div>
          ) : updateTokenData ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setUpdateTokenSubmitError('');
                const nova = updateTokenForm.novaSenha.trim();
                const conf = updateTokenForm.confirmarSenha.trim();
                if (nova) {
                  if (nova.length < 6) {
                    setUpdateTokenSubmitError('A nova senha deve ter pelo menos 6 caracteres.');
                    return;
                  }
                  if (nova !== conf) {
                    setUpdateTokenSubmitError('A confirmação da nova senha não confere.');
                    return;
                  }
                }
                setUpdateTokenSubmitting(true);
                try {
                  await submitClientUpdateViaToken(updateTokenParam, {
                    ...updateTokenForm,
                    vehicles: updateTokenVehicles,
                  });
                  setUpdateTokenSuccess(true);
                  showToast('Dados atualizados com sucesso!');
                } catch (err) {
                  const msg = err instanceof Error ? err.message : 'Erro ao atualizar dados.';
                  setUpdateTokenSubmitError(msg);
                  showToast(msg, true);
                } finally {
                  setUpdateTokenSubmitting(false);
                }
              }}
              className="space-y-4 text-xs"
            >
              {updateTokenSubmitError && (
                <div className="rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs font-medium text-[#B42318]">
                  {updateTokenSubmitError}
                </div>
              )}
              <div className="space-y-1">
                <label className="block font-semibold text-[#111418]">Nome completo *</label>
                <input
                  type="text"
                  required
                  value={updateTokenForm.nomeCliente}
                  onChange={(e) => setUpdateTokenForm((p) => ({ ...p, nomeCliente: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">Telefone / WhatsApp *</label>
                  <input
                    type="text"
                    required
                    value={updateTokenForm.telefone}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, telefone: maskPhone(e.target.value) }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">E-mail *</label>
                  <input
                    type="email"
                    required
                    value={updateTokenForm.email}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, email: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">CEP *</label>
                  <input
                    type="text"
                    required
                    value={updateTokenForm.cep}
                    onChange={async (e) => {
                      const m = maskCep(e.target.value);
                      setUpdateTokenForm((p) => ({ ...p, cep: m }));
                      if (m.replace(/\D/g, '').length === 8) {
                        try {
                          const addr = await lookupCep(m);
                          setUpdateTokenForm((p) => ({
                            ...p,
                            cep: addr.cep,
                            rua: addr.logradouro || p.rua,
                            bairro: addr.bairro || p.bairro,
                            cidade: addr.localidade || p.cidade,
                            estado: addr.uf || p.estado,
                          }));
                        } catch {
                          // Ignore CEP lookup
                        }
                      }
                    }}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block font-semibold text-[#111418]">Rua / Logradouro *</label>
                  <input
                    type="text"
                    required
                    value={updateTokenForm.rua}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, rua: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">Número *</label>
                  <input
                    type="text"
                    required
                    value={updateTokenForm.numero}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, numero: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-sm"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block font-semibold text-[#111418]">Complemento</label>
                  <input
                    type="text"
                    value={updateTokenForm.complemento}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, complemento: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">Bairro *</label>
                  <input
                    type="text"
                    required
                    value={updateTokenForm.bairro}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, bairro: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">Cidade *</label>
                  <input
                    type="text"
                    required
                    value={updateTokenForm.cidade}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, cidade: e.target.value }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">UF *</label>
                  <input
                    type="text"
                    required
                    maxLength={2}
                    value={updateTokenForm.estado}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, estado: e.target.value.toUpperCase() }))}
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2 font-mono text-sm uppercase"
                  />
                </div>
              </div>

              {updateTokenVehicles.length > 0 && (
                <>
                  <div className="my-2 border-t border-[#ECEFF3]" />
                  <p className="font-semibold text-[#111418]">Dados do veículo</p>
                  <div className="space-y-3">
                    {updateTokenVehicles.map((veh, idx) => (
                      <div key={veh.idCarros} className="rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-3 space-y-2.5">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Marca</label>
                            <input
                              type="text"
                              value={veh.montadora}
                              onChange={(e) =>
                                setUpdateTokenVehicles((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, montadora: e.target.value } : item))
                                )
                              }
                              className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Modelo / Veículo</label>
                            <input
                              type="text"
                              value={veh.carro}
                              onChange={(e) =>
                                setUpdateTokenVehicles((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, carro: e.target.value } : item))
                                )
                              }
                              className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Cor</label>
                            <input
                              type="text"
                              value={veh.cor}
                              onChange={(e) =>
                                setUpdateTokenVehicles((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, cor: e.target.value } : item))
                                )
                              }
                              className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Ano</label>
                            <input
                              type="text"
                              value={veh.anoModelo || veh.anoFabricacao}
                              onChange={(e) =>
                                setUpdateTokenVehicles((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, anoModelo: e.target.value, anoFabricacao: e.target.value } : item
                                  )
                                )
                              }
                              className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Placa</label>
                            <input
                              type="text"
                              value={veh.placa}
                              onChange={(e) =>
                                setUpdateTokenVehicles((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, placa: e.target.value.toUpperCase() } : item
                                  )
                                )
                              }
                              className="h-8 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-xs uppercase"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="my-2 border-t border-[#ECEFF3]" />
              <p className="font-semibold text-[#111418]">Definir nova senha (opcional)</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="block text-[11px] text-[#6E7785]">Nova senha</label>
                  <input
                    type="password"
                    value={updateTokenForm.novaSenha}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, novaSenha: e.target.value }))}
                    placeholder="Mín. 6 caracteres"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-[#6E7785]">Confirmar nova senha</label>
                  <input
                    type="password"
                    value={updateTokenForm.confirmarSenha}
                    onChange={(e) => setUpdateTokenForm((p) => ({ ...p, confirmarSenha: e.target.value }))}
                    placeholder="Repita a senha"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={updateTokenSubmitting}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#111418] font-semibold text-white hover:bg-[#232932]"
                >
                  {updateTokenSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  <span>Salvar minhas atualizações</span>
                </button>
              </div>
            </form>
          ) : null}
        </div>
        {toast && (
          <div
            className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
              toast.isError ? 'bg-[#B91C1C]' : 'bg-[#111418]'
            }`}
          >
            {!toast.isError && <Check className="h-3.5 w-3.5 text-[#4ADE80]" />}
            <span>{toast.message}</span>
          </div>
        )}
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#F5F6F8] px-4 py-8 text-[#111418]">
        <div className="absolute top-4 right-4 flex items-center gap-2">
          {allowBackToAdmin && onSwitchToAdminLogin && (
            <button
              type="button"
              onClick={onSwitchToAdminLogin}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-white px-3 text-xs font-medium text-[#525B67] transition-colors hover:bg-[#FAFBFD] hover:text-[#111418]"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Acesso Equipe / ADM</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={isDark ? 'Mudar para modo claro' : 'Mudar para modo noturno'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E3E6EC] bg-white text-[#525B67] transition-colors hover:bg-[#FAFBFD] hover:text-[#111418]"
          >
            {isDark ? <Sun className="h-4 w-4 text-[#E5A95E]" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        {/* AUTH LANDING ("JÁ SOU CLIENTE" vs "AINDA NÃO SOU CLIENTE") */}
        {authMode === 'auth' && (
          <div className="mt-8 w-full max-w-[820px]">
            <div className="mb-6 flex flex-col items-center text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-[#E3E6EC] bg-[#111418] p-2">
                <BrandMark src={logoSrc} alt={studioTitle} className="h-full w-full" />
              </div>
              <h1 className="mt-3 font-display text-xl font-extrabold tracking-tight text-[#111418]">
                {studioTitle} · Área do Cliente
              </h1>
              <p className="mt-1 text-xs text-[#6E7785]">
                Acompanhe seus veículos, histórico de serviços, orçamentos e agendamentos.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              {/* JÁ SOU CLIENTE */}
              <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white md:col-span-7">
                <div className="border-b border-[#ECEFF3] px-5 py-4">
                  <p className="text-[11px] font-semibold tracking-wider text-[#9A5B13] uppercase">
                    Já sou cliente
                  </p>
                  <h2 className="mt-0.5 text-base font-bold text-[#111418]">Entrar na sua conta</h2>
                </div>

                <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4 p-5" noValidate>
                  {loginError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{loginError}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="cli-login-email" className="block text-xs font-semibold text-[#111418]">
                      E-mail cadastrado
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
                      <input
                        id="cli-login-email"
                        type="email"
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="voce@email.com"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="cli-login-pass" className="block text-xs font-semibold text-[#111418]">
                        Senha
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setRecEmail(loginEmail);
                          setRecError('');
                          setRecSuccess('');
                          setAuthMode('forgot');
                        }}
                        className="text-xs font-medium text-[#9A5B13] hover:underline"
                      >
                        Esqueci minha senha
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
                      <input
                        id="cli-login-pass"
                        type={loginShowPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Digite sua senha"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-10 pl-9 text-sm text-[#111418] outline-none transition-colors focus:border-[#9A5B13] focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setLoginShowPassword((v) => !v)}
                        aria-label={loginShowPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-[#6E7785] hover:text-[#111418]"
                      >
                        {loginShowPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#525B67]">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="h-4 w-4 rounded border-[#DCE0E6] text-[#9A5B13]"
                    />
                    <span>Permanecer conectado neste dispositivo (sessão segura por 30 dias)</span>
                  </label>

                  <button
                    type="submit"
                    disabled={loginLoading}
                    className="flex h-10 w-full items-center justify-center rounded-lg bg-[#111418] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#232932] disabled:opacity-60"
                  >
                    {loginLoading ? 'Entrando...' : 'Entrar'}
                  </button>
                </form>
              </div>

              {/* AINDA NÃO SOU CLIENTE */}
              <div className="flex flex-col justify-between rounded-xl border border-[#E3E6EC] bg-white p-5 md:col-span-5">
                <div>
                  <p className="text-[11px] font-semibold tracking-wider text-[#6E7785] uppercase">
                    Ainda não sou cliente
                  </p>
                  <h2 className="mt-0.5 text-base font-bold text-[#111418]">Criar minha conta</h2>
                  <p className="mt-2 text-xs leading-relaxed text-[#525B67]">
                    Cadastre seus dados e veículos em poucos passos. Se você já realizou serviços na{' '}
                    <strong className="font-semibold text-[#111418]">{studioTitle}</strong>, seu
                    histórico será vinculado automaticamente pelo seu e-mail ou telefone.
                  </p>

                  <ul className="mt-4 space-y-2 text-xs text-[#525B67]">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0E7A46]" />
                      <span>Consultar ordens de serviço e garantias</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0E7A46]" />
                      <span>Visualizar e aprovar orçamentos online</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0E7A46]" />
                      <span>Solicitar agendamentos e gerenciar veículos</span>
                    </li>
                  </ul>
                </div>

                <div className="mt-6 border-t border-[#ECEFF3] pt-4">
                  {settings.allowSelfRegistration ? (
                    <button
                      type="button"
                      onClick={() => {
                        setRegStep(1);
                        setRegError('');
                        setRegLookupResult(null);
                        setRegKeepExistingAddress(false);
                        setRegKeepExistingVehicles(false);
                        setAuthMode('register');
                      }}
                      className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#111418] bg-[#FAFBFD] px-4 text-sm font-semibold text-[#111418] transition-colors hover:bg-[#111418] hover:text-white"
                    >
                      <span>Criar minha conta</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <p className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3 text-center text-xs text-[#6E7785]">
                      O auto-cadastro está pausado no momento. Solicite seu acesso diretamente ao
                      estúdio.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FORGOT PASSWORD SCREEN */}
        {authMode === 'forgot' && (
          <div className="mt-8 w-full max-w-[440px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold text-[#9A5B13] uppercase">Recuperar acesso</p>
                <h2 className="text-base font-bold text-[#111418]">Esqueci minha senha</h2>
              </div>
              <button
                type="button"
                onClick={() => setAuthMode('auth')}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E3E6EC] px-2.5 py-1.5 text-xs font-medium text-[#525B67] hover:bg-[#FAFBFD]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Voltar</span>
              </button>
            </div>

            <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-4 p-5">
              {recError && (
                <div className="flex items-start gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{recError}</span>
                </div>
              )}
              {recSuccess && (
                <div className="flex items-start gap-2 rounded-lg border border-[#B8E3CB] bg-[#ECFDF3] p-3 text-xs text-[#0E7A46]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{recSuccess}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111418]">E-mail da conta</label>
                <input
                  type="email"
                  required
                  value={recEmail}
                  onChange={(e) => setRecEmail(e.target.value)}
                  placeholder="voce@email.com"
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111418]">
                  Código único gerado pelo estúdio (ex: SC-A1B2C3)
                </label>
                <input
                  type="text"
                  required
                  value={recCodigo}
                  onChange={(e) => setRecCodigo(e.target.value.toUpperCase())}
                  placeholder="SC-XXXXXX"
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm uppercase outline-none focus:border-[#9A5B13] focus:bg-white"
                />
                <p className="text-[11px] text-[#6E7785]">
                  Por segurança, solicite um código temporário de recuperação ao estúdio pelo WhatsApp.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111418]">Nova senha</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={recNewPassword}
                  onChange={(e) => setRecNewPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={recLoading}
                className="flex h-10 w-full items-center justify-center rounded-lg bg-[#111418] px-4 text-sm font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
              >
                {recLoading ? 'Validando...' : 'Redefinir senha'}
              </button>
            </form>
          </div>
        )}

        {/* 4-STEP REGISTRATION WIZARD */}
        {authMode === 'register' && (
          <div className="mt-8 w-full max-w-[760px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold text-[#9A5B13] uppercase">
                  Cadastro de Cliente · {studioTitle}
                </p>
                <h2 className="text-base font-bold text-[#111418]">Criar minha conta</h2>
              </div>
              <button
                type="button"
                onClick={() => setAuthMode('auth')}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E3E6EC] px-2.5 py-1.5 text-xs font-medium text-[#525B67] hover:bg-[#FAFBFD]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Já tenho conta</span>
              </button>
            </div>

            {/* Step Progress Indicator */}
            <div className="grid grid-cols-4 border-b border-[#ECEFF3] bg-[#FAFBFD] text-center">
              {(
                [
                  { step: 1, label: 'Dados Pessoais' },
                  { step: 2, label: 'Endereço' },
                  { step: 3, label: 'Veículos' },
                  { step: 4, label: 'Finalização' },
                ] as const
              ).map((item) => {
                const active = regStep === item.step;
                const done = regStep > item.step;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => {
                      if (item.step < regStep) setRegStep(item.step);
                    }}
                    className={`flex flex-col items-center justify-center gap-1 border-b-2 px-2 py-3 text-xs transition-colors ${
                      active
                        ? 'border-[#9A5B13] bg-white font-semibold text-[#111418]'
                        : done
                          ? 'border-[#0E7A46] font-medium text-[#0E7A46]'
                          : 'border-transparent text-[#6E7785]'
                    }`}
                  >
                    <span className="font-mono text-[11px] tabular-nums">
                      {done ? '✓' : `0${item.step}`}
                    </span>
                    <span className="truncate max-w-full">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={(e) => void handleFinalizeRegistration(e)} className="p-5 sm:p-6">
              {regError && (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{regError}</span>
                </div>
              )}

              {/* ETAPA 1 — DADOS PESSOAIS */}
              {regStep === 1 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 text-[#525B67]">
                      {regLookupLoading ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#9A5B13]" />
                      ) : (
                        <Search className="h-4 w-4 shrink-0 text-[#9A5B13]" />
                      )}
                      <span>
                        Já foi atendido na <strong className="font-semibold text-[#111418]">{studioTitle}</strong>?
                        Pesquisamos automaticamente pelo telefone, CPF ou e-mail se você já possui ficha.
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={regLookupLoading}
                      onClick={() => void handleManualCheckExisting()}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold text-[#111418] transition-colors hover:bg-[#F0F2F5] disabled:opacity-60"
                    >
                      <Search className="h-3.5 w-3.5 text-[#9A5B13]" />
                      <span>{regLookupLoading ? 'Verificando...' : 'Verificar cadastro'}</span>
                    </button>
                  </div>

                  {/* EXISTING PORTAL ACCOUNT DETECTED (ADM PROVISIONED OR PREVIOUS REGISTRATION) */}
                  {regLookupResult?.status === 'has_portal' && (
                    <div
                      role="status"
                      className="rounded-xl border border-[#F2D3A4] bg-[#FEF6EB] p-4 text-xs text-[#7A440B]"
                    >
                      <div className="flex items-start gap-2.5">
                        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5B13]" />
                        <div className="flex-1 space-y-2">
                          <div>
                            <p className="font-bold text-[#111418]">
                              {regLookupResult.firstNameHint
                                ? `Olá, ${regLookupResult.firstNameHint}! Você já possui cadastro e acesso liberado.`
                                : 'Você já possui cadastro e acesso ao Portal do Cliente!'}
                            </p>
                            <p className="mt-1 leading-relaxed">
                              {regLookupResult.isBlocked
                                ? `Cadastro Nº ${regLookupResult.numeroCadastro ?? ''} encontrado, porém o acesso ao portal está bloqueado no momento. Entre em contato com a recepção do estúdio.`
                                : `Encontramos seu cadastro (Nº ${regLookupResult.numeroCadastro ?? '—'}) com login já criado${
                                    regLookupResult.maskedEmailHint
                                      ? ` no e-mail ${regLookupResult.maskedEmailHint}`
                                      : ''
                                  }. Não é necessário criar outra conta.`}
                            </p>
                          </div>
                          {!regLookupResult.isBlocked && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => switchFromRegisterToLogin(regLookupResult)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white hover:bg-[#232932]"
                              >
                                <Lock className="h-3.5 w-3.5" />
                                <span>Ir para Entrar (Já sou cliente)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => switchFromRegisterToForgot(regLookupResult)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D8B480] bg-white px-3 text-xs font-semibold text-[#7A440B] hover:bg-[#FAFBFD]"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                <span>Esqueci / Definir minha senha</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* EXISTING STUDIO CUSTOMER WITHOUT PORTAL ACCESS YET */}
                  {regLookupResult?.status === 'adm_only' && (
                    <div
                      role="status"
                      className="rounded-xl border border-[#B8E3CB] bg-[#ECFDF3] p-3.5 text-xs text-[#0E7A46]"
                    >
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="space-y-1">
                          <p className="font-bold">
                            Cadastro encontrado no estúdio! Olá, {regLookupResult.firstNameHint} (Cadastro Nº{' '}
                            {regLookupResult.numeroCadastro})
                          </p>
                          <p className="leading-relaxed">
                            Nossa equipe já possui sua ficha no sistema
                            {(regLookupResult.existingVehiclesCount ?? 0) > 0
                              ? ` com ${regLookupResult.existingVehiclesCount} veículo(s) vinculado(s)`
                              : ''}
                            . Vamos apenas criar sua senha de acesso ao portal, mantendo todo o seu histórico
                            sem duplicar seu cadastro.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#111418]">
                        Nome completo *
                      </label>
                      <input
                        type="text"
                        required
                        value={regNome}
                        onChange={(e) => setRegNome(e.target.value)}
                        placeholder="Ex: João da Silva"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#111418]">
                        Telefone / WhatsApp *
                      </label>
                      <input
                        type="tel"
                        required
                        value={regTelefone}
                        onChange={(e) => setRegTelefone(maskPhone(e.target.value))}
                        placeholder="(00) 00000-0000"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#111418]">
                        CPF (opcional)
                      </label>
                      <input
                        type="text"
                        value={regCpf}
                        onChange={(e) => setRegCpf(maskCpf(e.target.value))}
                        placeholder="000.000.000-00"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#111418]">
                        E-mail *
                      </label>
                      <input
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="voce@email.com"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#111418]">
                        Senha *
                      </label>
                      <input
                        type="password"
                        required
                        value={regSenha}
                        onChange={(e) => setRegSenha(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-[#111418]">
                        Confirmar senha *
                      </label>
                      <input
                        type="password"
                        required
                        value={regConfirmSenha}
                        onChange={(e) => setRegConfirmSenha(e.target.value)}
                        placeholder="Repita sua senha"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* ETAPA 2 — ENDEREÇO + VIACEP */}
              {regStep === 2 && (
                <div className="space-y-4">
                  {regLookupResult?.status === 'adm_only' && regLookupResult.existingHasAddress && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#B8E3CB] bg-[#ECFDF3] p-3 text-xs text-[#0E7A46]">
                      <input
                        type="checkbox"
                        checked={regKeepExistingAddress}
                        onChange={(e) => setRegKeepExistingAddress(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-[#0E7A46]"
                      />
                      <span>
                        <strong className="font-semibold">
                          Manter endereço já salvo no Cadastro Nº {regLookupResult.numeroCadastro}
                        </strong>
                        <span className="block text-[11px] opacity-90">
                          Desmarque se quiser informar ou atualizar seu endereço agora pelo CEP.
                        </span>
                      </span>
                    </label>
                  )}

                  {(!regKeepExistingAddress || !regLookupResult?.existingHasAddress) && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                    <div className="space-y-1.5 sm:col-span-5">
                      <label className="block text-xs font-semibold text-[#111418]">CEP *</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={regCep}
                          onChange={(e) => {
                            const masked = maskCep(e.target.value);
                            setRegCep(masked);
                            if (masked.replace(/\D/g, '').length === 8) {
                              void handleRegCepLookup(masked);
                            }
                          }}
                          placeholder="00000-000"
                          className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                        />
                        <button
                          type="button"
                          disabled={cepLoading}
                          onClick={() => void handleRegCepLookup(regCep)}
                          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                        >
                          {cepLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Search className="h-3.5 w-3.5" />
                          )}
                          <span>Buscar</span>
                        </button>
                      </div>
                      {cepFeedback && (
                        <p className="text-[11px] text-[#525B67]">{cepFeedback}</p>
                      )}
                    </div>

                    <div className="space-y-1.5 sm:col-span-7">
                      <label className="block text-xs font-semibold text-[#111418]">Rua / Logradouro *</label>
                      <input
                        type="text"
                        value={regRua}
                        onChange={(e) => setRegRua(e.target.value)}
                        placeholder="Ex: Rua das Flores"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-3">
                      <label className="block text-xs font-semibold text-[#111418]">Número</label>
                      <input
                        type="text"
                        value={regNumero}
                        onChange={(e) => setRegNumero(e.target.value)}
                        placeholder="Ex: 120"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-4">
                      <label className="block text-xs font-semibold text-[#111418]">Complemento</label>
                      <input
                        type="text"
                        value={regComplemento}
                        onChange={(e) => setRegComplemento(e.target.value)}
                        placeholder="Apto, bloco, casa..."
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-5">
                      <label className="block text-xs font-semibold text-[#111418]">Bairro</label>
                      <input
                        type="text"
                        value={regBairro}
                        onChange={(e) => setRegBairro(e.target.value)}
                        placeholder="Bairro"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-8">
                      <label className="block text-xs font-semibold text-[#111418]">Cidade *</label>
                      <input
                        type="text"
                        value={regCidade}
                        onChange={(e) => setRegCidade(e.target.value)}
                        placeholder="Cidade"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-4">
                      <label className="block text-xs font-semibold text-[#111418]">Estado (UF) *</label>
                      <input
                        type="text"
                        maxLength={2}
                        value={regEstado}
                        onChange={(e) => setRegEstado(e.target.value.toUpperCase())}
                        placeholder="SP"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm uppercase outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                  </div>
                  )}
                </div>
              )}

              {/* ETAPA 3 — DADOS DO(S) VEÍCULO(S) */}
              {regStep === 3 && (
                <div className="space-y-4">
                  {regLookupResult?.status === 'adm_only' && (regLookupResult.existingVehiclesCount ?? 0) > 0 && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#B8E3CB] bg-[#ECFDF3] p-3 text-xs text-[#0E7A46]">
                      <input
                        type="checkbox"
                        checked={regKeepExistingVehicles}
                        onChange={(e) => setRegKeepExistingVehicles(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-[#0E7A46]"
                      />
                      <span>
                        <strong className="font-semibold">
                          Manter {regLookupResult.existingVehiclesCount} veículo(s) já cadastrado(s) na sua ficha
                        </strong>
                        <span className="block text-[11px] opacity-90">
                          Você poderá visualizar todos eles na Área do Cliente e adicionar outros abaixo se desejar.
                        </span>
                      </span>
                    </label>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#525B67]">
                      {regKeepExistingVehicles && (regLookupResult?.existingVehiclesCount ?? 0) > 0
                        ? 'Opcional: informe um veículo adicional para vincular à sua conta.'
                        : 'Informe os dados do seu veículo. Você pode adicionar mais de um veículo na mesma conta.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setRegVehicles((prev) => [...prev, makeEmptyVehicle()])}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#9A5B13]" />
                      <span>Adicionar outro veículo</span>
                    </button>
                  </div>

                  <div className="space-y-4">
                    {regVehicles.map((veh, idx) => (
                      <div key={veh.key} className="rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-xs font-bold text-[#111418]">
                            Veículo {idx + 1}
                          </span>
                          {regVehicles.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setRegVehicles((prev) => prev.filter((item) => item.key !== veh.key))
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#B42318] hover:underline"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Remover</span>
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                          <div className="space-y-1 sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Marca</label>
                            <input
                              type="text"
                              value={veh.montadora}
                              onChange={(e) =>
                                setRegVehicles((prev) =>
                                  prev.map((it) =>
                                    it.key === veh.key ? { ...it, montadora: e.target.value } : it
                                  )
                                )
                              }
                              placeholder="Ex: Volkswagen"
                              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-sm outline-none focus:border-[#9A5B13]"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-[#525B67]">
                              Modelo / Veículo *
                            </label>
                            <input
                              type="text"
                              value={veh.carro}
                              onChange={(e) =>
                                setRegVehicles((prev) =>
                                  prev.map((it) =>
                                    it.key === veh.key ? { ...it, carro: e.target.value } : it
                                  )
                                )
                              }
                              placeholder="Ex: Nivus Highline"
                              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-sm outline-none focus:border-[#9A5B13]"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Placa *</label>
                            <input
                              type="text"
                              value={veh.placa}
                              onChange={(e) =>
                                setRegVehicles((prev) =>
                                  prev.map((it) =>
                                    it.key === veh.key ? { ...it, placa: maskPlate(e.target.value) } : it
                                  )
                                )
                              }
                              placeholder="ABC1D23"
                              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-sm uppercase outline-none focus:border-[#9A5B13]"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Ano Fab.</label>
                            <input
                              type="text"
                              maxLength={4}
                              value={veh.anoFabricacao}
                              onChange={(e) =>
                                setRegVehicles((prev) =>
                                  prev.map((it) =>
                                    it.key === veh.key
                                      ? { ...it, anoFabricacao: e.target.value.replace(/\D/g, '') }
                                      : it
                                  )
                                )
                              }
                              placeholder="2023"
                              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-sm outline-none focus:border-[#9A5B13]"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-1">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Ano Mod.</label>
                            <input
                              type="text"
                              maxLength={4}
                              value={veh.anoModelo}
                              onChange={(e) =>
                                setRegVehicles((prev) =>
                                  prev.map((it) =>
                                    it.key === veh.key
                                      ? { ...it, anoModelo: e.target.value.replace(/\D/g, '') }
                                      : it
                                  )
                                )
                              }
                              placeholder="2024"
                              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 font-mono text-sm outline-none focus:border-[#9A5B13]"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Cor</label>
                            <input
                              type="text"
                              value={veh.cor}
                              onChange={(e) =>
                                setRegVehicles((prev) =>
                                  prev.map((it) =>
                                    it.key === veh.key ? { ...it, cor: e.target.value } : it
                                  )
                                )
                              }
                              placeholder="Ex: Cinza Moonstone"
                              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-sm outline-none focus:border-[#9A5B13]"
                            />
                          </div>
                          <div className="space-y-1 sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-[#525B67]">Tipo</label>
                            <select
                              value={veh.tipo}
                              onChange={(e) =>
                                setRegVehicles((prev) =>
                                  prev.map((it) =>
                                    it.key === veh.key ? { ...it, tipo: e.target.value } : it
                                  )
                                )
                              }
                              className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-sm outline-none focus:border-[#9A5B13]"
                            >
                              <option value="Carro">Carro</option>
                              <option value="SUV">SUV</option>
                              <option value="Picape">Picape</option>
                              <option value="Moto">Moto</option>
                              <option value="Utilitário">Utilitário</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ETAPA 4 — FINALIZAÇÃO & CONFERÊNCIA */}
              {regStep === 4 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3.5 text-xs">
                      <p className="font-bold text-[#111418]">Dados Pessoais</p>
                      <dl className="mt-2 space-y-1 text-[#525B67]">
                        <div>
                          <span className="font-medium text-[#111418]">Nome:</span> {regNome}
                        </div>
                        <div>
                          <span className="font-medium text-[#111418]">WhatsApp:</span> {regTelefone}
                        </div>
                        <div>
                          <span className="font-medium text-[#111418]">E-mail:</span> {regEmail}
                        </div>
                        {regCpf && (
                          <div>
                            <span className="font-medium text-[#111418]">CPF:</span> {regCpf}
                          </div>
                        )}
                      </dl>
                    </div>
                    <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3.5 text-xs">
                      <p className="font-bold text-[#111418]">Endereço</p>
                      {regKeepExistingAddress && regLookupResult?.existingHasAddress ? (
                        <p className="mt-2 leading-relaxed text-[#0E7A46]">
                          Será mantido o endereço já cadastrado no estúdio (Cadastro Nº{' '}
                          {regLookupResult.numeroCadastro}).
                        </p>
                      ) : (
                        <p className="mt-2 leading-relaxed text-[#525B67]">
                          {regRua}
                          {regNumero ? `, ${regNumero}` : ''}
                          {regComplemento ? ` (${regComplemento})` : ''}
                          <br />
                          {regBairro ? `${regBairro} · ` : ''}
                          {regCidade}/{regEstado} · CEP {regCep}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3.5 text-xs">
                    <p className="font-bold text-[#111418]">
                      Veículos da conta ({regVehicles.filter((v) => v.carro && v.placa).length})
                    </p>
                    {regKeepExistingVehicles && (regLookupResult?.existingVehiclesCount ?? 0) > 0 && (
                      <p className="mt-1.5 text-[#0E7A46]">
                        + {regLookupResult?.existingVehiclesCount} veículo(s) já vinculado(s) ao Cadastro Nº{' '}
                        {regLookupResult?.numeroCadastro} serão mantidos automaticamente.
                      </p>
                    )}
                    <ul className="mt-2 divide-y divide-[#ECEFF3]">
                      {regVehicles
                        .filter((v) => v.carro && v.placa)
                        .map((v) => (
                          <li key={v.key} className="flex items-center justify-between py-1.5 text-[#525B67]">
                            <span>
                              {[v.montadora, v.carro].filter(Boolean).join(' ')}{' '}
                              {v.cor ? `· ${v.cor}` : ''}
                            </span>
                            <span className="font-mono font-semibold text-[#111418]">{v.placa}</span>
                          </li>
                        ))}
                    </ul>
                  </div>

                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#E3E6EC] bg-white p-3.5 text-xs text-[#525B67]">
                    <input
                      type="checkbox"
                      checked={regTermsAccepted}
                      onChange={(e) => setRegTermsAccepted(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#DCE0E6]"
                    />
                    <span>
                      Li e aceito os{' '}
                      <button
                        type="button"
                        onClick={() => setTermsOpen((v) => !v)}
                        className="font-semibold text-[#9A5B13] underline"
                      >
                        Termos de Uso e Política de Privacidade
                      </button>{' '}
                      da {studioTitle} para acesso ao histórico dos meus veículos e serviços.
                    </span>
                  </label>

                  {termsOpen && (
                    <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3 text-[11px] leading-relaxed text-[#525B67]">
                      Seus dados cadastrais, endereços e veículos são utilizados exclusivamente pela{' '}
                      {studioTitle} para identificação de atendimento, garantia de serviços, envio de
                      orçamentos e confirmações de agendamento, em conformidade com a LGPD. Você pode
                      atualizar seus dados pessoais a qualquer momento pelo painel do cliente.
                    </div>
                  )}
                </div>
              )}

              {/* Step Footer Actions */}
              <div className="mt-6 flex items-center justify-between border-t border-[#ECEFF3] pt-4">
                {regStep > 1 ? (
                  <button
                    type="button"
                    onClick={() => setRegStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-4 text-xs font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Etapa anterior</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-[#6E7785]">Etapa {regStep} de 4</span>
                )}

                {regStep < 4 ? (
                  <button
                    type="button"
                    disabled={regLookupLoading}
                    onClick={() => void validateAndAdvanceRegStep((regStep + 1) as 1 | 2 | 3 | 4)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#111418] px-5 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
                  >
                    {regLookupLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    <span>{regLookupLoading ? 'Verificando...' : 'Próxima etapa'}</span>
                    {!regLookupLoading && <ChevronRight className="h-4 w-4" />}
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={regSubmitting}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0E7A46] px-5 text-xs font-semibold text-white hover:bg-[#0B6238] disabled:opacity-60"
                  >
                    {regSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    <span>{regSubmitting ? 'Finalizando...' : 'FINALIZAR CADASTRO'}</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        <div className="mt-6 flex items-center gap-1.5 text-[11px] text-[#6E7785]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#0E7A46]" />
          <span>Acesso individual criptografado · {studioTitle}</span>
        </div>

        {toast && (
          <div
            role="status"
            className={`fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
              toast.isError ? 'bg-[#B91C1C]' : 'bg-[#111418]'
            }`}
          >
            <span>{toast.message}</span>
          </div>
        )}
      </div>
    );
  }

  /* ============================================================================
   * 3. AUTHENTICATED CLIENT PANEL (UNIFIED NAVIGATION)
   * ========================================================================== */
  const menuItems: Array<{ id: PortalTab; label: string; icon: typeof Home; count?: number }> = [
    { id: 'inicio', label: 'Início', icon: Home },
    { id: 'meus-dados', label: 'Meus Dados', icon: User },
    { id: 'meus-veiculos', label: 'Meus Veículos', icon: Car, count: activeVehicles.length },
    { id: 'servicos-historico', label: 'Serviços & Histórico', icon: Wrench, count: orders.length },
    {
      id: 'orcamentos',
      label: 'Orçamentos',
      icon: FileText,
      count: orcamentos.filter((o) => o.portalStatus === 'Aguardando aprovação').length || undefined,
    },
    {
      id: 'agendamentos',
      label: 'Agendamentos',
      icon: CalendarClock,
      count:
        agendamentos.filter((a) => a.status === 'pendente' || a.status === 'confirmado').length ||
        undefined,
    },
    { id: 'alterar-senha', label: 'Alterar Senha', icon: KeyRound },
  ];

  const activeMenuTitle = menuItems.find((m) => m.id === activeTab)?.label ?? 'Início';

  return (
    <>
    <div className={`flex min-h-screen w-full overflow-x-clip bg-[#F5F6F8] text-[#111418] ${dossierVehicle ? 'no-print' : ''}`}>
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#111418]/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Responsive Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[248px] max-w-[85vw] shrink-0 flex-col border-r border-[#E3E6EC] bg-white transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:max-w-none lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#ECEFF3] px-5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('inicio');
              setMobileNavOpen(false);
            }}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <BrandMark src={logoSrc} alt={studioTitle} className="h-7 w-7 shrink-0" />
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-extrabold tracking-tight text-[#111418]">
                {studioTitle}
              </p>
              <p className="truncate text-[10px] font-medium text-[#9A5B13]">Área do Cliente</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Fechar menu"
            className="rounded-md p-1 text-[#525B67] hover:bg-[#F0F2F5] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3" aria-label="Menu do Cliente">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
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

          <div className="my-3 border-t border-[#ECEFF3]" />
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-[#B42318] transition-colors hover:bg-[#FEE2E2]"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Sair</span>
          </button>
        </nav>

        <div className="space-y-2.5 border-t border-[#ECEFF3] p-4 text-xs text-[#6E7785]">
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 py-2 text-xs font-medium text-[#111418] hover:bg-[#F0F2F5]"
          >
            {isDark ? (
              <>
                <Sun className="h-3.5 w-3.5 text-[#E5A95E]" />
                <span>Modo claro</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-[#525B67]" />
                <span>Modo noturno</span>
              </>
            )}
          </button>
          <div className="min-w-0 border-t border-[#ECEFF3] pt-2">
            <p className="truncate font-semibold text-[#111418]">{user.nomeCliente}</p>
            <p className="truncate text-[10.5px] text-[#6E7785]">
              Cadastro Nº {user.numero_cadastro} · {user.email}
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-[#E3E6EC] bg-white/95 px-3 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E3E6EC] text-[#111418] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="hidden text-sm text-[#6E7785] sm:inline">Área do Cliente</span>
            <span className="hidden text-[#CBD2DC] sm:inline">/</span>
            <h1 className="truncate text-sm font-semibold text-[#111418]">{activeMenuTitle}</h1>
          </div>

          <div className="flex items-center gap-2">
            {loadingData && <Loader2 className="h-4 w-4 animate-spin text-[#9A5B13]" />}
            {settings.allowScheduleRequests && (
              <button
                type="button"
                onClick={() => handleOpenScheduleModal()}
                disabled={activeVehicles.length === 0}
                title={
                  activeVehicles.length === 0
                    ? 'Cadastre ou reative um veículo para solicitar agendamento'
                    : undefined
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Solicitar agendamento</span>
                <span className="sm:hidden">Agendar</span>
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1200px] flex-1 px-3 py-5 sm:px-6 lg:px-8">
          {/* 1. TELA INICIAL DO CLIENTE */}
          {activeTab === 'inicio' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#9A5B13]">
                      Cadastro Nº {user.numero_cadastro} · {studioTitle}
                    </p>
                    <h2 className="mt-0.5 text-xl font-bold tracking-tight text-[#111418]">
                      Olá, {user.nomeCliente.split(' ')[0]}!
                    </h2>
                    <p className="mt-1 text-xs text-[#6E7785]">
                      Acompanhe abaixo o resumo da sua conta, veículos, próximos agendamentos e últimos atendimentos.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('meus-veiculos')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <Car className="h-3.5 w-3.5 text-[#9A5B13]" />
                      <span>Meus Veículos</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('orcamentos')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#9A5B13]" />
                      <span>Orçamentos</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('meus-veiculos')}
                  className="rounded-xl border border-[#E3E6EC] bg-white p-4 text-left transition-colors hover:border-[#9A5B13]"
                >
                  <div className="flex items-center justify-between text-xs text-[#6E7785]">
                    <span>Veículos ativos</span>
                    <Car className="h-4 w-4 text-[#9A5B13]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111418] tabular-nums">
                    {activeVehicles.length}
                  </p>
                  {inactiveVehicles.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-[#6E7785]">
                      {inactiveVehicles.length} inativo{inactiveVehicles.length > 1 ? 's' : ''}
                    </p>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('servicos-historico')}
                  className="rounded-xl border border-[#E3E6EC] bg-white p-4 text-left transition-colors hover:border-[#9A5B13]"
                >
                  <div className="flex items-center justify-between text-xs text-[#6E7785]">
                    <span>Serviços realizados</span>
                    <Wrench className="h-4 w-4 text-[#0E7A46]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111418] tabular-nums">
                    {dashboard?.summary.totalServicosRealizados ?? 0}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('orcamentos')}
                  className="rounded-xl border border-[#E3E6EC] bg-white p-4 text-left transition-colors hover:border-[#9A5B13]"
                >
                  <div className="flex items-center justify-between text-xs text-[#6E7785]">
                    <span>Orçamentos disponíveis</span>
                    <ClipboardCheck className="h-4 w-4 text-[#9A5B13]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111418] tabular-nums">
                    {dashboard?.summary.orcamentosDisponiveis ?? 0}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('agendamentos')}
                  className="rounded-xl border border-[#E3E6EC] bg-white p-4 text-left transition-colors hover:border-[#9A5B13]"
                >
                  <div className="flex items-center justify-between text-xs text-[#6E7785]">
                    <span>Próximos agendamentos</span>
                    <CalendarClock className="h-4 w-4 text-[#1D4ED8]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111418] tabular-nums">
                    {dashboard?.summary.proximosAgendamentos ?? 0}
                  </p>
                </button>
              </div>

              {/* LEMBRETES DE MANUTENÇÃO E RETORNO */}
              {(dashboard?.manutencoesProximas ?? []).length > 0 && (
                <section className="overflow-hidden rounded-xl border border-[#F2D3A4] bg-[#FFFBF4]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2D3A4]/70 px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <BellRing className="h-4 w-4 text-[#9A5B13]" />
                      <h3 className="text-sm font-bold text-[#111418]">
                        Lembretes de Manutenção e Retorno
                      </h3>
                    </div>
                    <span className="text-[11px] font-medium text-[#9A5B13]">
                      Mantenha proteção e garantia em dia
                    </span>
                  </div>
                  <div className="divide-y divide-[#F2D3A4]/50">
                    {(dashboard?.manutencoesProximas ?? []).map((m) => {
                      const badgeTone =
                        m.urgency === 'atrasada'
                          ? 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                          : m.urgency === 'proxima'
                            ? 'border-[#F2D3A4] bg-[#FEF6EB] text-[#9A5B13]'
                            : 'border-[#B8E3CB] bg-[#ECFDF3] text-[#0E7A46]';
                      const badgeText =
                        m.daysDiff < 0
                          ? `Retorno vencido há ${Math.abs(m.daysDiff)} dia(s)`
                          : m.daysDiff === 0
                            ? 'Manutenção recomendada hoje'
                            : m.daysDiff <= 30
                              ? `Retorno em ${m.daysDiff} dia(s)`
                              : `Prevista para ${fmtDate(m.proximaDataManutencao)}`;

                      return (
                        <div
                          key={m.idOs}
                          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badgeTone}`}
                              >
                                {badgeText}
                              </span>
                              <span className="font-mono text-xs font-semibold text-[#111418]">
                                {fmtDate(m.proximaDataManutencao)}
                              </span>
                            </div>
                            <p className="mt-1 text-sm font-semibold text-[#111418]">
                              {m.veiculo} {m.placa ? `(${m.placa})` : ''}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-[#525B67]">
                              Último serviço (OS Nº {m.numero_os}): {m.servicosResumo}
                            </p>
                          </div>

                          {settings.allowScheduleRequests && activeVehicles.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleOpenScheduleForMaintenance(m)}
                              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#9A5B13] px-3.5 text-xs font-semibold text-white hover:bg-[#7D490E]"
                            >
                              <CalendarClock className="h-3.5 w-3.5" />
                              <span>Solicitar Agendamento</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* Próximos agendamentos */}
                <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                  <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-3.5">
                    <h3 className="text-sm font-bold text-[#111418]">Próximos agendamentos</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('agendamentos')}
                      className="text-xs font-medium text-[#9A5B13] hover:underline"
                    >
                      Ver todos
                    </button>
                  </div>
                  <div className="divide-y divide-[#ECEFF3]">
                    {(dashboard?.proximosAgendamentosList ?? []).length === 0 ? (
                      <p className="p-5 text-xs text-[#6E7785]">
                        Nenhum agendamento futuro no momento.
                      </p>
                    ) : (
                      (dashboard?.proximosAgendamentosList ?? []).map((ag) => (
                        <div key={ag.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#111418]">
                              {ag.servicoNome}
                            </p>
                            <p className="mt-0.5 text-xs text-[#6E7785]">
                              {fmtDate(ag.data)} às {ag.horario} · {ag.veiculo}{' '}
                              {ag.placa ? `(${ag.placa})` : ''}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusTone(ag.statusLabel)}`}
                          >
                            {ag.statusLabel}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                {/* Últimos serviços realizados */}
                <section className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                  <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-3.5">
                    <h3 className="text-sm font-bold text-[#111418]">Últimos serviços realizados</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('servicos-historico')}
                      className="text-xs font-medium text-[#9A5B13] hover:underline"
                    >
                      Histórico completo
                    </button>
                  </div>
                  <div className="divide-y divide-[#ECEFF3]">
                    {(dashboard?.ultimosServicosList ?? []).length === 0 ? (
                      <p className="p-5 text-xs text-[#6E7785]">
                        Ainda não há ordens de serviço vinculadas à sua conta.
                      </p>
                    ) : (
                      (dashboard?.ultimosServicosList ?? []).map((os) => (
                        <button
                          key={os.idOs}
                          type="button"
                          onClick={() => setSelectedOrder(os)}
                          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[#FAFBFD]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#111418]">
                              OS Nº {os.numero_os} ·{' '}
                              {os.servicos.map((s) => s.nome).join(', ') || 'Serviço automotivo'}
                            </p>
                            <p className="mt-0.5 text-xs text-[#6E7785]">
                              {fmtDate(os.dataInicial)} · {os.veiculo} {os.placa ? `(${os.placa})` : ''}
                              {(os.fotosCount ?? 0) > 0 ? ` · 📷 ${os.fotosCount} foto(s)` : ''}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-mono text-xs font-bold text-[#111418] tabular-nums">
                              {fmtMoney(os.valorTotal)}
                            </p>
                            <span
                              className={`mt-1 inline-block rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${statusTone(os.status)}`}
                            >
                              {os.status}
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* 2. MEUS DADOS */}
          {activeTab === 'meus-dados' && (
            <form
              onSubmit={(e) => void handleSaveProfile(e)}
              className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white"
            >
              <div className="border-b border-[#ECEFF3] px-5 py-4">
                <h2 className="text-base font-bold text-[#111418]">Meus Dados Pessoais e Endereço</h2>
                <p className="mt-0.5 text-xs text-[#6E7785]">
                  As alterações feitas aqui atualizam diretamente seu cadastro na {studioTitle}.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-12">
                <div className="space-y-1.5 sm:col-span-6">
                  <label className="block text-xs font-semibold text-[#111418]">Nome completo</label>
                  <input
                    type="text"
                    required
                    value={profileForm.nomeCliente}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, nomeCliente: e.target.value }))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-6">
                  <label className="block text-xs font-semibold text-[#111418]">
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="tel"
                    required
                    value={profileForm.telefone}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, telefone: maskPhone(e.target.value) }))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-8">
                  <label className="block text-xs font-semibold text-[#111418]">E-mail</label>
                  <input
                    type="email"
                    required
                    value={profileForm.email}
                    onChange={(e) => setProfileForm((p) => ({ ...p, email: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-4">
                  <label className="block text-xs font-semibold text-[#111418]">CPF</label>
                  <input
                    type="text"
                    disabled
                    value={user.documento || 'Não informado'}
                    className="h-10 w-full cursor-not-allowed rounded-lg border border-[#E3E6EC] bg-[#F2F4F7] px-3 font-mono text-sm text-[#6E7785]"
                  />
                </div>

                <div className="my-1 border-t border-[#ECEFF3] sm:col-span-12" />

                <div className="space-y-1.5 sm:col-span-4">
                  <label className="block text-xs font-semibold text-[#111418]">CEP</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={profileForm.cep}
                      onChange={(e) => {
                        const m = maskCep(e.target.value);
                        setProfileForm((p) => ({ ...p, cep: m }));
                        if (m.replace(/\D/g, '').length === 8) {
                          void handleProfileCepLookup(m);
                        }
                      }}
                      className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleProfileCepLookup(profileForm.cep)}
                      disabled={profileCepLoading}
                      className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      {profileCepLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <MapPin className="h-3.5 w-3.5" />
                      )}
                      <span>CEP</span>
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5 sm:col-span-8">
                  <label className="block text-xs font-semibold text-[#111418]">Rua</label>
                  <input
                    type="text"
                    value={profileForm.rua}
                    onChange={(e) => setProfileForm((p) => ({ ...p, rua: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-3">
                  <label className="block text-xs font-semibold text-[#111418]">Número</label>
                  <input
                    type="text"
                    value={profileForm.numero}
                    onChange={(e) => setProfileForm((p) => ({ ...p, numero: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-4">
                  <label className="block text-xs font-semibold text-[#111418]">Complemento</label>
                  <input
                    type="text"
                    value={profileForm.complemento}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, complemento: e.target.value }))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-5">
                  <label className="block text-xs font-semibold text-[#111418]">Bairro</label>
                  <input
                    type="text"
                    value={profileForm.bairro}
                    onChange={(e) => setProfileForm((p) => ({ ...p, bairro: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-8">
                  <label className="block text-xs font-semibold text-[#111418]">Cidade</label>
                  <input
                    type="text"
                    value={profileForm.cidade}
                    onChange={(e) => setProfileForm((p) => ({ ...p, cidade: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-4">
                  <label className="block text-xs font-semibold text-[#111418]">Estado</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={profileForm.estado}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, estado: e.target.value.toUpperCase() }))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm uppercase outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex justify-end border-t border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3.5">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#111418] px-5 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
                >
                  <Check className="h-4 w-4" />
                  <span>{savingProfile ? 'Salvando...' : 'SALVAR ALTERAÇÕES'}</span>
                </button>
              </div>
            </form>
          )}

          {/* 3. MEUS VEÍCULOS */}
          {activeTab === 'meus-veiculos' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E3E6EC] bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                  <div>
                    <h2 className="text-base font-bold text-[#111418]">Meus Veículos</h2>
                    <p className="mt-0.5 text-xs text-[#6E7785]">
                      {activeVehicles.length} ativo{activeVehicles.length === 1 ? '' : 's'} ·{' '}
                      {inactiveVehicles.length} inativo{inactiveVehicles.length === 1 ? '' : 's'}.
                      Histórico e fotos permanecem preservados mesmo para veículos inativos.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openNewVehicleModal}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Adicionar veículo</span>
                  </button>
                </div>

                {vehicles.length > 0 && (
                  <div className="flex items-center gap-5 border-t border-[#ECEFF3] px-5">
                    {(
                      [
                        { id: 'todos', label: `Todos (${vehicles.length})` },
                        { id: 'ativo', label: `Ativos (${activeVehicles.length})` },
                        { id: 'inativo', label: `Inativos (${inactiveVehicles.length})` },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setVehicleStatusFilter(t.id)}
                        className={`border-b-2 py-2.5 text-xs font-semibold transition-colors ${
                          vehicleStatusFilter === t.id
                            ? 'border-[#9A5B13] text-[#111418]'
                            : 'border-transparent text-[#6E7785] hover:text-[#111418]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {filteredVehicles.length === 0 ? (
                <div className="rounded-xl border border-[#E3E6EC] bg-white p-8 text-center text-xs text-[#6E7785]">
                  {vehicles.length === 0
                    ? 'Nenhum veículo cadastrado ainda. Clique em "Adicionar veículo".'
                    : 'Nenhum veículo encontrado para o filtro selecionado.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {filteredVehicles.map((v) => {
                    const hasHistory = v.osCount > 0 || v.agCount > 0;
                    const isInactive = v.status === 'inativo';
                    return (
                      <div
                        key={v.idCarros}
                        className={`flex flex-col justify-between rounded-xl border border-[#E3E6EC] bg-white p-5 transition-opacity ${
                          isInactive ? 'opacity-85' : ''
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-medium text-[#6E7785]">
                                {v.montadora || v.tipo || 'Veículo'}
                              </p>
                              <h3 className="text-base font-bold text-[#111418]">{v.carro}</h3>
                            </div>
                            <span className="rounded-md border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 py-1 font-mono text-xs font-bold text-[#111418]">
                              {v.placa}
                            </span>
                          </div>

                          <dl className="mt-4 grid grid-cols-2 gap-y-2.5 text-xs text-[#525B67]">
                            <div>
                              <dt className="text-[11px] text-[#6E7785]">Ano Fab/Mod</dt>
                              <dd className="font-mono font-medium text-[#111418]">
                                {[v.anoFabricacao, v.anoModelo].filter(Boolean).join('/') || '—'}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[11px] text-[#6E7785]">Cor</dt>
                              <dd className="font-medium text-[#111418]">{v.cor || '—'}</dd>
                            </div>
                            <div>
                              <dt className="text-[11px] text-[#6E7785]">Atendimentos (OS)</dt>
                              <dd className="font-mono font-medium text-[#111418]">{v.osCount}</dd>
                            </div>
                            <div>
                              <dt className="text-[11px] text-[#6E7785]">Banco de couro</dt>
                              <dd className="font-medium text-[#111418]">{v.bancoCouro}</dd>
                            </div>
                            <div className="col-span-2 border-t border-[#ECEFF3] pt-2">
                              <dt className="text-[11px] text-[#6E7785]">Situação com o dono</dt>
                              <dd
                                className={`font-semibold ${
                                  isInactive ? 'text-[#6E7785]' : 'text-[#0E7A46]'
                                }`}
                              >
                                {isInactive
                                  ? 'Inativo (não está mais comigo)'
                                  : 'Ativo (ainda está comigo)'}
                              </dd>
                            </div>
                          </dl>
                        </div>

                        <div className="mt-4 space-y-2 border-t border-[#ECEFF3] pt-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setHistoryVehicleFilter(v.placa);
                                setHistoryStatusFilter('todos');
                                setHistoryYearFilter('todos');
                                setHistorySearch('');
                                setActiveTab('servicos-historico');
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 text-xs font-medium text-[#111418] hover:bg-[#F0F2F5]"
                            >
                              <History className="h-3.5 w-3.5 text-[#9A5B13]" />
                              <span>Ver histórico</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDossierVehicle(v)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 text-xs font-medium text-[#111418] hover:bg-[#F0F2F5]"
                            >
                              <Printer className="h-3.5 w-3.5 text-[#525B67]" />
                              <span>Dossiê PDF</span>
                            </button>
                            {settings.allowScheduleRequests && !isInactive && (
                              <button
                                type="button"
                                onClick={() => handleOpenScheduleModal(v.idCarros)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#9A5B13] px-3 text-xs font-semibold text-white hover:bg-[#7D490E]"
                              >
                                <CalendarClock className="h-3.5 w-3.5" />
                                <span>Agendar</span>
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => void handleToggleVehicleStatus(v)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-white px-3 text-xs font-medium text-[#525B67] hover:bg-[#F5F6F8] hover:text-[#111418]"
                            >
                              <span>{isInactive ? 'Reativar' : 'Marcar inativo'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditVehicleModal(v)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 text-xs font-medium text-[#111418] hover:bg-[#F0F2F5]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              disabled={hasHistory}
                              title={
                                hasHistory
                                  ? 'Veículo possui histórico de OS ou agendamentos e não pode ser excluído'
                                  : 'Excluir veículo'
                              }
                              onClick={() => void handleDeleteVehicle(v)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-white px-3 text-xs font-medium text-[#B42318] hover:bg-[#FEE2E2] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Excluir</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 4. SERVIÇOS & HISTÓRICO (UNIFICADO) */}
          {activeTab === 'servicos-historico' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E3E6EC] bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                  <div>
                    <h2 className="text-base font-bold text-[#111418]">Serviços & Histórico</h2>
                    <p className="mt-0.5 text-xs text-[#6E7785]">
                      Acompanhe suas ordens de serviço em andamento e todo o histórico realizado na{' '}
                      {studioTitle}.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7785]" />
                      <input
                        type="text"
                        value={historySearch}
                        onChange={(e) => setHistorySearch(e.target.value)}
                        placeholder="Buscar serviço, OS ou placa..."
                        className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-8 text-xs outline-none focus:border-[#9A5B13] focus:bg-white"
                      />
                    </div>
                    {vehicles.length > 0 && (
                      <select
                        value={historyVehicleFilter}
                        onChange={(e) => setHistoryVehicleFilter(e.target.value)}
                        className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs outline-none focus:border-[#9A5B13]"
                      >
                        <option value="todos">Todos os veículos</option>
                        {vehicles.map((v) => (
                          <option key={v.idCarros} value={v.placa}>
                            {v.carro} ({v.placa}){v.status === 'inativo' ? ' — inativo' : ''}
                          </option>
                        ))}
                      </select>
                    )}
                    {historyYears.length > 0 && (
                      <select
                        value={historyYearFilter}
                        onChange={(e) => setHistoryYearFilter(e.target.value)}
                        className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs outline-none focus:border-[#9A5B13]"
                      >
                        <option value="todos">Todos os anos</option>
                        {historyYears.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF3] px-5">
                  <div className="flex items-center gap-5">
                    {(
                      [
                        { id: 'todos', label: 'Todos' },
                        { id: 'em-andamento', label: 'Em andamento' },
                        { id: 'concluidos', label: 'Concluídos' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setHistoryStatusFilter(t.id)}
                        className={`border-b-2 py-2.5 text-xs font-semibold transition-colors ${
                          historyStatusFilter === t.id
                            ? 'border-[#9A5B13] text-[#111418]'
                            : 'border-transparent text-[#6E7785] hover:text-[#111418]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-4 py-2 text-xs text-[#6E7785]">
                    <span>
                      <strong className="font-mono text-[#111418] tabular-nums">
                        {filteredHistoryOrders.length}
                      </strong>{' '}
                      ordem{filteredHistoryOrders.length === 1 ? '' : 'ns'}
                    </span>
                    <span>
                      Total investido:{' '}
                      <strong className="font-mono text-[#111418] tabular-nums">
                        {fmtMoney(historyTotalValue)}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              {filteredHistoryOrders.length === 0 ? (
                <div className="rounded-xl border border-[#E3E6EC] bg-white p-8 text-center text-xs text-[#6E7785]">
                  Nenhuma ordem de serviço encontrada para os filtros selecionados.
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="border-b border-[#ECEFF3] bg-[#FAFBFD] text-[11px] font-semibold text-[#6E7785] uppercase">
                        <tr>
                          <th className="px-4 py-3">OS Nº</th>
                          <th className="px-4 py-3">Data</th>
                          <th className="px-4 py-3">Veículo</th>
                          <th className="px-4 py-3">Serviços</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Valor</th>
                          <th className="px-4 py-3 text-right">Detalhes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECEFF3]">
                        {filteredHistoryOrders.map((os) => (
                          <tr key={os.idOs} className="hover:bg-[#FAFBFD]">
                            <td className="px-4 py-3 font-mono font-bold text-[#111418]">
                              #{os.numero_os}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#525B67]">
                              {fmtDate(os.dataInicial)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-[#111418]">{os.veiculo}</div>
                              {os.placa && (
                                <div className="font-mono text-[11px] text-[#6E7785]">
                                  {os.placa}
                                </div>
                              )}
                            </td>
                            <td className="max-w-[260px] px-4 py-3 text-[#525B67]">
                              <div className="truncate">
                                {os.servicos.map((s) => s.nome).join(', ') || 'Serviço executado'}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusTone(os.status)}`}
                              >
                                {os.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold text-[#111418] tabular-nums">
                              {fmtMoney(os.valorTotal)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {(os.fotosCount ?? 0) > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedOrder(os)}
                                    title="Ver fotos do Antes e Depois"
                                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#EBD2B0] bg-[#FEF6EB] px-2 text-[11px] font-semibold text-[#9A5B13]"
                                  >
                                    <Camera className="h-3 w-3" />
                                    <span>{os.fotosCount}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedOrder(os)}
                                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E3E6EC] bg-white px-2.5 text-[11px] font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>Ver OS</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6. ORÇAMENTOS */}
          {activeTab === 'orcamentos' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-5">
                <h2 className="text-base font-bold text-[#111418]">Meus Orçamentos</h2>
                <p className="mt-0.5 text-xs text-[#6E7785]">
                  Consulte propostas de serviços, descontos, validade e aprovação online.
                </p>
              </div>

              {orcamentos.length === 0 ? (
                <div className="rounded-xl border border-[#E3E6EC] bg-white p-8 text-center text-xs text-[#6E7785]">
                  Nenhum orçamento vinculado ao seu cadastro até o momento.
                </div>
              ) : (
                <div className="space-y-4">
                  {orcamentos.map((orc) => {
                    const canDecide =
                      settings.allowCustomerQuoteApproval &&
                      orc.portalStatus === 'Aguardando aprovação';
                    return (
                      <div
                        key={orc.idOrcamento}
                        className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEFF3] px-5 py-3.5">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-bold text-[#111418]">
                                Orçamento Nº {orc.numero_orcamento}
                              </span>
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusTone(orc.portalStatus)}`}
                              >
                                {orc.portalStatus}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[#6E7785]">
                              Emitido em {fmtDate(orc.data_emissao)}
                              {orc.data_validade ? ` · Válido até ${fmtDate(orc.data_validade)}` : ''}
                              {' · '}
                              {orc.veiculo_modelo} {orc.veiculo_placa ? `(${orc.veiculo_placa})` : ''}
                            </p>
                          </div>

                          <div className="text-right">
                            <p className="text-[11px] text-[#6E7785]">Total previsto</p>
                            <p className="font-mono text-base font-bold text-[#111418] tabular-nums">
                              {fmtMoney(orc.valor_total || orc.valor_pix)}
                            </p>
                          </div>
                        </div>

                        <div className="p-5">
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="border-b border-[#ECEFF3] text-[11px] text-[#6E7785] uppercase">
                                <tr>
                                  <th className="pb-2">Serviço solicitado</th>
                                  <th className="pb-2 text-center">Qtd</th>
                                  <th className="pb-2 text-right">Cartão</th>
                                  <th className="pb-2 text-right">PIX</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#ECEFF3]">
                                {orc.servicos.map((s, i) => (
                                  <tr key={`${orc.idOrcamento}-${i}`}>
                                    <td className="py-2 font-medium text-[#111418]">{s.nome}</td>
                                    <td className="py-2 text-center font-mono text-[#525B67]">
                                      {s.quantidade || 1}
                                    </td>
                                    <td className="py-2 text-right font-mono text-[#525B67] tabular-nums">
                                      {fmtMoney(s.precoCartao)}
                                    </td>
                                    <td className="py-2 text-right font-mono font-medium text-[#111418] tabular-nums">
                                      {fmtMoney(s.precoPix)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF3] pt-3 text-xs text-[#525B67]">
                            <div className="flex flex-wrap gap-4">
                              <span>
                                Cartão: <strong className="font-mono text-[#111418]">{fmtMoney(orc.valor_cartao)}</strong>
                              </span>
                              <span>
                                PIX: <strong className="font-mono text-[#0E7A46]">{fmtMoney(orc.valor_pix)}</strong>
                              </span>
                              {orc.desconto > 0 && (
                                <span>
                                  Desconto:{' '}
                                  <strong className="font-mono text-[#111418]">
                                    {orc.tipo_desconto === 'porcento'
                                      ? `${orc.desconto}%`
                                      : fmtMoney(orc.desconto)}
                                  </strong>
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {(() => {
                                const waQuote = buildWhatsAppUrl(
                                  publicInfo.whatsapp,
                                  `Olá! Gostaria de falar sobre o Orçamento Nº ${orc.numero_orcamento}${
                                    orc.veiculo_placa ? ` (${orc.veiculo_placa})` : ''
                                  }.`
                                );
                                return waQuote ? (
                                  <a
                                    href={waQuote}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#B8E3CB] bg-[#ECFDF3] px-3 text-xs font-semibold text-[#0E7A46] hover:bg-[#D1FADF]"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                    <span>WhatsApp</span>
                                  </a>
                                ) : null;
                              })()}

                              {canDecide && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedOrcamento(orc);
                                      setQuoteActionType('recusar');
                                      setQuoteRejectReason('');
                                    }}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#F8C2C2] bg-white px-3 text-xs font-semibold text-[#B42318] hover:bg-[#FEE2E2]"
                                  >
                                    Recusar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedOrcamento(orc);
                                      setQuoteActionType('aprovar');
                                      setQuotePrefDate('');
                                      setQuotePrefTime('09:00');
                                    }}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0E7A46] px-3 text-xs font-semibold text-white hover:bg-[#0B6238]"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Aprovar orçamento</span>
                                  </button>
                                </>
                              )}

                              {orc.numero_os && (
                                <span className="font-mono text-xs font-semibold text-[#0E7A46]">
                                  Convertido na OS #{orc.numero_os}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 7. AGENDAMENTOS */}
          {activeTab === 'agendamentos' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-5">
                <div>
                  <h2 className="text-base font-bold text-[#111418]">Meus Agendamentos</h2>
                  <p className="mt-0.5 text-xs text-[#6E7785]">
                    Acompanhe seus horários confirmados ou solicite um novo agendamento para aprovação.
                  </p>
                </div>
                {settings.allowScheduleRequests && (
                  <button
                    type="button"
                    onClick={() => handleOpenScheduleModal()}
                    disabled={activeVehicles.length === 0}
                    title={
                      activeVehicles.length === 0
                        ? 'Cadastre ou reative um veículo para solicitar agendamento'
                        : undefined
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Novo agendamento</span>
                  </button>
                )}
              </div>

              {agendamentos.length === 0 ? (
                <div className="rounded-xl border border-[#E3E6EC] bg-white p-8 text-center text-xs text-[#6E7785]">
                  Nenhum agendamento registrado.
                </div>
              ) : (
                <div className="divide-y divide-[#ECEFF3] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
                  {agendamentos.map((ag) => (
                    <div
                      key={ag.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#111418]">
                            {fmtDate(ag.data)} · {ag.horario}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusTone(ag.statusLabel)}`}
                          >
                            {ag.statusLabel}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-[#111418]">{ag.servicoNome}</p>
                        <p className="mt-0.5 text-xs text-[#6E7785]">
                          {ag.veiculo} {ag.placa ? `(${ag.placa})` : ''}
                          {ag.observacoes ? ` · ${ag.observacoes}` : ''}
                        </p>
                      </div>

                      {ag.status === 'pendente' && (
                        <button
                          type="button"
                          onClick={() => void handleCancelPendingSchedule(ag.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#F8C2C2] bg-white px-3 text-xs font-semibold text-[#B42318] hover:bg-[#FEE2E2]"
                        >
                          Cancelar solicitação
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 8. ALTERAR SENHA */}
          {activeTab === 'alterar-senha' && (
            <form
              onSubmit={(e) => void handleChangePasswordSubmit(e)}
              className="mx-auto max-w-[480px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white"
            >
              <div className="border-b border-[#ECEFF3] px-5 py-4">
                <h2 className="text-base font-bold text-[#111418]">Alterar Senha</h2>
                <p className="mt-0.5 text-xs text-[#6E7785]">
                  Mantenha sua conta protegida com uma senha exclusiva.
                </p>
              </div>
              <div className="space-y-4 p-5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#111418]">Senha atual</label>
                  <input
                    type="password"
                    required
                    value={passForm.senhaAtual}
                    onChange={(e) => setPassForm((p) => ({ ...p, senhaAtual: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#111418]">Nova senha</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={passForm.novaSenha}
                    onChange={(e) => setPassForm((p) => ({ ...p, novaSenha: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#111418]">
                    Confirmar nova senha
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={passForm.confirmarSenha}
                    onChange={(e) =>
                      setPassForm((p) => ({ ...p, confirmarSenha: e.target.value }))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13] focus:bg-white"
                  />
                </div>
              </div>
              <div className="flex justify-end border-t border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3.5">
                <button
                  type="submit"
                  disabled={passSubmitting}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#111418] px-5 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{passSubmitting ? 'Atualizando...' : 'Salvar nova senha'}</span>
                </button>
              </div>
            </form>
          )}
        </main>
      </div>

      {/* VEHICLE CREATE/EDIT MODAL */}
      {vehicleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-4">
          <div className="w-full max-w-[520px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <h3 className="text-sm font-bold text-[#111418]">
                {editingVehicle ? 'Editar Veículo' : 'Novo Veículo'}
              </h3>
              <button
                type="button"
                onClick={() => setVehicleModalOpen(false)}
                className="rounded-md p-1 text-[#6E7785] hover:bg-[#F2F4F7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveVehicle(e)} className="grid grid-cols-2 gap-3 p-5">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">Marca</label>
                <input
                  type="text"
                  value={vehicleForm.montadora}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, montadora: e.target.value }))}
                  placeholder="Ex: Honda"
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">Modelo *</label>
                <input
                  type="text"
                  required
                  value={vehicleForm.carro}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, carro: e.target.value }))}
                  placeholder="Ex: Civic Touring"
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">Placa *</label>
                <input
                  type="text"
                  required
                  value={vehicleForm.placa}
                  onChange={(e) =>
                    setVehicleForm((p) => ({ ...p, placa: maskPlate(e.target.value) }))
                  }
                  placeholder="ABC1D23"
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm uppercase outline-none focus:border-[#9A5B13]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">Cor</label>
                <input
                  type="text"
                  value={vehicleForm.cor}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, cor: e.target.value }))}
                  placeholder="Ex: Preto"
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">Ano Fab.</label>
                <input
                  type="text"
                  maxLength={4}
                  value={vehicleForm.anoFabricacao}
                  onChange={(e) =>
                    setVehicleForm((p) => ({
                      ...p,
                      anoFabricacao: e.target.value.replace(/\D/g, ''),
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm outline-none focus:border-[#9A5B13]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">Ano Mod.</label>
                <input
                  type="text"
                  maxLength={4}
                  value={vehicleForm.anoModelo}
                  onChange={(e) =>
                    setVehicleForm((p) => ({
                      ...p,
                      anoModelo: e.target.value.replace(/\D/g, ''),
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm outline-none focus:border-[#9A5B13]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">Tipo</label>
                <select
                  value={vehicleForm.tipo}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, tipo: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                >
                  <option value="Carro">Carro</option>
                  <option value="SUV">SUV</option>
                  <option value="Picape">Picape</option>
                  <option value="Moto">Moto</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">Banco de couro</label>
                <select
                  value={vehicleForm.bancoCouro}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, bancoCouro: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                >
                  <option value="Não">Não</option>
                  <option value="Sim">Sim</option>
                </select>
              </div>
              <div className="col-span-2 space-y-1">
                <label className="block text-xs font-semibold text-[#111418]">
                  Situação do veículo com o dono
                </label>
                <select
                  value={vehicleForm.status}
                  onChange={(e) =>
                    setVehicleForm((p) => ({
                      ...p,
                      status: e.target.value === 'inativo' ? 'inativo' : 'ativo',
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                >
                  <option value="ativo">Ativo — ainda está comigo</option>
                  <option value="inativo">Inativo — vendido ou não está mais comigo</option>
                </select>
                <p className="text-[11px] text-[#6E7785]">
                  Ao marcar como inativo, todo o histórico de OS e fotos continua preservado.
                </p>
              </div>
              <div className="col-span-2 mt-2 flex justify-end gap-2 border-t border-[#ECEFF3] pt-3">
                <button
                  type="button"
                  onClick={() => setVehicleModalOpen(false)}
                  className="h-9 rounded-lg border border-[#E3E6EC] px-4 text-xs font-semibold text-[#525B67]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingVehicle}
                  className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932]"
                >
                  {savingVehicle ? 'Salvando...' : 'Salvar veículo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* READ-ONLY SERVICE ORDER DETAIL MODAL */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-4">
          <div className="max-h-[90vh] w-full max-w-[680px] overflow-y-auto rounded-xl border border-[#E3E6EC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold text-[#9A5B13] uppercase">
                  Ordem de Serviço (Somente Leitura)
                </p>
                <h3 className="font-mono text-base font-bold text-[#111418]">
                  OS Nº {selectedOrder.numero_os} · {selectedOrder.veiculo}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="rounded-md p-1 text-[#6E7785] hover:bg-[#F2F4F7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5 text-xs">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <span className="text-[#6E7785]">Entrada</span>
                  <p className="font-mono font-semibold text-[#111418]">
                    {fmtDate(selectedOrder.dataInicial)}
                  </p>
                </div>
                <div>
                  <span className="text-[#6E7785]">Entrega</span>
                  <p className="font-mono font-semibold text-[#111418]">
                    {fmtDate(selectedOrder.dataFinal)}
                  </p>
                </div>
                <div>
                  <span className="text-[#6E7785]">Placa</span>
                  <p className="font-mono font-semibold text-[#111418]">
                    {selectedOrder.placa || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[#6E7785]">Status</span>
                  <p className="font-semibold text-[#111418]">{selectedOrder.status}</p>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg border border-[#E3E6EC]">
                <div className="overflow-x-auto">
                <table className="w-full min-w-[360px] text-left text-xs">
                  <thead className="border-b border-[#ECEFF3] bg-[#FAFBFD] text-[11px] text-[#6E7785]">
                    <tr>
                      <th className="px-3 py-2">Serviço executado</th>
                      <th className="px-3 py-2 text-center">Qtd</th>
                      <th className="px-3 py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEFF3]">
                    {selectedOrder.servicos.map((s) => (
                      <tr key={s.idServicos_os}>
                        <td className="px-3 py-2 font-medium text-[#111418]">{s.nome}</td>
                        <td className="px-3 py-2 text-center font-mono">{s.quantidade}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                          {fmtMoney(s.subTotal || s.preco)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>

              {(() => {
                const careTips = getPostServiceCareTips(selectedOrder.servicos);
                if (!selectedOrder.garantia && !selectedOrder.proximaDataManutencao && careTips.length === 0) {
                  return null;
                }
                return (
                  <div className="space-y-2.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3.5">
                    <div className="flex items-center gap-1.5 font-semibold text-[#111418]">
                      <ShieldCheck className="h-4 w-4 text-[#0E7A46]" />
                      <span>Garantia e Cuidados Pós-Serviço</span>
                    </div>
                    {selectedOrder.garantia && (
                      <p className="text-[#525B67]">
                        <strong className="text-[#111418]">Garantia:</strong> {selectedOrder.garantia}
                      </p>
                    )}
                    {selectedOrder.proximaDataManutencao && (
                      <p className="rounded-md border border-[#F2D3A4] bg-[#FEF6EB] px-2.5 py-2 text-[#9A5B13]">
                        Próxima revisão/manutenção recomendada em{' '}
                        <strong className="font-mono">{fmtDate(selectedOrder.proximaDataManutencao)}</strong>
                      </p>
                    )}
                    {careTips.length > 0 && (
                      <ul className="space-y-1.5 text-[#525B67]">
                        {careTips.map((c) => (
                          <li key={c.title}>
                            <strong className="text-[#111418]">{c.title}:</strong> {c.tip}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })()}
              {selectedOrder.observacoes && (
                <div>
                  <p className="font-semibold text-[#111418]">Observações do atendimento</p>
                  <p className="mt-0.5 whitespace-pre-line text-[#525B67]">
                    {selectedOrder.observacoes}
                  </p>
                </div>
              )}
              {selectedOrder.laudoTecnico && (
                <div>
                  <p className="font-semibold text-[#111418]">Laudo Técnico</p>
                  <p className="mt-0.5 whitespace-pre-line text-[#525B67]">
                    {selectedOrder.laudoTecnico}
                  </p>
                </div>
              )}

              {/* FOTOS DO ANTES E DEPOIS */}
              <OsBeforeAfterGallery
                idOs={selectedOrder.idOs}
                mode="client"
                initialPhotos={selectedOrder.fotos ?? []}
              />

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF3] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-[#6E7785]">
                    {selectedOrder.faturado ? 'Pagamento faturado' : 'Acompanhamento de OS'}
                  </span>
                  {(() => {
                    const waOs = buildWhatsAppUrl(
                      publicInfo.whatsapp,
                      `Olá! Gostaria de falar sobre a OS Nº ${selectedOrder.numero_os}${
                        selectedOrder.placa ? ` (${selectedOrder.placa})` : ''
                      }.`
                    );
                    return waOs ? (
                      <a
                        href={waOs}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#B8E3CB] bg-[#ECFDF3] px-3 text-xs font-semibold text-[#0E7A46] hover:bg-[#D1FADF]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Falar sobre esta OS</span>
                      </a>
                    ) : null;
                  })()}
                </div>
                <span className="font-mono text-base font-bold text-[#111418] tabular-nums">
                  Total: {fmtMoney(selectedOrder.valorTotal)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* QUOTE APPROVAL / REJECTION MODAL */}
      {selectedOrcamento && quoteActionType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-4">
          <div className="w-full max-w-[440px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <h3 className="text-sm font-bold text-[#111418]">
                {quoteActionType === 'aprovar'
                  ? `Aprovar Orçamento Nº ${selectedOrcamento.numero_orcamento}`
                  : `Recusar Orçamento Nº ${selectedOrcamento.numero_orcamento}`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSelectedOrcamento(null);
                  setQuoteActionType(null);
                }}
                className="rounded-md p-1 text-[#6E7785] hover:bg-[#F2F4F7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleQuoteRespondSubmit(e)} className="space-y-4 p-5 text-xs">
              {quoteActionType === 'aprovar' ? (
                <>
                  <p className="text-[#525B67]">
                    Ao confirmar a aprovação, uma Ordem de Serviço será aberta automaticamente para{' '}
                    <strong className="text-[#111418]">{selectedOrcamento.veiculo_modelo}</strong>.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block font-semibold text-[#111418]">
                        Data preferida (opcional)
                      </label>
                      <input
                        type="date"
                        value={quotePrefDate}
                        onChange={(e) => setQuotePrefDate(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-sm outline-none focus:border-[#9A5B13]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block font-semibold text-[#111418]">Horário</label>
                      <input
                        type="time"
                        value={quotePrefTime}
                        onChange={(e) => setQuotePrefTime(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-sm outline-none focus:border-[#9A5B13]"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-1.5">
                  <label className="block font-semibold text-[#111418]">
                    Motivo da recusa (opcional)
                  </label>
                  <textarea
                    rows={3}
                    value={quoteRejectReason}
                    onChange={(e) => setQuoteRejectReason(e.target.value)}
                    placeholder="Ex: Gostaria de ajustar algum item ou fazer em outra data"
                    className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-2.5 text-sm outline-none focus:border-[#9A5B13]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-[#ECEFF3] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOrcamento(null);
                    setQuoteActionType(null);
                  }}
                  className="h-9 rounded-lg border border-[#E3E6EC] px-4 font-semibold text-[#525B67]"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={quoteSubmitting}
                  className={`h-9 rounded-lg px-4 font-semibold text-white ${
                    quoteActionType === 'aprovar'
                      ? 'bg-[#0E7A46] hover:bg-[#0B6238]'
                      : 'bg-[#B42318] hover:bg-[#912018]'
                  }`}
                >
                  {quoteSubmitting
                    ? 'Enviando...'
                    : quoteActionType === 'aprovar'
                      ? 'Confirmar aprovação'
                      : 'Confirmar recusa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SCHEDULE REQUEST MODAL */}
      {scheduleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-4">
          <div className="w-full max-w-[480px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <h3 className="text-sm font-bold text-[#111418]">Solicitar Novo Agendamento</h3>
              <button
                type="button"
                onClick={() => setScheduleModalOpen(false)}
                className="rounded-md p-1 text-[#6E7785] hover:bg-[#F2F4F7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateScheduleRequest(e)} className="space-y-3.5 p-5 text-xs">
              <div className="space-y-1">
                <label className="block font-semibold text-[#111418]">Veículo *</label>
                <select
                  required
                  value={scheduleForm.carro_id}
                  onChange={(e) =>
                    setScheduleForm((p) => ({ ...p, carro_id: Number(e.target.value) }))
                  }
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                >
                  {activeVehicles.map((v) => (
                    <option key={v.idCarros} value={v.idCarros}>
                      {[v.montadora, v.carro].filter(Boolean).join(' ')} ({v.placa})
                    </option>
                  ))}
                </select>
                {inactiveVehicles.length > 0 && (
                  <p className="text-[11px] text-[#6E7785]">
                    Apenas veículos ativos podem ser agendados.
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-[#111418]">Serviço desejado *</label>
                <select
                  required
                  value={scheduleForm.servico_id}
                  onChange={(e) =>
                    setScheduleForm((p) => ({ ...p, servico_id: Number(e.target.value) }))
                  }
                  className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                >
                  {catalogServices.map((s) => (
                    <option key={s.idServicos} value={s.idServicos}>
                      {s.nome} {s.preco > 0 ? `· ${fmtMoney(s.preco)}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">Data *</label>
                  <input
                    type="date"
                    required
                    min={new Date().toISOString().slice(0, 10)}
                    value={scheduleForm.data}
                    onChange={(e) => setScheduleForm((p) => ({ ...p, data: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-semibold text-[#111418]">Horário preferido *</label>
                  <input
                    type="time"
                    required
                    value={scheduleForm.horario}
                    onChange={(e) => setScheduleForm((p) => ({ ...p, horario: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-[#111418]">Observações</label>
                <textarea
                  rows={2}
                  value={scheduleForm.observacoes}
                  onChange={(e) =>
                    setScheduleForm((p) => ({ ...p, observacoes: e.target.value }))
                  }
                  placeholder="Alguma observação especial sobre o veículo ou horário?"
                  className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-2.5 text-sm outline-none focus:border-[#9A5B13]"
                />
              </div>

              <p className="rounded-lg border border-[#F2D3A4] bg-[#FEF6EB] p-2.5 text-[11px] text-[#9A5B13]">
                Sua solicitação ficará com status "Aguardando confirmação" até validação da recepção.
              </p>

              <div className="flex justify-end gap-2 border-t border-[#ECEFF3] pt-3">
                <button
                  type="button"
                  onClick={() => setScheduleModalOpen(false)}
                  className="h-9 rounded-lg border border-[#E3E6EC] px-4 font-semibold text-[#525B67]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={scheduleSubmitting}
                  className="h-9 rounded-lg bg-[#111418] px-4 font-semibold text-white hover:bg-[#232932]"
                >
                  {scheduleSubmitting ? 'Enviando...' : 'Enviar solicitação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
            toast.isError ? 'bg-[#B91C1C]' : 'bg-[#111418]'
          }`}
        >
          {!toast.isError && <Check className="h-3.5 w-3.5 text-[#4ADE80]" />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>

      {/* PRINTABLE VEHICLE DOSSIER MODAL (PDF VIA BROWSER PRINT) */}
      {dossierVehicle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-4 print:static print:bg-transparent print:p-0">
          <div className="print-only-sheet max-h-[90vh] w-full max-w-[780px] overflow-y-auto rounded-xl border border-[#E3E6EC] bg-white shadow-xl print:max-h-none print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
            <div className="no-print flex items-center justify-between border-b border-[#ECEFF3] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-[#111418]">Dossiê de Cuidados do Veículo</h3>
                <p className="text-[11px] text-[#6E7785]">
                  Visualize abaixo ou clique em Imprimir / Salvar PDF para compartilhar.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white hover:bg-[#232932]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir / Salvar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDossierVehicle(null)}
                  className="rounded-md p-1.5 text-[#6E7785] hover:bg-[#F2F4F7]"
                  aria-label="Fechar dossiê"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-5 p-6 text-xs text-[#111418]">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E3E6EC] pb-4">
                <div>
                  <p className="text-[11px] font-semibold text-[#9A5B13] uppercase">
                    Histórico de Estética Automotiva
                  </p>
                  <h2 className="mt-0.5 text-xl font-bold text-[#111418]">{studioTitle}</h2>
                  <p className="mt-0.5 text-xs text-[#6E7785]">
                    Emitido em {new Date().toLocaleDateString('pt-BR')} · Cliente:{' '}
                    {user.nomeCliente}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-[#6E7785]">Placa</p>
                  <p className="font-mono text-lg font-bold text-[#111418]">
                    {dossierVehicle.placa}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-4 sm:grid-cols-4">
                <div>
                  <span className="text-[11px] text-[#6E7785]">Veículo</span>
                  <p className="font-semibold text-[#111418]">
                    {[dossierVehicle.montadora, dossierVehicle.carro].filter(Boolean).join(' ')}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-[#6E7785]">Ano Fab/Mod</span>
                  <p className="font-mono font-semibold text-[#111418]">
                    {[dossierVehicle.anoFabricacao, dossierVehicle.anoModelo]
                      .filter(Boolean)
                      .join('/') || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-[#6E7785]">Cor</span>
                  <p className="font-semibold text-[#111418]">{dossierVehicle.cor || '—'}</p>
                </div>
                <div>
                  <span className="text-[11px] text-[#6E7785]">Situação</span>
                  <p className="font-semibold text-[#111418]">
                    {dossierVehicle.status === 'inativo' ? 'Inativo' : 'Ativo'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-[#E3E6EC] p-3">
                  <span className="text-[11px] text-[#6E7785]">Ordens de Serviço registradas</span>
                  <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
                    {dossierOrders.length}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E3E6EC] p-3">
                  <span className="text-[11px] text-[#6E7785]">Total investido em cuidados</span>
                  <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
                    {fmtMoney(dossierTotalValue)}
                  </p>
                </div>
              </div>

              {dossierOrders.length === 0 ? (
                <p className="rounded-lg border border-[#E3E6EC] p-4 text-center text-xs text-[#6E7785]">
                  Nenhuma ordem de serviço registrada para este veículo até o momento.
                </p>
              ) : (
                <div className="overflow-hidden rounded-lg border border-[#E3E6EC]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-[10.5px] font-semibold text-[#6E7785] uppercase">
                      <tr>
                        <th className="px-3 py-2">OS</th>
                        <th className="px-3 py-2">Data</th>
                        <th className="px-3 py-2">Serviços realizados</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEFF3]">
                      {dossierOrders.map((os) => (
                        <tr key={os.idOs}>
                          <td className="px-3 py-2 font-mono font-semibold text-[#111418]">
                            #{os.numero_os}
                          </td>
                          <td className="px-3 py-2 font-mono text-[#525B67]">
                            {fmtDate(os.dataInicial)}
                          </td>
                          <td className="px-3 py-2 text-[#111418]">
                            <div>
                              {os.servicos.map((s) => s.nome).join(', ') || 'Serviço executado'}
                            </div>
                            {os.garantia && (
                              <div className="mt-0.5 text-[10.5px] text-[#6E7785]">
                                Garantia: {os.garantia}
                              </div>
                            )}
                            {os.proximaDataManutencao && (
                              <div className="mt-0.5 text-[10.5px] text-[#9A5B13]">
                                Próx. manutenção: {fmtDate(os.proximaDataManutencao)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[#525B67]">{os.status}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-[#111418] tabular-nums">
                            {fmtMoney(os.valorTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <p className="border-t border-[#ECEFF3] pt-3 text-[10.5px] text-[#6E7785]">
                Documento emitido pela Área do Cliente · {studioTitle}. Valores e serviços refletem
                as ordens de serviço registradas no sistema.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
