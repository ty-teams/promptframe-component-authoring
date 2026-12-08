import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import type {ComponentProps} from './schema';
export {__AUDIO_IMPLEMENTATION__ as createAudio} from './audio';

export default function Component({title, background, foreground}: ComponentProps) {
  useCurrentFrame();
  useVideoConfig();
  return <AbsoluteFill style={{display: 'grid', placeItems: 'center', background, color: foreground}}>{title}</AbsoluteFill>;
}
