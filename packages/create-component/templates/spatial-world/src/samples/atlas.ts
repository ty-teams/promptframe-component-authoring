/**
 * 纸上出海：桌上一张海图，画在上面的小船先站起来，海水从它脚下漫开，等高线长成山；船从岛前开过去，然后整片海又收回纸上，只剩一汪水和那条船。
 *
 * 图纸变实景、实景收回图纸，看这一份。变的本事都在 stage/chart.ts，这里给它一座岛（landAt）和岛上真实的样子（GROUND）。
 * 哪里值得照着做：从船开始变，观众先认得一样东西；REACH 和镜头离船的距离是两张按倍数走的表，地平线进画面之前海已经铺过了桌子；
 *   屋里的灯和外面的太阳在同一边，换光的时候影子不跳；收回来留一百多米没收干净，最后一眼停在那一汪活的海上。
 * 换成别的：登山地图、古城的沙盘、园区的规划图，换 landAt、GROUND 和站起来的那样东西。
 */
import type * as THREE from 'three';
import {createBillow} from '../stage/billow';
import {CHART_GLSL, createChart, type Spread} from '../stage/chart';
import {cinema, studio} from '../stage/cinema';
import {add, clamp01, curve, curve3, ease, hex, mix, mix3, scale, seededRandom, type V3} from '../stage/maths';
import {createSea, createSwell} from '../stage/sea';
import {createSky} from '../stage/sky';
import {createShadow, createSolids, type Matter, type Solids} from '../stage/solids';
import {cast, lacquer, wood} from '../stage/surfaces';
import {createText} from '../stage/text';
import {hourLight, sunAt, tilted, type Timeline} from '../stage/timeline';
import type {Light, Path, World} from '../stage/types';

const swell = createSwell({height: 0.7, from: 110});
/** 图上一米是 2000 米 */
const TIMES = 2000;

// ------------------------------------------------------------ 岛：一条主脊，南边一个湾，东边一道岬角
const lattice = (() => { const random = seededRandom(77); return Array.from({length: 4096}, random); })();
const value = (x: number, y: number) => {
  const [i, j] = [Math.floor(x), Math.floor(y)], [u, v] = [ease(0, 1, x - i), ease(0, 1, y - j)];
  const at = (a: number, b: number) => lattice[(a & 63) * 64 + (b & 63)]!;
  return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
};
const rough = (x: number, y: number) => value(x, y) * 0.52 + value(x * 2.1 + 5, y * 2.1) * 0.27 + value(x * 4.3, y * 4.3 + 9) * 0.14 + value(x * 8.9 + 3, y * 8.9) * 0.07;
/** 一个鼓包：中心 1，到 r 是 0，再往外是负的 */
const mound = (x: number, z: number, [cx, cz]: [number, number], [rx, rz]: [number, number], turn: number) => {
  const [dx, dz] = [x - cx, z - cz], [c, s] = [Math.cos(turn), Math.sin(turn)];
  return 1 - Math.hypot((dx * c + dz * s) / rx, (dz * c - dx * s) / rz);
};
const CAPE: [number, number] = [520, 118];
const landAt = (x: number, z: number) => {
  const [wx, wz] = [x + 170 * (rough(x / 260, z / 260 + 3) - 0.5), z + 170 * (rough(x / 260 + 7, z / 260) - 0.5)];
  const main = mound(wx, wz, [-10, -190], [560, 330], -0.12), cape = mound(wx, wz, [390, 40], [230, 90], 0.32), bay = Math.max(0, mound(wx, wz, [70, 150], [250, 170], 0.1));
  const isles = Math.max(mound(wx, wz, [-560, 330], [120, 70], 0.5), mound(wx, wz, [-700, 260], [60, 42], 0.2), mound(wx, wz, [690, -300], [110, 80], -0.4));
  const shape = Math.max(main - bay * 0.9, cape * 0.42, isles * 0.16);
  if (shape <= 0) return Math.max(-46, 150 * shape - 14 * ease(0, -0.1, shape));
  // 大的山脊，再加一道道沟
  const ridge = 1 - Math.abs(2 * rough(x / 330 + 2, z / 330 + 8) - 1), gully = 1 - Math.abs(2 * rough(x / 105 + 11, z / 105 + 4) - 1);
  return 11 * ease(0, 0.06, shape) + 290 * Math.max(0, shape - 0.05) ** 1.25 * (0.34 + 0.98 * ridge ** 2 + 0.24 * (gully ** 1.6 - 0.4));
};
const GROUND = /* glsl */ `{
  vec4 g = noiseOn(vWorld*.0047, n), f = noiseOn(vWorld.yzx*.019, n), s = noiseOn(vWorld*.13, n);
  float steep = 1. - normalize(vec3(-vLand.y, 1., -vLand.z)).y, high = vHigh + (g.g - .5)*60.;
  vec3 grass = mix(vec3(.035, .062, .012), vec3(.125, .145, .035), f.g*.6 + g.g*.4)*(.6 + .8*s.g), stone_ = mix(mix(vec3(.13, .085, .05), vec3(.30, .23, .15), f.b*.5 + g.b*.5), grass, .3)*(.65 + .7*s.g);
  albedo = mix(grass, stone_, smoothstep(.5, .66, steep + (f.g - .5)*.36 + smoothstep(150., 250., high)*.24));
  albedo = mix(vec3(.50, .43, .31)*(.8 + .4*s.r), albedo, smoothstep(2.4, 5.5, vHigh + (f.g - .5)*3.));
  albedo *= mix(.55, 1., smoothstep(-1., 1.4, vHigh));
  rough = .92; n = bumped(bumped(bumped(n, vWorld*.0083, 11.), vWorld.yzx*.031, 2.2), vWorld*.13, .8);
}`;

// ------------------------------------------------------------ 路线
const boat = (t: number): [number, number] => [-150 + 7.5 * t, 455 - 1.2 * t];
type Voyage = Path & {spreadAt(t: number): Spread; upAt(t: number): number; dayAt(t: number): number; farAt(t: number): number};
const logs = (times: number[], values: number[]) => { const f = curve(times, values.map(Math.log)); return (t: number) => Math.exp(f(t)); };
/** 屋里：左前方一盏灯。太阳也在同一边 */
const lamp: Light = {sun: sunAt(40, -52), sunColor: [2.0, 1.5, 0.95], zenith: [0.07, 0.085, 0.12], horizon: [0.15, 0.15, 0.16], glow: [0, 0, 0], fog: 0};
const day = hourLight(8.6, -56);

const createPath = (timeline: Timeline): Voyage => {
  const pace = timeline.total / 10, at = (list: number[]) => list.map(t => t * pace);
  const reach = logs(at([0, 1.15, 1.6, 2.1, 2.95, 3.3, 3.7, 6.0, 6.55, 7.1, 7.7, 8.3, 10]), [0.5, 0.5, 80, 400, 1500, 6000, 60000, 60000, 7000, 1500, 400, 175, 150]);
  const far = logs(at([0, 1.2, 2.6, 3.7, 4.5, 5.5, 6.3, 7.4, 8.4, 10]), [2350, 1850, 1000, 185, 132, 150, 480, 1750, 720, 235]);
  const high = curve(at([0, 1.2, 2.6, 3.2, 3.7, 4.5, 5.5, 6.3, 7.4, 8.4, 10]), [60, 56, 38, 23, 8, 2.5, 8, 33, 52, 43, 36]);
  const round = curve(at([0, 1.2, 2.6, 3.7, 4.5, 5.5, 6.3, 7.4, 8.4, 10]), [-14, -10, -2, 14, 26, 34, 28, 8, 14, 33]);
  const look = curve3(at([0, 1.2, 2.6, 3.7, 4.5, 5.5, 6.3, 7.4, 8.4, 10]), [[40, 0, 40], [0, 0, 90], [40, 20, -250], [2, 17, -10], [14, 19, -4], [6, 20, -8], [0, 10, -20], [60, 0, -300], [0, 6, -20], [0, 9, 0]]);
  const fov = curve(at([0, 2.6, 4.5, 6.3, 8.4, 10]), [36, 38, 46, 42, 36, 32]);
  // 头两行看着图的中间，后面的 look 都是相对船写的
  const withBoat = curve(at([0, 1.2, 2.6]), [0, 0.35, 1]);
  const dayAt = (t: number) => ease(Math.log(150), Math.log(4000), Math.log(reach(t)));
  return {
    timeline, dayAt, farAt: far,
    spreadAt: t => ({at: boat(t), reach: reach(t) < 1 ? 0 : reach(t)}),
    upAt: t => Math.max(ease(1.15 * pace, 2 * pace, t), 0),
    cameraAt(t) {
      const [x, z] = boat(t), w = clamp01(withBoat(t)), to = add(look(t), [x * w, 0, z * w]);
      const [e, a, d] = [(high(t) * Math.PI) / 180, (round(t) * Math.PI) / 180, far(t)];
      const eye = add(to, [d * Math.cos(e) * Math.sin(a), d * Math.sin(e), d * Math.cos(e) * Math.cos(a)]);
      return {eye, look: to, up: tilted(eye, to, 0), fov: fov(t), near: Math.max(0.4, d * 0.02), far: 30000};
    },
    lightAt(t) {
      const u = dayAt(t);
      return {sun: mix3(lamp.sun, day.sun, u), sunColor: mix3(lamp.sunColor, day.sunColor, u), zenith: mix3(lamp.zenith, day.zenith, u), horizon: mix3(lamp.horizon, day.horizon, u), glow: mix3(lamp.glow, day.glow, u), fog: 0};
    },
    subjectAt: t => [boat(t)[0], 14, boat(t)[1]],
  };
};
const air = {haze: 1 / 16000, veil: 0.5, disc: 1, stars: 0};

export const world: World<Voyage> = {
  story: {
    title: '纸上出海', description: '桌上一张海图，小船站了起来，海水漫开，等高线长成山。开过去看一眼，整片海又收回纸上。',
    beats: [{id: 'desk', seconds: 1.2, label: '桌上的海图'}, {id: 'grow', seconds: 2.6, label: '船站起来，水漫开，山长出来'}, {id: 'sail', seconds: 2.4, label: '从岛前开过去'}, {id: 'fold', seconds: 2.1, label: '收回桌上'}, {id: 'pool', seconds: 1.7, label: '纸上剩一汪海'}],
    words: {place: '鲸尾岛'}, narration: [],
    sound: {
      spaces: [{from: ['desk', 0], kind: 'hall'}, {from: ['grow', 0.6], kind: 'field'}, {from: ['fold', 0.5], kind: 'hall'}],
      layers: [{kind: 'air', from: ['desk', 0], to: ['grow', 0.3], gain: 0.35}, {kind: 'waves', from: ['grow', 0.15], to: ['fold', 0.5], gain: 0.85}, {kind: 'wind', from: ['grow', 0.4], to: ['fold', 0.4], gain: 0.4, follow: 0.4}, {kind: 'waves', from: ['fold', 0.5], to: ['pool', 1], gain: 0.22}, {kind: 'air', from: ['fold', 0.5], to: ['pool', 1], gain: 0.3}],
      hits: [{kind: 'paper', at: ['desk', 0.35], gain: 0.4}, {kind: 'fold', at: ['grow', 0.02], gain: 0.6}, {kind: 'whoosh', at: ['grow', 0.3], gain: 0.7}, {kind: 'whoosh', at: ['fold', 0.12], gain: 0.7}, {kind: 'paper', at: ['fold', 0.75], gain: 0.55}],
      sprinkles: [], pads: [{from: ['desk', 0], to: ['grow', 0.3], notes: [130.8, 196], gain: 0.4}, {from: ['grow', 0.2], to: ['fold', 0.4], notes: [130.8, 196, 261.6, 392], gain: 0.85}, {from: ['fold', 0.4], to: ['pool', 1], notes: [130.8, 220, 329.6], gain: 0.5}],
    },
  },
  air, createPath,
  look: cinema<Voyage>({
    grade: (t, path) => { const out = path.dayAt(t); return {...studio, exposure: mix(0.95, 0.98, out), bloomFrom: 1.5, bloom: 0.25, contrast: 1.12, vignette: mix(0.34, 0.2, out), saturation: 1.04, shutter: 0.4, contact: 0.7}; },
    air,
    extras: stage => ({
      volume: createBillow<Voyage>(stage, (path, t) => ({wind: [5, 0, 2], layer: {bottom: 760, top: 1500, cover: 0.5 * path.dayAt(t), puff: 210, patchy: 1, shift: [600, -900]}})),
      focus: (path, t) => ({distance: path.farAt(t), blur: 0.75 * (1 - path.dayAt(t))}),
      follow: (path, t) => ({at: [boat(t)[0], 14, boat(t)[1]], radius: 44}),
    }),
  }),

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const sky = createSky(three, stage.noise, stage.air);
    const chart = createChart(stage, {landAt, sheet: [2200, 1560], every: 20, ground: GROUND, rose: [-690, 560]});
    const parts: Solids[] = [];
    type Spot = [at: V3, size?: V3, turn?: V3];
    /** 实景里的东西。ink：没变真的时候，这里落了多少墨 */
    const real = (matter: Matter, ink: string, ...spots: Spot[]) => {
      const part = createSolids(stage, {...matter, count: spots.length, uniforms: chart.uniforms, declare: `${CHART_GLSL} ${matter.declare ?? ''}`, surface: `${matter.surface ?? ''}; { float real = grownAt(vWorld.xz).y; inked(albedo, rough, ${ink}, real); }`});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      parts.push(part);
      return part;
    };

    // ------------------------------------------------------------ 岛上：树、湾里的几间屋、岬角的灯塔。跟着地一起长高
    const grown: {part: Solids; spots: Spot[]}[] = [];
    const planted = (matter: Matter, ink: string, spots: Spot[]) => { grown.push({part: real(matter, ink, ...spots), spots}); };
    const trees: Spot[] = [];
    for (let i = 0; trees.length < 2600 && i < 60000; i += 1) {
      const [x, z] = [-620 + 1260 * random(), -520 + 760 * random()], y = landAt(x, z), steep = Math.hypot(landAt(x + 6, z) - y, landAt(x, z + 6) - y) / 6;
      if (y < 7 || y > 150 || steep > 0.75 || value(x / 90, z / 90 + 20) < 0.42) continue;
      const r = 2.6 + 3.4 * random();
      trees.push([[x, y, z], [r, r * (0.9 + 0.5 * random()), r], [0, random() * 6, 0]]);
    }
    planted({geometry: new three.IcosahedronGeometry(1, 2).translate(0, 0.55, 0), color: hex('#33502a'), roughness: 0.95, surface: '{ vec4 g = noiseOn(vWorld*.3, n); albedo *= (.4 + 1.1*g.g)*(.6 + .7*vPick.x); n = bumped(n, vWorld*.3, .9); }'}, '.15', trees);
    const homes: Spot[] = [];
    for (let i = 0; homes.length < 26 && i < 9000; i += 1) {
      const [x, z] = [-160 + 460 * random(), -60 + 260 * random()], y = landAt(x, z);
      if (y < 5 || y > 34 || homes.some(([p]) => Math.hypot(p[0] - x, p[2] - z) < 15)) continue;
      homes.push([[x, y - 0.6, z], [6 + 4 * random(), 5 + 2 * random(), 7 + 5 * random()], [0, -0.3 + 0.6 * random(), 0]]);
    }
    const house = new three.BufferGeometry();
    const wall: V3[] = [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0.5], [-0.5, 1, 0.5], [-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5], [0, 1.7, 0.5], [0, 1.7, -0.5]];
    const sides = [[0, 1, 2, 3], [1, 5, 6, 2], [5, 4, 7, 6], [4, 0, 3, 7], [2, 6, 9, 8], [7, 3, 8, 9]], ends = [[3, 2, 8], [6, 7, 9]];
    house.setAttribute('position', new three.Float32BufferAttribute([...sides.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]), ...ends.flat()].flatMap(i => wall[i!]!), 3));
    house.computeVertexNormals();
    planted({geometry: house, color: hex('#d9d2c3'), roughness: 0.9, surface: '{ if (n.y > .3) albedo = mix(vec3(.30, .085, .05), vec3(.22, .10, .07), vPick.x); else { float pane = step(abs(fract(vLocal.z*3.) - .5), .2)*step(abs(vLocal.y - .55), .17)*step(.5, abs(n.x)); albedo *= 1. - .8*pane; } }'}, 'step(.3, n.y)*.8', homes);
    const [capeX, capeZ] = CAPE;
    planted({
      geometry: new three.LatheGeometry([[1, 0], [0.62, 0.74], [0.95, 0.75], [0.95, 0.78], [0.5, 0.78], [0.5, 0.92], [0.68, 0.92], [0.3, 0.985], [0, 1]].map(([x, y]) => new three.Vector2(x, y)), 40), color: hex('#e8e2d6'), roughness: 0.7,
      surface: '{ float band = step(.5, fract(vLocal.y*3.4 + .1))*step(vLocal.y, .74); albedo = mix(albedo, vec3(.42, .04, .03), band); if (vLocal.y > .915) albedo = vec3(.05); else if (vLocal.y > .785) { albedo = vec3(.05); rough = .1; glow = vec3(1.6, 1.2, .6)*step(.3, abs(fract(atan(vLocal.x, vLocal.z)*1.27) - .5)*2.); } }',
    }, 'step(.5, fract(vLocal.y*3.4 + .1))', [[[capeX, Math.max(landAt(capeX, capeZ), 2) - 1, capeZ], [6.5, 38, 6.5]]]);

    // ------------------------------------------------------------ 船
    const ship = createBarque(three, real);
    // ------------------------------------------------------------ 桌上：桌面、镇尺、分规、铅笔、墨水瓶。单位是米，整组放大
    const desk = new three.Group();
    desk.scale.setScalar(TIMES);
    desk.position.y = chart.level;
    const props: Solids[] = [];
    const lay = (geometry: THREE.BufferGeometry, matter: Omit<Matter, 'geometry'>, ...spots: Spot[]) => {
      const part = createSolids(stage, {geometry, ...matter, count: spots.length, uniforms: chart.uniforms, declare: CHART_GLSL, surface: `${matter.surface ?? ''}; if (cleared(albedo, vWorld)) discard;`});
      spots.forEach((spot, i) => part.place(i, ...spot));
      part.commit();
      parts.push(part);
      props.push(part);
      desk.add(part.mesh);
    };
    const lathe = (points: [number, number][]) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), 64);
    lay(new three.BoxGeometry(3.6, 0.04, 2.4), wood({color: hex('#4a2a18'), scale: 1.6}), [[0, -0.0205, 0]]);
    const brass = cast({color: hex('#a87a35'), scale: 9});
    lay(lathe([[0, 0], [0.03, 0], [0.032, 0.003], [0.032, 0.016], [0.029, 0.02], [0.012, 0.021], [0.007, 0.026], [0.007, 0.034], [0.013, 0.041], [0.011, 0.049], [0, 0.052]]), brass, [[-0.49, 0.001, -0.33]], [[0.5, 0.001, -0.335]]);
    const box = wood({color: hex('#b98d4c'), scale: 5});
    lay(new three.BoxGeometry(0.34, 0.005, 0.036), {...box, surface: `${box.surface}{ float t = vLocal.x*200.; albedo *= 1. - .75*stripe(t, .22)*step(vLocal.z, mix(-.008, -.012, step(.2, abs(fract(t/5. + .1) - .1))))*step(.5, n.y); }`}, [[0.33, 0.004, 0.34], [1, 1, 1], [0, 0.09, 0]]);
    // 铅笔
    const pencil = lathe([[0, 0], [0.0008, 0.0025], [0.0038, 0.02], [0.0038, 0.165], [0.004, 0.166], [0.004, 0.176], [0.0036, 0.177], [0.0036, 0.187], [0, 0.188]]).rotateZ(-Math.PI / 2);
    lay(pencil, {color: hex('#8c1f14'), roughness: 0.35, surface: 'albedo = vLocal.x < .0045 ? vec3(.02) : vLocal.x < .02 ? vec3(.55, .36, .19) : vLocal.x > .177 ? vec3(.55, .24, .2) : vLocal.x > .165 ? vec3(.5, .42, .28) : albedo;'}, [[-0.56, 0.0045, 0.13], [1, 1, 1], [0, -0.75, 0]]);
    // 分规：两条细腿撑开站着
    const leg = lathe([[0, 0], [0.0009, 0.004], [0.0028, 0.05], [0.0038, 0.12], [0.0034, 0.15], [0, 0.152]]);
    const steel = {color: [0.55, 0.54, 0.52] as V3, metal: 1, roughness: 0.28};
    lay(leg, steel, [[0.415, 0.002, 0.02], [1, 1, 1], [-0.12, 0, -0.3]], [[0.505, 0.002, 0.02], [1, 1, 1], [-0.12, 0, 0.3]]);
    lay(new three.SphereGeometry(0.0075, 32, 20), brass, [[0.46, 0.15, 0.002]]);
    lay(lathe([[0, 0], [0.034, 0], [0.038, 0.006], [0.038, 0.04], [0.026, 0.052], [0.016, 0.054], [0.016, 0.066], [0.019, 0.067], [0.019, 0.082], [0, 0.083]]), lacquer({color: hex('#10151c'), scale: 6}), [[-0.7, 0, -0.16]]);

    const sea = createSea(stage, {swell, boats: 1, clouds: true, deep: [0.005, 0.058, 0.076]});
    const casters = [chart, ...ship.solids, ...grown.map(one => one.part), ...props.slice(1)];
    const shadow = createShadow(stage, casters, {center: [0, 0, 0], reach: 1350, size: 4096, soft: 0.02});
    shadow.cover(...parts, {uniforms: (chart.mesh.material as THREE.ShaderMaterial).uniforms});

    // 图名印在右下角
    const title = createText(three, {text: stage.words.place!, size: 58, color: [0.05, 0.035, 0.028], weight: 600, family: 'serif', spacing: 22, align: 'center', sharp: 3});
    const label = new three.Group();
    label.position.set(690, chart.level + 0.6, 560);
    label.rotation.x = -Math.PI / 2;
    label.add(title.mesh);

    return {
      objects: [shadow.mesh, sky.mesh, sea.mesh, chart.mesh, ship.group, desk, label, ...grown.map(one => one.part.mesh)],
      update(path, t) {
        const spread = path.spreadAt(t);
        chart.update(spread);
        for (const {part, spots} of grown) {
          spots.forEach(([at, size = [1, 1, 1], turn], i) => { const {up} = chart.grownAt(at[0], at[2], spread); part.place(i, [at[0], mix(chart.level, at[1], up), at[2]], [size[0], size[1] * up, size[2]], turn); });
          part.commit();
        }
        chart.stand(ship.group, swell.ride(boat, 60, t), path.upAt(t));
        ship.group.scale.multiplyScalar(mix(2.6, 1, path.upAt(t)));                       // 老海图上的船都画得比真的大
        title.show(1 - clamp01(chart.grownAt(690, 560, spread).up * 12));
        sea.update({boats: [{track: boat, length: 60, beam: 11 * path.upAt(t), fade: 9}], weather: {wind: [5, 0, 2], layer: {bottom: 760, top: 1500, cover: 0.5 * path.dayAt(t), puff: 210, patchy: 1, shift: [600, -900]}}}, t);
        shadow.refresh();
      },
      dispose() { for (const part of [...parts, chart, sky, sea, shadow, title]) part.dispose(); },
    };
  },
};

/** 三桅帆船，长约 60 米。船头朝 -z，水线在 y = 0 */
function createBarque(three: typeof THREE, real: (matter: Matter, ink: string, ...spots: [at: V3, size?: V3, turn?: V3][]) => Solids) {
  const HALF = 29, [STATIONS, RIBS] = [60, 26];
  const wide = curve([-1, -0.92, -0.7, -0.35, 0.2, 0.7, 0.93, 1], [0.05, 1.5, 3.9, 5.1, 5.2, 4.6, 3.5, 3]), rail = curve([-1, -0.5, 0.1, 0.7, 1], [6.3, 5, 4.4, 5, 5.9]), keel = curve([-1, -0.93, -0.8, 0.85, 1], [0.6, -2, -4, -4, 0.8]);
  const [skin, faces]: number[][] = [[], []];
  for (let i = 0; i <= STATIONS; i += 1) for (let j = 0; j <= RIBS; j += 1) {
    const u = -1 + (2 * i) / STATIONS, a = (j / RIBS) * 2 - 1, out = Math.abs(a), s = Math.sin(out * Math.PI * 0.5) ** 0.62;
    skin.push(Math.sign(a) * wide(u) * s * (1 - 0.1 * ease(0.8, 1, out)), mix(keel(u), rail(u), 1 - Math.cos(out * Math.PI * 0.5)), u * HALF - 2.2 * ease(-0.75, -1, u) * out);
    if (i && j) { const k = i * (RIBS + 1) + j; faces.push(k, k - 1, k - RIBS - 1, k - 1, k - RIBS - 2, k - RIBS - 1); }
  }
  const hull = new three.BufferGeometry();
  hull.setAttribute('position', new three.Float32BufferAttribute(skin, 3));
  hull.setIndex(faces);
  hull.computeVertexNormals();
  const deck = new three.BufferGeometry(), planks: number[] = [];
  for (let i = 0; i < STATIONS; i += 1) {
    const [a, b] = [-1 + (2 * i) / STATIONS, -1 + (2 * (i + 1)) / STATIONS], [p, q]: V3[] = [[wide(a) * 0.92, rail(a) - 1, a * HALF], [wide(b) * 0.92, rail(b) - 1, b * HALF]];
    for (const [v, side] of [[p!, -1], [q!, -1], [q!, 1], [p!, -1], [q!, 1], [p!, 1]] as [V3, number][]) planks.push(v[0] * side, v[1], v[2]);
  }
  deck.setAttribute('position', new three.Float32BufferAttribute(planks, 3));
  deck.computeVertexNormals();
  /** 从 a 到 b 的一根杆 */
  const rod = (a: V3, b: V3, r: number): [V3, V3, V3] => {
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
    return [scale(add(a, b), 0.5), [r, l, r], [Math.atan2(d[2], d[1]), 0, Math.asin(-d[0] / l)]];
  };
  const MASTS: [z: number, high: number, k: number][] = [[-15.5, 40, 0.94], [2, 43, 1], [18.5, 34, 0.76]];
  const [spars, ropes, sails]: [V3, V3, V3][][] = [[], [], []];
  for (const [z, high, k] of MASTS) {
    spars.push(rod([0, 3, z], [0, high, z + 1.4], 0.34 * k));
    const lean = (y: number) => z + (1.4 * y) / high;
    ([[4.6, 9.6, 19], [14.8, 8.4, 16.4], [23.8, 6.4, 12.8], [30.8, 5, 9.4]] as V3[]).forEach(([from, tall, across], i) => {
      if (z > 10 && i === 0) return;
      const [y, h, w] = [4 + (from - 4) * (high / 43), tall * (high / 43), across * k];
      sails.push([[0, y + h / 2, lean(y) - 0.6], [w, h, w * 0.8], [0, 0.2, 0]]);
      spars.push(rod([-w * 0.54, y + h, lean(y + h) - 0.5 - w * 0.107], [w * 0.54, y + h, lean(y + h) - 0.5 + w * 0.107], 0.17 * k));
    });
    for (const side of [-1, 1]) for (let i = 0; i < 5; i += 1) ropes.push(rod([side * wide(z / HALF) * 0.95, rail(z / HALF), z + 1 + i * 1.1], [side * 0.3, high * 0.58, lean(high * 0.58)], 0.055), ...(i < 3 ? [rod([side * wide(z / HALF) * 0.95, rail(z / HALF), z + 4 + i * 1.6], [0, high * 0.95, lean(high)], 0.045)] : []));
  }
  spars.push(rod([0, 5.6, -27], [0, 10.4, -43], 0.32), rod([0, 6.4, 19.5], [0, 7.4, 33], 0.16), rod([0, 21, 19.5], [0, 26, 28.5], 0.13));
  ropes.push(rod([0, 10.2, -42.5], [0, 39, -14.2], 0.055), rod([0, 8.6, -37], [0, 29, -14.6], 0.055), rod([0, 38, -14], [0, 25, 2.6], 0.045), rod([0, 41, 3.4], [0, 22, 19.2], 0.045));
  // 横帆：吃着后面来的风往前鼓。vRim 到帆边是 1
  const square = new three.PlaneGeometry(1, 1, 18, 14), cloth = square.getAttribute('position'), rims: number[] = [];
  for (let i = 0; i < cloth.count; i += 1) {
    const [x, y] = [cloth.getX(i), cloth.getY(i)], full = Math.cos(x * Math.PI * 0.96) ** 0.7 * Math.cos((y + 0.06) * Math.PI * 0.86) ** 0.8;
    cloth.setXYZ(i, x * (1 - 0.09 * (y + 0.5)), y + 0.09 * (0.5 - y) * Math.cos(x * Math.PI) - 0.02, -0.24 * full);
    rims.push(Math.max(Math.abs(x), Math.abs(y)) * 2);
  }
  square.setAttribute('aRim', new three.Float32BufferAttribute(rims, 1));
  square.computeVertexNormals();
  /** 三角帆和后桅的纵帆：几个角撑开一张布，往一边鼓 */
  const spread = (corners: V3[][]) => {
    const [position, rim, index]: number[][] = [[], [], []], N = 10;
    corners.forEach(([a, b, c, d]) => {
      const first = position.length / 3;
      for (let i = 0; i <= N; i += 1) for (let j = 0; j <= N; j += 1) {
        const [u, v] = [i / N, j / N], p = mix3(mix3(a!, b!, u), mix3(d!, c!, u), v), belly = 1.7 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI);
        position.push(p[0] + belly, p[1], p[2]);
        rim.push(Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2);
        if (i && j) { const k = first + i * (N + 1) + j; index.push(k, k - 1, k - N - 1, k - 1, k - N - 2, k - N - 1); }
      }
    });
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.Float32BufferAttribute(position, 3));
    geometry.setAttribute('aRim', new three.Float32BufferAttribute(rim, 1));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  };
  const canvas = {color: hex('#d6c9ab'), roughness: 0.9, thin: true, through: [0.5, 0.44, 0.32] as V3, surface: '{ vec4 g = noiseOn(vLocal*2.3 + vPick.xyz, n); albedo *= .86 + .2*g.g; through *= .8 + .3*g.r; albedo *= 1. - .25*smoothstep(.95, 1., vRim); }'};
  const rimInk = 'max(smoothstep(.9, .97, vRim), .55*step(.86, fract(vLocal.x*7.)))';
  const pole = new three.CylinderGeometry(1, 1, 1, 10);
  const solids = [
    real({geometry: hull, thin: true, color: hex('#16130f'), roughness: 0.42, surface: '{ float y = vLocal.y; albedo = y < .5 ? vec3(.20, .055, .035) : albedo; float band = step(1.9, y)*step(y, 3.1); albedo = mix(albedo, vec3(.62, .57, .46), band); albedo *= 1. - .9*band*step(abs(fract(vLocal.z/3.1) - .5), .17)*step(abs(y - 2.5), .42); if (!gl_FrontFacing) albedo = vec3(.33, .22, .12); albedo *= .85 + .3*noiseOn(vLocal*.5, n).g; }'}, 'mix(.75 - .55*step(1.9, vLocal.y)*step(vLocal.y, 3.1), 1., step(.8, fract(vLocal.y*1.2)))', [[0, 0, 0]]),
    real({geometry: deck, thin: true, color: hex('#8b6a44'), roughness: 0.8, surface: 'albedo *= .8 + .3*noiseOn(vec3(vLocal.x*3., vLocal.y, vLocal.z*.2), n).g;'}, '.3', [[0, 0, 0]]),
    real({geometry: pole, color: hex('#5a3a1f'), roughness: 0.6}, '1.', ...spars),
    real({geometry: pole, color: hex('#1d1814'), roughness: 0.9}, '1.', ...ropes),
    real({geometry: square, ...canvas}, rimInk, ...sails),
    real({geometry: spread([
      [[0, 10.4, -41.5], [0, 12, -26], [0, 12, -26], [0, 34, -16.5]], [[0, 9, -37], [0, 8.6, -21], [0, 8.6, -21], [0, 27, -16.4]], [[0, 7.6, -32], [0, 6.8, -18], [0, 6.8, -18], [0, 20, -16.2]],
      [[0, 7.2, 20], [0, 8, 32], [0, 25, 28], [0, 20.5, 20]],
    ] as V3[][]), ...canvas}, 'smoothstep(.9, .97, vRim)', [[0, 0, 0]]),
  ];
  const group = new three.Group();
  group.add(...solids.map(part => part.mesh));
  return {group, solids};
}
