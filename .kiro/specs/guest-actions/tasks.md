# Implementation Plan: Guest Actions

## Overview

Add the `activated` trigger, the two action kinds and the guest's `actionUsed` flag, then `useAction` in the store, then the party cards, then the three guest types. Tasks 1–3 don't change play on their own, because no built-in type has an action until task 5.

## Tasks

- [x] 1. Defining actions
  - [x] 1.1 Add `'activated'` to `Trigger`, `TRIGGERS` and the trigger phrases ("when used"); add `actionUsed?` to `Guest`
    - _Requirements: 1.1, 2.1_
  - [x] 1.2 Add `shuffle` to `EffectContext` and `EffectContextImpl`, sharing the store's Fisher-Yates helper
    - _Requirements: 4.1_
  - [x] 1.3 Add the `reshuffleParty` and `restoreActions` kinds with their icons and no parameters, and `guestTypeAction(type)` in the registry
    - _Requirements: 1.2, 4.1–4.3, 4.5, 5.1–5.4_
  - [x] 1.4 Reject more than one `activated` effect per type, in `validateGuestType` and the JSON check
    - _Requirements: 1.3_
  - [x] 1.5 Model tests: trigger phrase, icons, validation, one action per type, JSON round-trip; add `activated` effects to the guest type arbitraries; property tests 2 and 3
    - _Requirements: 1.1–1.4, 4.1–4.3, 5.1–5.3_

- [x] 2. Using actions
  - [x] 2.1 Add `availableActions` and `useAction` to the store: mark used, then resolve through the effect queue
    - _Requirements: 3.1–3.5_
  - [x] 2.2 Add `resetActions` and apply it to the new deck and discard at each party end: normal end, `applyBan`, `acknowledgeShutdown` without a ban
    - _Requirements: 2.3_
  - [x] 2.3 Store tests with test-only types: Reshuffle with a discard, Restore across party, deck and discard, a reshuffled user re-invited still used, reset at each kind of party end, each unavailable case; property tests 1, 4 and 5
    - _Requirements: 2.2–2.4, 3.1–3.5, 4.1–4.4, 5.1–5.3_

- [x] 3. Checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 4. Party cards
  - [x] 4.1 Add `actionUsed` to `GuestDetails` and pass it from every guest card; in the party list, render a card as a button with the accessible name when its action is available
    - _Requirements: 6.1–6.5_
  - [x] 4.2 Card and phase content tests: icon exactly when unused (including while blocked), button only when available, accessible name, click uses the action, shop and choice panel cards not buttons
    - _Requirements: 6.1–6.5_

- [x] 5. New guest types
  - [x] 5.1 Add `GRILLMASTER`, `ATHLETE` and `CHEERLEADER` to `BuiltInGuestType`, `BUILT_IN_GUEST_TYPES` and the default shop with their names
    - _Requirements: 7.1–7.4_
  - [x] 5.2 Update counts that include every shop guest (122 → 134 conservation, 28 → 31 shop types, order lists)
    - _Requirements: 7.4_
  - [x] 5.3 Integration test: buy a Grillmaster, invite it, click it, and check the party is empty and its guests are in the deck
    - _Requirements: 4.1, 6.1, 7.1_
  - [x] 5.4 Update `product.md` and clear Guest actions from the scratchpad
    - _Requirements: 1.1, 2.3, 4.1, 5.1, 6.1, 7.1–7.4_

- [x] 6. Final checkpoint — Ensure all tests pass and `ng build` succeeds; in the app, use a Grillmaster's Reshuffle and a Cheerleader's Restore
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Replaces the unbuilt activated-abilities spec, which is deleted
- Tasks 2.3 and 4.2 use test-only types, so the store and cards are tested apart from the new guests

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3", "1.4"] },
    { "id": 2, "tasks": ["1.5", "2.1", "2.2"] },
    { "id": 3, "tasks": ["2.3", "4.1"] },
    { "id": 4, "tasks": ["4.2", "5.1"] },
    { "id": 5, "tasks": ["5.2", "5.3", "5.4"] }
  ]
}
```
