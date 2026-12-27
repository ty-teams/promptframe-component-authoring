/**
 * 接同一个位置：早上锅里的蛋黄，中午枝头的橘子，傍晚海上的太阳，夜里檐下的灯笼。直接切三次，圆一直在原地。
 *
 * 什么题目用它：同一样东西的几个时候，一件事和它像的另一件事，一天、一年、一辈子。切得干脆，不用等转场。
 * 接缝在哪：base 是一台想象中的机位，对着半径 1 的圆，从头到尾只有一次慢慢的推近。四个镜头都用 matchTo 从它算出来，
 *   所以圆的位置一样、大小接着长，切的时候那一下推近没有断。颜色也留了一样：都是橙的，从黄一路走到红。
 * 换成别的：换 SPOTS 里的四样东西。角度各写各的，在 VIEWS；别的都可以不一样，圆的那一样要最亮、周围要干净。
 *   太阳在一公里外，推不动，所以那一镜改成慢慢变焦（fov），看着和推近一样。
 *   手、脸、门、盘子、车轮都能这样接；不是圆的，at 和 size 取它最显眼的那一段。
 */
import type * as THREE from 'three';
import {cinema, studio} from '../../stage/cinema';
import {matchTo, type Spot} from '../../stage/joins';
import {add, hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createSea, createSwell} from '../../stage/sea';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {brick, brushed, lacquer, wood} from '../../stage/surfaces';
import {hourLight, sunAt, type Timeline} from '../../stage/timeline';
import type {CameraPose, Light, Path, World} from '../../stage/types';

const RAD = Math.PI / 180;
/** 圆的中心和半径：蛋黄、橘子、太阳、灯笼 */
const SPOTS: Spot[] = [{at: [0, 0.35, 0], size: 1}, {at: [0, 0, 0], size: 1}, {at: [0, 47, -900], size: 46}, {at: [0, 0, 0], size: 1}];
/** 从哪边看。s 是这一镜走了几秒，都在很慢地绕，前后才有远近 */
const VIEWS = [
  (s: number) => ({yaw: 14 + s * 4, pitch: -68}),
  (s: number) => ({yaw: -25 + s * 4, pitch: 20}),
  () => ({yaw: 0, pitch: 2.3}),
  (s: number) => ({yaw: 24 - s * 4, pitch: 7}),
];
const LIGHTS: Light[] = [
  {sun: sunAt(27, -62), sunColor: [2.1, 1.62, 1.08], zenith: [0.07, 0.1, 0.15], horizon: [0.24, 0.24, 0.25], glow: [0.1, 0.08, 0.05], fog: 0},
  {...hourLight(11, 78), sun: sunAt(46, 92), sunColor: [2.5, 2.2, 1.8]},
  {sun: sunAt(2.7, 0), sunColor: [1.5, 0.5, 0.13], zenith: [0.04, 0.05, 0.12], horizon: [0.36, 0.15, 0.1], glow: [0.42, 0.13, 0.035], fog: 0},
  {sun: sunAt(40, -150), sunColor: [0.07, 0.1, 0.18], zenith: [0.014, 0.022, 0.055], horizon: [0.04, 0.05, 0.1], glow: [0.02, 0.02, 0.03], fog: 0},
];
const air = {haze: 1 / 7000, veil: 0.7, disc: 0, stars: 0};

type Day = Path & {scene(t: number): number};
const createPath = (timeline: Timeline): Day => {
  const cuts = ['orange', 'sun', 'lantern'].map(beat => Math.round(timeline.when(beat, 0) * 30) / 30);
  const scene = (t: number) => cuts.filter(cut => t + 1e-4 >= cut).length;
  /** 圆在画面上有多大：半径占半个画面高的几成 */
  const big = (t: number) => mix(0.31, 0.52, t / timeline.total);
  const base = (t: number) => {
    const far = 1 / (big(t) * Math.tan(17 * RAD));
    return {eye: [0, -0.12, far] as V3, look: [0, -0.12, 0] as V3, fov: 34};
  };
  return {
    timeline, scene,
    cameraAt(t, seenFrom = t): CameraPose {
      const k = scene(seenFrom);
      const view = {...VIEWS[k]!(t - [0, ...cuts][k]!), ...(k === 2 ? {fov: (2 * Math.atan(SPOTS[2]!.size / (900 * big(t)))) / RAD} : {})};
      return {...matchTo(base(t), {at: [0, 0, 0], size: 1}, SPOTS[k]!, view), shot: k, ...(k === 2 ? {near: 1, far: 5000} : {near: 0.1, far: 300})};
    },
    lightAt: t => LIGHTS[scene(t)]!,
    lampsAt: t => (scene(t) === 3 ? [
      {at: [0.1, 0.1, -1.7], aim: [0, -0.4, -4], color: [1, 0.42, 0.13], power: 5, size: 1.4, beam: 175},     // 灯笼照亮后面的墙
      {at: [0, -1.25, 0.1], aim: [0, -4, 0], color: [1, 0.5, 0.18], power: 2.2, size: 0.5, beam: 150},        // 从底下的口子漏出来
    ] : []),
    subjectAt: t => SPOTS[scene(t)]!.at,
  };
};

export const world: World<Day> = {
  story: {
    title: '一天里的圆', description: '早上的蛋黄，中午的橘子，傍晚的太阳，夜里的灯笼。',
    beats: [{id: 'egg', seconds: 1.6, label: '早上，锅里的蛋黄'}, {id: 'orange', seconds: 1.4, label: '中午，枝头的橘子'}, {id: 'sun', seconds: 1.5, label: '傍晚，海上的太阳'}, {id: 'lantern', seconds: 1.9, label: '夜里，檐下的灯笼'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['egg', 0], kind: 'cabin'}, {from: ['orange', 0], kind: 'field'}, {from: ['lantern', 0], kind: 'cabin'}],
      layers: [{kind: 'rain', from: ['egg', 0], to: ['egg', 1], gain: 0.5}, {kind: 'wind', from: ['orange', 0], to: ['orange', 1], gain: 0.5}, {kind: 'waves', from: ['sun', 0], to: ['sun', 1], gain: 0.9}, {kind: 'air', from: ['lantern', 0], to: ['lantern', 1], gain: 0.5}],
      hits: [{kind: 'tine', at: ['egg', 0.03], gain: 0.5, note: 392}, {kind: 'tine', at: ['orange', 0], gain: 0.5, note: 440}, {kind: 'tine', at: ['sun', 0], gain: 0.5, note: 523.3}, {kind: 'tine', at: ['lantern', 0], gain: 0.6, note: 587.3}],
      sprinkles: [{kind: 'bubbles', from: ['egg', 0], to: ['egg', 1], perSecond: 14, gain: 0.3}],
      pads: [{from: ['egg', 0], to: ['orange', 1], notes: [98, 146.8, 246.9], gain: 0.5}, {from: ['sun', 0], to: ['lantern', 1], notes: [82.4, 123.5, 196, 293.7], gain: 0.6}],
    },
  },
  air, createPath,
  look: cinema<Day>({
    grade: {...studio, bloomFrom: 1.35, bloom: 0.26, contrast: 1.08, vignette: 0.28, saturation: 1.05}, air,
    extras: () => ({focus: (path, t) => {
      const {eye} = path.cameraAt(t), k = path.scene(t), {at, size} = SPOTS[k]!;
      return {distance: Math.hypot(eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]) - size * 0.6, blur: [0.35, 0.95, 0, 0.7][k]!};
    }}),
  }),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const sky = createSky(three, stage.noise, stage.air);
    const [egg, grove, bay, lane] = [new three.Group(), new three.Group(), new three.Group(), new three.Group()];
    const scenes = [egg, grove, bay, lane];
    const parts: Solids[] = [];
    type Put = [at: V3, size?: V3, turn?: V3];
    const put = (group: THREE.Group, matter: Parameters<typeof createSolids>[1], ...spots: Put[]) => {
      const part = createSolids(stage, {...matter, count: Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      group.add(part.mesh);
      parts.push(part);
      return part;
    };
    const lathe = (points: [number, number][], smooth = 90) => new three.LatheGeometry(new three.SplineCurve(points.map(p => new three.Vector2(...p))).getPoints(smooth), 144);
    const tube = (points: V3[], thick: number) => new three.TubeGeometry(new three.CatmullRomCurve3(points.map(p => new three.Vector3(...p))), 80, thick, 14);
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

    // ------------------------------------------------------------ 早：铁锅里一个煎蛋
    const table = put(egg, {geometry: new three.BoxGeometry(40, 0.6, 30), ...wood({color: hex('#7d4f2c'), scale: 0.16})}, [[0, -0.62, 0]]);
    const PAN: V3 = [1.1, 0, 0.7];
    const pan = put(egg, {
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
    const white = put(egg, {
      geometry: spread(110, 360, (u, a) => { const r = u ** 0.8 * edge(a), [x, z] = [Math.cos(a) * r, Math.sin(a) * r]; return [x, heap(x, z), z]; }), thin: true, color: hex('#e2dccb'), roughness: 0.3,
      surface: /* glsl */ `{
        vec4 blot = noiseOn(vLocal*.55, vec3(0., 1., 0.)), fine = noiseOn(vLocal*2.4, vec3(0., 1., 0.)); float rim = vRim + (blot.r - .5)*.1 + (fine.g - .5)*.05;
        albedo *= mix(1., .8, smoothstep(.35, .8, rim)*blot.a);                                           // 薄的地方透出底下的黑锅
        albedo = mix(albedo, vec3(.62, .3, .075), smoothstep(.87, .95, rim)*.85); albedo = mix(albedo, vec3(.13, .042, .012), smoothstep(.955, 1.01, rim));   // 焦边
        rough = mix(.24, .55, smoothstep(.8, .95, rim)); n = bumped(bumped(n, vLocal*.55, .035), vLocal*2.4, mix(.0008, .04, smoothstep(.78, .95, rim)));
      }`,
    }, [[0, 0, 0]]);
    const yolk = put(egg, {
      geometry: new three.SphereGeometry(1, 128, 80).scale(1, 0.72, 1), color: hex('#ee7403'), roughness: 0.15,
      surface: /* glsl */ `{ float up = vLocal.y/.72; albedo = mix(albedo*vec3(1., .72, .5), albedo*vec3(1.05, 1.12, 1.1), smoothstep(.1, .95, up)); albedo *= .93 + .14*ownNoise(.8).r; n = ownBump(n, .4, .006); rough += .05*ownNoise(1.6).g; }`,
    }, [SPOTS[0]!.at]);
    const around = (from: number, to: number): [number, number] => { const [a, r] = [random() * 6.283, mix(from, to, random())]; return [Math.cos(a) * r, Math.sin(a) * r]; };
    const onEgg = (x: number, z: number) => { const r = Math.hypot(x, z); return r < 0.98 ? Math.max(heap(x, z), 0.35 + 0.72 * Math.sqrt(1 - r * r)) : r < edge(Math.atan2(z, x)) ? heap(x, z) : 0; };
    const pepper = put(egg, {geometry: new three.DodecahedronGeometry(1), color: hex('#1d130c'), roughness: 0.8}, ...Array.from({length: 120}, (_, i): Put => {
      const [x, z] = around(0.1, i < 90 ? 2.7 : 4.6), size = 0.018 + 0.034 * random() ** 2;
      return [[x, onEgg(x, z) + size * 0.4, z], [size, size * 0.7, size * 1.3], [random() * 3, random() * 3, 0]];
    }));
    const chive = put(egg, {geometry: lathe([[0.075, -0.045], [0.1, -0.045], [0.1, 0.045], [0.075, 0.045], [0.075, -0.045]], 40), thin: true, color: hex('#4f8f1c'), roughness: 0.4, surface: 'albedo = mix(albedo*1.7, albedo, smoothstep(.07, .1, length(vLocal.xz)));'}, ...Array.from({length: 46}, (_, i): Put => {
      const [x, z] = around(1.15, i < 34 ? 2.6 : 4.4);
      return [[x, onEgg(x, z) + 0.06, z], [1, 1 + random(), 0.7 + 0.5 * random()], [random() * 0.9 - 0.45, 0, random() * 0.9 - 0.45]];
    }));
    const fizz = put(egg, {geometry: new three.SphereGeometry(1, 24, 14), color: hex('#6b4a1e'), roughness: 0.09, surface: 'albedo *= .25 + 1.6*pow(1. - max(dot(n, normalize(cameraPosition - vWorld)), 0.), 2.);'}, ...Array.from({length: 150}, (): Put => {
      const a = random() * 6.283, r = edge(a) + 0.02 + 0.35 * random() ** 3, size = 0.02 + 0.065 * random() ** 2;
      return [[Math.cos(a) * r, 0, Math.sin(a) * r], [size, size * 0.6, size]];
    }));

    // ------------------------------------------------------------ 午：枝头的橘子。这一组跟着镜头的朝向摆，x 往右、y 往上、z 迎着镜头
    grove.rotation.set(20 * RAD, 22 * RAD, 0, 'YXZ');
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
    const fruit = put(grove, {geometry: round, ...peel}, [SPOTS[1]!.at, [1, 1, 1], [0.12, 0.6, -0.1]]);
    const others = put(grove, {geometry: round, ...peel}, [[-4.7, 0.9, -2.6], [0.92, 0.92, 0.92]], [[3.9, -1.7, -3.4], [0.95, 0.95, 0.95]], [[5.6, 1.7, -6], [1, 1, 1]], [[-3.6, -2.6, -7], [1, 1, 1]], [[-8, -1, -9], [1, 1, 1]], [[1.8, 3.6, -8], [1, 1, 1]], [[8.6, -3, -11], [1, 1, 1]]);
    const calyx = put(grove, {geometry: spread(14, 90, (u, a) => { const r = u * (0.13 + 0.09 * Math.cos(a * 5)); return [Math.cos(a) * r, 0.89 + 0.03 * (1 - u) + 0.24 * r * r, Math.sin(a) * r]; }), thin: true, color: hex('#5c7a24'), roughness: 0.7}, [[0, 0, 0], [1, 1, 1], [0.12, 0, -0.1]]);
    const bark = {color: hex('#6d5a35'), roughness: 0.85, surface: '{ vec4 g = ownNoise(1.6); albedo *= .45 + .9*g.r; n = ownBump(n, 1.6, .03); }'};
    const branches = [
      tube([[0.09, 0.86, 0], [0.12, 1.2, -0.05], [0.02, 1.62, -0.25], [-0.25, 2, -0.45]], 0.05), tube([[-7.5, 1.2, -1.6], [-4, 2.1, -1], [-1.6, 2.12, -0.6], [-0.2, 2, -0.45], [2.2, 2.35, -0.7], [4.4, 2, -1.4], [8, 2.7, -2]], 0.13),
      tube([[-1.6, 2.12, -0.6], [-2.3, 1.3, -0.4], [-2.8, 0.1, -0.7], [-2.9, -1.4, -1.1]], 0.055), tube([[2.2, 2.35, -0.7], [2.9, 1.4, -0.6], [3.1, 0.2, -1], [3.6, -0.8, -1.5]], 0.055),
    ].map(geometry => put(grove, {geometry, ...bark}, [[0, 0, 0]]));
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
    // 橘子周围留空：前面的一圈绕着它长，后面的虚成一片
    const near: Put[] = [];
    for (let i = 0; near.length < 74 && i < 900; i += 1) {
      const a = random() * 6.283, out = 1.75 + 3.9 * random(), long = 1.35 + 0.9 * random(), at: V3 = [Math.cos(a) * out * 1.35, Math.sin(a) * out * 0.85 + 0.3, -0.5 - 1.9 * random()];
      const lean = -0.75 + (random() - 0.5) * 1.1, way = at[0] > 0 ? lean : Math.PI - lean, tip: V3 = [at[0] + Math.cos(way) * long, at[1] + Math.sin(way) * long, 0];
      if (Math.hypot(at[0], at[1]) < 1.5 || Math.hypot(tip[0], tip[1]) < 1.45) continue;
      near.push([at, [long, long, long], [(random() - 0.5) * 1.3, (random() - 0.5) * 1.1, way]]);
    }
    for (const [x, y, way, long] of [[-0.1, 1.95, -0.35, 1.7], [-0.35, 2, 3.7, 1.8], [-0.1, 1.9, 2.75, 1.5], [0.05, 1.7, 0.35, 1.4]] as const) near.push([[x, y, -0.35], [long, long, long], [0.5, -0.25, way]]);
    const leaves = put(grove, leaf, ...near);
    const back = put(grove, leaf, ...Array.from({length: 230}, (): Put => {
      const deep = 4 + 11 * random(), size = 1.8 + 1.4 * random();
      return [[(random() - 0.5) * (9 + deep * 1.7), (random() - 0.62) * (5 + deep * 0.9), -deep], [size, size, size], [(random() - 0.5) * 2, (random() - 0.5) * 2, random() * 6.283]];
    }));

    // ------------------------------------------------------------ 傍晚：太阳贴着海面，一条小船从前面过
    const swell = createSwell({height: 0.7, from: 65});
    const sea = createSea(stage, {swell});
    put(bay, {
      geometry: new three.SphereGeometry(1, 96, 64), color: [0, 0, 0], roughness: 1,
      surface: /* glsl */ `{
        float y = vLocal.y; glow = mix(vec3(1.9, .27, .015), vec3(2.9, .95, .1), smoothstep(-.9, .7, y));
        float cloud = noiseOn(vec3(vLocal.x*.10 + uTime*.004, y*1.1, 0.), vec3(0., 0., 1.)).r; glow *= 1. - .55*smoothstep(.5, .62, cloud)*smoothstep(.75, -.2, y);   // 几缕薄云横在前面
      }`,
    }, [SPOTS[2]!.at, [46, 46, 46]]);
    const ink = {color: [0.012, 0.01, 0.012] as V3, roughness: 0.8};
    const boat = new three.Group();
    bay.add(boat);
    put(boat, {geometry: new three.SphereGeometry(1, 40, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.15, 1.15, 4.6), thin: true, ...ink}, [[0, 0.75, 0]]);
    put(boat, {geometry: new three.CylinderGeometry(0.07, 0.1, 8.6, 12), ...ink}, [[0, 4.9, -0.7]], [[0, 1.55, 1.1], [0.8, 0.42, 0.8], [1.45, 0, 0]]);
    put(boat, {geometry: spread(1, 3, (u, a) => [0.25 * u * Math.sin(a), u * (a < 1 ? 7.3 : 0), u * (a < 1 ? 0 : a < 3 ? 4.2 : 0.1)]), thin: true, ...ink, through: [0.05, 0.012, 0.004]}, [[0, 1.7, -0.6]]);
    put(boat, {geometry: new three.CapsuleGeometry(0.24, 0.75, 6, 16), ...ink}, [[0, 1.5, 3]]);
    put(boat, {geometry: new three.SphereGeometry(0.17, 16, 12), ...ink}, [[0, 2.25, 3]]);

    // ------------------------------------------------------------ 夜：檐下一排灯笼
    const globe = new three.SphereGeometry(1, 240, 90, 0, Math.PI * 2, 0.42, Math.PI - 0.84);
    const silk = globe.getAttribute('position');
    const RIBS = 22;
    for (let i = 0; i < silk.count; i += 1) {
      const [x, y, z] = [silk.getX(i), silk.getY(i), silk.getZ(i)], k = 1 - 0.035 * (1 - Math.abs(Math.cos((Math.atan2(z, x) * RIBS) / 2)) ** 0.7);
      silk.setXYZ(i, x * k, y * 0.93, z * k);
    }
    globe.computeVertexNormals();
    const LINE: V3[] = [[0, 0, 0], [-4.4, 0.05, -0.15], [4.5, -0.05, 0.1], [-8.8, 0, 0], [9, 0.05, -0.1]];
    const hang = LINE.map((at, i): Put => [at, [1, 1, 1], [0, i * 1.3, 0]]);
    put(lane, {
      geometry: globe, thin: true, color: hex('#8c1c08'), roughness: 0.6,
      surface: /* glsl */ `{
        vec3 view = normalize(cameraPosition - vWorld); float face = abs(dot(n, view)), a = atan(vLocal.z, vLocal.x)*${RIBS}./2.;
        float rib = smoothstep(.1, .02, abs(cos(a))*.5), weave = .9 + .2*ownNoise(6.).b, core = exp(-pow(vLocal.y + .12, 2.)*2.2);
        glow = mix(vec3(.62, .05, .008), vec3(2.3, .56, .07), pow(face, 1.7)*(.4 + .6*core))*weave*(1. - .5*rib);
      }`,
    }, ...hang);
    put(lane, {geometry: lathe([[0, -0.1], [0.4, -0.1], [0.45, -0.06], [0.45, 0.06], [0.38, 0.1], [0, 0.1]], 60), ...brushed({color: hex('#c99432'), scale: 0.8})}, ...LINE.flatMap((at): Put[] => [[add(at, [0, 0.93, 0])], [add(at, [0, -0.93, 0])]]));
    put(lane, {geometry: new three.CylinderGeometry(0.022, 0.022, 1, 10), color: hex('#5a140c'), roughness: 0.9}, ...LINE.flatMap((at): Put[] => [[add(at, [0, 1.6, 0]), [1, 1.3, 1]], [add(at, [0, -1.2, 0]), [1, 0.4, 1]]]));
    put(lane, {geometry: new three.SphereGeometry(0.1, 24, 16), ...lacquer({color: hex('#d8a03a')})}, ...LINE.map((at): Put => [add(at, [0, -1.42, 0])]));
    put(lane, {geometry: lathe([[0.03, 0], [0.09, -0.06], [0.1, -0.2], [0.13, -0.7], [0.17, -1.25], [0, -1.25]], 60), color: hex('#b3200e'), roughness: 0.9, surface: '{ float a = atan(vLocal.z, vLocal.x); albedo *= .35 + .9*abs(sin(a*17. + sin(vLocal.y*5.)*.6)); }'}, ...LINE.map((at): Put => [add(at, [0, -1.5, 0])]));
    put(lane, {geometry: new three.BoxGeometry(44, 14, 0.4), ...brick({color: hex('#5d5a58'), scale: 0.3})}, [[0, -2.4, -4.2]]);
    put(lane, {geometry: new three.CylinderGeometry(0.3, 0.3, 40, 32).rotateZ(Math.PI / 2), ...wood({color: hex('#4a2415'), scale: 0.4})}, [[0, 2.5, 0]]);
    put(lane, {geometry: new three.BoxGeometry(0.26, 0.26, 5.4), ...wood({color: hex('#4a2415'), scale: 0.4, along: 'z'})}, ...Array.from({length: 40}, (_, i): Put => [[(i - 19.5) * 1.05, 3.05, -1.6], [1, 1, 1], [-0.16, 0, 0]]));
    put(lane, {geometry: new three.BoxGeometry(44, 0.1, 5.6), ...wood({color: hex('#38200f'), scale: 0.3})}, [[0, 3.24, -1.6], [1, 1, 1], [-0.16, 0, 0]]);
    put(lane, {geometry: new three.CylinderGeometry(0.3, 0.3, 1.2, 28).rotateX(Math.PI / 2), color: hex('#34383c'), roughness: 0.7, surface: 'albedo *= .6 + .6*noiseOn(vWorld*.5, n).r; float r = length(vLocal.xy); albedo *= 1. - .5*smoothstep(.05, .0, abs(r - .2));'}, ...Array.from({length: 52}, (_, i): Put => [[(i - 25.5) * 0.8, 3.32, 1.2], [1, 1, 1], [-0.16, 0, 0]]));
    put(lane, {
      geometry: new three.PlaneGeometry(4.6, 5), color: [0.015, 0.01, 0.008], roughness: 0.7,
      surface: /* glsl */ `{ vec2 q = vLocal.xy*vec2(1.2, 1.2); float bar = max(stripe(q.x + .5, .12), stripe(q.y + .5, .12)), frame = step(2.05, abs(vLocal.x)) + step(2.25, abs(vLocal.y)) + step(abs(vLocal.x), .09);
        glow = vec3(1.1, .56, .2)*(1. - bar)*(1. - min(frame, 1.))*(.5 + .5*noiseOn(vLocal*.3 + vPick.x, vec3(0., 0., 1.)).r)*(.35 + .65*vPick.y); }`,
      pick: i => [i * 0.37, [0.75, 0.6, 0.9][i]!, 0, 0],
    }, [[-6.4, -1.9, -3.97]], [[6.6, -1.9, -3.97]], [[-14, -1.9, -3.97]]);

    const casters = [
      [table, pan, white, yolk, pepper, chive, fizz], [fruit, others, calyx, ...branches, leaves, back],
    ];
    const shadows = [
      createShadow(stage, casters[0]!, {center: [0.5, 0.3, 0.3], reach: 7.5, size: 2048, soft: 0.02}),
      createShadow(stage, casters[1]!, {center: [0, 0, -1.5], reach: 8.5, size: 2048, soft: 0.02}),
    ];
    shadows.forEach((shadow, i) => shadow.cover(...casters[i]!));

    return {
      objects: [...shadows.map(shadow => shadow.mesh), sky.mesh, sea.mesh, ...scenes],
      update(path, t) {
        const k = path.scene(t);
        scenes.forEach((group, i) => group.position.set(0, i === k ? 0 : -3000, 0));   // 没轮到的沉到地底下
        sea.mesh.geometry.setDrawRange(0, k === 2 ? Infinity : 0);
        near.forEach(([at, size, turn], i) => leaves.place(i, at, size, [turn![0] + 0.05 * Math.sin(t * 2.3 + i), turn![1], turn![2] + 0.035 * Math.sin(t * 1.9 + at[0])]));
        leaves.commit();
        const {at, turn} = swell.ride(s => [-21 + (s - path.timeline.when('sun', 0)) * 13, -330], 9, t);
        boat.position.set(...at);
        boat.rotation.set(...turn);
        sea.update({}, t);
        for (const shadow of shadows) shadow.refresh();
      },
      dispose() { for (const part of [...parts, sky, sea, ...shadows]) part.dispose(); },
    };
  },
};
