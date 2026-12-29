/**
 * 棋盘上的将军，换成城墙下的石弹：白后滑过来停在黑王跟前，就在这时一颗石弹掉进画面，砸在黑王站的地方，棋局连同整幅画面碎开飞走，
 * 露出一道刚被轰开的城墙。纸上的输赢，一下子成了真的。
 *
 * 适合：安静的推演、约定、日常，被一件真事打断；灾难、宣判、大东西登场。一部片只用一次，前面要够静，砸下来才重。
 * 别用：两边一样吵的地方，或者只是想换个话题。
 *
 * 几个亮点，都能单独拿走：
 *   砸入                 stage/slam.ts，幕表里一行；石弹怎么掉、怎么弹两下是同一个文件的 dropped
 *   一盘棋               slam/chess.ts，摆什么子写在 createChess 里
 *   轰开的城墙、砸裂的地 slam/wall.ts。石弹、翘起来的石板、崩出去的碎石、旗子各是一段
 *   尘土贴着地推开一圈   这里的 volume，照落地以后几秒算
 */
import {createBillow} from '../../../stage/billow';
import {studio} from '../../../stage/cinema';
import {ease, mix, mix3, softEase, type V3} from '../../../stage/maths';
import {createFilm, type Scene} from '../../../stage/scenes';
import {createSky} from '../../../stage/sky';
import {dropped} from '../../../stage/slam';
import {createShadow, createSolids} from '../../../stage/solids';
import {wood} from '../../../stage/surfaces';
import {createRig, sunAt} from '../../../stage/timeline';
import {createChess, type Placed} from './chess';
import {BALL, createSiege} from './wall';

// ------------------------------------------------------------ 可以调的
/** 两幕各几秒；白后第几秒起步、滑几秒 */
const QUIET = 4.4, AFTER = 5.2, MOVE = 1.5, SLIDE = 1.5;
/** 石弹从多高掉下来 */
const DROP = {from: 4.2, takes: 0.75, bounce: 0.012, rock: 0.07};

const WHITE: Placed[] = [['queen', 3, 1], ['king', -2, 3], ['rook', -4, 3], ['bishop', -3, 1], ['knight', 2, 2], ['pawn', -4, 1], ['pawn', -1, 2], ['pawn', 3, 2], ['pawn', -2, 0]];
const BLACK: Placed[] = [['king', 0, -1], ['rook', -3, -4], ['rook', 2, -4], ['bishop', -1, -3], ['knight', -3, -2], ['pawn', 1, -3], ['pawn', -1, -2], ['pawn', 3, -3], ['pawn', -4, -3], ['pawn', -2, -3]];
const KING: V3 = [0.5, 0, -0.5], FROM: V3 = [3.5, 0, 1.5], TO: V3 = [1.62, 0, -0.38];

const rig = (...given: Parameters<typeof createRig>) => { const at = createRig(...given); return (t: number) => ({...at(t), up: [0, 1, 0] as V3}); };
const chess: Scene = {
  beats: [{id: 'chess', seconds: QUIET, label: '白后停在黑王跟前'}],
  createPath: timeline => ({
    cameraAt: rig(timeline, [
      {beat: 'chess', at: 0, eye: [2.5, 2.5, 7.4], look: [0.7, 0.75, -0.6], fov: 31},
      {beat: 'chess', at: 1, eye: [1.35, 1.95, 5.7], look: [0.55, 0.85, -0.6], fov: 31},
    ]),
    lightAt: t => ({sun: sunAt(24, -58), sunColor: [4.4, 3, 1.62], zenith: [0.03, 0.036, 0.055], horizon: [0.15, 0.135, 0.13], glow: [0.2, 0.12, 0.05], fog: 0, bounce: [0.2, 0.11, 0.055], gobo: {by: 'window', size: 3.4, much: 0.94, soft: 0.1, at: [0.4 + 0.02 * t, 0.9]}}),
  }),
  grade: {...studio, contrast: 1.14, bloomFrom: 1.4, bloom: 0.26, vignette: 0.34, contact: 0.8, saturation: 1.03, exposure: 1.06},
  build(stage) {
    const {three} = stage, set = createChess(stage, {white: WHITE, black: BLACK});
    const table = createSolids(stage, {geometry: new three.BoxGeometry(60, 1, 44).translate(0, -1, -4), ...wood({scale: 0.12}), color: [0.045, 0.022, 0.012], roughness: 0.4});
    const back = createSolids(stage, {geometry: new three.PlaneGeometry(160, 60), color: [0.07, 0.05, 0.04], roughness: 1, surface: '{ vec4 g = noiseOn(vWorld*.03, n); albedo *= .4 + .9*g.r; }'});
    back.place(0, [0, 12, -34]);
    table.commit(); back.commit();
    const shadow = createShadow(stage, set.solids, {center: [0, 0, 0], reach: 8.5, size: 2048, soft: 0.035});
    shadow.cover(table, back, ...set.solids);
    return {
      objects: [shadow.mesh, back.mesh, table.mesh, ...set.meshes],
      update(_, t) {
        // 白后：推着滑过去，停下前往前点一下头。黑王在石弹到之前先轻轻颤起来
        const u = softEase(MOVE, MOVE + SLIDE, t), stop = t - MOVE - SLIDE, nod = stop < 0 ? 0.05 * Math.sin(Math.PI * u) : 0.035 * Math.exp(-stop * 6) * Math.sin(stop * 22);
        set.move('white', 0, mix3(FROM, TO, u), [nod, 0.3, nod]);
        const fear = 0.022 * ease(QUIET - 0.9, QUIET, t), hit = Math.max(0, t - QUIET + 0.12) / 0.12;   // 石弹一挨到头顶，黑王就往后倒
        set.move('black', 0, [KING[0], 0, KING[2] - 0.25 * hit], [fear * Math.sin(t * 61) + 1.25 * Math.min(1, hit) ** 1.5, Math.PI + 0.4, fear * Math.cos(t * 53)]);
        set.commit();
        shadow.refresh();
      },
      dispose() { for (const part of [set, table, back, shadow]) part.dispose(); },
    };
  },
  sound: {spaces: [{from: ['chess', 0], kind: 'cabin'}, {from: ['breach', 0], kind: 'field'}], layers: [{kind: 'air', from: ['chess', 0], to: ['chess', 1], gain: 0.4}, {kind: 'rumble', from: ['chess', 0.78], to: ['breach', 0], gain: [0, 0.6]}], hits: [{kind: 'slide', at: ['chess', MOVE / QUIET, 0.1], gain: 0.5}, {kind: 'knock', at: ['chess', 0, MOVE + SLIDE], gain: 0.5}, ...Array.from({length: 8}, (_, i) => ({kind: 'click' as const, at: ['chess', 0, 0.35 + i * 0.5] as [string, number, number], gain: 0.16}))]},
};

const breach: Scene = {
  beats: [{id: 'breach', seconds: AFTER, label: '石弹落在轰开的城墙下'}],
  createPath: timeline => ({
    cameraAt: rig(timeline, [
      {beat: 'breach', at: 0, eye: [0.6, 0.8, 3.9], look: [0.03, 0.72, 0], fov: 38},
      {beat: 'breach', at: 0.11, eye: [0.6, 0.8, 3.9], look: [0.03, 0.72, 0], fov: 38},
      {beat: 'breach', at: 1, eye: [3.4, 2.5, 13.5], look: [0.2, 5.2, -9], fov: 50},   // 尘还没落就往后退，一直退到看得见整道墙
    ]),
    lightAt: t => ({sun: sunAt(15 - 0.7 * (t - QUIET), -112 + 3.2 * (t - QUIET)), sunColor: [4.1, 2.35, 1.12], zenith: [0.05, 0.075, 0.135], horizon: [0.36, 0.3, 0.27], glow: [0.4, 0.22, 0.1], fog: 0, bounce: [0.27, 0.2, 0.14]}),
  }),
  air: {haze: 1 / 260, thick: 40, veil: 0.8, disc: 0, stars: 0},
  grade: {...studio, contrast: 1.14, bloomFrom: 1.5, bloom: 0.26, vignette: 0.26, contact: 0.8, saturation: 0.98, rays: 0.12},
  /** 尘土：落地那一下从石弹底下喷出来，贴着地推开一圈，慢慢落下去；远处一股黑烟一直在冒，口子里的灰刚往上腾 */
  volume: stage => createBillow(stage, (path, t) => {
    const s = t - path.timeline.when('breach'), wind: V3 = [0.55, 0, 0.12], far = [{from: [-6, 0, -40] as V3, since: -60, width: 4, rise: 13, tint: [0.085, 0.072, 0.065] as V3, dense: 0.8}, {from: [2.4, 1, -14.5] as V3, since: path.timeline.when('breach') - 3, width: 0.9, rise: 5.5, tint: [0.3, 0.25, 0.2] as V3, dense: 0.55}];
    if (s < 0) return {wind, plumes: far};
    const lasts = 5.4;
    return {wind, plumes: far, layer: {bottom: -0.12, top: 0.16, puff: 0.42, cover: 0, tint: [0.6, 0.5, 0.39], dense: 0.5 * (1 - ease(0.25 * lasts, lasts, s)), ring: {at: [0, 0, 0], radius: 0.55 + 4.4 * (1 - 0.6 * Math.exp(-s * 3.4) - 0.4 * Math.exp(-s * 0.45)), height: 0.62 * mix(0.4, 1, ease(0, 0.16, s)) * (1 - 0.45 * ease(0.7, lasts, s))}}};
  }),
  build(stage) {
    const sky = createSky(stage.three, stage.noise, stage.air), siege = createSiege(stage);
    const near = createShadow(stage, siege.solids, {center: [0, 0, 0], reach: 24, size: 3072, soft: 0.012});
    near.cover(...siege.solids);
    return {
      objects: [near.mesh, sky.mesh, ...siege.meshes],
      update(path, t) {
        const s = t - path.timeline.when('breach'), {up, rock} = dropped(s, DROP);
        siege.update(s, t, up, rock);
        near.refresh([0, 2, -5]);
      },
      dispose() { for (const part of [sky, siege, near]) part.dispose(); },
    };
  },
  sound: {layers: [{kind: 'wind', from: ['breach', 0], to: ['breach', 1], gain: 0.6}, {kind: 'rumble', from: ['breach', 0], to: ['breach', 1], gain: [0.5, 0.2]}], hits: [{kind: 'boom', at: ['breach', 0.62], gain: 0.22, size: 20}], pads: [{from: ['breach', 0.2], to: ['breach', 1], notes: [55, 82.4, 110, 130.8], gain: 0.6}]},
};

const START = QUIET;
export const world = createFilm({
  title: '棋局之外', description: '将军的那一刻，一颗石弹砸进棋盘：输赢成了真的。',
  scenes: [{scene: chess}, {scene: breach, enter: {slam: t => ({at: [0, BALL + dropped(t - START, DROP).up, 0], size: BALL * 1.06, floor: 0.01}), edge: [0.2, 0.105, 0.055]}}],
});
