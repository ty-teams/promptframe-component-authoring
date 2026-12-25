/** 一切由时间算出：滚筒转到哪、每根钢片弯多少、镜头站在桌边还是骑在滚筒上。 */
import {add, clamp01, curve, ease, mix, mix3, scale, softEase, type V3} from '../../stage/maths';
import {createRig, sunAt, type Timeline} from '../../stage/timeline';
import type {CameraKey, CameraPose, Light, Path} from '../../stage/types';
import {notes, TEETH, TURN, wound} from './song';

/** 滚筒：轴心高度、半径、钉子多高。钢片尖比钉子顶近一点点，才拨得到 */
export const DRUM = {y: 3, r: 1.1, pin: 0.11};
const REACH = DRUM.r + DRUM.pin;
export const TIP = REACH - 0.004;
const SPIN = (Math.PI * 2) / TURN;
/** 角度从正上方量起，往远处（-z）转过去是正。钉子在 90 度上下碰到钢片，转到 LET_GO 松开 */
const LET_GO = Math.PI - Math.asin(TIP / REACH);
const BEND = REACH * Math.cos(Math.asin(TIP / REACH));
const PRESS = BEND / (REACH * SPIN);

export const toothX = (i: number) => (i - (TEETH.length - 1) / 2) * 0.145;
/** 钢片多长：低音长，高音短 */
export const toothLength = (i: number) => mix(1.75, 0.85, i / (TEETH.length - 1));
/** 滚筒上某个角度、离轴 r 的一点 */
export const onDrum = (x: number, angle: number, r: number): V3 => [x, DRUM.y + Math.cos(angle) * r, -Math.sin(angle) * r];
/** 这根钉子长在滚筒的哪个角度 */
export const pinAngle = (time: number) => LET_GO - time * SPIN;

/** 站在桌边看的机位，坐标是世界坐标 */
const OUTSIDE: CameraKey[] = [
  {beat: 'hook', at: 0, eye: [10, 13, 31], look: [0.3, 6.6, 0], fov: 34},
  {beat: 'hook', at: 0.2, eye: [9, 13, 28.5], look: [0.3, 6.4, 0], fov: 34},
  {beat: 'hook', at: 0.75, eye: [1.6, 7.6, 4.9], look: [0.4, 3.6, -0.6], fov: 44},
  {beat: 'drum', at: 0.1, eye: [0.7, 5, 1.7], look: [0.5, 3.6, -0.8], fov: 46},
  {beat: 'pluck', at: 0.6, eye: [0.2, 5.1, 0.3], look: [0.1, 3, -1.5], fov: 44},
  {beat: 'comb', at: 0.02, eye: [-0.95, 4.9, -0.2], look: [-0.85, 3, -1.55], fov: 44},
  {beat: 'comb', at: 0.3, eye: [-0.95, 4.2, -0.72], look: [-0.75, 2.95, -1.6], fov: 44},
  {beat: 'comb', at: 0.72, eye: [0.7, 4.15, -0.75], look: [0.8, 2.95, -1.5], fov: 44},
  {beat: 'comb', at: 0.95, eye: [1.2, 5.2, 1.4], look: [1.1, 3.5, -1.5], fov: 46},
  {beat: 'fan', at: 0.25, eye: [2.9, 5.5, 1.3], look: [1.95, 3.9, -1.4], fov: 46},
  {beat: 'fan', at: 0.6, eye: [3.05, 5.5, 0.35], look: [2.08, 4.78, -2.1], fov: 43},
  {beat: 'fan', at: 0.88, eye: [2.95, 5.45, 0.2], look: [2.08, 4.8, -2.1], fov: 43},
  {beat: 'out', at: 0.18, eye: [2.6, 8.2, 5.5], look: [0.4, 3.8, -0.8], fov: 44},
  {beat: 'out', at: 0.55, eye: [-4, 19, 18.5], look: [0, 5.2, -1], fov: 36},
  {beat: 'out', at: 1, eye: [-4.8, 20, 20.5], look: [0, 5.4, -1.2], fov: 36},
];
/** 骑在滚筒上的机位，相对那根钉子的脚：往右、离开滚筒面、往转动的前方，各多远 */
const RIDING: CameraKey[] = [
  {beat: 'hook', at: 0.7, eye: [0.6, 0.9, -1.2], look: [0, 0, 0.2], fov: 46},
  {beat: 'drum', at: 0.3, eye: [0.4, 0.4, -0.85], look: [-0.06, 0.1, 0.3], fov: 48},
  {beat: 'drum', at: 0.75, eye: [-0.24, 0.24, -0.62], look: [0.02, 0.1, 0.2], fov: 46},
  {beat: 'pluck', at: 0.2, eye: [-0.24, 0.22, -0.46], look: [0.01, 0.1, 0.06], fov: 42},
  {beat: 'pluck', at: 0.46, eye: [-0.2, 0.24, -0.38], look: [0.01, 0.1, 0.04], fov: 40},
  {beat: 'pluck', at: 1, eye: [-0.3, 0.3, -1.2], look: [0, 0.2, 0.1], fov: 44},
];

const light: Light = {
  sun: sunAt(55, -118), sunColor: [4.4, 3.4, 2.35],
  zenith: [0.03, 0.034, 0.045], horizon: [0.13, 0.095, 0.07], glow: [0.45, 0.28, 0.14], fog: 0,
};

export type BoxPath = Path & {
  /** 滚筒转过的角度 */
  turnAt(t: number): number;
  /** 第 i 根钢片尖弯下去多少，ring 是刚响过的亮度 */
  toothAt(i: number, t: number): {bend: number; ring: number};
  /** 盖子掀开多少弧度 */
  lidAt(t: number): number;
  focusAt(t: number): {distance: number; blur: number};
};

export function createPath(timeline: Timeline): BoxPath {
  const {when} = timeline;
  const turnAt = (t: number) => wound(t) * SPIN;
  // 镜头跟着的那根钉子：在 pluck 这段走到一半时，正好轮到它拨响
  const target = when('pluck', 0.5);
  const ride = notes.filter(note => note.lead).map(note => {
    const turns = Math.round((target - note.time) / TURN);
    return {...note, time: note.time + turns * TURN};
  }).reduce((a, b) => (Math.abs(b.time - target) < Math.abs(a.time - target) ? b : a));

  // 每根钢片什么时候被松开，前后各多算一圈
  const releases = TEETH.map((_, i) => notes.filter(note => note.tooth === i)
    .flatMap(note => [-1, 0, 1, 2].map(turn => note.time + turn * TURN)).sort((a, b) => a - b));
  const toothAt = (i: number, t: number) => {
    const now = wound(t);
    const list = releases[i]!;
    const next = list.findIndex(time => time > now);
    const since = now - (list[next - 1] ?? -99);
    const held = clamp01(1 - ((list[next] ?? 999) - now) / PRESS);       // 钉子正压着它
    const ring = Math.exp(-since * 3.2);
    return {bend: -BEND * (held + (1 - held) * ring * Math.cos(since * 52)), ring: ring * (1 - held)};
  };

  const outside = createRig(timeline, OUTSIDE);
  const riding = createRig(timeline, RIDING);
  /** 0 站在桌边，1 骑在滚筒上。慢慢变，就是落上去和松开手 */
  const aboard = (t: number) => softEase(when('hook', 0.62), when('drum', 0.34), t) * (1 - softEase(when('pluck', 0.56), when('comb', 0.04), t));
  /** 钉子一松开钢片，镜头就在原地刹住，不跟着它钻到钢片底下去 */
  const braked = (x: number) => (x < -0.6 ? x : x > 0.6 ? 0 : x - (x + 0.6) ** 2 / 2.4);
  const cameraAt = (t: number): CameraPose => {
    const far = outside(t);
    const k = aboard(t);
    if (k <= 0) return {...far, up: [0, 1, 0]};
    const near = riding(t);
    const angle = LET_GO + braked(wound(t) - ride.time) * SPIN;
    const foot = onDrum(toothX(ride.tooth), angle, DRUM.r);
    const out: V3 = [0, Math.cos(angle), -Math.sin(angle)];
    const ahead: V3 = [0, -Math.sin(angle), -Math.cos(angle)];
    const from = ([side, up, forward]: V3) => add(add(foot, [side, 0, 0]), add(scale(out, up), scale(ahead, forward)));
    return {eye: mix3(far.eye, from(near.eye), k), look: mix3(far.look, from(near.look), k), up: mix3([0, 1, 0], out, k), fov: mix(far.fov, near.fov, k)};
  };
  const blur = curve(
    [when('hook', 0.3), when('drum', 0.2), when('pluck', 0.3), when('comb', 0.3), when('fan', 0.3), when('fan', 0.6), when('out', 0.1), when('out', 0.4)],
    [0.1, 0.55, 0.9, 0.7, 0.35, 0.75, 0.6, 0.12]);
  return {
    timeline, cameraAt, turnAt, toothAt,
    lightAt: () => light,
    lidAt: t => mix(0.12, 1.86, softEase(0.1, when('hook', 0.72), t)),
    focusAt: t => {
      const {eye, look} = cameraAt(t);
      return {distance: Math.hypot(eye[0] - look[0], eye[1] - look[1], eye[2] - look[2]), blur: blur(t) * ease(-1, 0, t)};
    },
  };
}
