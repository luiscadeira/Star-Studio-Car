import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type CmsBanner,
  type CmsGalleryItem,
  type CmsMenuItem,
  type CmsPage,
  type CmsPageSection,
  type CmsService,
  type CmsSiteData,
  type PublicAgendaAvailability,
  fetchPublicAgendaAvailability,
  fetchPublicCmsSite,
  submitPublicSolicitacao,
} from '../utils/cmsApi';
import { BrandMark } from './BrandMark';
import { BeforeAfterSlider } from './BeforeAfterSlider';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Facebook,
  Globe,
  Home,
  Instagram,
  Lock,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Search,
  Share2,
  Sparkles,
  Star,
  UserCheck,
  Wrench,
  X,
  Youtube,
} from 'lucide-react';

interface SitePublicViewProps {
  previewData?: CmsSiteData;
  initialSlug?: string;
  previewViewport?: 'desktop' | 'mobile';
  studioLogoFallback?: string;
  onOpenClientArea: () => void;
  onOpenAdminLogin: () => void;
}

function formatBRL(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function cleanPhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('55') ? digits : `55${digits}`;
}

function getLocalTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getNextBusinessDayISO(): string {
  const now = new Date();
  if (now.getDay() === 0) {
    now.setDate(now.getDate() + 1);
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildGoogleMapsEmbed(mapsUrl: string, addressText: string): string {
  const q = encodeURIComponent(addressText || 'São Paulo, SP, Brasil');
  if (mapsUrl && /google\.com\/maps/i.test(mapsUrl) && /output=embed/i.test(mapsUrl)) {
    return mapsUrl;
  }
  return `https://maps.google.com/maps?q=${q}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
}

function getGoogleReviewsUrl(googleBusiness: string, mapsUrl: string): string {
  const gb = (googleBusiness || '').trim();
  if (/^https?:\/\//i.test(gb)) return gb;
  const mp = (mapsUrl || '').trim();
  if (/^https?:\/\//i.test(mp)) return mp;
  return '';
}

function resolveSocialUrl(
  raw: string,
  type: 'instagram' | 'facebook' | 'youtube' | 'generic'
): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  const clean = val.replace(/^@/, '');
  if (type === 'instagram') return `https://www.instagram.com/${clean}/`;
  if (type === 'facebook') return `https://www.facebook.com/${clean}/`;
  if (type === 'youtube') return `https://youtube.com/@${clean}`;
  return `https://${val}`;
}

export function SitePublicView({
  previewData,
  initialSlug,
  previewViewport = 'desktop',
  studioLogoFallback,
  onOpenClientArea,
  onOpenAdminLogin,
}: SitePublicViewProps) {
  const isPreview = Boolean(previewData);
  const [loading, setLoading] = useState(!previewData);
  const [published, setPublished] = useState(true);
  const [unpublishedName, setUnpublishedName] = useState('STAR STUDIO CAR');
  const [siteData, setSiteData] = useState<CmsSiteData | null>(previewData ?? null);
  const [loadError, setLoadError] = useState('');

  const [activeSlug, setActiveSlug] = useState<string>(initialSlug || '');
  const [openDropdownId, setOpenDropdownId] = useState<number | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Interactive UI states
  const [bannerIndex, setBannerIndex] = useState(0);
  const [serviceCat, setServiceCat] = useState('Todos');
  const [serviceSearch, setServiceSearch] = useState('');
  const [galleryCatId, setGalleryCatId] = useState<number | 'all'>('all');
  const [lightboxItem, setLightboxItem] = useState<CmsGalleryItem | null>(null);
  const [highlightedServiceId, setHighlightedServiceId] = useState<number | null>(null);
  const [copiedServiceId, setCopiedServiceId] = useState<number | null>(null);
  const deepLinkHandledRef = useRef(false);

  // Public solicitation & live agenda availability state
  const [leadTipo, setLeadTipo] = useState<'orcamento' | 'agendamento' | 'contato'>('orcamento');
  const [leadNome, setLeadNome] = useState('');
  const [leadTelefone, setLeadTelefone] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadVeiculo, setLeadVeiculo] = useState('');
  const [leadPlaca, setLeadPlaca] = useState('');
  const [leadServicoId, setLeadServicoId] = useState<string>('');
  const [leadServicoNome, setLeadServicoNome] = useState('');
  const [leadData, setLeadData] = useState<string>(() => getNextBusinessDayISO());
  const [leadHora, setLeadHora] = useState('09:00');
  const [leadMensagem, setLeadMensagem] = useState('');
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadError, setLeadError] = useState('');
  const [leadSuccessId, setLeadSuccessId] = useState<number | null>(null);
  const [agendaAvailability, setAgendaAvailability] = useState<PublicAgendaAvailability | null>(null);
  const [loadingAgenda, setLoadingAgenda] = useState(false);
  const [agendaRefreshKey, setAgendaRefreshKey] = useState(0);

  useEffect(() => {
    if (previewData) {
      setSiteData(previewData);
      setPublished(true);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetchPublicCmsSite()
      .then((res) => {
        if (cancelled) return;
        if (!res.published) {
          setPublished(false);
          setUnpublishedName(res.studioName || 'STAR STUDIO CAR');
          setSiteData(null);
        } else {
          setPublished(true);
          setSiteData({
            settings: res.settings,
            contact: res.contact,
            menus: res.menus,
            pages: res.pages,
            banners: res.banners,
            services: res.services,
            galleryCategories: res.galleryCategories,
            gallery: res.gallery,
            testimonials: res.testimonials,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Erro ao carregar o site.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [previewData]);

  useEffect(() => {
    if (initialSlug !== undefined) setActiveSlug(initialSlug);
  }, [initialSlug]);

  // Deep-link support for /?servico=<id> or #servico-<id>
  useEffect(() => {
    if (isPreview || !siteData || !published || deepLinkHandledRef.current || typeof window === 'undefined') {
      return;
    }
    const sp = new URLSearchParams(window.location.search);
    const paramId = sp.get('servico')?.trim();
    const hashMatch = window.location.hash.match(/^#servico-(\d+)$/);
    const rawId = paramId || hashMatch?.[1] || '';
    if (!rawId || !/^\d+$/.test(rawId)) return;

    const targetId = Number.parseInt(rawId, 10);
    const targetSrv = siteData.services.find((s) => s.idServicos === targetId);
    if (!targetSrv) return;

    deepLinkHandledRef.current = true;
    const targetPage =
      siteData.pages.find(
        (p) =>
          p.slug === 'servicos' &&
          p.sections.some((sec) => sec.tipo === 'servicos')
      ) ||
      siteData.pages.find((p) =>
        p.sections.some((sec) => sec.tipo === 'servicos' && !sec.config_json?.onlyFeatured)
      ) ||
      siteData.pages.find((p) => p.sections.some((sec) => sec.tipo === 'servicos'));

    if (targetPage && targetPage.slug !== activeSlug) {
      setActiveSlug(targetPage.slug);
    }
    setServiceCat('Todos');
    setServiceSearch('');
    setHighlightedServiceId(targetId);

    window.setTimeout(() => {
      const cardEl = document.getElementById(`servico-${targetId}`);
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 180);

    window.setTimeout(() => {
      setHighlightedServiceId((curr) => (curr === targetId ? null : curr));
    }, 4500);
  }, [isPreview, siteData, published, activeSlug]);

  // Load real-time agenda slot availability when visitor picks "Agendamento" & date
  useEffect(() => {
    if (leadTipo !== 'agendamento') return;
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(leadData) ? leadData : getNextBusinessDayISO();
    if (leadData !== targetDate) {
      setLeadData(targetDate);
      return;
    }

    if (isPreview) {
      setAgendaAvailability({
        ok: true,
        date: targetDate,
        dayOfWeek: 1,
        closed: false,
        message: 'Pré-visualização de horários da agenda do estúdio.',
        slots: [
          { time: '08:00', available: true },
          { time: '09:00', available: false, reason: 'ocupado' },
          { time: '10:00', available: true },
          { time: '11:00', available: true },
          { time: '13:30', available: false, reason: 'ocupado' },
          { time: '14:30', available: true },
          { time: '15:30', available: true },
          { time: '16:30', available: true },
          { time: '17:30', available: true },
        ],
      });
      return;
    }

    let cancelled = false;
    setLoadingAgenda(true);
    fetchPublicAgendaAvailability(targetDate)
      .then((res) => {
        if (cancelled) return;
        setAgendaAvailability(res);
        if (!res.closed && res.slots.length > 0) {
          const currentStillFree = res.slots.some((s) => s.time === leadHora && s.available);
          if (!currentStillFree) {
            const firstFree = res.slots.find((s) => s.available);
            setLeadHora(firstFree ? firstFree.time : '');
          }
        } else {
          setLeadHora('');
        }
      })
      .catch(() => {
        if (!cancelled) setAgendaAvailability(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingAgenda(false);
      });

    return () => {
      cancelled = true;
    };
  }, [leadTipo, leadData, isPreview, agendaRefreshKey]);

  // Dynamically load custom fonts if selected in CMS
  useEffect(() => {
    if (!siteData) return;
    const needed = [siteData.settings.tipografia_titulo, siteData.settings.tipografia_texto].filter(
      (f) => f && f !== 'Plus Jakarta Sans' && f !== 'DM Sans'
    );
    if (needed.length === 0) return;
    const id = 'star-cms-dynamic-fonts';
    const existing = document.getElementById(id) as HTMLLinkElement | null;
    const families = needed
      .map((f) => `family=${encodeURIComponent(f)}:wght@400;500;600;700;800`)
      .join('&');
    const href = `https://fonts.googleapis.com/css2?${families}&display=swap`;
    if (existing) {
      if (existing.href !== href) existing.href = href;
    } else {
      const link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }
  }, [siteData]);

  const currentPage: CmsPage | null = useMemo(() => {
    if (!siteData || siteData.pages.length === 0) return null;
    if (activeSlug) {
      const match = siteData.pages.find((p) => p.slug === activeSlug);
      if (match) return match;
    }
    return siteData.pages.find((p) => p.is_home) ?? siteData.pages[0] ?? null;
  }, [siteData, activeSlug]);

  // Sync live document SEO & favicon when running as the public site
  useEffect(() => {
    if (isPreview || !siteData || !published) return;
    const title = currentPage?.seo_title || siteData.settings.seo_title || siteData.contact.nome_fantasia;
    const desc = currentPage?.seo_description || siteData.settings.seo_description;
    if (title) document.title = title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && desc) metaDesc.setAttribute('content', desc);
    if (siteData.settings.favicon_url) {
      const fav = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
      if (fav) fav.href = siteData.settings.favicon_url;
    }
  }, [isPreview, siteData, published, currentPage]);

  // Auto-advance hero banner carousel when multiple active banners exist
  const activeBanners = useMemo(() => siteData?.banners ?? [], [siteData]);
  useEffect(() => {
    if (activeBanners.length <= 1) return;
    const timer = window.setInterval(() => {
      setBannerIndex((prev) => (prev + 1) % activeBanners.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [activeBanners.length]);

  const topMenus = useMemo(() => {
    if (!siteData) return [];
    return siteData.menus.filter((m) => !m.parent_id).sort((a, b) => a.ordem - b.ordem);
  }, [siteData]);

  const subMenusByParent = useMemo(() => {
    const map = new Map<number, CmsMenuItem[]>();
    if (!siteData) return map;
    for (const m of siteData.menus) {
      if (m.parent_id) {
        const list = map.get(m.parent_id) ?? [];
        list.push(m);
        map.set(m.parent_id, list);
      }
    }
    for (const [, list] of map) list.sort((a, b) => a.ordem - b.ordem);
    return map;
  }, [siteData]);

  const serviceCategories = useMemo(() => {
    if (!siteData) return ['Todos'];
    const cats = Array.from(new Set(siteData.services.map((s) => s.categoria).filter(Boolean)));
    return ['Todos', ...cats];
  }, [siteData]);

  const handleNavigateTarget = (urlOrSlug: string, target: '_self' | '_blank' = '_self', menuItem?: CmsMenuItem) => {
    setMobileDrawerOpen(false);
    setOpenDropdownId(null);

    if (menuItem?.tipo === 'portal_cliente' || urlOrSlug === '/?area=cliente') {
      if (!isPreview) onOpenClientArea();
      return;
    }
    if (menuItem?.tipo === 'pagina' && menuItem.page_slug) {
      setActiveSlug(menuItem.page_slug);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (urlOrSlug.startsWith('#')) {
      const el = document.getElementById(urlOrSlug.slice(1));
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }
    if (urlOrSlug.startsWith('/')) {
      const clean = urlOrSlug.replace(/^\/+/, '').split('?')[0];
      if (!clean) {
        const home = siteData?.pages.find((p) => p.is_home);
        if (home) setActiveSlug(home.slug);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const matchedPage = siteData?.pages.find((p) => p.slug === clean);
      if (matchedPage) {
        setActiveSlug(matchedPage.slug);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    if (/^https?:\/\//i.test(urlOrSlug)) {
      if (target === '_blank') {
        window.open(urlOrSlug, '_blank', 'noopener,noreferrer');
      } else {
        window.location.href = urlOrSlug;
      }
    }
  };

  const handleSelectServiceForQuote = (srv: CmsService) => {
    setLeadTipo('orcamento');
    setLeadServicoId(String(srv.idServicos));
    setLeadServicoNome(srv.nome);
    setLeadSuccessId(null);
    const formEl = document.getElementById('cms-public-form');
    if (formEl) {
      formEl.scrollIntoView({ behavior: 'smooth' });
    } else {
      const contatoPage = siteData?.pages.find(
        (p) => p.slug === 'contato' || p.sections.some((s) => s.tipo === 'orcamento')
      );
      if (contatoPage) {
        setActiveSlug(contatoPage.slug);
        window.setTimeout(() => {
          document.getElementById('cms-public-form')?.scrollIntoView({ behavior: 'smooth' });
        }, 120);
      }
    }
  };

  const buildServiceSharePayload = (srv: CmsService) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const shareUrl = `${origin}/?servico=${srv.idServicos}`;
    const showGlobalPrices = siteData?.settings.exibir_precos_site !== false;
    const priceLine =
      showGlobalPrices && srv.exibir_preco && srv.preco > 0
        ? `Valor: ${formatBRL(srv.preco_promocional ?? srv.preco)}`
        : 'Valor sob avaliação';
    const desc = (srv.descricao_site || srv.descricao || '').trim();
    const studioLabel = siteData?.contact.nome_fantasia || siteData?.contact.nome_empresa || 'STAR STUDIO CAR';
    const text = [
      `*${srv.nome}* — ${studioLabel}`,
      desc ? desc.slice(0, 140) : '',
      priceLine,
      `Confira o serviço: ${shareUrl}`,
    ]
      .filter(Boolean)
      .join('\n');
    return { shareUrl, text };
  };

  const handleShareService = async (srv: CmsService) => {
    const { shareUrl, text } = buildServiceSharePayload(srv);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: srv.nome,
          text,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const area = document.createElement('textarea');
        area.value = shareUrl;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.focus();
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopiedServiceId(srv.idServicos);
      window.setTimeout(() => {
        setCopiedServiceId((curr) => (curr === srv.idServicos ? null : curr));
      }, 2400);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const handleWhatsAppShareService = (srv: CmsService) => {
    const { text } = buildServiceSharePayload(srv);
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadError('');
    setLeadSuccessId(null);

    if (isPreview) {
      setLeadError('Modo pré-visualização: o envio real fica habilitado para visitantes no site publicado.');
      return;
    }

    if (leadTipo === 'agendamento') {
      if (!leadData) {
        setLeadError('Escolha a data desejada para o agendamento.');
        return;
      }
      if (agendaAvailability?.closed) {
        setLeadError(agendaAvailability.message || 'Estúdio fechado nesta data.');
        return;
      }
      if (!leadHora) {
        setLeadError('Selecione um horário disponível na agenda.');
        return;
      }
    }

    setLeadSubmitting(true);
    try {
      const res = await submitPublicSolicitacao({
        tipo: leadTipo,
        nome: leadNome,
        telefone: leadTelefone,
        email: leadEmail,
        veiculo: leadVeiculo,
        placa: leadPlaca,
        servico_id: leadServicoId ? Number(leadServicoId) : null,
        servico_nome: leadServicoNome,
        data_preferida: leadTipo === 'agendamento' ? leadData : '',
        hora_preferida: leadTipo === 'agendamento' ? leadHora : '',
        mensagem: leadMensagem,
      });
      setLeadSuccessId(res.id);
      setLeadMensagem('');
      if (leadTipo === 'agendamento') {
        setAgendaRefreshKey((k) => k + 1);
      }
    } catch (err) {
      setLeadError(err instanceof Error ? err.message : 'Não foi possível enviar sua solicitação.');
    } finally {
      setLeadSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="keep-light-surface flex min-h-screen w-full items-center justify-center overflow-x-clip bg-[#F5F6F8] px-4 text-[#111418]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#111418] border-t-transparent" />
          <p className="mt-3 text-sm font-medium text-[#525B67]">Carregando site do estúdio...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="keep-light-surface flex min-h-screen w-full items-center justify-center overflow-x-clip bg-[#F5F6F8] px-4 text-[#111418]">
        <div className="w-full max-w-md rounded-xl border border-[#E3E6EC] bg-white p-6 text-center sm:p-7">
          <h1 className="font-display text-lg font-bold">Não foi possível carregar o site</h1>
          <p className="mt-2 text-sm text-[#525B67]">{loadError}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onOpenClientArea}
              className="rounded-lg bg-[#111418] px-4 py-2.5 text-xs font-semibold text-white"
            >
              Área do Cliente
            </button>
            <button
              type="button"
              onClick={onOpenAdminLogin}
              className="rounded-lg border border-[#DCE0E6] bg-white px-4 py-2.5 text-xs font-semibold text-[#111418]"
            >
              Painel Administrativo
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!published || !siteData) {
    return (
      <div className="keep-light-surface flex min-h-screen w-full items-center justify-center overflow-x-clip bg-[#F5F6F8] px-4 py-10 text-[#111418]">
        <div className="w-full max-w-lg rounded-2xl border border-[#E3E6EC] bg-white p-6 text-center shadow-xs sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl bg-[#111418] p-2.5 text-white">
            <BrandMark src={studioLogoFallback} alt={unpublishedName} className="h-full w-full" />
          </div>
          <h1 className="mt-4 font-display text-xl font-extrabold tracking-tight text-[#111418] sm:text-2xl">
            {unpublishedName}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#525B67]">
            Nosso site institucional está temporariamente em atualização. Você ainda pode acessar a
            Área do Cliente ou o Painel Administrativo abaixo.
          </p>
          <div className="mt-6 flex flex-col items-stretch justify-center gap-2.5 sm:flex-row sm:items-center sm:gap-3">
            <button
              type="button"
              onClick={onOpenClientArea}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#111418] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#232932]"
            >
              <UserCheck className="h-4 w-4" />
              <span>Área do Cliente</span>
            </button>
            <button
              type="button"
              onClick={onOpenAdminLogin}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-5 text-xs font-semibold text-[#111418] transition-colors hover:bg-[#F0F2F5]"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Acesso Administrativo</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { settings, contact, galleryCategories, gallery, testimonials, services } = siteData;
  const primaryColor = settings.cor_primaria || '#111418';
  const secondaryColor = settings.cor_secundaria || '#9A5B13';
  const bgColor = settings.cor_fundo || '#F5F6F8';
  const showCatalogPrices = settings.exibir_precos_site !== false;
  const btnShape = settings.estilo_botao || 'rounded-lg';
  const logoSrc = settings.logo_url || studioLogoFallback || '';
  const studioTitle = contact.nome_fantasia || contact.nome_empresa || 'STAR STUDIO CAR';

  const sectionSpacingClass =
    settings.espacamento_secoes === 'compacto'
      ? 'py-10 sm:py-12'
      : settings.espacamento_secoes === 'amplo'
        ? 'py-16 sm:py-24'
        : 'py-12 sm:py-16';

  const headerIsDark = settings.layout_cabecalho === 'dark';
  const isMobilePreview = previewViewport === 'mobile';
  const whatsappDigits = cleanPhoneDigits(contact.whatsapp || contact.telefone);
  const googleReviewsUrl = getGoogleReviewsUrl(contact.google_business, contact.maps_url);
  const fullAddress = [
    contact.rua,
    contact.numero,
    contact.complemento,
    contact.bairro,
    contact.cidade && contact.uf ? `${contact.cidade} - ${contact.uf}` : contact.cidade,
    contact.cep,
  ]
    .filter(Boolean)
    .join(', ');

  const fontStyle: React.CSSProperties = {
    fontFamily: `"${settings.tipografia_texto || 'DM Sans'}", system-ui, sans-serif`,
    backgroundColor: bgColor,
    backgroundImage: settings.imagem_fundo_url ? `url("${settings.imagem_fundo_url}")` : undefined,
    backgroundSize: settings.imagem_fundo_url ? 'cover' : undefined,
    backgroundAttachment: settings.imagem_fundo_url ? 'scroll' : undefined,
  };

  const headingFontStyle: React.CSSProperties = {
    fontFamily: `"${settings.tipografia_titulo || 'Plus Jakarta Sans'}", system-ui, sans-serif`,
  };

  const pxClass = isMobilePreview ? 'px-4' : 'px-4 sm:px-8';

  const renderSection = (sec: CmsPageSection) => {
    switch (sec.tipo) {
      case 'banners': {
        const currentBanner: CmsBanner | undefined = activeBanners[bannerIndex] ?? activeBanners[0];
        if (!currentBanner) return null;
        return (
          <section key={sec.id} className="relative overflow-hidden bg-[#0F131A] text-white">
            <div
              className={`relative w-full ${
                isMobilePreview ? 'min-h-[380px]' : 'min-h-[380px] sm:min-h-[540px]'
              }`}
            >
              {currentBanner.imagem_url && (
                <img
                  src={currentBanner.imagem_url}
                  alt={currentBanner.titulo}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-55 transition-opacity duration-500"
                />
              )}
              <div
                className="absolute inset-0"
                style={{
                  background: `linear-gradient(95deg, ${primaryColor}F0 0%, ${primaryColor}BF 48%, ${primaryColor}4D 100%)`,
                }}
              />
              <div
                className={`relative mx-auto flex max-w-[1280px] flex-col justify-center ${pxClass} ${
                  isMobilePreview
                    ? 'min-h-[380px] py-10'
                    : 'min-h-[380px] py-10 sm:min-h-[540px] sm:py-14'
                }`}
              >
                {currentBanner.subtitulo && (
                  <p
                    className="text-[11px] font-bold tracking-[0.16em] uppercase"
                    style={{ color: '#F3C78B' }}
                  >
                    {currentBanner.subtitulo}
                  </p>
                )}
                <h1
                  style={headingFontStyle}
                  className={`mt-2.5 max-w-2xl break-words font-extrabold tracking-tight text-white ${
                    isMobilePreview
                      ? 'text-2xl leading-tight'
                      : 'text-2xl leading-[1.12] sm:mt-3 sm:text-5xl sm:leading-[1.08]'
                  }`}
                >
                  {currentBanner.titulo}
                </h1>
                {currentBanner.descricao && (
                  <p
                    className={`mt-3 max-w-xl leading-relaxed text-white/85 ${
                      isMobilePreview ? 'text-sm' : 'text-sm sm:mt-4 sm:text-base'
                    }`}
                  >
                    {currentBanner.descricao}
                  </p>
                )}
                <div
                  className={`mt-6 flex flex-wrap items-center gap-2.5 ${
                    isMobilePreview ? 'flex-col items-stretch' : 'flex-col items-stretch sm:mt-7 sm:flex-row sm:items-center sm:gap-3'
                  }`}
                >
                  {currentBanner.botao_texto && (
                    <button
                      type="button"
                      onClick={() => handleNavigateTarget(currentBanner.botao_link || '/contato')}
                      style={{ backgroundColor: secondaryColor }}
                      className={`inline-flex h-11 items-center justify-center gap-2 px-5 text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 ${btnShape}`}
                    >
                      <span className="truncate">{currentBanner.botao_texto}</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleNavigateTarget('/servicos')}
                    className={`inline-flex h-11 items-center justify-center border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white whitespace-nowrap shrink-0 backdrop-blur-xs transition-colors hover:bg-white/20 ${btnShape}`}
                  >
                    Explorar Serviços
                  </button>
                </div>

                {activeBanners.length > 1 && (
                  <div className="mt-6 flex items-center gap-2 sm:mt-8">
                    <button
                      type="button"
                      aria-label="Banner anterior"
                      onClick={() =>
                        setBannerIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length)
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/25 text-white hover:bg-black/50"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    {activeBanners.map((b, idx) => (
                      <button
                        key={b.id}
                        type="button"
                        aria-label={`Ir para banner ${idx + 1}`}
                        onClick={() => setBannerIndex(idx)}
                        className={`h-2 rounded-full transition-all ${
                          idx === bannerIndex ? 'w-7 bg-white' : 'w-2 bg-white/40 hover:bg-white/70'
                        }`}
                      />
                    ))}
                    <button
                      type="button"
                      aria-label="Próximo banner"
                      onClick={() => setBannerIndex((prev) => (prev + 1) % activeBanners.length)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/25 text-white hover:bg-black/50"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      }

      case 'servicos': {
        const onlyFeatured = Boolean(sec.config_json?.onlyFeatured);
        const maxItems = Number(sec.config_json?.maxItems ?? 0);
        const query = serviceSearch.trim().toLowerCase();
        const showServiceHighlights = settings.exibir_destaques_servicos !== false;
        const featuredServices = showServiceHighlights ? services.filter((s) => s.destaque) : [];

        let filtered = services.filter((s) => {
          if (onlyFeatured && showServiceHighlights && !s.destaque) return false;
          if (serviceCat !== 'Todos' && s.categoria !== serviceCat) return false;
          if (
            query &&
            !s.nome.toLowerCase().includes(query) &&
            !s.descricao.toLowerCase().includes(query) &&
            !s.descricao_site.toLowerCase().includes(query) &&
            !s.categoria.toLowerCase().includes(query)
          ) {
            return false;
          }
          return true;
        });
        if (onlyFeatured && showServiceHighlights && filtered.length === 0) {
          filtered = services;
        }
        if (maxItems > 0 && serviceCat === 'Todos' && !query) {
          filtered = filtered.slice(0, maxItems);
        }

        const showSpotlightStrip =
          showServiceHighlights &&
          !onlyFeatured &&
          serviceCat === 'Todos' &&
          !query &&
          featuredServices.length > 0;

        const renderServiceCard = (srv: CmsService, keyPrefix: string, isSpotlight = false) => {
          const hasPromo =
            srv.preco_promocional !== null &&
            srv.preco_promocional > 0 &&
            srv.preco_promocional < srv.preco;
          const isHighlighted = highlightedServiceId === srv.idServicos;
          const isFeaturedCard = showServiceHighlights && srv.destaque;
          const isCopied = copiedServiceId === srv.idServicos;
          return (
            <article
              key={`${keyPrefix}-${srv.idServicos}`}
              id={isSpotlight ? undefined : `servico-${srv.idServicos}`}
              style={
                isHighlighted || isFeaturedCard
                  ? { borderColor: isHighlighted ? secondaryColor : `${secondaryColor}66` }
                  : undefined
              }
              className={`flex flex-col overflow-hidden rounded-xl border transition-all ${
                isHighlighted
                  ? 'bg-white ring-2 ring-offset-2 ring-[#9A5B13]/40'
                  : isFeaturedCard
                    ? 'bg-[#FFFDF9] shadow-xs hover:shadow-sm'
                    : 'border-[#E3E6EC] bg-white hover:border-[#CBD2DC]'
              }`}
            >
              {srv.imagem_url && (
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#111418]">
                  <img
                    src={srv.imagem_url}
                    alt={srv.nome}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                  />
                  {isFeaturedCard && (
                    <span
                      style={{ backgroundColor: secondaryColor }}
                      className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[10px] font-bold tracking-wide text-white uppercase"
                    >
                      <Star className="h-3 w-3 fill-white" />
                      <span>Destaque</span>
                    </span>
                  )}
                </div>
              )}
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#6E7785]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span style={{ color: secondaryColor }}>{srv.categoria}</span>
                    {!srv.imagem_url && isFeaturedCard && (
                      <span
                        style={{ backgroundColor: secondaryColor }}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase"
                      >
                        <Star className="h-2.5 w-2.5 fill-white" />
                        <span>Destaque</span>
                      </span>
                    )}
                  </div>
                  {srv.manutencao_obrigatoria && srv.intervalos_meses && (
                    <span>Revisão {srv.intervalos_meses}m</span>
                  )}
                </div>
                <h3
                  style={{ ...headingFontStyle, color: primaryColor }}
                  className="mt-1.5 text-base font-bold leading-snug"
                >
                  {srv.nome}
                </h3>
                <p className="mt-2 line-clamp-3 flex-1 text-xs leading-relaxed text-[#525B67]">
                  {srv.descricao_site ||
                    srv.descricao ||
                    'Execução técnica com insumos de alta performance e inspeção final.'}
                </p>

                <div className="mt-5 flex items-end justify-between gap-2 border-t border-[#ECEFF3] pt-4">
                  <div className="min-w-0">
                    {showCatalogPrices && srv.exibir_preco && srv.preco > 0 ? (
                      <div>
                        {hasPromo ? (
                          <>
                            <span className="block text-[11px] text-[#6E7785] line-through tabular-nums">
                              {formatBRL(srv.preco)}
                            </span>
                            <span
                              className="font-display text-lg font-extrabold tabular-nums"
                              style={{ color: secondaryColor }}
                            >
                              {formatBRL(srv.preco_promocional!)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="block text-[10px] font-medium text-[#6E7785] uppercase">
                              A partir de
                            </span>
                            <span
                              className="font-display text-lg font-extrabold tabular-nums"
                              style={{ color: primaryColor }}
                            >
                              {formatBRL(srv.preco)}
                            </span>
                          </>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-[#525B67]">
                        Sob avaliação
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleWhatsAppShareService(srv)}
                      aria-label={`Compartilhar ${srv.nome} no WhatsApp`}
                      title="Enviar serviço no WhatsApp"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#BCE2CB] bg-[#E7F3EC] text-[#0E7A46] transition-colors hover:bg-[#D5ECDF]"
                    >
                      <MessageCircle className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareService(srv)}
                      aria-label={`Copiar link de ${srv.nome}`}
                      title={isCopied ? 'Link copiado!' : 'Compartilhar / copiar link'}
                      className={`inline-flex h-9 items-center justify-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                        isCopied
                          ? 'border-[#BCE2CB] bg-[#E7F3EC] text-[#0E7A46]'
                          : 'border-[#DCE0E6] bg-[#FAFBFD] text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Copiado</span>
                        </>
                      ) : (
                        <Share2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectServiceForQuote(srv)}
                      style={{ backgroundColor: primaryColor }}
                      className={`inline-flex h-9 items-center gap-1.5 px-3.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 ${btnShape}`}
                    >
                      <span>Solicitar</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        };

        return (
          <section key={sec.id} id="servicos" className={`${sectionSpacingClass} bg-white/95`}>
            <div className={`mx-auto max-w-[1280px] ${pxClass}`}>
              <div
                className={`flex flex-col gap-4 ${
                  isMobilePreview ? '' : 'md:flex-row md:items-end md:justify-between'
                }`}
              >
                <div className="min-w-0">
                  <span
                    className="text-xs font-bold tracking-wider uppercase"
                    style={{ color: secondaryColor }}
                  >
                    Catálogo Especializado
                  </span>
                  <h2
                    style={{ ...headingFontStyle, color: primaryColor }}
                    className={`mt-1 font-extrabold tracking-tight ${
                      isMobilePreview ? 'text-xl' : 'text-2xl sm:text-3xl'
                    }`}
                  >
                    {sec.titulo || 'Serviços e Pacotes'}
                  </h2>
                  {sec.subtitulo && (
                    <p className="mt-1.5 max-w-2xl text-sm text-[#525B67]">{sec.subtitulo}</p>
                  )}
                </div>

                {settings.exibir_busca_servicos && (
                  <div className={`relative w-full ${isMobilePreview ? '' : 'md:w-72'}`}>
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6E7785]" />
                    <input
                      type="search"
                      value={serviceSearch}
                      onChange={(e) => setServiceSearch(e.target.value)}
                      placeholder="Buscar serviço ou tratamento..."
                      className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] pr-3 pl-9 text-sm text-[#111418] outline-none focus:border-[#9A5B13]"
                    />
                  </div>
                )}
              </div>

              {showSpotlightStrip && (
                <div className="mt-6 rounded-2xl border border-[#ECE4D8] bg-[#FBF8F3] p-4 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Star
                        className="h-4 w-4 shrink-0"
                        style={{ color: secondaryColor, fill: secondaryColor }}
                      />
                      <h3
                        style={{ ...headingFontStyle, color: primaryColor }}
                        className="text-sm font-extrabold tracking-tight uppercase sm:text-base"
                      >
                        Destaques e Pacotes Recomendados
                      </h3>
                    </div>
                    <span className="text-[11px] font-semibold text-[#6E7785]">
                      Seleção especial do estúdio
                    </span>
                  </div>
                  <div
                    className={`mt-4 grid gap-4 sm:gap-5 ${
                      isMobilePreview
                        ? 'grid-cols-1'
                        : featuredServices.length === 1
                          ? 'grid-cols-1 max-w-xl'
                          : featuredServices.length === 2
                            ? 'grid-cols-1 sm:grid-cols-2'
                            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                    }`}
                  >
                    {featuredServices.map((srv) => renderServiceCard(srv, 'spotlight', true))}
                  </div>
                </div>
              )}

              {/* Category Filter Strip (horizontal touch scroll on mobile) */}
              <div className="mt-5 flex items-center gap-2 overflow-x-auto border-b border-[#ECEFF3] pb-3.5 sm:mt-6 sm:flex-wrap sm:overflow-visible sm:pb-4">
                {serviceCategories.map((cat) => {
                  const active = cat === serviceCat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setServiceCat(cat)}
                      style={
                        active
                          ? { backgroundColor: primaryColor, color: '#FFFFFF', borderColor: primaryColor }
                          : undefined
                      }
                      className={`h-8 shrink-0 rounded-lg border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? ''
                          : 'border-[#E3E6EC] bg-[#FAFBFD] text-[#525B67] hover:bg-[#F0F2F5] hover:text-[#111418]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              {filtered.length === 0 ? (
                <div className="mt-8 rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-8 text-center text-sm text-[#525B67]">
                  Nenhum serviço encontrado para o filtro selecionado.
                </div>
              ) : (
                <div
                  className={`mt-6 grid gap-4 sm:mt-8 sm:gap-5 ${
                    isMobilePreview ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  {filtered.map((srv) => renderServiceCard(srv, 'catalog', false))}
                </div>
              )}

              {onlyFeatured && services.length > filtered.length && (
                <div className="mt-8 text-center">
                  <button
                    type="button"
                    onClick={() => handleNavigateTarget('/servicos')}
                    className={`inline-flex h-10 items-center gap-2 border border-[#DCE0E6] bg-white px-5 text-xs font-semibold text-[#111418] hover:bg-[#FAFBFD] ${btnShape}`}
                  >
                    <span>Ver todos os {services.length} serviços disponíveis</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'sobre': {
        const imgPrimary = sec.imagem_url || settings.sobre_imagem_principal;
        const imgSecondary = settings.sobre_imagem_secundaria;
        return (
          <section key={sec.id} id="empresa" className={sectionSpacingClass}>
            <div className={`mx-auto max-w-[1280px] ${pxClass}`}>
              <div
                className={`grid items-center gap-8 sm:gap-10 ${
                  isMobilePreview ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12'
                }`}
              >
                <div className={`min-w-0 ${isMobilePreview ? '' : 'lg:col-span-6'}`}>
                  <span
                    className="text-xs font-bold tracking-wider uppercase"
                    style={{ color: secondaryColor }}
                  >
                    {settings.sobre_subtitulo || sec.subtitulo || 'Sobre a Empresa'}
                  </span>
                  <h2
                    style={{ ...headingFontStyle, color: primaryColor }}
                    className={`mt-1.5 font-extrabold tracking-tight ${
                      isMobilePreview ? 'text-xl' : 'text-2xl sm:text-3xl'
                    }`}
                  >
                    {settings.sobre_titulo || sec.titulo}
                  </h2>
                  <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#3B424D] sm:text-base">
                    {sec.conteudo_texto || settings.sobre_historia}
                  </p>
                  {settings.sobre_missao && (
                    <div className="mt-5 rounded-xl border border-[#E3E6EC] bg-white p-4">
                      <p className="text-xs font-bold uppercase text-[#6E7785]">Nosso Compromisso</p>
                      <p className="mt-1 text-sm text-[#111418]">{settings.sobre_missao}</p>
                    </div>
                  )}

                  {/* Stats row */}
                  <div className="mt-6 grid grid-cols-3 gap-2 border-t border-[#E3E6EC] pt-5 sm:gap-3">
                    <div className="min-w-0">
                      <p
                        style={{ ...headingFontStyle, color: primaryColor }}
                        className="break-words text-base font-extrabold leading-tight tabular-nums sm:text-xl"
                      >
                        {settings.sobre_anos_mercado || '8+ anos'}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-tight text-[#6E7785]">Experiência</p>
                    </div>
                    <div className="min-w-0">
                      <p
                        style={{ ...headingFontStyle, color: primaryColor }}
                        className="break-words text-base font-extrabold leading-tight tabular-nums sm:text-xl"
                      >
                        {settings.sobre_veiculos_atendidos || '2.400+'}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-tight text-[#6E7785]">
                        Projetos entregues
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p
                        style={{ ...headingFontStyle, color: secondaryColor }}
                        className="break-words text-base font-extrabold leading-tight tabular-nums sm:text-xl"
                      >
                        {settings.sobre_satisfacao || '99,4%'}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-tight text-[#6E7785]">
                        Avaliação média
                      </p>
                    </div>
                  </div>

                  {settings.sobre_diferenciais.length > 0 && (
                    <div className="mt-6 space-y-3">
                      {settings.sobre_diferenciais.map((dif, i) => (
                        <div key={i} className="flex items-start gap-3">
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0"
                            style={{ color: secondaryColor }}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#111418]">{dif.titulo}</p>
                            <p className="text-xs leading-relaxed text-[#525B67]">{dif.descricao}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className={`min-w-0 ${isMobilePreview ? '' : 'lg:col-span-6'}`}>
                  <div className="grid gap-4 sm:grid-cols-12">
                    {imgPrimary && (
                      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-[#111418] sm:col-span-12">
                        <img
                          src={imgPrimary}
                          alt={settings.sobre_titulo || studioTitle}
                          referrerPolicy="no-referrer"
                          className="aspect-[16/10] w-full object-cover"
                        />
                      </div>
                    )}
                    {imgSecondary && (
                      <div className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-[#111418] sm:col-span-12">
                        <img
                          src={imgSecondary}
                          alt="Estrutura interna de detalhamento"
                          referrerPolicy="no-referrer"
                          className="aspect-[16/7] w-full object-cover"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      }

      case 'galeria': {
        const maxItems = Number(sec.config_json?.maxItems ?? 0);
        let items = gallery.filter((g) => galleryCatId === 'all' || g.category_id === galleryCatId);
        if (maxItems > 0 && galleryCatId === 'all') {
          items = items.slice(0, maxItems);
        }

        return (
          <section key={sec.id} id="galeria" className={`${sectionSpacingClass} bg-white/95`}>
            <div className={`mx-auto max-w-[1280px] ${pxClass}`}>
              <div
                className={`flex flex-col gap-4 ${
                  isMobilePreview ? '' : 'sm:flex-row sm:items-end sm:justify-between'
                }`}
              >
                <div className="min-w-0">
                  <span
                    className="text-xs font-bold tracking-wider uppercase"
                    style={{ color: secondaryColor }}
                  >
                    Portfólio Real
                  </span>
                  <h2
                    style={{ ...headingFontStyle, color: primaryColor }}
                    className={`mt-1 font-extrabold tracking-tight ${
                      isMobilePreview ? 'text-xl' : 'text-2xl sm:text-3xl'
                    }`}
                  >
                    {sec.titulo || 'Galeria de Resultados'}
                  </h2>
                  {sec.subtitulo && <p className="mt-1 text-sm text-[#525B67]">{sec.subtitulo}</p>}
                </div>

                {galleryCategories.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
                    <button
                      type="button"
                      onClick={() => setGalleryCatId('all')}
                      style={
                        galleryCatId === 'all'
                          ? { backgroundColor: primaryColor, color: '#fff', borderColor: primaryColor }
                          : undefined
                      }
                      className={`h-8 shrink-0 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap ${
                        galleryCatId === 'all'
                          ? ''
                          : 'border-[#E3E6EC] bg-[#FAFBFD] text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      Todas
                    </button>
                    {galleryCategories.map((c) => {
                      const active = galleryCatId === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setGalleryCatId(c.id)}
                          style={
                            active
                              ? { backgroundColor: primaryColor, color: '#fff', borderColor: primaryColor }
                              : undefined
                          }
                          className={`h-8 shrink-0 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap ${
                            active
                              ? ''
                              : 'border-[#E3E6EC] bg-[#FAFBFD] text-[#525B67] hover:text-[#111418]'
                          }`}
                        >
                          {c.nome}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div
                className={`mt-6 grid gap-4 sm:mt-8 sm:gap-5 ${
                  isMobilePreview ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {items.map((item) => {
                  const hasPair =
                    item.is_antes_depois && Boolean(item.imagem_antes_url) && Boolean(item.imagem_depois_url);

                  return (
                    <article
                      key={item.id}
                      className="overflow-hidden rounded-xl border border-[#E3E6EC] bg-white"
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#111418]">
                        {hasPair ? (
                          <BeforeAfterSlider
                            beforeUrl={item.imagem_antes_url}
                            afterUrl={item.imagem_depois_url}
                            alt={item.titulo}
                            accentColor={secondaryColor}
                            aspectClassName="aspect-[4/3]"
                            onExpand={() => setLightboxItem(item)}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setLightboxItem(item)}
                            className="block h-full w-full text-left"
                          >
                            <img
                              src={item.imagem_url}
                              alt={item.titulo}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                            />
                          </button>
                        )}
                      </div>
                      <div className="p-4">
                        <p className="text-[11px] font-semibold" style={{ color: secondaryColor }}>
                          {item.category_nome} · {item.galeria_nome}
                        </p>
                        <h3 className="mt-1 font-display text-sm font-bold text-[#111418]">
                          {item.titulo}
                        </h3>
                        {item.descricao && (
                          <p className="mt-1 line-clamp-2 text-xs text-[#525B67]">{item.descricao}</p>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
        );
      }

      case 'depoimentos': {
        if (testimonials.length === 0 && !googleReviewsUrl) return null;
        return (
          <section key={sec.id} id="depoimentos" className={sectionSpacingClass}>
            <div className={`mx-auto max-w-[1280px] ${pxClass}`}>
              <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div className="max-w-2xl">
                  <span
                    className="text-xs font-bold tracking-wider uppercase"
                    style={{ color: secondaryColor }}
                  >
                    Avaliações Verificadas
                  </span>
                  <h2
                    style={{ ...headingFontStyle, color: primaryColor }}
                    className={`mt-1 font-extrabold tracking-tight ${
                      isMobilePreview ? 'text-xl' : 'text-2xl sm:text-3xl'
                    }`}
                  >
                    {sec.titulo || 'Avaliações de Clientes'}
                  </h2>
                  {sec.subtitulo && <p className="mt-1.5 text-sm text-[#525B67]">{sec.subtitulo}</p>}
                </div>
              </div>

              {googleReviewsUrl && (
                <div className="mt-6 flex flex-col gap-4 rounded-2xl border border-[#E3E6EC] bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-6">
                  <div className="flex items-start gap-3.5">
                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] font-display text-lg font-black"
                      aria-hidden="true"
                    >
                      <span className="bg-gradient-to-br from-[#4285F4] via-[#EA4335] to-[#34A853] bg-clip-text text-transparent">
                        G
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-extrabold text-[#111418] sm:text-base">
                          Avaliações Reais no Google
                        </span>
                        <div className="flex items-center gap-0.5 text-[#D97706]" aria-label="Avaliação no Google">
                          {Array.from({ length: 5 }).map((_, idx) => (
                            <Star key={idx} className="h-3.5 w-3.5 fill-current" />
                          ))}
                        </div>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#525B67]">
                        Confira os comentários reais publicados pelos clientes da {studioTitle} diretamente no Google.
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <a
                      href={googleReviewsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ backgroundColor: primaryColor }}
                      className={`inline-flex h-10 items-center gap-1.5 px-4 text-xs font-semibold text-white whitespace-nowrap transition-opacity hover:opacity-90 ${btnShape}`}
                    >
                      <span>Ver avaliações no Google</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <a
                      href={googleReviewsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex h-10 items-center gap-1.5 border border-[#DCE0E6] bg-[#FAFBFD] px-4 text-xs font-semibold text-[#111418] whitespace-nowrap hover:bg-[#F0F2F5] ${btnShape}`}
                    >
                      <Star className="h-3.5 w-3.5 text-[#D97706]" />
                      <span>Avaliar no Google</span>
                    </a>
                  </div>
                </div>
              )}

              {testimonials.length > 0 && (
                <div
                  className={`mt-6 grid gap-4 sm:mt-8 sm:gap-5 ${
                    isMobilePreview ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-3'
                  }`}
                >
                  {testimonials.map((t) => (
                    <blockquote
                      key={t.id}
                      className="flex flex-col justify-between rounded-xl border border-[#E3E6EC] bg-white p-5 sm:p-6"
                    >
                      <div>
                        <div className="flex items-center gap-0.5 text-[#D97706]" aria-label={`${t.nota} estrelas`}>
                          {Array.from({ length: 5 }).map((_, idx) => (
                            <Star
                              key={idx}
                              className={`h-4 w-4 ${idx < t.nota ? 'fill-current' : 'text-[#DCE0E6]'}`}
                            />
                          ))}
                        </div>
                        <p className="mt-3.5 text-sm leading-relaxed text-[#3B424D]">“{t.texto}”</p>
                      </div>
                      <footer className="mt-5 border-t border-[#ECEFF3] pt-3.5">
                        <p className="font-display text-sm font-bold text-[#111418]">{t.cliente_nome}</p>
                        {(t.veiculo || t.servico) && (
                          <p className="mt-0.5 text-xs text-[#6E7785]">
                            {[t.veiculo, t.servico].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </footer>
                    </blockquote>
                  ))}
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'contato': {
        const embedSrc =
          contact.mapa_embed_url ||
          (contact.exibir_mapa ? buildGoogleMapsEmbed(contact.maps_url, fullAddress) : '');

        return (
          <section key={sec.id} id="contato" className={`${sectionSpacingClass} bg-white/95`}>
            <div className={`mx-auto max-w-[1280px] ${pxClass}`}>
              <div
                className={`grid gap-6 sm:gap-8 ${isMobilePreview ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12'}`}
              >
                <div className={`min-w-0 ${isMobilePreview ? '' : 'lg:col-span-5'}`}>
                  <span
                    className="text-xs font-bold tracking-wider uppercase"
                    style={{ color: secondaryColor }}
                  >
                    Atendimento Direto
                  </span>
                  <h2
                    style={{ ...headingFontStyle, color: primaryColor }}
                    className={`mt-1 font-extrabold tracking-tight ${
                      isMobilePreview ? 'text-xl' : 'text-2xl sm:text-3xl'
                    }`}
                  >
                    {sec.titulo || 'Fale com o Estúdio'}
                  </h2>
                  {sec.subtitulo && <p className="mt-1.5 text-sm text-[#525B67]">{sec.subtitulo}</p>}

                  <div className="mt-5 space-y-4 sm:mt-6">
                    {(contact.telefone || contact.whatsapp) && (
                      <div className="flex items-start gap-3">
                        <Phone className="mt-0.5 h-4 w-4 shrink-0" style={{ color: secondaryColor }} />
                        <div className="min-w-0 text-sm">
                          <p className="font-semibold text-[#111418]">Telefone & WhatsApp</p>
                          <p className="break-words text-[#525B67]">
                            {[contact.telefone, contact.whatsapp].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                      </div>
                    )}
                    {contact.email && (
                      <div className="flex items-start gap-3">
                        <Mail className="mt-0.5 h-4 w-4 shrink-0" style={{ color: secondaryColor }} />
                        <div className="min-w-0 text-sm">
                          <p className="font-semibold text-[#111418]">E-mail Comercial</p>
                          <p className="break-all text-[#525B67]">{contact.email}</p>
                        </div>
                      </div>
                    )}
                    {fullAddress && (
                      <div className="flex items-start gap-3">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0" style={{ color: secondaryColor }} />
                        <div className="min-w-0 text-sm">
                          <p className="font-semibold text-[#111418]">Endereço</p>
                          <p className="break-words text-[#525B67]">{fullAddress}</p>
                        </div>
                      </div>
                    )}
                    {contact.horarios_atendimento && (
                      <div className="flex items-start gap-3">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0" style={{ color: secondaryColor }} />
                        <div className="min-w-0 text-sm">
                          <p className="font-semibold text-[#111418]">Horários</p>
                          <p className="whitespace-pre-line break-words text-[#525B67]">
                            {contact.horarios_atendimento}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-6 flex flex-wrap gap-2.5">
                    {whatsappDigits && (
                      <a
                        href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
                          contact.mensagem_whatsapp_padrao || 'Olá! Gostaria de falar com o estúdio.'
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex h-10 items-center gap-2 bg-[#0E7A46] px-4 text-xs font-semibold text-white whitespace-nowrap ${btnShape}`}
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>Chamar no WhatsApp</span>
                      </a>
                    )}
                    {contact.instagram && (
                      <a
                        href={resolveSocialUrl(contact.instagram, 'instagram')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex h-10 items-center gap-1.5 border border-[#DCE0E6] bg-white px-4 text-xs font-semibold text-[#111418] hover:bg-[#FAFBFD] ${btnShape}`}
                      >
                        <Instagram className="h-4 w-4 text-[#E1306C]" />
                        <span>Instagram</span>
                      </a>
                    )}
                    {contact.facebook && (
                      <a
                        href={resolveSocialUrl(contact.facebook, 'facebook')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex h-10 items-center gap-1.5 border border-[#DCE0E6] bg-white px-4 text-xs font-semibold text-[#111418] hover:bg-[#FAFBFD] ${btnShape}`}
                      >
                        <Facebook className="h-4 w-4 text-[#1877F2]" />
                        <span>Facebook</span>
                      </a>
                    )}
                    {contact.youtube && (
                      <a
                        href={resolveSocialUrl(contact.youtube, 'youtube')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex h-10 items-center gap-1.5 border border-[#DCE0E6] bg-white px-4 text-xs font-semibold text-[#111418] hover:bg-[#FAFBFD] ${btnShape}`}
                      >
                        <Youtube className="h-4 w-4 text-[#FF0000]" />
                        <span>YouTube</span>
                      </a>
                    )}
                    {contact.website && !contact.website.includes('instagram.com') && (
                      <a
                        href={resolveSocialUrl(contact.website, 'generic')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex h-10 items-center gap-1.5 border border-[#DCE0E6] bg-white px-4 text-xs font-semibold text-[#111418] hover:bg-[#FAFBFD] ${btnShape}`}
                      >
                        <Globe className="h-4 w-4 text-[#6E7785]" />
                        <span>Website</span>
                      </a>
                    )}
                    {googleReviewsUrl && (
                      <a
                        href={googleReviewsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex h-10 items-center gap-1.5 border border-[#E6C596] bg-[#FBF4EB] px-4 text-xs font-semibold text-[#9A5B13] hover:bg-[#F5E8D5] ${btnShape}`}
                      >
                        <Star className="h-3.5 w-3.5 fill-current text-[#D97706]" />
                        <span>Avaliações no Google</span>
                      </a>
                    )}
                    {contact.maps_url && (
                      <a
                        href={contact.maps_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex h-10 items-center gap-1.5 border border-[#DCE0E6] bg-white px-4 text-xs font-semibold text-[#111418] hover:bg-[#FAFBFD] ${btnShape}`}
                      >
                        <MapPin className="h-3.5 w-3.5 text-[#0E7A46]" />
                        <span>Ver no Maps</span>
                      </a>
                    )}
                  </div>
                </div>

                {contact.exibir_mapa && embedSrc && (
                  <div className={`min-w-0 ${isMobilePreview ? '' : 'lg:col-span-7'}`}>
                    <div
                      className={`w-full overflow-hidden rounded-xl border border-[#E3E6EC] bg-[#F0F2F5] ${
                        isMobilePreview ? 'h-[240px]' : 'h-[240px] sm:h-[340px]'
                      }`}
                    >
                      <iframe
                        title="Mapa de localização do estúdio"
                        src={embedSrc}
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                        className="h-full w-full border-0"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      }

      case 'orcamento': {
        return (
          <section key={sec.id} id="cms-public-form" className={sectionSpacingClass}>
            <div className={`mx-auto max-w-[960px] ${pxClass}`}>
              <div className="overflow-hidden rounded-2xl border border-[#E3E6EC] bg-white shadow-xs">
                <div
                  className={`border-b border-[#E3E6EC] text-white ${
                    isMobilePreview ? 'px-4 py-5' : 'px-4 py-5 sm:px-8 sm:py-6'
                  }`}
                  style={{ backgroundColor: primaryColor }}
                >
                  <h2
                    style={headingFontStyle}
                    className={isMobilePreview ? 'text-lg font-extrabold' : 'text-xl font-extrabold sm:text-2xl'}
                  >
                    {sec.titulo || 'Solicitar Orçamento ou Agendamento'}
                  </h2>
                  {sec.subtitulo && <p className="mt-1 text-xs text-white/75 sm:text-sm">{sec.subtitulo}</p>}

                  <div className="mt-4 flex w-full overflow-x-auto rounded-lg bg-white/10 p-1 sm:inline-flex sm:w-auto">
                    {[
                      { id: 'orcamento', label: 'Orçamento' },
                      { id: 'agendamento', label: 'Agendamento' },
                      { id: 'contato', label: 'Dúvida / Contato' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setLeadTipo(tab.id as 'orcamento' | 'agendamento' | 'contato')}
                        className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-initial sm:px-3.5 ${
                          leadTipo === tab.id
                            ? 'bg-white text-[#111418]'
                            : 'text-white/80 hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={(e) => void handleSubmitLead(e)}
                  className={`space-y-4 ${isMobilePreview ? 'p-4' : 'p-4 sm:p-8'}`}
                >
                  {leadSuccessId && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-[#BCE2CB] bg-[#E7F3EC] p-3.5 text-xs text-[#0E7A46]">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-bold">Solicitação #{leadSuccessId} recebida com sucesso!</p>
                        <p className="mt-0.5">
                          Nossa equipe já recebeu os dados no painel do estúdio e entrará em contato em breve.
                        </p>
                      </div>
                    </div>
                  )}

                  {leadError && (
                    <div className="rounded-lg border border-[#F8C2C2] bg-[#FEE2E2] p-3 text-xs text-[#B42318]">
                      {leadError}
                    </div>
                  )}

                  <div className={`grid gap-4 ${isMobilePreview ? 'grid-cols-1' : 'sm:grid-cols-2'}`}>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111418]">Nome completo *</label>
                      <input
                        type="text"
                        required
                        value={leadNome}
                        onChange={(e) => setLeadNome(e.target.value)}
                        placeholder="Seu nome"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111418]">WhatsApp / Telefone *</label>
                      <input
                        type="tel"
                        required
                        value={leadTelefone}
                        onChange={(e) => setLeadTelefone(e.target.value)}
                        placeholder="(11) 99999-9999"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                      />
                    </div>
                  </div>

                  <div className={`grid gap-4 ${isMobilePreview ? 'grid-cols-1' : 'sm:grid-cols-3'}`}>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111418]">E-mail</label>
                      <input
                        type="email"
                        value={leadEmail}
                        onChange={(e) => setLeadEmail(e.target.value)}
                        placeholder="email@exemplo.com"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111418]">Veículo (Marca/Modelo)</label>
                      <input
                        type="text"
                        value={leadVeiculo}
                        onChange={(e) => setLeadVeiculo(e.target.value)}
                        placeholder="Ex.: Honda Civic Touring"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#111418]">Placa (opcional)</label>
                      <input
                        type="text"
                        maxLength={10}
                        value={leadPlaca}
                        onChange={(e) => setLeadPlaca(e.target.value.toUpperCase())}
                        placeholder="ABC1D23"
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 font-mono text-sm uppercase outline-none focus:border-[#9A5B13]"
                      />
                    </div>
                  </div>

                  <div className={`grid gap-4 ${isMobilePreview ? 'grid-cols-1' : 'sm:grid-cols-3'}`}>
                    <div
                      className={
                        leadTipo === 'agendamento' || isMobilePreview
                          ? 'space-y-1 sm:col-span-2'
                          : 'space-y-1 sm:col-span-3'
                      }
                    >
                      <label className="text-xs font-semibold text-[#111418]">Serviço de interesse</label>
                      <select
                        value={leadServicoId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLeadServicoId(val);
                          const found = services.find((s) => String(s.idServicos) === val);
                          setLeadServicoNome(found?.nome ?? '');
                        }}
                        className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                      >
                        <option value="">Selecione um serviço ou descreva abaixo</option>
                        {services.map((s) => (
                          <option key={s.idServicos} value={s.idServicos}>
                            {s.nome}
                            {showCatalogPrices && s.exibir_preco && s.preco > 0
                              ? ` (${formatBRL(s.preco_promocional ?? s.preco)})`
                              : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    {leadTipo === 'agendamento' && (
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#111418]">Data desejada *</label>
                        <input
                          type="date"
                          required
                          min={getLocalTodayISO()}
                          value={leadData}
                          onChange={(e) => setLeadData(e.target.value)}
                          className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-sm outline-none focus:border-[#9A5B13]"
                        />
                      </div>
                    )}
                  </div>

                  {leadTipo === 'agendamento' && (
                    <div className="rounded-xl border border-[#E3E6EC] bg-[#FAFBFD] p-3.5 sm:p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111418]">
                          <Clock className="h-3.5 w-3.5" style={{ color: secondaryColor }} />
                          Horários reais da agenda
                        </span>
                        {loadingAgenda ? (
                          <span className="text-[11px] font-medium text-[#6E7785]">
                            Consultando agenda...
                          </span>
                        ) : agendaAvailability ? (
                          <span
                            className={`text-[11px] font-semibold ${
                              agendaAvailability.closed ? 'text-[#B42318]' : 'text-[#0E7A46]'
                            }`}
                          >
                            {agendaAvailability.message}
                          </span>
                        ) : null}
                      </div>

                      {agendaAvailability?.closed ? (
                        <p className="mt-2.5 text-xs text-[#B42318]">{agendaAvailability.message}</p>
                      ) : agendaAvailability && agendaAvailability.slots.length > 0 ? (
                        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                          {agendaAvailability.slots.map((slot) => {
                            const selected = leadHora === slot.time && slot.available;
                            return (
                              <button
                                key={slot.time}
                                type="button"
                                disabled={!slot.available}
                                onClick={() => setLeadHora(slot.time)}
                                style={
                                  selected
                                    ? {
                                        backgroundColor: primaryColor,
                                        borderColor: primaryColor,
                                        color: '#FFFFFF',
                                      }
                                    : undefined
                                }
                                className={`flex flex-col items-center justify-center rounded-lg border py-2 text-xs font-bold tabular-nums transition-colors ${
                                  selected
                                    ? 'shadow-xs'
                                    : slot.available
                                      ? 'border-[#DCE0E6] bg-white text-[#111418] hover:border-[#9A5B13]'
                                      : 'cursor-not-allowed border-[#ECEFF3] bg-[#F2F4F7] text-[#9AA3B2] line-through'
                                }`}
                              >
                                <span>{slot.time}</span>
                                <span className="text-[9px] font-medium opacity-80">
                                  {slot.available
                                    ? selected
                                      ? 'Selecionado'
                                      : 'Livre'
                                    : slot.reason === 'passado'
                                      ? 'Encerrado'
                                      : 'Ocupado'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-2.5">
                          <input
                            type="time"
                            value={leadHora}
                            onChange={(e) => setLeadHora(e.target.value)}
                            className="h-10 w-full rounded-lg border border-[#DCE0E6] bg-white px-3 text-sm outline-none focus:border-[#9A5B13] sm:w-44"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#111418]">Observações ou detalhes</label>
                    <textarea
                      rows={3}
                      value={leadMensagem}
                      onChange={(e) => setLeadMensagem(e.target.value)}
                      placeholder="Conte o estado atual do veículo ou o resultado que deseja alcançar..."
                      className="w-full rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] p-3 text-sm outline-none focus:border-[#9A5B13]"
                    />
                  </div>

                  <div className="flex flex-col-reverse items-stretch justify-between gap-3 pt-2 sm:flex-row sm:items-center">
                    <p className="text-[11px] text-[#6E7785]">
                      Resposta rápida pelo atendimento oficial da {studioTitle}.
                    </p>
                    <button
                      type="submit"
                      disabled={leadSubmitting}
                      style={{ backgroundColor: secondaryColor }}
                      className={`inline-flex h-11 items-center justify-center gap-2 px-6 text-sm font-semibold text-white whitespace-nowrap transition-opacity hover:opacity-90 disabled:opacity-60 ${btnShape}`}
                    >
                      <CalendarClock className="h-4 w-4" />
                      <span>
                        {leadSubmitting
                          ? 'Enviando...'
                          : leadTipo === 'agendamento'
                            ? 'Solicitar Agendamento'
                            : leadTipo === 'contato'
                              ? 'Enviar Mensagem'
                              : 'Solicitar Orçamento'}
                      </span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </section>
        );
      }

      case 'cta': {
        const buttonText = String(sec.config_json?.buttonText || 'Falar com Especialista');
        const buttonLink = String(sec.config_json?.buttonLink || '/contato');
        return (
          <section key={sec.id} className={sectionSpacingClass}>
            <div className={`mx-auto max-w-[1280px] ${pxClass}`}>
              <div
                className={`flex flex-col items-start justify-between gap-5 rounded-2xl p-6 text-white ${
                  isMobilePreview ? '' : 'sm:flex-row sm:items-center sm:gap-6 sm:p-10'
                }`}
                style={{ backgroundColor: primaryColor }}
              >
                <div className="min-w-0 max-w-2xl">
                  <h2
                    style={headingFontStyle}
                    className={isMobilePreview ? 'text-xl font-extrabold' : 'text-2xl font-extrabold sm:text-3xl'}
                  >
                    {sec.titulo}
                  </h2>
                  {sec.subtitulo && <p className="mt-2 text-sm text-white/80">{sec.subtitulo}</p>}
                  {sec.conteudo_texto && (
                    <p className="mt-2 text-xs text-white/70">{sec.conteudo_texto}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleNavigateTarget(buttonLink)}
                  style={{ backgroundColor: secondaryColor }}
                  className={`inline-flex h-11 w-full items-center justify-center gap-2 px-6 text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 sm:w-auto ${btnShape}`}
                >
                  <span>{buttonText}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </section>
        );
      }

      default: {
        // Custom texto_imagem block
        return (
          <section key={sec.id} className={`${sectionSpacingClass} bg-white/95`}>
            <div className={`mx-auto max-w-[1280px] ${pxClass}`}>
              <div
                className={`grid items-center gap-6 sm:gap-8 ${
                  sec.imagem_url && !isMobilePreview ? 'lg:grid-cols-12' : 'grid-cols-1'
                }`}
              >
                <div className={`min-w-0 ${sec.imagem_url && !isMobilePreview ? 'lg:col-span-7' : ''}`}>
                  {sec.subtitulo && (
                    <span
                      className="text-xs font-bold tracking-wider uppercase"
                      style={{ color: secondaryColor }}
                    >
                      {sec.subtitulo}
                    </span>
                  )}
                  <h2
                    style={{ ...headingFontStyle, color: primaryColor }}
                    className={`mt-1 font-extrabold tracking-tight ${
                      isMobilePreview ? 'text-xl' : 'text-2xl sm:text-3xl'
                    }`}
                  >
                    {sec.titulo}
                  </h2>
                  {sec.conteudo_texto && (
                    <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#3B424D] sm:text-base">
                      {sec.conteudo_texto}
                    </p>
                  )}
                </div>
                {sec.imagem_url && (
                  <div className={`min-w-0 ${!isMobilePreview ? 'lg:col-span-5' : ''}`}>
                    <div className="overflow-hidden rounded-xl border border-[#E3E6EC]">
                      <img
                        src={sec.imagem_url}
                        alt={sec.titulo}
                        referrerPolicy="no-referrer"
                        className="aspect-[4/3] w-full object-cover"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      }
    }
  };

  return (
    <div
      style={fontStyle}
      className="keep-light-surface min-h-screen w-full max-w-full overflow-x-clip text-[#111418]"
    >
      {/* Strict 3-Zone Top Header Bar */}
      <header
        style={headerIsDark ? { backgroundColor: primaryColor } : undefined}
        className={`sticky top-0 z-40 border-b backdrop-blur-xs transition-colors ${
          headerIsDark
            ? 'border-white/10 text-white'
            : settings.layout_cabecalho === 'transparent'
              ? 'border-[#E3E6EC]/70 bg-white/80 text-[#111418]'
              : 'border-[#E3E6EC] bg-white/95 text-[#111418]'
        }`}
      >
        <div
          className={`mx-auto flex max-w-[1280px] items-center justify-between gap-2 sm:gap-6 ${
            isMobilePreview ? 'h-14 px-3.5' : 'h-14 px-3.5 sm:h-16 sm:px-8'
          }`}
        >
          {/* Left: Single-line Brand Identity (truncates gracefully on narrow phones) */}
          <button
            type="button"
            onClick={() => {
              const home = siteData.pages.find((p) => p.is_home) ?? siteData.pages[0];
              if (home) setActiveSlug(home.slug);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex min-w-0 flex-1 items-center gap-2 text-left lg:flex-initial lg:gap-2.5"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E3E6EC]/40 bg-white/10 p-1 sm:h-9 sm:w-9">
              <BrandMark src={logoSrc} alt={studioTitle} className="h-full w-full" />
            </div>
            <span
              style={headingFontStyle}
              className="truncate whitespace-nowrap text-xs font-extrabold tracking-tight sm:text-base"
            >
              {studioTitle}
            </span>
          </button>

          {/* Center: Dynamic CMS Navigation Links */}
          {!isMobilePreview && (
            <nav className="hidden items-center gap-6 lg:flex" aria-label="Menu principal do site">
              {topMenus.map((m) => {
                const children = subMenusByParent.get(m.id) ?? [];
                const isActive =
                  (m.tipo === 'pagina' && currentPage?.id === m.page_id) ||
                  (m.tipo === 'pagina' && m.page_slug === currentPage?.slug);
                return (
                  <div key={m.id} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (children.length > 0) {
                          setOpenDropdownId((prev) => (prev === m.id ? null : m.id));
                        } else {
                          handleNavigateTarget(m.url, m.target, m);
                        }
                      }}
                      style={isActive ? { color: headerIsDark ? '#F3C78B' : secondaryColor } : undefined}
                      className={`inline-flex items-center gap-1 text-xs font-semibold tracking-wide whitespace-nowrap transition-colors ${
                        headerIsDark
                          ? 'text-white/85 hover:text-white'
                          : 'text-[#525B67] hover:text-[#111418]'
                      }`}
                    >
                      <span>{m.label}</span>
                      {children.length > 0 && <ChevronDown className="h-3.5 w-3.5" />}
                    </button>

                    {children.length > 0 && openDropdownId === m.id && (
                      <div className="absolute top-full left-0 z-50 mt-2 w-48 rounded-xl border border-[#E3E6EC] bg-white p-1.5 text-[#111418] shadow-lg">
                        <button
                          type="button"
                          onClick={() => handleNavigateTarget(m.url, m.target, m)}
                          className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-[#FAFBFD]"
                        >
                          {m.label}
                        </button>
                        {children.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleNavigateTarget(sub.url, sub.target, sub)}
                            className="block w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-[#525B67] hover:bg-[#FAFBFD] hover:text-[#111418]"
                          >
                            {sub.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          )}

          {/* Right: 1 Primary Action + Mobile Drawer Toggle */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => handleNavigateTarget(settings.link_cta_header || '/?area=cliente')}
              style={{ backgroundColor: secondaryColor }}
              className={`inline-flex h-8 items-center gap-1.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 transition-opacity hover:opacity-90 sm:h-9 sm:px-4 sm:text-xs ${btnShape}`}
            >
              <UserCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[112px] truncate sm:max-w-none">
                {settings.texto_cta_header || 'Área do Cliente'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMobileDrawerOpen((v) => !v)}
              aria-label="Abrir navegação"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border sm:h-9 sm:w-9 ${
                isMobilePreview ? '' : 'lg:hidden'
              } ${
                headerIsDark
                  ? 'border-white/20 text-white hover:bg-white/10'
                  : 'border-[#DCE0E6] text-[#111418] hover:bg-[#FAFBFD]'
              }`}
            >
              {mobileDrawerOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Navigation (works both on real mobile viewports & in Desktop Mobile Preview) */}
        {mobileDrawerOpen && (
          <div
            className={`max-h-[70vh] overflow-y-auto border-t border-[#E3E6EC] bg-white px-4 py-3 text-[#111418] ${
              isMobilePreview ? '' : 'lg:hidden'
            }`}
          >
            <div className="space-y-1">
              {topMenus.map((m) => (
                <div key={m.id}>
                  <button
                    type="button"
                    onClick={() => handleNavigateTarget(m.url, m.target, m)}
                    className="block w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[#111418] hover:bg-[#FAFBFD]"
                  >
                    {m.label}
                  </button>
                  {(subMenusByParent.get(m.id) ?? []).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => handleNavigateTarget(sub.url, sub.target, sub)}
                      className="block w-full rounded-lg py-2 pr-3 pl-7 text-left text-xs font-medium text-[#525B67] hover:bg-[#FAFBFD]"
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#ECEFF3] pt-3">
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  if (!isPreview) onOpenClientArea();
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#111418] px-3 text-xs font-semibold text-white"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Área do Cliente</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onOpenAdminLogin();
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#DCE0E6] bg-[#FAFBFD] px-3 text-xs font-semibold text-[#111418]"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Painel ADM</span>
              </button>
            </div>

            {(contact.instagram || contact.facebook || contact.youtube || googleReviewsUrl || contact.maps_url) && (
              <div className="mt-3 border-t border-[#ECEFF3] pt-3">
                <p className="mb-2 text-[11px] font-semibold tracking-wider text-[#6E7785] uppercase">
                  Redes & Avaliações
                </p>
                <div className="flex items-center gap-2">
                  {contact.instagram && (
                    <a
                      href={resolveSocialUrl(contact.instagram, 'instagram')}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Instagram"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] text-[#E1306C] hover:bg-[#F3F4F6]"
                    >
                      <Instagram className="h-4 w-4" />
                    </a>
                  )}
                  {contact.facebook && (
                    <a
                      href={resolveSocialUrl(contact.facebook, 'facebook')}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Facebook"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] text-[#1877F2] hover:bg-[#F3F4F6]"
                    >
                      <Facebook className="h-4 w-4" />
                    </a>
                  )}
                  {contact.youtube && (
                    <a
                      href={resolveSocialUrl(contact.youtube, 'youtube')}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="YouTube"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] text-[#FF0000] hover:bg-[#F3F4F6]"
                    >
                      <Youtube className="h-4 w-4" />
                    </a>
                  )}
                  {googleReviewsUrl && (
                    <a
                      href={googleReviewsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Google Avaliações"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#FDE68A] bg-[#FEF3C7] text-[#D97706] hover:bg-[#FDE68A]"
                    >
                      <Star className="h-4 w-4 fill-current" />
                    </a>
                  )}
                  {contact.maps_url && (
                    <a
                      href={contact.maps_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Google Maps"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#ECEFF3] bg-[#FAFBFD] text-[#0E7A46] hover:bg-[#F3F4F6]"
                    >
                      <MapPin className="h-4 w-4" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Active Page Content */}
      <main>
        {currentPage && !currentPage.is_home && (
          <div
            className={`border-b border-[#E3E6EC] py-6 sm:py-8 ${pxClass}`}
            style={{ backgroundColor: '#FFFFFF' }}
          >
            <div className="mx-auto max-w-[1280px]">
              <p className="text-xs font-semibold text-[#6E7785]">
                {studioTitle} / {currentPage.titulo}
              </p>
              <h1
                style={{ ...headingFontStyle, color: primaryColor }}
                className={`mt-1 font-extrabold tracking-tight ${
                  isMobilePreview ? 'text-2xl' : 'text-2xl sm:text-4xl'
                }`}
              >
                {currentPage.titulo}
              </h1>
              {currentPage.subtitulo && (
                <p className="mt-1.5 text-sm text-[#525B67]">{currentPage.subtitulo}</p>
              )}
            </div>
          </div>
        )}

        {currentPage?.sections
          .slice()
          .sort((a, b) => a.ordem - b.ordem)
          .map((sec) => renderSection(sec))}
      </main>

      {/* Dynamic Footer (extra bottom padding on mobile so sticky App Bar never overlaps) */}
      <footer
        style={{ backgroundColor: primaryColor }}
        className="border-t border-white/10 text-white"
      >
        <div
          className={`mx-auto max-w-[1280px] pt-10 ${pxClass} ${
            isMobilePreview
              ? 'pb-20'
              : 'pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:py-12'
          }`}
        >
          {settings.layout_rodape === 'completo' && (
            <div
              className={`grid gap-7 border-b border-white/10 pb-8 sm:gap-8 ${
                isMobilePreview ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4'
              }`}
            >
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 p-1">
                    <BrandMark src={logoSrc} alt={studioTitle} className="h-full w-full" />
                  </div>
                  <span style={headingFontStyle} className="text-base font-extrabold">
                    {studioTitle}
                  </span>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-white/70">
                  {settings.seo_description ||
                    'Estética automotiva especializada com protocolos certificados e acompanhamento digital.'}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {contact.instagram && (
                    <a
                      href={resolveSocialUrl(contact.instagram, 'instagram')}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Instagram"
                      title="Instagram oficial"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
                    >
                      <Instagram className="h-4 w-4" />
                    </a>
                  )}
                  {contact.facebook && (
                    <a
                      href={resolveSocialUrl(contact.facebook, 'facebook')}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Facebook"
                      title="Facebook oficial"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
                    >
                      <Facebook className="h-4 w-4" />
                    </a>
                  )}
                  {contact.youtube && (
                    <a
                      href={resolveSocialUrl(contact.youtube, 'youtube')}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="YouTube"
                      title="Canal no YouTube"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
                    >
                      <Youtube className="h-4 w-4" />
                    </a>
                  )}
                  {googleReviewsUrl && (
                    <a
                      href={googleReviewsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Avaliações no Google"
                      title="Avaliações no Google"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-[#FBBF24] transition-colors hover:bg-white/20"
                    >
                      <Star className="h-4 w-4 fill-current" />
                    </a>
                  )}
                  {contact.maps_url && (
                    <a
                      href={contact.maps_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Localização no Maps"
                      title="Localização no Maps"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
                    >
                      <MapPin className="h-4 w-4" />
                    </a>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold tracking-wider text-white/60 uppercase">Navegação</p>
                <ul className="mt-3 grid grid-cols-2 gap-2 text-xs text-white/80 sm:block sm:space-y-2">
                  {topMenus.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => handleNavigateTarget(m.url, m.target, m)}
                        className="hover:text-white"
                      >
                        {m.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="text-xs font-bold tracking-wider text-white/60 uppercase">Contato</p>
                <div className="mt-3 space-y-1.5 text-xs text-white/80">
                  {fullAddress && <p className="break-words">{fullAddress}</p>}
                  {(contact.whatsapp || contact.telefone) && (
                    <p>{contact.whatsapp || contact.telefone}</p>
                  )}
                  {contact.email && <p className="break-all">{contact.email}</p>}
                  {contact.horarios_atendimento && (
                    <p className="pt-1 text-white/65">{contact.horarios_atendimento}</p>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold tracking-wider text-white/60 uppercase">
                  Nossas Redes Sociais
                </p>
                <div className="mt-3 space-y-2 text-xs text-white/85">
                  {contact.instagram && (
                    <div>
                      <a
                        href={resolveSocialUrl(contact.instagram, 'instagram')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 hover:text-white"
                      >
                        <Instagram className="h-4 w-4 text-[#F67280]" />
                        <span>Instagram Oficial</span>
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    </div>
                  )}
                  {contact.facebook && (
                    <div>
                      <a
                        href={resolveSocialUrl(contact.facebook, 'facebook')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 hover:text-white"
                      >
                        <Facebook className="h-4 w-4 text-[#60A5FA]" />
                        <span>Facebook Oficial</span>
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    </div>
                  )}
                  {contact.youtube && (
                    <div>
                      <a
                        href={resolveSocialUrl(contact.youtube, 'youtube')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 hover:text-white"
                      >
                        <Youtube className="h-4 w-4 text-[#F87171]" />
                        <span>Canal no YouTube</span>
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    </div>
                  )}
                  {googleReviewsUrl && (
                    <div>
                      <a
                        href={googleReviewsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 font-semibold text-[#FBBF24] hover:underline"
                      >
                        <Star className="h-4 w-4 fill-current" />
                        <span>Avaliações Reais no Google</span>
                        <ExternalLink className="h-3 w-3 opacity-80" />
                      </a>
                    </div>
                  )}
                  {contact.maps_url && (
                    <div>
                      <a
                        href={contact.maps_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 hover:text-white"
                      >
                        <MapPin className="h-4 w-4 text-[#34D399]" />
                        <span>Rota no Google Maps</span>
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-xs text-white/65">
            <p>
              © {new Date().getFullYear()} {studioTitle}. Todos os direitos reservados.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onOpenClientArea}
                className="inline-flex items-center gap-1 text-white/85 hover:text-white"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Área do Cliente</span>
              </button>
              <button
                type="button"
                onClick={onOpenAdminLogin}
                className="inline-flex items-center gap-1 text-white/75 hover:text-white"
              >
                <Lock className="h-3 w-3" />
                <span>Painel ADM</span>
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile App Bottom Navigation Bar (App-style quick thumb access) */}
      <nav
        aria-label="Navegação rápida mobile"
        className={`${
          isMobilePreview
            ? 'sticky bottom-0 z-40 grid grid-cols-4 border-t border-[#E3E6EC] bg-white/95 backdrop-blur-md'
            : 'fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-[#E3E6EC] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden'
        }`}
      >
        <button
          type="button"
          onClick={() => handleNavigateTarget('/')}
          style={!activeSlug || currentPage?.is_home ? { color: secondaryColor } : undefined}
          className="flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold text-[#525B67]"
        >
          <Home className="h-4 w-4" />
          <span>Início</span>
        </button>
        <button
          type="button"
          onClick={() => handleNavigateTarget('/servicos')}
          style={currentPage?.slug === 'servicos' ? { color: secondaryColor } : undefined}
          className="flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold text-[#525B67]"
        >
          <Wrench className="h-4 w-4" />
          <span>Serviços</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const formEl = document.getElementById('cms-public-form');
            if (formEl) {
              formEl.scrollIntoView({ behavior: 'smooth' });
            } else {
              handleNavigateTarget('/contato');
            }
          }}
          style={currentPage?.slug === 'contato' ? { color: secondaryColor } : undefined}
          className="flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold text-[#525B67]"
        >
          <CalendarClock className="h-4 w-4" />
          <span>Orçamento</span>
        </button>
        <button
          type="button"
          onClick={() => handleNavigateTarget(settings.link_cta_header || '/?area=cliente')}
          className="flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold text-[#111418]"
        >
          <UserCheck className="h-4 w-4" style={{ color: secondaryColor }} />
          <span>Cliente</span>
        </button>
      </nav>

      {/* Floating WhatsApp CTA (positioned above mobile app bar) */}
      {!isPreview && contact.whatsapp_flutuante && whatsappDigits && (
        <a
          href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
            contact.mensagem_whatsapp_padrao || 'Olá! Vim pelo site e gostaria de um orçamento.'
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Falar pelo WhatsApp"
          className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 inline-flex h-11 items-center gap-2 rounded-full bg-[#0E7A46] px-3.5 text-xs font-bold text-white shadow-lg transition-transform hover:scale-105 sm:right-5 sm:h-12 sm:px-4 lg:bottom-5"
        >
          <MessageCircle className="h-5 w-5" />
          <span className="hidden sm:inline">WhatsApp</span>
        </a>
      )}

      {/* Gallery Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs sm:p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="relative max-h-[92dvh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white text-[#111418] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[#E3E6EC] bg-white px-4 py-3 sm:px-5 sm:py-3.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[#9A5B13]">
                  {lightboxItem.category_nome} · {lightboxItem.galeria_nome}
                </p>
                <h3 className="truncate font-display text-sm font-bold sm:text-base">
                  {lightboxItem.titulo}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                aria-label="Fechar ampliação"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCE0E6] text-[#111418] hover:bg-[#FAFBFD]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {lightboxItem.is_antes_depois &&
            lightboxItem.imagem_antes_url &&
            lightboxItem.imagem_depois_url ? (
              <div className="bg-[#111418] p-2 sm:p-3">
                <BeforeAfterSlider
                  beforeUrl={lightboxItem.imagem_antes_url}
                  afterUrl={lightboxItem.imagem_depois_url}
                  alt={lightboxItem.titulo}
                  accentColor={secondaryColor}
                  aspectClassName="aspect-[4/3] sm:aspect-[16/10]"
                />
              </div>
            ) : (
              <div className="bg-[#111418] p-3">
                <img
                  src={lightboxItem.imagem_url}
                  alt={lightboxItem.titulo}
                  className="max-h-[68vh] w-full rounded-lg object-contain"
                />
              </div>
            )}
            {lightboxItem.descricao && (
              <p className="border-t border-[#E3E6EC] px-4 py-3 text-xs text-[#525B67] sm:px-5">
                {lightboxItem.descricao}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
