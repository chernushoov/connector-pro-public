// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — JOB FSM
// DRAFT → OPEN → RESERVING → LOCKED → IN_PROGRESS →
// AWAITING_VERIFICATION → PAID_OUT → CLOSED
// ═══════════════════════════════════════════════════════════════

import { JobState } from '../domain/entities';
import { JobEvent, SideEffect } from '../domain/events';
import { FSMDefinition, createFSMProcessor, TransitionResult } from './types';

// ─── Context for Job FSM ──────────────────────────────────────

export interface JobContext {
  jobId: string;
  employerId: string;
  now: number;
}

// ─── Transition Table ─────────────────────────────────────────

export const jobFsmDefinition: FSMDefinition<JobState, JobEvent, JobContext> = {
  states: Object.values(JobState),
  initialState: JobState.DRAFT,
  terminalStates: [JobState.CLOSED],
  transitions: [
    {
      from: JobState.DRAFT,
      to: JobState.OPEN,
      trigger: 'EMPLOYER_PUBLISH',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'EMPLOYER',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'PUBLISHED',
            payload: { employerId: ctx.employerId },
          },
        },
      ] as SideEffect[]],
    },
    {
      from: JobState.OPEN,
      to: JobState.RESERVING,
      trigger: 'SYSTEM_START_RESERVING',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'RESERVING_STARTED',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },
    {
      from: JobState.RESERVING,
      to: JobState.LOCKED,
      trigger: 'MATCH_LOCKED',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'JOB_LOCKED',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },
    {
      from: JobState.LOCKED,
      to: JobState.IN_PROGRESS,
      trigger: 'SHIFT_STARTED',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'SHIFT_STARTED',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },
    {
      from: JobState.IN_PROGRESS,
      to: JobState.AWAITING_VERIFICATION,
      trigger: 'SHIFT_ENDED',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'AWAITING_VERIFICATION',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },
    {
      from: JobState.AWAITING_VERIFICATION,
      to: JobState.PAID_OUT,
      trigger: 'PAYMENT_RELEASED',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'PAID_OUT',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },
    {
      from: JobState.PAID_OUT,
      to: JobState.CLOSED,
      trigger: 'SYSTEM_CLOSE',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'SYSTEM',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'CLOSED',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },
    // Cancellation from any active state
    {
      from: JobState.OPEN,
      to: JobState.CLOSED,
      trigger: 'EMPLOYER_CANCEL',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'EMPLOYER',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'CANCELLED',
            payload: { employerId: ctx.employerId },
          },
        },
      ] as SideEffect[]],
    },
    {
      from: JobState.RESERVING,
      to: JobState.CLOSED,
      trigger: 'EMPLOYER_CANCEL',
      guards: [() => true],
      effects: [(ctx) => [
        {
          type: 'APPLY_PENALTY',
          subjectType: 'Employer',
          subjectId: ctx.employerId,
          penaltyType: 'MANUAL_CANCEL',
          weight: 10,
          ttlMs: 7 * 24 * 60 * 60 * 1000,
        },
        {
          type: 'APPEND_AUDIT',
          event: {
            actor: 'EMPLOYER',
            entityType: 'Job',
            entityId: ctx.jobId,
            eventType: 'CANCELLED_DURING_RESERVING',
            payload: {},
          },
        },
      ] as SideEffect[]],
    },
  ],
};

// ─── Processor ────────────────────────────────────────────────

export const processJobEvent = createFSMProcessor(jobFsmDefinition);

export function transitionJob(
  currentState: JobState,
  event: JobEvent,
  context: JobContext,
): TransitionResult<JobState> {
  return processJobEvent(currentState, event, context);
}
