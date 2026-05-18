# Connector Pro — public snapshot

Public mirror of an active marketplace product (`work + workers` for Israel).
Source of truth lives in a private repo; this snapshot is published so design
and AI tools can read the code.

## Stack

- Next.js 14 App Router + React 18 + TypeScript
- Prisma 7 + PostgreSQL (21 models)
- Tailwind CSS, Zustand, Sentry, Stripe Connect, Twilio Verify, Leaflet
- 4 languages (RU / EN / HE / AR) with RTL
- Demo mode: `DEMO_MODE=1` makes the app render without a database,
  Twilio, or Stripe — handy for previews and design work.

## Local

```bash
npm install
DEMO_MODE=1 NEXT_PUBLIC_DEMO_MODE=1 JWT_SECRET=demo-stub \
  npm run dev
```

Open <http://localhost:3000>. The OTP screen accepts `123456` and any
Israeli phone (`+972XXXXXXXXX` or `05XXXXXXXX`).

## Notable docs in this snapshot

- [ARCHITECTURE_WEB.md](./ARCHITECTURE_WEB.md) — module map, FSMs, security surface
- [API_CONTRACT_WEB.md](./API_CONTRACT_WEB.md) — every endpoint with method + payload
- [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) — phased roadmap to 95% readiness
- [WEB_BACKLOG.md](./WEB_BACKLOG.md) — prioritized feature list
- [QA_WEB_SMOKE.md](./QA_WEB_SMOKE.md) — manual smoke checklist
- [DEPLOY_VERCEL.md](./DEPLOY_VERCEL.md) — production deploy steps

## Status

Lint clean, type-check clean, 152 / 152 unit tests passing (FSM + scoring).
