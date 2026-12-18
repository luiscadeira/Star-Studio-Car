# Star Studio Car — Sistema de Gestão e Área do Cliente

Sistema completo de gestão para estética automotiva, detailing, oficinas e serviços automotivos, desenvolvido com React, TypeScript, Tailwind CSS e Node.js (SQLite com migração robusta e API backend integrada).

---

## 🚀 Funcionalidades Principais

### 1. Área do Cliente (Portal Exclusivo)
- **Acesso Seguro**: Login individual e auto-cadastro intuitivo dividido em etapas com validação de CPF/Telefone/E-mail.
- **Verificação de Cadastro Anterior**: Evita duplicidade ao detectar automaticamente clientes já cadastrados pelo estúdio no ADM, vinculando o histórico de veículos e ordens de serviço.
- **Painel do Cliente (9 Módulos)**:
  1. *Início*: Cartões de resumo, lembretes de manutenção/retorno e atalhos rápidos.
  2. *Meus Dados*: Atualização cadastral com integração ViaCEP.
  3. *Meus Veículos*: Gerenciamento de múltiplos veículos vinculados à conta.
  4. *Meus Serviços*: Acompanhamento das ordens de serviço em andamento e galeria de fotos do "Antes e Depois".
  5. *Histórico de Serviços*: Consulta completa aos atendimentos anteriores.
  6. *Orçamentos*: Visualização e aprovação/recusa online de orçamentos com conversão automática em OS.
  7. *Agendamentos*: Solicitação de novos horários sujeitos à confirmação.
  8. *Alterar Senha*: Segurança com criptografia `bcrypt`.
  9. *Sair*: Encerramento seguro de sessão.

### 2. Painel Administrativo & Controle Total
- **Gestão de Clientes e Ficha Completa**: Visualização detalhada de dados pessoais, endereços, veículos, histórico e logs de acesso.
- **Convites via WhatsApp**: Botões dedicados para envio instantâneo de convites de acesso com mensagem pronta e link direto (`/?area=cliente`).
- **Fotos do "Antes e Depois" (OS)**: Ferramenta para anexar fotos de acompanhamento de serviços (com compactação e categorização em Antes/Depois), exibidas em tempo real para o cliente.
- **Alertas de Manutenção e Retorno**: Lembretes automáticos na tela inicial do cliente baseados na data de revisão das Ordens de Serviço.
- **Controle de Acesso (RBAC)**: Bloqueio/ativação de contas, geração de códigos seguros de redefinição de senha e permissões granulares por operador.

### 3. Gestão Operacional & Financeira
- **Ordens de Serviço (OS) & Orçamentos**: Cadastro ágil com auto-complete de clientes, vistoria de avarias e exportação de PDF.
- **Controle Financeiro**: Lançamentos de receitas e despesas, formas de pagamento (Pix Copia e Cola, Cartão, Dinheiro) e controle de faturamento com restrição por perfil.

---

## 🛠️ Tecnologias Utilizadas

- **Frontend**: React, TypeScript, Tailwind CSS, Lucide React, Canvas API (compressão de imagens).
- **Backend**: Node.js, Express, TypeScript (`server.ts`), SQLite (`better-sqlite3`).
- **Segurança**: Prepared statements contra SQL Injection, hash de senhas (`bcryptjs`), cookies HttpOnly com `SameSite=None` (HTTPS) e validação estrita de mime-types em uploads de imagens.

---

## ⚙️ Como Executar o Projeto

1. Instale as dependências:
   ```bash
   npm install
   ```

2. Inicie o servidor de desenvolvimento (frontend + backend integrado):
   ```bash
   npm run dev
   ```

3. Acesse no navegador em `http://localhost:3000`.
