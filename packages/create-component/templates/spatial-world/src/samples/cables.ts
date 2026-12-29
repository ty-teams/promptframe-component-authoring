/**
 * 线头接上线头：1851 年，第一根海底电报线从英国接到法国。镜头从那道海峡拉起来，线跨过大西洋、伸到孟买、香港、澳大利亚，
 * 1902 年太平洋两头一接，绕了地球一圈。然后岸上的灯一片片亮起来：今天跨海的网，走的还是海底。
 *
 * 适合：一样东西怎么从一个地方传到全世界：航线、电报线、货、一场疫病、一个发明。别用：只在一个国家里的事，用 atlas 那样的图。
 *
 * 几个亮点，都能单独拿走：
 *   一颗地球          stage/globe.ts。线写在 CABLES，点跟着线头亮
 *   镜头绕着球走      SHOTS：对着哪儿、离多远、歪多少度。先认出一道海岸线，再拉开
 *   翻着倍冒出来的点   OFFICES 用 spreading，离上岸的地方近的先亮
 *   晨昏线           lightAt 里的 sunOver，太阳从西边慢慢落下去，灯才亮得出来
 */
import {cinema, studio} from '../stage/cinema';
import {createGlobe, globeSpots, GLOBE_PICTURES, overGlobe, spreading, sunOver, SPACE_LIGHT, type GlobeLine} from '../stage/globe';
import {curve, ease, hex, mix} from '../stage/maths';
import {createPage} from '../stage/page';
import {createSky} from '../stage/sky';
import {createText} from '../stage/text';
import type {Timeline} from '../stage/timeline';
import type {Path, World} from '../stage/types';

type Spot = [number, number];
const LONG = 14;
// ------------------------------------------------------------ 哪一年从哪儿接到哪儿。沿海的几段多给了拐弯的点，绕开陆地
const [DOVER, CALAIS, VALENTIA, NEWFOUND, PORTHCURNO, LISBON, GIBRALTAR, MALTA, SUEZ, ADEN, BOMBAY, MADRAS, PENANG, SINGAPORE, HONGKONG, SHANGHAI, NAGASAKI, BATAVIA, DARWIN]: Spot[] =
  [[51.15, 1.37], [50.93, 1.73], [51.9, -10.35], [47.87, -53.37], [50.04, -5.65], [38.68, -9.35], [36.1, -5.35], [35.9, 14.5], [29.9, 32.55], [12.8, 45], [18.9, 72.8], [13.1, 80.3], [5.4, 100.3], [1.27, 103.8], [22.28, 114.2], [31.2, 121.8], [32.75, 129.85], [-6.1, 106.85], [-12.45, 130.85]] as Spot[] as never;
const HOT: [number, number, number] = [3.2, 1.0, 0.36];
const CABLES: (GlobeLine & {from: number; to: number})[] = [
  {path: [DOVER, CALAIS], from: 0.7, to: 1.7, thick: 8},
  {path: [VALENTIA, [51.5, -30], NEWFOUND], from: 3.1, to: 4.3},
  {path: [PORTHCURNO, [47.5, -7.5], [43.5, -10.2], LISBON, [36.6, -9.2], GIBRALTAR], from: 4.9, to: 5.4},
  {path: [GIBRALTAR, [36.4, -2], [37.6, 5], [37.6, 10.6], MALTA, [33.6, 24], [31.6, 30], SUEZ], from: 5.4, to: 6},
  {path: [SUEZ, [27.4, 34.2], [20, 38.6], [13.6, 42.9], [12.3, 43.8], ADEN, [14.5, 57], BOMBAY], from: 6, to: 6.7},
  {path: [LISBON, [32.7, -17], [16.8, -25], [-8.05, -34.8]], from: 8.6, to: 9.4},
  {path: [MADRAS, [6.2, 94.8], PENANG, [3, 100.6], SINGAPORE], from: 6.9, to: 7.5},
  {path: [SINGAPORE, [9, 109.8], [16, 112], HONGKONG], from: 7.5, to: 8}, {path: [HONGKONG, [23.2, 117.6], [27, 121.6], SHANGHAI, NAGASAKI, [36, 131.5], [43.1, 131.9]], from: 8, to: 8.7},
  {path: [SINGAPORE, [-3, 107.4], BATAVIA], from: 7.5, to: 7.8}, {path: [BATAVIA, [-5.4, 110], [-7.2, 114.6], [-9.6, 117], [-11.2, 124], DARWIN], from: 7.8, to: 8.4},
  // 1902：从加拿大和澳大利亚两头一起往中间放，在海当中碰头
  {path: [[48.9, -125.2], [36, -140], [22, -149], [11, -155], [3.9, -159.3]], from: 9.1, to: 10.2, color: HOT, thick: 4.4}, {path: [[-27.95, 153.4], [-29, 167.95], [-24.5, 174.5], [-18.1, 178.8], [-10, -172], [-3.4, -165.5], [3.9, -159.3]], from: 9.1, to: 10.2, color: HOT, thick: 4.4},
  {path: [[-29, 167.95], [-34.9, 173.4]], from: 9.6, to: 9.9, color: HOT},
];
/** 线在太平洋上碰头的那一刻 */
const CLOSED = 10.2;
/** 每接通一处响一声，越接越高 */
const LINKED = [[1.7, 293.7, 0.5], [4.3, 370, 0.5], [6, 440, 0.3], [6.7, 440, 0.4], [7.5, 493.9, 0.35], [8, 587.3, 0.3], [8.4, 587.3, 0.4], [CLOSED, 440, 0.6]].map(([at, note, gain]) => ({at: at!, note: note!, gain: gain!}));
const LANDINGS: Spot[] = CABLES.flatMap(({path}) => [path[0]!, path[path.length - 1]!]);

/** 对着哪儿（经度可以接着往下减，绕过去不回头）、离多远、歪多少度、画面上方朝哪 */
const SHOTS: {t: number; lat: number; lon: number; away: number; tilt: number; heading: number; aside?: number}[] = [
  {t: 0, lat: 51.1, lon: 1.2, away: 15, tilt: 52, heading: 22, aside: 9}, {t: 2, lat: 51.1, lon: 0.9, away: 17.5, tilt: 50, heading: 16, aside: 9},
  {t: 3.6, lat: 47, lon: -24, away: 94, tilt: 42, heading: 4, aside: 10}, {t: 4.5, lat: 46, lon: -24, away: 106, tilt: 40, heading: 0, aside: 10},
  {t: 6.2, lat: 22, lon: 44, away: 106, tilt: 36, heading: 6, aside: 8}, {t: 8, lat: 9, lon: 104, away: 114, tilt: 34, heading: 4, aside: 8},
  {t: 9.4, lat: 4, lon: 172, away: 158, tilt: 26, heading: 0, aside: 9},
  {t: CLOSED - 0.1, lat: 4, lon: 196, away: 146, tilt: 20, heading: 0, aside: 10}, {t: CLOSED + 0.7, lat: 4, lon: 197, away: 145, tilt: 20, heading: 0, aside: 10},   // 线头碰上线头，停住看它亮，再退,
  {t: 12.6, lat: 20, lon: 290, away: 180, tilt: 14, heading: 8, aside: 7}, {t: LONG, lat: 30, lon: 342, away: 172, tilt: 16, heading: 10, aside: 11},
];

type Wire = Path & {now(t: number): number};
function createPath(timeline: Timeline): Wire {
  const now = (t: number) => (t * LONG) / timeline.total, along = (pick: (shot: typeof SHOTS[number]) => number) => curve(SHOTS.map(shot => shot.t), SHOTS.map(pick));
  const [lat, lon, away, tilt, heading, aside] = [along(s => s.lat), along(s => s.lon), along(s => Math.log(s.away)), along(s => s.tilt), along(s => s.heading), along(s => s.aside ?? 0)];
  const cameraAt = (real: number) => { const t = now(real); return {...overGlobe({lat: lat(t), lon: lon(t), away: Math.exp(away(t)), tilt: tilt(t), heading: heading(t), aside: aside(t)}), fov: 38, near: 1, far: 4000}; };
  // 太阳跟着镜头走，一直在画面左后方偏下一点：右边是夜。到结尾它绕到球的背后，只在边上露一线
  const west = curve([0, 3, 6.5, 10, 12.4, LONG], [-96, -104, -98, -92, -128, -150]);
  return {timeline, now, cameraAt, lightAt: real => ({...SPACE_LIGHT, sun: sunOver(14, lon(now(real)) + west(now(real)))})};
}

const air = {haze: 0, veil: 0, disc: 1, stars: 1.1};
export const world: World<Wire> = {
  pictures: GLOBE_PICTURES,
  story: {
    title: '线头接上线头', description: '1851 年第一根海底电报线只跨过一道海峡，五十一年以后，它绕了地球一圈。',
    beats: [{id: 'strait', seconds: 2.4, label: '一道海峡，一根线'}, {id: 'ocean', seconds: 2.4, label: '跨过大西洋'}, {id: 'east', seconds: 4.1, label: '一路往东，伸到澳大利亚'}, {id: 'ring', seconds: 2.4, label: '太平洋接通，绕了一圈'}, {id: 'today', seconds: 2.7, label: '岸上的灯亮起来'}],
    words: {y1: '1851', a1: '第一根海底电报线，从英国接到法国', y2: '1866', a2: '跨过大西洋', y3: '1872', a3: '一路接到澳大利亚', y4: '1902', a4: '太平洋接通，绕了地球一圈', last: '今天跨海的网，\n走的还是海底'}, narration: [],
    sound: {
      spaces: [{from: ['strait', 0], kind: 'field'}],
      layers: [{kind: 'sea', from: ['strait', 0], to: ['ocean', 0.35], gain: [0.5, 0.05]}, {kind: 'breeze', from: ['strait', 0], to: ['ocean', 0.3], gain: [0.25, 0.05]}],
      hits: [
        ...LINKED.map(({at, note, gain}) => ({kind: 'tine' as const, at: ['strait', 0, at] as const, gain, note})),
        {kind: 'whoosh', at: ['strait', 0, 2.7], gain: 0.4}, {kind: 'drum', at: ['strait', 0, CLOSED], gain: 0.22},
      ],
      sprinkles: [{kind: 'sparkle', from: ['ring', 0.75], to: ['today', 0.8], perSecond: 7, gain: 0.3}],
      pads: [{from: ['strait', 0], to: ['ocean', 0.2], notes: [73.4, 146.8], gain: 0.4}, {from: ['ocean', 0], to: ['east', 0.5], notes: [73.4, 146.8, 220], gain: 0.5}, {from: ['east', 0.3], to: ['ring', 0.45], notes: [98, 146.8, 246.9], gain: 0.6}, {from: ['ring', 0.4], to: ['today', 1], notes: [73.4, 146.8, 220, 293.7, 370], gain: 0.75}],
    },
  },
  air, createPath,
  look: cinema<Wire>({grade: {...studio, exposure: 1.15, bloomFrom: 1, bloom: 0.55, contrast: 1.06, vignette: 0.2, saturation: 1.05, shutter: 0.36, contact: 0, grain: 0.02}, air}),
  build(stage) {
    const {three, words} = stage, sky = createSky(three, stage.noise, stage.air);
    const OFFICES = spreading(globeSpots(stage, 1500), LANDINGS, {from: 8.2, to: 12.4, size: 3.4, color: [2.4, 1.3, 0.5]});
    const globe = createGlobe(stage, {lines: CABLES, dots: [...CABLES.flatMap(({path, from, to}) => [{at: path[0]!, when: from, size: from < 1 ? 12 : 7}, {at: path[path.length - 1]!, when: to, size: from < 1 ? 12 : 7}]), {at: [3.9, -159.3], when: CLOSED, size: 24, color: [3.8, 2.5, 1.3]}, ...OFFICES]});
    const page = createPage(three), white = hex('#ffffff'), pale = hex('#ffd9a6');
    const years = ([['y1', 'a1', 0.5, 2.5], ['y2', 'a2', 3, 4.8], ['y3', 'a3', 6.6, 8.7], ['y4', 'a4', 9.2, 11.4]] as const).map(([y, a, from, to]) => ({from, to,
      year: page.add(createText(three, {text: words[y] ?? '', size: 104, color: white, family: 'title', letters: true, spacing: 2}), 80, y === 'y1' ? 600 : 150), about: page.add(createText(three, {text: words[a] ?? '', size: 30, color: pale, weight: 500, spacing: 2}), 86, y === 'y1' ? 650 : 200)}));
    const last = page.add(createText(three, {text: words.last ?? '', size: 58, color: white, family: 'title', spacing: 3}), 80, 140);
    return {
      objects: [sky.mesh, ...globe.objects, page.group],
      update(path, real) {
        const t = path.now(real);
        globe.update(t, {city: ease(CLOSED + 0.6, 13.2, t), clouds: mix(0.55, 0.75, ease(1.5, 4, t)), glow: t < CLOSED ? 0 : 1.6 * Math.exp((CLOSED - t) * 2.4)});
        for (const {from, to, year, about} of years) { year.rise((t - from) / 0.7, (t - to) / 0.4); about.rise((t - from - 0.3) / 0.9, (t - to - 0.05) / 0.4); }
        last.rise((t - 11.9) / 1.2);
        page.follow(path.cameraAt(real));
      },
      dispose() { for (const part of [sky, globe, page]) part.dispose(); },
    };
  },
};
