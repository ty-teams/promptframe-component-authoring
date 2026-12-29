/**
 * 会长大的格子：一张印满格子的纸，日历、棋盘、账本。开头每格一样大，然后每一格照自己的数长大，
 * 小的缩成一团线头，大的把纸撑开、鼓起来，整张纸自己卷成一个螺；最后镜头走进其中一格，那一格就是下一幕的门。
 *
 *   export const year = layCells({columns: 27, rows: 14, cell: [.65, .53], size: i => Math.exp(i*.035), hero: {cell: 185, at: [5.4, .6], high: 3.4}, open: {wide: 16, high: 8.6}});
 *   build 里：const sheet = createCells(stage, year, {text: i => `${i % 31 + 1}`, group: i => Math.floor(i/31)});
 *             const shadow = createShadow(stage, [sheet], {center: [0, 0, 0], reach: 12}); shadow.cover(sheet);
 *   update 里：sheet.set({grow: ease(2, 8, t), open: softEase(20, 24, t), fade: ease(26, 27, t)});
 *   幕表里：  {scene: meadow, enter: {through: {...year.pane, to: 下一幕里的那一块}}}
 *
 * 格子从左上角往下数，数完一列再数右边一列。size 是第 i 格的面积长到几倍，越往后越大；越往后越小的事，倒过来数。
 * 变形是这张纸自己做的，镜头不用追，正对着它慢慢漂就好。
 * 妙处在“大小就是数”：先停两三秒，让人看清每格一样大，再用五六秒一口气长完，中间别停；长完再指给人看哪一格是哪天。
 * 印的东西是算出来的，不是贴图，走得再近线和数字都是利的。近了才看得见的小东西写在 inside 里（一天里的钟点、一格里的麦粒）。
 */
import {createLabels} from './labels';
import {clamp01, curve, mix, type V3} from './maths';
import {frameOfSide} from './road';
import {createSolids} from './solids';
import type {Stage} from './types';

/** 记着半径的那张表有多少格 */
const MANY = 1024;
const f = (n: number) => (Number.isInteger(n) ? `${n}.` : n.toFixed(6));

export function layCells({columns, rows, cell: [wide, high], size, hero, hold = hero.cell, open: opens, margin = [1.5, 1.1], at = [0, 0, 0], face = [0, 0, 1], up}: {
  columns: number; rows: number;
  /** 一格多宽、多高 */ cell: [wide: number, high: number];
  /** 第 i 格的面积长到几倍 */ size(i: number): number;
  /** 长完以后盯着哪一格：它的正中在纸上哪里（往右、往上，离纸的正中多远）、那时有多高、歪几度 */ hero: {cell: number; at: [x: number, y: number]; high: number; tilt?: number};
  /** 长的时候定住哪一格：它走直线、匀着变大，别的围着它动。不写就是 hero 那格 */ hold?: number;
  /** 走进去：那一格打开以后多宽多高，比画面小一圈，at 是它的正中在纸上哪里（往右、往上）；别的格子挤在四边，rim 是左右、上下那两圈各多宽。纸卷过半圈就别用，打开时会翻出背面；不写它，让镜头自己走到那一格跟前，pane 就是那一格 */ open?: {wide: number; high: number; at?: [x: number, y: number]; rim?: [number, number]};
  /** 格子外面还有多宽的纸，按格数。右、下不写就和左、上一样 */ margin?: [left: number, top: number, right?: number, bottom?: number];
  /** 纸的正中在哪、朝哪边、哪边是上 */ at?: V3; face?: V3; up?: V3;
}) {
  // 一列的底接着下一列的顶，所以圈要斜着走这么一点才接得上；step 是每往后一格，半径该长多少
  const lean = wide / (rows * high), step = wide / rows, count = columns * rows, open = opens ?? {wide: wide * columns * 0.9, high: high * rows * 1.1}, rim = open.rim ?? [wide * 3, high * 2.6], [ox, oy] = open.at ?? [0, 0], [ml, mt, mr = ml, mb = mt] = margin;
  const [left, right, top, bottom] = [-ml, columns + mr, -mt, rows + mb], first = rows * left + top, tick = (rows * right + bottom - first) / (MANY - 1);
  const rank = (i: number) => i + (rows + 1) / 2, spotOf = (i: number): [number, number] => [Math.floor(i / rows) + 0.5, (i % rows) + 0.5];
  const logs = Array.from({length: count}, (_, i) => Math.log(Math.max(1e-4, size(i)))), inner = curve(logs.map((_, i) => rank(i)), logs), last = count - 1;
  const [head, tail] = [(logs[Math.min(rows, last)]! - logs[0]!) / rows, (logs[last]! - logs[Math.max(0, last - rows)]!) / rows];
  const log = Array.from({length: MANY}, (_, k) => {
    const place = first + k * tick;
    return place < rank(0) ? logs[0]! + (place - rank(0)) * head : place > rank(last) ? logs[last]! + (place - rank(last)) * tail : inner(place);
  });
  // 按从头到主角平均长多快来卷，格子才不会被拉扁
  const pace = Math.max(1e-4, (logs[hero.cell]! - logs[0]!) / Math.max(1, hero.cell)), [hx, hy] = spotOf(hold);
  const table = new Float32Array(MANY * 2), total = new Float64Array(MANY);
  let bent = -1, bend = 0, pole = 0, dense = 0;
  /** 长到 grow 时每一处的半径。面积照数长：半径长多快乘上这一圈多长，正好是那个数 */
  const roll = (grow: number) => {
    const much = Math.max(grow, 0.0025);
    if (much === bent) return;
    bent = much;
    bend = (much * pace * rows) / (2 * wide);
    for (let k = 1; k < MANY; k += 1) {
      const a = much * (log[k - 1]! - log[0]!), b = much * (log[k]! - log[0]!), d = b - a;
      total[k] = total[k - 1]! + step * tick * (Math.abs(d) < 1e-6 ? Math.exp(a) : (Math.exp(b) - Math.exp(a)) / d);
    }
    const at_ = (rank(hold) - first) / tick, k = Math.floor(at_), held = mix(total[k]!, total[k + 1]!, at_ - k), long = Math.sqrt(1 + 2 * bend * held);
    pole = long / bend;
    dense = Math.exp(much * (mix(log[k]!, log[k + 1]!, at_ - k) - log[0]!)) / long;
    for (let i = 0; i < MANY; i += 1) {
      const here = Math.sqrt(1 + 2 * bend * total[i]!);
      table[i * 2] = (2 * (total[i]! - held)) / (here + long);
      table[i * 2 + 1] = (Math.exp(much * (log[i]! - log[0]!)) / here) * step;
    }
  };
  /** 摊在圆上的位置，定住的那格是原点 */
  const ring = (x: number, y: number): [number, number, number] => {
    const place = Math.min(MANY - 1.001, Math.max(0, (rows * x + y - first) / tick)), k = Math.floor(place), u = place - k, r = mix(table[k * 2]!, table[k * 2 + 2]!, u * u * (3 - 2 * u)) + tick * u * (1 - u) * (table[k * 2 + 1]! * (1 - u) - table[k * 2 + 3]! * u);
    const turn = bend * ((y - hy) * high - lean * wide * (x - hx)), s = Math.sin(turn / 2);
    return [r - 2 * (r + pole) * s * s, (r + pole) * Math.sin(turn), turn];
  };
  const spin = (big: number, turn: number) => {
    const k = big / (1 + lean * lean), [c, s] = [Math.cos(turn) * k, Math.sin(turn) * k];
    return [c - s * lean, -c * lean - s, s + c * lean, c - s * lean];
  };
  // 长完的样子由主角那格定：多高、歪几度、正中在哪
  roll(1);
  const [cx, cy] = spotOf(hero.cell), [ex, ey, et] = ring(cx, cy), big = hero.high / (high * bend * Math.hypot(ex + pole, ey)), turned = ((hero.tilt ?? 0) * Math.PI) / 180 - et, m = spin(big, turned);
  const finish = {scale: Math.log(big * dense), move: [hero.at[0] - m[0]! * ex - m[1]! * ey, -hero.at[1] - m[2]! * ex - m[3]! * ey]}, start = [wide * (hx - columns / 2), high * (hy - rows / 2)];
  // 长完以后那一格多宽：越靠外的格子越细高，不是平铺时的比例。它歪着，门也跟着歪
  const [east, west] = [ring(cx + 0.5, cy), ring(cx - 0.5, cy)], broad = big * Math.hypot(east[0] - west[0], east[1] - west[1]), tip = ((hero.tilt ?? 0) * Math.PI) / 180;
  const state = {turns: [1, 0, 0, 1], move: [0, 0], scale: 1, grow: 0, open: 0};
  const lay = (grow: number, opened = 0) => {
    roll(grow);
    state.scale = Math.exp(finish.scale * grow) / dense;
    state.turns = spin(state.scale, turned * grow);
    state.move = [mix(start[0]!, finish.move[0]!, grow), mix(start[1]!, finish.move[1]!, grow)];
    state.grow = grow;
    state.open = opened;
    return state;
  };
  lay(0);
  const squeeze = (a: number, half: number, edge: number) => { const over = 0.5 * Math.max(0, Math.abs(a) - 0.5); return Math.abs(a) <= 0.5 ? a * 2 * half : Math.sign(a) * (half + (edge * over) / (1 + over)); };
  const axes = frameOfSide({at, face, up, high: 1}), on = (x: number, y: number) => [0, 1, 2].map(i => at[i]! + axes.x[i]! * x + axes.y[i]! * y) as V3;
  return {
    columns, rows, wide, high, hero: hero.cell, table, first, tick, lean, hold: [hx, hy] as const, bounds: [left, right, top, bottom] as const, rim, open, opened: [ox, oy] as const, axes, at, lay,
    get pole() { return pole; }, get bend() { return bend; },
    /** 要走进去的那一格，就是下一幕的门：写了 open 是打开以后的样子，没写是长完以后它在纸上的样子。再写上 to：它在下一幕里是哪一块。格子歪着，镜头穿过去时也跟着歪过来，不想歪就把 tilt 写成 0 */
    pane: opens ? {at: on(ox, oy), face, up, wide: open.wide, high: open.high, drawn: true} : {at: on(...hero.at), face, up: axes.x.map((v, i) => v * Math.sin(tip) + axes.y[i]! * Math.cos(tip)) as V3, wide: broad, high: hero.high, drawn: true},
    /** 这一刻，纸上一处在世界的哪里。x、y 按格数：[3.5, 2.5] 是第四列第三行的正中，cellAt(i) 给的就是正中。框、线、说明要跟着某一格走，每帧问它 */
    spot([x, y]: readonly [number, number], {grow = 0, open: opened = 0}: {grow?: number; open?: number} = {}): V3 {
      const {turns: [a, b, c, d], move} = lay(grow, opened), [p, q] = ring(x, y);
      return on(mix(a! * p + b! * q + move[0]!, ox + squeeze(x - cx, open.wide / 2, rim[0]), opened), mix(-(c! * p + d! * q + move[1]!), oy - squeeze(y - cy, open.high / 2, rim[1]), opened));
    },
    cellAt: spotOf,
    /** 卷起来以后圆心在哪。纸卷不到那里，留着一个小洞，垫一片圆纸或者钉一颗图钉，就摆在这儿 */
    middle(grow = 1): V3 { const {turns: [a, , c], move} = lay(grow); return on(move[0]! - a! * pole, c! * pole - move[1]!); },
  };
}
export type CellLayout = ReturnType<typeof layCells>;

/** 挪顶点：平铺的一处，长到这一刻落在哪。big 是这里的边长放大到几倍 */
const PLACE = (c: CellLayout, crumple: number) => /* glsl */ `
  uniform sampler2D uCellTable; uniform vec4 uCellTurn; uniform vec4 uCellBend; uniform vec4 uCellMove; uniform vec4 uCellNow; uniform vec2 uCellPuff; uniform float uCellHigh; uniform float uTime; varying vec3 vCellBig; varying float vCellSpan;
  // uCellBend：弯多少、圆心多远、放大几倍；uCellMove：挪到哪、哪个高度往上压在横条底下、压到多深；uCellNow：长了几成、打开几成、抖一下、垂多松；uCellPuff：鼓多高、喘多深
  vec2 ringOf(float place){
    float x = clamp((place - ${f(c.first)})/${f(c.tick)}, 0., ${f(MANY)} - 1.001), k = floor(x), u = x - k;
    vec2 a = texelFetch(uCellTable, ivec2(int(k), 0), 0).rg, b = texelFetch(uCellTable, ivec2(int(k) + 1, 0), 0).rg;
    return vec2(mix(a.x, b.x, u*u*(3. - 2.*u)) + ${f(c.tick)}*u*(1. - u)*(a.y*(1. - u) - b.y*u), mix(a.y, b.y, u));   // 过两头，坡度也接得上
  }
  float squeeze(float a, float half_, float edge, out float gone){
    float over = .5*max(abs(a) - .5, 0.); gone = over/(1. + over);
    return abs(a) <= .5 ? a*2.*half_ : sign(a)*(half_ + edge*gone);
  }
  vec3 cellPlace(vec2 p, out float big){
    vec2 r = ringOf(${f(c.rows)}*p.x + p.y); float grow = uCellNow.x, turn = uCellBend.x*((p.y - ${f(c.hold[1])})*${f(c.high)} - ${f(c.lean * c.wide)}*(p.x - ${f(c.hold[0])})), R = r.x + uCellBend.y, s = sin(turn*.5);
    vec2 q = vec2(r.x - 2.*R*s*s, R*sin(turn)), at = vec2(dot(uCellTurn.xy, q), dot(uCellTurn.zw, q)) + uCellMove.xy;
    big = r.y*${f(c.rows / c.wide)}*uCellBend.z;
    // 纸离开墙多远，都按一格的高算。没长的时候是挂着的纸：下面两个角往前翘，整张慢慢起伏
    float low = clamp((p.y - ${f(c.bounds[2])})/${f(c.bounds[3] - c.bounds[2])}, 0., 1.), far = abs(p.x*${f(2 / c.columns)} - 1.), corner = smoothstep(.3, 1., far)*low, away = R*uCellBend.z/${f(c.high)};
    float z = (1. - .8*grow)*uCellNow.w*(.12 + 1.5*corner*corner*(p.x > ${f(c.columns / 2)} ? 1. : .55) + low*(.18*sin(p.x*.22 + .5) + .1*sin(p.x*.52 + p.y*.2 - uTime*1.1) + .055*sin(p.x*1.1 + p.y*.4 + uTime*1.6)));
    // 卷起来以后像一只浅碗：圆心那团拱一点，越往外翘得越高；缩成线头的地方是皱的
    float lint = ${f(crumple)}*grow*(1. - smoothstep(.12, .75, big));
    z += grow*grow*(.4*exp(-away*.48) + 1.8*smoothstep(4., 24., away)) + lint*(.09 + .19*sin(p.y*2.1 + p.x*.8 + uTime*.35) + .13*sin(p.x*3.1 - p.y*.9 - uTime*.5));
    float even = R*uCellBend.x*uCellBend.z;                                                                            // 也是放大几倍，但只看离圆心多远。big 跟着每一格的数忽大忽小，拿来起伏，纸面会起一道道细棱
    z += grow*(1. - uCellNow.y)*.13*min(even, 3.)*smoothstep(.1, .6, even)*sin((${f(c.rows)}*p.x + p.y)*.055 - uTime*1.5);
    z += uCellNow.z*low*(.7 + .45*sin(p.x*.75 - uTime*31.) + .34*sin(p.y*.8 + uTime*24.));
    vec3 here = vec3(at.x, -at.y, z*${f(c.high)});
    here.z = mix(here.z, min(here.z, uCellMove.w), smoothstep(uCellMove.z - ${f(c.high * 3)}, uCellMove.z, here.y));   // 上边压着横条的地方
    if (uCellNow.y > 0.) {
      vec2 gone; vec2 off = p - vec2(${f(c.cellAt(c.hero)[0])}, ${f(c.cellAt(c.hero)[1])});
      vec3 there = vec3(${f(c.opened[0])} + squeeze(off.x, ${f(c.open.wide / 2)}, ${f(c.rim[0])}, gone.x), ${f(c.opened[1])} - squeeze(off.y, ${f(c.open.high / 2)}, ${f(c.rim[1])}, gone.y), 0.);
      there.xy -= sign(off)*vec2(1., -1.)*vec2(${f(c.rim[0])}, ${f(c.rim[1])})*.62*gone*gone.yx*gone.yx;                  // 四个角往里收，挤在边上的格子像一圈圆边
      there.z = ${f(c.high)}*(-2.1*max(gone.x, gone.y) - .95*min(gone.x, gone.y) + .19*sin(p.x*2.4 + p.y*.6 - uTime*1.1)*gone.x + .19*sin(p.y*2.6 - p.x*.5 + uTime*.9)*gone.y);
      here = mix(here, there, uCellNow.y);
    }
    return here;
  }
  /** 一格鼓起来的样子：中间平，边上陡 */
  float pillow(vec2 u){ vec2 a = 2.*u - 1., b = 1. - a*a; float w = max(b.x*b.y, 0.); return mix((pow(w + .03, .6) - .122)*1.116, w, uCellNow.y*.8); }
  void warp(inout vec3 p, inout vec3 n){
    float big, other; const float E = .02;
    vec3 at = cellPlace(aCell, big), dx = (cellPlace(aCell + vec2(E, 0.), other) - at)/E, dy = (cellPlace(aCell + vec2(0., E), other) - at)/E;
    n = normalize(cross(dy, dx)); if (n.z < 0.) n = -n;
    float thick = uCellPuff.x*mix(smoothstep(1.02, 4.2, big), 1., uCellNow.y)*min(min(length(dx), length(dy)), ${f(c.high * 17)})*(1. + uCellPuff.y*sin(uTime*1.7 - (${f(c.rows)}*aCell.x + aCell.y)*.07));
    thick = min(thick, ${f(c.high)}*mix(2.45, 5.5, uCellNow.y));
    vCellBig = vec3(length(dx), length(dy), thick); vCellSpan = projectionMatrix[1][1]*540./uCellHigh;               // 离镜头一个单位远的一个单位长，占几个像素
    bool in_ = aCell.x >= 0. && aCell.x < ${f(c.columns)} && aCell.y >= 0. && aCell.y < ${f(c.rows)};
    p = at + (in_ ? n*thick*pillow(fract(aCell))*(1. - (1. - uCellNow.y)*smoothstep(uCellMove.z - ${f(c.high * 2.4)}, uCellMove.z, at.y)) : vec3(0.));
  }`;

const INK = (c: CellLayout, inside: string, crumple: number, tear: number) => /* glsl */ `
  { vec2 p = vCell, u = fract(p), px = vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y))));   // px：一个像素跨几格
    // tall：这一格在画面上高几个像素；seen 是换成 1080p 以后的。照顶点上的边长算，不拿 px 倒过来算：鼓起来的面是一块块三角拼的，px 一块一个样，字会错成台阶
    float shape = vCellBig.x/vCellBig.y, tall = vCellBig.y*vCellSpan*gl_FragCoord.w, seen = tall*uCellHigh, ink = 0., red = 0.;
    ivec2 id = ivec2(floor(p)); vec4 me = cellOf(id); bool here = me.z > .5, hero = id == ivec2(${Math.floor(c.hero / c.rows)}, ${c.hero % c.rows}); float inside_ = hero ? 1. - uCellFade : 1., opened = uCellNow.y;
    bool grid = p.x >= 0. && p.x < ${f(c.columns)} && p.y >= 0. && p.y < ${f(c.rows)};
    float thin = .0125, thick = min(.045, 10.5/seen);
    if (p.x > -.5 && p.x < ${f(c.columns + 0.5)} && p.y > -.5 && p.y < ${f(c.rows + 0.5)}) {                       // 最外一圈的线骑在边上，格子外面那一半也要画，不然是一截一截的锯齿
      vec2 k = floor(p + .5), rim = mix(vec2(1.), vec2(.55), vec2(k.x < .5 || k.x > ${f(c.columns - 0.5)}, k.y < .5 || k.y > ${f(c.rows - 0.5)})); vec4 a = cellOf(ivec2(int(k.x) - 1, id.y)), b = cellOf(ivec2(int(k.x), id.y));            // 离得最近的竖线，再是横线：两边不是一组就画粗
      if (a.z + b.z > .5) ink = a.z*b.z < .5 || a.w != b.w ? rule(abs(p.x - k.x), px.x, thick*rim.x/max(shape, 1.)) : .62*rule(abs(p.x - k.x), px.x, thin/max(shape, 1.));   // 挤成一条的格子，线跟着窄，不然全涂黑
      a = cellOf(ivec2(id.x, int(k.y) - 1)); b = cellOf(ivec2(id.x, int(k.y)));
      if (a.z + b.z > .5) ink = max(ink, a.z*b.z < .5 || a.w != b.w ? rule(abs(p.y - k.y), px.y, thick*rim.y) : .62*rule(abs(p.y - k.y), px.y, thin));
    }
    if (grid) {
      if (here) {
        // 格子越大，字占得越小：小格里占一半高，长大以后停在八九十个像素。小字先垫在左下角，格子大了慢慢滑到大字的右肩上
        // 卷起来的格子里外不一样宽：字的左右照实在的弧长排，大小、浓淡照这一格的正中算，一个字才不扭、不会半边深半边浅
        float start = outAt(${f(c.rows)}*float(id.x) + p.y), middle = outAt(${f(c.rows)}*(float(id.x) + .5) + float(id.y) + .5) + uCellBend.y, one = middle*uCellBend.x*${f(c.high)};
        float here_ = outAt(${f(c.rows)}*p.x + p.y), mid = seen*mix(middle/(here_ + uCellBend.y), 1., opened), fit = mix((outAt(${f(c.rows)}*float(id.x + 1) + p.y) - start)/one, shape, opened), cap = across(mid, vec4(.56, .36, .25, .125)), pad = across(mid, vec4(.14, .14, .10, .045)), note = across(mid, vec4(.2, .2, .085, .034)); vec2 q = vec2(mix((here_ - start)/one, u.x*shape, opened), u.y); bool coloured = me.z > 1.5;
        int word = int(me.x) - 1, more = int(me.y) - 1; if (word >= 0) cap = min(cap, (max(fit, .6) - 1.6*pad)/labelWide(word));   // 四位数的年份比日子长，自己缩到放得下
        float mark = word < 0 ? 0. : label(word, (q - pad)/cap, cap*tall)*mix(smoothstep(8.5, 11., cap*mid), 1., ${f(clamp01(crumple))});   // 不皱的时候，小到认不出的字就不印了
        if (more >= 0) { note = min(note, .8*fit/labelWide(more)); mark = max(mark, label(more, (q - mix(vec2(pad, 1. - pad - note), vec2(pad + (labelWide(max(word, 0)) + .28)*cap, pad), smoothstep(44., 340., mid)))/note, note*tall)); }
        mark *= inside_; if (coloured) red = mark; else ink = max(ink, mark);
      }
    } else {
      // 四边的小字：上边一列一个，左边一行一个
      if (p.y < 0. && p.x > -.2) for (int i = 0; i < 3; i++) {
        int at = int(floor(p.x)) - i; if (at < 0) break; int word = int(cellInfo(ivec2(at, -1)).x) - 1;
        if (word >= 0) ink = max(ink, label(word, vec2((p.x - float(at) - .04)*shape, p.y + .46)/.3, .3*tall));
      }
      if (p.x < 0. && p.x > -.9 && p.y >= 0. && p.y < ${f(c.rows)}) {
        vec4 row = cellInfo(ivec2(-1, id.y)); int word = int(row.x) - 1; float mark = word < 0 ? 0. : label(word, vec2((p.x + .42)*shape, u.y - .36)/.27 + vec2(labelWide(max(word, 0))*.5, 0.), .27*tall);
        if (row.z > 1.5) red = mark; else ink = max(ink, mark);
      }
    }
    ${inside}
    // 纸：一两个像素的细毛，远看像手能摸出来。它在画面上一直那么细，所以格子放大十倍看着还是同一张纸。别换成大块的云，斜光一照就成了污渍；墨上的毛要更轻，重了像印坏了
    float zoom = log2(max(vCellBig.y/${f(c.high)}, .06)), whole = floor(zoom); vec2 flat_ = p*vec2(${f(c.wide)}, ${f(c.high)})*${f(0.8 / c.high)};
    float next = zoom - whole, fleck = mix(tooth(flat_*exp2(whole)), tooth(flat_*exp2(whole + 1.)), next)/sqrt(next*next + (1. - next)*(1. - next));   // 两层掺在一起会变淡，除回来
    fleck *= mix(smoothstep(.5, 1., vCellBig.y/${f(c.high)}), 1., ${f(clamp01(crumple))});                                 // 缩得很小的格子里，毛会挤成一道道弧，不皱的纸就不要了
    vec2 edge = min(u, 1. - u); float puffed = grid ? clamp(vCellBig.z/max(min(vCellBig.x, vCellBig.y), 1e-3)*8., 0., 1.) : 0., near = edge.x*shape*edge.y/(edge.x*shape + edge.y + 1e-4)*1.25;
    vec2 slope = fleck*vec2(.3, -.22)*vCellBig.xy;
    if (puffed > 0.) {
      vec2 a = 2.*u - 1., b = 1. - a*a; float w = max(b.x*b.y, 0.); slope += vCellBig.z*mix(.67*pow(w + .03, -.4), 1., opened*.8)*-4.*a*b.yx;
      // 缝两边起皱，像被绷紧的褥子
      vec3 d = dice(vec2(floor(p.x), floor(p.y + .5))), e = dice(vec2(floor(p.x + .5), floor(p.y)) + 71.);
      slope += vCellBig.z*1.2*vec2(sin(u.x*44. + 40.*d.x + uTime*.35)*exp(-edge.y*13.)*smoothstep(0., .12, edge.x), sin(u.y*37. + 40.*e.x - uTime*.3)*exp(-edge.x*13.)*smoothstep(0., .12, edge.y));
      slope += vCellBig.z*.16*vec2(sin(p.x*9. + p.y*6. + uTime*.4 + 1.7*sin(p.y*5.)), sin(p.y*10. - p.x*5. - uTime*.35 + 1.6*sin(p.x*6.)));
    }
    n = leaned(n, vec3(p, 0.), vec3(slope, 0.));
    // 撑大了，缝上那排针孔咧开成一道道口子
    float torn = 0., lip = 0., pull = here ? ${f(tear)}*smoothstep(130., 380., seen)*(1. - .75*opened) : 0.;
    if (pull > 0.) for (int i = 0; i < 2; i++) {
      float along = i == 0 ? u.y : u.x, off = i == 0 ? edge.x*shape : edge.y; if (off > .03) continue;
      vec3 d = dice(i == 0 ? vec2(floor(p.x + .5), floor(p.y)) + 23090. : vec2(floor(p.x), floor(p.y + .5)) + 2584.); if (d.x < .35) continue;
      float s = clamp(1. - abs(along - .5 - (d.y - .5)*.35)/(.125 + .3*d.x), 0., 1.), rag = texture2D(uNoise, vec2(along*.7, d.z)).g + .6*texture2D(uNoise, vec2(along*2.2, d.y)).b - .8;
      float gap = off - pull*d.x*.017*pow(s, .6)*(1. + .25*sin(uTime*.9 + d.z*20.)) - rag*.008*step(.001, s)*pull;
      if (s > 0.) { torn = max(torn, smoothstep(px.y, -px.y, gap)); lip = max(lip, smoothstep(.016, 0., gap)*pull); }
    }
    albedo = uColor*(1. + .1*fleck);
    if (here) albedo *= mod(me.w, 2.) > .5 ? mix(1., .952, inside_) : 1.;
    if (me.z > 1.5) albedo *= mix(vec3(1.), vec3(1., .955, .935), inside_);
    albedo *= mix(vec3(1.), uCellRed, clamp(red*(.93 + .12*fleck), 0., 1.));
    albedo *= mix(vec3(1.), uCellInk, clamp(ink*(.93 + .12*fleck), 0., 1.));
    albedo = mix(albedo, uColor, lip*.6);
    albedo *= mix(1., mix(.8, 1., smoothstep(0., .2, near)), puffed)*(1. - .985*torn);
    // 走进去：别的格子越往边上越暗，打开的那一格留一圈缝影；fade 是这一格自己化进下一幕，字先退掉，旁边的格子跟着沉下去
    if (opened > 0.) { vec2 off = .5*max(abs(p - vec2(${f(c.cellAt(c.hero)[0])}, ${f(c.cellAt(c.hero)[1])})) - .5, 0.); off /= 1. + off; albedo *= mix(1., hero ? mix(.66, 1., smoothstep(-.01, .06, near)) : mix(.92, .69, smoothstep(0., .9, max(off.x, off.y))), opened); }
    albedo *= mix(vec3(1.), uCellDusk, uCellFade); door = hero ? uCellFade : 0.;
  }`;

export function createCells(stage: Stage, layout: CellLayout, {text, note, red, group, above = [], beside = [], paper = [0.905, 0.895, 0.868], ink = [0.028, 0.028, 0.031], accent = [0.8, 0.045, 0.035], dusk = [0.16, 0.17, 0.2], puff = 0.2, loose = 1, crumple = 1, tear = 1, family, weight = 600, inside = '', declare = '', uniforms = {}}: {
  /** 第 i 格印什么。不写的格子是空的，线也不画 */ text(i: number): string | undefined;
  /** 跟着大字的小字：每月头一天写月份 */ note?(i: number): string | undefined;
  /** 这一格印成红的 */ red?(i: number): boolean;
  /** 第几组：两组之间的线画粗，单数组的纸深一点。日历按月分 */ group?(i: number): number;
  /** 上边一列一个、左边一行一个的小字。左边的写 {text, red: true} 是红的 */ above?: (string | undefined)[]; beside?: (string | {text: string; red?: boolean} | undefined)[];
  /** 纸、墨、红墨的颜色 */ paper?: V3; ink?: V3; accent?: V3;
  /** 走进去的时候整张纸沉成什么颜色，下一幕是夜里就暗，是白天写 [1, 1, 1] */ dusk?: V3;
  /** 撑大的格子鼓多高 */ puff?: number; /** 平铺时垂得多松，0 是绷平的 */ loose?: number;
  /** 缩成线头的地方多皱。0 是不皱，小到认不出的字也不印，圆心干干净净：年轮用 0，乱成一团的日子用 1 */ crumple?: number;
  /** 撑大了，缝上的针孔咧开多少。0 是线一直完整，要走到格子跟前停下来看就写 0 */ tear?: number;
  family?: string; weight?: number;
  /**
   * 再往格子里画别的，写 GLSL，走近了才看得见的都写在这里：给 ink、red 赋值（0 到 1）。
   * 能读：u 是在这一格里的位置（0 到 1），id 第几列第几行，here 这格印没印东西，hero 是不是要走进去的那格，opened 打开几成，inside_ 是字还剩几成，
   * shape 宽是高的几倍，tall 这格在画面上高几个像素，seen 同上但按 1080p 算，px 一个像素跨几格。
   * 现成的：rule(离线多远, 一个像素多宽, 线多宽)、label(第几个字, q, 字高几个像素)，见 labels.ts。要印字就写成函数，传进来的 wordOf('12') 就是这个字的号码
   */
  inside?: string | ((wordOf: (text: string) => number) => string); declare?: string; uniforms?: Record<string, {value: unknown}>;
}) {
  const {three} = stage, {columns, rows, wide, high, bounds: [left, right, top, bottom], table} = layout, words: string[] = [];
  const wordOf = (one: string) => { const at = words.indexOf(one); return at >= 0 ? at : words.push(one) - 1; }, code = (one?: string) => (one ? wordOf(one) + 1 : 0);
  // 每格四个数：印哪个字、哪个小字、有没有（2 是红的）、第几组。最上面一行、最左边一列留给边上的小字
  const info = new Float32Array((columns + 1) * (rows + 1) * 4), put = (x: number, y: number, ...values: number[]) => info.set(values, ((y + 1) * (columns + 1) + x + 1) * 4);
  for (let i = 0; i < columns * rows; i += 1) { const word = text(i); if (word !== undefined) put(Math.floor(i / rows), i % rows, code(word), code(note?.(i)), red?.(i) ? 2 : 1, group?.(i) ?? 0); }
  above.forEach((one, x) => put(x, -1, code(one), 0, 0, 0));
  beside.forEach((one, y) => put(-1, y, code(typeof one === 'string' ? one : one?.text), 0, typeof one === 'object' && one.red ? 2 : 0, 0));
  const drawn = typeof inside === 'string' ? inside : inside(wordOf), labels = createLabels(three, words.length ? words : ['0'], {family, weight});
  const rolled = table.slice(), data = new three.DataTexture(info, columns + 1, rows + 1, three.RGBAFormat, three.FloatType), reach = new three.DataTexture(rolled, MANY, 1, three.RGFormat, three.FloatType);   // 自己留一份：spot 问别的时刻会改动那张表
  data.needsUpdate = reach.needsUpdate = true;

  // 每格切成八份，要走进去的那格切得更细，鼓起来才圆
  const [hx, hy] = layout.cellAt(layout.hero).map(Math.floor) as [number, number];
  const lines = (from: number, to: number, fine: number, much: number) => {
    const list = [from];
    for (let k = Math.floor(from); k < to; k += 1) for (let i = 0, n = k === fine ? much : 8; i < n; i += 1) { const one = k + i / n; if (one > from + 1e-6 && one < to) list.push(one); }
    return [...list, to];
  };
  const xs = lines(left, right, hx, 48), ys = lines(top, bottom, hy, 40), place: number[] = [], cell: number[] = [], faces: number[] = [];
  for (const y of ys) for (const x of xs) { place.push((x - columns / 2) * wide, (rows / 2 - y) * high, 0); cell.push(x, y); }
  for (let j = 0; j < ys.length - 1; j += 1) for (let i = 0; i < xs.length - 1; i += 1) { const k = j * xs.length + i, m = k + xs.length; faces.push(k, m, k + 1, k + 1, m, m + 1); }
  const geometry = new three.BufferGeometry();
  geometry.setAttribute('position', new three.Float32BufferAttribute(place, 3));
  geometry.setAttribute('normal', new three.Float32BufferAttribute(place.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  geometry.setAttribute('aCell', new three.Float32BufferAttribute(cell, 2));
  geometry.setIndex(faces);

  const v4 = () => ({value: new three.Vector4()}), own = {uCellTurn: v4(), uCellBend: v4(), uCellMove: v4(), uCellNow: v4(), uCellPuff: {value: new three.Vector2()}, uCellFade: {value: 0}, uCellHigh: {value: 1}};
  const solid = createSolids(stage, {
    geometry, color: paper, roughness: 1, gloss: 0, soft: 0.28, thin: true, door: true, warp: PLACE(layout, crumple),
    uniforms: {...labels.uniforms, ...uniforms, ...own, uCellTable: {value: reach}, uCellInfo: {value: data}, uCellInk: {value: new three.Vector3(...ink)}, uCellRed: {value: new three.Vector3(...accent)}, uCellDusk: {value: new three.Vector3(...dusk)}},
    declare: `uniform sampler2D uCellInfo; uniform vec4 uCellNow; uniform vec3 uCellInk; uniform vec3 uCellRed; uniform vec3 uCellDusk; uniform float uCellFade; uniform float uCellHigh; uniform sampler2D uCellTable; uniform vec4 uCellBend; varying vec3 vCellBig; varying float vCellSpan;
      /** 从头数到这儿（可以带小数），长到这一刻往外排了多远。加上 uCellBend.y 就是离圆心多远 */
      float outAt(float place){ float x = clamp((place - ${f(layout.first)})/${f(layout.tick)}, 0., ${f(MANY)} - 1.001), k = floor(x); return mix(texelFetch(uCellTable, ivec2(int(k), 0), 0).r, texelFetch(uCellTable, ivec2(int(k) + 1, 0), 0).r, x - k); }
      /** 纸上的毛，-1 到 1。同一张噪声转个方向再叠一次，看不出一格一格在重复 */
      float tooth(vec2 q){ return texture2D(uNoise, q).b + texture2D(uNoise, q.yx*.83 + .37).b - 1.; }
      /** 格子在画面上从 14 个像素高长到 820 个，四个数挨个换过去 */
      float across(float seen, vec4 v){ return mix(mix(mix(v.x, v.y, smoothstep(14., 44., seen)), v.z, smoothstep(44., 340., seen)), v.w, smoothstep(340., 820., seen)); }
      vec4 cellInfo(ivec2 c){ return c.x < -1 || c.y < -1 || c.x > ${columns - 1} || c.y > ${rows - 1} ? vec4(0.) : texelFetch(uCellInfo, c + 1, 0); }
      vec4 cellOf(ivec2 c){ return c.x < 0 || c.y < 0 ? vec4(0.) : cellInfo(c); }   // 只算格子，不算边上的小字
      /** 一条线：离线心多远、一个像素多宽、线多宽。细过一个像素就改成变淡，走多远都不断、不闪 */
      float rule(float far, float px, float width){ float w = width/px, drawn = max(w, 1.); return clamp(.5 + .5*drawn - far/px, 0., 1.)*min(w, 1.); }
      ${labels.glsl}${declare}`,
    surface: INK(layout, drawn, crumple, tear),
  });
  const {x, y, z} = layout.axes;
  solid.mesh.position.set(...layout.at);
  solid.mesh.quaternion.setFromRotationMatrix(new three.Matrix4().makeBasis(new three.Vector3(...x), new three.Vector3(...y), new three.Vector3(...z)));
  return {
    ...solid,
    /**
     * 每帧说一次。grow 长了几成，open 那一格打开几成，fade 那一格化进下一幕几成（换幕那几秒里从 0 到 1），kick 是被撞了一下的抖：1 是刚撞上，写 Math.exp(-(t - 撞上)*2.6)。
     * 纸的上边压在横条、画框底下：under 写 [从哪个高度往上, 最多离墙多远]。height 是画面多高，update 的第三个参数
     */
    set({grow = 0, open = 0, fade = 0, kick = 0, under = [1e4, 0]}: {grow?: number; open?: number; fade?: number; kick?: number; under?: [number, number]}, height = 1080) {
      const {turns, move, scale} = layout.lay(grow, open);
      own.uCellTurn.value.set(turns[0]!, turns[1]!, turns[2]!, turns[3]!);
      own.uCellBend.value.set(layout.bend, layout.pole, scale, 0);
      own.uCellMove.value.set(move[0]!, move[1]!, ...under);
      own.uCellNow.value.set(grow, open, kick, loose);
      own.uCellPuff.value.set(puff * clamp01(grow * 1.3) * (1 + 0.35 * open), mix(0.3, 0.14, open));
      own.uCellFade.value = fade;
      own.uCellHigh.value = 1080 / height;
      rolled.set(table);
      reach.needsUpdate = true;
    },
    dispose() { solid.dispose(); labels.dispose(); data.dispose(); reach.dispose(); },
  };
}
