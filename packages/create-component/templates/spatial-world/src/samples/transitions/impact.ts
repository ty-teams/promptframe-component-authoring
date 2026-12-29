/**
 * 撞响了：天没亮，撞木撞在铜钟上。钟声贴着钟面一圈圈荡开，荡到那块铸着山和云的铜浮雕，绿锈的山就成了真山，太阳亮起来，镜头一直往里走，走进云海。
 *
 * 什么题目用它：一件事落下去，后面全活了；老东西上的图案、壁画、邮票、徽章里的那个世界。别用在一笔带过的小事上，这一下太重。
 * 没有换的那一下：浮雕是一扇门（road.ts 的 drawn），门里一直是真的云海，铜面从钟声到的地方起一点点让开。
 *   对得上，是因为浮雕就是照真山压扁的：站在 EYE 看，每座山都和门里的真山重在一起（flatten）。钟声荡过去的那一秒，镜头正好走到 EYE。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   撞上那一下     backAt：撞木先往后拉、荡到最低点最快、撞上再弹回来，换成锤子、钟摆、球都用得上
 *   钟声一圈圈荡开  RING：贴在哪块铜、哪面墙、哪片水上都行，SEAT 是从哪一点荡开，ringAt 是荡到哪了
 *   画活过来       flatten 把立体的山压成浮雕，RELIEF 是那扇门；不要钟，挂一面墙也行
 *   山尖惊鸟       createDawn 里的 flock
 * 换成别的：换掉 dawn 里的山，浮雕自己跟着变；想让它从别处活起来，改 SEAT；快慢改 ringAt。
 */
import type * as THREE from 'three';
import {createBillow} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {add, clamp01, curve, ease, hex, mix, mix3, scale, seededRandom, type V3} from '../../stage/maths';
import {createRoad, type Door, type Road} from '../../stage/road';
import {createSets} from '../../stage/sets';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {cast, clay, stone, wood} from '../../stage/surfaces';
import {sunAt} from '../../stage/timeline';
import type {AirSettings, Grade, Light, Path, Stage, World} from '../../stage/types';

/** 撞木撞在哪；浮雕的正中、多大半径；看浮雕的那一站 */
const SEAT: V3 = [0, 0.74, 0.95], DISC: V3 = [0, 1.5, 0.91], WIDE = 0.38, EYE: V3 = [0.16, 1.57, 3];
/** 绳子多长，撞木多长。绳子吊得靠后，弹回来时已经在镜头背后，不挡浮雕 */
const ROPE = 2.6, LOG = 3.6;
/** 浮雕这扇门：外面七十六厘米，里面是五十米高的一块天 */
const RELIEF: Door = {of: 'hall', at: DISC, face: [0, 0, 1], wide: WIDE * 2, high: WIDE * 2, round: true, drawn: true, to: {at: [1, 21, 42], face: [0, 0, 1], high: 50}};
const GROW = RELIEF.to.high / RELIEF.high;
/** 钟亭在云海的哪座山尖上 */
const HOME: V3 = [-9.5, 12.4, -22];

const SUN = sunAt(5, -3);
const night: Light = {sun: sunAt(16, 158), sunColor: [0.2, 0.3, 0.55], zenith: [0.012, 0.02, 0.05], horizon: [0.085, 0.09, 0.145], glow: [0, 0, 0], fog: 0.03};
const dawn: Light = {sun: SUN, sunColor: [5.4, 2.5, 0.85], zenith: [0.045, 0.1, 0.25], horizon: [0.56, 0.29, 0.17], glow: [1.5, 0.6, 0.17], fog: 0};
const air: AirSettings = {haze: 0.0028, veil: 0.7, disc: 1, stars: 0.5};
const base: Grade = {...studio, bloomFrom: 1.4, bloom: 0.3, contrast: 1.1, vignette: 0.14, grain: 0.012};

type Bell = Path & {road: Road; hit: number; /** 钟声荡出去多远，米 */ ringAt(t: number): number; /** 撞木离钟还有多远 */ backAt(t: number): number};
const createPath = (timeline: Path['timeline']): Bell => {
  const {when} = timeline, hit = when('wake', 0), from = when('hall', 0.6);
  const pull = curve([0, when('hall', 0.1), from], [0.5, 0.5, 1.15]), away = curve([hit, hit + 0.7, hit + 1.7, hit + 3], [0, 0.95, 0.7, 0.9]);
  const road = createRoad(timeline, [
    {in: 'hall', stops: [
      {beat: 'hall', at: 0, eye: [1.55, 1.62, 5], look: [0.05, 1.3, 0.9], fov: 36},
      {beat: 'wake', at: 0, eye: [0.72, 1.6, 3.9], look: [0.02, 1.38, 0.9], fov: 36},
      {beat: 'wake', at: 0.36, eye: EYE, look: [0.02, 1.5, 0.9], fov: 36},
      {beat: 'wake', at: 0.8, eye: [0.02, 1.53, 1.75], look: [0, 1.52, 0.9], fov: 38},
    ]},
    {by: RELIEF},
    {in: 'dawn', stops: [
      {beat: 'dawn', at: 0.4, eye: [2, 20.5, 25], look: [-1.5, 18.6, -30], fov: 42},
      {beat: 'dawn', at: 1, eye: [3.5, 16.6, -2], look: [-9, 17.4, -60], fov: 42, hold: 3.4, land: 3},      // 贴着云往前漂，从亭子边上过去，到最后一帧也不停
    ]},
  ], {places: {dawn: {near: 0.3, far: 3000}}});
  return {
    timeline, road, hit, cameraAt: road.cameraAt,
    ringAt: t => 0.95 * Math.max(0, t - hit),
    backAt: t => t < from ? pull(t) : t < hit ? 1.15 * Math.cos((Math.PI / 2) * ((t - from) / (hit - from))) : away(t),   // 荡到最低点时最快，正好撞上，再弹回来
    lightAt: t => {
      if (road.at(t).in === 'hall') return night;
      const up = mix(0.4, 1, ease(hit + 0.4, hit + 3, t)), dim = (c: V3) => scale(c, up);
      return {...dawn, sunColor: dim(dawn.sunColor), horizon: dim(dawn.horizon), glow: dim(dawn.glow)};
    },
    lampsAt: t => road.at(t).in === 'dawn' ? [] : [
      {at: [1.75, 2.5, 2.3], aim: [0.1, 1.2, 0.8], color: [1, 0.6, 0.28], power: 8, size: 0.5, beam: 150},
      {at: [-2.1, 1.1, 2.4], aim: [0, 1.3, 0.5], color: [1, 0.5, 0.2], power: 2.2, size: 0.3, beam: 140},
      {at: [0, 1.55, 1.2], aim: [0.2, 1, 4], color: [1, 0.55, 0.28], power: 1.6 * ease(hit + 0.5, hit + 1.6, t), size: 0.7, beam: 170},   // 门里的天光照出来，落在撞木和柱子上
    ],
    subjectAt: t => road.at(t).in === 'hall' ? DISC : HOME,
  };
};

type Spot = [at: V3, size?: V3, turn?: V3];
/** 一批一批往布景里添东西 */
const shelf = (stage: Stage) => {
  const parts: Solids[] = [];
  return {
    parts,
    add(matter: Omit<Parameters<typeof createSolids>[1], 'count'>, ...spots: Spot[]) {
      const part = createSolids(stage, {...matter, count: Math.max(1, spots.length)});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      parts.push(part);
      return part;
    },
  };
};
const box = (three: typeof THREE, x = 1, y = 1, z = 1) => new three.BoxGeometry(x, y, z);

// ---------------------------------------------------------------- 山：三种样子，再转方向、换大小
/** 每种山有几个峰：[离正中多远 x、z，多高，坡多陡]。孤峰；歪着的大山带一道肩；连着的几个头 */
const SHAPES: [x: number, z: number, high: number, steep: number][][] = [
  [[0, 0, 1, 2.1]],
  [[0.12, 0.05, 1, 1.75], [-0.3, 0.1, 0.6, 1.9], [0.36, -0.2, 0.44, 2.2], [-0.05, 0.42, 0.42, 2]],
  [[-0.26, 0, 0.86, 2.3], [0.1, -0.08, 1, 2.6], [0.4, 0.06, 0.62, 2.4], [-0.02, 0.36, 0.5, 2.2], [-0.52, -0.14, 0.4, 2.4]],
];
const RANGE: [x: number, z: number, wide: number, tall: number, shape: number, turn: number][] = [
  [-9.5, -22, 30, 30.6, 0, 0], [24, -60, 30, 33, 2, 0.5], [44, -40, 25, 31, 1, 2.6], [-50, -78, 48, 52, 1, 0.3], [10, -150, 44, 34, 2, 3.4], [-24, -170, 40, 60, 1, 5.2], [66, -130, 40, 74, 0, 1.2],
  [-92, -130, 62, 46, 2, 1.1], [40, -210, 74, 44, 1, 4], [112, -190, 80, 62, 2, 0.2], [-62, -250, 60, 84, 2, 2.2], [-140, -230, 80, 92, 1, 3.6], [4, -310, 110, 52, 2, 5.6], [150, -290, 90, 104, 1, 0.9],
];
const PEAKS = RANGE.map(([x, z, wide, tall, , turn]): Spot => [[x, -18.5, z], [wide, tall, wide], [0, turn, 0]]);
function createPeak({three, seed}: Stage, shape: number, around: number, down: number) {
  const random = seededRandom(seed + shape), lattice = Array.from({length: 4096}, random);
  const value = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [ease(0, 1, x - i), ease(0, 1, y - j)];
    const at = (a: number, b: number) => lattice[(((a % 64) + 64) % 64) * 64 + (((b % 64) + 64) % 64)]!;
    return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
  };
  /** 山脊：一层比一层细，0 到 1 */
  const ridges = (x: number, y: number) => {
    let [sum, much] = [0, 0.5];
    for (let k = 0; k < 6; k += 1) { sum += much * (1 - Math.abs(value(x * 2 ** k + k * 7.3, y * 2 ** k + k * 3.1) * 2 - 1)); much *= 0.52; }
    return sum;
  };
  /** 一个峰一个峰地叠：从峰顶往下劈出几道棱，棱和棱之间是一整面坡，光才分得出明暗 */
  const height = (x: number, z: number) => {
    let top = 0;
    SHAPES[shape]!.forEach(([a, b, high, steep], k) => {
      const [dx, dz] = [x - a, z - b], far = Math.hypot(dx, dz), turn = Math.atan2(dz, dx) + 1.3 * value(x * 3 + k * 5, z * 3) + far * 0.9;
      const rib = 1 - Math.abs((((turn * (5 + k % 2)) / Math.PI / 2 % 1) + 1) % 1 * 2 - 1);        // 0 在沟底，1 在棱上
      top = Math.max(top, high * Math.max(0, 1 - far * mix(1.24, 0.84, rib * ease(0, 0.12, far)) / (0.5 + 0.5 * high)) ** steep);
    });
    return top;
  };
  const rock: number[] = [], faces: number[] = [];
  for (let j = 0; j <= down; j += 1) for (let i = 0; i <= around; i += 1) {
    const r = (j / down) ** 1.3, a = ((i % around) / around) * Math.PI * 2, [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    rock.push(x, height(x, z) * mix(1, 0.36 + 0.9 * ridges(x * 2.6 + 9, z * 2.6 + 4), ease(0.03, 0.25, r)), z);
    if (i < around && j < down) { const k = j * (around + 1) + i; faces.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1); }
  }
  const peak = new three.BufferGeometry();
  peak.setAttribute('position', new three.Float32BufferAttribute(rock, 3));
  peak.setIndex(faces);
  peak.computeVertexNormals();
  return peak;
}

/** 每样东西自己鼓多高，米：铜底、山、云、太阳 */
const THICK = [0, 0.014, 0.02, 0.03];
/** 把云海压成钟面上的一块浮雕：每个点顺着 EYE 看它的那条线收到铜面上，近的压着远的。aKind：0 铜底，1 山，2 云，3 太阳；aHigh 是凸起多少，aCurl 是云上画卷纹用的 */
function flatten(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 5), eye = add(RELIEF.to.at, scale(add(EYE, scale(DISC, -1)), GROW)), plane = RELIEF.to.at[2];
  const spots: number[] = [], kinds: number[] = [], highs: number[] = [], curls: number[] = [], faces: number[] = [];
  const p = new three.Vector3(), m = new three.Matrix4(), q = new three.Quaternion(), turn = new three.Euler();
  const press = (geometry: THREE.BufferGeometry, kind: number, [at, size = [1, 1, 1], spin = [0, 0, 0]]: Spot) => {
    const list = geometry.getAttribute('position'), first = spots.length / 3, far = eye[2] - at[2];
    m.compose(new three.Vector3(...at), q.setFromEuler(turn.set(...spin)), new three.Vector3(...size));
    for (let i = 0; i < list.count; i += 1) {
      p.fromBufferAttribute(list, i);
      curls.push(p.x, p.y);
      p.applyMatrix4(m);
      const deep = Math.max(20, eye[2] - p.z), k = (eye[2] - plane) / deep;
      const high = 0.075 * Math.exp((100 - far) / 170) + (THICK[kind]! * (far - deep)) / size[0];
      spots.push(DISC[0] + (eye[0] + (p.x - eye[0]) * k - RELIEF.to.at[0]) / GROW, DISC[1] + (eye[1] + (p.y - eye[1]) * k - RELIEF.to.at[1]) / GROW, DISC[2] + high);
      kinds.push(kind);
      highs.push(high);
    }
    for (const id of Array.from(geometry.getIndex()!.array)) faces.push(first + id);
  };
  const ball = new three.SphereGeometry(1, 40, 28);
  SHAPES.forEach((_, shape) => { const peak = createPeak(stage, shape, 200, 80); PEAKS.forEach((one, i) => { if (RANGE[i]![4] === shape) press(peak, 1, one); }); });
  for (let far = 105; far < 330; far *= 1.2) for (let x = -0.3; x < 0.3; x += 0.066) {
    const r = far * (0.036 + 0.02 * random());
    press(ball, 2, [[eye[0] + (x + 0.03 * random()) * far, -9 + 6 * random(), eye[2] - far], [r * 1.15, r * 0.8, r]]);
  }
  press(ball, 3, [add(eye, scale(SUN, 440)), [15, 15, 15]]);
  const plate = new three.CircleGeometry(WIDE + 0.01, 96), flat = plate.getAttribute('position');
  for (const id of Array.from(plate.getIndex()!.array)) faces.push(spots.length / 3 + id);
  for (let i = 0; i < flat.count; i += 1) { spots.push(DISC[0] + flat.getX(i), DISC[1] + flat.getY(i), DISC[2]); kinds.push(0); highs.push(0); curls.push(0, 0); }
  const relief = new three.BufferGeometry();
  relief.setAttribute('position', new three.Float32BufferAttribute(spots, 3));
  relief.setAttribute('aKind', new three.Float32BufferAttribute(kinds, 1));
  relief.setAttribute('aHigh', new three.Float32BufferAttribute(highs, 1));
  relief.setAttribute('aCurl', new three.Float32BufferAttribute(curls, 2));
  relief.setIndex(faces);
  relief.computeVertexNormals();
  return relief;
}

/** 钟声荡到这里没有，过去多久了：一圈圈细波，铜面跟着抖。surface 里用 */
const RING = {
  uniforms: {uRing: {value: 0}, uLoud: {value: 0}},
  declare: /* glsl */ `uniform float uRing; uniform float uLoud; const vec3 SEAT = vec3(${SEAT.join(', ')});
    vec3 rung(vec3 n){ vec3 o = vWorld - SEAT; float d = length(o), q = uRing - d; return leaned(n, vWorld, o/max(d, .02)*uLoud*cos(q*52.)*exp(-max(q, 0.)*1.6)*smoothstep(-.02, .03, q)); }`,
};

function createHall(stage: Stage) {
  const {three} = stage, {parts, add: put} = shelf(stage), sky = createSky(three, stage.noise, stage.air);
  const profile = new three.SplineCurve([[0.8, 0.36], [0.93, 0.35], [0.97, 0.42], [0.945, 0.54], [0.905, 0.85], [0.875, 1.35], [0.84, 1.85], [0.76, 2.25], [0.56, 2.58], [0.26, 2.72], [0.001, 2.75]].map(([x, y]) => new three.Vector2(x, y))).getPoints(120);
  /** 这个高度上钟有多粗 */
  const girth = (y: number) => { const i = Math.max(12, profile.findIndex((one, k) => k > 12 && one.y >= y)), [a, b] = [profile[i - 1]!, profile[i]!]; return mix(a.x, b.x, clamp01((y - a.y) / (b.y - a.y))); };

  // ---------------------------------------------------------- 钟，和钟面上的莲花、浮雕
  const bronze = cast({color: hex('#7a5a30'), scale: 1.2}), gilt = cast({color: hex('#e0a044'), scale: 2.4});
  put({
    geometry: new three.LatheGeometry(profile, 160), ...bronze, ...RING,
    surface: `${bronze.surface}{
      vec4 g = ownNoise(.8), s = ownNoise(3.);
      float low = smoothstep(1.2, .3, vLocal.y), green = smoothstep(.5, .8, g.b*.55 + s.g*.4 + .16*low);       // 铜绿：往下淌，越往下越多
      albedo = mix(albedo, vec3(.035, .085, .065)*(.6 + .8*s.b), green*.85); metal *= 1. - green*.8; rough = mix(rough + .1, .85, green);
      n = rung(n);
    }`,
  }, [[0, 0, 0]]);
  put({geometry: new three.TorusGeometry(1, 0.014, 12, 160).rotateX(Math.PI / 2), ...bronze}, ...[0.47, 0.53, 2.08, 2.13].map((y): Spot => [[0, y, 0], [girth(y) + 0.004, 1, girth(y) + 0.004]]));
  put({geometry: new three.SphereGeometry(0.03, 20, 14), ...bronze}, ...[2.2, 2.31, 2.41].flatMap(y => Array.from({length: 32}, (_, i): Spot => { const a = (i / 32) * Math.PI * 2; return [[Math.cos(a) * girth(y), y, Math.sin(a) * girth(y)]]; })));
  /** 莲瓣：离正中多远、哪个角上凸起多少。open 小了瓣尖翘着 */
  const petals = (r: number, a: number, n: number, turn: number, inner: number, outer: number, open = 0.85) => {
    const u = (r - inner) / (outer - inner), w = Math.abs(((((a / Math.PI / 2) * n + turn) % 1) + 1) % 1 - 0.5) * 2;
    return u < 0 || u > 1 ? 0 : Math.sqrt(Math.max(0, 1 - (w / Math.max(0.05, 1 - u ** 2.6)) ** 2)) * Math.sin(Math.PI * Math.min(1, u * open + 0.12));
  };
  const shaped = (inner: number, outer: number, rows: number, high: (x: number, y: number, r: number, a: number) => number) => {
    const ring = new three.RingGeometry(inner, outer, 256, rows), at = ring.getAttribute('position');
    for (let i = 0; i < at.count; i += 1) { const [x, y] = [at.getX(i), at.getY(i)]; at.setZ(i, high(x, y, Math.hypot(x, y), Math.atan2(y, x))); }
    ring.computeVertexNormals();
    return ring;
  };
  const onBell = (x: number, y: number) => Math.sqrt(girth(y) ** 2 - x * x);
  put({...gilt, ...RING, surface: `${gilt.surface} n = rung(n);`, geometry: shaped(0.0005, 0.21, 40, (_, __, r, a) => 0.01 + Math.max(r < 0.06 ? 0.022 * Math.sqrt(1 - (r / 0.06) ** 2) + 0.016 : 0, 0.022 * petals(r, a, 8, 0, 0.055, 0.18), 0.015 * petals(r, a, 8, 0.5, 0.08, 0.205)) - 0.03 * ease(0.195, 0.21, r))}, [[0, SEAT[1], SEAT[2] - 0.03]]);
  // 一圈莲瓣托着浮雕：里沿和铜盘平，外沿贴回钟面
  put({...gilt, ...RING, surface: `${gilt.surface} n = rung(n);`, geometry: shaped(WIDE - 0.002, 0.56, 60, (x, y, r, a) => {
    const lip = 0.028 * Math.max(0, 1 - ((r - WIDE - 0.016) / 0.016) ** 2) ** 0.5;
    return mix(DISC[2], onBell(x, DISC[1] + y) + 0.02, ease(WIDE + 0.02, 0.56, r)) + lip + Math.max(0.05 * petals(r, a, 16, 0, WIDE + 0.03, 0.53, 0.55), 0.036 * petals(r, a, 16, 0.5, WIDE + 0.06, 0.56, 0.55)) - 0.05 * ease(0.545, 0.56, r);
  })}, [[0, DISC[1], 0]]);
  const relief = put({
    geometry: flatten(stage), ...gilt, ...RING, door: true,
    surface: /* glsl */ `{
      vec2 o = vWorld.xy - vec2(${DISC[0].toFixed(3)}, ${DISC[1].toFixed(3)}); if (dot(o, o) > ${(WIDE ** 2).toFixed(4)}) discard;
      vec4 g = noiseOn(vWorld*1.3, n), s = noiseOn(vWorld*4.7, n);
      bool sky = vKind < .5, rock = vKind > .5 && vKind < 1.5, sun = vKind > 2.5;
      if (rock) n = normalize(vec3(n.xy*4.5, n.z));                                                     // 山压得薄，坡度照原来的算，明暗才分得开
      float up = clamp(n.y*.9 + .5, 0., 1.);                                                           // 朝上的坡被人摸亮了，朝下的凹处留着绿锈
      vec3 bare = sky ? vec3(.20, .105, .045) : rock ? vec3(.62, .36, .13) : vec3(.92, .6, .26), rust = vec3(.03, .105, .08)*(.5 + s.g);
      float green = sun ? 0. : rock ? smoothstep(.85, .45, up + (g.g - .5)*.9) : smoothstep(.5, .7, g.g*.6 + s.g*.4)*(sky ? .7 : .35);
      if (sky) { vec2 beam = vWorld.xy - vec2(.05, 1.69); albedo = bare*(.75 + .5*stripe(atan(beam.y, beam.x)*7.639, .5)); } else albedo = sun ? vec3(1., .7, .28) : bare*(.55 + .6*up);
      albedo = mix(albedo*(.8 + .4*s.r), rust, green*.9); metal = 1. - green*.75; rough = mix(sun ? .15 : .33, .75, green);
      if (vKind > 1.5 && !sun) {                                                                        // 祥云：一团一个卷
        vec2 c = vCurl - vec2(.18, .05); float coil = length(c)*3.4 - atan(c.y, c.x)*.15915, cut = stripe(coil, .2);
        albedo *= 1. - .72*cut; n = normalize(n + vec3(c/max(length(c), .05)*.55*(stripe(coil - .2, .2) - stripe(coil + .2, .2)), 0.));
      }
      n = rung(bumped(n, vWorld*4.7, .0012));
      float past = uRing - distance(vWorld, SEAT) + (g.r - .5)*.09 + (s.g - .5)*.03;
      door *= smoothstep(0., .035, past);
      if (!sky && past > .036) discard;                                                                // 让开以后只剩平的铜底当门，凸起的山不会盖住莲瓣
      glow += vec3(3.6, 1.5, .42)*exp(-pow(past/.028, 2.))*uDoor*step(.02, uRing);                      // 钟声的前沿：铜烧亮了再让开
    }`,
  }, [[0, 0, 0]]);

  // ---------------------------------------------------------- 撞木、亭子、灯笼
  const timber = wood({color: hex('#6a4226'), scale: 0.9, along: 'z'}), red = wood({color: hex('#6b2114'), scale: 0.5, along: 'y'});
  const log = put({geometry: new three.CylinderGeometry(0.105, 0.12, LOG, 48, 1).rotateX(Math.PI / 2), ...timber, surface: `${timber.surface}
    if (abs(vLocal.z) > ${(LOG / 2 - 0.001).toFixed(3)}) { float r = length(vLocal.xy)*70.; albedo = vec3(.42, .27, .15)*(.7 + .3*sin(r)); }`});
  const HOOPS = [0.05 - LOG / 2, -0.05, 1.2], KNOTS = [0, 1.25];
  const hoops = put({geometry: new three.CylinderGeometry(0.122, 0.122, 0.07, 48, 1, true).rotateX(Math.PI / 2), thin: true, ...cast({color: hex('#5b4a35'), scale: 3})}, ...HOOPS.map((): Spot => [[0, 0, 0]]));
  const ropes = put({geometry: new three.CylinderGeometry(0.014, 0.014, 1, 10), color: hex('#8a6d43'), roughness: 0.95, surface: 'albedo *= .6 + .5*stripe((vLocal.y*60. + atan(vLocal.z, vLocal.x)/6.283)*1., .45);'}, ...[0, 1, 2, 3].map((): Spot => [[0, 0, 0]]));
  put({geometry: new three.CylinderGeometry(0.17, 0.18, 4.4, 40), ...red}, [[-2.1, 2, -1.7]], [[2.1, 2, -1.7]], [[-2.1, 2, 2.1]], [[2.1, 2, 2.1]]);
  put({geometry: box(three), ...wood({color: hex('#4d2115'), scale: 0.4})},
    [[0, 3.42, 0], [4.8, 0.3, 0.26]], [[0, 3.46, 2.8], [4.8, 0.22, 0.2]], [[0, 3.46, 4.05], [4.8, 0.22, 0.2]], [[0, 3.25, -1.7], [4.8, 0.34, 0.2]], [[-2.1, 3.25, 1.2], [0.2, 0.34, 7.2]], [[2.1, 3.25, 1.2], [0.2, 0.34, 7.2]]);
  put({geometry: new three.TorusGeometry(0.13, 0.045, 14, 40), ...bronze}, [[0, 2.86, 0]], [[0, 3.07, 0], [1, 1, 1], [0, Math.PI / 2, 0]]);
  const slab = stone({color: hex('#5d5a58'), scale: 0.6});
  put({geometry: box(three, 5.6, 0.3, 9), ...slab, surface: `${slab.surface}
    vec2 q = vec2(vLocal.x*.9 + .5*mod(floor(vLocal.z*1.1), 2.), vLocal.z*1.1); albedo *= 1. - .6*max(stripe(q.x, .03), stripe(q.y, .035)); rough = .5;`}, [[0, -0.15, 0.6]]);
  put({geometry: box(three), ...red}, [[0, 0.75, -1.7], [4.2, 0.08, 0.08]], [[0, 0.4, -1.7], [4.2, 0.06, 0.06]], ...[-1.4, -0.7, 0, 0.7, 1.4].map((x): Spot => [[x, 0.38, -1.7], [0.06, 0.76, 0.06]]));
  const near = [...parts];
  put({geometry: new three.LatheGeometry(new three.SplineCurve([[0.08, -0.24], [0.17, -0.2], [0.23, -0.08], [0.23, 0.08], [0.17, 0.2], [0.08, 0.24]].map(([x, y]) => new three.Vector2(x, y))).getPoints(30), 128), thin: true, color: hex('#c98b4a'),
    surface: 'float rib = stripe(atan(vLocal.z, vLocal.x)*2.55, .08); glow = vec3(3.2, 1.5, .5)*(1. - .55*rib)*(.55 + .6*exp(-vLocal.y*vLocal.y*30.));'}, [[1.75, 2.62, 2.05]], [[-1.75, 2.62, -1.4], [0.9, 0.9, 0.9]], [[1.75, 2.62, -1.4], [0.9, 0.9, 0.9]]);
  SHAPES.forEach((_, shape) => put({geometry: createPeak(stage, shape, 200, 80), ...cliff}, ...RANGE.slice(1).filter(one => one[4] === shape).map(([x, z, w, h, , turn]): Spot => [[x + 8, -110, z - 30], [w * 1.3, h * 1.5 + 64, w * 1.3], [0, turn, 0]])));   // 亭子外头，天没亮时的远山，山脚在画面外
  const shadow = createShadow(stage, near, {center: [0, 1.5, 0], reach: 5, size: 1536, soft: 0.05});
  shadow.cover(...near);
  return {
    objects: [shadow.mesh, sky.mesh, ...parts.map(one => one.mesh)],
    update(path: Bell, t: number) {
      RING.uniforms.uRing.value = path.ringAt(t);
      RING.uniforms.uLoud.value = 0.34 * Math.exp(-Math.max(0, t - path.hit) * 0.9) * Number(t >= path.hit);
      relief.uniforms.uDoor!.value = path.road.open(RELIEF, t);
      // 撞木用四根绳吊着，前后荡时一直是平的
      const back = path.backAt(t), middle: V3 = [0, SEAT[1] + ROPE - Math.sqrt(ROPE * ROPE - back * back), SEAT[2] + 0.045 + LOG / 2 + back];
      log.place(0, middle); log.commit();
      HOOPS.forEach((z, i) => hoops.place(i, [0, middle[1], middle[2] + z])); hoops.commit();
      KNOTS.forEach((z, i) => [-1, 1].forEach((side, k) => {
        const low: V3 = [side * 0.115, middle[1], middle[2] + z], high: V3 = [side * 0.3, SEAT[1] + ROPE, SEAT[2] + 0.045 + LOG / 2 + z], [dx, dy, dz] = add(high, scale(low, -1));
        const long = Math.hypot(dx, dy, dz);
        ropes.place(i * 2 + k, mix3(low, high, 0.5), [1, long, 1], [Math.asin(dz / long), 0, -Math.atan2(dx, dy)]);
      }));
      ropes.commit();
      shadow.refresh();
    },
    dispose() { for (const part of [...parts, sky, shadow]) part.dispose(); },
  };
}

const cliff = {
  color: hex('#54504a'), roughness: 0.95,
  surface: /* glsl */ `{
    vec4 g = noiseOn(vWorld*.035, n), s = noiseOn(vWorld*.16, n);
    albedo *= .5 + .9*g.g; albedo = mix(albedo, vec3(.022, .045, .026)*(.6 + s.g), smoothstep(.5, .72, n.y + (s.g - .5)*.6));     // 缓的地方长松树
    vec3 face = n; n = bumped(n, vWorld*.16, .4);
    glow = albedo*uSunColor*.2*pow(max(dot(normalize(face + n*.4), normalize(vec3(-.8, .35, .1))), 0.), 1.5);            // 左半边天先亮：朝左的坡暖，背过去的那面沉在冷影里
  }`,
};

function createDawn(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed), {parts, add: put} = shelf(stage), sky = createSky(three, stage.noise, stage.air), [x, y, z] = HOME;
  const mountains = SHAPES.map((_, shape) => put({geometry: createPeak(stage, shape, 320, 150), ...cliff}, ...PEAKS.filter((__, i) => RANGE[i]![4] === shape)));
  // 山尖上的钟亭：柱子、翘檐、里头一点灯
  const eave = new three.ConeGeometry(1, 1, 4, 14).rotateY(Math.PI / 4), roof = eave.getAttribute('position');
  for (let i = 0; i < roof.count; i += 1) { const [a, b, c] = [roof.getX(i), roof.getY(i), roof.getZ(i)]; const far = Math.max(Math.abs(a), Math.abs(c)) / 0.707, corner = Math.min(Math.abs(a), Math.abs(c)) / 0.707; roof.setY(i, b - 0.22 * Math.sin(Math.PI * far) + 0.2 * corner ** 3); }
  eave.computeVertexNormals();
  const tiles = put({geometry: eave, ...clay({color: hex('#2b2a2c'), scale: 0.4})}, [[x, y + 3.35, z], [2.9, 1.5, 2.9], [0, 0.35, 0]]);
  const posts = put({geometry: box(three), ...clay({color: hex('#5a1f14'), scale: 0.4})},
    ...[0, 1, 2, 3].map((i): Spot => { const a = 0.35 + Math.PI / 4 + (i * Math.PI) / 2; return [[x + Math.sin(a) * 1.9, y + 1.4, z + Math.cos(a) * 1.9], [0.17, 2.8, 0.17], [0, 0.35, 0]]; }),
    [[x, y - 0.1, z], [3.6, 0.5, 3.6], [0, 0.35, 0]], [[x, y + 2.72, z], [3, 0.2, 3], [0, 0.35, 0]]);
  put({geometry: new three.SphereGeometry(0.17, 16, 12), color: [0, 0, 0], surface: 'glow = vec3(5., 2.4, .8);'}, [[x, y + 1.9, z]]);
  // 惊起来的鸟：一边一只翅膀
  const wing = new three.BufferGeometry();
  wing.setAttribute('position', new three.Float32BufferAttribute([0, 0, -0.16, 0, 0, 0.16, 0.5, 0.05, -0.03, 0.5, 0.05, -0.03, 0, 0, 0.16, 1, 0, 0.14], 3));
  wing.computeVertexNormals();
  const flock = Array.from({length: 34}, () => ({late: random() * 0.5, way: random() * 1.7 - 0.45, up: 2.4 + 3.4 * random(), fast: 8 + 7 * random(), beat: 13 + 5 * random(), size: 0.5 + 0.3 * random(), off: [random() * 5 - 2.5, random() * 2, random() * 5 - 2.5] as V3}));
  const wings = put({geometry: wing, thin: true, color: [0.03, 0.028, 0.03], roughness: 0.9}, ...flock.flatMap((): Spot[] => [[[0, 0, 0]], [[0, 0, 0]]]));
  const shadow = createShadow(stage, [...mountains, tiles, posts], {center: [x, y, z], reach: 12, size: 1024, soft: 0.02});
  shadow.cover(tiles, posts);
  return {
    objects: [shadow.mesh, sky.mesh, ...parts.map(one => one.mesh)],
    update(path: Bell, t: number) {
      flock.forEach((bird, i) => {
        const age = Math.max(0, t - path.hit - 1.6 - bird.late), far = bird.fast * age, flap = 0.2 + 0.75 * Math.sin(t * bird.beat + i), turn = bird.way - Math.PI / 2;
        const spot: V3 = [x + bird.off[0] + Math.sin(bird.way) * far, y + 3 + bird.off[1] + bird.up * age * (1 - 0.1 * age), z + bird.off[2] + Math.cos(bird.way) * far * 0.35], size = scale([1, 1, 1], bird.size * Number(age > 0));
        wings.place(i * 2, spot, size, [0, turn, flap]);
        wings.place(i * 2 + 1, spot, size, [0, turn + Math.PI, flap]);
      });
      wings.commit();
      shadow.refresh();
    },
    dispose() { for (const part of [...parts, sky, shadow]) part.dispose(); },
  };
}

export const world: World<Bell> = {
  story: {
    title: '晨钟', description: '撞木撞在铜钟上，钟声荡过铜浮雕，绿锈的山成了真山，镜头走进云海日出。',
    beats: [{id: 'hall', seconds: 2.2, label: '撞木往后荡，再撞向铜钟'}, {id: 'wake', seconds: 2.7, label: '钟声荡过浮雕，铜山成了真山'}, {id: 'dawn', seconds: 4, label: '走进云海日出，钟声推着云走'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['hall', 0], kind: 'cabin'}, {from: ['wake', 0.7], kind: 'field'}],
      layers: [{kind: 'air', from: ['hall', 0], to: ['wake', 0.7], gain: 0.4}, {kind: 'wind', from: ['wake', 0.2], to: ['dawn', 1], gain: 0.5}],
      hits: [
        {kind: 'slide', at: ['hall', 0.15], gain: 0.3}, {kind: 'whoosh', at: ['hall', 0.8], gain: 0.7},
        {kind: 'drum', at: ['wake', 0], gain: 1}, {kind: 'thud', at: ['wake', 0], gain: 1},
        ...[98, 196, 293.7].map((note, i) => ({kind: 'tine' as const, at: ['wake', 0.002 * i] as const, gain: 0.7 - 0.15 * i, note})),
      ],
      sprinkles: [], pads: [{from: ['wake', 0], to: ['dawn', 1], notes: [98, 146.8, 196, 246.9], gain: 0.8}],
    },
  },
  air, createPath,
  look: cinema<Bell>({
    grade: (t, path) => path.road.at(t).in === 'hall' ? base : {...base, exposure: 0.92, saturation: 1.16, contrast: 1.16, bloom: 0.34}, air,
    extras: stage => ({
      volume: createBillow<Bell>(stage, (path, t) => {
        if (path.road.at(t).in === 'hall') return {wind: [0, 0, 0]};
        const s = Math.max(0, t - path.hit - 1.4);
        return {wind: [-3.4, 0, 2.6], layer: {
          bottom: -16, top: 6, cover: 0.82, puff: 8, shift: [150, 40],
          ring: {at: HOME, radius: 4 + 26 * s, height: 8 * ease(0, 0.6, s) * (1 - 0.6 * ease(1.6, 3.6, s))},   // 钟声：一圈云从亭子往外推
        }};
      }),
    }),
  }),
  build(stage) {
    const sets = createSets(stage, {hall: createHall, dawn: createDawn});
    return {objects: [sets.group], update(path, t) { sets.show(path.road.at(t).in as 'hall' | 'dawn').update(path, t); }, resize: sets.resize, dispose: sets.dispose};
  },
};
