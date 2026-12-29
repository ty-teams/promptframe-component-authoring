/**
 * 夜草地：荒地里一根木桩，挂着一盏马灯。镜头贴着草尖慢慢靠过去，停下来，看一阵风从草上走过。从头到尾一个镜头。
 *
 * 什么题目用它：守夜、等人、远行、乡下、萤火和虫、夜里的一件小事。要热闹、要看清一大片地方的别用。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   一片草          stage/grass.ts 的 createGrass：换 height、color 就是草坪、麦田、荒草
 *   一阵一阵的风     WIND：第几秒来一阵。草、灯晃多少、风声都照它
 *   四面都照的灯     lampsAt 里不写 aim；光晕是 lampHaze
 *   一盏马灯         lantern.ts
 */
import {cinema, studio} from '../../stage/cinema';
import {createGrass, windAt, type Wind} from '../../stage/grass';
import {lampHaze} from '../../stage/lamps';
import {hex, seededRandom, type V3} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createSolids} from '../../stage/solids';
import {createRig, follow, sunAt} from '../../stage/timeline';
import type {CameraKey, Light, Path, World} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';
import {createLantern, createMoths, FLAME} from './lantern';

/** 灯挂在哪个钩子上 */
const HOOK: V3 = [0.3, 0.92, 0];
const WIND: Wind = {way: [0.9, -0.35], calm: 0.22, speed: 3.6, gusts: [{when: 1.5, strong: 0.55}, {when: 5.4, strong: 0.95}]};

/** 灯晃：风一来先被推开，过后自己来回荡，越荡越小 */
const swing = (t: number) => {
  const pushed = WIND.gusts!.reduce((sum, {when, strong}) => { const s = t - when; return s > -0.3 ? sum + 0.13 * strong * Math.exp(-(s + 0.3) * 0.55) * Math.sin((s + 0.3) * 4.4) : sum; }, 0);
  return pushed + 0.05 * windAt(WIND, t) + 0.012 * Math.sin(t * 2.1);
};
/** 火苗在哪：跟着灯一起晃 */
const flameAt = (t: number): V3 => { const a = swing(t); return [HOOK[0] - FLAME * Math.sin(a), HOOK[1] + FLAME * Math.cos(a), HOOK[2]]; };
const flicker = (t: number) => 1 + 0.05 * Math.sin(t * 5.3 + Math.sin(t * 2.9)) + 0.035 * Math.sin(t * 11.7 + 1) + 0.03 * Math.sin(t * 1.9 + 2);

/** 灯以外只剩一点月光，从背后勾出远处的轮廓 */
const night: Light = {sun: sunAt(32, 24), sunColor: [0.17, 0.25, 0.4], zenith: [0.0022, 0.004, 0.0095], horizon: [0.0075, 0.0115, 0.019], glow: [0.004, 0.006, 0.01], fog: 0.012};

/** 横屏灯在右边三分之一处；竖屏灯在正中偏上，草占下面一半 */
const camera: Record<'landscape' | 'portrait', CameraKey[]> = {landscape: [
  {beat: 'come', at: 0, eye: [-1.0, 0.33, 2.7], look: [-0.1, 0.5, 0], fov: 32},
  {beat: 'stay', at: 0, eye: [-0.42, 0.64, 2.25], look: [-0.08, 0.45, 0], fov: 32},
  {beat: 'stay', at: 1, eye: [-0.33, 0.66, 2.17], look: [-0.06, 0.45, 0], fov: 32},
], portrait: [
  {beat: 'come', at: 0, eye: [-0.62, 0.36, 2.5], look: [0.2, 0.5, 0], fov: 46},
  {beat: 'stay', at: 0, eye: [-0.14, 0.74, 2.02], look: [0.24, 0.42, 0], fov: 46},
  {beat: 'stay', at: 1, eye: [-0.08, 0.76, 1.95], look: [0.25, 0.42, 0], fov: 46},
]};

/** 地微微起伏，远处慢慢抬高，挡住天边 */
const ground = (x: number, z: number) => 0.05 * Math.sin(x * 0.7 + 1) * Math.sin(z * 0.55) + 0.9 * (1 - Math.cos(Math.min(1, Math.max(0, -z - 6) / 40) * Math.PI)) * (0.6 + 0.4 * Math.sin(x * 0.05 + 2));

export const meadow = (frame: 'landscape' | 'portrait'): World<Path> => ({
  story: {
    frame,
    title: '夜草地', description: '一盏马灯挂在荒草里，风一阵一阵过去。',
    beats: [{id: 'come', seconds: 3.6, label: '贴着草尖靠过去'}, {id: 'stay', seconds: 5.4, label: '停住，看风过'}],
    words: {}, narration: [], sound: {
      // 夜风一直在，很低；两阵风各排一行草声，时刻跟着 WIND；灯荡到头，铁钩磨一下
      layers: [
        {kind: 'breeze', from: ['come', 0, -1], to: ['stay', 1, 1], gain: 0.16, pitch: [[['come', 0], 0.62], [['come', 0, 1.6], 0.84], [['come', 0, 3.4], 0.66], [['come', 0, 4.8], 0.7], [['come', 0, 5.6], 1], [['come', 0, 7.8], 0.68]]},
        {kind: 'grass', from: ['come', 0, -1], to: ['stay', 1, 1], gain: 0.035, pitch: [[['come', 0], 0.9]]},
        {kind: 'grass', from: ['come', 0, 0.8], to: ['come', 0, 3.4], gain: 0.13, pitch: [[['come', 0], 0.94]]},
        {kind: 'grass', from: ['come', 0, 4.6], to: ['come', 0, 7.9], gain: [0.3, 0.13], pitch: [[['come', 0, 4.6], 0.92], [['come', 0, 5.6], 1.06], [['come', 0, 7.6], 0.9]]},
      ],
      hits: [{kind: 'hook', at: ['come', 0, 1.6], gain: 0.05}, {kind: 'hook', at: ['come', 0, 5.45], gain: 0.11}, {kind: 'hook', at: ['come', 0, 6.9], gain: 0.045}],
      sprinkles: [], pads: [],
    },
  },
  air: {haze: 0.012, veil: 0, disc: 0, stars: 0.5},
  createPath: timeline => ({
    timeline, lightAt: () => night, subjectAt: flameAt,
    cameraAt: follow(timeline, createRig(timeline, camera[frame]), () => [0, 0, 0]),
    lampsAt: t => [{at: flameAt(t), color: [1, 0.52, 0.19], power: 0.8 * flicker(t), size: 0.05}],
  }),
  build(stage) {
    const {three, noise, air} = stage;
    const sky = createSky(three, noise, air);
    const grass = createGrass(stage, {center: [0, 0, 0.6], near: 2.6, reach: 26, height: 0.36, wind: WIND, ground, clear: [{at: [HOOK[0] + 0.2, 0, -0.02], radius: 0.07}, {at: [-0.8, 0, 2.6], radius: 0.4}, {at: [-0.55, 0, 2.45], radius: 0.5}]});
    // 一根歪木桩，顶上横出一截挂灯
    const shop = createWorkshop(stage, {size: 1}), old = skins.wood(hex('#4a4038'));
    const [x, y, z] = HOOK;
    shop.tube([[x + 0.22, -0.2, 0.01], [x + 0.2, 0.4, 0], [x + 0.215, 0.85, -0.01], [x + 0.2, 1.16, 0]], [0.044, 0.036], old);
    shop.tube([[x + 0.25, y + 0.03, z], [x + 0.1, y + 0.05, z], [x - 0.05, y + 0.035, z]], [0.02, 0.013], old);
    shop.tube([[x, y + 0.045, z], [x, y + 0.012, z]], 0.0035, skins.iron());
    const post = shop.build({wear: 0.7, grime: 0.8});
    const lantern = createLantern(stage), moths = createMoths(stage);
    // 天边一排树，只看得见影子
    const random = seededRandom(stage.seed + 9), trees = createSolids(stage, {geometry: new three.IcosahedronGeometry(1, 3), count: 420, color: [0, 0, 0], roughness: 1});
    for (let i = 0; i < 420; i += 1) { const a = -2.8 + 2.5 * random(), r = 46 + 20 * random(), s = 0.7 + 1.9 * random() ** 2 * (0.5 + 0.5 * Math.sin(a * 9 + 1)), tx = r * Math.cos(a), tz = r * Math.sin(a); trees.place(i, [tx, ground(tx, tz) + s * (0.5 + 1.1 * random()), tz], [s, s * 1.15, s], [random(), random() * 6, 0]); }
    trees.commit();
    const parts = [sky, grass, post, lantern, moths, trees];
    return {
      objects: [sky.mesh, ...grass.meshes, post.mesh, ...lantern.meshes, moths.mesh, trees.mesh],
      update(_, t) { lantern.hang(HOOK, swing(t), flicker(t)); moths.update(flameAt(t), t); },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
  look: cinema({
    grade: {...studio, exposure: 1.1, bloom: 0.4, bloomFrom: 0.7, contrast: 1.06, saturation: 1.05, highlights: [1.04, 1, 0.94], vignette: 0.34, contact: 0.35, tone: 0.35, grain: 0.02},
    extras: () => ({volume: lampHaze(0.0055), focus: () => ({distance: 2.25, blur: 0.06})}),
  }),
});
export const world = meadow('landscape');
