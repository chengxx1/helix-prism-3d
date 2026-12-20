import {
  FLOOR_SPACING,
  FLOORS_PER_STAGE,
  SECTOR_ARC,
  SECTORS_PER_FLOOR,
} from '../core/constants';
import { SeededRng } from '../core/random';
import { FloorSpec, SectorKind } from '../core/types';

function wrapSector(index: number): number {
  return ((index % SECTORS_PER_FLOOR) + SECTORS_PER_FLOOR) % SECTORS_PER_FLOOR;
}

/**
 * Generates one complete 15-floor stage + its Stage Clear finish platform (16 total rings).
 * Floor 0 guarantees safe landing around local angle 0 (under ball) and an inviting nearby gap.
 */
export function generateStageFloors(
  stage: number,
  startGlobalIndex: number,
  startY: number,
  rng: SeededRng,
): FloorSpec[] {
  const floors: FloorSpec[] = [];
  let prevGapStart = stage % 2 === 1 ? 2 : 8; // Nearby inviting opening on Floor 0

  for (let i = 0; i <= FLOORS_PER_STAGE; i += 1) {
    const globalIndex = startGlobalIndex + i;
    const y = startY - i * FLOOR_SPACING;

    // 15th floor (stageFloorIndex === 15): full 360° radiant Stage Clear dais
    if (i === FLOORS_PER_STAGE) {
      const sectors: SectorKind[] = Array.from({ length: SECTORS_PER_FLOOR }, () => 'safe');
      floors.push({
        globalIndex,
        stageFloorIndex: i,
        stage,
        y,
        sectors,
        isFinish: true,
        primaryGapLocalAngle: 0,
        oscillateSpeed: 0,
        oscillateAmp: 0,
      });
      continue;
    }

    const sectors: SectorKind[] = Array.from({ length: SECTORS_PER_FLOOR }, () => 'safe');

    if (i === 0) {
      // Stage entrance floor: ALWAYS safe around angle 0 (sectors 11, 0, 1), ZERO hazards,
      // and a crisp 3-sector (90°) gap right beside spawn so the player sees their first move immediately.
      const gapStart = stage % 2 === 1 ? 2 : 7;
      const gapLen = 3;
      for (let g = 0; g < gapLen; g += 1) {
        sectors[wrapSector(gapStart + g)] = 'gap';
      }
      prevGapStart = gapStart;

      const primaryGapLocalAngle = (wrapSector(gapStart) + gapLen * 0.5) * SECTOR_ARC;
      floors.push({
        globalIndex,
        stageFloorIndex: i,
        stage,
        y,
        sectors,
        isFinish: false,
        primaryGapLocalAngle: primaryGapLocalAngle % (Math.PI * 2),
        oscillateSpeed: 0,
        oscillateAmp: 0,
      });
      continue;
    }

    // Difficulty curve across stage & depth
    const progress = i / FLOORS_PER_STAGE;
    const difficulty = Math.min(1, (stage - 1) * 0.22 + progress * 0.45);

    // Gap width: 3 sectors (90°) early, 2 sectors (60°) later
    const gapLen = stage === 1 && i <= 6 ? 3 : rng() < 0.58 - difficulty * 0.35 ? 3 : 2;

    // Place next gap within a playable angular delta, weaving in inviting 2-floor Fever chutes!
    const wantsChute = (stage === 1 && i === 1) || rng() < 0.42;
    let deltaStep: number;
    if (wantsChute) {
      deltaStep = i === 1 && stage === 1 ? 0 : rng() < 0.48 ? 0 : rng() < 0.5 ? 1 : -1;
    } else {
      const dir = rng() < 0.5 ? 1 : -1;
      const mag = 2 + Math.floor(rng() * 3); // 60°..120°
      deltaStep = dir * mag;
    }
    const gapStart = wrapSector(prevGapStart + deltaStep);
    prevGapStart = gapStart;

    for (let g = 0; g < gapLen; g += 1) {
      sectors[wrapSector(gapStart + g)] = 'gap';
    }

    // Occasional opposite secondary gap for rhythmic variety
    const addDualGap = i >= 3 && rng() < 0.22 + (stage > 1 ? 0.08 : 0);
    if (addDualGap) {
      const oppStart = wrapSector(gapStart + 6);
      const oppLen = 2;
      for (let g = 0; g < oppLen; g += 1) {
        sectors[wrapSector(oppStart + g)] = 'gap';
      }
    }

    // Hazard segments: clearly telegraphed crimson-orange spiked sectors.
    // Always preserve at least 3 safe sectors for fair bounce recovery.
    const maxHazards =
      stage === 1
        ? i <= 3
          ? 1
          : i <= 9
            ? 2
            : 3
        : Math.min(4, 2 + Math.floor((stage - 1) * 0.6 + progress * 2));

    const safeIndices: number[] = [];
    for (let s = 0; s < SECTORS_PER_FLOOR; s += 1) {
      if (sectors[s] === 'safe') safeIndices.push(s);
    }

    const desiredHazards = Math.min(maxHazards, Math.max(1, safeIndices.length - 4));
    if (desiredHazards > 0 && safeIndices.length > 4) {
      // Group hazards into 1 or 2 clean visual clusters rather than noisy single-sector static
      const anchorIdx = safeIndices[Math.floor(rng() * safeIndices.length)];
      let placed = 0;
      for (let offset = 0; offset < SECTORS_PER_FLOOR && placed < desiredHazards; offset += 1) {
        const candidate = wrapSector(anchorIdx + offset);
        if (sectors[candidate] === 'safe') {
          // Ensure we never leave fewer than 4 safe sectors
          const remainingSafe = sectors.filter((k) => k === 'safe').length;
          if (remainingSafe <= 4) break;
          sectors[candidate] = 'hazard';
          placed += 1;
          // Occasionally split into a second cluster across the ring
          if (placed === 2 && desiredHazards >= 3 && rng() < 0.45) {
            const alt = wrapSector(candidate + 4);
            if (sectors[alt] === 'safe' && sectors.filter((k) => k === 'safe').length > 4) {
              sectors[alt] = 'hazard';
              placed += 1;
            }
          }
        }
      }
    }

    // Subtle slow oscillation on select floors in Stage 3+
    const shouldOscillate = stage >= 3 && i >= 4 && i % 4 === 0;
    const oscillateSpeed = shouldOscillate ? (0.55 + Math.min(0.6, (stage - 3) * 0.1)) : 0;
    const oscillateAmp = shouldOscillate ? 0.28 : 0;

    const primaryGapLocalAngle = ((wrapSector(gapStart) + gapLen * 0.5) * SECTOR_ARC) % (Math.PI * 2);

    floors.push({
      globalIndex,
      stageFloorIndex: i,
      stage,
      y,
      sectors,
      isFinish: false,
      primaryGapLocalAngle,
      oscillateSpeed,
      oscillateAmp,
    });
  }

  return floors;
}
