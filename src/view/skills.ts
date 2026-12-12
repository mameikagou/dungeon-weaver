import { canStand } from '../content/rooms';
import { skillMoves, type SkillAction } from '../content/skills';
import type { Simulation } from '../engine/simulation';
import { art } from './art';
import { crystal, glow, ring } from './effects';

type Context = CanvasRenderingContext2D;
const unit = (value: number) => Math.max(0, Math.min(1, value));

// 从脚下探到第一块墙砖。不能只检查终点，掩体背后可能也是空地。
function clearReach(game: Simulation, angle: number, reach: number) {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const steps = Math.ceil(reach * 10);
  for (let index = 1; index <= steps; index++) {
    const distance = reach * index / steps;
    if (!canStand(game.room, game.player.x[0] + dx * distance, game.player.z[0] + dz * distance, 0.05)) {
      return reach * (index - 1) / steps;
    }
  }
  return reach;
}

export function clipFan(ctx: Context, game: Simulation, skill: Pick<SkillAction, 'kind' | 'angle'>) {
  const { arc, reach } = skillMoves[skill.kind];
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let index = 0; index <= 64; index++) {
    const angle = skill.angle + arc * (index / 64 - 0.5);
    const distance = clearReach(game, angle, reach);
    ctx.lineTo(Math.cos(angle) * distance, Math.sin(angle) * distance);
  }
  ctx.closePath();
  ctx.clip();
}

function frost(ctx: Context, game: Simulation, skill: SkillAction, depth: number) {
  const { startup, active, recovery, reach, arc } = skillMoves.frost;
  const frame = skill.age - startup;
  if (frame < 0) {
    const lift = skill.age / startup;
    glow(ctx, 0, 0, 1.5, '#45dfffaa');
    ring(ctx, 1.2 - lift * 0.63, '#d8ffff', 0.024 + lift * 0.04, lift);
    return;
  }
  const front = reach * unit((frame + 1) / active);
  const fade = unit((active + recovery - frame) / recovery);
  ctx.globalAlpha = fade;
  glow(ctx, 0, 0, 1.65, '#bfffff');
  if (frame < 6) ring(ctx, 0.55 + frame * 0.17, '#caffff', 0.11 - frame * 0.016);
  const spires = [];
  for (let branch = -4; branch <= 4; branch++) {
    const angle = skill.angle + arc * branch / 9;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const limit = clearReach(game, angle, front);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let step = 1; step <= 6; step++) {
      const seed = Math.sin(step * 19.7 + branch * 8.3);
      const radius = step * 0.72 + seed * 0.18;
      const side = seed * Math.min(0.18, radius * 0.08);
      const x = dx * radius - dz * side;
      const z = dz * radius + dx * side;
      if (radius > limit || clearReach(game, Math.atan2(z, x), radius) < radius) break;
      ctx.lineTo(x, z);
      if (step < 3 && branch % 2) continue;
      const eruption = unit(0.17 + (frame + 1 - radius * active / reach) * 0.55);
      const size = (0.43 + step * 0.11 + seed * 0.24) * eruption * Math.sqrt(fade);
      spires.push({ x, z, size, tilt: dx * 0.63 + seed * 0.22 });
    }
    ctx.lineTo(dx * limit, dz * limit);
    ctx.lineWidth = 0.11;
    ctx.strokeStyle = '#1176afbe';
    ctx.stroke();
    ctx.lineWidth = 0.028;
    ctx.strokeStyle = '#d6ffff';
    ctx.stroke();
    glow(ctx, dx * limit, dz * limit, 0.68, '#8cefffaf');
  }
  spires.sort((a, b) => a.z - b.z);
  for (const { x, z, size, tilt } of spires) {
    ctx.save();
    ctx.translate(x, z);
    glow(ctx, 0, 0, 0.78, '#5cdeff8c');
    ctx.scale(1, depth);
    crystal(ctx, 0, 0, size, tilt);
    crystal(ctx, -0.12, 0.04, size * 0.57, tilt - 0.57);
    glow(ctx, 0, 0, 0.34, '#c3ffffe0');
    const drift = (frame * 0.057 + Math.abs(x + z)) % 1;
    ctx.fillStyle = '#e4ffff';
    ctx.fillRect(tilt * drift, -size * drift - 1.3 * drift, 0.045, 0.075);
    ctx.restore();
  }
}

function breath(ctx: Context, age: number, mouth: number) {
  const { reach, arc } = skillMoves.dragon;
  const length = reach - mouth;
  const spread = reach * Math.sin(arc / 2);
  ctx.translate(mouth, 0);
  const pulse = (age % 6) / 6;
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, -0.13, 0, 0.66 - 0.23 * pulse, '#ffb11d');
  ctx.globalCompositeOperation = 'source-over';
  const flame = ctx.createLinearGradient(0, 0, length, 0);
  flame.addColorStop(0, '#ffffd6');
  flame.addColorStop(0.21, '#ffed81');
  flame.addColorStop(0.57, '#ff9e10eb');
  flame.addColorStop(0.82, '#f54808b6');
  flame.addColorStop(1, '#ef380900');
  // 火团从口中向外翻卷，靠近边缘时变暗消散。
  for (let index = 0; index < 32; index++) {
    const travel = (index * 0.618 + age * 0.047) % 1;
    const sway = Math.sin(index * 13 + travel * 3);
    const z = spread * Math.sin(index * 3.66) * travel * 0.74;
    const x = (Math.sqrt(reach * reach - z * z) - mouth) * travel * 0.95;
    const radius = Math.sin(travel * Math.PI) * 0.7 + 0.21;
    ctx.globalAlpha = unit((1 - travel) * 4);
    const plume = ctx.createRadialGradient(x, z, 0, x, z, radius);
    plume.addColorStop(0, '#ffbc21');
    plume.addColorStop(0.43, '#f8570a9b');
    plume.addColorStop(1, '#ed340000');
    ctx.fillStyle = plume;
    ctx.beginPath();
    ctx.arc(x, z, radius, 0, 2 * Math.PI);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - radius * 0.7, z);
    ctx.quadraticCurveTo(x, z + sway * radius, x + radius * 0.8, z - 0.18 * sway);
    ctx.quadraticCurveTo(x, z + sway * radius * 0.56, x - radius * 0.7, z);
    ctx.fillStyle = '#ffbf36b0';
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // 每束有独立的焰尖和波峰，同一条曲线上的亮芯随气流前移。
  for (let index = 0; index < 15; index++) {
    const lane = ((index * 7) % 15 - 7) / 7;
    const phase = age * 0.31 + index * 2.45;
    const bend = Math.sin(phase) * 0.31;
    const x = length * (0.86 + 0.14 * Math.cos(phase * 0.67) - 0.11 * lane * lane);
    const z = spread * lane * (0.85 + 0.14 * Math.cos(phase));
    const width = 0.16 + 0.09 * Math.cos(phase * 0.83);
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-0.27, lane * 0.06);
    ctx.bezierCurveTo(x * 0.37, -bend - width, x * 0.51, z + bend - width, x, z);
    ctx.bezierCurveTo(x * 0.66, z + bend + width, x * 0.34, -bend + width, -0.27, lane * 0.06);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'lighter';
  for (let index = 0; index < 56; index++) {
    const progress = (index * 0.618 + age * (0.035 + index % 5 * 0.006)) % 1;
    const z = (Math.sin(index * 17) + 0.09 * Math.sin(age * 0.4 + index)) * spread * progress ** 1.35;
    const x = (Math.sqrt(reach * reach - z * z) - mouth) * progress;
    ctx.save();
    ctx.globalAlpha = unit((1 - progress) * 8);
    ctx.translate(x, z);
    ctx.rotate(Math.atan2(z, x));
    if (index % 3 === 0) glow(ctx, 0, 0, 0.23 + progress * 0.37, '#ff7607c4');
    ctx.fillStyle = index % 3 === 0 ? '#ffb323' : '#fff8a9';
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.045 + 0.19 * (index % 4) / 3, 0.012 + 0.021 * progress, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function drawDragon(ctx: Context, game: Simulation, skill: SkillAction, depth: number, layer: 'head' | 'fire') {
  const { startup, active, recovery, reach } = skillMoves.dragon;
  const frame = skill.age - startup;
  const intensity = unit(Math.min((skill.age + 1) / startup, (active + recovery - frame) / recovery));
  const { angle } = skill;
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  // 贴身时收颈，留出敌人的脸、印记和起手动作。
  const { player, enemies } = game;
  let distance = clearReach(game, angle, reach);
  for (const slot of enemies.active.subarray(0, enemies.count)) {
    const x = enemies.x[slot] - player.x[0];
    const z = enemies.z[slot] - player.z[0];
    const forward = dx * x + dz * z;
    if (forward > 0) distance = Math.min(distance, forward + Math.abs(dx * z - dz * x));
  }
  const mouth = Math.min(distance * 0.72, (2.16 + Math.max(0, dz) * 0.59) * (0.58 + 0.42 * intensity));
  const lift = (0.68 - 0.32 * Math.max(0, dz) + 0.038 * Math.sin(skill.age * 0.34) + 0.86 * unit(1 - distance / 1.6)) * depth;
  const size = Math.min(2.63, 1.13 + mouth * 0.8) * (0.52 + intensity * 0.48);
  const jaw = frame < -6 || frame >= active + 6 ? 0 : frame < 0 || frame >= active ? 1 : 2;
  if (layer === 'fire') {
    if (jaw !== 2) return;
    // 在地面扇形内裁切。嘴口抬高，焰尾逐渐落回实际射程处。
    const slope = Math.min(lift / (reach - mouth), 0.34);
    ctx.transform(1, dx * slope, 0, 1 + dz * slope, 0, -mouth * slope - lift);
    clipFan(ctx, game, skill);
    ctx.rotate(angle);
    breath(ctx, frame, mouth);
    return;
  }
  ctx.save();
  ctx.globalAlpha = unit(intensity * 1.6);
  ctx.translate(dx * mouth, dz * mouth - lift);
  // 以嘴为轴。先在屏幕空间左右镜像，再抬头或低头，保留头冠在上。
  ctx.scale(dx < 0 ? -1 : 1, depth);
  ctx.rotate(Math.atan2(dz / depth, Math.abs(dx)));
  glow(ctx, -size * 0.36, 0, size * 0.7, '#ff780990');
  ctx.drawImage(art['dragon-head'], jaw * 384, 0, 384, 384, -0.83 * size, -0.53 * size, size, size);
  if (jaw) {
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, -size * 0.08, 0, 0.51, '#ffcb36');
  }
  ctx.restore();
}

function fangDirection(skill: SkillAction) {
  return (Math.cos(skill.angle) < 0 ? -1 : 1) * (skill.kind === 'return' ? -1 : 1);
}

export function fangAngle(skill: SkillAction) {
  const { startup, active, recovery, arc } = skillMoves[skill.kind];
  const frame = skill.age - startup;
  const direction = fangDirection(skill);
  if (frame < 0) return skill.angle - direction * arc / 2 * skill.age / startup;
  const sweep = unit((frame + 1) / active) - 0.5;
  return skill.angle + direction * arc * sweep * unit((active + recovery - frame) / recovery);
}

function fang(ctx: Context, game: Simulation, skill: SkillAction, handZ: number) {
  const { startup, active, recovery, reach, arc } = skillMoves[skill.kind];
  const frame = skill.age - startup;
  if (frame < 0) {
    glow(ctx, 0, handZ, 1.56, '#dc052eef');
    return;
  }
  ctx.translate(0, handZ);
  clipFan(ctx, game, skill);
  const end = fangAngle({ ...skill, age: Math.min(skill.age, startup + active - 1) });
  ctx.rotate(end);
  ctx.scale(1, fangDirection(skill));
  const span = arc * unit((frame + 1) / active);
  ctx.globalAlpha = unit(1 - (frame - active + 1) * 1.6 / recovery);
  const edge = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
  edge.addColorStop(0.42, '#51011900');
  edge.addColorStop(0.72, '#810120dc');
  edge.addColorStop(0.91, '#ee093c');
  edge.addColorStop(0.98, '#ffa05d');
  edge.addColorStop(1, '#fff5c6');
  ctx.fillStyle = edge;
  ctx.beginPath();
  ctx.arc(0, 0, reach, -span, 0);
  for (let index = 0; index <= 25; index++) {
    const t = index / 25;
    const radius = reach * (0.46 + 0.54 * t ** 1.8);
    ctx.lineTo(radius * Math.cos(-span * t), radius * Math.sin(-span * t));
  }
  ctx.fill();
  for (let index = 0; index < 19; index++) {
    const radius = reach * (0.65 + 0.33 * ((index * 0.618) % 1));
    const trail = span * ((index * 0.342 + frame * 0.065) % 1);
    ctx.strokeStyle = index % 3 === 0 ? '#ffecad' : '#ff4160';
    ctx.lineWidth = index % 3 === 0 ? 0.022 : 0.046;
    ctx.beginPath();
    ctx.arc(0, 0, radius, -trail, Math.min(0, -trail + 0.04 + index % 5 * 0.072));
    ctx.stroke();
  }
  glow(ctx, reach - 0.1, 0, 0.64, '#ffce67');
}

export function drawSkill(ctx: Context, game: Simulation, depth: number, handZ: number) {
  const { skill, player } = game;
  if (!skill) return;
  ctx.save();
  ctx.translate(player.x[0], player.z[0]);
  if (skill.kind === 'frost') frost(ctx, game, skill, depth);
  else if (skill.kind === 'dragon') drawDragon(ctx, game, skill, depth, 'fire');
  else fang(ctx, game, skill, handZ);
  ctx.restore();
}
