// @ts-nocheck 这个文件在作者项目里打包，react、remotion 和 fiber 用的是那边装的，本包没有这些依赖。
/** 预览和短片里顶替 @react-three/fiber 的一层壳，只换 Canvas，其余原样转出。
 * 平台预览和导出打包组件时也套着一层，时钟规则要两边一起改。 */
import { createElement, useEffect, useLayoutEffect, useRef } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { Canvas as FiberCanvas, events as pointerEvents, useStore, useThree } from '@react-three/fiber';
export * from '@react-three/fiber';

/** useFrame 的时间原本读墙上的钟，截帧有快有慢，用它做的动画就会乱跳。这里换成作品自己的时间：
 * elapsedTime 是当前帧的秒数，delta 是离上次多了几秒，往回跳时算 0，免得阻尼动画发散。
 * 只换钟，不改循环方式，贴图等内容晚到时照样会重画。frameloop="never" 由作者自己给时间，不动。 */
function FrameClock({ seconds }) {
  const store = useStore();
  const camera = useThree((state) => state.camera);
  const now = useRef(seconds);
  useLayoutEffect(() => {
    const { clock } = store.getState();
    const { getDelta, getElapsedTime } = Object.getPrototypeOf(clock);
    const manual = () => store.getState().frameloop === 'never';
    let last = 0;
    clock.getDelta = () => {
      if (manual()) return getDelta.call(clock);
      const delta = Math.max(0, now.current - last);
      last = clock.elapsedTime = now.current;
      return delta;
    };
    clock.getElapsedTime = () => (manual() ? getElapsedTime.call(clock) : now.current);
  }, [store]);
  useLayoutEffect(() => {
    now.current = seconds;
    store.getState().invalidate();
  }, [store, seconds]);
  // <Html> 的位置按相机算。手动循环在换相机之后没人再画，这里原地补画一次，时间不往前走。
  useEffect(() => {
    const { frameloop, clock, advance } = store.getState();
    if (frameloop === 'never') advance(clock.elapsedTime);
  }, [store, camera]);
  return null;
}

/** fiber 画完第一遍才说出事件挂在哪个元素上，drei 的 <Html> 会因此换一次挂载点。
 * 组件和页面共用 react-dom 时，旧挂载点清理得晚，会把新内容清空，所以一开始就把那个元素给它。 */
const connectedFrom = (events, source) => (store) => {
  const outer = store.getState().gl.domElement.parentElement?.parentElement;
  return { ...events(store), connected: (source && 'current' in source ? source.current : source) ?? outer };
};

export function Canvas({ children, events = pointerEvents, ...props }) {
  const seconds = useCurrentFrame() / useVideoConfig().fps;
  return createElement(FiberCanvas, { ...props, events: events && connectedFrom(events, props.eventSource) },
    createElement(FrameClock, { seconds }), children);
}
