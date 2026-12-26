/**
 * 一张长方形的纸折成船，和手折的步骤一样。前五步是绕着折线翻过去，每一步都先弓起来再压平（见 stage/crease.ts）；后四步是撑开和收拢。
 * 只有最后拉开那一下，船头比真的压低了一点，纸边会短不到一成，看不出来。
 * 纸宽 1、高 TALL，正中间在原点，正面朝 +z；折成船以后船底在 y = -0.25，船头船尾在左右两边。
 *
 *   const boat = createBoat(three);
 *   const paper = createPaper(stage, old.texture, {geometry: boat.geometry, size: [1, TALL], folds: LINES});
 *   boat.fold([1, 1, 0.5, 0, 0, 0, 0, 0, 0]);   // STEPS 里每一步折到几成，0 到 1
 *   boat.spot([0, -0.1]);                       // 纸上这一点现在在哪
 *
 * 折线全落在 CELL 的格子上，网格就按格子切，所以折痕总是笔直的一条。
 * 前五步可以交叠着做；「撑开」要等「藏角」做完再开始，「拉开」要等「再撑开」做完。
 * 想折别的东西：先改 flapOf（哪一块最后压在哪一面、第几层），再改 creasesOf（每一块绕哪几条线翻）和 LINES（折痕画在哪）。
 */
import type * as THREE from 'three';
import {clamp01, ease, mix, type V3} from '../../stage/maths';
import {crease, type Fold, type Point} from '../../stage/crease';

/** 对折、左角、右角、翻边、藏角、撑开、翻上去、再撑开、拉开两头 */
export const STEPS = ['half', 'left', 'right', 'brim', 'tuck', 'open', 'flaps', 'again', 'pull'] as const;
export const TALL = 1.2;
const CELL = 0.025;
const THICK = 0.0015;
const SLANT = Math.SQRT1_2 / 2;
/** 折痕在哪，按折的先后：对折、左角、右角、翻边，最后两道是藏角 */
export const LINES: (Fold & {reach: number})[] = [
  {at: [0, 0], out: 90, reach: TALL / 2}, {at: [0, 0], out: 135, reach: 0.354}, {at: [0, 0], out: 45, reach: 0.354},
  {at: [0, -0.5], out: -90, reach: 0.1}, {at: [0, 0], out: 135, reach: 0.071}, {at: [0, 0], out: 45, reach: 0.071},
];

/** 纸上的一块。side 是折成帽子以后压在前面还是后面，layer 是从里往外第几层，part 是伞面上半、下半还是翻上去的那块 */
type Flap = {front: number; right: number; kind: 'main' | 'corner' | 'brim' | 'tuck'; side: number; layer: number; part: 'top' | 'low' | 'ear'};

function flapOf([x, y]: Point): Flap {
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  const front = y < 0 ? 1 : -1;
  const kind = ay > 0.5 ? (ax + ay > 1 ? 'tuck' : 'brim') : ax > ay ? 'corner' : 'main';
  const side = kind === 'corner' ? -1 : kind === 'tuck' ? -front : front;
  const layer = kind === 'main' ? 1 : kind === 'corner' ? (front > 0 ? 3 : 2) : (kind === 'brim' ? 2 : 3) + (side < 0 ? 2 : 0);
  const [m, e] = inHat(kind, ax, ay);
  return {front, right: x < 0 ? -1 : 1, kind, side, layer, part: m + e > 0.5 ? 'ear' : e > 0.25 ? 'low' : 'top'};
}
/** 折成帽子以后，这一点离中线多远、离帽尖多深 */
const inHat = (kind: Flap['kind'], x: number, y: number): Point =>
  kind === 'main' ? [x, y] : kind === 'corner' ? [y, x] : kind === 'brim' ? [x, 1 - y] : [1 - y, x];

type Crease = Parameters<typeof crease>[2] & {step: number};
/** 每一块挨着哪几道折线，从最后一道写起。gap 是翻完以后离原来那层多远，层次都靠它 */
function creasesOf({front, right, kind}: Flap): Crease[] {
  const slope: Point = [right * Math.SQRT1_2, front * Math.SQRT1_2];
  const narrow = kind === 'brim' || kind === 'tuck';
  const list: Omit<Crease, 'reach'>[] = [
    narrow
      ? {step: 4, at: [right * 0.5, front * -0.5], out: [slope[0], -slope[1]], toward: 1, side: kind === 'tuck' ? 1 : -1, gap: 6 * THICK}
      : {step: right < 0 ? 1 : 2, at: [0, 0], out: slope, toward: -front, side: kind === 'corner' ? 1 : -1, gap: (front > 0 ? 3 : 1) * THICK},
    {step: 3, at: [0, front * -0.5], out: [0, -front], toward: 1, side: narrow ? 1 : -1, gap: (front > 0 ? 1 : 3) * THICK},
    {step: 0, at: [0, 0], out: [0, 1], toward: -1, side: -front, gap: THICK},
  ];
  return (kind === 'corner' ? [list[0]!, list[2]!] : narrow ? list : [list[1]!, list[0]!, list[2]!]).map(one => ({...one, reach: LINES[one.step]!.reach}));
}

/** 帽子撑开以后只看五个点：帽尖 A，两个尖角 L，它和帽尖的中点 M，前后边的中点 F，它和帽尖的中点 C */
function frame(q: number[], right: number, side: number): Record<'A' | 'L' | 'M' | 'F' | 'C', V3> {
  const [open, flaps, again, pull] = q.slice(5) as [number, number, number, number];
  if (pull > 0) {
    // 两头往外拉，船帮跟着翻上来。三条边的长度定死了，拉到哪，船帮就只能翻到哪
    const lift = (Math.PI / 180) * mix(45, 118, pull);
    const [x, y] = [0.25 - SLANT * Math.cos(lift), SLANT * Math.sin(lift)];
    const up = Math.asin(Math.min(1, Math.max(-1, (x * x + y * y - 0.1875) / (0.5 * y))));
    return {
      A: [0, 0.012 * pull, 0], M: [right * 0.25, -0.25, 0], C: [0, -0.25, side * 0.045 * pull],
      L: [right * (x + 0.02 * pull), y - 0.25 - 0.045 * pull, 0], F: [0, 0.25 * Math.sin(up) - 0.25, side * 0.25 * Math.cos(up)],
    };
  }
  const swing = ((open - again) * Math.PI) / 2; // 四片三角像伞骨：左右收拢，前后就张开
  const [a, b] = [Math.atan(Math.cos(swing)), Math.asin(Math.SQRT1_2 * Math.sin(swing))];
  const rib: V3 = [right * Math.sin(a), -Math.cos(a), 0];
  const over: V3 = [right * Math.cos(a), Math.sin(a), 0];
  const M: V3 = [rib[0] * SLANT, rib[1] * SLANT, 0];
  const F: V3 = [0, -0.5 * Math.cos(b), side * 0.5 * Math.sin(b)];
  const [c, s] = [SLANT * Math.cos(Math.PI * flaps), SLANT * Math.sin(Math.PI * flaps)];
  return {A: [0, 0, 0], M, F, C: [0, F[1] / 2, F[2] / 2], L: [M[0] + rib[0] * c + over[0] * s, M[1] + rib[1] * c + over[1] * s, 0]};
}

function place([wide, y]: Point, flap: Flap, creases: Crease[], q: number[], keys: ReturnType<typeof frame>): V3 {
  const {right, kind, side, layer} = flap;
  // 包在里面的纸边往里收一点，不从折痕里戳出来：尖角那一点不收，靠中线的地方多收
  const inset = kind === 'corner' || kind === 'tuck' ? q[3]! * (Math.min(0.045, Math.abs(Math.abs(y) - 0.5)) + Math.max(0, 0.03 - Math.abs(y) * 0.4)) : 0;
  const x = inset ? right * Math.min(Math.abs(wide), 0.5 - inset) : wide;
  if (!q[5]) {
    const p: V3 = [x, y, 0];
    for (const line of creases) crease(p, [x, y], line, q[line.step]!);
    p[2] += 0.5 * THICK * q[0]!;
    return p;
  }
  let [m, e] = inHat(kind, Math.abs(x), Math.abs(y));
  if (kind === 'brim' || kind === 'tuck') { // 翻上去以后窄边成了里层，折痕往里收，不从尖顶露出来
    const hide = 0.02 * q[6]! * clamp01(1 - (e - m) / 0.08) * clamp01((0.5 - m) / 0.06);
    [m, e] = [m - hide, e + hide];
  }
  const part = inset && m + e < 0.499 ? (e > 0.25 ? 'low' : 'top') : flap.part; // 收进来以后，可能已经不在原来那一片上
  const {A, L, M, F, C} = keys;
  const [one, two, three] = part === 'ear' ? [L, M, F] : part === 'low' ? [F, M, C] : [A, C, M];
  const u = part === 'ear' ? 2 * m + 2 * e - 1 : part === 'low' ? 4 * e - 1 : 1 - 4 * e;
  const v = part === 'ear' ? 2 - 4 * e : part === 'low' ? 4 * m : 4 * (e - m);
  const w = 1 - u - v;
  // 离这一片的面多远。翻上去的那块，里外层次正好倒过来，要在它竖着的时候倒，不然左右两片会在折线上互相穿过去
  const flat = (layer - 0.5) * THICK;
  const off = part === 'ear' ? flat - 9 * THICK * ease(0.35, 0.65, q[6]!) * (1 - q[8]!) : flat;
  const [ax, ay, az, bx, by, bz] = [two[0] - one[0], two[1] - one[1], two[2] - one[2], three[0] - one[0], three[1] - one[1], three[2] - one[2]];
  const [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const k = (off * right * side) / Math.hypot(nx, ny, nz);
  return [one[0] * u + two[0] * v + three[0] * w + nx * k, one[1] * u + two[1] * v + three[1] * w + ny * k, one[2] * u + two[2] * v + three[2] * w + nz * k];
}

const average = (list: V3[]): V3 => {
  const sum: V3 = [0, 0, 0];
  for (const one of list) for (let axis = 0; axis < 3; axis += 1) sum[axis]! += one[axis]! / list.length;
  return sum;
};

export function createBoat(three: typeof THREE) {
  /** 一个顶点属于纸上哪一点、哪一块。折痕上的点每块各有一份，法线才不会糊在一起 */
  const corners: {at: Point; flap: Flap; creases: Crease[]; twins: number[]; ring?: number[]}[] = [];
  const known = new Map<string, number>();
  const spots = new Map<string, number[]>();
  const index: number[] = [];
  const rows = Math.round(TALL / CELL);
  for (let i = 0; i < 1 / CELL; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const [x, y] = [i * CELL - 0.5, j * CELL - TALL / 2];
      const ring: Point[] = [[x, y], [x + CELL, y], [x + CELL, y + CELL], [x, y + CELL]];
      const middle: Point = [x + CELL / 2, y + CELL / 2];
      ring.forEach((a, k) => {
        const triangle = [a, ring[(k + 1) % 4]!, middle];
        const flap = flapOf([0, 1].map(axis => (triangle[0]![axis]! + triangle[1]![axis]! + triangle[2]![axis]!) / 3) as Point);
        const ids = triangle.map(at => {
          const spot = at.map(n => Math.round(n * 1e4)).join();
          const key = `${spot} ${flap.front}${flap.right}${flap.kind}${flap.part}`;
          let id = known.get(key);
          if (id === undefined) {
            id = corners.length;
            known.set(key, id);
            const twins = spots.get(spot) ?? [];
            spots.set(spot, twins);
            twins.push(id);
            corners.push({at, flap, creases: creasesOf(flap), twins});
          }
          index.push(id);
          return id;
        });
        (corners[ids[2]!]!.ring ??= []).push(ids[0]!, ids[1]!);
      });
    }
  }
  const shared = [...spots.values()].filter(twins => twins.length > 1);
  const geometry = new three.BufferGeometry();
  const position = new three.BufferAttribute(new Float32Array(corners.length * 3), 3);
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', new three.BufferAttribute(new Float32Array(corners.length * 3), 3));
  geometry.setAttribute('aSheet', new three.BufferAttribute(Float32Array.from(corners.flatMap(({at}) => [at[0] + 0.5, at[1] / TALL + 0.5])), 2));
  geometry.setIndex(index);

  return {
    geometry,
    /** arch 是左右两边往前弓多少，纸没折实的时候用 */
    fold(q: number[], arch = 0) {
      const keys = [-1, 1].map(right => [-1, 1].map(side => frame(q, right, side)));
      const follows = ({twins, ring}: (typeof corners)[number]) => twins.length === 1 && ring; // 格子中间的点跟着四个角走，斜坡才平
      const spots = corners.map(one => follows(one) ? undefined : place(one.at, one.flap, one.creases, q, keys[one.flap.right > 0 ? 1 : 0]![one.flap.side > 0 ? 1 : 0]!));
      // 折痕两边的层高不同，取平均接上：纸不裂开，折痕还有一点圆
      const joined = corners.map(({twins}, i) => twins.length === 1 ? spots[i] : average(twins.map(twin => spots[twin]!)));
      corners.forEach((one, i) => {
        const [x, y, z] = joined[i] ?? average(one.ring!.map(id => joined[id]!));
        position.setXYZ(i, x, y, z + arch * x * x);
      });
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      // 还没折实的地方是圆的：同一点上朝向差不多的几份取平均，折实以后各归各的，折痕才利落
      const normal = geometry.getAttribute('normal');
      for (const twins of shared) {
        const facing = twins.map((id): V3 => [normal.getX(id), normal.getY(id), normal.getZ(id)]);
        twins.forEach((id, i) => normal.setXYZ(id, ...average(facing.filter(one => one[0] * facing[i]![0] + one[1] * facing[i]![1] + one[2] * facing[i]![2] > 0.8))));
      }
    },
    /** 纸上某一点现在在哪，坐标要落在格子上 */
    spot([x, y]: Point): V3 {
      const i = corners.findIndex(({at}) => Math.hypot(at[0] - x, at[1] - y) < CELL / 2);
      return [position.getX(i), position.getY(i), position.getZ(i)];
    },
  };
}
