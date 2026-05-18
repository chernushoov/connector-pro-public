# API_CONTRACT_WEB.md — Connector Web API Endpoints

All endpoints are Next.js API routes under `src/app/api/`.
Auth: JWT Bearer token via `Authorization` header (from `connector-auth-token` localStorage).

---

## Auth

| Method | Path | Body | Response | Notes |
|--------|------|------|----------|-------|
| POST | `/api/auth/send-code` | `{ phone: string }` | `{ success: true }` | Sends OTP via Twilio Verify |
| POST | `/api/auth/verify` | `{ phone: string, code: string }` | `{ token: string, user: {...} }` | Returns JWT + user profile |

## Jobs / Tasks

| Method | Path | Params/Body | Response | Notes |
|--------|------|-------------|----------|-------|
| GET | `/api/jobs/open` | `?limit=20&skills=X&minRate=N&today=true&instant=true&query=Q` | `{ shifts: ShiftPosting[] }` | Public — browse open jobs |
| GET | `/api/jobs/[id]` | — | `{ job: Job }` | Single job detail |

## Workers

| Method | Path | Params | Response | Notes |
|--------|------|--------|----------|-------|
| GET | `/api/workers/nearby` | `?lat=N&lng=N&limit=50` | `{ workers: QuickProfile[] }` | Public — nearby available workers |
| GET | `/api/workers/search` | `?query=Q&skills=X&city=C` | `{ workers: QuickProfile[] }` | Search workers |

## Worker (Authenticated)

| Method | Path | Body | Response | Notes |
|--------|------|------|----------|-------|
| GET | `/api/worker/me` | — | `{ worker: WorkerProfile }` | Current worker profile |
| GET | `/api/worker/stats` | — | `{ stats: {...} }` | Earnings, completed shifts, etc. |
| GET | `/api/worker/matches` | `?status=all\|upcoming` | `{ tasks: Match[] }` | Worker's task matches |
| GET | `/api/worker/stripe-connect` | — | `{ url: string }` | Stripe Connect onboarding URL |

## Employer (Authenticated)

| Method | Path | Body | Response | Notes |
|--------|------|------|----------|-------|
| GET | `/api/employer/jobs` | — | `{ jobs: Job[] }` | Employer's posted jobs |
| POST | `/api/employer/jobs` | `{ title, description, locationLat, locationLng, address, startAt, endAt, payRate, requirements }` | `{ job: Job }` | Create new job |
| PATCH | `/api/employer/jobs/[id]` | `{ title?, description?, startAt?, payRate?, address?, requirements? }` | `{ job: Job }` | Update job |
| DELETE | `/api/employer/jobs/[id]` | — | `{ success: true }` | Delete job |
| GET | `/api/employer/applicants` | `?jobId=X` | `{ applications: Match[] }` | Applicants for a job |
| PATCH | `/api/employer/applicants/[id]` | `{ action: "approve" \| "reject" }` | `{ match: Match }` | Approve/reject applicant |
| GET | `/api/employer/stats` | — | `{ stats: {...} }` | Employer statistics |

## Match

| Method | Path | Body | Response | Notes |
|--------|------|------|----------|-------|
| PATCH | `/api/match/[id]` | `{ event: "WORKER_ACCEPT", message?: string }` | `{ match: Match }` | Worker applies to shift |
| POST | `/api/match/[id]` | `{ action: "DECLINE" }` | `{ success: true }` | Cancel application |

## Payments

| Method | Path | Body | Response | Notes |
|--------|------|------|----------|-------|
| POST | `/api/payments/create-hold` | `{ matchId, amount }` | `{ escrow: Escrow }` | Create Stripe hold |
| POST | `/api/payments/capture` | `{ escrowId }` | `{ escrow: Escrow }` | Capture payment |
| POST | `/api/payments/refund` | `{ escrowId }` | `{ escrow: Escrow }` | Refund payment |
| POST | `/api/payments/webhook` | Stripe webhook body | — | Stripe event handler |

## Notifications

| Method | Path | Body | Response | Notes |
|--------|------|------|----------|-------|
| GET | `/api/notifications` | — | `{ notifications: Notification[] }` | User's notifications |
| PATCH | `/api/notifications/[id]` | `{ read: true }` | `{ notification }` | Mark read |
| POST | `/api/notifications/register-token` | `{ token: string }` | `{ success: true }` | Register FCM device token |

## Admin

| Method | Path | Params | Response | Notes |
|--------|------|--------|----------|-------|
| GET | `/api/admin/dashboard` | — | `{ stats: {...} }` | Admin dashboard stats |
| GET | `/api/admin/users` | — | `{ users: User[] }` | User management |
| GET | `/api/admin/matches` | — | `{ matches: Match[] }` | Match oversight |
| GET | `/api/admin/disputes` | — | `{ disputes: [...] }` | Dispute management |

## System

| Method | Path | Notes |
|--------|------|-------|
| GET | `/api/system/tick` | Cron (daily) — runs FSM timers, cleanup |

## Other

| Method | Path | Body | Response |
|--------|------|------|----------|
| GET | `/api/reviews` | `?targetId=X` | `{ reviews: Review[] }` |
| GET | `/api/documents` | — | `{ documents: Document[] }` |
