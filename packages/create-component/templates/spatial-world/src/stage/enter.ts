/**
 * 镜头表里的一个词：这个镜头怎么进来。不写就是硬切。
 *
 *   {beat: 'map', at: 0, from: …, to: …, enter: 'out'},
 *   {beat: 'street', at: 0, from: …, enter: {by: 'whip', way: 'left'}},
 *
 *   whip   甩过来：上一个镜头甩出去，这个镜头接着甩进来。同一刻的几个地方、一件事传到另一件事
 *   crash  撞过来：冲到上一个镜头正看着的那一点，这边从一样亮、一样糊里弹开。一锤定音，一部片一两次
 *   match  两样东西接在同一个位置、一样大。was、now 是它们各自的半径，中心是两边正看着的点，不在那里就写成 {at, size}：
 *          enter: {by: 'match', was: 0.4, now: 60}
 *   into   钻进去：上一个镜头正看着的地方浮出这个镜头的画面，推进去就到了。说到纸上、屏上、窗里的那个地方
 *   out    退出来：上一个画面变成一张照片，放在这个镜头正看着的地方，镜头从照片上退开。从现场回到桌面、地图、档案
 *          这两种要有桌面、纸、墙、窗、屏来放，空地上照片会飘在半空，那里改用 focus 或 whip。嵌进窗、屏、报纸里就不要白边，中心和高照那块面写：{by: 'into', bare: true, at: [0, 1.4, 0], size: 0.9}
 *   focus  虚掉再对上：两边都化成光斑，在最虚的时候换。想起来、过了一阵、从一样东西想到另一样
 *
 * 前后两个镜头的场景、光、调色都照各自的时间写，不用管换的那一下两边怎么同时在：另一边只画一次，像照片一样留着用。
 * 后三种要靠平台入口合成，经过 cameraAt 交出去的 join 才认得出来：自己包一层机位时写 {...pose, eye: …}，别丢掉其余的，第二个参数也传进去。
 * 旁白落在换的那一下就早半拍起动；前后都别停住，接着往同一个方向走最顺。一样的接法别连着用三次。
 */
import {add, clamp01, ease, mix, mix3, scale, softEase, type V3} from './maths';
import {axes, crashSides, cross, dot, flash, less, unit, whipSides, zoom, type Sides, type Spot} from './joins';
import type {CameraPose} from './types';

type Way = 'left' | 'right' | 'up' | 'down';
type Options = {
  /** whip 是镜头甩往哪边，into、out 是照片从哪边来、往哪边走。不写是右边 */ way?: Way;
  /** 撞、钻、退的那一点，不写是镜头正看着的点 */ at?: V3;
  /** into、out 那幅画面在世界里多高，不写大约是画面的三分之一 */ size?: number;
  /** into、out 那幅画面朝哪边。不写时俯视就平放在桌面上，平视就立着正对镜头 */ face?: V3;
  /** into、out 不要白边，直接长在那块面上 */ bare?: boolean;
  /** 一共几秒 */ takes?: number;
  /** whip 甩出去多少度，不写是 28。甩到的地方也要有东西 */ turn?: number;
};
export type EnterWord = 'whip' | 'crash' | 'into' | 'out' | 'focus';
export type Enter = EnterWord | ({by: EnterWord} & Options) | {by: 'match'; was: number | Spot; now: number | Spot};

/** 一幅画面放在世界里：中心、朝向、哪边是上、多高 */
export type Sheet = {at: V3; face: V3; up: V3; size: number; /** 显出来几成 */ show: number; /** 占满画面几成，1 是正好铺满 */ full: number; /** 不要白边 */ bare: boolean};
/** 正在换的这一帧怎么合成，由 changes.ts 照着画 */
export type Joining = {by: 'into' | 'out' | 'focus'; /** 换的那一刻，第几秒 */ when: number; /** 离换还有几秒，负数是还没换 */ s: number; takes: number; sheet?: Sheet};

const FRAME = 1 / 30;
/** 画面自己放大几倍，用在换的前后：推着的那股劲不能在换的那一帧断掉 */
const grown = (pose: CameraPose, by: number): CameraPose => ({...pose, fov: (Math.atan(1 / (zoom(pose.fov) * by)) * 360) / Math.PI});
const TAKES = {whip: 0.6, crash: 0.8, into: 1.6, out: 1.7, focus: 0.8};
/** 钻进去、退出来那一瞬间放大得多快，每秒几倍的对数；两边都照它走 */
const RATE = 2.2;

/**
 * was、now 是换的那一刻两边的机位；room 是前后两个镜头各有几秒，放不下时动作自己缩短。
 */
export function sidesOf(enter: Exclude<Enter, {by: 'match'}>, when: number, was: CameraPose, now: CameraPose, room: [before: number, after: number]): Sides {
  const {by, way = 'right', at, size, face, bare = false, takes: asked, turn = 28}: {by: EnterWord} & Options = typeof enter === 'string' ? {by: enter} : enter;
  const takes = Math.min(asked ?? TAKES[by], 1.2 * Math.min(...room));
  if (by === 'whip') return whipSides([was.fov, now.fov], way, turn, takes);
  if (by === 'crash') {
    // 停在还认得出是什么的地方，也不闪成一片白
    const {before, after} = crashSides(at ?? was.look, 0.2), over = (s: number) => 1 + (flash(s) - 1) * 0.22;
    return {before: (pose, s) => ({...before(pose, s), over: over(s)}), after: (pose, s) => ({...after(pose, s), over: over(s)})};
  }

  if (by === 'focus') {
    const blur = (pose: CameraPose, s: number): CameraPose => Math.abs(s) > takes / 2 ? pose : {...pose, join: {by, when, s, takes}};
    return {before: blur, after: blur};
  }

  // into 的画面放在旧镜头看着的地方，out 的放在新镜头看着的地方。两种是同一个动作，一个正着走，一个倒着走
  const base = by === 'into' ? was : now, spot = at ?? base.look, far = less(base.eye, spot), away = Math.hypot(...far);
  const tilt = Math.asin(Math.max(-1, Math.min(1, far[1] / away)));
  const normal = unit(face ?? (Math.abs(tilt) > 0.5 ? [0, Math.sign(tilt), 0] : [far[0], 0, far[2]]));
  const onto = (v: V3) => less(v, scale(normal, dot(v, normal)));
  const above = onto(axes(base).above), up = unit(Math.hypot(...above) > 0.05 ? above : onto(axes(base).ahead));
  const high = size ?? (0.72 * away) / zoom(base.fov);
  /** full 从 0 到 1：从原来的机位走到正对着那幅画面、正好铺满 */
  const closing = (pose: CameraPose, close: number, lean: number): CameraPose => {
    const from = less(pose.eye, spot), length = Math.hypot(...from), end = (high / 2) * zoom(pose.fov);
    const toward = unit(mix3(scale(from, 1 / length), normal, lean));
    return {
      ...pose, eye: add(spot, scale(toward, Math.exp(mix(Math.log(length), Math.log(end), close)))),
      look: mix3(pose.look, spot, lean), up: unit(mix3(pose.up, up, lean)),
    };
  };
  const [slow, fast] = [takes * 0.72, takes * 0.28];   // 走近或退远的那一边长，另一边只留一点余劲
  const depth = Math.max(0.2, Math.log(away / ((high / 2) * zoom(base.fov)))), power = Math.max(1.6, (RATE * slow) / depth);
  const rate = (power * depth) / slow, soft = 0.2;
  const loose = !bare && Math.abs(normal[1]) > 0.5, right = scale(cross(up, normal), way === 'left' ? -1 : 1);
  /** 平放的照片顺着桌面推进来、抽出去；立着的和嵌进去的淡入淡出 */
  const sheet = (u: number): Sheet => {
    const gone = loose ? clamp01(1 - u / 0.42) ** 2 : 0, turn = 0.24 * gone;
    return {
      at: add(spot, add(scale(right, gone * high * 3.6), scale(up, -gone * high * 0.5))), up: add(scale(up, Math.cos(turn)), scale(right, Math.sin(turn))),
      face: normal, size: high, show: loose ? Number(u > 0) : ease(0, 0.4, u), full: u ** power, bare,
    };
  };
  const close = (pose: CameraPose, u: number, s: number): CameraPose => u <= 0 ? pose
    : {...closing(pose, u ** power, softEase(0, 0.92, u)), join: {by, when, s, takes, sheet: sheet(u)}};
  // 另一边：放大的那股劲从换的那一刻起慢慢收住（into），或者攒起来（out）
  const rest = (pose: CameraPose, s: number) => {
    const left = Math.exp((-Math.abs(s) * rate) / soft) - Math.exp((-Math.max(fast, 0.2) * 1.6 * rate) / soft);
    return left <= 0 ? pose : grown(pose, Math.exp(-soft * left));
  };
  return by === 'into'
    ? {before: (pose, s) => { const u = clamp01(1 + (s + FRAME) / slow); return close(pose, u, s); }, after: rest}
    : {before: (pose, s) => rest(pose, s + FRAME), after: (pose, s) => { const u = clamp01(1 - s / slow); return close(pose, u, s); }};
}

/** 画面右边朝哪，合成时用 */
export const sideOf = ({face, up}: Pick<Sheet, 'face' | 'up'>) => cross(up, face);
