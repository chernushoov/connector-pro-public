# ARCHITECTURE_WEB.md — Connector Web Marketplace

## Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 14 (App Router) |
| Language | TypeScript 5.3 |
| UI | React 18, Tailwind CSS 3.4, Framer Motion |
| State | Zustand 4.5 (persisted to localStorage) |
| Data fetching | fetch + React Query |
| Map | Leaflet + react-leaflet 4.2 |
| Database | PostgreSQL (Neon) via Prisma 7 |
| Payments | Stripe (escrow holds, Connect) |
| Auth | Twilio SMS OTP + JWT (jose) |
| i18n | Custom translations.ts (RU/HE/EN/AR) |
| Monitoring | Sentry |
| Deploy | Vercel |

## Directory Structure

```
connector-web/
├── public/
│   └── fonts/              # Local Inter font (woff2)
├── prisma/
│   ├── schema.prisma       # 20+ models, enums, relations
│   └── seed.ts             # DB seed script
├── src/
│   ├── app/                # Next.js App Router pages
│   │   ├── page.tsx        # Home — map + worker/task lists
│   │   ├── (auth)/         # Login, Register
│   │   ├── worker/         # Worker dashboard, shifts, earnings
│   │   ├── employer/       # Employer dashboard, create shift, applicants
│   │   ├── search/         # Universal search
│   │   ├── profile/        # Profile, documents, settings, reviews
│   │   ├── notifications/  # Notification center
│   │   ├── pricing/        # Subscription plans
│   │   └── api/            # API route handlers
│   ├── components/
│   │   ├── free-world/     # Map, AvailabilityToggle, WorkerCard, TaskCard
│   │   ├── worker/         # ShiftDetail, ShiftCard, ShiftFeed, TaskFlowCard
│   │   ├── employer/       # CreateShiftForm, ApplicantCard, ShiftManagement
│   │   ├── shared/         # Header, Navigation, ModeSelector, LanguageSwitcher
│   │   ├── ui/             # Button, Card, Badge, Modal, BottomSheet, Input
│   │   ├── auth/           # PhoneInput, CodeInput, SocialButtons
│   │   ├── profile/        # ProfileHeader, StatsGrid, SkillsEditor
│   │   ├── subscription/   # PlanCard, TrialBadge, TrialEndModal
│   │   └── psychology/     # (urgency triggers, social proof)
│   ├── store/
│   │   ├── index.ts        # Main Zustand store (ConnectorStore)
│   │   ├── authStore.ts    # Auth-specific store
│   │   └── systemStore.ts  # System data store
│   ├── hooks/              # useAuth, useTranslation, useTrial, useStateSync
│   ├── lib/
│   │   ├── demo.ts         # DEMO_MODE seed data + isDemoMode()
│   │   ├── utils.ts        # cn(), useLocalStorage, etc.
│   │   ├── db.ts           # Prisma client
│   │   ├── validation.ts   # Zod schemas
│   │   └── rateLimit.ts    # API rate limiting
│   ├── services/           # stripeService, twilioService, escrowService, etc.
│   ├── fsm/                # State machines: job, match, escrow, verification
│   ├── engines/            # pricer, matcher, NLP, ML, risk, orchestrator
│   ├── rules/              # scoring, tiers, penalties, decideNextAction
│   ├── domain/             # entities, events, invariants
│   ├── i18n/translations.ts # 4-language translation map
│   ├── types/index.ts      # All TypeScript interfaces
│   └── styles/globals.css  # Tailwind + custom CSS
└── vercel.json             # Vercel config + cron
```

## Data Flow

```
User Action
  → Zustand store action (src/store/index.ts)
    → [DEMO_MODE?] return seed data from src/lib/demo.ts
    → [LIVE_MODE]  fetch(/api/...) → Next.js API route
      → Prisma query → PostgreSQL (Neon)
      → Response → store update → React re-render
```

## Feature Flags

| Flag | Env Var | Default | Effect |
|------|---------|---------|--------|
| Demo Mode | `NEXT_PUBLIC_DEMO_MODE` | `"0"` | `"1"` = use seed data, skip auth, no API calls |

## User Modes

The app has 3 user modes, toggled via `ModeSelector`:

1. **Free World** — Anonymous map view, browse workers/tasks, quick registration
2. **Worker** — Authenticated worker dashboard, shift feed, earnings, task management
3. **Employer** — Authenticated employer dashboard, create shifts, manage applicants

## Key State Machines (FSM)

- **Job**: DRAFT → OPEN → RESERVING → LOCKED → IN_PROGRESS → AWAITING_VERIFICATION → PAID_OUT → CLOSED
- **Match**: CANDIDATE → OBSERVED → RESERVED → LOCKED → ACTIVE → VERIFIED → SETTLED → ARCHIVED
- **Escrow**: NOT_FUNDED → FUNDED → HOLD → RELEASABLE → RELEASED
