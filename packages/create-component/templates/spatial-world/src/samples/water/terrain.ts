/**
 * 山河的高度数据。在加载时算一次，之后每帧只是查表，软件渲染也跑得动。
 *
 * 步骤：噪声堆出山 → 沿河道压出山谷 → 模拟几万滴雨水把山坡冲出沟壑 → 算法线、日照遮挡和凹处的暗。
 * 「冲沟壑」这一步最值：没有它，山就是一团团圆噪声，像橡皮泥。
 */
import {SUN_AZIMUTH} from './story';
import {clamp01, ease, mix, seededRandom} from '../../stage/maths';
import {riverHalfWidth, riverX} from './river';

/** 地形覆盖的范围：x 从 -HALF_X 到 HALF_X，z 从 Z_NEAR 到 Z_FAR */
export const LAND = {halfX: 78, zNear: 34, zFar: -50, columns: 960, rows: 640};
const {halfX, zNear, zFar, columns, rows} = LAND;
const cellX = (halfX * 2) / (columns - 1);
const cellZ = (zNear - zFar) / (rows - 1);

function gradientNoise(seed: number) {
  const random = seededRandom(seed);
  const table = new Uint8Array(512);
  const order = Array.from({length: 256}, (_, i) => i);
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  for (let i = 0; i < 512; i += 1) table[i] = order[i & 255]!;
  const gx = new Float32Array(256);
  const gy = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) {
    const a = random() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gy[i] = Math.sin(a);
  }
  return (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const X = ix & 255;
    const Y = iy & 255;
    const a = table[X + table[Y]!]!;
    const b = table[((X + 1) & 255) + table[Y]!]!;
    const c = table[X + table[(Y + 1) & 255]!]!;
    const d = table[((X + 1) & 255) + table[(Y + 1) & 255]!]!;
    const n00 = gx[a]! * fx + gy[a]! * fy;
    const n10 = gx[b]! * (fx - 1) + gy[b]! * fy;
    const n01 = gx[c]! * fx + gy[c]! * (fy - 1);
    const n11 = gx[d]! * (fx - 1) + gy[d]! * (fy - 1);
    return (n00 + (n10 - n00) * u + (n01 + (n11 - n01) * u - n00 - (n10 - n00) * u) * v) * 1.5;
  };
}

/** 离水边多远。负数在水里。湖和河取较近的那个。 */
function shoreDistance(x: number, z: number, wobble: number) {
  const d = -z;
  const river = d > -2 ? Math.abs(x - riverX(d)) * 0.93 - riverHalfWidth(d) : 99;
  const lake = Math.hypot(x * 0.94, (z + 0.6) * 1.08) - (4.7 + wobble * 1.5);
  return Math.min(river, lake);
}

export type Terrain = ReturnType<typeof bakeTerrain>;

export function bakeTerrain(seed: number) {
  const noise = gradientNoise(seed);
  const height = new Float32Array(columns * rows);
  const shore = new Float32Array(columns * rows);

  // ---------- 1. 山和谷 ----------
  for (let row = 0; row < rows; row += 1) {
    const z = zNear - row * cellZ;
    for (let column = 0; column < columns; column += 1) {
      const x = -halfX + column * cellX;
      const wx = x + 5 * noise(x * 0.045 + 7, z * 0.045);
      const wz = z + 5 * noise(x * 0.045, z * 0.045 + 19);
      // 脊状噪声：取绝对值再反过来，得到尖的山脊
      let ridge = 0;
      let amplitude = 0.55;
      let frequency = 0.052;
      let previous = 1;
      for (let octave = 0; octave < 5; octave += 1) {
        const n = 1 - Math.abs(noise(wx * frequency + octave * 17, wz * frequency - octave * 9));
        const sharp = n * n * previous;
        ridge += sharp * amplitude;
        previous = clamp01(sharp * 1.6);
        amplitude *= 0.48;
        frequency *= 2.07;
      }
      const wobble = noise(x * 0.23 + 40, z * 0.23);
      const w = shoreDistance(x, z, wobble) + 0.35 * noise(x * 0.7, z * 0.7);
      const d = -z;
      // 峡谷段的岸更陡、更高，镜头才有东西可以绕
      const gorge = ease(9, 15, d) * (1 - ease(30, 37, d));
      const valley = Math.pow(ease(-0.2, mix(17, 10, gorge), w), mix(0.95, 0.72, gorge));
      const bank = 0.34 * ease(0, 0.9, w) + gorge * 1.5 * ease(0.15, 1.7, w + 0.5 * noise(x * 0.35 + 3, z * 0.35));
      let h = bank + Math.pow(ridge, 1.3) * 12.5 * valley;
      // 入海：离海岸越近越低。左右两边也没入水中，看不到地形的切边。
      const coast = ease(35, 44, d + 4 * noise(x * 0.09, 5.5) - Math.abs(x) * 0.05);
      const edge = ease(56, 75, Math.abs(x) + 4 * noise(z * 0.1, 88)) + ease(20, 32, z);
      h = mix(h, -1.6, Math.max(coast, clamp01(edge)));
      if (w < 0) h = Math.min(h, -0.9 * ease(0, 1.5, -w) - 0.02);
      const i = row * columns + column;
      height[i] = h;
      shore[i] = w;
    }
  }

  // ---------- 2. 雨水冲刷 ----------
  const random = seededRandom(seed + 1);
  const DROPS = 90000;
  for (let n = 0; n < DROPS; n += 1) {
    let px = 2 + random() * (columns - 5);
    let py = 2 + random() * (rows - 5);
    let dx = 0;
    let dy = 0;
    let speed = 1;
    let water = 1;
    let sediment = 0;
    for (let step = 0; step < 30; step += 1) {
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      const u = px - cx;
      const v = py - cy;
      const i = cy * columns + cx;
      const h00 = height[i]!;
      const h10 = height[i + 1]!;
      const h01 = height[i + columns]!;
      const h11 = height[i + columns + 1]!;
      const gx = (h10 - h00) * (1 - v) + (h11 - h01) * v;
      const gy = (h01 - h00) * (1 - u) + (h11 - h10) * u;
      dx = dx * 0.08 - gx * 0.92;
      dy = dy * 0.08 - gy * 0.92;
      const length = Math.hypot(dx, dy);
      if (length < 1e-7) break;
      dx /= length;
      dy /= length;
      const before = h00 * (1 - u) * (1 - v) + h10 * u * (1 - v) + h01 * (1 - u) * v + h11 * u * v;
      px += dx;
      py += dy;
      if (px < 2 || py < 2 || px >= columns - 3 || py >= rows - 3) break;
      const nx = Math.floor(px);
      const ny = Math.floor(py);
      const nu = px - nx;
      const nv = py - ny;
      const k = ny * columns + nx;
      const after = height[k]! * (1 - nu) * (1 - nv) + height[k + 1]! * nu * (1 - nv)
        + height[k + columns]! * (1 - nu) * nv + height[k + columns + 1]! * nu * nv;
      const fall = after - before;
      if (after < 0) break;
      const capacity = Math.max(-fall, 0.004) * speed * water * 5;
      let change: number;
      if (sediment > capacity || fall > 0) change = fall > 0 ? Math.min(fall, sediment) : (sediment - capacity) * 0.28;
      else change = -Math.min((capacity - sediment) * 0.3, -fall);
      sediment -= change;
      height[i] = h00 + change * (1 - u) * (1 - v);
      height[i + 1] = h10 + change * u * (1 - v);
      height[i + columns] = h01 + change * (1 - u) * v;
      height[i + columns + 1] = h11 + change * u * v;
      speed = Math.sqrt(Math.max(0.05, speed * speed - fall * 3));
      water *= 0.975;
    }
  }
  // 削掉侵蚀留下的针尖：比周围平均高出太多的地方压下来
  const local = blur(height, 3);
  for (let i = 0; i < height.length; i += 1) height[i] = Math.min(height[i]!, local[i]! + 0.32);
  for (let i = 0; i < height.length; i += 1) if (shore[i]! < 0) height[i] = Math.min(height[i]!, -0.03);

  // ---------- 3. 法线、凹处的暗、日照遮挡 ----------
  const at = (column: number, row: number) =>
    height[Math.min(rows - 1, Math.max(0, row)) * columns + Math.min(columns - 1, Math.max(0, column))]!;
  // 等高线用磨平过的高度画，直接用原始高度线会全是锯齿
  const smooth = blur(blur(height, 9), 9);
  const blurred = blur(blur(height, 7), 7);
  const wide = blur(blur(height, 24), 24);
  const turn = (SUN_AZIMUTH * Math.PI) / 180;
  const toSun = [Math.sin(turn) / cellX, Math.cos(turn) / cellZ]; // 每走一个单位跨多少格（z 朝 -z 是行号增大）
  const normals = new Uint8Array(columns * rows * 4);
  const shadows = new Uint8Array(columns * rows * 4);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const i = row * columns + column;
      const h = height[i]!;
      const nx = -(at(column + 1, row) - at(column - 1, row)) / (2 * cellX);
      const nz = (at(column, row + 1) - at(column, row - 1)) / (2 * cellZ);
      const length = Math.hypot(nx, 1, nz);
      normals[i * 4] = (nx / length * 0.5 + 0.5) * 255;
      normals[i * 4 + 1] = (1 / length * 0.5 + 0.5) * 255;
      normals[i * 4 + 2] = (nz / length * 0.5 + 0.5) * 255;
      normals[i * 4 + 3] = 255;
      // 朝太阳方向看过去，山脊把天边挡到多高。存角度的正切，这样太阳升高时影子会自己缩短。
      let horizon = 0;
      let reach = 0.3;
      for (let step = 0; step < 26; step += 1) {
        const blocker = at(Math.round(column + toSun[0]! * reach), Math.round(row + toSun[1]! * reach));
        horizon = Math.max(horizon, (blocker - h) / reach);
        reach *= 1.19;
      }
      const hollow = clamp01(1 - Math.max(0, blurred[i]! - h) * 0.75) * clamp01(1 - Math.max(0, wide[i]! - h) * 0.2);
      shadows[i * 4] = Math.min(255, horizon * 255);
      shadows[i * 4 + 1] = hollow * 255;
      shadows[i * 4 + 2] = clamp01(shore[i]! / 8) * 255;
      shadows[i * 4 + 3] = 255;
    }
  }

  /** 任意一点的高度，双线性 */
  const heightAt = (x: number, z: number) => {
    const fx = Math.min(columns - 1.001, Math.max(0, (x + halfX) / cellX));
    const fy = Math.min(rows - 1.001, Math.max(0, (zNear - z) / cellZ));
    const cx = Math.floor(fx);
    const cy = Math.floor(fy);
    const u = fx - cx;
    const v = fy - cy;
    const i = cy * columns + cx;
    return (height[i]! * (1 - u) + height[i + 1]! * u) * (1 - v) + (height[i + columns]! * (1 - u) + height[i + columns + 1]! * u) * v;
  };
  return {height, smooth, normals, shadows, heightAt};
}

function blur(source: Float32Array, radius: number) {
  const across = new Float32Array(source.length);
  const out = new Float32Array(source.length);
  const span = radius * 2 + 1;
  for (let row = 0; row < rows; row += 1) {
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) sum += source[row * columns + Math.max(0, k)]!;
    for (let column = 0; column < columns; column += 1) {
      across[row * columns + column] = sum / span;
      sum += source[row * columns + Math.min(columns - 1, column + radius + 1)]! - source[row * columns + Math.max(0, column - radius)]!;
    }
  }
  for (let column = 0; column < columns; column += 1) {
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) sum += across[Math.max(0, k) * columns + column]!;
    for (let row = 0; row < rows; row += 1) {
      out[row * columns + column] = sum / span;
      sum += across[Math.min(rows - 1, row + radius + 1) * columns + column]! - across[Math.max(0, row - radius) * columns + column]!;
    }
  }
  return out;
}
