import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  type CmsAdminOverview,
  type CmsBanner,
  type CmsGalleryItem,
  type CmsMenuItem,
  type CmsPage,
  type CmsPageSection,
  type CmsService,
  type CmsSolicitacao,
  type CmsTestimonial,
  convertCmsSolicitacao,
  deleteCmsBanner,
  deleteCmsGalleryCategory,
  deleteCmsGalleryItem,
  deleteCmsMenu,
  deleteCmsPage,
  deleteCmsTestimonial,
  deleteOrArchiveCmsService,
  duplicateCmsPage,
  fetchCmsAdminOverview,
  fetchCmsSolicitacoes,
  publishCmsSite,
  reorderCmsMenus,
  restoreCmsPublication,
  saveCmsBanner,
  saveCmsGalleryCategory,
  saveCmsGalleryItem,
  saveCmsMenu,
  saveCmsPage,
  saveCmsPageSections,
  saveCmsService,
  saveCmsSettings,
  saveCmsTestimonial,
  unpublishCmsSite,
  updateCmsSolicitacaoStatus,
  uploadCmsImageFile,
} from '../utils/cmsApi';
import { SitePublicView } from './SitePublicView';
import {
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  Facebook,
  FilePlus2,
  FileText,
  Globe,
  GripVertical,
  History,
  Image as ImageIcon,
  Inbox,
  Instagram,
  LayoutGrid,
  ListTree,
  MessageSquareQuote,
  Monitor,
  Palette,
  Phone,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Settings2,
  Smartphone,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Wrench,
  X,
  Youtube,
} from 'lucide-react';

type CmsSubmenuId =
  | 'visao-geral'
  | 'configuracoes-gerais'
  | 'menus'
  | 'paginas'
  | 'banners'
  | 'servicos'
  | 'sobre'
  | 'galeria'
  | 'depoimentos'
  | 'contatos'
  | 'solicitacoes'
  | 'seo'
  | 'publicacao';

interface AdminSiteCmsViewProps {
  canCreateEdit: boolean;
  studioLogoFallback?: string;
  onNotify: (message: string, isError?: boolean) => void;
  onDataChanged?: () => void;
  onNavigateView?: (view: 'clientes' | 'agendamentos' | 'editor') => void;
}

const SUBMENUS: Array<{ id: CmsSubmenuId; label: string; icon: typeof Globe }> = [
  { id: 'visao-geral', label: '1. Visão geral do site', icon: LayoutGrid },
  { id: 'configuracoes-gerais', label: '2. Configurações gerais', icon: Palette },
  { id: 'menus', label: '3. Gerenciar menus', icon: ListTree },
  { id: 'paginas', label: '4. Gerenciar páginas', icon: FileText },
  { id: 'banners', label: '5. Banners e destaques', icon: Sparkles },
  { id: 'servicos', label: '6. Serviços e preços', icon: Wrench },
  { id: 'sobre', label: '7. Sobre a empresa', icon: Building2 },
  { id: 'galeria', label: '8. Galeria de imagens', icon: ImageIcon },
  { id: 'depoimentos', label: '9. Depoimentos', icon: MessageSquareQuote },
  { id: 'contatos', label: '10. Contatos', icon: Phone },
  { id: 'solicitacoes', label: '11. Orçamentos e solicitações', icon: Inbox },
  { id: 'seo', label: '12. SEO', icon: Search },
  { id: 'publicacao', label: '13. Publicação do site', icon: Rocket },
];

const SECTION_TYPE_LABELS: Record<CmsPageSection['tipo'], string> = {
  banners: 'Carrossel de Banners',
  servicos: 'Catálogo de Serviços e Preços',
  sobre: 'Bloco Institucional (Sobre)',
  galeria: 'Galeria de Fotos & Antes/Depois',
  depoimentos: 'Depoimentos de Clientes',
  contato: 'Contatos, Horários e Mapa',
  orcamento: 'Formulário de Orçamento / Agendamento',
  texto_imagem: 'Texto + Imagem Personalizada',
  cta: 'Chamada para Ação (CTA)',
};

const FONT_OPTIONS = [
  'Plus Jakarta Sans',
  'DM Sans',
  'Outfit',
  'Inter',
  'Montserrat',
  'Playfair Display',
];

function formatBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function AdminSiteCmsView({
  canCreateEdit,
  studioLogoFallback,
  onNotify,
  onDataChanged,
  onNavigateView,
}: AdminSiteCmsViewProps) {
  const [activeTab, setActiveTab] = useState<CmsSubmenuId>('visao-geral');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [data, setData] = useState<CmsAdminOverview | null>(null);
  const [solicitacoes, setSolicitacoes] = useState<CmsSolicitacao[]>([]);
  const [solStatusFilter, setSolStatusFilter] = useState('todas');

  // Preview Modal / Embedded Viewport
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewSlug, setPreviewSlug] = useState<string>('');

  // Editable Form States for Settings / Visual / Sobre / SEO / Contact
  const [settingsDraft, setSettingsDraft] = useState<CmsAdminOverview['settings'] | null>(null);
  const [contactDraft, setContactDraft] = useState<CmsAdminOverview['contact'] | null>(null);

  // Menu form state
  const [editingMenu, setEditingMenu] = useState<Partial<CmsMenuItem> | null>(null);

  // Page & Section Editor state
  const [selectedPageId, setSelectedPageId] = useState<number | null>(null);
  const [pageForm, setPageForm] = useState<Partial<CmsPage> | null>(null);
  const [sectionsDraft, setSectionsDraft] = useState<CmsPageSection[]>([]);
  const [dragSectionIdx, setDragSectionIdx] = useState<number | null>(null);

  // Banner form state
  const [editingBanner, setEditingBanner] = useState<Partial<CmsBanner> | null>(null);

  // Service form state
  const [serviceSearch, setServiceSearch] = useState('');
  const [serviceHighlightFilter, setServiceHighlightFilter] = useState<'todos' | 'destaque' | 'pacotes'>('todos');
  const [editingService, setEditingService] = useState<Partial<CmsService> | null>(null);

  // Gallery state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingGallery, setEditingGallery] = useState<Partial<CmsGalleryItem> | null>(null);
  const [multiUploadCategory, setMultiUploadCategory] = useState<string>('');

  // Testimonial state
  const [editingTestimonial, setEditingTestimonial] = useState<Partial<CmsTestimonial> | null>(null);

  // Publish notes
  const [publishNotes, setPublishNotes] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [overview, sols] = await Promise.all([
        fetchCmsAdminOverview(),
        fetchCmsSolicitacoes('todas'),
      ]);
      setData(overview);
      setSettingsDraft(overview.settings);
      setContactDraft(overview.contact);
      setSolicitacoes(sols);

      if (overview.pages.length > 0) {
        const target =
          overview.pages.find((p) => p.id === selectedPageId) ??
          overview.pages.find((p) => p.is_home) ??
          overview.pages[0];
        setSelectedPageId(target.id);
        setPageForm(target);
        setSectionsDraft(target.sections);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar CMS do site.', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify, selectedPageId]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncPageSelection = (pages: CmsPage[], targetId?: number) => {
    if (pages.length === 0) return;
    const chosen = pages.find((p) => p.id === (targetId ?? selectedPageId)) ?? pages[0];
    setSelectedPageId(chosen.id);
    setPageForm(chosen);
    setSectionsDraft(chosen.sections);
  };

  const handleUploadImage = async (
    fieldKey: string,
    file: File | undefined,
    onDone: (url: string) => void
  ) => {
    if (!file || !canCreateEdit) return;
    setUploadingField(fieldKey);
    try {
      const { url } = await uploadCmsImageFile(file);
      onDone(url);
      onNotify('Imagem enviada com sucesso');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao enviar imagem.', true);
    } finally {
      setUploadingField(null);
    }
  };

  const handleSaveSettingsAndContact = async (includeContact = false) => {
    if (!settingsDraft || !canCreateEdit) return;
    setSaving(true);
    try {
      const res = await saveCmsSettings({
        ...settingsDraft,
        ...(includeContact && contactDraft ? { contact: contactDraft } : {}),
      });
      setSettingsDraft(res.settings);
      setContactDraft(res.contact);
      setData((prev) =>
        prev
          ? { ...prev, settings: res.settings, contact: res.contact, publication: res.publication }
          : prev
      );
      onDataChanged?.();
      onNotify('Alterações salvas no rascunho. Publique para atualizar o site público.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar configurações.', true);
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!canCreateEdit) return;
    setSaving(true);
    try {
      const res = await publishCmsSite(publishNotes);
      setPublishNotes('');
      setData((prev) => (prev ? { ...prev, publication: res.publication } : prev));
      onNotify('Site publicado! Todas as alterações já estão no ar.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao publicar site.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleUnpublish = async () => {
    if (!canCreateEdit) return;
    setSaving(true);
    try {
      const res = await unpublishCmsSite();
      setData((prev) => (prev ? { ...prev, publication: res.publication } : prev));
      onNotify('Site despublicado. Visitantes verão o aviso de manutenção.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao despublicar.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreVersion = async (pubId: number) => {
    if (!canCreateEdit) return;
    setSaving(true);
    try {
      await restoreCmsPublication(pubId);
      await loadAll();
      onNotify('Versão anterior restaurada e publicada com sucesso.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao restaurar versão.', true);
    } finally {
      setSaving(false);
    }
  };

  /* ========================= MENU HANDLERS ========================= */
  const handleMoveMenu = async (idx: number, dir: -1 | 1) => {
    if (!data || !canCreateEdit) return;
    const list = [...data.menus];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const [moved] = list.splice(idx, 1);
    list.splice(targetIdx, 0, moved);
    try {
      const res = await reorderCmsMenus(list.map((m) => m.id));
      setData((prev) =>
        prev ? { ...prev, menus: res.menus, publication: res.publication } : prev
      );
      onNotify('Ordem do menu atualizada');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao reordenar menu.', true);
    }
  };

  const handleSaveMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMenu || !canCreateEdit) return;
    setSaving(true);
    try {
      const res = await saveCmsMenu(editingMenu, editingMenu.id);
      setData((prev) =>
        prev ? { ...prev, menus: res.menus, publication: res.publication } : prev
      );
      setEditingMenu(null);
      onNotify('Item de menu salvo');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar menu.', true);
    } finally {
      setSaving(false);
    }
  };

  /* ========================= PAGE & SECTION HANDLERS ========================= */
  const handleSelectPage = (p: CmsPage) => {
    setSelectedPageId(p.id);
    setPageForm(p);
    setSectionsDraft(p.sections);
  };

  const handleSavePage = async (overrideStatus?: CmsPage['status']) => {
    if (!pageForm || !canCreateEdit) return;
    setSaving(true);
    try {
      const payload = {
        ...pageForm,
        status: overrideStatus ?? pageForm.status ?? 'rascunho',
        sections: sectionsDraft,
      };
      const res = await saveCmsPage(payload, pageForm.id);
      setData((prev) =>
        prev
          ? { ...prev, pages: res.pages, menus: res.menus, publication: res.publication }
          : prev
      );
      const saved =
        res.pages.find((p) => p.id === pageForm.id) ?? res.pages[res.pages.length - 1];
      if (saved) syncPageSelection(res.pages, saved.id);
      onNotify('Página e seções salvas');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar página.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleReorderSections = async (nextList: CmsPageSection[]) => {
    setSectionsDraft(nextList);
    if (!selectedPageId || !canCreateEdit) return;
    try {
      const res = await saveCmsPageSections(selectedPageId, nextList);
      setData((prev) =>
        prev ? { ...prev, pages: res.pages, publication: res.publication } : prev
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao reordenar seções.', true);
    }
  };

  const handleLookupCep = async () => {
    const cep = contactDraft?.cep.replace(/\D/g, '') ?? '';
    if (cep.length !== 8) {
      onNotify('Informe um CEP com 8 dígitos.', true);
      return;
    }
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const json = (await r.json()) as {
        erro?: boolean;
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };
      if (json.erro) throw new Error('CEP não encontrado.');
      setContactDraft((prev) =>
        prev
          ? {
              ...prev,
              rua: json.logradouro || prev.rua,
              bairro: json.bairro || prev.bairro,
              cidade: json.localidade || prev.cidade,
              uf: json.uf || prev.uf,
            }
          : prev
      );
      onNotify('Endereço preenchido via CEP');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao consultar CEP.', true);
    }
  };

  /* ========================= LIVE PREVIEW DRAFT PAYLOAD ========================= */
  const livePreviewPayload = useMemo(() => {
    if (!data || !settingsDraft || !contactDraft) return null;
    return {
      settings: settingsDraft,
      contact: contactDraft,
      menus: data.menus.filter((m) => m.ativo),
      pages: data.pages
        .map((p) =>
          p.id === selectedPageId && pageForm
            ? {
                ...(p as CmsPage),
                ...(pageForm as CmsPage),
                sections: sectionsDraft.filter((s) => s.ativo),
              }
            : { ...p, sections: p.sections.filter((s) => s.ativo) }
        )
        .filter((p) => p.id === selectedPageId || p.status === 'publicado'),
      banners: data.banners.filter((b) => b.ativo),
      services: data.services.filter((s) => s.ativo && s.exibir_no_site),
      galleryCategories: data.galleryCategories.filter((c) => c.ativo),
      gallery: data.gallery.filter((g) => g.publicado),
      testimonials: data.testimonials.filter((t) => t.ativo),
    };
  }, [data, settingsDraft, contactDraft, selectedPageId, pageForm, sectionsDraft]);

  if (loading || !data || !settingsDraft || !contactDraft) {
    return (
      <div className="rounded-xl border border-[#E3E6EC] bg-white p-10 text-center text-sm text-[#525B67]">
        Carregando Gerenciador do Site...
      </div>
    );
  }

  const pub = data.publication;
  const openPreview = (mode: 'desktop' | 'mobile', slug?: string) => {
    setPreviewViewport(mode);
    setPreviewSlug(slug ?? '');
    setPreviewOpen(true);
  };

  const isPackageService = (s: CmsService) =>
    /pacote|combo/i.test(`${s.nome} ${s.categoria} ${s.tags}`);

  const featuredServicesCount = data.services.filter((s) => s.destaque).length;
  const packageServicesCount = data.services.filter(isPackageService).length;

  const filteredServices = data.services.filter((s) => {
    if (serviceHighlightFilter === 'destaque' && !s.destaque) return false;
    if (serviceHighlightFilter === 'pacotes' && !isPackageService(s)) return false;
    const q = serviceSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.nome.toLowerCase().includes(q) ||
      s.categoria.toLowerCase().includes(q) ||
      s.descricao.toLowerCase().includes(q)
    );
  });

  const filteredSolicitacoes = solicitacoes.filter(
    (s) => solStatusFilter === 'todas' || s.status === solStatusFilter
  );

  return (
    <div className="w-full max-w-full space-y-4 overflow-x-clip sm:space-y-5">
      {/* Top CMS Status Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-white px-4 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="font-display text-xl font-bold tracking-tight text-[#111418] sm:text-2xl">
              Gerenciador do Site
            </h1>
            <span className="text-xs font-medium text-[#6E7785]">
              {pub.sitePublicado ? 'Site Online' : 'Despublicado'}
              {pub.lastPublishedVersion ? ` · v${pub.lastPublishedVersion}` : ''}
              {pub.hasPendingChanges ? ' · Pendente' : ' · Sincronizado'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#525B67] sm:text-sm">
            Gerencie páginas, menus, serviços, galeria, contatos e solicitações públicas.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => openPreview('desktop')}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
          >
            <Monitor className="h-3.5 w-3.5 shrink-0" />
            <span>Pré-visualizar</span>
          </button>
          <button
            type="button"
            onClick={() => openPreview('mobile')}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
          >
            <Smartphone className="h-3.5 w-3.5 shrink-0" />
            <span>Celular</span>
          </button>
          {canCreateEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handlePublish()}
              className="col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932] disabled:opacity-60 sm:col-span-1"
            >
              <Rocket className="h-3.5 w-3.5 shrink-0" />
              <span>{saving ? 'Publicando...' : 'Publicar Site'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile / App Compact Submenu Navigation (Selector + Horizontal Scroll Strip) */}
      <div className="space-y-2 rounded-xl border border-[#E3E6EC] bg-white p-3 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="cms-mobile-section" className="text-[11px] font-bold uppercase text-[#6E7785]">
            Seção do Site
          </label>
          {data.solicitacoesStats.novas > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('solicitacoes')}
              className="rounded bg-[#9A5B13] px-2 py-0.5 text-[10px] font-bold text-white"
            >
              {data.solicitacoesStats.novas} nova(s)
            </button>
          )}
        </div>
        <select
          id="cms-mobile-section"
          value={activeTab}
          onChange={(e) => setActiveTab(e.target.value as CmsSubmenuId)}
          className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418]"
        >
          {SUBMENUS.map((sub) => (
            <option key={sub.id} value={sub.id}>
              {sub.label}
              {sub.id === 'solicitacoes' && data.solicitacoesStats.novas > 0
                ? ` (${data.solicitacoesStats.novas})`
                : ''}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5">
          {SUBMENUS.map((sub) => {
            const Icon = sub.icon;
            const active = activeTab === sub.id;
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => setActiveTab(sub.id)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[#9A5B13] bg-[#FBF4EB] text-[#9A5B13]'
                    : 'border-[#E3E6EC] bg-[#FAFBFD] text-[#525B67]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{sub.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: 13 Submenus on Left (Desktop) + Content Workspace on Right */}
      <div className="grid gap-5 lg:grid-cols-12">
        <aside className="hidden lg:col-span-3 lg:block">
          <nav
            aria-label="Submenus do Gerenciador do Site"
            className="rounded-xl border border-[#E3E6EC] bg-white p-2"
          >
            <div className="space-y-0.5">
              {SUBMENUS.map((sub) => {
                const Icon = sub.icon;
                const active = activeTab === sub.id;
                const badgeCount =
                  sub.id === 'solicitacoes' && data.solicitacoesStats.novas > 0
                    ? data.solicitacoesStats.novas
                    : undefined;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActiveTab(sub.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#FBF4EB] text-[#9A5B13]'
                        : 'text-[#525B67] hover:bg-[#FAFBFD] hover:text-[#111418]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{sub.label}</span>
                    </span>
                    {badgeCount !== undefined && (
                      <span className="ml-2 rounded bg-[#9A5B13] px-1.5 py-0.5 font-mono text-[10px] text-white tabular-nums">
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        </aside>

        <div className="min-w-0 space-y-5 lg:col-span-9">
          {/* 1. VISÃO GERAL */}
          {activeTab === 'visao-geral' && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: 'Páginas Ativas',
                    value: `${data.pages.filter((p) => p.status === 'publicado').length} / ${data.pages.length}`,
                    sub: 'Páginas no site',
                    action: () => setActiveTab('paginas'),
                  },
                  {
                    label: 'Serviços no Site',
                    value: `${data.services.filter((s) => s.ativo && s.exibir_no_site).length}`,
                    sub: 'Integrados ao banco SQL',
                    action: () => setActiveTab('servicos'),
                  },
                  {
                    label: 'Solicitações Novas',
                    value: `${data.solicitacoesStats.novas}`,
                    sub: `${data.solicitacoesStats.total} recebidas no total`,
                    action: () => setActiveTab('solicitacoes'),
                  },
                  {
                    label: 'Fotos na Galeria',
                    value: `${data.gallery.filter((g) => g.publicado).length}`,
                    sub: `${data.banners.filter((b) => b.ativo).length} banners ativos`,
                    action: () => setActiveTab('galeria'),
                  },
                ].map((kpi, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={kpi.action}
                    className="rounded-xl border border-[#E3E6EC] bg-white p-4 text-left transition-colors hover:border-[#9A5B13]"
                  >
                    <p className="text-xs font-medium text-[#6E7785]">{kpi.label}</p>
                    <p className="mt-1 font-display text-2xl font-extrabold text-[#111418] tabular-nums">
                      {kpi.value}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#525B67]">{kpi.sub}</p>
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
                <h2 className="font-display text-base font-bold text-[#111418]">
                  Status de Publicação & Acesso Rápido
                </h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-4 text-xs">
                    <p className="font-bold text-[#111418]">
                      {pub.hasPendingChanges
                        ? 'Você possui alterações de rascunho ainda não publicadas'
                        : 'O site público está 100% atualizado'}
                    </p>
                    <p className="mt-1 text-[#525B67]">
                      Última publicação:{' '}
                      {pub.lastPublishedAt ? `${pub.lastPublishedAt} por ${pub.lastPublishedBy}` : 'Ainda não publicado'}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('publicacao')}
                        className="rounded-lg border border-[#DCE0E6] bg-white px-3 py-1.5 font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                      >
                        Abrir Painel de Publicação
                      </button>
                      <button
                        type="button"
                        onClick={() => window.open('/', '_self')}
                        className="rounded-lg bg-[#111418] px-3 py-1.5 font-semibold text-white"
                      >
                        Visitar Site Público
                      </button>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-4 text-xs">
                    <p className="font-bold text-[#111418]">Integração com Área do Cliente</p>
                    <p className="mt-1 text-[#525B67]">
                      O botão principal do site direciona para o portal oficial de clientes com o mesmo login e banco SQL do sistema.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('menus')}
                        className="rounded-lg border border-[#DCE0E6] bg-white px-3 py-1.5 font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                      >
                        Configurar Menus
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('contatos')}
                        className="rounded-lg border border-[#DCE0E6] bg-white px-3 py-1.5 font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                      >
                        Atualizar Contatos
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. CONFIGURAÇÕES GERAIS (VISUAIS) */}
          {activeTab === 'configuracoes-gerais' && (
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#111418]">
                    Configurações Visuais e Layout
                  </h2>
                  <p className="text-xs text-[#525B67]">
                    Personalize identidade visual, cores, tipografia, cabeçalho, rodapé e espaçamento.
                  </p>
                </div>
                {canCreateEdit && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveSettingsAndContact(false)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white hover:bg-[#232932]"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Salvar Aparência</span>
                  </button>
                )}
              </div>

              <div className="mt-5 grid gap-5 sm:grid-cols-2">
                {/* Logo & Favicon Uploads */}
                <div className="space-y-2 rounded-lg border border-[#ECEFF3] p-4">
                  <label className="block text-xs font-bold text-[#111418]">Logotipo do Site</label>
                  <div className="flex items-center gap-3">
                    <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg border border-[#DCE0E6] bg-[#FAFBFD]">
                      {settingsDraft.logo_url || studioLogoFallback ? (
                        <img
                          src={settingsDraft.logo_url || studioLogoFallback}
                          alt="Logo preview"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <ImageIcon className="h-5 w-5 text-[#6E7785]" />
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold hover:bg-[#FAFBFD]">
                        <Upload className="h-3.5 w-3.5" />
                        <span>{uploadingField === 'logo' ? 'Enviando...' : 'Enviar Logo'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) =>
                            void handleUploadImage('logo', e.target.files?.[0], (url) =>
                              setSettingsDraft((p) => (p ? { ...p, logo_url: url } : p))
                            )
                          }
                        />
                      </label>
                      {settingsDraft.logo_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setSettingsDraft((p) => (p ? { ...p, logo_url: '' } : p))
                          }
                          className="h-8 rounded-lg border border-[#DCE0E6] px-2.5 text-xs text-[#B42318]"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border border-[#ECEFF3] p-4">
                  <label className="block text-xs font-bold text-[#111418]">Favicon do Navegador</label>
                  <div className="flex items-center gap-3">
                    <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-lg border border-[#DCE0E6] bg-[#FAFBFD]">
                      {settingsDraft.favicon_url ? (
                        <img
                          src={settingsDraft.favicon_url}
                          alt="Favicon preview"
                          className="h-8 w-8 object-contain"
                        />
                      ) : (
                        <Globe className="h-5 w-5 text-[#6E7785]" />
                      )}
                    </div>
                    <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold hover:bg-[#FAFBFD]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingField === 'favicon' ? 'Enviando...' : 'Enviar Favicon'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) =>
                          void handleUploadImage('favicon', e.target.files?.[0], (url) =>
                            setSettingsDraft((p) => (p ? { ...p, favicon_url: url } : p))
                          )
                        }
                      />
                    </label>
                  </div>
                </div>

                {/* Colors */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Cor Principal</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={settingsDraft.cor_primaria}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, cor_primaria: e.target.value } : p))
                      }
                      className="h-10 w-12 cursor-pointer rounded border border-[#DCE0E6]"
                    />
                    <input
                      type="text"
                      value={settingsDraft.cor_primaria}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, cor_primaria: e.target.value } : p))
                      }
                      className="h-10 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Cor Secundária / Destaque</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={settingsDraft.cor_secundaria}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, cor_secundaria: e.target.value } : p))
                      }
                      className="h-10 w-12 shrink-0 cursor-pointer rounded border border-[#DCE0E6]"
                    />
                    <input
                      type="text"
                      value={settingsDraft.cor_secundaria}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, cor_secundaria: e.target.value } : p))
                      }
                      className="h-10 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Cor de Fundo Geral</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={settingsDraft.cor_fundo}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, cor_fundo: e.target.value } : p))
                      }
                      className="h-10 w-12 shrink-0 cursor-pointer rounded border border-[#DCE0E6]"
                    />
                    <input
                      type="text"
                      value={settingsDraft.cor_fundo}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, cor_fundo: e.target.value } : p))
                      }
                      className="h-10 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Imagem de Fundo (opcional)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={settingsDraft.imagem_fundo_url}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, imagem_fundo_url: e.target.value } : p))
                      }
                      placeholder="URL ou envie um arquivo"
                      className="h-10 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs"
                    />
                    <label className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold">
                      <Upload className="h-3.5 w-3.5" />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) =>
                          void handleUploadImage('bg', e.target.files?.[0], (url) =>
                            setSettingsDraft((p) => (p ? { ...p, imagem_fundo_url: url } : p))
                          )
                        }
                      />
                    </label>
                  </div>
                </div>

                {/* Typography & Layout Controls */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Fonte dos Títulos</label>
                  <select
                    value={settingsDraft.tipografia_titulo}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, tipografia_titulo: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  >
                    {FONT_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Fonte dos Textos</label>
                  <select
                    value={settingsDraft.tipografia_texto}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, tipografia_texto: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  >
                    {FONT_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Estilo dos Botões</label>
                  <select
                    value={settingsDraft.estilo_botao}
                    onChange={(e) =>
                      setSettingsDraft((p) =>
                        p
                          ? {
                              ...p,
                              estilo_botao: e.target.value as
                                | 'rounded-lg'
                                | 'rounded-none'
                                | 'rounded-full',
                            }
                          : p
                      )
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  >
                    <option value="rounded-lg">Cantos arredondados</option>
                    <option value="rounded-none">Reto / Geométrico</option>
                    <option value="rounded-full">Pílula completo</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Estilo do Cabeçalho</label>
                  <select
                    value={settingsDraft.layout_cabecalho}
                    onChange={(e) =>
                      setSettingsDraft((p) =>
                        p
                          ? {
                              ...p,
                              layout_cabecalho: e.target.value as 'clean' | 'dark' | 'transparent',
                            }
                          : p
                      )
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  >
                    <option value="clean">Claro sólido</option>
                    <option value="dark">Escuro institucional</option>
                    <option value="transparent">Translúcido</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Layout do Rodapé</label>
                  <select
                    value={settingsDraft.layout_rodape}
                    onChange={(e) =>
                      setSettingsDraft((p) =>
                        p
                          ? { ...p, layout_rodape: e.target.value as 'completo' | 'minimal' }
                          : p
                      )
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  >
                    <option value="completo">Completo (colunas + links + endereço)</option>
                    <option value="minimal">Compacto (linha institucional)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Espaçamento das Seções</label>
                  <select
                    value={settingsDraft.espacamento_secoes}
                    onChange={(e) =>
                      setSettingsDraft((p) =>
                        p
                          ? {
                              ...p,
                              espacamento_secoes: e.target.value as
                                | 'compacto'
                                | 'equilibrado'
                                | 'amplo',
                            }
                          : p
                      )
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  >
                    <option value="compacto">Compacto</option>
                    <option value="equilibrado">Equilibrado</option>
                    <option value="amplo">Amplo</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Botão Principal do Topo</label>
                  <input
                    type="text"
                    value={settingsDraft.texto_cta_header}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, texto_cta_header: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111418]">Link do Botão do Topo</label>
                  <input
                    type="text"
                    value={settingsDraft.link_cta_header}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, link_cta_header: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-3 border-t border-[#ECEFF3] pt-4 text-xs sm:flex-row sm:flex-wrap sm:gap-6">
                <label className="inline-flex items-center gap-2 font-medium text-[#111418]">
                  <input
                    type="checkbox"
                    checked={settingsDraft.exibir_busca_servicos}
                    onChange={(e) =>
                      setSettingsDraft((p) =>
                        p ? { ...p, exibir_busca_servicos: e.target.checked } : p
                      )
                    }
                  />
                  <span>Exibir barra de busca no catálogo de serviços</span>
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-[#111418]">
                  <input
                    type="checkbox"
                    checked={settingsDraft.exibir_precos_site !== false}
                    onChange={(e) =>
                      setSettingsDraft((p) =>
                        p ? { ...p, exibir_precos_site: e.target.checked } : p
                      )
                    }
                  />
                  <span>Exibir preços dos serviços no site (desmarque para ocultar todos)</span>
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-[#111418]">
                  <input
                    type="checkbox"
                    checked={settingsDraft.exibir_destaques_servicos !== false}
                    onChange={(e) =>
                      setSettingsDraft((p) =>
                        p ? { ...p, exibir_destaques_servicos: e.target.checked } : p
                      )
                    }
                  />
                  <span>Destacar serviços e pacotes marcados no site</span>
                </label>
              </div>
            </div>
          )}

          {/* 3. GERENCIAR MENUS */}
          {activeTab === 'menus' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111418]">
                      Menus e Submenus do Site
                    </h2>
                    <p className="text-xs text-[#525B67]">
                      Crie links para páginas internas, URLs externas, submenus e Área do Cliente.
                    </p>
                  </div>
                  {canCreateEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingMenu({
                          label: '',
                          tipo: 'pagina',
                          page_id: data.pages[0]?.id ?? null,
                          url: '',
                          target: '_self',
                          parent_id: null,
                          ativo: true,
                        })
                      }
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Novo Menu</span>
                    </button>
                  )}
                </div>

                <div className="mt-4 divide-y divide-[#ECEFF3]">
                  {data.menus.map((m, idx) => {
                    const parentLabel = m.parent_id
                      ? data.menus.find((x) => x.id === m.parent_id)?.label
                      : null;
                    return (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            {parentLabel && (
                              <span className="rounded bg-[#F2F4F7] px-2 py-0.5 text-[10px] font-semibold text-[#525B67]">
                                Submenu de {parentLabel}
                              </span>
                            )}
                            <span className="font-display text-sm font-bold text-[#111418]">
                              {m.label}
                            </span>
                            {!m.ativo && (
                              <span className="text-[11px] font-semibold text-[#B42318]">
                                (Inativo)
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#6E7785]">
                            {m.tipo === 'pagina'
                              ? `Página: /${m.page_slug || ''}`
                              : m.tipo === 'portal_cliente'
                                ? 'Portal Área do Cliente (/?area=cliente)'
                                : `Link: ${m.url}`}{' '}
                            · {m.target === '_blank' ? 'Nova aba' : 'Mesma aba'}
                          </p>
                        </div>

                        {canCreateEdit && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleMoveMenu(idx, -1)}
                              aria-label="Mover para cima"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE0E6] text-[#525B67] hover:bg-[#FAFBFD] disabled:opacity-40"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === data.menus.length - 1}
                              onClick={() => void handleMoveMenu(idx, 1)}
                              aria-label="Mover para baixo"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE0E6] text-[#525B67] hover:bg-[#FAFBFD] disabled:opacity-40"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await saveCmsMenu({ ...m, ativo: !m.ativo }, m.id);
                                setData((prev) =>
                                  prev
                                    ? { ...prev, menus: res.menus, publication: res.publication }
                                    : prev
                                );
                              }}
                              className="h-8 rounded-lg border border-[#DCE0E6] px-2.5 text-xs font-semibold"
                            >
                              {m.ativo ? 'Desativar' : 'Ativar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMenu(m)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE0E6] px-2.5 text-xs font-semibold"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await deleteCmsMenu(m.id);
                                setData((prev) =>
                                  prev
                                    ? { ...prev, menus: res.menus, publication: res.publication }
                                    : prev
                                );
                                onNotify('Menu removido');
                              }}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#F8C2C2] text-[#B42318] hover:bg-[#FEE2E2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {editingMenu && (
                <form
                  onSubmit={(e) => void handleSaveMenu(e)}
                  className="rounded-xl border border-[#9A5B13] bg-white p-6"
                >
                  <h3 className="font-display text-sm font-bold text-[#111418]">
                    {editingMenu.id ? 'Editar Item de Menu' : 'Novo Item de Menu'}
                  </h3>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Nome exibido no menu *</label>
                      <input
                        type="text"
                        required
                        value={editingMenu.label ?? ''}
                        onChange={(e) => setEditingMenu((p) => ({ ...p, label: e.target.value }))}
                        placeholder="Ex.: A EMPRESA"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Tipo de Destino</label>
                      <select
                        value={editingMenu.tipo ?? 'pagina'}
                        onChange={(e) =>
                          setEditingMenu((p) => ({
                            ...p,
                            tipo: e.target.value as CmsMenuItem['tipo'],
                          }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      >
                        <option value="pagina">Vincular a Página do CMS</option>
                        <option value="externo">Link Externo (HTTPS)</option>
                        <option value="ancora">Âncora / Caminho Interno</option>
                        <option value="portal_cliente">Área do Cliente</option>
                      </select>
                    </div>

                    {editingMenu.tipo === 'pagina' && (
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Página de Destino</label>
                        <select
                          value={editingMenu.page_id ?? ''}
                          onChange={(e) =>
                            setEditingMenu((p) => ({
                              ...p,
                              page_id: Number(e.target.value) || null,
                            }))
                          }
                          className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                        >
                          {data.pages.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.titulo} (/{p.slug})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {(editingMenu.tipo === 'externo' || editingMenu.tipo === 'ancora') && (
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Endereço / URL</label>
                        <input
                          type="text"
                          required
                          value={editingMenu.url ?? ''}
                          onChange={(e) => setEditingMenu((p) => ({ ...p, url: e.target.value }))}
                          placeholder={
                            editingMenu.tipo === 'ancora' ? '#servicos' : 'https://...'
                          }
                          className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Menu Pai (Submenu opcional)</label>
                      <select
                        value={editingMenu.parent_id ?? ''}
                        onChange={(e) =>
                          setEditingMenu((p) => ({
                            ...p,
                            parent_id: e.target.value ? Number(e.target.value) : null,
                          }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      >
                        <option value="">Menu principal (nível 1)</option>
                        {data.menus
                          .filter((x) => !x.parent_id && x.id !== editingMenu.id)
                          .map((x) => (
                            <option key={x.id} value={x.id}>
                              Dentro de: {x.label}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Abertura do Link</label>
                      <select
                        value={editingMenu.target ?? '_self'}
                        onChange={(e) =>
                          setEditingMenu((p) => ({
                            ...p,
                            target: e.target.value as '_self' | '_blank',
                          }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      >
                        <option value="_self">Mesma aba</option>
                        <option value="_blank">Nova aba</option>
                      </select>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingMenu(null)}
                      className="h-9 rounded-lg border border-[#DCE0E6] px-4 text-xs font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                    >
                      Salvar Menu
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 4. GERENCIAR PÁGINAS & EDITOR VISUAL DE SEÇÕES (DRAG-AND-DROP) */}
          {activeTab === 'paginas' && (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="min-w-0 space-y-3 lg:col-span-4">
                <div className="rounded-xl border border-[#E3E6EC] bg-white p-4">
                  <div className="flex items-center justify-between gap-2 border-b border-[#ECEFF3] pb-3">
                    <h2 className="font-display text-sm font-bold text-[#111418]">Páginas</h2>
                    {canCreateEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPageId(null);
                          setPageForm({
                            titulo: 'Nova Página',
                            slug: `pagina-${data.pages.length + 1}`,
                            subtitulo: '',
                            status: 'rascunho',
                            seo_title: '',
                            seo_description: '',
                            is_home: false,
                          });
                          setSectionsDraft([
                            {
                              id: Date.now(),
                              page_id: 0,
                              tipo: 'texto_imagem',
                              titulo: 'Novo Bloco de Conteúdo',
                              subtitulo: 'SUBTÍTULO',
                              conteudo_texto: 'Edite aqui o texto institucional da nova página.',
                              imagem_url: '',
                              config_json: {},
                              ordem: 1,
                              ativo: true,
                            },
                          ]);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#111418] px-2.5 text-xs font-semibold text-white"
                      >
                        <FilePlus2 className="h-3.5 w-3.5" />
                        <span>Nova</span>
                      </button>
                    )}
                  </div>

                  {/* Mobile Compact Page Switcher */}
                  <div className="mt-3 lg:hidden">
                    <select
                      value={selectedPageId ?? ''}
                      onChange={(e) => {
                        const found = data.pages.find((p) => p.id === Number(e.target.value));
                        if (found) handleSelectPage(found);
                      }}
                      className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418]"
                    >
                      {!selectedPageId && <option value="">Nova Página (Rascunho)</option>}
                      {data.pages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.titulo} (/{p.slug}) — {p.status}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Desktop Page List */}
                  <div className="mt-3 hidden space-y-1.5 lg:block">
                    {data.pages.map((p) => {
                      const active = p.id === selectedPageId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectPage(p)}
                          className={`block w-full rounded-lg border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-[#9A5B13] bg-[#FBF4EB]'
                              : 'border-[#ECEFF3] bg-[#FAFBFD] hover:border-[#DCE0E6]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-[#111418]">
                              {p.titulo}
                            </span>
                            <span
                              className={`text-[10px] font-bold uppercase ${
                                p.status === 'publicado'
                                  ? 'text-[#0E7A46]'
                                  : p.status === 'rascunho'
                                    ? 'text-[#9A5B13]'
                                    : 'text-[#6E7785]'
                              }`}
                            >
                              {p.status}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#6E7785]">
                            /{p.slug} {p.is_home ? '· Principal' : ''} · {p.sections.length} seções
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="min-w-0 space-y-4 lg:col-span-8">
                {pageForm && (
                  <div className="rounded-xl border border-[#E3E6EC] bg-white p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEFF3] pb-4">
                      <div>
                        <h3 className="font-display text-base font-bold text-[#111418]">
                          {pageForm.id ? `Editando: ${pageForm.titulo}` : 'Criar Nova Página'}
                        </h3>
                        <p className="text-xs text-[#6E7785]">
                          Organize as seções arrastando pelas alças e clique em pré-visualizar antes de publicar.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openPreview('desktop', pageForm.slug)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-semibold"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Prévia</span>
                        </button>
                        {pageForm.id && canCreateEdit && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await duplicateCmsPage(pageForm.id!);
                              setData((prev) =>
                                prev
                                  ? { ...prev, pages: res.pages, publication: res.publication }
                                  : prev
                              );
                              syncPageSelection(res.pages, res.pages[res.pages.length - 1]?.id);
                              onNotify('Página duplicada como rascunho');
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-semibold"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>Duplicar</span>
                          </button>
                        )}
                        {pageForm.id && !pageForm.is_home && canCreateEdit && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await deleteCmsPage(pageForm.id!);
                              setData((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      pages: res.pages,
                                      menus: res.menus,
                                      publication: res.publication,
                                    }
                                  : prev
                              );
                              syncPageSelection(res.pages);
                              onNotify('Página excluída');
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#F8C2C2] px-2.5 text-xs font-semibold text-[#B42318]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Título da Página *</label>
                        <input
                          type="text"
                          value={pageForm.titulo ?? ''}
                          onChange={(e) => setPageForm((p) => ({ ...p, titulo: e.target.value }))}
                          className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Endereço (Slug)</label>
                        <input
                          type="text"
                          value={pageForm.slug ?? ''}
                          onChange={(e) => setPageForm((p) => ({ ...p, slug: e.target.value }))}
                          className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-xs"
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-xs font-semibold">Subtítulo / Descrição curta</label>
                        <input
                          type="text"
                          value={pageForm.subtitulo ?? ''}
                          onChange={(e) => setPageForm((p) => ({ ...p, subtitulo: e.target.value }))}
                          className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Status da Página</label>
                        <select
                          value={pageForm.status ?? 'rascunho'}
                          onChange={(e) =>
                            setPageForm((p) => ({
                              ...p,
                              status: e.target.value as CmsPage['status'],
                            }))
                          }
                          className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs"
                        >
                          <option value="publicado">Publicado</option>
                          <option value="rascunho">Rascunho</option>
                          <option value="despublicado">Despublicado</option>
                        </select>
                      </div>
                      <div className="flex items-end pb-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#111418]">
                          <input
                            type="checkbox"
                            checked={Boolean(pageForm.is_home)}
                            onChange={(e) =>
                              setPageForm((p) => ({ ...p, is_home: e.target.checked }))
                            }
                          />
                          <span>Definir como página inicial (Início)</span>
                        </label>
                      </div>
                    </div>

                    {/* Visual Section Builder (Drag-and-Drop) */}
                    <div className="mt-6 border-t border-[#ECEFF3] pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-display text-sm font-bold text-[#111418]">
                          Seções da Página (arraste para reordenar)
                        </h4>
                        {canCreateEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              setSectionsDraft((prev) => [
                                ...prev,
                                {
                                  id: Date.now(),
                                  page_id: selectedPageId ?? 0,
                                  tipo: 'texto_imagem',
                                  titulo: 'Nova Seção',
                                  subtitulo: '',
                                  conteudo_texto: '',
                                  imagem_url: '',
                                  config_json: {},
                                  ordem: prev.length + 1,
                                  ativo: true,
                                },
                              ])
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs font-semibold text-[#111418]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Adicionar Seção</span>
                          </button>
                        )}
                      </div>

                      <div className="mt-3 space-y-3">
                        {sectionsDraft.map((sec, idx) => (
                          <div
                            key={sec.id}
                            draggable={canCreateEdit}
                            onDragStart={() => setDragSectionIdx(idx)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => {
                              if (dragSectionIdx === null || dragSectionIdx === idx) return;
                              const next = [...sectionsDraft];
                              const [moved] = next.splice(dragSectionIdx, 1);
                              next.splice(idx, 0, moved);
                              setDragSectionIdx(null);
                              void handleReorderSections(next);
                            }}
                            className="rounded-xl border border-[#DCE0E6] bg-[#FAFBFD] p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <GripVertical className="hidden h-4 w-4 shrink-0 cursor-grab text-[#6E7785] sm:block" />
                                <span className="shrink-0 font-mono text-[11px] font-bold text-[#6E7785]">
                                  #{idx + 1}
                                </span>
                                <select
                                  value={sec.tipo}
                                  onChange={(e) =>
                                    setSectionsDraft((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              tipo: e.target.value as CmsPageSection['tipo'],
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  className="h-8 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-white px-2 text-xs font-semibold sm:flex-initial"
                                >
                                  {Object.entries(SECTION_TYPE_LABELS).map(([k, lbl]) => (
                                    <option key={k} value={k}>
                                      {lbl}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => {
                                    const next = [...sectionsDraft];
                                    const [m] = next.splice(idx, 1);
                                    next.splice(idx - 1, 0, m);
                                    void handleReorderSections(next);
                                  }}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#DCE0E6] bg-white disabled:opacity-40"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === sectionsDraft.length - 1}
                                  onClick={() => {
                                    const next = [...sectionsDraft];
                                    const [m] = next.splice(idx, 1);
                                    next.splice(idx + 1, 0, m);
                                    void handleReorderSections(next);
                                  }}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#DCE0E6] bg-white disabled:opacity-40"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <label className="inline-flex items-center gap-1 text-[11px] font-semibold">
                                  <input
                                    type="checkbox"
                                    checked={sec.ativo}
                                    onChange={(e) =>
                                      setSectionsDraft((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, ativo: e.target.checked } : item
                                        )
                                      )
                                    }
                                  />
                                  <span>Ativa</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSectionsDraft((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#F8C2C2] bg-white text-[#B42318]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                              <input
                                type="text"
                                value={sec.titulo}
                                onChange={(e) =>
                                  setSectionsDraft((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, titulo: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="Título da seção"
                                className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs"
                              />
                              <input
                                type="text"
                                value={sec.subtitulo}
                                onChange={(e) =>
                                  setSectionsDraft((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, subtitulo: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="Subtítulo"
                                className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs"
                              />
                              {(sec.tipo === 'texto_imagem' || sec.tipo === 'cta' || sec.tipo === 'sobre') && (
                                <>
                                  <textarea
                                    rows={2}
                                    value={sec.conteudo_texto}
                                    onChange={(e) =>
                                      setSectionsDraft((prev) =>
                                        prev.map((item, i) =>
                                          i === idx
                                            ? { ...item, conteudo_texto: e.target.value }
                                            : item
                                        )
                                      )
                                    }
                                    placeholder="Texto da seção..."
                                    className="rounded-lg border border-[#DCE0E6] bg-white p-2 text-xs sm:col-span-2"
                                  />
                                  <div className="flex items-center gap-2 sm:col-span-2">
                                    <input
                                      type="text"
                                      value={sec.imagem_url}
                                      onChange={(e) =>
                                        setSectionsDraft((prev) =>
                                          prev.map((item, i) =>
                                            i === idx ? { ...item, imagem_url: e.target.value } : item
                                          )
                                        )
                                      }
                                      placeholder="URL da imagem ou envie arquivo"
                                      className="h-8 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs"
                                    />
                                    <label className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-semibold">
                                      <Upload className="h-3.5 w-3.5" />
                                      <span>Imagem</span>
                                      <input
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp"
                                        className="hidden"
                                        onChange={(e) =>
                                          void handleUploadImage(
                                            `sec-${sec.id}`,
                                            e.target.files?.[0],
                                            (url) =>
                                              setSectionsDraft((prev) =>
                                                prev.map((item, i) =>
                                                  i === idx ? { ...item, imagem_url: url } : item
                                                )
                                              )
                                          )
                                        }
                                      />
                                    </label>
                                  </div>
                                </>
                              )}
                              {sec.tipo === 'servicos' && (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#ECEFF3] bg-white px-3 py-2 sm:col-span-2">
                                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#111418]">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(sec.config_json?.onlyFeatured)}
                                      onChange={(e) =>
                                        setSectionsDraft((prev) =>
                                          prev.map((item, i) =>
                                            i === idx
                                              ? {
                                                  ...item,
                                                  config_json: {
                                                    ...(item.config_json ?? {}),
                                                    onlyFeatured: e.target.checked,
                                                  },
                                                }
                                              : item
                                          )
                                        )
                                      }
                                    />
                                    <span>Mostrar apenas serviços/pacotes marcados como Destaque</span>
                                  </label>
                                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#525B67]">
                                    <span>Limite (0 = todos):</span>
                                    <input
                                      type="number"
                                      min="0"
                                      max="50"
                                      value={Number(sec.config_json?.maxItems ?? 0)}
                                      onChange={(e) =>
                                        setSectionsDraft((prev) =>
                                          prev.map((item, i) =>
                                            i === idx
                                              ? {
                                                  ...item,
                                                  config_json: {
                                                    ...(item.config_json ?? {}),
                                                    maxItems: Math.max(0, Number(e.target.value) || 0),
                                                  },
                                                }
                                              : item
                                          )
                                        )
                                      }
                                      className="h-7 w-16 rounded border border-[#DCE0E6] bg-[#FAFBFD] px-2 text-xs text-[#111418]"
                                    />
                                  </label>
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {canCreateEdit && (
                      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[#ECEFF3] pt-4">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSavePage('rascunho')}
                          className="h-9 rounded-lg border border-[#DCE0E6] bg-white px-4 text-xs font-semibold text-[#111418]"
                        >
                          Salvar como Rascunho
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSavePage()}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>Salvar Página</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. BANNERS E DESTAQUES */}
          {activeTab === 'banners' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111418]">
                      Banners e Destaques Principais
                    </h2>
                    <p className="text-xs text-[#525B67]">
                      Gerencie imagens hero, textos, botão de ação, ordem e período opcional de exibição.
                    </p>
                  </div>
                  {canCreateEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBanner({
                          titulo: '',
                          subtitulo: '',
                          descricao: '',
                          botao_texto: 'Solicitar Orçamento',
                          botao_link: '/contato',
                          imagem_url: '',
                          ordem: data.banners.length + 1,
                          ativo: true,
                          data_inicio: '',
                          data_fim: '',
                        })
                      }
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Novo Banner</span>
                    </button>
                  )}
                </div>

                <div className="mt-4 space-y-3">
                  {data.banners.map((b) => (
                    <div
                      key={b.id}
                      className="flex flex-col gap-3 rounded-xl border border-[#ECEFF3] bg-[#FAFBFD] p-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-4"
                    >
                      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                        <div className="h-32 w-full shrink-0 overflow-hidden rounded-lg bg-[#111418] sm:h-20 sm:w-32">
                          {b.imagem_url && (
                            <img
                              src={b.imagem_url}
                              alt={b.titulo}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-[#9A5B13]">
                            Ordem #{b.ordem} · {b.ativo ? 'Ativo' : 'Inativo'}
                            {b.data_inicio || b.data_fim
                              ? ` · ${b.data_inicio || '...'} até ${b.data_fim || '...'}`
                              : ''}
                          </p>
                          <h3 className="truncate font-display text-sm font-bold text-[#111418]">
                            {b.titulo}
                          </h3>
                          <p className="line-clamp-2 text-xs text-[#525B67]">{b.descricao}</p>
                        </div>
                      </div>

                      {canCreateEdit && (
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await saveCmsBanner({ ...b, ativo: !b.ativo }, b.id);
                              setData((prev) =>
                                prev
                                  ? { ...prev, banners: res.banners, publication: res.publication }
                                  : prev
                              );
                            }}
                            className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-semibold"
                          >
                            {b.ativo ? 'Desativar' : 'Ativar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingBanner(b)}
                            className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-semibold"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await deleteCmsBanner(b.id);
                              setData((prev) =>
                                prev
                                  ? { ...prev, banners: res.banners, publication: res.publication }
                                  : prev
                              );
                              onNotify('Banner excluído');
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#F8C2C2] bg-white text-[#B42318]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {editingBanner && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSaving(true);
                    try {
                      const res = await saveCmsBanner(editingBanner, editingBanner.id);
                      setData((prev) =>
                        prev
                          ? { ...prev, banners: res.banners, publication: res.publication }
                          : prev
                      );
                      setEditingBanner(null);
                      onNotify('Banner salvo');
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Erro ao salvar banner.', true);
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="rounded-xl border border-[#9A5B13] bg-white p-6"
                >
                  <h3 className="font-display text-sm font-bold text-[#111418]">
                    {editingBanner.id ? 'Editar Banner' : 'Novo Banner'}
                  </h3>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Título principal *</label>
                      <input
                        type="text"
                        required
                        value={editingBanner.titulo ?? ''}
                        onChange={(e) => setEditingBanner((p) => ({ ...p, titulo: e.target.value }))}
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Subtítulo (Acima do título)</label>
                      <input
                        type="text"
                        value={editingBanner.subtitulo ?? ''}
                        onChange={(e) =>
                          setEditingBanner((p) => ({ ...p, subtitulo: e.target.value }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold">Descrição</label>
                      <textarea
                        rows={2}
                        value={editingBanner.descricao ?? ''}
                        onChange={(e) =>
                          setEditingBanner((p) => ({ ...p, descricao: e.target.value }))
                        }
                        className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-2.5 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Texto do Botão</label>
                      <input
                        type="text"
                        value={editingBanner.botao_texto ?? ''}
                        onChange={(e) =>
                          setEditingBanner((p) => ({ ...p, botao_texto: e.target.value }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Link de Destino</label>
                      <input
                        type="text"
                        value={editingBanner.botao_link ?? ''}
                        onChange={(e) =>
                          setEditingBanner((p) => ({ ...p, botao_link: e.target.value }))
                        }
                        placeholder="/contato ou /servicos"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold">Imagem do Banner</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingBanner.imagem_url ?? ''}
                          onChange={(e) =>
                            setEditingBanner((p) => ({ ...p, imagem_url: e.target.value }))
                          }
                          className="h-10 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs"
                        />
                        <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold">
                          <Upload className="h-3.5 w-3.5" />
                          <span>Enviar Foto</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) =>
                              void handleUploadImage('banner', e.target.files?.[0], (url) =>
                                setEditingBanner((p) => ({ ...p, imagem_url: url }))
                              )
                            }
                          />
                        </label>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Início da Publicação (opcional)</label>
                      <input
                        type="date"
                        value={editingBanner.data_inicio ?? ''}
                        onChange={(e) =>
                          setEditingBanner((p) => ({ ...p, data_inicio: e.target.value }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Fim da Publicação (opcional)</label>
                      <input
                        type="date"
                        value={editingBanner.data_fim ?? ''}
                        onChange={(e) =>
                          setEditingBanner((p) => ({ ...p, data_fim: e.target.value }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Ordem de Exibição</label>
                      <input
                        type="number"
                        min={1}
                        value={editingBanner.ordem ?? 1}
                        onChange={(e) =>
                          setEditingBanner((p) => ({ ...p, ordem: Number(e.target.value) || 1 }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                  </div>
                  <div className="mt-4 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingBanner(null)}
                      className="h-9 rounded-lg border border-[#DCE0E6] px-4 text-xs font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                    >
                      Salvar Banner
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 6. SERVIÇOS E PREÇOS (INTEGRADO AO BANCO EXISTENTE `servicos`) */}
          {activeTab === 'servicos' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111418]">
                      Serviços e Preços Integrados
                    </h2>
                    <p className="text-xs text-[#525B67]">
                      Sincronizado diretamente com os serviços do banco de dados (sem duplicação de cadastros).
                    </p>
                  </div>
                  <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                    <input
                      type="search"
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      placeholder="Filtrar serviço ou pacote..."
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs sm:w-48"
                    />
                    {canCreateEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingService({
                            nome: '',
                            categoria: 'Polimento Técnico',
                            descricao: '',
                            descricao_site: '',
                            preco: 0,
                            preco_promocional: null,
                            exibir_preco: true,
                            exibir_no_site: true,
                            ativo: true,
                            destaque: false,
                            ordem: data.services.length + 1,
                            imagem_url: '/src/assets/images/service_ceramic_coating_1797588744236.jpg',
                          })
                        }
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white sm:w-auto"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Novo Serviço / Pacote</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Global Show/Hide Prices + Highlights Switches */}
                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                  <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#111418]">
                        Exibição de preços dos serviços no site
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#525B67]">
                        {settingsDraft.exibir_precos_site !== false
                          ? 'Exibindo preços no site (respeitando cada serviço).'
                          : 'Todos os preços ocultos — visitantes veem "Sob avaliação".'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-lg border border-[#DCE0E6] bg-white p-1">
                        <button
                          type="button"
                          disabled={!canCreateEdit || saving}
                          onClick={async () => {
                            if (settingsDraft.exibir_precos_site !== false) return;
                            setSaving(true);
                            try {
                              const res = await saveCmsSettings({ exibir_precos_site: true });
                              setSettingsDraft(res.settings);
                              setData((prev) =>
                                prev
                                  ? { ...prev, settings: res.settings, publication: res.publication }
                                  : prev
                              );
                              onNotify('Modo "Com preços" salvo. Clique em Publicar para aplicar no site.');
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Erro ao atualizar.', true);
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                            settingsDraft.exibir_precos_site !== false
                              ? 'bg-[#111418] text-white'
                              : 'text-[#525B67] hover:text-[#111418]'
                          }`}
                        >
                          Com preços
                        </button>
                        <button
                          type="button"
                          disabled={!canCreateEdit || saving}
                          onClick={async () => {
                            if (settingsDraft.exibir_precos_site === false) return;
                            setSaving(true);
                            try {
                              const res = await saveCmsSettings({ exibir_precos_site: false });
                              setSettingsDraft(res.settings);
                              setData((prev) =>
                                prev
                                  ? { ...prev, settings: res.settings, publication: res.publication }
                                  : prev
                              );
                              onNotify('Modo "Sem preços" salvo. Clique em Publicar para aplicar no site.');
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Erro ao atualizar.', true);
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                            settingsDraft.exibir_precos_site === false
                              ? 'bg-[#9A5B13] text-white'
                              : 'text-[#525B67] hover:text-[#111418]'
                          }`}
                        >
                          Sem preços
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#111418]">
                        Destaques de serviços e pacotes no site
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#525B67]">
                        {settingsDraft.exibir_destaques_servicos !== false
                          ? `${featuredServicesCount} em destaque — exibidos em vitrine especial no site.`
                          : 'Destaques desativados no site público (apenas lista padrão).'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-lg border border-[#DCE0E6] bg-white p-1">
                        <button
                          type="button"
                          disabled={!canCreateEdit || saving}
                          onClick={async () => {
                            if (settingsDraft.exibir_destaques_servicos !== false) return;
                            setSaving(true);
                            try {
                              const res = await saveCmsSettings({ exibir_destaques_servicos: true });
                              setSettingsDraft(res.settings);
                              setData((prev) =>
                                prev
                                  ? { ...prev, settings: res.settings, publication: res.publication }
                                  : prev
                              );
                              onNotify('Destaques ativados no rascunho. Publique para aplicar no site.');
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Erro ao atualizar.', true);
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                            settingsDraft.exibir_destaques_servicos !== false
                              ? 'bg-[#9A5B13] text-white'
                              : 'text-[#525B67] hover:text-[#111418]'
                          }`}
                        >
                          Com destaques
                        </button>
                        <button
                          type="button"
                          disabled={!canCreateEdit || saving}
                          onClick={async () => {
                            if (settingsDraft.exibir_destaques_servicos === false) return;
                            setSaving(true);
                            try {
                              const res = await saveCmsSettings({ exibir_destaques_servicos: false });
                              setSettingsDraft(res.settings);
                              setData((prev) =>
                                prev
                                  ? { ...prev, settings: res.settings, publication: res.publication }
                                  : prev
                              );
                              onNotify('Destaques desativados no rascunho. Publique para aplicar no site.');
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Erro ao atualizar.', true);
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                            settingsDraft.exibir_destaques_servicos === false
                              ? 'bg-[#111418] text-white'
                              : 'text-[#525B67] hover:text-[#111418]'
                          }`}
                        >
                          Sem destaques
                        </button>
                      </div>
                      {canCreateEdit && pub.hasPendingChanges && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handlePublish()}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0E7A46] px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                        >
                          <Rocket className="h-3.5 w-3.5" />
                          <span>Publicar agora</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Quick filter pills for All / Highlighted / Packages */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEFF3] pb-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setServiceHighlightFilter('todos')}
                      className={`h-8 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        serviceHighlightFilter === 'todos'
                          ? 'border-[#111418] bg-[#111418] text-white'
                          : 'border-[#DCE0E6] bg-white text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      Todos ({data.services.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setServiceHighlightFilter('destaque')}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        serviceHighlightFilter === 'destaque'
                          ? 'border-[#9A5B13] bg-[#9A5B13] text-white'
                          : 'border-[#DCE0E6] bg-white text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      <Star className="h-3.5 w-3.5" />
                      <span>Em Destaque ({featuredServicesCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setServiceHighlightFilter('pacotes')}
                      className={`h-8 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                        serviceHighlightFilter === 'pacotes'
                          ? 'border-[#111418] bg-[#111418] text-white'
                          : 'border-[#DCE0E6] bg-white text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      Pacotes e Combos ({packageServicesCount})
                    </button>
                  </div>
                  <span className="text-[11px] text-[#6E7785]">
                    Clique em <strong className="text-[#111418]">Destacar</strong> para escolher quais serviços ou pacotes ganham prioridade no site.
                  </span>
                </div>

                <div className="mt-2 divide-y divide-[#ECEFF3]">
                  {filteredServices.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#6E7785]">
                      Nenhum serviço ou pacote encontrado neste filtro.
                    </div>
                  ) : filteredServices.map((srv) => {
                    const globalShowPrices = settingsDraft.exibir_precos_site !== false;
                    const globalShowHighlights = settingsDraft.exibir_destaques_servicos !== false;
                    return (
                    <div
                      key={srv.idServicos}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-[#111418]">
                          {srv.imagem_url && (
                            <img
                              src={srv.imagem_url}
                              alt={srv.nome}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-sm font-bold text-[#111418]">
                              {srv.nome}
                            </span>
                            {srv.destaque && (
                              <span className="rounded bg-[#FBF4EB] px-1.5 py-0.5 text-[10px] font-bold text-[#9A5B13]">
                                Destaque
                              </span>
                            )}
                            {(!srv.ativo || !srv.exibir_no_site) && (
                              <span className="text-[11px] font-semibold text-[#B42318]">
                                Oculto no site
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#6E7785]">
                            {srv.categoria} · Ordem #{srv.ordem} ·{' '}
                            {!globalShowPrices
                              ? `Preço oculto no site (cadastro: ${formatBRL(srv.preco)})`
                              : srv.exibir_preco
                                ? srv.preco_promocional
                                  ? `${formatBRL(srv.preco)} -> Promo ${formatBRL(srv.preco_promocional)}`
                                  : formatBRL(srv.preco)
                                : 'Preço oculto (sob avaliação)'}
                          </p>
                        </div>
                      </div>

                      {canCreateEdit && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={saving}
                            title={
                              !globalShowHighlights
                                ? 'Os destaques globais estão desativados acima; clique para marcar mesmo assim'
                                : srv.destaque
                                  ? 'Remover destaque deste serviço/pacote'
                                  : 'Colocar este serviço/pacote em destaque no site'
                            }
                            onClick={async () => {
                              setSaving(true);
                              try {
                                const res = await saveCmsService(
                                  { ...srv, destaque: !srv.destaque },
                                  srv.idServicos
                                );
                                setData((prev) =>
                                  prev
                                    ? { ...prev, services: res.services, publication: res.publication }
                                    : prev
                                );
                                onNotify(
                                  !srv.destaque
                                    ? `"${srv.nome}" marcado como Destaque (publique para aplicar)`
                                    : `"${srv.nome}" removido dos destaques (publique para aplicar)`
                                );
                              } catch (err) {
                                onNotify(
                                  err instanceof Error ? err.message : 'Erro ao atualizar destaque.',
                                  true
                                );
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                              srv.destaque
                                ? 'border-[#E6C596] bg-[#FBF4EB] text-[#9A5B13]'
                                : 'border-[#DCE0E6] bg-[#FAFBFD] text-[#525B67] hover:text-[#111418]'
                            }`}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${srv.destaque ? 'fill-[#9A5B13] text-[#9A5B13]' : ''}`}
                            />
                            <span>{srv.destaque ? 'Em destaque' : 'Destacar'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={saving || !globalShowPrices}
                            title={
                              globalShowPrices
                                ? srv.exibir_preco
                                  ? 'Ocultar preço deste serviço no site'
                                  : 'Exibir preço deste serviço no site'
                                : 'Ative "Com preços" acima para controlar individualmente'
                            }
                            onClick={async () => {
                              setSaving(true);
                              try {
                                const res = await saveCmsService(
                                  { ...srv, exibir_preco: !srv.exibir_preco },
                                  srv.idServicos
                                );
                                setData((prev) =>
                                  prev
                                    ? { ...prev, services: res.services, publication: res.publication }
                                    : prev
                                );
                                onNotify(
                                  !srv.exibir_preco
                                    ? `Preço de "${srv.nome}" visível (publique para aplicar)`
                                    : `Preço de "${srv.nome}" ocultado (publique para aplicar)`
                                );
                              } catch (err) {
                                onNotify(
                                  err instanceof Error ? err.message : 'Erro ao atualizar preço.',
                                  true
                                );
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className={`h-8 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                              globalShowPrices && srv.exibir_preco
                                ? 'border-[#BCE2CB] bg-[#E7F3EC] text-[#0E7A46]'
                                : 'border-[#DCE0E6] bg-[#FAFBFD] text-[#525B67]'
                            }`}
                          >
                            {globalShowPrices && srv.exibir_preco ? 'Com preço' : 'Sem preço'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingService(srv)}
                            className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-semibold"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const mode = srv.osCount > 0 ? 'archive' : 'delete';
                              const res = await deleteOrArchiveCmsService(srv.idServicos, mode);
                              setData((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      services: res.services,
                                      publication: res.publication,
                                    }
                                  : prev
                              );
                              onNotify(
                                res.archivedInstead || mode === 'archive'
                                  ? 'Serviço arquivado/ocultado do site (preservado no histórico de OS)'
                                  : 'Serviço removido'
                              );
                            }}
                            className="h-8 rounded-lg border border-[#F8C2C2] bg-white px-2.5 text-xs font-semibold text-[#B42318]"
                          >
                            {srv.osCount > 0 ? 'Arquivar' : 'Excluir'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                  })}
                </div>
              </div>

              {editingService && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSaving(true);
                    try {
                      const res = await saveCmsService(
                        editingService,
                        editingService.idServicos
                      );
                      setData((prev) =>
                        prev
                          ? { ...prev, services: res.services, publication: res.publication }
                          : prev
                      );
                      setEditingService(null);
                      onNotify('Serviço atualizado com sucesso');
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Erro ao salvar serviço.', true);
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="rounded-xl border border-[#9A5B13] bg-white p-6"
                >
                  <h3 className="font-display text-sm font-bold text-[#111418]">
                    {editingService.idServicos
                      ? `Editar Serviço / Pacote #${editingService.idServicos}`
                      : 'Cadastrar Novo Serviço ou Pacote'}
                  </h3>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Nome do Serviço ou Pacote *</label>
                      <input
                        type="text"
                        required
                        placeholder="Ex.: Pacote Premium Vitrificação + Higienização"
                        value={editingService.nome ?? ''}
                        onChange={(e) =>
                          setEditingService((p) => ({ ...p, nome: e.target.value }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Categoria no Site</label>
                      <input
                        type="text"
                        list="cms-service-categories"
                        value={editingService.categoria ?? ''}
                        onChange={(e) =>
                          setEditingService((p) => ({ ...p, categoria: e.target.value }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                      <datalist id="cms-service-categories">
                        <option value="Pacotes e Combos" />
                        <option value="Proteção & Vitrificação" />
                        <option value="Polimento Técnico" />
                        <option value="Higienização Interna" />
                        <option value="Lavagem Detalhada" />
                        <option value="Estética Premium" />
                      </datalist>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Preço Padrão (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editingService.preco ?? 0}
                        onChange={(e) =>
                          setEditingService((p) => ({ ...p, preco: Number(e.target.value) }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Preço Promocional (R$ opcional)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editingService.preco_promocional ?? ''}
                        onChange={(e) =>
                          setEditingService((p) => ({
                            ...p,
                            preco_promocional: e.target.value ? Number(e.target.value) : null,
                          }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold">Descrição Comercial para o Site</label>
                      <textarea
                        rows={3}
                        value={editingService.descricao_site ?? editingService.descricao ?? ''}
                        onChange={(e) =>
                          setEditingService((p) => ({
                            ...p,
                            descricao_site: e.target.value,
                            descricao: p?.descricao || e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-2.5 text-sm"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold">Foto do Serviço</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingService.imagem_url ?? ''}
                          onChange={(e) =>
                            setEditingService((p) => ({ ...p, imagem_url: e.target.value }))
                          }
                          className="h-10 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs"
                        />
                        <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold">
                          <Upload className="h-3.5 w-3.5" />
                          <span>Enviar Foto</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) =>
                              void handleUploadImage('srv', e.target.files?.[0], (url) =>
                                setEditingService((p) => ({ ...p, imagem_url: url }))
                              )
                            }
                          />
                        </label>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Ordem de Apresentação</label>
                      <input
                        type="number"
                        min="1"
                        value={editingService.ordem ?? 1}
                        onChange={(e) =>
                          setEditingService((p) => ({ ...p, ordem: Number(e.target.value) || 1 }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-4 pt-5 text-xs font-semibold">
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={editingService.exibir_preco ?? true}
                          onChange={(e) =>
                            setEditingService((p) => ({ ...p, exibir_preco: e.target.checked }))
                          }
                        />
                        <span>Exibir preço</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={editingService.exibir_no_site ?? true}
                          onChange={(e) =>
                            setEditingService((p) => ({ ...p, exibir_no_site: e.target.checked }))
                          }
                        />
                        <span>Ativo no site</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={editingService.destaque ?? false}
                          onChange={(e) =>
                            setEditingService((p) => ({ ...p, destaque: e.target.checked }))
                          }
                        />
                        <span>Destacar serviço/pacote no site</span>
                      </label>
                    </div>
                  </div>
                  <div className="mt-4 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingService(null)}
                      className="h-9 rounded-lg border border-[#DCE0E6] px-4 text-xs font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                    >
                      Salvar Serviço
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 7. SOBRE A EMPRESA */}
          {activeTab === 'sobre' && (
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#111418]">
                    Sobre a Empresa
                  </h2>
                  <p className="text-xs text-[#525B67]">
                    História institucional, missão, diferenciais técnicos e fotos do estúdio.
                  </p>
                </div>
                {canCreateEdit && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveSettingsAndContact(false)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Salvar Conteúdo</span>
                  </button>
                )}
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Título Institucional</label>
                  <input
                    type="text"
                    value={settingsDraft.sobre_titulo}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, sobre_titulo: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Subtítulo / Chamada</label>
                  <input
                    type="text"
                    value={settingsDraft.sobre_subtitulo}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, sobre_subtitulo: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold">História da Empresa</label>
                  <textarea
                    rows={4}
                    value={settingsDraft.sobre_historia}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, sobre_historia: e.target.value } : p))
                    }
                    className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-3 text-sm"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold">Missão / Compromisso</label>
                  <textarea
                    rows={2}
                    value={settingsDraft.sobre_missao}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, sobre_missao: e.target.value } : p))
                    }
                    className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-3 text-sm"
                  />
                </div>

                <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Indicador 1 (Experiência)</label>
                    <input
                      type="text"
                      value={settingsDraft.sobre_anos_mercado}
                      onChange={(e) =>
                        setSettingsDraft((p) =>
                          p ? { ...p, sobre_anos_mercado: e.target.value } : p
                        )
                      }
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Indicador 2 (Veículos)</label>
                    <input
                      type="text"
                      value={settingsDraft.sobre_veiculos_atendidos}
                      onChange={(e) =>
                        setSettingsDraft((p) =>
                          p ? { ...p, sobre_veiculos_atendidos: e.target.value } : p
                        )
                      }
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Indicador 3 (Avaliação)</label>
                    <input
                      type="text"
                      value={settingsDraft.sobre_satisfacao}
                      onChange={(e) =>
                        setSettingsDraft((p) =>
                          p ? { ...p, sobre_satisfacao: e.target.value } : p
                        )
                      }
                      className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold">Foto Principal da Estrutura</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={settingsDraft.sobre_imagem_principal}
                      onChange={(e) =>
                        setSettingsDraft((p) =>
                          p ? { ...p, sobre_imagem_principal: e.target.value } : p
                        )
                      }
                      className="h-9 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs"
                    />
                    <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#DCE0E6] px-2.5 text-xs font-semibold">
                      <Upload className="h-3.5 w-3.5" />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) =>
                          void handleUploadImage('sobre1', e.target.files?.[0], (url) =>
                            setSettingsDraft((p) =>
                              p ? { ...p, sobre_imagem_principal: url } : p
                            )
                          )
                        }
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold">Foto Secundária</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={settingsDraft.sobre_imagem_secundaria}
                      onChange={(e) =>
                        setSettingsDraft((p) =>
                          p ? { ...p, sobre_imagem_secundaria: e.target.value } : p
                        )
                      }
                      className="h-9 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs"
                    />
                    <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#DCE0E6] px-2.5 text-xs font-semibold">
                      <Upload className="h-3.5 w-3.5" />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) =>
                          void handleUploadImage('sobre2', e.target.files?.[0], (url) =>
                            setSettingsDraft((p) =>
                              p ? { ...p, sobre_imagem_secundaria: url } : p
                            )
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="mt-5 border-t border-[#ECEFF3] pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase text-[#6E7785]">Diferenciais Técnicos</h3>
                  {canCreateEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsDraft((p) =>
                          p
                            ? {
                                ...p,
                                sobre_diferenciais: [
                                  ...p.sobre_diferenciais,
                                  { titulo: 'Novo diferencial', descricao: '' },
                                ],
                              }
                            : p
                        )
                      }
                      className="inline-flex h-7 items-center gap-1 rounded border border-[#DCE0E6] px-2.5 text-xs font-semibold"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Adicionar</span>
                    </button>
                  )}
                </div>
                <div className="mt-3 space-y-2.5">
                  {settingsDraft.sobre_diferenciais.map((d, idx) => (
                    <div key={idx} className="grid gap-2 rounded-lg border border-[#ECEFF3] p-3 sm:grid-cols-12">
                      <input
                        type="text"
                        value={d.titulo}
                        onChange={(e) =>
                          setSettingsDraft((p) =>
                            p
                              ? {
                                  ...p,
                                  sobre_diferenciais: p.sobre_diferenciais.map((x, i) =>
                                    i === idx ? { ...x, titulo: e.target.value } : x
                                  ),
                                }
                              : p
                          )
                        }
                        placeholder="Título do diferencial"
                        className="h-8 rounded border border-[#DCE0E6] px-2.5 text-xs sm:col-span-4"
                      />
                      <input
                        type="text"
                        value={d.descricao}
                        onChange={(e) =>
                          setSettingsDraft((p) =>
                            p
                              ? {
                                  ...p,
                                  sobre_diferenciais: p.sobre_diferenciais.map((x, i) =>
                                    i === idx ? { ...x, descricao: e.target.value } : x
                                  ),
                                }
                              : p
                          )
                        }
                        placeholder="Descrição"
                        className="h-8 rounded border border-[#DCE0E6] px-2.5 text-xs sm:col-span-7"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setSettingsDraft((p) =>
                            p
                              ? {
                                  ...p,
                                  sobre_diferenciais: p.sobre_diferenciais.filter(
                                    (_, i) => i !== idx
                                  ),
                                }
                              : p
                          )
                        }
                        className="inline-flex h-8 items-center justify-center rounded border border-[#F8C2C2] text-[#B42318] sm:col-span-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 8. GALERIA DE IMAGENS (MULTI-UPLOAD + ANTES & DEPOIS + CATEGORIAS) */}
          {activeTab === 'galeria' && (
            <div className="space-y-5">
              {/* Categories Bar */}
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-5">
                <h2 className="font-display text-sm font-bold text-[#111418]">
                  Categorias da Galeria
                </h2>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {data.galleryCategories.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 py-1.5 text-xs font-semibold"
                    >
                      <Tag className="h-3 w-3 text-[#9A5B13]" />
                      <span>{c.nome}</span>
                      {canCreateEdit && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await deleteCmsGalleryCategory(c.id);
                            setData((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    galleryCategories: res.galleryCategories,
                                    gallery: res.gallery,
                                    publication: res.publication,
                                  }
                                : prev
                            );
                          }}
                          className="ml-1 text-[#6E7785] hover:text-[#B42318]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {canCreateEdit && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!newCategoryName.trim()) return;
                        const res = await saveCmsGalleryCategory({ nome: newCategoryName.trim() });
                        setNewCategoryName('');
                        setData((prev) =>
                          prev
                            ? {
                                ...prev,
                                galleryCategories: res.galleryCategories,
                                gallery: res.gallery,
                                publication: res.publication,
                              }
                            : prev
                        );
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="Nova categoria..."
                        className="h-8 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs"
                      />
                      <button
                        type="submit"
                        className="h-8 rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white"
                      >
                        Criar
                      </button>
                    </form>
                  )}
                </div>
              </div>

              {/* Gallery Items + Multi Upload */}
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111418]">
                      Fotos e Comparativos Antes & Depois
                    </h2>
                    <p className="text-xs text-[#525B67]">
                      Envie várias fotos de uma só vez ou crie um comparativo Antes/Depois.
                    </p>
                  </div>
                  {canCreateEdit && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={multiUploadCategory}
                        onChange={(e) => setMultiUploadCategory(e.target.value)}
                        className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs"
                      >
                        <option value="">Categoria (padrão)</option>
                        {data.galleryCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome}
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold">
                        <Upload className="h-3.5 w-3.5" />
                        <span>
                          {uploadingField === 'multi-gal'
                            ? 'Enviando...'
                            : 'Enviar Várias Fotos'}
                        </span>
                        <input
                          type="file"
                          multiple
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={async (e) => {
                            const files = Array.from(e.target.files ?? []);
                            if (files.length === 0) return;
                            setUploadingField('multi-gal');
                            try {
                              for (const f of files) {
                                const up = await uploadCmsImageFile(f);
                                const res = await saveCmsGalleryItem({
                                  category_id: multiUploadCategory
                                    ? Number(multiUploadCategory)
                                    : data.galleryCategories[0]?.id ?? null,
                                  galeria_nome: 'Estúdio',
                                  titulo: f.name.replace(/\.[^.]+$/, ''),
                                  imagem_url: up.url,
                                  publicado: true,
                                });
                                setData((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        gallery: res.gallery,
                                        publication: res.publication,
                                      }
                                    : prev
                                );
                              }
                              onNotify(`${files.length} foto(s) adicionada(s) à galeria`);
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : 'Erro no envio múltiplo.',
                                true
                              );
                            } finally {
                              setUploadingField(null);
                            }
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingGallery({
                            category_id: data.galleryCategories[0]?.id ?? null,
                            galeria_nome: 'Comparativo Técnico',
                            titulo: '',
                            descricao: '',
                            imagem_url: '',
                            imagem_antes_url: '',
                            imagem_depois_url: '',
                            is_antes_depois: true,
                            ordem: data.gallery.length + 1,
                            publicado: true,
                          })
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Antes & Depois / Foto</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {data.gallery.map((g) => (
                    <div
                      key={g.id}
                      className="overflow-hidden rounded-xl border border-[#ECEFF3] bg-[#FAFBFD]"
                    >
                      <div className="relative aspect-[4/3] bg-[#111418]">
                        <img
                          src={g.is_antes_depois && g.imagem_depois_url ? g.imagem_depois_url : g.imagem_url}
                          alt={g.titulo}
                          className="h-full w-full object-cover"
                        />
                        {g.is_antes_depois && (
                          <span className="absolute top-2 left-2 rounded bg-[#9A5B13] px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                            Antes & Depois
                          </span>
                        )}
                      </div>
                      <div className="p-3.5">
                        <p className="text-[11px] font-semibold text-[#6E7785]">
                          {g.category_nome} · Ordem #{g.ordem} ·{' '}
                          {g.publicado ? 'Publicada' : 'Oculta'}
                        </p>
                        <h3 className="mt-0.5 truncate font-display text-sm font-bold text-[#111418]">
                          {g.titulo}
                        </h3>
                        {canCreateEdit && (
                          <div className="mt-3 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await saveCmsGalleryItem(
                                  { ...g, publicado: !g.publicado },
                                  g.id
                                );
                                setData((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        gallery: res.gallery,
                                        publication: res.publication,
                                      }
                                    : prev
                                );
                              }}
                              className="h-7 rounded border border-[#DCE0E6] bg-white px-2 text-[11px] font-semibold"
                            >
                              {g.publicado ? 'Ocultar' : 'Publicar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingGallery(g)}
                              className="h-7 rounded border border-[#DCE0E6] bg-white px-2 text-[11px] font-semibold"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await deleteCmsGalleryItem(g.id);
                                setData((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        gallery: res.gallery,
                                        publication: res.publication,
                                      }
                                    : prev
                                );
                                onNotify('Foto removida');
                              }}
                              className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded border border-[#F8C2C2] bg-white text-[#B42318]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {editingGallery && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSaving(true);
                    try {
                      const res = await saveCmsGalleryItem(editingGallery, editingGallery.id);
                      setData((prev) =>
                        prev
                          ? { ...prev, gallery: res.gallery, publication: res.publication }
                          : prev
                      );
                      setEditingGallery(null);
                      onNotify('Item da galeria salvo');
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Erro ao salvar foto.', true);
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="rounded-xl border border-[#9A5B13] bg-white p-6"
                >
                  <h3 className="font-display text-sm font-bold text-[#111418]">
                    {editingGallery.id ? 'Editar Item da Galeria' : 'Novo Item da Galeria'}
                  </h3>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Título *</label>
                      <input
                        type="text"
                        required
                        value={editingGallery.titulo ?? ''}
                        onChange={(e) =>
                          setEditingGallery((p) => ({ ...p, titulo: e.target.value }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Categoria</label>
                      <select
                        value={editingGallery.category_id ?? ''}
                        onChange={(e) =>
                          setEditingGallery((p) => ({
                            ...p,
                            category_id: e.target.value ? Number(e.target.value) : null,
                          }))
                        }
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                      >
                        <option value="">Sem categoria</option>
                        {data.galleryCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold">Descrição</label>
                      <textarea
                        rows={2}
                        value={editingGallery.descricao ?? ''}
                        onChange={(e) =>
                          setEditingGallery((p) => ({ ...p, descricao: e.target.value }))
                        }
                        className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-2.5 text-sm"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-[#111418]">
                        <input
                          type="checkbox"
                          checked={Boolean(editingGallery.is_antes_depois)}
                          onChange={(e) =>
                            setEditingGallery((p) => ({
                              ...p,
                              is_antes_depois: e.target.checked,
                            }))
                          }
                        />
                        <span>Modo Comparativo Antes & Depois (2 fotos)</span>
                      </label>
                    </div>

                    {editingGallery.is_antes_depois ? (
                      <>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold">Foto ANTES</label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={editingGallery.imagem_antes_url ?? ''}
                              onChange={(e) =>
                                setEditingGallery((p) => ({
                                  ...p,
                                  imagem_antes_url: e.target.value,
                                }))
                              }
                              className="h-9 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs"
                            />
                            <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#DCE0E6] px-2.5 text-xs font-semibold">
                              <Upload className="h-3.5 w-3.5" />
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) =>
                                  void handleUploadImage('gal-antes', e.target.files?.[0], (url) =>
                                    setEditingGallery((p) => ({ ...p, imagem_antes_url: url }))
                                  )
                                }
                              />
                            </label>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold">Foto DEPOIS</label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={editingGallery.imagem_depois_url ?? ''}
                              onChange={(e) =>
                                setEditingGallery((p) => ({
                                  ...p,
                                  imagem_depois_url: e.target.value,
                                }))
                              }
                              className="h-9 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs"
                            />
                            <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#DCE0E6] px-2.5 text-xs font-semibold">
                              <Upload className="h-3.5 w-3.5" />
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) =>
                                  void handleUploadImage('gal-depois', e.target.files?.[0], (url) =>
                                    setEditingGallery((p) => ({
                                      ...p,
                                      imagem_depois_url: url,
                                      imagem_url: url,
                                    }))
                                  )
                                }
                              />
                            </label>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-xs font-semibold">Foto</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={editingGallery.imagem_url ?? ''}
                            onChange={(e) =>
                              setEditingGallery((p) => ({ ...p, imagem_url: e.target.value }))
                            }
                            className="h-9 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-2.5 text-xs"
                          />
                          <label className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#DCE0E6] px-2.5 text-xs font-semibold">
                            <Upload className="h-3.5 w-3.5" />
                            <span>Enviar</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e) =>
                                void handleUploadImage('gal-img', e.target.files?.[0], (url) =>
                                  setEditingGallery((p) => ({ ...p, imagem_url: url }))
                                )
                              }
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="mt-4 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingGallery(null)}
                      className="h-9 rounded-lg border border-[#DCE0E6] px-4 text-xs font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                    >
                      Salvar Foto
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 9. DEPOIMENTOS */}
          {activeTab === 'depoimentos' && (
            <div className="space-y-5">
              {/* Google Business / Real Reviews Link Card */}
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111418]">
                      Link Oficial de Avaliações no Google
                    </h2>
                    <p className="mt-0.5 text-xs text-[#525B67]">
                      Exibe o bloco “Avaliações Reais no Google” no site com acesso direto para o visitante ler e avaliar.
                    </p>
                  </div>
                  {/^https?:\/\//i.test(contactDraft.google_business || '') && (
                    <a
                      href={contactDraft.google_business}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418] hover:bg-[#F0F2F5]"
                    >
                      <span>Abrir no Google</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="url"
                    value={contactDraft.google_business}
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, google_business: e.target.value } : p))
                    }
                    placeholder="https://share.google/..."
                    className="h-10 min-w-0 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                  {canCreateEdit && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveSettingsAndContact(true)}
                      className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>Salvar Link Google</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111418]">
                      Depoimentos de Clientes
                    </h2>
                    <p className="text-xs text-[#525B67]">
                      Cadastre avaliações reais copiadas do seu Google ou WhatsApp para destaque na página inicial.
                    </p>
                  </div>
                  {canCreateEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingTestimonial({
                          cliente_nome: '',
                          veiculo: '',
                          servico: '',
                          texto: '',
                          nota: 5,
                          ativo: true,
                          ordem: data.testimonials.length + 1,
                        })
                      }
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-3.5 text-xs font-semibold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Novo Depoimento</span>
                    </button>
                  )}
                </div>

                <div className="mt-4 space-y-3">
                  {data.testimonials.map((t) => (
                    <div
                      key={t.id}
                      className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 ${
                        t.ativo
                          ? 'border-[#ECEFF3] bg-[#FAFBFD]'
                          : 'border-[#ECEFF3] bg-white opacity-70'
                      }`}
                    >
                      <div className="max-w-2xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-display text-sm font-bold text-[#111418]">
                            {t.cliente_nome} · {t.nota}★
                          </p>
                          {!t.ativo && (
                            <span className="rounded bg-[#F0F2F5] px-1.5 py-0.5 text-[10px] font-semibold text-[#6E7785]">
                              Oculto no site
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#6E7785]">
                          {[t.veiculo, t.servico].filter(Boolean).join(' · ')}
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-[#3B424D]">“{t.texto}”</p>
                      </div>
                      {canCreateEdit && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={async () => {
                              setSaving(true);
                              try {
                                const res = await saveCmsTestimonial(
                                  { ...t, ativo: !t.ativo },
                                  t.id
                                );
                                setData((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        testimonials: res.testimonials,
                                        publication: res.publication,
                                      }
                                    : prev
                                );
                                onNotify(
                                  !t.ativo
                                    ? 'Depoimento ativado no site (publique para aplicar)'
                                    : 'Depoimento ocultado do site (publique para aplicar)'
                                );
                              } catch (err) {
                                onNotify(
                                  err instanceof Error ? err.message : 'Erro ao atualizar depoimento.',
                                  true
                                );
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className={`h-8 rounded-lg border px-2.5 text-xs font-semibold ${
                              t.ativo
                                ? 'border-[#BCE2CB] bg-[#E7F3EC] text-[#0E7A46]'
                                : 'border-[#DCE0E6] bg-white text-[#525B67]'
                            }`}
                          >
                            {t.ativo ? 'Visível' : 'Oculto'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTestimonial(t)}
                            className="h-8 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-semibold"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await deleteCmsTestimonial(t.id);
                              setData((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      testimonials: res.testimonials,
                                      publication: res.publication,
                                    }
                                  : prev
                              );
                              onNotify('Depoimento excluído');
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#F8C2C2] bg-white text-[#B42318]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {editingTestimonial && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSaving(true);
                    try {
                      const res = await saveCmsTestimonial(
                        editingTestimonial,
                        editingTestimonial.id
                      );
                      setData((prev) =>
                        prev
                          ? {
                              ...prev,
                              testimonials: res.testimonials,
                              publication: res.publication,
                            }
                          : prev
                      );
                      setEditingTestimonial(null);
                      onNotify('Depoimento salvo');
                    } catch (err) {
                      onNotify(
                        err instanceof Error ? err.message : 'Erro ao salvar depoimento.',
                        true
                      );
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="rounded-xl border border-[#9A5B13] bg-white p-6"
                >
                  <h3 className="font-display text-sm font-bold text-[#111418]">
                    {editingTestimonial.id ? 'Editar Depoimento' : 'Novo Depoimento'}
                  </h3>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      value={editingTestimonial.cliente_nome ?? ''}
                      onChange={(e) =>
                        setEditingTestimonial((p) => ({ ...p, cliente_nome: e.target.value }))
                      }
                      placeholder="Nome do cliente *"
                      className="h-10 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    />
                    <input
                      type="text"
                      value={editingTestimonial.veiculo ?? ''}
                      onChange={(e) =>
                        setEditingTestimonial((p) => ({ ...p, veiculo: e.target.value }))
                      }
                      placeholder="Veículo (ex.: BMW 320i)"
                      className="h-10 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    />
                    <input
                      type="text"
                      value={editingTestimonial.servico ?? ''}
                      onChange={(e) =>
                        setEditingTestimonial((p) => ({ ...p, servico: e.target.value }))
                      }
                      placeholder="Serviço realizado"
                      className="h-10 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    />
                    <select
                      value={editingTestimonial.nota ?? 5}
                      onChange={(e) =>
                        setEditingTestimonial((p) => ({ ...p, nota: Number(e.target.value) }))
                      }
                      className="h-10 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} Estrelas
                        </option>
                      ))}
                    </select>
                    <textarea
                      rows={3}
                      required
                      value={editingTestimonial.texto ?? ''}
                      onChange={(e) =>
                        setEditingTestimonial((p) => ({ ...p, texto: e.target.value }))
                      }
                      placeholder="Depoimento do cliente *"
                      className="rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-3 text-sm sm:col-span-2"
                    />
                  </div>
                  <div className="mt-4 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingTestimonial(null)}
                      className="h-9 rounded-lg border border-[#DCE0E6] px-4 text-xs font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-9 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                    >
                      Salvar
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 10. CONTATOS */}
          {activeTab === 'contatos' && (
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#111418]">
                    Contatos, Endereço e Localização
                  </h2>
                  <p className="text-xs text-[#525B67]">
                    Sincronizado com o cadastro do estúdio e exibido dinamicamente em todo o site.
                  </p>
                </div>
                {canCreateEdit && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveSettingsAndContact(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Salvar Contatos</span>
                  </button>
                )}
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Nome da Empresa (Fantasia) *</label>
                  <input
                    type="text"
                    value={contactDraft.nome_fantasia}
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, nome_fantasia: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Razão Social</label>
                  <input
                    type="text"
                    value={contactDraft.nome_empresa}
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, nome_empresa: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Telefone Comercial</label>
                  <input
                    type="text"
                    value={contactDraft.telefone}
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, telefone: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">WhatsApp Oficial</label>
                  <input
                    type="text"
                    value={contactDraft.whatsapp}
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, whatsapp: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">E-mail Comercial</label>
                  <input
                    type="email"
                    value={contactDraft.email}
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, email: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">CEP</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={contactDraft.cep}
                      onChange={(e) =>
                        setContactDraft((p) => (p ? { ...p, cep: e.target.value } : p))
                      }
                      className="h-10 flex-1 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => void handleLookupCep()}
                      className="h-10 rounded-lg border border-[#DCE0E6] px-3 text-xs font-semibold"
                    >
                      Buscar CEP
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Rua / Avenida</label>
                  <input
                    type="text"
                    value={contactDraft.rua}
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, rua: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Número</label>
                    <input
                      type="text"
                      value={contactDraft.numero}
                      onChange={(e) =>
                        setContactDraft((p) => (p ? { ...p, numero: e.target.value } : p))
                      }
                      className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Bairro</label>
                    <input
                      type="text"
                      value={contactDraft.bairro}
                      onChange={(e) =>
                        setContactDraft((p) => (p ? { ...p, bairro: e.target.value } : p))
                      }
                      className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Cidade</label>
                  <input
                    type="text"
                    value={contactDraft.cidade}
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, cidade: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Estado (UF)</label>
                  <input
                    type="text"
                    maxLength={2}
                    value={contactDraft.uf}
                    onChange={(e) =>
                      setContactDraft((p) =>
                        p ? { ...p, uf: e.target.value.toUpperCase() } : p
                      )
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm uppercase"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold">Horários de Atendimento</label>
                  <textarea
                    rows={2}
                    value={settingsDraft.horarios_atendimento}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSettingsDraft((p) => (p ? { ...p, horarios_atendimento: val } : p));
                      setContactDraft((p) => (p ? { ...p, horarios_atendimento: val } : p));
                    }}
                    className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-2.5 text-sm"
                  />
                </div>
                {/* Redes Sociais e Presença Digital */}
                <div className="sm:col-span-2 mt-2 pt-4 border-t border-[#ECEFF3]">
                  <h3 className="font-display text-sm font-bold text-[#111418] flex items-center gap-2">
                    <Globe className="h-4 w-4 text-[#9A5B13]" />
                    <span>Nossas Redes Sociais & Links Oficiais</span>
                  </h3>
                  <p className="text-xs text-[#525B67] mt-0.5">
                    Estes links aparecem no rodapé, na página de contato e nas ações diretas para os visitantes do site.
                  </p>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <Instagram className="h-3.5 w-3.5 text-[#E1306C]" />
                      <span>Instagram</span>
                    </label>
                    {contactDraft.instagram && (
                      <a
                        href={contactDraft.instagram.startsWith('http') ? contactDraft.instagram : `https://instagram.com/${contactDraft.instagram.replace(/^@/, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#9A5B13] hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>Testar link</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <input
                    type="text"
                    value={contactDraft.instagram}
                    placeholder="https://www.instagram.com/starstudiocar/"
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, instagram: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <Facebook className="h-3.5 w-3.5 text-[#1877F2]" />
                      <span>Facebook</span>
                    </label>
                    {contactDraft.facebook && (
                      <a
                        href={contactDraft.facebook.startsWith('http') ? contactDraft.facebook : `https://facebook.com/${contactDraft.facebook.replace(/^@/, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#9A5B13] hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>Testar link</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <input
                    type="text"
                    value={contactDraft.facebook}
                    placeholder="https://www.facebook.com/starstudiocar/"
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, facebook: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <Youtube className="h-3.5 w-3.5 text-[#FF0000]" />
                      <span>YouTube</span>
                    </label>
                    {contactDraft.youtube && (
                      <a
                        href={contactDraft.youtube.startsWith('http') ? contactDraft.youtube : `https://youtube.com/@${contactDraft.youtube.replace(/^@/, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#9A5B13] hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>Testar link</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <input
                    type="text"
                    value={contactDraft.youtube || ''}
                    placeholder="https://youtube.com/@starstudiocar"
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, youtube: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5 text-[#6E7785]" />
                      <span>Website</span>
                    </label>
                    {contactDraft.website && (
                      <a
                        href={contactDraft.website.startsWith('http') ? contactDraft.website : `https://${contactDraft.website}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#9A5B13] hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>Testar link</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <input
                    type="text"
                    value={contactDraft.website || ''}
                    placeholder="https://www.instagram.com/starstudiocar/"
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, website: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <Star className="h-3.5 w-3.5 text-[#D97706]" />
                      <span>Nossas Avaliações no Google (Link Direto)</span>
                    </label>
                    {contactDraft.google_business && (
                      <a
                        href={contactDraft.google_business}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#9A5B13] hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>Abrir avaliações</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <input
                    type="text"
                    value={contactDraft.google_business}
                    placeholder="https://maps.app.goo.gl/6HyhV8kGEzZPecz18?g_"
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, google_business: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                  <p className="text-[11px] text-[#6E7785]">
                    Usado no botão "Avaliações Reais no Google" para que o cliente acesse diretamente as avaliações do seu estúdio.
                  </p>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5 text-[#0E7A46]" />
                      <span>Link de Localização no Google Maps</span>
                    </label>
                    {contactDraft.maps_url && (
                      <a
                        href={contactDraft.maps_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#9A5B13] hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>Abrir rota no Maps</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <input
                    type="text"
                    value={contactDraft.maps_url}
                    placeholder="https://maps.app.goo.gl/6HyhV8kGEzZPecz18?g_"
                    onChange={(e) =>
                      setContactDraft((p) => (p ? { ...p, maps_url: e.target.value } : p))
                    }
                    className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-5 border-t border-[#ECEFF3] pt-4 text-xs font-semibold">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={settingsDraft.exibir_mapa}
                    onChange={(e) =>
                      setSettingsDraft((p) => (p ? { ...p, exibir_mapa: e.target.checked } : p))
                    }
                  />
                  <span>Exibir mapa incorporado na página de contato</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={settingsDraft.whatsapp_flutuante}
                    onChange={(e) =>
                      setSettingsDraft((p) =>
                        p ? { ...p, whatsapp_flutuante: e.target.checked } : p
                      )
                    }
                  />
                  <span>Exibir botão flutuante de WhatsApp no site</span>
                </label>
              </div>
            </div>
          )}

          {/* 11. ORÇAMENTOS E SOLICITAÇÕES */}
          {activeTab === 'solicitacoes' && (
            <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#111418]">
                    Solicitações Recebidas pelo Site
                  </h2>
                  <p className="text-xs text-[#525B67]">
                    Converta pedidos públicos em cadastro de cliente (sem duplicidade), orçamento ou agendamento.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={solStatusFilter}
                    onChange={(e) => setSolStatusFilter(e.target.value)}
                    className="h-9 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold"
                  >
                    <option value="todas">Todas</option>
                    <option value="nova">Novas</option>
                    <option value="em_analise">Em análise</option>
                    <option value="convertida">Convertidas</option>
                    <option value="descartada">Descartadas</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#DCE0E6] px-3 text-xs font-semibold"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {filteredSolicitacoes.length === 0 ? (
                <div className="mt-6 rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] p-8 text-center text-xs text-[#6E7785]">
                  Nenhuma solicitação encontrada para este filtro.
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {filteredSolicitacoes.map((sol) => (
                    <div
                      key={sol.id}
                      className="rounded-xl border border-[#ECEFF3] bg-[#FAFBFD] p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-bold text-[#6E7785]">#{sol.id}</span>
                            <span className="rounded bg-[#111418] px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                              {sol.tipo}
                            </span>
                            <span className="font-display text-sm font-bold text-[#111418]">
                              {sol.nome}
                            </span>
                            <span className="text-[#525B67]">· {sol.telefone}</span>
                            {sol.matchedClient ? (
                              <span className="inline-flex items-center gap-1 rounded bg-[#E7F3EC] px-2 py-0.5 text-[11px] font-semibold text-[#0E7A46]">
                                <BadgeCheck className="h-3.5 w-3.5" />
                                Cliente #{sol.matchedClient.numero_cadastro} ({sol.matchedClient.matchedBy})
                              </span>
                            ) : (
                              <span className="rounded bg-[#FBF4EB] px-2 py-0.5 text-[11px] font-semibold text-[#9A5B13]">
                                Novo contato
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 text-xs text-[#3B424D]">
                            {[
                              sol.veiculo && `Veículo: ${sol.veiculo}`,
                              sol.placa && `Placa: ${sol.placa}`,
                              sol.servico_nome && `Serviço: ${sol.servico_nome}`,
                              sol.data_preferida && `Data: ${sol.data_preferida} ${sol.hora_preferida}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          {sol.mensagem && (
                            <p className="mt-1.5 rounded bg-white p-2.5 text-xs text-[#525B67]">
                              {sol.mensagem}
                            </p>
                          )}
                          <p className="mt-1.5 text-[11px] text-[#6E7785]">
                            Recebida em {sol.criado_em} · Status: <strong>{sol.status}</strong>
                            {sol.orcamento_id && ` · Orçamento #${sol.orcamento_id}`}
                            {sol.agendamento_id && ` · Agendamento #${sol.agendamento_id}`}
                          </p>
                        </div>

                        {canCreateEdit && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await convertCmsSolicitacao(sol.id, 'cliente');
                                setSolicitacoes(res.solicitacoes);
                                onDataChanged?.();
                                onNotify(
                                  `Cliente #${res.numero_cadastro || res.cliente_id} vinculado/cadastrado sem duplicidade`
                                );
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE0E6] bg-white px-2.5 text-xs font-semibold hover:bg-[#F0F2F5]"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              <span>
                                {sol.matchedClient ? 'Vincular Cliente' : 'Cadastrar Cliente'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await convertCmsSolicitacao(sol.id, 'orcamento');
                                setSolicitacoes(res.solicitacoes);
                                onDataChanged?.();
                                onNotify(`Orçamento #${res.orcamento_id} criado com sucesso`);
                                onNavigateView?.('editor');
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#9A5B13] px-2.5 text-xs font-semibold text-white"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              <span>Criar Orçamento</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await convertCmsSolicitacao(sol.id, 'agendamento');
                                setSolicitacoes(res.solicitacoes);
                                onDataChanged?.();
                                onNotify(`Agendamento #${res.agendamento_id} confirmado`);
                                onNavigateView?.('agendamentos');
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#111418] px-2.5 text-xs font-semibold text-white"
                            >
                              <CalendarCheck className="h-3.5 w-3.5" />
                              <span>Confirmar Agendamento</span>
                            </button>
                            {sol.status !== 'descartada' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await updateCmsSolicitacaoStatus(sol.id, 'descartada');
                                  setSolicitacoes(res.solicitacoes);
                                }}
                                className="h-8 rounded-lg border border-[#F8C2C2] bg-white px-2.5 text-xs font-semibold text-[#B42318]"
                              >
                                Descartar
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 12. SEO */}
          {activeTab === 'seo' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] pb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111418]">
                      SEO & Compartilhamento Social
                    </h2>
                    <p className="text-xs text-[#525B67]">
                      Configure título, meta descrição, palavras-chave e prévia do Google.
                    </p>
                  </div>
                  {canCreateEdit && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveSettingsAndContact(false)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#111418] px-4 text-xs font-semibold text-white"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>Salvar SEO</span>
                    </button>
                  )}
                </div>

                <div className="mt-4 space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">
                      Título Global (SEO Title — {settingsDraft.seo_title.length}/70)
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.seo_title}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, seo_title: e.target.value } : p))
                      }
                      className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">
                      Meta Descrição ({settingsDraft.seo_description.length}/160)
                    </label>
                    <textarea
                      rows={3}
                      value={settingsDraft.seo_description}
                      onChange={(e) =>
                        setSettingsDraft((p) =>
                          p ? { ...p, seo_description: e.target.value } : p
                        )
                      }
                      className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Palavras-chave (separadas por vírgula)</label>
                    <input
                      type="text"
                      value={settingsDraft.seo_keywords}
                      onChange={(e) =>
                        setSettingsDraft((p) => (p ? { ...p, seo_keywords: e.target.value } : p))
                      }
                      className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm"
                    />
                  </div>

                  {/* Google Search Preview */}
                  <div className="rounded-xl border border-[#ECEFF3] bg-[#FAFBFD] p-4">
                    <p className="text-[10px] font-bold uppercase text-[#6E7785]">
                      Pré-visualização no Google
                    </p>
                    <p className="mt-1 text-base font-medium text-[#1A0DAB]">
                      {settingsDraft.seo_title || contactDraft.nome_fantasia}
                    </p>
                    <p className="text-xs text-[#006621]">{window.location.origin}/</p>
                    <p className="mt-0.5 text-xs text-[#545454]">
                      {settingsDraft.seo_description || 'Descrição institucional do estúdio.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 13. PUBLICAÇÃO DO SITE */}
          {activeTab === 'publicacao' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-[#E3E6EC] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#ECEFF3] pb-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111418]">
                      Painel de Publicação & Versionamento
                    </h2>
                    <p className="text-xs text-[#525B67]">
                      Alterações feitas no CMS só ficam visíveis ao público após clicar em Publicar Alterações.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openPreview('desktop')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold"
                    >
                      <Monitor className="h-3.5 w-3.5" />
                      <span>Preview Desktop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openPreview('mobile')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold"
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      <span>Preview Celular</span>
                    </button>
                  </div>
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#ECEFF3] bg-[#FAFBFD] p-4">
                    <div className="flex items-center gap-2">
                      <CheckCircle2
                        className={`h-4 w-4 ${
                          pub.sitePublicado ? 'text-[#0E7A46]' : 'text-[#B42318]'
                        }`}
                      />
                      <span className="text-sm font-bold text-[#111418]">
                        {pub.sitePublicado ? 'Site Público Online' : 'Site Público Despublicado'}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-[#525B67]">
                      Última publicação:{' '}
                      <strong>{pub.lastPublishedAt || 'Nenhuma publicação ainda'}</strong>
                    </p>
                    <p className="mt-1 text-xs text-[#525B67]">
                      Alterações pendentes:{' '}
                      <strong className={pub.hasPendingChanges ? 'text-[#9A5B13]' : 'text-[#0E7A46]'}>
                        {pub.hasPendingChanges ? 'Sim (rascunho não publicado)' : 'Nenhuma'}
                      </strong>
                    </p>
                  </div>

                  {canCreateEdit && (
                    <div className="space-y-3 rounded-xl border border-[#ECEFF3] bg-[#FAFBFD] p-4">
                      <input
                        type="text"
                        value={publishNotes}
                        onChange={(e) => setPublishNotes(e.target.value)}
                        placeholder="Notas desta publicação (opcional)"
                        className="h-9 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handlePublish()}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0E7A46] px-4 text-xs font-semibold text-white hover:opacity-90"
                        >
                          <Rocket className="h-3.5 w-3.5" />
                          <span>Publicar Alterações</span>
                        </button>
                        {pub.sitePublicado && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleUnpublish()}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F8C2C2] bg-white px-3 text-xs font-semibold text-[#B42318]"
                          >
                            <span>Despublicar Site</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* History & Rollback */}
                <div className="mt-6 border-t border-[#ECEFF3] pt-4">
                  <h3 className="flex items-center gap-1.5 font-display text-sm font-bold text-[#111418]">
                    <History className="h-4 w-4 text-[#9A5B13]" />
                    <span>Histórico de Versões Publicadas</span>
                  </h3>
                  <div className="mt-3 divide-y divide-[#ECEFF3]">
                    {pub.history.map((h) => (
                      <div
                        key={h.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#111418]">
                            {h.titulo}{' '}
                            {h.ativo && (
                              <span className="ml-1 rounded bg-[#E7F3EC] px-2 py-0.5 text-[10px] font-bold text-[#0E7A46]">
                                ATIVA NO AR
                              </span>
                            )}
                          </p>
                          <p className="text-[#6E7785]">
                            {h.criado_em} · Publicado por {h.publicado_por}
                            {h.notas ? ` · ${h.notas}` : ''}
                          </p>
                        </div>
                        {canCreateEdit && !h.ativo && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleRestoreVersion(h.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DCE0E6] bg-white px-3 text-xs font-semibold hover:bg-[#FAFBFD]"
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                            <span>Restaurar esta versão</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full Responsive Draft Preview Modal (Desktop & Mobile Simulation) */}
      {previewOpen && livePreviewPayload && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#0F131A]/90 backdrop-blur-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#111418] px-3 py-2.5 text-white sm:gap-3 sm:px-5 sm:py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="truncate font-display text-xs font-bold sm:text-sm">
                Pré-visualização do Rascunho
              </span>
              <span className="hidden text-xs text-white/60 md:inline">
                Alterações ainda não publicadas aparecem aqui antes de ir ao ar.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setPreviewViewport('desktop')}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold sm:px-3 ${
                  previewViewport === 'desktop'
                    ? 'bg-white text-[#111418]'
                    : 'bg-white/10 text-white'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Computador</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewViewport('mobile')}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold sm:px-3 ${
                  previewViewport === 'mobile'
                    ? 'bg-white text-[#111418]'
                    : 'bg-white/10 text-white'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Celular</span>
              </button>
              {canCreateEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    await handlePublish();
                    setPreviewOpen(false);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0E7A46] px-2.5 text-xs font-semibold text-white sm:px-3"
                >
                  <Rocket className="h-3.5 w-3.5" />
                  <span>Publicar</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                aria-label="Fechar pré-visualização"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 sm:p-6">
            <div
              className={`mx-auto overflow-hidden rounded-xl border border-white/15 bg-white shadow-2xl transition-all ${
                previewViewport === 'mobile' ? 'max-w-[390px]' : 'max-w-[1360px]'
              }`}
            >
              <SitePublicView
                previewData={livePreviewPayload}
                initialSlug={previewSlug}
                previewViewport={previewViewport}
                studioLogoFallback={studioLogoFallback}
                onOpenClientArea={() =>
                  onNotify('Na versão pública, este botão abre a Área do Cliente.')
                }
                onOpenAdminLogin={() => setPreviewOpen(false)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
