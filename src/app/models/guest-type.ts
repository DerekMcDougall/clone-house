import { findActionKind } from './action-kinds';
import type { EffectContext } from './effect-context';
import { EffectDefinition, Trigger, TRIGGERS } from './effect-definition';
import { MAX_POPULARITY } from './game-state.interface';
import type { Guest, GuestProperties } from './guest.model';

// The function behind a custom action. `guest` is the guest whose effect this is, as it was
// when the effect was enqueued; use ctx.updateGuest(guest, ...) to change it in the party.
export type EffectHandler = (ctx: EffectContext, guest: Guest) => void;

// What a guest of one type is. Which guests are in a game is up to the game setup
// (game-setup.ts), not the type.
export interface GuestTypeDefinition {
  id: string;
  label: string;
  // Popularity to buy one from the shop; null when the type is never sold.
  cost: number | null;
  properties: GuestProperties;
  // What guests of this type do, and when. Run, and shown on cards, in this order.
  effects?: readonly EffectDefinition[];
}

export const PROPERTY_KEYS: readonly (keyof GuestProperties)[] =
  ['popularityValue', 'troubleValue', 'moneyValue', 'peaceValue', 'starValue'];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Every problem with a list of effects, each starting with its path (effects[1].action.count).
// With dataOnly, kinds that can't be written in JSON are rejected too.
export function effectProblems(effects: unknown, dataOnly = false): string[] {
  if (!Array.isArray(effects)) return ['effects: expected a list'];

  // A guest is used by clicking it, so a type can have only one action
  const activated = effects.flatMap((e: unknown, i) => (isObject(e) && e['trigger'] === 'activated' ? [i] : []));
  const tooManyActions = activated.slice(1).map(i => `effects[${i}].trigger: a guest type can have at most one "activated" effect`);

  return [...tooManyActions, ...effects.flatMap((effect: unknown, i): string[] => {
    const path = `effects[${i}]`;
    if (!isObject(effect)) return [`${path}: expected an object`];

    const problems = Object.keys(effect)
      .filter(key => key !== 'trigger' && key !== 'action')
      .map(key => `${path}.${key}: unknown field`);

    const trigger = effect['trigger'];
    if (!TRIGGERS.includes(trigger as never)) {
      problems.push(`${path}.trigger: expected one of ${TRIGGERS.join(', ')}`);
    }

    // Without a valid trigger there's nothing to check the kind against
    const validTrigger = TRIGGERS.includes(trigger as never) ? trigger as Trigger : undefined;
    return [...problems, ...actionProblems(effect['action'], `${path}.action`, dataOnly, validTrigger)];
  })];
}

// Every problem with one action, checked by its kind. Actions nested inside it are checked
// the same way, against the same trigger.
function actionProblems(action: unknown, path: string, dataOnly: boolean, trigger: Trigger | undefined): string[] {
  if (!isObject(action)) return [`${path}: expected an object`];

  const kind = typeof action['kind'] === 'string' ? findActionKind(action['kind']) : undefined;
  if (!kind) return [`${path}.kind: unknown action kind ${JSON.stringify(action['kind'])}`];
  if (dataOnly && !kind.dataOnly) return [`${path}.kind: "${kind.kind}" can't be defined in JSON`];
  if (trigger && !kind.triggers.includes(trigger)) {
    return [`${path}.kind: "${kind.kind}" can't be used with trigger "${trigger}"`];
  }

  return kind.validate(action, path, (nested, nestedPath) => actionProblems(nested, nestedPath, dataOnly, trigger));
}

// Throws on the first problem found, naming the type. Effect problems are reported together.
export function validateGuestType(def: GuestTypeDefinition): void {
  const fail = (problem: string): never => {
    throw new Error(`Invalid guest type "${def.id}": ${problem}`);
  };

  if (typeof def.id !== 'string' || def.id === '') fail('id must be a non-empty string');
  if (typeof def.label !== 'string' || def.label === '') fail('label must be a non-empty string');

  if (def.cost !== null && !(Number.isInteger(def.cost) && def.cost >= 0)) {
    fail('cost must be null or a non-negative integer');
  }
  // Popularity can't go above its maximum, so a dearer guest could never be bought
  if (def.cost !== null && def.cost > MAX_POPULARITY) {
    fail(`cost must be at most ${MAX_POPULARITY}, the most popularity a player can hold`);
  }

  for (const key of PROPERTY_KEYS) {
    if (!Number.isInteger(def.properties?.[key])) fail(`properties.${key} must be an integer`);
  }

  if (def.effects !== undefined) {
    const problems = effectProblems(def.effects);
    if (problems.length > 0) fail(problems.join('; '));
  }
}
