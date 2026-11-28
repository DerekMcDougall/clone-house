import { MAX_MONEY, MAX_POPULARITY } from '../app/models/game-state.interface';
import { Guest } from '../app/models/guest.model';

export type Totals = { popularity: number; money: number };

const NO_BONUS: Totals = { popularity: 0, money: 0 };

// The default maximums, the floor at 0 and the money penalty: popularity is capped, then
// loses 7 per point of money below 0, then is floored
export const settleModel = ({ popularity, money }: Totals): Totals => ({
  popularity: Math.max(0, Math.min(MAX_POPULARITY, Math.max(0, popularity)) - Math.max(0, -money) * 7),
  money: Math.min(MAX_MONEY, Math.max(0, money))
});

/**
 * What scoring `party` from `start` should give, worked out by hand: the scoring order, with
 * the totals settled after each step. `group` and `own` are the party's total group and own
 * bonuses.
 */
export function expectedScore(
  start: Totals,
  party: readonly Guest[],
  { group = NO_BONUS, own = NO_BONUS }: { group?: Totals; own?: Totals } = {}
): Totals {
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const popularity = party.map(g => g.properties.popularityValue);
  const money = party.map(g => g.properties.moneyValue);

  let totals = start;
  const step = (p: number, m: number) => { totals = settleModel({ popularity: totals.popularity + p, money: totals.money + m }); };
  step(sum(popularity.filter(v => v > 0)), 0);  // 1. guests' popularity gained
  step(sum(popularity.filter(v => v < 0)), 0);  // 2. guests' popularity lost
  step(0, sum(money.filter(v => v > 0)));       // 3. guests' money gained
  step(0, group.money);                         // 4. group money bonuses
  step(0, own.money);                           // 5. own money bonuses
  step(0, sum(money.filter(v => v < 0)));       // 6. guests' money lost
  step(group.popularity, 0);                    // 7. group popularity bonuses
  step(own.popularity, 0);                      // 8. own popularity bonuses
  return totals;
}
