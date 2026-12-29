/** 小人怎么演：把动作表变成每一刻的样子。表怎么写看 actor.ts 开头，这里平时不用看。 */
import type {ActorKey, ActorLook, Reach, Spot} from './actor';
import {shapeOf} from './actorbody';
import {measureOf} from './figurebody';
import {CUTS} from './figurestrands';
import {mixFace, MOODS, type Face} from './actorface';
import {mirror, spin, sub, torso, type Palm, type Stance} from './actorrig';
import {add, clamp01, curve, curve3, ease, mix, mix3, scale, seededRandom, type V3} from './maths';
import {along, cross, dot, merge, unit} from './sculpt';
import {keyTimes, type Timeline} from './timeline';

export type Acting = ((t: number) => Stance) & {
  /** 头在世界里的哪一点，给别人看、给镜头对焦用 */
  head(t: number): V3;
  /** 什么时候起拿着什么 */
  takes: {what: string; side: 0 | 1; from: number; to: number}[];
};

const UP: V3 = [0, 1, 0];
const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;
const toward = (from: V3, to: V3) => (Math.atan2(to[0] - from[0], to[2] - from[2]) * 180) / Math.PI;
const at = (spot: Spot, t: number) => (typeof spot === 'function' ? spot(t) : spot);

/** 每一行从它那一刻起，把当下的样子慢慢换成新的。中途来了下一行就从当下接着换，所以不会跳 */
type Row<T> = {from: number; takes: number; value: T};
function fold<T, V>(rows: Row<T>[], t: number, value: (row: T) => V, blend: (a: V, b: V, u: number, from: T, to: T) => V, late = 0, takes?: number) {
  const done = (row: Row<T>) => clamp01((t - row.from - late) / (takes ?? row.takes));
  let i = rows.length - 1;
  while (i > 0 && done(rows[i]!) < 1) i -= 1;
  let now = value(rows[i]!.value);
  for (i += 1; i < rows.length && done(rows[i]!) > 0; i += 1) now = blend(now, value(rows[i]!.value), done(rows[i]!), rows[i - 1]!.value, rows[i]!.value);
  return now;
}
const smooth = (a: number, b: number, u: number) => mix(a, b, ease(0, 1, u));

export function createActing(timeline: Timeline, look: ActorLook, keys: ActorKey[]): Acting {
  const times = keyTimes(timeline, keys, '小人的动作表');
  const m = measureOf(shapeOf(look));
  const [{B, G}, tall] = [m, look.height ?? 1];
  /** 写了某一列的那些行。第一行没写就用 first */
  const column = <T>(pick: (key: ActorKey) => T | undefined, first: T, takes: number, own = false): Row<T>[] => {
    const rows = keys.flatMap((key, i) => { const value = pick(key); return value === undefined ? [] : [{from: times[i]!, takes: own ? key.takes ?? takes : takes, value}]; });
    return pick(keys[0]!) === undefined ? [{from: -1e9, takes: 1, value: first}, ...rows] : rows;
  };

  // ------------------------------------------------ 站哪、坐哪：先排好每一步踩在哪、什么时候抬、什么时候落
  type Step = {lift: number; land: number; at: V3; face: number; roll: number};
  const start = keys[0]!, start0 = start.sit || start.go;
  const faceOf = (turn: ActorKey['turn'], from: V3) => (typeof turn === 'object' ? toward(from, turn) : turn);
  /** 坐着时脚在凳子前面多远 */
  const infront = (seat: V3, face: number): V3 => add([seat[0], 0, seat[2]], spin([0, 0, 0.15 * tall], [0, face, 0]));
  let face = faceOf(start.turn, start.sit || start.go || [0, 0, 0]) ?? 0;
  let spot: V3 = start.sit ? infront(start.sit, face) : start.go ?? [0, 0, 0];
  let [seated, free] = [Boolean(start.sit), -1e9];
  /** 歇在哪条腿上：0 左 1 右，每个人不一样 */
  const rested = Math.floor(seededRandom(Math.floor(Math.abs((start0?.[0] ?? 0) * 331 + (start0?.[2] ?? 0) * 173 + tall * 97)) + keys.length)() * 2);
  const poise = m.poise;
  /** 一步多远、多久；脚掌往前、往后多长 */
  const [pacing, sole] = [poise?.gait ?? [0.25, 0.42], poise?.sole ?? [0.1 * B, 0.06 * B]] as const;
  /** still 是要在这里站住了：不承重的那只脚往外往前放一点 */
  const home = (side: number, p: V3, turn: number, still = false) => {
    const [x, , z] = still && poise && side !== rested ? poise.step : [0, 0, 0];
    return add(p, spin([(side ? -1 : 1) * (m.apart + x) * tall, 0, z * tall], [0, turn, 0]));
  };
  const splay = (side: number, still: boolean) => (still && poise && side !== rested ? (side ? -9 : 9) : 0);
  const steps = [0, 1].map((side): Step[] => [{lift: -1e9, land: -1e9, at: home(side, spot, face, !seated), face: face + splay(side, !seated), roll: 0}]);
  const walks: {from: number; to: number; at: (t: number) => V3; face: (t: number) => number}[] = [{from: -1e9, to: -1e9, at: (p => () => p)(spot), face: (f => () => f)(face)}];
  const rises: Row<number>[] = [{from: -1e9, takes: 1, value: seated ? 0 : 1}];
  const seats = [{from: -1e9, high: start.sit ? start.sit[1] : 0}];

  const travel = (from: number, to: V3, turn: number | undefined, takes?: number) => {
    const long = Math.hypot(to[0] - spot[0], to[2] - spot[2]) / tall;
    const far = long > 0.35; // 近的话侧着、退着挪一步就好，不用转过去
    const way = toward(spot, to);
    const end = turn ?? (far ? way : face);
    const [first, last] = far ? [wrap(way - face), wrap(end - way)] : [wrap(end - face), 0];
    if (long < 0.01 && Math.abs(first) < 3) return from;
    const count = Math.max(long < 0.01 ? 2 : Math.ceil(long / pacing[0]) + 1, far ? 3 : 2 * Math.ceil(Math.abs(first) / 80));
    const beat = takes ? takes / (count + 0.3) : pacing[1];
    const clock = [...Array.from({length: count + 1}, (_, k) => from + k * beat), from + (count + 0.3) * beat];
    const faces = clock.map((_, k) => face + first * ease(0, far ? 2 : count, k) + last * ease(count - 2, count, k));
    const gone = clock.map((_, k) => (k === 0 ? 0 : k < count ? (k - 0.5) / (count - 1) : k === count ? 0.97 : 1));
    const lead = first < -4 ? 1 : first > 4 ? 0 : 1;
    for (let k = 1; k <= count; k += 1) {
      const side = (lead + k - 1) % 2;
      const turned = k >= count - 1 ? faces[count]! : faces[k + 1]!;
      steps[side]!.push({lift: from + (k - 1 + 0.12) * beat, land: from + k * beat, at: home(side, mix3(spot, to, Math.min(1, k / (count - 1))), turned, k >= count - 1), face: turned + splay(side, k >= count - 1), roll: clamp01(long / (count - 1) / 0.16)});
    }
    walks.push({from, to: clock[count + 1]!, at: curve3(clock, gone.map(u => mix3(spot, to, u))), face: curve(clock, faces)});
    [spot, face] = [to, face + first + last];
    return clock[count + 1]!;
  };
  keys.forEach((key, i) => {
    const {go, turn, sit, takes} = key;
    if (!i || (!go && turn === undefined && sit === undefined) || (!seated && sit === false && !go && turn === undefined)) return;
    let now = Math.max(times[i]!, free);
    const moving = Boolean(go) || turn !== undefined || Boolean(sit);
    if (seated) {
      const up = (!moving && takes) || 1.25;
      rises.push({from: now, takes: up, value: 1});
      seated = false;
      free = now + up;
      now += up * 0.8; // 还没完全站直，脚就迈出去了
    }
    if (!moving) return;
    const aim = faceOf(turn, sit || go || spot);
    now = travel(now, sit ? infront(sit, aim ?? face) : go ?? spot, aim, sit ? undefined : takes);
    if (sit) {
      seated = true;
      seats.push({from: now, high: sit[1]});
      rises.push({from: now, takes: takes ?? 1.35, value: 0});
      now += takes ?? 1.35;
    }
    free = Math.max(free, now);
  });

  const last = <T extends {from: number}>(list: T[], t: number) => { let i = list.length - 1; while (i > 0 && t < list[i]!.from) i -= 1; return list[i]!; };
  const squats = column(key => (key.squat === undefined ? undefined : Number(key.squat)), 0, 0.95, true);
  /** 蹲下去了多少 */
  const lowAt = (t: number) => fold(squats, t, v => v, smooth);
  /** 一只脚此刻在哪：踩住的时候在世界里一动不动，抬起前脚跟先离地，落下时脚跟先着地 */
  const footAt = (side: number, t: number) => {
    const list = steps[side]!;
    let i = list.length - 1;
    while (i > 0 && t < list[i]!.lift) i -= 1;
    const [now, before, after] = [list[i]!, list[i - 1], list[i + 1]];
    const flying = before && t < now.land ? (t - now.lift) / (now.land - now.lift) : 0;
    const air = Math.sin(Math.PI * flying);
    let [p, out, tip] = [now.at, now.face, 0];
    if (before && flying) {
      const u = ease(0, 1, flying);
      p = add(mix3(before.at, now.at, u), [0, (0.016 + 0.016 * now.roll) * tall * air, 0]);
      out = before.face + wrap(now.face - before.face) * u;
      tip = mix(30, -14, ease(0, 0.9, flying)) * now.roll;
    } else {
      if (before) tip = -14 * now.roll * (1 - ease(now.land, now.land + 0.08, t));
      if (after) tip += 30 * after.roll * ease(after.lift - 0.15, after.lift, t);
    }
    const low = lowAt(t);
    if (side !== rested) tip += 26 * low; // 蹲着时一只脚踩平，另一只踮着
    out += (side ? -1 : 1) * (8 + 10 * low);
    const pivot: V3 = [0, 0, (tip > 0 ? sole[0] : -sole[1]) * tall];
    const ankle = add(add(p, spin(pivot, [0, out, 0])), spin(sub([0, m.ankle[1] * tall, 0], pivot), [tip, out, 0]));
    return {ankle, tip, out, air};
  };

  // ------------------------------------------------ 身子：走、坐、起、呼吸、重心
  const seed = Math.floor(Math.abs(spot[0] * 971 + spot[2] * 577 + (look.heads ?? 3.4) * 131 + tall * 389)) + keys.length;
  const phase = seededRandom(seed)() * 9;
  const wave = (t: number, seconds: number, shift = 0) => Math.sin((2 * Math.PI * t) / seconds + phase * (1 + shift) + shift * 2.1);
  const [leans, tilts] = [column(key => key.bend, 0, 0.6, true), column(key => key.tilt, 0, 0.5)];
  const bodyAt = (t: number) => {
    const walk = last(walks, t);
    const [here, facing] = [walk.at(t), walk.face(t)];
    const local = (p: V3) => scale(spin(sub(p, here), [0, -facing, 0]), 1 / tall);
    const feet = [0, 1].map(side => { const {ankle, tip, out, air} = footAt(side, t); return {at: local(ankle), tip, out: wrap(out - facing), air}; });
    const [left, right] = [feet[0]!, feet[1]!];
    const [up, low] = [fold(rises, t, v => v, mix), lowAt(t)]; // 0 坐着，1 站着；蹲下去多少
    const stand = ease(0.3, 0.92, up);
    const pace = Math.hypot(...sub(walk.at(t + 0.04), walk.at(t - 0.04))) / 0.08 / tall;
    const idle = 1 - 0.7 * clamp01(pace * 3);
    const lean = 5 * (1 - up) + 33 * ease(0, 0.4, up) * (1 - ease(0.42, 1, up)) + (poise ? 2 : 8) * pace + (poise?.stoop ?? 0) * up + 24 * low + fold(leans, t, v => v, smooth);
    /** 站定了多少：走起来重心回正中 */
    const rest = poise ? ease(0.3, 0.02, pace) * stand * (1 - low) : 0;
    const onto = (rested ? -1 : 1) * rest; // 正的是压在左腿上
    const x = 0.007 * wave(t, 5.3) * idle + 0.016 * (right.air - left.air) * stand + onto * (poise?.shift ?? 0);
    const z = mix(-0.15, 0, ease(0.18, 0.8, up)) - 0.0011 * Math.max(0, lean) * stand - 0.42 * m.thigh * low;
    // 站着时胯能有多高，看两条腿够不够得着地：迈开步子自然就矮一点
    const reach = [left, right].map((foot, side) => {
      const off = Math.hypot(foot.at[0] - x - mirror(m.hip, side)[0], foot.at[2] - z);
      return foot.at[1] + Math.sqrt(Math.max(((m.thigh + m.shin) * m.straight) ** 2 - off * off, 0.004)) - m.hip[1];
    });
    // 走起来膝盖一直留一点弯，换脚时身子是滑过去的弧，不是折线
    const soft = poise ? 0.022 * clamp01(pace * 2) : 0;
    const standing = merge(merge(-m.sink - soft * 0.3, reach[0]!, m.sink * 3 + soft), reach[1]!, m.sink * 3 + soft);
    const sitting = last(seats, t).high / tall + 0.07 * G - m.hip[1];
    const stride = left.at[2] - right.at[2];
    const hips: V3 = [x, mix(mix(sitting, standing, stand), m.ankle[1] + 0.87 * m.shin - 0.2 * m.thigh - m.hip[1], low), z];
    const roll = (0.9 * wave(t, 5.3, 0.1) * idle + 2.5 * (right.air - left.air)) * stand + onto * (poise?.tip ?? 0);
    const bend: V3 = [lean, 24 * stride * stand, -roll * (0.6 + 0.35 * rest) + 0.25 * fold(tilts, t, v => v, smooth)];
    return {here, facing, local, feet, up, low, stand, hips, bend, twist: (poise ? -16 : -30) * stride * stand * (1 - rest), roll, rest};
  };
  type Body = ReturnType<typeof bodyAt>;
  const frameOf = (body: Body, bend: V3) => {
    const sway: V3 = [bend[0] * 0.25, bend[1] * 0.3 + body.twist, body.roll];
    return {sway, ...torso(m, {hips: body.hips, sway, bend})};
  };
  const headOf = (body: Body) => add(frameOf(body, body.bend).onChest(m.neck), [0, 0.95 * m.R, 0.3 * m.R]);
  const head = (t: number): V3 => { const body = bodyAt(t); return add(body.here, scale(spin(headOf(body), [0, body.facing, 0]), tall)); };

  // ------------------------------------------------ 看哪：眼睛先到，头跟上，最后是上身
  const looks = column<Spot | 'ahead'>(key => key.look, 'ahead', 1);
  const angles = (target: Spot | 'ahead', t: number, body: Body): [number, number] => {
    if (target === 'ahead') return [0, 5];
    const [x, y, z] = sub(body.local(at(target, t)), headOf(body));
    const most = poise ? 118 : 82; // 回头看：头转到头，肩膀接着转
    return [Math.max(-most, Math.min(most, (Math.atan2(x, z) * 180) / Math.PI)), Math.max(-50, Math.min(55, (-Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI))];
  };
  const turnTo = (a: [number, number], b: [number, number], u: number): [number, number] => [smooth(a[0], b[0], u), smooth(a[1], b[1], u)];
  const nods = keys.flatMap((key, i) => (key.nod ? [{from: times[i]!, yes: key.nod === 'yes'}] : []));

  // 眨眼：隔几秒一次，头转得多的时候也眨一下
  const random = seededRandom(seed + 7);
  const blinks: number[] = [];
  for (let t = random() * 2.5 + 0.4; t < timeline.total + 3; t += 1.9 + random() * 2.9) blinks.push(t);
  let turns: number[] | undefined;
  const blinkAt = (t: number) => {
    turns ??= looks.flatMap((row, i) => {
      if (!i) return [];
      const [body, from] = [bodyAt(row.from), row.from];
      return Math.abs(angles(row.value, from, body)[0] - angles(looks[i - 1]!.value, from, body)[0]) > 28 ? [from + 0.06] : [];
    });
    return [...blinks, ...turns].reduce((shut, from) => Math.max(shut, ease(from, from + 0.07, t) * (1 - ease(from + 0.1, from + 0.22, t))), 0);
  };
  /** 眼睛每隔一会儿轻轻跳一下，盯着人看也不发直 */
  const dart = (t: number, axis: number) => {
    const n = (t + phase) / 0.87;
    const of = (i: number) => (seededRandom(seed + i * 13 + axis)() - 0.5) * 0.14;
    return mix(of(Math.floor(n) - 1), of(Math.floor(n)), ease(0, 0.07, n - Math.floor(n)));
  };

  // ------------------------------------------------ 手
  const takes = keys.flatMap((key, i) => (['left', 'right'] as const).flatMap((name, side) => {
    const reach = key[name];
    if (!reach || reach === 'rest' || !reach.take) return [];
    const what = reach.take;
    const given = keys.findIndex((later, k) => k > i && [later.left, later.right].some(one => one && one !== 'rest' && one.drop === what));
    return [{what, side: side as 0 | 1, thick: reach.thick, from: times[i]! + (key.takes ?? 0.75), to: given < 0 ? Infinity : times[given]! + (keys[given]!.takes ?? 0.75)}];
  }));
  const REST: Reach = {hand: 'loose'};
  const arms = (['left', 'right'] as const).map((name, side) => column<Reach>(key => {
    const reach = key[name];
    if (!reach || reach === 'rest') return reach && REST;
    const now = timeline.when(key.beat, key.at, key.later);
    const holding = takes.find(one => one.side === side && now >= one.from - 0.75 && now < one.to);
    return holding && !reach.hand ? {hand: 'grip', thick: holding.thick, ...reach} : reach; // 手里有东西就一直握着
  }, REST, 0.75, true));
  const grips = (reach: Reach) => (reach.hand ?? (reach.to ? 'grip' : 'loose')) === 'grip';
  const palmFor = (reach: Reach, side: number, t: number, body: Body, onChest: (p: V3) => V3): Palm => {
    const s = side ? -1 : 1;
    const shoulder = onChest(mirror(m.shoulder, side));
    if (!reach.to && !reach.near) {
      const swing = body.feet[1 - side]!.at[2] * 1.05 * body.stand * (1 - body.rest);
      // 一条胳膊几乎直着，另一条肘弯一点、手靠前，两边不对称才像人
      const which = side === rested ? 0 : 1, slack = mix(m.slack, poise?.bent[which] ?? m.slack, body.rest), ahead = m.hang[2] + (poise?.ahead[which] ?? 0) * body.rest;
      const hang: Palm = {to: add(add(shoulder, scale(unit([m.hang[0] * s, m.hang[1], ahead]), m.upper + m.fore * slack + m.hand * 0.4)), [0, swing * swing * 1.2, swing]), fingers: unit([0.05 * s, -1, 0.25 + 2.2 * swing]), palm: unit([-s, 0, -0.3]), firm: mix(0.85, 0.6, body.rest), curl: mix(22, side === rested ? 24 : 32, body.rest)};
      const lap: Palm = {to: [s * 0.108 * G, body.hips[1] + m.hip[1] + 0.09 * G, body.hips[2] + 0.72 * m.thigh], fingers: unit([-0.12 * s, -0.2, 1]), palm: [0, -1, 0], firm: 1, curl: 16};
      const u = ease(0.15, 0.7, body.up);
      const base = u >= 1 ? hang : u <= 0 ? lap : settle(lap, hang, u);
      return body.low ? settle(base, {...lap, to: add(lap.to, [0, 0.16 * m.thigh, 0.1 * m.thigh])}, body.low) : base; // 蹲着手搭膝盖
    }
    const p = reach.to ? body.local(at(reach.to, t)) : onChest(add([0, 0.8 * B, 0], at(reach.near!, t)));
    const flat: V3 = [p[0] - shoulder[0], 0, p[2] - shoulder[2]];
    const front = unit(along(flat, [0, 0, 1], 0.04));
    const inward = side ? cross(UP, front) : cross(front, UP);
    const thick = (reach.thick ?? 0.045 * tall) / tall;
    const hand = reach.hand ?? (reach.to ? 'grip' : 'loose');
    if (hand === 'point') { // 指过去：胳膊朝那儿伸出去，不是走到那儿
      const way = unit(sub(p, shoulder)), long = Math.min(Math.hypot(...sub(p, shoulder)), (m.upper + m.fore) * 0.985 + 0.48 * m.hand);
      return {to: along(shoulder, way, long), fingers: way, palm: unit(along(inward, UP, -0.7)), firm: 1, curl: reach.curl ?? 84, poke: 1};
    }
    const [fingers, palm, curl]: [V3, V3, number] = {
      grip: [unit(along(front, inward, 0.2)), unit(along(inward, front, -0.2)), Math.max(20, 62 - thick * 420)] as [V3, V3, number],
      flat: [unit(along(front, inward, 0.35)), [0, -1, 0] as V3, 9] as [V3, V3, number],
      up: [unit(along(front, inward, 0.25)), UP, 16] as [V3, V3, number],
      front: [unit([0.12 * s, 1, -0.05]), [0, 0, 1] as V3, 4] as [V3, V3, number],
      self: [unit(along([0, 0.5, 0], inward, 1)), unit([-0.2 * s, 0, -1]), 18] as [V3, V3, number],
      loose: [front, inward, 20] as [V3, V3, number],
    }[hand as Exclude<typeof hand, 'point'>];
    return {to: hand === 'grip' ? along(p, palm, -thick) : p, fingers, palm, firm: hand === 'loose' ? 0 : 1, curl: reach.curl ?? curl};
  };
  /** 手从一处到另一处：往上够是先抬后伸，往下放是先收后落，不会从桌子、身子里穿过去。握之前先张开，放手以后停一停才走 */
  const settle = (a: Palm, b: Palm, u: number, from = REST, to = REST): Palm => {
    const [held, holds] = [grips(from), grips(to)];
    if (held && !holds) u = clamp01((u - 0.16) / 0.84);
    const rising = ease(-0.05, 0.05, b.to[1] - a.to[1]);
    const [side, high] = [mix(ease(0, 0.86, u), ease(0.14, 1, u), rising), mix(ease(0.16, 1, u), ease(0, 0.8, u), rising)];
    const w = ease(0.05, 0.9, u);
    const open = held === holds ? 0 : holds ? ease(0, 0.4, u) * (1 - ease(0.8, 1, u)) : 0;
    const fingers = unit(mix3(a.fingers, b.fingers, w));
    const flip = w * (1 - w) * (1 - dot(a.palm, b.palm)); // 掌心要翻个面时从旁边翻过去
    return {
      to: [mix(a.to[0], b.to[0], side), mix(a.to[1], b.to[1], high), mix(a.to[2], b.to[2], side)],
      fingers, palm: unit(along(mix3(a.palm, b.palm, w), cross(fingers, a.palm), 0.5 * flip)),
      firm: mix(a.firm, b.firm, w), poke: mix(a.poke ?? 0, b.poke ?? 0, w), curl: mix(mix(a.curl, b.curl, holds && !held ? ease(0.8, 1, u) : ease(0, 0.3, u)), 4, open),
    };
  };

  const moods = column<Face>(key => (key.mood === undefined ? undefined : typeof key.mood === 'string' ? MOODS[key.mood] : {...MOODS.calm, ...key.mood}), MOODS.calm, 0.3);

  /** 头朝哪、多高。发梢晚一拍才跟上，停下来再晃一下 */
  const heading = (t: number): V3 => { const body = bodyAt(t), [yaw, pitch] = fold(looks, t, row => angles(row, t, body), turnTo, 0.08, 0.45); return [pitch * 0.68 + 160 * body.hips[1], body.facing + body.bend[1] + yaw * 0.88, 0]; };
  const trailAt = (t: number): [number, number] => {
    const [a, b, c, d] = [0, 0.1, 0.22, 0.36].map(late => heading(t - late)) as [V3, V3, V3, V3];
    return [0, 1].map(k => 15 * Math.tanh((0.7 * wrap(b[k]! - a[k]!) + 0.4 * wrap(c[k]! - b[k]!) - 0.35 * wrap(d[k]! - c[k]!)) / 15)) as [number, number];
  };
  const loose = look.hair !== undefined && look.hair in CUTS;

  const stance = (t: number): Stance => {
    const body = bodyAt(t);
    const [eyes, neck, trunk] = [[0, 0.13], [0.08, 0.45], [0.22, 1]].map(([late, takes]) => fold(looks, t, row => angles(row, t, body), turnTo, late, takes)) as [[number, number], [number, number], [number, number]];
    const bend: V3 = [body.bend[0] + trunk[1] * 0.06, body.bend[1] + Math.max(-15, Math.min(15, trunk[0] * 0.19)) + (poise ? Math.sign(trunk[0]) * Math.max(0, Math.abs(trunk[0]) - 55) * 0.55 : 0), body.bend[2]];
    // 够不着就往前探一点身子
    const {onChest} = frameOf(body, bend);
    const palms = (chest: (p: V3) => V3) => [0, 1].map(side => fold(arms[side]!, t, reach => palmFor(reach, side, t, body, chest), settle)) as [Palm, Palm];
    palms(onChest).forEach(({to, fingers, firm}, side) => {
      const over = Math.max(0, Math.hypot(...sub(along(to, fingers, -0.5 * m.hand * firm), onChest(mirror(m.shoulder, side)))) - (m.upper + m.fore) * mix(1.2, 0.94, firm));
      bend[0] += Math.min(26 + 22 * body.low, over * 190);
      bend[1] += Math.min(16, over * 130) * (side ? 1 : -1);
    });
    const {sway, onChest: chest} = frameOf(body, bend);
    let [pitch, yaw] = [neck[1] * 0.68 + 0.7 * wave(t, 3.9, 0.7), neck[0] * 0.88 + 1.1 * wave(t, 4.7, 0.4)];
    for (const {from, yes} of nods) {
      const swing = Math.sin(((t - from) / 0.44) * 2 * Math.PI) * ease(from, from + 0.12, t) * (1 - ease(from + 0.5, from + 1, t));
      if (yes) pitch += 9 * swing; else yaw += 13 * swing;
    }
    const see = (off: number, most: number) => Math.max(-1, Math.min(1, off / most));
    return {
      at: body.here, turn: body.facing, hips: body.hips, sway, bend,
      head: [pitch, yaw, fold(tilts, t, v => v, smooth) + 0.6 * wave(t, 6.1, 0.9)],
      gaze: [see(eyes[0] - yaw, 27) + dart(t, 0), see(pitch - eyes[1], 22) + dart(t, 1) * 0.6],
      blink: blinkAt(t),
      face: fold(moods, t, face => face, (a, b, u) => mixFace([[a, 1 - ease(0, 1, u)], [b, ease(0, 1, u)]])),
      hands: palms(chest), feet: [body.feet[0]!, body.feet[1]!],
      breath: wave(t, 3.6), ...(loose ? {trail: trailAt(t)} : {}),
    };
  };
  return Object.assign(stance, {head, takes});
}
