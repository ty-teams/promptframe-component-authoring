/**
 * 偏一度：窗台上一盏信号灯射出两条光，一条对准灯塔，一条偏了一度。跟着它们冲过桦树林、穿过海堤，冲进雨夜时间忽然慢到几乎停住：
 * 雨悬在半空，两条光从撑伞的人左右两边擦过去，这里差三米半；时间一放开，光冲过海面，灯塔亮了，另一条从旁边三十五米的地方飞进黑里。
 *
 * 什么题目用它：差一点点，后来差很多：习惯、复利、方向、误差、选专业、调参数。也适合所有“一路快进，忽然停在要紧那一刻”的片子，把光换成球、信号、一封信都行。
 * 数是真的：偏一度，走两百米差三米半，走两公里差三十五米，画面里就是照这个尺寸摆的。
 * 亮点各管各的，只要其中一样就拿那一段：
 *   忽快忽慢       ../../stage/tempo.ts，这里的 PACE 是那张快慢表；雨、水波、人都拿 clock 当时间
 *   绕着它转一圈   ORBIT：从正脸绕到侧面、背后，再绕到前面回头看，一直朝一个方向转，没有一处硬切
 *   悬着的雨、水花  pier.ts 的 createRain、createSplashes
 *   两条光照亮四周  beams.ts
 *   黄铜信号灯     lamp.ts；桦树林和海堤在 woods.ts；灯塔借的是 ../transitions/wash/lighthouse.ts
 */
import {createActing, createActor, type ActorLook} from '../../stage/actor';
import {grades} from '../../stage/cinema';
import {person} from '../../stage/figure';
import type {Frame} from '../../stage/frame';
import {add, clamp01, curve, ease, hex, mix, mix3, softEase, type V3} from '../../stage/maths';
import {createPage} from '../../stage/page';
import {createFilm, type Scene} from '../../stage/scenes';
import {createSky} from '../../stage/sky';
import {createTempo, type TempoKey} from '../../stage/tempo';
import {createText} from '../../stage/text';
import {createTimeline, sunAt, type Timeline} from '../../stage/timeline';
import type {CameraPose, Lamp, Light, Path} from '../../stage/types';
import {createWater} from '../../stage/water';
import {beamAt, createLighthouse} from '../transitions/wash/lighthouse';
import {ALL, BEAMS_GLSL, COOL, createBeams, createMark, LENS, middle, spot, WARM} from './beams';
import {createSignal} from './lamp';
import {BULBS, createBuoys, createPier, DECK, HERE, PERSON} from './pier';
import {createWoods} from './woods';

// ------------------------------------------------------------ 可以调的
const SECONDS = {lamp: 1.4, rush: 2.5, still: 4.3, sea: 4.4};
const BEATS = [
  {id: 'lamp', seconds: SECONDS.lamp, label: '信号灯的百叶一扳，两条光射出来'}, {id: 'rush', seconds: SECONDS.rush, label: '跟着光冲过桦树林'},
  {id: 'still', seconds: SECONDS.still, label: '雨夜的栈桥，时间几乎停住'}, {id: 'sea', seconds: SECONDS.sea, label: '光冲过海面，灯塔亮了'},
];
const RUSH = SECONDS.lamp, STILL = RUSH + SECONDS.rush, SEA = STILL + SECONDS.still, END = SEA + SECONDS.sea;
/** 百叶第几秒扳开 */
const OPEN = 0.4;
/** 快慢表。1 是林子里冲的速度；慢的那段只有它的八十分之一，雨一秒落十厘米；放开以后光比林子里还快十几倍 */
const PACE: TempoKey[] = [
  {beat: 'lamp', at: 0, speed: 0.02}, {beat: 'lamp', at: 1, later: -0.3, speed: 1, takes: 0.7},
  {beat: 'still', at: 0, later: -0.32, speed: 0.012, takes: 0.34}, {beat: 'still', at: 1, later: -0.4, speed: 14, takes: 0.62},
];
/** 机位，以两个亮头正中间为中心。round 是绕到哪一边（度）：0 正后方、90 右边、180 在前面回头看，数一直往小里走就是一直朝一边转 */
const ORBIT: {t: number; round: number; far: number; high: number; ahead: number; fov: number}[] = [
  {t: 0, round: 158, far: 0.74, high: 0.1, ahead: 0.02, fov: 30}, {t: 0.5, round: 146, far: 0.62, high: 0.07, ahead: 0, fov: 31},
  {t: 1.05, round: 98, far: 1.5, high: 0.3, ahead: 0.25, fov: 40}, {t: 1.75, round: 40, far: 3.2, high: 0.85, ahead: 3, fov: 56}, {t: 2.6, round: -8, far: 4.4, high: 0.95, ahead: 6, fov: 62}, {t: 3.3, round: -52, far: 3.5, high: 0.4, ahead: 2, fov: 58},
  {t: STILL, round: -104, far: 3.5, high: 0.25, ahead: 0.3, fov: 48}, {t: STILL + 0.9, round: -140, far: 3.1, high: 0.05, ahead: 0, fov: 42}, {t: STILL + 2.1, round: -196, far: 2.5, high: 0.1, ahead: 0, fov: 42},
  {t: STILL + 3.3, round: -268, far: 2.9, high: 0.25, ahead: 0.1, fov: 44}, {t: SEA, round: -330, far: 4.8, high: 0.8, ahead: 4, fov: 52},
  {t: SEA + 0.6, round: -350, far: 7, high: -0.6, ahead: 30, fov: 62}, {t: SEA + 1.5, round: -354, far: 9, high: -8, ahead: 60, fov: 62}, {t: END - 1.6, round: -356, far: 13, high: 12, ahead: 80, fov: 42}, {t: END, round: -357, far: 13, high: 14, ahead: 80, fov: 40},
];

// ------------------------------------------------------------ 光：黄昏的林子，过了海堤是雨夜，海上慢慢晴了
const DUSK: Light = {sun: sunAt(9, -30), sunColor: [1.15, 0.5, 0.18], zenith: [0.035, 0.052, 0.115], horizon: [0.34, 0.17, 0.1], glow: [0.55, 0.2, 0.06], fog: 0.01, bounce: [0.05, 0.035, 0.03]};
const RAIN: Light = {sun: sunAt(42, -34), sunColor: [0.1, 0.15, 0.23], zenith: [0.011, 0.02, 0.036], horizon: [0.035, 0.058, 0.085], glow: [0, 0, 0], fog: 0.009, bounce: [0.05, 0.062, 0.08]};
const CLEAR: Light = {sun: sunAt(13, 13), sunColor: [0.3, 0.38, 0.52], zenith: [0.01, 0.02, 0.048], horizon: [0.055, 0.092, 0.155], glow: [0.07, 0.105, 0.17], fog: 0, bounce: [0.03, 0.045, 0.07]};
const between = (a: Light, b: Light, u: number): Light => ({sun: mix3(a.sun, b.sun, u), sunColor: mix3(a.sunColor, b.sunColor, u), zenith: mix3(a.zenith, b.zenith, u), horizon: mix3(a.horizon, b.horizon, u), glow: mix3(a.glow, b.glow, u), fog: mix(a.fog, b.fog, u), bounce: mix3(a.bounce!, b.bounce!, u)});

/** 撑伞的人：风衣，脸朝着海 */
const look = (): ActorLook => {
  const base = person('woman', {top: '#3f6470', pants: '#23272f', height: 1.68, hair: '#2b1d17'});
  return {...base, outfit: 'coat', top: {...base.top, declare: `${base.top?.declare ?? ''}${BEAMS_GLSL}`, surface: `${base.top?.surface ?? ''} glow += albedo*beams(vWorld, n);`}};
};
/** 灯塔的灯转到哪：亮起来那一下朝着镜头，然后慢慢转开 */
const turnOf = (since: number) => 0.12 + 0.55 * Math.max(0, since);

/** 光走到哪、镜头跟到哪，全在这里，只由第几秒决定 */
export function travel(timeline: Timeline, tall: boolean) {
  const flight = createTempo(timeline, PACE), world = createTempo(timeline, PACE.map(key => ({...key, speed: Math.min(1, key.speed)})));   // 光可以越冲越快，雨和人最快就是照常
  // 光一秒走多远：正好在慢下来的那一刻飞到人跟前
  const zero = flight.at(OPEN), each = (HERE - 1.6) / (flight.at(STILL + 0.1) - zero), gone = (t: number) => (flight.at(t) - zero) * each, hit = flight.when(ALL / each + zero);
  // 镜头跟到哪：先跟着亮头；放开以后让光先走，自己照“还剩多远”一成一成地赶，停在灯塔跟前
  // 光是一把刹住的，镜头有分量，起步和刹车都比它柔一点：取前后四分之一秒的平均
  const hold = SEA - 0.4, still = (t: number) => t < hold ? Math.max(0, gone(t)) : gone(hold) + (t - hold) * each * PACE[2]!.speed, WEIGHTS = Array.from({length: 11}, (_, i) => Math.exp(-(((i - 5) / 2.6) ** 2))), whole = WEIGHTS.reduce((a, b) => a + b, 0);
  const coast = (t: number) => WEIGHTS.reduce((sum, w, i) => sum + w * still(t + (i - 5) * 0.05), 0) / whole;
  const leave = SEA - 0.1, left = curve([leave, leave + 0.8, leave + 1.7, END - 1.5, END], [2000 - coast(leave), 1560, 560, 84, 79].map(Math.log));
  const anchor = (t: number) => t < leave ? coast(t) : 2000 - Math.exp(left(t));
  const times = ORBIT.map(row => row.t), row = (pick: (one: (typeof ORBIT)[number]) => number) => curve(times, ORBIT.map(pick)), round = row(one => (one.round * Math.PI) / 180), far = row(one => Math.log(one.far)), high = row(one => one.high), ahead = row(one => one.ahead), fov = row(one => one.fov);
  const cameraAt = (t: number): CameraPose => {
    const turn = round(t), away = Math.exp(far(t)) * (tall ? 1.2 : 1), home = middle(anchor(t)), her = 0.45 * ease(STILL - 0.35, STILL + 0.2, t) * (1 - ease(SEA - 1.6, SEA - 0.4, t)), front = ahead(t) * (tall ? mix(0.3, 1, ease(SEA, SEA + 0.6, t)) : 1);   // 竖屏窄，看的点往亮头上收；人在的时候往她身上偏一点
    const eye = add(home, [Math.sin(turn) * away, high(t), Math.cos(turn) * away]), to = mix3(add(home, [0, 0, (PERSON[2] - home[2]) * her - front]), [tall ? 17 : 15, tall ? 25 : 23, 0], softEase(SEA + 0.2, END - 1.6, t));
    return {eye, look: to, up: [0, 1, 0], fov: fov(t) * (tall ? 1.3 : 1), near: t < SEA ? 0.03 : 0.3, far: 5000};
  };
  return {
    cameraAt, gone, hit, anchor, clock: world.at, quick: world.speed,
    she: createActing(timeline, look(), [{beat: 'lamp', at: 0, go: PERSON, turn: 180, look: 'ahead', mood: 'calm', right: {near: [-0.04, 0.05, 0.22], hand: 'grip', thick: 0.02}, left: {near: [0.17, 0.0, 0.33], hand: 'up'}}]),
    /** 灯塔多亮：光一碰到就炸一下，再稳住 */
    flash: (t: number) => t < hit ? 0 : 1 + 1.2 * Math.exp(-(t - hit) * 4),
    lightAt(t: number) { const s = anchor(t); return s < 230 ? between(DUSK, RAIN, ease(136, 158, s)) : between(RAIN, CLEAR, ease(208, 620, s)); },
    lampsAt(t: number): Lamp[] {
      if (t > SEA + 0.6) return [beamAt(turnOf(t - hit), t < hit ? 0 : 1), {at: [-60, 46, 90], aim: [0, 12, 0], color: [0.5, 0.68, 1], power: 5200, size: 6, beam: 40}, {at: [0, 31, 7], color: COOL, power: t < hit ? 0 : 60 + 240 * Math.exp(-(t - hit) * 3), size: 1.5}];
      const s = gone(t), on = clamp01(s / 0.4), heads = ([0, 1] as const).map((i): Lamp => ({at: add(spot(i, Math.max(0.05, Math.min(ALL, s))), [0, 0.02, 0]), color: i ? WARM : COOL, power: mix(0.5, 3.4, ease(0, 8, s)) * on * (1 - ease(300, 500, s)), size: 0.12}));
      return anchor(t) < 120 ? heads : [...heads, ...BULBS.slice(6, 8).map((at): Lamp => ({at, color: [1, 0.55, 0.22], power: 3.2, size: 0.3}))];
    },
  };
}
type Route = Path & ReturnType<typeof travel>;

const scene = (tall: boolean): Scene<Omit<Route, 'timeline'>> => ({
  beats: BEATS,
  words: {near: '只偏一度', nearly: '走到这里，差三米半', far: '到了灯塔', away: '差三十五米', short: '3.5 米', long: '35 米'},
  createPath: timeline => travel(timeline, tall),
  build(stage) {
    const {three, words} = stage, sky = createSky(three, stage.noise, stage.air), beams = createBeams(stage), signal = createSignal(stage, LENS);
    // 镜头从哪过，先走一遍，挡在路上的树不种
    const route = travel(createTimeline({title: '', description: '', beats: BEATS, words: {}, narration: [], sound: {layers: [], hits: [], sprinkles: [], pads: []}}), tall), eyes = Array.from({length: 260}, (_, i) => route.cameraAt(RUSH - 0.4 + i / 80).eye);
    const woods = createWoods(stage, beams.lit, eyes), pier = createPier(stage, beams.lit), dressed = look();
    const she = createActor(stage, {...dressed, top: {...dressed.top, uniforms: {...dressed.top?.uniforms, ...beams.lit}}}), tower = createLighthouse(stage), buoys = createBuoys(stage);
    const uTime = {value: 0}, uRainy = {value: 1}, sea = createWater(stage, {
      deep: [0.004, 0.014, 0.02], shallow: [0.01, 0.028, 0.045], uniforms: {...beams.lit, uTime, uRainy}, shape: 'open = .5; sparkle = .4;',
      // 雨点打在海上，一圈圈
      declare: `${BEAMS_GLSL} uniform float uRainy;
        vec2 pits(vec2 p, float when){ vec2 cell = floor(p), f = fract(p); vec3 d = texture2D(uNoise, (cell + .5)*.0273).rgb; float k = fract(when*1.7 + d.r*7.); vec2 o = f - .5 - (d.gb - .5)*.5; float r = length(o) + 1e-4, ring = (r - k*.42)*36.; return o/r*sin(ring)*exp(-ring*ring*.12)*(1. - k); }`,
      ripple: 'if (uRainy > 0.) slope += uRainy*(pits(p*2.3, uTime) + pits(p*3.7 + 4., uTime + .4) + .7*pits(p*6.1 + 9., uTime + .7))*.1*smoothstep(26., 4., far);',
      paint: 'color += beamsIn(vWorld, reflect(-view, n), .05)*(fresnel + .02)*.8;',
    });
    // ---- 字：人在的时候靠右下，灯塔那一幕在左上空着的天里；量出来的那段旁边一个数
    const page = createPage(three), white = hex('#f3efe6'), gold = hex('#ffc37a'), [near, away] = tall ? [{x: 360, y: 190, align: 'center'}, {x: 360, y: 190, align: 'center'}] as const : [{x: 1208, y: 606, align: 'right'}, {x: 76, y: 236, align: 'left'}] as const, [size, step] = tall ? [54, 74] : [44, 58];
    const said = (['near', 'nearly', 'far', 'away'] as const).map((key, i) => { const {x, y, align} = i < 2 ? near : away; return page.add(createText(three, {text: words[key]!, size, family: 'title', color: i % 2 ? gold : white, spacing: 2, align}), x, y + (i % 2) * step); });
    const marks = [createMark(stage, HERE + 0.2, 0.92, 0.0028), createMark(stage, ALL, 8, 0.08)], sizes = [words.short!, words.long!].map(text => page.add(createText(three, {text, size: tall ? 40 : 34, family: 'title', color: white, align: 'center', letters: true}), 0, 0));
    return {
      objects: [sky.mesh, sea.mesh, she.group, ...signal.objects, ...woods.objects, ...pier.objects, ...tower.objects, ...buoys.objects, ...beams.objects, ...marks.flatMap(one => one.objects), page.group],
      resize: sea.setSize,
      update(path, t, height) {
        const pose = path.cameraAt(t), s = path.anchor(t), clock = path.clock(t), {hit} = path;
        uTime.value = clock + 20; uRainy.value = 1 - ease(230, 420, s);
        sea.mesh.visible = s > 134;
        signal.update(ease(OPEN - 0.06, OPEN + 0.07, t), 0.35 + 0.65 * ease(OPEN - 0.08, OPEN + 0.05, t), s < 60);
        woods.update(clock, {woods: s < 170, wall: s < 330});
        she.group.visible = s > 120 && s < 700;
        const stance = path.she(clock);   // 人也按那个世界的时间喘气、眨眼
        if (she.group.visible) she.pose(stance);
        pier.update(clock, path.quick(t), pose.eye, she.palm(stance, 1).to, she.palm(stance, 0).to, height, {pier: s > 100 && s < 900, rain: s > 140 && s < 330});
        for (const one of tower.objects) one.visible = s > 500;
        if (s > 500) tower.shine(turnOf(t - hit), path.flash(t), 1.2);
        buoys.update(clock, s > 200);
        beams.update(path.gone(t), height, t - hit);
        page.follow(pose);
        const draw = [ease(STILL + 1.5, STILL + 2.3, t) - ease(SEA - 0.6, SEA - 0.3, t), ease(hit + 0.5, hit + 1.3, t)];
        marks.forEach((mark, i) => { mark.update(draw[i]!, height); const [x, y] = page.find(mark.at); sizes[i]!.mesh.position.set(x, -(y - 12), 0); sizes[i]!.show(ease(0.75, 1, draw[i]!)); });
        const spans: [number, number][] = [[STILL + 0.4, SEA - 0.75], [STILL + 1, SEA - 0.65], [hit + 0.6, 99], [hit + 1.05, 99]];
        said.forEach((one, i) => one.rise((t - spans[i]![0]) / 0.7, (t - spans[i]![1]) / 0.4));
      },
      dispose() { for (const one of [sky, sea, she, signal, woods, pier, tower, buoys, beams, ...marks, page]) one.dispose(); },
    };
  },
  focus(path, t) {
    const {eye} = path.cameraAt(t), s = path.anchor(t), aim: V3 = t < STILL - 0.4 ? spot(0, Math.max(0, path.gone(t))) : [PERSON[0], DECK + 1.4, PERSON[2]];
    return {distance: Math.hypot(eye[0] - aim[0], eye[1] - aim[1], eye[2] - aim[2]), blur: s < 60 ? 0.45 * (1 - ease(0.6, 5, s)) : 0.16 * ease(STILL - 0.2, STILL + 0.3, t) * (1 - ease(SEA - 0.4, SEA, t))};
  },
  follow: (path, t) => ({at: middle(Math.max(0, path.gone(t))), radius: 0.01}),
  grade: t => { const dark = ease(STILL - 0.7, STILL - 0.15, t); return {...grades.night, exposure: mix(1, 1.28, dark), bloom: mix(0.42, 0.5, dark), bloomFrom: 1.1, contrast: 1.06, saturation: 1.02, vignette: 0.2, contact: 0.7, shutter: mix(0.45, 0.1, dark * (1 - ease(SEA - 0.3, SEA + 0.05, t))), grain: 0.012}; },
  air: {haze: 0.0012, veil: 0.5, disc: 1, stars: 0.5},
  sound: {
    spaces: [{from: ['lamp', 0], kind: 'field'}, {from: ['still', 0, -0.05], kind: 'under'}, {from: ['still', 1, -0.1], kind: 'field'}],
    layers: [
      {kind: 'leaves', from: ['lamp', 0], to: ['rush', 0.85], gain: [0.25, 0.8]}, {kind: 'wind', from: ['lamp', 0.7], to: ['still', 0, 0.1], gain: [0.1, 1]},
      {kind: 'rain', from: ['rush', 0.8], to: ['still', 0, 0.12], gain: [0.2, 0.9]}, {kind: 'hum', from: ['still', 0.04], to: ['still', 1], gain: 0.14}, {kind: 'air', from: ['still', 0], to: ['still', 1], gain: 0.2},
      {kind: 'rain', from: ['still', 1, -0.15], to: ['sea', 0.35], gain: [0.9, 0.05]}, {kind: 'wind', from: ['sea', 0], to: ['sea', 0.7], gain: [1, 0.2]}, {kind: 'sea', from: ['sea', 0.1], to: ['sea', 1], gain: [0.2, 0.7]},
    ],
    hits: [
      {kind: 'click', at: ['lamp', 0, OPEN - 0.03], gain: 0.9}, {kind: 'knock', at: ['lamp', 0, OPEN + 0.04], gain: 0.5}, {kind: 'tine', at: ['lamp', 0, OPEN + 0.08], note: 880, gain: 0.3},
      {kind: 'whoosh', at: ['rush', 0, -0.05], gain: 0.9}, {kind: 'whoosh', at: ['rush', 0.36], gain: 0.5}, {kind: 'whoosh', at: ['rush', 0.76], gain: 0.8, size: 6},
      {kind: 'sub', at: ['still', 0, -0.05], gain: 0.6}, {kind: 'boom', at: ['still', 0], gain: 0.25},
      {kind: 'drop', at: ['still', 0.16], gain: 0.35}, {kind: 'glass', at: ['still', 0.24], note: 1174, gain: 0.22}, {kind: 'drop', at: ['still', 0.43], gain: 0.25}, {kind: 'glass', at: ['still', 0.62], note: 1568, gain: 0.16}, {kind: 'drop', at: ['still', 0.74], gain: 0.25},
      {kind: 'riser', at: ['sea', 0, 0.05], gain: 0.8}, {kind: 'whoosh', at: ['sea', 0, 0.1], gain: 1, size: 8},
      {kind: 'thud', at: ['sea', 0, 1.45], gain: 0.9, size: 12}, {kind: 'chime', at: ['sea', 0, 1.47], gain: 0.8}, {kind: 'piano', at: ['sea', 0, 1.5], note: 293.7, gain: 0.6}, {kind: 'piano', at: ['sea', 0, 2.55], note: 220, gain: 0.4},
    ],
    pads: [{from: ['still', 0.05], to: ['still', 1], notes: [146.8, 220, 329.6], gain: 0.3}, {from: ['sea', 0.33], to: ['sea', 1], notes: [146.8, 220, 293.7, 440], gain: 0.7}],
  },
});

export const beacon = (frame?: Frame) => createFilm({
  title: '偏一度', description: '两条光从同一盏灯里射出来，只差一度；两百米外差三米半，两公里外差三十五米。', ...(frame ? {frame} : {}), fonts: ['title.woff2'], scenes: [{scene: scene(Boolean(frame))}],
});
export const world = beacon();
