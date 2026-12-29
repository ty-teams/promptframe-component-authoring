/**
 * 翻山：一盏马灯，退开是一整条路的灯，天亮才看见他们要翻的是什么。从头到尾一个镜头，退了四千倍。
 *
 * 什么题目用它：先让人以为看到头了，再把更大的那一层亮出来。迁徙、行军、赶集、逃难，一个人和一群人。别拿来讲一件小东西。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   成片的灯         stage/lights.ts：近了一盏盏，远了一条河。换 place 就是城里的窗、江上的渔火
 *   天亮的那条明暗线  stage/mountains.ts 的 dawn，配 lightAt 的几样错开：先线动，再有天光，太阳最后补满
 *   一口气退几千倍    away：离灯多远，按倍数走；机位只写“离多远、多高、往下看几度”
 *   近处的灯和草      照 samples/meadow；提灯的人影 walkers.ts
 */
import {cinema, mixGrade, studio} from '../../stage/cinema';
import {createGrass, windAt, type Wind} from '../../stage/grass';
import {lampHaze} from '../../stage/lamps';
import {createLights, type OneLight} from '../../stage/lights';
import {clamp01, curve, ease, hex, mix, mix3, scale, softEase, type V3} from '../../stage/maths';
import {createMountains} from '../../stage/mountains';
import {createSky} from '../../stage/sky';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {CameraPose, Path, World} from '../../stage/types';
import {createWorkshop, skins} from '../../stage/workshop';
import {createLantern, createMoths, FLAME} from '../meadow/lantern';
import {height, lightSpot} from './land';
import {createWalkers} from './walkers';

const HOOK: V3 = [0.3, 0.92, 0], SUNRISE = 3;
const WIND: Wind = {way: [0.9, -0.35], calm: 0.24, speed: 3.6, gusts: [{when: 1.6, strong: 0.5}]};
const swing = (t: number) => 0.05 * windAt(WIND, t) + 0.02 * Math.sin(t * 2.05) + 0.012 * Math.sin(t * 1.31 + 1);
const flameAt = (t: number): V3 => { const a = swing(t); return [HOOK[0] - FLAME * Math.sin(a), HOOK[1] + FLAME * Math.cos(a), HOOK[2]]; };
const flicker = (t: number) => 1 + 0.05 * Math.sin(t * 5.3 + Math.sin(t * 2.9)) + 0.035 * Math.sin(t * 11.7 + 1);
const ground = (x: number, z: number) => 0.04 * Math.sin(x * 0.7 + 1) * Math.sin(z * 0.55);

type Pass = Path & {away(t: number): number; dawnAt(t: number): number};
/** 离灯多远（取对数走）、多高（占离多远的几成）、往下看几度、往右看几度、视角 */
const camera = [
  ['lamp', 0, 2.5, 0.05, 3, -3, 32], ['lamp', 1, 2.75, 0.07, 3.5, -3, 32], ['leave', 0.3, 30, 0.2, 14, -2, 40], ['leave', 0.66, 600, 0.42, 20, 1, 50], ['river', 0, 2500, 0.42, 17, 2, 54],
  ['river', 1, 2750, 0.42, 16.5, 2, 54], ['dawn', 0.5, 6800, 0.36, 9, 1, 54], ['dawn', 1, 9000, 0.33, 7.5, 0, 53],
] as const;
function createPath(timeline: Timeline): Pass {
  const at = camera.map(([beat, part]) => timeline.when(beat, part));
  const away = curve(at, camera.map(k => Math.log(k[2]))), high = curve(at, camera.map(k => k[3])), down = curve(at, camera.map(k => k[4])), right = curve(at, camera.map(k => k[5])), fov = curve(at, camera.map(k => k[6]));
  const dawn = timeline.when('dawn', 0), far = (t: number) => Math.exp(away(t));
  /** 天亮了几秒 */
  const dawnAt = (t: number) => t - dawn;
  return {
    timeline, away: far, dawnAt, subjectAt: flameAt,
    cameraAt(t): CameraPose {
      const r = far(t), y = 0.42 + r * high(t), a = (down(t) * Math.PI) / 180, b = (right(t) * Math.PI) / 180, eye: V3 = [-0.32 - r * 0.02, y, r];
      return {eye, look: [eye[0] + Math.sin(b) * Math.cos(a) * r, y - Math.sin(a) * r, r - Math.cos(b) * Math.cos(a) * r], up: [0, 1, 0], fov: fov(t), near: Math.max(0.05, r * 0.012), far: 90000};
    },
    lightAt(t) {
      const s = dawnAt(t), sky = ease(0.3, 7.5, s) ** 2, sun = 0.72 * ease(0.2, 3.2, s) + 0.28 * ease(4, 8.5, s), up = ease(0, 1, clamp01(Math.log(far(t) / 4) / Math.log(200)));
      return {
        sun: sunAt(mix(-1.2, 4.6, ease(0.5, 9, s)), SUNRISE), sunColor: scale(mix3([3.4, 1.2, 0.42], [4.4, 2.75, 1.65], ease(1, 8, s)), sun),
        zenith: mix3([0.0016, 0.0028, 0.0068], [0.05, 0.105, 0.25], sky), horizon: mix3([0.004, 0.0062, 0.011], [0.52, 0.36, 0.34], sky), glow: mix3([0.001, 0.0015, 0.003], [1.25, 0.56, 0.2], ease(0.2, 6, s)), fog: 0,
        air: {haze: mix(0.012, mix(0.00005, 0.00015, sky), up), stars: 0.5 * (1 - ease(0, 3, s)), disc: ease(0.5, 3, s), thick: mix(1300, 420, sky)},
      };
    },
    lampsAt: t => [{at: flameAt(t), color: [1, 0.52, 0.19], power: 0.8 * flicker(t), size: 0.05}],
  };
}

const night = {...studio, exposure: 1.1, bloom: 0.42, bloomFrom: 0.65, contrast: 1.06, saturation: 1.06, vignette: 0.32, contact: 0.3, tone: 0.35, grain: 0.02};
const day = {...night, exposure: 0.9, bloom: 0.34, bloomFrom: 1.2, contrast: 1.26, saturation: 1.14, vignette: 0.22, contact: 0, rays: 0.3, shadows: [0.93, 0.98, 1.1] as V3, highlights: [1.03, 1, 0.965] as V3};

export const world: World<Pass> = {
  story: {
    title: '翻山', description: '一盏灯，一条路的灯，一座山。',
    beats: [{id: 'lamp', seconds: 3.4, label: '一盏灯'}, {id: 'leave', seconds: 5, label: '一路往后退'}, {id: 'river', seconds: 2.4, label: '路上全是灯'}, {id: 'dawn', seconds: 9.2, label: '天亮，看见山'}],
    words: {}, narration: [], sound: {
      // 草声只在灯跟前；退出去是风和一路人的脚步，越退越远；天亮先沉一下，再一层一层往上加，太阳冒出来那一刻才敲响
      layers: [
        {kind: 'breeze', from: ['lamp', 0, -1], to: ['dawn', 1, 1], gain: 0.07, pitch: [[['lamp', 0], 0.6]]},
        {kind: 'grass', from: ['lamp', 0, -1], to: ['leave', 0.3], gain: 0.13, pitch: [[['lamp', 0], 0.97]]},
        {kind: 'breeze', from: ['leave', 0], to: ['leave', 1, 0.6], gain: 0.2, pitch: [[['leave', 0], 0.7], [['leave', 0.4], 1.25], [['leave', 1], 0.7]]},
        {kind: 'march', from: ['leave', 0.12], to: ['dawn', 0, 0.6], gain: 0.26, along: [{at: ['leave', 0.12], far: 0.5, gain: 0.5}, {at: ['leave', 0.4], far: 0.25, pan: 0.35}, {at: ['leave', 0.75], far: 0.8}, {at: ['dawn', 0], far: 1}], fade: 1.5},
        {kind: 'breeze', from: ['dawn', 0.1], to: ['dawn', 1, 1], gain: [0.06, 0.17], pitch: [[['dawn', 0.1], 0.8], [['dawn', 0.7], 1.05]]},
      ],
      hits: [{kind: 'hook', at: ['lamp', 0, 1.9], gain: 0.03}, {kind: 'drum', at: ['dawn', 0, 0.05], gain: 0.34, space: 'field'}, {kind: 'boom', at: ['dawn', 0.5], gain: 0.14, size: 40, space: 'field'}, {kind: 'chime', at: ['dawn', 0.5], gain: 0.5}],
      sprinkles: [{kind: 'sparkle', from: ['leave', 0.4], to: ['river', 1], perSecond: 5, gain: 0.05}],
      pads: [{from: ['leave', 0.5], to: ['dawn', 0.4], notes: [73.4, 110], gain: 0.3}, {from: ['dawn', 0.04], to: ['dawn', 1, 1], notes: [73.4, 146.8, 220], gain: 0.42}, {from: ['dawn', 0.3], to: ['dawn', 1, 1], notes: [293.7, 370], gain: 0.34}, {from: ['dawn', 0.5], to: ['dawn', 1, 1], notes: [440, 587.3], gain: 0.26}],
    },
  },
  air: {haze: 0.012, veil: 0.25, disc: 0, stars: 0.5, thick: 1500},
  createPath,
  build(stage) {
    const {three, noise, air} = stage;
    const sky = createSky(three, noise, air), land = createMountains(stage, {size: 44000, height, snow: 1500, sunrise: SUNRISE, keep: 500});
    /** 灯跟前踩的是那片草自带的地 */
    const floor = (x: number, z: number) => Math.max(land.at(x, z), Math.hypot(x, z) < 130 ? 0.05 : -1e9);
    const spot = lightSpot(floor, [HOOK[0], HOOK[1] + FLAME, HOOK[2]]), close: OneLight[] = [];
    const river = createLights(stage, {count: 30000, ground: floor, place(i, random) { const one = spot(i, random); if (i && Math.hypot(one.at[0], one.at[2]) < 320) close.push(one); return one; }});
    const walkers = createWalkers(stage, close);
    // 近处：草、木桩、马灯，都在 near 里，退远了整组收起来
    const grass = createGrass(stage, {center: [0, 0, 0.6], near: 2.6, reach: 26, height: 0.36, wind: WIND, ground, clear: [{at: [HOOK[0] + 0.2, 0, -0.02], radius: 0.07}, {at: [-0.32, 0, 2.6], radius: 0.4}]});
    const shop = createWorkshop(stage, {size: 1}), old = skins.wood(hex('#4a4038')), [x, y, z] = HOOK;
    shop.tube([[x + 0.22, -0.2, 0.01], [x + 0.2, 0.4, 0], [x + 0.215, 0.85, -0.01], [x + 0.2, 1.16, 0]], [0.044, 0.036], old);
    shop.tube([[x + 0.25, y + 0.03, z], [x + 0.1, y + 0.05, z], [x - 0.05, y + 0.035, z]], [0.02, 0.013], old);
    shop.tube([[x, y + 0.045, z], [x, y + 0.012, z]], 0.0035, skins.iron());
    const post = shop.build({wear: 0.7, grime: 0.8}), lantern = createLantern(stage), moths = createMoths(stage), near = [...grass.meshes, post.mesh, ...lantern.meshes, moths.mesh];
    const parts = [sky, land, river, walkers, grass, post, lantern, moths];
    return {
      objects: [sky.mesh, land.mesh, ...near, walkers.mesh, ...river.objects],
      update(path, t, tall) {
        const r = path.away(t), s = path.dawnAt(t);
        for (const one of near) one.visible = r < 260;
        if (r < 260) { lantern.hang(HOOK, swing(t), flicker(t)); moths.update(flameAt(t), t); }
        walkers.mesh.visible = r > 12 && r < 700;
        if (walkers.mesh.visible) walkers.update(t);
        river.update({height: tall, lit: r < 5 ? 0 : (r - 5) * 9, gain: mix(1, 0.4, ease(2, 7.5, s))});
        land.dawn(mix(-3, 27, softEase(0.4, 8.6, s)));
      },
      dispose() { for (const part of parts) part.dispose(); },
    };
  },
  look: cinema({
    grade: (t, path) => mixGrade(night, day, ease(0.5, 6, path.dawnAt(t))),
    extras: () => { const haze = lampHaze<Pass>(0.0055); return {volume: {...haze, update: (path, t) => path.away(t) < 200 && haze.update(path, t)}, focus: (path, t) => ({distance: 2.4, blur: path.away(t) < 6 ? 0.06 : 0})}; },
  }),
};
