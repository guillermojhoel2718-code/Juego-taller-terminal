import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import type { GamePhase, GameScreen, GameStateSnapshot, GestureName, VisionStatus } from './types';
import { loadRecords, saveRecords } from './platform';
import { AudioManager } from './audio';
import { VisionController } from './vision';
import {
  DEFAULT_SPEED_PRESET,
  isSwipeSpeedPreset,
  type SwipeSpeedPreset,
} from './swipeGestureState';
import {
  applyAvatarPalette,
  extractAvatarJoints,
  loadAllModels,
  loadComplexModel,
  loadCustomGlbFromFile,
  type AvatarJoints,
  type LoadedModels,
} from './modelLoader';
import {
  LANE_OFFSETS,
  LAP_LENGTH,
  PlazaWorld,
  TRACK_RADIUS,
  trackRadial,
  trackTangent,
  trackToWorld,
} from './plazaWorld';
import { CourseManager, OVERTIME_START_DIST, WARMUP_END_DIST } from './courseManager';

const BASE_SPEED = 12.2;
const COURSE_START_SPEED = 14.4;
const GRAVITY = 31.0;
const JUMP_VELOCITY = 12.0;
const INITIAL_TIME = 58.0;
const MAX_TIME_CAP = 70.0;
const SWIPE_DUCK_DURATION = 0.75;
const CV_SPEED_STORAGE_KEY = 'sanluis.cvSpeedPreset';

class PlazaEscapadaGame {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private timer = new THREE.Timer();

  private audio = new AudioManager();
  private vision: VisionController;
  private visionStatus: VisionStatus = 'off';
  private cvSpeedPreset: SwipeSpeedPreset = DEFAULT_SPEED_PRESET;
  private models!: LoadedModels;
  private world!: PlazaWorld;
  private course!: CourseManager;
  private complexLoaded = false;

  // Player state on circular track
  private playerRoot = new THREE.Group();
  private avatarJoints!: AvatarJoints;
  private lane = 0; // -1 (inner), 0 (middle), 1 (outer)
  private laneOffset = 0; // smooth radial offset from TRACK_RADIUS
  private theta = 0; // unwrapped angle in radians along circular path
  private playerY = 0;
  private playerPos = new THREE.Vector3(TRACK_RADIUS, 0, 0);
  private velY = 0;
  private isJumping = false;
  private duckHeldKey = false;
  private duckTimer = 0;
  private keyLaneBadgeTimer = 0;
  private runCycle = 0;
  private shakeTimer = 0;

  // Reusable scratch vectors for camera/world math
  private camPosScratch = new THREE.Vector3();
  private camLookScratch = new THREE.Vector3();
  private tangentScratch = new THREE.Vector3();
  private radialScratch = new THREE.Vector3();

  // Game progression
  private screen: GameScreen = 'title';
  private phase: GamePhase = 'warmup';
  private skipWarmupOnRun = false;
  private score = 0;
  private bestScore = 0;
  private bestDistance = 0;
  private paletteIndex = 0;
  private distance = 0;
  private lapsCompleted = 0;
  private combo = 1;
  private maxCombo = 1;
  private timeRemaining = INITIAL_TIME;
  private tokensCollected = 0;
  private dodgesCount = 0;
  private speed = BASE_SPEED;
  private elapsed = 0;
  private overtimeAnnounced = false;
  private courseAnnounced = false;

  // Gamepad edge detection
  private prevGpButtons: boolean[] = [];
  private prevGpAxisX = 0;

  // UI elements
  private elHud = document.getElementById('hud')!;
  private elTitle = document.getElementById('title-screen')!;
  private elPause = document.getElementById('pause-screen')!;
  private elGameOver = document.getElementById('gameover-screen')!;
  private elFlash = document.getElementById('screen-flash')!;
  private elScore = document.getElementById('hud-score')!;
  private elLap = document.getElementById('hud-lap')!;
  private elDist = document.getElementById('hud-dist')!;
  private elCombo = document.getElementById('hud-combo')!;
  private elComboBox = document.getElementById('hud-combo-box')!;
  private elTime = document.getElementById('hud-time')!;
  private elPhaseBadge = document.getElementById('hud-phase-badge')!;
  private elSpeed = document.getElementById('hud-speed')!;
  private elHudWorldBadge = document.getElementById('hud-world-badge')!;
  private elTitleComplexBadge = document.getElementById('title-complex-badge')!;
  private elTitleComplexText = document.getElementById('title-complex-text')!;
  private elCallout = document.getElementById('hud-callout')!;
  private elWarmupTip = document.getElementById('hud-warmup-tip')!;
  private elCvDot = document.getElementById('cv-dot')!;
  private elCvStatus = document.getElementById('cv-status-text')!;
  private elCvPreviewWrap = document.getElementById('cv-preview-wrap')!;
  private elCvGesture = document.getElementById('cv-gesture-pill')!;
  private elBtnCvToggle = document.getElementById('btn-cv-toggle') as HTMLButtonElement;
  private elBtnTitleCv = document.getElementById('btn-title-cv') as HTMLButtonElement;
  private elTitleBestScore = document.getElementById('title-best-score')!;
  private elTitleBestDist = document.getElementById('title-best-dist')!;
  private elGlbStatus = document.getElementById('glb-status')!;
  private elChkSkipWarmup = document.getElementById('chk-skip-warmup') as HTMLInputElement;

  private calloutTimeout = 0;
  private flashTimeout = 0;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.2, 480);
    trackToWorld(0.09, 3.2, 7.8, this.camera.position);
    this.camera.lookAt(22, 4.5, -42);

    // Post-processing pipeline
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.24,
      0.55,
      0.86,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Vision controller (4-way swipe: jump, duck, lane left, lane right)
    const videoEl = document.getElementById('cv-video') as HTMLVideoElement;
    const cvCanvas = document.getElementById('cv-canvas') as HTMLCanvasElement;
    this.vision = new VisionController(videoEl, cvCanvas, {
      onJump: () => {
        if (this.screen === 'playing') this.triggerJump();
      },
      onDuck: () => {
        if (this.screen === 'playing') this.triggerTimedDuck();
      },
      onLaneLeft: () => {
        if (this.screen === 'playing') this.shiftLane(-1);
      },
      onLaneRight: () => {
        if (this.screen === 'playing') this.shiftLane(1);
      },
      onStatusChange: (status: VisionStatus, label: string) => {
        this.visionStatus = status;
        this.elCvDot.className = `cv-dot ${status}`;
        this.elCvStatus.textContent = label;
        const active = status === 'active';
        const loading = status === 'loading';
        const error = status === 'error';
        this.elCvPreviewWrap.classList.toggle('hidden', !active);
        this.elBtnCvToggle.disabled = loading;
        this.elBtnTitleCv.disabled = loading;
        if (loading) {
          this.elBtnCvToggle.textContent = 'Cargando...';
          this.elBtnTitleCv.textContent = '⏳ Cargando Cámara CV...';
          this.elCvGesture.textContent = 'Cargando MediaPipe...';
          this.elCvGesture.className = 'cv-gesture-pill active-loading';
        } else if (active) {
          this.elBtnCvToggle.textContent = 'Apagar CV';
          this.elBtnTitleCv.textContent = '📷 Cámara CV Activa';
          this.updateGestureBadge('ninguno');
        } else if (error) {
          this.elBtnCvToggle.textContent = 'Reintentar CV';
          this.elBtnTitleCv.textContent = '📷 Reintentar Cámara CV';
          this.elCvGesture.textContent = 'Modo teclado activo';
          this.elCvGesture.className = 'cv-gesture-pill active-error';
        } else {
          this.elBtnCvToggle.textContent = 'Activar CV';
          this.elBtnTitleCv.textContent = '📷 Activar Cámara CV';
          this.updateGestureBadge('ninguno');
        }
      },
      onGestureChange: (gesture) => {
        this.updateGestureBadge(gesture);
      },
    });

    this.cvSpeedPreset = this.loadCvSpeedPreset();
    this.vision.setSpeedPreset(this.cvSpeedPreset);

    this.handleResize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('beforeunload', this.handleBeforeUnload);
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });
  }

  public async init(): Promise<void> {
    const records = await loadRecords();
    this.bestScore = records.bestScore;
    this.bestDistance = records.bestDistance;
    this.paletteIndex = records.paletteIndex;
    this.updateTitleRecords();

    const [models, complexModel] = await Promise.all([
      loadAllModels(),
      loadComplexModel(),
    ]);
    this.models = models;

    this.world = new PlazaWorld(this.scene, this.models, complexModel);
    this.complexLoaded = this.world.complexLoaded;
    this.updateComplexStatusUI();
    this.course = new CourseManager(this.scene, this.models);

    this.playerRoot.rotation.order = 'YXZ';
    const avatarClone = this.models.avatar.clone();
    applyAvatarPalette(avatarClone, this.paletteIndex);
    this.avatarJoints = extractAvatarJoints(avatarClone, false);
    this.playerRoot.add(avatarClone);
    trackToWorld(0, 0, 0, this.playerPos);
    this.playerRoot.position.copy(this.playerPos);
    this.scene.add(this.playerRoot);

    this.course.reset(false);

    this.setupUI();
    this.setupKeyboard();
    this.exposeWindowGame();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.catch(() => {});
    }

    this.timer.reset();
    this.animate(0);
  }

  private setupUI(): void {
    document.getElementById('btn-start')!.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playSfx('click');
      this.startGame(false);
    });

    this.elBtnTitleCv.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playSfx('click');
      void this.vision.toggle();
    });

    this.elBtnCvToggle.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playSfx('click');
      void this.vision.toggle();
    });

    document.getElementById('btn-cv-calibrate')!.addEventListener('click', () => {
      this.audio.playSfx('click');
      this.vision.calibrate();
      this.showCallout('CÁMARA CALIBRADA', false);
    });

    const speedButtons = document.querySelectorAll<HTMLButtonElement>('.cv-speed-btn');
    speedButtons.forEach((btn) => {
      const preset = btn.dataset.speed;
      if (!isSwipeSpeedPreset(preset)) return;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('click');
        this.applyCvSpeedPreset(preset, true);
      });
    });
    this.applyCvSpeedPreset(this.cvSpeedPreset, false);

    document.getElementById('btn-mute')!.addEventListener('click', (e) => {
      this.audio.unlock();
      const muted = this.audio.toggleMute();
      (e.currentTarget as HTMLButtonElement).textContent = muted ? '🔇' : '🔊';
    });

    document.getElementById('btn-pause')!.addEventListener('click', () => {
      this.audio.playSfx('click');
      this.pauseGame();
    });

    document.getElementById('btn-resume')!.addEventListener('click', () => {
      this.audio.playSfx('click');
      this.resumeGame();
    });

    document.getElementById('btn-pause-restart')!.addEventListener('click', () => {
      this.audio.playSfx('click');
      this.startGame(this.elChkSkipWarmup.checked);
    });

    document.getElementById('btn-pause-title')!.addEventListener('click', () => {
      this.audio.playSfx('click');
      this.returnToTitle();
    });

    document.getElementById('btn-retry')!.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playSfx('click');
      this.startGame(this.elChkSkipWarmup.checked);
    });

    document.getElementById('btn-go-title')!.addEventListener('click', () => {
      this.audio.playSfx('click');
      this.returnToTitle();
    });

    const swatches = document.querySelectorAll<HTMLButtonElement>('.swatch-btn');
    swatches.forEach((btn) => {
      const idx = Number(btn.dataset.palette || 0);
      btn.classList.toggle('active', idx === this.paletteIndex);
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('click');
        this.paletteIndex = idx;
        swatches.forEach((b) => b.classList.toggle('active', b === btn));
        if (!this.avatarJoints.isCustomGlb) {
          applyAvatarPalette(this.avatarJoints.root as THREE.Group, idx);
        }
        saveRecords({ bestScore: this.bestScore, bestDistance: this.bestDistance, paletteIndex: idx });
      });
    });

    const glbInput = document.getElementById('glb-upload') as HTMLInputElement;
    glbInput.addEventListener('change', async () => {
      const file = glbInput.files?.[0];
      if (!file) return;
      this.elGlbStatus.textContent = 'Cargando modelo...';
      try {
        const customModel = await loadCustomGlbFromFile(file);
        this.playerRoot.clear();
        this.playerRoot.add(customModel);
        this.avatarJoints = extractAvatarJoints(customModel, true);
        this.elGlbStatus.textContent = `Cargado: ${file.name.slice(0, 18)}`;
      } catch {
        this.elGlbStatus.textContent = 'Error al leer .GLB';
      }
    });
  }

  private setupKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (e.repeat && (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW')) return;

      if (this.screen === 'gameover') {
        if (e.code === 'KeyR' || e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          this.audio.unlock();
          this.startGame(this.elChkSkipWarmup.checked);
        }
        return;
      }

      if (this.screen === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          this.audio.unlock();
          this.startGame(false);
        }
        return;
      }

      if (e.code === 'KeyP' || e.code === 'Escape') {
        e.preventDefault();
        if (this.screen === 'playing') this.pauseGame();
        else if (this.screen === 'paused') this.resumeGame();
        return;
      }

      if (this.screen !== 'playing') return;

      switch (e.code) {
        case 'Space':
        case 'ArrowUp':
        case 'KeyW':
          e.preventDefault();
          this.triggerJump();
          break;
        case 'ArrowDown':
        case 'KeyS':
          e.preventDefault();
          if (!this.duckHeldKey) this.audio.playSfx('duck');
          this.duckHeldKey = true;
          this.duckTimer = Math.max(this.duckTimer, 0.38);
          break;
        case 'ArrowLeft':
        case 'KeyA':
          e.preventDefault();
          this.shiftLane(-1);
          break;
        case 'ArrowRight':
        case 'KeyD':
          e.preventDefault();
          this.shiftLane(1);
          break;
        case 'KeyR':
          e.preventDefault();
          this.startGame(this.elChkSkipWarmup.checked);
          break;
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        this.duckHeldKey = false;
      }
    });
  }

  private pollHardwareGamepad(): void {
    if (this.screen !== 'playing') return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[0];
    if (!gp) return;

    const btn = (idx: number) => Boolean(gp.buttons[idx]?.pressed);
    const justPressed = (idx: number) => btn(idx) && !this.prevGpButtons[idx];

    if (justPressed(0) || justPressed(12)) this.triggerJump();
    if (justPressed(14)) this.shiftLane(-1);
    if (justPressed(15)) this.shiftLane(1);

    const ax = gp.axes[0] || 0;
    if (ax < -0.55 && this.prevGpAxisX >= -0.55) this.shiftLane(-1);
    if (ax > 0.55 && this.prevGpAxisX <= 0.55) this.shiftLane(1);
    this.prevGpAxisX = ax;

    const gpDuck = btn(1) || btn(13) || (gp.axes[1] || 0) > 0.55;
    if (gpDuck && !this.duckHeldKey) {
      this.duckTimer = 0.28;
    }

    this.prevGpButtons = gp.buttons.map((b) => b.pressed);
  }

  private loadCvSpeedPreset(): SwipeSpeedPreset {
    try {
      const stored = window.localStorage.getItem(CV_SPEED_STORAGE_KEY);
      if (isSwipeSpeedPreset(stored)) return stored;
    } catch {
      // Sin acceso a localStorage, mantener el preset predeterminado.
    }
    return DEFAULT_SPEED_PRESET;
  }

  private applyCvSpeedPreset(preset: SwipeSpeedPreset, persist: boolean): void {
    this.cvSpeedPreset = preset;
    this.vision.setSpeedPreset(preset);
    const speedButtons = document.querySelectorAll<HTMLButtonElement>('.cv-speed-btn');
    speedButtons.forEach((btn) => {
      const isSelected = btn.dataset.speed === preset;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
    if (persist) {
      try {
        window.localStorage.setItem(CV_SPEED_STORAGE_KEY, preset);
      } catch {
        // Ignorar fallos de cuota o modo privado.
      }
    }
  }

  private canShowKeyboardGestureBadge(): boolean {
    return this.visionStatus !== 'active' && this.visionStatus !== 'loading';
  }

  private shiftLane(dir: -1 | 1): void {
    const next = Math.max(-1, Math.min(1, this.lane + dir));
    if (next !== this.lane) {
      this.lane = next;
      this.audio.playSfx('lane');
      if (this.canShowKeyboardGestureBadge()) {
        this.keyLaneBadgeTimer = 0.28;
        this.updateGestureBadge(dir < 0 ? 'izquierda' : 'derecha');
      }
    }
  }

  private triggerJump(): void {
    if (this.isJumping && this.playerY > 0.15) return;
    this.isJumping = true;
    this.velY = JUMP_VELOCITY;
    this.duckTimer = 0;
    this.audio.playSfx('jump');
    this.world.spawnBurst(
      new THREE.Vector3(this.playerPos.x, 0.15, this.playerPos.z),
      0xf5d6a7,
      8,
      3.2,
    );
    if (this.canShowKeyboardGestureBadge()) {
      this.updateGestureBadge('saltar');
    }
  }

  private triggerTimedDuck(): void {
    this.duckTimer = Math.max(this.duckTimer, SWIPE_DUCK_DURATION);
    this.audio.playSfx('duck');
    if (this.canShowKeyboardGestureBadge()) {
      this.updateGestureBadge('agacharse');
    }
  }

  private isDuckingActive(): boolean {
    return !this.isJumping && (this.duckHeldKey || this.duckTimer > 0);
  }

  public startGame(skipWarmup = false): void {
    this.audio.unlock();
    this.skipWarmupOnRun = skipWarmup;
    this.screen = 'playing';
    this.phase = skipWarmup ? 'course' : 'warmup';
    this.lane = 0;
    this.laneOffset = 0;
    this.theta = 0;
    this.playerY = 0;
    this.velY = 0;
    this.isJumping = false;
    this.duckHeldKey = false;
    this.duckTimer = 0;
    this.keyLaneBadgeTimer = 0;
    this.shakeTimer = 0;
    this.score = 0;
    this.distance = skipWarmup ? WARMUP_END_DIST : 0;
    this.lapsCompleted = 0;
    this.combo = 1;
    this.maxCombo = 1;
    this.timeRemaining = INITIAL_TIME;
    this.tokensCollected = 0;
    this.dodgesCount = 0;
    this.speed = skipWarmup ? COURSE_START_SPEED : BASE_SPEED;
    this.overtimeAnnounced = false;
    this.courseAnnounced = skipWarmup;

    trackToWorld(0, 0, 0, this.playerPos);
    this.playerRoot.position.copy(this.playerPos);
    this.playerRoot.rotation.set(0, 0, 0);

    this.world.reset();
    this.course.reset(skipWarmup);
    this.audio.setBgmRate(1.0);

    this.elTitle.classList.add('hidden');
    this.elPause.classList.add('hidden');
    this.elGameOver.classList.add('hidden');
    this.elHud.classList.remove('hidden');
    this.elWarmupTip.classList.add('hidden');
    this.elCallout.classList.add('hidden');

    this.updateHud();
  }

  public pauseGame(): void {
    if (this.screen !== 'playing') return;
    this.screen = 'paused';
    this.elPause.classList.remove('hidden');
  }

  public resumeGame(): void {
    if (this.screen !== 'paused') return;
    this.screen = 'playing';
    this.elPause.classList.add('hidden');
    this.timer.reset();
  }

  private returnToTitle(): void {
    this.screen = 'title';
    this.theta = 0;
    this.lane = 0;
    this.laneOffset = 0;
    this.playerY = 0;
    trackToWorld(0, 0, 0, this.playerPos);
    this.playerRoot.position.copy(this.playerPos);
    this.playerRoot.rotation.set(0, 0, 0);

    this.elHud.classList.add('hidden');
    this.elPause.classList.add('hidden');
    this.elGameOver.classList.add('hidden');
    this.elTitle.classList.remove('hidden');
    this.updateTitleRecords();
  }

  private triggerGameOver(reason: string): void {
    this.screen = 'gameover';
    this.shakeTimer = 0.35;
    this.audio.playSfx('hit');
    this.flashScreen('flash-hit');
    this.world.spawnBurst(
      new THREE.Vector3(this.playerPos.x, 0.9, this.playerPos.z),
      0xe85d38,
      18,
      6.2,
    );

    const finalScore = Math.floor(this.score);
    const finalDist = Math.floor(this.distance);
    if (finalScore > this.bestScore) this.bestScore = finalScore;
    if (finalDist > this.bestDistance) this.bestDistance = finalDist;
    saveRecords({
      bestScore: this.bestScore,
      bestDistance: this.bestDistance,
      paletteIndex: this.paletteIndex,
    });

    document.getElementById('go-title')!.textContent =
      this.phase === 'overtime' ? '¡FIN DEL TIEMPO EXTRA!' : '¡TROPEZASTE!';
    document.getElementById('go-reason')!.textContent = reason;
    document.getElementById('go-score')!.textContent = String(finalScore);
    document.getElementById('go-dist')!.textContent = `Vuelta ${this.lapsCompleted + 1} • ${finalDist} m`;
    document.getElementById('go-combo')!.textContent = `x${this.maxCombo}`;
    document.getElementById('go-best')!.textContent = String(this.bestScore);

    this.elGameOver.classList.remove('hidden');
  }

  private flashScreen(cls: 'flash-gold' | 'flash-hit'): void {
    this.elFlash.className = cls;
    window.clearTimeout(this.flashTimeout);
    this.flashTimeout = window.setTimeout(() => {
      this.elFlash.className = '';
    }, 180);
  }

  private showCallout(text: string, isHighlight: boolean): void {
    this.elCallout.textContent = text;
    this.elCallout.className = isHighlight ? 'callout highlight' : 'callout';
    window.clearTimeout(this.calloutTimeout);
    this.calloutTimeout = window.setTimeout(() => {
      this.elCallout.classList.add('hidden');
    }, 1250);
  }

  private updateComplexStatusUI(): void {
    const loaded = this.world ? this.world.complexLoaded : this.complexLoaded;
    this.complexLoaded = loaded;

    if (loaded) {
      this.elTitleComplexBadge.className = 'complex-status-badge loaded';
      this.elTitleComplexText.textContent = 'Complejo Centro San Luis (.GLB) cargado';
      this.elHudWorldBadge.className = 'world-badge loaded';
      this.elHudWorldBadge.textContent = 'SAN LUIS .GLB';
    } else {
      this.elTitleComplexBadge.className = 'complex-status-badge fallback';
      this.elTitleComplexText.textContent = 'Modo respaldo procedural (sin .GLB)';
      this.elHudWorldBadge.className = 'world-badge fallback';
      this.elHudWorldBadge.textContent = 'MODO RESPALDO';
    }
  }

  private updateGestureBadge(gesture: GestureName): void {
    const labels: Record<GestureName, string> = {
      ninguno: 'Gesto: Listo',
      saltar: 'Gesto: ↑ SALTAR',
      agacharse: 'Gesto: ↓ AGACHARSE',
      izquierda: 'Gesto: ← IZQUIERDA',
      derecha: 'Gesto: → DERECHA',
    };
    this.elCvGesture.textContent = labels[gesture];
    this.elCvGesture.className = 'cv-gesture-pill';
    if (gesture === 'saltar') this.elCvGesture.classList.add('active-jump');
    else if (gesture === 'agacharse') this.elCvGesture.classList.add('active-duck');
    else if (gesture === 'izquierda') this.elCvGesture.classList.add('active-left');
    else if (gesture === 'derecha') this.elCvGesture.classList.add('active-right');
  }

  private updateTitleRecords(): void {
    this.elTitleBestScore.textContent = String(Math.floor(this.bestScore));
    this.elTitleBestDist.textContent = `${Math.floor(this.bestDistance)} m`;
  }

  private updateHud(): void {
    this.elScore.textContent = String(Math.floor(this.score));
    this.elLap.textContent = String(this.lapsCompleted + 1);
    this.elDist.textContent = `${Math.floor(this.distance)} m`;
    this.elCombo.textContent = `x${this.combo}`;
    this.elComboBox.classList.toggle('hot', this.combo >= 3);

    if (this.phase === 'overtime') {
      this.elTime.textContent = '∞';
      this.elPhaseBadge.textContent = `TIEMPO EXTRA • VUELTA ${this.lapsCompleted + 1}`;
      this.elPhaseBadge.className = 'phase-badge overtime';
    } else if (this.phase === 'warmup') {
      this.elTime.textContent = `${Math.max(0, this.timeRemaining).toFixed(1)}s`;
      this.elPhaseBadge.textContent = 'CIRCUITO CIRCULAR • CALENTAMIENTO';
      this.elPhaseBadge.className = 'phase-badge';
    } else {
      this.elTime.textContent = `${Math.max(0, this.timeRemaining).toFixed(1)}s`;
      this.elPhaseBadge.textContent = 'CIRCUITO CIRCULAR • VUELTA 1';
      this.elPhaseBadge.className = 'phase-badge';
    }

    const pct = Math.round((this.speed / BASE_SPEED) * 100);
    this.elSpeed.textContent = `${pct}% VEL`;
  }

  public stepSimulation(dt: number): void {
    this.elapsed += dt;

    if (this.screen === 'title') {
      // Encuadre panorámico adelantado al arco de salida (theta > 0) para lucir el complejo San Luis sin columnas delante
      const sway = Math.sin(this.elapsed * 0.28);
      trackToWorld(
        0.10 + sway * 0.045,
        3.1 + Math.cos(this.elapsed * 0.32) * 0.85,
        7.8 + Math.sin(this.elapsed * 0.36) * 0.55,
        this.camPosScratch,
      );
      if (this.complexLoaded) {
        this.camLookScratch.set(20 + sway * 5, 4.6, -38 - sway * 6);
      } else {
        trackToWorld(0.28, -3.5, 2.8, this.camLookScratch);
      }
      this.camera.position.copy(this.camPosScratch);
      this.camera.lookAt(this.camLookScratch);
      this.animateAvatar(dt, false, false, true);
      this.world.update(this.playerPos, dt);
      return;
    }

    if (this.screen !== 'playing') {
      if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      this.world.update(this.playerPos, dt);
      return;
    }

    this.pollHardwareGamepad();

    if (this.duckTimer > 0) this.duckTimer = Math.max(0, this.duckTimer - dt);
    if (this.keyLaneBadgeTimer > 0) this.keyLaneBadgeTimer = Math.max(0, this.keyLaneBadgeTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    if (this.distance < WARMUP_END_DIST) {
      this.phase = 'warmup';
    } else if (this.lapsCompleted === 0 && this.distance < OVERTIME_START_DIST) {
      this.phase = 'course';
      if (!this.courseAnnounced) {
        this.courseAnnounced = true;
        this.elWarmupTip.classList.add('hidden');
        this.showCallout('¡COMIENZA EL CIRCUITO!', false);
        this.flashScreen('flash-gold');
        this.audio.playSfx('dodge');
      }
    } else {
      this.phase = 'overtime';
      if (!this.overtimeAnnounced) {
        this.overtimeAnnounced = true;
        this.showCallout('¡TIEMPO EXTRA INFINITO!', true);
        this.flashScreen('flash-gold');
        this.audio.playSfx('overtime');
      }
    }

    const lapFrac = (this.theta % (Math.PI * 2)) / (Math.PI * 2);
    let targetSpeed = BASE_SPEED;
    if (this.phase === 'course') {
      const progress = Math.max(0, Math.min(1, (this.distance - WARMUP_END_DIST) / (LAP_LENGTH - WARMUP_END_DIST)));
      targetSpeed = COURSE_START_SPEED + progress * 2.4;
    } else if (this.phase === 'overtime') {
      const lapBoost = Math.max(0, this.lapsCompleted - 1) * 1.75;
      targetSpeed = 17.0 + lapBoost + lapFrac * 1.25;
    }

    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 6);
    this.audio.setBgmRate(0.96 + Math.min(0.32, (this.speed - BASE_SPEED) * 0.016));

    const ds = this.speed * dt;
    this.theta += ds / TRACK_RADIUS;
    this.distance += ds;
    this.score += ds * (this.phase === 'overtime' ? 2.2 : 1.0) * this.combo;

    const newLaps = Math.floor(this.theta / (Math.PI * 2));
    if (newLaps > this.lapsCompleted) {
      this.lapsCompleted = newLaps;
      const lapBonus = 300 * this.combo;
      this.score += lapBonus;
      this.timeRemaining = Math.min(MAX_TIME_CAP, this.timeRemaining + 10.0);
      this.flashScreen('flash-gold');
      this.audio.playSfx('overtime');
      this.showCallout(`¡VUELTA ${this.lapsCompleted + 1}! +${lapBonus}`, true);
      this.world.spawnBurst(
        new THREE.Vector3(this.playerPos.x, 1.5, this.playerPos.z),
        0xffd166,
        22,
        6.5,
      );
    }

    if (this.phase !== 'overtime') {
      this.timeRemaining -= dt;
      if (this.timeRemaining <= 0) {
        this.timeRemaining = 0;
        this.triggerGameOver('¡Se acabó el tiempo antes de completar la vuelta!');
        return;
      }
    }

    const targetLaneOffset = LANE_OFFSETS[this.lane + 1];
    this.laneOffset += (targetLaneOffset - this.laneOffset) * Math.min(1, dt * 14);

    if (this.isJumping) {
      this.playerY += this.velY * dt;
      this.velY -= GRAVITY * dt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        this.velY = 0;
        this.isJumping = false;
        trackToWorld(this.theta, this.laneOffset, 0.1, this.playerPos);
        this.world.spawnBurst(this.playerPos.clone(), 0xe6ccb2, 5, 2.2);
      }
    }

    const ducking = this.isDuckingActive();
    if (this.canShowKeyboardGestureBadge()) {
      if (this.keyLaneBadgeTimer <= 0) {
        if (ducking) this.updateGestureBadge('agacharse');
        else if (!this.isJumping) this.updateGestureBadge('ninguno');
      }
    }

    trackToWorld(this.theta, this.laneOffset, this.playerY, this.playerPos);
    this.playerRoot.position.copy(this.playerPos);
    this.playerRoot.rotation.y = this.theta;
    this.animateAvatar(dt, this.isJumping, ducking, false);

    this.world.update(this.playerPos, dt);
    this.course.ensureSpawned(this.theta, this.skipWarmupOnRun);
    this.course.update(this.theta, this.elapsed, dt);

    this.checkTokens();
    this.checkObstacles(ducking);

    const camBackAngle = 7.1 / TRACK_RADIUS;
    const camAheadAngle = 12.5 / TRACK_RADIUS;

    trackToWorld(
      this.theta - camBackAngle,
      this.laneOffset * 0.48,
      3.85 + this.playerY * 0.30,
      this.camPosScratch,
    );

    if (this.shakeTimer > 0) {
      trackRadial(this.theta, this.radialScratch);
      this.camPosScratch.addScaledVector(this.radialScratch, (Math.random() - 0.5) * 0.45);
      this.camPosScratch.y += (Math.random() - 0.5) * 0.32;
    }

    trackToWorld(
      this.theta + camAheadAngle,
      this.laneOffset * 0.35,
      1.35 + this.playerY * 0.20,
      this.camLookScratch,
    );

    this.camera.position.copy(this.camPosScratch);
    this.camera.lookAt(this.camLookScratch);

    this.updateHud();
  }

  private checkTokens(): void {
    const playerCenterY = this.playerY + (this.isDuckingActive() ? 0.52 : 0.95);
    for (const t of this.course.tokens) {
      if (t.collected) continue;
      const arcDist = Math.abs((t.theta - this.theta) * TRACK_RADIUS);
      const radialDist = Math.abs(t.laneOffset - this.laneOffset);
      const dy = Math.abs(t.y - playerCenterY);

      if (arcDist < 1.18 && radialDist < 1.18 && dy < 1.18) {
        t.collected = true;
        this.tokensCollected++;
        this.combo = Math.min(5, this.combo + 1);
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.score += 100 * this.combo;
        this.timeRemaining = Math.min(MAX_TIME_CAP, this.timeRemaining + 1.5);
        this.audio.playSfx('token', 0.96 + this.combo * 0.06);
        this.world.spawnBurst(t.mesh.position.clone(), 0xffd166, 12, 4.8);
      }
    }
  }

  private checkObstacles(ducking: boolean): void {
    let activeTip = '';

    for (const o of this.course.obstacles) {
      const arcAhead = (o.theta - this.theta) * TRACK_RADIUS;
      if (o.warmupTip && arcAhead > 1.5 && arcAhead < 24) {
        activeTip = o.warmupTip;
      }

      if (o.resolved) continue;

      const sameLane = Math.abs(o.laneOffset - this.laneOffset) < 1.12;
      const arcOverlap = Math.abs(arcAhead) < 0.82;

      if (sameLane && arcOverlap) {
        if (o.kind === 'bench' || o.kind === 'barrier') {
          if (this.playerY < 0.68) {
            const label =
              o.kind === 'bench'
                ? 'Tropezaste con una banca de concreto y madera.'
                : 'Tropezaste con una jardinera de ladrillo y agaves.';
            this.triggerGameOver(label);
            return;
          }
        } else if (o.kind === 'pergola') {
          if (!ducking || this.playerY > 0.32) {
            this.triggerGameOver('Golpeaste la viga de la pérgola metálica. ¡Agáchate a tiempo!');
            return;
          }
        } else if (o.kind === 'bollard') {
          this.triggerGameOver('Chocaste contra los bolardos del circuito.');
          return;
        } else if (o.kind === 'tree') {
          this.triggerGameOver('Chocaste contra un mezquite en jardinera de ladrillo.');
          return;
        }
      }

      if (!o.resolved && arcAhead < -0.85) {
        o.resolved = true;
        if (sameLane && (o.kind === 'bench' || o.kind === 'barrier' || o.kind === 'pergola')) {
          this.dodgesCount++;
          this.score += 50 * this.combo;
          this.audio.playSfx('dodge');
          this.flashScreen('flash-gold');
          this.showCallout(`¡ESQUIVE PERFECTO! +${50 * this.combo}`, false);
          this.world.spawnBurst(
            new THREE.Vector3(this.playerPos.x, 1.1, this.playerPos.z),
            0xf5b041,
            10,
            4.2,
          );
        }
      }
    }

    if (activeTip && this.phase === 'warmup') {
      this.elWarmupTip.textContent = activeTip;
      this.elWarmupTip.classList.remove('hidden');
    } else if (this.phase === 'warmup') {
      this.elWarmupTip.classList.add('hidden');
    }
  }

  private animateAvatar(
    dt: number,
    jumping: boolean,
    ducking: boolean,
    idle: boolean,
  ): void {
    const j = this.avatarJoints;
    if (!j) return;

    const targetScaleY = ducking ? 0.56 : jumping ? 1.08 : 1.0;
    const targetScaleXZ = ducking ? 1.16 : jumping ? 0.95 : 1.0;
    j.root.scale.y += (targetScaleY - j.root.scale.y) * Math.min(1, dt * 16);
    j.root.scale.x += (targetScaleXZ - j.root.scale.x) * Math.min(1, dt * 16);
    j.root.scale.z += (targetScaleXZ - j.root.scale.z) * Math.min(1, dt * 16);

    const targetTilt = idle ? 0 : ducking ? -0.35 : -0.10;
    this.playerRoot.rotation.x += (targetTilt - this.playerRoot.rotation.x) * Math.min(1, dt * 12);

    const laneDiff = LANE_OFFSETS[this.lane + 1] - this.laneOffset;
    this.playerRoot.rotation.z = THREE.MathUtils.clamp(-laneDiff * 0.14, -0.28, 0.28);

    if (j.isCustomGlb || !j.legLeft || !j.legRight || !j.armLeft || !j.armRight) {
      return;
    }

    if (idle) {
      const breath = Math.sin(this.elapsed * 2.5) * 0.03;
      if (j.hips) j.hips.position.y = 0.88 + breath;
      j.legLeft.rotation.x = 0;
      j.legRight.rotation.x = 0;
      j.armLeft.rotation.x = Math.sin(this.elapsed * 2.0) * 0.08;
      j.armRight.rotation.x = -Math.sin(this.elapsed * 2.0) * 0.08;
      return;
    }

    this.runCycle += dt * (this.speed * 0.78);

    if (jumping) {
      j.legLeft.rotation.x = -0.55;
      j.legRight.rotation.x = 0.45;
      j.armLeft.rotation.x = -0.85;
      j.armRight.rotation.x = -0.65;
    } else if (ducking) {
      j.legLeft.rotation.x = -0.35;
      j.legRight.rotation.x = 0.35;
      j.armLeft.rotation.x = 0.55;
      j.armRight.rotation.x = 0.55;
    } else {
      const s = Math.sin(this.runCycle);
      j.legLeft.rotation.x = s * 0.75;
      j.legRight.rotation.x = -s * 0.75;
      j.armLeft.rotation.x = -s * 0.65;
      j.armRight.rotation.x = s * 0.65;
      if (j.hips) {
        j.hips.position.y = 0.88 + Math.abs(Math.cos(this.runCycle)) * 0.07;
      }
    }
  }

  private animate = (time: number): void => {
    requestAnimationFrame(this.animate);
    this.timer.update(time);
    const dt = Math.min(this.timer.getDelta(), 0.05);
    this.stepSimulation(dt);
    this.composer.render();
  };

  private handleBeforeUnload = (): void => {
    this.vision.dispose();
  };

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  };

  private getStateSnapshot(): GameStateSnapshot {
    trackTangent(this.theta, this.tangentScratch);
    return {
      screen: this.screen,
      phase: this.phase,
      score: Math.floor(this.score),
      bestScore: Math.floor(this.bestScore),
      distance: Math.floor(this.distance),
      bestDistance: Math.floor(this.bestDistance),
      lap: this.lapsCompleted + 1,
      lapsCompleted: this.lapsCompleted,
      combo: this.combo,
      maxCombo: this.maxCombo,
      timeRemaining: Number(this.timeRemaining.toFixed(1)),
      lives: this.screen === 'gameover' ? 0 : 1,
      tokensCollected: this.tokensCollected,
      dodgesCount: this.dodgesCount,
      cvActive: this.vision.isActive(),
      cvGesture: this.vision.getGesture(),
      complexLoaded: this.world ? this.world.complexLoaded : this.complexLoaded,
      player: {
        lane: this.lane,
        laneOffset: Number(this.laneOffset.toFixed(2)),
        theta: Number(this.theta.toFixed(3)),
        x: Number(this.playerPos.x.toFixed(2)),
        y: Number(this.playerY.toFixed(2)),
        z: Number(this.playerPos.z.toFixed(2)),
        isJumping: this.isJumping,
        isDucking: this.isDuckingActive(),
        speed: Number(this.speed.toFixed(1)),
      },
    };
  }

  private exposeWindowGame(): void {
    const self = this;
    window.game = {
      get state() {
        return self.getStateSnapshot();
      },
      sim(seconds: number) {
        const steps = Math.max(1, Math.round(seconds * 60));
        const stepDt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          self.stepSimulation(stepDt);
        }
      },
      pause() {
        self.pauseGame();
      },
      resume() {
        self.resumeGame();
      },
      startGame(skipWarmup = false) {
        self.startGame(skipWarmup);
      },
      resetRun(skipWarmup = false) {
        self.startGame(skipWarmup);
      },
      triggerAction(action) {
        if (action === 'jump') self.triggerJump();
        else if (action === 'duck') self.triggerTimedDuck();
        else if (action === 'left') self.shiftLane(-1);
        else if (action === 'right') self.shiftLane(1);
      },
    };
  }
}

const app = new PlazaEscapadaGame();
app.init().catch((err) => {
  console.error('Error iniciando Plaza Escapada Virtual:', err);
});
