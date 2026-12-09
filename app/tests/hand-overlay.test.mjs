import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HAND_CONNECTIONS,
  CURSOR_ARMED_RING_COLOR,
  CURSOR_ARMED_DOT_COLOR,
  CURSOR_ACTIVE_RING_COLOR,
  CURSOR_ACTIVE_DOT_COLOR,
  projectLandmarkPoint,
  getGestureLabel,
  getSwipeArrowVector,
  formatCrowdBadgeText,
  drawHandOverlay,
} from '../src/handOverlay.ts';

function makeHand(x = 0.5, y = 0.5) {
  return Array.from({ length: 21 }, (_, i) => ({ x: x + i * 0.002, y: y + i * 0.002, z: 0 }));
}

function createMockCtx() {
  const texts = [];
  const strokeStyles = [];
  const fillStyles = [];
  const ctx = {
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    strokeStyle: '',
    fillStyle: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    clearRect() {},
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {
      fillStyles.push(this.fillStyle);
    },
    fillRect() {},
    stroke() {
      strokeStyles.push(this.strokeStyle);
    },
    fillText(text) {
      texts.push(text);
    },
  };
  return { ctx, texts, strokeStyles, fillStyles };
}

test('proyecta landmarks espejados y no espejados', () => {
  assert.deepEqual(projectLandmarkPoint({ x: 0.2, y: 0.4 }, 100, 50), { x: 80, y: 20 });
  assert.deepEqual(projectLandmarkPoint({ x: 0.2, y: 0.4 }, 100, 50, false), { x: 20, y: 20 });
});

test('conexiones cubren el esqueleto de 21 puntos', () => {
  assert.ok(HAND_CONNECTIONS.length >= 20);
  for (const [a, b] of HAND_CONNECTIONS) {
    assert.ok(a >= 0 && a < 21 && b >= 0 && b < 21);
  }
});

test('etiquetas y vectores direccionales son correctos', () => {
  assert.equal(getGestureLabel('saltar'), 'SALTAR');
  assert.equal(getGestureLabel('ninguno'), 'LISTO');
  assert.deepEqual(getSwipeArrowVector('up'), { x: 0, y: -1, label: '↑' });
  assert.deepEqual(getSwipeArrowVector('down'), { x: 0, y: 1, label: '↓' });
  assert.deepEqual(getSwipeArrowVector('left'), { x: -1, y: 0, label: '←' });
  assert.deepEqual(getSwipeArrowVector('right'), { x: 1, y: 0, label: '→' });
});

test('formatea insignia discreta de manos ignoradas en multitud', () => {
  assert.equal(formatCrowdBadgeText(true, 0), null);
  assert.equal(formatCrowdBadgeText(false, 0), null);
  assert.equal(formatCrowdBadgeText(true, 2), '1P · +2 ign.');
  assert.equal(formatCrowdBadgeText(false, 3), '+3 ign.');
});

test('dibuja operador destacado, manos ignoradas atenuadas e indicador de multitud', () => {
  const { ctx, texts, strokeStyles } = createMockCtx();
  drawHandOverlay(ctx, 180, 120, {
    allLandmarks: [makeHand(0.2, 0.3), makeHand(0.5, 0.5), makeHand(0.8, 0.4)],
    operatorHandIndex: 1,
    ignoredHandsCount: 2,
    cursor: { x: 0.5, y: 0.5 },
    gesture: 'derecha',
    swipe: 'right',
    inCooldown: false,
    mirrored: true,
  });

  // Se dibujan tanto trazos atenuados para manos ignoradas como trazo cian para el operador.
  assert.ok(strokeStyles.some((s) => s.includes('rgba(')));
  assert.ok(strokeStyles.includes('#65d9ff'));
  assert.ok(texts.includes('DERECHA'));
  assert.ok(texts.includes('→'));
  assert.ok(texts.includes('1P · +2 ign.'));
});

test('no muestra indicador de multitud cuando no hay manos ignoradas', () => {
  const { ctx, texts } = createMockCtx();
  drawHandOverlay(ctx, 180, 120, {
    allLandmarks: [makeHand(0.5, 0.5)],
    operatorHandIndex: 0,
    ignoredHandsCount: 0,
    gesture: 'ninguno',
  });
  assert.ok(texts.includes('LISTO'));
  assert.equal(texts.some((t) => t.includes('ign.')), false);
});

test('dibuja anillo verde-cian cuando está armada (armed) y dorado durante swipe o cooldown', () => {
  const armedMock = createMockCtx();
  drawHandOverlay(armedMock.ctx, 180, 120, {
    allLandmarks: [makeHand(0.5, 0.5)],
    operatorHandIndex: 0,
    cursor: { x: 0.5, y: 0.5 },
    gesture: 'ninguno',
    armed: true,
    inCooldown: false,
  });
  assert.ok(armedMock.strokeStyles.includes(CURSOR_ARMED_RING_COLOR));
  assert.ok(armedMock.fillStyles.includes(CURSOR_ARMED_DOT_COLOR));
  assert.equal(armedMock.strokeStyles.includes(CURSOR_ACTIVE_RING_COLOR), false);

  const flashMock = createMockCtx();
  drawHandOverlay(flashMock.ctx, 180, 120, {
    allLandmarks: [makeHand(0.5, 0.5)],
    operatorHandIndex: 0,
    cursor: { x: 0.5, y: 0.5 },
    gesture: 'saltar',
    swipe: 'up',
    armed: false,
    inCooldown: true,
  });
  assert.ok(flashMock.strokeStyles.includes(CURSOR_ACTIVE_RING_COLOR));
  assert.ok(flashMock.fillStyles.includes(CURSOR_ACTIVE_DOT_COLOR));
  assert.ok(flashMock.texts.includes('SALTAR'));
  assert.ok(flashMock.texts.includes('↑'));
});
