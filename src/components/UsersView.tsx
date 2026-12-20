import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DbPermissionProfile, DbUserRecord, UserPermissions } from '../types';
import { formatCep, formatCpf, lookupViaCep } from '../utils/brazil';
import { formatDateBR, formatPhoneBR } from '../utils/whatsapp';
import {
  type UpsertUserPayload,
  createDbUser,
  deleteDbUser,
  fetchUsersAndProfiles,
  updateDbUser,
  updateProfileDefaultPermissions,
} from '../utils/usersApi';
import { type DbAuditLogRow, fetchAuditLogs } from '../utils/starModulesApi';
import {
  AlertCircle,
  Edit3,
  History,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

interface UsersViewProps {
  currentUserId: number;
  onNotify: (message: string, isError?: boolean) => void;
}

const DEFAULT_USER_PERMS_FALLBACK: UserPermissions = {
  inicio: true,
  clientes: true,
  veiculos: true,
  produtos: true,
  agendamentos: true,
  os: true,
  lancamentos: false,
  servicos: true,
  editor: true,
  configuracoes: false,
  usuarios: false,
  criarEditar: true,
  excluir: false,
  verFinanceiro: false,
  exportarSql: false,
};

const MODULE_PERMISSION_FIELDS: Array<{
  key: keyof UserPermissions;
  label: string;
  hint: string;
}> = [
  { key: 'inicio', label: 'Início (Painel)', hint: 'Resumo geral e gráficos iniciais' },
  { key: 'clientes', label: 'Clientes', hint: 'Cadastro e histórico de clientes' },
  { key: 'veiculos', label: 'Veículos', hint: 'Tabela de carros vinculados' },
  { key: 'produtos', label: 'Produtos', hint: 'Catálogo de produtos e estoque' },
  { key: 'agendamentos', label: 'Agendamentos', hint: 'Agenda SQL e calendário' },
  { key: 'os', label: 'Ordens de Serviço', hint: 'Consulta e abertura de OS' },
  { key: 'lancamentos', label: 'Lançamentos', hint: 'Receitas, despesas e caixa' },
  { key: 'servicos', label: 'Serviços', hint: 'Tabela de preços e duração' },
  { key: 'editor', label: 'Orçamento', hint: 'Orçamentos rápidos, listagem, aprovação em OS e WhatsApp' },
  { key: 'configuracoes', label: 'Configurações', hint: 'Dados do emitente e sistema' },
];

const ACTION_PERMISSION_FIELDS: Array<{
  key: keyof UserPermissions;
  label: string;
  hint: string;
}> = [
  {
    key: 'criarEditar',
    label: 'Criar e editar registros',
    hint: 'Permite cadastrar e alterar nos módulos liberados',
  },
  {
    key: 'excluir',
    label: 'Excluir registros',
    hint: 'Libera botões de exclusão onde aplicável',
  },
  {
    key: 'verFinanceiro',
    label: 'Ver valores financeiros',
    hint: 'Exibe totais em R$, custos, margens e gráficos',
  },
  {
    key: 'exportarSql',
    label: 'Exportar relatórios e SQL',
    hint: 'Acesso a relatórios de validação, SQL e backup',
  },
];

const BR_UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

interface UserFormState {
  nome: string;
  email: string;
  senha: string;
  permissoesId: 1 | 2;
  situacao: 0 | 1;
  dataExpiracao: string;
  cpf: string;
  rg: string;
  celular: string;
  telefone: string;
  cep: string;
  rua: string;
  numero: string;
  bairro: string;
  cidade: string;
  estado: string;
  useCustomPermissions: boolean;
  permissions: UserPermissions;
}

function makeEmptyForm(defaultUserPerms: UserPermissions): UserFormState {
  return {
    nome: '',
    email: '',
    senha: '',
    permissoesId: 2,
    situacao: 1,
    dataExpiracao: '',
    cpf: '',
    rg: '',
    celular: '',
    telefone: '',
    cep: '',
    rua: '',
    numero: '',
    bairro: '',
    cidade: '',
    estado: '',
    useCustomPermissions: false,
    permissions: { ...defaultUserPerms, usuarios: false },
  };
}

function isExpiredDate(iso: string | null): boolean {
  if (!iso) return false;
  const trimmed = iso.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  return trimmed < `${yyyy}-${mm}-${dd}`;
}

const AUDIT_MODULE_LABELS: Record<string, string> = {
  os: 'Ordens de Serviço',
  produtos: 'Produtos / Estoque',
  lancamentos: 'Financeiro',
  agendamentos: 'Agendamentos',
  servicos: 'Serviços',
  usuarios: 'Usuários',
};

const AUDIT_ACTION_LABELS: Record<string, { label: string; tone: string }> = {
  criar: { label: 'Cadastrou', tone: 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]' },
  editar: { label: 'Editou', tone: 'border-[#DCE0E6] bg-[#F0F2F5] text-[#111418]' },
  editar_perfil: { label: 'Editou perfil', tone: 'border-[#DCE0E6] bg-[#F0F2F5] text-[#111418]' },
  status: { label: 'Alterou status', tone: 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]' },
  converter_os: { label: 'Gerou OS', tone: 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]' },
  sincronizar: { label: 'Sincronizou', tone: 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]' },
  baixar: { label: 'Baixou', tone: 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]' },
  baixar_lote: { label: 'Baixa em lote', tone: 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]' },
  reabrir: { label: 'Reabriu', tone: 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]' },
  movimento_entrada: { label: 'Entrada estoque', tone: 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]' },
  movimento_saida: { label: 'Saída estoque', tone: 'border-[#EBD2B0] bg-[#FBF4EB] text-[#9A5B13]' },
  movimento_ajuste: { label: 'Ajuste estoque', tone: 'border-[#DCE0E6] bg-[#F0F2F5] text-[#111418]' },
  excluir: { label: 'Excluiu', tone: 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]' },
};

function formatAuditTimestamp(raw: string): { date: string; time: string } {
  if (!raw) return { date: '—', time: '' };
  const datePart = raw.slice(0, 10);
  const timePart = raw.length >= 19 ? raw.slice(11, 19) : raw.length >= 16 ? raw.slice(11, 16) : '';
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? formatDateBR(datePart) : datePart,
    time: timePart,
  };
}

export function UsersView({ currentUserId, onNotify }: UsersViewProps) {
  const [activeTab, setActiveTab] = useState<'usuarios' | 'auditoria'>('usuarios');

  const [users, setUsers] = useState<DbUserRecord[]>([]);
  const [profiles, setProfiles] = useState<DbPermissionProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'todos' | 'adm' | 'usuario'>('todos');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'ativos' | 'inativos'>('todos');

  // Audit log viewer state
  const [auditLogs, setAuditLogs] = useState<DbAuditLogRow[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditModulo, setAuditModulo] = useState('todos');
  const [auditSearch, setAuditSearch] = useState('');
  const [debouncedAuditSearch, setDebouncedAuditSearch] = useState('');

  // Create / Edit User modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DbUserRecord | null>(null);
  const [form, setForm] = useState<UserFormState>(() =>
    makeEmptyForm(DEFAULT_USER_PERMS_FALLBACK)
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [cepLoading, setCepLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Default User Profile Permissions modal
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profilePerms, setProfilePerms] = useState<UserPermissions>(
    DEFAULT_USER_PERMS_FALLBACK
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');

  const userProfile = useMemo(
    () => profiles.find((p) => p.idPermissao === 2),
    [profiles]
  );

  const defaultUserPerms = useMemo<UserPermissions>(
    () => userProfile?.permissions ?? DEFAULT_USER_PERMS_FALLBACK,
    [userProfile]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchUsersAndProfiles();
      setUsers(data.users);
      setProfiles(data.profiles);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar usuários.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedAuditSearch(auditSearch), 180);
    return () => window.clearTimeout(t);
  }, [auditSearch]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setAuditError('');
    try {
      const res = await fetchAuditLogs({
        modulo: auditModulo,
        search: debouncedAuditSearch,
        limit: 150,
      });
      setAuditLogs(res.logs);
    } catch (err) {
      setAuditError(
        err instanceof Error ? err.message : 'Erro ao carregar registro de auditoria.'
      );
    } finally {
      setAuditLoading(false);
    }
  }, [auditModulo, debouncedAuditSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (activeTab === 'auditoria') {
      void loadAudit();
    }
  }, [activeTab, loadAudit]);

  useEffect(() => {
    if (!modalOpen && !profileModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
        setProfileModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, profileModalOpen]);

  const metrics = useMemo(() => {
    let adms = 0;
    let regularUsers = 0;
    let active = 0;
    let customCount = 0;
    for (const u of users) {
      if (u.isAdmin) adms += 1;
      else {
        regularUsers += 1;
        if (u.hasCustomPermissions) customCount += 1;
      }
      if (u.situacao === 1 && !isExpiredDate(u.dataExpiracao)) active += 1;
    }
    return {
      total: users.length,
      adms,
      regularUsers,
      customCount,
      active,
      inactive: users.length - active,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter === 'adm' && !u.isAdmin) return false;
      if (roleFilter === 'usuario' && u.isAdmin) return false;
      const isActive = u.situacao === 1 && !isExpiredDate(u.dataExpiracao);
      if (statusFilter === 'ativos' && !isActive) return false;
      if (statusFilter === 'inativos' && isActive) return false;
      if (!q) return true;
      return (
        u.nome.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.cpf.toLowerCase().includes(q) ||
        u.celular.toLowerCase().includes(q) ||
        u.telefone.toLowerCase().includes(q) ||
        u.cidade.toLowerCase().includes(q) ||
        String(u.idUsuarios) === q.replace(/^#/, '')
      );
    });
  }, [users, search, roleFilter, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm(makeEmptyForm(defaultUserPerms));
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (u: DbUserRecord) => {
    setEditing(u);
    setForm({
      nome: u.nome,
      email: u.email,
      senha: '',
      permissoesId: u.permissoesId === 1 ? 1 : 2,
      situacao: u.situacao === 1 ? 1 : 0,
      dataExpiracao: u.dataExpiracao ? u.dataExpiracao.slice(0, 10) : '',
      cpf: u.cpf ? formatCpf(u.cpf) : '',
      rg: u.rg,
      celular: u.celular ? formatPhoneBR(u.celular) : '',
      telefone: u.telefone ? formatPhoneBR(u.telefone) : '',
      cep: u.cep ? formatCep(u.cep) : '',
      rua: u.rua,
      numero: u.numero,
      bairro: u.bairro,
      cidade: u.cidade,
      estado: u.estado,
      useCustomPermissions: !u.isAdmin && u.hasCustomPermissions,
      permissions: { ...u.permissions, usuarios: false },
    });
    setFormError('');
    setModalOpen(true);
  };

  const openProfileDefaults = () => {
    setProfilePerms({ ...defaultUserPerms, usuarios: false });
    setProfileError('');
    setProfileModalOpen(true);
  };

  const handleLookupCep = async (rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setCepLoading(true);
    try {
      const result = await lookupViaCep(digits);
      if (!result) {
        onNotify('CEP não encontrado no ViaCEP.', true);
        return;
      }
      setForm((prev) => ({
        ...prev,
        cep: result.cep,
        rua: result.street || prev.rua,
        bairro: result.neighborhood || prev.bairro,
        cidade: result.city || prev.cidade,
        estado: result.state || prev.estado,
      }));
    } catch {
      onNotify('Falha ao consultar CEP.', true);
    } finally {
      setCepLoading(false);
    }
  };

  const applyCustomPreset = (preset: 'readonly' | 'balcao' | 'full_user') => {
    if (preset === 'readonly') {
      setForm((prev) => ({
        ...prev,
        permissions: {
          inicio: true,
          clientes: true,
          veiculos: true,
          produtos: true,
          agendamentos: true,
          os: true,
          lancamentos: false,
          servicos: true,
          editor: false,
          configuracoes: false,
          usuarios: false,
          criarEditar: false,
          excluir: false,
          verFinanceiro: false,
          exportarSql: false,
        },
      }));
      return;
    }
    if (preset === 'balcao') {
      setForm((prev) => ({
        ...prev,
        permissions: {
          inicio: true,
          clientes: true,
          veiculos: true,
          produtos: true,
          agendamentos: true,
          os: true,
          lancamentos: false,
          servicos: true,
          editor: true,
          configuracoes: false,
          usuarios: false,
          criarEditar: true,
          excluir: false,
          verFinanceiro: false,
          exportarSql: false,
        },
      }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      permissions: {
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
        usuarios: false,
        criarEditar: true,
        excluir: false,
        verFinanceiro: true,
        exportarSql: false,
      },
    }));
  };

  const handleSubmitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!form.nome.trim() || !form.email.trim()) {
      setFormError('Informe o nome completo e o e-mail de acesso.');
      return;
    }
    if (!editing && form.senha.length < 6) {
      setFormError('Informe uma senha inicial com pelo menos 6 caracteres.');
      return;
    }
    if (editing && form.senha && form.senha.length < 6) {
      setFormError('A nova senha deve ter pelo menos 6 caracteres.');
      return;
    }

    const payload: UpsertUserPayload = {
      nome: form.nome.trim(),
      email: form.email.trim().toLowerCase(),
      permissoesId: form.permissoesId,
      situacao: form.situacao,
      dataExpiracao: form.dataExpiracao,
      cpf: form.cpf.trim(),
      rg: form.rg.trim(),
      celular: form.celular.trim(),
      telefone: form.telefone.trim(),
      cep: form.cep.trim(),
      rua: form.rua.trim(),
      numero: form.numero.trim(),
      bairro: form.bairro.trim(),
      cidade: form.cidade.trim(),
      estado: form.estado.trim().toUpperCase().slice(0, 2),
      useCustomPermissions: form.permissoesId === 2 && form.useCustomPermissions,
      permissions:
        form.permissoesId === 2 && form.useCustomPermissions
          ? { ...form.permissions, usuarios: false }
          : undefined,
    };

    if (form.senha) {
      payload.senha = form.senha;
    }

    setSaving(true);
    try {
      if (editing) {
        const updated = await updateDbUser(editing.idUsuarios, payload);
        onNotify(`Usuário "${updated.nome}" atualizado`);
      } else {
        const created = await createDbUser(payload);
        onNotify(`Usuário "${created.nome}" (#${created.idUsuarios}) criado`);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Não foi possível salvar o usuário.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUser = async (u: DbUserRecord) => {
    try {
      await deleteDbUser(u.idUsuarios);
      setConfirmDeleteId(null);
      onNotify(`Usuário "${u.nome}" excluído`);
      await load();
    } catch (err) {
      setConfirmDeleteId(null);
      onNotify(err instanceof Error ? err.message : 'Erro ao excluir usuário.', true);
    }
  };

  const handleSaveProfileDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setSavingProfile(true);
    try {
      await updateProfileDefaultPermissions(2, { ...profilePerms, usuarios: false });
      setProfileModalOpen(false);
      onNotify('Restrições padrão do perfil Usuário atualizadas');
      await load();
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : 'Erro ao atualizar permissões do perfil.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const countAllowedModules = (perms: UserPermissions) =>
    MODULE_PERMISSION_FIELDS.filter((f) => perms[f.key]).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
            Usuários, Permissões & Auditoria
          </h1>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            {activeTab === 'usuarios' ? (
              <>
                Gerencie contas <strong className="text-[#111418]">ADM</strong> (acesso irrestrito) e{' '}
                <strong className="text-[#111418]">Usuário</strong> (com restrições por módulo e ação)
              </>
            ) : (
              'Histórico de alterações em Ordens de Serviço, Estoque, Financeiro, Agenda, Serviços e Usuários'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#DCE0E6] bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('usuarios')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-semibold transition-colors ${
                activeTab === 'usuarios'
                  ? 'bg-[#111418] text-white'
                  : 'text-[#525B67] hover:text-[#111418]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Usuários ({users.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('auditoria')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-semibold transition-colors ${
                activeTab === 'auditoria'
                  ? 'bg-[#111418] text-white'
                  : 'text-[#525B67] hover:text-[#111418]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Registro de Auditoria</span>
            </button>
          </div>

          {activeTab === 'usuarios' && (
            <>
              <button
                type="button"
                onClick={openProfileDefaults}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#111418] transition-colors hover:bg-[#F5F6F8]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#9A5B13]" />
                <span>Padrão do perfil Usuário</span>
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Novo usuário</span>
              </button>
            </>
          )}
        </div>
      </div>

      {activeTab === 'auditoria' ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
              <input
                type="search"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Buscar por usuário, ação, registro ou detalhe..."
                className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={auditModulo}
                onChange={(e) => setAuditModulo(e.target.value)}
                aria-label="Filtrar trilha por módulo"
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
              >
                <option value="todos">Módulo: Todos</option>
                <option value="os">Ordens de Serviço</option>
                <option value="produtos">Produtos / Estoque</option>
                <option value="lancamentos">Financeiro</option>
                <option value="agendamentos">Agendamentos</option>
                <option value="servicos">Serviços</option>
                <option value="usuarios">Usuários</option>
              </select>
              <button
                type="button"
                onClick={() => void loadAudit()}
                disabled={auditLoading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-medium text-[#525B67] hover:bg-[#F7F8FA] hover:text-[#111418] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? 'animate-spin' : ''}`} />
                <span>Atualizar</span>
              </button>
              <span className="font-mono text-[11px] text-[#6E7785] tabular-nums">
                {auditLogs.length} evento(s)
              </span>
            </div>
          </div>

          {auditError && (
            <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{auditError}</span>
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                    <th className="px-4 py-2.5 font-medium">Data / Hora</th>
                    <th className="px-4 py-2.5 font-medium">Usuário</th>
                    <th className="px-4 py-2.5 font-medium">Módulo</th>
                    <th className="px-4 py-2.5 font-medium">Ação</th>
                    <th className="px-4 py-2.5 font-medium">Registro</th>
                    <th className="px-4 py-2.5 font-medium">Detalhes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFF3]">
                  {auditLoading && auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-[#6E7785]">
                        Carregando trilha de auditoria...
                      </td>
                    </tr>
                  ) : auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-[#6E7785]">
                        Nenhum evento registrado para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => {
                      const ts = formatAuditTimestamp(log.criado_em);
                      const modLabel = AUDIT_MODULE_LABELS[log.modulo.toLowerCase()] ?? log.modulo;
                      const actionMeta = AUDIT_ACTION_LABELS[log.acao.toLowerCase()] ?? {
                        label: log.acao,
                        tone: 'border-[#DCE0E6] bg-[#F0F2F5] text-[#525B67]',
                      };
                      return (
                        <tr key={log.id} className="transition-colors hover:bg-[#FAFBFD]">
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-[#525B67] tabular-nums">
                            <span className="font-semibold text-[#111418]">{ts.date}</span>{' '}
                            <span>{ts.time}</span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-medium text-[#111418]">
                            {log.usuario_nome || 'Sistema'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-[#525B67]">
                            {modLabel}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <span
                              className={`inline-block rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${actionMeta.tone}`}
                            >
                              {actionMeta.label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-[#525B67] tabular-nums">
                            {log.entidade}
                            {log.entidade_id ? ` #${log.entidade_id}` : ''}
                          </td>
                          <td className="max-w-[340px] px-4 py-2.5 text-[#111418]">
                            <p className="truncate" title={log.detalhes}>
                              {log.detalhes || '—'}
                            </p>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-[#E3E6EC] overflow-hidden rounded-xl border border-[#E3E6EC] bg-white sm:grid-cols-4 sm:divide-y-0">
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Total cadastrados</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
            {metrics.total}
          </p>
          <p className="text-[10.5px] text-[#6E7785]">Tabela usuarios SQL</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Administradores (ADM)</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#9A5B13] tabular-nums">
            {metrics.adms}
          </p>
          <p className="text-[10.5px] text-[#6E7785]">Acesso total ao sistema</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Usuários com restrições</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111418] tabular-nums">
            {metrics.regularUsers}
          </p>
          <p className="text-[10.5px] text-[#6E7785]">
            {metrics.customCount} com regra individual
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6E7785]">Contas ativas</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0E7A46] tabular-nums">
            {metrics.active}
          </p>
          <p className="text-[10.5px] text-[#6E7785]">
            {metrics.inactive > 0 ? `${metrics.inactive} inativa(s) / expirada(s)` : 'Todas liberadas'}
          </p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white p-3.5 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, e-mail, CPF, telefone ou cidade..."
            className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-xs text-[#111418] outline-none focus:border-[#9A5B13] focus:bg-white"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#F0F2F5] p-0.5 text-xs">
            {(
              [
                ['todos', 'Todos'],
                ['adm', 'ADM'],
                ['usuario', 'Usuário'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setRoleFilter(val)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  roleFilter === val
                    ? 'bg-white text-[#111418] shadow-xs'
                    : 'text-[#525B67] hover:text-[#111418]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'todos' | 'ativos' | 'inativos')
            }
            aria-label="Filtrar por situação"
            className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs text-[#111418] outline-none focus:border-[#9A5B13]"
          >
            <option value="todos">Situação: Todas</option>
            <option value="ativos">Ativos</option>
            <option value="inativos">Inativos / Expirados</option>
          </select>
          <span className="font-mono text-[11px] text-[#6E7785] tabular-nums">
            {filteredUsers.length} usuário(s)
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Users Table */}
      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E3E6EC] bg-[#FAFBFD] text-xs font-medium text-[#525B67]">
                <th className="px-4 py-2.5 font-medium">Usuário</th>
                <th className="px-4 py-2.5 font-medium">E-mail / Contato</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">CPF / Cidade</th>
                <th className="px-4 py-2.5 font-medium">Perfil</th>
                <th className="px-4 py-2.5 font-medium">Permissões</th>
                <th className="px-4 py-2.5 text-center font-medium">Situação</th>
                <th className="px-4 py-2.5 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFF3]">
              {loading && users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-[#6E7785]">
                    Carregando usuários do banco SQL...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-[#6E7785]">
                    Nenhum usuário encontrado.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const expired = isExpiredDate(u.dataExpiracao);
                  const active = u.situacao === 1 && !expired;
                  const isSelf = u.idUsuarios === currentUserId;
                  const isConfirming = confirmDeleteId === u.idUsuarios;
                  const modCount = countAllowedModules(u.permissions);

                  return (
                    <tr key={u.idUsuarios} className="transition-colors hover:bg-[#FAFBFD]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#111418]">{u.nome}</span>
                          {isSelf && (
                            <span className="rounded border border-[#DCE0E6] bg-[#F7F8FA] px-1.5 py-0.5 text-[10px] font-medium text-[#525B67]">
                              Você
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                          ID #{u.idUsuarios}
                          {u.dataCadastro ? ` · cad. ${formatDateBR(u.dataCadastro)}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#111418]">{u.email}</p>
                        {(u.celular || u.telefone) && (
                          <p className="font-mono text-[10.5px] text-[#6E7785] tabular-nums">
                            {u.celular || u.telefone}
                          </p>
                        )}
                      </td>
                      <td className="hidden px-4 py-3 text-[#525B67] md:table-cell">
                        <p className="font-mono text-[11px] tabular-nums">{u.cpf || '—'}</p>
                        {(u.cidade || u.estado) && (
                          <p className="text-[10.5px] text-[#6E7785]">
                            {[u.cidade, u.estado].filter(Boolean).join('/')}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {u.isAdmin ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#EBD2B0] bg-[#FBF4EB] px-2 py-0.5 text-[11px] font-semibold text-[#9A5B13]">
                            <ShieldCheck className="h-3 w-3" />
                            ADM
                          </span>
                        ) : (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E6] bg-[#F0F2F5] px-2 py-0.5 text-[11px] font-semibold text-[#111418]">
                              <Users className="h-3 w-3 text-[#525B67]" />
                              {u.perfil || 'Usuário'}
                            </span>
                            {u.hasCustomPermissions && (
                              <p className="text-[10px] font-medium text-[#9A5B13]">
                                Regra individual
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="max-w-[230px] px-4 py-3">
                        {u.isAdmin ? (
                          <span className="text-[11px] text-[#0E7A46] font-medium">
                            Acesso irrestrito total
                          </span>
                        ) : (
                          <div className="space-y-1">
                            <p className="text-[11px] font-medium text-[#111418] tabular-nums">
                              {modCount} de {MODULE_PERMISSION_FIELDS.length} módulos
                            </p>
                            <div className="flex flex-wrap gap-1 text-[10px]">
                              <span
                                className={`rounded px-1.5 py-0.5 ${
                                  u.permissions.criarEditar
                                    ? 'bg-[#E7F3EC] text-[#0E7A46]'
                                    : 'bg-[#F0F2F5] text-[#6E7785]'
                                }`}
                              >
                                {u.permissions.criarEditar ? 'Edita' : 'Leitura'}
                              </span>
                              {u.permissions.verFinanceiro && (
                                <span className="rounded bg-[#E7F3EC] px-1.5 py-0.5 text-[#0E7A46]">
                                  Financeiro
                                </span>
                              )}
                              {u.permissions.excluir && (
                                <span className="rounded bg-[#FBF4EB] px-1.5 py-0.5 text-[#9A5B13]">
                                  Exclui
                                </span>
                              )}
                              {u.permissions.exportarSql && (
                                <span className="rounded bg-[#FBF4EB] px-1.5 py-0.5 text-[#9A5B13]">
                                  SQL
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-center">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${
                            active
                              ? 'border-[#B7DFC9] bg-[#E7F3EC] text-[#0E7A46]'
                              : 'border-[#F8C2C2] bg-[#FEE2E2] text-[#B42318]'
                          }`}
                        >
                          {u.situacao === 0 ? 'Inativo' : expired ? 'Expirado' : 'Ativo'}
                        </span>
                        {u.dataExpiracao && (
                          <p className="mt-0.5 font-mono text-[10px] text-[#6E7785] tabular-nums">
                            até {formatDateBR(u.dataExpiracao)}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteUser(u)}
                              className="rounded-md bg-[#B42318] px-2 py-1 text-[10.5px] font-semibold text-white hover:opacity-90"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-[#DCE0E6] bg-white px-2 py-1 text-[10.5px] text-[#525B67]"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Editar usuário e permissões"
                              onClick={() => openEdit(u)}
                              className="rounded-md p-1.5 text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              title={
                                isSelf
                                  ? 'Não é possível excluir o próprio usuário logado'
                                  : 'Excluir usuário'
                              }
                              onClick={() => setConfirmDeleteId(u.idUsuarios)}
                              className="rounded-md p-1.5 text-[#525B67] hover:bg-[#FEE2E2] hover:text-[#B42318] disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* Create / Edit User Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? `Editar usuário ${editing.nome}` : 'Novo usuário'}
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSubmitUser(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[#9A5B13]" />
                <h2 className="text-sm font-bold text-[#111418]">
                  {editing
                    ? `Editar usuário #${editing.idUsuarios} — ${editing.nome}`
                    : 'Cadastrar novo usuário'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
                className="rounded-md p-1 text-[#525B67] hover:bg-[#E3E6EC]/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              {formError && (
                <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-[#B42318]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Access & Role */}
              <div className="space-y-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#6E7785] uppercase">
                  <KeyRound className="h-3.5 w-3.5 text-[#9A5B13]" />
                  Acesso e Perfil
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">
                      Nome completo *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={form.nome}
                      onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                      placeholder="Nome do colaborador ou administrador"
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">
                      E-mail de acesso *
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={80}
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="usuario@starstudio.com.br"
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">
                      {editing ? 'Nova senha (opcional)' : 'Senha inicial *'}
                    </label>
                    <input
                      type="password"
                      required={!editing}
                      minLength={editing ? undefined : 6}
                      value={form.senha}
                      onChange={(e) => setForm((f) => ({ ...f, senha: e.target.value }))}
                      placeholder={editing ? 'Manter senha atual' : 'Mínimo 6 caracteres'}
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">
                      Perfil de acesso *
                    </label>
                    <select
                      value={form.permissoesId}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          permissoesId: e.target.value === '1' ? 1 : 2,
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-[#111418] outline-none focus:border-[#9A5B13]"
                    >
                      <option value={1}>ADM (Acesso total)</option>
                      <option value={2}>Usuário (Com restrições)</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block font-semibold text-[#111418]">Situação</label>
                      <select
                        value={form.situacao}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            situacao: e.target.value === '1' ? 1 : 0,
                          }))
                        }
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2 text-[#111418] outline-none focus:border-[#9A5B13]"
                      >
                        <option value={1}>Ativo</option>
                        <option value={0}>Inativo</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-[#111418]">Expiração</label>
                      <input
                        type="date"
                        value={form.dataExpiracao}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, dataExpiracao: e.target.value }))
                        }
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2 font-mono text-[11px] text-[#111418] outline-none focus:border-[#9A5B13]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Permissions / Restrictions Box */}
              <div className="rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {form.permissoesId === 1 ? (
                      <ShieldCheck className="h-4 w-4 text-[#9A5B13]" />
                    ) : (
                      <Lock className="h-4 w-4 text-[#111418]" />
                    )}
                    <h3 className="text-xs font-bold text-[#111418]">
                      {form.permissoesId === 1
                        ? 'Perfil ADM — Acesso Total Irrestrito'
                        : 'Restrições do Usuário no App'}
                    </h3>
                  </div>

                  {form.permissoesId === 2 && (
                    <div className="inline-flex rounded-lg border border-[#DCE0E6] bg-white p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            useCustomPermissions: false,
                            permissions: { ...defaultUserPerms, usuarios: false },
                          }))
                        }
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                          !form.useCustomPermissions
                            ? 'bg-[#111418] text-white'
                            : 'text-[#525B67] hover:text-[#111418]'
                        }`}
                      >
                        Usar padrão do perfil Usuário
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            useCustomPermissions: true,
                          }))
                        }
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                          form.useCustomPermissions
                            ? 'bg-[#9A5B13] text-white'
                            : 'text-[#525B67] hover:text-[#111418]'
                        }`}
                      >
                        Personalizar este usuário
                      </button>
                    </div>
                  )}
                </div>

                {form.permissoesId === 1 ? (
                  <p className="text-[11.5px] leading-relaxed text-[#525B67]">
                    Administradores têm acesso completo a todos os módulos, valores financeiros,
                    criação/edição/exclusão, exportação de banco SQL, configurações do emitente e
                    gerenciamento de usuários.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {!form.useCustomPermissions ? (
                      <p className="rounded-lg border border-[#ECEFF3] bg-white px-3 py-2 text-[11px] text-[#525B67]">
                        Seguindo as regras padrão do perfil <strong>Usuário</strong>. Clique em{' '}
                        <button
                          type="button"
                          onClick={() =>
                            setForm((f) => ({ ...f, useCustomPermissions: true }))
                          }
                          className="font-semibold text-[#9A5B13] hover:underline"
                        >
                          Personalizar este usuário
                        </button>{' '}
                        para liberar ou bloquear módulos específicos somente para esta conta.
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EBD2B0] bg-[#FBF4EB] px-3 py-2">
                        <span className="text-[11px] font-medium text-[#7E490D]">
                          Atalhos rápidos de permissão:
                        </span>
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => applyCustomPreset('readonly')}
                            className="rounded-md border border-[#EBD2B0] bg-white px-2 py-0.5 font-medium text-[#111418] hover:border-[#9A5B13]"
                          >
                            Somente leitura
                          </button>
                          <button
                            type="button"
                            onClick={() => applyCustomPreset('balcao')}
                            className="rounded-md border border-[#EBD2B0] bg-white px-2 py-0.5 font-medium text-[#111418] hover:border-[#9A5B13]"
                          >
                            Operacional (Balcão)
                          </button>
                          <button
                            type="button"
                            onClick={() => applyCustomPreset('full_user')}
                            className="rounded-md border border-[#EBD2B0] bg-white px-2 py-0.5 font-medium text-[#111418] hover:border-[#9A5B13]"
                          >
                            Gerente (sem ADM)
                          </button>
                        </div>
                      </div>
                    )}

                    <PermissionChecklist
                      permissions={
                        form.useCustomPermissions ? form.permissions : defaultUserPerms
                      }
                      disabled={!form.useCustomPermissions}
                      onToggle={(key, value) =>
                        setForm((f) => ({
                          ...f,
                          permissions: {
                            ...f.permissions,
                            [key]: value,
                            usuarios: false,
                          },
                        }))
                      }
                    />
                  </div>
                )}
              </div>

              {/* Documents & Contact */}
              <div className="space-y-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#6E7785] uppercase">
                  <UserCheck className="h-3.5 w-3.5 text-[#9A5B13]" />
                  Documentos e Contato (opcional)
                </p>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">CPF</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={14}
                      value={form.cpf}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, cpf: formatCpf(e.target.value) }))
                      }
                      placeholder="000.000.000-00"
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">RG</label>
                    <input
                      type="text"
                      maxLength={20}
                      value={form.rg}
                      onChange={(e) => setForm((f) => ({ ...f, rg: e.target.value }))}
                      placeholder="Opcional"
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">Celular</label>
                    <input
                      type="tel"
                      maxLength={20}
                      value={form.celular}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, celular: formatPhoneBR(e.target.value) }))
                      }
                      placeholder="(11) 90000-0000"
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-[#111418]">Telefone</label>
                    <input
                      type="tel"
                      maxLength={20}
                      value={form.telefone}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, telefone: formatPhoneBR(e.target.value) }))
                      }
                      placeholder="Fixo / recado"
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                </div>
              </div>

              {/* Address with ViaCEP */}
              <div className="space-y-3">
                <p className="text-[11px] font-semibold tracking-wide text-[#6E7785] uppercase">
                  Endereço (ViaCEP opcional)
                </p>
                <div className="grid gap-3 sm:grid-cols-6">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-semibold text-[#111418]">CEP</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={9}
                        value={form.cep}
                        onChange={(e) => {
                          const next = formatCep(e.target.value);
                          setForm((f) => ({ ...f, cep: next }));
                          if (next.replace(/\D/g, '').length === 8) {
                            void handleLookupCep(next);
                          }
                        }}
                        placeholder="00000-000"
                        className="h-9 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-white px-3 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                      />
                      <button
                        type="button"
                        disabled={cepLoading}
                        onClick={() => void handleLookupCep(form.cep)}
                        title="Buscar endereço pelo CEP"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCE0E6] bg-white text-[#9A5B13] hover:bg-[#FAFBFD] disabled:opacity-50"
                      >
                        {cepLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Search className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block font-semibold text-[#111418]">Rua</label>
                    <input
                      type="text"
                      maxLength={100}
                      value={form.rua}
                      onChange={(e) => setForm((f) => ({ ...f, rua: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="mb-1 block font-semibold text-[#111418]">Número</label>
                    <input
                      type="text"
                      maxLength={15}
                      value={form.numero}
                      onChange={(e) => setForm((f) => ({ ...f, numero: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-semibold text-[#111418]">Bairro</label>
                    <input
                      type="text"
                      maxLength={50}
                      value={form.bairro}
                      onChange={(e) => setForm((f) => ({ ...f, bairro: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block font-semibold text-[#111418]">Cidade</label>
                    <input
                      type="text"
                      maxLength={50}
                      value={form.cidade}
                      onChange={(e) => setForm((f) => ({ ...f, cidade: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="mb-1 block font-semibold text-[#111418]">UF</label>
                    <select
                      value={form.estado}
                      onChange={(e) => setForm((f) => ({ ...f, estado: e.target.value }))}
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-2 font-mono text-[#111418] outline-none focus:border-[#9A5B13]"
                    >
                      <option value="">—</option>
                      {BR_UFS.map((uf) => (
                        <option key={uf} value={uf}>
                          {uf}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#E3E6EC] bg-[#FAFBFD] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-3.5 text-xs font-medium text-[#525B67] hover:bg-[#F0F2F5]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
              >
                {saving
                  ? 'Salvando...'
                  : editing
                    ? 'Salvar alterações'
                    : 'Cadastrar usuário'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Default "Usuário" Profile Permissions Modal */}
      {profileModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111418]/60 p-3 backdrop-blur-[1px] sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Restrições padrão do perfil Usuário"
          onClick={() => setProfileModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleSaveProfileDefaults(e)}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#DCE0E6] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E3E6EC] bg-[#FAFBFD] px-5 py-4">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#9A5B13]" />
                <div>
                  <h2 className="text-sm font-bold text-[#111418]">
                    Padrão de restrições — Perfil Usuário
                  </h2>
                  <p className="text-[11px] text-[#6E7785]">
                    Aplicado automaticamente a todos os usuários sem personalização individual
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                aria-label="Fechar"
                className="rounded-md p-1 text-[#525B67] hover:bg-[#E3E6EC]/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {profileError && (
                <div className="flex items-center gap-2 rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-[#B42318]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{profileError}</span>
                </div>
              )}

              <PermissionChecklist
                permissions={profilePerms}
                disabled={false}
                onToggle={(key, value) =>
                  setProfilePerms((prev) => ({
                    ...prev,
                    [key]: value,
                    usuarios: false,
                  }))
                }
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[#E3E6EC] bg-[#FAFBFD] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-3.5 text-xs font-medium text-[#525B67] hover:bg-[#F0F2F5]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60"
              >
                {savingProfile ? 'Salvando...' : 'Salvar padrão do perfil'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

interface PermissionChecklistProps {
  permissions: UserPermissions;
  disabled: boolean;
  onToggle: (key: keyof UserPermissions, value: boolean) => void;
}

function PermissionChecklist({ permissions, disabled, onToggle }: PermissionChecklistProps) {
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[11px] font-semibold text-[#525B67] uppercase">
          Módulos visíveis no aplicativo
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {MODULE_PERMISSION_FIELDS.map((item) => {
            const checked = Boolean(permissions[item.key]);
            return (
              <label
                key={item.key}
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors ${
                  disabled ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'
                } ${
                  checked
                    ? 'border-[#B7DFC9] bg-white'
                    : 'border-[#ECEFF3] bg-white/70'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={checked}
                  onChange={(e) => onToggle(item.key, e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#0E7A46]"
                />
                <span className="min-w-0">
                  <span className="block font-semibold text-[#111418]">{item.label}</span>
                  <span className="block text-[10.5px] text-[#6E7785]">{item.hint}</span>
                </span>
              </label>
            );
          })}
          <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-[#DCE0E6] bg-white/60 px-3 py-2 opacity-70">
            <input
              type="checkbox"
              disabled
              checked={false}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span className="min-w-0">
              <span className="block font-semibold text-[#525B67]">
                Usuários e Permissões (Somente ADM)
              </span>
              <span className="block text-[10.5px] text-[#6E7785]">
                Exclusivo do perfil Administrador
              </span>
            </span>
          </div>
        </div>
      </div>

      <div>
        <p className="mb-2 text-[11px] font-semibold text-[#525B67] uppercase">
          Restrições de ação e dados sensíveis
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {ACTION_PERMISSION_FIELDS.map((item) => {
            const checked = Boolean(permissions[item.key]);
            return (
              <label
                key={item.key}
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors ${
                  disabled ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'
                } ${
                  checked
                    ? 'border-[#EBD2B0] bg-[#FBF4EB]/40'
                    : 'border-[#ECEFF3] bg-white/70'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={checked}
                  onChange={(e) => onToggle(item.key, e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#9A5B13]"
                />
                <span className="min-w-0">
                  <span className="block font-semibold text-[#111418]">{item.label}</span>
                  <span className="block text-[10.5px] text-[#6E7785]">{item.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}
