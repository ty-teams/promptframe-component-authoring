/** 一切由时间算出：水汽走到哪、镜头在哪、光多亮、门化开多少。 */
import {add, curve, curve3, ease, mix, softEase, type V3} from '../../stage/maths';
import {createDaylight, smoothed, type Timeline} from '../../stage/timeline';
import type {CameraPose, Light, LightKey, Path} from '../../stage/types';

export const CAN: V3 = [-6.6, 9, -1.7];
export const LEAF: V3 = [-9.5, 13.2, -12.4];
export const AZIMUTH = -25;

type Key = readonly [beat: string, at: number, position: V3];
const MOTE: Key[] = [
  ['hook', 0, [-4.3, 10.7, 12.5]],
  ['hook', 0.2, [-4.7, 11.5, 5.2]],
  ['hook', 0.4, [-3.76, 12, 0.14]],
  ['hook', 0.5, [-3.78, 12.02, 0.15]],
  ['hook', 1, [-5.7, 12.9, 1.9]],
  ['roam', 0.5, [-6.4, 13.6, 1.5]],
  ['roam', 1, [-6.95, 12, -0.2]],
  ['can', 0.25, [-6.95, 10.75, -0.75]],
  ['can', 0.6, [-7.12, 10.08, -0.95]],
  ['can', 0.9, [-6.95, 10.35, -0.55]],
  ['want', 0.5, [-5.5, 11.5, 1.3]],
  ['want', 1, [-4.6, 12.1, 0.8]],
  ['push', 0.36, [-3.78, 12.25, 0.14]],
  ['push', 0.46, [-3.77, 12.27, 0.14]],
  ['push', 1, [-4.9, 14, 1.6]],
  ['inside', 0.5, [-4.5, 13.2, 2.1]],
  ['inside', 1, [-4.7, 12.4, 2.3]],
  ['turn', 0.6, [-5.6, 13, 1.2]],
  ['turn', 1, [-7.4, 13.7, -1.6]],
  ['leaf', 0.2, [-9.1, 13.8, -6.2]],
  ['leaf', 0.36, [-9.35, 13.7, -9.6]],
  ['leaf', 0.54, [LEAF[0], LEAF[1] + 0.3, LEAF[2]]],
  ['leaf', 0.6, LEAF],
  ['leaf', 1, LEAF],
];

/** 机位。写 'm' 是相对水汽的偏移，写 'w' 是世界坐标 */
type Cam = readonly [beat: string, at: number, on: 'm' | 'w', eye: V3, look: V3, fov: number];
const CAMERA: Cam[] = [
  // 先认出是一台冰箱，门边亮着一圈暖光；停不到两秒，跟着它一头扎向门缝
  ['hook', 0, 'w', [-2.6, 9.4, 26], [-0.9, 11.9, 0], 49],
  ['hook', 0.16, 'w', [-2.8, 9.6, 24.4], [-1.1, 12, 0], 48],
  ['hook', 0.46, 'm', [-1.9, 0.1, 1.9], [0.34, 0.14, -0.05], 34],
  ['hook', 0.62, 'm', [-1.75, 0.06, 1.8], [0.34, 0.12, -0.05], 33],
  ['roam', 0.1, 'm', [-0.4, -0.9, 6.4], [0.5, -0.5, -1], 36],
  ['roam', 0.52, 'w', [-4.6, 9.4, 20.5], [-4.2, 10.4, -3], 46],
  ['roam', 0.66, 'w', [-4.8, 9.5, 19.4], [-4.5, 10.4, -3], 45],
  ['can', 0.2, 'w', [-7.1, 10.5, 1.7], [-6.6, 9.85, -1.7], 32],
  ['can', 0.5, 'w', [-7.35, 9.95, -0.15], [-6.68, 9.82, -1.6], 31],
  ['can', 0.82, 'w', [-7.95, 9.78, -0.4], [-6.68, 9.78, -1.62], 31],
  ['want', 0.1, 'm', [-1.9, -0.7, 4.6], [0.9, 0.3, -0.4], 40],
  ['want', 0.52, 'w', [-7.6, 8.7, 5.6], [-2.9, 13.2, 0], 44],
  ['want', 0.98, 'm', [-2.5, 0, 1.9], [0.6, 0.1, -0.1], 34],
  ['push', 0.36, 'm', [-1.95, 0.2, 2.0], [0.4, 0.14, -0.05], 34],
  ['push', 0.5, 'm', [-1.8, 0.12, 1.85], [0.36, 0.14, -0.05], 33],
  ['inside', 0.02, 'w', [-6, 12.9, 4], [-3.5, 12.3, 0.2], 34],
  ['inside', 0.14, 'w', [-4.35, 11.7, 1.5], [-3.25, 12.9, -0.15], 42],
  ['inside', 0.29, 'w', [-4.0, 14.6, 1], [-3.05, 16.2, -0.2], 52],
  ['inside', 0.39, 'w', [-3.35, 15.9, 1.2], [-2.05, 16.7, -0.2], 55],
  ['inside', 0.49, 'w', [-1.5, 16.5, 1.7], [0.4, 16.8, -0.2], 54],
  ['inside', 0.6, 'w', [-0.9, 14.6, 12.5], [-0.2, 12.6, -0.1], 50],
  ['inside', 0.82, 'w', [-1.2, 9.6, 21.5], [-0.7, 9.1, 0], 45],
  ['inside', 0.96, 'w', [-1.4, 9.6, 21], [-0.8, 9.1, 0], 45],
  ['turn', 0.5, 'w', [-3.2, 9.9, 18.5], [-2.2, 9.7, 0], 45],
  ['turn', 1, 'm', [1, -0.1, 6.6], [-0.7, 0.1, -1], 40],
  ['leaf', 0.2, 'm', [0.55, 0.05, 4.2], [-0.05, 0.05, -0.5], 40],
  ['leaf', 0.38, 'm', [0.6, 0.12, 2.9], [0, 0.08, 0], 38],
  ['leaf', 0.6, 'm', [0.68, 0.2, 1.75], [0, 0.17, 0], 34],
  ['leaf', 1, 'm', [0.6, 0.14, 1.5], [0, 0.15, 0], 33],
];

const NIGHT = {sunColor: [3.3, 4.6, 6.8] as V3, zenith: [0.007, 0.012, 0.022] as V3, horizon: [0.035, 0.058, 0.1] as V3, glow: [0.1, 0.17, 0.3] as V3, fog: 0};
const LIGHT: LightKey[] = [
  {beat: 'hook', at: 0, sun: 34, ...NIGHT},
  {beat: 'turn', at: 0.9, sun: 34, ...NIGHT},
  {beat: 'leaf', at: 0.24, sun: 34, sunColor: [0, 0, 0], zenith: [0.02, 0.04, 0.09], horizon: [0.14, 0.16, 0.22], glow: [0.1, 0.09, 0.1], fog: 0},
  {beat: 'leaf', at: 0.25, sun: 2, sunColor: [0, 0, 0], zenith: [0.02, 0.041, 0.091], horizon: [0.24, 0.2, 0.25], glow: [0.4, 0.2, 0.14], fog: 0},
  {beat: 'leaf', at: 0.62, sun: 6, sunColor: [2.1, 1.15, 0.55], zenith: [0.022, 0.06, 0.14], horizon: [0.17, 0.15, 0.17], glow: [0.75, 0.34, 0.12], fog: 0.004},
  {beat: 'leaf', at: 1, sun: 8.5, sunColor: [3, 1.8, 0.95], zenith: [0.03, 0.075, 0.17], horizon: [0.23, 0.2, 0.2], glow: [0.95, 0.46, 0.17], fog: 0.004},
];

export type DewPath = Path & {
  lightAt(t: number): Light;
  moteAt(t: number): V3;
  /** 水珠多大。水汽是一粒小光点，落到叶子上才长成水珠 */
  radiusAt(t: number): number;
  glintAt(t: number): number;
  /** 门边有多暖，0 到 1 */
  heatAt(t: number): number;
  /** 开场门面上透出来的那圈暖光 */
  rimAt(t: number): number;
  /** 门化开多少 */
  openAt(t: number): number;
  focusAt(t: number): {distance: number; blur: number};
};

const distance = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function createPath(timeline: Timeline): DewPath {
  const {when, total} = timeline;
  const moteTimes = MOTE.map(([beat, at]) => when(beat, at));
  const route = curve3(moteTimes, MOTE.map(key => key[2]));
  const calm = curve([0, when('leaf', 0.45), when('leaf', 0.6), total], [1, 1, 0, 0]);
  const radiusAt = (t: number) => mix(0.026, 0.15, softEase(when('leaf', 0.56), when('leaf', 0.86), t));
  const moteAt = (t: number): V3 => {
    const near = 0.35 + 0.65 * (1 - touch(t)); // 贴近门边时晃得轻一点
    const sway = 0.07 * calm(t) * near;
    const lift = (radiusAt(t) - 0.026) * 0.85; // 水珠长大时，肚子还贴着叶面
    return add(route(t), [Math.sin(t * 1.7) * sway, Math.sin(t * 1.25 + 1) * sway + lift, Math.cos(t * 1.45) * sway]);
  };
  const touch = (t: number) => Math.max(
    ease(when('hook', 0.2), when('hook', 0.4), t) * (1 - ease(when('hook', 0.52), when('hook', 0.8), t)),
    ease(when('push', 0.1), when('push', 0.36), t) * (1 - ease(when('push', 0.5), when('push', 0.8), t)));
  const subject = smoothed(moteAt, total, 0.35);
  const camTimes = CAMERA.map(([beat, at]) => when(beat, at));
  const relative = (value: V3, on: 'm' | 'w', time: number): V3 => {
    if (on === 'm') return value;
    const m = subject(time);
    return [value[0] - m[0], value[1] - m[1], value[2] - m[2]];
  };
  const eye = curve3(camTimes, CAMERA.map((key, i) => relative(key[3], key[2], camTimes[i]!)));
  const look = curve3(camTimes, CAMERA.map((key, i) => relative(key[4], key[2], camTimes[i]!)));
  const fov = curve(camTimes, CAMERA.map(key => key[5]));
  const cameraAt = (t: number): CameraPose => {
    const at = subject(t);
    return {eye: add(at, eye(t)), look: add(at, look(t)), up: [Math.sin(bank(t)), Math.cos(bank(t)), 0], fov: fov(t)};
  };
  /** 贴着管子飞过顶角时，机身压一下 */
  const bank = curve([when('inside', 0.14), when('inside', 0.33), when('inside', 0.46), when('inside', 0.62)], [0, 0.42, 0.2, 0]);
  const wide = (t: number) => Math.max(
    1 - ease(when('hook', 0.16), when('hook', 0.44), t),
    ease(when('roam', 0.1), when('roam', 0.45), t) * (1 - ease(when('roam', 0.75), when('can', 0.15), t)),
    ease(when('inside', 0.5), when('inside', 0.75), t) * (1 - ease(when('turn', 0.6), when('turn', 1), t)));
  const onCan = (t: number) => ease(when('can', 0), when('can', 0.3), t) * (1 - ease(when('can', 0.85), when('want', 0.1), t));
  const onDoor = (t: number) => ease(when('push', 0.8), when('inside', 0.1), t) * (1 - ease(when('turn', 0.5), when('turn', 0.9), t));
  return {
    timeline, cameraAt, moteAt,
    subjectAt: moteAt,
    lightAt: createDaylight(timeline, LIGHT, AZIMUTH),
    radiusAt,
    glintAt: t => mix(1, 0.12, ease(when('leaf', 0.25), when('leaf', 0.6), t)),
    heatAt: t => {
      const breath = 0.5 + 0.5 * Math.sin(t * 1.5);
      const base = 0.16 + 0.05 * breath;
      const show = Math.max(
        1 - ease(when('hook', 0.75), when('roam', 0.5), t) * 0.75,
        ease(when('push', 0.12), when('push', 0.42), t) * (1 - ease(when('turn', 0.25), when('turn', 0.95), t) * 0.7));
      return Math.max(base, show * (0.86 + 0.14 * breath)) * (1 - ease(when('leaf', 0.1), when('leaf', 0.3), t));
    },
    rimAt: t => 0.9 * (1 - ease(when('hook', 0.2), when('hook', 0.42), t)),
    openAt: t => softEase(when('inside', 0.02), when('inside', 0.4), t) * (1 - softEase(when('turn', 0.02), when('turn', 0.42), t)),
    focusAt: t => {
      const {eye: from, look: to} = cameraAt(t);
      const mote = distance(from, moteAt(t));
      const can = distance(from, [CAN[0] - 0.14, CAN[1] + 0.8, CAN[2] + 0.33]);
      const door = distance(from, to);
      let away = mix(mote, can, onCan(t));
      away = mix(away, door, onDoor(t));
      return {distance: away, blur: mix(1, 0.32, wide(t)) * mix(1, 0.42, ease(when('leaf', 0.1), when('leaf', 0.3), t))};
    },
  };
}
