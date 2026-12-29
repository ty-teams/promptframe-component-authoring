/** 捏泥：写一个“离表面多远”的函数，得到一块连着的皮。hand 和 actor 都用它，平时不用看。 */
import type * as THREE from 'three';
import {clamp01, type V3} from './maths';

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const along = (p: V3, d: V3, s: number): V3 => [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];
export const unit = (a: V3): V3 => { const l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 离表面多远，里面是负数 */
export type Lump = (x: number, y: number, z: number) => number;
/** 两头粗细不同的圆柱 */
export const cone = (a: V3, b: V3, ra: number, rb = ra): Lump => {
  const ax = a[0], ay = a[1], az = a[2], dx = b[0] - ax, dy = b[1] - ay, dz = b[2] - az;
  const k = 1 / (dx * dx + dy * dy + dz * dz || 1);
  return (x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az;
    const t = clamp01((px * dx + py * dy + pz * dz) * k);
    const ex = px - dx * t, ey = py - dy * t, ez = pz - dz * t;
    return Math.sqrt(ex * ex + ey * ey + ez * ez) - ra - (rb - ra) * t;
  };
};
/** 椭球，r 是三个方向的半径 */
export const egg = (c: V3, r: V3): Lump => (x, y, z) => {
  const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
  const far = Math.sqrt(px * px + py * py + pz * pz);
  const qx = px / r[0], qy = py / r[1], qz = pz / r[2];
  return far < 1e-6 ? -Math.min(...r) : (far * (far - 1)) / Math.sqrt(qx * qx + qy * qy + qz * qz);
};
/** 平放的圈：领口、袖口、裤脚 */
export const ring = (c: V3, wide: number, deep: number, thick: number): Lump => (x, y, z) => {
  const px = x - c[0], pz = ((z - c[2]) * wide) / deep;
  const off = Math.sqrt(px * px + pz * pz) - wide;
  return Math.sqrt(off * off + (y - c[1]) ** 2) - thick;
};
/** 两团泥抹到一起，k 是抹开多宽。carve 是从 a 里挖掉 b，边上也抹圆 */
export const merge = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const carve = (a: number, b: number, k: number) => -merge(-a, b, k);

export type Skin = {position: number[]; normal: number[]; faces: number[]};
/**
 * 每个格点离表面多远。隔四格先探一遍，八个角都离得远的整块只记里外，表面附近才逐点算。
 * 函数给的远近不准也不怕漏：算到表面挨着没算的块，就把那块也补上。
 */
function probe(field: Lump, low: V3, count: V3, step: number, slack = 5.2) {
  const [nx, ny, nz] = count, near = step * slack;         // 块里的点离最近的角不超过 3.5 格，再留一半余量
  const [bx, by, bz] = count.map(n => Math.ceil(n / 4)) as V3;
  const value = new Float32Array(nx * ny * nz), corner = new Float32Array((bx + 1) * (by + 1) * (bz + 1));
  for (let z = 0, i = 0; z <= bz; z += 1) for (let y = 0; y <= by; y += 1) for (let x = 0; x <= bx; x += 1, i += 1) {
    corner[i] = field(low[0] + Math.min(x * 4, nx - 1) * step, low[1] + Math.min(y * 4, ny - 1) * step, low[2] + Math.min(z * 4, nz - 1) * step);
  }
  const side = new Int8Array(bx * by * bz), todo: number[] = [];   // 1 整块在外，-1 整块在里，0 逐点算
  for (let z = 0, i = 0; z < bz; z += 1) for (let y = 0; y < by; y += 1) for (let x = 0; x < bx; x += 1, i += 1) {
    let least = Infinity, most = -Infinity;
    for (let c = 0; c < 8; c += 1) {
      const v = corner[x + (c & 1) + (bx + 1) * (y + ((c >> 1) & 1) + (by + 1) * (z + (c >> 2)))]!;
      least = Math.min(least, v);
      most = Math.max(most, v);
    }
    side[i] = least > near ? 1 : most < -near ? -1 : 0;
    if (!side[i]) todo.push(i);
  }
  const fill = (block: number, one?: number) => {
    const x0 = (block % bx) * 4, y0 = (Math.floor(block / bx) % by) * 4, z0 = Math.floor(block / (bx * by)) * 4;
    let inside = false, outside = false;
    for (let z = z0; z < Math.min(z0 + 4, nz); z += 1) for (let y = y0; y < Math.min(y0 + 4, ny); y += 1) for (let x = x0; x < Math.min(x0 + 4, nx); x += 1) {
      const v = one ?? field(low[0] + x * step, low[1] + y * step, low[2] + z * step);
      value[x + nx * (y + ny * z)] = v;
      if (v < 0) inside = true; else outside = true;
    }
    const next: [boolean, number][] = [[x0 > 0, -1], [x0 + 4 < nx, 1], [y0 > 0, -bx], [y0 + 4 < ny, bx], [z0 > 0, -bx * by], [z0 + 4 < nz, bx * by]];
    return {inside, outside, next: next.filter(([there]) => there).map(([, jump]) => block + jump)};
  };
  for (const block of todo) {                              // 边走边往后添，添进来的也会走到
    const {inside, outside, next} = fill(block);
    for (const one of next) if (side[one] === 1 ? inside : side[one] === -1 && outside) { side[one] = 0; todo.push(one); }
  }
  side.forEach((one, block) => { if (one) fill(block, one); });
  return value;
}
/** 把空间切成小格，表面穿过的格子各放一个点，相邻的连成面，再推到真正的表面上。swift 是坡度只问四个角，快一倍，很薄的边会略糙 */
export function sculpt(field: Lump, low: V3, high: V3, step: number, swift = false): Skin {
  const count = [0, 1, 2].map(k => Math.ceil((high[k]! - low[k]!) / step) + 1) as V3;
  const stride: V3 = [1, count[0], count[0] * count[1]];
  const value = probe(field, low, count, step, swift ? 3.6 : 5.2);
  const index = new Int32Array(value.length).fill(-1);
  const [position, normal, faces]: number[][] = [[], [], []];
  const e = step * 0.2;
  for (let z = 1; z < count[2] - 1; z += 1) for (let y = 1; y < count[1] - 1; y += 1) for (let x = 1; x < count[0] - 1; x += 1) {
    const here = x + y * stride[1] + z * stride[2];
    let inside = 0;
    for (let c = 0; c < 8; c += 1) if (value[here + (c & 1) + ((c >> 1) & 1) * stride[1] + (c >> 2) * stride[2]]! < 0) inside += 1;
    if (inside % 8 === 0) continue;                        // 八个角都在同一边，表面没穿过这一格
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
    index[here] = position.length / 3;
    let [px, py, pz] = [low[0] + (x + sum[0] / hits) * step, low[1] + (y + sum[1] / hits) * step, low[2] + (z + sum[2] / hits) * step];
    let slope: V3 = [0, 0, 1];
    if (swift) for (let turn = 0; turn < 2; turn += 1) {
      const a = field(px + e, py - e, pz - e), b = field(px - e, py - e, pz + e), c = field(px - e, py + e, pz - e), d = field(px + e, py + e, pz + e);
      slope = unit([a - b - c + d, -a - b + c + d, -a + b - c + d]);
      const off = Math.max(-step, Math.min(step, turn ? field(px, py, pz) : (a + b + c + d) / 4));
      [px, py, pz] = [px - slope[0] * off, py - slope[1] * off, pz - slope[2] * off];
    } else for (let turn = 0; turn < 3; turn += 1) {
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
export function skinned(three: typeof THREE, skin: Record<keyof Skin, ArrayLike<number>>, bones: number, weigh: (p: V3, w: number[]) => void, mark?: (p: V3) => [number, number]) {
  const many = skin.position.length / 3, w = new Array<number>(bones).fill(0);
  const [index, weight, uv] = [new Uint16Array(many * 4), new Float32Array(many * 4), new Float32Array(mark ? many * 2 : 0)];
  for (let i = 0; i < many; i += 1) {
    const p: V3 = [skin.position[i * 3]!, skin.position[i * 3 + 1]!, skin.position[i * 3 + 2]!];
    w.fill(0);
    weigh(p, w);
    let sum = 0;
    for (let n = 0; n < 4; n += 1) { // 挑最大的四根
      let best = 0;
      for (let k = 1; k < bones; k += 1) if (w[k]! > w[best]!) best = k;
      if (w[best]! <= 0) break;
      index[i * 4 + n] = best;
      weight[i * 4 + n] = w[best]!;
      sum += w[best]!;
      w[best] = 0;
    }
    for (let n = 0; n < 4; n += 1) weight[i * 4 + n]! /= sum || 1;
    if (mark) uv.set(mark(p), i * 2);
  }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.BufferAttribute(new Float32Array(skin.position), 3));
  geometry.setAttribute('normal', new three.BufferAttribute(new Float32Array(skin.normal), 3));
  geometry.setAttribute('skinIndex', new three.BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new three.BufferAttribute(weight, 4));
  if (mark) geometry.setAttribute('uv', new three.BufferAttribute(uv, 2));
  geometry.setIndex(new three.BufferAttribute(new Uint32Array(skin.faces), 1));
  return geometry;
}
