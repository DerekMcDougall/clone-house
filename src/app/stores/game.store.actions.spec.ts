import { TestBed } from '@angular/core/testing';
import { patchState } from '@ngrx/signals';
import { unprotected } from '@ngrx/signals/testing';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GamePhase } from '../models';
import { EffectDefinition } from '../models/effect-definition';
import { Guest } from '../models/guest.model';
import { resetGuestTypesForTesting } from '../models/guest-type-registry';
import { GameStore } from './game.store';
import { pickBan } from '../../testing/ban';
import { registerTestGuestType, testGuest } from '../../testing/guests';

const activated = (kind: string): EffectDefinition => ({ trigger: 'activated', action: { kind } });

/**
 * Guest actions in the store: availability, useAction, and resetting actions when a party ends.
 *
 * **Validates: guest-actions Requirements 2, 3, 4.1–4.4, 5.1–5.3**
 */
describe('GameStore - Guest Actions', () => {
  let store: InstanceType<typeof GameStore>;
  let shuffler: string;
  let restorer: string;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    store = TestBed.inject(GameStore);
    shuffler = registerTestGuestType({ id: 'TEST_SHUFFLER', effects: [activated('reshuffleParty')] });
    restorer = registerTestGuestType({ id: 'TEST_RESTORER', effects: [activated('restoreActions')] });
  });

  afterEach(() => {
    store.resetGame();
    resetGuestTypesForTesting();
  });

  // A party in progress, not on the final turn
  const startParty = (party: Guest[], { deck = [] as Guest[], discard = [] as Guest[] } = {}): void => {
    store.initializeGame();
    patchState(unprotected(store), { currentPhase: GamePhase.PARTY, houseCapacity: 10, party, deck, discard });
  };
  const used = (guest: Guest): Guest => ({ ...guest, actionUsed: true });
  const find = (guests: readonly Guest[], id: string) => guests.find(g => g.id === id);
  const ids = (guests: readonly Guest[]) => guests.map(g => g.id).sort();

  describe('Availability', () => {
    it('should list unused actions of party guests', () => {
      const a = testGuest(shuffler, 'A');
      const b = used(testGuest(restorer, 'B'));
      const plain = testGuest('OLD_FRIEND', 'Colin');
      startParty([a, b, plain]);
      expect([...store.availableActions()]).toEqual([a.id]);
    });

    it('should list nothing outside a party, during a choice, a bust, an overflow or a win', () => {
      const a = testGuest(shuffler, 'A');
      const cases: Record<string, () => void> = {
        buy: () => patchState(unprotected(store), { currentPhase: GamePhase.BUY }),
        bust: () => patchState(unprotected(store), { isPartyShutdown: true }),
        overflow: () => patchState(unprotected(store), { isPartyShutdown: true, isOverflowShutdown: true }),
        victory: () => patchState(unprotected(store), { isVictory: true }),
        choice: () => patchState(unprotected(store), {
          choice: { source: 'effect', prompt: 'Pick', options: [], selectedOptionId: null, resume: () => {} }
        })
      };
      for (const [name, block] of Object.entries(cases)) {
        startParty([a]);
        block();
        expect(store.availableActions().size, name).toBe(0);
      }
    });
  });

  describe('Reshuffle', () => {
    it('should shuffle the party into the deck, leave the discard and mark the user used', () => {
      const user = testGuest(shuffler, 'User');
      const party = [testGuest('OLD_FRIEND', 'Colin'), user];
      const deck = [testGuest('RICH_PAL', 'Emily')];
      const banned = testGuest('WILD_BUDDY', 'Banned');
      startParty(party, { deck, discard: [banned] });

      store.useAction(user.id);

      expect(store.party()).toEqual([]);
      expect(ids(store.deck())).toEqual(ids([...deck, ...party]));
      expect(find(store.deck(), user.id)?.actionUsed).toBe(true);
      expect(store.discard()).toEqual([banned]);
      expect(store.currentPhase()).toBe(GamePhase.PARTY);
    });

    it('should keep the user used when it is invited back in the same party', () => {
      const user = testGuest(shuffler, 'User');
      startParty([user]);

      store.useAction(user.id);
      store.inviteGuest();

      expect(store.party().map(g => g.id)).toEqual([user.id]);
      expect(store.availableActions().size).toBe(0);
      store.useAction(user.id);
      expect(store.party().map(g => g.id)).toEqual([user.id]);
    });

    it('should not score the guests it shuffled away', () => {
      const user = testGuest(shuffler, 'User');
      startParty([user, testGuest('OLD_FRIEND', 'Colin')]);

      store.useAction(user.id);
      store.advancePhase();

      expect(store.popularity()).toBe(0);
    });
  });

  describe('Restore', () => {
    it('should restore used non-Restore party actions only', () => {
      const user = testGuest(restorer, 'Cheer');
      const otherRestorer = used(testGuest(restorer, 'Other cheer'));
      const grill = used(testGuest(shuffler, 'Grill'));
      const inDeck = used(testGuest(shuffler, 'Deck grill'));
      const inDiscard = used(testGuest(shuffler, 'Discard grill'));
      startParty([user, otherRestorer, grill], { deck: [inDeck], discard: [inDiscard] });

      store.useAction(user.id);

      expect(store.party().map(g => g.actionUsed ?? false)).toEqual([true, true, false]);
      expect([...store.availableActions()]).toEqual([grill.id]);
      expect(store.deck()).toEqual([inDeck]);
      expect(store.discard()).toEqual([inDiscard]);
    });

    it('should let a restored guest act again', () => {
      const grill = testGuest(shuffler, 'Grill');
      const cheer = testGuest(restorer, 'Cheer');
      startParty([cheer, used(grill)], { deck: [testGuest('OLD_FRIEND', 'Colin')] });

      store.useAction(cheer.id);
      store.useAction(grill.id);

      expect(store.party()).toEqual([]);
      expect(store.deck()).toHaveLength(3);
    });
  });

  describe('Resetting at the end of a party', () => {
    it('should reset every guest at a normal end', () => {
      startParty([used(testGuest(shuffler, 'A'))], {
        deck: [used(testGuest(shuffler, 'B'))], discard: [used(testGuest(restorer, 'C'))]
      });

      store.advancePhase();

      expect(store.currentPhase()).toBe(GamePhase.BUY);
      expect(store.deck()).toHaveLength(3);
      expect(store.deck().every(g => !g.actionUsed)).toBe(true);
    });

    it('should reset the banned guest and the rest after a ban', () => {
      const a = used(testGuest(shuffler, 'A'));
      const b = used(testGuest(restorer, 'B'));
      startParty([a, b], { deck: [used(testGuest(shuffler, 'C'))] });
      store.triggerPartyShutdown();
      store.acknowledgeShutdown();

      pickBan(store, 0);
      store.confirmChoice();

      expect(store.currentPhase()).toBe(GamePhase.BUY);
      expect([...store.deck(), ...store.discard()].every(g => !g.actionUsed)).toBe(true);
      expect(store.discard()).toHaveLength(1);
    });

    it('should reset every guest after an overflow', () => {
      startParty([used(testGuest(shuffler, 'A'))], { deck: [used(testGuest(restorer, 'B'))] });
      store.triggerOverflowShutdown();

      store.acknowledgeShutdown();

      expect(store.currentPhase()).toBe(GamePhase.BUY);
      expect(store.deck()).toHaveLength(2);
      expect(store.deck().every(g => !g.actionUsed)).toBe(true);
    });

    it('should keep actions used during the party until it ends', () => {
      const a = testGuest(shuffler, 'A');
      startParty([a, testGuest(restorer, 'B')]);
      store.useAction(a.id);
      expect(find(store.deck(), a.id)?.actionUsed).toBe(true);
    });
  });

  describe('Properties', () => {
    it('should allow each action once per party, and reset it when the party ends', () => {
      // Feature: guest-actions, Property 1: Once Per Party
      fc.assert(
        fc.property(fc.constantFrom('shuffler', 'restorer'), fc.integer({ min: 1, max: 4 }), (which, extra) => {
          const user = testGuest(which === 'shuffler' ? shuffler : restorer, 'User');
          const others = Array.from({ length: extra }, (_, i) => testGuest('OLD_FRIEND', `G${i}`));
          startParty([user, ...others], { deck: [testGuest('OLD_FRIEND', 'Deck')] });

          store.useAction(user.id);
          const after = { deck: store.deck(), party: store.party(), discard: store.discard() };
          store.useAction(user.id);
          expect({ deck: store.deck(), party: store.party(), discard: store.discard() }).toEqual(after);

          store.advancePhase();
          expect(store.deck().every(g => !g.actionUsed)).toBe(true);
        }),
        { numRuns: 100 }
      );
    });

    it('should change nothing when the action is unavailable', () => {
      // Feature: guest-actions, Property 4: Unavailable Means No-Op
      const blocks: Record<string, (user: Guest) => Guest[]> = {
        'buy phase': (u) => { patchState(unprotected(store), { currentPhase: GamePhase.BUY }); return [u]; },
        'not in party': (u) => { patchState(unprotected(store), { party: [], deck: [u] }); return [u]; },
        'no action': () => { const g = testGuest('OLD_FRIEND', 'Plain'); patchState(unprotected(store), { party: [g] }); return [g]; },
        'used': (u) => { patchState(unprotected(store), { party: [used(u)] }); return [u]; },
        'choice': (u) => {
          patchState(unprotected(store), {
            choice: { source: 'effect', prompt: 'Pick', options: [], selectedOptionId: null, resume: () => {} }
          });
          return [u];
        },
        'bust': (u) => { patchState(unprotected(store), { isPartyShutdown: true }); return [u]; },
        'overflow': (u) => { patchState(unprotected(store), { isPartyShutdown: true, isOverflowShutdown: true }); return [u]; },
        'victory': (u) => { patchState(unprotected(store), { isVictory: true }); return [u]; },
        'unknown id': () => [{ ...testGuest('OLD_FRIEND', 'Ghost'), id: 'nope' }]
      };
      fc.assert(
        fc.property(fc.constantFrom(...Object.keys(blocks)), fc.constantFrom('shuffler', 'restorer'), (block, which) => {
          const user = testGuest(which === 'shuffler' ? shuffler : restorer, 'User');
          startParty([user], { deck: [testGuest('OLD_FRIEND', 'Deck')] });
          const [target] = blocks[block](user);
          const before = JSON.stringify(store.deck()) + JSON.stringify(store.party()) + JSON.stringify(store.discard())
            + store.currentPhase() + store.popularity() + store.money();

          store.useAction(target.id);

          expect(JSON.stringify(store.deck()) + JSON.stringify(store.party()) + JSON.stringify(store.discard())
            + store.currentPhase() + store.popularity() + store.money()).toBe(before);
        }),
        { numRuns: 100 }
      );
    });
  });
});
