import { effectIcons, runEffect } from './action-kinds';
import type { EffectContext, GameEffect } from './effect-context';
import { BUILT_IN_GUEST_TYPES } from './built-in-guest-types';
import { DEFAULT_GAME_SETUP } from './game-setup';
import { GuestIcon, PEACE_ICON, STAR_ICON, TROUBLE_ICON } from './guest-icons';
import type { EffectHandler } from './guest-type';
import { findGuestType, getGuestType } from './guest-type-registry';

export type { EffectContext, GameEffect, EffectHandler, GuestIcon };
export { admitGuest, autoInvite } from './guest-effects';

// A guest type's id. Any registered id is valid, including types registered at runtime;
// see guest-type-registry.ts. BuiltInGuestType lists the game's own types.
export type GuestType = string;

export interface GuestProperties {
  popularityValue: number;
  troubleValue: number;
  moneyValue: number;
  peaceValue: number;
  starValue: number;
}

export interface Guest {
  id: string;
  type: GuestType;
  name: string;
  properties: GuestProperties;
  // Whether the guest has used its action (its type's 'activated' effect) this party. The
  // guest carries it into the deck and discard; it's cleared when the party ends. Absent
  // means unused.
  actionUsed?: boolean;
}

// Shuffles guests in place (Fisher-Yates).
export function shuffleGuests(guests: Guest[]): void {
  for (let i = guests.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [guests[i], guests[j]] = [guests[j], guests[i]];
  }
}

// Stars needed in a single party, at its normal end, to win the game.
export const WINNING_STAR_COUNT = 4;

// The tables below are views of BUILT_IN_GUEST_TYPES and DEFAULT_GAME_SETUP, kept so existing
// code and tests keep working. They don't include types registered at runtime.

/** @deprecated Use getGuestType(id).label or guestTypeLabel(id). */
export const GUEST_TYPE_LABELS: Record<GuestType, string> =
  Object.fromEntries(BUILT_IN_GUEST_TYPES.map(d => [d.id, d.label]));

/** @deprecated Use getGuestType(id).properties. */
export const GUEST_TYPE_DEFAULTS: Record<GuestType, GuestProperties> =
  Object.fromEntries(BUILT_IN_GUEST_TYPES.map(d => [d.id, { ...d.properties }]));

/** @deprecated Use getGuestType(id).cost. */
export const GUEST_TYPE_COSTS: Record<GuestType, number | null> =
  Object.fromEntries(BUILT_IN_GUEST_TYPES.map(d => [d.id, d.cost]));

/** @deprecated Use DEFAULT_GAME_SETUP.shop. */
export const SHOP_GUESTS: readonly { type: GuestType; name: string }[] =
  DEFAULT_GAME_SETUP.shop.flatMap(e => e.names.map(name => ({ type: e.type, name })));

/** @deprecated Use DEFAULT_GAME_SETUP.startingDeck. */
export const INITIAL_GUESTS: readonly { type: GuestType; name: string }[] = DEFAULT_GAME_SETUP.startingDeck;

const builtInEntranceEffects = BUILT_IN_GUEST_TYPES
  .map(d => ({ id: d.id, effects: (d.effects ?? []).filter(e => e.trigger === 'entrance') }))
  .filter(d => d.effects.length > 0);

/** @deprecated Use getGuestType(id).effects. Runs every entrance effect directly, in order. */
export const GUEST_TYPE_ENTRANCE_EFFECTS: Partial<Record<GuestType, EffectHandler>> =
  Object.fromEntries(builtInEntranceEffects.map(({ id, effects }) => [
    id,
    (ctx: EffectContext, guest: Guest) => effects.forEach(e => runEffect(ctx, guest, e))
  ]));

/** @deprecated Use getGuestDetails(), or effectIcons(getGuestType(id).effects). */
export const GUEST_TYPE_ENTRANCE_ICONS: Partial<Record<GuestType, readonly GuestIcon[]>> =
  Object.fromEntries(builtInEntranceEffects.map(({ id, effects }) => [id, effectIcons(effects)]));

export type GuestIdSource = () => string;

// Yields g1, g2, g3, ... A game uses one source so every guest's id is unique.
export function createGuestIdSource(): GuestIdSource {
  let next = 1;
  return () => `g${next++}`;
}

export function createGuest(type: GuestType, name: string, nextId: GuestIdSource): Guest {
  return { id: nextId(), type, name, properties: { ...getGuestType(type).properties } };
}

// What a guest card shows: popularity and money are null when zero, icons run left to right.
export interface GuestDetails {
  popularity: number | null;
  money: number | null;
  icons: GuestIcon[];
}

// Works out what a card shows for a guest of the given type with the given properties.
// Icons: each effect's icons, in effect order, then one per point of peace, trouble and star.
// A used action's icons are left out, so the icon shows only while the action is unused.
export function getGuestDetails(type: GuestType, properties: GuestProperties, actionUsed = false): GuestDetails {
  const repeat = (icon: GuestIcon, count: number): GuestIcon[] =>
    Array.from({ length: Math.max(0, count) }, () => icon);

  return {
    popularity: properties.popularityValue === 0 ? null : properties.popularityValue,
    money: properties.moneyValue === 0 ? null : properties.moneyValue,
    icons: [
      ...effectIcons((findGuestType(type)?.effects ?? []).filter(e => !(actionUsed && e.trigger === 'activated'))),
      ...repeat(PEACE_ICON, properties.peaceValue),
      ...repeat(TROUBLE_ICON, properties.troubleValue),
      ...repeat(STAR_ICON, properties.starValue)
    ]
  };
}

// Formats money with a dollar sign, putting any minus sign first: 3 -> "$3", -3 -> "-$3".
export function formatMoney(value: number): string {
  return value < 0 ? `-$${-value}` : `$${value}`;
}
