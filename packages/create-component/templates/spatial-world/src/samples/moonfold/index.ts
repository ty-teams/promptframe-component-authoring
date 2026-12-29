/**
 * 一张纸折到月亮：亮堂堂的桌上一张白纸，对折，再对折。折到第七次折不动了，接下来假装还能折：纸摞一下一下翻倍，
 * 冲过屋顶、冲上云、冲到看得见地球的弧线，最后停在月亮边上。从头到尾一个镜头。
 *
 * 适合：翻倍、复利、传染、一粒米放满棋盘，开头小得没人在意，后面大得不像话的数。别用：匀着往上加的数，翻不了倍，冲起来没道理。
 *
 * 高度全是真的：一张纸 0.1 毫米，折 n 次厚 0.1 毫米 × 2 的 n 次方。
 *   7 次   1.28 厘米                          17 次  13.1 米，高过屋脊（9.4 米）
 *   25 次  3355 米，在云上                     30 次  107 公里，过了 100 公里那条太空的界线
 *   42 次  43.98 万公里。月亮平均离我们 38.44 万公里，所以第 42 次折到一半多（41.8）就碰着了，片子停在这一刻
 * 粗细是画出来的，为了看得清：真折下去，第七次以后只会越来越细。
 *
 * 几个亮点，都能单独拿走：
 *   真的对折            createPile：一叠有厚薄的纸绕着折线翻过去，折口是圆的，越厚翻得越硬
 *   从桌面到月亮        WIDE、TALL 两张机位表：镜头照“折到第几次”写，不照秒写，冲和停就都由 folds 一个数说了算；frameAt 让世界缩小来迎镜头
 *   低头看地球缩小      机位表里 32 到 41 那几行：冲得最久的一段一路低着头，到了才抬头，月亮已经在那儿
 *   怎么拉远都有纸边    PAGES：侧面的一条条纸边跟着远近自己换粗细，每拉远一倍正好并掉一半
 *   大块的空            每一站只有一根纸、一样东西垫底、一个数字，别往里添
 */
import type * as THREE from 'three';
import {createBillow, type Billow} from '../../stage/billow';
import {cinema, grades, mixGrade} from '../../stage/cinema';
import {press} from '../../stage/crease';
import {createGlobe, GLOBE, GLOBE_PICTURES, onGlobe} from '../../stage/globe';
import {add, clamp01, curve, curve3, ease, hex, mix, mix3, scale, type V3} from '../../stage/maths';
import {createPage} from '../../stage/page';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids} from '../../stage/solids';
import {createText} from '../../stage/text';
import {sunAt, type Timeline} from '../../stage/timeline';
import type {CameraPose, Moment, Path, Stage, World} from '../../stage/types';

// ------------------------------------------------------------ 数。全片都用米
const SHEET = 1e-4, MOON = 3.844e8, MOON_R = 1.7374e6, EARTH_R = 6.371e6;
const thick = (n: number) => SHEET * 2 ** n;
/** 折到第几次碰着月亮：41.8 */
const TOUCH = Math.log2(MOON / SHEET);

/** 一折：多长多宽的一叠，往哪边翻（右 0、远处 90、左 180、近处 270），第几秒开始，翻多久 */
type Turn = {long: number; wide: number; way: number; at: number; takes: number};
const TURNS: Turn[] = [
  {long: 0.297, wide: 0.21, way: 0, at: 0, takes: 0.85}, {long: 0.21, wide: 0.1485, way: 90, at: 1.3, takes: 0.8}, {long: 0.1485, wide: 0.105, way: 180, at: 2.5, takes: 0.7},
  {long: 0.105, wide: 0.0743, way: 270, at: 3.55, takes: 0.45}, {long: 0.0743, wide: 0.0525, way: 0, at: 4.1, takes: 0.42}, {long: 0.0525, wide: 0.0371, way: 90, at: 4.62, takes: 0.42},
  {long: 0.0371, wide: 0.0263, way: 180, at: 5.15, takes: 0.5}, {long: 0.0263, wide: 0.0186, way: 270, at: 5.95, takes: 0.9},
];
const toward = (way: number, far: number): V3 => [Math.cos((way * Math.PI) / 180) * far, 0, -Math.sin((way * Math.PI) / 180) * far];
/** 每折一次，中心就往翻过来的反方向挪四分之一。最后那一小块落在原点，纸塔从那儿长起来 */
const CENTRES = TURNS.reduce<V3[]>((list, turn) => [...list, add(list[list.length - 1]!, toward(turn.way, -turn.long / 4))], [[0, 0, 0]]);
const spotOf = (k: number) => add(CENTRES[k]!, scale(CENTRES[7]!, -1));

/** 四次冲：从第几次折到第几次，冲多少秒。剩下的时间停着 */
type Rush = {beat: string; a: number; b: number; for: number};
const RUSHES: Rush[] = [{beat: 'roof', a: 7, b: 17, for: 1.6}, {beat: 'cloud', a: 17, b: 25, for: 1.5}, {beat: 'arc', a: 25, b: 30, for: 1.4}, {beat: 'moon', a: 30, b: TOUCH, for: 2.9}];
/** 冲到 u 成时折了几次：一折一顿 */
const stepped = ({a, b}: Pick<Rush, 'a' | 'b'>, u: number) => { const x = mix(a, b, ease(0, 1, u)), whole = Math.floor(x + 1e-6); return Math.min(b, whole + ease(0, 0.75, x - whole)); };

/** 镜头。照折到第几次写：away 离纸顶多远（米），side 从哪边看、high 从多高看（度），aside、up 是纸顶偏右、偏上多少（按 away 算） */
type Stop = {n: number; away: number; side: number; high: number; aside: number; up: number; fov: number};
const WIDE: Stop[] = [
  {n: 0, away: 0.6, side: 6, high: 56, aside: 0.12, up: -0.02, fov: 36},
  {n: 1, away: 0.52, side: 8, high: 50, aside: 0.12, up: -0.02, fov: 36},
  {n: 3, away: 0.3, side: 14, high: 42, aside: 0.12, up: 0, fov: 36},
  {n: 7, away: 0.115, side: 26, high: 27, aside: 0.13, up: -0.03, fov: 36},
  {n: 10, away: 0.5, side: 28, high: 14, aside: 0.12, up: 0.06, fov: 40},
  {n: 17, away: 14, side: 30, high: -13, aside: 0.12, up: 0.12, fov: 38},
  {n: 25, away: 2600, side: 34, high: -2, aside: 0.12, up: 0.12, fov: 38},
  {n: 30, away: 2.5e5, side: 36, high: 15, aside: 0.13, up: 0.12, fov: 44},
  {n: 32, away: 6e5, side: 40, high: 44, aside: 0.15, up: 0.1, fov: 48},     // 从这儿起低头往下看，地球一路在脚下缩小
  {n: 34.5, away: 1.7e6, side: 44, high: 70, aside: 0.17, up: 0.1, fov: 52},
  {n: 38, away: 3.4e6, side: 40, high: 74, aside: 0.17, up: 0.1, fov: 52},
  {n: 41.62, away: 5.8e6, side: 32, high: 66, aside: 0.1, up: 0.1, fov: 48},  // 快到了才抬头，月亮已经在那儿
  {n: TOUCH, away: 6.2e6, side: 22, high: 3, aside: -0.15, up: 0.1, fov: 36},
];

/** 竖屏窄：纸放到中间、镜头退一点，别的不变 */
const TALL: Stop[] = WIDE.map((stop, i) => ({...stop, aside: [0, 0, 0, 0.01, 0.02, 0.03, 0.03, 0.03, 0.08, 0.14, 0.15, 0.1, -0.075][i]!, up: [0.02, 0.02, 0.02, 0.01, 0.06, 0.06, 0.05, 0.04, 0.06, 0.1, 0.1, 0.06, -0.07][i]!, away: stop.away * [1.65, 1.35, 1.3, 1.3, 1.2, 1.15, 1.15, 1.1, 1.2, 1.3, 1.3, 1.35, 1.45][i]!}));
/** 竖屏抬头那一下：塔先直着落下去，塔顶落到数字下面了才往左挪，不然白塔从白字上扫过去，字就没了 */
const LATE = 41.79;
const FRAMING = {landscape: {stops: WIDE, moon: [0.2, 0.05]}, portrait: {stops: TALL, moon: [0.035, 0]}} as const;   // moon：月亮在画面正中往右、往上多少，按 away 算

// ------------------------------------------------------------ 地球上哪儿：东海边上。上面、东边、南边各朝哪
const HERE = [22, 125] as const;
const UP = scale(onGlobe(...HERE), 1 / GLOBE), EAST: V3 = [Math.cos((HERE[1] * Math.PI) / 180), 0, -Math.sin((HERE[1] * Math.PI) / 180)];
const SOUTH: V3 = [EAST[1] * UP[2] - EAST[2] * UP[1], EAST[2] * UP[0] - EAST[0] * UP[2], EAST[0] * UP[1] - EAST[1] * UP[0]];
const onEarth = ([x, y, z]: V3): V3 => add(add(scale(EAST, x), scale(UP, y)), scale(SOUTH, z));
/** 这么高往上，脚下换成 createGlobe 那颗球 */
const ROUND = 27.4;

type FoldPath = Path & {foldsAt(t: number): number; wadAt(t: number): {k: number; q: number}; frameAt(t: number): {unit: number; look: V3; round: boolean}; weatherAt(t: number): Billow; /** 月亮的正中 */ moonAt: V3};
function createPath(timeline: Timeline): FoldPath {
  const {stops, moon} = FRAMING[timeline.story.frame === 'portrait' ? 'portrait' : 'landscape'];
  const {when} = timeline, start = when('fold', 0);
  const rush = RUSHES.map(({beat, a, b, for: takes}) => ({from: when(beat), to: when(beat, 0, takes), a, b}));
  /** 折到第几次。冲的时候一折一顿 */
  const foldsAt = (t: number) => {
    if (t < rush[0]!.from) return TURNS.slice(0, 7).reduce((n, {at, takes}) => n + clamp01(press(start + at, start + at + takes, t)), 0);
    const now = rush.filter(one => t >= one.from).pop()!;
    return stepped(now, (t - now.from) / (now.to - now.from));
  };
  const wadAt = (t: number) => {
    const k = Math.max(0, TURNS.filter(turn => t >= start + turn.at).length - 1), {at, takes} = TURNS[k]!, u = (t - start - at) / takes;
    return {k, q: k < 7 ? clamp01(press(0, 1, u)) : 0.13 * Math.sin(Math.PI * clamp01(u)) * (1 + 0.12 * Math.sin(u * 38))};   // 第八次：使劲，抖，弹回来
  };
  /** 镜头慢半拍：纸先窜出去，它再追上来，到站是滑进去停的。最后抬头找月亮，滑得更长 */
  const eased = (t: number) => { const slow = t < rush[3]!.from ? 0.15 : 0.36; let sum = 0, all = 0; for (let i = 0; i < 26; i += 1) { const w = Math.exp(-i / 5) * Math.min(1, (i + 1) / 4); sum += w * foldsAt(Math.max(0, t - (i * slow) / 5)); all += w; } return sum / all; };
  const at = stops.map(stop => stop.n), line = (pick: (stop: Stop) => number) => curve(at, stops.map(pick));
  const sideways = stops === TALL ? curve([...at.slice(0, -1), LATE, TOUCH], [...stops.slice(0, -1), ...stops.slice(-2)].map(stop => stop.aside)) : line(s => s.aside);
  const [away, side, high, aside, up, fov] = [line(s => Math.log(s.away)), line(s => s.side), line(s => s.high), sideways, line(s => s.up), line(s => s.fov)];
  const centre = curve3([0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7].map(spotOf));
  const poseAt = (t: number) => {
    const n = eased(t), far = Math.exp(away(n)), a = ((side(n) + 0.7 * (t - 10)) * Math.PI) / 180, h = (high(n) * Math.PI) / 180;
    const top = add(centre(Math.min(7, n)), [0, thick(n), 0]), look = add(top, scale([Math.cos(a) * -aside(n), -up(n), -Math.sin(a) * -aside(n)], far));
    return {n, far, look, eye: add(look, scale([Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h)], far))};
  };
  const frameAt = (t: number) => { const {n, far, look} = poseAt(t), round = n > ROUND; return {round, look, unit: round ? EARTH_R / GLOBE : far}; };
  const heights = [0, 17, 21, 25, 27.2, 29, 42];
  const colour = (list: V3[]) => curve3(heights, list);
  const sun = colour([[4.1, 3.5, 2.7], [4.1, 3.45, 2.65], [4.1, 3.5, 2.75], [4, 3.5, 2.8], [4, 3.6, 3.1], [3.9, 3.65, 3.3], [3.9, 3.65, 3.3]]);
  const zenith = colour([[0.9, 1.3, 1.95], [0.8, 1.25, 1.95], [0.55, 1, 1.8], [0.3, 0.68, 1.45], [0.04, 0.1, 0.3], [0.0006, 0.001, 0.002], [0.0004, 0.0006, 0.0012]]);
  const middle = colour([[1.7, 1.9, 2.1], [1.7, 1.95, 2.2], [1.4, 1.75, 2.1], [1.1, 1.55, 2.1], [0.15, 0.28, 0.55], [0.0008, 0.0014, 0.003], [0.0005, 0.0008, 0.0016]]);
  const horizon = colour([[2.7, 2.45, 2.1], [2.7, 2.5, 2.15], [2.5, 2.4, 2.2], [2.3, 2.35, 2.35], [0.5, 0.6, 0.8], [0.001, 0.0016, 0.003], [0.0006, 0.0009, 0.0018]]);
  const moonAt = () => {
    const last = stops[stops.length - 1]!, a = (last.side * Math.PI) / 180, [x, y] = moon, top = MOON - last.up * last.away;
    const [right, back] = [(x - last.aside) * last.away, 0.5 * last.away];
    return [Math.cos(a) * right - Math.sin(a) * back, top + y * last.away, -Math.sin(a) * right - Math.cos(a) * back] as V3;
  };
  return {
    timeline, foldsAt, moonAt: moonAt(), wadAt, frameAt, subjectAt: () => [0, 0, 0],
    cameraAt(t, seenFrom = t): CameraPose {
      const {eye, look, n, far} = poseAt(t), frame = frameAt(seenFrom), k = 1 / frame.unit;
      const put = (p: V3): V3 => frame.round ? onEarth(scale(add(p, [0, EARTH_R, 0]), k)) : scale(add(p, scale(frame.look, -1)), k);
      const near = far * k;
      return {eye: put(eye), look: put(look), up: frame.round ? UP : [0, 1, 0], fov: fov(n), near: 0.06 * near, far: 4000 * Math.max(1, near)};
    },
    lightAt(t) {
      const {n} = poseAt(t), way = sunAt(mix(27, 36, ease(7, 15, n)), -136), space = ease(27.4, 29.5, n);
      return {
        sun: n > ROUND ? onEarth(way) : way, sunColor: sun(n), zenith: zenith(n), mid: middle(n), horizon: horizon(n), glow: mix3([0.12, 0.08, 0.04], [0, 0, 0], space), fog: 0,
        shade: mix3([0.56, 0.72, 1.12], [0.12, 0.15, 0.23], space), air: {stars: 0.7 * ease(28, 33, n)},
      };
    },
    weatherAt(t) {
      const {n, far, look} = poseAt(t), k = 1 / far;
      if (n < 19 || n > ROUND) return {wind: [0, 0, 0]};
      return {wind: [-6 * k, 0, 3 * k], layer: {bottom: (900 - look[1]) * k, top: (2350 - look[1]) * k, puff: 520 * k, cover: 0.9 * ease(19, 21, n), patchy: 0.3, shift: [(500 - look[0]) * k, (900 - look[2]) * k]}};
    },
  };
}

/** 冲到几成时折到第 n 次 */
const landing = (rush: Rush, n: number) => { let [low, high] = [0, 1]; for (let i = 0; i < 24; i += 1) { const u = (low + high) / 2; if (stepped(rush, u) < n) low = u; else high = u; } return high; };

/** 每个大数字底下那行小字：折到第几次停、这时多高 */
const NOTES: [n: number, text: string][] = [[7, '1.28 厘米'], [17, '13 米'], [25, '3355 米'], [30, '107 公里'], [42, '44 万公里，\n比月亮还远']];

export const moonfold = (frame: 'landscape' | 'portrait'): World<FoldPath> => ({
  pictures: GLOBE_PICTURES, fonts: ['title.woff2'],
  story: {
    frame, title: '一张纸折到月亮', description: '桌上一张白纸，对折七次就折不动了。假装还能折下去，它冲过屋顶、冲上云，折到第四十二次，碰着了月亮。',
    beats: [
      {id: 'sheet', seconds: 0.9, label: '一张白纸'}, {id: 'fold', seconds: 7, label: '对折，一次停一拍；第七次以后折不动了'}, {id: 'roof', seconds: 3, label: '假装还能折，冲过屋顶'},
      {id: 'cloud', seconds: 2.9, label: '冲上云'}, {id: 'arc', seconds: 2.7, label: '看得见地球的弧线'}, {id: 'moon', seconds: 6.2, label: '低头看地球缩小，抬头停在月亮边上'},
    ],
    words: {}, narration: [],
    sound: {
      spaces: [{from: ['sheet', 0], kind: 'ear'}, {from: ['roof', 0, 0.8], kind: 'field'}],
      layers: [
        {kind: 'birds', from: ['sheet', 0], to: ['roof', 1], gain: [0.1, 0.16]},
        // 冲：风从低往高拔，纸在风里扑扇，到站就断
        ...RUSHES.flatMap(({beat, for: takes}, i) => {
          const from: Moment = [beat, 0], to: Moment = [beat, 0, takes + 0.4], loud = [0.85, 0.95, 0.8, 0.7][i]!;
          return [{kind: 'breeze' as const, from, to, gain: [0.05, loud] as [number, number], pitch: [[from, 0.75], [[beat, 0, takes], 2]] as [Moment, number][]}, {kind: 'flutter' as const, from, to, gain: [0.1, loud * [0.5, 0.36, 0.22, 0.16][i]!] as [number, number], pitch: [[from, 0.8], [[beat, 0, takes], 1.4]] as [Moment, number][]}];
        }),
        {kind: 'breeze', from: ['cloud', 0, 1.6], to: ['cloud', 1], gain: 0.1},
      ],
      hits: [
        // 折：纸翻过去沙的一声，手指顺着折痕捋一下。厚了就捋不动，只剩闷闷一压
        ...TURNS.slice(0, 7).flatMap(({at, takes}, k) => [{kind: 'paper' as const, at: ['fold', 0, at + takes * 0.12] as const, gain: [0.75, 0.7, 0.65, 0.55, 0.5, 0.5, 0.55][k]!}, k < 3 ? {kind: 'smooth' as const, at: ['fold', 0, at + takes * 0.78] as const, gain: 0.95 - k * 0.08} : {kind: 'fold' as const, at: ['fold', 0, at + takes * 0.6] as const, gain: 0.4 + (k - 3) * 0.06}]),
        // 第八次：使劲压，压不动，弹回来
        {kind: 'squeeze', at: ['fold', 0, TURNS[7]!.at + 0.06], gain: 0.6},
        // 假装折的每一下，纸哗地合上，越远越小
        ...RUSHES.flatMap((rush, i) => Array.from({length: Math.floor(rush.b) - rush.a}, (_, k) => ({kind: 'paper' as const, at: [rush.beat, 0, landing(rush, rush.a + k + 0.5) * rush.for] as const, gain: [0.45, 0.32, 0.2, 0.1][i]!}))),
      ],
      sprinkles: [], pads: [],
    },
  },
  air: {haze: 0, veil: 0, disc: 0, stars: 0},
  createPath,
  look: cinema<FoldPath>({
    grade: (t, path) => mixGrade({...grades.day, vignette: 0.06, shutter: 0.4}, {...grades.day, exposure: 0.7, contrast: 1.02, vignette: 0.04, shutter: 0.4}, ease(26, 29, path.foldsAt(t))),
    extras: stage => ({volume: createBillow<FoldPath>(stage, (path, t) => path.weatherAt(t))}),
  }),
  build(stage) {
    const {three} = stage, sky = createSky(three, stage.noise, stage.air), globe = createGlobe(stage), here = new three.Group(), scene = createYard(stage);
    const pile = createPile(stage);
    const moon = createMoon(stage), deck = createDeck(stage);
    here.add(pile.mesh, moon.mesh, deck.mesh, ...scene.meshes);
    const shadow = createShadow(stage, [pile, ...scene.casters], {center: [0, 0, 0], reach: 1.5, size: 3072, soft: 0.05});
    shadow.cover(pile, ...scene.covered);
    const page = createPage(three), upright = page.height > page.width, [left, line] = upright ? [64, 236] : [84, 236];
    const [ink, chalk] = [hex('#27303c'), hex('#fff9ee')];
    const say = (text: string, size: number, y: number) => [ink, chalk].map(color => page.add(createText(three, {text, size, family: 'title', color}), left, y));
    const numbers = Array.from({length: 43}, (_, n) => say(String(n), upright ? 150 : 138, line)), notes = NOTES.map(([n, text]) => ({n, faces: say(text, upright ? 30 : 29, line + (upright ? 62 : 54))}));
    const basis = new three.Matrix4().makeBasis(new three.Vector3(...EAST), new three.Vector3(...UP), new three.Vector3(...SOUTH));
    return {
      objects: [shadow.mesh, sky.mesh, ...globe.objects, here, page.group],
      update(path, t) {
        const n = path.foldsAt(t), {round, unit, look} = path.frameAt(t), pretend = t >= path.timeline.when('roof', 0);
        here.scale.setScalar(1 / unit);
        if (round) { here.quaternion.setFromRotationMatrix(basis); here.position.set(...scale(UP, GLOBE)); } else { here.quaternion.identity(); here.position.set(...scale(look, -1 / unit)); }
        for (const part of globe.objects) part.visible = round;
        for (const mesh of scene.meshes) mesh.visible = !round;
        if (round) globe.update(t, {city: 0, clouds: 0.95});
        const {k, q} = path.wadAt(t), pose = path.cameraAt(t), broad = Math.hypot(...add(pose.eye, scale(pose.look, -1))) * unit;
        if (pretend) { const x = Math.min(1, n - 7), u = ease(0, 1, x); pile.shape({long: mix(0.0263, 0.14 * broad, u), wide: mix(0.0186, 0.1 * broad, u), way: 270, high: thick(n), q: 0, soft: 0, round: 1 - u, at: [0, 0, 0]}); }
        else pile.shape({...TURNS[k]!, high: thick(k), q, soft: [1, 0.8, 0.6, 0.45, 0.35, 0.28, 0.22, 0.6][k]!, round: k ? 1 : 0, at: spotOf(k)});
        pile.mesh.material.transparent = round; pile.mesh.renderOrder = round ? 3 : 0; pile.mist.value = round ? Math.min(26000, 0.24 * thick(n)) : 0;   // 半透明的塔根要排在云和大气后面画
        moon.mesh.visible = round; moon.place(0, path.moonAt, [MOON_R, MOON_R, MOON_R]); moon.commit(); deck.mesh.visible = round && n < 37; deck.uniforms.uGone!.value = ease(31, 35, n); deck.uniforms.uFull!.value = 1 - ease(27.6, 29.6, n); (deck.uniforms.uPost!.value as THREE.Vector2).set(thick(n) / Math.tan(0.5), 0.085 * broad);
        shadow.refresh([0, 0, 0]);
        page.follow(pose);
        const seen = Math.round(n), dark = path.lightAt!(t).zenith[2] < 0.75 ? 1 : 0;
        numbers.forEach((pair, i) => pair.forEach((face, side) => face.show(i > 0 && i === seen && side === dark ? 1 : 0)));
        notes.forEach(note => note.faces.forEach((face, side) => face.show(note.n === seen && Math.abs(path.foldsAt(t - 0.25) - n) < 0.02 && side === dark ? 0.8 : 0)));
      },
      dispose() { for (const part of [sky, globe, scene, pile, deck, moon, shadow, page]) part.dispose(); },
    };
  },
});
export const world = moonfold('landscape');

/** 侧面的纸边。真的一条 0.1 毫米，远了看不见，就两条并一条、四条并一条，总让一条占五个像素上下。at 是高度的几成，high 是总高 */
const PAGES = /* glsl */ `
  float edges(float at, float high, float k){ float x = at*high/exp2(k)*1e4; vec4 g = texture2D(uNoise, vec2(floor(x)*.137 + k*.31, .5)); float f = fract(x), w = fwidth(x);
    return (.95 + .16*(g.r - .5))*(1. - .36*smoothstep(.6 - w, .8, f)*smoothstep(1. + w, .9, f)); }
  float pages(float at, float high){ float k = max(log2(max(fwidth(at)*high*1e4*4.8, 1e-6)), 0.); return mix(edges(at, high, floor(k)), edges(at, high, floor(k) + 1.), smoothstep(.2, .8, fract(k))); }`;

type Pile = {long: number; wide: number; way: number; high: number; /** 翻过去几成 */ q: number; /** 翻的时候弓得多松 */ soft: number; /** 上一折留下的圆口还剩几成 */ round: number; at: V3};
/** 一叠纸，正在对折也行。横着切开看：左半截平放，中间绕着折线弯过去，右半截翻上来盖住左边 */
function createPile(stage: Stage) {
  const {three} = stage, FLAT = 8, BEND = 20, FAR = 18, COLS = FLAT + BEND + FAR, ACROSS = 12, DEEP = 16, spots: number[] = [], deep: number[] = [], faces: number[] = [];
  /** 六个面各铺一张网，棱才是硬的 */
  const patches: {rows: number; columns: number; from: number}[] = [];
  const patch = (columns: number, rows: number, flip: boolean) => {
    const from = spots.length / 3; patches.push({rows, columns, from});
    for (let i = 0; i < (columns + 1) * (rows + 1); i += 1) { spots.push(0, 0, 0); deep.push(-1); }
    for (let i = 0; i < columns; i += 1) for (let j = 0; j < rows; j += 1) { const a = from + i * (rows + 1) + j, b = a + rows + 1; faces.push(...(flip ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1])); }
  };
  patch(COLS, ACROSS, true); patch(COLS, ACROSS, false); patch(COLS, DEEP, false); patch(COLS, DEEP, true); patch(ACROSS, DEEP, true); patch(ACROSS, DEEP, false);
  const geometry = new three.BufferGeometry(), where = new three.Float32BufferAttribute(spots, 3), depth = new three.Float32BufferAttribute(deep, 1), tall = {value: 1}, mist = {value: 0};
  geometry.setAttribute('position', where); geometry.setAttribute('aDepth', depth); geometry.setIndex(faces);
  const solids = createSolids(stage, {
    geometry, color: hex('#f4f0e8'), roughness: 1, gloss: 0, thin: true, uniforms: {uTall: tall, uMist: mist}, declare: `uniform float uTall; uniform float uMist; ${PAGES}`, door: true,
    surface: `if (vDepth > -.5) albedo *= pages(1. - vDepth, uTall); else albedo *= .98 + .04*ownNoise(9.).b;
      door = 0.; if (uMist > 0.) {   // 塔根没进云里：越往下越看不见，边上一团一团的
        vec2 at = vec2((vHome.x + vHome.z)/uMist, vHome.y/uMist); float puffy = texture2D(uNoise, at*vec2(.09, .07)).g*.7 + texture2D(uNoise, at*vec2(.31, .27)).b*.3;
        door = 1. - smoothstep(-.5, .5, at.y - .62 - 2.6*(puffy - .4)); if (door > .985) discard; }`,
  });
  const shape = ({long, wide, way, high: t, q, soft, round, at}: Pile) => {
    const theta = Math.PI * q, radius = 0.00006 + 0.3 * soft * long * Math.cos((Math.PI * q) / 2) ** 2, half = (radius * theta) / 2, lag = ((0.9 * Math.sin(Math.PI * q)) / long) * (soft > 0.5 ? 1 : 0.2);
    /** 横坐标 s、离上面多深 d 的那一点翻到哪 */
    const bent = (s: number, d: number): [number, number] => {
      const x = s + half; if (x <= 0 || theta < 1e-4) return [s, t - d];
      const turn = Math.min(x / radius, theta), rest = x - radius * turn, tip = turn - lag * rest, middle = turn - (lag * rest) / 2;
      return [-half + radius * Math.sin(turn) + rest * Math.cos(middle) + d * Math.sin(tip), t + radius * (1 - Math.cos(turn)) + rest * Math.sin(middle) - d * Math.cos(tip)];
    };
    const columns = Array.from({length: COLS + 1}, (_, i) => i <= FLAT ? mix(-long / 2, -half, i / FLAT) : i <= FLAT + BEND ? mix(-half, half, (i - FLAT) / BEND) : mix(half, long / 2, (i - FLAT - BEND) / FAR));
    /** d、z 都是 0 到 1。薄的时候四角翘起来一点，桌上才有一线影子 */
    const set = (i: number, s: number, d: number, z: number, edge: number) => {
      const v = z - 0.5, bulge = z > 0.999 ? round * t * Math.sqrt(Math.max(0, d * (1 - d))) : 0, [x, y] = bent(s, d * t);
      where.setXYZ(i, x, y + 0.035 * wide * ease(0.0008, 0.0001, t) * (Math.abs(s / long) * 1.3 + Math.abs(v)) ** 4, v * wide + bulge);
      depth.setX(i, edge);
    };
    patches.forEach(({rows, columns: many, from}, k) => { for (let i = 0; i <= many; i += 1) for (let j = 0; j <= rows; j += 1) {
      const spot = from + i * (rows + 1) + j, v = j / rows;
      if (k < 2) set(spot, columns[i]!, k, v, -1); else if (k < 4) set(spot, columns[i]!, v, k === 2 ? 1 : 0, v); else set(spot, k === 4 ? -long / 2 : long / 2, v, i / many, v);
    } });
    where.needsUpdate = depth.needsUpdate = true;
    geometry.computeVertexNormals();
    tall.value = t;
    solids.place(0, add(at, [0, 0.0002, 0]), [1, 1, 1], [0, (way * Math.PI) / 180, 0]);
    solids.commit();
  };
  return {...solids, shape, mist};
}

/** 院子：一张大桌、一座白墙红瓦的屋子、往外一直铺到天边的田。屋脊高 9.4 米 */
function createYard(stage: Stage) {
  const {three} = stage, DOWN = -0.76;
  const table = createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), color: hex('#d3c4ab'), roughness: 0.7, gloss: 0.5, surface: `{
    vec4 g = noiseOn(vHome*vec3(.7, 4., 9.), nHome), h = noiseOn(vHome*vec3(3., 14., 40.), nHome); float plank = abs(fract(vHome.z/.36 + .22) - .5);
    albedo *= .93 + .1*g.g + .05*h.b; albedo *= 1. - .3*smoothstep(.4965, .4995, plank); }`});
  table.place(0, [0.1, -0.02, 0.1], [3.2, 0.04, 2.2]);
  // 屋：屋脊横着，正对屋顶那一站的镜头
  const H = 9.4 - DOWN, W = 10, L = 46, TURN = (30 * Math.PI) / 180, HOUSE: V3 = [-Math.sin(TURN) * 9.5, DOWN, -Math.cos(TURN) * 9.5];
  const outline = new three.Shape([[-0.5, 0], [0.5, 0], [0.5, 0.64], [0, 0.985], [-0.5, 0.64]].map(([x, y]) => new three.Vector2(x, y)));
  const walls = createSolids(stage, {geometry: new three.ExtrudeGeometry(outline, {depth: 1, bevelEnabled: false}).translate(0, 0, -0.5).rotateY(Math.PI / 2), color: hex('#efe6d6'), roughness: 1, gloss: 0, surface: '{ vec4 g = homeNoise(.35), h = homeNoise(2.1); albedo *= .9 + .14*g.g + .06*h.b; }'});
  walls.place(0, HOUSE, [L, H, W], [0, TURN, 0]);
  // 瓦：两面坡，一垄一垄的弧
  const ROWS = 150, LAYERS = 17, rise = Math.atan2(0.345 * H, 0.5 * W), long = Math.hypot(0.345 * H, 0.5 * W) + 0.5, tiles = new three.PlaneGeometry(1, 1, ROWS * 6, LAYERS * 5).rotateX(-Math.PI / 2), spot = tiles.getAttribute('position');
  for (let i = 0; i < spot.count; i += 1) { const row = (spot.getX(i) + 0.5) * ROWS, down = (spot.getZ(i) + 0.5) * LAYERS; spot.setY(i, 0.09 * Math.abs(Math.sin(row * Math.PI)) + 0.06 * (((down % 1) + 1) % 1)); }
  tiles.computeVertexNormals();
  const roof = createSolids(stage, {geometry: tiles, count: 2, color: hex('#c98266'), roughness: 0.95, gloss: 0.2, thin: true, surface: `{ vec2 id = floor(vec2(vLocal.x + .5, vLocal.z + .5)*vec2(${ROWS}., ${LAYERS}.)); vec3 r = dice(id + floor(vPick.xy*9.)); vec4 g = homeNoise(.23); albedo *= .92 + .12*r.x + .22*(g.g - .5); }`});
  const ridge = createSolids(stage, {geometry: new three.CylinderGeometry(1, 1, 1, 20).rotateZ(Math.PI / 2), color: hex('#c27a60'), roughness: 0.95, gloss: 0.2, surface: 'albedo *= .85 + .3*homeNoise(.5).g; albedo *= 1. - .5*stripe(vLocal.x*92., .05);'});
  ridge.place(0, [HOUSE[0], 9.42, HOUSE[2]], [L + 0.8, 0.17, 0.17], [0, TURN, 0]);
  const spin = new three.Quaternion(), tip = new three.Euler();
  for (const side of [0, 1]) { const way = TURN + side * Math.PI, out = (long / 2) * Math.cos(rise); tip.setFromQuaternion(spin.setFromEuler(new three.Euler(rise, way, 0, 'YXZ'))); roof.place(side, [HOUSE[0] + Math.sin(way) * out, 9.4 - (long / 2) * Math.sin(rise), HOUSE[2] + Math.cos(way) * out], [L + 0.8, 1, long], [tip.x, tip.y, tip.z]); }
  // 地：越远格子越大，一直铺到两百公里外
  const [RINGS, SPOKES] = [90, 96], floor: number[] = [], index: number[] = [];
  for (let i = 0; i <= RINGS; i += 1) { const r = i ? 1.5 * 2e5 ** ((i - 1) / (RINGS - 1)) : 0; for (let k = 0; k <= SPOKES; k += 1) { const a = (k / SPOKES) * Math.PI * 2; floor.push(Math.cos(a) * r, DOWN - (r * r) / (2 * EARTH_R), -Math.sin(a) * r); if (i < RINGS && k < SPOKES) { const p = i * (SPOKES + 1) + k, q = p + SPOKES + 1; index.push(p, q, p + 1, p + 1, q, q + 1); } } }
  const land = new three.BufferGeometry(); land.setAttribute('position', new three.Float32BufferAttribute(floor, 3)); land.setIndex(index); land.computeVertexNormals();
  const ground = createSolids(stage, {geometry: land, color: hex('#d8ccb4'), roughness: 1, gloss: 0, surface: `{
    vec2 p = vHome.xz; float r = length(p); vec4 far = noiseOn(vHome/5200., vec3(0., 1., 0.)), mid = noiseOn(vHome/700., vec3(0., 1., 0.)), near = noiseOn(vHome*.3, vec3(0., 1., 0.));
    vec2 q = p + (mid.rg - .5)*120., cell = q/vec2(170., 95.); vec3 d = dice(floor(cell)); vec2 e = abs(fract(cell) - .5);
    float clear = fadeDetail(cell*3.); d = mix(vec3(.5, .4, .5), d, clear); vec3 field = mix(vec3(.16, .22, .07), vec3(.42, .36, .16), d.x); field = mix(field, vec3(.09, .16, .05), step(.72, d.y)); field = mix(field, vec3(.05, .1, .035), smoothstep(.56, .66, far.g*.6 + mid.b*.4));
    field *= 1. - .45*smoothstep(.485, .495, max(e.x, e.y))*fadeDetail(cell*8.);
    field = mix(field, vec3(.5, .62, .72), .75*(1. - exp(-r/14000.)));
    albedo = mix(albedo*(.9 + .2*near.g), field, smoothstep(26., 34., r)); }`});
  return {meshes: [table.mesh, walls.mesh, roof.mesh, ridge.mesh, ground.mesh], casters: [table, walls, roof, ridge], covered: [table, walls, roof, ridge, ground], dispose() { for (const part of [table, walls, roof, ridge, ground]) part.dispose(); }};
}

/** 从太空往下看的云海：大片的云带着旋，细看是一粒一粒的积云，缝里是深蓝的海。createGlobe 的云贴得这么近会糊，这一层盖在它上面，离远了再散掉 */
function createDeck(stage: Stage) {
  const [RINGS, SPOKES, TALL] = [150, 200, 2300], spots: number[] = [], index: number[] = [];
  for (let i = 0; i <= RINGS; i += 1) { const bend = i ? (200 / EARTH_R) * (4.5e6 / 200) ** ((i - 1) / (RINGS - 1)) : 0; for (let k = 0; k <= SPOKES; k += 1) { const a = (k / SPOKES) * Math.PI * 2, r = EARTH_R + TALL; spots.push(Math.cos(a) * Math.sin(bend) * r, TALL - 2 * Math.sin(bend / 2) ** 2 * r, -Math.sin(a) * Math.sin(bend) * r); if (i < RINGS && k < SPOKES) { const p = i * (SPOKES + 1) + k, q = p + SPOKES + 1; index.push(p, q, p + 1, p + 1, q, q + 1); } } }
  const geometry = new stage.three.BufferGeometry(); geometry.setAttribute('position', new stage.three.Float32BufferAttribute(spots, 3)); geometry.setIndex(index); geometry.computeVertexNormals();
  const deck = createSolids(stage, {geometry, color: hex('#ffffff'), roughness: 1, gloss: 0, uniforms: {uGone: {value: 0}, uFull: {value: 0}, uPost: {value: new stage.three.Vector2()}}, declare: /* glsl */ `uniform float uGone; uniform float uFull; uniform vec2 uPost;
    vec4 tile(vec2 p){ return texture2D(uNoise, p); }
    float puff(float x){ return 1. - abs(2.*x - 1.); }   // 噪声对折一下，鼓的地方圆、缝窄，像一粒一粒的积云
    /** 云有多厚，0 以下是晴空。先把坐标搅弯，云才成条、打旋；越细的一层只长在有云的地方 */
    float pile(vec2 p, float foot){
      vec2 far = p + 2.4e5*sin(p.yx/vec2(4.3e5, 5.6e5) + vec2(1.1, 2.6)) + 9e4*sin((p.yx + p*.6)/vec2(1.7e5, -2.1e5) + vec2(.4, 3.));
      float big = textureLod(uNoise, far/1.7e6 + vec2(.21, .63), 2.5).g*.55 + textureLod(uNoise, far.yx/6.1e5 + .4, 2.5).r*.45, some = (big - .43)*3.6 + (textureLod(uNoise, far/2.7e5, 1.5).g - .5)*1.1;
      vec4 a = tile(far/2.1e5 + .17), b = tile(p.yx/7.9e4 + .2), c = tile(p/2.9e4);
      vec3 show = smoothstep(vec3(.012), vec3(.003), foot/vec3(2.1e5, 7.9e4, 2.9e4));
      some += 1.7*exp(-dot(p, p)/5e9) + 1.8*uFull;   // 塔根那一带云厚；刚从云海里出来时脚下全是云，升高了才露出缝
      return some + (puff(a.g) - .55)*.55*show.x + (puff(b.g) - .55)*.5*show.y + (puff(c.g) - .55)*.36*show.z; }`,
    surface: /* glsl */ `{
      vec2 p = vHome.xz, away = vec2(.69, -.72); float foot = max(length(dFdx(p)), length(dFdy(p))), high = pile(p, foot), step_ = 4200.;
      float lit = high - pile(p - away*step_, foot), over = smoothstep(.1, .9, pile(p - away*9000., foot)), cloud = smoothstep(-.12, .75, high);
      if (uGone > cloud*.98 + .01) discard;
      vec3 sea = mix(vec3(.004, .018, .045), vec3(.007, .034, .07), tile(p/4e5).r)*(1. - .5*over);
      vec3 white = mix(vec3(.34, .42, .56), vec3(.86, .85, .83), smoothstep(-.42, .3, lit))*(.8 + .2*smoothstep(.0, 1.3, high))*mix(vec3(1.), vec3(.25, .245, .26), uFull);
      albedo = mix(sea, white, cloud);
      float along = dot(p, away), side = abs(p.x*away.y - p.y*away.x);   // 纸塔的影子，长长一条
      albedo *= 1. - .66*smoothstep(1e4, 7e4, along)*smoothstep(uPost.x, uPost.x*.94, along)*smoothstep(uPost.y + 900. + along*.012, uPost.y - along*.012, side); }`});
  return deck;
}

/** 月亮：大片的暗海，大大小小的坑。坑照真的形状算坡度，斜着的光一打，边上就立起来 */
function createMoon(stage: Stage) {
  const moon = createSolids(stage, {
    geometry: new stage.three.SphereGeometry(1, 192, 128), color: hex('#e9e4da'), roughness: 1, gloss: 0,
    declare: /* glsl */ `
      vec3 pit3(vec3 p){ p = fract(p*vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx)*p.zyx); }
      /** 一层坑：xyz 是坡度，w 是坑底该暗多少 */
      vec4 pits(vec3 p, float f, float many){ vec3 q = p*f, id = floor(q - .5); vec4 sum = vec4(0.);
        for (int i = 0; i < 8; i++) { vec3 c = id + vec3(i&1, (i>>1)&1, (i>>2)&1), r = pit3(c + f), at = c + .5 + (r - .5)*.5; if (r.x*r.y > many) continue;
          float size = .12 + .16*r.z; vec3 to = q - at; float d = length(to)/size; if (d > 1.7) continue;
          float slope = d < 1. ? 1.5*d*smoothstep(1.02, .8, d) : -1.3*(d - 1.)*exp(-(d - 1.)*(d - 1.)*9.)*3.; if (d < .5) slope *= smoothstep(.15, .5, d);
          sum += vec4(to/max(length(to), 1e-4)*slope, .5*smoothstep(1., .6, d)); }
        return sum; }`,
    surface: /* glsl */ `{
      vec3 p = vLocal, m = normalize(vLocal); vec4 a = noiseOn(p*.42 + .13, m), b = noiseOn(p*1.7, m), c = noiseOn(p*6., m);
      float sea = smoothstep(.47, .6, a.g*.6 + a.r*.25 + b.g*.2);
      albedo *= mix(1., .56, sea)*(.86 + .2*b.b + .16*c.g);
      vec3 up = vec3(0.); float low = 0.; float f = 3.1;
      for (int i = 0; i < 6; i++) { vec4 one = pits(p, f, mix(i < 2 ? .16 : .5, .1, sea)); up += one.xyz*(.36 - .03*float(i)); low += one.w; f *= 1.9; }
      albedo *= 1. - .12*min(low, 1.5);
      n = leaned(n, vLocal*vSize.x, up + (c.rgb - .5)*.12);
    }`,
  });
  return moon;
}
