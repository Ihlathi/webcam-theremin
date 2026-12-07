import type { Settings } from '../settings/settings';
import type { ControlFrame } from '../types';

const MASTER_HEADROOM = 0.85;
const IMPULSE_SECONDS = 2.4;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function createImpulse(context: AudioContext): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * IMPULSE_SECONDS));
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      const decay = (1 - index / length) ** 3.4;
      data[index] = (Math.random() * 2 - 1) * decay * 0.4;
    }
  }
  return buffer;
}

function equalPower(mix: number): [number, number] {
  const amount = clamp(mix, 0, 1);
  return [Math.cos((amount * Math.PI) / 2), Math.sin((amount * Math.PI) / 2)];
}

export class ThereminAudio {
  private readonly context: AudioContext;
  private readonly oscA: OscillatorNode;
  private readonly oscB: OscillatorNode;
  private readonly gainA: GainNode;
  private readonly gainB: GainNode;
  private readonly filter: BiquadFilterNode;
  private readonly amp: GainNode;
  private readonly dry: GainNode;
  private readonly delay: DelayNode;
  private readonly delaySend: GainNode;
  private readonly feedback: GainNode;
  private readonly reverbSend: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly vibratoLfo: OscillatorNode;
  private readonly vibratoDepth: GainNode;
  private readonly master: GainNode;
  private readonly limiter: DynamicsCompressorNode;
  private smoothingSeconds: number;
  private pitchSeconds: number;
  private muted = false;
  private pageHidden = false;
  private disposed = false;

  constructor(settings: Settings) {
    this.context = new AudioContext();
    this.smoothingSeconds = Math.max(0.005, settings.smoothingMs / 1000);
    this.pitchSeconds = Math.max(
      0.005,
      (settings.smoothingMs + settings.portamentoMs) / 1000,
    );

    this.master = this.context.createGain();
    this.master.gain.value = MASTER_HEADROOM;
    this.limiter = this.context.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.knee.value = 8;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.25;
    this.master.connect(this.limiter);
    this.limiter.connect(this.context.destination);

    this.amp = this.context.createGain();
    this.amp.gain.value = 0;
    this.dry = this.context.createGain();
    this.dry.gain.value = 1;
    this.amp.connect(this.dry);
    this.dry.connect(this.master);

    this.filter = this.context.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 2000;
    this.filter.Q.value = 0.7;
    this.filter.connect(this.amp);

    this.oscA = this.context.createOscillator();
    this.oscB = this.context.createOscillator();
    this.oscA.type = settings.waveA;
    this.oscB.type = settings.waveB;
    this.oscA.frequency.value = 440;
    this.oscB.frequency.value = 440;

    this.gainA = this.context.createGain();
    this.gainB = this.context.createGain();
    const [mixA, mixB] = equalPower(settings.waveMix);
    this.gainA.gain.value = mixA;
    this.gainB.gain.value = mixB;
    this.oscA.connect(this.gainA);
    this.oscB.connect(this.gainB);
    this.gainA.connect(this.filter);
    this.gainB.connect(this.filter);

    this.delay = this.context.createDelay(1.5);
    this.delay.delayTime.value = clamp(settings.delayTime, 0.05, 0.8);
    this.delaySend = this.context.createGain();
    this.delaySend.gain.value = clamp(settings.delayWet, 0, 0.6);
    this.feedback = this.context.createGain();
    this.feedback.gain.value = clamp(settings.delayFeedback, 0, 0.78);
    this.amp.connect(this.delaySend);
    this.delaySend.connect(this.delay);
    this.delay.connect(this.master);
    this.delay.connect(this.feedback);
    this.feedback.connect(this.delay);

    this.convolver = this.context.createConvolver();
    this.convolver.buffer = createImpulse(this.context);
    this.reverbSend = this.context.createGain();
    this.reverbSend.gain.value = clamp(settings.reverbWet, 0, 0.6);
    this.amp.connect(this.reverbSend);
    this.reverbSend.connect(this.convolver);
    this.convolver.connect(this.master);

    this.vibratoLfo = this.context.createOscillator();
    this.vibratoLfo.type = 'sine';
    this.vibratoLfo.frequency.value = settings.vibratoRateHz;
    this.vibratoDepth = this.context.createGain();
    this.vibratoDepth.gain.value = 0;
    this.vibratoLfo.connect(this.vibratoDepth);
    this.vibratoDepth.connect(this.oscA.detune);
    this.vibratoDepth.connect(this.oscB.detune);

    this.oscA.start();
    this.oscB.start();
    this.vibratoLfo.start();
  }

  async resume(): Promise<void> {
    await this.context.resume();
  }

  setSettings(settings: Settings): void {
    if (this.disposed) {
      return;
    }
    const now = this.context.currentTime;
    this.smoothingSeconds = Math.max(0.005, settings.smoothingMs / 1000);
    this.pitchSeconds = Math.max(
      0.005,
      (settings.smoothingMs + settings.portamentoMs) / 1000,
    );

    this.oscA.type = settings.waveA;
    this.oscB.type = settings.waveB;
    const [mixA, mixB] = equalPower(settings.waveMix);
    this.gainA.gain.setTargetAtTime(mixA, now, 0.02);
    this.gainB.gain.setTargetAtTime(mixB, now, 0.02);

    this.delaySend.gain.setTargetAtTime(clamp(settings.delayWet, 0, 0.6), now, 0.03);
    this.delay.delayTime.setTargetAtTime(
      clamp(settings.delayTime, 0.05, 0.8),
      now,
      0.03,
    );
    this.feedback.gain.setTargetAtTime(
      clamp(settings.delayFeedback, 0, 0.78),
      now,
      0.03,
    );
    this.reverbSend.gain.setTargetAtTime(clamp(settings.reverbWet, 0, 0.6), now, 0.03);
  }

  update(control: ControlFrame): void {
    if (this.disposed) {
      return;
    }
    const now = this.context.currentTime;
    this.oscA.frequency.setTargetAtTime(control.pitchHz, now, this.pitchSeconds);
    this.oscB.frequency.setTargetAtTime(control.pitchHz, now, this.pitchSeconds);
    this.amp.gain.setTargetAtTime(control.volume, now, this.smoothingSeconds);
    this.filter.frequency.setTargetAtTime(
      control.cutoffHz,
      now,
      this.smoothingSeconds,
    );
    this.vibratoDepth.gain.setTargetAtTime(
      control.vibratoDepthCents,
      now,
      this.smoothingSeconds,
    );
    this.vibratoLfo.frequency.setTargetAtTime(
      control.vibratoRateHz,
      now,
      this.smoothingSeconds,
    );
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMaster();
  }

  setHidden(hidden: boolean): void {
    if (this.disposed) {
      return;
    }
    this.pageHidden = hidden;
    if (hidden) {
      this.applyMaster();
      this.context.suspend().catch(() => undefined);
      return;
    }
    if (this.context.state === 'suspended') {
      this.context.resume().catch(() => undefined);
    }
    this.applyMaster();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const oscillator of [this.oscA, this.oscB, this.vibratoLfo]) {
      try {
        oscillator.stop();
      } catch {
        // Already stopped.
      }
    }
    this.master.disconnect();
    this.limiter.disconnect();
    this.context.close().catch(() => undefined);
  }

  private applyMaster(): void {
    if (this.disposed) {
      return;
    }
    const target = this.muted || this.pageHidden ? 0 : MASTER_HEADROOM;
    this.master.gain.setTargetAtTime(target, this.context.currentTime, 0.007);
  }
}
