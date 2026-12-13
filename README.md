# NexoDoa

Marketplace web de doações comunitárias B2B para conectar empresas doadoras a organizações receptoras.

## Tecnologias

- Angular 22 e TypeScript no frontend;
- Node.js e Express na API REST;
- SQLite com Better SQLite3;
- Multer para uploads;
- Nodemailer para SMTP;
- WhatsApp Business Platform oficial preparado pela API.

## Executar localmente

Requisitos: Node.js e npm.

```powershell
npm install
npm start
```

A aplicação frontend estará disponível em `http://127.0.0.1:4200/` e a API em `http://127.0.0.1:3001/`.

Para executar separadamente:

```powershell
npm run api
npm run dev
```

Build de produção:

```powershell
npm run build
```

Se existir `dist/NexoDoa`, a API pode servir o frontend compilado.

## Configuração

Copie `.env.example` para `.env` e ajuste:

- `PORT`: porta da API;
- `APP_URL`: URL pública do frontend;
- `DATABASE_PATH`: caminho opcional do banco SQLite;
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`;
- `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_API_VERSION`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE`.

SMTP e WhatsApp são dependências externas. Sem credenciais, o sistema registra falhas e continua funcionando nos demais canais.

## Estrutura

```text
src/                   # Frontend Angular
server/                # API Express, banco e migrations
server/migrations/     # Evoluções versionadas do SQLite
public/uploads/        # Arquivos enviados
nexodoa.db             # Banco SQLite local
RELATORIO_REQUISITOS.md
DOCUMENTACAO_TECNICA.md
```

## Segurança

- sessões HTTP-only com expiração;
- senhas bcrypt;
- tokens SHA-256 com expiração;
- autorização por perfil no backend;
- CORS restrito;
- headers HTTP defensivos;
- consultas SQLite parametrizadas;
- uploads limitados a 5 MB e assinados como JPEG, PNG ou WebP;
- rate limiting persistido no SQLite.

Consulte [DOCUMENTACAO_TECNICA.md](DOCUMENTACAO_TECNICA.md) para arquitetura, banco, DER e endpoints.
