import { MINING_CONFIG, miningLook } from '../config/miningConfig';

/** Partials of struck stone and steel, as multiples of the pitch, with how loud and how long each is. */
const STONE: readonly (readonly [number, number, number])[] = [[1, 1, 1], [1.83, 0.5, 0.7], [2.71, 0.34, 0.5], [4.12, 0.16, 0.3]];
const STEEL: readonly (readonly [number, number, number])[] = [[2.76, 0.5, 2.2], [5.4, 0.36, 1.5], [8.93, 0.2, 0.9]];
const NOISE_SECONDS = 1.5;
const ROOM_SECONDS = 0.7;

interface Burst {
  readonly at: number;
  readonly length: number;
  readonly loud: number;
  readonly pitch: number;
  /** How narrow the band is. */
  readonly narrow?: number;
  readonly kind?: BiquadFilterType;
  readonly slide?: number;
}

interface Steady {
  readonly tool: string;
  readonly gain: GainNode;
  readonly sources: readonly AudioScheduledSourceNode[];
}

/** Every sound of mining, made on the spot from noise and a few sine waves. */
export class MineSound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private room!: GainNode;
  private noise!: AudioBuffer;
  private steady: Steady | null = null;
  private volume = MINING_CONFIG.sound.volume.default;
  private muted = false;
  private voices = 0;

  /** Browsers allow sound only from a tap or a key, so this is called from one. */
  public wake(): void {
    if (this.muted || typeof AudioContext === 'undefined') {
      return;
    }
    if (this.context === null) {
      this.context = new AudioContext();
      this.build(this.context);
    }
    if (this.context.state === 'suspended') {
      void this.context.resume();
    }
  }

  public get running(): boolean {
    return this.context?.state === 'running' && !this.muted;
  }

  public set(volume: number, on: boolean): void {
    this.volume = volume;
    this.muted = !on;
    if (this.context !== null) {
      this.master.gain.setTargetAtTime(on ? volume : 0, this.context.currentTime, 0.03);
    }
    if (!on) {
      this.stop();
    }
  }

  private build(context: AudioContext): void {
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -14;
    squeeze.ratio.value = 5;
    squeeze.attack.value = 0.002;
    squeeze.release.value = 0.12;
    this.master = context.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(squeeze).connect(context.destination);
    this.noise = context.createBuffer(1, context.sampleRate * NOISE_SECONDS, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let at = 0; at < samples.length; at += 1) {
      samples[at] = Math.random() * 2 - 1;
    }
    // A short open space, so that blows do not sound as if in a box.
    const echo = context.createBuffer(2, context.sampleRate * ROOM_SECONDS, context.sampleRate);
    for (const side of [0, 1]) {
      const tail = echo.getChannelData(side);
      let soft = 0;
      for (let at = 0; at < tail.length; at += 1) {
        const share = at / tail.length;
        soft += ((Math.random() * 2 - 1) - soft) * (0.55 - 0.4 * share);
        tail[at] = soft * (1 - share) ** 3;
      }
    }
    const reverb = context.createConvolver();
    reverb.buffer = echo;
    this.room = context.createGain();
    this.room.gain.value = MINING_CONFIG.sound.room;
    this.room.connect(reverb).connect(this.master);
  }

  /** Something short, or null while silent or while too much sounds already. */
  private voice(loud: number, length: number, pan = 0): GainNode | null {
    const { context } = this;
    if (context === null || !this.running || this.voices >= MINING_CONFIG.sound.voices) {
      return null;
    }
    const gain = context.createGain();
    gain.gain.value = loud;
    const place = context.createStereoPanner();
    place.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    gain.connect(place);
    place.connect(this.master);
    place.connect(this.room);
    this.voices += 1;
    window.setTimeout(() => {
      this.voices -= 1;
      place.disconnect();
    }, (length + 0.1) * 1000);
    return gain;
  }

  private burst(out: AudioNode, { at, length, loud, pitch, narrow = 0.8, kind = 'bandpass', slide = 1 }: Burst): void {
    const context = this.context!;
    const start = context.currentTime + at;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const filter = context.createBiquadFilter();
    filter.type = kind;
    filter.frequency.setValueAtTime(pitch, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, pitch * slide), start + length);
    filter.Q.value = narrow;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(loud, start + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.0006, start + length);
    source.connect(filter).connect(gain).connect(out);
    source.start(start, Math.random() * (NOISE_SECONDS - 0.5));
    source.stop(start + length + 0.02);
  }

  private ring(out: AudioNode, partials: typeof STONE, pitch: number, length: number, loud: number, at = 0): void {
    const context = this.context!;
    const start = context.currentTime + at;
    for (const [multiple, share, last] of partials) {
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.frequency.setValueAtTime(pitch * multiple * (1.03 + Math.random() * 0.04), start);
      tone.frequency.exponentialRampToValueAtTime(pitch * multiple, start + 0.02);
      gain.gain.setValueAtTime(loud * share, start);
      gain.gain.exponentialRampToValueAtTime(0.0004, start + Math.max(0.012, length * last));
      tone.connect(gain).connect(out);
      tone.start(start);
      tone.stop(start + length * last + 0.03);
    }
  }

  private thump(out: AudioNode, pitch: number, length: number, loud: number): void {
    const context = this.context!;
    const start = context.currentTime;
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.setValueAtTime(pitch * 2.2, start);
    tone.frequency.exponentialRampToValueAtTime(pitch, start + 0.04);
    gain.gain.setValueAtTime(loud, start);
    gain.gain.exponentialRampToValueAtTime(0.0005, start + length);
    tone.connect(gain).connect(out);
    tone.start(start);
    tone.stop(start + length + 0.02);
  }

  /** A swung tool lands; `share` is how far gone the rock is, which dulls it. */
  public blow(tool: string, material: string, share: number, pan: number): void {
    const { tone, ring, grit } = miningLook(material);
    const heavy = tool === 'hammer';
    const out = this.voice(heavy ? 0.95 : 0.75, 0.6, pan);
    if (out === null) {
      return;
    }
    const pitch = tone * (heavy ? 0.62 : 1) * (0.94 + Math.random() * 0.12) * (1 - 0.22 * share);
    this.burst(out, { at: 0, length: 0.012, loud: 0.9, pitch: 5200, kind: 'highpass' });
    this.burst(out, { at: 0, length: 0.07 + 0.08 * grit, loud: 0.8, pitch: pitch * 1.5, narrow: 0.7, slide: 0.5 });
    this.ring(out, STONE, pitch, ring * (1 - 0.5 * share) * 1.4, 0.32);
    this.ring(out, STEEL, heavy ? 560 : 1150, heavy ? 0.05 : 0.11, 0.075);
    this.thump(out, heavy ? 62 : 95, heavy ? 0.2 : 0.11, heavy ? 0.95 : 0.5);
    this.crumbs(out, 0.05, 3 + Math.round(5 * grit), tone, 0.1);
  }

  /** Small bits hop away over the ground. */
  private crumbs(out: AudioNode, from: number, count: number, tone: number, loud: number): void {
    for (let index = 0; index < count; index += 1) {
      const at = from + Math.random() ** 1.6 * 0.4;
      this.burst(out, { at, length: 0.012 + Math.random() * 0.02, loud: loud * (0.4 + Math.random()), pitch: tone * (1.8 + Math.random() * 3), narrow: 5 });
    }
  }

  /** Cracks run through the rock. */
  public crack(material: string, share: number, pan: number): void {
    const { tone } = miningLook(material);
    const out = this.voice(0.5 + 0.3 * share, 0.5, pan);
    if (out === null) {
      return;
    }
    let at = 0;
    for (let index = 0; index < 4 + 6 * share; index += 1) {
      this.burst(out, { at, length: 0.018 + Math.random() * 0.03, loud: 0.65 * (1 - index * 0.07), pitch: tone * (1.1 + Math.random() * 2.2), narrow: 1.6, slide: 0.6 });
      at += 0.008 + Math.random() * 0.045;
    }
  }

  public shatter(material: string, size: number, pan: number): void {
    const { tone, grit } = miningLook(material);
    const out = this.voice(1, 1.8, pan);
    if (out === null) {
      return;
    }
    const low = 1 / Math.max(0.6, Math.cbrt(size));
    this.burst(out, { at: 0, length: 0.02, loud: 1.1, pitch: 3800, kind: 'highpass' });
    this.burst(out, { at: 0, length: 0.32, loud: 1, pitch: tone * 0.9 * low, narrow: 0.5, slide: 0.3 });
    this.burst(out, { at: 0.03, length: 1.2, loud: 0.42 * (0.6 + grit), pitch: 420 * low, kind: 'lowpass', slide: 0.35 });
    this.thump(out, 44 * low, 0.42, 1);
    this.ring(out, STONE, tone * 0.55 * low, 0.09, 0.3);
    this.crumbs(out, 0.08, 16, tone * 0.8, 0.28);
  }

  /** A piece knocks against the ground or another one. */
  public knock(material: string, volume: number, speed: number, pan: number): void {
    const { tone, ring } = miningLook(material);
    const loud = Math.min(0.75, (speed / 4) * Math.min(1, 0.35 + Math.cbrt(volume)));
    const out = this.voice(loud, 0.3, pan);
    if (out === null) {
      return;
    }
    const pitch = Math.min(2600, (tone * 0.42) / Math.max(0.16, Math.cbrt(volume)) ** 0.75) * (0.9 + Math.random() * 0.2);
    this.burst(out, { at: 0, length: 0.05, loud: 0.8, pitch: pitch * 1.3, narrow: 0.9, slide: 0.6 });
    this.ring(out, STONE, pitch, ring * 0.7, 0.4);
    if (volume > 0.05) {
      this.thump(out, 70, 0.12, 0.6);
    }
  }

  /** Too weak a tool skids off with a ring of steel. */
  public glance(pan: number): void {
    const out = this.voice(0.6, 0.9, pan);
    if (out !== null) {
      this.burst(out, { at: 0, length: 0.02, loud: 0.7, pitch: 6000, kind: 'highpass' });
      this.ring(out, STEEL, 1650, 0.3, 0.3);
      this.burst(out, { at: 0.01, length: 0.13, loud: 0.25, pitch: 3400, narrow: 2.5, slide: 1.7 });
    }
  }

  /** Each pickup in a row sounds a little higher. */
  public pickup(row: number): void {
    const out = this.voice(0.32, 0.4);
    if (out !== null) {
      const pitch = 520 * 2 ** ([0, 2, 4, 7, 9, 12][Math.min(5, row)] / 12);
      this.ring(out, [[1, 1, 1], [2, 0.35, 0.6], [3, 0.12, 0.4]], pitch, 0.2, 0.5);
      this.ring(out, [[1, 0.8, 1]], pitch * 1.5, 0.24, 0.4, 0.055);
      this.burst(out, { at: 0, length: 0.03, loud: 0.25, pitch: 1500, narrow: 2 });
    }
  }

  /** A tool that works for as long as it is held; asked for again and again, it goes on. */
  public work(tool: string, material: string, biting: boolean): void {
    const { context } = this;
    if (context === null || !this.running) {
      return;
    }
    if (this.steady?.tool !== tool) {
      this.stop();
      this.steady = this.start(context, tool, material);
    }
    this.steady.gain.gain.setTargetAtTime(biting ? 0.5 : 0.22, context.currentTime, 0.04);
  }

  private start(context: AudioContext, tool: string, material: string): Steady {
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(this.master);
    gain.connect(this.room);
    const { tone, grit } = miningLook(material);
    const hiss = context.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;
    const band = context.createBiquadFilter();
    band.type = 'bandpass';
    const chop = context.createGain();
    const wave = context.createOscillator();
    const depth = context.createGain();
    const body = context.createOscillator();
    const low = context.createGain();
    if (tool === 'drill') {
      band.frequency.value = tone * 1.4;
      band.Q.value = 0.8;
      chop.gain.value = 0.5 + 0.3 * grit;
      wave.type = 'square';
      wave.frequency.value = 27;
      depth.gain.value = 0.5;
      body.type = 'sawtooth';
      body.frequency.value = 54;
      low.gain.value = 0.16;
    } else {
      band.frequency.value = 3100;
      band.Q.value = 1.4;
      chop.gain.value = 0.3;
      wave.type = 'sine';
      wave.frequency.value = 11;
      depth.gain.value = 0.12;
      body.type = 'sine';
      body.frequency.value = 176;
      low.gain.value = 0.3;
    }
    hiss.connect(band).connect(chop).connect(gain);
    wave.connect(depth).connect(chop.gain);
    body.connect(low).connect(gain);
    const sources = [hiss, wave, body];
    sources.forEach((source) => source.start());
    return { tool, gain, sources };
  }

  public stop(): void {
    const { steady, context } = this;
    this.steady = null;
    if (steady !== null && context !== null) {
      steady.gain.gain.setTargetAtTime(0, context.currentTime, 0.05);
      steady.sources.forEach((source) => source.stop(context.currentTime + 0.4));
      window.setTimeout(() => steady.gain.disconnect(), 500);
    }
  }

  public dispose(): void {
    this.stop();
    void this.context?.close();
    this.context = null;
  }
}
