import {promptFramePublicResource, type PromptFrameRuntimeResourceProps} from '@promptframe/component-kit';
import {useLayoutEffect, useRef, useState} from 'react';
import {cancelRender, continueRender, delayRender, useCurrentFrame, useVideoConfig} from 'remotion';
import type {ComponentProps} from './schema';
import {createLocalHost} from './localHost';

/** 平台从这里取两个函数：前者是世界，后者是成像。 */
export {createHdrPass, createSpatial} from './spatial';

/**
 * 本地预览：在普通画布里用同一套世界和成像画出当前帧。作品里走上面两个入口，不经过这里。
 * 读图和视频要花时间，画好之前让渲染等着。
 */
export default function Component(props: ComponentProps & PromptFrameRuntimeResourceProps) {
  const frame = useCurrentFrame();
  const {width, height, fps} = useVideoConfig();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [host, setHost] = useState<Awaited<ReturnType<typeof createLocalHost>> | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  // 字和随机布局在建世界时就定了，改了要重建；时长每帧都会读，不用重建
  const {seed} = props;
  const words = JSON.stringify(props.words);

  useLayoutEffect(() => {
    if (!canvas.current) return;
    const waiting = delayRender('建世界');
    let live: typeof host = null;
    let gone = false;
    createLocalHost(canvas.current, width, height, {seed, words: JSON.parse(words), beats: {}},
      file => promptFramePublicResource(latest.current, `/${file}`)).then(made => {
      if (gone) return made.dispose();
      live = made;
      setHost(made);
      continueRender(waiting);
    }, cancelRender);
    return () => {
      gone = true;
      continueRender(waiting);
      setHost(null);
      live?.dispose();
    };
  }, [width, height, seed, words]);

  useLayoutEffect(() => {
    if (!host) return;
    const waiting = delayRender('画这一帧');
    host.draw(frame, fps, props).then(() => continueRender(waiting), cancelRender);
    return () => continueRender(waiting);
  }, [host, frame, fps, props]);

  return <canvas ref={canvas} width={width} height={height} style={{width: '100%', height: '100%'}} />;
}
