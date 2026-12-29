/**
 * 把 beats 里的节拍和旁白换算成「第几秒」，再按片子的需要选镜头的走法：
 *   createRig    一组机位连成一条不断的线
 *   createShots  一张镜头表，到点就换；怎么换写一个词，见 enter.ts
 *   也可以都不用，自己写 cameraAt(t)
 *
 * 只有一条规矩：全部是时间的纯函数，不保存上一帧的状态。
 * 渲染会从任意一帧开始，也会把一部片拆成几段同时渲染，存了状态就会对不上。
 */
import {sidesOf} from './enter';
import {frameOf} from './frame';
import {axes, dot, less, matchTo, zoom, type Sides, type Spot} from './joins';
import {add, clamp01, curve, curve3, ease, mix, mix3, scale, type V3} from './maths';
import type {CameraKey, CameraPose, Framing, Light, LightKey, Path, Shot, Story, When, World} from './types';

export type Timeline = ReturnType<typeof createTimeline>;

/** changes 只写要改的那几段，其余用 beats 里的时长 */
export function createTimeline(story: Story, changes: Record<string, number> = {}) {
  const start: Record<string, number> = {};
  const seconds: Record<string, number> = {};
  let total = 0;
  for (const beat of story.beats) {
    start[beat.id] = total;
    seconds[beat.id] = changes[beat.id] ?? beat.seconds;
    total += seconds[beat.id]!;
  }
  /**
   * 某一段走到百分之 u 时是第几秒。id 写数字就是第几句旁白，u 写字就是念到它的那一刻：when('stay', 0.3)、when(3, '碎了')、when(3, 1)
   * later 是再晚几秒，负数是提前。一句里有几处一样的字，不写取第一处，第二处写 when(3, '碎了#2')
   */
  const when = (id: string | number, u: number | string = 0, later = 0): number => {
    if (typeof id === 'number') return spoken(id, u) + later;
    if (start[id] === undefined) throw new Error(`beats 里没有「${id}」这一段`);
    if (typeof u === 'string') throw new Error(`「${id}」是一段，不是一句旁白。要写到字，beat 写第几句：${u}`);
    return start[id] + seconds[id]! * u + later;
  };
  /** 每句旁白第几秒开口、多长。有录音的照录音，没有的照 narration 里估的 */
  const lines = story.narration.map((line, i, all) => {
    const same = (one: {text: string}) => plain(one.text) === plain(line.text);
    const takes = story.voice?.filter(same) ?? [], made = takes[takes.length - all.slice(i).filter(same).length];   // 同一句话说了几遍就按先后对；录音比句子多，是重配过，取后面的
    return {...line, start: when(line.beat) + line.offset, seconds: made?.seconds ?? line.seconds, words: made?.words};
  });
  /** 一句里不止一处、又没写要第几处的字。plan.mjs 和拍图会把它们说出来 */
  const doubts = new Set<string>();
  const spoken = (n: number, u: number | string): number => {
    const line = lines[n - 1];
    if (!line) throw new Error(`旁白没有第 ${n} 句，一共 ${lines.length} 句，从 1 数`);
    if (typeof u === 'number') return line.start + line.seconds * u;
    let said = '';
    const at: number[] = [];   // 每个字从第几秒念起。还没有录音，就当匀速念
    for (const [word, from] of line.words ?? [[line.text, 0] as const]) {
      const letters = plain(word);
      said += letters;
      for (let i = 0; i < letters.length; i += 1) at.push(line.words ? from : (line.seconds * i) / letters.length);
    }
    const [text, nth] = u.split(/#(?=\d+$)/) as [string, string?], letters = plain(text), spots: number[] = [];
    for (let i = letters ? said.indexOf(letters) : -1; i >= 0; i = said.indexOf(letters, i + 1)) spots.push(i);
    if (!spots.length) throw new Error(`第 ${n} 句里没有「${text}」。这一句念的是：${said}`);
    const found = spots[Number(nth ?? 1) - 1];
    if (found === undefined) throw new Error(`第 ${n} 句里只有 ${spots.length} 处「${text}」，没有第 ${nth} 处，从 1 数。这一句念的是：${said}`);
    if (!nth && spots.length > 1) doubts.add(`第 ${n} 句里有 ${spots.length} 处「${text}」，取的是第 1 处。要第 2 处就写「${text}#2」；就是要第 1 处，写「${text}#1」不再提醒`);
    return line.start + at[found]!;
  };
  return {story, start, seconds, total, lines, when, doubts};
}
/** 比对文字时不看标点、空格和大小写 */
const plain = (text: string) => text.replace(/[\s\p{P}]/gu, '').toLowerCase();

export const keyTimes = (timeline: Timeline, keys: When[], name: string) => {
  const list = keys.map(key => timeline.when(key.beat, key.at, key.later));
  list.forEach((time, i) => {
    if (i && time <= list[i - 1]!) throw new Error(`${name} 第 ${i + 1} 行没有排在上一行后面`);
  });
  return list;
};

/** 机位表里没写 look、fov 的，照上一行补齐 */
export function filled<K extends CameraKey>(keys: K[]) {
  let last = {look: [0, 0, 0] as V3, fov: 35};
  return keys.map(key => ({...key, ...(last = {look: key.look ?? last.look, fov: key.fov ?? last.fov})}));
}

/** 镜头停着时每秒还漂多少：看着的东西有多远，就漂那么远的千分之四。再多像在慢慢滑，一点不漂又像死机了 */
export const DRIFT = 0.004;
/** 走一截路，u 是时间过了几成，返回路走了几成：先一路加快，最后 land 成刹住，快慢是一个鼓包，没有匀速推的那一截。start 是起步时的快慢，0 是从停着起步，1 是顺着上一截的速度走 */
export function glide(u: number, land: number, start = 0) {
  const top = 2 - start * (1 - land), half = (x: number) => x * x * x * (1 - x / 2), x = u / (1 - land);
  return x < 1 ? (1 - land) * (start * x + (top - start) * half(x)) : 1 - top * land * half(clamp01((1 - u) / land));
}
/** 刹住占这一截的几成。不写 land 时：过门、切镜头的，最后 1.6 秒才刹住，短的对半开，这样有劲；一个地方里走，四成就到最快，剩下六成慢慢收，这样才顺 */
const landing = (land: number | undefined, long: number, start: number, rush = true) => Math.min(Math.max(0.2, land ?? (rush ? Math.min(1.6, long / 2) : 0.6 * long)) / long, start ? 0.65 : 0.85);
/**
 * 停得住、收得稳，几张机位表都用它。写了 hold 的一行拆成「到了」和「该走了」两刻，曲线照 rows 排；
 * 去问曲线之前先过一遍 pace(t)：路线不变，只是走到停的那一行时，最后 land 秒收完。rush 是冲过来的（过一扇门），收得急
 */
export function pauses(when: number[], keys: {hold?: number; land?: number; rush?: boolean}[], total: number) {
  const rows = keys.flatMap((key, i) => {
    const here = {key: i, at: when[i]!, late: 0}, next = when[i + 1];
    const stay = Math.min(key.hold ?? 0, next === undefined ? total + 0.2 - here.at : next - here.at - 0.4);   // 至少留 0.4 秒去走下一截
    return stay > 0 ? [here, {key: i, at: here.at + stay, late: stay}] : [here];
  });
  const pace = (t: number) => {
    const i = rows.findIndex(row => t < row.at), to = rows[i], from = rows[i - 1];
    if (!to || !from || to.late || rows[i + 1]?.key !== to.key) return t;
    const long = to.at - from.at, start = from.late ? 0 : 1;
    // 曲线自己走到头也会慢下来，倒推回去：要走到这么多，照它原来的走法是几成
    const {land, rush = false} = keys[to.key]!, want = glide((t - from.at) / long, landing(land, long, start, rush), start);
    let [a, b] = [0, 1];
    for (let k = 0; k < 40; k += 1) { const x = (a + b) / 2; if (start * x * (1 - x) ** 2 + x * x * (3 - 2 * x) < want) a = x; else b = x; }
    return from.at + a * long;
  };
  return {rows, at: rows.map(row => row.at), pace};
}

/**
 * 连续镜头：过每个机位，速度不断；写了 hold 的那一行停几秒再走。
 * 一口气从针尖拉到全身，远近差十倍以上时加 {times: true}：远近按倍数走，拉起来才匀，不会一下子就远了。差上千倍用 zoom.ts 的 createLogRig。
 * 机位想写成“看哪、离多远、从哪边、多高”：eye: add(look, scale(sunAt(多高, 哪边), 多远))，哪边 180 是正前方，150 是往画面右边绕 30 度
 */
export function createRig(timeline: Timeline, table: CameraKey[], {times = false} = {}) {
  const keys = filled(table), {rows, at, pace} = pauses(keyTimes(timeline, keys, '机位表'), keys, timeline.total);
  const eyes = rows.map(({key, late}) => late ? add(keys[key]!.eye, scale(driftOf(keys, key), late)) : keys[key]!.eye);
  const look = curve3(at, rows.map(({key}) => keys[key]!.look));
  const byTimes = () => {
    const away = eyes.map((spot, i) => less(spot, keys[rows[i]!.key]!.look)), side = curve3(at, away.map(v => scale(v, 1 / Math.hypot(...v)))), far = curve(at, away.map(v => Math.log(Math.hypot(...v))));
    return (t: number) => { const way = side(t); return add(look(t), scale(way, Math.exp(far(t)) / Math.hypot(...way))); };
  };
  const eye = times ? byTimes() : curve3(at, eyes);
  const fov = curve(at, rows.map(({key}) => keys[key]!.fov));
  if (!keys.some(key => key.roll)) return (exact: number): Framing => { const t = pace(exact); return {eye: eye(t), look: look(t), fov: fov(t)}; };
  const roll = curve(at, rows.map(({key}) => keys[key]!.roll ?? 0));
  return (exact: number): Framing => { const t = pace(exact); return {eye: eye(t), look: look(t), fov: fov(t), up: tilted(eye(t), look(t), roll(t))}; };
}
/** 停下以后顺着来的方向每秒漂多少；第一行就停的，朝下一行漂 */
function driftOf(keys: {eye: V3; look: V3}[], i: number): V3 {
  const {eye, look} = keys[i]!, way = keys[i - 1] ? less(eye, keys[i - 1]!.eye) : less(keys[i + 1]?.eye ?? eye, eye);
  return scale(way, (DRIFT * Math.hypot(...less(look, eye))) / (Math.hypot(...way) || 1));
}

/** 机身往右压 degrees 度时，画面的上方朝哪 */
export function tilted(eye: V3, look: V3, degrees: number): V3 {
  const a = (degrees * Math.PI) / 180;
  const [x, z] = [look[0] - eye[0], look[2] - eye[2]];
  const side = Math.sin(a) / (Math.hypot(x, z) || 1);
  return [-z * side, Math.cos(a), x * side];
}

const spotOf = (size: number | Spot, at: V3): Spot => typeof size === 'number' ? {at, size} : size;
/** 主体伸出画面时，往里挪到放得下的地方，太大就收一点：接过来的那样东西才是完整的 */
function fitted(pose: Framing, {at, size}: Spot, aspect: number): Spot {
  const {ahead, right, above} = axes(pose), offset = less(at, pose.eye), half = dot(offset, ahead) / zoom(pose.fov);
  const big = Math.min(size, 0.8 * half * Math.min(1, aspect)), room = (long: number) => Math.max(0, 0.9 * half * long - big);
  const [x, y] = [[right, aspect], [above, 1]].map(([side, long]) => {
    const far = dot(offset, side as V3), most = room(long as number);
    return scale(side as V3, Math.min(most, Math.max(-most, far)) - far);
  });
  return {at: add(at, add(x!, y!)), size: big};
}
/** 这一刻是镜头表的哪一行：行里自己加的东西（哪个场景、哪句字幕）都在，再加走到几成 u、进来几秒 age、还剩几秒 left */
export type ShotNow<S> = S & {shot: number; u: number; age: number; left: number};
export type Shots<S extends Shot = Shot> = ((t: number, seenFrom?: number) => CameraPose) & {at(t: number): ShotNow<S>};
/**
 * 镜头表：到点就换。换的时候怎么接，行里写一个词 enter，不写就是硬切，有哪些词看 enter.ts。
 * 帧号先取整，切点才不会差一帧。一行里可以放自己的东西，用 shots.at(t) 取回来，场景、光、字幕照它换。
 */
export function createShots<S extends Shot>(timeline: Timeline, shots: S[], fps = 30): Shots<S> {
  const at = keyTimes(timeline, shots, '镜头表').map(time => Math.round(time * fps) / fps);
  const long = (i: number) => (at[i + 1] ?? timeline.total) - at[i]!;
  const rowAt = (t: number) => {
    let shot = 0;
    while (shot < shots.length - 1 && t + 1e-4 >= at[shot + 1]!) shot += 1;
    return shot;
  };
  const frames = shots.map(({from, to}) => ({from, to: to ?? from})), {width, height} = frameOf(timeline.story);
  const raw = (shot: number, t: number): CameraPose => {
    const {from, to} = frames[shot]!, {up = [0, 1, 0], soft = 0, hold = 0, land} = shots[shot]!;
    const go = hold ? Math.max(0.4, long(shot) - hold) : long(shot), gone = t - at[shot]!, even = clamp01(gone / go), way = Math.hypot(...less(to.eye, from.eye));
    const u = hold ? glide(even, landing(land, go, 1 - soft), 1 - soft) + (way ? (Math.max(0, gone - go) * DRIFT * Math.hypot(...less(to.look, to.eye))) / way : 0) : soft ? mix(even, ease(0, 1, even), soft) : even;
    const pose: CameraPose = {eye: mix3(from.eye, to.eye, u), look: mix3(from.look, to.look, u), fov: mix(from.fov, to.fov, u), up, shot};
    if (from.roll || to.roll) pose.up = tilted(pose.eye, pose.look, mix(from.roll ?? 0, to.roll ?? 0, u));
    if (from.near) pose.near = from.near;
    if (from.far) pose.far = from.far;
    const {enter} = shots[shot]!;
    if (enter && shot) pose.enter = typeof enter === 'string' ? enter : enter.by;
    return pose;
  };
  const sides = shots.map(({enter}, i): Sides | undefined => {
    if (!enter || !i) return undefined;
    const was = raw(i - 1, at[i]!);
    if (typeof enter === 'object' && enter.by === 'match') {
      // 先对上位置和大小，再走到原来写的机位
      const {from, to} = shots[i]!, [x, y, z] = less(from.look, from.eye);
      const view = {yaw: (Math.atan2(x, -z) * 180) / Math.PI, pitch: (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI, fov: from.fov};
      frames[i] = {from: {...from, ...matchTo(was, fitted(was, spotOf(enter.was, was.look), width / height), spotOf(enter.now, from.look), view)}, to: to ?? from};
      return undefined;
    }
    // 一个镜头两头都要接时，各占一半
    const room = (row: number, busy: unknown) => long(row) * (busy ? 0.5 : 0.85);
    return sidesOf(enter, at[i]!, was, raw(i, at[i]!), [room(i - 1, i > 1 && shots[i - 1]!.enter), room(i, shots[i + 1]?.enter)]);
  });
  const camera = (t: number, seenFrom = t) => {
    const seen = rowAt(seenFrom), shot = sides[seen] ? seen : rowAt(t);
    const pose = sides[shot]?.after(raw(shot, t), t - at[shot]!) ?? raw(shot, t);
    return sides[shot + 1]?.before(pose, t - at[shot + 1]!) ?? pose;
  };
  return Object.assign(camera, {
    at(t: number) {
      const shot = rowAt(t), age = Math.max(0, t - at[shot]!);
      return {...shots[shot]!, shot, u: clamp01(age / long(shot)), age, left: Math.max(0, long(shot) - age)};
    },
  });
}

/** 天光：几个时刻之间平滑过渡。azimuth 是主光从正前方（-z）往右偏多少度，整片不变，方向感才稳 */
export function createDaylight(timeline: Timeline, keys: LightKey[], azimuth: number) {
  const at = keyTimes(timeline, keys, '天光表');
  const height = curve(at, keys.map(key => key.sun));
  const fog = curve(at, keys.map(key => key.fog));
  const color = (pick: 'sunColor' | 'zenith' | 'horizon' | 'glow') => curve3(at, keys.map(key => key[pick]));
  const colors = {sunColor: color('sunColor'), zenith: color('zenith'), horizon: color('horizon'), glow: color('glow')};
  return (t: number): Light => ({
    sun: sunAt(height(t), azimuth), fog: fog(t),
    sunColor: colors.sunColor(t), zenith: colors.zenith(t), horizon: colors.horizon(t), glow: colors.glow(t),
  });
}
/**
 * 室外的光，只写几点钟：5.8 日出、9 上午、12.5 正午、17 傍晚、18.4 日落、19.2 天黑透之前、21 月夜。
 *   lightAt: t => hourLight(mix(16.5, 18.2, t / timeline.total), 60)
 * azimuth 和上面一样，是太阳（夜里是月亮）从正前方往右偏多少度。height 是镜头离地几米，站得高头顶的天更深。
 */
export function hourLight(hour: number, azimuth: number, height = 0): Light {
  const high = Math.min(1, Math.max(0, height) / 6000);
  const [zenith, horizon] = [HOUR.zenith(hour), HOUR.horizon(hour)];
  return {
    sun: sunAt(HOUR.sun(hour), azimuth), sunColor: HOUR.sunColor(hour), glow: HOUR.glow(hour), horizon, fog: 0,
    zenith: [zenith[0] * mix(1, 0.3, high), zenith[1] * mix(1, 0.4, high), zenith[2] * mix(1, 0.6, high)],
  };
}
const HOURS: [hour: number, sun: number, sunColor: V3, zenith: V3, horizon: V3, glow: V3][] = [
  [0, 38, [0.17, 0.25, 0.4], [0.006, 0.0105, 0.023], [0.02, 0.031, 0.056], [0.02, 0.03, 0.05]],
  [4.6, 24, [0.1, 0.15, 0.24], [0.009, 0.016, 0.036], [0.03, 0.043, 0.072], [0.015, 0.02, 0.035]],
  [5.3, 1, [0.12, 0.06, 0.04], [0.032, 0.05, 0.11], [0.34, 0.2, 0.17], [0.3, 0.13, 0.06]],
  [5.8, 4, [1.7, 0.74, 0.3], [0.055, 0.088, 0.18], [0.72, 0.42, 0.28], [0.62, 0.27, 0.1]],
  [7, 14, [2.2, 1.5, 0.95], [0.075, 0.145, 0.3], [0.62, 0.52, 0.46], [0.32, 0.2, 0.1]],
  [9, 34, [2.2, 1.95, 1.62], [0.078, 0.175, 0.38], [0.48, 0.58, 0.7], [0.14, 0.12, 0.08]],
  [12.5, 58, [2.25, 2.12, 1.92], [0.075, 0.18, 0.4], [0.44, 0.58, 0.74], [0.1, 0.09, 0.07]],
  [15.5, 36, [2.25, 1.95, 1.55], [0.075, 0.165, 0.36], [0.5, 0.56, 0.62], [0.16, 0.13, 0.08]],
  [17, 15, [2.35, 1.5, 0.85], [0.07, 0.125, 0.26], [0.68, 0.5, 0.38], [0.42, 0.24, 0.1]],
  [18.4, 4, [2.1, 0.82, 0.28], [0.045, 0.066, 0.15], [0.74, 0.35, 0.19], [0.8, 0.3, 0.09]],
  [18.9, 0.8, [0.14, 0.05, 0.03], [0.026, 0.038, 0.095], [0.34, 0.17, 0.14], [0.34, 0.12, 0.05]],
  [19.6, 24, [0.1, 0.15, 0.24], [0.009, 0.016, 0.036], [0.03, 0.043, 0.072], [0.015, 0.02, 0.035]],
  [24, 38, [0.17, 0.25, 0.4], [0.006, 0.0105, 0.023], [0.02, 0.031, 0.056], [0.02, 0.03, 0.05]],
];
const hours = HOURS.map(row => row[0]);
const HOUR = {
  sun: curve(hours, HOURS.map(row => row[1])), sunColor: curve3(hours, HOURS.map(row => row[2])),
  zenith: curve3(hours, HOURS.map(row => row[3])), horizon: curve3(hours, HOURS.map(row => row[4])), glow: curve3(hours, HOURS.map(row => row[5])),
};
/** 主光的方向：高度角和方位角，单位度 */
export function sunAt(height: number, azimuth: number): V3 {
  const h = (height * Math.PI) / 180;
  const a = (azimuth * Math.PI) / 180;
  return [Math.cos(h) * Math.sin(a), Math.sin(h), -Math.cos(h) * Math.cos(a)];
}

/** 主角可以急停，镜头要有惯性：取前后一小段时间的平均位置 */
export function smoothed(at: (t: number) => V3, total: number, reach = 0.17) {
  return (t: number): V3 => {
    let sum: V3 = [0, 0, 0];
    let weight = 0;
    for (let i = -5; i <= 5; i += 1) {
      const w = Math.exp(-(i * i) / 9);
      sum = add(sum, scale(at(Math.min(total, Math.max(0, t + (i * reach) / 5))), w));
      weight += w;
    }
    return scale(sum, 1 / weight);
  };
}

/** 镜头跟着一个主角走：机位 = 主角的平滑位置 + 机位表里的偏移 */
export function follow(timeline: Timeline, rig: (t: number) => Framing, subjectAt: (t: number) => V3) {
  const subject = smoothed(subjectAt, timeline.total);
  return (t: number): CameraPose => {
    const at = subject(t);
    const frame = rig(t);
    return {eye: add(at, frame.eye), look: add(at, frame.look), up: frame.up ?? [0, 1, 0], fov: frame.fov};
  };
}

const paths = new WeakMap<object, Map<string, Path>>();
/** 同一组时长只算一次 */
export function pathFor<P extends Path>(world: World<P>, beats: Record<string, number>): P {
  let known = paths.get(world);
  if (!known) paths.set(world, (known = new Map()));
  const key = JSON.stringify(beats);
  let path = known.get(key) as P | undefined;
  if (!path) known.set(key, (path = world.createPath(createTimeline(world.story, beats))));
  return path;
}
