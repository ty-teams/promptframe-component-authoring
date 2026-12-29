/**
 * 一年一格，卷成年轮：墙上一张逐年表，一百八十格一样大；图钉一松，每一格照那一年的数长大，纸自己卷成一圈一圈；
 * 红铅笔沿着 1990 年划一道，外面两圈占了一半还多；最后走进还空着的那一格，白纸成了晨雾。
 *
 * 适合：“越来越快”“大半发生在最近”。产量、人口、论文、照片都行，只要逐年有数、来源靠得住。
 * 别用：只有五六个数，几根柱子更清楚；忽大忽小的数，格子会挤成一团。
 *
 * 几个亮点，都能单独拿走：
 *   面积就是数       cells.ts 的 size。整张纸都留在画面里，外圈占多少一眼看得出；裁掉一角，这句话就不老实了
 *   先教人看，再变    开头三秒每格一样大，别省。人先记住一格就是一年，后面长大才有分量
 *   图钉先掉，纸才卷   先有因，后有果，纸像是自己憋不住了。卷完再拿一颗钉住圆心，正好盖住纸卷不到的那个小洞
 *   红铅笔跟着纸弯    PENCIL 画在纸上，不是盖在画面上；线走到哪一年，外圈就红到哪一年
 *   圆心要干净       crumple 和 tear 都写 0：最早那些年小得认不出字，就只留细格子；走到跟前，线也还是一根整线
 *   卷成几圈         一列转多少度，看行数的平方乘格子的高宽比。想多卷一点就把格子改窄、行加多，先拍一张长完的看看
 *   走进空格子       那一格摆正（tilt 0），镜头走到跟前停下来念完那句，再从格子里穿出去：幕表里一行 through。中间多写一站，那一格才一直在画面里；直着推，它会先跑出画面
 *                   后一幕开头几乎全白，和白纸接得上，见 morning.ts。那一格是还没过完、数还没出来的 2026 年，只说它空着，不预测
 *
 * “占了一半还多”说的是什么：1850 到 2025 年，烧煤、油、气和烧水泥一共排出的二氧化碳，1990 年往后的占一半还多。毁林开荒排的不在里面。数和来源在 tons.ts
 */
import {createCells, layCells} from '../../stage/cells';
import {grades} from '../../stage/cinema';
import {add, clamp01, ease, hex, softEase, type V3} from '../../stage/maths';
import {createPage} from '../../stage/page';
import {createFilm, type Scene} from '../../stage/scenes';
import {createShadow, createSolids} from '../../stage/solids';
import {lacquer} from '../../stage/surfaces';
import {createText} from '../../stage/text';
import {createRig, follow} from '../../stage/timeline';
import type {CameraKey, Path} from '../../stage/types';
import {DOOR, morning} from './morning';
import {TONS} from './tons';

// ------------------------------------------------------------ 可以调的
/** 头一格是哪年，从哪年起划线。划线那年正好是一列的开头，长完就是整整一圈 */
const FIRST = 1850, SINCE = 1990, COLUMNS = 9, ROWS = 20;
type Frame = 'landscape' | 'portrait';
/** 纸挂在哪：横屏在右边，左边放字；竖屏在下边，上边放字 */
const AT: Record<Frame, V3> = {landscape: [4.3, 0, 0], portrait: [0, -2.1, 0]};
/** 开头贴着头几年看，退到看得见整张；长大以后竖屏再退一点；最后走到空着的那一格跟前。远近差好几倍，createRig 里写了 times，按倍数走才匀 */
const CAMERA: Record<Frame, CameraKey[]> = {landscape: [
  {beat: 'flat', at: 0, eye: [1.5, 2.1, 5.4], look: [3.5, 2.85, 0], fov: 26, hold: 0.3},
  {beat: 'flat', at: 0.75, eye: [-2.4, -1.3, 22.8], look: [0.2, 0, 0], fov: 26},
  {beat: 'point', at: 0.15, eye: [-0.9, -0.5, 23.2], look: [0, 0, 0], fov: 26, hold: 2.7},
  {beat: 'open', at: 0.24, eye: [6.9, -0.43, 6.7], look: [7.17, -0.09, 0.18], fov: 26},
  {beat: 'open', at: 0.44, eye: [8.1, -0.35, 4], look: [8.25, -0.1, 0.2], fov: 26, hold: 1.5},
], portrait: [
  {beat: 'flat', at: 0, eye: [-2.2, -0.2, 7], look: [-0.7, 0.7, 0], fov: 26, hold: 0.3},
  {beat: 'flat', at: 0.75, eye: [-1.9, -1.4, 29], look: [0, 0, 0], fov: 26},
  {beat: 'point', at: 0.1, eye: [-0.8, -0.6, 42], look: [0, 0, 0], fov: 26, hold: 2.9},
  {beat: 'open', at: 0.26, eye: [3.2, -2.25, 9], look: [3.44, -1.9, 0.17], fov: 26},
  {beat: 'open', at: 0.46, eye: [3.85, -2.45, 4.7], look: [4, -2.2, 0.2], fov: 26, hold: 1.5},
]};
const WORDS = {flat: '一年一格，\n每格一样大', grow: '那年排得越多，\n这格越大', point: '1990 年往后，\n占了一半还多', open: '下一格，\n还空着', from: '1850 到 2025 年，烧煤、油、气和水泥\n数据：全球碳项目，Our World in Data'};

/** 红铅笔：沿着 1990 年那条边从头划到尾，手有一点抖。划到哪一年，外面两圈有数的格子就淡淡红到哪一年 */
const PENCIL = /* glsl */ `
  float wide_ = abs(p.x - ${((SINCE - FIRST) / ROWS).toFixed(1)} - .035*sin(p.y*1.9) - .015*sin(p.y*6.3)), come = uPencil - p.y, drawn = smoothstep(.05 + px.x, .05 - px.x, wide_)*smoothstep(0., .1, come);
  red = max(red, drawn); ink *= 1. - drawn;   // 印的黑线让红铅笔盖住
  if (id.x >= ${(SINCE - FIRST) / ROWS} && id.x*${ROWS} + id.y < ${TONS.length}) red = max(red, .26*smoothstep(0., 1.5, come));`;

type ChartPath = Omit<Path, 'timeline'> & {/** 长了几成 */ growAt(t: number): number; /** 铅笔划过几行 */ pencilAt(t: number): number; /** 走进去几成 */ outAt(t: number): number};
/** 穿过空格子连走带换几秒，换之前占一多半 */
const TAKES = 2.6;

const chartOf = (frame: Frame) => {
  const at = AT[frame], tall = frame === 'portrait';
  const chart = layCells({
    columns: COLUMNS, rows: ROWS, cell: [0.39, 0.4], margin: [0.35, 0.15], at, size: i => TONS[Math.min(i, TONS.length - 1)]! / TONS[0]!,
    hero: {cell: TONS.length, at: [4, -0.1], high: 1.25},
  });
  const scene: Scene<ChartPath> = {
    beats: [{id: 'flat', seconds: 3.4, label: '每年一格，一样大'}, {id: 'grow', seconds: 4.8, label: '图钉掉了，格子照数长大，卷成年轮'}, {id: 'point', seconds: 3.4, label: '红铅笔划出 1990 年'}, {id: 'open', seconds: 5.5, label: '走到空着的那一格跟前，再穿过去'}],
    words: WORDS,
    createPath(timeline) {
      const {when} = timeline, [grow, point, end] = [when('grow'), when('point'), when('open', 1)];
      return {
        cameraAt: follow(timeline, createRig(timeline, CAMERA[frame], {times: true}), () => [0, 0, 0]),
        // 四面都亮的屋子，太阳从左上斜进来，窗外有棵树。纸要白、字要清楚，所以影子浅
        lightAt: t => ({sun: [-0.66, 0.5, 0.56], sunColor: [0.84, 0.815, 0.77], shade: [0.41, 0.41, 0.42], bounce: [0.28, 0.27, 0.27], zenith: [0.4, 0.4, 0.4], horizon: [0, 0, 0], glow: [0, 0, 0], fog: 0, gobo: {by: 'leaves', size: 1.7, much: 0.26, soft: 0.55, at: [0.12 * Math.sin(t * 0.4), 0.05 * t]}}),
        growAt: t => softEase(grow - 0.1, grow + 4.6, t) ** 1.5 * (1 + 0.01 * Math.sin((t - point) * 0.8) * ease(0, 1, t - point)),
        pencilAt: t => 21.3 * softEase(point + 0.1, point + 1.9, t) - 0.3, outAt: t => ease(end - TAKES * 0.55, end, t),
      };
    },
    build(stage) {
      const {three, words} = stage, uPencil = {value: 0};
      const sheet = createCells(stage, chart, {
        text: i => (i <= TONS.length ? `${FIRST + i}` : undefined), group: i => Number(i >= SINCE - FIRST),
        dusk: [1, 1, 1], loose: 0.6, crumple: 0, tear: 0, inside: PENCIL, declare: 'uniform float uPencil;', uniforms: {uPencil},
      });
      const wall = createSolids(stage, {
        geometry: new three.PlaneGeometry(90, 90), color: hex('#d8912f'), roughness: 1, gloss: 0, soft: 0.28,
        surface: 'float grit = texture2D(uNoise, vLocal.xy*.9).b + texture2D(uNoise, vLocal.yx*.37 + .3).b - 1., wash_ = texture2D(uNoise, vLocal.xy*.021).g - .5; albedo *= 1. + .07*grit + .16*wash_; n = normalize(vec3(grit*vec2(.16, -.12), 1.));',
      });
      wall.mesh.position.z = -0.35;
      const pins = createSolids(stage, {geometry: new three.SphereGeometry(0.1, 24, 16), count: 3, ...lacquer({color: hex('#b3261c')})});
      const plug = createSolids(stage, {geometry: new three.CircleGeometry(0.27, 64), color: [0.905, 0.895, 0.868], roughness: 1, gloss: 0, soft: 0.28, thin: true});   // 第三颗图钉底下垫一片圆纸，盖住圆心
      const holes = [chart.spot([0.05, 0.02]), chart.spot([COLUMNS - 0.05, 0.02])];
      const shadow = createShadow(stage, [sheet, plug, pins], {center: [at[0], at[1], 0], reach: 13, size: 2048, soft: 0.12});
      shadow.cover(sheet, wall, pins, plug);
      const page = createPage(three), ink = hex('#241205'), left = page.width * (tall ? 0.085 : 0.058), top = page.height * (tall ? 0.135 : 0.36);
      const line = (text: string) => page.add(createText(three, {text, color: ink, family: 'title', size: tall ? 88 : 68, lineHeight: 1.3, sharp: 2, fit: page.width * (tall ? 0.83 : 0.36)}), left, top);   // 横屏的字再宽，纸张开时尖角会碰到
      const titles = [line(words.flat!), line(words.grow!), line(words.point!)], from = page.add(createText(three, {text: words.from!, color: ink, size: 'small', lineHeight: 1.45}), left, page.height * (tall ? 0.94 : 0.9));
      const last = page.add(createText(three, {text: words.open!, color: hex('#141414'), family: 'title', size: tall ? 112 : 72, align: 'center', lineHeight: 1.25, sharp: 2}), page.width / 2, page.height * 0.57);
      const parts = [sheet, wall, pins, plug, shadow, page];
      return {
        objects: [shadow.mesh, wall.mesh, plug.mesh, sheet.mesh, pins.mesh, page.group],
        update(path, t, height) {
          const {when} = path.timeline, off = t - when('grow'), out = path.outAt(t), grown = path.growAt(t), press = clamp01((off - 4.3) / 0.17) ** 2, hub = add(chart.middle(grown), [0.9 * (1 - press), 1.3 * (1 - press), 0.19 + 5 * (1 - press)]);
          uPencil.value = path.pencilAt(t);
          // 纸卷好了，一颗图钉带着圆纸片从镜头这边按上去
          plug.place(0, hub, press ? [1, 1, 1] : [0, 0, 0]);
          plug.commit();
          pins.place(2, hub, press ? [1.35, 1.35, 0.75] : [0, 0, 0]);
          sheet.set({grow: grown, fade: ease(0.1, 0.75, out), kick: off > 0 ? 0.35 * Math.exp(-3 * off) : 0}, height);
          // 图钉往外一蹦，翻着跟头掉下去；第二颗晚一点
          holes.forEach(([x, y, z], i) => { const s = Math.max(0, off + 0.15 - i * 0.14), side = i ? 1 : -1; pins.place(i, [x + side * 1.1 * s, y + 1.6 * s - 10 * s * s, z + 0.08 + 2.4 * s], s > 1.3 ? [0, 0, 0] : [1, 1, 0.6], [9 * s, side * 6 * s, 0]); });
          pins.commit();
          shadow.refresh();
          page.follow(path.cameraAt(t));
          titles.forEach((title, i) => { const id = ['flat', 'grow', 'point', 'open'] as const; title.rise((t - when(id[i]!, i ? 0.06 : 0.3)) / 1.2, (t - when(id[i + 1]!, 0, -0.35)) / 0.4); });
          from.show(ease(0, 0.6, t - when('grow', 0.3)) * (1 - ease(0, 0.4, t - when('open', 0, -0.35))));
          last.rise((t - when('open', 0.42)) / 0.8, (out - 0.05) / 0.3);   // 等镜头快停了字再起，起早了会落在旁边的格子上
        },
        dispose() { for (const part of parts) part.dispose(); },
      };
    },
    grade: grades.paper, air: {haze: 0, veil: 0, disc: 0, stars: 0},
    sound: {
      spaces: [{from: ['flat', 0], kind: 'hall'}],
      layers: [{kind: 'room', from: ['flat', 0], to: ['open', 1], gain: 0.5}, {kind: 'taut', from: ['grow', 0.05], to: ['grow', 0.95], gain: [0.25, 0.05]}, {kind: 'pen', from: ['point', 0, 0.1], to: ['point', 0, 1.9], gain: 0.9}],
      hits: [{kind: 'peg', at: ['grow', 0, -0.15], gain: 0.7}, {kind: 'peg', at: ['grow', 0, -0.01], gain: 0.55}, {kind: 'paper', at: ['grow', 0.02], gain: 0.8}, {kind: 'fold', at: ['grow', 0.35], gain: 0.5}, {kind: 'smooth', at: ['grow', 0.72], gain: 0.5}, {kind: 'click', at: ['grow', 0, 0.7], gain: 0.25}, {kind: 'click', at: ['grow', 0, 0.86], gain: 0.2}, {kind: 'peg', at: ['grow', 0, 4.46], gain: 0.8}, {kind: 'whoosh', at: ['open', 0.2], gain: 0.3}, {kind: 'whoosh', at: ['open', 0.86], gain: 0.5}],
      pads: [{from: ['flat', 0], to: ['morning', 1], notes: [98, 146.8, 220], gain: 0.35}],
    },
  };
  return {chart, scene};
};

export const years = (frame: Frame) => {
  const {chart, scene} = chartOf(frame);
  return createFilm({
    title: '一年一格', description: '一百八十年，一年一格，照那年排的二氧化碳长大，自己卷成年轮；最后走进还空着的那一格。', frame, fonts: ['title.woff2'],
    scenes: [{scene}, {scene: morning, enter: {through: {...chart.pane, to: DOOR}, takes: TAKES}}],
  });
};
export const world = years('landscape');
