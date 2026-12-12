import { skillMoves, type SkillAction } from '../content/skills';
import { ROLL_TICKS } from '../content/weapons';
import { RIPOSTE_TICKS, type Simulation } from '../engine/simulation';

const run = [1, 2, 3, 4, 5, 2, 3, 4];
// 地面上的挥击方向固定，朝左时身体的高低起势要跟着反过来。
// 每段依次是前摇、生效、后摇。重复的姿势用于蓄势或压住落点。
const slash = [[8, 9], [14, 10, 11], [11, 12, 20, 0]];
const backhand = [[20, 12, 13], [12, 14, 10, 16], [16, 8, 0]];
const right = [
  slash, backhand,
  [[8, 16, 17, 17], [16, 10, 18, 19], [19, 19, 23, 12, 20, 0]],
  [[21, 9, 16], [15, 10, 22, 18, 11], [11, 19, 23, 23, 12, 20, 0]],
];
const left = [
  backhand, slash,
  [[8, 20, 12, 13], [12, 14, 10, 16], [16, 15, 16, 8, 0]],
  [[21, 20, 12, 13], [12, 14, 22, 10, 16], [16, 15, 16, 8, 20, 0]],
];

const thrust = [[20, 13, 6], [22, 7, 7], [7, 6, 20, 0]];
const sweep = [[20, 8, 16], [15, 14, 22, 10, 11], [11, 12, 13, 20, 0]];
const flick = [[20, 6], [10, 22, 11], [12, 20]];
const hook = [[12, 13], [14, 22, 16], [16, 8]];
const retreat = [[8, 9], [14, 22, 11], [11, 12, 13, 20, 0]];

const skillPoses = {
  frost: [[8, 16, 17, 17, 15], [18, 19, 19, 23], [23, 12, 20, 0]],
  dragon: [[20, 21, 9, 14], [22, 7, 22, 22], [7, 6, 20, 0]],
  fang: [[8, 9, 16], [10, 22, 18, 11], [12, 13, 13, 20]],
  return: [[12, 13], [6, 7, 22, 10, 16], [15, 16, 8, 0]],
};

// 倒立只经过一帧，背部着地后放慢起身。
const roll = [28, 28, 29, 29, 30, 30, 31, 32, 32, 32, 33, 33, 34, 34, 34, 35, 35, 35];

export function rollFrame(remaining: number) {
  return roll[ROLL_TICKS - 1 - remaining];
}

export function skillFrame(kind: SkillAction['kind'], age: number) {
  const { startup, active, recovery } = skillMoves[kind];
  const [windup, strike, settle] = skillPoses[kind];
  const frame = age - startup;
  if (frame < 0) return windup[Math.floor(age * windup.length / startup)];
  if (frame < active) return strike[Math.floor(frame * strike.length / active)];
  return settle[Math.floor((frame - active) * settle.length / recovery)];
}

export function heroFrame(game: Simulation, flip: boolean) {
  const { swing, riposteTicks, staggerTicks, chargeTicks, player } = game;
  if (staggerTicks) {
    if (staggerTicks > 25) return 24;
    if (staggerTicks > 20) return 25;
    return staggerTicks > 6 ? 26 : 27;
  }
  if (riposteTicks) {
    const untilHit = riposteTicks - RIPOSTE_TICKS / 2;
    if (untilHit > 16) return 8;
    if (untilHit > 5) return 6;
    if (untilHit > 0) return 14;
    if (untilHit > -9) return 7;
    if (untilHit > -16) return 14;
    return 8;
  }
  if (game.skill) return skillFrame(game.skill.kind, game.skill.age);
  if (swing) {
    const { startup, active, recovery, move } = swing;
    let poses = (flip ? left : right)[move];
    if (swing.motion === 'thrust') poses = thrust;
    if (game.discipline === 'dragon' && move === 2) poses = sweep;
    if (game.discipline === 'fang' && move < 3) poses = (flip ? [hook, flick, retreat] : [flick, hook, retreat])[move];
    const [windup, strike, settle] = poses;
    // age 从 1 开始，age === startup 已经进入判定，最后一帧仍在后摇内。
    const frame = swing.age - startup;
    if (frame < 0) return windup[Math.floor((swing.age - 1) * windup.length / (startup - 1))];
    if (frame < active) return strike[Math.floor(frame * strike.length / active)];
    return settle[Math.floor((frame - active) * settle.length / (recovery + 1))];
  }
  if (game.recoilTicks) return game.recoilTicks > 2 ? 7 : 6;
  if (chargeTicks) {
    if (chargeTicks < 12) return 20;
    if (chargeTicks < 36) return 12;
    return chargeTicks < 60 ? 8 : 21;
  }
  if (player.flash[0] > 7) return 24;
  if (player.vx[0] || player.vz[0]) return run[Math.floor(game.combatTick / 3) % run.length];
  return 0;
}
