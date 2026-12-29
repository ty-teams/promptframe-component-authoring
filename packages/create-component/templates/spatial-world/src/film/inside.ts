/**
 * 第二幕，钻：弹珠里面。丝带绕着正中拧成一条通道，镜头从里面飞过去，气泡贴着镜头擦过，最后从两片丝带中间的缝里挤出去。
 * 拍法是穿行。前面的丝带自己慢慢立直、发起光来，下一幕它就是极光。
 */
import {studio} from '../stage/cinema';
import {ease, seededRandom, type V3} from '../stage/maths';
import type {Scene} from '../stage/scenes';
import {createSky} from '../stage/sky';
import {createSolids} from '../stage/solids';
import {createRig, sunAt} from '../stage/timeline';
import type {CameraKey, Light, Stage} from '../stage/types';
import {createRibbons, HANGING} from './ribbons';

const camera: CameraKey[] = [
  {beat: 'glide', at: 0, eye: [0, 0, 24], look: [0, 0, 0], fov: 52, roll: 0},
  {beat: 'glide', at: 0.45, eye: [2.2, -1.2, 6], look: [-1.4, 1.4, -16], fov: 50, roll: -9},
  {beat: 'gap', at: 0, eye: [1.2, 1.6, -6], look: [-1, 1.5, -30], fov: 50, roll: -5},
  {beat: 'gap', at: 0.6, eye: [-3, 2, -34], look: [0, 6, -74], fov: 58, roll: 4},
  {beat: 'gap', at: 1, eye: [-2, 3, -46], look: [0, 9, -140], fov: 56, roll: 0},
];
const light: Light = {sun: sunAt(16, 14), sunColor: [2.5, 2, 1.3], zenith: [0.006, 0.05, 0.075], horizon: [0.018, 0.12, 0.15], glow: [0.85, 0.52, 0.22], fog: 0};

function build(stage: Stage) {
  const {three} = stage, random = seededRandom(stage.seed + 21), sky = createSky(three, stage.noise, stage.air), ribbons = createRibbons(stage);
  // 气泡：中间几乎是空的，一圈亮边，一点高光
  const count = 260, bubbles = createSolids(stage, {
    geometry: new three.SphereGeometry(1, 32, 24), color: [0, 0, 0], count, roughness: 0.08,
    surface: /* glsl */ `
      vec3 eye = normalize(vWorld - cameraPosition); float rim = 1. - max(dot(-eye, n), 0.);
      if (rim < .52) discard;
      glow += (skyColor(reflect(eye, n)) + vec3(.35, .6, .6)*pow(rim, 3.))*(.4 + rim*rim);`,
  });
  const spots = Array.from({length: count}, (_, i) => { const a = random() * 6.283, away = 1.6 + random() * 13; return {at: [Math.cos(a) * away, Math.sin(a) * away, 24 - (i / count) * 130] as V3, size: 0.05 + 0.75 * random() ** 7, up: 0.3 + random() * 0.6}; });
  return {
    objects: [sky.mesh, bubbles.mesh, ribbons.mesh],
    update(path: {timeline: {when(id: string, u?: number): number}}, t: number) {
      spots.forEach(({at: [x, y, z], size, up}, i) => bubbles.place(i, [x + Math.sin(t * up + i) * 0.3, y + t * up, z], [size, size * 0.94, size]));
      bubbles.commit();
      ribbons.uniforms.uAurora.value = 0.45 * ease(path.timeline.when('gap', 0.35), path.timeline.when('gap', 1), t);
    },
    dispose() { for (const part of [sky, bubbles, ribbons]) part.dispose(); },
  };
}

export const inside: Scene = {
  beats: [{id: 'glide', seconds: 2, label: '弹珠里面，绕着丝带飞'}, {id: 'gap', seconds: 2.8, label: '从丝带的缝里挤过去'}],
  sound: {
    layers: [{kind: 'stream', from: ['glide', 0], to: ['gap', 1], gain: 0.35, follow: 0.6}],
    hits: [{kind: 'whoosh', at: ['gap', 0.35], gain: 0.6}], sprinkles: [{kind: 'bubbles', from: ['glide', 0], to: ['gap', 0.7], perSecond: 6, gain: 0.35}],
    pads: [{from: ['glide', 0], to: ['gap', 1], notes: [146.8, 220, 293.7], gain: 0.5}], spaces: [{from: ['glide', 0], kind: 'tube'}],
  },
  grade: {...studio, bloom: 0.35, bloomFrom: 1.2, contrast: 1.2, saturation: 1.12, vignette: 0.3}, air: {haze: 0.005, veil: 0, disc: 0, stars: 0},
  createPath: timeline => ({cameraAt: createRig(timeline, camera) as never, lightAt: () => light, subjectAt: () => HANGING.at}),
  build,
};
