/**
 * 跟着一个会飞的东西翻身、俯冲、拉起来。只给一条路线，机身怎么歪、什么时候倒过来、镜头挂在哪，都由它算。
 *
 *   const flight = createFlight({
 *     size: 9,                                                              // 它有多长
 *     route: [[0, [-75, 345, 170]], [1, [-42, 352, 112]], …],               // 第几秒在哪。拐弯和俯冲的地方多给几个点
 *     seats: [[0, [.2, .5, 3]], [4, [-.3, .45, 2]]],                        // 镜头挂在它的哪边：右、上、后，单位是它的长度
 *   });
 *   cameraAt: t => flight.cameraAt(t),
 *   const {at, turn} = flight.pose(t); plane.place(0, at, [1, 1, 1], turn);   // 头朝 -z 建模。Group 就写 position、rotation
 *   extras: () => ({follow: (path, t) => ({at: flight.pose(t).at, radius: 6})})   // 高速时主角不糊，见 cinema.ts
 *
 * 翻身从哪来：人坐在里面，永远是背朝着拐弯的方向。路线平着拐，它就压坡度；往下拐得急（比掉下去还快），它就先翻过来，
 *   头朝下拉进俯冲；改平时再翻回去。所以想要它翻，把路线往下折得急一点；不想要，就拐得缓一点。
 * 为什么不晕：镜头和机身一起翻，但翻得更慢更匀；主角在画面上一直停在 hold，不会乱跑。
 *   飞得快时视角自己张开、镜头跟着凑近，主角一样大，背后的东西被拉开，快就是这样看出来的。
 * 为什么不穿：写了 ground，镜头离地不会小于三分之一个它的长度。主角自己撞不撞山看路线，拿 pose(t).at 和地形比一遍。
 * 快不快主要靠近处掠过的东西：beside 沿着路线撒点，离它不近不远，拿去放水珠、雪花、树叶、鸟。
 *   画面里只有很远的山和天，飞得再快也像停着。
 *
 * 一个单位是一米；世界不是按米搭的，把 gravity 按比例改掉。鸟、纸飞机、无人机、过山车都行；在地上跑的用 follow（timeline.ts）。
 */
import {add, curve3, ease, mix, scale, seededRandom, type V3} from './maths';
import type {CameraPose} from './types';

const STEP = 1 / 60;
const less = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(...a) || 1));
/** 去掉 a 里顺着 along 的那一份 */
const beyond = (a: V3, along: V3): V3 => less(a, scale(along, dot(a, along)));

/** 过每一个点的线，速度和拐弯的劲都不断；头尾以外接着直飞 */
function through(times: number[], points: V3[]) {
  const n = times.length;
  const axes = [0, 1, 2].map(axis => {
    const y = points.map(p => p[axis]!);
    const [bend, carry] = [new Array<number>(n).fill(0), new Array<number>(n).fill(0)];
    const slope = (i: number) => (y[i + 1]! - y[i]!) / (times[i + 1]! - times[i]!);
    for (let i = 1; i < n - 1; i += 1) {
      const [h0, h1] = [times[i]! - times[i - 1]!, times[i + 1]! - times[i]!];
      const rest = 2 * (h0 + h1) - h0 * carry[i - 1]!;
      carry[i] = h1 / rest;
      bend[i] = (6 * (slope(i) - slope(i - 1)) - h0 * bend[i - 1]!) / rest;
    }
    for (let i = n - 2; i > 0; i -= 1) bend[i]! -= carry[i]! * bend[i + 1]!;
    return (t: number) => {
      let i = 0;
      while (i < n - 2 && t > times[i + 1]!) i += 1;
      const h = times[i + 1]! - times[i]!;
      if (t < times[0]!) return y[0]! + (t - times[0]!) * (slope(0) - (h * bend[1]!) / 6);
      if (t > times[n - 1]!) return y[n - 1]! + (t - times[n - 1]!) * (slope(n - 2) + (h * bend[n - 2]!) / 6);
      const b = (t - times[i]!) / h, a = 1 - b;
      return a * y[i]! + b * y[i + 1]! + (((a ** 3 - a) * bend[i]! + (b ** 3 - b) * bend[i + 1]!) * h * h) / 6;
    };
  });
  return (t: number): V3 => [axes[0]!(t), axes[1]!(t), axes[2]!(t)];
}

export type Flight = ReturnType<typeof createFlight>;
export function createFlight({route, seats, size, hold = [0, -0.2], fov = 46, gravity = 9.8, ground}: {
  route: [second: number, at: V3][];
  /** 几个关键时刻镜头挂在它的哪边，中间自己过渡。只要一个位置就写一行。往后写负数是在它前面回头看 */
  seats: [second: number, from: V3][];
  size: number;
  /** 主角停在画面哪里：往右、往上，单位是半个画面高 */
  hold?: [number, number];
  /** 飞得慢时的视角，最快时再张开 16 度 */
  fov?: number;
  gravity?: number;
  /** 地面有多高 */
  ground?: (x: number, z: number) => number;
}) {
  const line = through(route.map(one => one[0]), route.map(one => one[1]));
  const seat = curve3(seats.map(one => one[0]), seats.map(one => one[1]));
  const [first, last] = [route[0]![0] - 1, route[route.length - 1]![0] + 1];
  const count = Math.ceil((last - first) / STEP) + 1;
  const list = <T,>(at: (i: number) => T) => Array.from({length: count}, (_, i) => at(i));

  // 先沿路线走一遍：朝哪、多快；up 是不翻身时背朝哪，roll 是在它上面再翻多少
  const spots = list(i => line(first + i * STEP));
  const moves = list(i => scale(less(spots[Math.min(count - 1, i + 1)]!, spots[Math.max(0, i - 1)]!), 1 / (STEP * (i % (count - 1) ? 2 : 1))));
  const ahead = moves.map(unit);
  const speed = moves.map(move => Math.hypot(...move));
  const ups: V3[] = [];
  for (let i = 0; i < count; i += 1) ups.push(unit(beyond(i ? ups[i - 1]! : [0, 1, 0], ahead[i]!)));
  let turned = 0;
  const pulls = list(i => {
    const push = scale(less(moves[Math.min(count - 1, i + 1)]!, moves[Math.max(0, i - 1)]!), 1 / (2 * STEP));
    const pull = beyond(add(push, [0, gravity, 0]), ahead[i]!);
    const roll = Math.atan2(dot(pull, cross(ahead[i]!, ups[i]!)), dot(pull, ups[i]!));
    turned += Math.atan2(Math.sin(roll - turned), Math.cos(roll - turned));   // 接着上一格往近的那边转，不会突然多转一圈
    return {roll: turned, much: dot(pull, pull) + 1e-6};
  });
  /** 第 i 格前后 reach 秒的那些格，越近越算数 */
  const around = (i: number, reach: number) => {
    const wide = Math.ceil((reach * 2.5) / STEP);
    return Array.from({length: wide * 2 + 1}, (_, k) => ({j: Math.min(count - 1, Math.max(0, i + k - wide)), w: Math.exp(-0.5 * (((k - wide) * STEP) / reach) ** 2)}));
  };
  const level = (values: number[], reach: number, matter?: number[]) => list(i => {
    let [sum, all] = [0, 0];
    for (const {j, w} of around(i, reach)) { const much = w * (matter?.[j] ?? 1); sum += much * values[j]!; all += much; }
    return sum / all;
  });
  // 翻身：劲大的时候说了算，直直往下掉时没有劲，就听前后的。机身翻得利索，镜头翻得慢
  const wanted = level(pulls.map(one => one.roll), 0.12, pulls.map(one => one.much));
  const [own, rider] = [level(wanted, 0.12), level(wanted, 0.4)];
  const facing = list(i => unit(around(i, 0.2).reduce<V3>((sum, {j, w}) => add(sum, scale(ahead[j]!, w)), [0, 0, 0])));
  const fastest = Math.max(...speed);

  const read = (t: number) => { const x = Math.min(count - 1.001, Math.max(0, (t - first) / STEP)); return {i: Math.floor(x), u: x - Math.floor(x)}; };
  const number = (from: number[], t: number) => { const {i, u} = read(t); return mix(from[i]!, from[i + 1]!, u); };
  const vector = (from: V3[], t: number): V3 => { const {i, u} = read(t); return [0, 1, 2].map(k => mix(from[i]![k]!, from[i + 1]![k]!, u)) as V3; };
  /** 右、上、前 */
  const frame = (way: V3[], roll: number[], t: number) => {
    const front = unit(vector(way, t)), flat = unit(beyond(vector(ups, t), front)), side = cross(front, flat), a = number(roll, t);
    const up = add(scale(flat, Math.cos(a)), scale(side, Math.sin(a)));
    return {front, up, right: cross(front, up)};
  };

  const pose = (t: number) => {
    const {front, up, right} = frame(ahead, own, t);
    return {at: line(t), turn: [Math.atan2(front[1], -front[2]), Math.asin(Math.max(-1, Math.min(1, -front[0]))), Math.atan2(-up[0], right[0])] as V3, front, up, right, speed: number(speed, t)};
  };
  return {
    /** 这一刻在哪、怎么转（交给 place），还有前、上、右三个方向和速度 */
    pose,
    cameraAt(t: number): CameraPose {
      const {front, up, right} = frame(facing, rider, t);
      const at = line(t), fast = ease(0.35, 1, number(speed, t) / fastest), open = fov + 16 * fast;
      const near = Math.tan((fov * Math.PI) / 360) / Math.tan((open * Math.PI) / 360);
      const [x, y, z] = scale(seat(t), size * near);
      let eye = add(at, add(add(scale(right, x), scale(up, y)), scale(front, -z)));
      if (ground) { const low = ground(eye[0], eye[2]) + size / 3, room = (eye[1] - low) / size; eye = [eye[0], low + size * (room > 0.5 ? room : 0.5 * Math.exp((room - 0.5) * 2)), eye[2]]; }
      // 让主角正好落在 hold：先对着它，再把镜头往反方向偏一点
      const far = Math.hypot(...less(at, eye)), toward = scale(less(at, eye), 1 / far), tall = Math.tan((open * Math.PI) / 360);
      let aim = toward;
      for (let k = 0; k < 3; k += 1) { const side = unit(cross(aim, up)), top = cross(side, aim); aim = unit(less(toward, add(scale(side, hold[0] * tall), scale(top, hold[1] * tall)))); }
      // 气流打在机身上，很轻地抖
      const rattle = 0.0035 * fast, side = cross(aim, up);
      aim = add(aim, add(scale(side, rattle * (Math.sin(t * 61) + 0.6 * Math.sin(t * 97 + 1))), scale(up, rattle * (Math.sin(t * 73 + 2) + 0.6 * Math.sin(t * 109)))));
      return {eye, look: add(eye, scale(aim, far)), up, fov: open};
    },
    /** 沿着路线撒一圈点，离它 near 到 far 那么远 */
    beside(many: number, near: number, far: number, seed = 1): V3[] {
      const random = seededRandom(seed);
      return Array.from({length: many}, () => {
        const t = mix(route[0]![0], route[route.length - 1]![0] + 0.5, random()), {front, up, right} = frame(ahead, own, t), a = random() * Math.PI * 2, r = mix(near, far, random() ** 1.5);
        return add(add(line(t), scale(front, (random() - 0.5) * size * 2)), add(scale(right, Math.cos(a) * r), scale(up, Math.sin(a) * r)));
      });
    },
  };
}
