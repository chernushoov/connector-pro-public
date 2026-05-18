-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "WorkerStatus" AS ENUM ('IDLE', 'RESERVED', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "BillingStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "TrustTier" AS ENUM ('BRONZE', 'SILVER', 'GOLD', 'PLATINUM');

-- CreateEnum
CREATE TYPE "MatchState" AS ENUM ('CANDIDATE', 'OBSERVED', 'RESERVED', 'LOCKED', 'ACTIVE', 'VERIFIED', 'SETTLED', 'ARCHIVED', 'FAILED');

-- CreateEnum
CREATE TYPE "JobState" AS ENUM ('DRAFT', 'OPEN', 'RESERVING', 'LOCKED', 'IN_PROGRESS', 'AWAITING_VERIFICATION', 'PAID_OUT', 'CLOSED');

-- CreateEnum
CREATE TYPE "EscrowState" AS ENUM ('NOT_FUNDED', 'FUNDED', 'HOLD', 'RELEASABLE', 'RELEASED', 'DISPUTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "VerificationState" AS ENUM ('NONE', 'PENDING', 'PARTIAL', 'CONFIRMED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PenaltyType" AS ENUM ('SILENCE_AUTO_DECLINE', 'MANUAL_CANCEL', 'LATE_RESPONSE', 'NO_SHOW', 'EMPLOYER_UNFUNDED_LOCK', 'VERIFICATION_FAILED', 'DISPUTE_LOST');

-- CreateEnum
CREATE TYPE "SubjectType" AS ENUM ('WORKER', 'EMPLOYER');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('SYSTEM', 'WORKER', 'EMPLOYER');

-- CreateEnum
CREATE TYPE "NotificationTone" AS ENUM ('ORDER', 'WARNING', 'CONSEQUENCE', 'CONFIRM');

-- CreateTable
CREATE TABLE "Worker" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "skills" TEXT[],
    "city" TEXT NOT NULL,
    "status" "WorkerStatus" NOT NULL DEFAULT 'IDLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "stripeAccountId" TEXT,
    "stripeOnboarded" BOOLEAN NOT NULL DEFAULT false,
    "reliabilityScore" DOUBLE PRECISION NOT NULL DEFAULT 70,
    "latencyScore" DOUBLE PRECISION NOT NULL DEFAULT 70,
    "silenceRatio" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "conflictHistoryScore" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "paymentFrictionScore" DOUBLE PRECISION NOT NULL DEFAULT 80,
    "trustTier" "TrustTier" NOT NULL DEFAULT 'BRONZE',

    CONSTRAINT "Worker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employer" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "contactPhone" TEXT,
    "billingStatus" "BillingStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reliabilityScore" DOUBLE PRECISION NOT NULL DEFAULT 80,
    "latencyScore" DOUBLE PRECISION NOT NULL DEFAULT 75,
    "silenceRatio" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "conflictHistoryScore" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "paymentFrictionScore" DOUBLE PRECISION NOT NULL DEFAULT 80,
    "trustTier" "TrustTier" NOT NULL DEFAULT 'SILVER',
    "stripeCustomerId" TEXT,
    "stripeAccountId" TEXT,

    CONSTRAINT "Employer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "locationLat" DOUBLE PRECISION NOT NULL,
    "locationLng" DOUBLE PRECISION NOT NULL,
    "address" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "payRate" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ILS',
    "requirements" TEXT[],
    "state" "JobState" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "employerId" TEXT NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Match" (
    "id" TEXT NOT NULL,
    "state" "MatchState" NOT NULL DEFAULT 'CANDIDATE',
    "reservedUntil" TIMESTAMP(3),
    "lockExpiresAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "jobId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "employerId" TEXT NOT NULL,

    CONSTRAINT "Match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Escrow" (
    "id" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'ILS',
    "state" "EscrowState" NOT NULL DEFAULT 'NOT_FUNDED',
    "holdReason" TEXT,
    "fundedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "stripePaymentIntentId" TEXT,
    "stripeTransferId" TEXT,
    "jobId" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,

    CONSTRAINT "Escrow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Verification" (
    "id" TEXT NOT NULL,
    "state" "VerificationState" NOT NULL DEFAULT 'NONE',
    "deadline" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "signals" JSONB NOT NULL DEFAULT '[]',
    "matchId" TEXT NOT NULL,

    CONSTRAINT "Verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Penalty" (
    "id" TEXT NOT NULL,
    "subjectType" "SubjectType" NOT NULL,
    "type" "PenaltyType" NOT NULL,
    "weight" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "workerId" TEXT,
    "employerId" TEXT,
    "matchId" TEXT,

    CONSTRAINT "Penalty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" "ActorType" NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "matchId" TEXT,
    "workerId" TEXT,
    "employerId" TEXT,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "recipientType" "SubjectType" NOT NULL,
    "recipientId" TEXT NOT NULL,
    "tone" "NotificationTone" NOT NULL,
    "message" TEXT NOT NULL,
    "matchId" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemTimer" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "timerType" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "fired" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemTimer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "code" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT,
    "userType" "SubjectType",
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userType" "SubjectType" NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Worker_phone_key" ON "Worker"("phone");

-- CreateIndex
CREATE INDEX "Worker_city_idx" ON "Worker"("city");

-- CreateIndex
CREATE INDEX "Worker_trustTier_idx" ON "Worker"("trustTier");

-- CreateIndex
CREATE INDEX "Worker_status_idx" ON "Worker"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Employer_phone_key" ON "Employer"("phone");

-- CreateIndex
CREATE INDEX "Employer_billingStatus_idx" ON "Employer"("billingStatus");

-- CreateIndex
CREATE INDEX "Job_state_idx" ON "Job"("state");

-- CreateIndex
CREATE INDEX "Job_employerId_idx" ON "Job"("employerId");

-- CreateIndex
CREATE INDEX "Job_startAt_idx" ON "Job"("startAt");

-- CreateIndex
CREATE INDEX "Match_state_idx" ON "Match"("state");

-- CreateIndex
CREATE INDEX "Match_workerId_state_idx" ON "Match"("workerId", "state");

-- CreateIndex
CREATE INDEX "Match_employerId_state_idx" ON "Match"("employerId", "state");

-- CreateIndex
CREATE INDEX "Match_reservedUntil_idx" ON "Match"("reservedUntil");

-- CreateIndex
CREATE INDEX "Match_lockExpiresAt_idx" ON "Match"("lockExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Match_jobId_workerId_key" ON "Match"("jobId", "workerId");

-- CreateIndex
CREATE UNIQUE INDEX "Escrow_matchId_key" ON "Escrow"("matchId");

-- CreateIndex
CREATE INDEX "Escrow_state_idx" ON "Escrow"("state");

-- CreateIndex
CREATE UNIQUE INDEX "Verification_matchId_key" ON "Verification"("matchId");

-- CreateIndex
CREATE INDEX "Verification_state_idx" ON "Verification"("state");

-- CreateIndex
CREATE INDEX "Verification_deadline_idx" ON "Verification"("deadline");

-- CreateIndex
CREATE INDEX "Penalty_workerId_expiresAt_idx" ON "Penalty"("workerId", "expiresAt");

-- CreateIndex
CREATE INDEX "Penalty_employerId_expiresAt_idx" ON "Penalty"("employerId", "expiresAt");

-- CreateIndex
CREATE INDEX "Penalty_expiresAt_idx" ON "Penalty"("expiresAt");

-- CreateIndex
CREATE INDEX "AuditEvent_matchId_idx" ON "AuditEvent"("matchId");

-- CreateIndex
CREATE INDEX "AuditEvent_workerId_idx" ON "AuditEvent"("workerId");

-- CreateIndex
CREATE INDEX "AuditEvent_employerId_idx" ON "AuditEvent"("employerId");

-- CreateIndex
CREATE INDEX "AuditEvent_entityType_entityId_idx" ON "AuditEvent"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditEvent_eventType_idx" ON "AuditEvent"("eventType");

-- CreateIndex
CREATE INDEX "AuditEvent_timestamp_idx" ON "AuditEvent"("timestamp");

-- CreateIndex
CREATE INDEX "Notification_recipientId_readAt_idx" ON "Notification"("recipientId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_recipientId_createdAt_idx" ON "Notification"("recipientId", "createdAt");

-- CreateIndex
CREATE INDEX "SystemTimer_expiresAt_fired_idx" ON "SystemTimer"("expiresAt", "fired");

-- CreateIndex
CREATE INDEX "SystemTimer_matchId_idx" ON "SystemTimer"("matchId");

-- CreateIndex
CREATE INDEX "AuthSession_phone_code_idx" ON "AuthSession"("phone", "code");

-- CreateIndex
CREATE INDEX "AuthSession_expiresAt_idx" ON "AuthSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceToken_token_key" ON "DeviceToken"("token");

-- CreateIndex
CREATE INDEX "DeviceToken_userId_userType_active_idx" ON "DeviceToken"("userId", "userType", "active");

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "Employer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "Employer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Escrow" ADD CONSTRAINT "Escrow_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Escrow" ADD CONSTRAINT "Escrow_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Verification" ADD CONSTRAINT "Verification_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Penalty" ADD CONSTRAINT "Penalty_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Penalty" ADD CONSTRAINT "Penalty_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "Employer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Penalty" ADD CONSTRAINT "Penalty_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_employerId_fkey" FOREIGN KEY ("employerId") REFERENCES "Employer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
