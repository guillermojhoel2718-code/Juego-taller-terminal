import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSwipeGestureState,
  computePalmMetrics,
  computePalmScale,
  SWIPE_SPEED_PRESETS,
  DEFAULT_SPEED_PRESET,
  NUM_HANDS,
  MIN_PALM_SIZE,
  MIN_HANDEDNESS_SCORE,
  DUPLICATE_PALM_DISTANCE,
  OPERATOR_GRACE_MS,
  OPERATOR_MATCH_MAX_DIST,
  OPERATOR_SIZE_MIN_RATIO,
  OPERATOR_SIZE_MAX_RATIO,
  OPERATOR_SWITCH_SIZE_RATIO,
  OPERATOR_SWITCH_CONFIRM_FRAMES,
  REENTRY_SKIP_FRAMES,
  MAX_PALM_JUMP,
  REF_PALM_SIZE,
  LONG_HOLD_RECENTER_MS,
} from '../src/swipeGestureState.ts';

function hand(x = 0.5, y = 0.5, size = 0.11) {
  const p = Array.from({ length: 21 }, () => ({ x, y, z: 0 }));
  const coords = {
    0: [0, 0],
    5: [-1, -0.2],
    9: [-0.5, -1],
    13: [0.4, -0.9],
    17: [1, -0.3],
  };
  for (const [i, [dx, dy]] of Object.entries(coords)) {
    p[+i] = { x: x + (dx * size) / 2, y: y + (dy * size) / 2, z: 0 };
  }
  p[8] = { x, y, z: 0 };
  return p;
}

function handed(categoryName = 'Right', score = 0.95) {
  return [{ categoryName, displayName: categoryName, score }];
}

function settle(state, x = 0.5, y = 0.5, size = 0.11, side = 'Right', startT = 0, frames = 5) {
  let t = startT;
  let snap = null;
  for (let i = 0; i < frames; i++) {
    t += 30;
    snap = state.update([hand(x, y, size)], [handed(side, 0.95)], t);
  }
  return { t, snap };
}

test('constantes H6.1 calibradas para cualquier distancia y bloqueo estricto a 1 mano', () => {
  assert.equal(NUM_HANDS, 6);
  assert.equal(MIN_PALM_SIZE, 0.028);
  assert.equal(MIN_HANDEDNESS_SCORE, 0.6);
  assert.equal(DUPLICATE_PALM_DISTANCE, 0.08);
  assert.equal(OPERATOR_GRACE_MS, 1000);
  assert.equal(OPERATOR_MATCH_MAX_DIST, 0.28);
  assert.equal(OPERATOR_SIZE_MIN_RATIO, 0.5);
  assert.equal(OPERATOR_SIZE_MAX_RATIO, 2.0);
  assert.equal(OPERATOR_SWITCH_SIZE_RATIO, 1.4);
  assert.equal(OPERATOR_SWITCH_CONFIRM_FRAMES, 6);
  assert.equal(REENTRY_SKIP_FRAMES, 2);
  assert.equal(MAX_PALM_JUMP, 0.18);
  assert.equal(REF_PALM_SIZE, 0.11);
  assert.equal(LONG_HOLD_RECENTER_MS, 1200);
  assert.equal(computePalmScale(0.036), 0.42);
  assert.equal(computePalmScale(0.11), 1.0);
  assert.equal(computePalmScale(0.25), 1.45);
});

test('bug horizontal reportado: salir a la derecha, pausar 80 ms o 300 ms y regresar rápido emite 0 left y re-arma', () => {
  for (const pauseMs of [80, 300, 750]) {
    const s = createSwipeGestureState();
    let { t, snap } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);
    assert.equal(snap.horizontalArmed, true);
    assert.equal(snap.verticalArmed, true);
    assert.ok(snap.homeCenter && snap.homeRadius);

    // 1. Impulso rápido a la derecha (rawX baja porque el video está espejado).
    let firedOut = null;
    let curX = 0.5;
    for (let i = 1; i <= 4; i++) {
      t += 30;
      curX = 0.5 - i * 0.035;
      const out = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      if (out.swipe) {
        firedOut = out.swipe;
        assert.equal(out.horizontalArmed, false);
        assert.equal(out.verticalArmed, true);
        assert.equal(out.armed, true);
        assert.equal(out.strokePhase, 'cooldown');
      }
    }
    assert.equal(firedOut, 'right', `debió disparar right (pausa ${pauseMs} ms)`);

    // 2. Pausa breve o media en el extremo derecho.
    const pauseFrames = Math.max(2, Math.round(pauseMs / 30));
    for (let i = 0; i < pauseFrames; i++) {
      t += Math.round(pauseMs / pauseFrames);
      const hold = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(hold.swipe, null);
      assert.equal(hold.horizontalArmed, false);
    }

    // 3. Regreso rápido a la posición original (0.5): CERO disparos de 'left'.
    let returnSnap = null;
    const steps = 4;
    const startX = curX;
    for (let i = 1; i <= steps; i++) {
      t += 28;
      curX = startX + ((0.5 - startX) * i) / steps;
      returnSnap = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(
        returnSnap.swipe,
        null,
        `regresar a casa tras pausa ${pauseMs} ms NO debe disparar '${returnSnap.swipe}'`,
      );
    }
    assert.equal(returnSnap.horizontalArmed, true, 'debió re-armar el eje horizontal al regresar al centro');
    assert.equal(returnSnap.strokePhase, 'armed');

    // 4. Volver a salir hacia la derecha o hacia la izquierda sí dispara inmediatamente.
    let secondRight = null;
    for (let i = 1; i <= 4; i++) {
      t += 30;
      curX = 0.5 - i * 0.035;
      const out = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      if (out.swipe) {
        secondRight = out.swipe;
        break;
      }
    }
    assert.equal(secondRight, 'right');

    // Regresar al centro de nuevo y salir a la izquierda.
    for (let i = 1; i <= 4; i++) {
      t += 28;
      const xStep = curX + ((0.5 - curX) * i) / 4;
      const back = s.update([hand(xStep, 0.5, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(back.swipe, null);
    }
    let firedLeft = null;
    let leftX = 0.5;
    for (let i = 1; i <= 4; i++) {
      t += 30;
      leftX = 0.5 + i * 0.035;
      const out = s.update([hand(leftX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      if (out.swipe) {
        firedLeft = out.swipe;
        break;
      }
    }
    assert.equal(firedLeft, 'left');

    // Regresar rápido desde la izquierda al centro -> CERO 'right' y re-arma.
    let backFromLeft = null;
    for (let i = 1; i <= 4; i++) {
      t += 28;
      const xStep = leftX + ((0.5 - leftX) * i) / 4;
      backFromLeft = s.update([hand(xStep, 0.5, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(backFromLeft.swipe, null);
    }
    assert.equal(backFromLeft.horizontalArmed, true);
  }
});

test('bug vertical reportado: saltar (up) + pausa 100 ms + bajar rápido emite 0 down; igual para agacharse (down)', () => {
  // Caso A: Saltar ('up') y regresar abajo -> 0 'down'
  {
    const s = createSwipeGestureState();
    let { t } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);
    let curY = 0.5;
    let jumped = null;
    for (let i = 1; i <= 4; i++) {
      t += 30;
      curY = 0.5 - i * 0.035;
      const out = s.update([hand(0.5, curY, 0.11)], [handed('Right', 0.96)], t);
      if (out.swipe) {
        jumped = out.swipe;
        assert.equal(out.verticalArmed, false);
      }
    }
    assert.equal(jumped, 'up');

    // Pausa ~100 ms arriba.
    for (let i = 0; i < 3; i++) {
      t += 33;
      const hold = s.update([hand(0.5, curY, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(hold.swipe, null);
    }

    // Bajar rápido a la postura normal (0.5): CERO 'down'.
    let lastBack = null;
    const topY = curY;
    for (let i = 1; i <= 4; i++) {
      t += 26;
      const yStep = topY + ((0.5 - topY) * i) / 4;
      lastBack = s.update([hand(0.5, yStep, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(lastBack.swipe, null, `bajar la mano tras saltar NO debe disparar '${lastBack.swipe}'`);
    }
    assert.equal(lastBack.verticalArmed, true);
    assert.equal(lastBack.strokePhase, 'armed');
  }

  // Caso B: Agacharse ('down') y regresar arriba -> 0 'up'
  {
    const s = createSwipeGestureState();
    let { t } = settle(s, 0.5, 0.5, 0.11, 'Left', 0, 5);
    let curY = 0.5;
    let ducked = null;
    for (let i = 1; i <= 4; i++) {
      t += 30;
      curY = 0.5 + i * 0.035;
      const out = s.update([hand(0.5, curY, 0.11)], [handed('Left', 0.96)], t);
      if (out.swipe) {
        ducked = out.swipe;
        assert.equal(out.verticalArmed, false);
      }
    }
    assert.equal(ducked, 'down');

    for (let i = 0; i < 3; i++) {
      t += 33;
      assert.equal(s.update([hand(0.5, curY, 0.11)], [handed('Left', 0.96)], t).swipe, null);
    }

    let lastBack = null;
    const lowY = curY;
    for (let i = 1; i <= 4; i++) {
      t += 26;
      const yStep = lowY + ((0.5 - lowY) * i) / 4;
      lastBack = s.update([hand(0.5, yStep, 0.11)], [handed('Left', 0.96)], t);
      assert.equal(lastBack.swipe, null, `subir la mano tras agacharse NO debe disparar '${lastBack.swipe}'`);
    }
    assert.equal(lastBack.verticalArmed, true);
    assert.equal(lastBack.strokePhase, 'armed');
  }
});

test('independencia de ejes: desplazado a la derecha permite saltar (up) al instante y regresar ambos ejes sin falsos', () => {
  const s = createSwipeGestureState();
  let { t } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);

  // 1. Salir a la derecha -> horizontalArmed = false, verticalArmed = true.
  let curX = 0.5;
  let firedRight = null;
  for (let i = 1; i <= 4; i++) {
    t += 30;
    curX = 0.5 - i * 0.035;
    const out = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
    if (out.swipe) {
      firedRight = out.swipe;
      assert.equal(out.horizontalArmed, false);
      assert.equal(out.verticalArmed, true);
      assert.equal(out.armed, true);
      break;
    }
  }
  assert.equal(firedRight, 'right');

  // 2. SIN regresar al centro en X, subir rápido la mano -> dispara 'up' inmediatamente.
  let curY = 0.5;
  let firedUp = null;
  for (let i = 1; i <= 4; i++) {
    t += 30;
    curY = 0.5 - i * 0.035;
    const out = s.update([hand(curX, curY, 0.11)], [handed('Right', 0.96)], t);
    if (out.swipe) {
      firedUp = out.swipe;
      assert.equal(out.horizontalArmed, false);
      assert.equal(out.verticalArmed, false);
      assert.equal(out.armed, false);
      break;
    }
  }
  assert.equal(firedUp, 'up');

  // 3. Bajar al nivel normal en Y -> 0 'down', verticalArmed vuelve a true.
  let snapAfterDown = null;
  const topY = curY;
  for (let i = 1; i <= 4; i++) {
    t += 28;
    curY = topY + ((0.5 - topY) * i) / 4;
    snapAfterDown = s.update([hand(curX, curY, 0.11)], [handed('Right', 0.96)], t);
    assert.equal(snapAfterDown.swipe, null);
  }
  assert.equal(snapAfterDown.verticalArmed, true);
  assert.equal(snapAfterDown.horizontalArmed, false);

  // 4. Volver al centro en X -> 0 'left', ambos ejes armados.
  let snapAfterHome = null;
  const rightX = curX;
  for (let i = 1; i <= 4; i++) {
    t += 28;
    curX = rightX + ((0.5 - rightX) * i) / 4;
    snapAfterHome = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
    assert.equal(snapAfterHome.swipe, null);
  }
  assert.equal(snapAfterHome.horizontalArmed, true);
  assert.equal(snapAfterHome.verticalArmed, true);
  assert.equal(snapAfterHome.strokePhase, 'armed');
});

test('mano quieta 2 s con micro-temblor y deriva lenta ergonómica: 0 swipes falsos y homeCenter se adapta', () => {
  const s = createSwipeGestureState();
  let { t, snap } = settle(s, 0.5, 0.5, 0.12, 'Right', 0, 5);
  const initialHomeY = snap.homeCenter.y;

  // 2 segundos de mano quieta con micro-temblor continuo.
  for (let i = 0; i < 67; i++) {
    t += 30;
    const jx = Math.sin(i * 1.7) * 0.004;
    const jy = Math.cos(i * 2.3) * 0.004;
    snap = s.update([hand(0.5 + jx, 0.5 + jy, 0.12)], [handed('Right', 0.95)], t);
    assert.equal(snap.swipe, null, `falso disparo en micro-temblor frame ${i}`);
    assert.equal(snap.horizontalArmed, true);
    assert.equal(snap.verticalArmed, true);
  }

  // Bajar lentamente la postura cómoda 2 cm (~0.025) durante 2 s -> 0 disparos y homeCenter.y acompaña.
  for (let i = 1; i <= 67; i++) {
    t += 30;
    const slowY = 0.5 + (0.025 * i) / 67;
    snap = s.update([hand(0.5, slowY, 0.12)], [handed('Right', 0.95)], t);
    assert.equal(snap.swipe, null, `falso disparo durante deriva lenta frame ${i}`);
    assert.equal(snap.verticalArmed, true);
  }

  assert.ok(
    snap.homeCenter.y > initialHomeY + 0.01,
    `esperaba que homeCenter.y siguiera suavemente hacia abajo (inicio=${initialHomeY}, fin=${snap.homeCenter.y})`,
  );
  assert.equal(snap.strokePhase, 'armed');
});

test('jugador lejos (~2.5-3 m, palmSize = 0.036): detecta, escala zona casa, dispara 4 gestos y bloquea 1 mano ante 4 intrusos', () => {
  const farSize = 0.036;
  const metrics = computePalmMetrics(hand(0.5, 0.5, farSize));
  assert.ok(metrics && metrics.size >= MIN_PALM_SIZE);

  // 1. Verifica escala de zona casa y los 4 gestos con movimientos cortos y cómodos.
  const dirs = {
    right: [-0.055, 0],
    left: [0.055, 0],
    up: [0, -0.055],
    down: [0, 0.055],
  };

  for (const [dir, [dx, dy]] of Object.entries(dirs)) {
    const s = createSwipeGestureState();
    let { t, snap } = settle(s, 0.5, 0.5, farSize, 'Right', 0, 5);
    assert.equal(snap.handDetected, true);
    assert.ok(snap.homeRadius.x < 0.045, `esperaba homeRadius.x < 0.045 lejos, obtuvo ${snap.homeRadius.x}`);
    assert.ok(snap.homeRadius.y < 0.045, `esperaba homeRadius.y < 0.045 lejos, obtuvo ${snap.homeRadius.y}`);

    let fired = null;
    for (let i = 1; i <= 4; i++) {
      t += 30;
      const out = s.update(
        [hand(0.5 + (dx * i) / 4, 0.5 + (dy * i) / 4, farSize)],
        [handed('Right', 0.94)],
        t,
      );
      if (out.swipe) {
        fired = out.swipe;
        break;
      }
    }
    assert.equal(fired, dir, `debió disparar '${dir}' a 2.5–3 m con movimiento corto`);
  }

  // 2. Bloqueo estricto a 1 mano lejana ignorando otras 4 manos (reordenamiento + saltos + multitud).
  const s = createSwipeGestureState();
  let { t } = settle(s, 0.5, 0.5, farSize, 'Right', 0, 5);

  for (let frame = 0; frame < 16; frame++) {
    t += 30;
    const swing = frame % 2 === 0 ? 0.16 : 0.84;
    const vert = frame % 2 === 0 ? 0.2 : 0.8;
    const other1 = hand(swing, 0.28, 0.032); // otra persona lejana
    const other2 = hand(1 - swing, 0.72, 0.042); // otra persona lejana (< 1.40x)
    const other3 = hand(0.2, vert, 0.046); // otra persona agitándose (< 1.40x)
    // Persona más cercana pero moviéndose bruscamente (> 0.28 cada frame, nunca confirma 6 frames estables)
    const other4 = hand(frame % 2 === 0 ? 0.12 : 0.88, 0.5, 0.075);
    const op = hand(0.5, 0.5, farSize);

    const landmarks =
      frame % 2 === 0 ? [other1, other2, op, other3, other4] : [other3, other4, other1, other2, op];
    const expectedIdx = frame % 2 === 0 ? 2 : 4;
    const hands =
      frame % 2 === 0
        ? [handed('Left', 0.9), handed('Right', 0.85), handed('Right', 0.96), handed('Left', 0.92), handed('Right', 0.89)]
        : [handed('Left', 0.92), handed('Right', 0.89), handed('Left', 0.9), handed('Right', 0.85), handed('Right', 0.96)];

    const snap = s.update(landmarks, hands, t);
    assert.equal(snap.handDetected, true);
    assert.equal(snap.operatorHandIndex, expectedIdx);
    assert.equal(snap.operatorLocked, true);
    assert.equal(snap.ignoredHandsCount, 4);
    assert.equal(snap.swipe, null);
  }

  // Salto imposible (> MAX_PALM_JUMP = 0.18) en la mano del operador no dispara swipe fantasma.
  t += 30;
  assert.equal(s.update([hand(0.25, 0.5, farSize)], [handed('Right', 0.96)], t).swipe, null);
  t += 30;
  assert.equal(s.update([hand(0.5, 0.5, farSize)], [handed('Right', 0.96)], t).swipe, null);
});

test('mano izquierda y mano derecha funcionan idénticamente en las 4 direcciones', () => {
  const directions = {
    right: [-0.14, 0],
    left: [0.14, 0],
    up: [0, -0.14],
    down: [0, 0.14],
  };

  for (const side of ['Left', 'Right']) {
    for (const [dir, [dx, dy]] of Object.entries(directions)) {
      const s = createSwipeGestureState();
      let { t } = settle(s, 0.5, 0.5, 0.14, side, 0, 5);
      let fired = null;
      for (let i = 1; i <= 4; i++) {
        t += 30;
        const out = s.update(
          [hand(0.5 + (dx * i) / 4, 0.5 + (dy * i) / 4, 0.14)],
          [handed(side, 0.95)],
          t,
        );
        if (out.swipe) {
          fired = out.swipe;
          break;
        }
      }
      assert.equal(fired, dir, `falló ${dir} con mano ${side}`);
    }
  }
});

test('presets normal / rapido / ultra y re-centrado silencioso anti-fatiga tras >= 1200 ms', () => {
  assert.equal(DEFAULT_SPEED_PRESET, 'rapido');
  assert.deepEqual(SWIPE_SPEED_PRESETS.normal, {
    baseTriggerX: 0.095,
    baseTriggerY: 0.088,
    baseExitVelocity: 0.36,
    rearmRatio: 0.52,
    dominantRatio: 1.3,
    minFireIntervalMs: 95,
    restSpeed: 0.22,
  });
  assert.deepEqual(SWIPE_SPEED_PRESETS.rapido, {
    baseTriggerX: 0.072,
    baseTriggerY: 0.066,
    baseExitVelocity: 0.28,
    rearmRatio: 0.54,
    dominantRatio: 1.25,
    minFireIntervalMs: 70,
    restSpeed: 0.24,
  });
  assert.deepEqual(SWIPE_SPEED_PRESETS.ultra, {
    baseTriggerX: 0.056,
    baseTriggerY: 0.052,
    baseExitVelocity: 0.22,
    rearmRatio: 0.56,
    dominantRatio: 1.2,
    minFireIntervalMs: 55,
    restSpeed: 0.26,
  });

  // Un gesto de 0.078 con palma de referencia (0.11) NO dispara en 'normal' (triggerX ~0.098), SÍ en 'ultra' (~0.058).
  const s = createSwipeGestureState({ speedPreset: 'normal' });
  assert.equal(s.getSpeedPreset(), 'normal');
  let { t } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);
  let firedNormal = null;
  for (let i = 1; i <= 3; i++) {
    t += 30;
    const out = s.update([hand(0.5 - i * 0.026, 0.5, 0.11)], [handed('Right', 0.95)], t);
    if (out.swipe) firedNormal = out.swipe;
  }
  assert.equal(firedNormal, null);

  s.setSpeedPreset('ultra');
  assert.equal(s.getSpeedPreset(), 'ultra');
  s.calibrate();
  assert.equal(s.getSpeedPreset(), 'ultra');
  ({ t } = settle(s, 0.5, 0.5, 0.11, 'Right', t, 5));

  let firedUltra = null;
  let heldX = 0.5;
  for (let i = 1; i <= 3; i++) {
    t += 30;
    heldX = 0.5 - i * 0.026;
    const out = s.update([hand(heldX, 0.5, 0.11)], [handed('Right', 0.95)], t);
    if (out.swipe) {
      firedUltra = out.swipe;
      break;
    }
  }
  assert.equal(firedUltra, 'right');

  // Re-centrado silencioso tras mantener la mano quieta desplazada >= 1200 ms (sin disparar nada).
  let recenteredSnap = null;
  for (let i = 1; i <= 42; i++) {
    t += 30; // 42 * 30 = 1260 ms >= LONG_HOLD_RECENTER_MS (1200 ms)
    recenteredSnap = s.update([hand(heldX, 0.5, 0.11)], [handed('Right', 0.95)], t);
    assert.equal(recenteredSnap.swipe, null, 're-centrado anti-fatiga NO debe disparar gesto');
  }
  assert.equal(recenteredSnap.horizontalArmed, true);
  assert.equal(recenteredSnap.strokePhase, 'armed');
  assert.ok(
    Math.abs(recenteredSnap.homeCenter.x - recenteredSnap.cursor.x) < 0.01,
    'homeCenter.x debió re-centrarse silenciosamente a la posición actual',
  );

  // Mismo re-centrado silencioso anti-fatiga en eje vertical (arriba >= 1200 ms -> sin 'down').
  let heldY = 0.5;
  let firedUp = null;
  for (let i = 1; i <= 3; i++) {
    t += 30;
    heldY = 0.5 - i * 0.026;
    const out = s.update([hand(heldX, heldY, 0.11)], [handed('Right', 0.95)], t);
    if (out.swipe) {
      firedUp = out.swipe;
      break;
    }
  }
  assert.equal(firedUp, 'up');
  let recenteredVert = null;
  for (let i = 1; i <= 42; i++) {
    t += 30;
    recenteredVert = s.update([hand(heldX, heldY, 0.11)], [handed('Right', 0.95)], t);
    assert.equal(recenteredVert.swipe, null);
  }
  assert.equal(recenteredVert.verticalArmed, true);
  assert.ok(Math.abs(recenteredVert.homeCenter.y - recenteredVert.cursor.y) < 0.01);

  // reset() preserva preset activo.
  s.reset();
  assert.equal(s.getSpeedPreset(), 'ultra');
});

test('diagonal ambiguo, cierre de dedos, entradas inválidas, baja confianza y deduplicación son seguros', () => {
  const s = createSwipeGestureState();
  let { t } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);

  // Diagonal 45° ambiguo no dispara swipe.
  for (let i = 1; i <= 6; i++) {
    t += 30;
    const out = s.update([hand(0.5 + i * 0.02, 0.5 + i * 0.02, 0.11)], [handed('Right', 0.95)], t);
    assert.equal(out.swipe, null);
  }

  // Cerrar la punta del índice sin mover la palma no genera swipe falso.
  s.calibrate();
  ({ t } = settle(s, 0.5, 0.5, 0.14, 'Right', t, 5));
  for (let i = 1; i <= 4; i++) {
    t += 30;
    const curled = hand(0.5, 0.5, 0.14);
    curled[8] = { x: 0.5, y: 0.5 + i * 0.035, z: 0 };
    assert.equal(s.update([curled], [handed('Right', 0.95)], t).swipe, null);
  }

  // Entradas vacías, NaN/Infinity y baja confianza de handedness son descartadas.
  t += 30;
  assert.equal(s.update([], [], t).handDetected, false);
  t += 1100;
  assert.equal(s.update([[{ x: NaN, y: Infinity }]], [], t).swipe, null);

  t += 30;
  const lowConf = s.update([hand(0.5, 0.5, 0.15)], [handed('Right', 0.42)], t);
  assert.equal(lowConf.handDetected, false);
  assert.equal(lowConf.operatorHandIndex, -1);

  // Deduplicación de palmas a distancia < DUPLICATE_PALM_DISTANCE (0.08).
  t += 30;
  const dedup = s.update(
    [hand(0.5, 0.5, 0.14), hand(0.525, 0.52, 0.17)],
    [handed('Left', 0.7), handed('Right', 0.96)],
    t,
  );
  assert.equal(dedup.handDetected, true);
  assert.equal(dedup.operatorHandIndex, 1);
  assert.equal(dedup.ignoredHandsCount, 0);
});

test('histéresis de relevo exige 6 frames consecutivos (>= 1.40x), gracia 1000 ms y calibrate()', () => {
  const s = createSwipeGestureState();
  let { t } = settle(s, 0.3, 0.5, 0.1, 'Left', 0, 5);

  // Intruso >= 1.40x (0.15) aparece solo 5 frames: NO roba control.
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const snap = s.update(
      [hand(0.3, 0.5, 0.1), hand(0.72, 0.5, 0.15)],
      [handed('Left', 0.95), handed('Right', 0.97)],
      t,
    );
    assert.equal(snap.operatorHandIndex, 0);
    assert.equal(snap.ignoredHandsCount, 1);
    assert.equal(snap.swipe, null);
  }

  // Intruso se retira un frame -> contador reiniciado.
  t += 30;
  assert.equal(s.update([hand(0.3, 0.5, 0.1)], [handed('Left', 0.95)], t).operatorHandIndex, 0);

  // 6 frames consecutivos -> toma el control en el 6.º frame sin swipe falso.
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const snap = s.update(
      [hand(0.3, 0.5, 0.1), hand(0.72, 0.5, 0.15)],
      [handed('Left', 0.95), handed('Right', 0.97)],
      t,
    );
    assert.equal(snap.operatorHandIndex, 0);
  }
  t += 30;
  const switched = s.update(
    [hand(0.3, 0.5, 0.1), hand(0.72, 0.5, 0.15)],
    [handed('Left', 0.95), handed('Right', 0.97)],
    t,
  );
  assert.equal(switched.operatorHandIndex, 1);
  assert.equal(switched.swipe, null);

  // Guarda de reentrada (REENTRY_SKIP_FRAMES = 2) suprime disparos durante estabilización.
  for (let skip = 1; skip <= REENTRY_SKIP_FRAMES; skip++) {
    t += 30;
    const reentry = s.update(
      [hand(0.3, 0.5, 0.1), hand(0.72 - skip * 0.05, 0.5, 0.15)],
      [handed('Left', 0.95), handed('Right', 0.97)],
      t,
    );
    assert.equal(reentry.operatorHandIndex, 1);
    assert.equal(reentry.swipe, null);
  }

  // Ventana de gracia (1000 ms) protege bloqueo temporal.
  t += 200;
  const occluded = s.update([hand(0.2, 0.5, 0.15)], [handed('Left', 0.95)], t);
  assert.equal(occluded.handDetected, false);
  assert.equal(occluded.operatorLocked, true);

  // calibrate() libera bloqueo y re-engancha de inmediato a la mano más grande.
  s.calibrate();
  assert.equal(s.getSnapshot().operatorLocked, false);
  t += 30;
  const relocked = s.update(
    [hand(0.25, 0.5, 0.18), hand(0.51, 0.5, 0.1)],
    [handed('Left', 0.95), handed('Right', 0.95)],
    t,
  );
  assert.equal(relocked.operatorHandIndex, 0);
  assert.equal(relocked.operatorLocked, true);
});
