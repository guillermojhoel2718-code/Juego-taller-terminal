import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSwipeGestureState,
  computePalmMetrics,
  FIXED_HOME_CENTER,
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

test('constantes H7.1: óvalo fijo en (0.5, 0.5), presets normal/rapido/ultra y protecciones 1 mano', () => {
  assert.deepEqual(FIXED_HOME_CENTER, { x: 0.5, y: 0.5 });
  assert.equal(Object.isFrozen(FIXED_HOME_CENTER), true);
  assert.equal(DEFAULT_SPEED_PRESET, 'rapido');

  assert.deepEqual(SWIPE_SPEED_PRESETS.normal, {
    ovalRadiusX: 0.19,
    ovalRadiusY: 0.22,
    rearmRatio: 0.72,
    minFireIntervalMs: 90,
  });
  assert.deepEqual(SWIPE_SPEED_PRESETS.rapido, {
    ovalRadiusX: 0.155,
    ovalRadiusY: 0.185,
    rearmRatio: 0.74,
    minFireIntervalMs: 65,
  });
  assert.deepEqual(SWIPE_SPEED_PRESETS.ultra, {
    ovalRadiusX: 0.12,
    ovalRadiusY: 0.145,
    rearmRatio: 0.76,
    minFireIntervalMs: 50,
  });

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
});

test('óvalo siempre centrado en (0.5, 0.5) incluso sin mano detectada y tras movimientos largos', () => {
  const s = createSwipeGestureState();

  // Antes de detectar mano: homeCenter ya está en (0.5, 0.5) con el radio del preset 'rapido'.
  const initial = s.getSnapshot();
  assert.equal(initial.handDetected, false);
  assert.deepEqual(initial.homeCenter, { x: 0.5, y: 0.5 });
  assert.deepEqual(initial.homeRadius, { x: 0.155, y: 0.185 });

  // Frame vacío sin manos: mantiene óvalo fijo en (0.5, 0.5).
  const empty = s.update([], [], 30);
  assert.equal(empty.handDetected, false);
  assert.deepEqual(empty.homeCenter, { x: 0.5, y: 0.5 });
  assert.deepEqual(empty.homeRadius, { x: 0.155, y: 0.185 });

  // Tras detectar y desplazar la mano fuera y mantenerla quieta 2 s: el óvalo JAMÁS deriva.
  let { t, snap } = settle(s, 0.5, 0.5, 0.11, 'Right', 60, 5);
  assert.deepEqual(snap.homeCenter, { x: 0.5, y: 0.5 });

  let curX = 0.5;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    curX = 0.5 - i * 0.045;
    snap = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
    assert.deepEqual(snap.homeCenter, { x: 0.5, y: 0.5 });
  }
  for (let i = 0; i < 65; i++) {
    t += 30;
    snap = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
    assert.deepEqual(snap.homeCenter, { x: 0.5, y: 0.5 });
    assert.equal(snap.swipe, null);
  }

  s.calibrate();
  assert.deepEqual(s.getSnapshot().homeCenter, { x: 0.5, y: 0.5 });
  s.reset();
  assert.deepEqual(s.getSnapshot().homeCenter, { x: 0.5, y: 0.5 });
});

test('eje horizontal: cruzar derecha -> right, pausar 80/300 ms y volver -> 0 left y re-arma; igual hacia izquierda', () => {
  for (const pauseMs of [80, 300]) {
    const s = createSwipeGestureState();
    let { t, snap } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);
    assert.equal(snap.horizontalArmed, true);
    assert.equal(snap.verticalArmed, true);
    assert.deepEqual(snap.homeCenter, { x: 0.5, y: 0.5 });

    // 1. Cruzar borde derecho del óvalo (rawX baja porque está espejado: cursor.x > 0.655).
    let firedRight = null;
    let curX = 0.5;
    for (let i = 1; i <= 5; i++) {
      t += 30;
      curX = 0.5 - i * 0.045;
      const out = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      if (out.swipe) {
        firedRight = out.swipe;
        assert.equal(out.horizontalArmed, false);
        assert.equal(out.verticalArmed, true);
        assert.equal(out.strokePhase, 'cooldown');
      }
    }
    assert.equal(firedRight, 'right', `debió disparar right (pausa ${pauseMs} ms)`);

    // 2. Pausa en el extremo derecho.
    const pauseFrames = Math.max(2, Math.round(pauseMs / 30));
    for (let i = 0; i < pauseFrames; i++) {
      t += Math.round(pauseMs / pauseFrames);
      const hold = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(hold.swipe, null);
      assert.equal(hold.horizontalArmed, false);
    }

    // 3. Regresar al centro (0.5): 0 'left' y re-arma.
    let returnSnap = null;
    const rightStart = curX;
    for (let i = 1; i <= 4; i++) {
      t += 28;
      curX = rightStart + ((0.5 - rightStart) * i) / 4;
      returnSnap = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(
        returnSnap.swipe,
        null,
        `volver al centro tras pausa ${pauseMs} ms NO debe disparar '${returnSnap.swipe}'`,
      );
    }
    assert.equal(returnSnap.horizontalArmed, true);
    assert.equal(returnSnap.strokePhase, 'armed');

    // 4. Cruzar borde izquierdo del óvalo (rawX sube: cursor.x < 0.345) -> 'left'.
    let firedLeft = null;
    let leftX = 0.5;
    for (let i = 1; i <= 5; i++) {
      t += 30;
      leftX = 0.5 + i * 0.045;
      const out = s.update([hand(leftX, 0.5, 0.11)], [handed('Right', 0.96)], t);
      if (out.swipe) {
        firedLeft = out.swipe;
        assert.equal(out.horizontalArmed, false);
      }
    }
    assert.equal(firedLeft, 'left');

    // 5. Volver al centro desde izquierda -> 0 'right' y re-arma.
    let backFromLeft = null;
    for (let i = 1; i <= 4; i++) {
      t += 28;
      const xStep = leftX + ((0.5 - leftX) * i) / 4;
      backFromLeft = s.update([hand(xStep, 0.5, 0.11)], [handed('Right', 0.96)], t);
      assert.equal(backFromLeft.swipe, null);
    }
    assert.equal(backFromLeft.horizontalArmed, true);
    assert.equal(backFromLeft.strokePhase, 'armed');
  }
});

test('eje vertical: cruzar arriba -> up, volver -> 0 down y re-arma; cruzar abajo -> down, volver -> 0 up', () => {
  const s = createSwipeGestureState();
  let { t } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);

  // 1. Subir sobre el borde superior del óvalo (y < 0.315) -> 'up'.
  let curY = 0.5;
  let firedUp = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    curY = 0.5 - i * 0.05;
    const out = s.update([hand(0.5, curY, 0.11)], [handed('Right', 0.96)], t);
    if (out.swipe) {
      firedUp = out.swipe;
      assert.equal(out.verticalArmed, false);
    }
  }
  assert.equal(firedUp, 'up');

  // 2. Volver dentro del óvalo -> 0 'down' y re-arma.
  const topY = curY;
  let backFromUp = null;
  for (let i = 1; i <= 4; i++) {
    t += 28;
    const yStep = topY + ((0.5 - topY) * i) / 4;
    backFromUp = s.update([hand(0.5, yStep, 0.11)], [handed('Right', 0.96)], t);
    assert.equal(backFromUp.swipe, null, `bajar tras saltar NO debe disparar '${backFromUp.swipe}'`);
  }
  assert.equal(backFromUp.verticalArmed, true);
  assert.equal(backFromUp.strokePhase, 'armed');

  // 3. Bajar bajo el borde inferior del óvalo (y > 0.685) -> 'down'.
  let firedDown = null;
  for (let i = 1; i <= 6; i++) {
    t += 30;
    curY = 0.5 + i * 0.05;
    const out = s.update([hand(0.5, curY, 0.11)], [handed('Right', 0.96)], t);
    if (out.swipe) {
      firedDown = out.swipe;
      assert.equal(out.verticalArmed, false);
    }
  }
  assert.equal(firedDown, 'down');

  // 4. Volver dentro del óvalo -> 0 'up' y re-arma.
  const bottomY = curY;
  let backFromDown = null;
  for (let i = 1; i <= 4; i++) {
    t += 28;
    const yStep = bottomY + ((0.5 - bottomY) * i) / 4;
    backFromDown = s.update([hand(0.5, yStep, 0.11)], [handed('Right', 0.96)], t);
    assert.equal(backFromDown.swipe, null, `subir tras agacharse NO debe disparar '${backFromDown.swipe}'`);
  }
  assert.equal(backFromDown.verticalArmed, true);
  assert.equal(backFromDown.strokePhase, 'armed');
});

test('independencia de ejes: desplazado a la derecha permite cruzar arriba y disparar up al instante', () => {
  const s = createSwipeGestureState();
  let { t } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);

  // 1. Salir a la derecha -> horizontalArmed = false, verticalArmed = true.
  let curX = 0.5;
  let firedRight = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    curX = 0.5 - i * 0.045;
    const out = s.update([hand(curX, 0.5, 0.11)], [handed('Right', 0.96)], t);
    if (out.swipe) {
      firedRight = out.swipe;
      assert.equal(out.horizontalArmed, false);
      assert.equal(out.verticalArmed, true);
      break;
    }
  }
  assert.equal(firedRight, 'right');

  // 2. Sin regresar al centro en X, subir por encima del óvalo -> dispara 'up' al instante.
  let curY = 0.5;
  let firedUp = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    curY = 0.5 - i * 0.05;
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

  // 3. Regresar ambos ejes al centro (0.5, 0.5) -> 0 falsos y re-arma ambos.
  const topY = curY;
  const rightX = curX;
  let backSnap = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const xStep = rightX + ((0.5 - rightX) * i) / 5;
    const yStep = topY + ((0.5 - topY) * i) / 5;
    backSnap = s.update([hand(xStep, yStep, 0.11)], [handed('Right', 0.96)], t);
    assert.equal(backSnap.swipe, null);
  }
  assert.equal(backSnap.horizontalArmed, true);
  assert.equal(backSnap.verticalArmed, true);
  assert.equal(backSnap.strokePhase, 'armed');
});

test('entrada inicial desde fuera del óvalo (y = 0.85 subiendo al centro): 0 falsos de down hasta entrar y salir', () => {
  const s = createSwipeGestureState();
  let t = 0;

  // Mano entra por abajo (y = 0.85) y sube progresivamente hacia el centro (0.5, 0.5).
  const entryYs = [0.85, 0.85, 0.85, 0.80, 0.74, 0.68, 0.62, 0.56, 0.50];
  let lastSnap = null;
  for (const y of entryYs) {
    t += 30;
    lastSnap = s.update([hand(0.5, y, 0.11)], [handed('Right', 0.95)], t);
    assert.equal(lastSnap.swipe, null, `subir la mano al entrar por y=${y} NO debe disparar '${lastSnap.swipe}'`);
    assert.deepEqual(lastSnap.homeCenter, { x: 0.5, y: 0.5 });
  }
  assert.equal(lastSnap.horizontalArmed, true);
  assert.equal(lastSnap.verticalArmed, true);
  assert.equal(lastSnap.strokePhase, 'armed');

  // Una vez dentro del óvalo y armada, bajar a propósito SÍ dispara 'down'.
  let firedDown = null;
  for (let i = 1; i <= 6; i++) {
    t += 30;
    const out = s.update([hand(0.5, 0.5 + i * 0.05, 0.11)], [handed('Right', 0.95)], t);
    if (out.swipe) {
      firedDown = out.swipe;
      break;
    }
  }
  assert.equal(firedDown, 'down');
});

test('mano quieta dentro del óvalo durante 2 s con micro-temblor: 0 falsos disparos y centro intacto', () => {
  const s = createSwipeGestureState();
  let { t, snap } = settle(s, 0.5, 0.5, 0.12, 'Right', 0, 5);

  for (let i = 0; i < 67; i++) {
    t += 30;
    const jx = Math.sin(i * 1.7) * 0.006;
    const jy = Math.cos(i * 2.3) * 0.006;
    snap = s.update([hand(0.5 + jx, 0.5 + jy, 0.12)], [handed('Right', 0.95)], t);
    assert.equal(snap.swipe, null, `falso disparo en reposo frame ${i}`);
    assert.equal(snap.horizontalArmed, true);
    assert.equal(snap.verticalArmed, true);
    assert.deepEqual(snap.homeCenter, { x: 0.5, y: 0.5 });
  }
});

test('jugador lejos (palmSize = 0.036): mantiene radio claro del óvalo, dispara 4 gestos, bloquea 4 intrusos y MAX_PALM_JUMP', () => {
  const farSize = 0.036;
  const metrics = computePalmMetrics(hand(0.5, 0.5, farSize));
  assert.ok(metrics && metrics.size >= MIN_PALM_SIZE);

  // 1. Verifica que el óvalo NO se encoge a un puntito y responde en las 4 direcciones.
  const dirs = {
    right: [-0.20, 0],
    left: [0.20, 0],
    up: [0, -0.23],
    down: [0, 0.23],
  };

  for (const [dir, [dx, dy]] of Object.entries(dirs)) {
    const s = createSwipeGestureState();
    let { t, snap } = settle(s, 0.5, 0.5, farSize, 'Right', 0, 5);
    assert.equal(snap.handDetected, true);
    assert.deepEqual(snap.homeRadius, { x: 0.155, y: 0.185 });

    let fired = null;
    for (let i = 1; i <= 5; i++) {
      t += 30;
      const out = s.update(
        [hand(0.5 + (dx * i) / 5, 0.5 + (dy * i) / 5, farSize)],
        [handed('Right', 0.94)],
        t,
      );
      if (out.swipe) {
        fired = out.swipe;
        break;
      }
    }
    assert.equal(fired, dir, `debió disparar '${dir}' con jugador lejos (palmSize=${farSize})`);
  }

  // 2. Bloqueo estricto a 1 mano lejana ignorando 4 intrusos + reordenamiento de índices.
  const s = createSwipeGestureState();
  let { t } = settle(s, 0.5, 0.5, farSize, 'Right', 0, 5);

  for (let frame = 0; frame < 16; frame++) {
    t += 30;
    const swing = frame % 2 === 0 ? 0.16 : 0.84;
    const vert = frame % 2 === 0 ? 0.2 : 0.8;
    const other1 = hand(swing, 0.28, 0.032);
    const other2 = hand(1 - swing, 0.72, 0.042);
    const other3 = hand(0.2, vert, 0.046);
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

  // 3. Salto imposible (> MAX_PALM_JUMP = 0.18) en la mano del operador no dispara swipe fantasma.
  t += 30;
  const jumpOut = s.update([hand(0.22, 0.5, farSize)], [handed('Right', 0.96)], t);
  assert.equal(jumpOut.swipe, null);
  assert.equal(jumpOut.horizontalArmed, false);
  t += 30;
  const jumpBack = s.update([hand(0.5, 0.5, farSize)], [handed('Right', 0.96)], t);
  assert.equal(jumpBack.swipe, null);
});

test('mano izquierda y mano derecha funcionan idénticamente en las 4 direcciones', () => {
  const directions = {
    right: [-0.22, 0],
    left: [0.22, 0],
    up: [0, -0.24],
    down: [0, 0.24],
  };

  for (const side of ['Left', 'Right']) {
    for (const [dir, [dx, dy]] of Object.entries(directions)) {
      const s = createSwipeGestureState();
      let { t } = settle(s, 0.5, 0.5, 0.12, side, 0, 5);
      let fired = null;
      for (let i = 1; i <= 5; i++) {
        t += 30;
        const out = s.update(
          [hand(0.5 + (dx * i) / 5, 0.5 + (dy * i) / 5, 0.12)],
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

test('presets normal / rapido / ultra cambian el radio del óvalo y su umbral de disparo', () => {
  // Un desplazamiento horizontal de 0.145 NO cruza el óvalo 'normal' (0.19), SÍ cruza 'ultra' (0.12).
  const s = createSwipeGestureState({ speedPreset: 'normal' });
  assert.equal(s.getSpeedPreset(), 'normal');
  assert.deepEqual(s.getSnapshot().homeRadius, { x: 0.19, y: 0.22 });

  let { t } = settle(s, 0.5, 0.5, 0.11, 'Right', 0, 5);
  let firedNormal = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const out = s.update([hand(0.5 - i * 0.029, 0.5, 0.11)], [handed('Right', 0.95)], t);
    assert.deepEqual(out.homeRadius, { x: 0.19, y: 0.22 });
    if (out.swipe) firedNormal = out.swipe;
  }
  assert.equal(firedNormal, null);

  s.setSpeedPreset('rapido');
  assert.equal(s.getSpeedPreset(), 'rapido');
  assert.deepEqual(s.getSnapshot().homeRadius, { x: 0.155, y: 0.185 });

  s.setSpeedPreset('ultra');
  assert.equal(s.getSpeedPreset(), 'ultra');
  assert.deepEqual(s.getSnapshot().homeRadius, { x: 0.12, y: 0.145 });

  s.calibrate();
  assert.equal(s.getSpeedPreset(), 'ultra');
  ({ t } = settle(s, 0.5, 0.5, 0.11, 'Right', t, 5));

  let firedUltra = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const out = s.update([hand(0.5 - i * 0.029, 0.5, 0.11)], [handed('Right', 0.95)], t);
    assert.deepEqual(out.homeRadius, { x: 0.12, y: 0.145 });
    if (out.swipe) {
      firedUltra = out.swipe;
      break;
    }
  }
  assert.equal(firedUltra, 'right');

  // reset() preserva preset activo y radio correspondiente.
  s.reset();
  assert.equal(s.getSpeedPreset(), 'ultra');
  assert.deepEqual(s.getSnapshot().homeRadius, { x: 0.12, y: 0.145 });
});

test('cierre de dedos, entradas inválidas, baja confianza, deduplicación e histéresis de relevo son seguros', () => {
  const s = createSwipeGestureState();
  let { t } = settle(s, 0.5, 0.5, 0.14, 'Right', 0, 5);

  // Cerrar la punta del índice sin mover la palma no dispara swipe.
  for (let i = 1; i <= 4; i++) {
    t += 30;
    const curled = hand(0.5, 0.5, 0.14);
    curled[8] = { x: 0.5, y: 0.5 + i * 0.035, z: 0 };
    assert.equal(s.update([curled], [handed('Right', 0.95)], t).swipe, null);
  }

  // Entradas vacías, NaN/Infinity y baja confianza.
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

  // Histéresis de relevo exige 6 frames consecutivos (>= 1.40x) y gracia 1000 ms.
  const s2 = createSwipeGestureState();
  ({ t } = settle(s2, 0.35, 0.5, 0.1, 'Left', 0, 5));
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const snap = s2.update(
      [hand(0.35, 0.5, 0.1), hand(0.7, 0.5, 0.15)],
      [handed('Left', 0.95), handed('Right', 0.97)],
      t,
    );
    assert.equal(snap.operatorHandIndex, 0);
  }
  t += 30;
  const switched = s2.update(
    [hand(0.35, 0.5, 0.1), hand(0.7, 0.5, 0.15)],
    [handed('Left', 0.95), handed('Right', 0.97)],
    t,
  );
  assert.equal(switched.operatorHandIndex, 1);
  assert.equal(switched.swipe, null);

  // Ventana de gracia (1000 ms) protege bloqueo temporal.
  t += 200;
  const occluded = s2.update([hand(0.2, 0.5, 0.15)], [handed('Left', 0.95)], t);
  assert.equal(occluded.handDetected, false);
  assert.equal(occluded.operatorLocked, true);
  assert.deepEqual(occluded.homeCenter, { x: 0.5, y: 0.5 });

  // calibrate() libera bloqueo y re-engancha de inmediato.
  s2.calibrate();
  assert.equal(s2.getSnapshot().operatorLocked, false);
  t += 30;
  const relocked = s2.update(
    [hand(0.25, 0.5, 0.18), hand(0.51, 0.5, 0.1)],
    [handed('Left', 0.95), handed('Right', 0.95)],
    t,
  );
  assert.equal(relocked.operatorHandIndex, 0);
  assert.equal(relocked.operatorLocked, true);
});
