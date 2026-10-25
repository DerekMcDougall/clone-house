# Implementation Plan: Resource Limits

## Overview

Add the maximums to state and cap in `settle`, then show them in the status pane.

## Tasks

- [x] 1. Maximums and settle
  - [x] 1.1 Add `maxPopularity` (65) and `maxMoney` (30) to `GameStoreState`, `initialState` and `initializeGame`
    - _Requirements: 1.1, 1.2_
  - [x] 1.2 Cap in `settle`, before the money penalty, and pass the maximums from each `settle` call in `advancePhase`
    - _Requirements: 1.3–1.7_
  - [x] 1.3 Store unit tests: caps from normal scoring and bonuses, the penalty taken from the cap, money over 30 dropped, a step-1 cap not credited to step 2, maximums on initialize and reset
    - _Requirements: 1.1–1.7_
  - [x] 1.4 Cap the `settle` model in the scoring spec and widen the scoring property tests so some runs go over; property tests 1 and 2
    - **Property 1: Settled Totals Stay in Range** — **Validates: Requirements 1.3, 1.6**
    - **Property 2: Scoring Matches the Capped Settle** — **Validates: Requirements 1.3, 1.4, 1.6, 1.7**
  - [x] 1.5 Fix existing tests that now go over a maximum
  - [x] 1.6 Add `settleTotals` and route every write of popularity or money through it: scoring, the effect queue's commit, purchases
    - _Requirements: 1.8_
  - [x] 1.7 Store tests with test-only entrance effects; keep purchase tests' starting totals within the maximums
    - _Requirements: 1.8_

- [x] 2. Checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 3. Status pane
  - [x] 3.1 Show popularity and money as `{value} / {maximum}`
    - _Requirements: 2.1_
  - [x] 3.2 Status pane unit tests for both values in both phases; update tests that read the counts
    - _Requirements: 2.1_

- [x] 4. Ship
  - [x] 4.1 Update `product.md` and clear Resource limits from the scratchpad
    - _Requirements: 1.1–1.5, 2.1_

- [x] 5. Final checkpoint — Ensure all tests pass and `ng build` succeeds
  - Ensure all tests pass, ask the user if questions arise.
