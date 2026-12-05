import {useLayoutEffect, useRef} from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import type {SpatialTransitionFrame} from '@promptframe/component-kit';
import type {ComponentProps} from './schema';

type DrawingContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function paint(
  context: DrawingContext, outgoing: CanvasImageSource, incoming: CanvasImageSource,
  width: number, height: number, progress: number, curve: number,
) {
  const split = Math.round(width * Math.pow(progress, curve));
  context.clearRect(0, 0, width, height);
  if (split < width) {
    context.drawImage(outgoing, split, 0, width - split, height, split, 0, width - split, height);
  }
  if (split > 0) {
    context.drawImage(incoming, 0, 0, split, height, 0, 0, split, height);
  }
}

function demoInput(width: number, height: number, background: string, foreground: string, x: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = foreground;
  context.fillRect(width * x, height * 0.25, width * 0.18, height * 0.5);
  return canvas;
}

export default function Component(props: ComponentProps & {
  promptFrameSpatialTransition?: SpatialTransitionFrame;
}) {
  const {curve, promptFrameSpatialTransition} = props;
  const transition = promptFrameSpatialTransition;
  const frame = useCurrentFrame();
  const {width, height, durationInFrames} = useVideoConfig();
  const preview = useRef<HTMLCanvasElement>(null);
  const output = useRef<OffscreenCanvas | null>(null);
  const demo = useRef<{outgoing: OffscreenCanvas; incoming: OffscreenCanvas} | null>(null);

  useLayoutEffect(() => {
    if (!transition) {
      const context = preview.current?.getContext('2d');
      if (!context) return;
      if (demo.current?.outgoing.width !== width || demo.current.outgoing.height !== height) {
        demo.current = {
          outgoing: demoInput(width, height, '#142440', '#49bcd0', 0.3),
          incoming: demoInput(width, height, '#302336', '#efad54', 0.56),
        };
      }
      const {outgoing, incoming} = demo.current;
      paint(context, outgoing, incoming, width, height, frame / Math.max(1, durationInFrames - 1), curve);
      return;
    }

    const {outgoing, incoming, progress, present} = transition;
    const {width: frameWidth, height: frameHeight} = outgoing.image;
    if (output.current?.width !== frameWidth || output.current.height !== frameHeight) {
      output.current = new OffscreenCanvas(frameWidth, frameHeight);
    }
    const canvas = output.current;
    const context = canvas.getContext('2d');
    if (!context) return;
    paint(context, outgoing.image, incoming.image, frameWidth, frameHeight, progress, curve);
    const presented = canvas.transferToImageBitmap();
    try {
      present(presented);
    } finally {
      presented.close();
    }
  }, [curve, durationInFrames, frame, height, transition, width]);

  return transition ? null : <canvas ref={preview} width={width} height={height} style={{width: '100%', height: '100%'}} />;
}
