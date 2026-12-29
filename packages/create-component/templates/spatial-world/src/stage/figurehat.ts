/**
 * 帽子和眼镜：换一顶帽子就换了一种人。figurebody.ts 用，平时不用看；怎么选看 figure.ts。
 * 坐标和头发一样：头的正中是原点，半个头高是 1。
 */
import type * as THREE from 'three';
import {onSkin, type Build} from './figurebody';
import {curve, ease, type V3} from './maths';
import type {Lump} from './sculpt';

/** helmet 钢盔、hardhat 安全帽、straw 草帽、cap 鸭舌帽 */
export type Hat = 'helmet' | 'hardhat' | 'straw' | 'cap';

/** 从里沿往外、再往上到顶的一圈圈：[多大一圈，1 是贴着头, 多高，0 是帽檐 1 是头顶, 帽檐往外伸多少, 其中前面另伸多少] */
type Ring = [number, number, number, number];
type Style = {rings: Ring[]; /** 前沿翘多少 */ lift: number; /** 整个往后倒多少度 */ back: number; /** 帽檐往下耷拉多少 */ droop: number; ridge?: number};
const STYLES: Record<Hat, Style> = {
  helmet: {rings: [[0.98, -0.2, 0, 0], [1.08, -0.3, 0.03, 0], [1.12, -0.31, 0.05, 0], [1.13, -0.27, 0.05, 0], [1.12, -0.16, 0.01, 0], [1.13, 0.06, 0, 0], [1.09, 0.32, 0, 0], [0.97, 0.58, 0, 0], [0.76, 0.8, 0, 0], [0.46, 0.95, 0, 0], [0.18, 1.0, 0, 0], [0, 1.01, 0, 0]], lift: 0.16, back: 0, droop: 0},
  hardhat: {rings: [[0.96, 0, 0, 0], [1, -0.07, 0.02, 0.05], [1.04, -0.08, 0.08, 0.26], [1.05, -0.05, 0.09, 0.27], [1.05, -0.01, 0.06, 0.2], [1.06, 0.07, 0, 0], [1.05, 0.28, 0, 0], [0.95, 0.56, 0, 0], [0.75, 0.79, 0, 0], [0.46, 0.94, 0, 0], [0.18, 0.99, 0, 0], [0, 1, 0, 0]], lift: 0, back: 4, droop: 0.05, ridge: 0.055},
  straw: {rings: [[0.97, 0.02, 0, 0], [1, -0.02, 0.12, 0], [1, -0.025, 0.42, 0], [1, -0.01, 0.78, 0], [1, 0.025, 0.79, 0], [1, 0.025, 0.42, 0], [1, 0.03, 0.12, 0], [1.03, 0.07, 0.01, 0], [1.03, 0.26, 0, 0], [0.96, 0.62, 0, 0], [0.84, 0.86, 0, 0], [0.62, 0.95, 0, 0], [0.28, 0.93, 0, 0], [0, 0.9, 0, 0]], lift: 0.06, back: 7, droop: 0.13},
  cap: {rings: [[0.96, 0, 0, 0], [1, -0.06, 0, 0.1], [1, -0.075, 0, 0.5], [1, -0.045, 0, 0.52], [1.01, -0.02, 0, 0.3], [1.03, 0.04, 0, 0], [1.12, 0.22, 0, 0], [1.17, 0.42, 0, 0], [1.08, 0.62, 0, 0], [0.8, 0.77, 0, 0], [0.4, 0.84, 0, 0], [0, 0.85, 0, 0]], lift: 0, back: -5, droop: 0.12},
};
/** 头上扣帽子的那一圈：[左右, 前后, 往后挪, 帽檐多高, 头顶多高] */
const FIT: Record<Build, [number, number, number, number, number]> = {real: [0.79, 0.95, -0.12, 0.47, 1.4], toy: [1.09, 1.08, -0.05, 0.4, 1.4]};

export function hatOf(three: typeof THREE, kind: Hat, build: Build) {
  const {rings, lift, back, droop, ridge = 0} = STYLES[kind], [w, d, z0, low, high] = FIT[build];
  const many = 120, dense = (rings.length - 1) * 5 + 1, at = rings.map((_, i) => i);
  const [size, up, out, ahead] = [0, 1, 2, 3].map(k => curve(at, rings.map(ring => ring[k]!))) as [(u: number) => number, (u: number) => number, (u: number) => number, (u: number) => number];
  const position: number[] = [], faces: number[] = [], tilt = (back * Math.PI) / 180;
  for (let i = 0; i < many; i += 1) for (let j = 0; j < dense; j += 1) {
    const a = (i / many) * 2 * Math.PI, u = j / 5, [sn, cs] = [Math.sin(a), Math.cos(a)];
    const front = ease(0.1, 0.95, cs), far = Math.max(0, out(u)) + Math.max(0, ahead(u)) * front, r = Math.max(0, size(u));
    const x = sn * (w * r + far), z = cs * (d * r + far);
    // 帽檐外沿往下耷拉，两边比前后低；安全帽正中有一道棱
    const y = up(u) * (high - low) + lift * front * ease(0.3, -0.1, up(u)) - droop * far * (0.7 + 0.6 * sn * sn) + ridge * ease(0.13, 0.07, Math.abs(x)) * ease(0.15, 0.4, up(u));
    position.push(x, low + y * Math.cos(tilt) + z * Math.sin(tilt), z0 + z * Math.cos(tilt) - y * Math.sin(tilt));
    if (j === dense - 1) continue;
    const [p, q] = [i * dense + j, ((i + 1) % many) * dense + j];
    faces.push(p, q, p + 1, p + 1, q, q + 1);
  }
  const shape = new three.BufferGeometry();
  shape.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  /** 头发压在帽子底下：鼓出来的往里收 */
  const press = (geometry: THREE.BufferGeometry) => {
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i += 1) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i) - z0], over = y - low + z * Math.sin(tilt) + (kind === 'helmet' ? 0.2 : 0);
      if (over < -0.02) continue;
      const far = Math.sqrt((x / w) ** 2 + (z / d) ** 2 + (Math.max(0, over) / (high - low)) ** 2), k = Math.min(1, 0.9 / Math.max(far, 1e-6)), much = ease(-0.02, 0.08, over);
      p.setXYZ(i, x * (1 + (k - 1) * much), y + (k - 1) * much * Math.max(0, over), z0 + z * (1 + (k - 1) * much));
    }
  };
  return {shape, press};
}

/** 圆框眼镜：两个圈、一根梁、两条腿架到耳朵上 */
export function glassesOf(three: typeof THREE, head: {bare: Lump; eye: V3}, build: Build): THREE.BufferGeometry {
  const real = build === 'real', [ring, wire] = real ? [0.15, 0.016] : [0.215, 0.026], parts: THREE.BufferGeometry[] = [];
  const spot = (x: number, y: number, off: number): V3 => { const [px, py, pz] = onSkin(head.bare, [x, y, 0], [0, 0, 1]); return [px, py, pz + off]; };
  const [ex, ey] = [head.eye[0] * (real ? 1.02 : 1), head.eye[1]], off = real ? 0.05 : 0.075;
  const line = (points: V3[]) => parts.push(new three.TubeGeometry(new three.CatmullRomCurve3(points.map(p => new three.Vector3(...p))), 24, wire, 8));
  for (const side of [1, -1]) {
    const c = spot(side * ex, ey, off), turn = side * (real ? 0.2 : 0.3);
    parts.push(new three.TorusGeometry(ring, wire, 10, 48).rotateY(turn).translate(...c));
    const edge: V3 = [c[0] + side * ring * Math.cos(turn), c[1] + 0.02, c[2] - ring * Math.sin(Math.abs(turn))], ear: V3 = real ? [side * 0.64, ey + 0.02, -0.1] : [side * 1.03, ey - 0.02, -0.08];
    line([edge, [ear[0], (edge[1] + ear[1]) / 2, edge[2] * 0.55], ear]);
  }
  const [a, b] = [spot(ex, ey, off), spot(-ex, ey, off)], inner = a[0] - ring;
  line([[inner, a[1] + 0.02, a[2]], [0, a[1] + 0.05, spot(0, ey + 0.04, off * 0.5)[2]], [-inner, b[1] + 0.02, b[2]]]);
  const [position, faces]: [number[], number[]] = [[], []];
  for (const part of parts) {
    const from = position.length / 3;
    position.push(...part.getAttribute('position').array);
    for (const f of part.getIndex()!.array) faces.push(from + f);
    part.dispose();
  }
  const shape = new three.BufferGeometry();
  shape.setAttribute('position', new three.Float32BufferAttribute(position, 3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  return shape;
}
