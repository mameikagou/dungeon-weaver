import { expect, test } from 'bun:test';
import { Simulation } from '../src/engine/simulation';
import { ROLL_TICKS, swingAngle } from '../src/content/weapons';
import { trainingScene, advanceCombat } from './scenario';
import { createUiBridge, staminaAtom } from '../src/ui/store';

test('按住左键分别在 94、86、59 帧打完三刀，下一轮从首刀重新扣精力', () => {
  for (const [discipline, durations, costs] of [
    ['frost', [26, 29, 39], [14, 16, 22]],
    ['dragon', [26, 24, 36], [14, 13, 19]],
    ['fang', [16, 17, 26], [8, 9, 13]],
  ] as const) {
    const game = new Simulation(42, 'training-room', discipline);
    game.setInput({ ...game.input, attack: true });
    let stamina = 100;
    for (let move = 0; move < 3; move++) {
      advanceCombat(game, 1);
      stamina -= costs[move];
      expect(game.swing?.move).toBe(move);
      expect(game.stamina).toBe(stamina);
      advanceCombat(game, durations[move] - 1);
      expect(game.swing?.move).toBe(move);
      expect(game.stamina).toBe(stamina);
    }
    advanceCombat(game, 1);
    expect(game.swing?.move).toBe(0);
    expect(game.stamina).toBe(stamina - costs[0]);
    expect(game.bullets.count).toBe(0);
  }
});

test('大剑前摇不伤害，同一挥击只命中一次，背后目标不受伤', () => {
  const simulation = trainingScene();
  simulation.spawnEnemy('bomber', 12, 7.5);
  simulation.spawnEnemy('bomber', 9, 7.5);
  simulation.setInput({ ...simulation.input, aimX: 1, aimZ: 0, attack: true });
  advanceCombat(simulation, 7);
  expect(simulation.damageDealt).toBe(0);
  simulation.setInput({ ...simulation.input, attack: false });
  advanceCombat(simulation, 7);
  expect(simulation.enemies.hp[0]).toBe(30);
  expect(simulation.enemies.hp[1]).toBe(90);
  expect(simulation.enemies.poise[0]).toBe(3);
  advanceCombat(simulation, 12);
  expect(simulation.damageDealt).toBe(60);
});

test('完整三连斩对 Boss 造成 230 伤害与 52 削韧', () => {
  const simulation = trainingScene();
  simulation.spawnEnemy('warden', 12.5, 7.5);
  simulation.setInput({ ...simulation.input, aimX: 1, aimZ: 0, attack: true });
  advanceCombat(simulation, 80);
  simulation.setInput({ ...simulation.input, attack: false });
  advanceCombat(simulation, 14);
  expect(simulation.damageDealt).toBe(230);
  expect(simulation.enemies.poise[0]).toBe(68);
});

test('霜祷第三剑正面砸破持盾卫兵的架势，收剑后能直接处决', () => {
  const game = trainingScene();
  game.spawnEnemy('guard', 12.8, 7.5);
  game.setInput({ ...game.input, aimX: 1, aimZ: 0, attack: true });
  advanceCombat(game, 56);
  expect(game.enemies.poise[0]).toBe(16.5);
  game.setInput({ ...game.input, attack: false });
  advanceCombat(game, 39);
  expect(game.damageDealt).toBe(0);
  expect(game.stanceBreaks).toBe(1);
  expect(game.getRiposteTarget()).toBe(0);
  game.setInput({ ...game.input, attack: true });
  advanceCombat(game, 24);
  expect(game.kills).toBe(1);
});

test('突刺直进，打中前方就收步，不会横扫侧面目标', () => {
  const game = new Simulation(42, 'training-room', 'dragon');
  game.spawnEnemy('bomber', 13.9, 7.5);
  game.spawnEnemy('bomber', 12.5, 8.9);
  game.setInput({ ...game.input, aimX: 1, aimZ: 0, attack: true });
  advanceCombat(game, 8);
  expect(game.player.x[0]).toBe(10.5);
  game.setInput({ ...game.input, attack: false, aimX: -1 });
  advanceCombat(game, 6);
  expect(swingAngle(game.swing!)).toBe(0);
  expect(game.player.x[0]).toBeCloseTo(11.25);
  expect(game.enemies.hp[0]).toBe(30);
  expect(game.enemies.hp[1]).toBe(90);
});

test('烬鳞的第三剑绕到侧后方，刻誓只给终结斩多一格距离', () => {
  for (const extended of [false, true]) {
    const game = new Simulation(42, 'training-room', 'dragon');
    if (extended) game.grantBoon('final-mark');
    game.setInput({ ...game.input, aimX: 1, aimZ: 0, attack: true });
    advanceCombat(game, 50);
    expect(game.player.x[0]).toBeCloseTo(11.4);
    game.spawnEnemy('bomber', 11, 9.9);
    game.spawnEnemy('bomber', 14.7, 7.5);
    advanceCombat(game, 20);
    expect(game.enemies.hp[0]).toBe(6);
    expect(game.enemies.hp[1]).toBe(extended ? 6 : 90);
    expect(game.enemies.mark[0]).toBe(Number(extended));
  }
});

test('突刺遵守掩体碰撞，不能隔墙留下伤害', () => {
  const game = new Simulation(42, 'moss-hall', 'dragon');
  game.player.x[0] = 14.5;
  game.player.z[0] = 9.5;
  game.spawnEnemy('bomber', 14.5, 7.5);
  game.setInput({ ...game.input, attack: true });
  advanceCombat(game, 26);
  expect(game.player.z[0]).toBeGreaterThanOrEqual(9.3);
  expect(game.damageDealt).toBe(0);
});

test('满蓄力重斩造成 150 伤害、40 削韧，盾牌正面抵挡生命伤害', () => {
  for (const enemy of ['warden', 'guard']) {
    const simulation = trainingScene();
    simulation.spawnEnemy(enemy, 12.5, 7.5);
    simulation.setInput({ ...simulation.input, aimX: 1, aimZ: 0, charge: true });
    advanceCombat(simulation, 60);
    simulation.setInput({ ...simulation.input, charge: false });
    advanceCombat(simulation, 22);
    expect(simulation.stamina).toBe(72);
    expect(simulation.damageDealt).toBe(enemy === 'warden' ? 150 : 0);
    expect(simulation.enemies.poise[0]).toBe(enemy === 'warden' ? 80 : 10);
  }
});

test('精力不足阻止翻滚，动作结束并等待 45 帧后才恢复', () => {
  const simulation = trainingScene();
  simulation.setInput({ ...simulation.input, attack: true });
  for (let tick = 0; tick < 600 && !(simulation.stamina < 14 && !simulation.swing); tick++) simulation.tick();
  expect(simulation.stamina).toBeLessThan(14);
  const stamina = simulation.stamina;
  simulation.setInput({ ...simulation.input, attack: false, dash: true });
  advanceCombat(simulation, 1);
  expect(simulation.dashTicks).toBe(0);
  expect(simulation.stamina).toBe(stamina);
  simulation.setInput({ ...simulation.input, dash: false });
  advanceCombat(simulation, simulation.staminaDelay);
  expect(simulation.stamina).toBe(stamina);
  advanceCombat(simulation, 6);
  expect(simulation.stamina).toBe(stamina + 3);
});

test('挥击前摇不能翻滚取消，后摇末段可以取消且不重复命中', () => {
  const simulation = trainingScene();
  simulation.spawnEnemy('warden', 12.5, 7.5);
  simulation.setInput({ ...simulation.input, aimX: 1, aimZ: 0, attack: true });
  advanceCombat(simulation, 2);
  simulation.setInput({ ...simulation.input, attack: false, dash: true });
  advanceCombat(simulation, 1);
  expect(simulation.dashTicks).toBe(0);
  expect(simulation.stamina).toBe(86);
  simulation.setInput({ ...simulation.input, dash: false });
  advanceCombat(simulation, 15);
  simulation.setInput({ ...simulation.input, dash: true });
  advanceCombat(simulation, 1);
  expect(simulation.swing).toBeNull();
  expect(simulation.dashTicks).toBe(ROLL_TICKS - 1);
  expect(simulation.stamina).toBe(62);
  expect(simulation.damageDealt).toBe(60);
});

test('顶墙翻滚免疫持续爆炸 18 帧，动作结束下一帧正常受伤', () => {
  const simulation = trainingScene();
  simulation.setInput({ ...simulation.input, moveX: -1, aimX: -1, aimZ: 0 });
  advanceCombat(simulation, 140);
  simulation.setInput({ ...simulation.input, moveX: 0 });
  simulation.spawnEnemy('bomber', 5, 7.5);
  advanceCombat(simulation, 118);
  simulation.setInput({ ...simulation.input, dash: true });
  advanceCombat(simulation, ROLL_TICKS);
  expect(simulation.damageTaken).toBe(0);
  expect(simulation.stamina).toBe(76);
  advanceCombat(simulation, 1);
  expect(simulation.damageTaken).toBe(16);
});

test('近战无法隔墙命中，换武器不能跳过动作恢复', () => {
  const simulation = new Simulation(42, 'moss-hall');
  simulation.setInput({ ...simulation.input, moveZ: -1 });
  advanceCombat(simulation, 37);
  simulation.setInput({ ...simulation.input, moveX: -1, moveZ: 0 });
  advanceCombat(simulation, 62);
  const id = simulation.spawnEnemy('bomber', 5.5, 7.5);
  simulation.setInput({ ...simulation.input, moveX: 0, aimX: 0, aimZ: -1, attack: true });
  advanceCombat(simulation, 1);
  expect(simulation.equipWeapon('focus')).toBe(false);
  simulation.setInput({ ...simulation.input, attack: false });
  advanceCombat(simulation, 27);
  expect(simulation.getState().enemies.find((enemy) => enemy.entityId === id)?.hp).toBe(90);
  expect(simulation.equipWeapon('focus')).toBe(true);
  expect(() => simulation.equipWeapon('unknown' as 'focus')).toThrow();
});

test('精力恢复最多每六帧通知一次 HUD，满精力移动不触发通知', () => {
  const simulation = trainingScene();
  const bridge = createUiBridge();
  simulation.onEvent = () => bridge.publish(simulation);
  let notifications = 0;
  bridge.store.sub(staminaAtom, () => notifications++);
  simulation.setInput({ ...simulation.input, moveX: 1 });
  advanceCombat(simulation, 20);
  expect(notifications).toBe(0);
  simulation.setInput({ ...simulation.input, moveX: 0, dash: true });
  advanceCombat(simulation, 1);
  expect(bridge.store.get(staminaAtom)).toBe(76);
  advanceCombat(simulation, 200);
  expect(bridge.store.get(staminaAtom)).toBe(100);
  expect(notifications).toBe(9);
});
