/**
 * 一条老巷子：两边是两层的木楼，一开间一开间接过去，尽头一座城楼。样子照江南老街：石阶、板门、花格窗、腰檐、小青瓦、马头墙。
 * 同一条巷子两幕各用一次：现在门都关着，从前灯火通明。水里照出来的左右是反的，所以从前那条写 mirror，两边的楼才对得上。
 *
 *   const lane = createLane(stage, {night: true, mirror: true});   // 原点在巷子正中的地面，往 -z 走到头
 *   lane.solids 放进 objects、影子的 casters 和 cover
 *
 * 只要一样就拿那一段：tiles 是铺一片小青瓦，lattice 是花格窗，bay 是一开间的楼，createGateTower 是城楼。
 */
import {hex, mix, seededRandom, type V3} from '../../../stage/maths';
import {createSolids, type Solids} from '../../../stage/solids';
import {faceOf} from '../../../stage/text';
import type {Stage} from '../../../stage/types';
import {createWorkshop, skins, type Put, type Skin, type Workshop} from '../../../stage/workshop';

/** 一开间多宽；墙面离巷子正中多远；从哪儿排到哪儿 */
export const BAY = 3.36, SIDE = 2.75, FIRST = 7.6, BAYS = 15;
/** 灯笼一排一排横拉在街上：第一排在哪，隔多远一排，挂多高 */
export const ROW = {from: 4.3, step: 3.36, high: 4.55, count: 15, across: 7};
type Kind = 'boards' | 'lattice' | 'shop';
const LEFT: Kind[] = ['lattice', 'shop', 'boards', 'lattice', 'shop', 'lattice', 'shop', 'boards', 'lattice', 'shop', 'lattice', 'boards', 'shop', 'lattice', 'shop'];
const RIGHT: Kind[] = ['shop', 'boards', 'lattice', 'shop', 'lattice', 'boards', 'shop', 'lattice', 'shop', 'lattice', 'shop', 'lattice', 'boards', 'shop', 'lattice'];
/** 哪几处立一道马头墙，隔开两家 */
const WALLS = [8, 12];

type P2 = [number, number];
/** 一片小青瓦：一垄凸、一垄凹，一行压着一行。from、to 是檐口和脊的 [高, 离墙多远]，fine 是一垄画几个点 */
export function tiles(three: Stage['three'], wide: number, from: P2, to: P2, {rows = 6, fine = 8, pitch = 0.21, seed = 1, lift = 0} = {}) {
  const random = seededRandom(seed), columns = Math.round(wide / pitch), across = columns * fine, points: number[] = [], index: number[] = [];
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]), up: P2 = [(from[1] - to[1]) / long, (to[0] - from[0]) / long];   // 垂直于坡面朝外的方向：[高, 离墙]
  for (let r = 0; r < rows; r += 1) {
    const loose = Array.from({length: columns + 1}, () => (random() - 0.5) * 0.012);
    for (const end of [0, 1]) for (let i = 0; i <= across; i += 1) {
      const u = i / fine, column = Math.min(columns - 1, Math.floor(u)), c = Math.abs((u - column) * 2 - 1), v = (r + end) / rows;
      const roll = c < 0.52 ? 0.02 + 0.05 * Math.sqrt(1 - (c / 0.52) ** 2) : -0.012 * Math.sin(((c - 0.52) / 0.48) * Math.PI * 0.5);
      const h = roll + (end ? 0 : 0.02 + loose[column]!) + lift * (1 - v) ** 3;
      points.push((i / across - 0.5) * wide, mix(from[0], to[0], v) + up[0] * h, mix(from[1], to[1], v) + up[1] * h);
    }
  }
  const lines = rows * 2, row = across + 1;
  for (let r = 0; r < lines - 1; r += 1) for (let i = 0; i < across; i += 1) { const a = r * row + i; index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row); }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(points, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
/** 花格窗：一圈框，中间照 bars 拼木条，棱角都削过一刀才有一道亮边。正面朝 +z，原点在左下角。bars 每根写 [从, 到]，按窗的宽高算 */
export function lattice(three: Stage['three'], wide: number, high: number, bars: [P2, P2][], {thin = 0.02, deep = 0.03, frame = 0.05} = {}) {
  const points: number[] = [], out: number[] = [], index: number[] = [];
  const bar = (a: P2, b: P2, w: number, d: number) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), x: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], y: P2 = [-x[1], x[0]], cut = w * 0.22;
    // 剖面：后边、侧面、削掉的棱、正面、削掉的棱、侧面
    const shape: [P2, P2, P2][] = [[[-w / 2, 0], [-w / 2, d - cut], [-1, 0]], [[-w / 2, d - cut], [-w / 2 + cut, d], [-0.7, 0.7]], [[-w / 2 + cut, d], [w / 2 - cut, d], [0, 1]], [[w / 2 - cut, d], [w / 2, d - cut], [0.7, 0.7]], [[w / 2, d - cut], [w / 2, 0], [1, 0]]];
    for (const [p, q, n] of shape) {
      const at = points.length / 3;
      for (const [s, z] of [p, q]) for (const e of [a, b]) { points.push(e[0] + y[0] * s, e[1] + y[1] * s, z); out.push(y[0] * n[0], y[1] * n[0], n[1]); }
      index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
    }
  };
  const f = frame / 2;
  bar([0, f], [wide, f], frame, deep + 0.012); bar([0, high - f], [wide, high - f], frame, deep + 0.012);
  bar([f, 0], [f, high], frame, deep + 0.01); bar([wide - f, 0], [wide - f, high], frame, deep + 0.01);
  for (const [a, b] of bars) bar([mix(frame, wide - frame, a[0]), mix(frame, high - frame, a[1])], [mix(frame, wide - frame, b[0]), mix(frame, high - frame, b[1])], thin, deep);
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new three.Float32BufferAttribute(out, 3));
  geometry.setIndex(index);
  return geometry;
}
/** 步步锦：一层套一层的方框，拿短木条撑住 */
const STEPS: [P2, P2][] = [
  ...[0.2, 0.36].flatMap((x, k): [P2, P2][] => { const y = [0.1, 0.24][k]!; return [[[x, y], [x, 1 - y]], [[1 - x, y], [1 - x, 1 - y]], [[x, y], [1 - x, y]], [[x, 1 - y], [1 - x, 1 - y]]]; }),
  ...[0.18, 0.5, 0.82].flatMap((y): [P2, P2][] => [[[0, y], [0.2, y]], [[0.8, y], [1, y]]]), [[0.5, 0], [0.5, 0.1]], [[0.5, 0.9], [0.5, 1]], [[0.5, 0.1], [0.5, 0.24]], [[0.5, 0.76], [0.5, 0.9]],
  [[0.2, 0.4], [0.36, 0.4]], [[0.64, 0.4], [0.8, 0.4]], [[0.2, 0.6], [0.36, 0.6]], [[0.64, 0.6], [0.8, 0.6]],
];
/** 直棂里带一圈回字 */
const GRID: [P2, P2][] = [...[0.25, 0.5, 0.75].map((x): [P2, P2] => [[x, 0], [x, 1]]), ...[0.12, 0.24, 0.42, 0.58, 0.76, 0.88].map((y): [P2, P2] => [[0, y], [1, y]])];

/** 一块方料，十二条棱都削过一刀。只有 44 个三角，一开间几十块才画得起；大块的、要磨损的用 shop.box */
export function block(three: Stage['three'], [w, h, d]: V3, cut = Math.min(0.009, w * 0.2, h * 0.2, d * 0.2)) {
  const points: number[] = [], out: number[] = [], half: V3 = [w / 2, h / 2, d / 2];
  const put = (n: V3, ...list: V3[]) => { const l = Math.hypot(...n), [a, b, c] = list as [V3, V3, V3], u = [0, 1, 2].map(k => b[k]! - a[k]!), v = [0, 1, 2].map(k => c[k]! - a[k]!), face = (u[1]! * v[2]! - u[2]! * v[1]!) * n[0] + (u[2]! * v[0]! - u[0]! * v[2]!) * n[1] + (u[0]! * v[1]! - u[1]! * v[0]!) * n[2]; for (let i = 1; i < list.length - 1; i += 1) for (const p of face > 0 ? [list[0]!, list[i]!, list[i + 1]!] : [list[0]!, list[i + 1]!, list[i]!]) { points.push(...p); out.push(n[0] / l, n[1] / l, n[2] / l); } };
  /** 第 k 个方向上贴着面的那一点，另外两个方向往里收 */
  const at = (k: number, s: V3) => s.map((v, i) => v * (half[i]! - (i === k ? 0 : cut))) as V3;
  for (let k = 0; k < 3; k += 1) for (const s of [-1, 1]) {
    const [i, j] = [(k + 1) % 3, (k + 2) % 3], corner = (a: number, b: number) => { const v: V3 = [0, 0, 0]; v[k] = s; v[i] = a; v[j] = b; return v; }, n: V3 = [0, 0, 0];
    n[k] = s;
    put(n, at(k, corner(-1, -1)), at(k, corner(1, -1)), at(k, corner(1, 1)), at(k, corner(-1, 1)));
    for (const t of [-1, 1]) { const m = [...n] as V3; m[i] = t; put(m, at(k, corner(t, -1)), at(k, corner(t, 1)), at(i, corner(t, 1)), at(i, corner(t, -1))); }
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) put([x, y, z], at(0, [x, y, z]), at(1, [x, y, z]), at(2, [x, y, z]));
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new three.Float32BufferAttribute(out, 3));
  return geometry;
}
type Look = {night: boolean; wood: Skin; dark: Skin; red: Skin; tile: Skin; stone: Skin};
const lookOf = (night: boolean): Look => ({
  night,
  wood: skins.wood(hex(night ? '#5f4029' : '#5a4636')), dark: skins.wood(hex(night ? '#3a2619' : '#43352b')), red: skins.wood(hex(night ? '#6c2a1c' : '#5f3428')),
  tile: skins.plain(hex(night ? '#3b3d40' : '#4a5052'), 0.62), stone: skins.plain(hex(night ? '#6b655c' : '#6f716d'), 0.72),
});

/** 一开间：正面朝 +z，墙面在 z = 0，左右正中是原点 */
function bay(three: Stage['three'], shop: Workshop, kind: Kind, {wood, dark, red, tile, stone, night}: Look) {
  const W = BAY, H = W / 2;
  /** 一块方料，木纹顺着最长的那边 */
  const beam = ([w, h, d]: V3, skin: Skin, put: Put) => shop.within(put, () => h > w && h > d ? shop.add(block(three, [h, w, d]), skin, {turn: [0, 0, Math.PI / 2]}) : d > w && d > h ? shop.add(block(three, [d, h, w]), skin, {turn: [0, Math.PI / 2, 0]}) : shop.add(block(three, [w, h, d]), skin));
  const lathe = (points: P2[], sides: number) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), sides);
  // ---- 台基、柱子、梁
  beam([W, 0.3, 0.6], stone, {at: [0, 0.15, -0.1]});
  beam([1.7, 0.15, 0.36], stone, {at: [0, 0.075, 0.36]});
  shop.add(lathe([[0.17, 0.3], [0.2, 0.34], [0.205, 0.4], [0.19, 0.46], [0.14, 0.5], [0, 0.5]], 26), stone, {at: [-H, 0, 0.05]});
  shop.add(new three.CylinderGeometry(0.105, 0.115, 4.8, 26, 1, true).rotateZ(Math.PI / 2), red, {at: [-H, 2.88, 0.05], turn: [0, 0, Math.PI / 2]});
  beam([W, 0.26, 0.15], red, {at: [0, 2.72, 0.05]});
  beam([W, 0.1, 0.2], dark, {at: [0, 2.92, 0.06]});
  beam([W, 0.12, 0.14], dark, {at: [0, 0.36, 0]});
  beam([W, 0.62, 0.04], wood, {at: [0, 3.25, -0.06]});                                                 // 梁上到楼板之间的那一截板壁
  // 柱头伸出来托住腰檐的牛腿
  const arm: P2[] = [[0, 0], [0.12, 0.05], [0.2, 0.2], [0.32, 0.3], [0.36, 0.42], [0.54, 0.52], [0.62, 0.62], [0.62, 0.72], [0, 0.72]];
  shop.plate(arm, 0.1, red, {at: [-H - 0.05, 2.28, 0.14], turn: [0, -Math.PI / 2, 0]});
  // 横批：门头上一溜小花格
  for (let i = 0; i < 4; i += 1) shop.add(lattice(three, 0.76, 0.34, [[[0.2, 0], [0.2, 1]], [[0.4, 0.3], [0.4, 0.7]], [[0.6, 0.3], [0.6, 0.7]], [[0.8, 0], [0.8, 1]], [[0.2, 0.3], [0.8, 0.3]], [[0.2, 0.7], [0.8, 0.7]], [[0, 0.5], [0.2, 0.5]], [[0.8, 0.5], [1, 0.5]]], {thin: 0.016, deep: 0.026, frame: 0.036}), wood, {at: [-1.55 + i * 0.785, 2.24, 0]});
  beam([W, 0.07, 0.12], dark, {at: [0, 2.2, 0.01]});
  // ---- 楼下：板门、格扇门，或者敞着的铺子
  if (kind === 'boards') for (let i = 0; i < 8; i += 1) {
    beam([0.382, 1.76, 0.045], i % 3 ? wood : dark, {at: [-1.37 + i * 0.392, 1.3, 0.008 * Math.sin(i * 5.1)]});
  }
  if (kind === 'boards') for (const y of [0.72, 1.86]) beam([3.1, 0.06, 0.05], dark, {at: [0, y, 0.04]});
  if (kind === 'lattice') for (let i = 0; i < 4; i += 1) {
    const x = -1.56 + i * 0.784;
    shop.add(lattice(three, 0.77, 1.12, STEPS, {thin: 0.02, deep: 0.03, frame: 0.06}), wood, {at: [x, 1.06, 0]});
    beam([0.77, 0.62, 0.05], wood, {at: [x + 0.385, 0.74, 0.0]});
    beam([0.55, 0.4, 0.03], red, {at: [x + 0.385, 0.74, 0.03]});
  }
  if (kind === 'shop') {
    if (night) {
      beam([2.3, 0.07, 0.62], dark, {at: [-0.35, 1.16, 0.02]});                                  // 柜台
      beam([2.2, 0.74, 0.06], wood, {at: [-0.35, 0.76, 0.2]});
      for (let i = 0; i < 3; i += 1) beam([0.62, 0.5, 0.03], red, {at: [-1.08 + i * 0.73, 0.76, 0.235]});
      for (const [x, r, h] of [[-1.15, 0.12, 0.26], [-0.84, 0.09, 0.18], [0.35, 0.13, 0.22], [0.08, 0.08, 0.3]] as const) shop.add(lathe([[r * 0.7, 0], [r, h * 0.45], [r * 0.86, h * 0.8], [r * 0.5, h * 0.9], [r * 0.56, h], [0, h]], 24), skins.plain(hex(['#3f6b63', '#8a3a22', '#c9b48a', '#2f4a66'][Math.round(r * 97) % 4]!), 0.3), {at: [x, 1.2, 0.02]});
      for (const x of [0.9, 1.52]) beam([0.06, 1.84, 0.1], dark, {at: [x, 1.32, 0]});
    } else {
      for (let i = 0; i < 8; i += 1) beam([0.382, 1.76, 0.045], i % 2 ? wood : dark, {at: [-1.37 + i * 0.392, 1.3, 0.01 * Math.sin(i * 3.7)]});
      beam([3.1, 0.07, 0.06], dark, {at: [0, 1.32, 0.05]});
    }
  }
  // ---- 腰檐：一排椽子托着一条瓦
  const rafters = (count: number, a: V3, b: V3, r: number) => { for (let i = 0; i < count; i += 1) { const x = -H + ((i + 0.5) / count) * W; const long = Math.hypot(b[1] - a[1], b[2] - a[2]); shop.within({at: [x, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], turn: [Math.atan2(a[1] - b[1], b[2] - a[2]), 0, 0]}, () => shop.add(new three.CylinderGeometry(r, r, long, 10).rotateZ(Math.PI / 2), wood, {turn: [0, Math.PI / 2, 0]})); } };
  rafters(12, [0, 3.36, -0.05], [0, 3.05, 0.86], 0.034);
  beam([W, 0.022, 1.0], dark, {at: [0, 3.255, 0.4], turn: [0.328, 0, 0]});
  beam([W, 0.07, 0.03], red, {at: [0, 3.08, 0.885], turn: [0.328, 0, 0]});
  shop.add(tiles(three, W, [3.12, 0.96], [3.46, -0.02], {rows: 6, seed: 3}), tile);
  const ends = (y: number, z: number, r: number, sides: number) => { for (let i = 0; i < 16; i += 1) shop.add(lathe([[r, -0.02], [r, 0.012], [r * 0.93, 0.02], [r * 0.76, 0.02], [r * 0.7, 0.008], [r * 0.4, 0.006], [r * 0.34, 0.018], [0, 0.02]], sides), tile, {at: [-H + (i + 0.5) * 0.21, y, z], up: [0, 0, 1]}); };   // 瓦当
  ends(3.165, 0.975, 0.055, 16);
  beam([W, 0.1, 0.12], tile, {at: [0, 3.5, 0.02]});
  // ---- 楼上：裙板、四扇花格窗、窗台
  beam([W, 0.5, 0.05], wood, {at: [0, 3.78, -0.02]});
  for (let i = 0; i < 4; i += 1) beam([0.62, 0.32, 0.03], red, {at: [-1.17 + i * 0.784, 3.78, 0.015]});
  beam([W, 0.07, 0.17], dark, {at: [0, 4.07, 0.04]});
  for (let i = 0; i < 4; i += 1) shop.add(lattice(three, 0.77, 1.02, i % 3 ? STEPS : GRID, {thin: 0.02, deep: 0.03, frame: 0.055}), wood, {at: [-1.56 + i * 0.784, 4.11, 0]});
  beam([W, 0.24, 0.15], red, {at: [0, 5.26, 0.03]});
  shop.plate(arm.map(([x, y]): P2 => [x * 1.05, y * 0.75]), 0.09, red, {at: [-H - 0.045, 4.86, 0.12], turn: [0, -Math.PI / 2, 0]});
  // ---- 屋檐和屋顶
  rafters(12, [0, 5.78, -0.2], [0, 5.34, 1.02], 0.042);
  beam([W, 0.024, 1.36], dark, {at: [0, 5.625, 0.39], turn: [0.346, 0, 0]});
  beam([W, 0.09, 0.03], red, {at: [0, 5.37, 1.05], turn: [0.346, 0, 0]});
  shop.add(tiles(three, W, [5.42, 1.14], [6.9, -2.6], {rows: 14, fine: 6, seed: 8}), tile);
  ends(5.465, 1.15, 0.058, 14);
  beam([W, 0.2, 0.2], tile, {at: [0, 7.0, -2.62]});
}
/** 马头墙：白粉墙从墙里伸出来，顶上一级一级往下跌，压着瓦 */
function gable(three: Stage['three'], shop: Workshop, {tile, night}: Look) {
  const white = skins.plain(hex(night ? '#b9a98f' : '#a9aaa4'), 0.92);
  for (const [z, long, high] of [[0.42, 1.5, 6.1], [-1.2, 1.9, 7.1], [-3, 1.9, 8.1]] as const) {
    shop.box([0.34, high, long], white, {at: [0, high / 2, z], round: 0.012});
    for (const side of [-1, 1]) shop.within({at: [0, high - 0.02, z], turn: [0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0]}, () => shop.add(tiles(three, Math.round((long + 0.24) / 0.21) * 0.21, [0, 0.32], [0.17, 0], {rows: 2, fine: 6, seed: 5}), tile));
    shop.box([0.12, 0.13, long + 0.3], tile, {at: [0, high + 0.2, z], round: 0.03});
    shop.loft([{at: [0, high + 0.2, z + long / 2 + 0.1], wide: 0.12, tall: 0.13}, {at: [0, high + 0.27, z + long / 2 + 0.3], wide: 0.1, tall: 0.12}, {at: [0, high + 0.42, z + long / 2 + 0.42], wide: 0.06, tall: 0.06}], tile);
  }
}

/** 夜里街上的光，来自头顶一排排的灯笼：把一排当成横着的三团光，最近的三排加起来。零件的 surface 里写 glow += albedo*lanterns(vWorld, n) */
export const LANTERNS_GLSL = /* glsl */ `uniform float uFestive;
vec3 lanterns(vec3 p, vec3 n){
  float near_ = floor((${ROW.from.toFixed(2)} - p.z)/${ROW.step.toFixed(2)} + .5), sum = 0.;
  for (int i = -1; i < 2; i++) for (int k = -1; k < 2; k++) {
    vec3 to = vec3(float(k)*1.35, ${(ROW.high - 0.1).toFixed(2)}, ${ROW.from.toFixed(2)} - (near_ + float(i))*${ROW.step.toFixed(2)}) - p; float d = dot(to, to);
    sum += max(dot(n, to)/sqrt(d)*.75 + .25, 0.)/(d + .5);
  }
  return vec3(1., .47, .19)*sum*uFestive*smoothstep(-70., -40., p.z);
}`;

/** 灯笼有多亮，满街共用一个数 */
export const FESTIVE = {uFestive: {value: 3.6}};
/** 楼的位置：第几开间、哪一边。mirror 是左右对调 */
const spotOf = (i: number, side: number): {at: V3; turn: V3} => ({at: [side * SIDE, 0, FIRST - i * BAY], turn: [0, side < 0 ? Math.PI / 2 : -Math.PI / 2, 0]});

export function createLane(stage: Stage, {night, mirror}: {night: boolean; mirror: boolean}) {
  const {three} = stage, look = lookOf(night), sides = mirror ? [1, -1] : [-1, 1], solids: Solids[] = [];
  const festive = FESTIVE, lit = night ? {declare: LANTERNS_GLSL, uniforms: festive} : {};
  const glow = night ? 'glow += albedo*lanterns(vWorld, n);' : '';
  const keep = <T extends Solids>(one: T) => { one.commit(); solids.push(one); return one; };
  const all = [LEFT, RIGHT].flatMap((kinds, k) => kinds.slice(0, BAYS).map((kind, i) => ({kind, i, side: sides[k]!})));

  // ---- 木楼：三种开间，各拼一件，摆很多份
  for (const kind of ['boards', 'lattice', 'shop'] as const) {
    const shop = createWorkshop(stage, {size: 1.5}), mine = all.filter(one => one.kind === kind);
    bay(three, shop, kind, look);
    // 雨淋日晒：越往下越旧，朝上的瓦上长一层青苔
    const block = shop.build({count: mine.length, wear: night ? 0.35 : 0.6, grime: night ? 0.3 : 0.55, dust: 0, ...lit, surface: /* glsl */ `{
      vec4 stain = noiseOn(vWorld*vec3(.45, .12, .45), n), fleck = noiseOn(vWorld*1.7, n);
      albedo *= (.74 + .5*stain.r)*(.8 + .4*fleck.b);
      ${night ? '' : `float moss = smoothstep(.3, .9, n.y)*smoothstep(.42, .66, stain.g + .25*(fleck.g - .5)); albedo = mix(albedo, vec3(.045, .06, .022)*(.6 + .9*fleck.b), moss*.8);
      rough = mix(rough, rough*.42, smoothstep(.35, .8, n.y));                       // 刚下过雨，朝上的面是湿的
      albedo *= 1. - .35*smoothstep(1.1, .3, vWorld.y);`}
      ${glow}
    }`});
    mine.forEach(({i, side}, k) => { const {at, turn} = spotOf(i, side); block.place(k, at, [1, 1, 1], turn); });
    keep(block);
  }
  const walls = createWorkshop(stage, {size: 3}), posts = WALLS.flatMap(i => sides.map(side => ({i, side})));
  gable(three, walls, look);
  const gables = walls.build({count: posts.length, wear: 0.2, grime: 0.35, dust: 0, ...lit, surface: /* glsl */ `{
    vec4 stain = noiseOn(vWorld*vec3(.7, .07, .7), n), big = noiseOn(vWorld*.4, n);
    float old = smoothstep(.45, .7, stain.g*.7 + big.g*.4)*(1. - smoothstep(.5, .9, abs(n.y)));
    albedo *= mix(vec3(1.), vec3(.42, .42, .38), old)*(.8 + .35*big.r)*(1. - .4*smoothstep(1.3, .1, vWorld.y)); ${glow}
  }`});
  posts.forEach(({i, side}, k) => gables.place(k, [side * (SIDE + 0.12), 0, FIRST - (i - 0.5) * BAY], [1, 1, 1], [0, side < 0 ? Math.PI / 2 : -Math.PI / 2, 0]));
  keep(gables);

  // ---- 窗纸：夜里透着灯，靠下的地方最亮，有几扇映着人影；白天是旧的，黄了、破了
  const panes = all.flatMap(({kind, i, side}) => [
    {i, side, y: 4.62, high: 1.02, big: 1, on: ((i * 7 + (side > 0 ? 3 : 0)) % 5) / 5}, {i, side, y: 2.41, high: 0.34, big: 0, on: 0.5},
    ...(kind === 'lattice' ? [{i, side, y: 1.62, high: 1.12, big: 1, on: 0.4 + ((i * 3) % 4) / 8}] : []),
  ]);
  const paper = keep(createSolids(stage, {
    geometry: new three.PlaneGeometry(1, 1), count: panes.length, color: hex(night ? '#d9b98a' : '#8d8674'), roughness: 0.95, gloss: 0.3, pick: k => [panes[k]!.on, panes[k]!.big, (k * 0.37) % 1, (k * 0.61) % 1], ...lit,
    surface: night ? /* glsl */ `{
      vec2 p = vLocal.xy*vSize.xy; float leaf = floor(p.x/.784 + 2.), fibre = ownNoise(3.).b;
      float lampAt = (vPick.z - .5)*1.6, warm = exp(-dot(vec2(p.x - lampAt, (p.y + .2)*1.3), vec2(p.x - lampAt, (p.y + .2)*1.3))*.55);
      float on = mix(.55, 1., vPick.x);
      // 人影：头和肩膀
      vec2 q = p - vec2(lampAt + .45*sin(uTime*.25 + vPick.w*20.), -.26); float who = min(length(q - vec2(0., .3)) - .105, max(length((q + vec2(0., .28))*vec2(1., .72)) - .3, q.y - .16));
      float shade = vPick.y*step(.55, vPick.w)*smoothstep(.05, -.03, who);
      glow = vec3(1.5, .72, .24)*on*(.35 + .95*warm)*(.86 + .24*fibre)*(1. - .72*shade); albedo *= .5; ${glow}
    }` : /* glsl */ `{
      vec2 p = vLocal.xy*vSize.xy; vec4 g = ownNoise(1.1), f = ownNoise(5.);
      float torn = smoothstep(.62, .66, g.r + .16*f.g + .1*vPick.x);
      albedo = mix(albedo*(.55 + .5*f.b)*mix(vec3(1.), vec3(.6, .5, .38), smoothstep(.4, .8, g.g)), vec3(.012, .013, .014), torn);
    }`,
  }));
  panes.forEach(({i, side, y, high}, k) => { const {at, turn} = spotOf(i, side); paper.place(k, [at[0] + side * 0.012, y, at[2]], [3.14, high, 1], turn); });
  paper.commit();

  // ---- 敞着的铺子：柜台后面一墙货架，灯在上头
  const open = all.filter(one => one.kind === 'shop');
  if (night) {
    const inside = keep(createSolids(stage, {
      geometry: new three.PlaneGeometry(1, 1), count: open.length, color: hex('#6b3d1e'), roughness: 0.7, ...lit,
      surface: /* glsl */ `{
        // 不搭真屋子：照视线往里退一米六，画出后墙的货架
        vec3 into = normalize(vWorld - cameraPosition); vec3 side = normalize(vec3(n.z, 0., -n.x));
        vec2 p = vLocal.xy*vSize.xy + vec2(dot(into, side), into.y)/max(-dot(into, n), .2)*1.6;
        float shelf = (p.y + 1.)/.44, row = floor(shelf), up_ = fract(shelf)*.44; float col = floor((p.x + 9.)*3.1 + row*.37); vec3 r = dice(vec2(col, row + vPick.x*31.));
        vec2 c = vec2((fract((p.x + 9.)*3.1 + row*.37) - .5)/3.1, up_ - .03); float w = .085 + .05*r.x, h = .2 + .13*r.y, y = c.y/h;
        float belly = w*(y < .72 ? sqrt(max(1. - pow(abs(y/.72*1.7 - .9), 2.4)*.55, 0.)) : y < .86 ? .5 : .62);                     // 坛子：肚子、脖子、口
        float jar = smoothstep(.006, 0., max(abs(c.x) - belly, abs(c.y - h*.5) - h*.5))*step(.12, r.z);
        vec3 ware = mix(vec3(.5, .2, .07), r.y > .6 ? vec3(.16, .34, .3) : vec3(.75, .6, .36), r.z);
        float board = smoothstep(.034, .026, up_) + smoothstep(.03, .02, abs(fract((p.x + 9.)/1.05) - .5)*1.05);
        vec3 back = mix(vec3(.16, .07, .028), ware*(.25 + .9*pow(max(1. - pow(abs(c.x + .02)/w, 2.), 0.), .6))*(1. - .5*step(.72, y)*step(y, .76)), jar); back = mix(back, vec3(.3, .14, .05), min(board, 1.));
        float lampAt = smoothstep(2.1, .1, length((p - vec2(.2, .75))*vec2(.8, 1.)));
        glow = back*vec3(1., .66, .34)*(.5 + 3.4*lampAt)*(1. - .3*exp(-up_*20.)); albedo *= 0.; rough = 1.;
      }`,
    }));
    open.forEach(({i, side}, k) => { const {at, turn} = spotOf(i, side); inside.place(k, [at[0] + side * 0.3, 1.32, at[2]], [3.2, 1.9, 1], turn); });
    inside.commit();
  }

  // ---- 招牌：竖着挂在檐下的木牌，黑底金字
  const signs = all.filter(({i}) => i % 2 === 1).map((one, k) => ({...one, word: k % WORDS.length}));
  const uWords = {value: wordsOf(three)};
  const boards = keep(createSolids(stage, {
    geometry: new three.BoxGeometry(1, 1, 1), count: signs.length, color: hex(night ? '#1c0d08' : '#2f2925'), roughness: night ? 0.34 : 0.7, pick: k => [signs[k]!.word, (k * 0.37) % 1, 0, 0],
    uniforms: {uWords, ...(night ? festive : {})}, declare: `uniform sampler2D uWords;${night ? LANTERNS_GLSL : ''}`,
    surface: /* glsl */ `{
      vec2 uv = vec2(.5 + vLocal.x*sign(vOwnN.z), vLocal.y + .5);
      vec2 room = (.5 - abs(vLocal.xy))*vSize.xy; float face = step(.5, abs(normalize(vOwnN).z));
      float ink = face*smoothstep(.35, .6, texture2D(uWords, vec2((vPick.x + uv.x)/${WORDS.length}., uv.y)).r), rim = face*smoothstep(.004, 0., abs(min(room.x, room.y) - .028) - .006);
      vec4 g = ownNoise(3.); float gold = max(ink, rim)*${night ? '1.' : 'smoothstep(.3, .55, g.g + .2)'};
      albedo = mix(albedo*(.7 + .5*g.r), ${night ? 'vec3(.85, .5, .16)' : 'vec3(.34, .27, .15)'}, gold); metal = gold*${night ? '.6' : '.1'}; rough = mix(rough, .4, gold); ${night ? 'glow += albedo*lanterns(vWorld, n)*1.2 + gold*vec3(.32, .16, .04);' : ''}
    }`,
  }));
  signs.forEach(({i, side}, k) => { const {at} = spotOf(i, side); boards.place(k, [side * (SIDE - 0.62), 2.36, at[2] + 1.15], [0.36, 1.06, 0.05], [0, 0, 0]); });
  boards.commit();
  return {solids, casters: solids.filter(one => one !== paper), festive};
}
/** 招牌上的字，两个字一块，竖着排 */
const WORDS = ['茶館', '酒家', '布莊', '藥鋪', '書局', '米行'];
function wordsOf(three: Stage['three']) {
  const canvas = new OffscreenCanvas(WORDS.length * 170, 512), pen = canvas.getContext('2d')!;
  pen.fillStyle = '#fff';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = faceOf('title', undefined, 150);
  WORDS.forEach((word, i) => Array.from(word).forEach((one, k) => pen.fillText(one, (i + 0.5) * 170, 152 + k * 206)));
  const texture = new three.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  texture.anisotropy = 8;
  return texture;
}

/** 尽头的城楼：砖台子开一道拱门，上面两重檐。正面朝 +z，原点在门洞正中的地面 */
export function createGateTower(stage: Stage, {night, at}: {night: boolean; at: V3}) {
  const {three} = stage, look = lookOf(night), {red, dark, wood, tile} = look, shop = createWorkshop(stage, {size: 5});
  const brick = skins.plain(hex(night ? '#5a4a3e' : '#565a5a'), 0.9);
  const arch: P2[] = [...Array.from({length: 25}, (_, k): P2 => { const a = Math.PI - (k / 24) * Math.PI; return [1.7 * Math.cos(a), 2.6 + 1.7 * Math.sin(a)]; }), [1.7, -0.2], [-1.7, -0.2]];
  shop.plate([[-9, 0], [9, 0], [8.6, 7], [-8.6, 7]], 5, brick, {at: [0, 0, -5], holes: [arch], round: 0.03});
  shop.box([17.6, 0.36, 5.4], brick, {at: [0, 7.05, -2.5]});
  for (let i = 0; i < 16; i += 1) shop.box([0.72, 0.6, 0.36], brick, {at: [-8.2 + i * 1.09, 7.5, 0.02]});
  const storey = (y: number, wide: number, deep: number, high: number) => {
    const many = 6;
    for (let i = 0; i <= many; i += 1) shop.turned([[0, 0], [0.17, 0], [0.16, high], [0, high]], red, {at: [(i / many - 0.5) * wide, y, deep / 2], sides: 20});
    for (let i = 0; i < many; i += 1) for (const k of [0, 1]) shop.add(lattice(three, wide / many / 2 - 0.12, high * 0.7, GRID, {thin: 0.05, deep: 0.05, frame: 0.1}), wood, {at: [(i / many - 0.5) * wide + 0.14 + k * (wide / many / 2 - 0.08), y + high * 0.12, deep / 2 - 0.2]});
    shop.box([wide + 0.3, 0.3, 0.3], red, {at: [0, y + high - 0.2, deep / 2]});
    for (let i = 0; i < 19; i += 1) shop.box([0.2, 0.26, 0.7], i % 2 ? dark : wood, {at: [(i / 18 - 0.5) * wide, y + high + 0.08, deep / 2 + 0.3]});
  };
  /** 四面坡的屋顶，檐角往上翘 */
  const roof = (y: number, wide: number, deep: number, high: number, ridge: number) => {
    const grid = new three.PlaneGeometry(2, 2, 200, 60), p = grid.getAttribute('position');
    for (let i = 0; i < p.count; i += 1) {
      const x = p.getX(i) * wide / 2, z = -p.getY(i) * deep / 2, front = Math.abs(z) / (deep / 2), hip = Math.max(0, (Math.abs(x) - ridge) / (wide / 2 - ridge)), t = Math.max(front, hip), corner = (Math.abs(x) / (wide / 2)) ** 7 * (Math.abs(z) / (deep / 2)) ** 4;
      const u = front > hip ? x : z, roll = 0.075 * Math.sqrt(Math.max(0, 1 - (Math.abs(((u / 0.42 + 100) % 1) * 2 - 1) / 0.6) ** 2));
      p.setXYZ(i, x * (1 + 0.05 * corner), y + high * (1 - t) ** 1.5 + 0.95 * corner + roll, z * (1 + 0.05 * corner));
    }
    grid.computeVertexNormals();
    shop.add(grid, tile);
    shop.box([wide * 0.985, 0.12, deep * 0.98], dark, {at: [0, y - 0.09, 0], round: 0.03});
    shop.tube([[-ridge - 0.7, y + high + 0.75, 0], [-ridge - 0.15, y + high + 0.2, 0], [0, y + high + 0.12, 0], [ridge + 0.15, y + high + 0.2, 0], [ridge + 0.7, y + high + 0.75, 0]], [0.08, 0.2, 0.2, 0.2, 0.08], tile);
    for (const sx of [-1, 1]) shop.tube(Array.from({length: 7}, (_, i): V3 => { const t = i / 6, x = mix(ridge, wide / 2, t), corner = (x / (wide / 2)) ** 7 * t ** 4; return [sx * x * (1 + 0.05 * corner), y + high * (1 - t) ** 1.5 + 0.95 * corner + 0.12, (t * deep) / 2 * (1 + 0.05 * corner)]; }), [0.16, 0.14, 0.13, 0.13, 0.13, 0.12, 0.06], tile);
  };
  shop.within({at: [0, 0, -2.6]}, () => {
    storey(7.2, 12, 3.2, 2.7); roof(10.2, 15.4, 6.4, 1.7, 5);
    storey(11.5, 9, 2.3, 2.1); roof(13.8, 12.4, 5.2, 2.7, 3.1);
  });
  shop.box([3.2, 1.15, 0.14], skins.plain(hex(night ? '#173247' : '#2c3438'), 0.4), {at: [0, 13.3, -0.62], turn: [0.14, 0, 0]});
  // 夜里楼上点着灯：檐口一串，格扇里透光
  const tower = shop.build({wear: 0.2, grime: 0.3, dust: 0, surface: /* glsl */ `{
    vec4 stain = noiseOn(vWorld*.14, n), f = noiseOn(vWorld*.9, n); albedo *= (.7 + .5*stain.r)*(.75 + .5*f.b);
    float wall = step(vLocal.y, 7.)*step(.5, abs(normalize(vOwnN).z)); vec2 q = vLocal.xy*vec2(1.9, 4.6); q.x += .5*mod(floor(q.y), 2.); vec2 e = abs(fract(q) - .5);
    albedo *= 1. - .4*wall*max(smoothstep(.46, .49, e.x), smoothstep(.42, .48, e.y))*fadeDetail(q);
    ${night ? 'float up_ = vLocal.y; glow += albedo*vec3(1., .46, .16)*(3.2*exp(-abs(up_ - 8.6)*.7) + 3.*exp(-abs(up_ - 12.6)*.8) + 2.2*exp(-abs(up_ - 1.)*.4) + .5)*(.6 + .4*n.y*-1. + .4*abs(n.z));' : ''}
  }`});
  tower.place(0, at);
  tower.commit();
  const solids: Solids[] = [tower];
  const paper = createSolids(stage, {geometry: new three.PlaneGeometry(1, 1), count: 2, color: hex(night ? '#d9b98a' : '#4c4a44'), roughness: 0.95, surface: night ? 'glow = vec3(1.7, .78, .24)*(.7 + .5*noiseOn(vWorld*.3, n).r); albedo *= .4;' : 'albedo *= .4;'});
  paper.place(0, [at[0], at[1] + 8.5, at[2] - 1.25], [11.8, 2.3, 1]);
  paper.place(1, [at[0], at[1] + 12.5, at[2] - 1.72], [8.8, 1.8, 1]);
  paper.commit();
  solids.push(paper);
  return solids;
}
export type Lane = ReturnType<typeof createLane>;
