/**
 * 同一个位置，一天绕一圈：早上锅里的蛋黄，中午窗外枝头的橘子，傍晚海上的落日，夜里檐下的灯笼。镜头从窗里出去转一圈又回到窗前，四样圆的东西依次停在画面正中，一样大。
 *
 * 什么题目用它：一天、一年、一辈子，同一个地方的几个时候。几样东西凑不到一个地方就别用，硬摆在一起会假。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   停在同一处、一样大   ROUND 和 station：照每样东西多大算出镜头站多远，所以分毫不差。太阳推不近，那一站改成收窄镜头。换东西改 ROUND，停多久改 HOLDS
 *   一路没有断           cameraAt：离开这一样的时候，眼睛先转到下一样上，再朝它走过去，它就在正中间越长越大；停着的时候也在绕
 *   一天的光             DAY：太阳在哪、多高、什么颜色，连着变，影子跟着走；屋里的灯和灯笼在 lampsAt
 *   四样东西             一样一个 create，不要哪样就从 build 里拿掉
 */
import type * as THREE from 'three';
import {cinema, studio} from '../../stage/cinema';
import {add, clamp01, curve, curve3, ease, hex, mix, mix3, scale, seededRandom, type V3} from '../../stage/maths';
import {createSea, createSwell} from '../../stage/sea';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {brushed, clay, lacquer, stone, wood} from '../../stage/surfaces';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {CameraPose, Lamp, Light, Path, Stage, World} from '../../stage/types';

const RAD = Math.PI / 180;
/** 朝哪边看：yaw 0 是出窗的方向（-z），往右转是正；pitch 往上是正 */
const facing = (yaw: number, pitch: number): V3 => [Math.sin(yaw * RAD) * Math.cos(pitch * RAD), Math.sin(pitch * RAD), -Math.cos(yaw * RAD) * Math.cos(pitch * RAD)];
/** 屋里地面离海多高 */
const HIGH = 5;
/** 四样圆的：正中在哪，半径多大（米），从哪边看过去，停着的时候每秒绕几度 */
const EGG: V3 = [0, HIGH + 0.9, 0.52], YOLK = 0.022, FRUIT: V3 = [0.22, HIGH + 1.62, -1.35], ORANGE = 0.042, LANTERN: V3 = [1.12, HIGH + 1.98, -0.62], SILK = 0.17;
/** 看落日站在哪；太阳是远处一个真的球 */
const SHORE: V3 = [2.7, HIGH + 1.55, -4.1], SUNSET = {yaw: 72, pitch: 4.1, far: 900, size: 62};
const ROUND: {at: V3; size: number; view: (s: number) => [yaw: number, pitch: number]}[] = [
  {at: add(EGG, [0, 0.35 * YOLK, 0]), size: YOLK, view: s => [10 - s * 5, -60]},
  {at: FRUIT, size: ORANGE, view: s => [6 + s * 13, 10]},
  {at: add(SHORE, scale(facing(SUNSET.yaw, SUNSET.pitch), SUNSET.far)), size: SUNSET.size, view: () => [SUNSET.yaw, SUNSET.pitch]},
  {at: LANTERN, size: SILK, view: s => [172 + s * 5, 4]},
];
/** 每一站从第几秒停到第几秒 */
const HOLDS: [from: number, to: number][] = [[0, 1], [4.1, 4.9], [7.8, 8.7], [12.7, 15.5]];

/** 三段路上各往旁边让多少：出窗时抬一抬手，绕过橘子，从海边退回来 */
const BOW: V3[] = [[0, 0.34, 0.3], [0.5, 0.1, 0.2], [0.8, 0.15, -0.6]];

/** 转过去走近的那一边，不绕远 */
const short = (turn: number) => turn - 360 * Math.round(turn / 360);
/** 转身：起步和收住各占三成，中间一个速度。先慢后猛会像甩镜头 */
const steady = (u: number) => { const v = clamp01(u), r = 0.3, half = (w: number) => (w < r ? (w * w) / 2 / r : w - r / 2) / (1 - r); return v < 0.5 ? half(v) : 1 - half(1 - v); };

const DAY: [at: number, light: Light][] = [
  [0, {sun: [24, -40, 0], sunColor: [3.4, 2.5, 1.55], zenith: [0.06, 0.11, 0.2], horizon: [0.3, 0.29, 0.29], glow: [0.3, 0.2, 0.1], fog: 0}],
  [3.8, {sun: [52, 4, 0], sunColor: [2.8, 2.55, 2.1], zenith: [0.055, 0.15, 0.36], horizon: [0.3, 0.38, 0.46], glow: [0.2, 0.18, 0.14], fog: 0}],
  [5.8, {sun: [24, 46, 0], sunColor: [3.2, 2.1, 1.1], zenith: [0.05, 0.11, 0.25], horizon: [0.42, 0.3, 0.22], glow: [0.6, 0.3, 0.12], fog: 0}],
  [7.4, {sun: [4.1, SUNSET.yaw, 0], sunColor: [1.9, 0.68, 0.19], zenith: [0.04, 0.055, 0.13], horizon: [0.42, 0.17, 0.1], glow: [0.5, 0.16, 0.045], fog: 0}],
  [9.1, {sun: [2, SUNSET.yaw + 1, 0], sunColor: [1.1, 0.36, 0.15], zenith: [0.034, 0.045, 0.11], horizon: [0.24, 0.12, 0.13], glow: [0.26, 0.08, 0.04], fog: 0}],
  [12, {sun: [2, SUNSET.yaw + 2, 0], sunColor: [0.02, 0.02, 0.035], zenith: [0.014, 0.024, 0.062], horizon: [0.045, 0.06, 0.115], glow: [0, 0, 0], fog: 0}],
];
const air = {haze: 1 / 7000, veil: 0.7, disc: 0, stars: 0.6};

type Day = Path & {/** 夜有多深：灯亮多少 */ nightAt(t: number): number; /** 看得见的那个太阳在哪 */ ballAt(t: number): V3};
const createPath = (timeline: Timeline): Day => {
  /** 圆在画面上有多大：半径占半个画面高的几成。从头到尾只有一次慢慢的推近 */
  const big = (t: number) => mix(0.36, 0.44, t / timeline.total);
  const station = (k: number, t: number) => {
    const {at, size, view} = ROUND[k]!, [yaw, pitch] = view(t - HOLDS[k]![0]), way = facing(yaw, pitch);
    if (k === 2) return {eye: SHORE, yaw, pitch, fov: (2 * Math.atan(size / (SUNSET.far * big(t)))) / RAD};
    return {eye: add(at, scale(way, -size / (big(t) * Math.tan(17 * RAD)))), yaw, pitch, fov: 34};
  };
  const times = DAY.map(([at]) => at), of = (pick: (light: Light) => V3) => curve3(times, DAY.map(([, light]) => pick(light)));
  const [sun, sunColor, zenith, horizon, glow] = [of(l => l.sun), of(l => l.sunColor), of(l => l.zenith), of(l => l.horizon), of(l => l.glow)];
  const nightAt = (t: number) => ease(9, 11.2, t), sink = curve([5, 6.2, HOLDS[2]![0], HOLDS[2]![1], 10.5], [30, 17, SUNSET.pitch, SUNSET.pitch, -9]);
  return {
    timeline, nightAt, ballAt: t => add(SHORE, scale(facing(Math.min(SUNSET.yaw, sun(t)[1]), sink(t)), SUNSET.far)),
    cameraAt(t): CameraPose {
      const next = HOLDS.findIndex(([, to]) => t < to), k = next < 0 ? 3 : next, [from] = HOLDS[k]!, a = station(k, t);
      let pose = a;
      if (t < from) {
        const before = station(k - 1, t), left = HOLDS[k - 1]![1], u = (t - left) / (from - left), go = u * u * u * (u * (u * 6 - 15) + 10), turn = steady(u / [1, 1, 0.97, 1][k]!), arc = Math.sin(Math.PI * u) ** 2;
        const eye = add(mix3(before.eye, a.eye, go), scale(BOW[k - 1]!, arc)), [x, y, z] = add(ROUND[k]!.at, scale(eye, -1)), close = ease(0.35, 1, u);   // 先转过去看着下一样，走到跟前正好是那一站的角度
        const yaw = k === 2 ? a.yaw : a.yaw + (1 - close) * short(Math.atan2(x, -z) / RAD - a.yaw), pitch = k === 2 ? a.pitch : mix(Math.atan2(y, Math.hypot(x, z)) / RAD, a.pitch, close);
        pose = {eye, yaw: before.yaw + turn * short(yaw - before.yaw), pitch: mix(before.pitch, pitch, turn), fov: mix(before.fov, a.fov, go) + 14 * arc};
      }
      return {eye: pose.eye, look: add(pose.eye, facing(pose.yaw, pose.pitch)), up: [0, 1, 0], fov: pose.fov, near: 0.02, far: 3000};
    },
    lightAt: t => { const [height, side] = sun(t); return {sun: sunAt(height, side), sunColor: sunColor(t), zenith: zenith(t), horizon: horizon(t), glow: glow(t), fog: 0}; },
    lampsAt: t => {
      const on = nightAt(t), noon = ease(1.8, 3.4, t) * (1 - ease(5, 6.6, t));
      if (noon > 0.01) return [{at: [0.5, HIGH + 1.5, -0.3], aim: FRUIT, color: [1, 0.94, 0.82], power: 1.6 * noon, size: 0.6, beam: 175}];     // 正午白墙反出来的光，照亮橘子朝着屋子的这面
      return on < 0.01 ? [] : [
        {at: add(LANTERN, [0, 0, 0.3]), aim: add(LANTERN, [-0.3, -0.5, 2]), color: [1, 0.42, 0.13], power: 0.85 * on, size: 0.2, beam: 178},     // 灯笼照着墙
        {at: add(LANTERN, [0, -0.25, 0]), aim: add(LANTERN, [0, -2, 0]), color: [1, 0.5, 0.18], power: 0.5 * on, size: 0.1, beam: 160},
        {at: [0.2, HIGH + 2.1, 1.4], aim: [0, HIGH + 0.8, 0.9], color: [1, 0.66, 0.34], power: 2.6 * on, size: 0.25, beam: 175},              // 灶台上头的灯
      ] as Lamp[];
    },
    subjectAt: t => ROUND[HOLDS.filter(([from]) => t >= from - 0.7).length - 1]!.at,
  };
};

type Put = [at: V3, size?: V3, turn?: V3];
export const world: World<Day> = {
  story: {
    title: '一天绕一圈', description: '早上的蛋黄，中午的橘子，傍晚的落日，夜里的灯笼，都在一座海边小屋里外。',
    beats: [{id: 'egg', seconds: 2.4, label: '早上，灶台上的蛋黄'}, {id: 'orange', seconds: 3.4, label: '从窗里出去，中午枝头的橘子'}, {id: 'sun', seconds: 3.6, label: '转向海边，落日'}, {id: 'lantern', seconds: 6.1, label: '转回窗前，檐下的灯笼'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['egg', 0], kind: 'cabin'}, {from: ['orange', 0], kind: 'field'}],
      layers: [{kind: 'rain', from: ['egg', 0], to: ['egg', 1], gain: 0.5}, {kind: 'wind', from: ['egg', 0.8], to: ['sun', 1], gain: 0.4}, {kind: 'waves', from: ['orange', 0.4], to: ['lantern', 1], gain: 0.7}],
      hits: [{kind: 'tine', at: ['egg', 0.03], gain: 0.5, note: 392}, {kind: 'tine', at: ['orange', 0.41], gain: 0.5, note: 440}, {kind: 'tine', at: ['sun', 0.55], gain: 0.5, note: 523.3}, {kind: 'tine', at: ['lantern', 0.54], gain: 0.6, note: 587.3}],
      sprinkles: [{kind: 'bubbles', from: ['egg', 0], to: ['egg', 0.8], perSecond: 14, gain: 0.3}],
      pads: [{from: ['egg', 0], to: ['orange', 1], notes: [98, 146.8, 246.9], gain: 0.5}, {from: ['sun', 0], to: ['lantern', 1], notes: [82.4, 123.5, 196, 293.7], gain: 0.6}],
    },
  },
  air, createPath,
  look: cinema<Day>({
    grade: {...studio, shutter: 0.3, bloomFrom: 1.35, bloom: 0.26, contrast: 1.08, vignette: 0.14, saturation: 1.05}, air,
    extras: () => ({focus: (path, t) => {
      const {eye} = path.cameraAt(t), to = (k: number) => Math.hypot(...add(eye, scale(ROUND[k]!.at, -1))) - ROUND[k]!.size * 0.6;
      const at = curve(HOLDS.flat(), [0, 0, 1, 1, 2, 2, 3, 3])(t), k = Math.min(2, Math.floor(at)), far = (n: number) => Math.min(to(n), 40);
      return {distance: Math.exp(mix(Math.log(far(k)), Math.log(far(k + 1)), at - k)), blur: curve(HOLDS.flat(), [0.4, 0.4, 0.7, 0.7, 0.05, 0.05, 0.35, 0.35])(t)};
    }}),
  }),
  build(stage) {
    const {three} = stage, sky = createSky(three, stage.noise, stage.air), swell = createSwell({height: 0.7, from: 65}), sea = createSea(stage, {swell});
    const [kitchen, tree, yard, lantern, evening] = [createKitchen(stage), createTree(stage), createYard(stage), createLantern(stage), createEvening(stage)];
    const all = [kitchen, tree, yard, lantern, evening], casters = [kitchen, tree, yard, lantern].flatMap(one => one.parts);
    const shadow = createShadow(stage, casters, {center: [0.2, HIGH + 1.2, -0.6], reach: 4.6, size: 2048, soft: 0.02});
    shadow.cover(...casters);
    return {
      objects: [shadow.mesh, sky.mesh, sea.mesh, ...all.map(one => one.group)],
      update(path, t) {
        const night = path.nightAt(t);
        for (const one of all) one.update(t, night, swell);
        evening.sink(path.ballAt(t), t > 5 && t < 10.5);
        sea.update({}, t);
        shadow.refresh();
      },
      dispose() { for (const part of [...all.flatMap(one => one.parts), sky, sea, shadow]) part.dispose(); },
    };
  },
};

// ---------------------------------------------------------------- 摆东西用的几样小工具
type Swell = ReturnType<typeof createSwell>;
function corner(stage: Stage) {
  const {three} = stage, group = new three.Group(), parts: Solids[] = [], random = seededRandom(stage.seed);
  return {
    three, group, parts, random,
    put(to: THREE.Group, matter: Parameters<typeof createSolids>[1], ...spots: Put[]) {
      const k = to.scale.x, small = k === 1 ? {} : {declare: `${matter.declare ?? ''} vec3 fine_(vec3 n, vec3 p, float h){ return bumped(n, p, h*${k.toFixed(4)}); } vec3 fine_(vec3 n, vec3 p, float h, vec3 to){ return bumped(n, p, h*${k.toFixed(4)}, to); }`, surface: matter.surface?.replace(/bumped\(/g, 'fine_(')};   // 缩小了的东西，表面的坑洼也跟着缩
      const part = createSolids(stage, {...matter, ...small, count: Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      to.add(part.mesh);
      parts.push(part);
      return part;
    },
    lathe: (points: [number, number][], smooth = 90) => new three.LatheGeometry(new three.SplineCurve(points.map(p => new three.Vector2(...p))).getPoints(smooth), 96),
    tube: (points: V3[], thick: number) => new three.TubeGeometry(new three.CatmullRomCurve3(points.map(p => new three.Vector3(...p))), 80, thick, 14),
    /** 一个角落自己的坐标：放大多少倍、摆在哪 */
    nest(at: V3, size: number) { const inner = new three.Group(); inner.position.set(...at); inner.scale.setScalar(size); group.add(inner); return inner; },
  };
}

// ---------------------------------------------------------------- 早：窗下灶台，铁锅里一个煎蛋。锅里的尺寸按蛋黄半径 1 写
function createKitchen(stage: Stage) {
  const {three, group, parts, random, put, lathe, nest} = corner(stage), egg = nest(EGG, YOLK), room = nest([0, HIGH, 0], 1);
  /** 一圈一圈往外铺的面：u 是从里到外 0 到 1，a 是转了多少弧度。顶点上带着 u，surface 里读 vRim */
  const spread = (rings: number, spokes: number, at: (u: number, a: number) => V3) => {
    const [position, rim, index]: number[][] = [[...at(0, 0)], [0], []];
    for (let r = 1; r <= rings; r += 1) {
      for (let s = 0; s < spokes; s += 1) {
        position.push(...at(r / rings, (s / spokes) * Math.PI * 2));
        rim.push(r / rings);
        const [here, next] = [1 + (r - 1) * spokes + s, 1 + (r - 1) * spokes + ((s + 1) % spokes)];
        if (r === 1) index.push(0, next, here);
        if (r < rings) index.push(here, next, here + spokes, next, next + spokes, here + spokes);
      }
    }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
    geometry.setAttribute('aRim', new three.Float32BufferAttribute(rim, 1));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  };


  const PAN: V3 = [1.1, 0, 0.7];
  put(egg, {
    geometry: lathe([[0, 0], [2, 0], [4.6, 0], [5.3, 0.05], [5.75, 0.4], [6.1, 1.1], [6.25, 1.25], [6.42, 1.2], [6.35, 1], [5.95, 0.2], [5.3, -0.24], [3, -0.3], [0, -0.3]], 220), color: hex('#17181a'), roughness: 0.46, metal: 0.25,
    surface: /* glsl */ `{
      vec4 oil = noiseOn(vLocal*.16, vec3(0., 1., 0.)), grit = noiseOn(vLocal*1.7, n); float wet = smoothstep(.4, .6, oil.r);
      albedo *= .8 + .4*grit.b; rough = mix(.5, .2, wet); n = bumped(n, vLocal*1.7, mix(.009, .002, wet));
    }`,
  }, [PAN]);
  const edge = (a: number) => 2.75 + 0.42 * Math.sin(2 * a + 0.6) + 0.26 * Math.sin(3 * a + 2) + 0.15 * Math.sin(5 * a + 1) + 0.07 * Math.sin(9 * a + 4) + 0.045 * Math.sin(17 * a) + 0.025 * Math.sin(31 * a + 1);
  const heap = (x: number, z: number) => {
    const r = Math.hypot(x, z), u = Math.min(1, r / edge(Math.atan2(z, x)));
    return 0.02 + 0.2 * (1 - u ** 7) ** 0.5 + 0.2 * Math.exp(-((r / 1.25) ** 4)) + 0.035 * (1 - u ** 4) * Math.sin(x * 2.3 + 1) * Math.sin(z * 2.9) + 0.05 * Math.exp(-(((u - 0.9) / 0.06) ** 2)) * (0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 23 + 3 * Math.sin(x * 3)));
  };
  put(egg, {
    geometry: spread(110, 360, (u, a) => { const r = u ** 0.8 * edge(a), [x, z] = [Math.cos(a) * r, Math.sin(a) * r]; return [x, heap(x, z), z]; }), thin: true, color: hex('#e2dccb'), roughness: 0.3,
    surface: /* glsl */ `{
      vec4 blot = noiseOn(vLocal*.55, vec3(0., 1., 0.)), fine = noiseOn(vLocal*2.4, vec3(0., 1., 0.)); float rim = vRim + (blot.r - .5)*.1 + (fine.g - .5)*.05;
      albedo *= mix(1., .8, smoothstep(.35, .8, rim)*blot.a);                                           // 薄的地方透出底下的黑锅
      albedo = mix(albedo, vec3(.62, .3, .075), smoothstep(.87, .95, rim)*.85); albedo = mix(albedo, vec3(.13, .042, .012), smoothstep(.955, 1.01, rim));   // 焦边
      rough = mix(.24, .55, smoothstep(.8, .95, rim)); n = bumped(bumped(n, vLocal*.55, .035), vLocal*2.4, mix(.0008, .04, smoothstep(.78, .95, rim)));
    }`,
  }, [[0, 0, 0]]);
  put(egg, {
    geometry: new three.SphereGeometry(1, 128, 80).scale(1, 0.72, 1), color: hex('#ee7403'), roughness: 0.15,
    surface: /* glsl */ `{ float up = vLocal.y/.72; albedo = mix(albedo*vec3(1., .72, .5), albedo*vec3(1.05, 1.12, 1.1), smoothstep(.1, .95, up)); albedo *= .93 + .14*ownNoise(.8).r; n = ownBump(n, .4, .006); rough += .05*ownNoise(1.6).g; }`,
  }, [[0, 0.35, 0]]);
  const around = (from: number, to: number): [number, number] => { const [a, r] = [random() * 6.283, mix(from, to, random())]; return [Math.cos(a) * r, Math.sin(a) * r]; };
  const onEgg = (x: number, z: number) => { const r = Math.hypot(x, z); return r < 0.98 ? Math.max(heap(x, z), 0.35 + 0.72 * Math.sqrt(1 - r * r)) : r < edge(Math.atan2(z, x)) ? heap(x, z) : 0; };
  put(egg, {geometry: new three.DodecahedronGeometry(1), color: hex('#1d130c'), roughness: 0.8}, ...Array.from({length: 120}, (_, i): Put => {
    const [x, z] = around(0.1, i < 90 ? 2.7 : 4.6), size = 0.018 + 0.034 * random() ** 2;
    return [[x, onEgg(x, z) + size * 0.4, z], [size, size * 0.7, size * 1.3], [random() * 3, random() * 3, 0]];
  }));
  put(egg, {geometry: lathe([[0.075, -0.045], [0.1, -0.045], [0.1, 0.045], [0.075, 0.045], [0.075, -0.045]], 40), thin: true, color: hex('#4f8f1c'), roughness: 0.4, surface: 'albedo = mix(albedo*1.7, albedo, smoothstep(.07, .1, length(vLocal.xz)));'}, ...Array.from({length: 46}, (_, i): Put => {
    const [x, z] = around(1.15, i < 34 ? 2.6 : 4.4);
    return [[x, onEgg(x, z) + 0.06, z], [1, 1 + random(), 0.7 + 0.5 * random()], [random() * 0.9 - 0.45, 0, random() * 0.9 - 0.45]];
  }));
  put(egg, {geometry: new three.SphereGeometry(1, 24, 14), color: hex('#6b4a1e'), roughness: 0.09, surface: 'albedo *= .25 + 1.6*pow(1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.), 2.);'}, ...Array.from({length: 150}, (): Put => {
    const a = random() * 6.283, r = edge(a) + 0.02 + 0.35 * random() ** 3, size = 0.02 + 0.065 * random() ** 2;
    return [[Math.cos(a) * r, 0, Math.sin(a) * r], [size, size * 0.6, size]];
  }));


  put(egg, {geometry: new three.BoxGeometry(1.5, 0.5, 11), ...wood({color: hex('#3a1f12'), scale: 0.5, along: 'z'})}, [[9.4, 1.4, 6.6], [1, 1, 1], [0.05, 0.95, 0]]);
  // 灶台、窗台上的罐子、对面墙上的架子
  put(room, {geometry: new three.BoxGeometry(2.6, 0.06, 0.95), ...wood({color: hex('#7d4f2c'), scale: 1.6})}, [[0, 0.857, 0.62]]);
  put(room, {geometry: new three.BoxGeometry(2.5, 0.8, 0.85), ...wood({color: hex('#5d3a22'), scale: 1.2, along: 'y'})}, [[0, 0.42, 0.64]]);
  put(room, {geometry: new three.BoxGeometry(7, 3.4, 0.1), ...clay({color: hex('#c9a878'), scale: 0.4})}, [[0, 1.6, 3]]);
  put(room, {geometry: new three.BoxGeometry(7, 0.1, 3.2), ...wood({color: hex('#4d2f1c'), scale: 0.6})}, [[0, -0.05, 1.6]], [[0, 2.95, 1.6]]);
  put(room, {geometry: new three.BoxGeometry(2.6, 0.05, 0.28), ...wood({color: hex('#5d3a22'), scale: 1})}, [[-0.3, 1.45, 2.8]], [[-0.3, 1.95, 2.8]]);
  const jar = lathe([[0, 0], [0.07, 0], [0.09, 0.03], [0.095, 0.12], [0.07, 0.19], [0.06, 0.2], [0.065, 0.225], [0, 0.23]]);
  put(room, {geometry: jar, ...lacquer({color: [1, 1, 1], scale: 2}), pick: () => [random(), 0, 0, 0], surface: `${lacquer({scale: 6}).surface} albedo *= mix(vec3(.1, .26, .3), vec3(.62, .3, .1), step(.5, vPick.x))*(.6 + vPick.x);`},
    ...Array.from({length: 14}, (_, i): Put => [[-1.4 + (i % 7) * 0.36, i < 7 ? 1.475 : 1.975, 2.8], [1, 0.8 + 0.5 * random(), 1]]), [[-0.52, 0.887, 0.32], [0.8, 0.8, 0.8]], [[-0.68, 0.887, 0.42], [0.65, 0.6, 0.65]]);
  return {group, parts, update() {}};
}

// ---------------------------------------------------------------- 午：窗外的橘树。这一枝按橘子半径 1 写，x 往右、y 往上、z 迎着镜头
function createTree(stage: Stage) {
  const {three, group, parts, random, put, tube, nest} = corner(stage), grove = nest(FRUIT, ORANGE);
  grove.rotation.set(10 * RAD, -12 * RAD, 0, 'YXZ');
  /** 一圈一圈往外铺的面：u 是从里到外 0 到 1，a 是转了多少弧度。顶点上带着 u，surface 里读 vRim */
  const spread = (rings: number, spokes: number, at: (u: number, a: number) => V3) => {
    const [position, rim, index]: number[][] = [[...at(0, 0)], [0], []];
    for (let r = 1; r <= rings; r += 1) {
      for (let s = 0; s < spokes; s += 1) {
        position.push(...at(r / rings, (s / spokes) * Math.PI * 2));
        rim.push(r / rings);
        const [here, next] = [1 + (r - 1) * spokes + s, 1 + (r - 1) * spokes + ((s + 1) % spokes)];
        if (r === 1) index.push(0, next, here);
        if (r < rings) index.push(here, next, here + spokes, next, next + spokes, here + spokes);
      }
    }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
    geometry.setAttribute('aRim', new three.Float32BufferAttribute(rim, 1));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  };

  const round = new three.SphereGeometry(1, 160, 110);
  const skin = round.getAttribute('position');
  for (let i = 0; i < skin.count; i += 1) {
    const [x, y, z] = [skin.getX(i), skin.getY(i), skin.getZ(i)];
    const off = Math.acos(Math.max(-1, Math.min(1, y))), k = 1 - 0.11 * Math.exp(-((off / 0.2) ** 2)) - 0.012 * Math.cos(Math.atan2(z, x) * 5) * Math.exp(-((off / 0.6) ** 2)) + 0.008 * Math.sin(x * 3 + z * 2);
    skin.setXYZ(i, x * k, y * k * 0.97, z * k);
  }
  round.computeVertexNormals();
  const peel = {color: hex('#ea6504'), roughness: 0.34, surface: /* glsl */ `{
    vec4 wide = ownNoise(.5), pore = ownNoise(4.6); albedo = mix(albedo, vec3(.62, .4, .02), smoothstep(.62, 1., vLocal.y)*.55*(.5 + wide.r)); albedo *= .82 + .34*wide.g;
    albedo *= 1. - .22*smoothstep(.55, .75, pore.g); n = ownBump(n, 4.6, .0045); rough += .12*(pore.r - .5);
  }`};
  put(grove, {geometry: round, ...peel}, [[0, 0, 0], [1, 1, 1], [0.12, 0.6, -0.1]]);
  put(grove, {geometry: new three.SphereGeometry(1, 48, 32), ...peel}, [[-4.7, 0.9, -2.6], [0.92, 0.92, 0.92]], [[3.9, -1.9, -4.4], [0.95, 0.95, 0.95]], [[-3.6, -2.6, -7]], [[-8, -1, -9]], [[1.8, 3.9, -8]], ...Array.from({length: 26}, (): Put => [[-34 + 34 * random(), 4 + 17 * random(), -4 - 18 * random()]]));
  put(grove, {geometry: spread(14, 90, (u, a) => { const r = u * (0.13 + 0.09 * Math.cos(a * 5)); return [Math.cos(a) * r, 0.89 + 0.03 * (1 - u) + 0.24 * r * r, Math.sin(a) * r]; }), thin: true, color: hex('#5c7a24'), roughness: 0.7}, [[0, 0, 0], [1, 1, 1], [0.12, 0, -0.1]]);
  const bark = {color: hex('#6d5a35'), roughness: 0.85, surface: '{ vec4 g = ownNoise(1.6); albedo *= .45 + .9*g.r; n = ownBump(n, 1.6, .03); }'};
  for (const geometry of [
    tube([[0.09, 0.86, 0], [0.12, 1.2, -0.05], [0.02, 1.62, -0.25], [-0.25, 2, -0.45]], 0.05), tube([[-20, 3, -9], [-9, 2.6, -3], [-4, 2.1, -1], [-1.6, 2.12, -0.6], [-0.2, 2, -0.45], [2.2, 2.35, -0.7], [4.4, 2, -1.4]], 0.16),
    tube([[-1.6, 2.12, -0.6], [-2.3, 1.3, -0.4], [-2.8, 0.1, -0.7], [-2.9, -1.4, -1.1]], 0.055), tube([[-24, -44, -10], [-22, -20, -9], [-20, 3, -9], [-17, 14, -10], [-10, 22, -12]], 1.5),
  ]) put(grove, {geometry, ...bark}, [[0, 0, 0]]);
  // 叶子：从叶柄往 +x 长，中间一条脉，两边往上翘，叶尖往下垂
  const blade = new three.PlaneGeometry(1, 1, 28, 14);
  const cells = blade.getAttribute('position');
  for (let i = 0; i < cells.count; i += 1) {
    const u = cells.getX(i) + 0.5, side = cells.getY(i) * 2, wide = 0.27 * Math.sin(Math.PI * u ** 0.85) ** 0.8;
    cells.setXYZ(i, u, side * wide, 0.09 * Math.abs(side) ** 1.3 * wide * 4 - 0.22 * u * u + 0.012 * Math.sin(u * 26) * Math.abs(side));
  }
  blade.computeVertexNormals();
  const leaf = {
    geometry: blade, thin: true, color: hex('#2c5f14'), through: [0.3, 0.55, 0.04] as V3, roughness: 0.3,
    surface: /* glsl */ `{
      float across = abs(vLocal.y), rib = 1. - smoothstep(.004, .011, across), vein = 1. - smoothstep(.05, .16, abs(fract(vLocal.x*9. - across*7.) - .5)); vec4 g = ownNoise(1.4);
      albedo *= (.7 + .7*vPick.x)*(.75 + .5*g.r); albedo = mix(albedo, vec3(.3, .42, .1), rib*.7 + vein*.12); through *= (.6 + .6*g.g)*(1. - .4*vein); n = ownBump(n, 1.4, .012);
    }`,
  };
  // 橘子周围留空：前面的一圈绕着它长；再往左往上是整棵树冠，右边空着，镜头从那儿过去
  const near: Put[] = [];
  for (let i = 0; near.length < 66 && i < 900; i += 1) {
    const a = random() * 6.283, out = 1.75 + 3.6 * random(), long = 1.35 + 0.9 * random(), at: V3 = [Math.cos(a) * out * 1.25, Math.sin(a) * out * 0.85 + 0.3, -0.5 - 1.9 * random()];
    const lean = -0.75 + (random() - 0.5) * 1.1, way = at[0] > 0 ? lean : Math.PI - lean, tip: V3 = [at[0] + Math.cos(way) * long, at[1] + Math.sin(way) * long, 0];
    if (Math.hypot(at[0], at[1]) < 1.5 || Math.hypot(tip[0], tip[1]) < 1.45) continue;
    near.push([at, [long, long, long], [(random() - 0.5) * 1.3, (random() - 0.5) * 1.1, way]]);
  }
  for (const [x, y, way, long] of [[-0.1, 1.95, -0.35, 1.7], [-0.35, 2, 3.7, 1.8], [-0.1, 1.9, 2.75, 1.5], [0.05, 1.7, 0.35, 1.4]] as const) near.push([[x, y, -0.35], [long, long, long], [0.5, -0.25, way]]);
  const leaves = put(grove, leaf, ...near);
  put(grove, leaf, ...Array.from({length: 900}, (_, i): Put => {
    const size = 1.6 + 1.2 * random(), [a, b, c] = [random() * 6.283, Math.acos(2 * random() - 1), 0.55 + 0.45 * random() ** 0.5];
    const at: V3 = i < 90 ? [(random() - 0.6) * 14, (random() - 0.55) * 9, -4 - 6 * random()] : [-17 + 19 * c * Math.sin(b) * Math.cos(a), 13 + 11 * c * Math.cos(b), -13 + 13 * c * Math.sin(b) * Math.sin(a)];
    return [at, [size, size, size], [(random() - 0.5) * 2, (random() - 0.5) * 2, random() * 6.283]];
  }));
  return {
    group, parts,
    update(t: number) {
      near.forEach(([at, size, turn], i) => leaves.place(i, at, size, [turn![0] + 0.05 * Math.sin(t * 2.3 + i), turn![1], turn![2] + 0.035 * Math.sin(t * 1.9 + at[0])]));
      leaves.commit();
    },
  };
}

// ---------------------------------------------------------------- 屋外：墙、窗、檐，院子，海岬
function createYard(stage: Stage) {
  const {three, group, parts, random, put, lathe, nest} = corner(stage), home = nest([0, HIGH, 0], 1);
  const lime = clay({color: hex('#e4d8c0'), scale: 0.5}), blue = wood({color: hex('#2f6f86'), scale: 2, along: 'y'}), beam = wood({color: hex('#6b452a'), scale: 1, along: 'x'});
  // 墙上留一个窗洞：左右上下四块
  put(home, {geometry: new three.BoxGeometry(1, 1, 1), ...lime, surface: `${lime.surface} albedo *= mix(.72, 1., smoothstep(-.2, .5, vWorld.y - ${HIGH}.)); albedo = mix(albedo, vec3(.42, .3, .2), smoothstep(.6, .72, noiseOn(vWorld*.6, n).g)*.35);`},
    [[-2.9, 1.4, 0], [4.2, 3, 0.26]], [[2.9, 1.4, 0], [4.2, 3, 0.26]], [[0, 0.4, 0], [1.6, 0.96, 0.26]], [[0, 2.52, 0], [1.6, 0.76, 0.26]], [[4.9, 1.4, 1.6], [0.26, 3, 3.4]], [[-4.9, 1.4, 1.6], [0.26, 3, 3.4]]);
  put(home, {geometry: new three.BoxGeometry(1, 1, 1), ...blue}, [[-0.8, 1.5, -0.06], [0.07, 1.32, 0.3]], [[0.8, 1.5, -0.06], [0.07, 1.32, 0.3]], [[0, 2.14, -0.06], [1.67, 0.07, 0.3]], [[0, 0.88, -0.1], [1.8, 0.05, 0.38]]);
  // 两扇窗板，推开贴在墙上
  put(home, {geometry: new three.BoxGeometry(0.72, 1.2, 0.045), ...blue, surface: `${blue.surface} if (abs(vLocal.x) < .3 && abs(vLocal.y) < .52) { float s = fract(vLocal.y*17.); albedo *= .45 + .7*s; n = normalize(n + vec3(0., .5 - s, 0.)*.8); }`}, [[-1.24, 1.5, -0.2], [1, 1, 1], [0, 0.18, 0]], [[1.24, 1.5, -0.2], [1, 1, 1], [0, -0.18, 0]]);
  // 屋檐：椽子、望板、一排瓦
  put(home, {geometry: new three.BoxGeometry(0.09, 0.1, 1.5), ...beam}, ...Array.from({length: 21}, (_, i): Put => [[(i - 10) * 0.5, 2.78, -0.62], [1, 1, 1], [0.16, 0, 0]]));
  put(home, {geometry: new three.BoxGeometry(10.6, 0.04, 1.6), ...beam}, [[0, 2.85, -0.62], [1, 1, 1], [0.16, 0, 0]]);
  put(home, {geometry: new three.CylinderGeometry(0.085, 0.085, 1.7, 20, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), thin: true, ...clay({color: hex('#b3532f'), scale: 2})}, ...Array.from({length: 62}, (_, i): Put => [[(i - 30.5) * 0.172, 2.89, -0.65], [1, 1, 1], [0.16, 0, 0]]));
  // 墙根的花盆，墙上爬着的三角梅
  const pot = lathe([[0, 0], [0.13, 0], [0.18, 0.27], [0.2, 0.27], [0.2, 0.32], [0.17, 0.32], [0.16, 0.26], [0, 0.26]]);
  put(home, {geometry: pot, ...clay({scale: 3})}, [[-0.55, 0.02, -0.5]], [[0.45, 0.02, -0.48], [0.8, 0.8, 0.8]], [[2.3, 0.02, -0.55], [1.3, 1.3, 1.3]], [[1.9, 0.02, -0.75], [0.7, 0.8, 0.7]]);
  const petal = new three.PlaneGeometry(1, 1, 4, 4), corners = petal.getAttribute('position');
  for (let i = 0; i < corners.count; i += 1) { const [x, y] = [corners.getX(i), corners.getY(i)]; corners.setXYZ(i, x * (1 - 1.1 * Math.abs(y)) * 1.1, y, 0.5 * (x * x + y * y)); }
  petal.computeVertexNormals();
  const vine = (many: number, size: number): Put[] => Array.from({length: many}, () => { const u = random(), x = 2.2 + 2.3 * u + 0.35 * (random() - 0.5), y = 0.4 + 2.3 * ease(0, 0.5, u) * (0.75 + 0.25 * random()) + 0.45 * (random() - 0.5), k = size * (0.7 + 0.6 * random()); return [[x, y, -0.2 - 0.2 * random()], [k, k, k], [random() * 2 - 1, random() * 2 - 1, random() * 6.3]]; });
  put(home, {geometry: petal, thin: true, color: hex('#3a6a22'), through: [0.2, 0.4, 0.05], roughness: 0.5}, ...vine(520, 0.09));
  put(home, {geometry: petal, thin: true, color: hex('#c2186a'), through: [0.8, 0.06, 0.3], roughness: 0.6}, ...vine(620, 0.065));
  // 海岬：屋前一片石板，往外是草坡，再往外掉进海里
  const land = new three.PlaneGeometry(44, 44, 220, 220).rotateX(-Math.PI / 2), at = land.getAttribute('position');
  const height = (x: number, z: number) => { const r = Math.hypot(x * 0.9, z < 0 ? z * 1.15 : z * 0.4) + 1.1 * Math.sin(Math.atan2(z, x) * 5) + 0.5 * Math.sin(Math.atan2(z, x) * 11 + 1); return HIGH - 0.02 - 0.25 * ease(3, 8, r) - 7.6 * ease(8.4, 11.5, r) + 0.12 * Math.sin(x * 1.3) * Math.sin(z * 1.7) * ease(4, 6, r); };
  for (let i = 0; i < at.count; i += 1) at.setY(i, height(at.getX(i), at.getZ(i)));
  land.computeVertexNormals();
  const slab = stone({color: hex('#7d6f5c'), scale: 0.5});
  put(group, {geometry: land, ...slab, surface: `${slab.surface}{
    vec4 g = noiseOn(vWorld*.5, n), s = noiseOn(vWorld*2.1, n); vec2 q = vWorld.xz*1.5; q.x += .5*mod(floor(q.y), 2.);
    float yard = smoothstep(3.4, 2.7, length(vWorld.xz*vec2(.6, 1.) + vec2(0., .6)) + (g.r - .5)*1.4), grass = (1. - yard)*smoothstep(.62, .8, n.y);
    albedo *= 1. - .55*yard*max(stripe(q.x, .05), stripe(q.y, .05)); albedo = mix(albedo, mix(vec3(.05, .085, .018), vec3(.17, .17, .045), g.g)*(.6 + .8*s.g), grass); rough = mix(rough, .95, grass); n = bumped(n, vWorld*2.1, .05*grass + .02);
  }`}, [[0, 0, 0]]);
  const blade = new three.ConeGeometry(0.012, 1, 4, 5).translate(0, 0.5, 0), tips = blade.getAttribute('position');
  for (let i = 0; i < tips.count; i += 1) tips.setX(i, tips.getX(i) + 0.3 * tips.getY(i) ** 2);
  const GRASS: Put[] = [];
  while (GRASS.length < 5200) { const [x, z] = [-4 + 13 * random(), -9 + 9 * random()]; if (Math.hypot(x * 0.6, z + 0.6) < 3 || height(x, z) < HIGH - 1.5) continue; const tall = 0.12 + 0.26 * random() ** 2; GRASS.push([[x, height(x, z) - 0.02, z], [1, tall, 1], [0.3 * random(), 6.3 * random(), 0]]); }
  put(group, {geometry: blade, color: hex('#6f7a2c'), roughness: 0.8, surface: 'albedo *= (.45 + .9*vLocal.y)*(.6 + .8*vPick.x); glow = albedo*uSunColor*.16*vLocal.y;'}, ...GRASS);
  const rock = new three.IcosahedronGeometry(1, 12), bits = rock.getAttribute('position');
  for (let i = 0; i < bits.count; i += 1) { const [x, y, z] = [bits.getX(i), bits.getY(i), bits.getZ(i)], k = 1 - 0.22 * Math.abs(Math.sin(x * 3.1 + y * 2)) - 0.16 * Math.abs(Math.sin(z * 4.3 - y * 3 + 1)) - 0.05 * Math.sin(x * 11 + z * 9); bits.setXYZ(i, x * k, y * k, z * k); }
  rock.computeVertexNormals();
  put(group, {geometry: rock, ...stone({color: hex('#6d645a'), scale: 1})}, ...Array.from({length: 26}, (): Put => { const b = (random() - 0.5) * 3, r = 10.4 + 2 * random(), k = 0.4 + 0.9 * random(), [x, z] = [Math.sin(b) * r, -Math.cos(b) * r * 0.87]; return [[x, height(x, z), z], [k, k * 0.7, k * 0.8], [random() * 3, random() * 3, 0]]; }));
  return {group, parts, update() {}};
}

// ---------------------------------------------------------------- 傍晚：海上的落日，一条小船从前面过；天黑以后远处几点渔火
function createEvening(stage: Stage) {
  const {three, group, parts, put} = corner(stage), size = SUNSET.size, boat = new three.Group();
  group.add(boat);
  const ball = put(group, {geometry: new three.SphereGeometry(1, 96, 64), color: [0, 0, 0], roughness: 1, surface: /* glsl */ `{
    if (vWorld.y < cameraPosition.y) discard;   // 比海平线低的那一截落到海里去了
    float y = vLocal.y; vec3 c = uSunColor/max(uSunColor.r, .001); glow = mix(c*c*vec3(2., 1.9, 1.), c*vec3(2.9, 2.6, 1.), smoothstep(-1., .6, y));
    float cloud = noiseOn(vec3(vWorld.z*.002 + uTime*.004, y*1.7, 0.), vec3(0., 0., 1.)).g; glow *= 1. - .4*smoothstep(.42, .72, cloud)*smoothstep(.3, -.5, y);   // 几缕薄云横在前面
  }`}, [ROUND[2]!.at, [size, size, size]]);
  const ink = {color: [0.012, 0.01, 0.012] as V3, roughness: 0.8};
  put(boat, {geometry: new three.SphereGeometry(1, 40, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.15, 1.15, 4.6), thin: true, ...ink}, [[0, 0.75, 0]]);
  put(boat, {geometry: new three.CylinderGeometry(0.07, 0.1, 8.6, 12), ...ink}, [[0, 4.9, -0.7]], [[0, 1.55, 1.1], [0.8, 0.42, 0.8], [1.45, 0, 0]]);
  const sail = new three.BufferGeometry();
  sail.setAttribute('position', new three.Float32BufferAttribute([0, 0, 0, 0, 7.3, 0, 0, 0, 4.2], 3));
  sail.computeVertexNormals();
  put(boat, {geometry: sail, thin: true, ...ink, through: [0.05, 0.012, 0.004]}, [[0, 1.7, -0.6]]);
  put(boat, {geometry: new three.CapsuleGeometry(0.24, 0.75, 6, 16), ...ink}, [[0, 1.5, 3]]);
  const FIRES = [[88, 420], [95, 300], [99, 520], [108, 260], [113, 460], [121, 380], [126, 240]] as const, fires = put(group, {geometry: new three.SphereGeometry(1, 20, 14), color: [0, 0, 0], surface: 'glow = vec3(5., 2.5, .8);'}, ...FIRES.map((): Put => [[0, 0, 0], [0, 0, 0]]));
  const [ahead, right] = [facing(SUNSET.yaw, 0), facing(SUNSET.yaw + 90, 0)];
  return {
    group, parts,
    sink(at: V3, seen: boolean) { ball.mesh.visible = boat.visible = seen; ball.place(0, at, [size, size, size]); ball.commit(); },
    update(t: number, night: number, swell: Swell) {
      const on = ease(0, 0.4, night) * 0.8;   // 天一黑，海上的渔火一点点亮起来
      FIRES.forEach(([yaw, far], i) => { const [x, , z] = add(SHORE, scale(facing(yaw, 0), far)), k = far * 0.0042 * on; fires.place(i, [x, 3 + 0.4 * Math.sin(t * 1.4 + i * 2), z], [k, k, k]); });
      fires.commit();
      const {at, turn} = swell.ride(s => { const side = -34 + (s - 6.4) * 14; return [SHORE[0] + ahead[0] * 330 + right[0] * side, SHORE[2] + ahead[2] * 330 + right[2] * side]; }, 9, t);
      boat.position.set(...at);
      boat.rotation.set(...turn);
    },
  };
}

// ---------------------------------------------------------------- 夜：檐下的灯笼。按灯笼半径 1 写
function createLantern(stage: Stage) {
  const {three, group, parts, put, lathe, nest} = corner(stage), lane = nest(LANTERN, SILK), lit = {uLit: {value: 0}};
  const globe = new three.SphereGeometry(1, 240, 90, 0, Math.PI * 2, 0.42, Math.PI - 0.84);
  const silk = globe.getAttribute('position');
  const RIBS = 22;
  for (let i = 0; i < silk.count; i += 1) {
    const [x, y, z] = [silk.getX(i), silk.getY(i), silk.getZ(i)], k = 1 - 0.035 * (1 - Math.abs(Math.cos((Math.atan2(z, x) * RIBS) / 2)) ** 0.7);
    silk.setXYZ(i, x * k, y * 0.93, z * k);
  }
  globe.computeVertexNormals();
  put(lane, {
    geometry: globe, thin: true, color: hex('#8c1c08'), roughness: 0.6, uniforms: lit, declare: 'uniform float uLit;',
    surface: /* glsl */ `{
      vec3 view = normalize(cameraPosition - vWorld); float face = abs(dot(n, view)), a = atan(vLocal.z, vLocal.x)*${RIBS}./2.;
      float rib = smoothstep(.1, .02, abs(cos(a))*.5), weave = .9 + .2*ownNoise(6.).b, core = exp(-pow(vLocal.y + .12, 2.)*2.2);
      glow = mix(vec3(.62, .05, .008), vec3(2.3, .56, .07), pow(face, 1.7)*(.4 + .6*core))*weave*(1. - .5*rib)*uLit;
    }`,
  }, [[0, 0, 0]]);
  put(lane, {geometry: lathe([[0, -0.1], [0.4, -0.1], [0.45, -0.06], [0.45, 0.06], [0.38, 0.1], [0, 0.1]], 60), ...brushed({color: hex('#c99432'), scale: 0.8})}, [[0, 0.93, 0]], [[0, -0.93, 0]]);
  put(lane, {geometry: new three.CylinderGeometry(0.03, 0.03, 1, 10), color: hex('#5a140c'), roughness: 0.9}, [[0, 2.6, 0], [1, 3.3, 1]], [[0, -1.2, 0], [1, 0.4, 1]]);
  put(lane, {geometry: new three.SphereGeometry(0.1, 24, 16), ...lacquer({color: hex('#d8a03a')})}, [[0, -1.42, 0]]);
  put(lane, {geometry: lathe([[0.03, 0], [0.09, -0.06], [0.1, -0.2], [0.13, -0.7], [0.17, -1.25], [0, -1.25]], 60), color: hex('#b3200e'), roughness: 0.9, surface: '{ float a = atan(vLocal.z, vLocal.x); albedo *= .35 + .9*abs(sin(a*17. + sin(vLocal.y*5.)*.6)); }'}, [[0, -1.5, 0]]);
  return {group, parts, update(t: number, night: number) { lit.uLit.value = night; lane.rotation.set(0.02 * Math.sin(t * 1.3), 0.1 * Math.sin(t * 0.5), 0.025 * Math.sin(t * 1.1)); }};
}
