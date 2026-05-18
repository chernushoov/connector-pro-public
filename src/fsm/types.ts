// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — FSM TYPES
// Pure, deterministic: (state, event, context) → result
// No side effects inside FSM. Orchestrator executes effects.
// ═══════════════════════════════════════════════════════════════

import { SideEffect } from '../domain/events';

/**
 * Result of an FSM transition attempt.
 * - If transition is valid: newState + effects to execute
 * - If transition is denied: stays in current state, no effects
 */
export interface TransitionResult<TState extends string> {
  /** Whether the transition was accepted */
  accepted: boolean;
  /** Previous state (before transition) */
  fromState: TState;
  /** New state (after transition, same as fromState if rejected) */
  toState: TState;
  /** Side effects to execute (only if accepted) */
  effects: SideEffect[];
  /** Why the transition was rejected (if rejected) */
  rejectionReason?: string;
}

/**
 * A single transition definition in the transition table.
 */
export interface TransitionDef<TState extends string, TEvent, TContext> {
  from: TState;
  to: TState;
  trigger: TEvent extends { type: infer T } ? T : never;
  /** Guard functions — ALL must return true for transition to proceed */
  guards: Array<(ctx: TContext, event: TEvent) => boolean>;
  /** Side effects to produce when transition succeeds */
  effects: Array<(ctx: TContext, event: TEvent) => SideEffect[]>;
}

/**
 * Generic FSM definition.
 */
export interface FSMDefinition<TState extends string, TEvent, TContext> {
  /** All possible states */
  states: TState[];
  /** Initial state */
  initialState: TState;
  /** Terminal states (no transitions out) */
  terminalStates: TState[];
  /** Transition table */
  transitions: TransitionDef<TState, TEvent, TContext>[];
}

/**
 * The FSM processor function signature.
 * Pure function: takes current state + event + context, returns result.
 */
export type FSMProcessor<TState extends string, TEvent, TContext> = (
  currentState: TState,
  event: TEvent,
  context: TContext,
) => TransitionResult<TState>;

/**
 * Creates a processor from an FSM definition.
 */
export function createFSMProcessor<TState extends string, TEvent extends { type: string }, TContext>(
  definition: FSMDefinition<TState, TEvent, TContext>,
): FSMProcessor<TState, TEvent, TContext> {
  return (currentState: TState, event: TEvent, context: TContext): TransitionResult<TState> => {
    // Terminal state — no transitions allowed
    if (definition.terminalStates.includes(currentState)) {
      return {
        accepted: false,
        fromState: currentState,
        toState: currentState,
        effects: [],
        rejectionReason: `State ${currentState} is terminal`,
      };
    }

    // Find matching transition
    const transition = definition.transitions.find(
      t => t.from === currentState && t.trigger === event.type,
    );

    if (!transition) {
      return {
        accepted: false,
        fromState: currentState,
        toState: currentState,
        effects: [],
        rejectionReason: `No transition from ${currentState} on ${event.type}`,
      };
    }

    // Check all guards
    for (const guard of transition.guards) {
      if (!guard(context, event)) {
        return {
          accepted: false,
          fromState: currentState,
          toState: currentState,
          effects: [],
          rejectionReason: `Guard failed for ${currentState} → ${transition.to} on ${event.type}`,
        };
      }
    }

    // Transition accepted — collect effects
    const effects: SideEffect[] = [];
    for (const effectFn of transition.effects) {
      effects.push(...effectFn(context, event));
    }

    return {
      accepted: true,
      fromState: currentState,
      toState: transition.to,
      effects,
    };
  };
}
