/**
 * 又绿：冬末的林子，镜头贴着一根光枝。一阵风吹过来，芽当着镜头张开；人往后退，风往林子里走，走到哪棵哪棵绿。从头到尾一个镜头。
 *
 * 什么题目用它：过了多少年、恢复、春天来了、一件小事传开去、种下的东西长成了。冷清、废弃、来不及的事别用它的后半段，把 leaf 写 0 只留光枝。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   一棵树、一片林子    stage/trees.ts 的 createTrees：换 color 就是秋天，spread 写小是瘦高的白杨，leaf 写 0 是枯树
 *   绿跟着风一路过去    leaf: {when, takes}，和 WIND 用同一个中心、同一个方向
 *   从一根枝退到一片林  camera：头一拍离枝梢一米，枝梢在哪问 trees.tips(第几棵)
 *   树影铺在草上        createShadow 的 cover 里把草也传进去
 */
import {cinema, studio} from '../../stage/cinema';
import {createGrass, type Wind} from '../../stage/grass';
import {ease, mix} from '../../stage/maths';
import {createSky} from '../../stage/sky';
import {createShadow} from '../../stage/solids';
import {createRig, follow, sunAt} from '../../stage/timeline';
import {createTrees} from '../../stage/trees';
import type {CameraKey, Light, Path, World} from '../../stage/types';

/** 风从身后往林子里吹：头一阵吹开跟前这一枝，第二阵追着往后退的人，末了一阵满树翻白 */
const WIND: Wind = {way: [0.3, -1], calm: 0.16, speed: 10, gusts: [{when: 1.9, strong: 0.55}, {when: 5.7, strong: 0.95}, {when: 9.3, strong: 0.75}]};
/** 太阳低低地在左前方，叶子是透亮的，树影冲着镜头铺过来 */
const morning: Light = {sun: sunAt(17, -24), sunColor: [3.6, 2.6, 1.55], zenith: [0.075, 0.15, 0.27], horizon: [0.44, 0.42, 0.37], glow: [0.7, 0.46, 0.22], fog: 0.012};

const camera: Record<'landscape' | 'portrait', CameraKey[]> = {landscape: [
  {beat: 'bud', at: 0, eye: [1.52, 1.86, 4.94], look: [1.38, 2.12, 4.05], fov: 40},
  {beat: 'bud', at: 1, eye: [1.4, 1.84, 5.16], look: [1.22, 2.16, 4.05], fov: 40},
  {beat: 'back', at: 0.5, eye: [0.7, 1.6, 7.8], look: [0.3, 2.35, 2], fov: 43},
  {beat: 'wide', at: 0, eye: [0.1, 1.65, 10.7], look: [0, 3.1, -4], fov: 46},
  {beat: 'wide', at: 1, eye: [-0.25, 1.75, 12.3], look: [-0.1, 3.3, -4], fov: 46},
], portrait: [
  {beat: 'bud', at: 0, eye: [1.5, 1.84, 4.98], look: [1.36, 2.14, 4.05], fov: 56},
  {beat: 'bud', at: 1, eye: [1.4, 1.82, 5.2], look: [1.2, 2.2, 4.05], fov: 56},
  {beat: 'back', at: 0.5, eye: [0.8, 1.6, 7.9], look: [0.7, 2.8, 2], fov: 60},
  {beat: 'wide', at: 0, eye: [0.2, 1.65, 11], look: [0.9, 3.7, -4], fov: 62},
  {beat: 'wide', at: 1, eye: [-0.1, 1.75, 12.8], look: [0.8, 3.9, -4], fov: 62},
]};

/** 地微微起伏，往远处慢慢抬高 */
const ground = (x: number, z: number) => 0.25 * Math.sin(x * 0.21 + 1) * Math.sin(z * 0.17) + 0.0009 * Math.max(0, -z - 10) ** 2;
/** 人站的地方和往里看的一条缝，别长树 */
const gap = [0, 1, 2, 3, 4, 5, 6].map(i => ({at: [0.4 * Math.sin(i), 0, 11 - i * 6] as [number, number, number], radius: 3.4 + i * 0.2}));

/** 风声照三阵风起落。叶子的声音要等叶子长出来才有 */
const moments = (rows: [second: number, gain: number][]) => rows.map(([s, gain]) => ({at: ['bud', 0, s] as [string, number, number], gain}));

export const thaw = (frame: 'landscape' | 'portrait'): World<Path> => ({
  story: {
    frame,
    title: '又绿', description: '一阵风过，光着的林子一棵一棵绿了。',
    beats: [{id: 'bud', seconds: 3, label: '一根光枝，芽张开'}, {id: 'back', seconds: 4.3, label: '人往后退，风往里走'}, {id: 'wide', seconds: 4.2, label: '整片林子绿了'}],
    words: {}, narration: [], sound: {
      layers: [
        {kind: 'breeze', from: ['bud', 0, -1], to: ['wide', 1, 1], gain: 0.2, pitch: [[['bud', 0], 0.65]], along: moments([[0, 0.35], [1.4, 0.4], [2.1, 1], [3.4, 0.45], [5.2, 0.3], [6, 0.5], [7.6, 0.15], [9.4, 0.25], [11, 0.1]])},
        {kind: 'leaves', from: ['bud', 0, 2], to: ['wide', 1, 1], gain: 0.42, along: moments([[2, 0], [3.4, 0.16], [5.1, 0.3], [6, 1], [7.7, 0.3], [9, 0.3], [9.9, 0.8], [11.5, 0.35]])},
        {kind: 'birds', from: ['back', 0.3], to: ['wide', 1, 1], gain: [0.2, 1]},
      ],
      hits: [], sprinkles: [], pads: [],
    },
  },
  air: {haze: 0.007, veil: 0.2, disc: 0.6, stars: 0},
  createPath: timeline => ({timeline, lightAt: () => morning, subjectAt: () => [1.5, 2.1, 4], cameraAt: follow(timeline, createRig(timeline, camera[frame]), () => [0, 0, 0])}),
  build(stage) {
    const {three, noise, air} = stage;
    const sky = createSky(three, noise, air);
    // 头一棵有一枝垂到眼前，换了 seed 就得重找，所以种子写死
    const trees = createTrees({...stage, seed: 5}, {trees: [{at: [2.7, 2.6], tall: 8.5, turn: 0.63}, {at: [-4.2, -1.5], tall: 9.5}], count: 420, center: [0, 0, 4], near: 11, reach: 95, height: 7.5, clear: gap, wind: WIND, ground, leaf: {when: 1.6, takes: 2.5}});
    const grass = createGrass(stage, {center: [0, 0, 6], near: 7, reach: 34, height: 0.3, blades: 90000, thick: 0.6, frost: 0, soil: [0.13, 0.13, 0.05], wind: WIND, ground});
    const shadow = createShadow(stage, trees.casters, {center: [0, 2, -8], reach: 34, size: 2048});
    shadow.cover(trees, grass);
    const parts = [sky, trees, grass, shadow];
    return {
      objects: [shadow.mesh, sky.mesh, ...trees.meshes, ...grass.meshes],
      update(_, t) { shadow.refresh(); grass.uniforms.uMuch!.value = mix(0.85, 0.12, ease(2.6, 8.6, t)); },   // 草也跟着返青
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
  look: cinema({
    grade: {...studio, exposure: 1, bloom: 0.35, contrast: 1.1, saturation: 1.05, vignette: 0.25, rays: 0.35, grain: 0.02},
    extras: () => ({focus: (_, t) => ({distance: mix(1.02, 7, ease(3, 6, t)), blur: mix(0.3, 0.04, ease(3, 5.6, t))})}),
  }),
});
export const world = thaw('landscape');
