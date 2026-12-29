/**
 * 城门倒下来，成了告示：外面撞了三下，门闩断了，整扇城门朝人拍下来。贴到脸上的那一刻它是一张白纸，墨从正中压出来：“告示：城门已开”。
 * 镜头再往后退，纸就贴在那座城门旁边，门还躺在地上。前一秒的害怕和后一秒的安稳，中间只隔着一张纸。
 *
 * 适合：大事落定、谜底揭开、一样东西变成了记载它的那张纸。一部片用一次。别用：后一幕头一眼不是一个占满画面的平面。
 *
 * 几个亮点，都能单独拿走：
 *   贴上来变成纸   stage/print.ts，幕表里一行，说清哪一面压过来
 *   倒下来的城门   print/gate.ts，lean 从 0 到 90 度；倒得越来越快写在 falling 里
 *   抬头迎着它看   第一幕的 cameraAt：门倒到一半人还平视着，门顶已经压到头上，最后半秒才猛地抬头
 *   贴在墙上的告示 stage/sheet.ts，画在 notice 里，四角受风翘
 */
import {studio} from '../../../stage/cinema';
import {clamp01, ease, mix, mix3, softEase, type V3} from '../../../stage/maths';
import {createFilm, type Scene} from '../../../stage/scenes';
import {createSheet} from '../../../stage/sheet';
import {createSky} from '../../../stage/sky';
import {createShadow, createSolids} from '../../../stage/solids';
import {createRig, sunAt} from '../../../stage/timeline';
import {createGate, HALF, HINGE, onGate, TALL} from './gate';

// ------------------------------------------------------------ 可以调的
/** 两幕各几秒；撞在第几秒，门闩第几秒断 */
const SIEGE = 4, AFTER = 5.4, HITS = [0.65, 1.45, 2.2], SNAP = 2.75;
/** 人站在哪。门拍到离眼睛 CLOSE 远的地方，正好是换的那一刻 */
const EYE: V3 = [0, 1.62, 5.5], CLOSE = 0.2;
const REACH = Math.hypot(EYE[1], EYE[2] - HINGE), FLAT = Math.atan2(EYE[2] - HINGE, EYE[1]) - Math.asin(CLOSE / REACH);
/** 告示贴在哪、几米高 */
const NOTICE: V3 = [-4.75, 1.86, 0.035], PAPER = 1.12;

/** 门倒了多少：撞一下晃一下；断了以后先慢，越倒越快 */
function falling(t: number) {
  const s = clamp01((t - SNAP) / (SIEGE - SNAP)), shook = HITS.reduce((sum, at) => sum + (t > at ? 0.028 * Math.exp(-(t - at) * 7) * Math.sin((t - at) * 30) : 0), 0);
  return Math.max(-0.004, shook) + FLAT * (0.1 * s + 0.9 * s ** 2.7);
}

const siege: Scene = {
  beats: [{id: 'siege', seconds: SIEGE, label: '城门被撞倒，朝人拍下来'}],
  createPath: () => ({
    cameraAt(t) {
      const s = clamp01((t - SNAP) / (SIEGE - SNAP)), near = softEase(0, SNAP, t), jolt = HITS.reduce((sum, at) => sum + (t > at ? Math.exp(-(t - at) * 8) * Math.sin((t - at) * 38) : 0), 0);
      return {eye: [EYE[0], EYE[1] + 0.012 * jolt, EYE[2] + 1.5 * (1 - near)], look: mix3([0, 2.45, 0], onGate(falling(t), 0, mix(3, REACH, s)), s ** 3.2), up: [0, 1, 0], fov: mix(46, 64, s * s), near: 0.04};
    },
    lightAt: () => ({sun: sunAt(24, 13), sunColor: [9, 6.4, 3.7], zenith: [0.05, 0.066, 0.1], horizon: [0.2, 0.175, 0.15], glow: [0.9, 0.55, 0.25], fog: 0, bounce: [0.13, 0.1, 0.07]}),
  }),
  air: {haze: 1 / 420, thick: 60, veil: 0.7, disc: 0, stars: 0},
  grade: {...studio, contrast: 1.16, bloomFrom: 1.2, bloom: 0.34, vignette: 0.16, contact: 0.8, saturation: 0.98, exposure: 1.62, rays: 0.7},
  build(stage) {
    const sky = createSky(stage.three, stage.noise, stage.air), gate = createGate(stage), shadow = createShadow(stage, gate.solids, {center: [0, 3, 1], reach: 13, size: 3072, soft: 0.012});
    shadow.cover(...gate.solids);
    return {
      objects: [shadow.mesh, sky.mesh, ...gate.meshes],
      update(_, t) { const a = falling(t); gate.lean(a); gate.bar(t - SNAP, a); gate.shake(t, [...HITS, SNAP]); shadow.refresh(); },
      dispose() { for (const part of [sky, gate, shadow]) part.dispose(); },
    };
  },
  sound: {
    spaces: [{from: ['siege', 0], kind: 'cabin'}, {from: ['notice', 0], kind: 'field'}],
    layers: [{kind: 'wind', from: ['siege', 0], to: ['notice', 0], gain: [0.3, 0.5]}, {kind: 'rumble', from: ['siege', 0.68], to: ['notice', 0], gain: [0.1, 1]}],
    hits: [...HITS.flatMap((at, i) => [{kind: 'door' as const, at: ['siege', 0, at] as [string, number, number], gain: 0.8 + 0.1 * i}, {kind: 'boom' as const, at: ['siege', 0, at] as [string, number, number], gain: 0.45 + 0.12 * i, size: 3}, {kind: 'tile' as const, at: ['siege', 0, at + 0.4] as [string, number, number], gain: 0.16}]), {kind: 'knock', at: ['siege', 0, SNAP], gain: 1}, {kind: 'rip', at: ['siege', 0, SNAP + 0.02], gain: 0.5}, {kind: 'creak', at: ['siege', 0, SNAP + 0.1], gain: 0.7, size: 5}],
  },
};

// ------------------------------------------------------------ 告示。横着的一张，字竖着写，从右往左读
const [WIDE, HIGH] = [1600, 900];
function notice(pen: CanvasRenderingContext2D) {
  const column = (text: string, x: number, y: number, size: number, step = 1.1, weight = 700) => { pen.font = `${weight} ${size}px "Noto Serif CJK SC","Noto Serif SC",serif`; pen.textAlign = 'center'; pen.textBaseline = 'middle'; [...text].forEach((one, i) => pen.fillText(one, x, y + i * size * step)); };
  pen.fillStyle = '#e9dfc6';
  pen.fillRect(0, 0, WIDE, HIGH);
  pen.strokeStyle = pen.fillStyle = '#1c1916';
  pen.lineWidth = 9; pen.strokeRect(70, 62, WIDE - 140, HIGH - 124);
  pen.lineWidth = 2.5; pen.strokeRect(87, 79, WIDE - 174, HIGH - 158);
  column('告示', 1375, 300, 232, 1.32, 900);
  pen.lineWidth = 2; pen.beginPath(); pen.moveTo(1215, 79); pen.lineTo(1215, HIGH - 79); pen.stroke();
  ['城门已开　街市如常', '各安生业　不必惊慌', '粮铺照旧　一文不涨', '走失老幼　门前认领'].forEach((line, i) => column(line, 1118 - i * 172, 138, 71, 1.1, 700));
  column('九月初三日', 418, 170, 48, 1.16, 500);
  column('城中父老　公立', 290, 170, 48, 1.16, 500);
  pen.fillStyle = '#a82a1a';
  pen.fillRect(222, 610, 136, 136);
  pen.fillStyle = '#e9dfc6';
  for (const [text, x] of [['安', 322], ['民', 258]] as const) column(text, x, 678, 62, 1, 900);
}
const SUN = sunAt(33, -128), VIEW = 40;
/** 一群燕子从门洞里钻出来，往上一拐：门真的开了。[晚几秒, 往左右偏, 高一点低一点] */
const SWALLOWS: [number, number, number][] = [[0, 0, 0], [0.16, 0.7, 0.3], [0.27, -0.6, 0.5], [0.42, 0.25, -0.35], [0.6, -0.95, -0.1], [0.72, 0.9, 0.65], [0.95, -0.3, 0.2], [1.25, 0.5, 0.1], [1.5, -0.7, 0.4]];
const posted: Scene = {
  beats: [{id: 'notice', seconds: AFTER, label: '告示贴在城门边上'}],
  createPath: timeline => {
    const [x, y, z] = NOTICE, full: V3 = [x, y, z + 0.53 / Math.tan((VIEW * Math.PI) / 360)], rig = createRig(timeline, [
      {beat: 'notice', at: 0, eye: full, look: NOTICE, fov: VIEW}, {beat: 'notice', at: 0.13, eye: full, look: NOTICE, fov: VIEW},
      {beat: 'notice', at: 1, eye: [-3.7, 1.7, 6.9], look: [-2.1, 2.25, 0], fov: 47},
    ]);
    return {cameraAt: t => ({...rig(t), up: [0, 1, 0]}), lightAt: () => ({sun: SUN, sunColor: [3.7, 2.75, 1.65], zenith: [0.085, 0.14, 0.25], horizon: [0.42, 0.4, 0.37], glow: [0.4, 0.28, 0.14], fog: 0, bounce: [0.2, 0.18, 0.14], gobo: {by: 'leaves', size: 0.34, much: 0.62, soft: 0.45}})};
  },
  air: {haze: 1 / 150, thick: 30, veil: 0.6, disc: 0, stars: 0},
  grade: {...studio, contrast: 1.13, bloomFrom: 1.4, bloom: 0.22, vignette: 0.1, contact: 0.8, saturation: 1.02, exposure: 1.08},
  build(stage) {
    const sky = createSky(stage.three, stage.noise, stage.air), gate = createGate(stage), sheet = createSheet(stage, {size: [WIDE, HIGH], draw: notice, pins: [[0, 0], [WIDE, 0], [WIDE / 2, 0], [WIDE / 2, HIGH * 0.55]], sun: SUN, reach: 1.6, through: 0.3});
    const {three} = stage, wing = new three.BufferGeometry().setAttribute('position', new three.Float32BufferAttribute([0, 0, -0.07, 0.13, 0, -0.09, 0, 0, 0.06, 0.13, 0, -0.09, 0.3, 0, 0.07, 0, 0, 0.06], 3)), birds = createSolids(stage, {geometry: wing, count: SWALLOWS.length * 2, thin: true, color: [0.018, 0.02, 0.03], roughness: 0.6});
    wing.computeVertexNormals();
    const shadow = createShadow(stage, gate.solids, {center: [-1, 3, 2], reach: 15, size: 3072, soft: 0.012});
    shadow.cover(...gate.solids);
    gate.lean(Math.PI / 2 - 0.012);
    gate.bar(5);
    gate.shake(0, []);
    return {
      objects: [shadow.mesh, sky.mesh, ...gate.meshes, birds.mesh, ...sheet.objects],
      update(path, t) {
        const s = t - path.timeline.when('notice'), wind = ease(1, 2.4, s), puff = 0.5 + 0.5 * Math.sin(t * 2.1);
        sheet.put(NOTICE, PAPER);
        sheet.blow(t, {wind: 0.1 * wind, belly: 0.02 * wind * puff, corners: [(0.5 + 0.35 * Math.sin(t * 5.3)) * wind, (0.16 + 0.12 * Math.sin(t * 6.1 + 1)) * wind]});
        SWALLOWS.forEach(([late, side, high], i) => {
          const u = s - 2.7 - late, where = (u: number): V3 => [side * 0.8 + 0.5 * Math.sin(u * 2 + i) - 0.5 * Math.max(0, u) ** 2, 2.6 + high + 0.9 * Math.max(0, u - 0.6) ** 2, -11 + 9.5 * u], now = where(u), next = where(u + 0.03), way = Math.atan2(next[0] - now[0], next[2] - now[2]);
          for (const k of [0, 1]) birds.place(i * 2 + k, now, u > 0 ? [k ? -1 : 1, 1, 1] : [0, 0, 0], [0.25, way + Math.PI, (k ? -1 : 1) * (0.25 + 0.6 * Math.sin(t * 27 + i * 2))]);
        });
        birds.commit();
        shadow.refresh();
      },
      dispose() { for (const part of [sky, gate, sheet, birds, shadow]) part.dispose(); },
    };
  },
  // 印完就静下来：风和远处的鸟慢慢浮上来，中间不再有别的响动
  sound: {layers: [{kind: 'breeze', from: ['notice', 0.08], to: ['notice', 1], gain: [0.25, 0.6]}, {kind: 'birds', from: ['notice', 0.16], to: ['notice', 1], gain: [0.12, 0.6]}], pads: [{from: ['notice', 0.12], to: ['notice', 1], notes: [146.8, 220, 293.7, 370], gain: 0.4}]},
};

export const world = createFilm({
  title: '告示', description: '城门朝人拍下来，贴到脸上，成了一张告示。',
  scenes: [
    {scene: siege},
    {scene: posted, enter: {print: t => { const a = falling(t); return {at: onGate(a, 0, TALL / 2), face: [0, -Math.sin(a), Math.cos(a)], up: [0, Math.cos(a), Math.sin(a)], wide: HALF * 2, high: TALL}; }, paper: [0.765, 0.73, 0.645]}},
  ],
});
