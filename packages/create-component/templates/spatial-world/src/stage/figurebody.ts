/**
 * 小人的两套身体：real（写实微缩模型）和 toy（三头身）。actor.ts 用，平时不用看；怎么选人看 figure.ts。
 * 骨架、动作表和黏土小人是同一套：这里只换比例和外形。坐标也一样，脚底在 y = 0，脸朝 +z，头顶（不算头发）高 1。
 */
import type * as THREE from 'three';
import {BONE, measure, shapeOf, type Measure, type Shape, type Strands} from './actorbody';
import {hairOf} from './figurehair';
import {CUTS, strandsOf} from './figurestrands';
import {glassesOf, hatOf} from './figurehat';
import {curve, ease, mix, type V3} from './maths';
import {along, carve, cone, cross, dot, egg, merge, sculpt, skinned, unit, type Lump, type Skin} from './sculpt';

export type Build = 'real' | 'toy';
/** 眼睛、眉毛各是一小块，挂在头上自己动 */
export const FACE_BONE = {eye: [BONE.total, BONE.total + 1], brow: [BONE.total + 2, BONE.total + 3], /** 发梢，比头晚一拍 */ mane: BONE.total + 6, total: BONE.total + 7} as const;

// ---------------------------------------------------- 尺寸表。单位是身高
/** 每行 [高度, 半宽, 往前多厚, 往后多厚] */
type Row = [number, number, number, number];
type Spec = {
  heads: number;
  /** 关节：肩、胳膊朝哪、上臂和小臂多长、胯、膝、踝、腰、手多长 */
  shoulder: V3; arm: V3; upper: number; fore: number; hip: V3; knee: V3; ankle: V3; waist: number; hand: number; thick: number; hang: V3;
  torso: Row[]; yoke: [V3, V3, number, number];
  /** 下摆的宽边 [下沿, 上沿, 半宽, 往前, 往后] */
  hem: [number, number, number, number, number];
  /** 袖子：[从肩到腕走了几成, 粗]；袖口 [从, 到, 粗] */
  sleeve: [number, number][]; cuff: [number, number, number];
  /** 领口：离地多高、开口多大一圈、边有多宽多厚 */
  collar: [number, number, number, number]; neck: number;
  /** 裤腿：[高度, 粗]；裤脚离地多高；臀 */
  leg: [number, number][]; end: number; seat: [V3, V3];
  /** 鞋：从脚踝到鞋尖的长短、高矮、宽窄 */
  shoe: V3; fold: number; seamX: number;
};
const REAL: Spec = {
  heads: 7.2, shoulder: [0.091, 0.78, -0.004], arm: unit([0.62, -0.785, 0.02]), upper: 0.152, fore: 0.14, hip: [0.046, 0.505, 0], knee: [0.049, 0.278, 0.003], ankle: [0.051, 0.046, 0], waist: 0.62, hand: 0.09, thick: 0.6, hang: [0.07, -1, 0.04],
  torso: [[0.5, 0.082, 0.056, 0.056], [0.59, 0.0985, 0.07, 0.062], [0.608, 0.104, 0.075, 0.066], [0.635, 0.102, 0.0725, 0.063], [0.685, 0.0985, 0.067, 0.059], [0.75, 0.098, 0.067, 0.062], [0.796, 0.082, 0.057, 0.058], [0.825, 0.056, 0.045, 0.048], [0.843, 0.042, 0.038, 0.041], [0.867, 0.03, 0.03, 0.032]],
  yoke: [[0.03, 0.802, -0.006], [0.087, 0.777, -0.004], 0.024, 0.0345], hem: [0.558, 0.593, 0.098, 0.0695, 0.0615],
  sleeve: [[0, 0.034], [0.2, 0.036], [0.45, 0.0365], [0.6, 0.0365], [0.75, 0.036], [0.86, 0.0355], [0.93, 0.031], [1, 0.027]], cuff: [0.9, 1.005, 0.0272],
  collar: [0.8425, 0.0318, 0.0105, 0.003], neck: 0.0262,
  leg: [[0.545, 0.036], [0.505, 0.045], [0.45, 0.0525], [0.37, 0.0515], [0.28, 0.0475], [0.2, 0.0445], [0.12, 0.0428], [0.085, 0.0425], [0.05, 0.041]], end: 0.046, seat: [[0, 0.525, -0.004], [0.087, 0.075, 0.064]],
  shoe: [0.035, 0.0365, 0.056], fold: 0.0042, seamX: 0.081,
};
const TOY: Spec = {
  heads: 3.6, shoulder: [0.094, 0.608, 0], arm: unit([0.7, -0.714, 0.02]), upper: 0.105, fore: 0.103, hip: [0.066, 0.325, 0], knee: [0.067, 0.195, 0.002], ankle: [0.068, 0.072, 0], waist: 0.48, hand: 0.112, thick: 0.62, hang: [0.27, -1, 0.05],
  torso: [[0.32, 0.128, 0.1, 0.094], [0.41, 0.141, 0.114, 0.106], [0.436, 0.149, 0.122, 0.112], [0.478, 0.146, 0.119, 0.108], [0.548, 0.132, 0.106, 0.098], [0.618, 0.111, 0.088, 0.085], [0.665, 0.082, 0.07, 0.07], [0.693, 0.06, 0.056, 0.057], [0.722, 0.044, 0.044, 0.045]],
  yoke: [[0.03, 0.643, 0], [0.08, 0.61, 0], 0.046, 0.05], hem: [0.372, 0.411, 0.143, 0.116, 0.108],
  sleeve: [[0, 0.051], [0.25, 0.062], [0.55, 0.0695], [0.75, 0.0685], [0.84, 0.062], [1, 0.054]], cuff: [0.8, 1.04, 0.0595],
  collar: [0.704, 0.055, 0.0215, 0.0052], neck: 0.052,
  leg: [[0.425, 0.055], [0.365, 0.066], [0.3, 0.07], [0.2, 0.0695], [0.12, 0.0685], [0.08, 0.068]], end: 0.08, seat: [[0, 0.355, 0], [0.126, 0.075, 0.1]],
  shoe: [0.063, 0.054, 0.071], fold: 0.0034, seamX: 0.092,
};
export const SPEC: Record<Build, Spec> = {real: REAL, toy: TOY};
/** 大褂：下摆垂到膝盖上面，往下略微放开 */
const LONG: Record<Build, Pick<Spec, 'torso' | 'hem'>> = {
  real: {torso: [[0.33, 0.122, 0.092, 0.092], [0.42, 0.116, 0.084, 0.082], [0.53, 0.107, 0.075, 0.07], ...REAL.torso.slice(3)], hem: [0.335, 0.37, 0.122, 0.092, 0.092]},
  toy: {torso: [[0.21, 0.174, 0.146, 0.14], [0.3, 0.167, 0.138, 0.13], [0.4, 0.156, 0.126, 0.116], ...TOY.torso.slice(3)], hem: [0.215, 0.25, 0.174, 0.146, 0.14]},
};

const len = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z);

/**
 * 体型：和平常比宽几倍。身体每种只捏一次，高矮胖瘦、男女老少都是顺着骨头推出来的，所以多一个人几乎不多花时间。
 * bust、belly 是胸前、肚子鼓出多少，jaw 是下巴收窄多少，stoop 是驼背几度，pace 是走路快慢（1 是平常，小了步子又小又慢）。
 * young 是脸有多像小孩：1 是脸短、脸蛋圆、鼻子小、眼睛大、眉毛淡、脖子又短又细。光把大人缩小不会像小孩，靠这个。
 */
export type Frame = {shoulder?: number; waist?: number; hip?: number; limb?: number; bust?: number; belly?: number; jaw?: number; stoop?: number; pace?: number; young?: number};
type Figure = Pick<Shape, 'heads' | 'stout' | 'frame'> & {build: Build};

/** 穿什么：套头毛衣、敞开的夹克、系扣的开衫、背带裤、过膝的大褂。夹克、开衫、大褂里面露一件圆领底衫 */
export type Outfit = 'sweater' | 'jacket' | 'cardigan' | 'dungarees' | 'coat';

/** 平常体型的关节 */
function usualMeasure(build: Build): Measure {
  const s = SPEC[build], real = build === 'real';
  const R = 0.5 / shapeOf({build}).heads, B = 1 - 2 * R;
  const b = B / (1 - 1 / s.heads); // 头身比和尺寸表上写的不一样，身子整个跟着缩放
  const at = (p: V3): V3 => [p[0] * b, p[1] * b, p[2] * b];
  const [upper, fore] = [s.upper * b, s.fore * b];
  const [shoulder, hip, knee, ankle] = [s.shoulder, s.hip, s.knee, s.ankle].map(at) as [V3, V3, V3, V3];
  const elbow = along(shoulder, s.arm, upper);
  return {
    R, B, G: B * s.thick / 0.6 * 0.72, arm: s.arm, shoulder, elbow, wrist: along(elbow, s.arm, fore), upper, fore,
    thigh: Math.hypot(...hip.map((v, i) => v - knee[i]!)), shin: Math.hypot(...knee.map((v, i) => v - ankle[i]!)),
    waist: [0, s.waist * b, 0], neck: [0, B - 0.35 * R, -0.12 * R], skull: [0, B + (real ? 1 : 0.88) * R, 0.04 * R], hip, knee, ankle, hand: s.hand * b, hang: s.hang, slack: 1.03,
    poise: real ? {shift: 0.0065, tip: 1.3, step: [0.004, 0, 0.016], bent: [1, 0.94], ahead: [0.01, 0.035], gait: [0.37, 0.53], sole: [0.107, 0.06], stoop: 0} : {shift: 0.01, tip: 1.8, step: [0.006, 0, 0.022], bent: [0.97, 0.88], ahead: [0.01, 0.07], gait: [0.24, 0.44], sole: [0.103, 0.068], stoop: 0}, straight: 0.999, sink: 0.0006, apart: ankle[0],
  };
}

/** 平常体型上的一点，换成这个人的体型在哪 */
function warpOf({heads, stout, build, frame = {}}: Figure) {
  const m = usualMeasure(build);
  const {shoulder = 1, waist = 1, hip = 1, limb = 1, bust = 0, belly = 0, jaw = 0, young = 0} = frame;
  const R = 0.5 / heads, B = 1 - 2 * R;
  const [k, h, w] = [B / m.B, R / m.R, Math.sqrt(stout)];
  const [H, S, C] = [m.hip[1], m.shoulder[1], m.B - 0.02], thin = 1 - 0.12 * young;
  const rows = [[m.ankle[1], limb * w, limb * w], [m.knee[1], limb * w, limb * w], [H, hip * w, Math.sqrt(hip) * w], [m.waist[1], waist * w, waist * w], [mix(m.waist[1], S, 0.6), (waist + shoulder) / 2 * w, w], [S, shoulder * w, w], [C, Math.sqrt(w) * thin, Math.sqrt(w) * thin], [C + 0.1, thin, thin]];
  const [wide, deep] = [table(rows, 1), table(rows, 2)];
  const breast = mix(m.waist[1], S, 0.62);
  const trunk = ([x, y, z]: V3): V3 => {
    let puff = bust && z > 0 ? bust * Math.exp(-(((y - breast) / 0.042) ** 2) - ((Math.abs(x) - 0.04) / 0.036) ** 2) : 0;
    if (belly) puff += belly * ease(-0.02, 0.05, z) * Math.exp(-(((y - m.waist[1]) / (0.085 * m.B)) ** 2) - (x / (0.09 * m.B)) ** 2);
    return [x * wide(y) * k, y * k, (z * deep(y) + puff) * k];
  };
  const skull: V3 = [0, B + (m.skull[1] - m.B) / m.R * R - young * 0.3 * R, m.skull[2] * h];
  const head = ([x, y, z]: V3): V3 => {
    const v = (y - m.skull[1]) / m.R;
    const plump = 1 + young * 0.08 * Math.exp(-(((v + 0.42) / 0.36) ** 2));
    const nose = z > m.skull[2] ? young * 0.035 * Math.exp(-(((v + 0.34) / 0.2) ** 2) - (x / m.R / 0.13) ** 2) * m.R : 0;
    const side = mix(h * (1 - jaw * ease(0, -0.95, v)) * plump, k * thin, young * ease(-0.82, -1.08, v)); // 脖子跟着身子的粗细走，不跟头
    return [x * side, skull[1] + (y - m.skull[1]) * h * (v < 0 ? 1 - 0.2 * young : 1), skull[2] + (z - m.skull[2] - nose) * mix(h, k * thin, young * ease(-0.82, -1.08, v))];
  };
  const socket = trunk(m.shoulder);
  /** 胳膊：长短跟着身子，粗细另算 */
  const arm = ([x, y, z]: V3, thick: number): V3 => {
    const p: V3 = [Math.abs(x) - m.shoulder[0], y - m.shoulder[1], z - m.shoulder[2]];
    const u = dot(p, m.arm), c = thick * k, l = u * (k - c);
    const q: V3 = [socket[0] + p[0] * c + m.arm[0] * l, socket[1] + p[1] * c + m.arm[1] * l, socket[2] + p[2] * c + m.arm[2] * l];
    return x < 0 ? [-q[0], q[1], q[2]] : q;
  };
  return {m, k, h, B, R, skull, trunk, head, arm, sleeve: limb * w, slim: (y: number): V3 => [1 / wide(y), 1, 1 / deep(y)]};
}

/** 各个关节在哪。和黏土小人的 measure 给一样的东西，所以动作表原样能用 */
export function figureMeasure(shape: Figure): Measure {
  const {stoop = 0, pace = 1} = shape.frame ?? {};
  const {m, k, h, B, R, skull, trunk} = warpOf(shape);
  const [shoulder, hip, knee, ankle] = [m.shoulder, m.hip, m.knee, m.ankle].map(trunk) as [V3, V3, V3, V3];
  const [upper, fore] = [m.upper * k, m.fore * k];
  const elbow = along(shoulder, m.arm, upper);
  return {
    ...m, R, B, G: m.G * k * shape.stout, shoulder, elbow, wrist: along(elbow, m.arm, fore), upper, fore,
    thigh: Math.hypot(...hip.map((v, i) => v - knee[i]!)), shin: Math.hypot(...knee.map((v, i) => v - ankle[i]!)),
    waist: [0, m.waist[1] * k, 0], neck: [0, B + (m.neck[1] - m.B) * h, m.neck[2] * h], skull, hip, knee, ankle, hand: m.hand * k, apart: ankle[0],
    poise: m.poise && {...m.poise, gait: [m.poise.gait[0] * k * pace, m.poise.gait[1] / Math.sqrt(pace)], sole: [m.poise.sole[0] * k, m.poise.sole[1] * k], stoop},
  };
}

/** 不管哪套身体，关节都从这里取 */
export const measureOf = ({build, ...shape}: Shape): Measure => (build ? figureMeasure({...shape, build}) : measure(shape));

// ---------------------------------------------------- 捏的工具
/** 一串 [位置, 值…] 变成查得快的平滑表 */
const table = (rows: number[][], k: number) => {
  const sorted = [...rows].sort((a, b) => a[0]! - b[0]!);
  const [low, high] = [sorted[0]![0]!, sorted[sorted.length - 1]![0]!];
  const at = curve(sorted.map(row => row[0]!), sorted.map(row => row[k]!));
  const list = Float32Array.from({length: 129}, (_, i) => at(low + (high - low) * i / 128));
  const step = 128 / (high - low);
  return (x: number) => {
    const u = Math.min(127.999, Math.max(0, (x - low) * step)), i = Math.floor(u);
    return list[i]! + (list[i + 1]! - list[i]!) * (u - i);
  };
};
/** 横截面是略方的椭圆，前后厚薄可以不一样 */
const oval = (x: number, z: number, wide: number, front: number, back: number, square = 0.22) => {
  const deep = z > 0 ? front : back;
  const [a, b] = [x / wide, z / deep];
  const q = a * a + b * b + 1e-9;
  const l = Math.sqrt(q - (square * 1.6 * a * a * b * b) / q);
  return (l - 1) * l / Math.max(len(a / wide, b / deep), 1e-6);
};
/** 褶子只长在表面附近，离远了慢慢收掉。突然截断的话，几块抹到一起的地方会起毛边 */
const skinDeep = (d: number) => ease(0.055, 0.02, d);
/** 布堆起来的样子：鼓的地方圆，凹的地方尖 */
const hill = (x: number) => Math.sqrt(Math.sin(x) ** 2 + 0.06) - 0.66;
const share = (x: number): V3 => [1 - ease(-1, 0.1, x), ease(-1, 0.1, x) - ease(-0.1, 1, x), ease(-0.1, 1, x)];
const past = (p: V3, joint: V3, dir: V3, reach: number) => dot([p[0] - joint[0], p[1] - joint[1], p[2] - joint[2]], dir) / reach;
const left = (p: V3): V3 => [Math.abs(p[0]), p[1], p[2]];
const both = (skin: Skin): Skin => {
  const n = skin.position.length / 3;
  const flip = (list: number[]) => list.map((v, i) => (i % 3 ? v : -v));
  const back = skin.faces.map((_, i) => n + skin.faces[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]!);
  return {position: [...skin.position, ...flip(skin.position)], normal: [...skin.normal, ...flip(skin.normal)], faces: [...skin.faces, ...back]};
};

/** 四个角问坡度，比六个方向省 */
const tilt4 = (f: Lump, [x, y, z]: V3, e: number): [V3, number] => {
  const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
  return [unit([a - b - c + d, -a - b + c + d, -a + b - c + d]), (a + b + c + d) / 4];
};
/** 一条边从头到尾：[走了几成, 鼓多高]。两头是圆角，再往外沉到衣服底下。long 多长，thick 多厚 */
function rounded(long: number, thick: number, many: number, ends: [boolean, boolean] = [true, true]): [number, number][] {
  const r = Math.min(thick, long / 3) / long, out: [number, number][] = [];
  const corner: [number, number][] = [[0, -1.1], [0, 0], [0.05, 0.32], [0.3, 0.71], [0.65, 0.94], [1.2, 1]];
  if (ends[0]) for (const [a, h] of corner) out.push([a * r, h]); else out.push([0, 1]);
  const [from, to] = [ends[0] ? 1.2 * r : 0, ends[1] ? 1 - 1.2 * r : 1];
  for (let i = 1; i < many; i += 1) out.push([from + (to - from) * i / many, 1]);
  if (ends[1]) for (const [a, h] of [...corner].reverse()) out.push([1 - a * r, h]); else out.push([1, 1]);
  return out;
}
/**
 * 顺着衣服表面铺一片：at(u, v) 给出大概在哪，自己贴到 on 上，再按 us、vs 两个方向的边沿鼓起 thick 那么厚。
 * 门襟、翻领、背带、口袋这种薄边，按格子捏一定有锯齿，铺出来才是顺的。lift 是整片再抬高多少；rib 是罗纹沿哪个方向数、数几道。
 */
function sheet(on: Lump, us: [number, number][], vs: [number, number][], at: (u: number, v: number) => V3, thick: number, {loop = false, lift = 0, rib = 0} = {}): {made: Skin; marks: number[]} {
  const [n, m] = [us.length, vs.length], grid: V3[] = [], ups: V3[] = [], marks: number[] = [];
  for (const [u, hu] of us) for (const [v, hv] of vs) {
    let p = at(u, v), up: V3 = [0, 0, 1];
    for (let k = 0; k < 4; k += 1) { const [slope, off] = tilt4(on, p, 0.0015); up = slope; p = along(p, slope, -off * 0.9); }
    ups.push(up);
    grid.push(along(p, up, Math.min(hu, hv) * thick + (Math.min(hu, hv) > -1 ? lift : 0)));
    marks.push(v * rib * 2 * Math.PI);
  }
  const get = (i: number, j: number) => grid[(loop ? (i + n) % n : Math.max(0, Math.min(n - 1, i))) * m + Math.max(0, Math.min(m - 1, j))]!;
  const made: Skin = {position: [], normal: [], faces: []};
  let facing = 0;
  for (let i = 0; i < n; i += 1) for (let j = 0; j < m; j += 1) {
    const [a, b, c, d] = [get(i + 1, j), get(i - 1, j), get(i, j + 1), get(i, j - 1)];
    const way = unit(cross([a[0] - b[0], a[1] - b[1], a[2] - b[2]], [c[0] - d[0], c[1] - d[1], c[2] - d[2]]));
    made.position.push(...get(i, j));
    made.normal.push(...way);
    facing += dot(way, ups[i * m + j]!);
  }
  const back = facing < 0;
  if (back) made.normal = made.normal.map(v => -v);
  for (let i = 0; i < (loop ? n : n - 1); i += 1) for (let j = 0; j < m - 1; j += 1) {
    const [p, q] = [i * m + j, ((i + 1) % n) * m + j];
    if (back) made.faces.push(p, p + 1, q, p + 1, q + 1, q); else made.faces.push(p, q, p + 1, p + 1, q, q + 1);
  }
  return {made, marks};
}
/** 顺着表面上的一条线铺一根带子，half 是半宽。拐角先抹圆 */
function ribbon(on: Lump, line: V3[], half: number, thick: number, {many = 4, loop = false, ends = [true, true] as [boolean, boolean], rib = 0, lift = 0, round = 2} = {}) {
  let path = line;
  const n = path.length, get = (i: number) => path[loop ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  for (let k = 0; k < round; k += 1) path = path.map((p, i) => (loop || (i && i < n - 1) ? [0, 1, 2].map(c => (get(i - 1)[c]! + 2 * p[c]! + get(i + 1)[c]!) / 4) as V3 : p));
  const side = path.map((p, i) => unit(cross(tilt4(on, p, 0.002)[0], unit([0, 1, 2].map(c => get(i + 1)[c]! - get(i - 1)[c]!) as V3))));
  const long = path.reduce((sum, p, i) => (i ? sum + Math.sqrt(p.reduce((l, v, c) => l + (v - path[i - 1]![c]!) ** 2, 0)) : 0), 0);
  const us: [number, number][] = loop ? path.map((_, i) => [i / n, 1]) : rounded(long, thick, n, ends);
  return sheet(on, us, rounded(half * 2, thick, many), (u, v) => {
    const x = loop ? u * n : u * (n - 1), i = Math.min(loop ? n - 1 : n - 2, Math.floor(x)), t = x - i;
    const [a, b, p, q] = [get(i), get(i + 1), side[i]!, side[(i + 1) % n]!];
    return [0, 1, 2].map(c => a[c]! + (b[c]! - a[c]!) * t + (p[c]! + (q[c]! - p[c]!) * t) * (2 * v - 1) * half) as V3;
  }, thick, {loop, rib, lift});
}

/** 几块各捏各的，叠在一起当一件：领口压着衣身、鞋帮坐在鞋底上，交界是干净的一道线 */
/** rib 是罗纹绕到第几道（坐标按尺寸表的单位），tag 是第几样 */
type Piece = {made?: Skin; field: Lump; low: V3; high: V3; step: number; twice?: boolean; tag: number; rib?: Lump; /** 罗纹已经数好了的，一个点一个数 */ marks?: number[]};
function pile(pieces: Piece[]) {
  const skins = pieces.map(one => { const made = one.made ?? sculpt(one.field, one.low, one.high, one.step, true); return one.twice ? both(made) : made; });
  const [many, sides] = [skins.reduce((n, {position}) => n + position.length, 0), skins.reduce((n, {faces}) => n + faces.length, 0)];
  const [position, normal, faces] = [new Float32Array(many), new Float32Array(many), new Uint32Array(sides)];
  const owner: Piece[] = [];
  let [at, to] = [0, 0];
  skins.forEach((skin, i) => {
    position.set(skin.position, at);
    normal.set(skin.normal, at);
    for (const f of skin.faces) { faces[to] = at / 3 + f; to += 1; }
    for (let n = 0; n < skin.position.length; n += 3) owner.push(pieces[i]!);
    at += skin.position.length;
  });
  return {skin: {position, normal, faces}, owner};
}

/**
 * 每个顶点先算好三样，着色时读 vBake：x 缝里暗多少（1 是敞亮的），y 是鼓出来还是凹进去（正的是棱），z 离缝线多远。
 * 颜料旧了先掉棱上的、灰先积在缝里，微缩模型的贵气都在这两样上。
 */
export function bake(three: typeof THREE, geometry: THREE.BufferGeometry, ownAt: (i: number) => Lump, all: Lump, reach: number, seam?: (p: V3, i: number) => number) {
  const [position, normal] = [geometry.getAttribute('position'), geometry.getAttribute('normal')];
  const out = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const p: V3 = [position.getX(i), position.getY(i), position.getZ(i)];
    const n: V3 = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    const own = ownAt(i);
    let dark = 0;
    for (const [far, much] of [[2.4, 0.42], [1, 0.38], [0.35, 0.34]] as const) {
      const h = far * reach;
      const shut = Math.max(0, 1 - all(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h) / h);
      if (shut < 0.04) break; // 远处都敞着，近处不用再问
      dark += much * shut;
    }
    const t = unit(Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1, 0, 0]);
    const s = cross(n, t);
    const h = reach * 0.42;
    let bow = 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) bow += own(p[0] + (t[0] * a + s[0] * b) * h, p[1] + (t[1] * a + s[1] * b) * h, p[2] + (t[2] * a + s[2] * b) * h);
    out[i * 3] = Math.max(0, 1 - dark);
    out[i * 3 + 1] = Math.max(-1, Math.min(1, bow / 4 / h * 3));
    out[i * 3 + 2] = Math.max(-0.2, Math.min(0.2, seam ? seam(p, i) : 1));
  }
  geometry.setAttribute('aBake', new three.BufferAttribute(out, 3));
  return geometry;
}

// ---------------------------------------------------- 头。坐标：中心在头的正中，半个头高是 1，下巴在 -1
export function headOf(build: Build): {bare: Lump; full: Lump; ear: Lump; eye: V3; eyeSize: V3; brow: [number, number][]; browSize: [number, number]} {
  if (build === 'real') {
    const crown = egg([0, 0.27, -0.13], [0.665, 0.73, 0.8]);
    const [wide, front, back] = [1, 2, 3].map(k => table([[-1.05, 0.28, 0.5, -0.1], [-0.85, 0.37, 0.59, -0.05], [-0.6, 0.465, 0.632, 0.1], [-0.3, 0.54, 0.65, 0.3], [0.05, 0.585, 0.655, 0.45], [0.4, 0.59, 0.64, 0.6], [0.7, 0.54, 0.5, 0.6]], k));
    const jaw: Lump = (x, y, z) => carve(carve(oval(x, z, wide!(y), front!(y), Math.max(0.12, back!(y)), 0.42), y + 0.9 + 0.1 * (0.5 - z), 0.2), 0.62 - y, 0.3);
    const [bridge, under] = [cone([0, 0.2, 0.61], [0, -0.33, 0.668], 0.03, 0.034), cone([0, -0.33, 0.668], [0, -0.43, 0.6], 0.034, 0.04)];
    const [socket, browBone] = [egg([0.25, -0.035, 0.86], [0.21, 0.13, 0.22]), cone([0.07, 0.115, 0.565], [0.38, 0.095, 0.45], 0.055, 0.05)];
    const bare: Lump = (x, y, z) => {
      const a = Math.abs(x);
      let d = merge(crown(x, y, z), jaw(x, y, z), 0.3);
      if (z < 0.1) return d;
      d = merge(d, browBone(a, y, z), 0.12);
      d = carve(d, socket(a, y, z), 0.2);
      d = merge(d, Math.min(bridge(x, y, z), under(x, y, z)), 0.12);
      return d;
    };
    const ear = earOf([0.6, -0.27, -0.09], [0.105, 0.265, 0.165], 0.24);
    return {bare, ear, full: (x, y, z) => merge(bare(x, y, z), ear(Math.abs(x), y, z), 0.045), eye: [0.25, -0.05, 1], eyeSize: [0.045, 0.062, 0.03], brow: [[0.115, 0.16], [0.2, 0.183], [0.31, 0.177], [0.41, 0.137]], browSize: [0.0245, 0.028]};
  }
  const crown = egg([0, 0.14, -0.06], [0.97, 0.86, 0.93]);
  const cheeks = egg([0, -0.27, 0.1], [1.01, 0.74, 0.9]);
  const bare: Lump = (x, y, z) => {
    return carve(merge(crown(x, y, z), cheeks(x, y, z), 0.42), y + 0.99, 0.2);
  };
  const ear = earOf([0.96, -0.33, -0.04], [0.19, 0.3, 0.235], 0.3);
  return {bare, ear, full: (x, y, z) => merge(bare(x, y, z), ear(Math.abs(x), y, z), 0.06), eye: [0.36, -0.01, 1], eyeSize: [0.076, 0.112, 0.052], brow: [[0.2, 0.272], [0.31, 0.305], [0.43, 0.296], [0.54, 0.24]], browSize: [0.047, 0.05]};
}
/** 耳朵：外圈一道卷边，里面凹下去，凹里再鼓一小块 */
function earOf(c: V3, r: V3, lean: number): Lump {
  const [co, si] = [Math.cos(lean), Math.sin(lean)];
  const [shell, bowl, inner, lobe] = [egg([0, 0, 0], r), egg([r[0] * 0.98, r[1] * 0.1, r[2] * 0.12], [r[0] * 0.62, r[1] * 0.68, r[2] * 0.66]), egg([r[0] * 0.3, -r[1] * 0.02, -r[2] * 0.3], [r[0] * 0.5, r[1] * 0.42, r[2] * 0.28]), egg([-r[0] * 0.05, -r[1] * 0.72, r[2] * 0.16], [r[0] * 0.62, r[1] * 0.3, r[2] * 0.42])];
  return (x, y, z) => {
    const [px, py, pz] = [x - c[0], y - c[1], z - c[2]];
    if (px * px + py * py + pz * pz > r[1] * r[1] * 4) return len(px, py, pz) - r[1];
    const [u, w] = [px * 0.93 - pz * -0.36, pz * 0.93 + px * -0.36]; // 往后翘开一点
    const [v, t] = [py * co - w * si, w * co + py * si];
    let d = merge(shell(u, v, t), lobe(u, v, t), r[2] * 0.3);
    d = carve(d, bowl(u, v, t), r[2] * 0.28);
    return merge(d, inner(u, v, t), r[2] * 0.3);
  };
}

/** 从头的正中往某个方向走，走到皮上 */
export const onSkin = (head: Lump, from: V3, dir: V3): V3 => {
  let far = 2.2;
  for (let i = 0; i < 40; i += 1) far -= head(from[0] + dir[0] * far, from[1] + dir[1] * far, from[2] + dir[2] * far) * 0.7;
  return along(from, dir, far);
};
export const slopeAt = (f: Lump, [x, y, z]: V3, e = 0.01): V3 => unit([f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]);

// ---------------------------------------------------- 整个人
/** 照平常体型捏一遍。fine 是捏得多细，1 是给近景的，2 就粗一倍，远处的人用 */
function sculptor(three: typeof THREE, build: Build, fine: number, wears: Outfit) {
  const real = build === 'real', long_ = wears === 'coat', outfit = long_ ? 'jacket' : wears; // 大褂就是下摆放长的夹克
  const s = long_ ? {...SPEC[build], ...LONG[build]} : SPEC[build], [waist0, waist1] = SPEC[build].hem;
  const m = usualMeasure(build);
  const {R, B} = m;
  const b = B / (1 - 1 / s.heads), wide = b;
  const step = (real ? 0.0068 : 0.0085) * b * fine;
  /** 尺寸表的单位换过来 */
  const L = (f: Lump): Lump => (x, y, z) => f(x / wide, y / b, z / wide) * Math.min(b, wide);

  // ------------------------------------------------ 上衣
  // 夹克的下摆是直的，没有罗纹收口；背带裤把衣服扎在里面，腰要细下去，不然裤腰会像裙边一样翘出来
  const torso = outfit === 'jacket' && !long_ ? s.torso.map((row, i) => (i < 3 ? [row[0], ...s.torso[3]!.slice(1).map(v => v * (1 + 0.02 * (3 - i)))] : row))
    : outfit === 'dungarees' && real ? s.torso.map(([y, ...row], i) => [y, ...row.map(v => v * ([1.04, 0.905, 0.855, 0.875, 0.96][i] ?? 1))]) : s.torso;
  const [tx, tf, tb] = [1, 2, 3].map(k => table(torso, k)) as [(y: number) => number, (y: number) => number, (y: number) => number];
  const sleeveR = table(s.sleeve, 1);
  const yoke = cone(...s.yoke);
  const [hem0, hem1, hemX, hemF, hemB] = s.hem;
  const f = s.fold;
  const [S, arm] = [s.shoulder, s.arm];
  const long = s.upper + s.fore;
  const topOf = s.torso[s.torso.length - 1]![0];
  const armpit = S[1] - (real ? 0.05 : 0.07);
  /** 从腋下往外散开的几道，越远越淡：衣服被胳膊牵着才有的褶 */
  const drape = (x: number, y: number, z: number) => {
    const back = z < 0 ? 1.7 : 0;
    let sum = 0;
    for (const side of [1, -1]) {
      const [px, py] = [side * x - S[0] * 0.92, y - armpit];
      const far = len(px, py), fade = (real ? ease(0.01, 0.045, far) * ease(0.115, 0.04, far) : ease(0.035, 0.08, far) * ease(0.17, 0.07, far));
      if (fade <= 0) continue;
      const round = Math.atan2(-px, -py); // 正上方转过一整圈会跳，那边本来也没褶，收掉
      sum += fade * ease(3, 2.1, Math.abs(round)) * Math.sin(round * (real ? 6.4 : 4.6) + side * 0.9 + back + far * 16);
    }
    return sum;
  };
  /** 衣身不带褶的底子 */
  const trunkBase: Lump = (x, y, z) => {
    const d = oval(x, z, tx(y), tf(y), tb(y));
    return y > S[1] - 0.12 ? merge(d, yoke(Math.abs(x), y, z), real ? 0.03 : 0.045) : d;
  };
  const trunkRaw: Lump = (x, y, z) => {
    let d = trunkBase(x, y, z);
    if (d < 0.055) {
      const f = s.fold * skinDeep(d);
      d -= f * (real ? 0.42 : 0.55) * drape(x, y, z);
      // 下摆往上一点，布被罗纹边收紧，鼓出一圈小褶
      const near = ease(hem1 + (real ? 0.032 : 0.04), hem1 + 0.004, y);
      if (near > 0 && outfit !== 'jacket') d -= near * f * 0.55 * hill(Math.atan2(x, z) * (real ? 6.5 : 5) + Math.sin(Math.atan2(x, z) * 3 + 1.2) * 1.3 + y * 34);
    }
    return d;
  };
  const trunkCut: Lump = (x, y, z) => carve(trunkRaw(x, y, z), outfit === 'jacket' ? y - hem0 : y - hem1 + 0.004, real ? 0.007 : 0.01);
  const band: Lump = (x, y, z) => carve(carve(oval(x, z, hemX, hemF, hemB), y - hem0, real ? 0.007 : 0.012), hem1 - y, real ? 0.006 : 0.01);
  /** 沿着胳膊走了几成，绕着胳膊转到哪（0 朝外上，正的往前） */
  const onArm = (x: number, y: number, z: number) => {
    const [px, py, pz] = [x - S[0], y - S[1], z - S[2]];
    const u = px * arm[0] + py * arm[1] + pz * arm[2];
    const out = px * -arm[1] + py * arm[0];
    const ahead = pz - u * arm[2];
    return [u, out, ahead] as const;
  };
  /** 夹克的袖口是翻上去的一截，没有罗纹 */
  const [cuff0, cuff1, cuffR]: Spec['cuff'] = outfit === 'jacket' ? (real ? [0.83, 0.95, 0.0355] : [0.78, 0.98, 0.0625]) : s.cuff;
  const elbowU = s.upper / long;
  const sleeveCut: Lump = (x, y, z) => {
    const [along_, out, ahead] = onArm(x, y, z);
    const u = along_ / long;
    const ring = len(out, ahead * 1.04);
    let d = u < 0 ? len(ring, along_) - sleeveR(0) : ring - sleeveR(u);
    if (d < 0.055 && u > 0.02) {
      const f = s.fold * skinDeep(d);
      const turn = Math.atan2(ahead, out);
      const inner = 0.5 - 0.5 * Math.cos(turn - 2.2); // 肘弯在前内侧，褶子堆在那边
      const bent = Math.exp(-(((u - elbowU) / 0.17) ** 2));
      const low = ease(cuff0 - 0.26, cuff0 - 0.05, u);
      d -= f * (bent * (0.15 + inner * 0.95) * hill(u * (real ? 21 : 13) + Math.sin(turn + 0.7) * 1.5 + 0.7 * Math.sin(turn * 2))
        + low * (0.6 + 0.4 * Math.sin(turn + 2.2)) * hill(u * (real ? 23 : 14) + Math.sin(turn - 1.3) * 1.9 + 0.6 * Math.sin(turn * 2 + 1)));
      const high = ease(0.42, 0.2, u) * ease(0.02, 0.14, u);
      if (high > 0) d -= f * 0.5 * high * Math.sin(turn * 3 + u * 9 + 0.6);
    }
    return carve(d, (cuff0 + 0.012 - u) * long, real ? 0.007 : 0.012);
  };
  const cuffCut: Lump = (x, y, z) => {
    const [u, out, ahead] = onArm(x, y, z);
    return carve(carve(len(out, ahead) - cuffR, u - cuff0 * long, real ? 0.005 : 0.009), cuff1 * long - u, real ? 0.005 : 0.009);
  };
  const [collarY, collarR, collarH, collarT] = s.collar;
  const fromNeck = (x: number, z: number) => len(x, (z - 0.003) * 0.95) - collarR;
  /** 领圈是斜着的一圈：前面低，后面高。离上沿多远，往下是正的 */
  const tilt = (z: number) => 0.27 * z + 0.15 * (Math.sqrt(z * z + collarR * collarR * 0.4) - collarR * 0.63);
  const under = (y: number, z: number) => (collarY - tilt(z) - y) * 0.92;
  const layered = outfit === 'jacket' || outfit === 'cardigan';
  /** 底衫的皮：比外面薄一层 */
  const tee: Lump = (x, y, z) => trunkBase(x, y, z) + (real ? 0.0042 : 0.0062);
  const neckBase = layered ? tee : trunkRaw;
  const collar: Lump = (x, y, z) => {
    const down = under(y, z);
    return carve(carve(carve(neckBase(x, y, z) - collarT, down, collarT * 1.2), collarH - down, collarT * 0.7), fromNeck(x, z), collarT);
  };
  /** 领圈这么薄的边，按格子捏会出锯齿，改成顺着脖子一圈圈铺出来 */
  const collarSkin = (): Skin => {
    const [turns, r1, r2] = [Math.round(120 / fine), collarT * 1.1, collarT * 0.75];
    const bend = (n: number, at: (a: number) => [number, number]) => Array.from({length: n}, (_, i) => at(i / (n - 1) * Math.PI / 2));
    const outline: [number, number][] = [[0, -0.012], [0, -0.004], [0, -0.001],
      ...bend(7, a => [r1 - r1 * Math.cos(a), collarT - r1 + r1 * Math.sin(a)]), [collarH * 0.36, collarT], [collarH * 0.5, collarT], [collarH * 0.64, collarT],
      ...bend(7, a => [collarH - r2 + r2 * Math.sin(a), collarT - r2 + r2 * Math.cos(a)]), [collarH, -0.001], [collarH, -0.006]];
    const wide_ = outline.length, grid: V3[] = [];
    for (let i = 0; i < turns; i += 1) for (const [down, up] of outline) {
      const [sn, cs] = [Math.sin(i / turns * 2 * Math.PI), Math.cos(i / turns * 2 * Math.PI)];
      const at = (r: number): V3 => [sn * r, collarY - down / 0.92 - tilt(cs * r), cs * r];
      let r = collarR * 1.4;
      for (let k = 0; k < 24; k += 1) r = Math.min(collarR * 2.3, r - neckBase(...at(r)) * 0.7); // 肩脊比领圈高的地方会一路滑到肩头去，拦一下
      const p = at(r), q = along(p, slopeAt(neckBase, p, 0.004), up);
      grid.push([q[0] * wide, q[1] * b, q[2] * wide]);
    }
    const get = (i: number, j: number) => grid[((i + turns) % turns) * wide_ + Math.max(0, Math.min(wide_ - 1, j))]!;
    const out: Skin = {position: [], normal: [], faces: []};
    for (let i = 0; i < turns; i += 1) for (let j = 0; j < wide_; j += 1) {
      const [p, e, f_, g, h] = [get(i, j), get(i + 1, j), get(i - 1, j), get(i, j + 1), get(i, j - 1)];
      out.position.push(...p);
      out.normal.push(...unit(cross([g[0] - h[0], g[1] - h[1], g[2] - h[2]], [e[0] - f_[0], e[1] - f_[1], e[2] - f_[2]])));
      if (j === wide_ - 1) continue;
      const [q, r] = [i * wide_ + j, ((i + 1) % turns) * wide_ + j];
      out.faces.push(q, q + 1, r, q + 1, r + 1, r);
    }
    return out;
  };
  const inShirt: Lump = (_, y, z) => under(y, z) - collarH * 0.6; // 衣身在领边底下就断开
  /** 衣身和袖子抹到一起以后的外皮。腋下抹得窄，肩头抹得宽 */
  const coat: Lump = (x, y, z) => {
    const a = Math.abs(x), d = trunkCut(x, y, z);
    return a > 0.03 ? merge(d, sleeveCut(a, y, z), real ? 0.016 + 0.021 * ease(armpit - 0.02, S[1], y) : 0.03 + 0.012 * ease(armpit - 0.02, S[1], y)) : d;
  };
  // ------------------------------------------------ 外套的开口：离衣边多远，往布里是正的
  const T = real ? 0.0026 : 0.0042, bandW = real ? 0.0125 : 0.021;
  const [vLow, vTop, vWide] = [real ? 0.69 : 0.545, collarY - 0.006, collarR * 1.28];
  const topEdge = collarH * (outfit === 'jacket' ? 0.95 : 1.2);
  const gape = (y: number) => outfit === 'jacket' ? mix(real ? 0.04 : 0.042, vWide, Math.min(1, Math.max(0, (y - hem0) / (vTop - hem0)))) : vWide * (y - vLow) / (vTop - vLow);
  const lean = 1 / Math.sqrt(1 + (vWide / (vTop - vLow)) ** 2);
  const openAt = (x: number, y: number) => outfit === 'jacket' ? Math.abs(x) - gape(y) : y > vLow ? (Math.abs(x) - gape(y)) * lean : len(x, y - vLow);
  const edge: Lump = (x, y, z) => { const up = under(y, z) - topEdge; return merge(up, Math.max(openAt(x, y), 0.02 - z), outfit === 'cardigan' ? 0.016 : 0.002); };
  /**
   * 贴在衣服外面的一层（门襟、翻领、背带）：边沿慢慢鼓起来，出了边就沉到衣服底下。
   * 直接切出直角的话，边比捏的格子还细，会出锯齿。e 是离边多远，里面是正的；返回鼓多高，1 是整层厚。
   */
  const soft = real ? 0.0028 : 0.0045;
  const lip = (e: number) => -2.2 + 3.2 * ease(-soft, soft, e);
  /** 开衫的门襟：沿着开口一圈，下面是正中一条 */
  const stripIn: Lump = (x, y, z) => {
    const e = edge(x, y, z) + 0.0008;
    const far = z < 0.02 ? under(y, z) - topEdge : y > vLow ? e : Math.abs(x);
    return Math.min(e, bandW - far, y - hem0);
  };
  const strip: Lump = (x, y, z) => coat(x, y, z) - T * lip(stripIn(x, y, z));
  /** 夹克的翻领：一片折下来的布，前面两个尖 */
  const lapelIn: Lump = (x, y, z) => {
    const u = under(y, z), deep = (real ? 0.03 : 0.046) + (real ? 0.026 : 0.036) * ease(-0.01, collarR * 1.3, z);
    return Math.min(u - topEdge * 0.7, deep - u, z > 0 ? Math.abs(x) - gape(y) + 0.001 : 1);
  };
  const lapel: Lump = (x, y, z) => coat(x, y, z) - T * 1.7 * lip(lapelIn(x, y, z));
  // ------------------------------------------------ 背带裤的上半截：腰、胸前一块、两根带子
  const [bibTop, bibX, waistTop, off] = real ? [0.728, 0.05, 0.622, 0.0052] : [0.585, 0.068, 0.43, 0.0075];
  const over = real ? 0.058 : 0.08; // 带子从肩上哪儿过
  const strapX = (y: number, z: number) => z > 0 ? mix(bibX * 0.82, over, ease(bibTop, S[1], y)) : mix(0.014, over, ease(waistTop, S[1], y));
  const bibEdge = (x: number, y: number) => Math.min(bibTop - y, bibX * (1 + 0.32 * ease(bibTop, waistTop, y)) - Math.abs(x));
  /** 腰、胸前一块、带子、口袋，哪样最高算哪样 */
  const bibHigh: Lump = (x, y, z) => {
    const waist = lip(Math.min(waistTop - y, y - waistTop + (real ? 0.021 : 0.032)));
    const strap = 1.3 * lip(Math.min((real ? 0.009 : 0.0145) - Math.abs(Math.abs(x) - strapX(y, z)), z > 0 ? y - bibTop + (real ? 0.016 : 0.024) : y - waistTop + 0.01));
    if (z <= 0) return Math.max(waist, strap);
    const front = lip(Math.min(bibEdge(x, y), y - waistTop + 0.02));
    const pocket = Math.min(bibX * 0.52 - Math.abs(x), (real ? 0.021 : 0.03) - Math.abs(y - (bibTop + waistTop) / 2 - 0.004));
    return Math.max(waist, strap, front > 0.9 ? 1 + 0.42 * ease(-soft, soft, pocket) : front);
  };
  const bib: Lump = (x, y, z) => {
    const base = trunkBase(x, y, z);
    if (base > 0.03) return base - off;
    return (y > S[1] - 0.06 ? Math.min(base, coat(x, y, z)) : base) - off * bibHigh(x, y, z);
  };
  const trunk = L(trunkCut);
  const top0: Lump = (x, y, z) => {
    const d = coat(x, y, z);
    return layered ? carve(d, edge(x, y, z), T) : carve(d, inShirt(x, y, z), 0.004);
  };
  const banded = outfit === 'sweater' || outfit === 'cardigan';
  const [shirt, hemBand, cuffs, neckBand] = [L(top0), L(band), L((x, y, z) => cuffCut(Math.abs(x), y, z)), L(collar)];
  const [teeAll, lapelAll, bibAll] = [L((x, y, z) => carve(tee(x, y, z), inShirt(x, y, z), 0.004)), L(lapel), L(bib)];
  const top: Lump = (x, y, z) => {
    let d = Math.min(shirt(x, y, z), cuffs(x, y, z));
    if (y < (hem1 + 0.05) * b && banded) d = Math.min(d, hemBand(x, y, z));
    if (layered && z > 0) d = Math.min(d, teeAll(x, y, z));
    if (outfit === 'jacket' && y > (collarY - 0.1) * b) d = Math.min(d, lapelAll(x, y, z));
    return y > (collarY - 0.08) * b ? Math.min(d, neckBand(x, y, z)) : d;
  };

  // ------------------------------------------------ 裤子
  const legR = table(s.leg, 1);
  const legX = table([[s.ankle[1], s.ankle[0]], [s.knee[1], s.knee[0]], [s.hip[1], s.hip[0]]], 1);
  const seat = egg(...s.seat);
  const K = s.knee[1];
  const legCut: Lump = (x, y, z) => {
    const [px, pz] = [x - legX(y), z - (real ? 0.004 * Math.exp(-(((y - K) / 0.05) ** 2)) : 0)];
    let d = len(px, pz * (real ? 0.95 : 0.97)) - legR(y);
    if (d < 0.055) {
      const f = s.fold * skinDeep(d);
      const turn = Math.atan2(pz, px); // 0 在外侧，90 度在正前
      const front = 0.5 + 0.5 * Math.sin(turn);
      if (real) {
        const ankle = ease(0.15, 0.085, y), knee = Math.exp(-(((y - K + 0.012) / 0.05) ** 2));
        d -= f * (ankle * (0.75 + 0.4 * Math.sin(turn - 0.6)) * ease(s.end + 0.008, s.end + 0.03, y) * hill(y * 74 + Math.sin(turn + 0.5) * 1.9 + 0.8 * Math.sin(turn * 2 + 1))
          + knee * (0.75 - 0.5 * front) * hill(y * 58 + Math.sin(turn - 1) * 1.9 + 0.6 * Math.sin(turn * 2))
          + 0.55 * ease(0.42, 0.34, y) * ease(0.17, 0.25, y) * Math.sin(turn * 2 + y * 26 + 1));
        d -= 0.0016 * skinDeep(d) * Math.exp(-(((turn - 1.5) / 0.16) ** 2)) * ease(0.1, 0.16, y); // 烫出来的裤线
      } else {
        const ankle = ease(0.16, 0.1, y);
        d -= f * (ankle * 0.55 * hill(y * 42 + Math.sin(turn + 0.5) * 1.9) + 0.6 * ease(0.12, 0.2, y) * Math.sin(y * 30 + Math.sin(turn - 0.7) * 2.1 + turn));
      }
    }
    return carve(d, y - s.end, real ? 0.005 : 0.009);
  };
  const pants0: Lump = (x, y, z) => {
    const a = Math.abs(x);
    const fork = s.hip[1] - (real ? 0.045 : 0.055); // 裤裆往下两条腿之间留一道缝，太窄了会粘成一片
    let d = legCut(a, y, z);
    if (y < fork + 0.02 && a < 0.04) d = carve(d, a - (real ? 0.0048 : 0.0052) * ease(fork + 0.012, fork - 0.03, y), real ? 0.009 : 0.014);
    if (y > s.hip[1] - 0.12) d = merge(d, seat(x, y, z), 0.04 * ease(s.hip[1] - 0.1, s.hip[1] + 0.01, y) + 1e-4);
    if (y > s.hip[1] - 0.17) { // 裆口往两边散开的几道
      const [px, py] = [a, y - (s.hip[1] - (real ? 0.028 : 0.035))];
      const far = len(px, py);
      d -= f * skinDeep(d) * (real ? 0.3 : 0.5) * ease(0.02, 0.06, far) * ease(real ? 0.11 : 0.13, 0.05, far) * Math.sin(Math.atan2(px, -py) * (real ? 8 : 5) + (z < 0 ? 1.4 : 0) + (x > 0 ? 0.6 : 0) + far * 20);
    }
    if (real && z > 0 && y > 0.44) d -= 0.0014 * ease(-0.0015, 0.0005, x - 0.004) * ease(0.02, 0.0185, x - 0.004) * ease(0.455, 0.47, y); // 门襟
    return d;
  };
  const pants = L(pants0);

  // ------------------------------------------------ 鞋
  const shoe0 = shoeOf(real);
  const [sx, sy, sz] = s.shoe;
  const shod = (f: Lump): Lump => L((x, y, z) => f((x - s.ankle[0]) / sx, y / sy, (z - s.ankle[2]) / sz) * Math.min(sx, sy, sz));
  const [sole, upper, lace] = [shod(shoe0.sole), shod(shoe0.upper), shod(shoe0.lace)];
  const shoes: Lump = (x, y, z) => Math.min(sole(Math.abs(x), y, z), upper(Math.abs(x), y, z));

  // ------------------------------------------------ 手、头
  const {block, index} = mittenOf(real);
  const hand: Lump = (x, y, z) => Math.min(block(x, y, z), index(x, y, z));
  const axes = handFrame(m);
  const hands: Lump = (x, y, z) => { const [a, c, d] = axes.into([Math.abs(x), y, z]); return a * a + c * c + d * d > 4 ? len(a, c, d) * m.hand - 1.4 * m.hand : hand(a, c, d) * m.hand; };
  const head = headOf(build);
  const c = m.skull;
  const neckLow = (s.collar[0] - (real ? 0.05 : 0.07)) * b;
  const neck = cone([0, neckLow, -0.004], [0, c[1] - (real ? 0.45 : 0.6) * R, c[2] - (real ? 0.24 : 0.1) * R], s.neck * wide * 1.04, s.neck * wide * 0.98);
  const cords = real ? cone([0.012 * wide, neckLow + 0.012, 0.024 * wide], [0.03 * wide, c[1] - 0.5 * R, c[2] - 0.32 * R], 0.007 * wide) : undefined;
  const face: Lump = (x, y, z) => {
    let d = head.full((x - c[0]) / R, (y - c[1]) / R, (z - c[2]) / R) * R;
    if (y < c[1] - 0.2 * R) {
      let n = neck(x, y, z);
      if (cords) n = merge(n, cords(Math.abs(x), y, z), 0.012);
      d = merge(d, n, (real ? 0.1 : 0.07) * R);
    }
    return d;
  };
  const lowY = Math.min(s.hem[0], S[1] + arm[1] * long * 1.04 - 0.05) * b;
  const handTop = (S[1] + arm[1] * long * 0.9) * b;
  const all: Lump = (x, y, z) => {
    let d = y > lowY - 0.03 ? top(x, y, z) : 9;
    if (y < (waist1 + 0.06) * b) d = Math.min(d, pants(x, y, z));
    if (outfit === 'dungarees' && y > (s.hem[0] - 0.05) * b) d = Math.min(d, bibAll(x, y, z));
    if (y < 0.2 * b) d = Math.min(d, shoes(x, y, z));
    if (y > (s.collar[0] - 0.05) * b) d = Math.min(d, face(x, y, z));
    return y < handTop ? Math.min(d, hands(x, y, z)) : d;
  };

  // ------------------------------------------------ 捏出来，分骨头，烤暗部
  const reach = real ? 0.012 * b : 0.018 * b;
  const body = () => {
    const ribs = (r: number) => Math.round((2 * Math.PI * r) / (real ? 0.0062 : 0.0088));
    const sleeveSide = L(sleeveCut);
    const spine = (y: number) => share((y - m.waist[1]) / (0.1 * b));
    const armW = s.sleeve[0]![1] * b;
    const [H, KN, E] = [m.hip, m.knee, m.elbow];
    const reachX = (S[0] + arm[0] * long * 1.04 + 0.05) * wide + 0.02;
    const wrist = along(S, arm, (cuff0 + cuff1) / 2 * long), cuffWide = cuffR + (cuff1 - cuff0) * long * 0.62;
    const around = (x: number, z: number) => Math.abs(Math.atan2(x, z));
    const [neckRib, hemRib, cuffRib]: Lump[] = [(x, _, z) => around(x, z) * ribs(collarR), (x, _, z) => around(x, z) * ribs(hemX), (x, y, z) => { const [, out, ahead] = onArm(Math.abs(x), y, z); return Math.abs(Math.atan2(ahead, out)) * ribs(cuffR); }];
    /** 尺寸表的单位换到身上 */
    const scaled = (skin: Skin): Skin => ({...skin, position: skin.position.map((v, i) => v * (i % 3 === 1 ? b : wide))});
    const walk = (n: number, at: (u: number) => V3) => Array.from({length: Math.max(3, Math.round(n / fine)) + 1}, (_, i) => at(i / Math.max(3, Math.round(n / fine))));
    /** 从前面（或后面）正对着压到衣服上 */
    const flat = (on: Lump, x: number, y: number, back = false): V3 => { let z = 0.18; for (let i = 0; i < 30; i += 1) z -= on(x, y, back ? -z : z) * 0.75; return [x, y, back ? -z : z]; };
    /** 绕着脖子转到 turn，往下走 down */
    const atNeck = (turn: number, down: number, most = 3.4): V3 => {
      const at = (r: number): V3 => [Math.sin(turn) * r, collarY - down / 0.92 - tilt(Math.cos(turn) * r), Math.cos(turn) * r];
      let r = collarR * 1.4;
      for (let k = 0; k < 24; k += 1) r = Math.min(collarR * most, r - coat(...at(r)) * 0.7);
      return at(r);
    };
    const trims: ReturnType<typeof sheet>[] = [];
    if (outfit === 'cardigan') {
      // 从 V 字尖沿一边上去，绕过后领，从另一边下来
      const mid = bandW / 2 - 0.0006, reachY = (vTop - vLow) / vWide;
      const sideX = (y: number) => gape(y) + mid / lean;
      const low = vLow - mid / lean * reachY;
      const whole = walk(48, u => { const y = mix(low, vTop, u); return flat(coat, Math.max(0, sideX(y)), y); });
      const over_ = whole.findIndex(p => p[2] < 0.01 || under(p[1], p[2]) < topEdge + mid), up = over_ > 0 ? whole.slice(0, over_) : whole; // 碰到领圈就转弯
      const last = up[up.length - 1]!, from = Math.atan2(last[0], last[2]);
      const behind = walk(44, u => atNeck(mix(from, 2 * Math.PI - from, u), topEdge + mid, 2)).slice(1, -1);
      trims.push(ribbon(coat, [...up, ...behind, ...[...up].reverse().map(([x, y, z]): V3 => [-x, y, z])], bandW / 2, T, {ends: [false, false], rib: real ? 4 : 3, round: 3}));
      const front: Lump = (x, y, z) => Math.min(coat(x, y, z), band(x, y, z)); // 下端压在罗纹边上
      trims.push(ribbon(front, walk(22, u => flat(front, 0, mix(vLow + 0.002, hem0 + 0.003, u))), bandW * 0.55, T * 1.5, {rib: real ? 4 : 3, round: 0}));
    }
    if (outfit === 'jacket') {
      for (const side of [1, -1]) trims.push(ribbon(coat, walk(30, u => { const y = mix(hem0 + 0.0035, collarY - (real ? 0.03 : 0.045), u); return flat(coat, side * (gape(y) + (real ? 0.0045 : 0.007)), y); }), real ? 0.0062 : 0.0095, T * 0.7, {round: 0}));
      const deepAt = (turn: number) => (real ? 0.031 : 0.048) + (real ? 0.03 : 0.04) * ease(0.1, 0.98, Math.cos(turn));
      trims.push(sheet(coat, rounded(0.3, T * 1.4, Math.round(56 / fine)), rounded(real ? 0.04 : 0.06, T * 1.4, Math.round(8 / fine) + 1), (u, v) => {
        let front = 0.8;
        let p: V3 = [0, 0, 0];
        for (let k = 0; k < 5; k += 1) { // 前面的边跟着衣襟的开口走
          const turn = mix(front, 2 * Math.PI - front, u);
          p = atNeck(turn, mix(topEdge * 0.55, deepAt(turn), v));
          const edgeY = atNeck(front, mix(topEdge * 0.55, deepAt(front), v));
          front = Math.asin(Math.min(0.95, Math.max(0.05, (gape(edgeY[1]) - 0.001) / Math.max(0.01, len(edgeY[0], edgeY[2])))));
        }
        return p;
      }, T * 1.4));
    }
    const neckPiece: Piece = {made: collarSkin(), field: neckBand, low: [0, 0, 0], high: [0, 0, 0], step: 0, tag: 1, rib: neckRib};
    const box = (x: number, y0: number, y1: number, z0: number, z1: number) => ({low: [-x * wide, y0 * b, z0 * wide] as V3, high: [x * wide, y1 * b, z1 * wide] as V3});
    const shirtPile = pile([
      {field: shirt, low: [-reachX, lowY, -Math.max(0.125, hemB + 0.02) * wide], high: [reachX, (topOf + 0.05) * b, Math.max(0.13, hemF + 0.02) * wide], step, tag: 0},
      ...(banded ? [{field: hemBand, ...box(hemX + 0.02, hem0 - 0.015, hem1 + 0.015, -hemB - 0.02, hemF + 0.02), step: step * 0.9, tag: 1, rib: hemRib}] : []),
      {field: cuffs, low: [(wrist[0] - cuffWide) * wide, (wrist[1] - cuffWide) * b, (wrist[2] - cuffWide) * wide], high: [(wrist[0] + cuffWide) * wide, (wrist[1] + cuffWide) * b, (wrist[2] + cuffWide) * wide], step: step * 0.62, twice: true, tag: 2, rib: outfit === 'jacket' ? undefined : cuffRib},
      ...(layered ? [] : [neckPiece]),
      ...trims.map(({made, marks}): Piece => ({made: scaled(made), field: shirt, low: [0, 0, 0], high: [0, 0, 0], step: 0, tag: 1, marks: marks.some(Boolean) ? marks : undefined})),
    ]);
    /** 衣身跟着胯、腰、胸走；mine 是归胳膊管的那几成 */
    const onTrunk = (p: V3, weight: number[], mine = 0) => {
      const [low, half, high] = spine(p[1]);
      weight[BONE.hips] = low * (1 - mine);
      weight[BONE.waist] = half * (1 - mine);
      weight[BONE.chest] = high * (1 - mine);
      const swing = long_ ? 0.92 * ease(H[1] + 0.03 * b, H[1] - 0.11 * b, p[1]) : 0; // 大褂的下摆跟着大腿摆
      if (!swing) return;
      const one = ease(-0.07 * wide, 0.07 * wide, p[0]);
      weight[BONE.leg[0] + 1] = weight[BONE.hips]! * swing * one;
      weight[BONE.leg[1] + 1] = weight[BONE.hips]! * swing * (1 - one);
      weight[BONE.hips]! *= 1 - swing;
    };
    let nth = 0;
    const topShape = skinned(three, shirtPile.skin, FACE_BONE.total, (p, weight) => {
      const q = left(p), {tag} = shirtPile.owner[nth++]!;
      const side = p[0] >= 0 ? 0 : 1;
      const a = BONE.arm[side]!;
      const mine = tag ? Number(tag === 2) : ease(0.01 * b, -0.016 * b, sleeveSide(...q) - trunk(...p)) * ease(-1, 0.5, past(q, m.shoulder, arm, armW * 1.05));
      onTrunk(p, weight, mine);
      const [one, two, rest] = share(past(q, m.shoulder, arm, armW * 1.3));
      const [, elbow, below] = share(past(q, E, arm, armW * 1.15));
      weight[BONE.chest]! += one * mine;
      weight[a] = two * mine;
      weight[a + 1] = Math.max(0, rest - elbow - below) * mine;
      weight[a + 2] = elbow * mine;
      weight[a + 3] = below * mine;
    });
    /** 罗纹：第一个数是绕到第几道，第二个数是在不在边上 */
    const ribbing = (shape: THREE.BufferGeometry, {skin: {position}, owner}: ReturnType<typeof pile>) => {
      const uv = new Float32Array(owner.length * 2);
      let [first, last] = [0, owner[0]];
      owner.forEach((one, i) => {
        const {rib, marks} = one;
        if (one !== last) [first, last] = [i, one];
        if (marks) { uv[i * 2] = marks[i - first]!; uv[i * 2 + 1] = 1; }
        if (rib) { uv[i * 2] = rib(position[i * 3]! / wide, position[i * 3 + 1]! / b, position[i * 3 + 2]! / wide); uv[i * 2 + 1] = 1; }
      });
      shape.setAttribute('uv', new three.BufferAttribute(uv, 2));
    };
    ribbing(topShape, shirtPile);
    const nearer = (a: number, b: number) => (Math.abs(a) < Math.abs(b) ? a : b);
    bake(three, topShape, i => shirtPile.owner[i]!.field, all, reach, (p, i) => { // 袖窿的缝线；夹克再加一道沿边的明线
      const [x, y, z] = [Math.abs(p[0]) / wide, p[1] / b, p[2] / wide];
      const {tag} = shirtPile.owner[i]!;
      const hemmed = real ? 0.0062 : 0.0095;
      if (tag) return 1;
      const away = x - s.seamX - (real ? 0.016 : 0.012) * ease(armpit + 0.035, armpit, y) - 0.1 * Math.abs(z) * ease(S[1], S[1] - 0.04, y);
      const hole = away + Math.sign(away) * 8 * Math.max(0, armpit + 0.012 - y); // 到腋下就断掉
      return outfit === 'jacket' && x < 0.09 ? nearer(hole, y - hem0 - hemmed) : hole;
    });
    /** 外套里面的底衫 */
    const underPile = layered && pile([
      {field: teeAll, ...box(vWide + 0.022, outfit === 'jacket' ? waist0 + 0.02 : vLow - 0.02, collarY + 0.02, -0.03, hemF + 0.03), step, tag: 0},
      neckPiece,
    ]);
    const underShape = underPile ? skinned(three, underPile.skin, FACE_BONE.total, (p, weight) => onTrunk(p, weight)) : undefined;
    if (underPile && underShape) { ribbing(underShape, underPile); bake(three, underShape, i => underPile.owner[i]!.field, all, reach); }

    /** 扣子：小圆片，中间凹下去一点 */
    const buttons = (spots: [number, number][], on: Lump, r: number) => {
      const disc = new three.LatheGeometry([[0, 0.32], [0.45, 0.34], [0.62, 0.5], [0.85, 0.52], [1, 0.3], [1, -0.4]].map(([x, y]) => new three.Vector2(x! * r, y! * r)), Math.round(24 / fine));
      return pile(spots.map(([x, y]) => {
        let z = 0.2;
        for (let i = 0; i < 60; i += 1) z -= on(x, y, z) * 0.7;
        const n = slopeAt(on, [x, y, z], 0.003), one = disc.clone().applyQuaternion(new three.Quaternion().setFromUnitVectors(new three.Vector3(0, 1, 0), new three.Vector3(...n))).translate(x, y, z);
        const [position, normal] = [one.getAttribute('position').array, one.getAttribute('normal').array];
        return {made: {position: Array.from(position, (v, i) => v * [wide, b, wide][i % 3]!), normal: [...normal], faces: [...one.getIndex()!.array].reverse()}, field: on, low: [0, 0, 0], high: [0, 0, 0], step: 0, tag: 0} satisfies Piece;
      }));
    };
    const many = real ? 5 : 4, gapY = (vLow - (real ? 0.006 : 0.012) - hem0 - (real ? 0.016 : 0.022)) / (many - 1);
    const trimPile = outfit === 'cardigan' ? buttons(Array.from({length: many}, (_, i) => [0, vLow - (real ? 0.006 : 0.012) - i * gapY]), strip, real ? 0.0062 : 0.0115)
      : outfit === 'dungarees' ? buttons([1, -1].map(side => [side * bibX * 0.82, bibTop - (real ? 0.007 : 0.011)]), bib, real ? 0.0064 : 0.0115) : undefined;
    const trimShape = trimPile && skinned(three, trimPile.skin, FACE_BONE.total, (p, weight) => onTrunk(p, weight));

    const legWeights = (p: V3, weight: number[]) => {
      const q = left(p);
      const l = BONE.leg[p[0] >= 0 ? 0 : 1]!;
      const down: V3 = [0, -1, 0];
      const thick = s.leg[0]![1] * b;
      const [one, two, rest] = share(past(q, H, down, thick * 1.25));
      const mine = ease(-0.012 * b, 0.012 * b, q[0]);
      const [, knee, below] = share(past(q, KN, down, thick * 1.2));
      weight[BONE.hips] = one + (1 - mine) * two;
      weight[l] = two * mine;
      weight[l + 1] = Math.max(0, rest - knee - below);
      weight[l + 2] = knee;
      weight[l + 3] = below;
    };
    const legWide = (s.hip[0] + s.leg[0]![1] + 0.035) * wide;
    const dressed = outfit === 'dungarees';
    const beltTop = dressed ? waistTop - 0.006 : waist1 + (real ? 0.03 : 0.036); // 夹克敞着，看得见裤腰
    const belt: Lump = (x, y, z) => carve(carve(trunkBase(x, y, z) + (dressed ? (real ? 0.006 : 0.035) * ease(waistTop - 0.03, waistTop - (real ? 0.1 : 0.12), y) - 0.0028 : real ? 0.0015 : 0.002), beltTop - y, 0.003), y - waist0 - (dressed ? -0.03 : 0.014), dressed ? 0.02 : 0.004);
    const high = outfit === 'jacket' || dressed;
    const trousers = high ? L((x, y, z) => merge(pants0(x, y, z), belt(x, y, z), dressed ? 0.02 : 0.006)) : pants;
    const bibs: ReturnType<typeof sheet>[] = [];
    if (dressed) {
      const base: Lump = (x, y, z) => (y > S[1] - 0.06 ? Math.min(trunkBase(x, y, z), coat(x, y, z)) : trunkBase(x, y, z));
      const beltHalf = real ? 0.0105 : 0.016, yc = S[1] - 0.03;
      bibs.push(ribbon(base, walk(72, u => { const a = u * 2 * Math.PI, y = waistTop - beltHalf; let r = 0.16; for (let i = 0; i < 24; i += 1) r -= base(Math.sin(a) * r, y, Math.cos(a) * r) * 0.75; return [Math.sin(a) * r, y, Math.cos(a) * r]; }).slice(0, -1), beltHalf, off, {loop: true, round: 0}));
      const wideAt = (y: number) => bibX * (1 + 0.32 * ease(bibTop, waistTop, y));
      const cut = Math.round(16 / fine) + 2;
      bibs.push(sheet(base, rounded(bibX * 2.2, off, cut), rounded(bibTop - waistTop, off, cut), (u, v) => { const y = mix(waistTop - 0.012, bibTop, v); return flat(base, (2 * u - 1) * wideAt(y), y); }, off));
      const [pw, ph, py] = [bibX * 0.52, real ? 0.021 : 0.03, (bibTop + waistTop) / 2 + 0.004];
      bibs.push(sheet(base, rounded(pw * 2, off * 0.5, 6), rounded(ph * 2, off * 0.5, 6), (u, v) => flat(base, (2 * u - 1) * pw, py + (2 * v - 1) * ph), off * 0.5, {lift: off}));
      for (const side of [1, -1]) {
        const over_ = (a: number): V3 => { let r = 0.13; for (let i = 0; i < 30; i += 1) r -= base(over, yc + Math.sin(a) * r, Math.cos(a) * r) * 0.75; return [over, yc + Math.sin(a) * r, Math.cos(a) * r]; };
        const line = [...walk(9, u => { const y = mix(bibTop - (real ? 0.013 : 0.02), yc, u); return flat(base, strapX(y, 1), y); }).slice(0, -1), ...walk(18, u => over_(u * Math.PI)), ...walk(14, u => { const y = mix(yc, waistTop - 0.006, u); return flat(base, strapX(y, -1), y, true); }).slice(1)];
        bibs.push(ribbon(base, line.map(([x, y, z]): V3 => [side * x, y, z]), real ? 0.0085 : 0.0135, off * 1.25, {round: 4}));
      }
    }
    const pantsPile = pile([
      {field: trousers, low: [-legWide, (s.end - 0.03) * b, -0.125 * wide], high: [legWide, ((high ? beltTop : s.hem[1]) + 0.01) * b, 0.125 * wide], step, tag: 0},
      ...bibs.map(({made}): Piece => ({made: scaled(made), field: bibAll, low: [0, 0, 0], high: [0, 0, 0], step: 0, tag: 1})),
    ]);
    let nthLeg = 0;
    const pantsShape = skinned(three, pantsPile.skin, FACE_BONE.total, (p, weight) => {
      const {tag} = pantsPile.owner[nthLeg++]!;
      if (tag || p[1] > (waist1 + 0.004) * b) onTrunk(p, weight); else legWeights(p, weight);
    }, p => [p[1] / b - s.end - (real ? 0.0125 : 0.017), 0]); // 裤脚上的一圈明线
    bake(three, pantsShape, i => pantsPile.owner[i]!.field, all, reach, (p, i) => { // 外侧的缝线
      const [x, y, z] = [Math.abs(p[0]) / wide, p[1] / b, p[2] / wide];
      if (pantsPile.owner[i]!.tag) return z > 0 && bibEdge(x, y) > 0 && y > waistTop + 0.002 ? bibEdge(x, y) - (real ? 0.005 : 0.008) : 1;
      return x > legX(y) ? z + 0.004 : 1;
    });

    const footLow: V3 = [(s.ankle[0] - sx * 1.15) * wide, -0.3 * sy * b, (s.ankle[2] - sz * 1.2) * wide], footHigh: V3 = [(s.ankle[0] + sx * 1.18) * wide, 2.6 * sy * b, (s.ankle[2] + sz * 2.15) * wide];
    const shoePile = pile([
      {field: sole, low: footLow, high: [footHigh[0], 0.6 * sy * b, footHigh[2]], step: step * (real ? 0.6 : 0.8), twice: true, tag: 0},
      {field: upper, low: footLow, high: footHigh, step: step * (real ? 0.62 : 0.8), twice: true, tag: 1},
      {field: lace, low: [(s.ankle[0] - sx * 0.4) * wide, 0.5 * sy * b, (s.ankle[2] - sz * 0.2) * wide], high: [(s.ankle[0] + sx * 0.4) * wide, 2.4 * sy * b, (s.ankle[2] + sz * 1.3) * wide], step: step * (real ? 0.25 : 0.3), twice: true, tag: 2},
    ]);
    const shoesShape = skinned(three, shoePile.skin, FACE_BONE.total, (p, weight) => { weight[BONE.leg[p[0] >= 0 ? 0 : 1]! + 4] = 1; }, p => [p[1] / b / sy, (p[2] / wide - s.ankle[2]) / sz]);
    bake(three, shoesShape, i => { const {field} = shoePile.owner[i]!; return (x, y, z) => field(Math.abs(x), y, z); }, (x, y, z) => Math.min(all(x, y, z), lace(Math.abs(x), y, z)), reach * 0.8,
      (p, i) => (shoePile.owner[i]!.tag === 2 ? 1 : shoe0.line((Math.abs(p[0]) / wide - s.ankle[0]) / sx, p[1] / b / sy, (p[2] / wide - s.ankle[2]) / sz) * sy));

    const handStep = (real ? 0.042 : 0.044) * fine;
    const palmSkin = both(axes.place(sculpt(block, [-0.55, -0.35, -0.4], [0.62, 1.15, 0.5], handStep, true)));
    const handPile = pile([
      {made: palmSkin, field: hands, low: [0, 0, 0], high: [0, 0, 0], step: 0, tag: 0},
      {made: both(axes.place(sculpt(index, [-0.15, 0.2, -0.2], [0.4, 1.15, 0.4], handStep * 0.8, true))), field: hands, low: [0, 0, 0], high: [0, 0, 0], step: 0, tag: 1},
    ]);
    let nail = 0;
    const handsShape = skinned(three, handPile.skin, FACE_BONE.total, (p, weight) => {
      const a = BONE.arm[p[0] >= 0 ? 0 : 1]!;
      const [x, y] = axes.into(left(p));
      if (handPile.owner[nail++]!.tag) { // 食指
        const bent = ease(0.4, 0.6, y);
        weight[BONE.index[p[0] >= 0 ? 0 : 1]!] = bent;
        weight[a + 4] = 1 - bent;
        return;
      }
      const poke = ease(0.2, 0.33, x) * ease(0.15, 0.36, y);
      const curl = ease(0.38, 0.66, y) * (1 - poke);
      const up = ease(0.05, -0.12, y);
      weight[a + 3] = up;
      weight[a + 5] = curl * (1 - up);
      weight[a + 6] = poke * (1 - up);
      weight[a + 4] = Math.max(0, 1 - weight[a + 3]! - weight[a + 5]! - weight[a + 6]!);
    });
    bake(three, handsShape, () => hands, all, reach * 0.9);

    return {top: topShape, under: underShape, trim: trimShape, pants: pantsShape, shoes: shoesShape, hands: handsShape};
  };

  const skull = (kind: Shape['hair'], wearing?: Shape['hat'], glasses?: boolean, long = 1) => {
    const headShape = skinned(three, sculpt(face, [-1.3 * R, neckLow, -1.15 * R], [1.3 * R, c[1] + 1.1 * R, c[2] + 1.2 * R], 0.042 * R * fine, true), FACE_BONE.total, (p, weight) => {
      const up = ease(neckLow + 0.012 * b, c[1] - 0.72 * R, p[1]);
      weight[BONE.head] = up;
      weight[BONE.chest] = 1 - up;
    });

    // ------------------------------------------------ 头发、眼睛、眉毛
    const hair: {shape: THREE.BufferGeometry; field: Lump; sway?: number[]} | undefined = kind in CUTS ? strandsOf(three, kind as Strands, long, head, onSkin, fine, Boolean(wearing)) : hairOf(three, kind, build, head, fine), hat = wearing && hatOf(three, wearing, build);
    if (hair && hat) hat.press(hair.shape);
    const toBody = (geometry: THREE.BufferGeometry) => geometry.scale(R, R, R).translate(...c);
    const hairField: Lump = (x, y, z) => hair ? hair.field((x - c[0]) / R, (y - c[1]) / R, (z - c[2]) / R) * R : 9; // 只管暗部，远的不用准
    const withHair: Lump = (x, y, z) => { const d = Math.min(face(x, y, z), hairField(x, y, z)); return y < (collarY + 0.05) * b ? Math.min(d, top(x, y, z)) : d; };
    bake(three, headShape, () => face, withHair, reach);
    const rigid = (geometry: THREE.BufferGeometry, bone: number) => {
      const n = geometry.getAttribute('position').count;
      const [index, weight] = [new Uint16Array(n * 4), new Float32Array(n * 4)];
      for (let i = 0; i < n * 4; i += 4) { index[i] = bone; weight[i] = 1; }
      geometry.setAttribute('skinIndex', new three.BufferAttribute(index, 4));
      geometry.setAttribute('skinWeight', new three.BufferAttribute(weight, 4));
      return geometry;
    };
    const eyes = [1, -1].map(side => {
      const at = onSkin(head.bare, [side * head.eye[0], head.eye[1], 0], [0, 0, 1]);
      const n = slopeAt(head.bare, at);
      const [x, y] = [unit(cross([0, 1, 0], n)), unit(cross(n, unit(cross([0, 1, 0], n))))];
      const matrix = new three.Matrix4().makeBasis(new three.Vector3(...x), new three.Vector3(...y), new three.Vector3(...n));
      const geometry = new three.SphereGeometry(1, 28, 18).scale(...head.eyeSize).applyMatrix4(matrix).translate(...along(at, n, real ? 0.004 : 0.002));
      return {at: along(c, at, R) as V3, shape: rigid(toBody(geometry), FACE_BONE.eye[side > 0 ? 0 : 1]!)};
    });
    const brows = [1, -1].map(side => {
      const arch = [0, 1].map(k => curve([0, 1, 2, 3], head.brow.map(p => p[k]!)));
      const line = Array.from({length: 9}, (_, i) => onSkin(head.bare, [side * arch[0]!(i * 0.375), arch[1]!(i * 0.375), 0], [0, 0, 1]));
      const [thick] = head.browSize;
      const at = line[4]!;
      const fat = (i: number) => thick * (real ? 0.78 + 0.3 * ease(0, 3, i) - 0.5 * ease(4, 8, i) : 0.96 + 0.1 * ease(0, 3, i) - 0.26 * ease(4.5, 8, i));
      const chain = line.slice(1).map((p, i) => cone(line[i]!, p, fat(i), fat(i + 1)));
      const field: Lump = (x, y, z) => chain.reduce((all, one) => merge(all, one(x, y, z), real ? 0.03 : 0.07), 9);
      const [low, high] = [[0, 1, 2].map(k => Math.min(...line.map(p => p[k]!)) - thick * 1.8), [0, 1, 2].map(k => Math.max(...line.map(p => p[k]!)) + thick * 1.8)] as [V3, V3];
      const skin = sculpt(field, low, high, thick * 0.3 * fine, true);
      const geometry = new three.BufferGeometry();
      geometry.setAttribute('position', new three.Float32BufferAttribute(skin.position, 3));
      geometry.setAttribute('normal', new three.Float32BufferAttribute(skin.normal, 3));
      geometry.setIndex(skin.faces);
      // 顺着眉毛走多远、绕着转到哪，画毛流用
      const uv: number[] = [];
      for (let i = 0; i < skin.position.length; i += 3) uv.push((skin.position[i]! * side - line[0]![0]! * side), (skin.position[i + 1]! - at[1]) * 1.2 + skin.position[i + 2]! * 0.4);
      geometry.setAttribute('uv', new three.Float32BufferAttribute(uv, 2));
      return {at: along(c, at, R) as V3, shape: rigid(toBody(geometry), FACE_BONE.brow[side > 0 ? 0 : 1]!)};
    });
    const hairShape = hair && rigid(toBody(hair.shape), BONE.head);
    if (hairShape) hair.sway?.forEach((w, i) => { hairShape.getAttribute('skinIndex').setY(i, FACE_BONE.mane); hairShape.getAttribute('skinWeight').setXY(i, 1 - w, w); });
    /** 帽子、眼镜没有缝和褶，暗部按敞亮的算 */
    const open = (geometry: THREE.BufferGeometry) => geometry.setAttribute('aBake', new three.BufferAttribute(Float32Array.from({length: geometry.getAttribute('position').count * 3}, (_, i) => (i % 3 === 1 ? 0 : 1)), 3));
    const worn = (geometry?: THREE.BufferGeometry) => geometry && rigid(toBody(open(geometry)), BONE.head);
    return {eyes, brows, head: headShape, hair: hairShape, hat: worn(hat?.shape), glasses: worn(glasses ? glassesOf(three, head, build) : undefined)};
  };
  return {body, skull};
}

/** 捏过的就留着，下一个人直接拿来用。显存归用的人放，这里留的只是数 */
const stock = new Map<string, unknown>();
const once = <T>(key: string, make: () => T): T => {
  if (!stock.has(key)) stock.set(key, make());
  return stock.get(key) as T;
};

/** 这个人的皮：平常体型的推成他的体型 */
function fitted(three: typeof THREE, geometry: THREE.BufferGeometry, {trunk, head, arm, slim, sleeve}: ReturnType<typeof warpOf>, bare = false) {
  const out = new three.BufferGeometry();
  for (const [name, one] of Object.entries(geometry.attributes)) if (name !== 'position' && name !== 'normal') out.setAttribute(name, one); // 分骨头、暗部这些都一样，共用
  out.setIndex(geometry.getIndex());
  const read = (name: string): ArrayLike<number> => geometry.getAttribute(name).array;
  const [position, normal, index, weight] = [read('position'), read('normal'), read('skinIndex'), read('skinWeight')];
  const [at, up] = [new Float32Array(position.length), new Float32Array(position.length)];
  for (let i = 0, j = 0; i < position.length; i += 3, j += 4) {
    let [onArm, onHead] = [0, 0];
    for (let n = 0; n < 4; n += 1) {
      const bone = index[j + n]!;
      if (bone === BONE.head || bone === FACE_BONE.mane || (bone >= BONE.total && bone < BONE.index[0])) onHead += weight[j + n]!;
      else if (bone >= BONE.index[0] || (bone >= BONE.arm[0]! && bone < BONE.leg[0]!)) onArm += weight[j + n]!;
    }
    const p: V3 = [position[i]!, position[i + 1]!, position[i + 2]!], rest = 1 - onArm - onHead;
    const turn = rest > 0 ? slim(p[1]) : p;
    const [a, b, c] = [rest > 0.001 ? trunk(p) : p, onArm > 0.001 ? arm(p, bare ? 1 : sleeve) : p, onHead > 0.001 ? head(p) : p];
    const n: V3 = [0, 0, 0];
    for (let k = 0; k < 3; k += 1) {
      at[i + k] = a[k]! * rest + b[k]! * onArm + c[k]! * onHead;
      n[k] = normal[i + k]! * (rest > 0 ? rest * turn[k]! + 1 - rest : 1);
    }
    up.set(unit(n), i);
  }
  out.setAttribute('position', new three.BufferAttribute(at, 3));
  out.setAttribute('normal', new three.BufferAttribute(up, 3));
  return out;
}

/** 一个人的全部皮。同样的体型、发型直接共用 */
export function figureOf(three: typeof THREE, shape: Shape & {build: Build}, fine = 1) {
  const {build, hair, heads, stout, frame, outfit = 'sweater', hat, glasses, long} = shape;
  const kit = (what: Outfit) => once(`${build} ${fine} ${what}`, () => sculptor(three, build, fine, what));
  const [body, skull] = [once(`${build} ${fine} ${outfit} 身`, kit(outfit).body), once(`${build} ${fine} 头 ${hair} ${hat} ${glasses} ${long}`, () => kit(outfit).skull(hair, hat, glasses, long))];
  return once(JSON.stringify([build, fine, outfit, hair, heads, stout, frame, hat, glasses, long]), () => {
    const warp = warpOf(shape);
    const fit = (one: THREE.BufferGeometry, bare?: boolean) => fitted(three, one, warp, bare);
    const maybe = (one?: THREE.BufferGeometry) => one && fit(one);
    const small = (list: {at: V3; shape: THREE.BufferGeometry}[]) => list.map(one => ({at: warp.head(one.at), shape: fit(one.shape)}));
    return {eyes: small(skull.eyes), brows: small(skull.brows), shapes: {
      ...once(JSON.stringify([build, fine, outfit, heads, stout, frame]), () => ({top: fit(body.top), under: maybe(body.under), trim: maybe(body.trim), pants: fit(body.pants), shoes: fit(body.shoes), hands: fit(body.hands, true)})),
      head: fit(skull.head), hair: maybe(skull.hair), hat: maybe(skull.hat), glasses: maybe(skull.glasses),
    }};
  });
}

/** 整个人并成一张皮，远处的人和影子用它，一个人只画一次。parts 记着每一样从第几个点到第几个点，好各上各的颜色 */
export function wholeOf(three: typeof THREE, shape: Shape & {build: Build}, fine: number) {
  const {build, hair, heads, stout, frame, outfit, hat, glasses, long} = shape;
  return once(JSON.stringify([build, fine, outfit, hair, heads, stout, frame, hat, glasses, long, '整个']), () => {
    const {shapes, eyes, brows} = figureOf(three, shape, fine);
    const {eye, brow} = {eye: eyes.map(one => one.shape), brow: brows.map(one => one.shape)};
    const list = [...Object.entries(shapes).flatMap(([name, one]) => (one ? [[name, one] as const] : [])), ...eye.map(one => ['eye', one] as const), ...brow.map(one => ['brow', one] as const)];
    const many = list.reduce((n, [, one]) => n + one.getAttribute('position').count, 0);
    const [position, normal, bakes, index, weight] = [new Float32Array(many * 3), new Float32Array(many * 3), new Float32Array(many * 3), new Uint16Array(many * 4), new Float32Array(many * 4)];
    const faces: number[] = [], parts: {name: string; from: number; to: number}[] = [];
    let at = 0;
    for (const [name, one] of list) {
      const n = one.getAttribute('position').count, baked = one.getAttribute('aBake');
      position.set(one.getAttribute('position').array, at * 3);
      normal.set(one.getAttribute('normal').array, at * 3);
      if (baked) bakes.set(baked.array, at * 3); else for (let i = 0; i < n; i += 1) bakes.set([1, 0, 1], (at + i) * 3);
      index.set(one.getAttribute('skinIndex').array, at * 4);
      weight.set(one.getAttribute('skinWeight').array, at * 4);
      for (const f of one.getIndex()!.array) faces.push(at + f);
      parts.push({name, from: at, to: at + n});
      at += n;
    }
    return {parts, many, attributes: {position: new three.BufferAttribute(position, 3), normal: new three.BufferAttribute(normal, 3), aBake: new three.BufferAttribute(bakes, 3), skinIndex: new three.BufferAttribute(index, 4), skinWeight: new three.BufferAttribute(weight, 4)}, index: new three.BufferAttribute(new Uint32Array(faces), 1)};
  });
}

// ---------------------------------------------------- 鞋。坐标：脚踝正下方是原点，1 大约是半只脚宽，鞋尖在 z = 2 附近
function shoeOf(real: boolean): {sole: Lump; upper: Lump; lace: Lump; line: Lump} {
  const plan = real ? cone([0, 0, -0.36], [0.05, 0, 1.18], 0.62, 0.78) : cone([0, 0, -0.3], [0.03, 0, 0.72], 0.74, 0.92);
  const top = 0.36; // 鞋底多厚
  const sole: Lump = (x, y, z) => {
    let d = carve(plan(x, 0, z) - (real ? 0.015 : 0.035) + (real ? 0.035 : 0.015) * ease(top * 0.72, top * 0.5, y), top - y, 0.05);
    if (real) d = carve(d, Math.max(Math.abs(z - 0.32) - 0.2, y - 0.15), 0.05); // 跟和掌之间空着
    return carve(d, y, 0.06);
  };
  const toe = real ? egg([0.05, 0.36, 1.12], [0.76, 0.72, 0.84]) : egg([0.03, 0.3, 0.62], [0.9, 0.95, 1.0]);
  const [vamp, heel] = real
    ? [cone([0.03, 0.66, 0.84], [0, 1.5, -0.02], 0.44, 0.54), cone([0, 0.5, -0.36], [0, 1.5, -0.24], 0.54, 0.52)]
    : [cone([0.0, 0.75, 0.3], [0, 1.5, -0.1], 0.6, 0.68), cone([0, 0.5, -0.3], [0, 1.4, -0.2], 0.66, 0.66)];
  const body: Lump = (x, y, z) => {
    let d = merge(merge(toe(x, y, z), vamp(x, y, z), 0.4), heel(x, y, z), 0.3);
    d = carve(d, -0.05 - plan(x, 0, z), 0.08); // 比鞋底收进来一圈
    return d;
  };
  const capZ = real ? 1.36 : 0.98;
  const earAt = (y: number) => (real ? 1.13 - 0.42 * Math.abs(y - 0.62) : 0.72 - 0.3 * Math.abs(y - 0.8)); // 鞋耳的前沿
  const nearer = (a: number, b: number) => (Math.abs(a) < Math.abs(b) ? a : b);
  const upper: Lump = (x, y, z) => {
    let d = body(x, y, z);
    if (d > 0.2) return d;
    const bend = z + 0.22 * x * x;
    d -= 0.02 * ease(capZ - 0.14, capZ + 0.1, bend); // 包头那块皮叠在上面
    const panel = ease(0.09, -0.09, z - earAt(y)) * (real ? ease(0.06, 0.14, Math.abs(x)) : ease(0.09, 0.19, Math.abs(x)));
    d -= 0.032 * panel; // 鞋耳：系鞋带的两片
    d -= 0.013 * hill((z - 0.75) * 15 + x * 1.4) * Math.exp(-(((z - (real ? 1.24 : 0.84)) / 0.08) ** 2)) * ease(0.45, 0.75, y); // 走路折出来的几道
    return carve(d, y - top + 0.13, 0.03); // 埋进鞋底里一截，交界才是一道干净的线
  };
  const laces = (real ? [[1.06, 0.15], [0.9, 0.17], [0.74, 0.19], [0.58, 0.2]] : [[0.66, 0.2], [0.44, 0.24]]).map(([z, w]) => {
    const on = (x: number): V3 => { let y = 2.2; for (let i = 0; i < 60; i += 1) y -= Math.max(0.002, body(x, y, z! - 0.05 * Math.abs(x)) * 0.6); return [x, y + 0.05, z! - 0.05 * Math.abs(x)]; };
    const [a, c, d] = [on(-w!), on(0), on(w!)];
    const r = real ? 0.075 : 0.1;
    const [one, two] = [cone(a, c, r), cone(c, d, r)];
    return (x: number, y: number, zz: number) => merge(one(x, y, zz), two(x, y, zz), 0.02);
  });
  /** 皮子的边：包头一道，鞋耳一道，沿条一道 */
  const line = (x: number, y: number, z: number) => y < top - 0.02 ? y - top * 0.6 : nearer(z + 0.22 * x * x - capZ, Math.abs(x) < 0.12 ? -1 : earAt(y) - z);
  return {sole, upper, line, lace: (x: number, y: number, z: number) => Math.min(...laces.map(one => one(x, y, z)))};
}

// ---------------------------------------------------- 手：四指并成一块、拇指单独一根。坐标：手腕在原点，手指朝 +y，掌心朝 +z，拇指在 +x，全长 1
function mittenOf(real: boolean): {block: Lump; index: Lump} {
  const k = real ? 1 : 1.18;
  const wrist = cone([0, -0.35, 0], [0, 0.1, 0], 0.2 * k, 0.2 * k);
  const back = egg([-0.02, 0.4, 0.0], [0.3 * k, 0.38, 0.2 * k]);
  const ends = egg([-0.085 * k, 0.69, 0.07], [0.2 * k, 0.27, 0.165 * k]);
  const heel = egg([0.14, 0.22, 0.09], [0.15 * k, 0.2, 0.12 * k]);
  const thumb = [cone([0.15, 0.16, 0.1], [0.27 * k, 0.4, 0.17], 0.115 * k, 0.108 * k), cone([0.27 * k, 0.4, 0.17], [0.255 * k, 0.6, 0.2], 0.108 * k, 0.09 * k)] as const;
  const [low, high] = [cone([0.11 * k, 0.42, 0.03], [0.128 * k, 0.66, 0.062], 0.112 * k, 0.1 * k), cone([0.128 * k, 0.66, 0.062], [0.115 * k, 0.84, 0.095], 0.1 * k, 0.088 * k)];
  return {
    block: (x, y, z) => {
      let d = merge(back(x, y, z), ends(x, y, z), 0.14);
      d = merge(d, wrist(x, y, z), 0.16);
      d = merge(d, heel(x, y, z), 0.1);
      return merge(d, merge(thumb[0](x, y, z), thumb[1](x, y, z), 0.03), 0.028);
    },
    index: (x, y, z) => merge(low(x, y, z), high(x, y, z), 0.03),
  };
}
/** 手在身上的坐标系，和 actorbody 的 handAxes 一致 */
function handFrame(m: Measure) {
  const y = m.arm;
  const x = unit([0, 0, 1].map((v, i) => v - y[i]! * y[2]) as V3);
  const c = cross([0, 0, 1], y).map(v => -v) as V3;
  const z = unit(c[0] < 0 ? c : c.map(v => -v) as V3);
  const flipped = dot(cross(x, y), z) < 0;
  return {
    into: (p: V3): V3 => { const d: V3 = [p[0] - m.wrist[0], p[1] - m.wrist[1], p[2] - m.wrist[2]]; return [dot(d, x) / m.hand, dot(d, y) / m.hand, dot(d, z) / m.hand]; },
    place: (skin: Skin): Skin => {
      const turn = (list: number[], size: number, from: V3) => {
        const out: number[] = [];
        for (let i = 0; i < list.length; i += 3) for (let k = 0; k < 3; k += 1) out.push(from[k]! + (x[k]! * list[i]! + y[k]! * list[i + 1]! + z[k]! * list[i + 2]!) * size);
        return out;
      };
      return {position: turn(skin.position, m.hand, m.wrist), normal: turn(skin.normal, 1, [0, 0, 0]), faces: flipped ? skin.faces.map((_, i) => skin.faces[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]!) : skin.faces};
    },
  };
}
