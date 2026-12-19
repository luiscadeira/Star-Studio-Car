# STAR STUDIO CAR

Sistema web de gestão para estética automotiva, com painel administrativo, portal exclusivo do cliente e site institucional gerenciável via CMS.

---

## Índice

- [Visão geral](#visão-geral)
- [Principais funcionalidades](#principais-funcionalidades)
- [Tecnologias](#tecnologias)
- [Estrutura de pastas](#estrutura-de-pastas)
- [Requisitos](#requisitos)
- [Instalação limpa (novo ambiente)](#instalação-limpa-novo-ambiente)
- [Atualização de instalações existentes](#atualização-de-instalações-existentes)
- [Configuração e variáveis de ambiente](#configuração-e-variáveis-de-ambiente)
- [Banco de dados e backups](#banco-de-dados-e-backups)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Build e execução em produção](#build-e-execução-em-produção)
- [Scripts disponíveis](#scripts-disponíveis)
- [Manutenção e solução de problemas](#manutenção-e-solução-de-problemas)
- [Repositório e licença](#repositório-e-licença)

---

## Visão geral

O **STAR STUDIO CAR** reúne em uma única aplicação:

1. **Painel administrativo:** gestão de clientes, veículos, serviços, ordens de serviço (OS), orçamentos, agenda, financeiro, relatórios, usuários, permissões, configurações e backups.
2. **Portal do cliente:** área isolada onde cada cliente gerencia seus dados, veículos, histórico, serviços com fotos antes/depois, orçamentos e solicitações de agendamento.
3. **Site institucional com CMS:** páginas, banners, menus, serviços, galeria, depoimentos, contatos e SEO editáveis pelo painel administrativo.

O frontend é construído em React 19 + TypeScript + Vite e o backend em Node.js + Express, utilizando **SQLite nativo (`node:sqlite`)** como fonte principal e centralizada de dados (no navegador resta apenas a preferência de tema claro/escuro em `localStorage`).

---

## Principais funcionalidades

- **Painel administrativo:** Dashboard, Clientes, Veículos, Ordens de Serviço (OS) com numeração sequencial e cálculo automático de próxima manutenção, Orçamentos com link público por token, Agendamentos, Catálogo de Serviços, Produtos, Financeiro (receitas e despesas), Relatórios/MEI (PDF/CSV), Usuários e Permissões (RBAC), Configurações e Gerenciador de Backups.
- **Portal do cliente:** Início, Meus dados, Meus veículos, Meus serviços (com fotos antes/depois), Histórico, Orçamentos (aprovar/recusar), Agendamentos, Alterar senha e Sair.
- **CMS do site institucional:** identidade visual, menus, banners, textos institucionais, serviços, preços, galeria, depoimentos, contatos, horários, redes sociais, rodapé e SEO.
- **WhatsApp:** modelos padronizados de mensagens (convite do portal, confirmação de agendamento, envio e aprovação de orçamento, serviço concluído e solicitação de avaliação).
- **PWA e responsividade:** suporte a instalação como aplicativo (`vite-plugin-pwa`), tema claro/escuro e interface adaptada para desktop, tablet e celular.

---

## Tecnologias

### Frontend
- **React 19**, **TypeScript**, **Vite**
- **Tailwind CSS 4** (`@tailwindcss/vite`)
- **Lucide React**, **Motion**
- **vite-plugin-pwa**
- **jsPDF** e **QRCode**

### Backend
- **Node.js >= 22.18.0**
- **Express 4**
- **SQLite nativo (`node:sqlite` / `DatabaseSync`)** — não utiliza `better-sqlite3`
- **bcryptjs** para hash de senhas
- **dotenv** e **tsx** (desenvolvimento)

---

## Estrutura de pastas

```text
star-studio-car/
├── data/                        # Dados privados em tempo de execução (NÃO versionado)
│   ├── star_studio.sqlite       # Banco SQLite principal
│   ├── backups/                 # Snapshots manuais, automáticos e pre_restore (.sqlite)
│   │   └── .backups_meta.json   # Metadados e política de backup automático
│   ├── os-photos/               # Fotos privadas de vistorias e OS (antes/depois)
│   └── cms-media/               # Mídias enviadas pelo CMS
├── public/                      # Ativos públicos e ícones PWA (sem bancos ou dumps SQL)
│   ├── assets/
│   ├── apple-touch-icon.png
│   ├── favicon.ico
│   ├── icon.svg
│   ├── pwa-192x192.png
│   ├── pwa-512x512.png
│   └── pwa-maskable-512x512.png
├── server/                      # Módulos do backend
│   ├── sqlDumpParser.ts         # Leitor opcional para importação de dump SQL legado
│   ├── starAuth.ts              # Autenticação admin, RBAC, sessões e bootstrap inicial
│   ├── starBackupManager.ts     # Backup manual/automático, SHA-256, integridade e restauração
│   ├── starClientPortal.ts      # Regras e isolamento do portal do cliente
│   ├── starCms.ts               # Regras do CMS e dados públicos do site
│   ├── starDatabase.ts          # Inicialização, esquema limpo e migrações controladas
│   └── starDatabaseModules.ts   # Operações operacionais, workspace, OS, clientes e financeiro
├── src/                         # Frontend React + TypeScript
│   ├── assets/                  # Imagens estáticas da interface
│   ├── components/              # Telas e componentes (inclui DatabaseBackupPanel.tsx)
│   ├── hooks/                   # Hooks customizados
│   ├── utils/                   # Clientes HTTP da API (authApi, starBackupApi, whatsapp, etc.)
│   ├── App.tsx
│   ├── index.css
│   ├── main.tsx
│   └── types.ts
├── .env.example                 # Modelo de variáveis de ambiente (sem segredos)
├── .gitignore                   # Protege data/, backups/, *.sqlite, *.sql, *.bak e .env*
├── index.html
├── package.json
├── server.ts                    # Servidor Express + integração Vite + rotas /api
├── tsconfig.json
└── vite.config.ts
```

---

## Requisitos

- **Node.js `>= 22.18.0`** (necessário para `node:sqlite` e execução direta de `server.ts` em produção)
- **npm**
- Permissão de leitura e escrita na pasta `data/`

---

## Instalação limpa (novo ambiente)

O sistema **não depende** de banco SQLite pré-existente, backup de produção ou arquivo `.sql` com dados pessoais para iniciar.

1. **Clonar o repositório e instalar dependências:**
   ```bash
   git clone https://github.com/luiscadeira/Star-Studio-Car.git
   cd Star-Studio-Car
   npm install
   ```

2. **Configurar o ambiente (opcional):**
   ```bash
   cp .env.example .env
   ```
   Edite apenas as variáveis necessárias no `.env`. Não versione o arquivo `.env`.

3. **Iniciar em desenvolvimento:**
   ```bash
   npm run dev
   ```
   Ou gerar build e rodar em produção:
   ```bash
   npm run build
   npm start
   ```

4. **O que acontece automaticamente no primeiro boot sem banco:**
   - O diretório `data/` (incluindo `backups/`, `os-photos/` e `cms-media/`) é criado automaticamente.
   - O banco `data/star_studio.sqlite` é criado com todas as tabelas necessárias e os registros base (perfis de permissão e catálogo inicial).
   - As migrações controladas são registradas na tabela `schema_migrations`.
   - Nenhuma senha padrão ou dado pessoal real é gravado.

5. **Configuração inicial do administrador:**
   - Acesse a tela de login administrativa (`http://localhost:3000`).
   - Quando não houver nenhum usuário cadastrado (`userCount === 0`), a interface exibe o formulário único de **Configuração Inicial do Administrador** (`POST /api/auth/bootstrap-admin`), solicitando Nome, E-mail e Senha (mínimo de 8 caracteres).
   - Assim que o primeiro administrador é criado (em transação atômica com hash `bcrypt`), o endpoint de bootstrap é **bloqueado permanentemente** (retorna HTTP `409 Conflict`).

---

## Atualização de instalações existentes

Ao atualizar uma instalação que já possui `data/star_studio.sqlite`:

1. **Faça um backup manual** pelo painel administrativo (ou copie `data/star_studio.sqlite` para local seguro) antes de atualizar.
2. Atualize o código e execute:
   ```bash
   npm install
   npm run build
   npm start
   ```
3. Na inicialização, o servidor:
   - Preserva integralmente os dados existentes em `data/star_studio.sqlite`.
   - Aplica apenas **migrações aditivas e não destrutivas**, registradas em `schema_migrations`.
   - Nunca apaga registros, tabelas ou configurações já existentes.
4. Se `data/star_studio.sqlite` estiver ausente mas existir um snapshot válido em `data/backups/*.sqlite`, o sistema tenta recuperar automaticamente o snapshot mais recente íntegro antes de recorrer a uma inicialização limpa.

---

## Configuração e variáveis de ambiente

| Variável | Finalidade | Padrão |
|---|---|---|
| `PORT` | Porta HTTP do servidor Express. | `3000` |
| `NODE_ENV` | Modo de execução (`development` ou `production`). | `development` |
| `DISABLE_HMR` | Desativa o Hot Module Replacement do Vite no dev integrado. | `false` |

Variáveis opcionais descritas em `.env.example` (`GEMINI_API_KEY`, `APP_URL`) só precisam ser preenchidas caso as integrações correspondentes sejam utilizadas no ambiente.

---

## Banco de dados e backups

- **Banco ativo:** `data/star_studio.sqlite` (SQLite com `node:sqlite`, chaves estrangeiras e modo WAL).
- **Pasta de backups:** `data/backups/` (fora de `public/` e bloqueada contra acesso estático).
- **Controle de migrações:** tabela `schema_migrations` dentro do próprio SQLite.

### Gerenciador de backups

Acessível exclusivamente a administradores autenticados pelo painel (**Banco de Dados / Backups** e rotas `/api/db/backups*`):

- **Backup manual:** gera snapshot consistente em `data/backups/` usando timestamp e identificador único.
- **Backup automático configurável:** frequência e política de retenção salvas em `data/backups/.backups_meta.json`.
- **Verificação de integridade:** valida hash **SHA-256** e executa `PRAGMA integrity_check` do SQLite.
- **Restauração segura:** antes de substituir o banco ativo, valida o backup selecionado e cria automaticamente um snapshot de segurança (`pre_restore_*.sqlite`).
- **Download e exclusão autenticados:** nenhum arquivo `.sqlite`, `.db`, `.sql` ou `.bak` é servido diretamente pelo servidor estático.

---

## Segurança e privacidade

- **Arquivos privados ignorados no Git (`.gitignore`):** `data/`, `backups/`, `*.sqlite`, `*.sqlite-wal`, `*.sqlite-shm`, `*.sqlite-journal`, `*.db`, `*.db-wal`, `*.db-shm`, `*.sql`, `*.bak`, `public/assets/aistudio/*.sql` e `.env*` (mantendo apenas `!.env.example`).
- **Bloqueio de rotas estáticas privadas:** o servidor retorna `403` para tentativas de acesso direto a `/data/*`, `/backups/*` ou extensões de banco/backup (`.sqlite`, `.db`, `.sql`, `.bak`, `-wal`, `-shm`, `-journal`).
- **Build limpo:** arquivos de dados privados e backups não são copiados para `dist/`.
- **Autenticação e isolamento:**
  - Senhas armazenadas exclusivamente com hash `bcrypt` (nunca em texto puro).
  - Controle de acesso por permissões (RBAC) em todas as rotas administrativas.
  - Isolamento estrito entre contas no portal do cliente (cada cliente acessa apenas seus próprios registros).
  - Limitação de tentativas de login e validação de mesma origem (`Origin`/`Referer`) nas mutações.

### Remoção segura de arquivos privados já versionados no Git

Se um clone local ou repositório remoto já tiver versionado bancos SQLite, dumps SQL ou backups no passado, execute os comandos abaixo para **removê-los do índice do Git sem apagar seus arquivos locais**:

```bash
git rm -r --cached data/ 2>/dev/null || true
git rm -r --cached backups/ 2>/dev/null || true
git rm --cached public/assets/aistudio/*.sql 2>/dev/null || true
git rm --cached '*.sqlite' '*.sqlite-wal' '*.sqlite-shm' '*.db' '*.sql' '*.bak' 2>/dev/null || true
git commit -m "chore: remove private database and backup files from git tracking"
```

> **Atenção:** remover arquivos do commit atual não apaga cópias existentes em commits antigos do histórico Git. Se dados reais ou credenciais já foram enviados a um repositório público, reescreva o histórico (por exemplo com `git filter-repo`), rotacione credenciais e revogue sessões ativas.

---

## Build e execução em produção

```bash
npm install
npm run lint
npm run build
npm start
```

No servidor de produção:
1. Utilize **Node.js `>= 22.18.0`**.
2. Garanta armazenamento persistente e permissões de leitura/escrita para `data/`.
3. Execute atrás de **HTTPS** (proxy reverso como Nginx, Caddy ou plataforma cloud).
4. Configure e teste periodicamente os backups no painel administrativo.

---

## Scripts disponíveis

| Comando | Descrição |
|---|---|
| `npm run dev` | Inicia o servidor integrado (Express + Vite) em desenvolvimento. |
| `npm run lint` | Executa verificação de tipos TypeScript (`tsc --noEmit`). |
| `npm run build` | Gera o build de produção do frontend em `dist/`. |
| `npm start` | Inicia o servidor em produção (`NODE_ENV=production node server.ts`). |
| `npm run preview` | Visualiza o build estático gerado pelo Vite. |
| `npm run clean` | Remove os diretórios/arquivos de build. |

---

## Manutenção e solução de problemas

- **Porta 3000 em uso:** inicie com outra porta (`PORT=3001 npm run dev` no Linux/macOS ou `$env:PORT=3001; npm run dev` no PowerShell).
- **Erro ao abrir o SQLite:** confirme que o Node.js é `>= 22.18.0`, que a pasta `data/` tem permissão de escrita e que não há outro processo travando `data/star_studio.sqlite`.
- **Recuperação após falha:** restaure um snapshot verificado pelo gerenciador de backups ou verifique `data/backups/`.
- **Falha de build/tipos:** execute `npm run lint` e `npm run build` e verifique a linha apontada pelo compilador.

---

## Repositório e licença

- **Repositório:** [github.com/luiscadeira/Star-Studio-Car](https://github.com/luiscadeira/Star-Studio-Car)
- **Licença:** nenhuma licença específica foi definida neste repositório. Não presuma autorização para redistribuição ou uso por terceiros sem permissão expressa.
