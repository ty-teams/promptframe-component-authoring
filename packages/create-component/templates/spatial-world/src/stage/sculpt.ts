/** 捏泥：写一个“离表面多远”的函数，得到一块连着的皮。hand 和 actor 都用它，平时不用看。 */
import type * as THREE from 'three';
import {clamp01, type V3} from './maths';

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const along = (p: V3, d: V3, s: number): V3 => [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];
export const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 离表面多远，里面是负数 */
export type Lump = (x: number, y: number, z: number) => number;
/** 两头粗细不同的圆柱 */
export const cone = (a: V3, b: V3, ra: number, rb = ra): Lump => {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const k = 1 / (dot(d, d) || 1);
  return (x, y, z) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
    const t = clamp01((px * d[0] + py * d[1] + pz * d[2]) * k);
    const [ex, ey, ez] = [px - d[0] * t, py - d[1] * t, pz - d[2] * t];
    return Math.sqrt(ex * ex + ey * ey + ez * ez) - ra - (rb - ra) * t;
  };
};
/** 椭球，r 是三个方向的半径 */
export const egg = (c: V3, r: V3): Lump => (x, y, z) => {
  const [px, py, pz] = [(x - c[0]) / r[0], (y - c[1]) / r[1], (z - c[2]) / r[2]];
  const far = Math.sqrt(px * px + py * py + pz * pz);
  const [qx, qy, qz] = [px / r[0], py / r[1], pz / r[2]];
  return far < 1e-6 ? -Math.min(...r) : (far * (far - 1)) / Math.sqrt(qx * qx + qy * qy + qz * qz);
};
/** 平放的圈：领口、袖口、裤脚 */
export const ring = (c: V3, wide: number, deep: number, thick: number): Lump => (x, y, z) => {
  const [px, pz] = [x - c[0], ((z - c[2]) * wide) / deep];
  const off = Math.sqrt(px * px + pz * pz) - wide;
  return Math.sqrt(off * off + (y - c[1]) ** 2) - thick;
};
/** 两团泥抹到一起，k 是抹开多宽。carve 是从 a 里挖掉 b，边上也抹圆 */
export const merge = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const carve = (a: number, b: number, k: number) => -merge(-a, b, k);

export type Skin = {position: number[]; normal: number[]; faces: number[]};
/** 把空间切成小格，表面穿过的格子各放一个点，相邻的连成面，再推到真正的表面上 */
export function sculpt(field: Lump, low: V3, high: V3, step: number): Skin {
  const count = [0, 1, 2].map(k => Math.ceil((high[k]! - low[k]!) / step) + 1) as V3;
  const stride: V3 = [1, count[0], count[0] * count[1]];
  const value = new Float32Array(count[0] * count[1] * count[2]);
  for (let z = 0, i = 0; z < count[2]; z += 1) for (let y = 0; y < count[1]; y += 1) for (let x = 0; x < count[0]; x += 1, i += 1) value[i] = field(low[0] + x * step, low[1] + y * step, low[2] + z * step);
  const index = new Int32Array(value.length).fill(-1);
  const [position, normal, faces]: number[][] = [[], [], []];
  const e = step * 0.2;
  for (let z = 1; z < count[2] - 1; z += 1) for (let y = 1; y < count[1] - 1; y += 1) for (let x = 1; x < count[0] - 1; x += 1) {
    const here = x + y * stride[1] + z * stride[2];
    const sum: V3 = [0, 0, 0];
    let hits = 0;
    for (let c = 0; c < 8; c += 1) for (let k = 0; k < 3; k += 1) {
      if ((c >> k) & 1) continue;
      const from = here + (c & 1) + ((c >> 1) & 1) * stride[1] + (c >> 2) * stride[2];
      const [a, b] = [value[from]!, value[from + stride[k]!]!];
      if (a < 0 === b < 0) continue;
      for (let m = 0; m < 3; m += 1) sum[m]! += ((c >> m) & 1) + (m === k ? a / (a - b) : 0);
      hits += 1;
    }
    if (!hits) continue;
    index[here] = position.length / 3;
    let [px, py, pz] = [low[0] + (x + sum[0] / hits) * step, low[1] + (y + sum[1] / hits) * step, low[2] + (z + sum[2] / hits) * step];
    let slope: V3 = [0, 0, 1];
    for (let turn = 0; turn < 3; turn += 1) {
      slope = unit([field(px + e, py, pz) - field(px - e, py, pz), field(px, py + e, pz) - field(px, py - e, pz), field(px, py, pz + e) - field(px, py, pz - e)]);
      if (turn === 2) break;
      const off = Math.max(-step, Math.min(step, field(px, py, pz)));
      [px, py, pz] = [px - slope[0] * off, py - slope[1] * off, pz - slope[2] * off];
    }
    position.push(px, py, pz);
    normal.push(...slope);
    for (let k = 0; k < 3; k += 1) {
      const [a, b] = [value[here]!, value[here + stride[k]!]!];
      if (a < 0 === b < 0) continue;
      const [i, j] = [stride[(k + 1) % 3]!, stride[(k + 2) % 3]!];
      const four = [here, here - i, here - i - j, here - j].map(at => index[at]!);
      if (four.includes(-1)) continue;
      if (a >= 0) four.reverse();
      faces.push(four[0]!, four[1]!, four[2]!, four[0]!, four[2]!, four[3]!);
    }
  }
  return {position, normal, faces};
}

/** 给每个点分配骨头，最多四根。weigh 把每根骨头的分量加进 w；mark 给两个数，着色时读 vUvs.xy */
export function skinned(three: typeof THREE, skin: Skin, bones: number, weigh: (p: V3, w: number[]) => void, mark?: (p: V3) => [number, number]) {
  const [index, weight, uv]: number[][] = [[], [], []];
  for (let i = 0; i < skin.position.length; i += 3) {
    const p: V3 = [skin.position[i]!, skin.position[i + 1]!, skin.position[i + 2]!];
    const w = new Array<number>(bones).fill(0);
    weigh(p, w);
    const top = w.map((v, k) => [v, k] as const).sort((a, b) => b[0] - a[0]).slice(0, 4);
    const sum = top.reduce((all, [v]) => all + v, 0) || 1;
    for (const [v, k] of top) { index.push(k); weight.push(v / sum); }
    if (mark) uv.push(...mark(p));
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(skin.position, 3));
  geometry.setAttribute('normal', new three.Float32BufferAttribute(skin.normal, 3));
  geometry.setAttribute('skinIndex', new three.Uint16BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new three.Float32BufferAttribute(weight, 4));
  if (mark) geometry.setAttribute('uv', new three.Float32BufferAttribute(uv, 2));
  geometry.setIndex(skin.faces);
  return geometry;
}
