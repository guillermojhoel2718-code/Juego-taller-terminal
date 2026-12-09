import type { GestureName, SwipeDirection } from './types';

// Límites y umbrales calibrados para operación robusta en escenas con múltiples personas.
export const NUM_HANDS = 6;
export const MIN_PALM_SIZE = 0.068;
export const MIN_HANDEDNESS_SCORE = 0.6;
export const DUPLICATE_PALM_DISTANCE = 0.08;
export const OPERATOR_GRACE_MS = 1000;
export const OPERATOR_MATCH_MAX_DIST = 0.3;
export const OPERATOR_SIZE_MIN_RATIO = 0.55;
export const OPERATOR_SIZE_MAX_RATIO = 1.85;
export const OPERATOR_SWITCH_SIZE_RATIO = 1.35;
export const OPERATOR_SWITCH_CONFIRM_FRAMES = 5;
export const REENTRY_SKIP_FRAMES = 2;
export const MAX_PALM_JUMP = 0.18;

export type SwipeSpeedPreset = 'normal' | 'rapido' | 'ultra';
export type StrokePhase = 'armed' | 'resting' | 'cooldown';

export interface SwipePresetParams {
  minDistance: number;
  minVelocity: number;
  swipeWindowMs: number;
  sameAxisCooldownMs: number;
  crossAxisCooldownMs: number;
  oppositeLockMs: number;
  dominantRatio: number;
  restSpeed: number;
  restConfirmMs: number;
}

export const DEFAULT_SPEED_PRESET: SwipeSpeedPreset = 'rapido';

export const SWIPE_SPEED_PRESETS: Record<SwipeSpeedPreset, SwipePresetParams> = {
  normal: {
    minDistance: 0.088,
    minVelocity: 0.46,
    swipeWindowMs: 165,
    sameAxisCooldownMs: 240,
    crossAxisCooldownMs: 135,
    oppositeLockMs: 400,
    dominantRatio: 1.35,
    restSpeed: 0.22,
    restConfirmMs: 75,
  },
  rapido: {
    minDistance: 0.068,
    minVelocity: 0.38,
    swipeWindowMs: 140,
    sameAxisCooldownMs: 170,
    crossAxisCooldownMs: 95,
    oppositeLockMs: 310,
    dominantRatio: 1.3,
    restSpeed: 0.24,
    restConfirmMs: 65,
  },
  ultra: {
    minDistance: 0.052,
    minVelocity: 0.32,
    swipeWindowMs: 120,
    sameAxisCooldownMs: 125,
    crossAxisCooldownMs: 75,
    oppositeLockMs: 250,
    dominantRatio: 1.25,
    restSpeed: 0.26,
    restConfirmMs: 55,
  },
};

export function isSwipeSpeedPreset(value: unknown): value is SwipeSpeedPreset {
  return value === 'normal' || value === 'rapido' || value === 'ultra';
}

// Constantes exportadas alineadas al preset predeterminado ('rapido') por retrocompatibilidad.
export const SWIPE_WINDOW_MS = SWIPE_SPEED_PRESETS[DEFAULT_SPEED_PRESET].swipeWindowMs;
export const SWIPE_COOLDOWN_MS = SWIPE_SPEED_PRESETS[DEFAULT_SPEED_PRESET].sameAxisCooldownMs;
export const CROSS_AXIS_COOLDOWN_MS = SWIPE_SPEED_PRESETS[DEFAULT_SPEED_PRESET].crossAxisCooldownMs;
export const OPPOSITE_LOCK_MS = SWIPE_SPEED_PRESETS[DEFAULT_SPEED_PRESET].oppositeLockMs;
export const DEFAULT_DOMINANT_RATIO = SWIPE_SPEED_PRESETS[DEFAULT_SPEED_PRESET].dominantRatio;
export const REST_CONFIRM_MS = SWIPE_SPEED_PRESETS[DEFAULT_SPEED_PRESET].restConfirmMs;

const CENTER_TIE_SIZE_EPS = 0.015;
const HANDEDNESS_MISMATCH_PENALTY = 0.08;
const SCORE_DEDUP_EPS = 0.05;
const MAX_HISTORY_SAMPLES = 12;
const MIN_SWIPE_SAMPLE_SPAN_MS = 16;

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
  minDistance?: number;
  minVelocity?: number;
  dominantRatio?: number;
  swipeWindowMs?: number;
  cooldownMs?: number;
  sameAxisCooldownMs?: number;
  crossAxisCooldownMs?: number;
  oppositeLockMs?: number;
  restSpeed?: number;
  restConfirmMs?: number;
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

type SwipeAxis = 'horizontal' | 'vertical';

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
 * absorbe micro-cierres de dedos sin perder velocidad al hacer swipe con la mano derecha o izquierda.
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
 * Filtro One Euro calibrado para baja latencia en impulsos rápidos (beta alto)
 * manteniendo estabilidad cuando la mano permanece quieta (minCutoff moderado).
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

const opposite = (d: SwipeDirection): SwipeDirection =>
  ({ up: 'down', down: 'up', left: 'right', right: 'left' } as const)[d];

const axisFor = (d: SwipeDirection): SwipeAxis =>
  d === 'left' || d === 'right' ? 'horizontal' : 'vertical';

const blank = (
  inCooldown = false,
  ignoredHandsCount = 0,
  operatorLocked = false,
): SwipeSnapshot => ({
  handDetected: false,
  operatorHandIndex: -1,
  swipe: null,
  activeGesture: 'ninguno',
  cursor: null,
  velocity: { vx: 0, vy: 0 },
  inCooldown,
  armed: false,
  strokePhase: inCooldown ? 'cooldown' : 'resting',
  ignoredHandsCount,
  operatorLocked,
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
    if (Math.abs(sizeDiff) > CENTER_TIE_SIZE_EPS) {
      if (sizeDiff > 0) best = c;
      continue;
    }
    // En empate de tamaño, prioriza la mano más centrada horizontalmente sin sesgo izquierda/derecha.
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

export function createSwipeGestureState(config: SwipeConfig = {}): SwipeState {
  let currentPreset: SwipeSpeedPreset = isSwipeSpeedPreset(config.speedPreset)
    ? config.speedPreset
    : DEFAULT_SPEED_PRESET;

  let activeParams: SwipePresetParams = {
    ...SWIPE_SPEED_PRESETS[currentPreset],
    ...(config.minDistance !== undefined ? { minDistance: config.minDistance } : {}),
    ...(config.minVelocity !== undefined ? { minVelocity: config.minVelocity } : {}),
    ...(config.dominantRatio !== undefined ? { dominantRatio: config.dominantRatio } : {}),
    ...(config.swipeWindowMs !== undefined ? { swipeWindowMs: config.swipeWindowMs } : {}),
    ...(config.sameAxisCooldownMs !== undefined
      ? { sameAxisCooldownMs: config.sameAxisCooldownMs }
      : config.cooldownMs !== undefined
        ? { sameAxisCooldownMs: config.cooldownMs }
        : {}),
    ...(config.crossAxisCooldownMs !== undefined ? { crossAxisCooldownMs: config.crossAxisCooldownMs } : {}),
    ...(config.oppositeLockMs !== undefined ? { oppositeLockMs: config.oppositeLockMs } : {}),
    ...(config.restSpeed !== undefined ? { restSpeed: config.restSpeed } : {}),
    ...(config.restConfirmMs !== undefined ? { restConfirmMs: config.restConfirmMs } : {}),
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

  const filters = [new OneEuroFilter(), new OneEuroFilter()];
  let history: Array<{ t: number; x: number; y: number }> = [];
  let snapshot = blank();

  // Estado de anclaje espacial del operador único.
  let operatorAnchor: OperatorAnchor | null = null;
  let lastSeenMs = -Infinity;
  let wasOperatorMissing = false;
  let switchCandidateFrames = 0;
  let switchCandidateAnchor: { x: number; y: number; handedness: string | null } | null = null;
  let reentrySkipRemaining = 0;
  let prevControlPoint: { t: number; x: number; y: number } | null = null;
  let prevFilteredPoint: { t: number; x: number; y: number } | null = null;

  // Estado del ciclo de trazo, reposo y anti-rebote.
  let blockedDirection: SwipeDirection | null = null;
  let blockedUntil = 0;
  let lastFire = -Infinity;
  let lastFireAxis: SwipeAxis | null = null;
  let rearmedByRest = true;
  let restSinceMs: number | null = null;
  let restConfirmed = false;

  const clearMotion = () => {
    history = [];
    filters[0].reset();
    filters[1].reset();
    prevControlPoint = null;
    prevFilteredPoint = null;
    restSinceMs = null;
    restConfirmed = false;
  };

  const clearOperatorLock = () => {
    operatorAnchor = null;
    lastSeenMs = -Infinity;
    wasOperatorMissing = false;
    switchCandidateFrames = 0;
    switchCandidateAnchor = null;
    reentrySkipRemaining = 0;
    clearMotion();
  };

  const isCooldownActive = (now: number): boolean =>
    !rearmedByRest && now - lastFire < activeParams.sameAxisCooldownMs;

  const canFireDirection = (candidate: SwipeDirection, now: number): boolean => {
    if (!rearmedByRest) {
      if (candidate === blockedDirection && now < blockedUntil) {
        return false;
      }
      const candidateAxis = axisFor(candidate);
      const requiredCooldown =
        lastFireAxis !== null && candidateAxis !== lastFireAxis
          ? activeParams.crossAxisCooldownMs
          : activeParams.sameAxisCooldownMs;
      if (now - lastFire < requiredCooldown) {
        return false;
      }
    }
    return true;
  };

  const state: SwipeState = {
    update(landmarksList, handednessList, timestamp = 0) {
      const now = Number.isFinite(timestamp) ? timestamp : 0;
      const inCooldownBefore = isCooldownActive(now);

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

      // 3. Filtro de distancia/profundidad: solo manos en primer plano pueden ser operador.
      const foregroundCandidates = uniqueHands.filter((c) => c.size >= minPalmSize);

      // 4. Seguimiento espacial del operador bloqueado + histéresis de relevo.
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
          // Lateralidad usada solo como desempate suave cuando el mismo operador sigue presente.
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
          // Buscar si otra mano es claramente más cercana/grande para iniciar relevo con histéresis.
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
          snapshot = blank(inCooldownBefore, uniqueHands.length, true);
          return snapshot;
        }
      } else {
        // Sin operador o gracia expirada: liberar bloqueo y elegir mano válida más cercana.
        if (operatorAnchor !== null) {
          clearOperatorLock();
        }
        const best = pickBestForegroundCandidate(foregroundCandidates);
        if (!best) {
          snapshot = blank(inCooldownBefore, uniqueHands.length, false);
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

      // 5. Guarda de reentrada y protección contra saltos imposibles en un solo frame.
      if (triggeredReentry) {
        clearMotion();
        const x = filters[0].filter(rawX, now);
        const y = filters[1].filter(rawY, now);
        history = [{ t: now, x, y }];
        prevControlPoint = { t: now, x: rawX, y: rawY };
        prevFilteredPoint = { t: now, x, y };
        reentrySkipRemaining = reentrySkipFrames;
        snapshot = {
          handDetected: true,
          operatorHandIndex: selected.index,
          swipe: null,
          activeGesture: 'ninguno',
          cursor: { x, y },
          velocity: { vx: 0, vy: 0 },
          inCooldown: inCooldownBefore,
          armed: false,
          strokePhase: inCooldownBefore ? 'cooldown' : 'resting',
          ignoredHandsCount,
          operatorLocked: true,
        };
        return snapshot;
      }

      if (reentrySkipRemaining > 0) {
        reentrySkipRemaining -= 1;
        // Re-ancla el filtro sin arrastrar inercia previa durante los frames descartados de reentrada.
        clearMotion();
        const x = filters[0].filter(rawX, now);
        const y = filters[1].filter(rawY, now);
        history = [{ t: now, x, y }];
        prevControlPoint = { t: now, x: rawX, y: rawY };
        prevFilteredPoint = { t: now, x, y };
        snapshot = {
          handDetected: true,
          operatorHandIndex: selected.index,
          swipe: null,
          activeGesture: 'ninguno',
          cursor: { x, y },
          velocity: { vx: 0, vy: 0 },
          inCooldown: inCooldownBefore,
          armed: false,
          strokePhase: inCooldownBefore ? 'cooldown' : 'resting',
          ignoredHandsCount,
          operatorLocked: true,
        };
        return snapshot;
      }

      if (
        prevControlPoint !== null &&
        Math.hypot(rawX - prevControlPoint.x, rawY - prevControlPoint.y) > maxPalmJump
      ) {
        clearMotion();
        const x = filters[0].filter(rawX, now);
        const y = filters[1].filter(rawY, now);
        history = [{ t: now, x, y }];
        prevControlPoint = { t: now, x: rawX, y: rawY };
        prevFilteredPoint = { t: now, x, y };
        snapshot = {
          handDetected: true,
          operatorHandIndex: selected.index,
          swipe: null,
          activeGesture: 'ninguno',
          cursor: { x, y },
          velocity: { vx: 0, vy: 0 },
          inCooldown: inCooldownBefore,
          armed: false,
          strokePhase: inCooldownBefore ? 'cooldown' : 'resting',
          ignoredHandsCount,
          operatorLocked: true,
        };
        return snapshot;
      }

      // 6. Filtrado One Euro de respuesta ágil + velocidad instantánea entre frames.
      const x = filters[0].filter(rawX, now);
      const y = filters[1].filter(rawY, now);

      let filteredInstSpeed = 0;
      if (prevFilteredPoint !== null && now > prevFilteredPoint.t) {
        const stepDt = Math.max(0.001, (now - prevFilteredPoint.t) / 1000);
        filteredInstSpeed = Math.hypot(x - prevFilteredPoint.x, y - prevFilteredPoint.y) / stepDt;
      }

      let rawInstSpeed = filteredInstSpeed;
      if (prevControlPoint !== null && now > prevControlPoint.t) {
        const rawDt = Math.max(0.001, (now - prevControlPoint.t) / 1000);
        rawInstSpeed = Math.hypot(rawX - prevControlPoint.x, rawY - prevControlPoint.y) / rawDt;
      }

      // Usa el mínimo entre velocidad filtrada y cruda para detectar frenadas inmediatas sin
      // arrastrar la cola del filtro y, a la vez, tolerar micro-temblor al mantener la mano quieta.
      const instSpeed = Math.min(filteredInstSpeed, rawInstSpeed);
      prevControlPoint = { t: now, x: rawX, y: rawY };

      // 7. Ciclo explícito de trazo y rearme instantáneo por reposo.
      if (instSpeed < activeParams.restSpeed) {
        if (restSinceMs === null) {
          restSinceMs = prevFilteredPoint !== null ? prevFilteredPoint.t : now;
        }
        if (now - restSinceMs >= activeParams.restConfirmMs) {
          // Cierra formalmente el trazo anterior: limpia historia, libera bloqueo opuesto y re-arma.
          restConfirmed = true;
          rearmedByRest = true;
          blockedDirection = null;
          blockedUntil = 0;
          history = [{ t: now, x, y }];
        } else {
          history.push({ t: now, x, y });
          history = history.filter((q) => now - q.t <= activeParams.swipeWindowMs);
          if (history.length > MAX_HISTORY_SAMPLES) history.shift();
        }
      } else {
        restSinceMs = null;
        restConfirmed = false;
        history.push({ t: now, x, y });
        history = history.filter((q) => now - q.t <= activeParams.swipeWindowMs);
        if (history.length > MAX_HISTORY_SAMPLES) history.shift();
      }

      prevFilteredPoint = { t: now, x, y };

      // 8. Evaluación de swipe en 4 direcciones sobre la ventana activa (con encadenamiento entre ejes).
      const oldest = history[0];
      const overallDt = oldest && now > oldest.t ? Math.max(0.001, (now - oldest.t) / 1000) : 1;
      const overallVx = oldest && now > oldest.t ? (x - oldest.x) / overallDt : 0;
      const overallVy = oldest && now > oldest.t ? (y - oldest.y) / overallDt : 0;

      let swipe: SwipeDirection | null = null;
      let reportedVx = overallVx;
      let reportedVy = overallVy;

      if (!restConfirmed && history.length >= 2) {
        // Revisa desde el inicio de la ventana hacia muestras más recientes para evitar que un
        // residuo horizontal del trazo anterior contamine un impulso vertical limpio consecutivo.
        for (let i = 0; i < history.length - 1; i++) {
          const anchor = history[i];
          const spanMs = now - anchor.t;
          if (spanMs < MIN_SWIPE_SAMPLE_SPAN_MS) continue;
          const dt = spanMs / 1000;
          const dx = x - anchor.x;
          const dy = y - anchor.y;
          const vx = dx / dt;
          const vy = dy / dt;
          const ax = Math.abs(dx);
          const ay = Math.abs(dy);
          const major = Math.max(ax, ay);
          const minor = Math.min(ax, ay);

          if (
            major >= activeParams.minDistance &&
            major / Math.max(minor, 0.012) >= activeParams.dominantRatio &&
            Math.max(Math.abs(vx), Math.abs(vy)) >= activeParams.minVelocity
          ) {
            const candidate: SwipeDirection =
              ax > ay ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
            if (canFireDirection(candidate, now)) {
              swipe = candidate;
              reportedVx = vx;
              reportedVy = vy;
              lastFire = now;
              lastFireAxis = axisFor(candidate);
              rearmedByRest = false;
              blockedDirection = opposite(candidate);
              blockedUntil = now + activeParams.oppositeLockMs;
              restSinceMs = null;
              restConfirmed = false;
              history = [{ t: now, x, y }];
              break;
            }
          }
        }
      }

      // Si expiró el bloqueo opuesto de forma natural por tiempo, limpiarlo.
      if (blockedDirection !== null && now >= blockedUntil) {
        blockedDirection = null;
      }

      const inCooldown = isCooldownActive(now);
      let strokePhase: StrokePhase;
      let armed: boolean;
      if (swipe !== null || inCooldown) {
        strokePhase = restSinceMs !== null && swipe === null ? 'resting' : 'cooldown';
        armed = false;
      } else if (restConfirmed || restSinceMs === null) {
        strokePhase = 'armed';
        armed = true;
      } else {
        strokePhase = 'resting';
        armed = true;
      }

      snapshot = {
        handDetected: true,
        operatorHandIndex: selected.index,
        swipe,
        activeGesture: swipe ? gestureFor(swipe) : 'ninguno',
        cursor: { x, y },
        velocity: { vx: reportedVx, vy: reportedVy },
        inCooldown,
        armed,
        strokePhase,
        ignoredHandsCount,
        operatorLocked: true,
      };
      return snapshot;
    },

    reset() {
      clearOperatorLock();
      lastFire = -Infinity;
      lastFireAxis = null;
      rearmedByRest = true;
      blockedDirection = null;
      blockedUntil = 0;
      snapshot = blank();
    },

    calibrate() {
      // Libera el anclaje del operador actual para re-enganchar de inmediato al jugador más cercano.
      clearOperatorLock();
      lastFireAxis = null;
      rearmedByRest = true;
      blockedDirection = null;
      blockedUntil = 0;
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
