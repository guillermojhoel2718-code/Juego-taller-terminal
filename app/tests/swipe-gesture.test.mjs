import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSwipeGestureState,
  computePalmMetrics,
  SWIPE_SPEED_PRESETS,
  DEFAULT_SPEED_PRESET,
  NUM_HANDS,
  MIN_PALM_SIZE,
  MIN_HANDEDNESS_SCORE,
  DUPLICATE_PALM_DISTANCE,
  OPERATOR_GRACE_MS,
  OPERATOR_SWITCH_CONFIRM_FRAMES,
  REENTRY_SKIP_FRAMES,
  MAX_PALM_JUMP,
} from '../src/swipeGestureState.ts';

function hand(x = 0.5, y = 0.5, size = 0.2) {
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

function fire(dir) {
  const s = createSwipeGestureState({ minDistance: 0.07, minVelocity: 0.25 });
  let t = 0;
  const x = 0.5;
  const y = 0.5;
  s.update([hand(x, y)], [handed('Right', 0.95)], t);
  // Asentar filtro One Euro y pasar la guarda de reentrada.
  for (let i = 0; i < 10; i++) {
    t += 30;
    s.update([hand(x, y)], [handed('Right', 0.95)], t);
  }
  const [dx, dy] = {
    right: [-0.18, 0],
    left: [0.18, 0],
    up: [0, -0.18],
    down: [0, 0.18],
  }[dir];
  let found = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const out = s.update([hand(x + (dx * i) / 5, y + (dy * i) / 5)], [handed('Right', 0.95)], t);
    if (out.swipe) found = out.swipe;
  }
  return found;
}

test('constantes calibradas para multi-persona cumplen especificación', () => {
  assert.equal(NUM_HANDS, 6);
  assert.equal(MIN_PALM_SIZE, 0.068);
  assert.equal(MIN_HANDEDNESS_SCORE, 0.6);
  assert.equal(DUPLICATE_PALM_DISTANCE, 0.08);
  assert.equal(OPERATOR_GRACE_MS, 1000);
  assert.equal(OPERATOR_SWITCH_CONFIRM_FRAMES, 5);
  assert.equal(REENTRY_SKIP_FRAMES, 2);
  assert.equal(MAX_PALM_JUMP, 0.18);
});

test('reconoce impulsos en las cuatro direcciones', () => {
  for (const d of ['up', 'down', 'left', 'right']) {
    assert.equal(fire(d), d);
  }
});

test('anti-rebote bloquea retorno y permite repetición igual tras cooldown', () => {
  const s = createSwipeGestureState({ minDistance: 0.04, minVelocity: 0.1 });
  let t = 0;
  const at = (x) => s.update([hand(x, 0.5)], [], t);
  at(0.5);
  for (let i = 0; i < 8; i++) {
    t += 30;
    at(0.5);
  }
  let out;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    out = at(0.5 - i * 0.03);
    if (out.swipe) break;
  }
  assert.equal(out.swipe, 'right');

  // Movimiento de retorno inmediato no debe disparar la dirección opuesta.
  for (let i = 1; i <= 5; i++) {
    t += 30;
    assert.notEqual(at(0.35 + i * 0.03).swipe, 'left');
  }

  // Repetición de la misma dirección tras cooldown sí debe dispararse.
  for (let i = 0; i < 14; i++) {
    t += 30;
    at(0.5);
  }
  let seen = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const q = at(0.5 - i * 0.03);
    if (q.swipe) seen = q.swipe;
  }
  assert.equal(seen, 'right');
});

test('diagonal ambiguo, cierre de dedos, entradas inválidas, baja confianza y reset son seguros', () => {
  const s = createSwipeGestureState();
  let t = 0;
  s.update([hand()], [], t);
  for (let i = 0; i < 5; i++) {
    t += 30;
    s.update([hand()], [], t);
  }

  // Diagonal ambiguo no dispara swipe.
  let out;
  for (let i = 1; i < 7; i++) {
    t += 30;
    out = s.update([hand(0.5 + i * 0.015, 0.5 + i * 0.015)], [], t);
  }
  assert.equal(out.swipe, null);

  // Cerrar la punta del índice ligeramente sin mover la palma no genera swipe falso.
  for (let i = 1; i <= 4; i++) {
    t += 30;
    const curled = hand(0.5, 0.5, 0.2);
    curled[8] = { x: 0.5, y: 0.5 + i * 0.035, z: 0 };
    assert.equal(s.update([curled], [], t).swipe, null);
  }

  // Mano vacía y landmarks con NaN/Infinity son descartados con seguridad.
  t += 30;
  assert.equal(s.update([], [], t).handDetected, false);
  t += 1100;
  assert.equal(s.update([[{ x: NaN, y: Infinity }]], [], t).swipe, null);

  // Confianza de handedness por debajo de MIN_HANDEDNESS_SCORE es descartada.
  t += 30;
  const lowConf = s.update([hand(0.5, 0.5, 0.22)], [handed('Right', 0.42)], t);
  assert.equal(lowConf.handDetected, false);
  assert.equal(lowConf.operatorHandIndex, -1);

  s.reset();
  assert.equal(s.getSnapshot().operatorHandIndex, -1);
  assert.equal(s.getSnapshot().operatorLocked, false);
});

test('selecciona mano válida cercana e ignora manos pequeñas al fondo', () => {
  const m = computePalmMetrics(hand());
  assert.ok(m && m.size >= MIN_PALM_SIZE);
  const s = createSwipeGestureState();
  const result = s.update([hand(0.5, 0.5, 0.2), hand(0.1, 0.1, 0.04)], [], 100);
  assert.equal(result.operatorHandIndex, 0);
  assert.equal(result.ignoredHandsCount, 1);
  assert.equal(result.operatorLocked, true);
});

test('mantiene bloqueo ante reordenamiento de índices de MediaPipe y dispara swipe correctamente', () => {
  const s = createSwipeGestureState({ minDistance: 0.08, minVelocity: 0.3 });
  let t = 0;

  // Operador inicia en índice 0.
  for (let i = 0; i < 8; i++) {
    t += 30;
    const snap = s.update([hand(0.5, 0.5, 0.22)], [handed('Right', 0.96)], t);
    assert.equal(snap.operatorHandIndex, 0);
    assert.equal(snap.operatorLocked, true);
  }

  // Entran 3 personas adicionales y MediaPipe mueve al operador del índice 0 al índice 3 mientras hace swipe a la derecha.
  let fired = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const opX = 0.5 - i * 0.036; // Movimiento a la derecha en coordenadas espejadas.
    const landmarks = [
      hand(0.15, 0.25, 0.09), // índice 0: otra persona
      hand(0.85, 0.25, 0.11), // índice 1: otra persona
      hand(0.22, 0.78, 0.05), // índice 2: transeúnte lejano
      hand(opX, 0.5, 0.22), // índice 3: operador reordenado
    ];
    const hands = [
      handed('Left', 0.91),
      handed('Right', 0.88),
      handed('Left', 0.85),
      handed('Right', 0.96),
    ];
    const snap = s.update(landmarks, hands, t);
    assert.equal(snap.operatorHandIndex, 3);
    assert.equal(snap.operatorLocked, true);
    assert.equal(snap.ignoredHandsCount, 3);
    if (snap.swipe) fired = snap.swipe;
  }

  assert.equal(fired, 'right');
});

test('multitud: 4 manos al fondo moviéndose agresivamente no roban control ni generan swipes falsos', () => {
  const s = createSwipeGestureState();
  let t = 0;

  // Bloquea al operador en primer plano (quieto en el centro).
  for (let i = 0; i < 6; i++) {
    t += 30;
    const snap = s.update([hand(0.5, 0.5, 0.22)], [handed('Right', 0.96)], t);
    assert.equal(snap.swipe, null);
  }

  // 4 manos adicionales agitándose agresivamente en distintos órdenes del arreglo durante 20 frames.
  for (let frame = 0; frame < 20; frame++) {
    t += 30;
    const swing = frame % 2 === 0 ? 0.18 : 0.82;
    const vert = frame % 2 === 0 ? 0.2 : 0.8;
    const bg1 = hand(swing, 0.3, 0.05); // fondo lejano (< MIN_PALM_SIZE)
    const bg2 = hand(1 - swing, 0.7, 0.06); // fondo lejano (< MIN_PALM_SIZE)
    const bg3 = hand(0.2, vert, 0.11); // persona intermedia agitándose
    const bg4 = hand(0.82, 1 - vert, 0.14); // otra persona agitándose (< 1.35x del operador)
    const op = hand(0.5, 0.5, 0.22); // operador quieto

    // Rotar la posición del operador dentro del array para simular reordenamientos de MediaPipe.
    const landmarks =
      frame % 2 === 0 ? [bg1, bg2, op, bg3, bg4] : [bg3, bg4, bg1, bg2, op];
    const expectedIdx = frame % 2 === 0 ? 2 : 4;
    const hands =
      frame % 2 === 0
        ? [handed('Left', 0.9), handed('Right', 0.85), handed('Right', 0.96), handed('Left', 0.92), handed('Right', 0.89)]
        : [handed('Left', 0.92), handed('Right', 0.89), handed('Left', 0.9), handed('Right', 0.85), handed('Right', 0.96)];

    const snap = s.update(landmarks, hands, t);
    assert.equal(snap.handDetected, true);
    assert.equal(snap.operatorHandIndex, expectedIdx);
    assert.equal(snap.operatorLocked, true);
    assert.equal(snap.swipe, null);
    assert.ok(snap.ignoredHandsCount >= 3, `esperaba >=3 manos ignoradas, obtuvo ${snap.ignoredHandsCount}`);
    assert.equal(snap.ignoredHandsCount, 4);
  }
});

test('deduplica palmas duplicadas a distancia menor a DUPLICATE_PALM_DISTANCE', () => {
  const s = createSwipeGestureState();
  // Índice 0 tiene menor score/tamaño, índice 1 es la misma mano a distancia 0.032 con mayor score/palma.
  const dupWeak = hand(0.5, 0.5, 0.18);
  const realStrong = hand(0.525, 0.52, 0.21);
  const snap = s.update(
    [dupWeak, realStrong],
    [handed('Left', 0.7), handed('Right', 0.96)],
    100,
  );
  assert.equal(snap.handDetected, true);
  assert.equal(snap.operatorHandIndex, 1);
  assert.equal(snap.ignoredHandsCount, 0);
});

test('transeúnte cruzando frente a la cámara (salto > MAX_PALM_JUMP) no dispara swipe fantasma', () => {
  const s = createSwipeGestureState({ minDistance: 0.08, minVelocity: 0.25 });
  let t = 0;

  for (let i = 0; i < 8; i++) {
    t += 30;
    s.update([hand(0.5, 0.5, 0.2)], [handed('Right', 0.95)], t);
  }

  // Salto súbito de 0.24 (> MAX_PALM_JUMP = 0.18, dentro de OPERATOR_MATCH_MAX_DIST = 0.30).
  t += 30;
  const jumpOut = s.update([hand(0.26, 0.5, 0.2)], [handed('Right', 0.95)], t);
  assert.equal(jumpOut.swipe, null);

  // Regreso súbito al frame siguiente (otro salto de 0.24 > 0.18).
  t += 30;
  const jumpBack = s.update([hand(0.5, 0.5, 0.2)], [handed('Right', 0.95)], t);
  assert.equal(jumpBack.swipe, null);

  // Después del reinicio de ventana, un swipe genuino vuelve a funcionar sin problema.
  let fired = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const out = s.update([hand(0.5, 0.5 - i * 0.036, 0.2)], [handed('Right', 0.95)], t);
    if (out.swipe) fired = out.swipe;
  }
  assert.equal(fired, 'up');
});

test('histéresis de relevo exige 5 frames consecutivos y aplica guarda de reentrada sin swipe falso', () => {
  const s = createSwipeGestureState({ minDistance: 0.07, minVelocity: 0.25 });
  let t = 0;

  // Operador original (tamaño 0.14).
  for (let i = 0; i < 6; i++) {
    t += 30;
    const snap = s.update([hand(0.3, 0.5, 0.14)], [handed('Left', 0.95)], t);
    assert.equal(snap.operatorHandIndex, 0);
  }

  // Intruso más grande (0.22 >= 0.14 * 1.35) aparece solo 4 frames: NO debe robar control.
  for (let i = 1; i <= 4; i++) {
    t += 30;
    const snap = s.update(
      [hand(0.3, 0.5, 0.14), hand(0.7, 0.5, 0.22)],
      [handed('Left', 0.95), handed('Right', 0.97)],
      t,
    );
    assert.equal(snap.operatorHandIndex, 0);
    assert.equal(snap.ignoredHandsCount, 1);
    assert.equal(snap.swipe, null);
  }

  // Intruso se retira un frame: se reinicia el contador de histéresis.
  t += 30;
  assert.equal(s.update([hand(0.3, 0.5, 0.14)], [handed('Left', 0.95)], t).operatorHandIndex, 0);

  // Ahora una persona más cercana permanece 5 frames consecutivos -> toma el control en el 5.º frame.
  for (let i = 1; i <= 4; i++) {
    t += 30;
    const snap = s.update(
      [hand(0.3, 0.5, 0.14), hand(0.7, 0.5, 0.22)],
      [handed('Left', 0.95), handed('Right', 0.97)],
      t,
    );
    assert.equal(snap.operatorHandIndex, 0);
    assert.equal(snap.swipe, null);
  }

  // Frame 5: relevo efectivo con swipe = null.
  t += 30;
  const switched = s.update(
    [hand(0.3, 0.5, 0.14), hand(0.66, 0.5, 0.22)],
    [handed('Left', 0.95), handed('Right', 0.97)],
    t,
  );
  assert.equal(switched.operatorHandIndex, 1);
  assert.equal(switched.swipe, null);

  // Guarda de reentrada (REENTRY_SKIP_FRAMES = 2): incluso moviendo rápido no dispara swipe falso.
  for (let skip = 1; skip <= REENTRY_SKIP_FRAMES; skip++) {
    t += 30;
    const reentrySnap = s.update(
      [hand(0.3, 0.5, 0.14), hand(0.66 - skip * 0.07, 0.5, 0.22)],
      [handed('Left', 0.95), handed('Right', 0.97)],
      t,
    );
    assert.equal(reentrySnap.operatorHandIndex, 1);
    assert.equal(reentrySnap.swipe, null);
  }

  // Tras completar la guarda de reentrada, el nuevo operador controla normalmente.
  let fired = null;
  for (let i = 1; i <= 5; i++) {
    t += 30;
    const snap = s.update(
      [hand(0.3, 0.5, 0.14), hand(0.52, 0.5 + i * 0.036, 0.22)],
      [handed('Left', 0.95), handed('Right', 0.97)],
      t,
    );
    assert.equal(snap.operatorHandIndex, 1);
    if (snap.swipe) fired = snap.swipe;
  }
  assert.equal(fired, 'down');
});

test('gracia protege bloqueo temporal, desempate favorece el centro y calibrate libera al operador', () => {
  const s = createSwipeGestureState();
  let t = 0;
  s.update([hand(0.25, 0.5, 0.2)], [handed('Left', 0.95)], t);

  // Operador desaparece 200 ms (< OPERATOR_GRACE_MS) mientras otra persona pasa en otro lado.
  t += 200;
  const occluded = s.update([hand(0.8, 0.5, 0.2)], [handed('Right', 0.95)], t);
  assert.equal(occluded.handDetected, false);
  assert.equal(occluded.operatorLocked, true);
  assert.equal(occluded.ignoredHandsCount, 1);

  // Tras expirar la gracia (> 1000 ms), desempate por tamaño similar elige la mano más cercana al centro horizontal.
  t += 1100;
  const tieBreak = s.update(
    [hand(0.15, 0.5, 0.2), hand(0.51, 0.5, 0.2)],
    [handed('Left', 0.95), handed('Right', 0.95)],
    t,
  );
  assert.equal(tieBreak.operatorHandIndex, 1);
  assert.equal(tieBreak.ignoredHandsCount, 1);

  // calibrate() libera inmediatamente el bloqueo para enganchar la mano más grande al frente.
  s.calibrate();
  assert.equal(s.getSnapshot().operatorLocked, false);
  t += 30;
  const relocked = s.update(
    [hand(0.25, 0.5, 0.25), hand(0.51, 0.5, 0.16)],
    [handed('Left', 0.95), handed('Right', 0.95)],
    t,
  );
  assert.equal(relocked.operatorHandIndex, 0);
  assert.equal(relocked.operatorLocked, true);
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
      let t = 0;
      for (let i = 0; i < 6; i++) {
        t += 30;
        s.update([hand(0.5, 0.5, 0.2)], [handed(side, 0.95)], t);
      }
      let fired = null;
      for (let i = 1; i <= 4; i++) {
        t += 30;
        const out = s.update(
          [hand(0.5 + (dx * i) / 4, 0.5 + (dy * i) / 4, 0.2)],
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

test('fin de trazo por reposo (~70 ms) re-arma de inmediato y permite saltar tras cambiar de carril sin residuos', () => {
  const s = createSwipeGestureState(); // preset default 'rapido' (restConfirmMs: 65)
  let t = 0;
  let curX = 0.5;
  let curY = 0.5;

  // Estabilizar operador
  for (let i = 0; i < 6; i++) {
    t += 30;
    s.update([hand(curX, curY, 0.2)], [handed('Right', 0.96)], t);
  }

  // 1. Swipe hacia la derecha
  let rightFireTime = null;
  for (let i = 1; i <= 4; i++) {
    t += 30;
    curX = 0.5 - i * 0.032;
    const out = s.update([hand(curX, curY, 0.2)], [handed('Right', 0.96)], t);
    if (out.swipe === 'right') {
      rightFireTime = t;
      assert.equal(out.inCooldown, true);
      assert.equal(out.armed, false);
      assert.equal(out.strokePhase, 'cooldown');
      break;
    }
  }
  assert.notEqual(rightFireTime, null, 'debió disparar swipe right');

  // 2. Pausa corta de ~70 ms quieto (2 frames de 35 ms) -> cierra trazo y re-arma
  t += 35;
  s.update([hand(curX, curY, 0.2)], [handed('Right', 0.96)], t);
  t += 35;
  const rested = s.update([hand(curX, curY, 0.2)], [handed('Right', 0.96)], t);
  assert.equal(rested.swipe, null);
  assert.equal(rested.armed, true);
  assert.equal(rested.inCooldown, false);
  assert.equal(rested.strokePhase, 'armed');

  // 3. Impulso inmediato hacia arriba (salto) -> detectado limpiamente como gesto nuevo
  let jumped = null;
  for (let i = 1; i <= 4; i++) {
    t += 30;
    curY = 0.5 - i * 0.032;
    const out = s.update([hand(curX, curY, 0.2)], [handed('Right', 0.96)], t);
    if (out.swipe) {
      jumped = out.swipe;
      break;
    }
  }
  assert.equal(jumped, 'up');

  // 4. Otra pausa corta (~70 ms) libera incluso la dirección opuesta ('down')
  t += 35;
  s.update([hand(curX, curY, 0.2)], [handed('Right', 0.96)], t);
  t += 35;
  const restedAgain = s.update([hand(curX, curY, 0.2)], [handed('Right', 0.96)], t);
  assert.equal(restedAgain.armed, true);

  let ducked = null;
  for (let i = 1; i <= 4; i++) {
    t += 30;
    curY += 0.032;
    const out = s.update([hand(curX, curY, 0.2)], [handed('Right', 0.96)], t);
    if (out.swipe) {
      ducked = out.swipe;
      break;
    }
  }
  assert.equal(ducked, 'down');
});

test('encadenamiento rápido entre ejes distintos (right -> up en ~110 ms) dispara sin bloqueo largo', () => {
  const s = createSwipeGestureState(); // 'rapido': crossAxisCooldownMs = 95, sameAxisCooldownMs = 170
  let t = 0;
  let curX = 0.5;
  let curY = 0.5;

  for (let i = 0; i < 6; i++) {
    t += 30;
    s.update([hand(curX, curY, 0.2)], [handed('Left', 0.95)], t);
  }

  let tRight = null;
  for (let i = 1; i <= 4; i++) {
    t += 30;
    curX = 0.5 - i * 0.035;
    const out = s.update([hand(curX, curY, 0.2)], [handed('Left', 0.95)], t);
    if (out.swipe === 'right') {
      tRight = t;
      break;
    }
  }
  assert.notEqual(tRight, null);

  // Sin pausa de reposo, encadena inmediatamente hacia arriba en ~110 ms (< sameAxisCooldownMs 170 ms)
  let tUp = null;
  const stepMs = [28, 28, 28, 26]; // total = 110 ms
  for (const dt of stepMs) {
    t += dt;
    curY -= 0.032;
    const out = s.update([hand(curX, curY, 0.2)], [handed('Left', 0.95)], t);
    if (out.swipe === 'up') {
      tUp = t;
      break;
    }
  }
  assert.notEqual(tUp, null, 'debió disparar up encadenado en ~110 ms');
  assert.ok(tUp - tRight <= 115, `esperaba <= 115 ms entre right y up, obtuvo ${tUp - tRight} ms`);
  assert.ok(tUp - tRight >= SWIPE_SPEED_PRESETS.rapido.crossAxisCooldownMs);
});

test('mano quieta > 1 s con micro-temblor produce 0 falsos disparos y permanece armada', () => {
  const s = createSwipeGestureState();
  let t = 0;

  // Estabilizar operador
  for (let i = 0; i < 5; i++) {
    t += 30;
    s.update([hand(0.5, 0.5, 0.2)], [handed('Right', 0.95)], t);
  }

  // 45 frames (~1.35 s) de mano quieta con micro-temblor continuo
  let lastSnap = null;
  for (let i = 0; i < 45; i++) {
    t += 30;
    const jx = Math.sin(i * 1.7) * 0.004;
    const jy = Math.cos(i * 2.3) * 0.004;
    const snap = s.update([hand(0.5 + jx, 0.5 + jy, 0.2)], [handed('Right', 0.95)], t);
    assert.equal(snap.swipe, null, `falso disparo en frame ${i}`);
    lastSnap = snap;
  }

  assert.ok(lastSnap);
  assert.equal(lastSnap.handDetected, true);
  assert.equal(lastSnap.armed, true);
  assert.equal(lastSnap.strokePhase, 'armed');
  assert.equal(lastSnap.inCooldown, false);
});

test('cambio dinámico de preset (normal / rapido / ultra) actualiza sensibilidad y se preserva tras reset', () => {
  assert.equal(DEFAULT_SPEED_PRESET, 'rapido');
  assert.equal(SWIPE_SPEED_PRESETS.normal.minDistance, 0.088);
  assert.equal(SWIPE_SPEED_PRESETS.rapido.minDistance, 0.068);
  assert.equal(SWIPE_SPEED_PRESETS.ultra.minDistance, 0.052);

  const s = createSwipeGestureState();
  assert.equal(s.getSpeedPreset(), 'rapido');

  // Un impulso corto (~0.075 crudo, ~0.064 filtrado) NO debe disparar en 'normal' (minDistance = 0.088)
  s.setSpeedPreset('normal');
  assert.equal(s.getSpeedPreset(), 'normal');
  let t = 0;
  for (let i = 0; i < 6; i++) {
    t += 30;
    s.update([hand(0.5, 0.5, 0.2)], [handed('Right', 0.95)], t);
  }
  let firedNormal = null;
  for (let i = 1; i <= 3; i++) {
    t += 30;
    const out = s.update([hand(0.5 - i * 0.025, 0.5, 0.2)], [handed('Right', 0.95)], t);
    if (out.swipe) firedNormal = out.swipe;
  }
  assert.equal(firedNormal, null);

  // Al cambiar dinámicamente a 'ultra' (minDistance = 0.052), ese mismo impulso corto SÍ dispara
  s.setSpeedPreset('ultra');
  assert.equal(s.getSpeedPreset(), 'ultra');
  let curX = 0.425;
  for (let i = 0; i < 4; i++) {
    t += 30;
    s.update([hand(curX, 0.5, 0.2)], [handed('Right', 0.95)], t);
  }
  let firedUltra = null;
  for (let i = 1; i <= 3; i++) {
    t += 30;
    const out = s.update([hand(curX - i * 0.025, 0.5, 0.2)], [handed('Right', 0.95)], t);
    if (out.swipe) firedUltra = out.swipe;
  }
  assert.equal(firedUltra, 'right');

  // reset() y calibrate() preservan el preset activo
  s.reset();
  assert.equal(s.getSpeedPreset(), 'ultra');
  s.calibrate();
  assert.equal(s.getSpeedPreset(), 'ultra');
});
