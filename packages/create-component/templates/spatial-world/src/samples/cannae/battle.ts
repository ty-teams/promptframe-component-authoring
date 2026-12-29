/** 每个木块在哪一刻挪到哪里。一步走 0.4 秒，走完就停，直到下一步。 */
import {ease, mix, seededRandom, type V3} from '../../stage/maths';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {Light, Path} from '../../stage/types';
import {FIELD, LAMP, RIDE, ROUTE, story, TAKE} from './story';
import {createTake} from './take';

const STEP = 0.4;
/** 冲散罗马骑兵时，队头走到路线的哪里 */
const CHARGE = 2.75;
export type Side = 'red' | 'black';
type Move = {time: number; x: number; z: number; turn?: number; /** 被撞倒 */ fallen?: number};
export type Unit = {side: Side; horse: boolean; /** 哪一刻落到桌上 */ set: number; lag: number; skew: number; moves: Move[]};

/** 迦太基中央那道弓：bulge 大于 0 往北（往前）鼓，小于 0 往南凹 */
const bow = (x: number, bulge: number) => 1.55 - bulge * Math.max(0, 1 - (x / 2.42) ** 2);

export function createUnits({when}: Pick<Timeline, 'when'>): Unit[] {
  const random = seededRandom(216);
  const units: Unit[] = [];
  const add = (side: Side, horse: boolean, set: number, lag: number, moves: Move[]) =>
    units.push({side, horse, set, lag: lag + random() * 0.05, skew: (random() - 0.5) * 0.05, moves});
  const press = [when('press', 0.1), when('press', 0.38), when('press', 0.68)] as const, squeeze = when('press', 0.9);

  // 罗马步兵：16 列 5 排，越往前越挤
  for (let row = 0; row < 5; row += 1) {
    for (let column = 0; column < 16; column += 1) {
      const c = column - 7.5;
      const at = (time: number, pitch: number, front: (x: number) => number, depth: number): Move =>
        ({time, x: FIELD + c * pitch, z: front(c * pitch) - 0.25 - row * depth});
      add('red', false, when('order', 0.2 + row * 0.07), row * 0.045, [
        at(0, 0.5, () => -0.1, 0.27),
        at(press[0], 0.45, () => bow(0, 0.75), 0.26),
        at(press[1], 0.4, x => bow(x, 0.05), 0.24),
        at(press[2], 0.35, x => bow(x, -0.75), 0.225),
        at(squeeze, 0.34, x => bow(x, -0.8), 0.215),
        at(when('turn', 0.64), 0.33, x => bow(x, -0.8), 0.21),
      ]);
    }
  }
  // 迦太基中央：凯尔特人和伊比利亚人，两排
  for (let row = 0; row < 2; row += 1) {
    for (let column = 0; column < 12; column += 1) {
      const x = (column - 5.5) * 0.44;
      const at = (time: number, bulge: number): Move => ({time, x: FIELD + x, z: bow(x, bulge) + row * 0.24, turn: -Math.atan(bulge * x * 0.34)});
      add('black', false, when('order', 0.6), Math.abs(x) * 0.03, [
        at(0, 0.75), at(press[1], 0.05), at(press[2], -0.75), at(squeeze, -0.8),
      ]);
    }
  }
  // 两翼的非洲步兵：先站成纵深，等罗马人陷进来再转身
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i += 1) {
      const file = i % 2;
      const row = Math.floor(i / 2);
      add('black', false, when('order', 0.68), row * 0.05, [
        {time: 0, x: FIELD + side * (3.15 + file * 0.38), z: 1.6 + row * 0.25},
        {time: when('turn', 0.3), x: FIELD + side * (3.5 + file * 0.25), z: 0.2 + row * 0.38, turn: Math.PI / 2},
        {time: when('turn', 0.64), x: FIELD + side * (2.94 + file * 0.25), z: 0.2 + row * 0.38, turn: Math.PI / 2},
      ]);
    }
  }
  // 河边：迦太基重骑兵六块，对罗马骑兵两块。冲散了对面以后不停，沿着 ROUTE 一步一步绕到背后
  for (let i = 0; i < 6; i += 1) {
    const [side, row] = [(i % 2) * 0.4 - 0.2, Math.floor(i / 2)];
    const at = (time: number, s: number): Move => ({time, ...ROUTE.at(s - row * 0.32, side)});
    add('black', true, when('order', 0.76), row * 0.05, [
      at(0, 0.62), at(when('river', 0.36), CHARGE),
      ...RIDE.map((u, k) => at(when('press', u), mix(CHARGE, ROUTE.long, (k + 1) / RIDE.length))),
      {time: when('turn', 0.72), x: 3.6 + side - row * 0.34, z: -1.9 - side * 0.5, turn: -4.5},
      {time: when('rear', 0.0), x: FIELD + (i - 2.5) * 0.84, z: -0.9, turn: -Math.PI},
      {time: when('rear', 0.3), x: FIELD + (i - 2.5) * 0.84, z: 0.28 + 0.42 * (1 - ((i - 2.5) / 2.5) ** 2), turn: -Math.PI},
    ]);
  }
  for (let i = 0; i < 2; i += 1) {
    add('red', true, when('order', 0.5), i * 0.04, [
      {time: 0, x: -3.65 + i * 0.4, z: -0.95},
      {time: when('river', 0.46), x: -4.2 + i * 1.3, z: -1.45 - i * 0.12, turn: 0.7 - i * 1.5, fallen: 1},
    ]);
  }
  // 另一翼：努米底亚骑兵四块牵住盟军骑兵四块，等重骑兵绕到，盟军骑兵就散了
  for (let i = 0; i < 4; i += 1) {
    const file = i % 2;
    const row = Math.floor(i / 2);
    add('red', true, when('order', 0.5), i * 0.03, [
      {time: 0, x: 5.55 + file * 0.4, z: -0.65 - row * 0.3},
      {time: when('press', 0.8), x: 7.5 + i * 0.45, z: -2.55 - (i % 3) * 0.36, turn: -0.7 - i * 0.12},
    ]);
    add('black', true, when('order', 0.76), i * 0.03, [
      {time: 0, x: 5.55 + file * 0.4, z: 1.5 + row * 0.3},
      {time: when('river', 0.4), x: 5.55 + file * 0.4, z: -0.05 + row * 0.3},
      {time: when('turn', 0.3), x: 7.0 + i * 0.44, z: -1.55 - (i % 2) * 0.3, turn: -0.6},
    ]);
  }
  return units;
}

export function placeOf(unit: Unit, t: number): {at: V3; rotation: V3; shown: boolean} {
  const first = unit.moves[0]!;
  let {x, z} = first;
  let turn = first.turn ?? 0;
  let fallen = 0;
  for (const move of unit.moves.slice(1)) {
    const u = ease(move.time + unit.lag, move.time + unit.lag + STEP, t);
    x = mix(x, move.x, u);
    z = mix(z, move.z, u);
    turn = mix(turn, move.turn ?? 0, u);
    fallen = mix(fallen, move.fallen ?? 0, u);
  }
  // 从手里放到桌上：最后一小段才落下来
  const drop = 1 - ease(unit.set - 0.1, unit.set, t);
  // 撞倒的先转身、再躺平：转向挪到最后一个角上，木块才是平躺，不会歪立在棱上。往后倒，红的一面朝天
  return {at: [x, 0.085 + drop * 0.7 + fallen * 0.015, z], rotation: [-fallen * Math.PI / 2, (turn + unit.skew) * (1 - fallen), (turn + unit.skew) * fallen], shown: t > unit.set - 0.1};
}

export function createPath(timeline: Timeline) {
  const {when, total} = timeline;
  const units = createUnits(timeline);
  const on = when('lamp', 0.12);
  const off = when('empty', 0.95);
  const take = createTake(timeline, TAKE);
  /** 旧灯：按下去闪一下才亮稳 */
  const lamp = (t: number) => t >= off || t < on ? 0 : t < on + 0.07 ? 0.7 : t < on + 0.17 ? 0.12 : 1;
  const lightAt = (t: number): Light => {
    const k = lamp(t);
    const dim = (color: V3, share: number): V3 => [color[0] * share, color[1] * share, color[2] * share];
    return {sun: sunAt(LAMP.height, LAMP.azimuth), sunColor: dim(LAMP.color, k), zenith: dim(LAMP.room, 0.08 + 0.92 * k), horizon: dim(LAMP.room, k), glow: [0, 0, 0], fog: 0};
  };
  return {
    timeline, units, total, lightAt, ...take,
    /** 红色的木块被拿走，纸上剩下空格 */
    taken: (t: number) => t >= Math.round(when('empty') * 30) / 30 - 1e-4,
    /** 骑兵绕到背后的那一笔 */
    sweep: (t: number) => RIDE.reduce((far, u, k) => mix(far, mix(CHARGE, ROUTE.long, (k + 1) / RIDE.length), ease(when('press', u), when('press', u) + STEP, t)), mix(0, CHARGE, ease(when('river', 0.36), when('river', 0.36) + STEP, t))) / ROUTE.long,
    /** 两翼向内的那两笔 */
    close: (t: number) => ease(when('turn', 0.26), when('turn', 0.46), t),
    shown: (beats: string[], t: number) => beats.some(id => t >= when(id) - 1e-4 && t < when(id, 1) - 1e-4),
    story,
  } satisfies Path & Record<string, unknown>;
}
export type BattlePath = ReturnType<typeof createPath>;
