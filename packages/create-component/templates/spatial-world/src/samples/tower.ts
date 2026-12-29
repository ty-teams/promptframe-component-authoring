/**
 * 人到过多高：海边立着一张图表，一张纸代表一百公里。红线从 1783 年的热气球画起，贴着底边走了一百七十多年，忽然冲出纸顶。
 * 纸不够，就一折一折往上接，穿过云，接到星星底下。停下来低头一看，前面那些年全在最底下那一张里；再抬头，月亮还远着。
 *
 * 适合：一个数忽然涨得离谱，要让人亲眼看见它有多高。别用：只涨了两三倍的，一张纸画得下。
 *
 * 几个亮点，都能单独拿走：
 *   接着长高的图表    stage/tower.ts。线怎么走写在 POINTS，第几秒走到哪写在 climb 的 when
 *   先跟地、再跟线头   SHOTS：follow 是 0 时照地上的位置拍，是 1 时照着线头拍，中间自己过渡
 *   越高天越黑        createPath 的 lightAt，四个高度四种天
 *   纸响在点子上      sound 里的 climb.opens，每翻开一折响一声；冲进太空那半秒，所有声音一起收掉，只剩很低的一点底
 */
import {createBillow, type Billow} from '../stage/billow';
import {cinema, studio} from '../stage/cinema';
import {add, clamp01, curve, curve3, ease, hex, mix, scale, type V3} from '../stage/maths';
import {createSea, createSwell} from '../stage/sea';
import {createSky} from '../stage/sky';
import {createShadow, createSolids} from '../stage/solids';
import {stone} from '../stage/surfaces';
import {sunAt, tilted, type Timeline} from '../stage/timeline';
import {createClimb, createTower, type Tag} from '../stage/tower';
import type {Path, World} from '../stage/types';
import {createGulls} from './dive/gulls';

// ------------------------------------------------------------ 数：哪一年，人到过多高（公里）。一张纸一百公里
const RECORDS: [year: number, km: number, note?: string, right?: number, up?: number][] = [
  [1783.9, 0.9, '1783  热气球  0.9 公里', 0.012, 0.1], [1804.7, 7], [1901.6, 10.8, '1901  敞篷气球  10.8 公里', 0.012, -0.05], [1931.4, 15.8], [1935.9, 22.1, '1935  密封舱气球  22 公里', undefined, 0.005], [1956.7, 38.5, '1956  火箭飞机  38 公里'],
  [1961.3, 327, '1961  加加林  327 公里'], [1965.2, 475], [1966.55, 763, '1966  双子座十号  763 公里'], [1966.75, 1369, '1966  双子座十一号  1369 公里'],
];
const across = (year: number) => 0.07 + ((year - 1783) / 187) * 0.8;
const BASE: V3 = [0, 2, 0], WIDE = 53, HIGH = 30;
const climb = createClimb({
  sheet: [WIDE, HIGH], points: RECORDS.map(([year, km]) => [across(year), km / 100]),
  when: [[0.2, 0], [1.9, 2], [2.6, 4], [3.5, 5], [5, 6], [7, 8], [8.5, 9]], more: 10.75, every: 0.4, spare: 6,
});
const TAGS: Tag[] = [
  {text: '人到过多高', x: 0.08, y: 0.62, tall: 4.6, weight: 900}, {text: '载人飞行最高纪录，一张纸一百公里', x: 0.083, y: 0.52, tall: 1.25, weight: 500},
  {text: '去月亮，', x: 0.07, y: 15.56, tall: 8, weight: 900}, {text: '还要三千八百张', x: 0.07, y: 15.16, tall: 6, weight: 900},
  ...Array.from({length: 14}, (_, k): Tag[] => [{text: `${k * 100 + 50} 公里`, x: 0.955, y: k + 0.51, tall: 1.3, align: 'right'}, {text: `${k * 100 + 100} 公里`, x: 0.955, y: k + 0.945, tall: 1.3, align: 'right'}]).flat(),
  ...RECORDS.flatMap(([year, km, note, right, up = 0], by): Tag[] => note ? [{text: note, x: across(year) + (right ?? -0.025), y: km / 100 + up, tall: km > 100 ? 2.7 : 1.25, align: right ? 'left' : 'right', by, red: km > 100, weight: 900}] : []),
];

// ------------------------------------------------------------ 镜头：follow 是 0 照地上的位置，是 1 照线头的位置
const SHOTS: {t: number; eye: V3; look: V3; fov: number; follow?: number; roll?: number}[] = [
  {t: 0, eye: [-4, 11, 53], look: [-2, 15.5, 0], fov: 37},
  {t: 1.6, eye: [-1, 8.5, 43], look: [-1, 12.2, 0], fov: 38},   // 标题一直完整，线也看得清
  {t: 2.9, eye: [7, 6.5, 42], look: [2.4, 12.6, 0], fov: 40},
  {t: 4.2, eye: [36, 5, 45], look: [10, 32, 2], fov: 60},
  {t: 5.2, eye: [54, 48, 44], look: [12, 90, 5], fov: 64, roll: 2},
  {t: 6.3, eye: [36, -18, 41], look: [-3, 13, 5], fov: 66, follow: 1, roll: 4},
  {t: 7.3, eye: [14, -20, 30], look: [-5, 16, 4], fov: 72, follow: 1, roll: -4},
  {t: 8.3, eye: [-8, 4, 42], look: [-11, 0, 0], fov: 62, follow: 1},
  {t: 9.4, eye: [-21, 27, 40], look: [-17, -24, 4], fov: 76, follow: 1},
  {t: 10.5, eye: [-15.5, 29.5, 41], look: [-14.5, -23.5, 5], fov: 75, follow: 1},
  {t: 12.4, eye: [40, -4, 92], look: [2, 92, -10], fov: 68, follow: 1},
];
const MOON: V3 = [135, 1090, -560];
const swell = createSwell({height: 0.35, from: 200});
const SUN = sunAt(11, 107);

type Tower = Path & {weather(t: number): Billow};
function createPath(timeline: Timeline): Tower {
  const pace = 12.4 / timeline.total, times = SHOTS.map(shot => shot.t), line = (values: number[]) => curve(times, values);
  const eye = curve3(times, SHOTS.map(s => s.eye)), look = curve3(times, SHOTS.map(s => s.look)), fov = line(SHOTS.map(s => s.fov)), roll = line(SHOTS.map(s => s.roll ?? 0)), follow = line(SHOTS.map(s => s.follow ?? 0));
  const cameraAt = (now: number) => {
    const t = now * pace, near = scale(add(climb.headAt(Math.max(0, t - 0.12)), BASE), follow(t)), at = add(eye(t), near), to = add(look(t), near), drift: V3 = [0.35 * Math.sin(t * 0.8), 0.25 * Math.sin(t * 1.1 + 1), 0];
    const from = add(at, scale(drift, follow(t) + 0.3));
    return {eye: from, look: to, up: tilted(from, to, roll(t)), fov: fov(t), near: mix(0.5, 1.5, clamp01(from[1] / 60)), far: 12000};
  };
  const heights = [0, 90, 190, 420];
  const [zenith, horizon, sunColor, glow] = ([
    [[0.09, 0.16, 0.31], [0.085, 0.165, 0.34], [0.05, 0.12, 0.3], [0.0015, 0.004, 0.014]],
    [[0.7, 0.55, 0.44], [0.62, 0.56, 0.54], [0.5, 0.58, 0.7], [0.1, 0.2, 0.42]],
    [[2.5, 1.6, 0.95], [2.5, 1.65, 1], [1.95, 1.6, 1.25], [2.7, 2.35, 1.95]],
    [[0.42, 0.24, 0.1], [0.4, 0.24, 0.12], [0.2, 0.15, 0.1], [0.03, 0.03, 0.035]],
  ] as V3[][]).map(colors => curve3(heights, colors)) as [(h: number) => V3, (h: number) => V3, (h: number) => V3, (h: number) => V3];
  return {
    timeline, cameraAt, subjectAt: t => add(climb.headAt(t * pace), BASE),
    lightAt: t => { const h = cameraAt(t).eye[1]; return {sun: SUN, sunColor: sunColor(h), zenith: zenith(h), horizon: horizon(h), glow: glow(h), fog: 0, bounce: [0.12, 0.14, 0.15], air: {stars: 1.6 * ease(230, 400, h), veil: 0.7 * (1 - ease(120, 260, h))}}; },
    weather: t => ({wind: [-15, 0, 6], layer: {bottom: 128, top: 206, cover: 0.62, puff: 34, patchy: 0.6, shift: [40, 60], hole: {at: [8, 160, 22], radius: 125 * ease(7.6, 9.2, t * pace)}}}),
  };
}

/** 第几秒冲出最后一层云：从这儿起，太空里没有声音 */
const HUSH = 7.4;
const air = {haze: 1 / 2600, thick: 120, veil: 0.7, disc: 0, stars: 0};
export const world: World<Tower> = {
  story: {
    title: '人到过多高', description: '一张纸一百公里。红线贴着底边走了一百七十多年，忽然冲出纸顶，纸一折一折往上接，一直接到星星底下。',
    beats: [{id: 'floor', seconds: 3.6, label: '一百七十多年，都贴着纸的底边'}, {id: 'climb', seconds: 4.9, label: '冲出纸顶，纸一折一折往上接'}, {id: 'above', seconds: 3.9, label: '低头看看，再抬头看月亮'}],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['floor', 0], kind: 'field'}],
      layers: [{kind: 'sea', from: ['floor', 0], to: ['climb', 0.45], gain: [0.6, 0.1]}, {kind: 'breeze', from: ['floor', 0], to: ['floor', 0, HUSH + 0.35], gain: [0.3, 0.8], follow: 0.5}, {kind: 'rumble', from: ['floor', 0, HUSH - 0.4], to: ['above', 1], gain: 0.16}],
      hits: [
        ...RECORDS.map((_, i) => arrive(climb.reached[i]!)).flatMap((t, i) => t < HUSH - 0.5 ? [{kind: 'tine' as const, at: ['floor', 0, t] as const, gain: 0.35, note: [392, 440, 440, 494, 494, 587, 587, 659, 659, 659][i]!}] : []),
        ...climb.opens.filter(t => t < HUSH - 0.9).flatMap((t, i) => { const quiet = i > 6 ? 0.45 : 1; return [{kind: 'paper' as const, at: ['floor', 0, t + 0.1] as const, gain: 0.5 * quiet}, {kind: 'fold' as const, at: ['floor', 0, t + 0.72] as const, gain: 0.75 * quiet}]; }),
        {kind: 'whoosh', at: ['floor', 0, 3.9], gain: 0.9}, {kind: 'whoosh', at: ['floor', 0, 6.1], gain: 0.7},
      ],
      sprinkles: [], pads: [{from: ['floor', 0], to: ['climb', 0.1], notes: [98, 146.8], gain: 0.35}, {from: ['climb', 0], to: ['floor', 0, HUSH], notes: [98, 146.8, 196, 293.7], gain: 0.75}, {from: ['above', 0.35], to: ['above', 1], notes: [49, 73.4], gain: 0.3}],
    },
  },
  air, createPath,
  look: cinema<Tower>({
    grade: {...studio, exposure: 0.92, contrast: 1.1, bloomFrom: 1.5, bloom: 0.26, vignette: 0.2, saturation: 1.06, shutter: 0.42, contact: 0.4}, air,
    extras: stage => ({volume: createBillow<Tower>(stage, (path, t) => path.weather(t))}),
  }),
  build(stage) {
    const {three} = stage, tower = createTower(stage, climb, {at: BASE, tags: TAGS}), sky = createSky(three, stage.noise, stage.air);
    const sea = createSea(stage, {swell, clouds: true, deep: [0.004, 0.03, 0.045]}), gulls = createGulls(stage, 24, {around: [0, 0, 8], high: [16, 60], wide: [26, 70]});
    // 防波堤：图表就立在它上面
    const quay = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: 14, ...stone({color: hex('#97907f'), scale: 0.35})});
    for (let i = 0; i < 14; i += 1) quay.place(i, [(i - 6.5) * 4.9, -1.5 + 0.06 * Math.sin(i * 5), 1.6 + 0.1 * Math.sin(i * 3)], [4.84, 7, 8.6], [0, 0.004 * Math.sin(i * 7), 0]);
    quay.commit();
    // 月亮
    const moon = createSolids(stage, {geometry: new three.SphereGeometry(1, 96, 64), color: [0.5, 0.49, 0.46], roughness: 1, gloss: 0, surface: /* glsl */ `{ vec4 g = noiseOn(vLocal*.7, n), h = noiseOn(vLocal*2.6 + 3., n); albedo *= mix(.55, 1.05, smoothstep(.3, .7, g.r*.8 + g.a*.2))*(.92 + .16*h.g); n = bumped(n, vLocal*2.6 + 3., .012*vSize.x); }`});
    moon.place(0, MOON, [72, 72, 72]);
    moon.commit();
    const shadow = createShadow(stage, [...tower.solids, quay], {center: [0, 20, 0], reach: 62, size: 3072, soft: 0.012});
    shadow.cover(...tower.solids, quay, sea);
    return {
      objects: [shadow.mesh, sky.mesh, sea.mesh, quay.mesh, moon.mesh, ...gulls.meshes, ...tower.objects],
      update(path, t) {
        const {eye} = path.cameraAt(t), now = (t * 12.4) / path.timeline.total;
        tower.update(now, eye);
        gulls.update(t);
        sea.update({boats: [], weather: path.weather(t)}, t);
        shadow.refresh([0, Math.max(20, climb.headAt(now)[1] - 10), 0]);
      },
      dispose() { for (const part of [tower, sky, sea, gulls, quay, moon, shadow]) part.dispose(); },
    };
  },
};
/** 线头第几秒走到 s 米 */
function arrive(s: number) { let t = 0.2; while (t < 12 && climb.reachAt(t) < s - 0.01) t += 1 / 60; return t; }
