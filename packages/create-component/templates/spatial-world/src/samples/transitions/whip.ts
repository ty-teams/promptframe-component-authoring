/**
 * 甩过去：灯下的骨牌一路倒，镜头追着那股劲往右一甩，是雪地里的一排门；再一甩，是夕阳下的石碑，最后一块倒下，露出太阳。
 *
 * 什么题目用它：一件事传到另一件事，越传越大；同一刻的几个地方。
 * 接缝在哪：shot 变号的那一帧，前后都糊成横条。接得住靠三样：两边机位都往右转、转得一样快，倒的方向一直朝右，倒到一半的那块在画面里的位置不变。
 * 换成别的：三处地方各是 build 里的一组东西，倒的规矩都在 RUNS。换成跑步的人、开过去的车也一样，先让画面里有东西往那边走，再甩。
 *   甩多快改 whipTo 的 takes、turn，写法在 stage/joins.ts；三处都从第 0 秒就在倒，甩到时已经倒了一半。
 */
import type * as THREE from 'three';
import {createBillow, type Plume} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {createFloor} from '../../stage/floor';
import {whipTo} from '../../stage/joins';
import {clamp01, ease, hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {lacquer, stone, wood, woven} from '../../stage/surfaces';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {CameraPose, Grade, Lamp, Light, Path, World} from '../../stage/types';

/** 三排都是一个单位高，大小靠周围的东西说。thick 多厚，gap 隔多远，step 倒一块几秒（越大的倒得越慢），lead 是开头已经倒了几块 */
type Run = {beat: string; thick: number; wide: number; gap: number; step: number; lead: number; count: number};
const RUNS: Run[] = [
  {beat: 'desk', thick: 0.17, wide: 0.52, gap: 0.5, step: 0.125, lead: 11, count: 40},
  {beat: 'snow', thick: 0.075, wide: 0.47, gap: 0.6, step: 0.19, lead: 9, count: 30},
  {beat: 'sand', thick: 0.24, wide: 0.56, gap: 0.66, step: 0.34, lead: 9, count: 14},
];
const LAST = RUNS[2]!.count - 1;
/** 最后一块没有下一块可靠，自己倒到底要几秒 */
const FALL = 0.8;

/** 每块倒了多少弧度。最前面那块自己倒，倒到碰着下一块为止；后面的都压在前一块身上，角度从前往后推，所以不会穿过去 */
function tipped({thick, gap, count}: Run, front: number, seconds: number) {
  const angles = new Array<number>(count).fill(0);
  const n = Math.min(count - 1, Math.floor(front));
  const [touch, u] = [Math.asin(gap - thick), front - n];
  const bounce = seconds > FALL ? 0.06 * Math.exp(-(seconds - FALL) * 7) * Math.abs(Math.sin((seconds - FALL) * 13)) : 0;
  angles[n] = n === count - 1 ? (Math.PI / 2) * clamp01(seconds / FALL) ** 2.6 - bounce : touch * (0.35 * u + 0.65 * u * u);
  for (let i = n - 1; i >= 0; i -= 1) angles[i] = angles[i + 1]! + Math.asin(gap * Math.cos(angles[i + 1]!) - thick);
  return angles;
}

const LIGHTS: Light[] = [
  {sun: sunAt(38, -110), sunColor: [0.12, 0.18, 0.32], zenith: [0.006, 0.007, 0.012], horizon: [0.03, 0.022, 0.02], glow: [0, 0, 0], fog: 0},
  {sun: sunAt(9, -118), sunColor: [1.9, 0.98, 0.72], zenith: [0.028, 0.056, 0.135], horizon: [0.2, 0.225, 0.33], glow: [0.42, 0.2, 0.14], fog: 0.045},
  {sun: sunAt(9.2, -41.6), sunColor: [4.6, 2.2, 0.85], zenith: [0.04, 0.06, 0.13], horizon: [0.66, 0.3, 0.155], glow: [1.5, 0.62, 0.2], fog: 0.03},
];
const LAMPS: Lamp[] = [
  {at: [7.4, 3.5, 2.6], aim: [4.6, 0.2, -0.2], color: [1, 0.68, 0.4], power: 15, size: 0.6, beam: 125},
  {at: [2.4, 3, -2.6], aim: [3, 0, 0.2], color: [1, 0.6, 0.3], power: 9, size: 0.4, beam: 120},
];
const base: Grade = {...studio, bloomFrom: 1.4, bloom: 0.28, contrast: 1.1, vignette: 0.26, grain: 0.012, shutter: 0.5};
const GRADES: Grade[] = [base, {...base, saturation: 1.12, exposure: 1.02}, {...base, exposure: 0.95, bloom: 0.36, saturation: 1.06, contact: 0.5}];
const air = {haze: 0.006, veil: 0.9, disc: 1, stars: 0};

type Relay = Path & {/** 第 i 排倒到第几块 */ frontAt(i: number, t: number): number; /** 第 i 排的第 k 块站在哪 */ footOf(i: number, k: number): number; /** 最后一块开始倒的那一刻 */ final: number};
const createPath = (timeline: Timeline): Relay => {
  const {when} = timeline;
  const frontAt = (i: number, t: number) => { const {beat, step, lead, count} = RUNS[i]!; return Math.min(count - 1, lead + (t - when(beat, 0)) / step); };
  const footOf = (i: number, k: number) => (k - RUNS[i]!.lead) * RUNS[i]!.gap;
  // 三台机位都斜着跟住倒到一半的那块，离得一样远，所以甩到时它还在原来的地方
  const beside = (i: number, eye: V3, look: V3, fov: number, push = 0) => (t: number): CameraPose => {
    const x = footOf(i, frontAt(i, t));
    const s = t - when(RUNS[i]!.beat, 0);
    return {eye: [x + eye[0] - push * s, eye[1], eye[2] - push * s], look: [x + look[0], look[1], look[2]], up: [0, 1, 0], fov};
  };
  const [desk, snow, sand] = [beside(0, [2.05, 0.92, 2.2], [0.05, 0.36, 0], 36), beside(1, [2.25, 0.62, 2.35], [0.05, 0.5, 0], 36), beside(2, [2.6, 0.16, 2.75], [0.1, 0.68, 0], 40, 0.08)];
  const cameraAt = whipTo({from: whipTo({from: desk, to: snow, at: when('snow', 0)}), to: sand, at: when('sand', 0)});
  const shot = (t: number) => cameraAt(t).shot ?? 0;
  return {
    timeline, frontAt, footOf, cameraAt, final: when('sand', 0) + (LAST - RUNS[2]!.lead) * RUNS[2]!.step,
    lightAt: t => LIGHTS[shot(t)]!, lampsAt: t => (shot(t) ? [] : LAMPS),
    subjectAt: t => [footOf(shot(t), frontAt(shot(t), t)), 0.5, 0],
  };
};

export const world: World<Relay> = {
  story: {
    title: '一路倒下去', description: '书桌上的骨牌推倒雪地里的门，门推倒夕阳下的石碑。',
    beats: [
      {id: 'desk', seconds: 1.7, label: '灯下的骨牌一路倒'},
      {id: 'snow', seconds: 1.7, label: '甩到雪地，一排门接着倒'},
      {id: 'sand', seconds: 3, label: '甩到沙漠，最后一块石碑倒下，露出太阳'},
    ],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['desk', 0], kind: 'cabin'}, {from: ['snow', 0], kind: 'field'}],
      layers: [{kind: 'air', from: ['desk', 0], to: ['desk', 1], gain: 0.4}, {kind: 'wind', from: ['snow', 0], to: ['sand', 1], gain: 0.6}, {kind: 'rumble', from: ['sand', 0], to: ['sand', 0.75], gain: 0.6}],
      hits: [
        ...Array.from({length: 13}, (_, i) => ({kind: 'click' as const, at: ['desk', (i * 0.125) / 1.7] as const, gain: 0.5})),
        ...Array.from({length: 8}, (_, i) => ({kind: 'knock' as const, at: ['snow', (0.06 + i * 0.19) / 1.7] as const, gain: 0.6})),
        ...Array.from({length: 4}, (_, i) => ({kind: 'thud' as const, at: ['sand', (0.1 + i * 0.34) / 3] as const, gain: 0.7})),
        {kind: 'whoosh', at: ['desk', 0.86], gain: 0.8}, {kind: 'whoosh', at: ['snow', 0.86], gain: 0.9},
        {kind: 'drum', at: ['sand', 0.72], gain: 1}, {kind: 'thud', at: ['sand', 0.72], gain: 1},
      ],
      sprinkles: [], pads: [{from: ['sand', 0.7], to: ['sand', 1], notes: [98, 146.8, 220], gain: 0.7}],
    },
  },
  air, createPath,
  look: cinema<Relay>({
    grade: (t, path) => {
      const grade = GRADES[path.cameraAt(t).shot ?? 0]!;
      const open = ease(path.final + 0.3, path.final + 0.75, t);          // 石碑让开，太阳漫出来
      return open ? {...grade, bloom: mix(0.36, 0.6, open), rays: 0.3 * open} : grade;
    }, air,
    extras: stage => ({
      focus: (path, t) => { const {eye, shot = 0} = path.cameraAt(t); const x = path.footOf(shot, path.frontAt(shot, t)); return {distance: Math.hypot(eye[0] - x, eye[1] - 0.5, eye[2]), blur: [0.62, 0.3, 0.06][shot]!}; },
      // 石碑每倒一块，脚下扬起一股沙；最后一块最大
      volume: createBillow<Relay>(stage, (path, t) => {
        if ((path.cameraAt(t).shot ?? 0) < 2) return {wind: [0, 0, 0]};
        const n = Math.floor(path.frontAt(2, t));
        const puff = (k: number, late: number, big: number, far: number): Plume => {
          const since = path.final - (LAST - k) * RUNS[2]!.step + late;
          return {from: [path.footOf(2, k) + far, -0.1, 0.42], since, until: since + 0.35, width: 0.3 * big, rise: 0.7 * big, spread: 0.8, tint: [0.42, 0.25, 0.155], fade: 2.4 * big};
        };
        const fell = t > path.final + FALL - 0.04 ? [0.2, 0.62, 1.04].map((far, i) => puff(LAST, FALL - 0.04 + 0.03 * i, 1.25 + 0.2 * i, far)) : [];
        return {wind: [0.35, 0, 0.25], plumes: [...[n - 1, n - 2].map(k => puff(k, 0.3, 1, 0.5)), ...fell]};
      }, {plumes: 5, bursts: 1}),
    }),
  }),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const sky = createSky(three, stage.noise, stage.air);
    const places = RUNS.map(() => new three.Group());
    const parts: Solids[] = [];
    const add = (place: number, part: Solids) => { places[place]!.add(part.mesh); parts.push(part); part.commit(); return part; };
    /** 棱角磨圆的方块 */
    const block = ([x, y, z]: V3, round: number, wobble = 0) => {
      const geometry = new three.BoxGeometry(x, y, z, 10, 20, 14);
      const at = geometry.getAttribute('position') as THREE.BufferAttribute;
      const inner = new three.Vector3(x / 2 - round, y / 2 - round, z / 2 - round);
      const [p, core] = [new three.Vector3(), new three.Vector3()];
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
    };
    const box = (size: V3) => new three.BoxGeometry(...size);
    const lathe = (points: [number, number][]) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), 64);

    // ------------------------------------------------------------ 三排会倒的东西
    const slabs = [
      add(0, createSolids(stage, {
        geometry: block([RUNS[0]!.thick, 1, RUNS[0]!.wide], 0.035), count: RUNS[0]!.count, color: hex('#d9cdb0'), roughness: 0.28,
        pick: () => [Math.floor(random() * 6) + 1, Math.floor(random() * 6) + 1, random(), random()],
        declare: /* glsl */ `
          float dot_(vec2 q, vec2 at){ return 1. - smoothstep(.036, .043, length(q - at)); }
          float pips(vec2 q, float n){                                     // 一到六点的排法
            float s = 0.;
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
          albedo = mix(albedo, vec3(.018, .014, .013), mark); rough = mix(rough, .5, mark);
        }`,
      })),
      add(1, createSolids(stage, {
        geometry: block([RUNS[1]!.thick, 1, RUNS[1]!.wide], 0.008), count: RUNS[1]!.count, color: [1, 1, 1], roughness: 0.42,
        pick: i => [...hex(['#b8311f', '#0f5f63', '#d69a24', '#26407a', '#cfc6b2', '#5f7a34', '#8a2747'][i % 7]!), random()],
        surface: /* glsl */ `{
          vec4 g = noiseOn(vLocal*vec3(1.2, .35, 3.) + vPick.w*5., vec3(1., 0., 0.));
          albedo = vPick.rgb*(.7 + .5*g.g);
          vec2 q = vec2(abs(vLocal.z), vLocal.y); float face = step(.5, abs(normalize(vOwnN).x));
          // 上下两格嵌板：边上一圈斜的，凹进去的那面暗一点
          vec2 a = abs(vec2(vLocal.z, vLocal.y - .2)) - vec2(.15, .21), b = abs(vec2(vLocal.z, vLocal.y + .28)) - vec2(.15, .13);
          float d = min(max(a.x, a.y), max(b.x, b.y)), rim = smoothstep(.022, .008, abs(d));
          albedo *= 1. - face*(.55*rim*step(d, .004) + .16*step(d, 0.));
          albedo = mix(albedo, albedo*1.5 + .03, face*rim*step(.004, d));
          float worn = smoothstep(.62, .8, g.r*.5 + g.b*.55)*smoothstep(-.2, -.5, vLocal.y);
          albedo = mix(albedo, vec3(.24, .16, .1), worn*.7);
          albedo = mix(albedo, vec3(.78, .83, .92), smoothstep(.35, .75, n.y + (g.r - .5)*.4)); rough = mix(rough, .9, step(.6, n.y));   // 上沿积着雪，倒下的门面上也落了雪
        }`,
      })),
      add(2, createSolids(stage, {
        geometry: block([RUNS[2]!.thick, 1, RUNS[2]!.wide], 0.02, 0.006), count: RUNS[2]!.count, ...stone({color: hex('#96684a'), scale: 1.6}),
      })),
    ];
    const knobs = add(1, createSolids(stage, {geometry: new three.SphereGeometry(0.017, 20, 14), count: RUNS[1]!.count * 2, color: hex('#d9a441'), metal: 1, roughness: 0.25}));

    // ------------------------------------------------------------ 书桌：书、杯子、铅笔，远处几点灯
    const books = add(0, createSolids(stage, {geometry: box([1, 1, 1]), count: 13, ...woven({scale: 0.35}), pick: () => [random(), random(), random(), random()], surface: `${woven({scale: 0.35}).surface}
      albedo *= mix(mix(vec3(1.5, .35, .25), vec3(.3, .75, .8), step(.4, vPick.x)), vec3(1.6, 1.1, .5), step(.75, vPick.x));
      if (abs(normalize(vOwnN).y) > .5 || normalize(vOwnN).x > .5) albedo = vec3(.6, .5, .36)*(.7 + .3*sin(vOwn.z*160.));`}));
    ([[[2.2, 0.17, -2.6], [2.5, 0.34, 1.7], 0.2], [[2.3, 0.48, -2.6], [2.2, 0.28, 1.5], -0.08], [[2.1, 0.74, -2.65], [2.3, 0.24, 1.55], 0.34], [[-4, 0.2, -1.8], [2.4, 0.4, 1.7], -0.3], [[-4.1, 0.55, -1.8], [2.2, 0.3, 1.5], 0.1]] as [V3, V3, number][])
      .forEach(([at, size, turn], i) => books.place(i, at, size, [0, turn, 0]));
    for (let i = 5; i < 13; i += 1) books.place(i, [8 + (i - 5) * 0.62, 1.1 + 0.12 * Math.sin(i * 5), -3.4], [0.5, 2.2 + 0.24 * Math.sin(i * 5), 1.6], [0, 0, i === 12 ? 0.16 : 0]);
    books.commit();
    const mug = add(0, createSolids(stage, {geometry: lathe([[0, 0], [0.5, 0], [0.58, 0.06], [0.6, 1.15], [0.54, 1.16], [0.52, 0.14], [0, 0.1]]), thin: true, ...lacquer({color: hex('#1d5560'), scale: 0.6})}));
    mug.place(0, [6.6, 0, -2.2]); mug.commit();
    const pencils = add(0, createSolids(stage, {geometry: new three.CylinderGeometry(0.075, 0.075, 3.4, 6).rotateZ(Math.PI / 2), count: 3, color: hex('#d98a1c'), roughness: 0.35}));
    ([[[3.6, 0.075, 1.25], 0.12], [[8.4, 0.075, 1.5], -0.2], [[-1.5, 0.075, -1.3], 0.3]] as [V3, number][]).forEach(([at, turn], i) => pencils.place(i, at, [1, 1, 1], [0, turn, 0]));
    pencils.commit();
    const bulbs = add(0, createSolids(stage, {geometry: new three.SphereGeometry(0.1, 16, 12), count: 40, color: [0, 0, 0], surface: 'glow = mix(vec3(3.4, 1.5, .5), vec3(.8, 1.6, 2.8), step(.72, vPick.x))*(.4 + vPick.y);'}));
    for (let i = 0; i < 40; i += 1) { const a = random() * Math.PI * 2; bulbs.place(i, [4 + Math.cos(a) * (10 + 7 * random()), 0.6 + 4.5 * random(), Math.sin(a) * (9 + 7 * random())]); }
    bulbs.commit();

    // ------------------------------------------------------------ 雪地：松林、小山、飘着的雪
    const tier: [number, number][] = [[0, 0], [0.05, 0], [0.05, 0.1], [0.3, 0.08], [0.15, 0.36], [0.24, 0.34], [0.1, 0.62], [0.17, 0.6], [0, 1]];
    const pines = add(1, createSolids(stage, {
      geometry: lathe(tier), count: 70, color: [0.02, 0.05, 0.05], roughness: 0.95,
      surface: 'vec4 g = noiseOn(vWorld*.9, n); n = bumped(n, vWorld*.9, .1); albedo = mix(albedo*(.6 + g.g), vec3(.62, .69, .82), smoothstep(.22, .5, n.y + (g.r - .5)*.8));',
    }));
    for (let i = 0; i < 70; i += 1) {
      const [a, far] = [(i / 70) * Math.PI * 2 + random() * 0.08, 7 + 15 * random()];
      const tall = 2.6 + 2.4 * random();
      pines.place(i, [5 + Math.cos(a) * (far + 9), -0.15, Math.sin(a) * far], [tall * 0.8, tall, tall * 0.8], [0, i, 0]);
    }
    ([[-6.5, 1.6], [-8.4, 3.2], [-7.2, -2.6], [-10, -0.9], [-5.2, 4.6]] as const).forEach(([x, z], i) => pines.place(i, [x, -0.15, z], [2.4, 3 + 0.4 * i, 2.4], [0, i, 0]));   // 甩过来先扫过的那一边，近处也要有东西
    pines.commit();
    const hills = add(1, createSolids(stage, {geometry: new three.SphereGeometry(1, 64, 32), count: 7, color: [0.6, 0.68, 0.82], roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*.03, n); albedo = mix(albedo, vec3(.05, .09, .1), smoothstep(.5, .62, g.g)*.75);'}));
    for (let i = 0; i < 7; i += 1) { const a = (i / 7) * Math.PI * 2 + 0.4; hills.place(i, [Math.cos(a) * 95, -12, Math.sin(a) * 95], [52, 24 + 8 * Math.sin(i * 3), 40], [0, i, 0]); }
    hills.commit();
    const FLAKES = 460;
    const flakes = add(1, createSolids(stage, {geometry: new three.IcosahedronGeometry(0.012, 1), count: FLAKES, color: [0.85, 0.9, 1], roughness: 1, surface: 'glow = vec3(.1, .12, .17);'}));
    const drift = Array.from({length: FLAKES}, () => [random() * 16 - 5, random() * 4, random() * 7 - 6, 0.5 + 0.6 * random(), random() * 9] as const);

    // ------------------------------------------------------------ 沙漠：远处的山，和三个小人
    const rock = new three.CylinderGeometry(0.7, 1, 1, 72, 40).translate(0, 0.5, 0);
    const points = rock.getAttribute('position');
    for (let i = 0; i < points.count; i += 1) {
      const [x, y, z] = [points.getX(i), points.getY(i), points.getZ(i)];
      const a = Math.atan2(z, x);
      const wall = 1 + 0.13 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7 + 2) + 0.05 * Math.abs(Math.sin(a * 13)) + 0.04 * Math.sin(y * 21);
      points.setXYZ(i, x * wall, y, z * wall);
    }
    rock.computeVertexNormals();
    const mesas = add(2, createSolids(stage, {geometry: rock, count: 14, color: hex('#8a4a2c'), roughness: 0.95, surface: 'vec4 g = noiseOn(vWorld*.05, n); albedo *= .6 + .7*g.g; albedo = mix(albedo, albedo*1.5, stripe(vWorld.y*.7 + g.r*2., .3)*.5); n = bumped(n, vWorld*.05, .9);'}));
    ([[-60, 6, -20, 13, 9], [-52, 8, 14, 10, 12], [-30, 9, -66, 12, 11], [-64, 5, -52, 19, 7], [8, 9, -70, 15, 10], [44, 7, -58, 17, 13], [70, 10, -16, 14, 12], [-48, 6, 44, 16, 9], [30, 6, -84, 22, 8],
      [-9, 1.5, 3.4, 0.7, 0], [-12.5, 2.4, 5.2, 1.1, 0], [-15, 1.9, 1.7, 1.3, 0], [-7.4, 0.5, 4.6, 0.6, 0], [-18, 3.2, 8, 1.7, 0]] as const)
      .forEach(([x, tall, z, wide], i) => mesas.place(i, [x, -0.3, z], [wide, tall, wide * 0.7], [0, i * 1.7, 0]));
    mesas.commit();
    const people = add(2, createSolids(stage, {geometry: lathe([[0.001, 0], [0.017, 0], [0.022, 0.045], [0.015, 0.075], [0.007, 0.08], [0.013, 0.09], [0.012, 0.104], [0.001, 0.11]]), count: 3, color: [0.05, 0.04, 0.045], roughness: 0.9}));
    const end = (LAST - RUNS[2]!.lead) * RUNS[2]!.gap;
    ([[end + 1.62, 0.2], [end + 1.7, 0.14], [end + 1.56, -0.35]] as const).forEach(([x, z], i) => people.place(i, [x, 0, z], [1, i === 1 ? 0.72 : 1, 1]));
    people.commit();

    // ------------------------------------------------------------ 地：桌面、雪、沙，看现在在哪一处
    const at = {uPlace: {value: 0}};
    const boards = wood({color: hex('#4f2d19'), scale: 0.4});
    const desk = add(0, createSolids(stage, {geometry: box([60, 0.2, 9]), ...boards}));
    desk.place(0, [4, -0.1, -0.6]); desk.commit();
    const floor = createFloor(stage, {
      color: [1, 1, 1], wet: 0, rough: 1, uniforms: at, declare: 'uniform float uPlace;',
      surface: /* glsl */ `
        vec4 wide = texture2D(uNoise, p*.045), g = texture2D(uNoise, p*.4);
        float grainy = fadeDetail(p*30.);
        vec3 snow = vec3(.66, .72, .84)*(.82 + .22*wide.r + .12*(g.g - .5)) + vec3(.8)*step(.985, fract(sin(dot(floor(p*90.), vec2(12.99, 78.23)))*43758.5))*fadeDetail(p*90.)*.5;
        float ripple = sin(p.y*9. + p.x*3.5 + 3.*wide.g + 2.4*sin(p.x*.9 + 4.*wide.r));
        vec3 sand = vec3(.56, .31, .165)*(.68 + .3*wide.r + .26*ripple*fadeDetail(vec2(p.y*1.6)) + .22*(fine.b - .5)*grainy);
        albedo = uPlace < .5 ? vec3(.012, .008, .006) : uPlace < 1.5 ? snow : sand; wet = 0.; rough = 1.;`,
    });
    // 地面原本是两个极大的三角形，没有显卡时偶尔会算错远近，闪一帧；切成小块就准了
    floor.mesh.geometry.dispose();
    floor.mesh.geometry = new three.PlaneGeometry(4200, 4200, 96, 96).rotateX(-Math.PI / 2);
    const casters = [...slabs, books, mug, pencils, pines, people];
    const shadow = createShadow(stage, casters, {center: [0, 0.5, 0], reach: 5, size: 2048, soft: 0.02});
    shadow.cover(floor, desk, ...casters);

    return {
      objects: [shadow.mesh, sky.mesh, floor.mesh, ...places],
      update(path, t) {
        const place = path.cameraAt(t).shot ?? 0;
        at.uPlace.value = place;
        floor.mesh.position.y = place ? 0 : -0.8;   // 书桌底下
        places.forEach((group, i) => group.position.set(0, i === place ? 0 : -3000, 0));   // 没轮到的沉到地底下。不用 visible 藏：头一次露面才备料，甩到那里会卡一下
        RUNS.forEach((run, i) => {
          if (i !== place) return;
          const {thick, count} = run;
          tipped(run, path.frontAt(i, t), i === 2 ? t - path.final : 0).forEach((a, k) => {
            const [c, s] = [Math.cos(a), Math.sin(a)];
            // 绕着脚下前沿那条边倒。out 往前，up 往上
            const spot = (out: number, up: number, z = 0): V3 => [path.footOf(i, k) + out * c + up * s, up * c - out * s, z];
            slabs[i]!.place(k, spot(-thick / 2, 0.5), [1, i === 2 ? mix(0.94, 1, Math.abs(Math.sin(k * 7))) : 1, 1], [0, 0, -a]);
            if (i === 1) for (const side of [0, 1]) knobs.place(k * 2 + side, spot(side ? 0.016 : -thick - 0.016, 0.47, side ? -0.185 : 0.185));
          });
          if (count) slabs[i]!.commit();
        });
        knobs.commit();
        if (place === 1) {
          const middle = path.cameraAt(t).eye[0];
          drift.forEach(([x, y, z, speed, phase], i) => flakes.place(i, [middle - 3 + ((((x + t * 0.5) % 16) + 16) % 16) - 6, (((y - t * speed) % 4) + 4) % 4, z + 0.2 * Math.sin(t * 1.3 + phase)]));
          flakes.commit();
        }
        const x = path.footOf(place, path.frontAt(place, t));
        shadow.refresh([x + 0.6, 0.5, 0.4]);
      },
      resize: floor.setSize,
      dispose() { for (const part of [...parts, sky, floor, shadow]) part.dispose(); },
    };
  },
};
