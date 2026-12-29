/**
 * 看平了就是一条线：天亮前，一只鎏金珐琅盘浮在静水上，盘里的海浪一片片起伏。镜头降到和盘子一样平，盘子只剩一道金线；金线正是海平线，两头往中间收，收成一轮太阳，镜头再抬起来，底下是真的海。
 *
 * 什么题目用它：收尾和重新开始，热闹落到安静，一件器物和它画的那个地方。画面里没有平的东西就别用：书脊、桌面、琴弦、刀刃都行，人和楼压不成线。
 * 没有换的那一下：一样东西和眼睛一样高，看过去就在海平线上，这是透视，不是特效。所以盘子一直浮在真的海上，压成线的那一帧把它拿走，谁也看不出来。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   端详着低下来     createPath 的 eye 和 gaze：绕着落，先快后慢，最后一刻正好停在 LEVEL，早一点晚一点都不成线
 *   金线收成太阳     gleam 那几行和 longAt：天边一道光，两头往中间收，收完太阳正好露头
 *   一盘会动的浪     createDish：珐琅、鎏金的做法也在里头，单拿它当器物用
 *   水慢慢醒过来     seaAt：从镜子一样平到有浪
 * 换成别的：换 createDish，只要它是平的、比画面宽。LEVEL 是线那一刻眼睛离水多高，盘子会自己落到这个高度；贴着水，倒影才跟它叠成同一道线。
 */
import type * as THREE from 'three';
import {cinema, studio} from '../../stage/cinema';
import {add, ease, hex, mix, scale, seededRandom, softEase, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {cast, woven} from '../../stage/surfaces';
import {createDaylight, type Timeline} from '../../stage/timeline';
import type {AirSettings, LightKey, Path, Stage, World} from '../../stage/types';
import {createWater} from '../../stage/water';

const LEVEL = 0.008, RAD = Math.PI / 180;
const air: AirSettings = {haze: 0.003, veil: 0.7, disc: 1, stars: 0.5};
const light: LightKey[] = [
  {beat: 'dish', at: 0, sun: -3, sunColor: [0.5, 0.3, 0.2], zenith: [0.03, 0.065, 0.15], horizon: [0.24, 0.18, 0.2], glow: [0.4, 0.17, 0.09], fog: 0},
  {beat: 'level', at: 1, sun: -0.9, sunColor: [1.4, 0.65, 0.3], zenith: [0.025, 0.055, 0.13], horizon: [0.34, 0.2, 0.17], glow: [0.9, 0.36, 0.13], fog: 0},
  {beat: 'sea', at: 1, sun: 4.2, sunColor: [3.2, 1.5, 0.6], zenith: [0.035, 0.085, 0.2], horizon: [0.52, 0.27, 0.17], glow: [1.15, 0.42, 0.14], fog: 0},
];

type Line = Path & {/** 盘子和眼睛一样平的那一刻 */ thin: number; /** 盘子还有多厚，1 是原样，0 是一张纸 */ thickAt(t: number): number; /** 看的地方有多远 */ focusAt(t: number): number; /** 金线还有多长 */ longAt(t: number): number; /** 海醒了多少 */ seaAt(t: number): number};
/**
 * 镜头怎么走，像一个人拿起来端详：贴着盘沿滑过去，绕小半圈，边绕边低下来。
 * 落得先快后慢，平成一条线的那一刻正好停住；停不死，身子还带着一点往旁边漂；接着往前一送，到了海上也一直在走。
 * 绕、落、退、看哪里、焦距，各走各的快慢，没有两样同时起步、同时停。改 FROM 换从哪边看起，改 PUSH 换送出去多猛
 */
const FROM = {turn: -74, near: 1.42, high: 0.92}, FAR = 3.6, PUSH = 2.4, DRIFT = 1.1;
const createPath = (timeline: Timeline): Line => {
  const {when} = timeline, thin = when('level', 0.96);
  const sky = createDaylight(timeline, light, 3), left = (t: number, till: number, slow: number) => Math.max(0, 1 - t / till) ** slow;      // 还剩几成没走完：slow 越大，后面刹得越久
  const after = (t: number, late = 0) => Math.max(0, t - thin - late), begin = (s: number, soft: number) => s - soft * (1 - Math.exp(-s / soft));   // 从静止慢慢走起来，走到匀速
  const sent = (t: number) => { const s = after(t), u = s / 0.85; return DRIFT * begin(s, 0.6) + PUSH * 0.85 * (1 - (1 + u) * Math.exp(-u)); };      // 往前走了多远：一送，再顺着漂
  const rise = (t: number) => 0.17 * sent(t - 0.12), highAt = (t: number) => LEVEL + FROM.high * left(t, thin, 2.1) + rise(t);
  const eye = (t: number): V3 => {
    const turn = FROM.turn * left(t, thin + 0.9, 1.55) * RAD, out = FAR - (FAR - FROM.near) * (1 - ease(0.05 * thin, thin - 0.1, t));
    return [Math.sin(turn) * out, highAt(t), Math.cos(turn) * out - sent(t)];
  };
  /** 看着哪：先是跟前的浪片，滑到盘心，再顺着金线望到天边 */
  const gaze = (t: number): V3 => { const over = ease(-0.8, 0.95 * thin, t), away = 80 ** ease(0.24 * thin, thin + 1, t) - 1; return [mix(-0.62, 0, over), LEVEL + 0.1 * left(t, thin, 1.5) + rise(t), mix(0.3, 0, over) - away]; };
  const lift = (t: number) => 2.6 * (1 - Math.exp(-begin(after(t, 0.3), 0.8) * 0.8)), aside = (t: number) => 5 * (1 - Math.exp(-begin(after(t, 0.55), 0.9) * 0.7));
  return {
    timeline, thin,
    cameraAt: t => {
      const at = eye(t), [x, y, z] = add(gaze(t), scale(at, -1)), a = Math.atan2(x, -z) + aside(t) * RAD, p = Math.atan2(y, Math.hypot(x, z)) + lift(t) * RAD;
      return {eye: at, look: add(at, [Math.sin(a) * Math.cos(p), Math.sin(p), -Math.cos(a) * Math.cos(p)]), up: [0, 1, 0], fov: 33 + 6 * softEase(0.35 * thin, thin + 1.4, t), near: 0.018, far: 2000};
    },
    lightAt: sky,
    lampsAt: t => {
      const on = 1 - ease(when('level', 0.4), thin, t);
      return on < 0.01 ? [] : [
        {at: [-1.9, 2.1, 0.5], aim: [0.1, 0, 0], color: [1, 0.72, 0.42], power: 9 * on, size: 0.5, beam: 120},
        {at: [1.6, 1.2, -2], aim: [0, 0, 0], color: [1, 0.55, 0.3], power: 6 * on, size: 0.6, beam: 130},
      ];
    },
    subjectAt: () => [0, 0, 0],
    focusAt: t => Math.hypot(...add(gaze(t), scale(eye(t), -1))),
    thickAt: t => ease(0, 0.6, highAt(Math.min(t, thin)) - LEVEL),      // 镜头多低，盘子就多薄，盘沿不会挡住眼睛
    longAt: t => 1 - ease(thin + 0.1, when('sea', 0.42), t),
    seaAt: t => ease(thin, when('sea', 0.7), t),
  };
};

// ---------------------------------------------------------------- 盘子。半径 1.12，盘底在 y = 0；所有的 y 都乘上 thick，就能慢慢压平
type Put = (part: Solids, i: number, at: V3, size?: V3, turn?: V3) => void;
/** 一圈二十四片浪，一圈比一圈大，外圈压着里圈，每片只露出浪头那一弯；从里往外第几圈在哪。最外一圈大半收在金圈底下，只为把前一圈的根盖住 */
const AROUND = 24, ROWS = Array.from({length: 20}, (_, j) => 0.31 * 1.07 ** j);
function createDish(stage: Stage, spread: {uSpread: {value: number}}) {
  const {three} = stage, random = seededRandom(stage.seed), gold = cast({color: hex('#e8a83e'), scale: 5}), v2 = (points: [number, number][]) => points.map(p => new three.Vector2(...p));
  // 一片浪：圆的那头朝盘心翘着，上面一圈圈金丝掐出来的格子，格子里填釉。釉比金丝低一点，边上聚着厚厚一层
  const WIRES = [0.4, 0.56, 0.71, 0.86, 1], scaleShape = new three.RingGeometry(0.0001, 1, 32, 24).rotateX(-Math.PI / 2), at = scaleShape.getAttribute('position');
  const wire = (r: number) => Math.max(...WIRES.map((w, i) => Math.max(0, 1 - ((r - w) / (i === 4 ? 0.055 : 0.03)) ** 2)));
  for (let i = 0; i < at.count; i += 1) { const r = Math.hypot(at.getX(i), at.getZ(i)); at.setY(i, 0.34 * Math.sqrt(Math.max(0, 1.02 - r * r)) + 0.075 * Math.sqrt(wire(r)) - 0.25 * ease(0.97, 1, r)); }
  scaleShape.computeVertexNormals();
  const waves = createSolids(stage, {
    geometry: scaleShape, count: AROUND * ROWS.length, color: [1, 1, 1], roughness: 0.1,
    pick: i => [Math.floor(i / AROUND) / (ROWS.length - 1), random(), random(), random()],
    uniforms: spread, declare: 'uniform float uSpread;',
    surface: /* glsl */ `{
      if (length(vWorld.xz) > 1.03*uSpread) discard;                                                           // 盘沿的金圈压着，外头的收掉
      float r = length(vLocal.xz), w = 1.; vec4 g = ownNoise(1.6), s = ownNoise(6.);
      ${WIRES.map((w, i) => `w = min(w, abs(r - ${w.toFixed(2)})/${i === 4 ? '.05' : '.026'});`).join(' ')}
      float gold = 1. - smoothstep(.8, 1., w);
      vec3 deep = mix(vec3(.004, .022, .13), vec3(.004, .06, .15), vPick.x), sea = mix(vec3(.004, .09, .24), vec3(.008, .21, .25), vPick.x), foam = vec3(.32, .56, .55);
      vec3 glaze = r < .56 ? deep : r < .71 ? mix(deep, sea, .55) : r < .86 ? sea : foam;
      glaze *= mix(1., .55 + .9*stripe(atan(vLocal.x, -vLocal.z)*9., .3), fadeDetail(vec2(atan(vLocal.x, -vLocal.z)*9.))*.6);     // 釉底下的铜胎錾着放射的细纹，透上来
      glaze *= (.72 + .5*g.r + .25*(vPick.y - .5))*mix(.62, 1., smoothstep(1., 2.6, w));                 // 靠着金丝的釉厚，颜色深
      albedo = mix(glaze, vec3(.86, .5, .15)*(.8 + .4*s.r), gold); metal = gold; rough = mix(.07 + .1*smoothstep(.55, .8, s.g), .24 + .2*(s.b - .5), gold);
      n = ownBump(n, 2.2, gold > .5 ? .004 : .0015);
    }`,
  });
  // 浪头上的金卷
  const spiral = new three.CatmullRomCurve3(Array.from({length: 40}, (_, i) => { const u = i / 39, a = u * 9.4 + 2.2, r = 0.42 * u ** 0.8 + 0.04; return new three.Vector3(Math.cos(a) * r, 0.1 * (1 - u), Math.sin(a) * r); }));
  const coil = new three.TubeGeometry(spiral, 70, 0.1, 8), tube = coil.getAttribute('position'), middle = new three.Vector3();
  for (let i = 0; i < tube.count; i += 1) { const u = Math.floor(i / 9) / 70, k = 0.95 - 0.8 * u ** 1.6; spiral.getPointAt(u, middle); tube.setXYZ(i, mix(middle.x, tube.getX(i), k), mix(middle.y, tube.getY(i), k), mix(middle.z, tube.getZ(i), k)); }
  coil.computeVertexNormals();
  const curls = createSolids(stage, {geometry: coil, count: 24, ...gold});
  const drops = createSolids(stage, {geometry: new three.SphereGeometry(1, 12, 8), count: 72, ...gold});
  // 盘身：里面一层蓝釉打底，盘边一圈回纹，外面全鎏金
  const body = createSolids(stage, {
    geometry: new three.LatheGeometry(v2([[0, 0], [0.9, 0], [1, 0.004], [1.03, 0.02], [1.13, 0.085], [1.145, 0.1], [1.16, 0.1], [1.165, 0.085], [1.1, 0.02], [0.95, -0.05], [0.72, -0.07], [0.7, -0.11], [0.66, -0.11], [0.64, -0.07], [0, -0.07]]), 256), thin: true, ...gold,
    surface: `${gold.surface}{
      float r = length(vLocal.xz), a = atan(vLocal.z, vLocal.x);
      if (vLocal.y > -.001 && r < 1.125) {
        // 回纹：每格一个方转角，金线走在蓝釉上
        vec2 q = vec2(a*15.279, (r - 1.035)/.085); vec2 c = abs(fract(vec2(q.x, clamp(q.y, 0., 1.))) - .5)*2.; float d = max(c.x, c.y), key = max(smoothstep(.13, .07, abs(d - .82)), smoothstep(.13, .07, abs(d - .42))*step(-.2, fract(q.x) - .5));
        float gold = r < 1.03 ? 0. : key; vec4 g = ownNoise(2.);
        albedo = mix(vec3(.004, .02, .1)*(.7 + .6*g.r), albedo, gold); metal = gold; rough = mix(.08, rough, gold);
      }
    }`,
  });
  const hoop = createSolids(stage, {geometry: new three.TorusGeometry(1.03, 0.014, 16, 256).rotateX(Math.PI / 2), ...gold});
  const beads = createSolids(stage, {geometry: new three.SphereGeometry(0.0135, 16, 12), count: 156, ...gold});
  // 盘心：一轮红珐琅的日头，釉底下錾着光芒，外面一圈金芒
  const sun = createSolids(stage, {geometry: new three.LatheGeometry(new three.SplineCurve(v2([[0.001, 0.05], [0.08, 0.047], [0.15, 0.034], [0.19, 0.014], [0.2, 0]])).getPoints(40), 128), thin: true, color: [1, 1, 1], roughness: 0.06, surface: /* glsl */ `{
    float r = length(vLocal.xz)/.2, a = atan(vLocal.x, vLocal.z), cut = abs(fract(a*7.639 + .5) - .5)*2., wire = max(smoothstep(.05, .03, abs(r - .93)), smoothstep(.035, .02, abs(r - .36)));
    vec3 glaze = mix(vec3(.62, .035, .008), vec3(.2, .004, .004), smoothstep(.2, 1., r))*(.35 + 1.1*pow(cut, 1.5));
    wire = max(wire, 1. - smoothstep(.34, .36, r));
    albedo = mix(glaze, vec3(.86, .5, .15)*(r < .34 ? .55 + .5*cut : 1.), wire); metal = max(wire, .35); rough = mix(.06, .25, wire); }`});
  const rays = createSolids(stage, {geometry: new three.SphereGeometry(1, 16, 12), count: 36, ...gold});
  const parts = [waves, curls, drops, body, hoop, beads, sun, rays];
  const DROPS = Array.from({length: 72}, () => [random(), random(), random()] as const);
  return {
    parts,
    update(t: number, put: Put) {
      put(body, 0, [0, 0, 0]);
      const calm = (r: number) => 1 - ease(0.7, 0.96, r), ride = (r: number, a: number) => calm(r) * Math.sin(r * 10 - t * 2.6 + 1.2 * Math.sin(a * 3 + t * 0.5));       // 浪从盘心往外走，到盘沿平下来，不然外圈几片会互相扎穿
      ROWS.forEach((r, j) => {
        const wide = (Math.PI * 2 * r) / AROUND * 0.56;
        for (let k = 0; k < AROUND; k += 1) {
          const a = ((k + (j % 2) / 2) / AROUND) * Math.PI * 2 + 0.05 * calm(r) * Math.sin(t * 0.9 + j * 1.3), up = ride(r, a);
          put(waves, j * AROUND + k, [Math.sin(a) * r, 0.012 + wide * (0.12 + 0.2 * up - 0.16 * ease(0.98, 1.1, r)), Math.cos(a) * r], [wide, wide, wide], [0.42 + 0.16 * up, a, 0]);
        }
      });
      for (let i = 0; i < 24; i += 1) {
        const j = 4 + (i % 3) * 6, r = ROWS[j]! - 0.06 * ROWS[j]!, k = Math.floor(i / 3) * 3 + (i % 3), a = ((k + 0.5) / AROUND) * Math.PI * 2 + 0.05 * calm(r) * Math.sin(t * 0.9 + j * 1.3), wide = (Math.PI * 2 * r) / AROUND * 0.5, up = ride(r, a);
        put(curls, i, [Math.sin(a) * r, wide * (0.7 + 0.2 * up), Math.cos(a) * r], [wide, wide, wide], [0.42 + 0.2 * up, a, 0]);
        for (let n = 0; n < 3; n += 1) { const [u, v, w] = DROPS[i * 3 + n]!, far = r - wide * (0.5 + 0.9 * u), b = a + (v - 0.5) * 0.14; put(drops, i * 3 + n, [Math.sin(b) * far, wide * (1.1 + 0.5 * w + 0.4 * up), Math.cos(b) * far], [1, 1, 1].map(() => wide * (0.05 + 0.07 * w)) as V3); }
      }
      for (let i = 0; i < 156; i += 1) { const a = (i / 156) * Math.PI * 2; put(beads, i, [Math.sin(a) * 1.152, 0.106, Math.cos(a) * 1.152]); }
      put(hoop, 0, [0, 0.036, 0], [1, 3, 1]);
      put(sun, 0, [0, 0.03, 0]);
      for (let i = 0; i < 36; i += 1) { const a = (i / 36) * Math.PI * 2, long = i % 2 ? 0.022 : 0.036; put(rays, i, [Math.sin(a) * (0.2 + long), 0.03, Math.cos(a) * (0.2 + long)], [0.0065, 0.008, long], [0, a, 0]); }
      for (const part of parts) part.commit();
    },
  };
}

export const world: World<Line> = {
  story: {
    title: '压成一线', description: '鎏金珐琅盘里的海浪压成一道金线，线是海平线，太阳从那里升起来。',
    beats: [{id: 'dish', seconds: 3.4, label: '鎏金珐琅盘，盘里的浪一片片起伏'}, {id: 'level', seconds: 2.8, label: '镜头降到和盘子一样平，只剩一道金线'}, {id: 'sea', seconds: 4.6, label: '金线收成太阳，底下是真的海'}],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'air', from: ['dish', 0], to: ['level', 1], gain: 0.4}, {kind: 'waves', from: ['level', 0.7], to: ['sea', 1], gain: 0.7}],
      hits: [{kind: 'pluck', at: ['level', 0.96], gain: 0.7, note: 660}], sprinkles: [{kind: 'sparkle', from: ['dish', 0], to: ['level', 0.5], perSecond: 4, gain: 0.2}],
      pads: [{from: ['level', 0.8], to: ['sea', 1], notes: [146.8, 220, 293.7, 370], gain: 0.6}],
    },
  },
  air, createPath,
  look: cinema<Line>({
    grade: {...studio, bloomFrom: 1.3, bloom: 0.26, contrast: 1.1, vignette: 0.26, grain: 0.012, saturation: 1.06}, air,
    extras: () => ({focus: (path, t) => ({distance: Math.min(path.focusAt(t), 60), blur: 0.22 * path.thickAt(t)})}),
  }),
  build(stage) {
    const {three} = stage, sky = createSky(three, stage.noise, stage.air), spread = {uSpread: {value: 1}}, dish = createDish(stage, spread), group = new three.Group();
    const awake = {value: 0}, water = createWater(stage, {deep: hex('#0b2230'), shallow: hex('#1d5560'), uniforms: {uAwake: awake}, declare: 'uniform float uAwake;', shape: 'open = .95*uAwake; near *= .35 + .65*uAwake; lit = .38;', paint: 'color -= (mix(uShallow, uDeep, .5)*lampLit + lampGloss)*1.7;   // 灯只照盘子，水里不映出灯泡'});
    group.add(...dish.parts.map(one => one.mesh));
    const shadow = createShadow(stage, dish.parts, {center: [0, 0, 0], reach: 1.3, size: 1536, soft: 0.02});
    shadow.cover(...dish.parts);
    // 金线：天边一道光，两头往中间收，收完太阳正好露头
    const gleam = createSolids(stage, {geometry: new three.CylinderGeometry(300, 300, 1, 160, 1, true, Math.PI - 0.8, 1.6), thin: true, color: [0, 0, 0], uniforms: {uLong: {value: 1}}, declare: 'uniform float uLong;',
      surface: 'float far = abs(atan(vWorld.x, -vWorld.z))/.8, end = uLong*1.1; if (far > end) discard; glow = vec3(16., 7.4, 2.)*(1. - smoothstep(end - .3, end, far))*(.8 + 1.4*exp(-far*far*9.));'});
    const boat = createBoat(stage), parts = [sky, water, ...dish.parts, gleam, ...boat.parts, shadow];
    return {
      objects: [shadow.mesh, sky.mesh, water.mesh, group, gleam.mesh, ...boat.parts.map(one => one.mesh)],
      update(path, t) {
        const thick = path.thickAt(t), eye = path.cameraAt(t).eye;
        group.visible = t < path.thin;
        if (group.visible) {
          const low = mix(LEVEL * 0.9, 0.125 + 0.006 * Math.sin(t * 1.7), thick), k = Math.max(thick, 0.002), wide = mix(2.4, 1, thick);     // 一边压扁一边摊开，两头总在画面外
          spread.uSpread.value = wide;
          dish.update(t, (part, i, at, size = [1, 1, 1], turn = [0, 0, 0]) => part.place(i, [at[0] * wide, low + at[1] * k, at[2] * wide], [size[0] * wide, size[1] * k, size[2] * wide], [turn[0] * k, turn[1], turn[2]]));
          shadow.refresh();
        }
        const long = path.longAt(t);
        gleam.mesh.visible = t > path.thin - 0.4 && long > 0;
        gleam.uniforms.uLong!.value = long;
        gleam.place(0, [eye[0], eye[1], eye[2]], [1, 1.5 * ease(path.thin - 0.4, path.thin, t) * (0.35 + 0.65 * long), 1]);
        gleam.commit();
        awake.value = path.seaAt(t);
        boat.update(t);
      },
      resize: water.setSize,
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
};

/** 远处一条帆船，逆着光 */
function createBoat(stage: Stage) {
  const {three} = stage, cloth = woven({color: hex('#c9a87c'), scale: 5});
  const hull = new three.SphereGeometry(1, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), at = hull.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i += 1) { const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)]; at.setXYZ(i, x * 1.5, y * 0.36 + 0.24 * x * x, z * 0.36 * (1 - 0.5 * Math.max(0, x))); }
  hull.computeVertexNormals();
  const sail = (wide: number, tall: number) => { const g = new three.PlaneGeometry(1, 1, 20, 24), p = g.getAttribute('position'); for (let i = 0; i < p.count; i += 1) { const [u, v] = [p.getX(i) + 0.5, p.getY(i) + 0.5], w = wide * (1 - 0.72 * v); p.setXYZ(i, u * w, v * tall, 0.22 * wide * Math.sin(Math.PI * u) * (1 - 0.5 * v)); } g.computeVertexNormals(); return g; };
  const lit = `${cloth.surface} albedo *= 1. - .35*stripe(vLocal.y*2.6, .05); glow = albedo*uSunColor*.3;`;
  const parts = [
    createSolids(stage, {geometry: hull, thin: true, color: hex('#1c0d08'), roughness: 0.9}),
    createSolids(stage, {geometry: new three.CylinderGeometry(0.02, 0.035, 3.1, 12).translate(0.1, 1.65, 0), color: hex('#3a2415'), roughness: 0.7}),
    createSolids(stage, {geometry: sail(-1.35, 2.5).translate(0.06, 0.45, 0), thin: true, ...cloth, surface: lit}),
    createSolids(stage, {geometry: sail(1.1, 2.1).translate(0.18, 0.4, 0), thin: true, ...cloth, surface: lit}),
  ];
  return {parts, update(t: number) { for (const part of parts) { part.place(0, [4.6 - t * 0.2, 0.03 + 0.04 * Math.sin(t * 1.6), -17], [1, 1, 1], [0.02 * Math.sin(t * 1.3), Math.PI + 0.35, 0.04 * Math.sin(t * 1.1)]); part.commit(); } }};
}
