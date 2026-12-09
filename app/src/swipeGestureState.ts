import type { GestureName, SwipeDirection } from './types';

// Límites y umbrales calibrados para operación a cualquier distancia (0.5–3 m) con bloqueo estricto a 1 sola mano.
export const NUM_HANDS = 6;
export const MIN_PALM_SIZE = 0.028;
export const MIN_HANDEDNESS_SCORE = 0.6;
export const DUPLICATE_PALM_DISTANCE = 0.08;
export const OPERATOR_GRACE_MS = 1000;
export const OPERATOR_MATCH_MAX_DIST = 0.28;
export const OPERATOR_SIZE_MIN_RATIO = 0.5;
export const OPERATOR_SIZE_MAX_RATIO = 2.0;
export const OPERATOR_SWITCH_SIZE_RATIO = 1.4;
export const OPERATOR_SWITCH_CONFIRM_FRAMES = 6;
export const REENTRY_SKIP_FRAMES = 2;
export const MAX_PALM_JUMP = 0.18;

// Escala proporcional a la palma y parámetros de zona neutra adaptativa ("Casa").
export const REF_PALM_SIZE = 0.11;
export const MIN_PALM_SCALE = 0.42;
export const MAX_PALM_SCALE = 1.45;
export const LONG_HOLD_RECENTER_MS = 1200;
export const HOME_DRIFT_TAU_SEC = 1.4;

export type SwipeSpeedPreset = 'normal' | 'rapido' | 'ultra';
export type StrokePhase = 'armed' | 'resting' | 'cooldown';
export type AxisState = 'armed' | 'displaced';

export interface SwipePresetParams {
  baseTriggerX: number;
  baseTriggerY: number;
  baseExitVelocity: number;
  rearmRatio: number;
  dominantRatio: number;
  minFireIntervalMs: number;
  restSpeed: number;
}

export const DEFAULT_SPEED_PRESET: SwipeSpeedPreset = 'rapido';

export const SWIPE_SPEED_PRESETS: Record<SwipeSpeedPreset, SwipePresetParams> = {
  normal: {
    baseTriggerX: 0.095,
    baseTriggerY: 0.088,
    baseExitVelocity: 0.36,
    rearmRatio: 0.52,
    dominantRatio: 1.3,
    minFireIntervalMs: 95,
    restSpeed: 0.22,
  },
  rapido: {
    baseTriggerX: 0.072,
    baseTriggerY: 0.066,
    baseExitVelocity: 0.28,
    rearmRatio: 0.54,
    dominantRatio: 1.25,
    minFireIntervalMs: 70,
    restSpeed: 0.24,
  },
  ultra: {
    baseTriggerX: 0.056,
    baseTriggerY: 0.052,
    baseExitVelocity: 0.22,
    rearmRatio: 0.56,
    dominantRatio: 1.2,
    minFireIntervalMs: 55,
    restSpeed: 0.26,
  },
};

export function isSwipeSpeedPreset(value: unknown): value is SwipeSpeedPreset {
  return value === 'normal' || value === 'rapido' || value === 'ultra';
}

export function computePalmScale(palmSize: number): number {
  if (!Number.isFinite(palmSize) || palmSize <= 0) return MIN_PALM_SCALE;
  return Math.min(MAX_PALM_SCALE, Math.max(MIN_PALM_SCALE, palmSize / REF_PALM_SIZE));
}

const CENTER_TIE_SIZE_EPS = 0.015;
const HANDEDNESS_MISMATCH_PENALTY = 0.08;
const SCORE_DEDUP_EPS = 0.05;
const RECENT_VELOCITY_WINDOW_MS = 90;
const MIN_RECENT_SPAN_MS = 16;
const MAX_RECENT_SAMPLES = 8;
const DOMINANT_VELOCITY_RATIO = 1.15;

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export interface Landmark {
  x: number;
  y: number;
  z?: number;
}

export interface HandednessCategory {
  categoryName?: string;
  displayName?: string;
  score?: number;
}

export type HandednessInput =
  | ReadonlyArray<HandednessCategory | null | undefined>
  | HandednessCategory
  | string
  | null
  | undefined;

export interface OperatorAnchor {
  x: number;
  y: number;
  size: number;
  handedness: string | null;
}

export interface SwipeSnapshot {
  handDetected: boolean;
  operatorHandIndex: number;
  swipe: SwipeDirection | null;
  activeGesture: GestureName;
  cursor: { x: number; y: number } | null;
  velocity: { vx: number; vy: number };
  inCooldown: boolean;
  armed: boolean;
  strokePhase: StrokePhase;
  ignoredHandsCount: number;
  operatorLocked: boolean;
  homeCenter: { x: number; y: number } | null;
  homeRadius: { x: number; y: number } | null;
  horizontalArmed: boolean;
  verticalArmed: boolean;
}

export interface SwipeState {
  update(
    landmarksList: ReadonlyArray<ReadonlyArray<Landmark>> | null | undefined,
    handednessList?: ReadonlyArray<HandednessInput> | null,
    timestampMs?: number,
  ): SwipeSnapshot;
  reset(): void;
  calibrate(): void;
  getSnapshot(): SwipeSnapshot;
  setSpeedPreset(preset: SwipeSpeedPreset): void;
  getSpeedPreset(): SwipeSpeedPreset;
}

export interface SwipeConfig {
  speedPreset?: SwipeSpeedPreset;
  baseTriggerX?: number;
  baseTriggerY?: number;
  baseExitVelocity?: number;
  rearmRatio?: number;
  dominantRatio?: number;
  minFireIntervalMs?: number;
  restSpeed?: number;
  longHoldRecenterMs?: number;
  homeDriftTauSec?: number;
  minPalmSize?: number;
  minHandednessScore?: number;
  duplicatePalmDistance?: number;
  operatorGraceMs?: number;
  operatorMatchMaxDist?: number;
  operatorSwitchSizeRatio?: number;
  operatorSwitchConfirmFrames?: number;
  reentrySkipFrames?: number;
  maxPalmJump?: number;
}

interface ParsedHandCandidate {
  index: number;
  palmX: number;
  palmY: number;
  controlX: number;
  controlY: number;
  size: number;
  handedness: string | null;
  score: number | null;
}

export function computePalmMetrics(
  points: ReadonlyArray<Landmark>,
): { center: { x: number; y: number }; size: number } | null {
  if (!Array.isArray(points) || points.length < 21) return null;
  const ids = [0, 5, 9, 13, 17];
  let sumX = 0;
  let sumY = 0;
  for (const idx of ids) {
    const p = points[idx];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    sumX += p.x;
    sumY += p.y;
  }
  const center = { x: sumX / ids.length, y: sumY / ids.length };
  let maxRadius = 0;
  for (const idx of ids) {
    const p = points[idx];
    const r = Math.hypot(p.x - center.x, p.y - center.y);
    if (r > maxRadius) maxRadius = r;
  }
  const size = maxRadius * 2;
  return Number.isFinite(size) ? { center, size } : null;
}

function areLandmarksFinite(points: ReadonlyArray<Landmark>): boolean {
  if (!Array.isArray(points) || points.length < 21) return false;
  for (let i = 0; i < 21; i++) {
    const p = points[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  }
  return true;
}

function parseHandedness(entry: HandednessInput): { label: string | null; score: number | null } {
  if (!entry) return { label: null, score: null };
  if (typeof entry === 'string') {
    const normalized = entry.trim().toLowerCase();
    return { label: normalized || null, score: null };
  }
  let best: HandednessCategory | null = null;
  if (Array.isArray(entry)) {
    for (const item of entry) {
      if (!item) continue;
      if (!best) {
        best = item;
      } else {
        const sA = typeof item.score === 'number' && Number.isFinite(item.score) ? item.score : -1;
        const sB = typeof best.score === 'number' && Number.isFinite(best.score) ? best.score : -1;
        if (sA > sB) best = item;
      }
    }
  } else {
    best = entry as HandednessCategory;
  }
  if (!best) return { label: null, score: null };
  const rawLabel = best.categoryName ?? best.displayName ?? '';
  const label = rawLabel.trim().toLowerCase() || null;
  const score = typeof best.score === 'number' && Number.isFinite(best.score) ? best.score : null;
  return { label, score };
}

/**
 * Punto de control ponderado estable (60% centro de palma, 25% nudillo central, 15% punta del índice):
 * absorbe micro-cierres de dedos sin perder velocidad con mano derecha o izquierda.
 */
function computeMirroredControlPoint(
  points: ReadonlyArray<Landmark>,
  palmCenter: { x: number; y: number },
): { x: number; y: number } {
  const middleMcp = points[9];
  const indexTip = points[8];
  const rawX = 0.6 * palmCenter.x + 0.25 * middleMcp.x + 0.15 * indexTip.x;
  const rawY = 0.6 * palmCenter.y + 0.25 * middleMcp.y + 0.15 * indexTip.y;
  return { x: 1 - rawX, y: rawY };
}

/**
 * Filtro One Euro calibrado para baja latencia en impulsos rápidos (beta = 24)
 * manteniendo estabilidad cuando la mano permanece quieta (minCutoff = 1.8).
 */
export class OneEuroFilter {
  private value: number | null = null;
  private derivative = 0;
  private time: number | null = null;
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly derivativeCutoff: number;

  constructor(minCutoff = 1.8, beta = 24, derivativeCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.derivativeCutoff = derivativeCutoff;
  }

  reset(): void {
    this.value = null;
    this.derivative = 0;
    this.time = null;
  }

  filter(value: number, timestampMs: number): number {
    if (!Number.isFinite(value) || !Number.isFinite(timestampMs)) return this.value ?? 0;
    if (this.value === null || this.time === null || timestampMs <= this.time) {
      this.value = value;
      this.time = timestampMs;
      return value;
    }
    const dt = Math.max(0.001, (timestampMs - this.time) / 1000);
    const d = (value - this.value) / dt;
    const alpha = (cutoff: number) => {
      const tau = 1 / (2 * Math.PI * cutoff);
      return 1 / (1 + tau / dt);
    };
    this.derivative += alpha(this.derivativeCutoff) * (d - this.derivative);
    this.value += alpha(this.minCutoff + this.beta * Math.abs(this.derivative)) * (value - this.value);
    this.time = timestampMs;
    return this.value;
  }
}

const gestureFor = (d: SwipeDirection): GestureName =>
  ({ up: 'saltar', down: 'agacharse', left: 'izquierda', right: 'derecha' } as const)[d];

const blank = (
  ignoredHandsCount = 0,
  operatorLocked = false,
): SwipeSnapshot => ({
  handDetected: false,
  operatorHandIndex: -1,
  swipe: null,
  activeGesture: 'ninguno',
  cursor: null,
  velocity: { vx: 0, vy: 0 },
  inCooldown: false,
  armed: false,
  strokePhase: 'resting',
  ignoredHandsCount,
  operatorLocked,
  homeCenter: null,
  homeRadius: null,
  horizontalArmed: false,
  verticalArmed: false,
});

function deduplicateCandidates(
  candidates: ParsedHandCandidate[],
  duplicatePalmDistance: number,
): ParsedHandCandidate[] {
  if (candidates.length <= 1) return candidates;
  const ordered = [...candidates].sort((a, b) => {
    const scoreDiff = (b.score ?? 1) - (a.score ?? 1);
    if (Math.abs(scoreDiff) > SCORE_DEDUP_EPS) return scoreDiff;
    return b.size - a.size;
  });
  const kept: ParsedHandCandidate[] = [];
  for (const cand of ordered) {
    const isDup = kept.some(
      (existing) => Math.hypot(cand.palmX - existing.palmX, cand.palmY - existing.palmY) < duplicatePalmDistance,
    );
    if (!isDup) kept.push(cand);
  }
  return kept;
}

function pickBestForegroundCandidate(candidates: ParsedHandCandidate[]): ParsedHandCandidate | null {
  if (candidates.length === 0) return null;
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    const c = candidates[i];
    const sizeDiff = c.size - best.size;
    // Margen de empate proporcional a la palma para funcionar bien tanto de cerca como a 2.5–3 m.
    const sizeTieEps = Math.min(CENTER_TIE_SIZE_EPS, Math.max(c.size, best.size) * 0.12);
    if (Math.abs(sizeDiff) > sizeTieEps) {
      if (sizeDiff > 0) best = c;
      continue;
    }
    // En empate de tamaño, prioriza la mano más centrada horizontalmente sin sesgo izq/der.
    const distCenterC = Math.abs(c.palmX - 0.5);
    const distCenterBest = Math.abs(best.palmX - 0.5);
    if (distCenterC + 0.005 < distCenterBest) {
      best = c;
    } else if (Math.abs(distCenterC - distCenterBest) <= 0.005 && (c.score ?? 1) > (best.score ?? 1)) {
      best = c;
    }
  }
  return best;
}

function resolveAxisVelocity(instV: number, winV: number | null): number {
  if (winV === null) return instV;
  // Combina velocidad instantánea y reciente solo si apuntan en el mismo sentido (cero inercia al invertir).
  if (Math.sign(instV) === Math.sign(winV) && instV !== 0) {
    return Math.abs(instV) >= Math.abs(winV) ? instV : winV;
  }
  return instV;
}

export function createSwipeGestureState(config: SwipeConfig = {}): SwipeState {
  let currentPreset: SwipeSpeedPreset = isSwipeSpeedPreset(config.speedPreset)
    ? config.speedPreset
    : DEFAULT_SPEED_PRESET;

  let activeParams: SwipePresetParams = {
    ...SWIPE_SPEED_PRESETS[currentPreset],
    ...(config.baseTriggerX !== undefined ? { baseTriggerX: config.baseTriggerX } : {}),
    ...(config.baseTriggerY !== undefined ? { baseTriggerY: config.baseTriggerY } : {}),
    ...(config.baseExitVelocity !== undefined ? { baseExitVelocity: config.baseExitVelocity } : {}),
    ...(config.rearmRatio !== undefined ? { rearmRatio: config.rearmRatio } : {}),
    ...(config.dominantRatio !== undefined ? { dominantRatio: config.dominantRatio } : {}),
    ...(config.minFireIntervalMs !== undefined ? { minFireIntervalMs: config.minFireIntervalMs } : {}),
    ...(config.restSpeed !== undefined ? { restSpeed: config.restSpeed } : {}),
  };

  const minPalmSize = config.minPalmSize ?? MIN_PALM_SIZE;
  const minHandednessScore = config.minHandednessScore ?? MIN_HANDEDNESS_SCORE;
  const duplicatePalmDistance = config.duplicatePalmDistance ?? DUPLICATE_PALM_DISTANCE;
  const operatorGraceMs = config.operatorGraceMs ?? OPERATOR_GRACE_MS;
  const operatorMatchMaxDist = config.operatorMatchMaxDist ?? OPERATOR_MATCH_MAX_DIST;
  const operatorSwitchSizeRatio = config.operatorSwitchSizeRatio ?? OPERATOR_SWITCH_SIZE_RATIO;
  const operatorSwitchConfirmFrames = config.operatorSwitchConfirmFrames ?? OPERATOR_SWITCH_CONFIRM_FRAMES;
  const reentrySkipFrames = config.reentrySkipFrames ?? REENTRY_SKIP_FRAMES;
  const maxPalmJump = config.maxPalmJump ?? MAX_PALM_JUMP;
  const longHoldRecenterMs = config.longHoldRecenterMs ?? LONG_HOLD_RECENTER_MS;
  const homeDriftTauSec = config.homeDriftTauSec ?? HOME_DRIFT_TAU_SEC;

  const filters = [new OneEuroFilter(1.8, 24, 1.0), new OneEuroFilter(1.8, 24, 1.0)];
  let recentSamples: Array<{ t: number; x: number; y: number }> = [];
  let snapshot = blank();

  // Estado de anclaje espacial del operador único (1 sola mano).
  let operatorAnchor: OperatorAnchor | null = null;
  let lastSeenMs = -Infinity;
  let wasOperatorMissing = false;
  let switchCandidateFrames = 0;
  let switchCandidateAnchor: { x: number; y: number; handedness: string | null } | null = null;
  let reentrySkipRemaining = 0;
  let prevControlPoint: { t: number; x: number; y: number } | null = null;
  let prevFilteredPoint: { t: number; x: number; y: number } | null = null;

  // Zona neutra adaptativa ("Casa") + máquinas de estado independientes por eje.
  let homeCenter: { x: number; y: number } | null = null;
  let horizontalState: AxisState = 'armed';
  let horizontalDisplacedDir: 'left' | 'right' | null = null;
  let horizontalStillSinceMs: number | null = null;
  let verticalState: AxisState = 'armed';
  let verticalDisplacedDir: 'up' | 'down' | null = null;
  let verticalStillSinceMs: number | null = null;
  let lastFire = -Infinity;

  const resetHomeAxes = (center: { x: number; y: number } | null) => {
    homeCenter = center ? { x: center.x, y: center.y } : null;
    horizontalState = 'armed';
    horizontalDisplacedDir = null;
    horizontalStillSinceMs = null;
    verticalState = 'armed';
    verticalDisplacedDir = null;
    verticalStillSinceMs = null;
  };

  const clearMotion = () => {
    recentSamples = [];
    filters[0].reset();
    filters[1].reset();
    prevControlPoint = null;
    prevFilteredPoint = null;
    horizontalStillSinceMs = null;
    verticalStillSinceMs = null;
  };

  const clearOperatorLock = () => {
    operatorAnchor = null;
    lastSeenMs = -Infinity;
    wasOperatorMissing = false;
    switchCandidateFrames = 0;
    switchCandidateAnchor = null;
    reentrySkipRemaining = 0;
    clearMotion();
    resetHomeAxes(null);
  };

  const computeEffectiveRadii = (palmSize: number) => {
    const palmScale = computePalmScale(palmSize);
    const triggerX = activeParams.baseTriggerX * palmScale;
    const triggerY = activeParams.baseTriggerY * palmScale;
    const rearmX = triggerX * activeParams.rearmRatio;
    const rearmY = triggerY * activeParams.rearmRatio;
    const minExitSpeed = activeParams.baseExitVelocity * palmScale;
    const effectiveRestSpeed = Math.min(activeParams.restSpeed * palmScale, minExitSpeed * 0.85);
    return { palmScale, triggerX, triggerY, rearmX, rearmY, minExitSpeed, effectiveRestSpeed };
  };

  const state: SwipeState = {
    update(landmarksList, handednessList, timestamp = 0) {
      const now = Number.isFinite(timestamp) ? timestamp : 0;

      // 1. Filtrado inicial: integridad de landmarks y confianza de lateralidad.
      const rawCandidates: ParsedHandCandidate[] = [];
      const count = Array.isArray(landmarksList) ? Math.min(landmarksList.length, NUM_HANDS) : 0;
      for (let i = 0; i < count; i++) {
        const pts = landmarksList![i];
        if (!areLandmarksFinite(pts)) continue;
        const { label, score } = parseHandedness(handednessList?.[i]);
        if (score !== null && score < minHandednessScore) continue;
        const metrics = computePalmMetrics(pts);
        if (!metrics) continue;
        const control = computeMirroredControlPoint(pts, metrics.center);
        if (!Number.isFinite(control.x) || !Number.isFinite(control.y)) continue;
        rawCandidates.push({
          index: i,
          palmX: 1 - metrics.center.x,
          palmY: metrics.center.y,
          controlX: control.x,
          controlY: control.y,
          size: metrics.size,
          handedness: label,
          score,
        });
      }

      // 2. Deduplicación de palmas superpuestas (misma mano detectada doble por MediaPipe).
      const uniqueHands = deduplicateCandidates(rawCandidates, duplicatePalmDistance);

      // 3. Filtro de tamaño mínimo calibrado hasta ~2.5–3 m (MIN_PALM_SIZE = 0.028).
      const foregroundCandidates = uniqueHands.filter((c) => c.size >= minPalmSize);

      // 4. Seguimiento espacial estricto de 1 sola mano + histéresis de relevo.
      let selected: ParsedHandCandidate | null = null;
      let triggeredReentry = false;

      const graceActive = operatorAnchor !== null && now - lastSeenMs < operatorGraceMs;

      if (graceActive && operatorAnchor !== null) {
        let matched: ParsedHandCandidate | null = null;
        let bestCost = Infinity;

        for (const cand of foregroundCandidates) {
          const dist = Math.hypot(cand.palmX - operatorAnchor.x, cand.palmY - operatorAnchor.y);
          if (dist > operatorMatchMaxDist) continue;
          if (
            cand.size < operatorAnchor.size * OPERATOR_SIZE_MIN_RATIO ||
            cand.size > operatorAnchor.size * OPERATOR_SIZE_MAX_RATIO
          ) {
            continue;
          }
          const handednessMismatch =
            operatorAnchor.handedness !== null &&
            cand.handedness !== null &&
            operatorAnchor.handedness !== cand.handedness;
          const cost =
            dist +
            (handednessMismatch ? HANDEDNESS_MISMATCH_PENALTY : 0) +
            Math.abs(cand.size - operatorAnchor.size) * 0.25;
          if (cost < bestCost) {
            bestCost = cost;
            matched = cand;
          }
        }

        if (matched !== null) {
          // Solo permite relevo si otra mano es claramente más grande/cercana durante N frames consecutivos.
          const switchThreshold = operatorAnchor.size * operatorSwitchSizeRatio;
          let challenger: ParsedHandCandidate | null = null;
          for (const cand of foregroundCandidates) {
            if (cand === matched) continue;
            if (cand.size >= switchThreshold) {
              if (!challenger || cand.size > challenger.size) challenger = cand;
            }
          }

          if (challenger !== null) {
            const consistentWithPrev =
              switchCandidateAnchor !== null &&
              Math.hypot(
                challenger.palmX - switchCandidateAnchor.x,
                challenger.palmY - switchCandidateAnchor.y,
              ) <= operatorMatchMaxDist;
            switchCandidateFrames = consistentWithPrev ? switchCandidateFrames + 1 : 1;
            switchCandidateAnchor = {
              x: challenger.palmX,
              y: challenger.palmY,
              handedness: challenger.handedness,
            };

            if (switchCandidateFrames >= operatorSwitchConfirmFrames) {
              selected = challenger;
              operatorAnchor = {
                x: challenger.palmX,
                y: challenger.palmY,
                size: challenger.size,
                handedness: challenger.handedness,
              };
              switchCandidateFrames = 0;
              switchCandidateAnchor = null;
              wasOperatorMissing = false;
              triggeredReentry = true;
            } else {
              selected = matched;
            }
          } else {
            switchCandidateFrames = 0;
            switchCandidateAnchor = null;
            selected = matched;
          }

          if (selected === matched) {
            if (wasOperatorMissing) {
              wasOperatorMissing = false;
              triggeredReentry = true;
            }
            operatorAnchor = {
              x: matched.palmX,
              y: matched.palmY,
              size: operatorAnchor.size * 0.7 + matched.size * 0.3,
              handedness: matched.handedness ?? operatorAnchor.handedness,
            };
          }
          lastSeenMs = now;
        } else {
          // Operador temporalmente ausente dentro de la ventana de gracia: mantener bloqueo.
          wasOperatorMissing = true;
          switchCandidateFrames = 0;
          switchCandidateAnchor = null;
          snapshot = blank(uniqueHands.length, true);
          return snapshot;
        }
      } else {
        // Sin operador o gracia expirada: liberar bloqueo y adquirir la mano más grande/centrada.
        if (operatorAnchor !== null) {
          clearOperatorLock();
        }
        const best = pickBestForegroundCandidate(foregroundCandidates);
        if (!best) {
          snapshot = blank(uniqueHands.length, false);
          return snapshot;
        }
        selected = best;
        operatorAnchor = {
          x: best.palmX,
          y: best.palmY,
          size: best.size,
          handedness: best.handedness,
        };
        lastSeenMs = now;
        wasOperatorMissing = false;
        switchCandidateFrames = 0;
        switchCandidateAnchor = null;
        triggeredReentry = true;
      }

      const ignoredHandsCount = Math.max(0, uniqueHands.length - 1);
      const rawX = selected.controlX;
      const rawY = selected.controlY;
      const { triggerX, triggerY, rearmX, rearmY, minExitSpeed, effectiveRestSpeed } =
        computeEffectiveRadii(operatorAnchor.size);

      // 5. Guarda de reentrada y establecimiento inicial de la zona casa.
      if (triggeredReentry) {
        clearMotion();
        const x = filters[0].filter(rawX, now);
        const y = filters[1].filter(rawY, now);
        recentSamples = [{ t: now, x, y }];
        prevControlPoint = { t: now, x: rawX, y: rawY };
        prevFilteredPoint = { t: now, x, y };
        reentrySkipRemaining = reentrySkipFrames;
        if (reentrySkipRemaining === 0) {
          resetHomeAxes({ x, y });
        } else {
          resetHomeAxes(null);
        }
        snapshot = {
          handDetected: true,
          operatorHandIndex: selected.index,
          swipe: null,
          activeGesture: 'ninguno',
          cursor: { x, y },
          velocity: { vx: 0, vy: 0 },
          inCooldown: false,
          armed: false,
          strokePhase: 'resting',
          ignoredHandsCount,
          operatorLocked: true,
          homeCenter: homeCenter ? { ...homeCenter } : null,
          homeRadius: homeCenter ? { x: triggerX, y: triggerY } : null,
          horizontalArmed: false,
          verticalArmed: false,
        };
        return snapshot;
      }

      if (reentrySkipRemaining > 0) {
        reentrySkipRemaining -= 1;
        clearMotion();
        const x = filters[0].filter(rawX, now);
        const y = filters[1].filter(rawY, now);
        recentSamples = [{ t: now, x, y }];
        prevControlPoint = { t: now, x: rawX, y: rawY };
        prevFilteredPoint = { t: now, x, y };
        if (reentrySkipRemaining === 0) {
          // Al completar los frames de estabilización, fija la zona casa en la postura cómoda actual.
          resetHomeAxes({ x, y });
        }
        snapshot = {
          handDetected: true,
          operatorHandIndex: selected.index,
          swipe: null,
          activeGesture: 'ninguno',
          cursor: { x, y },
          velocity: { vx: 0, vy: 0 },
          inCooldown: false,
          armed: false,
          strokePhase: 'resting',
          ignoredHandsCount,
          operatorLocked: true,
          homeCenter: homeCenter ? { ...homeCenter } : null,
          homeRadius: homeCenter ? { x: triggerX, y: triggerY } : null,
          horizontalArmed: false,
          verticalArmed: false,
        };
        return snapshot;
      }

      if (
        prevControlPoint !== null &&
        Math.hypot(rawX - prevControlPoint.x, rawY - prevControlPoint.y) > maxPalmJump
      ) {
        // Salto imposible (> MAX_PALM_JUMP): descarta impulso y re-ancla la zona casa sin disparar.
        clearMotion();
        const x = filters[0].filter(rawX, now);
        const y = filters[1].filter(rawY, now);
        recentSamples = [{ t: now, x, y }];
        prevControlPoint = { t: now, x: rawX, y: rawY };
        prevFilteredPoint = { t: now, x, y };
        resetHomeAxes({ x, y });
        snapshot = {
          handDetected: true,
          operatorHandIndex: selected.index,
          swipe: null,
          activeGesture: 'ninguno',
          cursor: { x, y },
          velocity: { vx: 0, vy: 0 },
          inCooldown: false,
          armed: false,
          strokePhase: 'resting',
          ignoredHandsCount,
          operatorLocked: true,
          homeCenter: { x, y },
          homeRadius: { x: triggerX, y: triggerY },
          horizontalArmed: false,
          verticalArmed: false,
        };
        return snapshot;
      }

      // 6. Filtrado One Euro + velocidad instantánea y reciente (sin arrastre al invertir).
      const x = filters[0].filter(rawX, now);
      const y = filters[1].filter(rawY, now);

      const prevFiltered = prevFilteredPoint;
      const prevRaw = prevControlPoint;
      const stepDt =
        prevFiltered !== null && now > prevFiltered.t ? Math.max(0.001, (now - prevFiltered.t) / 1000) : 0;

      let instVx = 0;
      let instVy = 0;
      let filteredInstSpeed = 0;
      if (prevFiltered !== null && stepDt > 0) {
        instVx = (x - prevFiltered.x) / stepDt;
        instVy = (y - prevFiltered.y) / stepDt;
        filteredInstSpeed = Math.hypot(instVx, instVy);
      }

      let rawInstSpeed = filteredInstSpeed;
      if (prevRaw !== null && now > prevRaw.t) {
        const rawDt = Math.max(0.001, (now - prevRaw.t) / 1000);
        rawInstSpeed = Math.hypot(rawX - prevRaw.x, rawY - prevRaw.y) / rawDt;
      }

      const instSpeed = Math.min(filteredInstSpeed, rawInstSpeed);

      recentSamples.push({ t: now, x, y });
      recentSamples = recentSamples.filter((s) => now - s.t <= RECENT_VELOCITY_WINDOW_MS);
      if (recentSamples.length > MAX_RECENT_SAMPLES) recentSamples.shift();

      let winVx: number | null = null;
      let winVy: number | null = null;
      if (recentSamples.length >= 2) {
        const oldest = recentSamples[0];
        const spanMs = now - oldest.t;
        if (spanMs >= MIN_RECENT_SPAN_MS) {
          const winDt = spanMs / 1000;
          winVx = (x - oldest.x) / winDt;
          winVy = (y - oldest.y) / winDt;
        }
      }

      const vx = resolveAxisVelocity(instVx, winVx);
      const vy = resolveAxisVelocity(instVy, winVy);

      prevControlPoint = { t: now, x: rawX, y: rawY };
      prevFilteredPoint = { t: now, x, y };

      if (homeCenter === null) {
        resetHomeAxes({ x, y });
      }
      const home = homeCenter!;

      const prevDx = prevFiltered !== null ? prevFiltered.x - home.x : null;
      const prevDy = prevFiltered !== null ? prevFiltered.y - home.y : null;
      const dx = x - home.x;
      const dy = y - home.y;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const isStill = instSpeed < effectiveRestSpeed;
      const stillStartTime = prevFiltered !== null ? prevFiltered.t : now;

      // 7. Re-arme silencioso y re-centrado anti-fatiga en ejes desplazados (regresar NUNCA dispara opuesto).
      let horizRearmedThisFrame = false;
      if (horizontalState === 'displaced') {
        const crossedHomeSoftly =
          prevDx !== null &&
          absDx < triggerX &&
          ((horizontalDisplacedDir === 'right' && prevDx > 0 && dx <= 0) ||
            (horizontalDisplacedDir === 'left' && prevDx < 0 && dx >= 0));
        if (absDx <= rearmX || crossedHomeSoftly) {
          horizontalState = 'armed';
          horizontalDisplacedDir = null;
          horizontalStillSinceMs = null;
          horizRearmedThisFrame = true;
        } else if (isStill) {
          if (horizontalStillSinceMs === null) horizontalStillSinceMs = stillStartTime;
          if (now - horizontalStillSinceMs >= longHoldRecenterMs) {
            home.x = x;
            horizontalState = 'armed';
            horizontalDisplacedDir = null;
            horizontalStillSinceMs = null;
            horizRearmedThisFrame = true;
          }
        } else {
          horizontalStillSinceMs = null;
        }
      } else if (absDx > rearmX) {
        // Si se movió muy despacio fuera de la zona de rearme sin disparar y se queda quieto >= 1200 ms, re-centra.
        if (isStill) {
          if (horizontalStillSinceMs === null) horizontalStillSinceMs = stillStartTime;
          if (now - horizontalStillSinceMs >= longHoldRecenterMs) {
            home.x = x;
            horizontalStillSinceMs = null;
            horizRearmedThisFrame = true;
          }
        } else {
          horizontalStillSinceMs = null;
        }
      } else {
        horizontalStillSinceMs = null;
      }

      let vertRearmedThisFrame = false;
      if (verticalState === 'displaced') {
        const crossedHomeSoftly =
          prevDy !== null &&
          absDy < triggerY &&
          ((verticalDisplacedDir === 'down' && prevDy > 0 && dy <= 0) ||
            (verticalDisplacedDir === 'up' && prevDy < 0 && dy >= 0));
        if (absDy <= rearmY || crossedHomeSoftly) {
          verticalState = 'armed';
          verticalDisplacedDir = null;
          verticalStillSinceMs = null;
          vertRearmedThisFrame = true;
        } else if (isStill) {
          if (verticalStillSinceMs === null) verticalStillSinceMs = stillStartTime;
          if (now - verticalStillSinceMs >= longHoldRecenterMs) {
            home.y = y;
            verticalState = 'armed';
            verticalDisplacedDir = null;
            verticalStillSinceMs = null;
            vertRearmedThisFrame = true;
          }
        } else {
          verticalStillSinceMs = null;
        }
      } else if (absDy > rearmY) {
        if (isStill) {
          if (verticalStillSinceMs === null) verticalStillSinceMs = stillStartTime;
          if (now - verticalStillSinceMs >= longHoldRecenterMs) {
            home.y = y;
            verticalStillSinceMs = null;
            vertRearmedThisFrame = true;
          }
        } else {
          verticalStillSinceMs = null;
        }
      } else {
        verticalStillSinceMs = null;
      }

      // 8. Evaluación de disparo independiente por eje (salida rápida hacia afuera de la zona casa).
      let swipe: SwipeDirection | null = null;
      const fireIntervalElapsed = now - lastFire >= activeParams.minFireIntervalMs;

      if (fireIntervalElapsed) {
        const currentDx = x - home.x;
        const currentDy = y - home.y;
        const curAbsDx = Math.abs(currentDx);
        const curAbsDy = Math.abs(currentDy);

        const horizontalCanFire =
          !horizRearmedThisFrame &&
          horizontalState === 'armed' &&
          curAbsDx >= triggerX &&
          Math.sign(vx) === Math.sign(currentDx) &&
          Math.abs(vx) >= minExitSpeed &&
          (curAbsDx / Math.max(curAbsDy, 0.008) >= activeParams.dominantRatio ||
            Math.abs(vx) >= Math.abs(vy) * DOMINANT_VELOCITY_RATIO);

        const verticalCanFire =
          !vertRearmedThisFrame &&
          verticalState === 'armed' &&
          curAbsDy >= triggerY &&
          Math.sign(vy) === Math.sign(currentDy) &&
          Math.abs(vy) >= minExitSpeed &&
          (horizontalState === 'displaced' ||
            curAbsDy / Math.max(curAbsDx, 0.008) >= activeParams.dominantRatio ||
            Math.abs(vy) >= Math.abs(vx) * DOMINANT_VELOCITY_RATIO);

        if (horizontalCanFire && verticalCanFire) {
          // Desempate determinista si ambos ejes calificaran en el mismo frame.
          const normVx = Math.abs(vx) / Math.max(triggerX, 0.001);
          const normVy = Math.abs(vy) / Math.max(triggerY, 0.001);
          if (normVx >= normVy) {
            const dir: 'left' | 'right' = currentDx > 0 ? 'right' : 'left';
            swipe = dir;
            horizontalState = 'displaced';
            horizontalDisplacedDir = dir;
            horizontalStillSinceMs = null;
            lastFire = now;
          } else {
            const dir: 'up' | 'down' = currentDy < 0 ? 'up' : 'down';
            swipe = dir;
            verticalState = 'displaced';
            verticalDisplacedDir = dir;
            verticalStillSinceMs = null;
            lastFire = now;
          }
        } else if (horizontalCanFire) {
          const dir: 'left' | 'right' = currentDx > 0 ? 'right' : 'left';
          swipe = dir;
          horizontalState = 'displaced';
          horizontalDisplacedDir = dir;
          horizontalStillSinceMs = null;
          lastFire = now;
        } else if (verticalCanFire) {
          const dir: 'up' | 'down' = currentDy < 0 ? 'up' : 'down';
          swipe = dir;
          verticalState = 'displaced';
          verticalDisplacedDir = dir;
          verticalStillSinceMs = null;
          lastFire = now;
        }
      }

      // 9. Deriva ergonómica muy suave de homeCenter solo en ejes 'armed' dentro de zona de rearme en reposo.
      if (swipe === null && isStill && stepDt > 0) {
        const driftAlpha = 1 - Math.exp(-stepDt / homeDriftTauSec);
        if (horizontalState === 'armed' && Math.abs(x - home.x) <= rearmX) {
          home.x += driftAlpha * (x - home.x);
        }
        if (verticalState === 'armed' && Math.abs(y - home.y) <= rearmY) {
          home.y += driftAlpha * (y - home.y);
        }
      }

      const horizontalArmed = horizontalState === 'armed';
      const verticalArmed = verticalState === 'armed';
      const armed = horizontalArmed || verticalArmed;
      const anyDisplaced = !horizontalArmed || !verticalArmed;
      const inCooldown = swipe !== null || anyDisplaced;
      const strokePhase: StrokePhase = anyDisplaced ? 'cooldown' : 'armed';

      snapshot = {
        handDetected: true,
        operatorHandIndex: selected.index,
        swipe,
        activeGesture: swipe ? gestureFor(swipe) : 'ninguno',
        cursor: { x, y },
        velocity: { vx, vy },
        inCooldown,
        armed,
        strokePhase,
        ignoredHandsCount,
        operatorLocked: true,
        homeCenter: { x: home.x, y: home.y },
        homeRadius: { x: triggerX, y: triggerY },
        horizontalArmed,
        verticalArmed,
      };
      return snapshot;
    },

    reset() {
      clearOperatorLock();
      lastFire = -Infinity;
      snapshot = blank();
    },

    calibrate() {
      // Libera el operador actual y re-fija la zona casa en la postura cómoda de la mano más cercana.
      clearOperatorLock();
      lastFire = -Infinity;
      snapshot = blank();
    },

    getSnapshot() {
      return snapshot;
    },

    setSpeedPreset(preset: SwipeSpeedPreset) {
      if (!isSwipeSpeedPreset(preset)) return;
      currentPreset = preset;
      activeParams = { ...SWIPE_SPEED_PRESETS[preset] };
    },

    getSpeedPreset() {
      return currentPreset;
    },
  };

  return state;
}
