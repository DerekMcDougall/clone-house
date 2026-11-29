# Requirements Document

## Introduction

This feature gives some guests an action the player starts. While a guest with an action is in the party, the player clicks (or taps) the guest to use it. Each action can be used once per party, unless another action restores it. The action's icon shows in the card's top-right corner until the action is used, and comes back if it's restored.

The feature adds two actions and three guest types that use them:

- **Reshuffle** (undo icon ↶): every guest in the party, the user included, is shuffled into the deck. Guests in the discard stay there.
- **Restore** (bold "A"): every other action of the guests in the party can be used again. Restore actions aren't restored, so two Cheerleaders can't restore each other forever.
- **Grillmaster** and **Athlete** have Reshuffle; **Cheerleader** has Restore.

Neither action needs anything more from the player once it's used. Actions that ask the player to choose come later, and will use the existing effect choices.

This replaces the unbuilt activated-abilities spec, keeping its approach (an action is an effect with its own trigger, run through the effect queue) but storing use on the guest and starting it by clicking the guest.

### Decisions

- **Whether an action is used is part of the guest.** A guest carries it wherever it goes, so a guest that used Reshuffle and is invited again in the same party has no action left.
- **Every action is unused again when a party ends.** "Once per party" resets as the party ends, however it ends (normally, by a bust once the ban is chosen, or by overflow), for every guest in the deck and the discard. So during the BUY phase every guest's action is unused, ready for a planned view of the deck that shows action icons.
- **A guest type has at most one action.** Clicking the guest then means one thing.
- **The icon shows whenever the action is unused.** It's hidden once used and shown again if restored, on every card the guest appears on. It stays visible while the action can't be used for some other reason, such as a pending choice, a bust or a win; clicking does nothing then.
- **Using an action costs nothing** beyond what it does.
- **Guests that come back run their entrance effects again.** A reshuffled guest that's invited again enters the party like any other guest, so, for example, a Climber climbs again.
- **Reshuffled guests aren't scored.** Only the guests in the party when it ends are scored, as today.

## Glossary

- **Action**: An Effect_Definition with `trigger: 'activated'`; a guest type has at most one
- **Action_Used**: A guest's record of whether it has used its Action this party
- **Available**: An Action that the player can use now (Requirement 3)
- **Reshuffle**: The `reshuffleParty` action kind
- **Restore**: The `restoreActions` action kind
- **Effect_Queue**: The store's effect stack, with bust checks after each effect and pauses for choices
- **Game_Store**: The NgRx SignalStore managing all game state
- **Guest_Card**: The card showing one guest

## Requirements

### Requirement 1: Defining Actions

**User Story:** As a developer, I want to give a guest type an action with the same effect definitions as other effects, so that actions are data like everything else.

#### Acceptance Criteria

1. THE `Trigger` type and `TRIGGERS` SHALL include `'activated'`, and its trigger phrase SHALL be "when used"
2. AN action kind SHALL be usable with `'activated'` only when it lists that trigger; Reshuffle and Restore SHALL list only `'activated'`, and no existing kind SHALL list it
3. WHEN a guest type has more than one `activated` effect, THE Guest_Type_Registry SHALL reject it, and so SHALL `parseGuestTypeDefinition`
4. THE `parseGuestTypeDefinition` function SHALL accept and round-trip `activated` effects of both kinds, which take no parameters

### Requirement 2: Action State

**User Story:** As a player, I want a guest's used action to stay used wherever the guest goes during a party, so that reshuffling can't hand me fresh actions.

#### Acceptance Criteria

1. THE `Guest` model SHALL have an optional `actionUsed` flag; a guest without it has its Action unused
2. WHEN a guest moves between the party, the deck and the discard, THE guest SHALL keep its Action_Used
3. WHEN a party ends, THE Game_Store SHALL clear Action_Used on every guest in the deck and the discard, after the party's guests have been returned: at a normal end, when the ban is applied after a bust, and when a shutdown is acknowledged without a ban (an overflow, or a bust with no one to ban)
4. Newly created guests, including those bought from the shop, SHALL have their Action unused

### Requirement 3: Using an Action

**User Story:** As a player, I want to click a guest and have its action happen, so that I can make tactical choices during a party.

#### Acceptance Criteria

1. THE Game_Store SHALL provide `useAction(guestId)`
2. AN Action SHALL be Available only when all of these hold: the phase is PARTY; the guest is in the party; its type has an Action; the guest's Action is unused; no choice is pending; and the party isn't shut down by a bust or overflow, in ban selection or won
3. THE Game_Store SHALL provide `isActionAvailable(guestId)`, or an equivalent computed, for the UI
4. WHEN `useAction` is called for an Available Action, THE Game_Store SHALL mark the guest's Action used, then resolve the Action through the Effect_Queue with that guest as the triggering guest, with the usual bust checks
5. WHEN `useAction` is called and the Action isn't Available, THE Game_Store SHALL change nothing

### Requirement 4: Reshuffle

**User Story:** As a player, I want to send the whole party back into the deck, so that I can start the party over with a fresh draw.

#### Acceptance Criteria

1. WHEN Reshuffle runs, THE Game_Store SHALL move every guest in the party, the user included, into the deck and shuffle the deck
2. THE discard SHALL be unchanged
3. THE moved guests SHALL keep their properties and Action_Used, so the user's Action stays used
4. THE party SHALL continue: the player can invite again, and only guests in the party when it ends are scored
5. Reshuffle's icon SHALL be ↶, labeled "Shuffles the party into the deck when used"

### Requirement 5: Restore

**User Story:** As a player, I want to reuse my party's actions, without creating an endless loop.

#### Acceptance Criteria

1. WHEN Restore runs, THE Game_Store SHALL clear Action_Used on every guest in the party whose Action isn't a Restore
2. Guests in the deck and the discard SHALL be unaffected
3. THE Restore guest's own Action SHALL stay used, as SHALL every other Restore Action in the party
4. Restore's icon SHALL be a bold "A", labeled "Restores the party's other actions when used"

### Requirement 6: Using Actions in the Party

**User Story:** As a player, I want to see which guests can act and use them with a click or tap, so that it's clear what I can do.

#### Acceptance Criteria

1. WHEN a guest's Action is unused, THE Guest_Card SHALL show the Action's icon in its top-right corner with its other icons; WHEN it's used, THE Guest_Card SHALL hide it. This SHALL apply wherever the card is shown, so shop guests, which are unused, always show it
2. WHEN a guest in the party has an Available Action, clicking or tapping its Guest_Card SHALL use the Action
3. WHEN a party guest's Action isn't Available, clicking its Guest_Card SHALL do nothing, whether or not the icon shows
4. A party Guest_Card with an Available Action SHALL be a keyboard-focusable button named "{icon label} ({guest name})"
5. Guest_Cards outside the party list, such as in the shop and the choice panel, SHALL NOT use the Action

### Requirement 7: New Guest Types

**User Story:** As a player, I want guests with actions in the shop, so that I can build a deck around them.

#### Acceptance Criteria

1. THE Grillmaster SHALL cost 5 and grant 2 popularity, with Reshuffle; named Hank, Bobby, Peggy and Luanne
2. THE Athlete SHALL cost 6 and grant 1 popularity and 1 money, with Reshuffle; named Michael, Wayne, Bo and Peekaboo
3. THE Cheerleader SHALL cost 5 and grant 1 popularity, with Restore; named Claire, Buffy, Oricorio and Torrance
4. THE default shop SHALL stock 4 of each, listed by cost like the other types
