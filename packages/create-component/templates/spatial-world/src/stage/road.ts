/**
 * 一条路：镜头依次路过几个地方，从头到尾是同一个人拿着机器在走，没有“换”的那一下。
 *
 *   const pane: Door = {of: 'room', at: [0, 1.6, -3], face: [0, 0, 1], wide: 1.8, high: 1.2, clear: 0,   // 屋里的窗
 *     to: {at: [0, 40, 0], face: [0, 0, 1], high: 12}};                                                  // 窗外：离地 40 米的那片天
 *   createPath: timeline => {
 *     const road = createRoad(timeline, [
 *       {in: 'room', stops: [{beat: 'desk', at: 0, eye, look, fov: 36, hold: 2}]},
 *       {by: pane},
 *       {in: 'sky', stops: [{beat: 'sky', at: .6, eye, look, fov: 44, hold: 3}]},
 *     ]);
 *     return {timeline, road, cameraAt: road.cameraAt, lightAt: t => LIGHTS[road.at(t).in]};
 *   },
 *   // build 里一个地方一套，门里那一边也从这里要，所以都照 at(t) 摆：
 *   const now = path.road.at(t); sets.show(now.in).update(now, t);
 *
 * 门（by）是两个地方共有的一块面：of 那个地方里它是一扇窗、一张图、一滴水、日历上的一个圈，to 写它在另一个地方里是哪一块。
 * 两边照这块面对齐，to.high 比 high 大几倍，就是钻进去以后世界小了几倍。机位、朝向、快慢都接着走。
 * face 朝着站在外面看它的人。从 of 往 to 是钻进去，反过来是退出来，写法一样；同一扇门可以进去再出来，一层层退就能回头看见走过的整段路。
 * 门里每一帧都是活的，前面有东西照样挡住它。窗洞、门洞、纸面都不用挖，照尺寸自己露；要不规则的边（撕开的口子、窗上的雨）见 drawn。
 *
 * 节奏是冲、停成对：两站之间走 2 到 6 秒，一路加快，最后一秒多刹住；停在写了 hold 的那一站，hold: 5 是停五秒，要紧话在这时候说。
 * 停的是镜头，不是画面：这五秒里主角在动、字在出、声音在响，眼睛才看得进去。镜头和主角一起停下，就成了定格，比走得慢还闷。
 * 要更有劲写 land: .8，最后 0.8 秒猛地收住；要慢慢滑停写大一点。停下也不会死，顺着来的方向漂一点点。
 * 不写 hold 的站是路过，pace 小了走得慢，大了冲过去。
 * watch 是领着眼睛过去的那样东西：一段时间里镜头跟着它转，它过门，镜头就跟着过门。
 */
import {clamp01, curve, ease, type V3} from './maths';
import {DRIFT, keyTimes, pauses, type Timeline} from './timeline';
import {frameOf} from './frame';
import type {CameraKey, CameraPose, When} from './types';

/** 门的一面：中心、朝着镜头过来的那边、哪边是上、多高 */
export type Side = {at: V3; face: V3; up?: V3; high: number};
export type Door = {
  /** 门长在哪个地方 */ of: string; at: V3; face: V3; up?: V3; high: number; wide: number;
  /** 它在另一个地方里是哪一块 */ to: Side;
  round?: boolean;
  /** 露出什么形状由材质画：createSolids 写 door: true，surface 里给 door 赋值，1 是看得见另一边，0 是它自己，中间两样都有。update 里 uniforms.uDoor.value = road.open(门, t) */ drawn?: boolean;
  /** 没有形状的门：云、雾、烟、一片黑。两边同一处，在看不清的那一刻按 grown 整幅化过去 */ mist?: boolean | 'light'; /** 圆门的边有多软，0 到 0.9，占半径几成 */ soft?: number;
  /** 不写是贴到门跟前、中间八成铺满画面就进去了，图和纸用它。写 0 是真的穿过去，窗格子、门洞、水面用它 */ clear?: number;
  /** 门是慢慢张开的：张开几成，1 是整个地方都换过来了 */ grown?: (t: number) => number;
  /** 走近几成时，这块面自己的画面化进另一边，[开始, 完全]。不写是一直通透 */ melt?: [number, number];
};
export type Stop = CameraKey & {/** 过这一站的快慢，1 是顺着走，小了是放慢看 */ pace?: number; /** 虚化多强 */ blur?: number};
export type Leg<S> = S & {in: string; stops: Stop[]};
export type Place = {/** 最近、最远看到哪，不写照站的远近算 */ near?: number; far?: number; /** 这个地方自己在动（船、车）：机位都相对它写 */ origin?: (t: number) => V3; /** 镜头在这里不能低于哪 */ floor?: (eye: V3, t: number) => number};
export type Watch = {/** 第几个地方，从 0 数 */ in: number; from: When; to: When; /** 几秒转过去、几秒放开 */ ease?: number; at: (t: number) => V3; hold?: number};
/** 这一刻在哪一段，和这一段走到哪了。另一边先看见、后离开，所以 age 会是负的，left 也会 */
export type RoadNow<S> = Leg<S> & {leg: number; u: number; age: number; left: number; blur: number};
/** 画面里的一块，左下角起，整幅是 0 到 1 */
export type Area = {x: number; y: number; w: number; h: number};
/** 这一刻画面里露着的门：另一边是第几段，露出几成，占画面哪一块 */
export type Opening = {door: Door; leg: number; show: number; area: Area};

export type Q = [number, number, number, number];
/** 挪、转、放大：一个地方的坐标换成另一个地方的 */
export type Turn = {s: number; q: Q; p: V3};
const less = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const times = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => times(a, 1 / (Math.hypot(...a) || 1));
/** 右、上、后三根轴 → 四元数 */
export function quat(x: V3, y: V3, z: V3): Q {
  const t = x[0] + y[1] + z[2];
  if (t > 0) { const s = 0.5 / Math.sqrt(t + 1); return [(y[2] - z[1]) * s, (z[0] - x[2]) * s, (x[1] - y[0]) * s, 0.25 / s]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]); return [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]); return [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s];
}
export const spin = ([x, y, z, w]: Q, v: V3): V3 => { const t = times(cross([x, y, z], v), 2); return plus(v, plus(times(t, w), cross([x, y, z], t))); };
export const twice = ([a, b, c, d]: Q, [x, y, z, w]: Q): Q => [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z];
const back = ([x, y, z, w]: Q): Q => [-x, -y, -z, w];
const whole = (q: number[]): Q => { const l = Math.hypot(...q) || 1; return q.map(v => v / l) as Q; };
export const move = ({s, q, p}: Turn, v: V3): V3 => plus(times(spin(q, v), s), p);
export const undo = ({s, q, p}: Turn): Turn => { const r = back(q); return {s: 1 / s, q: r, p: times(spin(r, p), -1 / s)}; };
const both = (a: Turn, b: Turn): Turn => ({s: a.s * b.s, q: twice(a.q, b.q), p: move(a, b.p)});

export const frameOfSide = ({face, up}: Side) => {
  const z = unit(face), top = up ?? (Math.abs(z[1]) > 0.7 ? [0, 0, -1] as V3 : [0, 1, 0] as V3), y = unit(less(top, times(z, dot(top, z))));
  return {x: cross(y, z), y, z};
};
/** of 那边的一点落在 to 那边的哪里 */
export function through(door: Omit<Door, 'of'>): Turn {
  const a = frameOfSide(door), b = frameOfSide(door.to), s = door.to.high / door.high;
  const q = twice(quat(b.x, b.y, b.z), back(quat(a.x, a.y, a.z)));
  return {s, q, p: less(door.to.at, times(spin(q, door.at), s))};
}

/** 站在门外看，门占了画面几成：1 是铺满了，再没有别的东西；0 是看不见。past 是已经进去了 */
export function coverOf(door: Omit<Door, 'of'>, {eye, q, fov}: {eye: V3; q: Q; fov: number}, aspect: number): {fill: number; past: boolean} {
  const {x, y, z} = frameOfSide(door), from = less(eye, door.at), deep = dot(from, z);
  if (deep <= 1e-4 * door.high) return {fill: 1, past: true};
  const tall = Math.tan((fov * Math.PI) / 360) * 1.05, clear = door.clear ?? 0.8;
  let worst = 1e9;
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const ray = spin(q, [a * tall * aspect, b * tall, -1]), down = -dot(ray, z);
    if (down <= 1e-6) return {fill: 0, past: false};
    const hit = plus(from, times(ray, deep / down)), [u, v] = [Math.abs(dot(hit, x)) / (door.wide / 2), Math.abs(dot(hit, y)) / (door.high / 2)];
    worst = Math.min(worst, 1 / Math.max(1e-6, door.round ? Math.hypot(u, v) : Math.max(u, v)));
  }
  return {fill: Math.min(1, clear ? worst / (1 / clear) : worst), past: clear > 0 && worst >= 1 / clear};
}
/** 门在画面上占的那一块，四周多留一点给虚焦和运动模糊取用。不在画面里就没有 */
export function areaOf(door: Omit<Door, 'of'>, {eye, q, fov}: {eye: V3; q: Q; fov: number}, aspect: number, within: Area): Area | undefined {
  const {x, y} = frameOfSide(door), turn = back(q), tall = Math.tan((fov * Math.PI) / 360);
  const spots = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => spin(turn, less(plus(door.at, plus(times(x, (a! * door.wide) / 2), times(y, (b! * door.high) / 2))), eye)));
  const out = (test: (v: V3) => boolean) => spots.every(test);   // 四个角都在画面同一侧外面，就不用画
  if (out(v => v[2] >= 0) || out(v => v[0] > -v[2] * tall * aspect) || out(v => v[0] < v[2] * tall * aspect) || out(v => v[1] > -v[2] * tall) || out(v => v[1] < v[2] * tall)) return undefined;
  if (!spots.every(v => v[2] < 0)) return within;
  const across = spots.map(v => 0.5 - v[0] / v[2] / tall / aspect / 2), above = spots.map(v => 0.5 - v[1] / v[2] / tall / 2);
  const edge = (list: number[], from: number, long: number) => { const a = Math.max(from, Math.min(...list) - 0.06), b = Math.min(from + long, Math.max(...list) + 0.06); return [a, b - a] as const; };
  const [left, wide] = edge(across, within.x, within.w), [low, high] = edge(above, within.y, within.h);
  if (wide <= 0 || high <= 0 || Math.max(...above) - Math.min(...above) < 0.004) return undefined;
  return {x: left, y: low, w: wide, h: high};
}

/** 走过一站的速度：前后两截按「看着的东西多远」匀着走，各算一个，再按长短折中 */
type Track = {at: number[]; far: number[]; pace: number[]};
/** 两站之间按倍数匀着走：从几百米外靠近一张纸，越近走得越小步，画面上才是一个速度。q 是走了几成，a、b 是两头 q 的快慢 */
function stride(far0: number, far1: number) {
  const r = Math.min(400, Math.max(1 / 400, far1 / far0)), k = Math.log(r);
  if (Math.abs(k) < 1e-3) return {q: (u: number) => u, a: 1, b: 1};
  const all = Math.exp(k) - 1;
  return {q: (u: number) => (Math.exp(k * u) - 1) / all, a: k / all, b: (k * r) / all};
}
function smooth<N extends number[]>({at, far, pace}: Track, values: N[], drift: (number[] | undefined)[]) {
  const n = at.length, steps = values.slice(1).map((_, i) => stride(far[i]!, far[i + 1]!)), long = (i: number) => at[i + 1]! - at[i]!;
  const chord = (i: number, end: 'a' | 'b') => values[i]!.map((v, k) => ((values[i + 1]![k]! - v) * steps[i]![end]) / long(i));
  const speed = values.map((_, i) => {
    if (drift[i]) return drift[i]!;
    if (i === 0) return chord(0, 'a').map(v => v * pace[0]!);
    if (i === n - 1) return chord(n - 2, 'b').map(v => v * pace[n - 1]!);
    const [p, q, h0, h1] = [chord(i - 1, 'b'), chord(i, 'a'), long(i - 1), long(i)];
    return p.map((v, k) => ((v * h1 + q[k]! * h0) / (h0 + h1)) * pace[i]!);
  });
  return (t: number): N => {
    const x = Math.min(at[n - 1]!, Math.max(at[0]!, t));
    let i = 0;
    while (i < n - 2 && x > at[i + 1]!) i += 1;
    const h = long(i), step = steps[i]!, u = step.q((x - at[i]!) / h), u2 = u * u, u3 = u2 * u;
    return values[i]!.map((v, k) => (2 * u3 - 3 * u2 + 1) * v + ((u3 - 2 * u2 + u) * h * speed[i]![k]!) / step.a + (3 * u2 - 2 * u3) * values[i + 1]![k]! + ((u3 - u2) * h * speed[i + 1]![k]!) / step.b) as N;
  };
}

export type Road<S = object> = ReturnType<typeof createRoad<S>>;
export function createRoad<S = object>(timeline: Timeline, rows: (Leg<S> | {by: Door})[], {places = {}, watch = [], hand = 1, fps = 30}: {places?: Record<string, Place>; watch?: Watch[]; /** 手里的那点晃，0 是架在轨道上 */ hand?: number; fps?: number} = {}) {
  const legs = rows.filter((row): row is Leg<S> => 'in' in row), doors = rows.filter((row): row is {by: Door} => 'by' in row).map(row => row.by);
  rows.forEach((row, i) => { if (('in' in row) !== (i % 2 === 0) || (i === rows.length - 1 && i % 2)) throw new Error(`一条路第 ${i + 1} 行：地方和门要一个隔一个，{in: 甲}, {by: 门}, {in: 乙}`); });
  const empty = legs.findIndex(leg => !leg.stops.length);
  if (empty >= 0) throw new Error(`「${legs[empty]!.in}」这一段一站都没写，stops 里至少写一站`);
  const {width, height} = frameOf(timeline.story), aspect = width / height;
  /** 这扇门是钻进去（从 of 走到 to）还是退出来 */
  const enters = doors.map((door, i) => legs[i]!.in === door.of);
  doors.forEach((door, i) => { if (!enters[i] && legs[i + 1]!.in !== door.of) throw new Error(`第 ${i + 1} 扇门的 of 是「${door.of}」，可它前后两个地方是「${legs[i]!.in}」和「${legs[i + 1]!.in}」。of 写看得见这扇门的那个地方，两边只能选一个`); });
  // 所有地方照门对齐，都换到第一个地方的坐标里
  const world: Turn[] = [{s: 1, q: [0, 0, 0, 1], p: [0, 0, 0]}];
  doors.forEach((door, i) => { const go = through(door); world.push(both(world[i]!, enters[i] ? undo(go) : go)); });
  const local = world.map(undo);

  const passed = legs.flatMap((leg, i) => leg.stops.map(stop => ({...stop, leg: i}))), when = keyTimes(timeline, passed, '一条路');
  // 停的一站拆成两站：刚到，和漂到要走的时候
  const {rows: rests, at, pace} = pauses(when, passed, timeline.total), stops = rests.map(one => passed[one.key]!);
  const far = stops.map(stop => Math.hypot(...less(stop.look, stop.eye)) * world[stop.leg]!.s), placed = passed.map(stop => move(world[stop.leg]!, stop.eye));
  const drifts = rests.map(({key}, i) => passed[key]!.hold ? times(unit(placed[key - 1] ? less(placed[key]!, placed[key - 1]!) : less(placed[key + 1] ?? placed[key]!, placed[key]!)), DRIFT * far[i]!) : undefined);
  const track = {at, far, pace: stops.map(stop => stop.pace ?? 1)}, even = {at, far: stops.map(() => 1), pace: track.pace.map(v => Math.min(1.2, Math.max(0.5, v)))};
  const eyes = smooth(track, rests.map(({key, late}, i) => plus(placed[key]!, times(drifts[i] ?? [0, 0, 0], late))), drifts);
  const turns: Q[] = [];
  for (const stop of stops) {
    const ahead = unit(less(stop.look, stop.eye)), side = unit(cross(ahead, Math.abs(ahead[1]) > 0.9995 ? [0, 0, -1] : [0, 1, 0])), over = cross(side, ahead), a = ((stop.roll ?? 0) * Math.PI) / 180;
    const [x, y] = [plus(times(side, Math.cos(a)), times(over, -Math.sin(a))), plus(times(over, Math.cos(a)), times(side, Math.sin(a)))];
    const q = twice(world[stop.leg]!.q, quat(x, y, times(ahead, -1))), last = turns[turns.length - 1];
    turns.push(last && q.reduce((sum, v, i) => sum + v * last[i]!, 0) < 0 ? q.map(v => -v) as Q : q);
  }
  const facing = smooth(even, turns, drifts.map(one => one && [0, 0, 0, 0])), reach = curve(at, far.map(Math.log)), wide = curve(at, stops.map(stop => Math.log(Math.tan((stop.fov * Math.PI) / 360)))), blur = curve(at, stops.map(stop => stop.blur ?? 0));

  /** 最近、最远看到哪：没写就照这个地方每一站离看的东西多远来定 */
  const sight = legs.map(({in: name}) => {
    const away = passed.filter(stop => legs[stop.leg]!.in === name).map(stop => Math.hypot(...less(stop.look, stop.eye))), near = places[name]?.near ?? Math.min(0.05, Math.min(...away) * 0.02);
    return {near, far: places[name]?.far ?? Math.max(near * 5e4, Math.max(...away) * 30)};
  });
  const kept = new Map<number, {eye: V3; q: Q; far: number; fov: number}>();
  const looks = watch.map(({from, to, ...rest}) => ({...rest, start: timeline.when(from.beat, from.at, from.later), end: timeline.when(to.beat, to.at, to.later)}));
  /** 第 t 秒的机位，写在第一个地方的坐标里。前后五分之一秒取个平均：机器有分量，起步和收住都不会一下子 */
  const poseAt = (exact: number) => {
    const key = Math.round(exact * 1e6), t = key / 1e6, seen = kept.get(key);
    if (seen) return seen;
    let eye: V3 = [0, 0, 0], q = [0, 0, 0, 0], all = 0;
    const near = facing(pace(t));
    for (let i = -4; i <= 4; i += 1) {
      const w = Math.exp((-i * i) / 6), s = pace(t + i * 0.05), one = facing(s), sign = one.reduce((sum, v, k) => sum + v * near[k]!, 0) < 0 ? -1 : 1;
      eye = plus(eye, times(eyes(s), w));
      q = q.map((v, k) => v + one[k]! * w * sign);
      all += w;
    }
    eye = times(eye, 1 / all);
    let turn = whole(q);
    for (const one of looks) {
      const {start, end, ease: soft = 0.9, hold = 1} = one, w = hold * ease(start, start + soft, t) * (1 - ease(end - soft, end, t));
      if (w <= 0) continue;
      const ahead = spin(turn, [0, 0, -1]), over = spin(turn, [0, 1, 0]), toward = unit(less(move(world[one.in]!, one.at(t)), eye));
      const f = unit(plus(times(ahead, 1 - w), times(toward, w))), x = unit(cross(f, over));
      turn = quat(x, cross(x, f), times(f, -1));
    }
    if (hand) {
      const sway = (k: number, seed: number) => Math.sin(t * 1.7 * k + seed) * 0.5 + Math.sin(t * 3.1 * k + seed * 2.3) * 0.3 + Math.sin(t * 6.7 * k + seed * 4.1) * 0.12;
      const [a, b, c] = [sway(1, 0.4), sway(0.83, 2.2), sway(0.71, 5.1)].map(v => (v * hand * 0.22 * Math.PI) / 360);
      turn = whole(twice(turn, [b!, a!, c!, 1]));
    }
    const pose = {eye, q: turn, far: Math.exp(reach(pace(t))), fov: (Math.atan(Math.exp(wide(pace(t)))) * 360) / Math.PI};
    if (kept.size > 400) kept.clear();
    kept.set(key, pose);
    return pose;
  };
  /** 同一个机位，换成第 leg 段那个地方的坐标 */
  const poseIn = (leg: number, t: number): CameraPose => {
    const {eye, q, far: away, fov} = poseAt(t), here = local[leg]!, place = places[legs[leg]!.in], ride = place?.origin?.(t) ?? [0, 0, 0];
    const turn = twice(here.q, q), spot = plus(move(here, eye), ride), lift = Math.max(0, (place?.floor?.(spot, t) ?? -1e9) - spot[1]);
    const from: V3 = [spot[0], spot[1] + lift, spot[2]];
    return {eye: from, look: plus(from, times(spin(turn, [0, 0, -1]), away * here.s)), up: spin(turn, [0, 1, 0]), fov, ...sight[leg]!, shot: 0};
  };

  /** 站到第 i 扇门的外边看 */
  const outside = (i: number, t: number) => { const {eye, q, fov} = poseAt(t), here = local[enters[i] ? i : i + 1]!; return {eye: move(here, eye), q: twice(here.q, q), fov}; };
  const cover = (i: number, t: number): {fill: number; past: boolean} => {
    const door = doors[i]!;
    if (door.grown) { const g = door.grown(t); return {fill: g, past: g >= 1}; }
    return coverOf(door, outside(i, t), aspect);
  };
  // 每扇门哪一刻走过去
  const cross_ = doors.map((door, i) => {
    const first = stops.findIndex(stop => stop.leg === i + 1), last = at[first - 1]!, next = at[first]!, step = 1 / (fps * 8), steps = Math.ceil((next - last) / step);
    const inner = (t: number) => cover(i, t).past === enters[i], wrong = (why: string) => new Error(`第 ${i + 1} 扇门（${legs[i]!.in} → ${legs[i + 1]!.in}，${last.toFixed(1)}～${next.toFixed(1)} 秒）${why}`);
    let most = {fill: 0, t: enters[i] ? last : next}, gone: number | undefined;
    for (let k = 0; k <= steps; k += 1) {
      const t = enters[i] ? last + k * step : next - k * step, {fill, past} = cover(i, t);
      if (!past) { if (fill > most.fill) most = {fill, t}; continue; }
      if (!k && !doors[i]!.grown) throw wrong(`：站在「${doors[i]!.of}」的那一站已经在门背后了。face 要朝着站在外面看它的人，那一站也要在门的这一侧`);
      if (most.fill < 0.9) { gone = t; break; }
      let [a, b] = [t - step, t + step];
      if (enters[i]) b = t; else a = t;
      for (let j = 0; j < 16; j += 1) { const m = (a + b) / 2; if (inner(m)) b = m; else a = m; }
      return b;
    }
    if (doors[i]!.grown) throw wrong(`：grown 要在这几秒里从 0 慢慢走到 1，现在${most.fill ? `最大只到 ${most.fill.toFixed(2)}` : '没有这么走'}`);
    // 走不过去：说清楚最满到几成、差在哪、那一站该挪到哪
    const leg = enters[i] ? i : i + 1, {at: middle, wide, high} = door, stop = stops[enters[i] ? first - 1 : first]!;
    if (gone === undefined && !door.clear && most.fill > 0.9) throw wrong(`：「${legs[enters[i] ? i + 1 : i]!.in}」的那一站还在门外面，镜头没有穿过去。to 那边的 face 朝着来路，那一站要在它的背后`);
    const {eye, q, fov} = poseAt(gone ?? most.t), here = local[leg]!, {x, y, z} = frameOfSide(door), from = less(move(here, eye), middle), ahead = spin(twice(here.q, q), [0, 0, -1]);
    const [aside, over] = [dot(from, x), dot(from, y)], angle = (Math.acos(Math.min(1, Math.max(-1, -dot(ahead, z)))) * 180) / Math.PI, tall = Math.tan((fov * Math.PI) / 360), near = Math.min(high / 2 / tall, wide / 2 / tall / aspect) * (door.clear || 1) * (door.round ? 0.7 : 0.9);
    const spot = plus(middle, times(z, near)).map(v => Number(v.toPrecision(3)));
    throw wrong(`走不过去：${most.t.toFixed(1)} 秒最满也只占画面的 ${Math.round(most.fill * 100)}%，`
      + (gone && (Math.abs(aside) > wide / 2 || Math.abs(over) > high / 2) ? `过门那一下机位偏在门的旁边（左右偏 ${Math.abs(aside).toPrecision(2)}，上下偏 ${Math.abs(over).toPrecision(2)}，门是 ${wide}×${high}），前后两站和门的正中要差不多排成一条线。` : angle > 25 ? `镜头斜着，和门差 ${Math.round(angle)} 度。` : '离得不够近。')
      + `把靠门的那一站（现在 eye: [${stop.eye.map(v => Number(v.toPrecision(3))).join(', ')}]）挪到 eye: [${spot.join(', ')}]、look: [${middle.join(', ')}] 一带，或者把门写大一点`);
  });
  const legAt = (t: number) => { let i = 0; while (i < cross_.length && t + 1e-6 >= cross_[i]!) i += 1; return i; };
  const begin = legs.map((_, i) => i ? cross_[i - 1]! : 0), end = legs.map((_, i) => cross_[i] ?? timeline.total);

  let standing: number | undefined;
  const ALL: Area = {x: 0, y: 0, w: 1, h: 1};
  /** 这一刻画面里露着哪几扇门。站在门里往外看时，说的是那个地方里还露着的门；within 是只管画面里的这一块 */
  const openings = (t: number, within = ALL): Opening[] => {
    const leg = standing ?? legAt(t);
    return doors.flatMap((door, i) => {
      if (leg !== (enters[i] ? i : i + 1)) return [];
      const {fill} = cover(i, t), show = door.mist ? fill : door.melt ? ease(door.melt[0], door.melt[1], fill) : 1, seen = outside(i, t);
      if (show <= 0 || (door.grown ? fill <= 0 : dot(less(seen.eye, door.at), frameOfSide(door).z) <= 0)) return [];
      const area = door.grown ? within : areaOf(door, seen, aspect, within);
      if (!area) return [];
      return [{door, leg: enters[i] ? i + 1 : i, show, area}];
    });
  };
  return {
    timeline, legs,
    /** 每扇门走过去是第几秒，要配声音时照它写 */ crossings: cross_,
    /** 换个地方站着看：画门里那一边时，成像会这样问。平时不用管 */
    stand<T>(leg: number, look: () => T): T { const before = standing; standing = leg; try { return look(); } finally { standing = before; } },
    cameraAt: (t: number, seenFrom = t): CameraPose => poseIn(standing ?? legAt(seenFrom), t),
    at(t: number): RoadNow<S> {
      const leg = standing ?? legAt(t), long = end[leg]! - begin[leg]!, age = t - begin[leg]!;
      return {...legs[leg]!, leg, age, left: end[leg]! - t, u: clamp01(age / long), blur: blur(pace(t))};
    },
    openings,
    /** drawn 的门这一刻开没开：交给那块材质的 uDoor */
    open: (door: Door, t: number): number => openings(t).some(one => one.door === door) ? 1 : 0,
    /** 门的四个角（of 那边的坐标），两扇门同时露着时用来分清哪块是哪扇 */
    cornersOf: (door: Door) => { const {x, y} = frameOfSide(door); return {at: door.at, x: times(x, door.wide / 2), y: times(y, door.high / 2)}; },
  };
}
