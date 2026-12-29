/**
 * 接得住的换画面。直接切本身不跳，跳的是前后没有东西接着：位置、方向、颜色、动作，至少留一样过去。
 * 三个小工具各留一样。有更好的主意就不用它们；样子看 samples/transitions/ 的 whip、impact、match。
 *
 * 一、甩过去 whipTo：两台机位朝同一边猛转，在最糊的那一帧换。留下的是方向和速度。
 *
 *   cameraAt: whipTo({from: deskCamera, to: streetCamera, at: when('street', 0), way: 'right'}),
 *
 *   什么时候用：同一刻的几个地方、一件事传到另一件事，连着甩两三次也行。画面里本来就有东西往那边走，甩才有理由。
 *   别用：安静的、要人看清的地方；一分钟里甩得到处都是，就成了特效。
 *   甩的那半秒镜头会转出 turn 那么多度，那边也要有东西，全黑或全空就看不出在甩。at 之后换另一边的东西和光，照 whip.ts 的写法。
 *
 * 二、撞上去 crashInto：冲到一个面跟前，画面从正中间往外糊、过曝，另一边也从一样糊、一样亮里几帧落稳。留下的是颜色和那股劲。
 *
 *   const hit = crashInto({from: hallCamera, to: hillCamera, at: when('hill', 0), spot: [0, 2, 0]});
 *   return {timeline, cameraAt: hit.cameraAt, hit, …};                                  // createPath 里，hit 一起交出去
 *   look: cinema({grade: (t, path) => ({...base, exposure: path.hit.over(t)}), …})      // 过曝靠这一句，本来有 exposure 就相乘
 *
 *   满屏的颜色就是撞到的那个面自己的，所以 spot 选有花纹、照得亮的地方，光秃秃一片看不出在冲。新画面正中最好也有这个颜色。
 *   冲过来的是一样东西（球、槌子、水滴）就不写 spot，让它在 at 那一刻正好盖住画面正中。
 *   什么时候用：一锤定音、砸中、落地、按下去，一部片一两次。别用：连着撞，一下接一下地闪。
 *
 * 三、接同一个位置 matchTo：算出后一台机位，让后一样东西待在前一样东西的位置上、一样大。直接切，眼睛不用找。
 *
 *   const a = {eye: [0, 3, 2], look: [0, 0, 0], fov: 34};
 *   const b = matchTo(a, {at: YOLK, size: 0.4}, {at: SUN, size: 60}, {yaw: 20, pitch: 4});
 *   cameraAt: createShots(timeline, [{beat: 'egg', at: 0, from: near, to: a}, {beat: 'sun', at: 0, from: b, to: further}]),
 *
 *   at 是中心，size 是半径，也可以是一段长度，前后量法一样就行。后面不写就照原来的角度看；写 yaw、pitch 是从别的方向看
 *   （度：yaw 0 朝 -z，往右为正；pitch 往上为正），位置大小照样对得上。前后两个镜头接着往同一个方向走，更不觉得换过。
 *   什么时候用：两样东西形状像、意思连得上。别用：只是形状像、说不出关系的，观众会去猜。
 *
 * from、to 给什么都行：createRig 配 follow 的、createShots 的、自己写的 t => 机位，或者上一个 whipTo 返回的，所以能一处接一处。
 * 换的那一帧，两边机位都按同一边来算（cameraAt 的第二个参数），运动模糊前后都在。自己包一层时把第二个参数也传进去：(t, seen) => 机位(t, seen)。
 * 糊的长度由 cinema.ts 照着 whip 拉长；plain 没有运动模糊，甩过去只会像跳。
 */
import {add, mix3, scale, softEase, type V3} from './maths';
import type {CameraPose, Framing} from './types';

export type Camera = (t: number, seenFrom?: number) => Framing & Partial<CameraPose>;
type Way = 'left' | 'right' | 'up' | 'down';
/** 换之前、换之后各怎么动机位。s 是离换的那一刻几秒，换之前是负数 */
export type Sides = {before(pose: CameraPose, s: number): CameraPose; after(pose: CameraPose, s: number): CameraPose};

const RAD = Math.PI / 180;
export const less = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(...a) || 1));
/** 画面放大多少：同样转一度、挪一步，在画面上走多远 */
export const zoom = (fov: number) => 1 / Math.tan((fov * RAD) / 2);

/** 镜头自己的三个方向：画面的右、上、前 */
export function axes({eye, look, up = [0, 1, 0]}: Framing) {
  const ahead = unit(less(look, eye));
  const right = unit(cross(ahead, up));
  return {ahead, right, above: cross(right, ahead), away: Math.hypot(...less(look, eye))};
}

/** 在 at 那一帧从 from 换到 to。shot 接着往下数，切点先取整到帧 */
function cut(from: Camera, to: Camera, at: number, fps = 30) {
  const when = Math.round(at * fps) / fps;
  const last = from(when - 0.5 / fps).shot ?? 0;
  return {
    when,
    side(t: number, seenFrom = t) {
      const after = seenFrom + 1e-4 >= when;
      const pose = (after ? to : from)(t, seenFrom);
      return {after, pose: {...pose, up: pose.up ?? ([0, 1, 0] as V3), shot: after ? last + 1 + (pose.shot ?? 0) : pose.shot ?? 0}};
    },
  };
}

/** 越转越快，换的那一刻最快，再一路慢下来。fovs 是换的那一刻两边的视角：两边在画面上走得一样快，才像同一下 */
export function whipSides([was, now]: [was: number, now: number], way: Way = 'right', turn = 45, takes = 0.6): Sides {
  const [leave, land] = [takes * 0.4, takes * 0.6];
  const rest = (turn * (land / leave) * zoom(was)) / zoom(now);
  const swing = (pose: CameraPose, u: number, degrees: number): CameraPose => {
    if (u === 0) return {...pose, whip: pose.whip ?? 0};
    const a = degrees * u ** 3 * RAD * (way === 'right' || way === 'up' ? 1 : -1);
    const {ahead, right, above, away} = axes(pose);
    const flat = way === 'left' || way === 'right';
    const facing = add(scale(ahead, Math.cos(a)), scale(flat ? right : above, Math.sin(a)));
    return {
      ...pose, look: add(pose.eye, scale(facing, away)), whip: Math.min(1, u * u),
      up: flat ? pose.up : add(scale(above, Math.cos(a)), scale(ahead, -Math.sin(a))),
    };
  };
  return {
    before: (pose, s) => swing(pose, Math.max(0, 1 + s / leave), turn),
    after: (pose, s) => swing(pose, Math.max(0, 1 - s / land), -rest),
  };
}

export function whipTo({from, to, at, way, turn, takes}: {
  from: Camera; to: Camera;
  /** 第几秒换 */
  at: number;
  /** 镜头往哪边转，不写是往右 */
  way?: Way;
  /** 换之前一共转多少度，不写是 45。换之后转多少，照两边速度一样算出来 */
  turn?: number;
  /** 从起甩到停稳几秒，不写是 0.6，换在五分之二处 */
  takes?: number;
}): (t: number, seenFrom?: number) => CameraPose {
  const {when, side} = cut(from, to, at);
  const sides = whipSides([from(when - 1e-3).fov, to(when).fov], way, turn, takes);
  return (t, seenFrom) => {
    const {after, pose} = side(t, seenFrom);
    return sides[after ? 'after' : 'before'](pose, t - when);
  };
}

export type Crash = {
  cameraAt(t: number, seenFrom?: number): CameraPose;
  /** 换的那一刻，第几秒 */
  when: number;
  /** 这一刻过曝几倍，乘到 grade 的 exposure 上。平时是 1 */
  over(t: number): number;
};
const RUSH = 0.4;
/** 冲过去过曝几倍 */
export const flash = (s: number) => 1 + (s + 1e-4 < 0 ? 3 * Math.max(0, 1 + (s + 1 / 30) / 0.14) ** 2 : 1.3 * Math.exp(-s * 11));
/** close 是停在离那一点还剩几成的地方 */
export const crashSides = (spot?: V3, close = 0.05): Sides => ({
  before(pose, s) {
    const u = spot ? Math.max(0, (s + RUSH + 1 / 30) / RUSH) : 0;   // 切前最后一帧正好贴到面上
    if (!spot || u === 0) return {...pose, whip: pose.whip ?? 0};
    const near = add(spot, scale(less(pose.eye, spot), close));
    return {...pose, eye: mix3(pose.eye, near, u ** 3), look: mix3(pose.look, spot, softEase(0, 0.8, u)), whip: Math.min(1, u ** 4)};
  },
  // 一开头也贴得很近，几帧里弹开，所以头几帧同样是从正中间往外糊；同时一震，四分之一秒收住
  after(pose, s) {
    const {right, above, away} = axes(pose);
    const grow = Math.exp(0.9 * Math.exp(-s * 12)), kick = Math.exp(-Math.max(0, s) * 13) * (away / zoom(pose.fov));
    const move = add(scale(right, 0.05 * kick * Math.sin(s * 71 + 0.6)), scale(above, -0.085 * kick * Math.cos(s * 58)));
    return {
      ...pose, look: add(pose.look, move), up: add(pose.up, scale(right, 0.028 * kick * Math.sin(s * 49 + 0.4) * (zoom(pose.fov) / away))),
      fov: (2 * Math.atan(1 / (zoom(pose.fov) * grow))) / RAD, whip: Math.max(pose.whip ?? 0, Math.min(1, 1.2 * Math.exp(-s * 12))),
    };
  },
});

export function crashInto({from, to, at, spot}: {
  from: Camera; to: Camera; at: number;
  /** 镜头撞在哪一点。不写就是别的东西撞上来，镜头照常走 */
  spot?: V3;
}): Crash {
  const {when, side} = cut(from, to, at);
  const sides = crashSides(spot);
  return {
    when,
    over: t => flash(t - when),
    cameraAt(t, seenFrom) {
      const {after, pose} = side(t, seenFrom);
      return sides[after ? 'after' : 'before'](pose, t - when);
    },
  };
}

/** 一样东西在哪、多大 */
export type Spot = {at: V3; size: number};
export function matchTo(before: Framing, was: Spot, now: Spot, view: {yaw?: number; pitch?: number; fov?: number} = {}): CameraPose {
  const old = axes(before);
  const fov = view.fov ?? before.fov;
  const offset = less(was.at, before.eye);
  const grow = now.size / was.size;
  const deep = dot(offset, old.ahead) * grow * (zoom(fov) / zoom(before.fov));   // 视角变了，站得远近跟着变，大小才一样
  let {ahead, right, above} = old;
  if (view.yaw !== undefined || view.pitch !== undefined) {
    const yaw = (view.yaw ?? Math.atan2(ahead[0], -ahead[2]) / RAD) * RAD;
    const pitch = (view.pitch ?? Math.asin(ahead[1]) / RAD) * RAD;
    ahead = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    right = [Math.cos(yaw), 0, Math.sin(yaw)];
    above = cross(right, ahead);
  }
  const eye = less(now.at, add(scale(ahead, deep), add(scale(right, dot(offset, old.right) * grow), scale(above, dot(offset, old.above) * grow))));
  return {eye, look: add(eye, scale(ahead, deep)), up: above, fov};
}
