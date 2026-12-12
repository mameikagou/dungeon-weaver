import { SeededRNG } from '../engine/random';
import { dungeonRooms } from './rooms';
import type { Discipline } from './skills';

export interface FireContext {
  shots: number;
  damage: number;
  speed: number;
}
export interface BulletContext {
  bounce: number;
  bounceBoost: number;
}
export interface DashContext {
  trail: boolean;
  empower: boolean;
}
export interface KillContext {
  distance: number;
  resetDash: boolean;
}

export interface Boon {
  id: string;
  name: string;
  route: '弹幕' | '突进' | '近战' | '战技';
  description: string | Record<Discipline, string>;
  discipline?: Discipline;
  onFire?: (context: FireContext) => void;
  onSpawnBullet?: (context: BulletContext) => void;
  onDash?: (context: DashContext) => void;
  onKill?: (context: KillContext) => void;
}

export const boons: readonly Boon[] = [
  {
    id: 'split-shot',
    name: '分岔之光',
    route: '弹幕',
    description: '灵弹普射与蓄力射击各多发射 2 枚散射灵弹。',
    onFire: (context) => {
      context.shots += 2;
    },
  },
  {
    id: 'trail',
    name: '烬行',
    route: '突进',
    description: '翻滚留下持续 1 秒的燃烧轨迹，敌人每 0.25 秒受到 12 点伤害。',
    onDash: (context) => {
      context.trail = true;
    },
  },
  {
    id: 'bounce',
    name: '回声石',
    route: '弹幕',
    description: '灵弹撞墙时最多反弹 2 次。',
    onSpawnBullet: (context) => {
      context.bounce = 2;
    },
  },
  {
    id: 'dash-shot',
    name: '破晓',
    route: '突进',
    description: '翻滚后 2 秒内，下一次普攻或蓄力攻击的基础伤害翻倍。',
    onDash: (context) => {
      context.empower = true;
    },
  },
  {
    id: 'ricochet',
    name: '折光',
    route: '弹幕',
    description: '灵弹撞墙时至少反弹 1 次，每次反弹伤害增加 50%，最多生效 2 次。',
    onSpawnBullet: (context) => {
      context.bounce = Math.max(1, context.bounce);
      context.bounceBoost = 1.5;
    },
  },
  {
    id: 'reset-dash',
    name: '追猎',
    route: '突进',
    description: '击杀 3 格内的敌人，立即恢复翻滚并回复 3 点生命。',
    onKill: (context) => {
      context.resetDash = context.distance <= 3;
    },
  },
  {
    id: 'frost-echo',
    name: '凛钟',
    route: '战技',
    discipline: 'frost',
    description: '大剑碎冰时，对碎冰目标周围 2.4 格内的敌人造成 45 点伤害。',
  },
  {
    id: 'frost-edge',
    name: '霜锋',
    route: '战技',
    discipline: 'frost',
    description: '大剑碎冰后，下一次轻击直接使出终结斩。',
  },
  {
    id: 'dragon-coal',
    name: '炉心',
    route: '战技',
    discipline: 'dragon',
    description: '阔剑引燃烙印时额外回复 20 点精力，下次喷火跳过起手。',
  },
  {
    id: 'dragon-feast',
    name: '饲焰',
    route: '战技',
    discipline: 'dragon',
    description: '翻滚后 2 秒内，首次喷火命中立即引燃目标。',
  },
  {
    id: 'fang-hunt',
    name: '血赦',
    route: '战技',
    discipline: 'fang',
    description: '引发血爆后，立即恢复翻滚并回复 24 点精力。',
  },
  {
    id: 'fang-debt',
    name: '血债',
    route: '战技',
    discipline: 'fang',
    description: '折返击中已有血印的敌人并触发血爆时，血爆额外造成 60 点伤害。',
  },
  {
    id: 'riposte-surge',
    name: '战祷',
    route: '近战',
    description: '处决命中时，立即回满精力。',
  },
  {
    id: 'final-mark',
    name: '刻誓',
    route: '近战',
    description: {
      frost: '终结斩向外延伸 1 格，命中后覆霜。下一剑可再碎冰。',
      dragon: '终结斩向外延伸 1 格，沿途留下烙印。接突刺引燃，回复精力。',
      fang: '第三刀向外延伸 1 格。后撤亮起红圈时，直接按战技折返，补足三层血印。',
    },
  },
];

export function boonDescription(boon: Boon, discipline: Discipline): string {
  return typeof boon.description === 'string' ? boon.description : boon.description[discipline];
}

export function calcPlayerStats(ids: readonly string[]): FireContext {
  const stats = { shots: 1, damage: 18, speed: 18 };
  for (const boon of boons) if (ids.includes(boon.id)) boon.onFire?.(stats);
  return stats;
}

export function boonChoices(ids: readonly string[], roomIndex: number, discipline: Discipline, seed: number): Boon[] {
  if (roomIndex < 0 || roomIndex >= dungeonRooms.length - 1) return [];
  const available = boons.filter((boon) => !ids.includes(boon.id) && (!boon.discipline || boon.discipline === discipline));
  const random = new SeededRNG(seed);
  for (let room = 0; room <= roomIndex; room++) random.next();
  for (let index = available.length - 1; index > 0; index--) {
    const other = Math.floor(random.next() * (index + 1));
    [available[index], available[other]] = [available[other], available[index]];
  }

  const specialty = available.find((boon) => boon.discipline === discipline);
  const focus = available.find((boon) => boon.route === '弹幕');
  const choices = specialty
    ? [specialty, available.find((boon) => !boon.discipline && boon.route !== '弹幕'), focus]
    : [available.find((boon) => boon.route === '近战'), available.find((boon) => boon.route === '突进'), focus];
  return [...new Set([...choices, ...available])].filter((boon) => boon !== undefined).slice(0, 3);
}
