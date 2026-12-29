/**
 * 浪拍镜头：前一幕里一个浪头打在镜头玻璃上，整幅被水盖住；水顺着玻璃往下退，后一幕从水后面露出来，玻璃上还挂着水珠。
 * 幕表里写 enter: {wash: 'left'}，浪从左下角来；'right' 是右下角。各项见 scenes.ts。
 *
 * 好看在哪：
 *   水是透明的。水面往哪边斜，后面的画面就往哪边歪；厚的地方糊、发绿，薄的地方清楚。换画面就在水最浑的那五分之一秒，看不出哪一刻换的。
 *   每颗水珠里都有一整幅后一幕，倒着的、弯的。大水珠挂不住，一顿一顿往下滑，身后留一串小的；小的自己慢慢干掉。
 *   水和泡沫没有自己的亮度，照当时画面的明暗来：夜里的浪是暗的，灯一扫过来才发亮。
 * 前一幕最后一秒要让人觉得浪真的会来：镜头往浪里沉，浪头比人高。后一幕要静，头三秒别放字，留给水珠。
 * 前后两幕只有换的那五分之一秒一起画。
 */
import type * as THREE from 'three';
import {ease, type V3} from './maths';
import {createGrit, DUST_GLSL} from './slam';

export type Wash = {/** 浪从哪个角来 */ wash: 'left' | 'right'; /** 水厚的地方透什么颜色，不写是海水的青绿 */ water?: V3};
/** 一处浪：hit 是整幅盖满的那一刻，takes 是从浪头进画面到最后一颗水珠干掉一共几秒 */
export type Washing = Wash & {hit: number; takes: number};
/** 照平常的快慢：盖满以前几秒浪头进画面，以后几秒水珠干完，换画面占前后各几秒 */
export const COMES = 0.95, DRIES = 3.25, SWAP = 0.11;

const HEAD = /* glsl */ `varying vec2 vUv; uniform vec2 uSize; uniform float uS; uniform float uWay;
${DUST_GLSL}
float knot_(vec2 p){ vec2 f = fract(p); return texture2D(uGrit, (floor(p) + f*f*(3. - 2.*f) + .5)/128.).r; }`;

/** 水有多厚。x 是厚度，y 是离浪头多远（正的在水里），z 是离退水线多远（正的已经露出来） */
const DEPTH = /* glsl */ `${HEAD}
void main(){
  vec2 q = vUv*uSize, m = vec2(uWay > 0. ? q.x : uSize.x - q.x, q.y), to = normalize(vec2(.36, 1.)); float along = dot(m, to), side = dot(m, vec2(to.y, -to.x));
  // 浪头：斜着推上来，越来越快，前面伸出一条条水舌
  float k = clamp((uS + ${COMES})/.86, 0., 1.); k *= .5 + .5*k;
  float a = mix(-.34, uSize.x*to.x + uSize.y*to.y + .3, k) - along + .34*(puff_(vec2(side*2.1, along*1.1 - uS)) - .52) + .15*(puff_(vec2(side*7., along*2.6 - uS*2.)) - .52) + .035*(knot_(q*17.) - .5);
  // 退水：自己往下掉，一竖条快一竖条慢
  float down = clamp((uS - .06)/1.2, 0., 1.); down *= down*(3. - 2.*down);
  float sway = q.x + .03*sin(q.y*5. + 1.), d = q.y - mix(uSize.y + .36, -.62, down) - .62*(puff_(vec2(sway*2., 3.)) - .52) - smoothstep(0., .25, uS)*(.3*(knot_(vec2(sway*8.5, 9.)) - .5) + .12*(knot_(vec2(sway*24., 4.)) - .5));
  float wet = smoothstep(-.004, .16, a)*smoothstep(.02, -.16, d); vec2 flow = vec2(uS*.55, uS > 0. ? uS*1.35 : -uS*.9);
  float h = 0.;
  if (wet > 0.) {
    vec2 bend = vec2(puff_(q*2. + flow), puff_(q*2. + flow + 5.2));
    h = wet*(.3 + .85*puff_(q*vec2(3.1, 2.1) + bend*1.5 + flow*1.3) + .3*knot_(q*vec2(16., 7.) + bend*4. + flow*4.) + .3*smoothstep(-.05, .4, uS)*knot_(vec2(q.x*31. + 3.*bend.x, q.y*2.4 + flow.y*2.)));
  }
  h += .9*smoothstep(0., .07, a)*smoothstep(.34, .07, a) + .3*smoothstep(.03, -.03, d)*smoothstep(-.13, -.03, d)*smoothstep(.05, .2, uS);   // 浪头鼓一道，水退到哪儿也鼓一道
  // 水退过去，玻璃上先是一股一股往下淌，越淌越细
  if (d > 0. && d < .8 && uS < 1.7) for (int i = 0; i < 2; i++) {
    float many = i == 0 ? 6. : 12.5, x = q.x*many + float(i)*3.7 + .5*(puff_(vec2(q.y*2.6, float(i)*7.)) - .5) + .12*sin(q.y*15. + float(i)), id = floor(x), r = dice_(vec2(id, 17. + float(i))), s = dice_(vec2(id, 31. + float(i)));
    float thin = (.05 + .09*s)*(.7 + .6*knot_(vec2(q.y*7. + uS*8., id)))*(1. - smoothstep(.1, .5 + .3*s, d)), e = (fract(x) - .5 - (s - .5)*.4)/max(thin, 1e-4);
    if (r > .3) h = max(h, .55*sqrt(max(0., 1. - e*e))*smoothstep(0., .04, d)*min(1., thin*14.));
  }
  gl_FragColor = vec4(h, a, d, wet);
}`;

const LOOK = /* glsl */ `${HEAD}
uniform sampler2D uWas; uniform sampler2D uNow; uniform sampler2D uDepth; uniform vec2 uStep; uniform vec2 uPixel; uniform vec3 uWater; uniform float uEnd;
vec3 plain_(vec3 c){ return pow(max(c, 0.), vec3(2.2)); }
vec3 shown_(vec3 c){ return pow(max(c, 0.), vec3(1./2.2)); }
vec2 fold_(vec2 uv){ return 1. - abs(1. - abs(uv)); }
/** 这一刻水后面是哪一幕；换的那一下水正浑 */
vec3 behind(vec2 uv, float blur, float late){ uv = fold_(uv);
  if (late <= 0.) return plain_(textureLod(uWas, uv, blur).rgb);
  if (late >= 1.) return plain_(textureLod(uNow, uv, blur).rgb);
  return mix(plain_(textureLod(uWas, uv, blur).rgb), plain_(textureLod(uNow, uv, blur).rgb), late);
}
/** 一颗水珠：e 是离它中间多远，r 是它多大。留下最显眼的那一颗：x、y 是从中间往边上几成，z 是盖住几成，w 是多大 */
void drop(inout vec4 top, vec2 e, float r){
  if (r < uPixel.y*.7) return;
  e.y *= e.y > 0. ? .8 : 1.06; float k = length(e)/r, on = smoothstep(1., 1. - min(.8, 1.6*uPixel.y/r), k);
  if (on > top.z) top = vec4(e/r, on, r);
}
/** 挂着不动的：各有各的地方、大小、干掉的时候 */
void beads(inout vec4 top, vec2 q, float d, float many, float seed, float none, float big){
  vec2 x = q*many; x.x += .5*mod(floor(x.y), 2.); vec2 id = floor(x), f = fract(x) - .5; id += seed*13.;
  float r = dice_(id), s = dice_(id + vec2(41., 7.)), t = dice_(id + vec2(11., 63.)); if (r < none) return;
  float dry = mix(.95, 2.95, s), size = (.1 + big*t*t)*(1. - smoothstep(dry - .55, dry + .1, uS))*smoothstep(0., .09, d - .06*s);
  vec2 e = f - (vec2(s, r) - .5)*.34; float turn = atan(e.y, e.x);
  drop(top, e/many, size/many*(1. + .13*sin(turn*2. + r*40.) + .07*sin(turn*3. + s*40.)));
}
/** 挂不住的：一顿一顿往下滑，身后留一串小的 */
void sliders(inout vec4 top, vec2 q, float d, float many, float seed){
  float x = q.x*many, here = floor(x);
  for (int i = -1; i <= 1; i++) {
    float id = here + float(i), r = dice_(vec2(id + 3., seed)), s = dice_(vec2(id + 3., seed + 5.)), t = dice_(vec2(id + 3., seed + 9.)), since = uS - .4 - .9*s; if (since < 0. || r < .34) continue;
    float y = uSize.y*(1.02 - .5*t) - since*(.3 + .4*r) - .035*sin(since*7. + id), mid = id + .5 + (t - .5)*.5, size = (.013 + .016*s)*smoothstep(0., .15, since)*(1. - smoothstep(2.3, 2.95, uS));
    vec2 e = vec2((x - mid - .13*sin(y*9. + id) - .06*sin(y*22.))/many, q.y - y); if (e.y > 0.) e.y *= .72;
    drop(top, e, size);
    float up = q.y - y, line = (x - mid - .13*sin(q.y*9. + id) - .06*sin(q.y*22.))/many;
    if (up > size && up < .62 && q.y < uSize.y*(1.02 - .5*t)) { float cell = q.y*52., n = floor(cell), b = dice_(vec2(n, id + seed)), c = dice_(vec2(n + 9., id + seed)); drop(top, vec2(line + (c - .5)*.007, (fract(cell) - .5)/52.), .0075*b*(1. - up/.62)*(1. - smoothstep(1.9, 2.8, uS))); }
  }
}
/** 到最近的两个点多远：泡沫是挤在一起的泡，亮的是泡和泡之间那道边 */
vec2 cells(vec2 p){
  vec2 n = floor(p), f = p - n; float one = 9., two = 9.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(i, j), c = g + .15 + .7*vec2(dice_(n + g), dice_(n + g + vec2(57., 23.))) - f; float l = dot(c, c); if (l < one) { two = one; one = l; } else two = min(two, l); }
  return sqrt(vec2(one, two));
}
void main(){
  vec2 q = vUv*uSize; vec4 h = texture2D(uDepth, vUv); float a = h.y, d = uS > 0. ? h.z : -1.;
  float late = smoothstep(-${SWAP}, ${SWAP}, uS + (abs(uS) < ${SWAP} ? .1*(knot_(q*4.) - .5)*(1. - abs(uS)/${SWAP}) : 0.));
  vec2 slope = vec2(texture2D(uDepth, vUv + vec2(uStep.x, 0.)).x - texture2D(uDepth, vUv - vec2(uStep.x, 0.)).x, texture2D(uDepth, vUv + vec2(0., uStep.y)).x - texture2D(uDepth, vUv - vec2(0., uStep.y)).x)*.085/(2.*uStep*uSize);
  float under = smoothstep(-.012, .002, a), thick = clamp(h.x, 0., 2.)*under, steep = length(slope); slope *= under*min(1., 2.6/max(steep, 1e-4));
  // 刚露出来的玻璃上还有一层水膜，糊的，一会儿就清楚
  float film = d > 0. ? exp(-d*4.5)*(1. - smoothstep(1.2, 1.7, uS)) : 0., blur = clamp(thick*1.7 + steep*under*1.3 - .35, 0., 4.6)*step(.001, thick) + 2.1*film;
  vec2 off = clamp(-slope*.06*(.5 + thick), -.3, .3)/uSize + film*.006*vec2(knot_(vec2(q.x*40., q.y*3. + uS*3.)) - .5, 0.); vec3 n = normalize(vec3(-slope, 1.)), c;
  if (thick > .001) { vec2 split = .003*n.xy; c = vec3(behind(vUv + off - split, blur, late).r, behind(vUv + off, blur, late).g, behind(vUv + off + split, blur, late).b); } else c = behind(vUv + off, blur, late);
  // 这会儿的光：水和泡沫多亮，都跟着后面的画面走
  vec3 light = mix(behind(vUv, 6.5, late), behind(vec2(.5, .62), 8., late), .45) + .002;
  if (uS < 0.) c *= 1. - .3*exp(min(0., a)*15.)*(1. - under);   // 浪头还没到，先压过来一道暗
  if (thick > .001) {
    float deep = thick*smoothstep(0., .3, a)*smoothstep(.04, -.3, d), murk = smoothstep(-.5, -.06, uS)*(1. - smoothstep(.12, .75, uS));
    c *= exp(-deep*(1. - uWater)*vec3(1.35, .8, .8)*(.5 + 1.5*murk));
    float roll = puff_(vec2(q.x*1.7 + 1.4*knot_(q*2.6 + uS), q.y*4.6 + uS*(uS < 0. ? -1.2 : 1.4)));
    c = mix(c, uWater*light*(.35 + 1.5*roll + .8*dot(n, vec3(-.33, .7, .2)))*(1.3 - .35*smoothstep(-.05, .2, uS)), .78*murk*smoothstep(0., .55, deep));
    float edge = pow(1. - n.z, 3.); c = mix(c, light*mix(vec3(.7, .9, 1.), vec3(2.4), smoothstep(-.3, .9, n.y)), min(.5, edge*.7)*under);
    c += light*7.*pow(max(dot(n, normalize(vec3(-.18, .38, .9))), 0.), 130.)*smoothstep(0., .3, thick)*(1. - .7*murk);
  }
  // 泡沫：绵密的一层，顺着水走的方向拉长，边上散成一串串小泡
  float foam = 0.;
  if (under > 0. && d < .05 && uS < 1.3) {
    vec2 to = uS < 0. ? normalize(vec2(.36*uWay, 1.)) : vec2(0., 1.), p = q - to*(uS < 0. ? uS*1.5 : -uS*1.35); p += .12*vec2(knot_(p*2.7) - .5, knot_(p*2.7 + 9.) - .5);
    vec2 s = vec2(dot(p, vec2(to.y, -to.x)), dot(p, to)*.5); s = vec2(.8*s.x - .6*s.y, .6*s.x + .8*s.y);   // 斜着取，看不出格子
    float patchy = smoothstep(.36, .68, puff_(s*vec2(2.6, 3.4) + 2.)), much = 1.35*exp(-max(a, 0.)*5.)*(1. - smoothstep(-.12, .05, uS)) + .85*patchy*(1. - .4*smoothstep(-.3, 0., uS))*(1. - smoothstep(-.02, .5, uS)) + .55*exp(-abs(d + .05)*14.)*smoothstep(.1, .3, uS)*(1. - smoothstep(.75, 1.2, uS))*patchy;
    vec2 b = cells(s*31. + 3.); float froth = .7*puff_(s*7.) + .28*puff_(vec2(.6*s.x + .8*s.y, .8*s.x - .6*s.y)*19.) + .13*(1. - cells(s*88. + 7.).x), solid = smoothstep(.62, .95, froth + .36*min(much, 1.1));
    foam = max(solid, .28*min(1., much)*smoothstep(.2, .02, b.y - b.x)*smoothstep(.35, .7, froth + .25*much))*smoothstep(0., .25, much)*smoothstep(.04, -.04, d);
    foam = max(foam, smoothstep(.06, .015, a)*(.6 + .4*knot_(q*60.))*step(uS, 0.))*under;
    c = mix(c, min(light*vec3(2.35, 2.5, 2.55)*(.35 + .8*froth + .3*n.y), 1.15), .92*foam);
  }
  // 水珠。浪到之前先溅上来几颗，水退了以后是大大小小一片
  vec4 top = vec4(0.); float near = uS < 0. ? smoothstep(-.42, -.1, a)*(1. - under) : d;
  if (uS < 0.) { if (near > 0.) { beads(top, q, near*.2, 11., 2., .74, .2); beads(top, q, near*.2, 31., 5., .66, .3); } }
  else if (near > -.02) { beads(top, q, d, 78., 8., .6, .3); beads(top, q, d, 35., 4., .5, .3); beads(top, q, d, 15., 1., .5, .3); sliders(top, q, d, 10., 3.); }
  if (top.z > 0.) {
    float k = min(1., length(top.xy)); vec2 mid = q - top.xy*top.w;   // 珠子是个球面，看进去是一整幅倒过来的画
    vec3 w = behind((mid - top.xy*(.3 + .34*k*k))/uSize, clamp(log2(.42/top.w) - 1.1, 0., 5.5), late);
    w *= 1. - .82*smoothstep(.68, 1., k); w += light*.7*smoothstep(.55, .95, k)*smoothstep(.25, .95, -top.y);   // 边上一圈暗，底下兜住一点光
    vec2 g = top.xy - vec2(-.34, .42); w += light*5.*smoothstep(.17, .05, length(g*vec2(1., 1.5)))*smoothstep(.004, .012, top.w);
    c = mix(c, w*1.04, top.z*(1. - foam));
  }
  gl_FragColor = vec4(shown_(mix(c, plain_(texture2D(uNow, vUv).rgb), uEnd)), 1.);
}`;

export function createWash(three: typeof THREE) {
  const scene = new three.Scene(), flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1), grit = createGrit(three), picture = () => ({value: null as THREE.Texture | null});
  const depth = new three.WebGLRenderTarget(2, 2, {type: three.HalfFloatType, depthBuffer: false}), u = {
    uGrit: {value: grit}, uWas: picture(), uNow: picture(), uDepth: {value: depth.texture}, uStep: {value: new three.Vector2()}, uPixel: {value: new three.Vector2()}, uSize: {value: new three.Vector2()},
    uWater: {value: new three.Vector3()}, uS: {value: 0}, uWay: {value: 1}, uEnd: {value: 0},
  };
  const [deep, look] = [DEPTH, LOOK].map(fragmentShader => new three.ShaderMaterial({uniforms: u, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader, depthTest: false, depthWrite: false, toneMapped: false})) as [THREE.ShaderMaterial, THREE.ShaderMaterial];
  const quad = new three.Mesh(new three.PlaneGeometry(2, 2), deep);
  quad.frustumCulled = false;
  scene.add(quad);
  return {
    /** was、now 是前后两幕的画面，用不着的那张可以不给 */
    render(renderer: THREE.WebGLRenderer, was: THREE.Texture | undefined, now: THREE.Texture | undefined, {wash, water = [0.08, 0.4, 0.42], hit, takes}: Washing, t: number, width: number, height: number, target: THREE.WebGLRenderTarget | null) {
      const s = ((t - hit) * (COMES + DRIES)) / takes, unit = 1 / Math.min(1, (width / height) * 1.35), [w, h] = [Math.max(2, Math.round(width * 0.66)), Math.max(2, Math.round(height * 0.66))];   // 竖屏按宽来算，水珠不会显得太大
      if (depth.width !== w || depth.height !== h) depth.setSize(w, h);
      u.uWas.value = was ?? now ?? null;
      u.uNow.value = now ?? was ?? null;
      u.uStep.value.set(1 / w, 1 / h);
      u.uSize.value.set((width / height) * unit, unit);
      u.uPixel.value.set(((width / height) * unit) / width, unit / height);
      u.uWater.value.set(...water);
      u.uS.value = s;
      u.uWay.value = wash === 'left' ? 1 : -1;
      u.uEnd.value = ease(DRIES - 0.3, DRIES - 0.02, s);
      const clear = renderer.autoClear;
      renderer.autoClear = false;
      for (const [material, into] of [[deep, depth], [look, target]] as const) {
        quad.material = material;
        renderer.setRenderTarget(into);
        renderer.render(scene, flat);
      }
      renderer.autoClear = clear;
    },
    dispose() { for (const one of [deep, look, depth, grit, quad.geometry]) one.dispose(); },
  };
}
