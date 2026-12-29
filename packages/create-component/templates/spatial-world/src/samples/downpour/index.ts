/**
 * 突然下雨：一条街上的人，同一件事，反应各不相同。24 秒横屏，写实和三头身各一版，动作表是同一份。
 *
 * 人群怎么有戏：
 *   1. 先给全场同一件事（第一滴雨），再把人分成几种反应：撑伞的、抱头跑的、躲进雨棚的、不躲的。
 *   2. 同一种反应也错开：每个人听到、抬头、动起来的时刻差零点几秒，最快的和最慢的隔一秒多。
 *   3. 大多数人往一个方向走，主角反着来：都在跑，老人站着接雨；都躲着，小孩在雨里转圈。
 *   4. 镜头先看全场，再挑出几个人，最后落到一张脸上。群众只在主角身后动，不抢戏。
 *   5. 每种反应收在一个动作里就够了，前后各留半秒停顿，观众才来得及看懂。
 *
 * 声音：这里现算的雨只是占位，正片里换成搜来的真雨声。
 *   一整条连续的真录音从头铺到尾，只动音量和冷暖：街上闷一点，贴着雨棚亮一点，伞遮过来就只剩低的。拆成一粒粒再叠，反而像静电。
 *   动作声挑三样就够：撑伞一下、小孩踩水两三步、伞遮过来雨声变闷。它们响的时候，雨让 3 分贝。
 */
import {createActing, createActor, createCrowd, type Acting, type ActorKey, type ActorLook} from '../../stage/actor';
import {cinema, studio} from '../../stage/cinema';
import {person, type Dress, type Who} from '../../stage/figure';
import {add, ease, mix, mix3, type V3} from '../../stage/maths';
import {createShadow} from '../../stage/solids';
import {createShots, sunAt, type Shots, type Timeline} from '../../stage/timeline';
import type {Light, Path, Shot, World} from '../../stage/types';
import {createRain, createStreet, createUmbrellas, UMBRELLA} from './street';

type Style = NonNullable<Dress['style']>;
/** 第几秒掉下第一滴，下透要多久 */
const FIRST = 4.6, SOAK = 3.2;
/** 每一段几秒 */
const SECONDS = {walk: 4.6, drop: 3, run: 5, wait: 4.8, share: 7};

// ---------------------------------------------------- 群众：在哪、往哪边走、怎么反应
type Walker = {who: Who; at: V3; way: 1 | -1; does: 'umbrella' | 'run' | 'cover'; late: number; dress?: Dress; umbrella?: string};
/** 各走各的道：往右的和往左的隔开排，一条街的人才不会迎面穿过去 */
const LANES = {right: [-0.05, 1.2, -0.75, 0.7], left: [0.3, -1.1, -0.4]};
const WALKERS: Walker[] = [
  {who: 'man', at: [-4.3, 0, -0.75], way: 1, does: 'umbrella', late: 0.5, umbrella: '#28405e', dress: {top: '#6b6256', pants: '#3d4654'}},
  {who: 'woman', at: [-5.4, 0, -0.4], way: -1, does: 'run', late: 0.35, dress: {top: '#4f6b5c', pants: '#6d5a48', hair: '#6b4a30', skin: '#d9a27a'}},
  {who: 'uncle', at: [3.3, 0, 1.2], way: 1, does: 'umbrella', late: 1.1, umbrella: '#b08a3a', dress: {top: '#4d5b78', pants: '#53504f', skin: '#d8ab88'}},
  {who: 'man', at: [4.7, 0, 0.3], way: -1, does: 'run', late: 0.2, dress: {top: '#8f5a3c', pants: '#4b494b', hair: '#2e2521', skin: '#8f6045'}},
  {who: 'woman', at: [5.6, 0, -0.4], way: -1, does: 'umbrella', late: 0.7, umbrella: '#3d6e68', dress: {top: '#a08a62', pants: '#4a4f5c', hair: '#8a5a34'}},
  {who: 'child', at: [4.2, 0, -0.4], way: -1, does: 'cover', late: 0.9, dress: {top: '#a8843c', pants: '#5a4a44', hair: '#3a2a24'}},
  {who: 'man', at: [-2.1, 0, -0.75], way: 1, does: 'cover', late: 0.75, dress: {top: '#7d3f38', pants: '#6b6256', hair: '#7a5a3a'}},
  {who: 'woman', at: [1.5, 0, -1.1], way: -1, does: 'cover', late: 0.45, dress: {top: '#5d6b8a', pants: '#4b494b', hair: '#2e2521', skin: '#b98260'}},
  {who: 'uncle', at: [-5.8, 0, 0.3], way: -1, does: 'umbrella', late: 0.9, umbrella: '#7a4a5c', dress: {top: '#7a5a40', pants: '#3d4654'}},
  {who: 'woman', at: [6.6, 0, 0.3], way: -1, does: 'run', late: 0.6, dress: {top: '#9c5743', pants: '#53504f'}},
  {who: 'man', at: [14, 0, -0.4], way: -1, does: 'umbrella', late: 0.4, umbrella: '#46506a', dress: {top: '#5b6e58', pants: '#53504f', skin: '#c08a62'}},
  {who: 'elder', at: [-7.2, 0, -1.1], way: -1, does: 'umbrella', late: 1.3, umbrella: '#5a6048', dress: {top: '#6b5a6e', pants: '#4b494b'}},
  {who: 'man', at: [6.3, 0, -0.05], way: 1, does: 'run', late: 0.5, dress: {top: '#94866f', pants: '#4b4f5a', hair: '#4a3a32'}},
  {who: 'woman', at: [-3.4, 0, -0.4], way: -1, does: 'umbrella', late: 0.25, umbrella: '#a8683c', dress: {top: '#6d7f86', pants: '#6d5a48', hair: '#8a5a34'}},
  // 街两头的：只在大全景里看得见，换换颜色就够了
  ...Array.from({length: 14}, (_, i): Walker => {
    const pick = (list: string[], k: number) => list[(i * k + 1) % list.length]!, right = i % 2 === 0, pickZ = LANES[right ? 'right' : 'left'];
    return {
      who: (['man', 'woman', 'uncle', 'woman', 'elder'] as const)[(i * 3) % 5]!, at: [right ? 7.4 + i * 0.52 : -6.4 - i * 0.42, 0, pickZ[(i >> 1) % pickZ.length]!], way: right ? 1 : -1, does: i % 3 === 1 ? 'run' : 'umbrella', late: 0.2 + ((i * 0.37) % 1.2),
      umbrella: pick(['#28405e', '#5a6048', '#7a4a5c', '#8a5a34', '#3a3f48'], 2), dress: {top: pick(['#6b6256', '#4f6b5c', '#8f5a3c', '#4d5b78', '#7a6a86', '#94866f'], 5), pants: pick(['#3d4654', '#53504f', '#6d5a48'], 2), hair: pick(['#2e2521', '#6b4a30', '#4a3a32'], 1)},
    };
  }),
];
/** 躲进雨棚的三个人各站哪 */
const COVER: V3[] = [[-0.85, 0, -1.55], [-1.5, 0, -1.72], [-3.15, 0, -1.6]];
const HEADS: Record<Style, number> = {real: 1, toy: 0.62}; // 抱头的手举多高，三头身胳膊短，捂着两边就行

/** 走一段正好在 until 那一刻走到 at：按他自己的步子倒推从哪儿出发 */
const strolling = (look: ActorLook, at: V3, way: number, until: number, style: Style): V3 => {
  const [step, beat] = style === 'toy' ? [0.24, 0.44] : [0.37, 0.53], pace = look.frame?.pace ?? 1;
  return add(at, [-way * (until / (beat / Math.sqrt(pace)) - 1.3) * step * pace * 0.96 * (look.height ?? 1), 0, 0]);
};
/** 跑这么远用几秒 */
const dash = (look: ActorLook, from: V3, to: V3, style: Style) => (Math.hypot(to[0] - from[0], to[2] - from[2]) / (style === 'toy' ? 0.24 : 0.37) / (look.height ?? 1) + 2.3) * (style === 'toy' ? 0.23 : 0.29);

const umbrellaIn = (style: Style, up: boolean): ActorKey['right'] => ({near: up ? [-0.07, style === 'toy' ? -0.02 : 0, style === 'toy' ? 0.2 : 0.19] : [style === 'toy' ? -0.2 : -0.13, style === 'toy' ? -0.14 : -0.27, 0.08], hand: 'grip', thick: 0.02});
const overHead = (style: Style): Pick<ActorKey, 'left' | 'right'> => {
  const high = 0.33 * HEADS[style], out = style === 'toy' ? 0.2 : 0.05;
  return {left: {near: [out, high, 0.05], hand: style === 'toy' ? 'self' : 'flat'}, right: {near: [-out, high - 0.015, 0.09], hand: style === 'toy' ? 'self' : 'flat'}};
};
const UP: V3 = [0, 6, 1.2];
/** 一串脚步：从这一段的第 from 秒起，每 every 秒一步 */
const paces = (beat: keyof typeof SECONDS, count: number, from: number, every: number, gain: number) => Array.from({length: count}, (_, i) => ({kind: 'thud' as const, at: [beat, (from + i * every) / SECONDS[beat]] as const, gain: gain * (i % 2 ? 0.8 : 1), size: 0.06}));

function crowdActing(timeline: Timeline, style: Style, looks: ActorLook[]) {
  let hidden = 0;
  return WALKERS.map(({at, way, does, late}, i) => {
    const look = looks[i]!, hears = FIRST + late, face = way * 90;
    const from = strolling(look, at, way, hears, style);
    const keys: ActorKey[] = [
      {beat: 'walk', at: 0, go: from, turn: face, ...(does === 'umbrella' ? {right: umbrellaIn(style, false)} : {})},
      {beat: 'walk', at: 0, later: 0.01, go: at, takes: hears},
      {beat: 'walk', at: 0, later: hears - 0.15, look: add(at, [way * 1.5, 5, 0.6]), mood: 'surprised'},
    ];
    if (does === 'umbrella') {
      const onward: V3 = [at[0] + way * 13, 0, at[2]]; // 一直走出画面，别停在主角跟前
      keys.push(
        {beat: 'walk', at: 0, later: hears + 0.35, right: umbrellaIn(style, true), look: 'ahead', mood: 'calm'},
        {beat: 'walk', at: 0, later: hears + 1.5, go: onward},
      );
    } else {
      const to: V3 = does === 'cover' ? COVER[hidden++]! : [at[0] + way * 11, 0, at[2]];
      keys.push(
        {beat: 'walk', at: 0, later: hears + 0.3, ...overHead(style), look: 'ahead', mood: 'worried', takes: 0.35},
        {beat: 'walk', at: 0, later: hears + 0.55, go: to, bend: 13, takes: dash(look, at, to, style)},
      );
      if (does === 'cover') {
        const safe = hears + 0.55 + dash(look, at, to, style);
        keys.push({beat: 'walk', at: 0, later: safe, turn: 8 - i * 3, bend: 0, takes: 0.8}, {beat: 'walk', at: 0, later: safe + 0.1, left: 'rest', right: 'rest', mood: 'calm'}, {beat: 'wait', at: 0.45, look: [-0.8, 0.7, 1.6], mood: 'happy'});
      }
    }
    return createActing(timeline, look, keys);
  });
}

// ---------------------------------------------------- 主角五个人
/** 这条片子按早先的几款头发定的镜头 */
const CUT: Partial<Record<Who, Partial<Dress>>> = {man: {cut: 'short'}, woman: {cut: 'bob'}, elder: {cut: 'swept', hair: '#9a958e'}};
const MAIN: Who[] = ['elder', 'woman', 'child', 'man', 'uncle'];
type Cast = Record<Who, Acting>;
function mainActing(timeline: Timeline, style: Style): Cast {
  const look = (who: Who) => person(who, {style, ...CUT[who]}), near = style === 'toy' ? 0.62 : 0.5;
  const [stand, end]: [V3, V3] = [[0.2, 0, 0.7], [0.85, 0, 0.7]];
  const cast = {} as Cast;
  // 老人：都在跑，他站住，伸手接雨，然后照旧慢慢走
  cast.elder = createActing(timeline, look('elder'), [
    {beat: 'walk', at: 0, go: strolling(look('elder'), stand, 1, 5, style), turn: 90},
    {beat: 'walk', at: 0, later: 0.01, go: stand, turn: 62, takes: 5},
    {beat: 'drop', at: 0, later: 0.35, look: add(stand, [1.2, 5, 1.6])},
    {beat: 'drop', at: 0, later: 1, left: {near: [0.1, style === 'toy' ? -0.02 : -0.04, style === 'toy' ? 0.24 : 0.27], hand: 'up'}, takes: 1},
    {beat: 'drop', at: 0, later: 1.7, look: t => cast.elder.head(t).map((v, i) => v + [0.45, -0.38, 0.45][i]!) as V3, mood: 'happy'},
    {beat: 'run', at: 0.55, left: 'rest', look: 'ahead', mood: 'calm'},
    {beat: 'run', at: 0.75, go: end, turn: 64},
    {beat: 'share', at: 0.24, look: t => add(cast.woman.head(t), [-0.25, 0.42, 0]), mood: 'surprised'},
    {beat: 'share', at: 0.46, look: t => cast.woman.head(t), mood: 'happy'},
    {beat: 'share', at: 0.62, nod: 'yes'},
  ]);
  // 女青年：最先撑开伞，走过去了，看见老人没伞，折回来分他一半
  const beside: V3 = [end[0] + near * 0.94, 0, end[2] + near * 0.5], passed: V3 = [2.6, 0, -0.05];
  cast.woman = createActing(timeline, look('woman'), [
    {beat: 'walk', at: 0, go: strolling(look('woman'), [2.2, 0, -0.05], 1, 4.9, style), turn: 90, right: umbrellaIn(style, false)},
    {beat: 'walk', at: 0, later: 0.01, go: [2.2, 0, -0.05], takes: 4.9},
    {beat: 'drop', at: 0, later: 0.25, look: [3.4, 5, 0.6], mood: 'surprised'},
    {beat: 'drop', at: 0, later: 0.6, right: umbrellaIn(style, true), look: 'ahead', mood: 'calm'},
    {beat: 'run', at: 0.5, go: passed},
    {beat: 'wait', at: 0.3, look: t => cast.elder.head(t), mood: 'worried'},
    {beat: 'share', at: 0, later: -1, go: beside, turn: end},
    {beat: 'share', at: 0.2, right: {near: [-0.03, style === 'toy' ? 0.03 : 0.07, style === 'toy' ? 0.25 : 0.27], hand: 'grip', thick: 0.02}, look: t => cast.elder.head(t), mood: 'happy', takes: 0.9},
  ]);
  // 小孩：越下越高兴，仰着脸张开胳膊转圈
  const pool: V3 = [-0.9, 0, 1.45], arms: Pick<ActorKey, 'left' | 'right'> = {left: {near: [0.34, 0.1, 0.05], hand: 'up'}, right: {near: [-0.34, 0.1, 0.05], hand: 'up'}};
  cast.child = createActing(timeline, look('child'), [
    {beat: 'walk', at: 0, go: strolling(look('child'), [-1.9, 0, 1.2], 1, 5.1, style), turn: 90},
    {beat: 'walk', at: 0, later: 0.01, go: [-1.9, 0, 1.2], turn: 60, takes: 5.1},
    {beat: 'drop', at: 0, later: 0.6, look: add(pool, UP), mood: 'surprised'},
    {beat: 'run', at: 0, later: 0.2, go: pool, turn: 10, mood: 'happy', takes: 1.1},
    {beat: 'run', at: 0, later: 1.2, ...arms, look: t => add(cast.child.head(t), [0, 3, 1.4])},
    ...[100, 190, 280, 10].map((turn, i): ActorKey => ({beat: 'run', at: 0, later: 2.2 + i * 0.75, turn, takes: 0.72})),
    ...[-80, -170, 100, 10].map((turn, i): ActorKey => ({beat: 'wait', at: 0.38, later: i * 0.72, turn, takes: 0.7})),
  ]);
  // 男青年抱头跑进雨棚；中年男先愣住，护着肚子小跑，挤进来以后探手试试还下不下
  const [first, second]: [V3, V3] = [[-2.05, 0, -1.5], [-2.65, 0, -1.45]];
  cast.man = createActing(timeline, look('man'), [
    {beat: 'walk', at: 0, go: strolling(look('man'), [1.2, 0, 0.3], -1, 4.8, style), turn: -90},
    {beat: 'walk', at: 0, later: 0.01, go: [1.2, 0, 0.3], takes: 4.8},
    {beat: 'drop', at: 0, later: 0.35, look: [0, 5, 0.8], mood: 'surprised'},
    {beat: 'run', at: 0, later: -0.35, ...overHead(style), look: 'ahead', mood: 'worried', takes: 0.4},
    {beat: 'run', at: 0, go: first, bend: 14, takes: dash(look('man'), [1.2, 0, 0.3], first, style)},
    {beat: 'run', at: 0.82, turn: 12, bend: 0, takes: 0.9},
    {beat: 'run', at: 0.9, left: 'rest', right: 'rest', mood: 'calm'},
    {beat: 'wait', at: 0, right: {near: [-0.03, 0.3 * HEADS[style], 0.12], hand: 'self'}, takes: 0.6}, // 抹一把脸上的水
    {beat: 'wait', at: 0.26, right: 'rest', look: t => cast.child.head(t), mood: 'happy'},
  ]);
  cast.uncle = createActing(timeline, look('uncle'), [
    {beat: 'walk', at: 0, go: strolling(look('uncle'), [-1.1, 0, -0.4], -1, 5.2, style), turn: -90},
    {beat: 'walk', at: 0, later: 0.01, go: [-1.1, 0, -0.4], takes: 5.2},
    {beat: 'drop', at: 0, later: 0.8, look: [-1.4, 5, 0.6], mood: 'surprised'},
    {beat: 'run', at: 0, later: 0.35, look: 'ahead', mood: 'worried', right: {near: [-0.04, -0.12, 0.17], hand: 'self'}, takes: 0.4},
    {beat: 'run', at: 0, later: 0.5, go: second, bend: 8, takes: dash(look('uncle'), [-1.1, 0, -0.4], second, style) * 1.15},
    {beat: 'run', at: 0.78, turn: 20, bend: 0, takes: 0.9},
    {beat: 'run', at: 0.95, right: 'rest', left: {near: [0.12, -0.02, 0.27], hand: 'up'}, look: t => add(cast.uncle.head(t), [0.15, 0.6, 0.8]), mood: 'worried', takes: 0.9},
    {beat: 'wait', at: 0.3, nod: 'no'},
    {beat: 'wait', at: 0.42, left: 'rest', look: t => cast.child.head(t), mood: 'happy'},
  ]);
  return cast;
}

// ---------------------------------------------------- 镜头：先看全场，再挑人，最后落到一张脸上
const shotsOf = (style: Style): Shot[] => {
  const toy = style === 'toy', low = toy ? -0.13 : 0;
  return [
    {beat: 'walk', at: 0, soft: 1, from: {eye: [-5.2, 4.1, 10.2], look: [0.2, 0.7, -0.6], fov: 32}, to: {eye: [-1.3, 1.5, 6], look: [0.35, 0.62 + low / 2, 0], fov: 30}},
    {beat: 'drop', at: 0, later: 0.3, soft: 0.6, from: {eye: [1.75, 0.92 + low, 2.75], look: [0.3, 0.74 + low, 0.62], fov: toy ? 30 : 26}, to: {eye: [1.55, 0.9 + low, 2.45], look: [0.32, 0.74 + low, 0.66], fov: toy ? 28 : 24}},
    {beat: 'run', at: 0, soft: 0.4, from: {eye: [0.8, 1.05, 5.6], look: [-0.1, 0.62, -0.3], fov: 30}, to: {eye: [-0.4, 0.95, 5], look: [-0.9, 0.62, -0.4], fov: 29}},
    {beat: 'wait', at: 0, soft: 0.4, from: {eye: [-1.3, 0.95 + low, 1.9], look: [-2.25, 0.8 + low, -1.5], fov: 27}, to: {eye: [-1.45, 0.95 + low, 1.55], look: [-2.25, 0.82 + low, -1.5], fov: 27}},
    {beat: 'wait', at: 0.5, soft: 0.4, from: {eye: [0.1, 0.42, 3.9], look: [-0.86, 0.5, 1.4], fov: 25}, to: {eye: [-0.1, 0.4, 3.6], look: [-0.88, 0.5, 1.4], fov: 25}},
    {beat: 'share', at: 0, soft: 0.5, from: {eye: [2.3, 1.02 + low, 3.7], look: [1.15, 0.74 + low, 0.62], fov: 28}, to: {eye: [2.02, 0.98 + low, 2.75], look: [1.05, 0.79 + low, 0.66], fov: 26}},
    {beat: 'share', at: 0.55, soft: 0.9, from: {eye: [1.3, 0.92 + low, 2.5], look: [1.02, 0.84 + low, 0.72], fov: toy ? 27 : 20}, to: {eye: [1.14, 0.88 + low, 2.1], look: [0.93, toy ? 0.73 : 0.85, 0.71], fov: toy ? 22 : 10}},
  ];
};
const fine: Light = {sun: sunAt(40, 150), sunColor: [1.5, 1.24, 0.94], zenith: [0.17, 0.2, 0.26], horizon: [0.42, 0.42, 0.42], glow: [0.2, 0.15, 0.1], fog: 0.004};
const wet: Light = {sun: sunAt(52, 150), sunColor: [0.27, 0.3, 0.34], zenith: [0.115, 0.135, 0.165], horizon: [0.19, 0.215, 0.245], glow: [0.03, 0.03, 0.03], fog: 0.03};
const air = {haze: 0.01, veil: 0.6, disc: 0, stars: 0};

type Street = Path & {cast: Cast; crowd: Acting[]; rain(t: number): number; shots: Shots};
export const downpour = (style: Style): World<Street> => {
  const looks = WALKERS.map(({who, dress}) => person(who, {style, ...CUT[who], ...dress})), main = MAIN.map(who => person(who, {style, ...CUT[who]}));
  return {
    story: {
      title: '突然下雨', description: '同一场雨，一条街上的人反应各不相同；最后一把伞分了一半出去。',
      beats: [{id: 'walk', seconds: SECONDS.walk, label: '晴天，街上人来人往'}, {id: 'drop', seconds: SECONDS.drop, label: '第一滴雨，老人伸手去接'}, {id: 'run', seconds: SECONDS.run, label: '跑的跑，撑伞的撑伞'}, {id: 'wait', seconds: SECONDS.wait, label: '雨棚下的人看着小孩转圈'}, {id: 'share', seconds: SECONDS.share, label: '她折回来，分他一半伞'}],
      words: {}, narration: [],
      // 只留雨、撑伞、脚步。伞遮过来那一刻，高处的沙沙声先没，剩下低的，听着就到了伞底下
      sound: {
        layers: [
          {kind: 'air', from: ['walk', 0], to: ['drop', 0.6], gain: 0.5},
          {kind: 'stream', from: ['drop', 0.02], to: ['wait', 0.2], gain: [0.16, 1]}, {kind: 'stream', from: ['run', 0.8], to: ['share', 0.4], gain: 0.55}, {kind: 'stream', from: ['share', 0.2], to: ['share', 1], gain: 0.4},
          {kind: 'rain', from: ['drop', 0.4], to: ['share', 0.4], gain: [0.06, 0.14]},
        ],
        hits: [{kind: 'fold', at: ['drop', 0.2], gain: 0.28}, {kind: 'fold', at: ['drop', 0.42], gain: 0.12}, ...paces('walk', 8, 0.9, 0.53, 0.06), ...paces('run', 14, 0.3, 0.29, 0.08), ...paces('wait', 6, 0.1, 0.45, 0.08)],
        sprinkles: [], pads: [],
      },
    },
    air,
    look: cinema<Street>({
      grade: t => ({...studio, curve: 'film', grain: 0.008, exposure: 1.02, contact: 0.8, contrast: 1.06, vignette: 0.1, bloom: 0.1, tone: 0.35, saturation: mix(1.05, 0.96, ease(FIRST, FIRST + SOAK, t))}), air,
      extras: () => ({focus: (path, t) => { // 近景对在主角脸上，全景收小
        const {shot} = path.shots.at(t), {eye} = path.cameraAt(t), who = [undefined, 'elder', undefined, 'man', 'child', 'elder', 'elder'][shot] as Who | undefined;
        const at = who ? path.cast[who].head(t) : ([0, 0.6, 0] as V3);
        return {distance: Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]), blur: who ? 0.16 : 0.03};
      }}),
    }),
    createPath: timeline => {
      const shots = createShots(timeline, shotsOf(style));
      const rain = (t: number) => ease(FIRST, FIRST + SOAK, t), dim = (t: number) => ease(FIRST - 1.2, FIRST + 2.2, t), hope = (t: number) => ease(timeline.when('share', 0.25), timeline.when('share', 0.8), t);
      return {
        timeline, shots, rain, cameraAt: shots, cast: mainActing(timeline, style), crowd: crowdActing(timeline, style, looks),
        lightAt: t => {
          const u = dim(t), of = (key: 'sun' | 'sunColor' | 'zenith' | 'horizon' | 'glow') => mix3(fine[key], wet[key], u);
          // 伞撑过来以后，光慢慢暖一点。脸在伞影里，照不到太阳，靠天光提亮
          // 阴雨天的味道靠暗下去的伞底和墙脚：地面不往上映光（bounce 填黑），亮处用 film 早早收住，伞才够红
          return {bounce: [0, 0, 0], sun: of('sun'), sunColor: mix3(of('sunColor'), [1.2, 0.88, 0.6], hope(t)), zenith: mix3(of('zenith'), [0.2, 0.185, 0.18], hope(t)), horizon: mix3(of('horizon'), [0.46, 0.36, 0.28], hope(t)), glow: of('glow'), fog: mix(fine.fog, wet.fog, u) * (1 - 0.6 * hope(t))};
        },
      };
    },
    build(stage) {
      const street = createStreet(stage), rain = createRain(stage);
      const crowd = createCrowd(stage, looks), actors = main.map(look => createActor(stage, look));
      // 谁有伞：群众里撑伞的，加上女青年（最后一把）
      const holders = WALKERS.flatMap(({does, umbrella}, i) => (does === 'umbrella' ? [{i, color: umbrella!, opens: FIRST + WALKERS[i]!.late + 0.35}] : []));
      const umbrellas = createUmbrellas(stage, [...holders.map(one => one.color), '#b23a2a'], style === 'toy' ? 0.74 : 0.56);
      const parts = [...crowd.parts, ...actors.flatMap(one => one.parts)];
      const shadow = createShadow(stage, [...parts, ...street.casters, ...umbrellas.solids], {center: [0, 0.6, 0], reach: 5, size: 3072, soft: 0.05});
      shadow.cover(...parts, ...street.solids, ...umbrellas.solids, street.floor);
      return {
        objects: [shadow.mesh, ...crowd.groups, ...actors.map(one => one.group), ...[...street.solids, ...umbrellas.solids, street.floor, rain].map(one => one.mesh)],
        resize(width, height) { street.floor.setSize(width, height); },
        update(path, t) {
          const pose = path.cameraAt(t), wetness = path.rain(t);
          crowd.pose(path.crowd, t, pose);
          MAIN.forEach((who, i) => actors[i]!.pose(path.cast[who](t)));
          const hold = (n: number, acting: Acting, palm: (typeof actors)[number]['palm'], opens: number, lean: number) => {
            const stance = acting(t);
            return umbrellas.place(n, palm(stance, 1).to, stance.turn, ease(opens, opens + 0.6, t), ease(opens + 0.45, opens + 0.85, t), lean);
          };
          holders.forEach(({i, opens}, n) => hold(n, path.crowd[i]!, crowd.people[i]!.palm, opens, 0.05));
          const share = path.timeline.when('share', 0.2), top = hold(holders.length, path.cast.woman, actors[1]!.palm, path.timeline.when('drop', 0, 0.6), 0.05 + 0.2 * ease(share, share + 1, t));
          umbrellas.commit();
          street.update(wetness);
          rain.update(wetness, pose.look, [top[0], top[2], UMBRELLA.radius * ease(5.6, 6, t), top[1] - 0.1], (2 * Math.tan((pose.fov * Math.PI) / 360)) / 1080);
          shadow.refresh([pose.look[0], 0.6, 0]);
        },
        dispose() { for (const one of [street, rain, crowd, ...actors, umbrellas, shadow]) one.dispose(); },
      };
    },
  };
};
export const world = downpour('real');
