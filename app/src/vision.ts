import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { GestureName, SwipeDirection, VisionStatus } from './types';
import {
  createSwipeGestureState,
  NUM_HANDS,
  type SwipeSpeedPreset,
} from './swipeGestureState';
import { drawHandOverlay } from './handOverlay';

export type { SwipeSpeedPreset } from './swipeGestureState';

export interface VisionCallbacks {
  onJump: () => void;
  onDuck: () => void;
  onLaneLeft: () => void;
  onLaneRight: () => void;
  onStatusChange: (status: VisionStatus, label: string) => void;
  onGestureChange: (gesture: GestureName) => void;
}

export const DETECTION_INTERVAL_MS = 25;
const SWIPE_INDICATOR_MS = 220;
const GESTURE_BADGE_MS = 220;

export function resolveMediaPipeAssetUrl(path: string, baseUrl = import.meta.env.BASE_URL): string {
  return `${baseUrl.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
}

export function isLikelyVirtualCamera(label: string): boolean {
  return /virtual|obs|manycam|snap camera|iriun|droidcam|camo|vcam/i.test(label);
}

export function sortVideoDevicesForAuto(devices: MediaDeviceInfo[]): MediaDeviceInfo[] {
  return [...devices].sort(
    (a, b) => Number(isLikelyVirtualCamera(a.label)) - Number(isLikelyVirtualCamera(b.label)),
  );
}

export async function listVideoDevices(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return sortVideoDevicesForAuto(devices.filter((d) => d.kind === 'videoinput'));
}

export class VisionController {
  private active = false;
  private disposed = false;
  private startToken = 0;
  private currentGesture: GestureName = 'ninguno';
  private lastSwipe: SwipeDirection | null = null;
  private lastSwipeUntil = 0;
  private stream: MediaStream | null = null;
  private landmarker: HandLandmarker | null = null;
  private raf = 0;
  private lastDetect = 0;
  private gestureTimer = 0;
  private gestureState = createSwipeGestureState();

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly previewCanvas: HTMLCanvasElement,
    private readonly cb: VisionCallbacks,
  ) {}

  public isActive(): boolean {
    return this.active;
  }

  public getGesture(): GestureName {
    return this.currentGesture;
  }

  public setSpeedPreset(preset: SwipeSpeedPreset): void {
    this.gestureState.setSpeedPreset(preset);
    if (this.active) {
      this.renderCurrentOverlay([], null);
    }
  }

  public getSpeedPreset(): SwipeSpeedPreset {
    return this.gestureState.getSpeedPreset();
  }

  public calibrate(): void {
    // Limpia el bloqueo del operador actual para re-enganchar a la mano más cercana al frente.
    this.gestureState.calibrate();
    this.lastSwipe = null;
    this.lastSwipeUntil = 0;
    this.setGesture('ninguno');
  }

  public async toggle(): Promise<boolean> {
    if (this.active) {
      this.stop();
      return false;
    }
    return this.start();
  }

  public async start(): Promise<boolean> {
    if (this.active) return true;
    if (this.disposed) return false;

    const token = ++this.startToken;
    this.cb.onStatusChange('loading', 'Cargando MediaPipe...');

    try {
      if (!this.landmarker) {
        const wasmUrl = resolveMediaPipeAssetUrl('mediapipe/wasm');
        const vision = await FilesetResolver.forVisionTasks(wasmUrl);
        if (this.disposed || token !== this.startToken) return false;

        const modelAssetPath = resolveMediaPipeAssetUrl('mediapipe/hand_landmarker.task');
        const commonOptions = {
          runningMode: 'VIDEO' as const,
          numHands: NUM_HANDS,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        };

        try {
          this.landmarker = await HandLandmarker.createFromOptions(vision, {
            ...commonOptions,
            baseOptions: { modelAssetPath, delegate: 'GPU' },
          });
        } catch {
          this.landmarker = await HandLandmarker.createFromOptions(vision, {
            ...commonOptions,
            baseOptions: { modelAssetPath, delegate: 'CPU' },
          });
        }
      }

      if (this.disposed || token !== this.startToken) return false;

      const devices = await listVideoDevices();
      const physical = devices.find((d) => !isLikelyVirtualCamera(d.label));
      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: physical
            ? {
                deviceId: { exact: physical.deviceId },
                width: { ideal: 480 },
                height: { ideal: 360 },
                frameRate: { ideal: 30 },
                facingMode: 'user',
              }
            : {
                width: { ideal: 480 },
                height: { ideal: 360 },
                frameRate: { ideal: 30 },
                facingMode: 'user',
              },
        });
      } catch {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            width: { ideal: 480 },
            height: { ideal: 360 },
            frameRate: { ideal: 30 },
            facingMode: 'user',
          },
        });
      }

      if (this.disposed || token !== this.startToken) {
        mediaStream.getTracks().forEach((t) => t.stop());
        return false;
      }

      this.stream = mediaStream;
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();

      if (this.disposed || token !== this.startToken) {
        this.releaseStream();
        return false;
      }

      this.active = true;
      this.lastDetect = 0;
      this.lastSwipe = null;
      this.lastSwipeUntil = 0;
      this.gestureState.reset();
      this.renderCurrentOverlay([], null);
      this.cb.onStatusChange('active', 'Cámara activa');
      this.raf = requestAnimationFrame(this.loop);
      return true;
    } catch (error) {
      this.active = false;
      this.releaseStream();
      this.cb.onStatusChange(
        'error',
        `No se pudo iniciar visión: ${error instanceof Error ? error.message : 'error'}`,
      );
      return false;
    }
  }

  private loop = (time: number): void => {
    if (!this.active || !this.landmarker) return;

    if (time - this.lastDetect >= DETECTION_INTERVAL_MS && this.video.readyState >= 2) {
      this.lastDetect = time;
      try {
        const result = this.landmarker.detectForVideo(this.video, time);
        const landmarks = result.landmarks ?? [];
        const snap = this.gestureState.update(landmarks, result.handedness, time);

        if (snap.swipe) {
          this.lastSwipe = snap.swipe;
          this.lastSwipeUntil = time + SWIPE_INDICATOR_MS;
          const actions: Record<SwipeDirection, () => void> = {
            up: this.cb.onJump,
            down: this.cb.onDuck,
            left: this.cb.onLaneLeft,
            right: this.cb.onLaneRight,
          };
          actions[snap.swipe]();
          this.setGesture(snap.activeGesture);
        }

        const visibleSwipe = time <= this.lastSwipeUntil ? this.lastSwipe : null;
        this.renderCurrentOverlay(landmarks, visibleSwipe);
      } catch {
        // Un frame defectuoso no debe detener el bucle de cámara.
      }
    }

    this.raf = requestAnimationFrame(this.loop);
  };

  private renderCurrentOverlay(
    landmarks: ReadonlyArray<ReadonlyArray<{ x: number; y: number; z?: number }>>,
    visibleSwipe: SwipeDirection | null,
  ): void {
    const canvas = this.previewCanvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = canvas.width || 180;
    canvas.height = canvas.height || 120;
    const snap = this.gestureState.getSnapshot();
    const operatorLandmarks =
      snap.handDetected && snap.operatorHandIndex >= 0 ? landmarks[snap.operatorHandIndex] ?? null : null;
    drawHandOverlay(ctx, canvas.width, canvas.height, {
      allLandmarks: landmarks,
      operatorHandIndex: snap.operatorHandIndex,
      ignoredHandsCount: snap.ignoredHandsCount,
      landmarks: operatorLandmarks,
      cursor: snap.cursor,
      homeCenter: snap.homeCenter,
      homeRadius: snap.homeRadius,
      horizontalArmed: snap.horizontalArmed,
      verticalArmed: snap.verticalArmed,
      gesture: this.currentGesture,
      swipe: visibleSwipe,
      inCooldown: snap.inCooldown,
      armed: snap.armed,
      strokePhase: snap.strokePhase,
      mirrored: true,
    });
  }

  private setGesture(value: GestureName): void {
    this.currentGesture = value;
    this.cb.onGestureChange(value);
    window.clearTimeout(this.gestureTimer);
    if (value !== 'ninguno') {
      this.gestureTimer = window.setTimeout(() => {
        this.currentGesture = 'ninguno';
        this.cb.onGestureChange('ninguno');
      }, GESTURE_BADGE_MS);
    }
  }

  public stop(): void {
    this.startToken++;
    this.active = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.clearTimeout(this.gestureTimer);
    this.lastSwipe = null;
    this.lastSwipeUntil = 0;
    this.gestureState.reset();
    this.setGesture('ninguno');
    this.releaseStream();
    const ctx = this.previewCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, this.previewCanvas.width, this.previewCanvas.height);
    }
    this.cb.onStatusChange('off', 'Cámara: Teclado');
  }

  private releaseStream(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.landmarker?.close();
    this.landmarker = null;
  }
}
