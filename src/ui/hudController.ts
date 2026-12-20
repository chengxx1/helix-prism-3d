import { CalloutEvent, HudSnapshot, LayoutMode } from '../core/types';

export interface HudCallbacks {
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onTogglePause: () => void;
  onToggleBgm: () => void;
}

export class HudController {
  private readonly root: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly bestEl: HTMLElement;
  private readonly stageLabelEl: HTMLElement;
  private readonly stageCountEl: HTMLElement;
  private readonly stageBarWrap: HTMLElement;
  private readonly stageFillEl: HTMLElement;

  private readonly audioStatusEl: HTMLElement;
  private readonly bgmBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;

  private readonly feverPillEl: HTMLElement;
  private readonly feverPillTextEl: HTMLElement;
  private readonly calloutEl: HTMLElement;
  private readonly screenFlashEl: HTMLElement;

  private readonly titleOverlay: HTMLElement;
  private readonly titleBestEl: HTMLElement;
  private readonly titleStageEl: HTMLElement;
  private readonly playBtn: HTMLButtonElement;

  private readonly pauseOverlay: HTMLElement;
  private readonly pauseKickerEl: HTMLElement;
  private readonly pauseTitleEl: HTMLElement;
  private readonly pauseSubtextEl: HTMLElement;
  private readonly pauseActionsEl: HTMLElement;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly pauseRestartBtn: HTMLButtonElement;

  private readonly gameoverOverlay: HTMLElement;
  private readonly finalScoreEl: HTMLElement;
  private readonly finalBestEl: HTMLElement;
  private readonly finalStageEl: HTMLElement;
  private readonly finalFloorsEl: HTMLElement;
  private readonly replayBtn: HTMLButtonElement;

  private lastScore = -1;
  private calloutTimer: number | null = null;
  private lastFlashAt = 0;

  constructor(callbacks: HudCallbacks) {
    this.root = this.requireEl('hud-root');
    this.scoreEl = this.requireEl('hud-score');
    this.bestEl = this.requireEl('hud-best');
    this.stageLabelEl = this.requireEl('hud-stage-label');
    this.stageCountEl = this.requireEl('hud-stage-count');
    this.stageBarWrap = this.requireEl('hud-stage-bar-wrap');
    this.stageFillEl = this.requireEl('hud-stage-fill');

    this.audioStatusEl = this.requireEl('hud-audio-status');
    this.bgmBtn = this.requireEl('btn-bgm') as HTMLButtonElement;
    this.pauseBtn = this.requireEl('btn-pause') as HTMLButtonElement;

    this.feverPillEl = this.requireEl('fever-pill');
    this.feverPillTextEl = this.requireEl('fever-pill-text');
    this.calloutEl = this.requireEl('floating-callout');
    this.screenFlashEl = this.requireEl('screen-flash');

    this.titleOverlay = this.requireEl('overlay-title');
    this.titleBestEl = this.requireEl('title-best-value');
    this.titleStageEl = this.requireEl('title-stage-value');
    this.playBtn = this.requireEl('btn-play') as HTMLButtonElement;

    this.pauseOverlay = this.requireEl('overlay-pause');
    this.pauseKickerEl = this.requireEl('pause-kicker');
    this.pauseTitleEl = this.requireEl('pause-title');
    this.pauseSubtextEl = this.requireEl('pause-subtext');
    this.pauseActionsEl = this.requireEl('pause-actions');
    this.resumeBtn = this.requireEl('btn-resume') as HTMLButtonElement;
    this.pauseRestartBtn = this.requireEl('btn-pause-restart') as HTMLButtonElement;

    this.gameoverOverlay = this.requireEl('overlay-gameover');
    this.finalScoreEl = this.requireEl('final-score');
    this.finalBestEl = this.requireEl('final-best');
    this.finalStageEl = this.requireEl('final-stage');
    this.finalFloorsEl = this.requireEl('final-floors');
    this.replayBtn = this.requireEl('btn-replay') as HTMLButtonElement;

    this.playBtn.addEventListener('click', () => callbacks.onStart());
    this.resumeBtn.addEventListener('click', () => callbacks.onResume());
    this.pauseRestartBtn.addEventListener('click', () => callbacks.onRestart());
    this.replayBtn.addEventListener('click', () => callbacks.onRestart());
    this.pauseBtn.addEventListener('click', () => callbacks.onTogglePause());
    this.bgmBtn.addEventListener('click', () => callbacks.onToggleBgm());
  }

  private requireEl(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing required HUD element #${id}`);
    return el;
  }

  public setLayoutMode(mode: LayoutMode): void {
    this.root.dataset.layout = mode;
  }

  public setAudioUiState(hostAudioEnabled: boolean, bgmEnabled: boolean): void {
    this.audioStatusEl.textContent = hostAudioEnabled ? 'SFX ON' : 'MUTED';
    this.audioStatusEl.classList.toggle('is-muted', !hostAudioEnabled);

    if (!hostAudioEnabled) {
      this.bgmBtn.textContent = 'BGM MUTED';
      this.bgmBtn.disabled = true;
      this.bgmBtn.setAttribute('aria-disabled', 'true');
      this.bgmBtn.classList.remove('is-active');
      this.bgmBtn.classList.add('is-muted');
    } else {
      this.bgmBtn.textContent = bgmEnabled ? 'BGM ON' : 'BGM OFF';
      this.bgmBtn.disabled = false;
      this.bgmBtn.setAttribute('aria-disabled', 'false');
      this.bgmBtn.classList.toggle('is-active', bgmEnabled);
      this.bgmBtn.classList.remove('is-muted');
    }
  }

  public showCallout(event: CalloutEvent): void {
    this.calloutEl.textContent = event.text;
    this.calloutEl.className = `floating-callout is-visible floating-callout--${event.tone}`;
    if (this.calloutTimer !== null) {
      window.clearTimeout(this.calloutTimer);
    }
    this.calloutTimer = window.setTimeout(() => {
      this.calloutEl.classList.remove('is-visible');
      this.calloutTimer = null;
    }, 1150);
  }

  public triggerFlash(color: 'gold' | 'crimson' | 'cyan'): void {
    // WCAG 2.3.1 photosensitivity guard: max <= 3 flashes per second (min 360ms gap)
    const now = performance.now();
    if (now - this.lastFlashAt < 360) return;
    this.lastFlashAt = now;

    const rgba =
      color === 'gold'
        ? 'rgba(255, 184, 52, 0.24)'
        : color === 'crimson'
          ? 'rgba(255, 42, 74, 0.28)'
          : 'rgba(94, 244, 255, 0.22)';

    this.screenFlashEl.style.background = `radial-gradient(circle at center, transparent 35%, ${rgba} 100%)`;
    this.screenFlashEl.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 210,
      easing: 'ease-out',
      fill: 'forwards',
    });
  }

  public render(snapshot: HudSnapshot): void {
    this.root.dataset.layout = snapshot.layoutMode;

    // Score + gentle punch animation on score increases
    if (snapshot.score !== this.lastScore) {
      const increased = snapshot.score > this.lastScore && this.lastScore >= 0;
      this.lastScore = snapshot.score;
      this.scoreEl.textContent = String(snapshot.score);
      if (increased) {
        this.scoreEl.animate([{ transform: 'scale(1.2)' }, { transform: 'scale(1)' }], {
          duration: 140,
          easing: 'ease-out',
        });
      }
    }

    this.bestEl.textContent = String(snapshot.bestScore);
    this.titleBestEl.textContent = String(snapshot.bestScore);
    this.titleStageEl.textContent = String(snapshot.bestStage);

    // Stage progress bar
    this.stageLabelEl.textContent = `STAGE ${snapshot.stage}`;
    this.stageCountEl.textContent = `${snapshot.stageProgress} / ${snapshot.stageGoal}`;
    this.stageBarWrap.setAttribute('aria-valuenow', String(snapshot.stageProgress));
    this.stageBarWrap.setAttribute('aria-valuemax', String(snapshot.stageGoal));
    const pct = Math.max(0, Math.min(100, (snapshot.stageProgress / Math.max(1, snapshot.stageGoal)) * 100));
    this.stageFillEl.style.width = `${pct}%`;

    // Fever indicator pill
    const showFever = snapshot.phase === 'playing' && snapshot.feverActive;
    this.feverPillEl.classList.toggle('is-active', showFever);
    if (showFever) {
      this.feverPillTextEl.textContent = `FEVER SMASH ×${snapshot.streak}`;
    }

    // Pause button state: disabled while host-paused or outside playing/paused phases
    const canUserPause =
      !snapshot.pausedByHost && (snapshot.phase === 'playing' || snapshot.phase === 'paused');
    this.pauseBtn.disabled = !canUserPause;
    this.pauseBtn.textContent = snapshot.phase === 'paused' && !snapshot.pausedByHost ? '▶' : '❚❚';

    // Overlays
    this.titleOverlay.classList.toggle('is-open', snapshot.phase === 'title' && !snapshot.pausedByHost);
    this.gameoverOverlay.classList.toggle('is-open', snapshot.phase === 'gameover' && !snapshot.pausedByHost);

    const isPausedOverlayOpen = snapshot.phase === 'paused' || snapshot.pausedByHost;
    this.pauseOverlay.classList.toggle('is-open', isPausedOverlayOpen);

    if (snapshot.pausedByHost) {
      this.pauseKickerEl.textContent = 'YOUTUBE PLAYABLES';
      this.pauseTitleEl.innerHTML = 'HOST <span>PAUSED</span>';
      this.pauseSubtextEl.textContent = 'Paused by YouTube Playables';

      // Mandatory YT Playables certification rule: HIDE and DISABLE BOTH Resume & Restart buttons
      this.pauseActionsEl.hidden = true;
      this.resumeBtn.hidden = true;
      this.resumeBtn.disabled = true;
      this.resumeBtn.setAttribute('aria-hidden', 'true');
      this.pauseRestartBtn.hidden = true;
      this.pauseRestartBtn.disabled = true;
      this.pauseRestartBtn.setAttribute('aria-hidden', 'true');
    } else {
      this.pauseKickerEl.textContent = 'PAUSED';
      this.pauseTitleEl.innerHTML = 'PRISM <span>HOLD</span>';
      this.pauseSubtextEl.textContent = 'Tower rotation suspended';

      this.pauseActionsEl.hidden = false;
      this.resumeBtn.hidden = false;
      this.resumeBtn.disabled = false;
      this.resumeBtn.setAttribute('aria-hidden', 'false');
      this.pauseRestartBtn.hidden = false;
      this.pauseRestartBtn.disabled = false;
      this.pauseRestartBtn.setAttribute('aria-hidden', 'false');
    }

    // Game Over metrics
    if (snapshot.phase === 'gameover') {
      this.finalScoreEl.textContent = String(snapshot.score);
      this.finalBestEl.textContent = String(snapshot.bestScore);
      this.finalStageEl.textContent = String(snapshot.stage);
      this.finalFloorsEl.textContent = String(snapshot.floorsCleared);
    }
  }
}
