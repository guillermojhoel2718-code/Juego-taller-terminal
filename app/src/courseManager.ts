import * as THREE from 'three';
import type { LoadedModels } from './modelLoader';
import type { ObstacleKind } from './types';
import { LANE_OFFSETS, LAP_LENGTH, TRACK_RADIUS, trackToWorld } from './plazaWorld';

export interface ObstacleEntity {
  id: number;
  kind: ObstacleKind;
  lane: number; // -1, 0, 1
  laneOffset: number;
  theta: number; // unwrapped angle in radians along circular track
  mesh: THREE.Object3D;
  resolved: boolean;
  warmupTip?: string;
}

export interface TokenEntity {
  id: number;
  lane: number;
  laneOffset: number;
  theta: number;
  y: number;
  mesh: THREE.Object3D;
  collected: boolean;
  phaseOffset: number;
}

export const WARMUP_END_DIST = 88;
export const OVERTIME_START_DIST = LAP_LENGTH; // Lap 2+ enters endless accelerating overtime

export class CourseManager {
  public readonly group = new THREE.Group();
  public obstacles: ObstacleEntity[] = [];
  public tokens: TokenEntity[] = [];

  private models: LoadedModels;
  private nextId = 1;
  private nextSpawnTheta = 0;
  private patternIndex = 0;

  constructor(scene: THREE.Scene, models: LoadedModels) {
    this.models = models;
    scene.add(this.group);
  }

  public reset(skipWarmup: boolean): void {
    for (const o of this.obstacles) this.group.remove(o.mesh);
    for (const t of this.tokens) this.group.remove(t.mesh);
    this.obstacles = [];
    this.tokens = [];
    this.patternIndex = 0;

    if (skipWarmup) {
      this.nextSpawnTheta = 24 / TRACK_RADIUS;
      this.ensureSpawned(0, true);
    } else {
      this.spawnWarmupSequence();
      this.nextSpawnTheta = 96 / TRACK_RADIUS;
      this.ensureSpawned(0, false);
    }
  }

  private metersToTheta(meters: number): number {
    return meters / TRACK_RADIUS;
  }

  private spawnWarmupSequence(): void {
    // Bienvenida limpia con fichas doradas para tomar ritmo antes del primer gesto
    for (let i = 0; i < 4; i++) {
      this.spawnToken(0, 1.05, this.metersToTheta(10 + i * 3.2));
    }

    // Fila 1 (28 m): salto limpio en carril central con arco de fichas y laterales despejados
    this.spawnObstacle('bench', 0, this.metersToTheta(28), '¡Swipe ARRIBA (↑) con la mano o pulsa ESPACIO / ↑ para SALTAR la banca!');
    this.spawnToken(0, 1.45, this.metersToTheta(26));
    this.spawnToken(0, 2.05, this.metersToTheta(28));
    this.spawnToken(0, 1.45, this.metersToTheta(30));

    // Fila 2 (52 m): pérgola limpia en carril central para probar agacharse con calma
    this.spawnObstacle('pergola', 0, this.metersToTheta(52), '¡Swipe ABAJO (↓) con la mano o pulsa ↓ / S para AGACHARTE bajo la pérgola!');
    this.spawnToken(0, 0.55, this.metersToTheta(50));
    this.spawnToken(0, 0.55, this.metersToTheta(52));
    this.spawnToken(0, 0.55, this.metersToTheta(54));

    // Fila 3 (76 m): cambio de carril cómodo guiado con fichas hacia el carril derecho abierto
    this.spawnObstacle('bollard', 0, this.metersToTheta(76), '¡Swipe IZQUIERDA / DERECHA (← / →) o usa ← / → / A / D para cambiar de carril!');
    this.spawnObstacle('tree', -1, this.metersToTheta(76));
    for (let i = 0; i < 3; i++) {
      this.spawnToken(1, 1.05, this.metersToTheta(73 + i * 3.0));
    }
  }

  public ensureSpawned(playerTheta: number, skipWarmup: boolean): void {
    const horizonTheta = playerTheta + 145 / TRACK_RADIUS;
    while (this.nextSpawnTheta < horizonTheta) {
      const dist = this.nextSpawnTheta * TRACK_RADIUS + (skipWarmup ? WARMUP_END_DIST : 0);
      this.spawnNextRow(dist);
    }
  }

  private spawnNextRow(dist: number): void {
    const lapIdx = Math.floor(dist / LAP_LENGTH);
    const theta = this.nextSpawnTheta;
    this.patternIndex++;

    const sector = Math.floor(dist / (LAP_LENGTH / 3)) % 3;

    // Recorrido fluido y respirable: Vuelta 1 de 21.0 m -> 17.5 m; Vueltas 2+ de 17.5 m -> mín. 14.2 m
    const spacingMeters =
      lapIdx === 0
        ? Math.max(17.5, 21.0 - (dist / LAP_LENGTH) * 3.5)
        : Math.max(14.2, 17.5 - lapIdx * 0.75);

    const lanes = [-1, 0, 1];
    const seed = Math.abs(Math.sin(this.patternIndex * 12.9898 + dist * 0.07) * 43758.5453);
    const r = seed - Math.floor(seed);

    if (r < 0.26) {
      // 26%: 1 solo obstáculo de salto guiado por arco de fichas (2 carriles totalmente abiertos)
      const focusLane = lanes[this.patternIndex % 3];
      const jumpKind: ObstacleKind = (this.patternIndex + sector) % 2 === 0 ? 'bench' : 'barrier';
      this.spawnObstacle(jumpKind, focusLane, theta);
      this.spawnToken(focusLane, 1.5, theta - this.metersToTheta(2.2));
      this.spawnToken(focusLane, 2.08, theta);
      this.spawnToken(focusLane, 1.5, theta + this.metersToTheta(2.2));
    } else if (r < 0.48) {
      // 22%: 1 sola pérgola para agacharse bien guiada con fichas bajas (2 carriles abiertos)
      const focusLane = lanes[(this.patternIndex + 1) % 3];
      this.spawnObstacle('pergola', focusLane, theta);
      this.spawnToken(focusLane, 0.55, theta - this.metersToTheta(2.2));
      this.spawnToken(focusLane, 0.55, theta);
      this.spawnToken(focusLane, 0.55, theta + this.metersToTheta(2.2));
    } else if (r < 0.66) {
      // 18%: 2 bloqueadores dejando 1 carril abierto señalizado con 3 fichas doradas
      const openLane = lanes[(this.patternIndex + 2) % 3];
      let first = true;
      for (const l of lanes) {
        if (l === openLane) {
          for (let i = -1; i <= 1; i++) {
            this.spawnToken(l, 1.05, theta + this.metersToTheta(i * 2.8));
          }
        } else {
          this.spawnObstacle(first ? 'bollard' : 'tree', l, theta);
          first = false;
        }
      }
    } else if (r < 0.78) {
      // 12%: 1 bloqueador + 1 obstáculo superable (salto o pérgola) + 1 carril libre
      const openLane = lanes[this.patternIndex % 3];
      const actionLane = lanes[(this.patternIndex + 1) % 3];
      const blockLane = lanes[(this.patternIndex + 2) % 3];

      const blocker: ObstacleKind = this.patternIndex % 2 === 0 ? 'bollard' : 'tree';
      const actionKind: ObstacleKind = sector === 1 ? 'pergola' : (this.patternIndex % 2 === 0 ? 'bench' : 'barrier');
      this.spawnObstacle(blocker, blockLane, theta);
      this.spawnObstacle(actionKind, actionLane, theta);
      this.spawnToken(actionLane, actionKind === 'pergola' ? 0.55 : 2.04, theta);
      this.spawnToken(openLane, 1.05, theta);
    } else {
      // 22%: fila completa limpia de 3 carriles (salto completo o pérgola completa) para variedad sin agobiar
      const isDuckRow = this.patternIndex % 2 === 0;
      const tokenLane = lanes[this.patternIndex % 3];
      if (isDuckRow) {
        for (const l of lanes) {
          this.spawnObstacle('pergola', l, theta);
        }
        this.spawnToken(tokenLane, 0.55, theta - this.metersToTheta(2.0));
        this.spawnToken(tokenLane, 0.55, theta);
        this.spawnToken(tokenLane, 0.55, theta + this.metersToTheta(2.0));
      } else {
        for (const l of lanes) {
          const kind: ObstacleKind = (l + this.patternIndex) % 2 === 0 ? 'bench' : 'barrier';
          this.spawnObstacle(kind, l, theta);
        }
        this.spawnToken(tokenLane, 1.5, theta - this.metersToTheta(2.0));
        this.spawnToken(tokenLane, 2.08, theta);
        this.spawnToken(tokenLane, 1.5, theta + this.metersToTheta(2.0));
      }
    }

    this.nextSpawnTheta += this.metersToTheta(spacingMeters);
  }

  private spawnObstacle(kind: ObstacleKind, lane: number, theta: number, warmupTip?: string): void {
    const template = this.models[kind];
    const mesh = template.clone();
    const laneOffset = LANE_OFFSETS[lane + 1];
    trackToWorld(theta, laneOffset, 0, mesh.position);
    mesh.rotation.y = theta;
    this.group.add(mesh);

    this.obstacles.push({
      id: this.nextId++,
      kind,
      lane,
      laneOffset,
      theta,
      mesh,
      resolved: false,
      warmupTip,
    });
  }

  private spawnToken(lane: number, y: number, theta: number): void {
    const mesh = this.models.token.clone();
    const laneOffset = LANE_OFFSETS[lane + 1];
    trackToWorld(theta, laneOffset, y, mesh.position);
    this.group.add(mesh);

    this.tokens.push({
      id: this.nextId++,
      lane,
      laneOffset,
      theta,
      y,
      mesh,
      collected: false,
      phaseOffset: (this.nextId * 0.7) % (Math.PI * 2),
    });
  }

  public update(playerTheta: number, time: number, dt: number): void {
    const pruneBeforeTheta = playerTheta - 20 / TRACK_RADIUS;

    for (let i = this.tokens.length - 1; i >= 0; i--) {
      const t = this.tokens[i];
      if (t.collected || t.theta < pruneBeforeTheta) {
        this.group.remove(t.mesh);
        this.tokens.splice(i, 1);
        continue;
      }
      t.mesh.rotation.y += 2.6 * dt;
      t.mesh.position.y = t.y + Math.sin(time * 4.2 + t.phaseOffset) * 0.14;
    }

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      if (o.theta < pruneBeforeTheta) {
        this.group.remove(o.mesh);
        this.obstacles.splice(i, 1);
      }
    }
  }
}
