import { StagePalette } from './types';

export const SECTORS_PER_FLOOR = 12;
export const SECTOR_ARC = (Math.PI * 2) / SECTORS_PER_FLOOR;
export const FLOORS_PER_STAGE = 15;

// Tower geometry (world units)
export const COLUMN_RADIUS = 0.94;
export const RING_INNER_RADIUS = 1.02;
export const RING_OUTER_RADIUS = 2.68;
export const PLATFORM_HEIGHT = 0.42;
export const FLOOR_SPACING = 3.25;

// Orb geometry & physics
export const BALL_ORBIT_RADIUS = 1.92;
export const BALL_RADIUS = 0.35;
export const GRAVITY = -34.5;
export const BOUNCE_VELOCITY = 11.45;
export const SMASH_REBOUND_VELOCITY = 10.2;
export const STAGE_CLEAR_BOUNCE_VELOCITY = 12.6;
export const MAX_FALL_SPEED = -22.0;

// Controls
export const KEY_ROTATE_SPEED = 3.35; // rad/s
export const DRAG_SENSITIVITY_LANDSCAPE = 0.0095;
export const DRAG_SENSITIVITY_PORTRAIT = 0.0135;
export const FEVER_STREAK_THRESHOLD = 2;

// Fixed physics substep
export const MAX_FRAME_DT = 0.05;
export const MAX_PHYSICS_SUBSTEP = 1 / 120;

export const STAGE_PALETTES: StagePalette[] = [
  {
    name: 'Twilight Prism',
    skyTop: '#08071b',
    skyMid: '#181140',
    skyBottom: '#0f2c4c',
    fogColor: 0x111536,
    columnColor: 0x3d2e7c,
    columnEmissive: 0x1c144e,
    safeColor: 0x06d4f2,
    safeEmissive: 0x045573,
    safeRimColor: 0x8efaff,
    hazardColor: 0xff1e44,
    hazardEmissive: 0xb81608,
    finishColor: 0xfbbf24,
    finishEmissive: 0x854d0e,
    accentLight: 0x22d3ee,
    rimLight: 0xa78bfa,
  },
  {
    name: 'Aurora Emerald',
    skyTop: '#061321',
    skyMid: '#0e2d45',
    skyBottom: '#0d474a',
    fogColor: 0x0b2236,
    columnColor: 0x264878,
    columnEmissive: 0x0f274a,
    safeColor: 0x14ebb6,
    safeEmissive: 0x056b58,
    safeRimColor: 0x8affdf,
    hazardColor: 0xff2c45,
    hazardEmissive: 0xb41d09,
    finishColor: 0xfde047,
    finishEmissive: 0x854d0e,
    accentLight: 0x34d399,
    rimLight: 0x60a5fa,
  },
  {
    name: 'Velvet Nebula',
    skyTop: '#120624',
    skyMid: '#2a104a',
    skyBottom: '#1a2e5c',
    fogColor: 0x1e0e3b,
    columnColor: 0x4b287c,
    columnEmissive: 0x24104d,
    safeColor: 0x38d9ff,
    safeEmissive: 0x1c4f94,
    safeRimColor: 0xa5f3fc,
    hazardColor: 0xff2b3e,
    hazardEmissive: 0xb81a0c,
    finishColor: 0xfbbf24,
    finishEmissive: 0x92400e,
    accentLight: 0x818cf8,
    rimLight: 0xf472b6,
  },
  {
    name: 'Glacier Solstice',
    skyTop: '#060f24',
    skyMid: '#122952',
    skyBottom: '#16456b',
    fogColor: 0x0e2042,
    columnColor: 0x243b6b,
    columnEmissive: 0x102247,
    safeColor: 0x3bf0ff,
    safeEmissive: 0x0c598c,
    safeRimColor: 0xcffafe,
    hazardColor: 0xff2240,
    hazardEmissive: 0xb31b0b,
    finishColor: 0xfacc15,
    finishEmissive: 0x854d0e,
    accentLight: 0x38bdf8,
    rimLight: 0xc084fc,
  },
  {
    name: 'Solar Eclipse',
    skyTop: '#140821',
    skyMid: '#2e1345',
    skyBottom: '#133b54',
    fogColor: 0x211138,
    columnColor: 0x3b235c,
    columnEmissive: 0x1f1038,
    safeColor: 0x1be6d4,
    safeEmissive: 0x076870,
    safeRimColor: 0x99f6e4,
    hazardColor: 0xff213c,
    hazardEmissive: 0xc2200a,
    finishColor: 0xfbbf24,
    finishEmissive: 0x9a3412,
    accentLight: 0x2dd4bf,
    rimLight: 0xfb923c,
  },
];

export function getStagePalette(stage: number): StagePalette {
  const idx = Math.max(0, stage - 1) % STAGE_PALETTES.length;
  return STAGE_PALETTES[idx];
}
