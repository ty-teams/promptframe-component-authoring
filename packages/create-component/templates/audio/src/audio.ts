import type {CreateAudio} from '@promptframe/component-kit';
import {audioFrameCount} from '@promptframe/contracts';
import type {ComponentProps} from './schema';

export const createSnap: CreateAudio<ComponentProps> = async (context) => {
  const offline = context.createOfflineContext();
  const oscillator = offline.createOscillator();
  oscillator.type = 'triangle';
  oscillator.frequency.value = 570;
  const gain = offline.createGain();
  const release = Math.min(context.durationSeconds, 0.085);
  gain.gain.setValueAtTime(0.34, 0);
  gain.gain.exponentialRampToValueAtTime(0.0001, release);
  oscillator.connect(gain).connect(offline.destination);
  oscillator.start();
  oscillator.stop(release);
  return offline.startRendering();
};

export const createNoiseTrack: CreateAudio<ComponentProps> = ({durationSeconds, random}) => {
  const signal = new Float32Array(audioFrameCount(durationSeconds));
  let filtered = 0;
  for (let i = 0; i < signal.length; i++) {
    filtered += 0.06 * (random() * 2 - 1 - filtered);
    signal[i] = 0.14 * filtered;
  }
  return {channels: [signal]};
};
