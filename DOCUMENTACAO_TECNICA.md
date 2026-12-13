# Documentação Técnica do NexoDoa

## 1. Arquitetura

```mermaid
flowchart LR
  Browser[Angular 22] -->|HTTP /api| Proxy[Proxy Angular]
  Proxy --> API[Express 5]
  API --> SQLite[(SQLite + WAL)]
  API --> Uploads[public/uploads]
  API --> SMTP[Servidor SMTP]
  API --> WhatsApp[WhatsApp Business API]
```

- Frontend: `src/`.
- API: `server/app.js` e `server.js`.
- Banco: `nexodoa.db` por padrão.
- Persistência de sessões e tokens: SQLite.
- Uploads locais: `public/uploads/`.
- Proxy local: `/api` para `127.0.0.1:3001`.

## 2. Perfis

| Perfil | Operações |
|---|---|
| EMPRESA_DOADORA | Publicar, editar e cancelar doações; gerenciar solicitações recebidas |
| ORGANIZACAO_RECEPTORA | Consultar catálogo, solicitar doações, interesses e preferências |
| ADMIN | Gerenciar organizações, categorias, doações, denúncias, notificações e logs |

## 3. Banco de dados

### Migrations

- `001-separate-perfis`: separa os perfis existentes.
- `002-auth-tokens`: cria tokens com hash e tabelas de verificação.
- `003-notification-channels`: canais interno, e-mail e WhatsApp.
- `004-solicitacoes-ciclo`: estados e mensagens de solicitações.
- `005-rate-limit-buckets`: buckets persistentes de tentativas.

O controle está em `schema_migrations`.

### DER simplificado

```mermaid
erDiagram
  usuarios ||--o| organizacoes : possui
  usuarios ||--o{ sessoes : cria
  usuarios ||--o{ denuncias : registra
  organizacoes ||--o{ doacoes : publica
  organizacoes ||--o{ interesses : seleciona
  organizacoes ||--o| preferencias_notificacao : configura
  categorias ||--o{ doacoes : classifica
  doacoes ||--o{ imagens_doacoes : possui
  doacoes ||--o{ solicitacoes : recebe
  organizacoes ||--o{ solicitacoes : realiza
  solicitacoes ||--o{ mensagens_solicitacao : possui
  doacoes ||--o{ notificacoes : gera
  organizacoes ||--o{ notificacoes_internas : recebe

  usuarios {
    text id PK
    text nome
    text email UK
    text senha_hash
    text perfil
    integer bloqueado
  }
  organizacoes {
    text id PK
    text usuario_id FK
    text tipo
    text razao_social
    text cnpj
  }
  categorias {
    text id PK
    text nome UK
    integer ativa
  }
  doacoes {
    text id PK
    text organizacao_id FK
    text categoria_id FK
    text titulo
    text quantidade
    text situacao
    text expira_em
  }
  solicitacoes {
    text id PK
    text doacao_id FK
    text solicitante_org_id FK
    integer quantidade_solicitada
    text situacao
  }
  mensagens_solicitacao {
    text id PK
    text solicitacao_id FK
    text autor_usuario_id FK
    text mensagem
  }
  notificacoes {
    text id PK
    text canal
    text resultado
    text destinatario_email
  }
  notificacoes_internas {
    text id PK
    text organizacao_id FK
    text doacao_id FK
    integer lida
  }
```

## 4. Endpoints principais

### Autenticação

- `POST /api/auth/cadastrar`
- `POST /api/auth/entrar`
- `POST /api/auth/sair`
- `GET /api/auth/sessao`
- `POST /api/auth/solicitar-recuperacao`
- `POST /api/auth/redefinir-senha`
- `POST /api/auth/verificar-email`
- `POST /api/auth/reenviar-verificacao`
- `PATCH /api/usuarios/me`
- `PATCH /api/usuarios/me/senha`
- `PATCH /api/usuarios/me/avatar`
- `POST /api/usuarios/me/foto`
- `DELETE /api/usuarios/me/foto`

### Catálogo e organizações

- `GET /api/categorias`
- `GET /api/doacoes`
- `GET /api/doacoes/:id`
- `GET /api/doacoes/minhas`
- `POST /api/doacoes`
- `PATCH /api/doacoes/:id`
- `PATCH /api/doacoes/:id/situacao`
- `DELETE /api/doacoes/:id`
- `POST /api/doacoes/:id/imagens`
- `DELETE /api/doacoes/:id/imagens/:imagemId`
- `GET /api/doacoes/:id/contato`
- `GET /api/doacoes/:id/historico`
- `GET /api/empresas/me`
- `PATCH /api/empresas/me`
- `GET /api/empresas/meus-interesses`
- `PUT /api/empresas/meus-interesses`
- `GET /api/empresas/preferencias-notificacao`
- `PUT /api/empresas/preferencias-notificacao`

### Solicitações

- `POST /api/doacoes/:id/solicitacoes`
- `GET /api/solicitacoes`
- `PATCH /api/solicitacoes/:id/situacao`
- `GET /api/solicitacoes/:id/mensagens`
- `POST /api/solicitacoes/:id/mensagens`

### Notificações

- `GET /api/notificacoes`
- `GET /api/notificacoes/internas`
- `PATCH /api/notificacoes/internas/:id/lida`
- `PATCH /api/notificacoes/internas/lidas`

### Administração

- `GET /api/admin/resumo`
- `GET /api/admin/logs`
- `GET /api/admin/categorias`
- `POST /api/admin/categorias`
- `PATCH /api/admin/categorias/:id`
- `GET /api/admin/empresas`
- `PATCH /api/admin/empresas/:id/ativa`
- `GET /api/admin/doacoes`
- `POST /api/admin/doacoes/:id/cancelar`
- `GET /api/admin/denuncias`
- `PATCH /api/admin/denuncias/:id/situacao`
- `GET /api/admin/notificacoes`

## 5. Variáveis de ambiente

Veja `.env.example`.

### SMTP

Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` e `SMTP_FROM`.

Fluxos: confirmação de e-mail, recuperação de senha e notificações por categoria.

### WhatsApp

Configure credenciais oficiais da Meta e um template aprovado:

- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_API_VERSION`
- `WHATSAPP_TEMPLATE_NAME`
- `WHATSAPP_TEMPLATE_LANGUAGE`

O destinatário precisa ter número autorizado e consentimento registrado. Sem credenciais, o envio falha de forma controlada e não bloqueia os outros canais.

## 6. Segurança

- Senhas armazenadas com bcrypt.
- Sessões HTTP-only e com expiração.
- Tokens armazenados como hash SHA-256.
- SQL com parâmetros preparados pelo Better SQLite3.
- CORS limitado às origens configuradas.
- Headers `nosniff`, `DENY`, `no-referrer`, `same-origin` e Permissions Policy.
- Upload máximo de 5 MB e validação binária.
- Rate limiting persistido em `rate_limit_buckets`.

Limitações conhecidas:

- CSRF dedicado ainda não foi implementado.
- SMTP e WhatsApp dependem de credenciais externas.
- A produção deve utilizar HTTPS e marcar o cookie como seguro.

## 7. Testes

Teste direto:

```powershell
node --test test-security.test.js
```

Cobertura atual:

- sessão pública;
- rejeição de SQL-like;
- origem CORS não autorizada;
- proteção administrativa;
- headers de segurança.

Build:

```powershell
npm run build
```

## 8. Restrições e dependências externas

- WhatsApp exige número corporativo, Meta Business, aprovação de template e credenciais válidas.
- SMTP exige servidor ou provedor configurado.
- A aplicação não envia e-mails ou mensagens reais sem essas configurações.
- SQLite é adequado para demonstração e operação local; escala horizontal exigiria banco externo.
