export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type LayoutMode = 'landscape' | 'portrait';

export type SectorKind = 'safe' | 'hazard' | 'gap';

export interface FloorSpec {
  /** Global 0-based floor index within the run */
  globalIndex: number;
  /** 0..14 regular floors, 15 = stage finish dais */
  stageFloorIndex: number;
  /** 1-based stage number */
  stage: number;
  /** World Y center of the platform */
  y: number;
  /** 12 angular sectors of 30 degrees each */
  sectors: SectorKind[];
  /** True for the 15th floor stage-clear platform */
  isFinish: boolean;
  /** Primary gap center in local tower angle [0, 2*PI) */
  primaryGapLocalAngle: number;
  /** Optional subtle autonomous oscillation speed (rad/s) for higher stages */
  oscillateSpeed: number;
  oscillateAmp: number;
}

export interface StagePalette {
  name: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  fogColor: number;
  columnColor: number;
  columnEmissive: number;
  safeColor: number;
  safeEmissive: number;
  safeRimColor: number;
  hazardColor: number;
  hazardEmissive: number;
  finishColor: number;
  finishEmissive: number;
  accentLight: number;
  rimLight: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  stage: number;
  bestStage: number;
  stageProgress: number;
  stageGoal: number;
  floorsCleared: number;
  streak: number;
  feverActive: boolean;
  pausedByHost: boolean;
  layoutMode: LayoutMode;
}

export interface GameDebugSnapshot {
  phase: GamePhase;
  score: number;
  bestScore: number;
  stage: number;
  floorsCleared: number;
  streak: number;
  feverActive: boolean;
  towerAngle: number;
  ballY: number;
  currentFloorGapAngle: number;
  pausedByHost: boolean;
  layoutMode: LayoutMode;
}

export interface CalloutEvent {
  text: string;
  tone: 'combo' | 'fever' | 'stage' | 'danger';
}

declare global {
  interface Window {
    __gameDebug?: () => GameDebugSnapshot;
  }
}
