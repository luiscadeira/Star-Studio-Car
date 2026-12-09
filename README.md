# Star Studio Manager (Gerenciamento de Estética Automotiva)

Sistema completo de gestão para estética automotiva, detailing, oficinas e serviços automotivos, desenvolvido com React, TypeScript, Tailwind CSS e Node.js (SQLite / API backend).

---

## 🚀 Funcionalidades Principais

1. **Gestão de Clientes**:
   - Cadastro completo de clientes (Nome, Telefone, CPF/CNPJ, Endereço com busca ViaCEP, E-mail, Observações).
   - Listagem com numeração automática (#) e estatísticas de atendimento.

2. **Gestão de Veículos**:
   - Cadastro de veículos vinculados aos clientes (Placa, Modelo, Montadora, Cor, Ano, Tipo, Banco de Couro, Chassi, Município/UF).
   - **Auto-complete inteligente** com busca rápida de clientes ao cadastrar/editar veículos.

3. **Ordens de Serviço (OS) & Agendamentos**:
   - Criação de Orçamentos e Agendamentos / OS com cronograma e cálculo automático de duração.
   - **Auto-complete de clientes** na Nova OS e Agendamentos com preenchimento instantâneo de dados e veículos.
   - Diagrama interativo de vistoria e checklist de avarias do veículo.
   - Comprovantes customizáveis com exportação para PNG e compartilhamento via WhatsApp.

4. **Controle Financeiro & Lançamentos**:
   - Registro de receitas e despesas com vínculo opcional a clientes e OS.
   - Modos de pagamento flexíveis (Pix com payload Copia e Cola, Cartão, Dinheiro) e controle de parcelas.

5. **Controle de Acesso (RBAC) & Usuários**:
   - Gerenciamento de usuários (Administrador e Operador/Usuário com restrições e permissões por módulo).
   - Restrição de visualização de valores financeiros para perfis sem permissão.

6. **Configurações do Emitente**:
   - Dados da empresa / emitente sincronizados diretamente com o banco de dados.

---

## 🛠️ Tecnologias Utilizadas

- **Frontend**: React, TypeScript, Tailwind CSS, Lucide React.
- **Backend**: Node.js, Express, TypeScript (`server.ts`), SQLite (`better-sqlite3` / starDatabase).
- **Integrações**: ViaCEP (endereços), API Pix (payload Copia e Cola), WhatsApp (mensagens diretas).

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
