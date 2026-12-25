/**
 * 把 story.ts 里的节拍换算成「第几秒」，再按片子的需要选镜头的走法：
 *   createRig    一组机位连成一条不断的线
 *   createShots  一张镜头表，到点硬切
 *   也可以都不用，自己写 cameraAt(t)
 *
 * 只有一条规矩：全部是时间的纯函数，不保存上一帧的状态。
 * 渲染会从任意一帧开始，也会把一部片拆成几段同时渲染，存了状态就会对不上。
 */
import {add, clamp01, curve, curve3, mix, mix3, scale, type V3} from './maths';
import type {CameraKey, CameraPose, Framing, Light, LightKey, Path, Shot, Story, World} from './types';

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
  return {story, start, seconds, total, when};
}

export const keyTimes = (timeline: Timeline, keys: {beat: string; at: number}[], name: string) => {
  const list = keys.map(key => timeline.when(key.beat, key.at));
  list.forEach((time, i) => {
    if (i && time <= list[i - 1]!) throw new Error(`${name} 第 ${i + 1} 行没有排在上一行后面`);
  });
  return list;
};

/** 连续镜头：过每个机位，速度不断 */
export function createRig(timeline: Timeline, keys: CameraKey[]) {
  const at = keyTimes(timeline, keys, '机位表');
  const eye = curve3(at, keys.map(key => key.eye));
  const look = curve3(at, keys.map(key => key.look));
  const fov = curve(at, keys.map(key => key.fov));
  if (!keys.some(key => key.roll)) return (t: number): Framing => ({eye: eye(t), look: look(t), fov: fov(t)});
  const roll = curve(at, keys.map(key => key.roll ?? 0));
  return (t: number): Framing => ({eye: eye(t), look: look(t), fov: fov(t), up: tilted(eye(t), look(t), roll(t))});
}

/** 机身往右压 degrees 度时，画面的上方朝哪 */
export function tilted(eye: V3, look: V3, degrees: number): V3 {
  const a = (degrees * Math.PI) / 180;
  const [x, z] = [look[0] - eye[0], look[2] - eye[2]];
  const side = Math.sin(a) / (Math.hypot(x, z) || 1);
  return [-z * side, Math.cos(a), x * side];
}

/** 硬切镜头：到点就换，中间没有过渡。帧号先取整，切点才不会差一帧 */
export function createShots(timeline: Timeline, shots: Shot[], fps = 30) {
  const at = keyTimes(timeline, shots, '镜头表').map(time => Math.round(time * fps) / fps);
  return (t: number): CameraPose => {
    let shot = 0;
    while (shot < shots.length - 1 && t + 1e-4 >= at[shot + 1]!) shot += 1;
    const {from, to = from, up = [0, 1, 0]} = shots[shot]!;
    const u = clamp01((t - at[shot]!) / ((at[shot + 1] ?? timeline.total) - at[shot]!));
    return {eye: mix3(from.eye, to.eye, u), look: mix3(from.look, to.look, u), fov: mix(from.fov, to.fov, u), up, shot};
  };
}

/** 天光：几个时刻之间平滑过渡。azimuth 是主光从正前方（-z）往右偏多少度，整片不变，方向感才稳 */
export function createDaylight(timeline: Timeline, keys: LightKey[], azimuth: number) {
  const at = keyTimes(timeline, keys, '天光表');
  const height = curve(at, keys.map(key => key.sun));
  const fog = curve(at, keys.map(key => key.fog));
  const color = (pick: 'sunColor' | 'zenith' | 'horizon' | 'glow') => curve3(at, keys.map(key => key[pick]));
  const colors = {sunColor: color('sunColor'), zenith: color('zenith'), horizon: color('horizon'), glow: color('glow')};
  return (t: number): Light => ({
    sun: sunAt(height(t), azimuth), fog: fog(t),
    sunColor: colors.sunColor(t), zenith: colors.zenith(t), horizon: colors.horizon(t), glow: colors.glow(t),
  });
}
/** 主光的方向：高度角和方位角，单位度 */
export function sunAt(height: number, azimuth: number): V3 {
  const h = (height * Math.PI) / 180;
  const a = (azimuth * Math.PI) / 180;
  return [Math.cos(h) * Math.sin(a), Math.sin(h), -Math.cos(h) * Math.cos(a)];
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

/** 镜头跟着一个主角走：机位 = 主角的平滑位置 + 机位表里的偏移 */
export function follow(timeline: Timeline, rig: (t: number) => Framing, subjectAt: (t: number) => V3) {
  const subject = smoothed(subjectAt, timeline.total);
  return (t: number): CameraPose => {
    const at = subject(t);
    const frame = rig(t);
    return {eye: add(at, frame.eye), look: add(at, frame.look), up: frame.up ?? [0, 1, 0], fov: frame.fov};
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
