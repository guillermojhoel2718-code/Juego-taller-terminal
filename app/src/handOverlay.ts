import type { GestureName, SwipeDirection } from './types';
import type { Landmark, StrokePhase } from './swipeGestureState';

export const CURSOR_ARMED_RING_COLOR = '#34f5c5';
export const CURSOR_ARMED_DOT_COLOR = '#67f9d8';
export const CURSOR_ACTIVE_RING_COLOR = '#ffd166';
export const CURSOR_ACTIVE_DOT_COLOR = '#fff1a8';
export const HOME_ZONE_ARMED_COLOR = 'rgba(52, 245, 197, 0.58)';
export const HOME_ZONE_DISPLACED_COLOR = 'rgba(255, 209, 102, 0.72)';
export const HOME_TETHER_COLOR = 'rgba(255, 209, 102, 0.76)';

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export function projectLandmarkPoint(
  point: Landmark,
  width: number,
  height: number,
  mirrored = true,
): { x: number; y: number } {
  return {
    x: (mirrored ? 1 - point.x : point.x) * width,
    y: point.y * height,
  };
}

export function getGestureLabel(gesture: GestureName): string {
  return (
    {
      ninguno: 'LISTO',
      saltar: 'SALTAR',
      agacharse: 'AGACHARSE',
      izquierda: 'IZQUIERDA',
      derecha: 'DERECHA',
    } as const
  )[gesture];
}

export function getSwipeArrowVector(direction: SwipeDirection): { x: number; y: number; label: string } {
  return (
    {
      up: { x: 0, y: -1, label: '↑' },
      down: { x: 0, y: 1, label: '↓' },
      left: { x: -1, y: 0, label: '←' },
      right: { x: 1, y: 0, label: '→' },
    } as const
  )[direction];
}

export function formatCrowdBadgeText(handDetected: boolean, ignoredHandsCount = 0): string | null {
  const ignored = Number.isFinite(ignoredHandsCount) ? Math.max(0, Math.floor(ignoredHandsCount)) : 0;
  if (ignored <= 0) return null;
  return handDetected ? `1P · +${ignored} ign.` : `+${ignored} ign.`;
}

export interface HandOverlayOptions {
  /** Todas las manos detectadas por MediaPipe en el frame actual. */
  allLandmarks?: ReadonlyArray<ReadonlyArray<Landmark>> | null;
  /** Índice del operador activo dentro de `allLandmarks` (-1 si no hay operador). */
  operatorHandIndex?: number;
  /** Cantidad de manos adicionales ignoradas en el cuadro. */
  ignoredHandsCount?: number;
  /** Retrocompatibilidad: landmarks directos de la mano activa si no se envía `allLandmarks`. */
  landmarks?: ReadonlyArray<Landmark> | null;
  cursor?: { x: number; y: number } | null;
  /** Centro de la zona neutra adaptativa ("Casa") en coordenadas espejadas [0..1]. */
  homeCenter?: { x: number; y: number } | null;
  /** Radios efectivos de disparo (triggerX, triggerY) ya escalados por tamaño de palma. */
  homeRadius?: { x: number; y: number } | null;
  horizontalArmed?: boolean;
  verticalArmed?: boolean;
  gesture?: GestureName;
  swipe?: SwipeDirection | null;
  inCooldown?: boolean;
  armed?: boolean;
  strokePhase?: StrokePhase;
  mirrored?: boolean;
}

function isFinitePoint(point: Landmark | undefined): point is Landmark {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

function isFiniteCoord(point: { x: number; y: number } | null | undefined): point is { x: number; y: number } {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<Landmark>,
  width: number,
  height: number,
  mirrored: boolean,
  isOperator: boolean,
): void {
  if (pts.length < 21) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = isOperator ? Math.max(1.6, width / 76) : Math.max(1, width / 145);
  ctx.strokeStyle = isOperator ? '#65d9ff' : 'rgba(182, 198, 214, 0.28)';
  ctx.fillStyle = isOperator ? '#ffd166' : 'rgba(182, 198, 214, 0.34)';

  for (const [a, b] of HAND_CONNECTIONS) {
    const ptA = pts[a];
    const ptB = pts[b];
    if (!isFinitePoint(ptA) || !isFinitePoint(ptB)) continue;
    const p = projectLandmarkPoint(ptA, width, height, mirrored);
    const q = projectLandmarkPoint(ptB, width, height, mirrored);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }

  for (let i = 0; i < 21; i++) {
    const pt = pts[i];
    if (!isFinitePoint(pt)) continue;
    const p = projectLandmarkPoint(pt, width, height, mirrored);
    const radius = isOperator
      ? i === 8
        ? Math.max(3, width / 38)
        : Math.max(1.6, width / 70)
      : Math.max(1, width / 120);
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawHomeZone(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  homeCenter: { x: number; y: number },
  homeRadius: { x: number; y: number },
  cursor: { x: number; y: number } | null | undefined,
  anyAxisDisplaced: boolean,
): void {
  if (homeRadius.x <= 0 || homeRadius.y <= 0) return;
  const hx = homeCenter.x * width;
  const hy = homeCenter.y * height;
  const rx = Math.max(4, homeRadius.x * width);
  const ry = Math.max(4, homeRadius.y * height);

  ctx.save();
  ctx.fillStyle = anyAxisDisplaced ? 'rgba(255, 209, 102, 0.08)' : 'rgba(52, 245, 197, 0.07)';
  ctx.strokeStyle = anyAxisDisplaced ? HOME_ZONE_DISPLACED_COLOR : HOME_ZONE_ARMED_COLOR;
  ctx.lineWidth = Math.max(1.2, width / 118);
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([4, 3]);
  }

  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(hx, hy, rx, ry, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(hx, hy, (rx + ry) / 2, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();

  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([]);
  }

  // Punto central sutil de la zona casa.
  ctx.fillStyle = anyAxisDisplaced ? HOME_ZONE_DISPLACED_COLOR : HOME_ZONE_ARMED_COLOR;
  ctx.beginPath();
  ctx.arc(hx, hy, Math.max(1.5, width / 100), 0, Math.PI * 2);
  ctx.fill();

  // Línea elástica desde homeCenter hasta cursor cuando algún eje está desplazado.
  if (anyAxisDisplaced && isFiniteCoord(cursor)) {
    const cx = cursor.x * width;
    const cy = cursor.y * height;
    ctx.strokeStyle = HOME_TETHER_COLOR;
    ctx.lineWidth = Math.max(1.4, width / 105);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(cx, cy);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawHandOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: HandOverlayOptions = {},
): void {
  ctx.clearRect(0, 0, width, height);

  const mirrored = options.mirrored !== false;
  const allHands = options.allLandmarks;
  const opIdx = options.operatorHandIndex ?? -1;

  let operatorPts: ReadonlyArray<Landmark> | null = null;
  const ignoredHands: Array<ReadonlyArray<Landmark>> = [];

  if (Array.isArray(allHands) && allHands.length > 0) {
    for (let i = 0; i < allHands.length; i++) {
      const hand = allHands[i];
      if (!Array.isArray(hand) || hand.length < 21) continue;
      if (i === opIdx) {
        operatorPts = hand;
      } else {
        ignoredHands.push(hand);
      }
    }
    if (!operatorPts && options.landmarks && options.landmarks.length >= 21) {
      operatorPts = options.landmarks;
    }
  } else if (options.landmarks && options.landmarks.length >= 21) {
    operatorPts = options.landmarks;
  }

  // 1. Dibuja primero las manos ignoradas en gris translúcido discreto.
  for (const hand of ignoredHands) {
    drawSkeleton(ctx, hand, width, height, mirrored, false);
  }

  const bothAxesArmed = (options.horizontalArmed ?? true) && (options.verticalArmed ?? true);
  const anyAxisDisplaced = !bothAxesArmed;
  const isSwipeOrDisplaced = Boolean(options.swipe || options.inCooldown || anyAxisDisplaced);
  const isArmed = !isSwipeOrDisplaced && (options.armed ?? true);

  // 2. Dibuja la zona neutra adaptativa ("Casa") y su elástico cuando algún eje está desplazado.
  if (operatorPts && isFiniteCoord(options.homeCenter) && isFiniteCoord(options.homeRadius)) {
    drawHomeZone(
      ctx,
      width,
      height,
      options.homeCenter,
      options.homeRadius,
      options.cursor,
      anyAxisDisplaced,
    );
  }

  // 3. Dibuja la mano del operador activo nítida encima del resto + anillo de estado.
  if (operatorPts) {
    drawSkeleton(ctx, operatorPts, width, height, mirrored, true);

    if (isFiniteCoord(options.cursor)) {
      const cx = options.cursor.x * width;
      const cy = options.cursor.y * height;
      const ringRadius = Math.max(4.5, width / 27);
      const dotRadius = Math.max(2, width / 75);

      ctx.save();
      if (isSwipeOrDisplaced) {
        ctx.fillStyle = 'rgba(255, 209, 102, 0.20)';
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = CURSOR_ACTIVE_RING_COLOR;
        ctx.lineWidth = Math.max(1.8, width / 84);
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = CURSOR_ACTIVE_DOT_COLOR;
        ctx.beginPath();
        ctx.arc(cx, cy, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      } else if (isArmed) {
        ctx.fillStyle = 'rgba(52, 245, 197, 0.16)';
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = CURSOR_ARMED_RING_COLOR;
        ctx.lineWidth = Math.max(1.6, width / 92);
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = CURSOR_ARMED_DOT_COLOR;
        ctx.beginPath();
        ctx.arc(cx, cy, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(182, 198, 214, 0.55)';
        ctx.lineWidth = Math.max(1.3, width / 100);
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 4. Flecha direccional de confirmación del swipe.
  if (options.swipe) {
    const arrow = getSwipeArrowVector(options.swipe);
    ctx.save();
    ctx.fillStyle = CURSOR_ACTIVE_DOT_COLOR;
    ctx.font = `bold ${Math.max(16, Math.round(width / 5))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(arrow.label, width / 2, height / 2);
    ctx.restore();
  }

  // 5. Insignia superior izquierda de estado/gesto.
  const badgeText = options.swipe
    ? getGestureLabel(options.gesture && options.gesture !== 'ninguno' ? options.gesture : 'ninguno')
    : anyAxisDisplaced
      ? 'CENTRO'
      : options.inCooldown
        ? 'ESPERA'
        : getGestureLabel(options.gesture ?? 'ninguno');
  const badgeColor = isSwipeOrDisplaced ? CURSOR_ACTIVE_RING_COLOR : CURSOR_ARMED_DOT_COLOR;

  ctx.save();
  ctx.fillStyle = 'rgba(8, 22, 35, 0.74)';
  ctx.fillRect(3, 3, Math.min(width - 6, 86), 18);
  ctx.fillStyle = badgeColor;
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText(badgeText, 8, 15);
  ctx.restore();

  // 6. Mini-indicador inferior discreto cuando se ignoran manos de otras personas.
  const crowdLabel = formatCrowdBadgeText(Boolean(operatorPts), options.ignoredHandsCount ?? 0);
  if (crowdLabel) {
    ctx.save();
    const badgeWidth = Math.min(width - 6, Math.max(66, crowdLabel.length * 6.4 + 12));
    const badgeHeight = 16;
    const badgeY = Math.max(24, height - badgeHeight - 3);
    ctx.fillStyle = 'rgba(8, 22, 35, 0.76)';
    ctx.fillRect(3, badgeY, badgeWidth, badgeHeight);
    ctx.fillStyle = '#c5dcf0';
    ctx.font = 'bold 9.5px sans-serif';
    ctx.fillText(crowdLabel, 8, badgeY + 11);
    ctx.restore();
  }
}
