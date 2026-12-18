import { getAuthHeaders, notifyIfUnauthorized } from './authApi';

export interface CmsSettings {
  logo_url: string;
  favicon_url: string;
  cor_primaria: string;
  cor_secundaria: string;
  cor_fundo: string;
  tipografia_titulo: string;
  tipografia_texto: string;
  imagem_fundo_url: string;
  estilo_botao: 'rounded-lg' | 'rounded-none' | 'rounded-full';
  layout_cabecalho: 'clean' | 'dark' | 'transparent';
  layout_rodape: 'completo' | 'minimal';
  espacamento_secoes: 'compacto' | 'equilibrado' | 'amplo';
  exibir_busca_servicos: boolean;
  exibir_precos_site: boolean;
  exibir_destaques_servicos: boolean;
  texto_cta_header: string;
  link_cta_header: string;
  sobre_titulo: string;
  sobre_subtitulo: string;
  sobre_historia: string;
  sobre_missao: string;
  sobre_diferenciais: Array<{ titulo: string; descricao: string }>;
  sobre_imagem_principal: string;
  sobre_imagem_secundaria: string;
  sobre_anos_mercado: string;
  sobre_veiculos_atendidos: string;
  sobre_satisfacao: string;
  horarios_atendimento: string;
  mapa_embed_url: string;
  exibir_mapa: boolean;
  whatsapp_flutuante: boolean;
  mensagem_whatsapp_padrao: string;
  seo_title: string;
  seo_description: string;
  seo_keywords: string;
  seo_og_image: string;
  site_publicado: boolean;
  draft_updated_at: string;
  published_at: string;
}

export interface CmsContactInfo {
  nome_empresa: string;
  nome_fantasia: string;
  cnpj: string;
  telefone: string;
  whatsapp: string;
  email: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  instagram: string;
  facebook: string;
  youtube: string;
  website: string;
  google_business: string;
  maps_url: string;
  horarios_atendimento: string;
  mapa_embed_url: string;
  exibir_mapa: boolean;
  whatsapp_flutuante: boolean;
  mensagem_whatsapp_padrao: string;
}

export interface CmsMenuItem {
  id: number;
  parent_id: number | null;
  label: string;
  tipo: 'pagina' | 'externo' | 'ancora' | 'portal_cliente';
  page_id: number | null;
  page_slug: string | null;
  url: string;
  target: '_self' | '_blank';
  ordem: number;
  ativo: boolean;
}

export interface CmsPageSection {
  id: number;
  page_id: number;
  tipo:
    | 'banners'
    | 'sobre'
    | 'servicos'
    | 'galeria'
    | 'depoimentos'
    | 'contato'
    | 'orcamento'
    | 'texto_imagem'
    | 'cta';
  titulo: string;
  subtitulo: string;
  conteudo_texto: string;
  imagem_url: string;
  config_json: Record<string, unknown>;
  ordem: number;
  ativo: boolean;
}

export interface CmsPage {
  id: number;
  titulo: string;
  slug: string;
  subtitulo: string;
  status: 'rascunho' | 'publicado' | 'despublicado';
  seo_title: string;
  seo_description: string;
  ordem: number;
  is_home: boolean;
  criado_em: string;
  atualizado_em: string;
  sections: CmsPageSection[];
}

export interface CmsBanner {
  id: number;
  titulo: string;
  subtitulo: string;
  descricao: string;
  botao_texto: string;
  botao_link: string;
  imagem_url: string;
  ordem: number;
  ativo: boolean;
  data_inicio: string;
  data_fim: string;
}

export interface CmsService {
  idServicos: number;
  nome: string;
  descricao: string;
  preco: number;
  manutencao_obrigatoria: boolean;
  intervalos_meses: string;
  tags: string;
  osCount: number;
  categoria: string;
  descricao_site: string;
  preco_promocional: number | null;
  exibir_preco: boolean;
  exibir_no_site: boolean;
  ativo: boolean;
  ordem: number;
  imagem_url: string;
  destaque: boolean;
}

export interface CmsGalleryCategory {
  id: number;
  nome: string;
  slug: string;
  descricao: string;
  ordem: number;
  ativo: boolean;
}

export interface CmsGalleryItem {
  id: number;
  category_id: number | null;
  category_nome: string;
  galeria_nome: string;
  titulo: string;
  descricao: string;
  imagem_url: string;
  imagem_antes_url: string;
  imagem_depois_url: string;
  is_antes_depois: boolean;
  ordem: number;
  publicado: boolean;
  criado_em: string;
}

export interface CmsTestimonial {
  id: number;
  cliente_nome: string;
  veiculo: string;
  servico: string;
  texto: string;
  nota: number;
  ativo: boolean;
  ordem: number;
  criado_em: string;
}

export interface CmsPublicationHistoryItem {
  id: number;
  versao: number;
  titulo: string;
  notas: string;
  status: string;
  publicado_por: string;
  ativo: boolean;
  criado_em: string;
}

export interface CmsPublicationStatus {
  sitePublicado: boolean;
  hasPendingChanges: boolean;
  lastPublishedAt: string | null;
  lastPublishedVersion: number | null;
  lastPublishedBy: string | null;
  draftUpdatedAt: string | null;
  history: CmsPublicationHistoryItem[];
}

export interface CmsSolicitacao {
  id: number;
  tipo: 'orcamento' | 'agendamento' | 'contato';
  nome: string;
  telefone: string;
  email: string;
  documento: string;
  veiculo: string;
  placa: string;
  servico_id: number | null;
  servico_nome: string;
  data_preferida: string;
  hora_preferida: string;
  mensagem: string;
  status: 'nova' | 'em_analise' | 'convertida' | 'descartada';
  cliente_id: number | null;
  orcamento_id: number | null;
  agendamento_id: number | null;
  criado_em: string;
  atualizado_em: string;
  matchedClient: {
    idClientes: number;
    numero_cadastro: number;
    nomeCliente: string;
    matchedBy: 'CPF/CNPJ' | 'E-mail' | 'Telefone' | 'Vinculado';
  } | null;
}

export interface CmsSiteData {
  settings: CmsSettings;
  contact: CmsContactInfo;
  menus: CmsMenuItem[];
  pages: CmsPage[];
  banners: CmsBanner[];
  services: CmsService[];
  galleryCategories: CmsGalleryCategory[];
  gallery: CmsGalleryItem[];
  testimonials: CmsTestimonial[];
}

export interface CmsAdminOverview extends CmsSiteData {
  publication: CmsPublicationStatus;
  solicitacoesStats: {
    total: number;
    novas: number;
    convertidas: number;
  };
}

export type PublicCmsPayload =
  | { ok: true; published: false; studioName: string }
  | ({ ok: true; published: true } & CmsSiteData);

async function parseJson<T>(res: Response, fallbackMsg: string): Promise<T> {
  notifyIfUnauthorized(res.status);
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || fallbackMsg);
  }
  return data;
}

export interface PublicAgendaSlot {
  time: string;
  available: boolean;
  reason?: 'ocupado' | 'passado';
}

export interface PublicAgendaAvailability {
  ok: true;
  date: string;
  dayOfWeek: number;
  closed: boolean;
  message: string;
  slots: PublicAgendaSlot[];
}

/* ========================= PUBLIC ENDPOINTS ========================= */
export async function fetchPublicCmsSite(): Promise<PublicCmsPayload> {
  const res = await fetch('/api/public/cms/site', { cache: 'no-store' });
  return parseJson<PublicCmsPayload>(res, 'Não foi possível carregar o site.');
}

export async function fetchPublicAgendaAvailability(date: string): Promise<PublicAgendaAvailability> {
  const res = await fetch(`/api/public/cms/availability?date=${encodeURIComponent(date)}`, {
    cache: 'no-store',
  });
  return parseJson<PublicAgendaAvailability>(
    res,
    'Não foi possível consultar horários disponíveis.'
  );
}

export async function submitPublicSolicitacao(payload: {
  tipo: 'orcamento' | 'agendamento' | 'contato';
  nome: string;
  telefone: string;
  email?: string;
  documento?: string;
  veiculo?: string;
  placa?: string;
  servico_id?: number | null;
  servico_nome?: string;
  data_preferida?: string;
  hora_preferida?: string;
  mensagem?: string;
}): Promise<{ ok: true; id: number }> {
  const res = await fetch('/api/public/cms/solicitacoes', {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'StarStudioApp',
    },
    body: JSON.stringify(payload),
  });
  return parseJson<{ ok: true; id: number }>(res, 'Não foi possível enviar sua solicitação.');
}

/* ========================= ADMIN CMS ENDPOINTS ========================= */
export async function fetchCmsAdminOverview(): Promise<CmsAdminOverview> {
  const res = await fetch('/api/db/cms/overview', {
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson<CmsAdminOverview>(res, 'Erro ao carregar o gerenciador do site.');
}

export async function saveCmsSettings(
  payload: Record<string, unknown>
): Promise<{ settings: CmsSettings; contact: CmsContactInfo; publication: CmsPublicationStatus }> {
  const res = await fetch('/api/db/cms/settings', {
    method: 'PUT',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson(res, 'Erro ao salvar configurações.');
}

export async function uploadCmsImageFile(file: File): Promise<{ url: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result ?? '');
      // Re-encode large images neatly via canvas to optimize weight while preserving aspect
      const img = new Image();
      img.onload = () => {
        const maxDim = 1800;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(raw);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const targetMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        resolve(canvas.toDataURL(targetMime, targetMime === 'image/png' ? undefined : 0.88));
      };
      img.onerror = () => reject(new Error('Arquivo de imagem inválido.'));
      img.src = raw;
    };
    reader.onerror = () => reject(new Error('Erro ao ler imagem.'));
    reader.readAsDataURL(file);
  });

  const res = await fetch('/api/db/cms/media', {
    method: 'POST',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ dataUrl }),
  });
  return parseJson<{ url: string }>(res, 'Erro ao enviar imagem.');
}

export async function saveCmsMenu(
  payload: Record<string, unknown>,
  id?: number
): Promise<{ menus: CmsMenuItem[]; publication: CmsPublicationStatus }> {
  const res = await fetch(id ? `/api/db/cms/menus/${id}` : '/api/db/cms/menus', {
    method: id ? 'PUT' : 'POST',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson(res, 'Erro ao salvar item de menu.');
}

export async function reorderCmsMenus(
  ids: number[]
): Promise<{ menus: CmsMenuItem[]; publication: CmsPublicationStatus }> {
  const res = await fetch('/api/db/cms/menus/reorder', {
    method: 'PUT',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ ids }),
  });
  return parseJson(res, 'Erro ao reordenar menus.');
}

export async function deleteCmsMenu(
  id: number
): Promise<{ menus: CmsMenuItem[]; publication: CmsPublicationStatus }> {
  const res = await fetch(`/api/db/cms/menus/${id}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao excluir item de menu.');
}

export async function saveCmsPage(
  payload: Record<string, unknown>,
  id?: number
): Promise<{ pages: CmsPage[]; menus: CmsMenuItem[]; publication: CmsPublicationStatus }> {
  const res = await fetch(id ? `/api/db/cms/pages/${id}` : '/api/db/cms/pages', {
    method: id ? 'PUT' : 'POST',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson(res, 'Erro ao salvar página.');
}

export async function saveCmsPageSections(
  pageId: number,
  sections: CmsPageSection[]
): Promise<{ pages: CmsPage[]; publication: CmsPublicationStatus }> {
  const res = await fetch(`/api/db/cms/pages/${pageId}/sections`, {
    method: 'PUT',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ sections }),
  });
  return parseJson(res, 'Erro ao salvar seções da página.');
}

export async function duplicateCmsPage(
  id: number
): Promise<{ pages: CmsPage[]; publication: CmsPublicationStatus }> {
  const res = await fetch(`/api/db/cms/pages/${id}/duplicate`, {
    method: 'POST',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao duplicar página.');
}

export async function deleteCmsPage(
  id: number
): Promise<{ pages: CmsPage[]; menus: CmsMenuItem[]; publication: CmsPublicationStatus }> {
  const res = await fetch(`/api/db/cms/pages/${id}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao excluir página.');
}

export async function saveCmsBanner(
  payload: Record<string, unknown>,
  id?: number
): Promise<{ banners: CmsBanner[]; publication: CmsPublicationStatus }> {
  const res = await fetch(id ? `/api/db/cms/banners/${id}` : '/api/db/cms/banners', {
    method: id ? 'PUT' : 'POST',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson(res, 'Erro ao salvar banner.');
}

export async function deleteCmsBanner(
  id: number
): Promise<{ banners: CmsBanner[]; publication: CmsPublicationStatus }> {
  const res = await fetch(`/api/db/cms/banners/${id}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao excluir banner.');
}

export async function saveCmsService(
  payload: Record<string, unknown>,
  id?: number
): Promise<{ services: CmsService[]; publication: CmsPublicationStatus }> {
  const res = await fetch(id ? `/api/db/cms/services/${id}` : '/api/db/cms/services', {
    method: id ? 'PUT' : 'POST',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson(res, 'Erro ao salvar serviço.');
}

export async function deleteOrArchiveCmsService(
  id: number,
  mode: 'archive' | 'delete'
): Promise<{
  archivedInstead: boolean;
  services: CmsService[];
  publication: CmsPublicationStatus;
}> {
  const res = await fetch(`/api/db/cms/services/${id}?mode=${mode}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao remover/arquivar serviço.');
}

export async function saveCmsGalleryCategory(
  payload: Record<string, unknown>,
  id?: number
): Promise<{
  galleryCategories: CmsGalleryCategory[];
  gallery: CmsGalleryItem[];
  publication: CmsPublicationStatus;
}> {
  const res = await fetch(
    id ? `/api/db/cms/gallery-categories/${id}` : '/api/db/cms/gallery-categories',
    {
      method: id ? 'PUT' : 'POST',
      cache: 'no-store',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    }
  );
  return parseJson(res, 'Erro ao salvar categoria da galeria.');
}

export async function deleteCmsGalleryCategory(id: number): Promise<{
  galleryCategories: CmsGalleryCategory[];
  gallery: CmsGalleryItem[];
  publication: CmsPublicationStatus;
}> {
  const res = await fetch(`/api/db/cms/gallery-categories/${id}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao excluir categoria.');
}

export async function saveCmsGalleryItem(
  payload: Record<string, unknown>,
  id?: number
): Promise<{ gallery: CmsGalleryItem[]; publication: CmsPublicationStatus }> {
  const res = await fetch(id ? `/api/db/cms/gallery/${id}` : '/api/db/cms/gallery', {
    method: id ? 'PUT' : 'POST',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseJson(res, 'Erro ao salvar foto na galeria.');
}

export async function deleteCmsGalleryItem(
  id: number
): Promise<{ gallery: CmsGalleryItem[]; publication: CmsPublicationStatus }> {
  const res = await fetch(`/api/db/cms/gallery/${id}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao excluir foto.');
}

export async function saveCmsTestimonial(
  payload: Record<string, unknown>,
  id?: number
): Promise<{ testimonials: CmsTestimonial[]; publication: CmsPublicationStatus }> {
  const res = await fetch(
    id ? `/api/db/cms/testimonials/${id}` : '/api/db/cms/testimonials',
    {
      method: id ? 'PUT' : 'POST',
      cache: 'no-store',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    }
  );
  return parseJson(res, 'Erro ao salvar depoimento.');
}

export async function deleteCmsTestimonial(
  id: number
): Promise<{ testimonials: CmsTestimonial[]; publication: CmsPublicationStatus }> {
  const res = await fetch(`/api/db/cms/testimonials/${id}`, {
    method: 'DELETE',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao excluir depoimento.');
}

export async function fetchCmsSolicitacoes(status = 'todas'): Promise<CmsSolicitacao[]> {
  const res = await fetch(`/api/db/cms/solicitacoes?status=${encodeURIComponent(status)}`, {
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  const data = await parseJson<{ solicitacoes: CmsSolicitacao[] }>(
    res,
    'Erro ao carregar solicitações.'
  );
  return data.solicitacoes;
}

export async function updateCmsSolicitacaoStatus(
  id: number,
  status: string
): Promise<{ solicitacoes: CmsSolicitacao[] }> {
  const res = await fetch(`/api/db/cms/solicitacoes/${id}/status`, {
    method: 'PATCH',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ status }),
  });
  return parseJson(res, 'Erro ao atualizar status da solicitação.');
}

export async function convertCmsSolicitacao(
  id: number,
  action: 'cliente' | 'orcamento' | 'agendamento'
): Promise<{
  ok: true;
  cliente_id: number;
  numero_cadastro: number;
  orcamento_id: number | null;
  agendamento_id: number | null;
  solicitacoes: CmsSolicitacao[];
}> {
  const res = await fetch(`/api/db/cms/solicitacoes/${id}/convert`, {
    method: 'POST',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ action }),
  });
  return parseJson(res, 'Erro ao converter solicitação.');
}

export async function publishCmsSite(
  notas?: string
): Promise<{ ok: true; publication: CmsPublicationStatus }> {
  const res = await fetch('/api/db/cms/publish', {
    method: 'POST',
    cache: 'no-store',
    headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ notas: notas ?? '' }),
  });
  return parseJson(res, 'Erro ao publicar site.');
}

export async function unpublishCmsSite(): Promise<{
  ok: true;
  publication: CmsPublicationStatus;
}> {
  const res = await fetch('/api/db/cms/unpublish', {
    method: 'POST',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao despublicar site.');
}

export async function restoreCmsPublication(
  id: number
): Promise<{ ok: true; publication: CmsPublicationStatus }> {
  const res = await fetch(`/api/db/cms/publications/${id}/restore`, {
    method: 'POST',
    cache: 'no-store',
    headers: getAuthHeaders(),
  });
  return parseJson(res, 'Erro ao restaurar versão.');
}
