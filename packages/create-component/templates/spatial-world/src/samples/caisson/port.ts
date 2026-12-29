/**
 * 人工港的零件：混凝土沉箱、拖船、运输船、浮在水上的钢桥。都是船头或长边朝 -z，水线在 y = 0（沉箱例外，箱底在 y = 0），一个单位一米。
 * 尺寸照公开资料取整：最大的一种沉箱长 61 米、宽 17 米、高 18 米，里头隔成两排二十二格，空着能浮，进了水就坐到海底。
 */
import type * as THREE from 'three';
import {hex, mix, type V3} from '../../stage/maths';
import type {Stage} from '../../stage/types';
import {SUNK_GLSL} from '../../stage/underwater';
import {createWorkshop, skins} from '../../stage/workshop';

export const BOX = {long: 61, wide: 17, high: 18, ledge: 10.6} as const;

type Hull = {length: number; beam: number; draft: number; top(s: number): number; rake?: number; stern?: number; entry?: number};
/** 船壳：s 从船头 0 到船尾 1，一圈圈截面连起来，甲板封平 */
function hull(three: typeof THREE, {length, beam, draft, top, rake = 0, stern = 0.7, entry = 0.3}: Hull) {
  const steps = 44, levels = [-1, -0.92, -0.62, -0.25, 0, 0.35, 0.7, 1], ring = levels.length * 2, spots: number[] = [], faces: number[] = [];
  const half = (s: number) => ((s < entry ? Math.sin((s / entry) * Math.PI / 2) ** 0.75 : s > 0.72 ? mix(1, stern, ((s - 0.72) / 0.28) ** 2) : 1) * beam) / 2;
  for (let i = 0; i <= steps; i += 1) {
    const s = (i / steps) ** 1.25, bow = Math.max(0, 1 - s / 0.22), run = Math.max(0, (s - 0.78) / 0.22), w = Math.max(0.03, half(s));
    const right = levels.map((v): V3 => [w * (v < 0 ? Math.max(0.02, (1 - (-v) ** 2.6)) ** 0.62 : 1 + v * 0.06), v < 0 ? v * draft * (1 - bow * 0.35 - run * 0.55) : v * top(s), -length / 2 + s * length - rake * bow * Math.max(v, 0) + Math.min(v, 0) * bow * -draft * 0.5]);
    for (const p of [...right].reverse()) spots.push(-p[0], p[1], p[2]);
    for (const p of right) spots.push(...p);
  }
  for (let i = 0; i < steps; i += 1) for (let j = 0; j < ring; j += 1) { const a = i * ring + j, b = i * ring + ((j + 1) % ring); faces.push(a, b, a + ring, b, b + ring, a + ring); }
  for (let j = 1; j < ring - 1; j += 1) faces.push(steps * ring, steps * ring + j, steps * ring + j + 1);
  const flat = new three.BufferGeometry();
  flat.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
  flat.setIndex(faces);
  const sharp = flat.toNonIndexed();   // 甲板和船舷之间是硬边，船舷自己是圆的：夹角小的法线并到一起
  sharp.computeVertexNormals();
  const p = sharp.getAttribute('position'), m = sharp.getAttribute('normal'), same = new Map<string, number[]>(), soft = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 1) { const key = [p.getX(i), p.getY(i), p.getZ(i)].map(x => x.toFixed(2)).join(); same.set(key, [...(same.get(key) ?? []), i]); }
  for (const group of same.values()) for (const i of group) {
    const sum = new three.Vector3();
    for (const j of group) if (m.getX(i) * m.getX(j) + m.getY(i) * m.getY(j) + m.getZ(i) * m.getZ(j) > 0.6) sum.add(new three.Vector3().fromBufferAttribute(m as THREE.BufferAttribute, j));
    soft.set(sum.normalize().toArray(), i * 3);
  }
  sharp.setAttribute('normal', new three.BufferAttribute(soft, 3));
  return sharp;
}

/** 泡在水里的那一段：水线上下长着绿苔，刚从水里出来的一截还是湿的 */
const SOAKED = /* glsl */ `{
  vec4 g = noiseOn(vWorld*vec3(.5, .16, .5), n), f = noiseOn(vWorld*1.7, n);
  float high = vWorld.y + (g.g - .5)*1.1, wall = 1. - smoothstep(.6, .85, abs(n.y));
  float wet = 1. - smoothstep(.15, .75, high), weed = smoothstep(-6., -.6, vWorld.y)*(1. - smoothstep(-.1, .45, high))*smoothstep(.32, .62, f.g*.6 + g.b*.4);
  albedo *= 1. - .42*wet*wall; rough = mix(rough, .22, wet*wall*.8);
  albedo = mix(albedo, vec3(.05, .072, .026)*(.5 + f.b), .8*weed*wall);
}`;

export function createPort(stage: Stage, count: {boxes: number; ships: number; spans: number; trucks: number}) {
  const {three} = stage, ends = `${SOAKED} ${SUNK_GLSL}`;
  const dark = skins.paint(hex('#23292c')), grey = skins.paint(hex('#5c676d')), pale = skins.paint(hex('#8b9493')), rope = skins.plain(hex('#4b4336'), 0.9), glass = skins.plain([0.012, 0.016, 0.018], 0.12);
  const shop = createWorkshop(stage, {size: 26});

  // ------------------------------------------------------------ 沉箱：底下两头往里收，外面一圈走道，顶上看进去是一格一格的空舱
  const {long, wide, high, ledge} = BOX, half = long / 2, cement = skins.concrete(hex('#9b968a')), fresh = skins.concrete(hex('#a9a497'));
  const side: [number, number][] = [[-half + 4.6, 0], [half - 4.6, 0], [half, 5.4], [half, ledge], [-half, ledge], [-half, 5.4]];
  shop.plate(side, wide, cement, {turn: [0, Math.PI / 2, 0]});
  const wall = 0.7, up = high - ledge, mid = ledge + up / 2, slim = wide - 2.2;
  for (const x of [-1, 1]) shop.box([wall, up, long - 1.4], cement, {at: [x * (slim / 2 - wall / 2), mid, 0]});
  for (const z of [-1, 1]) shop.box([slim, up, wall], cement, {at: [0, mid, z * (half - 0.7 - wall / 2)]});
  shop.box([0.5, up - 0.6, long - 2], fresh, {at: [0, mid - 0.3, 0]});
  for (let i = 1; i < 11; i += 1) shop.box([slim - 1, up - 0.6, 0.42], fresh, {at: [0, mid - 0.3, -half + (i * long) / 11]});
  for (let i = 0; i <= 11; i += 1) for (const x of [-1, 1]) shop.box([0.62, ledge - 5.6, 0.9], cement, {at: [x * (wide / 2 + 0.18), 5.4 + (ledge - 5.6) / 2, -half + 0.9 + (i * (long - 1.8)) / 11]});   // 外墙的扶壁
  for (const x of [-1, 1]) shop.box([1.5, 0.35, long + 0.6], fresh, {at: [x * (wide / 2 - 0.3), ledge + 0.1, 0]});
  for (const z of [-1, 1]) shop.box([wide + 0.8, 0.35, 1.3], fresh, {at: [0, ledge + 0.1, z * (half - 0.35)]});
  for (const x of [-1, 1]) shop.box([1.3, 0.3, long - 0.6], fresh, {at: [x * (slim / 2 - 0.35), high + 0.1, 0]});
  for (const z of [-1, 1]) shop.box([slim, 0.3, 1.3], fresh, {at: [0, high + 0.1, z * (half - 1.1)]});
  // 顶上的炮位和小屋、系缆桩、栏杆、爬梯
  shop.box([7.4, 0.5, 9.4], fresh, {at: [0, high + 0.3, 0]});
  for (const [w, d, x, z] of [[7.4, 0.3, 0, -4.6], [7.4, 0.3, 0, 4.6], [0.3, 9.4, -3.6, 0], [0.3, 9.4, 3.6, 0]] as const) shop.box([w, 1.2, d], fresh, {at: [x, high + 1.1, z]});
  shop.turned([[1.1, 0], [0.8, 0.5], [0.45, 1.3]], dark, {at: [0, high + 0.5, 0]});
  shop.box([1.1, 0.7, 1.7], grey, {at: [0, high + 2, 0.2]});
  shop.tube([[0, high + 2.1, -0.6], [0, high + 3.7, -3.4]], [0.13, 0.07], dark);
  shop.box([4.2, 2.4, 3.2], pale, {at: [0, high + 1.2, 13]});
  for (const x of [-1.2, 0, 1.2]) shop.box([0.7, 0.6, 0.1], glass, {at: [x, high + 1.6, 11.36]});
  for (const z of [-half + 3, -half + 11, half - 11, half - 3]) for (const x of [-1, 1]) for (const d of [-0.5, 0.5]) shop.turned([[0.26, 0], [0.24, 0.7], [0.36, 0.76], [0.36, 0.92]], dark, {at: [x * (wide / 2 - 0.2), ledge + 0.25, z + d]});
  for (const x of [-1, 1]) {
    for (let i = 0; i <= 20; i += 1) shop.tube([[x * slim / 2, high + 0.2, -half + 1.4 + (i * (long - 2.8)) / 20], [x * slim / 2, high + 1.35, -half + 1.4 + (i * (long - 2.8)) / 20]], 0.035, pale);
    for (const h of [0.75, 1.32]) shop.tube([[x * slim / 2, high + h, -half + 1.4], [x * slim / 2, high + h, half - 1.4]], 0.03, pale);
  }
  for (const h of [0.75, 1.32]) for (const z of [-1, 1]) shop.tube([[-slim / 2, high + h, z * (half - 1.4)], [slim / 2, high + h, z * (half - 1.4)]], 0.03, pale);
  for (let i = 0; i <= 5; i += 1) for (const z of [-1, 1]) shop.tube([[slim * (i / 5 - 0.5), high + 0.2, z * (half - 1.4)], [slim * (i / 5 - 0.5), high + 1.35, z * (half - 1.4)]], 0.035, pale);
  for (const x of [2.6, 3.2]) shop.tube([[x, ledge + 0.2, half + 0.02], [x, high + 0.9, half - 0.72 + 0.06]], 0.045, dark);
  for (let i = 0; i < 20; i += 1) shop.tube([[2.6, ledge + 0.5 + i * 0.37, half - 0.6], [3.2, ledge + 0.5 + i * 0.37, half - 0.6]], 0.03, dark);
  // 进水阀：贴着箱底一排
  for (let i = 0; i < 6; i += 1) for (const x of [-1, 1]) shop.turned([[0.62, 0], [0.62, 0.22], [0.42, 0.24], [0.42, 0.05]], dark, {at: [x * (wide / 2 - 0.02), 4.1, -22 + i * 8.8], up: [x, 0, 0]});
  for (const x of [-4.5, 0, 4.5]) shop.turned([[0.62, 0], [0.62, 0.22], [0.42, 0.24], [0.42, 0.05]], dark, {at: [x, 7.6, half - 0.02], up: [0, 0, 1]});
  const boxes = shop.build({count: count.boxes, wear: 0.25, grime: 0.55, dust: 0, surface: ends});

  // ------------------------------------------------------------ 拖船，27 米：低舷、高烟囱、船舷上一圈碰垫，水下看得见螺旋桨
  const tugs = createWorkshop(stage, {size: 8}), red = skins.paint(hex('#54251d')), buff = skins.paint(hex('#a98a55'));
  tugs.add(hull(three, {length: 27, beam: 7.4, draft: 2.9, top: s => 1.5 + 1.7 * Math.max(0, 1 - s / 0.45) ** 1.4 + 0.3 * Math.max(0, (s - 0.8) / 0.2), rake: 1.2, stern: 0.72, entry: 0.42}), dark);
  tugs.box([4.4, 2.5, 9.6], pale, {at: [0, 3.2, 0.6]});
  tugs.box([3.6, 2.3, 3.6], pale, {at: [0, 5.6, -2]});
  tugs.box([4.4, 0.16, 4.6], grey, {at: [0, 6.86, -2]});
  for (const x of [-1.2, -0.4, 0.4, 1.2]) tugs.box([0.62, 0.8, 0.08], glass, {at: [x, 6, -3.82]});
  for (const x of [-1, 1]) for (const z of [-3, -2, -1]) tugs.box([0.08, 0.8, 0.7], glass, {at: [x * 1.82, 6, z]});
  for (const x of [-1, 1]) for (const z of [-1.8, 0.6, 3]) tugs.turned([[0.24, 0], [0.24, 0.04]], glass, {at: [x * 2.2, 3.5, z], up: [x, 0, 0]});
  tugs.turned([[0.95, 0], [0.85, 4.2]], buff, {at: [0, 4.4, 2.6], turn: [0.06, 0, 0]});
  tugs.turned([[0.9, 0], [0.88, 0.9]], dark, {at: [0, 8, 2.8], turn: [0.06, 0, 0]});
  tugs.tube([[0, 6.9, -1], [0, 12.6, -0.6]], [0.13, 0.05], buff);
  tugs.tube([[-1.3, 10.4, -0.75], [1.3, 10.4, -0.75]], 0.04, buff);
  tugs.turned([[0.4, 0], [0.24, 0.12], [0.24, 0.9], [0.4, 1]], dark, {at: [0, 2, 8.6]});
  for (const x of [-1, 1]) for (let i = 0; i < 7; i += 1) tugs.add(new three.TorusGeometry(0.42, 0.16, 10, 20).rotateY(Math.PI / 2), rope, {at: [x * 3.72, 1, -4 + i * 2.1]});
  tugs.box([0.5, 1.5, 3.4], red, {at: [0, -2, 9.6]});
  tugs.box([0.16, 2.1, 1.1], red, {at: [0, -1.5, 12.6]});
  for (let i = 0; i < 4; i += 1) tugs.box([0.42, 0.95, 0.09], skins.brass(), {at: [Math.cos(i * Math.PI / 2) * 0.62, -1.75 + Math.sin(i * Math.PI / 2) * 0.62, 11.6], turn: [0, 0.5, i * Math.PI / 2 - Math.PI / 2]});
  const tug = tugs.build({count: 1, wear: 0.4, grime: 0.4, dust: 0, surface: `if (vOwn.y < -.05) albedo = mix(albedo, vec3(.085, .022, .015), .9); ${ends}`});

  // ------------------------------------------------------------ 运输船，95 米，远处用
  const ships = createWorkshop(stage, {size: 50});
  ships.add(hull(three, {length: 95, beam: 13.4, draft: 5, top: s => 4.6 + 3 * Math.max(0, 1 - s / 0.2) + 2 * Math.max(0, (s - 0.86) / 0.14), rake: 5, stern: 0.6}), dark);
  ships.box([11.6, 5.4, 15], pale, {at: [0, 7.6, 4]}); ships.box([10.4, 2.6, 10], pale, {at: [0, 11.4, 2.6]}); ships.box([12.4, 2, 4.4], pale, {at: [0, 13.4, -0.4]});
  ships.turned([[1.8, 0], [1.7, 8]], dark, {at: [0, 11, 7]});
  for (const z of [-32, -14, 24, 36]) { ships.tube([[0, 4, z], [0, 21, z]], [0.42, 0.24], buff); ships.box([6, 0.4, 0.4], buff, {at: [0, 17, z]}); for (const x of [-1, 1]) for (const w of [-1, 1]) ships.tube([[x, 6, z + w], [x * 3.4, 16, z + w * 9]], 0.18, buff); ships.box([6.4, 1.2, 9], grey, {at: [0, 5, z + 8]}); }
  const fleet = ships.build({count: count.ships, wear: 0.3, grime: 0.4, dust: 0});

  // ------------------------------------------------------------ 浮桥：一跨 24 米的钢桁架，两头各坐在一只混凝土浮子上
  const bridge = createWorkshop(stage, {size: 10}), steel = skins.paint(hex('#6c7470'));
  bridge.box([4.4, 0.25, 24], skins.wood(hex('#7d6c52')), {at: [0, 2.6, 0]});
  for (const x of [-2.3, 2.3]) {
    bridge.box([0.22, 0.3, 24], steel, {at: [x, 2.4, 0]});
    const arch = Array.from({length: 9}, (_, i): V3 => [x, 2.6 + 2.5 * Math.sin((i / 8) * Math.PI) ** 0.7, -12 + i * 3]);
    bridge.tube(arch, 0.16, steel, {bend: 0});
    for (let i = 1; i < 8; i += 1) { bridge.tube([[x, 2.5, -12 + i * 3], arch[i]!], 0.1, steel); bridge.tube([[x, 2.5, -12 + i * 3], arch[i < 4 ? i + 1 : i - 1]!], 0.08, steel); }
  }
  bridge.loft([[-5.6, 0.4, 0.8], [-4, 2.6, 2.4], [0, 3.2, 2.6], [4, 2.6, 2.4], [5.6, 0.4, 0.8]].map(([x, w, h]) => ({at: [x!, 0.35, 12] as V3, wide: w!, tall: h!, square: 4})), skins.concrete(hex('#8f8b80')));
  const spans = bridge.build({count: count.spans, wear: 0.4, grime: 0.4, dust: 0});
  const cars = createWorkshop(stage, {size: 3}), olive = skins.paint(hex('#4a4a33'));
  cars.box([2.2, 1.7, 4.2], skins.cloth(hex('#6a6347')), {at: [0, 2.1, 0.9]}); cars.box([2.1, 1.2, 1.2], olive, {at: [0, 1.7, -1.8]}); cars.box([1.7, 0.8, 1.3], olive, {at: [0, 1.2, -2.9]}); cars.box([2, 0.3, 6.6], olive, {at: [0, 0.9, 0]});
  for (const x of [-0.95, 0.95]) for (const z of [-2.6, 1, 2.2]) cars.turned([[0.46, -0.16], [0.46, 0.16]], dark, {at: [x, 0.46, z], up: [1, 0, 0]});
  const trucks = cars.build({count: count.trucks, wear: 0.2, grime: 0.4});
  return {boxes, tug, fleet, spans, trucks, all: [boxes, tug, fleet, spans, trucks]};
}
