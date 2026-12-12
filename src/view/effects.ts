import { canStand } from '../content/rooms';
import type { Discipline } from '../content/skills';
import { swingAngle, swordMoves, type SwordSwing } from '../content/weapons';
import { FIXED_DELTA, type Simulation } from '../engine/simulation';

type Context = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export function glow(ctx: Context, x: number, z: number, radius: number, color: string) {
  const light = ctx.createRadialGradient(x, z, 0, x, z, radius);
  light.addColorStop(0, color);
  light.addColorStop(1, 'transparent');
  ctx.fillStyle = light;
  ctx.fillRect(x - radius, z - radius, radius * 2, radius * 2);
}

export function ring(ctx: Context, radius: number, color: string, width: number, progress = 1) {
  ctx.beginPath();
  ctx.arc(0, 0, radius, -Math.PI / 2, TAU * progress - Math.PI / 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

export function drawAtmosphere(ctx: Context, game: Simulation) {
  const time = game.combatTick / 60;
  const ember = game.room.id === 'ember-vault';
  const snow = game.room.id === 'shield-court';
  const color = snow ? '#effaff' : ember ? '#ff964b' : '#ffdc83';
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let index = 0; index < 52; index++) {
    const phase = index * 17.17 + time;
    const x = (index * 7.83) % 22 - 1 + Math.sin(phase * 0.6) * 0.31;
    let z = (index * 4.29 + time * (0.35 + (index % 5) * 0.17)) % 20 - 2;
    if (ember) z = 15 - z;
    ctx.globalAlpha = 0.38 + Math.sin(phase * 2) * 0.32;
    glow(ctx, x, z, 0.14, color + '88');
    ctx.fillStyle = color;
    ctx.fillRect(x, z, 0.034, 0.065);
  }
  for (const x of [0.15, 19.85]) {
    for (const z of [4.5, 10.4]) {
      glow(ctx, x, z, 1.7 + Math.sin(time * 6 + x + z) * 0.17, ember ? '#ff670048' : '#39dbf338');
    }
  }
  ctx.restore();
}

export function drawZones(ctx: Context, game: Simulation) {
  for (const zone of game.zones) {
    const { radius, x, z } = zone;
    const active = game.combatTick >= zone.startsAt;
    const color = active ? '#ff6542' : '#da8bff';
    ctx.save();
    ctx.translate(x, z);
    if (zone.kind === 'trail') {
      ctx.globalAlpha = (zone.endsAt - game.combatTick) / (zone.endsAt - zone.startsAt);
      glow(ctx, 0, 0, radius, '#ff7c29');
      ring(ctx, radius, '#ffcd6e88', 0.032);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.fillStyle = color + (active ? '75' : '38');
      ctx.fill();
      ring(ctx, radius, color, 0.055);
      ring(ctx, radius - 0.1, '#fff4df', 0.02);
      if (!active) ring(ctx, radius * (1 - (zone.startsAt - game.combatTick) / 60), color, 0.06);
      else glow(ctx, 0, 0, radius, '#ffe08b');
      ctx.rotate(game.combatTick / 50);
      ctx.fillStyle = '#fff2d9';
      for (let index = 0; index < 8; index++) {
        ctx.rotate(TAU / 8);
        ctx.fillRect(radius - 0.17, -0.025, 0.26, 0.05);
      }
    }
    ctx.restore();
  }
}

export function drawWarning(ctx: Context, game: Simulation, slot: number) {
  const pool = game.enemies;
  const kind = pool.kind[slot];
  const state = pool.state[slot];
  const pattern = pool.attack[slot] % 3;
  const guard = kind === 2;
  const fan = kind === 3 && pattern === 2;
  if (state > 2 || kind === 1 || (kind === 3 && pattern === 1)) return;
  ctx.save();
  ctx.translate(pool.x[slot], pool.z[slot]);
  ctx.rotate(Math.atan2(pool.facingZ[slot], pool.facingX[slot]));
  if (guard) {
    ctx.beginPath();
    ctx.arc(0, 0, 0.69, -Math.PI / 3, Math.PI / 3);
    ctx.strokeStyle = '#a7e6ff';
    ctx.lineWidth = 0.09;
    ctx.stroke();
  }
  if (state === 1) {
    const progress = 1 - pool.timer[slot] / (guard ? 38 : 48);
    ctx.strokeStyle = '#ffb061';
    ctx.lineWidth = 0.045;
    ctx.fillStyle = `rgba(254,83,22,${0.14 + progress * 0.26})`;
    ctx.beginPath();
    if (guard || fan) {
      const angle = guard ? Math.acos(0.2) : 4 * 0.22;
      const radius = guard ? 2.5 : 7;
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, -angle, angle);
      ctx.closePath();
      ctx.fill();
      if (fan) {
        for (let ray = -3; ray <= 3; ray++) {
          ctx.moveTo(0, 0);
          ctx.lineTo(radius * Math.cos(ray * 0.22), radius * Math.sin(ray * 0.22));
        }
      }
      ctx.stroke();
    } else {
      // 冲撞会在墙前停下，预告沿已锁定的方向截到同一处。
      let length = 0;
      const radius = pool.radius[slot];
      for (let tick = 1; tick <= 40; tick++) {
        const next = tick * 10 * FIXED_DELTA;
        const x = pool.x[slot] + pool.facingX[slot] * next;
        const z = pool.z[slot] + pool.facingZ[slot] * next;
        if (!canStand(game.room, x, z, radius)) break;
        length = next;
      }
      ctx.rect(0, -radius, length, radius * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#ffe5ac';
      for (let x = 0.5 + (progress * 3) % 1; x < length; x++) {
        ctx.beginPath();
        ctx.moveTo(x - 0.2, -0.21);
        ctx.lineTo(x, 0);
        ctx.lineTo(x - 0.2, 0.21);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

export function drawSlash(ctx: Context, swing: SwordSwing, discipline: Discipline) {
  const { startup, active, reach, motion } = swing;
  const frame = swing.age - startup;
  const heavy = swing.move >= 2;
  const trail = heavy ? 6 : 4;
  if (frame < 0 || frame >= active + trail) return;
  const age = Math.min(swing.age, startup + active - 1);
  const start = swingAngle(swing, Math.max(startup - 1, swing.age - trail - 1));
  const end = swingAngle(swing, age);
  const reverse = end < start;
  const tint = { frost: '#73e1ff', dragon: '#ff8524', fang: '#ff1746' }[discipline];
  ctx.save();
  ctx.globalAlpha *= Math.min(1, (active + trail - frame) / (trail + 1));
  ctx.globalCompositeOperation = 'lighter';
  if (motion === 'thrust') {
    ctx.rotate(end);
    const fire = ctx.createLinearGradient(0, 0, reach, 0);
    fire.addColorStop(0, '#d2280000');
    fire.addColorStop(0.67, '#ff5a21af');
    fire.addColorStop(1, '#ffefac');
    ctx.fillStyle = fire;
    for (const side of [-1, 1]) {
      const width = Math.sin(swing.arc / 2) * reach * side;
      ctx.beginPath();
      ctx.moveTo(0, width * 0.4);
      ctx.quadraticCurveTo(reach * 0.45, width, reach, 0);
      ctx.quadraticCurveTo(reach * 0.58, width * 0.52, 0, 0);
      ctx.fill();
    }
    glow(ctx, reach, 0, 0.62, '#ffad38');
    ctx.restore();
    return;
  }
  const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
  fill.addColorStop(discipline === 'fang' ? 0.68 : 0.34, 'transparent');
  fill.addColorStop(0.86, tint + (heavy ? 'ae' : '73'));
  fill.addColorStop(0.98, tint);
  fill.addColorStop(1, '#fff7cd');
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, reach, start, end, reverse);
  ctx.fill();
  ctx.strokeStyle = '#fffbe6';
  ctx.lineWidth = heavy ? 0.062 : 0.038;
  ctx.beginPath();
  ctx.arc(0, 0, reach, start, end, reverse);
  ctx.stroke();
  glow(ctx, Math.cos(end) * reach, Math.sin(end) * reach, 0.43, tint);
  if (discipline === 'fang') {
    ctx.strokeStyle = '#ff2758';
    ctx.lineWidth = 0.046;
    ctx.beginPath();
    ctx.arc(0, 0, reach * 0.79, start, end, reverse);
    ctx.stroke();
  }
  if (swing.move === 2) {
    const extended = reach > swordMoves[discipline][2].reach;
    if (extended) {
      ctx.strokeStyle = '#ffcf68';
      ctx.lineWidth = 0.042;
      ctx.beginPath();
      ctx.arc(0, 0, reach - 0.14, start, end, reverse);
      ctx.stroke();
    }
    for (let index = 0; index < 14; index++) {
      const angle = start + (end - start) * index / 14;
      const radius = reach * (0.83 + (index % 3) * 0.057);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (motion === 'crush') crystal(ctx, x, z, 0.18 + index % 4 * 0.09, angle + Math.PI / 2);
      else glow(ctx, x, z - 0.04 * (index % 5), 0.1 + (index % 3) * 0.08, tint);
    }
  }
  ctx.restore();
}

// 同一块六棱冰晶用于地刺、冻结与碎裂。局部原点是根部，尖端在上。
export function crystal(ctx: Context, x: number, z: number, size: number, tilt: number) {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(tilt);
  ctx.scale(size, size);
  const face = ctx.createLinearGradient(-0.08, -1, 0.06, 0);
  face.addColorStop(0, '#f4ffff');
  face.addColorStop(0.28, '#77ebff');
  face.addColorStop(0.76, '#167fb6');
  face.addColorStop(1, '#123859');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.moveTo(0, -1);
  ctx.lineTo(0.19, -0.53);
  ctx.lineTo(0.13, -0.03);
  ctx.lineTo(-0.04, 0.05);
  ctx.lineTo(-0.21, -0.06);
  ctx.lineTo(-0.16, -0.67);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#82eeff';
  ctx.lineWidth = 0.016;
  ctx.stroke();
  ctx.fillStyle = '#093671b3';
  ctx.beginPath();
  ctx.moveTo(0, -1);
  ctx.lineTo(0.19, -0.53);
  ctx.lineTo(0.13, -0.03);
  ctx.lineTo(-0.04, 0.05);
  ctx.lineTo(0.03, -0.47);
  ctx.fill();
  ctx.fillStyle = '#edffffca';
  ctx.beginPath();
  ctx.moveTo(0, -1);
  ctx.lineTo(-0.11, -0.65);
  ctx.lineTo(0.03, -0.47);
  ctx.lineTo(-0.16, -0.59);
  ctx.lineTo(-0.17, -0.26);
  ctx.lineTo(-0.16, -0.67);
  ctx.fill();
  ctx.restore();
}

function drop(ctx: Context, size: number, color: string) {
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.bezierCurveTo(size, 0.25 * size, 0.55 * size, size, 0, size);
  ctx.bezierCurveTo(-0.55 * size, size, -size, 0.25 * size, 0, -size);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#ffeeaf';
  ctx.lineWidth = size * 0.1;
  ctx.stroke();
}

export function drawMark(ctx: Context, game: Simulation, slot: number, barY: number, depth: number) {
  const { enemies, discipline, combatTick } = game;
  ctx.save();
  ctx.scale(1, depth);
  ctx.globalAlpha *= Math.min(1, enemies.markTicks[slot] / 15);
  if (discipline === 'fang') {
    ctx.translate(-0.28, barY / depth - 0.26);
    for (let index = 0; index < 3; index++) {
      const filled = index < enemies.mark[slot];
      if (filled) glow(ctx, 0, 0, 0.4, '#ff0727');
      drop(ctx, 0.16, filled ? '#ff2241' : '#220b17');
      ctx.translate(0.28, 0);
    }
  } else if (discipline === 'frost') {
    glow(ctx, 0, -0.24, 0.9, '#1dbafaad');
    for (let index = -2; index <= 2; index++) {
      crystal(ctx, index * 0.17, 0.08, 0.28 + Math.abs(index) * 0.14, index * 0.28);
    }
  } else {
    ctx.translate(0, -0.44);
    glow(ctx, 0, 0, 0.75, '#ff4f09');
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#8a1806';
    ctx.fillRect(-0.19, -0.19, 0.38, 0.38);
    ctx.strokeStyle = '#ffd463';
    ctx.lineWidth = 0.04;
    ctx.strokeRect(-0.19, -0.19, 0.38, 0.38);
    ctx.rotate(-Math.PI / 4 + 0.24 * Math.sin(combatTick * 0.4));
    drop(ctx, 0.16, '#ffb51b');
  }
  ctx.restore();
}

function reaction(ctx: Context, kind: 'shatter' | 'ignite' | 'bleed', age: number) {
  const tint = { shatter: '#69edff', ignite: '#ff8308', bleed: '#ff123b' }[kind];
  const burst = 1 - (1 - age) ** 3;
  ctx.translate(0, -0.55);
  glow(ctx, 0, 0, 1.58, tint);
  ring(ctx, burst * 1.4, tint, 0.09 * (1 - age));
  for (let index = 0; index < 18; index++) {
    const angle = index * 2.4;
    const travel = (0.22 + burst) * (0.58 + index % 5 * 0.23);
    const x = Math.cos(angle) * travel;
    const z = Math.sin(angle) * travel + (kind === 'ignite' ? -age * 1.6 : age * age * 0.93);
    const size = (1 - age) * (0.21 + index % 4 * 0.09);
    if (kind === 'shatter') crystal(ctx, x, z, size, angle + age * 6);
    else {
      ctx.save();
      ctx.translate(x, z);
      ctx.rotate(kind === 'bleed' ? angle + Math.PI / 2 : x * 0.55);
      ctx.scale(0.48, 1);
      drop(ctx, size, kind === 'bleed' ? '#b4062c' : '#ffab23');
      ctx.restore();
    }
  }
  glow(ctx, 0, 0, 0.92 * (1 - age), '#fffbd9');
}

export function drawProjectiles(ctx: Context, game: Simulation) {
  const pool = game.bullets;
  for (let index = 0; index < pool.count; index++) {
    const slot = pool.active[index];
    const radius = pool.radius[slot];
    const color = ['#7beaff', '#ffde78', '#ff523e'][pool.kind[slot]];
    ctx.save();
    ctx.translate(pool.x[slot], pool.z[slot]);
    ctx.rotate(Math.atan2(pool.vz[slot], pool.vx[slot]));
    glow(ctx, 0, 0, radius * 3.6, color);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-radius * 4, 0);
    ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    glow(ctx, 0, 0, radius, '#ffffff');
    ctx.restore();
  }
  for (const effect of game.visuals) {
    if (effect.kind === 'afterimage') continue;
    const age = (game.combatTick - effect.born) / effect.duration;
    ctx.save();
    ctx.translate(effect.x, effect.z);
    ctx.globalAlpha = 1 - age;
    if (effect.kind === 'shatter' || effect.kind === 'ignite' || effect.kind === 'bleed') {
      reaction(ctx, effect.kind, age);
      ctx.restore();
      continue;
    }
    const size = effect.kind === 'death' ? 1.7 : 0.9;
    const color = effect.kind === 'block' ? '#9edbff' : '#ffcc6a';
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, 0, -0.4, 0.75, color);
    ctx.translate(0, -0.4);
    ring(ctx, size * age, color, 0.04);
    ctx.fillStyle = '#fff1aa';
    for (let ray = 0; ray < 13; ray++) {
      ctx.rotate(2.4);
      ctx.fillRect(size * (age + 0.2) * (1 + ray % 3 * 0.25), 0, 0.22, 0.04);
    }
    ctx.restore();
  }
}
