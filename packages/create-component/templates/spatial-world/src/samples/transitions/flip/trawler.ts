/**
 * 一条二十来米的老渔船。船头朝 -z，吃水线在 y = 0，龙骨在 -2.1，一个单位一米。同一条船能是新刷的，也能是在沙地里躺了几十年的。
 *
 *   const boats = createTrawler(stage, {count: 3, paint: hex('#1d4a63'), old: 0});
 *   boats.place(0, at, turn); boats.commit();      objects: boats.meshes      boats.solids 交给 createShadow
 *
 * old 从 0 到 1：漆掉光、铁锈透，窗玻璃没了，缆绳、渔网、轮胎也没了。船壳的样子全在 HULL 这个函数里，长宽改 LONG、BEAM。
 */
import {clamp01, ease, hex, mix, type V3} from '../../../stage/maths';
import {createSolids, type Solids} from '../../../stage/solids';
import {weathered} from '../../../stage/surfaces';
import type {Stage} from '../../../stage/types';
import {createWorkshop, skins} from '../../../stage/workshop';

type Shop = ReturnType<typeof createWorkshop>;
export const LONG = 21, BEAM = 6.1, KEEL = -2.1;
/** 甲板多高：船头翘得高，中间最低 */
const deckAt = (u: number) => 1.15 + 1.9 * clamp01((0.5 - u) / 0.5) ** 2 + 0.45 * clamp01((u - 0.55) / 0.45) ** 2;
const topAt = (u: number) => deckAt(u) + 0.75 + 0.2 * clamp01(1 - u * 4);
/** 船壳。u：船头 0，船尾 1；v：龙骨 0，舷顶 1 */
const HULL = (u: number, v: number, side: number): V3 => {
  const y = mix(KEEL + 0.7 * clamp01((u - 0.8) / 0.2) ** 2 + 0.5 * (1 - u) ** 8, topAt(u), v), over = clamp01(y / 3), under = clamp01((y - KEEL) / (0.35 - KEEL));
  const plan = clamp01(u / 0.46) ** 0.62 * (1 - 0.34 * clamp01((u - 0.72) / 0.28) ** 2);
  const full = mix(1.25, 0.42, ease(0, 0.42, u)) + 0.25 * clamp01((u - 0.7) / 0.3);                                     // 船头是 V 形，中间圆肚子
  const x = (BEAM / 2) * plan * under ** full + 0.95 * over ** 1.5 * (1 - u) ** 5 * clamp01(u * 26);
  return [side * (x + 0.06), y, (u - 0.5) * LONG - (2.1 * clamp01((y - KEEL) / 5.4) ** 1.2 - 1.1) * (1 - u) ** 6 + 0.55 * over * clamp01((u - 0.9) / 0.1)];
};

export function createTrawler(stage: Stage, {count = 1, paint, trim = hex('#d8d2c2'), old = 0}: {count?: number; paint: V3; trim?: V3; old?: number}) {
  const {three} = stage, gone = old > 0.5;
  const sheet = (nu: number, nv: number, at: (u: number, v: number) => V3, flip: boolean) => {
    const spots: number[] = [], faces: number[] = [];
    for (let i = 0; i <= nu; i += 1) for (let j = 0; j <= nv; j += 1) spots.push(...at((i / nu) ** 1.4, j / nv));
    for (let i = 0; i < nu; i += 1) for (let j = 0; j < nv; j += 1) { const k = i * (nv + 1) + j, m = k + nv + 1; faces.push(...(flip ? [k, m, k + 1, k + 1, m, m + 1] : [k, k + 1, m, k + 1, m + 1, m])); }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    return geometry;
  };
  const skin = {color: paint, plate: [2.7, 0.95] as [number, number], wear: mix(0.22, 1, old), rust: mix(0.3, 1, old), rivet: 0.022, water: {paint: hex('#6b2418'), ...(gone ? {at: -6, top: 6.25, high: 0.5} : {top: 0.25, high: 0.5})}};
  const steel = weathered(skin);
  const solids: Solids[] = [-1, 1].map(side => createSolids(stage, {...steel, thin: true, count, geometry: sheet(110, 30, (u, v) => HULL(u, v, side), side < 0)}));
  solids.push(createSolids(stage, {...steel, thin: true, count, geometry: sheet(24, 24, (i, v) => { const p = HULL(1, v, 1), s = i ** (1 / 1.4) * 2 - 1; return [p[0] * s, p[1], p[2] + 0.35 * (1 - s * s)]; }, true)}));

  const [shop, poles, panes] = [5, 5, 2].map(size => createWorkshop(stage, {size})) as [Shop, Shop, Shop], at = (u: number) => (u - 0.5) * LONG;
  const dim = (c: V3): V3 => c.map((v, i) => mix(v, [0.16, 0.085, 0.045][i]!, 0.62 * old)) as V3;
  const [white, buff, band, dark, plank] = [skins.paint(dim(trim)), skins.paint(dim(hex('#a08a66'))), skins.paint(dim(paint)), skins.paint(hex('#22262a')), skins.wood(old > 0.5 ? [0.17, 0.15, 0.125] : [0.2, 0.12, 0.06])];
  const [iron, glass] = [skins.iron(gone ? [0.13, 0.062, 0.032] : undefined), skins.plain(gone ? [0.004, 0.004, 0.004] : [0.012, 0.018, 0.024], gone ? 1 : 0.1)];
  const half = (u: number) => HULL(u, (deckAt(u) - KEEL) / (topAt(u) - KEEL), 1)[0] - 0.05;

  // 甲板、舷顶的木条、船头尖上的包边、舷外一道护木
  shop.loft(Array.from({length: 21}, (_, i) => { const u = mix(0.03, 0.985, i / 20); return {at: [0, deckAt(u) - 0.06, at(u)] as V3, wide: Math.max(0.2, half(u) * 2), tall: 0.12, square: 12}; }), plank);
  for (const side of [-1, 1]) {
    shop.tube(Array.from({length: 26}, (_, i) => { const p = HULL((i / 25) ** 1.4, 1, side); return [p[0], p[1] + 0.03, p[2]] as V3; }), 0.075, white, {bend: 0});
    shop.tube(Array.from({length: 24}, (_, i) => { const p = HULL(mix(0.03, 1, i / 23), 0.72, side); return [p[0] + side * 0.03, p[1], p[2]] as V3; }), 0.07, dark, {bend: 0});
  }
  shop.tube(Array.from({length: 12}, (_, i) => HULL(0, i / 11, 1)).map(([, y, z]) => [0, y, z] as V3), 0.09, dark, {bend: 0});
  shop.box([0.16, 0.34, LONG * 0.76], dark, {at: [0, KEEL - 0.1, 0.6]});                                              // 龙骨

  // 螺旋桨和舵：平时在水下，躺在沙地上时才看得见
  for (let i = 0; i < 4; i += 1) shop.within({at: [0, -1.25, at(1) - 0.2], turn: [0, 0, (i * Math.PI) / 2 + 0.4]}, () => shop.loft([[0.1, 0.16, 0.08], [0.35, 0.4, 0.05], [0.62, 0.34, 0.03], [0.72, 0.08, 0.02]].map(([y, wide, tall]) => ({at: [0, y!, 0] as V3, wide: wide!, tall: tall!, square: 2})), gone ? iron : skins.brass()));
  shop.turned([[0.14, -0.3], [0.14, 0.2], [0.05, 0.34]], iron, {at: [0, -1.25, at(1) - 0.2], up: [0, 0, 1]});
  shop.box([0.09, 1.9, 0.75], dark, {at: [0, -0.95, at(1) + 0.42]});

  // 后面的房子：下层住人，上层驾驶室往前倾，前面一排窗
  const [z, y] = [at(0.7), deckAt(0.7)];
  const house = shop.box([3.5, 2.05, 5.4], white, {at: [0, y + 1, z], round: 0.09});
  shop.box([3.9, 0.1, 5.9], band, {at: [0, y + 2.07, z]});
  for (const side of [house.left, house.right]) shop.panels(side, {columns: 3, rivet: 0.018, every: 0.2});
  for (const side of [-1, 1]) {
    for (const d of [-1.5, 0.1]) { shop.turned([[0.2, -0.04], [0.27, -0.04], [0.27, 0.05], [0.2, 0.05], [0.2, -0.04]], iron, {at: [side * 1.76, y + 1.3, z + d], up: [1, 0, 0]}); panes.turned([[0.21, 0], [0.21, 0.012]], glass, {at: [side * 1.752, y + 1.3, z + d], up: [side, 0, 0]}); }
    shop.box([0.07, 1.7, 0.78], band, {at: [side * 1.77, y + 0.98, z + 1.75], round: 0.05});                         // 门
    shop.tube([[side * 1.84, y + 0.95, z + 1.5], [side * 1.84, y + 1.1, z + 1.5]], 0.025, iron);
  }
  const top = y + 2.12, bridge = z - 0.95;
  shop.loft([[0, 3.05, 2.9, 0], [1.05, 3.1, 3, -0.06], [2, 3.2, 3.15, -0.15]].map(([h, wide, tall, d]) => ({at: [0, top + h!, bridge + d!] as V3, wide: wide!, tall: tall!, square: 18})), white);
  shop.box([3.6, 0.12, 3.7], band, {at: [0, top + 2.06, bridge - 0.22]});
  for (let i = 0; i < 5; i += 1) panes.box([0.46, 0.72, 0.06], glass, {at: [((i + 0.5) / 5 - 0.5) * 2.62, top + 1.33, bridge - 1.6], round: 0.04, turn: [0.09, 0, 0]});
  for (const side of [-1, 1]) for (const d of [-0.95, -0.1, 0.75]) panes.box([0.06, 0.7, 0.66], glass, {at: [side * 1.575, top + 1.33, bridge + d], round: 0.04});
  for (const side of [-1, 1]) if (!gone) shop.add(new three.TorusGeometry(0.27, 0.07, 10, 28).rotateY(Math.PI / 2), skins.paint(hex('#c8481c')), {at: [side * 1.64, top + 0.42, bridge + 1.05]});
  // 烟囱、雷达架、探照灯、天线
  shop.loft([[0, 0.95, 1.2], [1.5, 0.85, 1.05]].map(([h, wide, tall]) => ({at: [0, top + h!, z + 1.75 + h! * 0.1] as V3, wide: wide!, tall: tall!, square: 2.6})), band);
  shop.loft([[1.5, 0.87, 1.07], [1.85, 0.84, 1.03]].map(([h, wide, tall]) => ({at: [0, top + h!, z + 1.75 + h! * 0.1] as V3, wide: wide!, tall: tall!, square: 2.6})), dark);
  poles.turned([[0.07, 0], [0.05, 2.6]], buff, {at: [0, top + 2.1, bridge + 0.5]});
  shop.box([1.5, 0.12, 0.16], white, {at: [0, top + 3.7, bridge + 0.4]});
  shop.turned([[0.13, 0], [0.2, 0.05], [0.2, 0.26], [0.13, 0.3]], iron, {at: [0.9, top + 2.35, bridge - 1.3], up: [0, 0, -1]});
  for (const x of [-1.2, 1.3]) poles.tube([[x, top + 2.1, bridge + 0.9], [x * 1.06, top + 5.2, bridge + 1.15]], [0.018, 0.008], iron);

  // 前桅：吊杆、拉索；桅脚下是绞车和鱼舱盖
  const [mz, my] = [at(0.33), deckAt(0.33)], tip = my + 8.2;
  poles.turned([[0.17, 0], [0.14, 5], [0.08, 8.2]], buff, {at: [0, my, mz]});
  poles.box([1.7, 0.1, 0.12], buff, {at: [0, my + 6.5, mz]});
  poles.tube([[0, my + 1.25, mz + 0.2], [0.25, my + (gone ? 2.2 : 5), mz + 5.4]], [0.11, 0.06], buff);
  if (!gone) poles.tube([[0.25, my + 5, mz + 5.4], [0, tip - 0.5, mz]], 0.016, iron);
  for (const side of [-1, 1]) for (const d of gone ? [0.9] : [-0.9, 0, 0.9]) poles.tube([[side * (half(0.33) + 0.02), my + 0.8, mz + d], [side * 0.1, tip - 0.9, mz]], 0.016, iron);
  if (!gone) for (const [a, b] of [[[0, tip - 0.2, mz], [0, topAt(0) + 0.1, at(0) - 0.8]], [[0, tip - 0.2, mz], [0, top + 4.5, bridge + 0.5]]] as [V3, V3][]) poles.tube([a, b], 0.014, iron);
  shop.box([2.2, 0.42, 2.3], buff, {at: [0, deckAt(0.47) + 0.2, at(0.47)]});
  for (let i = 0; i < 5; i += 1) shop.box([2.35, 0.09, 0.42], plank, {at: [0, deckAt(0.47) + 0.45, at(0.47) + (i - 2) * 0.46]});
  shop.turned([[0.42, -0.85], [0.42, -0.78], [0.2, -0.76], [0.2, 0.76], [0.42, 0.78], [0.42, 0.85]], iron, {at: [0, my + 0.55, mz - 0.95], up: [1, 0, 0]});
  for (const side of [-1, 1]) shop.box([0.12, 0.7, 0.5], dark, {at: [side * 0.98, my + 0.33, mz - 0.95]});
  // 船头：锚机、缆桩、锚
  shop.turned([[0.16, 0], [0.16, 0.5], [0.23, 0.52], [0.23, 0.6]], dark, {at: [0, deckAt(0.12), at(0.12)]});
  for (const side of [-1, 1]) for (const u of [0.2, 0.9]) shop.turned([[0.09, 0], [0.09, 0.45], [0.13, 0.47], [0.13, 0.53]], dark, {at: [side * (half(u) - 0.35), deckAt(u), at(u)]});
  for (const side of [-1, 1]) { const p = HULL(0.085, 0.8, side); shop.tube([[p[0] + side * 0.06, p[1], p[2]], [p[0] + side * 0.1, p[1] - 0.75, p[2]]], 0.05, iron); for (const d of [-0.24, 0.24]) shop.tube([[p[0] + side * 0.1, p[1] - 0.75, p[2]], [p[0] + side * 0.14, p[1] - 0.38, p[2] + d]], [0.08, 0.02], iron); }
  // 船尾：龙门架、网
  const [gz, gy] = [at(0.955), deckAt(0.955)];
  for (const side of [-1, 1]) poles.tube([[side * 1.75, gy, gz], [side * 1.45, gy + 3.1, gz + 0.15]], 0.09, buff);
  poles.tube([[-1.45, gy + 3.1, gz + 0.15], [1.45, gy + 3.1, gz + 0.15]], 0.09, buff);
  if (!gone) {
    shop.turned([[0.5, -1], [0.62, -0.7], [0.55, 0], [0.64, 0.6], [0.5, 1]], skins.cloth(hex('#2c5a4a')), {at: [0, gy + 0.7, gz - 0.9], up: [1, 0, 0]});
    for (const side of [-1, 1]) for (const u of [0.3, 0.44, 0.58, 0.74, 0.88]) { const p = HULL(u, 0.62, side); shop.add(new three.TorusGeometry(0.3, 0.12, 12, 26).rotateY(Math.PI / 2), skins.plain([0.014, 0.014, 0.015], 0.8), {at: [p[0] + side * 0.12, p[1], p[2]]}); shop.tube([[p[0] + side * 0.1, p[1] + 0.3, p[2]], HULL(u, 1, side)], 0.02, plank); }
  }
  const rough = {count, wear: mix(0.25, 1, old), grime: mix(0.2, 0.8, old), dust: mix(0.05, 0.6, old)};
  solids.push(panes.build({count, wear: 0, grime: 0, dust: mix(0, 0.7, old)}), poles.build({...rough, ...(gone ? {surface: weathered({plate: [9, 9], wear: 0.8, rust: 0.9}).surface} : {})}));
  solids.push(shop.build({...rough, surface: weathered({...skin, plate: [1.9, 1], water: undefined}).surface}));
  return {
    solids, meshes: solids.map(one => one.mesh),
    place(i: number, spot: V3, turn: V3) { for (const one of solids) one.place(i, spot, [1, 1, 1], turn); },
    commit() { for (const one of solids) one.commit(); },
    dispose() { for (const one of solids) one.dispose(); },
  };
}
