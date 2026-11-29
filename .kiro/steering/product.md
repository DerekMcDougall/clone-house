# Product Overview

Clone House is a single-player deck-building party game, built as an installable Angular PWA. The player builds a deck of guests, throws a party each turn by inviting guests from the deck, and spends what the parties earn on new guests and a bigger house.

This file describes the game as it is now. Planned features go in `.kiro/scratchpad.md`, not here.

## Goal

Win by ending a party with 4 or more stars in it. If 25 turns pass without a win, the game ends.

## Turn Structure

Each turn has two phases.

1. **Buy**: spend popularity on guests from the shop (they go into the deck) and money on house expansions.
2. **Party**: invite guests one at a time from the top of the deck, then end the party, or bust.

When a party ends normally:

- with 4+ stars, the player wins immediately ("Congrats! You threw the ultimate party!") and nothing is scored
- otherwise the party is scored (see Scoring), and the party and discard pile are shuffled back into the deck.

## Resources

- **Popularity**: earned from parties; buys guests. It stays between 0 and 65.
- **Money**: earned from parties; buys house expansions. It stays between 0 and 30. Each point it would drop below 0 costs 7 popularity instead.
- **Trouble**: counted only during a party. Exceeding the trouble limit (base 2) busts the party.
- **Peace**: counted only during a party. Each point raises the trouble limit by 1.
- **Stars**: counted only during a party. 4 at the end of a party wins.

The totals are settled whenever they change: after each scoring step, each effect and each purchase. Popularity and money above their maximums are set to the maximum, then the money penalty is taken from popularity. So points over the maximum are lost and can't absorb a penalty or carry into a later step. The status pane shows each total out of its maximum.

## Scoring

Guests can grant negative popularity or money. A party is scored in this order, settling the totals after each step:

1. popularity the guests gain
2. popularity the guests lose
3. money the guests gain
4. group bonus money
5. own bonus money
6. money the guests lose
7. group bonus popularity
8. own bonus popularity

So bonus money can cover the guests' money losses, and popularity bonuses are added after any money penalty. A bonus goes in its resource's step even when it's negative.

## The House

The house starts with room for 5 guests. Expansions add 1 space each, cost money (2, then 3, rising to a cap of 12), and up to 29 can be bought. The player can't invite into a full house, but effects can.

## Busting

A party busts as soon as either of these happens, and any effects still waiting are dropped:

- **Trouble**: trouble exceeds the trouble limit. The player picks one guest from the party to ban; that guest sits out the next party. Everyone else goes back to the deck.
- **Overflow**: the party has more guests than the house has room for. No guest is banned. Overflow takes priority if both happen at once.

A busted party scores nothing. On the final turn a bust just ends the game.

## Guests

Every guest has a type and a unique name. A type sets the guest's cost, popularity, money, trouble, peace and stars, and any effects. A cost can't be above the popularity maximum, so every guest can be bought. Guest cards show these values and an icon for each effect.

The starting deck has 4 Old Friends, 4 Wild Buddies and 2 Rich Pals. The shop stocks 4 of each type that's for sale, listed by cost.

### Effects

Most effects run when a guest enters the party; scoring bonuses run when the party is scored. A guest's effect runs before anything already in progress continues, so if a Celebrity invites a Climber, the Climber's effect happens before the Celebrity's second invite. Effects can change the guest itself; those changes stay with that guest for the rest of the game.

- **Auto-invite** (👤): invites the top guest of the deck, exactly as the player would, except it can overflow the house.
- **Climber** (➕): gains 1 popularity on each entrance, up to 9.
- **Werewolf** (🌙): switches between 0 and 1 trouble on each entrance. The switch happens before the trouble check.

Effects can also ask the player to choose (for example, to pick a guest), pausing the party until they do.

Scoring bonuses are worked out from the finished party, and applied in the scoring order:

- **Comedian** (🏘️): 5 popularity if the house is full.
- **Mascot** (bold O): 1 popularity per Old Friend.
- **Introvert** (🛖): 1 popularity per empty space.
- **Bartender** (🍸): 2 money per trouble.
- **Writer** (bold gold X): 2 popularity per trouble.

Trouble here is the party's trouble before peace.

Group bonuses belong to a type rather than a guest. They're applied once, however many guests of the type are in the party, and can depend on how many there are:

- **Dancer** (💃): 1, 4, 9 or 16 popularity for 1, 2, 3 or 4 Dancers (more than 4 count as 4).

### Actions

Some guests have an action the player uses by clicking (or tapping) the guest while it's in the party. Each guest can use its action once per party, unless it's restored. The action's icon shows on the guest's card while the action is unused, and disappears once it's used. Actions can't be used while a choice is waiting, after a bust or after a win. A guest keeps its used action wherever it goes during the party, and every action is unused again once the party ends.

- **Reshuffle** (↶): every guest in the party, the user included, is shuffled into the deck. The discard is left alone. The party carries on, and guests shuffled away aren't scored unless they're invited again. A guest invited again runs its entrance effects again.
- **Restore** (bold A): every other used action of the guests in the party can be used again. Restore actions aren't restored, and guests in the deck and discard are unaffected.

### Guest Types

| Type | Cost | Popularity | Money | Other |
|---|---|---|---|---|
| Old Friend | 2 | 1 | | |
| Wild Buddy | not sold | 2 | | 1 trouble |
| Rich Pal | 3 | | 1 | |
| Monkey | 3 | 4 | | 1 trouble |
| Ticket Taker | 4 | -1 | 2 | |
| Hippy | 4 | 1 | | 1 peace |
| Introvert | 4 | 1 | | bonus: 1 popularity per empty space |
| Caterer | 5 | 4 | -1 | |
| Comedian | 5 | | -1 | bonus: 5 popularity if the house is full |
| Mascot | 5 | 1 | | bonus: 1 popularity per Old Friend |
| Rock Star | 5 | 3 | 2 | 1 trouble |
| Mr. Popular | 5 | 3 | | auto-invites 1 |
| Werewolf | 5 | 4 | | 0 or 1 trouble, switches each entrance |
| Cheerleader | 5 | 1 | | action: Restore |
| Grillmaster | 5 | 2 | | action: Reshuffle |
| Athlete | 6 | 1 | 1 | action: Reshuffle |
| Gangster | 6 | | 4 | 1 trouble |
| Gambler | 7 | 2 | 3 | 1 trouble |
| Cute Dog | 7 | 2 | | 1 peace |
| Dancer | 7 | | | group bonus: 1, 4, 9 or 16 popularity for 1–4 Dancers |
| Writer | 8 | 1 | | bonus: 2 popularity per trouble |
| Auctioneer | 9 | | 3 | |
| Bartender | 11 | 1 | | bonus: 2 money per trouble |
| Celebrity | 11 | 2 | 3 | auto-invites 2 |
| Climber | 12 | 0, +1 each entrance (max 9) | | |
| Dinosaur | 25 | | | 1 star, 1 trouble |
| Dragon | 30 | | -3 | 1 star |
| Mermaid | 35 | | | 1 star, auto-invites 1 |
| Alien | 40 | | | 1 star |
| Unicorn | 45 | | | 1 star, 1 peace |
| Leprechaun | 50 | | 3 | 1 star |
| Superhero | 50 | 3 | | 1 star |

The source of truth is `src/app/models/built-in-guest-types.ts` (types) and `src/app/models/game-setup.ts` (starting deck, shop and names).
