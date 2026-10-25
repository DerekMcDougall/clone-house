import { TestBed } from '@angular/core/testing';
import { patchState } from '@ngrx/signals';
import { unprotected } from '@ngrx/signals/testing';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GamePhase } from '../models';
import { Guest, GuestProperties, GuestType } from '../models/guest.model';
import { resetGuestTypesForTesting } from '../models/guest-type-registry';
import { GameStore } from './game.store';
import { customEntrance, registerTestGuestType, testGuest } from '../../testing/guests';
import { expectedScore } from '../../testing/scoring';

const ICON = [{ symbol: '🧪', label: 'Test bonus' }];
const NO_PROPERTIES: GuestProperties = { popularityValue: 0, troubleValue: 0, moneyValue: 0, peaceValue: 0, starValue: 0 };

// Starting money near 0, so the penalty comes up, or near the maximum, so the cap does
const arbStartingMoney = fc.oneof(fc.nat(4), fc.integer({ min: 25, max: 30 }));

/**
 * Scoring with bonuses: guests' amounts and bonuses are applied in the scoring order, with the
 * totals settled after each step.
 *
 * **Validates: scoring-bonuses Requirements 1.4, 3; resource-limits Requirement 3**
 */
describe('GameStore - Scoring Bonuses', () => {
  let store: InstanceType<typeof GameStore>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    store = TestBed.inject(GameStore);
  });

  afterEach(() => {
    store.resetGame();
    resetGuestTypesForTesting();
  });

  // A party in progress, not on the final turn
  const startParty = (party: Guest[], { popularity = 0, money = 0, capacity = 10, deck = [] as Guest[] } = {}): void => {
    store.initializeGame();
    patchState(unprotected(store), {
      currentPhase: GamePhase.PARTY, houseCapacity: capacity, popularity, money, party, deck, discard: []
    });
  };

  // A test type with no properties of its own beyond `properties` and one score bonus
  const bonusType = (id: string, bonus: Record<string, unknown>, properties: Partial<GuestProperties> = {}): GuestType =>
    registerTestGuestType({
      id,
      properties: { ...NO_PROPERTIES, ...properties },
      effects: [{ trigger: 'score', action: { kind: 'scoreBonus', resource: 'popularity', amount: 1, icons: ICON, ...bonus } }]
    });

  it('should add each guest\'s bonus after the party\'s normal amounts', () => {
    const type = bonusType('TEST_FLAT', { amount: 3 }, { popularityValue: 1 });
    startParty([testGuest(type, 'Flat'), testGuest(type, 'Flatter'), testGuest('RICH_PAL', 'Khalil')], { popularity: 4, money: 2 });

    store.advancePhase();

    // 4 + 2 normal + 6 bonus; 2 + 1 money
    expect(store.popularity()).toBe(12);
    expect(store.money()).toBe(3);
    expect(store.currentPhase()).toBe(GamePhase.BUY);
  });

  it('should work out every bonus from the finished party', () => {
    const counter = bonusType('TEST_PER_TROUBLE', { resource: 'money', amount: 2, per: 'trouble' });
    const spaces = bonusType('TEST_PER_SPACE', { per: 'emptySpace' });
    startParty(
      [testGuest(counter, 'Sam'), testGuest('WILD_BUDDY', 'Anthony'), testGuest('HIPPY', 'Bob'), testGuest(spaces, 'Raj')],
      { capacity: 6 }
    );

    store.advancePhase();

    // Normal: Wild Buddy 2 + Hippy 1. Bonuses: 2 money × 1 trouble (peace doesn't count), 1 × 2 empty spaces
    expect(store.popularity()).toBe(5);
    expect(store.money()).toBe(2);
  });

  it('should let bonus money cover guests\' money losses', () => {
    const comedian = registerTestGuestType({ id: 'TEST_COSTLY', properties: { ...NO_PROPERTIES, moneyValue: -1 } });
    const bartender = bonusType('TEST_PAYS', { resource: 'money', amount: 2 });
    startParty([testGuest(comedian, 'Jerry'), testGuest(bartender, 'Sam')], { popularity: 10, money: 0 });

    store.advancePhase();

    // The bonus's 2 money comes before the guest's -1, so there's no penalty
    expect(store.popularity()).toBe(10);
    expect(store.money()).toBe(1);
  });

  it('should settle again after bonuses, so a negative bonus can cost popularity', () => {
    const type = bonusType('TEST_DEBT', { resource: 'money', amount: -2 });
    startParty([testGuest(type, 'Debt')], { popularity: 20, money: 1 });

    store.advancePhase();

    expect(store.money()).toBe(0);
    expect(store.popularity()).toBe(13);
  });

  it('should run no bonuses when the party wins', () => {
    const type = bonusType('TEST_FLAT', { amount: 3 });
    const aliens = ['ET', 'Rocky', 'Olimar', 'Alf'].map(name => testGuest('ALIEN', name));
    startParty([...aliens, testGuest(type, 'Flat')], { popularity: 4 });

    store.advancePhase();

    expect(store.isVictory()).toBe(true);
    expect(store.popularity()).toBe(4);
  });

  it('should run no bonuses when the party busts', () => {
    const type = bonusType('TEST_FLAT', { amount: 3 });
    startParty([testGuest(type, 'Flat'), testGuest('WILD_BUDDY', 'Anthony'), testGuest('WILD_BUDDY', 'Teresa')], {
      popularity: 4, deck: [testGuest('WILD_BUDDY', 'Jodie')]
    });

    store.inviteGuest();
    expect(store.isPartyShutdown()).toBe(true);
    store.acknowledgeShutdown();

    expect(store.popularity()).toBe(4);
  });

  it('should not run score effects when a guest enters the party', () => {
    const type = bonusType('TEST_FLAT', { amount: 3 });
    startParty([], { popularity: 4, deck: [testGuest(type, 'Flat')] });

    store.inviteGuest();

    expect(store.party().map(g => g.name)).toEqual(['Flat']);
    expect(store.popularity()).toBe(4);
  });

  describe('Resource limits', () => {
    it('should start a game with maximums of 65 popularity and 30 money', () => {
      store.initializeGame();
      expect(store.maxPopularity()).toBe(65);
      expect(store.maxMoney()).toBe(30);

      patchState(unprotected(store), { maxPopularity: 10, maxMoney: 5 });
      store.resetGame();
      expect(store.maxPopularity()).toBe(65);
      expect(store.maxMoney()).toBe(30);
    });

    it('should cap popularity and money from normal scoring, dropping what goes over', () => {
      startParty([testGuest('MONKEY', 'Bubbles'), testGuest('GANGSTER', 'Tony')], { popularity: 63, money: 28 });

      store.advancePhase();

      // 63 + 4 popularity and 28 + 4 money
      expect(store.popularity()).toBe(65);
      expect(store.money()).toBe(30);
    });

    it('should take the money penalty from the capped popularity', () => {
      startParty([testGuest('CATERER', 'Wolfgang'), testGuest('MONKEY', 'Bubbles')], { popularity: 62, money: 0 });

      store.advancePhase();

      // 62 + 8 is 5 over, so 65; then 1 money short costs 7
      expect(store.popularity()).toBe(58);
      expect(store.money()).toBe(0);
    });

    it('should not credit popularity over the maximum in one step to a later step', () => {
      const debt = bonusType('TEST_DEBT', { resource: 'money', amount: -1 });
      startParty([testGuest('MONKEY', 'Bubbles'), testGuest(debt, 'Debt')], { popularity: 63, money: 0 });

      store.advancePhase();

      // Guests' popularity: 67 → 65. The money bonus: 1 money short costs 7, taken from 65
      expect(store.popularity()).toBe(58);
    });

    it('should cap own and group bonuses', () => {
      const flat = bonusType('TEST_FLAT', { amount: 10 });
      startParty([testGuest(flat, 'Flat')], { popularity: 60 });
      store.advancePhase();
      expect(store.popularity()).toBe(65);

      const pays = bonusType('TEST_PAYS', { resource: 'money', amount: 5 });
      startParty([testGuest(pays, 'Pays')], { money: 29 });
      store.advancePhase();
      expect(store.money()).toBe(30);

      startParty([testGuest('DANCER', 'Fred'), testGuest('DANCER', 'Carlton')], { popularity: 63 });
      store.advancePhase();
      expect(store.popularity()).toBe(65);
    });

    // Entrance effects that change popularity or money, written in code
    const adjusts = (id: string, popularity: number, money: number): GuestType =>
      registerTestGuestType({
        id,
        effects: customEntrance(ctx => {
          ctx.setPopularity(ctx.getPopularity() + popularity);
          ctx.setMoney(ctx.getMoney() + money);
        })
      });

    it('should cap popularity and money from an entrance effect at once', () => {
      const generous = adjusts('TEST_GENEROUS', 10, 10);
      const costly = adjusts('TEST_COSTLY_ENTRANCE', -5, 0);
      startParty([], { popularity: 60, money: 25, deck: [testGuest(generous, 'Gen'), testGuest(costly, 'Cost')] });

      store.inviteGuest();
      expect(store.popularity()).toBe(65);
      expect(store.money()).toBe(30);

      // Taken from the capped 65, with no credit for the 5 over
      store.inviteGuest();
      expect(store.popularity()).toBe(60);
    });

    it('should turn money an entrance effect takes below 0 into the popularity penalty', () => {
      const taker = adjusts('TEST_TAKER', 0, -2);
      startParty([], { popularity: 20, money: 1, deck: [testGuest(taker, 'Taker')] });

      store.inviteGuest();

      expect(store.money()).toBe(0);
      expect(store.popularity()).toBe(13);
    });
  });

  describe('Scoring order', () => {
    it('should cap guests\' popularity gains before taking their losses', () => {
      startParty([testGuest('MONKEY', 'Bubbles'), testGuest('TICKET_TAKER', 'Stub')], { popularity: 63, money: 0 });

      store.advancePhase();

      // 63 + 4 → 65, then the Ticket Taker's -1
      expect(store.popularity()).toBe(64);
      expect(store.money()).toBe(2);
    });

    it('should add popularity bonuses after the money penalty', () => {
      const type = bonusType('TEST_FLAT', { amount: 5 }, { moneyValue: -1 });
      startParty([testGuest(type, 'Flat')], { popularity: 65, money: 0 });

      store.advancePhase();

      // 1 money short costs 7, taking 65 to 58; then the bonus adds 5
      expect(store.popularity()).toBe(63);
      expect(store.money()).toBe(0);
    });
  });

  describe('Group bonuses', () => {
    // A test type with a group bonus: `amounts` by how many of its guests are in the party
    const groupType = (id: string, amounts: number[], { resource = 'popularity', properties = {} as Partial<GuestProperties> } = {}): GuestType =>
      registerTestGuestType({
        id,
        properties: { ...NO_PROPERTIES, ...properties },
        effects: [{
          trigger: 'groupScore',
          action: { kind: 'scoreBonus', resource, amounts, per: 'guestOfType', guestType: id, icons: ICON }
        }]
      });
    const several = (type: GuestType, n: number) => Array.from({ length: n }, (_, i) => testGuest(type, `${type} ${i}`));

    it('should pay a group bonus once, sized by the group', () => {
      const type = groupType('TEST_GROUP', [1, 4, 9, 16]);
      startParty([testGuest('RICH_PAL', 'Khalil'), ...several(type, 3)], { popularity: 2 });

      store.advancePhase();

      expect(store.popularity()).toBe(11);
      expect(store.money()).toBe(1);
    });

    it('should pay each group type once', () => {
      const a = groupType('TEST_GROUP_A', [1, 4, 9]);
      const b = groupType('TEST_GROUP_B', [10, 20]);
      startParty([...several(a, 2), ...several(b, 1), ...several(a, 1)]);

      store.advancePhase();

      // A: 3 guests → 9; B: 1 guest → 10
      expect(store.popularity()).toBe(19);
    });

    it('should add group bonuses after own bonuses', () => {
      const group = groupType('TEST_GROUP', [5]);
      const own = bonusType('TEST_OWN', { amount: 2 });
      startParty([testGuest(group, 'G'), testGuest(own, 'O'), testGuest(own, 'P')]);

      store.advancePhase();

      expect(store.popularity()).toBe(9);
    });

    it('should apply group money bonuses before own money bonuses', () => {
      const own = bonusType('TEST_PAYS', { resource: 'money', amount: 3 });
      const group = groupType('TEST_GROUP_DEBT', [-1], { resource: 'money' });
      startParty([testGuest(own, 'Pays'), testGuest(group, 'Debt')], { popularity: 10, money: 0 });

      store.advancePhase();

      // Group: money -1 → 0, costing 7 popularity. Then the own bonus adds 3 money.
      expect(store.popularity()).toBe(3);
      expect(store.money()).toBe(3);
    });

    it('should apply group money bonuses after guests\' money gains', () => {
      const group = groupType('TEST_GROUP_DEBT', [-2], { resource: 'money' });
      startParty([testGuest('GANGSTER', 'Tony'), testGuest(group, 'Debt')], { money: 28 });

      store.advancePhase();

      // 28 + 4 → 30, then the group bonus's -2
      expect(store.money()).toBe(28);
    });

    it('should apply group popularity bonuses before own popularity bonuses', () => {
      const own = bonusType('TEST_LOSS', { amount: -3 });
      const group = groupType('TEST_GROUP', [5]);
      startParty([testGuest(own, 'Loss'), testGuest(group, 'G')], { popularity: 63 });

      store.advancePhase();

      // Group: 68 → 65. Then the own bonus takes 3.
      expect(store.popularity()).toBe(62);
    });

    it('should run no group bonuses on a bust, a win or an entrance', () => {
      const type = groupType('TEST_GROUP', [5]);

      startParty([], { popularity: 4, deck: [testGuest(type, 'G')] });
      store.inviteGuest();
      expect(store.popularity()).toBe(4);

      const aliens = ['ET', 'Rocky', 'Olimar', 'Alf'].map(name => testGuest('ALIEN', name));
      startParty([...aliens, testGuest(type, 'G')], { popularity: 4 });
      store.advancePhase();
      expect(store.isVictory()).toBe(true);
      expect(store.popularity()).toBe(4);

      startParty([testGuest(type, 'G'), ...several('WILD_BUDDY', 2)], { popularity: 4, deck: [testGuest('WILD_BUDDY', 'Jodie')] });
      store.inviteGuest();
      expect(store.isPartyShutdown()).toBe(true);
      store.acknowledgeShutdown();
      expect(store.popularity()).toBe(4);
    });

    it('should score in the scoring order, one group bonus per type', () => {
      // Feature: group-scoring-bonuses, Property 2: One Group Bonus per Type
      // Feature: resource-limits, Property 2: Scoring Follows the Scoring Order
      fc.assert(
        fc.property(
          fc.array(fc.nat(7), { minLength: 1, maxLength: 8 }),
          fc.nat(65),
          arbStartingMoney,
          (picks, popularity, money) => {
            resetGuestTypesForTesting();
            const types = [
              groupType('TEST_SQUARES', [1, 4, 9, 16]),
              groupType('TEST_GROUP_MONEY', [2, -3], { resource: 'money' }),
              bonusType('TEST_OWN', { amount: 2 }, { moneyValue: -1 }),
              bonusType('TEST_OWN_DEBT', { resource: 'money', amount: -1 }),
              bonusType('TEST_OWN_LOSS', { amount: -3 }),
              'OLD_FRIEND',
              'RICH_PAL',
              'TICKET_TAKER'
            ];
            const tables: Record<string, { resource: 'popularity' | 'money'; amounts: number[] }> = {
              TEST_SQUARES: { resource: 'popularity', amounts: [1, 4, 9, 16] },
              TEST_GROUP_MONEY: { resource: 'money', amounts: [2, -3] }
            };
            const party = picks.map((p, i) => testGuest(types[p], `Guest ${i}`));
            startParty(party, { popularity, money, capacity: 10 });

            const count = (type: string) => party.filter(g => g.type === type).length;
            const own = { popularity: 2 * count('TEST_OWN') - 3 * count('TEST_OWN_LOSS'), money: -count('TEST_OWN_DEBT') };
            let groupPopularity = 0;
            let groupMoney = 0;
            for (const [type, { resource, amounts }] of Object.entries(tables)) {
              const n = party.filter(g => g.type === type).length;
              const bonus = n === 0 ? 0 : amounts[Math.min(n, amounts.length) - 1];
              if (resource === 'popularity') groupPopularity += bonus;
              else groupMoney += bonus;
            }
            const group = { popularity: groupPopularity, money: groupMoney };
            const expected = expectedScore({ popularity, money }, party, { group, own });

            store.advancePhase();

            expect({ popularity: store.popularity(), money: store.money() }).toEqual(expected);
          }
        ),
        { numRuns: 150 }
      );
    });

    it('should leave the totals alone when a party with group bonus guests busts or wins', () => {
      // Feature: group-scoring-bonuses, Property 4: No Group Bonuses Without Scoring
      fc.assert(
        fc.property(fc.integer({ min: 1, max: 4 }), fc.boolean(), fc.nat(30), fc.nat(5), (n, win, popularity, money) => {
          resetGuestTypesForTesting();
          const group = several(groupType('TEST_GROUP', [1, 4, 9, 16]), n);
          if (win) {
            startParty([...several('ALIEN', 4), ...group], { popularity, money });
            store.advancePhase();
            expect(store.isVictory()).toBe(true);
          } else {
            startParty([...several('WILD_BUDDY', 2), ...group], { popularity, money, deck: [testGuest('WILD_BUDDY', 'Jodie')] });
            store.inviteGuest();
            expect(store.isPartyShutdown()).toBe(true);
            store.acknowledgeShutdown();
          }
          expect(store.popularity()).toBe(popularity);
          expect(store.money()).toBe(money);
        }),
        { numRuns: 100 }
      );
    });
  });

  describe('Dancer', () => {
    const dancers = (n: number) => ['Fred', 'Carlton', 'Elaine', 'Jennifer', 'Extra'].slice(0, n).map(name => testGuest('DANCER', name));

    it('should score 1, 4, 9 or 16 popularity for 1 to 4 Dancers', () => {
      for (const [n, bonus] of [[1, 1], [2, 4], [3, 9], [4, 16]]) {
        startParty(dancers(n), { popularity: 0 });
        store.advancePhase();
        expect(store.popularity()).toBe(bonus);
      }
    });

    it('should score 16 for a fifth Dancer from a custom setup', () => {
      startParty(dancers(5), { popularity: 0 });
      store.advancePhase();
      expect(store.popularity()).toBe(16);
    });

    it('should add the group bonus after other bonus guests\' bonuses', () => {
      // 2 Dancers (4) + an Introvert (1 + 3 empty spaces) + a Mascot with 1 Old Friend (1 + 1) + the Old Friend (1)
      startParty(
        [testGuest('DANCER', 'Fred'), testGuest('INTROVERT', 'Raj'), testGuest('MASCOT', 'Benny'), testGuest('OLD_FRIEND', 'Brian'), testGuest('DANCER', 'Elaine')],
        { popularity: 0, capacity: 8 }
      );
      store.advancePhase();
      expect(store.popularity()).toBe(4 + 4 + 2 + 1);
    });

    it('should score the group bonus for its size wherever the Dancers sit in the party', () => {
      // Feature: group-scoring-bonuses, Property 3: Dancer Group Size
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 4 }),
          fc.array(fc.constantFrom<GuestType>('OLD_FRIEND', 'WILD_BUDDY', 'RICH_PAL', 'HIPPY'), { maxLength: 4 }),
          fc.integer({ min: 0, max: 1000 }),
          (n, others, seed) => {
            const guests = [...dancers(n), ...others.map((t, i) => testGuest(t, `Other ${i}`))];
            // Shuffle with a seeded swap so Dancers land anywhere
            for (let i = guests.length - 1; i > 0; i--) {
              const j = (seed * (i + 7)) % (i + 1);
              [guests[i], guests[j]] = [guests[j], guests[i]];
            }
            startParty(guests, { popularity: 0, money: 10 });
            const normal = guests.reduce((sum, g) => sum + g.properties.popularityValue, 0);

            store.advancePhase();

            expect(store.popularity()).toBe(normal + [1, 4, 9, 16][n - 1]);
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  describe('Bonus guest types', () => {
    // Ends a party of `party` from 10 popularity and 10 money and returns what it earned
    const earned = (party: Guest[], capacity: number) => {
      startParty(party, { popularity: 10, money: 10, capacity });
      store.advancePhase();
      return { popularity: store.popularity() - 10, money: store.money() - 10 };
    };
    const friends = (n: number) => Array.from({ length: n }, (_, i) => testGuest('OLD_FRIEND', `Friend ${i}`));

    it('should give a Comedian 5 popularity only when the house is full', () => {
      // Comedian: -1 money; Old Friends: 1 popularity each
      expect(earned([testGuest('COMEDIAN', 'Jerry'), ...friends(3)], 5)).toEqual({ popularity: 3, money: -1 });
      expect(earned([testGuest('COMEDIAN', 'Jerry'), ...friends(4)], 5)).toEqual({ popularity: 9, money: -1 });
    });

    it('should give a Mascot 1 popularity per Old Friend', () => {
      const party = [testGuest('MASCOT', 'Sparty'), ...friends(3), testGuest('RICH_PAL', 'Khalil')];
      // 1 Mascot + 3 Old Friends + 3 bonus
      expect(earned(party, 6)).toEqual({ popularity: 7, money: 1 });
    });

    it('should give an Introvert 1 popularity per empty space', () => {
      expect(earned([testGuest('INTROVERT', 'Sheldon'), ...friends(1)], 6)).toEqual({ popularity: 6, money: 0 });
    });

    it('should give a Bartender 2 money and a Writer 2 popularity per trouble, before peace', () => {
      const party = [
        testGuest('BARTENDER', 'Sam'), testGuest('WRITER', 'Erin'), testGuest('WILD_BUDDY', 'Anthony'), testGuest('ROCK_STAR', 'Gord'),
        testGuest('HIPPY', 'Bob')
      ];
      // Normal: 1 + 1 + 2 + 3 + 1 popularity, 2 money. 2 trouble (the Hippy's peace doesn't cancel any):
      // Bartender +4 money, Writer +4 popularity
      expect(earned(party, 6)).toEqual({ popularity: 12, money: 6 });
    });

    it('should count spaces from a house expansion', () => {
      store.initializeGame();
      patchState(unprotected(store), { money: 2 });
      expect(store.purchaseExpansion().success).toBe(true);
      expect(store.houseCapacity()).toBe(6);

      const comedianParty = [testGuest('COMEDIAN', 'Jerry'), ...friends(4)];
      patchState(unprotected(store), { currentPhase: GamePhase.PARTY, party: comedianParty, popularity: 0, money: 1 });
      store.advancePhase();
      // 5 guests in a 6-space house: not full, so only the Old Friends' popularity
      expect(store.popularity()).toBe(4);

      patchState(unprotected(store), { currentPhase: GamePhase.PARTY, party: [testGuest('INTROVERT', 'Raj')], popularity: 0 });
      store.advancePhase();
      // 1 + 5 empty spaces
      expect(store.popularity()).toBe(6);
    });
  });

  describe('Properties', () => {
    // Test bonus types covering every count and the houseFull condition
    const registerBonusTypes = (): GuestType[] => [
      bonusType('TEST_FLAT', { amount: 3 }, { moneyValue: -1 }),
      bonusType('TEST_SPACE', { per: 'emptySpace' }, { popularityValue: 1 }),
      bonusType('TEST_TROUBLE', { resource: 'money', amount: 2, per: 'trouble' }, { popularityValue: 1 }),
      bonusType('TEST_FRIENDS', { per: 'guestOfType', guestType: 'OLD_FRIEND' }),
      bonusType('TEST_FULL', { amount: 5, when: 'houseFull' }, { moneyValue: -1 }),
      bonusType('TEST_LOSS', { resource: 'money', amount: -1 })
    ];
    const plainTypes: GuestType[] = ['OLD_FRIEND', 'WILD_BUDDY', 'RICH_PAL', 'CATERER', 'TICKET_TAKER', 'GANGSTER', 'HIPPY'];

    // Each test type's bonus, worked out by hand, for a finished party
    const expectedBonus = (type: GuestType, party: Guest[], capacity: number): { popularity: number; money: number } => {
      const trouble = party.reduce((sum, g) => sum + g.properties.troubleValue, 0);
      switch (type) {
        case 'TEST_FLAT': return { popularity: 3, money: 0 };
        case 'TEST_SPACE': return { popularity: capacity - party.length, money: 0 };
        case 'TEST_TROUBLE': return { popularity: 0, money: 2 * trouble };
        case 'TEST_FRIENDS': return { popularity: party.filter(g => g.type === 'OLD_FRIEND').length, money: 0 };
        case 'TEST_FULL': return { popularity: party.length === capacity ? 5 : 0, money: 0 };
        case 'TEST_LOSS': return { popularity: 0, money: -1 };
        default: return { popularity: 0, money: 0 };
      }
    };

    it('should apply guests\' amounts and every bonus in the scoring order', () => {
      // Feature: scoring-bonuses, Property 2: Scoring Is Normal Amounts Plus Bonuses
      // Feature: resource-limits, Property 2: Scoring Follows the Scoring Order
      fc.assert(
        fc.property(
          fc.array(fc.nat(12), { minLength: 1, maxLength: 7 }),
          fc.nat(2),
          fc.nat(65),
          arbStartingMoney,
          (picks, extraSpace, popularity, money) => {
            resetGuestTypesForTesting();
            const types = [...registerBonusTypes(), ...plainTypes];
            const party = picks.map((p, i) => testGuest(types[p], `Guest ${i}`));
            const capacity = party.length + extraSpace;
            startParty(party, { popularity, money, capacity });

            const bonuses = party.map(g => expectedBonus(g.type, party, capacity));
            const own = {
              popularity: bonuses.reduce((sum, b) => sum + b.popularity, 0),
              money: bonuses.reduce((sum, b) => sum + b.money, 0)
            };
            const expected = expectedScore({ popularity, money }, party, { own });

            store.advancePhase();

            expect({ popularity: store.popularity(), money: store.money() }).toEqual(expected);
            // Feature: resource-limits, Property 1: Settled Totals Stay in Range
            expect(store.popularity()).toBeGreaterThanOrEqual(0);
            expect(store.popularity()).toBeLessThanOrEqual(store.maxPopularity());
            expect(store.money()).toBeGreaterThanOrEqual(0);
            expect(store.money()).toBeLessThanOrEqual(store.maxMoney());
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should leave the totals alone when a party with bonus guests busts or wins', () => {
      // Feature: scoring-bonuses, Property 3: No Bonuses Without Scoring
      fc.assert(
        fc.property(
          fc.array(fc.nat(5), { minLength: 1, maxLength: 4 }),
          fc.boolean(),
          fc.nat(30),
          fc.nat(5),
          (picks, win, popularity, money) => {
            resetGuestTypesForTesting();
            const types = registerBonusTypes();
            const bonusGuests = picks.map((p, i) => testGuest(types[p], `Guest ${i}`));

            if (win) {
              const aliens = [0, 1, 2, 3].map(i => testGuest('ALIEN', `Alien ${i}`));
              startParty([...aliens, ...bonusGuests], { popularity, money });
              store.advancePhase();
              expect(store.isVictory()).toBe(true);
            } else {
              const buddies = [0, 1].map(i => testGuest('WILD_BUDDY', `Buddy ${i}`));
              startParty([...buddies, ...bonusGuests], { popularity, money, deck: [testGuest('WILD_BUDDY', 'Jodie')] });
              store.inviteGuest();
              expect(store.isPartyShutdown()).toBe(true);
              store.acknowledgeShutdown();
            }

            expect(store.popularity()).toBe(popularity);
            expect(store.money()).toBe(money);
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
