/**
 * 一路倒下去：桌上的骨牌一块压一块往前倒，队伍钻进桌上的相框，相框里是雪地，倒的成了门；再穿过雪地里的门洞，是夕阳下的石碑。镜头跟在旁边一直走，最后一块倒下，露出太阳。
 *
 * 什么题目用它：一件事传到另一件事，越传越大；同一刻的几个地方；一代传一代。几处之间没有前因后果就别用，光是好看站不住。
 * 没有换的那一下：相框和门洞是两扇门（road.ts），两边的地面一样高、队伍在同一条线上，所以骨牌能直接砸在门上。
 *   门口那几块两边各摆一份，倒过线的那块才不会被切掉一截；雪从相框里洒到桌上，沙从门洞里漫到雪上，两边早就连着了。
 * 换成别的：倒的是什么改 pieces，三处地方各是一个 create；倒多快改 story 里每段的秒数。跑步的人、滚过去的球、开过去的车也一样，让它先过门，镜头跟着过。
 */
import type * as THREE from 'three';
import {createBillow, type Plume} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {clamp01, ease, hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createRoad, type Door, type Road, type Stop} from '../../stage/road';
import {createSets} from '../../stage/sets';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Matter, type Solids} from '../../stage/solids';
import {lacquer, wood, woven} from '../../stage/surfaces';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {Grade, Lamp, Light, Path, Stage, World} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';

type Place = 'desk' | 'snow' | 'sand';
/** 三排都是一个单位高，大小靠周围的东西说。thick 多厚，gap 隔多远，lead 是开头已经倒了几块 */
const RUNS: Record<Place, {thick: number; wide: number; gap: number; lead: number; count: number}> = {
  desk: {thick: 0.17, wide: 0.52, gap: 0.5, lead: 11, count: 28},
  snow: {thick: 0.075, wide: 0.47, gap: 0.6, lead: 0, count: 12},
  sand: {thick: 0.24, wide: 0.6, gap: 0.68, lead: 0, count: 10},
};
const PLACES: Place[] = ['desk', 'snow', 'sand'];
/** 整条队伍：第几块是哪一处的、脚尖站在哪（x），0 是开头正在倒的那块 */
const LINE: {run: Place; k: number; foot: number}[] = [];
for (const run of PLACES) for (let k = 0; k < RUNS[run].count; k += 1) LINE.push({run, k, foot: LINE.length ? LINE[LINE.length - 1]!.foot + RUNS[run].gap + (run === 'sand' && k === RUNS.sand.count - 1 ? 0.18 : 0) : -RUNS.desk.lead * RUNS.desk.gap});
const firstOf = (run: Place) => LINE.findIndex(one => one.run === run), LAST = LINE.length - 1, END = LINE[LAST]!.foot;
/** 门框立在这一处第一块的跟前 */
const sill = (run: Place) => { const {foot} = LINE[firstOf(run)]!; return foot - RUNS[run].thick - 0.03; };
const gate = (of: Place, to: Place, wide: number, high: number): Door => {
  const at: V3 = [sill(to), high / 2, 0.42];
  return {of, at, face: [-1, 0, 0], wide, high, clear: 0, to: {at, face: [-1, 0, 0], high}};
};
const FRAME = gate('desk', 'snow', 3.3, 2.2), PORTAL = gate('snow', 'sand', 3.1, 2.5);

/** 最后一块是前面的几倍大；没有下一块可靠，自己倒到底要几秒 */
const BIG = 1.55, FALL = 1.05;
/** 每块从第几秒开始倒 */
const startsOf = ({when}: Timeline) => LINE.map(({run, k}, i) => i === LAST ? when('last', 0) : when(run, (k - RUNS[run].lead) / (run === 'sand' ? RUNS.sand.count - 1 : RUNS[run].count - RUNS[run].lead)));
/** 每块倒了多少弧度。最前面那块自己倒，倒到碰着下一块为止；后面的都压在前一块身上，角度从前往后推，所以不会穿过去 */
function tipped(starts: number[], t: number) {
  const angles = new Array<number>(LINE.length).fill(0), room = (i: number) => LINE[i + 1]!.foot - LINE[i]!.foot, thick = (i: number) => RUNS[LINE[i + 1]!.run].thick * (i + 1 === LAST ? BIG : 1);
  let n = LAST;
  while (n > 0 && starts[n]! > t) n -= 1;
  const s = t - starts[n]!, u = n < LAST ? clamp01(s / (starts[n + 1]! - starts[n]!)) : 0;
  angles[n] = n === LAST ? (Math.PI / 2) * clamp01(s / FALL) ** 2.6 - (s > FALL ? 0.05 * Math.exp(-(s - FALL) * 7) * Math.abs(Math.sin((s - FALL) * 13)) : 0) : Math.asin(room(n) - thick(n)) * (0.35 * u + 0.65 * u * u);
  for (let i = n - 1; i >= 0; i -= 1) angles[i] = angles[i + 1]! + Math.asin(Math.max(-0.2, room(i) * Math.cos(angles[i + 1]!) - thick(i)));
  return {angles, front: LINE[n]!.foot + (n < LAST ? u * room(n) : 0)};
}

const LIGHTS: Record<Place, Light> = {
  desk: {sun: sunAt(38, -110), sunColor: [0.12, 0.18, 0.32], zenith: [0.006, 0.007, 0.012], horizon: [0.03, 0.022, 0.02], glow: [0, 0, 0], fog: 0},
  snow: {sun: sunAt(10, -38), sunColor: [2.5, 1.35, 0.95], zenith: [0.03, 0.06, 0.145], horizon: [0.2, 0.225, 0.33], glow: [0.42, 0.2, 0.14], fog: 0.03},
  sand: {sun: sunAt(5, 69), sunColor: [4.6, 2.2, 0.85], zenith: [0.04, 0.06, 0.13], horizon: [0.66, 0.3, 0.155], glow: [1.5, 0.62, 0.2], fog: 0.03},
};
/** 门里的天光照到门外来 */
const spill = ({at}: Door, color: V3, power: number): Lamp => ({at: [at[0] - 0.25, 1.5, at[2]], aim: [at[0] - 4, 0, at[2]], color, power, size: 1.6, beam: 160});
const LAMPS: Record<Place, Lamp[]> = {
  desk: [
    {at: [1.4, 3.6, 2.9], aim: [4.6, 0.2, -0.2], color: [1, 0.68, 0.4], power: 15, size: 0.6, beam: 130},
    {at: [6.4, 3.1, -2.5], aim: [5.6, 0, 0.2], color: [1, 0.6, 0.3], power: 9, size: 0.45, beam: 130},
    spill(FRAME, [0.55, 0.74, 1], 2.4),
  ],
  snow: [spill(PORTAL, [1, 0.5, 0.2], 3.4)],
  sand: [],
};
const base: Grade = {...studio, bloomFrom: 1.4, bloom: 0.28, contrast: 1.1, vignette: 0.26, grain: 0.012, shutter: 0.36};
const air = {haze: 0.006, veil: 0.9, disc: 1, stars: 0};

type Relay = Path & {road: Road; /** 这一刻每块倒了多少、正倒到哪 */ rowAt(t: number): ReturnType<typeof tipped>; starts: number[]};
const createPath = (timeline: Timeline): Relay => {
  const {when} = timeline, starts = startsOf(timeline);
  // 镜头走在队伍旁边，落后正在倒的那块两步
  const beside = (beat: string, at: number, eye: V3 = [-2.3, 0.98, 1.4], look: V3 = [1.1, 0.42, 0], fov = 40): Stop => {
    const x = tipped(starts, when(beat, at)).front;
    return {beat, at, eye: [x + eye[0], eye[1], eye[2]], look: [x + look[0], look[1], look[2]], fov};
  };
  const road = createRoad(timeline, [
    {in: 'desk', stops: [beside('desk', 0, [-1.2, 1.05, 1.95], [1, 0.36, 0], 38), beside('desk', 0.5, [-1.9, 1, 1.55]), beside('desk', 1)]},
    {by: FRAME},
    {in: 'snow', stops: [beside('snow', 0.5, [-2.3, 0.66, 1.4]), beside('snow', 1, [-2.4, 0.6, 1.35])]},
    {by: PORTAL},
    {in: 'sand', stops: [beside('sand', 0.62, [-2.7, 0.5, 1.3], [1, 0.5, 0]), {beat: 'last', at: 0, eye: [END - 3.7, 0.42, 1.55], look: [END + 0.6, 0.72, 0.1], fov: 40, hold: 3}]},
  ], {places: {desk: {near: 0.06, far: 400}, snow: {near: 0.06, far: 900}, sand: {near: 0.06, far: 900}}, hand: 0.6});
  return {
    timeline, road, starts, cameraAt: road.cameraAt, rowAt: t => tipped(starts, t),
    lightAt: t => LIGHTS[road.at(t).in as Place], lampsAt: t => LAMPS[road.at(t).in as Place],
    subjectAt: t => [tipped(starts, t).front, 0.5, 0],
  };
};

export const world: World<Relay> = {
  story: {
    title: '一路倒下去', description: '书桌上的骨牌穿过相框推倒雪地里的门，门穿过门洞推倒夕阳下的石碑。',
    beats: [
      {id: 'desk', seconds: 2.2, label: '灯下的骨牌一路倒，钻进相框'},
      {id: 'snow', seconds: 2.4, label: '相框里是雪地，一排门接着倒'},
      {id: 'sand', seconds: 3, label: '穿过门洞是沙漠，石碑一块块倒'},
      {id: 'last', seconds: 2.9, label: '最后一块倒下，露出太阳'},
    ],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['desk', 0], kind: 'cabin'}, {from: ['snow', 0.3], kind: 'field'}],
      layers: [{kind: 'air', from: ['desk', 0], to: ['snow', 0.3], gain: 0.4}, {kind: 'wind', from: ['desk', 0.6], to: ['last', 1], gain: 0.6}, {kind: 'rumble', from: ['sand', 0], to: ['last', 0.4], gain: 0.6}],
      hits: [
        ...Array.from({length: 17}, (_, i) => ({kind: 'click' as const, at: ['desk', (i + 0.9) / 17] as const, gain: 0.5})),
        ...Array.from({length: 12}, (_, i) => ({kind: 'knock' as const, at: ['snow', (i + 0.9) / 12] as const, gain: 0.6})),
        ...Array.from({length: 9}, (_, i) => ({kind: 'thud' as const, at: ['sand', (i + 0.9) / 9] as const, gain: 0.7})),
        {kind: 'drum', at: ['last', FALL / 2.9], gain: 1}, {kind: 'thud', at: ['last', FALL / 2.9], gain: 1},
      ],
      sprinkles: [], pads: [{from: ['last', 0.3], to: ['last', 1], notes: [98, 146.8, 220], gain: 0.7}],
    },
  },
  air, createPath,
  look: cinema<Relay>({
    grade: (t, path) => {
      const place = path.road.at(t).in as Place, open = ease(0.45, 1, t - path.starts[LAST]!);      // 石碑让开，太阳漫出来
      return place === 'desk' ? base : place === 'snow' ? {...base, saturation: 1.12, exposure: 1.02} : {...base, exposure: 0.95, saturation: 1.06, contact: 0.5, bloom: mix(0.36, 0.6, open), rays: 0.3 * open};
    }, air,
    extras: stage => ({
      focus: (path, t) => { const {eye} = path.cameraAt(t), x = path.rowAt(t).front; return {distance: Math.hypot(eye[0] - x, eye[1] - 0.5, eye[2]), blur: {desk: 0.42, snow: 0.16, sand: 0.05}[path.road.at(t).in as Place]}; },
      // 门和石碑每倒一块，脚下扬起一股雪、一股沙；最后一块最大
      volume: createBillow<Relay>(stage, (path, t) => {
        const place = path.road.at(t).in as Place;
        if (place === 'desk') return {wind: [0, 0, 0]};
        const sand = place === 'sand', puff = (i: number, late: number, big: number, far: number): Plume => {
          const since = path.starts[i]! + late;
          return {from: [LINE[i]!.foot + far, -0.1, 0.42], since, until: since + 0.3 * big ** 2, width: 0.26 * big, rise: i === LAST ? 0.42 : 0.6 * big, spread: 0.8, tint: sand ? [0.42, 0.25, 0.155] : [0.75, 0.8, 0.9], fade: (sand ? 2.4 : 1.1) * big};
        };
        if (sand && t > path.starts[LAST]! + FALL - 0.04) return {wind: [0.35, 0, 0.25], plumes: [0.4, 1, 1.6].map((far, i) => puff(LAST, FALL - 0.04 + 0.03 * i, 1.3 + 0.15 * i, far))};
        const now = path.starts.filter(one => one + 0.35 < t).length - 1;
        return {wind: [0.35, 0, 0.25], plumes: [now, now - 1, now - 2].filter(i => i < LAST && LINE[i]!.run === place).map(i => puff(i, 0.35, sand ? 1 : 0.6, 0.5))};
      }, {plumes: 3, bursts: 1}),
    }),
  }),
  build(stage) {
    const sets = createSets(stage, {desk: createDesk, snow: createSnow, sand: createSand});
    return {objects: [sets.group], update(path, t) { sets.show(path.road.at(t).in as Place).update(path, t); }, resize: sets.resize, dispose: sets.dispose};
  },
};

// ---------------------------------------------------------------- 会倒的东西：骨牌、门、石碑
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
    geometry: block(stage, size('snow'), 0.008), color: [1, 1, 1], roughness: 0.42,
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
  float s = smoothstep(1., .1, abs(vWorld.x - ${sill('sand').toFixed(2)}));
  glow = mix(glow, albedo*mix(vec3(.72, .56, .56), vec3(.3, .2, .17), step(.5, abs(normalize(vOwnN).z))), s); albedo *= 1. - s; rough = mix(rough, 1., s); }`;
/** 这一处的一排，外加前后各三块邻居：正好倒在门线上的那几块，两边都要有 */
function createRow(stage: Stage, here: Place) {
  const from = firstOf(here), to = from + RUNS[here].count, made: {run: Place; ids: number[]; part: Solids}[] = [];
  for (const run of PLACES) {
    const ids = LINE.map((_, i) => i).filter(i => LINE[i]!.run === run && i >= from - 3 && i < to + 3);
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
          const a = angles[id]!, [c, s] = [Math.cos(a), Math.sin(a)], big = id === LAST ? BIG : 1, spot = (out: number, up: number, z = 0): V3 => [LINE[id]!.foot + (out * c + up * s) * big, (up * c - out * s) * big, z];   // 绕着脚下前沿那条边倒。out 往前，up 往上
          part.place(k, spot(-thick / 2, 0.5), [big, big, big], [0, 0, -a]);
          if (run === 'snow') for (const side of [0, 1]) knobs!.place(k * 2 + side, spot(side ? 0.016 : -thick - 0.016, 0.47, side ? -0.185 : 0.185));
        });
        part.commit();
      }
      knobs?.commit();
    },
  };
}
const lathe = ({three}: Stage, points: [number, number][]) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), 64);
const box = ({three}: Stage, [x, y, z]: V3 = [1, 1, 1]) => new three.BoxGeometry(x, y, z);

// ---------------------------------------------------------------- 书桌：相框、书、杯子、铅笔，远处几点灯
function createDesk(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed), sky = createSky(three, stage.noise, stage.air), row = createRow(stage, 'desk'), {at: [x, , z], wide, high} = FRAME;
  const boards = wood({color: hex('#4f2d19'), scale: 0.4}), desk = createSolids(stage, {geometry: box(stage, [60, 0.2, 12]), ...boards, surface: `${boards.surface}{
    // 相框里吹出来的雪，薄薄洒在桌上
    vec2 p = vec2(${x.toFixed(2)} - vWorld.x, abs(vWorld.z - ${z.toFixed(2)})); vec4 g = noiseOn(vWorld*.55, n), s = noiseOn(vWorld*2.6, n);
    float snow = smoothstep(.42, .62, g.r*.45 + s.g*.35 + .42*exp(-max(p.x, 0.)*.9)*smoothstep(${(wide / 2 + 0.5).toFixed(2)}, ${(wide / 2 - 0.5).toFixed(2)}, p.y) - .06)*step(0., p.x)*step(.5, n.y);
    albedo = mix(albedo, vec3(.72, .78, .88)*(.8 + .3*s.b), snow*.92); rough = mix(rough, .9, snow); }`});
  desk.place(0, [6, -0.1, -0.6]);
  const shop = createWorkshop(stage, {size: 3}), walnut = skins.wood([0.085, 0.036, 0.016]), gold = skins.brass([0.75, 0.47, 0.16]);
  for (const side of [-1, 1]) { shop.box([0.22, high + 0.36, 0.34], walnut, {at: [x + 0.04, high / 2 + 0.17, z + side * (wide / 2 + 0.17)], round: 0.05}); shop.box([0.1, high, 0.05], gold, {at: [x - 0.09, high / 2, z + side * (wide / 2 + 0.02)], round: 0.02}); }
  shop.box([0.22, 0.34, wide + 0.68], walnut, {at: [x + 0.04, high + 0.18, z], round: 0.05});
  shop.box([0.1, 0.05, wide + 0.08], gold, {at: [x - 0.09, high + 0.02, z], round: 0.02});
  const frame = shop.build({wear: 0.25, grime: 0.3, dust: 0.1});
  const cloth = woven({scale: 0.35}), books = createSolids(stage, {geometry: box(stage), count: 12, ...cloth, pick: () => [random(), random(), random(), random()], surface: `${cloth.surface}
    albedo *= mix(mix(vec3(1.5, .35, .25), vec3(.3, .75, .8), step(.4, vPick.x)), vec3(1.6, 1.1, .5), step(.75, vPick.x));
    vec3 m = normalize(vOwnN); if (abs(m.y) < .5 && m.x < .5 || m.x < -.5) albedo = vec3(.6, .5, .36)*(.7 + .3*sin(vOwn.y*160.));`});
  ([[[1.4, 0.3, -2.9], [3.8, 0.6, 2.7], 0.2], [[1.5, 0.82, -2.9], [3.5, 0.44, 2.4], -0.08], [[1.3, 1.2, -3], [3.6, 0.32, 2.5], 0.3], [[-4, 0.3, -2.7], [3.6, 0.6, 2.6], -0.3], [[13.2, 0.35, -1.6], [3.4, 0.7, 2.6], 0.4]] as [V3, V3, number][])
    .forEach(([at, s, turn], i) => books.place(i, at, s, [0, turn, 0]));
  for (let i = 5; i < 12; i += 1) books.place(i, [6.6 + (i - 5) * 0.72, 1.7 + 0.12 * Math.sin(i * 5), -4.4], [0.6, 3.4 + 0.24 * Math.sin(i * 5), 2.4], [0, 0, i === 11 ? 0.14 : 0]);
  const mug = createSolids(stage, {geometry: lathe(stage, [[0, 0], [0.72, 0], [0.8, 0.08], [0.84, 1.75], [0.78, 1.76], [0.75, 0.18], [0, 0.14]]), thin: true, ...lacquer({color: hex('#1d5560'), scale: 0.6})});
  mug.place(0, [5, 0, -2.6]);
  const pencils = createSolids(stage, {geometry: new three.CylinderGeometry(0.075, 0.075, 3.4, 6).rotateZ(Math.PI / 2), count: 3, color: hex('#d98a1c'), roughness: 0.35});
  ([[[3.3, 0.075, -1.25], 0.12], [[6.2, 0.075, 2.5], -0.3], [[-1.5, 0.075, -1.3], 0.3]] as [V3, number][]).forEach(([at, turn], i) => pencils.place(i, at, [1, 1, 1], [0, turn, 0]));
  const bulbs = createSolids(stage, {geometry: new three.SphereGeometry(0.1, 16, 12), count: 46, color: [0, 0, 0], surface: 'glow = mix(vec3(3.4, 1.5, .5), vec3(.8, 1.6, 2.8), step(.72, vPick.x))*(.4 + vPick.y);'});
  for (let i = 0; i < 46; i += 1) bulbs.place(i, [14 + 9 * random(), 0.4 + 6.5 * random(), -13 + 22 * random()]);
  const still = [desk, frame, books, mug, pencils], shadow = createShadow(stage, [...still, ...row.parts], {center: [0, 0.5, 0], reach: 5, size: 1024, soft: 0.06});
  for (const one of [...still, bulbs]) one.commit();
  shadow.cover(...still, ...row.parts);
  const all = [...still, bulbs, ...row.parts];
  return {
    objects: [shadow.mesh, sky.mesh, ...all.map(one => one.mesh)],
    update(path: Relay, t: number) { const now = path.rowAt(t); row.update(now); shadow.refresh([now.front + 0.6, 0.5, 0.4]); },
    dispose() { for (const part of [...all, sky, shadow]) part.dispose(); },
  };
}

// ---------------------------------------------------------------- 雪地：门洞、松林、小山、飘着的雪
function createSnow(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 1), sky = createSky(three, stage.noise, stage.air), row = createRow(stage, 'snow'), {at: [x, , z], wide, high} = PORTAL, near = sill('snow');
  const floor = createFloor(stage, {
    color: [1, 1, 1], wet: 0, rough: 1,
    surface: /* glsl */ `
      vec4 broad = texture2D(uNoise, p*.045), g = texture2D(uNoise, p*.4);
      albedo = vec3(.66, .72, .84)*(.82 + .22*broad.r + .12*(g.g - .5)) + vec3(.8)*step(.985, dice(floor(p*90.)).x)*fadeDetail(p*90.)*.5;
      // 门洞里漫出来的沙
      float off = ${x.toFixed(2)} - p.x, sand = smoothstep(.45, .6, g.r*.4 + fine.g*.25 + .5*exp(-max(off, 0.)*.8)*smoothstep(${(wide / 2 + 0.4).toFixed(2)}, ${(wide / 2 - 0.6).toFixed(2)}, abs(p.y - ${z.toFixed(2)})))*step(-.2, off);
      albedo = mix(albedo, vec3(.5, .28, .15)*(.7 + .5*fine.b), sand); wet = 0.; rough = 1.;`,
  });
  const shop = createWorkshop(stage, {size: 3}), timber = skins.wood([0.13, 0.07, 0.04]), snowy = skins.plain([0.72, 0.78, 0.88], 0.95);
  for (const side of [-1, 1]) {
    shop.box([0.42, high + 0.1, 0.34], timber, {at: [x + 0.1, high / 2, z + side * (wide / 2 + 0.17)], round: 0.03});
    shop.box([0.6, 0.3, 0.6], timber, {at: [x + 0.1, 0.12, z + side * (wide / 2 + 0.24)], round: 0.04});
  }
  shop.box([0.46, 0.36, wide + 1.3], timber, {at: [x + 0.1, high + 0.18, z], round: 0.04});
  shop.box([0.6, 0.1, wide + 1.6], timber, {at: [x + 0.1, high + 0.41, z], round: 0.03});
  shop.box([0.64, 0.17, wide + 1.62], snowy, {at: [x + 0.1, high + 0.53, z], round: 0.08});
  const portal = shop.build({wear: 0.7, grime: 0.6, dust: 0.3});
  const drifts = createSolids(stage, {geometry: new three.SphereGeometry(1, 48, 24), count: 6, color: [0.68, 0.74, 0.86], roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*.5, n); albedo *= .85 + .25*g.r; n = bumped(n, vWorld*.5, .05);'});
  ([[-0.3, 1, 0.9, 0.34], [0.5, 1.25, 1, 0.42], [-0.15, -1.15, 0.8, 0.3], [0.5, -1.2, 1.1, 0.4], [0.9, 1.9, 1.5, 0.3], [0.8, -1.9, 1.6, 0.34]] as const).forEach(([dx, side, r, tall], i) => drifts.place(i, [x + dx, -0.04, z + side * (wide / 2 + 0.35)], [r, tall, r * 0.8]));
  const tier: [number, number][] = [[0, 0], [0.05, 0], [0.05, 0.1], [0.3, 0.08], [0.15, 0.36], [0.24, 0.34], [0.1, 0.62], [0.17, 0.6], [0, 1]];
  const pines = createSolids(stage, {
    geometry: lathe(stage, tier), count: 74, color: [0.02, 0.05, 0.05], roughness: 0.95,
    surface: 'vec4 g = noiseOn(vWorld*.9, n); n = bumped(n, vWorld*.9, .1); albedo = mix(albedo*(.6 + g.g), vec3(.62, .69, .82), smoothstep(.22, .5, n.y + (g.r - .5)*.8));',
  });
  for (let i = 0; i < 74; i += 1) {   // 都在相框里面，框外头那边看过来才不会露馅
    const side = i % 2 ? 1 : -1, far = 4 + 22 * random() ** 1.4, tall = 2.6 + 2.6 * random();
    pines.place(i, [near + 1.5 + far * 0.6 + 26 * random(), -0.15, side * (far * (0.6 + 0.5 * random()) + 1)], [tall * 0.8, tall, tall * 0.8], [0, i, 0]);
  }
  const hills = createSolids(stage, {geometry: new three.SphereGeometry(1, 64, 32), count: 5, color: [0.6, 0.68, 0.82], roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*.03, n); albedo = mix(albedo, vec3(.05, .09, .1), smoothstep(.5, .62, g.g)*.75);'});
  for (let i = 0; i < 5; i += 1) { const a = (i / 4 - 0.5) * 2.2; hills.place(i, [near + Math.cos(a) * 100, -12, Math.sin(a) * 100], [40, 24 + 8 * Math.sin(i * 3), 48], [0, i, 0]); }
  const FLAKES = 460, /* 镜头走的那条道上不飘，贴脸的雪花像白球 */ drift = Array.from({length: FLAKES}, (_, i) => [random() * 16, random() * 4, i % 4 ? 0.8 - 6 * random() : 2 + 2 * random(), 0.5 + 0.6 * random(), random() * 9] as const);
  const flakes = createSolids(stage, {geometry: new three.IcosahedronGeometry(0.009, 1), count: FLAKES, color: [0.85, 0.9, 1], roughness: 1, surface: 'glow = vec3(.1, .12, .17);'});
  const casters = [portal, pines, ...row.parts], all = [...casters, drifts, hills, flakes], shadow = createShadow(stage, casters, {center: [0, 0.5, 0], reach: 7, size: 2048, soft: 0.02});
  for (const one of [portal, drifts, pines, hills]) one.commit();
  shadow.cover(floor, drifts, ...casters);
  return {
    objects: [shadow.mesh, sky.mesh, floor.mesh, ...all.map(one => one.mesh)], resize: floor.setSize,
    update(path: Relay, t: number) {
      const now = path.rowAt(t);
      row.update(now);
      drift.forEach(([a, y, b, speed, phase], i) => flakes.place(i, [near + 0.1 + ((((a - t * 0.6) % 16) + 16) % 16), (((y - t * speed) % 4) + 4) % 4, b + 0.2 * Math.sin(t * 1.3 + phase)]));
      flakes.commit();
      shadow.refresh([now.front + 1.5, 0.5, 0.4]);
    },
    dispose() { for (const part of [...all, sky, floor, shadow]) part.dispose(); },
  };
}

// ---------------------------------------------------------------- 沙漠：远处的山，和三个小人
function createSand(stage: Stage) {
  const {three} = stage, sky = createSky(three, stage.noise, stage.air), row = createRow(stage, 'sand');
  const floor = createFloor(stage, {
    color: [1, 1, 1], wet: 0, rough: 1,
    surface: /* glsl */ `
      vec4 broad = texture2D(uNoise, p*.045); float ripple = sin(p.x*9. + p.y*3.5 + 3.*broad.g + 2.4*sin(p.y*.9 + 4.*broad.r));
      albedo = vec3(.56, .31, .165)*(.68 + .3*broad.r + .26*ripple*fadeDetail(vec2(p.x*1.6)) + .22*(fine.b - .5)*fadeDetail(p*30.)); wet = 0.; rough = 1.;`,
  });
  const rock = new three.CylinderGeometry(0.7, 1, 1, 72, 40).translate(0, 0.5, 0), points = rock.getAttribute('position');
  for (let i = 0; i < points.count; i += 1) {
    const [x, y, z] = [points.getX(i), points.getY(i), points.getZ(i)], a = Math.atan2(z, x);
    const wall = 1 + 0.13 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7 + 2) + 0.05 * Math.abs(Math.sin(a * 13)) + 0.04 * Math.sin(y * 21);
    points.setXYZ(i, x * wall, y, z * wall);
  }
  rock.computeVertexNormals();
  const mesas = createSolids(stage, {geometry: rock, count: 8, color: hex('#8a4a2c'), roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*.05, n); albedo *= .6 + .7*g.g; albedo = mix(albedo, albedo*1.5, stripe(vWorld.y*.7 + g.r*2., .3)*.5); n = bumped(n, vWorld*.05, .9);'});
  ([[62, 7, -4, 13, 9], [74, 10, 22, 15, 12], [52, 5, 34, 14, 7], [58, 8, -52, 15, 11], [40, 5, -46, 12, 8], [96, 13, 48, 22, 10], [120, 11, -12, 26, 13], [90, 9, -70, 20, 12]] as const).forEach(([x, tall, z, wide], i) => mesas.place(i, [END + x, -0.3, z], [wide, tall, wide * 0.7], [0, i * 1.7, 0]));
  const people = createSolids(stage, {geometry: lathe(stage, [[0.001, 0], [0.017, 0], [0.022, 0.045], [0.015, 0.075], [0.007, 0.08], [0.013, 0.09], [0.012, 0.104], [0.001, 0.11]]), count: 3, color: [0.05, 0.04, 0.045], roughness: 0.9});
  ([[1.9, 1.16], [1.98, 1.1], [2.4, 1.36]] as const).forEach(([x, z], i) => people.place(i, [END + x, 0, z], [1, i === 1 ? 0.72 : 1, 1]));
  const casters = [people, ...row.parts], all = [...casters, mesas], shadow = createShadow(stage, casters, {center: [0, 0.5, 0], reach: 6, size: 2048, soft: 0.02});
  mesas.commit();
  people.commit();
  shadow.cover(floor, ...casters);
  return {
    objects: [shadow.mesh, sky.mesh, floor.mesh, ...all.map(one => one.mesh)], resize: floor.setSize,
    update(path: Relay, t: number) { const now = path.rowAt(t); row.update(now); shadow.refresh([Math.min(now.front, END - 1) + 0.6, 0.5, 0.4]); },
    dispose() { for (const part of [...all, sky, floor, shadow]) part.dispose(); },
  };
}
