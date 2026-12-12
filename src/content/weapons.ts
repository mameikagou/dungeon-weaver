import type { Discipline } from './skills';

const heavy = { name: '蓄力重斩', startup: 12, active: 10, recovery: 24, damage: 90, poise: 18, cost: 28, reach: 2.6, arc: 2.8 };

type SwordMove = typeof heavy & { motion?: 'crush' | 'thrust' | 'retreat' };

export const swordMoves: Record<Discipline, SwordMove[]> = {
  frost: [
    { name: '横斩', startup: 8, active: 6, recovery: 12, damage: 60, poise: 12, cost: 14, reach: 2.1, arc: 2.2 },
    { name: '回斩', startup: 9, active: 6, recovery: 14, damage: 70, poise: 15, cost: 16, reach: 2.2, arc: 2.6 },
    { name: '坠钟', motion: 'crush', startup: 13, active: 8, recovery: 18, damage: 100, poise: 25, cost: 22, reach: 2.5, arc: 2.8 },
    heavy,
  ],
  dragon: [
    { name: '突刺', motion: 'thrust', startup: 9, active: 6, recovery: 11, damage: 60, poise: 10, cost: 14, reach: 2.45, arc: 0.68 },
    { name: '挑焰', startup: 7, active: 6, recovery: 11, damage: 56, poise: 10, cost: 13, reach: 2.15, arc: 2.45 },
    { name: '燎原', startup: 11, active: 9, recovery: 16, damage: 84, poise: 18, cost: 19, reach: 2.55, arc: 3.75 },
    heavy,
  ],
  fang: [
    { name: '割月', startup: 4, active: 4, recovery: 8, damage: 32, poise: 6, cost: 8, reach: 1.7, arc: 1.9 },
    { name: '反挑', startup: 5, active: 4, recovery: 8, damage: 36, poise: 6, cost: 9, reach: 1.85, arc: 2.2 },
    { name: '留痕', motion: 'retreat', startup: 7, active: 6, recovery: 13, damage: 56, poise: 10, cost: 13, reach: 2.1, arc: 2.7 },
    heavy,
  ],
};

export type Weapon = 'greatsword' | 'focus';
export interface SwordSwing extends Omit<SwordMove, 'cost'> {
  move: number;
  age: number;
  angle: number;
}

export function swingAngle(swing: SwordSwing, age = swing.age): number {
  if (swing.motion === 'thrust') return swing.angle;
  const { startup, active, recovery, arc } = swing;
  const direction = swing.move === 1 ? -1 : 1;
  if (age < startup) return swing.angle - direction * arc / 2 * age / (startup - 1);
  if (age >= startup + active) return swing.angle + direction * arc / 2 * (1 - (age - startup - active) / recovery);
  return swing.angle + direction * ((age - startup + 1) / active - 0.5) * arc;
}

export const STAMINA_MAX = 100;
export const ROLL_COST = 24;
export const ROLL_TICKS = 18;
export const STAMINA_DELAY = 45;
