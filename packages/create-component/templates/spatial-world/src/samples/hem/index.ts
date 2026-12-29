/**
 * 《裤脚》：买大的裤子，裤脚卷起三道缝住。孩子长一岁，妈妈拆了线放下来一道，再缝上。二十五秒，一个镜头不断。
 *
 * 日常题照这部拍。四个要点：
 *   一样小东西串到底：一根红线。从针底下走出来，镜头跟着它跑过一片布，布铺满画面的那一刻，再拉开已经是孩子的裤脚
 *   日子过去不用字幕讲，用看得见的事讲：腿长了，裤脚吊起来；放下来一道，留一圈旧折印，新放下来的布颜色深
 *   亮、空：一面白墙、一片窗光、一样东西。太阳暖，影子冷，字只有岁数
 *   越来越快，然后一下子静下来：八岁到十五岁，一岁比一岁挨得近，每岁一声扯布、针声推响一下；十五岁那刻全停
 *   收尾说一件事，不说感受：妈妈站起来，得抬头看他了。最后是开头那个动作换了人做：他蹲下去，给她卷裤脚
 *
 * 往哪找：
 *   一条线怎么领着镜头走   lineAt 和两张机位表 near、far。写成“看哪、离多远、从哪边、多高”，createRig 加 {times: true}，从针尖拉到全身也匀
 *   两处布怎么接成一处     SWAP 那一刻两边都正对着布、离得一样远、线都是横的、都在往右跑
 *   一年一年怎么排         YEARS 一行一岁：几岁、多高、第几秒。wearAt 照它算裤子，别处都从它来
 *   裤子、缝纫机           trousers.ts、machine.ts。站着用 createTrousers，要蹲就换成演员自己的裤子加 createCuffs
 */
import type * as THREE from 'three';
import {createActing, createActor, type Acting, type Actor, type ActorLook} from '../../stage/actor';
import {RAISED} from '../../stage/actorface';
import {cinema, grades} from '../../stage/cinema';
import {person} from '../../stage/figure';
import {felt} from '../../stage/figurelook';
import {createHand, createReach, type Grasp} from '../../stage/hand';
import {add, clamp01, ease, hex, mix, mix3, scale, type V3} from '../../stage/maths';
import {createPage} from '../../stage/page';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {cotton} from '../../stage/surfaces';
import {createText} from '../../stage/text';
import {createRig, sunAt, type Timeline} from '../../stage/timeline';
import type {CameraKey, CameraPose, Framing, Light, Path, World} from '../../stage/types';
import {createMachine} from './machine';
import {AGED, createCuffs, createTrousers, type Wear} from './trousers';

/** 一米是几个单位。缝纫机那边东西小，放大一点拍，影子才一样细 */
const NEAR = 25, ROOM = 10;
const RED = hex('#c2331f'), WALL = hex('#f2ede3');
/** 三条裤子：洗褪的、没洗过的 */
const DYES: [V3, V3][] = [[hex('#98b8d6'), hex('#5681ad')], [hex('#cbbd9f'), hex('#93805c')], [hex('#8fa6bd'), hex('#46648a')]];

// ------------------------------------------------------------ 一年一年
type Year = {age: number; tall: number; /** 哪一段的第几秒放裤脚 */ beat: string; at: number; takes: number};
const YEARS: Year[] = [
  {age: 5, tall: 1.12, beat: 'small', at: 0, takes: 0}, {age: 6, tall: 1.18, beat: 'let', at: 0.95, takes: 0.5}, {age: 7, tall: 1.24, beat: 'let', at: 2.25, takes: 0.42}, {age: 8, tall: 1.3, beat: 'let', at: 3.3, takes: 0.38},
  ...([[1.36, 0.1], [1.41, 0.85], [1.47, 1.5], [1.53, 2], [1.6, 2.4], [1.66, 2.75], [1.7, 3.05]] as const).map(([tall, at], i) => ({age: 9 + i, tall, beat: 'rush', at, takes: [0.36, 0.32, 0.28, 0.24, 0.2, 0.18, 0.18][i]!})),
];
/** 几岁那年换新裤子 */
const NEW = [5, 9, 13], BAND = 0.034;
const lengthOf = (tall: number) => (0.56 - (tall > 1.5 ? 0.066 : 0.054)) * tall;   // 刚好盖住鞋口

// ------------------------------------------------------------ 布上那条线。从针往里先直着走，再往右拐，然后一直往右
const STITCH = 0.0034, STRAIGHT = 0.12, BEND = 0.1, /** 一秒几针，和 sewing 那条录音对上：两下哒哒是一针 */ PACE = 3.57;
/** 离开针走了 s 米，在布上的哪里、朝哪。负数是还没缝到的地方 */
const lineAt = (s: number): {at: [number, number]; way: number} => {
  if (s < STRAIGHT) return {at: [0, -s], way: Math.PI / 2};
  const turn = Math.min((s - STRAIGHT) / BEND, Math.PI / 2), past = Math.max(0, s - STRAIGHT - (BEND * Math.PI) / 2);
  return {at: [BEND * (1 - Math.cos(turn)) + past, -STRAIGHT - BEND * Math.sin(turn)], way: Math.PI / 2 - turn};
};
/** 布的起伏：离线远的地方才鼓，线两边是平的。x、z 是布上的位置，米 */
const ALONG = Array.from({length: 90}, (_, i) => lineAt(i * 0.016 - 0.5).at);
const swell = (x: number, z: number) => {
  const calm = ease(0.06, 0.36, Math.min(...ALONG.map(([a, b]) => Math.hypot(x - a, z - b))));
  return calm * (0.014 * Math.sin(x * 9 + z * 4) + 0.01 * Math.sin(x * 4 - z * 11 + 1) + 0.005 * Math.sin(x * 19 + z * 14 + 2) + 0.008);
};

// ------------------------------------------------------------ 镜头：看哪一点、离多远、从哪边、多高（度）
/** 看哪、离多远（米）、从哪边（0 是正前，负的在左）、多高 */
const view = (look: V3, away: number, side: number, high: number, fov: number) => ({look, eye: add(look, scale(sunAt(high, 180 - side), away)), fov});
type HemPath = Path & {swap: number; feedAt(t: number): number; wearAt(t: number): Wear & {age: number; pants: number; sewn: number}; poseAt(t: number): Framing; awayAt(t: number): number; rolled(t: number): number; hand(t: number): Grasp; tug(t: number): Grasp; mum: Acting; boy: Acting; youth: Acting};

const mother = (grey?: number): ActorLook => person('woman', {cut: 'tied', top: '#c9a05a', pants: '#6d6f76', under: '#efe6d6', height: 16 / 0.945, grey});
const [MUM, LATER] = [mother(), mother(0.2)];   // 十年过去，两鬓白了几缕
const SMALL = 11.2, GROWN = 17;
const BARE = felt({color: [0.1, 0.1, 0.1]});   // 自带的裤子不画，换上 trousers.ts 那条
const CANVAS = felt({color: hex('#cfc7b8'), fuzz: 0, worn: 0.3});   // 白球鞋
const dressed = (look: ActorLook, height: number): ActorLook => ({...look, height, outfit: 'sweater', top: felt({color: hex('#b9ad98'), fuzz: 0.12}), pants: {...BARE, surface: `${BARE.surface}discard;`}, shoes: {...CANVAS, surface: `${CANVAS.surface}albedo = max(albedo, uColor*.78); open = 1.;`}});
/** 十五岁那条裤子：折边在腰下多远、放下来两道、还剩一道。演员自己的裤子照着画，他蹲下去才有得弯 */
const LAST = {faded: DYES[2]![0], fresh: DYES[2]![1], long: lengthOf(1.53), down: 2, tall: 1.7}, CUT = (0.56 * LAST.tall - LAST.long - LAST.down * BAND) / LAST.tall;
const vec = (v: readonly number[]) => `vec${v.length}(${v.map(x => x.toFixed(4)).join()})`;
const JEANS = {color: LAST.faded, roughness: 0.95, gloss: 0, thin: true, declare: RAISED + AGED, surface: `{ float side = vOwn.x > 0. ? 1. : -1.; vec2 p = vec2(atan(vOwn.x - side*.051, vOwn.z)*.075, (.56 - vOwn.y)*${LAST.tall.toFixed(2)});
  albedo = aged(${vec(LAST.faded)}, ${vec(LAST.fresh)}, ${vec([LAST.long, BAND, LAST.down, 1])}, p)*mix(.72, 1., vBake.x); open = mix(.7, 1., vBake.x); if (vOwn.y < ${CUT.toFixed(4)}) discard; }`};
const [KID, YOUTH] = [dressed(person('child'), SMALL), {...dressed(person('man', {hair: '#5f4233', skin: '#dc9562'}), GROWN), pants: JEANS}];
/** 妈妈那条有点拖地：从多高往上卷、卷多宽，按她的身高算 */
const HERS = {fold: 0.044, band: 0.038};

const FRAMES = {
  // 全身那两站：看哪、离多远。妈妈在他右手边
  landscape: {first: {look: [-0.12, 0.6, 0] as V3, away: 3.5}, last: {look: [-0.2, 0.86, 0] as V3, away: 4.3}, bow: {look: [-0.12, 0.8, 0] as V3, away: 4.1}, opening: {look: [0.03, 0.125, -0.02] as V3, away: 1.24}, seat: 0.68},
  portrait: {first: {look: [0.24, 0.74, 0] as V3, away: 5}, last: {look: [0.27, 1.33, 0] as V3, away: 6.8}, bow: {look: [0.32, 0.95, 0] as V3, away: 6.2}, opening: {look: [0.07, 0.16, -0.02] as V3, away: 1.6}, seat: 0.55},
} as const;

function createPath(timeline: Timeline): HemPath {
  const {when} = timeline, upright = timeline.story.frame === 'portrait', set = FRAMES[upright ? 'portrait' : 'landscape'], swap = when('small', 0);
  const years = YEARS.map(year => ({...year, from: when(year.beat, 0, year.at)}));
  /** 缝到第几针；布往里送了多远 */
  const beatAt = (t: number) => PACE * t, feedAt = (t: number) => { const b = beatAt(t), whole = Math.floor(b); return STITCH * (whole + ease(0.35, 0.9, b - whole)); };
  const wearAt = (t: number) => {
    let i = years.length - 1; while (i > 0 && t < years[i]!.from) i -= 1;
    const now = years[i]!, next = years[i + 1], room = next ? next.from - now.from : 1, tall = next ? mix(now.tall, next.tall, ease(next.from - Math.min(0.75, room * 0.6), next.from - 0.02, t)) : now.tall;   // 先长个子，裤脚吊起来，再放
    const pants = NEW.filter(age => now.age >= age).length - 1, first = years.find(one => one.age === NEW[pants])!, done = now.age - first.age, flip = done ? ease(0, 1, (t - now.from) / now.takes) : 1, down = flip < 1 ? done - 1 : done;
    return {tall, faded: DYES[pants]![0], fresh: DYES[pants]![1], long: lengthOf(first.tall), band: BAND, down, left: 3 - down, flip: flip < 1 ? flip : 0, age: now.age, pants, sewn: now.takes ? clamp01((t - now.from - now.takes * 0.9) / (now.takes * 1.1)) : 1};
  };
  /** 裤脚那圈针脚离地多高 */
  const hem = (t: number) => { const wear = wearAt(t); return 0.56 * wear.tall - wear.long - wear.band * wear.down + 0.7 * wear.band; };
  const feed = feedAt(swap), spot = (s: number, down = 0): V3 => { const {at: [x, z]} = lineAt(s); return [x, 0, z - feed + down]; }, DOWN = 0.006;   // 接的那一刻线偏上一点，卷边的上沿正好在画外
  const opening = view(set.opening.look, set.opening.away, -30, 21, 30);
  const near = createRig(timeline, [
    {beat: 'sew', at: 0, ...opening}, {beat: 'sew', at: 0.12, ...opening},
    {beat: 'sew', at: 0.62, ...view([0, 0.012, -0.004], 0.3, -46, 19, 24)},
    {beat: 'run', at: 0, ...view([0, 0.006, -0.02], 0.24, -50, 24, 24)},
    {beat: 'run', at: 0.45, ...view(spot(0.17), 0.2, -34, 46, 24)},
    {beat: 'run', at: 0.75, ...view(spot(0.33), 0.14, -10, 74, 22)},
    {beat: 'small', at: 0, ...view(spot(0.6, DOWN), 0.09, 0, 84, 20)}, {beat: 'small', at: 0, later: 0.3, ...view(spot(0.8, DOWN), 0.09, 0, 84, 20)},   // 接过去的那一刻不减速，多写一站
  ], {times: true});
  // 接过来是他左边那条裤腿的外侧，整面朝着太阳，没有另一条腿的影子
  const leg = 0.053 * 1.12, r = 0.0465 * 1.12, round = (degrees: number, down = 0): V3 => { const a = (degrees * Math.PI) / 180; return [r * Math.sin(a) - leg, hem(swap) - down, r * Math.cos(a)]; };
  /** 贴着裤脚看。竖屏窄，人越高站得越远、越靠右，左上角一直给岁数空着 */
  const low = (y: number, away: number, side: number, tallView: [x: number, away: number]) => view([upright ? tallView[0] : -0.06, y + (upright ? 0.15 : 0), 0], upright ? tallView[1] : away, side, 9, 26);
  const [whole, last, bow] = [view(set.first.look, set.first.away, 0, 5, 26), view(set.last.look, set.last.away, 0, 3, 26), view(set.bow.look, set.bow.away, 0, 3, 26)];
  const far = createRig(timeline, [
    {beat: 'run', at: 1, later: -0.2, ...view(round(-128, DOWN), 0.09, -128, 4, 20)}, {beat: 'small', at: 0, ...view(round(-94, DOWN), 0.09, -94, 4, 20)},
    {beat: 'small', at: 0, later: 0.45, ...view(round(-24), 0.12, -28, 5, 21)},
    {beat: 'small', at: 0, later: 1.45, ...whole}, {beat: 'small', at: 0.86, ...whole},
    {beat: 'let', at: 0, later: 0.75, ...low(0.13, 1.02, -12, [-0.085, 2.65])}, {beat: 'let', at: 1, ...low(0.15, 0.98, 4, [-0.09, 2.75])}, {beat: 'rush', at: 0.5, ...low(0.17, 1.06, 12, [-0.13, 3])}, {beat: 'rush', at: 1, ...low(0.18, 1.12, 8, [-0.165, 3.35])},
    ...(upright ? [{beat: 'tall', at: 0, later: 0.8, ...view([-0.03, 1.25, 0], 4.8, 0, 5, 26)}] : []), {beat: 'tall', at: 0, later: 1.7, ...last}, {beat: 'bow', at: 0, ...last}, {beat: 'bow', at: 0, later: 2.2, ...bow},
  ] satisfies CameraKey[], {times: true});
  const poseAt = (t: number) => (t < swap ? near(t) : far(t)), awayAt = (t: number) => { const {eye, look} = poseAt(t); return Math.hypot(eye[0] - look[0], eye[1] - look[1], eye[2] - look[2]); };
  const seat = set.seat * ROOM, rolled = (t: number) => ease(when('bow', 0, 1.95), when('bow', 0, 2.55), t), cuff = (t: number, side: number, up = 0): V3 => [side * 0.053 * wearAt(t).tall * ROOM + 0.55, (hem(t) + up) * ROOM, 0.35];
  /** 她离他近的那只裤脚，手捏着的边：side 1 是朝镜头那面，-1 是背面 */
  const STAND: V3 = [(set.seat + 0.02) * ROOM, 0, 0.3], hers = (t: number, side: number): V3 => {
    const [a, y] = [(-24 * Math.PI) / 180, HERS.fold - HERS.band * Math.cos(Math.PI * rolled(t))], [x, z] = [-0.045 - 0.036 * (side ? 0.75 : 1), 0.034 * side + 0.006];
    return add(STAND, scale([x * Math.cos(a) + z * Math.sin(a), Math.max(0.012, y), z * Math.cos(a) - x * Math.sin(a)], 16));
  };
  const mum: Acting = createActing(timeline, MUM, [
    {beat: 'sew', at: 0, go: [seat, 0, 0.5], turn: -84, squat: true, look: t => cuff(t, 1), left: {to: t => cuff(t, 1, 0.01), hand: 'grip', thick: 0.1}, right: {to: t => add(cuff(t, 1), [0.1, -0.1, 0.5]), hand: 'grip', thick: 0.1}, bend: 8},
    {beat: 'let', at: 0, left: 'rest', right: 'rest', bend: 0},
    {beat: 'tall', at: 0.16, look: [0, 9, 0.4]},
    {beat: 'tall', at: 0.28, squat: false, look: t => add(youth.head(t), [0, 0, 1.2]), takes: 1.1},
    {beat: 'tall', at: 0.52, go: STAND, turn: -24},
    {beat: 'tall', at: 0.66, mood: 'happy', tilt: 4},
    {beat: 'bow', at: 0, later: 0.6, look: t => add(youth.head(t), [0, -1.5, 0]), tilt: 0, bend: 6},
  ]);
  const boy = createActing(timeline, KID, [
    {beat: 'sew', at: 0, turn: 6, look: [5, 4.6, 4], left: 'rest', right: 'rest'},
  ]);
  const youth: Acting = createActing(timeline, YOUTH, [
    {beat: 'sew', at: 0, turn: 8, look: [5, 6, 3], left: 'rest', right: 'rest'},
    {beat: 'tall', at: 0.32, look: t => add(mum.head(t), [0, 0, 1.6]), turn: 22},
    {beat: 'tall', at: 0.5, mood: 'happy'},
    {beat: 'bow', at: 0, later: 0.1, turn: 80, look: t => hers(t, 0)},
    {beat: 'bow', at: 0, later: 0.35, squat: true, left: {to: t => hers(t, -1), hand: 'grip', thick: 0.1}, right: {to: t => hers(t, 1), hand: 'grip', thick: 0.1}, bend: 6},
    {beat: 'bow', at: 0, later: 3, left: 'rest', right: 'rest', look: t => add(mum.head(t), [0, 0, 0.6])},
  ]);
  const hand = createReach(timeline, [
    {beat: 'sew', at: 0, to: [0.17, 0.024, 0.1], fingers: [-0.3, -0.12, -1], palm: [0, -1, 0.05], shape: 'open', curl: 9},
    {beat: 'sew', at: 0.5, to: [0.164, 0.024, 0.086], fingers: [-0.3, -0.12, -1], palm: [0, -1, 0.05], shape: 'open', curl: 9},
    {beat: 'run', at: 0.3, to: [0.164, 0.024, 0.06], fingers: [-0.3, -0.12, -1], palm: [0, -1, 0.05], shape: 'open', curl: 9},
  ].map(key => ({...key, to: scale(key.to as V3, NEAR), fingers: key.fingers as V3, palm: key.palm as V3, shape: 'open' as const})));
  // 放裤脚的手：to 写成离裤脚那圈针脚多远，裤脚走到哪手就跟到哪
  const [off, on, pull]: V3[] = [[0.5, 0.05, 0.12], [0.004, 0, 0.012], [0.02, 0.006, 0.02]], from = upright ? {fingers: [-0.55, -0.35, -0.75] as V3, palm: [0.1, -0.9, 0.4] as V3} : {fingers: [-1, -0.1, -0.12] as V3, palm: [0.1, -1, 0.1] as V3};   // 竖屏窄，手从右前方伸过来
  const reach = createReach(timeline, [
    {beat: 'small', at: 1, to: off, ...from, shape: 'loose'}, {beat: 'let', at: 0, later: 0.55, to: pull, ...from, shape: 'pinch', curl: -16}, {beat: 'let', at: 0, later: 0.85, to: on, ...from, shape: 'pinch'},
    {beat: 'rush', at: 1, to: on, ...from, shape: 'pinch'}, {beat: 'tall', at: 0, later: 0.25, to: pull, ...from, shape: 'pinch', curl: -16}, {beat: 'tall', at: 0, later: 0.8, to: off, ...from, shape: 'loose'},
  ]);
  const turned = upright ? 0.7 : Math.PI / 2;   // 捏在裤脚的哪一边，0 是正前
  const tug = (t: number): Grasp => { const wear = wearAt(t), grasp = reach(t), turn = Math.cos(Math.PI * wear.flip), out = 0.0465 * wear.tall + 0.004 + 0.02 * Math.sin(Math.PI * wear.flip); return {...grasp, to: scale(add(grasp.to, [0.052 * wear.tall + out * Math.sin(turned), hem(t) + 0.7 * BAND * (turn - 1), out * Math.cos(turned)]), ROOM)}; };
  return {
    timeline, swap, tug, feedAt, wearAt, poseAt, awayAt, rolled, hand, mum, boy, youth, subjectAt: () => [0, 0, 0],
    cameraAt(t, seenFrom = t): CameraPose {
      const here = seenFrom < swap, unit = here ? NEAR : ROOM, {eye, look, fov} = here ? near(t) : far(t);
      return {eye: scale(eye, unit), look: scale(look, unit), up: [0, 1, 0], fov, near: 0.12 * awayAt(seenFrom) * unit, far: 400};
    },
    lightAt: t => (t < swap ? NOON : {...HOME, gobo: {...HOME.gobo!, much: 0.5 * ease(swap + 0.5, swap + 1.7, t)}}),   // 贴着裤脚时先不要窗格影子，拉开了才慢慢落下来
  };
}
/** 上午的窗光，从左边斜着进来，偏一点到镜头这边 */
const base = {sun: sunAt(34, -118), sunColor: [4.5, 3.95, 3.2] as V3, zenith: [0.62, 0.72, 0.9] as V3, horizon: [1.15, 1.06, 0.95] as V3, glow: [0.5, 0.4, 0.3] as V3, shade: [0.6, 0.68, 0.86] as V3, fog: 0};
const NOON: Light = {...base, gobo: {by: 'window', size: 0.42 * NEAR, much: 0.4, soft: 0.09, at: [0, 2]}}, HOME: Light = {...base, bounce: [0.34, 0.31, 0.27], gobo: {by: 'window', size: 0.62 * ROOM, much: 0.5, soft: 0.07, at: [0, 0]}};

export const hem = (frame: 'landscape' | 'portrait'): World<HemPath> => ({
  fonts: ['title.woff2'],
  story: {
    frame, title: '裤脚', description: '一条买大的裤子，裤脚卷了三道。孩子长一岁，妈妈放下来一道，再缝上。最后轮到他蹲下去。',
    beats: [
      {id: 'sew', seconds: 3.4, label: '缝纫机走着，红线从针底下出来'}, {id: 'run', seconds: 1.7, label: '跟着线跑过一片布'}, {id: 'small', seconds: 2.7, label: '布是五岁孩子的裤脚'},
      {id: 'let', seconds: 4.1, label: '六岁、七岁、八岁，一年放一道'}, {id: 'rush', seconds: 3.4, label: '一年一年快起来'}, {id: 'tall', seconds: 5, label: '十五岁。妈妈站起来，抬头看他'}, {id: 'bow', seconds: 5.6, label: '他蹲下去，给妈妈卷裤脚'},
    ],
    words: {}, narration: [],
    sound: {
      layers: [
        // 机器从头走到尾，跟着线跑远了就轻下去；换成裤脚那一刻停。屋里一直很静，窗外有一点风
        {kind: 'sewing', from: ['sew', 0], to: ['small', 0, 0.35], gain: 1.25, along: [{at: ['sew', 0], gain: 0.55}, {at: ['sew', 0.6], gain: 0.9}, {at: ['run', 0.2], gain: 0.8}, {at: ['run', 1], gain: 0.34}]},
        // 放裤脚这些年，机器在旁边一直走着。每放好一道推响一下，之间压低；越往后压得越少，到十五岁一下子停
        {kind: 'sewing', from: ['let', 0, 0.2], to: ['tall', 0, 0.8], gain: 1.3, along: [{at: ['let', 0, 0.2], gain: 0}, ...YEARS.slice(1).flatMap(({beat, at, takes}, i) => { const peak = 0.75 + 0.045 * i, rest = 0.36 + 0.045 * i, last = i === YEARS.length - 2; return [{at: [beat, 0, at + takes * 0.5] as const, gain: rest}, {at: [beat, 0, at + takes * 0.9] as const, gain: peak}, {at: [beat, 0, at + takes * 0.9 + (last ? 0.22 : 0.5 * takes)] as const, gain: last ? peak : 0.85 * peak}, ...(last ? [{at: [beat, 0, at + takes * 0.9 + 0.32] as const, gain: 0}] : [])]; })]},
        {kind: 'room', from: ['sew', 0], to: ['bow', 1], gain: 0.09}, {kind: 'leaves', from: ['small', 0], to: ['bow', 1], gain: 0.02},
      ],
      hits: [
        ...YEARS.slice(1).map(({beat, at}, i) => ({kind: 'cloth' as const, at: [beat, 0, at - 0.12] as const, gain: 0.46 + 0.02 * i})),
        {kind: 'cloth', at: ['bow', 0, 1.9], gain: 0.42},
      ],
      sprinkles: [], pads: [],
    },
  },
  air: {haze: 0, veil: 0, disc: 0, stars: 0},
  createPath,
  look: cinema<HemPath>({
    grade: {...grades.day, exposure: 0.74, vignette: 0.05, shutter: 0.4},
    extras: () => ({focus: (path, t) => { const away = path.awayAt(t), unit = t < path.swap ? NEAR : ROOM; return {distance: away * unit, blur: t < path.swap ? 0.05 * ease(0.8, 0.3, away) + 0.012 : 0.03 * ease(1.6, 0.5, away)}; }}),
  }),
  build(stage) {
    const upright = frame === 'portrait', {three} = stage, sky = createSky(three, stage.noise, stage.air), bench = new three.Group(), room = new three.Group();
    // ---- 缝纫机这边：一大片布、一面墙、一台机器、一只手
    const COLS = 260, ROWS = 240, LONG = 2.6, WIDE = 2.4, sheet = new three.PlaneGeometry(WIDE, LONG, COLS, ROWS).rotateX(-Math.PI / 2).translate(0.25, 0, -0.35), spots = sheet.getAttribute('position'), lay = new Float32Array(spots.count * 2);
    for (let i = 0; i < spots.count; i += 1) { const [x, z] = [spots.getX(i), spots.getZ(i)]; spots.setY(i, swell(x, z)); lay.set([x, z], i * 2); }
    sheet.setAttribute('aLay', new three.BufferAttribute(lay, 2)); sheet.computeVertexNormals();
    const cloth = createSolids(stage, {geometry: sheet, ...cotton({color: DYES[0]![0]}), thin: true, surface: 'albedo = weave(albedo, vLay, texture2D(uNoise, vLay*vec2(1.1, .8)).g);'});
    cloth.mesh.scale.setScalar(NEAR);
    const plaster = 'vec4 g = noiseOn(vWorld*.05, n), h = noiseOn(vWorld*.6, n); albedo *= .97 + .05*g.g + .02*h.b;';
    const back = createSolids(stage, {geometry: new three.PlaneGeometry(1, 1), color: WALL, roughness: 1, gloss: 0, surface: plaster}); back.place(0, [0, 0, -1.25 * NEAR], [400, 200, 1]);
    const machine = createMachine(stage, RED); machine.group.scale.setScalar(NEAR / 100);
    const yarn = {geometry: new three.CapsuleGeometry(0.5, 1.6, 6, 12).rotateZ(Math.PI / 2).scale(1 / 2.6, 1, 1), color: RED, roughness: 0.85, gloss: 0.3, surface: '{ float twist = cos((vLocal.x*9. + atan(vLocal.z, vLocal.y))*2.); albedo *= .82 + .22*twist; }'};
    const RUN = 420, seam = createSolids(stage, {...yarn, count: RUN}), hems = createSolids(stage, {...yarn, geometry: yarn.geometry.clone(), count: 192});
    seam.mesh.scale.setScalar(NEAR); hems.mesh.scale.setScalar(ROOM);
    const palm = createHand(stage, {elbow: scale([0.26, 0.12, 0.46], NEAR), size: 0.175 * NEAR, skin: hex('#e9ae7e'), sleeve: hex('#c9a05a')});
    bench.add(cloth.mesh, back.mesh, machine.group, seam.mesh, palm.group);
    const pinch = createHand(stage, {elbow: scale(upright ? [0.5, 0.5, 0.7] : [0.62, 0.42, 0.3], ROOM), pinch: 0.03, size: 0.17 * ROOM, skin: hex('#e9ae7e'), sleeve: hex('#c9a05a')});
    // ---- 屋里这边：墙、地板、孩子、妈妈
    const wall = createSolids(stage, {geometry: new three.PlaneGeometry(1, 1), color: WALL, roughness: 1, gloss: 0, surface: plaster}); wall.place(0, [0, 0, -6.5], [200, 120, 1]);
    const skirting = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), color: hex('#f3ece0'), roughness: 0.6}); skirting.place(0, [0, 0.45, -6.4], [200, 0.9, 0.24]);
    const boards = createSolids(stage, {geometry: new three.PlaneGeometry(200, 60).rotateX(-Math.PI / 2), color: hex('#c9a77c'), roughness: 0.55, gloss: 0.6, surface: '{ float row = floor(vWorld.z/1.1), shift = dice(vec2(row, 3.)).y, piece = floor(vWorld.x/9. + shift); float pick = dice(vec2(row, piece)).x; vec4 g = noiseOn(vWorld*vec3(.09, 1., 1.4) + pick*9., n); albedo *= (.9 + .16*pick)*(.86 + .26*g.g); vec2 gap = abs(fract(vec2(vWorld.x/9. + shift, vWorld.z/1.1)) - .5)*vec2(9., 1.1); vec2 w = max(vec2(.02), fwidth(vWorld.xz)); albedo *= 1. - .35*smoothstep(4.5 - w.x, 4.5, gap.x)*1. - .35*smoothstep(.55 - w.y, .55, gap.y); }'}); boards.place(0, [0, 0, 0]);
    const trousers = createTrousers(stage, ROOM), legs = createSolids(stage, {geometry: new three.CylinderGeometry(1, 0.86, 1, 40, 12, true).translate(0, 0.5, 0), color: hex('#dc9562'), roughness: 0.62, count: 2}), socks = createSolids(stage, {geometry: new three.CylinderGeometry(1.03, 0.92, 1, 40, 6).translate(0, 0.5, 0), color: hex('#f4efe4'), roughness: 1, gloss: 0, count: 2, surface: 'n = ribbed(n, atan(vLocal.x, vLocal.z)*36., .004); albedo *= .97;', declare: 'vec3 ribbed(vec3 n, float x, float h){ return n; }'});
    const [kid, youth, mum, later] = [createActor(stage, KID), createActor(stage, YOUTH), createActor(stage, MUM), createActor(stage, LATER)], [kidBox, youthBox] = [new three.Group(), new three.Group()];
    kidBox.add(kid.group); youthBox.add(youth.group);
    // 演员的影子由一张合起来的皮投，自带的裤子也在里头。不画它的时候得让它也别投，不然布裤子上平白多一块影子
    const unpants = (one: Actor, color: V3) => { const {geometry} = one.parts[one.parts.length - 1]!.mesh, tint = geometry.getAttribute('aTint'), all = geometry.getIndex()!, rest: number[] = []; for (let i = 0; i < all.count; i += 3) { const k = all.getX(i); if (Math.abs(tint.getX(k) - color[0]) + Math.abs(tint.getY(k) - color[1]) > 1e-4) rest.push(k, all.getX(i + 1), all.getX(i + 2)); } const without = new three.BufferAttribute(new Uint32Array(rest), 1); return (off: boolean) => { geometry.setIndex(off ? without : all); }; };
    const [kidPants, youthPants] = [unpants(kid, KID.pants!.color!), unpants(youth, LAST.faded)]; kidPants(true);
    const jeans = youth.parts.find(part => part.mesh.geometry.getAttribute('aBake') && (part.mesh.material as THREE.ShaderMaterial).fragmentShader?.includes('aged('))!;
    const his = createCuffs(stage, youth, {...JEANS, surface: `albedo = weave(${vec(mix3(LAST.faded, LAST.fresh, 0.16))}, vLay.yx*${LAST.tall.toFixed(2)}, .5);`}, {fold: CUT, band: BAND / LAST.tall, middle: 0.051, round: [0.0432, 0.0455], sock: hex('#f4efe4')});
    const mine = createCuffs(stage, later, {...LATER.pants, color: LATER.pants!.color!, surface: `${LATER.pants!.surface}albedo *= 1. + .85*max(-vLay.z, 0.);`}, {...HERS, middle: 0.0445, round: [0.0372, 0.0385]});
    room.add(wall.mesh, skirting.mesh, boards.mesh, trousers.mesh, legs.mesh, socks.mesh, hems.mesh, kidBox, youthBox, mum.group, later.group, pinch.group);

    const bodies = [...kid.parts, ...youth.parts, his, ...mum.parts, ...later.parts, mine], solid = [cloth, ...machine.parts, seam, ...palm.parts, skirting, trousers, legs, socks, hems, ...pinch.parts, ...bodies];
    const shadow = createShadow(stage, solid, {center: [0, 0, 0], reach: 13, away: 40, size: 3072, soft: 0.03});
    shadow.cover(...solid, back, wall, boards);
    const page = createPage(three), [left, line] = upright ? [52, 236] : [84, 236], ink = hex('#2b3442');
    const say = (text: string, size: number | undefined, x: number, y: number, fit?: number) => page.add(createText(three, {text, size, fit, family: 'title', color: ink}), x, y);
    const ages = YEARS.map(({age}) => ({age, faces: [say(String(age), upright ? 132 : 138, left, line), say('岁', 42, left + (age > 9 ? 2 : 1) * (upright ? 74 : 77) + 13, line)]}));
    const ending = say('裤脚还剩一道没放，\n他已经比妈妈高了。', undefined, left, line + (upright ? 104 : 96), upright ? 592 : 500);
    const parts = [sky, cloth, back, machine, seam, hems, palm, wall, skirting, boards, trousers, legs, socks, kid, youth, his, mum, later, mine, pinch, shadow, page];
    return {
      objects: [shadow.mesh, sky.mesh, bench, room, page.group],
      update(path, t) {
        const here = t < path.swap, pose = path.cameraAt(t), away = path.awayAt(t), pixel = (away * 2 * Math.tan((pose.fov * Math.PI) / 360)) / 1080, fat = Math.max(0.00075, pixel * 1.15);
        bench.visible = here; room.visible = !here;
        for (const one of solid) one.mesh.visible = one === undefined ? false : here === (one === cloth || one === seam || machine.parts.includes(one as never) || palm.parts.includes(one as never));
        if (here) {
          const feed = path.feedAt(t);
          cloth.place(0, [0, 0, -feed]); cloth.commit(); machine.run(PACE * t); palm.update(path.hand(t));
          for (let i = 0; i < RUN; i += 1) { const s = (i - 40) * STITCH, {at: [x, z], way} = lineAt(s), sewn = z - feed <= 0.0004; seam.place(i, [x, swell(x, z) + 0.0003, z - feed], sewn ? [STITCH * 0.74, fat * 0.8, fat] : [0, 0, 0], [0, way + 0.06, 0]); }
          seam.commit(); shadow.refresh([0, 2, -2]);
        } else {
          const wear = path.wearAt(t), big = wear.age >= 13, lane = 0.0525 * wear.tall * ROOM;
          trousers.shape(wear);
          for (const side of [0, 1]) { const x = (side ? 1 : -1) * lane; legs.place(side, [x, 0.05 * wear.tall * ROOM, -0.02], [0.0275 * wear.tall * ROOM, 0.3 * wear.tall * ROOM, 0.0275 * wear.tall * ROOM]); socks.place(side, [x, 0.035 * wear.tall * ROOM, -0.02], [0.036 * wear.tall * ROOM, 0.075 * wear.tall * ROOM, 0.036 * wear.tall * ROOM]); }
          legs.commit(); socks.commit();
          for (let i = 0; i < 192; i += 1) { const side = i < 96 ? -1 : 1, u = (i % 96) / 96, a = u * 2 * Math.PI - Math.PI; hems.place(i, trousers.stitchAt(side, a), u <= wear.sewn ? [STITCH * 0.8 * (wear.tall / 1.12), fat * 1.4, fat] : [0, 0, 0], [0, a, 0.05]); }
          hems.commit();
          kidBox.visible = !big; youthBox.visible = big; kidBox.scale.setScalar((wear.tall * ROOM) / SMALL); youthBox.scale.setScalar((wear.tall * ROOM) / GROWN);
          for (const part of kid.parts) part.mesh.visible = !big && part.mesh.visible; for (const part of youth.parts) part.mesh.visible = big;
          if (big) youth.pose(path.youth(t)); else kid.pose(path.boy(t)); const close = away < (upright ? 3.6 : 1.9) && t > path.timeline.when('let', 0); pinch.group.visible = close; for (const part of pinch.parts) part.mesh.visible = close; if (close) pinch.update(path.tug(t)); const old = t > path.timeline.when('tall', 0), bent = t > path.timeline.when('tall', 0, 0.8);   // 拉开的半路上换成自己的裤子，后面好蹲
          for (const [who, shown] of [[mum, !old], [later, old]] as const) { who.group.visible = shown; for (const part of who.parts) part.mesh.visible = part.mesh.visible && shown; if (shown) who.pose(path.mum(t)); }
          mine.mesh.visible = old; if (old) mine.shape([0, path.rolled(t)]);
          for (const one of [trousers, legs, socks, hems]) one.mesh.visible = !bent; jeans.mesh.visible = his.mesh.visible = bent; youthPants(!bent); if (bent) his.shape([1, 1]);
          shadow.refresh([2, 7, -1]);
        }
        page.follow(pose);
        const {age} = path.wearAt(t), known = !here && t > path.timeline.when('small', 0, 1.1);
        for (const one of ages) for (const face of one.faces) face.show(known && one.age === age ? 1 : 0);
        ending.show(ease(path.timeline.when('tall', 0, 2.3), path.timeline.when('tall', 0, 2.8), t)*ease(path.timeline.when('bow', 0, 0.35), path.timeline.when('bow', 0, -0.05), t));
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
});
export const world = hem('landscape');
