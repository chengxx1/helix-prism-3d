import './style.css';
import { soundEngine } from './audio/soundEngine';
import { HelixGame } from './game/HelixGame';
import { parseSavePayload, SavePayload, ytSdk } from './sdk/ytgame';
import { HudController } from './ui/hudController';

/**
 * Bootstrapper for Helix Prism 3D.
 * Enforces official YouTube Playables certification lifecycle:
 * 1. Read ytSdk.isAudioEnabled() & wire onAudioEnabledChange / onPause / onResume exclusively
 * 2. Render first real WebGL 3D frame -> ytSdk.firstFrameReady()
 * 3. await ytSdk.loadData() BEFORE any ytSdk.saveData()
 * 4. Call ytSdk.gameReady() ONLY once hydrated and fully interactive
 */
function bootstrap(): void {
  let persisted: SavePayload = {
    bestScore: 0,
    bestStage: 1,
    totalFloors: 0,
    gamesPlayed: 0,
  };
  let lastSentScore = 0;
  let dataLoaded = false;

  const persistProgress = (): void => {
    if (!dataLoaded) return;
    const serialized = JSON.stringify(persisted);
    if (serialized.length <= 65536) {
      void ytSdk.saveData(serialized);
    }
  };

  let gameRef: HelixGame | null = null;

  const hud = new HudController({
    onStart: () => {
      gameRef?.startGame();
    },
    onResume: () => {
      gameRef?.resumeFromUserPause();
    },
    onRestart: () => {
      gameRef?.restartGame();
    },
    onTogglePause: () => {
      gameRef?.toggleUserPause();
    },
    onToggleBgm: () => {
      // Strictly subordinate to YouTube mute
      if (!soundEngine.isHostAudioEnabled) return;
      const next = soundEngine.toggleBgm();
      soundEngine.playUiClick();
      hud.setAudioUiState(soundEngine.isHostAudioEnabled, next);
    },
  });

  // 1. Read initial audio state & bind SDK host hooks strictly
  const initialAudioEnabled = ytSdk.isAudioEnabled();
  soundEngine.setHostAudioEnabled(initialAudioEnabled);
  hud.setAudioUiState(initialAudioEnabled, soundEngine.isBgmEnabled);

  ytSdk.onAudioEnabledChange((enabled: boolean) => {
    soundEngine.setHostAudioEnabled(enabled);
    hud.setAudioUiState(enabled, soundEngine.isBgmEnabled);
  });

  // Strictly rely on ytgame.system.onPause / onResume (never Page Visibility API)
  ytSdk.onPause(() => {
    gameRef?.setHostPaused(true);
    persistProgress();
  });

  ytSdk.onResume(() => {
    gameRef?.setHostPaused(false);
  });

  const canvasHost = document.getElementById('game-canvas-host');
  if (!canvasHost) {
    throw new Error('Missing #game-canvas-host container');
  }

  const game = new HelixGame(canvasHost, {
    onStateChange: (snapshot) => {
      hud.render(snapshot);
    },
    onScoreProgress: (score, bestScore, stage, floorsCleared, isNewBest) => {
      let dirty = false;
      if (bestScore > persisted.bestScore) {
        persisted.bestScore = bestScore;
        dirty = true;
      }
      if (stage > persisted.bestStage) {
        persisted.bestStage = stage;
        dirty = true;
      }
      if (floorsCleared > persisted.totalFloors) {
        persisted.totalFloors = floorsCleared;
        dirty = true;
      }
      if (dirty) {
        persistProgress();
      }
      if (isNewBest && bestScore > lastSentScore) {
        lastSentScore = bestScore;
        void ytSdk.sendScore(bestScore);
      } else if (score > 0 && lastSentScore === 0) {
        lastSentScore = score;
        void ytSdk.sendScore(score);
      }
    },
    onStageClear: (stageCompleted, score, bestScore, floorsCleared) => {
      persisted.bestStage = Math.max(persisted.bestStage, stageCompleted + 1);
      persisted.bestScore = Math.max(persisted.bestScore, bestScore, score);
      persisted.totalFloors = Math.max(persisted.totalFloors, floorsCleared);
      persistProgress();
      if (persisted.bestScore > 0) {
        lastSentScore = persisted.bestScore;
        void ytSdk.sendScore(persisted.bestScore);
      }
    },
    onGameOver: (score, bestScore, stage, floorsCleared) => {
      persisted.gamesPlayed += 1;
      persisted.bestScore = Math.max(persisted.bestScore, bestScore, score);
      persisted.bestStage = Math.max(persisted.bestStage, stage);
      persisted.totalFloors = Math.max(persisted.totalFloors, floorsCleared);
      persistProgress();
      if (persisted.bestScore > 0) {
        lastSentScore = persisted.bestScore;
        void ytSdk.sendScore(persisted.bestScore);
      }
    },
    onCallout: (event) => {
      hud.showCallout(event);
    },
    onFlash: (color) => {
      hud.triggerFlash(color);
    },
    onLayoutChange: (mode) => {
      hud.setLayoutMode(mode);
    },
  });

  gameRef = game;

  // 2. Render first real 3D WebGL frame immediately, then signal firstFrameReady()
  game.renderOnce();
  game.startLoop();
  ytSdk.firstFrameReady();

  // 3. Hydrate cloud/local save BEFORE enabling saveData & calling gameReady()
  void (async () => {
    const raw = await ytSdk.loadData();
    persisted = parseSavePayload(raw);
    lastSentScore = persisted.bestScore;
    dataLoaded = true;
    game.setInitialProgress(persisted.bestScore, persisted.bestStage);

    // 4. Signal gameReady() strictly AFTER firstFrameReady() and loadData()
    ytSdk.gameReady();
  })();
}

bootstrap();
