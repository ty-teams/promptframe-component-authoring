/**
 * 翻牌：整幅画面是一块有厚度的牌，翻过去，背面就是下一幕；也能切成许多块，一浪接一浪地翻。幕表里写 enter: {flip: …}，见 scenes.ts。
 *
 * 第三种是翻牌屏（split: true）：老车站报站的那种，每格中间一条轴，上半片啪地翻下来，连翻两三次才停。头一次翻出后一幕的一块颜色，再翻出几小块，最后一次才是画，越翻越清楚。
 *
 * 两面都是活的：翻的那两秒里，前一幕和后一幕每一帧都现画，再贴到牌的两面上。牌吃光、有影子、转得快的地方会糊，停下来前要晃两下。
 * 只管把两张画合成一张，不认识幕表：给它正面、背面两张画和这一刻，别处也能用。没在动的牌原样照抄，所以翻之前、翻之后的画面一个像素都不差。
 */
import type * as THREE from 'three';
import {clamp01, type V3} from './maths';
import type {Area} from './road';

export type Way = 'left' | 'right' | 'up' | 'down';
export type Flip = {
  /** 往哪边翻，不写是 left，像往后翻一页 */ way?: Way;
  /** 切成几列几行，不写是一整块。[7, 1] 是一排立着的长条，[16, 9] 是一面墙的小方牌 */ across?: [columns: number, rows: number];
  /** 切开的时候从画面哪一点先翻，左下角 [0, 0]，右上角 [1, 1]。不写就顺着 way，从那一头翻到这一头 */ from?: [x: number, y: number];
  /** 翻牌屏：每格从中间折着翻，连翻两三次。way 是半片往哪边倒，这时不写是 down；across 不写是 [21, 12] */ split?: boolean;
  /** 牌的侧边是什么颜色，不写是一层层压起来的原色木板 */ edge?: V3;
  /** 牌有多厚，画面半高的几成，不写是 .05。小牌跟着变薄 */ thick?: number;
};
/** 一处翻牌：start 是第几秒开始动，takes 一共几秒 */
export type Turning = Flip & {start: number; takes: number};

/** 一块牌翻多久、晃多久、头一块和末一块差多久，都是占整个 takes 的几成。声音照这个排 */
export const paceOf = ({split, across: [columns, rows] = [1, 1]}: Flip) => split ? {swing: 0.19, settle: 0.15, spread: 0.6} : columns * rows > 1 ? {swing: 0.23, settle: 0.19, spread: 0.58} : {swing: 0.56, settle: 0.44, spread: 0};
const START: Record<Way, [number, number]> = {left: [1, 0.5], right: [0, 0.5], up: [0.5, 0], down: [0.5, 1]};
export const startOf = ({way = 'left', from}: Flip) => from ?? START[way];
/** 没写的按这种翻法的习惯补上 */
export const flipOf = (flip: Way | Flip): Flip => typeof flip === 'string' ? {way: flip} : flip.split ? {way: 'down', across: [21, 12], from: [0, 1], ...flip} : flip;

const WALL = 0.05; // 牌后面的墙有多亮，占侧边颜色的几成
const AWAY = 3.4; // 眼睛离牌多远，画面半高是 1
const lucky = (x: number, y: number) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };
/** 一块牌动了 s 秒，翻过去多少，半圈是 PI。先往回仰一点点，越翻越快，过了头，再晃回来 */
function turned(s: number, swing: number, settle: number) {
  const v = s / swing, x = (s - swing) / settle, often = (3 * Math.PI) / settle;
  if (v <= 0) return 0;
  if (v < 1) return Math.PI * (v * v * (2.1 - 1.1 * v) - 0.2 * v * (1 - v) ** 5);
  return x >= 1 ? Math.PI : Math.PI + ((0.56 * Math.PI) / swing / often) * Math.sin(often * (s - swing)) * Math.exp(-3.2 * x) * (1 - x);
}
/** 翻牌屏一格动了 s 秒（按一共 2.6 秒算）：翻到第几次、这半片倒下去多少。前几次越翻越快；最后一次啪地到底，弹回来一点再贴平 */
const LEAF = [0.22, 0.19, 0.34] as const, WHOLE = 2.6;
function leafAt(s: number, times: number) {
  if (s <= 0) return {leaf: -1, angle: 0, rest: s};
  for (let leaf = 0; leaf < times; leaf += 1) {
    const last = leaf === times - 1, long = last ? LEAF[2] : LEAF[leaf]!;
    if (s < long) { const v = s / long, x = v / 0.62, y = (v - 0.62) / 0.38; return {leaf, angle: Math.PI * (!last ? v ** 1.75 : x < 1 ? x * x * (1.35 - 0.35 * x) : 1 - 0.085 * Math.sin(Math.PI * y) * (1 - y)), rest: 0}; }
    s -= long;
  }
  return {leaf: times, angle: 0, rest: s};
}
/**
 * 这一帧每块牌从哪转到哪（快门开、快门关），和两面各要画多大一块。
 * 牌不是露这面就是露那面，所以两边加起来差不多只画一整幅：用不着的那块不画，翻的时候也不卡
 */
export function boardsAt(turning: Turning, t: number, aspect: number, fps = 30) {
  const {across: [columns, rows] = [1, 1], way = 'left', start, takes, thick = 0.05} = turning, pace = paceOf(turning), [swing, settle, spread] = [pace.swing * takes, pace.settle * takes, pace.spread * takes];
  const [x, y] = startOf(turning), most = Math.hypot(Math.max(x, 1 - x) * aspect, Math.max(y, 1 - y)), side = way === 'left' || way === 'right', sign = way === 'right' || way === 'down' ? 1 : -1;
  const angles = new Float32Array(columns * rows * 4), one = columns * rows === 1, deep = one ? thick : thick * Math.min(1, 1.6 / Math.sqrt(columns * rows)), open = 0.25 / fps;
  const [front, back] = [[1, 1, 0, 0], [1, 1, 0, 0]] as [number[], number[]];
  const cover = (area: number[], c: number, r: number) => { [area[0], area[1], area[2], area[3]] = [Math.min(area[0]!, c / columns), Math.min(area[1]!, r / rows), Math.max(area[2]!, (c + 1) / columns), Math.max(area[3]!, (r + 1) / rows)]; };
  if (turning.split) for (let r = 0; r < rows; r += 1) for (let c = 0; c < columns; c += 1) {
    const [u, v] = [(c + 0.5) / columns, (r + 0.5) / rows], far = Math.min(Math.hypot((u - x) * aspect, v - y) / most, 1), times = lucky(c + 17, r + 5) > 0.62 ? 3 : 2;
    const at = (s: number) => leafAt(((s - start) * WHOLE) / takes - 0.12 - 1.3 * far - 0.16 * lucky(c + 3, r + 3) - 0.05 * Math.sin(u * 9 + v * 5), times), now = at(t), [from, to] = [at(t - open), at(t + open)];
    const gap = now.leaf < 0 ? clamp01(1 + now.rest / 0.1) : now.leaf < times ? 1 : 1 - clamp01(now.rest / 0.15);          // 要翻了，格子的缝先露出来；停稳了再合上
    angles.set([from.leaf === now.leaf ? from.angle : 0, to.leaf === now.leaf ? to.angle : now.leaf < times ? Math.PI : 0, gap, now.leaf + 1 + 8 * times], (r * columns + c) * 4);
    if (now.leaf < 1) cover(front, c, r);
    if (now.leaf >= 0) cover(back, c, r);
  } else for (let r = 0; r < rows; r += 1) for (let c = 0; c < columns; c += 1) {
    const [u, v] = [(c + 0.5) / columns, (r + 0.5) / rows], s = t - start - spread * (0.88 * Math.min(Math.hypot((u - x) * aspect, v - y) / most, 1) + 0.12 * lucky(c + 3, r + 3));
    const wide = side ? aspect / columns : 1 / rows, angle = (s: number) => sign * turned(s, swing, settle);
    /** 正对着眼睛的是哪一面，正数是正面，中间那一点点只看得见侧边 */
    const facing = (a: number) => { const busy = Math.abs(Math.sin(a)); return Math.sin(a) * (side ? -(2 * u - 1) * aspect : 2 * v - 1) + Math.cos(a) * (AWAY + deep - (one ? -(0.58 * wide + 0.1) * busy : 0.55 * wide * busy)); };
    let [from, to] = [angle(s - open), angle(s + open)];
    if (one && facing(from) > deep !== facing(to) > deep) { const middle = angle(s); for (let k = 0; k < 6; k += 1) if (facing(middle) > deep) to = (to + middle) / 2; else from = (from + middle) / 2; } // 正好翻过侧面的那一帧只算一面
    angles.set([from, to, Number(s + open > 0 && s - open < swing + settle), 0], (r * columns + c) * 4);
    for (const [area, seen] of [[front, Math.max(facing(from), facing(to)) > deep], [back, Math.min(facing(from), facing(to)) < -deep]] as const) {
      if (seen) cover(area, c, r);
    }
  }
  const whole = ([a, b, c, d]: number[]): Area | undefined => {
    if (c! <= a!) return undefined;
    const [x0, y0, x1, y1] = [Math.max(0, a! - 0.02), Math.max(0, b! - 0.02), Math.min(1, c! + 0.02), Math.min(1, d! + 0.02)];
    return {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
  };
  return {angles, deep, front: whole(front), back: whole(back)};
}

const HEAD = /* glsl */ `varying vec2 vUv; uniform sampler2D uFront; uniform sampler2D uBack; uniform sampler2D uAngles; uniform vec2 uHalf; uniform vec2 uGrid; uniform vec2 uWay; uniform float uThick; uniform vec3 uEdge; uniform vec2 uPixel;
#define PI 3.14159265
const float AWAY = ${AWAY.toFixed(2)};
const vec3 SUN = vec3(-.46, .53, .71);                      // 灯在左上方，稍稍靠前
vec3 plain_(vec3 c){ return pow(max(c, 0.), vec3(2.2)); }
vec4 anglesOf(vec2 cell){ return texelFetch(uAngles, ivec2(cell), 0); }
bool outside(vec2 c){ return c.x < 0. || c.y < 0. || c.x >= uGrid.x || c.y >= uGrid.y; }
/** 光：左上方一盏暖的，四周是冷的。正对着镜头时正好是 1，画面原样 */
vec3 lit(vec3 n, vec3 d, float sun){
  const vec3 WARM = vec3(1.16, 1.02, .84), COOL = vec3(.25, .31, .43);
  float rest = max(SUN.z, 0.);
  return (WARM*max(dot(n, SUN), 0.)*sun + COOL)/(WARM*rest + COOL);
}`;
const GLSL = /* glsl */ `${HEAD}
/** 视线碰不碰得到这块牌。碰到了 n 是牌面朝哪，at 是碰在牌自己的哪里 */
bool meets(vec2 cell, float th, vec3 o, vec3 d, inout float near, inout vec3 n, inout vec3 at, inout vec3 body){
  vec2 h = uHalf/uGrid; float s = sin(th), k = cos(th), one = step(uGrid.x*uGrid.y, 1.5), wide = uWay.x != 0. ? h.x : h.y, busy = abs(s);
  // 一整块：往后让，翻到侧面时近的那条边刚好扫过眼前。小牌：往前跳出来
  vec3 c = vec3((cell + .5)*2.*h - uHalf, -uThick + (one > .5 ? -(.58*wide + .1)*busy : .55*wide*busy)), size = vec3(h*(1. - .02*busy*(1. - one)), uThick);
  vec3 p = o - c, a, b;
  if (uWay.x != 0.) { a = vec3(k*p.x - s*p.z, p.y, s*p.x + k*p.z); b = vec3(k*d.x - s*d.z, d.y, s*d.x + k*d.z); }
  else { a = vec3(p.x, k*p.y + s*p.z, -s*p.y + k*p.z); b = vec3(d.x, k*d.y + s*d.z, -s*d.y + k*d.z); }
  vec3 inv = 1./(b + sign(b)*1e-7 + 1e-9), t0 = (-size*sign(b) - a)*inv, t1 = (size*sign(b) - a)*inv;
  float in_ = max(t0.x, max(t0.y, t0.z)), out_ = min(t1.x, min(t1.y, t1.z));
  if (in_ > out_ || in_ < 1e-4 || in_ > near) return false;
  near = in_; at = body = a + b*in_;
  vec3 m = in_ == t0.x ? vec3(-sign(b.x), 0., 0.) : in_ == t0.y ? vec3(0., -sign(b.y), 0.) : vec3(0., 0., -sign(b.z));
  n = uWay.x != 0. ? vec3(k*m.x + s*m.z, m.y, -s*m.x + k*m.z) : vec3(m.x, k*m.y - s*m.z, s*m.y + k*m.z);
  at = vec3(at.xy/size.xy, m.z);
  return true;
}
void main(){
  vec2 grid = min(floor(vUv*uGrid), uGrid - 1.), near_ = sign(fract(vUv*uGrid) - .5); bool many = uGrid.x*uGrid.y > 1.5;
  // 只有挨着的那三块会伸过来
  vec2 cells[4]; vec2 angle[4]; int count = 0; bool still = true; float most = 0.;
  vec4 mine = anglesOf(grid);
  for (int i = 0; i < (many ? 4 : 1); i++) {
    vec2 c = grid + near_*vec2(float(i & 1), float(i >> 1)); if (outside(c)) continue;
    vec4 a = anglesOf(c); if (a.z > .5) still = false;
    cells[count] = c; angle[count] = a.xy; most = max(most, abs(a.y - a.x)); count++;
  }
  if (still) { gl_FragColor = vec4(abs(mine.x) > 1. ? texture2D(uBack, vUv).rgb : texture2D(uFront, vUv).rgb, 1.); return; }
  float shift = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  vec3 sum = vec3(0.), wall = uEdge*${WALL.toFixed(3)};   // 牌后面的墙，暗的
  int times = most > .1 ? 7 : most > .03 ? 5 : 3;       // 转得慢的少取几个瞬间
  float sun = 1.;
  for (int k = 0; k < times; k++) {
    float u = (float(k) + shift)/float(times);
    vec2 uv = vUv + (vec2(u, fract(float(k)*.618 + shift)) - .5)*uPixel;
    vec3 o = vec3(0., 0., AWAY), d = vec3((uv*2. - 1.)*uHalf, -AWAY), n = vec3(0., 0., 1.), at = vec3(0.), body = vec3(0.), color; float near = 1e3; vec2 cell = grid;
    for (int i = 0; i < count; i++) if (meets(cells[i], mix(angle[i].x, angle[i].y, u), o, d, near, n, at, body)) cell = cells[i];
    vec3 p = o + d*near; bool hit = near < 1e2;
    if (!hit) { near = (AWAY + 1.1)/AWAY; p = o + d*near; n = vec3(0., 0., 1.); }
    // 别的牌挡没挡住灯：只看朝着灯的那三块
    float far = 1e3; vec3 a, b, e;
    if (many && (k & 1) == 0) {   // 隔一个瞬间看一次就够
      sun = 1.;
      vec2 under = hit ? cell : floor(((p.xy + SUN.xy/SUN.z*max(-p.z, 0.)*.5)/uHalf*.5 + .5)*uGrid);
      for (int i = hit ? 1 : 0; i < 4; i++) {
        vec2 c = under + vec2(-float(i & 1), float(i >> 1)); if (outside(c)) continue;
        vec4 g = anglesOf(c); if (hit && g.z < .5) continue;
        if (meets(c, mix(g.x, g.y, u), p + n*.004, SUN, far, a, b, e)) { sun = .12; break; }
      }
    } else if (!many) sun = !hit && meets(grid, mix(mine.x, mine.y, u), p, SUN, far, a, b, e) ? .12 : 1.;
    if (!hit) color = wall*(.3 + .9*sun)*(1.5 - 2.4*dot(vUv - .5, vUv - .5));
    else if (at.z == 0.) color = uEdge*(.72 + .28*sin(body.z/uThick*22.) + .16*sin(body.z/uThick*61. + 9.*sin(body.x*3. + body.y*2.)))*lit(n, d, sun);   // 一层层压起来的木板
    else {
      // 背面的画翻过来贴，转到正面时才是正的
      vec2 q = at.z > 0. ? at.xy : uWay.x != 0. ? vec2(-at.x, at.y) : vec2(at.x, -at.y);
      vec2 here = (cell + q*.5 + .5)/uGrid;
      color = plain_((at.z > 0. ? textureLod(uFront, here, 0.) : textureLod(uBack, here, 0.)).rgb)*lit(n, d, sun);
      float gloss = pow(max(dot(n, normalize(SUN - normalize(d))), 0.), 46.), flat_ = pow(max(dot(vec3(0., 0., 1.), normalize(SUN - normalize(d))), 0.), 46.);
      color += vec3(.5, .46, .4)*max(gloss - flat_, 0.);     // 转过灯前时扫过一道光
    }
    sum += color;
  }
  gl_FragColor = vec4(pow(sum/float(times), vec3(1./2.2)), 1.);
}`;

/** 翻牌屏。一格是一条轴、两半：翻开的上半露出下一张，倒下来的那半片正面是这一张、背面是下一张，下半还是这一张 */
const LEAVES = /* glsl */ `${HEAD}
const float NEAR = 2.1;   // 离得近，翻起来的半片才往外探
vec3 read(sampler2D from, vec2 uv){ return plain_(textureLod(from, uv, 0.).rgb); }
/** 这一格的第 k 张，f 是格子里的哪里 */
vec3 card(float k, float times, vec2 cell, vec2 f){
  vec2 size = 1./uGrid;
  if (k < .5) return read(uFront, (cell + f)*size);
  if (k > times - .5) return read(uBack, (cell + f)*size);
  vec2 cut = k < 1.5 ? vec2(1.) : vec2(3., 2.), at = (floor(f*cut) + .5)/cut, off = .27/cut;   // 先是一整块颜色，再是六小块
  vec3 c = (read(uBack, (cell + at + off)*size) + read(uBack, (cell + at - off)*size) + read(uBack, (cell + at + off*vec2(1., -1.))*size) + read(uBack, (cell + at + off*vec2(-1., 1.))*size))*.25;
  return mix(c, vec3(dot(c, vec3(.3, .59, .11))), .12)*.94 + .012;
}
void main(){
  vec2 g = vUv*uGrid, grid = min(floor(g), uGrid - 1.), near_ = sign(g - grid - .5); vec4 mine = anglesOf(grid);
  vec2 cells[4]; vec4 state[4]; int count = 0; float most = 0.;
  for (int i = 0; i < 4; i++) {   // 挨着的格子，半片翻起来会探过来
    vec2 c = grid + near_*vec2(float(i & 1), float(i >> 1)); if (outside(c)) continue;
    vec4 a = anglesOf(c); if (a.x + a.y <= 0. || a.z < 1.) continue;
    cells[count] = c; state[count] = a; most = max(most, abs(a.y - a.x)); count++;
  }
  float k0 = mod(mine.w, 8.) - 1., times0 = floor(mine.w/8.);
  if (count == 0 && mine.z <= 0.) { gl_FragColor = vec4(k0 < 0. ? texture2D(uFront, vUv).rgb : texture2D(uBack, vUv).rgb, 1.); return; }
  float shift = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  vec2 hw = uHalf/uGrid, axis = vec2(uWay.y, -uWay.x), px = 1./(uPixel*uGrid);   // uWay：半片从哪边倒下来
  float tall = abs(dot(hw, uWay)), side = abs(dot(hw, axis)); vec3 sum = vec3(0.); int taps = count == 0 ? 1 : most > .3 ? 7 : 4;
  for (int s = 0; s < taps; s++) {
    float u = (float(s) + shift)/float(taps); vec2 uv = count == 0 ? vUv : vUv + (vec2(u, fract(float(s)*.618 + shift)) - .5)*uPixel;
    vec3 o = vec3(0., 0., NEAR), d = vec3((uv*2. - 1.)*uHalf, -NEAR), n = vec3(0., 0., 1.), color; float near = 1.;
    for (int i = 0; i < count; i++) {
      float th = mix(state[i].x, state[i].y, u); vec3 v = vec3(uWay*cos(th), sin(th)), face = vec3(-uWay*sin(th), cos(th)), c = vec3((cells[i] + .5)*2.*hw - uHalf, 0.);
      float t = dot(c - o, face)/dot(d, face); if (t <= 0. || t >= near - 1e-4) continue;
      vec3 q = o + d*t - c; float along = dot(q, v)/tall, across = dot(q.xy, axis)/side; if (along < 0. || along > 1. || abs(across) > .985) continue;
      bool front = dot(d, face) < 0.; near = t; n = front ? face : -face;
      float k = mod(state[i].w, 8.) - 1., times = floor(state[i].w/8.); vec2 f = .5 + .5*(axis*across + uWay*along*(front ? 1. : -1.));
      color = card(front ? k : k + 1., times, cells[i], f)*lit(n, d, 1.);
      float gloss = pow(max(dot(n, normalize(SUN - normalize(d))), 0.), 46.), tip = smoothstep(.93, .99, along)*sin(th);
      color = mix(color*(1. - .18*sin(th)*(1. - along)) + vec3(.5, .46, .4)*gloss*sin(th), uEdge, .7*tip);   // 翻过灯前闪一下，片尖露出一道边
    }
    if (near > .999) {
      vec2 at = uv*uGrid, cell = clamp(floor(at), vec2(0.), uGrid - 1.), f = at - cell; vec4 a = all(equal(cell, grid)) ? mine : anglesOf(cell);
      float k = mod(a.w, 8.) - 1., times = floor(a.w/8.), th = mix(a.x, a.y, u), half_ = dot(f - .5, uWay)*2.;
      if (k < -.5 || k > times - .5) color = card(k < 0. ? 0. : times, times, cell, f);
      else if (half_ > 0.) color = card(k + 1., times, cell, f)*mix(.22, 1., smoothstep(0., 1.35, th))*(1. - .35*(1. - smoothstep(1.4, 3.1, th))*exp(-3.*half_));   // 刚露出来是暗的
      else { float q = cos(th), cast_ = .95*sin(th) + 1.05*max(-q, 0.), soft = .1 + .22*sin(th); color = card(k, times, cell, f)*(1. - .62*(1. - smoothstep(cast_ - soft, cast_ + .6*soft, -half_))*smoothstep(.05, .8, th)); }   // 半片的影子扫下来
      vec2 e = min(f, 1. - f)*px; float line = smoothstep(.1, 1.3, min(e.x, e.y) - .25), hinge = smoothstep(.2, 1.2, abs(half_)*.5*abs(dot(px, uWay)));
      color *= mix(1., mix(.1, 1., line)*mix(.55, 1., hinge), a.z);
    }
    sum += color;
  }
  gl_FragColor = vec4(pow(sum/float(taps), vec3(1./2.2)), 1.);
}`;

export function createBoards(three: typeof THREE) {
  const scene = new three.Scene(), flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let angles: THREE.DataTexture | undefined;
  const u = {
    uFront: {value: null as THREE.Texture | null}, uBack: {value: null as THREE.Texture | null}, uAngles: {value: null as THREE.Texture | null}, uHalf: {value: new three.Vector2()}, uGrid: {value: new three.Vector2()},
    uWay: {value: new three.Vector2()}, uThick: {value: 0}, uEdge: {value: new three.Vector3()}, uPixel: {value: new three.Vector2()},
  };
  const make = (fragmentShader: string) => new three.ShaderMaterial({uniforms: u, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader, depthTest: false, depthWrite: false, toneMapped: false});
  const material = make(GLSL), leaves = make(LEAVES), quad = new three.Mesh(new three.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  return {
    /** front、back 是牌的两面，at 是 boardsAt 这一刻算出来的 */
    render(renderer: THREE.WebGLRenderer, front: THREE.Texture, back: THREE.Texture, {way = 'left', across = [1, 1], edge = [0.4, 0.31, 0.21], split}: Flip, at: ReturnType<typeof boardsAt>, width: number, height: number, target: THREE.WebGLRenderTarget | null) {
      const side = way === 'left' || way === 'right';
      if (angles?.image.width !== across[0] || angles.image.height !== across[1]) {
        angles?.dispose();
        angles = new three.DataTexture(null, across[0], across[1], three.RGBAFormat, three.FloatType);
      }
      angles.image.data = at.angles;
      angles.needsUpdate = true;
      u.uAngles.value = angles;
      u.uFront.value = front;
      u.uBack.value = back;
      u.uHalf.value.set(width / height, 1);
      u.uGrid.value.set(...across);
      if (split) u.uWay.value.set(way === 'left' ? 1 : way === 'right' ? -1 : 0, way === 'down' ? 1 : way === 'up' ? -1 : 0);   // 往下倒的，从上半边起
      else u.uWay.value.set(Number(side), Number(!side));
      quad.material = split ? leaves : material;
      u.uThick.value = at.deep;
      u.uEdge.value.set(...edge);
      u.uPixel.value.set(1 / width, 1 / height);
      const clear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, flat);
      renderer.autoClear = clear;
    },
    dispose() { angles?.dispose(); material.dispose(); leaves.dispose(); quad.geometry.dispose(); },
  };
}
