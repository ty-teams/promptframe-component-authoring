/**
 * 最闷的那一页，自己先待不住了：一张谁都见过的工作汇报，最后一个字松了，歪着挂了一会儿，掉了。光标过来看看那个空，回头把标题改成「谁要看这个？」，剩下的字哗地全掉下来，砸在地上还站着，原来是实在的东西。
 * 光标选中最后一根柱子往上拽，柱子顶住了上面那条平平的线，顶得直抖，绷不住了，线弹上了天；整块板子被弹得往后倒，印在上面的柱子却没倒，站成一排楼。后面还排着几十张一模一样的，一路被推倒，太阳露出来。
 *
 * 适合：开头三秒要抓住人；讲“老一套为什么不行”；从一张图表走进它说的那个世界。
 * 别用：本来就好看的画面。前面不够闷，后面就不够狠。
 *
 * 几个亮点，都能单独拿走：
 *   先闷给你看       开头两秒多没有光、没有影子、没有质感，连颜色都是软件自带的那几个。样子一点别夸张，像真的才好笑。可是不到半秒就有一个字松了，人就不会划走
 *   一个字先掉       挂一下，晃两下，再掉。先有这一个，后面哗地掉一片才有来由
 *   会动的是光标     就它一个演员：过来看看，选中标题重打，拽柱子，被弹飞，最后从天上掉下来插在地上。人的眼睛跟着它走
 *   变真的那一下     不是忽然换成三维。先是字掉下来站在地上有了影子，再是镜头歪过去，看见线是一根管子。光从平的慢慢变成斜的，见 lightAt
 *   顶不动，再弹开   柱子慢慢往上长，碰到线，一起使一秒劲，线只弯两成，越弯越抖；剩下八成三分之一秒走完，冲过头再晃几下。慢的那一秒越憋，弹开越痛快。见 pushed
 *   纸倒了，画没倒   柱子和线的脚钉在板上，身子一直立着：板往后倒，它们就从画变成了楼。柱子多高照线来，两样永远对得上
 *   大字赶走小字     最后那句一个字一下砸下来，每砸一下，脚边两个旧字就被震得翻进水里。结尾只剩要说的那一句
 *   一张推倒一张     后一张多斜，照前一张的顶碰到它哪里算，不会互相穿过去；间隔一次比一次短
 *
 * 换成别的：课本的一页、一张公文、一份菜单、一张老地图。改 WORDS 和 PRINT 里印的东西，改 TIMES 里的时刻，光标怎么走写在 pointer 里。
 * 那几根柱子是瞎编的，图上写着“示意”。换成真数时改 line 的弯法，或者直接写每根多高。
 */
import type * as THREE from 'three';
import {cinema, grades, mixGrade, studio} from '../../stage/cinema';
import {createDust, puffed} from '../../stage/dust';
import {createFloor} from '../../stage/floor';
import {createLetters} from '../../stage/letters';
import {clamp01, curve, ease, hex, mix, mix3, seededRandom, softEase, type V3} from '../../stage/maths';
import {blown} from '../../stage/sheet';
import {createSky} from '../../stage/sky';
import {createShadow, createSolids, type Solids} from '../../stage/solids';
import {lacquer} from '../../stage/surfaces';
import {createText, faceOf} from '../../stage/text';
import {createRig, sunAt} from '../../stage/timeline';
import type {CameraKey, Grade, Light, Moment, Path, World} from '../../stage/types';

// ------------------------------------------------------------ 可以调的
type Frame = 'landscape' | 'portrait';
/** 第几秒发生什么 */
const TIMES = {slip: 0.36, drop: 0.98, mark: 1.68, marked: 2.02, type: 2.14, typed: 2.72, loose: 2.92, pick: 3.92, grab: 4.2, pull: 4.35, snap: 5.3, fall: 5.39, down: 6.01, stick: 8.6, say: 8.95, end: 12.4};
const WORDS = {title: '第三季度工作总结', angry: '谁要看这个？', a: '背景介绍', b: '存在问题', c: '下一步计划', chart: '各项工作完成情况（示意）', end: '这样呢？'};
/** 办公软件自带的几个颜色 */
const [BLUE, RED, GREY, INK] = ['#4f81bd', '#c0504d', '#d4d4d4', '#1f1f1f'];
/** 板子多厚；后面排着几张，隔几个板高 */
const THICK = 0.035, SHEETS = 26, APART = 0.8;

/** 这一页怎么排，单位是版面的像素，左上角是 0。横竖各一套 */
const PRINT = {
  landscape: {wide: 1280, high: 720, tall: 1.8, title: {x: 92, y: 122, size: 56}, list: {x: 104, y: 286, step: 112, size: 52}, chart: {left: 660, right: 1190, top: 236, base: 590, bar: 46, name: 24}, tip: 2.2, deep: 0.2, say: [-1.55, 0.43, -0.2], drop: [1.62, 0.42, 3.8], strewn: [-1.5, 0, 0.55, 0.86]},
  portrait: {wide: 720, high: 1280, tall: 2.75, title: {x: 60, y: 170, size: 62}, list: {x: 72, y: 340, step: 112, size: 58}, chart: {left: 92, right: 640, top: 770, base: 1130, bar: 47, name: 26}, tip: 2.75, deep: 0.17, say: [-0.92, 0.3, 0.85], drop: [0.49, 1, 1.9], strewn: [-0.74, 0.25, 1.2, 1.4]},
} as const;
/** 掉下来以后站在水上的那几个，从左到右；别的都沉了。留得太多会挤成一堆，看不出是字。最后的大字每砸下来一个，脚边两个就被震得栽进水里，见 knocked */
const STAY = ['背', '题', '步', '景', '问', '计', '下', '划'];
const BARS = [0.62, 0.66, 0.61, 0.65, 0.68, 0.64, 0.66, 0.69];
/** 线弯起来是 e 的几次方。越大，前面趴得越平，后面越陡 */
const BEND = 3.3;

const CAMERA: Record<Frame, CameraKey[]> = {landscape: [
  {beat: 'flat', at: 0, eye: [0, 0.9, 3.3], look: [0, 0.9, 0], fov: 30},
  {beat: 'flat', at: 0.93, eye: [0, 0.9, 3.22], look: [0, 0.9, 0], fov: 30},
  {beat: 'loose', at: 0.62, eye: [-0.62, 0.92, 3.05], look: [-0.7, 0.42, 0.2], fov: 34},
  {beat: 'pull', at: 0.1, eye: [1.55, 0.9, 2.15], look: [0.86, 0.94, 0], fov: 34},
  {beat: 'pull', at: 0.95, eye: [1.95, 1, 1.75], look: [0.98, 1.04, 0.04], fov: 34},
  {beat: 'burst', at: 0.14, eye: [-0.7, 1.5, 4.2], look: [0.35, 1.05, -0.6], fov: 38},
  {beat: 'burst', at: 0.38, eye: [-3.2, 2.7, 3], look: [0.25, 0.75, -2.6], fov: 44},
  {beat: 'burst', at: 0.6, eye: [-3.1, 2.3, 3.1], look: [0.15, 0.7, -2.6], fov: 43},
  {beat: 'after', at: 0, eye: [-1.6, 0.52, 3.8], look: [0.02, 0.9, -0.6], fov: 39},
  {beat: 'after', at: 0.94, eye: [-1.22, 0.48, 3.62], look: [0, 0.92, -0.6], fov: 39},
], portrait: [
  {beat: 'flat', at: 0, eye: [0, 1.375, 5.04], look: [0, 1.375, 0], fov: 30},
  {beat: 'flat', at: 0.93, eye: [0, 1.375, 4.94], look: [0, 1.375, 0], fov: 30},
  {beat: 'loose', at: 0.62, eye: [-0.4, 1.35, 4.5], look: [-0.1, 0.75, 0.3], fov: 33},
  {beat: 'pull', at: 0.1, eye: [1.1, 0.95, 3], look: [0.36, 0.98, 0], fov: 34},
  {beat: 'pull', at: 0.95, eye: [1.5, 1.05, 2.5], look: [0.42, 1.08, 0.04], fov: 34},
  {beat: 'burst', at: 0.14, eye: [-0.4, 1.9, 5.4], look: [0.1, 1.4, -0.5], fov: 43},
  {beat: 'burst', at: 0.38, eye: [-2.3, 4.2, 4], look: [0.1, 1, -3.2], fov: 54},
  {beat: 'burst', at: 0.6, eye: [-2.2, 3.7, 4.1], look: [0.05, 1, -3.2], fov: 53},
  {beat: 'after', at: 0, eye: [-1.05, 0.92, 4.6], look: [0, 1.19, -0.5], fov: 46},
  {beat: 'after', at: 0.94, eye: [-0.75, 0.85, 4.4], look: [0, 1.21, -0.5], fov: 46},
]};

// ------------------------------------------------------------ 每样东西这一刻在哪，全由时间算
/** 第几张在第几秒开始倒、倒多久：一张比一张急 */
const FALLS: [start: number, takes: number][] = [[TIMES.fall, TIMES.down - TIMES.fall]];
while (FALLS.length < SHEETS) { const [start, takes] = FALLS[FALLS.length - 1]!; FALLS.push([start + takes * 0.79, Math.max(0.12, takes * 0.84)]); }
/** 板子和它后面那一排倒到几弧度。后一张至少要让开前一张的顶 */
function toppled(t: number, tall: number) {
  const out: number[] = [], rest = Math.PI / 2 - Math.asin(THICK / (APART * tall));
  for (const [i, [start, takes]] of FALLS.entries()) {
    const s = t - start, last = i === SHEETS - 1 ? Math.PI / 2 : rest, free = s <= 0 ? 0 : s < takes ? last * (s / takes) ** 2.3 : last - 0.05 * Math.abs(Math.sin((s - takes) * 17)) * Math.exp(-(s - takes) * 9);
    const before = out[i - 1] ?? 0, over = Math.sin(before) - APART, pushed = i && over > 0 ? Math.atan2(over, Math.cos(before)) : 0;
    out.push(Math.min(last, Math.max(free, pushed)));
  }
  return out;
}
/** 顶到两成绷不住了：线弹到头，冲过一点，晃几下 */
const HELD = 0.17;
/** 敲一个字隔几秒 */
const KEY = 0.112;
/** 最后那句隔几秒砸一个字，砸到底要几秒 */
const SLAM = 0.2, LAND = 0.13;
/** 站着的第 n 个字，第几秒被震起来 */
const knocked = (n: number) => TIMES.say + LAND + Math.floor((n * [...WORDS.end].length) / STAY.length) * SLAM + (n % 2) * 0.05;
const sprung = (s: number) => s < 0.34 ? mix(HELD, 1.05, (s / 0.34) ** 0.75) : 1 + 0.05 * Math.cos((s - 0.34) * 15) * Math.exp(-(s - 0.34) * 2.6);
/** 抖：使劲的那一秒越来越厉害，弹开以后像一根弦 */
const shaken = (t: number) => t < TIMES.snap ? 0.006 * ease(TIMES.pull + 0.3, TIMES.snap, t) * Math.sin(t * 95) : 0.16 * ease(TIMES.snap + 0.22, TIMES.snap + 0.45, t) * Math.sin((t - TIMES.snap) * 30) * Math.exp(-(t - TIMES.snap) * 2.2);

const partsOf = (frame: Frame) => {
  const print = PRINT[frame], {wide, high, tall, chart} = print, unit = tall / high;
  /** 版面上的一点落在板子的哪里：横着从正中起，竖着从板脚起 */
  const on = (x: number, y: number): [number, number] => [(x - wide / 2) * unit, (high - y) * unit];
  /** 板子倒了 a 弧度以后，板上的一点在世界的哪里。z 是离板面多高 */
  const world = ([x, y]: [number, number], z: number, a: number): V3 => [x, y * Math.cos(a) + (z + THICK) * Math.sin(a), -THICK - y * Math.sin(a) + (z + THICK) * Math.cos(a)];
  const [left, base] = on(chart.left, chart.base), [right] = on(chart.right, 0), depth = (chart.base - chart.top) * unit;
  /** 线：掰了 o 成时，走到 u 的那一点。照脚下那条横轴量 */
  const line = (u: number, o: number): [number, number] => {
    const flat = depth * (0.86 + 0.012 * Math.sin(u * 17) + 0.05 * u), steep = depth * 0.1 + (print.tip * (Math.exp(BEND * u) - 1)) / (Math.exp(BEND) - 1);
    return [left + (right - left) * mix(0.03 + 0.94 * u, 0.03 + 0.9 * u, o), flat + (steep - flat) * o];
  };
  const barAt = (i: number) => (i + 0.5) / BARS.length;
  /** 最后那根柱子多高、线弯了几成。拽上去先是空的一截，碰到线以后一起使劲；松开以后柱子窜到头 */
  const pushed = (t: number): [high_: number, o: number] => {
    const u = barAt(BARS.length - 1), low = BARS[BARS.length - 1]! * depth, [rest, full] = [line(u, 0)[1], line(u, 1)[1]], gap = 0.024, most = mix(rest, full, HELD) - gap;
    if (t >= TIMES.snap) return [mix(most, full - 0.2, blown(t - TIMES.snap, 0.42)), sprung(t - TIMES.snap)];
    const now = mix(low, most, softEase(TIMES.pull, TIMES.snap, t) ** 0.8);
    return [now, Math.max(0, (now + gap - rest) / (full - rest))];
  };
  return {print, unit, on, world, left, right, base, depth, line, barAt, pushed};
};

/** 从片头数的第几秒 */
const at = (seconds: number): Moment => ['flat', 0, seconds];
type ReportPath = Path & {parts: ReturnType<typeof partsOf>; falls: (t: number) => number[]};
const air = {haze: 1 / 300, veil: 0.12, disc: 0.6, stars: 0, clouds: 0.5};

/** 办公室的平光：四面八方一样亮，一点影子都没有。白就是白 */
const OFFICE: Light = {sun: sunAt(38, -150), sunColor: [0, 0, 0], zenith: [1, 1, 1], horizon: [1, 1, 1], glow: [0, 0, 0], fog: 0, shade: [1.36, 1.36, 1.36], bounce: [0.9, 0.9, 0.9], mid: [1, 1, 1]};
/** 有了一盏斜着的灯，纸才像纸 */
const DESK: Light = {...OFFICE, sun: sunAt(40, -128), sunColor: [3, 2.8, 2.5], shade: [0.46, 0.5, 0.6]};
/** 太阳出来了：从左后边低低地照过来，影子朝着人拖 */
const MORNING: Light = {sun: sunAt(13, -6), sunColor: [9, 6.4, 3.9], zenith: [0.05, 0.19, 0.56], mid: [0.27, 0.52, 0.9], horizon: [0.84, 0.94, 1.04], glow: [0.7, 0.44, 0.2], fog: 0, shade: [0.5, 0.62, 0.88], bounce: [0.6, 0.58, 0.55]};
function between(a: Light, b: Light, u: number): Light {
  const out = {...a}, sun = mix3(a.sun, b.sun, u), long = Math.hypot(...sun);
  for (const key of ['sunColor', 'zenith', 'horizon', 'glow', 'shade', 'mid', 'bounce'] as const) out[key] = mix3(a[key]!, b[key]!, u);
  return {...out, sun: [sun[0] / long, sun[1] / long, sun[2] / long]};
}

const FLAT: Grade = {...studio, exposure: 1.02, bloom: 0, vignette: 0, grain: 0, contact: 0, tone: 0, shutter: 0.3, hold: 0};
const SUNNY: Grade = {...grades.day, exposure: 0.74, vignette: 0.16, bloom: 0.24, bloomFrom: 3.4};

/** 这一页上印着什么。whole 是后面那些：字、柱子、线全印死在上面；前头这一张只印不会动的 */
function printed(frame: Frame, words: Record<string, string>, whole: boolean) {
  const {print} = partsOf(frame), {wide, high, chart, title, list} = print, times = 3072 / Math.max(wide, high), canvas = document.createElement('canvas');
  Object.assign(canvas, {width: Math.round(wide * times), height: Math.round(high * times)});
  const pen = canvas.getContext('2d')!;
  pen.scale(times, times);
  const write = (text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left') => { pen.font = faceOf('sans', 400, size); pen.fillStyle = color; pen.textAlign = align; pen.fillText(text, x, y); };
  pen.fillStyle = '#ffffff'; pen.fillRect(0, 0, wide, high);
  pen.fillStyle = BLUE; pen.fillRect(0, high - 20, wide, 20);
  pen.fillStyle = '#b8cce4'; pen.fillRect(0, high - 27, wide, 4);
  pen.fillStyle = '#b8cce4'; pen.fillRect(title.x, title.y + 26, wide - title.x * 2, 2);
  write('3', wide - 44, high - 42, 17, '#8a8a8a', 'right');
  const {left, right, base, top, name} = chart, step = (base - top) / 5;
  write(words.chart ?? '', (left + right) / 2, top - 34, name, '#595959', 'center');
  pen.fillStyle = GREY;
  for (let i = 0; i <= 5; i += 1) { pen.fillRect(left, base - i * step - 0.6, right - left, 1.2); write(String(i * 20), left - 12, base - i * step + 6, 17, '#7a7a7a', 'right'); }
  BARS.forEach((_, i) => write(`${i + 1}月`, left + ((i + 0.5) / BARS.length) * (right - left), base + 27, 17, '#7a7a7a', 'center'));
  if (whole) {
    write(words.title ?? '', title.x, title.y, title.size, INK);
    ['a', 'b', 'c'].forEach((key, i) => write(`•  ${words[key]}`, list.x, list.y + i * list.step, list.size, INK));
    pen.fillStyle = BLUE;
    BARS.forEach((tall, i) => pen.fillRect(left + ((i + 0.5) / BARS.length) * (right - left) - chart.bar / 2, base - tall * (base - top), chart.bar, tall * (base - top)));
    pen.strokeStyle = RED; pen.lineWidth = 4; pen.beginPath();
    for (let u = 0; u <= 1.001; u += 0.02) pen.lineTo(left + (right - left) * (0.03 + 0.94 * u), base - (base - top) * (0.86 + 0.012 * Math.sin(u * 17) + 0.05 * u));
    pen.stroke();
  }
  return canvas;
}

/** 光标几时走到哪。坐标是版面的像素，照着这一页排：先待着，过来看看掉了字的那个空，去选标题，打完字让到一边，再去点最后那根柱子。到 grab 为止，后面它拽着柱子顶走 */
const pointer = ({print: {title, list, chart}, barAt}: ReturnType<typeof partsOf>, end: number): [when: number, x: number, y: number][] => [
  [0, chart.left - 70, mix(chart.top, chart.base, 0.86)], [TIMES.drop, chart.left - 74, mix(chart.top, chart.base, 0.84)], [TIMES.drop + 0.34, list.x + list.size * 5.3, list.y + list.step * 2 - list.size * 0.2], [TIMES.drop + 0.46, list.x + list.size * 5.35, list.y + list.step * 2 - list.size * 0.2],
  [TIMES.mark, title.x + end + 8, title.y - title.size * 0.3], [TIMES.marked, title.x - 6, title.y - title.size * 0.24], [TIMES.type + 0.3, title.x + title.size * 1.2, title.y + 58], [TIMES.loose + 0.4, title.x + title.size * 1.4, title.y + 64],
  [TIMES.pick - 0.06, mix(chart.left, chart.right, barAt(BARS.length - 1)), mix(chart.base, chart.top, 0.42)], [TIMES.pick + 0.04, mix(chart.left, chart.right, barAt(BARS.length - 1)), mix(chart.base, chart.top, 0.42)],
];

const make = (frame: Frame): World<ReportPath> => ({
  story: {
    title: '最闷的一页', description: '一张工作汇报自己待不住了：掉了一个字，标题改成「谁要看这个？」，字全掉到地上；柱子往上一顶，平平的线弹上了天，板子倒了，柱子站成一排楼。', frame,
    beats: [{id: 'flat', seconds: 2.95, label: '一页工作汇报，掉了一个字，标题被改成「谁要看这个？」'}, {id: 'loose', seconds: 1.25, label: '剩下的字全掉下来，站在地上'}, {id: 'pull', seconds: 1.1, label: '拽着最后一根柱子往上，顶住那条线，顶得直抖'}, {id: 'burst', seconds: 3.45, label: '弹上天，板子往后倒，一张推倒一张，太阳露出来'}, {id: 'after', seconds: 3.65, label: '柱子站成楼，打上「这样呢？」'}],
    words: WORDS, narration: [],
    // 前三秒只有屋子的嗡嗡声、掉了一个字的嗒一声、点鼠标、敲键盘，越平常越好。弹开之前那一秒绷得越来越高，然后全断，只剩一声弦；板子开始倒，风和鸟就轻轻垫着
    sound: {
      spaces: [{from: at(0), kind: 'ear'}, {from: at(TIMES.fall), kind: 'field'}],
      layers: [
        {kind: 'hum', from: at(0), to: at(TIMES.snap), gain: [0.16, 0.05]}, {kind: 'room', from: at(0), to: at(TIMES.snap), gain: 0.3},
        {kind: 'taut', from: at(TIMES.pull), to: at(TIMES.snap), gain: [0.1, 0.8], pitch: [[at(TIMES.pull), 0.7], [at(TIMES.snap), 1.5]]},
        {kind: 'breeze', from: at(TIMES.down), to: at(TIMES.end), gain: [0.3, 0.16]}, {kind: 'birds', from: at(TIMES.fall), to: at(TIMES.end), gain: [0.08, 0.2]},
      ],
      hits: [
        {kind: 'peg', at: at(TIMES.slip), gain: 0.35}, {kind: 'hook', at: at(TIMES.slip + 0.12), gain: 0.16}, {kind: 'knock', at: at(TIMES.drop + 0.33), gain: 0.5, size: 0.2}, {kind: 'tile', at: at(TIMES.drop + 0.52), gain: 0.25, size: 0.1},
        ...[TIMES.mark, TIMES.pick, TIMES.grab].map(when => ({kind: 'click' as const, at: at(when), gain: 0.6})), ...Array.from({length: 6}, (_, i) => ({kind: 'tile' as const, at: at(TIMES.type + i * KEY), gain: 0.3 + 0.05 * (i % 3), size: 0.03})),
        ...Array.from({length: 13}, (_, i) => ({kind: 'knock' as const, at: at(TIMES.loose + 0.36 + Math.floor(i / 4) * 0.06 + (i % 4) * 0.035), gain: 0.42 - 0.018 * i, size: 0.14 + 0.05 * (i % 3)})),
        {kind: 'creak', at: at(TIMES.pull + 0.45), gain: 0.4, size: 0.5}, {kind: 'riser', at: at(TIMES.snap), gain: 0.34}, {kind: 'peg', at: at(TIMES.snap), gain: 1}, {kind: 'pluck', at: at(TIMES.snap), gain: 0.9, note: 73.4}, {kind: 'whoosh', at: at(TIMES.snap + 0.12), gain: 0.8},
        {kind: 'door', at: at(TIMES.down), gain: 0.9, size: 2}, {kind: 'splash', at: at(TIMES.down + 0.02), gain: 0.35},
        ...FALLS.slice(1).map(([start, takes], i) => ({kind: 'tile' as const, at: at(start + takes), gain: 0.4 + 0.022 * i, size: 0.75 * 0.95 ** i})),   // 脆的，一张比一张响、比一张亮，听着是冲着人来的
        ...[146.8, 220, 293.7, 440].map((note, i) => ({kind: 'piano' as const, at: at(TIMES.down + 0.1 + i * 0.09), gain: 0.42, note})), ...[196, 293.7, 370, 587.3].map((note, i) => ({kind: 'piano' as const, at: at(TIMES.say + 0.62 + i * 0.05), gain: 0.4, note})),
        {kind: 'whoosh', at: at(TIMES.stick - 0.2), gain: 0.4}, {kind: 'knock', at: at(TIMES.stick), gain: 0.8, size: 0.6}, ...[0, 1, 2, 3].map(i => ({kind: 'door' as const, at: at(TIMES.say + LAND + i * SLAM), gain: i < 3 ? 0.42 + 0.1 * i : 1.1, size: i < 3 ? 0.9 : 1.6})), {kind: 'boom', at: at(TIMES.say + LAND + 3 * SLAM), gain: 0.62}, ...STAY.map((_, n) => ({kind: 'drop' as const, at: at(knocked(n) + 0.36), gain: 0.3})),
      ],
      sprinkles: [], pads: [{from: at(TIMES.down), to: at(TIMES.end), notes: [73.4, 146.8, 220, 370], gain: 0.16}],
    },
  },
  fonts: ['title.woff2'],
  air,
  look: cinema<ReportPath>({
    grade: t => mixGrade(FLAT, SUNNY, 0.6 * ease(TIMES.loose, TIMES.grab + 0.3, t) + 0.4 * ease(TIMES.fall, TIMES.down + 0.7, t)), air,
    extras: () => ({focus: (path, t) => { const {eye} = path.cameraAt(t), at: V3 = [0.2, 0.8, 0]; return {distance: Math.hypot(eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]), blur: 0.22 * ease(TIMES.loose, TIMES.pull, t)}; }}),
  }),
  createPath(timeline) {
    const rig = createRig(timeline, CAMERA[frame]), parts = partsOf(frame);
    /** 砸在地上那一下，镜头跟着一沉 */
    const thud = (t: number) => { const s = t - TIMES.down; return s < 0 ? 0 : 0.05 * Math.exp(-s * 6.5) * Math.sin(s * 34); };
    return {
      timeline, parts, falls: t => toppled(t, parts.print.tall),
      cameraAt(t) { const pose = rig(t), k = thud(t); return {...pose, eye: [pose.eye[0], pose.eye[1] + k, pose.eye[2]], look: [pose.look[0], pose.look[1] + k * 1.6, pose.look[2]], up: pose.up ?? [0, 1, 0]}; },
      lightAt: t => between(between(OFFICE, DESK, ease(TIMES.loose, TIMES.grab + 0.2, t)), MORNING, ease(TIMES.fall, TIMES.down + 0.9, t)),
    };
  },
  build(stage) {
    const {three, words} = stage, parts = partsOf(frame), {print, unit, on, world, left, right, base, depth, line, barAt} = parts, {wide, tall, title, list, chart} = print, random = seededRandom(31);
    const real = {value: 0}, grown = {value: 0}, trash: {dispose(): void}[] = [], keep = <T extends {dispose(): void}>(one: T) => { trash.push(one); return one; };

    // ---- 板子：一层纸裱在泡沫板上。前头这一张和后面那些用同一段材质，只差印了什么
    const pageOf = (whole: boolean, count: number) => {
      const map = keep(Object.assign(new three.CanvasTexture(printed(frame, words, whole)), {colorSpace: three.SRGBColorSpace, anisotropy: 16}));
      return keep(createSolids(stage, {
        geometry: new three.BoxGeometry(wide * unit, tall, THICK).translate(0, tall / 2, THICK / 2), count, color: [1, 1, 1], roughness: 1, gloss: 0, soft: 0.25, detail: 0,
        uniforms: {uPrint: {value: map}, uPage: {value: new three.Vector2(wide * unit, tall)}, uReal: real}, declare: 'uniform sampler2D uPrint; uniform vec2 uPage; uniform float uReal;',
        surface: /* glsl */ `{
          vec4 grit = ownNoise(7.); vec3 core = vec3(.62, .58, .5)*(.8 + .4*grit.b);
          albedo = vOwnN.z > .5 ? texture2D(uPrint, vec2(vLocal.x/uPage.x + .5, vLocal.y/uPage.y)).rgb*.93 : abs(vOwnN.z) > .5 ? vec3(.7) : core;
          albedo *= mix(1., .95 + .1*grit.b, uReal);
          n = normalize(mix(n, ownBump(n, 16., .0009), uReal)); }`,
      }));
    };
    const ours = pageOf(false, 1), others = pageOf(true, SHEETS - 1);

    // ---- 柱子：一摞摞蓝纸。八根拼在一件里，各自多高写在 uHigh 里，边上的圆角不跟着拉长
    const highs = BARS.map(v => v * depth), stack = keep(createSolids(stage, {
      geometry: barsOf(three, BARS.map((_, i) => left + (right - left) * barAt(i)), chart.bar * unit, print.deep), color: hex(BLUE), roughness: 0.62, detail: 0.5,
      uniforms: {uHigh: {value: highs}, uReal: real, uGrown: grown}, declare: 'uniform float uReal, uGrown;', warp: 'uniform float uHigh[8]; void warp(inout vec3 p, inout vec3 n){ if (p.y > .5) p.y += uHigh[int(aBar + .5)] - 1.; }',
      surface: /* glsl */ `{
        float up = vWorld.y*150. + 3.*vBar, sheet = floor(up), show = fadeDetail(up)*uReal; vec3 r = dice(vec2(sheet, vBar)); bool side = abs(vOwnN.y) < .7;
        vec4 grit = noiseOn(vec3(vOwn.x, vWorld.y, vOwn.z)*3., normalize(vOwnN));
        float tone = dice(vec2(floor(up/23.), vBar + 9.)).x;
        if (side) {
          albedo *= mix(1., (.9 + .2*tone)*(1. + show*(.5*r.x - .25)), uReal);
          albedo = mix(albedo, vec3(.8, .82, .84), show*uGrown*step(.985, r.y)*.8);
          n = normalize(n + show*vec3(0., (fract(up) - .5)*.5, 0.)); rough = mix(rough, .5 + .4*r.z, uReal);
        }
        albedo *= mix(1., .9 + .2*grit.b, uReal);
      }`,
    }));

    // ---- 那条线：开头是印着的一道，掰弯以后是一根红漆的钢缆。形状在顶点里现算
    const cable = keep(createSolids(stage, {
      geometry: tubeOf(three, 420, 28), ...lacquer({color: hex(RED)}), roughness: 0.24,
      uniforms: {uSpan: {value: new three.Vector4(left, right, depth, print.tip)}, uBent: {value: new three.Vector3()}, uHot: {value: 0}}, declare: 'uniform float uHot;',
      warp: /* glsl */ `
        uniform vec4 uSpan; uniform vec3 uBent;   // uBent：掰了几成、多粗、往前后甩多少
        vec3 along(float u){
          float flat_ = uSpan.z*(.86 + .012*sin(u*17.) + .05*u), steep = uSpan.z*.1 + uSpan.w*(exp(${BEND.toFixed(2)}*u) - 1.)/(exp(${BEND.toFixed(2)}) - 1.);
          return vec3(uSpan.x + (uSpan.y - uSpan.x)*mix(.03 + .94*u, .03 + .9*u, uBent.x), mix(flat_, steep, uBent.x), uBent.z*u*u*sin(u*7.));
        }
        void warp(inout vec3 p, inout vec3 n){
          float u = p.x; vec3 at = along(u), way = normalize(along(u + .002) - along(u - .002)), side = normalize(cross(vec3(0., 0., 1.), way)), front = cross(way, side);
          bool lid = abs(p.z) > 1.5; vec3 round_ = side*p.y + front*(lid ? 0. : p.z);
          n = lid ? way*sign(p.z) : round_; p = at + uBent.y*round_;
        }`,
      surface: 'albedo = mix(albedo, vec3(.72, .03, .018), uHot);',
    }));

    // ---- 条目：一个字一件。同一个字几处用，摆几份
    type Chip = {solids: Solids; slot: number; from: [number, number]; half: [number, number]; when: number; rest: [number, number]; yaw: number; flips: number; sinks: boolean; hung: boolean; knock: number};
    const chips: Chip[] = [], shapes = new Map<string, {solids: Solids; used: number}>(), DEEP = 0.3, rows = ['a', 'b', 'c'].map((key, i) => createLetters(three, {text: `•  ${words[key]}`, weight: 500, deep: DEEP, round: 0.016}).map((one, k, all) => ({...one, row: i, k, hung: i === 2 && k === all.length - 1})));
    const many = new Map<string, number>();
    for (const {char} of rows.flat()) many.set(char, (many.get(char) ?? 0) + 1);
    for (const {char, geometry, at: [x, y], size: [wideness, tallness], row, k, hung} of rows.flat()) {
      let shape = shapes.get(char);
      if (!shape) shapes.set(char, (shape = {solids: keep(createSolids(stage, {geometry, count: many.get(char)!, ...lacquer({color: hex(INK)}), roughness: 0.34})), used: 0}));
      const size = list.size, from = on(list.x + x * size, list.y + row * list.step - y * size);
      const n = STAY.indexOf(char), [x0, x1, z0, z1] = print.strewn;
      chips.push({solids: shape.solids, slot: shape.used, from, half: [(wideness * size * unit) / 2, (tallness * size * unit) / 2], when: hung ? TIMES.drop : TIMES.loose + row * 0.08 + k * 0.028 + random() * 0.07,
        rest: n < 0 ? [from[0] + (random() - 0.5) * 0.6, mix(0.2, z1, random())] : [mix(x0, x1, n / (STAY.length - 1)), mix(z0, z1, (0.3 + n * 0.618) % 1)], yaw: (random() - 0.5) * 0.8, flips: hung ? 0 : random() < 0.5 ? 1 : random() < 0.5 ? -1 : 0, sinks: n < 0, hung, knock: n < 0 ? Infinity : knocked(n)});
      shape.used += 1;
    }
    const chipSize = list.size * unit;

    // ---- 光标、选中框、插入点
    const arrow = new three.Shape(([[0, 0], [0, -16.5], [3.8, -12.9], [6.3, -18.7], [8.9, -17.6], [6.4, -11.9], [11.6, -11.9]] as const).map(([x, y]) => new three.Vector2(x, y)));
    const shaped = (bevel: number, deep: number) => new three.ExtrudeGeometry(arrow, {depth: deep, bevelEnabled: true, bevelSize: bevel, bevelThickness: 0.5, bevelSegments: 3});
    const rim = keep(createSolids(stage, {geometry: shaped(1.9, 1.4), ...lacquer({color: hex('#101114')}), roughness: 0.25})), heart = keep(createSolids(stage, {geometry: shaped(0.12, 1.62), color: [0.92, 0.92, 0.92], roughness: 0.35}));
    const cube = new three.BoxGeometry(1, 1, 1), frames = keep(createSolids(stage, {geometry: cube, count: 12, color: hex('#2f6fd6'), roughness: 0.5, detail: 0})), picked = keep(createSolids(stage, {geometry: cube, color: hex('#a8c7f4'), roughness: 1, gloss: 0, detail: 0})), dots = keep(createSolids(stage, {geometry: cube, count: 8, color: [0.95, 0.95, 0.95], roughness: 0.5, detail: 0}));
    const caret = keep(createSolids(stage, {geometry: cube, color: [0.01, 0.01, 0.01], roughness: 0.5, detail: 0}));

    // ---- 标题：平着印在板上。旧的整行选中，敲第一下就没了；新的靠露出多少来打
    const stuck = new three.Group(), inked = (text: string) => { const one = keep(createText(three, {text, size: title.size, color: hex(INK), sharp: 2.5})); one.mesh.position.set(title.x, -title.y, 0); stuck.add(one.mesh); return one; };
    const [old, fresh] = [inked(words.title ?? ''), inked(words.angry ?? '')], upTo = (one: {width: number}, count: number, of: number) => count <= 0 ? 0 : (title.size * 0.25 + (one.width * count) / of) / (one.width + title.size * 0.5);
    const freshLong = [...(words.angry ?? '')].length;

    // ---- 最后那句：立着的大字，一个个砸在地上
    const say = createLetters(three, {text: words.end ?? '', family: 'title', deep: 0.24, round: 0.013}), big = print.say[1], blocks = say.map(({geometry}) => keep(createSolids(stage, {geometry, ...lacquer({color: hex('#15181f')}), roughness: 0.2})));
    const [sayLeft, , sayAt] = print.say, sayFoot = sayAt < 0 ? THICK - sayAt * 0.0245 : 0;

    const floor = keep(createFloor(stage, {color: hex('#7d8994'), wet: 0.8, rough: 0.1, surface: 'albedo = uColor*(.88 + .16*grain.r + .1*(fine.b - .5)); rough = .05 + .22*smoothstep(.45, .75, grain.g);'})), sky = keep(createSky(three, stage.noise, stage.air));
    const dust = keep(createDust(stage, {count: 40 + 24 * 7, each: (i, t, dice) => { const n = i < 40 ? 0 : 1 + Math.floor((i - 40) / 24), when = TIMES.down + [0, 0.42, 0.78, 1.08, 1.34, 1.56, 1.75, 1.9][n]!; return puffed({at: [0, 0, -THICK - n * APART * tall - tall], when, size: 0.62, edge: [(wide * unit) / 2, 0, 0], last: 1.5, much: n ? 0.3 : 0.42}, t, dice); }, color: [0.86, 0.89, 0.93]}));
    const solid = [ours, others, stack, cable, rim, heart, frames, dots, caret, picked, ...[...shapes.values()].map(one => one.solids), ...blocks];
    const shadow = keep(createShadow(stage, solid.filter(one => one !== caret && one !== picked), {center: [0, 0.7, -0.5], reach: 5, away: 24, size: 3072, soft: 0.03}));
    shadow.cover(floor, dust, ...solid);
    const path0 = pointer(parts, old.width), pointX = curve(path0.map(p => p[0]), path0.map(p => p[1])), pointY = curve(path0.map(p => p[0]), path0.map(p => p[2]));
    const NONE: V3 = [0, 0, 0];

    return {
      objects: [shadow.mesh, sky.mesh, floor.mesh, ...solid.map(one => one.mesh), stuck, dust.mesh],
      update(path, t) {
        const falls = path.falls(t), a = falls[0]!, tilt: V3 = [-a, 0, 0], hop = t - TIMES.down;
        real.value = ease(TIMES.loose, TIMES.grab, t); grown.value = ease(TIMES.snap, TIMES.snap + 0.3, t);
        ours.place(0, [0, 0, -THICK], [1, 1, 1], tilt);
        falls.slice(1).forEach((angle, i) => others.place(i, [0, 0, -THICK - (i + 1) * APART * tall], [1, 1, 1], [-angle, 0, 0]));
        const foot = world([0, base], 0.002, a);

        // 线和柱子：脚跟着板走，身子一直立着
        const [jack, o] = parts.pushed(t), thick = mix(0.0045, 0.024, ease(TIMES.grab, TIMES.snap + 0.2, t));
        (cable.uniforms.uBent!.value as THREE.Vector3).set(o, thick, shaken(t));
        cable.uniforms.uHot!.value = ease(TIMES.pull, TIMES.snap + 0.3, t);
        cable.place(0, [0, foot[1], foot[2] + thick + 0.05 * ease(TIMES.fall, TIMES.down, t)]);
        // 最后那根是拽上去的，松开以后它先窜到头，左边的一根跟着一根
        BARS.forEach((v, i) => { const s = t - TIMES.snap - 0.05 * (BARS.length - 1 - i), top = Math.max(0.12, line(barAt(i), 1)[1] - 0.1 - 0.014 * i); highs[i] = i === BARS.length - 1 ? jack : mix(v * depth, top, blown(s, 0.5)); });
        stack.place(0, foot);

        // 字掉下来：翻着跟头往外落，碰水弹两下，晃一晃，STAY 里的站住了，看得清是哪个字，别的弹一下就沉了。先掉的那一个挂着晃过。板子砸地那一下，全都蹦一蹦；大字砸下来，翻个身栽进水里
        chips.forEach(({solids, slot, from: [x, y], half: [w, h], when, rest, yaw, flips, sinks, hung, knock}, i) => {
          const s = Math.max(0, t - when), g = 13, deep = DEEP * chipSize, hang = hung ? clamp01(t - TIMES.slip) : 0, swing = (v: number) => 0.8 * (1 - Math.exp(-v * 4) * Math.cos(v * 12)), roll0 = hung ? swing(Math.min(hang, when - TIMES.slip)) : 0;
          const [cx, cy] = [x + w - Math.cos(roll0) * w + Math.sin(roll0) * h, y + h - Math.sin(roll0) * w - Math.cos(roll0) * h];   // 挂在右上角上，绕着那一点晃
          const low = cy - h, t1 = Math.sqrt((2 * low) / g), up1 = 0.28 * g * t1, d1 = (2 * up1) / g, up2 = 0.34 * up1, d2 = (2 * up2) / g, all = t1 + d1 + d2;
          const high_ = s < t1 ? low - (g * s * s) / 2 : s < t1 + d1 ? up1 * (s - t1) - (g * (s - t1) ** 2) / 2 : s < all ? up2 * (s - t1 - d1) - (g * (s - t1 - d1) ** 2) / 2 : 0;
          const gone = 1 - (1 - clamp01(s / all)) ** 1.5, down = ease(0, t1 + d1 * 0.95, s), rock = s > t1 ? 0.2 * Math.sin((s - t1) * 17 + i) * Math.exp(-(s - t1) * 5.5) : 0, pitch = flips * Math.PI * 2 * down + rock, roll = mix(roll0, hung ? Math.PI * 2 : 0, down) + rock * 0.6;
          const k = clamp01(t - knock), dive = (1.7 + 0.5 * ((i * 0.618) % 1)) * k - 6 * k * k;
          const jump = hop > 0 ? Math.max(0, (0.6 + 0.5 * ((i * 0.618) % 1)) * hop - 6 * hop * hop) : 0, thickness = mix(0.12, 1, clamp01(s * 5)), stand = Math.abs(Math.cos(pitch)) * h + Math.abs(Math.sin(pitch)) * deep * 0.5;
          solids.place(slot, [mix(cx, rest[0], gone), s ? high_ + mix(h, stand, clamp01(s * 4)) + jump + dive - (sinks ? Math.max(0, s - t1 - d1 * 0.7) * 0.7 : 0) : cy, mix((deep * thickness) / 2, rest[1], gone) + 0.7 * k], [chipSize, chipSize, chipSize * thickness], [pitch + 7.5 * k, yaw * down + jump * 2, roll + (i % 2 ? 2.5 : -2.5) * k]);
        });

        // 标题
        const typing = t >= TIMES.type, hit = typing ? Math.min(freshLong, 1 + Math.floor((t - TIMES.type) / KEY)) : 0, dragged = ease(TIMES.mark, TIMES.marked, t), wideMark = (old.width + 12) * dragged;
        old.wipe(typing ? 0 : 1);
        fresh.wipe(upTo(fresh, hit, freshLong));
        { const [mx, my] = on(title.x + old.width + 6 - wideMark / 2, title.y - title.size * 0.35), seen = !typing && dragged > 0; picked.place(0, seen ? [mx, my, 0.0005] : NONE, seen ? [wideMark * unit, title.size * 1.24 * unit, 0.0012] : NONE); }
        const corner = world([(-wide / 2) * unit, tall], 0.0015, a);
        stuck.position.set(...corner); stuck.scale.setScalar(unit); stuck.rotation.set(-a, 0, 0);

        // 选中框圈着最后那根柱子，跟着它一起长高
        const inkEnd = title.x + (typing ? (fresh.width * hit) / freshLong : old.width), barX = mix(chart.left, chart.right, barAt(BARS.length - 1)), topY = chart.base - jack / unit, bw = chart.bar + 14, bx = barX - bw / 2, by = topY - 5, bh = chart.base - by + 4;
        const shown = t > TIMES.pick && t < TIMES.snap, pop = blown(t - TIMES.pick, 0.12), fat = 2;
        const put = (solids: Solids, i: number, x: number, y: number, w: number, h: number, z: number) => { const [px, py] = on(x, y); solids.place(i, shown ? [px, py, 0.009 + z] : NONE, shown ? [w * unit * pop, h * unit * pop, 0.006] : NONE); };
        put(frames, 0, bx + bw / 2, by, bw, fat, 0); put(frames, 1, bx + bw / 2, by + bh, bw, fat, 0); put(frames, 2, bx, by + bh / 2, fat, bh, 0); put(frames, 3, bx + bw, by + bh / 2, fat, bh, 0);
        let k = 0;
        for (const ux of [0, 0.5, 1]) for (const uy of [0, 0.5, 1]) if (ux !== 0.5 || uy !== 0.5) { put(frames, 4 + k, bx + bw * ux, by + bh * uy, 10, 10, 0.0008); put(dots, k, bx + bw * ux, by + bh * uy, 6.4, 6.4, 0.002); k += 1; }

        // 插入点：打字的时候亮着，最后那句也有它
        const blink = Math.sin(t * 9) > -0.35, writing = typing && t < TIMES.loose + 0.5, [cx, cy] = on(inkEnd + 5, title.y - title.size * 0.36), saying = t > TIMES.say - 0.4;
        const said = say.filter((_, i) => t > TIMES.say + i * SLAM + 0.08).length, sayX = sayLeft + (said ? (say[said - 1]!.at[0] + say[said - 1]!.size[0] / 2 + 0.1) * big : 0);
        if (saying) caret.place(0, blink || t < TIMES.say + 0.9 ? [sayX + 0.03, sayFoot + 0.41 * big, sayAt] : NONE, blink || t < TIMES.say + 0.9 ? [0.018, 0.86 * big, 0.05] : NONE);
        else caret.place(0, writing && blink ? [cx, cy, 0.003] : NONE, writing && blink ? [2.6 * unit, title.size * 1.12 * unit, 0.004] : NONE);

        // 光标：先照表走，再捏住柱子顶往上拽，跟着弹出画面，最后从天上掉下来插在地上
        const held = ease(TIMES.pick + 0.06, TIMES.grab, t), free = on(pointX(t), pointY(t)), press = 1 - 0.13 * [TIMES.mark, TIMES.pick, TIMES.grab].reduce((sum, at) => sum + Math.exp(-(((t - at) / 0.05) ** 2)), 0), size = (frame === 'landscape' ? 2.15 : 2.5) * unit;
        const grip = on(barX, by), here: V3 = [mix(free[0], grip[0], held) + shaken(Math.min(t, TIMES.snap - 0.01)) * 0.8, mix(free[1], grip[1], held), mix(0.012, 0.05, held)], late = t - TIMES.stick;
        let at = here, turn: V3 = [0, 0, 0], scale = size * press;
        const flung = t - TIMES.snap;
        if (flung > 0) { at = [here[0] + 1.5 * flung, on(0, chart.base)[1] + parts.pushed(TIMES.snap - 0.001)[0] + 8 * flung - 2.5 * flung * flung, 0.06 + 1.2 * flung]; turn = [2 * flung, 3 * flung, -11 * flung]; }
        if (flung > 1.2) { const s = Math.max(0, -late), wobble = late > 0 ? 0.34 * Math.sin(late * 24) * Math.exp(-late * 4.2) : 0; at = [print.drop[0], 9 * s * s + 1.5 * s - 0.03, print.drop[1]]; turn = [0, -0.62, Math.PI + 0.45 + wobble]; scale = late < -0.75 ? 0 : size * print.drop[2]; }
        for (const one of [rim, heart]) one.place(0, at, [scale, scale, scale], turn);

        // 最后那句：一个字一下，从上面砸到位
        say.forEach(({at: [x, y]}, i) => { const s = t - TIMES.say - i * SLAM, d = clamp01(s / LAND), b = Math.max(0, s - LAND), squash = s > LAND ? 1 - 0.16 * Math.exp(-b * 11) * Math.cos(b * 30) : 1; blocks[i]!.place(0, s <= 0 ? NONE : [sayLeft + x * big, sayFoot + y * big * squash + 1.3 * (1 - d * d), sayAt], s <= 0 ? NONE : [big, big * squash, big], [0, 0.1, 0]); });

        for (const one of solid) one.commit();
        dust.update(t);
        shadow.refresh([0, 0.7, -0.5 - 4 * ease(TIMES.snap, TIMES.down + 0.6, t) * (1 - ease(TIMES.stick - 1, TIMES.stick, t))]);
      },
      resize: floor.setSize,
      dispose() { for (const one of trash) one.dispose(); },
    };
  },
});

/** 八根柱子拼成一件：脚在 0，头在 1，正面贴着 z = 0，往后厚 deep。aBar 是第几根 */
function barsOf(three: typeof THREE, xs: number[], wide: number, deep: number) {
  const r = 0.005, half = wide / 2 - r, shape = new three.Shape([new three.Vector2(-half, r), new three.Vector2(half, r), new three.Vector2(half, 1 - r), new three.Vector2(-half, 1 - r)]);
  const one = new three.ExtrudeGeometry(shape, {depth: deep - 2 * r, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 3}).translate(0, 0, r - deep), [place, normal] = [one.getAttribute('position'), one.getAttribute('normal')];
  const [at, out, bar]: number[][] = [[], [], []];
  xs.forEach((x, i) => { for (let k = 0; k < place.count; k += 1) { at!.push(place.getX(k) + x, place.getY(k), place.getZ(k)); out!.push(normal.getX(k), normal.getY(k), normal.getZ(k)); bar!.push(i); } });
  one.dispose();
  const geometry = new three.BufferGeometry();
  for (const [name, list, many] of [['position', at, 3], ['normal', out, 3], ['aBar', bar, 1]] as const) geometry.setAttribute(name, new three.Float32BufferAttribute(list!, many));
  return geometry;
}
/** 一根还没有形状的管子：x 是走到几成，y、z 是绕着它的一圈。两头各封一个盖，盖上的点 z 写成 ±2 */
function tubeOf(three: typeof THREE, long: number, round: number) {
  const place: number[] = [], faces: number[] = [];
  for (let i = 0; i <= long; i += 1) for (let k = 0; k <= round; k += 1) { const a = (k / round) * Math.PI * 2; place.push(i / long, Math.cos(a), Math.sin(a)); }
  for (let i = 0; i < long; i += 1) for (let k = 0; k < round; k += 1) { const a = i * (round + 1) + k, b = a + round + 1; faces.push(a, a + 1, b, b, a + 1, b + 1); }
  for (const [u, z] of [[0, -2], [1, 2]] as const) { const hub = place.length / 3, ring = u * long * (round + 1); place.push(u, 0, z); for (let k = 0; k < round; k += 1) faces.push(...(u ? [hub, ring + k, ring + k + 1] : [hub, ring + k + 1, ring + k])); }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(place, 3));
  geometry.setAttribute('normal', new three.Float32BufferAttribute(new Float32Array(place.length), 3));
  geometry.setIndex(faces);
  return geometry;
}

export const report = make;
export const world = make('landscape');
