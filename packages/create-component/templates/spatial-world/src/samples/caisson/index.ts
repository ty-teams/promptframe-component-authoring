/**
 * 沉下去的墙：1944 年，诺曼底没有港口，就在英国把港口造好拖过去。镜头落到水线上停住，一幅画面同时看见两边：
 * 水上是一只越来越矮的混凝土箱子，水下是它十米深的肚子，慢慢坐到海底，砸起一圈泥沙。再从水里升起来，墙已经接成一长排，墙里头风平浪静。
 *
 * 适合：露在外面的一小截、藏在底下的一大截，两边要一眼看全的：码头、船、冰山、桥墩、水坝。别用：水下没有东西可看的。
 *
 * 几个亮点，都能单独拿走：
 *   停在水线上        stage/underwater.ts 写 edge，cameraAt 的 near 写 1.2；眼睛贴着浪高走，见 createPath 里的 afloat
 *   沉下去，坐到底     SINK 一条曲线：先慢后快，碰到底猛地停住；泥沙、镜头一颤、闷响都从 LANDED 算起
 *   箱子里挤出来的气   gushes：每一粒气泡只由时间决定，跳到哪一帧都一样
 *   沉箱、拖船、浮桥   caisson/port.ts
 */
import {createActing, createCrowd, type Acting} from '../../stage/actor';
import {createBillow, type Billow} from '../../stage/billow';
import {cinema, studio} from '../../stage/cinema';
import {createDust, puffed} from '../../stage/dust';
import {add, clamp01, curve, curve3, ease, hex, mix, scale, seededRandom, type V3} from '../../stage/maths';
import {person} from '../../stage/figure';
import {createPage} from '../../stage/page';
import {createSea, createSwell} from '../../stage/sea';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {createText} from '../../stage/text';
import {hourLight, type Timeline} from '../../stage/timeline';
import {createUnderwater, SUNK_GLSL} from '../../stage/underwater';
import type {Path, World} from '../../stage/types';
import {BOX, createPort} from './port';

const LONG = 12.4, DEEP = 10;
const swell = createSwell({height: 0.42, from: 215});

// ------------------------------------------------------------ 墙从 NEAR 起，沿着 ROW 往远处接，慢慢朝岸弯；SHORE 是朝岸的方向
const NEAR: V3 = [9.5, 0, -25], YAW = 0.42, ROW: V3 = [-Math.sin(YAW), 0, -Math.cos(YAW)], SHORE: V3 = [Math.cos(YAW), 0, -Math.sin(YAW)];
const wallAt = (i: number): {at: V3; yaw: number} => {
  let [at, yaw] = [add(NEAR, scale(ROW, BOX.long / 2)), YAW];
  for (let k = 0; k < i; k += 1) { const next = yaw - 0.055, step = (BOX.long + 5) / 2; at = add(at, [-(Math.sin(yaw) + Math.sin(next)) * step, 0, -(Math.cos(yaw) + Math.cos(next)) * step]); yaw = next; }
  return {at, yaw};
};
/** 第几秒箱底离海底几米 */
const LANDED = 7.1;
const lift = (t: number) => t < LANDED ? 4.4 * (1 - ((ease(3.9, LANDED + 1.4, t)) / ease(3.9, LANDED + 1.4, LANDED)) ** 1.25) : 0;

const EYE: [number, V3][] = [[0, [-9, 8.5, 15]], [2.2, [-5.5, 4.6, 7]], [4, [-3.4, 0, -1]], [6, [-2.2, 0, -3]], [8.9, [-0.8, 0, -4.6]], [10.4, [-7, 21, 6]], [LONG, [-24, 50, 26]]];
const LOOK: [number, V3][] = [[0, [1, 6, -40]], [2.2, [2, 2.6, -40]], [4, [1.6, -1.2, -40]], [8.9, [2.4, -1.3, -40]], [10.4, [6, 3, -60]], [LONG, [22, 2, -110]]];

/** 箱顶上的人，有他们才看得出箱子多大。顺着墙几米、朝岸几米、面朝哪、在干什么 */
const HANDS = ([[1.2, -5.6, -20, 'look'], [1.2, -2.2, 10, 'point'], [1.3, 1.5, 30, 'look'], [6.5, -6.4, -70, 'walk'], [14, -6.4, -80, 'look'], [24, -6.4, 200, 'walk']] as const).map(([along, toward, turn, job], i) => ({
  look: person('man', {as: 'soldier', height: 1.78 + 0.05 * Math.sin(i * 4)}), job, turn, at: add(add(NEAR, [0, BOX.high - DEEP + 0.27, 0]), add(scale(ROW, along), scale(SHORE, toward))),
}));

type Port = Path & {cast: Acting[]; weather(t: number): Billow; under(t: number): number};
function createPath(timeline: Timeline): Port {
  const pace = LONG / timeline.total, eyes = curve3(EYE.map(k => k[0]), EYE.map(k => k[1])), looks = curve3(LOOK.map(k => k[0]), LOOK.map(k => k[1]));
  const afloat = curve([0, 2.4, 4, 8.7, 9.3], [0, 0, 1, 1, 0]);
  const cameraAt = (now: number) => {
    const t = now * pace, eye = eyes(t), hold = afloat(t), hit = t > LANDED ? Math.exp(-(t - LANDED) * 3.4) * Math.sin((t - LANDED) * 34) : 0;
    eye[1] = mix(eye[1], 0.06 + swell.heightAt(eye[0], eye[2], now) * 0.6, hold) + 0.05 * hit;
    return {eye, look: looks(t), up: [0.02 * hold * Math.sin(t * 1.1) + 0.006 * hit, 1, 0] as V3, fov: mix(48, 62, ease(1, 4, t)), near: 1.2, far: 9000};
  };
  return {
    timeline, cameraAt, cast: HANDS.map(({look, job, turn, at}) => createActing(timeline, look, [
      {beat: 'tow', at: 0, go: at, turn, ...(job === 'point' ? {right: {to: add(at, [3, -6, 12]), hand: 'point' as const}} : {})},
      ...(job === 'walk' ? [{beat: 'tow', at: 0.05, go: add(at, scale(ROW, 9)), takes: 9}] : []),
    ])), subjectAt: () => add(NEAR, [0, 2, 0]),
    under: t => { const h = cameraAt(t).eye[1]; return 1 - clamp01((h - 0.1) / 1.4); },
    lightAt: () => ({...hourLight(8.4, -62), bounce: [0.06, 0.12, 0.13]}),
    weather: () => ({wind: [3, 0, 2], layer: {bottom: 620, top: 1500, cover: 0.5, puff: 300, patchy: 1, shift: [900, 2200]}}),
  };
}

const lattice = (() => { const random = seededRandom(77); return Array.from({length: 4096}, random); })();
const value = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [ease(0, 1, x - i), ease(0, 1, y - j)], at = (a: number, b: number) => lattice[(a & 63) * 64 + (b & 63)]!;
  return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
};
const rough = (x: number, y: number) => value(x, y) * 0.6 + value(x * 2.1 + 5, y * 2.1) * 0.27 + value(x * 4.3, y * 4.3 + 9) * 0.13;
/** 海底：近处平，朝岸慢慢升成沙滩，再往上是长草的坡 */
const groundAt = (x: number, z: number) => {
  const q = (x - NEAR[0]) * SHORE[0] + (z - NEAR[2]) * SHORE[2], bluff = ease(690, 860, q + 90 * (rough(x / 260, z / 260) - 0.5));
  return -DEEP + (DEEP + 3) * ease(160, 700, q) + 0.5 * (rough(x / 7, z / 7) - 0.5) * (q < 120 ? 1 : 0) + bluff * (26 + 40 * rough(x / 400 + 7, z / 400));
};

const air = {haze: 1 / 5200, veil: 0.45, disc: 1, stars: 0, thick: 700};
export const world: World<Port> = {
  story: {
    title: '沉下去的墙', description: '1944 年，诺曼底没有港口，就把港口拖过去。镜头停在水线上，看一只六十米长的混凝土箱子坐到海底，接成一道墙。',
    beats: [{id: 'tow', seconds: 3.8, label: '拖船把它拖到地方'}, {id: 'sink', seconds: 5, label: '停在水线上，看它坐到海底'}, {id: 'wall', seconds: 3.6, label: '升起来，墙接成一长排'}],
    words: {title: '人工港', sub: '1944 年 6 月  诺曼底', above: '水上\n一道墙', below: '水下\n十米深', last: '没有港口，就把港口拖过去'}, narration: [],
    sound: {
      spaces: [{from: ['tow', 0], kind: 'field'}],
      layers: [
        {kind: 'sea', from: ['tow', 0], to: ['wall', 1], gain: 0.75}, {kind: 'breeze', from: ['tow', 0], to: ['tow', 1], gain: 0.25}, {kind: 'breeze', from: ['wall', 0], to: ['wall', 1], gain: [0.2, 0.7], follow: 0.4},
        {kind: 'deep', from: ['tow', 0.86], to: ['wall', 0.06], gain: 0.75}, {kind: 'gurgle', from: ['sink', 0.04], to: ['sink', 0.72], gain: [0.9, 2.2]}, {kind: 'gurgle', from: ['sink', 0.72], to: ['wall', 0.05], gain: [1.1, 0.3]},
        {kind: 'rapids', from: ['sink', 0, LANDED - 4], to: ['wall', 0, 0.3], gain: [0.55, 0.04], pitch: [[['sink', 0.6], 0.34], [['wall', 0.1], 0.22]]},   // 泥沙翻起来，慢慢落定
      ],
      hits: [
        {kind: 'swish', at: ['tow', 0, 3.35], gain: 0.9}, {kind: 'creak', at: ['sink', 0, 0.5], gain: 0.5, size: 12}, {kind: 'creak', at: ['sink', 0, 2.1], gain: 0.6, size: 14},
        {kind: 'slump', at: ['sink', 0, LANDED - 3.8], gain: 0.55, size: 20, space: 'under'},   // 坐实了，不是炸了：一下闷的，别再叠鼓和爆炸
        {kind: 'breach', at: ['wall', 0, 0.22], gain: 0.4}, {kind: 'whoosh', at: ['wall', 0, 0.9], gain: 0.4},
      ],
      sprinkles: [{kind: 'bubbles', from: ['sink', 0.08], to: ['sink', 0.7], perSecond: 9, gain: 0.35}],
      pads: [{from: ['tow', 0], to: ['sink', 0.05], notes: [73.4, 146.8, 220], gain: 0.4}, {from: ['sink', 0], to: ['sink', 1], notes: [73.4, 110, 146.8], gain: 0.5}, {from: ['wall', 0], to: ['wall', 1], notes: [98, 196, 293.7, 392, 493.9], gain: 0.7}],
    },
  },
  air, createPath,
  look: cinema<Port>({
    grade: (t, path) => { const under = path.under(t); return {...studio, exposure: mix(1, 1.12, under), bloomFrom: 1.5, bloom: 0.28, contrast: 1.12, vignette: 0.24, saturation: 1.04, shutter: 0.42, contact: 0.6}; }, air,
    extras: stage => ({volume: createUnderwater<Port>(stage, {swell, clear: 26, edge: 0.022, above: createBillow<Port>(stage, (path, t) => path.weather(t))})}),
  }),
  build(stage) {
    const {three, words} = stage, random = seededRandom(stage.seed), sky = createSky(three, stage.noise, stage.air);
    const sea = createSea(stage, {swell, boats: 2, clouds: true, under: true, deep: [0.006, 0.034, 0.042]});
    const PIERS = 2, SPANS = 24, port = createPort(stage, {boxes: 11, ships: 9, spans: PIERS * SPANS, trucks: 14});

    // ------------------------------------------------------------ 海底、沙滩、草坡
    const lines = (start: number, low: number, high: number, step: number, grow: number) => { const [more, less] = [[start], [] as number[]]; for (let [at, s] = [start, step]; at < high; s *= grow) more.push((at += s)); for (let [at, s] = [start, step]; at > low; s *= grow) less.unshift((at -= s)); return [...less, ...more]; };
    const [columns, rows] = [lines(0, -1800, 2600, 0.7, 1.045), lines(-22, -3000, 900, 0.7, 1.04)], ground: number[] = [], faces: number[] = [];
    rows.forEach((z, j) => columns.forEach((x, i) => { ground.push(x, groundAt(x, z), z); if (i && j) { const k = j * columns.length + i, m = k - columns.length; faces.push(k, m, k - 1, k - 1, m, m - 1); } }));
    const shape = new three.BufferGeometry();
    shape.setAttribute('position', new three.Float32BufferAttribute(ground, 3));
    shape.setIndex(faces);
    shape.computeVertexNormals();
    const land = createSolids(stage, {geometry: shape, color: hex('#b7a585'), roughness: 0.95, surface: /* glsl */ `{
      vec4 g = noiseOn(vWorld*.16, n), f = noiseOn(vWorld*1.3, n), w = noiseOn(vWorld*.006, n);
      if (vWorld.y < .4) {
        float wave = sin(vWorld.x*4.2 + vWorld.z*1.7 + 9.*g.r + 2.5*g.g);
        albedo *= .5*(.72 + .34*g.g + .1*wave + .25*(f.b - .5)); n = leaned(n, vWorld, vec3(.12, 0., .05)*cos(vWorld.x*4.2 + vWorld.z*1.7 + 9.*g.r + 2.5*g.g)); n = bumped(n, vWorld*1.3, .03);
      } else {
        vec3 leaf = mix(vec3(.035, .062, .016), vec3(.11, .125, .036), smoothstep(.35, .65, w.g))*(.6 + .8*g.g);
        albedo = mix(albedo*(.85 + .3*g.g), leaf, smoothstep(4., 9., vWorld.y + 5.*(g.r - .5)));
      }
    } ${SUNK_GLSL}`});
    land.place(0, [0, 0, 0]);
    land.commit();

    // ------------------------------------------------------------ 已经坐好的墙、墙里的船、通到岸上的浮桥
    for (let i = 1; i < 11; i += 1) { const {at, yaw} = wallAt(i); port.boxes.place(i, add(at, [0, -DEEP + 0.2 * Math.sin(i * 3), 0]), [1, 1, 1], [0.004 * Math.sin(i * 5), yaw, 0.006 * Math.sin(i * 2)]); }
    const inside = (along: number, toward: number): V3 => add(add(NEAR, scale(ROW, along)), scale(SHORE, toward));
    const ships = ([[110, 120, 0.5], [230, 170, 0.9], [170, 260, 2.4], [330, 130, 0.45], [60, 250, 0.3], [420, 230, 1.1], [300, 330, 2.9], [520, 160, 0.2], [30, 390, 1.6]] as const).map(([a, b, turn]) => ({at: inside(a, b), turn: turn + YAW}));
    const piers = Array.from({length: PIERS * SPANS}, (_, i) => ({at: inside(150 + 150 * Math.floor(i / SPANS) + 5 * Math.sin(i * 0.3), 140 + (i % SPANS) * 24.4), turn: YAW - Math.PI / 2 + 0.06 * Math.cos(i * 0.3)}));
    piers.forEach(({at, turn}, i) => port.spans.place(i, add(at, [0, Math.max(0, groundAt(at[0], at[2]) + 0.6), 0]), [1, 1, 1], [0, turn, 0]));
    port.spans.commit();

    // ------------------------------------------------------------ 缆绳：箱角连到拖船，另一根斜着钉到海底
    const cable = (from: V3, to: V3, sag: number, thick: number) => new three.TubeGeometry(new three.CatmullRomCurve3(Array.from({length: 13}, (_, i) => { const u = i / 12; return new three.Vector3(mix(from[0], to[0], u), mix(from[1], to[1], u) - sag * 4 * u * (1 - u), mix(from[2], to[2], u)); })), 48, thick, 8);
    const anchor: V3 = [-7.4, -DEEP + 0.1, -8.5], corner = add(NEAR, add(scale(ROW, 3), scale(SHORE, -8.4))), REST = 0.9;   // 箱角的系缆桩，坐到底以后离水面 .9 米
    const chain = createSolids(stage, {geometry: cable(add(corner, scale(anchor, -1)), [0, 0, 0], 0.4, 0.045), color: hex('#3c372d'), roughness: 0.8, surface: /* glsl */ `{ float twist = sin(vLocal.y*26. + vLocal.x*30.); albedo *= .75 + .4*twist*twist; } ${SUNK_GLSL}`});
    const TUG_YAW = 0.95, tugAt = (t: number): [number, number] => [-27 - Math.sin(TUG_YAW) * t * 1e-3, -38 - Math.cos(TUG_YAW) * t * 1e-3], hook: V3 = [-27 + Math.sin(TUG_YAW) * 8.6, 2.7, -38 + Math.cos(TUG_YAW) * 8.6];
    const line = createSolids(stage, {geometry: cable(add(add(corner, [0, 1, 0]), [-hook[0], 0, -hook[2]]), [0, 0, 0], 0.12, 0.05), color: hex('#6e6048'), roughness: 0.9});

    // ------------------------------------------------------------ 气泡：水进去，气出来，贴着箱子往上冒
    const GAS = 1500, gushes = Array.from({length: GAS}, (_, i) => {
      const front = random() < 0.45, along = random(), valve = (Math.floor(random() * 6) * 8.8 + 8.5) + (random() - 0.5) * 1.2;
      const from = front ? add(NEAR, add(scale(SHORE, [-4.5, 0, 4.5][Math.floor(random() * 3)]! + (random() - 0.5)), scale(ROW, -0.3 - random() * 0.5))) : add(NEAR, add(scale(ROW, valve), scale(SHORE, -BOX.wide / 2 - 0.4 - random() * 0.7)));
      return {from, low: front ? 7.6 : 4.1, born: 4 + 5.2 * ((i + random()) / GAS) ** 0.85, size: 0.05 + 0.24 * random() ** 3, fast: 1.5 + 1.3 * random(), sway: random() * 6.28, along};
    });
    const bubbles = createSolids(stage, {geometry: new three.IcosahedronGeometry(1, 2), count: GAS, color: [0.1, 0.12, 0.12], roughness: 0.15, surface: /* glsl */ `{
      float rim = pow(1. - abs(dot(n, normalize(cameraPosition - vWorld))), 1.6); albedo = vec3(.02); glow = (vec3(.10, .30, .27) + vec3(.5, .8, .74)*rim + vec3(.5)*smoothstep(.75, 1., n.y))*uSunColor.g*.34*exp(vWorld.y*.05); }`});
    const silt = createDust(stage, {count: 420, color: [0.085, 0.15, 0.115], each: (i, t, dice) => {
      const front = i % 5 < 2, edge = front ? scale(SHORE, BOX.wide / 2) : scale(ROW, BOX.long / 2 - 4), at = front ? add(NEAR, [0, -DEEP, 0]) : add(NEAR, add(scale(ROW, BOX.long / 2), add(scale(SHORE, -BOX.wide / 2), [0, -DEEP, 0])));
      const one = puffed({at, when: LANDED - 0.06 + 0.4 * dice[2] ** 2, size: 7 + 4 * dice[0], edge, last: 6, much: 0.34}, t, dice);
      return one && {...one, at: add(one.at, [0, 0.5 * Math.sin(dice[0] * 40), 0]), size: one.size * (0.7 + 0.9 * dice[3])};
    }});

    // 从阀门挤出来的气翻成一团团白，冲到水面摊开
    const boil = createDust(stage, {count: 220, color: [0.3, 0.5, 0.46], each: (i, t, [a, b, c, d]) => {
      const born = 4.1 + 4.6 * a, age = t - born, last = 1.7 + 0.9 * b, one = gushes[Math.floor(c * GAS)]!, y = one.low - DEEP + lift(born) + 2.4 * age, u = age / last;
      if (u <= 0 || u >= 1) return;
      return {at: add(one.from, [(d - 0.5) * 1.6 * u - 0.5 * u, Math.min(y, -0.25), (b - 0.5) * 1.6 * u + 0.5 * u]), size: 0.35 + 1.15 * u, thick: 0.3 * ease(0, 0.12, u) * (1 - u), wide: y > -0.4 ? 1.8 : 0.9};
    }});

    const shadow = createShadow(stage, [port.boxes, port.tug], {center: add(NEAR, scale(ROW, 28)), reach: 74, size: 3072, soft: 0.012});
    shadow.cover(port.boxes, port.tug, land, sea, silt, boil);

    const crew = createCrowd(stage, HANDS.map(one => one.look)), aboard = new three.Group();
    aboard.add(...crew.groups);

    const page = createPage(three), white = hex('#ffffff'), ink = hex('#f3f6f4');
    const say = (text: string, size: number, x: number, y: number, family: 'title' | 'sans' = 'title') => page.add(createText(three, {text, size, color: family === 'title' ? white : ink, family, weight: 500, spacing: family === 'title' ? 3 : 2}), x, y);
    const [title, sub, above, below, last] = [say(words.title ?? '', 92, 84, 142), say(words.sub ?? '', 25, 90, 186, 'sans'), say(words.above ?? '', 58, 1034, 108), say(words.below ?? '', 58, 1034, 584), say(words.last ?? '', 58, 84, 150)];
    return {
      objects: [shadow.mesh, sky.mesh, land.mesh, sea.mesh, chain.mesh, line.mesh, aboard, bubbles.mesh, silt.mesh, boil.mesh, ...port.all.map(one => one.mesh), page.group],
      update(path, now) {
        const t = (now * LONG) / path.timeline.total, up = lift(t), bob = up > 0 ? swell.heightAt(NEAR[0], NEAR[2] - 20, now, 30) * 0.5 * Math.min(1, up) : 0, first = wallAt(0);
        port.boxes.place(0, add(first.at, [0, -DEEP + up + bob, 0]), [1, 1, 1], [0.012 * Math.sin(Math.min(1, up / 3) * Math.PI) + 0.004 * bob, first.yaw, 0.006 * Math.sin(now * 0.7) * Math.min(1, up)]);
        port.boxes.commit();
        aboard.position.y = up + bob;
        aboard.updateMatrixWorld();
        crew.pose(path.cast, now, path.cameraAt(now));
        const post = REST + up + bob, tug = swell.ride(tugAt, 27, now);
        chain.place(0, anchor, [1, (post - anchor[1]) / -anchor[1], 1]);
        line.place(0, add(hook, [0, tug.at[1], 0]), [1, post - hook[1] - tug.at[1], 1]);
        chain.commit(); line.commit();
        port.tug.place(0, tug.at, [1, 1, 1], tug.turn);
        port.tug.commit();
        ships.forEach(({at, turn}, i) => port.fleet.place(i, [at[0], 0.25 * Math.sin(now * 0.8 + i * 2), at[2]], [1, 1, 1], [0, turn, 0.008 * Math.sin(now * 0.7 + i)]));
        port.fleet.commit();
        for (let i = 0; i < 14; i += 1) { const pier = i % 2, far = (i * 43 + now * 7) % (SPANS * 24), k = Math.min(SPANS - 1, Math.floor(far / 24)), span = piers[pier * SPANS + k]!, along = far - k * 24 - 12; port.trucks.place(i, add(span.at, [-Math.sin(span.turn) * along, 2.75 + Math.max(0, groundAt(span.at[0], span.at[2]) + 0.6), -Math.cos(span.turn) * along]), [1, 1, 1], [0, span.turn, 0]); }
        port.trucks.commit();
        gushes.forEach((one, i) => {
          const age = t - one.born, y = one.low - DEEP + lift(one.born) + one.fast * age;
          if (age < 0 || y > -0.1) return bubbles.place(i, [0, -900, 0], [0.001, 0.001, 0.001]);
          const big = one.size * (0.6 + 0.5 * Math.min(1, age)) * Math.min(1, age * 8), way = 0.1 * age + 0.16 * Math.sin(age * 5 + one.sway);
          bubbles.place(i, add(one.from, [way * Math.cos(one.sway), y, way * Math.sin(one.sway)]), [big * 1.25, big * 0.8, big * 1.25]);
        });
        bubbles.commit();
        silt.update(t);
        boil.update(t);
        sea.update({boats: [{track: tugAt, length: 27, beam: 7.4}, {track: when => [first.at[0] + ROW[0] * when * 1e-3, first.at[2] + ROW[2] * when * 1e-3], length: BOX.long, beam: BOX.wide}], weather: path.weather(now)}, now);
        shadow.refresh();
        title.rise((t - 0.35) / 1.1, (t - 2.5) / 0.5); sub.rise((t - 0.8) / 0.9, (t - 2.55) / 0.45);
        above.rise((t - 4.5) / 0.9, (t - 8.5) / 0.45); below.rise((t - 5.5) / 0.9, (t - 8.55) / 0.45);
        last.rise((t - 10) / 1.2);
        page.follow(path.cameraAt(now));
      },
      dispose() { for (const part of [sky, sea, land, chain, line, bubbles, silt, boil, crew, shadow, page, ...port.all]) part.dispose(); },
    };
  },
};
