/**
 * 拼东西：屋子、墙、窗、家具、机器、仪表，一块一行。每一块带自己的颜色和材质，并成一件一次画完；灯、影子、反射照常。
 *
 *   const shop = createWorkshop(stage, {size: 3});                    // 整台东西大约多大。花纹、磨损、倒角、铆钉的大小都跟着它
 *   const green = skins.paint(hex('#2f4a3c'));
 *   const bed = shop.box([2, .4, 1], green, {at: [0, .2, 0]});         // 圆角盒，at 是正中
 *   const drum = shop.turned([[.3, 0], [.3, .6], [.2, .7]], green, {at: [0, .4, 0]});   // 车件：[半径, 高] 从下往上，转一圈，自动封口、倒角
 *   shop.turned([[.24, 0], [.3, 0], [.3, .6], [.24, .6], [.24, 0]], green, {open: [-.8, .8], section: skins.paint(hex('#8e2a1c'))});   // 空心的筒，正面剖开看里面，断面刷红
 *   shop.tube([[0, 1, 0], [.8, 1, 0], [.8, .4, 0]], .04, skins.copper(), {bend: .12});  // 管子。bend 是弯头多大，不写就顺着点弯过去；粗细写成 [.05, .02] 是一头粗一头细
 *   shop.loft([{at: [0, 0, 0], wide: .4, tall: .3}, {at: [1, 0, 0], wide: .1, tall: .1}], green);   // 放样：几个截面连成壳
 *   shop.plate(outline, .06, skins.iron(), {holes: [circle(.1)]});    // 一块板按轮廓切出来：支架、齿轮、连杆。轮廓画在 xy 上，厚度朝 z
 *   const body = shop.build();                                        // 到这里是一件；接着拼的是下一件
 *
 * 搭屋子也是它，一张会议桌和八把椅子这么写：
 *   shop.box([2.4, .1, 3.6], skins.wood(), {at: [0, .8, 0]});  …  shop.build();         // 地板、墙、桌子不动，拼成一件
 *   shop.box([.5, .06, .46], skins.wood(), {at: [0, .47, 0]});  …                       // 椅子只拼一把
 *   const chairs = shop.build({count: 8}); seats.forEach(([at, turn], i) => chairs.place(i, at, [1, 1, 1], [0, turn, 0])); chairs.commit();
 *
 * 桌上的杯子、纸另拼一件，size 照它们自己写小；和屋子拼在一起，花纹和油泥是照屋子那么大算的，会糊在上面。
 *
 * 会动的分开拼，build 还的就是 createSolids 那一组，照样 place、commit。转轴放在原点上拼，摆的时候才好转：
 *   shop.turned(…); const wheel = shop.build();
 *   wheel.place(0, [0, 1.4, .5], [1, 1, 1], [0, 0, t*6]); wheel.commit();   // 每帧，只由 t 决定
 *
 * 先立外形，再补细节。近看像不像真的，靠的是后面这几行：
 *   shop.bolts(bed.front);                          // 沿着一个面的四周拧一圈螺栓；rivets 是铆钉，用法一样
 *   shop.panels(bed.top, {columns: 4, rivet: .02}); // 一个面分成几块板：开板缝，每块四周一圈铆钉
 *   shop.rivets(drum.hoop(.5));                     // 绕车件一圈，.5 是高度；drum.disc(.25) 是顶面上半径 .25 的一圈，法兰的螺栓就用它
 *   shop.seam(drum.line(0, .1, .5));                // 一条板缝，竖着从 .1 到 .5，角度 0 朝前
 *   shop.rivets({at: [[0, 1, 0], [1, 1, 0]], out: [0, 0, 1]});   // 自己写一条线，out 是朝外的方向
 *   shop.build({wear: .5, grime: .5, dust: .2});    // 棱角磨得露底、缝里的油泥、朝上的面落灰。0 是全新，写着的是默认值
 *
 * 摆放：at 挪到哪；up 让零件的上方（车件的转轴）朝哪，横过来的圆筒写 [1, 0, 0]；turn 是绕三个轴转多少。
 * 一组零件一起挪、一起放大、左右各来一份，用 within({at, up, turn, size}, () => {…})，里面拿到的面和圈在里面用。
 * 材质 skins 里有漆、铸铁、钢、黄铜、紫铜、木头、混凝土、布和不带花纹的 plain，都能改：{...skins.iron(), rough: .3}。
 * 任何 Three 几何体也能并进来：shop.add(geometry, skin, {at})，只是没有棱角磨损。整件还要加花纹，build 里照 createSolids 写 surface。
 */
import type * as THREE from 'three';
import {mix, seededRandom, type V3} from './maths';
import {createSolids, type Matter} from './solids';
import {cross, dot, unit} from './sculpt';
import {wood, woven} from './surfaces';
import type {Stage} from './types';

type P2 = [number, number];
const PLAIN = 0, CAST = 1, CUT = 2, COAT = 3, WOOD = 4, POURED = 5, CLOTH = 6;
/** 一块料：颜色、多粗糙、是不是金属，表面怎么做出来的 */
export type Skin = {color: V3; rough: number; metal?: boolean; kind: number; /** 同一种料每块深浅也差一点，不写就随机 */ tone?: number};
export const skins = {
  /** 刷了漆的铁，磨掉的地方露铁 */
  paint: (color: V3 = [0.03, 0.075, 0.055]): Skin => ({color, rough: 0.36, kind: COAT}),
  /** 铸铁，砂模里出来的，有细麻点 */
  iron: (color: V3 = [0.075, 0.072, 0.068]): Skin => ({color, rough: 0.6, metal: true, kind: CAST}),
  /** 车过、磨过的钢，看得见一圈圈刀纹 */
  steel: (color: V3 = [0.4, 0.39, 0.37]): Skin => ({color, rough: 0.34, metal: true, kind: CUT}),
  brass: (color: V3 = [0.68, 0.43, 0.15]): Skin => ({color, rough: 0.28, metal: true, kind: CUT}),
  copper: (color: V3 = [0.66, 0.27, 0.14]): Skin => ({color, rough: 0.3, metal: true, kind: CUT}),
  /** 木头，纹路顺着最长的那边 */
  wood: (color: V3 = [0.2, 0.095, 0.04]): Skin => ({color, rough: 0.55, kind: WOOD}),
  /** 混凝土，一条条模板印子顺着最长的那边，有板缝、气孔、往下淌的水渍 */
  concrete: (color: V3 = [0.23, 0.22, 0.2]): Skin => ({color, rough: 0.9, kind: POURED}),
  /** 布：窗帘、椅面、桌布、帐篷 */
  cloth: (color: V3 = [0.16, 0.05, 0.04]): Skin => ({color, rough: 0.95, kind: CLOTH}),
  /** 不带花纹：橡胶、表盘、白墙 */
  plain: (color: V3, rough = 0.7): Skin => ({color, rough, kind: PLAIN}),
};

/** 摆在哪。up 和 turn 写一个就行 */
export type Put = {at?: V3; up?: V3; turn?: V3};
/** 一条线：上面排铆钉、开板缝。out 是朝外的方向，每个点一个，或者共用一个。facing（附近一点的朝向）和 room（离边多远）零件自己会给 */
export type Track = {at: V3[]; out: V3 | V3[]; loop?: boolean; skin?: Skin; facing?(p: V3): V3; room?: number};
/** 盒子的一个面：正中、朝外的方向，以及从正中到右边、到上边的两段 */
export type Side = {at: V3; out: V3; right: V3; up: V3; skin?: Skin};
/** 放样的一站：正中在哪、多宽多高。square 是方到什么程度，2 是椭圆，越大越方 */
export type Station = {at: V3; wide: number; tall: number; square?: number};
type Row = {size?: number; every?: number; count?: number; inset?: number; skin?: Skin};

const move = (a: V3, d: V3, s: number, e: V3 = [0, 0, 0], r = 0): V3 => [a[0] + d[0] * s + e[0] * r, a[1] + d[1] * s + e[1] * r, a[2] + d[2] * s + e[2] * r];
const gap = (a: V3, b: V3): V3 => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
/** 随便找一个垂直的方向 */
const beside = (a: V3): V3 => unit(cross(a, Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
/** 一圈点，做轮廓和孔 */
export const circle = (r: number, at: P2 = [0, 0], points = 40): P2[] =>
  Array.from({length: points}, (_, i) => [at[0] + r * Math.cos((i / points) * Math.PI * 2), at[1] + r * Math.sin((i / points) * Math.PI * 2)]);

/** 平面上一条线的一个点。n 朝外，edge 1 是棱角、0 是离棱角远了，far 是沿线走了多远，inward 往里缩 d 以后在哪 */
type Spot = {at: P2; n: P2; edge: number; far: number; inward(d: number): P2};
/** 沿着轮廓走一遍（逆时针），棱角倒圆，棱角两边各补一个点，磨损才只留在边上 */
function trace(points: P2[], loop: boolean, round: number, rim: number): Spot[] {
  const list = points.filter((p, i) => { const q = points[i ? i - 1 : points.length - 1]!; return (!loop && !i) || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7; });
  const size = list.length;
  const way = (i: number) => { const [a, b] = [list[(i + size) % size]!, list[(i + 1) % size]!]; const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return {x: (b[0] - a[0]) / far, y: (b[1] - a[1]) / far, far}; };
  const corners = list.map((p, i): {spots: Omit<Spot, 'far'>[]; sharp: boolean} => {
    const end = !loop && (i === 0 || i === size - 1);
    const [a, b] = [way(end && !i ? 0 : i - 1), way(end && i ? i - 1 : i)];
    const [na, nb]: [P2, P2] = [[a.y, -a.x], [b.y, -b.x]];
    const turn = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
    const straight = (n: P2) => (d: number): P2 => [p[0] - n[0] * d, p[1] - n[1] * d];
    if (Math.abs(turn) < 0.42) {
      const [x, y] = [na[0] * a.far + nb[0] * b.far, na[1] * a.far + nb[1] * b.far];   // 朝向跟着长的那段走，直的地方才还是直的
      const l = Math.hypot(x, y) || 1;
      const n: P2 = [x / l, y / l];
      return {spots: [{at: p, n, edge: 0, inward: straight(n)}], sharp: false};
    }
    const half = Math.tan(Math.min(Math.abs(turn), 3) / 2);
    const cut = Math.min(round * half, a.far * 0.4, b.far * 0.4);
    const r = cut / half;
    const side = Math.sign(turn);
    const core: P2 = [p[0] - a.x * cut - na[0] * r * side, p[1] - a.y * cut - na[1] * r * side];
    const lean = 1 / (1 + na[0] * nb[0] + na[1] * nb[1] + 1e-6);
    const steps = Math.max(2, Math.round(Math.abs(turn) / 0.55));
    return {sharp: side > 0, spots: Array.from({length: steps + 1}, (_, k) => {
      const [c, s] = [Math.cos((turn * k) / steps), Math.sin((turn * k) / steps)];
      const n: P2 = [na[0] * c - na[1] * s, na[0] * s + na[1] * c];
      const at: P2 = [core[0] + n[0] * r * side, core[1] + n[1] * r * side];
      return {at, n, edge: side > 0 ? 1 : 0, inward: d => side < 0 || d <= r ? [at[0] - n[0] * d, at[1] - n[1] * d]
        : [core[0] - (na[0] + nb[0]) * lean * (d - r), core[1] - (na[1] + nb[1]) * lean * (d - r)]};
    })};
  });
  const out: Spot[] = [];
  let far = 0;
  const push = (spot: Omit<Spot, 'far'>) => { const last = out[out.length - 1]; if (last) far += Math.hypot(spot.at[0] - last.at[0], spot.at[1] - last.at[1]); out.push({...spot, far}); };
  corners.forEach(({spots, sharp}, i) => {
    spots.forEach(push);
    const next = corners[(i + 1) % size]!;
    if (!loop && i === size - 1) return;
    const [a, b] = [spots[spots.length - 1]!, next.spots[0]!];
    const [x, y] = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
    const long = Math.hypot(x, y) || 1e-9;
    // 拐得缓的地方是弧线：两点之间照两头的朝向弯过去，不然明暗是圆的、外形却是一段一段的
    const bend = [a.n, b.n].reduce((sum, n) => sum + Math.abs(Math.asin(Math.max(-1, Math.min(1, (n[0] * x + n[1] * y) / long)))), 0);
    const many = Math.min(12, Math.ceil(bend / 0.08 - 0.2));
    const between = (u: number) => {
      const [p, q] = [many > 1 ? u * (1 - u) * (1 - u) : 0, many > 1 ? u * u * (1 - u) : 0], s = many > 1 ? u * u * (3 - 2 * u) : u;
      const at = [0, 1].map(k => { const way = k ? 1 : -1; return mix(a.at[k]!, b.at[k]!, s) + way * long * (p * a.n[1 - k]! - q * b.n[1 - k]!); }) as P2;
      const l = Math.hypot(mix(a.n[0], b.n[0], u), mix(a.n[1], b.n[1], u)) || 1;
      const n: P2 = [mix(a.n[0], b.n[0], u) / l, mix(a.n[1], b.n[1], u) / l];
      const edge = Math.max(0, sharp ? 1 - (u * long) / rim : 0, next.sharp ? 1 - ((1 - u) * long) / rim : 0);
      push({at, n, edge, inward: d => [at[0] - n[0] * d, at[1] - n[1] * d]});
    };
    const stops = Array.from({length: Math.max(0, many - 1)}, (_, k) => (k + 1) / many);
    if (sharp && next.sharp && long < rim * 2) stops.push(0.5);
    else if (long >= rim) stops.push(...(sharp ? [rim / long] : []), ...(next.sharp ? [1 - rim / long] : []));
    stops.sort((p, q) => p - q).forEach(between);
  });
  if (loop) push(out[0]!);
  return out;
}
/** 逆时针围住的面积，顺时针是负的 */
const area = (points: P2[]) => points.reduce((sum, [x, y], i) => { const [a, b] = points[(i + 1) % points.length]!; return sum + (x * b - a * y) / 2; }, 0);

export function createWorkshop(stage: Stage, {size = 1}: {size?: number} = {}) {
  const {three} = stage;
  const random = seededRandom(stage.seed + 11);
  /** 磨损往里伸多远；倒角不写时多大 */
  const [rim, round] = [size * 0.012, size * 0.004];
  let [position, normal, tint, skinned, grain, faces]: number[][] = [[], [], [], [], [], []];
  let outer = new three.Matrix4();

  const pose = ({at = [0, 0, 0], up, turn = [0, 0, 0]}: Put, scale = 1) => new three.Matrix4().compose(
    new three.Vector3(...at),
    up ? new three.Quaternion().setFromUnitVectors(new three.Vector3(0, 1, 0), new three.Vector3(...unit(up))) : new three.Quaternion().setFromEuler(new three.Euler(...turn)),
    new three.Vector3(scale, scale, scale));
  const shift = (m: THREE.Matrix4, p: V3) => new three.Vector3(...p).applyMatrix4(m).toArray() as V3;
  const face = (m: THREE.Matrix4, n: V3) => new three.Vector3(...n).transformDirection(m).toArray() as V3;

  /** 板缝和铆钉脚下的一圈要和底下那块一样深浅，先定下来 */
  const toned = (skin: Skin): Skin => ({tone: random(), ...skin});

  /** 开始写一块：先交点，再连面。面朝哪不用管，照法线自己翻 */
  const begin = (skin: Skin, put: Put) => {
    const m = pose(put).premultiply(outer);
    const turned = new three.Matrix3().getNormalMatrix(m);
    const [p, n] = [new three.Vector3(), new three.Vector3()];
    const tone = skin.tone ?? random();
    const spot = (at: V3, out: V3, edge = 0, line = 0, along: V3 = at): number => {
      p.set(...at).applyMatrix4(m);
      n.set(...out).applyMatrix3(turned).normalize();
      position.push(p.x, p.y, p.z);
      normal.push(n.x, n.y, n.z);
      tint.push(...skin.color, Math.min(0.98, skin.rough) + (skin.metal ? 1 : 0));
      skinned.push(skin.kind, edge, line, tone);
      grain.push(...along);
      return position.length / 3 - 1;
    };
    const point = (list: number[], i: number): V3 => [list[i * 3]!, list[i * 3 + 1]!, list[i * 3 + 2]!];
    const three_ = (a: number, b: number, c: number) => {
      const k = cross(gap(point(position, a), point(position, b)), gap(point(position, a), point(position, c)));
      if (dot(k, k) < 1e-22) return;
      const [x, y, z] = [point(normal, a), point(normal, b), point(normal, c)];
      if (dot(k, [x[0] + y[0] + z[0], x[1] + y[1] + z[1], x[2] + y[2] + z[2]]) < 0) faces.push(a, c, b); else faces.push(a, b, c);
    };
    /** 一行行的点连成一张皮 */
    const sheet = (rows: number[][], wrap = false) => {
      for (let i = 1; i < rows.length; i += 1) for (let j = wrap ? 0 : 1; j < rows[i]!.length; j += 1) {
        const k = j ? j - 1 : rows[i]!.length - 1;
        const [a, b, c, d] = [rows[i - 1]![k]!, rows[i - 1]![j]!, rows[i]![j]!, rows[i]![k]!];
        three_(a, b, c);
        three_(a, c, d);
      }
    };
    return {spot, sheet, three: three_};
  };

  type Frame = {at: V3; u: V3; v: V3; t: V3};
  /** 一条轮廓绕着一根轴转一圈，轴可以是弯的 */
  const revolve = (spots: Spot[], frameAt: (y: number) => Frame, skin: Skin, put: Put, sides: number, flat = false, drawn = false, open?: [number, number]) => {
    const {spot, sheet} = begin(skin, put);
    const ring = ({at: [r, y], n, edge, far}: Spot, from: number, lean: number) => {
      const {at, u, v, t} = frameAt(y);
      const [a, b] = [((from + lean) / sides) * Math.PI * 2, (from / sides) * Math.PI * 2];
      const [out, where]: [V3, V3] = [move([0, 0, 0], u, Math.cos(a), v, Math.sin(a)), move([0, 0, 0], u, Math.cos(b), v, Math.sin(b))];
      return spot(move(at, where, r), move([0, 0, 0], out, n[0], t, n[1]), edge, drawn ? r * Math.abs(((from / sides) * 2 + 1) % 2 - 1) * Math.PI : far, [y, r * Math.cos(b), r * Math.sin(b)]);
    };
    if (open) { const steps = gapped(sides, open); sheet(spots.map(one => steps.map(a => ring(one, (a / Math.PI / 2) * sides, 0)))); }
    else if (flat) for (let k = 0; k < sides; k += 1) sheet(spots.map(one => [ring(one, k, 0.5), ring(one, k + 1, -0.5)]));
    else sheet(spots.map(one => Array.from({length: sides}, (_, k) => ring(one, k, 0))), true);
  };
  /** 开了口的一圈，从缺口的那一边走到这一边 */
  const gapped = (sides: number, [from, to]: [number, number]) => { const left = Math.PI * 2 - (to - from), n = Math.max(2, Math.ceil((sides * left) / Math.PI / 2)); return Array.from({length: n + 1}, (_, k) => to + (k / n) * left); };
  const upright = (y: number): Frame => ({at: [0, y, 0], u: [0, 0, 1], v: [1, 0, 0], t: [0, 1, 0]});
  const sidesOf = (r: number) => Math.min(96, Math.round((22 + (r / size) * 520) / 4) * 4);
  /** 车件的轮廓：没碰到轴就补到轴上，方向写反了翻过来 */
  const profile = (points: P2[], bevel: number) => {
    const [first, last] = [points[0]!, points[points.length - 1]!];
    const loop = points.length > 2 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9;
    let list = loop ? points.slice(1) : [...(first[0] > 1e-9 ? [[0, first[1]] as P2] : []), ...points, ...(last[0] > 1e-9 ? [[0, last[1]] as P2] : [])];
    if (area(list) < 0) list = list.reverse();
    return trace(list, loop, bevel, rim);
  };

  /** 钉头脚下积的一圈脏：和底下同一种料、同一个朝向，只是越往里越黑。靠边时收窄，不盖住磨掉漆的棱 */
  const foot = ({skin, facing, room = Infinity}: {skin?: Skin; facing?(p: V3): V3; room?: number}, at: V3, out: V3, r: number) => {
    if (!skin) return;
    const {spot, sheet} = begin(skin, {});
    const u = beside(out), v = cross(out, u);
    sheet([[0.9, -1], [1.12, -0.8], [1.8, 0]].map(([x, dirt]) => [Math.min(x! * r, Math.max(room - rim * 0.55, r)), dirt!]).map(([far, dirt]) => Array.from({length: 18}, (_, k) => {
      const a = (k / 18) * Math.PI * 2;
      const p = move(move(at, out, r * 0.04), u, Math.cos(a) * far!, v, Math.sin(a) * far!);
      return spot(p, facing?.(p) ?? out, dirt);
    })), true);
  };

  const shop = {
    /** 圆角盒，[宽, 高, 深]。还回六个面：top bottom left right front back */
    box([w, h, d]: V3, matter: Skin, put: Put & {round?: number} = {}) {
      const skin = toned(matter);
      const half: V3 = [w / 2, h / 2, d / 2];
      const r = Math.min(Math.max(put.round ?? round * 1.6, size * 1e-5), Math.min(...half) * 0.98);
      const worn = Math.min(rim, Math.min(...half) * 0.36);   // 件越小，磨掉的边越窄
      const {spot, sheet} = begin(skin, put);
      const long = half.indexOf(Math.max(...half));
      const ticks = half.map(x => {
        const [flat, edge] = [x - r, Math.min(worn, (x - r) * 0.98)];
        const right: P2[] = [[flat - edge, 1 - edge / worn], [flat, 1], [flat + r * 0.4142, 1], [x, 1]];   // 最后两个会推到圆角上
        return [...right.map(([at, e]): P2 => [-at, e]).reverse(), ...right];
      });
      for (let k = 0; k < 3; k += 1) for (const sign of [-1, 1]) {
        const [i, j] = [(k + 1) % 3, (k + 2) % 3];
        const line = i === long ? j : i;
        sheet(ticks[i]!.map(([a, ea]) => ticks[j]!.map(([b, eb]) => {
          const p: V3 = [0, 0, 0];
          p[k] = sign * half[k]!; p[i] = a; p[j] = b;
          const core = p.map((x, m) => Math.max(r - half[m]!, Math.min(half[m]! - r, x))) as V3;
          const n = unit(gap(core, p));
          const at = move(core, n, r);
          return spot(at, n, Math.max(ea, eb), at[line], [at[long]!, at[(long + 1) % 3]!, at[(long + 2) % 3]!]);
        })));
      }
      const m = pose(put);
      const flat = half.map(x => x - Math.max(0, r - round * 1.6)) as V3;   // 圆角倒得大，平的那块就小一圈，铆钉和板缝只排在平的地方
      const side = (out: V3, right: V3, up: V3): Side => ({at: shift(m, out.map((x, i) => x * half[i]!) as V3), out: face(m, out), right: face(m, right).map(x => x * Math.abs(dot(right, flat))) as V3, up: face(m, up).map(x => x * Math.abs(dot(up, flat))) as V3, skin});
      return {
        top: side([0, 1, 0], [1, 0, 0], [0, 0, -1]), bottom: side([0, -1, 0], [1, 0, 0], [0, 0, 1]),
        front: side([0, 0, 1], [1, 0, 0], [0, 1, 0]), back: side([0, 0, -1], [-1, 0, 0], [0, 1, 0]),
        right: side([1, 0, 0], [0, 0, -1], [0, 1, 0]), left: side([-1, 0, 0], [0, 0, 1], [0, 1, 0]),
      };
    },
    /** 车件。首尾写同一个点就是空心的圈（轮圈、垫圈）。sides 写 10 以内是棱柱：6 是螺母，4 是方柱；写得多只是更圆。
     *  open: [从, 到] 剖开一块看里面，弧度，0 朝前、往右为正；要看得出壁厚，轮廓画成空心的圈。section 是断面用的料。
     *  还回能排铆钉的线：hoop(高)、disc(半径)、line(角度, 从多高, 到多高) */
    turned(points: P2[], matter: Skin, put: Put & {round?: number; sides?: number; open?: [number, number]; section?: Skin} = {}) {
      const skin = toned(matter);
      const spots = profile(points, put.round ?? round);
      const sides = put.sides ?? sidesOf(Math.max(...points.map(p => p[0])));
      revolve(spots, upright, skin, put, sides, sides <= 10, false, put.open);
      // 缺口两边的断面
      if (put.open) for (const [a, way] of [[put.open[0], 1], [put.open[1], -1]] as const) {
        const {spot, three: join} = begin(put.section ?? skin, put);
        const edge = spots.map(one => one.at).filter((p, i, all) => { const q = all[(i || all.length) - 1]!; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6; });
        const ids = edge.map(([r, y]) => spot([Math.sin(a) * r, y, Math.cos(a) * r], [Math.cos(a) * way, 0, -Math.sin(a) * way]));
        for (const [i, j, k] of three.ShapeUtils.triangulateShape(edge.map(p => new three.Vector2(...p)), [])) join(ids[i!]!, ids[j!]!, ids[k!]!);
      }
      const m = pose(put);
      const back = m.clone().invert();
      /** 轮廓在这个高度（这个半径）上的点，取最外面（最上面）的 */
      const reach = (k: 0 | 1, x: number) => {
        let best: {at: P2; n: P2} | undefined;
        for (let i = 1; i < spots.length; i += 1) {
          const [a, b] = [spots[i - 1]!, spots[i]!];
          const [from, to] = [a.at[1 - k]!, b.at[1 - k]!];
          if ((from - x) * (to - x) > 0) continue;
          const u = from === to ? 1 : (x - from) / (to - from);
          const at: P2 = [mix(a.at[0], b.at[0], u), mix(a.at[1], b.at[1], u)];
          if (!best || at[k]! > best.at[k]!) best = {at, n: [mix(a.n[0], b.n[0], u), mix(a.n[1], b.n[1], u)]};
        }
        return best ?? {at: [0, 0] as P2, n: [1, 0] as P2};
      };
      /** 沿着轮廓走多远朝向就变了 */
      const room = (at: P2, n: P2) => Math.min(...spots.filter(one => one.n[0] * n[0] + one.n[1] * n[1] < 0.9).map(one => Math.hypot(one.at[0] - at[0], one.at[1] - at[1])));
      const track = (points: [angle: number, r: number, y: number][], n: P2, loop: boolean): Track => {
        const at = points.map(([a, r, y]) => shift(m, [Math.sin(a) * r, y, Math.cos(a) * r]));
        const facing = (p: V3) => { const q = shift(back, p), far = Math.hypot(q[0], q[2]) || 1; return face(m, unit([(q[0] / far) * n[0], n[1], (q[2] / far) * n[0]])); };
        return {at, out: at.map(facing), loop, skin, facing, room: points.length > 2 ? room([points[0]![1], points[0]![2]], n) : undefined};
      };
      const around = ({at: [r, y], n}: {at: P2; n: P2}) => track((put.open ? gapped(sides, put.open).slice(2, -2) : Array.from({length: sides}, (_, i) => (i / sides) * Math.PI * 2)).map(a => [a, r, y]), n, !put.open);
      return {
        hoop: (y: number) => around(reach(0, y)),
        disc: (r: number) => around(reach(1, r)),
        line: (angle: number, from: number, to: number) => track([from, to].map(y => [angle, reach(0, y).at[0], y]), reach(0, (from + to) / 2).n, false),
      };
    },
    /** 沿一串点走的管子，两头自动封口 */
    tube(points: V3[], radius: number | number[], skin: Skin, put: Put & {bend?: number} = {}) {
      const path = new three.CurvePath<THREE.Vector3>();
      const v = points.map(p => new three.Vector3(...p));
      if (put.bend === undefined && v.length > 2) path.add(new three.CatmullRomCurve3(v));
      else {
        // 直的走直，拐弯处接一段弯头
        let from = v[0]!;
        for (let i = 1; i < v.length; i += 1) {
          const [here, next] = [v[i]!, v[i + 1]];
          if (!next) { path.add(new three.LineCurve3(from, here)); break; }
          const [a, b] = [here.clone().sub(v[i - 1]!), next.clone().sub(here)];
          const cut = Math.min((put.bend ?? 0) * Math.tan(a.angleTo(b) / 2), a.length() * 0.49, b.length() * 0.49);
          const [start, end] = [here.clone().addScaledVector(a.normalize(), -cut), here.clone().addScaledVector(b.normalize(), cut)];
          path.add(new three.LineCurve3(from, start));
          path.add(new three.QuadraticBezierCurve3(start, here, end));
          from = end;
        }
      }
      const long = path.getLength();
      const radii = Array.isArray(radius) ? radius : [radius];
      const thick = (u: number) => { const x = u * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(x)), f = x - i; return radii.length < 2 ? radii[0]! : mix(radii[i]!, radii[i + 1]!, f * f * (3 - 2 * f)); };
      const steps = points.length < 3 && radii.length < 3 ? 1 : Math.min(160, Math.max(points.length * 10, Math.round(long / Math.max(...radii) / 0.7)));
      // 方向一段一段接着转，管子才不会自己拧
      const frames: Frame[] = [];
      for (let i = 0; i <= steps; i += 1) {
        const t = path.getTangentAt(i / steps).toArray() as V3;
        const last = frames[i - 1]?.u ?? beside(t);
        const u = unit(move(last, t, -dot(last, t)));
        frames.push({at: path.getPointAt(i / steps).toArray() as V3, u, v: cross(t, u), t});
      }
      const frameAt = (y: number): Frame => {
        const x = Math.min(1, Math.max(0, y / long)) * steps, i = Math.min(steps - 1, Math.floor(x)), f = x - i;
        const [a, b] = [frames[i]!, frames[i + 1]!];
        const blend = (p: V3, q: V3) => move(p, gap(p, q), f);
        return {at: blend(a.at, b.at), u: unit(blend(a.u, b.u)), v: unit(blend(a.v, b.v)), t: unit(blend(a.t, b.t))};
      };
      const wall = Array.from({length: steps + 1}, (_, i): P2 => [thick(i / steps), (i / steps) * long]);
      revolve(profile(wall, Math.min(round, Math.min(...radii) * 0.5)), frameAt, skin, put, sidesOf(Math.max(...radii)), false, true);
    },
    /** 放样：几个截面连成壳，两头封口。截面写成一站一站的，或者自己给一圈圈的点（每圈一样多） */
    loft(sections: (Station | V3[])[], skin: Skin, put: Put = {}) {
      const middle = (ring: V3[]) => ring.reduce<V3>((sum, p) => move(sum, p, 1 / ring.length), [0, 0, 0]);
      const centre = sections.map(one => Array.isArray(one) ? middle(one) : one.at);
      const axis = unit(gap(centre[0]!, centre[centre.length - 1]!));
      const right = Math.abs(axis[1]) > 0.9 ? unit(cross(axis, [0, 0, -1])) : unit(cross([0, 1, 0], axis));
      const up = cross(axis, right);
      const rings = sections.map((one): V3[] => Array.isArray(one) ? one : Array.from({length: 40}, (_, k) => {
        const a = (k / 40) * Math.PI * 2, e = 2 / (one.square ?? 2.4);
        const pull = (x: number) => Math.sign(x) * Math.abs(x) ** e / 2;
        return move(one.at, right, pull(Math.cos(a)) * one.wide, up, pull(Math.sin(a)) * one.tall);
      }));
      const many = rings[0]!.length;
      const at = (ring: V3[], j: number) => ring[(j + many) % many]!;
      // 一圈上哪些点是棱：棱两边各走各的，旁边再补一个点收住磨损
      const columns = Array.from({length: many}, (_, j) => {
        const bent = Math.min(...rings.map(ring => dot(unit(gap(at(ring, j - 1), at(ring, j))), unit(gap(at(ring, j), at(ring, j + 1))))));
        return bent > 0.85 ? [{j, side: 0, slide: 0}] : [{j, side: -1, slide: 1}, {j, side: -1, slide: 0}, {j, side: 1, slide: 0}, {j, side: 1, slide: 1}];
      }).flat();
      const slid = (ring: V3[], {j, side, slide}: {j: number; side: number; slide: number}) => {
        const [p, q] = [at(ring, j), at(ring, j + side)];
        const far = Math.hypot(...gap(p, q)) || 1;
        return slide ? move(p, gap(p, q), Math.min(0.45, rim / far)) : p;
      };
      const {spot, sheet} = begin(skin, put);
      let far = 0;
      const rows = rings.map((ring, i) => {
        const [before, after] = [rings[Math.max(0, i - 1)]!, rings[Math.min(rings.length - 1, i + 1)]!];
        if (i) far += Math.hypot(...gap(centre[i - 1]!, centre[i]!));
        const ways = columns.map(one => unit(cross(gap(at(ring, one.side > 0 ? one.j : one.j - 1), at(ring, one.side < 0 ? one.j : one.j + 1)), gap(slid(before, one), slid(after, one)))));
        const facing = Math.sign(columns.reduce((sum, one, k) => sum + dot(ways[k]!, gap(centre[i]!, slid(ring, one))), 0)) || 1;
        return columns.map((one, k) => { const p = slid(ring, one); return {p, n: ways[k]!.map(x => x * facing) as V3, edge: one.side && !one.slide ? 1 : 0, far}; });
      });
      const lay = (row: {p: V3; n: V3; edge: number; far: number}[], edge?: number) => row.map(({p, n, edge: own, far: line}) => spot(p, n, edge ?? own, line, [dot(p, axis), dot(p, right), dot(p, up)]));
      // 封口：先倒一道角，再收到正中
      const cap = (i: number, out: V3) => {
        const row = rows[i]!, c = centre[i]!;
        const inner = (d: number, edge: number) => lay(row.map(({p, far: line}) => { const way = gap(p, c); return {p: move(p, way, Math.min(1, d / (Math.hypot(...way) || 1))), n: out, edge, far: line}; }));
        const rounded = lay(row.map(one => ({...one, p: move(one.p, out, -Math.min(round, far * 0.2))})), 1);
        return [rounded, inner(round, 1), inner(round + rim, 0), inner(1e9, 0)];
      };
      const [head, tail] = [cap(0, move([0, 0, 0], axis, -1)), cap(rows.length - 1, axis)];
      sheet([...head.reverse(), ...rows.slice(1, -1).map(row => lay(row)), ...tail], true);
    },
    /** 一块板，轮廓和孔画在 xy 上，厚度朝 z，正中在 z = 0 */
    plate(outline: P2[], thick: number, skin: Skin, put: Put & {holes?: P2[][]; round?: number} = {}) {
      const all = [outline, ...(put.holes ?? [])];
      const around = all.reduce((sum, points) => sum + points.reduce((far, p, i) => { const q = points[(i + 1) % points.length]!; return far + Math.hypot(p[0] - q[0], p[1] - q[1]); }, 0), 0);
      const narrow = (2 * all.reduce((sum, points, i) => sum + Math.abs(area(points)) * (i ? -1 : 1), 0)) / around;   // 大概多宽，细条的倒角和磨损要收窄
      const bevel = Math.min(put.round ?? round, thick * 0.3, narrow * 0.15);
      const worn = Math.min(rim, narrow * 0.18);
      const {spot, sheet, three: join} = begin(skin, put);
      const [box, ...holes] = all.map((points, i) => trace((area(points) > 0) === !i ? points : [...points].reverse(), true, Math.min(Math.max(bevel, round), narrow * 0.3), worn));
      const levels = (side: number): {d: number; z: number; flat: number; edge: number}[] => [
        {d: bevel + worn, z: thick / 2, flat: 1, edge: 0}, {d: bevel, z: thick / 2, flat: 1, edge: 1}, {d: bevel * 0.3, z: thick / 2 - bevel * 0.3, flat: 0.7071, edge: 1},
        {d: 0, z: thick / 2 - bevel, flat: 0, edge: 1}, {d: 0, z: Math.max(0, thick / 2 - bevel - worn), flat: 0, edge: Math.max(0, 1 - (thick / 2 - bevel) / worn)},
      ].map(one => ({...one, z: one.z * side, flat: one.flat * side}));
      const across = Math.hypot(...[0, 1].map(k => Math.max(...outline.map(p => p[k]!)) - Math.min(...outline.map(p => p[k]!))));
      const wide = Math.abs(Math.max(...outline.map(p => p[0])) - Math.min(...outline.map(p => p[0]))) > across * 0.7;
      const put3 = ([x, y]: P2, z: number, n: V3, edge: number) => spot([x, y, z], n, edge, wide ? y : x, wide ? [x, y, z] : [y, x, z]);
      for (const spots of [box!, ...holes]) {
        sheet([...levels(1), ...levels(-1).reverse()].map(({d, z, flat, edge}) => spots.map(one => {
          const slope = Math.sqrt(1 - flat * flat);
          return put3(one.inward(d), z, [one.n[0] * slope, one.n[1] * slope, flat], Math.max(edge, Math.abs(flat) < 1 ? one.edge : 0));
        })));
      }
      const loops = [box!, ...holes].map(spots => spots.slice(1).map(one => new three.Vector2(...one.inward(bevel + worn))));
      const cut = three.ShapeUtils.triangulateShape(loops[0]!, loops.slice(1));
      for (const side of [1, -1]) {
        const ids = loops.flat().map(p => put3([p.x, p.y], (thick / 2) * side, [0, 0, side], 0));   // 上一行会去掉首尾重复的点，要照 loops 排号
        for (const [a, b, c] of cut) join(ids[a!]!, ids[b!]!, ids[c!]!);
      }
    },
    /** 别的 Three 几何体也并进来 */
    add(geometry: THREE.BufferGeometry, skin: Skin, put: Put = {}) {
      const {spot, three: join} = begin(skin, put);
      const [p, n] = [geometry.getAttribute('position'), geometry.getAttribute('normal')];
      const ids = Array.from({length: p.count}, (_, i) => spot([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)]));
      const index = geometry.index?.array ?? ids.keys();
      const list = Array.from(index, i => ids[i]!);
      for (let i = 0; i < list.length; i += 3) join(list[i]!, list[i + 1]!, list[i + 2]!);
      geometry.dispose();
    },
    /** 里面拼的东西一起挪、转、放大 */
    within({size: scale, ...put}: Put & {size?: number}, make: () => void) {
      const before = outer;
      outer = before.clone().multiply(pose(put, scale));
      make();
      outer = before;
    },

    /** 成排的铆钉。size 是钉头多宽，every 隔多远一颗，count 一共几颗，inset 离边多远（只有盒子的面用） */
    rivets(on: Side | Track, {size: wide = size * 0.012, skin, ...row}: Row = {}) {
      const dome = Array.from({length: 6}, (_, i): Spot => { const a = (i / 5) * Math.PI / 2, at: P2 = [0.5 * Math.cos(a), 0.4 * Math.sin(a)]; const n = unit([Math.cos(a) / 0.5, Math.sin(a) / 0.4, 0]); return {at, n: [n[0], n[1]], edge: 0.25 + 0.65 * Math.sin(a), far: 0, inward: () => at}; });
      for (const {at, out} of spread(on, wide, 3, row)) {
        foot({room: 'right' in on ? row.inset ?? wide * 1.6 : undefined, ...on}, at, out, wide * 0.5);
        shop.within({at, up: out, size: wide}, () => revolve(dome, upright, skin ?? on.skin ?? skins.iron(), {}, 24));
      }
    },
    /** 成排的螺栓：垫圈、螺母、露出来的一截丝杆 */
    bolts(on: Side | Track, {size: wide = size * 0.018, skin = skins.steel([0.3, 0.29, 0.27]), ...row}: Row = {}) {
      const bevel = 0.04;
      const [washer, nut, stud] = ([[[0.72, 0], [0.72, 0.1]], [[0.55, 0.1], [0.55, 0.46], [0.47, 0.52]], [[0.27, 0.5], [0.27, 0.68], [0.22, 0.73]]] as P2[][])
        .map(points => trace([[0, points[0]![1]], ...points, [0, points[points.length - 1]![1]]], false, bevel, 0.12));
      for (const {at, out} of spread(on, wide, 5, row)) {
        foot({room: 'right' in on ? row.inset ?? wide * 1.6 : undefined, ...on}, at, out, wide * 0.72);
        shop.within({at, up: out, size: wide}, () => {
          revolve(washer!, upright, skin, {}, 18);
          revolve(nut!, upright, skin, {turn: [0, random() * 6, 0]}, 6, true);
          revolve(stud!, upright, skin, {}, 12);
        });
      }
    },
    /** 一条板缝。颜色跟着底下那块走，自己写的线要给 skin */
    seam({at, out, loop, skin: under, facing}: Track, {width = size * 0.003, skin = under ?? skins.paint()}: {width?: number; skin?: Skin} = {}) {
      const dark: Skin = {color: [0.006, 0.005, 0.004], rough: 0.95, kind: PLAIN};
      const [body, floor] = [begin(skin, {}), begin(dark, {})];
      const rows = (loop ? [...at, at[0]!] : at).map((p, i, all) => {
        const n = Array.isArray(out[0]) ? (out as V3[])[i % at.length]! : out as V3;
        const [a, b] = loop ? [all[i ? i - 1 : all.length - 2]!, all[i + 1 < all.length ? i + 1 : 1]!] : [all[Math.max(0, i - 1)]!, all[Math.min(all.length - 1, i + 1)]!];
        const side = unit(cross(n, gap(a, b)));
        const lift = (x: number, over = 0.2) => move(p, side, x * width, n, width * over);
        const lip = (s: number) => [[2.5, 0, 0], [0.9, 0, 1], [0.45, -0.85, 1]].map(([x, lean, edge]) => { const q = lift(x! * s, x! > 2 ? 0.03 : 0.2); return body.spot(q, move(facing?.(q) ?? n, side, lean! * s), edge); });
        return {left: lip(-1), right: lip(1), floor: [-0.45, 0.45].map(x => floor.spot(lift(x, 0.3), n))};
      });
      body.sheet(rows.map(row => row.left));
      body.sheet(rows.map(row => row.right));
      floor.sheet(rows.map(row => row.floor));
    },
    /** 盒子的一个面分成几块板：开缝，rivet 是每块板四周铆钉的大小，不写就没有铆钉 */
    panels(on: Side, {columns = 3, rows = 1, rivet = 0, every}: {columns?: number; rows?: number; rivet?: number; every?: number} = {}) {
      const {at, out, right, up, skin} = on;
      for (const [many, over, long] of [[columns, right, up], [rows, up, right]] as const) for (let i = 1; i < many; i += 1) {
        const end = 1 - (round * 2) / Math.hypot(...long);
        shop.seam({at: [-end, end].map(e => move(at, over, (i / many) * 2 - 1, long, e)), out, skin});
      }
      const small = (v: V3, many: number) => v.map(x => x / many) as V3;
      if (rivet) for (let i = 0; i < columns; i += 1) for (let j = 0; j < rows; j += 1) {
        shop.rivets({at: move(at, right, ((i + 0.5) / columns) * 2 - 1, up, ((j + 0.5) / rows) * 2 - 1), out, right: small(right, columns), up: small(up, rows), skin}, {size: rivet, every});
      }
    },

    /** 收工：到这里为止拼的并成一件 */
    build({wear = 0.5, grime = 0.5, dust = 0.2, surface = '', declare = '', uniforms, ...more}: Partial<Omit<Matter, 'geometry' | 'color'>> & {wear?: number; grime?: number; dust?: number; count?: number; pick?: (i: number) => number[]} = {}) {
      const geometry = new three.BufferGeometry();
      for (const [name, data, wide] of [['position', position, 3], ['normal', normal, 3], ['aTint', tint, 4], ['aSkin', skinned, 4], ['aGrain', grain, 3]] as const) geometry.setAttribute(name, new three.Float32BufferAttribute(data, wide));
      geometry.setIndex(faces);
      const crowd = crowding(three, position, faces);
      const kinds = new Set(skinned.filter((_, i) => i % 4 === 0));
      [position, normal, tint, skinned, grain, faces] = [[], [], [], [], [], []];
      const solids = createSolids(stage, {
        geometry, color: [1, 1, 1], ...more,
        uniforms: {...uniforms, uCrowd: {value: crowd.map}, uCrowdLow: {value: crowd.low}, uCrowdSpan: {value: crowd.span}, uAge: {value: new three.Vector3(wear, grime, dust)}, uMake: {value: size}},
        declare: `uniform highp sampler3D uCrowd; uniform vec3 uCrowdLow; uniform vec3 uCrowdSpan; uniform vec3 uAge; uniform float uMake;
          float crowd(vec3 p){ return texture(uCrowd, (p - uCrowdLow)/uCrowdSpan).r; }
          ${declare}`,
        surface: aged(kinds) + surface,
      });
      return {...solids, dispose() { solids.dispose(); crowd.map.dispose(); }};
    },
  };

  /** 把一条线或一个面的四周按间隔分好，还回每一颗的位置和朝向 */
  function spread(on: Side | Track, wide: number, loose: number, {every = wide * loose, count, inset = wide * 1.6}: Row) {
    const out: {at: V3; out: V3}[] = [];
    if ('right' in on) {
      const [w, h] = [Math.hypot(...on.right), Math.hypot(...on.up)];
      const corner = (x: number, y: number) => move(on.at, on.right, x * Math.max(0, 1 - inset / w), on.up, y * Math.max(0, 1 - inset / h));
      const four = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      const total = 4 * Math.max(0, w - inset) + 4 * Math.max(0, h - inset);
      four.forEach((a, i) => {
        const way = gap(a, four[(i + 1) % 4]!), long = Math.hypot(...way);
        const many = long < wide * 0.5 ? 0 : Math.max(1, Math.round(count ? (count * long) / total : long / every));
        for (let k = 0; k < many; k += 1) out.push({at: move(a, way, k / many), out: on.out});
      });
      return out;
    }
    const path = on.loop ? [...on.at, on.at[0]!] : on.at;
    const facing = (i: number) => Array.isArray(on.out[0]) ? (on.out as V3[])[i % on.at.length]! : on.out as V3;
    const far = [0];
    for (let i = 1; i < path.length; i += 1) far.push(far[i - 1]! + Math.hypot(...gap(path[i - 1]!, path[i]!)));
    const long = far[far.length - 1]!;
    const many = Math.max(1, count ? count - (on.loop ? 0 : 1) : Math.round(long / every));
    for (let k = 0, i = 1; k < many + (on.loop ? 0 : 1); k += 1) {
      const s = (k / many) * long;
      while (i < path.length - 1 && far[i]! < s) i += 1;
      const u = (s - far[i - 1]!) / (far[i]! - far[i - 1]! || 1);
      out.push({at: move(path[i - 1]!, gap(path[i - 1]!, path[i]!), u), out: unit(move(facing(i - 1), gap(facing(i - 1), facing(i)), u))});
    }
    return out;
  }
  return shop;
}
export type Workshop = ReturnType<typeof createWorkshop>;

/** 周围有多挤：把所有表面撒进一个粗格子再抹开。着色时往外探一点去读，墙角、法兰根、铆钉脚下读到的就多，油泥积在那里 */
function crowding(three: typeof THREE, position: number[], faces: number[]) {
  const [low, high]: [V3, V3] = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]];
  for (let i = 0; i < position.length; i += 1) { low[i % 3] = Math.min(low[i % 3]!, position[i]!); high[i % 3] = Math.max(high[i % 3]!, position[i]!); }
  const cell = Math.max(...gap(low, high), 1e-6) / 88;
  const from = move(low, [1, 1, 1], -cell * 4);
  const [w, h, d] = gap(from, high).map(x => Math.ceil(x / cell) + 4) as V3;
  let grid = new Float32Array(w * h * d);
  const at = (i: number): V3 => [position[i * 3]!, position[i * 3 + 1]!, position[i * 3 + 2]!];
  for (let i = 0; i < faces.length; i += 3) {
    const a = at(faces[i]!), ab = gap(a, at(faces[i + 1]!)), ac = gap(a, at(faces[i + 2]!));
    const cover = Math.hypot(...cross(ab, ac)) / 2 / (cell * cell);
    const n = Math.max(1, Math.ceil(Math.sqrt(cover) * 1.6), Math.ceil(Math.max(Math.hypot(...ab), Math.hypot(...ac)) / cell));
    for (let u = 0; u < n; u += 1) for (let v = 0; v < n; v += 1) {
      const x = (u + 0.5) / n, y = (v + 0.5) / n;
      if (x + y > 1) break;
      const p = Math.floor((a[0] + ab[0] * x + ac[0] * y - from[0]) / cell), q = Math.floor((a[1] + ab[1] * x + ac[1] * y - from[1]) / cell);
      grid[p + (q + Math.floor((a[2] + ab[2] * x + ac[2] * y - from[2]) / cell) * h) * w]! += (cover * 2) / (n * n);
    }
  }
  for (const [step, many] of [[1, w], [w, h], [w * h, d]] as const) for (let pass = 0; pass < 2; pass += 1) {
    const next = new Float32Array(grid.length);
    for (let i = 0; i < grid.length; i += 1) {
      const k = Math.floor(i / step) % many;
      next[i] = grid[i]! * 0.4 + (k ? grid[i - step]! : 0) * 0.3 + (k < many - 1 ? grid[i + step]! : 0) * 0.3;
    }
    grid = next;
  }
  const map = new three.Data3DTexture(Uint8Array.from(grid, x => Math.min(255, x * 255)), w, h, d);
  map.format = three.RedFormat;
  map.minFilter = map.magFilter = three.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  return {map, low: new three.Vector3(...from), span: new three.Vector3(w * cell, h * cell, d * cell)};
}

/** 现成材质按“东西 1 个单位大”取出来，花纹的疏密和深浅换成跟着整件的大小 */
const fitted = (surface: string) => surface.replace(/vOwn\.\w+/g, '($&*per)').replace(/ownNoise\([\d.]+/g, '$&*per').replace(/(ownBump\(n, [\d.]+), ([\d.]+)/g, '$1*per, $2*big').replace(/\*vUnit/g, '$&*big');

/** 每一块按自己的料上花纹，再一起变旧。vSkin：料、离棱角多近（负的是积了多少脏）、刀纹走到哪、这一块自己的深浅 */
const aged = (kinds: Set<number>) => /* glsl */ `{
    float big = uMake, per = 1./uMake;                                                     // 整件多大。走参数，不写死在代码里，大大小小的几件才共用一份着色器
    int kind = int(vSkin.x + .5);
    float edge = max(vSkin.y, 0.), own = vSkin.w;
    vec3 m = normalize(vOwnN);
    vec4 mass = ownNoise(1.3*per), grit = ownNoise(7.*per), dirt = ownNoise(24.*per);
    vec3 up; vec4 fine = finer(vOwn*2.3*per + vApart.xyz*3., m, 2, up);                    // 细孔、细划痕，镜头多近就细到多小
    vec4 more = fine.abba*vec4(.20, .16, .36, 0.); grit += more; dirt += more;             // 贴近了，锈边、掉漆的断口也跟着细下去
    albedo *= (.88 + .24*own)*(1. + (kind == ${PLAIN} ? .06 : .15)*fine.a + .1*min(fine.b, 0.));
    rough += .13*fine.a;
    n = leaned(n, vOwn, up*vUnit*(kind == ${CAST} ? .3 : kind == ${WOOD} || kind == ${CLOTH} ? 0. : kind == ${POURED} ? .4 : .02));
    if (kind == ${CAST}) {
      albedo *= (.88 + .24*mass.r)*(.86 + .28*dirt.b);
      rough += .22*(grit.g - .5) - .12*edge;
      n = ownBump(ownBump(n, 5.*per, .0005*big), 22.*per, .0004*big);
    } else if (kind == ${CUT}) {
      vec3 q = vec3(vSkin.z*18.*per + own*7., .37 + own, 0.);
      vec4 line = noiseOn(q, vec3(0., 0., 1.));
      albedo *= (.78 + .36*line.b)*(.88 + .24*mass.r);
      rough += .4*(line.g - .5) + .2*(mass.g - .45) + .15*(grit.b - .5);
      n = bumped(n, q, .0005*big*vUnit, vec3(0., 0., 1.));
    }
${kinds.has(WOOD) ? `    else if (kind == ${WOOD}) ${fitted(wood({scale: 2.2}).surface).replace(/vOwn\.xyz/g, 'vGrain').replace(/vOwnN\.xyz/g, 'cross(dFdx(vGrain), dFdy(vGrain))')}` : ''}
${kinds.has(CLOTH) ? `    else if (kind == ${CLOTH}) { ${fitted(woven({scale: 12}).surface)}
      float thin = 1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.);
      albedo *= .8 + .9*thin*thin;                                                        // 绒毛在边上发亮
    }` : ''}
${kinds.has(POURED) ? `    else if (kind == ${POURED}) {
      vec3 face = abs(normalize(cross(dFdx(vGrain), dFdy(vGrain))));
      vec2 q = vec2(vGrain.x, face.y > face.z ? vGrain.z : vGrain.y)*per;                  // 顺着模板、横过模板
      float across = fract(q.y*26.), board = dice(vec2(floor(q.y*26.), own*91.)).x;
      vec4 line = noiseOn(vec3(q.x*2.2, q.y*60., board*9.), vec3(0., 0., 1.));
      float joint = (1. - smoothstep(.0, .06, min(across, 1. - across)))*fadeDetail(q*26.)*(.4 + 1.2*grit.g);
      vec3 p = vOwn*150.*per;
      float hole = smoothstep(.68, .76, noiseOn(p, m).g)*smoothstep(.4, .65, grit.a)*fadeDetail(p*3.);
      float wet = noiseOn(vec3(vOwn.x, vOwn.y*.05, vOwn.z)*5.*per, m).g*step(abs(m.y), .6);
      albedo *= (.62 + .7*mass.r)*(.86 + .26*board)*(.86 + .28*line.b)*(1. - .4*joint)*(1. - .55*hole);
      albedo *= mix(vec3(1.), vec3(.5, .47, .42), smoothstep(.5, .72, wet)*smoothstep(.3, .6, mass.g));   // 水渍
      albedo = mix(albedo, uColor*vTint.rgb*1.25, .5*smoothstep(.35, .9, edge*(.5 + grit.g)));             // 棱角磕白了
      n = ownBump(ownBump(n, 6.*per, .0022*big), 24.*per, .0009*big*(1. + 2.*hole));
    }` : ''}

    if (kind == ${COAT}) {
      albedo *= .93 + .14*mass.r; coat = .45;                                                 // 漆是刷匀的，不该有一团团的云；面上那层清漆另有一道窄的反光
      rough += .12*(grit.g - .5) + .14*(mass.g - .5);
      float bite = mass.g*.4 + grit.g*.35 + dirt.g*.25, line = .98 - uAge.x*(.4 + .5*edge*edge);
      float soft = max(.014, fwidth(bite - line)*.9);
      float a = clamp((bite - line + .012 + .07*mass.a*dirt.r)/soft, 0., 1.), b = clamp((bite - line)/soft, 0., 1.);
      float under = a*a*(3. - 2.*a), bare = b*b*(3. - 2.*b), rust = smoothstep(.4, .62, mass.a);   // 漆皮边上先露一圈底漆，再露铁
      float thick = (a*(1. - a) + b*(1. - b))/soft;                                                  // 两道边都有厚度，用噪声自己的坡度算才没有锯齿
      n = ownBump(ownBump(n, 7.*per, .0002*big - thick*.00025*big), 24.*per, -thick*.00015*big);
      albedo = mix(albedo, vec3(.13, .048, .028), under*.85);
      albedo = mix(albedo, mix(vec3(.3, .28, .26), vec3(.09, .036, .016), rust), bare);
      metal = bare*(1. - .85*rust); rough = mix(rough, mix(.6, .4 + .4*rust, bare), under); coat *= 1. - under;
    } else if (kind != ${PLAIN} && kind < ${POURED}) {
      float shiny = uAge.x*2.*smoothstep(.3, .9, edge*.85 + (grit.g + mass.b - 1.)*.6);   // 棱角摸得多，磨得发亮
      albedo *= 1. + (kind == ${CAST} ? 1.8 : .3)*shiny; rough = mix(rough, max(rough - .18, .2), min(shiny, 1.));
    }

    vec3 probe = vLocal + m*2.4*uCrowdSpan.x/float(textureSize(uCrowd, 0).x);   // 往外探两格多。从贴图自己量，不写死在代码里，一部片里的几件才共用一份着色器
    float drip = noiseOn(vec3(vOwn.x, vOwn.y*.06, vOwn.z)*9.*per, m).g;
    float nook = max(smoothstep(.12, .36, crowd(probe) + .2*(grit.g - .5) + .1*(dirt.g - .5)), max(-vSkin.y, 0.)*(.4 + 1.2*grit.g));
    float run = smoothstep(.16, .42, max(crowd(probe + vec3(0., .02*big, 0.)), crowd(probe + vec3(0., .045*big, 0.))*.8))*smoothstep(.42, .7, drip)*step(abs(m.y), .8);
    // 脏是有来路的：缝里积着，从缝和接头往下淌，朝上的面留一片片水印。不是一团云飘在上面
    float wall = 1. - smoothstep(.55, .85, abs(m.y)), old_ = smoothstep(.42, .72, mass.g);
    float film = old_*mix(.7*smoothstep(.5, .72, grit.g*.7 + dirt.g*.3), .8*smoothstep(.5, .74, drip), wall);
    float oil = clamp(uAge.y*(1.5*nook + .9*run + .3*film + .16*smoothstep(.6, .75, dirt.b))*(1. + .5*fine.a), 0., .94);
    albedo = mix(albedo, vec3(.012, .009, .006), oil); rough = mix(rough, .5, oil*.8); metal *= 1. - oil; coat *= 1. - oil;
    float ash = clamp(uAge.z*smoothstep(.35, .95, m.y)*(.5 + 1.1*grit.r)*(1. + nook), 0., .9);
    albedo = mix(albedo, vec3(.2, .18, .15), ash); rough = mix(rough, .95, ash); metal *= 1. - ash; coat *= 1. - ash;
  }`;
