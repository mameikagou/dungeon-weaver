import { validateRooms, rooms, dungeonRooms } from '../src/content/rooms';
import { boons, boonChoices, boonDescription } from '../src/content/boons';
import { swordMoves, STAMINA_MAX } from '../src/content/weapons';
import { enemyTypes } from '../src/content/enemies';
import { disciplines } from '../src/content/skills';

const errors = validateRooms();
const rewardRounds = dungeonRooms.length - 1;
const seeds = [1, 42, 137];
const seen = new Set<string>();
for (const boon of boons) {
  if (seen.has(boon.id)) errors.push(`重复祝福: ${boon.id}`);
  if (!boon.id.trim() || !boon.name.trim() || disciplines.some(({ id }) => !boonDescription(boon, id).trim()))
    errors.push(`祝福信息不完整: ${boon.id}`);
  seen.add(boon.id);
}

for (const { id: discipline, name } of disciplines) {
  const moves = swordMoves[discipline];
  if (moves.length !== 4 || moves.slice(0, 3).reduce((cost, move) => cost + move.cost, 0) > STAMINA_MAX)
    errors.push(`${name} 需要三段轻击和蓄力重斩，满精力应能完整连斩`);
  for (const move of moves) {
    if (move.startup < 2 || move.active < 1 || move.recovery < 1 || move.arc <= 0 || move.reach <= 0)
      errors.push(`${name} 的${move.name}缺少有效攻击阶段或范围`);
  }
  const specialties = boons.filter((boon) => boon.discipline === discipline);
  if (specialties.length < 2) errors.push(`${name} 的专属祝福少于 2 项`);
  const firstOffers = new Set<string>();
  for (const seed of seeds) {
    let ownedLists: string[][] = [[]];
    for (let room = 0; room < rewardRounds; room++) {
      const next: string[][] = [];
      for (const owned of ownedLists) {
        const offers = boonChoices(owned, room, discipline, seed);
        const ids = offers.map((boon) => boon.id);
        if (room === 0) firstOffers.add([...ids].sort().join(','));
        const label = `${name} 种子 ${seed} 第 ${room + 1} 轮，已选 ${owned.join(',') || '无'}`;
        if (ids.length !== 3 || new Set(ids).size !== 3 || ids.some((id) => owned.includes(id))) {
          errors.push(`${label}：祝福不足三项或重复`);
        }
        if (offers.some((boon) => boon.discipline && boon.discipline !== discipline)) {
          errors.push(`${label}：出现其他流派的专属祝福`);
        }
        if (specialties.some((boon) => !owned.includes(boon.id)) && !offers.some((boon) => boon.discipline === discipline)) {
          errors.push(`${label}：缺少可选的专属祝福`);
        }
        if (new Set(offers.map((boon) => boon.route)).size < 2) errors.push(`${label}：祝福类型单一`);
        if (ids.join(',') !== boonChoices(owned, room, discipline, seed).map((boon) => boon.id).join(',')) {
          errors.push(`${label}：重复发牌的结果不同`);
        }
        for (const id of ids) next.push([...owned, id]);
      }
      ownedLists = next;
    }
    if (boonChoices([], rewardRounds, discipline, seed).length) errors.push(`${name} 种子 ${seed} 在最终房仍有祝福`);
  }
  if (firstOffers.size < 2) errors.push(`${name} 的首轮祝福没有随种子变化`);
}

console.log(JSON.stringify({ rooms: rooms.length, boons: boons.length, enemies: enemyTypes.length, rewardRounds, errors }, null, 2));
process.exitCode = errors.length ? 1 : 0;
