import { atom, createStore } from 'jotai/vanilla';
import { calcPlayerStats } from '../content/boons';
import { disciplines, type SkillAction } from '../content/skills';
import { RETURN_TICKS, type Simulation, type Phase } from '../engine/simulation';
import type { Weapon } from '../content/weapons';

export const hpAtom = atom(100);
export const poiseAtom = atom(40);
export const staminaAtom = atom(100);
export const weaponAtom = atom<Weapon>('greatsword');
export const disciplineAtom = atom<(typeof disciplines)[number]>(disciplines[0]);
export const skillAtom = atom<SkillAction['kind'] | 'ready' | null>(null);
export const combatPromptAtom = atom('');
export const goldAtom = atom(0);
export const enemiesAtom = atom(0);
export const boonsAtom = atom<readonly string[]>([]);
export const roomAtom = atom('苔光回廊');
export const floorAtom = atom(0);
export const waveAtom = atom('');
export const hintAtom = atom('');
export const bossHpAtom = atom(0);
export const phaseAtom = atom<Phase>('playing');
export const pausedAtom = atom(true);
export const startedAtom = atom(false);
export const mutedAtom = atom(false);
export const touchPrefAtom = atom<'auto' | 'on' | 'off'>('auto');
export const touchDetectedAtom = atom(false);
export const touchActiveAtom = atom((get) => {
  const preference = get(touchPrefAtom);
  return preference === 'auto' ? get(touchDetectedAtom) : preference === 'on';
});
export const riposteReadyAtom = atom(false);
export const returnRatioAtom = atom(0);
export const computedStatsAtom = atom((get) => calcPlayerStats(get(boonsAtom)));

export function createUiBridge() {
  const store = createStore();
  function publishReturn(simulation: Simulation) {
    const ratio = simulation.returnTicks / RETURN_TICKS;
    if (store.get(returnRatioAtom) !== ratio) store.set(returnRatioAtom, ratio);
  }
  return {
    store,
    publishReturn,
    publish(simulation: Simulation) {
      if (store.get(hpAtom) !== simulation.player.hp[0]) store.set(hpAtom, simulation.player.hp[0]);
      if (store.get(poiseAtom) !== simulation.player.poise[0]) store.set(poiseAtom, simulation.player.poise[0]);
      if (store.get(staminaAtom) !== simulation.stamina) store.set(staminaAtom, simulation.stamina);
      if (store.get(weaponAtom) !== simulation.weapon) store.set(weaponAtom, simulation.weapon);
      if (store.get(disciplineAtom).id !== simulation.discipline) {
        store.set(disciplineAtom, disciplines.find(({ id }) => id === simulation.discipline)!);
      }
      const skill = simulation.returnTicks > 0 ? 'ready' : simulation.skill?.kind ?? null;
      if (store.get(skillAtom) !== skill) store.set(skillAtom, skill);
      const touch = store.get(touchActiveAtom);
      const riposte = simulation.getRiposteTarget() >= 0;
      if (store.get(riposteReadyAtom) !== riposte) store.set(riposteReadyAtom, riposte);
      if (touch) publishReturn(simulation);
      const attack = touch ? '普攻' : '左键';
      const { enemies, discipline } = simulation;
      const active = enemies.active.subarray(0, enemies.count);
      let prompt = '';
      if (simulation.riposteTicks) prompt = '致命处决 · 全程无敌';
      else if (riposte) prompt = touch ? '✦ 点按处决 · 长按时先松开再点' : '✦ 左键处决 · 长按时先松开再点';
      else if (simulation.staggerTicks) prompt = '韧性耗尽 · 短暂硬直';
      else if (active.some((slot) => enemies.state[slot] === 4))
        prompt = `✦ 敌人失衡 · 靠近金色弱点，${touch ? '点按' : '点击左键'}处决`;
      else if (skill === 'ready') prompt = '折返命中叠两层血印 · 满三层血爆';
      else if (!skill && simulation.finisherReady && simulation.weapon === 'greatsword')
        prompt = `❄ 霜锋 · ${attack}直接使出坠钟`;
      else if (!skill && simulation.dragonReady) prompt = '✦ 炉心 · 按战技立即喷火';
      else if (!skill && discipline !== 'fang' && active.some((slot) => enemies.mark[slot])) {
        const key = simulation.weapon === 'focus' ? `${touch ? '点击' : 'Q '}换回主武器，${attack}` : `靠近后${attack}`;
        prompt = discipline === 'frost' ? `❄ ${key}碎冰削韧` : `✦ ${key}引燃烙印，回复精力`;
      }
      if (store.get(combatPromptAtom) !== prompt) store.set(combatPromptAtom, prompt);
      if (store.get(goldAtom) !== simulation.gold) store.set(goldAtom, simulation.gold);
      if (store.get(enemiesAtom) !== simulation.enemies.count) store.set(enemiesAtom, simulation.enemies.count);
      if (store.get(roomAtom) !== simulation.room.name) store.set(roomAtom, simulation.room.name);
      if (store.get(floorAtom) !== simulation.roomX) store.set(floorAtom, simulation.roomX);
      const wave = simulation.waveDelay ? '下一波即将出现' : `第 ${simulation.wave + 1} / ${simulation.room.waves} 波`;
      if (store.get(waveAtom) !== wave) store.set(waveAtom, wave);
      const hint = touch && simulation.room.id === 'training-room' ? '左侧拖动移动 · 按住普攻连斩 · 轻点战技自动瞄准' : simulation.room.hint;
      if (store.get(hintAtom) !== hint) store.set(hintAtom, hint);
      let bossHp = 0;
      for (let index = 0; index < simulation.enemies.count; index++) {
        const slot = simulation.enemies.active[index];
        if (simulation.enemies.kind[slot] === 3) bossHp = simulation.enemies.hp[slot];
      }
      if (store.get(bossHpAtom) !== bossHp) store.set(bossHpAtom, bossHp);
      if (store.get(phaseAtom) !== simulation.phase) store.set(phaseAtom, simulation.phase);
      const current = store.get(boonsAtom);
      if (
        current.length !== simulation.boonIds.length ||
        current.some((id, index) => id !== simulation.boonIds[index])
      ) {
        store.set(boonsAtom, [...simulation.boonIds]);
      }
    },
  };
}

export type UiBridge = ReturnType<typeof createUiBridge>;
