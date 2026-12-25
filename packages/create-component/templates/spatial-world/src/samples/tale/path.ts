/** 时间到画面的全部换算：每一段看哪个世界、镜头在哪、光标在哪、字打到哪。 */
import {add, clamp01, curve, curve3, ease, mix, mix3, scale, softEase, type V3} from '../../stage/maths';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {Light, Path} from '../../stage/types';
import {TOWER} from './city';
import type {Mark} from './cursor';
import {READ} from './page';
import {createOrbit, keyFrom, side, type Key, type Orbit} from './rig';
import {DESK, SHEET} from './star';
import {BOOK} from './temple';
import {SCREEN} from './tower';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const span = (t: number, a: number, b: number, c: number, d: number) => ease(a, b, t) * (1 - ease(c, d, t));

/** 过一串点的平滑曲线，按走过的路程均匀走。u 从 0 到 1 */
export function spline(points: V3[]) {
  const raw = (u: number): V3 => {
    const x = clamp01(u) * (points.length - 1);
    const i = Math.min(points.length - 2, Math.floor(x));
    const f = x - i;
    const p = (k: number) => points[clamp(k, 0, points.length - 1)]!;
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    return [0, 1, 2].map(
      k => 0.5 * (2 * b[k]! + (c[k]! - a[k]!) * f + (2 * a[k]! - 5 * b[k]! + 4 * c[k]! - d[k]!) * f * f + (3 * b[k]! - a[k]! - 3 * c[k]! + d[k]!) * f ** 3),
    ) as V3;
  };
  const N = 600;
  const gone = [0];
  for (let i = 1; i <= N; i += 1) {
    const [a, b] = [raw((i - 1) / N), raw(i / N)];
    gone.push(gone[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return (u: number): V3 => {
    const want = clamp01(u) * gone[N]!;
    let [low, high] = [0, N];
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (gone[mid]! <= want) low = mid;
      else high = mid;
    }
    return raw((low + (want - gone[low]!) / (gone[high]! - gone[low]! || 1)) / N);
  };
}

/** 一段连续的镜头。clock 把现在换算成这个世界自己的时间：平时就是现在，倒带时往回走 */
export type Run = {world: 0 | 1 | 2; from: number; to: number; orbit: Orbit; clock(t: number): number};

/** 世界里的一页纸：摆在哪、朝哪仰、缩到多小 */
export type Leaf = {at: V3; el: number; size: number};
const onLeaf = (leaf: Leaf, x: number, z = 0.02): V3 => {
  const e = (leaf.el * Math.PI) / 180;
  return add(leaf.at, [x * leaf.size, z * leaf.size * Math.sin(e), z * leaf.size * Math.cos(e)]);
};
/** 打了几个字，光标在哪 */
const caret = (count: number) => count - 2.4;
const FULL = caret(5);

// ------------------------------------------------------------------ 三个世界里镜头飞过的路
export const TEMPLE: V3 = [0, 9, -104];
export const HILL_EYE: V3[] = [[2, 5.6, 12.5], [3.6, 3.1, -4], [7, 4.8, -20], [-3, 4.9, -38], [5, 6.4, -56], [-1.5, 9.6, -74], [0, 11, -88]];
export const HILL_LEAF: Leaf = {at: add(TEMPLE, BOOK.at), el: BOOK.el, size: BOOK.size};
/** 沿街低飞，拐两个直角弯，再盘上钟楼 */
export const CITY_EYE: V3[] = [
  [1.5, 7.5, 13],
  [2.9, 3.4, 0],
  [3, 1.3, -15],
  [3, 1.15, -34],
  [3.1, 1.25, -49],
  [4.6, 1.45, -54.6],
  [9, 1.6, -56],
  [17, 1.7, -56],
  [22.6, 1.8, -56.2],
  [26.2, 2.2, -58.6],
  [27, 3.2, -65],
  [28, 9, -75],
  [31, 18, -83.5],
  [29, 27, -89],
  [27.2, 31.8, -92.5],
];
export const CITY_LEAF: Leaf = {at: add(TOWER, SCREEN.at), el: SCREEN.el, size: SCREEN.size};
/** 从纸上的洞里钻下去，穿过飘着稿纸的星空。只用来给稿纸让路 */
export const SPACE_EYE: V3[] = [[2, 8, 0], [2, 0, 0], [2.4, -12, -1], [5, -24, -2], [8, -40, -8], [9, -50, -14], [8, -60, -24], [5, -67, -32], [1, -71, -40], DESK];
export const STAR_LEAF: Leaf = {at: add(DESK, SHEET.at), el: SHEET.el, size: SHEET.size};

export type TalePath = Path & {
  runs: Run[];
  runAt(t: number): Run;
  /** 这个世界自己的时间 */
  clockAt(t: number): number;
  mistAt(t: number): {far: number; at: V3; top: number; thick: number; lit: V3; dim: V3} | undefined;
  /** 纸吃光多少：0 是平的印刷色。下面几个都用世界自己的时间 */
  litAt(clock: number): number;
  /** 城：楼长起来多少、夜色漫了多远、灯亮了多少 */
  nightAt(clock: number): {up: number; wave: number; on: number};
  /** 山里天黑了多少 */
  duskAt(clock: number): number;
  /** 讲故事的人嘴张多大 */
  talkAt(clock: number): number;
  markAt(t: number): Mark;
  /** 光标飞着没有 */
  flyAt(t: number): number;
};

export function createPath(timeline: Timeline): TalePath {
  const {when} = timeline;
  const read = {far: READ.far, fov: READ.fov, az: 0, el: 90} as const;
  const page: V3 = [0, 0, 0];
  /** 镜头正对一页纸 */
  const onto = (at: number, leaf: Leaf): Key => ({at, focus: leaf.at, az: 0, el: leaf.el, far: READ.far * leaf.size, fov: READ.fov});

  /** 沿着一条路飞：眼睛在路上，看着前面一点；转弯时机身往里压 */
  function flightKeys(input: {
    road: (u: number) => V3;
    pace: (t: number) => number;
    from: number;
    to: number;
    count: number;
    ahead: number;
    goal: V3;
    goalFrom: number;
    fov: number;
    bank: number;
    most: number;
  }) {
    const {road, pace, count, ahead, goal, goalFrom} = input;
    const keys: Key[] = [];
    let az = 0;
    for (let i = 0; i < count; i += 1) {
      const t = mix(input.from, input.to, i / (count - 1));
      const u = pace(t);
      const eye = road(u);
      const focus = mix3(road(Math.min(1, u + ahead)), goal, ease(goalFrom, goalFrom + 0.2, u));
      const [back, next] = [road(Math.max(0, u - 0.04)), road(Math.min(1, u + 0.04))];
      const cross = (eye[0] - back[0]) * (next[2] - eye[2]) - (eye[2] - back[2]) * (next[0] - eye[0]);
      const step = Math.hypot(next[0] - back[0], next[2] - back[2]) ** 2 / 4 || 1;
      const key = keyFrom(t, eye, focus, input.fov, clamp((cross / step) * input.bank, -input.most, input.most) * (1 - ease(goalFrom, goalFrom + 0.1, u)), az);
      az = key.az;
      keys.push(key);
    }
    return keys;
  }

  // ---------------------------------------------------------------- 山
  const flight = spline(HILL_EYE);
  const pace = curve([when('open', 0.86), when('fly', 0.12), when('fly', 0.45), when('fly', 0.8), when('temple', 0.02)], [0, 0.13, 0.52, 0.87, 1]);
  const hills = createOrbit([
    {at: 0, focus: page, ...read},
    {at: when('open', 0.36), focus: [0.3, 0, 0], ...read, far: 9.8},
    {at: when('open', 0.62), focus: [1.6, 1, -1], az: 0, el: 48, far: 11.5, fov: 46},
    ...flightKeys({
      road: flight,
      pace,
      from: when('open', 0.9),
      to: when('fly', 0.98),
      count: 30,
      ahead: 0.09,
      goal: add(TEMPLE, [0, 1.15, 0]),
      goalFrom: 0.72,
      fov: 58,
      bank: 26,
      most: 15,
    }),
    {at: when('temple', 0.24), focus: add(TEMPLE, [0, 1.35, 0]), az: -11, el: 5, far: 7.6, fov: 50},
    {at: when('temple', 0.54), focus: add(TEMPLE, [0, 1.12, -0.2]), az: 9, el: 6, far: 4.2, fov: 44},
    {at: when('temple', 0.74), focus: HILL_LEAF.at, az: 5, el: 10, far: 2.7, fov: 41},
    onto(when('temple', 0.985), HILL_LEAF),
  ]);

  // ---------------------------------------------------------------- 城
  const street = spline(CITY_EYE);
  const drive = curve([when('edit2', 0.84), when('city', 0.1), when('city', 0.38), when('city', 0.62), when('city', 0.86), when('tower', 0.08)], [0, 0.12, 0.42, 0.67, 0.88, 1]);
  const town = createOrbit([
    {at: when('edit2'), focus: page, ...read},
    {at: when('edit2', 0.56), focus: [0.3, 0, 0], ...read, far: 9.8},
    {at: when('edit2', 0.74), focus: [1.4, 1.2, -1], az: 0, el: 46, far: 12, fov: 50},
    ...flightKeys({
      road: street,
      pace: drive,
      from: when('edit2', 0.9),
      to: when('tower', 0.04),
      count: 52,
      ahead: 0.05,
      goal: add(TOWER, [0, 1.3, -0.4]),
      goalFrom: 0.72,
      fov: 66,
      bank: 30,
      most: 24,
    }),
    {at: when('tower', 0.26), focus: add(TOWER, [0, 1.5, -0.6]), az: 12, el: 3, far: 6.6, fov: 48},
    {at: when('tower', 0.54), focus: add(TOWER, [0, 1.25, -0.1]), az: -9, el: 5, far: 3.9, fov: 43},
    {at: when('tower', 0.76), focus: CITY_LEAF.at, az: -4, el: 9, far: 2.6, fov: 40},
    onto(when('tower', 0.985), CITY_LEAF),
  ]);

  // ---------------------------------------------------------------- 星
  const space = createOrbit([
    {at: when('edit3'), focus: page, ...read},
    {at: when('edit3', 0.6), focus: [0.3, 0, 0], ...read, far: 9.8},
    {at: when('edit3', 0.92), focus: [1.8, 0, 0], az: 0, el: 89, far: 7.6, fov: 42},
    {at: when('space', 0.17), focus: [2, -8, -0.5], az: 0, el: 86, far: 8.4, fov: 60, roll: 6},
    {at: when('space', 0.42), focus: [4, -34, -8], az: 10, el: 66, far: 12, fov: 64, roll: 16},
    {at: when('space', 0.66), focus: [3, -58, -26], az: 26, el: 40, far: 14, fov: 60, roll: 9},
    {at: when('space', 0.9), focus: add(DESK, [0, -0.6, 0]), az: 15, el: 23, far: 17, fov: 50},
    {at: when('lamp', 0.12), focus: add(DESK, [0, 0.5, 0]), az: 2, el: 17, far: 8, fov: 46},
    {at: when('lamp', 0.38), focus: add(DESK, [0, 0.82, 0.12]), az: -21, el: 17, far: 3.5, fov: 44},
    {at: when('lamp', 0.62), focus: add(STAR_LEAF.at, [0, 0.02, 0]), az: -17, el: 50, far: 2.2, fov: 41},
    onto(when('lamp', 0.985), STAR_LEAF),
  ]);

  // ---------------------------------------------------------------- 倒带：从最里面一口气退回第一张纸
  const same = (t: number) => t;
  type Shot = Omit<Key, 'at'> & {u: number; /** 这个世界自己的时间退到哪 */ clock: number};
  /** 一个世界的倒退：讲故事的人停一眼，退到看得见整片天地，再落回开头那页纸 */
  const back = (world: 0 | 1 | 2, a: number, b: number, leaf: Leaf, told: number, shots: Shot[], start: number): Run => {
    const at = (u: number) => when('rewind', mix(a, b, u));
    return {
      world,
      from: at(0),
      to: at(1),
      clock: curve([at(0), ...shots.map(one => at(one.u)), at(1)], [told, ...shots.map(one => one.clock), start]),
      orbit: createOrbit([
        onto(at(0), leaf),
        ...shots.map(one => ({at: at(one.u), focus: one.focus, far: one.far, az: one.az, el: one.el, fov: one.fov, roll: one.roll})),
        {at: at(1), focus: page, ...read},
      ]),
    };
  };
  const runs: Run[] = [
    {world: 0, from: 0, to: when('edit2'), orbit: hills, clock: same},
    {world: 1, from: when('edit2'), to: when('edit3'), orbit: town, clock: same},
    {world: 2, from: when('edit3'), to: when('rewind'), orbit: space, clock: same},
    back(
      2,
      0,
      0.36,
      STAR_LEAF,
      when('lamp', 0.985),
      [
        {u: 0.2, clock: when('lamp', 0.7), focus: add(DESK, [0, 0.95, 0]), az: -6, el: 24, far: 4.6, fov: 46},
        {u: 0.33, clock: when('lamp', 0.5), focus: add(DESK, [0, 0.6, 0]), az: -4, el: 20, far: 7.4, fov: 48},
        {u: 0.6, clock: when('space', 0.62), focus: add(DESK, [2, 5, 4]), az: 8, el: 34, far: 40, fov: 54},
        {u: 0.8, clock: when('space', 0.2), focus: [2, -12, -2], az: 3, el: 84, far: 13, fov: 58, roll: 3},
      ],
      when('edit3'),
    ),
    back(
      1,
      0.36,
      0.68,
      CITY_LEAF,
      when('tower', 0.985),
      [
        {u: 0.18, clock: when('tower', 0.75), focus: add(TOWER, [0, 1.4, -0.2]), az: -3, el: 8, far: 5, fov: 46},
        {u: 0.32, clock: when('tower', 0.6), focus: add(TOWER, [0, 1.6, -0.4]), az: -5, el: 9, far: 8, fov: 48},
        {u: 0.62, clock: when('city', 0.5), focus: [13, 9, -58], az: -9, el: 25, far: 84, fov: 52},
        {u: 0.87, clock: when('edit2', 0.74), focus: [1.2, 1, -1], az: 0, el: 52, far: 14, fov: 48},
      ],
      when('edit2'),
    ),
    back(
      0,
      0.68,
      1,
      HILL_LEAF,
      when('temple', 0.985),
      [
        {u: 0.18, clock: when('temple', 0.75), focus: add(TEMPLE, [0, 1.25, -0.1]), az: 3, el: 7, far: 4.8, fov: 46},
        {u: 0.32, clock: when('temple', 0.55), focus: add(TEMPLE, [0, 1.5, 0]), az: 5, el: 8, far: 9, fov: 48},
        {u: 0.62, clock: when('fly', 0.42), focus: [0, 5, -58], az: 7, el: 24, far: 84, fov: 52},
        {u: 0.87, clock: when('open', 0.6), focus: [1.2, 0.8, -1], az: 0, el: 54, far: 14, fov: 46},
      ],
      0.3,
    ),
  ];
  const runAt = (t: number) => runs.reduce((last, run) => (t >= run.from - 1e-6 ? run : last), runs[0]!);
  const clockAt = (t: number) => runAt(t).clock(t);

  // ---------------------------------------------------------------- 光
  const day: Light = {sun: [0, 1, 0], sunColor: [2.6, 2.1, 1.45], zenith: [0.4, 0.36, 0.27], horizon: [1.02, 0.84, 0.56], glow: [0.9, 0.6, 0.28], fog: 0};
  const evening: Light = {sun: [0, 1, 0], sunColor: [1.5, 0.6, 0.22], zenith: [0.07, 0.085, 0.17], horizon: [0.5, 0.27, 0.17], glow: [0.7, 0.3, 0.1], fog: 0};
  const model: Light = {sun: [0, 1, 0], sunColor: [1.7, 1.6, 1.45], zenith: [0.36, 0.37, 0.4], horizon: [0.8, 0.77, 0.72], glow: [0.2, 0.18, 0.14], fog: 0};
  const moonlit: Light = {sun: [0, 1, 0], sunColor: [0.2, 0.3, 0.52], zenith: [0.012, 0.022, 0.062], horizon: [0.1, 0.1, 0.17], glow: [0.03, 0.04, 0.07], fog: 0};
  const cosmos: Light = {sun: sunAt(26, -52), sunColor: [1.25, 1.1, 1.3], zenith: [0.028, 0.034, 0.08], horizon: [0.06, 0.05, 0.12], glow: [0, 0, 0], fog: 0};
  const between = (a: Light, b: Light, u: number, sun: V3): Light => ({
    sun,
    fog: 0,
    sunColor: mix3(a.sunColor, b.sunColor, u),
    zenith: mix3(a.zenith, b.zenith, u),
    horizon: mix3(a.horizon, b.horizon, u),
    glow: mix3(a.glow, b.glow, u),
  });
  const duskAt = (t: number) => softEase(when('fly', 0.5), when('temple', 0.2), t);
  const nightAt = (t: number) => ({
    up: clamp01((t - when('edit2', 0.62)) / 2.7),
    wave: 190 * ease(when('edit2', 0.7), when('city', 0.3), t) ** 2,
    on: ease(when('edit2', 0.86), when('city', 0.14), t),
  });
  const litAt = (t: number) =>
    t < when('edit2')
      ? span(t, when('open', 0.38), when('open', 0.7), when('temple', 0.84), when('temple', 0.985))
      : t < when('edit3')
        ? span(t, when('edit2', 0.56), when('edit2', 0.84), when('tower', 0.84), when('tower', 0.985))
        : span(t, when('edit3', 0.62), when('edit3', 0.95), when('lamp', 0.84), when('lamp', 0.985));
  const talkAt = (t: number) =>
    (span(t, when('temple', 0.18), when('temple', 0.24), when('temple', 0.86), when('temple', 0.92)) +
      span(t, when('tower', 0.18), when('tower', 0.24), when('tower', 0.86), when('tower', 0.92)) +
      span(t, when('lamp', 0.18), when('lamp', 0.24), when('lamp', 0.86), when('lamp', 0.92))) *
    clamp01(0.45 + 0.4 * Math.sin(t * 13) + 0.35 * Math.sin(t * 7.3 + 1));

  // ---------------------------------------------------------------- 光标
  /** 一趟飞行：从纸上起飞，带着镜头走，绕讲故事的人一圈，落到他手里那页纸上 */
  type Trip = {
    typed(t: number): number;
    go: number;
    loose: number;
    lead(t: number): V3;
    hop: number;
    late: number;
    visits: [number, V3][];
    land: [number, number];
    small: [number, number, number];
    leaf: Leaf;
    sway: number;
  };
  const fly = (trip: Trip, last: V3) => {
    const visit = curve3([trip.late, ...trip.visits.map(one => one[0]), trip.land[1]], [trip.lead(trip.late), ...trip.visits.map(one => one[1]), last]);
    return (t: number): Mark => {
      const off = softEase(trip.go, trip.loose, t);
      const late = t >= trip.late;
      const at = late ? visit(t) : mix3([caret(trip.typed(t)), 0.02, 0], trip.lead(t), off);
      if (!late) at[1] += trip.hop * Math.sin(Math.PI * off) * (1 - off);
      const land = ease(trip.land[0], trip.land[1], t);
      const small = softEase(trip.small[0], trip.small[1], t);
      return {
        at,
        size: Math.exp(mix(Math.log(trip.small[2]) * small, Math.log(trip.leaf.size), land)),
        turn: 0,
        tilt: late ? -trip.leaf.el * land : -90 * (1 - ease(0, 0.4, off)),
        lean: 15 * Math.sin(t * trip.sway + 1.4) * ease(0.1, 0.6, off) * (1 - land),
        on: 1,
      };
    };
  };
  const homes = [HILL_LEAF, CITY_LEAF, STAR_LEAF].map(leaf => onLeaf(leaf, FULL));
  const [type2, type3] = [[when('edit2', 0.24), when('edit2', 0.44)], [when('edit3', 0.16), when('edit3', 0.25), when('edit3', 0.4), when('edit3', 0.52)]] as const;
  const trips = [
    fly(
      {
        typed: t => (t > 1.15 ? 5 : t > 0.75 ? 4 : 3),
        go: when('open', 0.38),
        loose: when('open', 0.95),
        hop: 2.2,
        sway: 2.3,
        lead: t => add(flight(Math.min(1, pace(t) + 0.08)), [0.8 * Math.sin(t * 2.3), 0.1 + 0.4 * Math.sin(t * 3.1), 0]),
        late: when('fly', 0.9),
        visits: [
          [when('temple', 0.1), add(TEMPLE, [0.4, 1.9, 3.2])],
          [when('temple', 0.24), add(TEMPLE, [1.35, 1.65, 0.5])],
          [when('temple', 0.36), add(TEMPLE, [0.1, 2.15, -1.35])],
          [when('temple', 0.48), add(TEMPLE, [-0.85, 1.55, 0.45])],
          [when('temple', 0.62), add(homes[0]!, [0.12, 0.22, 0.42])],
        ],
        land: [when('temple', 0.62), when('temple', 0.76)],
        small: [when('fly', 0.86), when('temple', 0.16), 0.42],
        leaf: HILL_LEAF,
      },
      homes[0]!,
    ),
    fly(
      {
        typed: t => (t < type2[0] ? 5 : t < type2[1] ? 4 : 5),
        go: when('edit2', 0.6),
        loose: when('city', 0.14),
        hop: 3,
        sway: 2.7,
        lead: t => add(street(Math.min(1, drive(t) + 0.045)), [0.3 * Math.sin(t * 2.7), 0.1 + 0.2 * Math.sin(t * 3.3), 0]),
        late: when('city', 0.92),
        visits: [
          [when('tower', 0.08), add(TOWER, [0.9, 2.0, 2.6])],
          [when('tower', 0.22), add(TOWER, [1.5, 2.6, -0.6])],
          [when('tower', 0.36), add(TOWER, [0, 2.75, -1.1])],
          [when('tower', 0.5), add(TOWER, [-1.0, 1.9, 0.4])],
          [when('tower', 0.64), add(homes[1]!, [0.12, 0.24, 0.46])],
        ],
        land: [when('tower', 0.63), when('tower', 0.77)],
        small: [when('city', 0.8), when('tower', 0.14), 0.4],
        leaf: CITY_LEAF,
      },
      homes[1]!,
    ),
    fly(
      {
        typed: t => (t < type3[0] ? 5 : t < type3[1] ? 4 : t < type3[2] ? 3 : t < type3[3] ? 4 : 5),
        go: when('edit3', 0.7),
        loose: when('space', 0.2),
        hop: 1.6,
        sway: 2.1,
        lead: t => add(space.focusAt(t + 0.12), [1.1 * Math.sin(t * 2.1), 0.5 * Math.sin(t * 2.9), 0.9 * Math.cos(t * 1.7)]),
        late: when('space', 0.9),
        visits: [
          [when('lamp', 0.08), add(DESK, [-1.3, 2.5, 0.9])],
          [when('lamp', 0.2), add(DESK, [0.35, 2.15, -0.5])],
          [when('lamp', 0.33), add(DESK, [1.05, 1.35, -0.1])],
          [when('lamp', 0.47), add(DESK, [0.3, 1.32, -0.42])],
          [when('lamp', 0.6), add(homes[2]!, [0.05, 0.36, 0.08])],
        ],
        land: [when('lamp', 0.6), when('lamp', 0.75)],
        small: [when('space', 0.7), when('lamp', 0.12), 0.34],
        leaf: STAR_LEAF,
      },
      homes[2]!,
    ),
  ];
  const [wipe1, wipe2] = [when('edit4', 0.16), when('edit4', 0.27)];
  const gone = [when('rewind', 0), when('rewind', 0.36), when('rewind', 0.68), when('rewind', 1)] as const;
  /** 倒带时光标钉在画面上不动，整个世界在它身后退走 */
  const pinned = (t: number): Mark => {
    const {orbit} = runAt(t);
    const size = orbit.farAt(t) / READ.far;
    const pose = orbit.cameraAt(t);
    const dir: V3 = add(pose.eye, scale(pose.look, -1));
    const az = Math.atan2(dir[0], dir[2]);
    const el = Math.asin(clamp(dir[1], -1, 1));
    const x = mix(caret(3), FULL, ease(gone[0], gone[1], t) * (1 - ease(gone[2], gone[3], t)));
    const at = add(add(orbit.focusAt(t), scale([Math.cos(az), 0, -Math.sin(az)], x * size)), scale(side((az * 180) / Math.PI, (el * 180) / Math.PI), 0.02 * size));
    return {at, size, tilt: (-el * 180) / Math.PI, turn: (az * 180) / Math.PI, lean: 0, pinned: true, on: t > when('end', 0) && (t - when('end', 0)) % 1 > 0.6 ? 0 : 1};
  };
  const markAt = (t: number): Mark => {
    if (t >= when('rewind')) return pinned(t);
    if (t >= when('edit4'))
      return {
        at: onLeaf(STAR_LEAF, caret(t < wipe1 ? 5 : t < wipe2 ? 4 : 3)),
        size: STAR_LEAF.size,
        tilt: -STAR_LEAF.el,
        turn: 0,
        lean: 0,
        on: t > when('edit4', 0.45) && (t - when('edit4', 0.45)) % 0.9 > 0.55 ? 0 : 1,
      };
    const mark = trips[runAt(t).world]!(t);
    return t < 0.7 && t % 0.9 > 0.55 ? {...mark, on: 0} : mark;
  };
  const flyAt = (t: number) =>
    t < when('edit2')
      ? span(t, when('open', 0.38), when('open', 0.55), when('temple', 0.66), when('temple', 0.76))
      : t < when('edit3')
        ? span(t, when('edit2', 0.6), when('edit2', 0.78), when('tower', 0.66), when('tower', 0.77))
        : span(t, when('edit3', 0.7), when('edit3', 0.86), when('lamp', 0.64), when('lamp', 0.75));

  return {
    timeline,
    runs,
    runAt,
    clockAt,
    litAt,
    nightAt,
    duskAt,
    talkAt,
    markAt,
    flyAt,
    cameraAt: (t, seenFrom = t) => runAt(seenFrom).orbit.cameraAt(t, seenFrom),
    lightAt(t) {
      const {world, clock} = runAt(t);
      const c = clock(t);
      if (world === 0) return between(day, evening, duskAt(c), sunAt(mix(34, 13, duskAt(c)), -118));
      if (world === 2) return cosmos;
      const u = softEase(when('edit2', 0.66), when('city', 0.16), c);
      return between(model, moonlit, u, sunAt(mix(52, 36, u), -140));
    },
    mistAt(t) {
      const {world, clock, orbit} = runAt(t);
      const c = clock(t);
      const thick = softEase(when('open', 0.7), when('fly', 0.1), c);
      if (world !== 0 || thick < 0.002) return undefined;
      const u = duskAt(c);
      return {
        far: orbit.farAt(t),
        at: orbit.focusAt(t),
        top: 2.9,
        thick: 0.55 * thick,
        lit: mix3([1.15, 1.02, 0.8], [0.62, 0.36, 0.25], u),
        dim: mix3([0.6, 0.6, 0.54], [0.14, 0.13, 0.2], u),
      };
    },
  };
}
