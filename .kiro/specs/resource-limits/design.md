# Design Document: Resource Limits

## Overview

Add `maxPopularity` and `maxMoney` to the store's state, pass them to `settle`, and have `settle` cap popularity and money as well as flooring them. Show the maximums in the status pane.

### Key Design Decisions

1. **Maximums in state, not constants**: The trouble limit (`baseTroubleLimit`) and house size (`houseCapacity`) already live in state, set by `initializeGame`. The maximums go beside them. A later feature can set them from the game setup or change them during a game without touching scoring.

2. **One place to cap, used by every write**: `settle` caps, and its placement before the money penalty gives the "no credit" rule. The store's `settleTotals` settles against the game's maximums, and every write of popularity or money goes through it: each scoring step, the effect queue's commit after each effect, and both purchases. Only scoring raises the totals today, but effects will, and they're capped at once when they do.

3. **The cap is applied to the step's total**: Within a step, guests' amounts are summed and then settled, as the floor is today. Capping after each guest instead would make the result depend on party order, and would treat the cap differently from the floor.

## Architecture

### Modified Files

```
stores/game.store.ts
├── GameStoreState, initialState, initializeGame: + maxPopularity: 65, maxMoney: 30
├── settle(popularity, money, limits): cap, then penalty, then floor
└── settleTotals: settle against the store's maximums; used by advancePhase, runQueue's
    commit, purchaseGuest and purchaseExpansion

components/status-pane.component.html
└── popularity and money shown as "{value} / {maximum}"
```

### settle (stores/game.store.ts)

```typescript
const DEFAULT_MAX_POPULARITY = 65;
const DEFAULT_MAX_MONEY = 30;

// Keeps popularity and money between 0 and their maximums. Each point money would go below
// 0 costs MONEY_DEFICIT_PENALTY_RATE popularity instead, taken after popularity is capped,
// so points over the maximum can't absorb the penalty.
const settle = (popularity: number, money: number, max: { popularity: number; money: number }) => {
  const moneyDeficit = Math.max(0, -money);
  const capped = Math.min(max.popularity, Math.max(0, popularity));
  return {
    popularity: Math.max(0, capped - moneyDeficit * MONEY_DEFICIT_PENALTY_RATE),
    money: Math.min(max.money, Math.max(0, money))
  };
};
```

```typescript
// In withMethods: every write of popularity or money goes through this
const settleTotals = (popularity: number, money: number): Resources =>
  settle(popularity, money, { popularity: store.maxPopularity(), money: store.maxMoney() });
```

## Correctness Properties

### Property 1: Settled Totals Stay in Range

*For any* party and starting totals within the maximums, after the party is scored popularity is between 0 and `maxPopularity` and money is between 0 and `maxMoney`.

**Validates: Requirements 1.3, 1.6**

### Property 2: Scoring Matches the Capped Settle

*For any* party of plain and bonus guests and any starting totals, scoring gives the result of the three-step model with `settle` capping before the penalty, and the same result as before when no step goes over a maximum.

**Validates: Requirements 1.3, 1.4, 1.6, 1.7**

## Testing Strategy

- Store unit tests: popularity and money capped by normal scoring; the scratchpad example (popularity 5 over, then a money penalty taken from 65); money over 30 dropped; a cap in step 1 not credited to step 2; the maximums set by `initializeGame` and `resetGame`
- Store unit tests with test-only entrance effects: capped at once, a later effect taking from the cap, money below 0 costing popularity
- Update the existing `settle` model in `game.store.scoring.spec.ts` to cap, so the scoring property tests cover the cap; widen their starting totals and party sizes so some runs go over
- Check existing tests whose totals go above 65 or 30 and adjust them where the cap now applies
- Status pane unit tests: `x / 65` and `y / 30` in both phases
