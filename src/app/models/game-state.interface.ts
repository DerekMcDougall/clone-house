import { GamePhase } from './game-phase.enum';

// The most popularity and money a player can hold
export const MAX_POPULARITY = 65;
export const MAX_MONEY = 30;

export interface GameState {
  currentTurn: number;      // 1-indexed current turn
  currentPhase: GamePhase;  // Current phase in the turn
  totalTurns: number;       // Total turns configured for game
  isGameComplete: boolean;  // Whether game has ended
  popularity: number;       // Non-negative integer tracking social standing
  money: number;            // Non-negative integer tracking wealth
  baseTroubleLimit: number;              // Permanent trouble limit (default 2)
}
