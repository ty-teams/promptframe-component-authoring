/**
 * 幕表：一部片由几幕组成，一幕一个文件，这里按顺序装起来，写清两幕之间怎么换。
 *
 *   export const world = createFilm({title: '片名', description: '一句话', voice, scenes: [
 *     {scene: chase},                                    // 每一幕是一个 Scene，写在自己的文件里
 *     {scene: inside, enter: {through: marble}},         // 穿过去
 *     {scene: lake, enter: {same: [ribbons, aurora]}},   // 甲就是乙
 *   ]});
 *
 * 一幕是一个点子、一个地方、一种拍法、一个不断开的长镜头，通常十到四十秒，说好几句旁白。它自己带齐：
 *   export const chase: Scene = {
 *     beats: [{id: 'run', seconds: 14, label: '追着弹珠跑'}, {id: 'rest', seconds: 6, label: '停在碗里'}],
 *     narration: [{beat: 'run', offset: .5, seconds: 4, text: '第一句。'}],  words, sound,       // 都可以不写。时刻写自己这几段的名字
 *     createPath: timeline => ({cameraAt: …, lightAt: () => light}),   // 机位表、一条路、镜头表，或者自己写 t => 机位
 *     build: stage => ({objects, update(path, t) {…}, dispose}),       // 这一幕里有什么。path 就是上面那个
 *     grade, air, focus, follow, lens,                                 // 只管这一幕的调色、空气、对焦、主角、透镜
 *   };
 * 每一幕用自己的坐标，多大都行。createPath 拿到的 timeline 里 total 是这一幕演完的那一秒，t 一直是全片第几秒。
 *
 * enter 是怎么换进这一幕，写在这一幕的行里：
 *   不写             接着走：从前一幕的机位一路走到这一幕的机位，走得最快的那一下，前面的世界化成后面的。两幕的坐标当成同一个地方
 *   {same: [甲, 乙]}  接着走，而且前一幕的甲就是这一幕的乙：同一个位置、一样大，只有别的东西换掉。甲乙写 {at, size}，两边量法一样就行
 *   {through: 门}     穿过去。门是前一幕画面里的一块面，写法和 road.ts 的门一样（不写 of）：窗、纸、瞳孔、一滴水。最后一段镜头自己加速冲到门跟前，不用凑机位。
 *                    门在动，写成 t => 门。近了才化开；clear 写 0 的是窗洞，一直看得见外面
 *   {through: 门, spin: 180}   转着穿过去：一边冲一边绕自己的轴往右翻，过门那一下转得最快，落定正好是正的。写度数，负的往左翻，360 是翻一整圈。
 *                    门里那一边先倒着露出来，翻过去就正了。要有个倒过来的由头才好看：水里的倒影、瞳孔里倒着的像、球里的房间，见 samples/transitions/puddle
 *   'whip' 甩过去、'crash' 撞上去、'into' 钻进照片、'out' 从照片里退出来：写法和各项见 enter.ts
 *   {flip: 'left'}   翻牌：整幅画面是一块牌，朝左翻过去，背面就是这一幕，两面都是活的，停下来前晃两下。一件事的两面、同一处换了年代。
 *                    切成许多块写 {flip: {way: 'up', across: [16, 9], from: [.2, .1]}, takes: 2.4}，从哪一点起、一浪一浪翻过去，各项见 boards.ts。
 *                    {flip: {split: true}} 是老车站的翻牌屏：每格从中间折着翻，连翻两三次，后一幕从一块块颜色翻成画，一共 2.6 秒。
 *                    两边机位各走各的，同一处同一个角度最好看。声音自己带（起翻一阵风、落定一声），要自己配就写 quiet: true
 *   {slam: t => ({at, size})}   砸入：这一幕里的一样重东西掉进前一幕的画面，正好在这一幕开头那一刻落地，把前一幕砸成碎块。一锤定音、灾难、大东西登场，一部片一次。
 *                    at、size 是它的中心和半径。它怎么掉、怎么弹写在这一幕自己的 update 里，用 slam.ts 的 dropped。落地那一下镜头会震，shake 写 0 是不震。声音自己带，quiet: true 是不要
 *   {print: t => ({at, face, wide, high})}   贴上来变成纸：前一幕里一样东西的正面朝镜头压过来（倒下来的门、合上的书），正好在换的那一刻贴满画面，它就成了一张白纸，这一幕像墨一样印上去。
 *                    那一面写法和门一样。这一幕头一眼要是一张占满画面的纸或者墙，停半秒再往后退，见 print.ts。声音自己带，quiet: true 是不要
 *   {wash: 'left'}    浪拍过镜头：浪头从左下角扑上来盖满玻璃，水退下去，露出这一幕，玻璃上挂着水珠，一共四秒。船上、海边、雨里，熬过去了、过了很久。
 *                    前一幕最后一秒镜头要往浪里沉，这一幕头三秒别放字，见 wash.ts。声音自己带，quiet: true 是不要
 *   {split: t => 几成}   同一个地方、同一个机位，画面中间一条能推的线：左边是前一幕，右边是这一幕，两边都活着。返回线在画面横向几成处，写 1 是还没露出来，
 *                    推到 0 正好是这一幕开头。先左右晃两下，压向一边停一停，再一把推到头。两幕坐标当成同一处，机位照前一幕的，这一幕接着用同一个机位函数就不跳。只差一样东西最有力
 *   'cut'            特意硬切
 *   ({from, to, at}) => 机位   自己写，from、to 是前后两幕的机位，at 是换的那一秒。joins.ts 里的三个都能直接传
 * takes 是连走带换一共几秒。前三种两边都在动、都是活的；换的时候镜头在走才好看，所以前一幕最后别停死，留一点往前的势头，后一幕第一站也别站着不动。
 *
 * 只画正在演的那一幕，换的那几秒才画两幕。加一幕：新建一个文件，表里加一行。
 */
import type * as THREE from 'three';
import {flipOf, paceOf, startOf, type Flip, type Turning, type Way} from './boards';
import {cinema, PLAIN_LIGHT, studio, type Focus, type Follow} from './cinema';
import {sidesOf, type Enter} from './enter';
import {frameOf, type Frame} from './frame';
import type {Camera, Crash, Spot} from './joins';
import {clamp01, ease, mix, mix3, softEase} from './maths';
import {areaOf, coverOf, frameOfSide, move, quat, spin, through, twice, undo, wavesOf, type Area, type Door, type Opening, type Q, type Turn} from './road';
import {createSets} from './sets';
import {NEAR, type Print, type Printing} from './print';
import {FALL, type Slam, type Slamming} from './slam';
import {COMES, DRIES, type Wash, type Washing} from './wash';
import type {Timeline} from './timeline';
import type {AirSettings, Beat, CameraPose, Grade, Lens, Light, Look, Path, Sound, Stage, Story, V3, Volume, World} from './types';

type Built<P> = {objects: THREE.Object3D[]; front?: THREE.Object3D[]; update(path: P, t: number, height: number): void; resize?(width: number, height: number): void; dispose(): void};
export type Scene<P extends Omit<Path, 'timeline'> = Omit<Path, 'timeline'>> = {
  beats: Beat[]; narration?: Story['narration']; words?: Story['words']; sound?: Partial<Sound>;
  /** 要用的图片、视频、模型、字体，和 world 里的写法一样 */ pictures?: string[]; clips?: string[]; models?: string[]; fonts?: string[];
  createPath(timeline: Timeline): P;
  build(stage: Stage): Built<P & {timeline: Timeline}>;
  grade?: Grade | ((t: number, path: P & {timeline: Timeline}) => Grade); air?: AirSettings;
  focus?: Focus<P & {timeline: Timeline}>; follow?: Follow<P & {timeline: Timeline}>; lens?: Lens<P & {timeline: Timeline}>;
  /** 云烟。一部片只编一种，写在哪一幕就只有那一幕有 */ volume?(stage: Stage): Volume<P & {timeline: Timeline}>;
};
/** 两幕之间的门：和一条路的门一样，只是不用写 of */
export type Gate = Omit<Door, 'of' | 'grown'>;
export type Change = 'cut' | Exclude<Enter, {by: 'match'}> | {takes?: number}
  | {through: Gate | ((t: number) => Gate); takes?: number; /** 边冲边往右翻多少度 */ spin?: number} | {same: readonly [was: Spot, now: Spot]; takes?: number}
  | {flip: Way | Flip; takes?: number; quiet?: boolean}
  | (Slam & {takes?: number; /** 镜头震多狠，不写 1 */ shake?: number; quiet?: boolean})
  | (Print & {takes?: number; quiet?: boolean})
  | (Wash & {takes?: number; quiet?: boolean})
  | {split: number | ((t: number) => number)}
  | ((sides: {from: Camera; to: Camera; at: number}) => Camera | Crash);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = {scene: Scene<any>; /** 怎么换进来，第一幕不用写 */ enter?: Change};
export type FilmPath = Path & {/** 这一刻演的是第几幕（从 0 数）、那一幕自己的 path */ sceneAt(t: number): {scene: number; path: Path}; changes: {by: string; at: number}[]};

type Pose = {eye: V3; q: Q; far: number; fov: number};
const less = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const plus = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const slerp = (a: Q, b: Q, u: number): Q => {
  let c = a.reduce((sum, v, i) => sum + v * b[i]!, 0);
  const s = c < 0 ? -1 : 1;
  c *= s;
  const far = Math.acos(Math.min(1, c)), [k, l] = far < 1e-4 ? [1 - u, u * s] : [Math.sin((1 - u) * far) / Math.sin(far), (Math.sin(u * far) / Math.sin(far)) * s];
  const q = a.map((v, i) => v * k + b[i]! * l), long = Math.hypot(...q);
  return q.map(v => v / long) as Q;
};
/** 视角在画面上匀着变 */
const mixFov = (a: number, b: number, u: number) => { const tall = (v: number) => Math.log(Math.tan((v * Math.PI) / 360)); return (Math.atan(Math.exp(mix(tall(a), tall(b), u))) * 360) / Math.PI; };
const facing = (ahead: V3, up: V3): Q => { const x = unit(cross(ahead, up)); return quat(x, cross(x, ahead), [-ahead[0], -ahead[1], -ahead[2]]); };
const poseOf = ({eye, look, up, fov}: CameraPose): Pose => { const to = less(look, eye); return {eye, q: facing(unit(to), up), far: Math.hypot(...to), fov}; };
const aheadOf = ({q}: Pose) => spin(q, [0, 0, -1]);
const carry = (turn: Turn, {eye, q, far, fov}: Pose): Pose => ({eye: move(turn, eye), q: twice(turn.q, q), far: far * turn.s, fov});
/** 从一个机位走到另一个：看着的点、离它多远、朝哪，各走各的，差多少倍都匀 */
const between = (a: Pose, b: Pose, u: number): Pose => {
  if (u <= 0) return a;
  if (u >= 1) return b;
  const q = slerp(a.q, b.q, u), far = Math.exp(mix(Math.log(a.far), Math.log(b.far), u)), look = mix3(plus(a.eye, aheadOf(a), a.far), plus(b.eye, aheadOf(b), b.far), u);
  return {eye: plus(look, spin(q, [0, 0, -1]), -far), q, far, fov: mixFov(a.fov, b.fov, u)};
};

const MELT: Gate = {at: [0, 0, 0], face: [0, 0, 1], wide: 1, high: 1, to: {at: [0, 0, 0], face: [0, 0, 1], high: 1}, mist: 'light'};
const SAME: Turn = {s: 1, q: [0, 0, 0, 1], p: [0, 0, 0]}, ALL: Area = {x: 0, y: 0, w: 1, h: 1}, FPS = 30, FAR = 1000;
/** 换画面的一处。turn 是从这一秒起算后一幕；to 是前一幕的坐标换成后一幕的，不写就是断开的 */
type Joint = {
  by: string; at: number; turn: number; to?: (t: number) => Turn;
  /** 换之前（写在前一幕的坐标里）、换之后（写在后一幕的坐标里）机位怎么改 */
  before(own: (t: number) => CameraPose, t: number): Pose | CameraPose; after(own: (t: number) => CameraPose, t: number): Pose | CameraPose;
  /** 露出后一幕 */ opening?(pose: () => Pose, t: number, within: Area): {door: Gate; show: number; area: Area; flip?: Turning; slam?: Slamming; print?: Printing; wash?: Washing; waves?: Opening['waves']} | undefined;
};

/** 接着走：两幕的机位在同一套坐标里，中间走得最快的时候化过去 */
function pass(at: number, room: [number, number], own: [Camera, Camera], to: Turn, by: string, takes = 2.4): Joint {
  const half = Math.min(takes / 2, ...room), melt = Math.min(0.8, half * 0.8), turn = Math.round((at + melt / 2) * FPS) / FPS, home = undo(to);
  const walk = (t: number) => between(carry(to, poseOf(full(own[0](t)))), poseOf(full(own[1](t))), softEase(at - half, at + half, t));
  return {
    by, at, turn, to: () => to,
    before: (pose, t) => t <= at - half ? pose(t) : carry(home, walk(t)),
    after: (pose, t) => t >= at + half ? pose(t) : walk(t),
    opening: (_, t, area) => t <= turn - melt ? undefined : {door: MELT, show: clamp01((t - turn + melt) / melt), area},
  };
}
/** 机身绕着看出去的那根轴往右翻几弧度 */
const roll = (pose: Pose, a: number): Pose => a ? {...pose, q: twice(pose.q, [0, 0, -Math.sin(a / 2), Math.cos(a / 2)])} : pose;
/** 从 a 的朝向到 b 的朝向，绕着看出去的那根轴往右翻了几弧度 */
const rollOf = (a: Q, b: Q) => { const [, , z, w] = twice([-a[0], -a[1], -a[2], a[3]], b); return -2 * Math.atan2(z, w); };
/** 门没写哪边朝上，又要转着进去：里面先倒着放，转完才是正的 */
const turnedOver = (door: Gate, a: number): Gate => { const {x, y} = frameOfSide(door.to); return door.to.up ? door : {...door, to: {...door.to, up: plus(plus([0, 0, 0], y, Math.cos(a)), x, -Math.sin(a))}}; };
/** 穿过门：换之前冲到门跟前，换之后带着那股劲接着走。turns 是一路上往右翻几弧度 */
function gate(at: number, room: [number, number], own: [Camera, Camera], input: Gate | ((t: number) => Gate), aspect: number, takes = 2.6, turns = 0): Joint {
  const plain = typeof input === 'function' ? input : () => input, doorAt = turns ? (t: number) => turnedOver(plain(t), turns) : plain, [slow, rest] = [Math.min(takes * 0.55, room[0]), Math.min(takes * 0.45, room[1])], turn = Math.round(at * FPS) / FPS, power = 2.6;
  const fovAt = (t: number, a: number, b: number) => mixFov(a, b, softEase(turn - slow, turn + rest, t));
  /** 翻到几成：慢慢歪过去，过门前后最快，进来以后收得比起得长 */
  const over = (t: number) => { const u = clamp01((t - turn + slow) / (slow + rest * 0.94)); return u ** 3 * (u * (u * 6 - 15) + 10); };
  /** 停在离门多远，门正好铺满画面。过门时画面是歪着的，要照歪着的四个角来量 */
  const [c, s] = [Math.abs(Math.cos(turns * over(turn))), Math.abs(Math.sin(turns * over(turn)))], close = ({wide, high, round, clear}: Gate, fov: number) => { const tall = Math.tan((fov * Math.PI) / 360) * 1.05, [u, v] = [(tall * (aspect * c + s) * 2) / wide, (tall * (aspect * s + c) * 2) / high]; return (clear || 0.98) / (round ? Math.hypot(u, v) : Math.max(u, v)); };
  const fovs = (t: number) => fovAt(t, own[0](t).fov, own[1](t).fov);
  const rush = (t: number, start: Pose): Pose => {
    const u = clamp01(1 - (turn - t) / slow), door = doorAt(t), {y, z} = frameOfSide(door), from = less(start.eye, door.at), fov = fovs(t), lean = softEase(0, 0.8, u);
    const away = Math.exp(mix(Math.log(Math.hypot(...from)), Math.log(close(door, fov)), u ** power)), way = unit(mix3(unit(from), z, lean));
    const look = mix3(plus(start.eye, aheadOf(start), start.far), door.at, softEase(0, 0.7, u)), eye = plus(door.at, way, away);
    return {eye, q: facing(unit(less(look, eye)), unit(mix3(spin(start.q, [0, 1, 0]), y, lean))), far: Math.hypot(...less(look, eye)), fov};
  };
  const to = (t: number) => through(doorAt(t));
  /** 一共翻多少，落定才是正的：照 turns 写的，差的那一点补上 */
  const whole = !turns ? 0 : (() => { const short = rollOf(twice(to(turn).q, rush(turn, poseOf(full(own[0](turn)))).q), poseOf(full(own[1](turn + rest))).q) - turns; return turns + Math.atan2(Math.sin(short), Math.cos(short)); })();
  const land = (t: number): Pose => {
    // 冲到门跟前时一秒走多远，换成门里的尺寸，进来以后渐渐松掉
    const door = doorAt(turn), last = rush(turn, poseOf(full(own[0](turn)))), start = Math.hypot(...less(own[0](turn).eye, door.at)), near = Math.hypot(...less(last.eye, door.at));
    const speed = ((power / slow) * Math.log(start / near)) * near, inner = to(turn), here = roll(carry(inner, last), whole), soft = rest * 0.45, gone = speed * inner.s * soft * (1 - Math.exp(-(t - turn) / soft)), next = poseOf(full(own[1](t)));
    const eye = plus(here.eye, aheadOf(here), gone), u = softEase(0, 1, (t - turn) / rest);
    const on = between({...here, eye, far: next.far}, next, u);
    // 翻着身进来的，带着那股劲直着冲过去：绕着看的那一点转，人会先往回退一截
    return roll({...on, ...(turns ? {eye: mix3(eye, next.eye, u)} : {}), fov: fovs(t)}, whole * (over(t) - 1));
  };
  return {
    by: 'through', at: turn, turn, to,
    before: (pose, t) => t <= turn - slow ? pose(t) : roll(rush(t, poseOf(pose(t))), whole * over(t)),
    after: (pose, t) => t >= turn + rest ? pose(t) : land(Math.max(turn, t)),
    opening(pose, t, within) {
      const door = doorAt(t), {melt = door.clear === 0 || door.drawn ? undefined : [0.3, 0.8]} = door;   // drawn 是那块面自己化，见 road.ts
      if ((melt || door.clear !== 0) && t < turn - slow) return undefined;
      const seen = pose(), {fill} = coverOf(door, seen, aspect), show = melt ? ease(melt[0], melt[1], fill) : 1, area = show > 0 ? areaOf(door, seen, aspect, within) : undefined;
      return area && {door, show, area, ...wavesOf(door, fill, t)};
    },
  };
}
const solid = ({eye, q, far, fov}: Pose, base: CameraPose): CameraPose => ({...base, eye, look: plus(eye, spin(q, [0, 0, -1]), far), up: spin(q, [0, 1, 0]), fov});
/** 断开的换法：两边各算各的 */
function apart(by: string, at: number, sides?: {before(pose: CameraPose, s: number): CameraPose; after(pose: CameraPose, s: number): CameraPose}): Joint {
  return {by, at, turn: at, before: (pose, t) => sides ? sides.before(pose(t), t - at) : pose(t), after: (pose, t) => sides ? sides.after(pose(t), t - at) : pose(t)};
}
/** 翻牌几秒，中间那一下在后一幕开头前后。两幕太短放不下时自己缩短 */
const FLIP = 2, EARLY = 0.42, takesOf = (flip: Way | Flip) => typeof flip === 'object' && flip.split ? 2.6 : FLIP;
function flips(at: number, room: [number, number], flip: Flip, asked = FLIP): Joint {
  const takes = Math.min(asked, room[0] / EARLY, room[1] / (1 - EARLY)), start = at - takes * EARLY, turn = Math.ceil((start + takes) * FPS) / FPS;
  return {...apart('flip', turn), opening: (_, t, area) => t <= start ? undefined : {door: MELT, show: 1, area, flip: {...flip, start, takes}}};
}
const moment = (beat: string, s: number): [string, number] | [string, number, number] => Math.abs(s) < 0.0005 ? [beat, 0] : [beat, 0, Number(s.toFixed(3))];
/** 翻牌自己带的声音：起翻一阵风，落定一声；切成许多块就顺着浪一片片响 */
function flipSound(beat: string, flip: Flip, takes = FLIP): NonNullable<Sound['hits']> {
  const {swing, settle, spread} = paceOf(flip), [columns, rows] = flip.across ?? [1, 1], from = -takes * EARLY, hit = (kind: Sound['hits'][number]['kind'], s: number, gain: number, more: {size?: number; pan?: number} = {}) => ({kind, at: moment(beat, from + takes * s), gain, ...more});
  if (columns * rows <= 1) return [hit('whoosh', swing * 0.8, 0.8), hit('book', swing, 0.85, {size: 0.8}), hit('tile', swing, 0.5, {size: 0.35}), hit('paper', swing, 0.5), hit('thud', swing, 0.35), hit('tile', swing + settle * 0.34, 0.25, {size: 0.3})];
  // 一浪：哪块先翻哪块先响，响在它在画面里的那一边。翻得密的时候响，两头轻，再一阵强一阵弱
  const [x, y] = startOf(flip), far = (c: number, r: number) => Math.hypot(((c + 0.5) / columns - x) * 1.78, (r + 0.5) / rows - y), most = Math.hypot(Math.max(x, 1 - x) * 1.78, Math.max(y, 1 - y));
  const order = Array.from({length: columns * rows}, (_, i) => ({pan: (((i % columns) + 0.5) / columns) * 1.8 - 0.9, d: far(i % columns, Math.floor(i / columns)) / most})).sort((a, b) => a.d - b.d), count = Math.min(72, order.length);
  return [hit('whoosh', swing + spread * 0.45, 0.42), ...Array.from({length: count}, (_, i) => {
    const {pan, d} = order[Math.floor(((i + 0.5) / count) * order.length)]!, busy = Math.sin(Math.PI * Math.min(1, Math.max(0, (i + 1) / (count + 1))));
    return hit('flick', swing * 0.8 + spread * (0.88 * d + 0.12 * Math.abs(Math.sin(i * 7.7))), Number(((0.22 + 0.6 * busy ** 0.7) * (0.72 + 0.28 * Math.sin(i * 0.55) + 0.2 * Math.sin(i * 2.9))).toFixed(3)), {pan: Number(pan.toFixed(2))});
  })];
}
/** 砸入：碎块飞完一共几秒 */
const SLAM = 1.7;
function slams(at: number, room: [number, number], {slam, shake = 1, takes: asked = SLAM, ...rest}: Slam & {takes?: number; shake?: number}): Joint {
  const hit = Math.round(at * FPS) / FPS, takes = Math.min(asked, room[1] / 0.48 * 0.9), turn = Math.ceil((hit + takes) * FPS) / FPS, from = hit - Math.min(FALL, room[0]), fall = typeof slam === 'function' ? slam : () => slam;
  /** 落地一震：先往前一冲、往下一沉，再晃两三下，越晃越小 */
  const jolt = (own: (t: number) => CameraPose, t: number) => {
    const pose = own(t), s = t - hit, k = s < 0 || !shake ? 0 : shake * Math.exp(-s * 5.6);
    if (k < 0.004) return pose;
    const {eye, q, far} = poseOf(pose), size = far * Math.tan((pose.fov * Math.PI) / 360), move = spin(q, [0.022 * k * size * Math.sin(s * 37 + 0.8), -0.075 * k * size * Math.cos(s * 31), 0]);
    return {...pose, eye: plus(plus(eye, move, 0.45), aheadOf(poseOf(pose)), 0.035 * shake * far * Math.exp(-s * 9) * Math.cos(s * 26)), look: plus(pose.look, move, 1.25), up: plus(pose.up, spin(q, [1, 0, 0]), 0.016 * k * Math.sin(s * 29))};
  };
  return {...apart('slam', turn), after: jolt, opening: (_, t, area) => t <= from ? undefined : {door: MELT, show: 1, area, slam: {...rest, slam: fall, hit, takes: turn - hit}}};
}
/** 贴上来以后几秒印完 */
const PRINT = 1.36;
function prints(at: number, room: [number, number], {print, paper, takes: asked = PRINT}: Print & {takes?: number}): Joint {
  const hit = Math.round(at * FPS) / FPS, turn = Math.ceil((hit + Math.min(asked, room[1])) * FPS) / FPS, from = hit - Math.min(NEAR, room[0]), face = typeof print === 'function' ? print : () => print;
  return {...apart('print', turn), opening: (_, t, area) => t <= from ? undefined : {door: MELT, show: 1, area, print: {...(paper ? {paper} : {}), print: face, hit, takes: turn - hit}}};
}
/** 浪拍过镜头：at 是水盖满的那一刻 */
function washes(at: number, room: [number, number], {takes = COMES + DRIES, wash, water}: Wash & {takes?: number}): Joint {
  const pace = Math.min(takes / (COMES + DRIES), room[0] / COMES, room[1] / 0.48 / DRIES), hit = Math.round(at * FPS) / FPS, from = hit - COMES * pace;
  return {...apart('wash', Math.ceil((hit + DRIES * pace) * FPS) / FPS), opening: (_, t, area) => t <= from ? undefined : {door: MELT, show: 1, area, wash: {wash, ...(water ? {water} : {}), hit, takes: pace * (COMES + DRIES)}}};
}
/** 能推的线：线右边露出后一幕，两边同一个机位 */
function splits(at: number, split: number | ((t: number) => number)): Joint {
  const lineAt = typeof split === 'function' ? split : () => split;
  return {...apart('split', Math.round(at * FPS) / FPS), to: () => SAME, opening(_, t, area) {
    const show = lineAt(t), x = Math.max(area.x, show), w = area.x + area.w - x;
    return w <= 0 ? undefined : {door: {...MELT, mist: 'split'}, show, area: {...area, x, w}};
  }};
}
/** 印上去自己带的声音：一阵风压过来，拍上那一声又闷又脆，纸抖几下 */
const printSound = (beat: string): NonNullable<Sound['hits']> => {
  const hit = (kind: 'whoosh' | 'boom' | 'book' | 'thud' | 'paper' | 'crease', s: number, gain: number, size?: number) => ({kind, at: moment(beat, s), gain, ...(size ? {size} : {})});
  return [hit('whoosh', -0.2, 0.9), hit('boom', 0, 0.85), hit('book', 0, 1, 1.6), hit('thud', 0.01, 0.7), hit('paper', 0.05, 0.6), hit('crease', 0.18, 0.3)];
};
/** 浪自己带的声音：一头扑上来，拍满玻璃，哗地退下去，最后几滴 */
const washSound = (beat: string, {wash}: Wash): NonNullable<Sound['hits']> => {
  const hit = (kind: 'whoosh' | 'boom' | 'surge' | 'drop', s: number, gain: number, pan = 0, size?: number) => ({kind, at: moment(beat, s), gain, ...(pan ? {pan: wash === 'left' ? pan : -pan} : {}), ...(size ? {size} : {})});
  return [hit('whoosh', -0.5, 0.5, -0.4), hit('surge', 0, 1), hit('boom', -0.08, 0.5), ...[1.5, 1.95, 2.6].map((s, i) => hit('drop', s, 0.2 - 0.04 * i, [0.4, -0.5, 0.2][i]))];
};
/** 砸入自己带的声音：带着风掉下来，落地一声闷的、一声硬的，碎块稀稀拉拉落完 */
const slamSound = (beat: string, size = 3): NonNullable<Sound['hits']> => {
  const hit = (kind: 'whoosh' | 'stone' | 'boom' | 'thud' | 'tile', s: number, gain: number, size?: number) => ({kind, at: moment(beat, s), gain, ...(size ? {size} : {})});
  return [hit('whoosh', -0.12, 0.8), hit('boom', 0, 0.9), hit('stone', 0, 1, size), hit('thud', 0.02, 0.6), ...[0.32, 0.45, 0.52, 0.66, 0.74, 0.93, 1.08, 1.3].map((s, i) => hit('tile', s, 0.42 - i * 0.04))];
};
const full = (pose: ReturnType<Camera>): CameraPose => ({...pose, up: pose.up ?? [0, 1, 0]});

export function createFilm({scenes: rows, title, description, frame, voice, words, narration = [], sound, fonts = [], grade = studio, air, look}: {
  title: string; description: string; frame?: Frame; scenes: Row[]; voice?: Story['voice'];
  /** 跨幕的字、旁白和声音写在这里，例如一条从头铺到尾的配乐 */ words?: Story['words']; narration?: Story['narration']; sound?: Partial<Sound>;
  /** 哪一幕都能用的字体，标题字就写在这里 */ fonts?: string[];
  /** 没写自己调色、空气的那几幕用它 */ grade?: Grade; air?: AirSettings;
  /** 整片换一种成像，例如平面的 plain()。写了它，各幕的调色、对焦、主角、透镜、云烟就不起作用 */ look?: Look<FilmPath>;
}): World<FilmPath> {
  const scenes = rows.map(row => row.scene), gather = <T>(pick: (scene: Row['scene']) => T[] | undefined) => scenes.flatMap(scene => pick(scene) ?? []);
  const flipped = rows.flatMap(({scene, enter}) => typeof enter === 'object' && 'flip' in enter && !enter.quiet ? flipSound(scene.beats[0]!.id, flipOf(enter.flip), enter.takes ?? takesOf(enter.flip)) : []);
  const slammed = rows.flatMap(({scene, enter}) => typeof enter === 'object' && 'slam' in enter && !enter.quiet ? slamSound(scene.beats[0]!.id) : []);
  const printed = rows.flatMap(({scene, enter}) => typeof enter === 'object' && 'print' in enter && !enter.quiet ? printSound(scene.beats[0]!.id) : []);
  const washed = rows.flatMap(({scene, enter}) => typeof enter === 'object' && 'wash' in enter && !enter.quiet ? washSound(scene.beats[0]!.id, enter) : []);
  const sounds: (Partial<Sound> | undefined)[] = [...scenes.map(scene => scene.sound), {hits: [...flipped, ...slammed, ...printed, ...washed]}, sound], every = <K extends keyof Sound>(kind: K) => sounds.flatMap(one => (one?.[kind] ?? []) as unknown[]) as unknown as NonNullable<Sound[K]>;
  const spaces = every('spaces'), recordings = every('recordings'), quiet: AirSettings = air ?? {haze: 0, veil: 0, disc: 0, stars: 0};
  const order = gather(scene => scene.beats).map(beat => beat.id), twice = order.findIndex((id, i) => order.indexOf(id) < i);
  if (twice >= 0) {
    const id = order[twice]!, [a, b] = scenes.flatMap((scene, i) => scene.beats.filter(beat => beat.id === id).map(() => i + 1));
    throw new Error(`${a === b ? `第 ${a} 幕里有两段` : `第 ${a} 幕和第 ${b} 幕各有一段`}都叫「${id}」。段名全片不能重，给其中一段换个 id，这一幕里写到它的 beat 也跟着换`);
  }
  const story: Story = {
    title, description, ...(frame ? {frame} : {}), ...(voice ? {voice} : {}), beats: gather(scene => scene.beats), words: Object.assign({}, ...scenes.map(scene => scene.words), words),
    narration: [...gather(scene => scene.narration), ...narration].sort((a, b) => order.indexOf(a.beat) - order.indexOf(b.beat) || a.offset - b.offset),
    sound: {layers: every('layers'), hits: every('hits'), sprinkles: every('sprinkles'), pads: every('pads'), ...(spaces?.length ? {spaces} : {}), ...(recordings?.length ? {recordings} : {})},
  };

  const createPath = (timeline: Timeline): FilmPath => {
    const {width, height} = frameOf(timeline.story), aspect = width / height, begin = scenes.map(scene => timeline.when(scene.beats[0]!.id)), end = scenes.map((_, i) => begin[i + 1] ?? timeline.total);
    const paths = scenes.map((scene, i): Path => ({...scene.createPath({...timeline, total: end[i]!}), timeline}));
    const joints: Joint[] = [];
    /** 第 i 幕自己的机位，加上换进来那一头的改动 */
    const come = (i: number, t: number, seen = t): CameraPose => { const raw = (at: number) => full(paths[i]!.cameraAt(at, at === t ? seen : at)), base = raw(t), pose = joints[i - 1]?.after(raw, t) ?? base; return 'q' in pose ? solid(pose, base) : pose; };
    const joinOf = ({enter = {}}: Row, k: number): Joint => {
      const at = begin[k + 1]!, room: [number, number] = [(end[k]! - begin[k]!) * 0.48, (end[k + 1]! - at) * 0.48], own: [Camera, Camera] = [paths[k]!.cameraAt, paths[k + 1]!.cameraAt], cut = Math.round(at * FPS) / FPS;
      if (enter === 'cut') return apart('', cut);
      if (typeof enter === 'function') {
        const made = enter({from: (t, seen) => come(k, t, seen), to: own[1], at: cut}), camera = typeof made === 'function' ? made : made.cameraAt, over = typeof made === 'function' ? undefined : made.over;
        const pose = (t: number, seen: number) => ({...full(camera(t, seen)), ...(over ? {over: over(t)} : {})});
        return {by: 'own', at: cut, turn: cut, before: (was, t) => ({...pose(t, Math.min(t, cut - 0.5 / FPS)), shot: was(t).shot}), after: (now, t) => ({...pose(t, Math.max(t, cut)), shot: now(t).shot})};
      }
      if (typeof enter === 'object' && 'through' in enter) return gate(at, room, own, enter.through, aspect, enter.takes, ((enter.spin ?? 0) * Math.PI) / 180);
      if (typeof enter === 'object' && 'same' in enter) { const [was, now] = enter.same, s = now.size / was.size; return pass(at, room, own, {s, q: SAME.q, p: plus(now.at, was.at, -s)}, 'same', enter.takes); }
      if (typeof enter === 'object' && 'flip' in enter) return flips(at, room, flipOf(enter.flip), enter.takes ?? takesOf(enter.flip));
      if (typeof enter === 'object' && 'slam' in enter) return slams(at, room, enter);
      if (typeof enter === 'object' && 'print' in enter) return prints(at, room, enter);
      if (typeof enter === 'object' && 'wash' in enter) return washes(at, room, enter);
      if (typeof enter === 'object' && 'split' in enter) return splits(at, enter.split);
      if (typeof enter === 'object' && !('by' in enter)) return pass(at, room, own, SAME, 'melt', enter.takes);
      return apart(typeof enter === 'string' ? enter : enter.by, cut, sidesOf(enter, cut, full(own[0](cut)), full(own[1](cut)), room));
    };
    rows.slice(1).forEach((row, k) => joints.push(joinOf(row, k)));
    const byTime = (t: number) => { let i = 0; while (i < joints.length && t + 1e-6 >= joints[i]!.turn) i += 1; return i; };

    /** 再加上换出去那一头的 */
    const own = (i: number, t: number, seen: number): CameraPose => {
      const pose = come(i, t, seen), out = joints[i]?.before(at => at === t ? pose : full(paths[i]!.cameraAt(at)), t) ?? pose;
      return 'q' in out ? solid(out, pose) : out;
    };
    /** 站在第 i 幕里看 t 这一刻：不是它的时间，就从连着的那一幕换算过来 */
    const view = (i: number, t: number, seen = t): CameraPose => {
      const now = byTime(t), side = now < i ? i - 1 : i, joint = joints[side];
      if (now === i || !joint?.to) return own(i, t, seen);
      const other = view(now < i ? i - 1 : i + 1, t), turn = joint.to(t);
      return solid(carry(now < i ? turn : undo(turn), poseOf(other)), full(paths[i]!.cameraAt(t)));
    };
    // 断开的地方镜头换一个号，连着的地方前后同一个号
    const first = [0];
    joints.forEach(({turn, to}, i) => { const was = own(i, turn - 0.5 / FPS, turn - 0.5 / FPS).shot ?? 0, now = own(i + 1, turn, turn).shot ?? 0; first.push(first[i]! + was - now + (to ? 0 : 1)); });

    /** 交给每一幕的 path：机位是真正在拍的那个，换幕那几秒也对，字和对焦才跟得上 */
    const shown = paths.map((path, i): Path => ({...path, cameraAt: (t, seen) => view(i, t, seen)}));
    let standing: number | undefined;
    const here = (t: number) => standing ?? byTime(t), at = (t: number) => ({scene: here(t), path: shown[here(t)]!});
    const inner = (i: number) => paths[i]!.road;
    return {
      timeline, sceneAt: at, changes: joints.filter(({to}) => to).map(({by, turn}) => ({by, at: turn})),
      cameraAt(t, seenFrom = t) {
        const i = here(seenFrom), pose = view(i, t, seenFrom), shot = (pose.shot ?? 0) + first[i]!, joint = joints[i - 1];
        return {...pose, shot, ...(joint && !joint.to && joint.by && shot === first[i]! + (paths[i]!.cameraAt(joint.turn).shot ?? 0) ? {enter: joint.by} : {})};
      },
      lightAt(t) { const {scene, path} = at(t), light: Light = path.lightAt?.(t) ?? PLAIN_LIGHT; return {...light, air: {...quiet, thick: 0, ...scenes[scene]!.air, ...light.air}}; },
      ...(paths.some(path => path.lampsAt) ? {lampsAt: (t: number) => at(t).path.lampsAt?.(t) ?? []} : {}),
      subjectAt(t) { const {path} = at(t); return path.subjectAt?.(t) ?? path.cameraAt(t).look; },
      // 后一幕、一幕里自己的门，都照一条路的办法露出来。编号：千位是第几幕，个位是那一幕自己的第几段
      road: {
        openings(t, within = ALL): Opening[] {
          const i = here(t), out = joints[i]?.opening?.(() => poseOf(view(i, t)), t, within);
          return [...out ? [{...out, door: {...out.door, of: ''}, leg: (i + 1) * FAR}] : [], ...(inner(i)?.openings(t, within) ?? []).map(one => ({...one, leg: i * FAR + one.leg + 1}))];
        },
        stand<T>(leg: number, look: () => T): T {
          const before = standing, i = Math.floor(leg / FAR), own = leg % FAR;
          standing = i;
          try { return own ? inner(i)!.stand(own - 1, look) : look(); } finally { standing = before; }
        },
        cornersOf(door) { const {x, y} = frameOfSide(door); return {at: door.at, x: plus([0, 0, 0], x, door.wide / 2), y: plus([0, 0, 0], y, door.high / 2)}; },
        crossings: paths.flatMap(path => path.road?.crossings ?? []),
      },
    };
  };

  const now = (path: FilmPath, t: number) => { const {scene, path: own} = path.sceneAt(t); return {scene: scenes[scene]!, own}; };
  const has = (name: 'focus' | 'follow' | 'lens') => scenes.some(scene => scene[name]), cloudy = scenes.find(scene => scene.volume);
  const lists = Object.fromEntries((['pictures', 'clips', 'models', 'fonts'] as const).map(kind => [kind, [...new Set([...(kind === 'fonts' ? fonts : []), ...gather(scene => scene[kind])])]] as const).filter(([, files]) => files.length));
  return {
    story, air: quiet, ...lists, createPath,
    look: look ?? cinema<FilmPath>({
      grade: (t, path) => { const {scene, own} = now(path, t); return typeof scene.grade === 'function' ? scene.grade(t, own) : scene.grade ?? grade; },
      air: quiet,
      extras: stage => {
        const cloud = cloudy?.volume?.(stage);
        return {
          ...(has('focus') ? {focus: (path: FilmPath, t: number) => { const {scene, own} = now(path, t); return scene.focus?.(own, t) ?? {distance: 1, blur: 0}; }} : {}),
          ...(has('follow') ? {follow: (path: FilmPath, t: number) => { const {scene, own} = now(path, t); return scene.follow?.(own, t) ?? {at: [0, -1e7, 0] as V3, radius: 1}; }} : {}),
          ...(has('lens') ? {lens: (path: FilmPath, t: number) => { const {scene, own} = now(path, t); return scene.lens?.(own, t); }} : {}),
          ...(cloud ? {volume: {...cloud, update: (path: FilmPath, t: number) => { const {scene, own} = now(path, t); return scene === cloudy && cloud.update(own, t); }}} : {}),
        };
      },
    }),
    build(stage) {
      const names = scenes.map(scene => scene.beats[0]!.id), sets = createSets(stage, Object.fromEntries(scenes.map((scene, i) => [names[i]!, (inside: Stage) => scene.build(inside)])));
      return {
        objects: [sets.group], front: [sets.front],
        update(path, t, height) { const {scene, path: own} = path.sceneAt(t); (sets.show(names[scene]!) as Built<Path>).update(own, t, height); },
        resize: sets.resize, dispose: sets.dispose,
      };
    },
  };
}
