# DEPLOY_VERCEL.md — Vercel Deployment Runbook

## Prerequisites

- Node.js 18+
- Vercel CLI: `npm i -g vercel`
- Vercel account with team access

## 1. Login

```bash
vercel login
```

If TLS errors occur:
```bash
export NODE_TLS_REJECT_UNAUTHORIZED=0  # temp workaround
vercel login
```

## 2. Link Project

```bash
cd connector-web
vercel link
# Select existing project "connector-web" or create new
```

## 3. Environment Variables

Set these in Vercel Dashboard → Settings → Environment Variables:

### Required for LIVE mode

| Variable | Example | Required |
|----------|---------|----------|
| `DATABASE_URL` | `postgresql://user:pass@host:5432/connector?sslmode=require` | Yes |
| `JWT_SECRET` | Random 64-char string | Yes |
| `TWILIO_ACCOUNT_SID` | `ACxxxxxx` | Yes |
| `TWILIO_AUTH_TOKEN` | `your-token` | Yes |
| `TWILIO_VERIFY_SERVICE_SID` | `VAxxxxxx` | Yes |
| `STRIPE_SECRET_KEY` | `sk_live_xxx` | Yes |
| `STRIPE_PUBLISHABLE_KEY` | `pk_live_xxx` | Yes |
| `STRIPE_WEBHOOK_SECRET` | `whsec_xxx` | Yes |
| `CRON_SECRET` | Random string | Yes |
| `ADMIN_SECRET` | Random string | Yes |
| `NEXT_PUBLIC_APP_URL` | `https://connector-web.vercel.app` | Yes |

### Optional

| Variable | Example | Notes |
|----------|---------|-------|
| `FIREBASE_PROJECT_ID` | `your-project` | Push notifications |
| `FIREBASE_CLIENT_EMAIL` | `firebase@...` | Push notifications |
| `FIREBASE_PRIVATE_KEY` | `-----BEGIN...` | Push notifications |
| `SENTRY_DSN` | `https://xxx@sentry.io/xxx` | Error monitoring |
| `NEXT_PUBLIC_SENTRY_DSN` | Same as above | Client-side errors |
| `SENTRY_ORG` | `your-org` | Source maps upload |
| `SENTRY_PROJECT` | `connector-web` | Source maps upload |
| `SENTRY_AUTH_TOKEN` | `sntrys_xxx` | Source maps upload |

### Demo mode (for staging/preview)

| Variable | Value | Notes |
|----------|-------|-------|
| `NEXT_PUBLIC_DEMO_MODE` | `1` | Uses seed data, skips auth, no DB needed |

## 4. Deploy

### Production

```bash
vercel --prod
```

### Preview (demo mode)

```bash
vercel -e NEXT_PUBLIC_DEMO_MODE=1
```

### Via Git (recommended)

Push to `main` branch → Vercel auto-deploys.

## 5. Verify

```bash
# Check deployment
vercel ls

# Open in browser
vercel open
```

### Post-deploy checks

1. Home page loads (map renders)
2. `/api/jobs/open` returns 200 (or demo data)
3. `/employer/create-shift` form renders
4. No console errors

## 6. Cron Job

Vercel cron is configured in `vercel.json`:
```json
{
  "crons": [
    { "path": "/api/system/tick", "schedule": "0 0 * * *" }
  ]
}
```

Requires `CRON_SECRET` env var to authenticate.

## 7. Rollback

```bash
# List recent deployments
vercel ls

# Promote a previous deployment to production
vercel promote <deployment-url>
```

## 8. Domain (future)

```bash
vercel domains add connector.app
vercel domains add www.connector.app
```

## Build Command

```
prisma generate && (prisma migrate deploy || true) && next build
```

- `prisma generate` — generates Prisma Client (always runs)
- `prisma migrate deploy` — runs pending migrations (fails silently if no DB)
- `next build` — builds Next.js app

## Framework Settings

| Setting | Value |
|---------|-------|
| Framework | Next.js |
| Build Command | `npm run build` |
| Output Directory | `.next` |
| Install Command | `npm ci` |
| Node.js Version | 18.x |
