/**
 * 越倒越大：钢珠碰倒桌上一枚五厘米的骨牌，一块压一块，每块比前一块大三分之一。队伍钻进桌上的相框，雪地里倒的成了门；再穿过雪地里的大门，是夕阳下的石碑，最后一块十二米，倒下去露出太阳。
 *
 * 什么题目用它：一件小事一路推成大事；一代传一代。前后没有因果就别用，光是好看站不住。
 * 亮点各管各的，去掉一个别的照样跑，只要其中一样就拿那一段：
 *   越倒越大、越大越沉   LINE、HIT、tipped：一共几块、每块多大、哪一刻倒（stage/chain.ts）、倒了多少度
 *   三处地方一条路       gate 和 createRoad：相框、大门是两扇门（road.ts），两边地面一样高，队伍在一条线上。只要一处，留一个 create
 *   镜头跟着尺寸走       beside：机位照正在倒的那块的个头写，块越大退得越远、抬得越高，它在画面里总是那么大
 *   落地有分量           createChips（碎块）、jolt 和 sink（镜头一震、一沉）、quake（沙纹一抖）、look 里的 volume 和 DUST（尘土贴着地推开一圈）
 *   声音跟着尺寸变       LANDINGS：每块砸到下一块的时刻、多大、多低、响多久，配音直接读它
 */
import type * as THREE from 'three';
import {createActing, createActor, wool, type ActorLook} from '../../stage/actor';
import {createBillow, type Plume} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {createChain} from '../../stage/chain';
import {createFloor} from '../../stage/floor';
import {add, clamp01, ease, hex, mix, scale, seededRandom, type V3} from '../../stage/maths';
import {createRoad, type Door, type Road, type Stop} from '../../stage/road';
import {createSets} from '../../stage/sets';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Matter, type Solids} from '../../stage/solids';
import {brushed, lacquer, wood, woven} from '../../stage/surfaces';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {Grade, Lamp, Light, Path, Sound, Stage, World} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';

type Place = 'desk' | 'snow' | 'sand';
const PLACES: Place[] = ['desk', 'snow', 'sand'];
// ---- 可以调的都在这里，单位是米和秒
/** 第一块多高；每块是前一块的几倍；下一块隔多远（按自己的高算） */
const FIRST = 0.055, GROW = 1.35, GAP = 0.85;
/** 每处几块，多厚、多宽（按自己的高算） */
const RUNS: Record<Place, {count: number; thick: number; wide: number}> = {desk: {count: 7, thick: 0.17, wide: 0.52}, snow: {count: 6, thick: 0.075, wide: 0.47}, sand: {count: 6, thick: 0.24, wide: 0.6}};
/** 第几秒碰倒第一块；一米高的那块多久砸到下一块，别的照高度的平方根放长，四倍高就慢一倍；最后一块倒完再看几秒，等尘土落 */
const BEGIN = 1.3, PACE = 0.38, REST = 3.6;
/** 机位和看哪里，按正在倒的那块的高算：往前、往上、往旁边 */
const EYE: V3 = [-1.12, 0.8, 1.62], LOOK: V3 = [1.05, 0.88, -0.35], FOV = 48;
/** 十米的一块砸下来，镜头震多少度 */
const SHAKE = 0.24;
/** 最后一块拍在地上：尘土贴着地推出去多远、堆多高（按它的高算），几秒落完；镜头沉多少（也按它的高算） */
const DUST = {far: 2.1, high: 0.46, lasts: 5}, SINK = 0.03;

/** 整条队伍：在哪一处、第几块、多高、脚尖站在哪（x） */
const LINE: {run: Place; k: number; tall: number; foot: number}[] = [];
for (const run of PLACES) for (let k = 0; k < RUNS[run].count; k += 1) { const last = LINE[LINE.length - 1]; LINE.push({run, k, tall: last ? last.tall * GROW : FIRST, foot: last ? last.foot + last.tall * GAP : 0}); }
const LAST = LINE.length - 1, END = LINE[LAST]!, firstOf = (run: Place) => LINE.findIndex(one => one.run === run);
/** 每块第几秒被撞上：间隔跟着高度的平方根一点点放长。最后一块没有东西可靠，倒到地上要 FALL 秒 */
const HIT = createChain({count: LINE.length, push: BEGIN, first: BEGIN + PACE * Math.sqrt(FIRST), gap: PACE * Math.sqrt(FIRST * GROW), faster: Math.sqrt(GROW)});
const FALL = PACE * 1.75 * Math.sqrt(END.tall);
/** 每块砸到东西的那一刻。声音照它排：note 是多低（Hz），lasts 响几秒，gain 多响 */
export const LANDINGS = LINE.map(({run, tall}, i) => ({at: i < LAST ? HIT.at(i + 1) : HIT.at(LAST) + FALL, run, tall, note: 900 * (tall / FIRST) ** -0.6, lasts: 0.14 * Math.sqrt(tall / FIRST), gain: 0.35 + 0.65 * (i / LAST) ** 1.5}));

/** 每块倒了多少弧度。最前面那块自己倒，先犹豫一下再加速，倒到碰着下一块为止；后面的都压在前一块身上，角度从前往后推，所以不会穿过去，碰上以后自然慢下来 */
function tipped(t: number) {
  const angles = new Array<number>(LINE.length).fill(0), room = (i: number) => (LINE[i + 1]!.foot - LINE[i]!.foot) / LINE[i]!.tall, thick = (i: number) => (RUNS[LINE[i + 1]!.run].thick * LINE[i + 1]!.tall) / LINE[i]!.tall;
  const n = Math.floor(HIT.step(t) + 1e-6), s = HIT.since(n, t), u = n < LAST ? clamp01(s / (HIT.at(n + 1) - HIT.at(n))) : 0, x = clamp01(s / FALL);
  angles[n] = n === LAST ? (Math.PI / 2) * (0.16 * x + 0.84 * x ** 3.2) - (s > FALL ? 0.035 * Math.exp(-(s - FALL) * 5) * Math.abs(Math.sin((s - FALL) * 8)) : 0) : Math.asin(room(n) - thick(n)) * (0.25 * u + 0.75 * u ** 2.5);
  for (let i = n - 1; i >= 0; i -= 1) angles[i] = angles[i + 1]! + Math.asin(Math.max(-0.4, room(i) * Math.cos(angles[i + 1]!) - thick(i)));
  return {angles, tall: LINE[n]!.tall * GROW ** u, front: LINE[n]!.foot + u * (n < LAST ? room(n) * LINE[n]!.tall : 0)};
}

/** 门立在这一处第一块的跟前，大小照那一块写：宽几倍、高几倍、往镜头这边让几倍 */
const sill = (run: Place) => { const {foot, tall} = LINE[firstOf(run)]!; return foot - (RUNS[run].thick + 0.04) * tall; };
const gate = (of: Place, to: Place, wide: number, high: number, aside: number): Door => {
  const {tall} = LINE[firstOf(to)]!, at: V3 = [sill(to), (high * tall) / 2, aside * tall];
  return {of, at, face: [-1, 0, 0], wide: wide * tall, high: high * tall, clear: 0, to: {at, face: [-1, 0, 0], high: high * tall}};
};
const FRAME = gate('desk', 'snow', 5, 2.9, 1.15), PORTAL = gate('snow', 'sand', 5, 2.8, 1.15);

const LIGHTS: Record<Place, Light> = {
  desk: {sun: sunAt(38, -110), sunColor: [0.12, 0.18, 0.32], zenith: [0.006, 0.007, 0.012], horizon: [0.03, 0.022, 0.02], glow: [0, 0, 0], fog: 0},
  snow: {sun: sunAt(10, -38), sunColor: [2.5, 1.35, 0.95], zenith: [0.03, 0.06, 0.145], horizon: [0.2, 0.225, 0.33], glow: [0.42, 0.2, 0.14], fog: 0.012},
  sand: {sun: sunAt(5.5, 56), sunColor: [4.6, 2.2, 0.85], zenith: [0.04, 0.06, 0.13], horizon: [0.66, 0.3, 0.155], glow: [1.5, 0.62, 0.2], fog: 0.004},
};
/** 门里的天光照到门外来 */
const spill = ({at, high}: Door, color: V3, power: number): Lamp => ({at: [at[0] - 0.1 * high, 0.7 * high, at[2]], aim: [at[0] - 1.8 * high, 0, at[2]], color, power: power * high * high, size: 0.7 * high, beam: 160});
const LAMPS: Record<Place, Lamp[]> = {
  desk: [
    {at: [0.08, 0.34, 0.26], aim: [0.2, 0, 0], color: [1, 0.68, 0.4], power: 0.11, size: 0.05, beam: 130},
    {at: [0.62, 0.62, 0.35], aim: [0.68, 0.1, -0.1], color: [1, 0.62, 0.34], power: 0.3, size: 0.08, beam: 130},
    spill(FRAME, [0.55, 0.74, 1], 0.45),
  ],
  snow: [spill(PORTAL, [1, 0.5, 0.2], 0.6)],
  sand: [],
};
const base: Grade = {...studio, bloomFrom: 1.4, bloom: 0.28, contrast: 1.1, vignette: 0.26, grain: 0.012, shutter: 0.36};
const air = {haze: 0.0022, veil: 0.9, disc: 1, stars: 0};

/** 大块落地，镜头跟着地面一震：按尺寸涨，小块几乎没有 */
const jolt = (t: number) => LANDINGS.reduce((sum, {at, tall}, i) => { const s = t - at; return s < 0 ? sum : sum + SHAKE * (i === LAST ? 1.6 : 0.6) * (tall / 10) ** 1.4 * Math.exp(-s * 6) * Math.sin(s * 34); }, 0);

/** 最后一下，镜头跟着地面往下一沉，再慢慢回来 */
const sink = (t: number) => { const s = t - LANDINGS[LAST]!.at; return s < 0 ? 0 : SINK * END.tall * (1 - Math.exp(-s * 22)) * Math.exp(-s * 2.2) * Math.cos(s * 5); };

/** 看热闹的人，一米七上下。从第几块碑旁边站，往前、往旁边几米 */
const coat = (color: string) => wool({color: hex(color), scale: 3});
const CROWD: {by: number; at: [number, number]; look: ActorLook}[] = [
  {by: 14, at: [2.2, 3.7], look: {height: 1.72, heads: 6, wear: 'robe', top: coat('#7a3322')}}, {by: 14, at: [3, 4.1], look: {height: 1.62, heads: 5.8, hair: 'bun', wear: 'skirt', top: coat('#2c5a60')}},
  {by: 16, at: [3.4, 6.2], look: {height: 1.75, heads: 6, wear: 'robe', top: coat('#3a4a6a')}}, {by: 16, at: [4.4, 6.6], look: {height: 1.15, heads: 4.6, top: coat('#c08a2a')}}, {by: 18, at: [13.4, 8.2], look: {height: 1.75, heads: 6, wear: 'robe', top: coat('#40302a')}}, {by: 18, at: [14.7, 8.9], look: {height: 1.64, heads: 6, hair: 'bun', wear: 'robe', top: coat('#6a4a2a')}},
];
type Relay = Path & {road: Road; crowd: ReturnType<typeof createActing>[]};
const createPath = (timeline: Timeline): Relay => {
  /** 站在正在倒的那块旁边，距离按它的个头算 */
  const beside = (i: number, eye = EYE, look = LOOK): Stop => { const {foot, tall} = LINE[i]!, at = (v: V3): V3 => add([foot, 0, 0], scale(v, tall)); return {beat: 'desk', at: 0, later: HIT.at(i), eye: at(eye), look: at(look), fov: FOV}; };
  const all = LINE.map((_, i) => beside(i)), inside = (run: Place) => all.filter(({eye}) => (run === 'desk' ? eye[0] < sill('snow') : run === 'snow' ? eye[0] > sill('snow') && eye[0] < sill('sand') : eye[0] > sill('sand')));
  const road = createRoad(timeline, [
    {in: 'desk', stops: [{...beside(0, [-1.25, 0.8, 1.72], [0.5, 0.74, -0.35]), later: 0, hold: BEGIN - 0.7}, ...inside('desk').slice(1)]}, {by: FRAME},
    {in: 'snow', stops: inside('snow')}, {by: PORTAL},
    {in: 'sand', stops: [...inside('sand').slice(0, -1), {...beside(LAST, [-1.48, 0.55, 1.62], [0.75, 0.66, -0.35]), later: HIT.at(LAST) + 0.3, hold: 9, land: 2.4}]},
  ], {places: {desk: {near: 0.006, far: 400}, snow: {near: 0.04, far: 2000}, sand: {near: 0.2, far: 4000}}, hand: 0.5});
  return {
    timeline, road,
    crowd: CROWD.map(({by, at: [x, z], look}) => { const spot = LINE[by]!, stand: V3 = [spot.foot + x, 0, z], top = (t: number): V3 => { const now = tipped(t); return [now.front, now.tall * 0.8, 0]; }; return createActing(timeline, look, [{beat: 'desk', at: 0, go: stand, turn: [spot.foot - 1, 1, 0], look: top}, ...[1, 2, 3].map(n => ({beat: 'desk', at: 0, later: HIT.at(by) - 1.7 + 1.3 * n, go: add(stand, [0.1 * n, 0, 0.32 * look.height! * n]), mood: 'surprised' as const}))]); }),
    cameraAt: (t, from) => { const pose = road.cameraAt(t, from), away = Math.hypot(...add(pose.look, scale(pose.eye, -1))); const low: V3 = [0, -sink(t), 0]; return {...pose, eye: add(pose.eye, low), look: add(add(pose.look, low), [0, away * Math.tan((jolt(t) * Math.PI) / 180), 0])}; },
    lightAt: t => LIGHTS[road.at(t).in as Place], lampsAt: t => LAMPS[road.at(t).in as Place],
    subjectAt: t => { const {front, tall} = tipped(t); return [front, tall / 2, 0]; },
  };
};

/** 一声一声照 LANDINGS 排：骨牌是清脆的，门是木头的，石碑越来越闷，后几块前面加一声受力的吱呀 */
const seconds = (at: number) => ['desk', 0, at] as const;
const sound: Sound = {
  spaces: [{from: ['desk', 0], kind: 'cabin'}, {from: ['snow', 0.3], kind: 'field'}],
  layers: [
    {kind: 'air', from: ['desk', 0], to: ['snow', 0.3], gain: 0.4},
    ...PLACES.map((beat, i) => ({kind: 'wind' as const, from: [beat, 0] as const, to: [beat, 1] as const, gain: 0.2 + 0.3 * i})), {kind: 'wind', from: ['last', 0], to: ['last', 1], gain: 0.9},
    {kind: 'rumble', from: ['sand', 0.5], to: ['last', 0.6], gain: 0.7},
  ],
  hits: LANDINGS.flatMap(({at, run, tall, gain}, i): Sound['hits'] => [
    {kind: run === 'desk' ? 'click' : run === 'snow' ? 'knock' : 'thud', at: seconds(at), gain},
    ...(tall > 1.2 ? [{kind: 'drum' as const, at: seconds(at), gain: gain * 0.6}] : []),
    ...(tall > 4 ? [{kind: 'slide' as const, at: seconds(HIT.at(i) + 0.1), gain: 0.4}] : []),
  ]),
  sprinkles: [], pads: [{from: ['last', 0.5], to: ['last', 1], notes: [98, 146.8, 220], gain: 0.7}],
};

export const world: World<Relay> = {
  story: {
    title: '越倒越大', description: '桌上一枚小骨牌穿过相框推倒雪地里的门，门穿过大门推倒夕阳下十二米高的石碑。',
    beats: [
      {id: 'desk', seconds: HIT.at(firstOf('snow')), label: '钢珠碰倒第一枚骨牌，队伍钻进相框'},
      {id: 'snow', seconds: HIT.at(firstOf('sand')) - HIT.at(firstOf('snow')), label: '相框里是雪地，门一扇比一扇大'},
      {id: 'sand', seconds: HIT.at(LAST) - HIT.at(firstOf('sand')), label: '穿过大门是沙漠，石碑越倒越沉'},
      {id: 'last', seconds: FALL + REST, label: '最后一块倒下，露出太阳'},
    ],
    words: {}, narration: [], sound,
  },
  air, createPath,
  look: cinema<Relay>({
    grade: (t, path) => {
      const place = path.road.at(t).in as Place, open = ease(HIT.at(LAST) + 0.4 * FALL, HIT.at(LAST) + FALL, t);      // 石碑让开，太阳漫出来
      return place === 'desk' ? base : place === 'snow' ? {...base, saturation: 1.12, exposure: 1.02} : {...base, exposure: 0.95, saturation: 1.06, contact: 0.5, bloom: mix(0.36, 0.6, open), rays: 0.3 * open};
    }, air,
    extras: stage => ({
      focus: (path, t) => { const {eye} = path.cameraAt(t), {front, tall} = tipped(t); return {distance: Math.hypot(eye[0] - front, eye[1] - tall / 2, eye[2]), blur: {desk: 0.42, snow: 0.16, sand: 0.05}[path.road.at(t).in as Place]}; },
      // 每砸一下，脚边扬起一股雪、一股沙，大小照那一块；最后一块拍在地上，沿着碑身三股
      volume: createBillow<Relay>(stage, (path, t) => {
        const place = path.road.at(t).in as Place, sand = place === 'sand', wind: V3 = [0.5, 0, 0.35];
        if (place === 'desk') return {wind: [0, 0, 0]};
        const puff = (i: number, far: number, since: number, big = 1): Plume => { const {foot, tall, run} = LINE[i]!, w = 0.24 * tall * big; return {from: [foot + far * tall, -0.02 * tall, (RUNS[run].wide / 2 + 0.08) * tall], since, until: since + 0.3 * Math.sqrt(tall), width: w, rise: 1.7 * w, spread: 1.2, tint: sand ? [0.17, 0.122, 0.095] : [0.75, 0.8, 0.9], fade: (sand ? 1.7 : 0.9) * Math.sqrt(tall)}; };
        const down = LANDINGS[LAST]!.at - 0.04;
        if (t > down) {     // 先从碑底下喷出来，再贴着地面一圈往外推，越推越慢，漫到镜头跟前，慢慢落下去
          const s = t - down, high = DUST.high * END.tall;
          return {
            wind: [0.4, 0, 0.3], plumes: [0.3, 0.7, 1.02].map((far, k) => puff(LAST, far, down + 0.03 * k)),
            layer: {bottom: -0.15 * high, top: 0.2 * high, puff: 0.5 * high, cover: 0, tint: [0.6, 0.43, 0.33], dense: 0.34 * (1 - ease(0.3 * DUST.lasts, DUST.lasts, s)),
              ring: {at: [END.foot + END.tall * 0.5, 0, 0], radius: END.tall * (0.42 + DUST.far * (1 - 0.5 * Math.exp(-s * 2.2) - 0.5 * Math.exp(-s * 0.35))), height: high * ease(0, 0.25, s) * (1 - 0.5 * ease(0.8, DUST.lasts, s))}},
          };
        }
        const now = Math.floor(HIT.step(t));
        return {wind, plumes: [now, now - 1, now - 2].filter(i => i > 0 && LINE[i]!.run === place).map(i => puff(i, 0.1, HIT.at(i) + 0.02, 0.7))};
      }, {plumes: 3, bursts: 1}),
    }),
  }),
  build(stage) {
    const sets = createSets(stage, {desk: createDesk, snow: createSnow, sand: createSand});
    return {objects: [sets.group], update(path, t) { sets.show(path.road.at(t).in as Place).update(path, t); }, resize: sets.resize, dispose: sets.dispose};
  },
};

// ---------------------------------------------------------------- 会倒的东西：骨牌、门、石碑。都按一个单位高做，摆的时候再放大
/** 棱角磨圆的方块。wobble 是边上磕碰掉多少 */
function block({three}: Stage, [x, y, z]: V3, round: number, wobble = 0) {
  const geometry = new three.BoxGeometry(x, y, z, 10, 28, 18), at = geometry.getAttribute('position') as THREE.BufferAttribute;
  const inner = new three.Vector3(x / 2 - round, y / 2 - round, z / 2 - round), [p, core] = [new three.Vector3(), new three.Vector3()];
  for (let i = 0; i < at.count; i += 1) {
    p.fromBufferAttribute(at, i);
    core.copy(p).clamp(inner.clone().negate(), inner);
    p.sub(core).normalize();
    core.addScaledVector(p, round);
    const chip = wobble * (Math.sin(core.y * 17 + core.z * 9) * Math.sin(core.z * 23 + core.x * 31) + 0.6 * Math.sin(core.y * 41 + core.z * 37));
    at.setXYZ(i, core.x + p.x * chip, core.y + p.y * chip, core.z + p.z * chip);
  }
  geometry.computeVertexNormals();
  return geometry;
}
const size = (run: Place): V3 => [RUNS[run].thick, 1, RUNS[run].wide];
const PAINTS = ['#b8311f', '#0f5f63', '#d69a24', '#26407a', '#cfc6b2', '#5f7a34', '#8a2747'].map(hex);
const pieces: Record<Place, (stage: Stage) => Matter & {pick?: (i: number) => number[]}> = {
  desk: stage => ({
    geometry: block(stage, size('desk'), 0.035), color: hex('#d9cdb0'), roughness: 0.28,
    pick: i => [Math.floor((i * 0.618 % 1) * 6) + 1, Math.floor((i * 0.417 % 1) * 6) + 1, 0, 0],
    declare: /* glsl */ `
      float dot_(vec2 q, vec2 at){ return 1. - smoothstep(.036, .043, length(q - at)); }
      float pips(vec2 q, float n){                                     // 一到六点的排法
        float s = 0.; n = floor(n + .5);
        if (mod(n, 2.) > .5) s += dot_(q, vec2(0.));
        if (n > 1.5) s += dot_(q, vec2(-.12, .12)) + dot_(q, vec2(.12, -.12));
        if (n > 3.5) s += dot_(q, vec2(.12, .12)) + dot_(q, vec2(-.12, -.12));
        if (n > 5.5) s += dot_(q, vec2(-.12, 0.)) + dot_(q, vec2(.12, 0.));
        return s;
      }`,
    surface: /* glsl */ `{
      vec4 g = ownNoise(1.1); albedo *= .82 + .3*g.r;
      vec2 q = vec2(vLocal.z, vLocal.y); float face = step(.5, abs(normalize(vOwnN).x));
      float mark = face*max(max(pips(q - vec2(0., .24), vPick.x), pips(q + vec2(0., .24), vPick.y)), (1. - smoothstep(.006, .012, abs(q.y)))*step(abs(q.x), .19));
      albedo = mix(albedo, vec3(.018, .014, .013), mark); rough = mix(rough + .12*(g.g - .5), .5, mark);
    }`,
  }),
  snow: stage => ({
    geometry: block(stage, size('snow'), 0.008), color: [1, 1, 1], roughness: 0.62,
    pick: i => [...PAINTS[i % 7]!, (i * 0.618) % 1],
    surface: /* glsl */ `{
      vec4 g = noiseOn(vLocal*vec3(1.2, .35, 3.) + vPick.w*5., vec3(1., 0., 0.));
      albedo = vPick.rgb*(.7 + .5*g.g);
      float face = step(.5, abs(normalize(vOwnN).x));
      // 上下两格嵌板：边上一圈斜的，凹进去的那面暗一点
      vec2 a = abs(vec2(vLocal.z, vLocal.y - .2)) - vec2(.15, .21), b = abs(vec2(vLocal.z, vLocal.y + .28)) - vec2(.15, .13);
      float d = min(max(a.x, a.y), max(b.x, b.y)), rim = smoothstep(.022, .008, abs(d));
      albedo *= 1. - face*(.55*rim*step(d, .004) + .16*step(d, 0.));
      albedo = mix(albedo, albedo*1.5 + .03, face*rim*step(.004, d));
      float worn = smoothstep(.62, .8, g.r*.5 + g.b*.55)*smoothstep(-.2, -.5, vLocal.y);
      albedo = mix(albedo, vec3(.24, .16, .1), worn*.7);
      albedo = mix(albedo, vec3(.78, .83, .92), smoothstep(.65, .75, n.y*.5 + ownNoise(.9).g*.45 + ownNoise(3.).b*.12 + .3*(1. - face)));   // 上沿积着雪，倒下的门面上落了几片
    }`,
  }),
  sand: stage => ({
    geometry: block(stage, size('sand'), 0.022, 0.0035), color: hex('#a8714a'), roughness: 0.9,
    pick: i => [(i * 0.618) % 1, (i * 0.37) % 1, 0, 0],
    surface: /* glsl */ `{
      vec4 g = ownNoise(.5), s = ownNoise(2.3); float layer = ownNoise(.12).g*2. + vLocal.y*3.1 + g.r*.5 + vPick.x*5., band = texture2D(uNoise, vec2(.37, layer*.21)).g;
      albedo *= .62 + .55*g.r + .5*(band - .5) + .3*(s.b - .5);                                                                    // 砂岩：一层深一层浅
      n = ownBump(ownBump(n, .9, .014), 4.2, .0035);
      // 朝着来路的那面刻着一行行字，边上一道框，风化得半清不清
      vec2 q = vec2(vLocal.z, vLocal.y), line = vec2(q.x*15., (q.y + .36)*12.5); float face = step(.5, -normalize(vOwnN).x), near = fadeDetail(line);
      vec3 r = dice(vec3(floor(line), floor(vPick.x*90.))); vec2 in_ = fract(line) - .5;
      float word = step(abs(q.x), .2)*step(abs(q.y), .36)*step(.12, r.x)*smoothstep(.09, .04, min(abs(in_.x - (r.y - .5)*.5), min(abs(in_.y - .22), abs(in_.y + (r.z - .5)*.6))))*step(max(abs(in_.x), abs(in_.y)), .38);
      float cut = face*max(word*near*smoothstep(.3, .5, g.g*.6 + s.r*.5), smoothstep(.009, .003, abs(max(abs(q.x) - .25, abs(q.y) - .44))));
      albedo *= 1. - .62*cut; }`,
  }),
};
/** 压在门线上的那扇门，一半在雪地的太阳里，一半在沙漠的背光里，像被切了一刀。所以越靠近门线，两边越用同一个光 */
const SEAM = /* glsl */ `{
  float s = smoothstep(1.3, .15, abs(vWorld.x - ${sill('sand').toFixed(2)}));
  glow = mix(glow, albedo*mix(vec3(.72, .56, .56), vec3(.3, .2, .17), step(.5, abs(normalize(vOwnN).z))), s); albedo *= 1. - s; rough = mix(rough, 1., s); }`;
/** 这一处的一排，外加前后几块邻居：正好倒在门线上的那几块，两边都要有 */
function createRow(stage: Stage, here: Place) {
  const from = firstOf(here), to = from + RUNS[here].count, made: {run: Place; ids: number[]; part: Solids}[] = [];
  for (const run of PLACES) {
    const ids = LINE.map((_, i) => i).filter(i => LINE[i]!.run === run && i >= from - 3 && i < to + 2);
    if (ids.length) { const {pick, ...matter} = pieces[run](stage); made.push({run, ids, part: createSolids(stage, {...matter, ...(run === 'snow' ? {surface: `${matter.surface} ${SEAM}`} : {}), count: ids.length, pick: k => pick!(LINE[ids[k]!]!.k)})}); }
  }
  const doors = made.find(one => one.run === 'snow'), knobs = doors && createSolids(stage, {geometry: new stage.three.SphereGeometry(0.017, 20, 14), count: doors.ids.length * 2, color: hex('#d9a441'), metal: 1, roughness: 0.25});
  const parts = [...made.map(one => one.part), ...(knobs ? [knobs] : [])];
  return {
    parts,
    update({angles}: ReturnType<typeof tipped>) {
      for (const {run, ids, part} of made) {
        const {thick} = RUNS[run];
        ids.forEach((id, k) => {
          const a = angles[id]!, [c, s] = [Math.cos(a), Math.sin(a)], {tall: big} = LINE[id]!, spot = (out: number, up: number, z = 0): V3 => [LINE[id]!.foot + (out * c + up * s) * big, (up * c - out * s) * big, z * big];   // 绕着脚下前沿那条边倒。out 往前，up 往上
          part.place(k, spot(-thick / 2, 0.5), [big, big, big], [0, 0, -a]);
          if (run === 'snow') for (const side of [0, 1]) knobs!.place(k * 2 + side, spot(side ? 0.016 : -thick - 0.016, 0.47, side ? -0.185 : 0.185), [big, big, big]);
        });
        part.commit();
      }
      knobs?.commit();
    },
  };
}
/** 砸下去崩起来的碎块：雪地里是雪，沙漠里是石头。真的重力，所以越大的一块，碎块看着飞得越慢 */
function createChips(stage: Stage, here: Place, color: V3) {
  const EACH = 26, random = seededRandom(stage.seed + 7), ids = LANDINGS.map((_, i) => i).filter(i => LINE[i]!.run === here);
  const part = createSolids(stage, {geometry: new stage.three.IcosahedronGeometry(1, 0), count: ids.length * EACH, color, roughness: 0.95, surface: 'albedo *= .6 + .7*vPick.x;'});
  const chips = ids.flatMap(i => Array.from({length: EACH}, () => {
    const {tall, foot} = LINE[i]!, last = i === LAST, wide = RUNS[here].wide * tall, side = random() < 0.8 ? 1 : -1, push = Math.sqrt(9.8 * tall);
    const start: V3 = last ? [foot + tall * (0.1 + random()), 0.02 * tall, side * wide * 0.52] : [foot + tall * 0.55, tall * (0.72 + 0.12 * random()), wide * (random() - 0.5)];   // 最后一块从碑底下崩出来，前面的从两块相撞的地方掉
    const speed: V3 = last ? [push * 0.25 * (random() - 0.4), push * (0.15 + 0.45 * random()), side * push * (0.1 + 0.35 * random())] : [push * 0.16 * (random() - 0.6), push * 0.25 * random(), push * 0.4 * (random() - 0.4)];
    return {at: LANDINGS[i]!.at, start, speed, size: tall * (0.006 + 0.022 * random() ** 3), spin: random() * 9};
  }));
  return {part, update(t: number) {
    chips.forEach(({at, start: [x, y, z], speed: [a, b, c], size, spin}, i) => {
      const land = (b + Math.sqrt(b * b + 19.6 * y)) / 9.8, s = Math.min(Math.max(0, t - at), land);
      part.place(i, [x + a * s, Math.max(0, y + b * s - 4.9 * s * s) + size * 0.3, z + c * s], t < at ? [0, 0, 0] : [size, size * 0.7, size * 0.85], [spin + s * 5, spin * 2, s * 4]);
    });
    part.commit();
  }};
}
const lathe = ({three}: Stage, points: [number, number][]) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), 64);
const box = ({three}: Stage, [x, y, z]: V3 = [1, 1, 1]) => new three.BoxGeometry(x, y, z);

// ---------------------------------------------------------------- 书桌：碰倒第一块的钢珠，铅笔、杯子、书、酒瓶都是真的大小，骨牌多大看它们；远处几点灯
function createDesk(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed), sky = createSky(three, stage.noise, stage.air), row = createRow(stage, 'desk'), {at: [x, , z], wide, high} = FRAME;
  const boards = wood({color: hex('#4f2d19'), scale: 7}), desk = createSolids(stage, {geometry: box(stage, [5, 0.04, 3.4]), ...boards, surface: `${boards.surface}{
    // 相框里吹出来的雪，薄薄洒在桌上
    vec2 p = vec2(${x.toFixed(2)} - vWorld.x, abs(vWorld.z - ${z.toFixed(2)})); vec4 g = noiseOn(vWorld*4., n), s = noiseOn(vWorld*19., n);
    float snow = smoothstep(.42, .62, g.r*.45 + s.g*.35 + .42*exp(-max(p.x, 0.)*4.)*smoothstep(${(wide / 2 + 0.1).toFixed(2)}, ${(wide / 2 - 0.1).toFixed(2)}, p.y) - .06)*step(0., p.x)*step(.5, n.y);
    albedo = mix(albedo, vec3(.72, .78, .88)*(.8 + .3*s.b), snow*.92); rough = mix(rough, .9, snow); }`});
  desk.place(0, [0.6, -0.02, 0]);
  const shop = createWorkshop(stage, {size: 0.4}), walnut = skins.wood([0.085, 0.036, 0.016]), gold = skins.brass([0.75, 0.47, 0.16]);
  for (const side of [-1, 1]) { shop.box([0.07, high + 0.1, 0.1], walnut, {at: [x + 0.03, high / 2 + 0.05, z + side * (wide / 2 + 0.05)], round: 0.014}); shop.box([0.03, high, 0.014], gold, {at: [x - 0.012, high / 2, z + side * (wide / 2 + 0.004)], round: 0.005}); }
  shop.box([0.07, 0.1, wide + 0.2], walnut, {at: [x + 0.03, high + 0.05, z], round: 0.014});
  shop.box([0.03, 0.014, wide + 0.02], gold, {at: [x - 0.012, high + 0.004, z], round: 0.005});
  const frame = shop.build({wear: 0.25, grime: 0.3, dust: 0.1});
  const cloth = woven({scale: 6}), books = createSolids(stage, {geometry: box(stage), count: 4, ...cloth, pick: () => [random(), random(), random(), random()], surface: `${cloth.surface}
    albedo *= mix(mix(vec3(1.5, .35, .25), vec3(.3, .75, .8), step(.4, vPick.x)), vec3(1.6, 1.1, .5), step(.75, vPick.x));
    vec3 m = normalize(vOwnN); if (abs(m.y) < .5 && m.x < .5 || m.x < -.5) albedo = vec3(.6, .5, .36)*(.7 + .3*sin(vOwn.y*3000.));`});
  ([[[0.4, 0.018, -0.36], [0.24, 0.036, 0.17], 0.2], [[0.4, 0.05, -0.36], [0.22, 0.028, 0.155], -0.08], [[0.39, 0.075, -0.36], [0.23, 0.022, 0.16], 0.3], [[-0.3, 0.018, -0.2], [0.23, 0.036, 0.16], -0.3]] as [V3, V3, number][]).forEach(([at, s, turn], i) => books.place(i, at, s, [0, turn, 0]));
  const mug = createSolids(stage, {geometry: lathe(stage, [[0, 0], [0.036, 0], [0.04, 0.004], [0.042, 0.094], [0.039, 0.095], [0.037, 0.009], [0, 0.007]]), thin: true, ...lacquer({color: hex('#1d5560'), scale: 9})});
  mug.place(0, [0.22, 0, -0.17]);
  const bottle = createSolids(stage, {geometry: lathe(stage, [[0, 0], [0.034, 0], [0.038, 0.006], [0.038, 0.18], [0.034, 0.205], [0.016, 0.235], [0.0145, 0.29], [0.017, 0.291], [0.017, 0.302], [0, 0.303]]), ...lacquer({color: hex('#0c2416'), scale: 5}), surface: `${lacquer({color: hex('#0c2416'), scale: 5}).surface} if (vLocal.y > .06 && vLocal.y < .15) { albedo = vec3(.62, .54, .4)*(.85 + .2*ownNoise(20.).r); rough = .8; }`});
  bottle.place(0, [0.66, 0, -0.3]);
  const pencils = createSolids(stage, {geometry: new three.CylinderGeometry(0.0037, 0.0037, 0.175, 6).rotateZ(Math.PI / 2), count: 2, color: hex('#d98a1c'), roughness: 0.35, surface: 'if (vLocal.x > .072) albedo = vec3(.6, .2, .16); else if (vLocal.x > .062) { albedo = vec3(.5, .45, .35); metal = 1.; rough = .35; }'});
  pencils.place(0, [0.09, 0.0037, -0.062], [1, 1, 1], [0, 0.14, 0]);
  pencils.place(1, [0.46, 0.0037, -0.19], [1, 1, 1], [0, -0.5, 0]);
  const marble = createSolids(stage, {geometry: new three.SphereGeometry(0.008, 48, 32), ...brushed({color: hex('#c9ccd2'), scale: 60})});
  const bulbs = createSolids(stage, {geometry: new three.SphereGeometry(0.012, 16, 12), count: 40, color: [0, 0, 0], surface: 'glow = mix(vec3(3.4, 1.5, .5), vec3(.8, 1.6, 2.8), step(.72, vPick.x))*(.4 + vPick.y);'});
  for (let i = 0; i < 40; i += 1) bulbs.place(i, [-0.2 + 3 * random(), 0.1 + 1.1 * random(), -2.2 - 0.6 * random()]);
  const still = [desk, frame, books, mug, bottle, pencils], casters = [...still, marble, ...row.parts], shadow = createShadow(stage, casters, {center: [0, 0, 0], reach: 0.55, size: 2048, soft: 0.05});
  for (const one of [...still, bulbs]) one.commit();
  shadow.cover(...casters);
  const all = [...casters, bulbs], stop = LINE[0]!.foot - (RUNS.desk.thick * FIRST) - 0.008;
  return {
    objects: [shadow.mesh, sky.mesh, ...all.map(one => one.mesh)],
    update(_: Relay, t: number) {
      const s = t - BEGIN, roll = stop + (s < 0 ? 0.13 * s : -0.006 * (1 - Math.exp(-s * 4)));
      marble.place(0, [roll, 0.008, 0], [1, 1, 1], [0, 0, -roll / 0.008]);
      marble.commit();
      const now = tipped(t);
      row.update(now);
      shadow.refresh([now.front + 0.15, 0.1, 0]);
    },
    dispose() { for (const part of [...all, sky, shadow]) part.dispose(); },
  };
}

// ---------------------------------------------------------------- 雪地：马灯、木椅说清门有多大；大门、松林、小山、飘着的雪
function createSnow(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 1), sky = createSky(three, stage.noise, stage.air), row = createRow(stage, 'snow'), chips = createChips(stage, 'snow', [0.7, 0.76, 0.88]), {at: [x, , z], wide, high} = PORTAL, near = sill('snow');
  const floor = createFloor(stage, {
    color: [1, 1, 1], wet: 0, rough: 1,
    surface: /* glsl */ `
      vec4 broad = texture2D(uNoise, p*.045), g = texture2D(uNoise, p*.4);
      albedo = vec3(.66, .72, .84)*(.82 + .22*broad.r + .12*(g.g - .5)) + vec3(.8)*step(.985, dice(floor(p*90.)).x)*fadeDetail(p*90.)*.5;
      // 门洞里漫出来的沙
      float off = ${x.toFixed(2)} - p.x, sand = smoothstep(.45, .6, g.r*.4 + fine.g*.25 + .5*exp(-max(off, 0.)*.6)*smoothstep(${(wide / 2 + 0.6).toFixed(2)}, ${(wide / 2 - 1).toFixed(2)}, abs(p.y - ${z.toFixed(2)})))*step(-.2, off);
      albedo = mix(albedo, vec3(.5, .28, .15)*(.7 + .5*fine.b), sand); wet = 0.; rough = 1.;`,
  });
  const shop = createWorkshop(stage, {size: 3}), timber = skins.wood([0.13, 0.07, 0.04]), snowy = skins.plain([0.72, 0.78, 0.88], 0.95);
  for (const side of [-1, 1]) {
    shop.box([0.7, high + 0.2, 0.6], timber, {at: [x + 0.2, high / 2, z + side * (wide / 2 + 0.3)], round: 0.05});
    shop.box([1.1, 0.7, 1.1], timber, {at: [x + 0.2, 0.3, z + side * (wide / 2 + 0.4)], round: 0.06});
  }
  shop.box([0.8, 0.7, wide + 3], timber, {at: [x + 0.2, high + 0.35, z], round: 0.06});
  shop.box([1.1, 0.2, wide + 3.6], timber, {at: [x + 0.2, high + 0.8, z], round: 0.05});
  shop.box([1.15, 0.3, wide + 3.6], snowy, {at: [x + 0.2, high + 1.02, z], round: 0.13});
  const portal = shop.build({wear: 0.7, grime: 0.6, dust: 0.3});
  // 真的大小：马灯三十厘米，椅子九十厘米
  const things = createWorkshop(stage, {size: 0.4}), pine = skins.wood([0.2, 0.09, 0.04]), iron = skins.plain([0.03, 0.035, 0.04], 0.5), [cx, cz] = [LINE[firstOf('snow') + 3]!.foot, -1.25], [lx, lz] = [LINE[firstOf('snow')]!.foot + 0.42, -0.42];
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) things.box([0.045, b < 0 ? 0.92 : 0.45, 0.045], pine, {at: [cx + a * 0.19, b < 0 ? 0.46 : 0.225, cz + b * 0.19], round: 0.008});
  things.box([0.46, 0.035, 0.45], pine, {at: [cx, 0.46, cz], round: 0.012});
  for (const y of [0.62, 0.74, 0.86]) things.box([0.4, 0.07, 0.022], pine, {at: [cx, y, cz - 0.19], round: 0.008});
  things.box([0.4, 0.05, 0.4], snowy, {at: [cx, 0.495, cz + 0.01], round: 0.022});
  things.box([0.13, 0.04, 0.13], iron, {at: [lx, 0.02, lz], round: 0.01});
  things.box([0.13, 0.03, 0.13], iron, {at: [lx, 0.235, lz], round: 0.01});
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) things.box([0.01, 0.2, 0.01], iron, {at: [lx + a * 0.055, 0.13, lz + b * 0.055], round: 0.002});
  things.box([0.07, 0.05, 0.07], iron, {at: [lx, 0.27, lz], round: 0.02});
  const chair = things.build({wear: 0.5, grime: 0.4, dust: 0.1}), flame = createSolids(stage, {geometry: lathe(stage, [[0, 0], [0.018, 0.01], [0.024, 0.05], [0.012, 0.1], [0, 0.13]]), color: [0, 0, 0], surface: 'glow = vec3(9., 3.6, .9);'});
  flame.place(0, [lx, 0.05, lz]);
  flame.commit();
  const drifts = createSolids(stage, {geometry: new three.SphereGeometry(1, 48, 24), count: 6, color: [0.68, 0.74, 0.86], roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*.5, n); albedo *= .85 + .25*g.r; n = bumped(n, vWorld*.5, .05);'});
  ([[-0.8, 1, 1.8, 0.7], [1, 1.2, 2, 0.9], [-0.5, -1.1, 1.7, 0.7], [1, -1.15, 2.2, 0.8], [1.8, 1.6, 3, 0.7], [1.6, -1.6, 3.2, 0.8]] as const).forEach(([dx, side, r, tall], i) => drifts.place(i, [x + dx, -0.08, z + side * (wide / 2 + 0.8)], [r, tall, r * 0.8]));
  const tier: [number, number][] = [[0, 0], [0.05, 0], [0.05, 0.1], [0.3, 0.08], [0.15, 0.36], [0.24, 0.34], [0.1, 0.62], [0.17, 0.6], [0, 1]];
  const pines = createSolids(stage, {
    geometry: lathe(stage, tier), count: 74, color: [0.02, 0.05, 0.05], roughness: 0.95,
    surface: 'vec4 g = noiseOn(vWorld*.9, n); n = bumped(n, vWorld*.9, .1); albedo = mix(albedo*(.6 + g.g), vec3(.62, .69, .82), smoothstep(.22, .5, n.y + (g.r - .5)*.8));',
  });
  for (let i = 0; i < 74; i += 1) {   // 都在相框里面，框外头那边看过来才不会露馅
    const side = i % 4 ? -1 : 1, far = 3.5 + 34 * random() ** 1.3, tall = 3.5 + 6 * random();
    pines.place(i, [near + 1 + far * 0.5 + 34 * random(), -0.15, side * (far + 2)], [tall * 0.55, tall, tall * 0.55], [0, i, 0]);
  }
  const hills = createSolids(stage, {geometry: new three.SphereGeometry(1, 64, 32), count: 5, color: [0.6, 0.68, 0.82], roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*.012, n); albedo = mix(albedo, vec3(.05, .09, .1), smoothstep(.5, .62, g.g)*.75);'});
  for (let i = 0; i < 5; i += 1) { const a = (i / 4 - 0.5) * 2.2; hills.place(i, [near + Math.cos(a) * 260, -30, Math.sin(a) * 260], [100, 62 + 20 * Math.sin(i * 3), 120], [0, i, 0]); }
  const FLAKES = 460, /* 只在队伍后面飘，贴脸的雪花像白球 */ drift = Array.from({length: FLAKES}, () => [random() * 16, random() * 4, -1 - 7 * random(), 0.5 + 0.6 * random(), random() * 9] as const);
  const flakes = createSolids(stage, {geometry: new three.IcosahedronGeometry(0.009, 1), count: FLAKES, color: [0.85, 0.9, 1], roughness: 1, surface: 'glow = vec3(.1, .12, .17);'});
  const casters = [portal, pines, chair, ...row.parts], all = [...casters, chips.part, flame, drifts, hills, flakes], shadow = createShadow(stage, casters, {center: [0, 0.5, 0], reach: 9, size: 2048, soft: 0.02});
  for (const one of [portal, drifts, pines, hills, chair]) one.commit();
  shadow.cover(floor, drifts, chips.part, ...casters);
  return {
    objects: [shadow.mesh, sky.mesh, floor.mesh, ...all.map(one => one.mesh)], resize: floor.setSize,
    update(_: Relay, t: number) {
      const now = tipped(t);
      row.update(now);
      chips.update(t);
      drift.forEach(([a, y, b, speed, phase], i) => flakes.place(i, [near + 0.1 + ((((a - t * 0.6) % 16) + 16) % 16), (((y - t * speed) % 4) + 4) % 4, b + 0.2 * Math.sin(t * 1.3 + phase)]));
      flakes.commit();
      shadow.refresh([now.front + 2.5, 1, 0]);
    },
    dispose() { for (const part of [...all, sky, floor, shadow]) part.dispose(); },
  };
}

// ---------------------------------------------------------------- 沙漠：远处的山；几个人站在旁边抬头看，碑多大看他们
function createSand(stage: Stage) {
  const {three} = stage, sky = createSky(three, stage.noise, stage.air), row = createRow(stage, 'sand'), chips = createChips(stage, 'sand', hex('#8f5a38')), quake = {value: 0};
  const floor = createFloor(stage, {
    color: [1, 1, 1], wet: 0, rough: 1, uniforms: {uQuake: quake}, declare: 'uniform float uQuake;',   // 石碑落地，沙纹跟着一抖
    surface: /* glsl */ `
      vec4 broad = texture2D(uNoise, p*.045); float ripple = sin(p.x*4. + p.y*1.6 + uQuake*(1. + broad.b) + 3.*broad.g + 2.4*sin(p.y*.4 + 4.*broad.r));
      albedo = vec3(.56, .31, .165)*(.68 + .3*broad.r + .26*ripple*fadeDetail(vec2(p.x*.7)) + .22*(fine.b - .5)*fadeDetail(p*30.)); wet = 0.; rough = 1.;`,
  });
  const rock = new three.CylinderGeometry(0.7, 1, 1, 72, 40).translate(0, 0.5, 0), points = rock.getAttribute('position');
  for (let i = 0; i < points.count; i += 1) {
    const [x, y, z] = [points.getX(i), points.getY(i), points.getZ(i)], a = Math.atan2(z, x);
    const wall = 1 + 0.13 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7 + 2) + 0.05 * Math.abs(Math.sin(a * 13)) + 0.04 * Math.sin(y * 21);
    points.setXYZ(i, x * wall, y, z * wall);
  }
  rock.computeVertexNormals();
  const mesas = createSolids(stage, {geometry: rock, count: 8, color: hex('#8a4a2c'), roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*.008, n); albedo *= .6 + .7*g.g; albedo = mix(albedo, albedo*1.5, stripe(vWorld.y*.11 + g.r*2., .3)*.5); n = bumped(n, vWorld*.008, 5.);'});
  ([[62, 7, -4, 13, 9], [74, 10, 22, 15, 12], [52, 5, 34, 14, 7], [58, 8, -52, 15, 11], [40, 5, -46, 12, 8], [96, 13, 48, 22, 10], [120, 11, -12, 26, 13], [90, 9, -70, 20, 12]] as const).forEach(([x, tall, z, wide], i) => mesas.place(i, [END.foot + x * 6.5, -2, (z - 24) * 6.5], [wide * 6.5, tall * 6.5, wide * 4.6], [0, i * 1.7, 0]));
  const crowd = CROWD.map(({look}) => createActor(stage, look)), people = crowd.flatMap(one => one.parts);
  const casters = [...people, ...row.parts], all = [...casters, chips.part, mesas], shadow = createShadow(stage, casters, {center: [0, 0.5, 0], reach: 26, size: 2048, soft: 0.02});
  mesas.commit();
  shadow.cover(floor, chips.part, ...casters);
  return {
    objects: [shadow.mesh, sky.mesh, floor.mesh, ...crowd.map(one => one.group), ...[...row.parts, chips.part, mesas].map(one => one.mesh)], resize: floor.setSize,
    update(path: Relay, t: number) { const now = tipped(t); quake.value = jolt(t) * 4; row.update(now); chips.update(t); crowd.forEach((one, i) => one.pose(path.crowd[i]!(t))); shadow.refresh([now.front + 4, 3, 0]); },
    dispose() { for (const part of [...all, sky, floor, shadow]) part.dispose(); },
  };
}
