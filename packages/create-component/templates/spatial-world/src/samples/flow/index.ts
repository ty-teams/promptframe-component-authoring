/**
 * 一阵风变成彩虹：傍晚，窗开着，风吹起纱帘，推着桌上的小风车；电顺着线跑，天跟着黑下来；灯亮了，光穿过玻璃，在墙上铺开一道彩虹。
 * 镜头一直跟着“那股东西”走，它走到哪儿，哪儿的东西才动、才亮，从头到尾没断过。
 *
 * 什么题目用它：能量、信号、钱、消息，从一处传到另一处，中间换了几次样子。结构是示意，不按比例。没有东西在传的题目别用。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   一件事推着下一件   currentAt、beamAt、fanAt：几段走法首尾相接，subjectAt 把它们连成一条路，镜头跟着 subjectAt
 *   天跟着黑下来       dusk 和 DAY、NIGHT：一段路走完，傍晚成了夜里，后面的光才显得亮
 *   玻璃和彩虹         prism.ts：真的折射，连着变的颜色，照在墙上、桌面上都有
 *   飘起来的纱帘       createCurtain：鼓起来、落下去都是时间算出来的
 */
import type * as THREE from 'three';
import {cinema, studio} from '../../stage/cinema';
import {createFlow, trace} from '../../stage/flow';
import {add, ease, hex, mix, mix3, scale, softEase, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {brushed, lacquer, wood, woven} from '../../stage/surfaces';
import type {Timeline} from '../../stage/timeline';
import type {Light, Path, Stage, World} from '../../stage/types';
import {LEVEL, RAINBOW_GLSL, createPrism, lightPath} from './prism';

// ---------------------------------------------------------------- 东西摆在哪
/** 后墙在 z 多远；窗的正中和半宽、半高 */
const WALL = -2.1, WINDOW = {x: -3.25, y: 1.98, wide: 1.2, tall: 1.2};
const HUB: V3 = [-3, 1.42, 0.1], GLASS_AT: [number, number] = [2.05, 0.35], TURN = -0.425;
const LIGHT = lightPath(GLASS_AT, TURN), GO: V3 = [Math.cos(LIGHT.coming), 0, Math.sin(LIGHT.coming)], LENS: V3 = [LIGHT.enter[0] - GO[0] * 1.4, LEVEL, LIGHT.enter[1] - GO[2] * 1.4], TAIL = add(LENS, scale(GO, -0.62));
/** 彩虹正中落在墙上哪里，离玻璃多远 */
const MIDDLE = (LIGHT.red + LIGHT.violet) / 2, THROW = (WALL - LIGHT.leave[1]) / Math.sin(MIDDLE), LANDS: V3 = [LIGHT.leave[0] + Math.cos(MIDDLE) * THROW, LEVEL, WALL];
/** 电线：从塔脚贴着桌面绕到灯的背后 */
const WIRE: V3[] = [[-2.96, 0.03, 0.14], [-2.72, 0.022, 0.3], [-2.3, 0.022, 0.86], [-1.65, 0.022, 1.12], [-0.98, 0.022, 0.82], [-0.52, 0.022, 0.6], [-0.3, 0.1, 0.62], add(TAIL, [-0.09, -0.06, 0.01]), add(TAIL, [0.02, 0, 0])], wire = trace(WIRE);

// ---------------------------------------------------------------- 光：傍晚到夜里
const SUN: V3 = scale([-0.3, 0.32, -0.9], 1 / Math.hypot(0.3, 0.32, 0.9));
const DAY: Light = {sun: SUN, sunColor: [3.1, 1.75, 0.8], zenith: [0.06, 0.08, 0.13], horizon: [0.3, 0.19, 0.13], glow: [0.95, 0.42, 0.15], fog: 0};
const NIGHT: Light = {sun: SUN, sunColor: [0.22, 0.4, 0.8], zenith: [0.02, 0.042, 0.105], horizon: [0.065, 0.105, 0.22], glow: [0.03, 0.04, 0.07], fog: 0};
const air = {haze: 0.004, veil: 0.6, disc: 0.5, stars: 0.6};

type FlowPath = Path & {/** 电走了多长，和 wire 同一个单位 */ currentAt(t: number): number; lampAt(t: number): number; /** 0 到 1 走到玻璃，到 2 穿过去 */ beamAt(t: number): number; /** 彩虹走出玻璃多远 */ fanAt(t: number): number; /** 叶片转过多少 */ turnAt(t: number): number; /** 天黑了几成 */ dusk(t: number): number; focusAt(t: number): number};

/**
 * 镜头的几站，都相对“主角”写：主角先是叶轮，再是最前面那粒电，然后是光，最后是整间屋子。
 * at 是哪一刻开始往那儿走，slow 是走得多慢（秒），drift 是到了以后每秒接着漂多少。快慢各不相同、一站叠着一站，所以没有同时起步、同时停。
 */
type Stop = {beat: string; at: number; slow: number; eye: V3; look: V3; fov: number; drift: V3};
const STOPS: Stop[] = [
  {beat: 'wind', at: 0, slow: 1, eye: [1.55, 0.05, 2.5], look: [-0.05, 0.1, 0], fov: 38, drift: [-0.13, 0.015, -0.05]},
  {beat: 'wire', at: -0.12, slow: 0.62, eye: [-0.78, 0.4, 1.02], look: [0.42, 0.05, -0.1], fov: 40, drift: [0, 0, 0]},
  {beat: 'light', at: -0.05, slow: 0.6, eye: [-0.5, 0.5, 1.85], look: [0.05, 0.02, 0], fov: 36, drift: [0.1, -0.015, -0.02]},
  {beat: 'light', at: 0.62, slow: 0.75, eye: [-1.6, 0.62, 3.3], look: [-0.1, 0.12, 0], fov: 38, drift: [0.03, 0.01, 0.02]},
  {beat: 'all', at: 0.05, slow: 0.8, eye: [0.3, 0.8, 7.5], look: [0.05, 0, 0], fov: 39, drift: [0.05, 0.02, 0.08]},
];

const createPath = (timeline: Timeline): FlowPath => {
  const {when} = timeline, from = STOPS.map(stop => when(stop.beat, stop.at));
  const go = (s: number, slow: number) => { const u = Math.max(0, s) / slow; return 1 - (1 + u + (u * u) / 2) * Math.exp(-u); };      // 从静止慢慢走起来，长长地收住
  const along = <T,>(pick: (stop: Stop) => T, blend: (a: T, b: T, u: number) => T, early: number) => (t: number) => STOPS.slice(1).reduce((now, stop, i) => blend(now, pick(stop), go(t - from[i + 1]! + early, stop.slow)), pick(STOPS[0]!));
  const drift = (t: number) => STOPS.reduce<V3>((sum, stop, i) => { const next = from[i + 1], s = Math.max(0, t - from[i]!); return add(sum, scale(stop.drift, (i ? s * go(s, 1) : t) * (next === undefined ? 1 : 1 - go(t - next, STOPS[i + 1]!.slow)))); }, [0, 0, 0]);
  const eye = along(stop => stop.eye, mix3, 0), look = along(stop => stop.look, mix3, 0.35), fov = along(stop => stop.fov, mix, -0.2);

  const [run, stop] = [when('wire', 0), when('wire', 1)], currentAt = (t: number) => wire.length * mix(ease(run, stop, t), (t - run) / (stop - run), 0.6);
  const lampAt = (t: number) => softEase(when('light', 0), when('light', 0.12), t);
  const beamAt = (t: number) => 2 * ease(when('light', 0.06), when('light', 0.5), t), fanAt = (t: number) => (THROW + 1.6) * softEase(when('light', 0.36), when('light', 0.86), t);
  const subjectAt = (t: number): V3 => {
    const onWire = mix3(HUB, wire.at(Math.min(1, Math.max(0, currentAt(t)) / wire.length)), softEase(run - 0.7, run + 0.9, t));
    const onGlass = mix3(onWire, [GLASS_AT[0], LEVEL, GLASS_AT[1]], softEase(when('wire', 0.88), when('light', 0.42), t));
    return mix3(mix3(onGlass, [LANDS[0] - 0.4, LANDS[1] + 0.1, LANDS[2] + 0.8], softEase(when('light', 0.52), when('all', 0.12), t)), [0.55, 1.12, -0.6], softEase(when('all', 0), when('all', 0.7), t));
  };
  const dusk = (t: number) => softEase(run - 0.3, when('light', 0.1), t), cameraAt = (t: number) => { const at = subjectAt(t); return {eye: add(add(at, eye(t)), drift(t)), look: add(subjectAt(t + 0.12), look(t)), up: [0, 1, 0] as V3, fov: fov(t), near: 0.05}; };
  return {
    timeline, subjectAt, currentAt, lampAt, beamAt, fanAt, dusk, cameraAt,
    focusAt: t => Math.hypot(...add(mix3(subjectAt(t), LANDS, softEase(when('light', 0.55), when('all', 0), t)), scale(cameraAt(t).eye, -1))),
    lightAt: t => { const u = dusk(t), c = (name: 'sunColor' | 'zenith' | 'horizon' | 'glow') => mix3(DAY[name], NIGHT[name], u); return {sun: SUN, sunColor: c('sunColor'), zenith: c('zenith'), horizon: c('horizon'), glow: c('glow'), fog: 0}; },
    lampsAt: t => [{at: add(TAIL, [0.1, 0.5, 0.35]), aim: add(TAIL, [0.3, -0.4, 0]), color: [1, 0.62, 0.3], power: 0.5 * lampAt(t), size: 0.3, beam: 150}],      // 灯罩散热缝里漏出来的一点暖光
    turnAt: t => { const x = Math.max(0, t - 0.5); return 5.2 * (x < 1.6 ? (x * x) / 3.2 : x - 0.8); },     // 先慢后快，到了转速就匀着转
  };
};

// ---------------------------------------------------------------- 纱帘
/** 一幅纱帘，挂在 [x, 顶]，往屋里鼓。side 是往哪边收 */
function createCurtain(stage: Stage, {x, top, wide, tall, side}: {x: number; top: number; wide: number; tall: number; side: number}) {
  const {three} = stage, across = 64, down = 40, sheet = new three.PlaneGeometry(1, 1, across, down), spot = sheet.getAttribute('position') as THREE.BufferAttribute;
  const cloth = createSolids(stage, {geometry: sheet, thin: true, color: hex('#e9dfcc'), roughness: 0.95, through: [0.62, 0.52, 0.4], surface: '{ vec2 q = vec2(vLocal.x, vLocal.y)*260.; float weave = .5 + .5*sin(q.x)*sin(q.y); albedo *= mix(1., .8 + .3*weave, fadeDetail(q*.32)); through *= .75 + .4*noiseOn(vec3(vLocal.xy*vec2(6., .4), 0.), vec3(0., 0., 1.)).g; }'});
  cloth.place(0, [0, 0, 0]);
  cloth.commit();
  return {
    ...cloth,
    hang(t: number) {
      const gust = 0.55 + 0.3 * Math.sin(t * 1.1 + x) + 0.15 * Math.sin(t * 2.3 + x * 2);
      for (let j = 0; j <= down; j += 1) for (let i = 0; i <= across; i += 1) {
        const u = i / across, v = j / down, loose = v ** 1.35, fold = Math.sin(u * 34 + 0.8 * Math.sin(v * 3 + t * 0.7)) * 0.032 * (1 - 0.35 * loose);
        const billow = gust * loose * (0.34 + 0.2 * Math.sin(u * 3.1 + 0.4)) + 0.07 * loose * Math.sin(v * 7 - t * 4.2 + u * 5);
        spot.setXYZ(j * (across + 1) + i, x + side * (u * wide * (1 + 0.18 * gust * loose) + 0.05 * loose * Math.sin(t * 1.7 + v * 4)), top - v * tall * (1 - 0.07 * gust * loose), WALL + 0.17 + fold + billow);
      }
      spot.needsUpdate = true;
      sheet.computeVertexNormals();
    },
  };
}

export const world: World<FlowPath> = {
  story: {
    title: '一阵风变成彩虹', description: '风推动叶片，电顺着线跑进灯里，光穿过玻璃散成彩虹。结构为示意，不按比例。',
    beats: [
      {id: 'wind', seconds: 3.6, label: '傍晚，风吹起纱帘，推着叶片转起来'}, {id: 'wire', seconds: 4, label: '跟着一粒电沿着线跑，天黑下来'},
      {id: 'light', seconds: 4.6, label: '灯亮，光穿过玻璃散开'}, {id: 'all', seconds: 4.8, label: '退开，墙上一道彩虹'},
    ],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'wind', from: ['wind', 0], to: ['wire', 0.5], gain: [0.6, 0.2]}, {kind: 'hum', from: ['wire', 0], to: ['all', 1], gain: 0.2}, {kind: 'air', from: ['wind', 0], to: ['all', 1], gain: 0.3}],
      hits: [{kind: 'click', at: ['light', 0], gain: 0.5}, {kind: 'chime', at: ['light', 0.5], gain: 0.35}],
      sprinkles: [{kind: 'ticks', from: ['wire', 0], to: ['wire', 0.95], perSecond: 9, gain: 0.22}, {kind: 'sparkle', from: ['light', 0.5], to: ['all', 0.4], perSecond: 6, gain: 0.22}],
      pads: [{from: ['wind', 0], to: ['light', 0.4], notes: [110, 165, 247], gain: 0.35}, {from: ['light', 0.4], to: ['all', 1], notes: [131, 196, 330, 494], gain: 0.45}],
    },
  },
  air,
  look: cinema<FlowPath>({grade: {...studio, bloomFrom: 1.3, bloom: 0.4, contrast: 1.1, vignette: 0.14, contact: 0.7}, air, extras: () => ({focus: (path, t) => ({distance: path.focusAt(t), blur: 0.3})})}),
  createPath,

  build(stage) {
    const {three} = stage, lathe = (points: [number, number][], around = 96) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), around), solids: ReturnType<typeof createSolids>[] = [];
    const one = (input: Parameters<typeof createSolids>[1], at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0]) => { const solid = createSolids(stage, input); solid.place(0, at, [1, 1, 1], turn); solid.commit(); solids.push(solid); return solid; };
    const wall = hex('#3f6468'), boards = hex('#4a2a18'), uLit = {value: 0}, numbers = (v: V3) => `vec3(${v.map(x => x.toFixed(4)).join(', ')})`, inWindow = `max(abs(p.x - ${WINDOW.x.toFixed(3)})/${WINDOW.wide.toFixed(3)}, abs(p.y - ${WINDOW.y.toFixed(3)})/${WINDOW.tall.toFixed(3)}) < 1.`;

    // 玻璃照见的屋子：桌面、后墙、窗、灯口。大样对得上就行，折过几次谁也看不出细处
    const prism = createPrism(stage, {center: GLASS_AT, turn: TURN, wall: WALL, room: {uniforms: {uLit}, declare: /* glsl */ `
      uniform float uLit;
      vec3 around_(vec3 albedo, vec3 n){ vec3 side = normalize(vec3(uSun.x, .12, uSun.z)); return albedo*((uZenith*4.2 + uHorizon*.9)*max(.42 + .58*n.y, .03) + (uHorizon*.55 + uGlow*.3)*max(dot(n, side)*.7 + .3, 0.)); }
      vec3 room(vec3 o, vec3 d){
        float down = d.y < -1e-4 ? -o.y/d.y : 1e5; if (o.z + d.z*down > 2.9) down = 1e5;      // 桌子只到这里，再往前是没点灯的半间屋
        float back = d.z < -1e-4 ? (${WALL.toFixed(3)} - o.z)/d.z : 1e5; vec3 c;
        if (down < back) { vec3 p = o + d*down; float grain = texture2D(uNoise, p.xz*vec2(.09, .8)).g; c = around_(${numbers(boards)}*(.5 + grain), vec3(0., 1., 0.)) + (uHorizon*.2 + uZenith*.3)*(.4 + 1.2*grain); c += ${numbers(boards)}*uLit*.35/(1. + 3.*dot(p.xz - vec2(${LENS[0].toFixed(3)}, ${LENS[2].toFixed(3)}), p.xz - vec2(${LENS[0].toFixed(3)}, ${LENS[2].toFixed(3)}))); }
        else if (back < 1e4) { vec3 p = o + d*back; c = ${inWindow} ? skyColor(d)*1.1 : around_(${numbers(wall)}, vec3(0., 0., 1.)) + ${numbers(wall)}*rainbowOn(p, vec3(0., 0., 1.))*1.6; }
        else c = uHorizon*.28 + uZenith*.5 + (uHorizon*9. + uZenith*6.)*exp(-pow((atan(d.x, d.z) - .7)/.2, 4.))*smoothstep(-.15, .05, d.y)*(1. - smoothstep(.55, .7, d.y));
        vec3 k = ${numbers(LENS)} - o; float b = dot(k, d); if (b > 0.) c += vec3(10., 8., 5.4)*uLit*exp(-(dot(k, k) - b*b)*700.);
        return c;
      }`}});

    const table = wood({color: boards, scale: 0.7});
    one({geometry: new three.BoxGeometry(13, 0.2, 5), ...table, roughness: 0.3, declare: RAINBOW_GLSL, uniforms: prism.uniforms, surface: `${table.surface}{
      rough = .24 + .25*rough; glow += albedo*rainbowOn(vWorld, n)*1.2;
      vec3 d = reflect(normalize(vWorld - cameraPosition), normalize(mix(vec3(0., 1., 0.), n, .35)));                        // 漆过的桌面，墙上的彩虹倒映在里头
      if (vLocal.y > .09 && d.z < -.001) { vec3 c = vec3(0.); for (int i = 0; i < 5; i++) { vec3 e = d + vec3(0., (float(i) - 2.)*.05*(d.y + .1), 0.); c += rainbowOn(vWorld + e*(${WALL.toFixed(3)} - vWorld.z)/e.z, vec3(0., 0., 1.)); } glow += c*.2*(.02 + .5*pow(1. - max(d.y, 0.), 5.)); }
    }`}, [0.6, -0.1, 0.4]);
    one({geometry: new three.PlaneGeometry(24, 9), thin: true, color: wall, roughness: 0.94, declare: RAINBOW_GLSL, uniforms: prism.uniforms, surface: /* glsl */ `{
      vec3 p = vWorld; if (${inWindow}) discard;
      vec4 trowel = noiseOn(vWorld*.35, n), sand = noiseOn(vWorld*3., n);
      albedo *= .78 + .3*trowel.g + .18*(sand.b - .5); n = bumped(bumped(n, vWorld*.5, .02), vWorld*4., .0016);
      glow += (albedo*.75 + .12)*rainbowOn(vWorld, n)*1.6;
    }`}, [0, 2.5, WALL]);
    // 窗框、窗棂、窗台
    const paint = {...lacquer({color: hex('#d9cdb6')}), roughness: 0.4}, {x: wx, y: wy, wide: ww, tall: wt} = WINDOW;
    for (const [w, h, d, x, y, z] of [[0.09, wt * 2 + 0.18, 0.2, -ww, 0, 0], [0.09, wt * 2 + 0.18, 0.2, ww, 0, 0], [ww * 2 + 0.18, 0.09, 0.2, 0, wt, 0], [ww * 2 + 0.34, 0.07, 0.36, 0, -wt - 0.02, 0.08], [0.045, wt * 2, 0.05, 0, 0, -0.05], [ww * 2, 0.04, 0.05, 0, 0.32, -0.05]] as const) one({geometry: new three.BoxGeometry(w, h, d), ...paint}, [wx + x, wy + y, WALL + z]);
    const brass = brushed({color: hex('#c99a4a'), along: 'y', scale: 1.4}), black = lacquer({color: hex('#15171b')});
    one({geometry: new three.CylinderGeometry(0.018, 0.018, ww * 2 + 0.9, 20).rotateZ(Math.PI / 2), ...brass}, [wx, wy + wt + 0.17, WALL + 0.17]);
    const curtains = [createCurtain(stage, {x: wx - ww - 0.3, top: wy + wt + 0.16, wide: 0.95, tall: 2.95, side: 1}), createCurtain(stage, {x: wx + ww + 0.3, top: wy + wt + 0.16, wide: 0.8, tall: 2.95, side: -1})];
    solids.push(...curtains);

    // 小风车：搪瓷的塔，黄铜的机头，叶片根部厚、梢部薄，从根到梢慢慢拧过来
    const enamel = lacquer({color: hex('#e6dcc6')});
    one({geometry: lathe([[0, 0], [0.3, 0], [0.305, 0.008], [0.305, 0.03], [0.29, 0.042], [0.12, 0.062], [0.075, 0.1], [0.058, 0.3], [0.036, HUB[1]], [0, HUB[1]]]), ...enamel}, [HUB[0], 0, HUB[2]]);
    one({geometry: lathe([[0.31, 0], [0.318, 0.004], [0.318, 0.02], [0.31, 0.024]]), ...brass, thin: true}, [HUB[0], 0, HUB[2]]);
    one({geometry: lathe([[0, -0.2], [0.03, -0.19], [0.06, -0.15], [0.078, -0.09], [0.08, -0.05], [0.09, -0.045], [0.09, -0.03], [0.08, -0.025], [0.08, 0.14], [0.06, 0.2], [0, 0.22]]), ...brass}, add(HUB, [0.02, 0, 0]), [0, 0, -Math.PI / 2]);
    const blade = new three.BoxGeometry(1, 1, 1, 4, 40, 12), at = blade.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i += 1) {
      const u = at.getY(i) + 0.5, chord = at.getZ(i) * (0.06 + 0.2 * Math.sin(Math.PI * Math.min(1, u * 0.78 + 0.2)) ** 1.1), thick = at.getX(i) * 0.05 * (1 - 0.7 * u) * Math.sqrt(Math.max(0.02, 1 - 4 * at.getZ(i) ** 2)), twist = 0.95 - 0.7 * u;
      at.setXYZ(i, thick * Math.cos(twist) + chord * Math.sin(twist), 0.05 + u * 0.98, chord * Math.cos(twist) - thick * Math.sin(twist));
    }
    blade.computeVertexNormals();
    const blades = createSolids(stage, {geometry: blade, count: 3, ...enamel, surface: `${enamel.surface}{ float u = vLocal.y; if (abs(u - .9) < .035) albedo = vec3(.42, .05, .025); }`});
    solids.push(blades);

    // 电线包着布；灯是一支黄铜筒，前头一片透镜
    one({geometry: new three.TubeGeometry(new three.CatmullRomCurve3(Array.from({length: 80}, (_, i) => new three.Vector3(...wire.at(i / 79)))), 240, 0.02, 16), ...woven({color: hex('#2a2320'), scale: 6})});
    const tube = (points: [number, number][]) => { const g = lathe(points); g.rotateZ(-Math.PI / 2).rotateY(-LIGHT.coming); return g; };
    one({geometry: tube([[0, -0.64], [0.05, -0.63], [0.1, -0.6], [0.125, -0.55], [0.13, -0.5], [0.13, -0.16], [0.145, -0.155], [0.145, -0.13], [0.13, -0.125], [0.13, -0.04], [0.155, -0.035], [0.16, -0.02], [0.16, 0.02], [0.15, 0.028], [0.128, 0.028], [0.122, 0.0], [0.12, -0.05], [0, -0.05]]), ...brass, uniforms: {uLit}, declare: 'uniform float uLit;', surface: `${brass.surface}{
      vec3 q = vLocal; float a = dot(q, ${numbers(GO)}), slot = step(abs(a + .43), .055)*step(.35, sin(atan(q.y, dot(q, ${numbers([-GO[2], 0, GO[0]])}))*9.))*step(.08, length(q - a*${numbers(GO)}));
      albedo *= 1. - slot; glow += vec3(3., 1.5, .5)*slot*uLit; }`}, LENS);
    one({geometry: new three.SphereGeometry(0.118, 48, 24).scale(1, 1, 0.22).rotateY(Math.PI / 2 - LIGHT.coming), color: [0.02, 0.025, 0.03], roughness: 0.06, uniforms: {uLit}, declare: 'uniform float uLit;', surface: 'glow += vec3(9., 7.4, 5.2)*uLit*exp(-dot(vLocal, vLocal)*90.);'}, add(LENS, scale(GO, -0.004)));
    one({geometry: lathe([[0, 0], [0.17, 0], [0.175, 0.006], [0.175, 0.02], [0.16, 0.03], [0.05, 0.045], [0.024, 0.07], [0.022, LEVEL - 0.13], [0, LEVEL - 0.13]]), ...black}, add(LENS, [-0.34 * GO[0], -LEVEL, -0.34 * GO[2]]));
    // 玻璃底下垫一只薄铜座
    one({geometry: lathe([[0, 0], [0.36, 0], [0.365, 0.004], [0.365, 0.022], [0.355, 0.028], [0, 0.028]]), ...brass}, [GLASS_AT[0], 0, GLASS_AT[1]]);

    // 风：从窗口进来，过了叶轮就跟着打旋
    const gusts = Array.from({length: 9}, (_, i): V3[] => {
      const angle = i * 2.4, r = 0.2 + 0.75 * Math.sqrt((i + 0.5) / 9);
      return Array.from({length: 13}, (_, k): V3 => { const s = k / 12, past = Math.max(0, s - 0.42) * 6, swirl = angle - past * 0.42, open = r * (1 + 0.12 * past); return [mix(WINDOW.x - 0.1, HUB[0] + 2.6, s ** 1.5) + Math.cos(angle) * 0.2 * (1 - s), mix(WINDOW.y - 0.1, HUB[1], ease(0, 0.42, s)) + Math.cos(swirl) * open * 0.8, mix(WALL - 0.6, HUB[2] + 0.5, ease(0, 0.6, s)) + Math.sin(swirl) * open * 0.7]; });
    });
    const wind = createFlow(stage, {kind: 'wisp', paths: gusts, color: [0.95, 0.72, 0.48], width: 0.016, strands: 4, spread: 0.12, gap: 1.6, speed: 2.4});
    const current = createFlow(stage, {kind: 'beads', paths: [WIRE], color: [2.9, 1.3, 0.26], width: 0.024, gap: 0.3});
    const shadow = createShadow(stage, solids, {center: [0, 1, 0], reach: 6.5, size: 2048, soft: 0.03}), sky = createSky(three, stage.noise, stage.air);
    shadow.cover(...solids);
    return {
      objects: [shadow.mesh, sky.mesh, ...solids.map(solid => solid.mesh), ...prism.meshes, wind.mesh, current.mesh],
      update(path, t, height) {
        for (let i = 0; i < 3; i += 1) blades.place(i, add(HUB, [-0.13, 0, 0]), [1, 1, 1], [0.5 + path.turnAt(t) + (i * Math.PI * 2) / 3, 0, 0]);
        blades.commit();
        for (const curtain of curtains) curtain.hang(t);
        shadow.refresh();
        const run = path.currentAt(t), gone = path.fanAt(t);
        uLit.value = path.lampAt(t);
        wind.update({reach: ease(-1.4, 1.8, t), alpha: 0.2 * (1 - 0.8 * path.dusk(t)), height});
        current.update({reach: Math.min(1, run / wire.length), alpha: run > 0 ? 1 : 0, height, moved: run});    // 头一粒正好在最前面，镜头跟的就是它
        prism.update({beam: path.beamAt(t), fan: gone, open: mix(0.3, 1, ease(0.2, THROW * 1.2, gone)), power: path.lampAt(t)});
      },
      dispose() { for (const part of [...solids, prism, wind, current, shadow, sky]) part.dispose(); },
    };
  },
};
