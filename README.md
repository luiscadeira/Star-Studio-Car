# STAR STUDIO CAR

Sistema web de gestão para estética automotiva, com painel administrativo, operação do estúdio, área do cliente e site institucional gerenciável.

> **Status da documentação:** este README foi elaborado a partir da estrutura e dos arquivos presentes no repositório analisado. Alguns detalhes de implantação e configuração ainda dependem do ambiente de hospedagem.

---

## Índice

- [Visão geral](#visão-geral)
- [Principais funcionalidades](#principais-funcionalidades)
- [Tecnologias](#tecnologias)
- [Arquitetura do projeto](#arquitetura-do-projeto)
- [Estrutura de pastas](#estrutura-de-pastas)
- [Requisitos](#requisitos)
- [Instalação e execução](#instalação-e-execução)
- [Configuração](#configuração)
- [Banco de dados e arquivos](#banco-de-dados-e-arquivos)
- [Aplicação web progressiva (PWA)](#aplicação-web-progressiva-pwa)
- [Build e produção](#build-e-produção)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Manutenção e solução de problemas](#manutenção-e-solução-de-problemas)
- [Próximas melhorias recomendadas](#próximas-melhorias-recomendadas)

---

## Visão geral

O **STAR STUDIO CAR** reúne em uma única aplicação os recursos necessários para administrar um negócio de estética automotiva e acompanhar o relacionamento com os clientes.

A aplicação possui três áreas principais:

1. **Painel administrativo:** utilizado pela equipe para controlar clientes, veículos, serviços, ordens de serviço, orçamentos, agenda, financeiro, produtos, relatórios e conteúdo do site.
2. **Área do cliente:** permite que cada cliente acompanhe seus dados, veículos, serviços, orçamentos e solicitações de agendamento.
3. **Site institucional:** apresenta o estúdio, seus serviços e conteúdos públicos, com gerenciamento de conteúdo pelo painel administrativo.

O projeto utiliza React no frontend e um servidor Node.js com Express no backend. Os módulos de dados utilizam SQLite por meio da API nativa `node:sqlite`.

## Principais funcionalidades

### 1. Painel administrativo

- Painel inicial com informações e atalhos de gestão.
- Cadastro, consulta e edição de clientes.
- Cadastro e gerenciamento de veículos vinculados aos clientes.
- Histórico de atendimentos e ordens de serviço.
- Agenda e gerenciamento de agendamentos.
- Criação e acompanhamento de orçamentos.
- Gestão de ordens de serviço (OS).
- Registro de vistorias e informações dos veículos.
- Registro de fotos de acompanhamento, incluindo imagens de antes e depois.
- Catálogo de serviços.
- Cadastro e controle de produtos.
- Controle financeiro com receitas e despesas.
- Relatórios gerenciais e recursos de exportação.
- Relatórios e informações de apoio à gestão MEI.
- Cadastro de usuários e controle de permissões.
- Configurações do estúdio e da aplicação.

> Os recursos disponíveis dependem das permissões atribuídas ao usuário autenticado.

### 2. Área do cliente

O portal possui recursos para o cliente consultar e acompanhar o relacionamento com o estúdio:

- Cadastro e autenticação individual.
- Consulta e atualização de dados cadastrais.
- Consulta e gerenciamento de veículos vinculados.
- Acompanhamento de serviços e ordens de serviço.
- Consulta ao histórico de serviços.
- Visualização de orçamentos e envio de resposta.
- Solicitação e acompanhamento de agendamentos.
- Consulta de informações e serviços disponibilizados pelo estúdio.
- Alteração de senha e encerramento de sessão.

O backend contém rotas específicas para autenticação e operações do portal do cliente. O acesso aos dados deve respeitar a identidade e a autorização da conta autenticada.

### 3. Orçamentos, ordens de serviço e atendimento

- Cadastro de orçamentos e serviços.
- Associação de cliente e veículo.
- Registro de informações de vistoria.
- Acompanhamento de status.
- Compartilhamento de orçamento por link público com token.
- Exportação de documentos em PDF.
- Integração com recursos de comunicação pelo WhatsApp.
- Galeria de fotos de antes e depois.

### 4. Agenda e agendamentos

- Visualização e organização dos horários.
- Cadastro e edição de agendamentos.
- Solicitações realizadas pelo portal do cliente.
- Fluxos administrativos para confirmação e acompanhamento.

### 5. Financeiro e relatórios

- Lançamentos de receitas e despesas.
- Organização de informações financeiras.
- Recursos de consulta e relatórios.
- Exportação de relatórios e documentos.
- Recursos de apoio à gestão do negócio.

### 6. Site institucional e CMS

O projeto possui uma área administrativa para gerenciamento de conteúdo do site. O backend inclui operações de CMS para itens como:

- Menus e páginas.
- Banners.
- Serviços apresentados no site.
- Categorias e itens da galeria.
- Depoimentos.
- Solicitações recebidas pelos canais públicos.

### 7. Recursos adicionais

- Tema visual claro/escuro.
- Layout adaptável para desktop e dispositivos móveis.
- Instalação como aplicativo (PWA).
- Ícones e identidade visual do STAR STUDIO CAR.
- Geração e leitura de QR Code, conforme os fluxos da aplicação.
- Recursos de exportação em PDF e CSV.

---

## Tecnologias

### Frontend

- **React 19**
- **TypeScript**
- **Vite**
- **Tailwind CSS 4**
- **Lucide React**
- **Motion**
- **vite-plugin-pwa**

### Backend

- **Node.js**
- **Express 4**
- **TypeScript**
- **tsx** para execução do servidor durante o desenvolvimento
- **SQLite**, utilizando a API nativa `node:sqlite`
- **bcryptjs** para hash de senhas

### Bibliotecas e recursos complementares

- `jspdf` — geração de documentos PDF.
- `qrcode` — geração de QR Codes.
- `dotenv` — leitura de variáveis de ambiente.
- `@google/genai` — dependência disponível no projeto para integração com serviços Gemini, quando utilizada/configurada.

> **Nota técnica:** o código de banco de dados inspecionado importa `DatabaseSync` de `node:sqlite`. Portanto, a implementação atual não utiliza `better-sqlite3`, apesar de essa informação aparecer em documentação anterior do projeto.

---

## Arquitetura do projeto

A aplicação é organizada em frontend React e backend Express, executados pelo servidor definido em `server.ts`.

### Fluxo simplificado

```text
Navegador / PWA
      |
      v
Frontend React + TypeScript
      |
      | chamadas HTTP /api
      v
Servidor Node.js + Express
      |
      +--> Autenticação e sessões
      |
      +--> Módulos administrativos
      |
      +--> Portal do cliente
      |
      +--> CMS / conteúdo público
      |
      v
SQLite (node:sqlite)
      |
      +--> dados do negócio
      +--> arquivos de apoio e backups
```

### Arquivos centrais

| Arquivo | Responsabilidade |
|---|---|
| `server.ts` | Inicialização do Express, rotas HTTP, integração com Vite e servidor da aplicação. |
| `src/main.tsx` | Ponto de entrada do frontend React. |
| `src/App.tsx` | Componente principal e organização dos fluxos da interface. |
| `src/types.ts` | Tipos e estruturas TypeScript compartilhadas pelo frontend. |
| `server/starDatabase.ts` | Inicialização e operações centrais do banco SQLite. |
| `server/starDatabaseModules.ts` | Operações e módulos complementares de dados. |
| `server/starAuth.ts` | Recursos relacionados à autenticação administrativa. |
| `server/starClientPortal.ts` | Regras e operações do portal do cliente. |
| `server/starCms.ts` | Regras e operações do gerenciamento de conteúdo. |
| `server/sqlDumpParser.ts` | Leitura e tratamento de dados de arquivos SQL legados. |
| `vite.config.ts` | Configuração do Vite e da PWA. |

---

## Estrutura de pastas

Estrutura principal identificada no projeto:

```text
Star-Studio-Car/
├── data/                       # Banco de dados e arquivos de dados locais
├── public/                     # Arquivos públicos, ícones e imagens
│   ├── assets/
│   ├── icon.svg
│   ├── pwa-192x192.png
│   └── pwa-512x512.png
├── server/                     # Módulos do backend
│   ├── sqlDumpParser.ts
│   ├── starAuth.ts
│   ├── starClientPortal.ts
│   ├── starCms.ts
│   ├── starDatabase.ts
│   └── starDatabaseModules.ts
├── src/
│   ├── assets/                 # Imagens utilizadas pela interface
│   ├── components/             # Componentes e telas React
│   ├── data/                  # Dados padrão da interface
│   ├── hooks/                 # Hooks React
│   ├── utils/                 # APIs, integrações e funções auxiliares
│   ├── App.tsx
│   ├── index.css
│   ├── main.tsx
│   └── types.ts
├── .env.example                # Exemplo de variáveis de ambiente
├── .gitignore
├── index.html
├── package.json
├── server.ts
├── tsconfig.json
├── vite.config.ts
└── README.md
```

---

## Requisitos

Para executar o projeto localmente, utilize:

- Node.js **22.18 ou superior** (recomendado para compatibilidade com as ferramentas atuais e execução de TypeScript pelo Node).
- npm.
- Navegador atualizado.
- Permissão de leitura e escrita na pasta `data/`.

A aplicação utiliza o módulo nativo `node:sqlite`; não é necessário instalar um pacote SQLite externo para essa implementação.

---

## Instalação e execução

### 1. Clonar o repositório

```bash
git clone https://github.com/luiscadeira/Star-Studio-Car.git
cd Star-Studio-Car
```

### 2. Instalar as dependências

```bash
npm install
```

### 3. Configurar o ambiente

Se necessário, crie um arquivo `.env` na raiz, tomando `.env.example` como referência.

Não coloque senhas, tokens, chaves privadas ou dados reais de clientes no Git.

### 4. Iniciar em desenvolvimento

```bash
npm run dev
```

O servidor utiliza a porta `3000` por padrão. Acesse:

```text
http://localhost:3000
```

Para usar outra porta, defina a variável `PORT` antes de iniciar.

**Windows PowerShell:**

```powershell
$env:PORT=3001
npm run dev
```

**Linux/macOS:**

```bash
PORT=3001 npm run dev
```

---

## Configuração

### Variáveis reconhecidas pelo servidor

| Variável | Finalidade | Padrão |
|---|---|---|
| `PORT` | Porta HTTP do servidor. | `3000` |
| `NODE_ENV` | Define o ambiente de execução. | Desenvolvimento, quando não definido. |
| `DISABLE_HMR` | Desativa o Hot Module Replacement do Vite no modo de desenvolvimento integrado. | `false` |

O arquivo `.env.example` também contém `GEMINI_API_KEY` e `APP_URL`, com comentários referentes ao Google AI Studio. A presença dessas variáveis no exemplo não significa que sejam necessárias para iniciar o servidor local; configure-as somente se o fluxo de integração correspondente estiver sendo utilizado no ambiente.

---

## Banco de dados e arquivos

O código atual inicializa o SQLite em:

```text
data/star_studio.sqlite
```

A aplicação também utiliza a pasta `data/` para arquivos auxiliares e backups. Entre os caminhos previstos no módulo de banco estão:

```text
data/
├── star_studio.sqlite
├── backups/
├── os-photos/
├── star_08.12.2026_atualizado.sql
├── migration_numero_cadastro.sql
└── migration_meta.json
```

Os arquivos efetivamente criados variam conforme a inicialização e as operações realizadas.

### Atenção: arquivo SQL de origem

Na versão analisada, o módulo `server/starDatabase.ts` procura um arquivo SQL de origem em:

```text
public/assets/aistudio/star_08.12.2026_1ebc80dc.sql
```

Esse caminho está definido no código. Portanto, uma instalação que não possua o arquivo de origem pode falhar na inicialização do banco, dependendo dos arquivos de backup já existentes.

**Não publique esse dump SQL no GitHub se ele contiver dados reais, informações pessoais ou registros de clientes.** Antes de tornar o repositório público ou compartilhar o código:

1. Faça uma cópia de segurança em local privado.
2. Remova do repositório dumps SQL com dados reais.
3. Remova bancos SQLite, arquivos `-wal` e `-shm` que contenham dados de produção.
4. Ajuste a inicialização para receber o caminho do arquivo de migração por configuração privada, ou utilize um procedimento de provisionamento seguro.
5. Revise o histórico do Git: apagar um arquivo no commit mais recente não remove cópias existentes em commits anteriores.
6. Se dados ou credenciais já tiverem sido expostos, avalie a necessidade de revogar sessões, trocar credenciais e tomar as medidas de proteção aplicáveis.

**Não apague o arquivo SQL necessário à inicialização sem antes adaptar e testar o processo de banco de dados.** O README documenta o comportamento encontrado, mas não altera esse mecanismo.

---

## Aplicação web progressiva (PWA)

O projeto utiliza `vite-plugin-pwa` para disponibilizar recursos de instalação como aplicativo.

A configuração está em `vite.config.ts` e define:

- Nome: STAR STUDIO CAR.
- Nome curto: Star Studio.
- Modo de exibição `standalone`.
- Orientação adaptável.
- Ícones de instalação.
- Atalhos para Área do Cliente, Painel ADM, Agenda do Dia e Novo Orçamento.
- Estratégias de cache para recursos estáticos.

A instalação e a experiência PWA dependem de hospedagem compatível, normalmente com HTTPS.

---

## Build e produção

### Gerar build do frontend

```bash
npm run build
```

Os arquivos compilados são gerados na pasta:

```text
dist/
```

### Executar em produção

O script definido no `package.json` é:

```bash
npm start
```

Ele executa `server.ts` com `NODE_ENV=production`. O servidor serve o conteúdo compilado de `dist/` quando o build existe.

Antes de publicar em produção:

1. Configure as variáveis do ambiente no provedor de hospedagem.
2. Garanta que a pasta `data/` tenha permissão de escrita e armazenamento persistente.
3. Prepare o banco e os arquivos de migração necessários sem expor dados reais.
4. Execute `npm install` e `npm run build`.
5. Inicie o servidor com `npm start`.
6. Configure HTTPS, domínio, backups e monitoramento no ambiente de hospedagem.

> O repositório analisado não contém uma configuração universal de deploy para todos os provedores. O processo final deve ser adaptado à hospedagem escolhida.

### Scripts disponíveis

| Comando | Descrição |
|---|---|
| `npm run dev` | Inicia o servidor integrado em desenvolvimento. |
| `npm run build` | Gera o build de produção do frontend. |
| `npm start` | Inicia o servidor em modo de produção. |
| `npm run preview` | Executa o preview do build do Vite. |
| `npm run lint` | Executa `tsc --noEmit` para verificação TypeScript. |
| `npm run clean` | Remove as pastas/arquivos de build indicados no script. |

---

## Segurança e privacidade

Como o sistema trabalha com dados pessoais, veículos, histórico de serviços e informações financeiras, a segurança deve ser tratada como requisito essencial.

Boas práticas para desenvolvimento e operação:

- Nunca publicar `.env`, senhas, tokens, cookies ou chaves de API.
- Não versionar bancos reais, dumps de produção, arquivos `-wal`/`-shm` ou backups com dados pessoais.
- Utilizar HTTPS em produção.
- Manter dependências atualizadas.
- Proteger rotas administrativas e do portal do cliente com autenticação e autorização.
- Validar os dados recebidos pelo servidor.
- Utilizar consultas parametrizadas no banco.
- Restringir uploads por tipo, tamanho e conteúdo.
- Manter backups privados, protegidos e testados.
- Conceder a cada usuário somente as permissões necessárias.
- Evitar registrar senhas, tokens ou dados sensíveis em logs.

As medidas acima são recomendações operacionais. A existência de uma funcionalidade no código não substitui uma auditoria de segurança e testes no ambiente real.

---

## Manutenção e solução de problemas

### Porta 3000 já está em uso

Defina outra porta:

```bash
PORT=3001 npm run dev
```

No Windows PowerShell:

```powershell
$env:PORT=3001
npm run dev
```

### Erro ao abrir o banco SQLite

Verifique:

- Se a versão do Node.js oferece suporte a `node:sqlite`.
- Se a pasta `data/` existe ou pode ser criada.
- Se o processo tem permissão de leitura e escrita.
- Se o arquivo SQL de origem esperado pelo código está disponível ou se existe backup válido.
- Se o banco não está sendo acessado simultaneamente por processos incompatíveis.

### Dependências ou instalação com erro

Confira a versão do Node e reinstale as dependências:

```bash
node --version
npm --version
npm install
```

### Build ou verificação TypeScript

Execute:

```bash
npm run lint
npm run build
```

Consulte a mensagem completa do terminal para identificar o arquivo e a linha responsáveis pelo erro.

---

## Próximas melhorias recomendadas

Estas são sugestões de evolução, não afirmações de que já estejam implementadas:

- Centralizar todos os dados operacionais no backend e no SQLite, evitando divergência entre armazenamento local e servidor.
- Tornar o caminho do banco e dos arquivos de migração configurável por variáveis de ambiente.
- Separar completamente dados de produção, arquivos privados e arquivos públicos.
- Criar rotina automatizada de backup e restauração com teste periódico.
- Adicionar testes automatizados para autenticação, permissões, portal do cliente, financeiro, orçamentos e ordens de serviço.
- Criar pipeline de integração contínua para lint, testes e build.
- Documentar o processo de instalação e atualização do banco para cada ambiente de hospedagem.

---

## Repositório

Código-fonte:

[github.com/luiscadeira/Star-Studio-Car](https://github.com/luiscadeira/Star-Studio-Car)

---

## Licença

Nenhuma licença específica foi identificada nos arquivos analisados. Até que uma licença seja adicionada ao repositório, não presuma que o código esteja liberado para reutilização, distribuição ou modificação por terceiros.
