/**
 * 一张长方形的纸折成船，和手折的步骤一样，每一步都是纸绕着折线转过去。
 * 只有最后拉开那一下，船头比真的压低了一点，纸边会短不到一成，看不出来。
 * 纸宽 1、高 TALL，正中间在原点，正面朝 +z；折成船以后船底在 y = -0.25，船头船尾在左右两边。
 *
 *   const boat = createBoat(three);
 *   boat.fold([1, 1, 0.5, 0, 0, 0, 0, 0, 0]);   // STEPS 里每一步折到几成，0 到 1
 *   boat.spot([0, -0.1]);                       // 纸上这一点现在在哪
 *
 * 折线全落在 0.05 的格子上，网格就按格子切，所以折痕总是笔直的一条。
 * 前五步各转各的，后四步是撑开和收拢，所以「撑开」要等「藏角」做完再开始，「拉开」要等「再撑开」做完。
 * 想折别的东西：先改 flapOf（哪一块最后压在哪一面、第几层），再改 place（每一步绕哪条线转）。
 */
import type * as THREE from 'three';
import {mix, type V3} from '../../stage/maths';

/** 对折、左角、右角、翻边、藏角、撑开、翻上去、再撑开、拉开两头 */
export const STEPS = ['half', 'left', 'right', 'brim', 'tuck', 'open', 'flaps', 'again', 'pull'] as const;
export const TALL = 1.2;
const CELL = 0.05;
const THICK = 0.0022;
const SLANT = Math.SQRT1_2 / 2;

type Point = [number, number];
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

/** 绕纸面上一条线转：线过 at，纸在 out 那一侧，往 toward 那面翻；翻完落在第 level 层的高度 */
function turn(p: V3, at: Point, out: Point, q: number, toward: number, level: number) {
  const far = (p[0] - at[0]) * out[0] + (p[1] - at[1]) * out[1];
  const angle = Math.PI * q - 0.6 * far * Math.sin(Math.PI * q); // 折痕先走，纸边慢半拍，看着才是软的
  const middle = (p[2] + level) / 2;
  const off = p[2] - middle;
  const away = far * Math.cos(angle) - toward * off * Math.sin(angle);
  p[0] += (away - far) * out[0];
  p[1] += (away - far) * out[1];
  p[2] = middle + toward * far * Math.sin(angle) + off * Math.cos(angle);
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

function place([wide, y]: Point, flap: Flap, q: number[], keys: ReturnType<typeof frame>): V3 {
  const {front, right, kind, side, layer, part} = flap;
  // 包在里面的纸边往里收一点，不从折痕里戳出来：尖角那一点不收，靠中线的地方多收
  const inset = kind === 'corner' || kind === 'tuck' ? q[3]! * (Math.min(0.045, Math.abs(Math.abs(y) - 0.5)) + Math.max(0, 0.03 - Math.abs(y) * 0.4)) : 0;
  const x = inset ? right * Math.min(Math.abs(wide), 0.5 - inset) : wide;
  const height = side * (layer - 0.5) * THICK;
  if (!q[5]) {
    const p: V3 = [x, y, front > 0 ? 0.5 * THICK * q[0]! : 0];
    const slope: [Point, Point] = [[0, 0], [right * Math.SQRT1_2, Math.SQRT1_2]];
    if (front < 0) turn(p, [0, 0], [0, 1], q[0]!, -1, -0.5 * THICK);
    if (kind === 'corner') turn(p, ...slope, q[right < 0 ? 1 : 2]!, -1, height);
    if (kind === 'brim' || kind === 'tuck') turn(p, [0, -0.5], [0, -1], q[3]!, front, front * (front > 0 ? 1.5 : 3.5) * THICK);
    if (kind === 'tuck') turn(p, ...slope, q[4]!, -front, height);
    return p;
  }
  let [m, e] = inHat(kind, Math.abs(x), Math.abs(y));
  if ((kind === 'brim' || kind === 'tuck') && Math.abs(m - e) < 1e-6 && m < 0.49) [m, e] = [m - 0.02 * q[6]!, e + 0.02 * q[6]!]; // 翻上去以后窄边成了里层，折痕往里收，不从尖顶露出来
  const {A, L, M, F, C} = keys;
  const [one, two, three] = part === 'ear' ? [L, M, F] : part === 'low' ? [F, M, C] : [A, C, M];
  const u = part === 'ear' ? 2 * m + 2 * e - 1 : part === 'low' ? 4 * e - 1 : 1 - 4 * e;
  const v = part === 'ear' ? 2 - 4 * e : part === 'low' ? 4 * m : 4 * (e - m);
  const w = 1 - u - v;
  // 离这一片的面多远。翻上去的那块，里外层次正好倒过来
  const flat = (layer - 0.5) * THICK;
  const off = part === 'ear' ? mix(mix(flat, flat - 9 * THICK, q[6]!), flat, q[8]!) : flat;
  const [ax, ay, az, bx, by, bz] = [two[0] - one[0], two[1] - one[1], two[2] - one[2], three[0] - one[0], three[1] - one[1], three[2] - one[2]];
  const [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const k = (off * right * side) / Math.hypot(nx, ny, nz);
  return [one[0] * u + two[0] * v + three[0] * w + nx * k, one[1] * u + two[1] * v + three[1] * w + ny * k, one[2] * u + two[2] * v + three[2] * w + nz * k];
}

const average = (list: V3[]): V3 => [0, 1, 2].map(axis => list.reduce((sum, one) => sum + one[axis]!, 0) / list.length) as V3;

export function createBoat(three: typeof THREE) {
  /** 一个顶点属于纸上哪一点、哪一块。折痕上的点每块各有一份，法线才不会糊在一起 */
  const corners: {at: Point; flap: Flap; twins: number[]; ring?: number[]}[] = [];
  const known = new Map<string, number>();
  const index: number[] = [];
  const rows = Math.round(TALL / CELL);
  for (let i = 0; i < 20; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const [x, y] = [i * CELL - 0.5, j * CELL - TALL / 2];
      const ring: Point[] = [[x, y], [x + CELL, y], [x + CELL, y + CELL], [x, y + CELL]];
      const middle: Point = [x + CELL / 2, y + CELL / 2];
      ring.forEach((a, k) => {
        const triangle = [a, ring[(k + 1) % 4]!, middle];
        const flap = flapOf([0, 1].map(axis => (triangle[0]![axis]! + triangle[1]![axis]! + triangle[2]![axis]!) / 3) as Point);
        const ids = triangle.map(at => {
          const spot = at.map(n => Math.round(n * 1000)).join();
          const key = `${spot} ${flap.front}${flap.right}${flap.kind}${flap.part}`;
          let id = known.get(key);
          if (id === undefined) {
            id = corners.length;
            known.set(key, id);
            const twins = corners.find(one => one.at.every((n, axis) => Math.abs(n - at[axis]!) < 1e-6))?.twins ?? [];
            twins.push(id);
            corners.push({at, flap, twins});
          }
          index.push(id);
          return id;
        });
        (corners[ids[2]!]!.ring ??= []).push(ids[0]!, ids[1]!);
      });
    }
  }
  const geometry = new three.BufferGeometry();
  const position = new three.BufferAttribute(new Float32Array(corners.length * 3), 3);
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', new three.BufferAttribute(new Float32Array(corners.length * 3), 3));
  // createSolids 不会替你传自己的顶点数据，只认 aTint，就借它的前两个数放纸上的位置
  geometry.setAttribute('aTint', new three.BufferAttribute(Float32Array.from(corners.flatMap(({at}) => [at[0] + 0.5, at[1] / TALL + 0.5, 0, 0.9])), 4));
  geometry.setIndex(index);

  return {
    geometry,
    fold(q: number[]) {
      const keys = [-1, 1].map(right => [-1, 1].map(side => frame(q, right, side)));
      const spots = corners.map(({at, flap}) => place(at, flap, q, keys[flap.right > 0 ? 1 : 0]![flap.side > 0 ? 1 : 0]!));
      // 折痕两边的层高不同，取平均接上：纸不裂开，折痕还有一点圆。格子中间的点再跟着四个角走，斜坡才平
      const joined = corners.map(({twins}) => average(twins.map(twin => spots[twin]!)));
      corners.forEach(({twins, ring}, i) => position.setXYZ(i, ...(ring && twins.length === 1 ? average(ring.map(id => joined[id]!)) : joined[i]!)));
      position.needsUpdate = true;
      geometry.computeVertexNormals();
    },
    /** 纸上某一点现在在哪，坐标要落在格子上 */
    spot([x, y]: Point): V3 {
      const i = corners.findIndex(({at}) => Math.hypot(at[0] - x, at[1] - y) < CELL / 2);
      return [position.getX(i), position.getY(i), position.getZ(i)];
    },
  };
}
