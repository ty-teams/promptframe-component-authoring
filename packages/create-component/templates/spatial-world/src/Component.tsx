import {useLayoutEffect, useRef} from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import type {ComponentProps} from './schema';
import {createLocalHost} from './localHost';

/** 平台从这里取两个函数：前者是世界，后者是成像。 */
export {createHdrPass, createSpatial} from './spatial';

/**
 * 本地预览：在普通画布里用同一套世界和成像画出当前帧。作品里走上面两个入口，不经过这里。
 * 画布在挂载的同一刻就建好并画完，不需要让渲染等待。
 */
export default function Component(props: ComponentProps) {
  const frame = useCurrentFrame();
  const {width, height, fps} = useVideoConfig();
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<ReturnType<typeof createLocalHost> | null>(null);
  // 字和随机布局在建世界时就定了，改了要重建；时长每帧都会读，不用重建
  const {seed} = props;
  const words = JSON.stringify(props.words);

  useLayoutEffect(() => {
    if (!canvas.current) return;
    const live = createLocalHost(canvas.current, width, height, {seed, words: JSON.parse(words), beats: {}});
    host.current = live;
    return () => {
      host.current = null;
      live.dispose();
    };
  }, [width, height, seed, words]);

  useLayoutEffect(() => {
    host.current?.draw(frame, fps, props);
  }, [frame, fps, props, width, height, seed, words]);

  return <canvas ref={canvas} width={width} height={height} style={{width: '100%', height: '100%'}} />;
}
