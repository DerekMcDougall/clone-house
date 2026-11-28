# Requirements Document

## Introduction

This feature gives popularity and money a maximum as well as their existing minimum of 0. Popularity can't go above 65 and money can't go above 30. Anything that would take a resource above its maximum sets it to the maximum instead.

The cap takes effect at once. If scoring would take popularity 5 over the maximum and a penalty then takes some away, such as the penalty for money below 0, the penalty comes off the maximum. The 5 points over don't count toward it.

Because the cap takes effect at once, the order in which a party's amounts are applied matters. This feature sets a fixed scoring order, applying gains and losses as separate steps and settling after each.

The maximums are fixed for now, but they're kept in game state rather than written into the scoring code, so that a later feature can make them customizable.

The status pane shows each maximum beside the current value, like the trouble limit.

### Decisions

- **Every write of popularity or money is settled.** Only scoring raises them today, but effects will. So the store settles each time it writes them: after each scoring step, after each effect in the queue, and after a purchase. An effect that takes money below 0 therefore costs popularity at once, as in scoring.
- **Popularity is capped before the money penalty.** Settling caps popularity, then takes off 7 per point of money below 0, then floors the result at 0. This is what gives "no credit" for points over the maximum.
- **Money over the maximum is lost.** It isn't converted into popularity or anything else.
- **Scoring has eight steps, each settled.** Guests' gains and losses are separate steps, and money bonuses come before guests' money losses, so bonus money can cover them. Popularity bonuses come last, after any money penalty. This replaces the earlier three steps (guests' amounts, own bonuses, group bonuses). The order may change in future.
- **A bonus goes in its resource's step, whatever its sign.** A negative money bonus is applied with the other money bonuses, and can cost popularity there if it takes money below 0.
- **Within a step, amounts are added together, then settled.** So the order of guests in the party doesn't change the result.

## Glossary

- **Maximum**: The highest value a resource can have: 65 for popularity and 30 for money
- **Settle**: Floor popularity and money at 0, cap them at their maximums, and turn money below 0 into a popularity penalty
- **Own_Bonus**: A guest's `score` effect
- **Group_Bonus**: A type's `groupScore` effect, applied once per type
- **Game_Store**: The NgRx SignalStore managing all game state
- **Status_Pane**: The right-hand pane showing popularity, money, turns, trouble and stars

## Requirements

### Requirement 1: Resource Maximums

**User Story:** As a player, I want popularity and money to have a ceiling, so that I can't hoard without limit and have to spend.

#### Acceptance Criteria

1. THE Game_Store SHALL hold a maximum for popularity, 65, and for money, 30, as game state
2. THE maximums SHALL be set to 65 and 30 when a game is initialized or reset
3. WHEN the totals are settled, THE Game_Store SHALL set popularity above its maximum to the maximum, and money above its maximum to the maximum
4. WHEN settling, THE Game_Store SHALL cap popularity before taking off the money penalty, so a penalty is taken from the capped value
5. Money above its maximum SHALL be dropped, with nothing in exchange
6. Each scoring step SHALL be settled, so a step that goes over a maximum is capped before the next step's amounts are added
7. Totals at or below their maximums SHALL settle exactly as before
8. THE Game_Store SHALL settle popularity and money whenever it changes them, including after each effect in the effect queue and after a purchase, so neither is ever outside its range
9. A guest type's cost SHALL be at most the popularity maximum, so every guest in the shop can be bought; a definition that costs more SHALL be rejected, whether registered in code or loaded from JSON

### Requirement 2: Showing the Maximums

**User Story:** As a player, I want to see how close I am to each maximum, so that I know when to spend.

#### Acceptance Criteria

1. THE Status_Pane SHALL show popularity as `{popularity} / {maximum}` and money as `{money} / {maximum}`, in both phases, in the same style as the trouble count

### Requirement 3: Scoring Order

**User Story:** As a player, I want a party's gains and losses applied in a fixed order, so that I can tell how the maximums and the money penalty will affect my score.

#### Acceptance Criteria

1. WHEN the player ends a party without a win, THE Game_Store SHALL apply, in order, settling after each step:
   1. the popularity guests gain (the sum of positive popularity values)
   2. the popularity guests lose (the sum of negative popularity values)
   3. the money guests gain
   4. Group_Bonus money
   5. Own_Bonus money
   6. the money guests lose
   7. Group_Bonus popularity
   8. Own_Bonus popularity
2. Every bonus SHALL be worked out from the finished party, as before; a bonus's amount goes in the step for its resource, whether positive or negative
3. Each type's Group_Bonus SHALL still be applied once, however many of its guests are in the party
4. WHEN a party busts or ends with a win, THE Game_Store SHALL score nothing, as before
