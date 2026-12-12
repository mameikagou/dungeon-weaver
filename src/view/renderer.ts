import { enemyTypes } from '../content/enemies';
import { ROOM_HEIGHT, ROOM_WIDTH } from '../content/rooms';
import { skillMoves } from '../content/skills';
import { ROLL_TICKS, swingAngle, swordMoves } from '../content/weapons';
import { RETURN_TICKS, RIPOSTE_TICKS, type Simulation } from '../engine/simulation';
import { wardenFrame } from './warden';
import { art } from './art';
import { drawAtmosphere, drawMark, drawProjectiles, drawSlash, drawWarning, drawZones, glow, ring } from './effects';
import { heroFrame, rollFrame, skillFrame } from './hero';
import { clipFan, drawDragon, drawSkill, fangAngle } from './skills';

// 六张底图共用同一圈金边，内沿对应房间外墙的内侧。
const floor = { left: 0.1, top: 0.168, width: 0.8, height: 0.625 };
const stageWidth = (ROOM_WIDTH - 2) / floor.width;
const stageDepth = (ROOM_HEIGHT - 2) / floor.height;
const left = 1 - floor.left * stageWidth;
const top = 1 - floor.top * stageDepth;

// 192 像素格内的拳心。0–7 站立、跑动和刺击，8–23 四招大剑，24–27 受击。
const grip = [
  [123, 124], [140, 106], [130, 125], [127, 122], [138, 106], [140, 116], [141, 125], [169, 108],
  [136, 99], [134, 90], [158, 99], [145, 153], [111, 142], [78, 133], [144, 109], [143, 59],
  [133, 87], [101, 50], [148, 142], [122, 178], [112, 137], [131, 104], [165, 106], [106, 159],
  [130, 101], [111, 125], [106, 148], [133, 136],
];
const heroSize = 2.04;

export class GameRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  depthScale = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('浏览器无法创建 2D 画布');
    this.ctx = context;
    this.resize();
  }

  resize(): void {
    const ratio = Math.min(devicePixelRatio, 2);
    this.canvas.width = Math.round(this.canvas.clientWidth * ratio);
    this.canvas.height = Math.round(this.canvas.clientHeight * ratio);
    this.depthScale = (this.canvas.width / stageWidth) / (this.canvas.height / stageDepth);
  }

  aim(clientX: number, clientY: number) {
    const bounds = this.canvas.getBoundingClientRect();
    const point = new DOMPoint(
      (clientX - bounds.left) * this.canvas.width / bounds.width,
      (clientY - bounds.top) * this.canvas.height / bounds.height,
    ).matrixTransform(this.ctx.getTransform().inverse());
    return { x: point.x, z: point.y };
  }

  private gripZ(frame: number) {
    return 0.38 + (grip[frame][1] - 192) * heroSize / 192 * this.depthScale;
  }

  draw(game: Simulation, touch: { target: number; preview: boolean } | null): void {
    const { ctx, canvas } = this;
    const time = game.combatTick;
    const shake = game.shakeTicks * 0.008;
    const zoom = 0.32 * Math.sin(Math.PI * game.riposteTicks / RIPOSTE_TICKS);
    const focusX = (game.player.x[0] + game.riposteX) / 2;
    const focusZ = (game.player.z[0] + game.riposteZ) / 2;
    ctx.resetTransform();
    ctx.fillStyle = '#071019';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(canvas.width / stageWidth, canvas.height / stageDepth);
    ctx.translate(-left - zoom * focusX + Math.sin(time * 2) * shake, -top - zoom * focusZ + Math.cos(time * 3) * shake);
    ctx.scale(1 + zoom, 1 + zoom);
    const scene = game.room.id === 'training-room' ? 'moss-hall' : game.room.id;
    ctx.drawImage(art[scene], left, top, stageWidth, stageDepth);
    drawAtmosphere(ctx, game);
    drawSkill(ctx, game, this.depthScale, this.gripZ(0));
    drawZones(ctx, game);
    const { enemies, player, riposteTicks } = game;
    const slots = enemies.active.subarray(0, enemies.count);
    for (const slot of slots) drawWarning(ctx, game, slot);
    if (touch?.preview) {
      const kind = game.returnTicks ? 'return' : game.discipline;
      const angle = Math.atan2(game.input.aimZ, game.input.aimX);
      ctx.save();
      ctx.translate(player.x[0], player.z[0]);
      clipFan(ctx, game, { kind, angle });
      ctx.fillStyle = kind === 'frost' ? '#81eaff40' : '#ff496f40';
      ctx.fill();
      ctx.lineWidth = 0.1;
      ctx.strokeStyle = kind === 'frost' ? '#a0f5ff' : '#ff899a';
      ctx.stroke();
      ctx.rotate(angle);
      ctx.fillStyle = '#ffedc9';
      ctx.fillRect(0, -0.035, skillMoves[kind].reach, 0.07);
      ctx.restore();
    }
    this.drawCover(game);

    // 排的是渲染副本，保留战斗遍历顺序。处决时让骑士和剑留在角色层最前。
    const drawOrder = slots.slice().sort((first, second) => enemies.z[first] - enemies.z[second]);
    const playerX = player.x[0];
    const playerZ = player.z[0];
    let playerDrawn = false;
    for (const slot of drawOrder) {
      const depthGap = enemies.z[slot] - playerZ;
      if (!playerDrawn && !riposteTicks && depthGap > 0) {
        this.drawPlayer(game);
        playerDrawn = true;
      }
      if (playerDrawn) {
        // 按敌人半径估算立绘在屏幕上的遮挡范围，接近边缘时恢复不透明。
        const radius = enemies.radius[slot];
        const overlapX = (0.55 + radius - Math.abs(enemies.x[slot] - playerX)) / 0.45;
        const overlapZ = (0.55 + radius * 2.8 - depthGap / this.depthScale) / 0.55;
        ctx.globalAlpha = 1 - 0.44 * Math.max(0, Math.min(overlapX, overlapZ, 1));
      }
      this.drawEnemy(game, slot, touch?.target === slot && !riposteTicks);
    }
    ctx.globalAlpha = 1;
    if (!playerDrawn) this.drawPlayer(game);
    drawProjectiles(ctx, game);
  }

  private drawCover(game: Simulation) {
    const ctx = this.ctx;
    for (let z = 1; z < ROOM_HEIGHT - 1; z++) {
      const row = game.room.rows[z];
      for (let x = 1; x < ROOM_WIDTH - 1; x++) {
        if (row[x] !== '#') continue;
        const start = x;
        while (x + 1 < ROOM_WIDTH - 1 && row[x + 1] === '#') x++;
        const length = x - start + 1;
        const image = length > 2 ? art.parapet : art.altar;
        const height = length * image.height / image.width * this.depthScale;
        ctx.save();
        ctx.translate(start + length / 2, z + 1.08);
        if (start > ROOM_WIDTH / 2) ctx.scale(-1, 1);
        ctx.shadowColor = '#010711bc';
        ctx.shadowBlur = this.canvas.width / 150;
        ctx.shadowOffsetY = this.canvas.height / 140;
        ctx.drawImage(image, -length / 2, -height, length, height);
        ctx.shadowColor = 'transparent';
        glow(ctx, -length * 0.38, -height * 0.78, 0.52 + 0.08 * Math.sin(game.combatTick * 0.2 + x), '#ffba4a72');
        ctx.restore();
      }
    }
  }

  // 地面按纵深投影，立绘独立保持宽高比，以脚下的影子为锚点。
  private sprite(sheet: HTMLImageElement, frame: number, size: number, flip: boolean, flash: number) {
    const ctx = this.ctx;
    const side = sheet === art.warden ? 320 : 192;
    const columns = sheet.width / side;
    const sourceX = (frame % columns) * side;
    const sourceY = Math.floor(frame / columns) * side;
    ctx.save();
    ctx.scale(flip ? -1 : 1, this.depthScale);
    if (flash) ctx.filter = `brightness(${1 + flash * 0.16}) saturate(0.6)`;
    ctx.drawImage(sheet, sourceX, sourceY, side, side, -size / 2, -size, size, size);
    ctx.restore();
  }

  private drawEnemy(game: Simulation, slot: number, locked: boolean) {
    const ctx = this.ctx;
    const pool = game.enemies;
    const kind = pool.kind[slot];
    const boss = kind === 3;
    const state = pool.state[slot];
    const broken = state >= 4;
    const winding = state === 1;
    const moving = pool.vx[slot] !== 0 || pool.vz[slot] !== 0;
    const size = [1.48, 1.52, 1.76, 2.94][kind];
    const time = game.combatTick + slot * 7;
    const step = moving && time % 24 < 12;
    let frame = step ? 1 : 0;
    if (boss) frame = wardenFrame(game, slot, step);
    else if (winding || (kind === 1 && state === 2)) frame = 2;
    ctx.save();
    ctx.translate(pool.x[slot], pool.z[slot]);
    glow(ctx, 0, 0, size * 0.58, '#000716ff');
    if (winding) glow(ctx, 0, 0, size * 0.62, enemyTypes[kind].color + 'a0');
    if (boss && pool.hp[slot] < pool.maxHp[slot] / 2) ring(ctx, 1.04, '#ff602eb3', 0.08);
    if (locked) {
      ctx.save();
      const radius = pool.radius[slot] + 0.22;
      ring(ctx, radius, '#d7aa60cc', 0.052);
      ctx.fillStyle = '#ffe0a3';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(radius - 0.08, -0.04, 0.2, 0.08);
        ctx.rotate(Math.PI / 2);
      }
      ctx.restore();
    }
    ctx.save();
    ctx.translate(0, pool.radius[slot] * 0.84 - (kind === 1 ? 0.16 + Math.sin(time / 13) * 0.09 : 0));
    let flash = pool.flash[slot];
    if (broken && boss) {
      ctx.filter = `brightness(${0.68 + flash * 0.035}) saturate(0.4)`;
      flash = 0;
    } else if (broken) {
      ctx.rotate(-0.2);
      ctx.scale(1, 0.66);
    }
    this.sprite(boss ? art.warden : art.enemies, boss ? frame : kind * 3 + frame, size, pool.facingX[slot] > 0, flash);
    ctx.restore();
    const y = Math.max(-0.7 - pool.z[slot], -size * this.depthScale * (boss ? 0.96 : 1));
    if (pool.mark[slot]) drawMark(ctx, game, slot, y, this.depthScale);
    if (broken) {
      ctx.translate(0, -size * 0.42 * this.depthScale);
      glow(ctx, 0, 0, 0.86, '#ffc53e');
      ctx.scale(1, this.depthScale);
      ring(ctx, 0.28 + Math.sin(time / 6) * 0.04, '#ffe590', 0.028);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#fff9c5';
      ctx.fillRect(-0.12, -0.12, 0.24, 0.24);
    } else {
      const width = boss ? 1.95 : 1.03;
      ctx.fillStyle = '#0c1117dc';
      ctx.fillRect(-width / 2 - 0.04, y - 0.06, width + 0.08, boss ? 0.17 : 0.26);
      if (!boss) {
        ctx.fillStyle = '#ec7654';
        ctx.fillRect(-width / 2, y, width * pool.hp[slot] / pool.maxHp[slot], 0.066);
      }
      ctx.fillStyle = '#ffda7a';
      ctx.fillRect(-width / 2, boss ? y : y + 0.1, width * pool.poise[slot] / pool.maxPoise[slot], boss ? 0.074 : 0.044);
    }
    ctx.restore();
  }

  private drawPlayer(game: Simulation) {
    const ctx = this.ctx;
    const { player, input, swing, skill, dashTicks, chargeTicks, riposteTicks } = game;
    const dx = riposteTicks ? game.riposteX - player.x[0] : input.aimX;
    const dz = riposteTicks ? game.riposteZ - player.z[0] : input.aimZ;
    const action = skill ?? swing;
    const facing = action ? Math.cos(action.angle) : dx;
    // 翻滚末帧 dashTicks 已归零，战技和普攻也能高速位移。
    const rolling = dashTicks > 0 || (!action && Math.hypot(player.vx[0], player.vz[0]) > 5);
    const flip = (rolling ? player.vx[0] : facing) < 0;
    const frame = rolling ? rollFrame(dashTicks) : heroFrame(game, flip);
    const lunging = skill && (skill.kind === 'fang' || skill.kind === 'return');
    if (dashTicks || lunging) {
      for (const effect of game.visuals) {
        if (effect.kind !== 'afterimage') continue;
        const elapsed = game.combatTick - effect.born;
        // 追猎和回锋会提前启动下一次位移，只取当前招式留下的姿势。
        if (lunging ? skill.age - elapsed < skillMoves[skill.kind].startup : dashTicks + elapsed >= ROLL_TICKS) continue;
        const pose = lunging ? skillFrame(skill.kind, skill.age - elapsed) : rollFrame(dashTicks + elapsed);
        ctx.save();
        ctx.translate(effect.x, effect.z + 0.38);
        ctx.globalAlpha = (1 - elapsed / effect.duration) * (lunging ? 0.28 : 0.2 * Math.min(1, dashTicks / 5));
        if (lunging) glow(ctx, 0, -0.6, 1, '#f70034');
        this.sprite(art.hero, pose, heroSize, flip, 0);
        ctx.restore();
      }
    }
    ctx.save();
    ctx.translate(player.x[0], player.z[0]);
    glow(ctx, 0, 0, 0.88, '#020712');
    ring(ctx, 0.54, game.empoweredTicks ? '#ffcf53' : '#b4ffffbf', 0.035);
    if (game.returnTicks) ring(ctx, 0.7, '#ff3556', 0.074, game.returnTicks / RETURN_TICKS);
    if (chargeTicks) {
      glow(ctx, 0, -0.5, 1.45, '#66effa88');
      ring(ctx, 0.83, chargeTicks === 60 ? '#ffdd7c' : '#adffff', 0.07, chargeTicks / 60);
    }
    if (game.dashCooldown) {
      ctx.fillStyle = '#0a1722';
      ctx.fillRect(-0.45, 0.64, 0.9, 0.1);
      ctx.fillStyle = '#5fd5c3';
      ctx.fillRect(-0.45, 0.64, 0.9 * (1 - game.dashCooldown / 48), 0.1);
    }
    if (skill?.kind === 'dragon') drawDragon(ctx, game, skill, this.depthScale, 'head');
    ctx.save();
    ctx.translate(0, 0.38);
    this.sprite(art.hero, frame, heroSize, flip, player.flash[0]);
    ctx.restore();
    if (!rolling && !game.staggerTicks && skill?.kind !== 'dragon') {
      this.drawWeapon(game, frame, flip, Math.atan2(dz, dx));
    }
    ctx.restore();
  }

  private drawWeapon(game: Simulation, frame: number, flip: boolean, aim: number) {
    const ctx = this.ctx;
    const { swing, skill, chargeTicks, riposteTicks } = game;
    const action = swing ?? skill;
    const sword = game.weapon === 'greatsword' || riposteTicks > 0 || !!skill;
    const image = sword ? art[`${game.discipline}-blade`] : art.focus;
    const handX = (flip ? -1 : 1) * (grip[frame][0] - 96) * heroSize / 192;
    const handZ = this.gripZ(frame);
    const thrust = Math.max(0, 1 - Math.abs(riposteTicks - RIPOSTE_TICKS / 2) / 8) * 0.65;
    const reach = (sword ? 1.58 : 1.02) + thrust - game.recoilTicks * 0.024;
    let dx = Math.cos(aim) * reach;
    let dz = Math.sin(aim) * reach;
    if (skill?.kind === 'frost') {
      const { startup, active, recovery } = skillMoves.frost;
      const lift = Math.min(1, (skill.age + 1) / (startup - 2));
      const slam = Math.max(0, Math.min(1, (skill.age - startup + 2) / 3));
      const settle = Math.max(0, (skill.age - startup - active) / recovery);
      const pitch = lift * (-1.85 + slam * 1.93);
      dx = (flip ? -1 : 1) * Math.cos(pitch) * reach * (1 - settle) + Math.cos(skill.angle) * reach * settle;
      dz = Math.sin(pitch) * reach * this.depthScale * (1 - settle) + Math.sin(skill.angle) * reach * settle;
    } else if (action) {
      // 刀光以站姿握点的高度投影，举剑、落膝时剑尖仍在同一条判定弧上。
      const arcZ = this.gripZ(0);
      const angle = 'move' in action ? swingAngle(action) : fangAngle(action);
      // 刻誓延长的是剑气，实体剑尖仍停在原本的距离。
      let radius = 'move' in action ? swordMoves[game.discipline][action.move].reach : skillMoves[action.kind].reach;
      if (swing?.motion === 'thrust') {
        const frame = swing.age - swing.startup;
        if (frame < 0) radius = reach - 0.38 * swing.age / swing.startup;
        else if (frame >= swing.active) radius -= (radius - reach) * (frame - swing.active) / swing.recovery;
      }
      if (swing) {
        ctx.save();
        ctx.translate(0, arcZ);
        drawSlash(ctx, swing, game.discipline);
        ctx.restore();
      }
      dx = Math.cos(angle) * radius - handX;
      dz = Math.sin(angle) * radius + arcZ - handZ;
    }
    ctx.translate(handX, handZ);
    ctx.scale(1, this.depthScale);
    ctx.rotate(Math.atan2(dz / this.depthScale, dx));
    const length = Math.hypot(dx, dz / this.depthScale) / 0.88;
    const width = (sword ? 1.72 : 1.25) * image.height / image.width;
    if (flip && sword) ctx.scale(1, -1);
    ctx.drawImage(image, -length * 0.12, -width / 2, length, width);
    if (skill) glow(ctx, length * 0.8, 0, 0.58, skill.kind === 'frost' ? '#a3ffffac' : '#ff072fb3');
    if (sword && !action && (game.finisherReady || game.dragonReady)) {
      glow(ctx, length * 0.8, 0, 0.64, game.finisherReady ? '#97f3ff' : '#ff751e');
    }
    if (chargeTicks || !sword || game.empoweredTicks) {
      glow(ctx, length * 0.79, 0, 0.36 + chargeTicks / 160, sword ? '#ffe9aa' : '#8bfaff');
    }
  }
}
