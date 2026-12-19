# LivreAI

Chat com múltiplos modelos de IA sem censura, em português, com Modo Fantasma, histórico local e pagamento via Pix em reais.

A experiência visual foi redesenhada com direção de arte própria — do hero editorial ao workspace e ao console administrativo. O sistema de design e as decisões de motion estão documentados em [`DESIGN.md`](./DESIGN.md).

![Página inicial da LivreAI em desktop](docs/preview/landing-desktop.jpg)

Veja também a [página completa](docs/preview/landing-desktop-full.jpg), o [workspace de chat](docs/preview/workspace.jpg), o [console administrativo](docs/preview/admin.jpg), a [landing no mobile](docs/preview/landing-mobile.jpg) e o [menu mobile](docs/preview/landing-mobile-menu.jpg).

## Stack

- React 19 + TypeScript + Vite
- Tailwind CSS v4
- Motion (`motion/react`) para interações dinâmicas e interrompíveis
- Express + SSE para autenticação, catálogo, chat e webhook Pix
- bcryptjs + JWT para sessões
- `qrcode` para o checkout Pix
- Prisma schema incluído para evolução da persistência

## Rodar localmente

Pré-requisitos: Node.js 20+, npm e Docker (para o PostgreSQL local).

```bash
npm install
cp .env.example .env
npm run db:up
npx prisma migrate deploy
npm run db:seed
npm run dev
```

O servidor sobe em `http://localhost:3000` com Express + Vite e persiste os dados no PostgreSQL (container definido em `docker-compose.yml`). Para desenvolvimento do schema use `npm run db:migrate` (cria/aplica nova migration) e `npm run db:studio` para inspecionar o banco.

O chat exige a `AIMLAPI_KEY` configurada no `.env` ou no painel administrativo (aba Configurações). O acesso administrativo é feito pelo login normal com um usuário `ADMIN` do banco.

## Deploy no Railway

O projeto tem `railway.json` (build `npm run build`, start `prisma migrate deploy && prisma db seed && tsx server.ts`).

1. Crie o serviço no Railway a partir do repositório GitHub.
2. Adicione o plugin **PostgreSQL** ao projeto. O Railway injeta `DATABASE_URL`; defina também `DIRECT_URL` com o mesmo valor (referência `${{Postgres.DATABASE_URL}}`).
3. Configure as variáveis do serviço web:
   - `NODE_ENV=production`
   - `AUTH_SECRET` (string aleatória forte)
   - `APP_URL=https://<seu-dominio>.up.railway.app`
   - `ADMIN_PASSCODE` (senha inicial do admin `admin@livreai.com.br`, criado no primeiro boot pelo seed)
   - `AIMLAPI_KEY` (ou configure pelo painel administrativo)
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (envio de verificação/reset)
   - `MERCADOPAGO_WEBHOOK_SECRET`, `PIX_RECEIVER_KEY`, `PIX_RECEIVER_NAME`, `PIX_RECEIVER_CITY`
4. Gere o domínio público no serviço web. O `PORT` é injetado automaticamente pelo Railway.

## Scripts

| Script | Função |
| --- | --- |
| `npm run dev` | Sobe Express + Vite em desenvolvimento |
| `npm run build` | Gera o bundle de produção em `dist/` |
| `npm run start` | Inicia o servidor (requer build em produção) |
| `npm run lint` | Typecheck com `tsc --noEmit` |

## Variáveis de ambiente

As principais estão em [`.env.example`](./.env.example):

- `APP_URL`, `PORT`, `NODE_ENV`
- `AUTH_SECRET` — em produção, use um segredo forte; sem ele o servidor usa um segredo efêmero
- `AIMLAPI_KEY`, `AIMLAPI_BASE_URL`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (e-mails de verificação e redefinição de senha; sem SMTP em dev os links vão para o log)
- `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`, dados do recebedor Pix
- `PIX_RECEIVER_KEY`, `PIX_RECEIVER_NAME`, `PIX_RECEIVER_CITY`

O backend persiste tudo no PostgreSQL via Prisma (`prisma/schema.prisma`): usuários, créditos, plano, logs de mensagens, transações Pix e configuração global (modelos, system prompt, chave da AI/ML API e câmbio). O rate limit por usuário continua em memória (por processo).

## Design e motion

- **Direção:** Obsidiana Editorial — vidro escuro, marfim quente, um único acento verde-lima, tipografia serif editorial + mono técnica.
- **Entrada:** o hero tem uma sequência única de revelação; o restante da página usa reveals discretos por scroll.
- **Interação:** modais com foco preso, Escape e retorno de foco; dropdowns com origem no gatilho; feedback de pressão nos botões.
- **Acessibilidade:** `prefers-reduced-motion`, `prefers-reduced-transparency` e `prefers-contrast` são tratados; contrastes principais verificados.
- **Performance:** Chat e Admin são carregados sob demanda, o hero tem preload alinhado ao bundle e o CSS evita animar propriedades de layout.

Referências de craft aplicadas a partir de [emilkowalski/skills](https://github.com/emilkowalski/skills) (`emil-design-eng`, `animate`, `choreograph`, `apple-design`, `review-animations`).

## Estrutura

```text
src/
  components/
    LandingPage.tsx
    AuthModal.tsx
    PixCheckoutModal.tsx
    ChatWorkspace.tsx
    AdminDashboard.tsx
    MarkdownRenderer.tsx
    ui/
      BrandMark.tsx
      Modal.tsx
      Reveal.tsx
  lib/
    api.ts
    display.ts
  shared/
    catalog.ts
  index.css
server/
  ai-service.ts
  auth.ts
  store.ts
server.ts
prisma/
  schema.prisma
```
