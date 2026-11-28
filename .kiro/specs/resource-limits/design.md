# Design Document: Resource Limits

## Overview

Add `maxPopularity` and `maxMoney` to the store's state, pass them to `settle`, and have `settle` cap popularity and money as well as flooring them. Settle every write of popularity or money. Score a party in eight settled steps. Show the maximums in the status pane.

### Key Design Decisions

1. **Maximums in state, not constants**: The trouble limit (`baseTroubleLimit`) and house size (`houseCapacity`) already live in state, set by `initializeGame`. The maximums go beside them. A later feature can set them from the game setup or change them during a game without touching scoring.

2. **One place to cap, used by every write**: `settle` caps, and its placement before the money penalty gives the "no credit" rule. The store's `settleTotals` settles against the game's maximums, and every write of popularity or money goes through it: each scoring step, the effect queue's commit after each effect, and both purchases. Only scoring raises the totals today, but effects will, and they're capped at once when they do.

3. **Scoring as a list of steps**: `advancePhase` builds the eight steps as a list of `{ popularity, money }` changes and folds them through `settleTotals`. The order reads directly from the list, so changing it later means reordering lines.

4. **Bonuses worked out up front**: Each kind of bonus (group, own) is run once on a scratch context starting from 0 popularity and 0 money, and the totals it ends with are its popularity and money amounts. This splits any bonus effect into its two resources without the store knowing about `scoreBonus`'s parameters. It relies on bonuses being worked out from the party rather than from the current totals, which is true of `scoreBonus`. `scoreOwnBonuses` and `scoreGroupBonuses` still take the guests being scored, for early scoring later.

5. **Each step's total is settled, not each guest**: Within a step, amounts are summed and then settled, so party order doesn't matter.

## Architecture

### Modified Files

```
stores/game.store.ts
├── GameStoreState, initialState, initializeGame: + maxPopularity, maxMoney from MAX_POPULARITY, MAX_MONEY
├── settle(popularity, money, limits): cap, then penalty, then floor
├── + guestAmounts(guests): popularity and money gained and lost, apart
├── settleTotals: settle against the store's maximums; used by advancePhase, runQueue's
│   commit, purchaseGuest and purchaseExpansion
└── advancePhase: the eight scoring steps

models/game-state.interface.ts
└── + MAX_POPULARITY (65), MAX_MONEY (30): the default maximums

models/guest-type.ts, models/guest-type-json.ts
└── a cost above MAX_POPULARITY is rejected, since no player could buy that guest

components/status-pane.component.html
└── popularity and money shown as "{value} / {maximum}"

testing/scoring.ts
└── expectedScore: the scoring order worked out by hand, for tests
```

### settle (stores/game.store.ts)

```typescript
import { MAX_MONEY, MAX_POPULARITY } from '../models/game-state.interface';

// Keeps popularity and money between 0 and their maximums. Each point money would go below
// 0 costs MONEY_DEFICIT_PENALTY_RATE popularity instead, taken after popularity is capped,
// so points over the maximum can't absorb the penalty.
const settle = (popularity: number, money: number, max: Resources): Resources => {
  const moneyDeficit = Math.max(0, -money);
  const capped = Math.min(max.popularity, Math.max(0, popularity));
  return {
    popularity: Math.max(0, capped - moneyDeficit * MONEY_DEFICIT_PENALTY_RATE),
    money: Math.min(max.money, Math.max(0, money))
  };
};

// In withMethods: every write of popularity or money goes through this
const settleTotals = (popularity: number, money: number): Resources =>
  settle(popularity, money, { popularity: store.maxPopularity(), money: store.maxMoney() });
```

### Scoring (stores/game.store.ts)

```typescript
const guests = guestAmounts(store.party());
const group = bonuses(ctx => scoreGroupBonuses(ctx, store.party()));
const own = bonuses(ctx => scoreOwnBonuses(ctx, store.party()));
const steps: Resources[] = [
  { popularity: guests.popularityGained, money: 0 },
  { popularity: guests.popularityLost, money: 0 },
  { popularity: 0, money: guests.moneyGained },
  { popularity: 0, money: group.money },
  { popularity: 0, money: own.money },
  { popularity: 0, money: guests.moneyLost },
  { popularity: group.popularity, money: 0 },
  { popularity: own.popularity, money: 0 }
];
patchState(store, steps.reduce(
  (totals, step) => settleTotals(totals.popularity + step.popularity, totals.money + step.money),
  { popularity: store.popularity(), money: store.money() }
));
```

## Correctness Properties

### Property 1: Settled Totals Stay in Range

*For any* party and starting totals within the maximums, after the party is scored popularity is between 0 and `maxPopularity` and money is between 0 and `maxMoney`.

**Validates: Requirements 1.3, 1.6**

### Property 2: Scoring Follows the Scoring Order

*For any* party of plain, bonus and group bonus guests and any starting totals, scoring gives the result of `expectedScore`: the eight steps, worked out by hand, each settled with the cap before the penalty.

**Validates: Requirements 1.3, 1.4, 1.6, 3.1–3.3**

## Testing Strategy

- Store unit tests: popularity and money capped by scoring; the scratchpad example (popularity 5 over, then a money penalty taken from 65); money over 30 dropped; a cap in an early step not credited to a later one; the maximums set by `initializeGame` and `resetGame`
- Store unit tests with test-only entrance effects: capped at once, a later effect taking from the cap, money below 0 costing popularity
- Store unit tests for the order: gains capped before losses; bonus money covering guests' money losses; group money after guests' money gains and before own money; popularity bonuses after the money penalty; group popularity before own popularity
- `expectedScore` in `testing/scoring.ts`, shared by the scoring property tests; widen their starting totals and parties so some runs go over a maximum or into the penalty
- Check existing tests whose totals go above 65 or 30 and adjust them where the cap now applies
- Status pane unit tests: `x / 65` and `y / 30` in both phases
- Guest type tests: a cost of 65 accepted and 66 rejected, from JSON and from code (a rule in `arbInvalidGuestTypeDefinition`)
