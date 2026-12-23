/**
 * 把 story.ts 里的节拍、机位和天光换算成「第几秒是什么样」。
 *
 * 只有一条规矩：全部是时间的纯函数，不保存上一帧的状态。
 * 渲染会从任意一帧开始，也会把一部片拆成几段同时渲染，存了状态就会对不上。
 */
import {add, curve, curve3, scale, type V3} from './maths';
import type {CameraPose, Light, Path, Story, World} from './types';

export type Timeline = ReturnType<typeof createTimeline>;

/** changes 只写要改的那几段，其余用 story.ts 里的时长 */
export function createTimeline(story: Story, changes: Record<string, number> = {}) {
  const start: Record<string, number> = {};
  const seconds: Record<string, number> = {};
  let total = 0;
  for (const beat of story.beats) {
    start[beat.id] = total;
    seconds[beat.id] = changes[beat.id] ?? beat.seconds;
    total += seconds[beat.id]!;
  }
  /** 某一段走到百分之 u 时是第几秒 */
  const when = (id: string, u = 0) => {
    if (start[id] === undefined) throw new Error(`story.ts 的 beats 里没有「${id}」这一段`);
    return start[id] + seconds[id]! * u;
  };
  const times = (keys: {beat: string; at: number}[], name: string) => {
    const list = keys.map(key => when(key.beat, key.at));
    list.forEach((time, i) => {
      if (i && time <= list[i - 1]!) throw new Error(`story.ts 的 ${name} 第 ${i + 1} 行没有排在上一行后面`);
    });
    return list;
  };

  const cameraTimes = times(story.camera, 'camera');
  const eye = curve3(cameraTimes, story.camera.map(key => key.eye));
  const look = curve3(cameraTimes, story.camera.map(key => key.look));
  const fov = curve(cameraTimes, story.camera.map(key => key.fov));

  const lightTimes = times(story.light, 'light');
  const sunHeight = curve(lightTimes, story.light.map(key => key.sun));
  const fog = curve(lightTimes, story.light.map(key => key.fog));
  const color = (pick: 'sunColor' | 'zenith' | 'horizon' | 'glow') => curve3(lightTimes, story.light.map(key => key[pick]));
  const colors = {sunColor: color('sunColor'), zenith: color('zenith'), horizon: color('horizon'), glow: color('glow')};
  const turn = (story.sunAzimuth * Math.PI) / 180;

  return {
    story, start, seconds, total, when,
    /** 机位表在这一刻的值，都是相对主角的偏移 */
    framingAt: (t: number) => ({eye: eye(t), look: look(t), fov: fov(t)}),
    lightAt(t: number): Light {
      const height = (sunHeight(t) * Math.PI) / 180;
      return {
        sun: [Math.cos(height) * Math.sin(turn), Math.sin(height), -Math.cos(height) * Math.cos(turn)],
        sunColor: colors.sunColor(t), zenith: colors.zenith(t), horizon: colors.horizon(t), glow: colors.glow(t),
        fog: fog(t),
      };
    },
  };
}

/** 主角可以急停，镜头要有惯性：取前后一小段时间的平均位置 */
export function smoothed(at: (t: number) => V3, total: number, reach = 0.17) {
  return (t: number): V3 => {
    let sum: V3 = [0, 0, 0];
    let weight = 0;
    for (let i = -5; i <= 5; i += 1) {
      const w = Math.exp(-(i * i) / 9);
      sum = add(sum, scale(at(Math.min(total, Math.max(0, t + (i * reach) / 5))), w));
      weight += w;
    }
    return scale(sum, 1 / weight);
  };
}

/** 镜头跟着主角走：机位 = 主角的平滑位置 + 机位表里的偏移 */
export function follow(timeline: Timeline, subjectAt: (t: number) => V3) {
  const subject = smoothed(subjectAt, timeline.total);
  return (t: number): CameraPose => {
    const at = subject(t);
    const frame = timeline.framingAt(t);
    return {eye: add(at, frame.eye), look: add(at, frame.look), up: [0, 1, 0], fov: frame.fov};
  };
}

const paths = new WeakMap<object, Map<string, Path>>();
/** 同一组时长只算一次 */
export function pathFor<P extends Path>(world: World<P>, beats: Record<string, number>): P {
  let known = paths.get(world);
  if (!known) paths.set(world, (known = new Map()));
  const key = JSON.stringify(beats);
  let path = known.get(key) as P | undefined;
  if (!path) known.set(key, (path = world.createPath(createTimeline(world.story, beats))));
  return path;
}
