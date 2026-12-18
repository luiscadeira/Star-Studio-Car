import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { StarStudioModules } from './starDatabaseModules.ts';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIG = Buffer.from([0xff, 0xd8, 0xff]);
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;

function cleanStr(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\0<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanMultiline(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\0<>]/g, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}

function safeNum(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(String(val ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

function safeBoolInt(val: unknown, fallback = 1): number {
  if (val === undefined || val === null) return fallback;
  return val === true || val === 1 || val === '1' || val === 'true' ? 1 : 0;
}

function safeHexColor(val: unknown, fallback: string): string {
  const raw = typeof val === 'string' ? val.trim() : '';
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toUpperCase() : fallback;
}

function cleanSafeAssetUrl(val: unknown, max = 500): string {
  const raw = cleanStr(val, max);
  if (!raw) return '';
  if (/^(?:javascript|vbscript):/i.test(raw)) return '';
  if (raw.startsWith('/api/public/cms-media/') || raw.startsWith('/src/assets/') || raw.startsWith('/')) {
    return raw;
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
    return raw;
  }
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString().slice(0, max);
  } catch {
    // Reject invalid URL
  }
  return '';
}

function cleanSafeNavUrl(val: unknown, max = 500): string {
  const raw = cleanStr(val, max);
  if (!raw) return '';
  if (/^(?:javascript|data|vbscript):/i.test(raw)) {
    throw new Error('URL inválida ou protocolo não permitido.');
  }
  if (raw.startsWith('/') || raw.startsWith('#')) return raw;
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error('Use um endereço HTTP ou HTTPS.');
    }
    return u.toString().slice(0, max);
  } catch {
    throw new Error('Informe um link válido (ex.: /servicos, #contato ou https://...).');
  }
}

function slugify(raw: unknown, fallback = 'pagina'): string {
  const base = cleanStr(raw, 120)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (base || fallback).slice(0, 80);
}

function nowSQL(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(
    d.getMinutes()
  )}:${p(d.getSeconds())}`;
}

function todayISO(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function onlyDigits(val: unknown): string {
  return typeof val === 'string' ? val.replace(/\D/g, '') : '';
}

function inferServiceCategory(nome: string, tags: string): string {
  const text = `${nome} ${tags}`.toLowerCase();
  if (/vitrifica|ceram|ppf|prote/.test(text)) return 'Proteção & Vitrificação';
  if (/poliment|espelh|corre|pintur|farol/.test(text)) return 'Polimento Técnico';
  if (/higien|couro|ozoni|intern|estof|banco/.test(text)) return 'Higienização Interna';
  if (/motor|chassi|freio|roda/.test(text)) return 'Motor & Rodas';
  return 'Lavagem Detalhada';
}

export interface CmsSettingsRecord {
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

export interface CmsMenuRecord {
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

export interface CmsPageSectionRecord {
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

export interface CmsPageRecord {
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
  sections: CmsPageSectionRecord[];
}

export interface CmsBannerRecord {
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

export interface CmsServiceRecord {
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

export interface CmsGalleryCategoryRecord {
  id: number;
  nome: string;
  slug: string;
  descricao: string;
  ordem: number;
  ativo: boolean;
}

export interface CmsGalleryRecord {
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

export interface CmsTestimonialRecord {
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

export interface CmsSiteSnapshot {
  settings: CmsSettingsRecord;
  contact: CmsContactInfo;
  menus: CmsMenuRecord[];
  pages: CmsPageRecord[];
  banners: CmsBannerRecord[];
  services: CmsServiceRecord[];
  galleryCategories: CmsGalleryCategoryRecord[];
  gallery: CmsGalleryRecord[];
  testimonials: CmsTestimonialRecord[];
}

export class StarCms {
  private readonly getDb: () => DatabaseSync;
  private readonly getModules: () => StarStudioModules;
  private readonly mediaDir: string;
  private readonly memoryMedia = new Map<string, { buf: Buffer; mime: string }>();

  constructor(getDb: () => DatabaseSync, getModules: () => StarStudioModules, mediaDir: string) {
    this.getDb = getDb;
    this.getModules = getModules;
    this.mediaDir = mediaDir;
  }

  public init(): void {
    const db = this.getDb();
    try {
      if (!fs.existsSync(this.mediaDir)) {
        fs.mkdirSync(this.mediaDir, { recursive: true });
      }
    } catch {
      // Fall back to memoryMedia if disk is read-only
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS cms_settings (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        logo_url TEXT NOT NULL DEFAULT '',
        favicon_url TEXT NOT NULL DEFAULT '',
        cor_primaria TEXT NOT NULL DEFAULT '#111418',
        cor_secundaria TEXT NOT NULL DEFAULT '#9A5B13',
        cor_fundo TEXT NOT NULL DEFAULT '#F5F6F8',
        tipografia_titulo TEXT NOT NULL DEFAULT 'Plus Jakarta Sans',
        tipografia_texto TEXT NOT NULL DEFAULT 'DM Sans',
        imagem_fundo_url TEXT NOT NULL DEFAULT '',
        estilo_botao TEXT NOT NULL DEFAULT 'rounded-lg',
        layout_cabecalho TEXT NOT NULL DEFAULT 'clean',
        layout_rodape TEXT NOT NULL DEFAULT 'completo',
        espacamento_secoes TEXT NOT NULL DEFAULT 'equilibrado',
        exibir_busca_servicos INTEGER NOT NULL DEFAULT 1,
        exibir_precos_site INTEGER NOT NULL DEFAULT 1,
        exibir_destaques_servicos INTEGER NOT NULL DEFAULT 1,
        texto_cta_header TEXT NOT NULL DEFAULT 'Área do Cliente',
        link_cta_header TEXT NOT NULL DEFAULT '/?area=cliente',
        sobre_titulo TEXT NOT NULL DEFAULT '',
        sobre_subtitulo TEXT NOT NULL DEFAULT '',
        sobre_historia TEXT NOT NULL DEFAULT '',
        sobre_missao TEXT NOT NULL DEFAULT '',
        sobre_diferenciais_json TEXT NOT NULL DEFAULT '[]',
        sobre_imagem_principal TEXT NOT NULL DEFAULT '',
        sobre_imagem_secundaria TEXT NOT NULL DEFAULT '',
        sobre_anos_mercado TEXT NOT NULL DEFAULT '8+ anos',
        sobre_veiculos_atendidos TEXT NOT NULL DEFAULT '2.400+',
        sobre_satisfacao TEXT NOT NULL DEFAULT '99,4%',
        horarios_atendimento TEXT NOT NULL DEFAULT '',
        mapa_embed_url TEXT NOT NULL DEFAULT '',
        exibir_mapa INTEGER NOT NULL DEFAULT 1,
        whatsapp_flutuante INTEGER NOT NULL DEFAULT 1,
        mensagem_whatsapp_padrao TEXT NOT NULL DEFAULT '',
        seo_title TEXT NOT NULL DEFAULT '',
        seo_description TEXT NOT NULL DEFAULT '',
        seo_keywords TEXT NOT NULL DEFAULT '',
        seo_og_image TEXT NOT NULL DEFAULT '',
        site_publicado INTEGER NOT NULL DEFAULT 1,
        draft_updated_at TEXT NOT NULL DEFAULT '',
        published_at TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS cms_pages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        titulo TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        subtitulo TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'publicado',
        seo_title TEXT NOT NULL DEFAULT '',
        seo_description TEXT NOT NULL DEFAULT '',
        ordem INTEGER NOT NULL DEFAULT 0,
        is_home INTEGER NOT NULL DEFAULT 0,
        criado_em TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cms_page_sections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        page_id INTEGER NOT NULL REFERENCES cms_pages(id) ON DELETE CASCADE,
        tipo TEXT NOT NULL,
        titulo TEXT NOT NULL DEFAULT '',
        subtitulo TEXT NOT NULL DEFAULT '',
        conteudo_texto TEXT NOT NULL DEFAULT '',
        imagem_url TEXT NOT NULL DEFAULT '',
        config_json TEXT NOT NULL DEFAULT '{}',
        ordem INTEGER NOT NULL DEFAULT 0,
        ativo INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS cms_menus (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        parent_id INTEGER REFERENCES cms_menus(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        tipo TEXT NOT NULL DEFAULT 'pagina',
        page_id INTEGER REFERENCES cms_pages(id) ON DELETE SET NULL,
        url TEXT NOT NULL DEFAULT '',
        target TEXT NOT NULL DEFAULT '_self',
        ordem INTEGER NOT NULL DEFAULT 0,
        ativo INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS cms_banners (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        titulo TEXT NOT NULL,
        subtitulo TEXT NOT NULL DEFAULT '',
        descricao TEXT NOT NULL DEFAULT '',
        botao_texto TEXT NOT NULL DEFAULT '',
        botao_link TEXT NOT NULL DEFAULT '',
        imagem_url TEXT NOT NULL DEFAULT '',
        ordem INTEGER NOT NULL DEFAULT 0,
        ativo INTEGER NOT NULL DEFAULT 1,
        data_inicio TEXT NOT NULL DEFAULT '',
        data_fim TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS cms_servicos_config (
        servicos_id INTEGER PRIMARY KEY REFERENCES servicos(idServicos) ON DELETE CASCADE,
        categoria TEXT NOT NULL DEFAULT 'Lavagem Detalhada',
        descricao_site TEXT NOT NULL DEFAULT '',
        preco_promocional REAL,
        exibir_preco INTEGER NOT NULL DEFAULT 1,
        exibir_no_site INTEGER NOT NULL DEFAULT 1,
        ativo INTEGER NOT NULL DEFAULT 1,
        ordem INTEGER NOT NULL DEFAULT 0,
        imagem_url TEXT NOT NULL DEFAULT '',
        destaque INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS cms_gallery_categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        descricao TEXT NOT NULL DEFAULT '',
        ordem INTEGER NOT NULL DEFAULT 0,
        ativo INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS cms_gallery (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category_id INTEGER REFERENCES cms_gallery_categories(id) ON DELETE SET NULL,
        galeria_nome TEXT NOT NULL DEFAULT 'Estúdio',
        titulo TEXT NOT NULL,
        descricao TEXT NOT NULL DEFAULT '',
        imagem_url TEXT NOT NULL DEFAULT '',
        imagem_antes_url TEXT NOT NULL DEFAULT '',
        imagem_depois_url TEXT NOT NULL DEFAULT '',
        is_antes_depois INTEGER NOT NULL DEFAULT 0,
        ordem INTEGER NOT NULL DEFAULT 0,
        publicado INTEGER NOT NULL DEFAULT 1,
        criado_em TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cms_testimonials (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cliente_nome TEXT NOT NULL,
        veiculo TEXT NOT NULL DEFAULT '',
        servico TEXT NOT NULL DEFAULT '',
        texto TEXT NOT NULL,
        nota INTEGER NOT NULL DEFAULT 5,
        ativo INTEGER NOT NULL DEFAULT 1,
        ordem INTEGER NOT NULL DEFAULT 0,
        criado_em TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cms_publications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        versao INTEGER NOT NULL,
        titulo TEXT NOT NULL,
        notas TEXT NOT NULL DEFAULT '',
        snapshot_json TEXT NOT NULL,
        snapshot_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'publicado',
        publicado_por TEXT NOT NULL DEFAULT '',
        ativo INTEGER NOT NULL DEFAULT 0,
        criado_em TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cms_solicitacoes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo TEXT NOT NULL DEFAULT 'orcamento',
        nome TEXT NOT NULL,
        telefone TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        documento TEXT NOT NULL DEFAULT '',
        veiculo TEXT NOT NULL DEFAULT '',
        placa TEXT NOT NULL DEFAULT '',
        servico_id INTEGER,
        servico_nome TEXT NOT NULL DEFAULT '',
        data_preferida TEXT NOT NULL DEFAULT '',
        hora_preferida TEXT NOT NULL DEFAULT '',
        mensagem TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'nova',
        cliente_id INTEGER,
        orcamento_id INTEGER,
        agendamento_id INTEGER,
        criado_em TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
      );
    `);

    const settingsCols = db
      .prepare('PRAGMA table_info(cms_settings)')
      .all() as Array<{ name: string }>;
    if (!settingsCols.some((c) => c.name === 'exibir_precos_site')) {
      db.exec('ALTER TABLE cms_settings ADD COLUMN exibir_precos_site INTEGER NOT NULL DEFAULT 1;');
    }
    if (!settingsCols.some((c) => c.name === 'exibir_destaques_servicos')) {
      db.exec('ALTER TABLE cms_settings ADD COLUMN exibir_destaques_servicos INTEGER NOT NULL DEFAULT 1;');
    }

    this.seedDefaults();
  }

  private seedDefaults(): void {
    const db = this.getDb();
    const now = nowSQL();

    const settingsCount = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM cms_settings').get() as Record<string, unknown>)?.cnt) ?? 0
    );
    if (settingsCount === 0) {
      const diferentiais = [
        {
          titulo: 'Inspeção Técnica & Vistoria Digital',
          descricao:
            'Todo veículo passa por registro detalhado de entrada e saída com acompanhamento direto na Área do Cliente.',
        },
        {
          titulo: 'Produtos Certificados & Proteção Real',
          descricao:
            'Vitrificadores cerâmicos, selantes e higienização técnica sem agressão a verniz, plásticos ou couro automotivo.',
        },
        {
          titulo: 'Ambiente Climatizado & Controle de Iluminação',
          descricao:
            'Cabine dedicada com iluminação de inspeção para correção de pintura livre de hologramas e micro-riscos.',
        },
      ];
      db.prepare(`
        INSERT INTO cms_settings (
          id, logo_url, favicon_url, cor_primaria, cor_secundaria, cor_fundo,
          tipografia_titulo, tipografia_texto, imagem_fundo_url, estilo_botao,
          layout_cabecalho, layout_rodape, espacamento_secoes, exibir_busca_servicos, exibir_precos_site, exibir_destaques_servicos,
          texto_cta_header, link_cta_header,
          sobre_titulo, sobre_subtitulo, sobre_historia, sobre_missao, sobre_diferenciais_json,
          sobre_imagem_principal, sobre_imagem_secundaria, sobre_anos_mercado, sobre_veiculos_atendidos, sobre_satisfacao,
          horarios_atendimento, mapa_embed_url, exibir_mapa, whatsapp_flutuante, mensagem_whatsapp_padrao,
          seo_title, seo_description, seo_keywords, seo_og_image,
          site_publicado, draft_updated_at, published_at
        ) VALUES (
          1, '', '', '#111418', '#9A5B13', '#F5F6F8',
          'Plus Jakarta Sans', 'DM Sans', '', 'rounded-lg',
          'clean', 'completo', 'equilibrado', 1, 1, 1,
          'Área do Cliente', '/?area=cliente',
          'Precisão técnica para valorizar cada detalhe do seu veículo',
          'Estética Automotiva Especializada',
          'A STAR STUDIO CAR nasceu da paixão por preservação automotiva e acabamento de alto padrão. Combinamos protocolos técnicos de descontaminação, correção de pintura em múltiplos estágios e proteção cerâmica com transparência total do início ao pós-venda.',
          'Entregar resultado visível e mensurável, preservando originalidade, brilho e proteção do patrimônio de cada cliente.',
          ?, '/src/assets/images/about_studio_bay_1797588747444.jpg', '/src/assets/images/service_ceramic_coating_1797588744236.jpg',
          '8+ anos', '2.400+ veículos', '99,4% aprovação',
          'Segunda a Sexta: 08h30 às 18h00 · Sábado: 08h30 às 14h00', '', 1, 1,
          'Olá! Vi o site da STAR STUDIO CAR e gostaria de solicitar um orçamento.',
          'STAR STUDIO CAR — Estética Automotiva de Alto Padrão',
          'Vitrificação cerâmica, polimento técnico, higienização interna e detalhamento automotivo profissional com acompanhamento digital.',
          'estética automotiva, vitrificação, polimento técnico, higienização automotiva, star studio car',
          '/src/assets/images/hero_detailing_studio_1797588744664.jpg',
          1, ?, ?
        )
      `).run(JSON.stringify(diferentiais), now, now);
    }

    // Seed services CMS config non-destructively for any SQL servico without config yet
    const servicosRows = db
      .prepare('SELECT idServicos, nome, tags FROM servicos ORDER BY idServicos ASC')
      .all() as Array<{ idServicos: number; nome: string; tags: string }>;
    const insertSrvCfg = db.prepare(`
      INSERT OR IGNORE INTO cms_servicos_config
        (servicos_id, categoria, descricao_site, preco_promocional, exibir_preco, exibir_no_site, ativo, ordem, imagem_url, destaque)
      VALUES (?, ?, '', NULL, 1, 1, 1, ?, ?, ?)
    `);
    servicosRows.forEach((srv, idx) => {
      const cat = inferServiceCategory(String(srv.nome ?? ''), String(srv.tags ?? ''));
      let img = '/src/assets/images/service_ceramic_coating_1797588744236.jpg';
      if (cat === 'Higienização Interna') img = '/src/assets/images/service_interior_detailing_1797588744436.jpg';
      else if (cat === 'Polimento Técnico') img = '/src/assets/images/gallery_paint_correction_1797588745937.jpg';
      else if (cat === 'Lavagem Detalhada') img = '/src/assets/images/hero_detailing_studio_1797588744664.jpg';
      insertSrvCfg.run(srv.idServicos, cat, idx + 1, img, idx < 6 ? 1 : 0);
    });

    const pageCount = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM cms_pages').get() as Record<string, unknown>)?.cnt) ?? 0
    );
    if (pageCount === 0) {
      const pHome = Number(
        db
          .prepare(
            `INSERT INTO cms_pages (titulo, slug, subtitulo, status, seo_title, seo_description, ordem, is_home, criado_em, atualizado_em)
             VALUES (?, ?, ?, 'publicado', ?, ?, 1, 1, ?, ?)`
          )
          .run(
            'Início',
            'inicio',
            'Estética Automotiva Especializada',
            'STAR STUDIO CAR — Estética Automotiva',
            'Vitrificação, polimento técnico e detalhamento automotivo com garantia e transparência.',
            now,
            now
          ).lastInsertRowid
      );

      const pSobre = Number(
        db
          .prepare(
            `INSERT INTO cms_pages (titulo, slug, subtitulo, status, seo_title, seo_description, ordem, is_home, criado_em, atualizado_em)
             VALUES (?, ?, ?, 'publicado', ?, ?, 2, 0, ?, ?)`
          )
          .run(
            'A Empresa',
            'a-empresa',
            'Conheça nossa estrutura e metodologia técnica',
            'A Empresa — STAR STUDIO CAR',
            'História, padrões de qualidade e estrutura dedicada à estética automotiva.',
            now,
            now
          ).lastInsertRowid
      );

      const pServicos = Number(
        db
          .prepare(
            `INSERT INTO cms_pages (titulo, slug, subtitulo, status, seo_title, seo_description, ordem, is_home, criado_em, atualizado_em)
             VALUES (?, ?, ?, 'publicado', ?, ?, 3, 0, ?, ?)`
          )
          .run(
            'Serviços e Preços',
            'servicos',
            'Catálogo completo com transparência de escopo e valores',
            'Serviços e Preços — STAR STUDIO CAR',
            'Confira nossos pacotes de lavagem detalhada, polimento, vitrificação cerâmica e higienização.',
            now,
            now
          ).lastInsertRowid
      );

      const pGaleria = Number(
        db
          .prepare(
            `INSERT INTO cms_pages (titulo, slug, subtitulo, status, seo_title, seo_description, ordem, is_home, criado_em, atualizado_em)
             VALUES (?, ?, ?, 'publicado', ?, ?, 4, 0, ?, ?)`
          )
          .run(
            'Galeria',
            'galeria',
            'Resultados reais e comparativos de Antes & Depois',
            'Galeria de Resultados — STAR STUDIO CAR',
            'Portfólio de correção de pintura, vitrificação e detalhamento interno.',
            now,
            now
          ).lastInsertRowid
      );

      const pContato = Number(
        db
          .prepare(
            `INSERT INTO cms_pages (titulo, slug, subtitulo, status, seo_title, seo_description, ordem, is_home, criado_em, atualizado_em)
             VALUES (?, ?, ?, 'publicado', ?, ?, 5, 0, ?, ?)`
          )
          .run(
            'Contato',
            'contato',
            'Solicite um orçamento ou agende uma avaliação',
            'Contato e Orçamento — STAR STUDIO CAR',
            'Fale com a STAR STUDIO CAR, confira nossos horários e agende o cuidado ideal para seu veículo.',
            now,
            now
          ).lastInsertRowid
      );

      const insSec = db.prepare(`
        INSERT INTO cms_page_sections (page_id, tipo, titulo, subtitulo, conteudo_texto, imagem_url, config_json, ordem, ativo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
      `);

      // Home sections (all modular and draggable)
      insSec.run(pHome, 'banners', 'Destaques do Estúdio', '', '', '', '{}', 1);
      insSec.run(
        pHome,
        'servicos',
        'Serviços em Destaque',
        'Protocolos executados com precisão técnica e insumos certificados',
        'Selecione o serviço ideal ou solicite avaliação personalizada para o seu veículo.',
        '',
        JSON.stringify({ onlyFeatured: true, maxItems: 6 }),
        2
      );
      insSec.run(
        pHome,
        'sobre',
        'Estrutura e Compromisso STAR STUDIO CAR',
        'Por que proprietários exigentes confiam seus veículos ao nosso estúdio',
        '',
        '/src/assets/images/about_studio_bay_1797588747444.jpg',
        '{}',
        3
      );
      insSec.run(
        pHome,
        'galeria',
        'Resultados em Foco',
        'Antes e Depois comprovados em estúdio',
        '',
        '',
        JSON.stringify({ maxItems: 6 }),
        4
      );
      insSec.run(
        pHome,
        'depoimentos',
        'O que dizem nossos clientes',
        'Avaliações reais de quem acompanha o cuidado do veículo conosco',
        '',
        '',
        '{}',
        5
      );
      insSec.run(
        pHome,
        'orcamento',
        'Solicite seu Orçamento ou Agendamento',
        'Nossa equipe responde rapidamente com disponibilidade e proposta sob medida',
        '',
        '',
        '{}',
        6
      );

      // Sub-pages sections
      insSec.run(pSobre, 'sobre', 'Nossa História & Estrutura', 'Excelência em cada etapa do processo', '', '/src/assets/images/about_studio_bay_1797588747444.jpg', '{}', 1);
      insSec.run(pSobre, 'cta', 'Agende uma avaliação técnica presencial', 'Analisamos pintura, interior e estado geral sem compromisso.', 'Conheça nosso estúdio e receba um diagnóstico transparente.', '', JSON.stringify({ buttonText: 'Solicitar Avaliação', buttonLink: '/contato' }), 2);

      insSec.run(pServicos, 'servicos', 'Catálogo Completo de Serviços', 'Valores atualizados diretamente pelo sistema do estúdio', '', '', JSON.stringify({ onlyFeatured: false }), 1);
      insSec.run(pServicos, 'orcamento', 'Ficou com dúvida sobre qual pacote escolher?', 'Envie os dados do seu veículo e receba recomendação técnica', '', '', '{}', 2);

      insSec.run(pGaleria, 'galeria', 'Galeria de Resultados e Antes & Depois', 'Acompanhe o padrão de acabamento entregue em cada projeto', '', '', JSON.stringify({ maxItems: 24 }), 1);

      insSec.run(pContato, 'contato', 'Canais de Atendimento e Localização', 'Fale conosco ou venha visitar nosso estúdio', '', '', '{}', 1);
      insSec.run(pContato, 'orcamento', 'Formulário de Orçamento e Agendamento', 'Escolha entre solicitar orçamento ou pré-agendar um horário', '', '', '{}', 2);

      // Seed default menus: INÍCIO | A EMPRESA | SERVIÇOS | GALERIA | CONTATO | ÁREA DO CLIENTE
      const insMenu = db.prepare(`
        INSERT INTO cms_menus (parent_id, label, tipo, page_id, url, target, ordem, ativo)
        VALUES (NULL, ?, ?, ?, ?, '_self', ?, 1)
      `);
      insMenu.run('INÍCIO', 'pagina', pHome, '/', 1);
      insMenu.run('A EMPRESA', 'pagina', pSobre, '/a-empresa', 2);
      insMenu.run('SERVIÇOS', 'pagina', pServicos, '/servicos', 3);
      insMenu.run('GALERIA', 'pagina', pGaleria, '/galeria', 4);
      insMenu.run('CONTATO', 'pagina', pContato, '/contato', 5);
      insMenu.run('ÁREA DO CLIENTE', 'portal_cliente', null, '/?area=cliente', 6);
    }

    const bannerCount = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM cms_banners').get() as Record<string, unknown>)?.cnt) ?? 0
    );
    if (bannerCount === 0) {
      db.prepare(`
        INSERT INTO cms_banners (titulo, subtitulo, descricao, botao_texto, botao_link, imagem_url, ordem, ativo, data_inicio, data_fim)
        VALUES
          (?, ?, ?, ?, ?, ?, 1, 1, '', ''),
          (?, ?, ?, ?, ?, ?, 2, 1, '', '')
      `).run(
        'Brilho profundo e proteção cerâmica de longa duração',
        'ESTÉTICA AUTOMOTIVA DE ALTO PADRÃO',
        'Correção de pintura em estúdio climatizado, vitrificação cerâmica e acompanhamento completo com fotos na Área do Cliente.',
        'Solicitar Orçamento',
        '/contato',
        '/src/assets/images/hero_detailing_studio_1797588744664.jpg',
        'Higienização interna e hidratação de couro técnico',
        'CONFORTO & PRESERVAÇÃO',
        'Descontaminação profunda de estofados, plásticos e ar-condicionado com produtos biodegradáveis e acabamento original fosco.',
        'Ver Serviços',
        '/servicos',
        '/src/assets/images/service_interior_detailing_1797588744436.jpg'
      );
    }

    const catCount = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM cms_gallery_categories').get() as Record<string, unknown>)?.cnt) ?? 0
    );
    let catPintura = 1;
    let catInterno = 2;
    if (catCount === 0) {
      catPintura = Number(
        db
          .prepare(
            "INSERT INTO cms_gallery_categories (nome, slug, descricao, ordem, ativo) VALUES ('Correção & Vitrificação', 'correcao-vitrificacao', 'Polimento técnico e proteção cerâmica', 1, 1)"
          )
          .run().lastInsertRowid
      );
      catInterno = Number(
        db
          .prepare(
            "INSERT INTO cms_gallery_categories (nome, slug, descricao, ordem, ativo) VALUES ('Detalhamento Interno', 'detalhamento-interno', 'Higienização e tratamento de couro', 2, 1)"
          )
          .run().lastInsertRowid
      );
    }

    const galCount = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM cms_gallery').get() as Record<string, unknown>)?.cnt) ?? 0
    );
    if (galCount === 0) {
      const insGal = db.prepare(`
        INSERT INTO cms_gallery (category_id, galeria_nome, titulo, descricao, imagem_url, imagem_antes_url, imagem_depois_url, is_antes_depois, ordem, publicado, criado_em)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `);
      insGal.run(
        catPintura,
        'Correção de Pintura',
        'Remoção de Micro-Riscos & Espelhamento',
        'Transformação visível no verniz com remoção de marcas de lavagem e aplicação de coating cerâmico.',
        '/src/assets/images/gallery_paint_correction_1797588745937.jpg',
        '/src/assets/images/studio_detailing_banner_1796560916743.jpg',
        '/src/assets/images/gallery_paint_correction_1797588745937.jpg',
        1,
        1,
        now
      );
      insGal.run(
        catPintura,
        'Vitrificação',
        'Aplicação de Proteção Cerâmica 9H',
        'Camada protetora com alta repelência à água, proteção UV e brilho profundo.',
        '/src/assets/images/service_ceramic_coating_1797588744236.jpg',
        '',
        '',
        0,
        2,
        now
      );
      insGal.run(
        catInterno,
        'Interior Premium',
        'Higienização & Hidratação de Couro',
        'Acabamento acetinado livre de oleosidade, preservando a maciez e o aroma original de fábrica.',
        '/src/assets/images/service_interior_detailing_1797588744436.jpg',
        '',
        '',
        0,
        3,
        now
      );
    }

    const testCount = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM cms_testimonials').get() as Record<string, unknown>)?.cnt) ?? 0
    );
    if (testCount === 0) {
      const insTest = db.prepare(`
        INSERT INTO cms_testimonials (cliente_nome, veiculo, servico, texto, nota, ativo, ordem, criado_em)
        VALUES (?, ?, ?, ?, ?, 1, ?, ?)
      `);
      insTest.run(
        'Ricardo Almeida',
        'BMW 320i M Sport',
        'Vitrificação Cerâmica + Polimento',
        'Impressionante o nível de atenção aos detalhes. Recebi as fotos do processo direto na Área do Cliente e o carro saiu melhor que zero km.',
        5,
        1,
        now
      );
      insTest.run(
        'Camila Ferreira',
        'Jeep Compass Limited',
        'Higienização Interna & Couro',
        'Atendimento pontual, orçamento claro e o interior ficou completamente renovado sem cheiro forte de produtos químicos.',
        5,
        2,
        now
      );
      insTest.run(
        'Eduardo Santos',
        'Porsche Macan',
        'Correção Técnica de Pintura',
        'Equipe extremamente técnica. Eliminaram todas as marcas de lavagem anteriores e explicaram toda a manutenção preventiva.',
        5,
        3,
        now
      );
    }

    // Seed initial publication v1 if none exists yet so the live site renders immediately
    const pubCount = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM cms_publications').get() as Record<string, unknown>)?.cnt) ?? 0
    );
    if (pubCount === 0) {
      this.publishSite('Sistema (Publicação inicial)', 'Publicação inicial automática do site institucional');
    }
  }

  /* ========================= READ HELPERS ========================= */
  public getSettings(): CmsSettingsRecord {
    const db = this.getDb();
    const row = db.prepare('SELECT * FROM cms_settings WHERE id = 1').get() as Record<string, unknown>;
    let diferenciais: Array<{ titulo: string; descricao: string }> = [];
    try {
      const parsed = JSON.parse(String(row?.sobre_diferenciais_json || '[]'));
      if (Array.isArray(parsed)) {
        diferenciais = parsed
          .filter((x) => x && typeof x === 'object')
          .map((x) => ({
            titulo: cleanStr((x as Record<string, unknown>).titulo, 120),
            descricao: cleanMultiline((x as Record<string, unknown>).descricao, 400),
          }))
          .filter((x) => x.titulo);
      }
    } catch {
      diferenciais = [];
    }

    const estilo = String(row?.estilo_botao || 'rounded-lg');
    const cabecalho = String(row?.layout_cabecalho || 'clean');
    const rodape = String(row?.layout_rodape || 'completo');
    const espaco = String(row?.espacamento_secoes || 'equilibrado');

    return {
      logo_url: String(row?.logo_url ?? ''),
      favicon_url: String(row?.favicon_url ?? ''),
      cor_primaria: safeHexColor(row?.cor_primaria, '#111418'),
      cor_secundaria: safeHexColor(row?.cor_secundaria, '#9A5B13'),
      cor_fundo: safeHexColor(row?.cor_fundo, '#F5F6F8'),
      tipografia_titulo: String(row?.tipografia_titulo || 'Plus Jakarta Sans'),
      tipografia_texto: String(row?.tipografia_texto || 'DM Sans'),
      imagem_fundo_url: String(row?.imagem_fundo_url ?? ''),
      estilo_botao: estilo === 'rounded-none' || estilo === 'rounded-full' ? estilo : 'rounded-lg',
      layout_cabecalho: cabecalho === 'dark' || cabecalho === 'transparent' ? cabecalho : 'clean',
      layout_rodape: rodape === 'minimal' ? 'minimal' : 'completo',
      espacamento_secoes: espaco === 'compacto' || espaco === 'amplo' ? espaco : 'equilibrado',
      exibir_busca_servicos: Number(row?.exibir_busca_servicos ?? 1) === 1,
      exibir_precos_site: Number(row?.exibir_precos_site ?? 1) === 1,
      exibir_destaques_servicos: Number(row?.exibir_destaques_servicos ?? 1) === 1,
      texto_cta_header: String(row?.texto_cta_header || 'Área do Cliente'),
      link_cta_header: String(row?.link_cta_header || '/?area=cliente'),
      sobre_titulo: String(row?.sobre_titulo ?? ''),
      sobre_subtitulo: String(row?.sobre_subtitulo ?? ''),
      sobre_historia: String(row?.sobre_historia ?? ''),
      sobre_missao: String(row?.sobre_missao ?? ''),
      sobre_diferenciais: diferenciais,
      sobre_imagem_principal: String(row?.sobre_imagem_principal ?? ''),
      sobre_imagem_secundaria: String(row?.sobre_imagem_secundaria ?? ''),
      sobre_anos_mercado: String(row?.sobre_anos_mercado ?? ''),
      sobre_veiculos_atendidos: String(row?.sobre_veiculos_atendidos ?? ''),
      sobre_satisfacao: String(row?.sobre_satisfacao ?? ''),
      horarios_atendimento: String(row?.horarios_atendimento ?? ''),
      mapa_embed_url: String(row?.mapa_embed_url ?? ''),
      exibir_mapa: Number(row?.exibir_mapa ?? 1) === 1,
      whatsapp_flutuante: Number(row?.whatsapp_flutuante ?? 1) === 1,
      mensagem_whatsapp_padrao: String(row?.mensagem_whatsapp_padrao ?? ''),
      seo_title: String(row?.seo_title ?? ''),
      seo_description: String(row?.seo_description ?? ''),
      seo_keywords: String(row?.seo_keywords ?? ''),
      seo_og_image: String(row?.seo_og_image ?? ''),
      site_publicado: Number(row?.site_publicado ?? 1) === 1,
      draft_updated_at: String(row?.draft_updated_at ?? ''),
      published_at: String(row?.published_at ?? ''),
    };
  }

  public getContactInfo(): CmsContactInfo {
    const emitente = this.getModules().getEmitente();
    const settings = this.getSettings();
    return {
      nome_empresa: emitente.nome || emitente.nome_fantasia || 'STAR STUDIO CAR',
      nome_fantasia: emitente.nome_fantasia || 'STAR STUDIO CAR',
      cnpj: emitente.cnpj || '',
      telefone: emitente.telefone || '',
      whatsapp: emitente.whatsapp || '',
      email: emitente.email || '',
      rua: emitente.rua || '',
      numero: emitente.numero || '',
      complemento: emitente.complemento || '',
      bairro: emitente.bairro || '',
      cidade: emitente.cidade || '',
      uf: emitente.uf || '',
      cep: emitente.cep || '',
      instagram: emitente.instagram || '',
      facebook: emitente.facebook || '',
      youtube: emitente.youtube || '',
      website: emitente.website || '',
      google_business: emitente.google_business || '',
      maps_url: emitente.maps_url || '',
      horarios_atendimento: settings.horarios_atendimento,
      mapa_embed_url: settings.mapa_embed_url,
      exibir_mapa: settings.exibir_mapa,
      whatsapp_flutuante: settings.whatsapp_flutuante,
      mensagem_whatsapp_padrao: settings.mensagem_whatsapp_padrao,
    };
  }

  public listMenus(): CmsMenuRecord[] {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT m.*, p.slug AS page_slug
        FROM cms_menus m
        LEFT JOIN cms_pages p ON p.id = m.page_id
        ORDER BY COALESCE(m.parent_id, 0) ASC, m.ordem ASC, m.id ASC
      `)
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const tipo = String(r.tipo || 'pagina');
      return {
        id: Number(r.id),
        parent_id: r.parent_id !== null && r.parent_id !== undefined ? Number(r.parent_id) : null,
        label: String(r.label ?? ''),
        tipo:
          tipo === 'externo' || tipo === 'ancora' || tipo === 'portal_cliente' ? tipo : 'pagina',
        page_id: r.page_id !== null && r.page_id !== undefined ? Number(r.page_id) : null,
        page_slug: r.page_slug ? String(r.page_slug) : null,
        url: String(r.url ?? ''),
        target: r.target === '_blank' ? '_blank' : '_self',
        ordem: Number(r.ordem ?? 0),
        ativo: Number(r.ativo ?? 1) === 1,
      };
    });
  }

  public listPages(): CmsPageRecord[] {
    const db = this.getDb();
    const pages = db
      .prepare('SELECT * FROM cms_pages ORDER BY is_home DESC, ordem ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    const sections = db
      .prepare('SELECT * FROM cms_page_sections ORDER BY page_id ASC, ordem ASC, id ASC')
      .all() as Array<Record<string, unknown>>;

    const secMap = new Map<number, CmsPageSectionRecord[]>();
    for (const s of sections) {
      const pid = Number(s.page_id);
      let cfg: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(String(s.config_json || '{}'));
        if (parsed && typeof parsed === 'object') cfg = parsed as Record<string, unknown>;
      } catch {
        cfg = {};
      }
      const list = secMap.get(pid) ?? [];
      list.push({
        id: Number(s.id),
        page_id: pid,
        tipo: String(s.tipo || 'texto_imagem') as CmsPageSectionRecord['tipo'],
        titulo: String(s.titulo ?? ''),
        subtitulo: String(s.subtitulo ?? ''),
        conteudo_texto: String(s.conteudo_texto ?? ''),
        imagem_url: String(s.imagem_url ?? ''),
        config_json: cfg,
        ordem: Number(s.ordem ?? 0),
        ativo: Number(s.ativo ?? 1) === 1,
      });
      secMap.set(pid, list);
    }

    return pages.map((p) => {
      const st = String(p.status || 'rascunho');
      return {
        id: Number(p.id),
        titulo: String(p.titulo ?? ''),
        slug: String(p.slug ?? ''),
        subtitulo: String(p.subtitulo ?? ''),
        status: st === 'publicado' || st === 'despublicado' ? st : 'rascunho',
        seo_title: String(p.seo_title ?? ''),
        seo_description: String(p.seo_description ?? ''),
        ordem: Number(p.ordem ?? 0),
        is_home: Number(p.is_home ?? 0) === 1,
        criado_em: String(p.criado_em ?? ''),
        atualizado_em: String(p.atualizado_em ?? ''),
        sections: secMap.get(Number(p.id)) ?? [],
      };
    });
  }

  public listBanners(): CmsBannerRecord[] {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT * FROM cms_banners ORDER BY ordem ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      titulo: String(r.titulo ?? ''),
      subtitulo: String(r.subtitulo ?? ''),
      descricao: String(r.descricao ?? ''),
      botao_texto: String(r.botao_texto ?? ''),
      botao_link: String(r.botao_link ?? ''),
      imagem_url: String(r.imagem_url ?? ''),
      ordem: Number(r.ordem ?? 0),
      ativo: Number(r.ativo ?? 1) === 1,
      data_inicio: String(r.data_inicio ?? ''),
      data_fim: String(r.data_fim ?? ''),
    }));
  }

  public listServicesForCms(): CmsServiceRecord[] {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT
          s.idServicos, s.nome, s.descricao, s.preco, s.manutencao_obrigatoria, s.intervalos_meses, s.tags,
          (SELECT COUNT(*) FROM servicos_os so WHERE so.servicos_id = s.idServicos) AS osCount,
          COALESCE(cfg.categoria, 'Lavagem Detalhada') AS categoria,
          COALESCE(cfg.descricao_site, '') AS descricao_site,
          cfg.preco_promocional,
          COALESCE(cfg.exibir_preco, 1) AS exibir_preco,
          COALESCE(cfg.exibir_no_site, 1) AS exibir_no_site,
          COALESCE(cfg.ativo, 1) AS ativo,
          COALESCE(cfg.ordem, s.idServicos) AS ordem,
          COALESCE(cfg.imagem_url, '') AS imagem_url,
          COALESCE(cfg.destaque, 0) AS destaque
        FROM servicos s
        LEFT JOIN cms_servicos_config cfg ON cfg.servicos_id = s.idServicos
        ORDER BY COALESCE(cfg.ordem, s.idServicos) ASC, s.nome COLLATE NOCASE ASC
      `)
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      idServicos: Number(r.idServicos),
      nome: String(r.nome ?? ''),
      descricao: String(r.descricao ?? ''),
      preco: Number(r.preco ?? 0),
      manutencao_obrigatoria: Number(r.manutencao_obrigatoria ?? 0) === 1,
      intervalos_meses: String(r.intervalos_meses ?? ''),
      tags: String(r.tags ?? ''),
      osCount: Number(r.osCount ?? 0),
      categoria: String(r.categoria || 'Lavagem Detalhada'),
      descricao_site: String(r.descricao_site ?? ''),
      preco_promocional:
        r.preco_promocional !== null && r.preco_promocional !== undefined
          ? Number(r.preco_promocional)
          : null,
      exibir_preco: Number(r.exibir_preco ?? 1) === 1,
      exibir_no_site: Number(r.exibir_no_site ?? 1) === 1,
      ativo: Number(r.ativo ?? 1) === 1,
      ordem: Number(r.ordem ?? 0),
      imagem_url: String(r.imagem_url ?? ''),
      destaque: Number(r.destaque ?? 0) === 1,
    }));
  }

  public listGalleryCategories(): CmsGalleryCategoryRecord[] {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT * FROM cms_gallery_categories ORDER BY ordem ASC, id ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      nome: String(r.nome ?? ''),
      slug: String(r.slug ?? ''),
      descricao: String(r.descricao ?? ''),
      ordem: Number(r.ordem ?? 0),
      ativo: Number(r.ativo ?? 1) === 1,
    }));
  }

  public listGallery(): CmsGalleryRecord[] {
    const db = this.getDb();
    const rows = db
      .prepare(`
        SELECT g.*, COALESCE(c.nome, 'Geral') AS category_nome
        FROM cms_gallery g
        LEFT JOIN cms_gallery_categories c ON c.id = g.category_id
        ORDER BY g.ordem ASC, g.id DESC
      `)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      category_id: r.category_id !== null && r.category_id !== undefined ? Number(r.category_id) : null,
      category_nome: String(r.category_nome ?? 'Geral'),
      galeria_nome: String(r.galeria_nome ?? 'Estúdio'),
      titulo: String(r.titulo ?? ''),
      descricao: String(r.descricao ?? ''),
      imagem_url: String(r.imagem_url ?? ''),
      imagem_antes_url: String(r.imagem_antes_url ?? ''),
      imagem_depois_url: String(r.imagem_depois_url ?? ''),
      is_antes_depois: Number(r.is_antes_depois ?? 0) === 1,
      ordem: Number(r.ordem ?? 0),
      publicado: Number(r.publicado ?? 1) === 1,
      criado_em: String(r.criado_em ?? ''),
    }));
  }

  public listTestimonials(): CmsTestimonialRecord[] {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT * FROM cms_testimonials ORDER BY ordem ASC, id DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      cliente_nome: String(r.cliente_nome ?? ''),
      veiculo: String(r.veiculo ?? ''),
      servico: String(r.servico ?? ''),
      texto: String(r.texto ?? ''),
      nota: Math.min(5, Math.max(1, Math.trunc(Number(r.nota ?? 5)))),
      ativo: Number(r.ativo ?? 1) === 1,
      ordem: Number(r.ordem ?? 0),
      criado_em: String(r.criado_em ?? ''),
    }));
  }

  public buildCanonicalSnapshot(): CmsSiteSnapshot {
    return {
      settings: this.getSettings(),
      contact: this.getContactInfo(),
      menus: this.listMenus(),
      pages: this.listPages(),
      banners: this.listBanners(),
      services: this.listServicesForCms(),
      galleryCategories: this.listGalleryCategories(),
      gallery: this.listGallery(),
      testimonials: this.listTestimonials(),
    };
  }

  private computeSnapshotHash(snapshot: CmsSiteSnapshot): string {
    // Ignore volatile timestamps when detecting pending unpublished changes
    const normalized: CmsSiteSnapshot = {
      ...snapshot,
      settings: {
        ...snapshot.settings,
        draft_updated_at: '',
        published_at: '',
      },
    };
    return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  }

  private touchDraftTimestamp(): void {
    this.getDb()
      .prepare('UPDATE cms_settings SET draft_updated_at = ? WHERE id = 1')
      .run(nowSQL());
  }

  /* ========================= ADMIN OVERVIEW & PREVIEW ========================= */
  public getAdminOverview() {
    const snapshot = this.buildCanonicalSnapshot();
    const draftHash = this.computeSnapshotHash(snapshot);
    const pubStatus = this.getPublicationStatus(draftHash);
    const solicitacoesStats = this.getDb()
      .prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'nova' THEN 1 ELSE 0 END) AS novas,
          SUM(CASE WHEN status = 'convertida' THEN 1 ELSE 0 END) AS convertidas
        FROM cms_solicitacoes
      `)
      .get() as Record<string, unknown>;

    return {
      ...snapshot,
      publication: pubStatus,
      solicitacoesStats: {
        total: Number(solicitacoesStats?.total ?? 0),
        novas: Number(solicitacoesStats?.novas ?? 0),
        convertidas: Number(solicitacoesStats?.convertidas ?? 0),
      },
    };
  }

  public getPublicationStatus(precomputedDraftHash?: string) {
    const db = this.getDb();
    const settings = this.getSettings();
    const draftHash = precomputedDraftHash ?? this.computeSnapshotHash(this.buildCanonicalSnapshot());
    const activePub = db
      .prepare('SELECT id, versao, titulo, notas, snapshot_hash, status, publicado_por, criado_em FROM cms_publications WHERE ativo = 1 ORDER BY id DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;

    const history = db
      .prepare('SELECT id, versao, titulo, notas, status, publicado_por, ativo, criado_em FROM cms_publications ORDER BY id DESC LIMIT 20')
      .all() as Array<Record<string, unknown>>;

    const hasPendingChanges = activePub
      ? String(activePub.snapshot_hash) !== draftHash
      : true;

    return {
      sitePublicado: settings.site_publicado && Boolean(activePub),
      hasPendingChanges,
      lastPublishedAt: activePub ? String(activePub.criado_em ?? settings.published_at) : null,
      lastPublishedVersion: activePub ? Number(activePub.versao) : null,
      lastPublishedBy: activePub ? String(activePub.publicado_por ?? '') : null,
      draftUpdatedAt: settings.draft_updated_at || null,
      history: history.map((h) => ({
        id: Number(h.id),
        versao: Number(h.versao),
        titulo: String(h.titulo ?? ''),
        notas: String(h.notas ?? ''),
        status: String(h.status ?? 'arquivado'),
        publicado_por: String(h.publicado_por ?? ''),
        ativo: Number(h.ativo ?? 0) === 1,
        criado_em: String(h.criado_em ?? ''),
      })),
    };
  }

  /* ========================= SETTINGS / VISUAL / ABOUT / SEO / CONTACTS ========================= */
  public updateSettings(input: Record<string, unknown>) {
    const db = this.getDb();
    const cur = this.getSettings();

    const logo_url = input.logo_url !== undefined ? cleanSafeAssetUrl(input.logo_url) : cur.logo_url;
    const favicon_url = input.favicon_url !== undefined ? cleanSafeAssetUrl(input.favicon_url) : cur.favicon_url;
    const cor_primaria = safeHexColor(input.cor_primaria, cur.cor_primaria);
    const cor_secundaria = safeHexColor(input.cor_secundaria, cur.cor_secundaria);
    const cor_fundo = safeHexColor(input.cor_fundo, cur.cor_fundo);

    const allowedFonts = new Set([
      'Plus Jakarta Sans',
      'DM Sans',
      'Outfit',
      'Inter',
      'Montserrat',
      'Playfair Display',
    ]);
    const tipografia_titulo =
      typeof input.tipografia_titulo === 'string' && allowedFonts.has(input.tipografia_titulo)
        ? input.tipografia_titulo
        : cur.tipografia_titulo;
    const tipografia_texto =
      typeof input.tipografia_texto === 'string' && allowedFonts.has(input.tipografia_texto)
        ? input.tipografia_texto
        : cur.tipografia_texto;

    const imagem_fundo_url =
      input.imagem_fundo_url !== undefined
        ? cleanSafeAssetUrl(input.imagem_fundo_url)
        : cur.imagem_fundo_url;

    const estilo_botao =
      input.estilo_botao === 'rounded-none' ||
      input.estilo_botao === 'rounded-full' ||
      input.estilo_botao === 'rounded-lg'
        ? input.estilo_botao
        : cur.estilo_botao;

    const layout_cabecalho =
      input.layout_cabecalho === 'dark' ||
      input.layout_cabecalho === 'transparent' ||
      input.layout_cabecalho === 'clean'
        ? input.layout_cabecalho
        : cur.layout_cabecalho;

    const layout_rodape =
      input.layout_rodape === 'minimal' || input.layout_rodape === 'completo'
        ? input.layout_rodape
        : cur.layout_rodape;

    const espacamento_secoes =
      input.espacamento_secoes === 'compacto' ||
      input.espacamento_secoes === 'amplo' ||
      input.espacamento_secoes === 'equilibrado'
        ? input.espacamento_secoes
        : cur.espacamento_secoes;

    const exibir_busca_servicos = safeBoolInt(input.exibir_busca_servicos, cur.exibir_busca_servicos ? 1 : 0);
    const exibir_precos_site = safeBoolInt(input.exibir_precos_site, cur.exibir_precos_site ? 1 : 0);
    const exibir_destaques_servicos = safeBoolInt(
      input.exibir_destaques_servicos,
      cur.exibir_destaques_servicos ? 1 : 0
    );
    const texto_cta_header =
      input.texto_cta_header !== undefined
        ? cleanStr(input.texto_cta_header, 40) || 'Área do Cliente'
        : cur.texto_cta_header;
    const link_cta_header =
      input.link_cta_header !== undefined
        ? cleanSafeNavUrl(input.link_cta_header, 300)
        : cur.link_cta_header;

    const sobre_titulo =
      input.sobre_titulo !== undefined ? cleanStr(input.sobre_titulo, 180) : cur.sobre_titulo;
    const sobre_subtitulo =
      input.sobre_subtitulo !== undefined ? cleanStr(input.sobre_subtitulo, 180) : cur.sobre_subtitulo;
    const sobre_historia =
      input.sobre_historia !== undefined ? cleanMultiline(input.sobre_historia, 4000) : cur.sobre_historia;
    const sobre_missao =
      input.sobre_missao !== undefined ? cleanMultiline(input.sobre_missao, 1000) : cur.sobre_missao;

    let sobre_diferenciais = cur.sobre_diferenciais;
    if (Array.isArray(input.sobre_diferenciais)) {
      sobre_diferenciais = input.sobre_diferenciais
        .filter((x) => x && typeof x === 'object')
        .slice(0, 8)
        .map((x) => ({
          titulo: cleanStr((x as Record<string, unknown>).titulo, 120),
          descricao: cleanMultiline((x as Record<string, unknown>).descricao, 400),
        }))
        .filter((x) => x.titulo);
    }

    const sobre_imagem_principal =
      input.sobre_imagem_principal !== undefined
        ? cleanSafeAssetUrl(input.sobre_imagem_principal)
        : cur.sobre_imagem_principal;
    const sobre_imagem_secundaria =
      input.sobre_imagem_secundaria !== undefined
        ? cleanSafeAssetUrl(input.sobre_imagem_secundaria)
        : cur.sobre_imagem_secundaria;
    const sobre_anos_mercado =
      input.sobre_anos_mercado !== undefined
        ? cleanStr(input.sobre_anos_mercado, 60)
        : cur.sobre_anos_mercado;
    const sobre_veiculos_atendidos =
      input.sobre_veiculos_atendidos !== undefined
        ? cleanStr(input.sobre_veiculos_atendidos, 60)
        : cur.sobre_veiculos_atendidos;
    const sobre_satisfacao =
      input.sobre_satisfacao !== undefined
        ? cleanStr(input.sobre_satisfacao, 60)
        : cur.sobre_satisfacao;

    const horarios_atendimento =
      input.horarios_atendimento !== undefined
        ? cleanMultiline(input.horarios_atendimento, 300)
        : cur.horarios_atendimento;
    const mapa_embed_url =
      input.mapa_embed_url !== undefined ? cleanSafeAssetUrl(input.mapa_embed_url, 600) : cur.mapa_embed_url;
    const exibir_mapa = safeBoolInt(input.exibir_mapa, cur.exibir_mapa ? 1 : 0);
    const whatsapp_flutuante = safeBoolInt(input.whatsapp_flutuante, cur.whatsapp_flutuante ? 1 : 0);
    const mensagem_whatsapp_padrao =
      input.mensagem_whatsapp_padrao !== undefined
        ? cleanStr(input.mensagem_whatsapp_padrao, 300)
        : cur.mensagem_whatsapp_padrao;

    const seo_title = input.seo_title !== undefined ? cleanStr(input.seo_title, 120) : cur.seo_title;
    const seo_description =
      input.seo_description !== undefined
        ? cleanMultiline(input.seo_description, 320)
        : cur.seo_description;
    const seo_keywords =
      input.seo_keywords !== undefined ? cleanStr(input.seo_keywords, 300) : cur.seo_keywords;
    const seo_og_image =
      input.seo_og_image !== undefined ? cleanSafeAssetUrl(input.seo_og_image) : cur.seo_og_image;

    const now = nowSQL();

    db.prepare(`
      UPDATE cms_settings SET
        logo_url = ?, favicon_url = ?, cor_primaria = ?, cor_secundaria = ?, cor_fundo = ?,
        tipografia_titulo = ?, tipografia_texto = ?, imagem_fundo_url = ?, estilo_botao = ?,
        layout_cabecalho = ?, layout_rodape = ?, espacamento_secoes = ?, exibir_busca_servicos = ?, exibir_precos_site = ?, exibir_destaques_servicos = ?,
        texto_cta_header = ?, link_cta_header = ?,
        sobre_titulo = ?, sobre_subtitulo = ?, sobre_historia = ?, sobre_missao = ?, sobre_diferenciais_json = ?,
        sobre_imagem_principal = ?, sobre_imagem_secundaria = ?, sobre_anos_mercado = ?, sobre_veiculos_atendidos = ?, sobre_satisfacao = ?,
        horarios_atendimento = ?, mapa_embed_url = ?, exibir_mapa = ?, whatsapp_flutuante = ?, mensagem_whatsapp_padrao = ?,
        seo_title = ?, seo_description = ?, seo_keywords = ?, seo_og_image = ?,
        draft_updated_at = ?
      WHERE id = 1
    `).run(
      logo_url,
      favicon_url,
      cor_primaria,
      cor_secundaria,
      cor_fundo,
      tipografia_titulo,
      tipografia_texto,
      imagem_fundo_url,
      estilo_botao,
      layout_cabecalho,
      layout_rodape,
      espacamento_secoes,
      exibir_busca_servicos,
      exibir_precos_site,
      exibir_destaques_servicos,
      texto_cta_header,
      link_cta_header,
      sobre_titulo,
      sobre_subtitulo,
      sobre_historia,
      sobre_missao,
      JSON.stringify(sobre_diferenciais),
      sobre_imagem_principal,
      sobre_imagem_secundaria,
      sobre_anos_mercado,
      sobre_veiculos_atendidos,
      sobre_satisfacao,
      horarios_atendimento,
      mapa_embed_url,
      exibir_mapa,
      whatsapp_flutuante,
      mensagem_whatsapp_padrao,
      seo_title,
      seo_description,
      seo_keywords,
      seo_og_image,
      now
    );

    // Sync contact fields to `emitente` if passed in contact sub-object or root
    if (input.contact && typeof input.contact === 'object') {
      const c = input.contact as Record<string, unknown>;
      const curEm = this.getModules().getEmitente();
      this.getModules().updateEmitente({
        ...curEm,
        nome: c.nome_empresa !== undefined ? c.nome_empresa : curEm.nome,
        nome_fantasia: c.nome_fantasia !== undefined ? c.nome_fantasia : curEm.nome_fantasia,
        cnpj: c.cnpj !== undefined ? c.cnpj : curEm.cnpj,
        telefone: c.telefone !== undefined ? c.telefone : curEm.telefone,
        whatsapp: c.whatsapp !== undefined ? c.whatsapp : curEm.whatsapp,
        email: c.email !== undefined ? c.email : curEm.email,
        rua: c.rua !== undefined ? c.rua : curEm.rua,
        numero: c.numero !== undefined ? c.numero : curEm.numero,
        complemento: c.complemento !== undefined ? c.complemento : curEm.complemento,
        bairro: c.bairro !== undefined ? c.bairro : curEm.bairro,
        cidade: c.cidade !== undefined ? c.cidade : curEm.cidade,
        uf: c.uf !== undefined ? c.uf : curEm.uf,
        cep: c.cep !== undefined ? c.cep : curEm.cep,
        instagram: c.instagram !== undefined ? c.instagram : curEm.instagram,
        facebook: c.facebook !== undefined ? c.facebook : curEm.facebook,
        youtube: c.youtube !== undefined ? c.youtube : curEm.youtube,
        website: c.website !== undefined ? c.website : curEm.website,
        google_business: c.google_business !== undefined ? c.google_business : curEm.google_business,
        maps_url: c.maps_url !== undefined ? c.maps_url : curEm.maps_url,
      });
    }

    return {
      settings: this.getSettings(),
      contact: this.getContactInfo(),
      publication: this.getPublicationStatus(),
    };
  }

  /* ========================= MENUS ========================= */
  public saveMenu(input: Record<string, unknown>, id?: number) {
    const db = this.getDb();
    const label = cleanStr(input.label, 60);
    if (!label) throw new Error('Informe o nome do item de menu.');

    const rawTipo = cleanStr(input.tipo, 30);
    const tipo =
      rawTipo === 'externo' || rawTipo === 'ancora' || rawTipo === 'portal_cliente'
        ? rawTipo
        : 'pagina';

    const parentIdRaw = input.parent_id !== null && input.parent_id !== '' && input.parent_id !== undefined
      ? Math.trunc(safeNum(input.parent_id, 0))
      : null;
    const parentId = parentIdRaw && parentIdRaw > 0 && parentIdRaw !== id ? parentIdRaw : null;

    if (parentId && !db.prepare('SELECT 1 FROM cms_menus WHERE id = ?').get(parentId)) {
      throw new Error('Menu pai não encontrado.');
    }

    const pageIdRaw = input.page_id !== null && input.page_id !== '' && input.page_id !== undefined
      ? Math.trunc(safeNum(input.page_id, 0))
      : null;
    let pageId = tipo === 'pagina' && pageIdRaw && pageIdRaw > 0 ? pageIdRaw : null;

    let url = '';
    if (tipo === 'portal_cliente') {
      url = '/?area=cliente';
      pageId = null;
    } else if (tipo === 'pagina') {
      const p = pageId
        ? (db.prepare('SELECT id, slug, is_home FROM cms_pages WHERE id = ?').get(pageId) as
            | { id: number; slug: string; is_home: number }
            | undefined)
        : undefined;
      if (!p) throw new Error('Selecione uma página válida para vincular ao menu.');
      url = p.is_home ? '/' : `/${p.slug}`;
    } else {
      url = cleanSafeNavUrl(input.url, 400);
      if (!url) throw new Error('Informe o endereço ou âncora do link.');
    }

    const target = input.target === '_blank' ? '_blank' : '_self';
    const ativo = safeBoolInt(input.ativo, 1);

    if (id && id > 0) {
      if (!db.prepare('SELECT 1 FROM cms_menus WHERE id = ?').get(id)) {
        throw new Error('Item de menu não encontrado.');
      }
      const ordem = input.ordem !== undefined ? Math.trunc(safeNum(input.ordem, 1)) : undefined;
      if (ordem !== undefined) {
        db.prepare(`
          UPDATE cms_menus
          SET parent_id = ?, label = ?, tipo = ?, page_id = ?, url = ?, target = ?, ordem = ?, ativo = ?
          WHERE id = ?
        `).run(parentId, label, tipo, pageId, url, target, ordem, ativo, id);
      } else {
        db.prepare(`
          UPDATE cms_menus
          SET parent_id = ?, label = ?, tipo = ?, page_id = ?, url = ?, target = ?, ativo = ?
          WHERE id = ?
        `).run(parentId, label, tipo, pageId, url, target, ativo, id);
      }
    } else {
      const maxOrd = Number(
        ((db.prepare('SELECT COALESCE(MAX(ordem), 0) AS mx FROM cms_menus').get() as Record<string, unknown>)?.mx) ?? 0
      );
      const ordem = input.ordem !== undefined ? Math.trunc(safeNum(input.ordem, maxOrd + 1)) : maxOrd + 1;
      db.prepare(`
        INSERT INTO cms_menus (parent_id, label, tipo, page_id, url, target, ordem, ativo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(parentId, label, tipo, pageId, url, target, ordem, ativo);
    }

    this.touchDraftTimestamp();
    return { menus: this.listMenus(), publication: this.getPublicationStatus() };
  }

  public reorderMenus(orderedIds: number[]) {
    const db = this.getDb();
    const upd = db.prepare('UPDATE cms_menus SET ordem = ? WHERE id = ?');
    db.exec('BEGIN IMMEDIATE;');
    try {
      orderedIds.forEach((id, idx) => {
        if (Number.isInteger(id) && id > 0) upd.run(idx + 1, id);
      });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
    this.touchDraftTimestamp();
    return { menus: this.listMenus(), publication: this.getPublicationStatus() };
  }

  public deleteMenu(id: number) {
    const db = this.getDb();
    db.prepare('DELETE FROM cms_menus WHERE id = ? OR parent_id = ?').run(id, id);
    this.touchDraftTimestamp();
    return { menus: this.listMenus(), publication: this.getPublicationStatus() };
  }

  /* ========================= PAGES & SECTIONS ========================= */
  private ensureUniqueSlug(desiredSlug: string, excludePageId?: number): string {
    const db = this.getDb();
    let candidate = slugify(desiredSlug, 'pagina');
    let suffix = 2;
    while (true) {
      const existing = excludePageId
        ? db.prepare('SELECT id FROM cms_pages WHERE slug = ? AND id <> ?').get(candidate, excludePageId)
        : db.prepare('SELECT id FROM cms_pages WHERE slug = ?').get(candidate);
      if (!existing) return candidate;
      candidate = `${slugify(desiredSlug, 'pagina').slice(0, 70)}-${suffix++}`;
    }
  }

  public savePage(input: Record<string, unknown>, id?: number) {
    const db = this.getDb();
    const titulo = cleanStr(input.titulo, 120);
    if (titulo.length < 2) throw new Error('Informe o título da página.');

    const rawSlug = cleanStr(input.slug, 100) || titulo;
    const slug = this.ensureUniqueSlug(rawSlug, id);
    const subtitulo = cleanStr(input.subtitulo, 220);
    const rawStatus = cleanStr(input.status, 30);
    const status =
      rawStatus === 'publicado' || rawStatus === 'despublicado' ? rawStatus : 'rascunho';
    const seo_title = cleanStr(input.seo_title, 120);
    const seo_description = cleanMultiline(input.seo_description, 320);
    const is_home = safeBoolInt(input.is_home, 0);
    const now = nowSQL();

    db.exec('BEGIN IMMEDIATE;');
    try {
      if (is_home === 1) {
        db.prepare('UPDATE cms_pages SET is_home = 0').run();
      }
      let pageId = id ?? 0;
      if (pageId > 0) {
        const exists = db.prepare('SELECT id FROM cms_pages WHERE id = ?').get(pageId);
        if (!exists) throw new Error('Página não encontrada.');
        db.prepare(`
          UPDATE cms_pages
          SET titulo = ?, slug = ?, subtitulo = ?, status = ?, seo_title = ?, seo_description = ?, is_home = ?, atualizado_em = ?
          WHERE id = ?
        `).run(titulo, slug, subtitulo, status, seo_title, seo_description, is_home, now, pageId);

        // Keep linked menu URL synchronized
        db.prepare('UPDATE cms_menus SET url = ? WHERE tipo = ? AND page_id = ?').run(
          is_home === 1 ? '/' : `/${slug}`,
          'pagina',
          pageId
        );
      } else {
        const maxOrd = Number(
          ((db.prepare('SELECT COALESCE(MAX(ordem), 0) AS mx FROM cms_pages').get() as Record<string, unknown>)?.mx) ?? 0
        );
        const res = db.prepare(`
          INSERT INTO cms_pages (titulo, slug, subtitulo, status, seo_title, seo_description, ordem, is_home, criado_em, atualizado_em)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(titulo, slug, subtitulo, status, seo_title, seo_description, maxOrd + 1, is_home, now, now);
        pageId = Number(res.lastInsertRowid);
      }

      if (Array.isArray(input.sections)) {
        this.replaceSectionsInternal(pageId, input.sections);
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    this.touchDraftTimestamp();
    return { pages: this.listPages(), menus: this.listMenus(), publication: this.getPublicationStatus() };
  }

  private replaceSectionsInternal(pageId: number, sections: unknown[]): void {
    const db = this.getDb();
    const allowedTypes = new Set([
      'banners',
      'sobre',
      'servicos',
      'galeria',
      'depoimentos',
      'contato',
      'orcamento',
      'texto_imagem',
      'cta',
    ]);
    db.prepare('DELETE FROM cms_page_sections WHERE page_id = ?').run(pageId);
    const ins = db.prepare(`
      INSERT INTO cms_page_sections (page_id, tipo, titulo, subtitulo, conteudo_texto, imagem_url, config_json, ordem, ativo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    sections.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const s = raw as Record<string, unknown>;
      const rawTipo = cleanStr(s.tipo, 40);
      const tipo = allowedTypes.has(rawTipo) ? rawTipo : 'texto_imagem';
      const cfgObj = s.config_json && typeof s.config_json === 'object' ? s.config_json : {};
      ins.run(
        pageId,
        tipo,
        cleanStr(s.titulo, 180),
        cleanStr(s.subtitulo, 220),
        cleanMultiline(s.conteudo_texto, 6000),
        cleanSafeAssetUrl(s.imagem_url),
        JSON.stringify(cfgObj),
        idx + 1,
        safeBoolInt(s.ativo, 1)
      );
    });
  }

  public updatePageSections(pageId: number, sections: unknown[]) {
    const db = this.getDb();
    if (!db.prepare('SELECT id FROM cms_pages WHERE id = ?').get(pageId)) {
      throw new Error('Página não encontrada.');
    }
    db.exec('BEGIN IMMEDIATE;');
    try {
      this.replaceSectionsInternal(pageId, sections);
      db.prepare('UPDATE cms_pages SET atualizado_em = ? WHERE id = ?').run(nowSQL(), pageId);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
    this.touchDraftTimestamp();
    return { pages: this.listPages(), publication: this.getPublicationStatus() };
  }

  public duplicatePage(id: number) {
    const db = this.getDb();
    const orig = this.listPages().find((p) => p.id === id);
    if (!orig) throw new Error('Página não encontrada.');
    const now = nowSQL();
    const copyTitle = `${orig.titulo} (Cópia)`.slice(0, 120);
    const copySlug = this.ensureUniqueSlug(`${orig.slug}-copia`);

    db.exec('BEGIN IMMEDIATE;');
    try {
      const maxOrd = Number(
        ((db.prepare('SELECT COALESCE(MAX(ordem), 0) AS mx FROM cms_pages').get() as Record<string, unknown>)?.mx) ?? 0
      );
      const res = db.prepare(`
        INSERT INTO cms_pages (titulo, slug, subtitulo, status, seo_title, seo_description, ordem, is_home, criado_em, atualizado_em)
        VALUES (?, ?, ?, 'rascunho', ?, ?, ?, 0, ?, ?)
      `).run(copyTitle, copySlug, orig.subtitulo, orig.seo_title, orig.seo_description, maxOrd + 1, now, now);
      const newPageId = Number(res.lastInsertRowid);

      const ins = db.prepare(`
        INSERT INTO cms_page_sections (page_id, tipo, titulo, subtitulo, conteudo_texto, imagem_url, config_json, ordem, ativo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      orig.sections.forEach((sec, idx) => {
        ins.run(
          newPageId,
          sec.tipo,
          sec.titulo,
          sec.subtitulo,
          sec.conteudo_texto,
          sec.imagem_url,
          JSON.stringify(sec.config_json ?? {}),
          idx + 1,
          sec.ativo ? 1 : 0
        );
      });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    this.touchDraftTimestamp();
    return { pages: this.listPages(), publication: this.getPublicationStatus() };
  }

  public deletePage(id: number) {
    const db = this.getDb();
    const row = db.prepare('SELECT id, is_home FROM cms_pages WHERE id = ?').get(id) as
      | { id: number; is_home: number }
      | undefined;
    if (!row) throw new Error('Página não encontrada.');
    if (row.is_home === 1) {
      throw new Error('Defina outra página como Início antes de excluir a página principal.');
    }
    db.prepare('DELETE FROM cms_pages WHERE id = ?').run(id);
    this.touchDraftTimestamp();
    return { pages: this.listPages(), menus: this.listMenus(), publication: this.getPublicationStatus() };
  }

  /* ========================= BANNERS ========================= */
  public saveBanner(input: Record<string, unknown>, id?: number) {
    const db = this.getDb();
    const titulo = cleanStr(input.titulo, 160);
    if (!titulo) throw new Error('Informe o título do banner.');
    const subtitulo = cleanStr(input.subtitulo, 160);
    const descricao = cleanMultiline(input.descricao, 600);
    const botao_texto = cleanStr(input.botao_texto, 60);
    const botao_link = input.botao_link ? cleanSafeNavUrl(input.botao_link, 400) : '';
    const imagem_url = cleanSafeAssetUrl(input.imagem_url);
    const ativo = safeBoolInt(input.ativo, 1);
    const data_inicio = cleanStr(input.data_inicio, 10);
    const data_fim = cleanStr(input.data_fim, 10);

    if (id && id > 0) {
      const ordem = input.ordem !== undefined ? Math.trunc(safeNum(input.ordem, 1)) : 1;
      db.prepare(`
        UPDATE cms_banners
        SET titulo = ?, subtitulo = ?, descricao = ?, botao_texto = ?, botao_link = ?, imagem_url = ?, ordem = ?, ativo = ?, data_inicio = ?, data_fim = ?
        WHERE id = ?
      `).run(titulo, subtitulo, descricao, botao_texto, botao_link, imagem_url, ordem, ativo, data_inicio, data_fim, id);
    } else {
      const maxOrd = Number(
        ((db.prepare('SELECT COALESCE(MAX(ordem), 0) AS mx FROM cms_banners').get() as Record<string, unknown>)?.mx) ?? 0
      );
      const ordem = input.ordem !== undefined ? Math.trunc(safeNum(input.ordem, maxOrd + 1)) : maxOrd + 1;
      db.prepare(`
        INSERT INTO cms_banners (titulo, subtitulo, descricao, botao_texto, botao_link, imagem_url, ordem, ativo, data_inicio, data_fim)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(titulo, subtitulo, descricao, botao_texto, botao_link, imagem_url, ordem, ativo, data_inicio, data_fim);
    }

    this.touchDraftTimestamp();
    return { banners: this.listBanners(), publication: this.getPublicationStatus() };
  }

  public deleteBanner(id: number) {
    this.getDb().prepare('DELETE FROM cms_banners WHERE id = ?').run(id);
    this.touchDraftTimestamp();
    return { banners: this.listBanners(), publication: this.getPublicationStatus() };
  }

  /* ========================= INTEGRATED SERVICES (SQL `servicos` + `cms_servicos_config`) ========================= */
  public saveServiceForCms(input: Record<string, unknown>, idServicos?: number) {
    const db = this.getDb();
    const modules = this.getModules();
    let targetId = idServicos ?? 0;

    if (targetId > 0) {
      modules.updateSqlServiceRecipe(targetId, input);
    } else {
      const created = modules.createSqlService(input);
      targetId = created.idServicos;
    }

    const categoria = cleanStr(input.categoria, 80) || 'Lavagem Detalhada';
    const descricao_site = cleanMultiline(input.descricao_site, 2000);
    const promoRaw =
      input.preco_promocional !== null &&
      input.preco_promocional !== '' &&
      input.preco_promocional !== undefined
        ? Math.max(0, Number(safeNum(input.preco_promocional, 0).toFixed(2)))
        : null;
    const preco_promocional = promoRaw !== null && promoRaw > 0 ? promoRaw : null;
    const exibir_preco = safeBoolInt(input.exibir_preco, 1);
    const exibir_no_site = safeBoolInt(input.exibir_no_site, 1);
    const ativo = safeBoolInt(input.ativo, 1);
    const ordem = Math.trunc(safeNum(input.ordem, targetId));
    const imagem_url = cleanSafeAssetUrl(input.imagem_url);
    const destaque = safeBoolInt(input.destaque, 0);

    db.prepare(`
      INSERT INTO cms_servicos_config
        (servicos_id, categoria, descricao_site, preco_promocional, exibir_preco, exibir_no_site, ativo, ordem, imagem_url, destaque)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(servicos_id) DO UPDATE SET
        categoria = excluded.categoria,
        descricao_site = excluded.descricao_site,
        preco_promocional = excluded.preco_promocional,
        exibir_preco = excluded.exibir_preco,
        exibir_no_site = excluded.exibir_no_site,
        ativo = excluded.ativo,
        ordem = excluded.ordem,
        imagem_url = excluded.imagem_url,
        destaque = excluded.destaque
    `).run(
      targetId,
      categoria,
      descricao_site,
      preco_promocional,
      exibir_preco,
      exibir_no_site,
      ativo,
      ordem,
      imagem_url,
      destaque
    );

    this.touchDraftTimestamp();
    return { services: this.listServicesForCms(), publication: this.getPublicationStatus() };
  }

  public archiveOrDeleteService(idServicos: number, mode: 'archive' | 'delete') {
    const db = this.getDb();
    const usage = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM servicos_os WHERE servicos_id = ?').get(idServicos) as Record<string, unknown>)?.cnt) ?? 0
    );
    const agUsage = Number(
      ((db.prepare('SELECT COUNT(*) AS cnt FROM agendamentos WHERE servico_id = ?').get(idServicos) as Record<string, unknown>)?.cnt) ?? 0
    );

    if (mode === 'delete' && usage === 0 && agUsage === 0) {
      db.prepare('DELETE FROM servicos WHERE idServicos = ?').run(idServicos);
    } else {
      db.prepare(`
        INSERT INTO cms_servicos_config (servicos_id, ativo, exibir_no_site)
        VALUES (?, 0, 0)
        ON CONFLICT(servicos_id) DO UPDATE SET ativo = 0, exibir_no_site = 0
      `).run(idServicos);
    }

    this.touchDraftTimestamp();
    return {
      archivedInstead: mode === 'delete' && (usage > 0 || agUsage > 0),
      services: this.listServicesForCms(),
      publication: this.getPublicationStatus(),
    };
  }

  /* ========================= GALLERY & CATEGORIES ========================= */
  public saveGalleryCategory(input: Record<string, unknown>, id?: number) {
    const db = this.getDb();
    const nome = cleanStr(input.nome, 80);
    if (!nome) throw new Error('Informe o nome da categoria.');
    const baseSlug = slugify(input.slug || nome, 'categoria');
    const descricao = cleanStr(input.descricao, 240);
    const ativo = safeBoolInt(input.ativo, 1);

    if (id && id > 0) {
      const ordem = Math.trunc(safeNum(input.ordem, 1));
      db.prepare(`
        UPDATE cms_gallery_categories SET nome = ?, slug = ?, descricao = ?, ordem = ?, ativo = ? WHERE id = ?
      `).run(nome, `${baseSlug}-${id}`, descricao, ordem, ativo, id);
    } else {
      const maxOrd = Number(
        ((db.prepare('SELECT COALESCE(MAX(ordem), 0) AS mx FROM cms_gallery_categories').get() as Record<string, unknown>)?.mx) ?? 0
      );
      const uniqueSlug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;
      db.prepare(`
        INSERT INTO cms_gallery_categories (nome, slug, descricao, ordem, ativo) VALUES (?, ?, ?, ?, ?)
      `).run(nome, uniqueSlug, descricao, maxOrd + 1, ativo);
    }

    this.touchDraftTimestamp();
    return {
      galleryCategories: this.listGalleryCategories(),
      gallery: this.listGallery(),
      publication: this.getPublicationStatus(),
    };
  }

  public deleteGalleryCategory(id: number) {
    this.getDb().prepare('DELETE FROM cms_gallery_categories WHERE id = ?').run(id);
    this.touchDraftTimestamp();
    return {
      galleryCategories: this.listGalleryCategories(),
      gallery: this.listGallery(),
      publication: this.getPublicationStatus(),
    };
  }

  public saveGalleryItem(input: Record<string, unknown>, id?: number) {
    const db = this.getDb();
    const titulo = cleanStr(input.titulo, 140);
    if (!titulo) throw new Error('Informe o título da foto ou comparativo.');
    const categoryIdRaw = input.category_id !== null && input.category_id !== '' && input.category_id !== undefined
      ? Math.trunc(safeNum(input.category_id, 0))
      : null;
    const category_id = categoryIdRaw && categoryIdRaw > 0 ? categoryIdRaw : null;
    const galeria_nome = cleanStr(input.galeria_nome, 80) || 'Estúdio';
    const descricao = cleanMultiline(input.descricao, 600);
    const is_antes_depois = safeBoolInt(input.is_antes_depois, 0);
    const imagem_antes_url = cleanSafeAssetUrl(input.imagem_antes_url);
    const imagem_depois_url = cleanSafeAssetUrl(input.imagem_depois_url);
    const imagem_url =
      cleanSafeAssetUrl(input.imagem_url) || imagem_depois_url || imagem_antes_url;

    if (!imagem_url && !imagem_antes_url && !imagem_depois_url) {
      throw new Error('Envie ou selecione pelo menos uma imagem.');
    }

    const publicado = safeBoolInt(input.publicado, 1);
    const now = nowSQL();

    if (id && id > 0) {
      const ordem = Math.trunc(safeNum(input.ordem, 1));
      db.prepare(`
        UPDATE cms_gallery
        SET category_id = ?, galeria_nome = ?, titulo = ?, descricao = ?, imagem_url = ?, imagem_antes_url = ?, imagem_depois_url = ?, is_antes_depois = ?, ordem = ?, publicado = ?
        WHERE id = ?
      `).run(
        category_id,
        galeria_nome,
        titulo,
        descricao,
        imagem_url,
        imagem_antes_url,
        imagem_depois_url,
        is_antes_depois,
        ordem,
        publicado,
        id
      );
    } else {
      const maxOrd = Number(
        ((db.prepare('SELECT COALESCE(MAX(ordem), 0) AS mx FROM cms_gallery').get() as Record<string, unknown>)?.mx) ?? 0
      );
      const ordem = input.ordem !== undefined ? Math.trunc(safeNum(input.ordem, maxOrd + 1)) : maxOrd + 1;
      db.prepare(`
        INSERT INTO cms_gallery (category_id, galeria_nome, titulo, descricao, imagem_url, imagem_antes_url, imagem_depois_url, is_antes_depois, ordem, publicado, criado_em)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        category_id,
        galeria_nome,
        titulo,
        descricao,
        imagem_url,
        imagem_antes_url,
        imagem_depois_url,
        is_antes_depois,
        ordem,
        publicado,
        now
      );
    }

    this.touchDraftTimestamp();
    return { gallery: this.listGallery(), publication: this.getPublicationStatus() };
  }

  public deleteGalleryItem(id: number) {
    this.getDb().prepare('DELETE FROM cms_gallery WHERE id = ?').run(id);
    this.touchDraftTimestamp();
    return { gallery: this.listGallery(), publication: this.getPublicationStatus() };
  }

  /* ========================= TESTIMONIALS ========================= */
  public saveTestimonial(input: Record<string, unknown>, id?: number) {
    const db = this.getDb();
    const cliente_nome = cleanStr(input.cliente_nome, 100);
    const texto = cleanMultiline(input.texto, 600);
    if (!cliente_nome || !texto) throw new Error('Informe o nome do cliente e o depoimento.');
    const veiculo = cleanStr(input.veiculo, 100);
    const servico = cleanStr(input.servico, 100);
    const nota = Math.min(5, Math.max(1, Math.trunc(safeNum(input.nota, 5))));
    const ativo = safeBoolInt(input.ativo, 1);

    if (id && id > 0) {
      const ordem = Math.trunc(safeNum(input.ordem, 1));
      db.prepare(`
        UPDATE cms_testimonials
        SET cliente_nome = ?, veiculo = ?, servico = ?, texto = ?, nota = ?, ativo = ?, ordem = ?
        WHERE id = ?
      `).run(cliente_nome, veiculo, servico, texto, nota, ativo, ordem, id);
    } else {
      const maxOrd = Number(
        ((db.prepare('SELECT COALESCE(MAX(ordem), 0) AS mx FROM cms_testimonials').get() as Record<string, unknown>)?.mx) ?? 0
      );
      const ordem = input.ordem !== undefined ? Math.trunc(safeNum(input.ordem, maxOrd + 1)) : maxOrd + 1;
      db.prepare(`
        INSERT INTO cms_testimonials (cliente_nome, veiculo, servico, texto, nota, ativo, ordem, criado_em)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(cliente_nome, veiculo, servico, texto, nota, ativo, ordem, nowSQL());
    }

    this.touchDraftTimestamp();
    return { testimonials: this.listTestimonials(), publication: this.getPublicationStatus() };
  }

  public deleteTestimonial(id: number) {
    this.getDb().prepare('DELETE FROM cms_testimonials WHERE id = ?').run(id);
    this.touchDraftTimestamp();
    return { testimonials: this.listTestimonials(), publication: this.getPublicationStatus() };
  }

  /* ========================= MEDIA UPLOAD (VALIDATED MAGIC BYTES) ========================= */
  public saveUploadedMedia(dataUrl: unknown): { url: string; mimeType: string; size: number } {
    if (typeof dataUrl !== 'string') throw new Error('Arquivo inválido.');
    const m = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!m) {
      throw new Error('Formato não suportado. Envie imagens PNG, JPG ou WebP.');
    }

    const b64 = m[2];
    if (b64.length > MAX_MEDIA_BYTES * 1.45) {
      throw new Error('Imagem muito grande. Limite máximo de 5 MB.');
    }
    const buf = Buffer.from(b64, 'base64');
    if (buf.length < 16 || buf.length > MAX_MEDIA_BYTES) {
      throw new Error('Tamanho de imagem inválido (máximo 5 MB).');
    }

    let ext: 'png' | 'jpg' | 'webp' | null = null;
    let mimeType = '';
    if (buf.subarray(0, 8).equals(PNG_SIG)) {
      ext = 'png';
      mimeType = 'image/png';
    } else if (buf.subarray(0, 3).equals(JPEG_SIG)) {
      ext = 'jpg';
      mimeType = 'image/jpeg';
    } else if (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      ext = 'webp';
      mimeType = 'image/webp';
    }

    if (!ext) {
      throw new Error('Conteúdo de imagem inválido ou corrompido.');
    }

    const filename = `cms_${crypto.randomBytes(12).toString('hex')}.${ext}`;
    this.memoryMedia.set(filename, { buf, mime: mimeType });
    try {
      if (!fs.existsSync(this.mediaDir)) fs.mkdirSync(this.mediaDir, { recursive: true });
      const target = path.resolve(this.mediaDir, filename);
      if (target.startsWith(this.mediaDir + path.sep)) {
        fs.writeFileSync(target, buf);
      }
    } catch {
      // Serve from memoryMedia if disk write fails
    }

    return {
      url: `/api/public/cms-media/${filename}`,
      mimeType,
      size: buf.length,
    };
  }

  public getMediaFile(rawFilename: string): { buf: Buffer; mimeType: string } | null {
    const filename = path.basename(rawFilename.trim());
    if (!/^cms_[a-f0-9]{24}\.(png|jpg|webp)$/.test(filename)) return null;

    const cached = this.memoryMedia.get(filename);
    if (cached) return { buf: cached.buf, mimeType: cached.mime };

    const target = path.resolve(this.mediaDir, filename);
    if (!target.startsWith(this.mediaDir + path.sep) || !fs.existsSync(target)) {
      return null;
    }

    const ext = filename.split('.').pop();
    const mimeType =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const buf = fs.readFileSync(target);
    this.memoryMedia.set(filename, { buf, mime: mimeType });
    return { buf, mimeType };
  }

  /* ========================= PUBLIC SOLICITATIONS & DUPLICATE-SAFE CONVERSION ========================= */
  public submitPublicSolicitacao(input: Record<string, unknown>) {
    const db = this.getDb();
    const nome = cleanStr(input.nome, 120);
    const telefone = cleanStr(input.telefone, 30);
    const email = cleanStr(input.email, 120).toLowerCase();
    const documento = cleanStr(input.documento, 25);
    const veiculo = cleanStr(input.veiculo, 100);
    const placa = cleanStr(input.placa, 12).toUpperCase();
    const mensagem = cleanMultiline(input.mensagem, 1500);
    const rawTipo = cleanStr(input.tipo, 20);
    const tipo =
      rawTipo === 'agendamento' || rawTipo === 'contato' ? rawTipo : 'orcamento';
    const data_preferida = cleanStr(input.data_preferida, 10);
    const hora_preferida = cleanStr(input.hora_preferida, 10);

    if (nome.length < 2) throw new Error('Informe seu nome completo.');
    if (onlyDigits(telefone).length < 10) {
      throw new Error('Informe um telefone ou WhatsApp válido com DDD.');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      throw new Error('Informe um e-mail válido.');
    }

    if (tipo === 'agendamento' && /^\d{4}-\d{2}-\d{2}$/.test(data_preferida)) {
      const avail = this.getPublicAgendaAvailability(data_preferida);
      if (avail.closed) {
        throw new Error(avail.message || 'Estúdio fechado nesta data. Escolha outro dia.');
      }
      if (/^\d{2}:\d{2}$/.test(hora_preferida)) {
        const matchedSlot = avail.slots.find((s) => s.time === hora_preferida);
        if (matchedSlot && !matchedSlot.available) {
          throw new Error(
            matchedSlot.reason === 'passado'
              ? 'Este horário já passou para hoje. Escolha um horário futuro.'
              : 'Este horário já foi preenchido na agenda. Escolha outro horário disponível.'
          );
        }
      }
    }

    const servicoIdRaw =
      input.servico_id !== null && input.servico_id !== '' && input.servico_id !== undefined
        ? Math.trunc(safeNum(input.servico_id, 0))
        : null;
    let servico_id: number | null = null;
    let servico_nome = cleanStr(input.servico_nome, 160);
    if (servicoIdRaw && servicoIdRaw > 0) {
      const srv = db
        .prepare('SELECT idServicos, nome FROM servicos WHERE idServicos = ?')
        .get(servicoIdRaw) as { idServicos: number; nome: string } | undefined;
      if (srv) {
        servico_id = srv.idServicos;
        servico_nome = srv.nome;
      }
    }

    const now = nowSQL();
    const res = db
      .prepare(`
        INSERT INTO cms_solicitacoes (
          tipo, nome, telefone, email, documento, veiculo, placa,
          servico_id, servico_nome, data_preferida, hora_preferida, mensagem,
          status, criado_em, atualizado_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nova', ?, ?)
      `)
      .run(
        tipo,
        nome,
        telefone,
        email,
        documento,
        veiculo,
        placa,
        servico_id,
        servico_nome,
        data_preferida,
        hora_preferida,
        mensagem,
        now,
        now
      );

    return { ok: true, id: Number(res.lastInsertRowid) };
  }

  public getPublicAgendaAvailability(rawDate?: unknown): {
    ok: true;
    date: string;
    dayOfWeek: number;
    closed: boolean;
    message: string;
    slots: Array<{ time: string; available: boolean; reason?: 'ocupado' | 'passado' }>;
  } {
    const db = this.getDb();

    const now = new Date();
    const spParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const partMap = Object.fromEntries(spParts.map((p) => [p.type, p.value]));
    const spToday = `${partMap.year}-${partMap.month}-${partMap.day}`;
    const spCurrentMins =
      Number.parseInt(partMap.hour || '0', 10) * 60 + Number.parseInt(partMap.minute || '0', 10);

    const cleanedDate = cleanStr(rawDate, 10) || spToday;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanedDate)) {
      throw new Error('Formato de data inválido. Use AAAA-MM-DD.');
    }

    const [y, m, d] = cleanedDate.split('-').map((n) => Number.parseInt(n, 10));
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    if (
      Number.isNaN(utcDate.getTime()) ||
      utcDate.getUTCFullYear() !== y ||
      utcDate.getUTCMonth() !== m - 1 ||
      utcDate.getUTCDate() !== d
    ) {
      throw new Error('Data inválida.');
    }

    const dayOfWeek = utcDate.getUTCDay(); // 0=Sun, 6=Sat
    if (dayOfWeek === 0) {
      return {
        ok: true,
        date: cleanedDate,
        dayOfWeek,
        closed: true,
        message: 'Estúdio fechado aos domingos. Selecione um dia entre segunda e sábado.',
        slots: [],
      };
    }

    if (cleanedDate < spToday) {
      return {
        ok: true,
        date: cleanedDate,
        dayOfWeek,
        closed: true,
        message: 'Data anterior à atual. Selecione hoje ou uma data futura.',
        slots: [],
      };
    }

    const templateTimes =
      dayOfWeek === 6
        ? ['08:00', '09:00', '10:00', '11:00', '12:00']
        : ['08:00', '09:00', '10:00', '11:00', '13:30', '14:30', '15:30', '16:30', '17:30'];

    const parseTimeMins = (hhmm: string): number | null => {
      const mTime = hhmm.match(/(\d{2}):(\d{2})/);
      if (!mTime) return null;
      return Number.parseInt(mTime[1], 10) * 60 + Number.parseInt(mTime[2], 10);
    };

    const busyIntervals: Array<{ start: number; end: number }> = [];

    const agRows = db
      .prepare(`
        SELECT data_hora_inicio, data_hora_fim
        FROM agendamentos
        WHERE LOWER(COALESCE(status, '')) NOT IN ('cancelado', 'recusado')
          AND substr(COALESCE(data_hora_inicio, ''), 1, 10) = ?
      `)
      .all(cleanedDate) as Array<{ data_hora_inicio: string; data_hora_fim: string }>;

    for (const row of agRows) {
      const sMins = parseTimeMins(String(row.data_hora_inicio ?? '').slice(11, 16));
      if (sMins === null) continue;
      const eRaw = parseTimeMins(String(row.data_hora_fim ?? '').slice(11, 16));
      const eMins = eRaw !== null && eRaw > sMins ? eRaw : sMins + 59;
      busyIntervals.push({ start: sMins, end: eMins });
    }

    const pendingRows = db
      .prepare(`
        SELECT hora_preferida
        FROM cms_solicitacoes
        WHERE tipo = 'agendamento'
          AND status IN ('nova', 'em_analise')
          AND data_preferida = ?
      `)
      .all(cleanedDate) as Array<{ hora_preferida: string }>;

    for (const pr of pendingRows) {
      const pMins = parseTimeMins(String(pr.hora_preferida ?? ''));
      if (pMins !== null) {
        busyIntervals.push({ start: pMins, end: pMins + 59 });
      }
    }

    const isToday = cleanedDate === spToday;
    const slots = templateTimes.map((timeStr) => {
      const slotMins = parseTimeMins(timeStr) ?? 0;
      const occupied = busyIntervals.some(
        (iv) => slotMins >= iv.start && slotMins < Math.max(iv.start + 55, iv.end)
      );
      if (occupied) {
        return { time: timeStr, available: false as const, reason: 'ocupado' as const };
      }
      if (isToday && slotMins <= spCurrentMins + 30) {
        return { time: timeStr, available: false as const, reason: 'passado' as const };
      }
      return { time: timeStr, available: true as const };
    });

    const freeCount = slots.filter((s) => s.available).length;
    const message =
      freeCount === 0
        ? 'Sem horários livres nesta data. Experimente escolher outro dia.'
        : `${freeCount} ${freeCount === 1 ? 'horário disponível' : 'horários disponíveis'} na agenda.`;

    return {
      ok: true,
      date: cleanedDate,
      dayOfWeek,
      closed: false,
      message,
      slots,
    };
  }

  private findMatchingClient(nome: string, telefone: string, email: string, documento: string) {
    const db = this.getDb();
    const telDigits = onlyDigits(telefone);
    const docDigits = onlyDigits(documento);
    const normEmail = email.trim().toLowerCase();

    const clients = db
      .prepare('SELECT idClientes, numero_cadastro, nomeCliente, telefone, celular, email, documento FROM clientes')
      .all() as Array<Record<string, unknown>>;

    for (const c of clients) {
      const cDoc = onlyDigits(String(c.documento ?? ''));
      const cEmail = String(c.email ?? '').trim().toLowerCase();
      const cTel = onlyDigits(String(c.celular || c.telefone || ''));

      if (docDigits.length >= 11 && cDoc === docDigits) {
        return {
          idClientes: Number(c.idClientes),
          numero_cadastro: Number(c.numero_cadastro),
          nomeCliente: String(c.nomeCliente ?? ''),
          matchedBy: 'CPF/CNPJ' as const,
        };
      }
      if (normEmail && cEmail && cEmail === normEmail) {
        return {
          idClientes: Number(c.idClientes),
          numero_cadastro: Number(c.numero_cadastro),
          nomeCliente: String(c.nomeCliente ?? ''),
          matchedBy: 'E-mail' as const,
        };
      }
      if (telDigits.length >= 10 && cTel && cTel.slice(-9) === telDigits.slice(-9)) {
        return {
          idClientes: Number(c.idClientes),
          numero_cadastro: Number(c.numero_cadastro),
          nomeCliente: String(c.nomeCliente ?? ''),
          matchedBy: 'Telefone' as const,
        };
      }
    }
    void nome;
    return null;
  }

  public listSolicitacoes(statusFilter = 'todas') {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT * FROM cms_solicitacoes ORDER BY id DESC')
      .all() as Array<Record<string, unknown>>;

    const mapped = rows
      .filter((r) => statusFilter === 'todas' || String(r.status) === statusFilter)
      .map((r) => {
        const linkedId = r.cliente_id ? Number(r.cliente_id) : null;
        const matched = linkedId
          ? {
              idClientes: linkedId,
              numero_cadastro: Number(
                ((db.prepare('SELECT numero_cadastro FROM clientes WHERE idClientes = ?').get(linkedId) as Record<string, unknown>)?.numero_cadastro) ?? 0
              ),
              nomeCliente: String(
                ((db.prepare('SELECT nomeCliente FROM clientes WHERE idClientes = ?').get(linkedId) as Record<string, unknown>)?.nomeCliente) ?? r.nome
              ),
              matchedBy: 'Vinculado' as const,
            }
          : this.findMatchingClient(
              String(r.nome ?? ''),
              String(r.telefone ?? ''),
              String(r.email ?? ''),
              String(r.documento ?? '')
            );

        return {
          id: Number(r.id),
          tipo: String(r.tipo || 'orcamento'),
          nome: String(r.nome ?? ''),
          telefone: String(r.telefone ?? ''),
          email: String(r.email ?? ''),
          documento: String(r.documento ?? ''),
          veiculo: String(r.veiculo ?? ''),
          placa: String(r.placa ?? ''),
          servico_id: r.servico_id ? Number(r.servico_id) : null,
          servico_nome: String(r.servico_nome ?? ''),
          data_preferida: String(r.data_preferida ?? ''),
          hora_preferida: String(r.hora_preferida ?? ''),
          mensagem: String(r.mensagem ?? ''),
          status: String(r.status ?? 'nova'),
          cliente_id: linkedId,
          orcamento_id: r.orcamento_id ? Number(r.orcamento_id) : null,
          agendamento_id: r.agendamento_id ? Number(r.agendamento_id) : null,
          criado_em: String(r.criado_em ?? ''),
          atualizado_em: String(r.atualizado_em ?? ''),
          matchedClient: matched,
        };
      });

    return mapped;
  }

  public updateSolicitacaoStatus(id: number, rawStatus: string) {
    const allowed = new Set(['nova', 'em_analise', 'convertida', 'descartada']);
    const status = allowed.has(rawStatus) ? rawStatus : 'em_analise';
    this.getDb()
      .prepare('UPDATE cms_solicitacoes SET status = ?, atualizado_em = ? WHERE id = ?')
      .run(status, nowSQL(), id);
    return { solicitacoes: this.listSolicitacoes() };
  }

  public convertSolicitacao(
    id: number,
    action: 'cliente' | 'orcamento' | 'agendamento',
    starDbCreateClient: (input: {
      nomeCliente: string;
      documento?: string;
      telefone?: string;
      celular?: string;
      email?: string;
      veiculo?: string;
      placa?: string;
      observacoes?: string;
    }) => { idClientes: number; numero_cadastro: number }
  ) {
    const db = this.getDb();
    const sol = db.prepare('SELECT * FROM cms_solicitacoes WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!sol) throw new Error('Solicitação não encontrada.');

    let clientId = sol.cliente_id ? Number(sol.cliente_id) : 0;
    let clientNumber = 0;

    if (!clientId) {
      const matched = this.findMatchingClient(
        String(sol.nome ?? ''),
        String(sol.telefone ?? ''),
        String(sol.email ?? ''),
        String(sol.documento ?? '')
      );
      if (matched) {
        clientId = matched.idClientes;
        clientNumber = matched.numero_cadastro;
      } else {
        const created = starDbCreateClient({
          nomeCliente: String(sol.nome ?? ''),
          documento: String(sol.documento ?? ''),
          telefone: String(sol.telefone ?? ''),
          celular: String(sol.telefone ?? ''),
          email: String(sol.email ?? ''),
          veiculo: String(sol.veiculo ?? ''),
          placa: String(sol.placa ?? ''),
          observacoes: 'Cadastrado a partir de solicitação recebida pelo site.',
        });
        clientId = created.idClientes;
        clientNumber = created.numero_cadastro;
      }
    }

    // Ensure vehicle exists for the client if placa/veiculo informed
    const veiculoStr = String(sol.veiculo ?? '').trim();
    const placaStr = String(sol.placa ?? '').trim().toUpperCase();
    let carroId: number | null = null;
    if (veiculoStr || placaStr) {
      const existingCar = placaStr
        ? (db
            .prepare(
              'SELECT idCarros FROM carros WHERE idClientes = ? AND UPPER(REPLACE(placa, "-", "")) = ? LIMIT 1'
            )
            .get(clientId, placaStr.replace(/[^A-Z0-9]/g, '')) as { idCarros: number } | undefined)
        : (db
            .prepare('SELECT idCarros FROM carros WHERE idClientes = ? ORDER BY idCarros DESC LIMIT 1')
            .get(clientId) as { idCarros: number } | undefined);
      if (existingCar) {
        carroId = existingCar.idCarros;
      } else {
        const carRes = db
          .prepare(
            "INSERT INTO carros (idClientes, nome_cliente, carro, placa, tipo, dataCadastro) VALUES (?, ?, ?, ?, 'Carro', ?)"
          )
          .run(clientId, String(sol.nome ?? ''), veiculoStr || 'Veículo', placaStr, nowSQL());
        carroId = Number(carRes.lastInsertRowid);
      }
    }

    let orcamentoId = sol.orcamento_id ? Number(sol.orcamento_id) : null;
    let agendamentoId = sol.agendamento_id ? Number(sol.agendamento_id) : null;
    const modules = this.getModules();

    if (action === 'orcamento' && !orcamentoId) {
      const srvId = sol.servico_id ? Number(sol.servico_id) : 0;
      const srvRow =
        srvId > 0
          ? (db.prepare('SELECT idServicos, nome, preco FROM servicos WHERE idServicos = ?').get(srvId) as
              | { idServicos: number; nome: string; preco: number }
              | undefined)
          : undefined;
      const servicos = srvRow
        ? [
            {
              servicos_id: srvRow.idServicos,
              nome: srvRow.nome,
              quantidade: 1,
              preco: Number(srvRow.preco ?? 0),
              subTotal: Number(srvRow.preco ?? 0),
            },
          ]
        : [
            {
              servicos_id: null,
              nome: String(sol.servico_nome || 'Atendimento solicitado pelo site'),
              quantidade: 1,
              preco: 0,
              subTotal: 0,
            },
          ];

      const createdOrc = modules.createOrcamento({
        clientes_id: clientId,
        cliente_nome: String(sol.nome ?? ''),
        cliente_telefone: String(sol.telefone ?? ''),
        cliente_documento: String(sol.documento ?? ''),
        cliente_email: String(sol.email ?? ''),
        idCarros: carroId,
        veiculo_modelo: veiculoStr,
        veiculo_placa: placaStr,
        data_emissao: todayISO(),
        validade_dias: 7,
        data_prevista: String(sol.data_preferida || ''),
        hora_prevista: String(sol.hora_preferida || ''),
        servicos,
        observacoes: `Solicitação do site #${id}: ${String(sol.mensagem || '')}`.trim(),
      });
      orcamentoId = createdOrc.idOrcamento;
    } else if (action === 'agendamento' && !agendamentoId) {
      let srvId = sol.servico_id ? Number(sol.servico_id) : 0;
      if (!srvId) {
        const firstSrv = db.prepare('SELECT idServicos FROM servicos ORDER BY idServicos ASC LIMIT 1').get() as
          | { idServicos: number }
          | undefined;
        if (!firstSrv) throw new Error('Cadastre ao menos um serviço antes de confirmar agendamento.');
        srvId = firstSrv.idServicos;
      }
      const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(sol.data_preferida || ''))
        ? String(sol.data_preferida)
        : todayISO();
      const timeStr = /^\d{2}:\d{2}$/.test(String(sol.hora_preferida || ''))
        ? String(sol.hora_preferida)
        : '09:00';
      const createdAg = modules.createAgendamento({
        cliente_id: clientId,
        servico_id: srvId,
        carro_id: carroId,
        data_hora_inicio: `${dateStr} ${timeStr}:00`,
        data_hora_fim: `${dateStr} ${timeStr}:00`,
        status: 'confirmado',
        observacoes: `Agendamento gerado pelo site (#${id}): ${String(sol.mensagem || '')}`.trim(),
      });
      agendamentoId = createdAg.id;
    }

    db.prepare(`
      UPDATE cms_solicitacoes
      SET cliente_id = ?, orcamento_id = ?, agendamento_id = ?, status = 'convertida', atualizado_em = ?
      WHERE id = ?
    `).run(clientId, orcamentoId, agendamentoId, nowSQL(), id);

    return {
      ok: true,
      cliente_id: clientId,
      numero_cadastro: clientNumber,
      orcamento_id: orcamentoId,
      agendamento_id: agendamentoId,
      solicitacoes: this.listSolicitacoes(),
    };
  }

  /* ========================= PUBLICATION LIFECYCLE ========================= */
  public publishSite(actorName: string, notas = '') {
    const db = this.getDb();
    const snapshot = this.buildCanonicalSnapshot();
    const hash = this.computeSnapshotHash(snapshot);
    const now = nowSQL();

    snapshot.settings.site_publicado = true;
    snapshot.settings.published_at = now;

    db.exec('BEGIN IMMEDIATE;');
    try {
      const maxVer = Number(
        ((db.prepare('SELECT COALESCE(MAX(versao), 0) AS mx FROM cms_publications').get() as Record<string, unknown>)?.mx) ?? 0
      );
      const nextVer = maxVer + 1;
      db.prepare("UPDATE cms_publications SET ativo = 0, status = CASE WHEN status = 'publicado' THEN 'arquivado' ELSE status END").run();
      db.prepare(`
        INSERT INTO cms_publications (versao, titulo, notas, snapshot_json, snapshot_hash, status, publicado_por, ativo, criado_em)
        VALUES (?, ?, ?, ?, ?, 'publicado', ?, 1, ?)
      `).run(
        nextVer,
        `Versão ${nextVer}`,
        cleanStr(notas, 240),
        JSON.stringify(snapshot),
        hash,
        cleanStr(actorName, 80) || 'Administrador',
        now
      );
      db.prepare('UPDATE cms_settings SET site_publicado = 1, published_at = ? WHERE id = 1').run(now);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    return { ok: true, publication: this.getPublicationStatus() };
  }

  public unpublishSite() {
    const db = this.getDb();
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare("UPDATE cms_publications SET ativo = 0, status = CASE WHEN ativo = 1 THEN 'despublicado' ELSE status END WHERE ativo = 1").run();
      db.prepare('UPDATE cms_settings SET site_publicado = 0 WHERE id = 1').run();
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
    return { ok: true, publication: this.getPublicationStatus() };
  }

  public restorePublication(pubId: number, actorName: string) {
    const db = this.getDb();
    const row = db
      .prepare('SELECT id, versao, snapshot_json FROM cms_publications WHERE id = ?')
      .get(pubId) as { id: number; versao: number; snapshot_json: string } | undefined;
    if (!row) throw new Error('Versão publicada não encontrada.');

    const snap = JSON.parse(row.snapshot_json) as CmsSiteSnapshot;
    const now = nowSQL();

    db.exec('BEGIN IMMEDIATE;');
    try {
      const s = snap.settings;
      db.prepare(`
        UPDATE cms_settings SET
          logo_url = ?, favicon_url = ?, cor_primaria = ?, cor_secundaria = ?, cor_fundo = ?,
          tipografia_titulo = ?, tipografia_texto = ?, imagem_fundo_url = ?, estilo_botao = ?,
          layout_cabecalho = ?, layout_rodape = ?, espacamento_secoes = ?, exibir_busca_servicos = ?, exibir_precos_site = ?, exibir_destaques_servicos = ?,
          texto_cta_header = ?, link_cta_header = ?,
          sobre_titulo = ?, sobre_subtitulo = ?, sobre_historia = ?, sobre_missao = ?, sobre_diferenciais_json = ?,
          sobre_imagem_principal = ?, sobre_imagem_secundaria = ?, sobre_anos_mercado = ?, sobre_veiculos_atendidos = ?, sobre_satisfacao = ?,
          horarios_atendimento = ?, mapa_embed_url = ?, exibir_mapa = ?, whatsapp_flutuante = ?, mensagem_whatsapp_padrao = ?,
          seo_title = ?, seo_description = ?, seo_keywords = ?, seo_og_image = ?,
          draft_updated_at = ?
        WHERE id = 1
      `).run(
        s.logo_url,
        s.favicon_url,
        s.cor_primaria,
        s.cor_secundaria,
        s.cor_fundo,
        s.tipografia_titulo,
        s.tipografia_texto,
        s.imagem_fundo_url,
        s.estilo_botao,
        s.layout_cabecalho,
        s.layout_rodape,
        s.espacamento_secoes,
        s.exibir_busca_servicos ? 1 : 0,
        s.exibir_precos_site !== false ? 1 : 0,
        s.exibir_destaques_servicos !== false ? 1 : 0,
        s.texto_cta_header,
        s.link_cta_header,
        s.sobre_titulo,
        s.sobre_subtitulo,
        s.sobre_historia,
        s.sobre_missao,
        JSON.stringify(s.sobre_diferenciais ?? []),
        s.sobre_imagem_principal,
        s.sobre_imagem_secundaria,
        s.sobre_anos_mercado,
        s.sobre_veiculos_atendidos,
        s.sobre_satisfacao,
        s.horarios_atendimento,
        s.mapa_embed_url,
        s.exibir_mapa ? 1 : 0,
        s.whatsapp_flutuante ? 1 : 0,
        s.mensagem_whatsapp_padrao,
        s.seo_title,
        s.seo_description,
        s.seo_keywords,
        s.seo_og_image,
        now
      );

      // Restore pages + sections
      db.prepare('DELETE FROM cms_menus').run();
      db.prepare('DELETE FROM cms_page_sections').run();
      db.prepare('DELETE FROM cms_pages').run();
      const pageIdMap = new Map<number, number>();
      for (const p of snap.pages ?? []) {
        const res = db.prepare(`
          INSERT INTO cms_pages (titulo, slug, subtitulo, status, seo_title, seo_description, ordem, is_home, criado_em, atualizado_em)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          p.titulo,
          p.slug,
          p.subtitulo,
          p.status,
          p.seo_title,
          p.seo_description,
          p.ordem,
          p.is_home ? 1 : 0,
          p.criado_em || now,
          now
        );
        const newPid = Number(res.lastInsertRowid);
        pageIdMap.set(p.id, newPid);
        const insSec = db.prepare(`
          INSERT INTO cms_page_sections (page_id, tipo, titulo, subtitulo, conteudo_texto, imagem_url, config_json, ordem, ativo)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const sec of p.sections ?? []) {
          insSec.run(
            newPid,
            sec.tipo,
            sec.titulo,
            sec.subtitulo,
            sec.conteudo_texto,
            sec.imagem_url,
            JSON.stringify(sec.config_json ?? {}),
            sec.ordem,
            sec.ativo ? 1 : 0
          );
        }
      }

      // Restore menus preserving parent hierarchy cleanly
      const menuIdMap = new Map<number, number>();
      for (const m of (snap.menus ?? []).filter((x) => !x.parent_id)) {
        const res = db.prepare(`
          INSERT INTO cms_menus (parent_id, label, tipo, page_id, url, target, ordem, ativo)
          VALUES (NULL, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          m.label,
          m.tipo,
          m.page_id ? (pageIdMap.get(m.page_id) ?? null) : null,
          m.url,
          m.target,
          m.ordem,
          m.ativo ? 1 : 0
        );
        menuIdMap.set(m.id, Number(res.lastInsertRowid));
      }
      for (const m of (snap.menus ?? []).filter((x) => Boolean(x.parent_id))) {
        db.prepare(`
          INSERT INTO cms_menus (parent_id, label, tipo, page_id, url, target, ordem, ativo)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          m.parent_id ? (menuIdMap.get(m.parent_id) ?? null) : null,
          m.label,
          m.tipo,
          m.page_id ? (pageIdMap.get(m.page_id) ?? null) : null,
          m.url,
          m.target,
          m.ordem,
          m.ativo ? 1 : 0
        );
      }

      // Restore banners
      db.prepare('DELETE FROM cms_banners').run();
      for (const b of snap.banners ?? []) {
        db.prepare(`
          INSERT INTO cms_banners (titulo, subtitulo, descricao, botao_texto, botao_link, imagem_url, ordem, ativo, data_inicio, data_fim)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          b.titulo,
          b.subtitulo,
          b.descricao,
          b.botao_texto,
          b.botao_link,
          b.imagem_url,
          b.ordem,
          b.ativo ? 1 : 0,
          b.data_inicio,
          b.data_fim
        );
      }

      // Restore testimonials
      db.prepare('DELETE FROM cms_testimonials').run();
      for (const t of snap.testimonials ?? []) {
        db.prepare(`
          INSERT INTO cms_testimonials (cliente_nome, veiculo, servico, texto, nota, ativo, ordem, criado_em)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(t.cliente_nome, t.veiculo, t.servico, t.texto, t.nota, t.ativo ? 1 : 0, t.ordem, t.criado_em || now);
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    return this.publishSite(actorName, `Restaurada a partir da Versão ${row.versao}`);
  }

  /* ========================= PUBLIC LIVE PAYLOAD (ONLY PUBLISHED SNAPSHOT) ========================= */
  public getPublicSitePayload():
    | { ok: true; published: false; studioName: string }
    | ({ ok: true; published: true } & CmsSiteSnapshot) {
    const db = this.getDb();
    const settings = this.getSettings();
    const activePub = db
      .prepare('SELECT snapshot_json, criado_em, versao FROM cms_publications WHERE ativo = 1 ORDER BY id DESC LIMIT 1')
      .get() as { snapshot_json: string; criado_em: string; versao: number } | undefined;

    if (!settings.site_publicado || !activePub) {
      return {
        ok: true,
        published: false,
        studioName: this.getModules().getEmitente().nome_fantasia || 'STAR STUDIO CAR',
      };
    }

    const snap = JSON.parse(activePub.snapshot_json) as CmsSiteSnapshot;
    const today = todayISO();

    // Filter active published items & active scheduled banners cleanly
    const filteredBanners = (snap.banners ?? []).filter((b) => {
      if (!b.ativo) return false;
      if (b.data_inicio && today < b.data_inicio) return false;
      if (b.data_fim && today > b.data_fim) return false;
      return true;
    });

    const filteredMenus = (snap.menus ?? []).filter((m) => m.ativo);
    const filteredPages = (snap.pages ?? [])
      .filter((p) => p.status === 'publicado')
      .map((p) => ({
        ...p,
        sections: (p.sections ?? []).filter((s) => s.ativo),
      }));
    const showPrices = snap.settings?.exibir_precos_site !== false;
    const showServiceHighlights = snap.settings?.exibir_destaques_servicos !== false;
    const filteredServices = (snap.services ?? [])
      .filter((s) => s.ativo && s.exibir_no_site)
      .map((s) =>
        showPrices && s.exibir_preco
          ? s
          : { ...s, exibir_preco: false, preco: 0, preco_promocional: null }
      );
    const filteredGallery = (snap.gallery ?? []).filter((g) => g.publicado);
    const filteredCategories = (snap.galleryCategories ?? []).filter((c) => c.ativo);
    const filteredTestimonials = (snap.testimonials ?? []).filter((t) => t.ativo);

    return {
      ok: true,
      published: true,
      settings: {
        ...snap.settings,
        exibir_precos_site: showPrices,
        exibir_destaques_servicos: showServiceHighlights,
      },
      contact: snap.contact,
      menus: filteredMenus,
      pages: filteredPages,
      banners: filteredBanners,
      services: filteredServices,
      galleryCategories: filteredCategories,
      gallery: filteredGallery,
      testimonials: filteredTestimonials,
    };
  }
}
