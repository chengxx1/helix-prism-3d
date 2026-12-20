import * as THREE from 'three';
import { soundEngine } from '../audio/soundEngine';
import {
  BALL_ORBIT_RADIUS,
  BALL_RADIUS,
  BOUNCE_VELOCITY,
  DRAG_SENSITIVITY_LANDSCAPE,
  DRAG_SENSITIVITY_PORTRAIT,
  FEVER_STREAK_THRESHOLD,
  FLOOR_SPACING,
  FLOORS_PER_STAGE,
  getStagePalette,
  GRAVITY,
  KEY_ROTATE_SPEED,
  MAX_FALL_SPEED,
  MAX_FRAME_DT,
  MAX_PHYSICS_SUBSTEP,
  PLATFORM_HEIGHT,
  RING_INNER_RADIUS,
  RING_OUTER_RADIUS,
  SECTOR_ARC,
  SECTORS_PER_FLOOR,
  SMASH_REBOUND_VELOCITY,
  STAGE_CLEAR_BOUNCE_VELOCITY,
} from '../core/constants';
import {
  easeOutBack,
  easeOutCubic,
  FovPunchController,
  HitstopController,
  ShakeRig,
  TweenManager,
} from '../core/feel';
import { createSeededRandom, SeededRng } from '../core/random';
import {
  CalloutEvent,
  FloorSpec,
  GameDebugSnapshot,
  GamePhase,
  HudSnapshot,
  LayoutMode,
  SectorKind,
  StagePalette,
} from '../core/types';
import { GeometryFactory } from './geometryFactory';
import { generateStageFloors } from './towerGenerator';

const TWO_PI = Math.PI * 2;

function normalizeAngle(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

function normalizeSignedAngle(rad: number): number {
  let a = normalizeAngle(rad);
  if (a > Math.PI) a -= TWO_PI;
  return a;
}

interface FloorMaterials {
  safeMat: THREE.MeshStandardMaterial;
  safeRimMat: THREE.MeshStandardMaterial;
  hazardMat: THREE.MeshStandardMaterial;
  hazardSpikeMat: THREE.MeshStandardMaterial;
  finishMat: THREE.MeshStandardMaterial;
  finishRingMat: THREE.MeshStandardMaterial;
}

interface ActiveFloor {
  spec: FloorSpec;
  group: THREE.Group;
  extraAngle: number;
  cleared: boolean;
  shattered: boolean;
  inGapPass: boolean;
  materials: FloorMaterials;
}

interface ActiveShard {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface ActiveSpark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  baseScale: number;
}

interface ActiveSplash {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

interface ActiveRipple {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxScale: number;
}

export interface HelixGameCallbacks {
  onStateChange: (snapshot: HudSnapshot) => void;
  onScoreProgress: (score: number, bestScore: number, stage: number, floorsCleared: number, isNewBest: boolean) => void;
  onStageClear: (stageCompleted: number, score: number, bestScore: number, floorsCleared: number) => void;
  onGameOver: (score: number, bestScore: number, stage: number, floorsCleared: number) => void;
  onCallout: (event: CalloutEvent) => void;
  onFlash: (color: 'gold' | 'crimson' | 'cyan') => void;
  onLayoutChange: (mode: LayoutMode) => void;
}

export class HelixGame {
  private readonly host: HTMLElement;
  private readonly callbacks: HelixGameCallbacks;
  private readonly geo: GeometryFactory;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly fog: THREE.FogExp2;

  private readonly towerGroup: THREE.Group;
  private readonly fxGroup: THREE.Group;
  private readonly columnGroup: THREE.Group;
  private readonly columnMat: THREE.MeshStandardMaterial;
  private readonly columnVeinMat: THREE.MeshStandardMaterial;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly orbLight: THREE.PointLight;

  private readonly orb: ReturnType<GeometryFactory['buildHeroOrb']>;
  private readonly trailMeshes: THREE.Mesh[] = [];
  private readonly trailMats: THREE.MeshBasicMaterial[] = [];
  private readonly trailHistoryY: number[] = [];

  private readonly dustPoints: THREE.Points;
  private readonly dustBaseY: Float32Array;
  private skyTexture: THREE.CanvasTexture | null = null;

  // Feel & juice controllers
  private readonly tweens = new TweenManager();
  private readonly shakeRig = new ShakeRig();
  private readonly hitstop = new HitstopController();
  private readonly fovPunch = new FovPunchController();

  // Simulation state
  private rng: SeededRng = createSeededRandom(0x13579bdf);
  private runCounter = 0;
  private phase: GamePhase = 'title';
  private phaseBeforeHostPause: GamePhase = 'title';
  private pausedByHost = false;
  private isDying = false;
  private deathTimer = 0;

  private score = 0;
  private bestScore = 0;
  private bestStage = 1;
  private stage = 1;
  private stageFloorProgress = 0;
  private floorsCleared = 0;
  private streak = 0;
  private feverActive = false;

  private towerAngle = 0;
  private ballY = 1.6;
  private ballVelY = 0;
  private cameraAnchorY = 0;
  private cameraCurrentY = 0;
  private elapsedGameTime = 0;

  // Responsive framing state
  private layoutMode: LayoutMode = 'landscape';
  private baseFov = 46;
  private camZ = 12.2;
  private camYOffset = 4.6;
  private camLookYOffset = -1.7;

  // Floors & active VFX pools
  private floors: ActiveFloor[] = [];
  private activeFloorCursor = 0;
  private nextGlobalFloorIndex = 0;
  private nextStageStartY = 0;
  private currentPalette: StagePalette = getStagePalette(1);

  private readonly shards: ActiveShard[] = [];
  private readonly sparks: ActiveSpark[] = [];
  private readonly splashes: ActiveSplash[] = [];
  private readonly ripples: ActiveRipple[] = [];
  private readonly sparkMaterials = new Map<number, THREE.MeshBasicMaterial>();
  private readonly stageMaterials: FloorMaterials[] = [];

  // Input state
  private pointerActive = false;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private keyLeft = false;
  private keyRight = false;

  // Loop
  private rafId: number | null = null;
  private lastFrameMs = 0;

  constructor(host: HTMLElement, callbacks: HelixGameCallbacks) {
    this.host = host;
    this.callbacks = callbacks;
    this.geo = new GeometryFactory();

    // WebGLRenderer configured for crisp AA & headless Chrome WebGL reliability
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    this.host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(this.currentPalette.fogColor, 0.022);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.2, 120);

    // Dynamic twilight lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xbceeff, 0x1a103d, 1.15);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff5e4, 1.85);
    this.keyLight.position.set(7.5, 14, 10.5);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(this.currentPalette.rimLight, 1.15);
    this.rimLight.position.set(-8, 4, -6);
    this.scene.add(this.rimLight);

    this.orbLight = new THREE.PointLight(0x7ef9ff, 2.4, 9.5, 1.6);
    this.scene.add(this.orbLight);

    // Scene groups
    this.towerGroup = new THREE.Group();
    this.scene.add(this.towerGroup);

    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);

    // Central crystalline column
    this.columnMat = new THREE.MeshStandardMaterial({
      color: this.currentPalette.columnColor,
      emissive: this.currentPalette.columnEmissive,
      emissiveIntensity: 0.72,
      roughness: 0.18,
      metalness: 0.62,
      flatShading: true,
    });
    this.columnVeinMat = new THREE.MeshStandardMaterial({
      color: this.currentPalette.safeRimColor,
      emissive: this.currentPalette.accentLight,
      emissiveIntensity: 0.88,
      roughness: 0.15,
      metalness: 0.3,
    });
    this.columnGroup = this.geo.buildCentralColumn(96, this.columnMat, this.columnVeinMat);
    this.towerGroup.add(this.columnGroup);

    // Radiant golden-cyan energy orb
    this.orb = this.geo.buildHeroOrb();
    this.orb.root.position.set(0, this.ballY, BALL_ORBIT_RADIUS);
    this.scene.add(this.orb.root);

    // Downward luminous energy trail pool
    const trailCount = 11;
    for (let i = 0; i < trailCount; i += 1) {
      const tMat = new THREE.MeshBasicMaterial({
        color: 0x5ef4ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const tMesh = new THREE.Mesh(this.geo.trailGeo, tMat);
      tMesh.visible = false;
      this.scene.add(tMesh);
      this.trailMeshes.push(tMesh);
      this.trailMats.push(tMat);
      this.trailHistoryY.push(this.ballY);
    }

    // Floating ambient twilight prism dust motes
    const dustSetup = this.createAmbientDust();
    this.dustPoints = dustSetup.points;
    this.dustBaseY = dustSetup.baseY;
    this.scene.add(this.dustPoints);

    // Apply initial twilight theme & tower layout
    this.applyStagePalette(1);
    this.buildFreshTowerRun(1);
    this.handleResize();
    this.bindEvents();
    this.installDebugHook();
    this.updateCameraTransform(0.016);
    this.emitHudState();
  }

  private createAmbientDust(): { points: THREE.Points; baseY: Float32Array } {
    const count = 110;
    const positions = new Float32Array(count * 3);
    const baseY = new Float32Array(count);
    const dustRng = createSeededRandom(0x77aa55cc);

    for (let i = 0; i < count; i += 1) {
      const ang = dustRng() * TWO_PI;
      const rad = 3.8 + dustRng() * 8.5;
      const y = (dustRng() - 0.5) * 34;
      positions[i * 3] = Math.cos(ang) * rad;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(ang) * rad - 2.0;
      baseY[i] = y;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      size: 0.34,
      map: this.geo.glowTexture,
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const points = new THREE.Points(geometry, material);
    return { points, baseY };
  }

  private applyStagePalette(stageNum: number): void {
    const pal = getStagePalette(stageNum);
    this.currentPalette = pal;

    if (this.skyTexture) {
      this.skyTexture.dispose();
    }
    this.skyTexture = this.geo.createTwilightSkyTexture(pal);
    this.scene.background = this.skyTexture;
    this.fog.color.setHex(pal.fogColor);

    this.columnMat.color.setHex(pal.columnColor);
    this.columnMat.emissive.setHex(pal.columnEmissive);
    this.columnVeinMat.color.setHex(pal.safeRimColor);
    this.columnVeinMat.emissive.setHex(pal.accentLight);

    this.rimLight.color.setHex(pal.rimLight);
    if (!this.feverActive) {
      this.orbLight.color.setHex(pal.accentLight);
    }
  }

  private createStageMaterials(pal: StagePalette): FloorMaterials {
    const mats: FloorMaterials = {
      safeMat: new THREE.MeshStandardMaterial({
        color: pal.safeColor,
        emissive: pal.safeEmissive,
        emissiveIntensity: 0.52,
        roughness: 0.22,
        metalness: 0.32,
      }),
      safeRimMat: new THREE.MeshStandardMaterial({
        color: pal.safeRimColor,
        emissive: pal.accentLight,
        emissiveIntensity: 1.05,
        roughness: 0.16,
        metalness: 0.4,
      }),
      hazardMat: new THREE.MeshStandardMaterial({
        color: pal.hazardColor,
        emissive: pal.hazardEmissive,
        emissiveIntensity: 1.15,
        roughness: 0.2,
        metalness: 0.28,
      }),
      hazardSpikeMat: new THREE.MeshStandardMaterial({
        color: 0xff9a3c,
        emissive: 0xff2a1a,
        emissiveIntensity: 1.55,
        roughness: 0.14,
        metalness: 0.35,
        flatShading: true,
      }),
      finishMat: new THREE.MeshStandardMaterial({
        color: pal.finishColor,
        emissive: pal.finishEmissive,
        emissiveIntensity: 0.9,
        roughness: 0.18,
        metalness: 0.55,
      }),
      finishRingMat: new THREE.MeshStandardMaterial({
        color: 0xfff8c5,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.35,
        roughness: 0.15,
        metalness: 0.45,
      }),
    };
    this.stageMaterials.push(mats);
    return mats;
  }

  private buildFloorMesh(spec: FloorSpec, mats: FloorMaterials): ActiveFloor {
    const group = new THREE.Group();
    group.position.y = spec.y;

    if (spec.isFinish) {
      const dais = new THREE.Mesh(this.geo.finishRingGeo, mats.finishMat);
      group.add(dais);

      const glowRing = new THREE.Mesh(this.geo.finishAccentRingGeo, mats.finishRingMat);
      glowRing.position.y = PLATFORM_HEIGHT * 0.54;
      group.add(glowRing);

      // Decorative radiant crystal beacons around the finish dais
      for (let i = 0; i < 6; i += 1) {
        const ang = (i * TWO_PI) / 6;
        const crystal = new THREE.Mesh(this.geo.hazardSpikeGeo, mats.finishRingMat);
        crystal.scale.set(0.85, 1.1, 0.85);
        crystal.position.set(
          Math.sin(ang) * (RING_OUTER_RADIUS - 0.12),
          PLATFORM_HEIGHT * 0.55,
          Math.cos(ang) * (RING_OUTER_RADIUS - 0.12),
        );
        group.add(crystal);
      }
    } else {
      for (let s = 0; s < SECTORS_PER_FLOOR; s += 1) {
        const kind = spec.sectors[s];
        if (kind === 'gap') continue;

        const sectorPivot = new THREE.Group();
        sectorPivot.rotation.y = s * SECTOR_ARC;
        sectorPivot.userData = { sectorIndex: s, kind };

        const wedge = new THREE.Mesh(
          this.geo.sectorGeo,
          kind === 'hazard' ? mats.hazardMat : mats.safeMat,
        );
        sectorPivot.add(wedge);

        if (kind === 'safe') {
          const rim = new THREE.Mesh(this.geo.sectorRimGeo, mats.safeRimMat);
          rim.position.y = PLATFORM_HEIGHT * 0.36;
          sectorPivot.add(rim);
        } else {
          // Raised high-contrast prism hazard spikes so danger reads instantly
          const midAlpha = SECTOR_ARC * 0.5;
          const radii = [RING_INNER_RADIUS + 0.48, (RING_INNER_RADIUS + RING_OUTER_RADIUS) * 0.56, RING_OUTER_RADIUS - 0.34];
          for (let k = 0; k < radii.length; k += 1) {
            const r = radii[k];
            const spike = new THREE.Mesh(this.geo.hazardSpikeGeo, mats.hazardSpikeMat);
            const a = midAlpha + (k === 1 ? 0 : k === 0 ? -0.09 : 0.09);
            spike.position.set(Math.sin(a) * r, PLATFORM_HEIGHT * 0.44, Math.cos(a) * r);
            spike.rotation.y = a + Math.PI / 4;
            spike.scale.setScalar(k === 1 ? 1.05 : 0.82);
            sectorPivot.add(spike);
          }
        }

        group.add(sectorPivot);
      }
    }

    this.towerGroup.add(group);
    return {
      spec,
      group,
      extraAngle: 0,
      cleared: false,
      shattered: false,
      inGapPass: false,
      materials: mats,
    };
  }

  private clearAllFloorsAndFx(): void {
    for (const f of this.floors) {
      this.towerGroup.remove(f.group);
    }
    this.floors = [];

    for (const s of this.shards) {
      this.fxGroup.remove(s.mesh);
    }
    this.shards.length = 0;

    for (const sp of this.sparks) {
      this.fxGroup.remove(sp.mesh);
    }
    this.sparks.length = 0;

    for (const spl of this.splashes) {
      spl.mesh.parent?.remove(spl.mesh);
      spl.mat.dispose();
    }
    this.splashes.length = 0;

    for (const r of this.ripples) {
      this.fxGroup.remove(r.mesh);
      r.mat.dispose();
    }
    this.ripples.length = 0;

    for (const mats of this.stageMaterials) {
      mats.safeMat.dispose();
      mats.safeRimMat.dispose();
      mats.hazardMat.dispose();
      mats.hazardSpikeMat.dispose();
      mats.finishMat.dispose();
      mats.finishRingMat.dispose();
    }
    this.stageMaterials.length = 0;
  }

  private appendStageFloors(stageNum: number, alignSafeUnderCurrentAngle: boolean): void {
    const pal = getStagePalette(stageNum);
    const mats = this.createStageMaterials(pal);
    const specs = generateStageFloors(stageNum, this.nextGlobalFloorIndex, this.nextStageStartY, this.rng);

    // When seamlessly entering Stage N+1 mid-run, rotate Floor 0's sector array so the
    // ball's current towerAngle is guaranteed to land on a safe prism pad with a nearby gap!
    if (alignSafeUnderCurrentAngle && specs.length > 0) {
      const f0 = specs[0];
      const safeUnderSector = Math.floor(normalizeAngle(-this.towerAngle) / SECTOR_ARC) % SECTORS_PER_FLOOR;
      const rotated: SectorKind[] = Array.from({ length: SECTORS_PER_FLOOR }, () => 'safe');
      // Copy original pattern shifted so sector 0 lands at safeUnderSector
      for (let i = 0; i < SECTORS_PER_FLOOR; i += 1) {
        const dst = (i + safeUnderSector) % SECTORS_PER_FLOOR;
        rotated[dst] = f0.sectors[i];
      }
      f0.sectors = rotated;
      f0.primaryGapLocalAngle = normalizeAngle(f0.primaryGapLocalAngle + safeUnderSector * SECTOR_ARC);
    }

    for (const spec of specs) {
      this.floors.push(this.buildFloorMesh(spec, mats));
    }

    this.nextGlobalFloorIndex += specs.length;
    this.nextStageStartY -= specs.length * FLOOR_SPACING;
  }

  private buildFreshTowerRun(stageNum: number): void {
    this.clearAllFloorsAndFx();
    this.tweens.clear();
    this.shakeRig.reset();
    this.hitstop.reset();
    this.fovPunch.reset();

    this.runCounter += 1;
    // Deterministic seed per run so floor layouts are fair, varied, and reproducible
    this.rng = createSeededRandom(0x2026a55a ^ (this.runCounter * 0x9e3779b1));

    this.stage = stageNum;
    this.stageFloorProgress = 0;
    this.score = 0;
    this.floorsCleared = 0;
    this.streak = 0;
    this.feverActive = false;
    this.isDying = false;
    this.deathTimer = 0;

    this.towerAngle = 0;
    this.towerGroup.rotation.y = 0;
    this.activeFloorCursor = 0;
    this.nextGlobalFloorIndex = 0;
    this.nextStageStartY = 0;

    this.applyStagePalette(stageNum);
    this.appendStageFloors(stageNum, false);

    // Position orb neatly above Floor 0 safe surface
    const floor0Top = PLATFORM_HEIGHT * 0.5;
    this.ballY = floor0Top + BALL_RADIUS + 1.45;
    this.ballVelY = -1.5;
    this.cameraAnchorY = floor0Top + 0.5;
    this.cameraCurrentY = this.cameraAnchorY;

    this.orb.root.visible = true;
    this.orb.visual.scale.set(1, 1, 1);
    this.orb.root.position.set(0, this.ballY, BALL_ORBIT_RADIUS);
    this.setFeverVisuals(false);

    for (let i = 0; i < this.trailHistoryY.length; i += 1) {
      this.trailHistoryY[i] = this.ballY;
      this.trailMeshes[i].visible = false;
    }

    this.columnGroup.position.y = this.cameraAnchorY - 22;
  }

  public setInitialProgress(bestScore: number, bestStage: number): void {
    this.bestScore = Math.max(this.bestScore, Math.floor(bestScore));
    this.bestStage = Math.max(this.bestStage, Math.floor(bestStage));
    this.emitHudState();
  }

  public startGame(): void {
    if (this.pausedByHost) return;
    soundEngine.unlock();
    soundEngine.playUiClick();
    this.buildFreshTowerRun(1);
    this.phase = 'playing';
    this.emitHudState();
  }

  public restartGame(): void {
    if (this.pausedByHost) return;
    soundEngine.unlock();
    soundEngine.playUiClick();
    this.buildFreshTowerRun(1);
    this.phase = 'playing';
    this.emitHudState();
  }

  public toggleUserPause(): void {
    if (this.pausedByHost) return;
    if (this.phase === 'playing') {
      soundEngine.playUiClick();
      this.phase = 'paused';
      this.clearInputs();
      this.emitHudState();
    } else if (this.phase === 'paused') {
      soundEngine.unlock();
      soundEngine.playUiClick();
      this.phase = 'playing';
      this.lastFrameMs = performance.now();
      this.emitHudState();
    }
  }

  public resumeFromUserPause(): void {
    if (this.pausedByHost) return;
    if (this.phase !== 'paused') return;
    soundEngine.unlock();
    soundEngine.playUiClick();
    this.phase = 'playing';
    this.lastFrameMs = performance.now();
    this.emitHudState();
  }

  public setHostPaused(paused: boolean): void {
    if (paused) {
      if (this.pausedByHost) return;
      this.phaseBeforeHostPause = this.phase;
      this.pausedByHost = true;
      this.phase = 'paused';
      this.clearInputs();
      soundEngine.setHostPaused(true);
      this.emitHudState();
    } else {
      if (!this.pausedByHost) return;
      this.pausedByHost = false;
      this.phase = this.phaseBeforeHostPause;
      this.lastFrameMs = performance.now();
      soundEngine.setHostPaused(false);
      this.emitHudState();
    }
  }

  private clearInputs(): void {
    this.pointerActive = false;
    this.activePointerId = null;
    this.keyLeft = false;
    this.keyRight = false;
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number): void => {
      this.rafId = window.requestAnimationFrame(tick);
      const rawDt = Math.max(0, (nowMs - this.lastFrameMs) / 1000);
      this.lastFrameMs = nowMs;
      const realDelta = Math.min(rawDt, MAX_FRAME_DT);
      this.update(realDelta);
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public renderOnce(): void {
    this.updateCameraTransform(0.016);
    this.renderer.render(this.scene, this.camera);
  }

  private update(realDelta: number): void {
    // When host-paused or user-paused, freeze simulation completely
    if (this.phase === 'paused' || this.pausedByHost) {
      return;
    }

    // Live animated backdrop on Title screen
    if (this.phase === 'title') {
      this.elapsedGameTime += realDelta;
      this.towerAngle = normalizeSignedAngle(this.towerAngle + realDelta * 0.28);
      this.towerGroup.rotation.y = this.towerAngle;

      // Gentle rhythmic demo bounce on Floor 0
      const floor0Top = PLATFORM_HEIGHT * 0.5;
      const bouncePhase = Math.abs(Math.sin(this.elapsedGameTime * 4.4));
      this.ballY = floor0Top + BALL_RADIUS + bouncePhase * 1.65;
      this.orb.root.position.set(0, this.ballY, BALL_ORBIT_RADIUS);
      this.orb.haloMesh.rotation.z += realDelta * 2.2;
      this.orb.haloMesh.rotation.y += realDelta * 1.4;
      this.orbLight.position.set(0, this.ballY + 0.5, BALL_ORBIT_RADIUS + 0.8);

      const squashAmount = bouncePhase < 0.14 ? 0.78 + (bouncePhase / 0.14) * 0.22 : 1 + bouncePhase * 0.1;
      const xz = 1 / Math.sqrt(squashAmount);
      this.orb.visual.scale.set(xz, squashAmount, xz);

      this.updateTrail(realDelta);
      this.updateAmbientDust(realDelta);
      this.updateCameraTransform(realDelta);
      return;
    }

    // Hitstop scales gameplay delta while camera, shake, tweens, and VFX stay responsive on realDelta
    const timeScale = this.hitstop.getScale(realDelta);
    const gameplayDelta = realDelta * timeScale;
    soundEngine.setDuck(timeScale < 0.5 ? 0.55 : 1);

    this.elapsedGameTime += gameplayDelta;

    // Handle active death shatter sequence before presenting Game Over modal
    if (this.isDying) {
      this.deathTimer -= realDelta;
      this.updateVfx(realDelta);
      this.tweens.update(realDelta);
      this.updateAmbientDust(realDelta);
      this.updateCameraTransform(realDelta);
      if (this.deathTimer <= 0) {
        this.isDying = false;
        this.phase = 'gameover';
        this.emitHudState();
        this.callbacks.onGameOver(this.score, this.bestScore, this.stage, this.floorsCleared);
      }
      return;
    }

    if (this.phase === 'gameover') {
      // Gentle post-run ambient motion behind translucent Game Over modal
      this.updateVfx(realDelta);
      this.updateAmbientDust(realDelta);
      this.updateCameraTransform(realDelta);
      return;
    }

    // Active Playing Phase
    // 1. Keyboard rotation (smooth, direct)
    let keyDir = 0;
    if (this.keyLeft) keyDir -= 1;
    if (this.keyRight) keyDir += 1;
    if (keyDir !== 0) {
      this.towerAngle += keyDir * KEY_ROTATE_SPEED * realDelta;
    }
    this.towerGroup.rotation.y = this.towerAngle;

    // 2. Oscillating accent floors (Stage 3+)
    for (let i = this.activeFloorCursor; i < Math.min(this.floors.length, this.activeFloorCursor + 10); i += 1) {
      const f = this.floors[i];
      if (f.spec.oscillateSpeed > 0 && !f.cleared && !f.shattered) {
        f.extraAngle = Math.sin(this.elapsedGameTime * f.spec.oscillateSpeed + f.spec.globalIndex) * f.spec.oscillateAmp;
        f.group.rotation.y = f.extraAngle;
      }
    }

    // 3. Sub-stepped vertical ball physics & exact angular collision
    let remaining = gameplayDelta;
    while (remaining > 0.00001 && !this.isDying) {
      const step = Math.min(remaining, MAX_PHYSICS_SUBSTEP);
      remaining -= step;
      this.stepBallPhysics(step);
    }

    // 4. Orb animation & glow
    this.orb.root.position.set(0, this.ballY, BALL_ORBIT_RADIUS);
    this.orb.haloMesh.rotation.z += realDelta * (this.feverActive ? 7.5 : 2.6);
    this.orb.haloMesh.rotation.y += realDelta * (this.feverActive ? 5.0 : 1.5);
    this.orbLight.position.set(0, this.ballY + 0.45, BALL_ORBIT_RADIUS + 0.9);

    if (this.feverActive) {
      const pulse = 1.0 + Math.sin(this.elapsedGameTime * 22) * 0.14;
      this.orb.feverAuraMesh.scale.setScalar(pulse);
      this.orb.feverAuraMat.opacity = 0.56 + Math.sin(this.elapsedGameTime * 18) * 0.16;
    }

    // 5. Camera anchor only descends (zero nauseating upward bob on bounces)
    const desiredAnchor = Math.min(this.cameraAnchorY, this.ballY + 0.35);
    this.cameraAnchorY = desiredAnchor;

    // Keep central column endlessly covering camera view
    this.columnGroup.position.y = Math.floor(this.cameraCurrentY / FLOOR_SPACING) * FLOOR_SPACING - 18;

    // 6. Real-time VFX, tweens, dust, camera
    this.updateTrail(realDelta);
    this.updateVfx(realDelta);
    this.tweens.update(realDelta);
    this.updateAmbientDust(realDelta);
    this.updateCameraTransform(realDelta);
  }

  private stepBallPhysics(dt: number): void {
    const prevY = this.ballY;
    this.ballVelY = Math.max(MAX_FALL_SPEED, this.ballVelY + GRAVITY * dt);
    this.ballY += this.ballVelY * dt;

    const floor = this.floors[this.activeFloorCursor];
    if (!floor) return;

    const floorTopY = floor.spec.y + PLATFORM_HEIGHT * 0.5;
    const prevBottom = prevY - BALL_RADIUS;
    const currBottom = this.ballY - BALL_RADIUS;

    // Check landing contact while falling
    if (this.ballVelY < 0 && !floor.inGapPass && !floor.cleared && !floor.shattered) {
      if (prevBottom >= floorTopY - 0.14 && currBottom <= floorTopY) {
        if (floor.spec.isFinish) {
          this.handleStageFinishLanding(floor, floorTopY);
          return;
        }

        const sectorKind = this.sampleFloorSectorUnderBall(floor);
        if (sectorKind === 'gap') {
          // Ball enters the gap cleanly
          floor.inGapPass = true;
        } else if (this.feverActive) {
          // FEVER SMASH shatters the entire platform — even hazard segments!
          this.handleFeverSmash(floor, floorTopY);
          return;
        } else if (sectorKind === 'hazard') {
          // Crimson hazard hit without Fever -> run ends!
          this.handleHazardHit(floorTopY);
          return;
        } else {
          // Crisp safe bounce
          this.handleSafeBounce(floor, floorTopY);
          return;
        }
      }
    }

    // Check passing cleanly through a floor's open gap
    if (!floor.cleared && !floor.shattered && this.ballY < floor.spec.y - PLATFORM_HEIGHT * 0.2) {
      this.handleFloorGapCleared(floor);
    }
  }

  private sampleFloorSectorUnderBall(floor: ActiveFloor): SectorKind {
    const floorWorldAngle = this.towerAngle + floor.extraAngle;
    const localAlpha = normalizeAngle(-floorWorldAngle);
    const centerIdx = Math.floor(localAlpha / SECTOR_ARC) % SECTORS_PER_FLOOR;
    const centerKind = floor.spec.sectors[centerIdx];

    if (centerKind === 'gap') {
      return 'gap';
    }

    // Edge fairness: if center is on a hazard right at the micro-border of a safe or gap sector,
    // check slight forgiveness margin (~5 deg) so near-misses feel generous rather than unfair.
    if (centerKind === 'hazard') {
      const offsetWithinSector = localAlpha - centerIdx * SECTOR_ARC;
      const forgive = 0.085;
      if (offsetWithinSector < forgive) {
        const prevIdx = (centerIdx + SECTORS_PER_FLOOR - 1) % SECTORS_PER_FLOOR;
        if (floor.spec.sectors[prevIdx] === 'gap') return 'gap';
        if (floor.spec.sectors[prevIdx] === 'safe') return 'safe';
      } else if (SECTOR_ARC - offsetWithinSector < forgive) {
        const nextIdx = (centerIdx + 1) % SECTORS_PER_FLOOR;
        if (floor.spec.sectors[nextIdx] === 'gap') return 'gap';
        if (floor.spec.sectors[nextIdx] === 'safe') return 'safe';
      }
    }

    return centerKind;
  }

  private handleSafeBounce(floor: ActiveFloor, floorTopY: number): void {
    this.ballY = floorTopY + BALL_RADIUS;
    this.ballVelY = BOUNCE_VELOCITY;

    if (this.streak > 0 || this.feverActive) {
      this.streak = 0;
      this.setFeverVisuals(false);
    }

    soundEngine.playBounce();
    this.shakeRig.addTrauma(0.11);
    this.playOrbSquash(0.66, 0.21);

    // Stamp glowing paint splash decal rotating with this platform
    const floorWorldAngle = this.towerAngle + floor.extraAngle;
    const localAlpha = normalizeAngle(-floorWorldAngle);
    this.spawnSplashDecal(floor, localAlpha);
    this.spawnRipple(floorTopY + 0.03, 0x67f5ff, 2.2);
    this.spawnSparks(0, floorTopY + 0.1, BALL_ORBIT_RADIUS, 7, 0x7ef9ff, 3.6);

    // Subtle platform emissive pulse
    const baseEmissive = 0.52;
    this.tweens.tween(
      0.18,
      (t) => {
        floor.materials.safeMat.emissiveIntensity = baseEmissive + 0.55 * (1 - t);
      },
      easeOutCubic,
      undefined,
      `floor-pulse-${floor.spec.globalIndex}`,
    );

    this.emitHudState();
  }

  private handleFloorGapCleared(floor: ActiveFloor): void {
    floor.cleared = true;
    this.floorsCleared += 1;
    this.stageFloorProgress += 1;
    this.streak += 1;

    const gained = 10 * this.stage * this.streak;
    this.addScore(gained);

    // Gently disperse the cleared ring outward so the upper vista remains ultra-clean
    this.shatterFloorMeshes(floor, false);
    this.spawnRipple(floor.spec.y, this.streak >= FEVER_STREAK_THRESHOLD ? 0xff9d2e : 0x38bdf8, 3.6);

    const triggeredFeverNow = !this.feverActive && this.streak >= FEVER_STREAK_THRESHOLD;
    if (triggeredFeverNow) {
      this.setFeverVisuals(true);
      this.fovPunch.addPunch(5.5);
      soundEngine.playFeverIgnite();
      this.callbacks.onCallout({ text: `FEVER SMASH ×${this.streak}!`, tone: 'fever' });
    } else {
      soundEngine.playFloorPass(this.streak);
      if (this.streak >= 2) {
        this.fovPunch.addPunch(2.4);
        this.callbacks.onCallout({ text: `STREAK ×${this.streak} +${gained}`, tone: 'combo' });
      }
    }

    this.activeFloorCursor += 1;
    this.pruneOldFloors();
    this.emitHudState();
  }

  private handleFeverSmash(floor: ActiveFloor, floorTopY: number): void {
    const smashStreak = Math.max(FEVER_STREAK_THRESHOLD, this.streak);
    const bonus = 45 * this.stage * smashStreak;

    floor.cleared = true;
    floor.shattered = true;
    this.floorsCleared += 1;
    this.stageFloorProgress += 1;

    this.ballY = floorTopY + BALL_RADIUS + 0.05;
    this.ballVelY = SMASH_REBOUND_VELOCITY;

    // Consume Fever Smash on platform obliteration
    this.streak = 0;
    this.setFeverVisuals(false);

    // Full multi-channel game feel stack
    this.shatterFloorMeshes(floor, true);
    this.hitstop.trigger(65, 0.05);
    this.shakeRig.addTrauma(0.68);
    this.fovPunch.addPunch(7.0);
    this.playOrbSquash(0.58, 0.24);

    this.spawnRipple(floorTopY + 0.05, 0xff9d2e, 5.2);
    this.spawnRipple(floorTopY + 0.08, 0xfff3b0, 3.4);
    this.spawnSparks(0, floorTopY + 0.15, BALL_ORBIT_RADIUS, 26, 0xffae34, 8.2);
    this.spawnSparks(0, floorTopY + 0.15, BALL_ORBIT_RADIUS, 12, 0x67f5ff, 6.2);

    soundEngine.playFeverSmash();
    this.addScore(bonus);
    this.callbacks.onFlash('gold');
    this.callbacks.onCallout({ text: `PRISM SMASH! +${bonus}`, tone: 'fever' });

    this.activeFloorCursor += 1;
    this.pruneOldFloors();
    this.emitHudState();
  }

  private handleStageFinishLanding(floor: ActiveFloor, floorTopY: number): void {
    const completedStage = this.stage;
    const feverBonus = this.feverActive ? 150 * completedStage : 0;
    const stageBonus = 250 * completedStage + feverBonus;

    floor.cleared = true;
    floor.shattered = true;

    this.ballY = floorTopY + BALL_RADIUS + 0.08;
    this.ballVelY = STAGE_CLEAR_BOUNCE_VELOCITY;
    this.streak = 0;
    this.setFeverVisuals(false);

    // Shatter the golden dais in celebration and seamlessly advance into Stage N+1 below!
    this.shatterFloorMeshes(floor, true);
    this.hitstop.trigger(55, 0.08);
    this.shakeRig.addTrauma(0.42);
    this.fovPunch.addPunch(6.0);
    this.playOrbSquash(0.7, 0.22);

    this.spawnRipple(floorTopY + 0.05, 0xfde047, 5.8);
    this.spawnSparks(0, floorTopY + 0.2, BALL_ORBIT_RADIUS, 28, 0xfde047, 7.6);
    this.spawnSparks(0, floorTopY + 0.2, BALL_ORBIT_RADIUS, 16, 0x67f5ff, 6.4);

    soundEngine.playStageClear();
    this.callbacks.onFlash('cyan');

    this.stage = completedStage + 1;
    this.stageFloorProgress = 0;
    if (this.stage > this.bestStage) {
      this.bestStage = this.stage;
    }

    this.addScore(stageBonus);
    this.callbacks.onCallout({
      text: `STAGE ${completedStage} CLEAR! +${stageBonus}`,
      tone: 'stage',
    });

    // Shift luminous twilight palette & spawn Stage N+1 seamlessly underneath
    this.applyStagePalette(this.stage);
    this.appendStageFloors(this.stage, true);
    this.activeFloorCursor += 1;
    this.pruneOldFloors();

    this.callbacks.onStageClear(completedStage, this.score, this.bestScore, this.floorsCleared);
    this.emitHudState();
  }

  private handleHazardHit(floorTopY: number): void {
    this.ballY = floorTopY + BALL_RADIUS;
    this.ballVelY = 0;
    this.isDying = true;
    this.deathTimer = 0.44;
    this.clearInputs();
    this.setFeverVisuals(false);

    // Hide intact orb and burst it into dramatic glowing prism shards
    this.orb.root.visible = false;
    this.hitstop.trigger(85, 0.04);
    this.shakeRig.addTrauma(0.86);
    this.fovPunch.addPunch(5.5);

    this.spawnRipple(floorTopY + 0.06, 0xff2a48, 4.4);
    this.spawnSparks(0, floorTopY + 0.22, BALL_ORBIT_RADIUS, 24, 0xff3b5c, 7.8);
    this.spawnSparks(0, floorTopY + 0.22, BALL_ORBIT_RADIUS, 14, 0xfef08a, 6.2);

    soundEngine.playHazardFail();
    this.callbacks.onFlash('crimson');
    this.callbacks.onCallout({ text: 'HAZARD IMPACT!', tone: 'danger' });
    this.emitHudState();
  }

  private addScore(points: number): void {
    const cleanAdd = Math.max(0, Math.floor(points));
    if (cleanAdd <= 0) return;
    this.score += cleanAdd;
    const isNewBest = this.score > this.bestScore;
    if (isNewBest) {
      this.bestScore = this.score;
    }
    this.callbacks.onScoreProgress(this.score, this.bestScore, this.stage, this.floorsCleared, isNewBest);
  }

  private setFeverVisuals(active: boolean): void {
    this.feverActive = active;
    if (active) {
      this.orb.coreMat.color.setHex(0xffffff);
      this.orb.coreMat.emissive.setHex(0xff9900);
      this.orb.coreMat.emissiveIntensity = 2.6;
      this.orb.shellMat.color.setHex(0xffb703);
      this.orb.shellMat.emissive.setHex(0xff4d00);
      this.orb.shellMat.emissiveIntensity = 1.75;
      this.orb.shellMat.opacity = 0.62;
      this.orb.haloMat.color.setHex(0xfff3b0);
      this.orb.haloMat.emissive.setHex(0xff6b00);
      this.orb.glowSpriteMat.color.setHex(0xff8c1a);
      this.orb.glowSpriteMat.opacity = 0.92;
      this.orb.glowSprite.scale.set(BALL_RADIUS * 6.0, BALL_RADIUS * 6.0, 1);
      this.orb.feverAuraMat.opacity = 0.62;
      this.orbLight.color.setHex(0xff7b1a);
      this.orbLight.intensity = 3.8;
      this.fovPunch.setSustained(4.2);
    } else {
      this.orb.coreMat.color.setHex(0xffe066);
      this.orb.coreMat.emissive.setHex(0xffa200);
      this.orb.coreMat.emissiveIntensity = 2.15;
      this.orb.shellMat.color.setHex(0x2ef2ff);
      this.orb.shellMat.emissive.setHex(0x00d9ff);
      this.orb.shellMat.emissiveIntensity = 0.95;
      this.orb.shellMat.opacity = 0.44;
      this.orb.haloMat.color.setHex(0xffdf5e);
      this.orb.haloMat.emissive.setHex(0x00e5ff);
      this.orb.glowSpriteMat.color.setHex(0x9ef8ff);
      this.orb.glowSpriteMat.opacity = 0.62;
      this.orb.glowSprite.scale.set(BALL_RADIUS * 4.4, BALL_RADIUS * 4.4, 1);
      this.orb.feverAuraMat.opacity = 0;
      this.orbLight.color.setHex(this.currentPalette.accentLight);
      this.orbLight.intensity = 2.5;
      this.fovPunch.setSustained(0);
    }
  }

  private playOrbSquash(squashY: number, durationSec: number): void {
    const startXZ = 1 / Math.sqrt(squashY);
    this.tweens.tween(
      durationSec,
      (t) => {
        const y = squashY + (1 - squashY) * t;
        const xz = startXZ + (1 - startXZ) * t;
        this.orb.visual.scale.set(xz, y, xz);
      },
      easeOutBack,
      () => {
        this.orb.visual.scale.set(1, 1, 1);
      },
      'orb-squash',
    );
  }

  private shatterFloorMeshes(floor: ActiveFloor, explosive: boolean): void {
    floor.group.visible = false;
    const floorWorldAngle = this.towerAngle + floor.extraAngle;
    const count = floor.spec.isFinish ? SECTORS_PER_FLOOR : SECTORS_PER_FLOOR;

    for (let s = 0; s < count; s += 1) {
      const kind = floor.spec.isFinish ? 'safe' : floor.spec.sectors[s];
      if (!floor.spec.isFinish && kind === 'gap') continue;

      const mat = floor.spec.isFinish
        ? floor.materials.finishMat
        : kind === 'hazard'
          ? floor.materials.hazardMat
          : floor.materials.safeMat;

      const shard = new THREE.Mesh(this.geo.shardGeo, mat);
      const worldSectorAngle = floorWorldAngle + s * SECTOR_ARC;
      const midAngle = worldSectorAngle + SECTOR_ARC * 0.5;
      const dirX = Math.sin(midAngle);
      const dirZ = Math.cos(midAngle);

      shard.position.set(0, floor.spec.y, 0);
      shard.rotation.y = worldSectorAngle;

      const radialSpeed = explosive ? 6.4 + this.rng() * 5.2 : 3.2 + this.rng() * 2.2;
      const upSpeed = explosive ? 3.2 + this.rng() * 4.2 : 0.8 + this.rng() * 1.4;

      this.fxGroup.add(shard);
      this.shards.push({
        mesh: shard,
        vel: new THREE.Vector3(dirX * radialSpeed, upSpeed, dirZ * radialSpeed),
        rotVel: new THREE.Vector3(
          (this.rng() - 0.5) * (explosive ? 9.5 : 4.2),
          (this.rng() - 0.5) * (explosive ? 8.0 : 3.4),
          (this.rng() - 0.5) * (explosive ? 9.5 : 4.2),
        ),
        age: 0,
        maxAge: explosive ? 1.05 : 0.72,
      });
    }
  }

  private spawnSplashDecal(floor: ActiveFloor, localAlpha: number): void {
    if (this.splashes.length >= 18) {
      const oldest = this.splashes.shift();
      if (oldest) {
        oldest.mesh.parent?.remove(oldest.mesh);
        oldest.mat.dispose();
      }
    }

    const mat = new THREE.MeshBasicMaterial({
      map: this.geo.splashTexture,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(this.geo.splashGeo, mat);
    mesh.position.set(
      Math.sin(localAlpha) * BALL_ORBIT_RADIUS,
      PLATFORM_HEIGHT * 0.5 + 0.016,
      Math.cos(localAlpha) * BALL_ORBIT_RADIUS,
    );
    mesh.rotation.y = this.rng() * TWO_PI;
    mesh.scale.setScalar(0.2);

    floor.group.add(mesh);
    this.splashes.push({ mesh, mat, age: 0, maxAge: 3.6 });

    this.tweens.tween(
      0.16,
      (t) => {
        mesh.scale.setScalar(0.2 + 0.88 * t);
      },
      easeOutBack,
    );
  }

  private spawnRipple(y: number, hexColor: number, maxScale: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: hexColor,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.geo.rippleGeo, mat);
    mesh.position.set(0, y, BALL_ORBIT_RADIUS);
    mesh.scale.setScalar(0.5);
    this.fxGroup.add(mesh);

    this.ripples.push({ mesh, mat, age: 0, maxAge: 0.36, maxScale });
  }

  private spawnSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    hexColor: number,
    speed: number,
  ): void {
    let mat = this.sparkMaterials.get(hexColor);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: hexColor,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
      });
      this.sparkMaterials.set(hexColor, mat);
    }
    for (let i = 0; i < count; i += 1) {
      if (this.sparks.length > 90) break;
      const mesh = new THREE.Mesh(this.geo.sparkGeo, mat);
      mesh.position.set(x, y, z);
      const ang = this.rng() * TWO_PI;
      const horiz = (0.35 + this.rng() * 0.85) * speed;
      const vert = (0.25 + this.rng() * 0.95) * speed;
      const baseScale = 0.65 + this.rng() * 0.85;
      mesh.scale.setScalar(baseScale);
      this.fxGroup.add(mesh);

      this.sparks.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * horiz, vert, Math.sin(ang) * horiz),
        age: 0,
        maxAge: 0.42 + this.rng() * 0.28,
        baseScale,
      });
    }
  }

  private updateTrail(dt: number): void {
    if (!this.orb.root.visible) {
      for (const m of this.trailMeshes) m.visible = false;
      return;
    }

    // Shift history gently toward ballY
    this.trailHistoryY[0] = this.ballY;
    const follow = 1 - Math.exp(-dt * 36);
    for (let i = 1; i < this.trailHistoryY.length; i += 1) {
      this.trailHistoryY[i] += (this.trailHistoryY[i - 1] - this.trailHistoryY[i]) * follow;
    }

    const trailHex = this.feverActive ? 0xff7b1a : 0x5ef4ff;
    const fallingBoost = this.ballVelY < -2 ? 1 : 0.45;

    for (let i = 0; i < this.trailMeshes.length; i += 1) {
      const m = this.trailMeshes[i];
      const mat = this.trailMats[i];
      const frac = 1 - i / this.trailMeshes.length;
      const y = this.trailHistoryY[i];
      const dist = Math.abs(y - this.ballY);

      if (dist < 0.04 && !this.feverActive) {
        m.visible = false;
        continue;
      }

      m.visible = true;
      m.position.set(0, y, BALL_ORBIT_RADIUS);
      const s = frac * (this.feverActive ? 1.15 : 0.85);
      m.scale.set(s, s * (1.1 + Math.min(0.6, dist * 0.2)), s);
      mat.color.setHex(trailHex);
      mat.opacity = frac * (this.feverActive ? 0.48 : 0.28) * fallingBoost;
    }
  }

  private updateVfx(dt: number): void {
    // 3D tumbling prism shards
    for (let i = this.shards.length - 1; i >= 0; i -= 1) {
      const s = this.shards[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.fxGroup.remove(s.mesh);
        this.shards.splice(i, 1);
        continue;
      }
      s.vel.y += GRAVITY * 0.72 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      s.mesh.rotation.z += s.rotVel.z * dt;
      const shrink = Math.max(0.01, 1 - Math.pow(s.age / s.maxAge, 2));
      s.mesh.scale.setScalar(shrink);
    }

    // Glowing prism sparks
    for (let i = this.sparks.length - 1; i >= 0; i -= 1) {
      const sp = this.sparks[i];
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        this.fxGroup.remove(sp.mesh);
        this.sparks.splice(i, 1);
        continue;
      }
      sp.vel.y += GRAVITY * 0.55 * dt;
      sp.mesh.position.addScaledVector(sp.vel, dt);
      sp.mesh.rotation.x += dt * 9;
      sp.mesh.rotation.y += dt * 7;
      const k = 1 - sp.age / sp.maxAge;
      sp.mesh.scale.setScalar(Math.max(0.01, sp.baseScale * k));
    }

    // Expanding contact ripples
    for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
      const r = this.ripples[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.fxGroup.remove(r.mesh);
        r.mat.dispose();
        this.ripples.splice(i, 1);
        continue;
      }
      const t = r.age / r.maxAge;
      const e = easeOutCubic(t);
      r.mesh.scale.setScalar(0.5 + r.maxScale * e);
      r.mat.opacity = 0.85 * (1 - t);
    }

    // Fading paint splashes
    for (let i = this.splashes.length - 1; i >= 0; i -= 1) {
      const spl = this.splashes[i];
      spl.age += dt;
      if (spl.age >= spl.maxAge || !spl.mesh.parent) {
        spl.mesh.parent?.remove(spl.mesh);
        spl.mat.dispose();
        this.splashes.splice(i, 1);
        continue;
      }
      if (spl.age > spl.maxAge - 1.0) {
        spl.mat.opacity = Math.max(0, 0.92 * (spl.maxAge - spl.age));
      }
    }
  }

  private updateAmbientDust(dt: number): void {
    this.dustPoints.rotation.y += dt * 0.05;
    const pos = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const centerY = this.cameraCurrentY - 2;
    for (let i = 0; i < this.dustBaseY.length; i += 1) {
      this.dustBaseY[i] += dt * 0.45;
      let relY = (this.dustBaseY[i] - centerY) % 34;
      if (relY > 17) relY -= 34;
      if (relY < -17) relY += 34;
      pos.setY(i, centerY + relY);
    }
    pos.needsUpdate = true;
  }

  private pruneOldFloors(): void {
    // Keep at most 4 cleared floors above cursor in memory
    while (this.activeFloorCursor > 4 && this.floors.length > 16) {
      const old = this.floors.shift();
      if (old) {
        this.towerGroup.remove(old.group);
      }
      this.activeFloorCursor -= 1;
    }
  }

  private updateCameraTransform(realDelta: number): void {
    const smooth = 1 - Math.exp(-realDelta * 9.0);
    this.cameraCurrentY += (this.cameraAnchorY - this.cameraCurrentY) * smooth;

    this.camera.position.set(0, this.cameraCurrentY + this.camYOffset, this.camZ);
    this.camera.lookAt(0, this.cameraCurrentY + this.camLookYOffset, 0);

    // Apply trauma^2 camera shake & FOV punch cleanly after base camera transform
    this.shakeRig.update(realDelta, this.camera);
    this.fovPunch.apply(realDelta, this.camera, this.baseFov);
  }

  private handleResize(): void {
    const width = Math.max(1, this.host.clientWidth || window.innerWidth);
    const height = Math.max(1, this.host.clientHeight || window.innerHeight);
    const aspect = width / height;

    this.renderer.setSize(width, height, false);
    this.camera.aspect = aspect;

    const nextMode: LayoutMode = aspect >= 0.92 ? 'landscape' : 'portrait';
    this.layoutMode = nextMode;

    if (nextMode === 'landscape') {
      // Wide framing: central tower centered cleanly between left/right HUD wings
      this.baseFov = 46;
      const minWidthNeeded = 9.8;
      const halfTanV = Math.tan(THREE.MathUtils.degToRad(this.baseFov * 0.5));
      const neededDist = minWidthNeeded / (2 * halfTanV * aspect);
      this.camZ = Math.max(11.8, Math.min(16.2, neededDist));
      this.camYOffset = 4.65;
      this.camLookYOffset = -1.75;
    } else {
      // Portrait framing (e.g. 390x844): guarantee generous horizontal tower clearance AND
      // keep the orb cleanly below the compact top HUD bar!
      this.baseFov = 54;
      const desiredVisibleWidth = 9.0;
      const halfTanV = Math.tan(THREE.MathUtils.degToRad(this.baseFov * 0.5));
      const distForWidth = desiredVisibleWidth / (2 * halfTanV * Math.max(0.38, aspect));
      this.camZ = Math.max(15.2, Math.min(20.5, distForWidth));
      this.camYOffset = 5.4;
      this.camLookYOffset = -2.25;
    }

    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.callbacks.onLayoutChange(this.layoutMode);
    this.emitHudState();
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;

    canvas.addEventListener('pointerdown', (e: PointerEvent) => {
      if (this.pausedByHost) return;
      soundEngine.unlock();
      if (this.phase !== 'playing' || this.isDying) return;
      if (this.activePointerId !== null) return;
      this.pointerActive = true;
      this.activePointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events in tests may not support capture
      }
    });

    canvas.addEventListener('pointermove', (e: PointerEvent) => {
      if (!this.pointerActive || this.activePointerId !== e.pointerId) return;
      if (this.phase !== 'playing' || this.pausedByHost || this.isDying) return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      const sens =
        this.layoutMode === 'portrait' ? DRAG_SENSITIVITY_PORTRAIT : DRAG_SENSITIVITY_LANDSCAPE;
      this.towerAngle += dx * sens;
    });

    const endPointer = (e: PointerEvent): void => {
      if (this.activePointerId !== e.pointerId) return;
      this.pointerActive = false;
      this.activePointerId = null;
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);

    // Keyboard controls (strictly guarded against pausedByHost)
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (this.pausedByHost) return;

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        this.keyLeft = true;
        soundEngine.unlock();
        if (this.phase === 'playing') e.preventDefault();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        this.keyRight = true;
        soundEngine.unlock();
        if (this.phase === 'playing') e.preventDefault();
      } else if (e.code === 'Space' || e.code === 'Enter') {
        if (this.phase === 'title') {
          e.preventDefault();
          this.startGame();
        } else if (this.phase === 'gameover') {
          e.preventDefault();
          this.restartGame();
        }
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        if (this.phase === 'playing' || this.phase === 'paused') {
          e.preventDefault();
          this.toggleUserPause();
        }
      }
    });

    window.addEventListener('keyup', (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        this.keyLeft = false;
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        this.keyRight = false;
      }
    });

    // Clear stuck keys on window blur only; pause/resume is driven exclusively by ytSdk hooks
    window.addEventListener('blur', () => {
      this.clearInputs();
    });

    window.addEventListener('resize', () => {
      this.handleResize();
    });

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        this.handleResize();
      });
      ro.observe(this.host);
    }
  }

  /**
   * Computes the signed world angle (in [-PI, PI]) from the ball (worldAngle = 0)
   * to the nearest open gap center on the active floor.
   * 0 = aligned directly under ball; positive = gap is to the right; negative = gap is to the left.
   */
  private computeCurrentFloorGapAngle(): number {
    const floor = this.floors[this.activeFloorCursor];
    if (!floor || floor.spec.isFinish) return 0;

    const floorWorldAngle = this.towerAngle + floor.extraAngle;
    const sectors = floor.spec.sectors;

    // Collect centers of every contiguous gap run on this floor
    const visited = new Array<boolean>(SECTORS_PER_FLOOR).fill(false);
    let bestSigned = normalizeSignedAngle(floor.spec.primaryGapLocalAngle + floorWorldAngle);
    let bestAbs = Math.abs(bestSigned);

    for (let s = 0; s < SECTORS_PER_FLOOR; s += 1) {
      if (sectors[s] !== 'gap' || visited[s]) continue;
      // Walk backward to start of contiguous run
      let start = s;
      while (sectors[(start + SECTORS_PER_FLOOR - 1) % SECTORS_PER_FLOOR] === 'gap') {
        start = (start + SECTORS_PER_FLOOR - 1) % SECTORS_PER_FLOOR;
        if (start === s) break;
      }
      let len = 0;
      let curr = start;
      while (sectors[curr] === 'gap' && len < SECTORS_PER_FLOOR) {
        visited[curr] = true;
        curr = (curr + 1) % SECTORS_PER_FLOOR;
        len += 1;
      }
      const centerLocal = normalizeAngle((start + len * 0.5) * SECTOR_ARC);
      const signedWorld = normalizeSignedAngle(centerLocal + floorWorldAngle);
      const absVal = Math.abs(signedWorld);
      if (absVal < bestAbs) {
        bestAbs = absVal;
        bestSigned = signedWorld;
      }
    }

    return Number(bestSigned.toFixed(4));
  }

  private emitHudState(): void {
    this.callbacks.onStateChange({
      phase: this.phase,
      score: this.score,
      bestScore: this.bestScore,
      stage: this.stage,
      bestStage: this.bestStage,
      stageProgress: Math.min(FLOORS_PER_STAGE, this.stageFloorProgress),
      stageGoal: FLOORS_PER_STAGE,
      floorsCleared: this.floorsCleared,
      streak: this.streak,
      feverActive: this.feverActive,
      pausedByHost: this.pausedByHost,
      layoutMode: this.layoutMode,
    });
  }

  private installDebugHook(): void {
    if (typeof window === 'undefined') return;
    window.__gameDebug = (): GameDebugSnapshot => ({
      phase: this.phase,
      score: this.score,
      bestScore: this.bestScore,
      stage: this.stage,
      floorsCleared: this.floorsCleared,
      streak: this.streak,
      feverActive: this.feverActive,
      towerAngle: Number(this.towerAngle.toFixed(4)),
      ballY: Number(this.ballY.toFixed(4)),
      currentFloorGapAngle: this.computeCurrentFloorGapAngle(),
      pausedByHost: this.pausedByHost,
      layoutMode: this.layoutMode,
    });
  }
}
