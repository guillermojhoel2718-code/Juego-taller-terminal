export type GameScreen = 'title' | 'playing' | 'paused' | 'gameover';

export type GamePhase = 'warmup' | 'course' | 'overtime';

export type ObstacleKind = 'bench' | 'barrier' | 'pergola' | 'tree' | 'bollard';

export type GestureName = 'ninguno' | 'saltar' | 'agacharse' | 'izquierda' | 'derecha';

export type SwipeDirection = 'up' | 'down' | 'left' | 'right';

export type VisionStatus = 'off' | 'loading' | 'active' | 'error';

export interface PlayerStateSnapshot {
  lane: number; // -1 (interior), 0 (centro), 1 (exterior)
  laneOffset: number;
  theta: number;
  x: number;
  y: number;
  z: number;
  isJumping: boolean;
  isDucking: boolean;
  speed: number;
}

export interface GameStateSnapshot {
  screen: GameScreen;
  phase: GamePhase;
  score: number;
  bestScore: number;
  distance: number;
  bestDistance: number;
  lap: number;
  lapsCompleted: number;
  combo: number;
  maxCombo: number;
  timeRemaining: number;
  lives: number;
  tokensCollected: number;
  dodgesCount: number;
  cvActive: boolean;
  cvGesture: GestureName;
  complexLoaded: boolean;
  player: PlayerStateSnapshot;
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startGame(skipWarmup?: boolean): void;
  resetRun(skipWarmup?: boolean): void;
  triggerAction(action: 'jump' | 'duck' | 'left' | 'right'): void;
}

export interface SavedRecords {
  bestScore: number;
  bestDistance: number;
  paletteIndex: number;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
