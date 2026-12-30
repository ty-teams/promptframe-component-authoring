/**
 * 「回家」两个字的骨头：一笔一笔怎么走。手指在车窗上写、霓虹灯管怎么弯、雪地里脚印往哪踩，都照着它来。
 * 再加上字体里那个有粗细的样子，一起算成两张小图交给着色器，一个点离笔画多远、写到第几成轮到它，查一下就知道。
 *
 * 换别的字：在 STROKES 里照样写。每个字画在 100 乘 100 的格子里，左上角是 0 0；一笔里接连写两遍同一个点，就是一个硬折角，不写就走圆弧。
 */
import type * as THREE from 'three';
import {faceOf} from '../../stage/text';

export type Spot = [number, number];
const STROKES: Record<string, Spot[][]> = {
  回: [
    [[14, 15], [13, 48], [15, 88]],
    [[14, 16], [48, 13], [85, 14], [85, 14], [86, 50], [84, 89]],
    [[36, 37], [35, 52], [36, 67]],
    [[36, 37], [50, 35], [64, 36], [64, 36], [63, 66]],
    [[36, 66], [50, 65], [63, 65]],
    [[15, 86], [50, 84], [85, 85]],
  ],
  家: [
    [[49, 3], [54, 12]],
    [[16, 20], [15, 27], [11, 35]],
    [[16, 22], [50, 19], [87, 20], [87, 20], [79, 33]],
    [[29, 38], [50, 36], [73, 36]],
    [[52, 37], [41, 47], [21, 57]],
    [[42, 47], [56, 60], [60, 77], [55, 93], [55, 93], [44, 87]],
    [[54, 58], [38, 70], [16, 79]],
    [[59, 70], [41, 84], [14, 95]],
    [[83, 45], [73, 54], [61, 61]],
    [[61, 60], [73, 76], [93, 92]],
  ],
};

/** 几个点连成一条顺的线，每两点之间切 n 段 */
function smooth(points: Spot[], n: number) {
  const out: Spot[] = [points[0]!];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [a, b, c, d] = [points[Math.max(0, i - 1)]!, points[i]!, points[i + 1]!, points[Math.min(points.length - 1, i + 2)]!];
    for (let k = 1; k <= n; k += 1) { const u = k / n; out.push([0, 1].map(j => 0.5 * (2 * b[j]! + (c[j]! - a[j]!) * u + (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * u * u + (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * u ** 3)) as Spot); }
  }
  return out;
}

export type Bone = {a: Spot; b: Spot; from: number; to: number};
/** 每个字摆在哪，字的正中。一个字高 1 */
export type Seat = {char: string; at: Spot};

/** 把所有笔画折成一小段一小段，from、to 是写到全程的几成。写字的人抬笔、挪过去也要一点时间 */
export function bonesOf(seats: Seat[]) {
  const bones: Bone[] = [], lift = 0.12;
  let gone = 0;
  for (const {char, at} of seats) for (const stroke of STROKES[char] ?? []) {
    const line = smooth(stroke.map(([x, y]): Spot => [at[0] + x / 100 - 0.5, at[1] + 0.5 - y / 100]), 7);
    line.slice(1).forEach((b, i) => { const a = line[i]!, long = Math.hypot(b[0] - a[0], b[1] - a[1]); if (long > 1e-6) { bones.push({a, b, from: gone, to: gone + long}); gone += long; } });
    gone += lift;
  }
  return bones.map(bone => ({...bone, from: bone.from / gone, to: bone.to / gone}));
}

/** 脚印：顺着笔画走，一左一右。tip 是鞋尖朝哪，order 是走到全程的几成时踩下去的 */
export function stepsOf(bones: Bone[], stride = 0.076) {
  const steps: {at: Spot; tip: Spot; order: number}[] = [];
  let walked = stride * 0.5, foot = 1;
  for (const {a, b, from, to} of bones) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]), tip: Spot = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    for (; walked < long; walked += stride) { const u = walked / long; steps.push({at: [a[0] + (b[0] - a[0]) * u - tip[1] * 0.03 * foot, a[1] + (b[1] - a[1]) * u + tip[0] * 0.03 * foot], tip, order: from + (to - from) * u}); foot = -foot; }
    walked -= long;
  }
  return steps;
}

/** 一行里每个点离最近的墨有多远的平方。两边各扫一遍，不用一个个比 */
function spread(line: Float64Array, n: number, out: Float64Array, spot: Int32Array, edge: Float64Array) {
  let k = 0;
  spot[0] = 0; edge[0] = -Infinity; edge[1] = Infinity;
  for (let q = 1; q < n; q += 1) {
    const cross = (r: number) => (line[q]! + q * q - (line[r]! + r * r)) / (2 * q - 2 * r);
    let s = cross(spot[k]!);
    while (s <= edge[k]!) { k -= 1; s = cross(spot[k]!); }
    k += 1; spot[k] = q; edge[k] = s; edge[k + 1] = Infinity;
  }
  for (let q = 0, i = 0; q < n; q += 1) { while (edge[i + 1]! < q) i += 1; out[q] = (q - spot[i]!) ** 2 + line[spot[i]!]!; }
}
function far(ink: Uint8ClampedArray, wide: number, high: number, inside: boolean) {
  const n = Math.max(wide, high), grid = new Float64Array(wide * high), line = new Float64Array(n), out = new Float64Array(n), spot = new Int32Array(n), edge = new Float64Array(n + 1);
  for (let i = 0; i < grid.length; i += 1) grid[i] = ink[i * 4 + 3]! > 127 === inside ? 0 : 1e9;
  for (let x = 0; x < wide; x += 1) { for (let y = 0; y < high; y += 1) line[y] = grid[y * wide + x]!; spread(line, high, out, spot, edge); for (let y = 0; y < high; y += 1) grid[y * wide + x] = out[y]!; }
  for (let y = 0; y < high; y += 1) { line.set(grid.subarray(y * wide, (y + 1) * wide)); spread(line, wide, out, spot, edge); for (let x = 0; x < wide; x += 1) grid[y * wide + x] = Math.sqrt(out[x]!); }
  return grid;
}

/**
 * 两张图，都铺满 page 那么大一块，正中是原点。
 *   word   r 离黑体字的边多远（字里是负的）  g 离宋体字的边多远  b 离笔画的骨头多远  a 写到几成时轮到这里
 *   steps  r 离鞋印的边多远  g 第几成时踩下去  b 顺着鞋底  a 横着鞋底
 */
export function wordMaps(three: typeof THREE, seats: Seat[], page: Spot, bones: Bone[]) {
  const dense = 200, wide = Math.round(page[0] * dense), high = Math.round(page[1] * dense), half = three.DataUtils.toHalfFloat;
  const inked = (family: string, weight: number) => {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, {width: wide * 2, height: high * 2});
    const pen = canvas.getContext('2d', {willReadFrequently: true})!;
    Object.assign(pen, {font: faceOf(family, weight, dense * 2), textAlign: 'center'});
    for (const {char, at} of seats) { const box = pen.measureText(char); pen.fillText(char, (at[0] + page[0] / 2) * dense * 2 + (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2, (page[1] / 2 - at[1]) * dense * 2 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2); }
    const {data} = pen.getImageData(0, 0, wide * 2, high * 2), [outer, inner] = [far(data, wide * 2, high * 2, true), far(data, wide * 2, high * 2, false)];
    /** 四格并一格，边上的台阶就平了 */
    return (x: number, y: number) => { let sum = 0; for (const i of [y * 4 * wide + x * 2, y * 4 * wide + x * 2 + 1, (y * 2 + 1) * wide * 2 + x * 2, (y * 2 + 1) * wide * 2 + x * 2 + 1]) sum += outer[i]! - inner[i]! + (outer[i]! > 0 ? -0.5 : 0.5); return sum / 4 / (dense * 2); };
  };
  const [sans, serif] = [inked('sans', 900), inked('title', 900)], word = new Uint16Array(wide * high * 4), steps = new Uint16Array(wide * high * 4).fill(0);
  for (let y = 0, i = 0; y < high; y += 1) for (let x = 0; x < wide; x += 1, i += 4) {
    const px = (x + 0.5) / dense - page[0] / 2, py = (y + 0.5) / dense - page[1] / 2;
    let near = 9, when = 0, early = 9;
    for (const {a, b, from, to} of bones) {
      const [ex, ey] = [b[0] - a[0], b[1] - a[1]], u = Math.min(1, Math.max(0, ((px - a[0]) * ex + (py - a[1]) * ey) / (ex * ex + ey * ey))), d = Math.hypot(px - a[0] - ex * u, py - a[1] - ey * u), order = from + (to - from) * u;
      if (d < near) { near = d; when = order; }
      if (d < 0.055 && order < early) early = order;   // 几笔交叉的地方，先写的那一笔走过就算写到了
    }
    word.set([half(sans(x, high - 1 - y)), half(serif(x, high - 1 - y)), half(near), half(early < 9 ? early : when)], i);
    steps.set([half(0.5), half(2), 0, 0], i);
  }
  const depth = new Float32Array(wide * high).fill(0.5);
  for (const {at, tip, order} of stepsOf(bones)) {
    const reach = 0.09, [x0, x1] = [-reach, reach].map(d => Math.round((at[0] + d + page[0] / 2) * dense)), [y0, y1] = [-reach, reach].map(d => Math.round((at[1] + d + page[1] / 2) * dense));
    for (let y = Math.max(0, y0!); y < Math.min(high, y1!); y += 1) for (let x = Math.max(0, x0!); x < Math.min(wide, x1!); x += 1) {
      const dx = (x + 0.5) / dense - page[0] / 2 - at[0], dy = (y + 0.5) / dense - page[1] / 2 - at[1], along = dx * tip[0] + dy * tip[1], over = dx * -tip[1] + dy * tip[0];
      const oval = (u: number, v: number, a: number, b: number) => (Math.hypot(u / a, v / b) - 1) * b, d = Math.min(oval(along - 0.014, over, 0.036, 0.0215), oval(along + 0.038, over, 0.018, 0.017)), k = y * wide + x;
      if (d < depth[k]!) { depth[k] = d; steps.set([half(d), half(order), half(along), half(over)], k * 4); }
    }
  }
  const made = (data: Uint16Array) => { const map = new three.DataTexture(data, wide, high, three.RGBAFormat, three.HalfFloatType); Object.assign(map, {minFilter: three.LinearFilter, magFilter: three.LinearFilter, needsUpdate: true}); return map; };
  return {word: made(word), steps: made(steps), /** 一点在黑体字里有多深，字里是正的 */ inside: (x: number, y: number) => { const [i, k] = [Math.floor((x + page[0] / 2) * dense), Math.floor((page[1] / 2 - y) * dense)]; return i < 0 || k < 0 || i >= wide || k >= high ? -1 : -sans(i, k); }};
}
