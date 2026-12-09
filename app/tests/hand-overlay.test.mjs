import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HAND_CONNECTIONS,
  CURSOR_ARMED_RING_COLOR,
  CURSOR_ARMED_DOT_COLOR,
  CURSOR_ACTIVE_RING_COLOR,
  CURSOR_ACTIVE_DOT_COLOR,
  HOME_ZONE_ARMED_COLOR,
  HOME_ZONE_DISPLACED_COLOR,
  HOME_ZONE_IDLE_COLOR,
  HOME_GUIDE_ARROW_COLOR,
  HOME_GUIDE_ARROW_ACTIVE_COLOR,
  HOME_TETHER_COLOR,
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
  const textDraws = [];
  const strokeStyles = [];
  const fillStyles = [];
  const ellipses = [];
  const lines = [];
  const dashes = [];
  let lastMove = null;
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
    setLineDash(pattern) {
      dashes.push([...pattern]);
    },
    beginPath() {},
    moveTo(x, y) {
      lastMove = { x, y };
    },
    lineTo(x, y) {
      lines.push({ from: lastMove, to: { x, y }, strokeStyle: this.strokeStyle });
    },
    arc() {},
    ellipse(x, y, rx, ry) {
      ellipses.push({ x, y, rx, ry, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth });
    },
    fill() {
      fillStyles.push(this.fillStyle);
    },
    fillRect() {},
    stroke() {
      strokeStyles.push(this.strokeStyle);
    },
    fillText(text, x, y) {
      texts.push(text);
      textDraws.push({ text, x, y, fillStyle: this.fillStyle, font: this.font });
    },
  };
  return { ctx, texts, textDraws, strokeStyles, fillStyles, ellipses, lines, dashes };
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

test('dibuja el óvalo central en (0.5, 0.5) y las 4 guías (↑ ↓ ← →) incluso sin mano detectada', () => {
  const mock = createMockCtx();
  drawHandOverlay(mock.ctx, 180, 120, {
    allLandmarks: [],
    operatorHandIndex: -1,
    ignoredHandsCount: 0,
    horizontalArmed: false,
    verticalArmed: false,
    gesture: 'ninguno',
  });

  assert.equal(mock.ellipses.length, 1);
  assert.ok(Math.abs(mock.ellipses[0].x - 90) < 0.01);
  assert.ok(Math.abs(mock.ellipses[0].y - 60) < 0.01);
  assert.ok(mock.ellipses[0].lineWidth >= 1.6);
  assert.equal(mock.ellipses[0].strokeStyle, HOME_ZONE_IDLE_COLOR);
  assert.equal(mock.lines.some((l) => l.strokeStyle === HOME_TETHER_COLOR), false);

  // Las 4 guías direccionales deben estar visibles en modo reposo.
  for (const symbol of ['↑', '↓', '←', '→']) {
    const draw = mock.textDraws.find((d) => d.text === symbol);
    assert.ok(draw, `faltó guía direccional '${symbol}' sin mano detectada`);
    assert.equal(draw.fillStyle, HOME_GUIDE_ARROW_COLOR);
  }
  assert.ok(mock.texts.includes('LISTO'));
  assert.equal(mock.texts.includes('CENTRO'), false);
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
  assert.ok(
    flashMock.textDraws.some((d) => d.text === '↑' && d.fillStyle === HOME_GUIDE_ARROW_ACTIVE_COLOR),
    'la guía ↑ debe resaltarse en dorado al saltar',
  );
});

test('dibuja óvalo central verde-cian armada y dorado + línea guía + flecha activa al salir del óvalo', () => {
  // Estado armado: óvalo verde-cian (#34f5c5), sin línea guía, 4 flechas visibles, insignia LISTO.
  const armed = createMockCtx();
  drawHandOverlay(armed.ctx, 180, 120, {
    allLandmarks: [makeHand(0.5, 0.5)],
    operatorHandIndex: 0,
    cursor: { x: 0.5, y: 0.5 },
    homeCenter: { x: 0.5, y: 0.5 },
    homeRadius: { x: 0.155, y: 0.185 },
    horizontalArmed: true,
    verticalArmed: true,
    armed: true,
    inCooldown: false,
    gesture: 'ninguno',
  });

  assert.equal(armed.ellipses.length, 1);
  assert.ok(Math.abs(armed.ellipses[0].x - 90) < 0.01);
  assert.ok(Math.abs(armed.ellipses[0].y - 60) < 0.01);
  assert.ok(Math.abs(armed.ellipses[0].rx - 27.9) < 0.01);
  assert.ok(Math.abs(armed.ellipses[0].ry - 22.2) < 0.01);
  assert.equal(armed.ellipses[0].strokeStyle, HOME_ZONE_ARMED_COLOR);
  assert.ok(armed.ellipses[0].lineWidth >= 1.6);
  assert.equal(armed.lines.some((l) => l.strokeStyle === HOME_TETHER_COLOR), false);
  assert.ok(armed.texts.includes('LISTO'));
  for (const symbol of ['↑', '↓', '←', '→']) {
    assert.ok(armed.texts.includes(symbol));
  }

  // Estado desplazado en X (derecha): óvalo dorado (#ffd166) + línea guía desde (90,60) hasta (135,60) + guía → dorada.
  const displaced = createMockCtx();
  drawHandOverlay(displaced.ctx, 180, 120, {
    allLandmarks: [makeHand(0.25, 0.5)],
    operatorHandIndex: 0,
    cursor: { x: 0.75, y: 0.5 },
    homeCenter: { x: 0.5, y: 0.5 },
    homeRadius: { x: 0.155, y: 0.185 },
    horizontalArmed: false,
    verticalArmed: true,
    armed: true,
    inCooldown: true,
    gesture: 'ninguno',
  });

  assert.equal(displaced.ellipses.length, 1);
  assert.equal(displaced.ellipses[0].strokeStyle, HOME_ZONE_DISPLACED_COLOR);
  const tether = displaced.lines.find((l) => l.strokeStyle === HOME_TETHER_COLOR);
  assert.ok(tether, 'debió dibujar la línea guía desde el centro del óvalo hasta el cursor');
  assert.ok(Math.abs(tether.from.x - 90) < 0.01 && Math.abs(tether.from.y - 60) < 0.01);
  assert.ok(Math.abs(tether.to.x - 135) < 0.01 && Math.abs(tether.to.y - 60) < 0.01);
  assert.ok(
    displaced.textDraws.some((d) => d.text === '→' && d.fillStyle === HOME_GUIDE_ARROW_ACTIVE_COLOR),
    'la guía → debe resaltarse en dorado al desplazarse a la derecha',
  );
  assert.ok(displaced.texts.includes('CENTRO'));
});
