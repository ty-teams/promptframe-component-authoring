/**
 * 小人的头发：一绺一绺叠起来的，每绺是一条扫出来的厚带子，有自己的发丝走向。figurebody.ts 用，平时不用看。
 * 坐标：头的正中是原点，半个头高是 1。两套身体共用一张表，写实的薄一些、收一些。
 */
import type * as THREE from 'three';
import type {Hair} from './actorbody';
import {onSkin, type Build} from './figurebody';
import {ease, mix, seededRandom, type V3} from './maths';
import {along, carve, cone, cross, dot, egg, merge, sculpt, unit, type Lump} from './sculpt';

/**
 * 一绺：走过的几个点 [朝哪（度，0 是正前，正的是他的左边）, 多高（度，90 是头顶）, 离头皮多远]，多宽，多厚。
 * root 是起头多窄（0 是尖的，1 是齐的），tip 是末端收得多尖（越大越尖）。
 */
type Lock = {on: V3[]; wide: number; thick: number; root?: number; tip?: number};
type Style = {
  locks: Lock[];
  /** 写实的头发本来收得贴，这种要蓬几倍 */
  full?: number;
  /** 底下垫着的一层：多厚，发际线在哪 */
  cap: {thick: number; brow: number; side: number; nape: number; /** 秃顶：两边的头发长到多高 */ bare?: number};
};
const flip = (list: Lock[]): Lock[] => list.map(one => ({...one, on: one.on.map(([a, b, c]): V3 => [-a, b, c])}));

/** 后脑下沿和后颈，几种短发共用。长短不一，才不像编的辫子 */
const NAPE: Lock[] = [
  {on: [[-106, 8, -0.05], [-114, -9, 0.12], [-122, -27, 0.12], [-128, -42, 0.03]], wide: 0.2, thick: 0.15, root: 0.3, tip: 1.3},
  {on: [[-128, 0, -0.05], [-137, -18, 0.13], [-146, -40, 0.11], [-153, -60, 0.01]], wide: 0.23, thick: 0.15, root: 0.3, tip: 1.3},
  {on: [[-152, 9, -0.05], [-160, -10, 0.14], [-168, -33, 0.13], [-174, -52, 0.02]], wide: 0.2, thick: 0.15, root: 0.3, tip: 1.3},
  {on: [[-178, -4, -0.05], [-184, -20, 0.12], [-189, -42, 0.11], [-191, -62, 0.0]], wide: 0.23, thick: 0.15, root: 0.3, tip: 1.3},
  {on: [[-203, 8, -0.05], [-210, -11, 0.14], [-215, -34, 0.12], [-216, -54, 0.01]], wide: 0.21, thick: 0.15, root: 0.3, tip: 1.3},
  {on: [[-228, 2, -0.05], [-235, -12, 0.12], [-240, -29, 0.1], [-242, -45, 0.01]], wide: 0.19, thick: 0.14, root: 0.3, tip: 1.3},
];
const SHORT: Style = {
  cap: {thick: 0.045, brow: 0.8, side: 0.93, nape: -0.62},
  locks: [
    ...NAPE,
    {on: [[-124, 72, -0.05], [-138, 58, 0.18], [-161, 36, 0.24], [-172, 9, 0.21], [-192, -16, 0.07]], wide: 0.3, thick: 0.2, root: 0.25, tip: 1.3},
    {on: [[-172, 76, -0.05], [-178, 56, 0.18], [-200, 35, 0.23], [-207, 14, 0.2], [-224, -4, 0.06]], wide: 0.3, thick: 0.2, root: 0.25, tip: 1.3},
    {on: [[-238, 76, -0.05], [-222, 56, 0.18], [-236, 32, 0.22], [-239, 5, 0.18], [-252, -17, 0.05]], wide: 0.29, thick: 0.2, root: 0.25, tip: 1.3},
    // 他右边：从头路起往后往下，先鼓出来再往回收，末端往前勾
    {on: [[-59, 27, 0.02], [-67, 14, 0.09], [-72, 1, 0.07], [-73, -10, 0.04], [-71, -20, 0]], wide: 0.125, thick: 0.1, root: 0.6, tip: 1.5},
    {on: [[-86, 62, -0.05], [-103, 49, 0.18], [-127, 41, 0.26], [-145, 22, 0.24], [-152, 1, 0.17], [-170, -14, 0.04]], wide: 0.29, thick: 0.2, root: 0.3, tip: 1.3},
    {on: [[-66, 53, -0.05], [-82, 39, 0.18], [-104, 32, 0.25], [-119, 15, 0.22], [-126, -4, 0.15], [-142, -14, 0.03]], wide: 0.27, thick: 0.2, root: 0.3, tip: 1.3},
    {on: [[-50, 35, -0.04], [-63, 23, 0.12], [-82, 18, 0.2], [-96, 6, 0.18], [-104, -5, 0.11], [-119, -9, 0.03]], wide: 0.24, thick: 0.19, root: 0.25, tip: 1.3},
    {on: [[-42, 41, -0.02], [-52, 33, 0.07], [-61, 23, 0.07], [-65, 12, 0.02]], wide: 0.17, thick: 0.11, root: 0.4, tip: 1.3},
    // 他左边
    {on: [[44, 40, -0.02], [52, 33, 0.07], [60, 23, 0.07], [64, 12, 0.02]], wide: 0.17, thick: 0.11, root: 0.4, tip: 1.3},
    {on: [[57, 30, 0.02], [67, 14, 0.09], [72, 1, 0.07], [73, -10, 0.04], [71, -20, 0]], wide: 0.125, thick: 0.1, root: 0.6, tip: 1.5},
    {on: [[84, 64, -0.05], [106, 52, 0.19], [122, 32, 0.23], [126, 10, 0.18], [138, -9, 0.04]], wide: 0.28, thick: 0.2, root: 0.3, tip: 1.3},
    {on: [[66, 48, -0.05], [84, 38, 0.18], [100, 22, 0.21], [103, 4, 0.16], [114, -10, 0.03]], wide: 0.25, thick: 0.19, root: 0.3, tip: 1.3},
    // 头顶往左后扫
    {on: [[-106, 60, -0.08], [-84, 64, 0.14], [-52, 77, 0.26], [40, 80, 0.33], [80, 60, 0.3], [90, 40, 0.2], [101, 27, 0.06]], wide: 0.31, thick: 0.21, root: 0.3, tip: 1.3},
    // 额前两绺：从右鬓起一个尖，先往下兜一个肚子，再拱上去，到左额卷下来，一个大 S
    {on: [[-82, 56, -0.05], [-66, 48, 0.15], [-44, 50, 0.27], [-16, 63, 0.35], [22, 71, 0.4], [54, 60, 0.36], [68, 42, 0.25], [70, 27, 0.08]], wide: 0.29, thick: 0.23, root: 0.25, tip: 1.3},
    {on: [[-70, 45, 0.03], [-55, 33, 0.19], [-35, 30, 0.27], [-14, 37, 0.34], [8, 50, 0.41], [34, 56, 0.45], [56, 46, 0.38], [62, 30, 0.23], [55, 19, 0.06]], wide: 0.31, thick: 0.25, root: 0.3, tip: 2.4},
  ],
};
const BURNS: Lock[] = [{on: [[-59, 27, 0.02], [-67, 14, 0.09], [-72, 1, 0.07], [-73, -10, 0.04], [-71, -20, 0]], wide: 0.125, thick: 0.1, root: 0.6, tip: 1.5}];
const pair = (list: Lock[]) => [...list, ...flip(list)];

/** 齐下巴的短发：从头路往两边垂，盖住耳朵，末端往里收 */
const BOB: Style = {
  full: 1.3, cap: {thick: 0.06, brow: 0.93, side: 0.88, nape: -0.7},
  locks: [
    // 后面几片顺着头形往下，走向偏一点，宽窄不一
    {on: [[118, 74, -0.05], [146, 56, 0.17], [156, 26, 0.23], [161, -6, 0.26], [160, -34, 0.25], [152, -53, 0.06]], wide: 0.36, thick: 0.15, root: 0.3, tip: 0.9},
    {on: [[-100, 74, -0.05], [-138, 58, 0.17], [-150, 28, 0.23], [-157, -4, 0.26], [-161, -33, 0.24], [-168, -52, 0.05]], wide: 0.34, thick: 0.15, root: 0.3, tip: 0.9},
    {on: [[-130, 80, -0.05], [-172, 58, 0.19], [174, 28, 0.25], [178, -6, 0.27], [184, -32, 0.25], [180, -54, 0.05]], wide: 0.29, thick: 0.15, root: 0.3, tip: 1.2},
    {on: [[92, 78, -0.05], [118, 58, 0.19], [127, 28, 0.25], [130, -5, 0.28], [127, -35, 0.28], [116, -54, 0.07]], wide: 0.35, thick: 0.17, root: 0.3, tip: 0.9},
    {on: [[-84, 76, -0.05], [-108, 57, 0.19], [-118, 28, 0.25], [-125, -4, 0.28], [-126, -34, 0.28], [-118, -54, 0.07]], wide: 0.36, thick: 0.17, root: 0.3, tip: 0.9},
    {on: [[40, 80, -0.05], [90, 62, 0.21], [98, 30, 0.27], [101, -4, 0.3], [99, -36, 0.32], [87, -57, 0.1]], wide: 0.32, thick: 0.18, root: 0.3, tip: 0.9},
    {on: [[-62, 74, -0.05], [-80, 57, 0.21], [-90, 30, 0.27], [-97, -3, 0.3], [-98, -35, 0.32], [-88, -56, 0.1]], wide: 0.31, thick: 0.18, root: 0.3, tip: 0.9},
    {on: [[-14, 76, -0.05], [30, 72, 0.24], [60, 52, 0.28], [72, 23, 0.27], [76, -8, 0.3], [78, -37, 0.33], [66, -58, 0.13]], wide: 0.29, thick: 0.19, root: 0.3, tip: 1},
    {on: [[-32, 70, -0.05], [-47, 59, 0.21], [-64, 38, 0.27], [-73, 13, 0.27], [-77, -12, 0.31], [-77, -37, 0.33], [-65, -58, 0.13]], wide: 0.27, thick: 0.19, root: 0.3, tip: 1},
    // 额前：从头路盖过去，把脸框出来
    {on: [[-30, 57, -0.03], [-14, 56, 0.18], [10, 48, 0.27], [33, 35, 0.3], [51, 17, 0.27], [61, -4, 0.23], [66, -24, 0.08]], wide: 0.27, thick: 0.18, root: 0.35, tip: 1.6},
    {on: [[-28, 58, -0.03], [-39, 46, 0.18], [-52, 27, 0.25], [-60, 5, 0.23], [-66, -18, 0.08]], wide: 0.24, thick: 0.16, root: 0.35, tip: 1.6},
  ],
};
/** 秃顶：两边和后脑还有一圈，往后梳 */
const RIM: Style = {
  cap: {thick: 0.05, brow: 0.8, side: 0.93, nape: -0.62, bare: 0.3},
  locks: [...NAPE, ...pair([
    ...BURNS,
    {on: [[-61, 25, -0.01], [-80, 24, 0.12], [-102, 18, 0.18], [-120, 4, 0.16], [-134, -10, 0.04]], wide: 0.22, thick: 0.15, root: 0.35, tip: 1.3},
    {on: [[-70, 39, -0.03], [-94, 40, 0.1], [-120, 33, 0.16], [-142, 15, 0.16], [-156, -6, 0.05]], wide: 0.23, thick: 0.15, root: 0.3, tip: 1.3},
  ]),
    {on: [[-104, 50, -0.04], [-134, 50, 0.09], [-160, 38, 0.15], [-178, 18, 0.16], [-192, -4, 0.05]], wide: 0.24, thick: 0.15, root: 0.3, tip: 1.3},
    {on: [[-140, 60, -0.05], [-168, 53, 0.1], [-196, 36, 0.15], [-210, 15, 0.16], [-222, -6, 0.05]], wide: 0.24, thick: 0.15, root: 0.3, tip: 1.3},
    {on: [[-250, 52, -0.04], [-232, 48, 0.09], [-224, 32, 0.15], [-230, 12, 0.16], [-240, -8, 0.05]], wide: 0.24, thick: 0.15, root: 0.3, tip: 1.3},
  ],
};
/** 往后梳，两鬓退上去：前面还是一道道往左后扫的波浪，只是起得高 */
const BACK: Style = {
  cap: {thick: 0.05, brow: 0.96, side: 0.95, nape: -0.62},
  locks: [...NAPE, ...pair([
    ...BURNS,
    {on: [[-58, 32, -0.01], [-76, 27, 0.14], [-99, 20, 0.21], [-118, 6, 0.17], [-132, -10, 0.04]], wide: 0.23, thick: 0.17, root: 0.35, tip: 1.3},
    {on: [[-58, 47, -0.03], [-78, 46, 0.15], [-104, 42, 0.22], [-130, 31, 0.21], [-148, 12, 0.17], [-162, -6, 0.05]], wide: 0.26, thick: 0.18, root: 0.3, tip: 1.3},
  ]),
    {on: [[-124, 72, -0.05], [-138, 58, 0.18], [-161, 36, 0.24], [-172, 9, 0.21], [-192, -16, 0.07]], wide: 0.3, thick: 0.18, root: 0.25, tip: 1.3},
    {on: [[-172, 76, -0.05], [-178, 56, 0.18], [-200, 35, 0.23], [-207, 14, 0.2], [-224, -4, 0.06]], wide: 0.3, thick: 0.18, root: 0.25, tip: 1.3},
    {on: [[-238, 76, -0.05], [-222, 56, 0.18], [-236, 32, 0.22], [-239, 5, 0.18], [-252, -17, 0.05]], wide: 0.29, thick: 0.18, root: 0.25, tip: 1.3},
    {on: [[-108, 58, -0.08], [-92, 66, 0.14], [-60, 80, 0.26], [60, 82, 0.31], [88, 62, 0.28], [96, 42, 0.2], [106, 26, 0.05]], wide: 0.31, thick: 0.2, root: 0.3, tip: 1.3},
    {on: [[-78, 53, -0.05], [-64, 58, 0.14], [-38, 68, 0.25], [6, 77, 0.32], [58, 70, 0.31], [76, 52, 0.23], [84, 34, 0.06]], wide: 0.27, thick: 0.2, root: 0.25, tip: 1.3},
    {on: [[-52, 49, -0.02], [-40, 55, 0.15], [-18, 59, 0.24], [10, 64, 0.29], [36, 61, 0.27], [54, 50, 0.19], [64, 36, 0.05]], wide: 0.2, thick: 0.17, root: 0.3, tip: 1.6},
  ],
};
/** 小孩的锅盖头：从头顶的旋往四面盖下来，额前几绺斜着 */
const FRINGE: Style = {
  cap: {thick: 0.05, brow: 0.7, side: 0.9, nape: -0.58},
  locks: [...NAPE,
    ...pair([
      {on: [[-146, 66, -0.05], [-138, 40, 0.22], [-134, 14, 0.25], [-131, -8, 0.19], [-128, -24, 0.04]], wide: 0.29, thick: 0.2, root: 0.3, tip: 1.2},
      {on: [[-116, 68, -0.05], [-108, 44, 0.21], [-103, 20, 0.25], [-98, 2, 0.21], [-93, -11, 0.05]], wide: 0.28, thick: 0.2, root: 0.3, tip: 1.3},
      ...BURNS,
    ]),
    {on: [[180, 68, -0.05], [178, 44, 0.22], [181, 16, 0.25], [179, -10, 0.19], [183, -30, 0.04]], wide: 0.32, thick: 0.2, root: 0.3, tip: 1.2},
    {on: [[-104, 72, -0.05], [-84, 56, 0.21], [-72, 38, 0.26], [-64, 22, 0.19], [-54, 11, 0.05]], wide: 0.25, thick: 0.2, root: 0.3, tip: 1.6},
    {on: [[104, 72, -0.05], [82, 58, 0.2], [74, 40, 0.25], [72, 22, 0.19], [73, 6, 0.04]], wide: 0.26, thick: 0.2, root: 0.3, tip: 1.5},
    {on: [[-140, 80, -0.05], [-60, 70, 0.24], [-46, 50, 0.3], [-32, 33, 0.25], [-15, 21, 0.08]], wide: 0.25, thick: 0.21, root: 0.3, tip: 1.7},
    {on: [[130, 82, -0.05], [46, 74, 0.25], [48, 54, 0.3], [56, 36, 0.24], [66, 21, 0.07]], wide: 0.25, thick: 0.21, root: 0.3, tip: 1.6},
    {on: [[160, 82, -0.05], [-14, 80, 0.28], [-8, 58, 0.34], [6, 39, 0.29], [24, 24, 0.1]], wide: 0.27, thick: 0.23, root: 0.3, tip: 1.8},
    {on: [[160, 80, -0.05], [30, 80, 0.28], [24, 60, 0.32], [34, 42, 0.27], [50, 27, 0.08]], wide: 0.24, thick: 0.2, root: 0.3, tip: 1.7},
  ],
};
const STYLES: Partial<Record<Hair, Style>> = {short: SHORT, bob: BOB, bald: RIM, swept: BACK, fringe: FRINGE};

/** 过每个点的软曲线 */
const spline = (points: V3[]) => {
  const n = points.length - 1;
  const at = (i: number) => points[Math.max(0, Math.min(n, i))]!;
  return (u: number): V3 => {
    const x = Math.min(n - 1e-6, Math.max(0, u * n)), i = Math.floor(x), t = x - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return [0, 1, 2].map(k => 0.5 * (2 * b[k]! + (c[k]! - a[k]!) * t + (2 * a[k]! - 5 * b[k]! + 4 * c[k]! - d[k]!) * t * t + (3 * b[k]! - a[k]! - 3 * c[k]! + d[k]!) * t * t * t)) as V3;
  };
};

export function hairOf(three: typeof THREE, kind: Hair, build: Build, head: {bare: Lump; ear: Lump}, fine: number) {
  if (kind === 'none') return undefined;
  const real = build === 'real';
  const {locks, cap} = STYLES[kind] ?? SHORT;
  const {full = 1} = STYLES[kind] ?? SHORT;
  const [puff, lifts, widths] = real ? [0.74, 0.62, 0.86] : [1.18, 0.98, 1.18];
  const core: V3 = [0, 0.12, -0.1];
  // 后颈的头发要贴着脖子往下走
  const nape = cone([0, -1.4, -0.12], [0, -0.45, real ? -0.24 : -0.1], real ? 0.39 : 0.3, real ? 0.39 : 0.3);
  const scalp: Lump = (x, y, z) => (y < 0 ? merge(head.bare(x, y, z), nape(x, y, z), 0.12) : head.bare(x, y, z));
  const [rows, turns] = [Math.round(15 / fine) * 2, Math.round(12 / fine) * 2];
  const position: number[] = [], normal: number[] = [], uv: number[] = [], bake: number[] = [], faces: number[] = [];

  // ------------------------------------------------ 每一绺的骨架
  type Ring = {p: V3; s: V3; n: V3; w: number; h: number};
  const random = seededRandom(20261229);
  const bones = locks.map(({on, wide, thick, root = 0.3, tip = 1.4}) => {
    const points = on.map(([yaw, pitch, lift]): V3 => {
      const [a, b] = [yaw * Math.PI / 180, pitch * Math.PI / 180];
      const dir: V3 = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
      return along(onSkin(scalp, core, dir), dir, lift * lifts * (real ? full : 1));
    });
    const path = spline(points);
    const rings: Ring[] = [];
    let far = 0;
    const longs: number[] = [];
    for (let i = 0; i <= rows; i += 1) {
      const u = i / rows, p = path(u);
      const t = unit(path(Math.min(1, u + 0.02)).map((v, k) => v - path(Math.max(0, u - 0.02))[k]!) as V3);
      const out = unit([p[0] - core[0], p[1] - core[1], p[2] - core[2]]);
      const s = unit(cross(t, out));
      const n = cross(s, t);
      // 两头收：起头圆圆地冒出来，末端收成一个钝尖
      const from = mix(root, 1, Math.sqrt(ease(0, 0.42, u))) * Math.sqrt(Math.min(1, u / 0.05));
      const to = Math.pow(Math.max(0, 1 - Math.pow(u, 2.2 + 1.2 / tip)), 0.5 * tip);
      const size = Math.min(from, 1) * to;
      rings.push({p, s, n, w: Math.max(0.002, wide * widths * size), h: Math.max(0.002, thick * puff * Math.pow(size, 0.8))});
      if (i) far += Math.hypot(...rings[i]!.p.map((v, k) => v - rings[i - 1]!.p[k]!));
      longs.push(far);
    }
    const mid = path(0.5);
    return {rings, longs, mid, gap: (far / rows * 1.5) ** 2 * 1.3, size: Math.max(...rings.map(({p, w}) => Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]) + w)), phase: random() * 9, many: 4 + Math.floor(random() * 3), pick: random()};
  });

  /** 离某一绺多远 */
  const near = (bone: (typeof bones)[number], x: number, y: number, z: number, care = 0.42) => {
    const {rings, mid, size, gap} = bone;
    const [ax, ay, az] = [x - mid[0], y - mid[1], z - mid[2]], far = care + size;
    const apart = ax * ax + ay * ay + az * az;
    if (apart > far * far) return Math.sqrt(apart) - size; // 比 care 还远的不用细算
    let best = 9;
    for (let i = 0; i < rings.length; i += 2) {
      const {p, s, n, w, h} = rings[i]!;
      const dx = x - p[0], dy = y - p[1], dz = z - p[2];
      const u = dx * s[0] + dy * s[1] + dz * s[2], v = dx * n[0] + dy * n[1] + dz * n[2];
      const c = dx * dx + dy * dy + dz * dz - u * u - v * v - gap; // 顺着走向的偏差
      if (c > best * best) continue;
      const e = (Math.sqrt((u * u) / (w * w) + (v * v) / (h * h)) - 1) * Math.min(w, h);
      const off = Math.sqrt((e > 0 ? e * e : 0) + (c > 0 ? c : 0)) + (e < 0 ? e : 0);
      if (off < best) best = off;
    }
    return best;
  };
  const field: Lump = (x, y, z) => { let d = capField(x, y, z); for (const bone of bones) { const one = near(bone, x, y, z, 0.25); if (one < d) d = one; } return d; };

  // ------------------------------------------------ 底下垫的一层，免得缝里露头皮
  const hole = egg([0, cap.brow - 1.03, 0.92], [cap.side, 1.03, 0.92]);
  const capField: Lump = (x, y, z) => {
    let d = scalp(x, y, z) - cap.thick * puff;
    d = carve(d, hole(x, y, z), 0.06);
    d = carve(d, y - cap.nape - 1.32 * ease(-0.35, 0.42, z), 0.1);
    if (cap.bare !== undefined) d = carve(d, cap.bare + 0.55 * Math.max(0, -z) - y, 0.1);
    return carve(d, head.ear(Math.abs(x), y, z) - 0.09, 0.06);
  };

  bones.forEach((bone, index) => {
    const start = position.length / 3;
    const {rings, longs, phase, many, pick} = bone;
    const grid: V3[] = [];
    for (let i = 0; i <= rows; i += 1) for (let j = 0; j <= turns; j += 1) {
      const {p, s, n, w, h} = rings[i]!;
      const a = j / turns * 2 * Math.PI;
      const swirl = Math.sin(longs[i]! * 2.4 + phase) * 0.35;
      // 带子表面自己有几道粗的起伏，细发丝留给着色
      const strand = 1 + 0.045 * Math.cos(many * 2 * (a + swirl) + phase) + 0.028 * Math.cos((many * 2 + 5) * a + phase * 2 + longs[i]! * 1.5);
      const [c, t] = [Math.cos(a), Math.sin(a)];
      const across = Math.sign(c) * Math.pow(Math.abs(c), 0.86) * w * strand, up = t * h * strand;
      grid.push([p[0] + s[0] * across + n[0] * up, p[1] + s[1] * across + n[1] * up, p[2] + s[2] * across + n[2] * up]);
    }
    const at = (i: number, j: number) => grid[Math.max(0, Math.min(rows, i)) * (turns + 1) + ((j % turns) + turns) % turns]!;
    for (let i = 0; i <= rows; i += 1) for (let j = 0; j <= turns; j += 1) {
      const p = grid[i * (turns + 1) + j]!;
      const [a, b] = [at(i, j + 1), at(i, j - 1)];
      const [c, d] = [at(i + 1, j), at(i - 1, j)];
      let n = cross([c[0] - d[0], c[1] - d[1], c[2] - d[2]], [a[0] - b[0], a[1] - b[1], a[2] - b[2]]);
      const {p: o, n: up, s} = rings[i]!;
      const out: V3 = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
      if (Math.hypot(...n) < 1e-9) n = Math.hypot(...out) > 1e-6 ? out : up;
      n = unit(n);
      if (dot(n, out) < 0) n = [-n[0], -n[1], -n[2]];
      void s;
      position.push(...p);
      normal.push(...n);
      uv.push(j / turns + pick * 7, longs[i]!);
      const lifted = dot(out, up) / Math.max(rings[i]!.h, 1e-3);
      bake.push(1, lifted, ease(0, 0.12, longs[i]!) * (0.6 + 0.8 * pick));
      if (i < rows && j < turns) {
        const [q, r] = [start + i * (turns + 1) + j, start + (i + 1) * (turns + 1) + j];
        faces.push(q, q + 1, r, q + 1, r + 1, r);
      }
      if (i % 2 || j % 2) continue;
      // 缝里暗：往外走两步，看有没有别的绺压在上面。隔一格问一次，中间的补上
      let dark = 0;
      for (const [h, much] of [[0.11, 0.5], [0.035, 0.42]] as const) {
        const q = along(p, n, h);
        let gap = capField(q[0], q[1], q[2]);
        for (let k = 0; k < bones.length; k += 1) if (k !== index) { const one = near(bones[k]!, q[0], q[1], q[2], h); if (one < gap) gap = one; }
        const shut = Math.min(1.2, Math.max(0, 1 - gap / h));
        if (shut < 0.02) break;
        dark += much * shut;
      }
      bake[(start + i * (turns + 1) + j) * 3] = Math.max(0, 1 - dark);
    }
    const shade = (i: number, j: number) => bake[(start + i * (turns + 1) + j) * 3]!;
    for (let i = 0; i <= rows; i += 1) for (let j = 1; j < turns; j += 2) if (!(i % 2)) bake[(start + i * (turns + 1) + j) * 3] = (shade(i, j - 1) + shade(i, j + 1)) / 2;
    for (let i = 1; i < rows; i += 2) for (let j = 0; j <= turns; j += 1) bake[(start + i * (turns + 1) + j) * 3] = (shade(i - 1, j) + shade(i + 1, j)) / 2;
    // 面的朝向按第一片核一次，反了就整绺翻过来
    const mid = Math.floor(rows / 2) * (turns + 1) + Math.floor(turns / 4);
    const [a, b, c] = [grid[mid]!, grid[mid + 1]!, grid[mid + turns + 1]!];
    const way = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    const facing: V3 = [normal[(start + mid) * 3]!, normal[(start + mid) * 3 + 1]!, normal[(start + mid) * 3 + 2]!];
    if (dot(way, facing) < 0) for (let k = faces.length - rows * turns * 6; k < faces.length; k += 3) [faces[k + 1], faces[k + 2]] = [faces[k + 2]!, faces[k + 1]!];
  });

  const under = sculpt(capField, [-1.25, -1.1, -1.25], [1.25, 1.25, 1.2], 0.055 * fine, true);
  const start = position.length / 3;
  for (let i = 0; i < under.position.length; i += 3) {
    const p: V3 = [under.position[i]!, under.position[i + 1]!, under.position[i + 2]!];
    position.push(...p);
    normal.push(under.normal[i]!, under.normal[i + 1]!, under.normal[i + 2]!);
    uv.push(Math.atan2(p[0], p[2]) * 1.2, p[1]);
    let gap = 1;
    const q = along(p, [under.normal[i]!, under.normal[i + 1]!, under.normal[i + 2]!], 0.08);
    for (const bone of bones) gap = Math.min(gap, near(bone, ...q));
    bake.push(0.45 + 0.5 * ease(0, 0.12, gap), 0, 0.7);
  }
  for (const f of under.faces) faces.push(start + f);

  const shape = new three.BufferGeometry();
  shape.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  shape.setAttribute('normal', new three.Float32BufferAttribute(normal, 3));
  shape.setAttribute('uv', new three.Float32BufferAttribute(uv, 2));
  shape.setAttribute('aBake', new three.Float32BufferAttribute(bake, 3));
  shape.setIndex(faces);
  return {shape, field};
}
