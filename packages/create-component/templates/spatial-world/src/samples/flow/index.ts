/**
 * 一阵风变成彩虹：风推动叶片，电顺着线跑进灯里，光穿过三棱镜散成颜色。`stage/flow.ts` 的三种走法各演一段。
 * 看两件事：镜头跟着“那股东西”走，它走到哪儿，哪儿的东西才动、才亮；三段是同一条路，没有断开重来。
 */
import type * as THREE from 'three';
import {cinema, studio} from '../../stage/cinema';
import {createFlow, trace} from '../../stage/flow';
import {add, ease, hex, mix, mix3, scale, seededRandom, softEase, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {brushed, clay, lacquer, wood} from '../../stage/surfaces';
import {createRig, follow, sunAt} from '../../stage/timeline';
import type {CameraKey, Light, Path, World} from '../../stage/types';

const HUB: V3 = [-3, 1.5, 0];
/** 电线：从塔脚贴着桌面绕到灯的背后 */
const WIRE: V3[] = [[-2.96, 0.03, 0.02], [-2.72, 0.03, 0.1], [-2.3, 0.03, 0.66], [-1.65, 0.03, 0.98], [-0.95, 0.03, 0.62], [-0.4, 0.03, 0.36], [0.02, 0.1, 0.44], [0.24, 0.36, 0.47]];
const wire = trace(WIRE);
/** 光路，都在离桌面 LEVEL 高的一个平面里 */
const LEVEL = 0.38;
const [ENTER, LEAVE]: [V3, V3] = [[1.82, LEVEL, -0.1], [2.18, LEVEL, -0.1]];
const LENS: V3 = [0.62, LEVEL, -0.1 + 1.2 * Math.tan(0.35)];
const SCREEN = {at: [3.75, 0.46, 0.5] as V3, turn: -0.8, wide: 1.5, tall: 0.92};
const COLORS = ['#ff2a1a', '#ff8a12', '#ffd921', '#3fe04a', '#21b8ff', '#5a48ff'].map(color => scale(hex(color), 2.2));
/** 第 i 种颜色从棱镜出来，落在纸屏的哪一点 */
const landing = (i: number): V3 => {
  const angle = 0.2 + i * 0.045;
  const [nx, nz] = [Math.sin(SCREEN.turn), Math.cos(SCREEN.turn)];
  const far = ((SCREEN.at[0] - LEAVE[0]) * nx + (SCREEN.at[2] - LEAVE[2]) * nz) / (Math.cos(angle) * nx + Math.sin(angle) * nz);
  return [LEAVE[0] + Math.cos(angle) * far, LEVEL, LEAVE[2] + Math.sin(angle) * far];
};
/** 落点在纸屏上的横坐标，贴花纹用 */
const across = (p: V3) => ((p[0] - SCREEN.at[0]) * Math.cos(SCREEN.turn) - (p[2] - SCREEN.at[2]) * Math.sin(SCREEN.turn)) / SCREEN.wide;

type FlowPath = Path & {
  /** 电走了多长，和 wire 同一个单位 */
  currentAt(t: number): number;
  lampAt(t: number): number;
  beamAt(t: number): number;
  fanAt(t: number): number;
  /** 叶片转过多少 */
  turnAt(t: number): number;
};

/** 相对主角写。主角先是叶轮，再是跑在最前面的那粒电，然后是光 */
const camera: CameraKey[] = [
  {beat: 'wind', at: 0, eye: [-2.3, 0.5, 2.3], look: [0.1, 0, 0], fov: 38},
  {beat: 'wind', at: 0.8, eye: [-1.5, 0.35, 2.5], look: [0.1, -0.2, 0], fov: 38},
  {beat: 'wire', at: 0.24, eye: [-0.9, 0.42, 0.95], look: [0.2, 0.02, 0], fov: 38},
  {beat: 'wire', at: 0.8, eye: [-0.95, 0.4, 0.95], look: [0.3, 0.1, -0.05], fov: 38},
  {beat: 'light', at: 0.3, eye: [-0.6, 0.85, 1.9], look: [0.4, 0, 0], fov: 38},
  {beat: 'light', at: 1, eye: [-1.5, 1.15, 2.7], look: [0.1, 0, 0.1], fov: 38},
  {beat: 'all', at: 0.55, eye: [-0.5, 1.8, 6.9], look: [-0.05, 0.2, 0], fov: 40},
  {beat: 'all', at: 1, eye: [-0.3, 1.75, 6.8], look: [-0.05, 0.2, 0], fov: 40},
];
const light: Light = {sun: sunAt(34, -48), sunColor: [1.5, 1.25, 1.02], zenith: [0.02, 0.024, 0.036], horizon: [0.05, 0.05, 0.062], glow: [0.1, 0.075, 0.05], fog: 0};
const air = {haze: 0.004, veil: 0, disc: 0, stars: 0};

export const world: World<FlowPath> = {
  story: {
    title: '一阵风变成彩虹', description: '风推动叶片，电顺着线跑进灯里，光穿过三棱镜散开。结构为示意，不按比例。',
    beats: [
      {id: 'wind', seconds: 3, label: '风推着叶片转起来'}, {id: 'wire', seconds: 3.6, label: '跟着一粒电沿着线跑'},
      {id: 'light', seconds: 3, label: '灯亮，光穿过棱镜散开'}, {id: 'all', seconds: 3.4, label: '退开看全，一条路没断过'},
    ],
    words: {}, narration: [],
    sound: {
      layers: [{kind: 'wind', from: ['wind', 0], to: ['wire', 0.3], gain: 0.6}, {kind: 'hum', from: ['wire', 0], to: ['all', 1], gain: 0.22}, {kind: 'air', from: ['wind', 0], to: ['all', 1], gain: 0.3}],
      hits: [{kind: 'click', at: ['light', 0], gain: 0.5}, {kind: 'chime', at: ['light', 0.55], gain: 0.4}],
      sprinkles: [{kind: 'ticks', from: ['wire', 0], to: ['wire', 0.95], perSecond: 9, gain: 0.25}, {kind: 'sparkle', from: ['light', 0.5], to: ['all', 0.4], perSecond: 6, gain: 0.25}],
      pads: [{from: ['wind', 0], to: ['all', 1], notes: [110, 165, 247], gain: 0.4}],
    },
  },
  air,
  look: cinema({grade: {...studio, bloomFrom: 1.4, bloom: 0.45, contrast: 1.1}, air}),

  createPath(timeline) {
    const when = timeline.when;
    const currentAt = (t: number) => wire.length * mix(ease(when('wire', 0), when('wire', 1), t), (t - when('wire', 0)) / (when('wire', 1) - when('wire', 0)), 0.6);
    const lampAt = (t: number) => softEase(when('light', 0), when('light', 0.14), t);
    const beamAt = (t: number) => ease(when('light', 0.06), when('light', 0.4), t);
    const fanAt = (t: number) => ease(when('light', 0.4), when('light', 0.8), t);
    const subjectAt = (t: number): V3 => {
      const onWire = mix3(HUB, wire.at(Math.max(0, currentAt(t)) / wire.length), softEase(when('wind', 0.72), when('wire', 0.22), t));
      const onLight = mix3(onWire, mix3(LENS, [2.5, LEVEL, 0.1], beamAt(t)), softEase(when('wire', 0.9), when('light', 0.3), t));
      return mix3(onLight, [0.45, 0.6, 0], softEase(when('light', 0.9), when('all', 0.6), t));
    };
    return {
      timeline, lightAt: () => light, subjectAt, currentAt, lampAt, beamAt, fanAt,
      cameraAt: follow(timeline, createRig(timeline, camera), subjectAt),
      turnAt: t => { const x = Math.max(0, t - 0.7); return 5.2 * (x < 1.6 ? (x * x) / 3.2 : x - 0.8); },     // 先慢后快，到了转速就匀着转
    };
  },

  build(stage) {
    const {three} = stage;
    const random = seededRandom(stage.seed);
    const lathe = (points: [number, number][]) => new three.LatheGeometry(points.map(p => new three.Vector2(...p)), 64);
    const one = (input: Parameters<typeof createSolids>[1], at: V3, size: V3 = [1, 1, 1], turn: V3 = [0, 0, 0]) => {
      const solid = createSolids(stage, input);
      solid.place(0, at, size, turn);
      solid.commit();
      return solid;
    };

    const table = one({geometry: new three.BoxGeometry(12, 0.2, 5.4), ...wood({color: hex('#3a2419'), scale: 0.6})}, [0.4, -0.1, 0]);
    const tower = one({geometry: lathe([[0, 0], [0.3, 0], [0.3, 0.03], [0.09, 0.07], [0.055, 0.3], [0.035, 1.5], [0, 1.5]]), ...clay({color: hex('#d8cfc0')})}, [HUB[0], 0, 0]);
    const nose = one({geometry: lathe([[0, -0.16], [0.05, -0.15], [0.085, -0.06], [0.085, 0.16], [0.06, 0.2], [0, 0.21]]), ...brushed({along: 'y'})}, add(HUB, [0.02, 0, 0]), [1, 1, 1], [0, 0, -Math.PI / 2]);
    // 叶片：根部厚、梢部薄，从根到梢慢慢拧过来
    const blade = new three.BoxGeometry(1, 1, 1, 1, 28, 6);
    const at = blade.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i += 1) {
      const u = at.getY(i) + 0.5;
      const chord = at.getZ(i) * (0.07 + 0.2 * Math.sin(Math.PI * Math.min(1, u * 0.8 + 0.2)) ** 1.2);
      const thick = at.getX(i) * 0.05 * (1 - 0.7 * u) * (1 - 2.2 * at.getZ(i) ** 2);
      const twist = 0.95 - 0.7 * u;
      at.setXYZ(i, thick * Math.cos(twist) + chord * Math.sin(twist), 0.05 + u * 1.05, chord * Math.cos(twist) - thick * Math.sin(twist));
    }
    blade.computeVertexNormals();
    const blades = createSolids(stage, {geometry: blade, count: 3, color: hex('#cfc6b6'), roughness: 0.5});

    const cable = one({geometry: new three.TubeGeometry(new three.CatmullRomCurve3(Array.from({length: 60}, (_, i) => new three.Vector3(...wire.at(i / 59)))), 160, 0.026, 12), ...lacquer({color: hex('#1b1d22'), scale: 3})}, [0, 0, 0]);
    // 灯：一个小黑匣子，前面开一道竖缝
    const aim = 0.35;
    const lampAt: V3 = [LENS[0] - 0.24, 0, LENS[2] + 0.09];
    const lamp = one({
      geometry: new three.BoxGeometry(0.5, 0.62, 0.42), ...lacquer({color: hex('#22252c')}), declare: 'uniform float uLit;', uniforms: {uLit: {value: 0}},
      surface: `${lacquer().surface} { float slit = (1. - smoothstep(.02, .035, abs(vLocal.z)))*(1. - smoothstep(.1, .13, abs(vLocal.y - .07)))*step(.249, vLocal.x); albedo *= 1. - slit; glow += vec3(9., 7.6, 5.6)*slit*uLit; }`,
    }, [lampAt[0], 0.31, lampAt[2]], [1, 1, 1], [0, aim, 0]);
    // 棱镜：竖着站的三棱柱，尖朝里。改成只往画面上加光、不挡后面，里里外外的光束和棱都看得见，就是玻璃了
    const glass = new three.CylinderGeometry(0.44, 0.44, 0.72, 3, 1).toNonIndexed();
    glass.computeVertexNormals();
    const prism = one({
      geometry: glass, color: hex('#05090c'), roughness: 0.07, thin: true, declare: 'uniform float uLit;', uniforms: {uLit: {value: 0}},
      surface: /* glsl */ `{
        float out_ = length(vLocal.xz);                                     // 离竖轴越远越靠近棱
        float rib = smoothstep(.4, .437, out_) + smoothstep(.345, .358, abs(vLocal.y))*step(abs(n.y), .5);
        float slant = pow(1. - abs(dot(n, normalize(cameraPosition - vWorld))), 2.);
        glow += vec3(.34, .46, .55)*rib*.55 + vec3(.03, .045, .06)*(.3 + slant*2.) + vec3(.1, .12, .14)*uLit*(.15 + rib);
      }`,
    }, [2, 0.366, 0.1], [1, 1, 1], [0, Math.PI, 0]);
    Object.assign(prism.mesh.material, {transparent: true, depthWrite: false, blending: three.AdditiveBlending});
    const spots = COLORS.map((_, i) => across(landing(i)));
    const screen = one({
      geometry: new three.BoxGeometry(SCREEN.wide, SCREEN.tall, 0.03), color: hex('#8d877c'), roughness: 0.95, declare: 'uniform float uLit;', uniforms: {uLit: {value: 0}},
      surface: `if (vLocal.z > .014) { float x = vLocal.x/${SCREEN.wide.toFixed(3)}, y = 1. - smoothstep(.09, .16, abs(vLocal.y - ${(LEVEL - SCREEN.at[1]).toFixed(3)}));
        ${spots.map((x, i) => `glow += vec3(${COLORS[i]!.map(c => (c * 1.1).toFixed(3)).join(', ')})*exp(-pow((x - ${x.toFixed(4)})/.03, 2.))*y*uLit;`).join(' ')} }`,
    }, SCREEN.at, [1, 1, 1], [0, SCREEN.turn, 0]);

    // 风：先直着来，过了叶轮就跟着打旋
    const gusts = Array.from({length: 16}, (_, i): V3[] => {
      const [angle, r] = [i * 2.4, 0.25 + 0.85 * Math.sqrt((i + 0.5) / 16)];
      return Array.from({length: 12}, (_, k): V3 => {
        const x = -3.6 + k * 0.62;
        const past = Math.max(0, x - 0.1);
        const swirl = angle - past * 0.85;
        const wide = r * (1 + 0.1 * past) + (x < -0.5 ? 0.12 * Math.sin(k + i) : 0);
        return [HUB[0] + x, HUB[1] + Math.cos(swirl) * wide, Math.sin(swirl) * wide];
      });
    });
    const wind = createFlow(stage, {kind: 'wisp', paths: gusts, color: [0.62, 0.78, 0.95], width: 0.014, strands: 5, spread: 0.12, gap: 1, speed: 2.6});
    const current = createFlow(stage, {kind: 'beads', paths: [WIRE], color: [2.6, 1.25, 0.28], width: 0.026, gap: 0.3});
    const beam = createFlow(stage, {kind: 'light', paths: [[LENS, ENTER, LEAVE]], straight: true, color: [2.4, 2.1, 1.7], width: 0.022});
    const fan = createFlow(stage, {kind: 'light', paths: COLORS.map((_, i) => [LEAVE, landing(i)]), straight: true, color: i => COLORS[i]!, width: 0.018});
    const dust = random() * 6;

    const solids = [table, tower, nose, blades, cable, lamp, prism, screen];
    const flows = [wind, current, beam, fan];
    const shadow = createShadow(stage, solids, {center: [0.4, 0.5, 0], reach: 5.4, size: 2048});
    shadow.cover(...solids);
    const sky = createSky(three, stage.noise, stage.air);
    return {
      objects: [shadow.mesh, sky.mesh, ...solids.map(solid => solid.mesh), ...flows.map(flow => flow.mesh)],
      update(path, t, height) {
        for (let i = 0; i < 3; i += 1) blades.place(i, add(HUB, [-0.13, 0, 0]), [1, 1, 1], [dust + path.turnAt(t) + (i * Math.PI * 2) / 3, 0, 0]);
        blades.commit();
        shadow.refresh();
        const [lit, run] = [path.lampAt(t), path.currentAt(t)];
        wind.update({reach: ease(-1.2, 2, t), alpha: mix(0.75, 0.4, ease(2.6, 3.8, t)), height});
        current.update({reach: Math.min(1, run / wire.length), alpha: run > 0 ? 1 : 0, height, moved: run});    // 头一粒正好在最前面，镜头跟的就是它
        beam.update({reach: path.beamAt(t), alpha: lit, height});
        fan.update({reach: path.fanAt(t), alpha: 0.9, height});
        lamp.uniforms.uLit!.value = lit;
        prism.uniforms.uLit!.value = ease(0.8, 1, path.beamAt(t));
        screen.uniforms.uLit!.value = ease(0.85, 1, path.fanAt(t));
      },
      dispose() { for (const part of [...solids, ...flows, shadow, sky]) part.dispose(); },
    };
  },
};
