/**
 * 纸怎么弯、怎么折，只算位置，不管画面。平时用 paper.ts 就够了；要折成有厚薄、能撑开的东西，才自己拿 crease 去算每个顶点，做法见 samples/transitions/boat.ts。
 */
import {curve} from './maths';

export type Point = [number, number];
/** 一道折：折线过 at，翻起来的是 out 那一侧（度，0 朝右，90 朝上），toward 1 往正面翻，-1 往背面翻 */
export type Fold = {at: Point; out: number; toward?: 1 | -1; /** 翻过去的那片有多长，不写就自己量 */ reach?: number};

const STEP = 0.02; // 网格多密
const THICK = 0.0015;

const PRESS = curve([0, 0.36, 0.7, 0.82, 1], [0, 0.16, 1, 0.955, 1]);
/** 手折一下的快慢：起手慢，中间快，压到底弹回来一点，再按实 */
export const press = (from: number, to: number, t: number) => PRESS((t - from) / (to - from));

/**
 * 纸绕一条线弯过去，直接改 p。线过 at，弯的是 out 那一侧：先贴着半径 radius 的圆弯满 angle，再直着出去，越往外越慢半拍（lag）。
 * own 是这一点在平铺的纸上的位置，弯多少看它；p 可能已经被别的折带开了，带开的那一段跟着自己那片一起转。side 说的就是它在哪片：1 翻起来的，-1 留在原地的
 */
export function bend(p: number[], own: Point, at: Point, out: Point, angle: number, radius: number, toward = 1, lag = 0, side = 1) {
  const far = (own[0] - at[0]) * out[0] + (own[1] - at[1]) * out[1];
  if (far <= 0 || angle <= 0) return;
  const turn = Math.min(far / radius, angle);
  const rest = far - radius * turn;
  const [x, z] = [(p[0]! - own[0]) * out[0] + (p[1]! - own[1]) * out[1], p[2]! * toward]; // 带开了多少
  const middle = turn - (lag * rest) / 2;
  const tip = Math.min(Math.max(far + side * (Math.abs(x) + Math.abs(z)), 0) / radius, angle) - lag * rest;
  const away = radius * Math.sin(turn) + rest * Math.cos(middle) + x * Math.cos(tip) - z * Math.sin(tip) - far - x;
  p[0]! += away * out[0];
  p[1]! += away * out[1];
  p[2] = toward * (radius * (1 - Math.cos(turn)) + rest * Math.sin(middle) + x * Math.sin(tip) + z * Math.cos(tip));
}
/** 一道折做到 q：折线两边先一起松松地弓起来，再压成一条线。reach 是翻过去那片有多长，gap 是压平以后离原来那层多远 */
export function crease(p: number[], own: Point, line: {at: Point; out: Point; toward: number; side: number; reach: number; gap: number}, q: number) {
  if (q <= 0) return;
  const loose = 0.45 * line.reach * Math.cos((Math.PI * q) / 2) ** 2;
  const radius = line.gap / 2 + loose;
  // 从折线前面一点就开始弯，折线正好在弯的正中间。叠在一起的几层先绕同一个圆心弯，不互相穿过去；压平那一下才各自对齐折线
  const early = (Math.PI / 2) * (q * loose + (q ** 8 * line.gap) / 2);
  bend(p, own, [line.at[0] - early * line.out[0], line.at[1] - early * line.out[1]], line.out, Math.PI * q, radius, line.toward, (0.7 * Math.sin(Math.PI * q)) / line.reach, line.side);
}

type Line = {at: Point; out: Point};
export const direction = (degrees: number): Point => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
const beyond = (p: Point, {at, out}: Line) => (p[0] - at[0]) * out[0] + (p[1] - at[1]) * out[1];
const across = (p: Point, line: Line): Point => [0, 1].map(axis => p[axis]! - 2 * beyond(p, line) * line.out[axis]!) as Point;

/** 给 paper.ts 用：把纸切成小格，折线经过的格子沿折线切开，折痕才笔直。side 的第 i 位记着这一格在不在第 i 道折线翻起来的那一侧 */
export function cut([wide, tall]: Point, folds: Fold[]) {
  const [columns, rows] = [Math.ceil(wide / STEP), Math.ceil(tall / STEP)];
  let cells = Array.from({length: columns * rows}, (_, i) => {
    const ring = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]): Point => [(((i % columns) + x!) / columns - 0.5) * wide, ((Math.floor(i / columns) + y!) / rows - 0.5) * tall]);
    return {ring, now: ring, side: 0};
  });
  let [low, high] = [0, 0]; // 折到现在，这一叠纸最低和最高到哪
  const lines = folds.map(({at, out, toward = 1, reach = 0.01}, i) => {
    const line = {at, out: direction(out), toward, reach, radius: (toward > 0 ? high : -low) + THICK / 2};
    [low, high] = toward > 0 ? [low, 2 * line.radius - low] : [-2 * line.radius - high, high];
    cells = cells.flatMap(({ring, now, side}) => {
      const far = now.map(p => beyond(p, line));
      return [1, -1].filter(sign => far.some(d => d * sign > 1e-6)).map(sign => {
        const part = {ring: [] as Point[], now: [] as Point[], side: sign > 0 ? side | (1 << i) : side};
        far.forEach((d, k) => {
          const n = (k + 1) % far.length;
          const between = (list: Point[]) => [0, 1].map(axis => list[k]![axis]! + ((list[n]![axis]! - list[k]![axis]!) * d) / (d - far[n]!)) as Point;
          if (d * sign > -1e-6) { part.ring.push(ring[k]!); part.now.push(now[k]!); }
          if (d * far[n]! < -1e-12) { part.ring.push(between(ring)); part.now.push(between(now)); }
        });
        if (sign > 0) {
          line.reach = Math.max(line.reach, ...far);
          part.now = part.now.map(p => across(p, line));
        }
        return part;
      });
    });
    return line;
  });
  /** 这一片挨着哪几道折线。换成它在平铺的纸上的位置，从最后一道往前折：前一道还没折完，后一道就能开始 */
  const creasesOf = (side: number) => {
    let z = 0;
    return lines.map((line, i) => {
      const one = {step: i, at: line.at, out: line.out, toward: line.toward, side: side & (1 << i) ? 1 : -1, reach: line.reach, gap: 2 * (line.radius - z * line.toward)};
      for (let j = i - 1; j >= 0; j -= 1) {
        if (!(side & (1 << j))) continue;
        const tip = across([one.at[0] + one.out[0], one.at[1] + one.out[1]], lines[j]!);
        one.at = across(one.at, lines[j]!);
        one.out = [tip[0] - one.at[0], tip[1] - one.at[1]];
        one.toward *= -1;
      }
      if (side & (1 << i)) z = line.toward * 2 * line.radius - z;
      return one;
    }).reverse();
  };
  return {cells, creasesOf, reach: lines.map(line => line.reach)};
}
