import { expect, test } from 'bun:test';
import { Simulation } from '../src/engine/simulation';
import { selectSoftLockTarget } from '../src/engine/targeting';
import { TouchInput } from '../src/touch';
import { advanceCombat, trainingScene } from './scenario';

const attack = { mode: 'attack', moveX: 0, moveZ: 0 } as const;
const skill = { ...attack, mode: 'skill' } as const;

test('软锁先选印记，再选摇杆方向，摇杆回中时选近敌，选择不改变对局', () => {
  const game = trainingScene();
  game.spawnEnemy('bomber', 12.5, 7.5);
  game.spawnEnemy('bomber', 9, 7.5);
  expect(selectSoftLockTarget(game, attack)?.slot).toBe(1);
  expect(selectSoftLockTarget(game, { ...attack, moveX: 0.15 })?.slot).toBe(1);
  expect(selectSoftLockTarget(game, { ...attack, moveX: 1, moveZ: 1 })?.slot).toBe(0);
  expect(selectSoftLockTarget(game, { ...attack, moveX: 1, moveZ: 2 })?.slot).toBe(1);
  game.setInput({ ...game.input, aimX: 1, aimZ: 0, skill: true });
  advanceCombat(game, 35);
  const before = game.getState();
  expect(before.enemies[0].mark).toBe(1);
  expect(selectSoftLockTarget(game, { ...attack, moveX: -1 })?.slot).toBe(0);
  expect(game.getState()).toEqual(before);
});

test('同距时按槽号选敌，交换活动列表的遍历顺序也不改变结果', () => {
  const game = trainingScene();
  for (const x of [15, 9, 12]) game.spawnEnemy('bomber', x, 7.5);
  game.enemies.remove(0);
  expect(game.enemies.active[0]).toBe(2);
  expect(selectSoftLockTarget(game, attack)?.slot).toBe(1);
});

test('射程随武器、蓄力和战技变化，墙后与死亡目标不参与锁定', () => {
  const game = trainingScene();
  game.spawnEnemy('bomber', 13.3, 7.5);
  expect(selectSoftLockTarget(game, attack)).toBeNull();
  expect(selectSoftLockTarget(game, skill)?.slot).toBe(0);
  game.setInput({ ...game.input, charge: true });
  advanceCombat(game, 12);
  expect(selectSoftLockTarget(game, attack)?.slot).toBe(0);
  const ranged = trainingScene('focus');
  ranged.spawnEnemy('bomber', 17, 7.5);
  expect(selectSoftLockTarget(ranged, skill)).toBeNull();
  expect(selectSoftLockTarget(ranged, attack)?.slot).toBe(0);
  ranged.enemies.hp[0] = 0;
  expect(selectSoftLockTarget(ranged, attack)).toBeNull();
  const blocked = new Simulation(42, 'moss-hall');
  blocked.player.x[0] = 14.5;
  blocked.player.z[0] = 9.5;
  blocked.spawnEnemy('bomber', 14.5, 7.5);
  expect(selectSoftLockTarget(blocked, attack)).toBeNull();
  expect(selectSoftLockTarget(blocked, skill)).toBeNull();
});

test('按住灵弹打出失衡不自动处决，松手后再点普攻优先处决', () => {
  const game = trainingScene('focus');
  const input = new TouchInput();
  game.spawnEnemy('charger', 11.6, 7.5);
  input.press('attack', game);
  for (let frame = 0; frame < 32; frame++) {
    input.sample(game);
    game.tick();
  }
  expect(game.ripostes).toBe(0);
  const target = selectSoftLockTarget(game, attack);
  expect(target?.riposte).toBe(true);
  expect(target?.slot).toBe(game.getRiposteTarget());
  expect(selectSoftLockTarget(game, skill)?.riposte).toBe(false);
  input.release('attack', game);
  input.sample(game);
  game.tick();
  input.press('attack', game);
  input.release('attack', game);
  input.sample(game);
  game.tick();
  expect(game.ripostes).toBe(1);
});

test('灵弹破韧的顿帧内松开再点，处决只触发一次', () => {
  const game = trainingScene('focus');
  const input = new TouchInput();
  game.spawnEnemy('charger', 11.6, 7.5);
  input.press('attack', game);
  while (game.tickCount < 40 && !game.stanceBreaks) {
    input.sample(game);
    game.tick();
  }
  expect(game.hitstop).toBeGreaterThan(0);
  expect(game.getRiposteTarget()).toBe(0);
  input.release('attack', game);
  input.press('attack', game);
  input.release('attack', game);
  for (let frame = 0; frame < 5; frame++) {
    input.sample(game);
    game.tick();
  }
  expect(game.ripostes).toBe(1);
  expect(game.input.attack).toBe(false);
});

test('无摇杆翻滚沿最后一次移动方向，开局向当前朝向背后撤，均不跟随锁定', () => {
  for (const moved of [false, true]) {
    const game = trainingScene();
    const input = new TouchInput();
    game.spawnEnemy('bomber', 12.5, 7.5);
    if (moved) {
      input.press('stick', game);
      input.drag('stick', 0, -25, 1.6);
      input.release('stick', game);
    }
    input.sample(game);
    game.tick();
    expect(input.target).toBe(0);
    expect(game.input.aimX).toBe(1);
    input.press('dash', game);
    input.release('dash', game);
    input.sample(game);
    game.tick();
    expect(game.dashTicks).toBe(17);
    expect(game.player.vx[0]).toBeCloseTo(moved ? 0 : -10);
    expect(game.player.vz[0]).toBeCloseTo(moved ? -10 : 0);
  }
});

test('轮盘按地面纵深反投影，松开才出招，清除输入时丢弃待发战技', () => {
  const game = trainingScene();
  const input = new TouchInput();
  input.press('skill', game);
  input.drag('skill', 32, -16, 2);
  input.sample(game);
  game.tick();
  expect(input.preview).toBe(true);
  expect(game.skill).toBeNull();
  input.release('skill', game);
  input.sample(game);
  game.tick();
  expect(game.skill?.angle).toBeCloseTo(-Math.PI / 4);
  const next = trainingScene();
  input.press('skill', next);
  input.release('skill', next);
  input.clear();
  input.sample(next);
  next.tick();
  expect(next.skill).toBeNull();
});
