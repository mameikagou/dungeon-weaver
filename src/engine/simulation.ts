import { boons, boonChoices, calcPlayerStats, type Boon } from '../content/boons';
import { canStand, rooms, dungeonRooms, ROOM_HEIGHT, ROOM_WIDTH, type Room } from '../content/rooms';
import { enemyTypes, enemySymbols, enemyStates } from '../content/enemies';
import { skillMoves, type Discipline, type SkillAction } from '../content/skills';
import {
  swordMoves,
  swingAngle,
  STAMINA_MAX,
  STAMINA_DELAY,
  ROLL_COST,
  ROLL_TICKS,
  type SwordSwing,
  type Weapon,
} from '../content/weapons';
import { EntityPool } from './pool';
import { SeededRNG } from './random';
import { SpatialGrid } from './spatial-grid';

export const FIXED_DELTA = 1 / 60;
export const FOCUS_LIFETIME = 100;
export const THRUST_SPEED = 9;
export const RETURN_SPEED = 17;
export const STANCE_BREAK_TICKS = 120;
export const RIPOSTE_TICKS = 48;
export const RIPOSTE_RANGE = 1.6;
const POISE_RECOVERY_TICKS = 300;
const DRAGON_INTERVAL = 6;
const CANCEL_TICKS = 8;
export const RETURN_TICKS = 48;
const skillHits = {
  frost: { damage: 28, poise: 8 },
  dragon: { damage: 12, poise: 2 },
  fang: { damage: 36, poise: 8 },
  return: { damage: 48, poise: 12 },
};
const NEIGHBORS = [-1, 1, -ROOM_WIDTH, ROOM_WIDTH];
export interface GameInput {
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  attack: boolean;
  dash: boolean;
  charge: boolean;
  skill?: boolean;
}
type Reaction = 'shatter' | 'ignite' | 'bleed';
export type GameEvent =
  | SkillAction['kind']
  | Reaction
  | 'hud'
  | 'breath'
  | 'fire'
  | 'heavy'
  | 'hit'
  | 'hurt'
  | 'block'
  | 'dash'
  | 'clear'
  | 'warning'
  | 'stance-break'
  | 'riposte'
  | 'swing'
  | 'slice'
  | 'thrust'
  | 'crush';
export type Phase = 'playing' | 'reward' | 'dead' | 'won';
export interface Zone {
  x: number;
  z: number;
  radius: number;
  startsAt: number;
  endsAt: number;
  kind: 'blast' | 'trail';
  owner: number;
}
export interface VisualEffect {
  x: number;
  z: number;
  born: number;
  duration: number;
  kind: 'impact' | 'death' | 'afterimage' | 'block' | Reaction;
}

export class Simulation {
  readonly player = new EntityPool(1);
  readonly enemies = new EntityPool(2000);
  readonly bullets = new EntityPool(5000);
  private readonly grid = new SpatialGrid(ROOM_WIDTH, ROOM_HEIGHT, this.enemies.capacity);
  private readonly distances = new Int16Array(ROOM_WIDTH * ROOM_HEIGHT);
  private readonly queue = new Int16Array(ROOM_WIDTH * ROOM_HEIGHT);
  readonly input: GameInput = { moveX: 0, moveZ: 0, aimX: 0, aimZ: -1, attack: false, dash: false, charge: false };
  readonly boonIds: string[] = [];
  private readonly effects: Boon[] = [];
  readonly zones: Zone[] = [];
  readonly visuals: VisualEffect[] = [];
  private readonly pierced = new Map<number, Set<number>>();
  private readonly trailHitTick = new Int32Array(this.enemies.capacity);
  readonly rng: SeededRNG;
  room: Room;
  roomX = 0;
  roomY = 0;
  tickCount = 0;
  combatTick = 0;
  paused = true;
  phase: Phase = 'playing';
  gold = 0;
  kills = 0;
  damageDealt = 0;
  damageTaken = 0;
  rejectedBullets = 0;
  hitstop = 0;
  dashTicks = 0;
  dashCooldown = 0;
  chargeTicks = 0;
  recoilTicks = 0;
  empoweredTicks = 0;
  shakeTicks = 0;
  wave = 0;
  waveDelay = 0;
  staggerTicks = 0;
  riposteTicks = 0;
  riposteTarget = 0;
  riposteX = 0;
  riposteZ = 0;
  ripostes = 0;
  stanceBreaks = 0;
  weapon: Weapon = 'greatsword';
  stamina = STAMINA_MAX;
  staminaDelay = 0;
  swing: SwordSwing | null = null;
  skill: SkillAction | null = null;
  returnTicks = 0;
  combo = 0;
  comboUntil = 0;
  private readonly swingHits = new Set<number>();
  private readonly echoHits = new Set<number>();
  private skillHeld = false;
  finisherReady = false;
  dragonReady = false;
  private feastTicks = 0;
  private refunded = false;
  private riposteSlot = -1;
  private attackHeld = false;
  private readyTarget = 0;
  private chargeHeld = false;
  private chargeCancelled = false;
  private dashTrail = false;
  private dashHeld = false;
  private dashX = 0;
  private dashZ = -1;
  private fireCooldown = 0;
  private invulnerable = 0;
  private encounter = false;
  onEvent: (event: GameEvent) => void = () => {};

  constructor(
    readonly seed = 42,
    roomId: string = 'moss-hall',
    readonly discipline: Discipline = 'frost',
  ) {
    this.rng = new SeededRNG(seed);
    const room = rooms.find((room) => room.id === roomId);
    if (!room) throw new Error(`未知房间: ${roomId}`);
    this.room = room;
    this.roomX = Math.max(
      0,
      dungeonRooms.findIndex((candidate) => candidate.id === room.id),
    );
    this.player.allocate();
    this.player.hp[0] = 100;
    this.player.radius[0] = 0.3;
    this.player.maxPoise[0] = 40;
    this.loadRoom(room);
  }

  setInput(input: GameInput): void {
    if (![input.moveX, input.moveZ, input.aimX, input.aimZ].every(Number.isFinite)) throw new Error('输入必须有限');
    const aimLength = Math.hypot(input.aimX, input.aimZ);
    const { skill = false } = input;
    if (aimLength < 0.0001 || [input.attack, input.dash, input.charge, skill].some((value) => typeof value !== 'boolean'))
      throw new Error('输入无效');
    const moveLength = Math.max(1, Math.hypot(input.moveX, input.moveZ));
    Object.assign(this.input, input, {
      skill,
      moveX: input.moveX / moveLength,
      moveZ: input.moveZ / moveLength,
      aimX: input.aimX / aimLength,
      aimZ: input.aimZ / aimLength,
    });
  }

  tick(): void {
    this.tickCount++;
    if (this.phase !== 'playing') return;
    if (this.hitstop > 0) {
      this.hitstop--;
      return;
    }
    this.combatTick++;
    if (this.shakeTicks > 0) this.shakeTicks--;
    for (let index = this.visuals.length - 1; index >= 0; index--) {
      const effect = this.visuals[index];
      if (this.combatTick >= effect.born + effect.duration) this.visuals.splice(index, 1);
    }
    if (this.combatTick % 15 === 1) this.updatePaths();
    const canReturn = this.returnTicks > 0;
    this.updatePlayer();
    if (canReturn && this.returnTicks && !--this.returnTicks) this.onEvent('hud');
    this.updateEnemies();
    if (this.phase !== 'playing') return;
    this.grid.rebuild(this.enemies);
    this.hitWithMelee();
    this.updateBullets();
    this.updateZones();
    const target = this.getRiposteTarget();
    const readyTarget = target < 0 ? 0 : this.enemies.id[target];
    if (this.readyTarget !== readyTarget) {
      this.readyTarget = readyTarget;
      this.onEvent('hud');
    }
    if (this.encounter && !this.enemies.count && !this.riposteTicks && this.phase === 'playing') {
      this.finishWave();
    }
  }

  private updatePlayer(): void {
    const pressed = this.input.attack && !this.attackHeld;
    this.attackHeld = this.input.attack;
    const skillPressed = this.input.skill && !this.skillHeld;
    this.skillHeld = !!this.input.skill;
    if (this.feastTicks > 0) this.feastTicks--;
    if (this.invulnerable > 0) this.invulnerable--;
    if (this.dashCooldown > 0) this.dashCooldown--;
    if (this.player.flash[0] > 0) this.player.flash[0]--;
    if (this.recoilTicks > 0) this.recoilTicks--;
    if (this.empoweredTicks > 0) this.empoweredTicks--;
    this.recoverStamina();
    this.recoverPoise(this.player, 0);
    if (this.riposteTicks) {
      this.updateRiposte();
      return;
    }
    if (this.staggerTicks) {
      this.staggerTicks--;
      this.player.vx[0] = this.player.vz[0] = 0;
      if (!this.staggerTicks) {
        this.player.poise[0] = this.player.maxPoise[0];
        this.onEvent('hud');
      }
      return;
    }
    const target = pressed ? this.getRiposteTarget() : -1;
    if (target >= 0 && !this.input.dash && !this.input.charge) {
      this.riposteSlot = target;
      this.riposteTarget = this.enemies.id[target];
      this.riposteX = this.enemies.x[target];
      this.riposteZ = this.enemies.z[target];
      this.enemies.state[target] = 5;
      this.enemies.timer[target] = 0;
      this.riposteTicks = RIPOSTE_TICKS;
      this.cancelCharge();
      this.ripostes++;
      this.updateRiposte();
      this.onEvent('hud');
      return;
    }
    if (this.skill) this.advanceSkill();
    const swing = this.swing;
    const canCancel = !swing || swing.age >= swing.startup + swing.active + swing.recovery - CANCEL_TICKS;
    const dashPressed = this.input.dash && !this.dashHeld;
    this.dashHeld = this.input.dash;
    if (dashPressed && !this.dashCooldown && canCancel && !this.skill) this.startDash();
    const dashing = this.dashTicks > 0;
    // 亮起炉心或折返提示时，按住左键也能立即接战技。
    const canChain = (this.returnTicks > 0 || this.dragonReady) && swing?.move !== 3;
    if (skillPressed && (canCancel || canChain) && !dashing && !this.chargeTicks && !this.input.charge && !this.fireCooldown)
      this.startSkill();
    if (this.skill) {
      this.moveWithSkill(this.skill);
      return;
    }
    if (!this.input.charge && !this.chargeHeld) this.chargeCancelled = false;
    const charging = this.input.charge && !this.chargeCancelled && !dashing && !this.swing;
    const recovering = this.swing && this.swing.age >= this.swing.startup + this.swing.active;
    const speed = dashing ? 10 : recovering ? 2.4 : this.swing ? 1.2 : charging ? 2.5 : 4.8;
    this.player.vx[0] = (dashing ? this.dashX : this.input.moveX) * speed;
    this.player.vz[0] = (dashing ? this.dashZ : this.input.moveZ) * speed;
    if (this.swing) this.advanceSwing(this.swing);
    this.move(this.player, 0);
    if (dashing && this.combatTick % 2 === 0) this.addVisual('afterimage', this.player.x[0], this.player.z[0]);
    if (dashing && this.dashTrail && this.combatTick % 3 === 0) {
      this.zones.push({
        x: this.player.x[0],
        z: this.player.z[0],
        radius: 0.6,
        kind: 'trail',
        owner: 0,
        startsAt: this.combatTick,
        endsAt: this.combatTick + 60,
      });
    }
    if (this.dashTicks > 0) this.dashTicks--;
    if (this.fireCooldown > 0) this.fireCooldown--;
    if (charging) this.chargeTicks = Math.min(60, this.chargeTicks + 1);
    if (!this.input.charge && this.chargeHeld) {
      if (this.chargeTicks >= 12 && !this.chargeCancelled && !dashing && !this.swing)
        this.attack(this.chargeTicks / 60);
      this.chargeTicks = 0;
      this.chargeCancelled = false;
    }
    this.chargeHeld = this.input.charge;
    if (this.input.attack && !this.input.charge && !dashing && !this.fireCooldown && !this.swing) this.attack(0);
  }

  private advanceSwing(swing: SwordSwing): void {
    const elapsed = ++swing.age - swing.startup;
    const cancelAt = swing.active + swing.recovery - CANCEL_TICKS;
    if (elapsed > swing.active + swing.recovery) {
      this.swing = null;
      return;
    }
    // 突刺碰到敌人或盾就停步。弯刃先判完整道刀弧，再往后撤到能取消收招的那一帧。
    let speed = 0;
    if (swing.motion === 'thrust' && elapsed >= 0 && elapsed < swing.active && !this.swingHits.size) speed = THRUST_SPEED;
    if (swing.motion === 'retreat') {
      if (elapsed >= swing.active && elapsed < cancelAt) speed = -9;
      if (elapsed === cancelAt && this.boonIds.includes('final-mark')) {
        this.returnTicks = RETURN_TICKS;
        this.onEvent('hud');
      }
    }
    if (speed) {
      this.player.vx[0] = Math.cos(swing.angle) * speed;
      this.player.vz[0] = Math.sin(swing.angle) * speed;
    }
  }

  private startSkill(): void {
    if (this.skill && !this.returnTicks) return;
    const kind = this.returnTicks ? 'return' : this.discipline;
    const move = skillMoves[kind];
    if (!this.spendStamina(move.cost)) return;
    const age = this.dragonReady ? move.startup : 0;
    this.dragonReady = false;
    this.returnTicks = 0;
    this.swing = null;
    this.combo = 0;
    this.swingHits.clear();
    this.refunded = false;
    this.skill = { kind, age, angle: Math.atan2(this.input.aimZ, this.input.aimX) };
    this.onEvent(kind);
    this.onEvent('hud');
  }

  private advanceSkill(): void {
    const skill = this.skill!;
    const move = skillMoves[skill.kind];
    const end = move.startup + move.active;
    skill.age++;
    if (skill.kind === 'dragon' && skill.age < end) {
      const elapsed = skill.age - move.startup;
      const pulse = elapsed > 0 && elapsed % DRAGON_INTERVAL === 0;
      if ((elapsed > 0 && !this.input.skill) || (pulse && !this.spendStamina(4))) skill.age = end;
      else {
        const delta = Math.atan2(this.input.aimZ, this.input.aimX) - skill.angle;
        const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
        skill.angle += Math.max(-0.055, Math.min(0.055, turn));
      }
    }
    if (skill.kind === 'fang') {
      if (skill.age === move.startup) this.invulnerable = Math.max(this.invulnerable, move.active);
      if (skill.age === end) this.returnTicks = RETURN_TICKS;
    }
    if (skill.age >= end + move.recovery) this.skill = null;
    if (!this.skill || skill.age === move.startup || skill.age === end) this.onEvent('hud');
  }

  private moveWithSkill(skill: SkillAction): void {
    const move = skillMoves[skill.kind];
    const elapsed = skill.age - move.startup;
    let speed = 0;
    if (skill.kind === 'fang' && elapsed > 0 && elapsed < move.active) speed = -18;
    if (skill.kind === 'return' && elapsed >= 0 && elapsed < move.active && !this.swingHits.size) speed = RETURN_SPEED;
    const walk = skill.kind === 'dragon' ? 0.9 : 1.2;
    this.player.vx[0] = speed ? Math.cos(skill.angle) * speed : this.input.moveX * walk;
    this.player.vz[0] = speed ? Math.sin(skill.angle) * speed : this.input.moveZ * walk;
    this.move(this.player, 0);
    if (speed && this.combatTick % 2 === 0) this.addVisual('afterimage', this.player.x[0], this.player.z[0]);
  }

  private clearSkills(): void {
    this.skill = null;
    this.returnTicks = this.feastTicks = 0;
    this.finisherReady = this.dragonReady = this.refunded = false;
    this.skillHeld = !!this.input.skill;
    this.swingHits.clear();
    this.echoHits.clear();
    this.enemies.mark.fill(0);
    this.enemies.markTicks.fill(0);
  }

  getRiposteTarget(): number {
    if (
      this.phase !== 'playing' ||
      this.riposteTicks ||
      this.staggerTicks ||
      this.dashTicks ||
      this.chargeTicks ||
      this.skill ||
      this.swing
    )
      return -1;
    let nearest = -1;
    let distance = RIPOSTE_RANGE;
    for (let index = 0; index < this.enemies.count; index++) {
      const slot = this.enemies.active[index];
      if (this.enemies.state[slot] !== 4) continue;
      const candidate = Math.hypot(this.player.x[0] - this.enemies.x[slot], this.player.z[0] - this.enemies.z[slot]);
      if (candidate <= distance && this.hasLineOfSight(this.enemies.x[slot], this.enemies.z[slot])) {
        nearest = slot;
        distance = candidate;
      }
    }
    return nearest;
  }

  private updateRiposte(): void {
    this.player.vx[0] = this.player.vz[0] = 0;
    this.invulnerable = 1;
    this.dashHeld = this.input.dash;
    this.riposteTicks--;
    const slot = this.riposteSlot;
    // 对象池槽位会复用，处决只能命中开始时锁定的实体。
    const alive = slot >= 0 && this.enemies.id[slot] === this.riposteTarget;
    if (alive && this.riposteTicks === RIPOSTE_TICKS / 2) {
      this.hitEnemy(slot, calcPlayerStats(this.boonIds).damage * 15, true, 0, true);
      if (this.boonIds.includes('riposte-surge')) this.restoreStamina(STAMINA_MAX);
      this.shakeTicks = 10;
      this.onEvent('riposte');
    }
    if (!this.riposteTicks) {
      if (alive) {
        this.enemies.poise[slot] = this.enemies.maxPoise[slot];
        this.enemies.poiseDelay[slot] = 0;
        this.enemies.state[slot] = 3;
        this.enemies.timer[slot] = 30;
      }
      this.riposteTarget = 0;
      this.riposteSlot = -1;
      this.onEvent('hud');
    }
  }

  private recoverPoise(pool: EntityPool, slot: number): void {
    if (pool.poiseDelay[slot] > 0 && --pool.poiseDelay[slot] === 0) {
      pool.poise[slot] = pool.maxPoise[slot];
      this.onEvent('hud');
    }
  }

  private damagePoise(slot: number, amount: number): void {
    const pool = this.enemies;
    if (amount <= 0 || pool.state[slot] >= 4) return;
    pool.poise[slot] = Math.max(0, pool.poise[slot] - amount);
    pool.poiseDelay[slot] = POISE_RECOVERY_TICKS;
    if (pool.poise[slot]) return;
    pool.state[slot] = 4;
    pool.timer[slot] = STANCE_BREAK_TICKS;
    pool.vx[slot] = pool.vz[slot] = 0;
    this.cancelWarnings(pool.id[slot]);
    this.stanceBreaks++;
    this.onEvent('stance-break');
  }

  private cancelWarnings(owner: number): void {
    for (const zone of this.zones) {
      if (zone.owner === owner && zone.startsAt > this.combatTick) zone.endsAt = this.combatTick;
    }
  }

  cancelCharge(): void {
    this.chargeTicks = 0;
    this.chargeHeld = false;
    this.chargeCancelled = false;
  }

  private startDash(): void {
    if (!this.spendStamina(ROLL_COST)) return;
    this.swing = null;
    this.combo = 0;
    const context = { trail: false, empower: false };
    for (const effect of this.effects) effect.onDash?.(context);
    this.dashTicks = ROLL_TICKS;
    this.invulnerable = ROLL_TICKS;
    this.dashCooldown = 48;
    this.dashTrail = context.trail;
    if (context.empower) this.empoweredTicks = 120;
    if (this.discipline === 'dragon' && this.boonIds.includes('dragon-feast')) this.feastTicks = 120;
    this.chargeCancelled = true;
    this.chargeTicks = 0;
    const moving = Math.hypot(this.input.moveX, this.input.moveZ) > 0;
    this.dashX = moving ? this.input.moveX : this.input.aimX;
    this.dashZ = moving ? this.input.moveZ : this.input.aimZ;
    this.onEvent('dash');
  }

  equipWeapon(weapon: Weapon): boolean {
    if (weapon !== 'greatsword' && weapon !== 'focus') throw new Error('未知武器');
    if (
      this.phase !== 'playing' ||
      this.skill ||
      this.swing ||
      this.riposteTicks ||
      this.dashTicks ||
      this.staggerTicks ||
      this.chargeTicks ||
      this.fireCooldown
    )
      return false;
    this.weapon = weapon;
    this.combo = 0;
    this.onEvent('hud');
    return true;
  }

  private spendStamina(amount: number): boolean {
    if (this.stamina < amount) return false;
    this.stamina -= amount;
    this.staminaDelay = STAMINA_DELAY;
    this.onEvent('hud');
    return true;
  }

  private restoreStamina(amount: number): void {
    this.stamina = Math.min(STAMINA_MAX, this.stamina + amount);
    this.onEvent('hud');
  }

  private recoverStamina(): void {
    if (this.skill || this.swing || this.chargeTicks || this.dashTicks || this.riposteTicks || this.staggerTicks) {
      this.staminaDelay = STAMINA_DELAY;
      return;
    }
    if (this.staminaDelay > 0) {
      this.staminaDelay--;
      return;
    }
    if (this.stamina < STAMINA_MAX && this.combatTick % 6 === 0) this.restoreStamina(3);
  }

  get lightMove(): number {
    if (this.finisherReady) return 2;
    return this.combatTick > this.comboUntil ? 0 : this.combo;
  }

  swordReach(index: number): number {
    const reach = swordMoves[this.discipline][index].reach;
    return index === 2 && this.boonIds.includes('final-mark') ? reach + 1 : reach;
  }

  private attack(charge: number): void {
    if (this.weapon === 'focus') {
      if (this.spendStamina(charge ? 18 : 4)) this.fire(charge);
      return;
    }
    this.combo = this.lightMove;
    const index = charge ? 3 : this.combo;
    const { cost, ...move } = swordMoves[this.discipline][index];
    if (!this.spendStamina(cost)) return;
    this.swing = {
      ...move,
      move: index,
      reach: this.swordReach(index),
      age: 1,
      angle: Math.atan2(this.input.aimZ, this.input.aimX),
      damage: (move.damage + (charge ? 60 * charge : 0)) * (this.empoweredTicks ? 2 : 1),
      poise: move.poise + 22 * charge,
    };
    this.swingHits.clear();
    this.echoHits.clear();
    this.refunded = false;
    if (!charge) this.finisherReady = false;
    this.empoweredTicks = 0;
    this.combo = charge ? 0 : (this.combo + 1) % 3;
    this.comboUntil = this.combatTick + move.startup + move.active + move.recovery + 36;
    if (charge) this.onEvent('heavy');
    else if (move.motion === 'thrust' || move.motion === 'crush') this.onEvent(move.motion);
    else this.onEvent(this.discipline === 'fang' ? 'slice' : 'swing');
  }

  private hitWithMelee(): void {
    const action = this.swing ?? this.skill;
    if (!action) return;
    const sword = 'move' in action;
    const move = sword ? action : skillMoves[action.kind];
    const elapsed = action.age - move.startup;
    if (elapsed < 0 || elapsed >= move.active) return;
    if (this.skill?.kind === 'dragon') {
      if (elapsed % DRAGON_INTERVAL) return;
      this.onEvent('breath');
      this.swingHits.clear();
    }
    const reach = this.skill?.kind === 'frost' ? (move.reach * (elapsed + 1)) / move.active : move.reach;
    const sweep = sword && action.motion !== 'thrust';
    const first = sweep ? swingAngle(action, action.age - 1) - action.angle : -move.arc / 2;
    const last = sweep ? swingAngle(action) - action.angle : move.arc / 2;
    const pool = this.enemies;
    // 碎冰可能同时移除多个敌人，用网格中的槽位遍历，避开活动列表的交换删除。
    const count = this.grid.query(this.player.x[0], this.player.z[0], reach + 0.7);
    for (let index = 0; index < count; index++) {
      const slot = this.grid.results[index];
      if (!pool.id[slot] || this.swingHits.has(pool.id[slot]) || pool.state[slot] === 5) continue;
      const dx = pool.x[slot] - this.player.x[0];
      const dz = pool.z[slot] - this.player.z[0];
      const distance = Math.hypot(dx, dz);
      if (distance > reach + pool.radius[slot] || !this.hasLineOfSight(pool.x[slot], pool.z[slot])) continue;
      const delta = Math.atan2(dz, dx) - action.angle;
      const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
      const margin = Math.asin(Math.min(1, pool.radius[slot] / Math.max(0.001, distance)));
      if (angle < Math.min(first, last) - margin || angle > Math.max(first, last) + margin) continue;
      this.swingHits.add(pool.id[slot]);
      const facing = (-dx * pool.facingX[slot] - dz * pool.facingZ[slot]) / Math.max(0.001, distance);
      if (this.skill?.kind !== 'dragon' && pool.kind[slot] === 2 && pool.state[slot] < 3 && facing > 0.5) {
        const poise = sword ? action.poise : skillHits[action.kind].poise;
        this.damagePoise(slot, sword && action.motion === 'crush' ? poise : poise / 2);
        this.addVisual('block', pool.x[slot], pool.z[slot]);
        this.onEvent('block');
      } else this.meleeDamage(slot, action);
    }
  }

  private meleeDamage(slot: number, action: SwordSwing | SkillAction): void {
    const pool = this.enemies;
    const sword = 'move' in action;
    let { damage, poise } = sword ? action : skillHits[action.kind];
    const applyMark = !sword || (action.move === 2 && (this.discipline === 'fang' || this.boonIds.includes('final-mark')));
    let reaction: Reaction | undefined;
    if (this.discipline === 'fang' && applyMark) {
      pool.mark[slot] += this.skill?.kind === 'return' ? 2 : 1;
      if (pool.mark[slot] >= 3) {
        reaction = 'bleed';
        damage += 90;
        if (this.skill?.kind === 'return' && this.boonIds.includes('fang-debt')) damage += 60;
        if (this.boonIds.includes('fang-hunt') && !this.refunded) {
          this.dashCooldown = 0;
          this.restoreStamina(24);
          this.refunded = true;
        }
      }
    } else if (this.discipline === 'frost' && sword && pool.mark[slot]) {
      reaction = 'shatter';
      damage += 60;
      poise += 30;
      if (this.boonIds.includes('frost-edge')) this.finisherReady = true;
      if (this.boonIds.includes('frost-echo')) this.shatterEcho(slot);
    } else if (this.discipline === 'dragon' && (sword ? pool.mark[slot] : this.feastTicks)) {
      reaction = 'ignite';
      damage += 50;
      if (sword && !this.refunded) {
        this.dragonReady = this.boonIds.includes('dragon-coal');
        this.restoreStamina(this.dragonReady ? 26 : 6);
        this.refunded = true;
      }
      if (!sword) this.feastTicks = 0;
    }
    if (reaction) {
      pool.mark[slot] = 0;
      this.addVisual(reaction, pool.x[slot], pool.z[slot]);
      this.onEvent(reaction);
    }
    // 终结斩先消费已有印记，再为下一刀上印。
    if (applyMark && this.discipline !== 'fang' && (sword || !reaction)) pool.mark[slot] = 1;
    if (reaction || applyMark) pool.markTicks[slot] = pool.mark[slot] ? 180 : 0;
    this.hitEnemy(slot, damage, sword && action.move >= 2, poise);
    if (reaction || applyMark) this.onEvent('hud');
  }

  private shatterEcho(source: number): void {
    const pool = this.enemies;
    const x = pool.x[source];
    const z = pool.z[source];
    for (let index = pool.count - 1; index >= 0; index--) {
      const slot = pool.active[index];
      if (slot === source || this.echoHits.has(pool.id[slot])) continue;
      if (Math.hypot(pool.x[slot] - x, pool.z[slot] - z) > 2.4 || !this.hasLineOfSight(pool.x[slot], pool.z[slot], x, z))
        continue;
      this.echoHits.add(pool.id[slot]);
      this.hitEnemy(slot, 45);
    }
  }

  private fire(charge: number): void {
    const stats = calcPlayerStats(this.boonIds);
    const context = { bounce: 0, bounceBoost: 1 };
    for (const effect of this.effects) effect.onSpawnBullet?.(context);
    const aim = Math.atan2(this.input.aimZ, this.input.aimX);
    for (let shot = 0; shot < stats.shots; shot++) {
      const slot = this.bullets.allocate();
      if (slot < 0) {
        this.rejectedBullets++;
        continue;
      }
      const angle = aim + (shot - (stats.shots - 1) / 2) * 0.22;
      this.bullets.x[slot] = this.player.x[0];
      this.bullets.z[slot] = this.player.z[0];
      const speed = stats.speed * (charge ? 1.5 : 1);
      this.bullets.vx[slot] = Math.cos(angle) * speed;
      this.bullets.vz[slot] = Math.sin(angle) * speed;
      this.bullets.damage[slot] = stats.damage * (charge ? 1 + 4 * charge : 1) * (this.empoweredTicks ? 2 : 1);
      this.bullets.poiseDamage[slot] = 5 + 25 * charge;
      this.bullets.radius[slot] = charge ? 0.22 : 0.12;
      this.bullets.life[slot] = FOCUS_LIFETIME;
      this.bullets.bounce[slot] = context.bounce;
      this.bullets.speed[slot] = context.bounceBoost;
      this.bullets.kind[slot] = charge ? 1 : 0;
      this.bullets.pierce[slot] = charge ? 8 : 1;
      if (charge) this.pierced.set(this.bullets.id[slot], new Set());
    }
    this.fireCooldown = 12;
    this.empoweredTicks = 0;
    this.recoilTicks = charge ? 10 : 5;
    if (charge) this.shakeTicks = 5;
    this.onEvent(charge ? 'heavy' : 'fire');
  }

  private move(pool: EntityPool, slot: number): void {
    const x = pool.x[slot] + pool.vx[slot] * FIXED_DELTA;
    const z = pool.z[slot] + pool.vz[slot] * FIXED_DELTA;
    if (canStand(this.room, x, pool.z[slot], pool.radius[slot])) pool.x[slot] = x;
    if (canStand(this.room, pool.x[slot], z, pool.radius[slot])) pool.z[slot] = z;
  }

  private updatePaths(): void {
    this.distances.fill(-1);
    const start = Math.floor(this.player.z[0]) * ROOM_WIDTH + Math.floor(this.player.x[0]);
    this.distances[start] = 0;
    this.queue[0] = start;
    let count = 1;
    for (let index = 0; index < count; index++) {
      const cell = this.queue[index];
      for (const offset of NEIGHBORS) {
        const next = cell + offset;
        if (next < 0 || next >= this.distances.length || this.distances[next] >= 0) continue;
        if (this.room.rows[Math.floor(next / ROOM_WIDTH)][next % ROOM_WIDTH] === '#') continue;
        this.distances[next] = this.distances[cell] + 1;
        this.queue[count++] = next;
      }
    }
  }

  private updateEnemies(): void {
    for (let index = 0; index < this.enemies.count; index++) {
      const slot = this.enemies.active[index];
      if (this.enemies.flash[slot] > 0) this.enemies.flash[slot]--;
      if (this.enemies.state[slot] < 4) this.recoverPoise(this.enemies, slot);
      if (this.enemies.markTicks[slot] && !--this.enemies.markTicks[slot]) {
        this.enemies.mark[slot] = 0;
        this.onEvent('hud');
      }
      this.updateEnemyAction(slot);
      if (this.discipline === 'frost' && this.enemies.mark[slot]) {
        this.enemies.vx[slot] *= 0.5;
        this.enemies.vz[slot] *= 0.5;
      }
      this.move(this.enemies, slot);
      const distance = Math.hypot(this.enemies.x[slot] - this.player.x[0], this.enemies.z[slot] - this.player.z[0]);
      if (distance < this.enemies.radius[slot] + 0.3 && this.enemies.state[slot] < 3)
        this.hurtPlayer(this.enemies.damage[slot]);
    }
  }

  private updateEnemyAction(slot: number): void {
    const pool = this.enemies;
    const kind = pool.kind[slot];
    const distance = Math.hypot(this.player.x[0] - pool.x[slot], this.player.z[0] - pool.z[slot]);
    pool.vx[slot] = pool.vz[slot] = 0;
    if (pool.timer[slot] > 0) pool.timer[slot]--;
    if (pool.state[slot] === 4 && !pool.timer[slot]) {
      pool.poise[slot] = pool.maxPoise[slot];
      pool.state[slot] = 3;
      pool.timer[slot] = 30;
      this.onEvent('hud');
    }
    if (pool.state[slot] === 0) {
      this.steerEnemy(slot);
      pool.facingX[slot] = (this.player.x[0] - pool.x[slot]) / Math.max(0.001, distance);
      pool.facingZ[slot] = (this.player.z[0] - pool.z[slot]) / Math.max(0.001, distance);
      if (kind === 1 && distance < 7) pool.vx[slot] = pool.vz[slot] = 0;
      const range = kind === 2 ? 2.2 : kind === 3 ? 30 : 8;
      if (!pool.timer[slot] && distance < range && this.hasLineOfSight(pool.x[slot], pool.z[slot])) this.windupEnemy(slot);
    } else if (pool.state[slot] === 1 && !pool.timer[slot]) {
      this.attackEnemy(slot);
    } else if (pool.state[slot] === 2) {
      const charging = kind === 0 || (kind === 3 && pool.attack[slot] % 3 === 0);
      if (charging) {
        pool.vx[slot] = pool.facingX[slot] * 10;
        pool.vz[slot] = pool.facingZ[slot] * 10;
        if (
          !canStand(this.room, pool.x[slot] + pool.vx[slot] / 60, pool.z[slot] + pool.vz[slot] / 60, pool.radius[slot])
        )
          pool.timer[slot] = 0;
      }
      if (!pool.timer[slot]) {
        pool.state[slot] = 3;
        pool.timer[slot] = kind === 3 && pool.hp[slot] < pool.maxHp[slot] / 2 ? 28 : 65;
        pool.vx[slot] = pool.vz[slot] = 0;
      }
    } else if (pool.state[slot] === 3 && !pool.timer[slot]) {
      pool.state[slot] = 0;
      pool.timer[slot] = 25;
      pool.attack[slot]++;
    }
  }

  hasLineOfSight(x: number, z: number, originX = this.player.x[0], originZ = this.player.z[0]): boolean {
    const steps = Math.ceil(Math.hypot(originX - x, originZ - z) * 5);
    for (let step = 1; step <= steps; step++) {
      if (!canStand(this.room, x + ((originX - x) * step) / steps, z + ((originZ - z) * step) / steps, 0.05))
        return false;
    }
    return true;
  }

  private windupEnemy(slot: number): void {
    const pool = this.enemies;
    const kind = pool.kind[slot];
    pool.state[slot] = 1;
    pool.timer[slot] = kind === 2 ? 38 : 48;
    pool.vx[slot] = pool.vz[slot] = 0;
    if (kind === 1 || (kind === 3 && pool.attack[slot] % 3 === 1)) {
      const offsets = kind === 3 ? [-2.2, 0, 2.2] : [0];
      for (const offset of offsets) {
        const x = Math.max(2, Math.min(18, this.player.x[0] + offset));
        const z = this.player.z[0];
        this.zones.push({
          x,
          z,
          radius: kind === 3 ? 1.55 : 1.25,
          kind: 'blast',
          owner: pool.id[slot],
          startsAt: this.combatTick + 60,
          endsAt: this.combatTick + 120,
        });
      }
    }
    this.onEvent('warning');
  }

  private attackEnemy(slot: number): void {
    const pool = this.enemies;
    const kind = pool.kind[slot];
    pool.state[slot] = 2;
    pool.timer[slot] = kind === 0 || kind === 3 ? 40 : 12;
    if (kind === 2) {
      const dx = this.player.x[0] - pool.x[slot];
      const dz = this.player.z[0] - pool.z[slot];
      const distance = Math.hypot(dx, dz);
      if (distance < 2.5 && (dx * pool.facingX[slot] + dz * pool.facingZ[slot]) / Math.max(0.001, distance) > 0.2)
        this.hurtPlayer(18);
    }
    if (kind === 3 && pool.attack[slot] % 3 === 2) this.fireFan(slot);
  }

  private fireFan(enemy: number): void {
    const angle = Math.atan2(this.enemies.facingZ[enemy], this.enemies.facingX[enemy]);
    const enraged = this.enemies.hp[enemy] < this.enemies.maxHp[enemy] / 2;
    for (let index = -4; index <= 4; index++) {
      const slot = this.bullets.allocate();
      if (slot < 0) {
        this.rejectedBullets++;
        continue;
      }
      this.bullets.x[slot] = this.enemies.x[enemy];
      this.bullets.z[slot] = this.enemies.z[enemy];
      this.bullets.vx[slot] = Math.cos(angle + index * 0.22) * (enraged ? 8 : 6);
      this.bullets.vz[slot] = Math.sin(angle + index * 0.22) * (enraged ? 8 : 6);
      this.bullets.kind[slot] = 2;
      this.bullets.radius[slot] = 0.18;
      this.bullets.damage[slot] = 16;
      this.bullets.life[slot] = 200;
    }
  }

  private hurtPlayer(amount: number): void {
    if (this.invulnerable || this.phase !== 'playing') return;
    const damage = Math.min(this.player.hp[0], amount);
    this.player.hp[0] -= damage;
    this.player.poise[0] = Math.max(0, this.player.poise[0] - amount);
    this.player.poiseDelay[0] = POISE_RECOVERY_TICKS;
    if (!this.player.poise[0]) {
      this.staggerTicks = 30;
      this.dashTicks = 0;
      this.cancelCharge();
      this.skill = null;
      this.returnTicks = 0;
      this.swing = null;
      this.combo = 0;
    }
    this.damageTaken += damage;
    this.player.flash[0] = 12;
    this.invulnerable = 45;
    this.shakeTicks = 8;
    this.hitstop = 3;
    if (!this.player.hp[0]) {
      this.phase = 'dead';
      this.clearSkills();
      this.chargeTicks = 0;
      this.swing = null;
    }
    this.onEvent('hurt');
  }

  private steerEnemy(slot: number): void {
    const x = this.enemies.x[slot];
    const z = this.enemies.z[slot];
    const cell = Math.floor(z) * ROOM_WIDTH + Math.floor(x);
    let best = cell;
    for (const offset of NEIGHBORS) {
      const neighbor = cell + offset;
      if (this.distances[neighbor] >= 0 && this.distances[neighbor] < this.distances[best]) best = neighbor;
    }
    const close = Math.hypot(x - this.player.x[0], z - this.player.z[0]) < 1.7;
    const targetX = close ? this.player.x[0] : (best % ROOM_WIDTH) + 0.5;
    const targetZ = close ? this.player.z[0] : Math.floor(best / ROOM_WIDTH) + 0.5;
    const distance = Math.max(0.01, Math.hypot(targetX - x, targetZ - z));
    const speed = this.enemies.speed[slot];
    this.enemies.vx[slot] = ((targetX - x) / distance) * speed;
    this.enemies.vz[slot] = ((targetZ - z) / distance) * speed;
  }

  private updateBullets(): void {
    for (let index = this.bullets.count - 1; index >= 0; index--) {
      if (this.phase !== 'playing') return;
      const slot = this.bullets.active[index];
      if (--this.bullets.life[slot] <= 0) {
        this.removeBullet(slot);
        continue;
      }
      const travel = Math.hypot(this.bullets.vx[slot], this.bullets.vz[slot]) * FIXED_DELTA;
      const steps = Math.max(1, Math.ceil(travel / 0.1));
      for (let substep = 0; substep < steps && this.bullets.id[slot]; substep++) {
        this.advanceBullet(slot, FIXED_DELTA / steps);
      }
    }
  }

  private advanceBullet(slot: number, delta: number): void {
    const pool = this.bullets;
    const nextX = pool.x[slot] + pool.vx[slot] * delta;
    const nextZ = pool.z[slot] + pool.vz[slot] * delta;
    if (!canStand(this.room, nextX, nextZ, pool.radius[slot])) {
      if (!pool.bounce[slot]) {
        this.removeBullet(slot);
        return;
      }
      pool.bounce[slot]--;
      pool.damage[slot] *= pool.speed[slot];
      const blockedX = !canStand(this.room, nextX, pool.z[slot], pool.radius[slot]);
      const blockedZ = !canStand(this.room, pool.x[slot], nextZ, pool.radius[slot]);
      if (blockedX || !blockedZ) pool.vx[slot] *= -1;
      if (blockedZ || !blockedX) pool.vz[slot] *= -1;
      return;
    }
    pool.x[slot] = nextX;
    pool.z[slot] = nextZ;
    if (pool.kind[slot] === 2) {
      if (Math.hypot(this.player.x[0] - nextX, this.player.z[0] - nextZ) < 0.3 + pool.radius[slot]) {
        this.hurtPlayer(pool.damage[slot]);
        this.removeBullet(slot);
      }
      return;
    }
    const hits = this.pierced.get(pool.id[slot]);
    const count = this.grid.query(nextX, nextZ, 0.7 + pool.radius[slot]);
    for (let index = 0; index < count; index++) {
      const enemy = this.grid.results[index];
      if (!this.enemies.id[enemy] || hits?.has(this.enemies.id[enemy])) continue;
      if (
        Math.hypot(this.enemies.x[enemy] - nextX, this.enemies.z[enemy] - nextZ) >
        this.enemies.radius[enemy] + pool.radius[slot]
      )
        continue;
      const facing = pool.vx[slot] * this.enemies.facingX[enemy] + pool.vz[slot] * this.enemies.facingZ[enemy];
      if (
        this.enemies.kind[enemy] === 2 &&
        this.enemies.state[enemy] < 3 &&
        facing < -0.5 * Math.hypot(pool.vx[slot], pool.vz[slot])
      ) {
        this.addVisual('block', nextX, nextZ);
        this.damagePoise(enemy, pool.poiseDamage[slot] / 2);
        this.onEvent('block');
        this.removeBullet(slot);
        break;
      }
      hits?.add(this.enemies.id[enemy]);
      this.hitEnemy(enemy, pool.damage[slot], pool.kind[slot] === 1, pool.poiseDamage[slot]);
      if (--pool.pierce[slot] <= 0) {
        this.removeBullet(slot);
        break;
      }
    }
  }

  private removeBullet(slot: number): void {
    this.pierced.delete(this.bullets.id[slot]);
    this.bullets.remove(slot);
  }

  private hitEnemy(slot: number, damage: number, heavy = false, poiseDamage = 0, execution = false): void {
    if (this.enemies.state[slot] === 5 && !execution) return;
    this.damageDealt += Math.min(this.enemies.hp[slot], damage);
    this.enemies.hp[slot] -= damage;
    this.enemies.flash[slot] = 7;
    this.hitstop = heavy ? 4 : 1;
    if (heavy) this.shakeTicks = 6;
    const x = this.enemies.x[slot];
    const z = this.enemies.z[slot];
    const distance = Math.max(0.01, Math.hypot(x - this.player.x[0], z - this.player.z[0]));
    const push = heavy ? 0.5 : 0.12;
    const pushedX = x + ((x - this.player.x[0]) / distance) * push;
    const pushedZ = z + ((z - this.player.z[0]) / distance) * push;
    if (
      !execution &&
      this.enemies.kind[slot] !== 3 &&
      canStand(this.room, pushedX, pushedZ, this.enemies.radius[slot])
    ) {
      this.enemies.x[slot] = pushedX;
      this.enemies.z[slot] = pushedZ;
    }
    this.addVisual('impact', x, z);
    if (this.enemies.hp[slot] <= 0) {
      const context = { distance, resetDash: false };
      for (const effect of this.effects) effect.onKill?.(context);
      if (context.resetDash) {
        this.dashCooldown = 0;
        this.player.hp[0] = Math.min(100, this.player.hp[0] + 3);
      }
      this.addVisual('death', x, z);
      this.cancelWarnings(this.enemies.id[slot]);
      this.enemies.remove(slot);
      this.gold += 5;
      this.kills++;
    } else {
      this.damagePoise(slot, poiseDamage);
    }
    this.onEvent('hit');
  }

  spawnEnemy(id: string, x: number, z: number): number {
    const kind = enemyTypes.findIndex((type) => type.id === id);
    if (kind < 0) throw new Error(`未知敌人: ${id}`);
    const definition = enemyTypes[kind];
    if (!canStand(this.room, x, z, definition.radius)) throw new Error('敌人位置不可通行');
    const slot = this.enemies.allocate();
    if (slot < 0) throw new Error('敌人对象池已满');
    this.enemies.x[slot] = x;
    this.enemies.z[slot] = z;
    this.enemies.hp[slot] = this.enemies.maxHp[slot] = definition.hp;
    this.enemies.poise[slot] = this.enemies.maxPoise[slot] = definition.poise;
    this.enemies.radius[slot] = definition.radius;
    this.enemies.speed[slot] = definition.speed * (0.95 + this.rng.next() * 0.1);
    this.enemies.damage[slot] = definition.damage;
    this.enemies.kind[slot] = kind;
    this.enemies.timer[slot] = 60;
    this.enemies.facingZ[slot] = 1;
    this.trailHitTick[slot] = 0;
    this.encounter = true;
    this.phase = 'playing';
    this.onEvent('hud');
    return this.enemies.id[slot];
  }

  grantBoon(id: string): void {
    const boon = boons.find((boon) => boon.id === id);
    if (!boon) throw new Error(`未知祝福: ${id}`);
    if (this.boonIds.includes(id)) throw new Error('祝福已达到层数上限');
    this.boonIds.push(id);
    this.effects.push(boon);
    this.effects.sort((first, second) => boons.indexOf(first) - boons.indexOf(second));
    this.onEvent('hud');
  }

  chooseBoon(id: string): void {
    if (this.phase !== 'reward') throw new Error('当前不能选择奖励');
    if (!this.rewardChoices.some((boon) => boon.id === id)) throw new Error('该祝福不在本次奖励中');
    this.grantBoon(id);
    this.teleport(this.roomX + 1, 0);
  }

  private get rewardChoices() {
    return boonChoices(this.boonIds, this.roomX, this.discipline, this.seed);
  }

  continueJourney(): void {
    if (this.phase !== 'reward' || this.rewardChoices.length) throw new Error('请先选择祝福');
    this.teleport(this.roomX + 1, 0);
  }

  teleport(roomX: number, roomY: number): void {
    if (!Number.isInteger(roomX) || roomX < 0 || roomX >= dungeonRooms.length || roomY !== 0)
      throw new Error('房间坐标不存在');
    this.roomX = roomX;
    this.roomY = roomY;
    this.loadRoom(dungeonRooms[roomX]);
  }

  private loadRoom(room: Room): void {
    this.room = room;
    this.phase = 'playing';
    this.enemies.clear();
    this.bullets.clear();
    this.pierced.clear();
    this.zones.length = this.visuals.length = 0;
    this.encounter = false;
    this.dashTicks = this.dashCooldown = this.fireCooldown = this.hitstop = 0;
    this.wave = this.waveDelay = this.chargeTicks = this.recoilTicks = this.empoweredTicks = this.shakeTicks = 0;
    this.chargeHeld = this.dashHeld = this.chargeCancelled = this.dashTrail = false;
    this.attackHeld = false;
    this.staggerTicks = this.riposteTicks = this.riposteTarget = this.readyTarget = 0;
    this.riposteSlot = -1;
    this.player.poise[0] = this.player.maxPoise[0];
    this.player.poiseDelay[0] = 0;
    this.swing = null;
    this.clearSkills();
    this.combo = this.comboUntil = 0;
    this.stamina = STAMINA_MAX;
    this.staminaDelay = 0;
    this.player.flash[0] = 0;
    this.invulnerable = 30;
    this.player.vx[0] = this.player.vz[0] = 0;
    room.rows.forEach((row, z) =>
      [...row].forEach((cell, x) => {
        if (cell === 'P') {
          this.player.x[0] = x + 0.5;
          this.player.z[0] = z + 0.5;
        }
      }),
    );
    this.spawnWave();
    this.updatePaths();
    this.onEvent('hud');
  }

  private spawnWave(): void {
    this.room.rows.forEach((row, z) =>
      [...row].forEach((cell, x) => {
        if (enemySymbols[cell]) this.spawnEnemy(enemySymbols[cell], x + 0.5, z + 0.5);
      }),
    );
    this.invulnerable = 60;
    this.onEvent('hud');
  }

  private finishWave(): void {
    if (this.wave + 1 < this.room.waves) {
      if (!this.waveDelay) {
        this.waveDelay = 90;
        this.bullets.clear();
        this.pierced.clear();
        this.zones.length = 0;
        this.onEvent('hud');
      } else if (--this.waveDelay === 0) {
        this.wave++;
        this.spawnWave();
      }
      return;
    }
    this.phase = this.roomX === dungeonRooms.length - 1 ? 'won' : 'reward';
    this.player.hp[0] = Math.min(100, this.player.hp[0] + 12);
    this.bullets.clear();
    this.pierced.clear();
    this.zones.length = 0;
    this.chargeTicks = this.empoweredTicks = 0;
    this.swing = null;
    this.clearSkills();
    this.onEvent('clear');
  }

  private updateZones(): void {
    for (let index = this.zones.length - 1; index >= 0; index--) {
      if (this.phase !== 'playing') return;
      const zone = this.zones[index];
      if (this.combatTick >= zone.endsAt) {
        this.zones.splice(index, 1);
        continue;
      }
      if (this.combatTick < zone.startsAt) continue;
      if (zone.kind === 'blast') {
        if (Math.hypot(this.player.x[0] - zone.x, this.player.z[0] - zone.z) < zone.radius + 0.3) this.hurtPlayer(16);
      } else {
        for (let enemyIndex = this.enemies.count - 1; enemyIndex >= 0; enemyIndex--) {
          const slot = this.enemies.active[enemyIndex];
          if (this.combatTick < this.trailHitTick[slot]) continue;
          if (
            Math.hypot(this.enemies.x[slot] - zone.x, this.enemies.z[slot] - zone.z) >
            zone.radius + this.enemies.radius[slot]
          )
            continue;
          this.trailHitTick[slot] = this.combatTick + 15;
          this.hitEnemy(slot, 12);
        }
      }
    }
  }

  private addVisual(kind: VisualEffect['kind'], x: number, z: number): void {
    if (this.visuals.length >= 128) this.visuals.shift();
    this.visuals.push({ kind, x, z, born: this.combatTick, duration: kind === 'death' ? 24 : 14 });
  }

  getState() {
    return {
      ready: true,
      seed: this.seed,
      tick: this.tickCount,
      combatTick: this.combatTick,
      paused: this.paused,
      phase: this.phase,
      rng: this.rng.state,
      fixedDeltaSeconds: FIXED_DELTA,
      simulationTimeSeconds: this.combatTick * FIXED_DELTA,
      hitstopTicksRemaining: this.hitstop,
      dashTicks: this.dashTicks,
      dashCooldown: this.dashCooldown,
      invulnerableTicksRemaining: this.invulnerable,
      chargeTicks: this.chargeTicks,
      empoweredTicks: this.empoweredTicks,
      recoilTicks: this.recoilTicks,
      staggerTicks: this.staggerTicks,
      weapon: this.weapon,
      discipline: this.discipline,
      skill: this.skill && { ...this.skill },
      returnTicks: this.returnTicks,
      finisherReady: this.finisherReady,
      dragonReady: this.dragonReady,
      stamina: this.stamina,
      staminaRecoveryTicks: this.staminaDelay,
      swing: this.swing ? { ...this.swing, bladeAngle: swingAngle(this.swing) } : null,
      combo: this.combo,
      riposte: { ticksRemaining: this.riposteTicks, targetId: this.riposteTarget, readyTargetId: this.readyTarget },
      ripostes: this.ripostes,
      stanceBreaks: this.stanceBreaks,
      room: {
        id: this.room.id,
        roomX: this.roomX,
        roomY: this.roomY,
        cleared: this.phase === 'reward' || this.phase === 'won',
        wave: this.wave + 1,
        waves: this.room.waves,
        nextWaveTicks: this.waveDelay,
      },
      player: this.serialize(this.player)[0],
      enemies: this.serialize(this.enemies).map((enemy) => ({
        ...enemy,
        type: enemyTypes[enemy.kind].id,
        action: enemyStates[enemy.state],
        enraged: enemy.kind === 3 && enemy.hp < enemy.maxHp / 2,
      })),
      projectiles: this.serialize(this.bullets),
      zones: this.zones.map((zone) => ({ ...zone })),
      rewardChoices: this.phase === 'reward' ? this.rewardChoices.map((boon) => boon.id) : [],
      boons: [...this.boonIds],
      gold: this.gold,
      kills: this.kills,
      damageDealt: this.damageDealt,
      damageTaken: this.damageTaken,
      rejectedBullets: this.rejectedBullets,
    };
  }

  private serialize(pool: EntityPool) {
    return Array.from(pool.active.subarray(0, pool.count), (slot) => ({
      entityId: pool.id[slot],
      x: pool.x[slot],
      z: pool.z[slot],
      vx: pool.vx[slot],
      vz: pool.vz[slot],
      hp: pool.hp[slot],
      life: pool.life[slot],
      flash: pool.flash[slot],
      bounce: pool.bounce[slot],
      damage: pool.damage[slot],
      speed: pool.speed[slot],
      kind: pool.kind[slot],
      state: pool.state[slot],
      timer: pool.timer[slot],
      facingX: pool.facingX[slot],
      facingZ: pool.facingZ[slot],
      maxHp: pool.maxHp[slot],
      attack: pool.attack[slot],
      pierce: pool.pierce[slot],
      poise: pool.poise[slot],
      maxPoise: pool.maxPoise[slot],
      poiseRecoveryTicks: pool.poiseDelay[slot],
      poiseDamage: pool.poiseDamage[slot],
      mark: pool.mark[slot],
      markTicks: pool.markTicks[slot],
    })).sort((first, second) => first.entityId - second.entityId);
  }
}
