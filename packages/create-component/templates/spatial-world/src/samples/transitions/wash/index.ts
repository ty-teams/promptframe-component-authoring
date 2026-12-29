/**
 * 守了一夜：大浪里看灯塔，灯一圈圈扫过来。最高的那个浪头正好背着光立起来，拍在镜头上。
 * 水顺着玻璃淌下去，后面已经是早上，还是这块礁石，海平得像没有过昨晚。玻璃上的水珠里，灯塔是倒着的，一颗颗滑下去、干掉。塔上的灯这时候才灭。
 *
 * 适合：熬过去了，一夜过后，风浪和平静，从前和现在；船上、海边、雨里。一部片用一次。别用：和水没关系的地方，或者后一幕一上来就有要紧的字。
 *
 * 几个亮点，都能单独拿走：
 *   浪拍过镜头     stage/wash.ts，幕表里一行 enter: {wash: 'left'}
 *   浪为什么会来   night 的 cameraAt：最后一秒船头往浪谷里栽，镜头跟着沉、抬头，水面就比人高了
 *   灯扫过来的时刻 TURN：盖满以前三分之一秒正好扫到镜头，水是被它从背后照亮的
 *   灯塔和礁石     wash/lighthouse.ts，一个函数
 */
import {studio} from '../../../stage/cinema';
import {clamp01, ease, mix, type V3} from '../../../stage/maths';
import {createFilm, type Scene} from '../../../stage/scenes';
import {createSea, createSwell} from '../../../stage/sea';
import {createShadow} from '../../../stage/solids';
import {createSky} from '../../../stage/sky';
import {hourLight, sunAt} from '../../../stage/timeline';
import {createGulls} from '../../dive/gulls';
import {beamAt, createLighthouse, LAMP} from './lighthouse';

// ------------------------------------------------------------ 可以调的
/** 两幕各几秒；灯几秒转一圈，盖满以前几秒扫到镜头 */
const NIGHT = 4, MORNING = 7, ROUND = 2.7, TURN = 0.42;
/** 船停在哪，人眼离水面多高 */
const BOAT: [number, number] = [26, 142], HIGH = 1.1;
const SEEN = Math.atan2(BOAT[0], BOAT[1]);
const spin = (t: number) => SEEN + ((t - (NIGHT - TURN)) / ROUND) * Math.PI * 2;

const storm = createSwell({height: 8, from: -28}), calm = createSwell({height: 0.28, from: 40});

const night: Scene = {
  beats: [{id: 'night', seconds: NIGHT, label: '大浪里，灯塔的光扫过来'}],
  createPath: () => ({
    cameraAt(t) {
      const z = BOAT[1] - 2.2 * t, water = Math.max(...[2, 0, -2, -4, -6, -8].map(near => storm.heightAt(BOAT[0], z + near, t, 1.5) - Math.abs(near) * 0.06)), dive = ease(NIGHT - 1.15, NIGHT + 0.1, t), roll = 0.055 * Math.sin(t * 1.25 + 0.6) + 0.02 * Math.sin(t * 3.1);
      const eye: V3 = [BOAT[0] + 0.35 * Math.sin(t * 0.9), water + mix(HIGH, 0.7, dive), z - 3 * dive];
      return {eye, look: [0.8, 14.5 + 1.1 * Math.sin(t * 1.25) + 3.4 * dive, 0], up: [roll, 1, 0], fov: 18.5, near: 0.15, far: 4000};
    },
    lampsAt: t => [beamAt(spin(t), 1)],
    lightAt: () => ({sun: sunAt(17, -24), sunColor: [0.42, 0.56, 0.72], zenith: [0.01, 0.016, 0.027], horizon: [0.04, 0.055, 0.072], glow: [0.05, 0.07, 0.09], fog: 0, bounce: [0.03, 0.04, 0.05]}),
  }),
  air: {haze: 1 / 420, thick: 40, veil: 1, disc: 0, stars: 0},
  grade: {...studio, exposure: 1.5, contrast: 1.12, bloomFrom: 1.1, bloom: 0.42, vignette: 0.17, saturation: 0.96, contact: 0.7},
  build(stage) {
    const sky = createSky(stage.three, stage.noise, stage.air), sea = createSea(stage, {swell: storm, deep: [0.003, 0.016, 0.022]}), tower = createLighthouse(stage);
    return {
      objects: [sky.mesh, sea.mesh, ...tower.objects],
      update(_, t) { sea.update({lamps: [{at: LAMP, color: [2.6, 2, 1.2], reach: 110}]}, t); tower.shine(spin(t), 1, 1.6); },
      dispose() { for (const part of [sky, sea, tower]) part.dispose(); },
    };
  },
  sound: {
    spaces: [{from: ['night', 0], kind: 'field'}],
    layers: [{kind: 'wind', from: ['night', 0], to: ['morning', 0.06], gain: 0.9}, {kind: 'sea', from: ['night', 0], to: ['morning', 0.05], gain: [0.7, 1]}, {kind: 'rumble', from: ['night', 0.4], to: ['morning', 0.02], gain: [0.1, 0.6]}],
    hits: [{kind: 'splash', at: ['night', 0.22], gain: 0.35, size: 2}, {kind: 'splash', at: ['night', 0.55], gain: 0.45, size: 2}],
  },
};

const morning: Scene = {
  beats: [{id: 'morning', seconds: MORNING, label: '早上，海平了，灯灭了'}],
  createPath: timeline => ({
    cameraAt(t) {
      const s = t - timeline.when('morning'), water = calm.heightAt(BOAT[0], BOAT[1], t, 5);
      return {eye: [BOAT[0] + 0.12 * Math.sin(t * 0.5), water + 1.75, 128 - 0.9 * s], look: [0.8, 13.2 + 0.1 * Math.sin(t * 0.7), 0], up: [0.006 * Math.sin(t * 0.8), 1, 0], fov: 17.5, near: 0.15, far: 9000};
    },
    lightAt: t => hourLight(mix(6.5, 6.62, clamp01((t - timeline.when('morning')) / MORNING)), 62),
  }),
  air: {haze: 1 / 2600, thick: 60, veil: 0.9, disc: 1, stars: 0},
  grade: {...studio, exposure: 1.02, contrast: 1.1, bloomFrom: 1.5, bloom: 0.26, vignette: 0.1, saturation: 1.02, contact: 0.8},
  build(stage) {
    const sky = createSky(stage.three, stage.noise, stage.air), sea = createSea(stage, {swell: calm, deep: [0.004, 0.028, 0.04]}), tower = createLighthouse(stage), gulls = createGulls(stage, 7, {around: [2, 0, -6], high: [15, 30], wide: [9, 22]});
    const shadow = createShadow(stage, tower.solids, {center: [0, 14, 0], reach: 34, size: 2048, soft: 0.015});
    shadow.cover(sea, ...tower.solids);
    return {
      objects: [shadow.mesh, sky.mesh, sea.mesh, ...tower.objects, ...gulls.meshes],
      update(path, t) { const s = t - path.timeline.when('morning'), left = 1 - ease(3.9, 4.6, s); sea.update({}, t); tower.shine(spin(t), 0.16 * left, 0.5 * left); gulls.update(t); shadow.refresh(); },
      dispose() { for (const part of [sky, sea, tower, gulls, shadow]) part.dispose(); },
    };
  },
  sound: {
    layers: [{kind: 'sea', from: ['morning', 0.05], to: ['morning', 1], gain: 0.1}, {kind: 'birds', from: ['morning', 0.3], to: ['morning', 1], gain: 0.35}],
    hits: [{kind: 'click', at: ['morning', 0.6], gain: 0.25}],
    pads: [{from: ['morning', 0.12], to: ['morning', 1], notes: [146.8, 220, 293.7, 440], gain: 0.55}],
  },
};

export const world = createFilm({
  title: '守了一夜', description: '大浪拍在镜头上，水退下去，已经是早上。灯塔还在。',
  scenes: [{scene: night}, {scene: morning, enter: {wash: 'left'}}],
});
