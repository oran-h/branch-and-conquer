/** Original synthesized voices, shared by music, weapons and offline previews. */
export interface SynthVoice {
  hz: number;
  endHz: number;
  duration: number;
  level: number;
  delay?: number;
  wave: OscillatorType | "noise";
  filter?: number;
}
export interface SynthHandle {
  stop(): void;
}
const noise = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(context: BaseAudioContext): AudioBuffer {
  let buffer = noise.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x430;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = seed / 0x80000000 - 1;
    }
    noise.set(context, buffer);
  }
  return buffer;
}

export function synthesize(
  context: BaseAudioContext,
  output: AudioNode,
  voice: SynthVoice,
  at: number,
  ended: () => void = () => {},
): SynthHandle {
  const start = at + (voice.delay ?? 0),
    end = start + voice.duration;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(
    voice.level,
    start + Math.min(0.006, voice.duration / 4),
  );
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  let source: AudioScheduledSourceNode;
  let filter: BiquadFilterNode | undefined;
  if (voice.wave === "noise") {
    const sample = context.createBufferSource();
    sample.buffer = noiseBuffer(context);
    sample.loop = true;
    filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(voice.filter ?? voice.hz, start);
    filter.frequency.exponentialRampToValueAtTime(voice.endHz, end);
    sample.connect(filter).connect(gain);
    source = sample;
  } else {
    const oscillator = context.createOscillator();
    oscillator.type = voice.wave;
    oscillator.frequency.setValueAtTime(voice.hz, start);
    oscillator.frequency.exponentialRampToValueAtTime(voice.endHz, end);
    oscillator.connect(gain);
    source = oscillator;
  }
  gain.connect(output);
  source.onended = () => {
    source.disconnect();
    filter?.disconnect();
    gain.disconnect();
    ended();
  };
  source.start(start);
  source.stop(end);
  return {
    stop: () => {
      gain.gain.cancelScheduledValues(context.currentTime);
      gain.gain.setTargetAtTime(0.0001, context.currentTime, 0.006);
      try {
        source.stop(context.currentTime + 0.025);
      } catch {
        /* Already ended. */
      }
    },
  };
}
