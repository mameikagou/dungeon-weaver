import type { Simulation } from './engine/simulation';
import { selectSoftLockTarget } from './engine/targeting';

export type TouchKey = 'stick' | 'attack' | 'charge' | 'skill' | 'dash' | 'swap';
type Direction = { x: number; z: number };

export class TouchInput {
  private readonly pointers = new Map<number, { key: TouchKey; pad: HTMLElement; x: number; y: number }>();
  private readonly held = new Set<TouchKey>();
  private readonly taps = new Set<TouchKey>();
  private movement: Direction | null = null;
  private lastMove: Direction | null = null;
  private aim: Direction | null = null;
  target = -1;
  preview = false;

  pointer(event: PointerEvent, game: Simulation, depthScale: number) {
    const { pointerId, clientX, clientY } = event;
    if (event.type === 'pointerdown') {
      const pad = (event.target as Element).closest<HTMLElement>('[data-touch]');
      const key = pad?.dataset.touch as TouchKey;
      if (!pad || this.held.has(key)) return;
      event.preventDefault();
      pad.setPointerCapture(pointerId);
      this.pointers.set(pointerId, { key, pad, x: clientX, y: clientY });
      pad.classList.add('pressed');
      if (key === 'stick') {
        pad.style.setProperty('--base-x', `${clientX}px`);
        pad.style.setProperty('--base-y', `${clientY}px`);
      }
      this.press(key, game);
    }
    const pointer = this.pointers.get(pointerId);
    if (!pointer) return;
    const { key, pad, x, y } = pointer;
    if (key === 'stick' || key === 'skill') {
      const dx = clientX - x;
      const dy = clientY - y;
      const scale = Math.max(1, Math.hypot(dx, dy) / (key === 'stick' ? 32 : 24));
      pad.style.setProperty('--dx', `${dx / scale}px`);
      pad.style.setProperty('--dy', `${dy / scale}px`);
      this.drag(key, dx, dy, depthScale);
    }
    if (event.type === 'pointerup') {
      this.pointers.delete(pointerId);
      pad.classList.remove('pressed');
      this.release(key, game);
    }
  }

  press(key: TouchKey, game: Simulation) {
    this.held.add(key);
    if (key === 'skill') {
      this.aim = null;
      if (game.discipline !== 'dragon') return;
    }
    this.taps.add(key);
  }

  drag(key: TouchKey, dx: number, dy: number, depthScale: number) {
    const distance = Math.hypot(dx, dy);
    const length = Math.hypot(dx, dy * depthScale);
    const direction = length ? { x: dx / length, z: dy * depthScale / length } : null;
    if (key === 'stick') {
      this.movement = distance > 6 ? direction : null;
      if (this.movement) this.lastMove = this.movement;
    }
    if (key === 'skill') this.aim = distance > 16 ? direction : null;
  }

  release(key: TouchKey, game: Simulation) {
    this.held.delete(key);
    if (key === 'stick') this.movement = null;
    if (key === 'skill' && game.discipline !== 'dragon') this.taps.add(key);
  }

  clear() {
    for (const [id, { pad }] of this.pointers) {
      pad.classList.remove('pressed');
      if (pad.hasPointerCapture(id)) pad.releasePointerCapture(id);
    }
    this.pointers.clear();
    this.held.clear();
    this.taps.clear();
    this.lastMove = this.movement = this.aim = null;
    this.target = -1;
    this.preview = false;
  }

  sample(game: Simulation) {
    // 顿帧不读取输入，轻点保留到下一次战斗更新。
    if (game.hitstop || game.phase !== 'playing') return;
    if (this.taps.has('swap')) game.equipWeapon(game.weapon === 'focus' ? 'greatsword' : 'focus');
    const moveX = this.movement?.x ?? 0;
    const moveZ = this.movement?.z ?? 0;
    const dash = this.taps.has('dash');
    const holding = this.held.has('skill');
    const skill = this.taps.has('skill') || (holding && game.discipline === 'dragon');
    const mode = holding || skill ? 'skill' : 'attack';
    const manual = mode === 'skill' && this.aim;
    const lock = manual ? null : selectSoftLockTarget(game, { moveX, moveZ, mode });
    this.target = lock && !lock.riposte ? lock.slot : -1;
    this.preview = holding && game.discipline !== 'dragon';

    let { aimX, aimZ } = game.input;
    if (dash && !this.movement) {
      aimX = this.lastMove?.x ?? -aimX;
      aimZ = this.lastMove?.z ?? -aimZ;
    } else if (manual) {
      aimX = manual.x;
      aimZ = manual.z;
    } else if (lock && Math.hypot(lock.x - game.player.x[0], lock.z - game.player.z[0]) > 0.001) {
      aimX = lock.x - game.player.x[0];
      aimZ = lock.z - game.player.z[0];
    } else if (mode === 'attack' && this.movement) {
      aimX = moveX;
      aimZ = moveZ;
    }
    // 顿帧内松开普攻又点处决，先让战斗读到松手，下一帧再交付点击。
    const repressed = game.input.attack && this.taps.has('attack');
    game.setInput({
      moveX, moveZ, aimX, aimZ, dash, skill,
      attack: !repressed && (this.held.has('attack') || this.taps.has('attack')),
      charge: this.held.has('charge'),
    });
    this.taps.clear();
    if (repressed) this.taps.add('attack');
  }
}
