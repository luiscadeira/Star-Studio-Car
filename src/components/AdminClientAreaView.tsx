import { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Camera,
  Car,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { createDbClient } from '../utils/starDbApi';
import {
  type DbAgendamentoRow,
  type DbOrcamentoRow,
  type DbVehicleRow,
  aprovarOrcamento,
  createVehicle,
  fetchAgendamentos,
  fetchOrcamentos,
  fetchVehicles,
  updateAgendamentoStatus,
  updateOrcamentoStatus,
} from '../utils/starModulesApi';
import {
  buildPortalWhatsAppInviteMessage,
  buildPortalWhatsAppInviteUrl,
  buildWhatsAppUrl,
} from '../utils/whatsapp';
import { OsBeforeAfterGallery } from './OsBeforeAfterGallery';
import {
  type AdminClientDossier,
  type AdminClientServiceFeedItem,
  type AdminPortalAccountsPayload,
  type AdminPortalClientSummary,
  type ClientPortalSettings,
  fetchAdmClientDossier,
  fetchAdmClientServicesFeed,
  fetchAdmPortalAccounts,
  fetchAdmPortalClients,
  generateAdmPortalRecoveryCode,
  lookupCep,
  provisionAdmClientPortalAccess,
  toggleAdmPortalAccountStatus,
  updateAdmClientProfile,
  updateAdmPortalSettings,
  updateAdmClientAccess,
  generateAdmClientUpdateLink,
} from '../utils/clientPortalApi';

type AdminClientSubmenu =
  | 'clientes'
  | 'novo'
  | 'veiculos'
  | 'servicos'
  | 'orcamentos'
  | 'agendamentos'
  | 'acessos';

interface AdminClientAreaViewProps {
  canCreateEdit: boolean;
  canViewFinance: boolean;
  onNotify: (message: string, isError?: boolean) => void;
  onDataChanged?: () => void;
  onCopyText: (text: string, label: string) => void;
}

function fmtMoney(v: number): string {
  return (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function fmtDate(raw?: string | null): string {
  if (!raw) return '—';
  const clean = raw.slice(0, 10);
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return raw;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function fmtDateTime(raw?: string | null): string {
  if (!raw) return 'Nunca acessou';
  const datePart = fmtDate(raw);
  const timePart = raw.length >= 16 ? raw.slice(11, 16) : '';
  return timePart ? `${datePart} às ${timePart}` : datePart;
}

function maskCep(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  return d.length <= 5 ? d : `${d.slice(0, 5)}-${d.slice(5)}`;
}

function maskPhone(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function maskPlate(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8);
}

export function AdminClientAreaView({
  canCreateEdit,
  canViewFinance,
  onNotify,
  onDataChanged,
  onCopyText,
}: AdminClientAreaViewProps) {
  const [submenu, setSubmenu] = useState<AdminClientSubmenu>('clientes');
  const [loading, setLoading] = useState(false);

  // 1. Clientes cadastrados
  const [clientsSearch, setClientsSearch] = useState('');
  const [clientsFilter, setClientsFilter] = useState('todos');
  const [clientsList, setClientsList] = useState<AdminPortalClientSummary[]>([]);
  const [clientsSummary, setClientsSummary] = useState({
    totalClientes: 0,
    portalAtivos: 0,
    portalBloqueados: 0,
    semAcesso: 0,
  });

  // 2. Novo cliente
  const [newCliForm, setNewCliForm] = useState({
    nomeCliente: '',
    documento: '',
    telefone: '',
    email: '',
    cep: '',
    rua: '',
    numero: '',
    complemento: '',
    bairro: '',
    cidade: '',
    estado: '',
    observacoes: '',
    veiculo: '',
    placa: '',
    cor: '',
    criarAcesso: true,
    senhaInicial: '',
  });
  const [newCliCepLoading, setNewCliCepLoading] = useState(false);
  const [newCliSubmitting, setNewCliSubmitting] = useState(false);

  // 3. Veículos dos clientes
  const [vehiclesSearch, setVehiclesSearch] = useState('');
  const [vehiclesList, setVehiclesList] = useState<DbVehicleRow[]>([]);

  // 4. Serviços dos clientes
  const [servicesSearch, setServicesSearch] = useState('');
  const [servicesFeed, setServicesFeed] = useState<AdminClientServiceFeedItem[]>([]);

  // 5. Orçamentos
  const [orcSearch, setOrcSearch] = useState('');
  const [orcList, setOrcList] = useState<DbOrcamentoRow[]>([]);

  // 6. Agendamentos
  const [agSearch, setAgSearch] = useState('');
  const [agStatusFilter, setAgStatusFilter] = useState('todos');
  const [agList, setAgList] = useState<DbAgendamentoRow[]>([]);

  // 7. Usuários e acessos
  const [accountsData, setAccountsData] = useState<AdminPortalAccountsPayload | null>(null);
  const [portalSettings, setPortalSettings] = useState<ClientPortalSettings>({
    allowCustomerQuoteApproval: true,
    allowSelfRegistration: true,
    allowScheduleRequests: true,
  });

  // Ficha Completa do Cliente (Dossier Modal)
  const [dossier, setDossier] = useState<AdminClientDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierTab, setDossierTab] = useState<'dados' | 'veiculos' | 'servicos' | 'orcamentos' | 'agendamentos' | 'acessos'>('dados');
  const [editingDossierProfile, setEditingDossierProfile] = useState(false);
  const [dossierProfileForm, setDossierProfileForm] = useState<Record<string, string>>({});
  const [savingDossierProfile, setSavingDossierProfile] = useState(false);
  const [editingAccess, setEditingAccess] = useState(false);
  const [accessForm, setAccessForm] = useState({
    email: '',
    senha: '',
    confirmarSenha: '',
    status: 'ativo' as 'ativo' | 'bloqueado',
  });
  const [savingAccess, setSavingAccess] = useState(false);
  const [generatingUpdateLink, setGeneratingUpdateLink] = useState(false);

  // Quick Provision Access Modal & Add Vehicle to Dossier
  const [provisionTarget, setProvisionTarget] = useState<{
    idClientes: number;
    nomeCliente: string;
    email: string;
    phone?: string;
  } | null>(null);
  const [provisionEmail, setProvisionEmail] = useState('');
  const [provisionPassword, setProvisionPassword] = useState('');
  const [provisionSubmitting, setProvisionSubmitting] = useState(false);

  const [lastProvisionInvite, setLastProvisionInvite] = useState<{
    idClientes: number;
    clienteNome: string;
    phone: string;
    email: string;
    senhaInicial?: string;
    hasPortal: boolean;
  } | null>(null);

  const [photoModalOs, setPhotoModalOs] = useState<{
    idOs: number;
    numero_os: number;
    subtitle: string;
  } | null>(null);

  const [recoveryResult, setRecoveryResult] = useState<{
    nomeCliente: string;
    codigo: string;
  } | null>(null);

  const [addCarToClientId, setAddCarToClientId] = useState<number | null>(null);
  const [addCarForm, setAddCarForm] = useState({
    montadora: '',
    carro: '',
    placa: '',
    cor: '',
    anoFabricacao: '',
    anoModelo: '',
    tipo: 'Carro',
  });
  const [addCarSubmitting, setAddCarSubmitting] = useState(false);

  const portalUrl = typeof window !== 'undefined' ? `${window.location.origin}/?area=cliente` : '/?area=cliente';

  const loadClientsTab = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdmPortalClients(clientsSearch, clientsFilter);
      setClientsList(res.clients);
      setClientsSummary(res.summary);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao listar clientes.', true);
    } finally {
      setLoading(false);
    }
  }, [clientsSearch, clientsFilter, onNotify]);

  const loadVehiclesTab = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchVehicles({ search: vehiclesSearch });
      setVehiclesList(res.vehicles);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar veículos.', true);
    } finally {
      setLoading(false);
    }
  }, [vehiclesSearch, onNotify]);

  const loadServicesTab = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdmClientServicesFeed(servicesSearch);
      setServicesFeed(res.items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar serviços.', true);
    } finally {
      setLoading(false);
    }
  }, [servicesSearch, onNotify]);

  const loadOrcamentosTab = useCallback(async () => {
    setLoading(true);
    try {
      const [orcRes, accRes] = await Promise.all([
        fetchOrcamentos({ search: orcSearch }),
        fetchAdmPortalAccounts(),
      ]);
      setOrcList(orcRes.orcamentos);
      setPortalSettings(accRes.settings);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar orçamentos.', true);
    } finally {
      setLoading(false);
    }
  }, [orcSearch, onNotify]);

  const loadAgendamentosTab = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAgendamentos({
        search: agSearch,
        status: agStatusFilter === 'todos' ? undefined : agStatusFilter,
      });
      setAgList(res.agendamentos);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar agendamentos.', true);
    } finally {
      setLoading(false);
    }
  }, [agSearch, agStatusFilter, onNotify]);

  const loadAccountsTab = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdmPortalAccounts();
      setAccountsData(res);
      setPortalSettings(res.settings);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar contas do portal.', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (submenu === 'clientes') void loadClientsTab();
    if (submenu === 'veiculos') void loadVehiclesTab();
    if (submenu === 'servicos') void loadServicesTab();
    if (submenu === 'orcamentos') void loadOrcamentosTab();
    if (submenu === 'agendamentos') void loadAgendamentosTab();
    if (submenu === 'acessos') void loadAccountsTab();
  }, [
    submenu,
    loadClientsTab,
    loadVehiclesTab,
    loadServicesTab,
    loadOrcamentosTab,
    loadAgendamentosTab,
    loadAccountsTab,
  ]);

  const openClientDossier = async (idClientes: number, startEditing = false) => {
    setDossierLoading(true);
    setDossierTab('dados');
    setEditingDossierProfile(startEditing);
    setEditingAccess(false);
    try {
      const res = await fetchAdmClientDossier(idClientes);
      setDossier(res.dossier);
      setDossierProfileForm({
        nomeCliente: res.dossier.cliente.nomeCliente,
        documento: res.dossier.cliente.documento,
        telefone: res.dossier.cliente.celular || res.dossier.cliente.telefone,
        email: res.dossier.cliente.email,
        cep: res.dossier.cliente.cep,
        rua: res.dossier.cliente.rua,
        numero: res.dossier.cliente.numero,
        complemento: res.dossier.cliente.complemento,
        bairro: res.dossier.cliente.bairro,
        cidade: res.dossier.cliente.cidade,
        estado: res.dossier.cliente.estado,
        observacoes: res.dossier.cliente.observacoes,
      });
      setAccessForm({
        email: res.dossier.portal?.email || res.dossier.cliente.email || '',
        senha: '',
        confirmarSenha: '',
        status: res.dossier.portal?.status || 'ativo',
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao abrir ficha do cliente.', true);
    } finally {
      setDossierLoading(false);
    }
  };

  const handleSaveAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    if (accessForm.senha && accessForm.senha.length < 6) {
      onNotify('A nova senha deve ter pelo menos 6 caracteres.', true);
      return;
    }
    if (accessForm.senha && accessForm.senha !== accessForm.confirmarSenha) {
      onNotify('As senhas não conferem.', true);
      return;
    }
    setSavingAccess(true);
    try {
      await updateAdmClientAccess(dossier.cliente.idClientes, {
        email: accessForm.email,
        senha: accessForm.senha || undefined,
        status: accessForm.status,
      });
      onNotify('Dados de acesso atualizados com sucesso!');
      setEditingAccess(false);
      await openClientDossier(dossier.cliente.idClientes);
      void loadClientsTab();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar acesso.', true);
    } finally {
      setSavingAccess(false);
    }
  };

  const handleSendUpdateLink = async (viaWhatsapp: boolean) => {
    if (!dossier) return;
    setGeneratingUpdateLink(true);
    try {
      const res = await generateAdmClientUpdateLink(dossier.cliente.idClientes);
      if (viaWhatsapp) {
        const msg = `Olá ${dossier.cliente.nomeCliente}, aqui está o link seguro para atualizar seus dados e veículos na STAR STUDIO CAR:\n\n${res.link}\n\n(Válido por 24 horas).`;
        const phone = dossier.cliente.celular || dossier.cliente.telefone || '';
        const url = buildWhatsAppUrl(phone, msg);
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        onCopyText(res.link, 'Link de atualização copiado com sucesso!');
      }
      onNotify('Link de atualização gerado com sucesso.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao gerar link.', true);
    } finally {
      setGeneratingUpdateLink(false);
    }
  };

  const handleNewClientCepLookup = async (raw: string) => {
    const d = raw.replace(/\D/g, '');
    if (d.length !== 8) return;
    setNewCliCepLoading(true);
    try {
      const addr = await lookupCep(d);
      setNewCliForm((p) => ({
        ...p,
        cep: addr.cep,
        rua: addr.logradouro || p.rua,
        bairro: addr.bairro || p.bairro,
        cidade: addr.localidade || p.cidade,
        estado: addr.uf || p.estado,
      }));
      onNotify('Endereço preenchido via ViaCEP.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CEP não encontrado.', true);
    } finally {
      setNewCliCepLoading(false);
    }
  };

  const handleCreateNewClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCliForm.nomeCliente.trim()) {
      onNotify('Informe o nome completo do cliente.', true);
      return;
    }
    if (newCliForm.criarAcesso && (!newCliForm.email.trim() || newCliForm.senhaInicial.length < 6)) {
      onNotify('Para criar acesso ao portal, informe e-mail válido e senha inicial de no mínimo 6 caracteres.', true);
      return;
    }
    setNewCliSubmitting(true);
    try {
      const created = await createDbClient({
        nomeCliente: newCliForm.nomeCliente.trim(),
        documento: newCliForm.documento.trim(),
        telefone: newCliForm.telefone.trim(),
        celular: newCliForm.telefone.trim(),
        email: newCliForm.email.trim(),
        cep: newCliForm.cep.trim(),
        rua: newCliForm.rua.trim(),
        numero: newCliForm.numero.trim(),
        complemento: newCliForm.complemento.trim(),
        bairro: newCliForm.bairro.trim(),
        cidade: newCliForm.cidade.trim(),
        estado: newCliForm.estado.trim().toUpperCase(),
        observacoes: newCliForm.observacoes.trim(),
        veiculo: newCliForm.veiculo.trim(),
        placa: newCliForm.placa.trim(),
        cor: newCliForm.cor.trim(),
      });

      if (newCliForm.criarAcesso) {
        await provisionAdmClientPortalAccess(created.idClientes, {
          email: newCliForm.email.trim(),
          senhaInicial: newCliForm.senhaInicial,
        });
      }

      setLastProvisionInvite({
        idClientes: created.idClientes,
        clienteNome: newCliForm.nomeCliente.trim(),
        phone: newCliForm.telefone.trim(),
        email: newCliForm.email.trim(),
        senhaInicial: newCliForm.criarAcesso ? newCliForm.senhaInicial : undefined,
        hasPortal: newCliForm.criarAcesso,
      });

      onNotify(
        newCliForm.criarAcesso
          ? `Cliente Nº ${created.numero_cadastro} cadastrado com acesso ao portal!`
          : `Cliente Nº ${created.numero_cadastro} cadastrado com sucesso!`
      );
      setNewCliForm({
        nomeCliente: '',
        documento: '',
        telefone: '',
        email: '',
        cep: '',
        rua: '',
        numero: '',
        complemento: '',
        bairro: '',
        cidade: '',
        estado: '',
        observacoes: '',
        veiculo: '',
        placa: '',
        cor: '',
        criarAcesso: true,
        senhaInicial: '',
      });
      onDataChanged?.();
      setSubmenu('clientes');
      void openClientDossier(created.idClientes);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao cadastrar cliente.', true);
    } finally {
      setNewCliSubmitting(false);
    }
  };

  const handleSaveDossierProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    setSavingDossierProfile(true);
    try {
      await updateAdmClientProfile(dossier.cliente.idClientes, dossierProfileForm);
      onNotify('Cadastro do cliente atualizado com sucesso.');
      setEditingDossierProfile(false);
      await openClientDossier(dossier.cliente.idClientes);
      void loadClientsTab();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar cadastro.', true);
    } finally {
      setSavingDossierProfile(false);
    }
  };

  const handleToggleAccountStatus = async (
    idUsuarioCliente: number,
    nextStatus: 'ativo' | 'bloqueado'
  ) => {
    try {
      await toggleAdmPortalAccountStatus(idUsuarioCliente, nextStatus);
      onNotify(
        nextStatus === 'bloqueado'
          ? 'Acesso do cliente bloqueado com segurança.'
          : 'Acesso do cliente ativado com sucesso.'
      );
      if (dossier && dossier.portal?.idUsuarioCliente === idUsuarioCliente) {
        await openClientDossier(dossier.cliente.idClientes);
      }
      if (submenu === 'clientes') void loadClientsTab();
      if (submenu === 'acessos') void loadAccountsTab();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao alterar status da conta.', true);
    }
  };

  const handleGenerateRecoveryCode = async (idUsuarioCliente: number, nomeCliente: string) => {
    try {
      const res = await generateAdmPortalRecoveryCode(idUsuarioCliente);
      setRecoveryResult({ nomeCliente, codigo: res.codigo });
      if (dossier && dossier.portal?.idUsuarioCliente === idUsuarioCliente) {
        await openClientDossier(dossier.cliente.idClientes);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao gerar código.', true);
    }
  };

  const handleProvisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!provisionTarget) return;
    setProvisionSubmitting(true);
    try {
      await provisionAdmClientPortalAccess(provisionTarget.idClientes, {
        email: provisionEmail.trim(),
        senhaInicial: provisionPassword,
      });
      onNotify(`Acesso ao portal criado para ${provisionTarget.nomeCliente}.`);
      const targetId = provisionTarget.idClientes;
      setLastProvisionInvite({
        idClientes: targetId,
        clienteNome: provisionTarget.nomeCliente,
        phone: provisionTarget.phone || '',
        email: provisionEmail.trim(),
        senhaInicial: provisionPassword,
        hasPortal: true,
      });
      setProvisionTarget(null);
      if (dossier?.cliente.idClientes === targetId) {
        await openClientDossier(targetId);
      }
      if (submenu === 'clientes') void loadClientsTab();
      if (submenu === 'acessos') void loadAccountsTab();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar acesso.', true);
    } finally {
      setProvisionSubmitting(false);
    }
  };

  const handleAddCarToDossier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addCarToClientId) return;
    setAddCarSubmitting(true);
    try {
      await createVehicle({
        idClientes: addCarToClientId,
        montadora: addCarForm.montadora,
        carro: addCarForm.carro,
        placa: addCarForm.placa,
        cor: addCarForm.cor,
        anoFabricacao: addCarForm.anoFabricacao,
        anoModelo: addCarForm.anoModelo,
        tipo: addCarForm.tipo,
        bancoCouro: 'Não',
      });
      onNotify('Veículo cadastrado para o cliente!');
      const targetId = addCarToClientId;
      setAddCarToClientId(null);
      setAddCarForm({
        montadora: '',
        carro: '',
        placa: '',
        cor: '',
        anoFabricacao: '',
        anoModelo: '',
        tipo: 'Carro',
      });
      if (dossier?.cliente.idClientes === targetId) {
        await openClientDossier(targetId);
      }
      if (submenu === 'veiculos') void loadVehiclesTab();
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao adicionar veículo.', true);
    } finally {
      setAddCarSubmitting(false);
    }
  };

  const handleTogglePortalSetting = async (key: keyof ClientPortalSettings, value: boolean) => {
    try {
      const res = await updateAdmPortalSettings({ [key]: value });
      setPortalSettings(res.settings);
      onNotify('Configuração da Área do Cliente atualizada.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar configuração.', true);
    }
  };

  const handleAgendamentoDecision = async (id: number, status: 'confirmado' | 'concluido' | 'cancelado') => {
    try {
      await updateAgendamentoStatus(id, status);
      onNotify(`Agendamento atualizado para "${status}".`);
      void loadAgendamentosTab();
      onDataChanged?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar agendamento.', true);
    }
  };

  const submenus: Array<{ id: AdminClientSubmenu; label: string; icon: typeof Users }> = [
    { id: 'clientes', label: 'Clientes cadastrados', icon: Users },
    { id: 'novo', label: 'Novo cliente', icon: UserPlus },
    { id: 'veiculos', label: 'Veículos dos clientes', icon: Car },
    { id: 'servicos', label: 'Serviços dos clientes', icon: Wrench },
    { id: 'orcamentos', label: 'Orçamentos', icon: FileText },
    { id: 'agendamentos', label: 'Agendamentos', icon: CalendarClock },
    { id: 'acessos', label: 'Usuários e acessos', icon: ShieldCheck },
  ];

  return (
    <div className="space-y-5">
      {/* Header + Portal Link Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Área do Cliente
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Gerencie cadastros, veículos, solicitações de agendamento, orçamentos e credenciais de acesso dos clientes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onCopyText(portalUrl, 'Link da Área do Cliente copiado!')}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold text-[#111418] transition-colors hover:bg-[#F5F6F8]"
          >
            <Copy className="h-3.5 w-3.5 text-[#9A5B13]" />
            <span>Copiar link do portal</span>
          </button>
          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
          >
            <span>Abrir Portal</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* 7 Submenus Tabs (unified underline tab bar) */}
      <div className="flex gap-1 overflow-x-auto border-b border-[#E3E6EC]" role="tablist">
        {submenus.map((item) => {
          const Icon = item.icon;
          const active = submenu === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubmenu(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs whitespace-nowrap transition-colors sm:text-[13px] ${
                active
                  ? 'border-[#9A5B13] font-semibold text-[#111418]'
                  : 'border-transparent font-medium text-[#525B67] hover:border-[#D4D9E2] hover:text-[#111418]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#9A5B13]' : 'text-[#6E7785]'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. SUBMENU: CLIENTES CADASTRADOS */}
      {submenu === 'clientes' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-4">
              <p className="text-xs text-[#6E7785]">Total de clientes</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#111418] tabular-nums">
                {clientsSummary.totalClientes}
              </p>
            </div>
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-4">
              <p className="text-xs text-[#6E7785]">Portal ativo</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0E7A46] tabular-nums">
                {clientsSummary.portalAtivos}
              </p>
            </div>
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-4">
              <p className="text-xs text-[#6E7785]">Bloqueados</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#B42318] tabular-nums">
                {clientsSummary.portalBloqueados}
              </p>
            </div>
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-4">
              <p className="text-xs text-[#6E7785]">Sem acesso ao portal</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#525B67] tabular-nums">
                {clientsSummary.semAcesso}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-4">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
              <input
                type="text"
                value={clientsSearch}
                onChange={(e) => setClientsSearch(e.target.value)}
                placeholder="Pesquisar por nome, telefone, e-mail, CPF ou placa..."
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs outline-none focus:border-[#9A5B13] focus:bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={clientsFilter}
                onChange={(e) => setClientsFilter(e.target.value)}
                className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs outline-none focus:border-[#9A5B13]"
              >
                <option value="todos">Todos os clientes</option>
                <option value="ativos">Portal ativo</option>
                <option value="bloqueados">Portal bloqueado</option>
                <option value="sem_acesso">Sem acesso</option>
              </select>
              {canCreateEdit && (
                <button
                  type="button"
                  onClick={() => setSubmenu('novo')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white hover:bg-[#232932]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Novo cliente</span>
                </button>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="border-b border-[#ECEFF3] bg-[#FAFBFD] text-[11px] font-semibold text-[#6E7785] uppercase">
                  <tr>
                    <th className="px-4 py-3">Nº</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Contato</th>
                    <th className="px-4 py-3">Veículos / OS</th>
                    <th className="px-4 py-3">Portal</th>
                    <th className="px-4 py-3">Último acesso</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {loading && clientsList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[#6E7785]">
                        Carregando clientes...
                      </td>
                    </tr>
                  ) : clientsList.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[#6E7785]">
                        Nenhum cliente encontrado.
                      </td>
                    </tr>
                  ) : (
                    clientsList.map((c) => (
                      <tr key={c.idClientes} className="hover:bg-[#FAFBFD]">
                        <td className="px-4 py-3 font-mono font-bold text-[#111418]">
                          {c.numero_cadastro}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#111418]">{c.nomeCliente}</div>
                          {c.cidadeUf && (
                            <div className="text-[11px] text-[#6E7785]">{c.cidadeUf}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[#525B67]">
                          <div>{c.telefone || '—'}</div>
                          <div className="text-[11px] text-[#6E7785]">{c.email || 'Sem e-mail'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono text-[#111418]">
                            {c.vehiclesCount} veíc. · {c.osCount} OS
                          </div>
                          {c.placasResumo.length > 0 && (
                            <div className="max-w-[180px] truncate font-mono text-[10.5px] text-[#6E7785]">
                              {c.placasResumo.slice(0, 3).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                              c.portalStatus === 'ativo'
                                ? 'border-[#B8E3CB] bg-[#ECFDF3] text-[#0E7A46]'
                                : c.portalStatus === 'bloqueado'
                                  ? 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                                  : 'border-[#DCE0E6] bg-[#F5F6F8] text-[#6E7785]'
                            }`}
                          >
                            {c.portalStatus === 'ativo'
                              ? 'Ativo'
                              : c.portalStatus === 'bloqueado'
                                ? 'Bloqueado'
                                : 'Sem acesso'}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-[#6E7785]">
                          {c.hasPortal ? fmtDateTime(c.ultimoAcesso) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <a
                              href={buildPortalWhatsAppInviteUrl({
                                phone: c.telefone,
                                clienteNome: c.nomeCliente,
                                portalUrl,
                                email: c.email || undefined,
                                hasPortal: c.hasPortal,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Enviar convite / acesso no WhatsApp"
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#B8E3CB] bg-[#ECFDF3] px-2.5 text-[11px] font-semibold text-[#0E7A46] hover:bg-[#D1FAE5]"
                            >
                              <MessageCircle className="h-3 w-3" />
                              <span>WhatsApp</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => void openClientDossier(c.idClientes)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E3E6EC] bg-white px-2.5 text-[11px] font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                            >
                              <Eye className="h-3 w-3" />
                              <span>Ficha</span>
                            </button>
                            {canCreateEdit && (
                              <button
                                type="button"
                                onClick={() => void openClientDossier(c.idClientes, true)}
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#D4D9E2] bg-white px-2.5 text-[11px] font-semibold text-[#111418] hover:border-[#111418] hover:bg-[#FAFBFD]"
                                title="Editar dados cadastrais do cliente"
                              >
                                <Edit3 className="h-3 w-3 text-[#9A5B13]" />
                                <span>Editar</span>
                              </button>
                            )}
                            {canCreateEdit && !c.hasPortal && (
                              <button
                                type="button"
                                onClick={() => {
                                  setProvisionTarget({
                                    idClientes: c.idClientes,
                                    nomeCliente: c.nomeCliente,
                                    email: c.email,
                                    phone: c.telefone,
                                  });
                                  setProvisionEmail(c.email);
                                  setProvisionPassword('');
                                }}
                                className="inline-flex h-7 items-center gap-1 rounded-md bg-[#111418] px-2.5 text-[11px] font-semibold text-white hover:bg-[#232932]"
                              >
                                <UserCheck className="h-3 w-3" />
                                <span>Criar acesso</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. SUBMENU: NOVO CLIENTE */}
      {submenu === 'novo' && (
        <form
          onSubmit={(e) => void handleCreateNewClientSubmit(e)}
          className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white"
        >
          <div className="border-b border-[#ECEFF3] px-5 py-4">
            <h2 className="text-base font-bold text-[#111418]">Adicionar Novo Cliente (Integrado)</h2>
            <p className="mt-0.5 text-xs text-[#6E7785]">
              Cadastra o cliente no banco principal, vincula veículo inicial e opcionalmente cria acesso individual ao portal.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-12">
            <div className="space-y-1 sm:col-span-6">
              <label className="block text-xs font-semibold text-[#111418]">Nome completo *</label>
              <input
                type="text"
                required
                value={newCliForm.nomeCliente}
                onChange={(e) => setNewCliForm((p) => ({ ...p, nomeCliente: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>
            <div className="space-y-1 sm:col-span-3">
              <label className="block text-xs font-semibold text-[#111418]">Telefone / WhatsApp</label>
              <input
                type="tel"
                value={newCliForm.telefone}
                onChange={(e) =>
                  setNewCliForm((p) => ({ ...p, telefone: maskPhone(e.target.value) }))
                }
                placeholder="(00) 00000-0000"
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>
            <div className="space-y-1 sm:col-span-3">
              <label className="block text-xs font-semibold text-[#111418]">CPF / CNPJ</label>
              <input
                type="text"
                value={newCliForm.documento}
                onChange={(e) => setNewCliForm((p) => ({ ...p, documento: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>

            <div className="space-y-1 sm:col-span-6">
              <label className="block text-xs font-semibold text-[#111418]">E-mail</label>
              <input
                type="email"
                value={newCliForm.email}
                onChange={(e) => setNewCliForm((p) => ({ ...p, email: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>

            <div className="space-y-1 sm:col-span-3">
              <label className="block text-xs font-semibold text-[#111418]">CEP (ViaCEP)</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newCliForm.cep}
                  onChange={(e) => {
                    const m = maskCep(e.target.value);
                    setNewCliForm((p) => ({ ...p, cep: m }));
                    if (m.replace(/\D/g, '').length === 8) void handleNewClientCepLookup(m);
                  }}
                  placeholder="00000-000"
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 font-mono text-sm outline-none focus:border-[#9A5B13]"
                />
                {newCliCepLoading && <Loader2 className="mt-2 h-4 w-4 animate-spin text-[#9A5B13]" />}
              </div>
            </div>

            <div className="space-y-1 sm:col-span-3">
              <label className="block text-xs font-semibold text-[#111418]">Número</label>
              <input
                type="text"
                value={newCliForm.numero}
                onChange={(e) => setNewCliForm((p) => ({ ...p, numero: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>

            <div className="space-y-1 sm:col-span-5">
              <label className="block text-xs font-semibold text-[#111418]">Rua</label>
              <input
                type="text"
                value={newCliForm.rua}
                onChange={(e) => setNewCliForm((p) => ({ ...p, rua: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>
            <div className="space-y-1 sm:col-span-3">
              <label className="block text-xs font-semibold text-[#111418]">Bairro</label>
              <input
                type="text"
                value={newCliForm.bairro}
                onChange={(e) => setNewCliForm((p) => ({ ...p, bairro: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>
            <div className="space-y-1 sm:col-span-3">
              <label className="block text-xs font-semibold text-[#111418]">Cidade</label>
              <input
                type="text"
                value={newCliForm.cidade}
                onChange={(e) => setNewCliForm((p) => ({ ...p, cidade: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>
            <div className="space-y-1 sm:col-span-1">
              <label className="block text-xs font-semibold text-[#111418]">UF</label>
              <input
                type="text"
                maxLength={2}
                value={newCliForm.estado}
                onChange={(e) =>
                  setNewCliForm((p) => ({ ...p, estado: e.target.value.toUpperCase() }))
                }
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2 font-mono text-sm uppercase outline-none focus:border-[#9A5B13]"
              />
            </div>

            <div className="my-1 border-t border-[#ECEFF3] sm:col-span-12" />

            <div className="space-y-1 sm:col-span-5">
              <label className="block text-xs font-semibold text-[#111418]">
                Veículo inicial (modelo)
              </label>
              <input
                type="text"
                value={newCliForm.veiculo}
                onChange={(e) => setNewCliForm((p) => ({ ...p, veiculo: e.target.value }))}
                placeholder="Ex: Corolla Cross"
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>
            <div className="space-y-1 sm:col-span-3">
              <label className="block text-xs font-semibold text-[#111418]">Placa</label>
              <input
                type="text"
                value={newCliForm.placa}
                onChange={(e) =>
                  setNewCliForm((p) => ({ ...p, placa: maskPlate(e.target.value) }))
                }
                placeholder="ABC1D23"
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm uppercase outline-none focus:border-[#9A5B13]"
              />
            </div>
            <div className="space-y-1 sm:col-span-4">
              <label className="block text-xs font-semibold text-[#111418]">Cor</label>
              <input
                type="text"
                value={newCliForm.cor}
                onChange={(e) => setNewCliForm((p) => ({ ...p, cor: e.target.value }))}
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
              />
            </div>

            <div className="rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-4 sm:col-span-12">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#111418]">
                <input
                  type="checkbox"
                  checked={newCliForm.criarAcesso}
                  onChange={(e) =>
                    setNewCliForm((p) => ({ ...p, criarAcesso: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-[#DCE0E6]"
                />
                <span>Criar acesso à Área do Cliente imediatamente</span>
              </label>
              {newCliForm.criarAcesso && (
                <div className="mt-3 max-w-[320px] space-y-1">
                  <label className="block text-[11px] font-semibold text-[#525B67]">
                    Senha inicial do cliente (mín. 6 caracteres) *
                  </label>
                  <input
                    type="text"
                    value={newCliForm.senhaInicial}
                    onChange={(e) =>
                      setNewCliForm((p) => ({ ...p, senhaInicial: e.target.value }))
                    }
                    placeholder="Defina uma senha inicial"
                    className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-sm outline-none focus:border-[#9A5B13]"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#ECEFF3] bg-[#FAFBFD] px-5 py-3.5">
            <button
              type="submit"
              disabled={!canCreateEdit || newCliSubmitting}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#111418] px-5 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              <span>{newCliSubmitting ? 'Salvando...' : 'Salvar cliente'}</span>
            </button>
          </div>
        </form>
      )}

      {/* 3. SUBMENU: VEÍCULOS DOS CLIENTES */}
      {submenu === 'veiculos' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-4">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
              <input
                type="text"
                value={vehiclesSearch}
                onChange={(e) => setVehiclesSearch(e.target.value)}
                placeholder="Buscar veículo por placa, modelo, marca ou proprietário..."
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs outline-none focus:border-[#9A5B13]"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-[#ECEFF3] bg-[#FAFBFD] text-[11px] font-semibold text-[#6E7785] uppercase">
                  <tr>
                    <th className="px-4 py-3">Placa</th>
                    <th className="px-4 py-3">Veículo</th>
                    <th className="px-4 py-3">Cor / Ano</th>
                    <th className="px-4 py-3">Proprietário</th>
                    <th className="px-4 py-3 text-center">OS</th>
                    <th className="px-4 py-3 text-right">Ficha do cliente</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {vehiclesList.map((v) => (
                    <tr key={v.idCarros} className="hover:bg-[#FAFBFD]">
                      <td className="px-4 py-3 font-mono font-bold text-[#111418]">{v.placa}</td>
                      <td className="px-4 py-3 font-medium text-[#111418]">
                        {[v.montadora, v.carro].filter(Boolean).join(' ')}
                      </td>
                      <td className="px-4 py-3 text-[#525B67]">
                        {[v.cor, v.anoModelo].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-[#525B67]">
                        {v.nome_cliente}
                      </td>
                      <td className="px-4 py-3 text-center font-mono">{v.osCount}</td>
                      <td className="px-4 py-3 text-right">
                        {v.idClientes > 0 && (
                          <button
                            type="button"
                            onClick={() => void openClientDossier(v.idClientes)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E3E6EC] px-2.5 text-[11px] font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Abrir ficha</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. SUBMENU: SERVIÇOS DOS CLIENTES */}
      {submenu === 'servicos' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-4">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
              <input
                type="text"
                value={servicesSearch}
                onChange={(e) => setServicesSearch(e.target.value)}
                placeholder="Buscar serviço realizado, cliente, OS ou placa..."
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs outline-none focus:border-[#9A5B13]"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-[#ECEFF3] bg-[#FAFBFD] text-[11px] font-semibold text-[#6E7785] uppercase">
                  <tr>
                    <th className="px-4 py-3">OS Nº</th>
                    <th className="px-4 py-3">Data</th>
                    <th className="px-4 py-3">Serviço executado</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Veículo</th>
                    <th className="px-4 py-3">Status</th>
                    {canViewFinance && <th className="px-4 py-3 text-right">Subtotal</th>}
                    <th className="px-4 py-3 text-right">Fotos (Antes/Depois)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {servicesFeed.map((item) => (
                    <tr key={item.idServicos_os} className="hover:bg-[#FAFBFD]">
                      <td className="px-4 py-3 font-mono font-bold text-[#111418]">
                        #{item.numero_os}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#525B67]">
                        {fmtDate(item.dataInicial)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#111418]">
                        {item.servicoNome}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void openClientDossier(item.idClientes)}
                          className="font-medium text-[#9A5B13] hover:underline"
                        >
                          {item.nomeCliente}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-[#525B67]">
                        {item.veiculo || '—'} {item.placa ? `(${item.placa})` : ''}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#525B67]">{item.status}</td>
                      {canViewFinance && (
                        <td className="px-4 py-3 text-right font-mono font-semibold text-[#111418] tabular-nums">
                          {fmtMoney(item.subTotal || item.preco)}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setPhotoModalOs({
                              idOs: item.idOs,
                              numero_os: item.numero_os,
                              subtitle: `${item.nomeCliente} · ${item.veiculo || 'Veículo'} ${item.placa ? `(${item.placa})` : ''}`,
                            })
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E3E6EC] bg-white px-2.5 text-[11px] font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                        >
                          <Camera className="h-3 w-3 text-[#9A5B13]" />
                          <span>
                            {item.fotosCount && item.fotosCount > 0
                              ? `Fotos (${item.fotosCount})`
                              : 'Anexar fotos'}
                          </span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. SUBMENU: ORÇAMENTOS */}
      {submenu === 'orcamentos' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#111418]">
              <input
                type="checkbox"
                disabled={!canCreateEdit}
                checked={portalSettings.allowCustomerQuoteApproval}
                onChange={(e) =>
                  void handleTogglePortalSetting('allowCustomerQuoteApproval', e.target.checked)
                }
                className="h-4 w-4 rounded border-[#DCE0E6]"
              />
              <span>Permitir que clientes aprovem ou recusem orçamentos diretamente pelo Portal do Cliente</span>
            </label>

            <div className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7785]" />
              <input
                type="text"
                value={orcSearch}
                onChange={(e) => setOrcSearch(e.target.value)}
                placeholder="Buscar orçamento..."
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-8 text-xs outline-none focus:border-[#9A5B13]"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-[#ECEFF3] bg-[#FAFBFD] text-[11px] font-semibold text-[#6E7785] uppercase">
                  <tr>
                    <th className="px-4 py-3">Nº</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Veículo</th>
                    <th className="px-4 py-3">Emissão</th>
                    <th className="px-4 py-3">Status</th>
                    {canViewFinance && <th className="px-4 py-3 text-right">Valor</th>}
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {orcList.map((o) => (
                    <tr key={o.idOrcamento} className="hover:bg-[#FAFBFD]">
                      <td className="px-4 py-3 font-mono font-bold text-[#111418]">
                        #{o.numero_orcamento}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#111418]">{o.cliente_nome}</td>
                      <td className="px-4 py-3 text-[#525B67]">
                        {o.veiculo_modelo} {o.veiculo_placa ? `(${o.veiculo_placa})` : ''}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#525B67]">
                        {fmtDate(o.data_emissao)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-[#111418]">{o.status}</span>
                        {o.numero_os && (
                          <span className="ml-1 font-mono text-[11px] text-[#0E7A46]">
                            (OS #{o.numero_os})
                          </span>
                        )}
                      </td>
                      {canViewFinance && (
                        <td className="px-4 py-3 text-right font-mono font-semibold text-[#111418]">
                          {fmtMoney(o.valor_pix || o.valor_total)}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right">
                        {canCreateEdit && o.status === 'pendente' && (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                void aprovarOrcamento(o.idOrcamento, 'Aberto')
                                  .then(() => {
                                    onNotify('Orçamento aprovado e convertido em OS.');
                                    void loadOrcamentosTab();
                                    onDataChanged?.();
                                  })
                                  .catch((err) =>
                                    onNotify(err instanceof Error ? err.message : 'Erro.', true)
                                  );
                              }}
                              className="h-7 rounded-md bg-[#0E7A46] px-2.5 text-[11px] font-semibold text-white hover:bg-[#0B6238]"
                            >
                              Aprovar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void updateOrcamentoStatus(o.idOrcamento, 'recusado', 'Recusado pela administração')
                                  .then(() => {
                                    onNotify('Orçamento marcado como recusado.');
                                    void loadOrcamentosTab();
                                  })
                                  .catch((err) =>
                                    onNotify(err instanceof Error ? err.message : 'Erro.', true)
                                  );
                              }}
                              className="h-7 rounded-md border border-[#F8C2C2] px-2.5 text-[11px] font-semibold text-[#B42318] hover:bg-[#FEE2E2]"
                            >
                              Recusar
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. SUBMENU: AGENDAMENTOS */}
      {submenu === 'agendamentos' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-white p-4">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
              <input
                type="text"
                value={agSearch}
                onChange={(e) => setAgSearch(e.target.value)}
                placeholder="Buscar agendamentos de clientes..."
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs outline-none focus:border-[#9A5B13]"
              />
            </div>
            <select
              value={agStatusFilter}
              onChange={(e) => setAgStatusFilter(e.target.value)}
              className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs outline-none focus:border-[#9A5B13]"
            >
              <option value="todos">Todos os status</option>
              <option value="pendente">Aguardando confirmação</option>
              <option value="confirmado">Confirmado</option>
              <option value="concluido">Concluído</option>
              <option value="cancelado">Cancelado</option>
            </select>
          </div>

          <div className="divide-y divide-[#ECEFF3] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            {agList.map((ag) => (
              <div
                key={ag.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#111418]">
                      {fmtDateTime(ag.data_hora_inicio)}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        ag.status === 'pendente'
                          ? 'border-[#F2D3A4] bg-[#FEF6EB] text-[#9A5B13]'
                          : ag.status === 'confirmado'
                            ? 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]'
                            : ag.status === 'concluido'
                              ? 'border-[#B8E3CB] bg-[#ECFDF3] text-[#0E7A46]'
                              : 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                      }`}
                    >
                      {ag.status === 'pendente' ? 'Aguardando confirmação' : ag.status}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#111418]">
                    {ag.clienteNome} · {ag.servicoNome}
                  </p>
                  <p className="mt-0.5 text-xs text-[#6E7785]">
                    {ag.veiculo} {ag.placa ? `(${ag.placa})` : ''}
                    {ag.observacoes ? ` · Obs: ${ag.observacoes}` : ''}
                  </p>
                </div>

                {canCreateEdit && (
                  <div className="flex flex-wrap gap-1.5">
                    {ag.status === 'pendente' && (
                      <button
                        type="button"
                        onClick={() => void handleAgendamentoDecision(ag.id, 'confirmado')}
                        className="h-8 rounded-lg bg-[#0E7A46] px-3 text-xs font-semibold text-white hover:bg-[#0B6238]"
                      >
                        Confirmar horário
                      </button>
                    )}
                    {(ag.status === 'pendente' || ag.status === 'confirmado') && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleAgendamentoDecision(ag.id, 'concluido')}
                          className="h-8 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                        >
                          Concluir
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAgendamentoDecision(ag.id, 'cancelado')}
                          className="h-8 rounded-lg border border-[#F8C2C2] bg-white px-3 text-xs font-semibold text-[#B42318] hover:bg-[#FEE2E2]"
                        >
                          Cancelar
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. SUBMENU: USUÁRIOS E ACESSOS */}
      {submenu === 'acessos' && (
        <div className="space-y-5">
          {/* Permissões do Portal */}
          <div className="rounded-xl border border-[#E3E6EC] bg-white p-5">
            <div className="mb-3 flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-[#9A5B13]" />
              <h2 className="text-sm font-bold text-[#111418]">Controles Gerais do Portal</h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3 text-xs font-medium text-[#111418]">
                <input
                  type="checkbox"
                  disabled={!canCreateEdit}
                  checked={portalSettings.allowSelfRegistration}
                  onChange={(e) =>
                    void handleTogglePortalSetting('allowSelfRegistration', e.target.checked)
                  }
                  className="h-4 w-4 rounded"
                />
                <span>Permitir auto-cadastro de novos clientes</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3 text-xs font-medium text-[#111418]">
                <input
                  type="checkbox"
                  disabled={!canCreateEdit}
                  checked={portalSettings.allowCustomerQuoteApproval}
                  onChange={(e) =>
                    void handleTogglePortalSetting('allowCustomerQuoteApproval', e.target.checked)
                  }
                  className="h-4 w-4 rounded"
                />
                <span>Permitir aprovação/recusa de orçamentos</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] p-3 text-xs font-medium text-[#111418]">
                <input
                  type="checkbox"
                  disabled={!canCreateEdit}
                  checked={portalSettings.allowScheduleRequests}
                  onChange={(e) =>
                    void handleTogglePortalSetting('allowScheduleRequests', e.target.checked)
                  }
                  className="h-4 w-4 rounded"
                />
                <span>Permitir solicitação de agendamentos</span>
              </label>
            </div>
          </div>

          {/* Lista de contas do portal */}
          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="border-b border-[#ECEFF3] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[#111418]">
                Contas de Acesso ao Portal ({accountsData?.accounts.length ?? 0})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-[#ECEFF3] bg-[#FAFBFD] text-[11px] font-semibold text-[#6E7785] uppercase">
                  <tr>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">E-mail de acesso</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Último acesso</th>
                    <th className="px-4 py-3 text-center">Acessos</th>
                    <th className="px-4 py-3 text-right">Controle de segurança</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {(accountsData?.accounts ?? []).map((acc) => (
                    <tr key={acc.idUsuarioCliente} className="hover:bg-[#FAFBFD]">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => void openClientDossier(acc.clientes_id)}
                          className="font-semibold text-[#9A5B13] hover:underline"
                        >
                          #{acc.numero_cadastro} · {acc.nomeCliente}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-[#525B67]">{acc.email}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                            acc.status === 'ativo'
                              ? 'border-[#B8E3CB] bg-[#ECFDF3] text-[#0E7A46]'
                              : 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                          }`}
                        >
                          {acc.status === 'ativo' ? 'Ativo' : 'Bloqueado'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#6E7785]">
                        {fmtDateTime(acc.ultimoAcesso)}
                      </td>
                      <td className="px-4 py-3 text-center font-mono">{acc.loginCount}</td>
                      <td className="px-4 py-3 text-right">
                        {canCreateEdit && (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleAccountStatus(
                                  acc.idUsuarioCliente,
                                  acc.status === 'ativo' ? 'bloqueado' : 'ativo'
                                )
                              }
                              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[11px] font-semibold ${
                                acc.status === 'ativo'
                                  ? 'border-[#F8C2C2] text-[#B42318] hover:bg-[#FEE2E2]'
                                  : 'border-[#B8E3CB] text-[#0E7A46] hover:bg-[#ECFDF3]'
                              }`}
                            >
                              {acc.status === 'ativo' ? (
                                <>
                                  <Lock className="h-3 w-3" />
                                  <span>Bloquear</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="h-3 w-3" />
                                  <span>Desbloquear</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleGenerateRecoveryCode(acc.idUsuarioCliente, acc.nomeCliente)
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E3E6EC] bg-white px-2.5 text-[11px] font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                            >
                              <KeyRound className="h-3 w-3 text-[#9A5B13]" />
                              <span>Código redefinição</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Auditoria recente */}
          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="border-b border-[#ECEFF3] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[#111418]">Histórico Recente de Acessos</h3>
            </div>
            <div className="divide-y divide-[#ECEFF3]">
              {(accountsData?.recentLogs ?? []).slice(0, 15).map((log) => (
                <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs">
                  <div>
                    <span className="font-semibold text-[#111418]">{log.nomeCliente}</span>{' '}
                    <span className="text-[#6E7785]">({log.email})</span> ·{' '}
                    <span className="font-medium text-[#9A5B13]">{log.evento}</span> ·{' '}
                    <span className="text-[#525B67]">{log.detalhes}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#6E7785]">
                    {fmtDateTime(log.criadoEm)} · {log.ipAddress}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* FICHA COMPLETA DO CLIENTE MODAL */}
      {(dossier || dossierLoading) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-3 sm:p-5">
          <div className="flex max-h-[92vh] w-full max-w-[960px] flex-col overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold text-[#9A5B13] uppercase">
                  Ficha Completa do Cliente
                </p>
                <h2 className="text-base font-bold text-[#111418]">
                  {dossier
                    ? `#${dossier.cliente.numero_cadastro} · ${dossier.cliente.nomeCliente}`
                    : 'Carregando ficha...'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDossier(null)}
                className="rounded-md p-1.5 text-[#6E7785] hover:bg-[#F2F4F7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {dossierLoading || !dossier ? (
              <div className="flex items-center justify-center p-12 text-xs text-[#6E7785]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#9A5B13]" />
                <span>Carregando dados integrados...</span>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-1 border-b border-[#ECEFF3] bg-[#FAFBFD] px-5 py-2 text-xs font-semibold">
                  {(
                    [
                      { id: 'dados', label: 'Dados & Acesso' },
                      { id: 'veiculos', label: `Veículos (${dossier.vehicles.length})` },
                      { id: 'servicos', label: `OS e Serviços (${dossier.orders.length})` },
                      { id: 'orcamentos', label: `Orçamentos (${dossier.orcamentos.length})` },
                      { id: 'agendamentos', label: `Agendamentos (${dossier.agendamentos.length})` },
                      { id: 'acessos', label: 'Histórico de Acessos' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDossierTab(t.id)}
                      className={`rounded-md px-3 py-1.5 transition-colors ${
                        dossierTab === t.id
                          ? 'bg-[#111418] text-white'
                          : 'text-[#525B67] hover:bg-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto p-5 text-xs">
                  {dossierTab === 'dados' && (
                    <div className="space-y-5">
                      {/* Controle de acesso ao portal */}
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-4">
                        <div>
                          <p className="font-bold text-[#111418]">Controle de Acesso ao Portal</p>
                          {dossier.portal ? (
                            <p className="mt-1 text-[#525B67]">
                              Status:{' '}
                              <strong
                                className={
                                  dossier.portal.status === 'ativo'
                                    ? 'text-[#0E7A46]'
                                    : 'text-[#B42318]'
                                }
                              >
                                {dossier.portal.status === 'ativo' ? 'Ativo' : 'Bloqueado'}
                              </strong>{' '}
                              · E-mail: <span className="font-mono">{dossier.portal.email}</span> ·
                              Último acesso: {fmtDateTime(dossier.portal.ultimoAcesso)}
                            </p>
                          ) : (
                            <p className="mt-1 text-[#6E7785]">
                              Este cliente ainda não possui credencial de acesso ao portal.
                            </p>
                          )}
                        </div>

                        {canCreateEdit && (
                          <div className="flex flex-wrap gap-2">
                            <a
                              href={buildPortalWhatsAppInviteUrl({
                                phone: dossier.cliente.celular || dossier.cliente.telefone,
                                clienteNome: dossier.cliente.nomeCliente,
                                portalUrl,
                                email: dossier.portal?.email || dossier.cliente.email || undefined,
                                senhaInicial:
                                  lastProvisionInvite?.idClientes === dossier.cliente.idClientes
                                    ? lastProvisionInvite.senhaInicial
                                    : undefined,
                                hasPortal: Boolean(dossier.portal),
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#B8E3CB] bg-[#ECFDF3] px-3 font-semibold text-[#0E7A46] hover:bg-[#D1FAE5]"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>Enviar acesso no WhatsApp</span>
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                onCopyText(
                                  buildPortalWhatsAppInviteMessage({
                                    clienteNome: dossier.cliente.nomeCliente,
                                    portalUrl,
                                    email: dossier.portal?.email || dossier.cliente.email || undefined,
                                    senhaInicial:
                                      lastProvisionInvite?.idClientes === dossier.cliente.idClientes
                                        ? lastProvisionInvite.senhaInicial
                                        : undefined,
                                    hasPortal: Boolean(dossier.portal),
                                  }),
                                  'Mensagem de convite copiada!'
                                )
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-white px-3 font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copiar convite</span>
                            </button>
                            {dossier.portal ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleToggleAccountStatus(
                                      dossier.portal!.idUsuarioCliente,
                                      dossier.portal!.status === 'ativo' ? 'bloqueado' : 'ativo'
                                    )
                                  }
                                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-3 font-semibold ${
                                    dossier.portal.status === 'ativo'
                                      ? 'border-[#F8C2C2] bg-white text-[#B42318]'
                                      : 'border-[#B8E3CB] bg-white text-[#0E7A46]'
                                  }`}
                                >
                                  {dossier.portal.status === 'ativo' ? 'Bloquear conta' : 'Ativar conta'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleGenerateRecoveryCode(
                                      dossier.portal!.idUsuarioCliente,
                                      dossier.cliente.nomeCliente
                                    )
                                  }
                                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#111418] px-3 font-semibold text-white"
                                >
                                  <KeyRound className="h-3.5 w-3.5" />
                                  <span>Redefinir acesso (Código)</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setProvisionTarget({
                                    idClientes: dossier.cliente.idClientes,
                                    nomeCliente: dossier.cliente.nomeCliente,
                                    email: dossier.cliente.email,
                                    phone: dossier.cliente.celular || dossier.cliente.telefone,
                                  });
                                  setProvisionEmail(dossier.cliente.email);
                                  setProvisionPassword('');
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#111418] px-3 font-semibold text-white"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>Criar acesso ao portal</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* DADOS DE ACESSO À ÁREA DO CLIENTE */}
                      <div className="rounded-xl border border-[#E3E6EC] bg-white p-4 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h4 className="font-bold text-[#111418]">Dados de Acesso à Área do Cliente</h4>
                            <p className="text-[11px] text-[#6E7785]">
                              Gerencie e-mail de acesso, senha, status da conta ou envie link seguro para o cliente atualizar seus dados.
                            </p>
                          </div>
                          {canCreateEdit && (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={generatingUpdateLink}
                                onClick={() => void handleSendUpdateLink(false)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                              >
                                <Copy className="h-3.5 w-3.5 text-[#9A5B13]" />
                                <span>Copiar Link de Atualização</span>
                              </button>
                              <button
                                type="button"
                                disabled={generatingUpdateLink}
                                onClick={() => void handleSendUpdateLink(true)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#B8E3CB] bg-[#ECFDF3] px-3 font-semibold text-[#0E7A46] hover:bg-[#D1FAE5]"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                <span>Enviar Link via WhatsApp</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {!editingAccess ? (
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-3 text-xs">
                            <div>
                              <p>
                                <span className="text-[#6E7785]">E-mail de acesso:</span>{' '}
                                <strong className="font-mono">{dossier.portal?.email || dossier.cliente.email || 'Não configurado'}</strong>
                              </p>
                              <p className="mt-0.5">
                                <span className="text-[#6E7785]">Status da conta:</span>{' '}
                                <strong className={dossier.portal?.status === 'bloqueado' ? 'text-[#B42318]' : 'text-[#0E7A46]'}>
                                  {dossier.portal ? (dossier.portal.status === 'ativo' ? 'Ativa' : 'Bloqueada') : 'Sem acesso'}
                                </strong>
                              </p>
                            </div>
                            {canCreateEdit && (
                              <button
                                type="button"
                                onClick={() => setEditingAccess(true)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E6EC] bg-white px-3 font-semibold text-[#111418]"
                              >
                                <KeyRound className="h-3.5 w-3.5 text-[#9A5B13]" />
                                <span>Alterar acesso / senha</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <form onSubmit={(e) => void handleSaveAccess(e)} className="grid grid-cols-1 gap-3 rounded-lg border border-[#ECEFF3] p-3.5 sm:grid-cols-2">
                            <div>
                              <label className="block font-semibold">E-mail de acesso *</label>
                              <input
                                type="email"
                                required
                                value={accessForm.email}
                                onChange={(e) => setAccessForm((p) => ({ ...p, email: e.target.value }))}
                                className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold">Status da conta</label>
                              <select
                                value={accessForm.status}
                                onChange={(e) => setAccessForm((p) => ({ ...p, status: e.target.value as 'ativo' | 'bloqueado' }))}
                                className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                              >
                                <option value="ativo">Ativa</option>
                                <option value="bloqueado">Bloqueada</option>
                              </select>
                            </div>
                            <div>
                              <label className="block font-semibold">Nova senha (deixe em branco para manter)</label>
                              <input
                                type="password"
                                value={accessForm.senha}
                                onChange={(e) => setAccessForm((p) => ({ ...p, senha: e.target.value }))}
                                placeholder="Mínimo 6 caracteres"
                                className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                              />
                            </div>
                            <div>
                              <label className="block font-semibold">Confirmar nova senha</label>
                              <input
                                type="password"
                                value={accessForm.confirmarSenha}
                                onChange={(e) => setAccessForm((p) => ({ ...p, confirmarSenha: e.target.value }))}
                                placeholder="Repita a nova senha"
                                className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                              />
                            </div>
                            <div className="flex justify-end gap-2 sm:col-span-2 pt-2">
                              <button
                                type="button"
                                onClick={() => setEditingAccess(false)}
                                className="h-8 rounded-lg border border-[#E3E6EC] px-3 font-semibold"
                              >
                                Cancelar
                              </button>
                              <button
                                type="submit"
                                disabled={savingAccess}
                                className="h-8 rounded-lg bg-[#111418] px-4 font-semibold text-white"
                              >
                                {savingAccess ? 'Salvando...' : 'Salvar acesso'}
                              </button>
                            </div>
                          </form>
                        )}
                      </div>

                      {!editingDossierProfile ? (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-[#111418]">Dados cadastrais</h3>
                            {canCreateEdit && (
                              <button
                                type="button"
                                onClick={() => setEditingDossierProfile(true)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E3E6EC] px-3 font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Editar cadastro</span>
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E3E6EC] p-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                              <p><span className="text-[#6E7785]">Nome:</span> <strong>{dossier.cliente.nomeCliente}</strong></p>
                              <p><span className="text-[#6E7785]">CPF/CNPJ:</span> <span className="font-mono">{dossier.cliente.documento || '—'}</span></p>
                              <p><span className="text-[#6E7785]">Telefone/WhatsApp:</span> {dossier.cliente.celular || dossier.cliente.telefone || '—'}</p>
                              <p><span className="text-[#6E7785]">E-mail:</span> {dossier.cliente.email || '—'}</p>
                              <p><span className="text-[#6E7785]">Data de cadastro:</span> {fmtDate(dossier.cliente.dataCadastro)}</p>
                            </div>
                            <div className="space-y-1.5">
                              <p><span className="text-[#6E7785]">CEP:</span> <span className="font-mono">{dossier.cliente.cep || '—'}</span></p>
                              <p>
                                <span className="text-[#6E7785]">Endereço:</span>{' '}
                                {[dossier.cliente.rua, dossier.cliente.numero, dossier.cliente.complemento]
                                  .filter(Boolean)
                                  .join(', ') || '—'}
                              </p>
                              <p>
                                <span className="text-[#6E7785]">Bairro / Cidade:</span>{' '}
                                {[dossier.cliente.bairro, dossier.cliente.cidade, dossier.cliente.estado]
                                  .filter(Boolean)
                                  .join(' · ') || '—'}
                              </p>
                              {dossier.cliente.observacoes && (
                                <p><span className="text-[#6E7785]">Observações:</span> {dossier.cliente.observacoes}</p>
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <form onSubmit={(e) => void handleSaveDossierProfile(e)} className="grid grid-cols-1 gap-3 rounded-xl border border-[#E3E6EC] p-4 sm:grid-cols-2">
                          <div>
                            <label className="block font-semibold">Nome *</label>
                            <input
                              type="text"
                              required
                              value={dossierProfileForm.nomeCliente || ''}
                              onChange={(e) =>
                                setDossierProfileForm((p) => ({ ...p, nomeCliente: e.target.value }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold">Telefone / WhatsApp</label>
                            <input
                              type="text"
                              value={dossierProfileForm.telefone || ''}
                              onChange={(e) =>
                                setDossierProfileForm((p) => ({ ...p, telefone: e.target.value }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold">E-mail</label>
                            <input
                              type="email"
                              value={dossierProfileForm.email || ''}
                              onChange={(e) =>
                                setDossierProfileForm((p) => ({ ...p, email: e.target.value }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold">CEP</label>
                            <input
                              type="text"
                              value={dossierProfileForm.cep || ''}
                              onChange={(e) =>
                                setDossierProfileForm((p) => ({ ...p, cep: e.target.value }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold">Rua</label>
                            <input
                              type="text"
                              value={dossierProfileForm.rua || ''}
                              onChange={(e) =>
                                setDossierProfileForm((p) => ({ ...p, rua: e.target.value }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold">Número</label>
                            <input
                              type="text"
                              value={dossierProfileForm.numero || ''}
                              onChange={(e) =>
                                setDossierProfileForm((p) => ({ ...p, numero: e.target.value }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold">Bairro</label>
                            <input
                              type="text"
                              value={dossierProfileForm.bairro || ''}
                              onChange={(e) =>
                                setDossierProfileForm((p) => ({ ...p, bairro: e.target.value }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold">Cidade / UF</label>
                            <div className="mt-1 flex gap-2">
                              <input
                                type="text"
                                value={dossierProfileForm.cidade || ''}
                                onChange={(e) =>
                                  setDossierProfileForm((p) => ({ ...p, cidade: e.target.value }))
                                }
                                className="h-9 flex-1 rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                              />
                              <input
                                type="text"
                                maxLength={2}
                                value={dossierProfileForm.estado || ''}
                                onChange={(e) =>
                                  setDossierProfileForm((p) => ({ ...p, estado: e.target.value.toUpperCase() }))
                                }
                                className="h-9 w-16 rounded-lg border border-[#DCE0E6] px-2 font-mono text-sm uppercase"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-2 sm:col-span-2">
                            <button
                              type="button"
                              onClick={() => setEditingDossierProfile(false)}
                              className="h-8 rounded-lg border border-[#E3E6EC] px-3 font-semibold"
                            >
                              Cancelar
                            </button>
                            <button
                              type="submit"
                              disabled={savingDossierProfile}
                              className="h-8 rounded-lg bg-[#111418] px-4 font-semibold text-white"
                            >
                              {savingDossierProfile ? 'Salvando...' : 'Salvar alterações'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}

                  {dossierTab === 'veiculos' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-[#111418]">Veículos vinculados</h3>
                        {canCreateEdit && (
                          <button
                            type="button"
                            onClick={() => setAddCarToClientId(dossier.cliente.idClientes)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#111418] px-3 font-semibold text-white"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Cadastrar veículo</span>
                          </button>
                        )}
                      </div>
                      <div className="divide-y divide-[#ECEFF3] rounded-xl border border-[#E3E6EC]">
                        {dossier.vehicles.length === 0 ? (
                          <p className="p-4 text-[#6E7785]">Nenhum veículo cadastrado.</p>
                        ) : (
                          dossier.vehicles.map((v) => (
                            <div key={v.idCarros} className="flex items-center justify-between p-3.5">
                              <div>
                                <p className="font-semibold text-[#111418]">
                                  {[v.montadora, v.carro].filter(Boolean).join(' ')}
                                </p>
                                <p className="text-[#6E7785]">
                                  Cor: {v.cor || '—'} · Ano: {v.anoModelo || '—'} · OS: {v.osCount}
                                </p>
                              </div>
                              <span className="rounded border border-[#DCE0E6] bg-[#FAFBFD] px-2 py-0.5 font-mono font-bold">
                                {v.placa}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {dossierTab === 'servicos' && (
                    <div className="divide-y divide-[#ECEFF3] rounded-xl border border-[#E3E6EC]">
                      {dossier.orders.length === 0 ? (
                        <p className="p-4 text-[#6E7785]">Nenhuma ordem de serviço registrada.</p>
                      ) : (
                        dossier.orders.map((os) => (
                          <div key={os.idOs} className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                            <div className="min-w-0">
                              <p className="font-semibold text-[#111418]">
                                OS #{os.numero_os} · {os.veiculo} ({os.placa || 'Sem placa'})
                              </p>
                              <p className="text-[#6E7785]">
                                {fmtDate(os.dataInicial)} ·{' '}
                                {os.servicos.map((s) => s.nome).join(', ') || 'Sem itens detalhados'}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setPhotoModalOs({
                                    idOs: os.idOs,
                                    numero_os: os.numero_os,
                                    subtitle: `${dossier.cliente.nomeCliente} · ${os.veiculo} ${os.placa ? `(${os.placa})` : ''}`,
                                  })
                                }
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E3E6EC] bg-[#FAFBFD] px-3 text-[11px] font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                              >
                                <Camera className="h-3.5 w-3.5 text-[#9A5B13]" />
                                <span>Antes / Depois ({os.fotosCount ?? 0})</span>
                              </button>
                              <div className="text-right">
                                {canViewFinance && (
                                  <p className="font-mono font-bold text-[#111418]">
                                    {fmtMoney(os.valorTotal)}
                                  </p>
                                )}
                                <p className="text-[11px] text-[#6E7785]">{os.status}</p>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {dossierTab === 'orcamentos' && (
                    <div className="divide-y divide-[#ECEFF3] rounded-xl border border-[#E3E6EC]">
                      {dossier.orcamentos.length === 0 ? (
                        <p className="p-4 text-[#6E7785]">Nenhum orçamento vinculado.</p>
                      ) : (
                        dossier.orcamentos.map((q) => (
                          <div key={q.idOrcamento} className="flex items-center justify-between p-3.5">
                            <div>
                              <p className="font-semibold text-[#111418]">
                                Orçamento #{q.numero_orcamento} · {q.veiculo_modelo} ({q.veiculo_placa})
                              </p>
                              <p className="text-[#6E7785]">
                                Emissão: {fmtDate(q.data_emissao)} · Status: {q.status}
                              </p>
                            </div>
                            {canViewFinance && (
                              <span className="font-mono font-bold text-[#111418]">
                                {fmtMoney(q.valor_pix || q.valor_total)}
                              </span>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {dossierTab === 'agendamentos' && (
                    <div className="divide-y divide-[#ECEFF3] rounded-xl border border-[#E3E6EC]">
                      {dossier.agendamentos.length === 0 ? (
                        <p className="p-4 text-[#6E7785]">Nenhum agendamento.</p>
                      ) : (
                        dossier.agendamentos.map((ag) => (
                          <div key={ag.id} className="flex items-center justify-between p-3.5">
                            <div>
                              <p className="font-semibold text-[#111418]">
                                {fmtDate(ag.data)} {ag.horario} · {ag.servicoNome}
                              </p>
                              <p className="text-[#6E7785]">
                                {ag.veiculo} {ag.placa ? `(${ag.placa})` : ''}
                              </p>
                            </div>
                            <span className="font-semibold text-[#111418]">{ag.statusLabel}</span>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {dossierTab === 'acessos' && (
                    <div className="divide-y divide-[#ECEFF3] rounded-xl border border-[#E3E6EC]">
                      {dossier.accessLogs.length === 0 ? (
                        <p className="p-4 text-[#6E7785]">Sem eventos registrados.</p>
                      ) : (
                        dossier.accessLogs.map((l) => (
                          <div key={l.id} className="flex items-center justify-between p-3">
                            <div>
                              <span className="font-semibold text-[#111418]">{l.evento}</span> ·{' '}
                              <span className="text-[#525B67]">{l.detalhes}</span>
                            </div>
                            <span className="font-mono text-[11px] text-[#6E7785]">
                              {fmtDateTime(l.criado_em)} ({l.ip_address})
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* PROVISION ACCESS MODAL */}
      {provisionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-4">
          <div className="w-full max-w-[420px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <h3 className="text-sm font-bold text-[#111418]">
                Criar Acesso · {provisionTarget.nomeCliente}
              </h3>
              <button
                type="button"
                onClick={() => setProvisionTarget(null)}
                className="rounded p-1 text-[#6E7785]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleProvisionSubmit(e)} className="space-y-4 p-5 text-xs">
              <div className="space-y-1">
                <label className="block font-semibold text-[#111418]">E-mail de login *</label>
                <input
                  type="email"
                  required
                  value={provisionEmail}
                  onChange={(e) => setProvisionEmail(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="block font-semibold text-[#111418]">
                  Senha inicial (mín. 6 caracteres) *
                </label>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={provisionPassword}
                  onChange={(e) => setProvisionPassword(e.target.value)}
                  placeholder="Informe uma senha inicial"
                  className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-[#ECEFF3] pt-3">
                <button
                  type="button"
                  onClick={() => setProvisionTarget(null)}
                  className="h-9 rounded-lg border border-[#E3E6EC] px-4 font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={provisionSubmitting}
                  className="h-9 rounded-lg bg-[#111418] px-4 font-semibold text-white"
                >
                  {provisionSubmitting ? 'Criando...' : 'Liberar acesso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD VEHICLE TO DOSSIER MODAL */}
      {addCarToClientId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-4">
          <div className="w-full max-w-[460px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <h3 className="text-sm font-bold text-[#111418]">Cadastrar Veículo para Cliente</h3>
              <button
                type="button"
                onClick={() => setAddCarToClientId(null)}
                className="rounded p-1 text-[#6E7785]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleAddCarToDossier(e)} className="grid grid-cols-2 gap-3 p-5 text-xs">
              <div>
                <label className="block font-semibold">Marca</label>
                <input
                  type="text"
                  value={addCarForm.montadora}
                  onChange={(e) => setAddCarForm((p) => ({ ...p, montadora: e.target.value }))}
                  className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold">Modelo *</label>
                <input
                  type="text"
                  required
                  value={addCarForm.carro}
                  onChange={(e) => setAddCarForm((p) => ({ ...p, carro: e.target.value }))}
                  className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold">Placa *</label>
                <input
                  type="text"
                  required
                  value={addCarForm.placa}
                  onChange={(e) => setAddCarForm((p) => ({ ...p, placa: maskPlate(e.target.value) }))}
                  className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 font-mono text-sm uppercase"
                />
              </div>
              <div>
                <label className="block font-semibold">Cor</label>
                <input
                  type="text"
                  value={addCarForm.cor}
                  onChange={(e) => setAddCarForm((p) => ({ ...p, cor: e.target.value }))}
                  className="mt-1 h-9 w-full rounded-lg border border-[#DCE0E6] px-2.5 text-sm"
                />
              </div>
              <div className="col-span-2 flex justify-end gap-2 border-t border-[#ECEFF3] pt-3">
                <button
                  type="button"
                  onClick={() => setAddCarToClientId(null)}
                  className="h-9 rounded-lg border border-[#E3E6EC] px-4 font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={addCarSubmitting}
                  className="h-9 rounded-lg bg-[#111418] px-4 font-semibold text-white"
                >
                  {addCarSubmitting ? 'Salvando...' : 'Salvar veículo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SECURE RECOVERY CODE RESULT MODAL */}
      {recoveryResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/50 p-4">
          <div className="w-full max-w-[400px] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white p-5 shadow-xl">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#9A5B13]" />
              <div>
                <h3 className="text-sm font-bold text-[#111418]">
                  Código de Redefinição Gerado
                </h3>
                <p className="mt-1 text-xs text-[#525B67]">
                  Envie este código com segurança para{' '}
                  <strong>{recoveryResult.nomeCliente}</strong>. Ele expira em 30 minutos e é válido
                  para uso único em "Esqueci minha senha".
                </p>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-4 py-3">
              <span className="font-mono text-lg font-extrabold tracking-widest text-[#111418]">
                {recoveryResult.codigo}
              </span>
              <button
                type="button"
                onClick={() => onCopyText(recoveryResult.codigo, 'Código copiado!')}
                className="inline-flex items-center gap-1 rounded-md border border-[#E3E6EC] bg-white px-2.5 py-1 text-xs font-semibold text-[#111418]"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copiar</span>
              </button>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setRecoveryResult(null)}
                className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POST-PROVISION WHATSAPP INVITE PROMPT */}
      {lastProvisionInvite && !dossier && (
        <div className="fixed right-4 bottom-4 z-40 w-[min(420px,calc(100vw-2rem))] rounded-xl border border-[#B8E3CB] bg-white p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#0E7A46]">
                Acesso liberado · {lastProvisionInvite.clienteNome}
              </p>
              <p className="mt-0.5 text-[11px] text-[#525B67]">
                Envie agora o convite pronto com link e orientações pelo WhatsApp:
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLastProvisionInvite(null)}
              className="rounded p-1 text-[#6E7785] hover:bg-[#F2F4F7]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={buildPortalWhatsAppInviteUrl({
                phone: lastProvisionInvite.phone,
                clienteNome: lastProvisionInvite.clienteNome,
                portalUrl,
                email: lastProvisionInvite.email,
                senhaInicial: lastProvisionInvite.senhaInicial,
                hasPortal: lastProvisionInvite.hasPortal,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0E7A46] px-3 text-xs font-semibold text-white hover:bg-[#0B6238]"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Enviar no WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() =>
                onCopyText(
                  buildPortalWhatsAppInviteMessage({
                    clienteNome: lastProvisionInvite.clienteNome,
                    portalUrl,
                    email: lastProvisionInvite.email,
                    senhaInicial: lastProvisionInvite.senhaInicial,
                    hasPortal: lastProvisionInvite.hasPortal,
                  }),
                  'Convite copiado!'
                )
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E3E6EC] px-3 text-xs font-semibold text-[#111418] hover:bg-[#FAFBFD]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copiar mensagem</span>
            </button>
          </div>
        </div>
      )}

      {/* ANTES & DEPOIS PHOTO MANAGER MODAL */}
      {photoModalOs && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#111418]/60 p-3 sm:p-5"
          onClick={() => setPhotoModalOs(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-[780px] flex-col overflow-hidden rounded-xl border border-[#E3E6EC] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#ECEFF3] px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold text-[#9A5B13] uppercase">
                  Fotos do Serviço · Portal do Cliente
                </p>
                <h3 className="text-sm font-bold text-[#111418]">
                  OS Nº {photoModalOs.numero_os} — {photoModalOs.subtitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPhotoModalOs(null)}
                className="rounded-md p-1.5 text-[#6E7785] hover:bg-[#F2F4F7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <OsBeforeAfterGallery
                idOs={photoModalOs.idOs}
                mode="adm"
                canUpload={canCreateEdit}
                onChanged={() => {
                  if (dossier) void openClientDossier(dossier.cliente.idClientes);
                  if (submenu === 'servicos') void loadServicesTab();
                }}
                onNotify={onNotify}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
