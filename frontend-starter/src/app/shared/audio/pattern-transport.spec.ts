import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PatternTransport } from './pattern-transport';
import { createDefaultMixer } from './track-mix';

function audioNode<T extends object>(params: T) {
  return { ...params, connect: <U>(target: U): U => target, disconnect: vi.fn() };
}

function fakeAudioContext(click: (time: number) => void): AudioContext {
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
  return {
    get currentTime() { return Date.now() / 1_000; },
    sampleRate: 8_000,
    destination: audioNode({}),
    createGain: () => audioNode({ gain: param() }),
    createBiquadFilter: () => audioNode({ frequency: param(), gain: param(), Q: param() }),
    createDynamicsCompressor: () => audioNode({ threshold: param(), ratio: param(), knee: param(), attack: param(), release: param() }),
    createStereoPanner: () => audioNode({ pan: param() }),
    createDelay: () => audioNode({ delayTime: param() }),
    createBuffer: () => ({ copyToChannel: vi.fn() }),
    createConvolver: () => audioNode({}),
    createChannelSplitter: () => audioNode({}),
    createAnalyser: () => audioNode({}),
    createOscillator: () => audioNode({ frequency: param(), start: click, stop: vi.fn() }),
  } as unknown as AudioContext;
}

describe('Métronome des prises de notes', () => {
  const click = vi.fn<(time: number) => void>();
  const bpm = 120;
  let metronome: boolean;
  let transport: PatternTransport;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    click.mockClear();
    metronome = false;
    const context = fakeAudioContext(click);
    transport = new PatternTransport(context, context.destination, () => null, () => bpm, () => metronome);
  });

  afterEach(() => {
    transport.stop();
    vi.useRealTimers();
  });

  function startTake(): number {
    return transport.play({
      clips: [],
      mixer: createDefaultMixer(),
      masterVolume: 1,
      fromSongStep: 16,
      loop: { startStep: 16, endStep: 32 },
      countIn: true,
    }, bpm);
  }

  it('décompte quatre temps puis laisse la boucle jouer sans clic si le métronome est coupé', () => {
    const startTime = startTake();
    expect(startTime).toBeCloseTo(2.1);
    vi.advanceTimersByTime(4_500);
    expect(click.mock.calls.flat()).toEqual([0.1, 0.6, 1.1, 1.6]);
    expect(transport.songStepAt(4.5)).toBe(19);
  });

  it('continue après le décompte si le métronome est activé et suit le bouton pendant la prise', () => {
    metronome = true;
    const startTime = startTake();
    vi.advanceTimersByTime(2_250);
    expect(click).toHaveBeenCalledTimes(5);
    expect(click.mock.lastCall?.[0]).toBeCloseTo(startTime);
    metronome = false;
    vi.advanceTimersByTime(1_000);
    expect(click).toHaveBeenCalledTimes(5);
    metronome = true;
    vi.advanceTimersByTime(500);
    expect(click).toHaveBeenCalledTimes(6);
    expect(click.mock.lastCall?.[0]).toBeCloseTo(3.6);
  });
});
