# Implementation Plan: Resource Limits

## Overview

Add the maximums to state and cap in `settle`, settle every write, then score in the eight-step order and show the maximums in the status pane.

## Tasks

- [x] 1. Maximums and settle
  - [x] 1.1 Add `maxPopularity` (65) and `maxMoney` (30) to `GameStoreState`, `initialState` and `initializeGame`
    - _Requirements: 1.1, 1.2_
  - [x] 1.2 Cap in `settle`, before the money penalty, and pass the maximums from each `settle` call in `advancePhase`
    - _Requirements: 1.3–1.7_
  - [x] 1.3 Store unit tests: caps from scoring and bonuses, the penalty taken from the cap, money over 30 dropped, an early cap not credited to a later step, maximums on initialize and reset
    - _Requirements: 1.1–1.7_
  - [x] 1.4 Fix existing tests that now go over a maximum
  - [x] 1.5 Add `settleTotals` and route every write of popularity or money through it: scoring, the effect queue's commit, purchases
    - _Requirements: 1.8_
  - [x] 1.6 Store tests with test-only entrance effects; keep purchase tests' starting totals within the maximums
    - _Requirements: 1.8_
  - [x] 1.7 Share the maximums as `MAX_POPULARITY` and `MAX_MONEY`, and reject guest type costs above the popularity maximum in `validateGuestType` and the JSON check; unit and property tests
    - _Requirements: 1.9_

- [x] 2. Checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 3. Scoring order
  - [x] 3.1 Add `guestAmounts` and score in eight settled steps, with bonuses worked out up front on scratch contexts
    - _Requirements: 3.1–3.4_
  - [x] 3.2 Add `expectedScore` to `testing/scoring.ts` and use it in the scoring property tests, with starting totals and parties that reach the maximums and the penalty; property tests 1 and 2
    - **Property 1: Settled Totals Stay in Range** — **Validates: Requirements 1.3, 1.6**
    - **Property 2: Scoring Follows the Scoring Order** — **Validates: Requirements 1.3, 1.4, 1.6, 3.1–3.3**
  - [x] 3.3 Store unit tests for each ordering rule; update tests that relied on the old three steps
    - _Requirements: 3.1–3.3_

- [x] 4. Status pane
  - [x] 4.1 Show popularity and money as `{value} / {maximum}`
    - _Requirements: 2.1_
  - [x] 4.2 Status pane unit tests for both values in both phases; update tests that read the counts
    - _Requirements: 2.1_

- [x] 5. Ship
  - [x] 5.1 Update `product.md` and clear Resource limits from the scratchpad
    - _Requirements: 1.1–1.5, 2.1, 3.1_

- [x] 6. Final checkpoint — Ensure all tests pass and `ng build` succeeds
  - Ensure all tests pass, ask the user if questions arise.
