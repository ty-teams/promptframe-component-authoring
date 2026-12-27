/**
 * 撞上去：天没亮，撞木荡回来撞在铜钟上。镜头跟着它一起冲到钟面那朵铜莲花跟前，满屏的金，从正中间炸开，是云海上的日出；钟声推着一圈云往外走。
 *
 * 什么题目用它：一锤定音，一件事落下去，后面全变了；开场、点题、宣布结果。
 * 接缝在哪：shot 变号的那一帧。满屏都是钟的铜金色，太阳也是这个颜色，又正好在刚才撞的地方，所以是“撞出来的”。
 *   震一下四分之一秒就收住，亮的那几帧留着颜色，不会全白。
 * 换成别的：槌子敲鼓、球踢进网、印章盖下去都行。撞的东西改 build 里 hall 那一组，撞在哪改 SPOT，满屏的颜色照那个面改 GOLD；
 *   新画面里把同样颜色的一样东西放在画面正中。冲多快、怎么震都在 stage/joins.ts 的 crashInto 里，不用自己写。
 */
import type * as THREE from 'three';
import {createBillow} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {crashInto, createFlash, type Crash} from '../../stage/joins';
import {curve, ease, hex, mix, seededRandom, softEase, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {cast, clay, stone, wood} from '../../stage/surfaces';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {AirSettings, CameraPose, Grade, Light, Path, World} from '../../stage/types';

/** 钟面的莲花座在哪；镜头撞在它右上角的花瓣上，撞木从旁边过，谁也不挡谁 */
const SEAT: V3 = [0, 1.25, 0.89];
const SPOT: V3 = [0.19, 1.4, 0.93];
const GOLD = hex('#df8c30');
/** 绳子多长 */
const ROPE = 2.15;

const night: Light = {sun: sunAt(16, 158), sunColor: [0.2, 0.3, 0.55], zenith: [0.012, 0.02, 0.05], horizon: [0.085, 0.09, 0.145], glow: [0, 0, 0], fog: 0.03};
const dawn: Light = {sun: sunAt(5, 0), sunColor: [5.4, 2.5, 0.85], zenith: [0.045, 0.1, 0.25], horizon: [0.56, 0.29, 0.17], glow: [1.5, 0.6, 0.17], fog: 0};
const air: AirSettings = {haze: 0.0028, veil: 0.7, disc: 1, stars: 0.5};
const base: Grade = {...studio, bloomFrom: 1.4, bloom: 0.3, contrast: 1.1, vignette: 0.28, grain: 0.012};

type Bell = Path & {hit: Crash; /** 撞木离钟还有多远 */ backAt(t: number): number; /** 亭子在哪 */ home: V3};
const createPath = (timeline: Timeline): Bell => {
  const {when} = timeline;
  const at = when('dawn', 0);
  const pull = curve([0, when('hall', 0.1), when('hall', 0.56)], [0.42, 0.42, 1.2]);
  const from = when('hall', 0.56);
  const home: V3 = [-9.5, 12.4, -22];
  const hall = (t: number): CameraPose => ({eye: [0.95 - t * 0.05, 1.86, 4.5 - t * 0.12], look: [0.02, 1.42, 0], up: [0, 1, 0], fov: 36});
  // 刚打开时太阳在正中间，就是刚才撞的那一点；停稳了再低头，把云海和亭子让出来
  const hills = (t: number): CameraPose => {
    const s = t - at;
    const pitch = (mix(5, -3.2, softEase(0.35, 2.4, s)) * Math.PI) / 180;
    const eye: V3 = [0.6 * s, 20 + 0.9 * s, 24 + 1.1 * s];
    return {eye, look: [eye[0], eye[1] + 40 * Math.sin(pitch), eye[2] - 40 * Math.cos(pitch)], up: [0, 1, 0], fov: 42, near: 0.1, far: 3000};
  };
  const hit = crashInto({from: hall, to: hills, at, spot: SPOT, color: GOLD});
  return {
    timeline, hit, home, cameraAt: hit.cameraAt,
    backAt: t => (t < from ? pull(t) : 1.2 * Math.cos((Math.PI / 2) * Math.min(1, (t - from) / (at - from)))),   // 荡到最低点时最快，正好撞上
    lightAt: t => (t < hit.when ? night : dawn),
    lampsAt: t => (t < hit.when ? [
      {at: [1.75, 2.5, 2.3], aim: [0.1, 1.2, 0.8], color: [1, 0.6, 0.28], power: 8, size: 0.5, beam: 150},
      {at: [-2.1, 1.1, 2.4], aim: [0, 1.3, 0.5], color: [1, 0.5, 0.2], power: 2.2, size: 0.3, beam: 140},
    ] : []),
    subjectAt: t => (t < hit.when ? SEAT : home),
  };
};

export const world: World<Bell> = {
  story: {
    title: '晨钟', description: '撞木撞在铜钟上，满屏的金炸开，是云海上的日出。',
    beats: [{id: 'hall', seconds: 2.3, label: '撞木往后荡，再撞向铜钟'}, {id: 'dawn', seconds: 3.4, label: '撞开，云海日出，钟声推着云走'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['hall', 0], kind: 'cabin'}, {from: ['dawn', 0], kind: 'field'}],
      layers: [{kind: 'air', from: ['hall', 0], to: ['hall', 1], gain: 0.4}, {kind: 'wind', from: ['dawn', 0], to: ['dawn', 1], gain: 0.5}],
      hits: [
        {kind: 'slide', at: ['hall', 0.15], gain: 0.3}, {kind: 'whoosh', at: ['hall', 0.8], gain: 0.7},
        {kind: 'drum', at: ['dawn', 0], gain: 1}, {kind: 'thud', at: ['dawn', 0], gain: 1},
        ...[98, 196, 293.7].map((note, i) => ({kind: 'tine' as const, at: ['dawn', 0.002 * i] as const, gain: 0.7 - 0.15 * i, note})),
      ],
      sprinkles: [], pads: [{from: ['dawn', 0], to: ['dawn', 1], notes: [98, 146.8, 196, 246.9], gain: 0.8}],
    },
  },
  air, createPath,
  look: cinema<Bell>({
    grade: (t, path) => (t < path.hit.when ? base : {...base, exposure: 0.92, saturation: 1.16, contrast: 1.16, bloom: 0.34}), air,
    extras: stage => ({
      volume: createBillow<Bell>(stage, (path, t) => {
        const s = t - path.hit.when;
        if (s < 0) return {wind: [0, 0, 0]};
        return {
          wind: [-1.6, 0, 0.5],
          layer: {
            bottom: -16, top: 6, cover: 0.82, puff: 8, shift: [150, 40],
            ring: {at: path.home, radius: 4 + 40 * s, height: 11 * ease(0, 0.4, s) * (1 - 0.6 * ease(1.6, 3.4, s))},   // 钟声：一圈云从亭子往外推
          },
        };
      }),
    }),
  }),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const sky = createSky(three, stage.noise, stage.air);
    const flash = createFlash(stage);
    const [hall, hills] = [new three.Group(), new three.Group()];
    const parts: Solids[] = [];
    const add = (group: THREE.Group, matter: Parameters<typeof createSolids>[1], ...spots: [at: V3, size?: V3, turn?: V3][]) => {
      const part = createSolids(stage, {...matter, count: matter.count ?? Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      group.add(part.mesh);
      parts.push(part);
      return part;
    };
    const box = (x = 1, y = 1, z = 1) => new three.BoxGeometry(x, y, z);
    const lathe = (points: [number, number][], smooth = 0) => {
      const line = points.map(p => new three.Vector2(...p));
      return new three.LatheGeometry(smooth ? new three.SplineCurve(line).getPoints(smooth) : line, 128);
    };

    // ------------------------------------------------------------ 钟
    const bronze = cast({color: hex('#7a5a30'), scale: 1.2});
    const bell = add(hall, {
      geometry: lathe([[0.8, 0.36], [0.93, 0.35], [0.97, 0.42], [0.945, 0.54], [0.905, 0.85], [0.875, 1.35], [0.84, 1.85], [0.76, 2.25], [0.56, 2.58], [0.26, 2.72], [0.001, 2.75]], 90), ...bronze,
      surface: `${bronze.surface}{
        vec4 g = ownNoise(.8), s = ownNoise(3.);
        float low = smoothstep(1.2, .3, vLocal.y), green = smoothstep(.5, .8, g.b*.55 + s.g*.4 + .16*low);       // 铜绿：往下淌，越往下越多
        albedo = mix(albedo, vec3(.035, .085, .065)*(.6 + .8*s.b), green*.85); metal *= 1. - green*.8; rough = mix(rough + .1, .85, green);
      }`,
    }, [[0, 0, 0]]);
    const bands = [0.5, 0.58, 0.95, 1.6, 1.655, 2.12].map(y => [y, [0.952, 0.94, 0.899, 0.859, 0.855, 0.8][[0.5, 0.58, 0.95, 1.6, 1.655, 2.12].indexOf(y)]!] as const);
    const rings = add(hall, {geometry: new three.TorusGeometry(1, 0.014, 12, 160).rotateX(Math.PI / 2), ...bronze}, ...bands.map(([y, r]): [V3, V3] => [[0, y, 0], [r, 1, r]]));
    const studs: [V3, V3][] = [];
    for (const [y, r] of [[1.76, 0.846], [1.88, 0.836], [2, 0.82]] as const) for (let i = 0; i < 36; i += 1) if (i % 9 > 0) { const a = (i / 36) * Math.PI * 2 + Math.PI / 2; studs.push([[Math.cos(a) * r, y, Math.sin(a) * r], [1, 1, 1]]); }
    const bosses = add(hall, {geometry: new three.SphereGeometry(0.03, 20, 14), ...bronze}, ...studs);
    // 莲花座：八片花瓣，被撞得发亮
    const flower = new three.RingGeometry(0.0005, 0.31, 160, 44);
    const spots = flower.getAttribute('position');
    for (let i = 0; i < spots.count; i += 1) {
      const [x, y] = [spots.getX(i), spots.getY(i)];
      const [r, a] = [Math.hypot(x, y), Math.atan2(y, x)];
      const petals = (n: number, turn: number, inner: number, outer: number) => {
        const u = (r - inner) / (outer - inner);
        const w = Math.abs(((((a / Math.PI / 2) * n + turn) % 1) + 1) % 1 - 0.5) * 2;
        return u < 0 || u > 1 ? 0 : Math.sqrt(Math.max(0, 1 - (w / Math.max(0.05, 1 - u ** 2.6)) ** 2)) * Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.12));
      };
      const heart = r < 0.085 ? 0.03 * Math.sqrt(1 - (r / 0.085) ** 2) + 0.022 : 0;
      spots.setZ(i, 0.012 + Math.max(heart, 0.03 * petals(8, 0, 0.08, 0.27), 0.02 * petals(8, 0.5, 0.12, 0.3)) - 0.03 * ease(0.295, 0.31, r));
    }
    flower.computeVertexNormals();
    const seat = add(hall, {geometry: flower, ...cast({color: hex('#f0b04a'), scale: 2.4})}, [SEAT]);

    // ------------------------------------------------------------ 撞木、亭子、灯笼
    const timber = wood({color: hex('#6a4226'), scale: 0.9, along: 'z'});
    const log = add(hall, {geometry: new three.CylinderGeometry(0.105, 0.12, 2.7, 48, 1).rotateX(Math.PI / 2), ...timber, surface: `${timber.surface}
      if (abs(vLocal.z) > 1.349) { float r = length(vLocal.xy)*70.; albedo = vec3(.42, .27, .15)*(.7 + .3*sin(r)); }`});
    const hoops = add(hall, {geometry: new three.CylinderGeometry(0.122, 0.122, 0.07, 48, 1, true).rotateX(Math.PI / 2), count: 3, thin: true, ...cast({color: hex('#5b4a35'), scale: 3})});
    const ropes = add(hall, {geometry: new three.CylinderGeometry(0.014, 0.014, 1, 10), count: 4, color: hex('#8a6d43'), roughness: 0.95, surface: 'albedo *= .6 + .5*stripe((vLocal.y*60. + atan(vLocal.z, vLocal.x)/6.283)*1., .45);'});
    const red = wood({color: hex('#6b2114'), scale: 0.5, along: 'y'});
    const frame = add(hall, {geometry: new three.CylinderGeometry(0.17, 0.18, 4.4, 40), ...red}, [[-2.1, 2, -1.7]], [[2.1, 2, -1.7]], [[-2.1, 2, 2.1]], [[2.1, 2, 2.1]]);
    const beams = add(hall, {geometry: box(), ...wood({color: hex('#4d2115'), scale: 0.4})},
      [[0, 3.42, 0], [4.8, 0.3, 0.26]], [[0, 3.46, 1.35], [4.8, 0.22, 0.2]], [[0, 3.46, 3.1], [4.8, 0.22, 0.2]], [[0, 3.25, -1.7], [4.8, 0.34, 0.2]], [[-2.1, 3.25, 0.4], [0.2, 0.34, 5.6]], [[2.1, 3.25, 0.4], [0.2, 0.34, 5.6]]);
    const hook = add(hall, {geometry: new three.TorusGeometry(0.13, 0.045, 14, 40), ...bronze}, [[0, 2.86, 0]], [[0, 3.07, 0], [1, 1, 1], [0, Math.PI / 2, 0]]);
    const slab = add(hall, {geometry: box(5.6, 0.3, 9), ...stone({color: hex('#5d5a58'), scale: 0.6}), surface: `${stone({scale: 0.6}).surface}
      vec2 q = vec2(vLocal.x*.9 + .5*mod(floor(vLocal.z*1.1), 2.), vLocal.z*1.1); albedo *= 1. - .6*max(stripe(q.x, .03), stripe(q.y, .035)); rough = .5;`}, [[0, -0.15, 0.6]]);
    const rail = add(hall, {geometry: box(), ...red}, [[0, 0.75, -1.7], [4.2, 0.08, 0.08]], [[0, 0.4, -1.7], [4.2, 0.06, 0.06]], ...[-1.4, -0.7, 0, 0.7, 1.4].map((x): [V3, V3] => [[x, 0.38, -1.7], [0.06, 0.76, 0.06]]));
    add(hall, {geometry: lathe([[0.08, -0.24], [0.17, -0.2], [0.23, -0.08], [0.23, 0.08], [0.17, 0.2], [0.08, 0.24]], 30), thin: true, color: hex('#c98b4a'),
      surface: 'float rib = stripe(atan(vLocal.z, vLocal.x)*2.55, .08); glow = vec3(3.2, 1.5, .5)*(1. - .55*rib)*(.55 + .6*exp(-vLocal.y*vLocal.y*30.));'}, [[1.75, 2.62, 2.05]], [[-1.75, 2.62, -1.4], [0.9, 0.9, 0.9]], [[1.75, 2.62, -1.4], [0.9, 0.9, 0.9]]);

    // ------------------------------------------------------------ 山：同一座，转个方向、换个大小
    const lattice = Array.from({length: 4096}, random);
    const value = (x: number, y: number) => {
      const [i, j] = [Math.floor(x), Math.floor(y)];
      const [u, v] = [ease(0, 1, x - i), ease(0, 1, y - j)];
      const at = (a: number, b: number) => lattice[(((a % 64) + 64) % 64) * 64 + (((b % 64) + 64) % 64)]!;
      return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
    };
    /** 山脊：一层比一层细，0 到 1 */
    const ridges = (x: number, y: number) => {
      let [sum, much] = [0, 0.5];
      for (let k = 0; k < 6; k += 1) { sum += much * (1 - Math.abs(value(x * 2 ** k + k * 7.3, y * 2 ** k + k * 3.1) * 2 - 1)); much *= 0.52; }
      return sum;
    };
    const [around, down] = [260, 120];
    const [rock, faces]: number[][] = [[], []];
    for (let j = 0; j <= down; j += 1) {
      const r = (j / down) ** 1.3;
      for (let i = 0; i <= around; i += 1) {
        const a = ((i % around) / around) * Math.PI * 2;
        const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
        const crag = ridges(x * 2.6 + 9, z * 2.6 + 4);
        rock.push(x, (1 - r ** 1.15) ** 1.7 * mix(1, 0.35 + 0.95 * crag, ease(0.03, 0.25, r)), z);
        if (i < around && j < down) { const k = j * (around + 1) + i; faces.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1); }
      }
    }
    const peak = new three.BufferGeometry();
    peak.setAttribute('position', new three.Float32BufferAttribute(rock, 3));
    peak.setIndex(faces);
    peak.computeVertexNormals();
    const RANGE: [number, number, number, number][] = [
      [-9.5, -22, 15, 30.6], [21, -62, 26, 40], [40, -44, 22, 30], [-46, -78, 34, 46], [3, -128, 34, 36], [-26, -160, 46, 50], [60, -120, 44, 50], [-84, -140, 52, 60], [34, -190, 54, 48], [100, -190, 60, 66], [-56, -230, 66, 60], [-126, -230, 70, 76], [10, -290, 80, 56], [140, -290, 80, 84],
    ];
    const stand = (y: number) => RANGE.map(([x, z, wide, tall], i): [V3, V3, V3] => [[x, y, z], [wide, tall, wide], [0, i * 1.9, 0]]);
    const cliff = {
      geometry: peak, color: hex('#54504a'), roughness: 0.95,
      surface: /* glsl */ `{
        vec4 g = noiseOn(vWorld*.035, n), s = noiseOn(vWorld*.16, n);
        albedo *= .5 + .9*g.g; albedo = mix(albedo, vec3(.022, .045, .026)*(.6 + s.g), smoothstep(.5, .72, n.y + (s.g - .5)*.6));     // 缓的地方长松树
        n = bumped(n, vWorld*.16, .45);
      }`,
    };
    const mountains = add(hills, cliff, ...stand(-18.5));
    add(hall, cliff, ...stand(-27).slice(1).map(([at, size, turn]): [V3, V3, V3] => [[at[0] + 8, -110, at[2] - 30], [size[0], size[1] * 1.5 + 64, size[2]], turn]));   // 钟亭外头，天没亮时的远山，山脚在画面外

    // 山尖上的钟亭：柱子、两层翘檐、里头一点灯
    const eave = new three.ConeGeometry(1, 1, 4, 14).rotateY(Math.PI / 4);
    const roof = eave.getAttribute('position');
    for (let i = 0; i < roof.count; i += 1) { const [x, y, z] = [roof.getX(i), roof.getY(i), roof.getZ(i)]; const far = Math.max(Math.abs(x), Math.abs(z)) / 0.707; const corner = Math.min(Math.abs(x), Math.abs(z)) / 0.707; roof.setY(i, y - 0.22 * Math.sin(Math.PI * far) + 0.2 * corner ** 3); }
    eave.computeVertexNormals();
    const tiles = add(hills, {geometry: eave, ...clay({color: hex('#2b2a2c'), scale: 0.4})});
    const posts = add(hills, {geometry: box(), count: 6, ...clay({color: hex('#5a1f14'), scale: 0.4})});
    const lamp = add(hills, {geometry: new three.SphereGeometry(0.17, 16, 12), color: [0, 0, 0], surface: 'glow = vec3(5., 2.4, .8);'});

    // 惊起来的鸟：一边一只翅膀
    const BIRDS = 34;
    const wing = new three.BufferGeometry();
    wing.setAttribute('position', new three.Float32BufferAttribute([0, 0, -0.16, 0, 0, 0.16, 0.5, 0.05, -0.03, 0.5, 0.05, -0.03, 0, 0, 0.16, 1, 0, 0.14], 3));
    wing.computeVertexNormals();
    const wings = add(hills, {geometry: wing, count: BIRDS * 2, thin: true, color: [0.03, 0.028, 0.03], roughness: 0.9});
    const flock = Array.from({length: BIRDS}, () => ({late: random() * 0.5, way: random() * 1.7 - 0.45, up: 2.4 + 3.4 * random(), fast: 8 + 7 * random(), beat: 13 + 5 * random(), size: 0.5 + 0.3 * random(), off: [random() * 5 - 2.5, random() * 2, random() * 5 - 2.5] as V3}));

    const near = [bell, rings, bosses, seat, log, hoops, ropes, frame, beams, hook, slab, rail];
    const shadow = createShadow(stage, [...near, mountains, tiles, posts], {center: [0, 1.5, 0], reach: 5, size: 1536, soft: 0.05});
    shadow.cover(...near);

    return {
      objects: [shadow.mesh, sky.mesh, hall, hills],
      front: [flash.mesh],
      update(path, t) {
        const before = t + 1e-4 < path.hit.when;
        hall.position.y = before ? 0 : -3000;
        hills.position.y = before ? -3000 : 0;
        flash.update(path.hit, t);

        // 撞木用四根绳吊着，前后荡时一直是平的
        const back = path.backAt(t);
        const lift = ROPE - Math.sqrt(ROPE * ROPE - back * back);
        const middle: V3 = [0, SEAT[1] + lift, SEAT[2] + 0.055 + 1.35 + back];
        log.place(0, middle); log.commit();
        [-1.3, -0.7, 0.9].forEach((z, i) => hoops.place(i, [0, middle[1], middle[2] + z])); hoops.commit();
        [-0.85, 0.9].forEach((z, i) => [-1, 1].forEach((side, k) => {
          const [low, high]: [V3, V3] = [[side * 0.115, middle[1], middle[2] + z], [side * 0.3, SEAT[1] + ROPE, SEAT[2] + 1.405 + z]];
          const [dx, dy, dz] = [high[0] - low[0], high[1] - low[1], high[2] - low[2]];
          ropes.place(i * 2 + k, [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2], [1, Math.hypot(dx, dy, dz), 1], [Math.asin(dz / Math.hypot(dx, dy, dz)), 0, -Math.atan2(dx, dy)]);
        }));
        ropes.commit();

        const [x, y, z] = path.home;
        const s = Math.max(0, t - path.hit.when);
        tiles.place(0, [x, y + 3.35, z], [2.9, 1.5, 2.9], [0, 0.35, 0]); tiles.commit();
        for (let i = 0; i < 4; i += 1) { const a = 0.35 + Math.PI / 4 + (i * Math.PI) / 2; posts.place(i, [x + Math.sin(a) * 1.9, y + 1.4, z + Math.cos(a) * 1.9], [0.17, 2.8, 0.17], [0, 0.35, 0]); }
        posts.place(4, [x, y - 0.1, z], [3.6, 0.5, 3.6], [0, 0.35, 0]);
        posts.place(5, [x, y + 2.72, z], [3, 0.2, 3], [0, 0.35, 0]);
        posts.commit();
        lamp.place(0, [x, y + 1.9, z]); lamp.commit();
        flock.forEach((bird, i) => {
          const age = Math.max(0, s + 0.25 - bird.late);
          const far = bird.fast * age;
          const spot: V3 = [x + bird.off[0] + Math.sin(bird.way) * far, y + 3 + bird.off[1] + bird.up * age * (1 - 0.1 * age), z + bird.off[2] + Math.cos(bird.way) * far * 0.35];
          const flap = 0.2 + 0.75 * Math.sin(t * bird.beat + i);
          const turn = bird.way - Math.PI / 2;
          wings.place(i * 2, spot, [bird.size, bird.size, bird.size], [0, turn, flap]);
          wings.place(i * 2 + 1, spot, [bird.size, bird.size, bird.size], [0, turn + Math.PI, flap]);
        });
        wings.commit();
        shadow.refresh();
      },
      dispose() { for (const part of [...parts, sky, flash, shadow]) part.dispose(); },
    };
  },
};
