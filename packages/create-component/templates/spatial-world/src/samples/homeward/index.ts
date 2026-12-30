/**
 * 回家：同一个词，一路上换了十身衣服。车票上印的、站台翻牌翻出来的、车厢里亮着的、车窗雾气上手指写的、路牌、雪地里踩的、霓虹灯、一扇扇窗、十字绣。越换越快，最后碎成一地红纸，飞回来拼好，等最后一片到了，朝着镜头炸开。
 *
 * 适合：一个词、一个名字、一个数要让人记住；换季、过年、品牌的一句话；讲一件事在不同的人那里是什么样子。
 * 别用：词还没讲清楚的时候。先让人知道它说的是什么，再给它换衣服。
 *
 * 几个亮点，都能单独拿走：
 *   词不动，世界在换     字一直待在原来的地方，四个角框住它。看的人不用找，只看它这回是拿什么做的
 *   换法各有来由         翻牌是翻过来的，灯是一列列点亮的，雾是哈上去的，路牌是雨刮刮出来的，雪是堆上来的。没有一次是硬切，见 suits.ts 的 fresh
 *   越换越快，再停住     第一身一秒七，往后越来越短，最短也留八成秒，够看清一眼。快到顶的时候忽然碎开，慢下来
 *   每一身自己会动       印、翻、亮、写、踩、闪、绣，都在自己那一秒里做完。换上去就不动的那种，换十次也没意思
 *   差最后一片           红纸拼回来了，还空着一小块。半秒以后那一片才到，嗒的一声，这才炸
 *   炸开以后有个去处     最大的一片直冲镜头，把画面盖成一片红。下一段从这片红纸上接着讲
 *
 * 换成别的词：改 WORDS 里的两个字，再到 strokes.ts 的 STROKES 里写上它的笔画。少几身、换个次序，改 SUITS。
 */
import {cinema, grades} from '../../stage/cinema';
import {clamp01, curve, ease, hex, mix, seededRandom, type V3} from '../../stage/maths';
import {createShadow, createSolids} from '../../stage/solids';
import {faceOf} from '../../stage/text';
import {sunAt} from '../../stage/timeline';
import type {Grade, Light, Moment, Path, World} from '../../stage/types';
import {bonesOf, wordMaps, type Bone, type Seat, type Spot} from './strokes';
import {WALL_DECLARE, WALL_SURFACE} from './suits';

// ------------------------------------------------------------ 可以调的
type Frame = 'landscape' | 'portrait';
const WORDS = {first: '回', last: '家'};
/** 十身的先后。from 是第几秒开始换上，takes 是换多久，corner 是四个角的颜色：白底用墨色，黑底用白色 */
const SUITS = [
  {name: '车票', from: 0, takes: 0, corner: '#23262e'}, {name: '翻牌', from: 1.75, takes: 0, corner: '#ffffff'}, {name: '点阵屏', from: 3.1, takes: 0.36, corner: '#ffffff'},
  {name: '起雾的车窗', from: 4.1, takes: 0.42, corner: '#ffffff'}, {name: '路牌', from: 5.32, takes: 0.32, corner: '#ffffff'}, {name: '雪地', from: 6.2, takes: 0.4, corner: '#20283a'},
  {name: '霓虹灯', from: 7.12, takes: 0.26, corner: '#ffffff'}, {name: '亮灯的窗', from: 7.94, takes: 0.3, corner: '#ffffff'}, {name: '十字绣', from: 8.74, takes: 0.3, corner: '#6b1016'},
] as const;
/** 碎开、往回收、拼好、最后一片到、炸开、盖满 */
const TIMES = {shatter: 9.75, gather: 10.3, whole: 11.1, last: 11.58, blast: 12.1, cover: 12.92, end: 13.7};
const BITS = 5600;

const partsOf = (frame: Frame) => {
  const tall = frame === 'portrait', seats: Seat[] = [{char: WORDS.first, at: tall ? [0, 0.56] : [-0.56, 0]}, {char: WORDS.last, at: tall ? [0, -0.56] : [0.56, 0]}];
  const page: Spot = tall ? [1.6, 2.66] : [2.66, 1.6];
  return {tall, seats, page, note: (tall ? [2.8, 4.6] : [4.6, 2.8]) as Spot, corner: (tall ? [0.74, 1.3] : [1.3, 0.72]) as Spot, far: tall ? 4.25 : 3.3, fov: tall ? 40 : 34};
};

const air = {haze: 0, veil: 0, disc: 0, stars: 0};
/** 最后那一面白墙前的太阳。前八身自己带灯，不受它管 */
const light: Light = {sun: sunAt(40, -138), sunColor: [3, 2.65, 2.2], zenith: [0.5, 0.62, 0.86], mid: [0.58, 0.67, 0.84], horizon: [0.66, 0.67, 0.7], glow: [0, 0, 0], fog: 0, shade: [0.5, 0.58, 0.74], bounce: [0.5, 0.48, 0.46]};
const GRADE: Grade = {...grades.day, exposure: 0.82, vignette: 0.26, bloom: 0.3, bloomFrom: 1.9};
const at = (seconds: number): Moment => ['way', 0, seconds];

/** 每换一身，镜头跟着往前一顶，马上回来 */
const nudge = (t: number) => SUITS.reduce((sum, {from}) => { const s = t - from; return s <= 0 || !from ? sum : sum + (1 - Math.exp(-s * 34)) * Math.exp(-s * 6.5); }, 0);

/** 小字。一张是车票上的、翻牌小格里的、路牌上的拼音，另一张是翻牌先翻过的两个地名。各占一个颜色，叠在一张图里 */
function noted(frame: Frame, which: 'a' | 'b') {
  const {tall, note: [wide, high], seats, page} = partsOf(frame), dense = 440, canvas = document.createElement('canvas');
  Object.assign(canvas, {width: Math.round(wide * dense), height: Math.round(high * dense)});
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#000'; pen.fillRect(0, 0, canvas.width, canvas.height); pen.globalCompositeOperation = 'lighter';
  const write = (text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = 500) => {
    Object.assign(pen, {font: faceOf('sans', weight, size * dense), fillStyle: color, textAlign: align, textBaseline: 'middle'}); pen.fillText(text, (x + wide / 2) * dense, (high / 2 - y) * dense);
  };
  const top = page[1] / 2;
  if (which === 'a') {
    const edge = tall ? -0.66 : -1.42, right = -edge;
    write(tall ? '二等座  08 车 05A' : '2 月 16 日 08:05 开', edge, top + 0.045, 0.078, '#f00'); write(tall ? '08:05 开' : '08 车 05A  二等座', right, top + 0.045, 0.078, '#f00', 'right');
    write('限乘当日当次车', edge, -top - 0.035, 0.062, '#f00'); write('检票口 7', right, -top - 0.035, 0.062, '#f00', 'right');
    const [cw, ch] = [0.3733, 0.4133], rows: [string, number][] = tall ? [['08:05', 1.24 + ch / 2], ['检票口7', -1.24 - ch / 2]] : [['G72 8:05', 0.62 + ch / 2], ['检票口7 正点', -0.62 - ch / 2]];
    for (const [text, y] of rows) [...text].forEach((char, i) => write(char, (i - (text.length - 1) / 2) * cw, y - 0.01, 0.25, '#0f0', 'center', 700));
    write(tall ? 'HUIJIA' : 'HUIJIA  LU', 0, tall ? -1.19 : -0.655, tall ? 0.13 : 0.14, '#00f', 'center', 700);
  } else {
    for (const [text, color] of [['上海', '#f00'], ['北京', '#0f0']] as const) [...text].forEach((char, i) => write(char, seats[i]!.at[0], seats[i]!.at[1] - 0.02, 0.98, color, 'center', 900));

  }
  return canvas;
}

/** 水从写过的笔画底下往下淌：挑几处往下没有别的笔画接着的 */
function dripsOf(bones: Bone[]) {
  const random = seededRandom(5), lows = bones.filter(({a, b}) => !bones.some(o => (o.a !== a) && Math.min(o.a[1], o.b[1]) < Math.min(a[1], b[1]) - 0.03 && Math.min(o.a[1], o.b[1]) > Math.min(a[1], b[1]) - 0.3 && Math.abs((o.a[0] + o.b[0] - a[0] - b[0]) / 2) < 0.04));
  return Array.from({length: 9}, (_, i) => { const {b, to} = lows[Math.floor(((i + random() * 0.7) / 9) * lows.length)]!; return [b[0], b[1] - 0.035, 0.1 + 0.34 * random() * random(), to]; });
}

type HomePath = Path & {pushAt: (t: number) => number};

const make = (frame: Frame): World<HomePath> => ({
  story: {
    title: '回家', description: '「回家」两个字一路换了十身衣服：车票、翻牌、点阵屏、车窗、路牌、雪地、霓虹、亮灯的窗、十字绣，最后是一地红纸，拼回来，朝镜头炸开。', frame,
    beats: [{id: 'way', seconds: 9.75, label: '同一个词换了九身衣服，越换越快'}, {id: 'break', seconds: 2.35, label: '碎成红纸，又飞回来拼好，等最后一片'}, {id: 'burst', seconds: 1.6, label: '朝镜头炸开，一片红纸盖满画面'}],
    words: WORDS, narration: [],
    // 每一身有自己的声音，都落在它动的那一下；换上去的同时叮一声，一声比一声高。碎开以后忽然安静，只剩纸在飘；最后一片嗒地贴上，停一口气，再炸
    sound: {
      spaces: [{from: at(0), kind: 'ear'}, {from: at(SUITS[1].from), kind: 'hall'}, {from: at(SUITS[2].from), kind: 'cabin'}, {from: at(SUITS[4].from), kind: 'field'}, {from: at(SUITS[8].from), kind: 'ear'}, {from: at(TIMES.blast), kind: 'field'}],
      layers: [
        {kind: 'room', from: at(0), to: at(SUITS[1].from), gain: 0.3}, {kind: 'hum', from: at(SUITS[2].from), to: at(SUITS[3].from), gain: 0.22}, {kind: 'rumble', from: at(SUITS[2].from), to: at(SUITS[4].from), gain: [0.22, 0.4]},
        {kind: 'birds', from: at(SUITS[4].from), to: at(SUITS[5].from), gain: 0.5}, {kind: 'wind', from: at(SUITS[5].from), to: at(SUITS[6].from), gain: 0.32}, {kind: 'hum', from: at(SUITS[6].from), to: at(SUITS[7].from), gain: 0.5}, {kind: 'sewing', from: at(SUITS[8].from), to: at(TIMES.shatter), gain: 0.34},
        {kind: 'flutter', from: at(TIMES.shatter), to: at(TIMES.whole), gain: [0.6, 0.2]}, {kind: 'birds', from: at(TIMES.blast + 0.5), to: at(TIMES.end), gain: 0.2},
      ],
      hits: [
        ...SUITS.slice(1).map(({from}, i) => ({kind: 'tine' as const, at: at(from + 0.05), gain: 0.34 + 0.02 * i, note: 392 * 1.07 ** i})),
        ...Array.from({length: 26}, (_, i) => ({kind: 'flick' as const, at: at(SUITS[1].from + 0.04 + 0.8 * (i / 26) ** 0.9), gain: 0.75 - 0.012 * i, pan: ((i * 0.618) % 1) * 1.4 - 0.7})), ...[0.23, 0.46, 0.69, 0.83].map((s, i) => ({kind: 'tile' as const, at: at(SUITS[1].from + s), gain: 0.35 + 0.08 * i, size: 0.12})),
        {kind: 'click', at: at(SUITS[2].from), gain: 0.6}, {kind: 'breath', at: at(SUITS[3].from + 0.02), gain: 0.5}, {kind: 'slide', at: at(SUITS[3].from + 0.1), gain: 0.3}, {kind: 'swish', at: at(SUITS[4].from + 0.14), gain: 0.7}, {kind: 'knock', at: at(SUITS[4].from + 0.32), gain: 0.45, size: 0.3},
        {kind: 'whoosh', at: at(SUITS[5].from + 0.12), gain: 0.4}, ...[0.12, 0.24, 0.37, 0.49, 0.61].map(s => ({kind: 'squeeze' as const, at: at(SUITS[5].from + s), gain: 0.42, size: 0.3})),
        ...[0.05, 0.17, 0.3].map((s, i) => ({kind: 'click' as const, at: at(SUITS[6].from + s), gain: 0.5 + 0.15 * i})), {kind: 'cloth', at: at(SUITS[8].from), gain: 0.4},
        {kind: 'rip', at: at(TIMES.shatter), gain: 0.7}, {kind: 'whoosh', at: at(TIMES.shatter + 0.08), gain: 0.7}, {kind: 'riser', at: at(TIMES.whole), gain: 0.4}, {kind: 'smooth', at: at(TIMES.whole - 0.3), gain: 0.3},
        {kind: 'tile', at: at(TIMES.last), gain: 0.8, size: 0.05}, {kind: 'tine', at: at(TIMES.last), gain: 0.5, note: 784},
        {kind: 'boom', at: at(TIMES.blast), gain: 0.8, size: 5}, {kind: 'drum', at: at(TIMES.blast), gain: 0.9}, {kind: 'whoosh', at: at(TIMES.blast + 0.2), gain: 0.9},
        ...Array.from({length: 30}, (_, i) => ({kind: 'peg' as const, at: at(TIMES.blast + 0.03 + 1.1 * (i / 30) ** 1.5 + 0.02 * ((i * 0.618) % 1)), gain: 0.75 - 0.018 * i})),
        {kind: 'paper', at: at(TIMES.cover - 0.1), gain: 0.8}, ...[196, 293.7, 392, 493.9].map((note, i) => ({kind: 'piano' as const, at: at(TIMES.cover + i * 0.05), gain: 0.42, note})),
      ],
      sprinkles: [{kind: 'ticks', from: at(0.02), to: at(0.86), perSecond: 34, gain: 0.5}, {kind: 'ticks', from: at(SUITS[7].from), to: at(SUITS[7].from + 0.5), perSecond: 30, gain: 0.5}, {kind: 'sand', from: at(SUITS[5].from), to: at(SUITS[6].from), perSecond: 16, gain: 0.3}],
      pads: [{from: at(TIMES.shatter), to: at(TIMES.end), notes: [98, 196, 293.7], gain: 0.12}],
    },
  },
  fonts: ['title.woff2'],
  air,
  look: cinema<HomePath>({grade: GRADE, air}),
  createPath(timeline) {
    const {far, fov, tall} = partsOf(frame), yaw = curve([0, 2.6, 5.4, 8.4, 9.75, 11.3, 12.2, 13.7], [-0.27, 0.02, 0.27, 0.04, -0.16, -0.25, -0.17, -0.1]), lift = curve([0, 3.5, 7, 10, 13.7], [0.05, -0.06, 0.1, -0.03, 0.02]), back = curve([0, 1.75, 5, 9.6, 10.35, 11.5, 12.1, 12.6, 13.7], [0.93, 1, 0.98, 0.92, 1.12, 1.02, 0.96, 1.03, 1.03]);
    const pushAt = (t: number) => 1 - 0.05 * nudge(t), shake = (t: number) => { const s = t - TIMES.blast; return s < 0 ? 0 : 0.022 * Math.exp(-s * 5); };
    return {
      timeline, lightAt: () => light, pushAt,
      cameraAt(t) {
        const [a, b, d] = [yaw(t), lift(t), far * back(t) * pushAt(t)], k = shake(t), eye: V3 = [Math.sin(a) * Math.cos(b) * d, Math.sin(b) * d + k * Math.sin(t * 71), Math.cos(a) * Math.cos(b) * d];
        return {eye, look: [k * Math.sin(t * 83), tall ? -0.02 : -0.03, 0], fov, up: [0, 1, 0]};
      },
    };
  },
  build(stage) {
    const {three} = stage, {tall, seats, page, note, corner} = partsOf(frame), bones = bonesOf(seats), maps = wordMaps(three, seats, page, bones), random = seededRandom(77);
    const trash: {dispose(): void}[] = [maps.word, maps.steps], keep = <T extends {dispose(): void}>(one: T) => { trash.push(one); return one; };
    const small = (which: 'a' | 'b') => keep(Object.assign(new three.CanvasTexture(noted(frame, which)), {anisotropy: 8}));

    // ---- 一面墙，十身衣服都在它的着色器里
    const suits = new three.Vector2(1, 1), ages = new three.Vector2(), wall = keep(createSolids(stage, {
      geometry: new three.PlaneGeometry(16, 12), color: [1, 1, 1], roughness: 1, gloss: 0, detail: 0, declare: WALL_DECLARE, surface: WALL_SURFACE,
      uniforms: {
        uWord: {value: maps.word}, uSteps: {value: maps.steps}, uNoteA: {value: small('a')}, uNoteB: {value: small('b')}, uPage: {value: new three.Vector2(...page)}, uNoteSize: {value: new three.Vector2(...note)}, uAges: {value: ages}, uSuits: {value: suits}, uWipe: {value: 1}, uTall: {value: tall ? 1 : 0},
        uBig: {value: new three.Vector4(tall ? 0.56 : 1.12, tall ? 1.24 : 0.62, 0.56, 0.62)}, uDrips: {value: dripsOf(bones).map(one => new three.Vector4(...one))},
      },
    }));

    // ---- 四个角
    const ink = new three.Vector3(1, 1, 1), corners = keep(createSolids(stage, {geometry: new three.BoxGeometry(1, 1, 1), count: 8, color: [0, 0, 0], roughness: 1, gloss: 0, detail: 0, uniforms: {uInk: {value: ink}}, declare: 'uniform vec3 uInk;', surface: 'glow = uInk;'}));

    // ---- 红纸屑。每一片：家在哪、怎么卷、朝哪飞
    type Bit = {home: V3; size: number; out: V3; spin: V3; rest: V3; late: number; rush: number; wide: Spot};
    const bits: Bit[] = [], odd = new Float32Array(BITS * 3);
    for (let i = 0; bits.length < BITS; i += 1) {
      const x = (random() - 0.5) * page[0], y = (random() - 0.5) * page[1], deep = maps.inside(x, y);
      if (deep < 0.006) continue;
      const k = bits.length, layer = random(), turn = random() * 6.28, far = 0.35 + random() ** 1.6 * 1.25;
      odd.set([random(), random(), random()], k * 3);
      bits.push({
        home: [x, y, 0.012 + 0.07 * layer * Math.min(1, deep / 0.05)], size: mix(0.026, 0.07, random() ** 2) * Math.min(1, 0.55 + deep / 0.06), rest: [(random() - 0.5) * 1.1, (random() - 0.5) * 1.1, random() * 6.28], late: random(),
        out: [x * 0.55 + Math.cos(turn) * far * 0.75, y * 0.55 + Math.sin(turn) * far * 0.62, 0.15 + random() ** 1.4 * 1.35], spin: [(random() - 0.5) * 14, (random() - 0.5) * 14, (random() - 0.5) * 9], rush: 0.5 + random() ** 2 * 2.4, wide: [(random() - 0.5) * 2, (random() - 0.5) * 2],
      });
    }
    const leaf = (w: number, h: number) => new three.PlaneGeometry(1, 0.62, w, h), scrap = leaf(5, 2);
    scrap.setAttribute('aOdd', new three.InstancedBufferAttribute(odd, 3));
    const RED = /* glsl */ `
      { float back_ = gl_FrontFacing ? 0. : 1.; vec4 f = noiseOn(vec3(vLocal.xy*uFine, vPick.x*9.), vec3(0., 0., 1.));
        albedo = mix(vec3(.37, .004, .008), vec3(.50, .10, .08), back_)*(1. - .3*uTorn + (.3 + .3*uTorn)*(f.b - .2))*(.8 + .4*vPick.y); rough = .5 + .4*back_ + .1*f.g;
        float torn = max(abs(vLocal.x)*2., abs(vLocal.y)*3.22) + (f.r - .5)*.25; albedo = mix(albedo, vec3(.66, .28, .22), smoothstep(.90, 1.02, torn)*uTorn);
        n = normalize(n + (f.gbr - .5)*(.1 + .3*uTorn)); }`;
    const confetti = keep(createSolids(stage, {
      geometry: scrap, count: BITS, color: [0.6, 0.01, 0.015], thin: true, through: [0.42, 0.012, 0.01], soft: 0.2, detail: 0, uniforms: {uFine: {value: 0.8}, uTorn: {value: 1}}, declare: 'uniform float uFine, uTorn;',
      warp: 'void warp(inout vec3 p, inout vec3 n){ float bend = (aOdd.x - .25)*2.6, a = p.x*bend; bend = abs(bend) < .02 ? .02 : bend; p.y += (aOdd.y - .5)*.4*p.x; p.z = (1. - cos(a))/bend; p.x = sin(a)/bend; n = vec3(-sin(a), 0., cos(a)); }',
      surface: RED,
    }));
    // 最大的那片是洒金的红纸，对折过两回，折痕还在
    const curl = {value: 1}, sheet = keep(createSolids(stage, {
      geometry: leaf(48, 30), color: [0.33, 0.004, 0.008], thin: true, through: [0.30, 0.008, 0.006], soft: 0.2, detail: 0, roughness: 0.62, uniforms: {uCurl: curl},
      warp: 'uniform float uCurl; void warp(inout vec3 p, inout vec3 n){ float bend = uCurl*2.2 + .001, a = p.x*bend + p.y*bend*.4; p.z = (1. - cos(a))/bend; p.x = (sin(a) - p.y*bend*.4)/bend; n = normalize(vec3(-sin(a), -sin(a)*.4, 1.)); }',
      surface: /* glsl */ `{
        vec2 p = vLocal.xy; vec4 f = noiseOn(vec3(p*9., 0.), vec3(0., 0., 1.)), g = noiseOn(vec3(p.x*7. + p.y*3., p.y*46. - p.x*9., .5), vec3(0., 0., 1.));
        albedo *= .86 + .22*f.b + .16*(g.g - .5); vec2 fold = p - vec2(.062, -.028) + .004*(f.rg - .5), near = exp(-abs(fold)/.0035);
        albedo = mix(albedo, vec3(.52, .07, .05), .55*max(near.x, near.y)*smoothstep(.2, .6, f.r)); n = normalize(n + vec3(sign(fold)*.10*exp(-abs(fold)/.06), 0.) + vec3((f.gb - .5)*.12 + (g.rg - .5)*.10, 0.));
        for (int i = 0; i < 2; i++) { float s = i == 0 ? 34. : 92.; vec2 q = p*s + float(i)*7.3, id = floor(q); vec3 d = dice(id + float(i)*31.), e = dice(id + 57.); vec2 r = fract(q) - .5 - (d.xy - .5)*.5; float a = e.x*6.28;
          r = mat2(cos(a), sin(a), -sin(a), cos(a))*r; float leaf = max(abs(r.x)*(1. + e.y), abs(r.y)*1.3 + r.x*.35*e.z), w = fwidth(q.x)*.8 + .01, on_ = step(i == 0 ? .74 : .80, d.z)*smoothstep(.20 + w, .20 - w, leaf);
          albedo = mix(albedo, vec3(.86, .52, .17), on_); metal = max(metal, on_); rough = mix(rough, .30 + .2*e.y, on_); n = normalize(n + vec3((e.xy - .5)*.5*on_, 0.)); }
      }`,
    }));
    const shadow = keep(createShadow(stage, [confetti, sheet], {center: [0, 0, 0.3], reach: tall ? 2 : 1.9, away: 8, size: 2048, soft: 0.05}));
    shadow.cover(wall, confetti, sheet);
    const NONE: V3 = [0, 0, 0], q = new three.Quaternion(), lookAt = new three.Matrix4(), turned = new three.Euler();
    const last = bits.reduce((best, bit, i) => Math.hypot(bit.home[0] - seats[1]!.at[0] - 0.24, bit.home[1] - seats[1]!.at[1] + 0.27) < Math.hypot(bits[best]!.home[0] - seats[1]!.at[0] - 0.24, bits[best]!.home[1] - seats[1]!.at[1] + 0.27) ? i : best, 0), gap = bits[last]!.home;
    // 迟到的那一片：比别的大一圈，从镜头边上晃晃悠悠过来，平平地贴上
    Object.assign(bits[last]!, {size: 0.15, rest: [0.08, -0.12, 0.35], out: [0.62, 0.42, 1.25], spin: [7, -9, 5]} satisfies Partial<Bit>);
    gap[2] = 0.075;

    return {
      objects: [shadow.mesh, wall.mesh, corners.mesh, confetti.mesh, sheet.mesh],
      update(path, t) {
        // 现在穿的是第几身，新的换上来几成
        let on = SUITS.length - 1;
        while (on > 0 && t < SUITS[on]!.from) on -= 1;
        const suit = SUITS[on]!, before = SUITS[Math.max(0, on - 1)]!, white = ease(TIMES.shatter, TIMES.shatter + 0.34, t);
        let [old, now, u] = [on, on + 1, suit.takes ? clamp01((t - suit.from) / suit.takes) : 1];
        if (u >= 1 && now !== 2) old = now;
        ages.set(t - before.from, t - suit.from);
        if (old === now) ages.x = ages.y;
        if (white > 0) { old = 9; now = 10; u = white; ages.x = t - suit.from; }
        suits.set(Math.max(1, old), now); wall.uniforms.uWipe!.value = u;
        wall.place(0, [0, 0, 0]);

        // 四个角：每换一身弹一下，炸的时候一起飞走
        const punch = 1 + 0.045 * nudge(t) + 0.004 * Math.sin(t * 7), gone = clamp01((t - TIMES.blast) / 0.5), shade_ = hex(t > TIMES.shatter + 0.15 ? '#23262e' : suit.corner);
        ink.set(...shade_).multiplyScalar(shade_[0] > 0.5 ? 1.3 : 1);
        for (let i = 0; i < 4; i += 1) {
          const [sx, sy] = [i & 1 ? 1 : -1, i & 2 ? 1 : -1], grown = punch + 1.6 * gone ** 1.4, cx = sx * corner[0] * grown, cy = sy * corner[1] * grown, z = 0.16 + 2.2 * gone ** 1.7, long = 0.13, thick = 0.0085;
          corners.place(i * 2, [cx - (sx * long) / 2, cy, z], [long, thick, thick]); corners.place(i * 2 + 1, [cx, cy - (sy * long) / 2, z], [thick, long + thick, thick]);
        }

        // 纸屑：碎开，悬一下，拼回来，再炸
        const s = t - TIMES.shatter, fly = t - TIMES.blast;
        if (s >= 0) bits.forEach(({home: [x, y, z], size, out, spin, rest, late, rush, wide}, i) => {
          const missing = i !== last && Math.hypot(x - gap[0], (y - gap[1]) * 1.3) < 0.078, own = i === last, away = 1 - Math.exp(-s * 5.5), start = own ? TIMES.last - 0.8 : TIMES.gather + 0.34 * late, k = clamp01((t - start) / (own ? 0.8 : 0.46)), home_ = own ? k ** 1.7 * (2.7 - 1.7 * k) : 1 - (1 - k) ** 4, loose = away * (1 - home_), sway = loose * 0.05;
          const twirl = loose * (1 - home_), a = 2.2 * loose * home_;
          let [px, py, pz] = [x + (out[0] * Math.cos(a) - out[1] * Math.sin(a)) * loose + sway * Math.sin(t * 3 + i), y + (out[1] * Math.cos(a) + out[0] * Math.sin(a)) * loose - 0.10 * loose * s, z + out[2] * loose];
          let turnX = rest[0] + spin[0] * twirl * (0.35 + s * 0.4), turnY = rest[1] + spin[1] * twirl * (0.35 + s * 0.4), turnZ = rest[2] + spin[2] * twirl * 0.4, big = size;
          if (missing && t < TIMES.blast) big = 0;
          if (fly > 0) { const f = fly, e = f * f * (1.2 + 5 * f); px += (x * 1.1 + wide[0] * 0.8) * e * rush * 0.5; py += (y * 1.1 + wide[1] * 0.6) * e * rush * 0.5 - f * f * 0.5; pz += e * rush * 1.35; turnX += spin[0] * f * 1.3; turnY += spin[1] * f * 1.3; turnZ += spin[2] * f; }
          confetti.place(i, big ? [px, py, pz] : NONE, [big, big, big], [turnX, turnY, turnZ]);
        });
        confetti.mesh.visible = s >= 0;

        // 最大的一片直冲镜头，翻着翻着把画面盖满
        const pose = path.cameraAt(t), c = clamp01(fly / (TIMES.cover - TIMES.blast)), near = c ** 2.2, eye = new three.Vector3(...pose.eye), look = new three.Vector3(...pose.look), ahead = look.clone().sub(eye).normalize();
        sheet.mesh.visible = fly > 0;
        if (fly > 0) {
          const goal = eye.clone().addScaledVector(ahead, 0.42), place = new three.Vector3(gap[0], gap[1], 0.08).lerp(goal, near);
          q.setFromRotationMatrix(lookAt.lookAt(eye, look, new three.Vector3(0, 1, 0))); q.multiply(new three.Quaternion().setFromEuler(turned.set(-5.2 * (1 - near), 7.4 * (1 - near) + 0.05 * Math.sin(t * 2), (tall ? 1.57 : 0.12) + 2.1 * (1 - near))));
          turned.setFromQuaternion(q); const size = mix(0.12, tall ? 0.95 : 0.8, ease(0, 0.7, c));
          curl.value = mix(1.3, 0.34, ease(0.3, 1, c)) + 0.05 * Math.sin(t * 5);
          sheet.place(0, place.toArray() as V3, [size, size, size], [turned.x, turned.y, turned.z]);
        }
        for (const one of [wall, corners, confetti, sheet]) one.commit();
        shadow.refresh();
      },
      dispose() { for (const one of trash) one.dispose(); },
    };
  },
});

export const homeward = make;
export const world = make('landscape');
