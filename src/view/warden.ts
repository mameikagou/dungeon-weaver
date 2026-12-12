import { RIPOSTE_TICKS, STANCE_BREAK_TICKS, type Simulation } from '../engine/simulation';

export function wardenFrame(game: Simulation, slot: number, step: boolean) {
  const pool = game.enemies;
  const state = pool.state[slot];
  const timer = pool.timer[slot];
  const pattern = pool.attack[slot] % 3;
  if (state === 5) return game.riposteTicks > RIPOSTE_TICKS / 2 ? 5 : 6;
  if (state === 4) {
    const age = STANCE_BREAK_TICKS - timer;
    if (age < 5) return 3;
    if (age < 12) return 4;
    return age < 20 ? 5 : 6;
  }
  if (state === 3) {
    // 仅长恢复有单独的急停，短恢复与破韧起身共用撑膝姿势。
    if (pattern === 0 && timer > 55) return 11;
    return timer > 16 ? 2 : 0;
  }
  if (state === 1) {
    if (pattern === 0) return timer > 36 ? 7 : 8;
    if (pattern === 1) return timer > 32 ? 12 : 13;
    return timer > 38 ? 17 : 18;
  }
  if (state === 2) {
    const age = 40 - timer;
    if (pattern === 0) {
      // 进入攻击的下一帧才开始位移。
      if (!age) return 8;
      return Math.floor((age - 1) / 5) % 2 === 0 ? 9 : 10;
    }
    if (pattern === 1) {
      // 落弹在起手后第 60 帧生效，48 帧前摇结束后还有 12 帧下砸。
      if (age < 6) return 14;
      if (age < 12) return 15;
      return age < 18 ? 16 : 2;
    }
    return age < 14 ? 19 : 20;
  }
  return step ? 1 : 0;
}
