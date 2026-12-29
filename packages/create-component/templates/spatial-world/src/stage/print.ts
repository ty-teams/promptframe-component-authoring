/**
 * 贴上来，变成纸：前一幕里一样东西的正面朝镜头压过来（倒下来的城门、合上的书、关上的门），贴满画面的那一刻它就是一张白纸，
 * 撞得整幅一抖，后一幕像墨一样从正中压出来，字先到，底色后到。幕表里写 enter: {print: t => 那一面}，见 scenes.ts。
 *
 * 妙处在旧东西的面就是新东西的面，所以后一幕的头一眼要是一张印着东西的纸、一面墙、一张地图，占满画面；镜头先停半秒，再往后退。
 * 没有写死的黑场和叠化。碰上之前只画前一幕，碰上之后只画后一幕，从头到尾不会两幕一起画。
 */
import type * as THREE from 'three';
import {cross} from './joins';
import {clamp01, ease, type V3} from './maths';
import {frameOfSide, type Side} from './road';
import {createGrit, DUST_GLSL} from './slam';
import type {CameraPose} from './types';

/** 压过来的那一面：正中在哪、朝哪、多宽多高。写在前一幕的坐标里，写法和门一样 */
export type Face = Side & {wide: number};
export type Print = {print: Face | ((t: number) => Face); /** 纸是什么颜色，和后一幕那张纸配上，不写是米白 */ paper?: V3};
/** 一处印上去：hit 是第几秒碰上，takes 是几秒印完 */
export type Printing = Omit<Print, 'print'> & {print: (t: number) => Face; hit: number; takes: number};
/** 碰上之前几秒开始压过来 */
export const NEAR = 0.54;

const HEAD = /* glsl */ `varying vec2 vUv; uniform sampler2D uPicture; uniform vec2 uMid; uniform float uAspect; uniform vec3 uPaper; uniform vec2 uPixel;
${DUST_GLSL}
vec3 plain_(vec3 c){ return pow(max(c, 0.), vec3(2.2)); }
vec3 shown_(vec3 c){ return pow(max(c, 0.), vec3(1./2.2)); }
float light_(vec3 c){ return dot(c, vec3(.3, .6, .1)); }
/** 纸面：大片的深浅、纤维、细颗粒 */
vec3 paper_(vec2 p){ return uPaper*(1. + .05*(puff_(p*3.) - .5) + .09*(puff_(p*vec2(70., 58.)) - .5) + .05*(puff_(p*430.) - .5)); }`;
/** 碰上之前：光被挤出去，越近越黑，画面糊开；黑到底的那一刻，那一面自己亮成了纸 */
const COMING = /* glsl */ `${HEAD}
uniform vec3 uAhead; uniform vec3 uAcross; uniform vec3 uAbove; uniform vec3 uAt; uniform vec3 uX; uniform vec3 uY; uniform float uK;
void main(){
  vec2 from = (vUv - uMid)/(1. + .1*uK*uK); vec3 c = vec3(0.); float shift = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), k3 = uK*uK*uK;
  for (int i = 0; i < 12; i++) c += plain_(texture2D(uPicture, uMid + from/(1. + .16*k3*((float(i) + shift)/12. - .5))).rgb)/12.;
  float rim = smoothstep(.25, .75, length((vUv - uMid)*vec2(1., .8)));
  c *= 1. - smoothstep(.1, .95, uK)*mix(.72, .95, rim);
  // 视线落在那一面的哪里
  vec2 uv = uMid + from; vec3 ray = uAhead + uAcross*(uv.x*2. - 1.) + uAbove*(uv.y*2. - 1.), n = cross(uX, uY); float face = dot(ray, n), h = abs(face) < 1e-9 ? -1. : dot(uAt, n)/face;
  vec3 q = ray*h - uAt; float inside = h > 0. ? 1. - max(abs(dot(q, uX))/dot(uX, uX), abs(dot(q, uY))/dot(uY, uY)) : -1., soft = .004 + .08*uK;
  float on = max(smoothstep(0., soft, inside), smoothstep(.86, 1., uK))*smoothstep(.6, .96, uK);
  vec3 sheet = paper_((vUv - uMid)*vec2(uAspect, 1.)*(1.5 - .5*uK))*(1. - .16*rim)*mix(.05, 1., smoothstep(.66, 1., uK)*smoothstep(.66, 1., uK));   // 刚变成纸时还在自己的影子里
  gl_FragColor = vec4(shown_(mix(c, sheet, on)), 1.);
}`;
/** 碰上之后：整幅一抖，墨从正中往外压，灰和纸毛散开 */
const PRESSED = /* glsl */ `${HEAD}
uniform float uSince; uniform float uEnd; uniform vec4 uJolt;   // 往右、往上、转、放大
/** 撞起来的纸毛：一圈分成 count 份，每份一根，弯的，边飞边转 */
float hairs(vec2 q, float count, float seed, float t, float blur){
  float turn = (atan(q.y, q.x)/6.28318 + .5)*count, seen = 0.;
  for (int j = -1; j <= 1; j++) {
    float id = mod(floor(turn) + float(j), count), a = dice_(vec2(id, seed)), b = dice_(vec2(id + 40., seed*3.)), c = dice_(vec2(id + 11., seed*7.));
    float far = .05 + (.25 + 1.25*a)*(1. - exp(-t*(2.2 + 2.*b))), way = ((id + .2 + .6*c)/count - .5)*6.28318, spin = way + (b - .5)*3. + t*(c - .5)*16.;
    vec2 d = q - far*vec2(cos(way), sin(way)); d = vec2(cos(spin)*d.x + sin(spin)*d.y, cos(spin)*d.y - sin(spin)*d.x);
    float size = .006 + .02*a*a, thin = .0011 + .0008*b; d.y += d.x*d.x*(c - .5)*50.;
    seen = max(seen, (.4 + .6*c)*smoothstep(thin + blur, thin - blur*.4, abs(d.y))*smoothstep(size, size*.6, abs(d.x)));
  }
  return seen;
}
void main(){
  float t = uSince; vec2 wide = vec2(uAspect, 1.), d = (vUv - .5)*wide; d = vec2(cos(uJolt.z)*d.x + sin(uJolt.z)*d.y, cos(uJolt.z)*d.y - sin(uJolt.z)*d.x)/uJolt.w;
  vec2 uv = d/wide + .5 + uJolt.xy, q = (uv - uMid)*wide; float r = length(q); vec2 way = q/max(r, 1e-4);
  float slope = rippled(r, t); vec2 at = clamp(uv - way*slope*.0085/wide, 0., 1.);
  vec3 b = plain_(texture2D(uPicture, at).rgb), sheet = paper_(q);
  // 墨往外走，走得不齐：纸面高的地方先沾上。深的先到，浅的后到
  float front = 2.9*(1. - exp(-2.6*t)) - .42, tooth = .5*puff_(q*9.) + .22*puff_(q*120.) + .28*puff_(q*330.), age = (front - r)*2.1 + .55;
  float press = mix(smoothstep(tooth - .1, tooth + .34, age - .12), 1., uEnd), ink = 1. - clamp(light_(b)/light_(uPaper), 0., 1.);
  vec3 c = mix(sheet, b, mix(press, smoothstep(0., .7, press), ink));
  // 刚压上的墨是湿的：笔画边上有一圈深、一点凹
  float wet = press*(1. - smoothstep(.55, 2.1, age))*(1. - uEnd); vec2 px = uPixel*1.4;
  vec2 lean = vec2(light_(texture2D(uPicture, at + vec2(px.x, 0.)).rgb) - light_(texture2D(uPicture, at - vec2(px.x, 0.)).rgb), light_(texture2D(uPicture, at + vec2(0., px.y)).rgb) - light_(texture2D(uPicture, at - vec2(0., px.y)).rgb));
  c *= (1. + .3*wet*(.6*lean.x - lean.y))*(1. - .1*wet*(1. - tooth))*(1. + .16*slope*dot(way, vec2(-.51, .86)))*(1. - .1*exp(-5.*t)*smoothstep(.2, 1.2, r));
  vec2 dust = dusty(q, t); c = mix(c, vec3(.36, .335, .30)*(.7 + .7*dust.y), dust.x*(1. - uEnd));
  float fade = exp(-1.5*t)*(1. - smoothstep(.75, 1.1, t));
  if (fade > .01) {
    float fine = 1.2*uPixel.y; vec2 cast_ = vec2(.006, -.012)*(1. + t);
    c *= 1. - .38*fade*max(hairs(q + cast_, 61., 3., t, fine*4.), hairs(q + cast_, 37., 11., t*.8, fine*4.));
    c = mix(c, vec3(.5, .48, .45), .95*fade*max(hairs(q, 61., 3., t, fine), hairs(q, 37., 11., t*.8, fine)));
  }
  gl_FragColor = vec4(shown_(mix(c, plain_(texture2D(uPicture, vUv).rgb), step(1., uEnd))), 1.);
}`;

export function createPrint(three: typeof THREE) {
  const scene = new three.Scene(), flat = new three.OrthographicCamera(-1, 1, 1, -1, 0, 1), v3 = () => ({value: new three.Vector3()});
  const grit = createGrit(three), u = {
    uGrit: {value: grit},
    uPicture: {value: null as THREE.Texture | null}, uMid: {value: new three.Vector2()}, uAspect: {value: 1}, uPaper: v3(), uPixel: {value: new three.Vector2()}, uAhead: v3(), uAcross: v3(), uAbove: v3(), uAt: v3(), uX: v3(), uY: v3(),
    uK: {value: 0}, uSince: {value: 0}, uEnd: {value: 0}, uJolt: {value: new three.Vector4(0, 0, 0, 1)},
  };
  const [coming, pressed] = [COMING, PRESSED].map(fragmentShader => new three.ShaderMaterial({uniforms: u, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader, depthTest: false, depthWrite: false, toneMapped: false})) as [THREE.ShaderMaterial, THREE.ShaderMaterial];
  const quad = new three.Mesh(new three.PlaneGeometry(2, 2), coming);
  quad.frustumCulled = false;
  scene.add(quad);
  return {
    /** picture 碰上之前是前一幕的画面，之后是后一幕的；pose 是前一幕这一刻的机位 */
    render(renderer: THREE.WebGLRenderer, picture: THREE.Texture, {print, hit, takes, paper = [0.8, 0.765, 0.68]}: Printing, pose: CameraPose, t: number, width: number, height: number, target: THREE.WebGLRenderTarget | null) {
      const s = t - hit, aspect = width / height;
      u.uPicture.value = picture;
      u.uAspect.value = aspect;
      u.uPaper.value.set(...paper);
      u.uPixel.value.set(1 / width, 1 / height);
      u.uMid.value.set(0.5, 0.46);
      if (s < 0) {
        const {eye, look, up, fov} = pose, ahead = look.map((v, i) => v - eye[i]!) as V3, far = Math.hypot(...ahead), z = ahead.map(v => v / far) as V3, side = cross(z, up), long = Math.hypot(...side), x = side.map(v => v / long) as V3, y = cross(x, z), tall = Math.tan((fov * Math.PI) / 360);
        const face = print(t), frame = frameOfSide(face), at = face.at.map((v, i) => v - eye[i]!) as V3;
        u.uAhead.value.set(...z);
        u.uAcross.value.set(...x).multiplyScalar(tall * aspect);
        u.uAbove.value.set(...y).multiplyScalar(tall);
        u.uAt.value.set(...at);
        u.uX.value.set(...frame.x).multiplyScalar(face.wide / 2);
        u.uY.value.set(...frame.y).multiplyScalar(face.high / 2);
        u.uK.value = clamp01(1 + s / NEAR);
      } else {
        const k = Math.exp(-6.5 * s), a = s * 34;
        u.uSince.value = s;
        u.uEnd.value = ease(takes * 0.8, takes * 0.98, s);
        u.uJolt.value.set(0.0085 * k * Math.sin(a + 0.4), 0.016 * k * Math.cos(a * 1.27), 0.007 * k * Math.sin(a * 0.9 + 1), 1.012 - 0.012 * ease(0.3, takes, s) + 0.035 * Math.exp(-9 * s) * Math.cos(26 * s));
      }
      quad.material = s < 0 ? coming : pressed;
      const clear = renderer.autoClear;
      renderer.autoClear = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, flat);
      renderer.autoClear = clear;
    },
    dispose() { for (const one of [coming, pressed, grit, quad.geometry]) one.dispose(); },
  };
}
