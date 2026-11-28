# Design Document: Guest Actions

## Overview

Add an `activated` trigger and two action kinds, `reshuffleParty` and `restoreActions`. A guest records whether it has used its action in an optional `actionUsed` flag. The store's `useAction(guestId)` marks the guest and runs its action through the effect queue. Party guest cards show the action's icon while it's available, and use it when clicked.

### Key Design Decisions

1. **An action is an effect with its own trigger**: `{ trigger: 'activated', action: { kind: 'reshuffleParty' } }`. Icons, validation and JSON come from the action kind as for any effect, and `admitGuest` already runs only `entrance` effects.

2. **Use is a flag on the guest, not store state**: The scratchpad asks for a guest's state to survive being shuffled into the deck. A flag on the guest moves with it for free, and Restore can clear it with the context's existing `updateGuest`. The activated-abilities spec kept use in the store, which would need new context methods for Restore.

3. **Reset when a party ends**: A party ends in three places: the normal end in `advancePhase`, `applyBan` after a bust, and `acknowledgeShutdown` when there's no ban (an overflow, or a bust with no one to ban). Each already builds the new deck and discard, so each passes them through one helper, `resetActions(guests)`, which clears `actionUsed`. Resetting at the end rather than the start means every guest's action shows as unused during the BUY phase, for a planned view of the deck.

4. **One action per type**: Validation rejects a second `activated` effect, so the store can find a guest's action without an index and a click has one meaning.

5. **Mark used, then run**: The flag is set before the effect is queued, so a bust in the middle can't leave the action reusable, and Reshuffle moves the user with its flag already set.

6. **Nothing else in flight**: An action is unavailable while a choice is pending, as in the activated-abilities design. Otherwise a second chain could start in the middle of the first.

7. **Shuffling through the context**: Action kinds can't reach the store's private `shuffleDeck`, so `EffectContext` gains `shuffle(guests)`, backed by the same Fisher-Yates helper. Tests that stub `Math.random` keep working.

## Architecture

### Modified Files

```
models/guest.model.ts
└── Guest: + actionUsed?: boolean

models/effect-definition.ts
└── Trigger, TRIGGERS: + 'activated'; trigger phrase "when used"

models/effect-context.ts
└── EffectContext: + shuffle(guests): Guest[]

models/action-kinds.ts
├── + reshuffleParty: party + deck shuffled into the deck; icon ↶
└── + restoreActions: clears actionUsed on party guests whose action isn't restoreActions; icon bold A

models/guest-type.ts, models/guest-type-json.ts
└── at most one 'activated' effect per type

models/built-in-guest-types.ts, models/game-setup.ts
└── + GRILLMASTER, ATHLETE, CHEERLEADER and their shop names

stores/game.store.ts
├── EffectContextImpl: + shuffle
├── + guestAction(guest): the type's activated effect, if any
├── + availableActions: computed set of party guest ids whose action is available
├── + useAction(guestId)
├── + resetActions(guests): clears actionUsed
└── party end (advancePhase, applyBan, acknowledgeShutdown without a ban): reset the new deck and discard

components/guest-details.component.*
└── + @Input() actionUsed = false: leaves the action's icon out when true

components/guest-card.component.*, components/phase-content.component.html
├── card: passes guest.actionUsed to GuestDetails, everywhere
└── party list: card as a button when its action is available
```

## Components and Interfaces

### Action kinds (models/action-kinds.ts)

```typescript
const reshuffleParty: ActionKind = {
  kind: 'reshuffleParty',
  dataOnly: true,
  triggers: ['activated'],
  validate: (params, path) => noParams(params, path),
  run: ctx => {
    ctx.setDeck(ctx.shuffle([...ctx.getDeck(), ...ctx.getParty()]));
    ctx.setParty([]);
  },
  icons: (_, trigger) => [{ symbol: '↶', label: `Shuffles the party into the deck ${triggerPhrase(trigger)}` }]
};

const restoreActions: ActionKind = {
  kind: 'restoreActions',
  dataOnly: true,
  triggers: ['activated'],
  validate: (params, path) => noParams(params, path),
  run: ctx => {
    for (const guest of ctx.getParty()) {
      const action = guestAction(guest);
      if (guest.actionUsed && action && action.action.kind !== 'restoreActions') {
        ctx.updateGuest(guest, g => ({ ...g, actionUsed: false }));
      }
    }
  },
  icons: (_, trigger) => [{ symbol: 'A', bold: true, label: `Restores the party's other actions ${triggerPhrase(trigger)}` }]
};
```

`guestAction` belongs in `guest-type-registry.ts` (or next to it) so both the kinds and the store can use it. If importing the registry into `action-kinds.ts` makes a cycle, `restoreActions` reads the type's effects through a small lookup passed in the same way `autoInvite` reaches `admitGuest` today.

### Store (stores/game.store.ts)

```typescript
availableActions: computed(() => {
  const blocked = store.currentPhase() !== GamePhase.PARTY || store.isAwaitingChoice()
    || store.isPartyShutdown() || store.isOverflowShutdown() || store.isVictory();
  if (blocked) return new Set<string>();
  return new Set(store.party().filter(g => !g.actionUsed && guestAction(g)).map(g => g.id));
}),

useAction(guestId: string): void {
  if (!store.availableActions().has(guestId)) return;
  const guest = { ...store.party().find(g => g.id === guestId)!, actionUsed: true };
  patchState(store, { party: store.party().map(g => (g.id === guestId ? guest : g)) });
  resolveEffects(ctx => runEffect(ctx, guest, guestAction(guest)!));
},
```

Ban selection is a pending choice after a bust, so `isAwaitingChoice` and `isPartyShutdown` cover it.

### Party cards (components/*)

The guest card passes `guest.actionUsed` to `GuestDetails`, which leaves the action's icon out of the corner when it's set. That depends only on the guest, so it's the same in the party, the shop, the choice panel and any later view of the deck.

The party list renders each guest's card inside a `<button>` when its id is in `availableActions()`, with `aria-label="{icon label} ({guest name})"` and `(click)="gameStore.useAction(guest.id)"`, styled like the choice panel's card buttons. Otherwise it renders the bare card, as today, so an unused action that's blocked for now (a pending choice, a bust, a win) shows its icon but can't be clicked.

## Data Models

| Field | Type | Default | Set | Cleared |
|---|---|---|---|---|
| `Guest.actionUsed` | `boolean?` | absent (unused) | `useAction` | `restoreActions`; party end (normal, ban, shutdown without a ban) for deck and discard |

## Correctness Properties

### Property 1: Once Per Party

*For any* party with a Reshuffle or Restore guest, after one successful `useAction` for it, further calls for it change nothing for the rest of the party. After the party ends, however it ends, every guest in the deck and discard has its action unused.

**Validates: Requirements 2.3, 3.2, 3.4, 3.5**

### Property 2: Reshuffle Conserves Guests

*For any* deck, party and discard, Reshuffle leaves the discard unchanged, an empty party, and a deck holding exactly the old deck and party guests, each with the same properties and `actionUsed`.

**Validates: Requirements 2.2, 4.1–4.3**

### Property 3: Restore Restores Only Non-Restore Party Actions

*For any* party, deck and discard with random `actionUsed` flags, Restore clears the flag on exactly the party guests whose action isn't Restore, and changes nothing else.

**Validates: Requirements 5.1–5.3**

### Property 4: Unavailable Means No-Op

*For any* state where a guest's action isn't available (wrong phase, not in the party, no action, used, choice pending, bust, overflow, victory), `useAction` leaves all state unchanged.

**Validates: Requirements 3.2, 3.5**

### Property 5: Conservation With Actions

The guest id conservation invariant holds across random operation sequences that include `useAction`.

**Validates: Requirements 2.2, 4.1**

## Error Handling

- `useAction` with an unknown id, or a guest without an action: no-op.
- A second `activated` effect, `activated` on a kind that doesn't list it, or parameters on the new kinds: rejected at registration and in JSON, with the effect's path.

## Testing Strategy

**Library**: fast-check, minimum 100 iterations per property, tagged `// Feature: guest-actions, Property {n}: {title}`.

- Model tests: the trigger phrase, both kinds' icons and validation, one action per type, JSON round-trip; arbitraries include `activated` effects
- Store unit tests: Reshuffle with a non-empty discard; Restore with a Restore guest, a used Reshuffle guest and a deck guest; a reshuffled user re-invited in the same party still used; reset at each kind of party end, including the banned guest and the old discard; unavailable cases
- Guest card and phase content tests: icon shown exactly when unused, including while blocked; card a button only when available; accessible name; clicking uses the action; shop and choice panel cards aren't buttons
- Integration test: buy a Grillmaster, invite it, click it, and check the party is empty and the deck holds the guests
- Update counts that include every shop guest (122 → 134 conservation, 28 → 31 shop types, order lists)
