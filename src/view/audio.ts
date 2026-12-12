import { ZZFX } from 'zzfx';
import type { GameEvent } from '../engine/simulation';

const sounds = {
  fire: [0.13, 0, 680, 0.002, 0.015, 0.07, 1, 1, -7],
  frost: [0.24, 0, 95, 0.014, 0.08, 0.32, 1, 1, -0.45, 0, 690, 0.15, 0, 0.35, 0, 0, 0.08],
  shatter: [0.19, 0, 1650, 0.001, 0.038, 0.27, 1, 1.5, -3, 0, 620, 0.05, 0.076, 0.36, 0, 0, 0.064],
  dragon: [0.29, 0, 65, 0.055, 0.13, 0.19, 3, 1.4, 0.8, 0, 0, 0, 0, 0.16, 8],
  breath: [0.26, 0, 180, 0.035, 0.08, 0.1, 4, 0.8, -1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, -900],
  ignite: [0.25, 0, 230, 0.002, 0.05, 0.26, 3, 1.5, -1.8, 0, -55, 0.07, 0, 0.55],
  fang: [0.17, 0, 365, 0.025, 0.045, 0.16, 2, 1.7, -3.6, 0, 0, 0, 0, 0.4],
  return: [0.19, 0, 120, 0.012, 0.065, 0.17, 1, 1.1, 6.1, 0, -420, 0.1, 0, 0.48],
  bleed: [0.26, 0, 118, 0.001, 0.04, 0.19, 2, 0.65, -0.9, 0, -65, 0.04, 0.09, 0.52],
  swing: [0.16, 0, 190, 0.01, 0.07, 0.16, 4, 1, -0.8],
  crush: [0.23, 0, 100, 0.1, 0.1, 0.22, 3, 1.5, -0.4, 0, 380, 0.21, 0, 0.25],
  thrust: [0.2, 0, 156, 0.075, 0.055, 0.13, 4, 1.1, 3.2, 0, -330, 0.14, 0, 0.15],
  slice: [0.135, 0, 520, 0.012, 0.026, 0.092, 4, 1, -3.8, 0, 0, 0, 0, 0.28],
  heavy: [0.2, 0, 140, 0.002, 0.06, 0.2, 2, 1, -1],
  hurt: [0.16, 0, 95, 0.002, 0.04, 0.15, 3, 1, -2],
  block: [0.08, 0, 1100, 0.001, 0.02, 0.06, 1],
  'stance-break': [0.2, 0, 1250, 0.001, 0.06, 0.35, 1, 1, -0.5],
  riposte: [0.24, 0, 85, 0.002, 0.1, 0.32, 2, 1, -1],
  warning: [0.05, 0, 420, 0.04, 0.04, 0.1, 0],
  hit: [0.13, 0, 170, 0.002, 0.02, 0.09, 2, 1, -3],
  dash: [0.1, 0, 320, 0.015, 0.03, 0.15, 4, 1, 1],
  clear: [0.16, 0, 880, 0.01, 0.12, 0.3, 0, 1, 1],
} satisfies Record<Exclude<GameEvent, 'hud'>, number[]>;

export class GameAudio {
  muted = false;
  private readonly compressor = ZZFX.audioContext.createDynamicsCompressor();
  private readonly gain = ZZFX.audioContext.createGain();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly sources = new Set<AudioBufferSourceNode>();

  constructor() {
    this.gain.gain.value = 0.4;
    this.compressor.threshold.value = -16;
    this.compressor.ratio.value = 8;
    this.gain.connect(this.compressor).connect(ZZFX.audioContext.destination);
  }

  unlock(): void {
    if (!this.buffers.size) {
      for (const [name, parameters] of Object.entries(sounds)) {
        const samples = ZZFX.buildSamples(...parameters);
        const buffer = ZZFX.audioContext.createBuffer(1, samples.length, ZZFX.sampleRate);
        buffer.copyToChannel(samples, 0);
        this.buffers.set(name, buffer);
      }
    }
    void ZZFX.audioContext.resume().catch((error) => console.warn('音频暂不可用', error));
  }

  play(event: GameEvent): void {
    if (this.muted || ZZFX.audioContext.state !== 'running' || this.sources.size >= 16) return;
    const buffer = this.buffers.get(event);
    if (!buffer) return;
    const source = ZZFX.audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain);
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
    };
    source.start();
  }

  dispose(): void {
    for (const source of this.sources) source.stop();
    this.sources.clear();
    this.gain.disconnect();
    this.compressor.disconnect();
  }
}
