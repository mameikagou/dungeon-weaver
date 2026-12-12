import { expect, test } from 'bun:test';
import { skillMoves } from '../src/content/skills';
import { ROLL_TICKS } from '../src/content/weapons';
import { Simulation, type GameEvent, type GameInput } from '../src/engine/simulation';
import { advanceCombat } from './scenario';

function play(game: Simulation, frames: number, input: Partial<GameInput> = {}): void {
  game.setInput({ moveX: 0, moveZ: 0, aimX: 1, aimZ: 0, attack: false, dash: false, charge: false, ...input });
  advanceCombat(game, frames);
}

test('灵弹状态点按霜踏，冰脊按距离单次命中，覆霜减速 180 帧', () => {
  const game = new Simulation(42, 'training-room');
  game.equipWeapon('focus');
  game.spawnEnemy('charger', 12, 7.5);
  game.spawnEnemy('bomber', 15, 7.5);
  game.spawnEnemy('bomber', 9, 7.5);
  play(game, 1, { skill: true, attack: true });
  expect(game.getState()).toMatchObject({ discipline: 'frost', skill: { kind: 'frost', age: 0 }, stamina: 74 });
  expect(game.equipWeapon('greatsword')).toBe(false);
  expect(game.bullets.count).toBe(0);
  play(game, skillMoves.frost.startup - 1);
  expect(game.damageDealt).toBe(0);
  play(game, 5);
  expect(game.damageDealt).toBe(28);
  expect(game.enemies.vx[0]).toBeCloseTo(-game.enemies.speed[0] / 2);
  play(game, 10);
  const [near, far, behind] = game.getState().enemies;
  expect(game.damageDealt).toBe(56);
  expect(near.mark).toBe(1);
  expect(far.markTicks).toBeGreaterThan(near.markTicks);
  expect(behind.mark).toBe(0);
  play(game, near.markTicks);
  expect(game.enemies.mark[0]).toBe(0);
  expect(game.enemies.mark[1]).toBe(1);
});

test('凛钟碎冰只溅射一次，霜锋使下一次轻击直接终结并触发刻誓', () => {
  const game = new Simulation(42, 'training-room');
  game.spawnEnemy('warden', 12.5, 7.5);
  game.spawnEnemy('bomber', 13.9, 7.5);
  game.spawnEnemy('bomber', 16, 7.5);
  for (const boon of ['frost-echo', 'frost-edge', 'final-mark']) game.grantBoon(boon);
  play(game, 34, { skill: true });
  play(game, 13, { attack: true });
  expect(game.enemies.hp[0]).toBe(2200 - 28 - 60 - 60);
  expect(game.enemies.poise[0]).toBe(120 - 8 - 12 - 30);
  expect(game.enemies.mark[0]).toBe(0);
  expect(game.enemies.hp[1]).toBe(90 - 28 - 45);
  expect(game.enemies.hp[2]).toBe(90);
  expect(game.visuals.some((effect) => effect.kind === 'shatter')).toBe(true);
  play(game, 14, { attack: true });
  expect(game.swing?.move).toBe(2);
  play(game, 18);
  expect(game.enemies.mark[0]).toBe(1);
  // 另一只覆霜的敌人也被坠钟击中，霜锋再次生效。
  expect(game.finisherReady).toBe(true);
  const hp = game.enemies.hp[0];
  play(game, 35, { attack: true });
  expect(game.swing?.move).toBe(2);
  expect(game.enemies.hp[0]).toBe(hp - 100 - 60);
  expect(game.enemies.mark[0]).toBe(1);
  expect(game.finisherReady).toBe(true);
  expect(game.stanceBreaks).toBe(1);
});

test('刻誓横扫留下烙印，下一轮首刀突刺触发炉心，能立刻再喷火', () => {
  const game = new Simulation(42, 'training-room', 'dragon');
  game.grantBoon('final-mark');
  game.grantBoon('dragon-coal');
  game.spawnEnemy('warden', 13, 7.5);
  play(game, 86, { attack: true });
  expect(game.damageDealt).toBe(200);
  expect(game.enemies.mark[0]).toBe(1);
  play(game, 9, { attack: true });
  expect(game.damageDealt).toBe(310);
  expect(game.dragonReady).toBe(true);
  expect(game.stamina).toBe(66);
  play(game, 1, { attack: true, skill: true });
  expect(game.swing).toBeNull();
  expect(game.damageDealt).toBe(322);
  expect(game.dragonReady).toBe(false);
});

test('龙首轻点起手后喷一口穿盾，先发脉冲事件再结算，松手进入收招', () => {
  const game = new Simulation(42, 'training-room', 'dragon');
  game.spawnEnemy('guard', 13, 7.5);
  const events: GameEvent[] = [];
  game.onEvent = (event) => { if (event !== 'hud') events.push(event); };
  play(game, 1, { skill: true });
  play(game, 15);
  expect(events).toEqual(['dragon']);
  play(game, 1);
  expect(events).toEqual(['dragon', 'breath', 'hit']);
  expect(game.getState().enemies[0]).toMatchObject({ hp: 148, mark: 1, markTicks: 180 });
  play(game, 1);
  expect(game.skill?.age).toBe(skillMoves.dragon.startup + skillMoves.dragon.active);
  play(game, 16);
  expect(game.skill).toBeNull();
  expect(game.stamina).toBe(86);
  expect(game.damageDealt).toBe(12);
});

test('长按龙首限速转向，每 6 帧续费，精力耗尽后不自动重开', () => {
  const game = new Simulation(42, 'training-room', 'dragon');
  game.stamina = 22;
  let pulses = 0;
  game.onEvent = (event) => { if (event === 'breath') pulses++; };
  play(game, 17, { skill: true, moveX: 1 });
  expect(game.player.x[0]).toBeCloseTo(10.5 + (17 * 0.9) / 60);
  play(game, 1, { skill: true, aimX: 0, aimZ: 1 });
  expect(game.skill?.angle).toBeCloseTo(0.055);
  play(game, 4, { skill: true });
  expect(game.stamina).toBe(8);
  play(game, 7, { skill: true });
  expect(pulses).toBe(3);
  expect(game.stamina).toBe(0);
  play(game, 120, { skill: true });
  expect(game.skill).toBeNull();
  expect(pulses).toBe(3);
});

test('大剑引燃多名敌人只回精一次，炉心额外回复 20 并跳过下次起手', () => {
  for (const coal of [false, true]) {
    const game = new Simulation(42, 'training-room', 'dragon');
    game.spawnEnemy('warden', 12.5, 7.5);
    game.spawnEnemy('warden', 12.6, 7.7);
    if (coal) game.grantBoon('dragon-coal');
    play(game, 1, { skill: true });
    play(game, 32);
    play(game, 19, { attack: true });
    expect(game.damageDealt).toBe(2 * (12 + 60 + 50));
    expect(game.stamina).toBe(100 - 14 - 14 + 6 + (coal ? 20 : 0));
    expect(game.enemies.mark[0]).toBe(0);
    play(game, 1, { skill: true });
    expect(game.swing).toBeNull();
    expect(game.skill?.age).toBe(coal ? 16 : 0);
    expect(game.enemies.mark[0]).toBe(coal ? 1 : 0);
  }
});

test('饲焰只引燃翻滚后两秒内第一次命中，不消耗或触发炉心奖励', () => {
  const game = new Simulation(42, 'training-room', 'dragon');
  game.grantBoon('dragon-feast');
  game.grantBoon('dragon-coal');
  play(game, ROLL_TICKS, { dash: true });
  game.spawnEnemy('warden', 16, 7.5);
  play(game, 17, { skill: true });
  expect(game.damageDealt).toBe(62);
  expect(game.enemies.mark[0]).toBe(0);
  expect(game.stamina).toBe(100 - 24 - 14);
  play(game, 6, { skill: true });
  expect(game.damageDealt).toBe(74);
  expect(game.enemies.mark[0]).toBe(1);
  play(game, 17);
  play(game, 1, { skill: true });
  expect(game.skill?.age).toBe(0);

  const late = new Simulation(42, 'training-room', 'dragon');
  late.grantBoon('dragon-feast');
  play(late, 104, { dash: true });
  late.spawnEnemy('warden', 16, 7.5);
  play(late, 17, { skill: true });
  expect(late.damageDealt).toBe(12);
});

test('斩退无敌只覆盖挥刀与后撤，提示出现即可转向折返，最后一帧仍能追击', () => {
  for (const delay of [0, 47]) {
    const game = new Simulation(42, 'training-room', 'fang');
    play(game, 60);
    play(game, 7, { skill: true });
    expect(game.getState().invulnerableTicksRemaining).toBe(6);
    play(game, 6 + delay);
    expect(game.player.x[0]).toBeCloseTo(9);
    expect(game.getState().returnTicks).toBe(48 - delay);
    play(game, 1, { skill: true, aimX: 0, aimZ: 1 });
    expect(game.skill).toEqual({ kind: 'return', age: 0, angle: Math.PI / 2 });
    expect(game.getState().invulnerableTicksRemaining).toBe(0);
    expect(game.returnTicks).toBe(0);
    play(game, 12);
    expect(game.player.z[0]).toBeCloseTo(10.05);
    expect(game.stamina).toBe(70);
  }
});

test('按住斩退不会自动折返或重放，松开后过期重新起手', () => {
  const game = new Simulation(42, 'training-room', 'fang');
  play(game, 61, { skill: true });
  expect(game.skill).toBeNull();
  expect(game.returnTicks).toBe(0);
  expect(game.stamina).toBe(84);
  play(game, 1);
  play(game, 1, { skill: true });
  expect(game.skill?.kind).toBe('fang');
});

test('斩退叠一层、折返叠两层，血债每次血爆额外 60，血赦每次动作只回精一次', () => {
  for (const blessed of [false, true]) {
    const game = new Simulation(42, 'training-room', 'fang');
    if (blessed) {
      game.grantBoon('fang-hunt');
      game.grantBoon('fang-debt');
    }
    play(game, ROLL_TICKS, { dash: true });
    game.spawnEnemy('warden', 15.5, 7.5);
    game.spawnEnemy('warden', 15.5, 7.7);
    play(game, 1, { skill: true });
    play(game, 12);
    expect(game.damageDealt).toBe(72);
    expect(game.enemies.mark[0]).toBe(1);
    play(game, 13, { skill: true });
    expect(game.damageDealt).toBe(2 * (36 + 48 + 90 + (blessed ? 60 : 0)));
    expect(game.enemies.mark[0]).toBe(0);
    expect(game.enemies.markTicks[1]).toBe(0);
    expect(game.stamina).toBe(100 - 24 - 16 - 14 + (blessed ? 24 : 0));
    expect(game.dashCooldown).toBe(blessed ? 0 : 5);
    expect(game.visuals.filter((effect) => effect.kind === 'bleed')).toHaveLength(2);
  }
});

test('弯刃第三刀自行留印并撤步，刻誓让战技直接折返触发血债与血赦', () => {
  for (const blessed of [false, true]) {
    const game = new Simulation(42, 'training-room', 'fang');
    if (blessed) for (const id of ['final-mark', 'fang-debt', 'fang-hunt']) game.grantBoon(id);
    game.spawnEnemy('warden', 12.5, 7.5);
    play(game, 45, { attack: true });
    expect(game.damageDealt).toBe(124);
    expect(game.enemies.mark[0]).toBe(1);
    expect(game.player.x[0]).toBe(10.5);
    play(game, 6, { attack: true });
    expect(game.player.x[0]).toBeCloseTo(9.75);
    expect(game.returnTicks).toBe(blessed ? 48 : 0);
    play(game, 9, { attack: true });
    expect(game.swing?.move).toBe(0);
    play(game, 6, { attack: true, skill: true });
    if (blessed) {
      expect(game.skill?.kind).toBe('return');
      expect(game.damageDealt).toBe(124 + 48 + 90 + 60);
      expect(game.stamina).toBe(70 - 8 - 14 + 24);
      expect(game.enemies.mark[0]).toBe(0);
      expect(game.returnTicks).toBe(0);
    } else {
      expect(game.skill).toBeNull();
      expect(game.enemies.mark[0]).toBe(1);
    }
  }
});

test('折返击中就收步，收招时不会继续冲进守望者的碰撞范围', () => {
  const game = new Simulation(42, 'training-room', 'fang');
  game.grantBoon('final-mark');
  game.spawnEnemy('warden', 12.5, 7.5);
  play(game, 51, { attack: true });
  const start = game.player.x[0];
  play(game, 5, { skill: true });
  const impact = game.player.x[0];
  expect(impact).toBeGreaterThan(start);
  expect(game.damageDealt).toBe(124 + 48 + 90);
  play(game, 23);
  expect(game.player.x[0]).toBe(impact);
  expect(game.damageTaken).toBe(0);
  expect(game.skill).toBeNull();
});

test('空斩折返也能叠两层，第三刀触发血爆，血债只加强折返', () => {
  const game = new Simulation(42, 'training-room', 'fang');
  game.grantBoon('fang-debt');
  play(game, 1, { skill: true, aimX: -1 });
  play(game, 12);
  game.spawnEnemy('warden', 17.3, 7.5);
  play(game, 27, { skill: true, moveX: 1 });
  expect(game.enemies.mark[0]).toBe(2);
  play(game, 59, { attack: true });
  expect(game.damageTaken).toBe(0);
  expect(game.damageDealt).toBe(48 + 32 + 36 + 56 + 90);
  expect(game.enemies.mark[0]).toBe(0);
});

test('战祷在处决第 24 帧回满精力，演出期间不能施放战技', () => {
  const game = new Simulation(42, 'training-room');
  game.grantBoon('riposte-surge');
  game.equipWeapon('focus');
  game.spawnEnemy('charger', 11.6, 7.5);
  play(game, 28, { attack: true });
  play(game, 1);
  expect(game.getRiposteTarget()).toBe(0);
  play(game, 1, { attack: true });
  play(game, 22, { skill: true });
  expect(game.skill).toBeNull();
  expect(game.stamina).toBe(88);
  play(game, 1);
  expect(game.stamina).toBe(100);
  expect(game.kills).toBe(1);
});

test('战技不可隔墙伤人或穿墙移动', () => {
  for (const discipline of ['frost', 'dragon', 'fang'] as const) {
    const game = new Simulation(42, 'moss-hall', discipline);
    game.player.x[0] = 14.5;
    game.player.z[0] = 9.5;
    game.spawnEnemy('bomber', 14.5, 7.5);
    play(game, 24, { skill: true, aimX: 0, aimZ: -1 });
    if (discipline === 'fang') {
      play(game, 1);
      play(game, 13, { skill: true, aimX: 0, aimZ: -1 });
    }
    expect(game.player.z[0]).toBeGreaterThan(9);
    expect(game.damageDealt).toBe(0);
  }
});

test('印记不会遗留在复用的敌人槽位，换房清空动作和追击', () => {
  const game = new Simulation(42, 'training-room', 'fang');
  game.spawnEnemy('bomber', 12.5, 7.5);
  play(game, 13, { skill: true });
  expect(game.enemies.mark[0]).toBe(1);
  game.enemies.remove(0);
  game.spawnEnemy('bomber', 12.5, 7.5);
  expect(game.getState().enemies[0]).toMatchObject({ mark: 0, markTicks: 0 });
  game.teleport(0, 0);
  play(game, 1, { skill: true });
  expect(game.skill).toBeNull();
  expect(game.returnTicks).toBe(0);
});

test('玩家死亡后清空战技、印记与追击窗口', () => {
  const game = new Simulation(42, 'training-room', 'fang');
  play(game, 60);
  game.player.hp[0] = 1;
  game.spawnEnemy('bomber', 12.5, 7.5);
  play(game, 13, { skill: true });
  game.spawnEnemy('charger', 9, 7.5);
  play(game, 1);
  expect(game.phase).toBe('dead');
  expect(game.enemies.mark[0]).toBe(0);
  expect(game.returnTicks).toBe(0);
  expect(game.skill).toBeNull();
});
