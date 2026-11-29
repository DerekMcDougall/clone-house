import { computed } from '@angular/core';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { GamePhase, GameState } from '../models';
import { ChoiceOption, ChoiceRequest, EffectContext, GameEffect, GameStateView, QueueEntry } from '../models/effect-context';
import { admitGuest, createGuest, createGuestIdSource, Guest, GuestType, shuffleGuests, WINNING_STAR_COUNT } from '../models/guest.model';
import { DEFAULT_GAME_SETUP, GameSetup, validateGameSetup } from '../models/game-setup';
import { getGuestType, guestTypeAction, guestTypeLabel } from '../models/guest-type-registry';
import { MAX_MONEY, MAX_POPULARITY } from '../models/game-state.interface';
import { runEffect } from '../models/action-kinds';
import type { Trigger } from '../models/effect-definition';

export type { EffectContext };

class EffectContextImpl implements EffectContext {
  private _deck: Guest[];
  private _party: Guest[];
  private _discard: Guest[];
  private _popularity: number;
  private _money: number;
  private readonly _houseCapacity: number;
  // What the effect enqueues and requests, in order
  readonly queued: QueueEntry[] = [];

  constructor(
    deck: Guest[],
    party: Guest[],
    discard: Guest[],
    popularity: number,
    money: number,
    houseCapacity: number
  ) {
    this._deck = deck;
    this._party = party;
    this._discard = discard;
    this._popularity = popularity;
    this._money = money;
    this._houseCapacity = houseCapacity;
  }

  getDeck(): Guest[] { return this._deck; }
  setDeck(deck: Guest[]): void { this._deck = deck; }
  getParty(): Guest[] { return this._party; }
  setParty(party: Guest[]): void { this._party = party; }
  getDiscard(): Guest[] { return this._discard; }
  setDiscard(discard: Guest[]): void { this._discard = discard; }

  getPopularity(): number { return this._popularity; }
  setPopularity(value: number): void { this._popularity = value; }
  getMoney(): number { return this._money; }
  setMoney(value: number): void { this._money = value; }
  getHouseCapacity(): number { return this._houseCapacity; }

  shuffle(guests: readonly Guest[]): Guest[] {
    const copy = [...guests];
    shuffleGuests(copy);
    return copy;
  }

  updateGuest(guest: Guest, updater: (g: Guest) => Guest): Guest {
    const updated = { ...updater(guest), id: guest.id };
    this._party = this._party.map(g => (g.id === guest.id ? updated : g));
    return updated;
  }

  enqueue(effect: GameEffect): void { this.queued.push({ kind: 'effect', run: effect }); }
  requestChoice(request: ChoiceRequest): void { this.queued.push({ kind: 'choice', request }); }
}

const MONEY_DEFICIT_PENALTY_RATE = 7;

type Resources = { popularity: number; money: number };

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

// The popularity and money `guests` grant in normal scoring, with gains and losses apart,
// since scoring applies them at different steps
const guestAmounts = (guests: readonly Guest[]) => {
  const total = (values: number[]) => values.reduce((sum, v) => sum + v, 0);
  const popularity = guests.map(g => g.properties.popularityValue);
  const money = guests.map(g => g.properties.moneyValue);
  return {
    popularityGained: total(popularity.filter(v => v > 0)),
    popularityLost: total(popularity.filter(v => v < 0)),
    moneyGained: total(money.filter(v => v > 0)),
    moneyLost: total(money.filter(v => v < 0))
  };
};

// Runs every effect of `guest` with the given trigger, in the type's effect order.
const runTriggered = (ctx: EffectContext, guest: Guest, trigger: Trigger): void => {
  for (const effect of getGuestType(guest.type).effects ?? []) {
    if (effect.trigger === trigger) runEffect(ctx, guest, effect);
  }
};

// Adds the own scoring bonuses ('score' effects) of `guests` to ctx, in order. Bonuses are
// worked out from ctx's party, so scoring a single guest early can reuse this.
const scoreOwnBonuses = (ctx: EffectContext, guests: readonly Guest[]): void => {
  for (const guest of guests) runTriggered(ctx, guest, 'score');
};

// Adds the group bonuses ('groupScore' effects) of the types among `guests` to ctx: once per
// type, as the effects of its first guest, in order of those first guests.
const scoreGroupBonuses = (ctx: EffectContext, guests: readonly Guest[]): void => {
  const firstOfEachType = guests.filter((guest, i) => guests.findIndex(g => g.type === guest.type) === i);
  for (const guest of firstOfEachType) runTriggered(ctx, guest, 'groupScore');
};

// The choice the player has to make now. `resume` carries on with the chosen option: for an
// effect's choice it runs onChoose and the rest of the queue; for ban selection it applies
// the ban.
export interface ActiveChoice {
  source: 'effect' | 'ban';
  prompt: string;
  options: ChoiceOption[];
  confirmMessage?: (option: ChoiceOption) => string;
  selectedOptionId: string | null;
  sourceGuestId?: string;
  resume: (option: ChoiceOption) => void;
}

// What the choice panel shows.
export interface PendingChoice {
  prompt: string;
  options: ChoiceOption[];
  // The confirmation message for the selected option, while it awaits OK.
  confirmation: string | null;
  sourceGuestId: string | null;
}

export const BAN_PROMPT = 'Who takes the blame?';

export interface ShopInventoryEntry {
  type: GuestType;
  guests: Guest[];
  cost: number;
}

export type PurchaseResult =
  | { success: true; guestType: GuestType }
  | { success: false; error: 'sold_out'; message: string }
  | { success: false; error: 'insufficient_popularity'; message: string }
  | { success: false; error: 'choice_pending'; message: string };

export type ExpansionPurchaseResult =
  | { success: true }
  | { success: false; error: 'insufficient_money'; message: string }
  | { success: false; error: 'sold_out'; message: string }
  | { success: false; error: 'choice_pending'; message: string };

export interface GameStoreState extends GameState {
  deck: Guest[];
  party: Guest[];
  discard: Guest[];
  showEmptyDeckMessage: boolean;
  isPartyShutdown: boolean;
  bustPartySnapshot: Guest[];
  shopInventory: ShopInventoryEntry[];
  houseCapacity: number;
  // The most popularity and money the player can hold
  maxPopularity: number;
  maxMoney: number;
  expansionsPurchased: number;
  showHouseFullMessage: boolean;
  isOverflowShutdown: boolean;
  isVictory: boolean;
  // The effect queue, as a stack: the last entry runs next. Saved here so resolution can
  // pause for a choice.
  pendingEffects: QueueEntry[];
  choice: ActiveChoice | null;
}

const initialState: GameStoreState = {
  currentTurn: 1,
  currentPhase: GamePhase.BUY,
  totalTurns: 25,
  isGameComplete: false,
  popularity: 0,
  money: 0,
  baseTroubleLimit: 2,
  deck: [],
  party: [],
  discard: [],
  showEmptyDeckMessage: false,
  isPartyShutdown: false,
  bustPartySnapshot: [],
  shopInventory: [],
  houseCapacity: 5,
  maxPopularity: MAX_POPULARITY,
  maxMoney: MAX_MONEY,
  expansionsPurchased: 0,
  showHouseFullMessage: false,
  isOverflowShutdown: false,
  isVictory: false,
  pendingEffects: [],
  choice: null
};

export const GameStore = signalStore(
  { providedIn: 'root' },
  
  withState(initialState),
  
  withComputed((store) => ({
    remainingTurns: computed(() => 
      store.totalTurns() - store.currentTurn() + 1
    ),
    
    isFinalTurn: computed(() => 
      store.currentTurn() === store.totalTurns()
    ),
    
    phaseButtonLabel: computed(() => {
      if (store.currentPhase() === GamePhase.BUY) {
        return 'Start Party';
      }
      // Check if final turn inline since isFinalTurn is not yet available in this scope
      const isFinalTurn = store.currentTurn() === store.totalTurns();
      return isFinalTurn ? 'Game Over' : 'End Party';
    }),
    
    canInviteGuest: computed(() =>
      store.deck().length > 0 &&
      store.party().length < store.houseCapacity() &&
      !store.isPartyShutdown() &&
      store.choice() === null &&
      !store.isVictory()
    ),

    isAwaitingChoice: computed(() => store.choice() !== null),

    pendingChoice: computed((): PendingChoice | null => {
      const choice = store.choice();
      if (!choice) return null;
      const selected = choice.options.find(o => o.id === choice.selectedOptionId);
      return {
        prompt: choice.prompt,
        options: choice.options,
        confirmation: selected && choice.confirmMessage ? choice.confirmMessage(selected) : null,
        sourceGuestId: choice.sourceGuestId ?? null
      };
    }),

    trouble: computed(() => {
      const party = store.party();
      return party.reduce((sum, guest) => sum + guest.properties.troubleValue, 0);
    }),

    stars: computed(() => {
      const party = store.party();
      return party.reduce((sum, guest) => sum + guest.properties.starValue, 0);
    }),

    partyTroubleLimitModifier: computed(() => {
      const party = store.party();
      return party.reduce((sum, g) => sum + g.properties.peaceValue, 0);
    }),
  })),

  withComputed((store) => ({
    effectiveTroubleLimit: computed(() =>
      Math.max(0, store.baseTroubleLimit() + store.partyTroubleLimitModifier())
    ),

    purchasableShopItems: computed(() => {
      const inventory = store.shopInventory();
      return [...inventory].sort((a, b) => {
        if (a.cost !== b.cost) return a.cost - b.cost;
        const labelA = guestTypeLabel(a.type);
        const labelB = guestTypeLabel(b.type);
        return labelA.localeCompare(labelB);
      });
    }),

    expansionCost: computed(() =>
      Math.min(store.expansionsPurchased() + 2, 12)
    ),

    expansionStock: computed(() =>
      29 - store.expansionsPurchased()
    ),

    emptySlots: computed(() =>
      Math.max(0, store.houseCapacity() - store.party().length)
    ),

    isHouseFull: computed(() =>
      store.party().length >= store.houseCapacity()
    ),

    // Ids of the party guests whose action the player can use now: an unused action, during
    // a party that isn't waiting on a choice (including ban selection), shut down or won.
    availableActions: computed((): ReadonlySet<string> => {
      const blocked = store.currentPhase() !== GamePhase.PARTY || store.isAwaitingChoice()
        || store.isPartyShutdown() || store.isOverflowShutdown() || store.isVictory();
      if (blocked) return new Set();
      return new Set(store.party().filter(g => !g.actionUsed && guestTypeAction(g.type)).map(g => g.id));
    })
  })),
  
  withMethods((store) => {
    // Private method for future extensibility
    // Will be used to determine if Buy phase should be skipped based on game conditions
    const shouldSkipBuyPhase = (): boolean => {
      return false;
    };


    // Private method to shuffle deck using Fisher-Yates algorithm
    const shuffleDeck = (deck: Guest[]): void => shuffleGuests(deck);

    // Makes every guest's action unused again. Applied to the deck and discard as each party
    // ends, so between parties every action is unused.
    const resetActions = (guests: Guest[]): Guest[] =>
      guests.map(g => {
        if (g.actionUsed === undefined) return g;
        const { actionUsed: _, ...rest } = g;
        return rest;
      });
    // Private method to return all guests from party to the bottom of the deck
    const returnGuestsToDeck = (): void => {
      const party = store.party();
      const deck = store.deck();

      // Move all guests from party to end of deck (maintaining party order)
      const updatedDeck = [...deck, ...party];

      patchState(store, {
        deck: updatedDeck,
        party: []
      });
    };

    // Settles popularity and money against this game's maximums. Every write of popularity
    // or money goes through it, so neither ever leaves its range.
    const settleTotals = (popularity: number, money: number): Resources =>
      settle(popularity, money, { popularity: store.maxPopularity(), money: store.maxMoney() });

    // Read-only view of the game, for working out a choice's options
    const view: GameStateView = {
      getDeck: () => store.deck(),
      getParty: () => store.party(),
      getDiscard: () => store.discard(),
      getPopularity: () => store.popularity(),
      getMoney: () => store.money(),
      getHouseCapacity: () => store.houseCapacity()
    };

    // Shuts the party down: the party is kept aside for ban selection, the discard pile goes
    // back to the deck, and any effects and choices still queued are dropped.
    const bust = (isOverflow: boolean): void => {
      patchState(store, {
        deck: [...store.deck(), ...store.discard()],
        party: [],
        discard: [],
        bustPartySnapshot: [...store.party()],
        isPartyShutdown: true,
        isOverflowShutdown: isOverflow,
        pendingEffects: [],
        choice: null
      });
    };

    const startChoice = (
      source: ActiveChoice['source'],
      info: Pick<ChoiceRequest, 'prompt' | 'confirmMessage' | 'sourceGuestId'>,
      options: ChoiceOption[],
      resume: (option: ChoiceOption) => void
    ): void => {
      patchState(store, {
        choice: {
          source,
          prompt: info.prompt,
          options,
          confirmMessage: info.confirmMessage?.bind(info),
          selectedOptionId: null,
          sourceGuestId: info.sourceGuestId,
          resume
        }
      });
    };

    // Runs queued entries, depth-first: the entries an effect queues run, in the order
    // queued, before any entry that was already waiting, so a newly arrived guest's entrance
    // effect interrupts the effect that admitted it. State is committed after each effect,
    // then checked for overflow and trouble; a bust shuts the party down and drops whatever
    // is still queued. A choice pauses resolution, with the rest of the queue kept in
    // pendingEffects, until the player answers. `next` runs first, in order, before
    // anything already in pendingEffects.
    const runQueue = (next: readonly QueueEntry[]): void => {
      // The queue lives in this local stack while it runs, and goes back into state only
      // when resolution pauses. The top of the stack runs next.
      const stack = [...store.pendingEffects(), ...[...next].reverse()];
      patchState(store, { pendingEffects: [] });

      while (stack.length > 0) {
        if (store.choice()) {
          patchState(store, { pendingEffects: stack });
          return;
        }
        const entry = stack.pop()!;

        if (entry.kind === 'choice') {
          const { request } = entry;
          // Options come from the game as it is now, which may differ from when it was requested
          const options = request.options(view);
          if (options.length === 0) continue;

          patchState(store, { pendingEffects: stack });
          startChoice('effect', request, options, (option) => {
            runQueue([{ kind: 'effect', run: (ctx) => request.onChoose(ctx, option) }]);
          });
          return;
        }

        const partyBefore = new Set(store.party().map(g => g.id));
        const ctx = new EffectContextImpl(
          store.deck(),
          store.party(),
          store.discard(),
          store.popularity(),
          store.money(),
          store.houseCapacity()
        );
        entry.run(ctx);
        stack.push(...[...ctx.queued].reverse());

        patchState(store, {
          deck: ctx.getDeck(),
          party: ctx.getParty(),
          discard: ctx.getDiscard(),
          ...settleTotals(ctx.getPopularity(), ctx.getMoney())
        });

        // A guest with entrance effects who just arrived is checked for trouble after their
        // first entrance effect, which runs next, so an effect like the Werewolf's can change
        // their trouble first. Overflow is checked at once, and takes priority over trouble.
        const awaitingEntrance = store.party().some(g =>
          !partyBefore.has(g.id) && (getGuestType(g.type).effects ?? []).some(e => e.trigger === 'entrance'));
        const isOverflow = store.party().length > store.houseCapacity();
        const isTroubleBust = !awaitingEntrance && store.trouble() > store.effectiveTroubleLimit();
        if (isOverflow || isTroubleBust) {
          bust(isOverflow);
          return;
        }
      }
    };

    // Resolves an effect and everything it queues.
    const resolveEffects = (effect: GameEffect): void => {
      runQueue([{ kind: 'effect', run: effect }]);
    };

    // The ban outcome: the chosen guest sits out the next party in the discard pile, the
    // rest of the bust party is shuffled into the deck, and the next turn starts.
    const applyBan = (banned: Guest): void => {
      const remaining = store.bustPartySnapshot().filter(g => g.id !== banned.id);
      const updatedDeck = [...store.deck(), ...remaining];
      shuffleDeck(updatedDeck);

      patchState(store, {
        discard: resetActions([banned]),
        deck: resetActions(updatedDeck),
        bustPartySnapshot: [],
        currentTurn: store.currentTurn() + 1,
        currentPhase: GamePhase.BUY
      });
    };

    const resolveChoice = (choice: ActiveChoice, option: ChoiceOption): void => {
      patchState(store, { choice: null });
      choice.resume(option);
    };

    const selectChoiceOption = (optionId: string): void => {
      const choice = store.choice();
      const option = choice?.options.find(o => o.id === optionId);
      if (!choice || !option) return;

      if (choice.confirmMessage) {
        patchState(store, { choice: { ...choice, selectedOptionId: optionId } });
      } else {
        resolveChoice(choice, option);
      }
    };

    const confirmChoice = (): void => {
      const choice = store.choice();
      const option = choice?.options.find(o => o.id === choice.selectedOptionId);
      if (!choice || !option) return;
      resolveChoice(choice, option);
    };

    return {
      // The setup decides which guests this game starts with and stocks in the shop.
      initializeGame(turnCount: number = 25, setup: GameSetup = DEFAULT_GAME_SETUP): void {
        if (turnCount <= 0) {
          throw new Error('Turn count must be greater than zero');
        }
        validateGameSetup(setup);

        // One id source for the whole game, so every guest's id is unique
        const nextId = createGuestIdSource();

        const deck: Guest[] = setup.startingDeck.map(({ type, name }) => createGuest(type, name, nextId));
        shuffleDeck(deck);

        // Costs are read once here, so the shop keeps its prices for the whole game
        const shopInventory: ShopInventoryEntry[] = setup.shop.map(({ type, names }) => ({
          type,
          guests: names.map(name => createGuest(type, name, nextId)),
          cost: getGuestType(type).cost!
        }));

        patchState(store, {
          currentTurn: 1,
          currentPhase: GamePhase.BUY,
          totalTurns: turnCount,
          isGameComplete: false,
          popularity: 0,
          money: 0,
          baseTroubleLimit: 2,
          deck,
          party: [],
          discard: [],
          showEmptyDeckMessage: false,
          isPartyShutdown: false,
          bustPartySnapshot: [],
          shopInventory,
          houseCapacity: 5,
          maxPopularity: MAX_POPULARITY,
          maxMoney: MAX_MONEY,
          expansionsPurchased: 0,
          showHouseFullMessage: false,
          isOverflowShutdown: false,
          isVictory: false,
          pendingEffects: [],
          choice: null
        });
      },
      
      inviteGuest(): void {
        // No inviting while a bust is being resolved, a choice (including ban selection) is
        // waiting, or after a win
        if (store.isPartyShutdown() || store.isAwaitingChoice() || store.isVictory()) {
          return;
        }

        const deck = store.deck();

        if (deck.length === 0) {
          patchState(store, { showEmptyDeckMessage: true });
          return;
        }

        if (store.party().length >= store.houseCapacity()) {
          patchState(store, { showHouseFullMessage: true });
          return;
        }

        patchState(store, { showEmptyDeckMessage: false, showHouseFullMessage: false });

        // Draw the top guest; admitting it (and any effects that follow) is handled by resolveEffects
        const [rawGuest, ...remainingDeck] = deck;
        patchState(store, { deck: remainingDeck });

        resolveEffects(admitGuest(rawGuest));
      },
      
      advancePhase(): void {
        if (store.isGameComplete() || store.isVictory()) {
          console.warn('Cannot advance phase: game is already complete');
          return;
        }
        if (store.isAwaitingChoice()) return;
        
        const currentPhase = store.currentPhase();
        const currentTurn = store.currentTurn();
        const totalTurns = store.totalTurns();
        
        if (currentPhase === GamePhase.BUY) {
          patchState(store, { currentPhase: GamePhase.PARTY });
        } else if (currentPhase === GamePhase.PARTY) {
          // Ending a party with enough stars wins immediately: no settlement, no next turn.
          // The party stays in place behind the victory dialog until claimVictory().
          if (store.stars() >= WINNING_STAR_COUNT) {
            patchState(store, { isVictory: true });
            return;
          }

          // Score the party in a fixed order, settling after each step, so a cap or the money
          // penalty takes effect before the next step. Every bonus is worked out from the
          // finished party.
          const guests = guestAmounts(store.party());
          const bonuses = (score: (ctx: EffectContext) => void): Resources => {
            const ctx = new EffectContextImpl(store.deck(), store.party(), store.discard(), 0, 0, store.houseCapacity());
            score(ctx);
            return { popularity: ctx.getPopularity(), money: ctx.getMoney() };
          };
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

          // Return both party guests and discard pile to deck, then shuffle
          const party = store.party();
          const currentDiscard = store.discard();
          const currentDeck = store.deck();
          const finalDeck = [...currentDeck, ...party, ...currentDiscard];
          shuffleDeck(finalDeck);

          patchState(store, {
            deck: resetActions(finalDeck),
            party: [],
            discard: [],
          });

          // Advance turn or complete game
          if (currentTurn === totalTurns) {
            patchState(store, { isGameComplete: true });
          } else {
            patchState(store, {
              currentTurn: currentTurn + 1,
              currentPhase: GamePhase.BUY
            });
          }
        }
      },
      
      resetGame(): void {
        patchState(store, initialState);
      },

      modifyBaseTroubleLimit(delta: number): void {
        const current = store.baseTroubleLimit();
        patchState(store, { baseTroubleLimit: Math.max(0, current + delta) });
      },

      triggerPartyShutdown(): void {
        bust(false);
      },

      triggerOverflowShutdown(): void {
        bust(true);
      },

      acknowledgeShutdown(): void {
        const currentTurn = store.currentTurn();
        const totalTurns = store.totalTurns();
        const isOverflow = store.isOverflowShutdown();

        if (currentTurn === totalTurns) {
          // Final turn: game over regardless of shutdown type
          patchState(store, {
            isPartyShutdown: false,
            isOverflowShutdown: false,
            isGameComplete: true,
            bustPartySnapshot: []
          });
        } else if (isOverflow || store.bustPartySnapshot().length === 0) {
          // Non-final turn with overflow, or with no one to ban: return every bust party guest
          // to the deck (no ban), shuffle, skip ban selection and advance to next turn Buy phase
          const updatedDeck = [...store.deck(), ...store.bustPartySnapshot()];
          shuffleDeck(updatedDeck);

          patchState(store, {
            deck: resetActions(updatedDeck),
            discard: resetActions(store.discard()),
            isPartyShutdown: false,
            isOverflowShutdown: false,
            bustPartySnapshot: [],
            currentTurn: currentTurn + 1,
            currentPhase: GamePhase.BUY
          });
        } else {
          // Non-final turn with trouble shutdown: the player picks a bust guest to ban
          patchState(store, { isPartyShutdown: false });
          startChoice(
            'ban',
            {
              prompt: BAN_PROMPT,
              confirmMessage: (o) => `${guestTypeLabel(o.guest!.type)} ${o.guest!.name} will be banned from the next party.`
            },
            store.bustPartySnapshot().map(g => ({ id: g.id, label: `Ban ${g.name}`, guest: g })),
            (option) => applyBan(option.guest!)
          );
        }
      },

      selectChoiceOption,
      confirmChoice,

      // Uses a party guest's action: marks it used, then resolves it through the effect
      // queue like any other effect. Does nothing unless the action is available now.
      useAction(guestId: string): void {
        if (!store.availableActions().has(guestId)) return;
        const guest = { ...store.party().find(g => g.id === guestId)!, actionUsed: true };
        patchState(store, { party: store.party().map(g => (g.id === guestId ? guest : g)) });
        resolveEffects((ctx) => runEffect(ctx, guest, guestTypeAction(guest.type)!));
      },

      purchaseGuest(type: GuestType): PurchaseResult {
        if (store.isAwaitingChoice()) {
          return { success: false, error: 'choice_pending', message: 'Finish choosing first!' };
        }
        const inventory = store.shopInventory();
        const entry = inventory.find(e => e.type === type);

        if (!entry || entry.guests.length === 0) {
          const label = guestTypeLabel(type);
          return { success: false, error: 'sold_out', message: `No ${label} available!` };
        }

        const cost = entry.cost;
        const currentPopularity = store.popularity();

        if (currentPopularity < cost) {
          return { success: false, error: 'insufficient_popularity', message: 'Not enough popularity!' };
        }

        // Random selection from remaining guests
        const randomIndex = Math.floor(Math.random() * entry.guests.length);
        const selectedGuest = entry.guests[randomIndex];

        // Build updated inventory
        const updatedInventory = inventory.map(e => {
          if (e.type !== type) return e;
          return {
            ...e,
            guests: e.guests.filter((_, i) => i !== randomIndex)
          };
        });

        // Add guest to deck, deduct cost
        const updatedDeck = [...store.deck(), selectedGuest];

        patchState(store, {
          shopInventory: updatedInventory,
          deck: updatedDeck,
          ...settleTotals(currentPopularity - cost, store.money())
        });

        return { success: true, guestType: type };
      },

      claimVictory(): void {
        if (!store.isVictory()) return;
        patchState(store, { isVictory: false, isGameComplete: true });
      },

      dismissHouseFullMessage(): void {
        patchState(store, { showHouseFullMessage: false });
      },

      purchaseExpansion(): ExpansionPurchaseResult {
        if (store.isAwaitingChoice()) {
          return { success: false, error: 'choice_pending', message: 'Finish choosing first!' };
        }
        const purchased = store.expansionsPurchased();
        if (purchased >= 29) {
          return { success: false, error: 'sold_out', message: 'No expansions available!' };
        }

        const cost = Math.min(purchased + 2, 12);
        const currentMoney = store.money();

        if (currentMoney < cost) {
          return { success: false, error: 'insufficient_money', message: 'Not enough money!' };
        }

        patchState(store, {
          houseCapacity: store.houseCapacity() + 1,
          expansionsPurchased: purchased + 1,
          ...settleTotals(store.popularity(), currentMoney - cost)
        });

        return { success: true };
      }
    };
  })
);
