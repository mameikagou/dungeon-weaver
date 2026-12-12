import type { Discipline } from './content/skills';
import { Simulation, FIXED_DELTA } from './engine/simulation';
import { GameRenderer } from './view/renderer';
import { GameAudio } from './view/audio';
import { TouchInput } from './touch';
import { startedAtom, pausedAtom, touchActiveAtom, touchDetectedAtom, type UiBridge } from './ui/store';

export class GameRuntime {
  simulation = new Simulation();
  readonly view: GameRenderer;
  readonly audio = new GameAudio();
  private accumulator = 0;
  private lastTime = 0;
  private frameId = 0;
  private readonly keys = new Set<string>();
  private attacking = false;
  private rightDown = false;
  // 在两次战斗更新之间按下又松开，也要让下一帧读到这次输入。
  private attackPressedAt = -1;
  private dashPressedAt = -1;
  private skillPressedAt = -1;
  private aimTarget: { x: number; z: number } | null = null;
  private readonly abort = new AbortController();
  private touch: TouchInput | null = null;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly bridge: UiBridge,
  ) {
    this.view = new GameRenderer(canvas);
    this.connect();
    this.bindInputs();
    this.frameId = requestAnimationFrame(this.frame);
  }

  private connect(): void {
    this.simulation.onEvent = (event) => {
      if (event !== 'fire' && event !== 'dash') this.bridge.publish(this.simulation);
      this.audio.play(event);
    };
    this.sync();
  }

  private frame = (time: number): void => {
    const delta = this.lastTime ? Math.min((time - this.lastTime) / 1000, 0.1) : 0;
    this.lastTime = time;
    if (!this.simulation.paused) {
      this.accumulator += delta;
      while (this.accumulator >= FIXED_DELTA) {
        if (this.touch) this.touch.sample(this.simulation);
        else this.updateInput();
        this.simulation.tick();
        this.accumulator -= FIXED_DELTA;
      }
      if (this.touch) this.bridge.publishReturn(this.simulation);
      this.view.draw(this.simulation, this.touch);
    } else this.accumulator = 0;
    this.frameId = requestAnimationFrame(this.frame);
  };

  private bindInputs(): void {
    const options = { signal: this.abort.signal };
    const resize = new ResizeObserver(() => {
      this.view.resize();
      this.view.draw(this.simulation, this.touch);
    });
    resize.observe(this.canvas);
    options.signal.addEventListener('abort', () => resize.disconnect());
    this.bindTouch();
    window.addEventListener(
      'keydown',
      (event) => {
        if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'KeyQ', 'Space', 'Escape'].includes(event.code)) return;
        event.preventDefault();
        if (!this.bridge.store.get(startedAtom) || this.simulation.phase !== 'playing') return;
        if (event.code === 'Escape') {
          if (!event.repeat) this.pause(!this.simulation.paused);
          return;
        }
        if (this.bridge.store.get(pausedAtom)) return;
        if (event.code === 'KeyQ' && !event.repeat)
          this.simulation.equipWeapon(this.simulation.weapon === 'greatsword' ? 'focus' : 'greatsword');
        if (event.code === 'Space' && !event.repeat) this.dashPressedAt = this.simulation.combatTick;
        if (event.code === 'KeyF' && !event.repeat) this.skillPressedAt = this.simulation.combatTick;
        this.keys.add(event.code);
        this.updateInput();
      },
      options,
    );
    window.addEventListener(
      'keyup',
      (event) => {
        this.keys.delete(event.code);
        this.updateInput();
      },
      options,
    );
    this.canvas.addEventListener(
      'pointermove',
      (event) => {
        if (this.touch || event.pointerType === 'touch') return;
        this.aimTarget = this.view.aim(event.clientX, event.clientY);
        this.updateInput();
      },
      options,
    );
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault(), options);
    // 鼠标组合按键各自触发 mousedown；pointerdown 仅在首个按钮按下时触发。
    this.canvas.addEventListener(
      'mousedown',
      (event) => {
        if (this.touch) return;
        this.aimTarget = this.view.aim(event.clientX, event.clientY);
        if (event.button === 0) {
          this.attacking = true;
          this.attackPressedAt = this.simulation.combatTick;
        }
        if (event.button === 2) {
          this.rightDown = true;
          this.skillPressedAt = this.simulation.combatTick;
        }
        this.audio.unlock();
        this.updateInput();
      },
      options,
    );
    window.addEventListener(
      'mouseup',
      (event) => {
        if (event.button === 0) this.attacking = false;
        if (event.button === 2) this.rightDown = false;
        this.updateInput();
      },
      options,
    );
    window.addEventListener('blur', () => this.pause(true), options);
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.pause(true);
      },
      options,
    );
  }

  private bindTouch(): void {
    const { store } = this.bridge;
    const { signal } = this.abort;
    const unsubscribe = store.sub(touchActiveAtom, () => {
      this.clearInputs();
      this.simulation.cancelCharge();
      this.touch = store.get(touchActiveAtom) ? new TouchInput() : null;
      this.bridge.publish(this.simulation);
    });
    signal.addEventListener('abort', unsubscribe);
    const coarse = matchMedia('(pointer: coarse)');
    store.set(touchDetectedAtom, coarse.matches);
    coarse.addEventListener('change', () => store.set(touchDetectedAtom, coarse.matches), { signal });
    window.addEventListener('touchstart', () => {
      store.set(touchDetectedAtom, true);
      this.audio.unlock();
    }, { signal, passive: true });
    const pointer = (event: PointerEvent) => {
      if (event.type !== 'pointerup') {
        const detected = event.pointerType === 'touch';
        if (store.get(touchDetectedAtom) !== detected) store.set(touchDetectedAtom, detected);
        if (detected && event.type === 'pointerdown') this.audio.unlock();
      }
      if (!this.simulation.paused) this.touch?.pointer(event, this.simulation, this.view.depthScale);
    };
    for (const type of ['pointerdown', 'pointermove', 'pointerup'] as const)
      window.addEventListener(type, pointer, { signal, capture: true });
    window.addEventListener('pointercancel', () => {
      if (!this.touch) return;
      this.clearInputs();
      this.simulation.cancelCharge();
    }, { signal });
  }

  private updateInput(): void {
    if (this.touch) return;
    let { aimX, aimZ } = this.simulation.input;
    if (this.aimTarget) {
      const dx = this.aimTarget.x - this.simulation.player.x[0];
      const dz = this.aimTarget.z - this.simulation.player.z[0];
      if (Math.hypot(dx, dz) > 0.001) {
        aimX = dx;
        aimZ = dz;
      }
    }
    this.simulation.setInput({
      ...this.simulation.input,
      aimX,
      aimZ,
      moveX: Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA')),
      moveZ: Number(this.keys.has('KeyS')) - Number(this.keys.has('KeyW')),
      attack: this.attacking || this.attackPressedAt === this.simulation.combatTick,
      dash: this.keys.has('Space') || this.dashPressedAt === this.simulation.combatTick,
      charge: this.keys.has('KeyE'),
      skill: this.rightDown || this.keys.has('KeyF') || this.skillPressedAt === this.simulation.combatTick,
    });
  }

  private clearInputs(): void {
    this.touch?.clear();
    this.keys.clear();
    this.attackPressedAt = this.dashPressedAt = this.skillPressedAt = -1;
    this.attacking = false;
    this.rightDown = false;
    this.aimTarget = null;
    this.simulation.setInput({
      ...this.simulation.input, moveX: 0, moveZ: 0, dash: false, attack: false, skill: false, charge: false,
    });
  }

  pause(paused: boolean, menu = paused): void {
    this.simulation.paused = paused;
    this.accumulator = 0;
    this.lastTime = 0;
    this.clearInputs();
    if (paused && menu) this.simulation.cancelCharge();
    this.bridge.store.set(pausedAtom, menu);
    this.bridge.publish(this.simulation);
  }

  start(): void {
    this.audio.unlock();
    this.bridge.store.set(startedAtom, true);
    this.pause(false);
  }

  reset(seed = 42, roomId = 'moss-hall', discipline: Discipline = 'frost'): void {
    const next = new Simulation(seed, roomId, discipline);
    this.pause(true);
    this.simulation = next;
    this.connect();
  }

  sync(): void {
    this.bridge.publish(this.simulation);
    this.view.draw(this.simulation, this.touch);
  }

  dispose(): void {
    cancelAnimationFrame(this.frameId);
    this.abort.abort();
    this.audio.dispose();
  }
}
