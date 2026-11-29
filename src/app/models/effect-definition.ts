// When an effect runs. 'entrance': the guest has just joined the party. 'score': the party
// is being scored; the guest's own bonus. 'groupScore': the party is being scored; runs once
// for each type, however many of its guests are in the party. Both scoring triggers are
// worked out from the finished party and applied in the scoring order (see advancePhase).
// 'activated': the player uses the guest's action, once per party; a type has at most one.
export type Trigger = 'entrance' | 'score' | 'groupScore' | 'activated';

export const TRIGGERS: readonly Trigger[] = ['entrance', 'score', 'groupScore', 'activated'];

// What an effect does: the name of a registered action kind (see action-kinds.ts) and
// that kind's parameters.
export interface ActionDefinition {
  kind: string;
  [param: string]: unknown;
}

// One effect of a guest type.
export interface EffectDefinition {
  trigger: Trigger;
  action: ActionDefinition;
}

const TRIGGER_PHRASES: Record<Trigger, string> = {
  entrance: 'on entrance',
  score: 'when scored',
  groupScore: 'once per group when scored',
  activated: 'when used'
};

// How icon labels say when an effect runs, as in "Invites a guest on entrance".
export function triggerPhrase(trigger: Trigger): string {
  return TRIGGER_PHRASES[trigger];
}
