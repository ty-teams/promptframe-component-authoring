import {useMemo} from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import {bindSpatialMotion, sampleSpatialMotion, spatialComponentEntrySchema} from '@promptframe/contracts';
import manifest from '../manifest.json';
import type {ComponentProps} from './schema';

const entry = spatialComponentEntrySchema.parse(manifest.spatialEntry);
if (entry.kind !== 'motion') throw Error('Expected a spatial motion declaration.');
const motion = entry.motion;

export default function Component({actionSeconds, subjectId, color}: ComponentProps) {
  const frame = useCurrentFrame();
  const {fps, durationInFrames} = useVideoConfig();
  const length = Math.min(durationInFrames, Math.max(8, Math.round(actionSeconds * fps) + 1));
  const binding = useMemo(() => bindSpatialMotion(motion, subjectId, length), [subjectId, length]);
  const pose = sampleSpatialMotion(binding, frame);
  const contact = binding.events.find(event => event.frame === frame);
  if (pose.target === 'camera') {
    const angle = pose.azimuthDegrees * Math.PI / 180;
    const cx = 450 + Math.cos(angle) * pose.radius * 46;
    const cy = 260 - Math.sin(angle) * pose.radius * 46;
    return <svg viewBox="0 0 960 540" aria-label="Camera orbit track" data-motion-binding={subjectId}
      style={{width: '100%', height: '100%', background: '#1c2735'}}>
      <circle cx="450" cy="260" r="180" fill="none" stroke="#617286" strokeDasharray="6 8" />
      <path d={`M ${cx} ${cy} L 450 260`} stroke="#efb05e" strokeWidth="4" />
      <circle cx="450" cy="260" r="49" fill={color} />
      <circle cx={cx} cy={cy} r="18" fill="#efb05e" />
    </svg>;
  }
  // Side elevation: +Z is right and +Y is up. The origin is the object's foot.
  const x = 350 + pose.offset[2] * 120;
  const y = 400 - pose.offset[1] * 120;
  return <svg viewBox="0 0 960 540" aria-label="Object motion track" data-motion-binding={subjectId}
    data-contact-frame={contact?.frame} style={{width: '100%', height: '100%', background: '#1c2735'}}>
    <path d="M120 414H840" stroke="#72849a" strokeWidth="3" />
    <g transform={`translate(${x} ${y}) rotate(${pose.rotationDegrees[0]})`}>
      <rect x="-14" y="-220" width="28" height="220" rx="4" fill={color} />
      <circle cy="-203" r="5" fill="#e9f0f4" />
    </g>
    <circle cx={x} cy={y} r="7" fill="#e9f0f4" />
    {contact && <circle cx={x + 219} cy={y + 14} r="18" fill="#efb05e" data-motion-event={contact.eventId} />}
  </svg>;
}
