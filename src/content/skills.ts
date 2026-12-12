export const disciplines = [
  { id: 'frost', name: '霜祷大剑', melee: '横扫破盾', skill: '冰脊踏',
    description: '踏冰减速，左键碎冰。按住左键连斩，第三剑砸中盾牌也能全额削韧。',
    touch: '拖动战技，松手踏冰。靠近按住普攻碎冰，第三剑砸盾也能全额削韧。' },
  { id: 'dragon', name: '烬鳞阔剑', melee: '突刺扫焰', skill: '唤龙吐焰',
    description: '长按扫火穿盾，左键向前突刺。引燃烙印回复精力，再接大范围横扫。',
    touch: '按住战技拖动扫火，松手收焰。普攻突刺引燃烙印，回复精力再横扫。' },
  { id: 'fang', name: '赤月弯刃', melee: '快斩撤步', skill: '掠血回锋',
    description: '左键第三刀留下血印，抽身后撤。战技斩退，再按折返，满三印血爆。',
    touch: '普攻第三刀留下血印。拖动战技，松手斩退，红圈亮起再点折返血爆。' },
] as const;

export type Discipline = (typeof disciplines)[number]['id'];

export interface SkillAction {
  kind: Discipline | 'return';
  age: number;
  angle: number;
}

export const skillMoves = {
  frost: { startup: 10, active: 12, recovery: 12, cost: 26, reach: 4.6, arc: 1.8 },
  dragon: { startup: 16, active: 84, recovery: 16, cost: 14, reach: 5.4, arc: 0.84 },
  fang: { startup: 6, active: 6, recovery: 14, cost: 16, reach: 2.5, arc: 2.6 },
  return: { startup: 4, active: 9, recovery: 14, cost: 14, reach: 2.25, arc: 1.9 },
} as const;
