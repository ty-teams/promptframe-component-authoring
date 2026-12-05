import {useLayoutEffect, useRef} from 'react';
import {useVideoConfig} from 'remotion';
import type {SpatialEffectFrame} from '@promptframe/component-kit';
import type {ComponentProps} from './schema';

function previewView(width: number, height: number, color: string, marker: string) {
  const image = new OffscreenCanvas(width, height);
  const ctx = image.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = marker;
  ctx.fillRect(width * 0.25, height * 0.4, width * 0.5, height * 0.2);
  return image;
}

export default function Component({divider, promptFrameSpatialEffect: effect}: ComponentProps & {
  promptFrameSpatialEffect?: SpatialEffectFrame;
}) {
  const local = useVideoConfig();
  const preview = useRef<HTMLCanvasElement>(null);
  const output = useRef<OffscreenCanvas | null>(null);
  const demo = useRef<{left: OffscreenCanvas; right: OffscreenCanvas} | null>(null);

  useLayoutEffect(() => {
    const leftView = effect?.views.left?.image;
    const rightView = effect?.views.right?.image;
    if (effect && (!leftView || !rightView || leftView.width !== rightView.width || leftView.height !== rightView.height)) return;
    const width = leftView?.width ?? local.width;
    const height = leftView?.height ?? local.height;
    if (effect && (output.current?.width !== width || output.current.height !== height)) {
      output.current = new OffscreenCanvas(width, height);
    }
    if (!effect && (demo.current?.left.width !== width || demo.current.left.height !== height)) {
      demo.current = {
        left: previewView(width, height, '#152942', '#51c2a7'),
        right: previewView(width, height, '#433020', '#efbc60'),
      };
    }
    const context = effect ? output.current?.getContext('2d') : preview.current?.getContext('2d');
    const left = leftView ?? demo.current?.left;
    const right = rightView ?? demo.current?.right;
    if (!context || !left || !right) return;
    const split = Math.round(width * divider);
    context.clearRect(0, 0, width, height);
    if (split > 0) context.drawImage(left, 0, 0, split, height, 0, 0, split, height);
    if (split < width) context.drawImage(right, split, 0, width - split, height, split, 0, width - split, height);
    if (effect && output.current) {
      const image = output.current.transferToImageBitmap();
      try {
        effect.present(image);
      } finally {
        image.close();
      }
    }
  }, [divider, effect, local.height, local.width]);

  return effect ? null : <canvas ref={preview} width={local.width} height={local.height} style={{width: '100%', height: '100%'}} />;
}
