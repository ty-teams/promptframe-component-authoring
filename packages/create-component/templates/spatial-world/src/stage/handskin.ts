/**
 * 手的骨头和皮肤，hand.ts 用，平时不用看。整只手是一块连着的皮，不是几根圆柱插在手掌上。
 * 坐标：右手，手腕在原点，手指朝 +y，掌心朝 +z，大拇指在 +x 那边；手腕到中指尖长 1。
 */
import {clamp01, ease, mix, type V3} from './maths';

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const along = (p: V3, d: V3, s: number): V3 => [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];
export const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 一根手指：根在哪、三节各多长、四个关节处多粗 */
type Digit = {root: V3; long: V3; thick: [number, number, number, number]};
/** 拇指、食指、中指、无名指、小指。比真手短一点、胖一点 */
export const DIGITS: Digit[] = [
  {root: [0.105, 0.13, 0.045], long: [0.21, 0.155, 0.1], thick: [0.098, 0.078, 0.073, 0.06]},
  {root: [0.168, 0.5, 0], long: [0.185, 0.12, 0.085], thick: [0.07, 0.064, 0.06, 0.052]},
  {root: [0.054, 0.525, 0.004], long: [0.2, 0.135, 0.09], thick: [0.072, 0.066, 0.061, 0.053]},
  {root: [-0.062, 0.505, 0], long: [0.185, 0.125, 0.085], thick: [0.069, 0.063, 0.058, 0.051]},
  {root: [-0.168, 0.455, -0.006], long: [0.145, 0.09, 0.075], thick: [0.062, 0.055, 0.051, 0.045]},
];
/** 一根手指的姿势：aim 是伸直时朝哪，bend 是往哪边弯，curls 是三个关节各弯多少度 */
export type Bend = {aim: V3; bend: V3; curls: V3};
export const finger = (spread: number, ...curls: V3): Bend => ({aim: [Math.sin((spread * Math.PI) / 180), Math.cos((spread * Math.PI) / 180), 0], bend: [0, 0, 1], curls});
/** 捏皮肤时手指微微张开，彼此不粘连；大拇指取各手势的中间位置，虎口才不会拧出褶子 */
export const REST: Bend[] = [{aim: [0.55, 0.64, 0.54], bend: [-0.5, 0.3, 0.8], curls: [0, 8, 8]}, finger(13, 6, 9, 7), finger(3.5, 6, 9, 7), finger(-6, 6, 9, 7), finger(-17, 6, 9, 7)];

/** 三节骨头各从哪里起、朝哪、哪面朝里，最后一项是指尖 */
export function bonesOf(digit: Digit, pose: Bend) {
  const aim = unit(pose.aim);
  const bend = unit(along(pose.bend, aim, -dot(pose.bend, aim)));
  let [at, angle] = [digit.root, 0];
  const bones = digit.long.map((long, i) => {
    angle += (pose.curls[i]! * Math.PI) / 180;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const dir: V3 = [aim[0] * c + bend[0] * s, aim[1] * c + bend[1] * s, aim[2] * c + bend[2] * s];
    const inner: V3 = [bend[0] * c - aim[0] * s, bend[1] * c - aim[1] * s, bend[2] * c - aim[2] * s];
    const bone = {at, dir, inner};
    at = along(at, dir, long);
    return bone;
  });
  return {bones, tip: at};
}

/** 两头粗细不同的圆柱，离它表面多远 */
const cone = (a: V3, b: V3, ra: number, rb: number) => {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const k = 1 / dot(d, d);
  return (x: number, y: number, z: number) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
    const t = clamp01((px * d[0] + py * d[1] + pz * d[2]) * k);
    const [ex, ey, ez] = [px - d[0] * t, py - d[1] * t, pz - d[2] * t];
    return Math.sqrt(ex * ex + ey * ey + ez * ez) - ra - (rb - ra) * t;
  };
};
/** 两团泥抹到一起，k 是抹开多宽 */
const merge = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

let done: ReturnType<typeof sculpt> | undefined;
/** 捏一次要小半秒，捏好了所有的手共用 */
export const sculptHand = () => done ??= sculpt(0.0145);

function sculpt(step: number) {
  const chains = DIGITS.map((digit, i) => ({digit, ...bonesOf(digit, REST[i]!)}));
  const cones = chains.map(({digit, bones, tip}) => bones.map((bone, i) => cone(bone.at, bones[i + 1]?.at ?? tip, digit.thick[i]!, digit.thick[i + 1]!)));
  const palms = [cone([0.075, 0.1, 0], [0.15, 0.47, 0], 0.088, 0.074), cone([0.03, 0.1, 0], [0.05, 0.49, 0.002], 0.09, 0.076), cone([-0.025, 0.1, 0], [-0.058, 0.47, 0], 0.09, 0.074), cone([-0.075, 0.12, 0.012], [-0.15, 0.42, 0], 0.092, 0.07)];
  const wrist = cone([0, -0.34, 0], [0, 0.06, 0], 0.112, 0.112);
  const chain = (f: number, x: number, y: number, z: number) => Math.min(cones[f]![0]!(x, y, z), cones[f]![1]!(x, y, z), cones[f]![2]!(x, y, z));
  const field = (x: number, y: number, z: number) => {
    let palm = 9;
    for (const one of palms) palm = merge(palm, one(x, y, z), 0.05);
    palm = merge(palm, wrist(x, y, z), 0.12);
    palm = merge(palm, cones[0]![0]!(x, y, z), 0.1); // 大拇指根下面那块肉
    let hand = palm;
    for (let f = 0; f < 5; f += 1) hand = merge(hand, merge(palm, chain(f, x, y, z), f ? 0.045 : 0.07), 0.012); // 手指之间不抹平，留出指缝
    return hand;
  };

  // 空间切成小格，表面穿过的格子各放一个点，相邻的连成面
  const low: V3 = [-0.4, -0.3, -0.16];
  const count = [0.88, 1.4, 0.6].map(size => Math.ceil(size / step)) as V3;
  const stride: V3 = [1, count[0], count[0] * count[1]];
  const value = new Float32Array(count[0] * count[1] * count[2]);
  for (let z = 0, i = 0; z < count[2]; z += 1) for (let y = 0; y < count[1]; y += 1) for (let x = 0; x < count[0]; x += 1, i += 1) value[i] = field(low[0] + x * step, low[1] + y * step, low[2] + z * step);
  const index = new Int32Array(value.length).fill(-1);
  const points: V3[] = [];
  const faces: number[] = [];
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
    index[here] = points.length;
    points.push([low[0] + (x + sum[0] / hits) * step, low[1] + (y + sum[1] / hits) * step, low[2] + (z + sum[2] / hits) * step]);
    for (let k = 0; k < 3; k += 1) {
      const [a, b] = [value[here]!, value[here + stride[k]!]!];
      if (a < 0 === b < 0) continue;
      const [i, j] = [stride[(k + 1) % 3]!, stride[(k + 2) % 3]!];
      const ring = [here, here - i, here - i - j, here - j].map(at => index[at]!);
      if (ring.includes(-1)) continue;
      if (a >= 0) ring.reverse();
      faces.push(ring[0]!, ring[1]!, ring[2]!, ring[0]!, ring[2]!, ring[3]!);
    }
  }

  const [position, normal, skinIndex, skinWeight]: number[][] = [[], [], [], []];
  for (const p of points) {
    let slope: V3 = [0, 0, 1];
    for (let turn = 0; turn < 3; turn += 1) { // 推到真正的表面上，顺便得到朝向
      const e = 0.003;
      const [x, y, z] = p;
      slope = unit([field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)]);
      if (turn < 2) { const off = field(x, y, z); for (let k = 0; k < 3; k += 1) p[k]! -= slope[k]! * off; }
    }
    position.push(...p);
    normal.push(...slope);
    // 0 是小臂，1 是手掌，后面每根手指三节。离哪根手指近就跟哪根走，关节附近两节各分一点
    const weight = new Array<number>(17).fill(0);
    const far = chains.map((_, f) => chain(f, ...p));
    const near = Math.min(...far);
    const share = far.map(d => Math.exp((near - d) / 0.012));
    const total = share.reduce((a, b) => a + b);
    let rest = 1;
    chains.forEach(({digit, bones}, f) => {
      let mine = (share[f]! / total) * (1 - ease(0, f ? 0.045 : 0.1, far[f]!));
      bones.forEach((bone, i) => {
        const reach = digit.thick[i]! * (i ? 0.85 : 1);
        const past = ease(-reach, reach, dot([p[0] - bone.at[0], p[1] - bone.at[1], p[2] - bone.at[2]], bone.dir));
        if (i) weight[1 + f * 3 + i]! += mine * (1 - past);
        else rest -= mine * past;
        mine *= past;
      });
      weight[4 + f * 3]! += mine;
    });
    const arm = 1 - ease(-0.13, 0.05, p[1]);
    weight[0] = arm;
    weight[1]! += rest;
    for (let i = 1; i < 17; i += 1) weight[i]! *= 1 - arm;
    const top = weight.map((w, i) => [w, i] as const).sort((a, b) => b[0] - a[0]).slice(0, 4);
    const sum = top.reduce((all, [w]) => all + w, 0);
    for (const [w, i] of top) { skinIndex.push(i); skinWeight.push(w / sum); }
  }
  return {position, normal, skinIndex, skinWeight, faces};
}
export const mixBend = (a: Bend, b: Bend, u: number): Bend => {
  const lerp = (p: V3, q: V3) => p.map((v, i) => mix(v, q[i]!, u)) as V3;
  return {aim: lerp(a.aim, b.aim), bend: lerp(a.bend, b.bend), curls: lerp(a.curls, b.curls)};
};
