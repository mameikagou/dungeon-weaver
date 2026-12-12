import { calcPlayerStats } from '../content/boons';
import { skillMoves } from '../content/skills';
import { swordMoves } from '../content/weapons';
import { FIXED_DELTA, FOCUS_LIFETIME, RETURN_SPEED, THRUST_SPEED, type Simulation } from './simulation';

export interface SoftLockInput {
  moveX: number;
  moveZ: number;
  mode: 'attack' | 'skill';
}

export interface SoftLockResult {
  slot: number;
  x: number;
  z: number;
  riposte: boolean;
}

const sectorCos = Math.cos(55 * Math.PI / 180);

function lockReach(sim: Simulation, mode: SoftLockInput['mode']): number {
  if (mode === 'skill') {
    const move = skillMoves[sim.returnTicks ? 'return' : sim.discipline];
    return move.reach + (sim.returnTicks ? RETURN_SPEED * move.active * FIXED_DELTA : 0);
  }
  if (sim.weapon === 'focus') return calcPlayerStats(sim.boonIds).speed * (FOCUS_LIFETIME - 1) * FIXED_DELTA;
  const index = sim.chargeTicks ? 3 : sim.lightMove;
  const move = swordMoves[sim.discipline][index];
  // 突刺和折返在判定结束前还会向前移动。
  return sim.swordReach(index) + (move.motion === 'thrust' ? THRUST_SPEED * move.active * FIXED_DELTA : 0);
}

export function selectSoftLockTarget(sim: Simulation, input: SoftLockInput): SoftLockResult | null {
  const { enemies, player } = sim;
  const { moveX, moveZ, mode } = input;
  const riposte = mode === 'attack' ? sim.getRiposteTarget() : -1;
  if (riposte >= 0) return { slot: riposte, x: enemies.x[riposte], z: enemies.z[riposte], riposte: true };

  const reach = lockReach(sim, mode);
  const movement = Math.hypot(moveX, moveZ);
  let best = -1;
  let priority = -1;
  let nearest = Infinity;
  for (let i = 0; i < enemies.count; i++) {
    const slot = enemies.active[i];
    if (enemies.hp[slot] <= 0 || enemies.state[slot] === 5) continue;
    const x = enemies.x[slot];
    const z = enemies.z[slot];
    const dx = x - player.x[0];
    const dz = z - player.z[0];
    const distance = Math.hypot(dx, dz);
    if (distance > reach + enemies.radius[slot] || !sim.hasLineOfSight(x, z)) continue;
    const aligned = movement > 0.15 && dx * moveX + dz * moveZ >= sectorCos * movement * distance;
    const rank = (enemies.mark[slot] ? 2 : 0) + Number(aligned);
    if (rank < priority || (rank === priority && (distance > nearest || (distance === nearest && slot > best)))) continue;
    best = slot;
    nearest = distance;
    priority = rank;
  }
  return best < 0 ? null : { slot: best, x: enemies.x[best], z: enemies.z[best], riposte: false };
}
